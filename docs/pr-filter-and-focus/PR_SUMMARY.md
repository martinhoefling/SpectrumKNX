# Filter, Focus & Telegram-Table Redesign

**Branch:** `feature/filter-and-focus` → `upstream/main`  
**Scope:** 1 squashed commit · ~229 files · frontend-heavy (+ backend `direction`-Filter)

---

## Summary

Dieses PR überarbeitet den Group-Monitor grundlegend: dreispaltiges Workspace-Layout (Filter | Inhalt | Focus), **mehrere Filter-Sets mit OR-Semantik**, eine neu aufgebaute Telegram-Tabelle mit Quick-Info- und Quick-Filter-Leisten, ein eigenständiges Focus-Panel und stark ausgebautes Visualization-/Last-Seen-Handling. Ziel ist, parallele Monitor-Szenarien (z. B. Licht **oder** HVAC) und Adress-zentriertes Arbeiten ohne Kontextverlust zu ermöglichen.

---

## Layout-Überblick

Drei Panels, die unabhängig ein-/ausklappbar sind:

| Links | Mitte | Rechts |
| --- | --- | --- |
| **Filter-Panel** (Sets + Kategorien) | Telegram List · Visualization · Last Seen | **Focus-Panel** (Targets / Sources) |

![Workspace: Visualization + Filter + Focus](pr-01-overview-visualizer-focus.png)

*Visualization mit Stepped/Linear/Dots/Vlines, Time-Brush, Legend-Facets; links Filter-Set-Accordion, rechts Focus-Liste mit Compact/Verdichten.*

---

## Neue Features & Handling

### 1. Multi Filter Sets (OR über Sets, AND innerhalb)

- Mehrere benannte **Filter Sets** als Accordion (Power, editierbarer Name, Reset).
- **Innerhalb** eines Sets: weiterhin AND (Source ∧ Target ∧ Type ∧ DPT).
- **Über** enabled Sets mit Selections: **OR**.
- `+` fügt ein Set hinzu (Duplikat des aktiven); Entfernen nur bei ≥2 Sets.
- Time-Delta Context ist **global** (unter dem Set-Stack), gilt für alle Sets.
- Persistenz: Workspace + URL (`f0_*` / `f1_*` …); Legacy-`filters` → ein Set.
- History-Load: ein AND-Query pro aktives Set, Union/Dedupe.

**Handling:** Set-Power aus = Selections bleiben, Set fällt aus dem OR. Kategorie ↔ Set (erste Kategorie an ⇒ Set an; letzte aus ⇒ Set aus). Master ↔ Set (erstes Set an ⇒ Master an; letztes Set aus ⇒ Master aus). Time-Delta-Power bleibt über Master/Set-inaktiv editierbar.

### 2. Filter-Panel Redesign

![Filter Target Views + Count Badges](pr-04-filter-target-views.png)

- Kategorien als **exklusives Accordion** (Source / Target / Type / DPT); nur ein Body scrollt.
- Pro Kategorie **Power** (auto-enable bei erster Selection) und Count-Badges.
- **Source-Views:** Devices (Default) · Lines · Locations · Trades · Association.
- **Target-Views:** Groups (Default) · Hierarchy · Functions · Association  
  (Association = KO-Verknüpfung zur Gegenseite statt früherem „Devices“-Flat).
- Chrome je Kategorie: Suche · **Compact** (nur Leaves / selektierte gepinnt) · **Verdichten** (y=0 ausblenden).
- Kein separates Edit-/Active-Filters-View mehr.

### 3. Telegram-Tabelle (TelegramLog → TelegramTable)

![Telegram List mit QI/QF und Daten](pr-05-telegram-list-filled.png)

**Spalten:** Time · Δt · Source · Target · Type · DPT · Value (decoded + Hex).

**Quick Info (QI)** — einklappbare Statistikleiste über dem Header:

- Quellen-/Target-/Type-/DPT-/Telegram-Counts, Min/Max Δt, Max Rate.
- Klickbare Metriken springen zur relevanten Zeile („Go to time“).

**Quick Filter (QF)** — einklappbare Filterzeile unter dem Header:

![QI/QF Chrome (leer, Structure)](pr-03-telegram-list-qi-qf.png)

- Pro Spalte Muster/Ranges (Adress-Wildcards, Name-Regex, Value from/to, DPT-Ranges).
- **Power-Toggles** pro Spalte und global (wie Sidepanel): aus = Muster behalten, Filter inaktiv.
- **Δt-Fenster** (before/after ms) getrennt vom Sidepanel-**Time-Delta max**; SP-Max capped QF nur wenn SP-Filter + Time-Delta-Power aktiv.
- Recent-Value-Dropdowns, Clear-Buttons, vereinheitlichte Inputs.

**Weitere TT-Details:**

- Markierungen / Zeilenfarben, Focus-Filter-Icons in Source/Target-Headern.
- Auto-Pause beim Buffer-Clear (statt manuell pausieren müssen).
- Performance: Frame-Batching, Memoization, reduzierte Re-Renders.

### 4. Focus-Panel (neu)

Rechts: **Focus · Sources · Targets**.

- Listen werden aus angewandten Filter-Sets ∪ SP-matched Telegrams abgeleitet (ohne QF); leere Seite → KO-Association-Expand.
- Master-Filter aus ⇒ volle Projektlisten.
- Pro Zeile Actions: Send · Focus-Filter · Visualize · Last-Seen · Farbe.
- Compact / Verdichten / Suche **getrennt** für Sources vs Targets.
- Navigation zwischen List / Visualizer / Last Seen ohne Fokusverlust.

### 5. Visualization

- Chart-Modi: Stepped · Linear · Dots · Vlines.
- Legend-Facets an Y-Scale/Guide synchron; Hover-Zeit-Pill; Plot-Hover highlightet Legend.
- Time-Brush / Lock / Left-edge-fixed.
- Plot-Targets und Farben über Focus-/Plot-State.

### 6. Last Seen Values

![Last Seen Values](pr-02-last-seen.png)

- Geräte-/GA-zentrierte „zuletzt gesehen“-Ansicht mit Live/Page-Size.
- Direkte Actions: Filter by device · Last Seen toggle · Send.
- Value-Zellen mit visueller Magnitude (Balken) wo sinnvoll.

### 7. Write / Send Panel

![Send / Write to Bus](pr-06-send-panel.png)

- Vereinheitlichte Felder (GA-Combobox, Duration, DPT-Field, Clears, Recent).
- Read-Phase refactored; DPT-Eingabe verbessert.
- Adress-Highlight beim Senden in Tabelle/Focus.

### 8. Backend (klein)

- `GET /api/telegrams` und Export akzeptieren optional `direction` (Incoming/Outgoing) für History/Filter-Queries.

---

## UX-Modell (Kurz)

```
Filter Sets (OR)  ──►  SP-matched Buffer
        │                      │
        │ AND within set       │
        ▼                      ▼
   Sidepanel Power      Focus limit (GA/PA)
                               │
        ┌──────────────────────┼──────────────────────┐
        ▼                      ▼                      ▼
  Telegram List            Visualizer             Last Seen
   + QI / QF                 plots                 devices/GAs
```

| Aktion | Effekt |
| --- | --- |
| Kategorie anhaken | Category-Power auto-on, Filter greift |
| Set-Power aus | Set aus OR, Selections bleiben |
| QF-Spalten-Power aus | Muster bleiben, Spalte filtert nicht |
| Buffer Clear | Pause automatisch |
| Focus → Visualize | Plot-Target toggeln, Panel wechseln möglich |
| Focus → Last Seen | GA/Device in Last-Seen-Set |

---

## Was sich vs. upstream/main ändert (Relevant)

| Bereich | Upstream | Dieser Branch |
| --- | --- | --- |
| Filter | Ein AND-Set | Mehrere Sets, OR dazwischen |
| Sidepanel | Flacher/älterer Chrome | Accordion, Views, Badges, Compact/Verdichten |
| Liste | `TelegramLog` | `TelegramTable` + QI/QF |
| Focus | Kein eigenes Panel | Rechtes Focus-Panel |
| Time-Delta | Ein Fenster | SP-Max vs. QF-Window getrennt |
| Visu | Basis-Charts | Facets, Hover, Modi, Sync mit Focus |
| Persistenz | Einzel-`filters` | `filterSets` + URL-Index, Legacy-kompatibel |

---

## Erledigte Upstream-Issues

Offene Issues in [martinhoefling/SpectrumKNX](https://github.com/martinhoefling/SpectrumKNX/issues), die dieses PR (weitgehend) abschließt. Entscheidungslage in [#370](https://github.com/martinhoefling/SpectrumKNX/issues/370): TabSel bevorzugte **Direction B (Focus Pane)**; umgesetzt ist ein **Hybrid**: Filter-Panel bleibt (mit Sets/Kategorien), Focus-Panel kommt dazu und übernimmt Visu/Last-Seen-Selektion.

### Kern-Epic (offen → durch dieses PR adressiert)

| Issue | Titel | Wie erledigt |
| --- | --- | --- |
| [#370](https://github.com/martinhoefling/SpectrumKNX/issues/370) | **Frontend Revamp: Filter & sidebar redesign** | Hybrid A+B: Filter links (Sets, Kategorien, Power) + Focus rechts (GA/PA-Baskets mit Visu/Last-Seen/Send). Pane-Toggle in allen Group-Monitor-Hauptpanels; Active-Filters-Auto-Pane entfernt. |
| [#272](https://github.com/martinhoefling/SpectrumKNX/issues/272) | filter panel: categories, telegram count | Source-/Target-Views (Devices/Lines/Locations/Trades/Association bzw. Groups/Hierarchy/Functions/Association), Live-Count-Badges, Compact/Verdichten, Accordion statt „active filters“-Pane; Master-/Category-Power. |
| [#275](https://github.com/martinhoefling/SpectrumKNX/issues/275) | filter panel redesign / multipurpose reuse | AND innerhalb eines Sets; **OR über mehrere Filter-Sets** (Accordion statt Tab-Strip). Visu/Last-Seen-Selektion nicht mehr über Active-Filters-View, sondern über **Focus-Panel** (Intent B/C erfüllt). |
| [#363](https://github.com/martinhoefling/SpectrumKNX/issues/363) | Reusable sidebar for visualization & last seen | Ein **FocusPanel** mit Sources/Targets: Multiselect GAs und Devices; pro Zeile Visualize- und Last-Seen-Flags (+ Navigation). Ersetzt separate Visu-/Last-Seen-Sidebars. |
| [#287](https://github.com/martinhoefling/SpectrumKNX/issues/287) | Frontend Revamp (Parent) | Letzte offene Foundations-Gruppe unter dem Epic (`#370` + Kinder). App-Shell `#374`, Telegram-List `#371`, Visu `#372`, Building `#373` sind upstream bereits closed — dieses PR schließt den Filter/Focus-Block. |

### Forum-/Epic-Wünsche aus `#370`-Kommentaren (ebenfalls abgedeckt)

| Wunsch | Wie erledigt |
| --- | --- |
| Focus Pane in allen Main Panels (Direction B) | Focus-Panel global im Group Monitor; Toggle wie Filter; Actions navigieren zu List/Visu/Last Seen. |
| Filter der fokussierten Sources/Targets aus der Tabelle | Column-Header-Icons „Filter list by focused sources/targets“ in der TelegramTable. |
| Enable/disable Filter-Einträge ohne Löschen | Category-/Set-/QF-Power behält Selections/Muster; entspricht auch dem Forum-Wunsch „alle an/aus“ über Master/Set-Power. |
| Visu: eigene Targets vs. Filter/Focus | Plot-Targets und Focus-Visualize-Flags; Focus steuert, was geplottet/angezeigt wird. |
| Visualization-Polish (gemeinsame Zeitachse, Step-Hover, …) | Chart-Modi, Legend-Facets ↔ Y-Scale, Hover-Pill, Time-Brush — siehe Visu-Abschnitt oben. |

### Teilweise / verwandt (nicht als „vollständig closed“ werten)

| Issue | Status | Was dieses PR beiträgt / was offen bleibt |
| --- | --- | --- |
| [#376](https://github.com/martinhoefling/SpectrumKNX/issues/376) | offen | Association-Views und Projektbäume nutzen xknxproject-Verknüpfungen (KO ↔ GA/PA). **Nicht** der volle TanStack-Datenwürfel mit Extra-Spalten/Grouping. |
| [#186](https://github.com/martinhoefling/SpectrumKNX/issues/186) | offen (`unsure`) | Filter-Sets + Workspace/URL-Persistenz sind ein Schritt Richtung Presets; **kein** UI für benannte, speicherbare View-Presets. |
| [#369](https://github.com/martinhoefling/SpectrumKNX/issues/369) | offen | Workspace-Epic (mehrere Instanzen) — unberührt. |
| [#549](https://github.com/martinhoefling/SpectrumKNX/issues/549) | offen | Prozessfrage (großer UI-PR) — inhaltlich Motiv dieses Branches, aber kein Feature-Close. |

### Bereits closed upstream (von diesem Branch mitgenutzt / weitergebaut)

Nicht „neu geschlossen“, aber die Umsetzung baut darauf auf bzw. verfeinert sie: `#374` App-Shell, `#371` Telegram-List (QI/QF/Δt), `#309`/`#311`/`#318` Quick Filter & Info & Time-Delta-Toggle, `#436`/`#437` Filter-Power, `#194` Direction, `#509` Target-Farben, `#530` Δt-Persistenz, `#420` Gewerke/Trades.

---

## Test plan

- [ ] Ein Filter-Set: Source+Target AND wie bisher
- [ ] Zwei Sets mit Selections: Union (OR); leeres Set weitet nicht
- [ ] Set-/Category-/QF-Power: aus = Werte behalten, Matching aus
- [ ] Target Association / Source Association Views und Leaf-Toggles
- [ ] Compact pinnt selektierte Leaves; Verdichten versteckt y=0
- [ ] QI öffnen/schließen, Metrik-Jump; QF Patterns inkl. Δt before/after
- [ ] Buffer Clear → auto-pause; Play setzt Live fort
- [ ] Focus limitiert Listen; Visualize/Last-Seen/Send Actions
- [ ] Visualization Stepped/Linear/Dots/Vlines + Legend facet ↔ Y
- [ ] Workspace/URL Reload mit mehreren Sets; Legacy-URL mit einem Set
- [ ] History Load mit ≥2 Sets (Union)
- [ ] `direction`-Query auf `/api/telegrams` (falls UI setzt)

---

## Notes for reviewers

- Sehr großes Frontend-Diff; sinnvoll nach Bereichen reviewen: FilterPanel/types → TelegramTable → Focus → Visualizer → Persistence.
- Screenshots aus lokaler Session mit geladenem `.knxproj` und Live-Bus/Buffer (`docs/pr-filter-and-focus/`).
- Leeres Filter-Set (keine Selections) bei eingeschaltetem Master = allow-all (klassisch); leere Sets weiten OR nicht.
