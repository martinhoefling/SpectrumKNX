// Per-view field accessors for the monitor catalog (C2). App reads the shown
// list / visu through these and writes back with useListSetter / useVisuSetter.
import { useCallback, type Dispatch, type SetStateAction } from 'react';
import type { SortConfig } from '../components/TelegramTable';
import type { QuickFilterColumnEnabled, QuickPatterns } from './quickFilter';
import { readSortConfigPref } from './sortConfig';
import type { ListViewState, QuickFilterViewState, VisuViewState } from './monitorViews';

export interface ViewAccessor<S, T> {
  get: (s: S) => T;
  set: (s: S, v: T) => S;
}

const listField = <T,>(
  get: (l: ListViewState) => T,
  set: (l: ListViewState, v: T) => ListViewState,
): ViewAccessor<ListViewState, T> => ({ get, set });

const quickField = <K extends keyof QuickFilterViewState>(key: K): ViewAccessor<ListViewState, QuickFilterViewState[K]> => ({
  get: l => l.quickFilter[key],
  set: (l, v) => (Object.is(l.quickFilter[key], v) ? l : { ...l, quickFilter: { ...l.quickFilter, [key]: v } }),
});

const boolListField = (prop: 'listFollow' | 'sourceFocusOn' | 'targetFocusOn'): ViewAccessor<ListViewState, boolean> => listField(
  l => l[prop],
  (l, v) => (l[prop] === v ? l : { ...l, [prop]: v }),
);

const arrayListField = (prop: 'focusFilterGas' | 'focusFilterDevices'): ViewAccessor<ListViewState, string[]> => listField(
  l => l[prop],
  (l, v) => (l[prop] === v ? l : { ...l, [prop]: v }),
);

export const LIST_ACCESSORS = {
  quickOpen: quickField('open'),
  quickEnabled: quickField('enabled'),
  quickPatterns: quickField('patterns') as unknown as ViewAccessor<ListViewState, QuickPatterns>,
  quickColumnEnabled: quickField('columnEnabled') as unknown as ViewAccessor<ListViewState, QuickFilterColumnEnabled>,
  follow: boolListField('listFollow'),
  focusFilterGas: arrayListField('focusFilterGas'),
  focusFilterDevices: arrayListField('focusFilterDevices'),
  sourceFocusOn: boolListField('sourceFocusOn'),
  targetFocusOn: boolListField('targetFocusOn'),
  sort: {
    get: (l: ListViewState) => l.sort ?? readSortConfigPref(),
    set: (l: ListViewState, sort: SortConfig) => (l.sort === sort ? l : { ...l, sort }),
  } satisfies ViewAccessor<ListViewState, SortConfig>,
};

const visuField = <K extends keyof VisuViewState>(key: K): ViewAccessor<VisuViewState, VisuViewState[K]> => ({
  get: v => v[key],
  set: (v, x) => (Object.is(v[key], x) ? v : { ...v, [key]: x }),
});

export const VISU_ACCESSORS = {
  plot: visuField('plot'),
  visualizedDevices: visuField('visualizedDevices'),
  zoom: visuField('zoomRange'),
};

export function useViewSetter<S, T>(
  patch: (id: string, fn: (s: S) => S) => void,
  id: string,
  acc: ViewAccessor<S, T>,
): Dispatch<SetStateAction<T>> {
  return useCallback((value: SetStateAction<T>) => {
    patch(id, s => {
      const prev = acc.get(s);
      const next = typeof value === 'function' ? (value as (p: T) => T)(prev) : value;
      return Object.is(prev, next) ? s : acc.set(s, next);
    });
  }, [patch, id, acc]);
}

export const useListSetter = <T,>(
  patch: (id: string, fn: (l: ListViewState) => ListViewState) => void,
  id: string,
  acc: ViewAccessor<ListViewState, T>,
) => useViewSetter(patch, id, acc);

export const useVisuSetter = <T,>(
  patch: (id: string, fn: (v: VisuViewState) => VisuViewState) => void,
  id: string,
  acc: ViewAccessor<VisuViewState, T>,
) => useViewSetter(patch, id, acc);
