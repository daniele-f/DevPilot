import { describe, expect, it } from 'vitest';
import { collapsedRemainingPercent } from './codex-stats';

describe('collapsedRemainingPercent', () => {
  it('displays whole-number percentages and caps 100 at 99', () => {
    expect(collapsedRemainingPercent(42.8)).toBe(42);
    expect(collapsedRemainingPercent(100)).toBe(99);
  });
});
