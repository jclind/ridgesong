import { expect, it } from 'vitest';
import { ALL_KEYS, COMMON_PROGRESSIONS, cadence, diatonicChord, identifyChord, realizeProgression, voiceChord } from '../../src/engine';
import type { MidiRange, ProgressionId } from '../../src/engine';
import { nth } from '../../src/engine/nth';

const ids = Object.keys(COMMON_PROGRESSIONS) as ProgressionId[];
it('includes the four requested progressions by number', () => {
  expect(ids).toEqual(['1-4-5-1', '1-5-6m-4', '2m-5-1', '1-6m-4-5']);
});
it.each(ALL_KEYS.flatMap((key) => ids.map((id) => ({ key, id }))))('voices $id in $key within C3 to B4', ({ key, id }) => {
  const voiced = realizeProgression(key, id);
  expect(voiced.map((chord) => chord.degree)).toEqual(COMMON_PROGRESSIONS[id]);
  for (const chord of voiced) {
    expect(chord.midi).toHaveLength(3);
    expect(chord.midi.every((midi) => Number.isInteger(midi) && midi >= 48 && midi <= 71)).toBe(true);
    expect(chord.midi).toEqual([...chord.midi].sort((a, b) => a - b));
    expect(nth(chord.midi, 2) - nth(chord.midi, 0)).toBeLessThan(12);
    expect(identifyChord(chord.midi, key)).toBe(diatonicChord(key, chord.degree).number);
  }
  expect(realizeProgression(key, id)).toEqual(voiced);
});
it.each(ALL_KEYS)('sets %s with a 1-4-5-1 cadence', (key) => {
  expect(cadence(key)).toEqual(realizeProgression(key, '1-4-5-1'));
  expect(cadence(key).at(-1)?.degree).toBe(1);
});
it('uses the native minor chord qualities on the requested degrees', () => {
  expect(realizeProgression('Am', '1-5-6m-4').map((chord) => chord.number)).toEqual(['1m', '5m', '6', '4m']);
});
it('voices sevenths and honors a custom range', () => {
  const chord = voiceChord('Db', '5-7', [60, 83]);
  expect(chord.midi.every((midi) => midi >= 60 && midi <= 83)).toBe(true);
  expect(identifyChord(chord.midi, 'Db')).toBe('5-7');
});
it.each([[60, 61], [70, 60], [-1, 71], [48, 128], [48.5, 71]] as MidiRange[])('rejects impossible or invalid range %j', (low, high) => {
  expect(() => cadence('C', [low, high])).toThrow();
});
it('rejects an unknown progression', () => {
  expect(() => realizeProgression('C', 'toString' as ProgressionId)).toThrow();
});
