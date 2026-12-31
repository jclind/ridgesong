/**
 * The shape of course data, and the rules that decide whether a lesson may ask a question.
 * The data itself lives under `src/courses`.
 *
 * A section teaches ideas, one or more per lesson. A question is about one or more ideas.
 * A lesson may ask a question only when every idea in it has been taught, in that lesson
 * or an earlier one. A listening question waits longer: each idea sets how many lessons
 * pass after it is taught before the ear is tested on it alone.
 */
import type { LessonId, ProgressEvent, Replaced, SectionId } from '../core/events';
import type { ChordNumber } from './chords';
import type { MajorKey } from './keys';
import { createQuestion, isGuided, isListening } from './questions';
import type { Question, QuestionSpec } from './questions';
import type { Score } from './score';
import type { Tune } from './tunes';

export type IdeaId = string;

export interface IdeaSpec {
  readonly id: IdeaId;
  /** Lessons that pass after the idea is taught before a listening question may ask about it. */
  readonly listeningDelay: number;
}

/** One place in a lesson. The builder draws a question for it from `pool`. */
export interface SlotSpec {
  readonly pool: readonly QuestionSpec[];
  /** True when a due review takes this place if one is waiting. */
  readonly yields?: boolean;
  /** The answer tiles this place shows, where the lesson means to narrow them. They are used when the drawn question's answer is one of them, and a review that takes the place keeps its own. */
  readonly tiles?: readonly string[];
}

export const LESSON_LENGTH = 10;
/** The most due reviews an ordinary lesson takes. A section's review lesson and the daily review have no such cap. */
export const LESSON_REVIEWS = 3;

/** One thing a teaching screen lets the learner hear: a chord, or a run of notes. */
export interface TeachPart {
  /** The big label on its button, such as `5`. */
  readonly label: string;
  /** MIDI notes, low to high, on the lesson keyboard (60 to 76). They light and sound one at a time. */
  readonly notes: readonly number[];
  /** True when the notes then sound together, as a chord does. A scale leaves it out. */
  readonly together?: boolean;
  /** The part as written music, which the staff over the keys shows. Its notes are then the line's. */
  readonly line?: Score;
}
/** The screen that opens a lesson: the new idea in a line or two, and what to hear. The last part is the new idea. */
export interface TeachSpec {
  readonly title: string;
  readonly text: string;
  readonly parts: readonly TeachPart[];
}
export interface LessonSpec {
  readonly id: LessonId;
  readonly title: string;
  /** A checkpoint is the section's last lesson. Its mix is fixed and it takes no reviews. */
  readonly kind: 'lesson' | 'checkpoint';
  /** True for a section's review lesson, which teaches nothing new. Every place it marks as yielding asks something from before. */
  readonly review?: boolean;
  /** The screen shown before the first question. A lesson that teaches nothing new has none. */
  readonly teach?: TeachSpec;
  /** The ideas this lesson introduces. */
  readonly teaches: readonly IdeaId[];
  /** The lesson's questions in order, each drawn from its pool. */
  readonly slots: readonly SlotSpec[];
  /** The ideas this lesson may review, the ones to take first listed first. */
  readonly reviews: readonly IdeaId[];
}

/**
 * One note of an arrangement, placed in seconds and not in beats, so a tune played freely
 * needs no grid.
 */
export interface ArrangedNote {
  readonly midi: number;
  /** When it starts, in seconds from the first note of the arrangement. */
  readonly start: number;
  /** How long its key is held, in seconds. */
  readonly length: number;
  /** How loud, where a single lesson note is 0.22. */
  readonly level: number;
  /** How slowly it fades once its key is up: the time constant of the fall, in seconds. Left out, it rings as a card's tune does, its key up at eight tenths of its length. */
  readonly release?: number;
  /** The note of the tune it is, counting from 0. The ridge's stop on that note lights with it. Left out, it lights none. */
  readonly stop?: number;
}

/** The card a section's tune is on, which its checkpoint earns. */
export interface SectionCard {
  /** The line under the title. */
  readonly words: string;
  /** Seconds a beat of the tune lasts. */
  readonly beat: number;
  /** The chords under the tune, each from its beat, as MIDI notes low to high. */
  readonly chords: readonly { readonly beat: number; readonly notes: readonly number[] }[];
  /** What the card asks before it turns over. Left out, what tune the learner climbed. */
  readonly asks?: string;
  /** The names to pick from, the tune's own title among them, in the order shown. */
  readonly names: readonly string[];
  /** The tune as a mastered card plays it, in the order the notes start. Left out, it plays as the card always has. */
  readonly mastered?: readonly ArrangedNote[];
}

/** A section's tune, with the name saved answers know it by, which never changes. */
export interface SectionTune extends Tune {
  readonly id: string;
}

export interface SectionSpec {
  readonly id: SectionId;
  readonly title: string;
  readonly key: MajorKey;
  /** What it teaches, in a few words, for a learner who hasn't reached it. */
  readonly teaches: string;
  readonly tune: SectionTune;
  /** The notes of the tune that are the ridge's stops, one a lesson, as places in the tune's `stops` counting from 0 and going up. Left out, every note is a stop. */
  readonly ridge?: readonly number[];
  readonly card: SectionCard;
  readonly ideas: readonly IdeaSpec[];
  /** The chords the section teaches, each with the idea that teaches it, in teaching order. Answer tiles are drawn from these. */
  readonly chords: readonly { readonly chord: ChordNumber; readonly idea: IdeaId }[];
  /** The notes the section asks for by ear, as the tiles of a heard note, when they are fewer than four. Left out, a heard note has four of the seven numbers. */
  readonly noteTiles?: readonly string[];
  /** Answer tiles a question keeps wherever it is asked, by its ID: in a lesson, a review, a practice lesson, and the mastery test alike. */
  readonly tilesOf?: ReadonlyMap<string, readonly string[]>;
  /** Ideas taught before lesson 1, in the first visit. */
  readonly before: readonly IdeaId[];
  /** Ideas that open only when the section is finished, such as the tune itself. */
  readonly after: readonly IdeaId[];
  /** The lessons in the order they are taken. Reordering them here reorders the course. */
  readonly lessons: readonly LessonSpec[];
  /** Questions only the mastery test asks. */
  readonly testOnly: readonly QuestionSpec[];
  /** The ideas a question is about, or `null` when it isn't part of this section. */
  readonly ideasOf: (question: Question) => readonly IdeaId[] | null;
  /** True for a section that asks what is on the page. Half its checkpoint is lines to play, where a section without this has half its checkpoint by ear. */
  readonly onPage?: true;
  /** False for a section with no mastery test: its card is won and there is nothing more to take. */
  readonly test?: false;
  /** Sections this one was rewritten from, which the course no longer holds. Their finished lessons count here. CONTRACTS.md, "Course changes", has the rules. */
  readonly replaces?: readonly Replaced[];
}

/** One question of the first visit. Its ID, answer, and sheet line are the engine's; only the words around it are its own. */
export interface WarmupQuestion {
  readonly spec: QuestionSpec;
  /** The prompt, when it isn't the engine's. */
  readonly text?: string;
  /** A line over the keys, for a learner nobody has taught anything yet. */
  readonly hint?: string;
  /** The answer tiles, in order, for a question answered on tiles. */
  readonly choices?: readonly string[];
}
/** The tune the first visit ends on. The learner plays its first three notes, then hears it, names it, and keeps it. */
export interface WarmupTune {
  /** Names the tune in saved answers, so it never changes. */
  readonly id: string;
  readonly title: string;
  /** The key it is in. */
  readonly key: MajorKey;
  /** The line under the title on its card. */
  readonly words: string;
  /** Each note as MIDI on the lesson keyboard (60 to 76), with its length in beats. */
  readonly notes: readonly (readonly [midi: number, beats: number])[];
  /** Seconds a beat lasts. */
  readonly beat: number;
  /** The names to pick from, the right one among them, in the order shown. */
  readonly names: readonly string[];
  /**
   * The chords under the tune, each from its beat, as MIDI notes low to high, for a lesson that
   * asks which chord is under one of its words. The first visit plays the tune alone. A tune
   * a lesson asks about is in `TUNES` under the same `id`, note for note.
   */
  readonly chords?: readonly { readonly beat: number; readonly notes: readonly number[] }[];
}
/** The first visit: a few questions, then a tune. */
export interface WarmupSpec {
  readonly questions: readonly WarmupQuestion[];
  readonly tune: WarmupTune;
}

/**
 * A tune a lesson asks about that is on no card and isn't the first visit's. Its notes are
 * the ones `TUNES` holds under the same `id`.
 */
export interface LessonTune {
  readonly id: string;
  readonly title: string;
  /** The key it plays in when a question asks about it in that key. */
  readonly key: MajorKey;
  /** Seconds a beat lasts. */
  readonly beat: number;
  /** The chords under it, each from its beat, as MIDI notes low to high. */
  readonly chords: readonly { readonly beat: number; readonly notes: readonly number[] }[];
}

/** A section nobody has written yet. The course lists it, and the songbook keeps its slot. */
export interface PlannedSection {
  readonly id: SectionId;
  /** Its key in words, such as "A minor". */
  readonly key: string;
  /** What it will teach, in a few words. */
  readonly teaches: string;
  /** Its tune as a ridge, MIDI notes with no lengths. */
  readonly shape: readonly number[];
}

export interface CourseSpec {
  /** The key saved progress is filed under. */
  readonly id: string;
  /** One word, which its tab says. */
  readonly title: string;
  /** What a learner who has played nothing meets first. A course with none opens on home. */
  readonly warmup?: WarmupSpec;
  readonly sections: readonly SectionSpec[];
  /** Tunes a lesson asks about that no section's card holds. */
  readonly tunes?: readonly LessonTune[];
  /** The sections that come after those, in order. */
  readonly planned: readonly PlannedSection[];
  /** The app's other courses, the ones whose tab and cards come before this one's and the ones whose come after. */
  readonly before?: readonly CourseSpec[];
  readonly after?: readonly CourseSpec[];
}

/** Every course the app has, in the order of their tabs and their cards in the songbook. A course on its own is the only one. The others are here as they are on their own: none of them knows the ones beside it. */
export const coursesOf = (course: CourseSpec): readonly CourseSpec[] => [...(course.before ?? []), course, ...(course.after ?? [])];

/**
 * Every course's events, for what a learner has one of whichever course they play: the first
 * visit, the streak, the XP, and the day's lesson. Each course's own are in their order, and
 * no two courses' are put in order with each other.
 */
export function everyEvent(store: { events(course: string): readonly ProgressEvent[] }, course: CourseSpec): readonly ProgressEvent[] {
  const courses = coursesOf(course);
  return courses.length === 1 ? store.events(course.id) : courses.flatMap(({ id }) => store.events(id));
}

/** A section's place in the songbook, counting from 0: a slot for the first visit's tune and one for every section, a course after another. */
export function slotOf(course: CourseSpec, section: SectionSpec): number {
  const held = ({ warmup, sections, planned }: CourseSpec) => (warmup ? 1 : 0) + sections.length + planned.length;
  return (course.before ?? []).reduce((sum, one) => sum + held(one), course.warmup ? 1 : 0) + course.sections.indexOf(section);
}

/** Whether the app has a first visit, which one of its courses holds. */
export const hasFirstVisit = (course: CourseSpec): boolean => coursesOf(course).some(({ warmup }) => warmup !== undefined);

/** The course the learner played last: the one with the newest event, or the first when nothing has been played. */
export function lastPlayed(store: { events(course: string): readonly ProgressEvent[] }, course: CourseSpec): CourseSpec {
  const courses = coursesOf(course);
  let last: { readonly course: CourseSpec; readonly event: ProgressEvent } | null = null;
  for (const one of courses) {
    // A log is in order, so its newest is at its end.
    const event = store.events(one.id).at(-1);
    if (event && (!last || event.day > last.event.day || (event.day === last.event.day && event.at > last.event.at))) last = { course: one, event };
  }
  return last?.course ?? courses[0] ?? course;
}

/** The notes of a section's tune that are its ridge's stops, one a lesson, as places in the tune. */
export function ridgeOf(section: Pick<SectionSpec, 'tune' | 'ridge'>): readonly number[] {
  return section.ridge ?? section.tune.stops.map((_, index) => index);
}

/** A lesson's place in its section, counting from 1. The first visit is 0. Throws on an unknown lesson. */
export function lessonNumber(section: SectionSpec, lesson: LessonId): number {
  const index = section.lessons.findIndex((item) => item.id === lesson);
  if (index < 0) throw new Error(`No lesson ${lesson} in section ${section.id}`);
  return index + 1;
}

/** The number of the lesson that teaches an idea. 0 for the first visit. Infinity for an idea no lesson teaches. */
export function taughtIn(section: SectionSpec, idea: IdeaId): number {
  if (section.before.includes(idea)) return 0;
  const index = section.lessons.findIndex((lesson) => lesson.teaches.includes(idea));
  return index < 0 ? Infinity : index + 1;
}

/** Lessons the ear waits after an idea is taught before a listening question may ask about it alone. */
export function delayOf(section: SectionSpec, idea: IdeaId): number {
  return section.ideas.find((item) => item.id === idea)?.listeningDelay ?? 0;
}

/**
 * The first lesson number that may ask a question: every idea taught, and for a listening
 * question every idea's delay passed. Infinity when the section never asks it in a lesson.
 */
export function opensAt(section: SectionSpec, question: Question): number {
  const ideas = section.ideasOf(question);
  if (!ideas || !ideas.length) return Infinity;
  // A chord compared with its answers is how the chord is first heard, so it waits for nothing.
  const listening = isListening(question) && !isGuided(question);
  return Math.max(...ideas.map((idea) => taughtIn(section, idea) + (listening ? delayOf(section, idea) : 0)));
}

/** Whether lesson number `at` may ask a question. */
export function mayAsk(section: SectionSpec, at: number, question: Question): boolean {
  return opensAt(section, question) <= at;
}

/** The sections that come before one, all of which are finished by the time it's played. */
export function sectionsBefore(course: CourseSpec, section: SectionSpec): readonly SectionSpec[] {
  return course.sections.slice(0, Math.max(0, course.sections.findIndex((item) => item.id === section.id)));
}

/** A lesson's and a section's questions, worked out once each. Course data doesn't change while the app runs, and a section's lessons hold a few hundred specs between them. */
const LESSON_POOLS = new WeakMap<LessonSpec, readonly Question[]>();
const SECTION_POOLS = new WeakMap<SectionSpec, readonly Question[]>();

/** Every different question a lesson's slots can draw. */
export function lessonPool(lesson: LessonSpec): readonly Question[] {
  const known = LESSON_POOLS.get(lesson);
  if (known) return known;
  const seen = new Map<string, Question>();
  for (const slot of lesson.slots) {
    for (const spec of slot.pool) {
      const question = createQuestion(spec);
      seen.set(question.id, question);
    }
  }
  const pool = [...seen.values()];
  LESSON_POOLS.set(lesson, pool);
  return pool;
}

/** Every different question the section's lessons can draw. The mastery test's own questions are not in it. */
export function sectionPool(section: SectionSpec): readonly Question[] {
  const known = SECTION_POOLS.get(section);
  if (known) return known;
  const seen = new Map<string, Question>();
  for (const lesson of section.lessons) for (const question of lessonPool(lesson)) seen.set(question.id, question);
  const pool = [...seen.values()];
  SECTION_POOLS.set(section, pool);
  return pool;
}
