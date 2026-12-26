/**
 * Section 3 of the theory course: the 6m chord, in eight lessons. It is built and heard in
 * C and then in G, put into the loops most songs go around, and heard as a second home.
 * The fifth lesson is practice and the eighth a checkpoint.
 *
 * To reorder the course, move entries in `LESSONS`. `tests/courses/section3.test.ts` then
 * says whether the new order still teaches every idea before a lesson asks about it.
 */
import type { ChordNumber } from '../../engine/chords';
import type { IdeaId, IdeaSpec, LessonSpec, LessonTune, SectionSpec, SlotSpec, TeachPart } from '../../engine/course';
import type { Key } from '../../engine/keys';
import { VOICINGS } from '../../engine/progressions';
import { BASS_VOICINGS, createQuestion } from '../../engine/questions';
import type { Question, QuestionSpec } from '../../engine/questions';
import { TUNES, askableStops } from '../../engine/tunes';

const KEY = 'G';
/** The key the new chord is met in first. */
const FIRST = 'C';
const TUNE = 'auld-lang-syne';
/** A tune with the 6m in it that is on no card, for the lesson that asks about the chord under a word. */
const LESSON_TUNE = 'loch-lomond';

const FOUR = ['1', '4', '5', '6m'] as const satisfies readonly ChordNumber[];
type Taught = (typeof FOUR)[number];
const SIX = '6m';

const chordIdea = (chord: string): IdeaId => `chord-${chord}`;

const IDEAS: readonly IdeaSpec[] = [
  // The three chords of sections 1 and 2, known in both keys by sight and by ear.
  ...(['1', '4', '5'] as const).map((chord) => ({ id: chordIdea(chord), listeningDelay: 0 })),
  // The ear waits a lesson for the new chord. In its own lesson it is heard beside its answers.
  { id: chordIdea(SIX), listeningDelay: 1 },
  { id: 'six-in-g', listeningDelay: 0 },
  { id: 'loops', listeningDelay: 0 },
  { id: 'home-chord', listeningDelay: 0 },
  { id: 'under-a-tune', listeningDelay: 0 },
  { id: 'tune', listeningDelay: 0 },
];

/** The ideas a question is about. A question outside section 3 gets `null`. */
function ideasOf(question: Question): readonly IdeaId[] | null {
  const known = (chord: string) => (FOUR as readonly string[]).includes(chord);
  const both = (key: Key) => key === KEY || key === FIRST;
  /** A chord's ideas in a key: the 6m in G waits for the lesson that spells it there. */
  const chords = (key: Key, steps: readonly string[]) => [...new Set(steps.flatMap((step) => (step === SIX && key === KEY ? [chordIdea(step), 'six-in-g'] : [chordIdea(step)])))];
  switch (question.kind) {
    case 'spellChord':
    case 'nameChord':
    case 'hearBass':
      return both(question.key) && known(question.chord) ? chords(question.key, [question.chord]) : null;
    case 'followChange':
    case 'fillChange':
      return both(question.key) && question.steps.every(known) ? chords(question.key, question.steps) : null;
    case 'readChart':
      return both(question.key) && question.steps.every(known) ? chords(question.key, question.steps) : null;
    case 'pickChange':
      if (!both(question.key) || !question.steps.every(known)) return null;
      // A loop is four chords with the 6m among them. Four chords without it are section 2's.
      return question.steps.includes(SIX) ? ['loops', ...chords(question.key, question.steps)] : chords(question.key, question.steps);
    case 'moveChart':
      return both(question.sourceKey) && both(question.targetKey) && question.steps.every(known) ? [...new Set([...chords(question.sourceKey, question.steps), ...chords(question.targetKey, question.steps)])] : null;
    case 'findHomeChord':
      return both(question.key) && [...question.steps, ...question.endings].every(known) ? ['home-chord', ...chords(question.key, [...question.steps, ...question.endings])] : null;
    case 'tuneChord':
      if (question.key !== KEY || !known(question.answer)) return null;
      // The section's own tune is asked about once the section is finished. The lesson's tune is on no card.
      return question.tune === TUNE ? ['tune', ...chords(KEY, [question.answer])] : question.tune === LESSON_TUNE ? ['under-a-tune', ...chords(KEY, [question.answer])] : null;
    // Notes and a single chord moved between keys are sections 1 and 2's.
    case 'findHome':
    case 'findNote':
    case 'nameNote':
    case 'hearNote':
    case 'transposeChord':
      return null;
  }
}

// ---- Pools. Each is a list of question specs a slot can draw from.

const KEYS = [FIRST, KEY] as const;
const all = <Item>(items: readonly Item[], make: (item: Item) => QuestionSpec): readonly QuestionSpec[] => items.map(make);
const inKeys = (keys: readonly Key[], make: (key: Key) => readonly QuestionSpec[]) => keys.flatMap(make);
const build = (key: Key, ...chords: Taught[]) => all(chords, (chord) => ({ kind: 'spellChord', key, chord }));
const see = (key: Key, ...chords: Taught[]) => all(chords, (chord) => ({ kind: 'nameChord', key, chord, presentation: 'see' }));
/** A chord heard, in each of the three spacings a heard chord has, all with its own number as the low note. A lesson can ask a chord twice, in another key or spacing. */
const hear = (key: Key, ...chords: Taught[]): readonly QuestionSpec[] => VOICINGS.flatMap((voicing) => all(chords, (chord) => ({ kind: 'nameChord', key, chord, presentation: 'hear', voicing })));
/** A chord heard beside its answers, each of which can be played to compare. It is how the 6m is first heard. */
const compare = (key: Key, ...chords: Taught[]) => all(chords, (chord) => ({ kind: 'nameChord', key, chord, presentation: 'compare' }));
/** A chord's low note, the chord in each of the three spacings a heard chord has. So a lesson can ask a low note twice, as it can a chord. */
const lowNote = (key: Key, ...chords: Taught[]): readonly QuestionSpec[] => [undefined, ...BASS_VOICINGS].flatMap((voicing) => all(chords, (chord): QuestionSpec => ({ kind: 'hearBass', key, chord, ...(voicing ? { voicing } : {}) })));
const change = (key: Key, ...steps: Taught[][]) => all(steps, (list) => ({ kind: 'followChange', key, steps: list }));
const missing = (key: Key, ...changes: [Taught[], number][]) => all(changes, ([steps, place]) => ({ kind: 'fillChange', key, steps, missing: place }));
const read = (key: Key, ...charts: [Taught[], number][]) => all(charts, ([steps, bar]) => ({ kind: 'readChart', key, steps, bar }));
const named = (key: Key, ...steps: Taught[][]) => all(steps, (list) => ({ kind: 'pickChange', key, steps: list }));
/** Four chords heard with two of their numbers given and two to name. */
const twoToName = (key: Key, ...changes: [Taught[], number[]][]) => all(changes, ([steps, given]) => ({ kind: 'pickChange', key, steps, given }));
const moved = (from: Key, to: Key, ...steps: Taught[][]) => all(steps, (list) => ({ kind: 'moveChart', sourceKey: from, targetKey: to, steps: list }));
const homes = (key: Key, ...phrases: [Taught[], '1' | '6m'][]) => all(phrases, ([steps, home]) => ({ kind: 'findHomeChord', key, steps, home }));

/**
 * The loops many songs go around. Five are the best known, four of them one loop begun on
 * each of its chords. The rest repeat a chord or leave the 6m out, so the first chord heard
 * doesn't give the other three.
 */
const LOOP_STEPS: Taught[][] = [
  ['1', '5', '6m', '4'], ['6m', '4', '1', '5'], ['1', '6m', '4', '5'], ['4', '1', '5', '6m'], ['5', '6m', '4', '1'],
  ['1', '4', '6m', '5'], ['6m', '5', '4', '5'], ['1', '6m', '1', '5'], ['1', '4', '5', '1'], ['1', '5', '4', '1'],
];
const LOOPS = named(FIRST, ...LOOP_STEPS);
const LOOPS_IN_G = named(KEY, ...LOOP_STEPS);
/**
 * The step before a loop named whole: two numbers show and two are named. The screen shows
 * "1 ? ? 4", with every pair of the four chords, so what shows says nothing about what to
 * name. A sitting hears a change once, so one asked here isn't asked whole after it.
 */
const TWO: [Taught[], number[]][] = FOUR.flatMap((a) => FOUR.map((b): [Taught[], number[]] => [['1', a, b, '4'], [0, 3]]));
const TWO_TO_NAME = twoToName(FIRST, ...TWO);
const TWO_IN_G = twoToName(KEY, ...TWO);
/** Changes to build with the 6m in them. */
const SIX_CHANGES: Taught[][] = [['1', '6m'], ['6m', '4'], ['1', '6m', '4'], ['6m', '4', '5'], ['6m', '4', '1']];
/**
 * A chart with the 6m in it, one bar's number asked for: the five loops of `LOOP_STEPS` that
 * have it. Each bar asks for each of the four numbers once, so neither the one minor name nor
 * which bar is asked gives the answer away.
 */
const SIX_CHARTS: [Taught[], number][] = [
  [['1', '5', '6m', '4'], 0], [['4', '1', '5', '6m'], 0], [['5', '6m', '4', '1'], 0], [['6m', '4', '1', '5'], 0],
  [['4', '1', '5', '6m'], 1], [['6m', '4', '1', '5'], 1], [['1', '5', '6m', '4'], 1], [['1', '6m', '4', '5'], 1],
  [['6m', '4', '1', '5'], 2], [['1', '6m', '4', '5'], 2], [['4', '1', '5', '6m'], 2], [['1', '5', '6m', '4'], 2],
  [['5', '6m', '4', '1'], 3], [['1', '5', '6m', '4'], 3], [['1', '6m', '4', '5'], 3], [['4', '1', '5', '6m'], 3],
];
/**
 * A change heard with one chord left out. Each row is one thing the screen can show, such as
 * "1 ? 4 5", with each of the four chords as what was left out, so the chords on the screen
 * never say which one is missing.
 */
const SIX_MISSING: [Taught[], number][] = [
  [['1', '6m', '4', '5'], 1], [['1', '1', '4', '5'], 1], [['1', '4', '4', '5'], 1], [['1', '5', '4', '5'], 1],
  [['1', '5', '6m', '4'], 2], [['1', '5', '1', '4'], 2], [['1', '5', '5', '4'], 2], [['1', '5', '4', '4'], 2],
  [['6m', '4', '1', '5'], 1], [['6m', '6m', '1', '5'], 1], [['6m', '1', '1', '5'], 1], [['6m', '5', '1', '5'], 1],
  // One that shows neither the 4 nor the 6m, so the two that share notes have no number on the screen to be matched to by sound.
  [['1', '4', '1', '5'], 1], [['1', '6m', '1', '5'], 1], [['1', '5', '1', '5'], 1], [['1', '1', '1', '5'], 1],
];
/**
 * A phrase heard whole, its last chord left out: the 1 or the 6m. Each opening comes with
 * both endings, so the three chords on the screen don't say which one sounded.
 */
const ENDINGS: [Taught[], number][] = ([['1', '4', '5'], ['6m', '4', '5'], ['6m', '5', '4']] as Taught[][]).flatMap((opening) => (['1', '6m'] as const).map((ending): [Taught[], number] => [[...opening, ending], 3]));
const ENDING_TILES = ['1', '6m'];
/** A chart with the 6m in it, written again in the other key. */
const MOVED = [...moved(FIRST, KEY, ['1', '6m', '4', '5'], ['1', '5', '6m', '4'], ['6m', '4', '1', '5']), ...moved(KEY, FIRST, ['1', '6m', '4', '5'], ['1', '5', '6m', '4'])];
/** A phrase that stops short, and the ending that sounds like home: the 1, or the 6m. */
const HOMES = inKeys(KEYS, (key) => homes(key, [['1', '4', '5'], '1'], [['6m', '5', '4'], '6m'], [['6m', '4', '5'], '1']));
/** The chord under a word of the lesson's tune. */
const UNDER = all(askableStops(TUNES[LESSON_TUNE]), (stop) => ({ kind: 'tuneChord', key: KEY, tune: LESSON_TUNE, stop }));

const OLD = ['1', '4', '5'] as const;
/** What sections 1 and 2 taught, to come back to. */
const BUILD_OLD = inKeys(KEYS, (key) => build(key, ...OLD));
const SEE_OLD = inKeys(KEYS, (key) => see(key, ...OLD));
const HEAR_OLD = inKeys(KEYS, (key) => hear(key, ...OLD));
const EVERY_BUILD = inKeys(KEYS, (key) => build(key, ...FOUR));
const EVERY_SEE = inKeys(KEYS, (key) => see(key, ...FOUR));
const EVERY_HEAR = inKeys(KEYS, (key) => hear(key, ...FOUR));
/** The new chord and the two it shares notes with, each in every spacing, so neither the key nor the spacing says which one it is. */
const SIX_OR_NEAR = (...keys: Key[]) => inKeys(keys, (key) => hear(key, SIX, '1', '4'));
const HEARD_ENDINGS = inKeys(KEYS, (key) => missing(key, ...ENDINGS));
const EVERY_MISSING = inKeys(KEYS, (key) => missing(key, ...SIX_MISSING));
const EVERY_LOW = inKeys(KEYS, (key) => lowNote(key, ...FOUR));

// ---- Teaching screens. Notes are on the lesson keyboard, middle C (60) up to E (76).

const C: Record<Taught, readonly number[]> = { '1': [60, 64, 67], '4': [65, 69, 72], '5': [67, 71, 74], '6m': [69, 72, 76] };
const G: Record<Taught, readonly number[]> = { '1': [67, 71, 74], '4': [60, 64, 67], '5': [62, 66, 69], '6m': [64, 67, 71] };
const part = (chord: Taught): TeachPart => ({ label: chord, notes: C[chord], together: true });
const partInG = (chord: Taught): TeachPart => ({ label: chord, notes: G[chord], together: true });

const ask = (pool: readonly QuestionSpec[]): SlotSpec => ({ pool });
/** A place that a due review takes when one is waiting. */
const orReview = (pool: readonly QuestionSpec[]): SlotSpec => ({ pool, yields: true });
/** Which ending a phrase had, the 1 or the 6m, with those two as its tiles. */
const askEnding = (): SlotSpec => ({ pool: HEARD_ENDINGS, tiles: ENDING_TILES });

// ---- The lessons, in order.

const KNOWN = OLD.map(chordIdea);

const LESSONS: readonly LessonSpec[] = [
  {
    id: 'six-minor', title: 'The 6m chord', kind: 'lesson', teaches: [chordIdea(SIX)],
    teach: { title: 'The 6m chord', text: 'Count up to 6 from home, C to A. Stack every other note from there. It is a minor chord, darker than the 1.', parts: [part('1'), part(SIX)] },
    // The new chord is seen, built, and put in a change. It is heard beside the 1, with every answer there to play.
    slots: [ask(see(FIRST, SIX)), ask(build(FIRST, SIX)), ask(compare(FIRST, SIX, '1')), ask(change(FIRST, ...SIX_CHANGES)), ask(compare(FIRST, SIX, '1')), ask(read(FIRST, ...SIX_CHARTS)), ask(change(FIRST, ...SIX_CHANGES)), orReview(BUILD_OLD), orReview(HEAR_OLD), orReview(SEE_OLD)],
    reviews: KNOWN,
  },
  {
    id: 'six-minor-in-g', title: '6m in G', kind: 'lesson', teaches: ['six-in-g'],
    teach: { title: '6m in G', text: 'In G, count up to 6 and you land on E. Stack every other note for E minor. Same number, same dark sound.', parts: [partInG('1'), partInG(SIX)] },
    // The 6m is heard with no help now, among the two chords it is most often taken for. Four places, and none says which chord it holds.
    slots: [ask(see(KEY, SIX)), ask(build(KEY, SIX)), ask(SIX_OR_NEAR(KEY)), ask(SIX_OR_NEAR(KEY)), ask(change(KEY, ...SIX_CHANGES)), ask(SIX_OR_NEAR(KEY)), ask(SIX_OR_NEAR(KEY)), orReview(build(FIRST, SIX)), orReview(SEE_OLD), orReview(BUILD_OLD)],
    reviews: [chordIdea(SIX), ...KNOWN],
  },
  {
    id: 'loops', title: 'The common loops', kind: 'lesson', teaches: ['loops'],
    teach: { title: 'The common loops', text: 'Many songs go around four chords. The best known loop is 1, 5, 6m, 4. Start it on the 6m and it turns darker.', parts: [part('1'), part('5'), part(SIX), part('4')] },
    // Two loops with two numbers given come first, and then loops named whole, with a chart between them.
    slots: [ask(TWO_TO_NAME), ask(TWO_TO_NAME), ask(LOOPS), ask(read(FIRST, ...SIX_CHARTS)), ask(LOOPS), ask(read(FIRST, ...SIX_CHARTS)), ask(SIX_OR_NEAR(FIRST, KEY)), orReview(EVERY_BUILD), orReview(EVERY_HEAR), orReview(EVERY_SEE)],
    reviews: [chordIdea(SIX), 'six-in-g', ...KNOWN],
  },
  {
    id: 'which-is-home', title: 'Which is home?', kind: 'lesson', teaches: ['home-chord'],
    teach: { title: 'Which is home?', text: 'A loop can rest on the 1 or on the 6m. Try a phrase with each ending, then say which ending you hear.', parts: [part('1'), part(SIX)] },
    // The first is a phrase to try with each ending, and either pick stands. After it, a phrase plays whole and the ending it had is named.
    slots: [ask(HOMES), askEnding(), askEnding(), ask(LOOPS), askEnding(), ask(EVERY_HEAR), ask(EVERY_LOW), orReview(EVERY_BUILD), orReview(read(FIRST, ...SIX_CHARTS)), orReview(EVERY_SEE)],
    reviews: ['loops', chordIdea(SIX), 'six-in-g', ...KNOWN],
  },
  {
    // Eight places by ear and two for what is due. Nothing new.
    id: 's3-practice', title: 'Practice by ear', kind: 'lesson', review: true, teaches: [],
    slots: [ask(EVERY_HEAR), ask(LOOPS), ask(EVERY_LOW), orReview(EVERY_BUILD), ask(EVERY_MISSING), ask(EVERY_HEAR), ask(LOOPS_IN_G), ask(EVERY_LOW), orReview(MOVED), ask(EVERY_MISSING)],
    reviews: ['loops', chordIdea(SIX), 'six-in-g', ...KNOWN],
  },
  {
    // The same loops, now in G: one with two numbers given, two whole, a chart to move and one to read, a low note, and a chord alone. It has no teaching screen: its one new thing is a chart with the 6m moved, which section 2 taught for the other chords.
    id: 'loops-in-g', title: 'Loops in G', kind: 'lesson', teaches: [],
    slots: [ask(TWO_IN_G), ask(LOOPS_IN_G), ask(EVERY_LOW), ask(MOVED), ask(LOOPS_IN_G), ask(EVERY_HEAR), ask(read(KEY, ...SIX_CHARTS)), orReview(EVERY_BUILD), orReview(EVERY_HEAR), orReview(MOVED)],
    reviews: ['loops', chordIdea(SIX), 'six-in-g', ...KNOWN],
  },
  {
    id: 'under-a-tune', title: '6m under a tune', kind: 'lesson', teaches: ['under-a-tune'],
    teach: { title: '6m under a tune', text: `Here is ${TUNES[LESSON_TUNE].title}. Its chords go around 1, 6m, 4, and 5. Hear it and name the chord under a word.`, parts: [partInG('1'), partInG(SIX), partInG('4'), partInG('5')] },
    // Between the tune's questions: which ending a phrase had, a loop to name, and a change with a chord left out.
    slots: [ask(UNDER), askEnding(), ask(UNDER), ask(LOOPS_IN_G), ask(UNDER), ask(missing(KEY, ...SIX_MISSING)), ask(UNDER), orReview(EVERY_BUILD), orReview(MOVED), orReview(read(KEY, ...SIX_CHARTS))],
    reviews: ['loops', chordIdea(SIX), 'six-in-g', ...KNOWN],
  },
  {
    // Half by ear: two chords alone, two chords of a loop, a change with a chord left out, and a low note. No place says which chord it holds.
    // The rest: the 6m built, any chord built, a chart read, a chart moved, and a chord named by sight.
    id: 's3-checkpoint', title: 'Checkpoint', kind: 'checkpoint', teaches: [],
    slots: [
      // Two places of a loop to name, where a loop named whole would be one wrong place from spending the one miss by ear.
      ask(EVERY_HEAR), ask(inKeys(KEYS, (key) => build(key, SIX))), ask([...TWO_TO_NAME, ...TWO_IN_G]), ask(inKeys(KEYS, (key) => read(key, ...SIX_CHARTS))), ask(EVERY_MISSING),
      ask(EVERY_BUILD), ask(EVERY_HEAR), ask(MOVED), ask(EVERY_LOW), ask(EVERY_SEE),
    ],
    reviews: [],
  },
];

export const SECTION_3: SectionSpec = {
  id: 'six-minor',
  title: 'The 6m chord',
  key: KEY,
  teaches: 'The 6m chord, the common loops',
  tune: { id: TUNE, ...TUNES[TUNE] },
  // The pickup note, then the first and third beat of every bar, so the stops fall two beats apart as the tune plays.
  ridge: [0, 1, 3, 5, 7, 9, 11, 13],
  // Each phrase comes with the 1 and the 6m as its endings and never the 4 or the 5, so those two are its tiles wherever it is asked.
  tilesOf: new Map(HEARD_ENDINGS.map((spec) => [createQuestion(spec).id, ENDING_TILES])),
  card: {
    words: 'Should auld ac-quain-tance be for-got, and days of auld lang syne',
    beat: 0.55,
    // 1, 5, 6m, 4, 5, 1, each from its root.
    chords: [{ beat: 1, notes: [43, 50, 55, 59] }, { beat: 5, notes: [50, 54, 57, 62] }, { beat: 9, notes: [40, 47, 55, 59] }, { beat: 11, notes: [48, 52, 55, 60] }, { beat: 12, notes: [50, 54, 57, 62] }, { beat: 13, notes: [43, 50, 55, 59] }],
    // The tune's second set of chords, which section 4 asks about and no lesson here does: 1, 6m, 5, 1, 4, 5, 1.
    second: [{ beat: 1, notes: [43, 50, 55, 59] }, { beat: 3, notes: [40, 47, 55, 59] }, { beat: 5, notes: [50, 54, 57, 62] }, { beat: 8, notes: [43, 50, 55, 59] }, { beat: 9, notes: [48, 52, 55, 60] }, { beat: 12, notes: [50, 54, 57, 62] }, { beat: 13, notes: [43, 50, 55, 59] }],
    names: ['Danny Boy', 'Auld Lang Syne', 'Greensleeves'],
  },
  ideas: IDEAS,
  chords: FOUR.map((chord) => ({ chord, idea: chordIdea(chord) })),
  before: KNOWN,
  after: ['tune'],
  lessons: LESSONS,
  testOnly: askableStops(TUNES[TUNE]).map((stop) => ({ kind: 'tuneChord', key: KEY, tune: TUNE, stop })),
  ideasOf,
};

/** The lesson's tune as it plays: 1, 6m, 4, 5, then 1, 6m, 4, and home, each chord from its root. */
export const SECTION_3_TUNE: LessonTune = {
  id: LESSON_TUNE,
  title: TUNES[LESSON_TUNE].title,
  key: KEY,
  beat: 0.55,
  chords: [
    { beat: 1, notes: [43, 50, 55, 59] }, { beat: 3, notes: [40, 47, 55, 59] }, { beat: 5, notes: [48, 52, 55, 60] }, { beat: 7, notes: [50, 54, 57, 62] },
    { beat: 9, notes: [43, 50, 55, 59] }, { beat: 11, notes: [40, 47, 55, 59] }, { beat: 13, notes: [48, 52, 55, 60] }, { beat: 15, notes: [43, 50, 55, 59] },
  ],
  // Its second set of chords, which section 4 asks about and no lesson here does: 1, 6m, 1, 4, 1, 4, 5.
  second: [
    { beat: 1, notes: [43, 50, 55, 59] }, { beat: 5, notes: [40, 47, 55, 59] }, { beat: 7, notes: [43, 50, 55, 59] }, { beat: 9, notes: [48, 52, 55, 60] },
    { beat: 11, notes: [43, 50, 55, 59] }, { beat: 13, notes: [48, 52, 55, 60] }, { beat: 15, notes: [50, 54, 57, 62] },
  ],
};
