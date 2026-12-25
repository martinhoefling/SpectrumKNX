# Spec Delta

## MODIFIED Requirements

### Requirement: Five-panel main switch

Within Group Monitor, workspace destinations (e.g. Statistics, Building) stay
separate from the monitor ear strip. The ear strip SHALL show fixed Telegram
List and Visualization, any additional named views, and `+`, with exactly one
active monitor view. Selecting an ear activates that view. The left navigation
dropdown is unaffected.

#### Scenario: Telegram List is a selectable panel

- **WHEN** the user opens Group Monitor with no other monitor view chosen
- **THEN** the fixed Telegram List is the active monitor view and is marked as
  active in the ear strip

#### Scenario: Switching panels

- **WHEN** the Statistics workspace destination is active and the user selects
  Visualization in the monitor ears after returning to Group Monitor
- **THEN** the Visualization monitor view becomes active and the ear strip marks
  Visualization as active

#### Scenario: Active panel survives reload

- **WHEN** the user selects the Building Structure workspace destination and
  reloads the app
- **THEN** the Building Structure destination is active again after reload

#### Scenario: Additional monitor view survives as active

- **WHEN** the user selects an additional named monitor ear and reloads the app
- **THEN** that additional view is active again after reload when its id is still
  present in the restored catalog

### Requirement: Consistent per-panel close

Every non-default workspace overlay panel (Visualization when treated as closable
to the fixed list, Statistics, Building Structure) SHALL provide a close (X)
control in its own header, and invoking it SHALL return the user to the fixed
Telegram List. Additional monitor views SHALL use the trash control defined by
monitor-views for removal rather than an X that merely hides them while keeping
them in the catalog. The dedicated Last Seen Values overlay SHALL NOT appear as a
closable main panel.

#### Scenario: Closing a panel returns to the list

- **WHEN** the fixed Visualization panel is active and the user clicks the X in
  its header
- **THEN** the fixed Telegram List becomes the active monitor view

#### Scenario: Every non-list panel has a header close

- **WHEN** any of fixed Visualization, Statistics, or Building Structure is
  active as a closable overlay
- **THEN** a close (X) control is present in that panel's header

#### Scenario: Additional view uses trash not Last Seen close

- **WHEN** an additional monitor view is active
- **THEN** its content header provides the destructive trash affordance for
  deletion (subject to protected-list rules) and no dedicated Last Seen Values
  overlay close exists
