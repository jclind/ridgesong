import { describe, expect, it } from 'vitest';
import type { ProgressEvent } from '../../src/core/events';
import { COURSES, READING, SHELF, THEORY } from '../../src/courses';
import { coursesOf, everyEvent, lastPlayed } from '../../src/engine';
import type { CourseSpec } from '../../src/engine';
import { savedOf } from '../../src/offer/saved';
import { lessonDays, streakOn, totalXp } from '../../src/progress';
import { allSlots, earnedSlots } from '../../src/songbook/slots';
import { appRoute } from '../../src/shell/routes';
import { courseTabs, createShelf } from '../../src/tabs/courses';
import { day, done, end, runs } from '../support/log';

const [five] = READING.sections;
const [chords] = THEORY.sections;
if (!five || !chords) throw new Error('a course has no section');
const read = (lesson: number, on: number) => end(runs.lesson(five.lessons[lesson]?.id ?? '', five.id), day(on));
const learn = (lesson: number, on: number) => end(runs.lesson(chords.lessons[lesson]?.id ?? '', chords.id), day(on));
const all = (section: typeof five, on: number) => section.lessons.map(({ id, kind }) => (kind === 'checkpoint' ? end(runs.checkpoint(id, section.id), day(on), 'passed') : end(runs.lesson(id, section.id), day(on))));
const logs = (theory: readonly ProgressEvent[], reading: readonly ProgressEvent[] = []) => ({ events: (id: string) => (id === 'theory' ? theory : id === 'reading' ? reading : []) });

describe('the app\'s courses', () => {
  it('are theory and then reading, whichever is asked, and each knows the other', () => {
    expect(Object.keys(COURSES)).toEqual(['theory', 'reading']);
    for (const course of SHELF) expect(coursesOf(course).map(({ id }) => id)).toEqual(['theory', 'reading']);
    // A course is plain data, so none holds itself.
    for (const course of SHELF) expect(() => JSON.stringify(course)).not.toThrow();
  });

  it('share no section and no lesson, so an address that names one names its course', () => {
    const sections = SHELF.flatMap((course) => course.sections);
    for (const ids of [sections.map(({ id }) => id), sections.flatMap(({ lessons }) => lessons.map(({ id }) => id))]) expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('which course is open', () => {
  const at = (params?: Readonly<Record<string, string>>, name = 'home') => ({ name, ...(params ? { params } : {}) });

  it('is the first until the first visit is over, whatever an address asks', () => {
    expect(createShelf(SHELF).of(at({ course: 'reading' }), logs([])).id).toBe('theory');
  });

  it('is the one played last', () => {
    const shelf = createShelf(SHELF);
    expect(shelf.of(at(), logs([done.warmup(day(0)), learn(0, 0)])).id).toBe('theory');
    expect(shelf.of(at(), logs([done.warmup(day(0)), learn(0, 0)], [read(0, 1)])).id).toBe('reading');
    expect(shelf.of(at(), logs([done.warmup(day(0)), learn(0, 0), learn(1, 2)], [read(0, 1)])).id).toBe('theory');
  });

  it('is the one the learner went to, from then on, on every page', () => {
    const shelf = createShelf(SHELF);
    const store = logs([done.warmup(day(0)), learn(0, 0)]);
    expect(shelf.of(at({ course: 'reading' }), store)).toBe(READING);
    expect(shelf.of(at(), store)).toBe(READING);
    expect(shelf.of(at(undefined, 'lesson'), store)).toBe(READING);
    expect(shelf.of(at({ course: 'theory' }), store)).toBe(THEORY);
    expect(shelf.of(at(), store)).toBe(THEORY);
    expect(shelf.of(at({ course: 'nowhere' }), store)).toBe(THEORY);
  });

  it('is the one a lesson is in, from then on, so home after it has what the lesson did', () => {
    const last = read(0, 1);
    const store = logs([done.warmup(day(0)), learn(0, 2)], [last]);
    for (const page of [at({ section: five.id }, 'lesson'), at({ run: last.run.id }, 'lesson-end')]) {
      const shelf = createShelf(SHELF);
      expect(shelf.of(at({ course: 'theory' }), store)).toBe(THEORY);
      expect(shelf.of(page, store)).toBe(READING);
      expect(shelf.of(at(), store)).toBe(READING);
    }
  });

  it('is not changed by a look at a card', () => {
    const shelf = createShelf(SHELF);
    const store = logs([done.warmup(day(0)), learn(0, 2)], all(five, 1));
    expect(shelf.of(at({ section: five.id }, 'songbook'), store)).toBe(READING);
    expect(shelf.of(at(), store)).toBe(THEORY);
  });

  it('is the first again once everything is erased', () => {
    const shelf = createShelf(SHELF);
    shelf.of(at({ course: 'reading' }), logs([done.warmup(day(0))]));
    expect(shelf.of(at(undefined, 'first'), logs([]))).toBe(THEORY);
    expect(shelf.of(at(), logs([done.warmup(day(1))]))).toBe(THEORY);
  });

  it('has a place in an address, on home and on the course page', () => {
    for (const name of ['home', 'course']) {
      expect(appRoute({ name, params: { course: 'reading' } })).toEqual({ name, params: { course: 'reading' } });
      expect(appRoute({ name, params: { other: 'x' } })).toEqual({ name });
    }
  });

  it('has a tab for each, and none in an app with one course', () => {
    expect(courseTabs(READING).match(/aria-pressed="(true|false)">\w+/g)).toEqual(['aria-pressed="false">Theory', 'aria-pressed="true">Reading']);
    const alone: CourseSpec = { id: READING.id, title: READING.title, sections: READING.sections, planned: [] };
    expect(courseTabs(alone)).toBe('');
  });
});

describe('what the two courses share', () => {
  it('is one streak: a lesson in either keeps the day', () => {
    const store = logs([done.warmup(day(0)), learn(0, 0), learn(1, 2)], [read(0, 1), read(1, 3)]);
    for (const course of SHELF) {
      expect(lessonDays(everyEvent(store, course))).toEqual([day(0), day(1), day(2), day(3)]);
      expect(streakOn(everyEvent(store, course), day(3)).current).toBe(4);
    }
    expect(streakOn(store.events('theory'), day(3)).current).not.toBe(4);
  });

  it('is one count of XP and lessons, and one songbook, from either side', () => {
    const store = logs([done.warmup(day(0)), learn(0, 0)], all(five, 1));
    const ctx = { store: { ...store, today: () => day(1) } } as unknown as Parameters<typeof savedOf>[0];
    for (const course of SHELF) {
      expect(savedOf(ctx, course)).toEqual({ lessons: 1 + five.lessons.length, cards: 2, streak: 2 });
      expect(totalXp(everyEvent(store, course))).toBe(10 + 7 * 10 + 25);
      const slots = allSlots(store, course, day(1));
      expect(slots.map(({ kind }) => kind)).toEqual(['earned', 'turning', 'empty', 'empty', 'earned']);
      expect(slots.map(({ where }) => where)).toEqual(['', 'Theory section 1', 'Theory section 2', 'Theory section 3', '']);
      expect(earnedSlots(store, course, day(1)).map(({ title }) => title)).toEqual(['Hot Cross Buns', 'Mary Had a Little Lamb']);
    }
  });

  it('has no mastery test for a section that says it has none', () => {
    const [slot] = allSlots(logs([done.warmup(day(0))], all(five, 0)), READING, day(20)).filter(({ course, kind }) => course === 'reading' && kind === 'earned');
    expect(slot).not.toHaveProperty('test');
    expect(slot).toMatchObject({ won: 'You played this one from the page' });
  });

  it('knows which was played last, by the day and then the clock', () => {
    expect(lastPlayed(logs([learn(0, 0)], [read(0, 0)]), THEORY).id).toBe('reading');
    expect(lastPlayed(logs([]), READING).id).toBe('theory');
  });
});
