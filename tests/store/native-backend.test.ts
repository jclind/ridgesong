import { describe, expect, it } from 'vitest';
import type { EventDraft, Run } from '../../src/core/events';
import { JOURNAL_PREFIX, STORAGE_KEY } from '../../src/core/storage';
import type { AppFiles } from '../../src/store/native-backend';
import { mirroredBackend, openMirror } from '../../src/store/native-backend';
import { createStore } from '../../src/store/store';
import { webBackend } from '../../src/store/web-backend';

function fakeStorage() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, text: string) => void items.set(key, text),
    removeItem: (key: string) => void items.delete(key),
    key: (index: number) => [...items.keys()][index] ?? null,
    get length() {
      return items.size;
    },
  };
}

function fakeFiles(broken = false) {
  const files = new Map<string, string>();
  const fail = () => Promise.reject(new Error('disk'));
  const api: AppFiles = {
    read: (key) => (broken ? fail() : Promise.resolve(files.get(key) ?? null)),
    write: (key, text) => (broken ? fail() : (files.set(key, text), Promise.resolve())),
    keys: (prefix) => (broken ? fail() : Promise.resolve([...files.keys()].filter((key) => key.startsWith(prefix)))),
    remove: (key) => (broken ? fail() : (files.delete(key), Promise.resolve())),
  };
  return { files, api };
}

describe('the native backend', () => {
  it('stores the text in local storage before write returns, and copies it to a file', async () => {
    const storage = fakeStorage();
    const { files, api } = fakeFiles();
    const backend = mirroredBackend(webBackend(() => storage), api);
    const writing = backend.write('k', 'one');
    expect(storage.items.get('k')).toBe('one');
    await writing;
    expect(files.get('k')).toBe('one');
  });

  it('reads a key local storage lost back from its file, and puts it back', async () => {
    const storage = fakeStorage();
    const { files, api } = fakeFiles();
    files.set('k', 'kept');
    const backend = mirroredBackend(webBackend(() => storage), api);
    expect(await backend.read('k')).toBe('kept');
    expect(storage.items.get('k')).toBe('kept');
  });

  it('reads local storage first, since it always holds the newest text', async () => {
    const storage = fakeStorage();
    const { files, api } = fakeFiles();
    storage.items.set('k', 'new');
    files.set('k', 'old');
    expect(await mirroredBackend(webBackend(() => storage), api).read('k')).toBe('new');
  });

  it('lists the keys of both, and removes from both', async () => {
    const storage = fakeStorage();
    const { files, api } = fakeFiles();
    storage.items.set('j:1', 'a');
    files.set('j:1', 'a');
    files.set('j:2', 'b');
    files.set('x', 'c');
    const backend = mirroredBackend(webBackend(() => storage), api);
    expect([...(await backend.keys('j:'))].sort()).toEqual(['j:1', 'j:2']);
    await backend.remove('j:1');
    expect(storage.items.has('j:1')).toBe(false);
    expect(files.has('j:1')).toBe(false);
  });

  it('confirms a save only once the file has it too, so the journal keeps the event', async () => {
    const storage = fakeStorage();
    const { api } = fakeFiles(true);
    const backend = mirroredBackend(webBackend(() => storage), api);
    await expect(backend.write('k', 'one')).rejects.toThrow('disk');
    // Local storage still has it, so the page reads what it saved.
    expect(await backend.read('k')).toBe('one');
  });

  it('refuses a read when local storage lost the key and the file is there but unreadable, so nothing is written over it', async () => {
    const storage = fakeStorage();
    const { api } = fakeFiles(true);
    await expect(mirroredBackend(webBackend(() => storage), api).read('k')).rejects.toThrow('disk');
  });

  it('for a key whose copies differed at open, reads the file and hands the store local storage\'s text inside the watch call, until a write lands in both', async () => {
    const storage = fakeStorage();
    const { files, api } = fakeFiles();
    storage.items.set('k', 'here');
    files.set('k', 'there');
    const heard: (string | null | undefined)[] = [];
    const backend = mirroredBackend(webBackend(() => storage), api, new Map([['k', 'here']]));
    backend.watch?.('k', (text) => heard.push(text));
    expect(heard).toEqual(['here']);
    backend.watch?.('other', (text) => heard.push(text));
    expect(heard).toEqual(['here']);
    expect(await backend.read('k')).toBe('there');
    await backend.write('k', 'both');
    storage.items.set('k', 'here again');
    expect(await backend.read('k')).toBe('here again');
  });

  it('rejects a write local storage refuses', async () => {
    const { api } = fakeFiles();
    const full = { ...fakeStorage(), setItem: () => { throw new Error('full'); } };
    await expect(mirroredBackend(webBackend(() => full), api).write('k', 'one')).rejects.toThrow('full');
  });

  it('keeps an event that reached the file when the app was killed before local storage was on disk', async () => {
    const run: Run = { kind: 'lesson', id: 'run-1', section: '1', lesson: 'chord-1' };
    const answer = (correct: boolean): EventDraft => ({ type: 'answer', run, questionId: 'v1:spellChord:C:1', correct });
    const storage = fakeStorage();
    const { files, api } = fakeFiles();
    const now = () => Date.parse('2026-12-19T15:00:00Z');
    const first = await createStore({ backend: await openMirror(webBackend(() => storage), api), now, timeZone: 'America/New_York', locks: null });
    const one = first.record('theory', answer(false));
    await first.settled();
    const older = storage.items.get(STORAGE_KEY) ?? '';
    const two = first.record('theory', answer(true));
    await first.settled();
    // The kill: local storage comes back with the older text and no journal, and the file has the newer one.
    storage.items.clear();
    storage.items.set(STORAGE_KEY, older);
    expect(files.get(STORAGE_KEY)).not.toBe(older);
    const second = await createStore({ backend: await openMirror(webBackend(() => storage), api), now, timeZone: 'America/New_York', locks: null });
    await second.settled();
    expect(second.events('theory').map((event) => event.id).sort()).toEqual([one.id, two.id].sort());
    // And the file was not written over with the thinner text.
    const third = await createStore({ backend: await openMirror(webBackend(() => fakeStorage()), api), now, timeZone: 'America/New_York', locks: null });
    expect(third.events('theory')).toHaveLength(2);
  });

  describe('when the file fell behind local storage', () => {
    const run: Run = { kind: 'lesson', id: 'run-1', section: '1', lesson: 'chord-1' };
    const miss: EventDraft = { type: 'answer', run, questionId: 'v1:spellChord:C:1', correct: false };
    const now = () => Date.parse('2026-12-22T15:00:00Z');
    const openOn = async (storage: ReturnType<typeof fakeStorage>, api: AppFiles) => createStore({ backend: await openMirror(webBackend(() => storage), api), now, timeZone: 'UTC', locks: null });
    /** Files whose writes fail while `down` is true. */
    function flakyFiles() {
      const { files, api } = fakeFiles();
      const state = { down: false, unreadable: false };
      const flaky: AppFiles = {
        ...api,
        read: (key) => (state.unreadable ? Promise.reject(new Error('disk')) : api.read(key)),
        write: (key, text) => (state.down ? Promise.reject(new Error('disk')) : api.write(key, text)),
      };
      return { files, api: flaky, state };
    }

    it('a file write that failed is repaired at the next open, before the journal lets the event go', async () => {
      const storage = fakeStorage();
      const { files, api, state } = flakyFiles();
      const first = await openOn(storage, api);
      first.record('theory', miss);
      await first.settled();
      state.down = true;
      const lost = first.record('theory', miss);
      await first.settled();
      expect(first.problem()).toBe('write-failed');
      state.down = false;
      // Reopened with room on the disk, then iOS clears local storage.
      const second = await openOn(storage, api);
      await second.settled();
      expect(second.problem()).toBe(null);
      storage.items.clear();
      const third = await openOn(storage, api);
      expect(third.events('theory').map(({ id }) => id)).toContain(lost.id);
      expect(files.get(STORAGE_KEY)).toBeDefined();
    });

    it('a missing file is given local storage\'s text at open', async () => {
      const storage = fakeStorage();
      const { files, api } = fakeFiles();
      const first = await openOn(storage, api);
      const mine = first.record('theory', miss);
      await first.settled();
      files.clear();
      await openOn(storage, api);
      storage.items.clear();
      expect((await openOn(storage, api)).events('theory').map(({ id }) => id)).toEqual([mine.id]);
    });

    it.each([
      ['a later prefix', 'rs2.AAAA'],
      ['a later version', JSON.stringify({ version: 2, courses: { theory: { events: [] } } })],
    ])('a newer build\'s file is never written over by local storage\'s older text: %s', async (_name, newer) => {
      const storage = fakeStorage();
      const { files, api } = fakeFiles();
      const first = await openOn(storage, api);
      first.record('theory', miss);
      await first.settled();
      files.set(STORAGE_KEY, newer);
      const second = await openOn(storage, api);
      expect(second.problem()).toBe('newer-build');
      const mine = second.record('theory', miss);
      await second.settled();
      expect(files.get(STORAGE_KEY)).toBe(newer);
      expect(storage.items.has(JOURNAL_PREFIX + mine.id)).toBe(true);
    });

    it('a file that is there and can\'t be read is not written over, and is merged once it can be', async () => {
      const storage = fakeStorage();
      const { files, api, state } = flakyFiles();
      const first = await openOn(storage, api);
      const kept = first.record('theory', miss);
      await first.settled();
      // Only the file has this one: the app was killed before WebKit put local storage on disk.
      const older = storage.items.get(STORAGE_KEY) ?? '';
      const onlyFile = first.record('theory', miss);
      await first.settled();
      storage.items.clear();
      storage.items.set(STORAGE_KEY, older);
      const inFile = files.get(STORAGE_KEY);
      state.unreadable = true;
      const second = await openOn(storage, api);
      second.record('theory', miss);
      await second.settled();
      expect(second.problem()).toBe('write-failed');
      expect(files.get(STORAGE_KEY)).toBe(inFile);
      state.unreadable = false;
      second.record('theory', miss);
      await second.settled();
      expect(second.problem()).toBe(null);
      storage.items.clear();
      const ids = (await openOn(storage, api)).events('theory').map(({ id }) => id);
      expect(ids).toEqual(expect.arrayContaining([kept.id, onlyFile.id]));
      expect(ids).toHaveLength(4);
    });
  });
});

it.each(['{', '{}', 'null'])('opens with unreadable generation metadata %s without writing a generation 0 journal', async (text) => {
  const storage = fakeStorage();
  const { files, api } = fakeFiles();
  files.set('ridgesong.erase', text);
  files.set(`${STORAGE_KEY}.generation.current.${STORAGE_KEY}`, 'saved in another generation');
  const before = new Map(files);
  const backend = await openMirror(webBackend(() => storage), api);
  const store = await createStore({ backend, now: () => 0 });
  expect(store.problem()).toBe('write-failed');
  store.rename('Learner');
  await store.settled();
  expect(files).toEqual(before);
  expect(storage.items.size).toBe(0);
});
