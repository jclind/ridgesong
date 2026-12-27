/**
 * A stand-in for the server's side of accounts, for the tests of the account on a device:
 * who is signed in on each device, and each account's events, kept by `account.ts` beside
 * this file. A test makes it fail by hand, and reads `log` for the order things happened in.
 */
import { AccountError } from '../../src/core/account';
import type { AccountFailure } from '../../src/core/account';
import type { Server } from '../../src/account/server';
import { RemoteError } from '../../src/sync/remote';
import type { Remote, RemoteFailure } from '../../src/sync/remote';
import { account } from './account';

export interface FakeServer extends Server {
  /** What fails next, until set back to `null`. `removeLate` deletes the account and then says it failed, as a lost answer would. */
  readonly fail: {
    signIn: AccountFailure | null;
    confirm: AccountFailure | null;
    again: AccountFailure | null;
    revoke: AccountFailure | null;
    /** True for a server that says the session is over while the account still stands. */
    ended: boolean;
    remove: AccountFailure | null;
    removeLate: boolean;
    erase: RemoteFailure | null;
    /** Marking the account as being deleted, and looking for the mark. `markLate` marks it and then says it failed, as a lost answer would. */
    mark: RemoteFailure | null;
    markLate: boolean;
    marked: RemoteFailure | null;
    signOut: boolean;
  };
  /**
   * What waits. `push`: a push that reached the server commits only once this resolves, as a
   * request on a slow network does. `confirm`: the next answer to "does the account stand" is
   * this one, when it resolves. `erase`: an erase that reached the server waits for this before it deletes anything. `settled`: an erase that fails says its requests are still on their way until this resolves. `remove`: the answer to a delete that reached the server waits for this.
   */
  readonly hold: { push: Promise<void> | null; confirm: Promise<boolean> | null; erase: Promise<void> | null; settled: Promise<void> | null; remove: Promise<void> | null };
  /**
   * What happened as this side loaded. `gone`: the account whose saved session it dropped then, on the server's word
   * that there is no such user, as Firebase does for a session it can't renew. A test sets it before the account looks.
   */
  readonly start: { gone: string | null };
  /** How many times each was called. */
  readonly calls: { signIn: number; confirm: number; again: number; revoke: number; marked: number };
  /** Signs this device in or out with no call from the account, as another tab on the same session does. */
  set(uid: string | null): void;
  /** Reads the session the device holds, as a page does when it loads: whoever any tab of the device last signed in, or nobody after a sign-out. */
  fresh(): void;
  /** Lets time pass: the device's last sign-in is no longer a recent one, as on a device left signed in. */
  age(): void;
}

export function world() {
  /** Each account's events, by its ID. */
  const events = new Map<string, ReturnType<typeof account>>();
  /** Accounts that were deleted. A learner who signs in after that is a new account. */
  const gone = new Set<string>();
  const made = new Map<string, number>();
  /** Accounts marked as being deleted. Nothing is added to one from then on, by any device, and no mark is ever taken away. */
  const marks = new Set<string>();
  /** The session each device holds where a page that loads reads it. A tab that is open hears of a change a moment later, which a test does by hand with `set`. */
  const sessions = new WeakMap<object, { uid: string | null }>();
  /** What happened, in order, on every device. */
  const log: string[] = [];
  const eventsOf = (uid: string) => {
    let held = events.get(uid);
    if (!held) events.set(uid, (held = account()));
    return held;
  };
  /** The account a learner has now. */
  const uidOf = (name: string) => {
    const times = made.get(name) ?? 1;
    return times === 1 ? `uid-${name}` : `uid-${name}-${times}`;
  };
  const remove = (uid: string) => {
    gone.add(uid);
    const name = uid.replace(/^uid-/, '').replace(/-\d+$/, '');
    if (uidOf(name) === uid) made.set(name, (made.get(name) ?? 1) + 1);
  };

  /**
   * One device's side. `who` is the learner whose Apple account the device signs in with. `device` says which device
   * it is, so a tab or a later visit on the same one reads the session it left: left out, it is a device of its own.
   */
  function server(who: () => string, device: object = {}): FakeServer {
    let current: string | null = null;
    /** The accounts this device signed in to, or signed in again for, a moment ago. Only such a sign-in may mark an account. */
    const recent = new Set<string>();
    const kept = sessions.get(device) ?? { uid: null };
    sessions.set(device, kept);
    const watchers = new Set<(account: string | null) => void>();
    const fail: FakeServer['fail'] = { signIn: null, confirm: null, again: null, revoke: null, ended: false, remove: null, removeLate: false, erase: null, mark: null, markLate: false, marked: null, signOut: false };
    const calls = { signIn: 0, confirm: 0, again: 0, revoke: 0, marked: 0 };
    const hold: FakeServer['hold'] = { push: null, confirm: null, erase: null, settled: null, remove: null };
    const start: FakeServer['start'] = { gone: null };
    const set = (next: string | null) => {
      if (next === current) return;
      current = next;
      kept.uid = next;
      for (const changed of [...watchers]) changed(next);
    };
    /** The account's events, as the rules let this device at them: only while it is signed in as that account. */
    const guarded = (uid: string): Remote => {
      const remote = eventsOf(uid).remote();
      const check = () => {
        if (current !== uid) throw new RemoteError('refused');
      };
      return {
        weigh: (event) => remote.weigh(event),
        async push(list) {
          check();
          // Nothing is added to an account that is marked as being deleted, whoever sends it.
          if (marks.has(uid)) throw new RemoteError('refused');
          // Past the rules and on its way: it lands when the network lets it, whatever has happened to the session since.
          if (hold.push) await hold.push;
          await remote.push(list);
          log.push(`pushed ${list.length}`);
        },
        pull: async (after, page) => (check(), remote.pull(after, page)),
        latest: async () => (check(), remote.latest()),
      };
    };
    return {
      fail,
      hold,
      start,
      calls,
      set,
      fresh: () => set(kept.uid),
      age: () => recent.clear(),
      identity: {
        asks: false,
        current: () => current,
        goneAtStart: () => start.gone,
        watch(changed) {
          watchers.add(changed);
          // Like Firebase, it says who is signed in when the watch starts.
          queueMicrotask(() => watchers.has(changed) && changed(current));
          return () => void watchers.delete(changed);
        },
        signIn() {
          // Counted at the call itself, so a test can see whether it came inside the tap.
          calls.signIn += 1;
          log.push('signIn');
          return (async () => {
            if (fail.signIn) throw new AccountError(fail.signIn);
            recent.add(uidOf(who()));
            set(uidOf(who()));
            return current as string;
          })();
        },
        async signOut() {
          log.push('signOut');
          if (fail.signOut) throw new AccountError('failed');
          set(null);
        },
        async confirm() {
          calls.confirm += 1;
          if (fail.confirm) throw new AccountError(fail.confirm);
          if (hold.confirm) {
            const answer = hold.confirm;
            hold.confirm = null;
            return (await answer) ? 'stands' : 'gone';
          }
          if (current === null) return 'ended';
          // The session is over and the account is not: a token that ran out, or an account shut out.
          if (fail.ended) {
            set(null);
            return 'ended';
          }
          if (!gone.has(current)) return 'stands';
          set(null);
          return 'gone';
        },
        again(account) {
          calls.again += 1;
          log.push('again');
          return (async () => {
            if (fail.again) throw new AccountError(fail.again);
            if (current !== account) throw new AccountError('failed');
            recent.add(account);
          })();
        },
        async revoke(account) {
          calls.revoke += 1;
          log.push('revoke');
          if (fail.revoke) throw new AccountError(fail.revoke);
          if (current !== account) throw new AccountError('failed');
        },
        async remove(account) {
          log.push('remove');
          if (fail.remove) throw new AccountError(fail.remove);
          if (current === null || current !== account) throw new AccountError('failed');
          const uid = current;
          remove(uid);
          if (hold.remove) await hold.remove;
          if (fail.removeLate) throw new AccountError('offline');
          set(null);
        },
      },
      remote: guarded,
      async mark(uid) {
        log.push(`mark ${uid}`);
        if (fail.mark) throw new RemoteError(fail.mark);
        if (current !== uid) throw new AccountError('failed');
        // One that is there is left as it is. A new one is taken only from a device that signed in a moment ago.
        if (!marks.has(uid) && !recent.has(uid)) throw new RemoteError('refused');
        marks.add(uid);
        if (fail.markLate) throw new RemoteError('offline');
      },
      async marked(uid) {
        calls.marked += 1;
        if (fail.marked) throw new RemoteError(fail.marked);
        if (current !== uid) throw new RemoteError('refused');
        return marks.has(uid);
      },
      async erase(uid) {
        log.push(`erase ${uid}`);
        if (current !== uid) throw new RemoteError('refused');
        if (hold.erase) await hold.erase;
        // The session may have ended, or changed hands, while the request waited.
        if (current !== uid) throw new RemoteError('refused');
        const { held } = eventsOf(uid);
        if (fail.erase) {
          // A batch went through before the one that failed: the newer half is gone.
          held.splice(Math.floor(held.length / 2));
          throw new RemoteError(fail.erase, undefined, hold.settled ?? undefined);
        }
        held.length = 0;
      },
    };
  }

  return {
    log,
    server,
    uidOf,
    /** The IDs of the events the server holds for an account. */
    held: (uid: string) => eventsOf(uid).held.map(({ id }) => id).sort(),
    /** An account's events, to make its pushes and pulls fail. */
    events: eventsOf,
    /** True once the account is marked as being deleted. */
    marked: (uid: string) => marks.has(uid),
    /** Deletes an account from somewhere else, as another device does. Devices signed in to it find out when they ask. */
    deleteElsewhere(uid: string) {
      remove(uid);
      eventsOf(uid).held.length = 0;
    },
  };
}

export type World = ReturnType<typeof world>;
