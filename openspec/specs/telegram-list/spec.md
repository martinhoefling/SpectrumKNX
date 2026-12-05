## Purpose

Defines how a user marks (highlights) rows in the Telegram List so that specific
telegrams stay visually findable, including the click/shift/ctrl semantics for
building the set of marks, the extra prominence of the most-recently-clicked row,
and how marks persist and are cleared.

## Requirements

### Requirement: Mark a single row

Clicking a Telegram List row with no modifier key SHALL clear all existing marks
and mark only the clicked row. The clicked row becomes the most-recently-clicked
row.

#### Scenario: Plain click replaces the mark set

- **WHEN** the user clicks row B while rows A and C are already marked
- **THEN** only row B is marked, and rows A and C are no longer marked

### Requirement: Marked rows are visually distinct

A marked row SHALL be shown with a distinct background color that separates it
from unmarked rows regardless of the row's zebra striping.

#### Scenario: A mark is visible

- **WHEN** a row is marked
- **THEN** it is rendered with the marked background color rather than its normal
  striped background

### Requirement: Most-recently-clicked row is most prominent

The most-recently-clicked marked row SHALL be shown with a stronger/brighter
treatment than the other marked rows, so the user can tell which row they clicked
last.

#### Scenario: Latest row stands out

- **WHEN** several rows are marked and the user has most recently clicked row D
- **THEN** row D is rendered more prominently than the other marked rows

### Requirement: Mark a range with Shift+Click

Shift+Click on a row SHALL mark the contiguous range, in the current visible row
order, between the most-recently-clicked row and the shift-clicked row
(inclusive). The shift-clicked row becomes the most-recently-clicked row.

#### Scenario: Range from the last click

- **WHEN** the user clicks row 3, then Shift+Clicks row 7
- **THEN** rows 3 through 7 (in visible order) are all marked

#### Scenario: Shift+Click with no prior click marks just that row

- **WHEN** no row has been clicked yet and the user Shift+Clicks a row
- **THEN** only that row is marked

### Requirement: Additive marking with Ctrl/Cmd

Ctrl+Click or Cmd+Click on a row SHALL toggle that row's mark while leaving all
other marks unchanged. Ctrl/Cmd+Shift+Click SHALL add the range (as in the
Shift+Click range rule) to the existing marks without clearing them. In both
cases the clicked row becomes the most-recently-clicked row.

#### Scenario: Ctrl/Cmd click adds without clearing

- **WHEN** rows A and B are marked and the user Ctrl/Cmd+Clicks row E
- **THEN** rows A, B, and E are all marked

#### Scenario: Ctrl/Cmd click toggles off a marked row

- **WHEN** row E is marked and the user Ctrl/Cmd+Clicks row E again
- **THEN** row E is no longer marked

#### Scenario: Ctrl/Cmd Shift click adds a range

- **WHEN** rows A and B are marked, the most-recently-clicked row is row 3, and
  the user Ctrl/Cmd+Shift+Clicks row 6
- **THEN** rows A, B, and 3 through 6 are all marked

### Requirement: Marks persist across main-panel navigation

The set of marked rows and the most-recently-clicked row SHALL be preserved when
the user switches to another main panel and returns to the Telegram List, so long
as the corresponding telegrams are still present in the list. A telegram that has
left the list (e.g. evicted from the buffer) SHALL simply no longer be marked;
its absence MUST NOT drop the marks on the remaining rows.

#### Scenario: Marks are restored on return

- **WHEN** the user marks several rows, navigates to another main panel, then
  returns to the Telegram List
- **THEN** the same rows are still marked and the most-recently-clicked row is
  still the most prominent

### Requirement: Clear all marks

The user SHALL be able to clear all marks in one action.

#### Scenario: Clearing removes every mark

- **WHEN** several rows are marked and the user invokes "clear marks"
- **THEN** no rows are marked

### Requirement: Marking coexists with pausing live-following

Marking a row MUST NOT change the existing behavior whereby clicking a row while
following the live edge pauses live-following (#266). A click both updates the
marks and pauses live-following.

#### Scenario: Click still pauses following

- **WHEN** the Telegram List is following the live edge and the user clicks a row
- **THEN** live-following pauses (the row stays put) and that row becomes marked

### Requirement: Per-instance column configuration

Each Telegram List instance (fixed and each additional list view) SHALL own its
own column configuration: visibility, order, widths, line-order, and
repeat-blank. Changing columns on one instance SHALL NOT change another
instance's columns. History Search SHALL NOT adopt every additional list's
columns; it SHALL continue to use a dedicated layout namespace or the fixed
list's layout as defined by the design, not the active additional list.

#### Scenario: Columns differ between list instances

- **WHEN** the user hides the DPT column on an additional list view and then
  activates the fixed Telegram List
- **THEN** the fixed list still shows DPT according to its own configuration

#### Scenario: Column changes persist for that instance

- **WHEN** the user reorders columns on a list instance, navigates to another
  monitor view, then returns to that list instance
- **THEN** the same column order is restored for that instance

### Requirement: Per-instance Focus-Filter and list filters

Each Telegram List instance SHALL own its Focus-Filter address lists and SOURCE/
TARGET Focus-filter power state, and its quick-filter bar state and sort
configuration. Focus pane pin lists (non-filter Focus membership) remain shared
across instances. When a list instance is the active target, target toggles SHALL
mutate that instance's Focus-Filter as defined by monitor-views.

#### Scenario: Focus-Filter is local to the list instance

- **WHEN** list instance A has GA 1/1/1 in its Focus-Filter and list instance B
  does not
- **THEN** activating A shows a list narrowed by that Focus-Filter (when power is
  on) and activating B does not apply A's Focus-Filter

#### Scenario: Target toggle updates the list target's Focus-Filter

- **WHEN** list instance A is the active target and the user toggles GA 1/2/3
  via a target control
- **THEN** 1/2/3 is present in or removed from A's Focus-Filter according to the
  gesture, and B's Focus-Filter is unchanged

### Requirement: Horizontal freeze boundary

The Telegram List SHALL keep a contiguous left prefix of its visible grid
columns fixed in the viewport while columns to the right of a freeze boundary
scroll horizontally when the sheet overflows. A fixed grid column is optional:
the freeze boundary MAY be rail-only (no grid column fixed). The row icon rail
SHALL always remain fixed as the left freeze floor. Header bands (column
headers, quick filter, info bar) and body rows SHALL share the same freeze
boundary and stay horizontally aligned.

#### Scenario: Right side scrolls under a frozen prefix

- **WHEN** the sheet is wider than the list viewport and the freeze boundary is
  after Time and Source
- **THEN** Time and Source (and the icon rail) stay visible at the left while
  Target and later columns move with horizontal scroll

#### Scenario: No overflow needs no scroll chrome

- **WHEN** the full sheet fits in the list viewport
- **THEN** no horizontal scrollbar is required and every visible column remains
  reachable without scrolling

### Requirement: Optional column-config fix marker

Column configuration for a Telegram List instance SHALL allow **icon rail
only** (no fixed grid column), **sort default**, or designating at most one
visible grid column as **fix**. A fixed grid column is never required. When a
column fix marker is set, the freeze boundary SHALL be that column: it and
every visible column to its left are fixed; every visible column to its right
scrolls. **Icon rail only** SHALL freeze no grid column. **Sort default**
restores the default freeze rule. The marker SHALL persist with that list
instance’s column configuration.

#### Scenario: Icon rail only freezes no grid column

- **WHEN** the user chooses **icon rail only** for a list instance
- **THEN** only the icon rail stays fixed and every grid column scrolls
  horizontally when the sheet overflows

#### Scenario: Fix marks the inclusive boundary

- **WHEN** the user sets **fix** on the Target column for a list instance
- **THEN** Time through Target stay fixed and columns after Target scroll
  horizontally when the sheet overflows

#### Scenario: Only one fix at a time

- **WHEN** the user sets **fix** on Source while Target already had **fix**
- **THEN** only Source carries **fix**, and the freeze boundary moves to Source

#### Scenario: Fix marker persists per list instance

- **WHEN** the user sets **fix** on DPT on one list instance, switches away,
  then returns to that instance
- **THEN** DPT is still the fix boundary for that instance and other list
  instances are unaffected

### Requirement: Default freeze without a fix marker

When no column carries **fix**, the freeze boundary SHALL be the rightmost
visible grid column whose sort key appears in the list’s current multi-level
sort configuration, inclusive. Columns to the right of that boundary scroll
horizontally when the sheet overflows. Exclusive Δt snapshot sort SHALL NOT
count as a sort-configuration level for this default. If no visible column
matches a sort-configuration level, the freeze boundary SHALL be rail-only
(no grid column fixed). The icon rail SHALL always remain fixed as the
constant left freeze floor.

#### Scenario: Freeze through the last sorted column

- **WHEN** no column has **fix**, visible order is Time, Source, Target, Value,
  and sort levels are Time then Target
- **THEN** Time through Target stay fixed and Value scrolls when the sheet
  overflows

#### Scenario: Sort change moves the default boundary

- **WHEN** no column has **fix** and the user removes Target from sort so only
  Time remains sorted
- **THEN** the freeze boundary moves to Time and columns after Time scroll

#### Scenario: Explicit fix overrides sort default

- **WHEN** sort levels include Target but the user has set **fix** on Source
- **THEN** the freeze boundary is Source regardless of sort

#### Scenario: No matching sorted column

- **WHEN** no column has **fix** and no visible column’s sort key appears in
  sort configuration
- **THEN** only the icon rail stays fixed and every grid column scrolls
