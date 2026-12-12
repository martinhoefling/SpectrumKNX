# monitor-views Specification

## Purpose

Defines the Group Monitor view catalog: fixed Telegram List and Visualization
ears, user-created additional list and visualization instances, the add/rename/
delete chrome, the single active target, and how app-wide target toggles route
into that target instead of a fixed Last Seen panel.

## Requirements

### Requirement: Fixed and additional monitor ears

Within the Group Monitor monitor area the shell SHALL present fixed ears for
Telegram List and Visualization, followed by zero or more additional named ears,
then a trailing add (`+`) control. Exactly one monitor view is active at a time.

#### Scenario: Default ears on first open

- **WHEN** the user opens Group Monitor with no saved view catalog
- **THEN** the fixed Telegram List and Visualization ears are present, one
  additional Telegram List ear named "Last Seen Values" exists, and Telegram List
  (fixed) is active by default

#### Scenario: Selecting an additional ear

- **WHEN** the user selects an additional named ear
- **THEN** that view becomes active and its content (list or visualization
  instance) is shown

### Requirement: Add view via plus ear

The trailing `+` control SHALL let the user create an additional view after
choosing type Telegram List or Visualization. The new view SHALL receive a
default name, become active, and join the ear strip before `+`.

#### Scenario: Add a Telegram List view

- **WHEN** the user activates `+`, chooses Telegram List, and confirms
- **THEN** a new additional list ear appears with a default name, becomes
  active, and shows a Telegram List instance

#### Scenario: Add a Visualization view

- **WHEN** the user activates `+`, chooses Visualization, and confirms
- **THEN** a new additional visualization ear appears with a default name,
  becomes active, and shows a Visualization instance with an empty plot
  selection

### Requirement: Rename additional ears

Every additional ear (including the protected default list) SHALL allow the user
to rename it via an inline edit of the ear label. Fixed ears SHALL NOT be
renamable.

#### Scenario: Rename protected default list

- **WHEN** the user renames the protected additional list from "Last Seen
  Values" to another non-empty name
- **THEN** the ear shows the new name and the view remains protected from
  deletion

### Requirement: Delete additional ears

Each additional view SHALL provide a trash control in the top-right of its
content header. Invoking it after confirmation SHALL remove that view. The
protected default additional list SHALL NOT be deletable. The system SHALL
refuse a delete that would leave zero additional Telegram List views. Fixed
ears SHALL NOT show the trash control.

#### Scenario: Delete a non-protected additional view

- **WHEN** the user confirms delete on a non-protected additional ear
- **THEN** that ear and its instance state are removed

#### Scenario: Protected list cannot be deleted

- **WHEN** the user attempts to delete the protected additional list view
- **THEN** the view remains and is not removed

#### Scenario: Cannot remove the last additional list

- **WHEN** only one additional Telegram List view remains and the user attempts
  to delete it
- **THEN** the delete is refused and that list view remains

### Requirement: Single active target among additional views

Every additional ear SHALL show a target toggle. Exactly one additional view
SHALL be the active target at a time. Activating target on one additional ear
SHALL clear target on all others. Fixed ears SHALL NOT carry a target toggle.

#### Scenario: Switching the active target

- **WHEN** additional view A is the active target and the user activates target
  on additional view B
- **THEN** B is the only active target and A is no longer marked as target

#### Scenario: Deleting the active target retargets protected list

- **WHEN** the active target is a non-protected additional view and the user
  deletes it
- **THEN** the protected additional list becomes the active target

### Requirement: Target toggles replace Last Seen toggles

Everywhere the app previously exposed a Last Seen toggle, it SHALL expose a
target toggle (distinct icon from Visualize). The toggle's tooltip and
accessible name SHALL include the active target view's current name. Modifier
gestures (plain, Ctrl/Cmd, Alt, Ctrl/Cmd+Alt) SHALL keep their existing
semantics, with navigation opening the active target view.

#### Scenario: Alt-click opens the active target

- **WHEN** the user Alt-clicks a target toggle for an address while an
  additional view named "Workset A" is the active target
- **THEN** the app navigates to Workset A without changing membership solely
  from the Alt gesture, and the tooltip identifies Workset A

#### Scenario: Plain click writes into the active target

- **WHEN** the user plain-clicks a target toggle for a Group Address while a
  list-type additional view is the active target
- **THEN** that address is applied to that view's Focus-Filter according to
  exclusive-toggle semantics

### Requirement: Target write sinks by view type

When the active target is a Telegram List instance, target toggles SHALL write
into that instance's Focus-Filter (GA → target Focus-Filter; device/PA → source
Focus-Filter). When the active target is a Visualization instance, target
toggles SHALL write into that instance's plot selection. The separate Visualize
toggle SHALL continue to address only the fixed Visualization ear.

#### Scenario: List target receives Focus-Filter membership

- **WHEN** a list-type additional view is the active target and the user toggles
  a GA via the target control
- **THEN** that GA is added to or removed from that view's Focus-Filter targets
  and the fixed Visualization plot is unchanged by that toggle

#### Scenario: Visualization target receives plot membership

- **WHEN** a visualization-type additional view is the active target and the
  user toggles a GA via the target control
- **THEN** that GA is added to or removed from that view's plot selection

#### Scenario: Visualize toggle still uses fixed Visualization

- **WHEN** the user uses the Visualize toggle on a GA
- **THEN** membership is applied to the fixed Visualization plot, not to an
  additional visualization target (unless that action is separately defined)

### Requirement: Additional views are real instances

An additional Telegram List ear SHALL show a Telegram List instance over the
shared live telegram buffer. An additional Visualization ear SHALL show a
Visualization instance with its own plot selection. The dedicated Last Seen
Values overlay panel SHALL NOT be presented as a monitor ear.

#### Scenario: Two list instances filter independently

- **WHEN** two additional list views have different Focus-Filter memberships
- **THEN** activating each ear shows a list filtered according to that view's
  own Focus-Filter

#### Scenario: Last Seen overlay ear is gone

- **WHEN** the user inspects the monitor ear strip
- **THEN** there is no dedicated Last Seen Values overlay ear distinct from an
  additional Telegram List instance
