import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/core/day';
import type { LocalDate } from '../../src/core/day';
import { THEORY } from '../../src/courses';
import { SECTION_1 } from '../../src/courses/theory';
import { STAND_IN, withStandIn } from '../support/sample-section';
import { buildDailyReview, buildLesson, courseProblems, questionById, sectionsBefore } from '../../src/engine';
import type { CourseSpec, ReviewAnswer, SectionSpec } from '../../src/engine';
import { askFor } from '../../src/lesson/asks';

const course = withStandIn(THEORY);
const DAY: LocalDate = '2026-12-07';
const NEXT = addDays(DAY, 1);
const miss = (questionId: string, day = DAY): ReviewAnswer => ({ questionId, correct: false, day });
const reviews = (history: readonly ReviewAnswer[], section: SectionSpec = STAND_IN, lesson = 2, earlier = sectionsBefore(course, section)) =>
  buildLesson(section, section.lessons[lesson]?.id ?? '', history, NEXT, 'run', earlier).items.filter((item) => item.review);

describe('what a finished section taught, in the section after it', () => {
  it('knows the sections before one', () => {
    expect(sectionsBefore(course, STAND_IN)).toEqual([SECTION_1]);
    expect(sectionsBefore(course, SECTION_1)).toEqual([]);
  });

  it('comes back when it is due, with its own section\'s answer tiles', () => {
    const [back] = reviews([miss('v1:nameChord:C:4:see')]);
    expect(back?.question.id).toBe('v1:nameChord:C:4:see');
    expect(back?.choices).toEqual(['1', '4', '5']);
    expect(reviews([miss('v1:nameChord:C:4:see')], STAND_IN, 2, [])).toHaveLength(0);
  });

  it("gives way to what the lesson's own section has due the same day, and takes no more than three places between them", () => {
    const own = ['v1:findNote:G:2', 'v1:findNote:G:3'];
    const old = ['v1:findNote:C:2', 'v1:findNote:C:3', 'v1:findNote:C:4'];
    const got = reviews([...old, ...own].map((id) => miss(id))).map(({ question }) => question.id);
    expect(got).toHaveLength(3);
    expect(got).toEqual(expect.arrayContaining(own));
    // What has waited longer still comes first, among what was not missed last: each of these was right on its first day and is due two days on.
    const right = (questionId: string, day: LocalDate): ReviewAnswer => ({ questionId, correct: true, day });
    expect(reviews([...old.map((id) => right(id, addDays(DAY, -9))), ...own.map((id) => right(id, addDays(DAY, -2)))]).map(({ question }) => question.id).sort()).toEqual(old);
    // And a miss from yesterday comes ahead of them, whichever section it is from.
    expect(reviews([...old.map((id) => right(id, addDays(DAY, -9))), miss('v1:findNote:C:5')]).map(({ question }) => question.id)[0]).toBe('v1:findNote:C:5');
  });

  it('never reaches forward, into a checkpoint, or for a question no lesson asks', () => {
    expect(reviews([miss('v1:findNote:G:2')], SECTION_1, 5)).toHaveLength(0);
    expect(reviews([miss('v1:findNote:C:2')], STAND_IN, 7)).toHaveLength(0);
    // Section 1's own tune is asked about in its mastery test and in no lesson of it.
    expect(reviews([miss('v1:tuneChord:C:amazing-grace:4')])).toHaveLength(0);
  });

  it('is in the daily review too', () => {
    const history = [miss('v1:nameChord:C:4:see'), miss('v1:findNote:G:2')];
    const ids = (earlier: readonly SectionSpec[]) => buildDailyReview(STAND_IN, history, NEXT, 'run', earlier).items.filter((item) => item.review).map(({ question }) => question.id).sort();
    expect(ids([SECTION_1])).toEqual(['v1:findNote:G:2', 'v1:nameChord:C:4:see']);
    expect(ids([])).toEqual(['v1:findNote:G:2']);
  });
});

describe('a question past the first section', () => {
  const asked = (id: string) => {
    const question = questionById(id);
    if (!question) throw new Error(id);
    return askFor({ question, review: false, choices: ['1', '4', '5'] });
  };

  it('carries its key beside its words, whichever section it is from', () => {
    for (const [id, text, key] of [
      ['v1:nameChord:G:1:see', 'Which chord is this?', 'G'], ['v1:nameNote:C:3', 'E is which number?', 'C'], ['v1:findNote:G:7', 'Tap the 7', 'G'], ['v1:findHome:C', 'Tap the 1', 'C'],
      ['v1:followChange:G:1:4:5', 'Build 1, then 4, then 5', 'G'], ['v1:spellChord:G:5', 'Build the 5 chord', 'G'], ['v1:spellChord:Am:4m', 'Build the 4m chord', 'A minor'],
    ] as const) expect(asked(id), id).toMatchObject({ text, key });
  });

  it('that moves a chord builds it in the key it knows, then in the new one', () => {
    expect(asked('v1:transposeChord:C:G:5')).toMatchObject({
      text: 'Build the 5 in both keys', key: 'C',
      steps: [{ want: [67, 71, 74], label: '5', key: 'C', right: 'In C the 5 chord is G, B, D.' }, { want: [62, 66, 69], label: '5', key: 'G', right: 'In G the 5 chord is D, F#, A.' }],
    });
  });

  it('sounds a note the lesson keyboard has', () => {
    const question = questionById('v1:hearNote:G:7');
    if (!question) throw new Error('no question');
    expect(askFor({ question, review: false, choices: ['7'] })).toMatchObject({ target: [66] });
  });
});

describe('the data check, across sections', () => {
  const second = (change: Partial<SectionSpec>): CourseSpec => ({ ...THEORY, sections: [SECTION_1, { ...STAND_IN, ...change }] });

  it('names a lesson or a tune two sections share', () => {
    const lessons = STAND_IN.lessons.map((lesson, i) => (i === 0 ? { ...lesson, id: 'one-chord' } : lesson));
    expect(courseProblems(second({ lessons })).join('\n')).toMatch(/lessons called one-chord in two sections/);
    expect(courseProblems(second({ tune: { ...STAND_IN.tune, id: SECTION_1.tune.id } })).join('\n')).toMatch(/two sections on the tune amazing-grace/);
  });

  it('names a tune that has not got a stop for each lesson, and a teaching screen off the keyboard', () => {
    expect(courseProblems(second({ tune: { ...STAND_IN.tune, stops: STAND_IN.tune.stops.slice(1) } })).join('\n')).toMatch(/has 8 lessons, and its ridge has 7 stops/);
    const lessons = STAND_IN.lessons.map((lesson, i) => (i === 0 && lesson.teach ? { ...lesson, teach: { ...lesson.teach, parts: [{ label: '7', notes: [78] }] } } : lesson));
    expect(courseProblems(second({ lessons })).join('\n')).toMatch(/teaches 7 on keys/);
  });
});
