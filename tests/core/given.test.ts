import { describe, expect, it } from 'vitest';
import { givenOf } from '../../src/core/events';
import type { AnswerEvent } from '../../src/core/events';

const answer = (given: unknown): AnswerEvent => ({ id: 'a', day: '2026-12-12', at: 0, type: 'answer', run: { kind: 'review', id: 'r' }, questionId: 'v1:findHome:C', correct: true, ...(given === undefined ? {} : { given }) }) as unknown as AnswerEvent;

describe('what an answer says was given', () => {
  it('reads a tile or name, and keys for each chord', () => {
    expect(givenOf(answer({ label: '5' }))).toEqual({ label: '5' });
    expect(givenOf(answer({ keys: [[60, 64, 67], [65, 69, 72]] }))).toEqual({ keys: [[60, 64, 67], [65, 69, 72]] });
    expect(givenOf(answer({ labels: ['1', '5', '6m', '4'] }))).toEqual({ labels: ['1', '5', '6m', '4'] });
  });

  it('is null for an answer saved before there was a given, and for a shape this build cannot read', () => {
    expect(givenOf(answer(undefined))).toBeNull();
    for (const odd of [null, 'C', 5, { label: 5 }, { keys: [60, 64] }, { keys: [[60.5]] }, { notes: [[60]] }, { labels: '1' }, { labels: [1, 5] }]) expect(givenOf(answer(odd))).toBeNull();
  });
});
