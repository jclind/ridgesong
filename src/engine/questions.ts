/**
 * Questions. A question is plain data built from a short spec, and its ID is enough to
 * build it again. The prompts are the words a learner reads, so one changes only with the course's copy.
 */
import { questionId, questionIdAt, parseQuestionId } from '../core/question-id';
import type { QuestionId } from '../core/question-id';
import { chordByNumber, diatonicChord, diatonicChords } from './chords';
import type { ChordNumber, Degree } from './chords';
import { ALL_KEYS, isKey, scale, scalePitch } from './keys';
import type { Key } from './keys';
import { isMidi, noteName, pitchClass } from './pitch';
import { VOICINGS, cadence, isVoicing, voiceChord, voiceRooted } from './progressions';
import type { VoicedChord, Voicing } from './progressions';
import { TUNES, askableStops, chordUnder, isTuneId, spoken } from './tunes';
import type { Tune, TuneId } from './tunes';
import { nth } from './nth';

export type QuestionSpec =
  | { readonly kind: 'spellChord'; readonly key: Key; readonly chord: ChordNumber }
  | { readonly kind: 'nameChord'; readonly key: Key; readonly chord: ChordNumber; readonly presentation: Presentation; readonly voicing?: Voicing }
  | { readonly kind: 'hearBass'; readonly key: Key; readonly chord: ChordNumber; readonly voicing?: BassVoicing }
  | { readonly kind: 'findHome'; readonly key: Key }
  | { readonly kind: 'transposeChord'; readonly sourceKey: Key; readonly targetKey: Key; readonly degree: Degree }
  | { readonly kind: 'findNote'; readonly key: Key; readonly degree: Degree }
  | { readonly kind: 'nameNote'; readonly key: Key; readonly degree: Degree }
  | { readonly kind: 'hearNote'; readonly key: Key; readonly degree: Degree; readonly presentation?: 'compare'; readonly octave?: NoteOctave }
  | { readonly kind: 'followChange'; readonly key: Key; readonly steps: readonly ChordNumber[] }
  | { readonly kind: 'fillChange'; readonly key: Key; readonly steps: readonly ChordNumber[]; readonly missing: number }
  | { readonly kind: 'pickChange'; readonly key: Key; readonly steps: readonly ChordNumber[]; readonly given?: readonly number[] }
  | { readonly kind: 'readChart'; readonly key: Key; readonly steps: readonly ChordNumber[]; readonly bar: number }
  | { readonly kind: 'moveChart'; readonly sourceKey: Key; readonly targetKey: Key; readonly steps: readonly ChordNumber[] }
  | { readonly kind: 'tuneChord'; readonly key: Key; readonly tune: TuneId; readonly stop: number; readonly second?: true }
  | { readonly kind: 'findHomeChord'; readonly key: Key; readonly steps: readonly ChordNumber[]; readonly home: ChordNumber };

/**
 * How a chord to name is met. `see` shows it on the keys. `hear` plays it after the cadence.
 * `compare` plays it too, and lets the learner play each answer before picking one.
 */
export type Presentation = 'hear' | 'see' | 'compare';
const PRESENTATIONS: readonly Presentation[] = ['hear', 'see', 'compare'];

interface QuestionBase {
  readonly id: QuestionId;
  readonly prompt: string;
}
/** Build a chord: tap its three notes. */
export interface SpellChordQuestion extends QuestionBase {
  readonly kind: 'spellChord';
  readonly key: Key;
  readonly chord: ChordNumber;
  readonly answer: readonly number[];
}
/** Name a chord that is shown on the keyboard, or one that is only heard, with the answers to play beside it or without. */
export interface NameChordQuestion extends QuestionBase {
  readonly kind: 'nameChord';
  readonly key: Key;
  readonly chord: ChordNumber;
  readonly presentation: Presentation;
  /** How a heard chord is spaced, root at the bottom. Left out, it is the chord as version 1 has it. */
  readonly voicing?: Voicing;
  readonly notes: readonly number[];
  readonly cadence: readonly VoicedChord[];
  readonly answer: ChordNumber;
}
export interface FindHomeQuestion extends QuestionBase {
  readonly kind: 'findHome';
  readonly key: Key;
  readonly cadence: readonly VoicedChord[];
  readonly answer: readonly number[];
}
export interface TransposeChordQuestion extends QuestionBase {
  readonly kind: 'transposeChord';
  readonly sourceKey: Key;
  readonly targetKey: Key;
  readonly degree: Degree;
  readonly sourceChord: ChordNumber;
  readonly targetChord: ChordNumber;
  readonly sourceNotes: readonly number[];
  readonly answer: readonly number[];
}
/** Find a note: tap the key for a scale number. */
export interface FindNoteQuestion extends QuestionBase {
  readonly kind: 'findNote';
  readonly key: Key;
  readonly degree: Degree;
  readonly answer: readonly number[];
}
/** Name a note: a named, lit key, and the learner picks its scale number. */
export interface NameNoteQuestion extends QuestionBase {
  readonly kind: 'nameNote';
  readonly key: Key;
  readonly degree: Degree;
  /** The note's letter name, such as `E` or `F#`. */
  readonly note: string;
  readonly midi: number;
  readonly answer: `${Degree}`;
}
/** Hear a note after the cadence and pick its scale number. Compared, each answer can be played beside it first, which is how a note is first heard. */
export interface HearNoteQuestion extends QuestionBase {
  readonly kind: 'hearNote';
  readonly key: Key;
  readonly degree: Degree;
  readonly presentation?: 'compare';
  /** `low` for the note an octave under middle C's. Left out, it is the note as version 1 has it, in the octave from middle C. */
  readonly octave?: NoteOctave;
  readonly midi: number;
  readonly cadence: readonly VoicedChord[];
  readonly answer: `${Degree}`;
}
/** Hear a chord after the cadence, then its lowest note alone, and pick that note's scale number. */
export interface HearBassQuestion extends QuestionBase {
  readonly kind: 'hearBass';
  readonly key: Key;
  readonly chord: ChordNumber;
  /** How the chord is spaced over its root. Left out, it is the low spacing, as version 1 has it. */
  readonly voicing?: BassVoicing;
  /** The chord as it sounds, its root the lowest note. */
  readonly notes: readonly number[];
  /** The lowest note, which sounds again alone. */
  readonly bass: number;
  readonly cadence: readonly VoicedChord[];
  readonly answer: `${Degree}`;
}
/** Follow a named change: build each chord in turn. */
export interface FollowChangeQuestion extends QuestionBase {
  readonly kind: 'followChange';
  readonly key: Key;
  readonly steps: readonly ChordNumber[];
  /** One set of pitch classes per step, in order. */
  readonly answer: readonly (readonly number[])[];
}
/** A change is heard with one chord's number left out, and the learner picks that chord. */
export interface FillChangeQuestion extends QuestionBase {
  readonly kind: 'fillChange';
  readonly key: Key;
  readonly steps: readonly ChordNumber[];
  /** The place of the chord to name, counting from 0. */
  readonly missing: number;
  /** Each chord as it sounds, its root the lowest note. */
  readonly chords: readonly (readonly number[])[];
  readonly answer: ChordNumber;
}
/** Four chords are heard after the cadence, and the learner names each one in order. With some places given, those numbers show and the learner names the rest, which is the step between one chord left out and all four. */
export interface PickChangeQuestion extends QuestionBase {
  readonly kind: 'pickChange';
  readonly key: Key;
  readonly steps: readonly ChordNumber[];
  /** The places whose numbers show, counting from 0 and going up. Left out, none does. */
  readonly given?: readonly number[];
  /** Each chord as it sounds, its root the lowest note. */
  readonly chords: readonly (readonly number[])[];
  readonly cadence: readonly VoicedChord[];
  /** One number for each chord, in order. */
  readonly answer: readonly ChordNumber[];
}
/** A chord chart is shown in letters, one chord a bar, and the learner names the number of the chord in one bar. */
export interface ReadChartQuestion extends QuestionBase {
  readonly kind: 'readChart';
  readonly key: Key;
  readonly steps: readonly ChordNumber[];
  /** The bar asked about, counting from 0. */
  readonly bar: number;
  /** Each bar's chord by name, as the chart writes it. */
  readonly names: readonly string[];
  /** Each chord as it sounds, its root the lowest note. */
  readonly chords: readonly (readonly number[])[];
  readonly answer: ChordNumber;
}
/** A chord chart is shown in one key, and the learner writes it again in another, a chord's name for each bar. */
export interface MoveChartQuestion extends QuestionBase {
  readonly kind: 'moveChart';
  readonly sourceKey: Key;
  readonly targetKey: Key;
  readonly steps: readonly ChordNumber[];
  /** Each bar's chord by name in the key the chart is written in. */
  readonly names: readonly string[];
  /** Each chord as it sounds in that key, and in the key it is moved to. */
  readonly chords: readonly (readonly number[])[];
  readonly moved: readonly (readonly number[])[];
  /** One chord's name for each bar, in the key it is moved to. */
  readonly answer: readonly string[];
}
/** The tune plays over its chords, and the learner names the chord under one word. */
export interface TuneChordQuestion extends QuestionBase {
  readonly kind: 'tuneChord';
  readonly key: Key;
  readonly tune: TuneId;
  readonly stop: number;
  /** True when the tune plays over its second set of chords, and the answer is the chord under the word there. */
  readonly second?: true;
  readonly syllable: string;
  readonly answer: ChordNumber;
}
/**
 * A phrase of three chords stops short of its last one. The learner hears it end on the 1 and
 * on the 6m, as often as they like, and picks the ending that sounds like home.
 */
export interface FindHomeChordQuestion extends QuestionBase {
  readonly kind: 'findHomeChord';
  readonly key: Key;
  readonly steps: readonly ChordNumber[];
  /** Each chord of the phrase as it sounds, its root the lowest note. */
  readonly chords: readonly (readonly number[])[];
  /** The endings to try, by number, and each as it sounds: its root at the bottom and the key's home note on top. */
  readonly endings: readonly ChordNumber[];
  readonly ends: readonly (readonly number[])[];
  readonly answer: ChordNumber;
}
export type Question =
  | SpellChordQuestion | NameChordQuestion | FindHomeQuestion | TransposeChordQuestion
  | FindNoteQuestion | NameNoteQuestion | HearNoteQuestion | FollowChangeQuestion | TuneChordQuestion | HearBassQuestion
  | FillChangeQuestion | PickChangeQuestion | ReadChartQuestion | MoveChartQuestion | FindHomeChordQuestion;
export type QuestionKind = Question['kind'];
export const QUESTION_KINDS = [
  'spellChord', 'nameChord', 'findHome', 'transposeChord', 'findNote', 'nameNote', 'hearNote', 'followChange', 'tuneChord', 'hearBass',
  'fillChange', 'pickChange', 'readChart', 'moveChart', 'findHomeChord',
] as const satisfies readonly QuestionKind[];

/** The ID version of a heard chord in a named spacing, a low note in another spacing, and a note in another octave. */
const HEARD_VERSION = 2;
/** The spacings a low note's chord has besides the low one, which is version 1's. */
export const BASS_VOICINGS = ['mid', 'wide'] as const satisfies readonly Voicing[];
export type BassVoicing = (typeof BASS_VOICINGS)[number];
/** The octave a heard note has besides version 1's, which is the one from middle C. */
export const NOTE_OCTAVES = ['low'] as const;
export type NoteOctave = (typeof NOTE_OCTAVES)[number];
const isBassVoicing = (value: unknown): value is BassVoicing => (BASS_VOICINGS as readonly unknown[]).includes(value);
const isNoteOctave = (value: unknown): value is NoteOctave => (NOTE_OCTAVES as readonly unknown[]).includes(value);
/** The spacing of a chord that is compared with its answers. */
export const COMPARED: Voicing = 'mid';

/** How an ID says a tune plays over its second set of chords. */
const SECOND_SET = 'second';

/** The lesson keyboard's lowest and highest notes, which a version 1 chord sounds on. */
const KEYS_FROM = 60;
const KEYS_TO = 76;

/**
 * The notes a heard chord sounds. A chord in a named spacing sounds as spaced. A version 1
 * chord sounds on the lesson keyboard: its notes in turn from middle C, each above the
 * last, and any past the top key an octave down. That is how it shipped, and the lesson's
 * `onKeyboard` places it the same way.
 */
export function heardNotes(question: NameChordQuestion): readonly number[] {
  if (question.voicing || question.presentation === 'compare') return question.notes;
  const placed: number[] = [];
  for (const note of question.notes) {
    let midi = KEYS_FROM + pitchClass(note);
    const below = placed[placed.length - 1];
    if (below !== undefined) while (midi <= below) midi += 12;
    placed.push(midi);
  }
  return placed.map((midi) => (midi > KEYS_TO ? midi - 12 : midi)).sort((a, b) => a - b);
}

/** The fewest and most chords a named change can hold. */
export const CHANGE_STEPS = [2, 4] as const;
/** The fewest and most chords of a change heard with one number left out, and the chords of one named whole. */
export const FILL_STEPS = [3, 4] as const;
export const PICK_STEPS = 4;
/** The bars of a chord chart, one chord in each. */
export const CHART_BARS = 4;
/** The chords of a phrase that stops before its last one, and the two chords it can end on: home in a major key, or the darker home on its 6. */
export const HOME_STEPS = 3;
export const HOME_ENDINGS = ['1', '6m'] as const satisfies readonly ChordNumber[];
/** How a heard change's chords are spaced: close, from the C below middle C, where the low note leads the ear. */
const CHANGE_VOICING: Voicing = 'low';
/** Notes for single-note questions sit in the octave from middle C, and a heard note in the `low` octave one under it. */
const NOTE_OCTAVE = 4;
const OCTAVE_OF: Record<NoteOctave, number> = { low: 3 };

function degreeOf(value: number): Degree {
  if (!Number.isInteger(value) || value < 1 || value > 7) throw new Error(`Invalid scale degree: ${value}`);
  return value as Degree;
}

function triad(key: Key, chord: ChordNumber) {
  const found = chordByNumber(key, chord);
  if (found.size !== 3) throw new Error(`${chord} is not a triad`);
  return found;
}

/** The chords of a heard change as they sound, or an error for a list that isn't one. */
function heardChange(key: Key, steps: readonly ChordNumber[], fewest: number, most: number): readonly (readonly number[])[] {
  if (!Array.isArray(steps) || steps.length < fewest || steps.length > most) throw new Error(fewest === most ? `A change to name has ${most} chords` : `A change with a chord left out has ${fewest} to ${most} chords`);
  // An ID joins a change's numbers with a dash, so a number that holds one can't be in it.
  if (steps.some((step) => typeof step !== 'string' || step.includes('-'))) throw new Error('A heard change holds three-note chords');
  return steps.map((step) => voiceRooted(key, step, CHANGE_VOICING).midi);
}

/** The chords of a chart as they sound, spaced as a heard change's are, or an error for a list that isn't a chart. */
function chartChords(key: Key, steps: readonly ChordNumber[]): readonly (readonly number[])[] {
  if (!Array.isArray(steps) || steps.length !== CHART_BARS) throw new Error(`A chart has ${CHART_BARS} bars`);
  // An ID joins a chart's numbers with a dash, so a number that holds one can't be in it.
  if (steps.some((step) => typeof step !== 'string' || step.includes('-'))) throw new Error('A chart holds three-note chords');
  return steps.map((step) => voiceRooted(key, step, CHANGE_VOICING).midi);
}

function listed(numbers: readonly string[]): string {
  return numbers.join(', then ');
}

export function createQuestion<Spec extends QuestionSpec>(spec: Spec): Extract<Question, { kind: Spec['kind'] }>;
export function createQuestion(spec: QuestionSpec): Question {
  if (!isKey('key' in spec ? spec.key : spec.sourceKey)) throw new Error('Unknown key');
  switch (spec.kind) {
    case 'spellChord': {
      const chord = triad(spec.key, spec.chord);
      return { kind: spec.kind, key: spec.key, chord: spec.chord, id: questionId(spec.kind, spec.key, spec.chord), prompt: `Build the ${spec.chord} chord`, answer: chord.pitchClasses };
    }
    case 'nameChord': {
      if (!PRESENTATIONS.includes(spec.presentation)) throw new Error('Invalid presentation');
      if (spec.voicing !== undefined) {
        // A heard chord in a named spacing is a version 2 question. Version 1's notes stay as they shipped.
        if (spec.presentation !== 'hear' || !isVoicing(spec.voicing)) throw new Error('Only a heard chord has a voicing');
        return {
          kind: spec.kind, key: spec.key, chord: spec.chord, presentation: spec.presentation, voicing: spec.voicing,
          id: questionIdAt(HEARD_VERSION, spec.kind, spec.key, spec.chord, spec.presentation, spec.voicing), prompt: 'Which chord is this?',
          notes: voiceRooted(spec.key, spec.chord, spec.voicing).midi, cadence: cadence(spec.key), answer: spec.chord,
        };
      }
      // A chord to compare sits from its root in the octave from middle C, where each answer can be played beside it.
      const voiced = spec.presentation === 'compare' ? voiceRooted(spec.key, spec.chord, COMPARED) : voiceChord(spec.key, spec.chord);
      return {
        kind: spec.kind, key: spec.key, chord: spec.chord, presentation: spec.presentation,
        id: questionId(spec.kind, spec.key, spec.chord, spec.presentation), prompt: 'Which chord is this?',
        notes: voiced.midi, cadence: cadence(spec.key), answer: spec.chord,
      };
    }
    case 'findHome':
      return { kind: spec.kind, key: spec.key, id: questionId(spec.kind, spec.key), prompt: 'Tap the 1', cadence: cadence(spec.key), answer: [pitchClass(nth(scale(spec.key), 0))] };
    case 'transposeChord': {
      if (!isKey(spec.targetKey)) throw new Error('Unknown key');
      const source = diatonicChord(spec.sourceKey, spec.degree);
      const target = diatonicChord(spec.targetKey, spec.degree);
      return {
        kind: spec.kind, sourceKey: spec.sourceKey, targetKey: spec.targetKey, degree: spec.degree,
        id: questionId(spec.kind, spec.sourceKey, spec.targetKey, spec.degree),
        prompt: `Build the ${source.number === target.number ? source.number : spec.degree} in both keys`,
        sourceChord: source.number, targetChord: target.number,
        sourceNotes: voiceChord(spec.sourceKey, source.number).midi, answer: target.pitchClasses,
      };
    }
    case 'findNote': {
      const degree = degreeOf(spec.degree);
      return { kind: spec.kind, key: spec.key, degree, id: questionId(spec.kind, spec.key, degree), prompt: `Tap the ${degree}`, answer: [pitchClass(nth(scale(spec.key), degree - 1))] };
    }
    case 'nameNote': {
      const degree = degreeOf(spec.degree);
      const pitch = scalePitch(spec.key, degree - 1, NOTE_OCTAVE);
      return { kind: spec.kind, key: spec.key, degree, id: questionId(spec.kind, spec.key, degree), prompt: `${noteName(pitch)} is which number?`, note: noteName(pitch), midi: pitch.midi, answer: `${degree}` };
    }
    case 'hearNote': {
      const degree = degreeOf(spec.degree);
      if (spec.presentation !== undefined && spec.presentation !== 'compare') throw new Error('A heard note is compared or it is heard alone');
      const compared = spec.presentation === 'compare';
      if (spec.octave !== undefined) {
        // A note in another octave is a version 2 question. A compared note stays where its answers play.
        if (compared || !isNoteOctave(spec.octave)) throw new Error('Only a note heard alone has another octave');
        return {
          kind: spec.kind, key: spec.key, degree, octave: spec.octave, id: questionIdAt(HEARD_VERSION, spec.kind, spec.key, degree, spec.octave), prompt: 'Which number is this note?',
          midi: scalePitch(spec.key, degree - 1, OCTAVE_OF[spec.octave]).midi, cadence: cadence(spec.key), answer: `${degree}`,
        };
      }
      return {
        kind: spec.kind, key: spec.key, degree, ...(compared ? { presentation: 'compare' as const } : {}),
        id: compared ? questionId(spec.kind, spec.key, degree, 'compare') : questionId(spec.kind, spec.key, degree), prompt: 'Which number is this note?',
        midi: scalePitch(spec.key, degree - 1, NOTE_OCTAVE).midi, cadence: cadence(spec.key), answer: `${degree}`,
      };
    }
    case 'hearBass': {
      // The low spacing is version 1's. Another spacing is a version 2 question.
      if (spec.voicing !== undefined && !isBassVoicing(spec.voicing)) throw new Error('A low note is spaced mid or wide, or left as version 1 has it');
      const voiced = voiceRooted(spec.key, spec.chord, spec.voicing ?? 'low');
      return {
        kind: spec.kind, key: spec.key, chord: spec.chord, ...(spec.voicing ? { voicing: spec.voicing } : {}),
        id: spec.voicing ? questionIdAt(HEARD_VERSION, spec.kind, spec.key, spec.chord, spec.voicing) : questionId(spec.kind, spec.key, spec.chord), prompt: 'Which number is the low note?',
        notes: voiced.midi, bass: nth(voiced.midi, 0), cadence: cadence(spec.key), answer: `${voiced.degree}`,
      };
    }
    case 'followChange': {
      const [fewest, most] = CHANGE_STEPS;
      if (!Array.isArray(spec.steps) || spec.steps.length < fewest || spec.steps.length > most) throw new Error('A change has two to four chords');
      const steps = [...spec.steps];
      return {
        kind: spec.kind, key: spec.key, steps, id: questionId(spec.kind, spec.key, ...steps),
        prompt: `Build ${listed(steps)}`, answer: steps.map((step) => triad(spec.key, step).pitchClasses),
      };
    }
    case 'fillChange': {
      const [fewest, most] = FILL_STEPS;
      const chords = heardChange(spec.key, spec.steps, fewest, most);
      const answer = Number.isInteger(spec.missing) ? spec.steps[spec.missing] : undefined;
      if (answer === undefined) throw new Error(`The change has no chord ${String(spec.missing)}`);
      const steps = [...spec.steps];
      return { kind: spec.kind, key: spec.key, steps, missing: spec.missing, id: questionId(spec.kind, spec.key, steps.join('-'), spec.missing), prompt: 'Which chord is missing?', chords, answer };
    }
    case 'pickChange': {
      const chords = heardChange(spec.key, spec.steps, PICK_STEPS, PICK_STEPS);
      const steps = [...spec.steps];
      const given = spec.given === undefined ? undefined : [...spec.given];
      // Given places go up, each a place of the change, and at least two are left to name. One left out is the question with a chord missing.
      if (given && (!given.length || given.some((place, index) => !Number.isInteger(place) || place < 0 || place >= steps.length || place <= (given[index - 1] ?? -1)) || steps.length - given.length < 2)) throw new Error('A change with places given shows some of its chords and leaves two or more to name');
      return {
        kind: spec.kind, key: spec.key, steps, ...(given ? { given } : {}),
        id: given ? questionId(spec.kind, spec.key, steps.join('-'), given.join('.')) : questionId(spec.kind, spec.key, steps.join('-')),
        prompt: given ? 'Name the missing chords' : 'Name each chord', chords, cadence: cadence(spec.key), answer: steps,
      };
    }
    case 'readChart': {
      const chords = chartChords(spec.key, spec.steps);
      const answer = Number.isInteger(spec.bar) ? spec.steps[spec.bar] : undefined;
      if (answer === undefined) throw new Error(`The chart has no bar ${String(spec.bar)}`);
      const steps = [...spec.steps];
      return {
        kind: spec.kind, key: spec.key, steps, bar: spec.bar, id: questionId(spec.kind, spec.key, steps.join('-'), spec.bar), prompt: 'Which number is this chord?',
        names: steps.map((step) => chordByNumber(spec.key, step).name), chords, answer,
      };
    }
    case 'moveChart': {
      if (!isKey(spec.targetKey)) throw new Error('Unknown key');
      if (spec.targetKey === spec.sourceKey) throw new Error('A chart moves to another key');
      const chords = chartChords(spec.sourceKey, spec.steps);
      const moved = chartChords(spec.targetKey, spec.steps);
      const steps = [...spec.steps];
      return {
        kind: spec.kind, sourceKey: spec.sourceKey, targetKey: spec.targetKey, steps, id: questionId(spec.kind, spec.sourceKey, spec.targetKey, steps.join('-')), prompt: `Move this chart to ${spec.targetKey}`,
        names: steps.map((step) => chordByNumber(spec.sourceKey, step).name), chords, moved, answer: steps.map((step) => chordByNumber(spec.targetKey, step).name),
      };
    }
    case 'tuneChord': {
      if (!isTuneId(spec.tune)) throw new Error(`Unknown tune: ${String(spec.tune)}`);
      const tune: Tune = TUNES[spec.tune];
      // Over the tune's second set of chords, the same word is another question with an ID of its own.
      if (spec.second !== undefined && spec.second !== true) throw new Error('A tune plays over its own chords or its second set');
      const second = spec.second === true;
      if (second && !tune.second) throw new Error(`${spec.tune} has one set of chords`);
      const under = chordUnder(tune, spec.stop, second);
      if (!askableStops(tune, second).includes(spec.stop) || !under) throw new Error(`Stop ${spec.stop} of ${spec.tune} can't be asked about`);
      const syllable = spoken(nth(tune.stops, spec.stop).syllable);
      triad(spec.key, under);
      return {
        kind: spec.kind, key: spec.key, tune: spec.tune, stop: spec.stop, ...(second ? { second: true as const } : {}),
        id: second ? questionId(spec.kind, spec.key, spec.tune, spec.stop, SECOND_SET) : questionId(spec.kind, spec.key, spec.tune, spec.stop), prompt: `Which chord is under "${syllable}"?`, syllable, answer: under,
      };
    }
    case 'findHomeChord': {
      // A minor key has no 6m, and its home is not in question.
      if (spec.key.endsWith('m')) throw new Error('A phrase that finds home is in a major key');
      const chords = heardChange(spec.key, spec.steps, HOME_STEPS, HOME_STEPS);
      if (!(HOME_ENDINGS as readonly string[]).includes(spec.home)) throw new Error(`A phrase is at home on ${HOME_ENDINGS.join(' or ')}`);
      const steps = [...spec.steps];
      // Both endings have the key's home note on top, so the ear goes by the chord under it.
      const home = nth(voiceRooted(spec.key, '1', CHANGE_VOICING).midi, 0);
      const ends = HOME_ENDINGS.map((ending) => (ending === '1' ? [home, home + 4, home + 7, home + 12] : [home - 3, home + 4, home + 9, home + 12]));
      return {
        kind: spec.kind, key: spec.key, steps, id: questionId(spec.kind, spec.key, steps.join('-'), spec.home), prompt: 'Which ending sounds like home?',
        chords, endings: HOME_ENDINGS, ends, answer: spec.home,
      };
    }
  }
}

function specFromParts(version: number, kind: string, parts: readonly string[]): QuestionSpec | null {
  const [key, second, third, fourth] = parts;
  if (!key || !isKey(key)) return null;
  const only = (count: number) => parts.length === count;
  // Version 2 holds a heard chord with its spacing, a low note with its spacing, and a note heard with its octave.
  if (version === HEARD_VERSION) {
    if (kind === 'nameChord') return only(4) && third === 'hear' && isVoicing(fourth) ? { kind, key, chord: second as ChordNumber, presentation: third, voicing: fourth } : null;
    if (kind === 'hearBass') return only(3) && isBassVoicing(third) ? { kind, key, chord: second as ChordNumber, voicing: third } : null;
    if (kind === 'hearNote') return only(3) && isNoteOctave(third) ? { kind, key, degree: Number(second) as Degree, octave: third } : null;
    return null;
  }
  if (version !== 1) return null;
  switch (kind) {
    case 'spellChord': return only(2) ? { kind, key, chord: second as ChordNumber } : null;
    case 'nameChord': return only(3) ? { kind, key, chord: second as ChordNumber, presentation: third as Presentation } : null;
    case 'hearBass': return only(2) ? { kind, key, chord: second as ChordNumber } : null;
    case 'findHome': return only(1) ? { kind, key } : null;
    case 'transposeChord': return only(3) && second && isKey(second) ? { kind, sourceKey: key, targetKey: second, degree: Number(third) as Degree } : null;
    case 'findNote':
    case 'nameNote':
    case 'hearNote': return only(2) ? { kind, key, degree: Number(second) as Degree } : kind === 'hearNote' && only(3) && third === 'compare' ? { kind, key, degree: Number(second) as Degree, presentation: 'compare' } : null;
    case 'followChange': return { kind, key, steps: parts.slice(1) as ChordNumber[] };
    case 'fillChange': return only(3) && second ? { kind, key, steps: second.split('-') as ChordNumber[], missing: Number(third) } : null;
    case 'pickChange': return only(2) && second ? { kind, key, steps: second.split('-') as ChordNumber[] } : only(3) && second && third ? { kind, key, steps: second.split('-') as ChordNumber[], given: third.split('.').map(Number) } : null;
    case 'readChart': return only(3) && second ? { kind, key, steps: second.split('-') as ChordNumber[], bar: Number(third) } : null;
    case 'moveChart': return only(3) && second && isKey(second) && third ? { kind, sourceKey: key, targetKey: second, steps: third.split('-') as ChordNumber[] } : null;
    case 'tuneChord': return second && isTuneId(second) && (only(3) || (only(4) && fourth === SECOND_SET)) ? { kind, key, tune: second, stop: Number(third), ...(only(4) ? { second: true as const } : {}) } : null;
    case 'findHomeChord': return only(3) && second && third ? { kind, key, steps: second.split('-') as ChordNumber[], home: third as ChordNumber } : null;
    default: return null;
  }
}

/**
 * Builds a question again from its ID, with no saved pool.
 * Returns `null` for an ID this build can't rebuild: another version, a kind it doesn't
 * know, or parts that name no real question. It never throws on an ID.
 */
export function questionById(id: string): Question | null {
  const parsed = parseQuestionId(id);
  if (!parsed) return null;
  const spec = specFromParts(parsed.version, parsed.kind, parsed.parts);
  if (!spec) return null;
  try {
    const question = createQuestion(spec);
    return question.id === id ? question : null;
  } catch {
    return null;
  }
}

/** How the review families that hold more than one question start. */
export const HEARD_CHORD = 'hear';
export const HEARD_NOTE = 'hearNote';
export const HEARD_BASS = 'hearBass';
/** A key's four-chord changes named whole, and its changes with two chords to name. */
export const NAMED_CHANGE = 'change';
export const NAMED_PART = 'changeGiven';
/**
 * The keys whose four-chord changes shipped each as a family of its own, before a key's
 * changes were one family. Their saved answers keep the due days they have.
 */
const CHANGE_ALONE: readonly Key[] = ['C', 'G'];

/** True for a family that can't be listed from its name: its questions are the ones a course's sections ask that are in it. */
export function isPooledFamily(family: string): boolean {
  return family.startsWith(`${NAMED_CHANGE}:`) || family.startsWith(`${NAMED_PART}:`);
}

/**
 * The family a question is reviewed in. A chord heard is `hear:4`, in any key and any
 * spacing. A note heard is `hearNote:5`, in any key and either octave, and a chord's low note
 * is `hearBass:4`, in any key and any spacing. A chord compared with its answers is not in `hear:4`. Every other question is a family of
 * its own, named by its ID. So is an ID this build can't rebuild into a question: text that
 * isn't laid out as an ID, a version or a shape this build doesn't write, or a key, a chord,
 * or a spacing it doesn't have. Such an ID may not mean what it looks like.
 */
export function reviewKey(id: string): string {
  const known = FAMILY_OF.get(id);
  if (known) return known;
  const question = questionById(id);
  // A restored backup can hold any text, so only an ID that rebuilds is kept.
  if (!question) return id;
  const family = question.kind === 'nameChord' && question.presentation === 'hear'
    ? `${HEARD_CHORD}:${question.chord}`
    : question.kind === 'hearNote' && question.presentation !== 'compare' ? `${HEARD_NOTE}:${question.degree}`
      : question.kind === 'hearBass' ? `${HEARD_BASS}:${question.chord}`
        // A key's four-chord changes are one family named whole and one with places given, in every key but the two whose changes shipped alone.
        : question.kind === 'pickChange' && !CHANGE_ALONE.includes(question.key) ? `${question.given ? NAMED_PART : NAMED_CHANGE}:${question.key}`
          // A word of a tune over its second set of chords is in the family of the same word over its own, which is named by that question's ID.
          : question.kind === 'tuneChord' && question.second ? questionId(question.kind, question.key, question.tune, question.stop) : id;
  FAMILY_OF.set(id, family);
  return family;
}
/** The family of each ID already rebuilt. An ID's family depends on nothing but the ID. */
const FAMILY_OF = new Map<string, string>();

/**
 * Every question of a review family, or `null` for a family that is one question. A chord
 * heard is one family in any key and any spacing. A note heard is one in any key and either
 * octave, and a chord's low note one in any key and any spacing. `reviewKey` names a
 * question's family. These are what a family that is due comes back as, so a chord heard is
 * listed in its named spacings, which have its own number as their low note, and as version 1
 * only where it has none. A version 1 ID in a saved log still names the family.
 */
export function familyMembers(family: string): readonly Question[] | null {
  const word = tuneWord(family);
  if (word) return word;
  const [what, which, ...more] = family.split(':');
  if (more.length || !which || (what !== HEARD_CHORD && what !== HEARD_NOTE && what !== HEARD_BASS)) return null;
  const known = FAMILIES.get(family);
  if (known) return known;
  // A restored backup can hold anything, so a family that names no chord or note is not built, or kept.
  if (what === HEARD_NOTE ? !/^[1-7]$/.test(which) : !chordNumbers().has(which)) return null;
  const built = (spec: QuestionSpec): Question[] => {
    try {
      return [createQuestion(spec)];
    } catch {
      return [];
    }
  };
  // A note comes back in either octave, and a low note in any spacing.
  const members = ALL_KEYS.flatMap((key) => (what === HEARD_NOTE
    ? [undefined, ...NOTE_OCTAVES].flatMap((octave) => built({ kind: 'hearNote', key, degree: Number(which) as Degree, ...(octave ? { octave } : {}) }))
    : what === HEARD_BASS ? [undefined, ...BASS_VOICINGS].flatMap((voicing) => built({ kind: 'hearBass', key, chord: which as ChordNumber, ...(voicing ? { voicing } : {}) }))
    : heardIn(key, which as ChordNumber)));
  FAMILIES.set(family, members);
  return members;
}
/** Both questions about a word of a tune that has a second set of chords, for the family its own-set ID names. `null` for any other family. */
function tuneWord(family: string): readonly Question[] | null {
  if (!family.includes(':tuneChord:')) return null;
  const known = FAMILIES.get(family);
  if (known) return known;
  const own = questionById(family);
  if (own?.kind !== 'tuneChord' || own.second) return null;
  try {
    const members = [own, createQuestion({ kind: 'tuneChord', key: own.key, tune: own.tune, stop: own.stop, second: true })];
    FAMILIES.set(family, members);
    return members;
  } catch {
    // The tune has one set of chords, or this word has none under it in the second.
    return null;
  }
}

/**
 * A chord heard in one key: in each named spacing, and as version 1 where that has its own
 * number as its low note too, or where the chord has no spacing.
 */
function heardIn(key: Key, chord: ChordNumber): Question[] {
  const built = (spec: QuestionSpec): Question[] => {
    try {
      return [createQuestion(spec)];
    } catch {
      return [];
    }
  };
  const spaced = VOICINGS.flatMap((voicing) => built({ kind: 'nameChord', key, chord, presentation: 'hear', voicing }));
  const plain = built({ kind: 'nameChord', key, chord, presentation: 'hear' });
  const low = (question: Question | undefined) => (question?.kind === 'nameChord' ? pitchClass(Math.min(...heardNotes(question))) : null);
  return [...spaced, ...plain.filter((question) => !spaced.length || low(question) === low(spaced[0]))];
}

/** Families already worked out. A family's members depend on nothing but its name. */
const FAMILIES = new Map<string, readonly Question[]>();

/**
 * What a sitting hears or shows once: a four-chord change, whole or with places given, by its
 * key and chords, and a change with a chord left out by its key and what the screen shows,
 * such as `1 ? 5 1`. Two of these would let one answer settle the other: the same change heard
 * twice, or the same screen with the first answer ruled out of the second. `null` for any
 * other question.
 */
export function heardOnce(question: Question): string | null {
  if (question.kind === 'pickChange') return `change:${question.key}:${question.steps.join('-')}`;
  if (question.kind === 'fillChange') return `missing:${question.key}:${question.steps.map((step, place) => (place === question.missing ? '?' : step)).join(' ')}`;
  return null;
}

/**
 * What a question asks the ear in one key, whatever its spacing or octave: `asks` is the kind
 * and the key, and `answer` the chord or the note. `null` for any other question. A sitting
 * picks among these by answer first and spacing second, so a chord asked once is as likely as
 * any other to come again.
 */
export function heardAs(question: Question): { readonly asks: string; readonly answer: string } | null {
  if (question.kind === 'nameChord' && question.presentation === 'hear' && question.voicing) return { asks: `nameChord:${question.key}`, answer: question.chord };
  if (question.kind === 'hearBass') return { asks: `hearBass:${question.key}`, answer: question.chord };
  if (question.kind === 'hearNote' && question.presentation !== 'compare') return { asks: `hearNote:${question.key}`, answer: `${question.degree}` };
  return null;
}
let numbers: ReadonlySet<string> | undefined;
/** Every chord number some key has. */
const chordNumbers = () => (numbers ??= new Set(ALL_KEYS.flatMap((key) => ([3, 4] as const).flatMap((size) => diatonicChords(key, size).map((chord) => chord.number as string)))));

export type TapAnswer = readonly number[];
export type GivenAnswer = string | readonly string[] | TapAnswer | readonly TapAnswer[];

function sameNotes(want: readonly number[], given: unknown): boolean {
  if (!Array.isArray(given) || given.length !== want.length || !given.every((note) => typeof note === 'number' && isMidi(note))) return false;
  const got = new Set((given as number[]).map(pitchClass));
  return got.size === want.length && want.every((pc) => got.has(pc));
}

/** One chord of a named change. Tap rules are the same as for building a chord. */
export function checkStep(question: FollowChangeQuestion, step: number, given: TapAnswer): boolean {
  const want = question.answer[step];
  return want !== undefined && sameNotes(want, given);
}

/**
 * Whether an answer is right.
 * A label question takes the label's text. A tap question takes MIDI notes: exactly the
 * asked number of notes, any octave, any order, no doubled note. A named change takes one
 * list of notes per chord, in order. A change named by ear takes one label per chord, in
 * order, and is right only when every one is. So does a chart that is moved, a name for each bar.
 */
export function checkAnswer(question: Question, given: GivenAnswer): boolean {
  switch (question.kind) {
    case 'nameChord':
    case 'nameNote':
    case 'hearNote':
    case 'tuneChord':
    case 'hearBass':
    case 'fillChange':
    case 'readChart':
    case 'findHomeChord':
      return typeof given === 'string' && given === question.answer;
    case 'pickChange':
    case 'moveChart':
      return Array.isArray(given) && given.length === question.answer.length && question.answer.every((want, index) => given[index] === want);
    case 'followChange':
      return Array.isArray(given) && given.length === question.answer.length && question.answer.every((want, index) => sameNotes(want, given[index]));
    default:
      return sameNotes(question.answer, given);
  }
}

/** How the learner answers: taps on the keyboard, one label, a chord per step, or a label per chord heard or per bar of a chart. */
export function answerMode(question: Question): 'tap' | 'label' | 'steps' | 'labels' {
  if (question.kind === 'followChange') return 'steps';
  if (question.kind === 'pickChange' || question.kind === 'moveChart') return 'labels';
  return typeof question.answer === 'string' ? 'label' : 'tap';
}

/** True when the answer has to come from the ear alone. The cadence, or the tune, is all there is to go on. */
export function isListening(question: Question): boolean {
  return question.kind === 'hearNote' || question.kind === 'tuneChord' || question.kind === 'hearBass' || question.kind === 'fillChange' || question.kind === 'pickChange' || question.kind === 'findHomeChord'
    || (question.kind === 'nameChord' && question.presentation !== 'see');
}

/** Whether the question an ID names is answered by ear. An ID this build can't rebuild is not. */
export function isHeardId(id: QuestionId): boolean {
  const question = questionById(id);
  return question !== null && isListening(question);
}

/**
 * True for a listening question that lets the learner play each answer first. It is how a chord or a note is first heard, so it waits for no listening delay.
 * A phrase tried with each ending is one too.
 */
export function isGuided(question: Question): boolean {
  return ((question.kind === 'nameChord' || question.kind === 'hearNote') && question.presentation === 'compare') || question.kind === 'findHomeChord';
}

/**
 * False for a question that teaches and is never held against the learner. Which ending sounds
 * like home is a call the ear makes, so no checkpoint and no mastery test asks it.
 */
export function isTested(question: Question): boolean {
  return question.kind !== 'findHomeChord';
}
