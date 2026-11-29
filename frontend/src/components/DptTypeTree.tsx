import React, { useState, useMemo } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { dptKey, type FilterOption } from '../types/filters';
import { dptWidthLabel, formatDptCell } from '../utils/dpt';
import { patchFilterPanelUi, readFilterPanelUi, treeAllCollapsedKey } from '../utils/filterPanelUi';
import type { Tristate, TristateTarget } from '../utils/tristate';
import { CHEVRON_SIZE, ChevronSpacer } from './filterTreeLabel';
import { TriCheckbox } from './TriCheckbox';
import { TtDptStack } from './TtCellLabels';
import { BadgeColumn, FilterCountBadge } from './BadgeColumn';

interface DptTypeTreeProps {
  entries: FilterOption[];
  /** Active DPT filter keys: "1.001" for one subtype, bare "1" for a whole main type. */
  selected: string[];
  onChange: (keys: string[]) => void;
  counts?: Record<string, number>;
  /** Side-panel-filtered tallies (x in x/y badges). Absent → show y only. */
  filteredCounts?: Record<string, number>;
  searchQuery: string;
  /** When false, the leaf stays in selection math but is not rendered (Verdichten). */
  keepLeaf?: (key: string) => boolean;
  /** Persists expand/collapse under this id (the filter pane uses `dpt`). */
  persistKey?: string;
}

/**
 * DPT filter as a tree of main data types (grouped by bit/byte width, #273).
 * The group checkbox toggles the bare main-type key, which the filter logic
 * (`matchesDpt`) already treats as "every subtype of this main type".
 */
function storedMains(persistKey: string | undefined): Record<number, boolean> {
  if (!persistKey) return {};
  const prefix = `${persistKey}:`;
  const map: Record<number, boolean> = {};
  for (const [key, open] of Object.entries(readFilterPanelUi().trees)) {
    if (!key.startsWith(prefix)) continue;
    const main = Number(key.slice(prefix.length));
    if (Number.isInteger(main)) map[main] = open;
  }
  return map;
}

function storedAllCollapsed(persistKey: string | undefined): boolean {
  if (!persistKey) return false;
  return readFilterPanelUi().trees[treeAllCollapsedKey(persistKey)] === true;
}

export const DptTypeTree: React.FC<DptTypeTreeProps> = ({
  entries, selected, onChange, counts, searchQuery, keepLeaf, persistKey,
}) => {
  // Explicit user choice wins; otherwise groups with a selection (or an active
  // search, whose matches would be invisible in collapsed groups) start open.
  // After the DPT category was collapsed, every group stays closed until opened.
  const [openState, setOpenState] = useState<Record<number, boolean>>(() => storedMains(persistKey));
  const [allCollapsed, setAllCollapsed] = useState(() => storedAllCollapsed(persistKey));
  const setOpen = (mains: number[], open: boolean) => {
    setOpenState(prev => {
      const next = { ...prev };
      for (const main of mains) next[main] = open;
      return next;
    });
    if (open && allCollapsed) setAllCollapsed(false);
    if (persistKey) {
      const trees: Record<string, boolean> = {};
      if (open) trees[treeAllCollapsedKey(persistKey)] = false;
      for (const main of mains) trees[`${persistKey}:${main}`] = open;
      patchFilterPanelUi({ trees });
    }
  };

  const groups = useMemo(() => {
    const byMain = new Map<number, FilterOption[]>();
    for (const e of entries) {
      if (e.main == null) continue;
      const list = byMain.get(e.main) ?? [];
      list.push(e);
      byMain.set(e.main, list);
    }
    return [...byMain.entries()]
      .sort(([a], [b]) => a - b)
      .map(([main, opts]) => ({
        main,
        options: opts.sort((a, b) => (a.sub ?? 0) - (b.sub ?? 0)),
        childKeys: opts.map(o => dptKey(o.main!, o.sub)),
      }));
  }, [entries]);

  const inGroup = (main: number, key: string) => key === `${main}` || key.startsWith(`${main}.`);

  const groupState = (main: number, childKeys: string[]): Tristate => {
    if (selected.includes(`${main}`)) return 'on';
    const picked = childKeys.filter(k => selected.includes(k)).length;
    if (picked === 0) return 'off';
    return picked === childKeys.length ? 'on' : 'partial';
  };

  const applyGroup = (main: number, target: TristateTarget) => {
    const rest = selected.filter(k => !inGroup(main, k));
    onChange(target === 'on' ? [...rest, `${main}`] : rest);
  };

  const toggleChild = (main: number, childKeys: string[], key: string) => {
    if (selected.includes(`${main}`)) {
      // The whole main type was selected — keep every other subtype selected.
      onChange([
        ...selected.filter(k => k !== `${main}`),
        ...childKeys.filter(k => k !== key && !selected.includes(k)),
      ]);
    } else {
      onChange(selected.includes(key) ? selected.filter(k => k !== key) : [...selected, key]);
    }
  };

  const applyChild = (main: number, childKeys: string[], key: string, target: TristateTarget) => {
    const currentlyOn = selected.includes(`${main}`) || selected.includes(key);
    if ((target === 'on') === currentlyOn) return;
    toggleChild(main, childKeys, key);
  };

  // tally already stores the main aggregate under the bare key ("1");
  // summing subtypes + bare would double-count.
  const groupCount = (main: number, map: Record<string, number> | undefined): number =>
    map?.[`${main}`] ?? 0;

  const allMains = groups.map(g => g.main);

  return (
    <div>
      {groups.map(({ main, options, childKeys }) => {
        const state = groupState(main, childKeys);
        const open = openState[main] ?? (
          searchQuery !== '' || (!allCollapsed && state !== 'off')
        );
        const width = dptWidthLabel(main);
        const visibleOptions = options.filter(o => {
          const key = dptKey(o.main!, o.sub);
          return !keepLeaf || keepLeaf(key);
        });
        if (visibleOptions.length === 0) return null;
        return (
          <div key={main}>
            <div
              onClick={e => setOpen(
                e.ctrlKey || e.metaKey ? allMains : [main],
                !open,
              )}
              style={{
                display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.3rem 0.25rem',
                borderRadius: '5px', cursor: 'pointer', userSelect: 'none',
                transition: 'background 0.15s',
              }}
              onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = 'var(--bg-hover)'; }}
              onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = 'transparent'; }}
            >
              {open ? (
                <ChevronDown size={CHEVRON_SIZE} style={{ color: 'var(--text-dim)', flexShrink: 0 }} />
              ) : (
                <ChevronRight size={CHEVRON_SIZE} style={{ color: 'var(--text-dim)', flexShrink: 0 }} />
              )}
              <TriCheckbox
                state={state}
                label={`DPT ${main}`}
                onChange={(target) => applyGroup(main, target)}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{
                  fontSize: '0.8125rem', color: 'var(--text-main)', fontFamily: "'JetBrains Mono', monospace",
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}>{`DPT ${main}`}</div>
                {width && (
                  <div style={{
                    fontSize: '0.65rem', color: 'var(--text-dim)',
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  }}>{width}</div>
                )}
              </div>
              {counts && (
                <BadgeColumn>
                  <FilterCountBadge y={groupCount(main, counts)} />
                </BadgeColumn>
              )}
            </div>

            {open && (
              <div style={{ paddingLeft: '1.25rem' }}>
                {visibleOptions.map(o => {
                  const { key, subtitle } = formatDptCell({
                    main: o.main,
                    sub: o.sub,
                    label: o.label,
                    unit: o.unit,
                  });
                  const checked = selected.includes(`${main}`) || selected.includes(key);
                  const leafCount = counts?.[key] ?? 0;
                  return (
                    <div
                      key={key}
                      onClick={() => toggleChild(main, childKeys, key)}
                      style={{
                        display: 'flex', alignItems: 'flex-start', gap: '0.35rem',
                        padding: '0.28rem 0.25rem',
                        borderRadius: '5px', cursor: 'pointer', userSelect: 'none',
                        transition: 'background 0.15s',
                      }}
                      onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = 'var(--bg-hover)'; }}
                      onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = 'transparent'; }}
                    >
                      <div style={{ height: '1.625rem', display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                        <ChevronSpacer />
                      </div>
                      <div style={{ height: '1.625rem', display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                        <TriCheckbox
                          state={checked ? 'on' : 'off'}
                          label={key}
                          onChange={(target) => applyChild(main, childKeys, key, target)}
                        />
                      </div>
                      <TtDptStack
                        dptKey={key}
                        subtitle={subtitle || undefined}
                        reserveSubtitleLine
                        style={{ flex: 1 }}
                        keyTrailing={counts ? (
                          <BadgeColumn>
                            <FilterCountBadge y={leafCount} showZero />
                          </BadgeColumn>
                        ) : undefined}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
