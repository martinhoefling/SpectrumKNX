import { isSeriesHidden, setSeriesHidden } from './legendVisibility';
import { keepSeriesLineColor } from './seriesColors';
import {
  assignTargetColors,
  clearTargetColors,
  nextTargetColor,
} from './targetColors';

export type LegendVisibility = {
  /** Addresses whose visibility should be applied to the live chart. */
  visibility: Map<string, boolean>;
};

/**
 * Alt-click show or hide. The clicked GA's next visibility is applied to
 * `targets` (the selection, when the click lands inside it). Every other
 * series stays as it is. Nothing else shows or hides a legend GA.
 */
export function toggleLegendSeries(
  address: string,
  scope?: string,
  targets?: readonly string[],
): LegendVisibility {
  const visibility = new Map<string, boolean>();
  const applyTo = targets && targets.length > 0 ? targets : [address];
  const nextShow = isSeriesHidden(address, scope);
  for (const target of applyTo) {
    const hiddenNow = isSeriesHidden(target, scope);
    if (nextShow) {
      if (hiddenNow) setSeriesHidden(target, false, scope);
    } else if (!hiddenNow) {
      setSeriesHidden(target, true, scope);
    }
    visibility.set(target, nextShow);
  }
  return { visibility };
}

export type LegendSwatchAction = 'paint' | 'clear' | 'hide' | 'none';

/** Plain click paints, Ctrl/Cmd clears, Alt shows or hides. Shift does neither. */
export function legendSwatchAction(
  e: { altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean },
  canHide: boolean,
): LegendSwatchAction {
  if (e.shiftKey) return 'none';
  const alt = !!e.altKey;
  const ctrl = !!(e.ctrlKey || e.metaKey);
  if (alt && !ctrl) return canHide ? 'hide' : 'none';
  if (ctrl && !alt) return 'clear';
  if (alt || ctrl) return 'none';
  return 'paint';
}

/** First click keeps the colour the swatch already shows; a later click advances the palette. */
export function swatchColorFor(
  address: string,
  shownColor: string,
  targetColors: Record<string, string>,
): string {
  if (!targetColors[address]) return shownColor;
  return nextTargetColor(targetColors, address);
}

export function legendSwatchTitle(hasColor: boolean, canHide: boolean, hidden = false): string {
  const colour = hasColor
    ? 'Next colour. Ctrl-click clears it'
    : 'Give this GA this colour';
  if (!canHide) return colour;
  const vis = hidden ? 'Alt-click shows this series' : 'Alt-click hides this series';
  return `${colour}. ${vis}`;
}

/** Paint or clear the swatch. Visibility is left to Alt-click. */
export function commitLegendSwatch(
  action: 'paint' | 'clear',
  address: string,
  shownColor: string,
  targetColors: Record<string, string>,
  targets: readonly string[],
): void {
  if (action === 'clear') {
    // The dot shrinks, the line keeps the colour the swatch just released.
    for (const target of targets) {
      const color = targetColors[target];
      if (color) keepSeriesLineColor(target, color);
    }
    clearTargetColors(targets);
    return;
  }
  const color = swatchColorFor(address, shownColor, targetColors);
  // Cycling or first paint changes only the clicked GA.
  assignTargetColors([address], color);
}
