import { describe, expect, it } from 'vitest';
import { isQuestionId, parseQuestionId, questionId } from '../../src/core/question-id';

describe('question IDs', () => {
  it('builds the IDs the engine already writes', () => {
    expect(questionId('spellChord', 'C', '1')).toBe('v1:spellChord:C:1');
    expect(questionId('nameChord', 'F#m', '7-m7b5', 'hear')).toBe('v1:nameChord:F#m:7-m7b5:hear');
    expect(questionId('findHome', 'Bb')).toBe('v1:findHome:Bb');
    expect(questionId('transposeChord', 'C', 'G', 5)).toBe('v1:transposeChord:C:G:5');
  });

  it('splits an ID back into what built it', () => {
    expect(parseQuestionId('v1:nameChord:F#m:7-m7b5:hear')).toEqual({ version: 1, kind: 'nameChord', parts: ['F#m', '7-m7b5', 'hear'] });
    expect(parseQuestionId('v1:warmup')).toEqual({ version: 1, kind: 'warmup', parts: [] });
    const id = questionId('transposeChord', 'Eb', 'F#m', 7);
    const parsed = parseQuestionId(id);
    expect(parsed && questionId(parsed.kind, ...parsed.parts)).toBe(id);
  });

  it('reads a later version without knowing what it means', () => {
    expect(parseQuestionId('v2:spellChord:C:1')).toEqual({ version: 2, kind: 'spellChord', parts: ['C', '1'] });
    expect(isQuestionId('v12:hearNote:C:5')).toBe(true);
  });

  it('returns null for text that is not an ID, and never throws', () => {
    for (const text of ['', 'v1', 'v1:', 'spellChord:C:1', 'v0:spellChord:C', 'v01:spellChord:C', 'V1:spellChord:C', 'v1:SpellChord:C', 'v1:spell-chord:C', 'v1:spellChord::1', 'v1:spellChord:C:', 'v1:spellChord:C 1', 'v1:spellChord:C/1', 'v1:spellChord:.C']) {
      expect(parseQuestionId(text), text).toBeNull();
      expect(isQuestionId(text), text).toBe(false);
    }
    expect(isQuestionId(7)).toBe(false);
    expect(isQuestionId(null)).toBe(false);
  });

  it('refuses to build an ID that would not parse', () => {
    expect(() => questionId('Spell', 'C')).toThrow();
    expect(() => questionId('spellChord', 'C:1')).toThrow();
    expect(() => questionId('spellChord', '')).toThrow();
    expect(() => questionId('spellChord', 'C major')).toThrow();
  });
});
