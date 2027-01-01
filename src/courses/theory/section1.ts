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
import type { IdeaId, IdeaSpec, LessonSpec, LessonWords, SectionSpec, SlotSpec, TeachPart } from '../../engine/course';
import { nth } from '../../engine/nth';
import { VOICINGS } from '../../engine/progressions';
import { BASS_VOICINGS, NOTE_OCTAVES, createQuestion } from '../../engine/questions';
import type { Question, QuestionSpec } from '../../engine/questions';
import { TUNES, askableStops } from '../../engine/tunes';
import { AMAZING_GRACE } from './amazing-grace';

const KEY = 'C';
const TUNE = 'amazing-grace';
/** The first visit's tune, which the learner has had since before lesson 1. */
const BUNS = 'hot-cross-buns';

/**
 * Lessons to wait after an idea is taught before the ear is tested on it alone. A chord is
 * heard in its own lesson too, but beside its answers, each of which can be played. The 5
 * waits for none: its lesson teaches in its questions, and the ear is asked alone late in it,
 * once the chord has been built, heard to land on the 1, and compared with it twice.
 */
const DELAY = 1;

const THREE = ['1', '4', '5'] as const satisfies readonly ChordNumber[];
type Taught = (typeof THREE)[number];

const chordIdea = (chord: string): IdeaId => `chord-${chord}`;

const IDEAS: readonly IdeaSpec[] = [
  { id: 'home', listeningDelay: 0 },
  { id: 'scale', listeningDelay: DELAY },
  ...THREE.map((chord) => ({ id: chordIdea(chord), listeningDelay: chord === '5' ? 0 : DELAY })),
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
    case 'feelChord':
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
// The 1 is asked for as home, so a lesson never says "Tap the 1" twice.
const find = all(DEGREES.filter((degree) => degree !== 1), (degree: Degree) => ({ kind: 'findNote', key: KEY, degree }));
const nameNote = all(DEGREES, (degree: Degree) => ({ kind: 'nameNote', key: KEY, degree }));
/** The notes this section's chords stand on, which are the only ones it asks for by ear. */
const LOW: readonly Degree[] = [1, 4, 5];
/** A note heard alone, in the octave from middle C or the one under it, so a lesson can ask a note twice without the last of three being known before it sounds. */
const hearNote = [undefined, ...NOTE_OCTAVES].flatMap((octave) => all(LOW, (degree): QuestionSpec => ({ kind: 'hearNote', key: KEY, degree, ...(octave ? { octave } : {}) })));
/** A note heard beside its answers, each of which can be played to compare. It is how a note is first heard. */
const compareNote = all(LOW, (degree) => ({ kind: 'hearNote', key: KEY, degree, presentation: 'compare' }));
const build = (...chords: Taught[]) => all(chords, (chord) => ({ kind: 'spellChord', key: KEY, chord }));
/** A chord heard after the 1 before the learner has met it, and the same chord to build with its first note down. The two steps a new chord comes in by. */
const feel = (chord: Taught) => all([chord], (one) => ({ kind: 'feelChord', key: KEY, chord: one }));
const begun = (chord: Taught) => all([chord], (one) => ({ kind: 'spellChord', key: KEY, chord: one, presentation: 'begun' }));
const see = (...chords: Taught[]) => all(chords, (chord) => ({ kind: 'nameChord', key: KEY, chord, presentation: 'see' }));
/**
 * A chord heard, in each of the three spacings a heard chord has, all with its own number as the low note. So a chord isn't known by one sound,
 * the low-note lesson's rule holds for every chord heard, and a lesson can ask a chord twice without the last of three being known before it sounds.
 */
const hear = (...chords: Taught[]): readonly QuestionSpec[] => VOICINGS.flatMap((voicing) => all(chords, (chord) => ({ kind: 'nameChord', key: KEY, chord, presentation: 'hear', voicing })));
/** A chord heard beside its answers, each of which can be played to compare. It is how a chord is first heard. */
const compare = (...chords: Taught[]) => all(chords, (chord) => ({ kind: 'nameChord', key: KEY, chord, presentation: 'compare' }));
/** A chord's low note, the chord in each of the three spacings a heard chord has. So a lesson can ask a low note twice, as it can a chord. */
const lowNote = (...chords: Taught[]): readonly QuestionSpec[] => [undefined, ...BASS_VOICINGS].flatMap((voicing) => all(chords, (chord): QuestionSpec => ({ kind: 'hearBass', key: KEY, chord, ...(voicing ? { voicing } : {}) })));
const change = (...steps: Taught[][]) => all(steps, (list) => ({ kind: 'followChange', key: KEY, steps: list }));
const missing = (...changes: [Taught[], number][]) => all(changes, ([steps, place]) => ({ kind: 'fillChange', key: KEY, steps, missing: place }));
const read = (...charts: [Taught[], number][]) => all(charts, ([steps, bar]) => ({ kind: 'readChart', key: KEY, steps, bar }));

/** The change the 4 chord's lesson builds, out from home and back. */
const HOME_AND_BACK = change(['1', '4', '5', '1']);
/** The 5 and then the 1, which the 5 chord's lesson builds to hear the pull land. */
const LANDS = change(['5', '1']);
/** Changes to build on the three chords, used from the lesson after all three are known. */
const CHANGES = change(['1', '4', '5', '1'], ['1', '5', '4', '1'], ['1', '4', '5'], ['4', '5', '1'], ['5', '4', '1']);
/**
 * A change heard with one chord left out. Each row is one thing the screen can show, such as
 * "1 ? 5 1", with each of the three chords as what was left out. So the chords on the screen
 * never say which one is missing, and each answer is right as often as the others.
 */
const MISSING = missing(
  [['1', '4', '5', '1'], 1], [['1', '1', '5', '1'], 1], [['1', '5', '5', '1'], 1],
  [['1', '4', '5', '1'], 2], [['1', '4', '4', '1'], 2], [['1', '4', '1', '1'], 2],
  [['1', '5', '4', '1'], 1], [['1', '4', '4', '1'], 1], [['1', '1', '4', '1'], 1],
  [['1', '5', '4', '1'], 2], [['1', '5', '5', '1'], 2], [['1', '5', '1', '1'], 2],
  // Two that show only the 1, so the 4 and the 5 have no number on the screen to be matched to by sound.
  [['1', '4', '1', '1'], 1], [['1', '5', '1', '1'], 1], [['1', '1', '1', '1'], 1],
  [['1', '1', '4', '1'], 2], [['1', '1', '5', '1'], 2], [['1', '1', '1', '1'], 2],
);
/** A chart of four bars, one bar's number asked for. Each bar asks for each of the three numbers once, so which bar is asked doesn't say what it holds. */
const CHARTS = read(
  [['1', '4', '5', '1'], 0], [['4', '1', '5', '1'], 0], [['5', '1', '4', '1'], 0],
  [['4', '1', '5', '1'], 1], [['1', '4', '5', '1'], 1], [['1', '5', '4', '1'], 1],
  // The chord a chart holds twice is not always the 1.
  [['5', '5', '1', '4'], 2], [['1', '5', '4', '1'], 2], [['1', '4', '5', '1'], 2],
  [['1', '4', '5', '1'], 3], [['1', '5', '5', '4'], 3], [['1', '4', '4', '5'], 3],
);
/** The chord under a word of the first visit's tune: "cross", "buns", "One", and "Two", each asked about once. */
const UNDER = all([1, 2, 6, 10], (stop) => ({ kind: 'tuneChord', key: KEY, tune: BUNS, stop }));

// ---- Teaching screens. Notes are on the lesson keyboard, middle C (60) up to E (76).

const C: Record<Taught, readonly number[]> = { '1': [60, 64, 67], '4': [65, 69, 72], '5': [67, 71, 74] };
const part = (chord: Taught): TeachPart => ({ label: chord, notes: C[chord], together: true });
/** A chord by its name, as a chart writes it. */
const named = (name: string, chord: Taught): TeachPart => ({ label: name, notes: C[chord], together: true });

/** A lesson's words for the one question a pool holds. */
const saying = (pool: readonly QuestionSpec[], words: LessonWords): [string, LessonWords] => [createQuestion(nth(pool, 0)).id, words];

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
    // No teaching screen. The chord is heard before it has a name, then built with its first note down, built alone, and heard to land on the 1.
    words: new Map([
      saying(begun('5'), { text: 'Build that chord', hint: 'Skip a key each time, as you did for the 1.' }),
      saying(LANDS, { text: 'Play the 5, then the 1', right: 'Hear it land? The 5 pulls to the 1.', lands: true }),
    ]),
    // Then the ear: each of the two chords beside its answers, the first note beside its answers, and both alone. The 1 is built and seen again, when nothing else is due.
    slots: [
      ask(feel('5')), ask(begun('5')), ask(build('5')), ask(LANDS), ask(compare('1', '5')), ask(see('5')), ask(compare('1', '5')), ask(compareNote),
      ask(hear('1', '5')), orReview(build('1')), ask(hearNote), orReview(see('1')), ask(hearNote), orReview(find), ask(hear('1', '5')),
    ],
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
    teach: { title: 'The low note', text: 'Here each chord is played with its own number lowest. The 1 stands on 1, the 4 on 4, the 5 on 5. Listen low to find it.', parts: [part('1'), part('4'), part('5')] },
    // Two low notes of the three, so the second isn't known from the first, and a note alone between them.
    slots: [ask(lowNote(...THREE)), ask(lowNote(...THREE)), ask(CHANGES), ask(hear(...THREE)), orReview(build(...THREE)), ask(hearNote), ask(CHANGES), ask(hear(...THREE)), orReview(see(...THREE)), orReview(build(...THREE))],
    reviews: [...THREE.map(chordIdea), 'scale', 'home'],
  },
  {
    // Eight places by ear and two for what is due. Nothing new.
    id: 's1-practice', title: 'Practice by ear', kind: 'lesson', review: true, teaches: [],
    slots: [ask(hear(...THREE)), ask(lowNote(...THREE)), ask(hearNote), orReview(build(...THREE)), ask(hear(...THREE)), ask(lowNote(...THREE)), ask(hearNote), ask(hear(...THREE)), orReview(see(...THREE)), ask(hear(...THREE))],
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
    // Half by ear: two of the three chords, two changes with a chord left out, and a low note. No place says which chord it holds.
    // The rest: two chords to build, a change to build, a chart, and a chord to name by sight.
    id: 's1-checkpoint', title: 'Checkpoint', kind: 'checkpoint', teaches: [],
    slots: [ask(hear(...THREE)), ask(build(...THREE)), ask(MISSING), ask(CHARTS), ask(hear(...THREE)), ask(build(...THREE)), ask(lowNote(...THREE)), ask(CHANGES), ask(MISSING), ask(see(...THREE))],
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
    // 1, 1, 4, 1: the plain chords, each on its own number as its low note, as lesson 4 teaches.
    chords: [{ beat: 1, notes: [48, 52, 55, 60] }, { beat: 4, notes: [48, 52, 55, 60] }, { beat: 7, notes: [41, 48, 53, 57] }, { beat: 10, notes: [48, 52, 55, 60] }],
    names: ['Joy to the World', 'Amazing Grace', 'Twinkle, Twinkle'],
    mastered: AMAZING_GRACE,
  },
  ideas: IDEAS,
  chords: (['1', '5', '4'] as const).map((chord) => ({ chord, idea: chordIdea(chord) })),
  noteTiles: LOW.map((degree) => `${degree}`),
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
