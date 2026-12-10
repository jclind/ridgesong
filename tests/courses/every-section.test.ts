import { describe, expect, it } from 'vitest';
import { COURSES } from '../../src/courses';
import { SECTION_1 } from '../../src/courses/theory';
import { LESSON_LENGTH, buildDailyReview, buildLesson, courseProblems, sectionProblems } from '../../src/engine';
import type { LessonSpec, SectionSpec } from '../../src/engine';

const lessons = SECTION_1.lessons;
const first = lessons[0] as LessonSpec;
const last = lessons[lessons.length - 1] as LessonSpec;
const withLessons = (changed: readonly LessonSpec[]): SectionSpec => ({ ...SECTION_1, lessons: changed });
const withFirst = (change: Partial<LessonSpec>): SectionSpec => withLessons([{ ...first, ...change }, ...lessons.slice(1)]);

describe('every section of every course', () => {
  it('has nothing wrong with its data', () => {
    expect(Object.keys(COURSES).length).toBeGreaterThan(0);
    for (const course of Object.values(COURSES)) expect(courseProblems(course)).toEqual([]);
  });

  it('is filed under its own ID', () => {
    for (const [id, course] of Object.entries(COURSES)) expect(course.id).toBe(id);
  });

  it('builds ten questions for every lesson and for the daily review', () => {
    for (const course of Object.values(COURSES)) {
      for (const section of course.sections) {
        for (const lesson of section.lessons) expect(buildLesson(section, lesson.id, [], '2026-12-08', 'seed').items).toHaveLength(LESSON_LENGTH);
        expect(buildDailyReview(section, [], '2026-12-08', 'seed').items).toHaveLength(LESSON_LENGTH);
      }
    }
  });
});

describe('the data check names what is wrong', () => {
  const cases: [string, SectionSpec, RegExp][] = [
    ['a lesson with no places', withFirst({ slots: [] }), /has 0 places, not 10/],
    ['a lesson one place short', withFirst({ slots: first.slots.slice(1) }), /has 9 places, not 10/],
    ['a place with nothing to draw from', withFirst({ slots: [{ pool: [] }, ...first.slots.slice(1)] }), /place 1 has nothing to draw from/],
    ['a question asked before its idea is taught', withFirst({ slots: [...first.slots.slice(0, 9), last.slots[0] as LessonSpec['slots'][number]] }), /before the section allows it/],
    ['an idea the section does not list', withFirst({ reviews: ['no-such-idea'] }), /reviews names the idea no-such-idea/],
    ['an idea taught twice', withLessons([first, { ...(lessons[1] as LessonSpec), teaches: first.teaches }, ...lessons.slice(2)]), /more than once/],
    ['two lessons with one ID', withLessons([first, { ...(lessons[1] as LessonSpec), id: first.id }, ...lessons.slice(2)]), /two lessons called/],
    ['a checkpoint that is not last', withLessons([{ ...first, kind: 'checkpoint' }, ...lessons.slice(1)]), /is a checkpoint and isn't the last lesson/],
    ['no lessons', withLessons([]), /has no lessons/],
    ['a question that cannot be built', withFirst({ slots: [{ pool: [{ kind: 'spellChord', key: 'C', chord: 'not-a-chord' } as never] }, ...first.slots.slice(1)] }), /can't be built/],
  ];

  it.each(cases)('%s', (_name, section, problem) => {
    expect(sectionProblems(section).join('\n')).toMatch(problem);
  });

  it('a course with no sections, or two sections sharing an ID', () => {
    expect(courseProblems({ id: 'x', title: 'X', sections: [], planned: [] })).toEqual(['Course x has no sections.']);
    expect(courseProblems({ id: 'x', title: 'X', sections: [SECTION_1, SECTION_1], planned: [] }).join('\n')).toMatch(/two sections called/);
  });
});
