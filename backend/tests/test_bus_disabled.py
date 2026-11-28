"""KNX_CONNECTION_TYPE=NONE: a read-only viewer without any bus connection.

For deployments with no network path to the KNX bus (e.g. postgres-readonly
in a DMZ): no xknx start, no gateway discovery, no retry loop, and the bus is
reported as "disabled" rather than as a "disconnected" fault.
"""

import asyncio
import contextlib
import logging
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient
from knx_telegram_store import TelegramQueryResult
from knx_telegram_store.connection import ConnectionCheckResult
from xknx import XKNX

import knx_daemon
import main
import mcp_server

client = TestClient(main.app)
empty_query_result = TelegramQueryResult(telegrams=[], total_count=0, limit_reached=False)


@pytest.fixture
def bus_none(monkeypatch):
    monkeypatch.setenv("KNX_CONNECTION_TYPE", "NONE")


@pytest.fixture
def restore_daemon_state():
    saved = (knx_daemon.xknx_instance, knx_daemon._connect_task, knx_daemon._watch_task)
    yield
    for task in (knx_daemon._connect_task, knx_daemon._watch_task):
        if task and not task.done():
            task.cancel()
    knx_daemon.xknx_instance, knx_daemon._connect_task, knx_daemon._watch_task = saved


@pytest.mark.parametrize("value", ["NONE", "none", " None "])
def test_bus_disabled_values(monkeypatch, value):
    monkeypatch.setenv("KNX_CONNECTION_TYPE", value)
    assert knx_daemon.bus_disabled() is True
    assert knx_daemon.bus_state() == "disabled"
    assert knx_daemon.write_enabled() is False


@pytest.mark.parametrize("value", [None, "", "AUTOMATIC", "TUNNELING"])
def test_bus_enabled_values(monkeypatch, value):
    if value is None:
        monkeypatch.delenv("KNX_CONNECTION_TYPE", raising=False)
    else:
        monkeypatch.setenv("KNX_CONNECTION_TYPE", value)
    assert knx_daemon.bus_disabled() is False


@pytest.mark.asyncio
@pytest.mark.parametrize("store_mode", ["standalone", "postgres-readonly"])
async def test_startup_without_bus(bus_none, restore_daemon_state, caplog, store_mode):
    """No xknx start, no connect task — one log line instead of a retry loop."""
    with (
        patch.object(knx_daemon, "STORE_MODE", store_mode),
        patch.object(knx_daemon.store, "check_connection", AsyncMock(return_value=ConnectionCheckResult.success())),
        patch.object(knx_daemon.store, "initialize", AsyncMock()),
        patch.object(knx_daemon.store, "needs_migration", AsyncMock(return_value=False), create=True),
        patch.object(knx_daemon.store, "start", MagicMock(), create=True),
        patch.object(knx_daemon, "_load_project_data", AsyncMock(return_value=True)) as load_project,
        patch.object(knx_daemon, "_watch_files", AsyncMock()) as watch_files,
        patch.object(XKNX, "start", AsyncMock()) as xknx_start,
        caplog.at_level(logging.INFO, logger="knx_daemon"),
    ):
        await knx_daemon.knx_startup()
        await asyncio.sleep(0)

    xknx_start.assert_not_called()
    assert knx_daemon._connect_task is None
    # A never-started instance stays around for DPT decoding of imports.
    assert isinstance(knx_daemon.xknx_instance, XKNX)
    assert knx_daemon.is_connected() is False
    load_project.assert_awaited_once()  # group address names still load
    watch_files.assert_called_once()  # project file is still watched
    messages = [r.getMessage() for r in caplog.records]
    assert any("KNX bus connection disabled" in m for m in messages)
    assert not any("Connecting to KNX bus" in m for m in messages)


@pytest.mark.asyncio
async def test_shutdown_without_bus_does_not_stop_xknx(bus_none, restore_daemon_state):
    instance = MagicMock()
    instance.stop = AsyncMock()
    knx_daemon.xknx_instance = instance
    with patch.object(knx_daemon.store, "stop", AsyncMock(), create=True):
        await knx_daemon.knx_shutdown()
    instance.stop.assert_not_called()


@pytest.mark.asyncio
async def test_reconnect_is_a_noop_without_bus(bus_none, restore_daemon_state):
    with patch.object(knx_daemon, "_create_xknx_instance") as create:
        await knx_daemon._reconnect_knx()
    create.assert_not_called()
    assert knx_daemon._connect_task is None


@pytest.mark.asyncio
async def test_watcher_ignores_knxkeys_without_bus(bus_none, tmp_path, monkeypatch, caplog):
    project = tmp_path / "p.knxproj"
    project.write_text("x")
    monkeypatch.setenv("KNX_PROJECT_PATH", str(project))
    monkeypatch.setenv("KNX_KNXKEYS_FILE", str(tmp_path / "k.knxkeys"))
    with (
        patch.object(knx_daemon.asyncio, "sleep", AsyncMock(side_effect=asyncio.CancelledError)),
        caplog.at_level(logging.INFO, logger="knx_daemon"),
        contextlib.suppress(asyncio.CancelledError),
    ):
        await knx_daemon._watch_files()
    line = next(r.getMessage() for r in caplog.records if "Starting file watcher" in r.getMessage())
    assert str(project) in line
    assert "k.knxkeys" not in line


@pytest.mark.parametrize("store_mode", ["standalone", "postgres-readonly"])
def test_server_config_reports_disabled(bus_none, store_mode):
    with patch.object(knx_daemon, "STORE_MODE", store_mode):
        config = knx_daemon.get_server_config()
    assert config["connection"] == {"type": "NONE"}
    assert config["security"] == {}
    assert config["status"]["bus"] == "disabled"
    assert config["status"]["connected"] is False
    assert config["status"]["write_enabled"] is False
    if store_mode == "postgres-readonly":
        assert config["mode"] == "postgres-companion"
        assert config["status"]["live_source"] == "postgres-listen-notify"


def test_server_config_reports_bus_state_when_enabled(monkeypatch):
    monkeypatch.setenv("KNX_CONNECTION_TYPE", "TUNNELING")
    with patch.object(knx_daemon, "is_connected", return_value=False):
        config = knx_daemon.get_server_config()
    assert config["status"]["bus"] == "disconnected"
    assert "gateway_ip" in config["connection"]


@pytest.mark.parametrize("store_mode", ["standalone", "postgres-readonly"])
@pytest.mark.parametrize("path", ["/health", "/health/readiness", "/health/liveness"])
def test_health_ready_with_bus_disabled(bus_none, store_mode, path):
    """A disabled bus is not a fault: readiness stays 200 so nothing alerts on it."""
    with (
        patch("api.STORE_MODE", store_mode),
        patch("database.store.query", new_callable=AsyncMock, return_value=empty_query_result),
    ):
        response = client.get(path)
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["checks"]["knx_connection"] == {"status": "disabled", "connected": None}


@pytest.mark.parametrize(
    "path,body",
    [
        ("/api/knx/send", {"address": "1/2/3", "payload": True, "dpt": "1.001"}),
        ("/api/knx/read", {"address": "1/2/3"}),
    ],
)
def test_send_and_read_rejected_with_bus_disabled(bus_none, path, body):
    with patch.object(knx_daemon, "ALLOW_WRITE", True):
        response = client.post(path, json=body)
    assert response.status_code == 403
    assert "KNX_CONNECTION_TYPE=NONE" in response.json()["detail"]


def test_websocket_initial_state_disabled(bus_none):
    with client.websocket_connect("/ws/telegrams") as ws:
        message = ws.receive_json()
    assert message["type"] == "connection_state"
    assert message["state"] == "disabled"
    assert message["connected"] is False


def test_connection_config_never_falls_back_to_automatic(bus_none):
    with pytest.raises(RuntimeError, match="NONE"):
        knx_daemon._build_connection_config()


def test_mcp_bus_tools_report_disabled(bus_none):
    with pytest.raises(ValueError, match="KNX_CONNECTION_TYPE=NONE"):
        mcp_server._require_xknx()
