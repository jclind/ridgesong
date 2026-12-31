/**
 * What the lesson screen shows, as data. The screen draws these and knows nothing about
 * the engine's question kinds. `askFor` turns an engine question into one.
 */
import { lessonTune, wholeTune } from '../cards/section';
import type { CardTune } from '../cards/tune';
import type { QuestionId } from '../core/question-id';
import { chordByNumber } from '../engine/chords';
import type { ChordNumber, Degree } from '../engine/chords';
import type { CourseSpec, SectionSpec, TeachSpec } from '../engine/course';
import { changeWords, choiceName, keySlips, sheetWords } from '../engine/explain';
import type { LessonItem } from '../engine/lesson';
import { scale } from '../engine/keys';
import type { Key } from '../engine/keys';
import { pitchClass } from '../engine/pitch';
import { voiceRooted } from '../engine/progressions';
import type { VoicedChord } from '../engine/progressions';
import { COMPARED, createQuestion } from '../engine/questions';
import type { TuneChordQuestion } from '../engine/questions';
import type { Score, WrittenPitch } from '../engine/score';
import { TUNES } from '../engine/tunes';
import type { Tune } from '../engine/tunes';
import { HIGH, LOW, inRange, onKeyboard } from './keys';

/** An answer tile: the number to pick, and the small name under it. */
export interface Choice {
  readonly value: string;
  readonly name: string;
}

/** One chord, or one note, to play on the keys. */
export interface KeyStep {
  /** The keys to press, as notes on the lesson keyboard. Any octave of each counts. */
  readonly want: readonly number[];
  /** The chord's number, such as `4`. A change's chips say it, and so do the tabs of a question in two keys. */
  readonly label: string;
  /** The step's key, when the question changes key partway. */
  readonly key?: string;
  /** The same chord or note in the section's other keys: the key as the screen says it, the keys to press, and the line that says so. A learner who was just in that key and plays it has read the wrong key. */
  readonly slips?: readonly { readonly key: string; readonly want: readonly number[]; readonly line: string }[];
  /** The sheet's line when the step was played right, and when it wasn't. */
  readonly right: string;
  readonly wrong: string;
}

interface AskBase {
  /** The question's ID, or `null` for a sample question that is never saved. */
  readonly id: QuestionId | null;
  readonly text: string;
  /** The key it's in, such as `G` or `A minor`, which a label says. */
  readonly key?: string;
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
  readonly what: 'note' | 'chord' | 'low note';
  readonly cadence: readonly (readonly number[])[];
  /** The numbers shown over the cadence's chords. */
  readonly cadenceLabels: readonly string[];
  /** The note or chord on the lesson keyboard, which is what the sheet shows. */
  readonly target: readonly number[];
  /** The notes that sound, for a chord spaced some way the keyboard doesn't show, or a low note under the keyboard. Left out, `target` sounds. */
  readonly voiced?: readonly number[];
  /** A chord that sounds first, for a question about its low note. `target`, that note, then sounds alone. */
  readonly lead?: readonly number[];
  /** What each answer tile plays when it is tapped, in the tiles' order, for a chord that is compared with its answers. */
  readonly compare?: readonly (readonly number[])[];
  readonly choices: readonly Choice[];
  readonly answer: string;
  readonly right: string;
  readonly wrong: string;
}
/** A tune plays over its chords, and the learner names the chord under one word of it. */
export interface TuneAsk extends AskBase {
  readonly form: 'tune';
  readonly title: string;
  readonly tune: CardTune;
  /** The word sung on each stop, empty for a stop with none. A part that carries on a word starts with a hyphen. */
  readonly words: readonly string[];
  /** The stop asked about, counting from 0. */
  readonly stop: number;
  /** The stops that start a line of the words. Left out, they are one line. */
  readonly lines?: readonly number[];
  /** The chord under it, on the lesson keyboard. */
  readonly target: readonly number[];
  readonly choices: readonly Choice[];
  readonly answer: string;
  readonly right: string;
  readonly wrong: string;
}
/** A change is heard chord by chord, and the learner names each chord whose number is left out. */
export interface ChangeAsk extends AskBase {
  readonly form: 'change';
  /** The chords that set the key before the change is first heard, and the numbers over them. Empty for a change that shows some of its own numbers. */
  readonly cadence: readonly (readonly number[])[];
  readonly cadenceLabels: readonly string[];
  /** Each chord of the change as it sounds, in order. */
  readonly chords: readonly (readonly number[])[];
  /** The number shown at each place, or `null` where the learner names the chord. */
  readonly shown: readonly (string | null)[];
  /** The right number at each place. */
  readonly answer: readonly string[];
  readonly choices: readonly Choice[];
  readonly right: string;
  readonly wrong: string;
}
/**
 * A chord chart, one chord a bar. Read: one bar is asked about, and the learner names its
 * chord's number. Moved: the learner writes the chart again in another key, a chord's name a bar.
 */
export interface ChartAsk extends AskBase {
  readonly form: 'chart';
  /** The chart's chords as letters, and what each sounds. */
  readonly bars: readonly string[];
  readonly chords: readonly (readonly number[])[];
  /** The number of each bar's chord. Every one shows under its bar once the answer is checked. */
  readonly numbers: readonly string[];
  /** The bar asked about, from 0, on a chart that is read. Left out, the chart is moved. */
  readonly asked?: number;
  /** The key a chart is moved to, and what its chords sound there. */
  readonly into?: string;
  readonly moved?: readonly (readonly number[])[];
  readonly choices: readonly Choice[];
  /** One number for a chart that is read. A chord's name for each bar of one that is moved. */
  readonly answer: readonly string[];
  readonly right: string;
  readonly wrong: string;
}
/**
 * A phrase stops before its last chord. The learner tries each ending, which plays the
 * phrase whole, and picks the one that sounds like home.
 */
export interface HomeAsk extends AskBase {
  readonly form: 'home';
  /** The phrase before its last chord: each chord as it sounds, and its number. */
  readonly chords: readonly (readonly number[])[];
  readonly numbers: readonly string[];
  /** What each ending sounds, in the choices' order. */
  readonly endings: readonly (readonly number[])[];
  readonly choices: readonly Choice[];
  readonly answer: string;
  readonly right: string;
  readonly wrong: string;
}
/**
 * A written note or line, played on the keys in order. The octave counts, as it does on a
 * piano. With `time`, four clicks count the learner in and the line is played with the beat.
 */
export interface StaffAsk extends AskBase {
  readonly form: 'staff';
  readonly score: Score;
  /** The keys to play, in order. */
  readonly want: readonly number[];
  /** Seconds a beat lasts, when the line plays and when the learner plays with the beat. */
  readonly beat: number;
  readonly time?: true;
  readonly right: string;
  readonly wrong: string;
}
/** One written note, and the learner picks its letter. */
export interface WrittenAsk extends AskBase {
  readonly form: 'written';
  readonly score: Score;
  readonly choices: readonly Choice[];
  readonly answer: string;
  readonly right: string;
  readonly wrong: string;
}
/** A written line over a row of its beats, and the learner marks each beat a note starts on. */
export interface BeatsAsk extends AskBase {
  readonly form: 'beats';
  readonly score: Score;
  readonly beat: number;
  /** How many beats each bar has, and how many bars there are. */
  readonly meter: number;
  readonly bars: number;
  /** The beats to mark, counted from 1 through every bar. */
  readonly answer: readonly string[];
  readonly right: string;
  readonly wrong: string;
}
/** Three written lines. One plays, and the learner picks it. */
export interface LinesAsk extends AskBase {
  readonly form: 'lines';
  readonly scores: readonly Score[];
  readonly plays: number;
  readonly beat: number;
  readonly choices: readonly Choice[];
  readonly answer: string;
  readonly right: string;
  readonly wrong: string;
}
export type Ask = KeysAsk | ShownAsk | ListenAsk | TuneAsk | ChangeAsk | ChartAsk | HomeAsk | StaffAsk | WrittenAsk | BeatsAsk | LinesAsk;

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

/** A key as the screen says it: `G`, or `A minor` for `Am`. */
export const keyName = (key: Key): string => (key.endsWith('m') ? `${key.slice(0, -1)} minor` : key);

const KEYS_OF = new WeakMap<SectionSpec, readonly Key[]>();
/** Every key a section asks in: its own, and any its lessons or its test bring. */
function keysOf(section: SectionSpec): readonly Key[] {
  const known = KEYS_OF.get(section);
  if (known) return known;
  const specs = [...section.lessons.flatMap((lesson) => lesson.slots.flatMap((slot) => slot.pool)), ...section.testOnly];
  const keys = [...new Set<Key>([section.key, ...specs.flatMap((spec) => ('key' in spec ? [spec.key] : 'sourceKey' in spec ? [spec.sourceKey, spec.targetKey] : []))])];
  KEYS_OF.set(section, keys);
  return keys;
}

/** Seconds a beat lasts when a written line plays back. */
const WRITTEN_BEAT = 0.55;
/** A written note on its own, which has no bar to fill. */
const oneNote = (pitch: WrittenPitch, midi: number): Score => ({ clef: 'treble', key: 'C', meter: 'free', bars: [[{ pitch, midi, beats: 1 }]] });

/** How far over its chords the first visit's tune plays when a lesson asks about them. A section's tune sits an octave over its own. */
const OVER_CHORDS = 12;

/** A chord's three keys from its root, as its lesson teaches it, when all three are on the keyboard. `null` when the chord has to be turned over to fit. */
function fromRoot(key: Key, chord: ChordNumber): readonly number[] | null {
  const rooted = voiceRooted(key, chord, COMPARED).midi;
  return rooted.length === 3 && rooted.every((midi) => midi >= LOW && midi <= HIGH) ? rooted : null;
}

/** The note a heard note question sounds for a scale number. */
function heardNote(key: Key, degree: Degree): number {
  const question = createQuestion({ kind: 'hearNote', key, degree });
  return question.kind === 'hearNote' ? question.midi : 0;
}

/** A tune and its chords moved from the key they are written in to the key a question asks in, by the shorter way, up or down. */
function inKey(tune: CardTune, from: Key, to: Key): CardTune {
  if (from === to) return tune;
  const [a, b] = [scale(from)[0], scale(to)[0]];
  if (!a || !b) return tune;
  const by = ((((pitchClass(b) - pitchClass(a)) % 12) + 12 + 6) % 12) - 6;
  return { ...tune, notes: tune.notes.map(([midi, beats]) => [midi + by, beats] as const), ...(tune.chords ? { chords: tune.chords.map((chord) => ({ beat: chord.beat, notes: chord.notes.map((midi) => midi + by) })) } : {}) };
}

/**
 * The tune a question is about, as it plays over its chords: the section's own, another
 * section's, or the first visit's.
 */
function askedTune(question: TuneChordQuestion, section: SectionSpec | undefined, course: CourseSpec | undefined): { readonly title: string; readonly tune: CardTune } {
  const owner = [section, ...(course?.sections ?? [])].find((one) => one?.tune.id === question.tune);
  if (owner) return { title: owner.tune.title, tune: inKey(wholeTune(owner), owner.key, question.key) };
  const extra = course?.tunes?.find((one) => one.id === question.tune);
  if (extra) return { title: extra.title, tune: inKey(lessonTune(extra, TUNES[question.tune]), extra.key, question.key) };
  const first = course?.warmup?.tune;
  if (first?.id !== question.tune || !first.chords) throw new Error(`No tune to ask ${question.id} about`);
  return { title: first.title, tune: inKey({ notes: first.notes.map(([midi, beats]) => [midi + OVER_CHORDS, beats] as const), beat: first.beat, chords: first.chords }, first.key, question.key) };
}

/**
 * A lesson item as the screen shows it. A question about a tune needs the tune: `section`
 * when it is that section's own, and `course` for an earlier section's or the first visit's.
 */
export function askFor(item: LessonItem, { section, course }: { readonly section?: SectionSpec; readonly course?: CourseSpec } = {}): Ask {
  const { question } = item;
  const words = sheetWords(question);
  const [first] = words;
  if (!first) throw new Error(`No words for ${question.id}`);
  const choices = (item.choices ?? []).map((value) => ({ value, name: choiceName(question, value) }));
  const others = keySlips(question, section ? keysOf(section) : []);
  const slips = (step: number) => {
    const list = (others[step] ?? []).map(({ key, answer, line }) => ({ key: keyName(key), want: onKeyboard(answer), line }));
    return list.length ? { slips: list } : {};
  };
  const base = { id: question.id, text: question.prompt, key: keyName(question.kind === 'transposeChord' || question.kind === 'moveChart' ? question.sourceKey : question.key), ...(item.review ? { review: true } : {}) };
  switch (question.kind) {
    case 'findHome':
    case 'findNote':
      return { ...base, form: 'keys', steps: [{ want: onKeyboard(question.answer), label: '', ...slips(0), ...first }] };
    case 'spellChord':
      return { ...base, form: 'keys', steps: [{ want: onKeyboard(question.answer), label: question.chord, ...slips(0), ...first }] };
    case 'transposeChord':
      return {
        ...base, form: 'keys',
        steps: [
          // From its notes in stacking order, as the second chord is, so the keys and the tab read as the sheet does: C, E, G.
          { want: onKeyboard(chordByNumber(question.sourceKey, question.sourceChord).pitchClasses), label: question.sourceChord, key: keyName(question.sourceKey), ...slips(0), ...first },
          { want: onKeyboard(question.answer), label: question.targetChord, key: keyName(question.targetKey), ...slips(1), ...(words[1] ?? first) },
        ],
      };
    case 'followChange':
      return {
        ...base, form: 'keys', done: changeWords(question),
        steps: question.answer.map((pcs, index) => ({ want: onKeyboard(pcs), label: question.steps[index] ?? '', ...slips(index), ...(words[index] ?? first) })),
      };
    case 'nameNote':
      return { ...base, form: 'shown', shown: [inRange(question.midi)], choices, answer: question.answer, ...first };
    case 'nameChord':
      if (question.presentation === 'see') return { ...base, form: 'shown', shown: fromRoot(question.key, question.chord) ?? onKeyboard(question.notes), choices, answer: question.answer, ...first };
      return {
        ...base, form: 'listen', what: 'chord', cadence: midiOf(question.cadence), cadenceLabels: numbersOf(question.cadence),
        ...(question.voicing || question.presentation === 'compare' ? { target: onKeyboard(chordByNumber(question.key, question.chord).pitchClasses), voiced: question.notes } : { target: onKeyboard(question.notes) }),
        // Each answer plays in the spacing the chord itself is heard in, so the two can be matched by ear.
        ...(question.presentation === 'compare' ? { compare: choices.map(({ value }) => voiceRooted(question.key, value as ChordNumber, COMPARED).midi) } : {}),
        choices, answer: question.answer, ...first,
      };
    case 'hearBass':
      return {
        ...base, form: 'listen', what: 'low note', cadence: midiOf(question.cadence), cadenceLabels: numbersOf(question.cadence),
        // The low note sounds where the chord has it. The keyboard, which starts higher, shows the same letter.
        target: [inRange(question.bass)], voiced: [question.bass], lead: question.notes, choices, answer: question.answer, ...first,
      };
    case 'fillChange':
    case 'pickChange': {
      const whole = question.kind === 'pickChange';
      const given = question.kind === 'pickChange' ? question.given ?? [] : [];
      return {
        ...base, form: 'change', cadence: whole ? midiOf(question.cadence) : [], cadenceLabels: whole ? numbersOf(question.cadence) : [],
        chords: question.chords, shown: question.steps.map((step, place) => (question.kind === 'pickChange' ? (given.includes(place) ? step : null) : place === question.missing ? null : step)), answer: question.steps,
        choices, ...first,
      };
    }
    case 'readChart':
      return { ...base, form: 'chart', bars: question.names, chords: question.chords, numbers: question.steps, asked: question.bar, choices, answer: [question.answer], ...first };
    case 'moveChart':
      return { ...base, form: 'chart', bars: question.names, chords: question.chords, numbers: question.steps, into: keyName(question.targetKey), moved: question.moved, choices, answer: question.answer, ...first };
    case 'hearNote':
      return {
        ...base, form: 'listen', what: 'note', cadence: midiOf(question.cadence), cadenceLabels: numbersOf(question.cadence), target: [inRange(question.midi)],
        // A note in the octave under the keyboard sounds there. The keyboard shows the same letter.
        ...(question.midi !== inRange(question.midi) ? { voiced: [question.midi] } : {}),
        // A compared note's tiles each play their own note, where the note itself sounds.
        ...(question.presentation === 'compare' ? { compare: choices.map(({ value }) => [inRange(heardNote(question.key, Number(value) as Degree))]) } : {}),
        choices, answer: question.answer, ...first,
      };
    case 'tuneChord': {
      const { title, tune } = askedTune(question, section, course);
      const sung: Tune = TUNES[question.tune];
      return {
        ...base, form: 'tune', title, tune, words: sung.stops.map((stop) => stop.syllable), stop: question.stop, ...(sung.lines ? { lines: sung.lines } : {}),
        target: onKeyboard(chordByNumber(question.key, question.answer).pitchClasses), choices, answer: question.answer, ...first,
      };
    }
    case 'readNote':
      return { ...base, form: 'written', score: oneNote(question.pitch, question.midi), choices, answer: question.answer, ...first };
    case 'playNote':
      return { ...base, form: 'staff', score: oneNote(question.pitch, question.midi), want: question.answer, beat: WRITTEN_BEAT, ...first };
    case 'playLine':
      return { ...base, form: 'staff', score: question.score, want: question.answer, beat: WRITTEN_BEAT, ...first };
    case 'playInTime':
      return { ...base, form: 'staff', score: question.score, want: question.answer, beat: 60 / question.bpm, time: true, ...first };
    case 'markRhythm':
      return { ...base, form: 'beats', score: question.score, beat: WRITTEN_BEAT, meter: question.score.meter === '3-4' ? 3 : 4, bars: question.score.bars.length, answer: question.answer, ...first };
    case 'whichLine':
      return { ...base, form: 'lines', scores: question.scores, plays: question.plays, beat: WRITTEN_BEAT, choices, answer: question.answer, ...first };
    case 'findHomeChord':
      // Each ending sounds as its tile's chord, whatever order the tiles were saved in.
      return { ...base, form: 'home', chords: question.chords, numbers: question.steps, endings: choices.map(({ value }) => question.ends[question.endings.indexOf(value as ChordNumber)] ?? []), choices, answer: question.answer, ...first };
  }
}
