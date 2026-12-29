import { describe, expect, it } from 'vitest';
import { leaveSays } from '../../src/lesson/leave';

describe('what the sheet says leaving costs', () => {
  it('a lesson and a checkpoint start over, with the count once three questions or fewer are left', () => {
    for (const what of ['lesson', 'checkpoint'] as const) {
      expect(leaveSays({ what, left: 4 })).toEqual(["If you leave, you'll start over."]);
      expect(leaveSays({ what, left: 3 })).toEqual(['Only 3 questions to go.', "If you leave, you'll start over."]);
      expect(leaveSays({ what, left: 1 })).toEqual(['Only 1 question to go.', "If you leave, you'll start over."]);
    }
  });

  it('a mastery test keeps its place that day, so it never says start over', () => {
    for (const left of [11, 1]) expect(leaveSays({ what: 'test', left })).toEqual(['You can come back to it until midnight.']);
  });
});
