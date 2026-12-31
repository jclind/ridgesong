/**
 * A sample section for the engine's tests: the key of G with five chords, and a lesson for
 * each kind of question. It stood in for section 2 in previews until the real one was
 * written. It is test data and no build holds it.
 *
 * Every ID here says `stand-in`, so nothing in it can be taken for a real section's.
 */
import type { ChordNumber, Degree } from '../../src/engine/chords';
import type { CourseSpec, IdeaId, IdeaSpec, LessonSpec, PlannedSection, SectionSpec, SlotSpec, TeachPart } from '../../src/engine/course';
import { isReading } from '../../src/engine/questions';
import type { Question, QuestionSpec } from '../../src/engine/questions';
import type { TuneStop } from '../../src/engine/tunes';

const KEY = 'G';
const BACK = 'C';
const BUNS = 'hot-cross-buns';

// The 3 minor is left out: its three notes, B, D, and F#, don't fit the lesson keyboard in a row.
const MAJORS = ['1', '4', '5'] as const satisfies readonly ChordNumber[];
const MINORS = ['2m', '6m'] as const satisfies readonly ChordNumber[];
const FIVE = [...MAJORS, ...MINORS] as const;
type Taught = (typeof FIVE)[number];

const chordIdea = (chord: string): IdeaId => `chord-${chord}`;

/**
 * The ear waits one lesson. A chord is heard in the lesson that teaches it too, but only
 * beside its answers, each of which can be played to compare.
 */
const IDEAS: readonly IdeaSpec[] = [
  { id: 'home', listeningDelay: 0 },
  { id: 'scale', listeningDelay: 1 },
  { id: 'seven', listeningDelay: 1 },
  ...FIVE.map((chord) => ({ id: chordIdea(chord), listeningDelay: 1 })),
  { id: 'back', listeningDelay: 2 },
  // The first visit's tune, which the learner has had since before the section.
  { id: 'buns', listeningDelay: 1 },
];

function ideasOf(question: Question): readonly IdeaId[] | null {
  // Written music is the reading course's.
  if (isReading(question)) return null;
  const known = (chord: string) => (FIVE as readonly string[]).includes(chord);
  switch (question.kind) {
    case 'findHome':
      return question.key === KEY ? ['home'] : null;
    case 'findNote':
    case 'nameNote':
    case 'hearNote':
      return question.key === KEY ? [question.degree === 7 ? 'seven' : 'scale'] : null;
    case 'spellChord':
    case 'nameChord':
      return question.key === KEY && known(question.chord) ? [chordIdea(question.chord)] : null;
    case 'followChange':
    case 'fillChange':
    case 'pickChange':
    case 'readChart':
      return question.key === KEY && question.steps.every(known) ? [...new Set(question.steps.map(chordIdea))] : null;
    case 'moveChart':
      return question.sourceKey === KEY && question.targetKey === BACK && question.steps.every(known) ? ['back', ...new Set(question.steps.map(chordIdea))] : null;
    case 'transposeChord':
      return question.sourceKey === KEY && question.targetKey === BACK && known(question.sourceChord) ? ['back', chordIdea(question.sourceChord)] : null;
    case 'hearBass':
      return question.key === KEY && known(question.chord) ? [chordIdea(question.chord)] : null;
    // The first visit's tune is asked about in the key it was learned in.
    case 'tuneChord':
      return question.tune === BUNS && question.key === BACK ? ['buns'] : null;
    case 'findHomeChord':
      return question.key === KEY && [...question.steps, ...question.endings].every(known) ? [...new Set([...question.steps, ...question.endings].map(chordIdea))] : null;
  }
}

const all = <Item>(items: readonly Item[], make: (item: Item) => QuestionSpec): readonly QuestionSpec[] => items.map(make);
const SCALE: readonly Degree[] = [1, 2, 3, 4, 5, 6];
const SEVEN: readonly Degree[] = [7];
const HOME: readonly QuestionSpec[] = [{ kind: 'findHome', key: KEY }];
const find = (degrees: readonly Degree[]) => all(degrees, (degree) => ({ kind: 'findNote', key: KEY, degree }));
const nameNote = (degrees: readonly Degree[]) => all(degrees, (degree) => ({ kind: 'nameNote', key: KEY, degree }));
const hearNote = (degrees: readonly Degree[]) => all(degrees, (degree) => ({ kind: 'hearNote', key: KEY, degree }));
const build = (...chords: Taught[]) => all(chords, (chord) => ({ kind: 'spellChord', key: KEY, chord }));
const see = (...chords: Taught[]) => all(chords, (chord) => ({ kind: 'nameChord', key: KEY, chord, presentation: 'see' }));
const hear = (...chords: Taught[]) => all(chords, (chord) => ({ kind: 'nameChord', key: KEY, chord, presentation: 'hear' }));
const compare = (...chords: Taught[]) => all(chords, (chord) => ({ kind: 'nameChord', key: KEY, chord, presentation: 'compare' }));
const lowNote = (...chords: Taught[]) => all(chords, (chord) => ({ kind: 'hearBass', key: KEY, chord }));
const change = (...steps: Taught[][]) => all(steps, (list) => ({ kind: 'followChange', key: KEY, steps: list }));
const moveBack = all([1, 4, 5] as const, (degree) => ({ kind: 'transposeChord', sourceKey: KEY, targetKey: BACK, degree }));
const EVERY: readonly Degree[] = [...SCALE, ...SEVEN];
const MAJOR_CHANGES = change(['1', '4', '5'], ['1', '5', '4'], ['4', '5', '1'], ['5', '4', '1']);
const MIXED_CHANGES = change(['1', '6m', '4'], ['6m', '4', '5'], ['2m', '5', '1'], ['6m', '2m', '5']);
// A change is heard too. One chord of it is left out, or all four are named.
const missing = (...changes: [Taught[], number][]) => all(changes, ([steps, place]) => ({ kind: 'fillChange', key: KEY, steps, missing: place }));
const named = (...steps: Taught[][]) => all(steps, (list) => ({ kind: 'pickChange', key: KEY, steps: list }));
const MISSING = missing([['1', '4', '5', '1'], 1], [['1', '4', '5', '1'], 2], [['1', '5', '4', '1'], 1], [['1', '5', '1'], 1], [['4', '5', '1'], 0]);
const NAMED = named(['1', '4', '5', '1'], ['1', '5', '4', '1'], ['1', '5', '6m', '4'], ['6m', '4', '1', '5']);
// A chart is read, one bar's number asked for. Or it is moved back to C, a chord's name for each bar.
const read = (...charts: [Taught[], number][]) => all(charts, ([steps, bar]) => ({ kind: 'readChart', key: KEY, steps, bar }));
const moved = (...steps: Taught[][]) => all(steps, (list) => ({ kind: 'moveChart', sourceKey: KEY, targetKey: BACK, steps: list }));
const READ = read([['1', '4', '5', '1'], 1], [['1', '4', '5', '1'], 2], [['1', '5', '4', '1'], 1], [['1', '6m', '4', '5'], 1], [['6m', '4', '1', '5'], 0]);
const MOVED = moved(['1', '4', '5', '1'], ['1', '5', '4', '1'], ['1', '6m', '4', '5'], ['6m', '4', '1', '5']);
// The chord under a word of the first visit's tune, on a "cross", a "buns", "One", and "Two".
const UNDER = all([1, 2, 6, 10, 15, 16], (stop) => ({ kind: 'tuneChord', key: BACK, tune: BUNS, stop }));
// A phrase stops short, and the learner picks the ending that sounds like home: the 1, or the 6m.
const homes = (...phrases: [Taught[], '1' | '6m'][]) => all(phrases, ([steps, home]) => ({ kind: 'findHomeChord', key: KEY, steps, home }));
const HOMES = homes([['1', '4', '5'], '1'], [['6m', '5', '4'], '6m'], [['6m', '4', '5'], '1']);

// Notes on the lesson keyboard, middle C (60) up to E (76).
const G: Record<Taught, readonly number[]> = { '1': [67, 71, 74], '2m': [69, 72, 76], '4': [60, 64, 67], '5': [62, 66, 69], '6m': [64, 67, 71] };
const C: Record<(typeof MAJORS)[number], readonly number[]> = { '1': [60, 64, 67], '4': [65, 69, 72], '5': [67, 71, 74] };
const part = (chord: Taught): TeachPart => ({ label: chord, notes: G[chord], together: true });
const partInC = (chord: (typeof MAJORS)[number]): TeachPart => ({ label: chord, notes: C[chord], together: true });

const ask = (pool: readonly QuestionSpec[]): SlotSpec => ({ pool });
const orReview = (pool: readonly QuestionSpec[]): SlotSpec => ({ pool, yields: true });

const LESSONS: readonly LessonSpec[] = [
  {
    id: 'stand-in-home', title: 'G is home', kind: 'lesson', teaches: ['home', 'scale'],
    teach: { title: 'G is home', text: 'Make G the 1. Count the white keys up from there, to E, which is 6.', parts: [{ label: '1 to 6', notes: [67, 69, 71, 72, 74, 76] }] },
    slots: [ask(HOME), ask(find(SCALE)), ask(nameNote(SCALE)), ask(find(SCALE)), ask(nameNote(SCALE)), orReview(find(SCALE)), ask(nameNote(SCALE)), orReview(find(SCALE)), ask(nameNote(SCALE)), orReview(find(SCALE))],
    reviews: [],
  },
  {
    id: 'stand-in-seven', title: 'F# is 7', kind: 'lesson', teaches: ['seven'],
    teach: { title: 'F# is 7', text: 'One step below home is 7. In G that is F#, a black key.', parts: [{ label: '5 to 1', notes: [62, 64, 66, 67] }] },
    slots: [ask(find(SEVEN)), ask(nameNote(SEVEN)), ask(hearNote(SCALE)), ask(find(SCALE)), ask(hearNote(SCALE)), orReview(nameNote(SCALE)), ask(hearNote(SCALE)), orReview(find(SCALE)), ask(hearNote(SCALE)), orReview(nameNote(SCALE))],
    reviews: ['scale', 'home'],
  },
  {
    id: 'stand-in-one-five', title: '1 and 5 in G', kind: 'lesson', teaches: [chordIdea('1'), chordIdea('5')],
    teach: { title: '1 and 5 in G', text: 'Stack every other note from G for 1, and from D for 5. The 5 has the F#.', parts: [part('1'), part('5')] },
    slots: [ask(see('1')), ask(build('1')), ask(see('5')), ask(build('5')), ask(hearNote(EVERY)), orReview(find(EVERY)), ask(hearNote(EVERY)), orReview(nameNote(EVERY)), ask(hearNote(EVERY)), orReview(find(EVERY))],
    reviews: ['seven', 'scale', 'home'],
  },
  {
    id: 'stand-in-four', title: '4 in G', kind: 'lesson', teaches: [chordIdea('4')],
    teach: { title: '4 in G', text: 'Count up to 4 from home, G to C. Stack every other note from there.', parts: [part('1'), part('4')] },
    // The new chord is heard first beside its answers, and the low note of the two chords from the lesson before.
    slots: [ask(see('4')), ask(compare(...MAJORS)), ask(lowNote('1', '5')), ask(build('4')), orReview(see('1', '5')), ask(MAJOR_CHANGES), ask(compare(...MAJORS)), orReview(find(EVERY)), ask(lowNote('1', '5')), ask(MAJOR_CHANGES)],
    reviews: [chordIdea('1'), chordIdea('5'), 'seven', 'scale', 'home'],
  },
  {
    id: 'stand-in-minors', title: 'Minor 2 and 6 in G', kind: 'lesson', teaches: [chordIdea('2m'), chordIdea('6m')],
    teach: { title: 'Minor 2 and 6 in G', text: 'Stack every other note from A for 2, and from E for 6. Both are minor again.', parts: [part('1'), part('2m'), part('6m')] },
    slots: [ask(see('2m')), ask(build('2m')), ask(see('6m')), ask(build('6m')), ask(hear('1', '5')), orReview(build(...MAJORS)), orReview(see(...MAJORS)), ask(hear('1', '5')), orReview(MAJOR_CHANGES), ask(hearNote(EVERY))],
    reviews: [...MAJORS.map(chordIdea), 'seven', 'scale', 'home'],
  },
  {
    id: 'stand-in-hear', title: 'Hear 1, 4 and 5 in G', kind: 'lesson', review: true, teaches: [],
    // It opens on a change with one chord left out, and then one with all four to name.
    slots: [ask(MISSING), ask(NAMED), ask(hear(...MAJORS)), orReview(see(...FIVE)), ask(MISSING), orReview(MIXED_CHANGES), ask(NAMED), orReview(build(...FIVE)), ask(hearNote(EVERY)), orReview(MAJOR_CHANGES)],
    reviews: [...FIVE.map(chordIdea), 'seven', 'scale', 'home'],
  },
  {
    id: 'stand-in-back', title: 'Move it back to C', kind: 'lesson', teaches: ['back'],
    teach: { title: 'Move it back to C', text: 'Make C home again and the numbers move with it. 1 is C, 4 is F, and 5 is G.', parts: [partInC('1'), partInC('4'), partInC('5')] },
    slots: [ask(moveBack), ask(READ), ask(MOVED), ask(UNDER), ask(HOMES), orReview(build(...FIVE)), orReview(hear(...MAJORS)), ask(MOVED), ask(MIXED_CHANGES), ask(hearNote(EVERY))],
    reviews: [...FIVE.map(chordIdea), 'seven', 'scale', 'home'],
  },
  {
    id: 'stand-in-checkpoint', title: 'Checkpoint', kind: 'checkpoint', teaches: [],
    // Half by ear: two chords, a change with a chord left out, a low note, and a note.
    slots: [ask(hear(...FIVE)), ask(build(...FIVE)), ask(MISSING), ask(see(...FIVE)), ask(lowNote(...FIVE)), ask(build(...FIVE)), ask(moveBack), ask(hear(...FIVE)), ask(MIXED_CHANGES), ask(hearNote(EVERY))],
    reviews: [],
  },
];

const stop = (position: number, beats: number, syllable: string): TuneStop => ({ position, beats, syllable });

export const STAND_IN: SectionSpec = {
  id: 'g-stand-in',
  title: 'The key of G',
  key: KEY,
  teaches: 'F#, numbers in a new key',
  /**
   * The first phrase of "Come, Thou Fount of Every Blessing" (melody "Nettleton", 1813;
   * words Robert Robinson, 1758). Two pickup notes, then two bars of three: home chord, then the 5.
   */
  tune: {
    id: 'come-thou-fount',
    title: 'Come, Thou Fount',
    stops: [stop(2, 0.5, 'Come'), stop(1, 0.5, 'thou'), stop(0, 1, 'fount'), stop(0, 1, 'of'), stop(2, 0.5, 'ev'), stop(4, 0.5, 'ry'), stop(1, 1, 'bless'), stop(1, 1, 'ing')],
    chords: [{ beat: 1, chord: '1' }, { beat: 4, chord: '5' }],
  },
  card: {
    words: 'Come, thou fount of ev-ery bless-ing',
    beat: 0.6,
    chords: [{ beat: 1, notes: [43, 50, 55, 59] }, { beat: 4, notes: [50, 54, 57, 62] }],
    names: ['Come, Thou Fount', 'Morning Has Broken', 'Simple Gifts'],
  },
  ideas: IDEAS,
  chords: (['1', '2m', '4', '5', '6m'] as const).map((chord) => ({ chord, idea: chordIdea(chord) })),
  before: ['buns'],
  after: [],
  lessons: LESSONS,
  testOnly: [],
  ideasOf,
};

/** The sections nobody had written when the course ended at section 1: sections 2 to 12, each with a line of a public domain tune as its ridge. */
const PLANNED_AFTER_ONE: readonly PlannedSection[] = [
  // "Come, Thou Fount of Every Blessing", the tune Nettleton.
  { id: '2', key: 'G', teaches: 'F#, numbers in a new key', shape: [71, 69, 67, 67, 71, 74, 69, 69] },
  // Dvorak, Symphony No. 9, the Largo.
  { id: '3', key: 'D', teaches: 'C#, reading chord charts', shape: [66, 69, 69, 66, 64, 62, 64, 66, 69, 66, 64] },
  // "Silent Night".
  { id: '4', key: 'F', teaches: 'Bb, inversions', shape: [72, 74, 72, 69, 72, 74, 72, 69] },
  // "All Through the Night".
  { id: '5', key: 'Bb', teaches: 'The 5 seven chord', shape: [70, 69, 67, 70, 72, 70, 69, 65, 67, 69, 69, 70] },
  // "Auld Lang Syne".
  { id: '6', key: 'A', teaches: 'Minor sevenths', shape: [64, 69, 69, 69, 73, 71, 69, 71] },
  // "Swing Low, Sweet Chariot".
  { id: '7', key: 'Eb', teaches: '2, 5, 1 with sevenths', shape: [79, 75, 79, 75, 75, 72, 70] },
  // "Be Thou My Vision", the tune Slane.
  { id: '8', key: 'E', teaches: 'Chords that lead to 5', shape: [76, 76, 78, 76, 73, 71, 71, 73, 76, 76, 78, 80] },
  // "O God, Our Help in Ages Past", the tune St. Anne.
  { id: '9', key: 'Ab', teaches: 'The diminished seventh', shape: [63, 60, 65, 63, 68, 68, 67, 68] },
  // Beethoven, "Für Elise".
  { id: '10', key: 'A minor', teaches: 'Minor home, the raised 7', shape: [76, 75, 76, 75, 76, 71, 74, 72, 69] },
  // "Go Down, Moses".
  { id: '11', key: 'E minor', teaches: 'Minor in a new key', shape: [71, 79, 79, 78, 78, 79, 79, 76] },
  // "God Rest You Merry, Gentlemen".
  { id: '12', key: 'D minor', teaches: 'Mixed practice, every key', shape: [62, 62, 69, 69, 67, 65, 64, 62] },
];

/** The course cut back to its first section, as it was before section 2 was written, for what a learner meets where the course ends. */
export const oneSection = (course: CourseSpec): CourseSpec => ({ ...course, sections: course.sections.slice(0, 1), tunes: [], planned: PLANNED_AFTER_ONE });

/** A course of two sections: the course's first, and the sample after it. The sections nobody has written follow. */
export const withStandIn = (course: CourseSpec): CourseSpec => ({ ...course, sections: [...course.sections.slice(0, 1), STAND_IN], tunes: [], planned: PLANNED_AFTER_ONE.slice(1) });
