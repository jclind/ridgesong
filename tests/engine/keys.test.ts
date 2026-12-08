import { expect, it } from 'vitest';
import { ALL_KEYS, KEYS, MAJOR_KEYS, MINOR_KEYS, isKey, keySignature, noteName, relativeMinor, scale, scalePitch } from '../../src/engine';
import type { Key, MajorKey } from '../../src/engine';

// Written independently of the scale implementation.
const SCALES: Record<Key, string> = {
  C: 'C D E F G A B', G: 'G A B C D E F#', D: 'D E F# G A B C#',
  A: 'A B C# D E F# G#', E: 'E F# G# A B C# D#', F: 'F G A Bb C D E',
  Bb: 'Bb C D Eb F G A', Eb: 'Eb F G Ab Bb C D', Ab: 'Ab Bb C Db Eb F G',
  Db: 'Db Eb F Gb Ab Bb C', Gb: 'Gb Ab Bb Cb Db Eb F',
  Am: 'A B C D E F G', Em: 'E F# G A B C D', Bm: 'B C# D E F# G A',
  'F#m': 'F# G# A B C# D E', 'C#m': 'C# D# E F# G# A B', Dm: 'D E F G A Bb C',
  Gm: 'G A Bb C D Eb F', Cm: 'C D Eb F G Ab Bb', Fm: 'F G Ab Bb C Db Eb',
  Bbm: 'Bb C Db Eb F Gb Ab', Ebm: 'Eb F Gb Ab Bb Cb Db',
};

it.each(ALL_KEYS)('spells the full %s scale with seven distinct letters', (key) => {
  expect(scale(key).map(noteName).join(' ')).toBe(SCALES[key]);
  expect(new Set(scale(key).map((pitch) => pitch.letter)).size).toBe(7);
});
it.each(MAJOR_KEYS)('%s and its relative minor share a signature and pitch spellings', (key) => {
  const minor = relativeMinor(key);
  const majorNotes = scale(key).map(noteName);
  expect(scale(minor).map(noteName)).toEqual([...majorNotes.slice(5), ...majorNotes.slice(0, 5)]);
  expect(keySignature(minor)).toBe(KEYS[key]);
  expect(keySignature(key)).toBe(KEYS[key]);
});
it('supports exactly the requested keys', () => {
  expect(MAJOR_KEYS).toEqual(['C', 'G', 'D', 'A', 'E', 'F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb']);
  expect(MINOR_KEYS).toEqual(['Am', 'Em', 'Bm', 'F#m', 'C#m', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm']);
  expect(isKey('B')).toBe(false);
  expect(isKey('toString')).toBe(false);
  expect(() => scale('B' as Key)).toThrow();
  expect(() => keySignature('toString' as Key)).toThrow();
  expect(() => relativeMinor('B' as MajorKey)).toThrow();
});
it('counts scale positions across C and below the tonic', () => {
  expect(scalePitch('C', 7, 4)).toMatchObject({ letter: 'C', octave: 5, midi: 72 });
  expect(scalePitch('C', -1, 4)).toMatchObject({ letter: 'B', octave: 3, midi: 59 });
  expect(scalePitch('Bb', 1, 4)).toMatchObject({ letter: 'C', octave: 5, midi: 72 });
  expect(scalePitch('Gb', 3, 4)).toMatchObject({ letter: 'C', accidental: -1, octave: 5, midi: 71 });
  expect(() => scalePitch('C', 0.5, 4)).toThrow();
});
