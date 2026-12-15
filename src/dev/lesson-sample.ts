/**
 * Sample lessons for the checks that compare the lesson screen with its design: six
 * questions, one of each kind the design drew, in the key of C. Never saved, and not in a
 * production build.
 */
import { PICKED_LOOK, PLAIN_LOOK } from '../lesson/asks';
import type { Ask, TeachSpec } from '../lesson/asks';
import type { SampleLesson } from '../lesson';

const TEACH: TeachSpec = {
  title: 'The 5 chord',
  text: 'Count up to 5 from home, C to G. Stack every other note from there.',
  parts: [{ label: '1', notes: [60, 64, 67], together: true }, { label: '5', notes: [67, 71, 74], together: true }],
};
// The cadence that sets the key: 1, 4, 5, 1 in C, with its roots in the octave below middle C.
const CADENCE = [[48, 52, 55, 60], [53, 57, 60, 65], [55, 59, 62, 67], [48, 52, 55, 60]];
const LABELS = ['1', '4', '5', '1'];
const C = [60, 64, 67];
const F = [65, 69, 72];
const G = [67, 71, 74];

const ASKS: readonly Ask[] = [
  { form: 'keys', id: null, text: 'Tap 6 in C', steps: [{ want: [69], label: '', right: 'Count up from C: A is 6.', wrong: "It's A. Count up from C: A is 6." }] },
  // Drawn as D G B, an inversion, and it sounds as drawn.
  {
    form: 'shown', id: null, text: 'Which chord is this?', shown: [62, 67, 71], answer: '5',
    choices: [{ value: '1', name: 'C' }, { value: '4', name: 'F' }, { value: '5', name: 'G' }, { value: '6m', name: 'Am' }],
    right: 'D, G, B is a G chord, reordered.', wrong: "It's 5. D, G, B is a G chord, reordered.",
  },
  {
    form: 'listen', id: null, text: 'Which number is this note?', what: 'note', cadence: CADENCE, cadenceLabels: LABELS, target: [64], answer: '3',
    choices: [{ value: '2', name: 'D' }, { value: '3', name: 'E' }, { value: '5', name: 'G' }, { value: '6', name: 'A' }],
    right: 'E is two white keys above home.', wrong: "It's 3. E is two white keys above home.",
  },
  {
    form: 'listen', id: null, text: 'Which chord is this?', what: 'chord', cadence: CADENCE, cadenceLabels: LABELS, target: F, answer: '4',
    choices: [{ value: '1', name: 'C' }, { value: '2m', name: 'Dm' }, { value: '4', name: 'F' }, { value: '5', name: 'G' }],
    right: 'F, A, C leans away from home.', wrong: "It's 4. F, A, C leans away from home.",
  },
  { form: 'keys', id: null, text: 'Build the 5 chord', steps: [{ want: G, label: '5', right: 'Every other key, starting on G.', wrong: "It's G, B, D: every other key from G." }] },
  {
    form: 'keys', id: null, text: 'Build 1, then 4, then 5', done: 'Home, away, then leaning back.',
    steps: [
      { want: C, label: '1', right: 'C, E, G is the 1 chord.', wrong: "It's C, E, G." },
      { want: F, label: '4', right: 'F, A, C is the 4 chord.', wrong: "It's F, A, C." },
      { want: G, label: '5', right: 'G, B, D is the 5 chord.', wrong: "It's G, B, D." },
    ],
  },
];

const NOTES = [{ value: '2', name: 'D' }, { value: '3', name: 'E' }, { value: '5', name: 'G' }, { value: '6', name: 'A' }];
const CHORDS = [{ value: '1', name: 'C' }, { value: '4', name: 'F' }, { value: '5', name: 'G' }, { value: '6m', name: 'Am' }];

/** A whole lesson of ten: the first five above, then five more written the same way. Two pairs read the same, so a miss on both has to say which was which. */
const TEN: readonly Ask[] = [
  ...ASKS.slice(0, 5),
  { form: 'listen', id: null, text: 'Which chord is this?', what: 'chord', cadence: CADENCE, cadenceLabels: LABELS, target: G, answer: '5', choices: CHORDS, right: 'G, B, D pulls back toward home.', wrong: "It's 5. G, B, D pulls back toward home." },
  { form: 'keys', id: null, text: 'Tap 5 in C', steps: [{ want: [67], label: '', right: 'Count up from C: G is 5.', wrong: "It's G. Count up from C: G is 5." }] },
  { form: 'shown', id: null, text: 'Which chord is this?', shown: [64, 67, 72], answer: '1', choices: CHORDS, right: 'E, G, C is a C chord, reordered.', wrong: "It's 1. E, G, C is a C chord, reordered." },
  { form: 'keys', id: null, text: 'Build the 4 chord', steps: [{ want: F, label: '4', right: 'Every other key, starting on F.', wrong: "It's F, A, C: every other key from F." }] },
  { form: 'listen', id: null, text: 'Which number is this note?', what: 'note', cadence: CADENCE, cadenceLabels: LABELS, target: [67], answer: '5', choices: NOTES, right: 'G is four white keys above home.', wrong: "It's 5. G is four white keys above home." },
];

// A heard change: one chord missing, then all four to name. Chords from the C below middle C.
const LOW: Readonly<Record<string, readonly number[]>> = { '1': [48, 52, 55], '4': [53, 57, 60], '5': [55, 59, 62], '6m': [57, 60, 64] };
const heardChange = (steps: readonly string[], missing: number | null, choices: readonly { value: string; name: string }[], said = ''): Ask => ({
  form: 'change', id: null, key: 'C', text: missing === null ? 'Name each chord' : 'Which chord is missing?',
  cadence: missing === null ? CADENCE : [], cadenceLabels: missing === null ? LABELS : [],
  chords: steps.map((step) => LOW[step] ?? []), shown: steps.map((step, place) => (missing === null || place === missing ? null : step)), answer: steps,
  choices,
  right: missing === null ? said : 'F, A, C leans away from home.', wrong: missing === null ? said : "It's 4. F, A, C leans away from home.",
});
const THREE = CHORDS.slice(0, 3);
const CHANGES: readonly Ask[] = [heardChange(['1', '4', '5', '1'], 1, THREE), heardChange(['1', '5', '4', '1'], null, THREE, 'Home, the pull back, away, then home.'), heardChange(['1', '5', '6m', '4'], null, CHORDS, 'Home, the pull back, a darker turn, then away.'), heardChange(['6m', '4', '1', '5'], null, CHORDS, 'A darker turn, away, home, then the pull back.')];

// The hearing questions: a chord, a note, a chord compared with its answers, and a chord's low note.
const HEARD: readonly Ask[] = [
  { form: 'listen', id: null, key: 'C', text: 'Which chord is this?', what: 'chord', cadence: CADENCE, cadenceLabels: LABELS, target: F, answer: '4', choices: CHORDS, right: 'F, A, C leans away from home.', wrong: "It's 4. F, A, C leans away from home." },
  { form: 'listen', id: null, key: 'C', text: 'Which number is this note?', what: 'note', cadence: CADENCE, cadenceLabels: LABELS, target: [64], answer: '3', choices: NOTES, right: 'E is two white keys above home.', wrong: "It's 3. E is two white keys above home." },
  { form: 'listen', id: null, key: 'C', text: 'Which chord is this?', what: 'chord', cadence: CADENCE, cadenceLabels: LABELS, target: G, answer: '5', choices: CHORDS.slice(0, 3), compare: [C, F, G], right: 'G, B, D pulls back toward home.', wrong: "It's 5. G, B, D pulls back toward home." },
  { form: 'listen', id: null, key: 'C', text: 'Which number is the low note?', what: 'note', cadence: CADENCE, cadenceLabels: LABELS, target: [53], voiced: [53], lead: [53, 57, 60], answer: '4', choices: [{ value: '1', name: 'C' }, { value: '4', name: 'F' }, { value: '5', name: 'G' }], right: 'The low note was F, the 4.', wrong: 'The low note was F, the 4.' },
];

// Chord charts: two to read, then two to move from C to G. The second of each has four chords and a minor.
const AM = [57, 60, 64];
const IN_G: Readonly<Record<string, readonly number[]>> = { G: [55, 59, 62], C: [60, 64, 67], D: [62, 66, 69], Em: [52, 55, 59] };
const NUMBERS = [{ value: '1', name: 'C' }, { value: '4', name: 'F' }, { value: '5', name: 'G' }];
const LETTERS = [{ value: 'G', name: '1' }, { value: 'C', name: '4' }, { value: 'D', name: '5' }];
const CHARTS: readonly Ask[] = [
  { form: 'chart', id: null, key: 'C', text: 'Which number is this chord?', bars: ['C', 'F', 'G', 'C'], chords: [C, F, G, C], numbers: ['1', '4', '5', '1'], asked: 2, choices: NUMBERS, answer: ['5'], right: 'G is the 5 in C.', wrong: "It's 5. Count up from C: G is 5." },
  { form: 'chart', id: null, key: 'C', text: 'Which number is this chord?', bars: ['C', 'Am', 'F', 'G'], chords: [C, AM, F, G], numbers: ['1', '6m', '4', '5'], asked: 1, choices: [...NUMBERS, { value: '6m', name: 'Am' }], answer: ['6m'], right: 'Am is the 6m in C.', wrong: "It's 6m. Am is the minor chord on 6." },
  { form: 'chart', id: null, key: 'C', text: 'Move this chart to G', bars: ['C', 'F', 'G', 'C'], chords: [C, F, G, C], numbers: ['1', '4', '5', '1'], into: 'G', moved: ['G', 'C', 'D', 'G'].map((letter) => IN_G[letter] ?? []), choices: LETTERS, answer: ['G', 'C', 'D', 'G'], right: 'The numbers stay 1, 4, 5, 1.', wrong: "It's G, C, D, G, still 1, 4, 5, 1." },
  { form: 'chart', id: null, key: 'C', text: 'Move this chart to G', bars: ['C', 'Am', 'F', 'G'], chords: [C, AM, F, G], numbers: ['1', '6m', '4', '5'], into: 'G', moved: ['G', 'Em', 'C', 'D'].map((letter) => IN_G[letter] ?? []), choices: [...LETTERS, { value: 'Em', name: '6m' }], answer: ['G', 'Em', 'C', 'D'], right: 'The numbers stay 1, 6m, 4, 5.', wrong: "It's G, Em, C, D, still 1, 6m, 4, 5." },
];

// Which ending is home, to try its layouts side by side: a phrase that comes home to 1, one that comes home to 6m, and one that starts on 6m and comes home to 1.
const ENDS = [{ value: '1', name: 'C' }, { value: '6m', name: 'Am' }];
const HOME_ENDS = [[48, 52, 55, 60], [45, 52, 57, 60]];
const home = (numbers: readonly string[], answer: string, right: string, wrong: string): Ask => ({
  form: 'home', id: null, key: 'C', text: 'Which ending sounds like home?', chords: numbers.map((number) => LOW[number] ?? []), numbers,
  endings: HOME_ENDS, choices: ENDS, answer, right, wrong,
});
const HOMES: readonly Ask[] = [
  home(['1', '4', '5'], '1', 'The 5 pulls back to 1.', "It's 1. The 5 pulls back to 1."),
  home(['6m', '5', '4'], '6m', 'The phrase steps down from 6m and settles back on it.', "It's 6m. The phrase steps down from 6m and settles back on it."),
  home(['6m', '4', '5'], '1', 'It starts on 6m, and the 5 still pulls back to 1.', "It's 1. It starts on 6m, and the 5 still pulls back to 1."),
];

// The chord under a word of a tune, as a lesson asks it: "Hot Cross Buns" over its two chords, the 1 and the 5.
const BUNS: readonly (readonly [number, number])[] = [
  [64, 1], [62, 1], [60, 2], [64, 1], [62, 1], [60, 2],
  [60, 0.5], [60, 0.5], [60, 0.5], [60, 0.5], [62, 0.5], [62, 0.5], [62, 0.5], [62, 0.5],
  [64, 1], [62, 1], [60, 2],
];
const BUNS_WORDS = ['Hot', 'cross', 'buns', 'Hot', 'cross', 'buns', 'One', 'a', 'pen', '-ny', 'Two', 'a', 'pen', '-ny', 'Hot', 'cross', 'buns'];
const UNDER: readonly (readonly [number, string])[] = [[0, '1'], [1, '5'], [2, '1'], [4, '1'], [5, '5'], [6, '1'], [8, '1'], [10, '5'], [12, '1'], [13, '5'], [14, '1']];
const tuneAsk = (stop: number, answer: string, right: string, wrong: string, beat = 0.4, up = 12): Ask => ({
  form: 'tune', id: null, key: 'C', text: `Which chord is under "${BUNS_WORDS[stop] ?? ''}"?`, title: 'Hot Cross Buns',
  tune: { notes: BUNS.map(([midi, beats]) => [midi + up, beats] as const), beat, chords: UNDER.map(([beat, number]) => ({ beat, notes: LOW[number] ?? [] })) }, words: BUNS_WORDS, stop, lines: [0, 6, 14],
  target: answer === '5' ? G : C, choices: [{ value: '1', name: 'C' }, { value: '5', name: 'G' }], answer, right, wrong,
});
const tunesAt = (beat?: number, up?: number): readonly Ask[] => [tuneAsk(4, '5', 'G, B, D pulls back toward home.', "It's 5. G, B, D pulls back toward home.", beat, up), tuneAsk(16, '1', 'C, E, G is home.', "It's 1. C, E, G is home.", beat, up)];
const TUNES = tunesAt();

const SAMPLES: Readonly<Record<string, SampleLesson>> = {
  // The chord under a word of a tune, in a lesson.
  tune: { asks: TUNES, look: PICKED_LOOK, again: false, report: true },
  'tune-one': { asks: TUNES, look: { ...PICKED_LOOK, tune: 'one' }, again: false, report: true },
  'tune-line': { asks: TUNES, look: { ...PICKED_LOOK, tune: 'line' }, again: false, report: true },
  'tune-slow': { asks: tunesAt(0.5), look: { ...PICKED_LOOK, tune: 'line' }, again: false, report: true },
  'tune-low': { asks: tunesAt(0.4, 0), look: { ...PICKED_LOOK, tune: 'line' }, again: false, report: true },
  // Which ending is home, in each of its trial layouts.
  'home-row': { asks: HOMES, look: { ...PICKED_LOOK, home: 'row' }, again: false, report: true },
  'home-fork': { asks: HOMES, look: { ...PICKED_LOOK, home: 'fork' }, again: false, report: true },
  'home-lines': { asks: HOMES, look: { ...PICKED_LOOK, home: 'lines' }, again: false, report: true },
  // Chord charts: two to read, then two to move from C to G.
  chart: { asks: CHARTS, look: PICKED_LOOK, again: false, report: true },
  // The hearing questions: a chord, a note, a chord compared with its answers, and a chord's low note.
  listen: { asks: HEARD, look: PICKED_LOOK, again: false, report: true },
  // A heard change: one chord missing, then three with all four to name.
  change: { asks: CHANGES, look: PICKED_LOOK, again: false, report: true },
  // The question screen as first drawn: a wrong chord is named and passed.
  plain: { teach: TEACH, asks: ASKS, look: PLAIN_LOOK, again: false, report: true },
  // The same six with the looks picked later: Press, Play it, and the ripple that repeats.
  picked: { teach: TEACH, asks: ASKS, look: PICKED_LOOK, again: false, report: true },
  // A whole lesson, and one of two questions, with the misses coming back as they do for a learner.
  ten: { asks: TEN, look: PICKED_LOOK, again: true, report: true },
  two: { asks: ASKS.slice(0, 2), look: PICKED_LOOK, again: true, report: true },
};

export const samples = (name: string): SampleLesson | null => SAMPLES[name] ?? null;
