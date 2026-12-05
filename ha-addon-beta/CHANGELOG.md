# Changelog

## 2.0.0-beta.18

### Added

- **New workspace: filter sets, Focus panel and telegram table** (by @devTabSel). The monitor
  is laid out as Filter | content | Focus, each panel collapsible on its own:
  - Several filter sets combine with OR between sets and AND within a set, so e.g. lighting
    *or* HVAC can be watched side by side.
  - The rebuilt telegram table has quick-info and quick-filter bars and a buffer overview.
  - The new Focus panel lists targets and sources.
  - (#579)
- **Workspace tabs and independent charts** (by @devTabSel):
  - Monitor, Send, Settings and Building Structure are workspace tabs.
  - Visualization charts are independent of each other and can be grouped.
  - Lists, trees and filters share one click model: Plain replaces, Ctrl/Cmd adds, Shift selects
    a range, Alt runs the action.
  - (#583)
- **CSV export for Excel**: with `;`, addresses are written as text, so Excel no longer turns
  them into dates. New `date`, `time` and `delta_ms` columns give the wall-clock time and the gap
  to the previous row (#537).

### Fixed

- **Visualization: curves and time axis vanished** after a data or series update, until
  Linear/Dots was toggled. A rebuilt chart now gets its time range again (#585).
- **Quick filter**: patterns with characters like `( ) .` were rewritten as a regex on every
  reload (#582).
- **Shared links** no longer overwrite your own chart selection. The legend filter icon works
  while the master filter is off, and Back/Forward restores Last Seen (#584).

## 2.0.0-beta.17

### Fixed

- **Binary States Timeline: lowest bar cut off**: the chart was 30 px shorter than its rows, so
  the bottom bar was clipped. On HiDPI screens the bars are now also drawn at full height and
  line up with the names next to them (#536).

## 2.0.0-beta.16

### Added

- **Building structure: folders as in ETS**: communication objects now sit in the channels *and*
  folders ETS shows, e.g. *Groups → G1, Kitchen → Behaviour* on a DALI gateway, instead of one
  flat list per channel. A folder has its own target filter button; the search opens the folders
  down to the match (#296).
- **Building structure: trades (Gewerke)**: when the ETS project uses trades, a *Locations |
  Trades* switch shows the trades tree with its devices, plus the devices in no trade. A trade
  filters its devices as sources, or their group addresses as targets (#420).
- **History Search: load around a time point**: enter one time, to the second, and an offset
  before and after it (remembered, default −1 h / +30 min). *Load Around Time Point* loads that
  window and centers the list on the time (#566).

### Changed

- **Δt context is remembered**: the before/after values of the Time-Delta-Context are kept for
  new browser windows (#530).
- **CSV with `;` uses decimal commas**: numbers in the value columns are written as `22,5`, so
  German Excel no longer reads them as dates (#537).

### Fixed

- **Gap in the telegram list after the computer slept**: closing a laptop's lid could mark the
  whole sleep as already loaded, so neither reconnecting nor loading history filled the gap. The
  time is now fetched from the database; windows wrongly marked by earlier versions are refetched
  once.
- **Filter pane scrollbar**: the resize handle no longer covers the scrollbar, so the scrollbar
  can be grabbed again (#533).

## 2.0.0-beta.15

### Added

- **Send panel: one scheduled job per row**: every row of the Write-to-Bus panel runs its own
  delayed or cyclic job, and several rows can run at the same time. A job can also be a
  GroupValueRead; Ctrl/Cmd-click on *Read* switches a row to GroupValueResponse. Each row has its
  own status column with countdown, send counter, cancel and a jump to the telegram; *Cancel all*
  sits in the header. Ctrl/Cmd-click on *+* duplicates a row, on *−* resets only that row (#550,
  #557).
- **Send popover in the telegram list**: the send icon of a row opens a popover with value,
  `delay` and `every`, linked to a panel row, including the status of a running job. The icon is
  blue while the group address is in the panel and green while a job runs (#557).
- **DPT field with designations**: the send panel resolves a group address and its name against
  each other and shows the DPT with its name (`9.001 Temperature`). DPTs with few values get named
  buttons instead of a value field; date and time DPTs get their own picker (#544, #557).
- **No bus connection (Docker / Kubernetes)**: `KNX_CONNECTION_TYPE=NONE` runs Spectrum KNX as a
  pure viewer without any KNX/IP connection: no gateway discovery, no retries. Meant for
  `STORE_MODE=postgres-readonly` installs that read Home Assistant's database from a network
  without access to the bus. The settings page shows *KNX Connection: Disabled*, and
  `/health/readiness` stays OK. See DEPLOYMENT.md, section 3.1 (#569).

### Changed

- **DPT values by name**: 1-, 2- and 4-bit values show the names of their DPT subtype (up/down,
  true/false, direction and step code) instead of a generic on/off, also on the write buttons
  (#545).
- **Composite DPT values** (e.g. 3.007 dimming, 18.001 scene control, 232.600 RGB) are stored as
  structured values and shown as `red 1, green 2, blue 3`. Telegrams already stored keep their old
  text (#548).
- **One look for values and event types**: value, Write/Response/Read and the read phase use the
  same display in the table, the overlays, the panel and the popover (#551, #557).
- **Smoother live list**: pausing, resuming and scrolling while telegrams arrive feed new rows in
  a few at a time instead of jumping to the live edge, and the live list keeps up with busy buses
  (#554, #563).
- **Storage library `knx-telegram-store` 0.16.0**: live updates for `postgres-readonly` now come
  from a row-level trigger (the statement-level one stayed silent for one Home Assistant writer),
  unstorable telegrams are dropped instead of blocking the buffer, and the SQLite startup passes
  check free disk space first (#561).
- The Docker image runs on Python 3.15 (#541).

### Fixed

- **Live pill count**: the jump-to-live pill counts only telegrams newer than the newest one on
  screen and stays hidden while the list follows live (#546).
- **TimescaleDB packages in the add-on image**: the TimescaleDB loader is pinned to the
  extension version. A newer loader would point the extension at a version that isn't installed
  (#562).

## 2.0.0-beta.14

### Fixed

- **Telegrams of DPT 2.x group addresses stopped all recording**: a 1-bit controlled value
  (DPT 2.x, e.g. 2.001 switch control) could not be written to the database. The failed write
  was retried over and over, so no further telegrams were stored, *History failed* appeared and
  the log filled with database errors. These values are now stored as control and value and
  shown as e.g. *on (control)* (#534).

## 2.0.0-beta.13

### Added

- **CSV export**: the info bar of the telegram list (ⓘ in the column header) has a *CSV* button
  that downloads exactly the rows of the current view, with all filters, the Quick Filter and the
  Δt context applied. *Import / Export* can also export the database as CSV next to ETS6 XML,
  with `;` or `,` as separator (#522).
- **Binary timeline: click a GA name** in the legend of the binary timeline or events chart to
  add it to the target filter and jump to its newest telegrams in the list (#521).

### Changed

- **Binary timeline: full GA names**: the label column grows with the longest GA name (up to
  280 px) instead of cutting names after about 17 characters; hovering a name shows it in full
  with its address. *On*/*Off* is written in the visible part of a bar (#521).
- **Storage library `knx-telegram-store` 0.15.2**: the SQLite write-ahead log is truncated after
  old telegrams are evicted.

### Fixed

- **Δt context with the Quick Filter**: the Quick Filter removed the context rows around its
  matches again. Quick Filter matches now anchor the Time-Delta-Context like main-filter matches,
  in the Group Monitor and in History Search (#520).
- **Consistent Home Assistant backups**: Home Assistant copies the add-on's data while it runs.
  With `DB_BACKEND: SQLITE`, the add-on now checkpoints its telegram database before the copy and
  holds off writes until the copy is done; telegrams received meanwhile are written afterwards
  (#519).

## 2.0.0-beta.12

### Added

- **Colour per target filter**: every group address in the *Active filters* list has a colour
  swatch. Telegrams to a coloured address get a bar in that colour on the left of the row, in the
  Group Monitor and in History Search. Colours are remembered in the browser (#509).
- **Building Structure: tick devices and hide the rest**: tick devices, then *Only ticked* shows
  just those devices with their rooms opened, so a sender and a receiver sit directly under each
  other. *Untick all* brings the whole building back (#505).
- **Warning when KNX Data Secure keys are missing**: with a secure tunnel but no loaded keyring
  (file or password missing), Data Secure group telegrams are dropped silently by the bus library.
  The log now says so when connecting; a stale keyring password is removed when a keyring is uploaded
  without one (#513).

### Changed

- **Bus outages are reported once**: while the gateway is unreachable, the log no longer gets two
  lines per reconnect attempt (about 57,000 a day). An outage is logged when it starts, as a
  reminder every 10 minutes, and when the connection is restored, with its duration (#504).
- **Storage library `knx-telegram-store` 0.15.1**: SQLite stores timestamps as integer
  microseconds, about a quarter smaller. A standalone SQLite database is **converted in place on
  the first start**; this ends with a `VACUUM` and needs free disk of about the database size, and
  an older version cannot read the database afterwards. PostgreSQL is unchanged.

### Fixed

- **Licence in the package metadata**: declared as GPL-3.0, like the repository; it said MIT.

## 2.0.0-beta.11

### Added

- **Resizable charts**: drag the bottom edge of a metric chart in the visualization to change its
  height; double-click resets it. The height is remembered per chart (#185).

### Changed

- **Play / pause sits with the buffer actions** in the header, next to clear and load history, so
  it can be reached from every panel (#374).
- **Last Seen Values is live or frozen**: live shows each matching telegram as it arrives, without
  the former 10-second refresh; frozen keeps the list and shows how many newer telegrams are
  waiting (#374).

### Fixed

- **Password-protected ETS project could not be uploaded** in the Windows and Debian packages
  ("Incorrect password or invalid file"): the stored password is now read when `KNX_PROJECT_PATH`
  is set (#502).
- **Debian package**: the service failed to start because `greenlet` was missing; 2.0.0-beta.10
  shipped without a `.deb` for that reason (#498).
- **Home Assistant**: the "more information" link under the add-on description now works (#499).

## 2.0.0-beta.10

### Added

- **HTTP API for automations**: `POST /api/v1/knx/write` and `/api/v1/knx/read` let scripts,
  Node-RED or any other system write to and read from the bus. Versioned and kept stable, with its
  own token (Settings → *API token*, or `AUTH_API_TOKEN`) that opens these two endpoints and
  nothing else. See section 12 of `DEPLOYMENT.md` (#156).
- **Browser Back / Forward** steps through filters, panels and tabs.
- **Switch single active filters off and on** without removing them: each entry in the *Active
  filters* list has a checkbox, and the badge shows how many are applied (#437).
- **Reorder the telegram list's columns** by dragging their headers; the order is remembered.
- **Last value in the Write-to-Bus panel**: every row shows what was last seen on its group
  address, updated live (#439).
- **Jump to the previous / next marked row** from the marks pill (#442).
- **Max. message rate** in the info bar: the busiest second of the current view (#441).
- **Telegram counts in History Search's filter tree**, as in the Group Monitor (#446).
- **Resizable side panes**: drag the edge of the filter and targets panes (#447).

### Changed

- **Time-Delta-Context can be limited to single messages**: the Δt toggle now has an explicit
  "all" state (the default, as before). Switched to "none", only the rows you flag pull in their
  neighbours (#319).
- **All visualization charts share one left gutter**, so their time axes line up.
- **The filter on/off switch in History Search** works like the one in the Group Monitor (#436).
- **The selected row stays in place** while the list reloads or the Time-Delta-Context is toggled
  (#435).
- **Light theme**: readable contrast for the header bar, status texts, telegram types and
  direction labels, warnings and errors, and the date picker (#438).
- **Docs**: Unraid container template in the deployment guide (#466).

### Fixed

- **The health check and other small queries got slower as the database grew**; the store now picks
  the requested rows before resolving their names (knx-telegram-store 0.14.1, #480).
- **Companion add-on**: warns when Home Assistant's telegram database still uses the pre-UTC
  timestamp format, instead of showing shifted times (#462).
- **Visualization**: the Targets pane no longer shows a close button that did nothing.

## 2.0.0-beta.8

### Added

- **Automatic PostgreSQL 18 migration.** The add-on now runs PostgreSQL 18 and migrates an existing
  PostgreSQL 15 database automatically on first start. The migration copies rather than moves: the
  original cluster is untouched until the new one is in place, and is then kept as
  `/data/postgres.old-15` for you to delete once satisfied — it is never removed automatically. If
  there is not enough free space for a second copy, or anything else goes wrong, the add-on changes
  nothing and refuses to start with an explanation rather than coming up with an empty database
  (#432).
- **Migration tooling for Docker Compose**: a one-shot `docker-compose.migrate.yml` service and a
  standalone image, plus a documented logical dump/restore route for Alpine-based PostgreSQL images
  (#432).

### Changed

- **TimescaleDB 2.29.2** on PostgreSQL 18, up from 2.28.x on PostgreSQL 15.
- **The add-on image is noticeably larger in this release**, because it carries both PostgreSQL
  majors so it can migrate. PostgreSQL 15 will be dropped again once the transition is done.

### Notes

> **Take a Home Assistant backup before updating.** The migration is built to fail safe and is
> tested against compressed hypertables, but a backup is the only real protection.

- On a large telegram store the migration takes several minutes. The add-on log shows progress —
  **do not stop the add-on while it runs**.
- After it completes, `/data/postgres.old-15` still holds the old copy. Delete it to reclaim the
  space once you are happy everything works.
- Docker Compose users are **not** migrated automatically: the `db` container is yours. See
  "PostgreSQL Major Versions & Upgrades" in `DEPLOYMENT.md` before changing the image tag.
- Kubernetes remains a manual exercise; no tooling is provided.

## 2.0.0-beta.7

### Added

- **Beta channel for the Home Assistant add-on**: pre-releases are now published as separate
  "Spectrum KNX (Beta)" and "Spectrum KNX (HA Companion, Beta)" add-ons, so the stable add-ons
  no longer push pre-release builds. Install whichever channel you want — not both (#427).

### Fixed

- **MCP endpoint required a trailing slash**: connecting a client to `http://<host>:8765/mcp`
  failed with "Method Not Allowed" (and a browser got the web UI instead), because the bare path
  fell through to the single-page-app route. `/mcp` now redirects to `/mcp/`, so both forms work
  (#426).
- **Pre-releases were offered as updates to stable installs**: every 2.0.0 beta was published as
  an ordinary release, so the update check advertised betas to everyone. Releases are now flagged
  correctly, and the check only offers versions from the channel you are on — a stable install is
  never sent to a beta, and a beta install still gets newer betas and, later, the final 2.0.0. The
  update dialog labels a pre-release as **BETA** (#427).
- **"Update did nothing" with Docker**: the shipped `docker-compose.yml` now sets
  `pull_policy: always` on the app service, so a moved tag is actually re-pulled instead of the
  cached local image being reused (#427).

### Changed

- **Update notification inside Home Assistant** points at the add-on page instead of suggesting an
  image pull, detected from the Supervisor environment rather than only from the ingress URL (#427).
- **MCP `query_telegrams`** now documents that a time range is bounded with `start_time`/`end_time`
  and that results can be truncated: the tool description spells out `limit_reached` and paging via
  `next_offset`, so an agent no longer reasons over a silently shortened slice of a busy bus (#428).
- **Docs**: new "Release Channels (Stable vs Beta)" section in `DEPLOYMENT.md` covering the Docker
  tag scheme and the add-on channels, plus the correct MCP URL for add-on users (ingress serves the
  UI only) (#426, #427).

## 2.0.0-beta.6

### Added

- **Building Structure readability**: shared group-address table with row-hover highlighting, project-wide name-column alignment, and blank Time/Value cells for GAs never seen on the bus; function-type names, DPT-mismatch detection between linked group addresses, a comm-object summary row, and visualize icons throughout (#306, #307).
- **Telegram List overhaul**: multi-level sorting, an always-on delta-time column, and a quick info bar (oldest/newest, min/max delta, jump-to-row); redesigned quick filter with per-column pattern matching and a DELTA TIME quick-filter cell (#311, #309).
- **Time-Delta-Context**: switchable on/off without losing the entered before/after values, per-message flagging so a specific telegram always anchors its own context window, and clear visual marking of filtered vs. unfiltered context rows in the list (#318, #319, #343).
- **Visualization improvements**: crowded charts get hover highlighting, a collapsible fixed legend, and a per-metric "lock" that spawns a new chart instead of piling more lines onto one; the pan & zoom timeline now sits above the charts and pins to the live edge as the buffer grows; clicking a point on a chart's timeline jumps back to the telegram list centered on that time; group addresses with unchartable values (e.g. text/DPT16) now render as discrete, labeled event dots instead of a blank chart (#349, #308, #341).
- **Cross-navigation icons**: write-to-GA, add-to-filter, visualize, and last-seen-values icons throughout the Visualization Targets sidebar and the Last Seen Values pane, including on the "other kind" address (device or GA) shown in each telegram's row (#341).

### Fixed

- **Write to bus**: sending an empty value to a DPT 16/28 (string) group address was blocked by the Write button, even though an empty string is a valid payload for clearing a text display (#410).
- **Database purge**: "purge telegrams before a date" used UTC midnight instead of the server's local midnight as the cutoff, deleting (or keeping) a couple of hours' worth of telegrams the selected date didn't intend (#416).

## 2.0.0-beta.5

### Added

- **Shared PostgreSQL companion mode**: New `STORE_MODE=postgres-readonly` reads a PostgreSQL database owned and written by another process (e.g. Home Assistant's KNX integration), with live updates via PostgreSQL `LISTEN`/`NOTIFY` instead of polling. Unlike the existing sqlite companion mode, the KNX daemon still connects to the bus for outbound writes; it never writes telegrams itself in this mode.

### Changed

- **Performance**: Offloaded blocking file I/O (project/knxkeys uploads) to a thread pool so it no longer stalls the async event loop.
- **Performance**: `get_statistics` reuses precomputed project name maps instead of rebuilding them on every request.

### Fixed

- **Security**: Restricted CORS to specific configured origins instead of allowing `*` together with credentials.

## 2.0.0-beta.4

### Changed

- **MCP Context Optimization**: Removed high-cardinality project resources (`group-addresses`, `devices`, `topology`, `locations`, `functions`) to prevent LLM context bloat. Kept lightweight `knx://project` overview index and updated canned prompts to instruct agents to use paginated discovery tools.

## 2.0.0-beta.3

### Fixed

- **MCP Transport Security**: Configured FastMCP transport security settings to allow network clients and custom Host headers without 421 Misdirected Request errors.

## 2.0.0-beta.2

### Added

- **MCP Server Integration**: Introduces Model Context Protocol (MCP) server endpoints at `/mcp`. Allows external AI assistants to read and write to the KNX bus, explore ETS projects, filter telegrams, list group addresses, and query active data.
- **Frontend Revamp App-Shell**: Implements a new five-panel layout switch for the frontend, providing a streamlined and modern navigation experience.
- **Simplified Filter Pane**: Adds an edit/active toggle view to simplify filter configuration.
- **DPT Override in Write-to-Bus**: Allows users to manually override Datapoint Types (DPT) directly in the Write-to-Bus panel.
- **Session State Persistence**: Automatically persists the active session UI state across navigation and browser updates.
- **Focused Telegram Highlighting**: Highlights/marks the focused rows in the telegram list for improved readability.
- **Numerical Sorting**: Sorts group and physical addresses numerically in the Last Seen Values panel.
- **Visualization Panel Header Controls**: Added a header close X control to the Visualization panel, and repurposed the Targets list X to clear targets.

### Changed

- **Visualization Chart Alignment**: Aligns chart borders, moves the timeline legend to the left, and prevents scale clipping when zooming or panning.
- **Visualization Persistence**: Keeps charts on-screen automatically as the history/live buffer grows.
- **Docker Build Optimization**: Bundles git within the backend Docker image to ensure `docker compose --build` runs successfully.
- **xknx Update**: Upgraded xknx to 3.17.0.

### Fixed

- **History Load Cancellation**: Cancels any in-flight background history loading tasks when the buffer is cleared.
- **History Buffer Gaps**: Fixed a bug where permanent time gaps could form in the async history buffer.
- **History Search Timezone Offset**: Fixed timezone offset errors when specifying custom date ranges in history search.

## 1.16.2

### Added

- **Plot group addresses without a project datatype**: the visualization now offers a datatype picker for a selected group address that has no DPT in the ETS project, decoding its raw payload (8/16/32-bit integers, the KNX 2-byte float, IEEE 4-byte float, percent scalings) so it can be graphed (#315).
- **"Load cached telegrams on startup" setting**: the group monitor restores its browser cache on load by default; turning the new setting off starts the view empty, showing only live telegrams and manual history loads (#246).

### Changed

- **History loading stops when the buffer is full**: paging older history no longer churns through chunks that are immediately evicted, and "Load history" is disabled while the buffer is full (#313).
- **Readable visualization time ruler when zoomed out**: wider tick spacing on multi-day ranges, plus an always-visible start/end time under each chart (#314).

### Fixed

- **Stable visualization chart order**: the per-metric charts no longer change vertical order as live telegrams or history chunks arrive (#312).
- **Fewer group-monitor gaps**: a time range is only marked loaded once its telegrams are actually cached, so a failed cache write no longer leaves a permanent gap in the timeline (#317).

## 1.16.1

### Added

- **Progressive history loading**: history now loads in newest-first chunks and paints after each chunk, and startup restores only the most recent telegrams (older history is fetched on demand). The telegram list and charts build quickly even on low-power hosts like a Raspberry Pi, instead of waiting for the whole history read to finish (#284).

### Changed

- **Buffer controls moved into the status bar**: the clear and load-history actions now sit next to the buffer count, with an inline marker when the buffer is full (#284).
- **Building structure — readable function group-address table**: a function's associated group addresses now show their real ETS name and DPT instead of an internal role UUID, reordered to GA · Name · DPT · Time · Value with absolute timestamps and a per-row send-to-bus action (#295).

### Fixed

- **Freeze-on-click in the group monitor** now holds with newest-on-bottom sorting even when the buffer is full: selecting a telegram keeps it in place instead of drifting upward as older rows are evicted (#297).
- Telegram-cache retention probe no longer requests a missing endpoint (#294).

## 1.16.0

### Added

- **Quick filter bar in the telegram table**: a per-column regex/literal filter row on top of the main filter, for fast ad-hoc narrowing without opening the filter panel (#271).
- **Group addresses as a sortable last-values table in the building view**: expanding a communication object or a function now shows its group addresses with name, role, last value and age, sortable by any column; the transmitting object's sending GA is highlighted (#268, #269).
- **"Quick goto time" in the telegram list**: a clock button opens a time-entry popover that jumps the list to the telegram nearest that time and pauses live-follow — the jump-to-live pill brings you back (#282).
- **Date-aware visualization labels**: axis ticks, tooltips and the pan/zoom timeline now show a date alongside the time once the visible range spans more than one day, and the drag-to-zoom selection is now visible while dragging (#281).
- **DPT filter grouped by main data type** for easier browsing of large project DPT lists (#273).
- **Double-click a pan/zoom timeline handle** to snap that edge to the earliest / newest data (#267).

### Changed

- **Zebra stripes stay with their telegram**, and clicking a row pauses live-follow so the row you are reading no longer shifts as new telegrams arrive (#266).

### Fixed

- **Visualization no longer resets to the full time range** when a new telegram arrives — the zoom and the pan/zoom timeline now stay in sync (#281).

## 1.15.1

### Fixed

- Bump knx-telegram-store to 0.10.2: the legacy-data probe run at startup no longer scans the whole telegrams table once recovery is recorded — store initialization time no longer grows with database size.

## 1.15.0

### Added

- **Telegram caching in the Group Monitor**: telegrams now persist in the browser (IndexedDB). After a reload or Home Assistant dashboard switch the buffer reappears instantly and only the missing time ranges are fetched from the backend — the workspace comes back "up to now" without any manual reload (#211, #246).
- **Workspace persistence**: the active tab, filters, open panel and visualization targets survive a reload or dashboard switch — stored in the browser in the Home Assistant iframe, reflected into a shareable `view=monitor` URL in a regular tab (#211).
- **Asynchronous history loads**: the Load History dialog closes immediately and the read runs in the background — a spinner chip next to the WS status shows progress while cached ranges appear instantly (#222).
- **Send & last-seen shortcuts on active filter rows**: the quick send-to-GA popover and the last-seen shortcut are now also available directly on the Active Filters entries — where the values being filtered on are changed most often (#214).
- **Last-value timestamp in the send popover**: the quick-send popover shows when the last value was received, making it easy to judge whether it is current or stale (#255).

### Changed

- **Pause is now loss-free**: pausing freezes the view while telegrams keep being recorded in the background — resuming reveals everything, with no 10k pause-buffer cap dropping telegrams anymore.
- **UI preferences moved from cookies to localStorage** (theme, columns, sort, chart toggles, load limit); existing settings migrate automatically (#246).
- **Clear also wipes the local telegram cache**, so cleared telegrams do not resurface after a reload.
- Toolbar cleanup: Database Maintenance moved into the main navigation dropdown, and the filter panel visibility now syncs with the active view (#241).
- Send rows use the full panel width and display the resolved group-address name (#252).

### Fixed

- **Write-to-bus panel keeps its rows** (GA, DPT, value, delay, interval) when the panel is toggled off and on — and across reloads (#254).
- Bus writes sent from the app appear in the live view again; write UI and Read action controls cleaned up (#251).
- The pan & zoom timeline updates when a chart range is selected (#250).

## 1.14.0

### Added

- **Write to bus panel**: the single send bar is now a multi-row panel — send to several group addresses at once, each row with its own GA, DPT, value, Write/Read and optional delay/cyclic scheduling, plus add/remove row controls (#215).
- **Quick "send to this GA" popover**: a send icon on group addresses across the app (group monitor rows, Last Seen Values, building tree, filter panel) opens a compact popover showing the last value with a DPT-aware write and a read — no need to open the full panel (#214).
- **Last Seen Values is now a top-level panel** reachable from the toolbar like Visualization, Traffic Statistics and Building Structure, and updates live as telegrams arrive (#212).
- **DPT-aware value entry**: calendar/time pickers for date & time DPTs (10, 11, 19), enumerated dropdowns for switch/step DPTs, and a dropdown of recently sent values (#191).
- **Telegram dots on graphs**: an optional dot at each telegram timestamp makes cyclic same-value repeats (e.g. a DPT 1.011 "alive" bit) visible; toggle in the visualization header (#195).
- **Time-axis pan & zoom**: a scrollbar/brush under the graphs — drag to pan through time, drag the edges to zoom, double-click to reset (#193).
- **Functions in the building structure**: ETS functions are shown with their group addresses, so all GAs of a function can be selected at once (#216).
- **Collapsible per-channel GA tree** in the device status view, with recent values shown inline (KNX-Lens style) (#220).
- **On/Off send buttons** for switch DPTs are now styled as clear accent action buttons, consistent with the Write button (#218).

### Changed

- Graphs extend each series' last state/value to the newest telegram, so a state still held (e.g. a presence sensor left on) is drawn out to the right edge instead of a barely-visible sliver (#208).

### Fixed

- **Single-telegram graphs**: a group address with exactly one received telegram no longer collapses the time axis to 00:00 — the axis now shows real times centered on the telegram (#239).

## 1.13.4

### Fixed

- **Consistent write controls in "Last Seen Values"**: the write row now uses the same DPT-aware controls as the send bar — On/Off buttons for switch (DPT-1) group addresses — instead of a single free-text field that rejected values like `21` with a conversion error (#213).
- **Exact group-address match ranked first**: typing a full group address (e.g. `2/4/1`) into a group-address dropdown now puts the exact match at the top and preselects it, instead of leaving a longer infix match (e.g. `12/4/1`) selected (#217).
- **Reliable graph legend toggles**: clicking a series in a graph legend no longer occasionally needs a second click to take effect, and a series hidden via the legend becomes visible again when its target is deselected and reselected (#205).

## 1.13.3

### Fixed

- **Chart hover survives live telegrams**: the synced crosshair and value legend across stacked graphs are no longer reset every time a telegram arrives — charts now update in place instead of being recreated, which also preserves zoom and legend visibility toggles (#207).
- **No duplicate graph per group address after import**: telegrams received before a project import (undecoded, no DPT) no longer produce a separate "unknown metric" graph next to the decoded one for the same GA; the address collapses to a single, correctly-scaled series (#206).

## 1.13.2

### Added

- **Direction filter**: filter the Group Monitor by telegram direction (Incoming / Outgoing), as a dimension independent of the Type filter — useful for isolating self-sent telegrams in an analysis session (#194).
- **ETS-style scroll anchoring**: the live telegram list now auto-scrolls only while parked at the live edge. Scroll away and your position is held while telegrams keep arriving; a "N new telegrams" pill jumps back to live (#202).

### Changed

- **Higher default buffer size**: the default number of telegrams kept in the live view and loaded from history was raised from 25,000 to 100,000 (#196).

### Fixed

- **Pause no longer drops telegrams**: pausing the Group Monitor and resuming discarded every telegram received during the pause; they are now buffered and backfilled on resume (#196).
- **Chart legend visibility persists**: hiding a series by clicking it in the legend is no longer undone when a new telegram for that series arrives (#192).
- **Stable chart colors**: line colors are no longer reassigned when toggling target visibility (#197).
- **Send bar recent addresses**: On/Off (DPT-1) sends are now recorded in the recent-GA dropdown, and the dropdown lists only recent addresses while the box is empty — typing shows the full project list (#190).

## 1.13.1

### Fixed

- **Startup crash on TimescaleDB with compressed chunks**: once the compression policy (introduced in 1.12.0) had compressed older chunks, the storage library's recurring startup data backfill exceeded TimescaleDB's tuple decompression limit (or hit the DML block on older TimescaleDB versions) and crashed the app on every boot. Upgraded to `knx-telegram-store` 0.10.1, which guards the backfill, lifts the limit for its own transaction, and never fails startup over it.

## 1.13.0

### Added

- **Exact sub-DPT filtering**: the DPT filter now selects individual subtypes (e.g. only 1.001 Switch) instead of always matching the whole major DPT — with per-subtype counts in the live view (#180).
- **Send bar address helpers**: clicking the empty group-address box lists the last 10 sent GAs, and every telegram row gets a shortcut that opens the send bar with that GA and its DPT prefilled (#187).

### Changed

- **Storage library update**: upgraded to `knx-telegram-store` 0.10.0, which adds sub-DPT query support (#180).

### Fixed

- **Boolean display values**: DPT-1 values decoded by Home Assistant as enum names ("off", "down", …) were rendered as "on" regardless of state, and payload-less GroupValueRead telegrams showed fabricated values ("None"/"off") instead of "-". DPT-1 subtypes now also render their proper names (1.008 → up/down, 1.100 → cool/heat) (#181).

## 1.12.0

### Added

- **Delayed & cyclic send-to-bus**: schedule one-shot delayed sends or cyclic re-sends of group-address telegrams from the Group Monitor, like the ETS group monitor (#167).
- **Device status view**: browse the ETS building structure and open any device to see all its communication objects with live values — KNX-Lens-style diagnostics in the browser (#153).
- **Shareable charts**: copy a link to any visualization (filters, targets, time window) to bookmark it — or add `&embed=1` and drop it into a Home Assistant dashboard as a self-updating chart (#150).

### Changed

- **TimescaleDB is now optional**: upgraded to `knx-telegram-store` 0.9.0. The PostgreSQL backend detects the TimescaleDB extension at startup and uses hypertable partitioning plus native compression when available; without the extension it runs on plain PostgreSQL with identical functionality (#179).

### Fixed

- **KNX connection retry**: the daemon now retries the KNX connection until the bus interface is reachable instead of giving up when the gateway is briefly unavailable at startup (#171).

## 1.11.1

### Fixed

- **Debian package dependencies**: Include `httpx` in the runtime dependencies to fix the Debian package installation and startup crash (#165).

## 1.11.0

### Added

- **Update available popup & release notes**: Added an in-app "update available" popup that shows when a newer release exists, displaying release notes and a link to the GitHub release. It can also be reopened from the Settings chip. Added a new configuration option `UPDATE_CHECK` (default `true`) to allow opt-out for offline or privacy-focused installations (#149).
- **DPT name in building structure**: The building structure view now displays the descriptive DPT name (e.g. "Scaling") under the DPT number (e.g. "DPT 5.001"), with the full name visible in a tooltip (#160).

### Fixed

- **Store outgoing telegrams**: Telegrams sent directly to the bus via the "send to bus" feature are now correctly captured, stored in the database, and broadcasted to the frontend with the correct "Outgoing" direction, instead of leaving the telegram log incomplete (#161).
- **ETS project upload in HA companion mode**: Fixed the project directory permissions/symlinks in SQLite/companion mode so that ETS projects can be successfully uploaded. Also added an in-app notice when no project is loaded, pointing users to the upload flow in Settings so they can set up filtering (#159).

## 1.10.0

### Added

- **Send to bus**: send and read group-address telegrams directly from the Group Monitor when write access is enabled (#146).
- **Telegram log import/export**: export the live buffer and re-import logs for offline analysis (#99).
- **Configurable web port**: the UI listen port can now be set via configuration (#147).

### Fixed

- **Header layout**: the "Spectrum KNX" brand no longer overlaps the toolbar metrics on narrow windows (#158).
- **Large imports**: clearer, actionable error when a large zip import fails because temp storage is exhausted (#157).
- **Database Maintenance**: "Reclaim space" is no longer offered on the PostgreSQL backend — plain `VACUUM` cannot shrink PostgreSQL's files, so the button visibly did nothing. SQLite is unaffected (knx-telegram-store 0.7.1).

## 1.9.1

### Fixed

- **Branding**: browser tab title now reads "Spectrum KNX" instead of "frontend", and the favicon and in-app logo match the add-on's waveform icon (#139).

## 1.9.0

### Added

- **Companion mode support**: the shared image now supports `STORE_MODE=external-readonly` with a live-telegram bridge to Home Assistant's websocket API, powering the new **Spectrum KNX (HA Companion)** add-on.

## 1.8.0

### Added

- **Database Maintenance**: new toolbar screen showing database size, telegram count and covered time range, with purge (dry-run preview, presets or custom cutoff date, delete-all) and space reclamation (VACUUM) (#135).

## 1.7.2

### Fixed

- **Sidebar Panel**: Use valid MDI icon `mdi:chart-timeline-variant` for sidebar panel (#128).
- **Building Structure**: Sort communication objects by number and display object function alongside name (#129).
- **Building Structure**: Sort building structure spaces alphabetically (#130).
- **Add-on Schema**: Fix Supervisor options schema format for connection type and log level choices.

## 1.7.1

### Added

- **Building Structure**: filter buttons to add all group addresses of a whole device or of a single channel to the target filter, in addition to the existing per-KO and source-PA filters (#119).
- **Traffic Statistics**: the Group Addresses and Physical Addresses tabs are now drill-down trees — expand a GA to see which devices (PAs) sent to it, or expand a PA to see the group addresses it wrote to, each with its share of the traffic (#121).
- Home Assistant add-on icon and logo so the add-on is recognisable in the store and supervisor (#123).

### Changed

- **Building Structure**: the expand/collapse state of the tree is now remembered when leaving and returning to the view (#118).
- **Building Structure**: "Show last seen values" on a communication object now covers all of its connected group addresses instead of only the first one, tagging each row with the matching GA (#120).

### Fixed

- Telegram table: widening the Source and Target columns now reveals more of the device/GA name instead of truncating at a fixed width (#117).
