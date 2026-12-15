/**
 * Section 1 of the theory course: the key of C, in nine lessons, the ninth a checkpoint.
 *
 * To reorder the course, move entries in `LESSONS`. Nothing else stores a lesson's
 * position. `tests/courses/section1.test.ts` then says whether the new order still teaches
 * every idea before a lesson asks about it.
 */
import type { ChordNumber, Degree } from '../../engine/chords';
import { DEGREES } from '../../engine/chords';
import type { IdeaId, IdeaSpec, LessonSpec, SectionSpec, SlotSpec, TeachPart } from '../../engine/course';
import type { Question, QuestionSpec } from '../../engine/questions';
import { TUNES, askableStops } from '../../engine/tunes';
import { AMAZING_GRACE } from './amazing-grace';

const KEY = 'C';
const BRIDGE = 'G';
const TUNE = 'amazing-grace';

/** Lessons to wait after an idea is taught before the ear is tested on it alone. A setting to tune. */
const NOTE_DELAY = 1;
const CHORD_DELAY = 2;

const MAJORS = ['1', '4', '5'] as const satisfies readonly ChordNumber[];
const MINORS = ['2m', '6m', '3m'] as const satisfies readonly ChordNumber[];
const SIX = [...MAJORS, ...MINORS] as const;
type Taught = (typeof SIX)[number];

const chordIdea = (chord: string): IdeaId => `chord-${chord}`;
const keyIdea = (key: string): IdeaId => `key-${key}`;

const IDEAS: readonly IdeaSpec[] = [
  { id: 'home', listeningDelay: 0 },
  { id: 'scale', listeningDelay: NOTE_DELAY },
  ...SIX.map((chord) => ({ id: chordIdea(chord), listeningDelay: CHORD_DELAY })),
  { id: keyIdea(BRIDGE), listeningDelay: CHORD_DELAY },
  { id: 'tune', listeningDelay: 0 },
];

/** The ideas a question is about. A question outside section 1 gets `null`. */
function ideasOf(question: Question): readonly IdeaId[] | null {
  const known = (chord: string) => (SIX as readonly string[]).includes(chord);
  const inKey = (key: string) => (key === KEY ? [] : key === BRIDGE ? [keyIdea(BRIDGE)] : null);
  switch (question.kind) {
    case 'findHome':
      return question.key === KEY ? ['home'] : null;
    case 'findNote':
    case 'nameNote':
    case 'hearNote':
      return question.key === KEY ? ['scale'] : null;
    case 'spellChord':
    case 'nameChord': {
      const key = inKey(question.key);
      return key && known(question.chord) ? [chordIdea(question.chord), ...key] : null;
    }
    case 'followChange':
      return question.key === KEY && question.steps.every(known) ? [...new Set(question.steps.map(chordIdea))] : null;
    case 'transposeChord': {
      const [source, target] = [inKey(question.sourceKey), inKey(question.targetKey)];
      return source && target && known(question.sourceChord) ? [chordIdea(question.sourceChord), ...new Set([...source, ...target])] : null;
    }
    case 'hearBass':
    case 'fillChange':
    case 'pickChange':
    case 'readChart':
    case 'moveChart':
    case 'findHomeChord':
      return null;
    case 'tuneChord':
      return question.key === KEY && question.tune === TUNE && known(question.answer) ? ['tune', chordIdea(question.answer)] : null;
  }
}

// ---- Pools. Each is a list of question specs a slot can draw from.

const all = <Item>(items: readonly Item[], make: (item: Item) => QuestionSpec): readonly QuestionSpec[] => items.map(make);
const HOME: readonly QuestionSpec[] = [{ kind: 'findHome', key: KEY }];
const find = all(DEGREES, (degree: Degree) => ({ kind: 'findNote', key: KEY, degree }));
const nameNote = all(DEGREES, (degree: Degree) => ({ kind: 'nameNote', key: KEY, degree }));
const hearNote = all(DEGREES, (degree: Degree) => ({ kind: 'hearNote', key: KEY, degree }));
const build = (...chords: Taught[]) => all(chords, (chord) => ({ kind: 'spellChord', key: KEY, chord }));
const see = (...chords: Taught[]) => all(chords, (chord) => ({ kind: 'nameChord', key: KEY, chord, presentation: 'see' }));
const hear = (...chords: Taught[]) => all(chords, (chord) => ({ kind: 'nameChord', key: KEY, chord, presentation: 'hear' }));
const change = (...steps: Taught[][]) => all(steps, (list) => ({ kind: 'followChange', key: KEY, steps: list }));
const buildInG = all(MAJORS, (chord) => ({ kind: 'spellChord', key: BRIDGE, chord }));
const moveToG = all([1, 4, 5] as const, (degree) => ({ kind: 'transposeChord', sourceKey: KEY, targetKey: BRIDGE, degree }));

/** Named changes on the three major chords, used from the lesson where all three are known. */
const MAJOR_CHANGES = change(['1', '4', '5'], ['1', '5', '4'], ['4', '5', '1'], ['5', '4', '1']);
/** Named changes that bring in the minor chords taught first. */
const MIXED_CHANGES = change(['1', '6m', '4'], ['6m', '4', '5'], ['2m', '5', '1'], ['6m', '2m', '5']);

// ---- Teaching screens. Notes are on the lesson keyboard, middle C (60) up to E (76).

const C: Record<Taught, readonly number[]> = { '1': [60, 64, 67], '2m': [62, 65, 69], '3m': [64, 67, 71], '4': [65, 69, 72], '5': [67, 71, 74], '6m': [69, 72, 76] };
const part = (chord: Taught): TeachPart => ({ label: chord, notes: C[chord], together: true });

const ask = (pool: readonly QuestionSpec[]): SlotSpec => ({ pool });
/** A place that a due review takes when one is waiting. */
const orReview = (pool: readonly QuestionSpec[]): SlotSpec => ({ pool, yields: true });

// ---- The lessons, in order.

const LESSONS: readonly LessonSpec[] = [
  {
    id: 'scale-numbers', title: 'The scale numbers', kind: 'lesson', teaches: ['scale'],
    teach: { title: 'The scale numbers', text: 'Count the white keys up from home. C is 1 and B is 7.', parts: [{ label: '1 to 7', notes: [60, 62, 64, 65, 67, 69, 71] }] },
    slots: [ask(find), ask(nameNote), ask(find), ask(nameNote), orReview(find), ask(nameNote), ask(find), orReview(nameNote), ask(find), orReview(HOME)],
    reviews: ['home'],
  },
  {
    id: 'chord-1', title: 'The 1 chord', kind: 'lesson', teaches: [chordIdea('1')],
    teach: { title: 'The 1 chord', text: 'Start on home, C. Stack every other note from there. This chord sounds like home.', parts: [part('1')] },
    slots: [ask(see('1')), ask(build('1')), ask(hearNote), orReview(find), ask(hearNote), orReview(nameNote), ask(hearNote), orReview(find), ask(hearNote), ask(nameNote)],
    reviews: ['scale', 'home'],
  },
  {
    id: 'chord-5', title: 'The 5 chord', kind: 'lesson', teaches: [chordIdea('5')],
    teach: { title: 'The 5 chord', text: 'Count up to 5 from home, C to G. Stack every other note from there. It pulls back toward home.', parts: [part('1'), part('5')] },
    slots: [ask(see('5')), ask(build('5')), ask(hearNote), orReview(see('1')), orReview(build('1')), ask(hearNote), orReview(nameNote), ask(find), ask(hearNote), ask(find)],
    reviews: ['scale', chordIdea('1'), 'home'],
  },
  {
    id: 'chord-4', title: 'The 4 chord', kind: 'lesson', teaches: [chordIdea('4')],
    teach: { title: 'The 4 chord', text: 'Count up to 4 from home, C to F. Stack every other note from there. It leans away from home.', parts: [part('1'), part('4')] },
    slots: [ask(see('4')), ask(build('4')), ask(hear('1')), orReview(see('1', '5')), orReview(build('1', '5')), ask(hearNote), ask(MAJOR_CHANGES), orReview(hearNote), ask(MAJOR_CHANGES), ask(find)],
    reviews: [chordIdea('1'), chordIdea('5'), 'scale', 'home'],
  },
  {
    id: 'minor-2-6', title: 'Minor chords: 2 and 6', kind: 'lesson', teaches: [chordIdea('2m'), chordIdea('6m')],
    teach: { title: 'Minor chords: 2 and 6', text: "Stack every other note from 2, and from 6. Both sound darker. That's minor, the m in 2m and 6m.", parts: [part('1'), part('2m'), part('6m')] },
    slots: [ask(see('2m')), ask(build('2m')), ask(see('6m')), ask(build('6m')), ask(hear('1', '5')), orReview(build(...MAJORS)), orReview(see(...MAJORS)), ask(hear('1', '5')), orReview(MAJOR_CHANGES), ask(hearNote)],
    reviews: [chordIdea('1'), chordIdea('4'), chordIdea('5'), 'scale', 'home'],
  },
  {
    id: 'minor-3-all-six', title: 'The 3 minor and all six', kind: 'lesson', teaches: [chordIdea('3m')],
    teach: { title: 'The 3 minor', text: 'Stack every other note from 3, E. That makes six chords from one scale.', parts: [part('1'), part('3m')] },
    slots: [ask(see('3m')), ask(build('3m')), ask(see(...SIX)), ask(build(...SIX)), ask(hear(...MAJORS)), ask(MIXED_CHANGES), orReview(build('2m', '6m')), orReview(see('2m', '6m')), ask(hear(...MAJORS)), orReview(hearNote)],
    reviews: [chordIdea('1'), chordIdea('4'), chordIdea('5'), chordIdea('2m'), chordIdea('6m'), 'scale', 'home'],
  },
  {
    // Half by ear, half review.
    id: 'hear-1-4-5', title: 'Hear 1, 4 and 5', kind: 'lesson', review: true, teaches: [],
    slots: [ask(hear(...MAJORS)), orReview(build(...SIX)), ask(hear(...MAJORS)), orReview(see(...SIX)), ask(hearNote), orReview(MIXED_CHANGES), ask(hear(...MAJORS)), orReview(build(...SIX)), ask(hearNote), orReview(MAJOR_CHANGES)],
    reviews: ['scale', ...SIX.map(chordIdea), 'home'],
  },
  {
    id: 'move-to-g', title: 'Move it to G', kind: 'lesson', teaches: [keyIdea(BRIDGE)],
    teach: {
      title: 'Move it to G', text: 'Make G home and the numbers move with it. 4 is now C, 5 is D, and 1 is G.',
      parts: [{ label: '4', notes: [60, 64, 67], together: true }, { label: '5', notes: [62, 66, 69], together: true }, { label: '1', notes: [67, 71, 74], together: true }],
    },
    slots: [ask(buildInG), ask(moveToG), ask(buildInG), ask(moveToG), ask(hear(...MINORS)), ask(buildInG), orReview(hear(...MINORS)), orReview(moveToG), orReview(hear(...SIX)), ask(MIXED_CHANGES)],
    reviews: [...SIX.map(chordIdea), 'scale', 'home'],
  },
  {
    // Half by ear, three chords and two notes, so building alone can't pass it. The rest: three to build, one to name, and a change.
    id: 'checkpoint', title: 'Checkpoint', kind: 'checkpoint', teaches: [],
    slots: [ask(hear(...SIX)), ask(build(...SIX)), ask(hearNote), ask(see(...SIX)), ask(hear(...SIX)), ask(build(...SIX)), ask(buildInG), ask(hear(...SIX)), ask(MIXED_CHANGES), ask(hearNote)],
    reviews: [],
  },
];

export const SECTION_1: SectionSpec = {
  id: 'c',
  title: 'The key of C',
  key: KEY,
  teaches: 'The scale numbers, six chords',
  tune: { id: TUNE, ...TUNES[TUNE] },
  card: {
    words: 'A-ma-zing grace, how sweet the sound',
    beat: 0.6,
    // 1, 1, 4, 1: the plain chords, with the 4 turned so it sits close to the 1.
    chords: [{ beat: 1, notes: [48, 52, 55, 60] }, { beat: 4, notes: [48, 52, 55, 60] }, { beat: 7, notes: [48, 53, 57, 60] }, { beat: 10, notes: [48, 52, 55, 60] }],
    names: ['Joy to the World', 'Amazing Grace', 'Twinkle, Twinkle'],
    mastered: AMAZING_GRACE,
  },
  ideas: IDEAS,
  chords: (['1', '2m', '3m', '4', '5', '6m'] as const).map((chord) => ({ chord, idea: chordIdea(chord) })),
  before: ['home'],
  after: ['tune'],
  lessons: LESSONS,
  testOnly: askableStops(TUNES[TUNE]).map((stop) => ({ kind: 'tuneChord', key: KEY, tune: TUNE, stop })),
  ideasOf,
};
