## 1. Model

- [x] 1.1 Add `FilterSet` + helpers (`createFilterSet`, `defaultFilterSets`, `matchesAnyFilterSet`, applied-sets, counts) in `types/filters.ts`
- [x] 1.2 Unit tests for OR matching and empty-set behaviour

## 2. Visible-row matching

- [x] 2.1 Extend `SelectVisibleOpts` to accept multiple applied sets (OR)
- [x] 2.2 Delta expansion: max window among filtering sets with SP delta Power
- [x] 2.3 Update `selectVisibleTelegrams` / live view tests

## 3. App + History wiring

- [x] 3.1 App holds `filterSets` + `activeFilterSetId`; derive active filters + applied sets
- [x] 3.2 HistorySearch uses applied sets; `loadHistoryTelegrams` unions multi-set queries
- [x] 3.3 Focus / badge counts sum across sets

## 4. Persistence

- [x] 4.1 Workspace sanitize/save `filterSets` + `activeFilterSetId` (legacy `filters` → one set)
- [x] 4.2 Monitor URL encode/decode indexed set params; flat params remain one set
- [x] 4.3 viewUrl viz links keep single-set flat params (active set)

## 5. FilterPanel UI

- [x] 5.1 Filter-set accordion: Power + name; categories inside; `+` below (remove at ≥2)
- [x] 5.2 Switch / rename / remove set; per-category chrome (not per-set search)
- [x] 5.3 FilterPanel tests for strip placement and OR wiring smoke

## 6. Spec sync

- [x] 6.1 Keep change delta coherent with implementation
