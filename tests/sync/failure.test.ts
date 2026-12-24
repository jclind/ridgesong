import { describe, expect, it } from 'vitest';
import { failureOf } from '../../src/sync/firestore';
import { SYNC_DEVICE_KEY, SYNC_PREFIX, forgetSyncDevice, forgetSyncMemory, webSyncDevice, webSyncMemory } from '../../src/sync/memory';

describe('what a failed request is called', () => {
  it('offline when there was no answer, whether Firestore or the sign-in behind it got none', () => {
    for (const code of ['unknown', 'unavailable', 'deadline-exceeded', 'auth/network-request-failed']) expect(failureOf({ code }), code).toBe('offline');
  });

  it('refused when the server said no, or the learner\'s session is no longer good', () => {
    for (const code of ['permission-denied', 'unauthenticated', 'failed-precondition', 'invalid-argument', 'out-of-range', 'auth/user-token-expired', 'auth/user-disabled']) expect(failureOf({ code }), code).toBe('refused');
  });

  it('failed for anything else', () => {
    for (const error of [{ code: 'internal' }, { code: 7 }, new Error('x'), null, 'text']) expect(failureOf(error)).toBe('failed');
  });
});

describe("forgetting what sync kept", () => {
  function storage(): Storage {
    const items = new Map<string, string>();
    return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value), removeItem: (key: string) => void items.delete(key), get length() { return items.size; } } as Storage;
  }

  it("clears one account's key and leaves every other key", async () => {
    const kept = storage();
    await webSyncMemory(() => kept, 'alice').write('a');
    await webSyncMemory(() => kept, 'bob').write('b');
    await webSyncDevice(() => kept).write('alice');
    await forgetSyncMemory(() => kept, 'alice');
    expect(kept.getItem(`${SYNC_PREFIX}alice`)).toBeNull();
    expect(kept.getItem(`${SYNC_PREFIX}bob`)).toBe('b');
    expect(kept.getItem(SYNC_DEVICE_KEY)).toBe('alice');
    await forgetSyncDevice(() => kept);
    expect(kept.getItem(SYNC_DEVICE_KEY)).toBeNull();
    expect(kept.length).toBe(1);
  });

  it('rejects, and never throws, in a browser that blocks storage', async () => {
    const blocked = () => {
      throw new Error('blocked');
    };
    await expect(forgetSyncMemory(blocked, 'alice')).rejects.toThrow('blocked');
    await expect(forgetSyncDevice(blocked)).rejects.toThrow('blocked');
  });
});
