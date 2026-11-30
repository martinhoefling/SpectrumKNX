import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { BarChart2, Building2, Clock, Database, FolderInput, LayoutDashboard, Plus, Send, Settings, X } from 'lucide-react';

export type FixedWorkspaceTab = 'settings' | 'building' | 'statistics' | 'send' | 'history';

export type WorkspaceSelection =
  | { kind: 'fixed'; id: FixedWorkspaceTab }
  | { kind: 'monitor'; id: string };

export const PRIMARY_MONITOR_ID = 'm1';

function selectionKey(sel: WorkspaceSelection): string {
  return sel.kind === 'monitor' ? `monitor:${sel.id}` : sel.id;
}

function monitorLabel(index: number): string {
  return index === 0 ? 'Monitor' : `Monitor ${index + 1}`;
}

/** Sections inside the workspace Settings tab (ex-NavDropdown entries). */
export type SettingsSection = 'settings' | 'import' | 'database';

// eslint-disable-next-line react-refresh/only-export-components -- shared settings-section list
export const SETTINGS_SECTIONS: {
  id: SettingsSection;
  label: string;
  icon: typeof Settings;
}[] = [
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'import', label: 'Import / Export', icon: FolderInput },
  { id: 'database', label: 'Database Maintenance', icon: Database },
];

/** Extra monitor tabs are not supported yet. Flip to re-enable the add button. */
const ADD_MONITOR_ENABLED: boolean = false;

/** Fixed tab strip order before dynamic monitors + add. */
const FIXED_WORKSPACE_TABS: {
  id: FixedWorkspaceTab;
  label: string;
  icon?: typeof Settings;
}[] = [
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'building', label: 'Building', icon: Building2 },
  { id: 'statistics', label: 'Statistics', icon: BarChart2 },
  { id: 'send', label: 'Send / read telegrams', icon: Send },
  { id: 'history', label: 'History Search', icon: Clock },
];

/** Continuous card-silhouette focus path: panel + tab ear, open only under the tab. */
const buildWorkspaceFocusPath = (
  w: number,
  h: number,
  tabLeft: number,
  tabRight: number,
  tabTop: number,
  seamY: number,
  radius = 8,
): string => {
  const inset = 0.5;
  const x0 = inset;
  const y0 = inset;
  const x1 = Math.max(inset, w - inset);
  const y1 = Math.max(inset, h - inset);
  const l = Math.min(Math.max(tabLeft, x0), x1);
  const r = Math.min(Math.max(tabRight, x0), x1);
  const top = Math.min(Math.max(tabTop, y0), seamY);
  const seam = Math.min(Math.max(seamY, top), y1);
  const rad = Math.min(radius, Math.max(0, (r - l) / 2), Math.max(0, seam - top));
  // Clockwise outer silhouette; no segment across the tab bottom (l→r at seam).
  return [
    `M ${x0} ${seam}`,
    `L ${l} ${seam}`,
    `L ${l} ${top + rad}`,
    `Q ${l} ${top} ${l + rad} ${top}`,
    `L ${r - rad} ${top}`,
    `Q ${r} ${top} ${r} ${top + rad}`,
    `L ${r} ${seam}`,
    `L ${x1} ${seam}`,
    `L ${x1} ${y1}`,
    `L ${x0} ${y1}`,
    'Z',
  ].join(' ');
};

export const WorkspaceControl = ({
  active,
  onSelect,
  children,
  showSend = false,
  wsConnected = false,
  monitorTabs,
  onAddMonitor,
  onCloseMonitor,
}: {
  active: WorkspaceSelection;
  onSelect: (sel: WorkspaceSelection) => void;
  children: ReactNode;
  /** When false, the Send tab is hidden (write not enabled). */
  showSend?: boolean;
  /** Live WebSocket: green LED on the Settings tab, red when down. */
  wsConnected?: boolean;
  monitorTabs: { id: string }[];
  /** Returns the new monitor id. */
  onAddMonitor: () => string;
  onCloseMonitor: (id: string) => void;
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const tabpanelRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  // After window-frame resize/blur, block ring repaint until a tab is focused again.
  const suppressFocusRingRef = useRef(false);
  // Seam cutout under the connected tab (tablist border when not focused).
  const [seamCut, setSeamCut] = useState<{ left: number; width: number } | null>(null);
  // Single SVG path for the focus silhouette (no corner gaps from pieced borders).
  const [focusRing, setFocusRing] = useState<{
    w: number;
    h: number;
    d: string;
  } | null>(null);

  const fixedTabs = showSend
    ? FIXED_WORKSPACE_TABS
    : FIXED_WORKSPACE_TABS.filter((t) => t.id !== 'send');
  const activeKey = selectionKey(active);
  const tabCount = fixedTabs.length + monitorTabs.length + 1; // + add

  type TabNavItem =
    | { key: string; kind: 'fixed'; id: FixedWorkspaceTab }
    | { key: string; kind: 'monitor'; id: string }
    | { key: 'add'; kind: 'add' };

  const navItems = useMemo((): TabNavItem[] => {
    const items: TabNavItem[] = fixedTabs.map((t) => ({
      key: t.id,
      kind: 'fixed' as const,
      id: t.id,
    }));
    for (const m of monitorTabs) {
      items.push({ key: `monitor:${m.id}`, kind: 'monitor', id: m.id });
    }
    items.push({ key: 'add', kind: 'add' });
    return items;
  }, [fixedTabs, monitorTabs]);

  const updateChromeMetrics = useCallback(() => {
    const root = rootRef.current;
    if (!root) {
      setSeamCut(null);
      setFocusRing(null);
      return;
    }
    const rootRect = root.getBoundingClientRect();
    const w = rootRect.width;
    const h = rootRect.height;

    const selectedEl = tabRefs.current[activeKey] ?? null;
    if (selectedEl) {
      const selRect = selectedEl.getBoundingClientRect();
      setSeamCut({
        left: Math.max(0, Math.round(selRect.left - rootRect.left)),
        width: Math.round(selRect.width),
      });
    } else {
      setSeamCut(null);
    }

    // Window chrome (resize/titlebar) can leave the tab as activeElement while the
    // document/window is inactive — never paint the silhouette then.
    if (suppressFocusRingRef.current || !document.hasFocus()) {
      setFocusRing(null);
      return;
    }

    // "+" is not a content tab — no SVG silhouette; glyph CSS owns its focus frame.
    const activeEl = document.activeElement as HTMLElement | null;
    if (activeEl && root.contains(activeEl) && activeEl.closest('.ws-tab-add')) {
      setFocusRing(null);
      return;
    }

    // During mousedown, focus moves before the panel switch (mouseup/click).
    const focusedEl = (
      activeEl?.classList.contains('ws-tab') && !activeEl.classList.contains('ws-tab-add')
        ? activeEl
        : null
    ) as HTMLElement | null;
    if (!focusedEl || !root.contains(focusedEl)) {
      setFocusRing(null);
      return;
    }
    const tabRect = focusedEl.getBoundingClientRect();
    const tabLeft = tabRect.left - rootRect.left;
    const tabWidth = tabRect.width;
    const tabTop = tabRect.top - rootRect.top;
    const seamY = tabRect.bottom - rootRect.top;
    setFocusRing({
      w,
      h,
      d: buildWorkspaceFocusPath(w, h, tabLeft, tabLeft + tabWidth, tabTop, seamY),
    });
  }, [activeKey]);

  const dropTabFocusRing = useCallback(() => {
    suppressFocusRingRef.current = true;
    setFocusRing(null);
    const el = document.activeElement;
    if (
      el instanceof HTMLElement
      && el.classList.contains('ws-tab')
      && !el.classList.contains('ws-tab-add')
    ) {
      el.blur();
    }
  }, []);

  const focusTabKey = useCallback((key: string) => {
    tabRefs.current[key]?.focus();
  }, []);

  const activateNavItem = useCallback((item: TabNavItem) => {
    if (item.kind === 'fixed') {
      onSelect({ kind: 'fixed', id: item.id });
    } else if (item.kind === 'monitor') {
      onSelect({ kind: 'monitor', id: item.id });
    }
    requestAnimationFrame(() => {
      focusTabKey(item.key);
      updateChromeMetrics();
    });
  }, [onSelect, focusTabKey, updateChromeMetrics]);

  const focusFirstInPanel = useCallback(() => {
    const panel = tabpanelRef.current;
    if (!panel) return;
    const candidates = panel.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    for (const el of candidates) {
      if (el.getAttribute('aria-hidden') === 'true') continue;
      if (el.closest('[aria-hidden="true"]')) continue;
      const style = window.getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none') continue;
      el.focus();
      return;
    }
  }, []);

  const onTablistKeyDown = useCallback((e: ReactKeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    // Close affordance has its own keys; don't treat it as tab navigation.
    if (target.closest('.ws-tab-close')) return;
    const tabBtn = target.closest('.ws-tab') as HTMLElement | null;
    if (!tabBtn || !tabBtn.classList.contains('ws-tab')) return;

    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const currentKey = tabBtn.classList.contains('ws-tab-add')
        ? 'add'
        : (Object.entries(tabRefs.current).find(([, el]) => el === tabBtn)?.[0] ?? activeKey);
      const idx = navItems.findIndex((item) => item.key === currentKey);
      if (idx < 0) return;
      const delta = e.key === 'ArrowRight' ? 1 : -1;
      const next = navItems[(idx + delta + navItems.length) % navItems.length];
      if (!next) return;
      if (next.kind === 'add') {
        setFocusRing(null);
        focusTabKey('add');
        requestAnimationFrame(updateChromeMetrics);
        return;
      }
      activateNavItem(next);
      return;
    }

    if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      setFocusRing(null);
      focusFirstInPanel();
      requestAnimationFrame(updateChromeMetrics);
      return;
    }

    // Delete removes a closable monitor tab (extras only — the first monitor stays).
    if (e.key === 'Delete' && !tabBtn.classList.contains('ws-tab-add')) {
      const currentKey = Object.entries(tabRefs.current).find(([, el]) => el === tabBtn)?.[0] ?? activeKey;
      const navIdx = navItems.findIndex((n) => n.key === currentKey);
      const item = navIdx >= 0 ? navItems[navIdx] : undefined;
      if (!item || item.kind !== 'monitor') return;
      const monitorIdx = monitorTabs.findIndex((m) => m.id === item.id);
      if (monitorIdx <= 0) return;
      e.preventDefault();
      const focusAfter = navItems[navIdx - 1];
      onCloseMonitor(item.id);
      requestAnimationFrame(() => {
        if (focusAfter && focusAfter.kind !== 'add') activateNavItem(focusAfter);
        updateChromeMetrics();
      });
    }
  }, [
    navItems,
    activeKey,
    monitorTabs,
    activateNavItem,
    focusFirstInPanel,
    onCloseMonitor,
    updateChromeMetrics,
  ]);

  const selectFixed = useCallback((id: FixedWorkspaceTab) => {
    onSelect({ kind: 'fixed', id });
    requestAnimationFrame(updateChromeMetrics);
  }, [onSelect, updateChromeMetrics]);

  const selectMonitor = useCallback((id: string) => {
    onSelect({ kind: 'monitor', id });
    requestAnimationFrame(updateChromeMetrics);
  }, [onSelect, updateChromeMetrics]);

  useEffect(() => {
    updateChromeMetrics();
    const root = rootRef.current;
    if (!root) return;
    const ro = new ResizeObserver(() => updateChromeMetrics());
    ro.observe(root);
    // Viewport resize (window frame drag): drop tab focus — browsers often keep
    // activeElement on the tab while the silhouette should disappear.
    const onWindowResize = () => {
      dropTabFocusRing();
      updateChromeMetrics();
    };
    const onWindowBlur = () => {
      dropTabFocusRing();
    };
    const onWindowFocus = () => {
      updateChromeMetrics();
    };
    window.addEventListener('resize', onWindowResize);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('focus', onWindowFocus);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', onWindowResize);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('focus', onWindowFocus);
    };
  }, [updateChromeMetrics, dropTabFocusRing]);

  // Clicks on non-focusable panel chrome leave the tab focused — force blur so the ring drops.
  useEffect(() => {
    const isContentTab = (el: EventTarget | null): el is HTMLElement =>
      el instanceof HTMLElement
      && el.classList.contains('ws-tab')
      && !el.classList.contains('ws-tab-add');

    const onPointerDown = (e: PointerEvent) => {
      const focused = document.activeElement;
      if (!isContentTab(focused)) return;
      const target = e.target;
      if (!(target instanceof Element)) return;
      const hitTab = target.closest('.ws-tab');
      if (hitTab && !hitTab.classList.contains('ws-tab-add')) return;
      dropTabFocusRing();
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [dropTabFocusRing]);

  const cutLeft = seamCut?.left ?? 0;
  const cutWidth = seamCut?.width ?? 0;
  const tabFocused = focusRing != null;
  let zCursor = tabCount;

  return (
  <div
    ref={rootRef}
    data-workspace-control
    data-tab-focused={tabFocused ? 'true' : undefined}
    onFocusCapture={(e) => {
      const t = e.target;
      if (
        t instanceof HTMLElement
        && t.classList.contains('ws-tab')
        && !t.classList.contains('ws-tab-add')
      ) {
        suppressFocusRingRef.current = false;
      }
      updateChromeMetrics();
    }}
    onBlurCapture={(e) => {
      const leaving = e.target;
      // Any content-tab blur hides the ring immediately; focus on another
      // content tab rebuilds it via onFocusCapture / metrics rAF.
      if (
        leaving instanceof HTMLElement
        && leaving.classList.contains('ws-tab')
        && !leaving.classList.contains('ws-tab-add')
      ) {
        setFocusRing(null);
      }
      requestAnimationFrame(updateChromeMetrics);
    }}
    style={{
      position: 'relative',
      flex: 1,
      minHeight: 0,
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
      ['--ws-cut-left' as string]: `${cutLeft}px`,
      ['--ws-cut-width' as string]: `${cutWidth}px`,
    }}
  >
    <style>{`
      [data-workspace-control] {
        /* Opaque stack so chrome matches whether it sits on panel or page. */
        --ws-chrome-bg:
          linear-gradient(
            color-mix(in srgb, var(--bg-subtle) 70%, transparent),
            color-mix(in srgb, var(--bg-subtle) 70%, transparent)
          ),
          var(--bg-dark);
        /* Selected tab / send-panel header fill. */
        --ws-tab-selected-bg:
          linear-gradient(var(--bg-panel), var(--bg-panel)),
          var(--bg-dark);
        --ws-tab-idle-bg: color-mix(in srgb, var(--bg-dark) 88%, var(--text-main) 12%);
        /* Opaque halfway between the selected panel (over --bg-dark) and an idle tab. */
        --ws-tab-add-bg:
          linear-gradient(
            color-mix(in srgb, var(--bg-panel) 50%, var(--ws-tab-idle-bg)),
            color-mix(in srgb, var(--bg-panel) 50%, var(--ws-tab-idle-bg))
          ),
          var(--bg-dark);
      }
      [data-workspace-control] .ws-tablist {
        position: relative;
        z-index: 1;
        display: flex;
        align-items: flex-end;
        flex-shrink: 0;
        padding: 0;
        background: var(--ws-chrome-bg);
        border-bottom: none;
      }
      [data-workspace-control] .ws-tabs-main {
        display: flex;
        align-items: flex-end;
        gap: 0;
        padding-top: 0.7rem;
        padding-left: 0.3rem;
        padding-right: 0.3rem;
        min-width: 0;
      }
      [data-workspace-control] .ws-brand {
        position: absolute;
        left: 50%;
        top: 50%;
        transform: translate(-50%, -50%);
        display: flex;
        align-items: center;
        gap: 0.5rem;
        pointer-events: none;
        z-index: 0;
      }
      [data-workspace-control] .ws-brand img {
        width: 18px;
        height: 18px;
      }
      [data-workspace-control] .ws-brand h1 {
        margin: 0;
        font-size: 1rem;
        font-weight: 700;
        letter-spacing: -0.02em;
        white-space: nowrap;
        line-height: 1.2;
        color: var(--text-main);
      }
      [data-workspace-control] .ws-tablist::after {
        content: '';
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        height: 1px;
        pointer-events: none;
        background:
          linear-gradient(var(--border-color), var(--border-color))
            0 0 / var(--ws-cut-left, 0px) 1px no-repeat,
          linear-gradient(var(--border-color), var(--border-color))
            calc(var(--ws-cut-left, 0px) + var(--ws-cut-width, 0px)) 0 /
            calc(100% - var(--ws-cut-left, 0px) - var(--ws-cut-width, 0px)) 1px no-repeat;
      }
      [data-workspace-control][data-tab-focused] .ws-tablist::after {
        opacity: 0;
      }
      [data-workspace-control] .ws-tab {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 0.35rem;
        margin-bottom: -1px;
        padding: 0.55rem 1.05rem 0.6rem;
        border: 1px solid var(--border-color);
        border-bottom-color: transparent;
        border-radius: 10px 10px 0 0;
        background:
          linear-gradient(
            color-mix(in srgb, var(--bg-dark) 88%, var(--text-main) 12%),
            color-mix(in srgb, var(--bg-dark) 88%, var(--text-main) 12%)
          ),
          var(--bg-dark);
        color: var(--text-dim);
        font-size: 0.92rem;
        font-weight: 600;
        cursor: pointer;
        z-index: var(--ws-tab-z, 0);
      }
      [data-workspace-control] .ws-tab.ws-tab-icon {
        /* Wide enough that only the opaque ears overlap, not the icons. */
        padding: 0.55rem 1.15rem;
        min-width: 3.4rem;
      }
      /* Icon sits left of center so the tab's right side stays free. */
      [data-workspace-control] .ws-tab.ws-tab-icon:not(.ws-tab-add) {
        justify-content: flex-start;
        padding: 0.55rem 1.5rem 0.6rem 0.7rem;
      }
      [data-workspace-control] .ws-tab.ws-tab-icon.ws-tab-add {
        padding: 0.32rem 0.7rem;
        min-width: 2.35rem;
        border-radius: 8px 8px 0 0;
        color: color-mix(in srgb, var(--text-dim) 62%, transparent);
        border-color: color-mix(in srgb, var(--border-color) 55%, transparent);
        background: var(--ws-tab-add-bg);
      }
      /* Extra monitors are not supported yet — keep the affordance, block it. */
      [data-workspace-control] .ws-tab.ws-tab-add[aria-disabled="true"] {
        cursor: not-allowed;
        opacity: 0.4;
      }
      [data-workspace-control] .ws-tab.ws-tab-add[aria-disabled="true"]:hover {
        color: color-mix(in srgb, var(--text-dim) 62%, transparent);
      }
      [data-workspace-control] .ws-tab.ws-tab-add svg {
        width: 15px;
        height: 15px;
      }
      [data-workspace-control] .ws-tab.ws-tab-monitor {
        padding: 0.55rem 0.7rem 0.6rem 1.05rem;
        min-width: 0;
      }
      [data-workspace-control] .ws-tab + .ws-tab {
        margin-left: -0.45rem;
      }
      [data-workspace-control] .ws-tab:hover {
        color: var(--text-main);
      }
      [data-workspace-control] .ws-tab[aria-selected="true"] {
        z-index: 100;
        background: var(--ws-tab-selected-bg);
        border-bottom-color: transparent;
        color: var(--accent-primary);
        /* Raised and a step larger than the idle tabs. */
        padding: 0.72rem 1.28rem 0.68rem;
        font-size: 1rem;
        border-radius: 11px 11px 0 0;
      }
      [data-workspace-control] .ws-tab.ws-tab-icon[aria-selected="true"] {
        justify-content: flex-start;
        padding: 0.72rem 1.7rem 0.68rem 0.85rem;
        min-width: 3.75rem;
      }
      [data-workspace-control] .ws-tab.ws-tab-monitor[aria-selected="true"] {
        padding: 0.72rem 0.85rem 0.68rem 1.28rem;
      }
      [data-workspace-control] .ws-tab[aria-selected="true"] svg {
        width: 20px;
        height: 20px;
      }
      [data-workspace-control] .ws-tab-led {
        position: absolute;
        top: 6px;
        right: 8px;
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: currentColor;
        box-shadow: 0 0 5px color-mix(in srgb, currentColor 75%, transparent);
      }
      [data-workspace-control] .ws-tab-led[data-on="true"] {
        color: var(--success);
      }
      [data-workspace-control] .ws-tab-led[data-on="false"] {
        color: var(--error);
      }
      [data-workspace-control]:has(.ws-tab:not(.ws-tab-add):focus:not([aria-selected="true"])) .ws-tab[aria-selected="true"]:not(:focus),
      [data-workspace-control]:has(.ws-tab:not(.ws-tab-add):active:not([aria-selected="true"])) .ws-tab[aria-selected="true"]:not(:active) {
        z-index: var(--ws-tab-z, 0);
        color: var(--text-dim);
        background:
          linear-gradient(
            color-mix(in srgb, var(--bg-dark) 88%, var(--text-main) 12%),
            color-mix(in srgb, var(--bg-dark) 88%, var(--text-main) 12%)
          ),
          var(--bg-dark);
      }
      /* Focus ring is the SVG silhouette — no per-side borders (avoids corner gaps). */
      [data-workspace-control] .ws-tab:not(.ws-tab-add):focus,
      [data-workspace-control] .ws-tab:not(.ws-tab-add):focus-visible,
      [data-workspace-control] .ws-tab:not(.ws-tab-add):active {
        outline: none;
        z-index: 101;
        background:
          linear-gradient(var(--bg-panel), var(--bg-panel)),
          var(--bg-dark);
        border-color: transparent;
        border-bottom-color: transparent;
        box-shadow: none;
        color: var(--text-main);
      }
      [data-workspace-control] .ws-tab[aria-selected="true"]:focus,
      [data-workspace-control] .ws-tab[aria-selected="true"]:focus-visible,
      [data-workspace-control] .ws-tab[aria-selected="true"]:active {
        color: var(--accent-primary);
        border-color: transparent;
        border-bottom-color: transparent;
      }
      [data-workspace-control] .ws-tab[aria-selected="true"]::after {
        content: '';
        position: absolute;
        left: 0;
        right: 0;
        bottom: -3px;
        height: 4px;
        pointer-events: none;
        background:
          linear-gradient(var(--bg-panel), var(--bg-panel)),
          var(--bg-dark);
      }
      [data-workspace-control]:has(.ws-tab:not(.ws-tab-add):focus:not([aria-selected="true"])) .ws-tab[aria-selected="true"]:not(:focus)::after,
      [data-workspace-control]:has(.ws-tab:not(.ws-tab-add):active:not([aria-selected="true"])) .ws-tab[aria-selected="true"]:not(:active)::after {
        content: none;
      }
      /* "+" keeps idle tab chrome; focus frames the glyph only (no SVG silhouette). */
      [data-workspace-control] .ws-tab-add:focus,
      [data-workspace-control] .ws-tab-add:focus-visible {
        outline: none;
        box-shadow: none;
        color: var(--text-dim);
        border-color: color-mix(in srgb, var(--border-color) 55%, transparent);
        border-bottom-color: transparent;
        background: var(--ws-tab-add-bg);
      }
      [data-workspace-control] .ws-tab-add-glyph {
        display: inline-flex;
        line-height: 0;
        border-radius: 3px;
      }
      [data-workspace-control] .ws-tab-add:focus .ws-tab-add-glyph,
      [data-workspace-control] .ws-tab-add:focus-visible .ws-tab-add-glyph {
        outline: 1px solid var(--focus-ring);
        outline-offset: 3px;
      }
      [data-workspace-control] .ws-tab-close {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        margin: 0;
        padding: 0.05rem;
        border: none;
        border-radius: 4px;
        background: transparent;
        color: inherit;
        cursor: pointer;
        opacity: 0.55;
        line-height: 0;
      }
      [data-workspace-control] .ws-tab-close:hover {
        opacity: 1;
        background: color-mix(in srgb, var(--text-main) 12%, transparent);
      }
      [data-workspace-control] .ws-tabpanel {
        position: relative;
        z-index: 0;
        background:
          linear-gradient(var(--bg-panel), var(--bg-panel)),
          var(--bg-dark);
      }
      [data-workspace-control] .ws-focus-ring {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        pointer-events: none;
        z-index: 5;
        overflow: visible;
      }
      [data-workspace-control] .ws-focus-ring path {
        fill: none;
        stroke: var(--focus-ring);
        stroke-width: 1;
        stroke-linejoin: round;
        stroke-linecap: square;
        vector-effect: non-scaling-stroke;
      }
    `}</style>
    <div className="ws-tablist">
      <div
        className="ws-tabs-main"
        role="tablist"
        aria-label="Workspace"
        onKeyDown={onTablistKeyDown}
      >
        {fixedTabs.map(({ id, label, icon: Icon }) => {
          const z = zCursor--;
          const selected = active.kind === 'fixed' && active.id === id;
          return (
          <button
            key={id}
            ref={(el) => { tabRefs.current[id] = el; }}
            type="button"
            role="tab"
            className={`ws-tab${Icon ? ' ws-tab-icon' : ''}`}
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            aria-label={label}
            title={label}
            style={{
              ['--ws-tab-z' as string]: z,
            }}
            onClick={() => selectFixed(id)}
          >
            {Icon ? <Icon size={18} strokeWidth={2.25} aria-hidden /> : label}
            {id === 'settings' && (
              <span
                className="ws-tab-led"
                data-on={wsConnected ? 'true' : 'false'}
                title={wsConnected ? 'WebSocket active' : 'WebSocket offline'}
                aria-label={wsConnected ? 'WebSocket active' : 'WebSocket offline'}
              />
            )}
          </button>
          );
        })}
        {monitorTabs.map(({ id }, index) => {
          const z = zCursor--;
          const label = monitorLabel(index);
          const selected = active.kind === 'monitor' && active.id === id;
          const closable = index > 0;
          const key = `monitor:${id}`;
          return (
          <button
            key={key}
            ref={(el) => { tabRefs.current[key] = el; }}
            type="button"
            role="tab"
            className={`ws-tab${closable ? ' ws-tab-monitor' : ' ws-tab-icon'}`}
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            aria-label={label}
            title={label}
            style={{
              ['--ws-tab-z' as string]: z,
            }}
            onClick={() => selectMonitor(id)}
          >
            <LayoutDashboard size={18} strokeWidth={2.25} aria-hidden />
            {closable && <span>{label}</span>}
            {closable && (
              <span
                role="button"
                tabIndex={-1}
                className="ws-tab-close"
                title="Close monitor tab"
                aria-label={`Close ${label}`}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onCloseMonitor(id);
                }}
                onMouseDown={(e) => {
                  // Keep focus on the tab strip; don't steal selection mid-click.
                  e.preventDefault();
                  e.stopPropagation();
                }}
              >
                <X size={14} strokeWidth={2.5} aria-hidden />
              </span>
            )}
          </button>
          );
        })}
        <button
          type="button"
          ref={(el) => { tabRefs.current.add = el; }}
          className="ws-tab ws-tab-icon ws-tab-add"
          tabIndex={-1}
          aria-disabled={ADD_MONITOR_ENABLED ? undefined : true}
          aria-label={ADD_MONITOR_ENABLED ? 'Add monitor tab' : 'Add monitor tab (not supported yet)'}
          title={ADD_MONITOR_ENABLED ? 'Add monitor tab' : 'Not supported yet'}
          style={{
            ['--ws-tab-z' as string]: zCursor--,
          }}
          onClick={() => {
            if (!ADD_MONITOR_ENABLED) return;
            const id = onAddMonitor();
            requestAnimationFrame(() => {
              focusTabKey(`monitor:${id}`);
              updateChromeMetrics();
            });
          }}
        >
          <span className="ws-tab-add-glyph">
            <Plus size={15} strokeWidth={2.25} aria-hidden />
          </span>
        </button>
      </div>
      <div className="ws-brand">
        <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" />
        <h1>Spectrum KNX</h1>
      </div>
    </div>
    {focusRing && (
      <svg
        className="ws-focus-ring"
        width={focusRing.w}
        height={focusRing.h}
        viewBox={`0 0 ${focusRing.w} ${focusRing.h}`}
        aria-hidden
      >
        <path d={focusRing.d} />
      </svg>
    )}
    <div
      ref={tabpanelRef}
      className="ws-tabpanel"
      role="tabpanel"
      style={{
        flex: 1,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {children}
    </div>
  </div>
  );
};

