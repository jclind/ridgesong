import { describe, expect, it } from 'vitest';
import { ALL_KEYS, DEGREES, createQuestion, diatonicChords, sheetWords } from '../../src/engine';
import type { QuestionSpec } from '../../src/engine';
import { SECTION_1 } from '../../src/courses/theory';

const words = (spec: QuestionSpec) => sheetWords(createQuestion(spec));
const one = (spec: QuestionSpec) => words(spec)[0];
const both = (line: string) => ({ right: line, wrong: line });

describe('the sheet says where a note is', () => {
  it('home is named as home, right or wrong', () => {
    expect(one({ kind: 'findHome', key: 'C' })).toEqual(both('C is home, the 1.'));
    expect(one({ kind: 'findNote', key: 'C', degree: 1 })).toEqual(both('C is home, the 1.'));
  });
  it('a note found or named is counted up to, in one line for both answers', () => {
    expect(one({ kind: 'findNote', key: 'C', degree: 2 })).toEqual(both('Count up from C. D is 2.'));
    expect(one({ kind: 'nameNote', key: 'C', degree: 7 })).toEqual(both('Count up from C. B is 7.'));
  });
  it('a note heard is named as heard, with no counting', () => {
    expect(one({ kind: 'hearNote', key: 'C', degree: 3 })).toEqual(both('That was E, the 3.'));
    expect(one({ kind: 'hearNote', key: 'C', degree: 1 })).toEqual(both('That was C, home.'));
  });
});

describe('the sheet says what a chord is', () => {
  it('a chord shown, or one under a tune, is its letters and its number', () => {
    expect(one({ kind: 'nameChord', key: 'C', chord: '1', presentation: 'see' })).toEqual(both('C, E, G is the 1 chord.'));
    expect(one({ kind: 'nameChord', key: 'C', chord: '2m', presentation: 'see' })).toEqual(both('D, F, A is the 2m chord.'));
    const stop = SECTION_1.testOnly[0];
    if (!stop) throw new Error('No tune question');
    expect(one(stop)).toEqual(both('C, E, G is the 1 chord.'));
  });
  it('a major chord heard says where it pulls, and a wrong answer hears its number first', () => {
    const heard = (chord: '1' | '4' | '5' | '6m') => one({ kind: 'nameChord', key: 'C', chord, presentation: 'hear' });
    expect(heard('1')).toEqual({ right: 'C, E, G sounds like home.', wrong: "It's 1. C, E, G sounds like home." });
    expect(heard('4')).toEqual({ right: 'F, A, C leans away from home.', wrong: "It's 4. F, A, C leans away from home." });
    expect(heard('5')).toEqual({ right: 'G, B, D pulls back toward home.', wrong: "It's 5. G, B, D pulls back toward home." });
    expect(heard('6m')).toEqual(both('A, C, E is the 6m chord.'));
  });
  it('a chord built on white keys alone is every other note', () => {
    expect(one({ kind: 'spellChord', key: 'C', chord: '5' })).toEqual({ right: 'Every other note, starting on G.', wrong: 'G, B, D. Every other note from G.' });
  });
  it('a chord built in a key with a black key names that scale, since every other white key is a different chord', () => {
    expect(one({ kind: 'spellChord', key: 'G', chord: '5' })).toEqual({ right: 'Every other note of the G scale, starting on D.', wrong: 'D, F#, A. Every other note of the G scale from D.' });
    expect(one({ kind: 'spellChord', key: 'G', chord: '1' })?.right).toBe('Every other note of the G scale, starting on G.');
  });
  it('a chord in two keys has one line for each key', () => {
    expect(words({ kind: 'transposeChord', sourceKey: 'C', targetKey: 'G', degree: 5 })).toEqual([both('In C the 5 chord is G, B, D.'), both('In G the 5 chord is D, F#, A.')]);
  });
  it('a change has a line for each chord', () => {
    expect(words({ kind: 'followChange', key: 'C', steps: ['1', '4'] })).toEqual([{ right: 'C, E, G is the 1 chord.', wrong: "It's C, E, G." }, { right: 'F, A, C is the 4 chord.', wrong: "It's F, A, C." }]);
  });
});

describe('every line the sheet can show', () => {
  const specs: QuestionSpec[] = ALL_KEYS.flatMap((key): QuestionSpec[] => [
    { kind: 'findHome', key },
    ...diatonicChords(key).flatMap((chord): QuestionSpec[] => [{ kind: 'spellChord', key, chord: chord.number }, { kind: 'nameChord', key, chord: chord.number, presentation: 'hear' }, { kind: 'nameChord', key, chord: chord.number, presentation: 'see' }]),
    ...DEGREES.flatMap((degree): QuestionSpec[] => [{ kind: 'findNote', key, degree }, { kind: 'nameNote', key, degree }, { kind: 'hearNote', key, degree }]),
  ]);
  it('is a sentence with no colon and no dash in it', () => {
    for (const spec of specs) {
      for (const { right, wrong } of words(spec)) {
        for (const line of [right, wrong]) expect(line, JSON.stringify(spec)).toMatch(/^[A-Z][^:—–]*\.$/);
      }
    }
  });
  it('never calls a chord every other note without naming the scale when the key has a black key', () => {
    for (const key of ALL_KEYS) {
      const { right } = one({ kind: 'spellChord', key, chord: diatonicChords(key)[0]?.number ?? '1' }) ?? { right: '' };
      const named = right.includes('scale');
      expect(named, key).toBe(!['C', 'Am'].includes(key));
    }
  });
});
