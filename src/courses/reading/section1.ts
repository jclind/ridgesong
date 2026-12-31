/**
 * Section 1 of the reading course: five notes on the treble staff, middle C to G, in eight
 * lessons. The fifth is practice and the eighth a checkpoint.
 *
 * Two notes are known by sight, C and G, and the rest are read by how far they are from the
 * note before. So lines start in the first lesson, and no lesson is one note after another.
 *
 * Every line is written by rules and a seed, so a lesson always has one the learner hasn't
 * seen. The last two of the checkpoint are the section's tune, a half at a time, which the
 * learner has then played from the page before anyone says what it is.
 */
import type { IdeaId, IdeaSpec, LessonSpec, SectionSpec, SlotSpec, TeachPart } from '../../engine/course';
import { isEven, widest, writeLines } from '../../engine/lines';
import type { LineRules } from '../../engine/lines';
import type { Question, QuestionSpec } from '../../engine/questions';
import { seededRandom } from '../../engine/random';
import { WALK, landmarkLines, whichOf } from '../../engine/reading';
import { scoreFrom, writtenNotes } from '../../engine/score';
import type { Score } from '../../engine/score';
import type { SectionTune } from '../../engine/course';

/**
 * "Mary Had a Little Lamb", the second half (words Sarah Josepha Hale, 1830; the melody in
 * print with them by 1868). Four bars of four: home, home, the 5, home. Public domain.
 */
const TUNE: SectionTune = {
  id: 'mary-had-a-little-lamb',
  title: 'Mary Had a Little Lamb',
  stops: ([[2, 'Ma'], [1, '-ry'], [0, 'had'], [1, 'a'], [2, 'lit'], [2, '-tle'], [2, 'lamb'], [2, 'its'], [1, 'fleece'], [1, 'was'], [2, 'white'], [1, 'as'], [0, 'snow', 4]] as const)
    .map(([position, syllable, beats = 1]) => ({ position, beats, syllable })),
  chords: [{ beat: 0, chord: '1' }, { beat: 8, chord: '5' }, { beat: 12, chord: '1' }],
};

const IDEAS: readonly IdeaSpec[] = [
  { id: 'landmarks', listeningDelay: 0 },
  { id: 'steps', listeningDelay: 0 },
  { id: 'lengths', listeningDelay: 0 },
  { id: 'skips', listeningDelay: 0 },
  // Telling lines apart by ear, a line with long and short notes, and a line with the beat, each taught by the lesson that first asks it.
  { id: 'hear-a-line', listeningDelay: 0 },
  { id: 'both', listeningDelay: 0 },
  { id: 'in-time', listeningDelay: 0 },
];

const LANDMARKS: readonly string[] = ['C4', 'G4'];
/** The first lesson's notes: the two landmarks, and the note beside each. */
const FIRST: readonly string[] = ['C4', 'D4', 'F4', 'G4'];
const FIVE: readonly string[] = ['C4', 'D4', 'E4', 'F4', 'G4'];
const [LOW, HIGH] = [60, 67];

const nameOf = ({ pitch }: ReturnType<typeof writtenNotes>[number]) => (pitch ? `${pitch.letter}${pitch.octave}` : '');

/** What a line takes to read: the two landmarks alone, or the widest move in it. `null` for one this section doesn't reach. */
function movesOf(score: Score): readonly IdeaId[] | null {
  const notes = writtenNotes(score);
  if (score.key !== 'C' || notes.some(({ midi, beats }) => midi === null || midi < LOW || midi > HIGH || !Number.isInteger(beats))) return null;
  if (notes.every((note) => LANDMARKS.includes(nameOf(note)))) return ['landmarks'];
  const move = widest(score);
  return move === 'leap' ? null : [move === 'step' ? 'steps' : 'skips'];
}

/** The ideas a question is about. A question outside this section gets `null`. */
function ideasOf(question: Question): readonly IdeaId[] | null {
  switch (question.kind) {
    case 'readNote':
    case 'playNote':
      return FIRST.includes(question.note) ? ['landmarks'] : FIVE.includes(question.note) ? ['steps'] : null;
    case 'playLine': {
      const moves = movesOf(question.score);
      return moves && (isEven(question.score) ? moves : [...moves, 'both']);
    }
    case 'playInTime': {
      const moves = movesOf(question.score);
      return moves && [...moves, 'in-time'];
    }
    case 'markRhythm':
      return movesOf(question.score) && ['lengths'];
    case 'whichLine':
      return question.key === 'C' && question.scores.every((score) => writtenNotes(score).every(({ midi }) => midi !== null && midi >= LOW && midi <= HIGH)) ? ['hear-a-line'] : null;
    default:
      return null;
  }
}

// ---- Pools. Each is a list of question specs a slot can draw from.

const POOL = 60;
/** The fewest notes in two bars to play. Three or four can be guessed too often. */
const TWO_BARS = 5;
const RANGE = { key: 'C', low: 'C4', high: 'G4' } as const;
type Rules = Omit<LineRules, 'key' | 'low' | 'high'>;
const write = (name: string, rules: Rules, count: number): readonly Score[] => writeLines({ ...RANGE, ...rules }, count, `reading:1:${name}`, [TUNE]);
/** Lines to play, no two with the same notes: the keys are what is checked, so the same notes with other lengths would be one question asked twice. */
function lines(name: string, rules: Rules): readonly Score[] {
  const seen = new Set<string>();
  return write(name, rules, POOL * 6).filter((score) => {
    const notes = writtenNotes(score);
    const key = notes.map(({ midi }) => midi).join();
    return (rules.bars === 1 || notes.length >= TWO_BARS) && !seen.has(key) && Boolean(seen.add(key));
  }).slice(0, POOL);
}
/**
 * Lines for a question about rhythm, a few of each rhythm, since in a plain pool the ones with
 * the most notes come most. Each has a bar of three notes. A bar of one, two, or four can only
 * go one way in these lengths, so a learner could count its notes and never look at them.
 */
function evenly(scores: readonly Score[]): readonly Score[] {
  const seen = new Map<string, number>();
  return scores.filter((score) => {
    if (!score.bars.some((bar) => bar.length === 3)) return false;
    const key = writtenNotes(score).map(({ beats }) => beats).join();
    seen.set(key, (seen.get(key) ?? 0) + 1);
    return (seen.get(key) ?? 0) <= (score.bars.length === 1 ? 6 : 2);
  });
}
const play = (scores: readonly Score[]): readonly QuestionSpec[] => scores.map((score) => ({ kind: 'playLine', score }));
const rhythm = (scores: readonly Score[]): readonly QuestionSpec[] => scores.map((score) => ({ kind: 'markRhythm', score }));
const name = (notes: readonly string[]): readonly QuestionSpec[] => notes.map((note) => ({ kind: 'readNote', note }));
const find = (notes: readonly string[]): readonly QuestionSpec[] => notes.map((note) => ({ kind: 'playNote', note }));
const inTime = (scores: readonly Score[]): readonly QuestionSpec[] => scores.map((score) => ({ kind: 'playInTime', score, bpm: WALK }));

/** A line written here by hand, such as one a teaching screen shows. */
function written(notes: string, meter: '4-4' | 'free' = 'free'): Score {
  const score = scoreFrom(['treble', 'C', meter, notes]);
  if (!score) throw new Error(`Not a line: ${notes}`);
  return score;
}

/** Lines of the two landmarks and nothing else, so the first lesson has lines too. */
const HOPS = play(landmarkLines());
/** Three notes, from one the learner knows by sight or from the F beside it. */
const STEP_3 = play(lines('step-3', { meter: 'free', bars: 1, count: 3, lengths: ['q'], moves: [0, 1], needs: [1], starts: ['C4', 'F4', 'G4'] }));
const STEP_4 = play(lines('step-4', { meter: 'free', bars: 1, count: 4, lengths: ['q'], moves: [0, 1] }));
const STEP_BAR = play(lines('step-bar', { meter: '4-4', bars: 1, lengths: ['q'], moves: [0, 1] }));
const SKIP_3 = play(lines('skip-3', { meter: 'free', bars: 1, count: 3, lengths: ['q'], moves: [1, 2], needs: [2] }));
const SKIP_4 = play(lines('skip-4', { meter: 'free', bars: 1, count: 4, lengths: ['q'], moves: [0, 1, 2], needs: [2] }));
const SKIP_BAR = play(lines('skip-bar', { meter: '4-4', bars: 1, lengths: ['q'], moves: [0, 1, 2], needs: [2] }));
const LONG = { lengths: ['q', 'h', 'w'], needsLengths: ['q', 'h'] } as const;
const RHYTHM = { lengths: ['q', 'h', 'w'], moves: [0, 1], endsShort: true } as const;
const BEATS_1 = rhythm(evenly(write('beats-1', { meter: '4-4', bars: 1, ...RHYTHM }, 200)));
const BEATS_2 = rhythm(evenly(write('beats-2', { meter: '4-4', bars: 2, ...RHYTHM }, 400)));
const BOTH_1 = play(lines('both-1', { meter: '4-4', bars: 1, lengths: ['q', 'h'], needsLengths: ['q', 'h'], moves: [0, 1, 2], needs: [1], endsShort: true }));
const BOTH_STEP = lines('both-step', { meter: '4-4', bars: 2, ...LONG, moves: [0, 1], needs: [1] });
const BOTH_SKIP = lines('both-skip', { meter: '4-4', bars: 2, ...LONG, moves: [0, 1, 2], needs: [1, 2] });
const BOTH = play([...BOTH_STEP, ...BOTH_SKIP]);
const TIME_1 = inTime(lines('time-1', { meter: '4-4', bars: 1, lengths: ['q', 'h'], needsLengths: ['q'], moves: [0, 1], endsShort: true }));
const TIME_2 = inTime([...lines('time-step', { meter: '4-4', bars: 2, ...LONG, moves: [0, 1], needs: [1] }), ...lines('time-skip', { meter: '4-4', bars: 2, ...LONG, moves: [0, 1, 2], needs: [2] })]);

/** One line of three plays. The three go up and down in the same places, and differ in how far. */
const HEAR = ((): readonly QuestionSpec[] => {
  const random = seededRandom('reading:1:hear');
  return lines('hear', { meter: '4-4', bars: 1, lengths: ['q'], moves: [0, 1, 2], needs: [2] }).flatMap((score) => whichOf(score, random, RANGE.low, RANGE.high, 2) ?? []);
})();

/** The section's tune from the page, two bars at a time. */
const TUNE_1 = play([written('E4q.D4q.C4q.D4q_E4q.E4q.E4q.E4q', '4-4')]);
const TUNE_2 = play([written('D4q.D4q.E4q.D4q_C4w', '4-4')]);

// ---- Teaching screens. Each part is a few written notes, which light on the staff's keys as they sound.

const part = (label: string, notes: string, meter: '4-4' | 'free' = 'free'): TeachPart => {
  const line = written(notes, meter);
  return { label, line, notes: writtenNotes(line).flatMap(({ midi }) => (midi === null ? [] : [midi])) };
};

const ask = (pool: readonly QuestionSpec[]): SlotSpec => ({ pool });
/** A place that a due review takes when one is waiting. */
const orReview = (pool: readonly QuestionSpec[]): SlotSpec => ({ pool, yields: true });
/** The first lesson's letters. The E comes with the second. */
const named = (notes: readonly string[]): SlotSpec => ({ pool: name(notes), tiles: ['C', 'D', 'F', 'G'] });

// ---- The lessons, in order.

const LESSONS: readonly LessonSpec[] = [
  {
    id: 'two-landmarks', title: 'Two landmarks', kind: 'lesson', teaches: ['landmarks'],
    teach: {
      title: 'Two landmarks', text: 'Middle C has a short line of its own. G is on the line the clef curls around. D is just over C, and F is just under G.',
      parts: [part('C', 'C4q'), part('D', 'D4q'), part('F', 'F4q'), part('G', 'G4q')],
    },
    // A landmark to play and one to name, and then any of the four, so a note is never known by being the one that's left.
    slots: [ask(find(LANDMARKS)), named(LANDMARKS), ask(HOPS), ask(find(FIRST)), named(FIRST), ask(HOPS), ask(find(FIRST)), named(FIRST), ask(HOPS), ask(find(FIRST))],
    reviews: [],
  },
  {
    id: 'steps', title: 'Steps and repeats', kind: 'lesson', teaches: ['steps'],
    teach: {
      title: 'Steps and repeats', text: 'From a line to the space beside it is one step, the next white key. A note in the same place is the same key again.',
      parts: [part('Up', 'C4q.D4q.E4q'), part('Same', 'E4q.E4q'), part('Down', 'G4q.F4q.E4q')],
    },
    slots: [ask(STEP_3), ask(STEP_3), ask(find(['E4'])), ask(STEP_3), orReview(name(FIRST)), ask(STEP_4), ask(name(['E4'])), ask(STEP_4), orReview(find(FIRST)), ask(STEP_4)],
    reviews: ['landmarks'],
  },
  {
    id: 'long-and-short', title: 'Long and short', kind: 'lesson', teaches: ['lengths'],
    teach: {
      title: 'Long and short', text: 'A black note lasts one beat. A hollow one with a stem lasts two, and one with no stem lasts four. Each bar here holds four beats.',
      parts: [part('1 beat', 'G4q.G4q.G4q.G4q', '4-4'), part('2 beats', 'G4h.G4h', '4-4'), part('4 beats', 'G4w', '4-4')],
    },
    slots: [ask(BEATS_1), ask(BEATS_1), ask(STEP_BAR), ask(BEATS_1), ask(BEATS_2), orReview(STEP_BAR), ask(BEATS_2), ask(STEP_BAR), orReview(name(FIVE)), ask(BEATS_2)],
    reviews: ['steps', 'landmarks'],
  },
  {
    id: 'skips', title: 'Skips', kind: 'lesson', teaches: ['skips', 'hear-a-line'],
    teach: {
      title: 'Skips', text: 'From a line to the next line, or a space to the next space, is a skip. It jumps over one white key. Two skips up from C are the C chord.',
      parts: [part('Step', 'C4q.D4q'), part('Skip', 'C4q.E4q'), part('Chord', 'C4q.E4q.G4q')],
    },
    slots: [ask(SKIP_3), ask(SKIP_3), ask(SKIP_4), ask(HEAR), ask(SKIP_4), orReview(BEATS_2), ask(SKIP_BAR), ask(HEAR), orReview(STEP_BAR), ask(SKIP_BAR)],
    reviews: ['steps', 'lengths', 'landmarks'],
  },
  {
    // What is due, and lines to tell apart. Nothing new.
    id: 'r1-practice', title: 'Practice', kind: 'lesson', review: true, teaches: [],
    slots: [orReview(STEP_BAR), ask(HEAR), orReview(SKIP_4), orReview(BEATS_2), ask(HEAR), orReview(SKIP_BAR), orReview(find(FIVE)), ask(HEAR), orReview(BEATS_2), orReview(SKIP_BAR)],
    reviews: ['skips', 'steps', 'lengths', 'landmarks'],
  },
  {
    id: 'both', title: 'Both at once', kind: 'lesson', teaches: ['both'],
    teach: {
      title: 'Both at once', text: 'Now a line has long and short notes. Look at how far each one moves, and how long it lasts. Go at your own speed, and keep your eyes ahead.',
      parts: [part('Listen', 'C4q.D4q.E4h_G4q.E4q.D4h', '4-4')],
    },
    slots: [ask(BOTH_1), ask(BOTH_1), ask(BOTH), ask(BEATS_2), ask(BOTH), orReview(SKIP_BAR), ask(BOTH), ask(HEAR), orReview(BEATS_2), ask(BOTH)],
    reviews: ['skips', 'lengths', 'steps', 'landmarks'],
  },
  {
    id: 'in-time', title: 'In time', kind: 'lesson', teaches: ['in-time'],
    teach: {
      title: 'In time', text: 'Four clicks count you in, and then you play with the beat. If a note goes wrong, leave it and go on. Dots under the notes then show how early or late you were.',
      parts: [part('Listen', 'E4q.D4q.C4h_D4q.E4q.D4h', '4-4')],
    },
    slots: [ask(TIME_1), ask(TIME_1), ask(TIME_2), ask(BOTH), ask(TIME_2), orReview(BEATS_2), ask(TIME_2), orReview(BOTH), ask(TIME_2), ask(TIME_2)],
    reviews: ['both', 'skips', 'lengths', 'steps', 'landmarks'],
  },
  {
    // Eight lines to play and two rhythms. The last two lines are the section's tune.
    id: 'r1-checkpoint', title: 'Checkpoint', kind: 'checkpoint', teaches: [],
    slots: [ask(play(BOTH_STEP)), ask(BEATS_2), ask(play(BOTH_SKIP)), ask(play(BOTH_STEP)), ask(play(BOTH_SKIP)), ask(BEATS_2), ask(play(BOTH_SKIP)), ask(play(BOTH_SKIP)), ask(TUNE_1), ask(TUNE_2)],
    reviews: [],
  },
];

export const SECTION_1: SectionSpec = {
  id: 'first-five-notes',
  title: 'The first five notes',
  key: 'C',
  teaches: 'Five notes on the staff, by step and by skip',
  tune: TUNE,
  // Eight of its thirteen notes, so the hill has a shape: down to home, up, and down again.
  ridge: [0, 1, 2, 3, 4, 8, 10, 12],
  card: {
    words: 'Its fleece was white as snow',
    beat: 0.5,
    chords: [{ beat: 0, notes: [48, 52, 55, 60] }, { beat: 4, notes: [48, 52, 55, 60] }, { beat: 8, notes: [43, 50, 55, 59] }, { beat: 12, notes: [48, 52, 55, 60] }],
    asks: 'What tune did you just read?',
    names: ['Row, Row, Row Your Boat', 'Mary Had a Little Lamb', 'Frère Jacques'],
  },
  ideas: IDEAS,
  chords: [],
  noteTiles: ['C', 'D', 'E', 'F', 'G'],
  onPage: true,
  test: false,
  before: [],
  after: [],
  lessons: LESSONS,
  testOnly: [],
  ideasOf,
};
