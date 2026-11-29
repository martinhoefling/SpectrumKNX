import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COLLAPSE_MS, useCollapse } from './useCollapse';

function Bar({ open }: { open: boolean }) {
  const fold = useCollapse(open);
  return fold.mounted
    ? <div data-testid="outer" {...fold.outer}><div data-testid="inner" {...fold.inner}>content</div></div>
    : null;
}

const outer = () => screen.queryByTestId('outer');
const phase = () => outer()?.getAttribute('data-collapse-phase') ?? null;

/** The transition of the fold itself has run to its end. */
const endTransition = (el: HTMLElement, propertyName = 'grid-template-rows') => {
  const ev = new Event('transitionend', { bubbles: true });
  Object.assign(ev, { propertyName });
  fireEvent(el, ev);
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useCollapse', () => {
  it('shows a block that starts open without animating it', () => {
    render(<Bar open />);
    expect(outer()).toBeInTheDocument();
    expect(phase()).toBeNull();
    expect(outer()).not.toHaveAttribute('data-collapsed');
    expect(screen.getByTestId('inner')).not.toHaveAttribute('inert');
  });

  it('renders nothing while closed', () => {
    render(<Bar open={false} />);
    expect(outer()).not.toBeInTheDocument();
  });

  it('unfolds a block that opens, starting from the folded state', () => {
    // The folded state is set and taken away again before the first paint,
    // with a layout read in between: that is what the transition starts from.
    // The jump to it is made with the transition off, so that it is a jump
    // even when the open style has been computed before.
    const seen: { collapsed: boolean; transition: string }[] = [];
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      if (this.dataset.testid === 'outer') {
        seen.push({ collapsed: this.hasAttribute('data-collapsed'), transition: this.style.transition });
      }
      return 0;
    });
    const { rerender } = render(<Bar open={false} />);
    rerender(<Bar open />);

    expect(seen).toEqual([{ collapsed: true, transition: 'none' }]);
    expect(outer()!.style.transition).toBe('');
    expect(outer()).not.toHaveAttribute('data-collapsed');
    expect(phase()).toBe('opening');

    endTransition(outer()!);
    expect(phase()).toBeNull();
    expect(outer()).toBeInTheDocument();
  });

  it('keeps a closing block, folded and inert, until the transition has ended', () => {
    const { rerender } = render(<Bar open />);
    rerender(<Bar open={false} />);

    expect(outer()).toHaveAttribute('data-collapsed');
    expect(phase()).toBe('closing');
    expect(screen.getByTestId('inner')).toHaveAttribute('inert');

    endTransition(outer()!);
    expect(outer()).not.toBeInTheDocument();
  });

  it('ignores transitions of the content and of other properties', () => {
    const { rerender } = render(<Bar open />);
    rerender(<Bar open={false} />);

    endTransition(screen.getByTestId('inner'));
    endTransition(outer()!, 'opacity');
    expect(outer()).toBeInTheDocument();
    expect(phase()).toBe('closing');
  });

  it('removes a closing block by itself when no transition end arrives', () => {
    const { rerender } = render(<Bar open />);
    rerender(<Bar open={false} />);

    act(() => { vi.advanceTimersByTime(COLLAPSE_MS - 1); });
    expect(outer()).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(200); });
    expect(outer()).not.toBeInTheDocument();
  });

  it('turns around when reopened while it folds away, without starting over', () => {
    const read = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(0);
    const { rerender } = render(<Bar open />);
    rerender(<Bar open={false} />);
    const closing = outer();
    rerender(<Bar open />);

    // Same element, no jump back to the folded state: the transition reverses
    // from wherever it is.
    expect(outer()).toBe(closing);
    expect(read).not.toHaveBeenCalled();
    expect(outer()).not.toHaveAttribute('data-collapsed');
    expect(phase()).toBe('opening');
    expect(screen.getByTestId('inner')).not.toHaveAttribute('inert');

    act(() => { vi.advanceTimersByTime(COLLAPSE_MS + 200); });
    expect(outer()).toBeInTheDocument();
    expect(phase()).toBeNull();
  });

  it('opens and closes at once for a user who asked for reduced motion', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(query => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    const { rerender } = render(<Bar open={false} />);

    rerender(<Bar open />);
    expect(outer()).toBeInTheDocument();
    expect(phase()).toBeNull();

    rerender(<Bar open={false} />);
    expect(outer()).not.toBeInTheDocument();
  });
});
