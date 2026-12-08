import { describe, expect, it } from 'vitest';
import { isMidi, midiToPitch, noteName, parseNote, pitchClass, pitchToMidi } from '../../src/engine';

describe('pitch spelling and MIDI', () => {
  it.each(['C', 'Bb', 'F#', 'Cb', 'B#', 'Ebb', 'F##'])('round trips ASCII spelling %s', (name) => {
    expect(noteName(parseNote(name))).toBe(name);
  });
  it('distinguishes spelling from pitch class', () => {
    expect(parseNote('Bb')).toEqual({ letter: 'B', accidental: -1 });
    expect(pitchClass(parseNote('Bb'))).toBe(10);
    expect(pitchClass(parseNote('A#'))).toBe(10);
    expect(pitchClass(-1)).toBe(11);
    expect(pitchClass(-25)).toBe(11);
    expect(pitchClass(parseNote('Cb'))).toBe(11);
    expect(pitchClass(parseNote('B#'))).toBe(0);
  });
  it('uses scientific octaves, including enharmonic octave crossings', () => {
    expect(pitchToMidi(parseNote('C'), 4)).toBe(60);
    expect(pitchToMidi(parseNote('G'), 4)).toBe(67);
    expect(pitchToMidi(parseNote('F'), 3)).toBe(53);
    expect(pitchToMidi(parseNote('Bb'), 4)).toBe(70);
    expect(pitchToMidi(parseNote('Gb'), 2)).toBe(42);
    expect(pitchToMidi(parseNote('B#'), 3)).toBe(60);
    expect(pitchToMidi(parseNote('Cb'), 4)).toBe(59);
  });
  it.each(['sharps', 'flats'] as const)('round trips all 128 MIDI notes with %s', (preference) => {
    for (let midi = 0; midi <= 127; midi++) {
      const pitch = midiToPitch(midi, preference);
      expect(pitchToMidi(pitch, pitch.octave)).toBe(midi);
    }
  });
  it.each(['H', 'bb', 'B♭', 'F♯', 'C4', ' C', 'C###', ''])('rejects invalid spelling %j', (name) => {
    expect(() => parseNote(name)).toThrow();
  });
  it.each([-1, 128, 60.5, NaN, Infinity])('rejects invalid MIDI %s', (midi) => {
    expect(isMidi(midi)).toBe(false);
    expect(() => midiToPitch(midi)).toThrow();
  });
  it('rejects fractional semitones, octaves and out of range pitches', () => {
    expect(() => pitchClass(0.5)).toThrow();
    expect(() => pitchToMidi(parseNote('C'), 4.5)).toThrow();
    expect(() => pitchToMidi(parseNote('C'), 10)).toThrow();
  });
});
