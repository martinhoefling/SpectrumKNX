import type { Telegram } from '../hooks/useWebSocket';
import { dptDescriptionLabel } from './dpt';
import {
  buildValueDisplayModes,
  type ValueDisplayMode,
} from './dptValues';
import { effectiveTelegramDpt, type ProjectGaDpt } from './effectiveTelegramDpt';
import { clampExclusiveAssignment, initialExclusiveAssignment } from './exclusiveFacets';
import type { RowDelta } from './telegramRowDeltas';
import { enrichTelegramValueDisplay } from './telegramValueDisplay';
import {
  DATE_TIME_FACETS_PAIR,
  formatDateTimeFacet,
  type DateTimeFacet,
} from './timeFormat';

export type RepeatBlankColumn = 'time' | 'delta' | 'source' | 'target' | 'type' | 'dpt' | 'value';

type LineOrderCol = 'type' | 'source' | 'target' | 'dpt' | 'delta';

/** What the telegram list currently shows on the first line of each column. */
export interface ColumnFirstLineContext {
  lineOrders: Partial<Record<LineOrderCol, 'natural' | 'swapped'>>;
  timeFacets: readonly DateTimeFacet[];
  valueFacets: readonly ValueDisplayMode[];
  showSourceName: boolean;
  showTargetName: boolean;
  projectByGa?: Map<string, ProjectGaDpt> | null;
}

export type ColumnLineRow = Telegram & Partial<RowDelta>;

const swapped = (ctx: ColumnFirstLineContext, id: LineOrderCol) => ctx.lineOrders[id] === 'swapped';

/**
 * Text of the first line of a column cell, as the list draws it.
 * Line order and the TIME / VALUE facet assignment decide which line is first.
 * `typeSuffix` is the Read outcome (`\u00a0-` / `\u00a0+1` / `\u00a0+x`) and is
 * part of the type line only while that line is on top.
 */
export function columnFirstLine(
  row: ColumnLineRow,
  column: RepeatBlankColumn,
  ctx: ColumnFirstLineContext,
  opts?: { typeSuffix?: string },
): string {
  switch (column) {
    case 'time': {
      const assignment = clampExclusiveAssignment(DATE_TIME_FACETS_PAIR, ctx.timeFacets);
      const facet = assignment[0] ?? 'time';
      return formatDateTimeFacet(row.timestamp, facet, true);
    }
    case 'delta':
      return (swapped(ctx, 'delta') ? row.deltaNextStr : row.deltaStr) ?? '';
    case 'source':
      if (swapped(ctx, 'source')) return ctx.showSourceName ? (row.source_name ?? '') : '';
      return row.source_address ?? '';
    case 'target':
      if (swapped(ctx, 'target')) return ctx.showTargetName ? (row.target_name ?? '') : '';
      return row.target_address ?? '';
    case 'type': {
      if (swapped(ctx, 'type')) return row.direction === 'Outgoing' ? 'Outgoing' : 'Incoming';
      const label = (row.simplified_type || row.telegram_type || '').trim();
      if (!label) return '';
      return label + (opts?.typeSuffix ?? '');
    }
    case 'dpt': {
      const eff = effectiveTelegramDpt(row, ctx.projectByGa);
      if (!eff) return '';
      if (swapped(ctx, 'dpt')) return dptDescriptionLabel(eff.name || null, eff.unit || null) ?? '';
      return eff.key;
    }
    case 'value':
      return valueFirstLine(row, ctx);
  }
}

function valueLineLabel(
  modes: ReturnType<typeof buildValueDisplayModes>,
  mode: ValueDisplayMode | undefined,
): string {
  if (mode == null || mode === 'none') return '';
  const opt = modes.find(m => m.mode === mode);
  if (!opt) return '';
  return opt.mode === 'decoded' && opt.unit ? `${opt.label} ${opt.unit}` : opt.label;
}

function valueFirstLine(row: ColumnLineRow, ctx: ColumnFirstLineContext): string {
  const eff = effectiveTelegramDpt(row, ctx.projectByGa);
  const enriched = enrichTelegramValueDisplay(
    {
      value_formatted: row.value_formatted,
      value_numeric: row.value_numeric,
      value_json: row.value_json ?? null,
      raw_hex: row.raw_hex,
      unit: row.unit,
      raw_data: row.raw_data,
    },
    eff?.key ?? null,
  );
  const modes = buildValueDisplayModes(enriched.value, enriched.dptKey, { allowDecoded: enriched.allowDecoded });
  const available: ValueDisplayMode[] = modes.length > 0
    ? [...modes.map(m => m.mode), 'none']
    : [];
  const top = initialExclusiveAssignment(available, 2, ctx.valueFacets)[0];
  return valueLineLabel(modes, top);
}

/**
 * Both displayed cell-line texts (natural order: address/key/type on top when
 * not swapped). Used for auto-fit width — swap only changes which line is first,
 * not which strings exist.
 */
export function columnCellLineTexts(
  row: ColumnLineRow,
  column: RepeatBlankColumn,
  ctx: ColumnFirstLineContext,
  opts?: { typeSuffix?: string },
): [string, string] {
  switch (column) {
    case 'time': {
      const assignment = clampExclusiveAssignment(DATE_TIME_FACETS_PAIR, ctx.timeFacets);
      return [
        formatDateTimeFacet(row.timestamp, assignment[0] ?? 'time', true),
        formatDateTimeFacet(row.timestamp, assignment[1] ?? 'date', true),
      ];
    }
    case 'delta':
      return [row.deltaStr ?? '', row.deltaNextStr ?? ''];
    case 'source':
      return [
        row.source_address ?? '',
        ctx.showSourceName ? (row.source_name ?? '') : '',
      ];
    case 'target':
      return [
        row.target_address ?? '',
        ctx.showTargetName ? (row.target_name ?? '') : '',
      ];
    case 'type': {
      const label = (row.simplified_type || row.telegram_type || '').trim();
      const typeLine = label ? label + (opts?.typeSuffix ?? '') : '';
      const dir = row.direction === 'Outgoing' ? 'Outgoing' : 'Incoming';
      return [typeLine, dir];
    }
    case 'dpt': {
      const eff = effectiveTelegramDpt(row, ctx.projectByGa);
      if (!eff) return ['', ''];
      return [
        eff.key,
        dptDescriptionLabel(eff.name || null, eff.unit || null) ?? '',
      ];
    }
    case 'value': {
      const eff = effectiveTelegramDpt(row, ctx.projectByGa);
      const enriched = enrichTelegramValueDisplay(
        {
          value_formatted: row.value_formatted,
          value_numeric: row.value_numeric,
          value_json: row.value_json ?? null,
          raw_hex: row.raw_hex,
          unit: row.unit,
          raw_data: row.raw_data,
        },
        eff?.key ?? null,
      );
      const modes = buildValueDisplayModes(enriched.value, enriched.dptKey, {
        allowDecoded: enriched.allowDecoded,
      });
      const available: ValueDisplayMode[] = modes.length > 0
        ? [...modes.map(m => m.mode), 'none']
        : [];
      const [top, bottom] = initialExclusiveAssignment(available, 2, ctx.valueFacets);
      return [valueLineLabel(modes, top), valueLineLabel(modes, bottom)];
    }
  }
}
