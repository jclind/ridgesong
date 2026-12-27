import { describe, expect, it } from 'vitest';
import { failureOf } from '../../src/sync/firestore';
import { SYNC_DEVICE_KEY, SYNC_PREFIX, backendSyncDevice, forgetSyncMemory, webSyncDevice, webSyncMemory } from '../../src/sync/memory';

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
    // Asked to forget an account the device isn't joined to, it forgets nothing.
    await webSyncDevice(() => kept).clear('bob');
    expect(await webSyncDevice(() => kept).read()).toBe('alice');
    await webSyncDevice(() => kept).clear('alice');
    expect(await webSyncDevice(() => kept).read()).toBeNull();
    expect(kept.getItem(`${SYNC_PREFIX}bob`)).toBe('b');
  });

  it('forgets the device\'s account on purpose, and no page puts it back: not this one, and not another tab that held it', async () => {
    const texts = new Map<string, string>();
    /** One tab's `localStorage`: the same texts, and an object of the tab's own. */
    const tab = () => ({ getItem: (key: string) => texts.get(key) ?? null, setItem: (key: string, text: string) => void texts.set(key, text) }) as unknown as Storage;
    const heard: ((event: StorageEvent) => void)[] = [];
    const events = { addEventListener: (_type: string, listener: (event: StorageEvent) => void) => void heard.push(listener) } as unknown as Pick<Window, 'addEventListener'>;
    const here = tab();
    const there = tab();
    const mine = webSyncDevice(() => here);
    const theirs = webSyncDevice(() => there, events);
    await mine.write('alice');
    expect(await theirs.read()).toBe('alice');
    // The account is deleted in this tab. The other tab hears the key written, with nothing in it.
    await mine.clear('alice');
    const tell = (event: Partial<StorageEvent>) => heard.forEach((listener) => listener(event as StorageEvent));
    tell({ key: SYNC_DEVICE_KEY, newValue: texts.get(SYNC_DEVICE_KEY) ?? null });
    expect(await mine.read()).toBeNull();
    // localStorage is cleared before the other tab has read the key again. Neither tab has an account to put back, so the next to sign in joins unasked.
    texts.clear();
    tell({ key: null });
    expect(texts.has(SYNC_DEVICE_KEY)).toBe(false);
    expect(await mine.read()).toBeNull();
    expect(await theirs.read()).toBeNull();
    // The other way round: this tab hands the device to another account, and the key is gone before the other tab reads it. What goes back is what was written last.
    await mine.write('carol');
    tell({ key: SYNC_DEVICE_KEY, newValue: 'carol' });
    texts.clear();
    tell({ key: null });
    expect(texts.get(SYNC_DEVICE_KEY)).toBe('carol');
    await mine.clear('carol');
    tell({ key: SYNC_DEVICE_KEY, newValue: '' });
    texts.clear();
    // A tab that heard nothing forgets at its next read all the same.
    const late = tab();
    const third = webSyncDevice(() => late);
    await mine.write('bob');
    expect(await third.read()).toBe('bob');
    await mine.clear('bob');
    expect(await third.read()).toBeNull();
    texts.clear();
    expect(await third.read()).toBeNull();
  });

  it('forgets it in the app by removing its file, and says so when the file can\'t be removed', async () => {
    const files = new Map<string, string>();
    const disk = { broken: false };
    const app = {
      read: (key: string) => Promise.resolve(files.get(key) ?? null),
      write: (key: string, text: string) => Promise.resolve(void files.set(key, text)),
      remove: (key: string) => (disk.broken ? Promise.reject(new Error('disk')) : Promise.resolve(void files.delete(key))),
    };
    const device = backendSyncDevice(app);
    await device.write('alice');
    disk.broken = true;
    await expect(device.clear('alice')).rejects.toThrow('disk');
    expect(await device.read()).toBe('alice');
    disk.broken = false;
    await device.clear('bob');
    expect(await device.read()).toBe('alice');
    await device.clear('alice');
    expect(await device.read()).toBeNull();
    expect(files.size).toBe(0);
  });

  it('rejects, and never throws, in a browser that blocks storage', async () => {
    const blocked = () => {
      throw new Error('blocked');
    };
    await expect(forgetSyncMemory(blocked, 'alice')).rejects.toThrow('blocked');
    await expect(webSyncDevice(blocked).clear('alice')).rejects.toThrow('blocked');
  });
});
