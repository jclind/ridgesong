import { LETTERS, parseNote, pitchClass, pitchToMidi } from './pitch';
import type { Accidental, Pitch } from './pitch';
import { nth } from './nth';

/** Positive signatures count sharps; negative signatures count flats. */
export const KEYS = { C: 0, G: 1, D: 2, A: 3, E: 4, F: -1, Bb: -2, Eb: -3, Ab: -4, Db: -5, Gb: -6 } as const;
export type MajorKey = keyof typeof KEYS;
export const RELATIVE_MINORS = {
  C: 'Am', G: 'Em', D: 'Bm', A: 'F#m', E: 'C#m', F: 'Dm',
  Bb: 'Gm', Eb: 'Cm', Ab: 'Fm', Db: 'Bbm', Gb: 'Ebm',
} as const satisfies Record<MajorKey, string>;
export type MinorKey = (typeof RELATIVE_MINORS)[MajorKey];
export type Key = MajorKey | MinorKey;
export const MAJOR_KEYS = Object.freeze(Object.keys(KEYS) as MajorKey[]);
export const MINOR_KEYS = Object.freeze(Object.values(RELATIVE_MINORS));
export const ALL_KEYS: readonly Key[] = Object.freeze([...MAJOR_KEYS, ...MINOR_KEYS]);

export function isKey(value: string): value is Key {
  return ALL_KEYS.some((key) => key === value);
}

export function keySignature(key: Key): number {
  if (!isKey(key)) throw new Error(`Unknown key: ${key}`);
  if (key in KEYS) return KEYS[key as MajorKey];
  const major = MAJOR_KEYS.find((item) => RELATIVE_MINORS[item] === key);
  if (!major) throw new Error(`Unknown key: ${key}`);
  return KEYS[major];
}

export function relativeMinor(key: MajorKey): MinorKey {
  if (!MAJOR_KEYS.includes(key)) throw new Error(`Unknown major key: ${key}`);
  return RELATIVE_MINORS[key];
}

/** Natural minor shares the signature of its relative major. */
export function scale(key: Key): readonly Pitch[] {
  if (!isKey(key)) throw new Error(`Unknown key: ${key}`);
  const minor = key.endsWith('m');
  const tonic = parseNote(minor ? key.slice(0, -1) : key);
  const start = LETTERS.indexOf(tonic.letter);
  const steps = minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
  return steps.map((step, index) => {
    const letter = nth(LETTERS, (start + index) % 7);
    let accidental = pitchClass(pitchClass(tonic) + step - pitchClass({ letter, accidental: 0 }));
    if (accidental > 6) accidental -= 12;
    return { letter, accidental: accidental as Accidental };
  });
}

/** Zero based scale position; 7 is the tonic above, -1 is the note below. */
export function scalePitch(key: Key, position: number, octave: number): Pitch & { readonly octave: number; readonly midi: number } {
  if (!Number.isInteger(position)) throw new Error('Scale position must be an integer');
  const notes = scale(key);
  const pitch = nth(notes, ((position % 7) + 7) % 7);
  const actualOctave = octave + Math.floor((LETTERS.indexOf(nth(notes, 0).letter) + position) / 7);
  return { ...pitch, octave: actualOctave, midi: pitchToMidi(pitch, actualOctave) };
}
