/**
 * Which GAs the Visualization may plot.
 *
 * Eligible GAs are those present in the Focus Targets list (every row the
 * Targets tab can show — Focus checkbox irrelevant). Among those:
 * - GAs with the Target visualize toggle on, and
 * - GAs that appear as telegram targets of Sources with the visualize toggle on.
 */

export function resolvePlottedTargets(opts: {
  /** Addresses listed in Focus Targets (e.g. project GAs / filter-limited). */
  focusTargetsListed: readonly string[];
  /** Sources with visualize toggle on. */
  visualizedDevices: readonly string[];
  /** GAs with visualize toggle on. */
  visualizedGas: readonly string[];
  telegrams: readonly { source_address?: string; target_address?: string }[];
}): string[] {
  const listed = new Set(opts.focusTargetsListed);
  if (listed.size === 0) return [];

  const seen = new Set<string>();
  const out: string[] = [];
  const add = (ga: string | null | undefined) => {
    if (!ga || seen.has(ga) || !listed.has(ga)) return;
    seen.add(ga);
    out.push(ga);
  };

  for (const ga of opts.visualizedGas) add(ga);

  if (opts.visualizedDevices.length > 0) {
    const sources = new Set(opts.visualizedDevices);
    for (const t of opts.telegrams) {
      if (t.source_address && sources.has(t.source_address)) add(t.target_address);
    }
  }

  return out;
}
