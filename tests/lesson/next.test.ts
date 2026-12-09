import { describe, expect, it } from 'vitest';
import type { ProgressEvent } from '../../src/core/events';
import { THEORY } from '../../src/courses';
import { SECTION_1 } from '../../src/courses/theory';
import { nextUp, playLabel } from '../../src/lesson/next';
import { day, end, runs } from '../support/log';

const lessons = SECTION_1.lessons.filter((lesson) => lesson.kind === 'lesson').map((lesson) => lesson.id);
const first = (count: number): ProgressEvent[] => lessons.slice(0, count).map((id) => end(runs.lesson(id, SECTION_1.id), day(0)));
const checkpoint = SECTION_1.lessons.find((lesson) => lesson.kind === 'checkpoint')?.id ?? '';

describe('what the learner plays next', () => {
  it('is lesson 1, with the flag on the first stop, for someone who has played nothing', () => {
    expect(nextUp([], THEORY)).toMatchObject({ section: { id: SECTION_1.id }, stop: 0, number: 1, lesson: { id: lessons[0] }, waitingFor: null, route: { name: 'lesson' } });
    expect(playLabel(nextUp([], THEORY))).toBe('Start lesson 1');
  });

  it('is the first lesson not done, and playing an old one again changes nothing', () => {
    expect(nextUp(first(3), THEORY)).toMatchObject({ stop: 3, number: 4, lesson: { id: lessons[3] } });
    expect(nextUp([...first(3), end(runs.lesson(lessons[0], SECTION_1.id), day(1))], THEORY)).toMatchObject({ stop: 3, number: 4 });
  });

  it('at the checkpoint, keeps the flag on the ninth stop and offers the last lesson again', () => {
    const up = nextUp(first(8), THEORY);
    expect(up).toMatchObject({ stop: 8, number: 8, lesson: { id: lessons[7] }, waitingFor: 'checkpoint', route: { name: 'lesson', params: { section: SECTION_1.id, lesson: lessons[7] } } });
    expect(playLabel(up)).toBe('Play lesson 8 again');
    // A failed try at it leaves things as they were.
    expect(nextUp([...first(8), end(runs.checkpoint(checkpoint, SECTION_1.id), day(1), 'failed')], THEORY)).toMatchObject({ stop: 8, waitingFor: 'checkpoint' });
  });

  it('with every stop done, has no flag and offers the last lesson again', () => {
    const up = nextUp([...first(8), end(runs.checkpoint(checkpoint, SECTION_1.id), day(1), 'passed')], THEORY);
    expect(up).toMatchObject({ stop: null, number: 8, waitingFor: 'section' });
    expect(up.done.size).toBe(9);
  });
});
