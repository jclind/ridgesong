import { describe, expect, it } from 'vitest';
import { COURSES } from '../../src/courses';
import { SECTION_1, THEORY } from '../../src/courses/theory';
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

  it('has one review lesson in each section', () => {
    for (const course of Object.values(COURSES)) for (const section of course.sections) expect(section.lessons.filter((lesson) => lesson.review)).toHaveLength(1);
  });

  it('is filed under its own ID', () => {
    for (const [id, course] of Object.entries(COURSES)) expect(course.id).toBe(id);
  });

  it('builds a question for every place of every lesson, and ten for the daily review', () => {
    for (const course of Object.values(COURSES)) {
      for (const section of course.sections) {
        for (const lesson of section.lessons) expect(buildLesson(section, lesson.id, [], '2026-12-08', 'seed').items).toHaveLength(lesson.slots.length);
        expect(buildDailyReview(section, [], '2026-12-08', 'seed').items).toHaveLength(LESSON_LENGTH);
      }
    }
  });
});

describe('the data check names what is wrong', () => {
  const cases: [string, SectionSpec, RegExp][] = [
    ['a lesson with no places', withFirst({ slots: [] }), /has 0 places, not 6 to 16/],
    ['a lesson with too few places', withFirst({ slots: first.slots.slice(0, 5) }), /has 5 places, not 6 to 16/],
    ['a lesson with too many', withFirst({ slots: [...first.slots, ...first.slots] }), /has 20 places, not 6 to 16/],
    ['a checkpoint one place short', withLessons(lessons.map((lesson) => (lesson.kind === 'checkpoint' ? { ...lesson, slots: lesson.slots.slice(1) } : lesson))), /has 9 places, not 10/],
    ['words for a question the lesson never asks', withFirst({ words: new Map([['v1:spellChord:C:5', { text: 'Build it' }]]) }), /has words for v1:spellChord:C:5, which it never asks/],
    ['a landing on a question that is no change', withFirst({ words: new Map([['v1:spellChord:C:1', { lands: true }]]) }), /lands v1:spellChord:C:1, which isn't a change to build/],
    ['a place with nothing to draw from', withFirst({ slots: [{ pool: [] }, ...first.slots.slice(1)] }), /place 1 has nothing to draw from/],
    ['a question asked before its idea is taught', withFirst({ slots: [...first.slots.slice(0, 9), last.slots[0] as LessonSpec['slots'][number]] }), /before the section allows it/],
    ['an idea the section does not list', withFirst({ reviews: ['no-such-idea'] }), /reviews names the idea no-such-idea/],
    ['an idea taught twice', withLessons([first, { ...(lessons[1] as LessonSpec), teaches: first.teaches }, ...lessons.slice(2)]), /more than once/],
    ['two lessons with one ID', withLessons([first, { ...(lessons[1] as LessonSpec), id: first.id }, ...lessons.slice(2)]), /two lessons called/],
    ['a review lesson that teaches something', withFirst({ review: true }), /is a review lesson and can't be a checkpoint or teach anything/],
    ['a review lesson with no place for a review', withLessons(lessons.map((lesson) => (lesson.review ? { ...lesson, slots: lesson.slots.map(({ pool }) => ({ pool })) } : lesson))), /is a review lesson with no place for a review/],
    ['a checkpoint that is not last', withLessons([{ ...first, kind: 'checkpoint' }, ...lessons.slice(1)]), /is a checkpoint and isn't the last lesson/],
    ['no lessons', withLessons([]), /has no lessons/],
    ['a question that cannot be built', withFirst({ slots: [{ pool: [{ kind: 'spellChord', key: 'C', chord: 'not-a-chord' } as never] }, ...first.slots.slice(1)] }), /can't be built/],
  ];

  it.each(cases)('%s', (_name, section, problem) => {
    expect(sectionProblems(section).join('\n')).toMatch(problem);
  });

  it('a course with no sections, or two sections sharing an ID', () => {
    expect(courseProblems({ id: 'x', title: 'X', sections: [], planned: [] })).toEqual(['Course x has no sections.']);
    const card = (change: Partial<typeof SECTION_1.card>) => sectionProblems({ ...SECTION_1, card: { ...SECTION_1.card, ...change } }).join('\n');
    expect(card({ names: ['Joy to the World', 'Twinkle, Twinkle'] })).toMatch(/doesn't offer its own tune/);
    expect(card({ names: ['Amazing Grace', 'Amazing Grace'] })).toMatch(/offers the name Amazing Grace twice/);
    expect(card({ names: ['Amazing Grace'] })).toMatch(/nothing to guess between/);
    expect(card({ beat: 0 })).toMatch(/at no speed/);
    expect(card({ chords: [{ beat: 4, notes: [48] }, { beat: 1, notes: [48] }] })).toMatch(/a chord out of order/);
    expect(card({ chords: [{ beat: 12, notes: [48] }] })).toMatch(/past the end/);
    expect(courseProblems({ id: 'x', title: 'X', sections: [SECTION_1, SECTION_1], planned: [] }).join('\n')).toMatch(/two sections called/);
  });

  it("a card that plays the wrong chord under a word, and a guess that gives another section's tune away", () => {
    const [, second] = THEORY.sections;
    if (!second) throw new Error('the course has no section 2');
    // The 5 chord's bar plays the 1.
    const wrong = { ...second, card: { ...second.card, chords: second.card.chords.map((chord, index) => (index === 1 ? { beat: chord.beat, notes: [43, 50, 55, 59] } : chord)) } };
    expect(sectionProblems(wrong).join('\n')).toMatch(/card doesn't play the 5 chord under its tune's note 4/);
    const telling = { ...SECTION_1, card: { ...SECTION_1.card, names: [...SECTION_1.card.names, second.tune.title] } };
    expect(courseProblems({ ...THEORY, sections: [telling, ...THEORY.sections.slice(1)] })).toEqual([`Section three-chords's card offers ${second.tune.title} as a name, which is section ${second.id}'s tune to earn.`]);
    const { warmup } = THEORY;
    if (!warmup) throw new Error('the course has no first visit');
    expect(courseProblems({ ...THEORY, warmup: { ...warmup, tune: { ...warmup.tune, names: [...warmup.tune.names, second.tune.title] } } })).toEqual([`The first visit offers ${second.tune.title} as a name, which is section ${second.id}'s tune to earn.`]);
  });

  it('a lesson tune that is on a card, plays the wrong chord, or is missing when a lesson asks about it', () => {
    const [extra] = THEORY.tunes ?? [];
    if (!extra) throw new Error('the course has no lesson tune');
    expect(courseProblems({ ...THEORY, tunes: [] }).join('\n')).toMatch(/Section six-minor asks about the tune loch-lomond, which the course has no way to play/);
    expect(courseProblems({ ...THEORY, tunes: [extra, extra] }).join('\n')).toMatch(/lists the lesson tune loch-lomond twice/);
    expect(courseProblems({ ...THEORY, tunes: [extra, { ...extra, id: 'amazing-grace' }] }).join('\n')).toMatch(/The lesson tune amazing-grace is a section's tune or the first visit's/);
    expect(courseProblems({ ...THEORY, tunes: [{ ...extra, chords: extra.chords.map((chord, index) => (index === 1 ? { ...chord, notes: [43, 50, 55, 59] } : chord)) }] }).join('\n')).toMatch(/The lesson tune loch-lomond doesn't play the 6m chord under its note 4/);
    expect(courseProblems({ ...THEORY, tunes: [{ ...extra, chords: [...extra.chords].reverse() }] }).join('\n')).toMatch(/has a chord out of order/);
  });

  it('a section that replaces one the course still holds, lists none of its lessons, or maps one to a lesson it lacks', () => {
    const { warmup } = THEORY;
    if (!warmup) throw new Error('the course has no first visit');
    const course = (section: SectionSpec) => courseProblems({ id: 'x', title: 'X', warmup, sections: [section], planned: [] });
    const fine: SectionSpec = { ...SECTION_1, id: 'new', replaces: [{ section: 'old', lessons: { 'old-1': 'one-chord', 'old-2': null } }] };
    expect(course(fine)).toEqual([]);
    expect(course({ ...fine, replaces: [{ section: 'new', lessons: { a: null } }] })).toEqual(['Section new replaces section new, which the course still holds.']);
    expect(course({ ...fine, replaces: [{ section: 'old', lessons: {} }] })).toEqual(['Section new replaces section old and lists none of its lessons.']);
    expect(course({ ...fine, replaces: [{ section: 'old', lessons: { 'old-1': 'nowhere' } }] })).toEqual(["Section new counts old's lesson old-1 as nowhere, which it doesn't have."]);
    const twice = courseProblems({ id: 'x', title: 'X', sections: [fine, { ...fine, id: 'other', tune: { ...fine.tune, id: 'other-tune' }, lessons: fine.lessons.map((lesson) => ({ ...lesson, id: `o-${lesson.id}` })), replaces: [{ section: 'old', lessons: { 'old-1': null } }] }], planned: [] });
    expect(twice).toContain('Course x has two sections that replace section old.');
  });
});
