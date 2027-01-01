/**
 * A real piano as a way to answer: what its messages mean, with no page and no device in it.
 * `web.ts` listens in a browser, and `src/native` in the iOS app. Both hand their messages to
 * `createPiano`, and a screen hears the keys through `ctx.piano`.
 */
import type { Piano, PianoListener } from '../core/controller';

/** One thing a piano said: a key down or up, or the sustain pedal down or up. */
export type PianoMessage = { readonly key: number; readonly down: boolean } | { readonly pedal: boolean };

const SUSTAIN = 64;
/** Channel 10, counted from 0. By MIDI's custom it is drums, which a keyboard's pads play. */
const DRUMS = 9;

/** True for the second input some keyboards show, which carries their buttons to music software and no keys. */
export const isControls = (name: string): boolean => /InControl|\bDAW\b/i.test(name);

/** Reads one MIDI message. Anything that is no key and no sustain pedal is `null`. A key down with no strength is a key up, as many keyboards send it. */
export function readMidi(data: ArrayLike<number>): PianoMessage | null {
  const [status, first, second] = [data[0], data[1], data[2]];
  if (status === undefined || first === undefined || second === undefined) return null;
  const kind = status & 0xf0;
  if (kind < 0xf0 && (status & 0x0f) === DRUMS) return null;
  if (kind === 0x90) return { key: first, down: second > 0 };
  if (kind === 0x80) return { key: first, down: false };
  if (kind === 0xb0 && first === SUSTAIN) return { pedal: second >= 64 };
  return null;
}

export interface PianoInput {
  readonly piano: Piano;
  /** One message from the instrument. */
  hear(message: PianoMessage): void;
  /** The instrument went away, so no key is down. */
  forget(): void;
  /** Turns the app's own sound for each key on or off. */
  setSounds(on: boolean): void;
}

/** `sounds` says whether the app plays each key, for a keyboard that makes no sound of its own. */
export function createPiano(sounds: boolean): PianoInput {
  const held: number[] = [];
  const listeners = new Set<PianoListener>();
  let pedal = false;
  let sounding = sounds;
  return {
    piano: {
      get sounds() {
        return sounding;
      },
      listen(listener, signal) {
        if (signal.aborted) return;
        listeners.add(listener);
        signal.addEventListener('abort', () => listeners.delete(listener), { once: true });
      },
    },
    hear(message) {
      if ('pedal' in message) {
        if (message.pedal && !pedal) for (const listener of [...listeners]) listener.pedal();
        pedal = message.pedal;
        return;
      }
      const at = held.indexOf(message.key);
      if (message.down) {
        if (at < 0) held.push(message.key);
        for (const listener of [...listeners]) listener.down(message.key, [...held]);
      } else if (at >= 0) {
        held.splice(at, 1);
        if (held.length === 0) for (const listener of [...listeners]) listener.lifted();
      }
    },
    setSounds(on) {
      sounding = on;
    },
    forget() {
      held.length = 0;
      pedal = false;
    },
  };
}
