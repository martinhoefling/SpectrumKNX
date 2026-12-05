import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { BarChart2, Building2, Clock, LayoutDashboard, Send, Settings } from 'lucide-react';

export type FixedWorkspaceTab = 'settings' | 'building' | 'statistics' | 'send' | 'history';

export type WorkspaceSelection =
  | { kind: 'fixed'; id: FixedWorkspaceTab }
  | { kind: 'monitor'; id: string };

export const PRIMARY_MONITOR_ID = 'm1';

function selectionKey(sel: WorkspaceSelection): string {
  return sel.kind === 'monitor' ? `monitor:${sel.id}` : sel.id;
}

/** Fixed tab strip order before the monitor tab. */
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
  chromeOverlayRef,
  brandPillHostRef,
  pillElevated = false,
}: {
  active: WorkspaceSelection;
  onSelect: (sel: WorkspaceSelection) => void;
  children: ReactNode;
  /** When false, the Send tab is hidden (write not enabled). */
  showSend?: boolean;
  /** Live WebSocket: green LED on the Settings tab, red when down. */
  wsConnected?: boolean;
  /**
   * Absolute layer over the tab panel (below the tablist) for the buffer
   * status pill in its monitor-header home position.
   */
  chromeOverlayRef?: (el: HTMLDivElement | null) => void;
  /**
   * Host under the brand title for the elevated status pill. Centered on the
   * brand box via CSS (no pill width reserve); main tabs stay above via z-index.
   */
  brandPillHostRef?: (el: HTMLDivElement | null) => void;
  /** Buffer status pill is parked under the brand — lift the title for it. */
  pillElevated?: boolean;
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
  const tabCount = fixedTabs.length + 1;

  type TabNavItem =
    | { key: string; kind: 'fixed'; id: FixedWorkspaceTab }
    | { key: string; kind: 'monitor'; id: string };

  const navItems = useMemo((): TabNavItem[] => {
    const items: TabNavItem[] = fixedTabs.map((t) => ({
      key: t.id,
      kind: 'fixed' as const,
      id: t.id,
    }));
    items.push({ key: `monitor:${PRIMARY_MONITOR_ID}`, kind: 'monitor', id: PRIMARY_MONITOR_ID });
    return items;
  }, [fixedTabs]);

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
    const tablist = root.querySelector('.ws-tablist');
    if (tablist instanceof HTMLElement) {
      root.style.setProperty('--ws-tablist-h', `${Math.round(tablist.getBoundingClientRect().height)}px`);
    }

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

    const activeEl = document.activeElement as HTMLElement | null;
    // During mousedown, focus moves before the panel switch (mouseup/click).
    const focusedEl = (
      activeEl?.classList.contains('ws-tab') ? activeEl : null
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
    const tabBtn = target.closest('.ws-tab') as HTMLElement | null;
    if (!tabBtn || !tabBtn.classList.contains('ws-tab')) return;

    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const currentKey = Object.entries(tabRefs.current).find(([, el]) => el === tabBtn)?.[0] ?? activeKey;
      const idx = navItems.findIndex((item) => item.key === currentKey);
      if (idx < 0) return;
      const delta = e.key === 'ArrowRight' ? 1 : -1;
      const next = navItems[(idx + delta + navItems.length) % navItems.length];
      if (!next) return;
      activateNavItem(next);
      return;
    }

    if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      setFocusRing(null);
      focusFirstInPanel();
      requestAnimationFrame(updateChromeMetrics);
    }
  }, [
    navItems,
    activeKey,
    activateNavItem,
    focusFirstInPanel,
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
      && el.classList.contains('ws-tab');

    const onPointerDown = (e: PointerEvent) => {
      const focused = document.activeElement;
      if (!isContentTab(focused)) return;
      const target = e.target;
      if (!(target instanceof Element)) return;
      if (target.closest('.ws-tab')) return;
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
    data-pill-elevated={pillElevated ? 'true' : undefined}
    onFocusCapture={(e) => {
      const t = e.target;
      if (
        t instanceof HTMLElement
        && t.classList.contains('ws-tab')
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
      }
      [data-workspace-control] .ws-tablist {
        position: relative;
        z-index: 5;
        display: flex;
        align-items: stretch;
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
        padding-left: 0;
        padding-right: 0;
        flex-shrink: 0;
        position: relative;
        z-index: 2;
      }
      /* Remaining width beside main tabs. Brand title sizes the slot floor
         (--ws-chrome-brand-slot-min); the status pill centers under the brand
         via CSS and must not expand this. */
      [data-workspace-control] .ws-brand-slot {
        flex: 1 1 auto;
        min-width: var(--ws-chrome-brand-slot-min, 0px);
        position: relative;
        z-index: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        overflow: visible;
        pointer-events: none;
      }
      [data-workspace-control][data-pill-elevated] .ws-brand-slot {
        justify-content: flex-start;
        padding-top: 0.35rem;
        padding-bottom: 1.75rem;
      }
      [data-workspace-control] .ws-brand {
        position: relative;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.2rem;
        pointer-events: none;
        flex-shrink: 0;
        max-width: 100%;
      }
      [data-workspace-control] .ws-brand-title {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        max-width: 100%;
        overflow: hidden;
      }
      [data-workspace-control] .ws-brand img {
        width: 18px;
        height: 18px;
        flex-shrink: 0;
      }
      [data-workspace-control] .ws-brand h1 {
        margin: 0;
        font-size: 1rem;
        font-weight: 700;
        letter-spacing: -0.02em;
        white-space: nowrap;
        line-height: 1.2;
        color: var(--text-main);
        overflow: hidden;
        text-overflow: ellipsis;
      }
      /* Pill parks under the brand box — left 50% of brand, no width math. */
      [data-workspace-control] .ws-brand-pill-host {
        position: absolute;
        left: 50%;
        top: 100%;
        transform: translateX(-50%);
        margin-top: 0.15rem;
        pointer-events: none;
        z-index: 1;
      }
      [data-workspace-control] .ws-brand-pill-host > * {
        pointer-events: auto;
      }
      /* Below the tablist only — never covers main panel tabs. */
      [data-workspace-control] .ws-chrome-overlay {
        position: absolute;
        top: var(--ws-tablist-h, 2.75rem);
        left: 0;
        right: 0;
        bottom: 0;
        z-index: 4;
        pointer-events: none;
        overflow: visible;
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
        /* Wide enough that only the opaque ears overlap, not the icons.
           Icon sits left of center so the tab's right side stays free. */
        justify-content: flex-start;
        padding: 0.55rem 1.5rem 0.6rem 0.7rem;
        min-width: 3.4rem;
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
        color: var(--success-signal);
      }
      [data-workspace-control] .ws-tab-led[data-on="false"] {
        color: var(--error);
      }
      [data-workspace-control]:has(.ws-tab:focus:not([aria-selected="true"])) .ws-tab[aria-selected="true"]:not(:focus),
      [data-workspace-control]:has(.ws-tab:active:not([aria-selected="true"])) .ws-tab[aria-selected="true"]:not(:active) {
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
      [data-workspace-control] .ws-tab:focus,
      [data-workspace-control] .ws-tab:focus-visible,
      [data-workspace-control] .ws-tab:active {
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
      [data-workspace-control]:has(.ws-tab:focus:not([aria-selected="true"])) .ws-tab[aria-selected="true"]:not(:focus)::after,
      [data-workspace-control]:has(.ws-tab:active:not([aria-selected="true"])) .ws-tab[aria-selected="true"]:not(:active)::after {
        content: none;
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
        <button
          type="button"
          ref={(el) => { tabRefs.current[`monitor:${PRIMARY_MONITOR_ID}`] = el; }}
          role="tab"
          className="ws-tab ws-tab-icon"
          aria-selected={active.kind === 'monitor'}
          tabIndex={active.kind === 'monitor' ? 0 : -1}
          aria-label="Monitor"
          title="Monitor"
          style={{
            ['--ws-tab-z' as string]: zCursor--,
          }}
          onClick={() => selectMonitor(PRIMARY_MONITOR_ID)}
        >
          <LayoutDashboard size={18} strokeWidth={2.25} aria-hidden />
        </button>
      </div>
      <div className="ws-brand-slot" data-ws-brand-slot="">
        <div className="ws-brand" data-ws-brand="">
          <div className="ws-brand-title" data-ws-brand-title="">
            <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" />
            <h1>Spectrum KNX</h1>
          </div>
          <div
            ref={brandPillHostRef}
            className="ws-brand-pill-host"
            data-ws-brand-pill-host=""
          />
        </div>
      </div>
    </div>
    <div ref={chromeOverlayRef} className="ws-chrome-overlay" data-ws-chrome-overlay="" />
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

