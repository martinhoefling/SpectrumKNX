/** One animation frame per burst — many scroll/resize listeners share a single layout pass. */
let frame = 0;
const jobs = new Set<() => void>();

export function scheduleOnNextFrame(fn: () => void): void {
  jobs.add(fn);
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    const batch = [...jobs];
    jobs.clear();
    for (const run of batch) run();
  });
}
