import { describe, expect, it } from 'vitest';
import { createAccount } from '../../src/account/session';
import type { AccountSync } from '../../src/core/account';
import type { EventDraft, Run } from '../../src/core/events';
import type { Store } from '../../src/core/storage';
import { createStore } from '../../src/store/store';
import { startSync } from '../../src/sync';
import { lockKit } from '../support/kit';
import { fakeLocks, origin } from '../support/origin';
import { world } from '../support/servers';
import type { World } from '../support/servers';

const run: Run = { kind: 'lesson', id: 'run-1', section: '1', lesson: 'chord-1' };
const answer: EventDraft = { type: 'answer', run, questionId: 'v1:spellChord:C:1', correct: true };
const NOW = Date.parse('2026-12-23T15:00:00Z');
const openStore = (): Promise<Store> => createStore({ backend: origin().tab(), now: () => NOW, timeZone: 'America/New_York', locks: fakeLocks() });
const until = async (done: () => boolean, what = 'it') => {
  for (let wait = 0; wait < 400 && !done(); wait++) await new Promise((resolve) => setTimeout(resolve, 1));
  expect(done(), what).toBe(true);
};
const rest = () => new Promise((resolve) => setTimeout(resolve, 25));

async function tab(w: World, opts: { keys?: Map<string, string>; store?: Store; session?: string; blockTroubleWrite?: () => boolean } = {}) {
  const store = opts.store ?? (await openStore());
  const keys = opts.keys ?? new Map<string, string>();
  const server = w.server(() => 'alice');
  if (opts.session) server.set(opts.session);
  const hooks = { wake: () => {} };
  const day = { now: '2026-12-01' };
  const joined = {
    read: () => Promise.resolve(keys.get('device') ?? null),
    write: (uid: string) => Promise.resolve(void keys.set('device', uid)),
    clear: (uid: string) => Promise.resolve(void (keys.get('device') === uid && keys.delete('device'))),
  };
  const account = createAccount({
    store,
    server: () => Promise.resolve(server),
    sync: () =>
      Promise.resolve({
        start: (uid, remote) =>
          startSync({
            store,
            remote,
            account: uid,
            memory: {
              read: () => Promise.resolve(keys.get(`sync.${uid}`) ?? null),
              write: (text) => Promise.resolve(void keys.set(`sync.${uid}`, text)),
            },
            device: joined,
            now: () => NOW,
          }),
        ...lockKit(),
      }),
    forget: (uid) => Promise.resolve(void keys.delete(`sync.${uid}`)),
    device: joined,
    hint: {
      read: () => keys.get('hint') ?? null,
      write: (uid) => void (uid === null ? keys.delete('hint') : keys.set('hint', uid)),
    },
    wake(again) {
      hooks.wake = again;
      return () => {};
    },
    trouble: {
      read: () => keys.get('trouble') ?? null,
      write(text) {
        if (text !== null && opts.blockTroubleWrite?.()) throw new Error('QuotaExceededError');
        if (text === null) keys.delete('trouble');
        else keys.set('trouble', text);
      },
      today: () => day.now,
    },
  });
  const sync = (): AccountSync | null => {
    const state = account.state();
    return state.status === 'signed-in' ? state.sync : null;
  };
  return {
    store,
    keys,
    day,
    account,
    sync,
    wake: () => hooks.wake(),
    synced: () => until(() => sync() === 'ok', 'sync is ok'),
  };
}

describe('the days a save went wrong, across a sign-out, a delete, and two tabs', () => {
  it('sign-out leaves no trouble record behind', async () => {
    const w = world();
    const phone = await tab(w);
    phone.store.record('theory', answer);
    await phone.account.signIn();
    await phone.synced();

    // Three days of failed saves create a lasting trouble record for uid-alice.
    w.events('uid-alice').fail('failed');
    for (const date of ['2026-12-01', '2026-12-02', '2026-12-03']) {
      phone.day.now = date;
      phone.wake();
      await until(() => phone.sync() === 'trouble', date);
      await rest();
    }
    expect(phone.account.state()).toMatchObject({ lasting: { kind: 'failed', days: 3 } });

    await phone.account.signOut();
    expect(phone.keys.has('trouble')).toBe(false);
    phone.account.stop();
  });

  it('delete account leaves no trouble record with the deleted account ID behind', async () => {
    const w = world();
    const phone = await tab(w);
    phone.store.record('theory', answer);
    await phone.account.signIn();
    await phone.synced();

    // Push is refused on 3 days. A delete stops there, before anything is marked: its last sync did not go through.
    w.events('uid-alice').fail('refused');
    for (const date of ['2026-12-01', '2026-12-02', '2026-12-03']) {
      phone.day.now = date;
      phone.wake();
      await until(() => phone.sync() === 'trouble', date);
      await rest();
    }
    expect(phone.keys.get('trouble')).toContain('uid-alice');

    expect(await phone.account.remove()).toEqual({ ok: false, why: 'failed' });
    expect(w.marked('uid-alice')).toBe(false);
    expect(phone.keys.get('trouble')).toContain('uid-alice');
    // The server takes the saves again, and the delete goes through, leaving nothing with the account's ID.
    w.events('uid-alice').fail(null);
    const result = await phone.account.remove();
    expect(result).toEqual({ ok: true });
    expect(phone.keys.has('trouble')).toBe(false);
    phone.account.stop();
  });

  it('a tab that fell back to heldOnly when storage was full does not overwrite newer trouble days from another tab once storage frees up', async () => {
    const w = world();
    let full = true;
    const a = await tab(w, { blockTroubleWrite: () => full });
    a.store.record('theory', answer);
    await a.account.signIn();
    await a.synced();

    // Day 1: storage is full when Tab A fails, so Tab A holds ['2026-12-01'] in heldOnly.
    w.events('uid-alice').fail('failed');
    a.day.now = '2026-12-01';
    a.wake();
    await until(() => a.sync() === 'trouble', 'day 1 in tab A');
    await rest();

    // Storage frees up. Tab B runs on Days 1, 2, and 3 and reaches 3 lasting days.
    full = false;
    const b = await tab(w, { keys: a.keys, store: a.store, session: 'uid-alice' });
    for (const date of ['2026-12-01', '2026-12-02', '2026-12-03']) {
      b.day.now = date;
      b.wake();
      await until(() => b.sync() === 'trouble', `day ${date} in tab B`);
      await rest();
    }
    expect(b.account.state()).toMatchObject({ lasting: { kind: 'failed', days: 3 } });

    // Tab A wakes on Day 3 and fails: it must not overwrite storage with only ['2026-12-01', '2026-12-03'] (2 days).
    a.day.now = '2026-12-03';
    a.wake();
    await rest();

    expect(JSON.parse(a.keys.get('trouble') ?? 'null')).toMatchObject({ days: ['2026-12-01', '2026-12-02', '2026-12-03'] });
    expect(a.account.state()).toMatchObject({ lasting: { kind: 'failed', days: 3 } });
    a.account.stop();
    b.account.stop();
  });
});
