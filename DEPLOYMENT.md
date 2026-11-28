# Deployment Guide

Spectrum KNX is designed as a modular 12-factor application, making it agnostic to whether it is running in Docker, raw Linux, or orchestrated via Kubernetes.

## Prerequisites
No matter the deployment, you will need:
1. An ETS project file (`.knxproj`) parsed by the backend to translate KNX payloads.
2. A database backend — either PostgreSQL (default), or SQLite (no external database required). The **TimescaleDB** extension is optional: when it is available on the PostgreSQL server it is used automatically (hypertable partitioning + native compression); without it, Spectrum KNX runs on plain PostgreSQL with identical functionality.

---

## 1. Docker (Recommended for Standalone Use)
The application provides a ready-to-use production stack that pulls the monolithic image from GHCR.

```bash
# Pull the latest image and start the stack
docker-compose -f docker-compose.yml -f docker-compose.prod.yml up -d
```

### 1.1 Unraid

Unraid can run the same image as a single container with a local SQLite database — no
separate database container. Save the template below as
`/boot/config/plugins/dockerMan/templates-user/SpectrumKNX-Unraid.xml`, then open
**Docker → Add Container**, pick **SpectrumKNX** from the template list, adjust the
settings and apply.

<details>
<summary><code>SpectrumKNX-Unraid.xml</code></summary>

```xml
<?xml version="1.0"?>
<Container version="2">
  <Name>SpectrumKNX</Name>
  <Repository>ghcr.io/martinhoefling/spectrumknx:latest</Repository>
  <Registry>https://ghcr.io/</Registry>
  <Network>bridge</Network>
  <Privileged>false</Privileged>
  <Support>https://github.com/martinhoefling/SpectrumKNX/issues</Support>
  <Project>https://github.com/martinhoefling/SpectrumKNX</Project>
  <Overview>
Spectrum KNX standalone: KNX bus monitor and telegram analyzer.
This Unraid template uses the official GHCR image and SQLite. No separate database container is required.
The project directory is persisted under /mnt/user/appdata/spectrumknx/project.
  </Overview>
  <Category>Network:Management</Category>
  <WebUI>http://[IP]:[PORT:8765]</WebUI>

  <Config Name="Web Port" Target="8765" Default="8765" Mode="tcp" Description="SpectrumKNX web interface port." Type="Port" Display="always" Required="true" Mask="false">8765</Config>

  <Config Name="SpectrumKNX Data" Target="/data" Default="/mnt/user/appdata/spectrumknx/data" Mode="rw" Description="Persistent SQLite database." Type="Path" Display="always" Required="true" Mask="false">/mnt/user/appdata/spectrumknx/data</Config>

  <Config Name="KNX Project" Target="/project" Default="/mnt/user/appdata/spectrumknx/project" Mode="rw" Description="Persistent project directory. The web UI can upload the .knxproj and .knxkeys files here." Type="Path" Display="always" Required="true" Mask="false">/mnt/user/appdata/spectrumknx/project</Config>

  <Config Name="Database URL" Target="DATABASE_URL" Default="sqlite+aiosqlite:////data/spectrum_knx.db" Description="SQLite database connection string." Type="Variable" Display="advanced-hide" Required="true" Mask="false">sqlite+aiosqlite:////data/spectrum_knx.db</Config>

  <Config Name="KNX Connection Type" Target="KNX_CONNECTION_TYPE" Default="AUTOMATIC" Description="AUTOMATIC, TUNNELING, TUNNELING_TCP, TUNNELING_TCP_SECURE, ROUTING or ROUTING_SECURE." Type="Variable" Display="always" Required="true" Mask="false">AUTOMATIC</Config>

  <Config Name="KNX Gateway IP" Target="KNX_GATEWAY_IP" Default="AUTO" Description="IP address of the KNX IP gateway/router, or AUTO." Type="Variable" Display="always" Required="true" Mask="false">AUTO</Config>

  <Config Name="KNX Gateway Port" Target="KNX_GATEWAY_PORT" Default="3671" Description="KNX IP gateway port." Type="Variable" Display="advanced-hide" Required="true" Mask="false">3671</Config>

  <Config Name="KNX Route Back" Target="KNX_ROUTE_BACK" Default="false" Description="Set to true if the gateway's replies do not reach the container in bridge mode." Type="Variable" Display="advanced" Required="false" Mask="false">false</Config>

  <Config Name="KNX Project Path" Target="KNX_PROJECT_PATH" Default="" Description="Leave empty to use the web Project Setup wizard. If set, use /project/filename.knxproj." Type="Variable" Display="always" Required="false" Mask="false"></Config>

  <Config Name="KNX Project Password" Target="KNX_PASSWORD" Default="" Description="Optional ETS project password. Leave empty when using the web upload wizard." Type="Variable" Display="always" Required="false" Mask="true"></Config>

  <Config Name="KNX Keys File" Target="KNX_KNXKEYS_FILE" Default="" Description="Optional .knxkeys path. Leave empty for automatic /project/knx_keys.knxkeys detection or web upload." Type="Variable" Display="advanced" Required="false" Mask="false"></Config>

  <Config Name="KNX Keys Password" Target="KNX_KNXKEYS_PASSWORD" Default="" Description="Optional password for the .knxkeys file." Type="Variable" Display="advanced" Required="false" Mask="true"></Config>

  <Config Name="KNX Allow Write" Target="KNX_ALLOW_WRITE" Default="false" Description="Allow sending GroupValueRead/Write commands. Keep false for initial setup." Type="Variable" Display="always" Required="true" Mask="false">false</Config>

  <Config Name="Log Level" Target="LOG_LEVEL" Default="INFO" Description="DEBUG, INFO, WARNING, ERROR or CRITICAL." Type="Variable" Display="advanced-hide" Required="true" Mask="false">INFO</Config>

  <Config Name="MCP Mode" Target="MCP_MODE" Default="off" Description="off, read-only or read-write. Off is recommended initially because the endpoint has no authentication by default." Type="Variable" Display="advanced" Required="true" Mask="false">off</Config>

  <Config Name="Update Check" Target="UPDATE_CHECK" Default="true" Description="Check GitHub periodically for new stable releases." Type="Variable" Display="advanced-hide" Required="true" Mask="false">true</Config>
</Container>
```

</details>

Notes:

- **Two paths are persisted:** `/data` holds the SQLite database, `/project` the uploaded
  `.knxproj` / `.knxkeys` (and `auth.json` if you enable [authentication](#11-authentication-optional)).
- **Bridge networking:** the template uses Unraid's `bridge` network. Gateway discovery
  (`KNX_GATEWAY_IP=AUTO`) and `ROUTING` rely on multicast, which does not cross the bridge —
  enter the gateway's IP for tunneling, set `KNX_ROUTE_BACK=true` if its replies do not
  arrive, or switch the container to `host` networking for routing.
- **Image tag:** `:latest` is the newest stable release. To run a pre-release, change the
  repository tag as described in [Release channels](#9-release-channels-stable-vs-beta).
  `MCP_MODE` only has an effect from 2.0 on.
- All other variables from [Section 5](#5-configuration-variables-docker--kubernetes) can be
  added as extra variables in the Unraid container form.

Template contributed by [@martmiwp](https://github.com/martmiwp) in
[#466](https://github.com/martinhoefling/SpectrumKNX/issues/466).

---

## 2. Home Assistant Add-on

Spectrum KNX can be installed as a native **Home Assistant Add-on**. This is the easiest way to run it alongside an existing Home Assistant installation. The Add-on bundles everything (Backend + Frontend, plus PostgreSQL + TimescaleDB when needed) into a single container managed by the HA Supervisor.

### 2.1 Installation

1. Open your Home Assistant instance.
2. Navigate to **Settings → Add-ons → Add-on Store**.
3. Click the **⋮** (three dots) menu in the top right corner and select **Repositories**.
4. Add the following repository URL:
   ```
   https://github.com/martinhoefling/SpectrumKNX
   ```
5. Click **Add**, then close the dialog.
6. The **Spectrum KNX** Add-on should now appear in the store. Click on it.
7. Click **Install** and wait for the image to download (this may take a few minutes on first install).

The store lists four add-ons from this repository — a stable and a beta variant of both
the standalone and the companion add-on. Install **Spectrum KNX** unless you deliberately
want pre-release builds; see [Release channels](#9-release-channels-stable-vs-beta).

### 2.2 Configuration

After installation, go to the **Configuration** tab of the Add-on. The following options are available:

| Option | Description | Default |
|---|---|---|
| `KNX_GATEWAY_IP` | IP address of your KNX IP Gateway/Router. Use `AUTO` to scan the network automatically. | `AUTO` |
| `KNX_GATEWAY_PORT` | Port of your KNX IP Gateway. | `3671` |
| `LOG_LEVEL` | Logging verbosity (`DEBUG`, `INFO`, `WARNING`, `ERROR`, `CRITICAL`). | `INFO` |
| `DB_BACKEND` | Storage backend: `POSTGRES` (PostgreSQL; TimescaleDB is used automatically when available) or `SQLITE` (local file, no external database needed). | `POSTGRES` |

Example configuration (YAML view):
```yaml
KNX_GATEWAY_IP: "192.168.1.100"
KNX_GATEWAY_PORT: 3671
LOG_LEVEL: "INFO"
```

### 2.3 Starting the Add-on

1. Go to the **Info** tab and click **Start**.
2. Enable **Show in sidebar** to access the UI directly from the Home Assistant navigation.
3. Optionally, enable **Start on boot** so the Add-on starts automatically after a reboot.

### 2.4 Uploading the ETS Project File

The Add-on uses the built-in **Project Upload Wizard** for ETS project configuration — no file paths or manual mounting required.

1. After starting the Add-on for the first time, open it from the sidebar (or click **Open Web UI**).
2. You will be greeted by the **Project Setup** screen.
3. Click **Choose File** and select your `.knxproj` file exported from ETS.
4. Enter the project password (if the project is password-protected, leave blank otherwise).
5. Click **Upload & Start**.
6. The backend will validate the password against the project file. If the password is incorrect, an error will be shown and you can retry.
7. Once validated, the backend will start decoding KNX bus traffic immediately.

> **Note:** The uploaded project file is persisted in the Add-on's `/data` volume and will survive Add-on restarts and updates. To replace it later, go to **Settings** within the Spectrum KNX UI.

### 2.5 KNX Secure Keys

If your KNX installation uses KNX IP Secure, you can upload a `.knxkeys` file via the web UI. See [Section 6: KNX Secure Keys](#6-knx-secure-keys) for details on the auto-detection, upload, and hot-reload behavior.

### 2.6 Data Persistence

All data is stored in the Add-on's persistent `/data` directory, which is managed by the Home Assistant Supervisor:

| Data | Location | Persisted? |
|---|---|---|
| PostgreSQL / TimescaleDB (when `DB_BACKEND=POSTGRES`) | `/data/postgres/` | ✅ Survives restarts & updates |
| SQLite database (when `DB_BACKEND=SQLITE`) | `/data/spectrum_knx.db` | ✅ Survives restarts & updates |
| Uploaded `.knxproj` file | `/data/project/` | ✅ Survives restarts & updates |
| Uploaded project password | `/data/project/` | ✅ Survives restarts & updates |
| Uploaded `.knxkeys` file | `/data/project/` | ✅ Survives restarts & updates |
| Uploaded keys password | `/data/project/` | ✅ Survives restarts & updates |

> **Important:** Uninstalling the Add-on will delete all data. If you want to keep your telegram history, export it before uninstalling.

> **Backups:** Home Assistant backups copy `/data` while the add-on runs. Before the copy, the
> Supervisor runs the add-on's `backup_pre` hook, which has the backend checkpoint the SQLite
> database and hold off writes until the `backup_post` hook runs after the copy. Telegrams received
> meanwhile are kept in memory and written afterwards, so the database in the backup is consistent.

### 2.7 Database Access
This section applies only when `DB_BACKEND=POSTGRES`.

By default, the internal PostgreSQL database is restricted to `127.0.0.1` for security, as the Add-on runs on the host network. This ensures it is not exposed to your local network.

To connect external tools (e.g., Grafana) to the database, you must access it from the same host or use a SSH tunnel to port `5432`.

### 2.8 Supported Architectures

| Architecture | Supported |
|---|---|
| `amd64` (Intel/AMD) | ✅ |
| `aarch64` (Raspberry Pi 4/5, ARM64) | ✅ |

### 2.9 Companion Add-on (reads Home Assistant's KNX database)

The **Spectrum KNX (HA Companion)** add-on (same repository, separate add-on in the
store) runs the analyzer UI directly on the telegram history that Home Assistant's
own KNX integration records — instead of connecting to the bus and recording a
second copy:

- **No bus connection**: it needs no gateway, tunnel or KNX Secure configuration.
  Live telegrams are streamed from Home Assistant's websocket API
  (`knx/subscribe_telegrams`); after a reconnect, missed telegrams are replayed
  from the database so nothing is lost.
- **No database of its own**: it opens Home Assistant's telegram store
  (`.storage/knx/telegrams.db`) strictly read-only. The Database Maintenance
  screen becomes an info screen — retention and cleanup stay in Home Assistant.
- **Prerequisite**: the KNX integration must be set up in Home Assistant (it
  creates and writes the telegram database).

Options:

| Option | Description | Default |
|---|---|---|
| `LIVE_SOURCE` | `ha_websocket` (push, sub-second), `poll` (interval-poll the database) or `none`. | `ha_websocket` |
| `TELEGRAM_DB_PATH` | Override the telegram database path if auto-detection fails. | auto |
| `LOG_LEVEL` | Backend log level. | `INFO` |
| `COMPANION_MODE` | Marks this install as the companion variant — do not change. | `true` |

An ETS project upload is optional here: live telegram names come resolved from
Home Assistant, and uploading a project additionally enables the building view.

Both add-ons can run side by side (e.g. the standalone one on a dedicated tunnel
for long-term recording, the companion for HA's own history).

**"Telegram times may be wrong" banner.** Home Assistant used to store telegram
timestamps in its local time, while Spectrum KNX reads them as UTC. Until Home
Assistant has converted its database, history appears shifted by your UTC offset
and the live view can repeat or miss telegrams. The companion cannot fix this —
the database belongs to Home Assistant and is opened read-only. Update Home
Assistant to a release whose KNX integration performs the conversion; the banner
(and the matching warning in the add-on log) then clears by itself within a few
minutes, without a restart.

---

## 3. Kubernetes
Example manifests for deploying Spectrum KNX on Kubernetes can be found in the [kubernetes/](kubernetes/) directory.

These templates cover:
- StatefulSets for the Backend and TimescaleDB
- Persistent Volume Claims for data persistence
- Ingress configuration
- Secret management

See the [Kubernetes README](kubernetes/README.md) for specific deployment instructions.

### 3.1 Read-only viewer without a bus connection

Spectrum KNX can run as a pure viewer of a PostgreSQL/TimescaleDB database that another
process writes, typically Home Assistant's KNX integration with the PostgreSQL backend. If
the pod has no network path to the KNX bus (e.g. a cluster in a DMZ), switch the bus
connection off:

```yaml
env:
  - name: STORE_MODE
    value: "postgres-readonly"   # read the shared database, never write to it
  - name: DATABASE_URL
    value: "postgresql+asyncpg://reader:password@timescaledb:5432/knx"
  - name: KNX_CONNECTION_TYPE
    value: "NONE"                # no bus connection at all
  - name: KNX_PROJECT_PATH       # still used for group address and device names
    value: "/knxproj/project.knxproj"
  - name: KNX_PASSWORD
    valueFrom:
      secretKeyRef: { name: spectrumknx-secret, key: KNX_PASSWORD }
```

With `KNX_CONNECTION_TYPE=NONE`:

- No KNX/IP connection is started: no gateway discovery (multicast), no retry loop. The log
  says `KNX bus connection disabled (KNX_CONNECTION_TYPE=NONE) - read-only viewer` once.
- The ETS project is still parsed for names and DPTs, and the project file is still watched
  for changes. `.knxkeys` files are ignored.
- Live updates still arrive through PostgreSQL `LISTEN`/`NOTIFY`; the web UI and the MCP
  endpoint work as usual. Sending and reading on the bus (Write-to-Bus panel, HTTP API, MCP
  bus tools) is refused with `403`.
- The settings page shows *KNX Connection: Disabled*. `/health` and `/health/readiness`
  report `knx_connection.status: "disabled"` and stay `200`, so readiness probes and alerts
  don't trip over the missing bus.

The value works in the other modes too, e.g. in `standalone` to browse an imported or
archived database without a bus.

---

## 4. Debian Package & Windows (SQLite, no Docker)

Both packages run the analyzer as a single process with a local SQLite
database — no PostgreSQL/TimescaleDB, no container runtime. They are built for
every release and attached to the [GitHub release](https://github.com/martinhoefling/SpectrumKNX/releases);
see [PACKAGING.md](PACKAGING.md) for how they are built.

### 4.1 Debian / Ubuntu (amd64, arm64)

Requires Python ≥ 3.13 from the distribution (Debian 13 "trixie" or newer).

```bash
sudo apt install ./spectrum-knx_<version>_<arch>.deb
```

The package installs a systemd service (`spectrum-knx`, enabled and started
automatically) running as its own system user. Locations:

| Path | Purpose |
|---|---|
| `/etc/spectrum-knx/spectrum-knx.env` | configuration (env file, preserved on upgrades) |
| `/var/lib/spectrum-knx/` | SQLite database and uploaded `.knxproj` |
| `/opt/spectrum-knx/` | application + bundled Python venv |

Edit the env file (KNX connection, bind address/port — all variables from
[Section 5](#5-configuration-variables-docker--kubernetes) apply), then
`sudo systemctl restart spectrum-knx`. The web UI listens on port 8765 by
default. Logs: `journalctl -u spectrum-knx`. `apt purge` removes the database
and the service user; `apt remove` keeps them.

### 4.2 Windows (x64)

Unzip `spectrum-knx-<version>-windows-x64.zip` anywhere and run
`spectrum-knx.exe`: a console window shows the logs and the browser opens the
UI (default `http://localhost:8765`). A `README.txt` with the full setup
guide is included in the zip.

- Configuration lives in the `.env` file created next to the exe on first run
  (same variables as [Section 5](#5-configuration-variables-docker--kubernetes)).
- Data (SQLite database, uploaded `.knxproj`) is stored in
  `%LOCALAPPDATA%\SpectrumKNX\`.
- Windows Firewall asks for network permission on first start — required for
  gateway discovery and KNX routing (multicast).
- To upgrade, unzip the new version and copy your `.env` next to the new exe;
  the data directory in `%LOCALAPPDATA%` is untouched by upgrades.

---

## 5. Configuration Variables (Docker / Kubernetes)
You can configure the application via environment variables. These can be set in a `.env` file or directly in your environment.

### DB Connection
| Variable | Description | Default |
|---|---|---|
| `DATABASE_URL` | Full SQLAlchemy connection string. Use `postgresql+asyncpg://...` for PostgreSQL or `sqlite+aiosqlite:////path/to/file.db` for SQLite. When set, `POSTGRES_*` variables are ignored. | N/A |
| `POSTGRES_USER` | PostgreSQL username (used when `DATABASE_URL` is not set) | `knxuser` |
| `POSTGRES_PASSWORD`| PostgreSQL password | `knxpassword` |
| `POSTGRES_DB` | PostgreSQL database name | `knx_analyzer` |
| `POSTGRES_HOST` | PostgreSQL host | `db` |
| `POSTGRES_PORT` | PostgreSQL port | `5432` |

### KNX Settings
| Variable | Description | Default |
|---|---|---|
| `KNX_PASSWORD` | Password for the ETS project file | N/A |
| `KNX_PROJECT_PATH`| Path to the `.knxproj` file | `/project/knx_project.knxproj` |
| `KNX_CONNECTION_TYPE` | Type of connection (`AUTOMATIC`, `TUNNELING`, `TUNNELING_TCP`, `TUNNELING_TCP_SECURE`, `ROUTING`, `ROUTING_SECURE`), or `NONE` for no bus connection at all (read-only viewer, see [3.1](#31-read-only-viewer-without-a-bus-connection)) | `AUTOMATIC` |
| `KNX_GATEWAY_IP` | IP of the KNX IP Gateway (or `AUTO` for scan) | `AUTO` |
| `KNX_GATEWAY_PORT`| Port of the KNX IP Gateway | `3671` |
| `KNX_LOCAL_IP` | Local IP or interface name to bind to | N/A |
| `KNX_INDIVIDUAL_ADDRESS`| Individual address (e.g. `1.1.100`) | N/A |
| `KNX_ALLOW_WRITE` | Allow writing to the bus (Write-to-Bus panel, and MCP bus tools in `read-write` mode). Only effective with a live connection (`standalone` or `postgres-readonly`, not with `KNX_CONNECTION_TYPE=NONE`). | `true` |
| `KNX_ROUTE_BACK` | Enable route back for NAT/Docker bridge | `false` |
| `KNX_MULTICAST_GROUP`| Multicast group for routing | `224.0.23.12`|
| `KNX_MULTICAST_PORT` | Multicast port for routing | `3671` |
| `KNX_KNXKEYS_FILE` | Path to the `.knxkeys` file (auto-detected at `/project/knx_keys.knxkeys` if not set) | N/A |
| `KNX_KNXKEYS_PASSWORD`| Password for the `.knxkeys` file | N/A |
| `KNX_SECURE_USER_ID` | User ID for Secure Tunneling | N/A |
| `KNX_SECURE_USER_PASSWORD`| User Password for Secure Tunneling | N/A |
| `KNX_SECURE_DEVICE_PASSWORD`| Device Password for Secure Tunneling | N/A |
| `KNX_SECURE_BACKBONE_KEY`| Backbone Key (hex) for Secure Routing | N/A |
| `KNX_SECURE_LATENCY_MS`| Latency in ms for Secure Routing | N/A |

### Configuration Examples

#### NAT / Docker Bridge Mode
If your container is running in a bridge network and cannot receive responses from the gateway:
```env
KNX_ROUTE_BACK=true
```

#### KNX Multicast Routing
For installations with IP routers:
```env
KNX_CONNECTION_TYPE=ROUTING
```

#### No bus connection (read-only viewer)
For a viewer of a database another process writes, without network access to the bus
(see [3.1](#31-read-only-viewer-without-a-bus-connection)):
```env
STORE_MODE=postgres-readonly
KNX_CONNECTION_TYPE=NONE
```

#### KNX Secure Tunneling (using knxkeys)
```env
KNX_CONNECTION_TYPE=TUNNELING_TCP_SECURE
KNX_KNXKEYS_FILE=/project/house.knxkeys
KNX_KNXKEYS_PASSWORD=my_secure_password
```

### System Settings
| Variable | Description | Default |
|---|---|---|
| `LOG_LEVEL` | Logging verbosity (DEBUG, INFO, etc.) | `INFO` |
| `APP_IMAGE` | Docker image to pull (Prod Stack only). See [Release channels](#9-release-channels-stable-vs-beta). | `ghcr.io/martinhoefling/spectrumknx:latest` |
| `MCP_MODE` | MCP server for AI agents at `/mcp`: `off`, `read-only`, or `read-write`. See [MCP Server](#7-mcp-server-ai-agents). | `read-only` |

---

## 6. KNX Secure Keys

Spectrum KNX supports **KNX IP Secure** (both Tunneling and Routing) via `.knxkeys` files exported from ETS.

### 6.1 Auto-Detection

When `KNX_KNXKEYS_FILE` is **not** set, the daemon automatically looks for a keyfile at the default path:

```
/project/knx_keys.knxkeys
```

The password is read from:

```
/project/knx_keys_password
```

This means you can simply place the files at those paths (or upload them via the UI) without any environment variable configuration.

### 6.2 Upload via Web UI

If the `KNX_KNXKEYS_FILE` environment variable is **not** set, the Spectrum KNX UI provides an upload wizard accessible from **Settings → KNX Security Keys**:

1. Open the Spectrum KNX web interface.
2. Navigate to **Settings** (via the dropdown menu).
3. Click **Upload / Replace KNX Keys File (.knxkeys)**.
4. Select the `.knxkeys` file exported from ETS and enter the password.
5. Click **Upload & Apply**.

The backend will immediately **reconnect** to the KNX bus using the new credentials. No restart is required.

### 6.3 Hot-Reload

The daemon watches the knxkeys file for changes every 60 seconds. If the file is replaced on disk (e.g., via a volume mount update or a new upload), the daemon will automatically:

1. Detect the file modification
2. Disconnect from the KNX bus
3. Rebuild the secure configuration
4. Reconnect with the new credentials

### 6.4 Secure Configuration Priority

If multiple security methods are configured simultaneously, the daemon uses the following priority:

1. **`.knxkeys` file** — highest priority. If a keyfile is present (via env var or auto-detected), all other manual secure variables are ignored.
2. **Backbone Key** (`KNX_SECURE_BACKBONE_KEY`) — used for Secure Routing if no keyfile is present.
3. **Manual Tunneling Credentials** (`KNX_SECURE_USER_ID` + `KNX_SECURE_USER_PASSWORD`) — lowest priority.

Conflicts are logged as warnings.

---

## 7. MCP Server (AI Agents)

Spectrum KNX ships a built-in [Model Context Protocol](https://modelcontextprotocol.io)
(MCP) server so AI agents — Claude Desktop, Cursor, and other MCP clients — can query
your KNX data in natural language. It is mounted at **`/mcp`** over the Streamable HTTP
transport, on the same host and port as the web UI and REST API.

### 7.1 Enabling it

The server is controlled by the `MCP_MODE` environment variable:

| `MCP_MODE` | Behaviour |
|---|---|
| `off` | Endpoint is not mounted. |
| `read-only` *(default)* | Query and introspection tools only — never writes to the bus. |
| `read-write` | Additionally enables tools that transmit on the bus (group value read/write). |

```bash
# .env
MCP_MODE=read-only
```

When enabled, the endpoint is served at `http://<host>:<BIND_PORT>/mcp/` (default port
`8765`). Both `/mcp` and `/mcp/` work — the bare form redirects (307) to the trailing-slash
form, so a client that follows redirects can use either.

**Home Assistant add-on:** use the direct port, `http://<ha-host>:8765/mcp/`. Ingress
(the "Open Web UI" link) serves the user interface only — it sits behind Home Assistant
authentication under `/api/hassio_ingress/<token>/`, so an MCP client cannot connect
through it.

> ⚠️ **Enabled by default and unauthenticated.** With `MCP_MODE` unset the server runs
> in `read-only` mode, so `/mcp` is exposed out of the box, and the endpoint has **no
> authentication** — anyone who can reach it can call its tools. Expose it only on a
> trusted network, or behind a reverse proxy / VPN that enforces access control. Set
> `MCP_MODE=off` to disable it entirely. In `read-write` mode an agent can send
> telegrams onto your KNX bus, so turn it on deliberately.

### 7.2 Available tools

**Read-only** (available in both `read-only` and `read-write` modes):

*Telegram store:*

| Tool | Description |
|---|---|
| `query_telegrams` | Search stored telegrams by time range, source/destination, type, direction and DPT (paginated). |
| `get_last_values` | The most recent telegram for each group address. |
| `get_store_stats` | Telegram count, covered time range, on-disk size, backend and retention. |
| `get_store_capabilities` | What the storage backend supports (time range, pagination, size, …). |
| `count_telegrams` | Total number of stored telegrams. |

*ETS project* (requires a loaded `.knxproj`):

| Tool | Description |
|---|---|
| `get_project_info` | Project name, tool version and object counts. |
| `list_group_addresses` | Group addresses with names and DPTs (paginated, filterable). |
| `describe_group_address` | Full detail for a single group address. |
| `list_devices` | Devices in the project (paginated, filterable). |
| `list_communication_objects` | Communication objects and their group-address links. |
| `get_topology` | Area / line / device topology. |
| `list_locations` | Building structure (buildings, floors, rooms). |
| `list_functions` | ETS functions / functional blocks (paginated, filterable). |
| `describe_function` | Detail for a single function, including its group-address roles. |

*DPT & connection:*

| Tool | Description |
|---|---|
| `list_dpts` | Known data point types (filter by main type or free text). |
| `describe_dpt` | Detail for a DPT — unit, range, enum options, complex-type schema. |
| `encode_value` | Encode a Python value with a DPT into its raw payload bytes. |
| `decode_payload` | Decode raw payload bytes (or an integer for 6-bit DPTs) with a DPT. |
| `get_connection_status` | Current KNX connection state. |
| `get_server_config` | SpectrumKNX connection and security configuration (secrets masked). |

**Read-write** (`MCP_MODE=read-write` only) additionally exposes tools that read and
write group values on the live bus. They require an active bus connection, and the
write tools also need `KNX_ALLOW_WRITE=true` (see [KNX Settings](#knx-settings)).

| Tool | Description |
|---|---|
| `read_group_value` | Read a group address from the bus (sends a `GroupValueRead`, waits, DPT-decodes the response). |
| `send_group_value_read` | Queue a `GroupValueRead` on the bus (fire-and-forget). |
| `send_group_value_write` | Write a value to a group address (queues a DPT-encoded `GroupValueWrite`). |

The server also exposes project **resources** and canned **prompts** — see [§7.4](#74-resources--prompts).

### 7.3 Connecting a client

Point any MCP client that speaks **Streamable HTTP** at the endpoint URL. For example,
a Cursor / generic `mcp.json`:

```json
{
  "mcpServers": {
    "spectrum-knx": {
      "url": "http://<host>:8765/mcp/"
    }
  }
}
```

For clients that only speak stdio (for example Claude Desktop), bridge with
[`mcp-remote`](https://github.com/geelen/mcp-remote):

```json
{
  "mcpServers": {
    "spectrum-knx": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "http://<host>:8765/mcp/"]
    }
  }
}
```

Once connected, the client lists the tools above and can call them — for example
_"how many telegrams are stored and over what period?"_ or _"show the last value for
every light group address."_

### 7.4 Resources & prompts

Beyond tools, the server publishes read-only **resources** (bulk project context an
agent can pull) and **prompts** (ready-made task templates). Both are available in
`read-only` and `read-write` modes.

**Resources** — snapshots of the loaded ETS project as JSON. When no project is
configured each returns `{"status": "no_project_loaded"}`.

| Resource URI | Contents |
|---|---|
| `knx://project` | Light index: project metadata and per-section object counts. |
| `knx://project/group-addresses` | Group addresses with names, DPTs and metadata. |
| `knx://project/devices` | Devices keyed by individual address. |
| `knx://project/topology` | Area / line topology. |
| `knx://project/locations` | Building and room structure. |
| `knx://project/functions` | Functions / functional blocks and their group-address roles. |

**Prompts** — each prepends a short KNX domain primer so the agent has context.

| Prompt | Purpose |
|---|---|
| `analyze_bus_traffic(hours)` | Steer a read-only analysis of recent traffic (volume, busy addresses, anomalies). |
| `find_group_addresses_without_dpts` | Audit the project for group addresses missing a DPT. |

---

## 8. Health Monitoring & Kubernetes Probes

Spectrum KNX includes a health check endpoint for monitoring systems, load balancers, and Kubernetes probes:

- **Endpoints:**
  - `/health` or `/api/health`: Full health check endpoint. Returns HTTP `200 OK` when healthy, or HTTP `503 Service Unavailable` when degraded or unhealthy.
  - `/health/liveness` or `/api/health/liveness`: Liveness probe. Checks core process and database reachability.
  - `/health/readiness` or `/api/health/readiness`: Readiness probe. Checks database reachability and active KNX bus connection status. With `KNX_CONNECTION_TYPE=NONE` the bus check reports `"status": "disabled", "connected": null` and does not fail the probe.

- **Response Payload:**
  ```json
  {
    "status": "ok",
    "timestamp": "2026-08-14T22:18:00.123456+00:00",
    "version": "1.0.0",
    "store_mode": "standalone",
    "checks": {
      "database": {
        "status": "ok",
        "error": null
      },
      "knx_connection": {
        "status": "ok",
        "connected": true
      },
      "telegrams": {
        "status": "ok",
        "last_received_at": "2026-08-14T22:15:00+00:00",
        "seconds_since_last_telegram": 180.0
      }
    }
  }
  ```

- **Kubernetes Probes Example:**
  ```yaml
  livenessProbe:
    httpGet:
      path: /health/liveness
      port: 8765
    initialDelaySeconds: 15
    periodSeconds: 10
  readinessProbe:
    httpGet:
      path: /health/readiness
      port: 8765
    initialDelaySeconds: 10
    periodSeconds: 5
  ```


## 9. Release Channels (Stable vs Beta)

Spectrum KNX publishes two channels. **Stable** is the default everywhere; **beta**
(pre-release) builds are opt-in and are never offered to a stable install.

Pre-release versions carry a semver suffix — `2.0.0-beta.7` — and are marked as
pre-releases on the [GitHub releases page](https://github.com/martinhoefling/SpectrumKNX/releases).

### 9.1 Docker

The `:latest` tag always points at the newest **stable** release. It never moves to a
beta. To run a pre-release, pin the version explicitly:

```bash
# .env — stable (default)
APP_IMAGE=ghcr.io/martinhoefling/spectrumknx:latest

# .env — opt in to a specific pre-release
APP_IMAGE=ghcr.io/martinhoefling/spectrumknx:2.0.0-beta.7
```

Then recreate the container:

```bash
docker compose pull && docker compose up -d
```

> The shipped `docker-compose.yml` sets `pull_policy: always` on the app service, so
> `docker compose up -d` re-pulls a moved tag instead of silently reusing the cached
> local image. If you maintain your own compose file and an update appears to do
> nothing, this is usually why.

To go back to stable, set `APP_IMAGE` back to `:latest` (or a specific stable version)
and recreate the container. Note that a beta may have migrated the database to a newer
schema; downgrading is not supported without restoring a backup.

### 9.2 Home Assistant add-on

The add-on repository provides both channels as **separate add-ons**. Install the one
matching the channel you want — not both:

| Add-on | Channel |
| --- | --- |
| **Spectrum KNX** | stable |
| **Spectrum KNX (Beta)** | pre-release |
| **Spectrum KNX (HA Companion)** | stable |
| **Spectrum KNX (HA Companion, Beta)** | pre-release |

There is no image tag to change — Home Assistant updates each add-on to the version its
channel points at, and the usual add-on **Update** button does the right thing for the
channel you installed.

To switch channels, uninstall the current add-on and install the other one. Take a
backup first: the two are separate add-ons with separate data.

### 9.3 The in-app update notification

The update check only offers releases from the channel you are already on: a stable
install is never told to move to a beta, and a beta install is offered newer betas (and
the final stable release once it ships). Running a pre-release is labelled **BETA** in
the update dialog.

Inside the Home Assistant add-on the notification points at the add-on page, since
updates are applied from the add-on store rather than by pulling an image.

Set `UPDATE_CHECK=false` to disable the check entirely (no outbound request is made).

## 10. PostgreSQL Major Versions & Upgrades

> Applies only to `DB_BACKEND=POSTGRES`. SQLite installs and the HA Companion add-on
> (which reads Home Assistant's own database) are unaffected.

A PostgreSQL **data directory can only be opened by the major version that created it**.
Pointing a newer PostgreSQL at an existing directory does not upgrade it — the server refuses
to start. Moving between major versions always requires an explicit data migration.

Current versions:

| Deployment | PostgreSQL | Migration |
| --- | --- | --- |
| Home Assistant add-on | 18 | automatic, on first start |
| Docker Compose (`docker-compose.yml`) | 18 | one script, startup blocked until done |
| Kubernetes (`kubernetes/timescaledb-sts.yaml`) | 16 | by hand, not covered |

### 10.1 Home Assistant add-on — automatic

The add-on carries both the new and the previous PostgreSQL major. On the first start after an
upgrade that changes the major, it **migrates the database automatically** and then starts
normally. On a large store this takes several minutes; the add-on log shows the progress.

> **Take a Home Assistant backup before updating.** The migration is designed to fail safe, but
> a backup is the only thing that protects against the unexpected.

How it protects your data:

- The migration **copies**; your original cluster is not modified.
- Nothing is swapped in until the new cluster is fully built.
- Any failure leaves the installation exactly as it was, and the add-on refuses to start with an
  explanation rather than coming up with an empty database.
- After a successful migration the previous cluster is **kept** as `/data/postgres.old-<major>`.
  It is never deleted automatically — remove it yourself once you are satisfied, to reclaim the
  space.

The migration needs room for a second copy of the database. If there is not enough free space it
refuses up front and changes nothing — free some space and restart the add-on.

Do not stop the add-on while a migration is running.

### 10.2 Docker Compose — one script

New installations get **PostgreSQL 18**. If you already have a `knx_db_data` volume from an
older major, you must migrate it — you own the database container, so this is a step you run.

**You will not fail silently into it.** A preflight container compares the volume's actual
version against the configured image before the database starts, and stops the stack with
instructions on a mismatch:

```
============================================================
PostgreSQL version mismatch — refusing to start.

  your data was written by PostgreSQL 15
  the configured image expects PostgreSQL 18

Nothing has been changed and no data has been lost.
...
============================================================
```

That guard matters more than it looks. PostgreSQL 18 images moved their data directory to
`/var/lib/postgresql/<major>/docker` and expect the volume mounted one level up, whereas 17 and
older use `/var/lib/postgresql/data`. Without the check, a pg18 image pointed at an old volume
would not fail — it would quietly **initialise an empty cluster alongside your untouched data**,
which looks exactly like data loss.

#### Migrating

```bash
docker compose down
SOURCE_VOLUME=<project>_knx_db_data packaging/pg-migrate/compose-migrate.sh
```

Run it from the repository root; it prints the exact `docker-compose.yml` and `.env` edits to
make when it finishes. Omit `SOURCE_VOLUME` and it will try to work the volume name out, listing
the candidates if it cannot.

What it does, and why this route rather than `pg_upgrade`: it starts your existing cluster and a
fresh PostgreSQL 18 one side by side, copies the schema and the four Spectrum KNX tables across,
and re-points Compose at the new volume. **Your original volume is only ever read from**, so
rollback is a one-line edit and nothing needs restoring.

`pg_upgrade` is deliberately not used here. The stock `timescale/timescaledb` images are
Alpine/musl and their clusters report `lc_collate=en_US.utf8`, which musl treats as byte ordering
while glibc treats as linguistic ordering. Migrating them with Debian-based `pg_upgrade` binaries
would rebuild system catalog indexes under glibc collation, to be served afterwards under musl.
Copying the data through same-family images avoids the question entirely, because every index is
rebuilt in its final environment.

TimescaleDB's own catalog is not carried across and does not need to be: Spectrum KNX rebuilds
its hypertable and compression policy on the next start. Expect the first minutes after
migration to be busy while it does.

#### Staying on your current version

Set all three in `.env` — the mount path matters, per the layout change above:

```bash
DB_IMAGE=timescale/timescaledb:latest-pg15
EXPECTED_PG_MAJOR=15
DB_DATA_MOUNT=/var/lib/postgresql/data
```

### 10.3 Kubernetes

**Manual.** No migration tooling is provided for Kubernetes deployments — a major upgrade of the
TimescaleDB StatefulSet is yours to plan and execute against the PVC, using the standard
PostgreSQL approaches (`pg_upgrade`, or `pg_dump`/`pg_restore` into a new StatefulSet).

One thing worth knowing if you do it by hand: Spectrum KNX **rebuilds its own TimescaleDB state on
startup**. `telegrams` is converted to a hypertable (`migrate_data => TRUE`) and the compression
policy is re-applied every time the application initialises. So a plain logical dump/restore of the
four tables (`telegrams`, `last_ga_telegrams`, `string_lookup`, `store_metadata`) into a fresh
cluster is sufficient — you do not need to preserve TimescaleDB's own catalog, and the extension
version does not have to match.

## 11. Authentication (Optional)

**Off by default.** Nothing changes for an existing installation unless you switch it on. Two
switches, independent of each other:

- **UI login** — username and password for the web interface and its API.
- **MCP token** — a bearer token for `/mcp`, which is otherwise open (see §7).

### 11.1 Turning UI login on

Settings → *Login* → enter a username and password → **Enable login**.

Creating the first account and enabling login are a **single step**, so there is never a moment
where authentication is on but nobody owns it.

> **Create the account before forcing login on.** If you set `AUTH_UI_ENABLED=true` (or the add-on
> option `AUTH_UI: "on"`) on an installation that has no account yet, account creation is treated
> as a guarded action like any other: it is reachable only through Home Assistant ingress, or after
> setting the flag back to `auto`/`off` for the setup step. That is deliberate — an open
> account-creation endpoint on an instance that reports "login required" would let anyone who can
> reach the port claim it. The settings panel warns while an instance is in that state.

Further accounts can be added afterwards from the same panel. All accounts are equal — there are
no roles.

### 11.2 What stays reachable without logging in

| Path | Why |
| --- | --- |
| `/health`, `/health/liveness`, `/health/readiness` (+ `/api` variants) | Kubernetes probes send no credentials (§8) |
| `/api/version` | Needed to render before login |
| The web assets themselves | They only draw the login screen |

Everything else under `/api/` — and the `/ws/telegrams` live feed — needs a session.

### 11.3 Home Assistant add-on

**Requests through ingress are already authenticated.** Home Assistant has logged the user in and
the add-on is admin-only, so opening it from the sidebar never asks for a second password.

UI login therefore only matters if you reach the add-on directly on its port (8765) rather than
through Home Assistant.

This is decided by the address the request comes from — Home Assistant's Supervisor proxies ingress
from `172.30.32.2` — and never by a request header, which any client could send. Override with
`AUTH_INGRESS_PEER` if your setup differs.

### 11.4 Locked out? Turn the flag off

Losing the admin password does not mean losing the installation.

**Home Assistant add-on:** set the **`AUTH_UI`** option to `off` in the add-on configuration and
restart. Login is skipped, accounts are kept. Change the password in Settings, then set `AUTH_UI`
back to `auto`.

**Docker / Debian / Windows:** set `AUTH_UI_ENABLED=false` and restart, with the same effect.

```bash
# .env
AUTH_UI_ENABLED=false
```

Only as a last resort, delete `auth.json` from the state directory (next to the ETS project — see
below). That resets accounts **and** the MCP and API tokens.

Passwords are stored as scrypt hashes and cannot be read back or edited by hand; there is
deliberately no way to write a plaintext password into the file.

### 11.5 MCP token

Settings → *MCP token* → **Generate**. The token is displayed **once** and stored only as a hash —
if you lose it, generate a new one.

Then point the client at it:

```json
{
  "mcpServers": {
    "spectrum-knx": {
      "url": "http://<host>:8765/mcp/",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}
```

Alternatively set `AUTH_MCP_TOKEN` in the environment, which takes precedence and needs no
writable state directory — useful with Kubernetes secrets. While it is set, the token cannot be
managed from the UI.

The **API token** for the [HTTP API for automations](#12-http-api-for-automations) works the same
way: Settings → *API token* → **Generate**, or `AUTH_API_TOKEN` in the environment. The two tokens
are separate on purpose — neither one opens the other endpoint, and neither opens the UI.

### 11.6 Where state is kept

`auth.json`, owner-readable only, in the same directory as the ETS project: `/project` for Docker
and the add-on (persisted at `/data/project` there), or alongside `KNX_PROJECT_PATH` for the
Debian package. It is deliberately **not** in the database — the telegram store is read-only in
companion modes, and file storage keeps login working when the database does not.

Home Assistant backups include it. Sessions are held in memory, so restarting asks everyone to log
in again.

### 11.7 Configuration variables

| Variable | Description | Default |
| --- | --- | --- |
| `AUTH_UI_ENABLED` | Force UI login on or off, overriding the stored setting. Unset means "use the stored setting". | unset |
| `AUTH_MCP_TOKEN` | Supply the MCP token directly; takes precedence over the stored one. | unset |
| `AUTH_API_TOKEN` | Supply the token for the [HTTP API](#12-http-api-for-automations) directly; takes precedence over the stored one. | unset |
| `AUTH_COOKIE_SECURE` | Mark the session cookie `Secure`. Only for HTTPS deployments — on plain HTTP the cookie would never be sent. | `false` |
| `AUTH_INGRESS_PEER` | Address Home Assistant ingress is expected to arrive from. | `172.30.32.2` |
| `AUTH_STATE_DIR` | Override where `auth.json` is kept. | next to the ETS project |

> **Reverse proxies.** Every launcher starts uvicorn with `--no-proxy-headers`, deliberately.
> uvicorn otherwise trusts `X-Forwarded-For` from loopback and rewrites the client address — the
> very address the Home Assistant ingress bypass is decided on. Re-enabling proxy headers, or
> widening `--forwarded-allow-ips`, means the peer address is no longer something a client cannot
> choose, so revisit the ingress check first. A test asserts the flag is present in every
> launcher, because this cannot be detected from inside the application.
>
> The practical consequence of the flag: behind a reverse proxy, requests are attributed to the
> proxy's address rather than the real client. That affects only login throttling, which becomes
> per-proxy instead of per-client.

### 11.8 CORS

`CORS_ORIGINS` defaults to `*`. With a wildcard, **credentialed cross-origin requests are
refused** — the browser is not told it may send cookies. That is intentional: a wildcard paired
with credentials lets any website read authenticated responses.

Set `CORS_ORIGINS` to an explicit, comma-separated list of origins if you genuinely need
credentialed cross-origin access; credentials are then offered to those origins only. The bundled
UI does not need this — it is served from the same origin, and dev mode goes through Vite's proxy.

---

## 12. HTTP API for Automations

Two endpoints let other systems — a script, Node-RED, a logic engine, anything that can make an
HTTP request — write to and read from the KNX bus. They live under `/api/v1/` and their request
and response format is kept stable. The other `/api/...` endpoints belong to the web UI and may
change with it; do not build on them.

Both need a live bus connection and `KNX_ALLOW_WRITE=true` (see [KNX Settings](#knx-settings)).
They are not available in the Home Assistant companion add-on, which has no bus connection of
its own — use Home Assistant's `knx.send` there.

### 12.1 Access

| Setup | `/api/v1/` accepts |
| --- | --- |
| No login, no API token | any request — as open as the rest of the installation |
| API token set | requests with `Authorization: Bearer <token>` |
| UI login on, no API token | logged-in browser sessions only |
| UI login on and API token set | the token, or a logged-in session |

Create the token under Settings → *API token* → **Generate** (shown once), or set
`AUTH_API_TOKEN` — see [11.5](#115-mcp-token). The token opens these endpoints and nothing else.

Setting an API token does not by itself protect the web UI or the UI's own endpoints. If the
port is reachable by anything you do not trust, turn on [UI login](#111-turning-ui-login-on) too.

### 12.2 Write a value

```bash
curl -X POST http://<host>:8765/api/v1/knx/write \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"address": "1/2/3", "value": 21.5, "dpt": "9.001"}'
```

```json
{ "status": "sent", "address": "1/2/3", "dpt": "9.001" }
```

| Field | |
| --- | --- |
| `address` | Group address, e.g. `"1/2/3"`. |
| `value` | The decoded value for the DPT: `true`, `50`, `21.5`, `"12:30:00"` (DPT 10), `"2026-01-31"` (DPT 11). |
| `dpt` | Optional. Without it the DPT the loaded ETS project assigns to the address is used. If the project does not know the address either, the value is sent raw: an integer as a 6-bit payload, a list of integers as bytes. |

The response's `dpt` tells you which DPT was used (`null` for a raw send). `sent` means the
telegram was handed to the bus connection; KNX group communication has no end-to-end
acknowledgement.

### 12.3 Read a value

```bash
curl -X POST http://<host>:8765/api/v1/knx/read \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"address": "1/2/3"}'
```

```json
{ "status": "ok", "address": "1/2/3", "dpt": "9.001", "value": 21.5 }
```

This sends a GroupValueRead and waits for a device to answer. `dpt` is optional and resolved as
for writing; without any DPT the raw payload is returned. Pass `"wait": false` to only trigger
the read and return immediately.

### 12.4 Errors

| Status | Meaning |
| --- | --- |
| `400` | Invalid address, unknown DPT, or a value that does not fit the DPT. `detail` says which. |
| `401` | Missing or wrong token. |
| `403` | Sending to the bus is disabled (`KNX_ALLOW_WRITE=false`) or there is no bus connection (`KNX_CONNECTION_TYPE=NONE`). |
| `409` | Not connected to the KNX bus. |
| `504` | Read only: no device answered. |
