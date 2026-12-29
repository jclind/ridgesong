import { describe, expect, it } from 'vitest';
import { playTune } from '../../src/cards/tune';
import { AHEAD as TUNE_AHEAD, RATE, clipOf, createPlayerEngine } from '../../src/sound/player';
import type { NativePlayer, PlayerEnv, PlayerInfo } from '../../src/sound/player';
import { FakeContext } from '../support/audio';

/** An offline context that renders a sound starting 10 ms in, the same in both ears. */
class FakeOffline extends FakeContext {
  constructor(readonly frames: number) {
    super('suspended');
  }
  startRendering(): Promise<{ numberOfChannels: number; getChannelData(c: number): Float32Array }> {
    const data = new Float32Array(this.frames);
    data.fill(0.5, 441, 900);
    return Promise.resolve({ numberOfChannels: 2, getChannelData: () => data });
  }
}

interface Calls {
  load: unknown[];
  note: Parameters<NativePlayer['note']>[0][];
  clip: Parameters<NativePlayer['clip']>[0][];
  play: Parameters<NativePlayer['play']>[0][];
  hush: string[];
  wake: number;
}

/** How far the player's clock runs ahead of the page's, in seconds. */
const AHEAD = 500;

function rig(options: { loads?: boolean; notes?: boolean; missing?: boolean; info?: PlayerInfo; wakes?: boolean } = {}) {
  const calls: Calls = { load: [], note: [], clip: [], play: [], hush: [], wake: 0 };
  let clock = 1000;
  const player: NativePlayer = {
    load: (paths) => {
      calls.load.push(paths);
      return options.loads === false ? Promise.reject(new Error('no sample')) : Promise.resolve({});
    },
    note: (asked) => {
      calls.note.push(asked);
      return options.notes === false ? Promise.reject(new Error('the piano has not loaded')) : Promise.resolve();
    },
    clip: (asked) => {
      calls.clip.push(asked);
      return Promise.resolve();
    },
    play: (asked) => {
      calls.play.push(asked);
      return Promise.resolve({ missing: options.missing === true });
    },
    hush: ({ owner }) => {
      calls.hush.push(owner);
      return Promise.resolve();
    },
    info: () => Promise.resolve(options.info ?? { latency: 0.012, running: true, category: 'Playback', mixes: true }),
    // The player's clock runs 500 s ahead of the page's.
    clock: () => Promise.resolve({ now: clock / 1000 + AHEAD }),
    onChange: (listener) => void changes.push(listener),
    wake: () => {
      calls.wake += 1;
      return Promise.resolve({ running: options.wakes !== false });
    },
  };
  const changes: ((facts: { latency?: number }) => void)[] = [];
  const renders: FakeOffline[] = [];
  const env: PlayerEnv = {
    makeOffline: (_channels, frames) => {
      const made = new FakeOffline(frames);
      renders.push(made);
      return made as unknown as OfflineAudioContext;
    },
    now: () => clock,
    later: () => {},
    random: () => 0.5,
    stamp: () => '12:00:00',
    samplePaths: () => [{ anchor: 60, path: '/assets/C4.mp3' }],
  };
  const engine = createPlayerEngine(player, env);
  /** A page time, in seconds from now, as the player's clock reads it. */
  const there = (seconds: number) => clock / 1000 + seconds + AHEAD;
  return { engine, calls, renders, changes, there, tick: (ms: number) => (clock += ms) };
}

/** Lets every promise the engine started settle. */
const settle = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

describe('a clip from a render', () => {
  it('starts where the sound starts, and says how far in that was', () => {
    const data = new Float32Array(1000);
    data.fill(0.25, 441, 500);
    const clip = clipOf([data, data], RATE);
    expect(clip?.lead).toBeCloseTo(0.01, 6);
    expect(clip?.channels).toBe(1);
    const bytes = Buffer.from(clip?.pcm ?? '', 'base64');
    expect(bytes.length).toBe(59 * 2);
    expect(bytes.readInt16LE(0)).toBe(Math.round(0.25 * 32767));
  });

  it('keeps both channels when they differ, interleaved', () => {
    const left = new Float32Array([0, 0.5, -0.5]);
    const right = new Float32Array([0, -1, 1]);
    const clip = clipOf([left, right], RATE);
    expect(clip?.channels).toBe(2);
    const bytes = Buffer.from(clip?.pcm ?? '', 'base64');
    expect([0, 1, 2, 3].map((i) => bytes.readInt16LE(i * 2))).toEqual([16384, -32767, -16383, 32767]);
  });

  it('is nothing when the render is silent', () => {
    expect(clipOf([new Float32Array(100)], RATE)).toBeNull();
  });
});

describe('the app player engine', () => {
  it('renders a cue the first time and sends it with its name, then plays it by name', async () => {
    const { engine, calls, renders, there } = rig();
    const sound = engine.screen();
    sound.cues.right();
    await settle();
    expect(renders).toHaveLength(1);
    expect(calls.clip).toHaveLength(1);
    expect(calls.clip[0]?.key).toBe('right []');
    expect(calls.clip[0]?.plays).toBe(true);
    expect(calls.clip[0]?.start).toBeCloseTo(there(0.01), 6);
    sound.cues.right();
    await settle();
    expect(renders).toHaveLength(1);
    expect(calls.play).toEqual([{ key: 'right []', start: expect.closeTo(there(0.01), 6) as number, owner: calls.clip[0]?.owner }]);
  });

  it('plays a cue asked for later as the same clip, waiting for it', async () => {
    const { engine, calls, renders, there } = rig();
    const sound = engine.screen();
    sound.cues.chip(0.5);
    await settle();
    sound.cues.chip();
    await settle();
    expect(renders).toHaveLength(1);
    expect(calls.clip[0]?.key).toBe('chip []');
    expect(calls.clip[0]?.start).toBeCloseTo(there(0.51), 6);
    expect(calls.play[0]?.start).toBeCloseTo(there(0.01), 6);
  });

  it("hands the player the startup screen's tap before the piano is there, since it is the first sound of all", async () => {
    const { engine, calls, renders, there } = rig();
    void engine.load(() => new Promise(() => {}));
    await settle();
    expect(calls.clip.map((clip) => [clip.key, clip.plays])).toEqual([['slot []', false]]);
    engine.screen().cues.slot(0.3);
    await settle();
    expect(renders).toHaveLength(1);
    expect(calls.play[0]?.start).toBeCloseTo(there(0.31), 6);
  });

  it('hands the player the cues asked for at once when it loads, to keep without playing', async () => {
    const { engine, calls, renders, there } = rig();
    await engine.load(() => Promise.resolve(new Map()));
    await settle();
    expect(calls.clip.slice(0, 3).map((clip) => [clip.key, clip.plays])).toEqual([
      ['slot []', false],
      ['right []', false],
      ['wrong []', false],
    ]);
    expect(calls.clip.every((clip) => !clip.plays)).toBe(true);
    const warmed = renders.length;
    engine.screen().cues.right(0.03);
    await settle();
    expect(renders).toHaveLength(warmed);
    expect(calls.play[0]?.key).toBe('right []');
    expect(calls.play[0]?.start).toBeCloseTo(there(0.04), 6);
  });

  it('sends a cue again when the player has let it go', async () => {
    const { engine, calls, renders } = rig({ missing: true });
    const sound = engine.screen();
    sound.cues.wrong();
    await settle();
    sound.cues.wrong();
    await settle();
    expect(calls.play).toHaveLength(1);
    expect(renders).toHaveLength(2);
    expect(calls.clip).toHaveLength(2);
  });

  it('renders a note on the page until the player has the piano, then sends it as numbers', async () => {
    const { engine, calls, renders, there } = rig();
    const sound = engine.screen();
    sound.note(60);
    await settle();
    expect(calls.note).toHaveLength(0);
    expect(renders).toHaveLength(1);
    expect(calls.clip[0]?.key).toMatch(/^tone 60 /);
    await engine.load(() => Promise.resolve(new Map()));
    expect(calls.load).toEqual([[{ anchor: 60, path: '/assets/C4.mp3' }]]);
    sound.note(64, { when: 0.5, length: 2, level: 0.3, shape: 'ring' });
    await settle();
    expect(calls.note).toEqual([{ midi: 64, length: 2, amp: 0.3, at: 0.8, release: 0.16, start: expect.closeTo(there(0.5), 6) as number, owner: calls.clip[0]?.owner }]);
  });

  it('asks for a tune ahead, so its first note is sent with a moment to start on like the rest', async () => {
    const { engine, calls, there } = rig();
    await engine.load(() => Promise.resolve(new Map()));
    const sound = engine.screen();
    expect(sound.ahead).toBe(TUNE_AHEAD);
    expect(TUNE_AHEAD).toBeGreaterThanOrEqual(0.05);
    const now = there(0);
    playTune({ notes: [[60, 1], [62, 1], [64, 2]], beat: 0.5 }, { sound, over: 0.3, least: 0.9, tail: 0.4, later: () => {}, stop: () => {}, end: () => {} });
    await settle();
    // Each note starts on its beat after the one moment ahead, the first among them.
    expect(calls.note.map((note) => note.start)).toEqual([now + TUNE_AHEAD, now + TUNE_AHEAD + 0.5, now + TUNE_AHEAD + 1].map((value) => expect.closeTo(value, 6) as number));
  });

  it('times a note from `from` on the same clock as `now`', async () => {
    const { engine, calls, tick, there } = rig();
    await engine.load(() => Promise.resolve(new Map()));
    const sound = engine.screen();
    const from = sound.now();
    const want = there(0.5);
    // A tune asks for its notes one after another, and each call takes its time. The starts don't move.
    for (const m of [67, 69, 71]) {
      tick(200);
      sound.note(m, { from, when: 0.5 });
    }
    await settle();
    expect(calls.note.map((note) => note.start)).toEqual([want, want, want].map((value) => expect.closeTo(value, 6) as number));
  });

  it('falls back to the page when the player has lost the piano', async () => {
    const { engine, calls } = rig({ notes: false });
    await engine.load(() => Promise.resolve(new Map()));
    engine.screen().note(60);
    await settle();
    expect(calls.note).toHaveLength(1);
    expect(calls.clip.filter((clip) => clip.key.startsWith('tone 60 '))).toHaveLength(1);
  });

  it('plays nothing for a screen that hushed before the player said it had lost the piano', async () => {
    const { engine, calls } = rig({ notes: false });
    await engine.load(() => Promise.resolve(new Map()));
    const sound = engine.screen();
    sound.note(60);
    sound.hush();
    await settle();
    expect(calls.clip.filter((clip) => clip.key.startsWith('tone 60 '))).toHaveLength(0);
  });

  it('hushes only its own screen, and drops a render that finishes after the hush', async () => {
    const { engine, calls } = rig();
    const one = engine.screen();
    const two = engine.screen();
    one.cues.stats([0.3, 0.6, 0.9]);
    one.hush();
    await settle();
    expect(calls.clip).toHaveLength(0);
    expect(calls.hush).toHaveLength(1);
    two.cues.chip();
    await settle();
    expect(calls.clip[0]?.owner).not.toBe(calls.hush[0]);
  });

  it('starts the player on the first tap, once, and is awake when the player says it runs', async () => {
    // The player has not started: the app opening alone starts nothing.
    const { engine, calls } = rig({ info: { latency: 0.012, running: false } });
    await settle();
    expect(engine.screen().awake).toBe(false);
    expect(calls.wake).toBe(0);
    engine.tapped();
    engine.tapped();
    expect(calls.wake).toBe(1);
    await settle();
    expect(engine.screen().awake).toBe(true);
    // Awake, a tap asks nothing more of the player.
    engine.tapped();
    engine.screen().wake();
    expect(calls.wake).toBe(1);
  });

  it('is asked again by the next tap when the player did not start, and a screen can ask too', async () => {
    const { engine, calls } = rig({ info: { latency: 0.012, running: false }, wakes: false });
    await settle();
    const sound = engine.screen();
    sound.wake();
    await settle();
    expect(sound.awake).toBe(false);
    engine.tapped();
    expect(calls.wake).toBe(2);
  });

  it('is awake from the start when the player already runs', async () => {
    const { engine, calls } = rig({ info: { latency: 0.012, running: true } });
    await settle();
    expect(engine.screen().awake).toBe(true);
    engine.tapped();
    expect(calls.wake).toBe(0);
  });

  it('takes its latency from the player, and again when the player says the way out changed', async () => {
    const { engine, changes } = rig({ info: { latency: 0.15 } });
    await settle();
    expect(engine.latency()).toBeCloseTo(0.15, 6);
    expect(engine.screen().latency()).toBeCloseTo(0.15, 6);
    for (const change of changes) change({ latency: 0.02 });
    expect(engine.latency()).toBeCloseTo(0.02, 6);
  });

  it('renders a cue long enough to reach past its last time, and counts only times', async () => {
    const { engine, renders } = rig();
    const sound = engine.screen();
    sound.cues.stats([0.3, 0.6, 2.5]);
    sound.cues.fill(48);
    sound.cues.lanterns(0, false, 30);
    await settle();
    expect(renders.map((made) => made.frames)).toEqual([Math.ceil(9.5 * RATE), 7 * RATE, 7 * RATE].map((frames) => expect.closeTo(frames, -1) as number));
  });
});
