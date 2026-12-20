/**
 * Sound inside the iOS app, played by the app's own player instead of the page's audio
 * context.
 *
 * WebKit plays a page's sound in a process with its own audio session, which the app can't
 * change (WebKit bug 167788). From the page, sound either plays over other apps' audio and
 * goes quiet under the silent switch, or sounds under the switch and stops other audio. The
 * app's player does both. So inside the app the page never makes a live audio context: a
 * piano note goes to the player as numbers, and the player makes it from the same samples
 * by the rule in `piano`. Everything else, every cue and the synth, runs through the same
 * voices as on the web, rendered offline, and goes to the player as a clip. A clip is kept
 * there under a name made from the cue and its arguments, so the second time a cue plays
 * only its name crosses.
 *
 * Nothing here reads the page. The browser comes in through `PlayerEnv`, and the player
 * through `NativePlayer`, so the rules run in a test.
 */
import type { Cues, NoteOptions, NoteRelease, Sound } from '../core/controller';
import * as cue from './cues';
import type { Bench, SoundEngine, SoundFacts, SoundStatus } from './engine';
import { LOG_LINES, MAX_LATENCY } from './engine';
import { CUE_LEVEL, FADE, RING, makeHiss, tone } from './voices';
import type { Rig } from './voices';

/** The app's player, as the page calls it. `src/native` is the real one. */
export interface NativePlayer {
  /** Decodes the piano's samples. `path` is from the site's root. */
  load(samples: readonly { anchor: number; path: string }[]): Promise<unknown>;
  /** A piano note, `delay` seconds from now, made the way `piano` makes one. Fails until `load` has. */
  note(options: { midi: number; length: number; amp: number; at: number; release: number; delay: number; owner: string }): Promise<unknown>;
  /** Keeps a clip under `key` and, with `plays`, plays it. `pcm` is base64 16-bit samples at 44100 Hz. */
  clip(options: { key: string; pcm: string; channels: number; delay: number; owner: string; plays: boolean }): Promise<unknown>;
  /** Plays the clip kept under `key`, or answers that it has none. */
  play(options: { key: string; delay: number; owner: string }): Promise<{ missing?: boolean }>;
  /** Stops what `owner` queued. */
  hush(options: { owner: string }): Promise<unknown>;
  info(): Promise<PlayerInfo>;
}

export interface PlayerInfo {
  readonly running?: boolean;
  readonly category?: string;
  readonly mixes?: boolean;
  /** Seconds from a sound playing to it being heard. */
  readonly latency?: number;
  readonly piano?: number;
  readonly played?: number;
  /** The loudest sample since the last `info`. */
  readonly peak?: number;
  readonly lastError?: string;
}

export interface PlayerEnv {
  /** An offline context to render into, or null where the browser has none. */
  makeOffline(channels: number, frames: number, rate: number): OfflineAudioContext | null;
  /** The page clock in ms. */
  now(): number;
  later(run: () => void, ms: number): void;
  random(): number;
  stamp(): string;
  /** The piano's samples, each by its anchor note and its address from the site's root, for the player to read from the app's copy of the site. */
  samplePaths(): readonly { anchor: number; path: string }[];
}

/** The rate every clip is rendered at, and the player's. */
export const RATE = 44100;
/** A clip is rendered this long past its last time argument, so a cue's tail is never cut. */
const TAIL = 7;
/** How many clips the page counts on the player keeping. The player keeps more. */
const KEPT = 48;
/** Under this a sample is silence, for trimming a clip's ends. */
const QUIET = 1 / 32768;
/** Until the player says, the time to the ear is taken to be this, in seconds. */
const FIRST_LATENCY = 0.02;

/** A rendered clip: interleaved 16-bit samples in base64, and how long after the moment it was asked for that it starts. */
export interface Clip {
  readonly pcm: string;
  readonly channels: number;
  readonly lead: number;
}

/**
 * Turns a render into a clip: the silence at each end is cut, and the start is said as
 * `lead`, so a cue asked for ahead of time crosses with no silence in front. Two channels
 * that are the same go as one.
 */
export function clipOf(channels: readonly Float32Array[], rate: number): Clip | null {
  const length = Math.min(...channels.map((data) => data.length));
  const heard = (i: number) => channels.some((data) => Math.abs(data[i] ?? 0) >= QUIET);
  let first = 0;
  while (first < length && !heard(first)) first += 1;
  if (first >= length) return null;
  let last = length - 1;
  while (last > first && !heard(last)) last -= 1;
  const [left, right] = channels;
  if (!left) return null;
  let same = !right;
  if (right) {
    same = true;
    for (let i = first; i <= last && same; i += 1) same = left[i] === right[i];
  }
  const kept = same ? [left] : [left, right ?? left];
  const frames = last - first + 1;
  const bytes = new Uint8Array(frames * kept.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < frames; i += 1) {
    kept.forEach((data, c) => {
      const value = Math.max(-1, Math.min(1, data[first + i] ?? 0));
      view.setInt16((i * kept.length + c) * 2, Math.round(value * 32767), true);
    });
  }
  return { pcm: base64(bytes), channels: kept.length, lead: first / rate };
}

/** Base64 without the page's `btoa`, so this file runs anywhere. */
function base64(bytes: Uint8Array): string {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1] ?? 0;
    const c = bytes[i + 2] ?? 0;
    const n = (a << 16) | (b << 8) | c;
    out += (letters[(n >> 18) & 63] ?? '') + (letters[(n >> 12) & 63] ?? '');
    out += i + 1 < bytes.length ? (letters[(n >> 6) & 63] ?? '') : '=';
    out += i + 2 < bytes.length ? (letters[n & 63] ?? '') : '=';
  }
  return out;
}

/** A cue's name in the player: the cue and the arguments that change its sound. */
const keyOf = (name: string, args: readonly unknown[]): string => `${name} ${JSON.stringify(args)}`;

/** The longest time in a cue's arguments, in seconds: the clip has to reach past it. */
const span = (args: readonly unknown[]): number => Math.max(0, ...args.flat().filter((value): value is number => typeof value === 'number' && Number.isFinite(value) && value < 60));

const shapeOf = (shape: NoteOptions['shape']): NoteRelease => (shape === 'ring' ? RING : shape === undefined || shape === 'fade' ? FADE : shape);

export function createPlayerEngine(player: NativePlayer, env: PlayerEnv): SoundEngine {
  const lines: string[] = [];
  const listeners = new Set<() => void>();
  let samples: ReadonlyMap<number, AudioBuffer> | null = null;
  let hiss: AudioBuffer | null = null;
  /** True once the player has the piano, so a note goes to it as numbers. */
  let pianoThere = false;
  let latency = FIRST_LATENCY;
  let info: PlayerInfo = {};
  let played = false;
  let screens = 0;
  /** The clips the player holds, by name, with each one's lead. Oldest first. */
  const held = new Map<string, number>();

  const tell = () => {
    for (const listener of [...listeners]) listener();
  };
  const log = (text: string) => {
    lines.push(`${env.stamp()} ${text}`);
    if (lines.length > LOG_LINES) lines.splice(0, lines.length - LOG_LINES);
    tell();
  };
  const ask = () =>
    player.info().then(
      (facts) => {
        info = facts;
        if (typeof facts.latency === 'number' && Number.isFinite(facts.latency)) latency = Math.min(MAX_LATENCY, Math.max(0, facts.latency));
        if (facts.lastError) log(`the player says: ${facts.lastError}`);
        tell();
        return facts;
      },
      () => info,
    );
  void ask();

  const now = () => env.now() / 1000;
  const failed = (what: string) => (error: unknown) => log(`${what} failed: ${error instanceof Error ? error.message : String(error)}`);

  /** Renders `run` offline, from its moment at 0, `seconds` long. */
  const render = async (run: (rig: Rig, at: number) => void, seconds: number): Promise<Clip | null> => {
    const offline = env.makeOffline(2, Math.ceil(seconds * RATE), RATE);
    if (!offline) {
      log('no offline context, so nothing can be rendered');
      return null;
    }
    const out = offline.createGain();
    out.connect(offline.destination);
    let trim: GainNode | null = null;
    const rig: Rig = {
      context: offline,
      out: () => out,
      cues: () => {
        if (!trim) {
          trim = offline.createGain();
          trim.gain.value = CUE_LEVEL;
          trim.connect(out);
        }
        return trim;
      },
      hiss: () => (hiss ??= makeHiss(offline, env.random)),
      random: env.random,
      sample: (anchor) => samples?.get(anchor),
    };
    run(rig, 0);
    const rendered = await offline.startRendering();
    return clipOf(Array.from({ length: rendered.numberOfChannels }, (_, c) => rendered.getChannelData(c)), RATE);
  };

  const keep = (key: string, lead: number) => {
    held.delete(key);
    held.set(key, lead);
    while (held.size > KEPT) {
      const oldest = held.keys().next().value;
      if (oldest === undefined) break;
      held.delete(oldest);
    }
  };

  /** Renders a clip and hands it to the player to keep, without playing it. */
  const warm = (key: string, run: (rig: Rig, at: number) => void) => {
    if (held.has(key)) return;
    void render(run, TAIL)
      .then((made) => {
        if (!made) return;
        keep(key, made.lead);
        return player.clip({ key, pcm: made.pcm, channels: made.channels, delay: 0, owner: 'ahead', plays: false });
      })
      .catch(failed('a render ahead'));
  };

  const bench = (): Bench => {
    const owner = `screen ${(screens += 1)}`;
    /** Bumped at each hush, so a render that finishes after it plays nothing. */
    let round = 0;
    /** Seconds since the page asked, for a sound whose render took a while. */
    const since = (asked: number) => now() - asked;
    const start = () => {
      if (!played) {
        played = true;
        tell();
      }
    };

    /** Plays a clip by name, rendering and sending it the first time. `delay` is from the moment it was asked for. */
    const clip = (key: string | null, run: (rig: Rig, at: number) => void, seconds: number, delay: number) => {
      start();
      const asked = now();
      const mine = round;
      const fresh = () => {
        void render(run, seconds)
          .then((made) => {
            if (!made || mine !== round) return;
            const wait = Math.max(0, delay + made.lead - since(asked));
            if (key) keep(key, made.lead);
            return player.clip({ key: key ?? `once ${owner} ${asked}`, pcm: made.pcm, channels: made.channels, delay: wait, owner, plays: true });
          })
          .catch(failed('a render'));
      };
      const lead = key === null ? undefined : held.get(key);
      if (key === null || lead === undefined) return fresh();
      keep(key, lead);
      void player
        .play({ key, delay: Math.max(0, delay + lead), owner })
        .then((answer) => {
          if (!answer.missing || mine !== round) return;
          held.delete(key);
          fresh();
        })
        .catch(failed('a play'));
    };

    const play = (run: (rig: Rig, now: number) => void) => clip(null, run, TAIL, 0);
    // Every cue puts its parts at its moment plus `at`, so a cue is rendered from 0 and `at`
    // is how long the player waits. The same cue asked for at another time is the same clip.
    const named = (name: string, args: readonly unknown[], run: (rig: Rig, at: number) => void, at = 0) => clip(keyOf(name, args), run, span(args) + TAIL, Math.max(0, at));

    const cues: Cues = {
      right: (at) => named('right', [], (rig, t) => cue.right(rig, t), at),
      wrong: (at) => named('wrong', [], (rig, t) => cue.wrong(rig, t), at),
      fill: (note, at, flag, inks) => named('fill', [note, flag, inks], (rig, t) => cue.fill(rig, t, note, 0, flag, inks), at),
      card: (at, leap) => named('card', [leap], (rig, t) => cue.card(rig, t, 0, leap), at),
      slot: (at) => named('slot', [], (rig, t) => cue.slot(rig, t), at),
      chip: (at) => named('chip', [], (rig, t) => cue.chip(rig, t), at),
      headStart: (at) => named('headStart', [], (rig, t) => cue.headStart(rig, t), at),
      five: (at) => named('five', [], (rig, t) => cue.five(rig, t), at),
      stats: (at) => named('stats', [at], (rig, t) => cue.stats(rig, t, at)),
      streak: (at) => named('streak', [], (rig, t) => cue.streak(rig, t), at),
      week: (days, at) => named('week', [days], (rig, t) => cue.week(rig, t, days), at),
      barFull: (at) => named('barFull', [], (rig, t) => cue.barFull(rig, t), at),
      reveal: (at) => named('reveal', [], (rig, t) => cue.reveal(rig, t), at),
      climb: (steps, sign, at) => named('climb', [steps, sign], (rig, t) => cue.climb(rig, t, steps, sign), at),
      lanterns: (at, still, count) => named('lanterns', [still, count], (rig, t) => cue.lanterns(rig, t, 0, still, count), at),
      question: (at) => named('question', [], (rig, t) => cue.question(rig, t), at),
      times: cue.CUE_TIMES,
    };

    const sound: Sound = {
      wake: () => void 0,
      awake: true,
      now,
      hush() {
        round += 1;
        void player.hush({ owner }).catch(failed('a hush'));
      },
      latency: () => latency,
      note(midi, options = {}) {
        const delay = Math.max(0, (options.from ?? now()) + (options.when ?? 0) - now());
        const length = options.length ?? 1.4;
        const level = options.level ?? 0.22;
        const shape = shapeOf(options.shape);
        const synth = () => clip(`tone ${midi} ${length} ${level} ${shape.at} ${shape.release}`, (rig, t) => tone(rig, midi, t, length, level, shape), length + TAIL, delay);
        if (!pianoThere) return synth();
        start();
        void player.note({ midi, length, amp: level, at: shape.at, release: shape.release, delay, owner }).catch(() => {
          // The player lost the piano: the page's voices play it, as they do before it loads.
          pianoThere = false;
          log('the player has no piano, so notes are rendered on the page');
          synth();
        });
      },
      cues,
    };
    return { sound, play };
  };

  const status = (): SoundStatus => (played ? 'on' : 'idle');

  return {
    screen: () => bench().sound,
    bench,
    latency: () => latency,
    tapped: () => void 0,
    lifted: () => void 0,
    shown(visible) {
      log(`page ${visible ? 'visible' : 'hidden'}`);
      // Headphones may have come or gone while the app was away.
      if (visible) void ask();
    },
    async load(loader) {
      // The player makes the notes. Until it has the piano, notes are rendered on the page like cues.
      const native = player.load(env.samplePaths()).then(
        () => {
          pianoThere = true;
          log('piano loaded in the app');
          tell();
          return true;
        },
        (error: unknown) => {
          log(`piano not loaded in the app: ${error instanceof Error ? error.message : String(error)}`);
          return false;
        },
      );
      // The page keeps the samples too, for the cues that play a piano note inside them.
      const page = loader().then(
        (loaded) => {
          samples = loaded;
          log(`piano decoded on the page, ${loaded.size} samples`);
          return true;
        },
        (error: unknown) => {
          log(`piano not decoded on the page: ${error instanceof Error ? error.message : 'unknown'}`);
          return false;
        },
      );
      const [there, here] = await Promise.all([native, page]);
      // The two cues every lesson asks for go ahead of time, so even the first answer's cue is on time.
      warm(keyOf('right', []), (rig, t) => cue.right(rig, t));
      warm(keyOf('wrong', []), (rig, t) => cue.wrong(rig, t));
      return there || here;
    },
    status,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    log: () => [...lines],
    facts: (): SoundFacts => ({
      context: info.running === undefined ? 'the app plays' : info.running ? 'the app plays, running' : 'the app plays, stopped',
      session: `${info.category ?? 'unknown'}${info.mixes ? ', mixes with others' : ''}`,
      asked: 'playback',
      type: info.category ?? 'none',
      clock: now(),
      rate: RATE,
      rebuilt: 0,
      piano: pianoThere,
      status: status(),
    }),
    reset(why) {
      log(`reset asked for (${why}); the app's player restarts itself`);
      void ask();
    },
    setSessionType(type) {
      log(`session type ${type} asked for; inside the app the player always plays over other audio and under the silent switch`);
    },
  };
}
