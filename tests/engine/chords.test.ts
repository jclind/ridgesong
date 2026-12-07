import { expect, it } from 'vitest';
import { ALL_KEYS, DEGREES, chordByNumber, diatonicChord, diatonicChords, identifyChord, noteName, pitchClass, parseNote } from '../../src/engine';
import type { ChordNumber, ChordSize, Degree, MajorKey } from '../../src/engine';
import { nth } from '../../src/engine/nth';

// Hand checked root, third and fifth for every degree in every supported major key.
const TRIADS: Record<MajorKey, readonly string[]> = {
  C: ['C E G', 'D F A', 'E G B', 'F A C', 'G B D', 'A C E', 'B D F'],
  G: ['G B D', 'A C E', 'B D F#', 'C E G', 'D F# A', 'E G B', 'F# A C'],
  D: ['D F# A', 'E G B', 'F# A C#', 'G B D', 'A C# E', 'B D F#', 'C# E G'],
  A: ['A C# E', 'B D F#', 'C# E G#', 'D F# A', 'E G# B', 'F# A C#', 'G# B D'],
  E: ['E G# B', 'F# A C#', 'G# B D#', 'A C# E', 'B D# F#', 'C# E G#', 'D# F# A'],
  F: ['F A C', 'G Bb D', 'A C E', 'Bb D F', 'C E G', 'D F A', 'E G Bb'],
  Bb: ['Bb D F', 'C Eb G', 'D F A', 'Eb G Bb', 'F A C', 'G Bb D', 'A C Eb'],
  Eb: ['Eb G Bb', 'F Ab C', 'G Bb D', 'Ab C Eb', 'Bb D F', 'C Eb G', 'D F Ab'],
  Ab: ['Ab C Eb', 'Bb Db F', 'C Eb G', 'Db F Ab', 'Eb G Bb', 'F Ab C', 'G Bb Db'],
  Db: ['Db F Ab', 'Eb Gb Bb', 'F Ab C', 'Gb Bb Db', 'Ab C Eb', 'Bb Db F', 'C Eb Gb'],
  Gb: ['Gb Bb Db', 'Ab Cb Eb', 'Bb Db F', 'Cb Eb Gb', 'Db F Ab', 'Eb Gb Bb', 'F Ab Cb'],
};
const cases = (Object.entries(TRIADS) as [MajorKey, readonly string[]][]).flatMap(([key, chords]) =>
  chords.map((expected, index) => ({ key, degree: (index + 1) as Degree, expected })));
it.each(cases)('spells $key degree $degree as $expected', ({ key, degree, expected }) => {
  expect(diatonicChord(key, degree).pitches.map(noteName).join(' ')).toBe(expected);
});

const MAJOR_SHAPES = [[0, 4, 7, 11], [0, 3, 7, 10], [0, 3, 7, 10], [0, 4, 7, 11], [0, 4, 7, 10], [0, 3, 7, 10], [0, 3, 6, 10]];
const MINOR_SHAPES = [[0, 3, 7, 10], [0, 3, 6, 10], [0, 4, 7, 11], [0, 3, 7, 10], [0, 3, 7, 10], [0, 4, 7, 11], [0, 4, 7, 10]];
it.each(ALL_KEYS)('has the expected triad and seventh qualities in %s', (key) => {
  const shapes = key.endsWith('m') ? MINOR_SHAPES : MAJOR_SHAPES;
  for (const size of [3, 4] as const) for (const degree of DEGREES) {
    const chord = diatonicChord(key, degree, size);
    expect(chord.pitchClasses.map((pc) => pitchClass(pc - nth(chord.pitchClasses, 0)))).toEqual(nth(shapes, degree - 1).slice(0, size));
    expect(chordByNumber(key, chord.number)).toEqual(chord);
  }
});
it('uses explicit number names and conventional letter chord names', () => {
  expect(diatonicChords('C').map((chord) => chord.number)).toEqual(['1', '2m', '3m', '4', '5', '6m', '7dim']);
  expect(diatonicChords('C', 4).map((chord) => chord.number)).toEqual(['1-maj7', '2-m7', '3-m7', '4-maj7', '5-7', '6-m7', '7-m7b5']);
  expect(diatonicChords('Am').map((chord) => chord.number)).toEqual(['1m', '2dim', '3', '4m', '5m', '6', '7']);
  expect(diatonicChords('Am', 4).map((chord) => chord.number)).toEqual(['1-m7', '2-m7b5', '3-maj7', '4-m7', '5-m7', '6-maj7', '7-7']);
  expect(diatonicChord('Db', 5, 4).name).toBe('Ab7');
  expect(diatonicChord('C', 7, 4).name).toBe('Bm7b5');
});

const identificationCases = ALL_KEYS.flatMap((key) => ([3, 4] as const).flatMap((size) => DEGREES.map((degree) => ({ key, size, degree }))));
it.each(identificationCases)('identifies $key degree $degree size $size in all inversions and octaves', ({ key, size, degree }) => {
  const chord = diatonicChord(key, degree, size);
  for (let rotation = 0; rotation < size; rotation++) {
    const pcs = [...chord.pitchClasses.slice(rotation), ...chord.pitchClasses.slice(0, rotation)];
    for (const octave of [0, 24, 48, 72]) {
      const notes = pcs.map((pc, i) => pc + octave + i * 12);
      expect(identifyChord(notes, key)).toBe(chord.number);
      expect(identifyChord([...notes].reverse(), key)).toBe(chord.number);
      expect(identifyChord([...notes, nth(notes, 0) + 12], key)).toBe(chord.number);
    }
  }
});
it.each([[], [60, 64], [60, 64, 67, 70], [60, 61, 64, 67], [60, 64, 68], [60, 64, 67, 69, 71], [60, 64, 127.5], [-12, 4, 7]].map((notes) => ({ notes })))('rejects unknown or invalid chord $notes', ({ notes }) => {
  expect(identifyChord(notes, 'C')).toBeNull();
});
it('rejects unavailable chord numbers, degrees and sizes', () => {
  expect(() => chordByNumber('C', '2' as ChordNumber)).toThrow();
  expect(() => diatonicChord('C', 0 as Degree)).toThrow();
  expect(() => diatonicChord('C', 1, 5 as ChordSize)).toThrow();
});

it('preserves the applicable music facts from the source theory tests', () => {
  const pcs = (names: string) => names.split(' ').map((name) => pitchClass(parseNote(name))).sort((a, b) => a - b);
  const facts: [MajorKey, Degree, ChordSize, string][] = [
    ['Eb', 1, 3, 'Eb G Bb'], ['Gb', 1, 3, 'Gb Bb Db'], ['Ab', 4, 3, 'Db F Ab'],
    ['Db', 5, 3, 'Ab C Eb'], ['Eb', 6, 3, 'C Eb G'], ['Db', 2, 3, 'Eb Gb Bb'],
    ['Ab', 6, 3, 'F Ab C'], ['Db', 1, 4, 'Db F Ab C'], ['Db', 5, 4, 'Ab C Eb Gb'],
    ['Db', 2, 4, 'Eb Gb Bb Db'], ['Ab', 2, 4, 'Bb Db F Ab'],
    ['Ab', 5, 4, 'Eb G Bb Db'], ['Ab', 1, 4, 'Ab C Eb G'],
  ];
  for (const [key, degree, size, expected] of facts) {
    expect([...diatonicChord(key, degree, size).pitchClasses].sort((a, b) => a - b)).toEqual(pcs(expected));
  }
});
