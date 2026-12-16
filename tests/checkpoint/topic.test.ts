import { describe, expect, it } from 'vitest';
import { lessonBehind, topicOf } from '../../src/checkpoint/topic';
import { SECTION_1 } from '../../src/courses/theory';
import type { QuestionId } from '../../src/core/question-id';
import { buildLesson, createQuestion } from '../../src/engine';
import { answer, day, range, runs } from '../support/log';

const KEY = SECTION_1.key;
type Taught = '1' | '4' | '5';
const build = (chord: Taught | '6m') => createQuestion({ kind: 'spellChord', key: KEY, chord }).id;
const hear = (chord: Taught) => createQuestion({ kind: 'nameChord', key: KEY, chord, presentation: 'hear' }).id;
const low = (chord: Taught) => createQuestion({ kind: 'hearBass', key: KEY, chord }).id;
const HEAR_NOTE = createQuestion({ kind: 'hearNote', key: KEY, degree: 3 }).id;
const MISSING = createQuestion({ kind: 'fillChange', key: KEY, steps: ['1', '4', '5', '1'], missing: 2 }).id;
const CHART = createQuestion({ kind: 'readChart', key: KEY, steps: ['1', '5', '4', '1'], bar: 1 }).id;
const UNDER = createQuestion({ kind: 'tuneChord', key: KEY, tune: 'hot-cross-buns', stop: 1 }).id;
const CHANGE = createQuestion({ kind: 'followChange', key: KEY, steps: ['1', '4', '5', '1'] }).id;

describe('the lesson behind a question', () => {
  const title = (id: QuestionId) => lessonBehind(SECTION_1, id)?.title ?? null;

  it('is the one that teaches its chord', () => {
    expect([build('1'), build('5'), build('4')].map(title)).toEqual(['The 1 chord', 'The 5 chord', 'The 4 chord']);
  });

  it("is the chord's own lesson for a chord heard, and never the practice lesson, which opens on one", () => {
    // The practice lesson opens on a chord heard, in one of its spacings.
    expect(SECTION_1.lessons.find((lesson) => lesson.review)?.slots[0]?.pool.map((spec) => createQuestion(spec).id)).toContain('v2:nameChord:C:4:hear:mid');
    expect([hear('1'), hear('5'), hear('4')].map(title)).toEqual(['The 1 chord', 'The 5 chord', 'The 4 chord']);
    expect(title('v2:nameChord:C:4:hear:mid')).toBe('The 4 chord');
  });

  it('is the lesson that taught the way of asking, for a low note, a change heard, a chart, and a tune', () => {
    expect([low('1'), MISSING, CHART, UNDER].map(title)).toEqual(['The low note', 'Hear a change', 'Charts and tunes', 'Charts and tunes']);
    // A change to build is about its chords, and the newest of them is the 4.
    expect(title(CHANGE)).toBe('The 4 chord');
  });

  it('is the first lesson for a note by ear', () => {
    expect(title(HEAR_NOTE)).toBe('The 1 chord');
  });

  it('is found for every question the checkpoint can ask', () => {
    const checkpoint = SECTION_1.lessons.at(-1)?.id ?? '';
    const titles = new Set<string | null>();
    for (const seed of range(1, 60)) {
      const { items } = buildLesson(SECTION_1, checkpoint, [], day(0), `run ${seed}`);
      for (const item of items) titles.add(title(item.question.id));
    }
    expect(titles.has(null)).toBe(false);
    expect(titles.size).toBeGreaterThan(4);
  });

  it('is nothing for a question the section has no lesson for', () => {
    expect(title('v1:nameTune:amazing-grace')).toBeNull();
    // A chord the section it replaced taught, which this one leaves to a later section.
    expect(title(build('6m'))).toBeNull();
  });
});

describe('what a failed checkpoint says to work on', () => {
  const run = runs.checkpoint();
  const said = (missed: readonly QuestionId[], right: readonly QuestionId[] = []) => topicOf([...right.map((id) => answer(run, day(0), true, id)), ...missed.map((id) => answer(run, day(0), false, id))], SECTION_1, run.id);

  it('is the one lesson every miss comes from', () => {
    expect(said([build('5')], [build('1'), build('4')])).toBe('The 5 chord');
    expect(said([low('4'), low('5'), low('1')])).toBe('The low note');
  });

  it('is the earliest of several, in whatever order they were missed', () => {
    expect(said([MISSING, build('4'), hear('4')])).toBe('The 4 chord');
    expect(said([hear('4'), build('4'), MISSING])).toBe('The 4 chord');
  });

  it('is only about this try', () => {
    expect(topicOf([answer(runs.checkpoint(), day(0), false, build('1')), answer(run, day(0), false, build('5'))], SECTION_1, run.id)).toBe('The 5 chord');
  });

  it('is nothing when no lesson covers what was missed', () => {
    expect(said(['v9:unheardOf:C:1'])).toBeNull();
    expect(said([])).toBeNull();
  });
});
