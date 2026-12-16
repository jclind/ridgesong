/**
 * Section 1 of the theory course: three chords in the key of C, in eight lessons. The fifth
 * is practice and the eighth a checkpoint.
 *
 * To reorder the course, move entries in `LESSONS`. Nothing else stores a lesson's
 * position. `tests/courses/section1.test.ts` then says whether the new order still teaches
 * every idea before a lesson asks about it.
 *
 * It took the place of section `c`, which had nine lessons and six chords. `replaces` says
 * what a lesson finished there counts as here.
 */
import type { ChordNumber, Degree } from '../../engine/chords';
import { DEGREES } from '../../engine/chords';
import type { IdeaId, IdeaSpec, LessonSpec, SectionSpec, SlotSpec, TeachPart } from '../../engine/course';
import type { Question, QuestionSpec } from '../../engine/questions';
import { TUNES, askableStops } from '../../engine/tunes';
import { AMAZING_GRACE } from './amazing-grace';

const KEY = 'C';
const TUNE = 'amazing-grace';
/** The first visit's tune, which the learner has had since before lesson 1. */
const BUNS = 'hot-cross-buns';

/**
 * Lessons to wait after an idea is taught before the ear is tested on it alone. A chord is
 * heard in its own lesson too, but beside its answers, each of which can be played.
 */
const DELAY = 1;

const THREE = ['1', '4', '5'] as const satisfies readonly ChordNumber[];
type Taught = (typeof THREE)[number];

const chordIdea = (chord: string): IdeaId => `chord-${chord}`;

const IDEAS: readonly IdeaSpec[] = [
  { id: 'home', listeningDelay: 0 },
  { id: 'scale', listeningDelay: DELAY },
  ...THREE.map((chord) => ({ id: chordIdea(chord), listeningDelay: DELAY })),
  // Each of these is a way of listening or reading, taught by the lesson that first asks it.
  { id: 'low-note', listeningDelay: 0 },
  { id: 'heard-change', listeningDelay: 0 },
  { id: 'chart', listeningDelay: 0 },
  { id: 'under-a-tune', listeningDelay: 0 },
  { id: 'tune', listeningDelay: 0 },
];

/** The ideas a question is about. A question outside section 1 gets `null`. */
function ideasOf(question: Question): readonly IdeaId[] | null {
  const known = (chord: string) => (THREE as readonly string[]).includes(chord);
  const chords = (steps: readonly string[]) => [...new Set(steps.map(chordIdea))];
  switch (question.kind) {
    case 'findHome':
      return question.key === KEY ? ['home'] : null;
    case 'findNote':
    case 'nameNote':
    case 'hearNote':
      return question.key === KEY ? ['scale'] : null;
    case 'spellChord':
    case 'nameChord':
      return question.key === KEY && known(question.chord) ? [chordIdea(question.chord)] : null;
    case 'followChange':
      return question.key === KEY && question.steps.every(known) ? chords(question.steps) : null;
    case 'hearBass':
      return question.key === KEY && known(question.chord) ? ['low-note', chordIdea(question.chord)] : null;
    case 'fillChange':
      return question.key === KEY && question.steps.every(known) ? ['heard-change', ...chords(question.steps)] : null;
    case 'readChart':
      return question.key === KEY && question.steps.every(known) ? ['chart', ...chords(question.steps)] : null;
    case 'tuneChord':
      if (question.key !== KEY || !known(question.answer)) return null;
      // The section's own tune is asked about once the section is finished. The first visit's is asked about in a lesson.
      return question.tune === TUNE ? ['tune', chordIdea(question.answer)] : question.tune === BUNS ? ['under-a-tune', chordIdea(question.answer)] : null;
    // Later sections teach these: a change named whole, a chart or a chord moved to another key, and which chord is home.
    case 'pickChange':
    case 'moveChart':
    case 'transposeChord':
    case 'findHomeChord':
      return null;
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
/** A chord heard beside its answers, each of which can be played to compare. It is how a chord is first heard. */
const compare = (...chords: Taught[]) => all(chords, (chord) => ({ kind: 'nameChord', key: KEY, chord, presentation: 'compare' }));
const lowNote = (...chords: Taught[]) => all(chords, (chord) => ({ kind: 'hearBass', key: KEY, chord }));
const change = (...steps: Taught[][]) => all(steps, (list) => ({ kind: 'followChange', key: KEY, steps: list }));
const missing = (...changes: [Taught[], number][]) => all(changes, ([steps, place]) => ({ kind: 'fillChange', key: KEY, steps, missing: place }));
const read = (...charts: [Taught[], number][]) => all(charts, ([steps, bar]) => ({ kind: 'readChart', key: KEY, steps, bar }));

/** The change the 4 chord's lesson builds, out from home and back. */
const HOME_AND_BACK = change(['1', '4', '5', '1']);
/** Changes to build on the three chords, used from the lesson after all three are known. */
const CHANGES = change(['1', '4', '5', '1'], ['1', '5', '4', '1'], ['1', '4', '5'], ['4', '5', '1'], ['5', '4', '1']);
/** A change heard with one chord left out. The first and last chords are never the one left out of a change of four. */
const MISSING = missing([['1', '4', '5', '1'], 1], [['1', '4', '5', '1'], 2], [['1', '5', '4', '1'], 1], [['1', '5', '4', '1'], 2], [['1', '4', '1', '5'], 1], [['1', '4', '1', '5'], 3]);
/** A chart of four bars, one bar's number asked for. */
const CHARTS = read([['1', '4', '5', '1'], 1], [['1', '4', '5', '1'], 2], [['1', '5', '4', '1'], 1], [['1', '5', '4', '1'], 2], [['1', '4', '1', '5'], 3], [['4', '1', '5', '1'], 0]);
/** The chord under a word of the first visit's tune: a "cross", a "buns", "One", and "Two". */
const UNDER = all([1, 2, 6, 10, 15, 16], (stop) => ({ kind: 'tuneChord', key: KEY, tune: BUNS, stop }));

// ---- Teaching screens. Notes are on the lesson keyboard, middle C (60) up to E (76).

const C: Record<Taught, readonly number[]> = { '1': [60, 64, 67], '4': [65, 69, 72], '5': [67, 71, 74] };
const part = (chord: Taught): TeachPart => ({ label: chord, notes: C[chord], together: true });
/** A chord by its name, as a chart writes it. */
const named = (name: string, chord: Taught): TeachPart => ({ label: name, notes: C[chord], together: true });

const ask = (pool: readonly QuestionSpec[]): SlotSpec => ({ pool });
/** A place that a due review takes when one is waiting. */
const orReview = (pool: readonly QuestionSpec[]): SlotSpec => ({ pool, yields: true });

// ---- The lessons, in order.

const LESSONS: readonly LessonSpec[] = [
  {
    id: 'one-chord', title: 'The 1 chord', kind: 'lesson', teaches: ['scale', chordIdea('1')],
    // The words are few enough for the shortest phone, under a title on one line.
    teach: {
      title: 'The 1 chord', text: 'Count the white keys up from home. C is 1 and B is 7. Stack every other note from 1. That chord sounds like home.',
      parts: [{ label: '1 to 7', notes: [60, 62, 64, 65, 67, 69, 71] }, part('1')],
    },
    // A lesson asks no question twice, so the new chord is seen once and built once. One that is missed comes back at the end.
    slots: [ask(find), ask(nameNote), ask(see('1')), ask(build('1')), ask(find), ask(nameNote), ask(find), ask(nameNote), ask(find), orReview(HOME)],
    reviews: ['home'],
  },
  {
    id: 'five-chord', title: 'The 5 chord', kind: 'lesson', teaches: [chordIdea('5')],
    teach: { title: 'The 5 chord', text: 'Count up to 5 from home, C to G. Stack every other note from there. It pulls back toward home.', parts: [part('1'), part('5')] },
    // Each of the two chords is heard once beside its answers. The 1 is built and seen again, when nothing else is due.
    slots: [ask(see('5')), ask(build('5')), ask(compare('1', '5')), ask(hearNote), orReview(build('1')), ask(compare('1', '5')), ask(hearNote), orReview(see('1')), ask(hearNote), orReview(find)],
    reviews: [chordIdea('1'), 'scale', 'home'],
  },
  {
    id: 'four-chord', title: 'The 4 chord', kind: 'lesson', teaches: [chordIdea('4')],
    teach: { title: 'The 4 chord', text: 'Count up to 4 from home, C to F. Stack every other note from there. It leans away from home.', parts: [part('1'), part('4')] },
    // The new chord is heard beside the 5, with the 1 there to compare. The two chords from before are heard with no help.
    slots: [ask(see('4')), ask(build('4')), ask(compare('4', '5')), ask(hear('1', '5')), orReview(build('1', '5')), ask(compare('4', '5')), ask(HOME_AND_BACK), ask(hear('1', '5')), orReview(see('1', '5')), orReview(hearNote)],
    reviews: [chordIdea('1'), chordIdea('5'), 'scale', 'home'],
  },
  {
    id: 'low-note', title: 'The low note', kind: 'lesson', teaches: ['low-note'],
    teach: { title: 'The low note', text: 'A chord stands on its lowest note. The 1 chord stands on 1, the 4 on 4, and the 5 on 5. Listen low and you have its number.', parts: [part('1'), part('4'), part('5')] },
    slots: [ask(lowNote(...THREE)), ask(lowNote(...THREE)), ask(CHANGES), ask(hear(...THREE)), orReview(build(...THREE)), ask(lowNote(...THREE)), ask(CHANGES), ask(hear(...THREE)), orReview(see(...THREE)), orReview(build(...THREE))],
    reviews: [...THREE.map(chordIdea), 'scale', 'home'],
  },
  {
    // Half by ear, half review. Nothing new.
    id: 's1-practice', title: 'Practice by ear', kind: 'lesson', review: true, teaches: [],
    slots: [ask(hear(...THREE)), orReview(build(...THREE)), ask(lowNote(...THREE)), orReview(see(...THREE)), ask(hear(...THREE)), orReview(CHANGES), ask(lowNote(...THREE)), orReview(build(...THREE)), ask(hear(...THREE)), orReview(find)],
    reviews: [...THREE.map(chordIdea), 'scale', 'home'],
  },
  {
    id: 'hear-a-change', title: 'Hear a change', kind: 'lesson', teaches: ['heard-change'],
    teach: { title: 'Hear a change', text: 'Chords in a row are a change. You have built 1, 4, 5 and back to 1. Now hear one, and say which chord is missing.', parts: [part('1'), part('4'), part('5')] },
    slots: [ask(MISSING), ask(MISSING), ask(lowNote(...THREE)), orReview(build(...THREE)), ask(MISSING), ask(hear(...THREE)), orReview(CHANGES), ask(MISSING), ask(lowNote(...THREE)), orReview(see(...THREE))],
    reviews: [...THREE.map(chordIdea), 'scale', 'home'],
  },
  {
    id: 'charts-and-tunes', title: 'Charts and tunes', kind: 'lesson', teaches: ['chart', 'under-a-tune'],
    teach: { title: 'Charts and tunes', text: 'A chart writes chords by name, a bar each. In C, the 1 is C, the 4 is F, and the 5 is G. A tune has chords under its words.', parts: [named('C', '1'), named('F', '4'), named('G', '5')] },
    slots: [ask(CHARTS), ask(UNDER), ask(CHARTS), ask(UNDER), ask(MISSING), orReview(build(...THREE)), ask(CHARTS), ask(UNDER), ask(MISSING), orReview(hear(...THREE))],
    reviews: [...THREE.map(chordIdea), 'scale', 'home'],
  },
  {
    // Half by ear: each of the three chords, a change with a chord left out, and a low note. The rest: two chords to build, a change to build, a chart, and a chord to name by sight.
    id: 's1-checkpoint', title: 'Checkpoint', kind: 'checkpoint', teaches: [],
    slots: [ask(hear('1')), ask(build(...THREE)), ask(hear('4')), ask(CHARTS), ask(MISSING), ask(build(...THREE)), ask(hear('5')), ask(CHANGES), ask(lowNote(...THREE)), ask(see(...THREE))],
    reviews: [],
  },
];

export const SECTION_1: SectionSpec = {
  id: 'three-chords',
  title: 'Three chords in C',
  key: KEY,
  teaches: 'The scale numbers, three chords',
  tune: { id: TUNE, ...TUNES[TUNE] },
  // Eight of the tune's nine notes. The one left out is sung on the same word as the note before it.
  ridge: [0, 1, 2, 4, 5, 6, 7, 8],
  card: {
    words: 'A-ma-zing grace, how sweet the sound',
    beat: 0.6,
    // 1, 1, 4, 1: the plain chords, with the 4 turned so it sits close to the 1.
    chords: [{ beat: 1, notes: [48, 52, 55, 60] }, { beat: 4, notes: [48, 52, 55, 60] }, { beat: 7, notes: [48, 53, 57, 60] }, { beat: 10, notes: [48, 52, 55, 60] }],
    names: ['Joy to the World', 'Amazing Grace', 'Twinkle, Twinkle'],
    mastered: AMAZING_GRACE,
  },
  ideas: IDEAS,
  chords: (['1', '5', '4'] as const).map((chord) => ({ chord, idea: chordIdea(chord) })),
  before: ['home'],
  after: ['tune'],
  lessons: LESSONS,
  testOnly: askableStops(TUNES[TUNE]).map((stop) => ({ kind: 'tuneChord', key: KEY, tune: TUNE, stop })),
  ideasOf,
  // Section `c` taught the same three chords first, each in a lesson of its own, and its checkpoint asked more than this one does.
  replaces: [{
    section: 'c',
    lessons: { 'scale-numbers': null, 'chord-1': 'one-chord', 'chord-5': 'five-chord', 'chord-4': 'four-chord', 'minor-2-6': null, 'minor-3-all-six': null, 'hear-1-4-5': null, 'move-to-g': null, checkpoint: null },
    whole: true,
  }],
};
