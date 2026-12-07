"""API tests for the telegram import/export endpoints (see DESIGN_IMPORT_EXPORT.md)."""

import csv
import io
from datetime import UTC, datetime
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient
from knx_telegram_store import StoredTelegram, TelegramQueryResult

import telegram_import
from main import app

client = TestClient(app)


def _reset_job():
    telegram_import.current_job = None


# ── /api/import/status ───────────────────────────────────────────────────────


def test_import_status_idle():
    _reset_job()
    response = client.get("/api/import/status")
    assert response.status_code == 200
    body = response.json()
    assert body["state"] == "idle"
    assert "read_only" in body


def test_import_status_reports_running_job():
    telegram_import.current_job = telegram_import.ImportJob(filename="log.xml")
    try:
        body = client.get("/api/import/status").json()
        assert body["state"] == "running"
        assert body["filename"] == "log.xml"
    finally:
        _reset_job()


# ── /api/import (upload) ─────────────────────────────────────────────────────


def test_import_rejects_bad_extension():
    _reset_job()
    response = client.post("/api/import", files={"file": ("log.txt", b"nope", "text/plain")})
    assert response.status_code == 400


@patch("api.READ_ONLY", True)
def test_import_forbidden_in_read_only():
    response = client.post("/api/import", files={"file": ("log.xml", b"<x/>", "application/xml")})
    assert response.status_code == 403


@patch("api.telegram_import.start_import")
def test_import_starts_job(mock_start):
    _reset_job()
    mock_start.return_value = telegram_import.ImportJob(filename="log.xml")
    response = client.post("/api/import", files={"file": ("log.xml", b"<CommunicationLog/>", "application/xml")})
    assert response.status_code == 200
    assert response.json()["state"] == "running"
    assert mock_start.called
    # The upload was spooled to a real temp path that is handed to the importer.
    assert mock_start.call_args[0][1].endswith(".xml")


@patch("api.telegram_import.start_import", side_effect=RuntimeError("An import is already running"))
def test_import_conflict_when_running(mock_start):
    _reset_job()
    response = client.post("/api/import", files={"file": ("log.xml", b"<CommunicationLog/>", "application/xml")})
    assert response.status_code == 409


# ── /api/import/cancel ───────────────────────────────────────────────────────


def test_cancel_when_none_running():
    _reset_job()
    assert client.post("/api/import/cancel").status_code == 404


def test_cancel_running_job():
    telegram_import.current_job = telegram_import.ImportJob(filename="log.xml")
    try:
        assert client.post("/api/import/cancel").status_code == 200
        assert telegram_import.current_job.cancel_requested is True
    finally:
        _reset_job()


# ── /api/export ──────────────────────────────────────────────────────────────


@patch("database.store.query", new_callable=AsyncMock)
def test_export_streams_communication_log(mock_query):
    mock_query.return_value = TelegramQueryResult(
        telegrams=[
            StoredTelegram(
                timestamp=datetime(2026, 3, 5, 0, 0, 0, tzinfo=UTC),
                source="1.0.18",
                destination="2/4/61",
                telegramtype="GroupValueWrite",
                direction="Incoming",
                dpt_main=5,
                dpt_sub=1,
                payload=None,
                value=200.0,
                raw_data="00c8",
            )
        ],
        total_count=1,
        limit_reached=False,
    )

    response = client.get("/api/export?start_time=2026-03-05T00:00:00Z")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/xml")
    assert "attachment" in response.headers["content-disposition"]
    body = response.text
    assert "<CommunicationLog" in body and "</CommunicationLog>" in body
    assert "L_Data.ind" in body
    # Re-parse the exported XML to confirm it round-trips through the library reader.
    from knx_telegram_store.formats import iter_communication_log

    records = list(iter_communication_log(io.BytesIO(body.encode())))
    assert len(records) == 1
    assert records[0].service == "L_Data.ind"


@patch("database.store.query", new_callable=AsyncMock)
def test_export_empty_still_valid_xml(mock_query):
    mock_query.return_value = TelegramQueryResult(telegrams=[], total_count=0, limit_reached=False)
    body = client.get("/api/export").text
    assert body.startswith("<?xml")
    assert "<CommunicationLog" in body and "</CommunicationLog>" in body


@patch("database.store.query", new_callable=AsyncMock)
def test_export_csv(mock_query):
    mock_query.return_value = TelegramQueryResult(
        telegrams=[
            StoredTelegram(
                timestamp=datetime(2026, 3, 5, 0, 0, 0, tzinfo=UTC),
                source="1.0.18",
                destination="2/4/61",
                telegramtype="GroupValueWrite",
                direction="Incoming",
                dpt_main=5,
                dpt_sub=1,
                payload=None,
                value=200.0,
                raw_data="00c8",
                source_name="Aktor; Küche",
                destination_name="Dimmwert",
            )
        ],
        total_count=1,
        limit_reached=False,
    )

    response = client.get("/api/export?format=csv&delimiter=semicolon")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/csv")
    assert ".csv" in response.headers["content-disposition"]
    lines = response.content.decode("utf-8-sig").splitlines()
    assert lines[0] == (
        "timestamp;date;time;delta_ms;source;source_name;target;target_name;type;direction;dpt;dpt_name;"
        "value;value_numeric;unit;raw"
    )
    row = next(csv.reader([lines[1]], delimiter=";"))
    assert row[:5] == ["2026-03-05T00:00:00+00:00", "2026-03-05", "00:00:00,000", "", '="1.0.18"']
    # a delimiter inside a name is quoted
    assert '"Aktor; Küche"' in lines[1]
    assert '="2/4/61"' in row and "5.001" in row and "0x00c8" in row
    assert len(lines) == 2


@patch("database.store.query", new_callable=AsyncMock)
def test_export_rejects_unknown_format(mock_query):
    assert client.get("/api/export?format=json").status_code == 400
    assert client.get("/api/export?format=csv&delimiter=tab").status_code == 400


@pytest.mark.parametrize(
    "delimiter,value_cell,numeric_cell",
    [("semicolon", "22,25", "22,25"), ("comma", "22.25", "22.25")],
)
@patch("database.store.query", new_callable=AsyncMock)
def test_export_csv_decimal_comma_with_semicolon(mock_query, delimiter, value_cell, numeric_cell):
    """German Excel reads "22.25" as a date; ';'-separated CSV uses decimal commas (#537)."""
    mock_query.return_value = TelegramQueryResult(
        telegrams=[
            StoredTelegram(
                timestamp=datetime(2026, 3, 5, 0, 0, 0, tzinfo=UTC),
                source="1.1.5",
                destination="1/1/5",
                telegramtype="GroupValueWrite",
                direction="Incoming",
                dpt_main=9,
                dpt_sub=1,
                payload=22.25,
                value=22.25,
                raw_data="0c59",
            )
        ],
        total_count=1,
        limit_reached=False,
    )
    lines = client.get(f"/api/export?format=csv&delimiter={delimiter}").content.decode("utf-8-sig").splitlines()
    header = lines[0].split(";" if delimiter == "semicolon" else ",")
    row = next(csv.reader([lines[1]], delimiter=";" if delimiter == "semicolon" else ","))
    cells = dict(zip(header, row, strict=True))
    assert cells["value"] == value_cell
    assert cells["value_numeric"] == numeric_cell
    # the ISO timestamp keeps its dots
    assert cells["timestamp"] == "2026-03-05T00:00:00+00:00"


def _stored(timestamp: datetime, source: str = "1.1.5", destination: str = "1/1/5") -> StoredTelegram:
    return StoredTelegram(
        timestamp=timestamp,
        source=source,
        destination=destination,
        telegramtype="GroupValueWrite",
        direction="Incoming",
        dpt_main=1,
        dpt_sub=1,
        payload=True,
        value=1.0,
        raw_data="01",
    )


def _csv_cells(body: bytes, delimiter: str) -> list[dict[str, str]]:
    rows = list(csv.reader(io.StringIO(body.decode("utf-8-sig")), delimiter=delimiter))
    return [dict(zip(rows[0], row, strict=True)) for row in rows[1:]]


@pytest.mark.parametrize(
    "delimiter,sep,source,target",
    [("semicolon", ";", '="1.1.5"', '="1/1/5"'), ("comma", ",", "1.1.5", "1/1/5")],
)
@patch("database.store.query", new_callable=AsyncMock)
def test_export_csv_addresses_as_excel_text(mock_query, delimiter, sep, source, target):
    """Excel reads "1.1.5" and "1/1/5" as dates; ';'-separated CSV writes them as text formulas (#537)."""
    mock_query.return_value = TelegramQueryResult(
        telegrams=[_stored(datetime(2026, 3, 5, tzinfo=UTC))], total_count=1, limit_reached=False
    )
    response = client.get(f"/api/export?format=csv&delimiter={delimiter}")
    [cells] = _csv_cells(response.content, sep)
    assert cells["source"] == source and cells["target"] == target
    # the raw line quotes the formula RFC-4180 style, which Excel unquotes to ="1.1.5"
    if delimiter == "semicolon":
        assert '"=""1.1.5"""' in response.text


@patch("database.store.query", new_callable=AsyncMock)
def test_export_csv_date_time_delta_columns(mock_query):
    """date/time are wall-clock time in the requested zone; delta_ms spans pages (#537)."""
    pages = [
        TelegramQueryResult(
            telegrams=[
                _stored(datetime(2026, 3, 28, 22, 59, 59, 500_000, tzinfo=UTC)),
                _stored(datetime(2026, 3, 28, 23, 0, 0, 750_400, tzinfo=UTC)),
            ],
            total_count=3,
            limit_reached=True,
        ),
        # after the switch to summer time (CEST, UTC+2)
        TelegramQueryResult(
            telegrams=[_stored(datetime(2026, 3, 29, 1, 0, 2, 750_000, tzinfo=UTC))],
            total_count=3,
            limit_reached=False,
        ),
    ]
    mock_query.side_effect = pages
    body = client.get("/api/export?format=csv&delimiter=comma&tz=Europe/Berlin").content
    rows = _csv_cells(body, ",")
    assert [(r["date"], r["time"], r["delta_ms"]) for r in rows] == [
        ("2026-03-28", "23:59:59.500", ""),
        ("2026-03-29", "00:00:00.750", "1250"),
        ("2026-03-29", "03:00:02.750", "7202000"),
    ]
    assert rows[0]["timestamp"] == "2026-03-28T22:59:59.500000+00:00"


@patch("database.store.query", new_callable=AsyncMock)
def test_export_csv_time_uses_decimal_comma_with_semicolon(mock_query):
    mock_query.return_value = TelegramQueryResult(
        telegrams=[_stored(datetime(2026, 3, 5, 12, 0, 0, 5_000, tzinfo=UTC))], total_count=1, limit_reached=False
    )
    [cells] = _csv_cells(client.get("/api/export?format=csv&delimiter=semicolon").content, ";")
    # without tz the columns are UTC
    assert cells["date"] == "2026-03-05" and cells["time"] == "12:00:00,005"


@patch("database.store.query", new_callable=AsyncMock)
def test_export_rejects_unknown_time_zone(mock_query):
    assert client.get("/api/export?format=csv&tz=Mars/Olympus").status_code == 400
    assert client.get("/api/export?format=csv&tz=../etc/passwd").status_code == 400


def test_decimal_comma_leaves_text_alone():
    from telegram_export import _decimal_comma

    assert _decimal_comma("red 1, green 2, blue 3") == "red 1, green 2, blue 3"
    assert _decimal_comma("on (control)") == "on (control)"
    assert _decimal_comma("-3.5 K") == "-3,5 K"
    assert _decimal_comma(21.0) == "21,0"
    assert _decimal_comma(7) == 7
    assert _decimal_comma(True) is True
