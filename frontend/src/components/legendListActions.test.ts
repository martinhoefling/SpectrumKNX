import { expect, test, vi } from 'vitest';
import { withoutNavigation } from './legendListActions';

test('withoutNavigation drops Alt and keeps Ctrl+Alt as a toggle that stays put', () => {
  const onVisualize = vi.fn();
  const onFilter = vi.fn();
  const actions = withoutNavigation({ onVisualize, onFilter, visualizedGas: ['1/1/1'] });
  expect(actions.visualizedGas).toEqual(['1/1/1']);

  actions.onVisualize!(['1/1/1'], { kind: 'navigate' });
  expect(onVisualize).not.toHaveBeenCalled();

  actions.onVisualize!(['1/1/1'], { kind: 'toggle', exclusive: true, navigate: true });
  expect(onVisualize).toHaveBeenCalledWith(['1/1/1'], { kind: 'toggle', exclusive: true, navigate: false });

  actions.onFilter!(['1/1/2'], { kind: 'toggle', exclusive: false, navigate: false });
  expect(onFilter).toHaveBeenCalledWith(['1/1/2'], { kind: 'toggle', exclusive: false, navigate: false });
  expect(actions.onFocus).toBeUndefined();
});
