import { describe, expect, it } from 'vitest';
import type { ProgressEvent } from '../../src/core/events';
import { THEORY } from '../../src/courses';
import { SECTION_1 } from '../../src/courses/theory';
import { firstVisitOver, lessonsDone, nextLesson, reviewOffered, sectionDone } from '../../src/progress';
import { answer, day, done, end, runs } from '../support/log';

const section = { id: '1', lessons: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] };
const finished = (...lessons: string[]): ProgressEvent[] => lessons.map((lesson) => end(runs.lesson(lesson), day(0)));

describe('the path', () => {
  it('starts at the first lesson', () => {
    expect(nextLesson([], section)).toBe('a');
    expect(lessonsDone([], section).size).toBe(0);
  });

  it('a lesson is done when a run of it is finished, not when it has answers', () => {
    const run = runs.lesson('a');
    expect(nextLesson([answer(run, day(0))], section)).toBe('a');
    expect(nextLesson([answer(run, day(0)), end(run, day(0))], section)).toBe('b');
  });

  it('the next lesson is the first in the section\'s order that is not done', () => {
    expect(nextLesson(finished('a', 'b'), section)).toBe('c');
    expect(nextLesson(finished('b'), section)).toBe('a');
    expect(nextLesson(finished('a', 'c'), section)).toBe('b');
  });

  it('reads lessons by ID, so moving a lesson keeps what was done', () => {
    const reordered = { id: '1', lessons: [{ id: 'c' }, { id: 'a' }, { id: 'b' }] };
    expect(nextLesson(finished('a'), reordered)).toBe('c');
    expect(nextLesson(finished('a', 'c'), reordered)).toBe('b');
  });

  it('leaves out another section\'s lessons, and lessons the section no longer has', () => {
    const elsewhere = end(runs.lesson('a', '2'), day(0));
    const retired = end(runs.lesson('z'), day(0));
    expect([...lessonsDone([elsewhere, retired], section)]).toEqual([]);
  });

  it('a section is done when no lesson is left', () => {
    expect(sectionDone(finished('a', 'b'), section)).toBe(false);
    expect(sectionDone(finished('a', 'b', 'c'), section)).toBe(true);
    expect(nextLesson(finished('a', 'b', 'c'), section)).toBeNull();
    expect(sectionDone([], { id: 'empty', lessons: [] })).toBe(false);
  });
});

describe('the daily review lesson', () => {
  it('is offered on home once the course has no lesson left, and not before', () => {
    expect(reviewOffered([], [section])).toBe(false);
    expect(reviewOffered(finished('a', 'b'), [section])).toBe(false);
    expect(reviewOffered(finished('a', 'b', 'c'), [section])).toBe(true);
    const second = { id: '2', lessons: [{ id: 'd' }] };
    expect(reviewOffered(finished('a', 'b', 'c'), [section, second])).toBe(false);
    expect(reviewOffered([], [])).toBe(false);
  });

  it('for section 1 as it is written: after the eight lessons and a passed checkpoint', () => {
    const log: ProgressEvent[] = [];
    for (const lesson of SECTION_1.lessons) {
      expect(reviewOffered(log, THEORY.sections)).toBe(false);
      expect(nextLesson(log, SECTION_1)).toBe(lesson.id);
      const run = lesson.kind === 'checkpoint' ? runs.checkpoint(lesson.id, SECTION_1.id) : runs.lesson(lesson.id, SECTION_1.id);
      log.push(end(run, day(log.length), lesson.kind === 'checkpoint' ? 'passed' : 'completed'));
    }
    expect(lessonsDone(log, SECTION_1).size).toBe(9);
    expect(reviewOffered(log, THEORY.sections)).toBe(true);
  });
});

describe('the first visit', () => {
  it('is over once the warm-up is finished, and not before', () => {
    expect(firstVisitOver([])).toBe(false);
    expect(firstVisitOver([answer(runs.warmup(), day(0))])).toBe(false);
    expect(firstVisitOver([done.warmup(day(0))])).toBe(true);
  });

  it('is over for someone who finished a lesson before there was a first visit', () => {
    expect(firstVisitOver([answer(runs.lesson('1.1', SECTION_1.id), day(0))])).toBe(false);
    expect(firstVisitOver([done.lesson(day(0))])).toBe(true);
  });
});
