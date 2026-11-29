## ADDED Requirements

### Requirement: Cross category Association views

Source Association SHALL reuse Target subview branch structure (Groups, Hierarchy,
Functions — not Devices): GA branches with KO-linked device leaves; leaf toggles
update Source. Target Association SHALL reuse Source subview branch structure
(Devices, Lines, Locations, Trades): device branches with KO-linked GA leaves;
leaf toggles update Target. Neither nests the other side's Association tab.
Empty other-category selection ⇒ all linked branches; otherwise filter to
selected addresses (same as filter matching: no marks ⇒ all).

#### Scenario: Source Association GA expands to devices

- **WHEN** Source Association Groups is open for a linked GA
- **THEN** the GA is a branch and linked devices appear as leaves; toggling a
  device updates Source filters

#### Scenario: Target Association device expands to GAs

- **WHEN** Target Association Devices is open for a linked device
- **THEN** the device is a branch and linked GAs appear as leaves; toggling a
  GA updates Target filters

### Requirement: Multiple filter sets combine with OR

The Telegram List filter pane SHALL support zero or more named filter sets. Within
each set, active category selections SHALL continue to combine with AND. A
telegram SHALL match the main filter when it matches at least one set that has
selections after `enabledFilters`. A set with no selections SHALL NOT match every
telegram.

#### Scenario: Two sets OR together

- **WHEN** set A filters source `1.1.1` and set B filters target `0/1/2`
- **THEN** telegrams from `1.1.1` and telegrams to `0/1/2` are both shown

#### Scenario: Empty second set does not widen

- **WHEN** set A has selections and set B has none
- **THEN** only telegrams matching set A are shown

### Requirement: Filter sets as accordion sections

The pane SHALL show each filter set as a collapsible section (like categories),
not as a tab strip. Each set header SHALL show a Power control on the left and
an editable name. Expanding a set SHALL select it for editing and SHALL reveal
its Source / Target / Type / DPT categories inside the section. At most one set
SHALL be expanded at a time, and every set SHALL be collapsible (all may be
collapsed). An "Add filter set" control SHALL appear below the set stack. Time-Delta Context SHALL remain global below the sets. A Power-off
set SHALL keep its selections but SHALL NOT participate in OR matching. The
global Filter master Power SHALL be independent of per-set Power except: set on
⇒ global on; last set off ⇒ global off. Tab name fields SHALL be at least as
wide as the word `Filterset` (placeholder / empty fallback `Filterset`).

#### Scenario: Expanded set contains categories

- **WHEN** a filter set is expanded
- **THEN** Source / Target / Type / DPT (when available) are shown inside that set

#### Scenario: Switching sets

- **WHEN** the user expands another filter set
- **THEN** that set becomes active and the previous set collapses

#### Scenario: Add below the stack

- **WHEN** the user activates add filter set
- **THEN** a new set is created below and becomes the expanded active set

#### Scenario: Global master independent of set Power

- **WHEN** two sets are on and the global master is on
- **AND** the user turns Power off on one set
- **THEN** the global master stays on and the other set still matches

#### Scenario: Turning a set on arms the global master

- **WHEN** the global master is off and the user turns a filter set on
- **THEN** the global master turns on

#### Scenario: Global master requires a set on

- **WHEN** every filter set is powered off
- **THEN** the global master is off and cannot be turned on

#### Scenario: Tab name is editable inline

- **WHEN** the user edits the name field on a set header and leaves it empty
- **THEN** the name falls back to `Filterset`

### Requirement: Add and remove filter sets

Each set header SHALL provide send-panel-style − / + controls: − removes that
set when more than one set exists (dimmed / no-op for a sole set); + inserts an
empty set below the row (ctrl/cmd duplicates the row). Removing the last-but-one
set SHALL leave a single set. A sole set with any leaf selection SHALL remain
Power-on.

#### Scenario: Add creates an empty set

- **WHEN** the user activates + on a set header
- **THEN** a new empty set is inserted below that row and becomes active

#### Scenario: Sole set with selections stays on

- **WHEN** only one filter set exists and it has at least one selection
- **THEN** that set's Power is on

### Requirement: Focus lists related addresses from active filter sets

The Focus pane SHALL list physical addresses (PA) and group addresses (GA) from
the union of (1) source/target selections across all applied filter sets
(Power-on sets with selections) and (2) distinct source/target addresses of
telegrams that match those sets in the live buffer under the side-panel filter
alone (Quick Filter SHALL NOT narrow this set; delta-context neighbours SHALL
NOT be included). An empty category SHALL NOT fall back to the full project
list: when one side is still empty after that union, Focus SHALL expand the
other side via KO association (devices ↔ GAs); when neither side has addresses,
that tab lists none. With the global Filter master off, Focus SHALL list the
full project addresses for each tab.

#### Scenario: Two sets contribute different addresses

- **WHEN** set A selects source `1.1.1` and set B selects target `0/1/2`
- **AND** the global master is on
- **THEN** Focus Sources includes `1.1.1` and Focus Targets includes `0/1/2`

#### Scenario: SP-matched telegrams supplement Focus

- **WHEN** applied filters select type Write only
- **AND** the buffer has a Write from `1.1.1` to `0/1/2` and a Read from `2.2.2`
- **AND** the global master is on
- **THEN** Focus Sources includes `1.1.1` and Focus Targets includes `0/1/2`
- **AND** Focus does not include `2.2.2` from the Read

#### Scenario: One-sided selection expands via Association

- **WHEN** applied filters select source `1.1.1` and no targets
- **AND** the global master is on
- **AND** `1.1.1` is KO-linked to GA `0/1/2`
- **AND** the SP-matched buffer does not yet supply targets
- **THEN** Focus Sources includes `1.1.1` and Focus Targets includes `0/1/2`

## MODIFIED Requirements

### Requirement: Active filters are combined with AND

All active filters **within one filter set** SHALL be combined with AND when
determining whether a telegram matches that set; there SHALL be no user control
to combine source and target filters with OR inside a set. Across filter sets,
matching SHALL use OR as defined above.

#### Scenario: Source and target both required inside a set

- **WHEN** a source filter and a target filter are both active in the same set
- **THEN** only telegrams matching the source AND the target match that set

#### Scenario: No AND/OR control is present

- **WHEN** the user views the filter pane
- **THEN** there is no control to switch source/target combination between AND and OR
