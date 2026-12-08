/**
 * Section 1 of the theory course: the key of C, in nine lessons, the ninth a checkpoint.
 *
 * To reorder the course, move entries in `LESSONS`. Nothing else stores a lesson's
 * position. `tests/courses/section1.test.ts` then says whether the new order still teaches
 * every idea before a lesson asks about it.
 */
import type { ChordNumber, Degree } from '../../engine/chords';
import { DEGREES } from '../../engine/chords';
import type { IdeaId, IdeaSpec, LessonSpec, SectionSpec, SlotSpec } from '../../engine/course';
import type { Question, QuestionSpec } from '../../engine/questions';
import { TUNES, askableStops } from '../../engine/tunes';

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

const ask = (pool: readonly QuestionSpec[]): SlotSpec => ({ pool });
/** A place that a due review takes when one is waiting. */
const orReview = (pool: readonly QuestionSpec[]): SlotSpec => ({ pool, yields: true });

// ---- The lessons, in order.

const LESSONS: readonly LessonSpec[] = [
  {
    id: 'scale-numbers', title: 'The scale numbers', kind: 'lesson', teaches: ['scale'],
    slots: [ask(find), ask(nameNote), ask(find), ask(nameNote), orReview(find), ask(nameNote), ask(find), orReview(nameNote), ask(find), orReview(HOME)],
    reviews: ['home'],
  },
  {
    id: 'chord-1', title: 'The 1 chord', kind: 'lesson', teaches: [chordIdea('1')],
    slots: [ask(see('1')), ask(build('1')), ask(hearNote), orReview(find), ask(hearNote), orReview(nameNote), ask(hearNote), orReview(find), ask(hearNote), ask(nameNote)],
    reviews: ['scale', 'home'],
  },
  {
    id: 'chord-5', title: 'The 5 chord', kind: 'lesson', teaches: [chordIdea('5')],
    slots: [ask(see('5')), ask(build('5')), ask(hearNote), orReview(see('1')), orReview(build('1')), ask(hearNote), orReview(nameNote), ask(find), ask(hearNote), ask(find)],
    reviews: ['scale', chordIdea('1'), 'home'],
  },
  {
    id: 'chord-4', title: 'The 4 chord', kind: 'lesson', teaches: [chordIdea('4')],
    slots: [ask(see('4')), ask(build('4')), ask(hear('1')), orReview(see('1', '5')), orReview(build('1', '5')), ask(hearNote), ask(MAJOR_CHANGES), orReview(hearNote), ask(MAJOR_CHANGES), ask(find)],
    reviews: [chordIdea('1'), chordIdea('5'), 'scale', 'home'],
  },
  {
    id: 'minor-2-6', title: 'Minor chords: 2 and 6', kind: 'lesson', teaches: [chordIdea('2m'), chordIdea('6m')],
    slots: [ask(see('2m')), ask(build('2m')), ask(see('6m')), ask(build('6m')), ask(hear('1', '5')), orReview(build(...MAJORS)), orReview(see(...MAJORS)), ask(hear('1', '5')), orReview(MAJOR_CHANGES), ask(hearNote)],
    reviews: [chordIdea('1'), chordIdea('4'), chordIdea('5'), 'scale', 'home'],
  },
  {
    id: 'minor-3-all-six', title: 'The 3 minor and all six', kind: 'lesson', teaches: [chordIdea('3m')],
    slots: [ask(see('3m')), ask(build('3m')), ask(see(...SIX)), ask(build(...SIX)), ask(hear(...MAJORS)), ask(MIXED_CHANGES), orReview(build('2m', '6m')), orReview(see('2m', '6m')), ask(hear(...MAJORS)), orReview(hearNote)],
    reviews: [chordIdea('1'), chordIdea('4'), chordIdea('5'), chordIdea('2m'), chordIdea('6m'), 'scale', 'home'],
  },
  {
    id: 'hear-1-4-5', title: 'Hear 1, 4 and 5', kind: 'lesson', teaches: [],
    slots: [ask(hear(...MAJORS)), ask(build(...SIX)), ask(hear(...MAJORS)), ask(MIXED_CHANGES), ask(hear(...MAJORS)), orReview(build(...SIX)), orReview(hearNote), orReview(build(...SIX)), ask(MAJOR_CHANGES), ask(hearNote)],
    reviews: ['scale', ...SIX.map(chordIdea), 'home'],
  },
  {
    id: 'move-to-g', title: 'Move it to G', kind: 'lesson', teaches: [keyIdea(BRIDGE)],
    slots: [ask(buildInG), ask(moveToG), ask(buildInG), ask(moveToG), ask(hear(...MINORS)), ask(buildInG), orReview(hear(...MINORS)), orReview(moveToG), orReview(hear(...SIX)), ask(MIXED_CHANGES)],
    reviews: [...SIX.map(chordIdea), 'scale', 'home'],
  },
  {
    // Five spelling, three by ear, two naming or transfer: the mix the pass rule counts.
    id: 'checkpoint', title: 'Checkpoint', kind: 'checkpoint', teaches: [],
    slots: [ask(build(...SIX)), ask(hear(...SIX)), ask(see(...SIX)), ask(build(...SIX)), ask(hearNote), ask(build(...SIX)), ask(buildInG), ask(hear(...SIX)), ask(MIXED_CHANGES), ask(build(...SIX))],
    reviews: [],
  },
];

export const SECTION_1: SectionSpec = {
  id: 'c',
  title: 'The key of C',
  key: KEY,
  tune: TUNE,
  ideas: IDEAS,
  chords: (['1', '2m', '3m', '4', '5', '6m'] as const).map((chord) => ({ chord, idea: chordIdea(chord) })),
  before: ['home'],
  after: ['tune'],
  lessons: LESSONS,
  testOnly: askableStops(TUNES[TUNE]).map((stop) => ({ kind: 'tuneChord', key: KEY, tune: TUNE, stop })),
  ideasOf,
};
