import { describe as group, expect, it } from 'vitest';
import { RemoteError } from '../../src/sync/remote';
import type { Remote } from '../../src/sync/remote';
import { describe, play, scriptOf, shrink } from '../support/sync-world';
import type { PlayOptions } from '../support/sync-world';

/** How many seeds `npm run check` plays. `npm run stress:sync` plays as many as it is asked for. */
const SEEDS = 300;

/** The first seed whose script breaks a rule with `options`, shrunk, or `null` when the first 200 all hold. */
async function firstBroken(options: PlayOptions) {
  for (let seed = 0; seed < 200; seed++) {
    const outcome = await play(scriptOf(seed), options);
    if (outcome.ok) continue;
    const code = outcome.code ?? '';
    const small = await shrink(scriptOf(seed), code, options);
    return { code, steps: scriptOf(seed).ops.length, small, again: await play(small, options) };
  }
  return null;
}

group('the model of sync', () => {
  it('stops when storage refuses the middle page of a pull and recovers after a wait', async () => {
    const outcome = await play({ seed: 0,
      setup: { devices: 2, accounts: 1, noLocks: 0, pullPage: 1, pushBatch: 400 },
      ops: [ ['open', 0, 0], ['drain'],
        ['record', 0], ['record', 0], ['record', 0], ['record', 0], ['drain'],
        ['diskOnPull', 1, 1], ['open', 1, 0], ['drain'],
        ['ask', 1], ['drain'], ['reload', 1], ['drain'], ['ask', 1], ['drain'] ],
    }, { trace: true });
    expect(outcome.ok, outcome.message + '\n' + outcome.trace.join('\n')).toBe(true);
    expect(outcome.stats['saves refused during pulls']).toBe(1);
  });

  it.each(['reload', 'auth'])('recovers from an unsaved page with storage working and %s during the wait', async (next) => {
    const outcome = await play({ seed: 0,
      setup: { devices: 2, accounts: 1, noLocks: 0, pullPage: 1, pushBatch: 400 },
      ops: [ ['open', 0, 0], ['drain'],
        ['record', 0], ['record', 0], ['record', 0], ['drain'],
        ['diskOnPull', 1, 1], ['open', 1, 0], ['drain'],
        ['disk', 1, 1], ['record', 1], ['drain'],
        ...(next === 'reload' ? [ ['reload', 1], ['drain'], ['open', 1, 0], ['drain'] ] as const
          : [ ['auth', 1, 0, 0], ['hold', 0], ['record', 1], ['record', 1], ['record', 1], ['record', 1], ['drain'], ['ask', 1], ['drain'] ] as const) ],
    }, { trace: true });
    expect(outcome.ok, outcome.message + '\n' + outcome.trace.join('\n')).toBe(true);
    expect(outcome.stats['saves refused during pulls']).toBe(1);
  });

  it(`holds every rule on seeds 0 to ${SEEDS - 1}`, async () => {
    for (let seed = 0; seed < SEEDS; seed++) {
      const script = scriptOf(seed);
      const outcome = await play(script);
      if (outcome.ok) continue;
      const small = await shrink(script, outcome.code ?? '');
      const again = await play(small, { trace: true });
      expect.fail(`${outcome.code}: ${again.message}\n${describe(small)}\n${again.trace.join('\n')}`);
    }
  });

  it('plays a script the same way every time', async () => {
    const script = scriptOf(31);
    const [first, second] = [await play(script, { trace: true }), await play(script, { trace: true })];
    expect(first.trace.length).toBeGreaterThan(50);
    expect(second.trace).toEqual(first.trace);
    expect(second.stats).toEqual(first.stats);
  });

  it('catches a server that hands back no events, and shrinks the script that shows it to a few steps', async () => {
    const spoil = (remote: Remote): Remote => ({ ...remote, pull: async (after, page) => (await remote.pull(after, page)).map((entry) => ({ ...entry, event: null })) });
    const found = await firstBroken({ spoil });
    expect(found?.code).toBe('not-converged');
    expect(found?.small.ops.length).toBeLessThan(8);
    expect(found?.again.code).toBe('not-converged');
  });

  it('catches a push that says it went and never reached the server', async () => {
    const found = await firstBroken({ spoil: (remote) => ({ ...remote, push: () => Promise.resolve() }) });
    expect(found?.code).toBe('sent-not-held');
    expect(found?.small.ops.length).toBeLessThan(found?.steps ?? 0);
  });

  it('catches a server that is asked after stop', async () => {
    // The pull that was on its way when sync stopped is answered as refused, and this remote asks again on its own.
    const spoil = (remote: Remote): Remote => ({ ...remote, pull: (after, page) => remote.pull(after, page).catch((error: unknown) => (error instanceof RemoteError && error.failure === 'refused' ? remote.pull(after, page) : Promise.reject(error))) });
    const found = await firstBroken({ spoil });
    expect(found?.code).toBe('after-stop');
  });
});
