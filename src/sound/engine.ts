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
 * page asks for playback. Inside the iOS app the page asks for ambient, which never stops
 * the learner's music, and leaves the silent switch to the app's own code.
 */
export const SESSION: { readonly web: SessionType; readonly shell: SessionType } = { web: 'playback', shell: 'ambient' };

export interface SoundOptions {
  /** The session type to ask for. Left out, it is the web's. */
  readonly session?: SessionType;
}

/** A context that is still not running this long after it was asked to resume is stuck. */
export const STUCK_AFTER = 400;
/** A running context whose audio clock reads the same at two taps more than this far apart is frozen. */
export const FROZEN_AFTER = 600;
/** The least time between two rebuilds for a session that says it is interrupted. */
export const SESSION_FIX_EVERY = 5000;
export const LOG_LINES = 60;
/** The longest a picture waits for its sound. */
export const MAX_LATENCY = 0.3;
/** How long a hushed output takes to fall silent before it is unplugged. */
const HUSH_MS = 200;

/** `idle`: nothing has asked for sound yet. `on`: sound can be heard. `blocked`: sound was asked for and the browser will not play it until a tap. */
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
  /** Call on every finger down and key down, before the screen's own handlers. It runs the recovery rules. */
  tapped(): void;
  /** Call inside a tap. `create` false only resumes a context that exists. */
  wake(create: boolean): void;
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
    for (const out of outs) {
      try {
        out.disconnect();
      } catch {
        // Its context is closed. Nothing is playing through it.
      }
    }
    outs.clear();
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
      log(`context ${c.state}${c === ctx ? '' : ' (an old one)'}`);
      if (c !== ctx) return;
      if (c.state === 'running') {
        // The wait for a resume is over. A stop after this is a new one, with its own wait.
        if (pending?.c === c) pending = null;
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
        // If it has not come back by itself shortly, sound needs a tap.
        arm(c, false);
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

  const block = () => {
    if (blocked) return;
    blocked = true;
    // Anything queued against a stopped clock would all play at once when it starts.
    dropAll();
    tell();
  };

  /** The one wait for a resume to take. `fix` is true when the resume was asked for inside a tap, where a context that still won't run is broken. */
  let pending: { c: AudioContext; fix: boolean } | null = null;
  const arm = (c: AudioContext, fix: boolean) => {
    if (pending && pending.c === c && (pending.fix || !fix)) return;
    const mine = (pending = { c, fix });
    env.later(() => {
      if (pending !== mine) return;
      pending = null;
      if (ctx !== c || c.state === 'running') return;
      if (fix) rebuild(`still ${c.state} ${STUCK_AFTER} ms after a resume inside a tap`);
      else log(`still ${c.state}: waiting for a tap`);
      block();
    }, STUCK_AFTER);
  };

  /** What the last tap saw. */
  let seen: { c: AudioContext; t: number; at: number; running: boolean } | null = null;
  let lastSessionFix = -Infinity;

  const tapped = () => {
    const c = ctx;
    if (!c) return;
    const at = env.now();
    if (c.state === 'running') {
      if (seen && seen.c === c && seen.running && at - seen.at > FROZEN_AFTER && c.currentTime === seen.t) {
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
      resume(c, 'tap');
      arm(c, true);
    }
    // A running clock still at the reading an earlier tap saw keeps that tap's time, so taps
    // closer together than the limit add up to it.
    if (seen && seen.c === c && seen.running && c.state === 'running' && c.currentTime === seen.t) return;
    seen = { c, t: c.currentTime, at, running: c.state === 'running' };
  };

  const wake = (create: boolean) => {
    const c = create ? ac() : ctx;
    if (!c) return;
    // A tap is the one thing that can start sound, so what it asks for is not dropped.
    if (blocked) {
      blocked = false;
      tell();
    }
    if (c.state !== 'running') {
      resume(c, 'tap');
      arm(c, true);
    }
  };

  const shown = (now: boolean) => {
    visible = now;
    const c = ctx;
    log(`page ${visible ? 'visible' : 'hidden'}${c ? `, context ${c.state}, clock ${c.currentTime.toFixed(3)}` : ''}`);
    if (!visible || !c || c.state === 'running') return;
    resume(c, 'page back');
    arm(c, false);
  };

  /** The context to play a sound on, or null when the sound is to be dropped. */
  const ask = (): AudioContext | null => {
    if (blocked) return null;
    const c = ac();
    if (!c || c.state === 'closed') return null;
    if (c.state !== 'running' && !pending) {
      resume(c, 'a sound was asked for');
      arm(c, false);
    }
    return c;
  };

  const status = (): SoundStatus => (blocked ? 'blocked' : ctx ? 'on' : 'idle');

  const bench = (): Bench => {
    let out: GainNode | null = null;
    let trim: GainNode | null = null;
    const rigFor = (c: AudioContext): Rig => {
      const output = (): GainNode => {
        if (out && outs.has(out) && out.context === c) return out;
        out = c.createGain();
        out.connect(c.destination);
        outs.add(out);
        trim = null;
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
      if (c) run(rigFor(c), c.currentTime);
    };
    const cues: Cues = {
      right: (at) => play((rig, now) => cue.right(rig, now, at)),
      wrong: (at) => play((rig, now) => cue.wrong(rig, now, at)),
      fill: (note, at) => play((rig, now) => cue.fill(rig, now, note, at)),
      card: (at) => play((rig, now) => cue.card(rig, now, at)),
      slot: (at) => play((rig, now) => cue.slot(rig, now, at)),
      chip: (at) => play((rig, now) => cue.chip(rig, now, at)),
      stats: (at) => play((rig, now) => cue.stats(rig, now, at)),
      streak: (at) => play((rig, now) => cue.streak(rig, now, at)),
      week: (days, at) => play((rig, now) => cue.week(rig, now, days, at)),
      barFull: (at) => play((rig, now) => cue.barFull(rig, now, at)),
      reveal: (at) => play((rig, now) => cue.reveal(rig, now, at)),
      times: cue.CUE_TIMES,
    };
    const sound: Sound = {
      wake: () => wake(true),
      get awake() {
        return !blocked && ctx?.state === 'running';
      },
      now: () => ctx?.currentTime ?? 0,
      hush() {
        const old = out;
        out = null;
        trim = null;
        if (!old || !outs.has(old)) return;
        outs.delete(old);
        try {
          old.gain.setTargetAtTime(0, old.context.currentTime, 0.03);
        } catch {
          // Its context is closed.
        }
        env.later(() => {
          try {
            old.disconnect();
          } catch {
            // Its context is closed.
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
    bench,
    tapped,
    wake,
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
