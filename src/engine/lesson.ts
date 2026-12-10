/**
 * The lesson builder and the daily review builder. Both are pure: the same section,
 * answers, day, and seed give the same ten questions. A run's own answers change the log,
 * so a run that is reloaded takes its answers and day from `inputsForRun`.
 */
import type { LocalDate } from '../core/day';
import type { LessonId, SectionId } from '../core/events';
import { LESSON_LENGTH, LESSON_REVIEWS, lessonNumber, lessonPool, mayAsk, sectionPool, taughtIn } from './course';
import type { LessonSpec, SectionSpec } from './course';
import { answerMode, createQuestion, questionById } from './questions';
import type { Question } from './questions';
import { pick, seededRandom, shuffled } from './random';
import type { Random } from './random';
import { reviewSchedule } from './review';
import type { ReviewAnswer, ReviewItem } from './review';
import { nth } from './nth';

/** How many answer tiles a label question shows. */
export const CHOICES = 4;

export interface LessonItem {
  readonly question: Question;
  /** The answer tiles for a label question, in the order to show them. Tap questions have none. */
  readonly choices?: readonly string[];
  /** True when the question is here because its review came due. */
  readonly review: boolean;
}

export interface BuiltLesson {
  readonly section: SectionId;
  /** The lesson's ID, or `null` for the daily review lesson. */
  readonly lesson: LessonId | null;
  readonly items: readonly LessonItem[];
}

const DEGREE_LABELS = ['1', '2', '3', '4', '5', '6', '7'] as const;
const byNumber = (a: string, b: string) => parseInt(a, 10) - parseInt(b, 10) || (a < b ? -1 : a > b ? 1 : 0);

/**
 * The answer tiles for a label question asked at lesson number `at`: the right answer and
 * up to three others. For a chord, the others are chords already taught where there are
 * enough, and the next chords the section teaches where there aren't.
 * Returns `undefined` for a question answered by tapping.
 */
export function choicesFor(section: SectionSpec, at: number, question: Question, random: Random): readonly string[] | undefined {
  if (answerMode(question) !== 'label') return undefined;
  const answer = question.answer as string;
  let others: string[];
  if (question.kind === 'nameNote' || question.kind === 'hearNote') {
    others = shuffled(DEGREE_LABELS.filter((label) => label !== answer), random);
  } else {
    const rest = section.chords.filter((item) => item.chord !== answer);
    const taught = rest.filter((item) => taughtIn(section, item.idea) <= at).map((item) => item.chord);
    const ahead = rest.filter((item) => taughtIn(section, item.idea) > at).map((item) => item.chord);
    others = [...shuffled(taught, random), ...ahead];
  }
  return [answer, ...others.slice(0, CHOICES - 1)].sort(byNumber);
}

function item(section: SectionSpec, at: number, question: Question, review: boolean, random: Random): LessonItem {
  const choices = choicesFor(section, at, question, random);
  return choices ? { question, choices, review } : { question, review };
}

/** A question, and the section to take its answer tiles from. `at` is the lesson it counts as asked in. */
interface Due {
  readonly question: Question;
  readonly section: SectionSpec;
  readonly at: number;
}

/** The finished section a question was taught in, or `undefined` for none. */
const taughtBy = (earlier: readonly SectionSpec[], question: Question) => earlier.find((section) => mayAsk(section, section.lessons.length, question));

/** The due questions a lesson may take, the ones to take first listed first. */
function dueFor(section: SectionSpec, lesson: LessonSpec, at: number, answers: readonly ReviewAnswer[], today: LocalDate, earlier: readonly SectionSpec[]): Due[] {
  const due: (Due & { readonly dueDay: LocalDate; readonly rank: number })[] = [];
  for (const entry of reviewSchedule(answers, today)) {
    if (entry.dueDay > today) continue;
    const question = questionById(entry.questionId);
    if (!question) continue;
    const ideas = section.ideasOf(question) ?? [];
    if (ideas.length && ideas.every((idea) => lesson.reviews.includes(idea)) && mayAsk(section, at, question)) {
      due.push({ question, section, at, dueDay: entry.dueDay, rank: Math.min(...ideas.map((idea) => lesson.reviews.indexOf(idea))) });
      continue;
    }
    // The lesson's own ideas come first, then whatever a finished section taught.
    const taught = taughtBy(earlier, question);
    if (taught) due.push({ question, section: taught, at: Infinity, dueDay: entry.dueDay, rank: lesson.reviews.length });
  }
  // The schedule is already ordered by due day, then ID, and this sort keeps that order inside a rank.
  return due.sort((a, b) => (a.dueDay < b.dueDay ? -1 : a.dueDay > b.dueDay ? 1 : a.rank - b.rank));
}

/**
 * One lesson's ten questions.
 *
 * Up to three due reviews take the places the lesson marks as yielding. Every other place
 * draws a question from its own pool that the lesson hasn't used yet. When that pool is
 * used up, the place draws from the rest of the lesson's pools. A question repeats only
 * when the whole lesson has fewer than ten different questions to ask.
 *
 * `seed` is the run's ID. `answers` and `today` come from `inputsForRun`, which gives a run
 * the same inputs after a reload as it had at its first answer, so it builds the same ten.
 * `earlier` is the sections finished before this one, whose due questions keep coming back.
 */
export function buildLesson(section: SectionSpec, lessonId: LessonId, answers: readonly ReviewAnswer[], today: LocalDate, seed: string, earlier: readonly SectionSpec[] = []): BuiltLesson {
  const at = lessonNumber(section, lessonId);
  const lesson = nth(section.lessons, at - 1);
  const random = seededRandom(`${seed}:${section.id}:${lessonId}`);
  const places = lesson.slots.filter((slot) => slot.yields).length;
  const reviews = lesson.kind === 'checkpoint' ? [] : dueFor(section, lesson, at, answers, today, earlier).slice(0, Math.min(LESSON_REVIEWS, places));
  const whole = lessonPool(lesson);
  const uses = new Map<string, number>(reviews.map(({ question }) => [question.id, 1]));
  const fresh = (pool: readonly Question[]) => pool.filter((question) => !uses.has(question.id));

  const draw = (pool: readonly Question[], previous: Question | undefined): Question => {
    let candidates = fresh(pool);
    if (!candidates.length) candidates = fresh(whole);
    if (!candidates.length) {
      // Fewer than ten different questions in the whole lesson: repeat the least used, and not the one just asked.
      const least = Math.min(...pool.map((question) => uses.get(question.id) ?? 0));
      const rested = pool.filter((question) => (uses.get(question.id) ?? 0) === least);
      const apart = rested.filter((question) => question.id !== previous?.id);
      candidates = apart.length ? apart : rested;
    }
    const chosen = pick(candidates, random);
    uses.set(chosen.id, (uses.get(chosen.id) ?? 0) + 1);
    return chosen;
  };

  const items: LessonItem[] = [];
  let taken = 0;
  for (const slot of lesson.slots) {
    const review = slot.yields ? reviews[taken] : undefined;
    if (review) taken += 1;
    if (review) items.push(item(review.section, review.at, review.question, true, random));
    else items.push(item(section, at, draw(slot.pool.map(createQuestion), items[items.length - 1]?.question), false, random));
  }
  return { section: section.id, lesson: lessonId, items };
}

/**
 * The daily review lesson, offered once a section has no lesson left. Ten questions.
 *
 * Every due review goes in first, most overdue first, with no cap of three. The rest come
 * from the section's lesson pools: the questions missed on the most days first, then the
 * ones answered longest ago, a question never met counting as longest ago. It is never
 * empty, even on a day with nothing due. Like a lesson, it takes its inputs from
 * `inputsForRun`. `earlier` is the sections finished before this one, whose due reviews count too.
 */
export function buildDailyReview(section: SectionSpec, answers: readonly ReviewAnswer[], today: LocalDate, seed: string, earlier: readonly SectionSpec[] = []): BuiltLesson {
  const random = seededRandom(`${seed}:${section.id}:review`);
  // After the last lesson every idea is taught and every listening delay has passed.
  const at = Infinity;
  const schedule = reviewSchedule(answers, today);
  const standing = new Map<string, ReviewItem>(schedule.map((entry) => [entry.questionId, entry]));

  const chosen = new Map<string, { question: Question; review: boolean; section: SectionSpec }>();
  for (const entry of schedule) {
    if (chosen.size >= LESSON_LENGTH || entry.dueDay > today) continue;
    const question = questionById(entry.questionId);
    if (!question) continue;
    const from = section.ideasOf(question)?.length ? section : taughtBy(earlier, question);
    if (from) chosen.set(question.id, { question, review: true, section: from });
  }

  const pool = sectionPool(section);
  const rest = shuffled(pool.filter((question) => !chosen.has(question.id)), random).sort((a, b) => {
    const [x, y] = [standing.get(a.id), standing.get(b.id)];
    const missed = (y?.missDays ?? 0) - (x?.missDays ?? 0);
    if (missed) return missed;
    const [seenX, seenY] = [x?.lastDay ?? '', y?.lastDay ?? ''];
    return seenX < seenY ? -1 : seenX > seenY ? 1 : 0;
  });
  for (const question of rest) {
    if (chosen.size >= LESSON_LENGTH) break;
    chosen.set(question.id, { question, review: false, section });
  }

  const picked = shuffled([...chosen.values()], random);
  // A section with fewer than ten questions in all still gets a full lesson, by going around again.
  for (let index = 0; picked.length < LESSON_LENGTH && pool.length; index++) picked.push({ question: nth(pool, index % pool.length), review: false, section });
  return { section: section.id, lesson: null, items: picked.map((entry) => item(entry.section, at, entry.question, entry.review, random)) };
}
