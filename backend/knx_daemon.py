import asyncio
import contextlib
import json
import logging
import os
import time
from datetime import UTC, datetime
from typing import Any

from knx_telegram_store import StoredTelegram
from xknx import XKNX
from xknx.core import ValueReader, XknxConnectionState
from xknx.dpt import DPTArray, DPTBase, DPTBinary
from xknx.io import ConnectionConfig, ConnectionType, SecureConfig
from xknx.telegram import Telegram as XknxTelegram
from xknx.telegram import TelegramDirection
from xknx.telegram.address import GroupAddress, IndividualAddress
from xknx.telegram.apci import GroupValueRead, GroupValueResponse, GroupValueWrite

from database import STORE_MODE, store
from parsers import format_dpt_name, get_simplified_type, parse_telegram_payload
from ws_manager import manager

log_level_str = os.getenv("LOG_LEVEL", "INFO").upper()
logging.basicConfig(level=getattr(logging, log_level_str, logging.INFO))
logger = logging.getLogger("knx_daemon")
logger.setLevel(getattr(logging, log_level_str, logging.INFO))

# Sending to the bus is only meaningful in standalone mode with a live
# connection. It is on by default; set KNX_ALLOW_WRITE=false to forbid it.
ALLOW_WRITE = os.getenv("KNX_ALLOW_WRITE", "true").lower() == "true"


def bus_disabled() -> bool:
    """Whether the bus connection is switched off (KNX_CONNECTION_TYPE=NONE).

    For a pure viewer that has no network path to the bus, e.g. a
    postgres-readonly install in a DMZ: no xknx start, no gateway discovery,
    no retry loop. xknx's ConnectionType has no such value, so
    _build_connection_config() refuses it instead of looking it up."""
    return os.getenv("KNX_CONNECTION_TYPE", "").strip().upper() == "NONE"


def bus_state() -> str:
    """The bus connection as reported to clients: connected, disconnected or disabled."""
    if bus_disabled():
        return "disabled"
    return "connected" if is_connected() else "disconnected"


xknx_instance: XKNX | None = None
global_knx_project: Any | None = None
project_name_map: dict[str, dict[str, str | None]] = {"ga": {}, "ia": {}}
_connect_task: asyncio.Task | None = None
_watch_task: asyncio.Task | None = None
_last_telegram_timestamp: datetime | None = None


async def _load_project_data() -> bool:
    global global_knx_project, project_name_map, xknx_instance
    ets_project_file = os.getenv("KNX_PROJECT_PATH")
    ets_password = os.getenv("KNX_PASSWORD")

    if not ets_project_file and not ets_password:
        default_file = "/project/knx_project.knxproj"
        default_pwd = "/project/knx_project_password"
        if os.path.exists(default_file) and os.path.exists(default_pwd):
            ets_project_file = default_file
            with open(default_pwd, encoding="utf-8") as f:
                ets_password = f.read().strip()
    elif ets_project_file and not ets_password:
        # Uploads store the password next to a custom project path (see
        # api._project_upload_path); without this a protected project uploaded
        # on the Windows or Debian package could never be opened.
        pwd_file = os.path.splitext(ets_project_file)[0] + "_password"
        if os.path.exists(pwd_file):
            with open(pwd_file, encoding="utf-8") as f:
                ets_password = f.read().strip() or None

    if not ets_project_file or not os.path.exists(ets_project_file):
        logger.warning(f"Project file not found: {ets_project_file}")
        return False

    try:
        from xknxproject import XKNXProj

        xknxproj = XKNXProj(ets_project_file, password=ets_password)
        parsed_project = xknxproj.parse()

        # Only assign to globals if parsing succeeded
        global_knx_project = parsed_project
        logger.info(f"Successfully loaded KNX project from {ets_project_file}")

        # Pre-populate name lookup maps
        new_name_map: dict[str, dict[str, str | None]] = {"ga": {}, "ia": {}}
        gas = parsed_project.get("group_addresses", {})
        for ga, data in gas.items():
            new_name_map["ga"][ga] = data.get("name")

        # Individual addresses (devices)
        devices = parsed_project.get("devices", {})
        for addr, data in devices.items():  # type: ignore[assignment]
            name = data.get("name")
            if addr:
                try:
                    ia_str = str(IndividualAddress(addr))
                    new_name_map["ia"][ia_str] = name
                except Exception:
                    new_name_map["ia"][str(addr)] = name

        project_name_map = new_name_map

        if xknx_instance:
            dpt_dict = {
                ga: data["dpt"] for ga, data in parsed_project["group_addresses"].items() if data["dpt"] is not None
            }
            xknx_instance.group_address_dpt.set(dpt_dict)  # type: ignore[arg-type]
            logger.info("Updated XKNX DPT mappings from project.")

        return True
    except Exception as e:
        logger.error(f"Error loading/parsing KNX project: {e}")
        return False


# How often a still-ongoing outage is mentioned in the log.
_OUTAGE_REMINDER_SECONDS = 600.0


class _ConnectionLog:
    """Logs and broadcasts what happened to the bus connection, not every state flip.

    While the gateway is away xknx retries every few seconds, and each attempt
    passes through CONNECTING and back to DISCONNECTED. Logging and
    broadcasting every one of those filled the log with tens of thousands of
    identical lines a day (#504). An outage is reported when it starts, at a
    slow interval while it lasts, and when it ends.
    """

    def __init__(self) -> None:
        self.reset()

    def reset(self) -> None:
        self.connected = False
        self.outage_since: float | None = None
        self.attempts = 0
        self.last_reminder = 0.0
        self.last_broadcast: str | None = None

    def handle(self, state: XknxConnectionState, now: float) -> str | None:
        """Log the state change; returns the state name to broadcast, or None."""
        if state == XknxConnectionState.CONNECTED:
            if self.outage_since is not None and self.attempts > 0:
                logger.info(
                    "KNX connection restored after %s (%d failed attempt%s)",
                    _format_duration(now - self.outage_since),
                    self.attempts,
                    "" if self.attempts == 1 else "s",
                )
            else:
                logger.info("KNX connection state changed: CONNECTED")
            self.connected = True
            self.outage_since = None
            self.attempts = 0
        elif state == XknxConnectionState.DISCONNECTED:
            if self.connected:
                logger.warning("KNX connection lost - reconnecting")
                self.connected = False
                self.outage_since = self.last_reminder = now
                self.attempts = 0
            elif self.outage_since is None:
                # First failed attempt of an initial connect.
                logger.info("KNX connection state changed: DISCONNECTED")
                self.outage_since = self.last_reminder = now
                self.attempts = 1
            else:
                self.attempts += 1
                if now - self.last_reminder >= _OUTAGE_REMINDER_SECONDS:
                    self.last_reminder = now
                    logger.warning(
                        "KNX bus still unreachable after %s (%d failed attempts)",
                        _format_duration(now - self.outage_since),
                        self.attempts,
                    )
                else:
                    logger.debug("KNX connection state changed: DISCONNECTED")
        elif self.outage_since is not None:
            # A retry during an outage: clients keep showing "disconnected".
            logger.debug("KNX connection state changed: %s", state.name)
            return None
        else:
            logger.info("KNX connection state changed: %s", state.name)

        name = state.name.lower()
        if name == self.last_broadcast:
            return None
        self.last_broadcast = name
        return name


def _format_duration(seconds: float) -> str:
    seconds = int(seconds)
    if seconds < 60:
        return f"{seconds}s"
    if seconds < 3600:
        return f"{seconds // 60}m {seconds % 60}s"
    return f"{seconds // 3600}h {seconds % 3600 // 60}m"


# Module-level, not per XKNX instance: the initial connect replaces the
# instance on every failed attempt, and those belong to one outage.
_connection_log = _ConnectionLog()


def _register_connection_state_cb(instance: XKNX) -> None:
    """Log connection state changes and push them to websocket clients."""

    def _on_state_change(state: XknxConnectionState) -> None:
        if xknx_instance is not instance:
            return  # event from a replaced instance
        name = _connection_log.handle(state, time.monotonic())
        if name is None:
            return
        asyncio.get_running_loop().create_task(
            manager.broadcast_event(
                {
                    "type": "connection_state",
                    "connected": state == XknxConnectionState.CONNECTED,
                    "state": name,
                    "timestamp": datetime.now(UTC),
                }
            )
        )

    instance.connection_manager.register_connection_state_changed_cb(_on_state_change)


def _create_xknx_instance(quiet: bool = False) -> XKNX:
    """Create a configured XKNX instance with telegram and state callbacks registered.

    `quiet` logs the connection parameters at debug level only — for the
    repeated attempts of an ongoing outage (#504)."""
    connection_config = _build_connection_config()
    logger.log(
        logging.DEBUG if quiet else logging.INFO,
        f"Connecting to KNX bus: type={connection_config.connection_type.name}, "
        f"gateway={connection_config.gateway_ip if connection_config.gateway_ip else 'AUTO'}, "
        f"port={connection_config.gateway_port}, "
        f"local_ip={connection_config.local_ip if connection_config.local_ip else 'default'}, "
        f"route_back={connection_config.route_back}, "
        f"secure={'yes' if connection_config.secure_config else 'no'}",
    )
    instance = XKNX(connection_config=connection_config)

    if global_knx_project:
        dpt_dict = {
            ga: data["dpt"] for ga, data in global_knx_project["group_addresses"].items() if data["dpt"] is not None
        }
        instance.group_address_dpt.set(dpt_dict)

    # match_for_outgoing=True so telegrams we send to the bus are stored/broadcast too (#161).
    instance.telegram_queue.register_telegram_received_cb(telegram_received_cb, match_for_outgoing=True)
    _register_connection_state_cb(instance)
    return instance


async def _start_with_retry():
    """Connect to the bus, retrying with backoff until it succeeds (#166).

    Only the initial connect needs this: once connected, xknx's built-in
    auto_reconnect recovers dropped tunnels on its own.
    """
    global xknx_instance
    backoff = 1.0
    xknx_log = logging.getLogger("xknx.log")
    while True:
        # Once the backoff has settled, the attempts repeat every 30 seconds
        # for as long as the gateway is away: keep them out of the log, the
        # outage reminder covers them (#504).
        settled = backoff >= 30.0
        previous_level = xknx_log.level
        if settled:
            xknx_log.setLevel(logging.WARNING)  # its "starting connection" line
        try:
            await xknx_instance.start()
        except asyncio.CancelledError:
            raise
        except Exception as e:
            level = logging.DEBUG if settled else logging.WARNING
            logger.log(level, f"Could not connect to KNX bus: {e} - retrying in {backoff:.0f}s")
            with contextlib.suppress(Exception):
                await xknx_instance.stop()
            # Replace the instance before sleeping: a shutdown during the wait
            # must find a fresh instance to stop, not the one stopped above.
            next_backoff = min(backoff * 2, 30.0)
            xknx_instance = _create_xknx_instance(quiet=next_backoff >= 30.0)
            await asyncio.sleep(backoff)
            backoff = next_backoff
        else:
            logger.info("KNX Daemon connected to bus and listening.")
            return
        finally:
            xknx_log.setLevel(previous_level)


async def _reconnect_knx():
    """Reconnect to KNX bus with rebuilt configuration (e.g. after knxkeys change)."""
    global xknx_instance, _connect_task
    if bus_disabled():
        logger.info("KNX bus connection disabled (KNX_CONNECTION_TYPE=NONE) - not reconnecting")
        return
    if _connect_task and not _connect_task.done():
        _connect_task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await _connect_task
    if xknx_instance:
        logger.info("Reconnecting to KNX bus with updated configuration...")
        _connection_log.reset()  # a deliberate stop is not an outage
        try:
            await xknx_instance.stop()
        except Exception as e:
            logger.warning(f"Error stopping previous connection: {e}")

    xknx_instance = _create_xknx_instance()
    _connect_task = asyncio.create_task(_start_with_retry())


async def _watch_files():
    """Watch project and knxkeys files for changes, triggering reload/reconnect."""
    ets_project_file = os.getenv("KNX_PROJECT_PATH")
    if not ets_project_file and not os.getenv("KNX_PASSWORD"):
        ets_project_file = "/project/knx_project.knxproj"

    # Keys only matter for a bus connection; without one there is nothing to
    # reconnect when they change.
    knxkeys_file: str | None = None
    if not bus_disabled():
        knxkeys_file, _ = _resolve_knxkeys_path()
        if not knxkeys_file:
            knxkeys_file = DEFAULT_KNXKEYS_FILE  # Watch the default path even if it doesn't exist yet

    proj_mtime = os.path.getmtime(ets_project_file) if ets_project_file and os.path.exists(ets_project_file) else 0
    keys_mtime = os.path.getmtime(knxkeys_file) if knxkeys_file and os.path.exists(knxkeys_file) else 0

    watched = []
    if ets_project_file:
        watched.append(ets_project_file)
    if knxkeys_file:
        watched.append(knxkeys_file)
    logger.info(f"Starting file watcher for {watched} (interval: 60s)")

    while True:
        await asyncio.sleep(60)
        try:
            # Check project file
            if ets_project_file and os.path.exists(ets_project_file):
                current_mtime = os.path.getmtime(ets_project_file)
                if current_mtime > proj_mtime:
                    logger.info(f"Detected change in {ets_project_file}, reloading project...")
                    await _load_project_data()
                    proj_mtime = current_mtime

            # Check knxkeys file
            if knxkeys_file and os.path.exists(knxkeys_file):
                current_mtime = os.path.getmtime(knxkeys_file)
                if current_mtime > keys_mtime:
                    logger.info(f"Detected change in {knxkeys_file}, reconnecting with new credentials...")
                    await _reconnect_knx()
                    keys_mtime = current_mtime
        except Exception as e:
            logger.error(f"Error in file watcher: {e}")


async def process_telegram_async(telegram: XknxTelegram):
    global _last_telegram_timestamp
    if STORE_MODE == "postgres-readonly":
        # The daemon is connected only to enable outbound bus writes here; the
        # telegram store is a shared, read-only view of what the writer (e.g.
        # Home Assistant) already persists. Recording it again would duplicate
        # rows in a store we must not write to, and the live feed is driven by
        # pg_listen_bridge (LISTEN/NOTIFY on the writer's inserts) instead.
        return
    try:
        ts = datetime.now(UTC)
        _last_telegram_timestamp = ts

        source_addr = str(telegram.source_address)
        target_addr = str(telegram.destination_address) if telegram.destination_address else "0/0/0"
        telegram_type_name = type(telegram.payload).__name__
        direction = "Outgoing" if telegram.direction == TelegramDirection.OUTGOING else "Incoming"

        value_numeric, value_json, raw_data, dpt_str, dpt_main, dpt_sub, unit, value_formatted, raw_hex = (
            parse_telegram_payload(telegram, xknx_instance)
        )

        # Standardize source_addr for lookup if needed
        source_name = project_name_map["ia"].get(source_addr)
        target_name = project_name_map["ga"].get(target_addr)

        # Use the library store
        await store.store(
            StoredTelegram(
                timestamp=ts,
                source=source_addr,
                destination=target_addr,
                telegramtype=telegram_type_name,
                direction=direction,
                dpt_main=dpt_main,
                dpt_sub=dpt_sub,
                payload=value_json,
                value=value_numeric,
                raw_data=raw_data.hex() if isinstance(raw_data, bytes) else raw_data,
                source_name=source_name or "",
                destination_name=target_name or "",
            )
        )

        dpt_display_name, _ = format_dpt_name(dpt_main, dpt_sub)

        telegram_dict = {
            "timestamp": ts,
            "source_address": source_addr,
            "source_name": source_name,
            "target_address": target_addr,
            "target_name": target_name,
            "direction": direction,
            "telegram_type": telegram_type_name,
            "simplified_type": get_simplified_type(telegram_type_name),
            "dpt": dpt_str,
            "dpt_main": dpt_main,
            "dpt_sub": dpt_sub,
            "dpt_name": dpt_display_name,
            "unit": unit,
            "value_numeric": value_numeric,
            "value_json": value_json,
            "value_formatted": value_formatted,
            "raw_data": raw_data.hex() if raw_data else None,
            "raw_hex": raw_hex,
        }
        await manager.broadcast(telegram_dict)

        logger.debug(
            f"DB Write: src={source_addr} ({source_name}) -> dst={target_addr} ({target_name}) | type={telegram_type_name} | dpt={dpt_str} | val={value_formatted} | raw={raw_hex}"
        )

    except Exception as e:
        logger.error(f"Error processing telegram: {e}")


def telegram_received_cb(telegram: XknxTelegram):
    try:
        loop = asyncio.get_running_loop()
        loop.create_task(process_telegram_async(telegram))
    except Exception as e:
        logger.error(f"Failed to create task for telegram: {e}")


DEFAULT_KNXKEYS_FILE = "/project/knx_keys.knxkeys"
DEFAULT_KNXKEYS_PASSWORD_FILE = "/project/knx_keys_password"


def _resolve_knxkeys_path() -> tuple[str | None, str | None]:
    """Resolve the knxkeys file path and password, checking env vars then defaults."""
    knxkeys_file = os.getenv("KNX_KNXKEYS_FILE")
    knxkeys_password = os.getenv("KNX_KNXKEYS_PASSWORD")

    if not knxkeys_file and os.path.exists(DEFAULT_KNXKEYS_FILE):
        knxkeys_file = DEFAULT_KNXKEYS_FILE
        logger.info(f"Auto-detected knxkeys file at {DEFAULT_KNXKEYS_FILE}")
        if not knxkeys_password and os.path.exists(DEFAULT_KNXKEYS_PASSWORD_FILE):
            with open(DEFAULT_KNXKEYS_PASSWORD_FILE, encoding="utf-8") as f:
                knxkeys_password = f.read().strip()

    return knxkeys_file, knxkeys_password


def _build_secure_config() -> SecureConfig | None:
    """Build SecureConfig from environment variables, avoiding conflicting options."""
    knxkeys_file, knxkeys_password = _resolve_knxkeys_path()

    user_id = os.getenv("KNX_SECURE_USER_ID")
    user_password = os.getenv("KNX_SECURE_USER_PASSWORD")
    device_password = os.getenv("KNX_SECURE_DEVICE_PASSWORD")

    backbone_key = os.getenv("KNX_SECURE_BACKBONE_KEY")
    latency_ms = os.getenv("KNX_SECURE_LATENCY_MS")

    # Priority 1: knxkeys file (Contains both tunneling and routing credentials)
    if knxkeys_file:
        if any([user_id, user_password, device_password, backbone_key, latency_ms]):
            logger.warning("KNX_KNXKEYS_FILE is provided. Ignoring other manual KNX Secure variables.")
        if not os.path.exists(knxkeys_file):
            logger.warning(
                f"knxkeys file {knxkeys_file} does not exist. KNX Data Secure telegrams cannot be decrypted."
            )
        elif not knxkeys_password:
            logger.warning(
                f"knxkeys file {knxkeys_file} is configured but no password was found. xknx will not load the "
                "keyring, so KNX Data Secure telegrams will be dropped. Set KNX_KNXKEYS_PASSWORD or re-upload "
                "the keyring with its password."
            )
        return SecureConfig(
            knxkeys_file_path=knxkeys_file,
            knxkeys_password=knxkeys_password,
        )

    # Priority 2: Secure Routing (Backbone Key)
    if backbone_key:
        if any([user_id, user_password, device_password]):
            logger.warning("KNX_SECURE_BACKBONE_KEY is provided. Ignoring manual tunnel credentials.")
        return SecureConfig(
            backbone_key=backbone_key,
            latency_ms=int(latency_ms) if latency_ms else None,
        )

    # Priority 3: Manual Tunneling Credentials
    if user_id:
        logger.warning(
            "Secure tunnel uses manual credentials and no knxkeys file: the tunnel is encrypted, but "
            "KNX Data Secure group telegrams will be dropped. Provide a knxkeys file to decrypt them."
        )
        return SecureConfig(
            user_id=int(user_id),
            user_password=user_password,
            device_authentication_password=device_password,
        )

    return None


def _build_connection_config() -> ConnectionConfig:
    """Build ConnectionConfig from environment variables with backward compatibility."""
    if bus_disabled():
        # Never fall through to the enum lookup below, which would turn the
        # unknown value into AUTOMATIC (= multicast gateway discovery).
        raise RuntimeError("KNX_CONNECTION_TYPE=NONE: the bus connection is disabled")
    conn_type_str = os.getenv("KNX_CONNECTION_TYPE")
    knx_ip = os.getenv("KNX_GATEWAY_IP", "AUTO")
    knx_port = int(os.getenv("KNX_GATEWAY_PORT", 3671))

    # Backward compatibility logic
    if conn_type_str:
        try:
            connection_type = ConnectionType[conn_type_str.upper()]
        except KeyError:
            logger.error(f"Invalid KNX_CONNECTION_TYPE: {conn_type_str}. Falling back to AUTOMATIC.")
            connection_type = ConnectionType.AUTOMATIC
    elif knx_ip == "AUTO" or not knx_ip:
        connection_type = ConnectionType.AUTOMATIC
    else:
        connection_type = ConnectionType.TUNNELING

    individual_address = os.getenv("KNX_INDIVIDUAL_ADDRESS")
    local_ip = os.getenv("KNX_LOCAL_IP")
    route_back = os.getenv("KNX_ROUTE_BACK", "false").lower() == "true"

    multicast_group = os.getenv("KNX_MULTICAST_GROUP", "224.0.23.12")
    multicast_port = int(os.getenv("KNX_MULTICAST_PORT", 3671))

    secure_config = _build_secure_config()

    return ConnectionConfig(
        connection_type=connection_type,
        gateway_ip=knx_ip
        if connection_type not in [ConnectionType.AUTOMATIC, ConnectionType.ROUTING, ConnectionType.ROUTING_SECURE]
        else None,
        gateway_port=knx_port,
        local_ip=local_ip,
        individual_address=individual_address,
        route_back=route_back,
        multicast_group=multicast_group,
        multicast_port=multicast_port,
        secure_config=secure_config,
    )


def is_connected() -> bool:
    """Whether the KNX daemon currently holds a live connection to the bus."""
    if xknx_instance is None:
        return False
    try:
        return xknx_instance.connection_manager.connected.is_set()
    except Exception:
        return False


def get_last_telegram_timestamp() -> datetime | None:
    """Returns the timestamp of the last telegram processed by the daemon."""
    return _last_telegram_timestamp


def write_enabled() -> bool:
    """Whether outbound telegrams (send/read) can be sent to the bus right now.

    Requires a live daemon connection (standalone or postgres-readonly mode;
    external-readonly never starts a daemon) and that writing has not been
    forbidden via KNX_ALLOW_WRITE=false. Independent of whether the telegram
    store itself is read-only — see database.STORE_MODE.
    """
    return ALLOW_WRITE and not bus_disabled() and is_connected()


# Bit width and signedness for a bare DPT main ("2"), which xknx cannot transcode.
# Mirrors `BARE_INT_MAINS` in frontend/src/utils/knxSend.ts. Widths of 6 bits or
# less travel in the APCI byte (DPTBinary); wider mains are big-endian bytes.
_BARE_INT_MAINS: dict[int, tuple[int, bool]] = {
    1: (1, False),
    2: (2, False),
    3: (4, False),
    23: (2, False),
    4: (8, False),
    5: (8, False),
    17: (8, False),
    18: (8, False),
    20: (8, False),
    21: (8, False),
    25: (8, False),
    26: (8, False),
    238: (8, False),
    6: (8, True),
    7: (16, False),
    22: (16, False),
    8: (16, True),
    12: (32, False),
    27: (32, False),
    13: (32, True),
    29: (64, True),
}


def _encode_bare_int(payload: int, main: int, bits: int, signed: bool) -> DPTArray | DPTBinary:
    if signed:
        lo = -(1 << (bits - 1))
        hi = (1 << (bits - 1)) - 1
    else:
        lo = 0
        hi = (1 << bits) - 1
    if payload < lo or payload > hi:
        raise ValueError(f"Value {payload} is out of range for DPT {main} ({lo}–{hi})")
    if bits <= 6:
        return DPTBinary(payload)
    raw = payload & ((1 << bits) - 1)
    nbytes = bits // 8
    data = [(raw >> (8 * (nbytes - 1 - i))) & 0xFF for i in range(nbytes)]
    return DPTArray(data)


def _encode_payload(payload: Any, dpt: str | None) -> DPTArray | DPTBinary:
    """Encode a value into a KNX payload. With a DPT the value is transcoded;
    without one the payload is treated as raw bytes (int -> DPTBinary)."""
    if dpt is not None:
        if isinstance(payload, str):
            payload_str = payload.strip()
            if dpt.startswith("10"):
                parts = payload_str.split(":")
                if len(parts) >= 2:
                    try:
                        hour = int(parts[0])
                        minutes = int(parts[1])
                        seconds = int(parts[2]) if len(parts) > 2 else 0
                        payload = {"hour": hour, "minutes": minutes, "seconds": seconds}
                    except ValueError:
                        pass
            elif dpt.startswith("11"):
                parts = payload_str.split("-")
                if len(parts) == 3:
                    try:
                        year = int(parts[0])
                        month = int(parts[1])
                        day = int(parts[2])
                        payload = {"year": year, "month": month, "day": day}
                    except ValueError:
                        pass
            elif dpt.startswith("19"):
                if "T" in payload_str:
                    date_part, time_part = payload_str.split("T", 1)
                    date_parts = date_part.split("-")
                    time_parts = time_part.split(":")
                    if len(date_parts) == 3 and len(time_parts) >= 2:
                        try:
                            year = int(date_parts[0])
                            month = int(date_parts[1])
                            day = int(date_parts[2])
                            hour = int(time_parts[0])
                            minutes = int(time_parts[1])
                            seconds = int(time_parts[2]) if len(time_parts) > 2 else 0
                            payload = {
                                "year": year,
                                "month": month,
                                "day": day,
                                "hour": hour,
                                "minutes": minutes,
                                "seconds": seconds,
                            }
                        except ValueError:
                            pass

        if dpt.isdigit():
            spec = _BARE_INT_MAINS.get(int(dpt))
            if spec is not None:
                # bool is an int subclass; a switch word still encodes as 0/1.
                if isinstance(payload, bool):
                    as_int: int | None = int(payload)
                elif isinstance(payload, int):
                    as_int = payload
                else:
                    as_int = None
                if as_int is not None:
                    return _encode_bare_int(as_int, int(dpt), spec[0], spec[1])

        transcoder = DPTBase.parse_transcoder(dpt)
        if transcoder is None:
            raise ValueError(f"Unknown DPT type: {dpt}")
        return transcoder.to_knx(payload)
    if isinstance(payload, int):
        return DPTBinary(payload)
    return DPTArray(payload)


def project_dpt(address: str) -> str | None:
    """The DPT the loaded ETS project assigns to a group address, e.g. "9.001"."""
    if not global_knx_project:
        return None
    dpt = (global_knx_project.get("group_addresses", {}).get(address) or {}).get("dpt")
    if not dpt or dpt.get("main") is None:
        return None
    sub = dpt.get("sub")
    return f"{dpt['main']}.{sub:03d}" if sub is not None else str(dpt["main"])


async def read_group_value_response(address: str, dpt: str | None = None) -> tuple[bool, Any]:
    """Send a GroupValueRead and wait for the answer: (responded, value).

    The value is decoded with the DPT when one is given, otherwise it is the
    raw payload."""
    if xknx_instance is None:
        raise RuntimeError("Not connected to the KNX bus")
    transcoder = None
    if dpt is not None:
        transcoder = DPTBase.parse_transcoder(dpt)
        if transcoder is None:
            raise ValueError(f"Unknown DPT type: {dpt}")
    response = await ValueReader(xknx_instance, GroupAddress(address)).read()
    if response is None:
        return False, None
    value = response.payload.value  # type: ignore[union-attr]
    if transcoder is not None:
        return True, transcoder.from_knx(value)
    return True, value.value


async def send_group_value(address: str, payload: Any, dpt: str | None = None, response: bool = False) -> None:
    """Send a GroupValueWrite (or GroupValueResponse) telegram to the bus."""
    if xknx_instance is None:
        raise RuntimeError("Not connected to the KNX bus")
    encoded = _encode_payload(payload, dpt)
    telegram = XknxTelegram(
        destination_address=GroupAddress(address),
        payload=GroupValueResponse(encoded) if response else GroupValueWrite(encoded),
        source_address=xknx_instance.current_address,
    )
    await xknx_instance.telegrams.put(telegram)


async def read_group_value(address: str) -> None:
    """Send a GroupValueRead telegram; the device's response arrives via the
    normal receive path and updates the stored last value for the GA."""
    if xknx_instance is None:
        raise RuntimeError("Not connected to the KNX bus")
    telegram = XknxTelegram(
        destination_address=GroupAddress(address),
        payload=GroupValueRead(),
        source_address=xknx_instance.current_address,
    )
    await xknx_instance.telegrams.put(telegram)


def _project_file_info(ets_project_file: str | None) -> dict:
    """Project file details for the settings screen (#425).

    Uploads all land on the same fixed path, so the name the user chose is kept
    in a sidecar written at upload time; without one (a file supplied via
    KNX_PROJECT_PATH) the path's own basename is already the real name. The
    import time falls back to the file's mtime, which is when we wrote it.

    Also surfaces what ETS recorded inside the project — its name and last
    modification — which is not the same thing as when it was imported here.
    """
    info: dict = {
        "project_file": ets_project_file,
        "project_loaded": global_knx_project is not None,
        "project_display_name": None,
        "project_imported_at": None,
        "project_ets_name": None,
        "project_ets_last_modified": None,
        "project_created_by": None,
    }

    if ets_project_file:
        info["project_display_name"] = os.path.basename(ets_project_file)
        meta_file = os.path.splitext(ets_project_file)[0] + "_meta.json"
        try:
            with open(meta_file, encoding="utf-8") as f:
                meta = json.load(f)
            info["project_display_name"] = meta.get("original_filename") or info["project_display_name"]
            info["project_imported_at"] = meta.get("imported_at")
        except (OSError, ValueError):
            # No sidecar (or an unreadable one) is normal — fall back to mtime.
            pass
        if not info["project_imported_at"]:
            try:
                mtime = os.path.getmtime(ets_project_file)
                info["project_imported_at"] = datetime.fromtimestamp(mtime, UTC).isoformat()
            except OSError:
                pass

    if global_knx_project:
        ets_info = global_knx_project.get("info") or {}
        info["project_ets_name"] = ets_info.get("name")
        info["project_ets_last_modified"] = ets_info.get("last_modified")
        info["project_created_by"] = ets_info.get("created_by")

    return info


def get_server_config() -> dict:
    """Return the effective server configuration for the status API, with passwords masked."""

    def mask(val: str | None) -> str | None:
        if not val:
            return None
        return "****" if len(val) <= 8 else val[:2] + "*" * (len(val) - 4) + val[-2:]

    knxkeys_file, _ = _resolve_knxkeys_path()
    ets_project_file = os.getenv("KNX_PROJECT_PATH")
    if not ets_project_file and not os.getenv("KNX_PASSWORD"):
        default_file = "/project/knx_project.knxproj"
        if os.path.exists(default_file):
            ets_project_file = default_file

    if STORE_MODE == "external-readonly":
        # Sqlite companion mode: Home Assistant owns the bus connection and
        # the telegram store — reporting the daemon's (nonexistent) bus
        # connection as "Disconnected" here was misleading (#184). Report the
        # live-feed state instead and drop the gateway/security settings that
        # don't apply.
        import ha_live_bridge

        feed = ha_live_bridge.live_feed_status()
        return {
            "mode": "companion",
            "connection": {
                "type": "HOME_ASSISTANT",
                "live_source": feed["source"],
            },
            "security": {},
            "files": _project_file_info(ets_project_file),
            "status": {
                "connected": feed["connected"],
                "write_enabled": False,
                # The store still holds Home Assistant's pre-UTC timestamps (#462).
                "legacy_timestamps": feed.get("legacy_timestamps", False),
            },
        }

    mode = "postgres-companion" if STORE_MODE == "postgres-readonly" else "standalone"
    config: dict[str, Any]
    if bus_disabled():
        # No bus connection on purpose (KNX_CONNECTION_TYPE=NONE): report it
        # as disabled rather than as a "Disconnected" fault, and drop the
        # gateway/security settings that don't apply.
        config = {
            "mode": mode,
            "connection": {"type": "NONE"},
            "security": {},
            "files": _project_file_info(ets_project_file),
            "status": {"connected": False, "bus": "disabled", "write_enabled": False},
        }
    else:
        config = {
            "mode": mode,
            "connection": {
                "type": os.getenv("KNX_CONNECTION_TYPE", "AUTOMATIC"),
                "gateway_ip": os.getenv("KNX_GATEWAY_IP", "AUTO"),
                "gateway_port": int(os.getenv("KNX_GATEWAY_PORT", 3671)),
                "local_ip": os.getenv("KNX_LOCAL_IP"),
                "individual_address": os.getenv("KNX_INDIVIDUAL_ADDRESS"),
                "route_back": os.getenv("KNX_ROUTE_BACK", "false").lower() == "true",
                "multicast_group": os.getenv("KNX_MULTICAST_GROUP", "224.0.23.12"),
                "multicast_port": int(os.getenv("KNX_MULTICAST_PORT", 3671)),
            },
            "security": {
                "knxkeys_file": knxkeys_file,
                "knxkeys_password": mask(os.getenv("KNX_KNXKEYS_PASSWORD")),
                "user_id": os.getenv("KNX_SECURE_USER_ID"),
                "user_password": mask(os.getenv("KNX_SECURE_USER_PASSWORD")),
                "device_password": mask(os.getenv("KNX_SECURE_DEVICE_PASSWORD")),
                "backbone_key": mask(os.getenv("KNX_SECURE_BACKBONE_KEY")),
                "latency_ms": os.getenv("KNX_SECURE_LATENCY_MS"),
            },
            "files": {
                **_project_file_info(ets_project_file),
                "knxkeys_file": knxkeys_file,
                "knxkeys_found": knxkeys_file is not None and os.path.exists(knxkeys_file),
            },
            "status": {
                "connected": is_connected(),
                "bus": bus_state(),
                "write_enabled": write_enabled(),
            },
        }
    if STORE_MODE == "postgres-readonly":
        # The telegram store is a shared, read-only database another process
        # owns and writes to, fed to the live view via LISTEN/NOTIFY — with or
        # without a bus connection of our own (that one is only for writes).
        import pg_listen_bridge

        config["status"]["telegram_store"] = "shared-postgres-readonly"
        config["status"]["live_source"] = "postgres-listen-notify"
        config["status"]["live_connected"] = pg_listen_bridge.live_feed_status()["connected"]
    return config


async def knx_startup():
    global xknx_instance, global_knx_project, project_name_map, _connect_task, _watch_task
    logger.info("Starting KNX Daemon...")

    # Check the database connection first
    conn_check = await store.check_connection()
    if not conn_check.ok:
        logger.error(f"Database connection check failed: {conn_check.message}")
        if conn_check.detail:
            logger.error(f"Database connection details: {conn_check.detail}")
        raise RuntimeError(f"Database connection check failed: {conn_check.message}")

    logger.info("Database connection check succeeded.")

    # Initialize the Telegram Store (including schema creation/renames)
    await store.initialize()
    if STORE_MODE == "postgres-readonly":
        # A plain (unbuffered) read-only PostgresStore has no write-flush loop
        # to start — the writer (e.g. Home Assistant) owns the schema and all
        # writes.
        if await store.needs_migration():
            logger.warning(
                "The telegram store schema needs a migration that only its "
                "owner may run — queries may fail or miss data until then."
            )
    else:
        store.start()

    if bus_disabled():
        # An XKNX instance that is never started: it opens no sockets, but
        # _load_project_data() fills its GA→DPT map, which the telegram import
        # uses to decode values.
        xknx_instance = XKNX()
    await _load_project_data()

    if bus_disabled():
        logger.info("KNX bus connection disabled (KNX_CONNECTION_TYPE=NONE) - read-only viewer")
    else:
        xknx_instance = _create_xknx_instance()
        _connect_task = asyncio.create_task(_start_with_retry())
    # Start background file watcher (project + knxkeys) even while disconnected
    _watch_task = asyncio.create_task(_watch_files())


async def knx_shutdown():
    global xknx_instance, _connect_task, _watch_task
    for task in (_connect_task, _watch_task):
        if task and not task.done():
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task
    _connect_task = None
    _watch_task = None
    if xknx_instance and not bus_disabled():  # a never-started instance has nothing to stop
        logger.info("Stopping KNX Daemon...")
        _connection_log.reset()  # a deliberate stop is not an outage
        await xknx_instance.stop()
    if STORE_MODE == "postgres-readonly":
        await store.close()
    else:
        await store.stop()
