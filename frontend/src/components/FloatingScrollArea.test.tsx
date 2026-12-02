import { render } from '@testing-library/react';
import { expect, test } from 'vitest';
import { FloatingScrollArea } from './FloatingScrollArea';

test('hides native bars and paints floating thumbs over content', () => {
  const { container } = render(
    <FloatingScrollArea frameStyle={{ height: 80, width: 120 }} style={{ height: 80 }}>
      <div style={{ height: 400, width: 400 }}>tall</div>
    </FloatingScrollArea>,
  );
  const port = container.querySelector('.overlay-scroll-port') as HTMLElement;
  expect(port).toBeTruthy();
  expect(port.style.overflowY).toBe('auto');
  expect(port.style.overflowX).toBe('hidden');
  expect(container.querySelector('[data-floating-scroll-frame]')).toBeTruthy();
});
