/**
 * Watch an element's content box. The first size is reported immediately;
 * later observations share one frame so a drag does not set state per event.
 */
export function observeContentBox(
  el: HTMLElement,
  onSize: (width: number, height: number) => void,
): () => void {
  let raf = 0;
  let width = 0;
  let height = 0;
  const flush = () => {
    raf = 0;
    onSize(width, height);
  };
  const box = el.getBoundingClientRect();
  onSize(box.width, box.height);
  const obs = new ResizeObserver(entries => {
    const rect = entries[0]?.contentRect;
    if (!rect) return;
    width = rect.width;
    height = rect.height;
    if (raf) return;
    raf = requestAnimationFrame(flush);
  });
  obs.observe(el);
  return () => {
    obs.disconnect();
    if (raf) cancelAnimationFrame(raf);
  };
}
