## Purpose

Defines which per-panel UI working state (autoscroll anchor, quick-filter,
zoom region, search fields, and Last Seen Values selectors and selection) the
Group Monitor preserves when the user navigates between main panels, so that
returning to a panel restores the context the user left it in.

## Requirements

### Requirement: Navigation-surviving UI state

The application SHALL preserve the per-panel UI state enumerated in this
capability when the user switches between monitor views and workspace overlays
and returns, even if the panel unmounts. Ephemeral per-view working state SHALL
NOT add URL parameters beyond compact active-view and target identifiers.

#### Scenario: State outlives an unmounted panel

- **WHEN** the user is on a panel with restorable UI state, switches to another
  main panel, then returns to the first panel within the same session
- **THEN** the panel is restored with the UI state it had when the user left it

#### Scenario: URL stays clean

- **WHEN** any of this UI state changes (e.g. a quick-filter value, a zoom
  region, a search field)
- **THEN** the browser address bar gains no query parameter encoding that
  ephemeral state beyond active view / target ids required for the catalog

### Requirement: Telegram List autoscroll and anchor persistence

Each Telegram List instance SHALL preserve, across monitor-view navigation,
whether it is following the live edge (autoscroll) or is paused/anchored, and —
when anchored — the identity of the anchored row, so returning to that list
instance keeps that row in view instead of snapping back to the live edge.

#### Scenario: Anchored position is restored

- **WHEN** the user has scrolled a Telegram List instance away from the live
  edge so a specific row is anchored, navigates to another view, then returns to
  that list instance
- **THEN** the list is still anchored to the same row (when that row is still in
  the buffer) rather than jumping to the live edge

#### Scenario: Live-following is restored

- **WHEN** the user leaves a Telegram List instance while it is following the
  live edge and later returns
- **THEN** the list resumes following the live edge

### Requirement: Quick-filter bar persistence

Each Telegram List instance's quick-filter bar SHALL preserve its open/closed
state, its enabled toggle, and its per-column filter values across monitor-view
navigation.

#### Scenario: Quick-filter is restored

- **WHEN** the user opens the quick-filter bar on a list instance, enables it,
  types per-column values, navigates away, then returns to that list instance
- **THEN** the quick-filter bar is open, enabled, and shows the same per-column
  values, and the list is filtered accordingly

### Requirement: Column-header Focus-filter power persistence

Each Telegram List instance's SOURCE and TARGET column-header Focus-filter power
toggles SHALL preserve their on / armed state across monitor-view navigation
(together with that instance's Focus-Filter address lists that arm them).

#### Scenario: Focus-filter power is restored

- **WHEN** the user has Focus-Filter toggles on for a list instance and the
  matching column-header Focus-filter power is on (or deliberately armed/off),
  navigates away, then returns to that list instance
- **THEN** the same power state is restored and the list is filtered only when
  that power is on

### Requirement: Visualization zoom region persistence

Each Visualization instance SHALL preserve the zoomed-in time region across
monitor-view navigation. A preserved zoom SHALL continue to freeze the time
scale (the chart does not auto-follow new data) exactly as an in-session zoom
does.

#### Scenario: Zoom region is restored

- **WHEN** the user zooms into a sub-range of a Visualization instance,
  navigates to another view, then returns
- **THEN** that Visualization instance shows the same zoomed-in time region
  rather than the full range

#### Scenario: Cleared zoom is restored as cleared

- **WHEN** the user has no active zoom on a Visualization instance (full range,
  auto-following), navigates away, then returns
- **THEN** that Visualization instance is at full range and auto-following

### Requirement: Statistics and Building search field persistence

The Traffic Statistics and Building Structure panels SHALL each preserve their
"filter…" search field value across main-panel navigation.

#### Scenario: Traffic Statistics search is restored

- **WHEN** the user types a value into the Traffic Statistics filter field,
  navigates away, then returns
- **THEN** the filter field contains the same value and the list is filtered by it

#### Scenario: Building Structure search is restored

- **WHEN** the user types a value into the Building Structure filter field,
  navigates away, then returns
- **THEN** the filter field contains the same value and the tree is filtered by it

### Requirement: Visualization Targets search field persistence

The Visualization Targets search field SHALL preserve its value across
main-panel navigation and across reloads.

#### Scenario: Targets search is restored

- **WHEN** the user types a value into the Visualization Targets search field,
  navigates away, then returns to the Visualization
- **THEN** the Visualization Targets search field contains the same value

### Requirement: Monitor view catalog and target persistence

The application SHALL persist the monitor view catalog (ids, types, names,
fixed/protected flags), the active monitor view id, the active target id, and
per-instance list/visualization working state (including per-list column
configuration and Focus-Filter; per-visu plot selection) across reloads within
the UI session store and/or workspace encoding defined by the design.

#### Scenario: Catalog restored after reload

- **WHEN** the user has created an additional Visualization named "Compare" and
  reloads the app
- **THEN** the Compare ear is present with its type and name restored

#### Scenario: Active target restored after reload

- **WHEN** the user sets an additional list as the active target and reloads
- **THEN** that same view is again the active target after reload when it still
  exists

### Requirement: Legacy Last Seen workspace migration

On load, legacy workspace values `panel=lastseen`, last-seen address lists, and
last-seen mode SHALL migrate onto the protected additional Telegram List view:
activate that view when `panel=lastseen`, and seed its Focus-Filter from the
legacy addresses (GA → target Focus-Filter; PA → source Focus-Filter).

#### Scenario: panel=lastseen opens protected list

- **WHEN** the user opens a bookmark with `panel=lastseen`
- **THEN** the protected additional Telegram List view is active

#### Scenario: Legacy ls addresses seed Focus-Filter

- **WHEN** a workspace carries legacy last-seen GA addresses
- **THEN** those addresses appear in the protected additional list's target
  Focus-Filter after migration
