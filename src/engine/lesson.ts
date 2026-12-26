/**
 * The lesson builder and the daily review builder. Both are pure: the same section,
 * answers, day, and seed give the same ten questions. A run's own answers change the log,
 * so a run that is reloaded takes its answers and day from `inputsForRun`.
 */
import type { LocalDate } from '../core/day';
import type { LessonId, SectionId } from '../core/events';
import { chordByNumber } from './chords';
import type { ChordNumber } from './chords';
import { LESSON_LENGTH, LESSON_REVIEWS, delayOf, lessonNumber, lessonPool, mayAsk, sectionPool, taughtIn } from './course';
import type { LessonSpec, SectionSpec } from './course';
import { answerMode, createQuestion, familyMembers, heardAs, heardNotes, heardOnce, isGuided, isListening, isPooledFamily, isTested, questionById, reviewKey } from './questions';
import type { Question } from './questions';
import { pick, seededRandom, shuffled } from './random';
import type { Random } from './random';
import { dueInTurn, endedOnMiss, lastMissed, reviewSchedule } from './review';
import type { ReviewAnswer, ReviewItem } from './review';
import { nth } from './nth';

/** The most answer tiles a label question shows, and the fewest. */
export const CHOICES = 4;
export const FEWEST_CHOICES = 2;

export interface LessonItem {
  readonly question: Question;
  /** The answer tiles for a label question, in the order to show them. Tap questions have none. */
  readonly choices?: readonly string[];
  /** True when the app brought the question back from an earlier lesson: its review came due, or a review lesson picked it. */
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
 * up to three others. A change named by ear has one set of tiles for all its chords: the
 * chords it holds, and other taught chords up to four. A phrase that finds home has its two endings. A chart that is moved has the same, each by its name in the new key. For a chord, the others are chords the section has taught by then
 * and no other, so a tile never names a chord the learner hasn't met. The one exception is
 * a lesson with a single chord taught, which borrows the next chord the section teaches so
 * there is something to choose between. By ear, a chord counts as taught once its listening
 * delay has passed, so no tile names a chord the ear can't be asked yet.
 * Returns `undefined` for a question answered by tapping.
 */
export function choicesFor(section: SectionSpec, at: number, question: Question, random: Random): readonly string[] | undefined {
  if (question.kind === 'pickChange' || question.kind === 'moveChart') {
    const own = [...new Set<string>(question.steps)];
    const rest = section.chords.filter((item) => !own.includes(item.chord) && taughtIn(section, item.idea) <= at).map((item) => item.chord);
    const numbers = [...own, ...shuffled(rest, random).slice(0, Math.max(0, CHOICES - own.length))].sort(byNumber);
    // A moved chart's tiles are the same chords by name, in the key it is moved to, in the order of their names: in the order of their numbers, the place of a tile would say its number.
    return question.kind === 'moveChart' ? numbers.map((chord) => chordByNumber(question.targetKey, chord as ChordNumber).name).sort() : numbers;
  }
  // A phrase has its two endings and no others.
  if (question.kind === 'findHomeChord') return [...question.endings];
  // A question the section names tiles for keeps them wherever it is asked.
  const kept = section.tilesOf?.get(question.id);
  if (kept?.includes(question.answer as string)) return [...kept];
  if (answerMode(question) !== 'label') return undefined;
  const answer = question.answer as string;
  // By ear, a chord is on the tiles once the ear may be asked it alone. By sight, once it is taught.
  const listening = isListening(question) && !isGuided(question);
  const opens = (item: SectionSpec['chords'][number]) => taughtIn(section, item.idea) + (listening ? delayOf(section, item.idea) : 0);
  let others: string[];
  if (question.kind === 'hearNote' && section.noteTiles?.includes(answer)) {
    // The section asks for few enough notes by ear that they are the tiles, wherever the question is asked.
    return [...section.noteTiles];
  } else if (question.kind === 'nameNote' || question.kind === 'hearNote') {
    others = shuffled(DEGREE_LABELS.filter((label) => label !== answer), random);
  } else if (question.kind === 'hearBass') {
    // A low note is one of the notes the taught chords stand on, and the next chord's when only one is taught.
    const stands = (list: typeof section.chords) => [...new Set(list.map((item) => `${parseInt(item.chord, 10)}`))].filter((label) => label !== answer);
    const taught = stands(section.chords.filter((item) => opens(item) <= at));
    const ahead = stands(section.chords.filter((item) => opens(item) > at).sort((a, b) => opens(a) - opens(b))).filter((label) => !taught.includes(label));
    others = [...shuffled(taught, random), ...ahead.slice(0, Math.max(0, FEWEST_CHOICES - 1 - taught.length))];
  } else {
    const rest = section.chords.filter((item) => item.chord !== answer);
    const taught = rest.filter((item) => opens(item) <= at).map((item) => item.chord);
    // The chords still to come, the soonest first, whatever order the section lists them in.
    const ahead = rest.filter((item) => opens(item) > at).sort((a, b) => opens(a) - opens(b)).map((item) => item.chord);
    others = [...shuffled(taught, random), ...ahead.slice(0, Math.max(0, FEWEST_CHOICES - 1 - taught.length))];
  }
  return [answer, ...others.slice(0, CHOICES - 1)].sort(byNumber);
}

function item(section: SectionSpec, at: number, question: Question, review: boolean, random: Random, tiles?: readonly string[]): LessonItem {
  // A place can name its own tiles, for a question with one answer that is among them.
  const own = tiles && typeof question.answer === 'string' && tiles.includes(question.answer) && answerMode(question) === 'label' ? tiles : undefined;
  const choices = own ?? choicesFor(section, at, question, random);
  return choices ? { question, choices, review } : { question, review };
}

/**
 * By ear, a place's tiles are the answers its pool can have, so no tile is one the place never
 * asks. `undefined` for a question by sight, one that lets each answer be played, or one from
 * outside the pool.
 */
export function placeTiles(pool: readonly Question[], drawn: Question): readonly string[] | undefined {
  if (!isListening(drawn) || isGuided(drawn) || answerMode(drawn) !== 'label' || !pool.some(({ id }) => id === drawn.id)) return undefined;
  const answers: string[] = [...new Set(pool.flatMap(({ answer }): string[] => (typeof answer === 'string' ? [answer] : [])))].sort(byNumber);
  return answers.length >= FEWEST_CHOICES && answers.length <= CHOICES && answers.includes(drawn.answer as string) ? answers : undefined;
}

/**
 * A question by ear in a spacing or an octave, drawn again: its answer first, from those
 * `from` has for the same kind and key, and then one of that answer's spacings. Drawn the
 * plain way, a chord asked once in one spacing would have fewer spacings left than the others,
 * and be less likely than them to come again. `choose` takes the spacing, at random unless
 * given. `as` says what a question asks and its answer, `heardAs` unless given.
 */
export function evenAnswer(
  drawn: Question, from: readonly Question[], random: Random,
  choose: (list: readonly Question[]) => Question = (list) => pick(list, random), as: typeof heardAs = heardAs,
): Question {
  const heard = as(drawn);
  if (!heard) return drawn;
  const kin = from.filter((question) => as(question)?.asks === heard.asks);
  const answer = pick([...new Set(kin.map((question) => as(question)?.answer))], random);
  return choose(kin.filter((question) => as(question)?.answer === answer));
}

/** A list with the second of any two that `heardOnce` says a sitting may hold only one of left out. */
function onceEach<Item extends { readonly question: Question }>(list: readonly Item[]): Item[] {
  const seen = new Set<string>();
  return list.filter(({ question }) => {
    const once = heardOnce(question);
    if (once === null) return true;
    if (seen.has(once)) return false;
    seen.add(once);
    return true;
  });
}

/** Whether a question may come back as a review. One that lets each answer be played first, or has no wrong answer, teaches and is done. */
const asksAgain = (question: Question) => isTested(question) && !isGuided(question);

/** A question about a note's number by sight: home, a note to tap, or a note to name. */
const isNoteNumber = (question: Question) => question.kind === 'findHome' || question.kind === 'findNote' || question.kind === 'nameNote';
/** What a review is one of, where a lesson should take one of them before a second: a note's number, or a word of one tune. `null` for anything else. */
const bunch = (question: Question) => (isNoteNumber(question) ? 'note' : question.kind === 'tuneChord' ? `tune:${question.tune}` : null);

/**
 * The reviews a lesson may take, in the order to take them. A second review about a note's
 * number, or about a word of the same tune, waits behind everything else. So the white keys
 * of an early lesson, or three words of one tune, don't fill a later lesson's review places
 * while a chord or a change is due.
 */
function fewNotes<Item extends { readonly question: Question }>(list: readonly Item[]): Item[] {
  const seen = new Set<string>();
  const late: Item[] = [];
  const first = list.filter((entry) => {
    const kind = bunch(entry.question);
    if (kind === null || !seen.has(kind)) {
      if (kind !== null) seen.add(kind);
      return true;
    }
    late.push(entry);
    return false;
  });
  return [...first, ...late];
}

/** A question, and the section to take its answer tiles from. `at` is the lesson it counts as asked in. */
interface Due {
  readonly question: Question;
  readonly section: SectionSpec;
  readonly at: number;
}

/**
 * The questions a family that is due can come back as: every member this build can build, or
 * the one question it is. A family that can't be listed from its name, such as a key's
 * four-chord changes, is the questions of `sections` that are in it.
 */
function membersOf(entry: ReviewItem, sections: readonly SectionSpec[]): readonly Question[] {
  const members = familyMembers(entry.family);
  if (members) return members;
  if (isPooledFamily(entry.family)) {
    const pooled = [...new Map(sections.flatMap((section) => sectionPool(section)).filter((question) => reviewKey(question.id) === entry.family).map((question) => [question.id, question])).values()];
    if (pooled.length) return pooled;
  }
  const question = questionById(entry.questionId);
  return question ? [question] : [];
}

/** Whether two questions are one chord heard in one key as the same notes, which two IDs can be. */
function soundsSame(a: Question, b: Question | null): boolean {
  if (!b || a.kind !== 'nameChord' || b.kind !== 'nameChord' || a.presentation === 'see' || b.presentation === 'see' || a.key !== b.key) return false;
  return heardNotes(a).join() === heardNotes(b).join();
}

/**
 * One of the questions a due family may come back as: one that wasn't the last asked and
 * doesn't sound the same, where there is one. `missed` is the family's questions that were
 * missed last, for a family that comes back changed: none of those either, where another is left.
 */
function freshOf<Item extends { readonly question: Question }>(items: readonly Item[], entry: ReviewItem, random: Random, missed?: ReadonlySet<string>): Item | undefined {
  if (items.length < 2) return items[0];
  const last = questionById(entry.questionId);
  const others = items.filter(({ question }) => question.id !== entry.questionId && !soundsSame(question, last));
  const changed = missed ? others.filter(({ question }) => !missed.has(question.id)) : others;
  return pick(changed.length ? changed : others.length ? others : items, random);
}

/**
 * The questions of a due family not to bring back, for a family that comes back changed: a
 * key's four-chord changes, and a word of a tune with two sets of chords. A chord, a low note,
 * or a note heard comes back as sections 1 to 3 have always had it.
 */
const missedOf = (misses: ReadonlyMap<string, ReadonlySet<string>>, family: string) => (isPooledFamily(family) || family.includes(':tuneChord:') ? misses.get(family) : undefined);

/** The finished section a question was taught in, or `undefined` for none. */
const taughtBy = (earlier: readonly SectionSpec[], question: Question) => earlier.find((section) => mayAsk(section, section.lessons.length, question));

/**
 * The due questions a lesson may take, the ones to take first listed first: what was missed
 * last, the newest miss first, and then the rest, the longest overdue first. A due family of
 * more than one question comes back as a member the lesson may ask, and not the one asked
 * last where it has another. `random` picks among those, and is used for nothing else.
 */
function dueFor(section: SectionSpec, lesson: LessonSpec, at: number, answers: readonly ReviewAnswer[], today: LocalDate, earlier: readonly SectionSpec[], random: Random): (Due & { readonly family: string })[] {
  const due: (Due & { readonly family: string; readonly dueDay: LocalDate; readonly rank: number; readonly missed: boolean })[] = [];
  const misses = lastMissed(answers, today);
  for (const entry of dueInTurn(reviewSchedule(answers, today), today)) {
    const missed = endedOnMiss(entry);
    // A question that only teaches never comes back: a phrase tried with each ending, or a chord or note compared with its answers.
    const members = membersOf(entry, [section, ...earlier]).filter(asksAgain);
    const own = members.flatMap((question) => {
      const ideas = section.ideasOf(question) ?? [];
      return ideas.length && ideas.every((idea) => lesson.reviews.includes(idea)) && mayAsk(section, at, question) ? [{ question, ideas }] : [];
    });
    const here = freshOf(own, entry, random, missedOf(misses, entry.family));
    if (here) {
      due.push({ question: here.question, section, at, family: entry.family, dueDay: entry.dueDay, missed, rank: Math.min(...here.ideas.map((idea) => lesson.reviews.indexOf(idea))) });
      continue;
    }
    // The lesson's own ideas come first, then whatever a finished section taught.
    const before = freshOf(members.flatMap((question) => {
      const taught = taughtBy(earlier, question);
      return taught ? [{ question, taught }] : [];
    }), entry, random, missedOf(misses, entry.family));
    if (before) due.push({ question: before.question, section: before.taught, at: Infinity, family: entry.family, dueDay: entry.dueDay, missed, rank: lesson.reviews.length });
  }
  // What was missed last comes first, the newest miss first, and then the rest, the longest overdue first. Those due the same day go by rank, and this sort keeps the schedule's order inside a rank.
  return due.sort((a, b) => Number(b.missed) - Number(a.missed) || (a.dueDay === b.dueDay ? 0 : (a.dueDay < b.dueDay) === a.missed ? 1 : -1) || a.rank - b.rank);
}

/** What a review lesson may ask once nothing else is due: the questions already met, the ones to take first listed first. */
function metFor(section: SectionSpec, lesson: LessonSpec, at: number, answers: readonly ReviewAnswer[], today: LocalDate, due: readonly { readonly family: string }[]): Due[] {
  const taken = new Set<string>(due.map(({ family }) => family));
  const met = reviewSchedule(answers, today).filter(({ family }) => !taken.has(family)).sort((a, b) => b.missDays - a.missDays || (a.lastDay < b.lastDay ? -1 : a.lastDay > b.lastDay ? 1 : 0));
  return met.flatMap(({ questionId }) => {
    const question = questionById(questionId);
    const ideas = (question && section.ideasOf(question)) ?? [];
    return question && asksAgain(question) && ideas.length && ideas.every((idea) => lesson.reviews.includes(idea)) && mayAsk(section, at, question) ? [{ question, section, at }] : [];
  });
}

/**
 * One lesson's ten questions.
 *
 * Up to three due reviews take the places the lesson marks as yielding. Every other place
 * draws a question from its own pool that the lesson hasn't used yet, one the learner has
 * never had if there is one. When that pool is
 * used up, the place draws from the rest of the lesson's pools. A question repeats only
 * when the whole lesson has fewer than ten different questions to ask.
 *
 * A section's review lesson gives every yielding place to questions seen rather than heard,
 * since its other places are by ear: what is due, then what was missed on the most days, then
 * what was answered longest ago. Its other places draw what is due first.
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
  const family = seededRandom(`${seed}:${section.id}:${lessonId}:family`);
  const due = lesson.kind === 'checkpoint' ? [] : dueFor(section, lesson, at, answers, today, earlier, family);
  // Two due reviews can be the same change, or the same screen with a chord left out, which a sitting holds once.
  const reviews = lesson.review ? fewNotes(onceEach([...due, ...metFor(section, lesson, at, answers, today, due)].filter(({ question }) => !isListening(question)))).slice(0, places) : fewNotes(onceEach(due)).slice(0, Math.min(LESSON_REVIEWS, places));
  const whole = lessonPool(lesson);
  // Due, met, and used all go by family, so a chord heard in one key or spacing counts as the same chord heard in another.
  const dueNow = new Map<string, ReviewItem>(reviewSchedule(answers, today).flatMap((entry) => (entry.dueDay <= today ? [[entry.family, entry] as const] : [])));
  const met = new Set<string>(answers.map(({ questionId }) => reviewKey(questionId)));
  const familyOf = (question: Question) => reviewKey(question.id);
  /** The questions of a pool to draw from first. */
  const first = (pool: readonly Question[]) => {
    // A place by ear draws any question of its pool. What is due, or never had, would make its answer the thing just missed or the new chord, and the ear would have nothing to tell apart.
    if (pool.every(isListening)) return pool;
    // By sight, what is due comes first in a review lesson, once, and then a question never had.
    const ahead = lesson.review ? pool.filter((question) => dueNow.has(familyOf(question)) && !asked.has(familyOf(question))) : [];
    const unmet = pool.filter((question) => !met.has(familyOf(question)));
    return ahead.length ? ahead : unmet.length ? unmet : pool;
  };
  /**
   * What a lesson asks once. A chord heard in a named spacing is itself, and so is a low note
   * and a note heard, so each can come again in another key, spacing, or octave, and the last
   * of three isn't known before it sounds. A change is heard once, whole or with places given,
   * and a change with a chord left out shows its screen once, so the answer to one isn't the
   * answer to another. Everything else goes by family.
   */
  const useKey = (question: Question) => heardOnce(question) ?? (heardAs(question) ? question.id : familyOf(question));
  const uses = new Map<string, number>(reviews.map(({ question }) => [useKey(question), 1]));
  /** The families the lesson has asked from. */
  const asked = new Set<string>(reviews.map(({ question }) => familyOf(question)));
  const used = (question: Question) => uses.get(useKey(question)) ?? 0;
  const fresh = (pool: readonly Question[]) => pool.filter((question) => !used(question));
  /** In a review lesson, a due family drawn from a pool comes back as another of its questions, as it would in a review's place. */
  const turned = (question: Question): Question => {
    const entry = lesson.review ? dueNow.get(familyOf(question)) : undefined;
    if (!entry) return question;
    const allowed = membersOf(entry, [section, ...earlier]).filter((member) => {
      const ideas = section.ideasOf(member) ?? [];
      return ideas.length > 0 && ideas.every((idea) => lesson.reviews.includes(idea)) && mayAsk(section, at, member);
    });
    // Not one the lesson has asked already, now that a chord heard can come twice in different spacings.
    const unused = allowed.filter((member) => member.id === question.id || !used(member));
    return freshOf(unused.map((member) => ({ question: member })), entry, family, missedOf(lastMissed(answers, today), entry.family))?.question ?? question;
  };

  const draw = (pool: readonly Question[], previous: Question | undefined): Question => {
    let candidates = fresh(pool);
    if (!candidates.length) candidates = fresh(whole);
    if (!candidates.length) {
      // Fewer than ten different questions in the whole lesson: repeat the least used, and not the one just asked.
      const least = Math.min(...pool.map(used));
      const rested = pool.filter((question) => used(question) === least);
      const apart = rested.filter((question) => !previous || familyOf(question) !== familyOf(previous));
      candidates = apart.length ? apart : rested;
    }
    const from = lesson.kind === 'checkpoint' ? candidates : first(candidates);
    // By ear, the answer is drawn first and the spacing second, so each answer is as likely as the others every time.
    const chosen = turned(evenAnswer(pick(from, random), from, random));
    uses.set(useKey(chosen), used(chosen) + 1);
    asked.add(familyOf(chosen));
    return chosen;
  };

  // A place that names its tiles names them for its questions, wherever in the lesson one of them is drawn.
  const tilesOf = new Map<string, readonly string[]>();
  for (const slot of lesson.slots) if (slot.tiles) for (const spec of slot.pool) tilesOf.set(createQuestion(spec).id, slot.tiles);

  const items: LessonItem[] = [];
  let taken = 0;
  for (const slot of lesson.slots) {
    const review = slot.yields ? reviews[taken] : undefined;
    if (review) taken += 1;
    if (review) {
      items.push(item(review.section, review.at, review.question, true, random));
      continue;
    }
    const pool = slot.pool.map(createQuestion);
    const drawn = draw(pool, items[items.length - 1]?.question);
    items.push(item(section, at, drawn, false, random, tilesOf.get(drawn.id) ?? placeTiles(pool, drawn)));
  }
  return { section: section.id, lesson: lessonId, items };
}

/**
 * The daily review, offered once the course has no lesson left. Ten questions.
 *
 * Every due review goes in first, most overdue first, with no cap of three. The rest come
 * from the section's lesson pools, the ones answered longest ago first, a question never met
 * counting as longest ago. The last question is about the tune of a finished section. It is
 * never empty, even on a day with nothing due. Like a lesson, it takes its inputs from
 * `inputsForRun`. `earlier` is the sections finished before this one, whose due reviews and tunes count too.
 */
export function buildDailyReview(section: SectionSpec, answers: readonly ReviewAnswer[], today: LocalDate, seed: string, earlier: readonly SectionSpec[] = []): BuiltLesson {
  const random = seededRandom(`${seed}:${section.id}:review`);
  // After the last lesson every idea is taught and every listening delay has passed.
  const at = Infinity;
  const schedule = reviewSchedule(answers, today);
  const standing = new Map<string, ReviewItem>(schedule.map((entry) => [entry.family, entry]));
  const stands = (question: Question) => standing.get(reviewKey(question.id));
  const family = seededRandom(`${seed}:${section.id}:review:family`);
  /** Due first, then never met, then answered longest ago. Ties go to the one missed on more days. */
  const bySeen = (a: Question, b: Question) => {
    const [x, y] = [stands(a), stands(b)];
    const [seenX, seenY] = [x?.lastDay ?? '', y?.lastDay ?? ''];
    return seenX < seenY ? -1 : seenX > seenY ? 1 : (y?.missDays ?? 0) - (x?.missDays ?? 0);
  };
  const isDue = (question: Question) => (stands(question)?.dueDay ?? '9') <= today;

  // Which finished section's tune the review ends on, and what it asks about it.
  const cards = [section, ...earlier].flatMap((from) => from.testOnly.map((spec) => ({ from, question: createQuestion(spec) })).filter(({ question }) => question.kind === 'tuneChord'));
  // A due word of a tune this section's own lesson asked can end it too, where the tune has two sets of chords: no lesson is left to bring it back over the other set. A word of a tune with one set is left to the lessons, as it always was.
  const words = schedule.filter((entry) => entry.dueDay <= today).flatMap((entry) => {
    const members = membersOf(entry, [section]);
    if (members.length < 2 || !members.every((question) => question.kind === 'tuneChord')) return [];
    return members.filter((question) => asksAgain(question) && Boolean(section.ideasOf(question)?.length) && !cards.some((card) => card.question.id === question.id)).map((question) => ({ from: section, question }));
  });
  const misses = lastMissed(answers, today);
  /** True for the question of its family that was asked last, or missed last. A due family comes back as another of its questions where it has one, such as a word over the tune's other set of chords. */
  const askedLast = (question: Question) => stands(question)?.questionId === question.id || misses.get(reviewKey(question.id))?.has(question.id) === true;
  const tunes = shuffled([...cards, ...words], random)
    .sort((a, b) => Number(isDue(b.question)) - Number(isDue(a.question)) || (isDue(a.question) ? Number(askedLast(a.question)) - Number(askedLast(b.question)) : 0) || bySeen(a.question, b.question));
  const [tune] = tunes;
  const length = LESSON_LENGTH - (tune ? 1 : 0);

  const chosen = new Map<string, { question: Question; review: boolean; section: SectionSpec }>();
  // What was missed last first, the newest miss first, then the longest overdue, as a lesson takes them.
  for (const entry of dueInTurn(schedule, today)) {
    if (chosen.size >= length) continue;
    // A due family comes back as a member some finished section taught, and not the one asked last where there is another.
    const back = freshOf(membersOf(entry, [section, ...earlier]).filter(asksAgain).flatMap((question) => {
      if (question.kind === 'tuneChord') return [];
      const from = section.ideasOf(question)?.length ? section : taughtBy(earlier, question);
      return from ? [{ question, from }] : [];
    }), entry, family, missedOf(misses, entry.family));
    // A change is heard once, and a screen with a chord left out shown once, as in a lesson.
    const once = back && heardOnce(back.question);
    if (back && once !== null && [...chosen.values()].some(({ question }) => heardOnce(question) === once)) continue;
    if (back) chosen.set(back.question.id, { question: back.question, review: true, section: back.from });
  }

  // A review asks again, so nothing that only teaches and nothing guided fills it.
  const pool = sectionPool(section).filter(asksAgain);
  const back = new Set<string>([...chosen.keys()].map(reviewKey));
  // The word the review ends on is asked once: a lesson's tune word is in the pool too, and its family's other question would give the last one away.
  if (tune) back.add(reviewKey(tune.question.id));
  for (const question of shuffled(pool.filter(({ id }) => !back.has(reviewKey(id))), random).sort(bySeen)) {
    if (chosen.size >= length) break;
    const once = heardOnce(question);
    if (once !== null && [...chosen.values()].some((entry) => heardOnce(entry.question) === once)) continue;
    chosen.set(question.id, { question, review: false, section });
  }

  const picked = shuffled([...chosen.values()], random);
  // A section with too few questions still gets a full lesson, by going around again.
  for (let index = 0; picked.length < length && pool.length; index++) picked.push({ question: nth(pool, index % pool.length), review: false, section });
  if (tune) picked.push({ question: tune.question, review: isDue(tune.question), section: tune.from });
  return { section: section.id, lesson: null, items: picked.map((entry) => item(entry.section, at, entry.question, entry.review, random)) };
}
