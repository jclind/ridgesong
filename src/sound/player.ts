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

/** The app's player, as the page calls it. `src/native` is the real one. Every `start` is a time on the player's clock, in seconds. */
export interface NativePlayer {
  /** Decodes the piano's samples. `path` is from the site's root. */
  load(samples: readonly { anchor: number; path: string }[]): Promise<unknown>;
  /** A piano note at `start`, made the way `piano` makes one. Fails until `load` has. */
  note(options: { midi: number; length: number; amp: number; at: number; release: number; start: number; owner: string }): Promise<unknown>;
  /** Keeps a clip under `key` and, with `plays`, plays it at `start`. `pcm` is base64 16-bit samples at 44100 Hz. */
  clip(options: { key: string; pcm: string; channels: number; start: number; owner: string; plays: boolean }): Promise<unknown>;
  /** Plays the clip kept under `key` at `start`, or answers that it has none. */
  play(options: { key: string; start: number; owner: string }): Promise<{ missing?: boolean }>;
  /** Stops what `owner` queued. */
  hush(options: { owner: string }): Promise<unknown>;
  info(): Promise<PlayerInfo>;
  /** The player's clock now, in seconds. */
  clock(): Promise<{ now: number }>;
  /** Starts the player ahead of the first sound, and answers whether it runs. Safe to call again. */
  wake(): Promise<{ running?: boolean }>;
  /** Calls `listener` when the time to the ear changes, as when headphones come or go. */
  onChange(listener: (facts: { latency?: number }) => void): void;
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
/** A clip is rendered this long past the last time it is given, so a cue's tail is never cut. The longest, the streak's and the lanterns' chords, ring about five seconds. */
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

/** A cue's name in the player: the cue, the arguments that change its sound, and whether a piano note in it was the piano or the synth. */
const keyOf = (name: string, args: readonly unknown[]): string => `${name} ${JSON.stringify(args)}`;

/** The latest of the times a cue is given, in seconds: its render has to reach past it. */
const latest = (times: readonly (number | readonly number[] | undefined)[]): number => Math.max(0, ...times.flat().filter((value): value is number => typeof value === 'number' && Number.isFinite(value)));

const shapeOf = (shape: NoteOptions['shape']): NoteRelease => (shape === 'ring' ? RING : shape === undefined || shape === 'fade' ? FADE : shape);

/** How many readings of the two clocks are taken, keeping the one whose round trip was shortest. */
const CLOCK_READINGS = 4;
/**
 * How far ahead a tune is asked for, in seconds. A note asked for at once plays when the ask
 * reaches the player: across the bridge, through the queue, and into the next buffer. A note
 * asked for ahead plays on its moment.
 */
export const AHEAD = 0.1;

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
  /** True once the player has said it runs. It starts on the first tap, see `rouse`. */
  let awake = false;
  let waking = false;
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
  const heard = (seconds: unknown) => {
    if (typeof seconds === 'number' && Number.isFinite(seconds)) latency = Math.min(MAX_LATENCY, Math.max(0, seconds));
  };
  const ask = () =>
    player.info().then(
      (facts) => {
        info = facts;
        heard(facts.latency);
        if (facts.running === true) awake = true;
        if (facts.lastError) log(`the player says: ${facts.lastError}`);
        tell();
        return facts;
      },
      () => info,
    );
  player.onChange((facts) => {
    heard(facts.latency);
    log(`the way out changed, ${Math.round(latency * 1000)} ms to the ear`);
  });

  const now = () => env.now() / 1000;
  const failed = (what: string) => (error: unknown) => log(`${what} failed: ${error instanceof Error ? error.message : String(error)}`);

  // The player starts on the first tap, ahead of the first sound. Starting it takes about a
  // sixth of a second on a phone. Left to the first sound, that sound came out late: a tune's
  // first note landed on top of its second, since every later note was on time.
  const rouse = () => {
    if (awake || waking) return;
    waking = true;
    player.wake().then(
      (facts) => {
        waking = false;
        awake = facts.running === true;
        if (awake) log('the player is running');
        tell();
      },
      (error: unknown) => {
        waking = false;
        failed('waking the player')(error);
      },
    );
  };

  // The page times a sound on its own clock, and the player plays it on the host clock. The
  // two are set side by side once: the page reads its clock either side of asking the player
  // for the time, and takes the middle of the quickest answer. Each sound then goes with the
  // moment it starts, so a tune's notes keep their places however long each call takes.
  let offset: number | null = null;
  const readClocks = async (): Promise<number> => {
    let best: { trip: number; offset: number } | null = null;
    for (let i = 0; i < CLOCK_READINGS; i += 1) {
      const before = now();
      const { now: there } = await player.clock();
      const after = now();
      const trip = after - before;
      if (!best || trip < best.trip) best = { trip, offset: there - (before + after) / 2 };
    }
    return best?.offset ?? 0;
  };
  let synced: Promise<number> = readClocks().then(
    (found) => (offset = found),
    (error: unknown) => {
      failed('reading the player clock')(error);
      return (offset = 0);
    },
  );
  void ask();
  /** Runs `send` with a page time turned into the player's, as soon as the clocks are set side by side. */
  const onPlayerClock = (send: (toPlayer: (page: number) => number) => void) => {
    if (offset !== null) {
      const known = offset;
      send((page) => page + known);
    } else void synced.then((known) => send((page) => page + known));
  };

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

  /** Whether a piano note inside a cue is the piano or the synth, as part of its name. */
  const voiced = () => (samples ? 'piano' : 'synth');

  /** Renders a clip and hands it to the player to keep, without playing it. */
  const warm = (key: string, run: (rig: Rig, at: number) => void, seconds = TAIL) => {
    if (held.has(key)) return;
    void render(run, seconds)
      .then((made) => {
        if (!made) return;
        keep(key, made.lead);
        return player.clip({ key, pcm: made.pcm, channels: made.channels, start: 0, owner: 'ahead', plays: false });
      })
      .catch(failed('a render ahead'));
  };

  const bench = (): Bench => {
    const owner = `screen ${(screens += 1)}`;
    /** Bumped at each hush, so a render or a call that finishes after it plays nothing. */
    let round = 0;
    const begin = () => {
      if (!played) {
        played = true;
        tell();
      }
    };

    /**
     * Plays a clip by name, rendering and sending it the first time. `at` is when it was asked
     * for, on the page's clock, and `delay` how long after that it plays. A clip whose render
     * took longer than its delay plays at once.
     */
    const clip = (key: string | null, run: (rig: Rig, at: number) => void, seconds: number, delay: number, at = now(), mine = round) => {
      begin();
      const fresh = () => {
        void render(run, seconds)
          .then((made) => {
            if (!made || mine !== round) return;
            if (key) keep(key, made.lead);
            onPlayerClock((toPlayer) => {
              if (mine !== round) return;
              void player.clip({ key: key ?? `once ${owner} ${at}`, pcm: made.pcm, channels: made.channels, start: toPlayer(at + delay + made.lead), owner, plays: true }).catch(failed('a clip'));
            });
          })
          .catch(failed('a render'));
      };
      const lead = key === null ? undefined : held.get(key);
      if (key === null || lead === undefined) return fresh();
      keep(key, lead);
      onPlayerClock((toPlayer) => {
        void player
          .play({ key, start: toPlayer(at + delay + lead), owner })
          .then((answer) => {
            if (!answer.missing || mine !== round) return;
            held.delete(key);
            fresh();
          })
          .catch(failed('a play'));
      });
    };

    const play = (run: (rig: Rig, now: number) => void) => clip(null, run, TAIL, 0);
    // Every cue puts its parts at its moment plus `at`, so a cue is rendered from 0 and `at`
    // is how long the player waits. The same cue asked for at another time is the same clip.
    // `times` are the other times the cue is given, which its render has to reach past.
    const named = (name: string, args: readonly unknown[], run: (rig: Rig, at: number) => void, at = 0, times: readonly (number | readonly number[] | undefined)[] = []) =>
      clip(keyOf(name, args), run, latest(times) + TAIL, Math.max(0, at));

    const cues: Cues = {
      right: (at) => named('right', [], (rig, t) => cue.right(rig, t), at),
      wrong: (at) => named('wrong', [], (rig, t) => cue.wrong(rig, t), at),
      fill: (note, at, flag, inks) => named('fill', [note, flag, inks, voiced()], (rig, t) => cue.fill(rig, t, note, 0, flag, inks), at, [flag]),
      card: (at, leap) => named('card', [leap], (rig, t) => cue.card(rig, t, 0, leap), at, [leap]),
      slot: (at) => named('slot', [], (rig, t) => cue.slot(rig, t), at),
      chip: (at) => named('chip', [], (rig, t) => cue.chip(rig, t), at),
      headStart: (at) => named('headStart', [], (rig, t) => cue.headStart(rig, t), at),
      five: (at) => named('five', [], (rig, t) => cue.five(rig, t), at),
      stats: (at) => named('stats', [at], (rig, t) => cue.stats(rig, t, at), 0, [at]),
      streak: (at) => named('streak', [], (rig, t) => cue.streak(rig, t), at),
      week: (days, at) => named('week', [days], (rig, t) => cue.week(rig, t, days), at),
      barFull: (at) => named('barFull', [], (rig, t) => cue.barFull(rig, t), at),
      reveal: (at) => named('reveal', [], (rig, t) => cue.reveal(rig, t), at),
      climb: (steps, sign, at) => named('climb', [steps, sign], (rig, t) => cue.climb(rig, t, steps, sign), at, [steps, sign]),
      lanterns: (at, still, count) => named('lanterns', [still, count], (rig, t) => cue.lanterns(rig, t, 0, still, count), at),
      beat: (strong, at) => named('beat', [strong], (rig, t) => cue.beat(rig, t, strong), at),
      question: (at) => named('question', [], (rig, t) => cue.question(rig, t), at),
      times: cue.CUE_TIMES,
    };

    const sound: Sound = {
      wake: rouse,
      get awake() {
        return awake;
      },
      now,
      ahead: AHEAD,
      hush() {
        round += 1;
        void player.hush({ owner }).catch(failed('a hush'));
      },
      latency: () => latency,
      note(midi, options = {}) {
        const asked = now();
        const starts = (options.from ?? asked) + (options.when ?? 0);
        const length = options.length ?? 1.4;
        const level = options.level ?? 0.22;
        const shape = shapeOf(options.shape);
        const mine = round;
        const onPage = () => clip(`tone ${midi} ${length} ${level} ${shape.at} ${shape.release} ${voiced()}`, (rig, t) => tone(rig, midi, t, length, level, shape), length + TAIL, Math.max(0, starts - asked), asked, mine);
        if (!pianoThere) return onPage();
        begin();
        onPlayerClock((toPlayer) => {
          void player.note({ midi, length, amp: level, at: shape.at, release: shape.release, start: toPlayer(starts), owner }).catch(() => {
            // The player lost the piano: the page's voices play it, as they do before it loads.
            pianoThere = false;
            log('the player has no piano, so notes are rendered on the page');
            if (mine === round) onPage();
          });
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
    tapped: rouse,
    lifted: () => void 0,
    shown(visible) {
      log(`page ${visible ? 'visible' : 'hidden'}`);
      if (!visible) return;
      // Headphones may have come or gone while the app was away, and the clocks are set side by side again.
      void ask();
      synced = readClocks().then(
        (found) => (offset = found),
        () => offset ?? 0,
      );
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
      // The page keeps the samples too, for the cue that plays a piano note inside it.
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
      // The cues asked for at once, with no time of their own to cover a render, go ahead of
      // time, so even the first of each is on time.
      warm(keyOf('right', []), (rig, t) => cue.right(rig, t));
      warm(keyOf('wrong', []), (rig, t) => cue.wrong(rig, t));
      warm(keyOf('question', []), (rig, t) => cue.question(rig, t));
      warm(keyOf('slot', []), (rig, t) => cue.slot(rig, t));
      warm(keyOf('chip', []), (rig, t) => cue.chip(rig, t));
      warm(keyOf('headStart', []), (rig, t) => cue.headStart(rig, t));
      warm(keyOf('five', []), (rig, t) => cue.five(rig, t));
      warm(keyOf('barFull', []), (rig, t) => cue.barFull(rig, t));
      warm(keyOf('card', [undefined]), (rig, t) => cue.card(rig, t));
      // A bar of beats is asked for all at once, and each would render its own.
      for (const strong of [true, false]) warm(keyOf('beat', [strong]), (rig, t) => cue.beat(rig, t, strong));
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
