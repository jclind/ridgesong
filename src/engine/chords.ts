import { scale } from './keys';
import type { Key } from './keys';
import { isMidi, noteName, pitchClass } from './pitch';
import type { Pitch } from './pitch';
import { nth } from './nth';

export type Degree = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type ChordSize = 3 | 4;
export const DEGREES: readonly Degree[] = [1, 2, 3, 4, 5, 6, 7];
const MAJOR_TRIADS = ['1', '2m', '3m', '4', '5', '6m', '7dim'] as const;
const MINOR_TRIADS = ['1m', '2dim', '3', '4m', '5m', '6', '7'] as const;
const MAJOR_SEVENTHS = ['1-maj7', '2-m7', '3-m7', '4-maj7', '5-7', '6-m7', '7-m7b5'] as const;
const MINOR_SEVENTHS = ['1-m7', '2-m7b5', '3-maj7', '4-m7', '5-m7', '6-maj7', '7-7'] as const;
export type ChordNumber = (typeof MAJOR_TRIADS | typeof MINOR_TRIADS | typeof MAJOR_SEVENTHS | typeof MINOR_SEVENTHS)[number];
export interface Chord {
  readonly key: Key;
  readonly degree: Degree;
  readonly size: ChordSize;
  readonly number: ChordNumber;
  readonly name: string;
  readonly pitches: readonly Pitch[];
  readonly pitchClasses: readonly number[];
}

/** Degrees are one based. Spellings stack alternate scale letters. */
export function diatonicChord(key: Key, degree: Degree, size: ChordSize = 3): Chord {
  if (!DEGREES.includes(degree) || (size !== 3 && size !== 4)) throw new Error('Invalid chord degree or size');
  const notes = scale(key);
  const minor = key.endsWith('m');
  const numbers = size === 3 ? (minor ? MINOR_TRIADS : MAJOR_TRIADS) : (minor ? MINOR_SEVENTHS : MAJOR_SEVENTHS);
  const number = nth(numbers, degree - 1);
  const pitches = Array.from({ length: size }, (_, i) => nth(notes, (degree - 1 + 2 * i) % 7));
  const quality = size === 3 ? number.slice(1) : number.slice(2);
  return { key, degree, size, number, name: noteName(nth(pitches, 0)) + quality, pitches, pitchClasses: pitches.map(pitchClass) };
}

export function diatonicChords(key: Key, size: ChordSize = 3): readonly Chord[] {
  return DEGREES.map((degree) => diatonicChord(key, degree, size));
}

export function chordByNumber(key: Key, number: ChordNumber): Chord {
  const chord = diatonicChords(key, number.includes('-') ? 4 : 3).find((item) => item.number === number);
  if (!chord) throw new Error(`Chord ${number} is not diatonic in ${key}`);
  return chord;
}

/** Exact pitch class set, ignoring order, octaves, inversions and doubled notes. */
export function identifyChord(notes: readonly number[], key: Key): ChordNumber | null {
  if (!notes.length || !notes.every(isMidi)) return null;
  const got = new Set(notes.map(pitchClass));
  if (got.size !== 3 && got.size !== 4) return null;
  return diatonicChords(key, got.size).find((chord) => chord.pitchClasses.every((pc) => got.has(pc)))?.number ?? null;
}
