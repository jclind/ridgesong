import { describe, expect, it } from 'vitest';
import { RATE, clipOf, createPlayerEngine } from '../../src/sound/player';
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
}

function rig(options: { loads?: boolean; notes?: boolean; missing?: boolean; info?: PlayerInfo } = {}) {
  const calls: Calls = { load: [], note: [], clip: [], play: [], hush: [] };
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
  };
  let clock = 1000;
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
  return { engine, calls, renders, tick: (ms: number) => (clock += ms) };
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
    const { engine, calls, renders } = rig();
    const sound = engine.screen();
    sound.cues.right();
    await settle();
    expect(renders).toHaveLength(1);
    expect(calls.clip).toHaveLength(1);
    expect(calls.clip[0]?.key).toBe('right []');
    expect(calls.clip[0]?.plays).toBe(true);
    expect(calls.clip[0]?.delay).toBeCloseTo(0.01, 3);
    sound.cues.right();
    await settle();
    expect(renders).toHaveLength(1);
    expect(calls.play).toEqual([{ key: 'right []', delay: expect.closeTo(0.01, 3) as number, owner: calls.clip[0]?.owner }]);
  });

  it('plays a cue asked for later as the same clip, waiting for it', async () => {
    const { engine, calls, renders } = rig();
    const sound = engine.screen();
    sound.cues.chip(0.5);
    await settle();
    sound.cues.chip();
    await settle();
    expect(renders).toHaveLength(1);
    expect(calls.clip[0]?.key).toBe('chip []');
    expect(calls.clip[0]?.delay).toBeCloseTo(0.51, 3);
    expect(calls.play[0]?.delay).toBeCloseTo(0.01, 3);
  });

  it('hands the player the right and wrong cues when it loads, to keep without playing', async () => {
    const { engine, calls, renders } = rig();
    await engine.load(() => Promise.resolve(new Map()));
    await settle();
    expect(calls.clip.map((clip) => [clip.key, clip.plays])).toEqual([
      ['right []', false],
      ['wrong []', false],
    ]);
    engine.screen().cues.right(0.03);
    await settle();
    expect(renders).toHaveLength(2);
    expect(calls.play[0]?.key).toBe('right []');
    expect(calls.play[0]?.delay).toBeCloseTo(0.04, 3);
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
    const { engine, calls, renders } = rig();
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
    expect(calls.note).toEqual([{ midi: 64, length: 2, amp: 0.3, at: 0.8, release: 0.16, delay: 0.5, owner: calls.clip[0]?.owner }]);
  });

  it('times a note from `from` on the same clock as `now`', async () => {
    const { engine, calls, tick } = rig();
    await engine.load(() => Promise.resolve(new Map()));
    const sound = engine.screen();
    const from = sound.now();
    tick(200);
    sound.note(67, { from, when: 0.5 });
    await settle();
    expect(calls.note[0]?.delay).toBeCloseTo(0.3, 6);
  });

  it('falls back to the page when the player has lost the piano', async () => {
    const { engine, calls, renders } = rig({ notes: false });
    await engine.load(() => Promise.resolve(new Map()));
    engine.screen().note(60);
    await settle();
    expect(calls.note).toHaveLength(1);
    // Two renders are the cues kept ahead at load. The third is the note.
    expect(renders).toHaveLength(3);
    expect(calls.clip.filter((clip) => clip.key.startsWith('tone 60 '))).toHaveLength(1);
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

  it('takes its latency from the player', async () => {
    const { engine } = rig({ info: { latency: 0.15 } });
    await settle();
    expect(engine.latency()).toBeCloseTo(0.15, 6);
    expect(engine.screen().latency()).toBeCloseTo(0.15, 6);
  });

  it('renders a cue long enough to reach past its last time', async () => {
    const { engine, renders } = rig();
    engine.screen().cues.stats([0.3, 0.6, 2.5]);
    await settle();
    expect(renders[0]?.frames).toBeGreaterThanOrEqual(Math.ceil((2.5 + 7) * RATE));
  });
});
