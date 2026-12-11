/**
 * What the lesson screen shows, as data. The screen draws these and knows nothing about
 * the engine's question kinds. `askFor` turns an engine question into one.
 */
import { sectionTune } from '../cards/section';
import type { CardTune } from '../cards/tune';
import type { QuestionId } from '../core/question-id';
import { chordByNumber } from '../engine/chords';
import type { CourseSpec, SectionSpec, TeachSpec } from '../engine/course';
import { choiceName, sheetWords } from '../engine/explain';
import type { LessonItem } from '../engine/lesson';
import type { VoicedChord } from '../engine/progressions';
import { inRange, onKeyboard } from './keys';

/** An answer tile: the number to pick, and the small name under it. */
export interface Choice {
  readonly value: string;
  readonly name: string;
}

/** One chord, or one note, to play on the keys. */
export interface KeyStep {
  /** The keys to press, as notes on the lesson keyboard. Any octave of each counts. */
  readonly want: readonly number[];
  /** The step's label in a change, such as `4`. */
  readonly label: string;
  /** The sheet's line when the step was played right, and when it wasn't. */
  readonly right: string;
  readonly wrong: string;
}

interface AskBase {
  /** The question's ID, or `null` for a sample question that is never saved. */
  readonly id: QuestionId | null;
  readonly text: string;
  /** True when it comes back from an earlier lesson, which a label says. */
  readonly review?: boolean;
  /** A line over the keys until the answer is checked, for a question that can't count on a lesson before it. */
  readonly hint?: string;
}
/** Answered on the keys: find a note, build a chord, or build each chord of a change. */
export interface KeysAsk extends AskBase {
  readonly form: 'keys';
  readonly steps: readonly KeyStep[];
  /** The line for a change with every chord right. A single step uses its own. */
  readonly done?: string;
}
/** Keys are marked on a small keyboard, and the learner picks what they are. */
export interface ShownAsk extends AskBase {
  readonly form: 'shown';
  readonly shown: readonly number[];
  readonly choices: readonly Choice[];
  readonly answer: string;
  readonly right: string;
  readonly wrong: string;
}
/** A cadence sets the key, then a note or a chord sounds, and the learner picks what it was. */
export interface ListenAsk extends AskBase {
  readonly form: 'listen';
  readonly what: 'note' | 'chord';
  readonly cadence: readonly (readonly number[])[];
  /** The numbers shown over the cadence's chords. */
  readonly cadenceLabels: readonly string[];
  readonly target: readonly number[];
  readonly choices: readonly Choice[];
  readonly answer: string;
  readonly right: string;
  readonly wrong: string;
}
/** A section's tune plays over its chords, and the learner names the chord under one word of it. */
export interface TuneAsk extends AskBase {
  readonly form: 'tune';
  readonly title: string;
  readonly tune: CardTune;
  /** The word under each stop, empty for a stop with none. */
  readonly words: readonly string[];
  /** The stop asked about, counting from 0. */
  readonly stop: number;
  /** The chord under it, on the lesson keyboard. */
  readonly target: readonly number[];
  readonly choices: readonly Choice[];
  readonly answer: string;
  readonly right: string;
  readonly wrong: string;
}
export type Ask = KeysAsk | ShownAsk | ListenAsk | TuneAsk;

/** What the Check button and a wrong chord do. The designs call these Press, Play it, and the ripple that repeats. */
export interface LessonLook {
  /** The Check button's own answer to a right chord between the chords of a change. */
  readonly win: 'none' | 'press';
  /** `copy`: a wrong chord is played on the marked keys before Continue. */
  readonly fix: 'none' | 'copy';
  /** `again`: the waiting keys ripple, and ripple once more every few seconds. */
  readonly guide: 'none' | 'again';
}
export const PICKED_LOOK: LessonLook = { win: 'press', fix: 'copy', guide: 'again' };
export const PLAIN_LOOK: LessonLook = { win: 'none', fix: 'none', guide: 'none' };
/** A mastery test's: what a lesson does, with no hints, so no answer to play on the keys. */
export const TEST_LOOK: LessonLook = { win: 'press', fix: 'none', guide: 'none' };

export type { TeachSpec };

const midiOf = (chords: readonly VoicedChord[]): readonly (readonly number[])[] => chords.map((chord) => chord.midi);
const numbersOf = (chords: readonly VoicedChord[]): readonly string[] => chords.map((chord) => chord.number.replace(/\D.*$/, ''));

/**
 * Whether a section's questions each name their key. The first section teaches one key and
 * has no need to. Past it, questions from several keys come up in one lesson.
 */
export const saysKey = (course: CourseSpec, section: SectionSpec): boolean => course.sections.findIndex((item) => item.id === section.id) > 0;

/** The question's own words, with its key where they leave it out. */
function promptOf(question: LessonItem['question'], sayKey: boolean): string {
  const { kind, prompt } = question;
  if (!sayKey || (kind !== 'nameChord' && kind !== 'nameNote' && kind !== 'hearNote' && kind !== 'followChange')) return prompt;
  return prompt.endsWith('?') ? `${prompt.slice(0, -1)} in ${question.key}?` : `${prompt} in ${question.key}`;
}

/**
 * A lesson item as the screen shows it. With `sayKey`, every question names its key. A
 * question about a tune needs `section`, whose tune it is.
 */
export function askFor(item: LessonItem, { sayKey = false, section }: { readonly sayKey?: boolean; readonly section?: SectionSpec } = {}): Ask {
  const { question } = item;
  const words = sheetWords(question);
  const [first] = words;
  if (!first) throw new Error(`No words for ${question.id}`);
  const choices = (item.choices ?? []).map((value) => ({ value, name: choiceName(question, value) }));
  const base = { id: question.id, text: promptOf(question, sayKey), ...(item.review ? { review: true } : {}) };
  switch (question.kind) {
    case 'findHome':
    case 'findNote':
      return { ...base, form: 'keys', steps: [{ want: onKeyboard(question.answer), label: '', ...first }] };
    case 'spellChord':
      return { ...base, form: 'keys', steps: [{ want: onKeyboard(question.answer), label: question.chord, ...first }] };
    case 'transposeChord':
      return { ...base, form: 'keys', steps: [{ want: onKeyboard(question.answer), label: question.targetChord, ...first }] };
    case 'followChange':
      return {
        ...base, form: 'keys', done: `That's ${question.steps.join(', ')}.`,
        steps: question.answer.map((pcs, index) => ({ want: onKeyboard(pcs), label: question.steps[index] ?? '', ...(words[index] ?? first) })),
      };
    case 'nameNote':
      return { ...base, form: 'shown', shown: [inRange(question.midi)], choices, answer: question.answer, ...first };
    case 'nameChord':
      if (question.presentation === 'see') return { ...base, form: 'shown', shown: onKeyboard(question.notes), choices, answer: question.answer, ...first };
      return { ...base, form: 'listen', what: 'chord', cadence: midiOf(question.cadence), cadenceLabels: numbersOf(question.cadence), target: onKeyboard(question.notes), choices, answer: question.answer, ...first };
    case 'hearNote':
      return { ...base, form: 'listen', what: 'note', cadence: midiOf(question.cadence), cadenceLabels: numbersOf(question.cadence), target: [inRange(question.midi)], choices, answer: question.answer, ...first };
    case 'tuneChord':
      if (section?.tune.id !== question.tune) throw new Error(`No tune to ask ${question.id} about`);
      return {
        ...base, form: 'tune', title: section.tune.title, tune: sectionTune(section), words: section.tune.stops.map((stop) => stop.syllable), stop: question.stop,
        target: onKeyboard(chordByNumber(question.key, question.answer).pitchClasses), choices, answer: question.answer, ...first,
      };
  }
}
