// Monitor view catalog owned by App (C2): init, patch helpers, and the
// shown-list / shown-visu context derived from activeViewId.
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FIXED_LIST_ID,
  FIXED_VISU_ID,
  findView,
  type ListViewState,
  type MonitorCatalog,
  type VisuViewState,
} from '../utils/monitorViews';
import {
  initMonitorCatalog,
  patchListView,
  patchVisuView,
  targetAddressLists,
  type InitMonitorCatalogInput,
} from '../utils/monitorCatalogState';
import {
  LIST_ACCESSORS,
  VISU_ACCESSORS,
  useListSetter,
  useVisuSetter,
} from '../utils/monitorViewAccessors';
import type { QuickFilterColumnEnabled, QuickPatterns } from '../utils/quickFilter';

export function useMonitorCatalog(input: InitMonitorCatalogInput) {
  const [catalog, setCatalog] = useState<MonitorCatalog>(() => initMonitorCatalog(input));
  const catalogRef = useRef(catalog);
  useEffect(() => { catalogRef.current = catalog; });

  const activeView = findView(catalog, catalog.activeViewId) ?? findView(catalog, FIXED_LIST_ID)!;
  const isVisualizerOpen = activeView.type === 'visualizer';
  const listCtxId = activeView.type === 'list' ? activeView.id : FIXED_LIST_ID;
  const listCtx = findView(catalog, listCtxId)!.list!;
  const visuCtxId = isVisualizerOpen ? activeView.id : FIXED_VISU_ID;
  const visuCtx = findView(catalog, visuCtxId)!.visu!;
  const fixedVisu = findView(catalog, FIXED_VISU_ID)!.visu!;
  const fixedList = findView(catalog, FIXED_LIST_ID)!.list!;
  const targetView = findView(catalog, catalog.activeTargetId);
  const targetName = targetView?.name ?? 'Target';
  const targetLists = targetAddressLists(catalog);

  const patchList = useCallback(
    (id: string, fn: (l: ListViewState) => ListViewState) => setCatalog(c => patchListView(c, id, fn)),
    [],
  );
  const patchVisu = useCallback(
    (id: string, fn: (v: VisuViewState) => VisuViewState) => setCatalog(c => patchVisuView(c, id, fn)),
    [],
  );

  const quickFilterOpen = listCtx.quickFilter.open;
  const quickFilterEnabled = listCtx.quickFilter.enabled;
  const quickPatterns = listCtx.quickFilter.patterns as QuickPatterns;
  const quickColumnEnabled = listCtx.quickFilter.columnEnabled as QuickFilterColumnEnabled;
  const listFollow = listCtx.listFollow;
  const setQuickFilterOpen = useListSetter(patchList, listCtxId, LIST_ACCESSORS.quickOpen);
  const setQuickFilterEnabled = useListSetter(patchList, listCtxId, LIST_ACCESSORS.quickEnabled);
  const setQuickPatterns = useListSetter(patchList, listCtxId, LIST_ACCESSORS.quickPatterns);
  const setQuickColumnEnabled = useListSetter(patchList, listCtxId, LIST_ACCESSORS.quickColumnEnabled);
  const setListFollow = useListSetter(patchList, listCtxId, LIST_ACCESSORS.follow);
  const setFocusFilterGas = useListSetter(patchList, listCtxId, LIST_ACCESSORS.focusFilterGas);
  const setFocusFilterDevices = useListSetter(patchList, listCtxId, LIST_ACCESSORS.focusFilterDevices);
  const setSourceFocusOn = useListSetter(patchList, listCtxId, LIST_ACCESSORS.sourceFocusOn);
  const setTargetFocusOn = useListSetter(patchList, listCtxId, LIST_ACCESSORS.targetFocusOn);
  const setFixedFocusFilterGas = useListSetter(patchList, FIXED_LIST_ID, LIST_ACCESSORS.focusFilterGas);
  const setFixedFocusFilterDevices = useListSetter(patchList, FIXED_LIST_ID, LIST_ACCESSORS.focusFilterDevices);
  const setFixedSourceFocusOn = useListSetter(patchList, FIXED_LIST_ID, LIST_ACCESSORS.sourceFocusOn);
  const setFixedTargetFocusOn = useListSetter(patchList, FIXED_LIST_ID, LIST_ACCESSORS.targetFocusOn);
  const setZoomRange = useVisuSetter(patchVisu, visuCtxId, VISU_ACCESSORS.zoom);
  const setSelectedVisualizationTargets = useVisuSetter(patchVisu, FIXED_VISU_ID, VISU_ACCESSORS.plot);
  const setVisualizedDevices = useVisuSetter(patchVisu, FIXED_VISU_ID, VISU_ACCESSORS.visualizedDevices);

  return {
    catalog,
    setCatalog,
    catalogRef,
    activeView,
    isVisualizerOpen,
    listCtxId,
    listCtx,
    visuCtxId,
    visuCtx,
    fixedVisu,
    fixedList,
    targetView,
    targetName,
    targetLists,
    patchList,
    patchVisu,
    quickFilterOpen,
    quickFilterEnabled,
    quickPatterns,
    quickColumnEnabled,
    listFollow,
    setQuickFilterOpen,
    setQuickFilterEnabled,
    setQuickPatterns,
    setQuickColumnEnabled,
    setListFollow,
    setFocusFilterGas,
    setFocusFilterDevices,
    setSourceFocusOn,
    setTargetFocusOn,
    setFixedFocusFilterGas,
    setFixedFocusFilterDevices,
    setFixedSourceFocusOn,
    setFixedTargetFocusOn,
    zoomRange: visuCtx.zoomRange,
    setZoomRange,
    selectedVisualizationTargets: fixedVisu.plot,
    setSelectedVisualizationTargets,
    visualizedDevices: fixedVisu.visualizedDevices,
    setVisualizedDevices,
  };
}
