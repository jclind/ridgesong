/**
 * The account on this device: who is signed in, and sync started for them and stopped when
 * they leave. It names no server. The entry hands it one to load, and it loads it only for a
 * learner who signs in or has before, so a learner who never does loads none of that code and
 * sends nothing anywhere. CONTRACTS.md, "Accounts", has the rules.
 */
import { AccountError } from '../core/account';
import type { Account, AccountFailure, AccountResult, AccountState, AccountSync } from '../core/account';
import type { Store } from '../core/storage';
import type { Remote } from '../sync/remote';
import type { Sync, SyncDevice } from '../sync/sync';
import type { Server } from './server';

/** The sync loop, once its code has loaded. */
export interface SyncKit {
  /** Starts sync for one account on this device's store. */
  start(account: string, remote: Remote): Sync;
  /**
   * Runs `work` while no step of sync runs on this device, in this tab or another: it waits
   * for a step on its way to end, and holds the rest off until `work` is over. Left out,
   * `work` runs at once.
   */
  alone?<Value>(work: () => Promise<Value>): Promise<Value>;
}

export interface AccountOptions {
  /** Saved progress. The account only asks whether there is any. */
  readonly store: Pick<Store, 'carried'>;
  /** Loads the server's side. Asked for only when a learner signs in, or signed in on an earlier visit. */
  readonly server: () => Promise<Server>;
  /** Loads the sync loop, the same way. */
  readonly sync: () => Promise<SyncKit>;
  /** Forgets what sync kept of the server for one account. */
  readonly forget: (account: string) => Promise<void>;
  /** Which account this device's progress has joined, and a way to clear it. */
  readonly device: SyncDevice & { clear(): Promise<void> };
  /**
   * The ID of the account signed in on this device, kept where reading it loads nothing. It
   * is how a visit knows to load the server's code, and how a visit by a learner who never
   * signed in knows not to. `watch` hears another tab change it.
   */
  readonly hint: { read(): string | null; write(account: string | null): void; watch?(changed: () => void): () => void };
  /** Calls `again` when the page comes back to the front and when the network returns. Returns a function that stops it. */
  readonly wake?: (again: () => void) => () => void;
}

/** One run of sync, for one account. */
interface Run {
  readonly account: string;
  readonly sync: Sync;
  /** True once this run's first pull and push are over. */
  synced: boolean;
  /** True while it is being worked out whether the device has anything to ask about. Until then nothing is asked. */
  deciding: boolean;
  off: () => void;
}

const whyOf = (error: unknown): AccountFailure => {
  if (error instanceof AccountError) return error.why;
  // A `RemoteError` from sync's side, read by its field so none of sync's code is loaded to name it.
  const failure: unknown = typeof error === 'object' && error !== null && 'failure' in error ? error.failure : null;
  return failure === 'offline' ? 'offline' : 'failed';
};

/** When the requests an erase gave up waiting for have ended, if the error says. */
const settledOf = (error: unknown): Promise<void> => {
  const settled: unknown = typeof error === 'object' && error !== null && 'settled' in error ? error.settled : null;
  return settled instanceof Promise ? settled.then(() => {}, () => {}) : Promise.resolve();
};

const OK: AccountResult = { ok: true };

export function createAccount(options: AccountOptions): Account & { stop(): void } {
  const { hint, device } = options;
  /** The account signed in, as far as this page knows. */
  let who: string | null = null;
  try {
    who = hint.read();
  } catch {
    // A browser that blocks storage keeps no hint. The learner signs in again.
  }
  let signing = false;
  let run: Run | null = null;
  /** Why sync hasn't started for `who`, when it has a reason: the server couldn't be loaded or asked. */
  let waiting: Exclude<AccountSync, 'starting' | 'ok' | 'asking'> | null = null;
  /** Goes up whenever sync stops or the account changes, so a step that waited can tell it is out of date. */
  let turn = 0;
  /** The turn a start toward sync was made in. It is still under way while that is the turn now. */
  let begun = -1;
  const beginning = () => begun === turn;
  /** Accounts a bare device was joined to since the last sign-in, so one that can't be joined is tried once. */
  const joined = new Set<string>();
  /** True while an account is being deleted. Nothing starts sync for it meanwhile: what a sync sent then would land after the erase. */
  let deleting = false;
  let stopped = false;

  const syncOf = (): AccountSync => {
    if (!run) return waiting ?? 'starting';
    const problem = run.sync.problem();
    if (problem === 'other-account') return run.deciding ? 'starting' : 'asking';
    if (problem === 'offline') return 'offline';
    if (problem !== null) return 'trouble';
    return run.synced ? 'ok' : 'starting';
  };
  const stateNow = (): AccountState => (who !== null ? { status: 'signed-in', id: who, sync: syncOf() } : { status: signing ? 'signing-in' : 'signed-out' });
  let state = stateNow();
  const listeners = new Set<() => void>();
  const tell = () => {
    const next = stateNow();
    if (next.status === state.status && (next.status !== 'signed-in' || (state.status === 'signed-in' && next.id === state.id && next.sync === state.sync))) return;
    state = next;
    for (const changed of [...listeners]) {
      try {
        changed();
      } catch {
        // A listener that throws stops nothing.
      }
    }
  };
  const keep = (account: string | null) => {
    try {
      hint.write(account);
    } catch {
      // Not kept, the next visit starts signed out.
    }
  };

  /** One change at a time: a sign-in, a sign-out, a join, a delete, or news from the server. Each waits for the one before. */
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <Value>(work: () => Promise<Value>): Promise<Value> => {
    const next = last.then(work, work);
    last = next.catch(() => {});
    return next;
  };

  interface Loaded {
    readonly server: Server;
    readonly kit: SyncKit;
  }
  let loaded: Loaded | null = null;
  let loading: Promise<Loaded> | null = null;
  let unwatch: () => void = () => {};
  /** True from when the server's side loads until it is first looked at. What it holds then is what it kept from before, not news of a change under way. */
  let fresh = false;
  /** Each half is loaded once. A half that arrived is kept when the other didn't: a second server's side would not see the session the first one holds. */
  const once = <Value>(ask: () => Promise<Value>): (() => Promise<Value>) => {
    let asked: Promise<Value> | null = null;
    return () =>
      (asked ??= ask().catch((error: unknown) => {
        asked = null;
        throw error;
      }));
  };
  const [serverOnce, syncOnce] = [once(options.server), once(options.sync)];
  const load = (): Promise<Loaded> => {
    loading ??= Promise.all([serverOnce(), syncOnce()]).then(
      ([server, kit]) => {
        loaded = { server, kit };
        fresh = true;
        // What it says is read when the news is acted on, since more may have happened by then.
        if (!stopped) unwatch = server.identity.watch(() => void inTurn(() => settle()));
        return loaded;
      },
      (error: unknown) => {
        // The code didn't arrive. The next ask tries again.
        loading = null;
        throw error;
      },
    );
    return loading;
  };

  /** Ends the sync that is running, if one is. */
  const quit = () => {
    turn += 1;
    if (!run) return;
    run.sync.stop();
    run.off();
    run = null;
  };

  /**
   * Ends the sync that is running, and waits for a request it had on its way. A push that
   * lands after its account's events were deleted would put them back.
   */
  const quitAndWait = async () => {
    // Asked before the stop: after it, sync answers at once. This one answers when the step under way is over.
    const settled = run ? run.sync.now() : Promise.resolve();
    quit();
    await settled;
  };

  const start = ({ server, kit }: Loaded, account: string) => {
    quit();
    const sync = kit.start(account, server.remote(account));
    const mine: Run = { account, sync, synced: false, deciding: false, off: () => {} };
    run = mine;
    waiting = null;
    const changed = () => {
      if (run !== mine) return;
      if (sync.problem() !== 'other-account' || joined.has(account)) return tell();
      // A device with nothing saved has nothing to add to the wrong account, so there is nothing to ask. Looked at
      // in its turn, and once: by then the learner may have played something, or signed out.
      joined.add(account);
      mine.deciding = true;
      void inTurn(async () => {
        // Joining starts sync again, and this run with it. Until then it stays undecided, so the question never shows for a moment.
        if (run === mine && who === account && options.store.carried().length === 0) return join();
        mine.deciding = false;
        tell();
      });
    };
    mine.off = sync.subscribe(changed);
    void sync.now().then(() => {
      mine.synced = true;
      changed();
    });
    changed();
  };

  /**
   * Starts sync for `who`, once the server has said in this page that the account is still
   * there. A device left signed in to an account deleted elsewhere would otherwise send its
   * events to an account nobody can reach.
   */
  const begin = async () => {
    if (who === null || stopped || deleting) return;
    turn += 1;
    const mine = turn;
    begun = mine;
    try {
      let got: Loaded;
      try {
        got = await load();
      } catch {
        if (mine === turn) waiting = 'offline';
        return;
      }
      if (mine !== turn) return;
      // The hint was written by an earlier visit. The server's own word is newer.
      const current = got.server.identity.current();
      if (current !== who) return void inTurn(() => settle());
      let there: boolean;
      try {
        there = await got.server.identity.confirm();
      } catch (error) {
        if (mine === turn) waiting = whyOf(error) === 'offline' ? 'offline' : 'trouble';
        return;
      }
      if (mine !== turn) return;
      if (!there) return void inTurn(() => settle('gone'));
      start(got, who);
    } finally {
      if (begun === mine) begun = -1;
      tell();
    }
  };

  /** Someone else is signed in than a moment ago. Sync for anyone before them ends, and sync for them is on its way. */
  const adopt = (account: string) => {
    quit();
    joined.clear();
    who = account;
    waiting = null;
    keep(account);
    tell();
    void begin();
  };

  const readHint = (): string | null => {
    try {
      return hint.read();
    } catch {
      return null;
    }
  };

  /**
   * Nobody is signed in here any more: sync stops, and what it kept for the account is forgotten. Progress stays.
   * With `clear` the hint goes too, while it still names them: another tab may have signed somebody in since, and then the hint is theirs.
   */
  const leave = async (clear: boolean) => {
    const was = who;
    quit();
    joined.clear();
    who = null;
    waiting = null;
    if (clear && was !== null && readHint() === was) keep(null);
    tell();
    if (was !== null) await options.forget(was).catch(() => {});
  };

  /**
   * Looks at who is signed in after news of it from outside: from the server's side, or from another tab's hint. `gone` is
   * the news that the account signed in is no more.
   *
   * There are two records, the hint and the session the server's side keeps, and another tab changes both, one a moment
   * before the other. So a learner is signed in here only while both name them. Either one saying otherwise ends it,
   * and nobody new is taken up until both agree.
   */
  const settle = async (news?: 'gone') => {
    if (stopped) return;
    const current = news === 'gone' ? null : loaded ? loaded.server.identity.current() : undefined;
    const first = fresh && loaded !== null;
    if (loaded) fresh = false;
    if (who !== null) {
      if (readHint() === who && (current === undefined || current === who)) {
        if (!run && !beginning()) void begin();
        return;
      }
      // Ended by the server's side, and then the hint goes with it. Or by another tab, which has written the hint already.
      await leave(current === null);
    }
    // A sign-in under way in this tab takes it from here.
    if (signing) return;
    const hinted = readHint();
    // With the server's side not loaded yet, the hint is taken at its word. `begin` loads it and looks.
    if (hinted !== null && (current === undefined || current === hinted)) return adopt(hinted);
    if (!first || current === undefined || current === hinted) return;
    // Found as the server's side loads: a hint with no session behind it, or a session with no hint, which a sign-out
    // couldn't reach. Neither is a learner signed in, and both end here.
    if (hinted !== null) keep(null);
    if (current !== null) await loaded?.server.identity.signOut().catch(() => {});
  };

  const join = async () => {
    if (who === null || !loaded || stopped) return;
    try {
      await device.write(who);
    } catch {
      // Sync reads the same key before every step, and says it failed.
    }
    if (!stopped) start(loaded, who);
  };

  const signIn = (): Promise<AccountResult> => {
    if (who !== null) return Promise.resolve(OK);
    if (signing) return Promise.resolve({ ok: false, why: 'failed' });
    signing = true;
    tell();
    // With the code already here, the way in opens inside this tap. A browser opens a sign-in window from nowhere else.
    const entering = loaded ? loaded.server.identity.signIn() : load().then(({ server }) => server.identity.signIn());
    entering.catch(() => {});
    return inTurn(async (): Promise<AccountResult> => {
      try {
        const account = await entering;
        signing = false;
        adopt(account);
        return OK;
      } catch (error) {
        signing = false;
        tell();
        // Whatever the server's side now holds is looked at again, since news that came during the try was set aside.
        if (loaded) await settle();
        return { ok: false, why: whyOf(error) };
      }
    });
  };

  const signOut = (): Promise<void> =>
    inTurn(async () => {
      const was = who;
      if (was === null) return;
      // Sync stops first, then what it kept goes, then the session.
      await leave(true);
      try {
        const { identity } = (await load()).server;
        // Only their session is ended. If somebody signed in the moment the state changed, the session is already theirs.
        if (identity.current() === was) await identity.signOut();
      } catch {
        // The session's code couldn't be loaded or wouldn't end it. With no hint, the next visit loads none of it, and the next sign-in ends it.
      }
    });

  const remove = (): Promise<AccountResult> => {
    if (who === null) return Promise.resolve({ ok: false, why: 'failed' });
    // As with signing in: inside the tap when the code is here.
    const asked = who;
    const proving = loaded ? loaded.server.identity.again(asked) : load().then(({ server }) => server.identity.again(asked));
    proving.catch(() => {});
    return inTurn(async (): Promise<AccountResult> => {
      const was = who;
      // Somebody else signed in between the tap and its turn. Their account is not the one the learner asked to delete.
      if (was === null || was !== asked) return { ok: false, why: 'failed' };
      let got: Loaded;
      try {
        await proving;
        got = await load();
      } catch (error) {
        // Nothing has changed, and sync never stopped.
        return { ok: false, why: whyOf(error) };
      }
      deleting = true;
      try {
        // One last sync, so this device holds everything the server does. If the delete fails partway, this device is what puts it back.
        if (run) await run.sync.now();
        // With the server out of reach that sync brought nothing, and the delete would not get through either.
        if (run ? run.sync.problem() === 'offline' : waiting === 'offline') return { ok: false, why: 'offline' };
        // Then this tab's sync stops, and a request it had on its way is waited for. Another tab's stops when it sees the hint gone.
        await quitAndWait();
        keep(null);
        try {
          // No step of sync runs on this device meanwhile, so nothing another tab was sending lands after the events are gone,
          // and nothing it writes down comes after the forgetting.
          const erase = async () => {
            // Forgotten first: if the delete is left half done, the next sync puts back on the server whatever was taken off it.
            await options.forget(was).catch(() => {});
            await got.server.erase(was);
            await got.server.identity.remove(was);
          };
          await (got.kit.alone ? got.kit.alone(erase) : erase());
        } catch (error) {
          const why = whyOf(error);
          // A delete the server was slow to answer was given up on and may still land. Nothing goes on until it has, or sync would count as held what it is about to take.
          await settledOf(error);
          // Signed out, or somebody else signed in, from another tab while this ran. The account was not deleted, and this is no longer its device.
          if (got.server.identity.current() !== was) {
            await settle();
            return { ok: false, why };
          }
          // The answer to a delete can be lost on its way back. Only the server knows whether the account is still there.
          let there: boolean | null = null;
          try {
            there = await got.server.identity.confirm();
          } catch {
            // It can't be asked now.
          }
          if (there !== false) {
            // The account stands, so things go back to as they were. When that isn't known, sync waits until it is.
            keep(was);
            if (there) start(got, was);
            else waiting = 'offline';
            tell();
            return { ok: false, why };
          }
        }
        // The next account to sign in here meets a device that has joined nobody. A device that had joined some other account still has.
        const holder = await device.read().catch(() => null);
        if (holder === was) await device.clear().catch(() => {});
        await leave(true);
        return OK;
      } finally {
        deleting = false;
      }
    });
  };

  /** The page is back in front, or the network is. The server is asked whether the account still stands, then for what is new. */
  let checking = false;
  const woke = () => {
    if (who === null || stopped || checking || deleting) return;
    if (!run) {
      if (!beginning()) void begin();
      return;
    }
    const mine = turn;
    const { sync } = run;
    const identity = loaded?.server.identity;
    checking = true;
    void (async () => {
      try {
        // An answer about a session that has ended since, by a sign-out or another sign-in, says nothing of the one there now.
        if (identity && !(await identity.confirm())) return void (mine === turn && inTurn(() => settle('gone')));
      } catch {
        // It can't be asked. Sync will find the same.
      } finally {
        checking = false;
      }
      if (mine === turn) void sync.now();
    })();
  };

  const unwake = options.wake?.(woke) ?? (() => {});
  // Another tab signed in or out.
  const unhint = hint.watch?.(() => void inTurn(() => settle())) ?? (() => {});
  if (who !== null) void begin();

  return {
    state: () => state,
    prepare: () => void load().catch(() => {}),
    signIn,
    signOut,
    join() {
      // The yes is to the account asking now. If somebody else is signed in by its turn, it is no yes to them.
      const asked = who;
      return inTurn(() => (asked !== null && asked === who ? join() : Promise.resolve()));
    },
    remove,
    subscribe(changed) {
      listeners.add(changed);
      return () => void listeners.delete(changed);
    },
    stop() {
      stopped = true;
      quit();
      unwake();
      unhint();
      unwatch();
    },
  };
}
