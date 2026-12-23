import { describe, expect, it } from 'vitest';
import { STAND_IN } from '../support/sample-section';
import { SECTION_1 } from '../../src/courses/theory';
import { buildLesson, checkAnswer, choicesFor, createQuestion, familyMembers, opensAt, questionById, reviewKey, seededRandom, sheetWords, taughtIn } from '../../src/engine';
import { askFor } from '../../src/lesson/asks';

const SEEDS = Array.from({ length: 30 }, (_, i) => `seed-${i}`);

describe('a chord compared with its answers', () => {
  const question = createQuestion({ kind: 'nameChord', key: 'G', chord: '4', presentation: 'compare' });

  it('is a question of its own, heard from its root in the octave from middle C', () => {
    expect(question.id).toBe('v1:nameChord:G:4:compare');
    expect(question.notes).toEqual([60, 64, 67]);
    expect(questionById(question.id)).toEqual(question);
    expect(checkAnswer(question, '4')).toBe(true);
    expect(checkAnswer(question, '5')).toBe(false);
  });

  it('gives each tile its own chord to play, spaced as the chord itself is', () => {
    const ask = askFor({ question, choices: ['1', '4', '5'], review: false });
    expect(ask).toMatchObject({ form: 'listen', what: 'chord', voiced: [60, 64, 67], answer: '4' });
    expect(ask.form === 'listen' && ask.compare).toEqual([[67, 71, 74], [60, 64, 67], [62, 66, 69]]);
    // The tile for the right answer plays the very notes of the chord.
    expect(ask.form === 'listen' && ask.compare?.[1]).toEqual(ask.form === 'listen' && ask.voiced);
    // A chord heard alone has no tiles that play.
    const alone = askFor({ question: createQuestion({ kind: 'nameChord', key: 'G', chord: '4', presentation: 'hear' }), choices: ['1', '4', '5'], review: false });
    expect(alone.form === 'listen' && alone.compare).toBeUndefined();
  });

  it('may be asked in the lesson that teaches its chord, a lesson before the chord is heard alone', () => {
    const taught = taughtIn(STAND_IN, 'chord-4');
    expect(opensAt(STAND_IN, question)).toBe(taught);
    expect(opensAt(STAND_IN, createQuestion({ kind: 'nameChord', key: 'G', chord: '4', presentation: 'hear' }))).toBe(taught + 1);
  });

  it('is reviewed as itself, and not as the chord heard alone', () => {
    expect(reviewKey(question.id)).toBe(question.id);
    expect(familyMembers('hear:4')?.some(({ id }) => id.endsWith(':compare'))).toBe(false);
  });

  it('says on its sheet what the chord does, as a chord heard alone does', () => {
    expect(sheetWords(createQuestion({ kind: 'nameChord', key: 'C', chord: '5', presentation: 'compare' }))).toEqual(sheetWords(createQuestion({ kind: 'nameChord', key: 'C', chord: '5', presentation: 'hear' })));
  });

  it('builds nothing for a chord of four notes, and section 1 asks it of its three chords alone', () => {
    expect(() => createQuestion({ kind: 'nameChord', key: 'C', chord: '5-7', presentation: 'compare' })).toThrow(/not a triad/);
    expect(questionById('v1:nameChord:C:5-7:compare')).toBeNull();
    expect(questionById('v1:nameChord:C:5:sing')).toBeNull();
    const compared = SECTION_1.lessons.flatMap((lesson) => lesson.slots.flatMap((slot) => slot.pool)).flatMap((spec) => (spec.kind === 'nameChord' && spec.presentation === 'compare' ? [spec.chord] : []));
    expect([...new Set(compared)].sort()).toEqual(['1', '4', '5']);
  });
});

describe("a chord's low note", () => {
  const question = createQuestion({ kind: 'hearBass', key: 'G', chord: '5' });

  it('is the chord from the C below middle C, its root lowest, and then that root alone', () => {
    expect(question.id).toBe('v1:hearBass:G:5');
    expect(question.notes).toEqual([50, 54, 57]);
    expect(question.bass).toBe(50);
    expect(question.answer).toBe('5');
    expect(question.prompt).toBe('Which number is the low note?');
    expect(questionById(question.id)).toEqual(question);
    expect(createQuestion({ kind: 'hearBass', key: 'C', chord: '6m' }).answer).toBe('6');
    expect(questionById('v1:hearBass:C:9')).toBeNull();
    expect(questionById('v1:hearBass:C:5:more')).toBeNull();
  });

  it('plays the chord first and the low note after it, and shows the note on the keys', () => {
    const ask = askFor({ question, choices: ['1', '5'], review: false });
    expect(ask).toMatchObject({ form: 'listen', what: 'low note', lead: [50, 54, 57], target: [62], answer: '5', choices: [{ value: '1', name: 'G' }, { value: '5', name: 'D' }] });
    // The note that sounds alone is the chord's own lowest, not the key the keyboard shows for it.
    expect(ask.form === 'listen' && ask.voiced).toEqual([50]);
    expect(ask.form === 'listen' && ask.voiced?.[0]).toBe(ask.form === 'listen' && ask.lead?.[0]);
    expect(sheetWords(question)).toEqual([{ right: 'The low note was D, the 5.', wrong: 'The low note was D, the 5.' }]);
  });

  it('has a tile for the note each taught chord stands on, and borrows the next when one chord is taught', () => {
    const tiles = (at: number, chord: '1' | '5' | '6m' = '1') => new Set(SEEDS.map((seed) => choicesFor(STAND_IN, at, createQuestion({ kind: 'hearBass', key: 'G', chord }), seededRandom(seed))?.join()));
    // Lesson 3 teaches 1 and 5, lesson 4 the 4, and lesson 5 the 2 minor and the 6 minor. The ear waits a lesson for each, so the 4's note is a tile from lesson 5.
    expect(tiles(3)).toEqual(new Set(['1,5']));
    expect(tiles(4)).toEqual(new Set(['1,5']));
    expect(tiles(5)).toEqual(new Set(['1,4,5']));
    for (const list of tiles(5, '6m')) {
      expect(list?.split(',')).toHaveLength(4);
      expect(list).toContain('6');
    }
    expect(tiles(1)).toEqual(new Set(['1,5']));
  });

  it('is one thing to review in any key', () => {
    expect(reviewKey('v1:hearBass:G:5')).toBe('hearBass:5');
    expect(reviewKey('v1:hearBass:C:5')).toBe('hearBass:5');
    expect(familyMembers('hearBass:5')?.map(({ id }) => id)).toEqual(expect.arrayContaining(['v1:hearBass:C:5', 'v1:hearBass:G:5']));
    expect(reviewKey('v2:hearBass:G:5')).toBe('v2:hearBass:G:5');
    for (const id of ['v1:hearBass:X:5', 'v1:hearBass:C:9']) expect(reviewKey(id), id).toBe(id);
  });
});

describe("the stand-in's lesson on the 4 chord", () => {
  it('asks the new chord beside its answers, and the low note of the chords from the lesson before', () => {
    for (const seed of SEEDS.slice(0, 10)) {
      const ids = buildLesson(STAND_IN, 'stand-in-four', [], '2026-12-08', seed, [SECTION_1]).items.map((item) => item.question.id);
      expect(ids[0]).toBe('v1:nameChord:G:4:see');
      expect(ids[1]).toMatch(/^v1:nameChord:G:(1|4|5):compare$/);
      expect(ids[2]).toMatch(/^v1:hearBass:G:(1|5)$/);
    }
  });
});
