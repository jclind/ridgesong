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
import { VOICINGS } from '../../engine/progressions';
import { BASS_VOICINGS, isReading } from '../../engine/questions';
import type { Question, QuestionSpec } from '../../engine/questions';
import { TUNES, askableStops } from '../../engine/tunes';

const KEY = 'G';
/** The key section 1 was in, which this section keeps coming back to. */
const BACK = 'C';
const TUNE = 'ode-to-joy';
/** Section 1's tune, which the learner has earned. */
const GRACE = 'amazing-grace';
/** The first visit's tune, which has the 5 that section 1's tune lacks. */
const BUNS = 'hot-cross-buns';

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
  // Written music is the reading course's.
  if (isReading(question)) return null;
  const known = (chord: string) => (THREE as readonly string[]).includes(chord);
  const chords = (steps: readonly string[]) => [...new Set(steps.map(chordIdea))];
  const both = (key: Key) => key === KEY || key === BACK;
  switch (question.kind) {
    case 'findHome':
      return question.key === KEY ? ['scale'] : null;
    case 'findNote':
    case 'nameNote':
      return question.key === KEY ? ['scale'] : null;
    // A note alone is heard in section 1, in C, on that section's three tiles. This section asks for none, so a due one comes back as section 1 has it.
    case 'hearNote':
      return null;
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
      if (question.tune === TUNE) return question.key === KEY ? ['tune', chordIdea(question.answer)] : null;
      // Section 1 asked about the first visit's tune in C. Here it is asked about in G.
      return question.tune === GRACE || (question.tune === BUNS && question.key === KEY) ? ['earned-tune', chordIdea(question.answer)] : null;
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
/** A chord heard, in each of the three spacings a heard chord has, all with its own number as the low note. A lesson can ask a chord twice, in another spacing. */
const heardIn = (key: Key): readonly QuestionSpec[] => VOICINGS.flatMap((voicing) => all(THREE, (chord) => ({ kind: 'nameChord', key, chord, presentation: 'hear', voicing })));
const hear = heardIn(KEY);
const hearInC = heardIn(BACK);
/** F#, the one black key of G, to tap and to name. */
const SEVEN: readonly QuestionSpec[] = [{ kind: 'findNote', key: KEY, degree: 7 }, { kind: 'nameNote', key: KEY, degree: 7 }];
/** A chord heard beside its answers, each of which can be played to compare. It is how G is first heard. */
const compare = all(THREE, (chord) => ({ kind: 'nameChord', key: KEY, chord, presentation: 'compare' }));
/** A chord's low note, the chord in each of the three spacings a heard chord has. So a lesson can ask a low note twice, as it can a chord. */
const lowNote: readonly QuestionSpec[] = [undefined, ...BASS_VOICINGS].flatMap((voicing) => all(THREE, (chord): QuestionSpec => ({ kind: 'hearBass', key: KEY, chord, ...(voicing ? { voicing } : {}) })));
const change = (...steps: Taught[][]) => all(steps, (list) => ({ kind: 'followChange', key: KEY, steps: list }));
const missing = (...changes: [Taught[], number][]) => all(changes, ([steps, place]) => ({ kind: 'fillChange', key: KEY, steps, missing: place }));
const read = (...charts: [Taught[], number][]) => all(charts, ([steps, bar]) => ({ kind: 'readChart', key: KEY, steps, bar }));
const named = (key: Key, ...steps: Taught[][]) => all(steps, (list) => ({ kind: 'pickChange', key, steps: list }));
/** Four chords heard with two of their numbers given and two to name. */
const twoToName = (key: Key, ...changes: [Taught[], number[]][]) => all(changes, ([steps, given]) => ({ kind: 'pickChange', key, steps, given }));
const moved = (...steps: Taught[][]) => all(steps, (list) => ({ kind: 'moveChart', sourceKey: BACK, targetKey: KEY, steps: list }));

/** Changes to build in G. */
const CHANGES = change(['1', '4', '5', '1'], ['1', '5', '4', '1'], ['1', '4', '5'], ['4', '5', '1'], ['5', '4', '1']);
/** A change heard in G with one chord left out. As in section 1, each thing the screen can show has each of the three chords as what was left out. */
const MISSING = missing(
  [['1', '4', '5', '1'], 1], [['1', '1', '5', '1'], 1], [['1', '5', '5', '1'], 1],
  [['1', '4', '5', '1'], 2], [['1', '4', '4', '1'], 2], [['1', '4', '1', '1'], 2],
  [['1', '5', '4', '1'], 1], [['1', '4', '4', '1'], 1], [['1', '1', '4', '1'], 1],
  [['1', '5', '4', '1'], 2], [['1', '5', '5', '1'], 2], [['1', '5', '1', '1'], 2],
  // Two that show only the 1, so the 4 and the 5 have no number on the screen to be matched to by sound.
  [['1', '4', '1', '1'], 1], [['1', '5', '1', '1'], 1], [['1', '1', '1', '1'], 1],
  [['1', '1', '4', '1'], 2], [['1', '1', '5', '1'], 2], [['1', '1', '1', '1'], 2],
);
/** A chart of four bars in G, one bar's number asked for. Each bar asks for each of the three numbers once, so which bar is asked doesn't say what it holds. */
const CHARTS = read(
  [['1', '4', '5', '1'], 0], [['4', '1', '5', '1'], 0], [['5', '1', '4', '1'], 0],
  [['4', '1', '5', '1'], 1], [['1', '4', '5', '1'], 1], [['1', '5', '4', '1'], 1],
  // The chord a chart holds twice is not always the 1.
  [['5', '5', '1', '4'], 2], [['1', '5', '4', '1'], 2], [['1', '4', '5', '1'], 2],
  [['1', '4', '5', '1'], 3], [['1', '5', '5', '4'], 3], [['1', '4', '4', '5'], 3],
);
/** A chart in C written again in G. */
const MOVED = moved(['1', '4', '5', '1'], ['1', '5', '4', '1'], ['1', '4', '1', '5'], ['4', '1', '5', '1'], ['1', '1', '4', '5'], ['1', '4', '4', '5'], ['1', '5', '5', '4']);
/** A chord built in C and then in G. */
const MOVE_A_CHORD = all([1, 4, 5] as const, (degree) => ({ kind: 'transposeChord', sourceKey: BACK, targetKey: KEY, degree }));
/** Four chords to name by ear. They don't all start at home, and they don't all hold each chord the same number of times, so part of one doesn't give the rest. */
const FOURS: Taught[][] = [['1', '4', '5', '1'], ['1', '5', '4', '1'], ['1', '4', '1', '5'], ['1', '5', '1', '4'], ['4', '1', '5', '1'], ['1', '1', '4', '5'], ['5', '1', '4', '5'], ['4', '1', '4', '1'], ['5', '4', '1', '1']];
const NAMED_IN_C = named(BACK, ...FOURS);
const NAMED = named(KEY, ...FOURS);
/**
 * The step before naming all four: two numbers show and two are named. The screen shows
 * "1 ? ? 1" or "? ? 5 1", and each comes with every pair of the three chords, so what shows
 * says nothing about what to name. A sitting hears a change once, so one asked here isn't
 * asked whole after it.
 */
const PAIRS = THREE.flatMap((first) => THREE.map((second): [Taught, Taught] => [first, second]));
const TWO: [Taught[], number[]][] = [
  ...PAIRS.map(([a, b]): [Taught[], number[]] => [['1', a, b, '1'], [0, 3]]),
  ...PAIRS.map(([a, b]): [Taught[], number[]] => [[a, b, '5', '1'], [2, 3]]),
];
const TWO_TO_NAME = twoToName(BACK, ...TWO);
const TWO_IN_G = twoToName(KEY, ...TWO);
/** A word of section 1's tune, asked about in the key it was earned in and in G. */
const graceWords = (...stops: number[]) => ([BACK, KEY] as const).flatMap((key) => all(stops, (stop) => ({ kind: 'tuneChord', key, tune: GRACE, stop })));
const stopOf = (tune: keyof typeof TUNES, word: string) => askableStops(TUNES[tune]).find((stop) => TUNES[tune].stops[stop]?.syllable === word) ?? -1;
/**
 * Two places for Amazing Grace, each with one word over the 4 and one over the 1: "sweet" or
 * "how", and "the" or "sound". So no place holds a fixed chord and no word comes twice.
 */
const GRACE_A = graceWords(stopOf(GRACE, 'sweet'), stopOf(GRACE, 'how'));
const GRACE_B = graceWords(stopOf(GRACE, 'the'), stopOf(GRACE, 'sound'));
/** Two places for the first visit's tune, now in G, each with one word over the 5 and one over the 1: "cross" or "buns", and "Two" or "One". */
const BUNS_A = all([1, 2], (stop) => ({ kind: 'tuneChord', key: KEY, tune: BUNS, stop }));
const BUNS_B = all([10, 6], (stop) => ({ kind: 'tuneChord', key: KEY, tune: BUNS, stop }));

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
    // F# is asked for by name or by key, whatever else is drawn. One chord is heard between the ones built.
    slots: [ask(SEVEN), ask(nameNote), ask(build), ask(see), ask(build), ask(hear), ask(build), ask(find), orReview(see), orReview(hear)],
    reviews: THREE.map(chordIdea),
  },
  {
    id: 'move-a-chart', title: 'Move a chart', kind: 'lesson', teaches: ['chart', 'move'],
    teach: { title: 'Move a chart', text: 'In C, the 1, 4, and 5 are C, F, and G. In G they are G, C, and D. Keep the numbers and change the names.', parts: [called('G', '1'), called('C', '4'), called('D', '5')] },
    // One chord is moved first, then a chart is read in G, and then a whole chart is moved.
    slots: [ask(MOVE_A_CHORD), ask(CHARTS), ask(MOVED), ask(MOVE_A_CHORD), ask(CHARTS), ask(MOVED), ask(hear), orReview(build), orReview(hear), orReview(see)],
    reviews: ['spelled', ...THREE.map(chordIdea), 'scale'],
  },
  {
    id: 'four-chords', title: 'Name all four', kind: 'lesson', teaches: ['four-chords'],
    teach: { title: 'Name all four', text: 'Four chords go by. Name each one in order. Play them again as often as you like, and change a pick before you check.', parts: [partInC('1'), partInC('4'), partInC('5')] },
    // Back in C, where the ear is at home. Two changes with two numbers given come first, and then changes named whole.
    slots: [ask(TWO_TO_NAME), ask(TWO_TO_NAME), ask(lowNote), ask(NAMED_IN_C), orReview(build), ask(lowNote), ask(NAMED_IN_C), orReview(MOVED), ask(NAMED_IN_C), orReview(CHARTS)],
    reviews: ['spelled', 'chart', 'move', ...THREE.map(chordIdea), 'scale'],
  },
  {
    // Eight places by ear and two for what is due. Nothing new.
    id: 's2-practice', title: 'Practice by ear', kind: 'lesson', review: true, teaches: [],
    slots: [ask(hear), ask(NAMED_IN_C), ask(lowNote), orReview(build), ask(MISSING), ask(hear), ask(NAMED), ask(lowNote), orReview(MOVED), ask(MISSING)],
    reviews: ['spelled', 'chart', 'move', ...THREE.map(chordIdea), 'scale'],
  },
  {
    // Four chords to name, now in G: one with two numbers given, then two whole, with a low note and a change with a chord left out between them. Nothing new, so no teaching screen.
    id: 'four-chords-in-g', title: 'Four chords in G', kind: 'lesson', teaches: [],
    slots: [ask(TWO_IN_G), ask(NAMED), ask(lowNote), ask(MISSING), orReview(build), ask(NAMED), ask(lowNote), orReview(MOVED), orReview(hear), orReview(CHANGES)],
    reviews: ['spelled', 'chart', 'move', ...THREE.map(chordIdea), 'scale'],
  },
  {
    id: 'tune-you-earned', title: 'A tune you earned', kind: 'lesson', teaches: ['earned-tune'],
    teach: { title: 'A tune you earned', text: 'Amazing Grace is yours. Hear it and Hot Cross Buns over their chords, in C or in G, and name the chord under a word.', parts: [part('1'), part('4'), part('5')] },
    // Two words of each tune. Amazing Grace has the 1 and the 4, and the first visit's tune has the 1 and the 5. Between them, a change with a chord left out and then one named whole.
    slots: [ask(GRACE_A), ask(BUNS_A), ask(MISSING), ask(NAMED), ask(GRACE_B), ask(BUNS_B), ask(hear), orReview(build), orReview(MOVED), orReview(CHARTS)],
    reviews: ['spelled', 'chart', 'move', 'four-chords', ...THREE.map(chordIdea), 'scale'],
  },
  {
    // Half by ear: a chord in G, two chords of four named, a change with a chord left out, a low note, and a chord in C.
    // The rest: a chord to build in G, a chord to build in C and then in G, a chart to move, a chart to read, and a chord to name by sight.
    id: 's2-checkpoint', title: 'Checkpoint', kind: 'checkpoint', teaches: [],
    // A change named whole is one wrong place from a miss, and a checkpoint allows one miss by ear. So it asks for two places, as the lesson before the whole ones does.
    slots: [ask(hear), ask(build), ask(TWO_IN_G), ask(MOVED), ask(MISSING), ask(MOVE_A_CHORD), ask(lowNote), ask(CHARTS), ask(hearInC), ask(see)],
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
