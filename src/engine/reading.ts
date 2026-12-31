/** Sight-reading questions. The ID carries the whole line, so review needs neither the seed nor the lesson. */
import { parseQuestionId, questionId } from '../core/question-id';
import type { QuestionId } from '../core/question-id';
import { KEYS } from './keys';
import type { MajorKey } from './keys';
import { alike, isEven, widest, writeLines } from './lines';
import { nth } from './nth';
import { midiToPitch, noteName, pitchClass, pitchToMidi } from './pitch';
import { pick, seededRandom, shuffled } from './random';
import type { Random } from './random';
import { parseWritten, scoreFrom, scoreParts, staffPosition, writtenNotes } from './score';
import type { Score, WrittenPitch } from './score';

type ThreeLines = readonly [Score, Score, Score];

export type ReadingSpec =
  | { readonly kind: 'readNote'; readonly note: string }
  | { readonly kind: 'playNote'; readonly note: string }
  | { readonly kind: 'playLine'; readonly score: Score }
  | { readonly kind: 'playInTime'; readonly score: Score; readonly bpm: number }
  | { readonly kind: 'markRhythm'; readonly score: Score }
  | { readonly kind: 'whichLine'; readonly scores: ThreeLines; readonly plays: number };

export const READING_KINDS = ['readNote', 'playNote', 'playLine', 'playInTime', 'markRhythm', 'whichLine'] as const;
export function isReadingKind(kind: unknown): kind is ReadingSpec['kind'] {
  return READING_KINDS.some((name) => name === kind);
}

interface Single {
  readonly clef: 'treble';
  readonly pitch: WrittenPitch;
  readonly midi: number;
}

type Asked<Kind extends ReadingSpec['kind'], Answer> = Extract<ReadingSpec, { kind: Kind }> & {
  readonly id: QuestionId;
  readonly prompt: string;
  readonly key: MajorKey;
  readonly answer: Answer;
};

export type ReadingQuestion =
  | (Asked<'readNote', string> & Single)
  | (Asked<'playNote', readonly number[]> & Single)
  | Asked<'playLine', readonly number[]>
  | Asked<'playInTime', readonly number[]>
  | Asked<'markRhythm', readonly string[]>
  | Asked<'whichLine', 'A' | 'B' | 'C'>;

const LABELS = ['A', 'B', 'C'] as const;

/** A list of empty bars writes no chord part, so it must leave no field on the rebuilt question either. */
function canonical(score: Score): Score {
  const { clef, key, meter, bars, chords } = score;
  return chords && chords.length === bars.length && chords.every((bar) => !bar.length) ? { clef, key, meter, bars } : score;
}

export function readingQuestion<Spec extends ReadingSpec>(spec: Spec): Extract<ReadingQuestion, { kind: Spec['kind'] }>;
export function readingQuestion(spec: ReadingSpec): ReadingQuestion {
  const { kind } = spec;
  if (!isReadingKind(kind)) throw new Error('Choose a known reading question.');
  if (kind === 'readNote' || kind === 'playNote') {
    const { note } = spec;
    const pitch = parseWritten(note);
    const midi = pitchToMidi(pitch, pitch.octave);
    if (pitch.accidental || midi < 60 || midi > 79) throw new Error('Use a natural note from middle C through the G above the staff.');
    const data = { id: questionId(kind, 'treble', note), key: 'C', clef: 'treble', note, pitch, midi } as const;
    return kind === 'readNote'
      ? { ...data, kind, prompt: 'Which note is this?', answer: pitch.letter }
      : { ...data, kind, prompt: 'Play this note', answer: [midi] };
  }
  if (kind === 'whichLine') {
    const { plays } = spec;
    if (spec.scores.length !== 3 || !Number.isInteger(plays) || plays < 0 || plays > 2) throw new Error('Choose one of three lines to play.');
    const [a, b, c] = spec.scores;
    const scores: ThreeLines = [canonical(a), canonical(b), canonical(c)];
    const { clef, key, meter } = scores[0];
    const lengths = scores[0].bars.flat().map((note) => note.beats);
    const notes = scores.map((score) => {
      const parts = scoreParts(score);
      const line = score.bars.flat();
      if (parts.length !== 4 || score.key !== key || score.meter !== meter || line.length !== lengths.length || line.some((note, i) => note.beats !== lengths[i])) {
        throw new Error('The three lines need the same key, meter and lengths, without chords.');
      }
      return nth(parts, 3);
    });
    // Two spellings of the same keys sound alike to the learner.
    const heard = scores.map((score) => score.bars.flat().map((note) => note.midi).join(','));
    if (new Set(heard).size !== 3) throw new Error('Give three different lines to choose from.');
    return { kind, key, scores, plays, id: questionId(kind, clef, key, meter, ...notes, plays), prompt: 'Which line do you hear?', answer: nth(LABELS, plays) };
  }
  const score = canonical(spec.score);
  const { key, meter } = score;
  const parts = scoreParts(score);
  if (kind !== 'playLine' && meter === 'free') throw new Error('This question needs a meter.');
  if (kind === 'markRhythm') {
    const notes = writtenNotes(score).filter((note) => note.midi !== null);
    if (parts.length !== 4 || notes.some(({ start }) => !Number.isInteger(start))) throw new Error('Use a line without chords where every note starts on a beat.');
    return { kind, key, score, id: questionId(kind, ...parts), prompt: 'Tap the beats where a note starts', answer: notes.map(({ start }) => String(start + 1)) };
  }
  const answer = score.bars.flat().map(({ midi }) => midi).filter((midi) => midi !== null);
  if (kind === 'playInTime') {
    const { bpm } = spec;
    if (!Number.isInteger(bpm) || bpm < 40 || bpm > 120) throw new Error('Choose a whole number from 40 to 120 beats a minute.');
    return { kind, key, score, bpm, id: questionId(kind, bpm, ...parts), prompt: 'Play it in time', answer };
  }
  return { kind, key, score, id: questionId(kind, ...parts), prompt: 'Play this line', answer };
}

function specFrom(kind: string, parts: readonly string[]): ReadingSpec | null {
  if (!isReadingKind(kind)) return null;
  if (kind === 'readNote' || kind === 'playNote') return parts[1] ? { kind, note: parts[1] } : null;
  if (kind === 'whichLine') {
    const [a, b, c] = parts.slice(3, 6).map((notes) => scoreFrom([...parts.slice(0, 3), notes]));
    return a && b && c ? { kind, scores: [a, b, c], plays: Number(parts[6]) } : null;
  }
  if (kind === 'playInTime') {
    const score = scoreFrom(parts.slice(1));
    return score ? { kind, score, bpm: Number(parts[0]) } : null;
  }
  const score = scoreFrom(parts);
  return score ? { kind, score } : null;
}

export function readingById(id: string): ReadingQuestion | null {
  try {
    const parsed = parseQuestionId(id);
    if (parsed?.version !== 1) return null;
    const spec = specFrom(parsed.kind, parsed.parts);
    if (!spec) return null;
    const question = readingQuestion(spec);
    return question.id === id ? question : null;
  } catch {
    return null;
  }
}

export function checkReading(question: ReadingQuestion, given: unknown): boolean {
  const { answer } = question;
  if (typeof answer === 'string') return given === answer;
  if (!Array.isArray(given) || given.length !== answer.length) return false;
  if (question.kind === 'markRhythm') return answer.every((beat) => given.includes(beat));
  return answer.every((note, i) => given[i] === note);
}

/** The two notes a learner knows by sight before any other, which stand a leap apart. */
const LANDMARKS = [60, 67];
const HOPS = ['C4q.G4q.C4q', 'G4q.C4q.G4q', 'C4q.C4q.G4q', 'G4q.G4q.C4q', 'C4q.G4q.G4q', 'G4q.C4q.C4q'];
/** Lines of the two landmarks and nothing else. Neither is read from the other, so they are a family of their own and no leap. */
export const landmarkLines = (): readonly Score[] => HOPS.flatMap((notes) => scoreFrom(['treble', 'C', 'free', notes]) ?? []);
const ofLandmarks = (score: Score) => score.bars.flat().every(({ midi }) => midi === null || LANDMARKS.includes(midi));

const readAs = (score: Score) => `${widest(score)}:${isEven(score) ? 'even' : 'mixed'}`;

export function readingFamily(question: ReadingQuestion): string | null {
  switch (question.kind) {
    case 'readNote':
    case 'playNote': return null;
    case 'whichLine': return 'which:line';
    case 'markRhythm': return 'rhythm:beats';
    case 'playLine': return ofLandmarks(question.score) ? 'line:landmarks' : `line:${readAs(question.score)}`;
    case 'playInTime': return `time:${readAs(question.score)}`;
  }
}

/** Beats a minute for a line played in time by someone new to it: a slow walk, with time to look at the next note. */
export const WALK = 66;

/**
 * A question about which of three lines plays, made from one line: that one and two like it,
 * in any order, and any of the three plays. The two can move further than the first, so if
 * the first always played, the calmest line on the page would be the answer. `null` when the
 * range has no two like it. No line has a move wider than `widestMove`, in scale steps.
 */
export function whichOf(score: Score, random: Random, low: string, high: string, widestMove: number): Extract<ReadingSpec, { kind: 'whichLine' }> | null {
  const others = alike(score, random, low, high, widestMove);
  if (!others) return null;
  const [a, b, c] = shuffled([score, ...others], random);
  return a && b && c ? { kind: 'whichLine', scores: [a, b, c], plays: pick([0, 1, 2], random) } : null;
}

const MEMBERS = new Map<string, readonly ReadingQuestion[] | null>();

/**
 * The questions a family that is due can come back as. A line of one length has one bar, as
 * the lessons that teach its moves do, so a review is never longer than anything a learner
 * has met by then.
 */
export function readingMembers(family: string): readonly ReadingQuestion[] | null {
  const known = MEMBERS.get(family);
  if (known !== undefined) return known;
  if (family === 'line:landmarks') {
    const hops = landmarkLines().map((score) => readingQuestion({ kind: 'playLine', score }));
    MEMBERS.set(family, hops);
    return hops;
  }
  if (!/^(?:(?:line|time):(step|skip|leap):(even|mixed)|which:line|rhythm:beats)$/.test(family)) return null;
  const [what, move, length] = family.split(':');
  const size = move === 'step' ? 1 : move === 'leap' ? 3 : 2;
  const random = seededRandom(family);
  const long = length === 'mixed' || what === 'rhythm';
  let members: readonly ReadingQuestion[] | null = null;
  try {
    members = writeLines({
      key: 'C', low: 'C4', high: 'G4', meter: '4-4', bars: long ? 2 : 1,
      moves: size === 3 ? [0, 1, 2, 3, 4] : size === 2 ? [0, 1, 2] : [0, 1], needs: what === 'rhythm' ? [] : [size],
      lengths: long ? ['q', 'h', 'w'] : ['q'], needsLengths: long ? ['q'] : [], endsShort: what === 'rhythm',
    }, 40, family).flatMap((score): readonly ReadingQuestion[] => {
      if (what === 'time') return [readingQuestion({ kind: 'playInTime', score, bpm: WALK })];
      if (what !== 'which') return [readingQuestion({ kind: what === 'line' ? 'playLine' : 'markRhythm', score })];
      const spec = whichOf(score, random, 'C4', 'G4', 2);
      return spec ? [readingQuestion(spec)] : [];
    });
  } catch {
    // No line has what the family's name asks for, so nothing can come back as one.
  }
  MEMBERS.set(family, members);
  return members;
}

const FACTS = [
  'Middle C has a short line of its own, under the staff.',
  'D hangs under the bottom line.',
  'E is on the bottom line.',
  'F is in the bottom space.',
  'The clef curls around G.',
  'A is in the second space.',
  'B is on the middle line.',
  'C is in the third space.',
  'D is on the fourth line.',
  'E is in the top space.',
  'F is on the top line.',
  'G sits on top of the staff.',
] as const;

export function readingWords(question: ReadingQuestion): { readonly right: string; readonly wrong: string } {
  switch (question.kind) {
    case 'readNote':
    case 'playNote': {
      const right = nth(FACTS, staffPosition(question.pitch));
      const fact = question.note === 'G4' ? 'The clef curls around its line.' : right;
      return { right, wrong: `It's ${question.pitch.letter}. ${fact}` };
    }
    case 'whichLine': {
      const right = `It's line ${question.answer}.`;
      return { right, wrong: right };
    }
    case 'markRhythm': {
      // The screen counts each bar from 1, as a player does, so the words do too.
      const bars = question.score.bars.map((_, bar) => writtenNotes(question.score).filter((note) => note.bar === bar && note.midi !== null).map(({ beat }) => beat).join(', '));
      const right = bars.length === 1 ? `Notes start on ${bars.join('')}.` : bars.map((beats, i) => `Bar ${i + 1}: ${beats || 'none'}.`).join(' ');
      return { right, wrong: right };
    }
    default: {
      const names = question.score.bars.flat().flatMap(({ pitch }) => pitch ? [noteName(pitch)] : []);
      const right = names.join(', ') + '.';
      return { right, wrong: 'It goes ' + right };
    }
  }
}

function movement(pitch: WrittenPitch, before: WrittenPitch | undefined): string {
  const name = noteName(pitch);
  if (!before) return `It starts on ${name}.`;
  const steps = staffPosition(pitch) - staffPosition(before);
  if (!steps) return name === noteName(before) ? `It stays on ${name}.` : `The next note is ${name}.`;
  const size = Math.abs(steps) === 1 ? 'one step' : Math.abs(steps) === 2 ? 'a skip' : 'a leap';
  return `${name} is ${size} ${steps > 0 ? 'up' : 'down'} from ${noteName(before)}.`;
}

export function lineMiss(score: Score, given: readonly (number | null)[]): string {
  const notes = score.bars.flat().filter(({ pitch }) => pitch !== null);
  const i = notes.findIndex((note, j) => note.midi !== given[j]);
  const note = notes[i];
  if (!note?.pitch) return given.length > notes.length ? 'You played an extra note.' : '';
  const why = movement(note.pitch, notes[i - 1]?.pitch ?? undefined);
  const played = given[i];
  if (played === null || played === undefined) return why;
  const name = pitchClass(played) === pitchClass(note.pitch) ? 'the other ' + noteName(note.pitch) : noteName(midiToPitch(played, KEYS[score.key] < 0 ? 'flats' : 'sharps'));
  return `${why} You played ${name}.`;
}
