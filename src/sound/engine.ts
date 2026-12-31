/**
 * The sound engine: the page's one audio context, the piano's samples, the rules that
 * bring sound back when the context is stuck, and a short log of what happened to it.
 *
 * Nothing here reads the page. The browser comes in through `SoundEnv`, so the rules run
 * in a test with a made-up context and a made-up clock. `web.ts` holds the real one.
 */
import type { Cues, NoteOptions, NoteRelease, Sound } from '../core/controller';
import * as cue from './cues';
import { CUE_LEVEL, FADE, RING, makeHiss, tone } from './voices';
import type { Rig } from './voices';

/** `navigator.audioSession`, as far as this file uses it. iOS 27 has `type` and no `state`. */
export interface AudioSessionLike {
  type?: string;
  readonly state?: string;
  addEventListener?(type: 'statechange', listener: () => void): void;
}

export interface SoundEnv {
  /** Makes an audio context, or returns null where the browser has none. */
  makeContext(): AudioContext | null;
  /** The page clock in ms, for the recovery rules. */
  now(): number;
  /** Runs `run` after `ms`. */
  later(run: () => void, ms: number): void;
  /** The audio session, where the browser has one. */
  session(): AudioSessionLike | undefined;
  random(): number;
  /** The time of day, for a log line. */
  stamp(): string;
}

/**
 * What the page asks the audio session to be. On an iPhone each type is one of the
 * system's audio categories, and the category decides two things at once: whether the
 * app's sound stops other apps' audio, and whether the silent switch mutes it. From
 * WebKit's source (`DOMAudioSession.cpp`, `AudioSessionIOS.mm`) and Apple's notes on each
 * category:
 *
 * - `playback`: the Playback category with no options. It sounds with the silent switch
 *   on. Starting it stops whatever another app was playing, and that app has to be
 *   started again by hand.
 * - `ambient`: the Ambient category. It plays over other apps' audio and never stops it.
 *   The silent switch and a locked screen mute it.
 * - `transient`: WebKit uses the same Ambient category as for `ambient`.
 * - `auto`: the browser picks. A page that only uses Web Audio gets Ambient, and a page
 *   with a playing audio or video element gets Playback.
 *
 * No type both plays over other audio and sounds under the silent switch. WebKit never
 * asks for Playback's mix-with-others option, and an app's own category does not reach the
 * web view's audio, which plays in a process of WebKit's (WebKit bug 167788).
 */
export type SessionType = 'playback' | 'ambient' | 'transient' | 'auto';
export const SESSION_TYPES: readonly SessionType[] = ['playback', 'ambient', 'transient', 'auto'];
/**
 * The type each place the app runs asks for. On the web a lesson has to be heard, so the
 * page asks for playback. Inside the iOS app the page makes no live context at all: the
 * app's own player plays every sound (`player.ts`), over other audio and under the silent
 * switch. `shell` is the type a page would ask for there if it ever did: ambient, which
 * never stops the learner's music.
 */
export const SESSION: { readonly web: SessionType; readonly shell: SessionType } = { web: 'playback', shell: 'ambient' };

export interface SoundOptions {
  /** The session type to ask for. Left out, it is the web's. */
  readonly session?: SessionType;
}

/** A sound that would be heard later than this is dropped. The context it was waiting for is kept. */
export const LATE_AFTER = 400;
/**
 * A context still not running this long after a tap is stuck, and the next tap throws it
 * away. A start that is only slow comes well inside it: a phone that has to wake Bluetooth
 * headphones or stop another app's audio can take a second or two.
 */
export const STUCK_AFTER = 4000;
/** A running context whose audio clock reads the same at two taps more than this far apart is frozen. */
export const FROZEN_AFTER = 600;
/** The least time between two rebuilds for a session that says it is interrupted. */
export const SESSION_FIX_EVERY = 5000;
export const LOG_LINES = 60;
/** The longest a picture waits for its sound. */
export const MAX_LATENCY = 0.3;
/** How long a hushed output takes to fall silent before it is unplugged. */
const HUSH_MS = 200;

/** `idle`: nothing has asked for sound yet. `on`: sound plays, or is being started. `blocked`: sound was asked for and has not started, and what is asked for now is dropped until a tap. */
export type SoundStatus = 'idle' | 'on' | 'blocked';

export interface SoundFacts {
  /** The context's state, or `none`. */
  readonly context: string;
  /** The audio session's state, `no state` where it has none, or `none`. */
  readonly session: string;
  /** The session type the page asks for. */
  readonly asked: SessionType;
  /** The type the session says it has, or `none` where the browser has no session. */
  readonly type: string;
  /** The audio clock in seconds. It moves while sound can play. */
  readonly clock: number;
  readonly rate: number | null;
  readonly rebuilt: number;
  readonly piano: boolean;
  readonly status: SoundStatus;
}

/** A screen's sound with its rig open, so the sound check page can play one voice at a time. */
export interface Bench {
  readonly sound: Sound;
  /** Runs `run` with the rig and the audio clock, the way a cue is run. Does nothing while sound is blocked. */
  play(run: (rig: Rig, now: number) => void): void;
}

export interface SoundEngine {
  /** The sound for one mounted screen. Its `hush` stops what that screen queued and nothing else. */
  screen(): Sound;
  bench(): Bench;
  /** How long sound takes to reach the ear, in seconds, as each screen's `Sound` says it. The iOS app's haptics wait this long. */
  latency(): number;
  /** Call on every finger down and key down, before the screen's own handlers. It runs the recovery rules. */
  tapped(): void;
  /**
   * Call on every click and key up, before the screen's own handlers. This is the part of
   * a tap a phone starts sound in, so the wait for a context counts from here.
   */
  lifted(): void;
  /** Call when the page is shown or hidden. */
  shown(visible: boolean): void;
  /** Loads the piano. Until it resolves true, a synth plays lesson notes. */
  load(loader: () => Promise<ReadonlyMap<number, AudioBuffer>>): Promise<boolean>;
  status(): SoundStatus;
  /** Calls `listener` when the status or the log changes. Returns a function that stops it. */
  subscribe(listener: () => void): () => void;
  /** The last `LOG_LINES` things that happened to sound, oldest first. */
  log(): readonly string[];
  facts(): SoundFacts;
  /** Throws the context away. The next sound makes a new one. The samples are kept. */
  reset(why: string): void;
  /**
   * Asks the session for another type and throws the context away, so the next sound
   * starts under the new type. Call it inside a tap.
   */
  setSessionType(type: SessionType): void;
}

/** Fade is what a note gets unless it asks: it is the release picked for lessons, for keys the learner taps, and for a stop's note. */
const shapeOf = (shape: NoteOptions['shape']): NoteRelease => (shape === 'ring' ? RING : shape === undefined || shape === 'fade' ? FADE : shape);

export function createSoundEngine(env: SoundEnv, options: SoundOptions = {}): SoundEngine {
  let ctx: AudioContext | null = null;
  let asked: SessionType = options.session ?? SESSION.web;
  /** False between the page being hidden and shown again. */
  let visible = true;
  let blocked = false;
  let rebuilt = 0;
  let hiss: AudioBuffer | null = null;
  let samples: ReadonlyMap<number, AudioBuffer> | null = null;
  let sessionHeard = false;
  /** Every output a screen has made and not hushed. */
  const outs = new Set<GainNode>();
  const lines: string[] = [];
  const listeners = new Set<() => void>();

  const tell = () => {
    for (const listener of [...listeners]) listener();
  };
  const log = (text: string) => {
    lines.push(`${env.stamp()} ${text}`);
    if (lines.length > LOG_LINES) lines.splice(0, lines.length - LOG_LINES);
    tell();
  };

  /** Unplugs every screen's output, so nothing already queued can play. Each screen makes a new one at its next sound. */
  const dropAll = () => {
    for (const out of [...outs]) drop(out);
  };

  /** Asks the session for the type and says in the log what the session answered. */
  const askSession = () => {
    const session = env.session();
    if (!session) return;
    try {
      session.type = asked;
      log(`session type ${asked} asked for, the session says ${session.type ?? 'nothing'}`);
    } catch {
      log(`the audio session refused the ${asked} type`);
    }
    if (!sessionHeard) {
      sessionHeard = true;
      session.addEventListener?.('statechange', () => log(`session ${session.state ?? 'no state'}`));
    }
  };

  /** The context, made at the first call. Null where the browser has no Web Audio. */
  const ac = (): AudioContext | null => {
    if (ctx) return ctx;
    // The type has to be set before the context starts.
    askSession();
    const make = (): AudioContext | null => {
      try {
        return env.makeContext();
      } catch {
        return null;
      }
    };
    const c = make();
    if (!c) {
      log('no audio context could be made');
      return null;
    }
    ctx = c;
    log(`new context, ${c.state}, ${c.sampleRate} Hz`);
    let was: string = c.state;
    c.addEventListener('statechange', () => {
      const from = was;
      was = c.state;
      const took = c === ctx && c.state === 'running' && starting ? `, ${Math.round(env.now() - starting.at)} ms after the ${starting.lifted ? 'tap' : 'finger went down'}` : '';
      log(`context ${c.state}${took}${c === ctx ? '' : ' (an old one)'}`);
      if (c !== ctx) return;
      if (c.state === 'running') {
        // The wait for a resume is over. A stop after this is a new one, with its own wait.
        pending = null;
        starting = null;
        if (blocked) {
          blocked = false;
          tell();
        }
      } else if (c.state !== 'closed') {
        // On an iPhone a resume asked for while the context is interrupted ends the
        // interruption and leaves the context suspended, and a second resume is what starts
        // it. Asking again here saves waiting for the finger to lift or for another tap.
        if (from === 'interrupted' && c.state === 'suspended' && visible) resume(c, 'the interruption ended');
        // The browser stopped it: a phone call, another app, the page in the background.
        // If it has not come back by itself shortly, sound needs a tap, and what was queued
        // is no use.
        for (const out of outs) dropLate(c, out);
        arm(c);
      }
    });
    return c;
  };

  const rebuild = (why: string) => {
    const old = ctx;
    if (!old) return;
    log(`rebuild: ${why}`);
    ctx = null;
    seen = null;
    pending = null;
    starting = null;
    rebuilt += 1;
    dropAll();
    try {
      old.close().catch(() => undefined);
    } catch {
      // Closed already.
    }
    tell();
  };

  const resume = (c: AudioContext, why: string) => {
    log(`resume, ${why}, while ${c.state}`);
    try {
      c.resume().catch((error: unknown) => log(`resume failed: ${error instanceof Error ? error.name : 'unknown'}`));
    } catch {
      log('resume threw');
    }
  };

  /** Unplugs an output. Nothing queued on it can play. */
  const drop = (out: GainNode) => {
    if (!outs.delete(out)) return;
    try {
      out.disconnect();
    } catch {
      // Its context is closed. Nothing is playing through it.
    }
  };
  /** Drops what is queued on an output if its context still isn't running when it would be heard late. */
  const dropLate = (c: AudioContext, out: GainNode) => {
    env.later(() => {
      if (c !== ctx || c.state !== 'running') drop(out);
    }, LATE_AFTER);
  };

  /** The one wait for a resume to take. It throws nothing away: it only says sound is off. */
  let pending: object | null = null;
  const arm = (c: AudioContext) => {
    const mine = (pending = {});
    env.later(() => {
      if (pending !== mine) return;
      pending = null;
      if (ctx !== c || c.state === 'running' || blocked) return;
      blocked = true;
      dropAll();
      log(`still ${c.state} after ${LATE_AFTER} ms: sounds are dropped until it runs`);
    }, LATE_AFTER);
  };

  /** Whether a finger or a key is down. Nothing asked for then counts as a tap yet. */
  let down = false;
  /** The tap the context is being started for, from the moment the finger lifted once it has. Null once the context runs. */
  let starting: { at: number; lifted: boolean } | null = null;

  /** What the last tap saw. */
  let seen: { c: AudioContext; t: number; at: number; running: boolean } | null = null;
  let lastSessionFix = -Infinity;

  const tapped = () => {
    down = true;
    const c = ctx;
    if (!c) return;
    const at = env.now();
    if (c.state === 'running') {
      // A clock that has never moved may be a phone still waking its speakers, so it gets as long as a slow start does.
      const limit = c.currentTime === 0 ? STUCK_AFTER : FROZEN_AFTER;
      if (seen && seen.c === c && seen.running && at - seen.at > limit && c.currentTime === seen.t) {
        rebuild(`running, but the audio clock stood at ${c.currentTime.toFixed(3)} for ${Math.round(at - seen.at)} ms`);
        return;
      }
      // Only a session that says it was interrupted. On iOS 27 the session has no state at
      // all, and reading that as "not active" would rebuild the context at every tap.
      if (env.session()?.state === 'interrupted' && seen && seen.c === c && at - lastSessionFix > SESSION_FIX_EVERY) {
        lastSessionFix = at;
        rebuild('the audio session says interrupted under a running context');
        return;
      }
    } else {
      resume(c, 'finger down');
      if (!pending) arm(c);
    }
    // A running clock still at the reading an earlier tap saw keeps that tap's time, so taps
    // closer together than the limit add up to it.
    if (seen && seen.c === c && seen.running && c.state === 'running' && c.currentTime === seen.t) return;
    seen = { c, t: c.currentTime, at, running: c.state === 'running' };
  };

  /** A tap asks for sound. `create` false only starts a context that exists. */
  const wake = (create: boolean) => {
    const at = env.now();
    if (!down && ctx && ctx.state !== 'running' && starting?.lifted && at - starting.at >= STUCK_AFTER) {
      rebuild(`still ${ctx.state} ${Math.round(at - starting.at)} ms after a tap`);
      // This tap starts its successor.
      ac();
    }
    const c = create ? ac() : ctx;
    if (!c) return;
    // A tap is the one thing that can start sound, so what it asks for is not dropped.
    if (blocked) {
      blocked = false;
      tell();
    }
    if (c.state === 'running') return;
    // The first tap is the one the wait counts from. Taps after it don't start it over.
    if (!starting || (!down && !starting.lifted)) starting = { at, lifted: !down };
    resume(c, 'tap');
    arm(c);
  };
  const lifted = () => {
    down = false;
    wake(false);
  };

  const shown = (now: boolean) => {
    visible = now;
    // No context starts while the page is hidden, so that time says nothing about being stuck.
    starting = null;
    const c = ctx;
    log(`page ${visible ? 'visible' : 'hidden'}${c ? `, context ${c.state}, clock ${c.currentTime.toFixed(3)}` : ''}`);
    if (!visible || !c || c.state === 'running') return;
    resume(c, 'page back');
    arm(c);
  };

  /** The context to play a sound on, or null when the sound is to be dropped. */
  const ask = (): AudioContext | null => {
    if (blocked) return null;
    const c = ac();
    if (!c || c.state === 'closed') return null;
    if (c.state !== 'running' && !pending) {
      resume(c, 'a sound was asked for');
      arm(c);
    }
    return c;
  };

  const status = (): SoundStatus => (blocked ? 'blocked' : ctx ? 'on' : 'idle');

  const bench = (): Bench => {
    let out: GainNode | null = null;
    let trim: GainNode | null = null;
    /** Every output this screen has made, since a sound asked for while the context starts has one of its own. */
    const mine = new Set<GainNode>();
    const rigFor = (c: AudioContext): Rig => {
      const output = (): GainNode => {
        if (out && outs.has(out) && out.context === c) return out;
        out = c.createGain();
        out.connect(c.destination);
        outs.add(out);
        mine.add(out);
        trim = null;
        if (c.state !== 'running') dropLate(c, out);
        return out;
      };
      return {
        context: c,
        out: output,
        cues: () => {
          const master = output();
          if (!trim) {
            trim = c.createGain();
            trim.gain.value = CUE_LEVEL;
            trim.connect(master);
          }
          return trim;
        },
        hiss: () => (hiss ??= makeHiss(c, env.random)),
        random: env.random,
        sample: (anchor) => samples?.get(anchor),
      };
    };
    const play = (run: (rig: Rig, now: number) => void) => {
      const c = ask();
      if (!c) return;
      // Queued on a context that hasn't started, each sound can be dropped on its own.
      if (c.state !== 'running') out = null;
      run(rigFor(c), c.currentTime);
    };
    const cues: Cues = {
      right: (at) => play((rig, now) => cue.right(rig, now, at)),
      wrong: (at) => play((rig, now) => cue.wrong(rig, now, at)),
      fill: (note, at, flag, inks) => play((rig, now) => cue.fill(rig, now, note, at, flag, inks)),
      card: (at, leap) => play((rig, now) => cue.card(rig, now, at, leap)),
      slot: (at) => play((rig, now) => cue.slot(rig, now, at)),
      chip: (at) => play((rig, now) => cue.chip(rig, now, at)),
      headStart: (at) => play((rig, now) => cue.headStart(rig, now, at)),
      five: (at) => play((rig, now) => cue.five(rig, now, at)),
      stats: (at) => play((rig, now) => cue.stats(rig, now, at)),
      streak: (at) => play((rig, now) => cue.streak(rig, now, at)),
      week: (days, at) => play((rig, now) => cue.week(rig, now, days, at)),
      barFull: (at) => play((rig, now) => cue.barFull(rig, now, at)),
      reveal: (at) => play((rig, now) => cue.reveal(rig, now, at)),
      climb: (steps, sign, at) => play((rig, now) => cue.climb(rig, now, steps, sign, at)),
      lanterns: (at, still, count) => play((rig, now) => cue.lanterns(rig, now, at, still, count)),
      beat: (strong, at) => play((rig, now) => cue.beat(rig, now, strong, at)),
      question: (at) => play((rig, now) => cue.question(rig, now, at)),
      times: cue.CUE_TIMES,
    };
    const sound: Sound = {
      wake: () => wake(true),
      get awake() {
        return !blocked && ctx?.state === 'running';
      },
      now: () => ctx?.currentTime ?? 0,
      hush() {
        const old = [...mine].filter((node) => outs.delete(node));
        mine.clear();
        out = null;
        trim = null;
        if (old.length === 0) return;
        for (const node of old) {
          try {
            node.gain.setTargetAtTime(0, node.context.currentTime, 0.03);
          } catch {
            // Its context is closed.
          }
        }
        env.later(() => {
          for (const node of old) {
            try {
              node.disconnect();
            } catch {
              // Its context is closed.
            }
          }
        }, HUSH_MS);
      },
      latency: () => Math.min(MAX_LATENCY, Math.max(0, Number(ctx?.outputLatency) || 0)),
      note: (midi, options = {}) => play((rig, now) => tone(rig, midi, (options.from ?? now) + (options.when ?? 0), options.length, options.level, shapeOf(options.shape))),
      cues,
    };
    return { sound, play };
  };

  return {
    screen: () => bench().sound,
    latency: () => Math.min(MAX_LATENCY, Math.max(0, Number(ctx?.outputLatency) || 0)),
    bench,
    tapped,
    lifted,
    shown,
    async load(loader) {
      try {
        const loaded = await loader();
        samples = loaded;
        log(`piano loaded, ${loaded.size} samples`);
        return true;
      } catch (error) {
        // The synth stays.
        log(`piano not loaded: ${error instanceof Error ? error.message : 'unknown'}`);
        return false;
      }
    },
    status,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    log: () => [...lines],
    facts: () => ({
      context: ctx?.state ?? 'none',
      session: (() => {
        const session = env.session();
        return session ? (session.state ?? 'no state') : 'none';
      })(),
      asked,
      type: env.session()?.type ?? 'none',
      clock: ctx?.currentTime ?? 0,
      rate: ctx?.sampleRate ?? null,
      rebuilt,
      piano: samples !== null,
      status: status(),
    }),
    reset(why) {
      if (ctx) rebuild(why);
    },
    setSessionType(type) {
      asked = type;
      // An iPhone settles the category when sound starts, so a context that is already
      // running keeps the old one. The next sound makes a new context under the new type.
      if (ctx) rebuild(`the session type changed to ${type}`);
      if (env.session()) askSession();
      else log(`session type ${type} asked for, and this browser has no audio session`);
      tell();
    },
  };
}
