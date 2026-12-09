/**
 * The sound engine's rules: one context made late, the path every sound takes to the
 * speakers, a screen's hush, and above all how sound comes back when the context is stuck.
 * The failure these rules were written for: on an iPhone, sound stopped and only closing
 * the app brought it back.
 */
import { describe, expect, it } from 'vitest';
import { FROZEN_AFTER, LATE_AFTER, LOG_LINES, MAX_LATENCY, SESSION, SESSION_FIX_EVERY, SESSION_TYPES, STUCK_AFTER, createSoundEngine } from '../../src/sound/engine';
import type { SessionType, SoundEngine } from '../../src/sound/engine';
import type { Sound } from '../../src/core/controller';
import { ANCHORS, CUE_LEVEL, FADE, RING, hz } from '../../src/sound/voices';
import { fakeEnv, fakeSession, pathsFrom } from '../support/audio';
import type { FakeEnv, FakeNode } from '../support/audio';

const start = (set: (env: FakeEnv) => void = () => {}) => {
  const env = fakeEnv();
  set(env);
  const engine = createSoundEngine(env);
  return { env, engine, sound: engine.screen() };
};
/** A whole tap, as the page and a screen hear it: the finger down, the finger up, then what the screen does. */
const tap = (engine: SoundEngine, sound: Sound, then: () => void = () => {}) => {
  engine.tapped();
  sound.wake();
  engine.lifted();
  sound.wake();
  then();
};
const samples = () => new Map(ANCHORS.map((anchor) => [anchor, { anchor } as unknown as AudioBuffer]));
const said = (engine: { log(): readonly string[] }, text: string) => engine.log().filter((line) => line.includes(text)).length;

describe('the audio context', () => {
  it('is not made until something asks for sound', () => {
    const { env, engine, sound } = start();
    engine.tapped();
    engine.lifted();
    engine.shown(true);
    expect(sound.awake).toBe(false);
    expect(sound.now()).toBe(0);
    expect(env.made).toHaveLength(0);
    expect(engine.status()).toBe('idle');
    sound.cues.right();
    expect(env.made).toHaveLength(1);
    expect(engine.status()).toBe('on');
  });

  it('is one context for every screen', () => {
    const { env, engine, sound } = start();
    sound.note(60);
    engine.screen().cues.wrong();
    engine.screen().wake();
    expect(env.made).toHaveLength(1);
  });

  it('asks the audio session for playback before the context is made, so the silent switch does not mute it', () => {
    const { env, sound } = start((e) => {
      e.theSession = fakeSession();
      const make = e.makeContext.bind(e);
      e.makeContext = () => {
        expect(e.theSession?.type).toBe('playback');
        return make();
      };
    });
    sound.wake();
    expect(env.made).toHaveLength(1);
    expect(env.theSession?.type).toBe('playback');
  });

  it('a session that refuses the type, or no session at all, stops nothing', () => {
    const refusing = fakeSession();
    Object.defineProperty(refusing, 'type', {
      set() {
        throw new Error('no');
      },
    });
    for (const session of [refusing, undefined]) {
      const { env, sound } = start((e) => (e.theSession = session));
      sound.cues.right();
      expect(env.context.sources.length).toBeGreaterThan(0);
    }
  });

  it('a browser with no Web Audio plays nothing and throws nothing', () => {
    for (const set of [(e: FakeEnv) => void (e.hasAudio = false), (e: FakeEnv) => void (e.makeContext = () => { throw new Error('no'); })]) {
      const { engine, sound } = start(set);
      sound.wake();
      sound.note(60);
      sound.cues.reveal();
      sound.hush();
      expect(sound.awake).toBe(false);
      expect(sound.latency()).toBe(0);
      expect(said(engine, 'no audio context could be made')).toBeGreaterThan(0);
    }
  });
});

describe('the way to the speakers', () => {
  it('a cue goes through the cue gain and then the screen output, and a piano note through the output alone', async () => {
    const { env, engine, sound } = start();
    await engine.load(() => Promise.resolve(samples()));
    sound.cues.slot();
    sound.note(60);
    const [cueSource, pianoSource] = [env.context.sources[0], env.context.sources.at(-1)];
    if (!cueSource || !pianoSource) throw new Error('no sources');
    const cuePath = pathsFrom(cueSource);
    expect(cuePath).toHaveLength(1);
    // The voice's own gain, the cue gain, the screen's output, then the speakers.
    expect(cuePath[0]?.map((node) => node.kind)).toEqual(['gain', 'gain', 'gain']);
    expect(cuePath[0]?.[1]?.gain.value).toBe(CUE_LEVEL);
    const pianoPath = pathsFrom(pianoSource);
    expect(pianoPath[0]?.map((node) => node.kind)).toEqual(['gain', 'gain']);
    // Both end in the same output.
    expect(pianoPath[0]?.[1]).toBe(cuePath[0]?.[2]);
  });

  it('makes the output and the cue gain at the first sound, not before', () => {
    const { env, sound } = start();
    sound.wake();
    expect(env.context.nodes).toHaveLength(0);
  });

  it('a note is let go the lesson way unless it asks for the long ring', async () => {
    const { env, engine, sound } = start();
    await engine.load(() => Promise.resolve(samples()));
    sound.note(60);
    sound.note(60, { shape: 'ring' });
    sound.note(60, { shape: 'fade' });
    sound.note(60, { shape: { release: 0.5, at: 0.5 } });
    const releases = env.context.nodes.filter((node) => node.kind === 'gain' && node.gain.calls.some((call) => call[0] === 'setTargetAtTime')).map((node) => node.gain.calls.find((call) => call[0] === 'setTargetAtTime'));
    expect(releases).toEqual([
      ['setTargetAtTime', 0, 1.4 * FADE.at, FADE.release],
      ['setTargetAtTime', 0, 1.4 * RING.at, RING.release],
      ['setTargetAtTime', 0, 1.4 * FADE.at, FADE.release],
      ['setTargetAtTime', 0, 1.4 * 0.5, 0.5],
    ]);
  });

  it('a note counts `when` from now, or from the clock time it is given', async () => {
    const { env, engine, sound } = start();
    await engine.load(() => Promise.resolve(samples()));
    sound.wake();
    env.context.currentTime = 10;
    sound.note(60, { when: 0.5 });
    sound.note(60, { when: 0.5, from: 3 });
    expect(env.context.sources.map((node) => node.started?.at)).toEqual([10.5, 3.5]);
  });

  it('plays the synth until the piano has loaded, and when it fails to load', async () => {
    const { env, engine, sound } = start();
    sound.note(69);
    expect(env.context.oscillators.map((node) => node.frequency.value)).toEqual([hz(69), hz(69) * 2, hz(69) * 3]);
    expect(await engine.load(() => Promise.reject(new Error('A4: 404')))).toBe(false);
    expect(engine.facts().piano).toBe(false);
    expect(said(engine, 'piano not loaded: A4: 404')).toBe(1);
    sound.note(69);
    expect(env.context.oscillators).toHaveLength(6);
    expect(await engine.load(() => Promise.resolve(samples()))).toBe(true);
    sound.note(69);
    expect(env.context.oscillators).toHaveLength(6);
    expect(env.context.sources.at(-1)?.kind).toBe('buffer');
  });

  it('reports how late sound reaches the ear, capped, and 0 when the browser does not say', () => {
    const { env, sound } = start();
    sound.wake();
    expect(sound.latency()).toBe(0);
    env.context.outputLatency = 0.12;
    expect(sound.latency()).toBe(0.12);
    env.context.outputLatency = 2;
    expect(sound.latency()).toBe(MAX_LATENCY);
    env.context.outputLatency = Number.NaN;
    expect(sound.latency()).toBe(0);
    env.context.outputLatency = -1;
    expect(sound.latency()).toBe(0);
  });
});

describe('a screen and its hush', () => {
  it('hush fades and unplugs what this screen queued and leaves another screen alone', () => {
    const { env, engine, sound } = start();
    const other = engine.screen();
    sound.cues.right();
    other.cues.wrong();
    const outputs = env.context.destination.context.nodes.filter((node) => node.to.includes(env.context.destination));
    expect(outputs).toHaveLength(2);
    const [mine, theirs] = outputs;
    env.context.currentTime = 4;
    sound.hush();
    expect(mine?.gain.calls.at(-1)).toEqual(['setTargetAtTime', 0, 4, 0.03]);
    // It is unplugged only once the 30 ms fade has had 200 ms, so the cut makes no click.
    env.advance(199);
    expect(mine?.disconnected).toBe(false);
    env.advance(1);
    expect(mine?.disconnected).toBe(true);
    expect(theirs?.disconnected).toBe(false);
    expect(theirs?.gain.calls).toEqual([]);
  });

  it('after a hush the next sound gets a new output and a new cue gain', () => {
    const { env, sound } = start();
    sound.cues.right();
    sound.hush();
    sound.cues.right();
    const gains = env.context.nodes.filter((node) => node.kind === 'gain' && node.gain.calls.some((call) => call[0] === 'value' && call[1] === CUE_LEVEL));
    expect(gains).toHaveLength(2);
    // Two outputs were made. The hushed one is unplugged 200 ms on, and the new one stays.
    const outputs = env.context.nodes.filter((node) => node.to.includes(env.context.destination));
    expect(outputs).toHaveLength(2);
    env.advance(200);
    expect(outputs.map((node) => node.disconnected)).toEqual([true, false]);
  });

  it('a hush with nothing queued does nothing, twice over', () => {
    const { env, sound } = start();
    sound.hush();
    sound.wake();
    sound.hush();
    sound.hush();
    expect(env.context.nodes).toHaveLength(0);
    expect(env.waiting).toBe(0);
  });
});

describe('a context that will not run', () => {
  it('a tap resumes it', () => {
    const { env, engine, sound } = start((e) => (e.startAs = 'suspended'));
    sound.wake();
    expect(env.context.resumes).toBe(1);
    expect(sound.awake).toBe(true);
    env.advance(STUCK_AFTER + 1);
    expect(env.made).toHaveLength(1);
    expect(engine.status()).toBe('on');
  });

  it(`still not running ${STUCK_AFTER} ms after a tap: the next tap throws the context away and makes one that works`, () => {
    const { env, engine, sound } = start((e) => {
      e.startAs = 'suspended';
      e.resumeMode = 'ignored';
    });
    tap(engine, sound, () => sound.cues.right());
    const stuck = env.context;
    env.advance(STUCK_AFTER - 1);
    tap(engine, sound);
    expect(stuck.closed).toBe(0);
    // Past the wait, and still nothing is thrown away without a tap, or while the finger is down.
    env.advance(STUCK_AFTER);
    expect(stuck.closed).toBe(0);
    engine.tapped();
    sound.wake();
    expect(stuck.closed).toBe(0);
    // The new one answers its resume, inside the same tap.
    env.resumeMode = 'works';
    engine.lifted();
    expect(stuck.closed).toBe(1);
    expect(engine.facts().rebuilt).toBe(1);
    expect(said(engine, 'rebuild: still suspended')).toBe(1);
    sound.wake();
    sound.cues.right();
    expect(env.made).toHaveLength(2);
    expect(sound.awake).toBe(true);
    expect(engine.status()).toBe('on');
    expect(env.context.sources.length).toBeGreaterThan(0);
    env.advance(STUCK_AFTER * 3);
    expect(env.made).toHaveLength(2);
  });

  it('a stop long after a start has its own wait: the tap that finds it is not the second one', () => {
    const { env, engine, sound } = start((e) => (e.startAs = 'suspended'));
    tap(engine, sound);
    env.advance(60_000);
    env.context.resumeMode = 'ignored';
    env.context.become('interrupted');
    tap(engine, sound);
    expect(engine.facts().rebuilt).toBe(0);
    env.advance(STUCK_AFTER);
    tap(engine, sound);
    expect(engine.facts().rebuilt).toBe(1);
  });

  it('time the page spends hidden does not count as being stuck', () => {
    const { env, engine, sound } = start((e) => {
      e.startAs = 'suspended';
      e.resumeMode = 'ignored';
    });
    tap(engine, sound);
    engine.shown(false);
    env.advance(STUCK_AFTER * 10);
    engine.shown(true);
    tap(engine, sound);
    expect(engine.facts().rebuilt).toBe(0);
  });

  it('a finger down on a stopped context resumes it', () => {
    const { env, engine, sound } = start();
    sound.wake();
    env.context.resumeMode = 'ignored';
    env.context.become('interrupted');
    engine.tapped();
    expect(env.context.resumes).toBe(1);
  });

  it('a resume that takes is not a rebuild, however late the answer comes inside the wait', () => {
    const { env, engine, sound } = start((e) => {
      e.startAs = 'suspended';
      e.resumeMode = 'ignored';
    });
    tap(engine, sound);
    env.advance(STUCK_AFTER - 10);
    env.context.become('running');
    env.advance(100);
    tap(engine, sound);
    expect(engine.facts().rebuilt).toBe(0);
    expect(engine.status()).toBe('on');
  });

  it('a resume the browser rejects is logged and stops nothing', async () => {
    const { env, engine, sound } = start((e) => {
      e.startAs = 'suspended';
      e.resumeMode = 'rejects';
    });
    tap(engine, sound);
    await Promise.resolve();
    await Promise.resolve();
    expect(said(engine, 'resume failed: NotAllowedError')).toBeGreaterThan(0);
    env.advance(STUCK_AFTER);
    tap(engine, sound);
    expect(engine.facts().rebuilt).toBe(1);
  });

  it('a sound asked for outside a tap is queued while the resume is tried, then dropped: no rebuild', () => {
    const { env, engine, sound } = start((e) => {
      e.startAs = 'suspended';
      e.resumeMode = 'ignored';
    });
    // No tap yet: a screen asks for a cue as it opens.
    sound.cues.right();
    expect(env.context.resumes).toBe(1);
    const queued = env.context.sources.length;
    expect(queued).toBeGreaterThan(0);
    const output = env.context.nodes.find((node) => node.to.includes(env.context.destination));
    // More sounds inside the wait do not ask again.
    sound.cues.right();
    expect(env.context.resumes).toBe(1);
    env.advance(LATE_AFTER);
    expect(engine.facts().rebuilt).toBe(0);
    expect(engine.status()).toBe('blocked');
    expect(sound.awake).toBe(false);
    // What was queued against the stopped clock can no longer play.
    expect(output?.disconnected).toBe(true);
    // While blocked, a sound is dropped: nothing is made.
    const before = env.context.nodes.length;
    sound.cues.card();
    sound.note(60);
    expect(env.context.nodes.length).toBe(before);
    expect(env.context.resumes).toBe(1);
  });

  it('the tap that turns sound on is heard: what it asks for is not dropped', () => {
    const { env, engine, sound } = start((e) => {
      e.startAs = 'suspended';
      e.resumeMode = 'ignored';
    });
    sound.cues.right();
    env.advance(LATE_AFTER);
    expect(engine.status()).toBe('blocked');
    const before = env.context.sources.length;
    sound.wake();
    // A browser answers a resume a moment later. The cue is asked for before that, in the same tap.
    expect(env.context.state).toBe('suspended');
    sound.cues.right();
    expect(env.context.sources.length).toBeGreaterThan(before);
    env.context.become('running');
    expect(engine.status()).toBe('on');
    env.advance(LATE_AFTER);
    expect(env.made).toHaveLength(1);
    expect(engine.facts().rebuilt).toBe(0);
  });

  it('a context the browser stops by itself gets a moment to come back, then needs a tap', () => {
    const { env, engine, sound } = start();
    sound.cues.right();
    // A phone call.
    env.context.become('interrupted');
    expect(engine.status()).toBe('on');
    env.advance(LATE_AFTER);
    expect(engine.status()).toBe('blocked');
    expect(engine.facts().rebuilt).toBe(0);
    // The call ends and the browser resumes it without a tap.
    env.context.become('running');
    expect(engine.status()).toBe('on');
    // Stopped again, and back inside the wait: sound is never called off.
    env.context.become('interrupted');
    env.advance(LATE_AFTER - 50);
    env.context.become('running');
    env.advance(LATE_AFTER);
    expect(engine.status()).toBe('on');
  });

  it('a resume inside a tap that takes ends its wait: a stop soon after is the browser\'s, and rebuilds nothing', () => {
    const { env, engine, sound } = start((e) => {
      e.startAs = 'suspended';
      e.resumeMode = 'ignored';
    });
    sound.wake();
    expect(env.context.state).toBe('suspended');
    env.advance(100);
    env.context.become('running');
    // The phone is locked 200 ms after the tap, inside the tap's 400 ms.
    env.advance(100);
    env.context.become('interrupted');
    env.advance(LATE_AFTER - 1);
    expect(engine.status()).toBe('on');
    env.advance(1);
    expect(engine.status()).toBe('blocked');
    expect(engine.facts().rebuilt).toBe(0);
    expect(env.made).toHaveLength(1);
  });

  it('a sound asked for on a closed context is dropped', () => {
    const { env, sound } = start();
    sound.wake();
    env.context.state = 'closed';
    sound.cues.right();
    expect(env.context.nodes).toHaveLength(0);
  });
});

describe('a phone that takes a while to start sound', () => {
  /** A phone whose context starts only for a lifted finger, `startsIn` ms after it. */
  const phone = (startsIn: number) => {
    const made = start((e) => {
      e.startAs = 'suspended';
      e.resumeMode = 'slow';
      e.startsIn = startsIn;
      e.allowed = false;
    });
    const { env, engine, sound } = made;
    /** A tap on a key held for `hold` ms. The note is asked for when the finger lifts, as on the app's keys. Returns the note's source. */
    const key = (hold: number) => {
      engine.tapped();
      sound.wake();
      env.advance(hold);
      env.allowed = true;
      engine.lifted();
      sound.wake();
      sound.note(60);
      env.allowed = false;
      return env.context.sources.at(-1) as FakeNode;
    };
    return { ...made, key };
  };
  const plays = (source: FakeNode) => pathsFrom(source).length > 0;

  for (const ms of [100, 300]) {
    it(`a start of ${ms} ms: the first note is heard, that much late`, () => {
      const { env, engine, sound, key } = phone(ms);
      const note = key(80);
      env.advance(ms);
      expect(sound.awake).toBe(true);
      env.advance(LATE_AFTER * 3);
      expect(plays(note)).toBe(true);
      expect(engine.facts().rebuilt).toBe(0);
    });
  }

  for (const ms of [500, 700, 800, 1000, 1500, 3000]) {
    it(`a start of ${ms} ms, one tap: the note is dropped at ${LATE_AFTER} ms, the context is kept, and the next tap is heard at once`, () => {
      const { env, engine, sound, key } = phone(ms);
      const note = key(80);
      env.advance(LATE_AFTER - 1);
      expect(plays(note)).toBe(true);
      env.advance(1);
      expect(plays(note)).toBe(false);
      env.advance(ms - LATE_AFTER);
      expect(sound.awake).toBe(true);
      expect(env.made).toHaveLength(1);
      expect(said(engine, `context running, ${ms} ms after the tap`)).toBe(1);
      expect(plays(key(80))).toBe(true);
      expect(engine.facts().rebuilt).toBe(0);
    });

    it(`a start of ${ms} ms, a tap every 300 ms: the taps don't start it over`, () => {
      const { env, engine, sound, key } = phone(ms);
      const from = env.now() + 80;
      const taps: { at: number; note: FakeNode }[] = [];
      while (!sound.awake && env.now() < 20_000) {
        const note = key(80);
        taps.push({ at: env.now(), note });
        env.advance(220);
      }
      expect(env.now() - from).toBeLessThan(ms + 300);
      expect(env.made).toHaveLength(1);
      expect(engine.facts().rebuilt).toBe(0);
      // Only a note asked for a moment before is heard. The rest don't come late, all at once.
      env.advance(LATE_AFTER);
      for (const { at, note } of taps) expect(plays(note), `the tap at ${at}`).toBe(from + ms - at <= LATE_AFTER);
      expect(plays(key(80))).toBe(true);
    });
  }

  it('a finger held 500 ms before it lifts: the first note is heard, and nothing is thrown away', () => {
    const { env, engine, sound, key } = phone(0);
    const note = key(500);
    env.advance(0);
    expect(sound.awake).toBe(true);
    env.advance(LATE_AFTER * 2);
    expect(plays(note)).toBe(true);
    expect(engine.facts().rebuilt).toBe(0);
    expect(said(engine, 'context running, 0 ms after the tap')).toBe(1);
  });

  it(`a finger held past ${STUCK_AFTER} ms throws nothing away: the wait counts from the lift`, () => {
    const { env, engine, key } = phone(800);
    key(STUCK_AFTER * 2);
    env.advance(300);
    key(80);
    expect(engine.facts().rebuilt).toBe(0);
    expect(env.made).toHaveLength(1);
  });

  it(`a context that says it runs while its clock has yet to move gets ${STUCK_AFTER} ms, not ${FROZEN_AFTER}`, () => {
    const { env, engine, sound } = start();
    tap(engine, sound);
    env.advance(FROZEN_AFTER + 1);
    tap(engine, sound);
    env.advance(FROZEN_AFTER + 1);
    tap(engine, sound);
    expect(engine.facts().rebuilt).toBe(0);
    env.advance(STUCK_AFTER);
    engine.tapped();
    expect(engine.facts().rebuilt).toBe(1);
  });
});

describe('running and silent', () => {
  it(`a running context whose audio clock reads the same at two taps more than ${FROZEN_AFTER} ms apart is rebuilt at the second`, () => {
    const { env, engine, sound } = start();
    sound.wake();
    env.context.currentTime = 7.25;
    engine.tapped();
    env.advance(FROZEN_AFTER + 1);
    engine.tapped();
    expect(engine.facts().rebuilt).toBe(1);
    expect(said(engine, 'the audio clock stood at 7.250')).toBe(1);
    // The same tap's handler then makes a new context, inside the tap.
    sound.wake();
    sound.cues.right();
    expect(env.made).toHaveLength(2);
    expect(engine.status()).toBe('on');
  });

  it('taps closer together than the limit add up: a clock that stays put is rebuilt once the first reading is old enough', () => {
    const { env, engine, sound } = start();
    sound.wake();
    env.context.currentTime = 3.5;
    engine.tapped();
    env.advance(500);
    engine.tapped();
    expect(engine.facts().rebuilt).toBe(0);
    env.advance(500);
    engine.tapped();
    expect(engine.facts().rebuilt).toBe(1);
    expect(said(engine, 'the audio clock stood at 3.500 for 1000 ms')).toBe(1);
  });

  it('a clock that moved, taps close together, or a first tap are not a frozen clock', () => {
    const { env, engine, sound } = start();
    sound.wake();
    engine.tapped();
    env.advance(FROZEN_AFTER);
    engine.tapped();
    expect(engine.facts().rebuilt).toBe(0);
    env.advance(FROZEN_AFTER + 1);
    env.context.currentTime += 0.6;
    engine.tapped();
    env.advance(5000);
    env.context.currentTime += 5;
    engine.tapped();
    expect(engine.facts().rebuilt).toBe(0);
    expect(env.made).toHaveLength(1);
  });

  it('a tap while it was stopped does not count as a reading of a running clock', () => {
    const { env, engine, sound } = start();
    sound.wake();
    env.context.resumeMode = 'ignored';
    env.context.become('suspended');
    engine.tapped();
    // It comes back by itself. Its clock stood still while it was stopped, which is no fault.
    env.context.become('running');
    env.advance(FROZEN_AFTER + 1);
    engine.tapped();
    expect(engine.facts().rebuilt).toBe(0);
  });

  it('an audio session with no state, as on iOS 27, is never read as broken', () => {
    const { env, engine, sound } = start((e) => (e.theSession = fakeSession()));
    sound.wake();
    for (let tap = 0; tap < 20; tap++) {
      env.advance(SESSION_FIX_EVERY + 1);
      env.context.currentTime += 5;
      engine.tapped();
    }
    expect(engine.facts().rebuilt).toBe(0);
    expect(engine.facts().session).toBe('no state');
    expect(env.made).toHaveLength(1);
  });

  it('a session that says active, or suspended, under a running context is left alone too', () => {
    for (const state of ['active', 'inactive', 'suspended']) {
      const { env, engine, sound } = start((e) => (e.theSession = fakeSession(state)));
      sound.wake();
      for (let tap = 0; tap < 3; tap++) {
        env.advance(SESSION_FIX_EVERY + 1);
        env.context.currentTime += 5;
        engine.tapped();
      }
      expect(engine.facts().rebuilt).toBe(0);
    }
  });

  it(`a session that says interrupted under a running context is rebuilt, at most once in ${SESSION_FIX_EVERY} ms`, () => {
    const { env, engine, sound } = start((e) => (e.theSession = fakeSession('interrupted')));
    const tap = () => {
      sound.wake();
      env.context.currentTime += 1;
      engine.tapped();
    };
    sound.wake();
    engine.tapped();
    env.advance(1000);
    tap();
    expect(engine.facts().rebuilt).toBe(1);
    // The new context, with the session still saying interrupted.
    sound.wake();
    engine.tapped();
    env.advance(1000);
    tap();
    expect(engine.facts().rebuilt).toBe(1);
    env.advance(SESSION_FIX_EVERY);
    tap();
    expect(engine.facts().rebuilt).toBe(2);
  });
});

describe('a rebuild', () => {
  it('keeps the piano: its samples belong to no one context', async () => {
    const { env, engine, sound } = start();
    const loaded = samples();
    await engine.load(() => Promise.resolve(loaded));
    sound.note(60);
    engine.reset('a test');
    sound.note(60);
    expect(env.made).toHaveLength(2);
    expect(env.context.sources[0]?.buffer).toBe(loaded.get(60));
    expect(engine.facts().piano).toBe(true);
  });

  it('closes the old context and gives every screen a new output on the new one', () => {
    const { env, engine, sound } = start();
    const other = engine.screen();
    sound.cues.right();
    other.cues.right();
    const old = env.context;
    engine.reset('a test');
    expect(old.closed).toBe(1);
    sound.cues.right();
    other.cues.right();
    expect(env.context).not.toBe(old);
    for (const source of env.context.sources) expect(pathsFrom(source)[0]?.at(-1)?.context).toBe(env.context);
    expect(env.context.nodes.filter((node) => node.to.includes(env.context.destination))).toHaveLength(2);
  });

  it('a state change from a context that was thrown away changes nothing', () => {
    const { env, engine, sound } = start((e) => {
      e.startAs = 'suspended';
      e.resumeMode = 'ignored';
    });
    tap(engine, sound);
    const old = env.context;
    engine.reset('a test');
    old.become('running');
    expect(sound.awake).toBe(false);
    expect(engine.status()).toBe('idle');
    expect(said(engine, '(an old one)')).toBeGreaterThan(0);
  });

  it('with no context there is nothing to rebuild', () => {
    const { engine } = start();
    engine.reset('a test');
    expect(engine.facts().rebuilt).toBe(0);
    expect(engine.log()).toEqual([]);
  });
});

describe('the audio session type', () => {
  const withType = (session: SessionType | undefined, set: (env: FakeEnv) => void = () => {}) => {
    const env = fakeEnv();
    env.theSession = fakeSession();
    set(env);
    const engine = createSoundEngine(env, session ? { session } : {});
    return { env, engine, sound: engine.screen() };
  };

  it('asks for the type the engine was made with before the context is made, and for the web\'s when given none', () => {
    for (const [given, want] of [[undefined, SESSION.web], ['ambient', 'ambient'], ['transient', 'transient'], ['auto', 'auto']] as const) {
      const { env, engine, sound } = withType(given, (e) => {
        const make = e.makeContext.bind(e);
        e.makeContext = () => {
          expect(e.theSession?.type).toBe(want);
          return make();
        };
      });
      expect(env.theSession?.type).toBe('auto');
      sound.wake();
      expect(env.made).toHaveLength(1);
      expect(engine.facts().asked).toBe(want);
      expect(engine.facts().type).toBe(want);
      expect(said(engine, `session type ${want} asked for, the session says ${want}`)).toBe(1);
    }
  });

  it('the switch can ask for every type there is a line of explanation for', () => {
    expect([...SESSION_TYPES]).toEqual(['playback', 'ambient', 'transient', 'auto']);
  });

  it('a change of type asks the session at once and throws the running context away, so the next sound starts under the new type', () => {
    const { env, engine, sound } = withType(undefined);
    let told = 0;
    engine.subscribe(() => (told += 1));
    sound.cues.right();
    const first = env.context;
    const before = told;
    engine.setSessionType('ambient');
    expect(env.theSession?.type).toBe('ambient');
    expect(first.closed).toBe(1);
    expect(engine.facts().rebuilt).toBe(1);
    expect(engine.facts().asked).toBe('ambient');
    expect(told).toBeGreaterThan(before);
    expect(said(engine, 'rebuild: the session type changed to ambient')).toBe(1);
    expect(said(engine, 'session type ambient asked for, the session says ambient')).toBe(1);
    sound.cues.right();
    expect(env.made).toHaveLength(2);
    expect(env.theSession?.type).toBe('ambient');
    expect(env.context.sources.length).toBeGreaterThan(0);
  });

  it('a change of type before any sound makes no context and rebuilds nothing', () => {
    const { env, engine } = withType(undefined);
    engine.setSessionType('auto');
    expect(env.made).toHaveLength(0);
    expect(engine.facts().rebuilt).toBe(0);
    expect(env.theSession?.type).toBe('auto');
    expect(engine.facts().asked).toBe('auto');
  });

  it('says what the session answered when it keeps another type, and when it refuses', () => {
    const stubborn = withType('ambient', (e) => {
      Object.defineProperty(e.theSession, 'type', { get: () => 'auto', set: () => {} });
    });
    stubborn.sound.wake();
    expect(said(stubborn.engine, 'session type ambient asked for, the session says auto')).toBe(1);
    expect(stubborn.engine.facts().type).toBe('auto');
    const refusing = withType('ambient', (e) => {
      Object.defineProperty(e.theSession, 'type', {
        get: () => 'auto',
        set() {
          throw new Error('no');
        },
      });
    });
    refusing.sound.cues.right();
    expect(said(refusing.engine, 'the audio session refused the ambient type')).toBe(1);
    expect(refusing.env.context.sources.length).toBeGreaterThan(0);
  });

  it('a browser with no audio session takes the change, says so in the log, and still plays', () => {
    const { env, engine, sound } = start();
    sound.cues.right();
    engine.setSessionType('ambient');
    expect(engine.facts().type).toBe('none');
    expect(engine.facts().asked).toBe('ambient');
    expect(said(engine, 'session type ambient asked for, and this browser has no audio session')).toBe(1);
    sound.cues.right();
    expect(env.made).toHaveLength(2);
    expect(env.context.sources.length).toBeGreaterThan(0);
  });
});

describe('an interruption that ends', () => {
  /** A running context the browser interrupts, left long enough that sound needs a tap. */
  const interrupted = () => {
    const made = start();
    made.sound.cues.right();
    made.env.context.resumeMode = 'ignored';
    made.env.context.become('interrupted');
    made.env.advance(LATE_AFTER);
    expect(made.engine.status()).toBe('blocked');
    return made;
  };

  it('a tap\'s resume that leaves the context suspended is followed by a second resume at once, with no second tap', () => {
    const { env, engine } = interrupted();
    // The finger goes down. On an iPhone this resume ends the interruption and starts nothing.
    engine.tapped();
    expect(env.context.resumes).toBe(1);
    env.context.resumeMode = 'works';
    env.context.become('suspended');
    expect(env.context.resumes).toBe(2);
    expect(env.context.state).toBe('running');
    expect(said(engine, 'resume, the interruption ended, while suspended')).toBe(1);
    expect(engine.status()).toBe('on');
    env.advance(LATE_AFTER * 2);
    expect(engine.facts().rebuilt).toBe(0);
    expect(env.made).toHaveLength(1);
  });

  it('the sound that tap asks for is heard: it is queued while the context starts, and nothing unplugs it', () => {
    const { env, engine, sound } = interrupted();
    engine.tapped();
    // The finger lifts: the screen wakes sound and asks for its cue before the context runs.
    sound.wake();
    const before = env.context.sources.length;
    sound.cues.right();
    expect(env.context.sources.length).toBeGreaterThan(before);
    const output = env.context.nodes.filter((node) => node.to.includes(env.context.destination)).pop();
    env.context.resumeMode = 'works';
    env.advance(120);
    env.context.become('suspended');
    expect(env.context.state).toBe('running');
    env.advance(LATE_AFTER * 2);
    expect(output?.disconnected).toBe(false);
    expect(engine.status()).toBe('on');
  });

  it(`a sound a tap asks for on a stopped context is never heard more than ${LATE_AFTER} ms late, and the context is kept`, () => {
    const { env, engine, sound } = interrupted();
    tap(engine, sound, () => sound.cues.right());
    const slow = env.context;
    const output = slow.nodes.filter((node) => node.to.includes(slow.destination)).pop();
    env.context.become('suspended');
    // The second resume is ignored too.
    expect(slow.resumes).toBeGreaterThanOrEqual(2);
    env.advance(LATE_AFTER - 1);
    expect(output?.disconnected).toBe(false);
    env.advance(1);
    expect(output?.disconnected).toBe(true);
    // It starts after all, a second late. Nothing of the old tap plays, and the next sound does.
    env.advance(600);
    slow.become('running');
    expect(slow.closed).toBe(0);
    expect(engine.facts().rebuilt).toBe(0);
    expect(sound.awake).toBe(true);
    const before = slow.sources.length;
    sound.cues.right();
    expect(slow.sources.length).toBeGreaterThan(before);
    expect(pathsFrom(slow.sources.at(-1) as FakeNode).length).toBeGreaterThan(0);
  });

  it('with no tap at all, an interruption that ends suspended is resumed once, and sound comes back by itself where the browser allows it', () => {
    const { env, engine } = interrupted();
    env.context.resumeMode = 'works';
    env.context.become('suspended');
    expect(env.context.resumes).toBe(1);
    expect(engine.status()).toBe('on');
    expect(engine.facts().rebuilt).toBe(0);
  });

  it('where the browser refuses that resume, nothing is rebuilt and sound waits for a tap', () => {
    const { env, engine } = interrupted();
    env.context.become('suspended');
    expect(env.context.resumes).toBe(1);
    env.advance(LATE_AFTER * 3);
    expect(engine.status()).toBe('blocked');
    expect(engine.facts().rebuilt).toBe(0);
    expect(env.context.resumes).toBe(1);
  });

  it('is left alone while the page is hidden, and when the context was not interrupted', () => {
    const hidden = interrupted();
    hidden.engine.shown(false);
    hidden.env.context.become('suspended');
    expect(hidden.env.context.resumes).toBe(0);
    const plain = start();
    plain.sound.cues.right();
    plain.env.context.resumeMode = 'ignored';
    // The browser suspends a running context: there was no interruption to end.
    plain.env.context.become('suspended');
    expect(plain.env.context.resumes).toBe(0);
    plain.env.context.become('interrupted');
    expect(plain.env.context.resumes).toBe(0);
  });
});

describe('the page going away and coming back', () => {
  it('coming back with a stopped context tries a resume, and calls sound off only if that fails', () => {
    const { env, engine, sound } = start();
    sound.wake();
    env.context.resumeMode = 'ignored';
    env.context.become('interrupted');
    engine.shown(false);
    env.advance(60_000);
    engine.shown(true);
    expect(env.context.resumes).toBe(1);
    env.advance(LATE_AFTER);
    expect(engine.status()).toBe('blocked');
    expect(engine.facts().rebuilt).toBe(0);
    // A tap, and this time the browser lets it run.
    env.context.resumeMode = 'works';
    engine.tapped();
    expect(engine.status()).toBe('on');
    expect(engine.facts().rebuilt).toBe(0);
  });

  it('coming back with a running context, or with none, asks for nothing', () => {
    const { env, engine, sound } = start();
    engine.shown(true);
    expect(env.made).toHaveLength(0);
    sound.wake();
    engine.shown(false);
    engine.shown(true);
    expect(env.context.resumes).toBe(0);
    expect(env.waiting).toBe(0);
  });

  it('a click resumes a stopped context and never makes one', () => {
    const { env, engine, sound } = start();
    engine.lifted();
    expect(env.made).toHaveLength(0);
    sound.wake();
    env.context.become('suspended');
    engine.lifted();
    expect(env.context.state).toBe('running');
  });
});

describe('the log', () => {
  it('says what happened to the context, the session and its type, and the page, with the audio clock', () => {
    const { env, engine, sound } = start((e) => {
      e.theSession = fakeSession('active');
      e.startAs = 'suspended';
    });
    sound.wake();
    env.context.currentTime = 12.5;
    engine.shown(false);
    env.context.become('interrupted');
    if (env.theSession) {
      env.theSession.state = 'interrupted';
      env.theSession.tell();
    }
    engine.shown(true);
    expect(engine.log()).toEqual([
      '12:00:00 session type playback asked for, the session says playback',
      '12:00:00 new context, suspended, 44100 Hz',
      '12:00:00 resume, tap, while suspended',
      '12:00:00 context running, 0 ms after the tap',
      '12:00:00 page hidden, context running, clock 12.500',
      '12:00:00 context interrupted',
      '12:00:00 session interrupted',
      '12:00:00 page visible, context interrupted, clock 12.500',
      '12:00:00 resume, page back, while interrupted',
      '12:00:00 context running',
    ]);
  });

  it(`keeps the last ${LOG_LINES} lines`, () => {
    const { engine, sound } = start();
    sound.wake();
    for (let i = 0; i < LOG_LINES * 2; i++) engine.shown(i % 2 === 0);
    expect(engine.log()).toHaveLength(LOG_LINES);
    expect(engine.log().at(-1)).toContain('page hidden');
  });

  it('tells its listeners when a line is added or the status changes, until they stop listening', () => {
    const { env, engine, sound } = start((e) => {
      e.startAs = 'suspended';
      e.resumeMode = 'ignored';
    });
    const seen: string[] = [];
    const stop = engine.subscribe(() => seen.push(engine.status()));
    sound.cues.right();
    env.advance(LATE_AFTER);
    expect(seen.at(-1)).toBe('blocked');
    const count = seen.length;
    stop();
    engine.shown(true);
    expect(seen).toHaveLength(count);
  });

  it('the facts show the state, the session type asked for and answered, the clock, the rate, and whether the piano is in', async () => {
    const { env, engine, sound } = start();
    expect(engine.facts()).toEqual({ context: 'none', session: 'none', asked: 'playback', type: 'none', clock: 0, rate: null, rebuilt: 0, piano: false, status: 'idle' });
    sound.wake();
    env.context.currentTime = 3;
    await engine.load(() => Promise.resolve(samples()));
    expect(engine.facts()).toEqual({ context: 'running', session: 'none', asked: 'playback', type: 'none', clock: 3, rate: 44100, rebuilt: 0, piano: true, status: 'on' });
  });
});
