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
to combine source and target filters with OR inside a set. Multiple named filter
sets SHALL OR together (see multi-filter-set-or change).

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
