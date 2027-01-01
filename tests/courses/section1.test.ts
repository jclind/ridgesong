import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/core/day';
import type { LocalDate } from '../../src/core/day';
import type { ProgressEvent, Run } from '../../src/core/events';
import { COURSES, THEORY } from '../../src/courses';
import { SECTION_1 } from '../../src/courses/theory';
import {
  CHOICES, FEWEST_CHOICES, LESSON_LENGTH, LESSON_REVIEWS, answerMode, buildDailyReview, buildLesson, createQuestion, dueQuestionIds,
  inputsForRun, isGuided, isListening, lessonNumber, lessonPool, mayAsk, opensAt, questionById, reviewKey, sectionPool, seededRandom, taughtIn,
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
 * Lessons whose whole pool holds fewer different questions than the lesson has places. Only these may repeat
 * a question. Today there are none, and none may be added: a sitting's stats and its saved
 * answers go by question, so one asked twice in a sitting counts once.
 */
const SMALL_POOL_LESSONS: readonly string[] = [];

describe('section 1 as data', () => {
  it('is in the theory course, filed under the key saved progress uses', () => {
    expect(COURSES.theory).toBe(THEORY);
    expect(THEORY.sections[0]).toBe(section);
    expect(section.key).toBe('C');
  });

  it('has eight lessons in the planned order, the fifth for practice and the eighth a checkpoint', () => {
    expect(section.lessons.map((lesson) => lesson.title)).toEqual([
      'The 1 chord', 'The 5 chord', 'The 4 chord', 'The low note', 'Practice by ear', 'Hear a change', 'Charts and tunes', 'Checkpoint',
    ]);
    // Home's card has one line for a title on a phone 320 px wide, and a longer one pushes home past the screen.
    for (const lesson of section.lessons) expect(lesson.title.length, lesson.title).toBeLessThanOrEqual(17);
  });

  it('keeps each teaching screen short enough for the shortest phone: a title on one line and about four lines of words', () => {
    // Measured on phones 320 by 568 and 375 by 548: a title that wraps, or words past this length, make the screen scroll.
    for (const lesson of section.lessons) {
      if (!lesson.teach) continue;
      expect(lesson.teach.title.length, lesson.teach.title).toBeLessThanOrEqual(17);
      expect(lesson.teach.text.length, lesson.teach.title).toBeLessThanOrEqual(125);
    }
    expect(section.lessons.map((lesson) => lesson.id)).toEqual(['one-chord', 'five-chord', 'four-chord', 'low-note', 's1-practice', 'hear-a-change', 'charts-and-tunes', 's1-checkpoint']);
    expect(section.lessons.map((lesson) => lesson.kind)).toEqual([...Array<string>(7).fill('lesson'), 'checkpoint']);
    expect(section.lessons.map((lesson) => Boolean(lesson.teach))).toEqual([true, false, true, true, false, true, true, false]);
  });

  it('says what a lesson finished in the section it replaced counts as', () => {
    expect(section.replaces).toEqual([{
      section: 'c', whole: true,
      lessons: { 'scale-numbers': null, 'chord-1': 'one-chord', 'chord-5': 'five-chord', 'chord-4': 'four-chord', 'minor-2-6': null, 'minor-3-all-six': null, 'hear-1-4-5': null, 'move-to-g': null, checkpoint: null },
    }]);
  });

  it('teaches each idea once, and "find home" before lesson 1', () => {
    const taught = [...section.before, ...section.lessons.flatMap((lesson) => lesson.teaches)];
    expect(new Set(taught).size).toBe(taught.length);
    expect(new Set([...taught, ...section.after])).toEqual(new Set(section.ideas.map((idea) => idea.id)));
    expect(taughtIn(section, 'home')).toBe(0);
    expect(taughtIn(section, 'scale')).toBe(1);
    expect(taughtIn(section, 'tune')).toBe(Infinity);
  });

  it('lists the three chords it teaches in the order it teaches them, each with an idea a lesson teaches', () => {
    expect(section.chords.map((item) => item.chord)).toEqual(['1', '5', '4']);
    expect(section.chords.map((item) => taughtIn(section, item.idea))).toEqual([1, 2, 3]);
    for (const item of section.chords) expect(taughtIn(section, item.idea)).toBeLessThan(Infinity);
  });

  it.each(numbered)('lesson $at has its places and may review only ideas taught before it', ({ lesson, at }) => {
    // The 5 chord teaches in its questions, so it has more of them.
    expect(lesson.slots).toHaveLength(at === 2 ? 13 : LESSON_LENGTH);
    for (const slot of lesson.slots) expect(slot.pool.length).toBeGreaterThan(0);
    for (const idea of lesson.reviews) expect(taughtIn(section, idea)).toBeLessThan(at);
    expect(new Set(lesson.reviews).size).toBe(lesson.reviews.length);
    // The first lesson has one idea from before it to review, and the seventh has two new things to ask about.
    const places = lesson.slots.filter((slot) => slot.yields).length;
    if (lesson.kind === 'checkpoint') expect(places).toBe(0);
    // The practice lesson is eight places by ear and two for what is due.
    else if (lesson.review) expect(places).toBe(2);
    // Lesson 2 has one lesson behind it to review, so it holds two.
    else expect(places).toBe(at === 1 ? 1 : at === 2 || at === 7 ? 2 : LESSON_REVIEWS);
  });

  it('knows which of its questions it is about, and that others are not its own', () => {
    for (const question of everything) expect(section.ideasOf(question)?.length).toBeGreaterThan(0);
    // Among them, what the section it replaced taught and this one leaves to a later section: the minor chords and the key of G.
    for (const id of ['v1:findHome:G', 'v1:spellChord:D:1', 'v1:spellChord:C:7dim', 'v1:nameChord:C:5-7:hear', 'v1:hearNote:G:3', 'v1:followChange:C:1:7dim', 'v1:transposeChord:C:D:1', 'v1:spellChord:C:6m', 'v1:nameChord:C:2m:see', 'v1:spellChord:G:1', 'v1:transposeChord:C:G:4', 'v1:followChange:C:1:6m:4', 'v1:hearBass:C:6m', 'v1:tuneChord:G:hot-cross-buns:1']) {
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
    expect(first('1:5')).toBe(2);
    expect(first('1:4:5')).toBe(3);
    expect(first('1:4:5:1')).toBe(3);
    for (const { lesson, at } of numbered) {
      for (const question of lessonPool(lesson)) if (question.kind === 'followChange') expect(at).toBeGreaterThanOrEqual(opensAt(section, question));
    }
  });

  it('never asks about its own tune in a lesson, since the tune is hidden until the section ends', () => {
    expect(section.testOnly.map((spec) => spec.kind)).toEqual(Array<string>(7).fill('tuneChord'));
    for (const question of sectionPool(section)) if (question.kind === 'tuneChord') expect(question.tune).not.toBe(section.tune.id);
    for (const spec of section.testOnly) expect(opensAt(section, createQuestion(spec))).toBe(Infinity);
  });

  it("asks about the first visit's tune, which the learner has had from the start, from the lesson that teaches a chord under a tune", () => {
    const under = sectionPool(section).filter((question) => question.kind === 'tuneChord');
    expect(under.map((question) => question.kind === 'tuneChord' && question.tune)).toEqual(Array<string>(4).fill('hot-cross-buns'));
    expect(THEORY.warmup?.tune.id).toBe('hot-cross-buns');
    for (const question of under) expect(opensAt(section, question)).toBe(7);
  });
});

describe('no blind listening question appears before its delay has passed', () => {
  it('opens each listening question a set number of lessons after its idea is taught', () => {
    const opens = (id: string) => opensAt(section, questionById(id) as Question);
    // Notes and chords each wait one lesson.
    expect(opens('v1:hearNote:C:3')).toBe(taughtIn(section, 'scale') + 1);
    expect(opens('v1:nameChord:C:1:hear')).toBe(2);
    // The 5's lesson teaches in its questions, and the ear is asked alone at the end of it.
    expect(opens('v1:nameChord:C:5:hear')).toBe(2);
    expect(opens('v1:nameChord:C:4:hear')).toBe(4);
    // Seeing a chord has no wait, and neither has hearing it beside answers that can each be played.
    expect(opens('v1:nameChord:C:4:see')).toBe(3);
    expect(opens('v1:nameChord:C:4:compare')).toBe(3);
    expect(opens('v1:nameChord:C:5:compare')).toBe(2);
    // A low note, a change, and a word of a tune are heard from the lesson that teaches each, on chords heard alone by then.
    expect(opens('v1:hearBass:C:4')).toBe(4);
    expect(opens('v1:fillChange:C:1-4-5-1:2')).toBe(6);
  });

  it('first asks a chord by ear beside its answers, in the lesson that teaches it', () => {
    for (const [chord, at] of [['5', 2], ['4', 3]] as const) {
      const guided = lessonPool(section.lessons[at - 1] as LessonSpec).filter(isGuided);
      expect(guided.map((question) => question.kind === 'nameChord' && question.chord)).toContain(chord);
    }
  });

  it.each(numbered)('lesson $at: no place can draw a listening question that is still inside its delay', ({ lesson, at }) => {
    for (const question of lessonPool(lesson)) {
      if (!isListening(question) || isGuided(question)) continue;
      for (const idea of section.ideasOf(question) ?? []) {
        const delay = section.ideas.find((item) => item.id === idea)?.listeningDelay ?? 0;
        expect(taughtIn(section, idea) + delay, `${question.id} in lesson ${at}`).toBeLessThanOrEqual(at);
      }
    }
  });

  it('gives every chord but the 5, and the scale, a delay of at least one lesson before a listening question asks about it alone', () => {
    // A way of listening, such as for the low note, is taught by the lesson that first asks it, and waits for nothing itself.
    const ways = ['low-note', 'heard-change', 'under-a-tune'];
    // The 5 is the one chord heard alone in its own lesson, and only after the steps the next test names.
    const taughtInQuestions = ['chord-5'];
    for (const question of sectionPool(section).filter((item) => isListening(item) && !isGuided(item))) {
      for (const idea of (section.ideasOf(question) ?? []).filter((item) => ![...ways, ...taughtInQuestions].includes(item))) expect(section.ideas.find((item) => item.id === idea)?.listeningDelay, `${question.id}: ${idea}`).toBeGreaterThanOrEqual(1);
    }
    for (const way of ways) expect(section.ideas.find((item) => item.id === way)?.listeningDelay).toBe(0);
  });

  it('hears the 5 alone in its own lesson only after it is met, built, landed on the 1, and compared twice', () => {
    for (const history of histories) for (const seed of SEEDS) {
      const asked = buildLesson(section, 'five-chord', history, NEXT, seed).items.map(({ question }) => question);
      const alone = asked.findIndex((question) => question.kind === 'nameChord' && question.presentation === 'hear');
      const before = asked.slice(0, alone).map(({ id }) => id as string);
      for (const id of ['v1:feelChord:C:5', 'v1:spellChord:C:5:begun', 'v1:spellChord:C:5', 'v1:followChange:C:5:1', 'v1:nameChord:C:1:compare', 'v1:nameChord:C:5:compare']) expect(before, seed).toContain(id);
      // A review that is due may add one more.
      expect(asked.filter((question) => question.kind === 'nameChord' && question.presentation === 'hear').length, seed).toBeGreaterThanOrEqual(2);
    }
  });

  it('tests by ear, at the checkpoint, only what has passed its delay', () => {
    const at = lessonNumber(section, 's1-checkpoint');
    for (const seed of SEEDS) {
      for (const item of buildLesson(section, 's1-checkpoint', allMissed, NEXT, seed).items) if (isListening(item.question)) expect(opensAt(section, item.question)).toBeLessThanOrEqual(at);
    }
  });
});

describe('each lesson has a question for each of its places', () => {
  it('names the lessons whose pool is smaller than that', () => {
    const small = section.lessons.filter((lesson) => lessonPool(lesson).length < lesson.slots.length).map((lesson) => lesson.id);
    expect(small).toEqual(SMALL_POOL_LESSONS);
  });

  it.each(numbered)('lesson $at: a question a place, and a repeat only if the lesson is named above', ({ lesson }) => {
    for (const history of histories) for (const seed of SEEDS) {
      const built = buildLesson(section, lesson.id, history, NEXT, seed);
      expect(built.items).toHaveLength(lesson.slots.length);
      if (!SMALL_POOL_LESSONS.includes(lesson.id)) expect(new Set(ids(built)).size, `${lesson.id} ${seed}`).toBe(lesson.slots.length);
    }
  });

  it('asks about a new chord by sight, on the keys, and by ear beside its answers, each once', () => {
    for (const seed of SEEDS) {
      const one = ids(buildLesson(section, 'one-chord', [], NEXT, seed));
      expect(one.slice(2, 4)).toEqual(['v1:nameChord:C:1:see', 'v1:spellChord:C:1']);
      const five = ids(buildLesson(section, 'five-chord', [], NEXT, seed));
      expect(five.slice(0, 4)).toEqual(['v1:feelChord:C:5', 'v1:spellChord:C:5:begun', 'v1:spellChord:C:5', 'v1:followChange:C:5:1']);
      expect(five.filter((id) => id === 'v1:nameChord:C:5:see')).toHaveLength(1);
      expect(five.filter((id) => /^v1:nameChord:C:[15]:compare$/.test(id)).sort()).toEqual(['v1:nameChord:C:1:compare', 'v1:nameChord:C:5:compare']);
      const four = ids(buildLesson(section, 'four-chord', [], NEXT, seed));
      expect(four.filter((id) => /:compare$/.test(id)).sort()).toEqual(['v1:nameChord:C:4:compare', 'v1:nameChord:C:5:compare']);
    }
  });

  it('builds the same lesson from the same run ID, and different lessons from different ones', () => {
    for (const lesson of section.lessons) {
      expect(buildLesson(section, lesson.id, allMissed, NEXT, 'same')).toEqual(buildLesson(section, lesson.id, allMissed, NEXT, 'same'));
    }
    const orders = new Set(SEEDS.map((seed) => ids(buildLesson(section, 'one-chord', [], NEXT, seed)).join(' ')));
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
    // Hearing the 5 alone opens at lesson 3. A miss on it must not come back in lesson 2, which teaches the 5.
    const early = [answer('v1:nameChord:C:5:hear', false, DAY)];
    expect(reviewsOf(section.lessons[1] as LessonSpec, early, 'a')).toHaveLength(0);
    // It comes back as the same chord in the same key, spaced another way.
    expect(reviewsOf(section.lessons[2] as LessonSpec, early, 'a').map((item) => item.question.id)).toEqual([expect.stringMatching(/^v2:nameChord:C:5:hear:(low|mid|wide)$/)]);
    // Hearing a note opens at lesson 2, so lesson 1 never reviews one.
    expect(reviewsOf(section.lessons[0] as LessonSpec, [answer('v1:hearNote:C:5', false, DAY)], 'a')).toHaveLength(0);
  });

  it('leaves out what is not due yet, what the section does not teach, and what this build cannot rebuild', () => {
    const lesson = section.lessons[5] as LessonSpec;
    const history = [
      answer('v1:spellChord:C:1', true, DAY), answer('v1:spellChord:D:1', false, DAY), answer('v1:spellChord:C:6m', false, DAY), answer('v9:spellChord:C:1', false, DAY),
      answer('not an id', false, DAY), answer('v1:tuneChord:C:amazing-grace:4', false, DAY),
    ];
    expect(reviewsOf(lesson, history, 'a')).toHaveLength(0);
  });

  it('takes the most overdue first, among what was not missed last', () => {
    const lesson = section.lessons[5] as LessonSpec;
    // Each was right on its first day, so each is due two days on and none is a miss.
    const history = [
      answer('v1:spellChord:C:1', true, addDays(DAY, -9)), answer('v1:findNote:C:2', true, addDays(DAY, -8)), answer('v1:spellChord:C:5', true, addDays(DAY, -7)),
      answer('v1:spellChord:C:4', true, addDays(DAY, -2)), answer('v1:findNote:C:7', true, addDays(DAY, -2)),
    ];
    expect(reviewsOf(lesson, history, 'a').map((item) => item.question.id).sort()).toEqual(['v1:findNote:C:2', 'v1:spellChord:C:1', 'v1:spellChord:C:5']);
  });

  it('takes what was missed last ahead of what has waited longer, the newest miss first', () => {
    const lesson = section.lessons[5] as LessonSpec;
    const waiting = [answer('v1:spellChord:C:1', true, addDays(DAY, -9)), answer('v1:findNote:C:2', true, addDays(DAY, -8)), answer('v1:findNote:C:3', true, addDays(DAY, -8)), answer('v1:findNote:C:6', true, addDays(DAY, -7))];
    // One miss yesterday takes the first place, and the two longest overdue the others.
    expect(reviewsOf(lesson, [...waiting, answer('v1:spellChord:C:4', false, DAY)], 'a').map((item) => item.question.id)).toEqual(['v1:spellChord:C:4', 'v1:spellChord:C:1', 'v1:findNote:C:2']);
    // Misses on three days: the newest first, and all three ahead of what waits.
    const misses = [answer('v1:spellChord:C:5', false, addDays(DAY, -3)), answer('v1:findNote:C:7', false, addDays(DAY, -1)), answer('v1:spellChord:C:4', false, DAY)];
    expect(reviewsOf(lesson, [...waiting, ...misses], 'a').map((item) => item.question.id)).toEqual(['v1:spellChord:C:4', 'v1:findNote:C:7', 'v1:spellChord:C:5']);
    // A miss put right on a later day is no longer one, and waits its turn by its due day.
    const righted = [answer('v1:spellChord:C:4', false, addDays(DAY, -1)), answer('v1:spellChord:C:4', true, DAY)];
    expect(reviewsOf(lesson, [...waiting, ...righted], 'a').map((item) => item.question.id)).not.toContain('v1:spellChord:C:4');
  });

  it('takes no reviews at the checkpoint, whose mix is fixed', () => {
    for (const seed of SEEDS) expect(reviewsOf(section.lessons.at(-1) as LessonSpec, allMissed, seed)).toHaveLength(0);
  });
});

describe('the review lesson', () => {
  const lesson = section.lessons.find((item) => item.review) as LessonSpec;
  const reviewsOf = (history: readonly ReviewAnswer[], seed = 'a') => buildLesson(section, lesson.id, history, NEXT, seed).items.filter((item) => item.review).map((item) => item.question.id);

  it('is the fifth, and the only one', () => {
    expect(section.lessons.filter((item) => item.review)).toEqual([section.lessons[4]]);
  });

  it('is eight places by ear, and two questions from before', () => {
    for (const seed of SEEDS) {
      const { items } = buildLesson(section, lesson.id, allMissed, NEXT, seed);
      expect(items.map((item) => item.review)).toEqual([false, false, false, true, false, false, false, false, true, false]);
      for (const item of items) expect(isListening(item.question)).toBe(!item.review);
      for (const item of items) expect(mayAsk(section, 5, item.question)).toBe(true);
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
    // Two places, and no more than one of them for a note's number: what is due, then the chord missed on the most days.
    expect(got).toEqual(['v1:findNote:C:2', 'v1:spellChord:C:4']);
    for (const seed of SEEDS) expect(new Set(ids(buildLesson(section, lesson.id, history, NEXT, seed))).size).toBe(LESSON_LENGTH);
  });

  it('asks its own questions, with none said to be from before, for a learner with nothing to review', () => {
    expect(reviewsOf([])).toEqual([]);
  });

  it('by ear, draws any question of its pool, so what was just missed is not what comes first', () => {
    // The low notes of the 1 and the 5 were missed. The lesson's two low notes are not those two every time.
    const missed = ['v1:hearBass:C:1', 'v1:hearBass:C:5'];
    // A low note can come twice, in another spacing, so the two places hold any two of the three, the same one twice too.
    const lows = new Set(SEEDS.map((seed) => ids(buildLesson(section, lesson.id, missed.map((id) => answer(id, false, DAY)), NEXT, seed)).map(reviewKey).filter((family) => family.startsWith('hearBass:')).sort().join()));
    expect(lows.size).toBe(6);
  });

  it('leaves out what it may not ask yet', () => {
    // A change heard is taught the lesson after, and the key of G in the section after.
    expect(reviewsOf([answer('v1:fillChange:C:1-4-5-1:2', false, DAY), answer('v1:readChart:C:1-4-5-1:1', false, DAY), answer('v1:spellChord:G:1', false, DAY)])).toEqual([]);
  });
});

describe('a lesson\'s own questions', () => {
  it('are ones the learner has never had, while its pools have any, when they are answered by sight', () => {
    // Lesson 1 asks four notes to tap, and three of the six have been tapped.
    const tapped = ['v1:findNote:C:2', 'v1:findNote:C:3', 'v1:findNote:C:4'];
    for (const seed of SEEDS) {
      const asked = ids(buildLesson(section, 'one-chord', tapped.map((id) => answer(id, true, DAY)), DAY, seed));
      expect(asked.filter((id) => /findNote/.test(id)).slice(0, 3).filter((id) => tapped.includes(id))).toEqual([]);
    }
  });

  it('are any of the pool by ear, since a chord never heard would always be the answer', () => {
    // The 1 and the 5 have been heard, and the 4 has not. The practice lesson's heard chords are not all the 4.
    const heard = ['v2:nameChord:C:1:hear:mid', 'v2:nameChord:C:5:hear:mid'];
    const firsts = new Set(SEEDS.map((seed) => buildLesson(section, 's1-practice', heard.map((id) => answer(id, true, DAY)), DAY, seed).items[0]?.question.answer));
    expect([...firsts].sort()).toEqual(['1', '4', '5']);
  });
});

describe('the checkpoint', () => {
  it('is five by ear, three to build, a chart to read, and a chord to name by sight, every time', () => {
    const building = (question: Question) => question.kind === 'spellChord' || question.kind === 'followChange';
    for (const seed of SEEDS) {
      const asked = buildLesson(section, 's1-checkpoint', allMissed, NEXT, seed).items.map((item) => item.question);
      expect(asked).toHaveLength(10);
      expect(new Set(asked.map(({ id }) => id)).size).toBe(10);
      expect(asked.filter(building).map(({ kind }) => kind).sort()).toEqual(['followChange', 'spellChord', 'spellChord']);
      expect(asked.filter(isListening)).toHaveLength(5);
      // By ear: two chords, two changes with a chord left out, and a low note. Which chords they are changes from one try to the next.
      const heard = asked.flatMap((question) => (question.kind === 'nameChord' && question.presentation === 'hear' ? [question.chord] : []));
      // Two chords by ear, which can be one chord twice in different spacings, so the first doesn't narrow the second.
      expect(heard).toHaveLength(2);
      expect(asked.filter(isListening).map(({ kind }) => kind).sort()).toEqual(['fillChange', 'fillChange', 'hearBass', 'nameChord', 'nameChord']);
      expect(asked.filter((question) => !isListening(question) && !building(question)).map((question) => (question.kind === 'nameChord' ? question.presentation : question.kind)).sort()).toEqual(['readChart', 'see']);
      for (const question of asked) expect(isGuided(question)).toBe(false);
    }
  });

  it('can\'t be passed by building alone, and the course check holds every checkpoint to that', () => {
    // Eight right pass it, and five places are by ear, so at least three of them have to be right.
    expect(sectionProblems(section)).toEqual([]);
    const last = section.lessons.at(-1);
    if (!last) throw new Error('no checkpoint');
    const [first, ...rest] = last.slots;
    if (!first) throw new Error('the checkpoint has no places');
    const fewer = { ...section, lessons: [...section.lessons.slice(0, -1), { ...last, slots: [{ ...first, pool: section.lessons[0]?.slots[0]?.pool ?? [] }, ...rest] }] };
    expect(sectionProblems(fewer).join('\n')).toMatch(/is a checkpoint with 4 of its 10 places by ear, and half have to be/);
  });
});

describe('answer tiles', () => {
  const taughtBy = (at: number) => section.chords.filter((item) => taughtIn(section, item.idea) <= at).map((item) => item.chord as string);
  /** The chords the ear may be asked alone by lesson `at`: a lesson after each is taught. */
  const heardBy = (at: number) => section.chords.filter((item) => taughtIn(section, item.idea) + 1 <= at).map((item) => item.chord as string);

  it('come with every label question and no tap question', () => {
    for (const { lesson, at } of numbered) for (const seed of SEEDS.slice(0, 20)) {
      for (const item of buildLesson(section, lesson.id, allMissed, NEXT, seed).items) {
        if (answerMode(item.question) !== 'label') {
          expect(item.choices).toBeUndefined();
          continue;
        }
        // A note question has four of the seven numbers. A question answered with a chord, or with the note a chord stands on, has the chords taught so far, up to four.
        const chord = ['nameChord', 'tuneChord', 'fillChange', 'readChart', 'hearBass'].includes(item.question.kind);
        // By ear, a chord is a tile once the ear may be asked it, and a place's tiles are the answers it can have, so there may be fewer.
        const byEar = chord && isListening(item.question) && !isGuided(item.question);
        if (byEar) {
          const ready = item.question.kind === 'hearBass' ? heardBy(at).map((number) => `${parseInt(number, 10)}`) : heardBy(at);
          expect(item.choices?.length).toBeGreaterThanOrEqual(FEWEST_CHOICES);
          // Where the ear has one chord, the next one is borrowed so there are two to choose between.
          if (ready.length >= FEWEST_CHOICES) for (const choice of item.choices ?? []) expect(ready).toContain(choice);
        }
        // A note by ear has the three notes the section's chords stand on, where its lesson asks it. As a review it has four of the seven.
        const tiles = chord ? Math.min(CHOICES, Math.max(FEWEST_CHOICES, taughtBy(at).length)) : item.question.kind === 'feelChord' ? 2 : item.question.kind === 'hearNote' && !item.review ? 3 : CHOICES;
        if (!byEar) expect(item.choices).toHaveLength(tiles);
        expect(new Set(item.choices).size).toBe(item.choices?.length);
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
    expect(first?.lesson.id).toBe('one-chord');
    const tiles = SEEDS.slice(0, 20).flatMap((seed) => buildLesson(section, 'one-chord', [], NEXT, seed).items.filter((item) => item.question.kind === 'nameChord').map((item) => item.choices?.join()));
    expect(new Set(tiles)).toEqual(new Set(['1,5']));
  });

  it('are two in the lesson with two chords taught, and three from the lesson with three, and by ear from the lesson after', () => {
    const counts = (id: string, ear: boolean) => new Set(SEEDS.slice(0, 20).flatMap((seed) => buildLesson(section, id, [], NEXT, seed).items.filter((item) => item.question.kind === 'nameChord' && (item.question.presentation === 'hear') === ear).map((item) => item.choices?.length)));
    expect(counts('five-chord', false)).toEqual(new Set([2]));
    expect(counts('four-chord', false)).toEqual(new Set([3]));
    // The 4 is taught in its own lesson and heard alone from the next, so there a chord heard is the 1 or the 5.
    expect(counts('four-chord', true)).toEqual(new Set([2]));
    expect(counts('low-note', true)).toEqual(new Set([3]));
    expect(counts('charts-and-tunes', true)).toEqual(new Set([3]));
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

  it('is all reviews but the last when ten or more are due, the most overdue first among what was not missed last', () => {
    const pool = sectionPool(section).filter((question) => reviewKey(question.id) === question.id && !isGuided(question));
    // Each was right on its first day, so each is due two days on and none is a miss.
    const old = pool.slice(0, 6).map((question) => answer(question, true, addDays(DAY, -10)));
    const recent = pool.slice(6, 20).map((question) => answer(question, true, addDays(DAY, -2)));
    const built = buildDailyReview(section, [...recent, ...old], NEXT, 'a');
    expect(reviews(built)).toHaveLength(LESSON_LENGTH - 1);
    for (const question of pool.slice(0, 6)) expect(ids(built)).toContain(question.id);
  });

  it('takes what was missed last first, so a miss from yesterday is in it however much has waited longer', () => {
    const pool = sectionPool(section).filter((question) => reviewKey(question.id) === question.id && !isGuided(question));
    const waiting = pool.slice(0, 20).map((question) => answer(question, true, addDays(DAY, -10)));
    const missed = pool[25] as Question;
    const built = buildDailyReview(section, [...waiting, answer(missed, false, DAY)], NEXT, 'a');
    expect(reviews(built)).toHaveLength(LESSON_LENGTH - 1);
    expect(reviews(built)).toContain(missed.id);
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
  const earlier: Run = { kind: 'lesson', id: 'earlier', section: section.id, lesson: 'low-note' };
  /** Yesterday: every question in the section missed, so plenty is due today. */
  const log = (): ProgressEvent[] => sectionPool(section).map((question) => event(earlier, question.id, false, DAY));

  it.each(numbered)('lesson $at, after each answer, the answers right or wrong', ({ lesson }) => {
    for (const correct of [true, false]) {
      const run: Run = { kind: 'lesson', id: `run-${lesson.id}-${correct}`, section: section.id, lesson: lesson.id };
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
    const run: Run = { kind: 'lesson', id: 'late', section: section.id, lesson: 'low-note' };
    const other: Run = { kind: 'lesson', id: 'other', section: section.id, lesson: 'five-chord' };
    const events = log();
    const start = inputsForRun(events, run.id, NEXT);
    const first = buildLesson(section, 'low-note', start.answers, start.today, run.id);
    events.push(event(run, ids(first)[0] as string, true, NEXT));
    expect(first.items.filter((item) => item.review)).toHaveLength(3);
    // Other runs answer everything that was due, and the day turns over.
    for (const question of sectionPool(section)) events.push(event(other, question.id, true, NEXT));
    const tomorrow = addDays(NEXT, 1);
    const again = inputsForRun(events, run.id, tomorrow);
    expect(again.today).toBe(NEXT);
    expect(buildLesson(section, 'low-note', again.answers, again.today, run.id)).toEqual(first);
    // Built on the log as it is now, the same run would ask something else. That is the trap.
    expect(buildLesson(section, 'low-note', events.filter((item) => item.type === 'answer'), tomorrow, run.id)).not.toEqual(first);
  });

  it('a run with no answers yet builds on the whole log and on today', () => {
    const events = log();
    const start = inputsForRun(events, 'fresh', NEXT);
    expect(start.today).toBe(NEXT);
    expect(start.answers).toHaveLength(events.length);
  });
});
