/**
 * The state seeder: saved progress for a named situation, made by playing a learner
 * through the real store, the real builders, and the real course data. Nothing is written
 * by hand, so a seeded log is one the app itself could have produced.
 *
 * A state is a short script. It always ends "today", at the clock time it is given, so
 * `streak-lost` means the streak ended as of now, whenever now is.
 *
 * Nothing here ships: `src/dev` is loaded only outside a production build.
 */
import { addDays, calendarDay } from '../core/day';
import type { LocalDate } from '../core/day';
import type { LessonId, ProgressEvent, Run, RunResult } from '../core/events';
import type { QuestionId } from '../core/question-id';
import { STORAGE_KEY } from '../core/storage';
import type { Store } from '../core/storage';
import { buildDailyReview, buildLesson, buildPractice, buildTest, inputsForRun, isListening, questionById, sectionsBefore } from '../engine';
import { coursesOf } from '../engine';
import type { BuiltLesson, CourseSpec, LessonItem, SectionSpec } from '../engine';
import { nameTuneId, startTuneId, warmupList } from '../first/place';
import { sectionNow } from '../lesson/next';
import { POLICY, eventsForReview, lastMissed, nextLesson } from '../progress';
import { createStore } from '../store/store';
import { memoryBackend } from './memory-backend';
import type { MemoryBackend } from './memory-backend';

const DAY_MS = 86_400_000;

/** Which questions of a run to miss: their places counting from 0, or how many from the start. */
export type Misses = readonly number[] | number;

/** A learner a script can steer. Every method records what a screen would record. */
export interface Learner {
  readonly store: Store;
  readonly course: CourseSpec;
  /** The section they are in. */
  readonly section: SectionSpec;
  today(): LocalDate;
  events(): readonly ProgressEvent[];
  /** Goes over to another of the app's courses, which everything after is about. */
  open(course: string): void;
  /** Moves to the next day, or `days` days on. The script's days are calendar days in the store's zone. */
  sleep(days?: number): void;
  /** Plays the first visit, every answer right. `upTo` stops short: with one question answered, with the questions done, or with the tune's card still to name. */
  warmup(upTo?: 'question' | 'tune' | 'card'): void;
  /** Plays the next lesson on the path and finishes it. A missed question comes back at the end and is answered right. Throws when the next stop is not a lesson. */
  lesson(misses?: Misses): LessonId;
  /** Starts the next lesson, answers its first `answered` questions right, and leaves it there. */
  lessonOpen(answered: number): void;
  /** Plays the next `count` lessons, one a day, sleeping a day after each. */
  lessonADay(count: number, misses?: Misses): void;
  /** Takes the checkpoint. A pass answers every question right. A fail misses until the try ends. */
  checkpoint(pass: boolean): void;
  /** Starts the checkpoint, answers `right` questions right after `missed` wrong, and leaves the try open. */
  checkpointOpen(missed: number, right: number): void;
  /** Plays a daily review lesson and finishes it. */
  review(misses?: Misses): void;
  /** Plays a practice lesson for the section's card and finishes it. */
  practice(): void;
  /**
   * Takes the mastery test. `passed` answers every question right, `failed` misses until
   * the test ends, and `open` answers `answered` questions, the first `missed` of them wrong,
   * and leaves the try unfinished.
   */
  test(outcome: 'passed' | 'failed' | 'open', answered?: number, missed?: number): void;
}

export interface SeedState {
  readonly name: string;
  /** What the app should show, in a sentence. */
  readonly about: string;
  play(learner: Learner): void;
}

const missed = (misses: Misses, index: number) => (typeof misses === 'number' ? index < misses : misses.includes(index));

interface LearnerOptions {
  readonly course: CourseSpec;
  /** The clock at the start of the script's day `index`, counting from 0. */
  readonly clockFor: (index: number) => number;
  /** Milliseconds between one event and the next inside a day. */
  readonly gap: number;
  readonly timeZone?: string;
  /** Goes in front of every event and run ID, so two seeded logs never share one. */
  readonly tag: string;
}

interface Played {
  readonly learner: Learner;
  readonly backend: MemoryBackend;
  /** How many days the script slept through. Its last day is day `days`. */
  days(): number;
  /** How many events each of the script's days holds, by day index. */
  perDay(): readonly number[];
  /** The script's day index for each event, by event ID. */
  dayIndexOf(id: string): number | undefined;
}

async function createLearner(options: LearnerOptions): Promise<Played> {
  const { gap, tag } = options;
  let { course } = options;
  let dayIndex = 0;
  let inDay = 0;
  const counts: number[] = [];
  const indexOf = new Map<string, number>();
  let ids = 0;
  let runs = 0;
  const backend = memoryBackend();
  const store = await createStore({
    backend,
    now: () => options.clockFor(dayIndex) + inDay * gap,
    locks: null,
    // Only the letters an event's ID is made of, so a seeded log can be synced like a played one. The server takes no other.
    newId: () => `${tag.replace(/[^A-Za-z0-9_-]/g, '-')}-${++ids}`,
    ...(options.timeZone === undefined ? {} : { timeZone: options.timeZone }),
  });
  const runId = () => `${tag}:run-${++runs}`;
  const events = () => store.events(course.id);
  /** The section the next lesson is in, and the one a review, practice, or a test is about: the last one finished. */
  const current = () => sectionNow(events(), course);
  const lastDone = () => course.sections.filter((section) => nextLesson(events(), section) === null).at(-1) ?? current();
  const record = (draft: Parameters<Store['record']>[1]) => {
    const event = store.record(course.id, draft);
    indexOf.set(event.id, dayIndex);
    counts[dayIndex] = (counts[dayIndex] ?? 0) + 1;
    inDay += 1;
  };
  const end = (run: Run, result: RunResult) => record({ type: 'end', run, result });
  const built = (run: Run, lesson: LessonId | null): BuiltLesson => {
    const inputs = inputsForRun(eventsForReview(events()), run.id, store.today());
    const section = lesson === null ? lastDone() : current();
    const earlier = sectionsBefore(course, section);
    return lesson === null ? buildDailyReview(section, inputs.answers, inputs.today, run.id, earlier) : buildLesson(section, lesson, inputs.answers, inputs.today, run.id, earlier);
  };
  /**
   * Builds once, as a screen does when the run opens, and answers every question in order.
   * With `replay`, each missed question comes back at the end and is answered right, as it
   * does in a lesson. A checkpoint doesn't bring its misses back. `most` stops short.
   */
  const answerAll = (run: Run, lesson: LessonId | null, misses: Misses, replay: boolean, most = Infinity) => {
    const again: QuestionId[] = [];
    built(run, lesson).items.slice(0, most).forEach((item, index) => {
      const wrong = missed(misses, index);
      record({ type: 'answer', run, questionId: item.question.id, correct: !wrong });
      if (wrong) again.push(item.question.id);
    });
    if (replay) for (const questionId of again) record({ type: 'answer', run, questionId, correct: true });
  };
  /** Saves a list as a run's own, as a screen does when the first question shows, and answers its first `most` questions. */
  const answerList = (run: Run, items: readonly LessonItem[], misses: Misses, most: number) => {
    record({ type: 'start', run, questions: items.map(({ question, choices, review }) => ({ id: question.id, ...(choices ? { choices } : {}), ...(review ? { review } : {}) })) });
    items.slice(0, most).forEach((item, index) => record({ type: 'answer', run, questionId: item.question.id, correct: !missed(misses, index) }));
  };
  const nextOf = (kind: 'lesson' | 'checkpoint') => {
    const section = current();
    const id = nextLesson(events(), section);
    const spec = section.lessons.find((lesson) => lesson.id === id);
    if (!id || !spec) throw new Error(`section ${section.id} has no lesson left to play`);
    if (spec.kind !== kind) throw new Error(`the next stop is "${id}", which is not a ${kind}`);
    return id;
  };

  const learner: Learner = {
    store,
    get course() {
      return course;
    },
    open(id) {
      const other = coursesOf(options.course).find((one) => one.id === id);
      if (!other) throw new Error(`the app has no course ${id}`);
      course = other;
    },
    get section() {
      return current();
    },
    today: () => store.today(),
    events,
    sleep(days = 1) {
      if (!Number.isInteger(days) || days < 1) throw new Error('sleep takes a whole number of days, one or more');
      dayIndex += days;
      inDay = 0;
    },
    warmup(upTo) {
      const { warmup } = course;
      if (!warmup) throw new Error(`course ${course.id} has no first visit`);
      const run: Run = { kind: 'warmup', id: runId() };
      const questions = warmupList(warmup);
      const right = (questionId: QuestionId) => record({ type: 'answer', run, questionId, correct: true });
      record({ type: 'start', run, questions });
      for (const { id } of upTo === 'question' ? questions.slice(0, 1) : questions) right(id);
      if (upTo === 'question' || upTo === 'tune') return;
      right(startTuneId(warmup.tune));
      if (upTo === 'card') return;
      right(nameTuneId(warmup.tune));
      end(run, 'completed');
    },
    lesson(misses = []) {
      const id = nextOf('lesson');
      const run: Run = { kind: 'lesson', id: runId(), section: current().id, lesson: id };
      answerAll(run, id, misses, true);
      end(run, 'completed');
      return id;
    },
    lessonOpen(answered) {
      const id = nextOf('lesson');
      const run: Run = { kind: 'lesson', id: runId(), section: current().id, lesson: id };
      answerList(run, built(run, id).items, 0, answered);
    },
    lessonADay(count, misses = []) {
      for (let done = 0; done < count; done++) {
        learner.lesson(misses);
        learner.sleep();
      }
    },
    checkpoint(pass) {
      const id = nextOf('checkpoint');
      const run: Run = { kind: 'checkpoint', id: runId(), section: current().id, lesson: id };
      const { questions, right } = POLICY.checkpoint;
      const misses = questions - right + 1;
      answerAll(run, id, pass ? 0 : misses, false, pass ? questions : misses);
      end(run, pass ? 'passed' : 'failed');
    },
    checkpointOpen(missed, right) {
      const id = nextOf('checkpoint');
      const run: Run = { kind: 'checkpoint', id: runId(), section: current().id, lesson: id };
      const questions = built(run, id).items.map(({ question, choices }) => (choices ? { id: question.id, choices } : { id: question.id }));
      record({ type: 'start', run, questions });
      answerAll(run, id, missed, false, missed + right);
    },
    review(misses = []) {
      const run: Run = { kind: 'review', id: runId() };
      answerAll(run, null, misses, true);
      end(run, 'completed');
    },
    practice() {
      const section = lastDone();
      const run: Run = { kind: 'practice', id: runId(), section: section.id };
      const about = lastMissed(events(), section.id, store.today()).flatMap((id) => questionById(id) ?? []);
      answerList(run, buildPractice(section, run.id, about), 0, Infinity);
      end(run, 'completed');
    },
    test(outcome, answered = 5, missed = 0) {
      const rule = POLICY.test;
      const section = lastDone();
      const run: Run = { kind: 'test', id: runId(), section: section.id };
      const items = buildTest(section, run.id, rule.questions, rule.byEar);
      // A try left open misses no more by ear than a pass allows, so it is still open: its misses are by sight, and then one by ear.
      const bySight = items.flatMap((item, index) => (isListening(item.question) ? [] : [index]));
      const heard = items.flatMap((item, index) => (isListening(item.question) ? [index] : []));
      if (outcome === 'open') {
        const most = Math.min(answered, rule.questions - 1);
        const places = [...bySight.filter((index) => index < most).slice(0, Math.max(0, missed - rule.earMisses)), ...heard.filter((index) => index < most).slice(0, rule.earMisses)].slice(0, missed);
        return answerList(run, items, places, most);
      }
      // A failed one has three right, then misses by sight until it ends.
      const misses = outcome === 'passed' ? [] : bySight.filter((index) => index >= 3).slice(0, rule.missesToFail);
      answerList(run, items, misses, outcome === 'passed' ? rule.questions : (misses.at(-1) ?? 0) + 1);
      end(run, outcome);
    },
  };
  return { learner, backend, days: () => dayIndex, perDay: () => Array.from({ length: dayIndex + 1 }, (_, index) => counts[index] ?? 0), dayIndexOf: (id) => indexOf.get(id) };
}

/** Lessons before the checkpoint in a section. */
const lessonCount = (learner: Learner) => learner.section.lessons.filter((lesson) => lesson.kind === 'lesson').length;

/** Through every lesson of the section, one a day, ending the day after the last lesson. */
const throughLessons = (learner: Learner) => learner.lessonADay(lessonCount(learner), 1);

/** Through the warm-up and every lesson of section 1, ending the day after the last lesson. */
const toCheckpoint = (learner: Learner) => {
  learner.warmup();
  throughLessons(learner);
};

/** Through the whole section, with the checkpoint passed yesterday. */
const sectionDoneYesterday = (learner: Learner) => {
  toCheckpoint(learner);
  learner.checkpoint(true);
  learner.sleep();
};

/** Through the first `count` sections, each one's checkpoint passed, the last one yesterday. */
const sectionsDoneYesterday = (learner: Learner, count: number) => {
  sectionDoneYesterday(learner);
  for (let done = 1; done < count; done++) {
    throughLessons(learner);
    learner.checkpoint(true);
    learner.sleep();
  }
};

/** Through every section the course has, the last one finished yesterday. Only then is the daily review what there is to play. */
const courseDoneYesterday = (learner: Learner) => sectionsDoneYesterday(learner, learner.course.sections.length);

/** Section 1 finished and its mastery test open today. Each day since the checkpoint has a lesson of the next section, or a review lesson where the course has no next section, so the streak is whole. */
const testOpenToday = (learner: Learner) => {
  sectionDoneYesterday(learner);
  for (let day = 1; day < POLICY.test.opensAfterDays; day++) {
    if (nextLesson(learner.events(), learner.section) !== null) learner.lesson(1);
    else learner.review();
    learner.sleep();
  }
};

/** Through the first visit and two lessons of the theory course, a day each, and then over to the reading course. */
const toReading = (learner: Learner) => {
  learner.warmup();
  learner.lessonADay(2, 1);
  learner.open('reading');
};

export const SEED_STATES: readonly SeedState[] = [
  { name: 'fresh', about: 'A first visit. Nothing is saved.', play: () => {} },
  { name: 'first-question', about: 'A first visit closed after its first question. The second is next.', play: (learner) => learner.warmup('question') },
  { name: 'first-tune', about: 'A first visit closed with its questions done. The three dotted keys are next.', play: (learner) => learner.warmup('tune') },
  { name: 'first-card', about: 'A first visit closed on the card, before its tune was named.', play: (learner) => learner.warmup('card') },
  { name: 'played-before', about: 'One lesson done yesterday, and no first visit. From before there was one.', play: (learner) => learner.lessonADay(1) },
  { name: 'warmed-up', about: 'The warm-up is finished today. Lesson 1 is next and there is no streak yet.', play: (learner) => learner.warmup() },
  {
    name: 'lesson-3-next',
    about: 'Two lessons done, on the two days before today. Lesson 3 is next, the streak is 2, and today has no lesson yet.',
    play: (learner) => {
      learner.warmup();
      learner.lessonADay(2, 1);
    },
  },
  {
    name: 'lesson-3-done',
    about: 'Three lessons done, the third one today. The streak is 3 and today is kept.',
    play: (learner) => {
      learner.warmup();
      learner.lessonADay(2, 1);
      learner.lesson(1);
    },
  },
  {
    name: 'lesson-3-open',
    about: 'Two lessons done, and the third left today after four questions. The streak is 2, and today has no lesson yet.',
    play: (learner) => {
      learner.warmup();
      learner.lessonADay(2, 1);
      learner.lessonOpen(4);
    },
  },
  {
    name: 'review-question',
    about: 'Three lessons done, one a day with a miss in each. Lesson 4 is open today on its fifth question, which is one of those misses.',
    play: (learner) => {
      learner.warmup();
      learner.lessonADay(3, 1);
      learner.lessonOpen(4);
    },
  },
  {
    name: 'review-lesson-next',
    about: 'Four lessons done, one a day with a miss in each. The section\'s practice lesson is next.',
    play: (learner) => {
      learner.warmup();
      learner.lessonADay(4, 1);
    },
  },
  // The lessons no other state stops before, each next with today's lesson still to play.
  ...[2, 4, 6, 7].map((number): SeedState => ({
    name: `lesson-${number}-next`,
    about: `${number - 1} of section 1's lessons done, one a day with a miss in each, the last one yesterday. Lesson ${number} is next.`,
    play: (learner) => {
      learner.warmup();
      learner.lessonADay(number - 1, 1);
    },
  })),
  { name: 'checkpoint-next', about: 'Every lesson done, the last one yesterday. The checkpoint is next.', play: toCheckpoint },
  {
    name: 'checkpoint-last',
    about: 'The checkpoint is on its last question with eight right and one missed. It passes on either answer.',
    play: (learner) => {
      toCheckpoint(learner);
      learner.checkpointOpen(1, 8);
    },
  },
  {
    name: 'checkpoint-edge',
    about: 'The checkpoint is on its last question with seven right and two missed. A miss fails it.',
    play: (learner) => {
      toCheckpoint(learner);
      learner.checkpointOpen(2, 7);
    },
  },
  {
    name: 'checkpoint-failed',
    about: 'The checkpoint was failed today. It is still the next stop, it can be taken again, and today is kept.',
    play: (learner) => {
      toCheckpoint(learner);
      learner.checkpoint(false);
    },
  },
  {
    name: 'section-done',
    about: 'The checkpoint of section 1 was passed today. Section 2 is next.',
    play: (learner) => {
      toCheckpoint(learner);
      learner.checkpoint(true);
    },
  },
  {
    name: 'section-2-partway',
    about: 'Three lessons of section 2 done, the third one today. Lesson 4 is next.',
    play: (learner) => {
      sectionDoneYesterday(learner);
      learner.lessonADay(2, 1);
      learner.lesson(1);
    },
  },
  // Each lesson of sections 2 and 3, next with today's lesson still to play.
  ...[2, 3].flatMap((section) => [1, 2, 3, 4, 5, 6, 7].map((number): SeedState => ({
    name: `section-${section}-lesson-${number}`,
    about: `Section ${section - 1} finished and ${number - 1} of section ${section}'s lessons done, one a day, the last one yesterday. Its lesson ${number} is next.`,
    play: (learner) => {
      sectionsDoneYesterday(learner, section - 1);
      learner.lessonADay(number - 1, 1);
    },
  }))),
  {
    name: 'two-keys',
    about: 'Two lessons of section 2 done, one a day. Its third is open today on its first question, which builds a chord in C and then in G.',
    play: (learner) => {
      sectionDoneYesterday(learner);
      learner.lessonADay(2, 1);
      learner.lessonOpen(0);
    },
  },
  {
    name: 'read-chart',
    about: 'Two lessons of section 2 done, one a day. Its third is open today on its second question, a chord chart in G with one bar to name. The next one moves a chart from C to G.',
    play: (learner) => {
      sectionDoneYesterday(learner);
      learner.lessonADay(2, 1);
      learner.lessonOpen(1);
    },
  },
  {
    name: 'four-chords',
    about: 'Three lessons of section 2 done, one a day. Its fourth is open today on its first question, four chords to name by ear.',
    play: (learner) => {
      sectionDoneYesterday(learner);
      learner.lessonADay(3, 1);
      learner.lessonOpen(0);
    },
  },
  {
    name: 'heard-change',
    about: 'Six lessons of section 2 done, one a day. Its seventh is open today on its third question, a change with one chord left out. The next one names four chords by ear.',
    play: (learner) => {
      sectionDoneYesterday(learner);
      learner.lessonADay(6, 1);
      learner.lessonOpen(2);
    },
  },
  {
    name: 'earned-tune',
    about: 'Six lessons of section 2 done, one a day. Its seventh is open today on its first question, the chord under a word of section 1\'s tune.',
    play: (learner) => {
      sectionDoneYesterday(learner);
      learner.lessonADay(6, 1);
      learner.lessonOpen(0);
    },
  },
  {
    name: 'tune-and-home',
    about: 'Section 2 finished and six lessons of section 3 done, one a day. Its seventh is open today on its first question, the chord under a word of a tune that is on no card. The next one asks which ending sounds like home.',
    play: (learner) => {
      sectionsDoneYesterday(learner, 2);
      learner.lessonADay(6, 1);
      learner.lessonOpen(0);
    },
  },
  {
    name: 'which-is-home',
    about: 'Section 2 finished and three lessons of section 3 done, one a day. Its fourth is open today on its first question, which asks which ending sounds like home.',
    play: (learner) => {
      sectionsDoneYesterday(learner, 2);
      learner.lessonADay(3, 1);
      learner.lessonOpen(0);
    },
  },
  ...[2, 3].flatMap((section): SeedState[] => [
    {
      name: `section-${section}-checkpoint-next`,
      about: `Every lesson of section ${section} done, the last one yesterday. Its checkpoint is next.`,
      play: (learner) => {
        sectionsDoneYesterday(learner, section - 1);
        throughLessons(learner);
      },
    },
    {
      name: `section-${section}-last`,
      about: `Section ${section}'s checkpoint is on its last question with eight right and one missed. It passes on either answer.`,
      play: (learner) => {
        sectionsDoneYesterday(learner, section - 1);
        throughLessons(learner);
        learner.checkpointOpen(1, 8);
      },
    },
    {
      name: `section-${section}-done`,
      about: `The checkpoint of section ${section} was passed today.`,
      play: (learner) => {
        sectionsDoneYesterday(learner, section - 1);
        throughLessons(learner);
        learner.checkpoint(true);
      },
    },
  ]),
  { name: 'review-due', about: 'Every section was finished, the last one yesterday. Today has no lesson yet, and a review lesson would keep the streak.', play: courseDoneYesterday },
  {
    name: 'review-done',
    about: 'Every section was finished, the last one yesterday, and today\'s review lesson is done.',
    play: (learner) => {
      courseDoneYesterday(learner);
      learner.review(1);
    },
  },
  {
    name: 'freeze-used',
    about: 'A day was missed two days ago and a freeze covered it. One freeze is left and the streak held.',
    play: (learner) => {
      learner.warmup();
      learner.lessonADay(2, 1);
      learner.sleep();
      learner.lesson(1);
      learner.sleep();
    },
  },
  {
    name: 'freezes-gone',
    about: 'Two days were missed, apart, and a freeze covered each. None is left, the streak held at 5, and four days with a lesson have gone toward the next freeze.',
    play: (learner) => {
      learner.warmup();
      learner.lessonADay(1, 1);
      learner.sleep();
      learner.lessonADay(1, 1);
      learner.sleep();
      learner.lessonADay(2, 1);
      learner.lesson(1);
    },
  },
  {
    name: 'streak-lost',
    about: 'Three lessons, then three missed days. Both freezes went and the streak ended.',
    play: (learner) => {
      learner.warmup();
      learner.lessonADay(3, 1);
      learner.sleep(3);
    },
  },
  { name: 'test-waiting', about: 'Section 1 was finished yesterday. Its mastery test opens in three days, and a practice lesson is what its card offers.', play: sectionDoneYesterday },
  { name: 'test-ready', about: 'Section 1 was finished four days ago, with a lesson of section 2 each day since. Its mastery test opens today, and nobody has tried it.', play: testOpenToday },
  {
    name: 'test-last',
    about: 'Today\'s mastery test try is on its last question with no misses. It passes on either answer.',
    play: (learner) => {
      testOpenToday(learner);
      learner.test('open', POLICY.test.questions - 1);
    },
  },
  {
    name: 'test-edge',
    about: 'Today\'s mastery test try is on question eleven with two misses. Another ends it.',
    play: (learner) => {
      testOpenToday(learner);
      learner.test('open', 10, POLICY.test.missesToFail - 1);
    },
  },
  {
    name: 'test-open',
    about: 'Section 1 is done and today\'s mastery test try is five questions in, unfinished.',
    play: (learner) => {
      testOpenToday(learner);
      learner.test('open', 5);
    },
  },
  {
    name: 'test-failed',
    about: 'Today\'s mastery test try failed. The next try is tomorrow.',
    play: (learner) => {
      testOpenToday(learner);
      learner.test('failed');
    },
  },
  {
    name: 'mastered',
    about: 'The mastery test was passed today. The card is mastered.',
    play: (learner) => {
      testOpenToday(learner);
      learner.test('passed');
    },
  },
  {
    name: 'miss-comes-first',
    about: 'Six lessons done, one a day: the first five with nothing missed, and the sixth yesterday with its sixth question missed, a chord heard alone. Lesson 7 is open today on its sixth question, the first of its places for a review. It is yesterday\'s miss, the same chord spaced another way, ahead of everything that has waited longer.',
    play: (learner) => {
      learner.warmup();
      learner.lessonADay(5, []);
      learner.lessonADay(1, [5]);
      learner.lessonOpen(5);
    },
  },
  // The reading course, begun two days into the theory course, which had the first visit and the first two lessons.
  ...[1, 2, 3, 4, 5, 6, 7].map((number): SeedState => ({
    name: `reading-lesson-${number}`,
    about: `Two lessons of the theory course, and then ${number - 1} of the reading course's, one a day. Reading lesson ${number} is next, with today's lesson still to play.`,
    play: (learner) => {
      toReading(learner);
      learner.lessonADay(number - 1, 1);
    },
  })),
  {
    name: 'reading-checkpoint-next',
    about: "Every lesson of the reading course's first section done, the last one yesterday. Its checkpoint is next.",
    play: (learner) => {
      toReading(learner);
      throughLessons(learner);
    },
  },
  {
    name: 'reading-last',
    about: "The reading checkpoint is on its ninth question, the first half of the section's tune, with one missed.",
    play: (learner) => {
      toReading(learner);
      throughLessons(learner);
      learner.checkpointOpen(1, 7);
    },
  },
  {
    name: 'reading-done',
    about: "The reading course's first section finished today, which is all there is of it. Two lessons of the theory course are done.",
    play: (learner) => {
      toReading(learner);
      throughLessons(learner);
      learner.checkpoint(true);
    },
  },
  {
    name: 'reading-review-due',
    about: "The reading course's first section finished yesterday. Today open, and its review is what there is to play.",
    play: (learner) => {
      toReading(learner);
      throughLessons(learner);
      learner.checkpoint(true);
      learner.sleep();
    },
  },
  {
    name: 'year',
    about: 'Every section, then a review lesson every day for a year, one question missed each day. For checking that a long log stays quick.',
    play: (learner) => {
      courseDoneYesterday(learner);
      for (let day = 0; day < 364; day++) {
        learner.review(1);
        learner.sleep();
      }
      learner.review(1);
    },
  },
];

export const seedNames = (): readonly string[] => SEED_STATES.map((state) => state.name);

export interface SeedOptions {
  readonly course: CourseSpec;
  /** The moment the state ends at: the clock the app will read when it opens. Epoch milliseconds. */
  readonly now: number;
  /** An IANA zone. Leave it out for the device's own. */
  readonly timeZone?: string;
  /** A name the learner gives once the state has been played. Left out, they have given none. */
  readonly name?: string;
}

export interface Seeded {
  readonly state: SeedState;
  /** The stored text, as the store wrote it, or `null` for a state with nothing saved. Put it under `STORAGE_KEY`. */
  readonly text: string | null;
  readonly events: readonly ProgressEvent[];
  /** The day the log ends on, which is the calendar day of `now`. */
  readonly today: LocalDate;
}

const HOUR_MS = 3_600_000;

/**
 * Plays a named state so that it ends at `options.now`.
 *
 * The script runs twice. The first run counts the days it sleeps through and the events
 * on each. The second gives each of those days a clock time on the right calendar day:
 * today's events end at `now`, and an earlier day's sit at the same time of day, moved an
 * hour or two where a daylight saving change would put them on the wrong date. Events are
 * a second apart. If `now` is so soon after midnight that today's events would begin
 * yesterday, the gap drops to a millisecond.
 */
export async function seed(name: string, options: SeedOptions): Promise<Seeded> {
  const state = SEED_STATES.find((item) => item.name === name);
  if (!state) throw new Error(`no seed state named "${name}". The states are: ${seedNames().join(', ')}`);
  const { timeZone } = options;
  const zone = timeZone === undefined ? {} : { timeZone };
  const today = calendarDay(options.now, timeZone);

  const measure = await createLearner({ course: options.course, clockFor: (index) => index * DAY_MS, gap: 1, tag: 'measure', timeZone: 'UTC' });
  state.play(measure.learner);
  const days = measure.days();
  const perDay = measure.perDay();
  const dateOf = (index: number) => addDays(today, index - days);

  for (const gap of [1000, 1]) {
    const span = (index: number) => (perDay[index] ?? 0) * gap;
    const last = options.now - span(days);
    const clockFor = (index: number) => {
      if (index === days) return last;
      const base = last - (days - index) * DAY_MS;
      // The same time of day, unless a clock change or the day's own length puts it on another date.
      for (const shift of [0, -HOUR_MS, HOUR_MS, -2 * HOUR_MS, 2 * HOUR_MS]) {
        const start = base + shift;
        if (calendarDay(start, timeZone) === dateOf(index) && calendarDay(start + span(index), timeZone) === dateOf(index)) return start;
      }
      return base;
    };
    const played = await createLearner({ course: options.course, clockFor, gap, tag: `seed:${state.name}:${today}`, ...zone });
    state.play(played.learner);
    if (options.name) played.learner.store.rename(options.name);
    await played.learner.store.settled();
    const events = played.learner.events();
    const onItsDay = events.every((event) => event.day === dateOf(played.dayIndexOf(event.id) ?? -1));
    if (onItsDay && played.learner.today() === today) return { state, text: played.backend.peek(STORAGE_KEY), events, today };
  }
  throw new Error(`"${name}" could not be made to end today: the clock is within a moment of midnight. Try again.`);
}
