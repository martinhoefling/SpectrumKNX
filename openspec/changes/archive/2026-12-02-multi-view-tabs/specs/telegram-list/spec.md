# Spec Delta

## ADDED Requirements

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
