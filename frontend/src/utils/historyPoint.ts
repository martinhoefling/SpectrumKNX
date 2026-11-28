import { getPref, setPref } from './prefs';

/**
 * "Time point ± offset" history loads (#566): one instant plus a window before
 * and after it, the usual way to look at a fault whose time is known.
 */
export type OffsetUnit = 'seconds' | 'minutes' | 'hours';

export interface PointOffsets {
  beforeValue: number;
  beforeUnit: OffsetUnit;
  afterValue: number;
  afterUnit: OffsetUnit;
}

const UNIT_MS: Record<OffsetUnit, number> = { seconds: 1000, minutes: 60_000, hours: 3_600_000 };
const UNITS = Object.keys(UNIT_MS) as OffsetUnit[];

/** The example from #566: an hour before, half an hour after. */
export const DEFAULT_POINT_OFFSETS: PointOffsets = { beforeValue: 1, beforeUnit: 'hours', afterValue: 30, afterUnit: 'minutes' };

const PREF = 'historyPointOffsets';

/** The offsets are usually constant, so they are remembered across windows. */
export function loadPointOffsets(): PointOffsets {
  try {
    const p = JSON.parse(getPref(PREF) ?? 'null') as Partial<PointOffsets> | null;
    if (!p) return DEFAULT_POINT_OFFSETS;
    const value = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);
    const unit = (u: unknown, d: OffsetUnit) => (UNITS.includes(u as OffsetUnit) ? (u as OffsetUnit) : d);
    return {
      beforeValue: value(p.beforeValue, DEFAULT_POINT_OFFSETS.beforeValue),
      beforeUnit: unit(p.beforeUnit, DEFAULT_POINT_OFFSETS.beforeUnit),
      afterValue: value(p.afterValue, DEFAULT_POINT_OFFSETS.afterValue),
      afterUnit: unit(p.afterUnit, DEFAULT_POINT_OFFSETS.afterUnit),
    };
  } catch {
    return DEFAULT_POINT_OFFSETS;
  }
}

export function savePointOffsets(o: PointOffsets): void {
  setPref(PREF, JSON.stringify(o));
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Local datetime-local string with seconds ("YYYY-MM-DDTHH:MM:SS"), the loader's time format. */
export function toLocalInput(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * The absolute range around a local time point, plus the point in epoch ms.
 * Null when the point is not a valid time.
 */
export function pointRange(pointTime: string, o: PointOffsets): { startTime: string; endTime: string; pointMs: number } | null {
  const pointMs = new Date(pointTime).getTime();
  if (!pointTime || Number.isNaN(pointMs)) return null;
  return {
    startTime: toLocalInput(pointMs - o.beforeValue * UNIT_MS[o.beforeUnit]),
    endTime: toLocalInput(pointMs + o.afterValue * UNIT_MS[o.afterUnit]),
    pointMs,
  };
}
