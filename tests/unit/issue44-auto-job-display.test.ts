// PR #47 follow-up: the autoJobAuto checkbox display must match showAutoJob() runtime behaviour.
import { describe, it, expect } from 'vitest';
import { jobAutoShown } from '../../src/ui/logic/auto-job.ts';

describe('autoJobAuto checkbox display', () => {
  it('unset + toolbar auto-choice on → shown checked (offers are auto-handled)', () => {
    expect(jobAutoShown(undefined, true)).toBe(true);
  });
  it('unset + auto-choice off → unchecked (proposal waits for the player)', () => {
    expect(jobAutoShown(undefined, false)).toBe(false);
  });
  it("explicit 'off' stays unchecked even with auto-choice on", () => {
    expect(jobAutoShown('off', true)).toBe(false);
    expect(jobAutoShown('off', false)).toBe(false);
  });
  it("explicit 'on' stays checked regardless of auto-choice", () => {
    expect(jobAutoShown('on', true)).toBe(true);
    expect(jobAutoShown('on', false)).toBe(true);
  });
});
