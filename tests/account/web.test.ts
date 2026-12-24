import { describe, expect, it } from 'vitest';
import { heldAlone } from '../../src/account/web';
import type { SyncLocks } from '../../src/sync/sync';

/** A lock manager for one name: one holder at a time, in the order asked. */
function locks(): SyncLocks {
  let last: Promise<unknown> = Promise.resolve();
  return {
    request(_name, run) {
      const result = last.then(run);
      last = result.catch(() => undefined);
      return result;
    },
  };
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('work that runs alone on the device', () => {
  it('waits for a step of sync on its way, and holds the next off until it is over', async () => {
    const lock = locks();
    const log: string[] = [];
    let endStep = () => {};
    void lock.request('ridgesong.sync', () => new Promise<void>((resolve) => (endStep = () => resolve(void log.push('step over')))));
    let endWork = () => {};
    const work = heldAlone(lock, 'ridgesong.sync', 10_000, () => {
      log.push('work');
      return new Promise<string>((resolve) => (endWork = () => resolve('done')));
    });
    void lock.request('ridgesong.sync', () => Promise.resolve(void log.push('next step')));
    await tick();
    expect(log).toEqual([]);
    endStep();
    await tick();
    expect(log).toEqual(['step over', 'work']);
    endWork();
    expect(await work).toBe('done');
    await tick();
    expect(log).toEqual(['step over', 'work', 'next step']);
  });

  it('goes ahead without the lock when it is not given in time, can\'t be asked for, or there is none, and runs once', async () => {
    let runs = 0;
    const work = () => Promise.resolve(++runs);
    const never: SyncLocks = { request: () => new Promise(() => {}) };
    expect(await heldAlone(never, 'x', 10, work)).toBe(1);
    const throws: SyncLocks = {
      request() {
        throw new Error('no locks here');
      },
    };
    expect(await heldAlone(throws, 'x', 10_000, work)).toBe(2);
    const refuses: SyncLocks = { request: () => Promise.reject(new Error('refused')) };
    expect(await heldAlone(refuses, 'x', 10_000, work)).toBe(3);
    expect(await heldAlone(null, 'x', 10_000, work)).toBe(4);
    // Given late, after the work went ahead without it: not run again.
    let give: (() => void) | null = null;
    const late: SyncLocks = { request: (_name, run) => new Promise((resolve) => (give = () => resolve(run()))) };
    expect(await heldAlone(late, 'x', 10, work)).toBe(5);
    (give as (() => void) | null)?.();
    await tick();
    expect(runs).toBe(5);
  });

  it('hands on what the work rejects with', async () => {
    await expect(heldAlone(locks(), 'x', 10_000, () => Promise.reject(new Error('the erase failed')))).rejects.toThrow('the erase failed');
  });
});
