import {
  useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState,
} from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Crosshair, LineChart, List, Plus, Trash2 } from 'lucide-react';

import { KeepInWindow } from '../hooks/useFitInWindow';
import { PORTAL_MENU_Z } from '../hooks/useValuehelpField';
import { fitBoxInWindow } from '../utils/fitInWindow';
import { onPaneDragEnd } from '../utils/paneDragLock';
import {
  canDeleteView,
  canReorderExtraView,
  FIXED_LIST_NAME,
  FIXED_VISU_NAME,
  type MonitorCatalog,
  type MonitorView,
  type MonitorViewType,
  type ReorderSide,
} from '../utils/monitorViews';
import { flashLoss, lossGesture } from '../utils/toggleClick';
import {
  availableForExtrasPx,
  estimateExtraEarWidthPx,
  extrasContributionPx,
  measureEarStripBudgetPx,
  packEarStripExtras,
} from '../utils/earStripOverflow';

export type MonitorEarsProps = {
  catalog: MonitorCatalog;
  onSelect: (id: string) => void;
  onAdd: (type: MonitorViewType) => void;
  onRename: (id: string, name: string) => void;
  onSetTarget: (id: string) => void;
  /** Destructive delete of an additional (non-fixed) view. */
  onDelete?: (id: string) => void;
  /** Drag-reorder additional ears (all extras, including Last Seen). */
  onReorder?: (draggedId: string, anchorId: string, side: ReorderSide) => void;
  /** After add: App asks the strip to open rename (survives table remount). */
  pendingRenameId?: string | null;
  onPendingRenameConsumed?: () => void;
};

const ADD_VIEW_OPTIONS: { type: MonitorViewType; label: string; Icon: typeof List }[] = [
  { type: 'list', label: `New ${FIXED_LIST_NAME}`, Icon: List },
  { type: 'visualizer', label: `New ${FIXED_VISU_NAME}`, Icon: LineChart },
];

const ADD_VIEW_MENU_W = 220;
const EAR_OVERLAP_PX = 5.6; // matches .tt-panel-tab + .tt-panel-tab { margin-left: -0.35rem }
/** Target ear FLIP duration when + ↔ chevron reflows the strip. */
const TARGET_EAR_FLIP_MS = 220;

/**
 * Survives MonitorEars remount when Ctrl-chevron selects another ear:
 * TelegramTable keys by list id, so headerLeading (and these ears) remount
 * and would otherwise drop in-component `manualChevron` back to +.
 */
let stickyManualChevron = false;
/** True when sticky came from Ctrl / menu (not auto width). Auto-sticky
 *  clears again when the strip fits so pure overflow can leave chevron. */
let stickyManualFromUser = false;

/** Test helper: clear session sticky so suites do not leak chevron mode. */
export function resetMonitorEarsStickyUiForTests(): void {
  stickyManualChevron = false;
  stickyManualFromUser = false;
}

const fixedEarIcon = (view: MonitorView): typeof List => (
  view.type === 'visualizer' ? LineChart : List
);

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

/**
 * Monitor ears: fixed icon tabs (Telegram List / Visualization) plus additional
 * named views. When every extra fits, all stay in the strip ("+" mode). When
 * space runs out, chevron mode keeps fixed ears plus the selected / targeted /
 * first (undeletable) extras in the strip; every other extra goes to the
 * dropdown (each with a delete affordance, plus "New …" add actions). Picking
 * a dropdown ear (not "New …") makes it the target and pins it into the strip.
 */
export function MonitorEars({
  catalog, onSelect, onAdd, onRename, onSetTarget, onDelete, onReorder,
  pendingRenameId = null, onPendingRenameConsumed,
}: MonitorEarsProps) {
  const [chooserOpen, setChooserOpen] = useState(false);
  const [menuBox, setMenuBox] = useState<{ top: number; left: number; width: number } | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [visibleExtraIds, setVisibleExtraIds] = useState<string[] | null>(() => {
    if (!stickyManualChevron) return null;
    const t = catalog.activeTargetId;
    return catalog.views.some(v => !v.fixed && v.id === t) ? [t] : null;
  });
  const [overflowExtraIds, setOverflowExtraIds] = useState<string[]>([]);
  // Seed from sticky so a remount after menu-pick/select does not flash "+".
  const [useOverflowChevron, setUseOverflowChevron] = useState(stickyManualChevron);
  /** Ctrl-click "+": stay in chevron even when width would allow "+". */
  const [manualChevron, setManualChevron] = useState(stickyManualChevron);
  /** Menu pick / New …: pin as target in the strip before App catalog catches up. */
  const [pinnedTargetId, setPinnedTargetId] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; side: ReorderSide } | null>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const addBtnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const renamingIdRef = useRef<string | null>(null);
  const pinnedTargetIdRef = useRef<string | null>(null);
  const manualChevronRef = useRef(stickyManualChevron);
  /** Mirrors `useOverflowChevron` for enter-transition detection inside pack. */
  const useOverflowChevronRef = useRef(stickyManualChevron);
  /** True when pack would use chevron from width alone (blocks Ctrl reverse). */
  const autoChevronRef = useRef(false);
  const draftRef = useRef(draft);
  const suppressRenameBlurRef = useRef(false);
  const widthCacheRef = useRef<Map<string, number>>(new Map());
  const earElsRef = useRef<Map<string, HTMLElement>>(new Map());
  const packRafRef = useRef(0);
  /** null = not packed yet (show all for measure); mirrors visibleExtraIds. */
  const visibleExtraIdsRef = useRef<string[] | null>(null);
  const overflowExtraIdsRef = useRef(overflowExtraIds);
  overflowExtraIdsRef.current = overflowExtraIds;
  /** FLIP: pre-layout left of the target ear that stays through a pack change. */
  const flipFromLeftRef = useRef<number | null>(null);
  const flipEarIdRef = useRef<string | null>(null);
  const dragOriginRef = useRef<EventTarget | null>(null);
  const draggingIdRef = useRef<string | null>(null);
  const didDragRef = useRef(false);
  renamingIdRef.current = renamingId;
  pinnedTargetIdRef.current = pinnedTargetId;
  manualChevronRef.current = manualChevron;
  draftRef.current = draft;

  const setManualChevronMode = useCallback((on: boolean, fromUser = false) => {
    stickyManualChevron = on;
    if (on && fromUser) stickyManualFromUser = true;
    if (!on) stickyManualFromUser = false;
    manualChevronRef.current = on;
    setManualChevron(on);
  }, []);

  // Fixed icon ears stay always. Every non-fixed view is an "extra" that can
  // overflow in chevron mode (including the protected default list).
  const { fixedViews, extras } = useMemo(() => {
    const fixed = catalog.views.filter(v => v.fixed);
    return {
      fixedViews: fixed,
      extras: catalog.views.filter(v => !v.fixed),
    };
  }, [catalog.views]);

  // Optimistic pin until App's activeTargetId catches up after a menu pick / New …
  const effectiveTargetId = (
    pinnedTargetId && extras.some(v => v.id === pinnedTargetId)
      ? pinnedTargetId
      : catalog.activeTargetId
  );

  const total = catalog.views.length + 1;

  const commitRename = useCallback(() => {
    const id = renamingIdRef.current;
    if (!id) return;
    onRename(id, draftRef.current);
    renamingIdRef.current = null;
    setRenamingId(null);
  }, [onRename]);

  const packStripRef = useRef<() => void>(() => {});

  const selectEar = useCallback((id: string) => {
    onSelect(id);
    // Repack: chevron strip only pins the target, not the active view.
    if (packRafRef.current) {
      cancelAnimationFrame(packRafRef.current);
      packRafRef.current = 0;
    }
    packStripRef.current();
  }, [onSelect]);

  /** Select the strip target and park it first after Visualization. */
  const enterChevronWithTarget = useCallback((stripTargetId: string | null | undefined) => {
    if (!stripTargetId) return;
    const targetExtra = extras.find(v => v.id === stripTargetId);
    if (!targetExtra) return;
    if (catalog.activeViewId !== targetExtra.id) {
      selectEar(targetExtra.id);
    }
    const firstExtra = extras[0];
    if (onReorder && firstExtra && targetExtra.id !== firstExtra.id) {
      onReorder(targetExtra.id, firstExtra.id, 'before');
    }
  }, [extras, catalog.activeViewId, selectEar, onReorder]);

  useEffect(() => {
    if (!pendingRenameId) return;
    const view = catalog.views.find(v => v.id === pendingRenameId);
    if (!view || view.fixed) {
      onPendingRenameConsumed?.();
      return;
    }
    // New … is already activeTarget in App; pin so chevron strip shows it for rename.
    pinnedTargetIdRef.current = view.id;
    setPinnedTargetId(view.id);
    setRenamingId(view.id);
    setDraft(view.name);
    onPendingRenameConsumed?.();
  }, [pendingRenameId, catalog.views, onPendingRenameConsumed]);

  // Clear optimistic pin once the catalog target matches.
  useEffect(() => {
    if (pinnedTargetId != null && catalog.activeTargetId === pinnedTargetId) {
      pinnedTargetIdRef.current = null;
      setPinnedTargetId(null);
    }
  }, [catalog.activeTargetId, pinnedTargetId]);

  useEffect(() => {
    if (!renamingId) return;
    const onPointerDown = (e: PointerEvent) => {
      const input = renameInputRef.current;
      if (input && (e.target === input || input.contains(e.target as Node))) return;
      suppressRenameBlurRef.current = true;
      const finish = () => {
        commitRename();
        suppressRenameBlurRef.current = false;
        window.removeEventListener('pointerup', finish, true);
        window.removeEventListener('pointercancel', finish, true);
      };
      window.addEventListener('pointerup', finish, true);
      window.addEventListener('pointercancel', finish, true);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [renamingId, commitRename]);

  const cacheEarWidth = useCallback((id: string, el: HTMLElement | null) => {
    if (!el) {
      earElsRef.current.delete(id);
      return;
    }
    earElsRef.current.set(id, el);
    const w = el.getBoundingClientRect().width;
    if (w > 0) widthCacheRef.current.set(id, w);
  }, []);

  const readWidth = useCallback((id: string, fallbackName?: string) => {
    const el = earElsRef.current.get(id);
    if (el) {
      const w = el.getBoundingClientRect().width;
      if (w > 0) {
        widthCacheRef.current.set(id, w);
        return w;
      }
    }
    return widthCacheRef.current.get(id)
      ?? (fallbackName != null ? estimateExtraEarWidthPx(fallbackName) : 40);
  }, []);

  const packStrip = useCallback(() => {
    const tabs = tabsRef.current;
    if (!tabs) return;

    // Budget from the header row (trailing + leading chrome), not only
    // tabs.clientWidth — when the strip flex-grows with its ears,
    // clientWidth === scrollWidth and chevron never engages.
    const header = tabs.closest('[data-tt-header]');
    const trailing = header?.querySelector('[data-tt-header-trailing]');
    const headerW = header instanceof HTMLElement ? header.clientWidth : tabs.clientWidth;
    const trailingW = trailing instanceof HTMLElement
      ? trailing.getBoundingClientRect().width
      : 0;
    const leadingChrome: number[] = [];
    const parent = tabs.parentElement;
    if (parent) {
      for (const child of Array.from(parent.children)) {
        if (child === tabs || !(child instanceof HTMLElement)) continue;
        leadingChrome.push(child.getBoundingClientRect().width);
      }
    }
    const budget = measureEarStripBudgetPx({
      headerWidthPx: headerW,
      trailingWidthPx: trailingW,
      leadingChromeWidthsPx: leadingChrome,
      gapPx: 8,
    });
    // Tighter of painted strip box and header-derived budget.
    const boxW = budget > 0
      ? Math.min(tabs.clientWidth > 0 ? tabs.clientWidth : budget, budget)
      : tabs.clientWidth;
    if (boxW < 1) return;

    const fixedWidths = fixedViews.map(v => readWidth(v.id, v.name));
    const addW = readWidth('__add__', '+');
    // Reserve only fixed ears + add/chevron; every non-fixed extra packs into
    // the leftover (chevron keeps solely the active target).
    const availableFull = availableForExtrasPx({
      tabsClientWidth: boxW,
      fixedWidths,
      coreExtraWidth: 0,
      addWidth: addW,
      overlapPx: EAR_OVERLAP_PX,
    });
    const extraWidths = extras.map(v => (
      Math.max(readWidth(v.id, v.name), estimateExtraEarWidthPx(v.name))
    ));
    // Full strip up to the trailing buttons. The status pill is brand-aligned
    // and absolutely positioned; it leaves the header on overlap instead of
    // reserving a slot in this budget. Chevron is only when extras still
    // do not fit that full budget.
    let available = availableFull;
    if (
      extrasContributionPx(extraWidths, EAR_OVERLAP_PX) > availableFull + 0.5
      && tabs.scrollWidth > boxW + 0.5
    ) {
      available = -1;
    }

    // Chevron mode: fixed ears stay; among extras force selected, targeted,
    // and the first (undeletable) so the menu only lists deletable non-New rows.
    // Optimistic pin wins for target until App catches up (menu pick / New …).
    const targetId = pinnedTargetIdRef.current ?? catalog.activeTargetId;
    const forceIds: string[] = [];
    const forceSeen = new Set<string>();
    const forceExtra = (id: string | null | undefined) => {
      if (!id || forceSeen.has(id) || !extras.some(v => v.id === id)) return;
      forceSeen.add(id);
      forceIds.push(id);
    };
    forceExtra(extras[0]?.id);
    forceExtra(targetId);
    forceExtra(catalog.activeViewId);

    const natural = packEarStripExtras({
      availableForExtrasPx: available,
      extras: extras.map((v, i) => ({
        id: v.id,
        widthPx: extraWidths[i] ?? estimateExtraEarWidthPx(v.name),
      })),
      forceIds,
      overlapPx: EAR_OVERLAP_PX,
    });
    // Width-driven chevron cannot be Ctrl-cleared; manual force can
    // (only with ≥2 extras — otherwise nothing meaningful hides).
    // Always force-pack when manual: a remount after menu pick can briefly
    // measure "all fit" while every extra is mounted for width cache.
    autoChevronRef.current = natural.useOverflowChevron;
    // Width recovered and sticky was only for auto-enter remount → leave chevron.
    if (!natural.useOverflowChevron && manualChevronRef.current && !stickyManualFromUser) {
      stickyManualChevron = false;
      manualChevronRef.current = false;
      setManualChevron(false);
    }
    const allowManual = manualChevronRef.current && extras.length >= 2;
    const packed = allowManual
      ? packEarStripExtras({
          availableForExtrasPx: available,
          extras: extras.map((v, i) => ({
            id: v.id,
            widthPx: extraWidths[i] ?? estimateExtraEarWidthPx(v.name),
          })),
          forceIds,
          forceChevron: true,
          overlapPx: EAR_OVERLAP_PX,
        })
      : natural;

    const enteringChevron = packed.useOverflowChevron && !useOverflowChevronRef.current;
    useOverflowChevronRef.current = packed.useOverflowChevron;

    const prevVisible = visibleExtraIdsRef.current;
    // Must leave the initial null ("show all to measure") even when the pack
    // result is [] — otherwise chevron mode flips on while every ear stays mounted.
    if (prevVisible === null || !sameIds(packed.visibleIds, prevVisible)) {
      // Snapshot target left before siblings unmount so it can slide into place.
      if (prevVisible !== null) {
        const stayId = (
          [pinnedTargetIdRef.current, catalog.activeTargetId].find(id => (
            !!id && prevVisible.includes(id) && packed.visibleIds.includes(id)
          ))
          ?? packed.visibleIds.find(id => prevVisible.includes(id))
          ?? null
        );
        if (stayId) {
          const el = earElsRef.current.get(stayId);
          if (el) {
            flipFromLeftRef.current = el.getBoundingClientRect().left;
            flipEarIdRef.current = stayId;
          }
        }
      }
      visibleExtraIdsRef.current = packed.visibleIds;
      setVisibleExtraIds(packed.visibleIds);
    }
    if (!sameIds(packed.overflowIds, overflowExtraIdsRef.current)) {
      setOverflowExtraIds(packed.overflowIds);
    }
    setUseOverflowChevron(prev => (prev === packed.useOverflowChevron ? prev : packed.useOverflowChevron));

    // Auto width overflow: same ritual as Ctrl-chevron (select target, park first).
    if (enteringChevron) {
      const stripTargetId = pinnedTargetIdRef.current ?? catalog.activeTargetId;
      // Sticky without fromUser so remount after select keeps chevron; clears
      // again when natural width recovers (see above).
      if (!manualChevronRef.current) setManualChevronMode(true, false);
      queueMicrotask(() => enterChevronWithTarget(stripTargetId));
    }
  }, [
    fixedViews, extras,
    catalog.activeTargetId, catalog.activeViewId, pinnedTargetId, renamingId,
    manualChevron, readWidth, setManualChevronMode, enterChevronWithTarget,
  ]);
  packStripRef.current = packStrip;

  // Drop manual chevron when extras fall below two (delete / seed).
  useEffect(() => {
    if (extras.length >= 2 || !manualChevron) return;
    setManualChevronMode(false);
  }, [extras.length, manualChevron, setManualChevronMode]);

  const schedulePack = useCallback(() => {
    if (packRafRef.current) return;
    packRafRef.current = requestAnimationFrame(() => {
      packRafRef.current = 0;
      // Live during pane drag so overflow tracks the moving center width.
      packStrip();
    });
  }, [packStrip]);

  // Stable id list while still in "measure all" mode (avoid new [] each render).
  const allExtraIds = useMemo(() => extras.map(v => v.id), [extras]);
  // Before the first pack, keep every extra in the strip so widths can be measured.
  const effectiveVisibleIds = visibleExtraIds ?? allExtraIds;
  const visibleExtraSet = useMemo(() => new Set(effectiveVisibleIds), [effectiveVisibleIds]);

  // Sync pack after layout — rAF was getting cancelled by observer-effect cleanups
  // and left visibleExtraIds stuck at null (always show-all, never chevron).
  useLayoutEffect(() => {
    packStrip();
  }, [packStrip, catalog.views, catalog.activeTargetId, effectiveVisibleIds]);

  // FLIP the target ear into its post-pack slot (+ ↔ chevron).
  useLayoutEffect(() => {
    const fromLeft = flipFromLeftRef.current;
    const id = flipEarIdRef.current;
    flipFromLeftRef.current = null;
    flipEarIdRef.current = null;
    if (fromLeft == null || !id) return;
    if (typeof window !== 'undefined'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const el = earElsRef.current.get(id);
    if (!el) return;
    const dx = fromLeft - el.getBoundingClientRect().left;
    if (Math.abs(dx) < 1) return;

    el.dataset.ttEarFlipping = '';
    el.style.transition = 'none';
    el.style.transform = `translateX(${dx}px)`;
    void el.offsetWidth;
    const clear = () => {
      el.style.transition = '';
      el.style.transform = '';
      delete el.dataset.ttEarFlipping;
      el.removeEventListener('transitionend', onEnd);
    };
    const onEnd = (e: TransitionEvent) => {
      if (e.target !== el || e.propertyName !== 'transform') return;
      clear();
    };
    el.addEventListener('transitionend', onEnd);
    requestAnimationFrame(() => {
      el.style.transition = `transform ${TARGET_EAR_FLIP_MS}ms ease`;
      el.style.transform = 'translateX(0)';
    });
    // Don't reset transform in effect cleanup — Strict Mode would cancel the FLIP.
    const fallback = window.setTimeout(clear, TARGET_EAR_FLIP_MS + 80);
    return () => {
      window.clearTimeout(fallback);
      el.removeEventListener('transitionend', onEnd);
    };
  }, [visibleExtraIds]);

  // Focus rename once the ear is actually mounted in the strip (chevron New …).
  useLayoutEffect(() => {
    if (!renamingId || !visibleExtraSet.has(renamingId)) return;
    const input = renameInputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, [renamingId, visibleExtraSet]);

  useEffect(() => {
    const tabs = tabsRef.current;
    if (!tabs) return;
    const ro = new ResizeObserver(() => schedulePack());
    ro.observe(tabs);
    const header = tabs.closest('[data-tt-header]');
    if (header instanceof HTMLElement) ro.observe(header);
    const trailing = header?.querySelector('[data-tt-header-trailing]');
    if (trailing instanceof HTMLElement) ro.observe(trailing);
    for (const el of earElsRef.current.values()) ro.observe(el);
    const unsubDrag = onPaneDragEnd(() => schedulePack());
    window.addEventListener('resize', schedulePack);
    return () => {
      ro.disconnect();
      unsubDrag();
      window.removeEventListener('resize', schedulePack);
    };
  }, [schedulePack, visibleExtraIds, fixedViews, extras]);

  useEffect(() => () => {
    if (packRafRef.current) cancelAnimationFrame(packRafRef.current);
  }, []);

  const placeMenu = useCallback(() => {
    const anchor = addBtnRef.current?.getBoundingClientRect();
    if (!anchor) return null;
    const width = ADD_VIEW_MENU_W;
    const rows = (useOverflowChevron ? overflowExtraIds.length + 1 : 0) + ADD_VIEW_OPTIONS.length;
    const est = rows * 34 + 16;
    const height = menuRef.current?.offsetHeight || est;
    const fitted = fitBoxInWindow({ top: anchor.bottom + 4, left: anchor.left, width, height });
    return { top: fitted.top, left: fitted.left, width: Math.min(width, fitted.maxWidth) };
  }, [useOverflowChevron, overflowExtraIds.length]);

  const openChooser = useCallback(() => {
    setMenuBox(placeMenu());
    setChooserOpen(true);
  }, [placeMenu]);
  const closeChooser = useCallback(() => {
    setChooserOpen(false);
    setMenuBox(null);
  }, []);

  useLayoutEffect(() => {
    if (!chooserOpen) return;
    setMenuBox(placeMenu());
  }, [chooserOpen, placeMenu]);

  useEffect(() => {
    if (!chooserOpen) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (addBtnRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      closeChooser();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeChooser();
    };
    const onReposition = () => setMenuBox(placeMenu());
    document.addEventListener('mousedown', onDoc);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onReposition);
    window.addEventListener('scroll', onReposition, true);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
    };
  }, [chooserOpen, closeChooser, placeMenu]);

  const endEarDrag = useCallback(() => {
    draggingIdRef.current = null;
    setDraggingId(null);
    setDropTarget(null);
  }, []);

  const renderExtra = (view: MonitorView, indexInStrip: number) => {
    const isActive = view.id === catalog.activeViewId;
    const isTarget = view.id === effectiveTargetId;
    const renaming = renamingId === view.id;
    const movable = onReorder != null && canReorderExtraView(catalog, view.id);
    const zIndex = { ['--tt-tab-z' as string]: total - indexInStrip };
    const dragClass = [
      'tt-panel-tab',
      'tt-panel-tab-extra',
      movable ? 'tt-panel-tab-movable' : '',
      draggingId === view.id ? 'drag-source' : '',
      dropTarget?.id === view.id ? `drop-${dropTarget.side}` : '',
    ].filter(Boolean).join(' ');
    return (
      <div
        key={view.id}
        ref={el => cacheEarWidth(view.id, el)}
        role="tab"
        tabIndex={isActive ? 0 : -1}
        aria-selected={isActive}
        aria-label={view.name}
        title={movable
          ? `${view.name} — drag to reorder`
          : view.name}
        className={dragClass}
        data-tt-ear={view.protected ? 'core' : 'extra'}
        data-tt-ear-target={isTarget ? '' : undefined}
        style={zIndex}
        draggable={movable && !renaming}
        onMouseDownCapture={e => { dragOriginRef.current = e.target; }}
        onDragStart={e => {
          if (!movable || renaming) { e.preventDefault(); return; }
          const origin = dragOriginRef.current;
          if (origin instanceof Element
            && origin.closest('input, textarea, .tt-panel-tab-target')) {
            e.preventDefault();
            return;
          }
          didDragRef.current = true;
          draggingIdRef.current = view.id;
          setDraggingId(view.id);
          setDropTarget(null);
          e.dataTransfer.setData('text/plain', view.id);
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragOver={e => {
          const dragged = draggingIdRef.current;
          if (!onReorder || !dragged || dragged === view.id || !movable) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          const rect = e.currentTarget.getBoundingClientRect();
          const x = Number.isFinite(e.clientX) ? e.clientX : rect.left;
          const side: ReorderSide = x - rect.left < rect.width / 2 ? 'before' : 'after';
          if (dropTarget?.id !== view.id || dropTarget.side !== side) {
            setDropTarget({ id: view.id, side });
          }
        }}
        onDrop={e => {
          e.preventDefault();
          const dragged = draggingIdRef.current;
          if (!onReorder || !dragged || dragged === view.id || !movable) {
            endEarDrag();
            return;
          }
          const rect = e.currentTarget.getBoundingClientRect();
          const x = Number.isFinite(e.clientX) ? e.clientX : rect.left;
          const fromPointer: ReorderSide = x - rect.left < rect.width / 2 ? 'before' : 'after';
          const side = (dropTarget?.id === view.id ? dropTarget.side : fromPointer);
          onReorder(dragged, view.id, side);
          endEarDrag();
        }}
        onDragEnd={endEarDrag}
        onClick={() => {
          if (didDragRef.current) {
            didDragRef.current = false;
            return;
          }
          selectEar(view.id);
        }}
        onKeyDown={e => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectEar(view.id); }
        }}
      >
        <button
          type="button"
          className={`tt-panel-tab-target${isTarget ? ' active' : ''}`}
          aria-pressed={isTarget}
          aria-label={`Set ${view.name} as target`}
          title={isTarget
            ? `${view.name} is the target. Click selects this ear.`
            : `Make ${view.name} the target of the toggle buttons. Alt-click selects this ear.`}
          onClick={e => {
            e.stopPropagation();
            // Already the target (or Alt): select the ear. Otherwise retarget only.
            if (e.altKey || isTarget) selectEar(view.id);
            else onSetTarget(view.id);
          }}
        >
          <Crosshair size={12} strokeWidth={2.25} aria-hidden />
        </button>
        {renaming ? (
          <input
            ref={renameInputRef}
            className="tt-panel-tab-input"
            aria-label={`Rename ${view.name}`}
            value={draft}
            autoFocus
            size={Math.max(draft.length, 1)}
            style={{ width: `${Math.max(draft.length + 1, 4)}ch` }}
            onFocus={e => {
              selectEar(view.id);
              e.currentTarget.select();
            }}
            onChange={e => setDraft(e.target.value)}
            onClick={e => { e.stopPropagation(); selectEar(view.id); }}
            onBlur={() => {
              if (suppressRenameBlurRef.current) return;
              commitRename();
            }}
            onKeyDown={e => {
              e.stopPropagation();
              if (e.key === 'Enter') commitRename();
              else if (e.key === 'Escape') {
                renamingIdRef.current = null;
                setRenamingId(null);
              }
            }}
          />
        ) : (
          <span
            className="tt-panel-tab-name"
            onClick={e => {
              e.stopPropagation();
              // Inactive extra: activate only. Rename starts on a second click
              // once already active (double-click on inactive can come later).
              if (!isActive) {
                selectEar(view.id);
                return;
              }
              setDraft(view.name);
              setRenamingId(view.id);
            }}
          >
            {view.name}
          </span>
        )}
      </div>
    );
  };

  const stripViews = useMemo(() => {
    const visible = extras.filter(v => visibleExtraSet.has(v.id));
    return [
      ...fixedViews.map(v => ({ kind: 'fixed' as const, view: v })),
      ...visible.map(v => ({
        kind: (v.protected ? 'core' : 'extra') as 'core' | 'extra',
        view: v,
      })),
    ];
  }, [fixedViews, extras, visibleExtraSet]);

  return (
    <div
      ref={tabsRef}
      role="tablist"
      aria-label="Telegram view"
      className="tt-panel-tabs"
      data-tt-panel-tabs=""
      data-tt-ear-overflow={useOverflowChevron ? 'true' : undefined}
      style={{ flex: '1 1 0%', minWidth: 0, maxWidth: '100%' }}
    >
      {stripViews.map((slot, index) => {
        if (slot.kind === 'fixed') {
          const view = slot.view;
          const isActive = view.id === catalog.activeViewId;
          const Icon = fixedEarIcon(view);
          return (
            <button
              key={view.id}
              ref={el => cacheEarWidth(view.id, el)}
              type="button"
              role="tab"
              tabIndex={isActive ? 0 : -1}
              aria-selected={isActive}
              aria-label={view.name}
              title={view.name}
              className="tt-panel-tab"
              data-tt-ear="fixed"
              style={{ ['--tt-tab-z' as string]: total - index }}
              onClick={() => selectEar(view.id)}
            >
              <Icon size={16} strokeWidth={2.25} aria-hidden />
            </button>
          );
        }
        return renderExtra(slot.view, index);
      })}
      <span className="tt-panel-add-wrap" data-tt-ear="add" style={{ ['--tt-tab-z' as string]: 0 }}>
        <button
          ref={el => {
            addBtnRef.current = el;
            cacheEarWidth('__add__', el);
          }}
          type="button"
          className="tt-panel-tab tt-panel-tab-add"
          aria-label={useOverflowChevron ? 'More views' : 'Add view'}
          aria-expanded={chooserOpen}
          aria-haspopup="menu"
          data-tt-add-mode={useOverflowChevron ? 'chevron' : 'plus'}
          data-tt-add-open={chooserOpen ? '' : undefined}
          title={useOverflowChevron
            ? (autoChevronRef.current
              ? 'Hidden views and add a telegram list or visualization'
              : 'Hidden views and add — Ctrl-click returns to + when width allows')
            : (extras.length >= 2
              ? 'Add a telegram list or visualization — Ctrl-click switches to chevron mode'
              : 'Add a telegram list or visualization')}
          onClick={e => {
            if (e.ctrlKey || e.metaKey) {
              e.preventDefault();
              closeChooser();
              if (!useOverflowChevron) {
                // Manual chevron only when ≥2 extras can park in the menu.
                // Set the ref before pack — layout effect may not re-fire when
                // only manualChevron flips (schedulePack identity is stable).
                if (extras.length >= 2) {
                  // Sticky first: selecting the target remounts TelegramTable
                  // (and these ears via headerLeading) — in-component state
                  // alone would reset to + before pack can stick.
                  setManualChevronMode(true, true);
                  enterChevronWithTarget(
                    pinnedTargetIdRef.current ?? catalog.activeTargetId,
                  );
                  packStrip();
                }
              } else if (!autoChevronRef.current) {
                // Only clear manual chevron; width-forced chevron stays.
                setManualChevronMode(false);
                packStrip();
              }
              return;
            }
            if (chooserOpen) closeChooser();
            else openChooser();
          }}
        >
          <span className="tt-panel-add-icon" aria-hidden>
            <Plus size={13} strokeWidth={2.25} className="tt-panel-add-icon-plus" />
            <ChevronDown size={13} strokeWidth={2.25} className="tt-panel-add-icon-chevron" />
          </span>
        </button>
      </span>
      {chooserOpen && menuBox && createPortal(
        <div
          ref={menuRef}
          role="menu"
          aria-label={useOverflowChevron ? 'Views and add' : 'Add view type'}
          data-portaled-menu=""
          className="tt-panel-add-menu"
          style={{
            top: menuBox.top,
            left: menuBox.left,
            width: menuBox.width,
            zIndex: PORTAL_MENU_Z,
          }}
        >
          <KeepInWindow boxRef={menuRef} />
          {useOverflowChevron && overflowExtraIds.map(id => {
            const view = catalog.views.find(v => v.id === id);
            if (!view) return null;
            const isTarget = view.id === effectiveTargetId;
            const canDelete = onDelete != null && canDeleteView(catalog, id).ok;
            return (
              <div key={id} role="none" className="tt-panel-add-row">
                <button
                  type="button"
                  role="menuitem"
                  className="tt-panel-add-option"
                  onClick={() => {
                    closeChooser();
                    // Sticky BEFORE select: TelegramTable remounts ears via
                    // headerLeading; without sticky, auto-chevron falls back to +.
                    setManualChevronMode(true, true);
                    // Menu pick (not "New …"): select, target, and park first
                    // after Visualization (catalog order + strip pin).
                    pinnedTargetIdRef.current = id;
                    setPinnedTargetId(id);
                    onSetTarget(id);
                    enterChevronWithTarget(id);
                    packStrip();
                  }}
                >
                  <Crosshair
                    size={14}
                    strokeWidth={2.25}
                    aria-hidden
                    style={{ opacity: isTarget ? 1 : 0.45 }}
                  />
                  <span>{view.name}</span>
                </button>
                {canDelete && (
                  <button
                    type="button"
                    className="tt-panel-add-delete"
                    aria-label={`Delete ${view.name}`}
                    title={`Alt deletes ${view.name}`}
                    onClick={e => {
                      e.stopPropagation();
                      const gesture = lossGesture(e, 'delete-only');
                      if (gesture === 'flash') { flashLoss(e.currentTarget); return; }
                      if (gesture !== 'delete') return;
                      // Keep chevron mode + menu open (width may fit again after delete).
                      setManualChevronMode(true, true);
                      onDelete(id);
                    }}
                  >
                    <Trash2 size={14} strokeWidth={2.25} aria-hidden />
                  </button>
                )}
              </div>
            );
          })}
          {useOverflowChevron && overflowExtraIds.length > 0 && (
            <div role="separator" className="tt-panel-add-sep" />
          )}
          {ADD_VIEW_OPTIONS.map(({ type, label, Icon }) => (
            <button
              key={type}
              type="button"
              role="menuitem"
              className="tt-panel-add-option"
              onClick={() => { closeChooser(); onAdd(type); }}
            >
              <Icon size={14} strokeWidth={2.25} aria-hidden />
              <span>{label}</span>
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}
