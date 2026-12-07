import { nth } from './nth';

export const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
export type Letter = (typeof LETTERS)[number];
export type Accidental = -2 | -1 | 0 | 1 | 2;
export interface Pitch {
  readonly letter: Letter;
  readonly accidental: Accidental;
}

const SEMITONES: Record<Letter, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const ACCIDENTALS = { '-2': 'bb', '-1': 'b', 0: '', 1: '#', 2: '##' } as const;

export function parseNote(name: string): Pitch {
  const match = /^([A-G])(bb|b|##|#)?$/.exec(name);
  if (!match) throw new Error(`Invalid note: ${name}`);
  const suffix = match[2] ?? '';
  const accidental = (suffix.startsWith('b') ? -suffix.length : suffix.length) as Accidental;
  return { letter: match[1] as Letter, accidental };
}

export function noteName(pitch: Pitch): string {
  return pitch.letter + ACCIDENTALS[pitch.accidental];
}

/** Numeric inputs are integer semitone values, normalized even below zero. */
export function pitchClass(pitch: Pitch | number): number {
  const value = typeof pitch === 'number' ? pitch : SEMITONES[pitch.letter] + pitch.accidental;
  if (!Number.isInteger(value)) throw new Error('Pitch must be an integer semitone');
  return ((value % 12) + 12) % 12;
}

export function isMidi(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= 127;
}

/** Scientific pitch notation: C4 is 60. B#3 and Cb4 cross octave boundaries. */
export function pitchToMidi(pitch: Pitch, octave: number): number {
  const midi = 12 * (octave + 1) + SEMITONES[pitch.letter] + pitch.accidental;
  if (!Number.isInteger(octave) || !isMidi(midi)) throw new Error('Pitch is outside the MIDI range');
  return midi;
}

export function midiToPitch(midi: number, preference: 'sharps' | 'flats' = 'sharps'): Pitch & { readonly octave: number } {
  if (!isMidi(midi)) throw new Error('Invalid MIDI note');
  const names = preference === 'sharps'
    ? ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
    : ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  return { ...parseNote(nth(names, pitchClass(midi))), octave: Math.floor(midi / 12) - 1 };
}
