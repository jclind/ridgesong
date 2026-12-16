/**
 * Section 2 of the theory course: the key of G, in eight lessons. The three chords of
 * section 1 are heard in G before anything is spelled there. Then come a chart moved from
 * one key to another, and four chords named by ear. The fifth lesson is practice and the
 * eighth a checkpoint.
 *
 * To reorder the course, move entries in `LESSONS`. `tests/courses/section2.test.ts` then
 * says whether the new order still teaches every idea before a lesson asks about it.
 */
import type { ChordNumber, Degree } from '../../engine/chords';
import { DEGREES } from '../../engine/chords';
import type { IdeaId, IdeaSpec, LessonSpec, SectionSpec, SlotSpec, TeachPart } from '../../engine/course';
import type { Key } from '../../engine/keys';
import type { Question, QuestionSpec } from '../../engine/questions';
import { TUNES, askableStops } from '../../engine/tunes';

const KEY = 'G';
/** The key section 1 was in, which this section keeps coming back to. */
const BACK = 'C';
const TUNE = 'ode-to-joy';
/** Section 1's tune, which the learner has earned. */
const GRACE = 'amazing-grace';

const THREE = ['1', '4', '5'] as const satisfies readonly ChordNumber[];
type Taught = (typeof THREE)[number];

const chordIdea = (chord: string): IdeaId => `chord-${chord}`;

/**
 * A chord's idea here is the chord in G by ear, which the first lesson teaches. The ear
 * already knows these three from C, so nothing waits a lesson. Its notes come a lesson later.
 */
const IDEAS: readonly IdeaSpec[] = [
  // What section 1 taught in C.
  { id: 'c', listeningDelay: 0 },
  ...THREE.map((chord) => ({ id: chordIdea(chord), listeningDelay: 0 })),
  { id: 'scale', listeningDelay: 1 },
  { id: 'spelled', listeningDelay: 0 },
  { id: 'chart', listeningDelay: 0 },
  { id: 'move', listeningDelay: 0 },
  { id: 'four-chords', listeningDelay: 0 },
  { id: 'earned-tune', listeningDelay: 0 },
  { id: 'tune', listeningDelay: 0 },
];

/** The ideas a question is about. A question outside section 2 gets `null`. */
function ideasOf(question: Question): readonly IdeaId[] | null {
  const known = (chord: string) => (THREE as readonly string[]).includes(chord);
  const chords = (steps: readonly string[]) => [...new Set(steps.map(chordIdea))];
  const both = (key: Key) => key === KEY || key === BACK;
  switch (question.kind) {
    case 'findHome':
      return question.key === KEY ? ['scale'] : null;
    case 'findNote':
    case 'nameNote':
    case 'hearNote':
      return question.key === KEY ? ['scale'] : null;
    case 'spellChord':
      return question.key === KEY && known(question.chord) ? ['spelled', chordIdea(question.chord)] : null;
    case 'nameChord':
      if (!known(question.chord)) return null;
      // A chord heard in C is section 1's, and the checkpoint asks one.
      if (question.key === BACK) return question.presentation === 'hear' ? ['c'] : null;
      if (question.key !== KEY) return null;
      return question.presentation === 'see' ? ['spelled', chordIdea(question.chord)] : [chordIdea(question.chord)];
    case 'followChange':
      return question.key === KEY && question.steps.every(known) ? ['spelled', ...chords(question.steps)] : null;
    case 'hearBass':
      return question.key === KEY && known(question.chord) ? [chordIdea(question.chord)] : null;
    case 'fillChange':
      return question.key === KEY && question.steps.every(known) ? chords(question.steps) : null;
    // Four chords are named in C first, where the ear is at home, and then in G.
    case 'pickChange':
      return both(question.key) && question.steps.every(known) ? ['four-chords', ...chords(question.steps)] : null;
    case 'readChart':
      return question.key === KEY && question.steps.every(known) ? ['chart', ...chords(question.steps)] : null;
    case 'moveChart':
      return both(question.sourceKey) && both(question.targetKey) && question.steps.every(known) ? ['move', ...chords(question.steps)] : null;
    case 'transposeChord':
      return question.sourceKey === BACK && question.targetKey === KEY && known(question.sourceChord) ? ['move', chordIdea(question.sourceChord)] : null;
    case 'tuneChord':
      if (!both(question.key) || !known(question.answer)) return null;
      // The section's own tune is asked about once the section is finished. Section 1's is asked about in a lesson.
      return question.tune === TUNE ? (question.key === KEY ? ['tune', chordIdea(question.answer)] : null) : question.tune === GRACE ? ['earned-tune', chordIdea(question.answer)] : null;
    // Section 3 teaches which chord is home.
    case 'findHomeChord':
      return null;
  }
}

// ---- Pools. Each is a list of question specs a slot can draw from.

const all = <Item>(items: readonly Item[], make: (item: Item) => QuestionSpec): readonly QuestionSpec[] => items.map(make);
const find = all(DEGREES, (degree: Degree) => ({ kind: 'findNote', key: KEY, degree }));
const nameNote = all(DEGREES, (degree: Degree) => ({ kind: 'nameNote', key: KEY, degree }));
const build = all(THREE, (chord) => ({ kind: 'spellChord', key: KEY, chord }));
const see = all(THREE, (chord) => ({ kind: 'nameChord', key: KEY, chord, presentation: 'see' }));
const hear = all(THREE, (chord) => ({ kind: 'nameChord', key: KEY, chord, presentation: 'hear' }));
const hearInC = all(THREE, (chord) => ({ kind: 'nameChord', key: BACK, chord, presentation: 'hear' }));
/** A chord heard beside its answers, each of which can be played to compare. It is how G is first heard. */
const compare = all(THREE, (chord) => ({ kind: 'nameChord', key: KEY, chord, presentation: 'compare' }));
const lowNote = all(THREE, (chord) => ({ kind: 'hearBass', key: KEY, chord }));
const change = (...steps: Taught[][]) => all(steps, (list) => ({ kind: 'followChange', key: KEY, steps: list }));
const missing = (...changes: [Taught[], number][]) => all(changes, ([steps, place]) => ({ kind: 'fillChange', key: KEY, steps, missing: place }));
const read = (...charts: [Taught[], number][]) => all(charts, ([steps, bar]) => ({ kind: 'readChart', key: KEY, steps, bar }));
const named = (key: Key, ...steps: Taught[][]) => all(steps, (list) => ({ kind: 'pickChange', key, steps: list }));
const moved = (...steps: Taught[][]) => all(steps, (list) => ({ kind: 'moveChart', sourceKey: BACK, targetKey: KEY, steps: list }));

/** Changes to build in G. */
const CHANGES = change(['1', '4', '5', '1'], ['1', '5', '4', '1'], ['1', '4', '5'], ['4', '5', '1'], ['5', '4', '1']);
/** A change heard in G with one chord left out. */
const MISSING = missing([['1', '4', '5', '1'], 1], [['1', '4', '5', '1'], 2], [['1', '5', '4', '1'], 1], [['1', '5', '4', '1'], 2], [['1', '4', '1', '5'], 1], [['1', '4', '1', '5'], 3]);
/** A chart of four bars in G, one bar's number asked for. */
const CHARTS = read([['1', '4', '5', '1'], 1], [['1', '4', '5', '1'], 2], [['1', '5', '4', '1'], 1], [['1', '5', '4', '1'], 2], [['1', '4', '1', '5'], 3], [['4', '1', '5', '1'], 0]);
/** A chart in C written again in G. */
const MOVED = moved(['1', '4', '5', '1'], ['1', '5', '4', '1'], ['1', '4', '1', '5'], ['4', '1', '5', '1'], ['1', '1', '4', '5']);
/** A chord built in C and then in G. */
const MOVE_A_CHORD = all([1, 4, 5] as const, (degree) => ({ kind: 'transposeChord', sourceKey: BACK, targetKey: KEY, degree }));
/** Four chords to name by ear. */
const FOURS: Taught[][] = [['1', '4', '5', '1'], ['1', '5', '4', '1'], ['1', '4', '1', '5'], ['1', '5', '1', '4'], ['4', '1', '5', '1'], ['1', '1', '4', '5']];
const NAMED_IN_C = named(BACK, ...FOURS);
const NAMED = named(KEY, ...FOURS);
/** The chord under a word of section 1's tune, in the key it was earned in and in G. */
const UNDER_GRACE = ([BACK, KEY] as const).flatMap((key) => all(askableStops(TUNES[GRACE]), (stop) => ({ kind: 'tuneChord', key, tune: GRACE, stop })));

// ---- Teaching screens. Notes are on the lesson keyboard, middle C (60) up to E (76).

const G: Record<Taught, readonly number[]> = { '1': [67, 71, 74], '4': [60, 64, 67], '5': [62, 66, 69] };
const C: Record<Taught, readonly number[]> = { '1': [60, 64, 67], '4': [65, 69, 72], '5': [67, 71, 74] };
const part = (chord: Taught): TeachPart => ({ label: chord, notes: G[chord], together: true });
const partInC = (chord: Taught): TeachPart => ({ label: chord, notes: C[chord], together: true });
/** A chord by its name, as a chart writes it. */
const called = (name: string, chord: Taught): TeachPart => ({ label: name, notes: G[chord], together: true });

const ask = (pool: readonly QuestionSpec[]): SlotSpec => ({ pool });
/** A place that a due review takes when one is waiting. */
const orReview = (pool: readonly QuestionSpec[]): SlotSpec => ({ pool, yields: true });

// ---- The lessons, in order.

const LESSONS: readonly LessonSpec[] = [
  {
    id: 'hear-g', title: 'G by ear', kind: 'lesson', teaches: THREE.map(chordIdea),
    teach: { title: 'G by ear', text: 'Make G home and the same three chords are there. The 1 still rests, the 4 leans away, and the 5 pulls back.', parts: [part('1'), part('4'), part('5')] },
    // Nothing is spelled yet. Each chord is heard beside its answers, then alone, and then in a change.
    slots: [ask(compare), ask(compare), ask(compare), ask(hear), ask(MISSING), ask(hear), ask(MISSING), ask(hear), orReview(MISSING), orReview(lowNote)],
    reviews: [],
  },
  {
    id: 'spell-g', title: 'Spell it in G', kind: 'lesson', teaches: ['scale', 'spelled'],
    teach: {
      title: 'Spell it in G', text: 'Count up from G. Every key is white until 7, which is F#, a black key. The 5 chord has it.',
      parts: [{ label: '1 to 6', notes: [67, 69, 71, 72, 74, 76] }, { label: '7 to 1', notes: [66, 67] }, part('5')],
    },
    slots: [ask(find), ask(nameNote), ask(build), ask(see), ask(build), ask(see), ask(build), ask(find), orReview(see), orReview(hear)],
    reviews: THREE.map(chordIdea),
  },
  {
    id: 'move-a-chart', title: 'Move a chart', kind: 'lesson', teaches: ['chart', 'move'],
    teach: { title: 'Move a chart', text: 'In C, the 1, 4, and 5 are C, F, and G. In G they are G, C, and D. Keep the numbers and change the names.', parts: [called('G', '1'), called('C', '4'), called('D', '5')] },
    // One chord is moved first, then a chart is read in G, and then a whole chart is moved.
    slots: [ask(MOVE_A_CHORD), ask(CHARTS), ask(MOVED), ask(MOVE_A_CHORD), ask(CHARTS), ask(MOVED), ask(MOVED), orReview(build), orReview(hear), orReview(see)],
    reviews: ['spelled', ...THREE.map(chordIdea), 'scale'],
  },
  {
    id: 'four-chords', title: 'Name all four', kind: 'lesson', teaches: ['four-chords'],
    teach: { title: 'Name all four', text: 'Four chords go by. Name each one in order. Play them again as often as you like, and change a pick before you check.', parts: [partInC('1'), partInC('4'), partInC('5')] },
    // Back in C, where the ear is at home, for the first changes named whole.
    slots: [ask(NAMED_IN_C), ask(NAMED_IN_C), ask(lowNote), ask(NAMED_IN_C), orReview(build), ask(lowNote), ask(NAMED_IN_C), orReview(MOVED), ask(lowNote), orReview(CHARTS)],
    reviews: ['spelled', 'chart', 'move', ...THREE.map(chordIdea), 'scale'],
  },
  {
    // Half by ear, half review. Nothing new.
    id: 's2-practice', title: 'Practice by ear', kind: 'lesson', review: true, teaches: [],
    slots: [ask(hear), orReview(build), ask(NAMED_IN_C), orReview(see), ask(lowNote), orReview(MOVED), ask(MISSING), orReview(CHARTS), ask(hear), orReview(find)],
    reviews: ['spelled', 'chart', 'move', ...THREE.map(chordIdea), 'scale'],
  },
  {
    // The same four chords to name, now in G. Nothing new, so no teaching screen.
    id: 'four-chords-in-g', title: 'Four chords in G', kind: 'lesson', teaches: [],
    slots: [ask(NAMED), ask(NAMED), ask(lowNote), ask(NAMED), orReview(build), ask(NAMED), ask(lowNote), orReview(MOVED), orReview(hear), orReview(CHANGES)],
    reviews: ['spelled', 'chart', 'move', ...THREE.map(chordIdea), 'scale'],
  },
  {
    id: 'tune-you-earned', title: 'A tune you earned', kind: 'lesson', teaches: ['earned-tune'],
    teach: { title: 'A tune you earned', text: 'Amazing Grace is yours. Hear it over its chords, in C and then in G, and name the chord under a word.', parts: [partInC('1'), partInC('4')] },
    // Between the tune's questions, a change with a chord left out and then one named whole.
    slots: [ask(UNDER_GRACE), ask(UNDER_GRACE), ask(MISSING), ask(NAMED), ask(UNDER_GRACE), ask(UNDER_GRACE), ask(hear), orReview(build), orReview(MOVED), orReview(CHARTS)],
    reviews: ['spelled', 'chart', 'move', 'four-chords', ...THREE.map(chordIdea), 'scale'],
  },
  {
    // Half by ear: a chord in G, four chords named, a change with a chord left out, a low note, and a chord in C.
    // The rest: a chord to build in G, a chord to build in C and then in G, a chart to move, a chart to read, and a chord to name by sight.
    id: 's2-checkpoint', title: 'Checkpoint', kind: 'checkpoint', teaches: [],
    slots: [ask(hear), ask(build), ask(NAMED), ask(MOVED), ask(MISSING), ask(MOVE_A_CHORD), ask(lowNote), ask(CHARTS), ask(hearInC), ask(see)],
    reviews: [],
  },
];

export const SECTION_2: SectionSpec = {
  id: 'key-of-g',
  title: 'The key of G',
  key: KEY,
  teaches: 'A new key, moving a chart',
  tune: { id: TUNE, ...TUNES[TUNE] },
  // Every other note, so the stops fall two beats apart as the tune plays.
  ridge: [0, 2, 4, 6, 8, 10, 12, 14],
  card: {
    words: 'Hearts un-fold like flowers be-fore thee, open-ing to the sun a-bove',
    beat: 0.5,
    // 1, 5, 1, 5, 1, each from its root.
    chords: [{ beat: 0, notes: [43, 50, 55, 59] }, { beat: 4, notes: [50, 54, 57, 62] }, { beat: 8, notes: [43, 50, 55, 59] }, { beat: 12, notes: [50, 54, 57, 62] }, { beat: 14, notes: [43, 50, 55, 59] }],
    names: ['Ode to Joy', 'Simple Gifts', 'Morning Has Broken'],
  },
  ideas: IDEAS,
  chords: THREE.map((chord) => ({ chord, idea: chordIdea(chord) })),
  before: ['c'],
  after: ['tune'],
  lessons: LESSONS,
  testOnly: askableStops(TUNES[TUNE]).map((stop) => ({ kind: 'tuneChord', key: KEY, tune: TUNE, stop })),
  ideasOf,
};
