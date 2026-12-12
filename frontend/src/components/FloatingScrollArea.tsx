import React, {
  forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState,
  type CSSProperties, type ReactNode,
} from 'react';

const THUMB_MIN = 24;
const THICKNESS = 8;
/** Hide overlay thumbs shortly after scroll / pointer leave (side lists stay clean). */
const THUMB_HIDE_MS = 900;

type Thumb = {
  offset: number;
  size: number;
  needed: boolean;
  /** Left edge of a left-pinned thumb, in the frame. */
  left: number;
  /** Travel length of the thumb. Drag maps pointer movement across this, not the whole port. */
  trackHeight: number;
};

const THUMB_IDLE: Thumb = { offset: 0, size: 0, needed: false, left: 0, trackHeight: 0 };

/**
 * Visible vertical slice of `target` inside `origin`.
 * `left` is the seam at the target's right edge, so the thumb hangs into the
 * scale or plot and not back over the GA names.
 * A missing or fully clipped target uses the whole origin.
 */
export function thumbBand(
  origin: { top: number; bottom: number; left: number },
  target: { top: number; bottom: number; right: number } | null,
): { top: number; height: number; left: number } {
  const full = origin.bottom - origin.top;
  if (!target) return { top: 0, height: full, left: 0 };
  const visTop = Math.max(origin.top, target.top);
  const visBottom = Math.min(origin.bottom, target.bottom);
  const height = visBottom - visTop;
  if (height <= 1) return { top: 0, height: full, left: 0 };
  return {
    top: visTop - origin.top,
    height,
    left: Math.max(0, target.right - origin.left),
  };
}

function thumbMetrics(client: number, scroll: number, pos: number, band?: { top: number; height: number; left: number }): Thumb {
  const trackTop = band?.top ?? 0;
  const trackHeight = band?.height ?? client;
  if (scroll <= client + 1 || trackHeight <= 1) return THUMB_IDLE;
  const size = Math.min(trackHeight, Math.max(THUMB_MIN, (client / scroll) * trackHeight));
  const maxPos = scroll - client;
  const maxOffset = Math.max(0, trackHeight - size);
  const offset = trackTop + (maxPos > 0 ? (pos / maxPos) * maxOffset : 0);
  return { offset, size, needed: true, left: band?.left ?? 0, trackHeight };
}

function thumbSame(a: Thumb, b: Thumb): boolean {
  return a.needed === b.needed && a.offset === b.offset && a.size === b.size
    && a.left === b.left && a.trackHeight === b.trackHeight;
}

export type FloatingScrollAreaProps = Omit<React.HTMLAttributes<HTMLDivElement>, 'ref'> & {
  /** Outer flex/layout styles (the relative wrapper). */
  frameStyle?: React.CSSProperties;
  /** Attributes on the outer frame (e.g. data-filter-category-body). */
  frameProps?: React.HTMLAttributes<HTMLDivElement>;
  /**
   * When true (default), overlay thumbs only appear while hovering or scrolling
   * so idle side lists do not show a permanent vertical bar over badges.
   */
  autoHideThumbs?: boolean;
  /** Pin the vertical thumb to the left edge of the port. */
  verticalThumbOnLeft?: boolean;
  /**
   * Place the thumb on the target's visible rows. Its left edge is the target's
   * right edge, unless {@link thumbSeamTo} marks a different seam.
   */
  alignVerticalThumbTo?: string;
  /**
   * Zero-width marker whose left edge is the seam (scale or the placeholder
   * before the plot). The thumb starts there and hangs to the right.
   */
  thumbSeamTo?: string;
};

/**
 * Scrollport whose bars float over content and never reserve layout gutter.
 * Native scrollbars are hidden; thumbs are painted on top (v + h).
 */
export const FloatingScrollArea = forwardRef<HTMLDivElement, FloatingScrollAreaProps>(
  function FloatingScrollArea({
    children, className, style, frameStyle, frameProps, onScroll,
    autoHideThumbs = true, verticalThumbOnLeft = false, alignVerticalThumbTo, thumbSeamTo, ...rest
  }, ref) {
    const portRef = useRef<HTMLDivElement>(null);
    useImperativeHandle(ref, () => portRef.current!, []);
    const [v, setV] = useState<Thumb>(THUMB_IDLE);
    const [h, setH] = useState<Thumb>(THUMB_IDLE);
    const [thumbsVisible, setThumbsVisible] = useState(!autoHideThumbs);
    const hideTimerRef = useRef(0);
    const dragRef = useRef<null | {
      axis: 'v' | 'h';
      startPtr: number;
      startScroll: number;
    }>(null);
    const syncRaf = useRef(0);

    const revealThumbs = useCallback(() => {
      if (!autoHideThumbs) return;
      setThumbsVisible(true);
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = window.setTimeout(() => {
        if (dragRef.current) return;
        setThumbsVisible(false);
      }, THUMB_HIDE_MS);
    }, [autoHideThumbs]);

    const sync = useCallback(() => {
      syncRaf.current = 0;
      const el = portRef.current;
      if (!el) return;
      const overflow = getComputedStyle(el);
      const scrollsY = overflow.overflowY === 'auto' || overflow.overflowY === 'scroll';
      const scrollsX = overflow.overflowX === 'auto' || overflow.overflowX === 'scroll';
      let band: { top: number; height: number; left: number } | undefined;
      if (scrollsY && alignVerticalThumbTo) {
        const target = el.matches(alignVerticalThumbTo) ? el : el.querySelector(alignVerticalThumbTo);
        const originEl = el.parentElement?.hasAttribute('data-floating-scroll-frame') ? el.parentElement : el;
        const origin = originEl.getBoundingClientRect();
        band = thumbBand(origin, target ? target.getBoundingClientRect() : null);
        const seam = thumbSeamTo ? el.querySelector(thumbSeamTo) : null;
        if (band && seam) {
          band = { ...band, left: Math.max(0, seam.getBoundingClientRect().left - origin.left) };
        }
      }
      const vNext = scrollsY
        ? thumbMetrics(el.clientHeight, el.scrollHeight, el.scrollTop, band)
        : THUMB_IDLE;
      const hNext = scrollsX
        ? thumbMetrics(el.clientWidth, el.scrollWidth, el.scrollLeft)
        : THUMB_IDLE;
      setV(prev => (thumbSame(prev, vNext) ? prev : vNext));
      setH(prev => (thumbSame(prev, hNext) ? prev : hNext));
    }, [alignVerticalThumbTo, thumbSeamTo]);

    const scheduleSync = useCallback(() => {
      if (syncRaf.current) return;
      syncRaf.current = requestAnimationFrame(sync);
    }, [sync]);

    useEffect(() => {
      const el = portRef.current;
      if (!el) return;
      sync();
      const ro = new ResizeObserver(scheduleSync);
      ro.observe(el);
      if (el.firstElementChild) ro.observe(el.firstElementChild);
      if (alignVerticalThumbTo) {
        const band = el.matches(alignVerticalThumbTo) ? el : el.querySelector(alignVerticalThumbTo);
        if (band && band !== el) ro.observe(band);
      }
      if (thumbSeamTo) {
        const seam = el.querySelector(thumbSeamTo);
        if (seam) ro.observe(seam);
      }
      return () => {
        ro.disconnect();
        if (syncRaf.current) cancelAnimationFrame(syncRaf.current);
      };
    }, [sync, scheduleSync, children, alignVerticalThumbTo, thumbSeamTo]);

    useEffect(() => () => window.clearTimeout(hideTimerRef.current), []);

    const onPortScroll = (e: React.UIEvent<HTMLDivElement>) => {
      scheduleSync();
      revealThumbs();
      onScroll?.(e);
    };

    const startDrag = (axis: 'v' | 'h', e: React.PointerEvent) => {
      const el = portRef.current;
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      window.clearTimeout(hideTimerRef.current);
      setThumbsVisible(true);
      dragRef.current = {
        axis,
        startPtr: axis === 'v' ? e.clientY : e.clientX,
        startScroll: axis === 'v' ? el.scrollTop : el.scrollLeft,
      };
    };

    useEffect(() => {
      const onMove = (e: PointerEvent) => {
        const drag = dragRef.current;
        const el = portRef.current;
        if (!drag || !el) return;
        if (drag.axis === 'v') {
          const maxScroll = el.scrollHeight - el.clientHeight;
          const maxOffset = v.trackHeight > 0 ? v.trackHeight - v.size : el.clientHeight - v.size;
          const delta = e.clientY - drag.startPtr;
          const next = drag.startScroll + (maxOffset > 0 ? (delta / maxOffset) * maxScroll : 0);
          el.scrollTop = Math.max(0, Math.min(maxScroll, next));
        } else {
          const maxScroll = el.scrollWidth - el.clientWidth;
          const maxOffset = el.clientWidth - h.size;
          const delta = e.clientX - drag.startPtr;
          const next = drag.startScroll + (maxOffset > 0 ? (delta / maxOffset) * maxScroll : 0);
          el.scrollLeft = Math.max(0, Math.min(maxScroll, next));
        }
      };
      const onUp = () => {
        dragRef.current = null;
        if (autoHideThumbs) {
          window.clearTimeout(hideTimerRef.current);
          hideTimerRef.current = window.setTimeout(() => setThumbsVisible(false), THUMB_HIDE_MS);
        }
      };
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
      return () => {
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
      };
    }, [v.size, v.trackHeight, h.size, autoHideThumbs]);

    const showV = v.needed && (!autoHideThumbs || thumbsVisible);
    const showH = h.needed && (!autoHideThumbs || thumbsVisible);

    return (
      <div
        {...frameProps}
        data-floating-scroll-frame=""
        style={{ position: 'relative', minHeight: 0, minWidth: 0, ...frameStyle, ...frameProps?.style }}
        onPointerEnter={autoHideThumbs ? revealThumbs : undefined}
        onPointerLeave={autoHideThumbs ? () => {
          if (dragRef.current) return;
          window.clearTimeout(hideTimerRef.current);
          hideTimerRef.current = window.setTimeout(() => setThumbsVisible(false), THUMB_HIDE_MS);
        } : undefined}
      >
        <div
          {...rest}
          ref={portRef}
          className={['overlay-scroll-port', className].filter(Boolean).join(' ')}
          style={{
            // Pane floors size for full row content — no layout H-bar.
            overflowX: 'hidden',
            overflowY: 'auto',
            height: '100%',
            width: '100%',
            maxHeight: '100%',
            ...style,
          }}
          onScroll={onPortScroll}
        >
          {children}
        </div>
        {showV && (
          <div
            data-floating-scroll-thumb="v"
            className="overlay-scroll-thumb overlay-scroll-thumb--v"
            style={{
              top: v.offset,
              height: v.size,
              width: THICKNESS,
              ...(verticalThumbOnLeft || alignVerticalThumbTo || thumbSeamTo
                ? { left: v.left, right: 'auto' }
                : { right: 0 }),
            }}
            onPointerDown={e => startDrag('v', e)}
          />
        )}
        {showH && (
          <div
            data-floating-scroll-thumb="h"
            className="overlay-scroll-thumb overlay-scroll-thumb--h"
            style={{ left: h.offset, width: h.size, height: THICKNESS }}
            onPointerDown={e => startDrag('h', e)}
          />
        )}
    </div>
  );
  },
);

/**
 * Overlay thumb only while the content is taller than the viewport.
 * `active` false is a layout-transparent wrapper (embedded charts, no card).
 * Native bars stay hidden by the global scrollbar reset.
 * Chart lanes (`data-chart-scroll`) pin the thumb left.
 * `alignVerticalThumbTo` sits it on the legend rows, flush with their right edge.
 */
export const OverflowScrollport = forwardRef<HTMLDivElement, {
  active: boolean;
  frameStyle?: CSSProperties;
  /** Lane plots pin left. Absent: follow `data-chart-scroll`, else right. */
  verticalThumbOnLeft?: boolean;
  /** Selector for the band the left thumb follows (a legend GA list). */
  alignVerticalThumbTo?: string;
  /** Seam marker: thumb starts here and hangs into the scale or placeholder. */
  thumbSeamTo?: string;
  children: ReactNode;
} & Omit<React.HTMLAttributes<HTMLDivElement>, 'children'>>(
  function OverflowScrollport({
    active, frameStyle, style, children, verticalThumbOnLeft, alignVerticalThumbTo, thumbSeamTo, ...rest
  }, ref) {
    if (!active) {
      return (
        <div ref={ref} style={{ display: 'contents', ...style }} {...rest}>
          {children}
        </div>
      );
    }
    const pinLeft = verticalThumbOnLeft
      ?? (rest as { 'data-chart-scroll'?: unknown })['data-chart-scroll'] != null;
    return (
      <FloatingScrollArea
        ref={ref}
        autoHideThumbs={false}
        verticalThumbOnLeft={pinLeft}
        alignVerticalThumbTo={alignVerticalThumbTo}
        thumbSeamTo={thumbSeamTo}
        frameStyle={frameStyle}
        style={style}
        {...rest}
      >
        {children}
      </FloatingScrollArea>
    );
  },
);
