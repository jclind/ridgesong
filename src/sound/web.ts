/**
 * The browser side of sound: the real audio context, the piano's files, and the page
 * events the engine's rules listen to.
 */
import { SESSION, createSoundEngine } from './engine';
import type { AudioSessionLike, SessionType, SoundEngine, SoundEnv } from './engine';
import { createPlayerEngine } from './player';
import type { NativePlayer, PlayerEnv } from './player';
import { ANCHORS, sampleName } from './voices';

type AudioWindow = Window & {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
  OfflineAudioContext?: typeof OfflineAudioContext;
  webkitOfflineAudioContext?: typeof OfflineAudioContext;
};

/** The piano's files by name, as addresses relative to the built script. */
const FILES = import.meta.glob<string>('./piano/*.mp3', { eager: true, query: '?url', import: 'default' });

/** The address of an anchor note's sample. */
export function sampleUrl(anchor: number): string | undefined {
  return FILES[`./piano/${sampleName(anchor)}.mp3`];
}

export function webSoundEnv(page: Window, latencyHint: AudioContextLatencyCategory | number = 'interactive'): SoundEnv {
  const view = page as AudioWindow;
  return {
    makeContext() {
      const Context = view.AudioContext ?? view.webkitAudioContext;
      return Context ? new Context({ latencyHint }) : null;
    },
    now: () => page.performance.now(),
    later: (run, ms) => void page.setTimeout(run, ms),
    session: () => (page.navigator as Navigator & { audioSession?: AudioSessionLike }).audioSession,
    random: () => Math.random(),
    // To the millisecond: the rules above count in hundreds of them.
    stamp: () => {
      const now = new Date();
      return `${now.toTimeString().slice(0, 8)}.${String(now.getMilliseconds()).padStart(3, '0')}`;
    },
  };
}

/**
 * Fetches and decodes the piano. The decoder is an offline context, which needs no tap, so
 * the first note a learner plays is usually already a piano. Its buffers belong to no one
 * context, so they outlive a rebuild. One missing file fails the whole load, and the synth
 * stays.
 */
export async function loadPiano(page: Window): Promise<ReadonlyMap<number, AudioBuffer>> {
  const view = page as AudioWindow;
  const Offline = view.OfflineAudioContext ?? view.webkitOfflineAudioContext;
  if (!Offline) throw new Error('no offline audio context');
  const decoder = new Offline(2, 1, 44100);
  const samples = new Map<number, AudioBuffer>();
  await Promise.all(
    ANCHORS.map(async (anchor) => {
      const url = sampleUrl(anchor);
      if (!url) throw new Error(`${sampleName(anchor)} is not in the build`);
      const response = await page.fetch(url);
      // Inside the iOS app the app's own server answers a sound file with its bytes and a status of 0. An empty answer still fails, in the decoder.
      if (!response.ok && response.status !== 0) throw new Error(`${sampleName(anchor)}: ${response.status}`);
      samples.set(anchor, await decoder.decodeAudioData(await response.arrayBuffer()));
    }),
  );
  return samples;
}

/**
 * True inside the iOS app, where the page runs in the app's web view. The app's bridge
 * puts a `Capacitor` object on the window before any page script runs, so the same build
 * serves the site and the app and nothing has to tell it which one it is in.
 */
export function inShell(page: Window): boolean {
  const bridge = (page as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  try {
    return bridge?.isNativePlatform?.() === true;
  } catch {
    return false;
  }
}

/** The audio session type this page asks for: the app's inside the app, the web's everywhere else. */
export function sessionFor(page: Window): SessionType {
  return inShell(page) ? SESSION.shell : SESSION.web;
}

/**
 * Makes the page's sound engine and wires it to the page: every finger down and key down
 * runs the recovery rules before the screen sees the tap, every click and key resumes a
 * context that exists, and the engine hears when the page is hidden and shown. Returns the
 * engine and a function that unwires it.
 */
export function startSound(page: Window, latencyHint?: number): { engine: SoundEngine; stop: () => void } {
  const engine = createSoundEngine(webSoundEnv(page, latencyHint), { session: sessionFor(page) });
  const doc = page.document;
  const down = () => engine.tapped();
  // iOS unlocks sound when the finger lifts, which is when a click arrives.
  const up = () => engine.lifted();
  const seen = () => engine.shown(doc.visibilityState === 'visible');
  const back = (event: PageTransitionEvent) => {
    if (event.persisted) engine.shown(true);
  };
  page.addEventListener('pointerdown', down, true);
  page.addEventListener('keydown', down, true);
  page.addEventListener('click', up, true);
  page.addEventListener('keyup', up, true);
  doc.addEventListener('visibilitychange', seen);
  page.addEventListener('pageshow', back);
  return {
    engine,
    stop() {
      page.removeEventListener('pointerdown', down, true);
      page.removeEventListener('keydown', down, true);
      page.removeEventListener('click', up, true);
      page.removeEventListener('keyup', up, true);
      doc.removeEventListener('visibilitychange', seen);
      page.removeEventListener('pageshow', back);
    },
  };
}

/** What the app's player needs from the page: offline contexts to render cues in, and where the piano's files are. */
export function playerEnv(page: Window): PlayerEnv {
  const view = page as AudioWindow;
  const web = webSoundEnv(page);
  return {
    makeOffline(channels, frames, rate) {
      const Offline = view.OfflineAudioContext ?? view.webkitOfflineAudioContext;
      return Offline ? new Offline(channels, frames, rate) : null;
    },
    now: web.now,
    later: web.later,
    random: web.random,
    stamp: web.stamp,
    samplePaths: () =>
      ANCHORS.flatMap((anchor) => {
        const url = sampleUrl(anchor);
        return url ? [{ anchor, path: new URL(url, page.location.href).pathname }] : [];
      }),
  };
}

/**
 * Sound inside the iOS app: the app's player plays it, so it is heard over other apps'
 * audio and under the silent switch. The page makes no live audio context. A finger or a
 * key down starts the player, so it runs before the first sound is asked for, and the
 * engine hears when the page comes back.
 */
export function startAppSound(page: Window, player: NativePlayer): { engine: SoundEngine; stop: () => void } {
  const engine = createPlayerEngine(player, playerEnv(page));
  const doc = page.document;
  const seen = () => engine.shown(doc.visibilityState === 'visible');
  const down = () => engine.tapped();
  doc.addEventListener('visibilitychange', seen);
  doc.addEventListener('pointerdown', down, true);
  doc.addEventListener('keydown', down, true);
  return {
    engine,
    stop: () => {
      doc.removeEventListener('visibilitychange', seen);
      doc.removeEventListener('pointerdown', down, true);
      doc.removeEventListener('keydown', down, true);
    },
  };
}
