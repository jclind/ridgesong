import { describe, expect, it } from 'vitest';
import type { ProgressEvent } from '../../src/core/events';
import { THEORY } from '../../src/courses';
import { SECTION_1 } from '../../src/courses/theory';
import { firstVisitOver, lessonsDone, masteredSection, nextLesson, reviewOffered, sectionDone, wholeFrom } from '../../src/progress';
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

  it('for section 1 as it is written: after the seven lessons and a passed checkpoint', () => {
    const log: ProgressEvent[] = [];
    for (const lesson of SECTION_1.lessons) {
      expect(reviewOffered(log, THEORY.sections)).toBe(false);
      expect(nextLesson(log, SECTION_1)).toBe(lesson.id);
      const run = lesson.kind === 'checkpoint' ? runs.checkpoint(lesson.id, SECTION_1.id) : runs.lesson(lesson.id, SECTION_1.id);
      log.push(end(run, day(log.length), lesson.kind === 'checkpoint' ? 'passed' : 'completed'));
    }
    expect(lessonsDone(log, SECTION_1).size).toBe(8);
    // With section 1 alone. The course goes on to section 2.
    expect(reviewOffered(log, [SECTION_1])).toBe(true);
    expect(reviewOffered(log, THEORY.sections)).toBe(false);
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

describe('a section that replaces an older one', () => {
  // Old section 'old' had lessons x, y, z and a checkpoint. The new section counts x as a and y as b, and has nothing like z.
  const lessons = { x: 'a', y: 'b', z: null, checkpoint: null };
  const rewritten = { id: 'new', lessons: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], replaces: [{ section: 'old', lessons }] };
  const whole = { ...rewritten, replaces: [{ section: 'old', lessons, whole: true }] };
  const old = (lesson: string) => end(runs.lesson(lesson, 'old'), day(0));
  const oldCheckpoint = (result: 'passed' | 'failed') => end(runs.checkpoint('checkpoint', 'old'), day(0), result);

  it('an old lesson inks the new lesson it is mapped to', () => {
    expect([...lessonsDone([old('x'), old('y')], rewritten)].sort()).toEqual(['a', 'b']);
    expect(nextLesson([old('x')], rewritten)).toBe('b');
  });

  it('an old lesson mapped to nothing inks nothing, and neither does one the map leaves out', () => {
    expect([...lessonsDone([old('z'), old('w')], rewritten)]).toEqual([]);
  });

  it('counts an old lesson only when its run finished', () => {
    expect([...lessonsDone([answer(runs.lesson('x', 'old'), day(0))], rewritten)]).toEqual([]);
  });

  it('an old checkpoint passed finishes the whole section only when the map says whole', () => {
    expect(sectionDone([oldCheckpoint('passed')], rewritten)).toBe(false);
    expect(sectionDone([oldCheckpoint('passed')], whole)).toBe(true);
    expect(sectionDone([oldCheckpoint('failed')], whole)).toBe(false);
  });

  it('the new section\'s own runs count as before', () => {
    expect([...lessonsDone([end(runs.lesson('c', 'new'), day(0))], whole)]).toEqual(['c']);
  });

  it('a mastered old card is a mastered new one only when the map says whole', () => {
    const test = runs.test('old');
    const passed = [answer(test, day(0)), end(test, day(0), 'passed')];
    expect(wholeFrom(whole)).toEqual(['old']);
    expect(masteredSection(passed, rewritten, day(0))).toBe(false);
    expect(masteredSection(passed, whole, day(0))).toBe(true);
  });
});
