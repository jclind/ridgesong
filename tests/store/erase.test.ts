import { describe, expect, it } from 'vitest';
import { ERASE_KEY, JOURNAL_PREFIX, STORAGE_KEY, SYNC_DEVICE_KEY, SYNC_PREFIX, UNREADABLE_KEY } from '../../src/core/storage';
import { THEORY } from '../../src/courses';
import { firstVisit } from '../../src/first/place';
import { mirroredBackend, openMirror } from '../../src/store/native-backend';
import { createStore } from '../../src/store/store';
import { fakeLocks, origin, tick, until } from '../support/origin';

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
    await expect(store.erase()).rejects.toThrow('closed');
    expect(store.carried()).toEqual([]);
    expect(JSON.parse((await base.read(ERASE_KEY)) ?? '{}').pending).toBe(true);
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

it('closes all tabs to new answers during a final save, includes the journal, and keeps everything when that save fails', async () => {
  const home = origin();
  const locks = fakeLocks();
  const actor = await createStore({ backend: home.tab(), now, locks });
  const other = await createStore({ backend: home.tab(), now, locks });
  other.record('theory', draft);
  const before = other.carried();
  expect(await actor.erase(async () => {
    expect(actor.carried()).toEqual(before);
    expect(() => other.record('theory', draft)).toThrow('being erased');
    expect(() => other.rename('During erase')).toThrow('being erased');
    return false;
  })).toBe(false);
  expect(actor.carried()).toEqual(before);
  other.record('theory', draft);
  await other.settled();
  expect(other.carried()).toHaveLength(2);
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
  expect(await actor.erase(async () => {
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
  expect(await store.erase(async () => { asked = true; return true; })).toBe(false);
  expect(asked).toBe(false);
  expect(await backend.read(JOURNAL_PREFIX + 'future')).toBe('a later journal format');
});

it('refuses a final save after this page failed to journal an answer, until a confirmed save clears the failure', async () => {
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
  let asked = false;
  expect(await store.erase(async () => { asked = true; return true; })).toBe(false);
  expect(asked).toBe(false);
  expect(store.carried()).toHaveLength(1);
  // The next normal save confirms the document and clears the failed journal entry.
  await store.merge(store.carried());
  expect(await store.erase(async () => true)).toBe(true);
});

it('recovers an abandoned freeze on opening and keeps the old progress', async () => {
  const home = origin();
  const backend = home.tab();
  const store = await createStore({ backend, now });
  store.record('theory', draft);
  await store.settled();
  await backend.write(ERASE_KEY, JSON.stringify({ id: '', frozen: true }));
  const opened = await createStore({ backend, now, locks: fakeLocks() });
  expect(opened.carried()).toHaveLength(1);
  opened.record('theory', draft);
  await opened.settled();
  expect(opened.carried()).toHaveLength(2);
});

it('losing browser storage after an erase preserves the current page and repairs its generation', async () => {
  const home = origin();
  const store = await createStore({ backend: home.tab(), now });
  await store.erase();
  store.record('theory', draft);
  await store.settled();
  const before = store.carried();
  home.texts.clear();
  store.record('theory', draft);
  await store.settled();
  expect(store.carried()).toHaveLength(2);
  expect(store.carried()).toEqual(expect.arrayContaining([...before]));
  expect(home.texts.has(ERASE_KEY)).toBe(true);
  const fresh = await createStore({ backend: home.tab(), now });
  expect(fresh.carried()).toEqual(store.carried());
});

it('keeps cleanup pending when the native bridge resolves a removal but leaves the file', async () => {
  const fast = origin().tab();
  const files = origin().tab();
  let stuck = false;
  const backend = mirroredBackend(fast, { ...files, remove: (key) => stuck ? Promise.resolve() : files.remove(key) });
  const store = await createStore({ backend, now });
  store.record('theory', draft);
  await store.settled();
  stuck = true;
  await expect(store.erase()).rejects.toThrow('cleanup did not finish');
  expect(store.carried()).toEqual([]);
  expect(JSON.parse((await files.read(ERASE_KEY)) ?? '{}').pending).toBe(true);
  stuck = false;
  const fresh = await createStore({ backend, now });
  expect(fresh.carried()).toEqual([]);
  expect(await files.read(STORAGE_KEY)).toBeNull();
});
