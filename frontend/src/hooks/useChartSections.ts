import { useMemo } from 'react';
import type { ChartBucket } from './useChartData';
import {
  flattenSectionSeries,
  groupSeriesIntoSections,
  sectionBoundaryIndices,
  type ChartGroupBy,
  type ChartGroupIndex,
  type ChartSection,
} from '../utils/chartGrouping';

const EMPTY_INDEX: ChartGroupIndex = {
  gaToSource: new Map(),
  sourceName: new Map(),
  lineParent: new Map(),
  locationParent: new Map(),
  tradeParent: new Map(),
  hierarchyParent: new Map(),
  functionParent: new Map(),
};

/** Reorder a chart bucket's series into labeled sections for the active groupBy. */
export function useChartSections(
  bucket: ChartBucket,
  groupBy: ChartGroupBy = 'none',
  groupIndex?: ChartGroupIndex | null,
): {
  sections: ChartSection[];
  series: ChartBucket['series'];
  boundaries: number[];
  grouped: boolean;
} {
  const index = groupIndex ?? EMPTY_INDEX;
  const sections = useMemo(
    () => groupSeriesIntoSections(bucket.series, groupBy, index),
    [bucket.series, groupBy, index],
  );
  const series = useMemo(() => flattenSectionSeries(sections), [sections]);
  const boundaries = useMemo(() => sectionBoundaryIndices(sections), [sections]);
  return {
    sections,
    series,
    boundaries,
    grouped: groupBy !== 'none' && sections.length > 1,
  };
}
