import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { EventTypeLabel } from './EventTypeLabel';
import { BTN_DISABLED_MIX, BTN_MUTED_MIX } from '../utils/buttonStyles';
import { GaReadPhaseProvider, useGaReadPhase } from './GaReadPhase';

function PhaseProbe({ address }: { address: string }) {
  const phase = useGaReadPhase(address);
  return <span>{phase}</span>;
}

describe('EventTypeLabel', () => {
  it('colors Read purple, distinct from Write blue and Response green, with outcome suffixes', () => {
    const { rerender } = render(<EventTypeLabel kind="READ" outcome="unanswered" />);
    expect(screen.getByText('READ').parentElement?.style.color).toBe('var(--accent-secondary)');
    expect(screen.getByText('-').style.color).toBe('var(--warning-text)');

    rerender(<EventTypeLabel kind="READ" outcome="answered-one" />);
    expect(screen.getByText('READ').parentElement?.style.color).toBe('var(--accent-secondary)');
    expect(screen.getByText('+1').style.color).toBe('var(--success)');

    rerender(<EventTypeLabel kind="WRITE" />);
    expect(screen.getByText('WRITE').parentElement?.style.color).toBe('var(--accent-primary)');

    rerender(<EventTypeLabel kind="RESPONSE" />);
    expect(screen.getByText('RESPONSE').parentElement?.style.color).toBe('var(--success)');
  });

  it('keeps Read-button text uncolored without suffix and paints only the radio from the GA phase', () => {
    render(
      <>
        <EventTypeLabel kind="Read" showIcon phase="none" />
        <EventTypeLabel kind="Read" showIcon phase="request" />
        <EventTypeLabel kind="Read" showIcon phase="answered" />
      </>,
    );
    const buttons = screen.getAllByText('Read');
    const colors = buttons.map(el => el.parentElement?.querySelector('svg')?.getAttribute('style') ?? '');
    expect(colors[0]).toMatch(/--accent-primary/);
    expect(colors[1]).toMatch(/--warning\)/);
    expect(colors[2]).toMatch(/--success/);
    // Word stays uncolored so the blue button chrome shows through; only the radio phases.
    for (const el of buttons) {
      expect(el.parentElement?.style.color ?? '').toBe('');
    }
    expect(screen.queryByText('-')).toBeNull();
    expect(screen.queryByText('+1')).toBeNull();
    expect(screen.queryByText('+x')).toBeNull();
  });

  it('fades the Read-button radio while the button is inactive, and further when muted', () => {
    const { rerender } = render(<EventTypeLabel kind="Read" showIcon phase="request" iconDim="disabled" />);
    const icon = () => screen.getByText('Read').parentElement?.querySelector('svg');
    expect(icon()?.getAttribute('style') ?? '').toContain(`${BTN_DISABLED_MIX}%`);
    expect(icon()?.getAttribute('style') ?? '').toMatch(/--warning/);

    rerender(<EventTypeLabel kind="Read" showIcon phase="answered" iconDim="muted" />);
    expect(icon()?.getAttribute('style') ?? '').toContain(`${BTN_MUTED_MIX}%`);
    expect(icon()?.getAttribute('style') ?? '').toMatch(/--success/);
    expect(icon()?.getAttribute('style') ?? '').not.toContain(`${BTN_DISABLED_MIX}%`);
  });

  it('reopens an answered GA when a later Read arrives in a nested provider', () => {
    render(
      <GaReadPhaseProvider rows={[{
        timestamp: '2026-01-01T10:00:01Z',
        target_address: '1/2/3',
        source_address: '1.1.1',
        simplified_type: 'Response',
      }]}
      >
        <GaReadPhaseProvider rows={[{
          timestamp: '2026-01-01T10:00:05Z',
          target_address: '1/2/3',
          source_address: '1.1.1',
          simplified_type: 'Read',
        }]}
        >
          <PhaseProbe address="1/2/3" />
        </GaReadPhaseProvider>
      </GaReadPhaseProvider>,
    );
    expect(screen.getByText('request')).toBeInTheDocument();
  });

  it('replace mode ignores the parent index', () => {
    render(
      <GaReadPhaseProvider rows={[{
        timestamp: '2026-01-01T10:00:01Z',
        target_address: '1/2/3',
        source_address: '1.1.1',
        simplified_type: 'Response',
      }]}
      >
        <GaReadPhaseProvider
          mode="replace"
          rows={[{
            timestamp: '2026-01-01T10:00:05Z',
            target_address: '1/2/3',
            source_address: '1.1.1',
            simplified_type: 'Read',
          }]}
        >
          <PhaseProbe address="1/2/3" />
        </GaReadPhaseProvider>
      </GaReadPhaseProvider>,
    );
    expect(screen.getByText('request')).toBeInTheDocument();
  });
});
