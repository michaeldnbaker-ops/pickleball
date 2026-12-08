import { describe, it, expect } from 'vitest';
import { canFinish, requestCanFinish } from './host';

describe('who can finish', () => {
  it('lets the phone checked in as the named starter finish', () => {
    expect(canFinish('jeff', 'jeff', false)).toBe(true);
    expect(requestCanFinish('jeff', 'jeff', false)).toBe(true);
  });
  it('lets the start phone finish when it never tapped the starter’s name', () => {
    expect(canFinish('jeff', '', true)).toBe(true);
    expect(requestCanFinish('jeff', 'organizer', true)).toBe(true);
    expect(requestCanFinish('jeff', '', true)).toBe(true);
  });
  it('does not let another player, or a phone that did not start it, finish', () => {
    expect(canFinish('jeff', 'michael', true)).toBe(false);
    expect(requestCanFinish('jeff', 'michael', true)).toBe(false);
    expect(canFinish('jeff', '', false)).toBe(false);
    expect(requestCanFinish('jeff', 'organizer', false)).toBe(false);
  });
  it('keeps an organizer-started game on the phone that tapped Start', () => {
    expect(canFinish('organizer', '', true)).toBe(true);
    expect(canFinish('organizer', 'jeff', true)).toBe(true);
    expect(canFinish(undefined, '', true)).toBe(true);
    expect(canFinish('organizer', '', false)).toBe(false);
  });
});
