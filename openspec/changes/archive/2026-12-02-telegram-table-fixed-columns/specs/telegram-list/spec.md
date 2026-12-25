# Spec Delta

## ADDED Requirements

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
