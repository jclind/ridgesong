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
import { TUNES } from '../../engine/tunes';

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
/** F# and C#, the two black keys of D, to tap. Asked by name, "F# is which number?", the sharp is given and counting letters from D answers it. */
const BLACK: readonly QuestionSpec[] = ([3, 7] as const).map((degree): QuestionSpec => ({ kind: 'findNote', key: KEY, degree }));
const build = (key: Key, ...chords: Taught[]) => all(chords, (chord) => ({ kind: 'spellChord', key, chord }));
const see = (key: Key, ...chords: Taught[]) => all(chords, (chord) => ({ kind: 'nameChord', key, chord, presentation: 'see' }));
/** A chord heard, in each of the three spacings a heard chord has, all with its own number as the low note. A lesson can ask a chord twice, in another key or spacing. */
const hear = (key: Key, ...chords: Taught[]): readonly QuestionSpec[] => VOICINGS.flatMap((voicing) => all(chords, (chord) => ({ kind: 'nameChord', key, chord, presentation: 'hear', voicing })));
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
const moveChord = (from: Key, to: Key, degrees: readonly (1 | 4 | 5 | 6)[] = [1, 4, 5, 6]) => all(degrees, (degree) => ({ kind: 'transposeChord', sourceKey: from, targetKey: to, degree }));
/** A word of a tune over its own chords and over its second set, where another chord is under it. */
const bothSets = (tune: typeof SYNE | typeof LOMOND, ...stops: number[]) => all(stops.flatMap((stop) => [false, true].map((second) => ({ stop, second }))), ({ stop, second }): QuestionSpec => ({ kind: 'tuneChord', key: KEY, tune, stop, ...(second ? { second: true } : {}) }));

/**
 * The loops of section 3 and eleven more, so every chord begins at least four. A loop that
 * starts on the 6m can end on the 5 or at home, each pair that opens a loop from the 5 goes
 * on two ways, and some repeat a chord, so neither the start of a loop nor the chords it
 * hasn't used yet give its end.
 */
const OLD_LOOPS: Taught[][] = [
  ['1', '5', '6m', '4'], ['6m', '4', '1', '5'], ['1', '6m', '4', '5'], ['4', '1', '5', '6m'], ['5', '6m', '4', '1'],
  ['1', '4', '6m', '5'], ['6m', '5', '4', '5'], ['1', '6m', '1', '5'], ['1', '4', '5', '1'], ['1', '5', '4', '1'],
];
const LOOP_STEPS: Taught[][] = [
  ...OLD_LOOPS, ['4', '5', '1', '6m'], ['6m', '1', '4', '5'], ['5', '1', '6m', '4'], ['4', '6m', '5', '1'],
  ['6m', '4', '5', '1'], ['6m', '1', '4', '1'], ['5', '4', '1', '6m'], ['4', '1', '4', '5'],
  ['5', '6m', '1', '4'], ['5', '1', '4', '1'], ['5', '4', '5', '1'],
];
const LOOPS = named(KEY, ...LOOP_STEPS);
/**
 * The step before a loop named whole: two numbers show and two are named. The screen shows
 * "1 ? ? 4", "6m 4 ? ?", or "1 ? ? 5", each with every pair of the four chords, so what
 * shows says nothing about what to name. The last shows neither the 4 nor the 6m, so the two
 * that share notes have no number on the screen to be matched to by sound. A sitting hears a
 * change once, so one asked here isn't asked whole after it.
 */
const PAIRS = FOUR.flatMap((first) => FOUR.map((second): [Taught, Taught] => [first, second]));
const TWO: [Taught[], number[]][] = [
  ...PAIRS.map(([a, b]): [Taught[], number[]] => [['1', a, b, '4'], [0, 3]]),
  ...PAIRS.map(([a, b]): [Taught[], number[]] => [['6m', '4', a, b], [0, 1]]),
  ...PAIRS.map(([a, b]): [Taught[], number[]] => [['1', a, b, '5'], [0, 3]]),
];
const TWO_IN_D = twoToName(KEY, ...TWO);
/** Changes to build in D. */
const CHANGES = change(KEY, ['1', '4', '5'], ['4', '5', '1'], ['1', '6m', '4'], ['6m', '4', '5'], ['1', '5', '6m', '4']);
/**
 * A chart with all four chords, one bar's number asked for. Each bar asks for each of the
 * four numbers once, so which bar is asked says nothing. The one minor name is the 6m, and
 * the key's own name is the 1, in any key with these four chords.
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
/** The same, for the three chords with a black key in D: the 1 and the 6m have F#, and the 5 has C#. */
const BLACK_KEY_MOVES = inKeys(OLD, (other) => [...moveChord(other, KEY, [1, 5, 6]), ...moveChord(KEY, other, [1, 5, 6])]);

const BUILD = build(KEY, ...FOUR);
const SEE = see(KEY, ...FOUR);
const HEAR = hear(KEY, ...FOUR);
const LOW = lowNote(KEY, ...FOUR);
/**
 * Chords to name by sight whose keys alone don't settle the number, so the key over the
 * question has to be read. G, B, D is the 5 in C, the 1 in G, and the 4 in D. C, E, G is the
 * 1 in C and the 4 in G. D, F#, A is the 5 in G and the 1 in D. Each key's 6m is with them,
 * so the 6m stays an answer.
 */
const SAME_KEYS_OLD: readonly QuestionSpec[] = [...see('C', '5', '1', '6m'), ...see('G', '1', '4', '5', '6m')];
const SAME_KEYS_IN_D = see(KEY, '4', '1', '6m');
const SAME_KEYS: readonly QuestionSpec[] = [...SAME_KEYS_OLD, ...SAME_KEYS_IN_D];
const EVERY_HEAR = inKeys(KEYS, (key) => hear(key, ...FOUR));
const EVERY_LOW = inKeys(KEYS, (key) => lowNote(key, ...FOUR));
const EVERY_TWO = inKeys(KEYS, (key) => twoToName(key, ...TWO));

/**
 * The chord under a word of two tunes the learner knows, each moved to D. Every word asked
 * has one chord under it in the tune's own set and another in its second, and is asked over
 * either. So the word never says which chord is under it, and the ear has to. Each is a beat
 * long or more, and no word is in two places, so a word heard once in a sitting isn't known
 * to be over the other set the next time.
 * Auld Lang Syne: "and" is the 5 or the 1 and "-tance" the 1 or the 6m, then "days" is the 6m
 * or the 4 and "-quain" the 1 or the 6m.
 * Loch Lomond: the first "I'll" is the 4 or the 6m, "low" the 5 or the 1, and "high" the 6m
 * or the 1, then the second "I'll" is the 1 or the 4, "ye" the 1 or the 5, and "Scot" the 6m
 * or the 1.
 */
const SYNE_A = bothSets(SYNE, 8, 4);
const SYNE_B = bothSets(SYNE, 9, 3);
const LOMOND_A = bothSets(LOMOND, 7, 10, 4);
const LOMOND_B = bothSets(LOMOND, 13, 20, 16);
/**
 * The words of the section's own tune that its mastery test asks, each over both sets: "of"
 * is the 1 or the 4, "ev" the 1 or the 6m, "tune" the 6m or the 1, and "heart" the 4 or the
 * 6m. A word with the same chord either way could be answered from memory, so none is asked.
 * "-ery" and "my" change too, and are left out: each is half a beat, off the beat, on a note
 * that is not in the 6m under it.
 */
const TEST_WORDS = [3, 4, 8, 10];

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
    // The teaching screen plays the three major chords. The 6m doesn't fit these keys from its root, and the next lesson says how it sits on them, so here it is heard in the questions, from its root as every heard chord is.
    teach: { title: 'D by ear', text: 'Make D home and the same four chords are there. The 1 rests, the 4 leans away, the 5 pulls back, and the 6m is dark.', parts: [part('1'), part('4'), part('5')] },
    // Nothing is spelled yet, and nothing is heard beside its answers: the ear has named these four chords for two sections. Chords alone, low notes, and changes with a chord left out.
    slots: [ask(HEAR), ask(LOW), ask(HEAR), ask(MISSING_IN_D), ask(HEAR), ask(LOW), ask(MISSING_IN_D), ask(HEAR), orReview(LOW), orReview(HEAR)],
    reviews: ['earlier'],
  },
  {
    id: 'spell-d', title: 'Spell it in D', kind: 'lesson', teaches: ['scale', 'spelled'],
    teach: {
      title: 'Spell it in D', text: 'Count up from D. The 3 is F# and the 7 is C#. The 6m is B, D, F#. On these keys its F# goes under the B, and it is still Bm.',
      // Three parts, since four with a label as long as the first wrap on the narrowest phone.
      parts: [{ label: '1 to 7', notes: [62, 64, 66, 67, 69, 71, 73] }, part('5'), part('6m')],
    },
    // A black key is tapped first, whatever else is drawn. The 1, the 6m, and the 5 are always built, since each has one of the two black keys. One chord is heard between the ones built.
    slots: [ask(BLACK), ask(nameNote), ask(build(KEY, '1')), ask(build(KEY, '6m')), ask(SEE), ask(build(KEY, '5')), ask(HEAR), ask(find), orReview(SEE), orReview(HEAR)],
    reviews: [...CHORDS, 'earlier'],
  },
  {
    id: 'charts-in-d', title: 'Charts in D', kind: 'lesson', teaches: ['chart', 'move'],
    teach: { title: 'Charts in D', text: 'In D, the 1, 4, 5, and 6m are D, G, A, and Bm. To move a chart to D, keep the numbers and change the names.', parts: [called('D', D['1']), called('G', D['4']), called('A', D['5']), called('Bm', D['6m'])] },
    // One chord is moved first, then a chart is read in D, and then a whole chart is moved there. The chord by ear is in any of the three keys, as every one is from here on.
    slots: [ask(CHORD_TO_D), ask(CHARTS_IN_D), ask(MOVED_TO_D), ask(CHORD_TO_D), ask(CHARTS_IN_D), ask(MOVED_TO_D), ask(EVERY_HEAR), orReview(BUILD), orReview(HEAR), orReview(SEE)],
    reviews: ['spelled', ...CHORDS, 'scale', 'earlier'],
  },
  {
    id: 'loops-in-d', title: 'Loops in D', kind: 'lesson', teaches: ['loops'],
    teach: { title: 'Loops in D', text: 'The loops you know from C and G go around in D too. Name two chords of a loop first, then all four.', parts: [part('1'), part('5'), part('6m'), part('4')] },
    // Two loops with two numbers given come first, and then two named whole, with a low note and a change with a chord left out between them. Then a chart to read and a change to build on the keys.
    slots: [ask(TWO_IN_D), ask(TWO_IN_D), ask(LOOPS), ask(EVERY_LOW), ask(LOOPS), ask(MISSING_IN_D), ask(CHARTS_IN_D), ask(CHANGES), orReview(HEAR), orReview(MOVED_TO_D)],
    reviews: ['chart', 'move', 'spelled', ...CHORDS, 'scale', 'earlier'],
  },
  {
    // Eight places by ear and two for what is due. Nothing new. A chord alone and a low note can be in C, G, or D, so the ear finds home again from each key's chords.
    id: 's4-practice', title: 'Practice by ear', kind: 'lesson', review: true, teaches: [],
    slots: [ask(EVERY_HEAR), ask(TWO_IN_D), ask(EVERY_LOW), orReview([...BUILD, ...CHANGES]), ask(MISSING_IN_D), ask(EVERY_HEAR), ask(LOOPS), ask(EVERY_LOW), orReview(MOVED_TO_D), ask(MISSING_IN_D)],
    reviews: ['loops', 'chart', 'move', 'spelled', ...CHORDS, 'scale', 'earlier'],
  },
  {
    id: 'three-keys', title: 'Three keys', kind: 'lesson', teaches: ['three-keys'],
    teach: { title: 'Three keys', text: 'Three keys now. The 5 chord is G in C, D in G, and A in D. Read the key over each question before you answer.', parts: [called('G', [67, 71, 74]), called('D', [62, 66, 69]), called('A', D['5'])] },
    // A chord to name by sight in C or G whose keys are another chord in D, a chord built in D, a chord moved out of D, such a chord to name in D, and a chart moved out of D. By ear, a chord and two chords of a loop, in any of the three keys. So every sitting changes key.
    slots: [ask(SAME_KEYS_OLD), ask(BUILD), ask(CHORD_FROM_D), ask(EVERY_HEAR), ask(SAME_KEYS_IN_D), ask(MOVED_FROM_D), ask(EVERY_TWO), orReview(CHARTS_IN_D), orReview(EVERY_LOW), orReview(MOVED_TO_D)],
    reviews: ['loops', 'chart', 'move', 'spelled', ...CHORDS, 'scale', 'earlier'],
  },
  {
    id: 'tunes-in-d', title: 'Tunes in D', kind: 'lesson', teaches: ['tunes'],
    teach: { title: 'Tunes in D', text: `${TUNES[SYNE].title} and ${TUNES[LOMOND].title}, moved to D. A tune can go over more than one set of chords, so listen each time.`, parts: [part('1'), part('4'), part('5'), part('6m')] },
    // Four words, two of each tune, each over the tune's own chords or its second set. Between them, a chord with a black key to build, a change with a chord left out, a low note, and a chord by sight in a key that has to be read. No loop is named whole here: a due one can take either of the last two places.
    slots: [ask(SYNE_A), ask(LOMOND_A), ask(build(KEY, '1', '5', '6m')), ask(SYNE_B), ask(LOMOND_B), ask(MISSING_IN_D), ask(EVERY_LOW), ask(SAME_KEYS), orReview(BUILD), orReview(MOVED_FROM_D)],
    reviews: ['three-keys', 'loops', 'chart', 'move', 'spelled', ...CHORDS, 'scale', 'earlier'],
  },
  {
    // Half by ear: a chord in D, two chords of a loop, a change with a chord left out, a chord in any of the three keys, and a low note. No place says which chord it holds.
    // The rest: a chord built in D, one of D's black keys to tap, a chord built in one key and then in another, a chart moved, and a chord named by sight in a key that has to be read.
    // Three of those five need F# or C#, and a pass allows two misses, so the section can't be passed on C and G alone.
    id: 's4-checkpoint', title: 'Checkpoint', kind: 'checkpoint', teaches: [],
    slots: [
      // Two places of a loop to name, where a loop named whole would be one wrong place from spending the one miss by ear.
      ask(HEAR), ask(build(KEY, '1', '5', '6m')), ask(TWO_IN_D), ask(BLACK), ask(MISSING_IN_D),
      ask(BLACK_KEY_MOVES), ask(EVERY_HEAR), ask([...MOVED_TO_D, ...MOVED_FROM_D]), ask(EVERY_LOW), ask(SAME_KEYS),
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
  // Three of the test's six places by sight are questions that have F# or C# played, so the card can't be mastered without D's black keys.
  testKeeps: { pool: [...BLACK, ...build(KEY, '1', '5', '6m'), ...BLACK_KEY_MOVES, ...CHANGES], bySight: 3 },
  testOnly: [false, true].flatMap((second) => TEST_WORDS.map((stop): QuestionSpec => ({ kind: 'tuneChord', key: KEY, tune: TUNE, stop, ...(second ? { second: true } : {}) }))),
  ideasOf,
};
