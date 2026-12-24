/**
 * A tune's second set of chords: the same melody over other chords, so a question about the
 * chord under a word can't be answered from the word alone.
 */
import { describe, expect, it } from 'vitest';
import { THEORY } from '../../src/courses';
import { SECTION_3, SECTION_4 } from '../../src/courses/theory';
import { TUNES, askableStops, chordUnder, courseProblems, createQuestion, isListening, questionById, reviewKey, sectionProblems, sheetWords, skillOfQuestion, stopBeats } from '../../src/engine';
import type { QuestionSpec, Tune } from '../../src/engine';
import { askFor } from '../../src/lesson/asks';

const WITH_TWO = ['auld-lang-syne', 'loch-lomond', 'come-thou-fount'] as const;

describe('a tune with a second set of chords', () => {
  it('is three of the tunes: the two section 4 asks about in a lesson, and its own', () => {
    expect(Object.entries(TUNES).filter(([, tune]) => 'second' in tune).map(([id]) => id).sort()).toEqual([...WITH_TWO].sort());
  });

  it('has a chord of the second set that fits the note sung on every beat a chord starts', () => {
    // A chord's notes, as scale positions from home: the 1 is 0, 2, and 4.
    const TONES: Record<string, readonly number[]> = { '1': [0, 2, 4], '4': [3, 5, 0], '5': [4, 6, 1], '6m': [5, 0, 2] };
    for (const id of WITH_TWO) {
      const tune: Tune = TUNES[id];
      const starts = stopBeats(tune);
      for (const set of [tune.chords, tune.second ?? []]) {
        for (const change of set) {
          const at = starts.indexOf(change.beat);
          expect(at, `${id} has no note on beat ${change.beat}`).toBeGreaterThanOrEqual(0);
          const sung = (((tune.stops[at]?.position ?? 0) % 7) + 7) % 7;
          expect(TONES[change.chord], `${id}: the ${change.chord} on beat ${change.beat}`).toContain(sung);
        }
      }
    }
  });

  it('differs from the first under some words and not under others, and ends where the tune does or on the 5', () => {
    for (const id of WITH_TWO) {
      const tune: Tune = TUNES[id];
      const words = askableStops(tune);
      expect(askableStops(tune, true)).toEqual(words);
      const other = words.filter((stop) => chordUnder(tune, stop) !== chordUnder(tune, stop, true));
      expect(other.length, id).toBeGreaterThanOrEqual(4);
      expect(other.length, id).toBeLessThan(words.length);
      expect(['1', '5'], id).toContain(tune.second?.at(-1)?.chord);
    }
  });
});

describe('the chord under a word over the second set', () => {
  const own = createQuestion({ kind: 'tuneChord', key: 'D', tune: 'come-thou-fount', stop: 10 });
  const second = createQuestion({ kind: 'tuneChord', key: 'D', tune: 'come-thou-fount', stop: 10, second: true });

  it('is a question of its own, with its own ID and its own answer, and the same words', () => {
    expect(own).toMatchObject({ id: 'v1:tuneChord:D:come-thou-fount:10', syllable: 'heart', answer: '4' });
    expect(own.second).toBeUndefined();
    expect(second).toMatchObject({ id: 'v1:tuneChord:D:come-thou-fount:10:second', syllable: 'heart', answer: '6m', second: true });
    expect(second.prompt).toBe(own.prompt);
    expect(isListening(second)).toBe(true);
    expect(skillOfQuestion(second)).toBe('tune');
    // The two are one thing to review, in the family the own-set question's ID names, so a due one can come back over the other set.
    expect(reviewKey(second.id)).toBe(own.id);
    expect(reviewKey(own.id)).toBe(own.id);
  });

  it('says on a miss that the tune was over its other chords, since the learner may have answered with the chord they know under the word', () => {
    expect(sheetWords(second)).toEqual([{ right: 'B, D, F# is the 6m chord.', wrong: 'B, D, F# is the 6m chord. The tune was over its other chords this time.' }]);
    expect(sheetWords(own)).toEqual([{ right: 'G, B, D is the 4 chord.', wrong: 'G, B, D is the 4 chord.' }]);
  });

  it('is built again from its ID, and an ID that names no such question is not', () => {
    expect(questionById(second.id)).toEqual(second);
    expect(questionById(own.id)).toEqual(own);
    for (const id of ['v1:tuneChord:D:come-thou-fount:10:third', 'v1:tuneChord:D:come-thou-fount:10:second:x', 'v1:tuneChord:C:amazing-grace:6:second', 'v1:tuneChord:D:come-thou-fount:0:second', 'v2:tuneChord:D:come-thou-fount:10:second']) expect(questionById(id), id).toBeNull();
  });

  it('can only be asked of a tune that has one', () => {
    expect(() => createQuestion({ kind: 'tuneChord', key: 'C', tune: 'amazing-grace', stop: 6, second: true })).toThrow(/one set of chords/);
    expect(() => createQuestion({ kind: 'tuneChord', key: 'D', tune: 'come-thou-fount', stop: 10, second: false } as unknown as QuestionSpec)).toThrow();
  });

  it('plays the tune over the second set, in the key the question asks in, and a question over the first set plays as it did', () => {
    const tiles = ['1', '4', '5', '6m'];
    const played = (spec: QuestionSpec) => {
      const ask = askFor({ question: createQuestion(spec), choices: tiles, review: false }, { section: SECTION_4, course: THEORY });
      if (ask.form !== 'tune') throw new Error('not a question about a tune');
      return ask;
    };
    // Section 4's own tune, in its own key.
    expect(played({ kind: 'tuneChord', key: 'D', tune: 'come-thou-fount', stop: 10 }).tune.chords).toEqual(SECTION_4.card.chords);
    expect(played({ kind: 'tuneChord', key: 'D', tune: 'come-thou-fount', stop: 10, second: true }).tune.chords).toEqual(SECTION_4.card.second);
    // Section 3's tune and its lesson's tune, each a fourth down from G.
    const down = (chords: typeof SECTION_3.card.chords | undefined) => chords?.map(({ beat, notes }) => ({ beat, notes: notes.map((midi) => midi - 5) }));
    expect(played({ kind: 'tuneChord', key: 'D', tune: 'auld-lang-syne', stop: 9 }).tune.chords).toEqual(down(SECTION_3.card.chords));
    expect(played({ kind: 'tuneChord', key: 'D', tune: 'auld-lang-syne', stop: 9, second: true })).toMatchObject({ answer: '4', tune: { chords: down(SECTION_3.card.second) } });
    const [lomond] = THEORY.tunes ?? [];
    expect(played({ kind: 'tuneChord', key: 'D', tune: 'loch-lomond', stop: 20 })).toMatchObject({ answer: '1', tune: { chords: down(lomond?.chords) } });
    expect(played({ kind: 'tuneChord', key: 'D', tune: 'loch-lomond', stop: 20, second: true })).toMatchObject({ answer: '5', tune: { chords: down(lomond?.second) } });
    // The melody is the same either way.
    expect(played({ kind: 'tuneChord', key: 'D', tune: 'loch-lomond', stop: 20, second: true }).tune.notes).toEqual(played({ kind: 'tuneChord', key: 'D', tune: 'loch-lomond', stop: 20 }).tune.notes);
  });

  it('is asked by no lesson and no test of sections 1 to 3', () => {
    for (const section of THEORY.sections.slice(0, 3)) {
      const specs = [...section.lessons.flatMap((lesson) => lesson.slots.flatMap((slot) => slot.pool)), ...section.testOnly];
      expect(specs.some((spec) => spec.kind === 'tuneChord' && spec.second), section.id).toBe(false);
    }
  });
});

describe('the data check, for a second set', () => {
  it('names a card with no second set for a tune that has one, a chord out of order, and the wrong chord under a word', () => {
    const { second, ...plain } = SECTION_4.card;
    if (!second) throw new Error("section 4's card has no second set");
    expect(sectionProblems({ ...SECTION_4, card: plain }).join('\n')).toMatch(/Section key-of-d's card and its tune don't both have a second set of chords/);
    expect(sectionProblems({ ...SECTION_4, card: { ...SECTION_4.card, second: [...second].reverse() } }).join('\n')).toMatch(/has a chord of its second set out of order/);
    // The 6m under "heart" plays the 4.
    const wrong = second.map((chord) => (chord.beat === 7 ? { beat: 7, notes: [43, 50, 55, 59] } : chord));
    expect(sectionProblems({ ...SECTION_4, card: { ...SECTION_4.card, second: wrong } })).toEqual(["Section key-of-d's card doesn't play the 6m chord under its tune's note 10, in its second set of chords."]);
  });

  it('holds a lesson tune to the same', () => {
    const [lomond] = THEORY.tunes ?? [];
    if (!lomond?.second) throw new Error('the lesson tune has no second set');
    const { second, ...plain } = lomond;
    expect(courseProblems({ ...THEORY, tunes: [plain] }).join('\n')).toMatch(/The lesson tune loch-lomond and its tune don't both have a second set of chords/);
    expect(courseProblems({ ...THEORY, tunes: [{ ...lomond, second: second.map((chord) => (chord.beat === 15 ? { beat: 15, notes: [43, 50, 55, 59] } : chord)) }] })).toEqual(["The lesson tune loch-lomond doesn't play the 5 chord under its tune's note 20, in its second set of chords."]);
  });
});
