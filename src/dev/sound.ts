/**
 * The sound door of the dev tools: single voices, called by hand or by a check that
 * compares them with the designs sample by sample. The app's screens never need a voice
 * alone, so `ctx.sound` has no way to ask for one.
 *
 *   ridgesongSound.sound.cues.right()       a cue, as a screen would ask for it
 *   ridgesongSound.voices.marimba(84)       one voice
 *   await ridgesongSound.ready              true once the piano has loaded
 *   ridgesongSound.engine.log()             what happened to the audio context
 */
import type { Sound } from '../core/controller';
import type { SoundEngine } from '../sound/engine';
import { block, glass, marimba, synth, tick, whoosh } from '../sound/voices';

export interface SoundDev {
  readonly engine: SoundEngine;
  readonly sound: Sound;
  /** Resolves true when the piano has loaded, false when the synth is staying. */
  readonly ready: Promise<boolean>;
  /** Each takes `at`, seconds from now, where the voice takes a time. */
  readonly voices: {
    marimba(midi: number, at?: number, level?: number, length?: number): void;
    glass(midi: number, at?: number, level?: number, ring?: number): void;
    block(at?: number, level?: number, frequency?: number): void;
    tick(at?: number, level?: number, frequency?: number): void;
    whoosh(at: number, length: number, level?: number, from?: number, to?: number, floor?: number, peakAt?: number): void;
    synth(midi: number, at?: number, length?: number, level?: number): void;
  };
}

declare global {
  interface Window {
    ridgesongSound?: SoundDev;
  }
}

export function installSoundDev(win: Window, engine: SoundEngine, ready: Promise<boolean>): SoundDev {
  const bench = engine.bench();
  const tools: SoundDev = {
    engine,
    sound: bench.sound,
    ready,
    voices: {
      marimba: (midi, at = 0, level, length) => bench.play((rig, now) => marimba(rig, midi, now + at, level, length)),
      glass: (midi, at = 0, level, ring) => bench.play((rig, now) => glass(rig, midi, now + at, level, ring)),
      block: (at = 0, level, frequency) => bench.play((rig, now) => block(rig, now + at, level, frequency)),
      tick: (at = 0, level, frequency) => bench.play((rig, now) => tick(rig, now + at, level, frequency)),
      whoosh: (at, length, level, from, to, floor, peakAt) => bench.play((rig, now) => whoosh(rig, now + at, length, level, from, to, floor, peakAt)),
      synth: (midi, at = 0, length, level) => bench.play((rig, now) => synth(rig, midi, now + at, length, level)),
    },
  };
  win.ridgesongSound = tools;
  return tools;
}
