import { useMemo, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import {
  buildValueDisplayModes,
  nextValueDisplayMode,
  type BusValueView,
  type ValueDisplayMode,
} from '../utils/dptValues';
import { isTextDptMain, parseDptMain } from '../utils/knxSend';
import { TT } from '../utils/telegramCellStyles';

interface Props {
  value: BusValueView;
  /** Effective DPT for discrete decoding (row/project/KO). */
  dpt?: string | null;
  /** Style while showing the decoded value (default). */
  style?: CSSProperties;
  /** Style while showing raw/hex/bin (e.g. TelegramTable raw-badge copy). */
  rawStyle?: CSSProperties;
  className?: string;
  /** Extra class while showing non-decoded modes (e.g. raw-badge). */
  rawClassName?: string;
  /** Wrap the value text (default: strong). */
  as?: 'strong' | 'span';
  /** Start in hex mode when hex is available (TelegramTable DATA under VALUE). */
  defaultShowHex?: boolean;
  /**
   * When false, the toggle stays mouse-only (no Tab / focus ring). Use in the
   * telegram-table scroll body where field focus is not allowed.
   */
  allowFocus?: boolean;
  /** Persistent Incoming/Outgoing color without animation (last-value resting state). */
  dir?: 'Incoming' | 'Outgoing' | null;
  /** Incoming/Outgoing color + one-shot pulse. Clear after the animation ends. */
  pulse?: 'Incoming' | 'Outgoing' | null;
  /** New key restarts the pulse animation without resetting format state. */
  pulseKey?: string | number | null;
  /**
   * Controlled display mode (exclusive facet pairs). When set with `onCycle`,
   * clicks call `onCycle` instead of the internal decoded→decimal→hex→bin walk.
   */
  mode?: ValueDisplayMode;
  /** Parent-driven cycle (exclusive facet pair). */
  onCycle?: () => void;
  /** Hover title override (e.g. next exclusive facet). */
  cycleTitle?: string;
  /**
   * When `mode` is `none`, reserve the width of this mode (invisible) so the
   * empty hit target matches what a click would reveal.
   */
  cyclePreviewMode?: ValueDisplayMode;
  /**
   * When false, omit the decoded facet (no DPT / payload does not fit).
   * Hex stays available; bin only for ≤4-bit DPTs.
   */
  allowDecoded?: boolean;
}

const MODE_TITLE: Record<ValueDisplayMode, string> = {
  decoded: 'Show decoded value',
  decimal: 'Show decimal',
  hex: 'Show hex',
  bin: 'Show binary',
  none: 'Hide',
};

/**
 * `0x` / `0b`, then one span per byte (2 hex digits or 8 bits).
 * The prefix takes the stripe so the wash alternates from the first glyph:
 * prefix, second byte, fourth byte, …
 */
function RadixBytes({ label }: { label: string }) {
  const match = /^(0x)([0-9a-fA-F]*)$/i.exec(label.trim())
    ?? /^(0b)([01]*)$/i.exec(label.trim());
  if (!match) return <>{label}</>;
  const digits = match[2];
  const size = match[1].toLowerCase() === '0x' ? 2 : 8;
  const groups: string[] = [];
  for (let i = 0; i < digits.length; i += size) groups.push(digits.slice(i, i + size));
  return (
    <>
      <span className="tt-radix-prefix">{match[1]}</span>
      {groups.map((group, i) => (
        <span key={i} className={i % 2 === 0 ? 'tt-hex-byte' : 'tt-hex-byte tt-hex-byte-alt'}>{group}</span>
      ))}
    </>
  );
}

/**
 * Reusable bus-value display: click cycles decoded → decimal (if different) →
 * hex → binary (≤4-bit DPT). All modes stay stacked so layout does not shift.
 */
export function BusValueText({
  value, dpt, style, rawStyle, className, rawClassName, as = 'strong',
  defaultShowHex = false,
  allowFocus = true,
  dir = null,
  pulse = null,
  pulseKey = null,
  mode: modeProp,
  onCycle,
  cycleTitle,
  cyclePreviewMode,
  allowDecoded = true,
}: Props) {
  const modes = useMemo(
    () => buildValueDisplayModes(value, dpt, { allowDecoded }),
    [value, dpt, allowDecoded],
  );
  /** `mode` alone locks the facet for read-only display; with `onCycle` it is interactive. */
  const modeLocked = modeProp != null;
  const [uncontrolledMode, setUncontrolledMode] = useState<ValueDisplayMode>(() => (
    defaultShowHex ? 'hex' : 'decoded'
  ));
  const mode = modeLocked ? modeProp! : uncontrolledMode;

  const Tag = as;
  const pulseProps = {
    ...(dir ? { 'data-bus-dir': dir } : {}),
    ...(pulse ? { 'data-bus-pulse': pulse } : {}),
  };
  const decodedClass = className ?? TT.value;
  const rawClass = rawClassName ?? TT.rawBadge;

  // Blank facet: invisible preview of the next click so width/hover match.
  if (modeLocked && mode === 'none' && onCycle) {
    const preview = cyclePreviewMode && cyclePreviewMode !== 'none'
      ? modes.find(m => m.mode === cyclePreviewMode)
      : undefined;
    const previewBody = preview
      ? (preview.mode === 'decoded' && preview.unit ? (
        <>
          {preview.label}
          <span className={TT.valueUnit}>{` ${preview.unit}`}</span>
        </>
      ) : preview.mode === 'hex' || preview.mode === 'bin' ? <RadixBytes label={preview.label} /> : preview.label)
      : '\u00a0';
    const previewClass = preview?.mode === 'decoded' ? decodedClass : rawClass;
    return (
      <Tag
        key={pulseKey ?? undefined}
        {...pulseProps}
        className={`${TT.valueToggle} ${TT.facetToggleEmpty}`}
        role="button"
        tabIndex={allowFocus ? 0 : -1}
        title={cycleTitle ?? MODE_TITLE.none}
        aria-label="Hidden"
        onMouseDown={(e: MouseEvent) => {
          if (!allowFocus) e.preventDefault();
        }}
        onClick={(e: MouseEvent) => {
          e.stopPropagation();
          onCycle();
        }}
        onKeyDown={(e: KeyboardEvent) => {
          if (!allowFocus) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            onCycle();
          }
        }}
        style={{ cursor: 'pointer', width: 'max-content', maxWidth: '100%', ...style }}
      >
        <span
          aria-hidden
          className={preview ? previewClass : undefined}
          style={{ visibility: 'hidden', ...(preview?.mode === 'decoded' ? style : rawStyle) }}
        >
          {previewBody}
        </span>
      </Tag>
    );
  }

  const active = modes.find(m => m.mode === mode)
    ?? (defaultShowHex ? modes.find(m => m.mode === 'hex') : undefined)
    ?? modes[0];
  const canCycle = modes.length > 1 && (!modeLocked || onCycle != null);
  const textDpt = isTextDptMain(dpt ? parseDptMain(dpt) : null);
  const textStyle: CSSProperties | undefined = textDpt
    ? { fontFamily: "'JetBrains Mono', monospace", whiteSpace: 'pre', ...style }
    : style;

  const cycle = () => {
    if (!canCycle) return;
    if (onCycle) {
      onCycle();
      return;
    }
    if (modeLocked) return;
    setUncontrolledMode(prev => nextValueDisplayMode(modes, prev));
  };

  const nextTitle = (() => {
    if (cycleTitle) return cycleTitle;
    if (!canCycle || !active || modeLocked) return undefined;
    const next = nextValueDisplayMode(modes, active.mode);
    return MODE_TITLE[next];
  })();

  const renderOption = (opt: typeof modes[number], visible: boolean): ReactNode => {
    const isDecoded = opt.mode === 'decoded';
    const body = isDecoded && opt.unit ? (
      <>
        {opt.label}
        <span className={TT.valueUnit}>{` ${opt.unit}`}</span>
      </>
    ) : opt.mode === 'hex' || opt.mode === 'bin' ? <RadixBytes label={opt.label} /> : opt.label;

    return (
      <span
        key={opt.mode}
        className={isDecoded ? decodedClass : rawClass}
        style={{
          visibility: visible ? 'visible' : 'hidden',
          ...(isDecoded ? textStyle : rawStyle),
        }}
        aria-hidden={!visible}
      >
        {body}
      </span>
    );
  };

  // Display-only (no cycle) or single mode: still honour a locked `mode` facet
  // (y-scale / y-guide share MetricYFacetLabel with the legend).
  if (!canCycle || !active) {
    const opt = active ?? modes[0] ?? { mode: 'decoded' as const, label: '', unit: undefined };
    const isDecoded = opt.mode === 'decoded';
    const body = opt.mode === 'hex' || opt.mode === 'bin'
      ? <RadixBytes label={opt.label} />
      : isDecoded && opt.unit ? (
        <>
          {opt.label}
          <span className={TT.valueUnit}>{` ${opt.unit}`}</span>
        </>
      ) : opt.label;
    return (
      <Tag
        key={pulseKey ?? undefined}
        className={isDecoded ? decodedClass : rawClass}
        style={isDecoded ? textStyle : rawStyle}
        {...pulseProps}
      >
        {body}
      </Tag>
    );
  }

  return (
    <Tag
      key={pulseKey ?? undefined}
      {...pulseProps}
      className={`${TT.valueToggle} ${TT.facetToggle}`}
      role="button"
      tabIndex={allowFocus ? 0 : -1}
      title={nextTitle}
      aria-label={active.unit ? `${active.label} ${active.unit}` : active.label}
      onMouseDown={(e: MouseEvent) => {
        if (!allowFocus) e.preventDefault();
      }}
      onClick={(e: MouseEvent) => {
        e.stopPropagation();
        cycle();
      }}
      onKeyDown={(e: KeyboardEvent) => {
        if (!allowFocus) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          cycle();
        }
      }}
      // Keep `tt-value-toggle` grid stack; wash hugs the stacked text width.
      style={{ cursor: 'pointer', width: 'max-content', maxWidth: '100%' }}
    >
      {/* Stack every format (decoded+unit, decimal, hex, bin) so width stays stable. */}
      {modes.map(opt => renderOption(opt, opt.mode === active.mode))}
    </Tag>
  );
}

// eslint-disable-next-line react-refresh/only-export-components -- facet titles shared with the chart legend
export { MODE_TITLE as BUS_VALUE_MODE_TITLE };