/**
 * Section 4 of the theory course: the key of D, in eight lessons. The four chords of
 * sections 1 to 3 are heard in D before anything is spelled there. Then come D's two black
 * keys, charts read in D and moved to it, the loops by ear, and the three keys side by
 * side. The fifth lesson is practice and the eighth a checkpoint.
 *
 * To reorder the course, move entries in `LESSONS`. `tests/courses/section4.test.ts` then
 * says whether the new order still teaches every idea before a lesson asks about it.
 */
import type { ChordNumber, Degree } from '../../engine/chords';
import { DEGREES } from '../../engine/chords';
import type { IdeaId, IdeaSpec, LessonSpec, SectionSpec, SlotSpec, TeachPart } from '../../engine/course';
import type { Key } from '../../engine/keys';
import { VOICINGS } from '../../engine/progressions';
import { BASS_VOICINGS, createQuestion } from '../../engine/questions';
import type { Question, QuestionSpec } from '../../engine/questions';
import { TUNES, askableStops } from '../../engine/tunes';

const KEY = 'D';
/** The keys of sections 1 to 3, which this section comes back to once D is spelled. */
const OLD = ['C', 'G'] as const;
const KEYS = [...OLD, KEY] as const;
const TUNE = 'come-thou-fount';
/** Section 3's tune, which the learner has earned, and the tune its lesson asked about. Both have all four chords. */
const SYNE = 'auld-lang-syne';
const LOMOND = 'loch-lomond';

const FOUR = ['1', '4', '5', '6m'] as const satisfies readonly ChordNumber[];
type Taught = (typeof FOUR)[number];

const chordIdea = (chord: string): IdeaId => `chord-${chord}`;
const CHORDS = FOUR.map(chordIdea);

/**
 * A chord's idea here is the chord in D by ear, which the first lesson teaches. The ear knows
 * all four from C and G, so nothing waits a lesson. Its notes come a lesson later.
 */
const IDEAS: readonly IdeaSpec[] = [
  // What sections 1 to 3 taught in C and G, which stays this section's to bring back when it is due.
  { id: 'earlier', listeningDelay: 0 },
  ...CHORDS.map((id) => ({ id, listeningDelay: 0 })),
  { id: 'scale', listeningDelay: 0 },
  { id: 'spelled', listeningDelay: 0 },
  { id: 'chart', listeningDelay: 0 },
  { id: 'move', listeningDelay: 0 },
  { id: 'loops', listeningDelay: 0 },
  // A chord or a chart taken out of D, to C or to G.
  { id: 'three-keys', listeningDelay: 0 },
  { id: 'tunes', listeningDelay: 0 },
  { id: 'tune', listeningDelay: 0 },
];

/** The ideas a question is about. A question outside section 4 gets `null`. */
function ideasOf(question: Question): readonly IdeaId[] | null {
  const known = (chord: string) => (FOUR as readonly string[]).includes(chord);
  const chords = (steps: readonly string[]) => [...new Set(steps.map(chordIdea))];
  const old = (key: Key) => (OLD as readonly Key[]).includes(key);
  /** In D a question is about `ideas`. In C or G it is what an earlier section taught. */
  const inKey = (key: Key, ideas: readonly IdeaId[]) => (key === KEY ? ideas : old(key) ? ['earlier'] : null);
  /** A chord or a chart moved to D is about `ideas`, and one taken out of D waits for the lesson on three keys. Between C and G it is an earlier section's. */
  const between = (from: Key, to: Key, ideas: readonly IdeaId[]) => (![from, to].every((key) => key === KEY || old(key)) ? null : to === KEY ? ideas : from === KEY ? ['three-keys', ...ideas] : ['earlier']);
  switch (question.kind) {
    case 'findHome':
    case 'findNote':
    case 'nameNote':
      return question.key === KEY ? ['scale'] : null;
    // A note alone is heard in section 1, in C, on that section's three tiles. A due one comes back as section 1 has it.
    case 'hearNote':
      return null;
    case 'spellChord':
      return known(question.chord) ? inKey(question.key, ['spelled', chordIdea(question.chord)]) : null;
    case 'nameChord':
      if (!known(question.chord)) return null;
      return inKey(question.key, question.presentation === 'see' ? ['spelled', chordIdea(question.chord)] : [chordIdea(question.chord)]);
    case 'followChange':
      return question.steps.every(known) ? inKey(question.key, ['spelled', ...chords(question.steps)]) : null;
    case 'hearBass':
      return known(question.chord) ? inKey(question.key, [chordIdea(question.chord)]) : null;
    case 'fillChange':
      return question.steps.every(known) ? inKey(question.key, chords(question.steps)) : null;
    case 'pickChange':
      return question.steps.every(known) ? inKey(question.key, ['loops', ...chords(question.steps)]) : null;
    case 'readChart':
      return question.steps.every(known) ? inKey(question.key, ['chart', ...chords(question.steps)]) : null;
    case 'moveChart':
      return question.steps.every(known) ? between(question.sourceKey, question.targetKey, ['move', ...chords(question.steps)]) : null;
    case 'transposeChord':
      return known(question.sourceChord) ? between(question.sourceKey, question.targetKey, ['move', 'spelled', chordIdea(question.sourceChord)]) : null;
    case 'tuneChord':
      if (question.key !== KEY || !known(question.answer)) return null;
      // The section's own tune is asked about once the section is finished. The lesson's two tunes are the learner's already.
      return question.tune === TUNE ? ['tune', chordIdea(question.answer)] : question.tune === SYNE || question.tune === LOMOND ? ['tunes', chordIdea(question.answer)] : null;
    // Which chord is home is section 3's, and has no wrong answer.
    case 'findHomeChord':
      return null;
  }
}

// ---- Pools. Each is a list of question specs a slot can draw from.

const all = <Item>(items: readonly Item[], make: (item: Item) => QuestionSpec): readonly QuestionSpec[] => items.map(make);
const inKeys = (keys: readonly Key[], make: (key: Key) => readonly QuestionSpec[]) => keys.flatMap(make);
const find = all(DEGREES, (degree: Degree) => ({ kind: 'findNote', key: KEY, degree }));
const nameNote = all(DEGREES, (degree: Degree) => ({ kind: 'nameNote', key: KEY, degree }));
/** F# and C#, the two black keys of D, to tap and to name. */
const BLACK: readonly QuestionSpec[] = ([3, 7] as const).flatMap((degree): QuestionSpec[] => [{ kind: 'findNote', key: KEY, degree }, { kind: 'nameNote', key: KEY, degree }]);
const build = (key: Key, ...chords: Taught[]) => all(chords, (chord) => ({ kind: 'spellChord', key, chord }));
const see = (key: Key, ...chords: Taught[]) => all(chords, (chord) => ({ kind: 'nameChord', key, chord, presentation: 'see' }));
/** A chord heard, in each of the three spacings a heard chord has, all with its own number as the low note. A lesson can ask a chord twice, in another key or spacing. */
const hear = (key: Key, ...chords: Taught[]): readonly QuestionSpec[] => VOICINGS.flatMap((voicing) => all(chords, (chord) => ({ kind: 'nameChord', key, chord, presentation: 'hear', voicing })));
/** A chord heard beside its answers, each of which can be played to compare. It is how D is first heard. */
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
/** A chord built in one key and then in another. */
const moveChord = (from: Key, to: Key) => all([1, 4, 5, 6] as const, (degree) => ({ kind: 'transposeChord', sourceKey: from, targetKey: to, degree }));
const words = (tune: typeof SYNE | typeof LOMOND, ...stops: number[]) => all(stops, (stop) => ({ kind: 'tuneChord', key: KEY, tune, stop }));
/** A word of a tune over its own chords and over its second set, where another chord is under it. */
const bothSets = (tune: typeof SYNE | typeof LOMOND, ...stops: number[]) => all(stops.flatMap((stop) => [false, true].map((second) => ({ stop, second }))), ({ stop, second }): QuestionSpec => ({ kind: 'tuneChord', key: KEY, tune, stop, ...(second ? { second: true } : {}) }));

/**
 * The loops of section 3, and four more that begin on each chord in turn. So the first chord
 * heard doesn't give the other three, in a key where none has been named before.
 */
const OLD_LOOPS: Taught[][] = [
  ['1', '5', '6m', '4'], ['6m', '4', '1', '5'], ['1', '6m', '4', '5'], ['4', '1', '5', '6m'], ['5', '6m', '4', '1'],
  ['1', '4', '6m', '5'], ['6m', '5', '4', '5'], ['1', '6m', '1', '5'], ['1', '4', '5', '1'], ['1', '5', '4', '1'],
];
const LOOP_STEPS: Taught[][] = [...OLD_LOOPS, ['4', '5', '1', '6m'], ['6m', '1', '4', '5'], ['5', '1', '6m', '4'], ['4', '6m', '5', '1']];
const LOOPS = named(KEY, ...LOOP_STEPS);
/**
 * The step before a loop named whole: two numbers show and two are named. The screen shows
 * "1 ? ? 4" or "6m 4 ? ?", each with every pair of the four chords, so what shows says
 * nothing about what to name. A sitting hears a change once, so one asked here isn't asked
 * whole after it.
 */
const PAIRS = FOUR.flatMap((first) => FOUR.map((second): [Taught, Taught] => [first, second]));
const TWO: [Taught[], number[]][] = [
  ...PAIRS.map(([a, b]): [Taught[], number[]] => [['1', a, b, '4'], [0, 3]]),
  ...PAIRS.map(([a, b]): [Taught[], number[]] => [['6m', '4', a, b], [0, 1]]),
];
const TWO_IN_D = twoToName(KEY, ...TWO);
/** Changes to build in D. */
const CHANGES = change(KEY, ['1', '4', '5'], ['4', '5', '1'], ['1', '6m', '4'], ['6m', '4', '5'], ['1', '5', '6m', '4']);
/**
 * A chart with all four chords, one bar's number asked for. Each bar asks for each of the
 * four numbers once, so neither the one minor name nor which bar is asked gives the answer away.
 */
const CHARTS: [Taught[], number][] = [
  [['1', '5', '6m', '4'], 0], [['4', '1', '5', '6m'], 0], [['5', '6m', '4', '1'], 0], [['6m', '4', '1', '5'], 0],
  [['4', '1', '5', '6m'], 1], [['6m', '4', '1', '5'], 1], [['1', '5', '6m', '4'], 1], [['1', '6m', '4', '5'], 1],
  [['6m', '4', '1', '5'], 2], [['1', '6m', '4', '5'], 2], [['4', '1', '5', '6m'], 2], [['1', '5', '6m', '4'], 2],
  [['5', '6m', '4', '1'], 3], [['1', '5', '6m', '4'], 3], [['1', '6m', '4', '5'], 3], [['4', '1', '5', '6m'], 3],
];
const CHARTS_IN_D = read(KEY, ...CHARTS);
/**
 * A change heard with one chord left out. Each row is one thing the screen can show, such as
 * "1 ? 4 5", with each of the four chords as what was left out, so the chords on the screen
 * never say which one is missing.
 */
const MISSING: [Taught[], number][] = [
  [['1', '6m', '4', '5'], 1], [['1', '1', '4', '5'], 1], [['1', '4', '4', '5'], 1], [['1', '5', '4', '5'], 1],
  [['1', '5', '6m', '4'], 2], [['1', '5', '1', '4'], 2], [['1', '5', '5', '4'], 2], [['1', '5', '4', '4'], 2],
  [['6m', '4', '1', '5'], 1], [['6m', '6m', '1', '5'], 1], [['6m', '1', '1', '5'], 1], [['6m', '5', '1', '5'], 1],
  // One that shows neither the 4 nor the 6m, so the two that share notes have no number on the screen to be matched to by sound.
  [['1', '4', '1', '5'], 1], [['1', '6m', '1', '5'], 1], [['1', '5', '1', '5'], 1], [['1', '1', '1', '5'], 1],
];
const MISSING_IN_D = missing(KEY, ...MISSING);
/**
 * Section 3's phrases heard whole with the ending to name, the 1 or the 6m. No lesson here
 * asks one. A due one comes back on the two tiles section 3 gave it, wherever it is asked.
 */
const ENDINGS = inKeys(OLD, (key) => missing(key, ...([['1', '4', '5'], ['6m', '4', '5'], ['6m', '5', '4']] as Taught[][]).flatMap((opening) => (['1', '6m'] as const).map((ending): [Taught[], number] => [[...opening, ending], 3]))));
const ENDING_TILES = ['1', '6m'];
/** Charts to write again in another key: four with the 6m, and two without. */
const TO_MOVE: Taught[][] = [['1', '6m', '4', '5'], ['1', '5', '6m', '4'], ['6m', '4', '1', '5'], ['4', '1', '5', '6m'], ['1', '4', '5', '1'], ['1', '4', '1', '5']];
/** A chart in C or G written again in D. */
const MOVED_TO_D = inKeys(OLD, (from) => moved(from, KEY, ...TO_MOVE));
/** A chart in D written again in C or G. */
const MOVED_FROM_D = inKeys(OLD, (to) => moved(KEY, to, ...TO_MOVE));
/** A chord built in C or G and then in D. */
const CHORD_TO_D = inKeys(OLD, (from) => moveChord(from, KEY));
/** A chord built in D and then in C or G. */
const CHORD_FROM_D = inKeys(OLD, (to) => moveChord(KEY, to));

const BUILD = build(KEY, ...FOUR);
const SEE = see(KEY, ...FOUR);
const HEAR = hear(KEY, ...FOUR);
const LOW = lowNote(KEY, ...FOUR);
/** What sections 1 to 3 taught, in the keys they taught it in. */
const BUILD_OLD = inKeys(OLD, (key) => build(key, ...FOUR));
const EVERY_BUILD = inKeys(KEYS, (key) => build(key, ...FOUR));
const EVERY_SEE = inKeys(KEYS, (key) => see(key, ...FOUR));
const EVERY_HEAR = inKeys(KEYS, (key) => hear(key, ...FOUR));
const EVERY_LOW = inKeys(KEYS, (key) => lowNote(key, ...FOUR));
const EVERY_CHART = inKeys(KEYS, (key) => read(key, ...CHARTS));
const EVERY_TWO = inKeys(KEYS, (key) => twoToName(key, ...TWO));

/**
 * The chord under a word of two tunes the learner knows, each moved to D. The first place
 * for each tune has it over the chords the learner has heard under it, one word over each
 * of the four: "-quain", "be", "days", and the second "auld" of Auld Lang Syne, and "ye'll",
 * "high", the first "I'll", and "low" of Loch Lomond.
 */
const SYNE_OWN = words(SYNE, 3, 5, 9, 11);
const LOMOND_OWN = words(LOMOND, 1, 4, 7, 10);
/**
 * The second place for each tune holds words whose chord is another one in the tune's second
 * set, each over both sets. So the word never says which chord is under it, and the ear has
 * to. Auld Lang Syne: "-tance" is the 1 or the 6m, "and" the 5 or the 1, and "of" the 6m or
 * the 4. Loch Lomond: the first "road" is the 6m or the 1, the second the 5 or the 1, "be"
 * the 1 or the 6m, and "ye" the 1 or the 5.
 */
const SYNE_EITHER = bothSets(SYNE, 4, 8, 10);
const LOMOND_EITHER = bothSets(LOMOND, 5, 11, 14, 20);

// ---- Teaching screens. Notes are on the lesson keyboard, middle C (60) up to E (76).

/** The 6m is B, D, F#. The keyboard ends at E, so its F# is the one under the B. */
const D: Record<Taught, readonly number[]> = { '1': [62, 66, 69], '4': [67, 71, 74], '5': [69, 73, 76], '6m': [66, 71, 74] };
const part = (chord: Taught): TeachPart => ({ label: chord, notes: D[chord], together: true });
/** A chord by its name, as a chart writes it. */
const called = (name: string, notes: readonly number[]): TeachPart => ({ label: name, notes, together: true });

const ask = (pool: readonly QuestionSpec[]): SlotSpec => ({ pool });
/** A place that a due review takes when one is waiting. */
const orReview = (pool: readonly QuestionSpec[]): SlotSpec => ({ pool, yields: true });

// ---- The lessons, in order.

const LESSONS: readonly LessonSpec[] = [
  {
    id: 'hear-d', title: 'D by ear', kind: 'lesson', teaches: CHORDS,
    teach: { title: 'D by ear', text: 'Make D home and the same four chords are there. The 1 rests, the 4 leans away, the 5 pulls back, and the 6m is dark.', parts: [part('1'), part('4'), part('5'), part('6m')] },
    // Nothing is spelled yet. Two chords are heard beside their answers, then chords alone, a low note, and changes with a chord left out.
    slots: [ask(compare(KEY, ...FOUR)), ask(compare(KEY, ...FOUR)), ask(HEAR), ask(HEAR), ask(MISSING_IN_D), ask(HEAR), ask(LOW), ask(MISSING_IN_D), orReview(LOW), orReview(HEAR)],
    reviews: ['earlier'],
  },
  {
    id: 'spell-d', title: 'Spell it in D', kind: 'lesson', teaches: ['scale', 'spelled'],
    teach: {
      title: 'Spell it in D', text: 'Count up from D. The 3 is F# and the 7 is C#, both black keys. The 6m is B, D, F#, with its F# under the B on these keys.',
      parts: [{ label: '1 to 7', notes: [62, 64, 66, 67, 69, 71, 73] }, part('1'), part('5'), part('6m')],
    },
    // A black key is asked for by name or by key, whatever else is drawn, and the 6m is always built. One chord is heard between the ones built.
    slots: [ask(BLACK), ask(nameNote), ask(build(KEY, '1', '4', '5')), ask(build(KEY, '6m')), ask(SEE), ask(build(KEY, '1', '4', '5')), ask(HEAR), ask(find), orReview(SEE), orReview(HEAR)],
    reviews: [...CHORDS, 'earlier'],
  },
  {
    id: 'charts-in-d', title: 'Charts in D', kind: 'lesson', teaches: ['chart', 'move'],
    teach: { title: 'Charts in D', text: 'In D, the 1, 4, 5, and 6m are D, G, A, and Bm. To move a chart to D, keep the numbers and change the names.', parts: [called('D', D['1']), called('G', D['4']), called('A', D['5']), called('Bm', D['6m'])] },
    // One chord is moved first, then a chart is read in D, and then a whole chart is moved there.
    slots: [ask(CHORD_TO_D), ask(CHARTS_IN_D), ask(MOVED_TO_D), ask(CHORD_TO_D), ask(CHARTS_IN_D), ask(MOVED_TO_D), ask(HEAR), orReview(BUILD), orReview(HEAR), orReview(SEE)],
    reviews: ['spelled', ...CHORDS, 'scale', 'earlier'],
  },
  {
    id: 'loops-in-d', title: 'Loops in D', kind: 'lesson', teaches: ['loops'],
    teach: { title: 'Loops in D', text: 'The loops you know from C and G go around in D too. Name two chords of a loop first, then all four.', parts: [part('1'), part('5'), part('6m'), part('4')] },
    // Two loops with two numbers given come first, and then two named whole, with a low note and a change with a chord left out between them.
    slots: [ask(TWO_IN_D), ask(TWO_IN_D), ask(LOOPS), ask(LOW), ask(LOOPS), ask(MISSING_IN_D), ask(CHARTS_IN_D), orReview(CHANGES), orReview(HEAR), orReview(MOVED_TO_D)],
    reviews: ['chart', 'move', 'spelled', ...CHORDS, 'scale', 'earlier'],
  },
  {
    // Eight places by ear and two for what is due. Nothing new.
    id: 's4-practice', title: 'Practice by ear', kind: 'lesson', review: true, teaches: [],
    slots: [ask(HEAR), ask(TWO_IN_D), ask(LOW), orReview([...BUILD, ...CHANGES]), ask(MISSING_IN_D), ask(HEAR), ask(LOOPS), ask(LOW), orReview(MOVED_TO_D), ask(MISSING_IN_D)],
    reviews: ['loops', 'chart', 'move', 'spelled', ...CHORDS, 'scale', 'earlier'],
  },
  {
    id: 'three-keys', title: 'Three keys', kind: 'lesson', teaches: ['three-keys'],
    teach: { title: 'Three keys', text: 'Three keys now. The 5 chord is G in C, D in G, and A in D. Read the key over each question before you answer.', parts: [called('G', [67, 71, 74]), called('D', [62, 66, 69]), called('A', D['5'])] },
    // A chord in C or G and then one in D, a chord moved out of D, and a chart moved out of it. By ear, a chord and two chords of a loop, in any of the three keys.
    slots: [ask(BUILD_OLD), ask(BUILD), ask(CHORD_FROM_D), ask(EVERY_HEAR), ask(EVERY_CHART), ask(MOVED_FROM_D), ask(EVERY_TWO), orReview(EVERY_SEE), orReview(EVERY_LOW), orReview(MOVED_TO_D)],
    reviews: ['loops', 'chart', 'move', 'spelled', ...CHORDS, 'scale', 'earlier'],
  },
  {
    id: 'tunes-in-d', title: 'Tunes in D', kind: 'lesson', teaches: ['tunes'],
    teach: { title: 'Tunes in D', text: `${TUNES[SYNE].title} and ${TUNES[LOMOND].title}, moved to D. A tune can go over more than one set of chords, so listen each time.`, parts: [part('1'), part('4'), part('5'), part('6m')] },
    // A word of each tune over the chords the learner knows it by, then a word of each that may be over the tune's second set. Between them, a change with a chord left out, a loop to name, and a low note in any key.
    slots: [ask(SYNE_OWN), ask(MISSING_IN_D), ask(LOMOND_OWN), ask(LOOPS), ask(SYNE_EITHER), ask(EVERY_LOW), ask(LOMOND_EITHER), orReview(EVERY_BUILD), orReview(MOVED_FROM_D), orReview(EVERY_CHART)],
    reviews: ['three-keys', 'loops', 'chart', 'move', 'spelled', ...CHORDS, 'scale', 'earlier'],
  },
  {
    // Half by ear: a chord in D, two chords of a loop, a change with a chord left out, a chord in any of the three keys, and a low note. No place says which chord it holds.
    // The rest: a chord built in D, a chord built in one key and then in another, a chart read, a chart moved, and a chord named by sight.
    id: 's4-checkpoint', title: 'Checkpoint', kind: 'checkpoint', teaches: [],
    slots: [
      // Two places of a loop to name, where a loop named whole would be one wrong place from spending the one miss by ear.
      ask(HEAR), ask(BUILD), ask(TWO_IN_D), ask(EVERY_CHART), ask(MISSING_IN_D),
      ask([...CHORD_TO_D, ...CHORD_FROM_D]), ask(EVERY_HEAR), ask([...MOVED_TO_D, ...MOVED_FROM_D]), ask(EVERY_LOW), ask(EVERY_SEE),
    ],
    reviews: [],
  },
];

export const SECTION_4: SectionSpec = {
  id: 'key-of-d',
  title: 'The key of D',
  key: KEY,
  teaches: 'A third key, the same four chords',
  tune: { id: TUNE, ...TUNES[TUNE] },
  // A stop on every beat from the first note: the pickup, then each beat of the first two bars, and the first beat of the third, which is the tune's highest note. The tune has three beats a bar, so its stops fall a beat apart.
  ridge: [0, 2, 3, 4, 6, 7, 8, 10],
  card: {
    words: 'Come, thou Fount of ev-ery bless-ing, tune my heart to sing thy grace',
    beat: 0.6,
    // 1, 5, 6m, 4, 5, 1, each from its root.
    chords: [
      { beat: 1, notes: [50, 54, 57, 62] }, { beat: 4, notes: [45, 52, 57, 61] }, { beat: 6, notes: [47, 54, 59, 62] },
      { beat: 7, notes: [43, 50, 55, 59] }, { beat: 8, notes: [45, 52, 57, 61] }, { beat: 10, notes: [50, 54, 57, 62] },
    ],
    // The tune's second set of chords, which only a question plays: 1, 4, 6m, 5, 1, 6m, 5, 1.
    second: [
      { beat: 1, notes: [50, 54, 57, 62] }, { beat: 2, notes: [43, 50, 55, 59] }, { beat: 3, notes: [47, 54, 59, 62] }, { beat: 4, notes: [45, 52, 57, 61] },
      { beat: 6, notes: [50, 54, 57, 62] }, { beat: 7, notes: [47, 54, 59, 62] }, { beat: 8, notes: [45, 52, 57, 61] }, { beat: 10, notes: [50, 54, 57, 62] },
    ],
    names: ['Shenandoah', 'Come, Thou Fount', 'Holy, Holy, Holy'],
  },
  tilesOf: new Map(ENDINGS.map((spec) => [createQuestion(spec).id, ENDING_TILES])),
  ideas: IDEAS,
  chords: FOUR.map((chord) => ({ chord, idea: chordIdea(chord) })),
  before: ['earlier'],
  after: ['tune'],
  lessons: LESSONS,
  // A word of the tune over its own chords, or over its second set, where "of", "ev-ery", "tune", "my", and "heart" have another chord under them.
  testOnly: [false, true].flatMap((second) => askableStops(TUNES[TUNE], second).map((stop): QuestionSpec => ({ kind: 'tuneChord', key: KEY, tune: TUNE, stop, ...(second ? { second: true } : {}) }))),
  ideasOf,
};
