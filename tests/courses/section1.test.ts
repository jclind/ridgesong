import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/core/day';
import type { LocalDate } from '../../src/core/day';
import type { ProgressEvent, Run } from '../../src/core/events';
import { COURSES, THEORY } from '../../src/courses';
import { SECTION_1 } from '../../src/courses/theory';
import {
  CHOICES, FEWEST_CHOICES, LESSON_LENGTH, LESSON_REVIEWS, answerMode, buildDailyReview, buildLesson, createQuestion, dueQuestionIds,
  inputsForRun, isListening, lessonNumber, lessonPool, mayAsk, opensAt, questionById, reviewKey, sectionPool, seededRandom, taughtIn,
  sectionProblems,
} from '../../src/engine';
import type { BuiltLesson, LessonSpec, Question, ReviewAnswer } from '../../src/engine';

const section = SECTION_1;
const DAY: LocalDate = '2026-12-07';
const NEXT = addDays(DAY, 1);
const SEEDS = Array.from({ length: 60 }, (_, index) => `run-${index}`);
const ids = (lesson: BuiltLesson) => lesson.items.map((item) => item.question.id);
const answer = (question: Question | string, correct: boolean, day: LocalDate): ReviewAnswer => ({ questionId: typeof question === 'string' ? question : question.id, correct, day });
const numbered = section.lessons.map((lesson, index) => ({ lesson, at: index + 1 }));

/** Every question the section could ever show: the lesson pools and the mastery test's own. */
const everything: readonly Question[] = [...sectionPool(section), ...section.testOnly.map(createQuestion)];
/** The worst case for the builders: every question was missed yesterday, and so is due today. */
const allMissed = everything.map((question) => answer(question, false, DAY));
/** Histories a lesson might be built on. */
const histories: readonly (readonly ReviewAnswer[])[] = [[], allMissed, everything.map((question) => answer(question, true, addDays(DAY, -1)))];

/**
 * Lessons whose whole pool holds fewer than ten different questions. Only these may repeat
 * a question. Today there are none: add a lesson's ID here if its pool is cut below ten.
 */
const SMALL_POOL_LESSONS: readonly string[] = [];

describe('section 1 as data', () => {
  it('is in the theory course, filed under the key saved progress uses', () => {
    expect(COURSES.theory).toBe(THEORY);
    expect(THEORY.sections).toEqual([section]);
    expect(section.key).toBe('C');
  });

  it('has nine lessons in the proposed order, the ninth a checkpoint', () => {
    expect(section.lessons.map((lesson) => lesson.title)).toEqual([
      'The scale numbers', 'The 1 chord', 'The 5 chord', 'The 4 chord', 'Minor chords: 2 and 6',
      'The 3 minor and all six', 'Hear 1, 4 and 5', 'Move it to G', 'Checkpoint',
    ]);
    expect(section.lessons.map((lesson) => lesson.kind)).toEqual([...Array<string>(8).fill('lesson'), 'checkpoint']);
    expect(new Set(section.lessons.map((lesson) => lesson.id)).size).toBe(9);
  });

  it('teaches each idea once, and "find home" before lesson 1', () => {
    const taught = [...section.before, ...section.lessons.flatMap((lesson) => lesson.teaches)];
    expect(new Set(taught).size).toBe(taught.length);
    expect(new Set([...taught, ...section.after])).toEqual(new Set(section.ideas.map((idea) => idea.id)));
    expect(taughtIn(section, 'home')).toBe(0);
    expect(taughtIn(section, 'scale')).toBe(1);
    expect(taughtIn(section, 'tune')).toBe(Infinity);
  });

  it('lists the six chords it teaches, each with an idea a lesson teaches', () => {
    expect(section.chords.map((item) => item.chord)).toEqual(['1', '2m', '3m', '4', '5', '6m']);
    for (const item of section.chords) expect(taughtIn(section, item.idea)).toBeLessThan(Infinity);
  });

  it.each(numbered)('lesson $at has ten places and may review only ideas taught before it', ({ lesson, at }) => {
    expect(lesson.slots).toHaveLength(LESSON_LENGTH);
    for (const slot of lesson.slots) expect(slot.pool.length).toBeGreaterThan(0);
    for (const idea of lesson.reviews) expect(taughtIn(section, idea)).toBeLessThan(at);
    expect(new Set(lesson.reviews).size).toBe(lesson.reviews.length);
    expect(lesson.slots.filter((slot) => slot.yields).length).toBe(lesson.kind === 'checkpoint' ? 0 : lesson.review ? 5 : LESSON_REVIEWS);
  });

  it('knows which of its questions it is about, and that others are not its own', () => {
    for (const question of everything) expect(section.ideasOf(question)?.length).toBeGreaterThan(0);
    for (const id of ['v1:findHome:G', 'v1:spellChord:D:1', 'v1:spellChord:C:7dim', 'v1:nameChord:C:5-7:hear', 'v1:hearNote:G:3', 'v1:followChange:C:1:7dim', 'v1:transposeChord:C:D:1']) {
      const question = questionById(id);
      expect(question).not.toBeNull();
      expect(section.ideasOf(question as Question)).toBeNull();
    }
  });
});

describe('no lesson asks about an idea before the lesson that teaches it', () => {
  it.each(numbered)('lesson $at: every question its places can draw is about ideas taught by then', ({ lesson, at }) => {
    for (const question of lessonPool(lesson)) {
      const ideas = section.ideasOf(question);
      expect(ideas, question.id).not.toBeNull();
      for (const idea of ideas ?? []) expect(taughtIn(section, idea), `${question.id} needs ${idea}`).toBeLessThanOrEqual(at);
    }
  });

  it.each(numbered)('lesson $at: every lesson built, on any history, asks only what may be asked there', ({ lesson, at }) => {
    for (const history of histories) for (const seed of SEEDS) {
      for (const item of buildLesson(section, lesson.id, history, NEXT, seed).items) expect(mayAsk(section, at, item.question), item.question.id).toBe(true);
    }
  });

  it('keeps a named change out until every chord in it is known', () => {
    const first = (steps: string) => opensAt(section, questionById(`v1:followChange:C:${steps}`) as Question);
    expect(first('1:4:5')).toBe(4);
    expect(first('1:6m:4')).toBe(5);
    expect(first('1:3m:4')).toBe(6);
    for (const { lesson, at } of numbered) {
      for (const question of lessonPool(lesson)) if (question.kind === 'followChange') expect(at).toBeGreaterThanOrEqual(4);
    }
  });

  it('never asks about the tune in a lesson, since the tune is hidden until the section ends', () => {
    expect(section.testOnly.map((spec) => spec.kind)).toEqual(Array<string>(7).fill('tuneChord'));
    for (const question of sectionPool(section)) expect(question.kind).not.toBe('tuneChord');
    for (const spec of section.testOnly) expect(opensAt(section, createQuestion(spec))).toBe(Infinity);
  });
});

describe('no blind listening question appears before its delay has passed', () => {
  it('opens each listening question a set number of lessons after its idea is taught', () => {
    const opens = (id: string) => opensAt(section, questionById(id) as Question);
    // Notes wait one lesson. Chords wait two.
    expect(opens('v1:hearNote:C:3')).toBe(taughtIn(section, 'scale') + 1);
    expect(opens('v1:nameChord:C:1:hear')).toBe(4);
    expect(opens('v1:nameChord:C:5:hear')).toBe(5);
    expect(opens('v1:nameChord:C:4:hear')).toBe(6);
    expect(opens('v1:nameChord:C:2m:hear')).toBe(7);
    expect(opens('v1:nameChord:C:6m:hear')).toBe(7);
    expect(opens('v1:nameChord:C:3m:hear')).toBe(8);
    // Seeing a chord has no wait.
    expect(opens('v1:nameChord:C:3m:see')).toBe(6);
  });

  it.each(numbered)('lesson $at: no place can draw a listening question that is still inside its delay', ({ lesson, at }) => {
    for (const question of lessonPool(lesson)) {
      if (!isListening(question)) continue;
      for (const idea of section.ideasOf(question) ?? []) {
        const delay = section.ideas.find((item) => item.id === idea)?.listeningDelay ?? 0;
        expect(taughtIn(section, idea) + delay, `${question.id} in lesson ${at}`).toBeLessThanOrEqual(at);
      }
    }
  });

  it('gives every idea a delay of at least one lesson if a listening question asks about it', () => {
    for (const question of sectionPool(section).filter(isListening)) {
      for (const idea of section.ideasOf(question) ?? []) expect(section.ideas.find((item) => item.id === idea)?.listeningDelay).toBeGreaterThanOrEqual(1);
    }
  });

  it('tests by ear, at the checkpoint, only what has passed its delay', () => {
    const at = lessonNumber(section, 'checkpoint');
    for (const seed of SEEDS) {
      for (const item of buildLesson(section, 'checkpoint', allMissed, NEXT, seed).items) if (isListening(item.question)) expect(opensAt(section, item.question)).toBeLessThanOrEqual(at);
    }
  });
});

describe('each lesson has ten questions', () => {
  it('names the lessons whose pool is smaller than ten', () => {
    const small = section.lessons.filter((lesson) => lessonPool(lesson).length < LESSON_LENGTH).map((lesson) => lesson.id);
    expect(small).toEqual(SMALL_POOL_LESSONS);
  });

  it.each(numbered)('lesson $at: ten questions, and a repeat only if the lesson is named above', ({ lesson }) => {
    for (const history of histories) for (const seed of SEEDS) {
      const built = buildLesson(section, lesson.id, history, NEXT, seed);
      expect(built.items).toHaveLength(LESSON_LENGTH);
      if (!SMALL_POOL_LESSONS.includes(lesson.id)) expect(new Set(ids(built)).size, `${lesson.id} ${seed}`).toBe(LESSON_LENGTH);
    }
  });

  it('builds the same lesson from the same run ID, and different lessons from different ones', () => {
    for (const lesson of section.lessons) {
      expect(buildLesson(section, lesson.id, allMissed, NEXT, 'same')).toEqual(buildLesson(section, lesson.id, allMissed, NEXT, 'same'));
    }
    const orders = new Set(SEEDS.map((seed) => ids(buildLesson(section, 'scale-numbers', [], NEXT, seed)).join(' ')));
    expect(orders.size).toBeGreaterThan(10);
  });

  it('asks about the new idea first', () => {
    for (const lesson of section.lessons.filter((item) => item.teaches.length)) {
      for (const seed of SEEDS) {
        const first = buildLesson(section, lesson.id, [], NEXT, seed).items[0]?.question as Question;
        expect(section.ideasOf(first)?.some((idea) => lesson.teaches.includes(idea)), `${lesson.id}: ${first.id}`).toBe(true);
      }
    }
  });
});

describe('reviews never exceed three and never include an idea still inside its delay', () => {
  it('caps an ordinary lesson at three reviews', () => {
    expect(LESSON_REVIEWS).toBe(3);
    expect(LESSON_LENGTH).toBe(10);
  });

  const reviewsOf = (lesson: LessonSpec, history: readonly ReviewAnswer[], seed: string) => buildLesson(section, lesson.id, history, NEXT, seed).items.filter((item) => item.review);

  it.each(numbered.filter(({ lesson }) => !lesson.review))('lesson $at: at most three, each one due, allowed here, and past its delay', ({ lesson, at }) => {
    // A chord heard comes back in a spacing not asked before, so what is due goes by family.
    const due = new Set(dueQuestionIds(allMissed, NEXT).map(reviewKey));
    for (const seed of SEEDS) {
      const reviews = reviewsOf(lesson, allMissed, seed);
      expect(reviews.length).toBeLessThanOrEqual(3);
      for (const { question } of reviews) {
        expect(due.has(reviewKey(question.id))).toBe(true);
        expect(mayAsk(section, at, question), `${question.id} in lesson ${at}`).toBe(true);
        for (const idea of section.ideasOf(question) ?? []) expect(lesson.reviews).toContain(idea);
      }
    }
  });

  it('takes three when three or more are waiting, and fewer when fewer are', () => {
    const lesson = section.lessons[3] as LessonSpec;
    expect(reviewsOf(lesson, allMissed, 'a')).toHaveLength(3);
    const two = [answer('v1:findNote:C:2', false, DAY), answer('v1:spellChord:C:1', false, DAY)];
    expect(reviewsOf(lesson, two, 'a').map((item) => item.question.id).sort()).toEqual(['v1:findNote:C:2', 'v1:spellChord:C:1']);
    expect(reviewsOf(lesson, [], 'a')).toHaveLength(0);
    expect(reviewsOf(lesson, two, 'a')).toHaveLength(2);
  });

  it('leaves a due listening question out of a lesson that comes before its delay has passed', () => {
    // Hearing the 3 minor opens at lesson 8. A miss on it must not come back in lesson 7.
    const early = [answer('v1:nameChord:C:3m:hear', false, DAY)];
    expect(reviewsOf(section.lessons[6] as LessonSpec, early, 'a')).toHaveLength(0);
    // It comes back as the same chord in the same key, spaced another way.
    expect(reviewsOf(section.lessons[7] as LessonSpec, early, 'a').map((item) => item.question.id)).toEqual([expect.stringMatching(/^v2:nameChord:C:3m:hear:(low|mid|wide)$/)]);
    // Hearing a note opens at lesson 2, so lesson 1 never reviews one.
    expect(reviewsOf(section.lessons[0] as LessonSpec, [answer('v1:hearNote:C:5', false, DAY)], 'a')).toHaveLength(0);
  });

  it('leaves out what is not due yet, what the section does not teach, and what this build cannot rebuild', () => {
    const lesson = section.lessons[7] as LessonSpec;
    const history = [
      answer('v1:spellChord:C:1', true, DAY), answer('v1:spellChord:D:1', false, DAY), answer('v9:spellChord:C:1', false, DAY),
      answer('not an id', false, DAY), answer('v1:tuneChord:C:amazing-grace:4', false, DAY),
    ];
    expect(reviewsOf(lesson, history, 'a')).toHaveLength(0);
  });

  it('takes the most overdue first', () => {
    const lesson = section.lessons[5] as LessonSpec;
    const history = [
      answer('v1:spellChord:C:1', false, addDays(DAY, -5)), answer('v1:findNote:C:2', false, addDays(DAY, -4)), answer('v1:spellChord:C:5', false, addDays(DAY, -3)),
      answer('v1:spellChord:C:4', false, DAY), answer('v1:findNote:C:7', false, DAY),
    ];
    expect(reviewsOf(lesson, history, 'a').map((item) => item.question.id).sort()).toEqual(['v1:findNote:C:2', 'v1:spellChord:C:1', 'v1:spellChord:C:5']);
  });

  it('takes no reviews at the checkpoint, whose mix is fixed', () => {
    for (const seed of SEEDS) expect(reviewsOf(section.lessons[8] as LessonSpec, allMissed, seed)).toHaveLength(0);
  });
});

describe('the review lesson', () => {
  const lesson = section.lessons.find((item) => item.review) as LessonSpec;
  const reviewsOf = (history: readonly ReviewAnswer[], seed = 'a') => buildLesson(section, lesson.id, history, NEXT, seed).items.filter((item) => item.review).map((item) => item.question.id);

  it('is the seventh, and the only one', () => {
    expect(section.lessons.filter((item) => item.review)).toEqual([section.lessons[6]]);
  });

  it('is half by ear, and half questions from before', () => {
    for (const seed of SEEDS) {
      const { items } = buildLesson(section, lesson.id, allMissed, NEXT, seed);
      expect(items.map((item) => item.review)).toEqual([false, true, false, true, false, true, false, true, false, true]);
      for (const item of items) expect(isListening(item.question)).toBe(!item.review);
      for (const item of items) expect(mayAsk(section, 7, item.question)).toBe(true);
    }
  });

  it('takes what is due, then what was missed most, then what was seen longest ago, and asks nothing twice', () => {
    const history = [
      answer('v1:findNote:C:2', false, DAY),
      // Not due: missed on one day, on two days, and never, and right since.
      answer('v1:spellChord:C:5', false, addDays(DAY, -9)), answer('v1:spellChord:C:5', true, DAY),
      answer('v1:spellChord:C:4', false, addDays(DAY, -9)), answer('v1:spellChord:C:4', false, addDays(DAY, -8)), answer('v1:spellChord:C:4', true, DAY),
      answer('v1:nameNote:C:3', true, addDays(DAY, -1)), answer('v1:nameNote:C:3', true, DAY), answer('v1:nameNote:C:6', true, DAY),
      answer('v1:nameNote:C:5', true, addDays(DAY, -1)), answer('v1:nameNote:C:5', true, addDays(DAY, 0)),
      answer('v1:findNote:C:7', true, DAY),
    ].filter(({ questionId }) => questionId !== 'v1:nameNote:C:5');
    const got = reviewsOf(history);
    expect(got.slice(0, 3)).toEqual(['v1:findNote:C:2', 'v1:nameNote:C:3', 'v1:spellChord:C:4']);
    expect(got[3]).toBe('v1:spellChord:C:5');
    expect(got).toHaveLength(5);
    for (const seed of SEEDS) expect(new Set(ids(buildLesson(section, lesson.id, history, NEXT, seed))).size).toBe(LESSON_LENGTH);
  });

  it('asks its own questions, with none said to be from before, for a learner with nothing to review', () => {
    expect(reviewsOf([])).toEqual([]);
  });

  it('by ear, asks what is due first', () => {
    const missed = ['v1:hearNote:C:2', 'v1:hearNote:C:6'];
    for (const seed of SEEDS) expect(ids(buildLesson(section, lesson.id, missed.map((id) => answer(id, false, DAY)), NEXT, seed))).toEqual(expect.arrayContaining(missed));
  });

  it('leaves out what it may not ask yet', () => {
    expect(reviewsOf([answer('v1:nameChord:C:3m:hear', false, DAY), answer('v1:spellChord:G:1', false, DAY)])).toEqual([]);
  });
});

describe('a lesson\'s own questions', () => {
  it('are ones the learner has never had, while its pools have any', () => {
    // Lesson 2 asks four notes by ear, and three of the seven have been heard.
    const heard = ['v1:hearNote:C:1', 'v1:hearNote:C:2', 'v1:hearNote:C:3'];
    for (const seed of SEEDS) {
      const asked = ids(buildLesson(section, 'chord-1', heard.map((id) => answer(id, true, DAY)), DAY, seed));
      expect(asked.filter((id) => heard.includes(id))).toEqual([]);
    }
  });
});

describe('the checkpoint', () => {
  it('is five by ear, three spelling, and two naming or transfer questions, every time', () => {
    const spelling = (question: Question) => (question.kind === 'spellChord' || question.kind === 'followChange') && question.key === section.key;
    for (const seed of SEEDS) {
      const asked = buildLesson(section, 'checkpoint', allMissed, NEXT, seed).items.map((item) => item.question);
      expect(asked).toHaveLength(10);
      expect(new Set(asked.map(({ id }) => id)).size).toBe(10);
      expect(asked.filter(spelling)).toHaveLength(3);
      expect(asked.filter(isListening)).toHaveLength(5);
      // Three chords and two notes.
      expect(asked.filter((question) => question.kind === 'hearNote')).toHaveLength(2);
    }
  });

  it('can\'t be passed by building alone, and the course check holds every checkpoint to that', () => {
    // Eight right pass it, and five places are by ear, so at least three of them have to be right.
    expect(sectionProblems(section)).toEqual([]);
    const last = section.lessons.at(-1);
    if (!last) throw new Error('no checkpoint');
    const [first, ...rest] = last.slots;
    const fewer = { ...section, lessons: [...section.lessons.slice(0, -1), { ...last, slots: [{ ...first, pool: section.lessons[0]?.slots[0]?.pool ?? [] }, ...rest] }] };
    expect(sectionProblems(fewer).join('\n')).toMatch(/is a checkpoint with 4 of its 10 places by ear, and half have to be/);
  });
});

describe('answer tiles', () => {
  const taughtBy = (at: number) => section.chords.filter((item) => taughtIn(section, item.idea) <= at).map((item) => item.chord as string);

  it('come with every label question and no tap question', () => {
    for (const { lesson, at } of numbered) for (const seed of SEEDS.slice(0, 20)) {
      for (const item of buildLesson(section, lesson.id, allMissed, NEXT, seed).items) {
        if (answerMode(item.question) !== 'label') {
          expect(item.choices).toBeUndefined();
          continue;
        }
        // A note question has four of the seven numbers. A chord question has the chords taught so far, up to four.
        const chord = item.question.kind === 'nameChord' || item.question.kind === 'tuneChord';
        const tiles = chord ? Math.min(CHOICES, Math.max(FEWEST_CHOICES, taughtBy(at).length)) : CHOICES;
        expect(item.choices).toHaveLength(tiles);
        expect(new Set(item.choices).size).toBe(tiles);
        expect(item.choices).toContain(item.question.answer);
        expect([...(item.choices ?? [])].sort((a, b) => parseInt(a, 10) - parseInt(b, 10))).toEqual(item.choices);
      }
    }
  });

  it('never name a chord the lesson has not reached, once two chords are taught', () => {
    for (const { lesson, at } of numbered.filter((entry) => taughtBy(entry.at).length >= FEWEST_CHOICES)) {
      for (const seed of SEEDS.slice(0, 20)) {
        for (const history of [[], allMissed]) for (const item of buildLesson(section, lesson.id, history, NEXT, seed).items) {
          if (item.question.kind === 'nameChord') for (const choice of item.choices ?? []) expect(taughtBy(at)).toContain(choice);
        }
      }
    }
  });

  it('are the one chord taught and the next to come, in the lesson that teaches the first chord', () => {
    const first = numbered.find((entry) => taughtBy(entry.at).length === 1);
    expect(first?.lesson.id).toBe('chord-1');
    const tiles = SEEDS.slice(0, 20).flatMap((seed) => buildLesson(section, 'chord-1', [], NEXT, seed).items.filter((item) => item.question.kind === 'nameChord').map((item) => item.choices?.join()));
    expect(new Set(tiles)).toEqual(new Set(['1,5']));
  });

  it('are three in the lesson with three chords taught, and four from the lesson with five', () => {
    const counts = (id: string) => new Set(SEEDS.slice(0, 20).flatMap((seed) => buildLesson(section, id, [], NEXT, seed).items.filter((item) => item.question.kind === 'nameChord').map((item) => item.choices?.length)));
    expect(counts('chord-4')).toEqual(new Set([3]));
    expect(counts('minor-2-6')).toEqual(new Set([4]));
  });
});

describe('the daily review lesson', () => {
  const reviews = (built: BuiltLesson) => built.items.filter((item) => item.review).map((item) => item.question.id);

  it('gives ten questions the day after a learner answered everything right', () => {
    const perfect = sectionPool(section).map((question) => answer(question, true, DAY));
    // Nothing is due: a first right answer comes back in two days.
    expect(dueQuestionIds(perfect, NEXT)).toEqual([]);
    for (const seed of SEEDS) {
      const built = buildDailyReview(section, perfect, NEXT, seed);
      expect(built.lesson).toBeNull();
      expect(built.items).toHaveLength(LESSON_LENGTH);
      expect(new Set(ids(built)).size).toBe(LESSON_LENGTH);
      expect(reviews(built)).toEqual([]);
    }
  });

  it('is never empty: not with no history, not twice in one day', () => {
    expect(buildDailyReview(section, [], DAY, 'a').items).toHaveLength(LESSON_LENGTH);
    const again = sectionPool(section).slice(0, 10).map((question) => answer(question, true, NEXT));
    expect(buildDailyReview(section, again, NEXT, 'b').items).toHaveLength(LESSON_LENGTH);
  });

  it('takes every due review first, with no cap of three', () => {
    const missed = sectionPool(section).slice(0, 7);
    const history = [...sectionPool(section).map((question) => answer(question, true, DAY)), ...missed.map((question) => answer(question, false, DAY))];
    const built = buildDailyReview(section, history, NEXT, 'a');
    expect(reviews(built).sort()).toEqual(missed.map((question) => question.id).sort());
    expect(built.items).toHaveLength(LESSON_LENGTH);
    expect(new Set(ids(built)).size).toBe(LESSON_LENGTH);
  });

  it('is all reviews but the last when ten or more are due, the most overdue first', () => {
    const pool = sectionPool(section);
    const old = pool.slice(0, 6).map((question) => answer(question, false, addDays(DAY, -3)));
    const recent = pool.slice(6, 20).map((question) => answer(question, false, DAY));
    const built = buildDailyReview(section, [...recent, ...old], NEXT, 'a');
    expect(reviews(built)).toHaveLength(LESSON_LENGTH - 1);
    for (const question of pool.slice(0, 6)) expect(ids(built)).toContain(question.id);
  });

  it('fills the rest with what was never met, then with what was seen longest ago, and not with the same old misses', () => {
    const pool = sectionPool(section);
    const [twice, ...others] = pool as [Question, ...Question[]];
    const history = [
      // Missed on two days, then answered right yesterday, so it isn't due today.
      answer(twice, false, addDays(DAY, -9)), answer(twice, false, addDays(DAY, -8)), answer(twice, true, DAY),
      // Ten questions were never met. The rest were answered right yesterday.
      ...others.slice(10).map((question) => answer(question, true, DAY)),
    ];
    expect(dueQuestionIds(history, NEXT)).toEqual([]);
    const unmet = new Set(others.slice(0, 10).map((question) => question.id));
    for (const seed of SEEDS) expect(ids(buildDailyReview(section, history, NEXT, seed)).filter((id) => unmet.has(id))).toHaveLength(9);
  });

  it('day after day, for a month, asks what is due and shows few of the questions it asked the day before', () => {
    const random = seededRandom('month');
    const log: ReviewAnswer[] = everything.map((question) => answer(question, random() > 0.15, DAY));
    let before = new Set<string>();
    let repeats = 0;
    for (let on = 1; on <= 30; on++) {
      const today = addDays(DAY, on);
      const asked = ids(buildDailyReview(section, log, today, `day-${on}`));
      expect(new Set(asked).size).toBe(LESSON_LENGTH);
      const due = new Set(dueQuestionIds(log, today));
      repeats += asked.filter((id) => before.has(id) && !due.has(id)).length;
      before = new Set(asked);
      for (const id of asked) log.push(answer(id, random() > 0.15, today));
    }
    expect(repeats).toBe(0);
  });

  it('then fills with the questions seen longest ago', () => {
    const pool = sectionPool(section);
    // Every question has three right days behind it and none is due. Ten were last seen two days ago, the rest yesterday.
    const stale = pool.slice(5, 15);
    const history = pool.flatMap((question) => [
      answer(question, true, addDays(DAY, -20)), answer(question, true, addDays(DAY, -10)),
      answer(question, true, stale.includes(question) ? addDays(DAY, -2) : DAY),
    ]);
    expect(dueQuestionIds(history, NEXT)).toEqual([]);
    const old = new Set<string>(stale.map((question) => question.id));
    for (const seed of SEEDS) expect(ids(buildDailyReview(section, history, NEXT, seed)).filter((id) => old.has(id))).toHaveLength(9);
  });

  it('ends on the tune, with the question about it that is due, or the one seen longest ago', () => {
    const tune = (stop: number) => `v1:tuneChord:C:amazing-grace:${stop}`;
    for (const seed of SEEDS) {
      const kinds = buildDailyReview(section, allMissed, NEXT, seed).items.map((item) => item.question.kind);
      expect(kinds.filter((kind) => kind === 'tuneChord')).toHaveLength(1);
      expect(kinds.at(-1)).toBe('tuneChord');
    }
    expect(ids(buildDailyReview(section, [answer(tune(6), false, DAY)], NEXT, 'a')).at(-1)).toBe(tune(6));
    const seen = section.testOnly.map(createQuestion).map((question) => answer(question, true, question.id === tune(4) ? addDays(DAY, -1) : DAY));
    expect(ids(buildDailyReview(section, seen, DAY, 'a')).at(-1)).toBe(tune(4));
  });

  it('ends on an earlier section\'s tune when its own has no questions', () => {
    const second = { ...section, id: 'second', testOnly: [] };
    expect(buildDailyReview(second, [], NEXT, 'a', [section]).items.at(-1)?.question.kind).toBe('tuneChord');
    expect(buildDailyReview(second, [], NEXT, 'a').items).toHaveLength(LESSON_LENGTH);
  });

  it('skips due questions it cannot rebuild or that belong to another section', () => {
    const history = [answer('v9:spellChord:C:1', false, DAY), answer('v1:spellChord:D:1', false, DAY), answer('junk', false, DAY)];
    const built = buildDailyReview(section, history, NEXT, 'a');
    expect(reviews(built)).toEqual([]);
    expect(built.items).toHaveLength(LESSON_LENGTH);
  });

  it('builds the same lesson from the same run ID', () => {
    expect(buildDailyReview(section, allMissed, NEXT, 'same')).toEqual(buildDailyReview(section, allMissed, NEXT, 'same'));
    expect(new Set(SEEDS.map((seed) => ids(buildDailyReview(section, [], NEXT, seed)).join(' '))).size).toBeGreaterThan(10);
  });
});

describe('a run that is reloaded partway builds the same questions', () => {
  let clock = Date.parse('2026-12-08T15:00:00Z');
  const event = (run: Run, questionId: string, correct: boolean, day: LocalDate): ProgressEvent => {
    clock += 1000;
    return { id: `e${clock}`, day, at: clock, type: 'answer', run, questionId: questionId as `v${number}:${string}`, correct };
  };
  const earlier: Run = { kind: 'lesson', id: 'earlier', section: 'c', lesson: 'chord-4' };
  /** Yesterday: every question in the section missed, so plenty is due today. */
  const log = (): ProgressEvent[] => sectionPool(section).map((question) => event(earlier, question.id, false, DAY));

  it.each(numbered)('lesson $at, after each answer, the answers right or wrong', ({ lesson }) => {
    for (const correct of [true, false]) {
      const run: Run = { kind: 'lesson', id: `run-${lesson.id}-${correct}`, section: 'c', lesson: lesson.id };
      const events = log();
      const start = inputsForRun(events, run.id, NEXT);
      const first = buildLesson(section, lesson.id, start.answers, start.today, run.id);
      for (const item of first.items) {
        events.push(event(run, item.question.id, correct, NEXT));
        const again = inputsForRun(events, run.id, NEXT);
        expect(buildLesson(section, lesson.id, again.answers, again.today, run.id)).toEqual(first);
      }
    }
  });

  it('the daily review, after each answer', () => {
    for (const events of [log(), [] as ProgressEvent[]]) {
      const run: Run = { kind: 'review', id: `review-${events.length}` };
      const start = inputsForRun(events, run.id, NEXT);
      const first = buildDailyReview(section, start.answers, start.today, run.id);
      for (const item of first.items) {
        events.push(event(run, item.question.id, true, NEXT));
        const again = inputsForRun(events, run.id, NEXT);
        expect(buildDailyReview(section, again.answers, again.today, run.id)).toEqual(first);
      }
    }
  });

  it('even when it is reloaded after midnight, or after another lesson was done in between', () => {
    const run: Run = { kind: 'lesson', id: 'late', section: 'c', lesson: 'chord-4' };
    const other: Run = { kind: 'lesson', id: 'other', section: 'c', lesson: 'chord-5' };
    const events = log();
    const start = inputsForRun(events, run.id, NEXT);
    const first = buildLesson(section, 'chord-4', start.answers, start.today, run.id);
    events.push(event(run, ids(first)[0] as string, true, NEXT));
    expect(first.items.filter((item) => item.review)).toHaveLength(3);
    // Other runs answer everything that was due, and the day turns over.
    for (const question of sectionPool(section)) events.push(event(other, question.id, true, NEXT));
    const tomorrow = addDays(NEXT, 1);
    const again = inputsForRun(events, run.id, tomorrow);
    expect(again.today).toBe(NEXT);
    expect(buildLesson(section, 'chord-4', again.answers, again.today, run.id)).toEqual(first);
    // Built on the log as it is now, the same run would ask something else. That is the trap.
    expect(buildLesson(section, 'chord-4', events.filter((item) => item.type === 'answer'), tomorrow, run.id)).not.toEqual(first);
  });

  it('a run with no answers yet builds on the whole log and on today', () => {
    const events = log();
    const start = inputsForRun(events, 'fresh', NEXT);
    expect(start.today).toBe(NEXT);
    expect(start.answers).toHaveLength(events.length);
  });
});
