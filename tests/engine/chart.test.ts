import { describe, expect, it } from 'vitest';
import { STAND_IN } from '../../src/courses/theory/stand-in';
import { ALL_KEYS, answerMode, checkAnswer, choiceName, choicesFor, createQuestion, isListening, questionById, reviewKey, seededRandom, sheetWords, skillOfQuestion, taughtIn } from '../../src/engine';
import type { ChordNumber, Key, QuestionSpec } from '../../src/engine';
import { askFor } from '../../src/lesson/asks';

const SEEDS = Array.from({ length: 30 }, (_, i) => `seed-${i}`);
const fails = (spec: QuestionSpec) => expect(() => createQuestion(spec)).toThrow();

describe('a chart to read', () => {
  const question = createQuestion({ kind: 'readChart', key: 'C', steps: ['1', '4', '5', '1'], bar: 2 });

  it('is named by its key, its chords, and the bar asked about, counting from 0', () => {
    expect(question.id).toBe('v1:readChart:C:1-4-5-1:2');
    expect(question.answer).toBe('5');
    expect(questionById(question.id)).toEqual(question);
    expect(questionById('v1:readChart:G:1-6m-4-5:1')?.answer).toBe('6m');
  });

  it('writes each bar as its chord is named, and sounds each from its root', () => {
    expect(question.names).toEqual(['C', 'F', 'G', 'C']);
    expect(createQuestion({ kind: 'readChart', key: 'G', steps: ['1', '6m', '4', '5'], bar: 0 }).names).toEqual(['G', 'Em', 'C', 'D']);
    expect(question.chords).toEqual([[48, 52, 55], [53, 57, 60], [55, 59, 62], [48, 52, 55]]);
  });

  it('is answered with one label, by sight', () => {
    expect(answerMode(question)).toBe('label');
    expect(isListening(question)).toBe(false);
    expect(skillOfQuestion(question)).toBe('name');
    expect(checkAnswer(question, '5')).toBe(true);
    expect(checkAnswer(question, '4')).toBe(false);
    expect(checkAnswer(question, ['5'])).toBe(false);
  });

  it('holds four bars of three-note chords, and asks about a bar it has', () => {
    fails({ kind: 'readChart', key: 'C', steps: ['1', '4', '5'], bar: 0 });
    fails({ kind: 'readChart', key: 'C', steps: ['1', '4', '5', '1', '4'], bar: 0 });
    fails({ kind: 'readChart', key: 'C', steps: ['1', '4', '5', '1'], bar: 4 });
    fails({ kind: 'readChart', key: 'C', steps: ['1', '4', '5', '1'], bar: -1 });
    fails({ kind: 'readChart', key: 'C', steps: ['1', '4', '5', '1'], bar: 0.5 });
    fails({ kind: 'readChart', key: 'C', steps: ['1', '9' as ChordNumber, '5', '1'], bar: 0 });
    for (const id of ['v1:readChart:C:1-4-5-1', 'v1:readChart:C:1-4-5-1:4', 'v1:readChart:C:1-4-5-1:02', 'v1:readChart:X:1-4-5-1:2', 'v1:readChart:C:1--5-1:1', 'v1:readChart:C:1-4-5:1', 'v2:readChart:C:1-4-5-1:2']) expect(questionById(id), id).toBeNull();
  });

  it('says which chord the bar holds, and is reviewed as itself', () => {
    expect(sheetWords(question)).toEqual([{ right: 'G is the 5 chord in C.', wrong: "It's 5. G is the 5 chord in C." }]);
    expect(sheetWords(createQuestion({ kind: 'readChart', key: 'C', steps: ['1', '6m', '4', '5'], bar: 1 }))[0]?.right).toBe('Am is the 6m chord in C.');
    expect(reviewKey(question.id)).toBe(question.id);
  });

  it('has tiles for taught chords only, each with its chord name', () => {
    const inG = createQuestion({ kind: 'readChart', key: 'G', steps: ['1', '4', '5', '1'], bar: 1 });
    const at = taughtIn(STAND_IN, 'chord-4');
    for (const seed of SEEDS) expect(choicesFor(STAND_IN, at, inG, seededRandom(seed))).toEqual(['1', '4', '5']);
    expect(choiceName(inG, '4')).toBe('C');
  });

  it('shows the chart with one bar asked about, and every bar numbered for after Check', () => {
    const ask = askFor({ question, choices: ['1', '4', '5'], review: false });
    expect(ask).toMatchObject({ form: 'chart', key: 'C', bars: ['C', 'F', 'G', 'C'], numbers: ['1', '4', '5', '1'], asked: 2, answer: ['5'] });
    expect(ask.form === 'chart' && ask.chords).toEqual(question.chords);
    expect(ask.form === 'chart' && ask.into).toBeUndefined();
  });
});

describe('a chart to move', () => {
  const question = createQuestion({ kind: 'moveChart', sourceKey: 'C', targetKey: 'G', steps: ['1', '6m', '4', '5'] });

  it('is named by its two keys and its chords', () => {
    expect(question.id).toBe('v1:moveChart:C:G:1-6m-4-5');
    expect(question.prompt).toBe('Move this chart to G');
    expect(questionById(question.id)).toEqual(question);
  });

  it('is written in the first key, and answered with each chord by name in the second', () => {
    expect(question.names).toEqual(['C', 'Am', 'F', 'G']);
    expect(question.answer).toEqual(['G', 'Em', 'C', 'D']);
    expect(question.chords).toEqual([[48, 52, 55], [57, 60, 64], [53, 57, 60], [55, 59, 62]]);
    expect(question.moved).toEqual([[55, 59, 62], [52, 55, 59], [48, 52, 55], [50, 54, 57]]);
  });

  it('takes a name for each bar, by sight, and is right only when every one is', () => {
    expect(answerMode(question)).toBe('labels');
    expect(isListening(question)).toBe(false);
    expect(skillOfQuestion(question)).toBe('name');
    expect(checkAnswer(question, ['G', 'Em', 'C', 'D'])).toBe(true);
    expect(checkAnswer(question, ['G', 'Em', 'D', 'C'])).toBe(false);
    expect(checkAnswer(question, ['G', 'Em', 'C'])).toBe(false);
    expect(checkAnswer(question, ['1', '6m', '4', '5'])).toBe(false);
    expect(checkAnswer(question, 'G')).toBe(false);
  });

  it('holds four bars of three-note chords, and moves to another key', () => {
    fails({ kind: 'moveChart', sourceKey: 'C', targetKey: 'C', steps: ['1', '4', '5', '1'] });
    fails({ kind: 'moveChart', sourceKey: 'C', targetKey: 'X' as Key, steps: ['1', '4', '5', '1'] });
    // A minor key has other chords on its numbers, so a major chart has nowhere to go in one.
    fails({ kind: 'moveChart', sourceKey: 'C', targetKey: ALL_KEYS.find((key) => key.endsWith('m')) ?? 'C', steps: ['1', '4', '5', '1'] });
    fails({ kind: 'moveChart', sourceKey: 'C', targetKey: 'G', steps: ['1', '4', '5'] });
    fails({ kind: 'moveChart', sourceKey: 'C', targetKey: 'G', steps: ['1', '4', '9' as ChordNumber, '1'] });
    for (const id of ['v1:moveChart:C:G', 'v1:moveChart:C:C:1-4-5-1', 'v1:moveChart:C:X:1-4-5-1', 'v1:moveChart:C:G:1-4-5', 'v1:moveChart:C:G:1-4-5-1:2', 'v2:moveChart:C:G:1-4-5-1']) expect(questionById(id), id).toBeNull();
  });

  it('has one set of tiles for every bar: its own chords by name in the new key, and other taught chords up to four', () => {
    const back = createQuestion({ kind: 'moveChart', sourceKey: 'G', targetKey: 'C', steps: ['1', '5', '4', '1'] });
    const majors = taughtIn(STAND_IN, 'chord-4');
    const minors = taughtIn(STAND_IN, 'chord-6m');
    for (const seed of SEEDS) {
      expect(choicesFor(STAND_IN, majors, back, seededRandom(seed))).toEqual(['C', 'F', 'G']);
      const later = choicesFor(STAND_IN, minors, back, seededRandom(seed)) ?? [];
      expect(later).toHaveLength(4);
      for (const own of ['C', 'F', 'G']) expect(later).toContain(own);
    }
    // Under each name goes its number in the new key.
    expect(['C', 'F', 'G', 'Am'].map((name) => choiceName(back, name))).toEqual(['1', '4', '5', '6m']);
    expect(choiceName(back, 'B')).toBe('');
  });

  it('shows the chart in its own key, and says the key it goes to', () => {
    const ask = askFor({ question, choices: ['G', 'C', 'D', 'Em'], review: false });
    expect(ask).toMatchObject({ form: 'chart', key: 'C', into: 'G', bars: ['C', 'Am', 'F', 'G'], numbers: ['1', '6m', '4', '5'], answer: ['G', 'Em', 'C', 'D'] });
    expect(ask.form === 'chart' && ask.asked).toBeUndefined();
    expect(ask.form === 'chart' && ask.moved).toEqual(question.moved);
    expect(ask.form === 'chart' && ask.choices).toEqual([{ value: 'G', name: '1' }, { value: 'C', name: '4' }, { value: 'D', name: '5' }, { value: 'Em', name: '6m' }]);
  });

  it('says that the numbers stayed, and is reviewed as itself', () => {
    expect(sheetWords(question)).toEqual([{ right: 'Still 1, 6m, 4, 5, now in G.', wrong: "It's G, Em, C, D. Still 1, 6m, 4, 5." }]);
    expect(reviewKey(question.id)).toBe(question.id);
  });
});
