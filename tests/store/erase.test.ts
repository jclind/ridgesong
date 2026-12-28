import { describe, expect, it, vi } from 'vitest';
import { ERASE_KEY, JOURNAL_PREFIX, STORAGE_KEY, SYNC_DEVICE_KEY, SYNC_PREFIX, UNREADABLE_KEY } from '../../src/core/storage';
import { THEORY } from '../../src/courses';
import { firstVisit } from '../../src/first/place';
import { generationFrom } from '../../src/store/erasure';
import { mirroredBackend, openMirror } from '../../src/store/native-backend';
import { createStore } from '../../src/store/store';
import { fakeLocks, origin, tick, until, unwatched } from '../support/origin';

const now = () => Date.parse('2026-12-27T12:00:00Z');
const draft = { type: 'end', run: { kind: 'warmup', id: 'first' }, result: 'completed' } as const;

for (const native of [false, true]) describe(native ? 'erasing mirrored progress' : 'erasing web progress', () => {
  it('removes every course, name, journal, unreadable copy, and device account record, and keeps unrelated settings', async () => {
    const home = origin();
    const files = origin().tab();
    const backend = native ? mirroredBackend(home.tab(), files) : home.tab();
    const store = await createStore({ backend, now });
    store.record('theory', draft);
    store.record('future-course', draft);
    store.rename('Learner');
    await store.settled();
    await backend.write(JOURNAL_PREFIX + 'unknown', 'unreadable entry');
    await backend.write(UNREADABLE_KEY, 'old log');
    await backend.write(SYNC_DEVICE_KEY, 'account');
    await backend.write(SYNC_PREFIX + 'account', 'server order and sent events');
    await backend.write('reminder.choice', 'on');
    expect(await store.erase()).toBe(true);
    expect(store.carried()).toEqual([]);
    expect(store.name()).toBe('');
    expect(firstVisit(store.events('theory'), THEORY.warmup as NonNullable<typeof THEORY.warmup>).page).toBe('hello');
    expect(await backend.keys(JOURNAL_PREFIX)).toEqual([]);
    expect(await backend.read(STORAGE_KEY)).toBeNull();
    expect(await backend.read(UNREADABLE_KEY)).toBeNull();
    expect(await backend.read(SYNC_DEVICE_KEY)).toBe('');
    expect(await backend.keys(SYNC_PREFIX)).toEqual([]);
    expect(await backend.read('reminder.choice')).toBe('on');
    const reopened = await createStore({ backend: native ? await openMirror(home.tab(), files) : home.tab(), now });
    expect(reopened.carried()).toEqual([]);
    reopened.record('theory', draft);
    await reopened.settled();
    expect(reopened.carried()).toHaveLength(1);
    expect((await createStore({ backend, now })).carried()).toHaveLength(1);
  });

  it('finishes cleanup after an erase is cut short, and can erase again', async () => {
    const home = origin();
    const fast = home.tab();
    const files = origin().tab();
    const base = native ? mirroredBackend(fast, files) : fast;
    let cut = false;
    const backend = { ...base, remove: (key: string) => cut ? Promise.reject(new Error('closed')) : base.remove(key) };
    const store = await createStore({ backend, now });
    store.record('theory', draft);
    await store.settled();
    cut = true;
    expect(await store.erase()).toBe(true);
    expect(store.carried()).toEqual([]);
    expect(JSON.parse((await base.read(ERASE_KEY)) ?? '{}').pending).toBeUndefined();
    cut = false;
    const reopened = await createStore({ backend, now });
    expect(reopened.carried()).toEqual([]);
    expect(await backend.read(STORAGE_KEY)).toBeNull();
    expect(await reopened.erase()).toBe(true);
  });
});

it('a paused second tab cannot put its old events back, even with a write already on its way', async () => {
  const home = origin();
  const fast = home.tab();
  let land: (() => void) | null = null;
  let hold = false;
  let reloads = 0;
  const other = await createStore({ backend: { ...fast, write: (key, text) => hold && key === STORAGE_KEY ? new Promise<void>((resolve) => { land = () => { void fast.write(key, text).then(resolve); }; }) : fast.write(key, text) }, now, onErase: () => { reloads++; } });
  const actor = await createStore({ backend: home.tab(), now });
  hold = true;
  other.record('theory', draft);
  await until(() => land !== null);
  await actor.erase();
  (land as unknown as () => void)();
  await other.settled();
  await tick();
  expect(reloads).toBe(1);
  expect(other.carried()).toEqual([]);
  // Let the eraser hear the old write too, before opening another page to clean it up.
  await new Promise((resolve) => setTimeout(resolve, 30));
  await actor.settled();
  expect(actor.carried()).toEqual([]);
  const fresh = await createStore({ backend: home.tab(), now });
  expect(fresh.carried()).toEqual([]);
  expect(home.texts.has(STORAGE_KEY)).toBe(false);
});

it('reads the other tab before its local check and refuses without pausing that tab', async () => {
  const home = origin();
  const locks = fakeLocks();
  const actor = await createStore({ backend: home.tab(), now, locks });
  const other = await createStore({ backend: home.tab(), now, locks });
  other.record('theory', draft);
  const before = other.carried();
  expect(await actor.erase(() => {
    expect(actor.carried()).toEqual(before);
    other.record('theory', draft);
    other.rename('During erase');
    return false;
  })).toBe(false);
  await other.settled();
  expect(other.carried()).toHaveLength(3);
});

it('cannot save an event held only in another tab whose journal and document writes failed', async () => {
  const home = origin();
  const blocked = home.tab();
  const other = await createStore({ backend: blocked, now });
  const actor = await createStore({ backend: home.tab(), now });
  blocked.failWrites = true;
  other.record('theory', draft);
  await other.settled();
  expect(other.problem()).toBe('write-failed');
  expect(other.carried()).toHaveLength(1);
  expect(await actor.erase(() => {
    expect(actor.carried()).toEqual([]);
    return true;
  })).toBe(true);
  await tick();
  expect(other.carried()).toEqual([]);
  expect(actor.carried()).toEqual([]);
});

it('an old fast copy on the phone cannot bring back an erased name, journal, or course', async () => {
  const fastHome = origin();
  const fileHome = origin();
  const fast = fastHome.tab();
  const files = fileHome.tab();
  const store = await createStore({ backend: await openMirror(fast, files), now });
  store.record('theory', draft);
  store.rename('Learner');
  await store.settled();
  const oldFast = new Map(fastHome.texts);
  await store.erase();
  // WebKit rolls its fast storage back after a kill. The app's files still hold the erase.
  fastHome.texts.clear();
  for (const [key, text] of oldFast) fastHome.texts.set(key, text);
  const fresh = await createStore({ backend: await openMirror(fast, files), now });
  expect(fresh.carried()).toEqual([]);
  expect(fresh.name()).toBe('');
  expect(fastHome.texts.has(STORAGE_KEY)).toBe(false);
  fresh.record('theory', draft);
  await fresh.settled();
  const currentFast = new Map(fastHome.texts);
  fresh.record('theory', draft);
  await fresh.settled();
  fastHome.texts.clear();
  for (const [key, text] of currentFast) fastHome.texts.set(key, text);
  const later = await createStore({ backend: await openMirror(fast, files), now });
  expect(later.carried()).toHaveLength(2);
});

it('refuses a final-save erase if any journal entry cannot be read, and never calls its save', async () => {
  const home = origin();
  const backend = home.tab();
  const store = await createStore({ backend, now });
  await backend.write(JOURNAL_PREFIX + 'future', 'a later journal format');
  let asked = false;
  expect(await store.erase(() => { asked = true; return true; })).toBe(false);
  expect(asked).toBe(false);
  expect(await backend.read(JOURNAL_PREFIX + 'future')).toBe('a later journal format');
});

it('clears a failed journal write when the local pass confirms its document', async () => {
  const home = origin();
  const base = home.tab();
  let failDocument = true;
  const store = await createStore({ backend: {
    ...base,
    write: (key, text) => key.startsWith(JOURNAL_PREFIX) || (key === STORAGE_KEY && failDocument)
      ? Promise.reject(new Error('full')) : base.write(key, text),
  }, now });
  store.record('theory', draft);
  await store.settled();
  failDocument = false;
  let checked = false;
  expect(await store.erase(() => { checked = true; return true; })).toBe(true);
  expect(checked).toBe(true);
});

it('retires a tab when browser storage loses its generation', async () => {
  const home = origin();
  let reloads = 0;
  const store = await createStore({ backend: home.tab(), now, onErase: () => { reloads++; } });
  await store.erase();
  home.texts.clear();
  expect(() => store.record('theory', draft)).toThrow('being erased');
  expect(reloads).toBe(1);
  expect(home.texts.has(ERASE_KEY)).toBe(false);
});

it('retries retired keys without pending when the native bridge resolves a removal but leaves the file', async () => {
  const fast = origin().tab();
  const files = origin().tab();
  let stuck = false;
  const backend = mirroredBackend(fast, { ...files, remove: (key) => stuck ? Promise.resolve() : files.remove(key) });
  const store = await createStore({ backend, now });
  store.record('theory', draft);
  await store.settled();
  stuck = true;
  expect(await store.erase()).toBe(true);
  expect(store.carried()).toEqual([]);
  expect(JSON.parse((await files.read(ERASE_KEY)) ?? '{}').pending).toBeUndefined();
  stuck = false;
  const fresh = await createStore({ backend, now });
  expect(fresh.carried()).toEqual([]);
  expect(await files.read(STORAGE_KEY)).toBeNull();
});

it('drains a pass that gave way before running the local check', async () => {
  const home = origin();
  const base = home.tab();
  const other = await createStore({ backend: home.tab(), now });
  other.record('theory', draft);
  await other.settled();
  const otherText = home.texts.get(STORAGE_KEY) as string;
  home.texts.clear();
  let reads = 0;
  let racing = false;
  const actor = await createStore({ backend: { ...unwatched(base), read: async (key) => {
    if (racing && key === STORAGE_KEY && ++reads === 2) home.texts.set(key, otherText);
    return base.read(key);
  } }, now });
  actor.record('theory', draft);
  await actor.settled();
  home.texts.delete(STORAGE_KEY);
  racing = true;
  let checked = false;
  expect(await actor.erase(() => {
    checked = true;
    expect(actor.carried()).toHaveLength(2);
    return false;
  })).toBe(false);
  expect(checked).toBe(true);
  expect(reads).toBeGreaterThan(2);
});

it('blocks record and rename locally, and defers merge, restore, and watch until the erase ends', async () => {
  const home = origin();
  const base = home.tab();
  const store = await createStore({ backend: base, now });
  store.record('theory', draft);
  await store.settled();
  const code = await store.backupCode();
  let release!: () => void;
  let commit = false;
  const gated = await createStore({ backend: { ...home.tab(), write: async (key, text) => {
    if (key === ERASE_KEY && JSON.parse(text).pending) {
      commit = true;
      await new Promise<void>((resolve) => { release = resolve; });
    }
    await base.write(key, text);
  } }, now });
  const erasing = gated.erase(() => true);
  await until(() => commit);
  expect(() => gated.record('theory', draft)).toThrow('being erased');
  expect(() => gated.rename('Later')).toThrow('being erased');
  const merging = gated.merge([{ course: 'future', event: { id: 'after' } }]);
  const restoring = gated.restore(code);
  // An old-generation watch must not change the memory that reset will clear.
  await base.write(STORAGE_KEY, JSON.stringify({ version: 1, courses: { future: { events: [{ id: 'old-watch' }] } } }));
  await tick();
  expect(gated.carried()).toHaveLength(1);
  release();
  expect(await erasing).toBe(true);
  expect(await merging).toBe(1);
  expect(await restoring).toEqual({ ok: true, added: 1 });
  expect(gated.carried().map(({ event }) => event.id)).not.toContain('old-watch');
  expect((await createStore({ backend: home.tab(), now })).carried()).toHaveLength(2);
});

it('watches the new generation even when cleanup throws', async () => {
  const home = origin();
  const base = home.tab();
  let fail = false;
  const actor = await createStore({ backend: { ...base, remove: (key) => fail ? Promise.reject(new Error('closed')) : base.remove(key) }, now });
  actor.record('theory', draft);
  await actor.settled();
  fail = true;
  expect(await actor.erase()).toBe(true);
  const other = await createStore({ backend: home.tab(), now });
  other.record('theory', draft);
  await other.settled();
  await until(() => actor.carried().length === 1);
});

it.each([null, '{', JSON.stringify({ id: 'current' })])('retires after the first metadata read failed, whatever the recovered record says: %s', async (text) => {
  const home = origin();
  const base = home.tab();
  if (text !== null) home.texts.set(ERASE_KEY, text);
  let blocked = true;
  let reloads = 0;
  const store = await createStore({ backend: { ...unwatched(base), read: (key) => blocked && key === ERASE_KEY ? Promise.reject(new Error('blocked')) : base.read(key) }, now, onErase: () => { reloads++; } });
  store.record('theory', draft);
  await store.settled();
  expect(home.texts.has(STORAGE_KEY)).toBe(false);
  expect(await base.keys(JOURNAL_PREFIX)).toEqual([]);
  blocked = false;
  await store.merge([]);
  expect(reloads).toBe(1);
  expect(store.writable()).toBe(false);
  expect(store.carried()).toEqual([]);
});

it.each(['{', '{}', 'null', '{"id":4}'])('treats malformed metadata as the first generation, keeps retired keys until an erase, and takes the server copy: %s', async (text) => {
  const home = origin();
  home.texts.set(ERASE_KEY, text);
  const retired = `${STORAGE_KEY}.generation.retired.${STORAGE_KEY}`;
  home.texts.set(retired, 'retired progress');
  expect(generationFrom(text)).toBeNull();
  const store = await createStore({ backend: home.tab(), now });
  expect(store.problem()).toBeNull();
  expect(home.texts.get(retired)).toBe('retired progress');
  await store.merge([{ course: 'future', event: { id: 'from-server' } }]);
  expect(store.carried().map(({ event }) => event.id)).toEqual(['from-server']);
  store.record('theory', draft);
  await store.settled();
  expect(home.texts.has(STORAGE_KEY)).toBe(true);
  expect(await store.erase()).toBe(true);
  expect(home.texts.has(retired)).toBe(false);
  expect(home.texts.has(STORAGE_KEY)).toBe(false);
  expect(store.carried()).toEqual([]);
});

it('keeps answers in memory and touches no progress key while generation reads reject', async () => {
  const base = origin().tab();
  const read = vi.fn((key: string) => key === ERASE_KEY ? Promise.reject(new Error('blocked')) : base.read(key));
  const write = vi.fn(base.write);
  const keys = vi.fn(base.keys);
  const remove = vi.fn(base.remove);
  const store = await createStore({ backend: { read, write, keys, remove }, now });
  store.record('theory', draft);
  store.rename('Learner');
  await store.settled();
  expect(store.carried()).toHaveLength(2);
  expect(store.name()).toBe('Learner');
  expect(store.problem()).toBe('write-failed');
  await expect(store.erase()).rejects.toThrow('generation is unavailable');
  expect(read.mock.calls.every(([key]) => key === ERASE_KEY)).toBe(true);
  expect(write).not.toHaveBeenCalled();
  expect(keys).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
  expect(store.carried()).toHaveLength(2);
});

it('ignores the mirror watch copy while the generation is unknown', async () => {
  const fast = origin().tab();
  const files = origin().tab();
  const retired = JSON.stringify({ version: 1, courses: { future: { events: [{ id: 'retired' }] } } });
  const backend = mirroredBackend(fast, { ...files, read: (key) => key === ERASE_KEY ? Promise.reject(new Error('disk')) : files.read(key) }, new Map([[STORAGE_KEY, retired]]));
  const store = await createStore({ backend, now });
  expect(store.problem()).toBe('write-failed');
  expect(store.carried()).toEqual([]);
});

it('clears sync state and pending before a retired key can fail, and preserves the next account on retry', async () => {
  const home = origin();
  const base = home.tab();
  const steps: string[] = [];
  let stuck = false;
  const backend = {
    ...base,
    write: (key: string, text: string) => {
      if (stuck) steps.push(key === ERASE_KEY ? (JSON.parse(text).pending ? 'commit' : 'finished') : key);
      return base.write(key, text);
    },
    remove: (key: string) => {
      if (stuck) steps.push(key);
      return stuck && key === STORAGE_KEY ? Promise.reject(new Error('stuck')) : base.remove(key);
    },
  };
  const store = await createStore({ backend, now });
  store.record('theory', draft);
  await store.settled();
  home.texts.set(SYNC_DEVICE_KEY, 'old-account');
  home.texts.set(SYNC_PREFIX + 'old-account', 'old memory');
  stuck = true;
  expect(await store.erase()).toBe(true);
  expect(steps).toEqual(['commit', SYNC_DEVICE_KEY, SYNC_PREFIX + 'old-account', 'finished', STORAGE_KEY]);
  expect(JSON.parse(home.texts.get(ERASE_KEY) ?? '{}').pending).toBeUndefined();
  expect(home.texts.has(STORAGE_KEY)).toBe(true);
  home.texts.set(SYNC_DEVICE_KEY, 'next-account');
  home.texts.set(SYNC_PREFIX + 'next-account', 'next memory');
  stuck = false;
  await createStore({ backend, now });
  expect(home.texts.has(STORAGE_KEY)).toBe(false);
  expect(home.texts.get(SYNC_DEVICE_KEY)).toBe('next-account');
  expect(home.texts.get(SYNC_PREFIX + 'next-account')).toBe('next memory');
});

it.each([false, true])('rechecks the generation before open cleanup and deletes nothing if it moved, with locks: %s', async (locking) => {
  const home = origin();
  const base = home.tab();
  home.texts.set(ERASE_KEY, JSON.stringify({ id: 'opening', pending: true }));
  home.texts.set(STORAGE_KEY, 'retired');
  home.texts.set(`${STORAGE_KEY}.generation.current.${STORAGE_KEY}`, 'current progress');
  home.texts.set(SYNC_DEVICE_KEY, 'next-account');
  let reads = 0;
  let watched = false;
  let held = false;
  let reloads = 0;
  const locks = { request: async <T>(_name: string, work: () => Promise<T>) => {
    held = true;
    try { return await work(); } finally { held = false; }
  } };
  const remove = vi.fn(base.remove);
  const write = vi.fn(base.write);
  const store = await createStore({ backend: {
    ...base, write, remove,
    read: (key) => {
      if (key === ERASE_KEY && ++reads === 2) {
        expect(watched).toBe(true);
        expect(held).toBe(locking);
        home.texts.set(ERASE_KEY, JSON.stringify({ id: 'current' }));
      }
      return base.read(key);
    },
    watch: (key, changed) => {
      if (key === ERASE_KEY) watched = true;
      return base.watch?.(key, changed) ?? (() => {});
    },
  }, locks: locking ? locks : null, now, onErase: () => { reloads++; } });
  expect(reloads).toBe(1);
  expect(store.writable()).toBe(false);
  expect(store.carried()).toEqual([]);
  expect(remove).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
  expect(home.texts.get(SYNC_DEVICE_KEY)).toBe('next-account');
});

it('skips open cleanup when its lock does not arrive, including a late grant', async () => {
  const home = origin();
  home.texts.set(ERASE_KEY, JSON.stringify({ id: 'current', pending: true }));
  home.texts.set(STORAGE_KEY, 'retired');
  home.texts.set(SYNC_DEVICE_KEY, 'old-account');
  const waiting: (() => Promise<unknown>)[] = [];
  const locks = { request: <T>(_name: string, work: () => Promise<T>) => new Promise<T>((resolve, reject) => {
    waiting.push(() => work().then(resolve, reject));
  }) };
  await createStore({ backend: home.tab(), locks, lockWait: 5, now });
  expect(waiting).toHaveLength(2);
  await waiting[0]?.();
  await waiting[1]?.();
  expect(home.texts.get(STORAGE_KEY)).toBe('retired');
  expect(home.texts.get(SYNC_DEVICE_KEY)).toBe('old-account');
  expect(JSON.parse(home.texts.get(ERASE_KEY) ?? '{}').pending).toBe(true);
});

it('uses pending from the cleanup read when another page already finished that generation', async () => {
  const home = origin();
  const base = home.tab();
  home.texts.set(ERASE_KEY, JSON.stringify({ id: 'current', pending: true }));
  home.texts.set(STORAGE_KEY, 'retired');
  home.texts.set(SYNC_DEVICE_KEY, 'next-account');
  home.texts.set(SYNC_PREFIX + 'next-account', 'next memory');
  let reads = 0;
  await createStore({ backend: { ...base, read: (key) => {
    if (key === ERASE_KEY && ++reads === 2) home.texts.set(ERASE_KEY, JSON.stringify({ id: 'current' }));
    return base.read(key);
  } }, now, locks: fakeLocks() });
  expect(home.texts.has(STORAGE_KEY)).toBe(false);
  expect(home.texts.get(SYNC_DEVICE_KEY)).toBe('next-account');
  expect(home.texts.get(SYNC_PREFIX + 'next-account')).toBe('next memory');
});

it('takes no cleanup lock in the first generation', async () => {
  const locks = fakeLocks();
  let requests = 0;
  await createStore({ backend: origin().tab(), locks: { request: (name, work) => {
    requests++;
    return locks.request(name, work);
  } }, now });
  // Only the first progress pass asks for a lock.
  expect(requests).toBe(1);
});

it('peeks at storage before committing an erase even when no generation event arrived', async () => {
  const home = origin();
  const store = await createStore({ backend: home.tab(), now });
  expect(await store.erase(() => {
    home.texts.set(ERASE_KEY, JSON.stringify({ id: 'another-page' }));
    return true;
  })).toBe(false);
  expect(home.texts.get(ERASE_KEY)).toBe(JSON.stringify({ id: 'another-page' }));
  expect(home.writes.filter(({ key }) => key === ERASE_KEY)).toEqual([]);
});

it('refuses a checked erase after five give-ways without forcing a write over unread text', async () => {
  const home = origin();
  const base = home.tab();
  let racing = false;
  let reads = 0;
  const store = await createStore({ backend: { ...unwatched(base), read: (key) => {
    if (racing && key === STORAGE_KEY) home.texts.set(key, JSON.stringify({ version: 1, courses: { future: { events: [{ id: `racing-${++reads}` }] } } }));
    return base.read(key);
  } }, now });
  store.record('theory', draft);
  await store.settled();
  const before = home.writes.length;
  racing = true;
  const check = vi.fn(() => true);
  expect(await store.erase(check)).toBe(false);
  racing = false;
  expect(reads).toBe(12);
  expect(check).not.toHaveBeenCalled();
  expect(home.writes).toHaveLength(before);
  expect(home.texts.get(STORAGE_KEY)).toContain('racing-12');
  expect(home.texts.has(ERASE_KEY)).toBe(false);
  // Nothing failed. The save that follows gives way afresh, reads what the other writer left, and writes over nothing unread.
  await until(() => home.writes.length > before);
  await store.settled();
  expect(store.problem()).toBeNull();
  expect(reads).toBe(12);
});

it('holds writes through a generation read that fails mid-visit, and goes on without a reload when it reads the same again', async () => {
  const home = origin();
  const base = home.tab();
  let blocked = false;
  let reloads = 0;
  const store = await createStore({ backend: { ...base, peek: (key) => {
    if (blocked) throw new Error('blocked');
    return base.peek?.(key) ?? null;
  } }, now, onErase: () => { reloads++; } });
  blocked = true;
  // Taken in memory while the generation can't be read, as a blocked store always has.
  store.record('theory', draft);
  await store.settled();
  expect(home.journal).toEqual([]);
  blocked = false;
  store.rename('Learner');
  await store.settled();
  expect(reloads).toBe(0);
  expect(store.writable()).toBe(true);
  expect(store.carried()).toHaveLength(2);
  expect(store.problem()).toBeNull();
  const fresh = await createStore({ backend: home.tab(), now });
  expect(fresh.carried()).toHaveLength(2);
  expect(fresh.name()).toBe('Learner');
});

it('with no lock, stops open cleanup at the step another tab erases under, and neither rolls the generation back nor deletes its keys', async () => {
  const home = origin();
  const base = home.tab();
  const current = `${STORAGE_KEY}.generation.current.${STORAGE_KEY}`;
  home.texts.set(ERASE_KEY, JSON.stringify({ id: 'opening', pending: true }));
  home.texts.set(STORAGE_KEY, 'retired');
  let reloads = 0;
  const store = await createStore({ backend: { ...base, write: async (key, text) => {
    await base.write(key, text);
    if (key !== SYNC_DEVICE_KEY) return;
    // Another tab starts over here, between this cleanup's steps, and saves under its new generation.
    home.texts.set(ERASE_KEY, JSON.stringify({ id: 'current', pending: true }));
    home.texts.set(current, 'current progress');
    home.texts.set(SYNC_PREFIX + 'next-account', 'next memory');
  } }, locks: null, now, onErase: () => { reloads++; } });
  expect(reloads).toBe(1);
  expect(store.writable()).toBe(false);
  expect(JSON.parse(home.texts.get(ERASE_KEY) ?? '{}')).toEqual({ id: 'current', pending: true });
  expect(home.texts.get(current)).toBe('current progress');
});

it('tries the sync record three times, leaves it owed when it will not clear, and still removes the retired keys', async () => {
  const home = origin();
  const base = home.tab();
  let tries = 0;
  let full = false;
  const backend = { ...base, write: (key: string, text: string) => {
    if (full && key === SYNC_DEVICE_KEY) { tries++; return Promise.reject(new Error('storage full')); }
    return base.write(key, text);
  } };
  const store = await createStore({ backend, now });
  store.record('theory', draft);
  await store.settled();
  expect(home.texts.has(STORAGE_KEY)).toBe(true);
  full = true;
  expect(await store.erase()).toBe(true);
  expect(tries).toBe(3);
  expect(home.texts.has(STORAGE_KEY)).toBe(false);
  expect(JSON.parse(home.texts.get(ERASE_KEY) ?? '{}').pending).toBe(true);
  // The next open, with room again, finishes it.
  full = false;
  await createStore({ backend, now });
  expect(JSON.parse(home.texts.get(ERASE_KEY) ?? '{}').pending).toBeUndefined();
  expect(home.texts.get(SYNC_DEVICE_KEY)).toBe('');
});
