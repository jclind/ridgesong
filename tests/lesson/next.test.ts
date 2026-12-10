import { describe, expect, it } from 'vitest';
import type { ProgressEvent } from '../../src/core/events';
import { THEORY } from '../../src/courses';
import { SECTION_1 } from '../../src/courses/theory';
import { STAND_IN, withStandIn } from '../../src/courses/theory/stand-in';
import { movedOnFrom, nextUp, playLabel } from '../../src/lesson/next';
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

  it('is the checkpoint after lesson 8, and a failed try at it changes nothing at all', () => {
    const up = nextUp(first(8), THEORY);
    expect(up).toMatchObject({ stop: 8, number: 9, lesson: { id: checkpoint, title: 'Checkpoint' }, waitingFor: null, route: { name: 'lesson' } });
    expect(playLabel(up)).toBe('Start lesson 9');
    expect(nextUp([...first(8), end(runs.checkpoint(checkpoint, SECTION_1.id), day(1), 'failed')], THEORY)).toEqual(up);
  });

  it('with every stop done, has no flag and offers the last lesson again', () => {
    const up = nextUp([...first(8), end(runs.checkpoint(checkpoint, SECTION_1.id), day(1), 'passed')], THEORY);
    expect(up).toMatchObject({ stop: null, number: 8, waitingFor: 'section' });
    expect(up.done.size).toBe(9);
  });
});

describe('the lesson that moves the learner on to the next section', () => {
  const two = withStandIn(THEORY);
  const pass = end(runs.checkpoint(checkpoint, SECTION_1.id), day(9), 'passed');
  const passed = [...first(8), pass];

  it('is the checkpoint, the first time it is passed', () => {
    expect(nextUp(passed, two)).toMatchObject({ section: { id: STAND_IN.id }, stop: 0, number: 1, waitingFor: null });
    expect(movedOnFrom(passed, two, pass.run.id)).toBe(SECTION_1);
  });

  it('is not a lesson before it, a failed try, or a run nobody knows', () => {
    const failed = end(runs.checkpoint(checkpoint, SECTION_1.id), day(8), 'failed');
    const log = [...first(8), failed];
    expect(movedOnFrom(log, two, failed.run.id)).toBeNull();
    expect(movedOnFrom(log, two, log[7]?.run.id ?? '')).toBeNull();
    expect(movedOnFrom(passed, two, 'no such run')).toBeNull();
  });

  it('is not the checkpoint or a lesson played again, once the section was passed already', () => {
    const again = end(runs.checkpoint(checkpoint, SECTION_1.id), day(10), 'passed');
    const lesson = end(runs.lesson(lessons[0], SECTION_1.id), day(10));
    expect(movedOnFrom([...passed, again, lesson], two, again.run.id)).toBeNull();
    expect(movedOnFrom([...passed, again, lesson], two, lesson.run.id)).toBeNull();
  });

  it('moves nobody once the next section is begun, and nobody where there is no next section', () => {
    expect(movedOnFrom([...passed, end(runs.lesson(STAND_IN.lessons[0]?.id, STAND_IN.id), day(10))], two, pass.run.id)).toBeNull();
    expect(movedOnFrom(passed, THEORY, pass.run.id)).toBeNull();
    const all = [...passed, ...STAND_IN.lessons.map((lesson) => end(lesson.kind === 'checkpoint' ? runs.checkpoint(lesson.id, STAND_IN.id) : runs.lesson(lesson.id, STAND_IN.id), day(11), lesson.kind === 'checkpoint' ? 'passed' : 'completed'))];
    expect(movedOnFrom(all, two, all.at(-1)?.run.id ?? '')).toBeNull();
    expect(nextUp(all, two)).toMatchObject({ section: { id: STAND_IN.id }, stop: null, waitingFor: 'section' });
  });
});
