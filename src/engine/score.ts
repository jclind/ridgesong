/**
 * A score spells every note, including the ones covered by its key signature.
 * A t after the length is reserved for a tie. This reader rejects ties for now.
 */
import { MAJOR_KEYS } from './keys';
import type { MajorKey } from './keys';
import { LETTERS, noteName, parseNote, pitchToMidi } from './pitch';
import type { Pitch } from './pitch';

export const LENGTHS = { w: 4, hd: 3, h: 2, qd: 1.5, q: 1, e: 0.5 } as const;
export type LengthName = keyof typeof LENGTHS;
export type Meter = '4-4' | '3-4' | 'free';
export type WrittenPitch = Pitch & { readonly octave: number };
export { noteName as noteText };

export interface ScoreNote {
  readonly pitch: WrittenPitch | null;
  readonly midi: number | null;
  readonly beats: number;
}

interface Chord {
  readonly beat: number;
  readonly name: string;
}

export interface Score {
  readonly clef: 'treble';
  readonly key: MajorKey;
  readonly meter: Meter;
  readonly bars: readonly (readonly ScoreNote[])[];
  readonly chords?: readonly (readonly Chord[])[];
}

export function parseWritten(text: string): WrittenPitch {
  if (!/^[A-G][#b]?\d$/.test(text)) throw new Error('A written note needs a name and an octave.');
  const pitch = { ...parseNote(text.slice(0, -1)), octave: Number(text.slice(-1)) };
  pitchToMidi(pitch, pitch.octave);
  return pitch;
}

/** The sharp or flat changes the sound but leaves the note on the same line or space. */
export function staffPosition(pitch: WrittenPitch): number {
  return (pitch.octave - 4) * 7 + LETTERS.indexOf(pitch.letter);
}

export interface WrittenNote extends ScoreNote {
  /** Bar and place in the whole line count from zero. Rests take a place too. */
  readonly bar: number;
  readonly place: number;
  readonly beat: number;
  readonly start: number;
}

export function writtenNotes(score: Score): readonly WrittenNote[] {
  let start = 0;
  let place = 0;
  return score.bars.flatMap((notes, bar) => {
    let beat = 1;
    return notes.map((note) => {
      const written = { ...note, bar, beat, start, place: place++ };
      beat += note.beats;
      start += note.beats;
      return written;
    });
  });
}

const LENGTH_NAME = new Map<number, string>(Object.entries(LENGTHS).map(([name, beats]) => [beats, name]));
const CHORD = /^[A-G][#b]?[m7]?$/;

function chordText(chords: readonly Chord[], beats: number): string {
  if (!chords.length) return 'x';
  let previous = 0;
  return chords.map(({ name, beat }) => {
    if (!CHORD.test(name) || !Number.isInteger(beat) || beat <= previous || beat > beats) throw new Error('Chords need names and beats in order inside the bar.');
    previous = beat;
    return chords.length === 1 && beat === 1 ? name : `${name}-${beat}`;
  }).join('.');
}

/** Check the score here too, so a hand-written question cannot ask for notes its ID won't play. */
export function scoreParts(score: Score): readonly string[] {
  const { clef, key, meter, bars, chords } = score;
  if (clef !== 'treble' || !MAJOR_KEYS.includes(key) || !['4-4', '3-4', 'free'].includes(meter)) throw new Error('The line needs a known clef, key and meter.');
  if (meter === 'free' && bars.length !== 1) throw new Error('A line without a meter has one group of notes.');
  if (chords && chords.length !== bars.length) throw new Error('Give each bar its own list of chords.');
  let sounded = false;
  const changes: string[] = [];
  const notes = bars.map((bar, index) => {
    const total = bar.reduce((sum, note) => sum + note.beats, 0);
    if (meter !== 'free' && total !== Number(meter[0])) throw new Error('The lengths must fill each bar exactly.');
    if (chords) changes.push(chordText(chords[index] ?? [], total));
    return bar.map(({ pitch, midi, beats }) => {
      const length = LENGTH_NAME.get(beats);
      if (!length) throw new Error('The line has an unknown note length.');
      if (pitch === null && midi === null) return 'r' + length;
      if (!pitch || pitch.octave < 0 || Math.abs(pitch.accidental) > 1 || pitchToMidi(pitch, pitch.octave) !== midi) throw new Error('A written note must match its MIDI number.');
      sounded = true;
      return noteName(pitch) + pitch.octave + length;
    }).join('.');
  }).join('_');
  if (!sounded) throw new Error('The line needs at least one note to play.');
  return [clef, key, meter, notes, ...(changes.some((bar) => bar !== 'x') ? [changes.join('_')] : [])];
}

function readNote(text: string): ScoreNote {
  const match = /^(r|[A-G][#b]?\d)(w|hd|h|qd|q|e)$/.exec(text);
  if (!match) throw new Error('The line has an unknown note.');
  const pitch = match[1] === 'r' ? null : parseWritten(match[1] as string);
  return { pitch, midi: pitch ? pitchToMidi(pitch, pitch.octave) : null, beats: LENGTHS[match[2] as LengthName] };
}

function readChords(bar: string): readonly Chord[] {
  return bar === 'x' ? [] : bar.split('.').map((text) => {
    const [name = '', beat = '1'] = text.split('-');
    return { name, beat: Number(beat) };
  });
}

export function scoreFrom(parts: readonly string[]): Score | null {
  try {
    const [clef, key, meter, notes, changes] = parts;
    if (clef !== 'treble' || !notes || (meter !== 'free' && meter !== '4-4' && meter !== '3-4')) return null;
    const bars = notes.split('_').map((bar) => bar.split('.').map(readNote));
    const score: Score = { clef, key: key as MajorKey, meter, bars, ...(changes === undefined ? {} : { chords: changes.split('_').map(readChords) }) };
    const canonical = scoreParts(score);
    return canonical.length === parts.length && canonical.every((part, i) => parts[i] === part) ? score : null;
  } catch {
    return null;
  }
}
