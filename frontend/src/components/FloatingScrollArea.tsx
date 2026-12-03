import React, {
  forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState,
  type CSSProperties, type ReactNode,
} from 'react';

const THUMB_MIN = 24;
const THICKNESS = 8;
/** Hide overlay thumbs shortly after scroll / pointer leave (side lists stay clean). */
const THUMB_HIDE_MS = 900;

type Thumb = { offset: number; size: number; needed: boolean };

function thumbMetrics(client: number, scroll: number, pos: number): Thumb {
  if (scroll <= client + 1) return { offset: 0, size: 0, needed: false };
  const size = Math.min(client, Math.max(THUMB_MIN, (client / scroll) * client));
  const maxPos = scroll - client;
  const maxOffset = client - size;
  const offset = maxPos > 0 ? (pos / maxPos) * maxOffset : 0;
  return { offset, size, needed: true };
}

function thumbSame(a: Thumb, b: Thumb): boolean {
  return a.needed === b.needed && a.offset === b.offset && a.size === b.size;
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
  /** Chart lanes pin the vertical thumb to the left edge. Every other list stays on the right. */
  verticalThumbOnLeft?: boolean;
};

/**
 * Scrollport whose bars float over content and never reserve layout gutter.
 * Native scrollbars are hidden; thumbs are painted on top (v + h).
 */
export const FloatingScrollArea = forwardRef<HTMLDivElement, FloatingScrollAreaProps>(
  function FloatingScrollArea({
    children, className, style, frameStyle, frameProps, onScroll,
    autoHideThumbs = true, verticalThumbOnLeft = false, ...rest
  }, ref) {
    const portRef = useRef<HTMLDivElement>(null);
    useImperativeHandle(ref, () => portRef.current!, []);
    const [v, setV] = useState<Thumb>({ offset: 0, size: 0, needed: false });
    const [h, setH] = useState<Thumb>({ offset: 0, size: 0, needed: false });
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
      const vNext = scrollsY
        ? thumbMetrics(el.clientHeight, el.scrollHeight, el.scrollTop)
        : { offset: 0, size: 0, needed: false };
      const hNext = scrollsX
        ? thumbMetrics(el.clientWidth, el.scrollWidth, el.scrollLeft)
        : { offset: 0, size: 0, needed: false };
      setV(prev => (thumbSame(prev, vNext) ? prev : vNext));
      setH(prev => (thumbSame(prev, hNext) ? prev : hNext));
    }, []);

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
      return () => {
        ro.disconnect();
        if (syncRaf.current) cancelAnimationFrame(syncRaf.current);
      };
    }, [sync, scheduleSync, children]);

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
          const maxOffset = el.clientHeight - v.size;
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
    }, [v.size, h.size, autoHideThumbs]);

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
              ...(verticalThumbOnLeft ? { left: 0, right: 'auto' } : { right: 0 }),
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
 * Chart lanes (`data-chart-scroll`) pin the thumb left; legend lists stay right.
 */
export const OverflowScrollport = forwardRef<HTMLDivElement, {
  active: boolean;
  frameStyle?: CSSProperties;
  /** Lane plots pin left. Absent: follow `data-chart-scroll`, else right. */
  verticalThumbOnLeft?: boolean;
  children: ReactNode;
} & Omit<React.HTMLAttributes<HTMLDivElement>, 'children'>>(
  function OverflowScrollport({
    active, frameStyle, style, children, verticalThumbOnLeft, ...rest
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
        frameStyle={frameStyle}
        style={style}
        {...rest}
      >
        {children}
      </FloatingScrollArea>
    );
  },
);
