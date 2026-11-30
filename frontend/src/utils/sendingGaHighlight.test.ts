import { expect, test } from 'vitest';
import {
  associationLeafFrameStyle,
  OBSERVED_GA_LINK_FRAME,
  OBSERVED_PA_FRAME,
  SENDING_GA_FRAME,
} from './sendingGaHighlight';

test('associationLeafFrameStyle: ETS > PA dimmed > GA weaker', () => {
  expect(associationLeafFrameStyle(true, true, 'source')).toBe(SENDING_GA_FRAME);
  expect(associationLeafFrameStyle(true, true, 'target')).toBe(SENDING_GA_FRAME);
  expect(associationLeafFrameStyle(false, true, 'source')).toBe(OBSERVED_PA_FRAME);
  expect(associationLeafFrameStyle(false, true, 'target')).toBe(OBSERVED_GA_LINK_FRAME);
  expect(associationLeafFrameStyle(false, false, 'source')).toBeUndefined();
});
