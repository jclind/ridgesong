import { describe, expect, it } from 'vitest';
import { createAccount } from '../../src/account/session';
import { AccountError } from '../../src/core/account';
import type { Account, AccountSync } from '../../src/core/account';
import type { EventDraft, Run } from '../../src/core/events';
import type { Store } from '../../src/core/storage';
import { createStore } from '../../src/store/store';
import type { Locks } from '../../src/store/store';
import { startSync } from '../../src/sync';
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
/** Lets everything already under way finish. */
const rest = () => new Promise((resolve) => setTimeout(resolve, 25));

const HINT = 'hint';
const OWED = 'owed';
const HALT = 'halt';
const DEVICE = 'device';
const memoryKey = (account: string) => `sync.${account}`;

/**
 * A device: its store, its keys, and the account on it, on the world's server. `keys` and
 * `store` are handed in to open the same device again, as a later visit does.
 */
async function device(w: World, who = 'alice', kept: { keys?: Map<string, string>; store?: Store; session?: string; unloaded?: boolean; asks?: boolean } = {}) {
  const store = kept.store ?? (await openStore());
  const keys = kept.keys ?? new Map<string, string>();
  // The keys stand for the device: a later visit handed the same keys has the session the first one had.
  const base = w.server(() => learner.name, keys);
  const server = { ...base, identity: { ...base.identity, asks: kept.asks === true } };
  // The session the server's side kept from the visit before.
  if (kept.session) server.set(kept.session);
  const learner = { name: who };
  const loads = { server: 0, sync: 0, again: 0, fail: kept.unloaded === true, failSync: false };
  /** Set when another tab's step of sync never lets go of the device's lock. */
  const lock = { stuck: false };
  const starts: string[] = [];
  const hooks = { wake: () => {}, hint: () => {}, device: () => {} };
  /** The day, as the store would say it. A test moves it. */
  const day = { now: '2026-12-01' };
  const joined = {
    read: () => Promise.resolve(keys.get(DEVICE) ?? null),
    write: (account: string) => Promise.resolve(void keys.set(DEVICE, account)),
    clear: (account: string) => {
      if (keys.get(DEVICE) !== account) return Promise.resolve();
      w.log.push('clear device');
      keys.delete(DEVICE);
      return Promise.resolve();
    },
    watch(changed: () => void) {
      hooks.device = changed;
      return () => {};
    },
  };
  const account = createAccount({
    store,
    server: () => {
      loads.server += 1;
      return loads.fail ? Promise.reject(new Error('the code did not load')) : Promise.resolve(server);
    },
    sync: () => {
      loads.sync += 1;
      if (loads.failSync) return Promise.reject(new Error('the sync loop did not load'));
      return Promise.resolve({
        start(uid, remote) {
          starts.push(uid);
          w.log.push(`start ${uid}`);
          const sync = startSync({ store, remote, account: uid, memory: { read: () => Promise.resolve(keys.get(memoryKey(uid)) ?? null), write: (text) => Promise.resolve(void keys.set(memoryKey(uid), text)) }, device: joined, now: () => NOW });
          return {
            ...sync,
            stop() {
              w.log.push(`stop ${uid}`);
              sync.stop();
            },
          };
        },
        async alone(work) {
          if (lock.stuck) throw new AccountError('failed');
          w.log.push('alone');
          try {
            return await work();
          } finally {
            w.log.push('together');
          }
        },
        async behind(work) {
          if (lock.stuck) return 'busy';
          w.log.push('alone');
          try {
            await work();
            return 'ran';
          } finally {
            w.log.push('together');
          }
        },
      });
    },
    forget(uid) {
      w.log.push(`forget ${uid}`);
      keys.delete(memoryKey(uid));
      return Promise.resolve();
    },
    device: joined,
    owed: {
      read: () => keys.get(OWED) ?? null,
      write: (uid) => void (uid === null ? keys.delete(OWED) : keys.set(OWED, uid)),
    },
    halt: {
      read: () => keys.get(HALT) ?? null,
      write: (text) => void (text === null ? keys.delete(HALT) : keys.set(HALT, text)),
    },
    hint: {
      read: () => keys.get(HINT) ?? null,
      write: (uid) => void (uid === null ? keys.delete(HINT) : keys.set(HINT, uid)),
      watch(changed) {
        hooks.hint = changed;
        return () => {};
      },
    },
    wake(again) {
      hooks.wake = again;
      return () => {};
    },
    // The page loads again. A test opens the page that loads then, with `device` and the same keys.
    reload: () => void (loads.again += 1),
    trouble: { read: () => keys.get('trouble') ?? null, write: (text) => void (text === null ? keys.delete('trouble') : keys.set('trouble', text)), today: () => day.now },
  });
  const sync = (): AccountSync | null => {
    const state = account.state();
    return state.status === 'signed-in' ? state.sync : null;
  };
  return {
    store,
    keys,
    day,
    server,
    learner,
    loads,
    lock,
    starts,
    account,
    sync,
    wake: () => hooks.wake(),
    /** Another tab changed the hint. */
    hinted: () => hooks.hint(),
    /** Another tab changed which account the device's progress has joined. */
    joinedElsewhere: () => hooks.device(),
    ids: () => store.carried().map(({ event }) => event.id).sort(),
    synced: () => until(() => sync() === 'ok', 'sync is ok'),
  };
}
const states = (account: Account) => {
  const seen: string[] = [];
  const say = () => {
    const state = account.state();
    seen.push(state.status === 'signed-in' ? `signed-in ${state.sync}` : state.status);
  };
  account.subscribe(say);
  return seen;
};

describe('a learner who never signs in', () => {
  it('loads none of the server\'s code and sends nothing', async () => {
    const w = world();
    const phone = await device(w);
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    phone.store.record('theory', answer);
    await phone.store.settled();
    phone.wake();
    await rest();
    expect(phone.loads).toMatchObject({ server: 0, sync: 0 });
    expect(phone.starts).toEqual([]);
    expect(w.held('uid-alice')).toEqual([]);
    expect([...phone.keys.keys()]).toEqual([]);
  });

  it('loads it when the page that offers signing in opens, and still sends nothing', async () => {
    const w = world();
    const phone = await device(w);
    phone.store.record('theory', answer);
    phone.account.prepare();
    await rest();
    expect(phone.loads.server).toBe(1);
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    expect(phone.starts).toEqual([]);
    expect(w.held('uid-alice')).toEqual([]);
  });
});

describe('whether deleting shows the way in once more', () => {
  it('is false before loading and stays false with a server that shows nothing', async () => {
    const phone = await device(world());
    const seen: boolean[] = [];
    phone.account.subscribe(() => seen.push(phone.account.asksAgain()));
    expect(phone.account.asksAgain()).toBe(false);
    phone.account.prepare();
    expect(phone.account.asksAgain()).toBe(false);
    await rest();
    expect(phone.loads.server).toBe(1);
    expect(phone.account.asksAgain()).toBe(false);
    expect(seen).toEqual([]);
    phone.account.stop();
  });

  it('turns true when loaded, and tells nobody while no one is signed in: a page that offers the button is not drawn again under a finger', async () => {
    const phone = await device(world(), 'alice', { asks: true });
    const seen: boolean[] = [];
    const off = phone.account.subscribe(() => seen.push(phone.account.asksAgain()));
    expect(phone.account.asksAgain()).toBe(false);
    phone.account.prepare();
    expect(phone.account.asksAgain()).toBe(false);
    await until(() => phone.account.asksAgain());
    await rest();
    expect(seen).toEqual([]);
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    off();
    phone.account.stop();
  });

  it('tells a signed-in learner\'s page once it is known, even with no change of state', async () => {
    const w = world();
    const first = await device(w);
    await first.account.signIn();
    await rest();
    first.account.stop();
    // The next visit: signed in from the first moment, with the server's side still to load.
    const phone = await device(w, 'alice', { keys: first.keys, store: first.store, session: 'uid-alice', asks: true });
    const seen: boolean[] = [];
    // A listener that throws must not keep the page from hearing.
    phone.account.subscribe(() => {
      throw new Error('listener failed');
    });
    phone.account.subscribe(() => seen.push(phone.account.asksAgain()));
    expect(phone.account.state().status).toBe('signed-in');
    expect(phone.account.asksAgain()).toBe(false);
    await until(() => phone.account.asksAgain());
    await rest();
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((asks) => asks)).toBe(true);
    phone.account.stop();
  });
});

describe('signing in', () => {
  it('starts sync, which sends what was played before it', async () => {
    const w = world();
    const phone = await device(w);
    phone.store.record('theory', answer);
    phone.store.record('theory', { type: 'end', run, result: 'completed' });
    const seen = states(phone.account);
    const signing = phone.account.signIn();
    expect(phone.account.state()).toEqual({ status: 'signing-in' });
    expect(await signing).toEqual({ ok: true });
    await phone.synced();
    expect(phone.account.state()).toEqual({ status: 'signed-in', id: 'uid-alice', sync: 'ok' });
    expect(seen).toEqual(['signing-in', 'signed-in starting', 'signed-in ok']);
    expect(w.held('uid-alice')).toEqual(phone.ids());
    expect(phone.ids()).toHaveLength(2);
    expect(phone.keys.get(HINT)).toBe('uid-alice');
    expect(phone.keys.get(DEVICE)).toBe('uid-alice');
  });

  it('opens the way in inside the tap once the page has prepared', async () => {
    const w = world();
    const phone = await device(w);
    phone.account.prepare();
    await rest();
    void phone.account.signIn();
    // No await between the tap and the call: a browser opens a sign-in window from nowhere else.
    expect(phone.server.calls.signIn).toBe(1);
  });

  it('is left as it was when the learner closes the sheet, the network is down, or it fails', async () => {
    for (const why of ['cancelled', 'offline', 'failed'] as const) {
      const w = world();
      const phone = await device(w);
      phone.store.record('theory', answer);
      phone.server.fail.signIn = why;
      expect(await phone.account.signIn()).toEqual({ ok: false, why });
      expect(phone.account.state()).toEqual({ status: 'signed-out' });
      await rest();
      expect(phone.starts).toEqual([]);
      expect([...phone.keys.keys()]).toEqual([]);
      // And the next try works.
      phone.server.fail.signIn = null;
      expect(await phone.account.signIn()).toEqual({ ok: true });
      await phone.synced();
    }
  });

  it('says offline when the code to sign in with never arrives, and loads it on the next try', async () => {
    const w = world();
    const phone = await device(w);
    phone.loads.fail = true;
    expect(await phone.account.signIn()).toEqual({ ok: false, why: 'failed' });
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    phone.loads.fail = false;
    expect(await phone.account.signIn()).toEqual({ ok: true });
  });

  it("loads the server's side once, even when the sync loop arrives only on a second try", async () => {
    const w = world();
    const phone = await device(w);
    phone.loads.failSync = true;
    expect(await phone.account.signIn()).toEqual({ ok: false, why: 'failed' });
    phone.loads.failSync = false;
    expect(await phone.account.signIn()).toEqual({ ok: true });
    await phone.synced();
    // A second copy of the server's side would not hold the session the first one does.
    expect(phone.loads).toMatchObject({ server: 1, sync: 2 });
  });

  it('starts sync once, whoever else says the learner is in: a second tap, the server\'s own news, and the page coming back', async () => {
    const w = world();
    const phone = await device(w);
    const [first, second] = [phone.account.signIn(), phone.account.signIn()];
    phone.wake();
    await Promise.all([first, second]);
    phone.wake();
    phone.hinted();
    await phone.synced();
    phone.wake();
    await rest();
    expect(phone.starts).toEqual(['uid-alice']);
    expect(phone.server.calls.signIn).toBe(1);
  });
});

describe('a later visit', () => {
  it('is signed in from the first moment, and syncs only after the server says the account still stands', async () => {
    const w = world();
    const before = await device(w);
    await before.account.signIn();
    await before.synced();
    before.account.stop();

    const phone = await device(w, 'alice', { ...before, session: 'uid-alice' });
    phone.server.fail.confirm = 'offline';
    // Drawn at once from the hint, before any code has loaded.
    expect(phone.account.state()).toEqual({ status: 'signed-in', id: 'uid-alice', sync: 'starting' });
    phone.store.record('theory', answer);
    await until(() => phone.sync() === 'offline');
    await rest();
    expect(phone.starts).toEqual([]);
    expect(w.held('uid-alice')).toEqual([]);
    // The network is back.
    phone.server.fail.confirm = null;
    phone.wake();
    await phone.synced();
    expect(phone.starts).toEqual(['uid-alice']);
    expect(w.held('uid-alice')).toEqual(phone.ids());
  });

  it('is signed out when the server no longer has the session, with progress left on the device', async () => {
    const w = world();
    const before = await device(w);
    before.store.record('theory', answer);
    await before.account.signIn();
    await before.synced();
    before.account.stop();

    // The session ended somewhere else: this device's copy of it is gone.
    const phone = await device(w, 'alice', before);
    await until(() => phone.account.state().status === 'signed-out');
    expect(phone.starts).toEqual([]);
    expect(phone.ids()).toHaveLength(1);
    // The hint and what sync kept for the account are gone. Which account the device joined stays.
    expect([...phone.keys.keys()]).toEqual([DEVICE]);
  });

  it('is signed out, having sent nothing, when the account was deleted on another device', async () => {
    const w = world();
    const before = await device(w);
    before.store.record('theory', answer);
    await before.account.signIn();
    await before.synced();
    before.account.stop();
    w.deleteElsewhere('uid-alice');

    const phone = await device(w, 'alice', { ...before, session: 'uid-alice' });
    phone.store.record('theory', answer);
    await until(() => phone.account.state().status === 'signed-out');
    await rest();
    expect(phone.starts).toEqual([]);
    expect(w.held('uid-alice')).toEqual([]);
    expect(phone.ids()).toHaveLength(2);
  });

  it('waits when the server\'s code doesn\'t load, and tries again when the network is back', async () => {
    const w = world();
    const before = await device(w);
    await before.account.signIn();
    await before.synced();
    before.account.stop();

    const phone = await device(w, 'alice', { ...before, session: 'uid-alice', unloaded: true });
    await until(() => phone.sync() === 'offline');
    expect(phone.starts).toEqual([]);
    phone.loads.fail = false;
    phone.wake();
    await phone.synced();
  });

  it('ends both when the hint names one account and the session it finds is another', async () => {
    const w = world();
    const keys = new Map([[HINT, 'uid-alice']]);
    const phone = await device(w, 'alice', { keys, session: 'uid-bob' });
    await until(() => phone.account.state().status === 'signed-out' && phone.server.identity.current() === null);
    expect(phone.keys.has(HINT)).toBe(false);
    expect(phone.starts).toEqual([]);
  });

  it('ends a session the device has no hint of, which a sign-out left behind, instead of taking it up', async () => {
    const w = world();
    const phone = await device(w, 'alice', { session: 'uid-alice' });
    phone.store.record('theory', answer);
    phone.account.prepare();
    await until(() => phone.server.identity.current() === null);
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    expect(phone.starts).toEqual([]);
    expect(w.held('uid-alice')).toEqual([]);
  });
});

describe('while signed in', () => {
  it('says what sync says: offline, trouble for a refusal or a failure, and ok again', async () => {
    const w = world();
    const phone = await device(w);
    await phone.account.signIn();
    await phone.synced();
    const seen = states(phone.account);
    for (const [failure, said] of [['offline', 'offline'], ['refused', 'trouble'], ['failed', 'trouble']] as const) {
      w.events('uid-alice').fail(failure);
      phone.wake();
      await until(() => phone.sync() === said, said);
      w.events('uid-alice').fail(null);
      phone.wake();
      await phone.synced();
    }
    expect(seen).toEqual(['signed-in offline', 'signed-in ok', 'signed-in trouble', 'signed-in ok', 'signed-in trouble', 'signed-in ok']);
  });

  it('says a failure has lasted on the third day in a row it went wrong, counts no day offline, and forgets the days once something gets through', async () => {
    const w = world();
    const phone = await device(w);
    await phone.account.signIn();
    await phone.synced();
    const lasting = () => {
      const state = phone.account.state();
      return state.status === 'signed-in' ? (state.lasting ?? null) : null;
    };
    const told: (string | null)[] = [];
    phone.account.subscribe(() => told.push(lasting()?.kind ?? null));
    const opened = async (date: string, failure: 'offline' | 'refused' | 'failed' | null, said: string) => {
      phone.day.now = date;
      w.events('uid-alice').fail(failure);
      phone.wake();
      await until(() => phone.sync() === said, `${date} ${said}`);
      await rest();
    };
    await opened('2026-12-02', 'refused', 'trouble');
    expect(lasting()).toBeNull();
    // Opened twice that day: one day all the same.
    phone.wake();
    await rest();
    await opened('2026-12-03', 'failed', 'trouble');
    expect(lasting()).toBeNull();
    // A day offline is no day it went wrong, and a screen is shown nothing while offline.
    await opened('2026-12-04', 'offline', 'offline');
    expect(lasting()).toBeNull();
    await opened('2026-12-05', 'refused', 'trouble');
    expect(lasting()).toEqual({ kind: 'refused', days: 3 });
    expect(told.at(-1)).toBe('refused');
    // The next visit knows it from the first moment sync says so again.
    expect(JSON.parse(phone.keys.get('trouble') ?? 'null')).toEqual({ account: 'uid-alice', kind: 'refused', days: ['2026-12-02', '2026-12-03', '2026-12-05'] });
    // Offline again: nothing is shown, and nothing is forgotten.
    await opened('2026-12-06', 'offline', 'offline');
    expect(lasting()).toBeNull();
    expect(phone.keys.has('trouble')).toBe(true);
    // Something gets through. The count starts over.
    await opened('2026-12-07', null, 'ok');
    expect(lasting()).toBeNull();
    expect(phone.keys.has('trouble')).toBe(false);
    await opened('2026-12-08', 'refused', 'trouble');
    expect(lasting()).toBeNull();
  });

  it('forgets the days only once a whole sync went through: a pull that works before a push that is refused forgets nothing', async () => {
    const w = world();
    const phone = await device(w);
    phone.store.record('theory', answer);
    await phone.store.settled();
    const remote = w.events('uid-alice');
    remote.fail('failed');
    phone.day.now = '2026-12-02';
    await phone.account.signIn();
    await until(() => phone.sync() === 'trouble', 'the first day');
    phone.day.now = '2026-12-03';
    phone.wake();
    await rest();
    // The third day the server answers, and takes none of what the device sends.
    remote.fail(null);
    for (const { event } of phone.store.carried()) remote.refuses.add(event.id);
    phone.day.now = '2026-12-04';
    phone.wake();
    await rest();
    expect(phone.account.state()).toMatchObject({ sync: 'trouble', lasting: { kind: 'refused', days: 3 } });
  });

  it('reads the days as another tab left them: a save that went through there is not undone here', async () => {
    const w = world();
    const a = await device(w);
    await a.account.signIn();
    await a.synced();
    const failOn = async (tab: typeof a, date: string) => {
      tab.day.now = date;
      w.events('uid-alice').fail('refused');
      tab.wake();
      await until(() => tab.sync() === 'trouble', date);
      await rest();
    };
    await failOn(a, '2026-12-02');
    await failOn(a, '2026-12-03');
    // A second tab opens with two days kept.
    const b = await device(w, 'alice', { keys: a.keys, store: a.store, session: 'uid-alice' });
    b.day.now = '2026-12-03';
    await rest();
    // The first tab's save goes through, and the days are forgotten.
    w.events('uid-alice').fail(null);
    a.wake();
    await a.synced();
    await rest();
    expect(a.keys.has('trouble')).toBe(false);
    // The next day the second tab's fails. That is one day, not three.
    await failOn(b, '2026-12-04');
    expect(b.account.state()).toEqual({ status: 'signed-in', id: 'uid-alice', sync: 'trouble' });
    expect(JSON.parse(a.keys.get('trouble') ?? 'null')).toMatchObject({ days: ['2026-12-04'] });
  });

  it('asks the server whether the account stands, then for what is new, each time the page comes back', async () => {
    const w = world();
    const [phone, laptop] = [await device(w), await device(w)];
    await phone.account.signIn();
    await laptop.account.signIn();
    await phone.synced();
    await laptop.synced();
    laptop.store.record('theory', answer);
    await until(() => w.held('uid-alice').length === 1);
    const asked = phone.server.calls.confirm;
    phone.wake();
    await until(() => phone.ids().length === 1);
    expect(phone.server.calls.confirm).toBe(asked + 1);
  });

  it('is signed out the next time the page comes back after the account was deleted on another device, and sends nothing after', async () => {
    const w = world();
    const phone = await device(w);
    phone.store.record('theory', answer);
    await phone.account.signIn();
    await phone.synced();
    w.deleteElsewhere('uid-alice');
    phone.wake();
    await until(() => phone.account.state().status === 'signed-out');
    phone.store.record('theory', answer);
    await rest();
    expect(w.held('uid-alice')).toEqual([]);
    expect(phone.ids()).toHaveLength(2);
    expect(w.log.filter((line) => line.startsWith('stop') || line.startsWith('forget'))).toEqual(['stop uid-alice', 'forget uid-alice']);
    // The hint goes with the account, though the session's own news of its end came first.
    expect(phone.keys.has(HINT)).toBe(false);
  });

  it('starts sync once when another tab signs in to the same account while this one is signing in', async () => {
    const w = world();
    const phone = await device(w);
    phone.account.prepare();
    await rest();
    const signing = phone.account.signIn();
    // The other tab's sign-in lands first and writes the hint. The news reaches this tab while its own sign-in is still under way.
    phone.keys.set(HINT, 'uid-alice');
    phone.hinted();
    await signing;
    await phone.synced();
    await rest();
    expect(phone.starts).toEqual(['uid-alice']);
    expect(w.log.filter((line) => line.startsWith('forget'))).toEqual([]);
    expect(phone.keys.has(memoryKey('uid-alice'))).toBe(true);
  });

  it('sets aside an answer about a session that has ended since: a late "gone" does not sign out whoever signed in after', async () => {
    const w = world();
    const phone = await device(w);
    await phone.account.signIn();
    await phone.synced();
    let answer: (there: boolean) => void = () => {};
    phone.server.hold.confirm = new Promise<boolean>((resolve) => (answer = resolve));
    // The page comes back and asks. Before the answer, the learner signs out, and somebody else signs in.
    phone.wake();
    await rest();
    await phone.account.signOut();
    phone.learner.name = 'bob';
    await phone.account.signIn();
    await until(() => phone.sync() !== 'starting');
    answer(false);
    await rest();
    expect(phone.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-bob' });
    expect(phone.keys.get(HINT)).toBe('uid-bob');
  });

  it('starts over when another tab signs somebody in: it takes nobody up while it runs, and the page that loads then is signed in as them', async () => {
    const w = world();
    const phone = await device(w);
    phone.account.prepare();
    await rest();
    // The other tab is signing alice in, and its mark says so. Nobody is signed in here either way, so nothing changes for this page.
    phone.keys.set(HINT, '~');
    phone.hinted();
    expect(phone.loads.again).toBe(0);
    // It signed her in and wrote the hint. This tab's copy of the session has not heard yet.
    phone.keys.set(HINT, 'uid-alice');
    phone.hinted();
    expect(phone.loads.again).toBe(1);
    await rest();
    // The page that is on its way out took nobody up, wrote nothing, and ended no session.
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    expect(phone.keys.get(HINT)).toBe('uid-alice');
    expect(w.log).not.toContain('signOut');
    expect(phone.starts).toEqual([]);
    // The page that loads in its place is signed in from its first moment.
    const next = await device(w, 'alice', { keys: phone.keys, store: phone.store, session: 'uid-alice' });
    expect(next.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
    await next.synced();
    expect(next.starts).toEqual(['uid-alice']);
    expect(next.loads.again).toBe(0);
    next.account.stop();
  });

  it('stops for an account another tab signed out, starts over on whoever that tab signed in next, and leaves the hint to them', async () => {
    for (const order of ['hint first', 'session first'] as const) {
      const w = world();
      const phone = await device(w);
      phone.store.record('theory', answer);
      await phone.account.signIn();
      await phone.synced();
      // The other tab signed alice out and bob in. Its hint says bob.
      phone.keys.set(HINT, 'uid-bob');
      if (order === 'session first') {
        // This tab's session hears of alice's sign-out before the hint is heard. It stops for her, and takes nobody up.
        phone.server.set(null);
        await until(() => phone.account.state().status === 'signed-out', order);
        expect(phone.loads.again, order).toBe(0);
      }
      phone.hinted();
      expect(phone.loads.again, order).toBe(1);
      await rest();
      expect(phone.keys.get(HINT), order).toBe('uid-bob');
      expect(phone.starts, order).toEqual(['uid-alice']);
      expect(w.log.filter((line) => line === 'signOut'), order).toEqual([]);
      // The page that loads then. The device is alice's and has her progress on it, so bob is asked.
      const next = await device(w, 'bob', { keys: phone.keys, store: phone.store, session: 'uid-bob' });
      await until(() => next.sync() === 'asking', order);
      expect(next.account.state(), order).toMatchObject({ id: 'uid-bob' });
      expect(next.keys.get(HINT), order).toBe('uid-bob');
      expect(w.held('uid-bob'), order).toEqual([]);
      next.account.stop();
    }
  });

  it('sets aside a late "gone" about an earlier session of the same account, once the learner has signed in again', async () => {
    const w = world();
    const phone = await device(w);
    await phone.account.signIn();
    await phone.synced();
    let answer: (there: boolean) => void = () => {};
    phone.server.hold.confirm = new Promise<boolean>((resolve) => (answer = resolve));
    phone.wake();
    await rest();
    await phone.account.signOut();
    await phone.account.signIn();
    await phone.synced();
    answer(false);
    await rest();
    expect(phone.account.state()).toEqual({ status: 'signed-in', id: 'uid-alice', sync: 'ok' });
    expect(phone.keys.get(HINT)).toBe('uid-alice');
    expect(phone.starts).toEqual(['uid-alice', 'uid-alice']);
  });

  it('starts over when another tab signs out, and again when it signs in', async () => {
    const w = world();
    const phone = await device(w);
    await phone.account.signIn();
    await phone.synced();
    w.log.length = 0;
    // The other tab signed out and cleared the hint. This tab's copy of the session hears later.
    phone.keys.delete(HINT);
    phone.hinted();
    expect(phone.loads.again).toBe(1);
    // It stops sync and does nothing else: the sign-out was the other tab's to do.
    expect(w.log).toEqual(['stop uid-alice']);
    // The page that loads then has nobody signed in.
    const out = await device(w, 'alice', { keys: phone.keys, store: phone.store });
    expect(out.account.state()).toEqual({ status: 'signed-out' });
    // The other tab signed in again.
    out.server.set('uid-alice');
    out.keys.set(HINT, 'uid-alice');
    out.hinted();
    expect(out.loads.again).toBe(1);
    const back = await device(w, 'alice', { keys: phone.keys, store: phone.store, session: 'uid-alice' });
    await back.synced();
    expect(back.starts).toEqual(['uid-alice']);
    back.account.stop();
  });

  it('does not write its own learner over the hint when another tab signed somebody else in while its sign-in was under way: the sign-in fails, and the page starts over on theirs', async () => {
    const w = world();
    const phone = await device(w);
    phone.account.prepare();
    await rest();
    const real = phone.server.identity.signIn.bind(phone.server.identity);
    // Alice's sign-in comes back a moment after another tab signed bob in: the session and the hint are his by then.
    phone.server.identity.signIn = async () => {
      const account = await real();
      phone.server.set('uid-bob');
      phone.keys.set(HINT, 'uid-bob');
      return account;
    };
    expect(await phone.account.signIn()).toEqual({ ok: false, why: 'failed' });
    expect(phone.keys.get(HINT)).toBe('uid-bob');
    expect(phone.starts).toEqual([]);
    expect(phone.loads.again).toBe(1);
  });

  it("leaves another tab's sign-in its mark when this one's loses to it: a page that loads just then must not take that tab's session for one left behind", async () => {
    const w = world();
    const phone = await device(w);
    phone.account.prepare();
    await rest();
    const real = phone.server.identity.signIn.bind(phone.server.identity);
    // Alice's sign-in comes back after another tab's session for bob is in, and before that tab has written its hint.
    phone.server.identity.signIn = async () => {
      const account = await real();
      phone.server.set('uid-bob');
      return account;
    };
    expect(await phone.account.signIn()).toEqual({ ok: false, why: 'failed' });
    // The mark stands, for bob's tab to write over.
    expect(phone.keys.get(HINT)).toBe('~');
    // A third tab loads the server's side in that moment. It finds a session and a mark, and ends nothing.
    const third = await device(w, 'bob', { keys: phone.keys, store: phone.store, session: 'uid-bob' });
    third.account.prepare();
    await rest();
    expect(w.log).not.toContain('signOut');
    expect(third.server.identity.current()).toBe('uid-bob');
    third.account.stop();
  });

  it('starts over when another tab joins the device to an account, or takes it from one: a page asking whether to join goes by the old answer', async () => {
    const w = world();
    const phone = await device(w);
    phone.store.record('theory', answer);
    await phone.account.signIn();
    await phone.synced();
    await phone.account.signOut();
    phone.learner.name = 'bob';
    await phone.account.signIn();
    await until(() => phone.sync() === 'asking', 'bob to be asked');
    // The learner says yes in another tab, which joins the device to bob. Nothing else tells this page.
    phone.keys.set(DEVICE, 'uid-bob');
    phone.joinedElsewhere();
    expect(phone.loads.again).toBe(1);
    // The page that loads then asks nothing, and syncs.
    const next = await device(w, 'bob', { keys: phone.keys, store: phone.store, session: 'uid-bob' });
    await next.synced();
    expect(next.account.state()).toEqual({ status: 'signed-in', id: 'uid-bob', sync: 'ok' });
    // A page that is syncing reads the record before every step, and one with nobody signed in has nothing to start over for.
    next.joinedElsewhere();
    expect(next.loads.again).toBe(0);
    await next.account.signOut();
    next.joinedElsewhere();
    expect(next.loads.again).toBe(0);
    next.account.stop();
  });

  it('looks at the hint when the page comes back, since a page the browser kept aside hears nothing: it starts over then', async () => {
    const w = world();
    const phone = await device(w);
    await phone.account.signIn();
    await phone.synced();
    // Signed out in another tab while this page was kept aside. No news of it came.
    phone.keys.delete(HINT);
    phone.server.set(null);
    phone.wake();
    expect(phone.loads.again).toBe(1);
    // A page with nothing changed under it starts over for nothing.
    const still = await device(w, 'alice', { keys: phone.keys, store: phone.store });
    still.wake();
    still.hinted();
    expect(still.loads.again).toBe(0);
    still.account.stop();
  });
});

describe('signing out', () => {
  it('stops sync, then forgets what sync kept, then ends the session, and leaves progress on the device and in the account', async () => {
    const w = world();
    const phone = await device(w);
    phone.store.record('theory', answer);
    await phone.account.signIn();
    await phone.synced();
    expect(phone.keys.has(memoryKey('uid-alice'))).toBe(true);
    w.log.length = 0;
    await phone.account.signOut();
    expect(w.log).toEqual(['stop uid-alice', 'forget uid-alice', 'signOut']);
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    expect(phone.server.identity.current()).toBeNull();
    expect(phone.ids()).toHaveLength(1);
    expect(w.held('uid-alice')).toHaveLength(1);
    // Which account the device joined is kept: another account that signs in here is asked first.
    expect([...phone.keys.keys()]).toEqual([DEVICE]);
    phone.store.record('theory', answer);
    phone.wake();
    await rest();
    expect(w.held('uid-alice')).toHaveLength(1);
  });

  it("ends only their own session: a sign-in that starts the moment the state changes is not signed out by it", async () => {
    const w = world();
    const phone = await device(w);
    await phone.account.signIn();
    await phone.synced();
    phone.learner.name = 'bob';
    let signing: Promise<unknown> | null = null;
    const off = phone.account.subscribe(() => {
      if (signing || phone.account.state().status !== 'signed-out') return;
      off();
      signing = phone.account.signIn();
    });
    await phone.account.signOut();
    await signing;
    await phone.synced();
    expect(phone.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-bob' });
    expect(phone.server.identity.current()).toBe('uid-bob');
  });

  it('signs out on this device even when the session itself won\'t end', async () => {
    const w = world();
    const phone = await device(w);
    await phone.account.signIn();
    await phone.synced();
    phone.server.fail.signOut = true;
    await phone.account.signOut();
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    phone.store.record('theory', answer);
    await rest();
    expect(w.held('uid-alice')).toEqual([]);
    expect(phone.keys.has(HINT)).toBe(false);
  });
});

describe('a delete the app was closed in the middle of', () => {
  /** A delete that got as far as the erase when the page went: its mark is on the key, and nothing more of it ever runs. */
  const cutShort = async (erased: boolean, removed = false) => {
    const w = world();
    const phone = await device(w);
    phone.store.record('theory', answer);
    phone.store.record('theory', { type: 'end', run, result: 'completed' });
    await phone.account.signIn();
    await phone.synced();
    // The erase reaches the server and the page is gone before it hears back. With `removed`, it is the delete of the account itself that does.
    if (removed) phone.server.hold.remove = new Promise(() => {});
    else phone.server.hold.erase = new Promise(() => {});
    void phone.account.remove();
    await until(() => w.log.includes(removed ? 'remove' : 'erase uid-alice'), 'the delete to get that far');
    phone.account.stop();
    if (erased) w.events('uid-alice').held.length = 0;
    expect(w.uidOf('alice')).toBe(removed ? 'uid-alice-2' : 'uid-alice');
    w.log.length = 0;
    return { w, keys: phone.keys, store: phone.store };
  };

  it("opens signed in as the account, never signed out, and once it has looked, says the delete didn't finish: nothing syncs, nothing is put back, and finishing deletes the account", async () => {
    const { w, keys, store } = await cutShort(true);
    const phone = await device(w, 'alice', { keys, store, session: 'uid-alice' });
    // From the first moment. The account still exists, so the page never offers to sign in.
    expect(phone.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
    const seen = states(phone.account);
    // It says the delete didn't finish from the first: what the delete wrote down says the account is marked. Then it looks.
    expect(phone.sync()).toBe('leaving');
    await until(() => phone.keys.get(HINT) === 'uid-alice', 'the look to end');
    expect(phone.sync()).toBe('leaving');
    expect(seen.some((state) => state.startsWith('signed-out'))).toBe(false);
    // It looked alone on the device, as the delete ran, and asked the server whether the account stands.
    expect(w.log.slice(0, 2)).toEqual(['alone', 'together']);
    expect(phone.server.calls.confirm).toBeGreaterThan(0);
    // The account is marked, and there is no way back from that. What is played stays on the device, and what was erased stays erased.
    phone.store.record('theory', answer);
    phone.wake();
    await rest();
    expect(phone.starts).toEqual([]);
    expect(w.held('uid-alice')).toEqual([]);
    expect(phone.account.state()).toEqual({ status: 'signed-in', id: 'uid-alice', sync: 'leaving' });
    // Finishing shows the way in once more, then erases and removes. The mark is there already and is left as it is.
    w.log.length = 0;
    expect(await phone.account.remove()).toEqual({ ok: true });
    expect(w.log.filter((line) => ['again', 'revoke', 'mark uid-alice', 'erase uid-alice', 'remove', 'start uid-alice'].includes(line))).toEqual(['again', 'revoke', 'mark uid-alice', 'erase uid-alice', 'remove']);
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    expect(w.uidOf('alice')).toBe('uid-alice-2');
    // Progress stays on the device, and nothing of the account is left written down.
    expect(phone.ids()).toHaveLength(3);
    expect([...phone.keys.keys()]).toEqual([]);
    phone.account.stop();
  });

  it('goes back to as it was when the delete stopped before it marked the account: nothing of the account was touched', async () => {
    const w = world();
    const first = await device(w);
    first.store.record('theory', answer);
    await first.account.signIn();
    await first.synced();
    // The page went while Apple was being told. The key holds the delete's mark, and the server holds none.
    first.account.stop();
    first.keys.set(HINT, '~uid-alice');
    const phone = await device(w, 'alice', { keys: first.keys, store: first.store, session: 'uid-alice' });
    expect(phone.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
    await phone.synced();
    expect(phone.keys.get(HINT)).toBe('uid-alice');
    expect(phone.server.calls.marked).toBe(1);
    expect(w.held('uid-alice')).toHaveLength(1);
    expect(w.marked('uid-alice')).toBe(false);
    phone.account.stop();
  });

  it('with the account gone after all, ends signed out with the mark cleared, and progress still on the device', async () => {
    const { w, keys, store } = await cutShort(true);
    // The delete of the account itself had landed, though the page never heard.
    w.deleteElsewhere('uid-alice');
    const phone = await device(w, 'alice', { keys, store, session: 'uid-alice' });
    await until(() => phone.account.state().status === 'signed-out', 'signed out');
    expect(phone.keys.has(HINT)).toBe(false);
    expect(phone.ids()).toHaveLength(2);
    expect(phone.starts).toEqual([]);
    // That delete never asked for the account to be removed, so it is not what removed it, and the device stays theirs.
    expect(phone.keys.get(DEVICE)).toBe('uid-alice');
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    phone.account.stop();
  });

  it('counts the delete finished, and the device nobody\'s, only when it had asked for the account to be removed and the server says there is no such user', async () => {
    const { w, keys, store } = await cutShort(true, true);
    const phone = await device(w, 'alice', { keys, store, session: 'uid-alice' });
    await until(() => phone.account.state().status === 'signed-out', 'signed out');
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    expect([...phone.keys.keys()]).toEqual([]);
    expect(phone.ids()).toHaveLength(2);
    phone.account.stop();
  });

  it('takes a session that ended for a delete that did not finish, not for an account that is gone: the device stays theirs, and the page says so until a sign-in', async () => {
    for (const removed of [false, true]) {
      const { w, keys, store } = await cutShort(false);
      if (removed) keys.set(HALT, JSON.stringify({ account: 'uid-alice', marked: true, asked: true }));
      const phone = await device(w, 'alice', { keys, store, session: 'uid-alice', unloaded: true });
      await rest();
      // The token ran out, or the account was shut out. The account stands.
      phone.server.fail.ended = true;
      phone.loads.fail = false;
      phone.wake();
      await until(() => phone.account.state().status === 'signed-out', 'signed out');
      expect(phone.keys.get(DEVICE)).toBe('uid-alice');
      expect(phone.keys.has(HINT)).toBe(false);
      expect(phone.account.state()).toEqual({ status: 'signed-out', undeleted: true });
      // What the delete wrote down is kept: the account is marked, and whether this device asked for it to be removed.
      expect(JSON.parse(phone.keys.get(HALT) ?? 'null')).toEqual({ account: 'uid-alice', marked: true, ...(removed ? { asked: true } : {}), left: true });
      expect(w.held('uid-alice')).toHaveLength(2);
      // Signing in again is the same account, with no question. It is marked, so the page says the delete didn't finish, and nothing syncs.
      phone.server.fail.ended = false;
      expect(await phone.account.signIn()).toEqual({ ok: true });
      await until(() => phone.sync() === 'leaving', "the page to say the delete didn't finish");
      expect(phone.account.state()).toEqual({ status: 'signed-in', id: 'uid-alice', sync: 'leaving' });
      expect(phone.starts).toEqual([]);
      expect(w.held('uid-alice')).toHaveLength(2);
      phone.account.stop();
    }
  });

  it("is looked at first by a tap on Delete account, which shows no way in until it has: the tap says the delete didn't go through, and the next one finishes it", async () => {
    const { w, keys, store } = await cutShort(false);
    const phone = await device(w, 'alice', { keys, store, session: 'uid-alice', unloaded: true });
    await rest();
    expect(phone.keys.get(HINT)).toBe('~uid-alice');
    // Still out of reach: the tap says so, and nothing is deleted.
    expect(await phone.account.remove()).toEqual({ ok: false, why: 'offline' });
    expect(w.held('uid-alice')).toHaveLength(2);
    // In reach. The tap looks, and finds the account marked: the page says the delete didn't finish. No way in was shown for a look.
    phone.loads.fail = false;
    expect(await phone.account.remove()).toEqual({ ok: false, why: 'failed' });
    expect(phone.account.state()).toEqual({ status: 'signed-in', id: 'uid-alice', sync: 'leaving' });
    expect(w.log).not.toContain('again');
    // The next tap is a delete like any other, with the way in shown inside it.
    expect(await phone.account.remove()).toEqual({ ok: true });
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    expect(w.held('uid-alice')).toEqual([]);
    expect(w.uidOf('alice')).toBe('uid-alice-2');
    expect([...phone.keys.keys()]).toEqual([]);
    expect(w.log.filter((line) => line === 'again' || line === 'revoke' || line === 'remove')).toEqual(['again', 'revoke', 'remove']);
    phone.account.stop();
  });

  it('is found finished by a tap on Delete account when it had gone through: the tap says deleted, shows no way in, and deletes nobody else', async () => {
    const { w, keys, store } = await cutShort(true, true);
    const phone = await device(w, 'alice', { keys, store, session: 'uid-alice', unloaded: true });
    await rest();
    // The code is here by the time of the tap, as on a page that has been open a while.
    phone.loads.fail = false;
    phone.account.prepare();
    await until(() => phone.loads.server > 1, "the server's side to load");
    await rest();
    expect(await phone.account.remove()).toEqual({ ok: true });
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    expect(w.log).not.toContain('remove');
    // The account is gone already. A way in shown now would be for nothing.
    expect(w.log).not.toContain('again');
    expect(phone.server.calls.again).toBe(0);
    expect(w.uidOf('alice')).toBe('uid-alice-2');
    phone.account.stop();
  });

  it("with no session left for it, says the delete didn't finish when the account was marked and never asked to be removed: only the server's word says an account is gone", async () => {
    const { w, keys, store } = await cutShort(false);
    // The browser kept no session: nobody is signed in, and nothing can be asked of the server.
    const phone = await device(w, 'alice', { keys, store });
    await until(() => phone.account.state().status === 'signed-out', 'signed out');
    await rest();
    expect(phone.account.state()).toEqual({ status: 'signed-out', undeleted: true });
    expect(phone.keys.get(DEVICE)).toBe('uid-alice');
    expect(phone.keys.has(HINT)).toBe(false);
    expect(w.held('uid-alice')).toHaveLength(2);
    phone.account.stop();
  });

  it("opens saying the delete didn't finish when what was written down says the account is marked: from its first moment, while it can't look, and while the lock is another tab's", async () => {
    for (const held of ['the server out of reach', "the lock another tab's"] as const) {
      const { w, keys, store } = await cutShort(false);
      expect(JSON.parse(keys.get(HALT) ?? 'null')).toEqual({ account: 'uid-alice', marked: true });
      const phone = await device(w, 'alice', { keys, store, session: 'uid-alice', unloaded: held === 'the server out of reach' });
      if (held === "the lock another tab's") phone.lock.stuck = true;
      // You reads the state as it mounts. On a device that has played nothing, anything else sends the learner to the first visit.
      const leaving = { status: 'signed-in', id: 'uid-alice', sync: 'leaving' };
      expect(phone.account.state(), held).toEqual(leaving);
      const seen = states(phone.account);
      await rest();
      expect(phone.account.state(), held).toEqual(leaving);
      expect(phone.keys.get(HINT)).toBe('~uid-alice');
      // It can look: the account stands, marked, and nothing else was ever said.
      phone.loads.fail = false;
      phone.lock.stuck = false;
      phone.wake();
      await until(() => phone.keys.get(HINT) === 'uid-alice', 'the look to end');
      expect(phone.account.state()).toEqual(leaving);
      expect(seen.filter((said) => said !== 'signed-in leaving')).toEqual([]);
      expect(phone.starts).toEqual([]);
      phone.account.stop();
    }
  });

  it("with no session left for it after the account was asked to be removed, keeps what the delete wrote down and says it didn't finish: only the server's word says an account is gone", async () => {
    for (const went of [false, true]) {
      // The delete asked for the account to be removed. Whether it went, the page never heard.
      const { w, keys, store } = await cutShort(true, went);
      keys.set(HALT, JSON.stringify({ account: 'uid-alice', marked: true, asked: true }));
      // The browser kept no session, so nobody can ask the server anything.
      const phone = await device(w, 'alice', { keys, store });
      await until(() => phone.account.state().status === 'signed-out', 'signed out');
      await rest();
      expect(phone.account.state()).toEqual({ status: 'signed-out', undeleted: true });
      expect(JSON.parse(phone.keys.get(HALT) ?? 'null')).toEqual({ account: 'uid-alice', marked: true, asked: true, left: true });
      expect(phone.keys.get(DEVICE)).toBe('uid-alice');
      expect(phone.keys.has(HINT)).toBe(false);
      expect(w.log).not.toContain('clear device');
      phone.account.stop();
    }
  });

  it("takes the server's word that there is no such user when it came as the server's side loaded, with nobody left signed in to ask about: a later visit after a delete whose answer was lost", async () => {
    for (const opens of ['on the account', "on the delete's mark", 'never having asked', 'with another account gone'] as const) {
      // The delete asked for the account to be removed, and the page never heard that it went.
      const { w, keys, store } = await cutShort(true, true);
      keys.set(HALT, JSON.stringify({ account: 'uid-alice', marked: true, ...(opens === 'never having asked' ? {} : { asked: true }) }));
      if (opens !== "on the delete's mark") keys.set(HINT, 'uid-alice');
      // A later visit. The server's side drops the session it had saved as it loads, and says why.
      const phone = await device(w, 'alice', { keys, store, unloaded: true });
      phone.server.start.gone = opens === 'with another account gone' ? 'uid-somebody' : 'uid-alice';
      await rest();
      phone.loads.fail = false;
      w.log.length = 0;
      phone.wake();
      await until(() => phone.account.state().status === 'signed-out', `signed out, opening ${opens}`);
      await rest();
      expect(phone.keys.has(HINT), opens).toBe(false);
      if (opens === 'with another account gone') {
        // Nothing was said of this account. Its delete didn't finish, as far as anybody knows.
        expect(phone.account.state(), opens).toEqual({ status: 'signed-out', undeleted: true });
        expect(phone.keys.get(DEVICE), opens).toBe('uid-alice');
      } else {
        // Gone, so nothing of it stays written down. The device is nobody's only when this device had asked for the removal.
        expect(phone.account.state(), opens).toEqual({ status: 'signed-out' });
        expect(phone.keys.has(HALT), opens).toBe(false);
        expect(phone.keys.has(DEVICE), opens).toBe(opens === 'never having asked');
      }
      expect(phone.starts).toEqual([]);
      phone.account.stop();
    }
  });

  it('waits while it can not look: offline, it stays signed in as the account and looks again when the page comes back', async () => {
    const { w, keys, store } = await cutShort(false);
    const phone = await device(w, 'alice', { keys, store, session: 'uid-alice', unloaded: true });
    await rest();
    expect(phone.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
    expect(phone.keys.get(HINT)).toBe('~uid-alice');
    expect(phone.starts).toEqual([]);
    phone.loads.fail = false;
    phone.wake();
    await until(() => phone.keys.get(HINT) === 'uid-alice', 'the look to end');
    expect(phone.sync()).toBe('leaving');
    expect(phone.starts).toEqual([]);
    expect(w.held('uid-alice')).toHaveLength(2);
    phone.account.stop();
  });

  it('starts no sync and no second delete until it has looked, and a sign-in there signs nobody else in', async () => {
    const { w, keys, store } = await cutShort(false);
    const phone = await device(w, 'bob', { keys, store, session: 'uid-alice', unloaded: true });
    await rest();
    // Continue with Apple can't be reached from a signed-in page, and does nothing if it is.
    expect(await phone.account.signIn()).toEqual({ ok: true });
    expect(phone.server.calls.signIn).toBe(0);
    // A tap on Delete account looks first, and while it can't, deletes nothing and says why.
    expect(await phone.account.remove()).toEqual({ ok: false, why: 'offline' });
    expect(phone.server.calls.again).toBe(0);
    expect(phone.starts).toEqual([]);
    expect(phone.keys.get(HINT)).toBe('~uid-alice');
    phone.account.stop();
  });

  it('heard of by a second tab that was open: that tab starts over, and the page that loads comes back as the account, signs nobody else in, and looks once the first tab is gone', async () => {
    const w = world();
    const one = await device(w);
    one.store.record('theory', answer);
    await one.account.signIn();
    await one.synced();
    const two = await device(w, 'alice', { keys: one.keys, store: one.store, session: 'uid-alice' });
    await two.synced();
    one.server.hold.erase = new Promise(() => {});
    void one.account.remove();
    await until(() => w.log.includes('erase uid-alice'), 'the erase to start');
    // The second tab hears the mark and starts over, as it does for any change another tab makes.
    two.hinted();
    expect(two.loads.again).toBe(1);
    const starts = two.starts.length;
    // The page that loads in its place finds the mark, with the first tab still at its delete and holding the lock.
    const again = await device(w, 'alice', { keys: one.keys, store: one.store, session: 'uid-alice', unloaded: true });
    again.lock.stuck = true;
    again.loads.fail = false;
    again.wake();
    await rest();
    expect(again.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
    // Somebody is signed in there, so Continue with Apple does nothing, and the mark is never written over.
    expect(await again.account.signIn()).toEqual({ ok: true });
    expect(again.server.calls.signIn).toBe(0);
    expect(again.keys.get(HINT)).toBe('~uid-alice');
    expect(again.starts).toEqual([]);
    // The first tab is closed with its delete cut short, and the lock is free. The page looks when it next comes back.
    one.account.stop();
    again.lock.stuck = false;
    again.wake();
    await until(() => again.keys.get(HINT) === 'uid-alice', 'the look to end');
    expect(again.sync()).toBe('leaving');
    expect(again.starts).toEqual([]);
    expect(two.starts).toHaveLength(starts);
    again.account.stop();
  });

  it('signed out of while another tab may still be at it: nobody is signed in here from then on, and the session is ended only once the lock is free, so that delete is never cut off', async () => {
    const { w, keys, store } = await cutShort(false);
    const phone = await device(w, 'alice', { keys, store, session: 'uid-alice', unloaded: true });
    phone.lock.stuck = true;
    phone.loads.fail = false;
    phone.wake();
    await rest();
    expect(phone.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
    await phone.account.signOut();
    // The delete that was cut short had marked the account, and wrote that down. Signed out of it, the page says the account wasn't deleted.
    expect(phone.account.state()).toEqual({ status: 'signed-out', undeleted: true });
    // The session is whoever holds the lock's until that is over. The sign-out is written down, and the mark stays.
    expect(phone.server.identity.current()).toBe('uid-alice');
    expect(phone.keys.get(OWED)).toBe('uid-alice');
    expect(phone.keys.get(HINT)).toBe('~uid-alice');
    expect(w.log).not.toContain('signOut');
    // The lock is free. The next time the page comes back, the sign-out is finished and takes the mark with it.
    phone.lock.stuck = false;
    phone.wake();
    await until(() => phone.server.identity.current() === null, 'the session to end');
    await until(() => !phone.keys.has(OWED), 'nothing to be owed');
    expect(phone.keys.has(HINT)).toBe(false);
    expect(phone.account.state()).toEqual({ status: 'signed-out', undeleted: true });
    phone.account.stop();
    const later = await device(w, 'alice', { keys, store });
    await rest();
    expect(later.account.state()).toEqual({ status: 'signed-out', undeleted: true });
    expect(later.starts).toEqual([]);
    expect(w.uidOf('alice')).toBe('uid-alice');
    later.account.stop();
  });
});

describe('a sign-out written down as owed, and then overtaken', () => {
  it('is forgotten once the hint names somebody again, so it is never taken for a sign-out under a later delete that was cut short', async () => {
    const w = world();
    const first = await device(w);
    first.store.record('theory', answer);
    await first.account.signIn();
    await first.synced();
    first.account.stop();
    // A sign-out in another tab was owed while a delete held the session. The delete failed, and the hint names the account again.
    first.keys.set(OWED, 'uid-alice');
    const second = await device(w, 'alice', { keys: first.keys, store: first.store, session: 'uid-alice' });
    expect(second.keys.has(OWED)).toBe(false);
    await second.synced();
    second.account.stop();
    // Later a delete is cut short, with its mark on the key. The page that opens comes back as the account, and ends no session.
    first.keys.set(HINT, '~uid-alice');
    const third = await device(w, 'alice', { keys: first.keys, store: first.store, session: 'uid-alice' });
    expect(third.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
    await third.synced();
    expect(w.log).not.toContain('signOut');
    third.account.stop();
  });
});

describe('a sign-out the device could not finish', () => {
  /** A learner signed in on an earlier visit, on a page that is offline: the server's side won't load. */
  const offline = async () => {
    const w = world();
    const before = await device(w);
    before.store.record('theory', answer);
    await before.account.signIn();
    await before.synced();
    before.account.stop();
    const phone = await device(w, 'alice', { keys: before.keys, store: before.store, session: 'uid-alice', unloaded: true });
    expect(phone.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
    return { w, phone };
  };

  it('is written down, and finished when the network is back, before anything else: the session is gone and nothing ran as the account', async () => {
    const { w, phone } = await offline();
    await phone.account.signOut();
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    expect(phone.keys.has(HINT)).toBe(false);
    // The session's own record is still in the browser's storage, since the code that ends it never loaded. That is owed.
    expect(phone.server.identity.current()).toBe('uid-alice');
    expect(phone.keys.get(OWED)).toBe('uid-alice');
    // The network returns.
    phone.loads.fail = false;
    phone.wake();
    await until(() => phone.server.identity.current() === null, 'the session to be ended');
    await rest();
    expect(phone.keys.has(OWED)).toBe(false);
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    expect(phone.starts).toEqual([]);
    expect(w.held('uid-alice')).toHaveLength(1);
    phone.account.stop();
  });

  it('is finished by the next visit as it opens, with no page asking for the server\'s side', async () => {
    const { phone } = await offline();
    await phone.account.signOut();
    phone.account.stop();
    const later = await device(world(), 'alice', { keys: phone.keys, store: phone.store });
    // The same browser storage: the session is still there as the page opens.
    later.server.set('uid-alice');
    expect(later.account.state()).toEqual({ status: 'signed-out' });
    await until(() => later.server.identity.current() === null, 'the session to be ended');
    await rest();
    expect(later.loads.server).toBe(1);
    expect(later.keys.has(OWED)).toBe(false);
    expect(later.starts).toEqual([]);
    later.account.stop();
  });

  it('stays owed while the code still will not load, and is tried again each time the page comes back', async () => {
    const { phone } = await offline();
    await phone.account.signOut();
    phone.wake();
    await rest();
    expect(phone.keys.get(OWED)).toBe('uid-alice');
    expect(phone.server.identity.current()).toBe('uid-alice');
    phone.loads.fail = false;
    phone.wake();
    await until(() => phone.server.identity.current() === null, 'the session to be ended');
    phone.account.stop();
  });

  it('is settled by a real sign-in, which makes a session of its own', async () => {
    const { phone } = await offline();
    await phone.account.signOut();
    phone.loads.fail = false;
    expect(await phone.account.signIn()).toEqual({ ok: true });
    await phone.synced();
    expect(phone.keys.has(OWED)).toBe(false);
    expect(phone.server.identity.current()).toBe('uid-alice');
    // And a sign-out that works leaves nothing owed.
    await phone.account.signOut();
    expect(phone.keys.has(OWED)).toBe(false);
    expect(phone.server.identity.current()).toBeNull();
    phone.account.stop();
  });

  it('is owed too when the session itself would not end', async () => {
    const w = world();
    const phone = await device(w);
    await phone.account.signIn();
    await phone.synced();
    phone.server.fail.signOut = true;
    await phone.account.signOut();
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    expect(phone.keys.get(OWED)).toBe('uid-alice');
    phone.server.fail.signOut = false;
    phone.wake();
    await until(() => phone.server.identity.current() === null, 'the session to be ended');
    await rest();
    expect(phone.keys.has(OWED)).toBe(false);
    phone.account.stop();
  });
});

describe("the learner's name, with an account", () => {
  it('stays on the device, sent nowhere, for a learner who never signs in', async () => {
    const w = world();
    const phone = await device(w);
    phone.store.rename('Sam');
    await phone.store.settled();
    phone.wake();
    await rest();
    expect(phone.loads).toMatchObject({ server: 0, sync: 0 });
    expect(w.held('uid-alice')).toEqual([]);
    expect(phone.store.name()).toBe('Sam');
  });

  it('goes up on signing in, comes down on a second device, and a change made there comes back', async () => {
    const w = world();
    const [phone, laptop] = [await device(w), await device(w)];
    phone.store.rename('Sam');
    await phone.account.signIn();
    await phone.synced();
    expect(w.held('uid-alice')).toHaveLength(1);
    await laptop.account.signIn();
    await until(() => laptop.store.name() === 'Sam', 'the name to reach the second device');
    await laptop.synced();
    // Changed there, and the first device has it the next time it comes to the front.
    laptop.store.rename('Samantha');
    await until(() => w.held('uid-alice').length === 2, 'the new name to go up');
    phone.wake();
    await until(() => phone.store.name() === 'Samantha', 'the new name to come back');
    // Taken away on one is taken away on the other.
    phone.store.rename('');
    await until(() => w.held('uid-alice').length === 3, 'the empty name to go up');
    laptop.wake();
    await until(() => laptop.store.name() === '', 'the name to be gone from the second device');
  });

  it('stays on the device and in the account after signing out, and a change made signed out is not sent', async () => {
    const w = world();
    const phone = await device(w);
    phone.store.rename('Sam');
    await phone.account.signIn();
    await phone.synced();
    await phone.account.signOut();
    expect(phone.store.name()).toBe('Sam');
    expect(w.held('uid-alice')).toHaveLength(1);
    phone.store.rename('Samantha');
    phone.wake();
    await rest();
    expect(w.held('uid-alice')).toHaveLength(1);
    expect(phone.store.name()).toBe('Samantha');
  });

  it('is taken off the server with the account when the account is deleted, and stays on the device', async () => {
    const w = world();
    const phone = await device(w);
    phone.store.record('theory', answer);
    phone.store.rename('Sam');
    await phone.account.signIn();
    await phone.synced();
    expect(w.held('uid-alice')).toHaveLength(2);
    expect(await phone.account.remove()).toEqual({ ok: true });
    expect(w.held('uid-alice')).toEqual([]);
    expect(phone.store.name()).toBe('Sam');
    // The answer and the name, both still here.
    expect(phone.ids()).toHaveLength(2);
    expect(phone.store.events('theory')).toHaveLength(1);
  });
});

describe('a second account on one device', () => {
  const second = async () => {
    const w = world();
    const phone = await device(w);
    phone.store.record('theory', answer);
    await phone.account.signIn();
    await phone.synced();
    await phone.account.signOut();
    phone.learner.name = 'bob';
    await phone.account.signIn();
    await until(() => phone.sync() === 'asking');
    return { w, phone };
  };

  it('is asked first: nothing of the device goes to it, and nothing of it comes down', async () => {
    const { w, phone } = await second();
    w.events('uid-bob').held.push({ id: 'bobs', course: 'theory', text: JSON.stringify({ id: 'bobs', type: 'hint', day: '2026-12-23', at: 1 }), at: NOW, order: 0, shown: 0 });
    phone.wake();
    await rest();
    expect(phone.sync()).toBe('asking');
    expect(w.held('uid-bob')).toEqual(['bobs']);
    expect(phone.ids()).toHaveLength(1);
    expect(phone.keys.get(DEVICE)).toBe('uid-alice');
  });

  it('on yes, joins the device to it and syncs', async () => {
    const { w, phone } = await second();
    await phone.account.join();
    await phone.synced();
    expect(phone.keys.get(DEVICE)).toBe('uid-bob');
    expect(w.held('uid-bob')).toEqual(phone.ids());
    expect(w.held('uid-alice')).toEqual(phone.ids());
  });

  it('on no, signs out, and the device is still the first account\'s', async () => {
    const { w, phone } = await second();
    await phone.account.signOut();
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    expect(w.held('uid-bob')).toEqual([]);
    expect(phone.keys.get(DEVICE)).toBe('uid-alice');
    expect(phone.ids()).toHaveLength(1);
  });

  it('takes a yes for the account that asked, and for nobody who signed in after', async () => {
    const { w, phone } = await second();
    // Another tab signs carol in. The news is in the queue when the learner's yes to bob arrives behind it.
    phone.server.set('uid-carol');
    phone.keys.set(HINT, 'uid-carol');
    phone.hinted();
    // The page starts over, and the yes that was meant for bob joins the device to nobody.
    expect(phone.loads.again).toBe(1);
    await phone.account.join();
    await rest();
    expect(phone.keys.get(DEVICE)).toBe('uid-alice');
    expect(w.held('uid-carol')).toEqual([]);
    expect(w.held('uid-bob')).toEqual([]);
    // The page that loads then asks carol, as it asked bob.
    const next = await device(w, 'carol', { keys: phone.keys, store: phone.store, session: 'uid-carol' });
    await until(() => next.sync() === 'asking');
    expect(next.account.state()).toMatchObject({ id: 'uid-carol' });
    expect(w.held('uid-carol')).toEqual([]);
    next.account.stop();
  });

  it('is not asked on a bare device however often the same account comes back to it', async () => {
    const w = world();
    const phone = await device(w);
    phone.keys.set(DEVICE, 'uid-alice');
    const seen = states(phone.account);
    phone.learner.name = 'bob';
    await phone.account.signIn();
    await phone.synced();
    await phone.account.signOut();
    // Another account's claim is on the device again, as another tab would leave it, and still nothing is saved.
    phone.keys.set(DEVICE, 'uid-carol');
    await phone.account.signIn();
    await phone.synced();
    expect(seen).not.toContain('signed-in asking');
    expect(phone.keys.get(DEVICE)).toBe('uid-bob');
  });

  it('is not asked when the device has nothing saved: there is nothing to add to the wrong account', async () => {
    const w = world();
    const phone = await device(w);
    await phone.account.signIn();
    await phone.synced();
    await phone.account.signOut();
    phone.learner.name = 'bob';
    const seen = states(phone.account);
    await phone.account.signIn();
    await phone.synced();
    expect(seen).not.toContain('signed-in asking');
    expect(phone.keys.get(DEVICE)).toBe('uid-bob');
  });
});

describe('deleting an account', () => {
  const signedIn = async () => {
    const w = world();
    const phone = await device(w);
    phone.store.record('theory', answer);
    phone.store.record('theory', { type: 'end', run, result: 'completed' });
    await phone.account.signIn();
    await phone.synced();
    w.log.length = 0;
    return { w, phone };
  };

  it('has the learner sign in again, stops sync, erases the events, deletes the account, and clears both keys, in that order', async () => {
    const { w, phone } = await signedIn();
    const removing = phone.account.remove();
    // Inside the tap, as signing in is.
    expect(phone.server.calls.again).toBe(1);
    expect(await removing).toEqual({ ok: true });
    // The erase and the delete run with every step of sync on the device held off.
    // What sync kept is forgotten inside the hold, after any step another tab had on its way has written its own down.
    // The account is marked as being deleted after Apple is told and before anything is erased, and the mark is left on the server.
    expect(w.log).toEqual(['again', 'stop uid-alice', 'alone', 'revoke', 'mark uid-alice', 'forget uid-alice', 'erase uid-alice', 'remove', 'together', 'clear device', 'forget uid-alice']);
    expect(w.marked('uid-alice')).toBe(true);
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    expect(w.held('uid-alice')).toEqual([]);
    // Progress stays on the device.
    expect(phone.ids()).toHaveLength(2);
    expect([...phone.keys.keys()]).toEqual([]);
  });

  it("erases nothing when whoever signed the learner in can't be told the app's access is over: the account stands with all it holds, and the next try asks them to sign in again", async () => {
    for (const why of ['failed', 'offline'] as const) {
      const { w, phone } = await signedIn();
      phone.server.fail.revoke = why;
      expect(await phone.account.remove()).toEqual({ ok: false, why });
      // Told first, and nothing after it: nothing forgotten, nothing erased, nobody deleted.
      expect(w.log.slice(0, 4)).toEqual(['again', 'stop uid-alice', 'alone', 'revoke']);
      expect(w.log).not.toContain('erase uid-alice');
      expect(w.log).not.toContain('remove');
      expect(w.held('uid-alice')).toHaveLength(2);
      expect(phone.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
      expect(phone.keys.get(HINT)).toBe('uid-alice');
      // The next try starts from the sign-in again, and goes through.
      phone.server.fail.revoke = null;
      await phone.synced();
      expect(await phone.account.remove()).toEqual({ ok: true });
      expect(phone.server.calls.again).toBe(2);
      expect(phone.server.calls.revoke).toBe(2);
      expect(w.held('uid-alice')).toEqual([]);
      phone.account.stop();
    }
  });

  it("tells them even on a device whose progress belongs to another account, where no last sync could put anything back", async () => {
    const w = world();
    const other = await device(w, 'bob');
    other.store.record('theory', answer);
    await other.account.signIn();
    await other.synced();
    await other.account.signOut();
    other.account.stop();
    // Alice signs in on Bob's device and is asked. She has events on the server from her own.
    const hers = await device(w);
    hers.store.record('theory', answer);
    await hers.account.signIn();
    await hers.synced();
    hers.account.stop();
    const phone = await device(w, 'alice', { keys: other.keys, store: other.store });
    await phone.account.signIn();
    await until(() => phone.sync() === 'asking', 'the question');
    phone.server.fail.revoke = 'failed';
    expect(await phone.account.remove()).toEqual({ ok: false, why: 'failed' });
    // This device never took her progress, so only the server holds it, and it is all still there.
    expect(w.held('uid-alice')).toHaveLength(1);
    expect(w.log).not.toContain('erase uid-alice');
    phone.account.stop();
  });

  it('lets the next account that signs in on the device join without a question', async () => {
    const { w, phone } = await signedIn();
    await phone.account.remove();
    const seen = states(phone.account);
    await phone.account.signIn();
    await phone.synced();
    expect(seen).not.toContain('signed-in asking');
    // The same learner is a new account now, and the device's progress went up to it.
    expect(phone.account.state()).toMatchObject({ id: 'uid-alice-2' });
    expect(w.held('uid-alice-2')).toEqual(phone.ids());
  });

  it('changes nothing when the learner backs out of signing in again', async () => {
    const { w, phone } = await signedIn();
    phone.server.fail.again = 'cancelled';
    expect(await phone.account.remove()).toEqual({ ok: false, why: 'cancelled' });
    expect(w.log).toEqual(['again']);
    expect(phone.account.state()).toEqual({ status: 'signed-in', id: 'uid-alice', sync: 'ok' });
    // Sync never stopped.
    phone.store.record('theory', answer);
    await until(() => w.held('uid-alice').length === 3);
  });

  it("has no way back once the account is marked: a delete that fails after that leaves it marked, the page says it didn't finish, nothing syncs or is put back, and finishing ends it", async () => {
    for (const step of ['erase', 'remove'] as const) {
      const { w, phone } = await signedIn();
      if (step === 'erase') phone.server.fail.erase = 'offline';
      else phone.server.fail.remove = 'failed';
      expect(await phone.account.remove()).toEqual({ ok: false, why: step === 'erase' ? 'offline' : 'failed' });
      // No sync starts again, and no mark is taken away: there is nothing to do either with.
      expect(w.log).toEqual(['again', 'stop uid-alice', 'alone', 'revoke', 'mark uid-alice', 'forget uid-alice', 'erase uid-alice', ...(step === 'remove' ? ['remove'] : []), 'together']);
      expect(w.marked('uid-alice')).toBe(true);
      expect(phone.account.state()).toEqual({ status: 'signed-in', id: 'uid-alice', sync: 'leaving' });
      expect(phone.keys.get(HINT)).toBe('uid-alice');
      expect(phone.keys.get(DEVICE)).toBe('uid-alice');
      // What the erase took stays gone, and what is played stays on the device.
      const left = step === 'erase' ? 1 : 0;
      phone.store.record('theory', answer);
      phone.wake();
      await rest();
      expect(w.held('uid-alice')).toHaveLength(left);
      expect(phone.starts).toEqual(['uid-alice']);
      // A later visit is in the same place, and knows it without asking the server.
      phone.account.stop();
      const later = await device(w, 'alice', { keys: phone.keys, store: phone.store, session: 'uid-alice' });
      await until(() => later.sync() === 'leaving', "the page to say the delete didn't finish");
      expect(later.server.calls.marked).toBe(0);
      expect(later.starts).toEqual([]);
      // Finishing has the learner sign in again, then erases what is left and removes the account. Progress stays on the device.
      w.log.length = 0;
      expect(await later.account.remove()).toEqual({ ok: true });
      expect(w.log).toEqual(['again', 'alone', 'revoke', 'mark uid-alice', 'forget uid-alice', 'erase uid-alice', 'remove', 'together', 'clear device', 'forget uid-alice']);
      expect(later.account.state()).toEqual({ status: 'signed-out' });
      expect(w.held('uid-alice')).toEqual([]);
      expect(w.uidOf('alice')).toBe('uid-alice-2');
      expect(later.ids()).toHaveLength(3);
      expect([...later.keys.keys()]).toEqual([]);
      later.account.stop();
    }
  });

  it('leaves the account untouched when the delete stops before the mark: Apple could not be told, the mark could not be written, or the last sync did not go through', async () => {
    for (const stop of ['revoke', 'mark', 'refused'] as const) {
      const { w, phone } = await signedIn();
      if (stop === 'revoke') phone.server.fail.revoke = 'offline';
      if (stop === 'mark') phone.server.fail.mark = 'offline';
      // The server refuses the last sync, so the device may not hold everything the account does.
      if (stop === 'refused') w.events('uid-alice').fail('refused');
      expect(await phone.account.remove(), stop).toEqual({ ok: false, why: stop === 'refused' ? 'failed' : 'offline' });
      expect(w.log, stop).not.toContain('erase uid-alice');
      expect(w.marked('uid-alice'), stop).toBe(false);
      w.events('uid-alice').fail(null);
      phone.wake();
      await phone.synced();
      // As it was: signed in, saving, with everything on the server, and nothing written down about a delete.
      expect(phone.account.state(), stop).toEqual({ status: 'signed-in', id: 'uid-alice', sync: 'ok' });
      expect(w.held('uid-alice'), stop).toEqual(phone.ids());
      expect(phone.keys.has(HALT), stop).toBe(false);
      phone.account.stop();
    }
  });

  it('asks the server for the mark when its answer was lost, and starts nothing until it knows', async () => {
    const { w, phone } = await signedIn();
    // The mark landed, and the page never heard.
    phone.server.fail.markLate = true;
    const looks = phone.server.calls.marked;
    expect(await phone.account.remove()).toEqual({ ok: false, why: 'offline' });
    expect(phone.server.calls.marked).toBe(looks + 1);
    expect(phone.account.state()).toEqual({ status: 'signed-in', id: 'uid-alice', sync: 'leaving' });
    expect(w.held('uid-alice')).toHaveLength(2);
    phone.account.stop();
    // And when the server can't be asked that either, no sync starts until it can.
    const again = await signedIn();
    again.phone.server.fail.markLate = true;
    again.phone.server.fail.marked = 'offline';
    expect(await again.phone.account.remove()).toEqual({ ok: false, why: 'offline' });
    expect(again.phone.account.state()).toEqual({ status: 'signed-in', id: 'uid-alice', sync: 'offline' });
    again.phone.store.record('theory', answer);
    await rest();
    expect(again.phone.starts).toEqual(['uid-alice']);
    again.phone.server.fail.marked = null;
    again.phone.wake();
    await until(() => again.phone.sync() === 'leaving', "the page to say the delete didn't finish");
    expect(again.phone.starts).toEqual(['uid-alice']);
    again.phone.account.stop();
  });

  it('takes a session that ended partway for a failed delete, said as one: the account stands, the device stays theirs, and nobody is told it was deleted', async () => {
    for (const step of ['erase', 'remove'] as const) {
      const { w, phone } = await signedIn();
      if (step === 'erase') phone.server.fail.erase = 'failed';
      else phone.server.fail.remove = 'failed';
      // The token ran out, or the account was shut out: the server says the session is over, and not that there is no such user.
      phone.server.fail.ended = true;
      expect(await phone.account.remove()).toEqual({ ok: false, why: 'failed' });
      expect(w.uidOf('alice')).toBe('uid-alice');
      expect(phone.keys.get(DEVICE)).toBe('uid-alice');
      expect(phone.keys.has(HINT)).toBe(false);
      expect(w.log).not.toContain('clear device');
      expect(phone.account.state()).toEqual({ status: 'signed-out', undeleted: true });
      // Bob, signing in here next, is asked before he takes this progress.
      phone.server.fail.ended = false;
      phone.learner.name = 'bob';
      expect(await phone.account.signIn()).toEqual({ ok: true });
      await until(() => phone.sync() === 'asking', 'the question');
      expect(w.held('uid-bob')).toEqual([]);
      phone.account.stop();
    }
  });

  it('takes a session that ended after a delete stopped for a delete that did not finish, never for an account that is gone: when the page comes back, and on a later visit', async () => {
    for (const when of ['comes back', 'later visit'] as const) {
      const { w, phone: first } = await signedIn();
      // The events are erased and the account itself would not go. It stands, marked, and this device asked for it to be removed.
      first.server.fail.remove = 'failed';
      expect(await first.account.remove()).toEqual({ ok: false, why: 'failed' });
      expect(JSON.parse(first.keys.get(HALT) ?? 'null')).toEqual({ account: 'uid-alice', marked: true, asked: true });
      let phone = first;
      if (when === 'later visit') {
        first.account.stop();
        phone = await device(w, 'alice', { keys: first.keys, store: first.store, session: 'uid-alice', unloaded: true });
        await rest();
        phone.loads.fail = false;
      }
      // The token ran out, or the account was shut out. The server says the session is over, and not that there is no such user.
      phone.server.fail.remove = null;
      phone.server.fail.ended = true;
      w.log.length = 0;
      phone.wake();
      await until(() => phone.account.state().status === 'signed-out', `signed out when the page ${when}`);
      await rest();
      expect(phone.account.state()).toEqual({ status: 'signed-out', undeleted: true });
      expect(phone.keys.get(DEVICE)).toBe('uid-alice');
      expect(phone.keys.has(HINT)).toBe(false);
      expect(w.log).not.toContain('clear device');
      expect(JSON.parse(phone.keys.get(HALT) ?? 'null')).toEqual({ account: 'uid-alice', marked: true, asked: true, left: true });
      expect(w.uidOf('alice')).toBe('uid-alice');
      // Bob, signing in here next, is asked before he takes this progress.
      phone.server.fail.ended = false;
      phone.learner.name = 'bob';
      expect(await phone.account.signIn()).toEqual({ ok: true });
      await until(() => phone.sync() === 'asking', 'the question');
      expect(w.held('uid-bob')).toEqual([]);
      phone.account.stop();
    }
  });

  it("says the delete didn't finish from the first moment of a later visit, when what was written down says the account is marked: before the server answers, and while it can't be reached", async () => {
    const { w, phone: first } = await signedIn();
    first.server.fail.erase = 'offline';
    expect(await first.account.remove()).toEqual({ ok: false, why: 'offline' });
    first.account.stop();
    // The next visit, with the server's side not loaded yet. A page that opens on You must not be drawn as any other signed-in page first.
    const phone = await device(w, 'alice', { keys: first.keys, store: first.store, session: 'uid-alice', unloaded: true });
    const leaving = { status: 'signed-in', id: 'uid-alice', sync: 'leaving' };
    expect(phone.account.state()).toEqual(leaving);
    const seen = states(phone.account);
    await rest();
    expect(phone.account.state()).toEqual(leaving);
    // In reach again: the server is asked whether the account stands, and it does. Nothing syncs, and nothing else was ever said.
    phone.loads.fail = false;
    phone.wake();
    await until(() => phone.server.calls.confirm > 0, 'the server to be asked');
    await rest();
    expect(phone.account.state()).toEqual(leaving);
    expect(seen.filter((said) => said !== 'signed-in leaving')).toEqual([]);
    expect(phone.starts).toEqual([]);
    expect(w.held('uid-alice')).toHaveLength(1);
    phone.account.stop();
  });

  it("says a marked account's delete didn't finish when the session ends on a device that only signed in to it: when the server says the session is over, and when the session goes with no word of why", async () => {
    for (const how of ['ended', 'no word'] as const) {
      const { w, phone: laptop } = await signedIn();
      laptop.server.fail.erase = 'offline';
      expect(await laptop.account.remove()).toEqual({ ok: false, why: 'offline' });
      const phone = await device(w);
      expect(await phone.account.signIn()).toEqual({ ok: true });
      await until(() => phone.sync() === 'leaving', "the phone to say the delete didn't finish");
      if (how === 'ended') {
        phone.server.fail.ended = true;
        phone.wake();
      } else phone.server.set(null);
      await until(() => phone.account.state().status === 'signed-out', `the phone to be signed out: ${how}`);
      await rest();
      expect(phone.account.state()).toEqual({ status: 'signed-out', undeleted: true });
      expect(w.marked('uid-alice')).toBe(true);
      laptop.account.stop();
      phone.account.stop();
    }
  });

  it('asks the server whether the account stands when signing in again fails, before it says the delete failed: an account that is gone is not left with a delete to finish', async () => {
    const { w, phone } = await signedIn();
    // The delete went through and its answer was lost, with the server out of reach after.
    phone.server.fail.removeLate = true;
    phone.server.fail.confirm = 'offline';
    expect(await phone.account.remove()).toEqual({ ok: false, why: 'offline' });
    expect(phone.sync()).toBe('leaving');
    expect(w.uidOf('alice')).toBe('uid-alice-2');
    // Back in reach, the learner taps Finish deleting. There is no such account to sign in to again.
    phone.server.fail.removeLate = false;
    phone.server.fail.confirm = null;
    phone.server.fail.again = 'failed';
    expect(await phone.account.remove()).toEqual({ ok: true });
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    expect([...phone.keys.keys()]).toEqual([]);
    phone.account.stop();
  });

  it('after a sign-in again that failed, goes by what the server says of the account: it stands and the tap failed, the session is over and the delete did not finish, or some other device deleted it', async () => {
    for (const says of ['stands', 'ended', 'gone elsewhere', 'backed out'] as const) {
      const { w, phone } = await signedIn();
      if (says !== 'gone elsewhere') {
        phone.server.fail.erase = 'offline';
        expect(await phone.account.remove()).toEqual({ ok: false, why: 'offline' });
        expect(phone.sync()).toBe('leaving');
      }
      const asks = phone.server.calls.confirm;
      phone.server.fail.again = says === 'backed out' ? 'cancelled' : 'failed';
      if (says === 'ended') phone.server.fail.ended = true;
      if (says === 'gone elsewhere') w.deleteElsewhere('uid-alice');
      expect(await phone.account.remove()).toEqual({ ok: false, why: says === 'backed out' ? 'cancelled' : 'failed' });
      if (says === 'stands' || says === 'backed out') {
        expect(phone.account.state()).toEqual({ status: 'signed-in', id: 'uid-alice', sync: 'leaving' });
        expect(JSON.parse(phone.keys.get(HALT) ?? 'null')).toEqual({ account: 'uid-alice', marked: true });
        // A learner who backed out of the way in is asked nothing more, and neither is the server.
        expect(phone.server.calls.confirm).toBe(says === 'backed out' ? asks : asks + 1);
      } else {
        // Nobody is signed in. The device stays theirs: this device never asked for the account to be removed.
        expect(phone.account.state()).toEqual(says === 'ended' ? { status: 'signed-out', undeleted: true } : { status: 'signed-out' });
        expect(phone.keys.get(DEVICE)).toBe('uid-alice');
        expect(phone.keys.has(HINT)).toBe(false);
        expect(phone.keys.has(HALT)).toBe(says === 'ended');
      }
      phone.account.stop();
    }
  });

  it('keeps what an earlier try wrote down when Finish deleting fails again: once this device asked for the account to be removed, the word that it is gone means its delete went through', async () => {
    for (const hears of ['when the page comes back', 'in the next try'] as const) {
      const { phone } = await signedIn();
      phone.server.fail.removeLate = true;
      phone.server.fail.confirm = 'offline';
      expect(await phone.account.remove()).toEqual({ ok: false, why: 'offline' });
      const note = { account: 'uid-alice', marked: true, asked: true };
      expect(JSON.parse(phone.keys.get(HALT) ?? 'null')).toEqual(note);
      phone.server.fail.removeLate = false;
      // The next try stops before it asks for anything: Apple can't be told.
      phone.server.fail.revoke = 'offline';
      if (hears === 'when the page comes back') {
        expect(await phone.account.remove()).toEqual({ ok: false, why: 'offline' });
        expect(JSON.parse(phone.keys.get(HALT) ?? 'null')).toEqual(note);
        phone.server.fail.confirm = null;
        phone.wake();
        await until(() => phone.account.state().status === 'signed-out', 'signed out');
        await rest();
      } else {
        // The server can be asked by then, and says there is no such user.
        phone.server.fail.confirm = null;
        expect(await phone.account.remove()).toEqual({ ok: true });
      }
      expect(phone.account.state()).toEqual({ status: 'signed-out' });
      expect([...phone.keys.keys()]).toEqual([]);
      phone.account.stop();
    }
  });

  it('does not take an account some other device deleted, partway, for one this delete removed: it never asked for that', async () => {
    const { w, phone } = await signedIn();
    phone.server.fail.erase = 'failed';
    phone.server.hold.confirm = Promise.resolve(false);
    expect(await phone.account.remove()).toEqual({ ok: false, why: 'failed' });
    expect(phone.keys.get(DEVICE)).toBe('uid-alice');
    expect(w.log).not.toContain('clear device');
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    phone.account.stop();
  });

  it('takes nothing more from a device that is still signed in, from the mark on: its sync is refused, it finds the mark, and it is signed out with its progress and nothing said', async () => {
    for (const during of [true, false]) {
      const { w, phone: laptop } = await signedIn();
      const phone = await device(w);
      await phone.account.signIn();
      await phone.synced();
      expect(phone.ids()).toHaveLength(2);
      let finish: () => void = () => {};
      if (during) laptop.server.hold.erase = new Promise((resolve) => (finish = resolve));
      const deleting = laptop.account.remove();
      if (during) await until(() => w.log.includes('erase uid-alice'), 'the erase to start');
      else expect(await deleting).toEqual({ ok: true });
      // Played on the phone, while the laptop erases or in the hour the phone's token is still good. The server takes none of it.
      phone.store.record('theory', answer);
      await until(() => phone.account.state().status === 'signed-out', 'the phone to be signed out');
      expect(phone.account.state()).toEqual({ status: 'signed-out' });
      // Its session is ended too. Nothing else would end it before its token runs out.
      await until(() => phone.server.identity.current() === null, "the phone's session to end");
      expect(phone.keys.has(OWED)).toBe(false);
      finish();
      expect(await deleting).toEqual({ ok: true });
      await rest();
      expect(w.held('uid-alice')).toEqual([]);
      expect(phone.ids()).toHaveLength(3);
      // The device is still theirs, as after any account deleted somewhere else, and nothing about a delete is written down on it.
      expect(phone.keys.get(DEVICE)).toBe('uid-alice');
      expect(phone.keys.has(HALT)).toBe(false);
      phone.account.stop();
    }
  });

  it('looks into a refusal each time there is one: refused for another reason first, it stays, and it is signed out when a delete on another device then marks the account', async () => {
    const { w, phone: laptop } = await signedIn();
    const phone = await device(w);
    await phone.account.signIn();
    await phone.synced();
    // The server refuses what the phone sends, with the account as it was. The phone looks, finds no mark and an account that stands, and stays.
    const looks = phone.server.calls.marked;
    w.events('uid-alice').fail('refused');
    phone.store.record('theory', answer);
    await until(() => phone.sync() === 'trouble', 'the phone to be refused');
    await rest();
    expect(phone.server.calls.marked).toBe(looks + 1);
    expect(phone.account.state()).toEqual({ status: 'signed-in', id: 'uid-alice', sync: 'trouble' });
    w.events('uid-alice').fail(null);
    phone.wake();
    await phone.synced();
    await laptop.synced();
    // Now the laptop deletes the account, and is still erasing when the phone sends its next answer.
    let finish: () => void = () => {};
    laptop.server.hold.erase = new Promise((resolve) => (finish = resolve));
    const deleting = laptop.account.remove();
    await until(() => w.log.includes('erase uid-alice'), 'the erase to start');
    phone.store.record('theory', { type: 'end', run, result: 'completed' });
    await until(() => phone.account.state().status === 'signed-out', 'the phone to be signed out');
    expect(phone.server.calls.marked).toBeGreaterThan(looks + 1);
    finish();
    expect(await deleting).toEqual({ ok: true });
    expect(w.held('uid-alice')).toEqual([]);
    phone.account.stop();
  });

  it('looks into every refusal, one that follows another too: a device whose saves were already refused finds the mark at its next save, and is signed out', async () => {
    const { w, phone: laptop } = await signedIn();
    const phone = await device(w);
    await phone.account.signIn();
    await phone.synced();
    // One answer the server will never take, as one dated too far ahead is. The phone looks, finds no mark and an account that stands, and stays.
    const bad = phone.store.record('theory', answer);
    w.events('uid-alice').refuses.add(bad.id);
    await until(() => phone.sync() === 'trouble', 'the phone to be refused');
    await rest();
    const looks = phone.server.calls.marked;
    expect(looks).toBeGreaterThan(0);
    // The laptop's delete marks the account and stops. The phone stays in front and hears nothing, and its sync says what it said before.
    laptop.server.fail.erase = 'offline';
    expect(await laptop.account.remove()).toEqual({ ok: false, why: 'offline' });
    expect(phone.sync()).toBe('trouble');
    phone.store.record('theory', { type: 'end', run, result: 'completed' });
    await until(() => phone.account.state().status === 'signed-out', 'the phone to be signed out');
    expect(phone.server.calls.marked).toBeGreaterThan(looks);
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    expect(phone.ids()).toHaveLength(4);
    laptop.account.stop();
    phone.account.stop();
  });

  it("owes the sign-out when the session of a device signed out for another device's mark will not end", async () => {
    const { w, phone: laptop } = await signedIn();
    const phone = await device(w);
    await phone.account.signIn();
    await phone.synced();
    expect(await laptop.account.remove()).toEqual({ ok: true });
    phone.server.fail.signOut = true;
    phone.store.record('theory', answer);
    await until(() => phone.account.state().status === 'signed-out', 'the phone to be signed out');
    await until(() => phone.keys.get(OWED) === 'uid-alice', 'the sign-out to be owed');
    expect(w.log).toContain('signOut');
    phone.account.stop();
  });

  it("lands a later sign-in to a marked account, on any device, on the delete that didn't finish, and finishes it from there", async () => {
    const { w, phone: laptop } = await signedIn();
    const phone = await device(w);
    await phone.account.signIn();
    await phone.synced();
    // The laptop's delete stops after the mark.
    laptop.server.fail.erase = 'offline';
    expect(await laptop.account.remove()).toEqual({ ok: false, why: 'offline' });
    laptop.server.fail.erase = null;
    // The phone was signed in when that began. Its next save is refused, and it is signed out, saying nothing.
    phone.store.record('theory', answer);
    await until(() => phone.account.state().status === 'signed-out', 'the phone to be signed out');
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    // The learner signs in on it again. The account is marked, so nothing syncs, and the page offers to finish.
    expect(await phone.account.signIn()).toEqual({ ok: true });
    await until(() => phone.sync() === 'leaving', "the page to say the delete didn't finish");
    expect(phone.starts).toEqual(['uid-alice']);
    w.log.length = 0;
    expect(await phone.account.remove()).toEqual({ ok: true });
    expect(w.log.filter((line) => line.startsWith('start') || line === 'again' || line === 'remove')).toEqual(['again', 'remove']);
    expect(w.held('uid-alice')).toEqual([]);
    expect(w.uidOf('alice')).toBe('uid-alice-2');
    expect(phone.ids()).toHaveLength(3);
    // The laptop asks when it next comes back, hears the account is gone, and is signed out with nothing left written down.
    laptop.wake();
    await until(() => laptop.account.state().status === 'signed-out', 'the laptop to be signed out');
    expect(laptop.keys.has(HALT)).toBe(false);
    laptop.account.stop();
    phone.account.stop();
  });

  it("shows the delete that didn't finish in another tab of the same browser that heard nothing of it: when it wakes, and when its own save is refused", async () => {
    for (const how of ['wakes', 'refused'] as const) {
      const { w, phone: one } = await signedIn();
      const two = await device(w, 'alice', { keys: one.keys, store: one.store, session: 'uid-alice' });
      await two.synced();
      // The first tab's delete stops after the mark. The second was kept aside by the browser, and hears no news of the hint.
      one.server.fail.erase = 'offline';
      expect(await one.account.remove()).toEqual({ ok: false, why: 'offline' });
      if (how === 'wakes') two.wake();
      else two.store.record('theory', answer);
      await until(() => two.sync() === 'leaving', `the second tab to say the delete didn't finish when it ${how}`);
      // It is this browser's own delete, so nobody is signed out, and the hint is as the first tab left it.
      expect(two.keys.get(HINT)).toBe('uid-alice');
      expect(one.account.state()).toEqual({ status: 'signed-in', id: 'uid-alice', sync: 'leaving' });
      one.account.stop();
      two.account.stop();
    }
  });

  it('counts the account deleted when the delete went through and only its answer was lost', async () => {
    const { w, phone } = await signedIn();
    phone.server.fail.removeLate = true;
    expect(await phone.account.remove()).toEqual({ ok: true });
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    await rest();
    expect(phone.starts).toEqual(['uid-alice']);
    expect(w.held('uid-alice')).toEqual([]);
    expect([...phone.keys.keys()]).toEqual([]);
  });

  it("sends nothing while it can't tell whether a failed delete went through, and when the server can be asked, an account that is gone leaves nothing of itself written down", async () => {
    for (const went of [true, false]) {
      const { w, phone } = await signedIn();
      phone.server.fail.removeLate = went;
      phone.server.fail.remove = went ? null : 'offline';
      phone.server.fail.confirm = 'offline';
      expect(await phone.account.remove()).toEqual({ ok: false, why: 'offline' });
      // Marked either way, so nothing syncs, whatever became of the account.
      expect(phone.sync()).toBe('leaving');
      phone.store.record('theory', answer);
      await rest();
      expect(w.held('uid-alice')).toEqual([]);
      expect(phone.starts).toEqual(['uid-alice']);
      // The server can be asked again.
      phone.server.fail.confirm = null;
      phone.server.fail.remove = null;
      phone.wake();
      if (went) {
        // The answer that was lost: the delete had gone through. The device is nobody's, and no key holds the account's ID.
        await until(() => phone.account.state().status === 'signed-out');
        await rest();
        expect(phone.account.state()).toEqual({ status: 'signed-out' });
        expect([...phone.keys.keys()]).toEqual([]);
      } else {
        await rest();
        expect(phone.account.state()).toEqual({ status: 'signed-in', id: 'uid-alice', sync: 'leaving' });
      }
      expect(w.held('uid-alice')).toEqual([]);
      expect(phone.ids()).toHaveLength(3);
      phone.account.stop();
    }
  });

  it('waits for a push on its way before it erases, so nothing lands on the server after the delete', async () => {
    const { w, phone } = await signedIn();
    let land = () => {};
    phone.server.hold.push = new Promise<void>((resolve) => (land = resolve));
    phone.store.record('theory', answer);
    // The push has reached the server and not landed.
    await until(() => w.held('uid-alice').length === 2 && phone.ids().length === 3);
    await rest();
    const removing = phone.account.remove();
    await rest();
    expect(w.log).not.toContain('erase uid-alice');
    land();
    expect(await removing).toEqual({ ok: true });
    expect(w.log.indexOf('pushed 1')).toBeLessThan(w.log.indexOf('erase uid-alice'));
    await rest();
    expect(w.held('uid-alice')).toEqual([]);
    expect(phone.ids()).toHaveLength(3);
  });

  it('marks the hint while it deletes, so another tab stops sending and ends no session, and puts it back when the delete fails', async () => {
    const { phone } = await signedIn();
    const during: (string | undefined)[] = [];
    const erase = phone.server.erase.bind(phone.server);
    phone.server.erase = (uid) => {
      during.push(phone.keys.get(HINT));
      return erase(uid);
    };
    phone.server.fail.erase = 'offline';
    await phone.account.remove();
    // While it deletes the hint names nobody, and says a change is under way.
    expect(during).toEqual(['~uid-alice']);
    expect(phone.keys.get(HINT)).toBe('uid-alice');
    // And when the server can't say whether the account stands, the hint is back too: the next visit finds out.
    phone.server.fail.confirm = 'offline';
    await phone.account.remove();
    expect(phone.keys.get(HINT)).toBe('uid-alice');
  });

  it('deletes nothing while the server is out of reach: the last sync brought nothing, so nothing could be put back', async () => {
    const { w, phone } = await signedIn();
    w.events('uid-alice').fail('offline');
    expect(await phone.account.remove()).toEqual({ ok: false, why: 'offline' });
    // Nothing was stopped, forgotten, or erased.
    expect(w.log).toEqual(['again']);
    expect(phone.keys.get(HINT)).toBe('uid-alice');
    expect(w.held('uid-alice')).toHaveLength(2);
    w.events('uid-alice').fail(null);
    phone.wake();
    await phone.synced();
    expect(await phone.account.remove()).toEqual({ ok: true });
  });

  it('waits out a delete the server was slow to answer before it says how the delete ended, holding the device meanwhile', async () => {
    const { w, phone } = await signedIn();
    let landed = () => {};
    phone.server.hold.settled = new Promise<void>((resolve) => (landed = resolve));
    phone.server.fail.erase = 'offline';
    let ended = false;
    const removing = phone.account.remove().finally(() => (ended = true));
    await until(() => w.log.includes('erase uid-alice'));
    await rest();
    // The erase was given up on, and its requests are still on their way.
    expect(ended).toBe(false);
    expect(w.log).not.toContain('together');
    landed();
    expect(await removing).toEqual({ ok: false, why: 'offline' });
    expect(w.log).toContain('together');
    expect(phone.sync()).toBe('leaving');
    expect(phone.starts).toHaveLength(1);
  });

  it("deletes nothing when another tab's step of sync never lets go of the device, and leaves the account as it was", async () => {
    const { w, phone } = await signedIn();
    phone.lock.stuck = true;
    expect(await phone.account.remove()).toEqual({ ok: false, why: 'failed' });
    expect(w.log).not.toContain('erase uid-alice');
    expect(w.log).not.toContain('remove');
    expect(w.held('uid-alice')).toHaveLength(2);
    expect(phone.keys.get(HINT)).toBe('uid-alice');
    await phone.synced();
    phone.lock.stuck = false;
    expect(await phone.account.remove()).toEqual({ ok: true });
  });

  it('starts no sync while it deletes, whatever wakes the page: nothing is sent back to an account on its way out', async () => {
    const { w, phone } = await signedIn();
    let go = () => {};
    phone.server.hold.erase = new Promise<void>((resolve) => (go = resolve));
    const removing = phone.account.remove();
    await until(() => w.log.includes('erase uid-alice'));
    phone.wake();
    phone.hinted();
    await rest();
    expect(phone.starts).toEqual(['uid-alice']);
    go();
    expect(await removing).toEqual({ ok: true });
    await rest();
    expect(w.held('uid-alice')).toEqual([]);
    expect(phone.starts).toEqual(['uid-alice']);
  });

  it("does not take a session that ends partway through for a delete that went through: the account stands, marked, and the page says the delete didn't finish", async () => {
    const { w, phone } = await signedIn();
    let go = () => {};
    phone.server.hold.erase = new Promise<void>((resolve) => (go = resolve));
    const removing = phone.account.remove();
    await until(() => w.log.includes('erase uid-alice'));
    // The session is over, with no word of why: the browser dropped it.
    phone.server.set(null);
    go();
    expect(await removing).toMatchObject({ ok: false });
    // The session's own news of its end is looked at once the delete is over. The account was marked by then.
    await until(() => phone.account.state().status === 'signed-out', 'signed out');
    expect(phone.account.state()).toEqual({ status: 'signed-out', undeleted: true });
    // The account stands, with its events, and the device is still its device.
    expect(w.log).not.toContain('remove');
    expect(w.uidOf('alice')).toBe('uid-alice');
    expect(w.held('uid-alice')).toHaveLength(2);
    expect(phone.keys.get(DEVICE)).toBe('uid-alice');
  });

  it('deletes nobody else: an account another tab signed in partway through is left alone', async () => {
    const { w, phone } = await signedIn();
    let go = () => {};
    phone.server.hold.erase = new Promise<void>((resolve) => (go = resolve));
    const removing = phone.account.remove();
    await until(() => w.log.includes('erase uid-alice'));
    // The other tab signed bob in: the session is his, and so is the hint.
    phone.server.set('uid-bob');
    phone.keys.set(HINT, 'uid-bob');
    go();
    expect(await removing).toMatchObject({ ok: false });
    expect(w.log).not.toContain('remove');
    expect(w.uidOf('bob')).toBe('uid-bob');
    expect(w.uidOf('alice')).toBe('uid-alice');
    expect(w.held('uid-alice')).toHaveLength(2);
    // The hint is bob's now, and this page starts over on it once its delete has stopped.
    expect(phone.loads.again).toBe(1);
    expect(phone.keys.get(HINT)).toBe('uid-bob');
    // The page that loads then: bob is signed in, on a device that is alice's, so he is asked.
    const next = await device(w, 'bob', { keys: phone.keys, store: phone.store, session: 'uid-bob' });
    await until(() => next.sync() === 'asking');
    expect(next.account.state()).toMatchObject({ id: 'uid-bob' });
    expect(w.held('uid-bob')).toEqual([]);
    next.account.stop();
  });

  it("syncs once more before it marks, so the device holds everything the account did: after a delete the device is the only place it stays", async () => {
    const w = world();
    const [phone, laptop] = [await device(w), await device(w)];
    phone.store.record('theory', answer);
    await phone.account.signIn();
    await phone.synced();
    await laptop.account.signIn();
    await until(() => laptop.ids().length === 1 && laptop.sync() === 'ok');
    // Played on the laptop, sent, and not yet pulled by the phone.
    laptop.store.record('theory', answer);
    await until(() => w.held('uid-alice').length === 2);
    expect(phone.ids()).toHaveLength(1);
    expect(await phone.account.remove()).toEqual({ ok: true });
    expect(phone.ids()).toEqual(laptop.ids());
    expect(w.held('uid-alice')).toEqual([]);
  });

  it("leaves the device with the account it joined when the account deleted is one that was only asking", async () => {
    const w = world();
    const phone = await device(w);
    phone.store.record('theory', answer);
    await phone.account.signIn();
    await phone.synced();
    await phone.account.signOut();
    phone.learner.name = 'bob';
    await phone.account.signIn();
    await until(() => phone.sync() === 'asking');
    expect(await phone.account.remove()).toEqual({ ok: true });
    // The progress here is still the first account's, so whoever signs in next is asked.
    expect(phone.keys.get(DEVICE)).toBe('uid-alice');
    phone.learner.name = 'carol';
    await phone.account.signIn();
    await until(() => phone.sync() === 'asking');
    expect(w.held('uid-carol')).toEqual([]);
  });

  it('signs a second device out when that device next asks, with its progress left on it', async () => {
    const w = world();
    const [phone, laptop] = [await device(w), await device(w)];
    phone.store.record('theory', answer);
    await phone.account.signIn();
    await phone.synced();
    await laptop.account.signIn();
    await until(() => laptop.ids().length === 1 && laptop.sync() === 'ok');
    expect(await phone.account.remove()).toEqual({ ok: true });
    laptop.wake();
    await until(() => laptop.account.state().status === 'signed-out');
    laptop.store.record('theory', answer);
    await rest();
    expect(laptop.ids()).toHaveLength(2);
    expect(w.held('uid-alice')).toEqual([]);
    // It joined the account that is gone, so the next one to sign in on it is asked first.
    expect(laptop.keys.get(DEVICE)).toBe('uid-alice');
  });
});

describe('Settings sign-out clears the device', () => {
  it('saves the last answer and the name, erases before ending the session, and brings everything back on sign-in', async () => {
    const w = world();
    const page = await device(w, 'learner');
    page.store.record('theory', answer);
    page.store.rename('Learner');
    await page.account.signIn();
    await page.synced();
    page.store.record('theory', answer);
    const before = page.ids();
    let atEnd: readonly unknown[] = ['not called'];
    const end = page.server.identity.signOut;
    page.server.identity.signOut = async () => { atEnd = page.store.carried(); await end(); };
    expect(await page.account.signOutAndErase()).toEqual({ ok: true, erased: true });
    expect(atEnd).toEqual([]);
    expect(page.ids()).toEqual([]);
    expect(page.store.name()).toBe('');
    expect(page.keys.has(DEVICE)).toBe(false);
    expect(w.held('uid-learner')).toEqual(before);
    await page.account.signIn();
    await page.synced();
    expect(page.ids()).toEqual(before);
    expect(page.store.name()).toBe('Learner');
    page.account.stop();
  });

  it.each(['offline', 'failed', 'refused', 'busy', 'no-sync'] as const)('refuses %s without erasing or ending the session', async (reason) => {
    const w = world();
    const page = await device(w, 'learner');
    page.store.record('theory', answer);
    await page.account.signIn();
    await page.synced();
    const before = page.ids();
    if (reason === 'busy') page.lock.stuck = true;
    else if (reason === 'no-sync') { page.account.stop(); }
    else w.events('uid-learner').fail(reason);
    const result = await page.account.signOutAndErase();
    expect(result).toMatchObject({ ok: false });
    expect(page.ids()).toEqual(before);
    expect(page.server.identity.current()).toBe('uid-learner');
    expect(page.account.state()).toMatchObject({ status: 'signed-in' });
    page.account.stop();
  });

  it('keeps progress when Settings leaves an account that has not joined it', async () => {
    const w = world();
    const page = await device(w, 'first');
    page.store.record('theory', answer);
    await page.account.signIn();
    await page.synced();
    await page.account.signOut();
    page.learner.name = 'second';
    await page.account.signIn();
    await until(() => page.sync() === 'asking');
    const before = page.ids();
    await page.account.signOutAndErase();
    expect(page.ids()).toEqual(before);
    expect(w.held('uid-second')).toEqual([]);
    page.account.stop();
  });

  it('keeps progress if erasing stops before its commit, and another sign-out finishes', async () => {
    const w = world();
    const page = await device(w, 'learner');
    page.store.record('theory', answer);
    await page.account.signIn();
    await page.synced();
    const erase = page.store.erase;
    page.store.erase = async () => { throw new Error('closed before erase'); };
    expect(await page.account.signOutAndErase()).toMatchObject({ ok: false });
    expect(page.ids()).toHaveLength(1);
    expect(page.account.state()).toMatchObject({ status: 'signed-in' });
    page.store.erase = erase;
    await page.synced();
    expect(await page.account.signOutAndErase()).toEqual({ ok: true, erased: true });
    page.account.stop();
  });

  it('keeps the server copy if the session cannot end after an erase, and a sign-in restores it', async () => {
    const w = world();
    const page = await device(w, 'learner');
    page.store.record('theory', answer);
    await page.account.signIn();
    await page.synced();
    const before = page.ids();
    page.server.fail.signOut = true;
    expect(await page.account.signOutAndErase()).toEqual({ ok: true, erased: true });
    expect(page.ids()).toEqual([]);
    expect(page.keys.get(OWED)).toBe('uid-learner');
    expect(w.held('uid-learner')).toHaveLength(1);
    page.server.fail.signOut = false;
    await page.account.signIn();
    await page.synced();
    expect(page.ids()).toEqual(before);
    page.account.stop();
  });
});

it('refuses Settings sign-out if the loop could not carry an event, even when the rest of the save went through', async () => {
  const w = world();
  const page = await device(w, 'learner');
  await page.account.signIn();
  await page.synced();
  w.events('uid-learner').unfit.add('cannot-send');
  await page.store.merge([{ course: 'future', event: { id: 'cannot-send', type: 'future' } }]);
  expect(await page.account.signOutAndErase()).toMatchObject({ ok: false });
  expect(page.ids()).toEqual(['cannot-send']);
  expect(w.held('uid-learner')).toEqual([]);
  expect(page.account.state()).toMatchObject({ status: 'signed-in' });
  page.account.stop();
});

it('refuses Settings sign-out before any sync has started in the page', async () => {
  const w = world();
  const keys = new Map([[HINT, 'uid-learner']]);
  const page = await device(w, 'learner', { keys, session: 'uid-learner', unloaded: true });
  page.store.record('theory', answer);
  expect(await page.account.signOutAndErase()).toMatchObject({ ok: false });
  expect(page.ids()).toHaveLength(1);
  expect(page.account.state()).toMatchObject({ status: 'signed-in' });
  page.account.stop();
});

it('a new visit after an erase cut short before ending the session restores the server copy and can sign out again', async () => {
  const w = world();
  const page = await device(w, 'learner');
  page.store.record('theory', answer);
  await page.account.signIn();
  await page.synced();
  const before = page.ids();
  const erase = page.store.erase;
  page.store.erase = async (check) => {
    const result = await erase(check);
    // This fixture keeps account bookkeeping separately from its progress backend.
    page.keys.delete(memoryKey('uid-learner'));
    page.keys.delete(DEVICE);
    page.account.stop();
    if (result) throw new Error('page closed after erase');
    return result;
  };
  await page.account.signOutAndErase();
  expect(page.store.carried()).toEqual([]);
  expect(page.server.identity.current()).toBe('uid-learner');
  expect(w.held('uid-learner')).toEqual(before);
  page.store.erase = erase;
  const fresh = await device(w, 'learner', { keys: page.keys, store: page.store, session: 'uid-learner' });
  await fresh.synced();
  expect(fresh.ids()).toEqual(before);
  expect(await fresh.account.signOutAndErase()).toEqual({ ok: true, erased: true });
  fresh.account.stop();
});

it('resolves a preserving sign-out without restarting sync when the final save finds another device\'s delete mark', async () => {
  const w = world();
  const page = await device(w, 'learner');
  page.store.record('theory', answer);
  await page.account.signIn();
  await page.synced();
  const before = page.ids();
  await page.server.mark('uid-learner');
  const starts = page.starts.length;
  const from = w.log.length;
  expect(await page.account.signOutAndErase()).toEqual({ ok: true });
  // The last save is stopped before the sign-out forgets its memory, so it can't write that memory back meanwhile.
  expect(w.log.slice(from)).toEqual(['stop uid-learner', 'alone', 'start uid-learner', 'stop uid-learner', 'forget uid-learner', 'signOut', 'stop uid-learner', 'together']);
  expect(page.account.state()).toEqual({ status: 'signed-out' });
  expect(page.server.identity.current()).toBeNull();
  // The final save is the only new sync. No sync starts on the marked account afterward.
  expect(page.starts).toHaveLength(starts + 1);
  await rest();
  expect(page.starts).toHaveLength(starts + 1);
  expect(page.ids()).toEqual(before);
  page.account.stop();
});

it('does not retry a refused erase whose local check found no missing event', async () => {
  const w = world();
  const page = await device(w, 'learner');
  page.store.record('theory', answer);
  await page.account.signIn();
  await page.synced();
  const before = page.ids();
  let attempts = 0;
  page.store.erase = () => { attempts++; return Promise.resolve(false); };
  expect(await page.account.signOutAndErase()).toEqual({ ok: false, why: 'failed' });
  expect(attempts).toBe(1);
  expect(page.ids()).toEqual(before);
  expect(page.account.state()).toMatchObject({ status: 'signed-in' });
  page.account.stop();
});

it.each([1, 2, 3])('rechecks another tab\'s answers after %s network saves and uses at most three rounds', async (busyRounds) => {
  const w = world();
  const home = origin();
  const locks = fakeLocks();
  const store = await createStore({ backend: home.tab(), now: () => NOW, locks });
  const other = await createStore({ backend: home.tab(), now: () => NOW, locks });
  const page = await device(w, 'learner', { store });
  await page.account.signIn();
  await page.synced();
  let rounds = 0;
  const marked = page.server.marked;
  page.server.marked = async (uid) => {
    const result = await marked(uid);
    rounds++;
    if (rounds <= busyRounds) {
      other.record('theory', answer);
    }
    return result;
  };
  const result = await page.account.signOutAndErase();
  expect(rounds).toBe(Math.min(busyRounds + 1, 3));
  if (busyRounds < 3) {
    expect(result).toEqual({ ok: true, erased: true });
    expect(w.held('uid-learner')).toHaveLength(busyRounds);
    expect(store.carried()).toEqual([]);
  } else {
    expect(result).toEqual({ ok: false, why: 'failed' });
    expect(store.carried()).toHaveLength(3);
    expect(page.account.state()).toMatchObject({ status: 'signed-in' });
  }
  page.account.stop();
});

it('finishes sign-out after cleanup throws following the generation commit', async () => {
  const home = origin();
  const base = home.tab();
  let fail = false;
  const store = await createStore({ backend: { ...base, remove: (key) => fail ? Promise.reject(new Error('closed')) : base.remove(key) }, now: () => NOW });
  const w = world();
  const page = await device(w, 'learner', { store });
  store.record('theory', answer);
  await page.account.signIn();
  await page.synced();
  fail = true;
  expect(await page.account.signOutAndErase()).toEqual({ ok: true, erased: true });
  expect(page.account.state()).toEqual({ status: 'signed-out' });
  expect(store.carried()).toEqual([]);
  expect(w.held('uid-learner')).toHaveLength(1);
  expect(page.keys.has(DEVICE)).toBe(false);
  page.account.stop();
});

it('decides Settings sign-out inside its turn and does nothing when nobody is signed in', async () => {
  const w = world();
  const page = await device(w, 'learner');
  page.store.record('theory', answer);
  const before = page.ids();
  expect(await page.account.signOutAndErase()).toEqual({ ok: false, why: 'failed' });
  expect(w.log).toEqual([]);
  await page.account.signIn();
  await page.synced();
  const leaving = page.account.signOut();
  const queued = page.account.signOutAndErase();
  await leaving;
  const calls = w.log.length;
  expect(await queued).toEqual({ ok: false, why: 'failed' });
  expect(w.log).toHaveLength(calls);
  expect(page.ids()).toEqual(before);
  page.account.stop();
});

it('leaves the progress lock free while the final network response waits', async () => {
  const w = world();
  const home = origin();
  const baseLocks = fakeLocks();
  let held = false;
  const locks: Locks = { request: (name, work) => baseLocks.request(name, async () => {
    held = true;
    try { return await work(); } finally { held = false; }
  }) };
  const store = await createStore({ backend: home.tab(), now: () => NOW, locks, lockWait: 10 });
  const other = await createStore({ backend: home.tab(), now: () => NOW, locks, lockWait: 10 });
  const page = await device(w, 'learner', { store });
  await page.account.signIn();
  await page.synced();
  const marked = page.server.marked;
  let once = true;
  page.server.marked = async (uid) => {
    if (once) {
      once = false;
      expect(held).toBe(false);
      other.record('theory', answer);
      await other.settled();
      expect(other.problem()).toBeNull();
    }
    return marked(uid);
  };
  expect(await page.account.signOutAndErase()).toEqual({ ok: true, erased: true });
  expect(w.held('uid-learner')).toHaveLength(1);
  page.account.stop();
});
