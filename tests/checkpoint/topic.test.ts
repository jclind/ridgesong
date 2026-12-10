import { describe, expect, it } from 'vitest';
import { lessonBehind, topicOf } from '../../src/checkpoint/topic';
import { SECTION_1 } from '../../src/courses/theory';
import type { QuestionId } from '../../src/core/question-id';
import { buildLesson, createQuestion } from '../../src/engine';
import { answer, day, range, runs } from '../support/log';

const KEY = SECTION_1.key;
const build = (chord: '1' | '2m' | '3m' | '4' | '5' | '6m') => createQuestion({ kind: 'spellChord', key: KEY, chord }).id;
const hear = (chord: '1' | '2m' | '4' | '5') => createQuestion({ kind: 'nameChord', key: KEY, chord, presentation: 'hear' }).id;
const HEAR_NOTE = createQuestion({ kind: 'hearNote', key: KEY, degree: 3 }).id;

describe('the lesson behind a question', () => {
  const title = (id: QuestionId) => lessonBehind(SECTION_1, id)?.title ?? null;

  it('is the one that teaches its chord', () => {
    expect([build('1'), build('5'), build('4'), build('6m'), build('3m')].map(title)).toEqual(['The 1 chord', 'The 5 chord', 'The 4 chord', 'Minor chords: 2 and 6', 'The 3 minor and all six']);
  });

  it('is the ear lesson for a chord it opens on, and the chord\'s own lesson for another', () => {
    expect(title(hear('4'))).toBe('Hear 1, 4 and 5');
    expect(title(hear('2m'))).toBe('Minor chords: 2 and 6');
  });

  it('is the scale for a note by ear', () => {
    expect(title(HEAR_NOTE)).toBe('The scale numbers');
  });

  it('is found for every question the checkpoint can ask', () => {
    const titles = new Set<string | null>();
    for (const seed of range(1, 60)) {
      const { items } = buildLesson(SECTION_1, 'checkpoint', [], day(0), `run ${seed}`);
      for (const item of items) titles.add(title(item.question.id));
    }
    expect(titles.has(null)).toBe(false);
    expect(titles.size).toBeGreaterThan(4);
  });

  it('is nothing for a question the section has no lesson for', () => {
    expect(title('v1:nameTune:amazing-grace')).toBeNull();
  });
});

describe('what a failed checkpoint says to work on', () => {
  const run = runs.checkpoint();
  const said = (missed: readonly QuestionId[], right: readonly QuestionId[] = []) => topicOf([...right.map((id) => answer(run, day(0), true, id)), ...missed.map((id) => answer(run, day(0), false, id))], SECTION_1, run.id);

  it('is the one lesson every miss comes from', () => {
    expect(said([build('5')], [build('1'), build('4')])).toBe('The 5 chord');
    expect(said([build('2m'), hear('2m'), build('6m')])).toBe('Minor chords: 2 and 6');
  });

  it('is the earliest of several, in whatever order they were missed', () => {
    expect(said([build('3m'), build('4'), hear('4')])).toBe('The 4 chord');
    expect(said([hear('4'), build('4'), build('3m')])).toBe('The 4 chord');
  });

  it('is only about this try', () => {
    expect(topicOf([answer(runs.checkpoint(), day(0), false, build('1')), answer(run, day(0), false, build('5'))], SECTION_1, run.id)).toBe('The 5 chord');
  });

  it('is nothing when no lesson covers what was missed', () => {
    expect(said(['v9:unheardOf:C:1'])).toBeNull();
    expect(said([])).toBeNull();
  });
});
