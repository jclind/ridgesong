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
    signOut: boolean;
  };
  /**
   * What waits. `push`: a push that reached the server commits only once this resolves, as a
   * request on a slow network does. `confirm`: the next answer to "does the account stand" is
   * this one, when it resolves. `erase`: an erase that reached the server waits for this before it deletes anything. `settled`: an erase that fails says its requests are still on their way until this resolves. `remove`: the answer to a delete that reached the server waits for this.
   */
  readonly hold: { push: Promise<void> | null; confirm: Promise<boolean> | null; erase: Promise<void> | null; settled: Promise<void> | null; remove: Promise<void> | null };
  /** How many times each was called. */
  readonly calls: { signIn: number; confirm: number; again: number; revoke: number };
  /** Signs this device in or out with no call from the account, as another tab on the same session does. */
  set(uid: string | null): void;
}

export function world() {
  /** Each account's events, by its ID. */
  const events = new Map<string, ReturnType<typeof account>>();
  /** Accounts that were deleted. A learner who signs in after that is a new account. */
  const gone = new Set<string>();
  const made = new Map<string, number>();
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

  /** One device's side. `who` is the learner whose Apple account the device signs in with. */
  function server(who: () => string): FakeServer {
    let current: string | null = null;
    const watchers = new Set<(account: string | null) => void>();
    const fail: FakeServer['fail'] = { signIn: null, confirm: null, again: null, revoke: null, ended: false, remove: null, removeLate: false, erase: null, signOut: false };
    const calls = { signIn: 0, confirm: 0, again: 0, revoke: 0 };
    const hold: FakeServer['hold'] = { push: null, confirm: null, erase: null, settled: null, remove: null };
    const set = (next: string | null) => {
      if (next === current) return;
      current = next;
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
      calls,
      set,
      identity: {
        asks: false,
        current: () => current,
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
          })();
        },
        async revoke(account) {
          calls.revoke += 1;
          log.push('revoke');
          if (fail.revoke) throw new AccountError(fail.revoke);
          if (current !== account) throw new AccountError('failed');
          return true;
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
    /** Deletes an account from somewhere else, as another device does. Devices signed in to it find out when they ask. */
    deleteElsewhere(uid: string) {
      remove(uid);
      eventsOf(uid).held.length = 0;
    },
  };
}

export type World = ReturnType<typeof world>;
