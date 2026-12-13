import { chordByNumber, diatonicChord } from './chords';
import type { Chord, ChordNumber, Degree } from './chords';
import type { Key } from './keys';
import { isMidi, pitchClass } from './pitch';
import { nth } from './nth';

export const COMMON_PROGRESSIONS = {
  '1-4-5-1': [1, 4, 5, 1],
  '1-5-6m-4': [1, 5, 6, 4],
  '2m-5-1': [2, 5, 1],
  '1-6m-4-5': [1, 6, 4, 5],
} as const satisfies Record<string, readonly Degree[]>;
export type ProgressionId = keyof typeof COMMON_PROGRESSIONS;
export type MidiRange = readonly [low: number, high: number];
export const PLAYABLE_RANGE: MidiRange = [48, 71];
export interface VoicedChord extends Chord {
  readonly midi: readonly number[];
}

function voicings(chord: Chord, range: MidiRange): number[][] {
  const [low, high] = range;
  if (!isMidi(low) || !isMidi(high) || low > high) throw new Error('Invalid MIDI range');
  const out: number[][] = [];
  for (let bass = low; bass <= high; bass++) {
    const rotation = chord.pitchClasses.indexOf(pitchClass(bass));
    if (rotation < 0) continue;
    const notes = [bass];
    for (let i = 1; i < chord.size; i++) {
      const pc = nth(chord.pitchClasses, (rotation + i) % chord.size);
      const previous = nth(notes, i - 1);
      notes.push(previous + ((pc - pitchClass(previous) + 11) % 12) + 1);
    }
    if (nth(notes, notes.length - 1) <= high) out.push(notes);
  }
  return out;
}

function voice(chord: Chord, range: MidiRange, previous?: readonly number[]): VoicedChord {
  const candidates = voicings(chord, range);
  if (!candidates.length) throw new Error(`Range cannot fit ${chord.name}`);
  const center = (range[0] + range[1]) / 2;
  const score = (notes: readonly number[]) => previous
    ? notes.reduce((sum, note, i) => sum + Math.abs(note - nth(previous, i)), 0)
    : Math.abs(notes.reduce((sum, note) => sum + note, 0) / notes.length - center);
  candidates.sort((a, b) => score(a) - score(b) || nth(a, 0) - nth(b, 0));
  return { ...chord, midi: nth(candidates, 0) };
}

/**
 * The ways a heard chord is spaced, each with its root at the bottom. `low` and `mid` are
 * the three notes stacked close, an octave apart. `wide` has the root, the fifth over it,
 * and the third above that.
 */
export const VOICINGS = ['low', 'mid', 'wide'] as const;
export type Voicing = (typeof VOICINGS)[number];
/** The lowest root of each spacing: the C below middle C, or middle C. */
const ROOT_FROM: Record<Voicing, number> = { low: 48, mid: 60, wide: 48 };

export function isVoicing(value: unknown): value is Voicing {
  return (VOICINGS as readonly unknown[]).includes(value);
}

/** A three-note chord in one of the spacings, its root the lowest note. */
export function voiceRooted(key: Key, number: ChordNumber, voicing: Voicing): VoicedChord {
  const chord = chordByNumber(key, number);
  if (chord.size !== 3) throw new Error(`${number} is not a triad`);
  if (!isVoicing(voicing)) throw new Error(`Unknown voicing: ${String(voicing)}`);
  const [rootClass, thirdClass, fifthClass] = [nth(chord.pitchClasses, 0), nth(chord.pitchClasses, 1), nth(chord.pitchClasses, 2)];
  const root = ROOT_FROM[voicing] + ((rootClass - ROOT_FROM[voicing]) % 12 + 12) % 12;
  const over = (pitch: number) => root + (((pitch - rootClass) % 12) + 12) % 12;
  const [third, fifth] = [over(thirdClass), over(fifthClass)];
  return { ...chord, midi: voicing === 'wide' ? [root, fifth, third + 12] : [root, third, fifth] };
}

export function voiceChord(key: Key, number: ChordNumber, range: MidiRange = PLAYABLE_RANGE): VoicedChord {
  return voice(chordByNumber(key, number), range);
}

/** Minor keys keep these scale degrees and use their natural minor qualities. */
export function realizeProgression(key: Key, progression: ProgressionId, range: MidiRange = PLAYABLE_RANGE): readonly VoicedChord[] {
  if (!Object.hasOwn(COMMON_PROGRESSIONS, progression)) throw new Error('Unknown progression');
  const out: VoicedChord[] = [];
  for (const degree of COMMON_PROGRESSIONS[progression]) {
    out.push(voice(diatonicChord(key, degree), range, out[out.length - 1]?.midi));
  }
  return out;
}

/** Play before listening questions to establish the tonal center. */
export function cadence(key: Key, range: MidiRange = PLAYABLE_RANGE): readonly VoicedChord[] {
  return realizeProgression(key, '1-4-5-1', range);
}
