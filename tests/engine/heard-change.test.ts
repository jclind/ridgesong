import { describe, expect, it } from 'vitest';
import { STAND_IN } from '../support/sample-section';
import { answerMode, checkAnswer, choicesFor, createQuestion, isListening, questionById, reviewKey, seededRandom, sheetWords, skillOfQuestion, taughtIn } from '../../src/engine';
import type { ChordNumber, QuestionSpec } from '../../src/engine';
import { askFor } from '../../src/lesson/asks';

const SEEDS = Array.from({ length: 30 }, (_, i) => `seed-${i}`);
const fails = (spec: QuestionSpec) => expect(() => createQuestion(spec)).toThrow();

describe('a change heard with one chord left out', () => {
  const question = createQuestion({ kind: 'fillChange', key: 'C', steps: ['1', '4', '5', '1'], missing: 2 });

  it('is named by its key, its chords, and the place left out, counting from 0', () => {
    expect(question.id).toBe('v1:fillChange:C:1-4-5-1:2');
    expect(question.answer).toBe('5');
    expect(questionById(question.id)).toEqual(question);
    expect(questionById('v1:fillChange:G:1-5-1:1')?.answer).toBe('5');
  });

  it('sounds each chord from its root, close, from the C below middle C', () => {
    expect(question.chords).toEqual([[48, 52, 55], [53, 57, 60], [55, 59, 62], [48, 52, 55]]);
    expect(createQuestion({ kind: 'fillChange', key: 'G', steps: ['1', '4', '1'], missing: 1 }).chords).toEqual([[55, 59, 62], [48, 52, 55], [55, 59, 62]]);
  });

  it('is answered with one label, by ear', () => {
    expect(answerMode(question)).toBe('label');
    expect(isListening(question)).toBe(true);
    expect(skillOfQuestion(question)).toBe('hearChord');
    expect(checkAnswer(question, '5')).toBe(true);
    expect(checkAnswer(question, '4')).toBe(false);
    expect(checkAnswer(question, ['5'])).toBe(false);
  });

  it('holds three or four chords of three notes, and names a place it has', () => {
    fails({ kind: 'fillChange', key: 'C', steps: ['1', '5'], missing: 0 });
    fails({ kind: 'fillChange', key: 'C', steps: ['1', '4', '5', '1', '4'], missing: 0 });
    fails({ kind: 'fillChange', key: 'C', steps: ['1', '4', '5'], missing: 3 });
    fails({ kind: 'fillChange', key: 'C', steps: ['1', '4', '5'], missing: -1 });
    fails({ kind: 'fillChange', key: 'C', steps: ['1', '4', '5'], missing: 0.5 });
    fails({ kind: 'fillChange', key: 'C', steps: ['1', '9' as ChordNumber, '5'], missing: 0 });
    for (const id of ['v1:fillChange:C:1-4-5-1', 'v1:fillChange:C:1-4-5-1:4', 'v1:fillChange:C:1-4-5-1:02', 'v1:fillChange:X:1-4-5-1:2', 'v1:fillChange:C:1--5:1', 'v2:fillChange:C:1-4-5-1:2']) expect(questionById(id), id).toBeNull();
  });

  it('says what the missing chord does, as a chord heard alone does', () => {
    expect(sheetWords(question)).toEqual([{ right: 'G, B, D pulls back toward home.', wrong: "It's 5. G, B, D pulls back toward home." }]);
  });

  it('is reviewed as itself', () => {
    expect(reviewKey(question.id)).toBe(question.id);
  });

  it('shows every number but the one to name, and has no chords before it to set the key', () => {
    const ask = askFor({ question, choices: ['1', '4', '5'], review: false });
    expect(ask).toMatchObject({ form: 'change', shown: ['1', '4', null, '1'], answer: ['1', '4', '5', '1'], cadence: [], cadenceLabels: [] });
    expect(ask.form === 'change' && ask.chords).toEqual(question.chords);
  });

  it('has tiles for taught chords only', () => {
    const inG = createQuestion({ kind: 'fillChange', key: 'G', steps: ['1', '4', '5', '1'], missing: 1 });
    const at = taughtIn(STAND_IN, 'chord-4');
    for (const seed of SEEDS) expect(choicesFor(STAND_IN, at, inG, seededRandom(seed))).toEqual(['1', '4', '5']);
  });
});

describe('four chords to name by ear', () => {
  const question = createQuestion({ kind: 'pickChange', key: 'C', steps: ['1', '5', '6m', '4'] });

  it('is named by its key and its chords', () => {
    expect(question.id).toBe('v1:pickChange:C:1-5-6m-4');
    expect(question.answer).toEqual(['1', '5', '6m', '4']);
    expect(questionById(question.id)).toEqual(question);
    expect(question.chords).toEqual([[48, 52, 55], [55, 59, 62], [57, 60, 64], [53, 57, 60]]);
    expect(question.cadence).toHaveLength(4);
  });

  it('is answered with a label for each chord, and is right only when every one is', () => {
    expect(answerMode(question)).toBe('labels');
    expect(isListening(question)).toBe(true);
    expect(skillOfQuestion(question)).toBe('hearChord');
    expect(checkAnswer(question, ['1', '5', '6m', '4'])).toBe(true);
    expect(checkAnswer(question, ['1', '5', '4', '6m'])).toBe(false);
    expect(checkAnswer(question, ['1', '5', '6m'])).toBe(false);
    expect(checkAnswer(question, ['1', '5', '6m', '4', '1'])).toBe(false);
    expect(checkAnswer(question, '1')).toBe(false);
  });

  it('holds exactly four chords of three notes', () => {
    fails({ kind: 'pickChange', key: 'C', steps: ['1', '4', '5'] });
    fails({ kind: 'pickChange', key: 'C', steps: ['1', '4', '5', '1', '4'] });
    fails({ kind: 'pickChange', key: 'C', steps: ['1', '4', '9' as ChordNumber, '1'] });
    for (const id of ['v1:pickChange:C:1-4-5', 'v1:pickChange:C:1-4-5-1:9', 'v1:pickChange:X:1-4-5-1', 'v2:pickChange:C:1-4-5-1']) expect(questionById(id), id).toBeNull();
  });

  it('can show some of its numbers and ask for the rest, as the step before naming all four', () => {
    const two = createQuestion({ kind: 'pickChange', key: 'C', steps: ['1', '4', '5', '1'], given: [0, 3] });
    expect(two).toMatchObject({ id: 'v1:pickChange:C:1-4-5-1:0.3', prompt: 'Name the missing chords', given: [0, 3], answer: ['1', '4', '5', '1'] });
    expect(questionById(two.id)).toEqual(two);
    expect(isListening(two)).toBe(true);
    // It is its own thing to review, apart from the change named whole.
    expect(reviewKey(two.id)).toBe(two.id);
    expect(createQuestion({ kind: 'pickChange', key: 'C', steps: ['1', '4', '5', '1'] }).id).toBe('v1:pickChange:C:1-4-5-1');
    // Places go up, each is one of the four, and at least two are left to name.
    for (const given of [[], [3, 0], [0, 0], [4], [0, 1, 2], [0.5]]) fails({ kind: 'pickChange', key: 'C', steps: ['1', '4', '5', '1'], given });
    for (const id of ['v1:pickChange:C:1-4-5-1:3.0', 'v1:pickChange:C:1-4-5-1:0.1.2', 'v1:pickChange:C:1-4-5-1:x']) expect(questionById(id), id).toBeNull();
  });

  it('has one set of tiles for all four places: its own chords, and other taught chords up to four', () => {
    const inG = createQuestion({ kind: 'pickChange', key: 'G', steps: ['1', '5', '4', '1'] });
    const majors = taughtIn(STAND_IN, 'chord-4');
    const minors = taughtIn(STAND_IN, 'chord-6m');
    for (const seed of SEEDS) {
      expect(choicesFor(STAND_IN, majors, inG, seededRandom(seed))).toEqual(['1', '4', '5']);
      const later = choicesFor(STAND_IN, minors, inG, seededRandom(seed)) ?? [];
      expect(later).toHaveLength(4);
      for (const own of ['1', '4', '5']) expect(later).toContain(own);
    }
    // A change's own chords are always there, taught or not.
    const loop = createQuestion({ kind: 'pickChange', key: 'G', steps: ['1', '5', '6m', '4'] });
    expect(choicesFor(STAND_IN, majors, loop, seededRandom('a'))).toEqual(['1', '4', '5', '6m']);
  });

  it('shows no number, and sets the key before it', () => {
    const ask = askFor({ question, choices: ['1', '4', '5', '6m'], review: false });
    expect(ask).toMatchObject({ form: 'change', shown: [null, null, null, null], answer: ['1', '5', '6m', '4'], cadenceLabels: ['1', '4', '5', '1'] });
    expect(ask.form === 'change' && ask.cadence).toHaveLength(4);
  });

  it('says what the change does on its sheet, and is reviewed as itself', () => {
    expect(sheetWords(question)).toEqual([{ right: 'Home, the pull back, a darker turn, then away.', wrong: 'Home, the pull back, a darker turn, then away.' }]);
    // A change with a chord that has no word of its own is named by its numbers.
    expect(sheetWords(createQuestion({ kind: 'pickChange', key: 'C', steps: ['1', '2m', '5', '1'] }))[0]?.right).toBe("That's 1, 2m, 5, 1.");
    expect(reviewKey(question.id)).toBe(question.id);
  });
});
