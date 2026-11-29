## Purpose

Defines the Telegram List filter pane's structure and semantics: a single category
view with an optional compact (flat leaf) display mode, all-AND combination of
active filters, and the master enable/disable of the whole filter set.

## Requirements

### Requirement: Per-category list chrome in one pane

The filter pane SHALL present category sections (Source, Target, Type, DPT) as an
exclusive accordion stack: category headers stay visible; at most one collapsible
category SHALL be open at a time (opening one closes the others); the open category's
list body scrolls independently (`overflow-y: auto`) while closed headers only shrink
the remaining space. Collapsible headers SHALL place the expand/collapse chevron on the
right (`ChevronRight` when closed, `ChevronDown` when open) and SHALL highlight the
header when that category is open. Time-Delta Context SHALL be a global pane control
(not part of any filter-set instance), non-collapsible, pinned below the accordion
(`flex-shrink: 0`), and SHALL apply the same max window to every filter set.
Within Source and Target, the fixed chrome under the header SHALL be ordered: view
tabs first, then the search/Compact/Verdichten row, then a divider; only the leaf/tree
list below the divider scrolls. DPT SHALL use the same search-row-then-divider chrome
without view tabs. Source, Target and DPT SHALL each own an autarkic chrome bar (text
filter, Compact, Verdichten) that affects only that category's leaves. Verdichten SHALL
hide leaves solely by badge buffer count (y ≤ 0) and SHALL NOT keep or hide leaves based
on checkbox markings or filtered-count (x). Source views SHALL be Devices (flat leaves,
leftmost default), Lines, Locations, Trades, and Association. Source Association SHALL expose
Target subviews (Groups, Hierarchy, Functions — not Devices or a nested Association) that share
those views' branch structure and presentation; each GA is a branch whose leaves are KO-linked
devices (PAs). Branches are filtered to Target selections (empty ⇒ all GAs with links). Leaf
toggles update Source. Target views SHALL be Groups (flat leaves, leftmost default), Hierarchy,
Functions, and Association (replacing the former Target Devices view). Target Association SHALL
expose Source subviews (Devices, Lines, Locations, Trades — not a nested Association) that share
those views' branch structure; each device is a branch whose leaves are KO-linked GAs. Branches
are filtered to Source selections (empty ⇒ all devices with links). Leaf toggles update Target.
DPT SHALL NOT have a flat-list view or button. Type and Time-Delta Context SHALL NOT
have the chrome bar. The pane SHALL NOT offer separate Edit-filters and Active-filters
views.

#### Scenario: Open category body scrolls; headers stay visible

- **WHEN** Source is open and its leaf list exceeds the available height
- **THEN** only the Source body scrolls and Target/Type/DPT headers remain visible in
  the accordion; Time-Delta stays pinned below

#### Scenario: Opening one category closes the others

- **WHEN** Source is open and the user opens Target
- **THEN** Source collapses and only Target shows a body in the accordion; Time-Delta
  stays pinned below the stack

#### Scenario: Time-Delta is global across filter sets

- **WHEN** the user sets Time-Delta max values then switches to another filter set
- **THEN** the same Time-Delta values and Power state remain

#### Scenario: Open header is highlighted with chevron on the right

- **WHEN** Source is open
- **THEN** its header is visually highlighted and shows a down chevron on the right
- **WHEN** the user collapses Source
- **THEN** the highlight is cleared and the header shows a right chevron

#### Scenario: Switching to Devices view in Source

- **WHEN** Source is showing Lines and the user selects the Devices view tab
- **THEN** Source shows flat leaf rows while Target (and other categories) keep their
  current view

#### Scenario: Per-category chrome persists

- **WHEN** the user enables Source Devices view and Target Verdichten and remounts the pane
- **THEN** Source is still in Devices view and Target Verdichten is still on

#### Scenario: Active count remains visible

- **WHEN** one or more filters are active
- **THEN** the pane header shows the count of active filters

### Requirement: Compact lists pin selected leafs

In compact display, Source, Target and DPT SHALL list only leaf entries (individual
addresses or concrete DPT subtypes). Selected leafs SHALL appear above unselected
ones, including when a search query would otherwise hide them. Toggling a leaf
checkbox SHALL add or remove that leaf from the filter selection that is applied
to matching and to database queries.

#### Scenario: Selected leaf stays visible during search

- **WHEN** a source address is selected and the user searches for text that does not
  match that address
- **THEN** the selected address remains listed at the top of the Source compact list

#### Scenario: Unticking a leaf removes it from the filter set

- **WHEN** a target address is selected in compact display and the user unticks it
- **THEN** that address is no longer in the active target filters

### Requirement: Active filters are combined with AND within a set

All active filters **within one filter set** SHALL be combined with AND when
determining whether a telegram matches that set; there SHALL be no user control
to combine source and target filters with OR inside a set. Across filter sets,
matching SHALL use OR.

#### Scenario: Source and target both required

- **WHEN** a source filter and a target filter are both active in the same set
- **THEN** only telegrams matching the source AND the target match that set

#### Scenario: No AND/OR control is present

- **WHEN** the user views the filter pane
- **THEN** there is no control to switch source/target combination between AND and OR

### Requirement: Legacy OR links load as AND

A shared link or saved workspace that carries the legacy source/target OR parameter
SHALL load without error, and its filters SHALL be applied with AND.

#### Scenario: Old OR link degrades to AND

- **WHEN** the user opens a link whose parameters request source/target OR combination
- **THEN** the app loads the link's filters and applies them with AND

### Requirement: Master enable/disable of the filter set

The filter pane SHALL provide a control to temporarily disable the entire active
filter set without clearing it, and to re-enable it. While the set is disabled, the
Telegram List SHALL show all telegrams, and the active filters SHALL be preserved so
that re-enabling restores the previous result.

#### Scenario: Disabling shows everything

- **WHEN** filters are active and the user disables the filter set
- **THEN** the Telegram List shows all telegrams and the filters are not cleared

#### Scenario: Re-enabling restores the filtered result

- **WHEN** the filter set has been disabled and the user re-enables it
- **THEN** the Telegram List again shows only telegrams matching the preserved filters

#### Scenario: Disabled state persists across navigation

- **WHEN** the user disables the filter set and navigates away and back to the
  Telegram List
- **THEN** the filter set is still disabled and still preserved

### Requirement: Source Lines, Locations, and Trades trees share selection

When an ETS project is loaded and the pane is in tree display, the Source category
SHALL offer Lines, Locations, and Trades views. Lines SHALL group individual
addresses by topology (area/line). Locations SHALL group the same addresses by
the project's building spaces (including an Unassigned bucket for devices not
placed in a space). Trades SHALL be offered as a third view; until ETS
trades/Gewerke are supported it SHALL show an empty state. All Source views SHALL
read and write the same Source filter selection. Compact display SHALL hide the
Source view switcher and show the flat Source leaf list.

#### Scenario: Selecting a PA in Locations selects it in Lines

- **WHEN** the user selects a device address in the Locations tree and switches to Lines
- **THEN** that address remains selected in the Lines tree

#### Scenario: Trades view is empty until supported

- **WHEN** the user opens the Trades view under Source
- **THEN** the pane shows that no trades are available

#### Scenario: Compact hides the Source view switcher

- **WHEN** compact display is active
- **THEN** the Source category does not show the Lines/Locations/Trades switcher

### Requirement: Target Groups and Functions trees share selection

When an ETS project is loaded and the pane is in tree display, the Target category
SHALL offer Groups and Functions views. Groups SHALL group group addresses by
ETS group ranges. Functions SHALL group the same addresses by ETS functions
(a GA may appear under more than one function). Both views SHALL read and write
the same Target filter selection. Compact display SHALL hide the Groups/Functions
switcher and show the flat Target leaf list.

#### Scenario: Selecting a GA in Functions selects it in Groups

- **WHEN** the user selects a group address in the Functions tree and switches to Groups
- **THEN** that address remains selected in the Groups tree

#### Scenario: Compact hides the Target view switcher

- **WHEN** compact display is active
- **THEN** the Target category does not show the Groups/Functions switcher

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
