import { describe, expect, it } from 'vitest';
import { THEORY } from '../../src/courses';
import { SECTION_1 } from '../../src/courses/theory/section1';
import { STAND_IN, withStandIn } from '../../src/courses/theory/stand-in';
import { WARMUP } from '../../src/courses/theory/warmup';
import {
  TUNES, answerMode, askableStops, buildTest, cardPool, checkAnswer, choiceName, choicesFor, chordUnder, courseProblems, createQuestion, isGuided, isListening, isTested,
  opensAt, questionById, reviewKey, sectionPool, sectionProblems, seededRandom, sheetWords, skillOfQuestion, stopBeats, taughtIn, warmupProblems,
} from '../../src/engine';
import type { ChordNumber, QuestionSpec } from '../../src/engine';
import { askFor } from '../../src/lesson/asks';

const fails = (spec: QuestionSpec) => expect(() => createQuestion(spec)).toThrow();

describe('which ending is home', () => {
  const question = createQuestion({ kind: 'findHomeChord', key: 'C', steps: ['6m', '4', '5'], home: '1' });

  it('is named by its key, its three chords, and the chord it is at home on', () => {
    expect(question.id).toBe('v1:findHomeChord:C:6m-4-5:1');
    expect(question.answer).toBe('1');
    expect(question.prompt).toBe('Which ending sounds like home?');
    expect(questionById(question.id)).toEqual(question);
    expect(questionById('v1:findHomeChord:G:6m-5-4:6m')?.answer).toBe('6m');
  });

  it('sounds each chord from its root, and each ending with its root at the bottom and the home note on top', () => {
    expect(question.chords).toEqual([[57, 60, 64], [53, 57, 60], [55, 59, 62]]);
    expect(question.endings).toEqual(['1', '6m']);
    expect(question.ends).toEqual([[48, 52, 55, 60], [45, 52, 57, 60]]);
    const inG = createQuestion({ kind: 'findHomeChord', key: 'G', steps: ['1', '4', '5'], home: '1' });
    expect(inG.ends).toEqual([[55, 59, 62, 67], [52, 59, 64, 67]]);
    // Both endings have the same note on top, so only the chord under it tells them apart.
    for (const one of [question, inG]) expect(new Set(one.ends.map((end) => end.at(-1))).size).toBe(1);
  });

  it('is answered with one label, by ear, with its answers to try first', () => {
    expect(answerMode(question)).toBe('label');
    expect(isListening(question)).toBe(true);
    expect(isGuided(question)).toBe(true);
    expect(skillOfQuestion(question)).toBe('hearChord');
    expect(checkAnswer(question, '1')).toBe(true);
    expect(checkAnswer(question, '6m')).toBe(false);
    expect(checkAnswer(question, ['1'])).toBe(false);
  });

  it('holds three chords of three notes in a major key, and is at home on the 1 or the 6m', () => {
    fails({ kind: 'findHomeChord', key: 'C', steps: ['1', '4'], home: '1' });
    fails({ kind: 'findHomeChord', key: 'C', steps: ['1', '4', '5', '1'], home: '1' });
    fails({ kind: 'findHomeChord', key: 'C', steps: ['1', '4', '5'], home: '4' });
    fails({ kind: 'findHomeChord', key: 'C', steps: ['1', '9' as ChordNumber, '5'], home: '1' });
    fails({ kind: 'findHomeChord', key: 'Am', steps: ['1', '4', '5'], home: '1' });
    for (const id of ['v1:findHomeChord:C:1-4-5', 'v1:findHomeChord:C:1-4-5:4', 'v1:findHomeChord:C:1-4:1', 'v1:findHomeChord:X:1-4-5:1', 'v1:findHomeChord:C:1--5:1', 'v1:findHomeChord:Am:1-4-5:1', 'v2:findHomeChord:C:1-4-5:1']) expect(questionById(id), id).toBeNull();
  });

  it('says in numbers why the phrase comes home there, and is reviewed as itself', () => {
    const words = (steps: ChordNumber[], home: ChordNumber) => sheetWords(createQuestion({ kind: 'findHomeChord', key: 'C', steps, home }))[0];
    expect(words(['1', '4', '5'], '1')).toEqual({ right: 'The 5 pulls back to 1.', wrong: "It's 1. The 5 pulls back to 1." });
    expect(words(['6m', '4', '5'], '1')?.right).toBe('It starts on 6m, and the 5 still pulls back to 1.');
    expect(words(['6m', '5', '4'], '6m')).toEqual({ right: 'It starts on 6m and settles back on it.', wrong: "It's 6m. It starts on 6m and settles back on it." });
    expect(words(['1', '5', '4'], '1')?.right).toBe('It settles on 1.');
    expect(words(['1', '5', '4'], '6m')?.right).toBe('It settles on 6m, the darker home.');
    // No letter is in the line, since the screen shows the phrase in numbers.
    for (const line of [words(['1', '4', '5'], '1'), words(['6m', '5', '4'], '6m')]) expect(line?.wrong).not.toMatch(/[A-G]\b(?!t)/);
    expect(reviewKey(question.id)).toBe(question.id);
  });

  it('has its two endings as tiles and no others, each with its chord name', () => {
    const inG = createQuestion({ kind: 'findHomeChord', key: 'G', steps: ['1', '4', '5'], home: '1' });
    for (const seed of ['a', 'b', 'c']) expect(choicesFor(STAND_IN, 7, inG, seededRandom(seed))).toEqual(['1', '6m']);
    expect([choiceName(inG, '1'), choiceName(inG, '6m')]).toEqual(['G', 'Em']);
    expect([choiceName(question, '1'), choiceName(question, '6m')]).toEqual(['C', 'Am']);
  });

  it('is shown as the phrase in numbers, with what each tile sounds, whatever order the tiles are in', () => {
    const ask = askFor({ question, choices: ['1', '6m'], review: false });
    expect(ask).toMatchObject({ form: 'home', key: 'C', numbers: ['6m', '4', '5'], answer: '1', chords: question.chords, endings: question.ends });
    const turned = askFor({ question, choices: ['6m', '1'], review: false });
    expect(turned).toMatchObject({ choices: [{ value: '6m', name: 'Am' }, { value: '1', name: 'C' }], endings: [question.ends[1], question.ends[0]] });
  });

  it('opens in the lesson that teaches its last chord, and is never on a test', () => {
    const asked = sectionPool(STAND_IN).filter((one) => one.kind === 'findHomeChord');
    expect(asked.length).toBeGreaterThan(1);
    for (const one of asked) {
      expect(opensAt(STAND_IN, one)).toBe(taughtIn(STAND_IN, 'chord-6m'));
      expect(isTested(one)).toBe(false);
    }
    expect(cardPool(STAND_IN).some((one) => one.kind === 'findHomeChord')).toBe(false);
    for (let run = 0; run < 30; run++) expect(buildTest(STAND_IN, `run-${run}`, 12).some(({ question: one }) => one.kind === 'findHomeChord')).toBe(false);
    expect(sectionPool(STAND_IN).filter((one) => !isTested(one))).toEqual(asked);
  });

  it('is a problem in a checkpoint, and in the questions a test keeps to itself', () => {
    const spec: QuestionSpec = { kind: 'findHomeChord', key: 'G', steps: ['1', '4', '5'], home: '1' };
    const last = STAND_IN.lessons.at(-1);
    if (!last) throw new Error('no checkpoint');
    const inCheckpoint = { ...STAND_IN, lessons: [...STAND_IN.lessons.slice(0, -1), { ...last, slots: [{ pool: [spec] }, ...last.slots.slice(1)] }] };
    expect(sectionProblems(inCheckpoint).join('\n')).toMatch(/is a checkpoint and asks v1:findHomeChord:G:1-4-5:1, which only teaches/);
    expect(sectionProblems({ ...STAND_IN, testOnly: [spec] }).join('\n')).toMatch(/test asks v1:findHomeChord:G:1-4-5:1, which only teaches/);
    expect(sectionProblems(STAND_IN)).toEqual([]);
  });
});

describe('the chord under a word of the first visit\'s tune', () => {
  const tune = TUNES['hot-cross-buns'];
  const course = withStandIn(THEORY);

  it('is the tune the first visit plays, note for note', () => {
    expect(tune.stops).toHaveLength(WARMUP.tune.notes.length);
    expect(tune.stops.map((stop) => stop.beats)).toEqual(WARMUP.tune.notes.map(([, beats]) => beats));
    // Home is middle C there, so a note's place in the scale is its white key counted up from it.
    expect(tune.stops.map((stop) => 60 + (stop.position === 0 ? 0 : stop.position === 1 ? 2 : 4))).toEqual(WARMUP.tune.notes.map(([midi]) => midi));
    expect(tune.stops.reduce((sum, stop) => sum + stop.beats, 0)).toBe(16);
    expect(tune.stops.map((stop) => stop.syllable).join(' ')).toBe('Hot cross buns Hot cross buns One a pen -ny Two a pen -ny Hot cross buns');
    expect(tune.lines).toEqual([0, 6, 14]);
  });

  it('has the 5 under each "cross" and under "two a penny", and home under the rest', () => {
    const under = tune.stops.map((_, stop) => chordUnder(tune, stop));
    expect(under.join(' ')).toBe('1 5 1 1 5 1 1 1 1 1 5 5 5 5 1 5 1');
    expect(askableStops(tune)).toHaveLength(17);
    expect(stopBeats(tune).slice(0, 7)).toEqual([0, 1, 2, 4, 5, 6, 8]);
  });

  it('asks about a word by its place in the tune', () => {
    const question = createQuestion({ kind: 'tuneChord', key: 'C', tune: 'hot-cross-buns', stop: 4 });
    expect(question).toMatchObject({ id: 'v1:tuneChord:C:hot-cross-buns:4', syllable: 'cross', answer: '5', prompt: 'Which chord is under "cross"?' });
    expect(questionById('v1:tuneChord:C:hot-cross-buns:9')).toMatchObject({ syllable: 'ny', answer: '1' });
    expect(questionById('v1:tuneChord:C:hot-cross-buns:17')).toBeNull();
  });

  it('plays over the chords the answers name, the tune an octave over them', () => {
    const question = createQuestion({ kind: 'tuneChord', key: 'C', tune: 'hot-cross-buns', stop: 4 });
    const item = { question, choices: ['1', '5'], review: false };
    const ask = askFor(item, { section: STAND_IN, course });
    expect(ask).toMatchObject({ form: 'tune', title: 'Hot Cross Buns', key: 'C', stop: 4, answer: '5', lines: [0, 6, 14] });
    if (ask.form !== 'tune') return;
    expect(ask.words[9]).toBe('-ny');
    expect(ask.tune.beat).toBe(WARMUP.tune.beat);
    expect(ask.tune.notes.map(([midi]) => midi - 12)).toEqual(WARMUP.tune.notes.map(([midi]) => midi));
    const highest = Math.max(...(ask.tune.chords ?? []).flatMap((chord) => chord.notes));
    expect(Math.min(...ask.tune.notes.map(([midi]) => midi))).toBeGreaterThan(highest);
    expect(ask.tune.chords).toBe(WARMUP.tune.chords);
    // Without the course there is no tune to play it over.
    expect(() => askFor(item, { section: STAND_IN })).toThrow(/No tune/);
    expect(() => askFor(item)).toThrow(/No tune/);
  });

  it('still asks a section about its own tune, and an earlier section\'s through the course', () => {
    const own = SECTION_1.testOnly.map(createQuestion).find((one) => one.kind === 'tuneChord');
    if (!own) throw new Error('no tune question');
    const item = { question: own, choices: ['1', '4', '5'], review: false };
    expect(askFor(item, { section: SECTION_1 })).toMatchObject({ form: 'tune', title: 'Amazing Grace' });
    expect(askFor(item, { section: STAND_IN, course })).toEqual(askFor(item, { section: SECTION_1 }));
    expect(askFor(item, { section: SECTION_1 })).not.toHaveProperty('lines');
  });

  it('waits a lesson in the section that asks it, as the ear does', () => {
    const asked = sectionPool(STAND_IN).filter((one) => one.kind === 'tuneChord');
    expect(asked.map((one) => one.kind === 'tuneChord' && one.syllable)).toEqual(['cross', 'buns', 'One', 'Two', 'cross', 'buns']);
    for (const one of asked) expect(opensAt(STAND_IN, one)).toBe(1);
    expect(courseProblems(course)).toEqual([]);
  });

  it('is checked against the tune the questions are built from', () => {
    expect(warmupProblems(WARMUP)).toEqual([]);
    const { tune: first } = WARMUP;
    const chords = first.chords ?? [];
    const withTune = (change: Partial<typeof first>) => warmupProblems({ ...WARMUP, tune: { ...first, ...change } }).join('\n');
    expect(withTune({ notes: [[62, 1], ...first.notes.slice(1)] })).toMatch(/is not hot-cross-buns note for note/);
    expect(withTune({ notes: first.notes.slice(0, -1) })).toMatch(/is not hot-cross-buns note for note/);
    expect(withTune({ chords: [{ beat: 0, notes: [48, 52, 55] }] })).toMatch(/doesn't play the 5 chord under its note 1/);
    expect(withTune({ chords: [...chords.slice(0, 2), { beat: 1, notes: [48, 52, 55] }] })).toMatch(/a chord out of order/);
    expect(withTune({ id: 'another-tune' })).toMatch(/no question can ask about another-tune/);
    // A first visit with no chords is the tune alone, and nothing is asked about it.
    const bare = Object.fromEntries(Object.entries(first).filter(([name]) => name !== 'chords')) as typeof first;
    expect(warmupProblems({ ...WARMUP, tune: bare })).toEqual([]);
  });
});
