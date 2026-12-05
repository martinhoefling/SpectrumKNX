import { render, screen, fireEvent } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { FocusPanel } from './FocusPanel';
import { resetTargetColors, setTargetColor, TARGET_COLORS, useTargetColors } from '../utils/targetColors';

const base = {
  focusTab: 'ga' as const,
  onFocusTabChange: vi.fn(),
  targets: [{ address: '1/1/1', name: 'Light' }],
  sources: [{ address: '1.1.1', name: 'Switch' }],
  focusGas: [] as string[],
  onFocusGasChange: vi.fn(),
  focusDevices: [] as string[],
  onFocusDevicesChange: vi.fn(),
  focusGaSearch: '',
  onFocusGaSearchChange: vi.fn(),
  focusDeviceSearch: '',
  onFocusDeviceSearchChange: vi.fn(),
  focusGaVerdichten: false,
  onFocusGaVerdichtenChange: vi.fn(),
  focusDeviceVerdichten: false,
  onFocusDeviceVerdichtenChange: vi.fn(),
  focusGaCompact: false,
  onFocusGaCompactChange: vi.fn(),
  focusDeviceCompact: false,
  onFocusDeviceCompactChange: vi.fn(),
};

test('header shows Focus title, close chevron, and GA/PA tabs', () => {
  const onToggle = vi.fn();
  render(<FocusPanel {...base} onTogglePanel={onToggle} />);
  expect(screen.getByText('Focus')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Toggle focus panel' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Targets' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'Sources' })).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(screen.getByRole('button', { name: 'Toggle focus panel' }));
  expect(onToggle).toHaveBeenCalledOnce();
});

test('Sources tab switches focusTab', () => {
  const onFocusTabChange = vi.fn();
  render(<FocusPanel {...base} onFocusTabChange={onFocusTabChange} />);
  fireEvent.click(screen.getByRole('button', { name: 'Sources' }));
  expect(onFocusTabChange).toHaveBeenCalledWith('pa');
});

test('ctrl-click on Sources or Targets clears that side only', () => {
  const onFocusTabChange = vi.fn();
  const onFocusGasChange = vi.fn();
  const onFocusDevicesChange = vi.fn();
  const onFocusFilterGasChange = vi.fn();
  const onFocusFilterDevicesChange = vi.fn();
  const onVisualizedGasChange = vi.fn();
  const onVisualizedDevicesChange = vi.fn();
  const onLastSeenGasChange = vi.fn();
  const onLastSeenDevicesChange = vi.fn();
  const onFocusGaCompactChange = vi.fn();
  const onFocusDeviceCompactChange = vi.fn();
  const onFocusGaVerdichtenChange = vi.fn();
  const onFocusDeviceVerdichtenChange = vi.fn();
  render(
    <FocusPanel
      {...base}
      onFocusTabChange={onFocusTabChange}
      onFocusGasChange={onFocusGasChange}
      onFocusDevicesChange={onFocusDevicesChange}
      focusFilterGas={['1/1/1']}
      onFocusFilterGasChange={onFocusFilterGasChange}
      focusFilterDevices={['1.1.1']}
      onFocusFilterDevicesChange={onFocusFilterDevicesChange}
      visualizedGas={['1/1/1']}
      onVisualizedGasChange={onVisualizedGasChange}
      visualizedDevices={['1.1.1']}
      onVisualizedDevicesChange={onVisualizedDevicesChange}
      lastSeenGas={['1/1/1']}
      onLastSeenGasChange={onLastSeenGasChange}
      onLastSeenDevicesChange={onLastSeenDevicesChange}
      onFocusGaCompactChange={onFocusGaCompactChange}
      onFocusDeviceCompactChange={onFocusDeviceCompactChange}
      onFocusGaVerdichtenChange={onFocusGaVerdichtenChange}
      onFocusDeviceVerdichtenChange={onFocusDeviceVerdichtenChange}
    />,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Sources' }), { ctrlKey: true });
  expect(onFocusTabChange).not.toHaveBeenCalled();
  expect(onFocusDevicesChange).toHaveBeenCalledWith([]);
  expect(onFocusFilterDevicesChange).toHaveBeenCalledWith([]);
  expect(onVisualizedDevicesChange).toHaveBeenCalledWith([]);
  expect(onLastSeenDevicesChange).not.toHaveBeenCalled();
  expect(onFocusDeviceCompactChange).toHaveBeenCalledWith(false);
  expect(onFocusDeviceVerdichtenChange).toHaveBeenCalledWith(false);
  expect(onFocusGaCompactChange).not.toHaveBeenCalled();
  expect(onFocusGaVerdichtenChange).not.toHaveBeenCalled();
  expect(onFocusGasChange).not.toHaveBeenCalled();
  expect(onFocusFilterGasChange).not.toHaveBeenCalled();
  expect(onVisualizedGasChange).not.toHaveBeenCalled();
  expect(onLastSeenGasChange).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Targets' }), { metaKey: true });
  expect(onFocusTabChange).not.toHaveBeenCalled();
  expect(onFocusGasChange).toHaveBeenCalledWith([]);
  expect(onFocusFilterGasChange).toHaveBeenCalledWith([]);
  expect(onVisualizedGasChange).toHaveBeenCalledWith([]);
  expect(onLastSeenGasChange).toHaveBeenCalledWith([]);
  expect(onFocusGaCompactChange).toHaveBeenCalledWith(false);
  expect(onFocusGaVerdichtenChange).toHaveBeenCalledWith(false);
  expect(onFocusDeviceCompactChange).toHaveBeenCalledTimes(1);
  expect(onFocusDeviceVerdichtenChange).toHaveBeenCalledTimes(1);
  expect(onFocusDevicesChange).toHaveBeenCalledTimes(1);
});

test('Clear hands the plot / visualized-devices part to onClearVisualized (M2)', () => {
  const onFocusGasChange = vi.fn();
  const onFocusFilterGasChange = vi.fn();
  const onVisualizedGasChange = vi.fn();
  const onVisualizedDevicesChange = vi.fn();
  const onClearVisualized = vi.fn();
  const onLastSeenGasChange = vi.fn();
  render(
    <FocusPanel
      {...base}
      onFocusGasChange={onFocusGasChange}
      focusFilterGas={['1/1/1']}
      onFocusFilterGasChange={onFocusFilterGasChange}
      visualizedGas={['1/1/1']}
      onVisualizedGasChange={onVisualizedGasChange}
      onVisualizedDevicesChange={onVisualizedDevicesChange}
      onClearVisualized={onClearVisualized}
      lastSeenGas={['1/1/1']}
      onLastSeenGasChange={onLastSeenGasChange}
    />,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Targets' }), { ctrlKey: true });
  // Pins, Focus-Filter and target stay with their own callbacks ...
  expect(onFocusGasChange).toHaveBeenCalledWith([]);
  expect(onFocusFilterGasChange).toHaveBeenCalledWith([]);
  expect(onLastSeenGasChange).toHaveBeenCalledWith([]);
  // ... the plot part is routed to the owner, not written through the toggle setter.
  expect(onClearVisualized).toHaveBeenCalledWith('ga');
  expect(onVisualizedGasChange).not.toHaveBeenCalled();
  expect(onVisualizedDevicesChange).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Sources' }), { ctrlKey: true });
  expect(onClearVisualized).toHaveBeenLastCalledWith('pa');
  expect(onVisualizedDevicesChange).not.toHaveBeenCalled();
});

test('ctrl-click on Focus clears source and target together', () => {
  const onFocusTabChange = vi.fn();
  const onFocusGasChange = vi.fn();
  const onFocusDevicesChange = vi.fn();
  const onFocusFilterGasChange = vi.fn();
  const onFocusFilterDevicesChange = vi.fn();
  const onLastSeenGasChange = vi.fn();
  const onLastSeenDevicesChange = vi.fn();
  const onFocusGaCompactChange = vi.fn();
  const onFocusDeviceCompactChange = vi.fn();
  const onFocusGaVerdichtenChange = vi.fn();
  const onFocusDeviceVerdichtenChange = vi.fn();
  resetTargetColors();
  setTargetColor('1.1.1', TARGET_COLORS[1]);
  setTargetColor('1/1/1', TARGET_COLORS[2]);
  setTargetColor('9/9/9', TARGET_COLORS[0]);
  render(
    <>
      <FocusPanel
        {...base}
        onFocusTabChange={onFocusTabChange}
        onFocusGasChange={onFocusGasChange}
        onFocusDevicesChange={onFocusDevicesChange}
        focusFilterGas={['1/1/1']}
        onFocusFilterGasChange={onFocusFilterGasChange}
        focusFilterDevices={['1.1.1']}
        onFocusFilterDevicesChange={onFocusFilterDevicesChange}
        lastSeenDevices={['1.1.1']}
        onLastSeenGasChange={onLastSeenGasChange}
        onLastSeenDevicesChange={onLastSeenDevicesChange}
        onFocusGaCompactChange={onFocusGaCompactChange}
        onFocusDeviceCompactChange={onFocusDeviceCompactChange}
        onFocusGaVerdichtenChange={onFocusGaVerdichtenChange}
        onFocusDeviceVerdichtenChange={onFocusDeviceVerdichtenChange}
      />
      <ColorProbe />
    </>,
  );

  fireEvent.click(screen.getByText('Focus'));
  expect(onFocusDevicesChange).not.toHaveBeenCalled();
  expect(onFocusGasChange).not.toHaveBeenCalled();

  fireEvent.click(screen.getByText('Focus'), { ctrlKey: true });
  expect(onFocusTabChange).not.toHaveBeenCalled();
  expect(onFocusDevicesChange).toHaveBeenCalledWith([]);
  expect(onFocusFilterDevicesChange).toHaveBeenCalledWith([]);
  expect(onFocusGasChange).toHaveBeenCalledWith([]);
  expect(onFocusFilterGasChange).toHaveBeenCalledWith([]);
  expect(onLastSeenDevicesChange).toHaveBeenCalledWith([]);
  expect(onLastSeenGasChange).not.toHaveBeenCalled();
  expect(onFocusDeviceCompactChange).toHaveBeenCalledWith(false);
  expect(onFocusDeviceVerdichtenChange).toHaveBeenCalledWith(false);
  expect(onFocusGaCompactChange).toHaveBeenCalledWith(false);
  expect(onFocusGaVerdichtenChange).toHaveBeenCalledWith(false);
  expect(JSON.parse(screen.getByTestId('colors').textContent!)).toEqual({
    '9/9/9': TARGET_COLORS[0],
  });
  resetTargetColors();
});

function ColorProbe() {
  const colors = useTargetColors();
  return <span data-testid="colors">{JSON.stringify(colors)}</span>;
}

test('ctrl-click on Sources or Targets clears only that side\'s colours', () => {
  resetTargetColors();
  setTargetColor('1.1.1', TARGET_COLORS[1]);
  setTargetColor('1/1/1', TARGET_COLORS[2]);
  setTargetColor('9/9/9', TARGET_COLORS[0]);
  render(
    <>
      <FocusPanel {...base} />
      <ColorProbe />
    </>,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Sources' }), { ctrlKey: true });
  expect(JSON.parse(screen.getByTestId('colors').textContent!)).toEqual({
    '1/1/1': TARGET_COLORS[2],
    '9/9/9': TARGET_COLORS[0],
  });

  fireEvent.click(screen.getByRole('button', { name: 'Targets' }), { ctrlKey: true });
  expect(JSON.parse(screen.getByTestId('colors').textContent!)).toEqual({
    '9/9/9': TARGET_COLORS[0],
  });
  resetTargetColors();
});

test('GA mode lists target addresses', () => {
  render(<FocusPanel {...base} />);
  expect(screen.getByText('1/1/1')).toBeInTheDocument();
  expect(screen.queryByText('1.1.1')).not.toBeInTheDocument();
});

const tally = (targets: Record<string, number>, sources: Record<string, number> = {}) =>
  ({ sources, targets, types: {}, directions: {}, dpts: {} });

test('each tab reads its own slice of the shared option counts', () => {
  const counts = tally({ '1/1/1': 3 }, { '1.1.1': 7 });
  const { rerender } = render(<FocusPanel {...base} counts={counts} />);
  expect(screen.getByTitle('Telegrams')).toHaveTextContent('3');
  rerender(<FocusPanel {...base} focusTab="pa" counts={counts} />);
  expect(screen.getByTitle('Telegrams')).toHaveTextContent('7');
});

test('with a buffer, badges count SP+QF-matched telegrams, not the unfiltered tally', () => {
  const counts = tally({ '1/1/1': 9 }, { '1.1.1': 9 });
  render(
    <FocusPanel
      {...base}
      counts={counts}
      telegrams={[
        { source_address: '1.1.1', target_address: '1/1/1' },
        { source_address: '1.1.1', target_address: '1/1/1' },
        { source_address: '1.1.2', target_address: '1/1/2' },
      ]}
    />,
  );
  const gaRow = document.querySelector('[data-focus-address="1/1/1"]') as HTMLElement;
  expect(gaRow.querySelector('[title="Telegrams"]')).toHaveTextContent('2');
});

test('each tab keeps its own search / Compact / Verdichten instance', () => {
  const onFocusGaSearchChange = vi.fn();
  const onFocusDeviceSearchChange = vi.fn();
  const { rerender } = render(
    <FocusPanel
      {...base}
      focusGaSearch="ga-q"
      focusGaVerdichten
      onFocusGaSearchChange={onFocusGaSearchChange}
      onFocusDeviceSearchChange={onFocusDeviceSearchChange}
    />,
  );
  expect(screen.getByRole('textbox', { name: 'Search group addresses' })).toHaveValue('ga-q');
  expect(screen.getByRole('button', { name: 'Verdichten' })).toHaveAttribute('aria-pressed', 'true');

  rerender(
    <FocusPanel
      {...base}
      focusTab="pa"
      focusGaSearch="ga-q"
      focusDeviceSearch="pa-q"
      focusDeviceCompact
      onFocusGaSearchChange={onFocusGaSearchChange}
      onFocusDeviceSearchChange={onFocusDeviceSearchChange}
    />,
  );
  expect(screen.getByRole('textbox', { name: 'Search devices' })).toHaveValue('pa-q');
  expect(screen.getByRole('button', { name: 'Verdichten' })).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByRole('button', { name: 'Compact' })).toHaveAttribute('aria-pressed', 'true');

  fireEvent.change(screen.getByRole('textbox', { name: 'Search devices' }), { target: { value: 'x' } });
  expect(onFocusDeviceSearchChange).toHaveBeenCalledWith('x');
  expect(onFocusGaSearchChange).not.toHaveBeenCalled();
});

test('a closed pane skips new counts and reads the current ones when it opens', () => {
  const { rerender } = render(<FocusPanel {...base} active={false} counts={tally({ '1/1/1': 3 })} />);
  expect(screen.getByTitle('Telegrams')).toHaveTextContent('3');

  rerender(<FocusPanel {...base} active={false} counts={tally({ '1/1/1': 4 })} />);
  expect(screen.getByTitle('Telegrams')).toHaveTextContent('3');

  rerender(<FocusPanel {...base} active counts={tally({ '1/1/1': 5 })} />);
  expect(screen.getByTitle('Telegrams')).toHaveTextContent('5');

  rerender(<FocusPanel {...base} active counts={tally({ '1/1/1': 6 })} />);
  expect(screen.getByTitle('Telegrams')).toHaveTextContent('6');
});

test('a closed pane still renders for its other props', () => {
  const { rerender } = render(<FocusPanel {...base} active={false} counts={tally({ '1/1/1': 3 })} />);
  rerender(<FocusPanel {...base} active={false} focusGaSearch="nothing" counts={tally({ '1/1/1': 3 })} />);
  expect(screen.queryByText('1/1/1')).not.toBeInTheDocument();
});

test('omitHeaderChevron hides the chevron and keeps Focus ahead of the tabs', () => {
  render(<FocusPanel {...base} omitHeaderChevron onTogglePanel={() => {}} />);
  expect(screen.queryByRole('button', { name: 'Toggle focus panel' })).not.toBeInTheDocument();
  const title = screen.getByText('Focus');
  const sources = screen.getByRole('button', { name: 'Sources' });
  expect(screen.getByRole('button', { name: 'Targets' })).toBeInTheDocument();
  expect(title.compareDocumentPosition(sources) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('without a buffer the pane lists every project address it is given', () => {
  const targets = [{ address: '1/1/1', name: 'Light' }, { address: '1/1/2', name: 'Blind' }];
  render(<FocusPanel {...base} targets={targets} />);
  expect(screen.getByText('1/1/1')).toBeInTheDocument();
  expect(screen.getByText('1/1/2')).toBeInTheDocument();
});

test('a loaded project lists every project address, not only buffer hits', () => {
  const targets = [
    { address: '1/1/1', name: 'Light' },
    { address: '1/1/2', name: 'Blind' },
  ];
  const sources = [
    { address: '1.1.1', name: 'Switch' },
    { address: '1.1.2', name: 'Sensor' },
  ];
  const telegrams = [{ source_address: '1.1.1', target_address: '1/1/1' }, { source_address: '9.9.9', target_address: '9/9/9' }];
  const { rerender } = render(
    <FocusPanel {...base} projectLoaded targets={targets} sources={sources} telegrams={telegrams} />,
  );
  expect(screen.getByText('1/1/1')).toBeInTheDocument();
  expect(screen.getByText('1/1/2')).toBeInTheDocument();
  expect(screen.getByText('9/9/9')).toBeInTheDocument();

  rerender(<FocusPanel {...base} projectLoaded focusTab="pa" targets={targets} sources={sources} telegrams={telegrams} />);
  expect(screen.getByText('1.1.1')).toBeInTheDocument();
  expect(screen.getByText('1.1.2')).toBeInTheDocument();
  expect(screen.getByText('9.9.9')).toBeInTheDocument();
});

test('a loaded project still narrows to counterparts of an opposite-side toggle', () => {
  render(
    <FocusPanel
      {...base}
      projectLoaded
      focusTab="pa"
      targets={[
        { address: '1/1/1', name: 'Light' },
        { address: '1/1/2', name: 'Blind' },
      ]}
      sources={[
        { address: '1.1.1', name: 'Switch' },
        { address: '1.1.2', name: 'Sensor' },
      ]}
      visualizedGas={['1/1/1']}
      telegrams={[
        { source_address: '1.1.1', target_address: '1/1/1' },
        { source_address: '1.1.2', target_address: '1/1/2' },
        { source_address: '8.8.8', target_address: '1/1/1' },
      ]}
    />,
  );
  expect(screen.getByText('1.1.1')).toBeInTheDocument();
  expect(screen.getByText('8.8.8')).toBeInTheDocument();
  expect(screen.queryByText('1.1.2')).not.toBeInTheDocument();
});

test('a buffer lists observed GAs even when they are not in the project', () => {
  render(
    <FocusPanel
      {...base}
      targets={[]}
      sources={[]}
      telegrams={[{ source_address: '1.1.9', target_address: '9/9/9' }]}
    />,
  );
  expect(screen.getByText('9/9/9')).toBeInTheDocument();
});

test('an active target toggle lists only counterpart sources', () => {
  const { rerender } = render(
    <FocusPanel
      {...base}
      focusTab="pa"
      visualizedGas={['1/1/1']}
      telegrams={[
        { source_address: '1.1.1', target_address: '1/1/1' },
        { source_address: '1.1.2', target_address: '1/1/2' },
      ]}
    />,
  );
  expect(screen.getByText('1.1.1')).toBeInTheDocument();
  expect(screen.queryByText('1.1.2')).not.toBeInTheDocument();

  rerender(
    <FocusPanel
      {...base}
      visualizedDevices={['1.1.1']}
      telegrams={[
        { source_address: '1.1.1', target_address: '1/1/1' },
        { source_address: '1.1.2', target_address: '1/1/2' },
      ]}
    />,
  );
  expect(screen.getByText('1/1/1')).toBeInTheDocument();
  expect(screen.queryByText('1/1/2')).not.toBeInTheDocument();
});

const FILTER_BUFFER = [
  { source_address: '1.1.1', target_address: '1/1/1' },
  { source_address: '1.1.2', target_address: '1/1/2' },
];

test('an armed source focus filter does not narrow the lists while its switch is off', () => {
  const { rerender } = render(
    <FocusPanel
      {...base}
      focusTab="pa"
      focusFilterDevices={['1.1.1']}
      sourceFocusOn={false}
      telegrams={FILTER_BUFFER}
    />,
  );
  expect(screen.getByText('1.1.1')).toBeInTheDocument();
  expect(screen.getByText('1.1.2')).toBeInTheDocument();

  rerender(
    <FocusPanel
      {...base}
      focusFilterDevices={['1.1.1']}
      sourceFocusOn={false}
      telegrams={FILTER_BUFFER}
    />,
  );
  expect(screen.getByText('1/1/1')).toBeInTheDocument();
  expect(screen.getByText('1/1/2')).toBeInTheDocument();
});

test('an active source focus filter keeps that device and only its group addresses', () => {
  const { rerender } = render(
    <FocusPanel
      {...base}
      focusTab="pa"
      focusFilterDevices={['1.1.1']}
      sourceFocusOn
      telegrams={FILTER_BUFFER}
    />,
  );
  expect(screen.getByText('1.1.1')).toBeInTheDocument();
  expect(screen.queryByText('1.1.2')).not.toBeInTheDocument();

  rerender(
    <FocusPanel
      {...base}
      focusFilterDevices={['1.1.1']}
      sourceFocusOn
      telegrams={FILTER_BUFFER}
    />,
  );
  expect(screen.getByText('1/1/1')).toBeInTheDocument();
  expect(screen.queryByText('1/1/2')).not.toBeInTheDocument();
});

test('both focus filters on list only addresses that share a telegram', () => {
  const { rerender } = render(
    <FocusPanel
      {...base}
      focusTab="pa"
      focusFilterDevices={['1.1.1']}
      focusFilterGas={['1/1/2']}
      sourceFocusOn
      targetFocusOn
      telegrams={FILTER_BUFFER}
    />,
  );
  expect(screen.queryByText('1.1.1')).not.toBeInTheDocument();
  expect(screen.queryByText('1.1.2')).not.toBeInTheDocument();

  rerender(
    <FocusPanel
      {...base}
      focusFilterDevices={['1.1.1']}
      focusFilterGas={['1/1/2']}
      sourceFocusOn
      targetFocusOn
      telegrams={FILTER_BUFFER}
    />,
  );
  expect(screen.queryByText('1/1/1')).not.toBeInTheDocument();
  expect(screen.queryByText('1/1/2')).not.toBeInTheDocument();

  rerender(
    <FocusPanel
      {...base}
      focusTab="pa"
      focusFilterDevices={['1.1.1']}
      focusFilterGas={['1/1/1']}
      sourceFocusOn
      targetFocusOn
      telegrams={FILTER_BUFFER}
    />,
  );
  expect(screen.getByText('1.1.1')).toBeInTheDocument();
  expect(screen.queryByText('1.1.2')).not.toBeInTheDocument();

  rerender(
    <FocusPanel
      {...base}
      focusFilterDevices={['1.1.1']}
      focusFilterGas={['1/1/1']}
      sourceFocusOn
      targetFocusOn
      telegrams={FILTER_BUFFER}
    />,
  );
  expect(screen.getByText('1/1/1')).toBeInTheDocument();
  expect(screen.queryByText('1/1/2')).not.toBeInTheDocument();
});
