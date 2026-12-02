import { useState, type ReactNode } from 'react';
import { ChartCollapseHeader } from './ChartCollapseHeader';
import { ChartGroupSelect } from './ChartGroupSelect';
import { ChartLockButton } from './ChartLockButton';
import { ChartSectionLabel, type GroupFoldOpts } from './ChartSectionLabel';
import { applyShellFold, peerDeepStamp } from '../utils/branchFold';
import {
  readChartCollapsed,
  writeChartCollapsed,
} from '../utils/chartCollapsed';
import {
  NONE_FUNCTION_SECTION_LABEL,
  UNKNOWN_SECTION_KEY,
  UNKNOWN_SECTION_LABEL,
  type ChartGroupBy,
  type ChartSection,
} from '../utils/chartGrouping';

function sectionCollapsePrefKey(collapseKey: string | undefined, secKey: string): string | undefined {
  return collapseKey ? `${collapseKey}::sec:${secKey}` : undefined;
}

/**
 * Card chrome for a grouped metric: one header (this chart's group dropdown
 * and lock), then each section as its own chart area with a right-aligned
 * attribute label under the grouping dropdown. Non-last sections are
 * separated at the chart drag-handle line.
 */
export function ChartGroupedShell({
  title,
  groupLabel,
  collapseKey,
  groupBy,
  onGroupByChange,
  locked,
  onToggleLock,
  headerExtra,
  onFoldPeers,
  foldSync,
  sections,
  renderSection,
}: {
  title: string;
  groupLabel?: string;
  collapseKey?: string;
  groupBy: ChartGroupBy;
  onGroupByChange?: (next: ChartGroupBy, opts?: GroupFoldOpts) => void;
  locked?: boolean;
  onToggleLock?: () => void;
  /** Sits in the header, to the right of the lock (chart share). */
  headerExtra?: ReactNode;
  onFoldPeers?: (collapsed: boolean, deep?: boolean) => void;
  foldSync?: number;
  sections: ChartSection[];
  renderSection: (section: ChartSection, opts: { isLast: boolean }) => ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(() => (
    collapseKey ? readChartCollapsed(collapseKey) : false
  ));
  const [secCollapsed, setSecCollapsed] = useState<Record<string, boolean>>(() => {
    const m: Record<string, boolean> = {};
    for (const sec of sections) {
      const pref = sectionCollapsePrefKey(collapseKey, sec.key);
      m[sec.key] = pref ? readChartCollapsed(pref) : false;
    }
    return m;
  });

  const sectionKeys = sections.map(s => s.key).join('\0');
  const [knownSectionKeys, setKnownSectionKeys] = useState(sectionKeys);
  if (knownSectionKeys !== sectionKeys) {
    setKnownSectionKeys(sectionKeys);
    setSecCollapsed(prev => {
      let changed = false;
      const next = { ...prev };
      for (const sec of sections) {
        if (sec.key in next) continue;
        const pref = sectionCollapsePrefKey(collapseKey, sec.key);
        next[sec.key] = pref ? readChartCollapsed(pref) : false;
        changed = true;
      }
      return changed ? next : prev;
    });
  }
  const writeSections = (next: boolean) => {
    const m: Record<string, boolean> = {};
    for (const sec of sections) {
      m[sec.key] = next;
      const pref = sectionCollapsePrefKey(collapseKey, sec.key);
      if (pref) writeChartCollapsed(pref, next);
    }
    setSecCollapsed(m);
  };
  const [seenFoldSync, setSeenFoldSync] = useState(foldSync);
  const [seenPeerDeep, setSeenPeerDeep] = useState(0);
  if (seenFoldSync !== foldSync) {
    setSeenFoldSync(foldSync);
    if (foldSync != null && collapseKey) setCollapsed(readChartCollapsed(collapseKey));
    const deep = peerDeepStamp();
    if (seenPeerDeep !== deep.nonce) {
      setSeenPeerDeep(deep.nonce);
      writeSections(deep.collapsed);
    }
  }
  const toggleCollapsed = (opts?: GroupFoldOpts) => {
    applyShellFold(opts, {
      setSelf: next => {
        setCollapsed(next);
        if (collapseKey) writeChartCollapsed(collapseKey, next);
      },
      foldPeers: onFoldPeers,
      setDeep: writeSections,
    });
  };
  const toggleSection = (secKey: string, opts?: GroupFoldOpts) => {
    if (!opts || opts.open === undefined) return;
    const next = !opts.open;
    const writeOne = (key: string, collapsed: boolean) => {
      const pref = sectionCollapsePrefKey(collapseKey, key);
      if (pref) writeChartCollapsed(pref, collapsed);
    };
    if (opts.siblings === 'none') {
      setSecCollapsed(prev => ({ ...prev, [secKey]: next }));
      writeOne(secKey, next);
      return;
    }
    const m: Record<string, boolean> = {};
    for (const sec of sections) {
      const collapsed = sec.key === secKey
        ? next
        : opts.siblings === 'close'
          ? true
          : next;
      m[sec.key] = collapsed;
      writeOne(sec.key, collapsed);
    }
    setSecCollapsed(m);
  };

  return (
    <div
      style={{
        marginBottom: collapsed ? '0.35rem' : '0.5rem',
        background: 'var(--bg-inset)',
        border: '1px solid var(--border-color)',
      }}
    >
      <div style={{ borderBottom: '2px solid var(--border-color)' }}>
        <ChartCollapseHeader
          title={title}
          groupLabel={groupLabel}
          collapsed={collapsed}
          onToggle={toggleCollapsed}
          trailing={(onGroupByChange || onToggleLock || headerExtra) ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              {onGroupByChange && (
                <ChartGroupSelect value={groupBy} onChange={onGroupByChange} />
              )}
              {onToggleLock && <ChartLockButton locked={!!locked} onToggle={onToggleLock} />}
              {headerExtra}
            </div>
          ) : undefined}
        />
      </div>
      {!collapsed && sections.map((sec, i) => {
        const label = sec.label
          || (groupBy === 'function' ? NONE_FUNCTION_SECTION_LABEL : UNKNOWN_SECTION_LABEL);
        const folded = secCollapsed[sec.key] ?? false;
        return (
          <div key={sec.key}>
            <ChartSectionLabel
              label={label}
              unknown={sec.key === UNKNOWN_SECTION_KEY || !sec.label}
              reserveLock={!!onToggleLock}
              collapsed={folded}
              onToggle={opts => toggleSection(sec.key, opts)}
            />
            {!folded && renderSection(sec, { isLast: i === sections.length - 1 })}
          </div>
        );
      })}
    </div>
  );
}
