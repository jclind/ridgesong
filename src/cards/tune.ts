/** Plays a card's tune, saying when each note that is a stop of its ridge reaches the ear so the card can light it. */
import type { Clock, Sound } from '../core/controller';
import type { ArrangedNote } from '../engine/course';

/** A chord under a tune, the beat it starts on, counted from the first note. */
export interface TuneChord {
  readonly beat: number;
  /** MIDI notes, low to high. */
  readonly notes: readonly number[];
}
export interface CardTune {
  /** Each note as `[midi, beats]`. */
  readonly notes: readonly (readonly [midi: number, beats: number])[];
  /** The notes that are stops of its ridge, as places in `notes` counting from 0. Left out, every note is one. */
  readonly stops?: readonly number[];
  /** Seconds a beat lasts. */
  readonly beat: number;
  readonly chords?: readonly TuneChord[];
  /** The tune arranged, which plays in place of the notes and chords. */
  readonly arranged?: readonly ArrangedNote[];
}

/** How a tune is played, in seconds. */
export interface TuneStyle {
  /** How long each note rings past its length, and the least it ever lasts. */
  readonly over: number;
  readonly least: number;
  /** How long after the last beat the tune counts as over. */
  readonly tail: number;
}

const LEVEL = 0.22;
// A chord is quiet, under the tune, and rolled a little from the bottom.
const CHORD_LEVEL = 0.065;
const ROLL = 0.02;
const CHORD_OVER = 0.6;

export interface PlayTune extends TuneStyle {
  readonly sound: Sound;
  /** Sets a timer the caller can call off, in seconds from now. */
  later(seconds: number, run: () => void): void;
  /** Runs as each note that is a stop reaches the ear, with the stop's place on the ridge. */
  stop(index: number): void;
  end(): void;
}

/** The note of each stop of a tune's ridge, which is what a card draws. */
export function ridgeNotes({ notes, stops }: Pick<CardTune, 'notes' | 'stops'>): readonly number[] {
  return (stops ?? notes.map((_, i) => i)).map((at) => notes[at]?.[0] ?? 0);
}

/** Plays it, and says how many seconds from now it counts as over. */
export function playTune({ notes, stops, beat, chords = [], arranged }: CardTune, { sound, over, least, tail, later, stop, end }: PlayTune): number {
  // Where a sound asked for now starts late, the whole tune is asked for a little ahead, so its
  // first note starts on its moment like the rest. The lights and the end wait as long.
  const ahead = sound.ahead ?? 0;
  const late = sound.latency() + ahead;
  /** Says a note has reached the ear, when it is a stop. */
  const light = (note: number, when: number) => {
    const at = stops ? stops.indexOf(note) : note;
    if (at >= 0) later(late + when, () => stop(at));
  };
  if (arranged) {
    const from = sound.now() + ahead;
    for (const { midi, start, length, level, release, stop: lights } of arranged) {
      sound.note(midi, { when: start, length, level, shape: release === undefined ? 'ring' : { release, at: 1 }, from });
      if (lights !== undefined) light(lights, start);
    }
    const lasts = late + Math.max(0, ...arranged.map(({ start, length }) => start + length)) + tail;
    later(lasts, end);
    return lasts;
  }
  // Counted from one moment only when the tune is asked for ahead. With nothing ahead, each note counts from when it plays, as it always has.
  const from = ahead > 0 ? { from: sound.now() + ahead } : {};
  let beats = 0;
  notes.forEach(([midi, length], i) => {
    const when = beats * beat;
    sound.note(midi, { when, length: Math.max(least, length * beat + over), level: LEVEL, shape: 'ring', ...from });
    light(i, when);
    beats += length;
  });
  chords.forEach((chord, i) => {
    // It rings into the next one, by no more than half its own time, so quick changes don't pile up.
    const own = ((chords[i + 1]?.beat ?? beats) - chord.beat) * beat;
    const length = own + Math.min(CHORD_OVER, own / 2);
    chord.notes.forEach((midi, k) => sound.note(midi, { when: chord.beat * beat + k * ROLL, length, level: CHORD_LEVEL, shape: 'ring', ...from }));
  });
  // The last note is left to ring.
  const lasts = late + beats * beat + tail;
  later(lasts, end);
  return lasts;
}

/** A tune waits this long for sound to start, in ms, then goes on without it. */
const HOLD = 1500;

/** Runs `run` once sound can be heard. A phone can take a moment to start it, and a note asked for before then may never be heard. Call it inside a tap. */
export function onceHeard({ sound, clock, later }: { readonly sound: Sound; readonly clock: Clock; later(seconds: number, run: () => void): void }, run: () => void): void {
  sound.wake();
  const from = clock.elapsed();
  const look = () => {
    if ((sound.awake && sound.now() > 0) || clock.elapsed() - from >= HOLD) run();
    else later(0.03, look);
  };
  look();
}
