/**
 * What the iOS app adds to the page: saved progress mirrored to the app's own files,
 * haptics played on Core Haptics, a sound player of the app's own, the daily reminder,
 * the system's Sign in with Apple sheet, and a piano plugged into the phone. The entry loads this only inside the app, so the
 * site never downloads it. The six plugins are Swift in `ios/App/App`.
 */
import { registerPlugin } from '@capacitor/core';
import type { AppleProof } from '../account/apple-app';
import { AccountError } from '../core/account';
import type { Haptics, HapticTiming, Piano } from '../core/controller';
import { createPiano, readMidi } from '../piano';
import type { AppFiles } from '../store';
import { partsFor } from './haptics';
import type { HapticPart } from './haptics';
import type { ReminderPlugin } from './reminders';

export { appReminders } from './reminders';

interface RidgeStorePlugin {
  read(options: { key: string }): Promise<{ text: string | null }>;
  write(options: { key: string; text: string }): Promise<void>;
  keys(options: { prefix: string }): Promise<{ keys: string[] }>;
  remove(options: { key: string }): Promise<void>;
}

interface RidgeHapticsPlugin {
  play(options: { events: HapticPart['events']; curve: NonNullable<HapticPart['curve']>; sharp: NonNullable<HapticPart['sharp']>; delay: number }): Promise<unknown>;
  stop(): Promise<void>;
}

/** The app's sound player, called as the page's sound engine calls it (`NativePlayer` in `src/sound/player.ts`). */
interface RidgeAudioPlugin {
  load(options: { samples: readonly { anchor: number; path: string }[] }): Promise<unknown>;
  note(options: { midi: number; length: number; amp: number; at: number; release: number; start: number; owner: string }): Promise<unknown>;
  clip(options: { key: string; pcm: string; channels: number; start: number; owner: string; plays: boolean }): Promise<unknown>;
  play(options: { key: string; start: number; owner: string }): Promise<{ missing?: boolean }>;
  hush(options: { owner: string }): Promise<unknown>;
  info(): Promise<Record<string, unknown>>;
  clock(): Promise<{ now: number }>;
  wake(): Promise<{ running?: boolean }>;
  addListener(event: 'change', listener: (facts: { latency?: number }) => void): Promise<unknown>;
}

/** The sheet takes nothing: no scopes, so Apple hands over no name and no email. It hands back the three things below and no more. */
interface RidgeApplePlugin {
  signIn(): Promise<{ identityToken?: unknown; nonce?: unknown; authorizationCode?: unknown }>;
}

const RidgeStore = registerPlugin<RidgeStorePlugin>('RidgeStore');
const RidgeHaptics = registerPlugin<RidgeHapticsPlugin>('RidgeHaptics');
const RidgeAudio = registerPlugin<RidgeAudioPlugin>('RidgeAudio');
/** The daily reminder's plugin. Its calls are the plugin's own, so it is handed over as it is. */
export const reminderPlugin = registerPlugin<ReminderPlugin>('RidgeReminders');

/** The app's sound player, through the RidgeAudio plugin. */
export const appPlayer = {
  load: (samples: readonly { anchor: number; path: string }[]) => RidgeAudio.load({ samples }),
  note: (options: Parameters<RidgeAudioPlugin['note']>[0]) => RidgeAudio.note(options),
  clip: (options: Parameters<RidgeAudioPlugin['clip']>[0]) => RidgeAudio.clip(options),
  play: (options: Parameters<RidgeAudioPlugin['play']>[0]) => RidgeAudio.play(options),
  hush: (options: Parameters<RidgeAudioPlugin['hush']>[0]) => RidgeAudio.hush(options),
  info: () => RidgeAudio.info(),
  clock: () => RidgeAudio.clock(),
  wake: () => RidgeAudio.wake(),
  onChange: (listener: (facts: { latency?: number }) => void) => {
    // Where the bridge has no listeners, Capacitor throws at once rather than rejecting. The latency is then read when the page comes back.
    try {
      void RidgeAudio.addListener('change', listener).catch(() => {});
    } catch {
      // Nothing to listen to.
    }
  },
};

const RidgeApple = registerPlugin<RidgeApplePlugin>('RidgeApple');

/**
 * Shows the system's Sign in with Apple sheet, through the RidgeApple plugin, and hands back
 * what Apple gave. A learner who closes the sheet is `cancelled`, and anything else is `failed`.
 */
export async function appleSheet(): Promise<AppleProof> {
  let got: Awaited<ReturnType<RidgeApplePlugin['signIn']>>;
  try {
    got = await RidgeApple.signIn();
  } catch (error) {
    const code: unknown = typeof error === 'object' && error !== null && 'code' in error ? error.code : null;
    throw new AccountError(code === 'cancelled' ? 'cancelled' : 'failed', error);
  }
  const { identityToken, nonce, authorizationCode } = got;
  if (typeof identityToken !== 'string' || identityToken === '' || typeof nonce !== 'string' || nonce === '' || typeof authorizationCode !== 'string' || authorizationCode === '') throw new AccountError('failed');
  return { identityToken, nonce, authorizationCode };
}

interface RidgePianoPlugin {
  start(): Promise<{ names: string[] }>;
  addListener(event: 'message', listener: (message: { bytes: number[] }) => void): Promise<unknown>;
  addListener(event: 'found', listener: (found: { names: string[] }) => void): Promise<unknown>;
}

const RidgePiano = registerPlugin<RidgePianoPlugin>('RidgePiano');

/**
 * A piano plugged into the phone, through the RidgePiano plugin. The app plays its keys, for a keyboard with no
 * sound. `label` is the test app's: a line at the top that names what was found, and turns that sound off with a tap.
 */
export function appPiano(label: HTMLButtonElement | null = null): Piano {
  const input = createPiano(true);
  let says = 'Looking for a piano';
  let found = false;
  const draw = () => {
    if (label) label.textContent = found ? `${says}, app sound ${input.piano.sounds ? 'on' : 'off'}` : says;
  };
  const saw = (names: readonly string[]) => {
    input.forget();
    found = names.length > 0;
    says = found ? names.join(', ') : 'No piano found';
    draw();
  };
  label?.addEventListener('click', () => {
    input.setSounds(!input.piano.sounds);
    draw();
  });
  draw();
  void (async () => {
    await RidgePiano.addListener('message', ({ bytes }) => {
      const message = readMidi(bytes);
      if (message) input.hear(message);
    });
    await RidgePiano.addListener('found', ({ names }) => saw(names));
    saw((await RidgePiano.start()).names);
  })().catch(() => {
    says = "The app can't listen for a piano";
    draw();
  });
  return input.piano;
}

/** The test app's line, over everything, in the gap between the phone's clock and the page. */
export function pianoLabel(doc: Document): HTMLButtonElement {
  const label = doc.createElement('button');
  label.type = 'button';
  label.style.cssText = 'position:fixed;z-index:20;left:50%;top:env(safe-area-inset-top);transform:translateX(-50%);max-width:calc(100vw - 32px);height:20px;padding:0 10px;border-radius:10px;background:var(--ink);color:var(--paper);font-size:12px;line-height:20px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
  doc.body.append(label);
  return label;
}

/** The app's files, through the RidgeStore plugin. */
export const appFiles: AppFiles = {
  read: async (key) => (await RidgeStore.read({ key })).text ?? null,
  write: (key, text) => RidgeStore.write({ key, text }),
  keys: async (prefix) => (await RidgeStore.keys({ prefix })).keys,
  remove: (key) => RidgeStore.remove({ key }),
};

/** Plays each part of a pattern, `late` seconds later than it says. A part that fails is dropped: a missed buzz is no reason to stop a page. */
function playParts(parts: readonly HapticPart[], late = 0): void {
  for (const part of parts) void RidgeHaptics.play({ events: part.events, curve: part.curve ?? [], sharp: part.sharp ?? [], delay: (part.delay ?? 0) + late }).catch(() => {});
}

/** The ticks a finger feels as it goes down, which answer the finger, and the startup screen's nudge and the leave sheet's, which are silent. None of them waits for a sound. */
const AT_ONCE = new Set(['tap', 'select', 'key', 'opening', 'noteLands']);

/**
 * Haptics on Core Haptics. `latency` is how long sound takes to reach the ear: every pattern
 * but those in `AT_ONCE` waits that long, so it lands with its sound, as the screens' motion does.
 */
export function appHaptics(latency: () => number): Haptics {
  const late = (): number => {
    const seconds = latency();
    return Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  };
  return {
    tap: () => playParts(partsFor('tap')),
    notify: (kind) => playParts(partsFor(kind), late()),
    play: (name: string, timing?: HapticTiming) => playParts(partsFor(name, timing), AT_ONCE.has(name) ? 0 : late()),
    stop: () => void RidgeHaptics.stop().catch(() => {}),
  };
}
