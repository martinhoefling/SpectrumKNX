## Context

`ActiveFilters` is one AND-combined set. Matching, history queries, URL and
workspace all assume a single set. QF delta fields live on `ActiveFilters`.

## Decisions

### 1. Filter sets = named wrappers around `ActiveFilters`

```ts
interface FilterSet { id: string; name: string; filters: ActiveFilters }
```

Matching: `sets.map(enabledFilters).filter(hasActiveFilters).some(matchesTelegram)`.
Empty sets do not widen the result (OR with "match all" is forbidden).

### 2. Filter-set accordion

Hierarchy: Filter header → filter-set accordion (Power + editable name; exclusive
open) → inside the open set: Source/Target/Type/DPT → `+` below the set stack →
global Time-Delta. Source/Target views include Flat; Source/Target/DPT chrome is
search / Compact / Verdichten. Set headers use − / + (send-panel style; −
dimmed for a sole set). Set Power off
keeps selections but drops the set from OR matching. Global master Power is
independent of set Power except: set on ⇒ global on; last set off ⇒ global off.
Duplicate active set on `+` (common path).

### 3. Edit surface stays one set

`FilterPanel` still edits `activeFilters` of the expanded/active set. App owns
`filterSets` + `activeFilterSetId` and patches the active entry on change.

### 3b. Focus is global

Focus lists PA/GA from applied (Power-on, non-empty) filter sets: union of
selections **plus** distinct source/target addresses of SP-matched telegrams in
the live buffer (ignore QF; no delta-context neighbours). Empty category ≠ full
project: if a side is still empty after that union, expand via KO association;
neither side has addresses → empty Focus tabs. Master off → no Focus limit
(full project lists).

### 4. Delta / QF

QF UI remains global and reads/writes the **active** set's QF fields. Live
delta expansion uses the **max** before/after among sets that currently filter
and have their SP Time-Delta Power on (else active set, same as today when one
set). Follow-up may lift QF delta out of `ActiveFilters`.

### 5. Persistence

- Workspace: `filterSets` + `activeFilterSetId`; legacy `filters` → one set.
- URL: indexed `f0_src`, `f0_tgt`, … / `f1_…` plus `factive`; flat `src`/`tgt`
  still means a single set (backward compatible).

### 6. History

One set → existing single AND query. Several sets → one AND query per set,
merge/dedupe by telegram identity, respect limit best-effort.

## Risks

- URL length with many sets — acceptable; embedded mode uses localStorage.
- Counts / badges sum selections across sets — label clearly when ≥2 sets.
