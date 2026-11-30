/**
 * Which GAs the Visualization may plot.
 *
 * Explicit Target visualize toggles plot (no project / Focus listing required).
 * Sources with the visualize toggle on add every GA they addressed in
 * `telegrams`. When `allowedGas` is set (SP filter active), only those GAs
 * remain — charts never leave the side-panel match set.
 */

export function resolvePlottedTargets(opts: {
  /** Sources with visualize toggle on. */
  visualizedDevices: readonly string[];
  /** GAs with visualize toggle on. */
  visualizedGas: readonly string[];
  telegrams: readonly { source_address?: string; target_address?: string }[];
  /**
   * When set, only these GAs may plot (SP-matched targets). Absent = no
   * side-panel restriction.
   */
  allowedGas?: ReadonlySet<string> | readonly string[];
}): string[] {
  if (opts.visualizedGas.length === 0 && opts.visualizedDevices.length === 0) return [];

  const allowed = opts.allowedGas == null
    ? null
    : opts.allowedGas instanceof Set
      ? opts.allowedGas
      : new Set(opts.allowedGas);
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (ga: string | null | undefined) => {
    if (!ga || seen.has(ga)) return;
    if (allowed && !allowed.has(ga)) return;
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
