import { useEffect, useLayoutEffect, useRef, useState, type TransitionEvent } from 'react';

/** Duration of the height transition; keep in sync with `.collapse` in index.css. */
export const COLLAPSE_MS = 180;

/** The transition's end event may never come (no layout engine, tab hidden); the timer ends the phase then. */
const SETTLE_SLACK_MS = 80;

type Phase = 'idle' | 'opening' | 'closing';

const reducedMotion = (): boolean =>
  typeof window.matchMedia === 'function'
  && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface Collapse {
  /**
   * Render the content while this is true: open, or still on screen while it
   * folds away.
   */
  mounted: boolean;
  /** Spread on the outer element (it takes the height of the content). */
  outer: {
    ref: React.RefObject<HTMLDivElement | null>;
    className: string;
    'data-collapse-phase': Phase | undefined;
    'data-collapsed': '' | undefined;
    onTransitionEnd: (e: TransitionEvent<HTMLDivElement>) => void;
  };
  /** Spread on its only child, which wraps the content. */
  inner: {
    className: string;
    inert: boolean;
  };
}

/**
 * Folds a block open and shut with an animated height.
 *
 * The content is only rendered while `mounted`; closing keeps it for the
 * length of the transition and makes it inert. A block that is open from the
 * start appears without animation, and nothing is animated for a user who
 * asked for reduced motion.
 *
 *     const bar = useCollapse(open);
 *     {bar.mounted && <div {...bar.outer}><div {...bar.inner}>…</div></div>}
 *
 * `anchor` is the edge of the content that stays in place: `start` unfolds
 * downward from the top edge, `end` upward from the bottom edge.
 */
export function useCollapse(open: boolean, anchor: 'start' | 'end' = 'start'): Collapse {
  const [wasOpen, setWasOpen] = useState(open);
  const [phase, setPhase] = useState<Phase>('idle');
  if (open !== wasOpen) {
    setWasOpen(open);
    setPhase(reducedMotion() ? 'idle' : open ? 'opening' : 'closing');
  }
  const mounted = open || phase === 'closing';

  const outerRef = useRef<HTMLDivElement | null>(null);
  const presentRef = useRef(false);
  // A block that just appeared starts folded: without a starting height there
  // is nothing to transition from. One that is turned around while it folds
  // away already has its height and simply reverses.
  useLayoutEffect(() => {
    const el = outerRef.current;
    const appeared = el !== null && !presentRef.current;
    presentRef.current = el !== null;
    if (!el || phase === 'idle') return;
    // A tree taller than the window spends the animation measuring itself.
    // Skip that and show or hide it on the next frame.
    if (el.scrollHeight > window.innerHeight) {
      setPhase('idle');
      return;
    }
    if (!appeared || phase !== 'opening') return;
    // The transition is off for the jump to the folded state. Whatever read
    // layout since the block was inserted (a layout effect of a child, say)
    // has made the browser compute its open style already, and folding it
    // would then be a transition of its own instead of the starting point.
    el.style.transition = 'none';
    el.setAttribute('data-collapsed', '');
    void el.offsetHeight;
    el.style.transition = '';
    el.removeAttribute('data-collapsed');
  }, [phase]);

  useEffect(() => {
    if (phase === 'idle') return;
    const timer = window.setTimeout(() => setPhase('idle'), COLLAPSE_MS + SETTLE_SLACK_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  return {
    mounted,
    outer: {
      ref: outerRef,
      className: `collapse collapse-${anchor}`,
      'data-collapse-phase': phase === 'idle' ? undefined : phase,
      'data-collapsed': phase === 'closing' ? '' : undefined,
      onTransitionEnd: e => {
        if (e.target === e.currentTarget && e.propertyName === 'grid-template-rows') setPhase('idle');
      },
    },
    inner: {
      className: 'collapse-inner',
      inert: phase === 'closing',
    },
  };
}
