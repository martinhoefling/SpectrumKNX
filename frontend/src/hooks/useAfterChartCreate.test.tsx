import { render } from '@testing-library/react';
import { useEffect } from 'react';
import { expect, test } from 'vitest';
import type uPlot from 'uplot';
import { useAfterChartCreate } from './useAfterChartCreate';

/**
 * Stands in for uplot-react: it creates the chart in a passive effect and then,
 * in the same effect pass, redraws it, which overwrote the pending x range (#585).
 */
function FakeUplot({ version, log, onCreate }: { version: number; log: string[]; onCreate: (u: uPlot) => void }) {
  useEffect(() => {
    const u = { version } as unknown as uPlot;
    log.push(`create ${version}`);
    onCreate(u);
    log.push(`redraw ${version}`);
  }, [version, log, onCreate]);
  return null;
}

function Chart({ version, log }: { version: number; log: string[] }) {
  const markCreated = useAfterChartCreate(u => {
    log.push(`range ${(u as unknown as { version: number }).version}`);
  });
  return <FakeUplot version={version} log={log} onCreate={markCreated} />;
}

test('the range is re-applied after uplot-react has created and redrawn the chart (#585)', () => {
  const log: string[] = [];
  const { rerender } = render(<Chart version={1} log={log} />);
  expect(log).toEqual(['create 1', 'redraw 1', 'range 1']);

  // a render that does not rebuild the chart leaves the scale alone
  rerender(<Chart version={1} log={log} />);
  expect(log).toHaveLength(3);

  rerender(<Chart version={2} log={log} />);
  expect(log.slice(3)).toEqual(['create 2', 'redraw 2', 'range 2']);
});
