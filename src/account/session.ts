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
import { lastingOf, together, troubleFrom, troubled } from './lasting';
import type { Trouble } from './lasting';
import type { Server, Standing } from './server';

/** The sync loop, once its code has loaded. */
export interface SyncKit {
  /** Starts sync for one account on this device's store. */
  start(account: string, remote: Remote, held?: true): Sync;
  /**
   * Runs `work` while no step of sync runs on this device, in this tab or another: it waits
   * for a step on its way to end, and holds the rest off until `work` is over. Rejects, with
   * `work` not run, when the lock doesn't come.
   */
  alone<Value>(work: () => Promise<Value>): Promise<Value>;
  /**
   * Runs `work` only while holding other tabs' steps off: `ran` once it is over, `busy` when the lock didn't come,
   * as while another tab is still at something, and `work` did not run.
   */
  behind(work: () => Promise<void>): Promise<'ran' | 'busy'>;
}

export interface AccountOptions {
  /** Saved progress. Settings sign-out asks the store to erase only after a confirmed final save. */
  readonly store: Pick<Store, 'carried' | 'problem' | 'settled' | 'merge' | 'erase'>;
  /** Loads the server's side. Asked for only when a learner signs in, or signed in on an earlier visit. */
  readonly server: () => Promise<Server>;
  /** Loads the sync loop, the same way. */
  readonly sync: () => Promise<SyncKit>;
  /** Forgets what sync kept of the server for one account. */
  readonly forget: (account: string) => Promise<void>;
  /** Which account this device's progress has joined, and a way to forget it, which forgets only the account it is handed. `watch` hears another tab change it. */
  readonly device: SyncDevice & { clear(account: string): Promise<void>; watch?(changed: () => void): () => void };
  /**
   * The ID of the account signed in on this device, kept where reading it loads nothing. It
   * is how a visit knows to load the server's code, and how a visit by a learner who never
   * signed in knows not to. `watch` hears another tab change it.
   */
  readonly hint: { read(): string | null; write(account: string | null): void; watch?(changed: () => void): () => void };
  /**
   * Where a sign-out that could not be finished is written down: the account whose session may still be in the browser's
   * storage, because the code that ends it would not load. It is finished the next time that code loads. Left out, nothing is kept.
   */
  readonly owed?: { read(): string | null; write(account: string | null): void };
  /**
   * Where a delete writes down what it has done that can't be taken back, so a delete that stops partway, or a page
   * that opens after one was cut short, knows how far it got. Left out, it is kept for the page alone.
   */
  readonly halt?: { read(): string | null; write(text: string | null): void };
  /** Calls `again` when the page comes back to the front and when the network returns. Returns a function that stops it. */
  readonly wake?: (again: () => void) => () => void;
  /**
   * Loads the page again. It is called when another tab has signed somebody in, signed out, or begun or ended a
   * delete: this page stops, and starts over from what is saved, in place of following the change while it runs.
   * Left out, the account only stops.
   */
  readonly reload?: () => void;
  /**
   * Where the days a save went wrong are kept, and what day it is. Left out, no failure is
   * ever said to have lasted. `lasting.ts` has the rule.
   */
  readonly trouble?: { read(): string | null; write(text: string | null): void; today(): string };
}

/** One run of sync, for one account. */
interface Run {
  readonly account: string;
  readonly sync: Sync;
  /** True while the server is being asked about a refusal of this run's sync. One look at a time, and as many as there are refusals. */
  looking: boolean;
  /** Looks into a refusal, when sync says it was refused. */
  look: () => void;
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

/**
 * What a delete of `account` did before it stopped. `marked`: the account was marked on the server as being deleted,
 * and from there it can only be finished deleting. `asked`: the server was asked to remove the account, and only then
 * can its word that there is no such user mean this delete went through. `left`: nobody is signed in, and a delete of
 * the account was not finished.
 */
interface Halt {
  readonly account: string;
  readonly marked?: true;
  readonly asked?: true;
  readonly left?: true;
}
const haltFrom = (text: string | null): Halt | null => {
  try {
    const read: unknown = text === null ? null : JSON.parse(text);
    if (typeof read !== 'object' || read === null || !('account' in read) || typeof read.account !== 'string') return null;
    const has = (key: string) => key in read && (read as Record<string, unknown>)[key] === true;
    return { account: read.account, ...(has('marked') ? { marked: true } : {}), ...(has('asked') ? { asked: true } : {}), ...(has('left') ? { left: true } : {}) };
  } catch {
    return null;
  }
};

/**
 * What the hint holds while a sign-in is under way in some tab: no account, and not nothing.
 * A page that opens on it has nobody signed in and ends no session, since who is signed in
 * is about to change and the session may be ahead of the hint.
 */
export const HINT_CHANGING = '~';
/**
 * The mark of a delete under way: the same sign, and then the account being deleted. A sign-in's mark names nobody,
 * since nobody is signed in yet. A delete's names its account, so a page that opens on it knows whose delete was cut
 * short, comes back as that account, and looks at how far the delete got. No account's ID starts with the sign.
 */
export const deleting = (account: string): string => `${HINT_CHANGING}${account}`;
/** True for either mark. */
const changing = (value: string | null): boolean => value !== null && value.startsWith(HINT_CHANGING);
/** The account a delete's mark names, or `null` for anything else. */
const deletedIn = (value: string | null): string | null => (value !== null && value.length > HINT_CHANGING.length && value.startsWith(HINT_CHANGING) ? value.slice(HINT_CHANGING.length) : null);

export function createAccount(options: AccountOptions): Account & { stop(): void } {
  const { hint, device } = options;

  /**
   * The hint, as this tab reads it. When a write to it fails, as with storage full or blocked, the tab goes by what it
   * meant to write, so a sign-in still holds for the visit.
   */
  let unwritten: { readonly value: string | null } | null = null;
  const readHint = (): string | null => {
    if (unwritten) return unwritten.value;
    try {
      return hint.read();
    } catch {
      return null;
    }
  };
  const keep = (account: string | null) => {
    // What this page writes is what it goes by.
    seen = account;
    try {
      hint.write(account);
      unwritten = null;
    } catch {
      // Not kept, the next visit starts signed out.
      unwritten = { value: account };
    }
  };
  /** Clears the hint only while it still names `account`. Another tab may have signed somebody in since, and then the hint is theirs. */
  const unkeep = (account: string) => {
    if (readHint() === account) keep(null);
  };

  /**
   * What a page that opens on `value` starts as: the account it names, an account whose delete is to be looked at, or
   * nobody. A sign-in's mark names nobody, so a page with nobody signed in is the same page before and after it.
   */
  const startsAs = (value: string | null): string => (value === null || value === HINT_CHANGING ? '' : value);
  /** The hint as this page last went by it: what it opened on, what it wrote, or what it heard and had no need to start over for. */
  let seen: string | null = readHint();

  /** The account whose sign-out is owed, or `null`. Storage that can't be read owes nothing it can say. */
  const owedNow = (): string | null => {
    try {
      return options.owed?.read() ?? null;
    } catch {
      return null;
    }
  };
  const owe = (account: string | null) => {
    try {
      options.owed?.write(account);
    } catch {
      // Not kept. The session is still ended at the first look after the server's side next loads.
    }
  };

  /** What a delete wrote down before it stopped. What storage wouldn't take, or has nowhere to keep, is in the page alone. */
  let unhalted: { readonly value: Halt | null } | null = null;
  const haltNow = (): Halt | null => {
    if (unhalted || !options.halt) return unhalted?.value ?? null;
    try {
      return haltFrom(options.halt.read());
    } catch {
      return null;
    }
  };
  const halt = (next: Halt | null) => {
    try {
      if (!options.halt) throw new Error('kept in the page');
      options.halt.write(next === null ? null : JSON.stringify(next));
      unhalted = null;
    } catch {
      unhalted = { value: next };
    }
  };
  /** Forgets what a delete of `account` wrote down. Another account's is left alone. */
  const unhalt = (account: string) => {
    if (haltNow()?.account === account) halt(null);
  };
  /** True when a delete on this device asked the server to remove `account`, on this try or an earlier one. */
  const askedFor = (account: string): boolean => haltNow()?.account === account && haltNow()?.asked === true;
  /**
   * Writes down that `account` is marked as being deleted, which stays true for as long as the account stands. What an
   * earlier try wrote is kept with it: once this device asked for the account to be removed, it did, whatever a later try got to.
   */
  const noteMarked = (account: string, more: { readonly asked?: boolean; readonly left?: boolean } = {}) => {
    const asked = more.asked === true || askedFor(account);
    halt({ account, marked: true, ...(asked ? { asked: true } : {}), ...(more.left ? { left: true } : {}) });
  };
  /**
   * Nobody is signed in to `account` here any more, and nobody here asked for that. When the account is marked as being
   * deleted, its delete didn't finish, and the signed-out page says so until a sign-in.
   */
  const parted = (account: string) => {
    const did = haltNow();
    if (did?.account === account && did.marked && !did.left) noteMarked(account, { left: true });
  };

  /**
   * The account whose delete was under way when this page found its mark: at opening, cut short by a page that closed, or
   * still running in another tab. Until this page has looked at how it ended, it is signed in as that account and starts
   * nothing for it. A learner is never shown a signed-out page for an account that still exists.
   */
  let unfinished: string | null = deletedIn(readHint());
  // A learner who signed out while that delete couldn't be looked at is signed out. The sign-out is finished first, and it takes the mark with it.
  if (unfinished !== null && owedNow() === unfinished) unfinished = null;
  /** Who the hint named when this page opened. A hint from before the page is the one that can be stale. */
  const startupHint = unfinished ?? (changing(readHint()) ? null : readHint());
  /** The account signed in, as far as this page knows. */
  let who: string | null = startupHint;
  // The hint names somebody plainly, so they are signed in, and no sign-out is owed: one written down while a delete that then
  // failed held the session is over. Left there, it would take a later delete's mark for a learner who had signed out.
  if (who !== null && unfinished === null && owedNow() !== null) owe(null);
  let signing = false;
  let run: Run | null = null;
  /** Why sync hasn't started for `who`, when it has a reason: the server couldn't be loaded or asked. */
  let waiting: Exclude<AccountSync, 'starting' | 'ok' | 'asking' | 'leaving'> | null = null;
  /**
   * The account signed in here that is marked on the server as being deleted. A delete of it did not finish, on this
   * device or another, and from the mark on it can only be finished. Nothing syncs for it meanwhile.
   *
   * A page that opens on an account written down as marked says so from its first moment. The mark is never taken away,
   * so it is true for as long as the account stands, and the server is still asked whether it does. A page that loads
   * again on You is then never drawn as any other signed-in page first, and one that can't reach the server still says
   * what is true. That holds for a page that came back as the account on a delete's mark too, before it has looked.
   */
  let leaving: string | null = who !== null && haltNow()?.account === who && haltNow()?.marked === true ? who : null;
  /** Goes up whenever sync stops or the account changes, so a step that waited can tell it is out of date. */
  let turn = 0;
  /** Goes up each time somebody is taken up or leaves. The same account signed in again is another session. */
  let session = 0;
  /** The turn a start toward sync was made in. It is still under way while that is the turn now. */
  let begun = -1;
  const beginning = () => begun === turn;
  /** Accounts a bare device was joined to since the last sign-in, so one that can't be joined is tried once. */
  const joined = new Set<string>();
  /**
   * True while a sign-out or a delete is under way. Nothing starts sync meanwhile: what it sent would land after
   * the erase, or for a learner on their way out. A second delete does nothing.
   */
  let ending = false;
  let stopped = false;

  /** True when the device has nothing saved, and the store could read what is there. A store that couldn't may hold progress it can't show. */
  const bare = () => options.store.carried().length === 0 && options.store.problem() === null;

  const syncOf = (): AccountSync => {
    if (leaving !== null && leaving === who) return 'leaving';
    if (!run) return waiting ?? 'starting';
    const problem = run.sync.problem();
    if (problem === 'other-account') return run.deciding ? 'starting' : 'asking';
    if (problem === 'offline') return 'offline';
    if (problem !== null) return 'trouble';
    return run.synced ? 'ok' : 'starting';
  };
  /** The days a save went wrong, as this page last wrote them, and whether storage took them. Storage that is full is one way a save goes wrong, so it is when this matters. */
  let held: Trouble | null = null;
  let heldOnly = false;
  /** The days as they are kept now. Read each time, since another tab adds a day or forgets them all. What storage wouldn't take is in the page alone, and the page goes by that. */
  const trouble = (): Trouble | null => {
    let stored: Trouble | null;
    try {
      stored = options.trouble ? troubleFrom(options.trouble.read()) : null;
    } catch {
      return held;
    }
    if (!heldOnly) return stored;
    // Storage may take a write again, and another tab may have kept days since. Its days and this page's are one count.
    return held && stored ? together(held, stored) : held;
  };
  const keepTrouble = (next: Trouble | null) => {
    held = next;
    try {
      options.trouble?.write(next === null ? null : JSON.stringify(next));
      heldOnly = false;
    } catch {
      // Blocked or full. The page still holds it.
      heldOnly = true;
    }
  };
  /** Keeps today as a day the save went wrong, when that is how the run's sync stands. It forgets nothing: sync says nothing is wrong for a moment between a pull that worked and a push that won't. */
  const mark = () => {
    if (!options.trouble || !run) return;
    const problem = run.sync.problem();
    if (problem !== 'refused' && problem !== 'failed') return;
    const before = trouble();
    const next = troubled(before, run.account, problem, options.trouble.today());
    // What storage wouldn't take is tried again each time, so the days outlast the page once it will.
    if (heldOnly || next.days.length !== before?.days.length || next.kind !== before.kind || next.account !== before.account || next.days.at(-1) !== before.days.at(-1)) keepTrouble(next);
  };
  /** Forgets what is kept for an account that is signed out or deleted: what sync kept of the server, and the days its saves went wrong. Nothing with a deleted account's ID is left, and an account that comes back starts its count again. */
  const forget = (account: string): Promise<void> => {
    if (trouble()?.account === account || held?.account === account) keepTrouble(null);
    return options.forget(account);
  };
  /** Forgets the days, once a whole sync that was asked for has ended with nothing wrong: the pull and the push both went through. */
  const through = (sync: Sync) => {
    if (options.trouble && run?.sync === sync && sync.problem() === null && trouble() !== null) keepTrouble(null);
  };
  const stateNow = (): AccountState => {
    if (who === null) return signing ? { status: 'signing-in' } : { status: 'signed-out', ...(haltNow()?.left ? { undeleted: true } : {}) };
    const sync = syncOf();
    // Said only while sync still says so: the days stay kept through a day offline, and a screen is shown nothing then.
    const lasting = sync === 'trouble' ? lastingOf(trouble(), who) : null;
    return { status: 'signed-in', id: who, sync, ...(lasting ? { lasting } : {}) };
  };
  let state = stateNow();
  const listeners = new Set<() => void>();
  const tell = (force = false) => {
    const next = stateNow();
    const same =
      next.status === state.status &&
      (next.status !== 'signed-out' || (state.status === 'signed-out' && next.undeleted === state.undeleted)) &&
      (next.status !== 'signed-in' || (state.status === 'signed-in' && next.id === state.id && next.sync === state.sync && next.lasting?.days === state.lasting?.days && next.lasting?.kind === state.lasting?.kind));
    if (!force && same) return;
    state = next;
    for (const changed of [...listeners]) {
      try {
        changed();
      } catch {
        // A listener that throws stops nothing.
      }
    }
  };

  /** One change at a time: a sign-in, a sign-out, a join, a delete, or news from outside. Each waits for the one before. */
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
        if (!stopped) {
          // Only a signed-in learner can delete, so only they are told. A page that offers the button is not drawn again under a finger.
          if (server.identity.asks && state.status === 'signed-in') tell(true);
          // What it says is read when the news is acted on, since more may have happened by then.
          unwatch = server.identity.watch(() => void inTurn(() => settle()));
          // The first look, whether or not the server's side says anything by itself as it loads.
          void inTurn(() => settle('loaded'));
        }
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
    const mine: Run = { account, sync, looking: false, look: () => {}, synced: false, deciding: false, off: () => {} };
    run = mine;
    waiting = null;
    const began = { account, session };
    /**
     * The server refused this account's sync. From the moment a delete marks an account nothing is added to it, while
     * a device that is still signed in holds a token that is good for up to an hour. So this looks for the mark, each
     * time sync says it was refused, which it says of every refusal and not only the first. The mark is there, and a
     * delete on this device wrote it: the page shows the delete that didn't finish. It is there by another device's
     * doing, or the account is gone: this device is signed out, with its progress kept and nothing said.
     */
    const refusedNow = () => {
      if (mine.looking || sync.problem() !== 'refused' || server.identity.current() !== account) return;
      mine.looking = true;
      void (async () => {
        try {
          if (await server.marked(account)) {
            if (haltNow()?.account === account) return void inTurn(() => hold(account, began.session));
            return void inTurn(() => over('marked', began));
          }
          const standing = await server.identity.confirm();
          if (standing !== 'stands') void inTurn(() => over(standing, began));
        } catch {
          // It can't be asked. It is asked again at the next refusal, and when the page next comes back.
        } finally {
          mine.looking = false;
        }
      })();
    };
    mine.look = refusedNow;
    const changed = () => {
      if (run !== mine) return;
      mark();
      refusedNow();
      if (sync.problem() !== 'other-account' || joined.has(account)) return tell();
      // A device with nothing saved has nothing to add to the wrong account, so there is nothing to ask. Looked at
      // in its turn, and once: by then the learner may have played something, or signed out.
      joined.add(account);
      mine.deciding = true;
      void inTurn(async () => {
        // Joining starts sync again, and this run with it. Until then it stays undecided, so the question never shows for a moment.
        // The store settles first: what another tab saved may still be on its way into this tab's store, which looks empty until it is in.
        await options.store.settled();
        if (run === mine && who === account && bare()) return join();
        mine.deciding = false;
        tell();
      });
    };
    mine.off = sync.subscribe(changed);
    void sync.now().then(() => {
      mine.synced = true;
      through(sync);
      changed();
    });
    changed();
  };

  /**
   * The account is marked on the server as being deleted, and somebody is signed in to it here. Sync stops and none
   * starts: the server takes nothing for it, and what the delete took off is not put back. The page says the delete
   * didn't finish, and from here the account can only be finished deleting. That it is marked is written down, so a
   * session that ends later, with nobody to ask, is still known for a delete that didn't finish.
   */
  const hold = (account: string, of: number) => {
    if (stopped || who !== account || session !== of || leaving === account) return Promise.resolve();
    quit();
    noteMarked(account);
    leaving = account;
    waiting = null;
    tell();
    return Promise.resolve();
  };

  /**
   * Starts sync for `who`, once the server has said in this page that the account is still
   * there. A device left signed in to an account deleted elsewhere would otherwise send its
   * events to an account nobody can reach.
   */
  const begin = async () => {
    if (who === null || stopped || ending) return;
    const account = who;
    const asked = { account, session };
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
      // The hint and the session disagree. `settle` says which of them stands.
      if (got.server.identity.current() !== account) return void inTurn(() => settle());
      let standing: Standing;
      try {
        standing = await got.server.identity.confirm();
      } catch (error) {
        if (mine === turn) waiting = whyOf(error) === 'offline' ? 'offline' : 'trouble';
        return;
      }
      // Gone, or only a session that is over: `over` tells them apart, and only the first is an account that is no more.
      if (standing !== 'stands') return void inTurn(() => over(standing, asked));
      if (mine !== turn) return;
      // A delete of the account that didn't finish, on this device or another, left it marked. A sign-in on any device lands
      // here: nothing syncs, and the page offers to finish. A delete of this device's own wrote that down, and then the server need not be asked.
      let marked = haltNow()?.account === account && haltNow()?.marked === true;
      if (!marked) {
        try {
          marked = await got.server.marked(account);
        } catch (error) {
          if (mine === turn) waiting = whyOf(error) === 'offline' ? 'offline' : 'trouble';
          return;
        }
      }
      if (mine !== turn || stopped || ending) return;
      if (marked) return void hold(account, asked.session);
      start(got, account);
    } finally {
      if (begun === mine) begun = -1;
      tell();
    }
  };

  /** Someone else is signed in than a moment ago. Sync for anyone before them ends, and sync for them is on its way. */
  const adopt = (account: string) => {
    quit();
    joined.clear();
    session += 1;
    who = account;
    waiting = null;
    leaving = null;
    tell();
    void begin();
  };

  /**
   * Nobody is signed in here any more: sync stops, and what it kept for the account is forgotten. Progress stays.
   * With `clear` the hint goes too, while it still names them.
   */
  const leave = async (clear: boolean) => {
    const was = who;
    quit();
    joined.clear();
    session += 1;
    who = null;
    waiting = null;
    leaving = null;
    if (clear && was !== null) unkeep(was);
    tell();
    if (was !== null) await forget(was).catch(() => {});
  };

  /**
   * Another tab wrote the hint, or may have: it signed somebody in, signed out, or began or ended a delete. This page
   * does not follow that while it runs. It stops, and the page loads again and starts from what is saved, as any page
   * opened then would. Nothing is lost by it: what was played is saved as it is played.
   *
   * A change that leaves this page what it is asks for nothing: another tab's sign-in under way, with nobody signed in
   * here, is one. While this page is itself signing in, signing out, or deleting, the look waits until that is over.
   */
  const heard = () => {
    if (stopped) return;
    if (signing || ending || removing) return;
    // Another tab joined the device to an account, or took it from one. A page that is asking whether to join goes by the
    // old answer, and nothing else would tell it, so it starts over. A page that is syncing reads the record before every step.
    if (joinedElsewhere) {
      joinedElsewhere = false;
      if (who !== null && run?.sync.problem() === 'other-account') return startOver();
    }
    const now = readHint();
    if (now === seen) return;
    if (startsAs(now) === startsAs(seen)) return void (seen = now);
    startOver();
  };
  /** True once another tab has changed which account the device's progress has joined, until this page has acted on it. */
  let joinedElsewhere = false;
  /** Stops this page's account and loads the page again. */
  const startOver = () => {
    stop();
    options.reload?.();
  };

  /**
   * A session ended that nobody here asked to end, and the server has said how. It is said of one session of one account:
   * if somebody else is signed in by now, or the same learner signed in again, it says nothing of them.
   *
   * `gone`: the server says there is no such user. Only that is an account that is gone. Nothing of it stays written
   * down, and when a delete on this device had asked the server to remove it, this is the answer that was lost: the
   * delete went through, and the device is nobody's, as after one that ran to its end.
   *
   * `ended`: the session is over, and the account may well stand: a token that ran out, or an account shut out. The
   * device stays theirs, so another account that signs in here is asked before it takes this progress. When the account
   * is marked as being deleted, the signed-out page says the delete didn't finish.
   *
   * `marked`: the account stands, marked by a delete on another device. This device is signed out with its progress
   * kept and nothing said, and its session is ended too: nothing else would end it before its token runs out.
   */
  const over = async (how: Exclude<Standing, 'stands'> | 'marked', about: { readonly account: string; readonly session: number }) => {
    if (stopped) return;
    const theirs = who === about.account && session === about.session;
    // The session's own news of its end can come first and sign them out. With anybody signed in by now, this is not about them.
    if (!theirs && who !== null) return;
    if (how === 'marked') {
      if (!theirs) return;
      await leave(true);
      /** True while still nobody is signed in: the hint is empty, and no sign-in has begun. */
      const nobody = () => who === null && !signing && readHint() === null;
      try {
        const identity = loaded?.server.identity;
        if (identity?.current() === about.account && nobody()) await identity.signOut();
      } catch {
        // The session wouldn't end. It is written down as owed, and ended the next time the page comes back.
        if (nobody()) owe(about.account);
      }
      return;
    }
    if (how === 'gone') {
      const asked = askedFor(about.account);
      if (theirs) {
        if (asked) await device.clear(about.account).catch(() => {});
        unhalt(about.account);
        await leave(true);
        return;
      }
      // Signed out already, perhaps saying a delete didn't finish. It did, or the account went some other way, and the page says nothing of it now.
      unhalt(about.account);
      unkeep(about.account);
      tell();
      if (asked) await device.clear(about.account).catch(() => {});
      return;
    }
    parted(about.account);
    if (theirs) return void (await leave(true));
    unkeep(about.account);
    tell();
  };

  /**
   * Looks at who is signed in after news of it from the server's side. `loaded` is the first look after the server's
   * side loads.
   *
   * There are two records, the hint and the session the server's side keeps. A learner is signed in here only while
   * both name them, and either one saying otherwise stops sync for them. Nobody is taken up here: a sign-in in this
   * page takes its own learner up, and one in another tab writes the hint, which starts this page over (`heard`).
   *
   * The hint is written only by the tab that acted: a sign-in writes it, and a sign-out or a delete clears it. The one
   * hint a page clears on its own is the one it opened with, when the server's side loads and has no such session: a
   * hint left by a visit long over.
   */
  const settle = async (news?: 'loaded') => {
    if (stopped) return;
    // A delete that has not been looked at: nothing starts or stops for the account until it has been.
    if (who !== null && unfinished === who) return;
    const current = loaded ? loaded.server.identity.current() : undefined;
    if (who !== null) {
      if (readHint() === who && (current === undefined || current === who)) {
        // Nothing starts for an account that is marked as being deleted.
        if (!run && !beginning() && leaving !== who) void begin();
        return;
      }
      if (current === null) {
        // The server's side dropped their session as it loaded, on the server's word that there is no such user. That is an account that is gone.
        if (loaded?.server.identity.goneAtStart?.() === who) return over('gone', { account: who, session });
        // The session is over with no word of why, and nobody to ask. It is not taken for an account that is gone.
        parted(who);
      }
      await leave(news === 'loaded' && who === startupHint && current !== who);
    }
    if (signing || stopped) return;
    // The hint and the session agree on somebody, and this page has nobody: it stopped for them on news that was a moment
    // behind. It takes nobody up while it runs, so it starts over, and the page that loads is theirs.
    const hinted = readHint();
    if (who === null && current && hinted === current) return startOver();
    // A session with no hint, found as the server's side loads: one a sign-out couldn't reach. It ends here, and is never taken up.
    // Under a mark it is left alone: a sign-in or a delete may be under way in another tab, and the session is that tab's.
    if (news === 'loaded' && hinted === null && current) await loaded?.server.identity.signOut().catch(() => {});
  };

  /**
   * Finishes a sign-out that couldn't be finished when it was asked for: the code that ends the session had not loaded,
   * or wouldn't end it. Nobody is signed in on this device meanwhile, since the hint went at once and the hint is what
   * says who is. What is left is the session's own record in the browser's storage, and this ends it: as the page opens,
   * and each time the page comes back or the network does, until it is done.
   */
  const settleOwed = async () => {
    const account = owedNow();
    if (account === null || stopped || signing || ending) return;
    /** Nobody is signed in by the hint: it is empty, or holds the mark of that account's own delete, which names nobody signed in. */
    const nobody = () => readHint() === null || readHint() === deleting(account);
    // Somebody is signed in again, by a real sign-in here or in another tab. That session is a new one, and nothing is owed.
    if (who !== null || !nobody()) return owe(null);
    try {
      const got = await load();
      const { identity } = got.server;
      // Only that learner's session, and only while still nobody is signed in: the code may have taken a while to load.
      const end = async () => {
        if (identity.current() === account && nobody() && who === null && !signing) await identity.signOut();
      };
      // Under a delete's mark the session is ended only behind the lock the delete holds, so a delete still running in another tab is never cut off. Until the lock comes, it stays owed.
      if (readHint() !== deleting(account)) await end();
      else if ((await got.kit.behind(end)) !== 'ran') return;
      if (identity.current() !== account) {
        owe(null);
        // With their session ended, a delete of theirs that was cut short has nobody to come back as.
        if (readHint() === deleting(account)) keep(null);
      }
    } catch {
      // Still owed.
    }
  };

  /**
   * Looks at how far a delete got, for an account this page came back as on finding the delete's mark. It looks alone on
   * the device, holding the lock the delete held, so a delete still running in another tab is over first. If the lock
   * doesn't come, that tab is still at it and will say how it ended. Then the server is asked whether the account stands.
   * It does, and the delete never marked it: things go back to as they were. It does, and it is marked: the page says
   * the delete didn't finish, and nothing syncs. There is no
   * session for it here any more: the mark goes and nobody is signed in. The delete counts as finished, and the device
   * as nobody's, only when the server says there is no such user and the delete had asked for the account to be removed.
   * A session that ended any other way is a delete that didn't finish, and the page says so. While the server can't be
   * asked, or the lock doesn't come, the page stays as it is and looks again when it comes back. Resolves `true` for a
   * delete that had finished.
   */
  const resume = async (): Promise<boolean> => {
    const was = unfinished;
    if (was === null || who !== was || stopped || ending) return false;
    const mark = deleting(was);
    if (readHint() !== mark) {
      heard();
      return false;
    }
    let got: Loaded;
    try {
      got = await load();
    } catch {
      waiting = 'offline';
      tell();
      return false;
    }
    if (stopped || unfinished !== was) return false;
    /** True while the delete is still this page's to look at: the mark is there, and nobody else has been taken up or signed in. */
    const still = () => !stopped && unfinished === was && who === was && readHint() === mark;
    let found: 'moved' | 'out' | 'marked' | Standing = 'moved';
    const look = async () => {
      if (!still()) return;
      const { identity } = got.server;
      // No session for them on this device: the delete reached the account itself, or they were signed out. Either way nobody is signed in here.
      // When the server's side dropped the session as it loaded, on the server's word that there is no such user, the account is gone.
      if (identity.current() !== was) return void (found = identity.goneAtStart?.() === was ? 'gone' : 'out');
      const standing = await identity.confirm();
      // The account stands. Whether the delete got as far as marking it is the server's to say, unless the delete wrote that down itself.
      const marked = standing === 'stands' && ((haltNow()?.account === was && haltNow()?.marked === true) || (await got.server.marked(was)));
      // The answers took a moment, and another tab may have signed out or signed somebody else in meanwhile. Then they say nothing of them.
      if (!still() || (standing === 'stands' && identity.current() !== was)) return;
      found = marked ? 'marked' : standing;
    };
    let held: 'ran' | 'busy';
    try {
      held = await got.kit.behind(look);
    } catch (error) {
      // The server couldn't be asked. Nothing is known yet.
      if (whyOf(error) === 'offline') waiting = 'offline';
      tell();
      return false;
    }
    if (stopped || unfinished !== was) return false;
    // Another tab is still at the delete, and will say how it ended.
    if (held === 'busy') {
      tell();
      return false;
    }
    // Another tab changed the hint or the session while this looked. The page starts over on what it wrote.
    if (found === 'moved' || !still()) {
      heard();
      return false;
    }
    unfinished = null;
    // The delete stopped before it marked the account, so nothing of the account was touched, and things are as they were.
    if (found === 'stands') {
      keep(was);
      unhalt(was);
      waiting = null;
      start(got, was);
      return false;
    }
    // It stopped after. The account can only be finished deleting, and the page says so.
    if (found === 'marked') {
      keep(was);
      waiting = null;
      await hold(was, session);
      return false;
    }
    const did = haltNow()?.account === was ? haltNow() : null;
    // The server says there is no such user, and that delete had asked for it: it went through. The device is nobody's, as after a delete that ran to its end.
    const finished = found === 'gone' && did?.asked === true;
    if (finished) await device.clear(was).catch(() => {});
    // The session ended some other way, and the account may well stand. The device stays theirs, and the page says the delete didn't finish,
    // with what the delete wrote down kept. So does a session that is no longer here, when the delete had marked the account, whether
    // or not it had asked for it to be removed: with nobody to ask, only the server's word says an account is gone.
    if (found === 'ended' || (found === 'out' && did?.marked)) halt({ account: was, ...(did?.marked ? { marked: true } : {}), ...(did?.asked ? { asked: true } : {}), left: true });
    else unhalt(was);
    if (readHint() === mark) keep(null);
    await leave(false);
    return finished;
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
    if (signing || stopped) return Promise.resolve({ ok: false, why: 'failed' });
    // A delete's mark meets a sign-in from here in one case only: a learner who signed out under it. Any other page that hears one, or
    // opens on one, comes back as that account, and somebody is signed in.
    signing = true;
    tell();
    // The session changes a moment before this tab can write whose it is. Until then the hint says so, and no other tab takes the session for one left behind.
    const before = readHint();
    keep(HINT_CHANGING);
    // With the code already here, the way in opens inside this tap. A browser opens a sign-in window from nowhere else.
    const entering = loaded ? loaded.server.identity.signIn() : load().then(({ server }) => server.identity.signIn());
    entering.catch(() => {});
    return inTurn(async (): Promise<AccountResult> => {
      try {
        const account = await entering;
        signing = false;
        if (stopped) {
          if (readHint() === HINT_CHANGING) keep(before);
          return { ok: false, why: 'failed' };
        }
        // Another tab signed somebody else in while this one was at it, and the session is theirs now. So is the hint, which that tab writes.
        // The sign-in's mark is left as it is: that tab's own sign-in is between its session and its hint, and a page that
        // loaded on an empty hint just then would take its session for one left behind, and end it.
        if (loaded && loaded.server.identity.current() !== account) {
          tell();
          return { ok: false, why: 'failed' };
        }
        // The tab that signs somebody in is the one that writes the hint.
        keep(account);
        // A session made by a real sign-in took the place of any that was left behind.
        owe(null);
        // What a delete that stopped left to say to a signed-out learner is over. That their account is marked is kept, so the page knows it without asking.
        const note = haltNow();
        if (note?.marked && note.account === account) noteMarked(account);
        else halt(null);
        adopt(account);
        return OK;
      } catch (error) {
        signing = false;
        // Nothing changed, so the hint goes back to what it was, unless another tab has written it since. A sign-in's mark that
        // was there before was no live one, or no sign-in would have started, so it is cleared: it was left by a tab that died.
        // A delete's mark is put back. A learner who signed out under it could start this sign-in, and the delete it names may
        // still be running in another tab, which goes by the mark when it ends.
        if (readHint() === HINT_CHANGING) keep(before === HINT_CHANGING ? null : before);
        tell();
        // Whatever the server's side now holds is looked at again, since news that came during the try was set aside.
        if (loaded) await settle();
        return { ok: false, why: whyOf(error) };
      } finally {
        // What another tab wrote meanwhile was set aside too.
        heard();
      }
    });
  };

  const eraseAndSignOut = async (): Promise<AccountResult> => {
    const was = who;
    if (was === null || stopped) return { ok: false, why: 'failed' };
    // This progress has not joined the account. Leaving must keep it, as ASK_NO does.
    if (run?.sync.problem() === 'other-account' || leaving === was || unfinished !== null) return { ok: false, why: 'failed' };
    const last = run;
    if (!last || !last.synced) return { ok: false, why: waiting === 'offline' || !last ? 'offline' : 'failed' };
    ending = true;
    try {
      const got = await load();
      await quitAndWait();
      return await got.kit.alone(async () => {
        if (stopped || who !== was || readHint() !== was || got.server.identity.current() !== was) return { ok: false, why: 'failed' };
        let erased = false;
        for (let round = 0; round < 3; round++) {
          // The device lock holds sync off. Other tabs keep recording during the network save.
          const final = got.kit.start(was, got.server.remote(was), true);
          let missing = false;
          try {
            await final.now();
            const problem = final.problem();
            if (await got.server.marked(was)) {
              // Stopped first: while the sign-out runs, the last save must not write its memory back.
              final.stop();
              await over('marked', { account: was, session });
              return OK;
            }
            const same = () => !stopped && who === was && readHint() === was && got.server.identity.current() === was;
            if (!same() || problem !== null) throw new AccountError(problem === 'offline' ? 'offline' : 'failed');
            erased = await options.store.erase(() => {
              if (options.store.problem() !== null || !same()) return false;
              missing = !final.holds(options.store.carried());
              return !missing;
            });
          } finally { final.stop(); }
          if (erased) break;
          if (!missing) return { ok: false, why: 'failed' };
        }
        if (!erased) return { ok: false, why: 'failed' };
        await forget(was).catch(() => {});
        await device.clear(was).catch(() => {});
        unkeep(was);
        try {
          if (got.server.identity.current() === was && readHint() === null) await got.server.identity.signOut();
        } catch { if (readHint() === null) owe(was); }
        joined.clear();
        session += 1;
        who = null;
        waiting = null;
        return { ok: true, erased: true };
      });
    } catch (error) {
      return { ok: false, why: whyOf(error) };
    } finally {
      ending = false;
      if (who === was && loaded && !stopped) start(loaded, was);
      tell();
      heard();
    }
  };

  const signOut = async (): Promise<void> => {
    // A delete that has not been looked at is looked at first. If it still can't be, the sign-out goes ahead and leaves the mark, and the next visit finds no session under it.
    if (unfinished !== null) await resume();
    const was = who;
    if (was === null) return;
    /** True for a page that opened on the mark of their delete and still could not look at it. Only that page signs out under the mark. */
    const marked = unfinished === was;
    unfinished = null;
    ending = true;
    /** Nobody is signed in by the hint: it is empty, or holds that mark, which names nobody signed in. A mark another tab set meanwhile is that tab's, and the session with it. */
    const nobody = () => readHint() === null || (marked && readHint() === deleting(was));
    try {
      // Sync stops first, then what it kept goes, then the session.
      quit();
      await forget(was).catch(() => {});
      unkeep(was);
      // Signed out of an account whose delete didn't finish: the page says so until the next sign-in.
      const did = haltNow();
      if (leaving === was || (did?.account === was && did.marked)) noteMarked(was, { left: true });
      else unhalt(was);
      try {
        const got = await load();
        const { identity } = got.server;
        // Only their session, and only while nobody has signed in since: the code may have taken a while to load, and another tab may have signed the same learner in again.
        const end = async () => {
          if (identity.current() === was && nobody()) await identity.signOut();
        };
        // Under a delete's mark the session is ended only behind the lock the delete holds. A delete still running in another tab
        // is never cut off: the sign-out is owed, and finished when the lock is free.
        if (readHint() !== deleting(was)) await end();
        else if (!marked || (await got.kit.behind(end)) !== 'ran') throw new Error('The session is another tab\'s for now');
        // With their session ended, a delete of theirs that couldn't be looked at has nobody to come back as, and its mark goes.
        if (identity.current() !== was && marked && readHint() === deleting(was)) keep(null);
      } catch {
        // The session's code couldn't be loaded, as on a page that is offline, or wouldn't end it. The learner is signed out
        // here all the same: the hint is gone, and nothing acts as them. The session's own record is still in the browser's
        // storage, so the sign-out is written down as owed and finished the next time the code loads.
        if (nobody()) owe(was);
      }
      // The state changes last. Whatever hears of it, a tap on Sign in among them, starts after everything here is over.
      joined.clear();
      session += 1;
      who = null;
      waiting = null;
    } finally {
      ending = false;
      tell();
      // What another tab wrote meanwhile was set aside until this was over.
      heard();
    }
  };

  /** True from the tap that deletes until the delete is over, so a second tap does nothing. */
  let removing = false;
  const remove = (): Promise<AccountResult> => {
    // One delete at a time, and none while a sign-out is ending.
    if (who === null || ending || removing || stopped) return Promise.resolve({ ok: false, why: 'failed' });
    const was = who;
    removing = true;
    /**
     * An earlier delete of the account that has not been looked at is looked at first, and the way in is not shown for
     * it: that delete may have gone through, and then there is nobody to sign in again as. So this tap only looks. It had
     * gone through: the account is deleted, which is what was asked. Anything else, and the tap says the delete didn't go
     * through. The page then shows how things stand, and the next tap is a delete like any other.
     */
    const looking = unfinished !== null;
    // As with signing in: inside the tap when the code is here.
    const proving = looking ? Promise.resolve() : loaded ? loaded.server.identity.again(was) : load().then(({ server }) => server.identity.again(was));
    proving.catch(() => {});
    return inTurn(async (): Promise<AccountResult> => {
      try {
        if (looking) return (await resume()) ? OK : { ok: false, why: waiting === 'offline' ? 'offline' : 'failed' };
        // Somebody else signed in between the tap and its turn. Their account is not the one the learner asked to delete.
        if (who !== was) return { ok: false, why: 'failed' };
        let got: Loaded;
        try {
          // Sync may start while the learner signs in again. It is held off only from here on.
          await proving;
          got = await load();
        } catch (error) {
          const why = whyOf(error);
          // A learner who backed out of signing in again changed nothing, and sync never stopped.
          if (why === 'cancelled' || !loaded || who !== was) return { ok: false, why };
          /**
           * There may be no account to sign in to again: a delete that went through with its answer lost, or one that another
           * device finished. So the server is asked whether the account stands before the tap says it failed. It is gone, and
           * this device had asked for that: the delete went through. Gone some other way, or the session over: nobody is
           * signed in, and `over` says which. It stands, or can't be asked: nothing has changed.
           */
          const asked = { account: was, session };
          const done = askedFor(was);
          // The session is somebody else's, or over, by now. Its own news says what happened, and the server is not asked about another learner.
          if (loaded.server.identity.current() !== was) return { ok: false, why };
          let standing: Standing = 'stands';
          try {
            standing = await loaded.server.identity.confirm();
          } catch {
            // It can't be asked now.
          }
          if (standing === 'stands') return { ok: false, why };
          await over(standing, asked);
          return standing === 'gone' && done ? OK : { ok: false, why };
        }
        ending = true;
        const { identity } = got.server;
        /** True while the account is still this tab's to delete: no other tab has signed it out, or signed somebody else in. */
        const theirs = (hinted: string) => !stopped && identity.current() === was && readHint() === hinted;
        // When it is not, the delete stops where it is and says it failed. The page then starts over on what the other tab wrote.
        const elsewhere = (why: AccountFailure): AccountResult => ({ ok: false, why });
        if (!theirs(was)) return elsewhere('failed');
        /** True for an account that is marked already: a delete of it didn't finish, and this finishes it. Nothing syncs for it, so there is no last sync to wait for. */
        const finishing = leaving === was;
        if (!finishing) {
          // No sync has started for them in this page, so this device may not hold what the server does. Nothing is deleted until one has.
          const last = run;
          if (!last) return { ok: false, why: waiting === 'trouble' ? 'failed' : 'offline' };
          if (last.sync.problem() !== 'other-account') {
            // One last sync, so this device holds everything the server does. Progress stays on the device after a delete, and it is the only place it stays.
            await last.sync.now();
            // Out of reach, refused, or unable to save: that sync did not bring everything. The delete stops before anything is marked, and the account is untouched.
            const problem = last.sync.problem();
            if (problem === 'offline' || problem === 'failed' || problem === 'refused') return { ok: false, why: problem === 'offline' ? 'offline' : 'failed' };
          }
          if (!theirs(was)) return elsewhere('failed');
          // This tab's sync stops, and a request it had on its way is waited for.
          await quitAndWait();
          if (!theirs(was)) return elsewhere('failed');
        }
        // The hint says a delete is under way, so another tab starts over on it, with nothing running for the account. It says whose, so a
        // page that opens after this one was closed partway comes back as the account and looks at how far this got.
        const mark = deleting(was);
        keep(mark);
        /** True once the server was asked to remove the account, on this try or an earlier one. Until then nothing it says can mean a delete from here went through. */
        let asked = askedFor(was);
        /** How far marking the account got: not tried, tried with its answer not known, or done. From `yes` on there is no way back. */
        let marked = (finishing ? 'yes' : 'no') as 'no' | 'tried' | 'yes';
        try {
          // No step of sync runs on this device meanwhile, so nothing another tab was sending lands after the events are gone,
          // and nothing it writes down comes after the forgetting.
          const erase = async () => {
            try {
              // Apple is told first, while nothing has been taken away. What it is told with is good once and for five minutes, and the
              // last sync and the wait for the lock have already spent some of that. If it can't be told, the account stands with all it holds.
              await identity.revoke(was);
              // The account is marked as being deleted before anything is erased, so a device that is still signed in can put nothing
              // back, now or in the hour its token lasts. This is the point of no return: the mark is never taken away.
              if (marked === 'no') marked = 'tried';
              await got.server.mark(was);
              marked = 'yes';
              noteMarked(was);
              await forget(was).catch(() => {});
              await got.server.erase(was);
              asked = true;
              noteMarked(was, { asked });
              await identity.remove(was);
            } catch (error) {
              // A request the server was slow to answer was given up on and may still land. The device stays held until it has.
              await settledOf(error);
              throw error;
            }
          };
          await got.kit.alone(erase);
        } catch (error) {
          const why = whyOf(error);
          // Signed out, or somebody else signed in, from another tab while this ran. The account was not deleted, and this is no longer its device.
          // A page that is closing knows nothing of how this ended. The mark stays, and the next visit comes back as the account and looks.
          if (stopped) return { ok: false, why };
          if (!theirs(mark)) {
            if (readHint() === mark) keep(null);
            return elsewhere(why);
          }
          // The answer to a delete can be lost on its way back. Only the server knows whether the account is still there.
          let standing: Standing | null = null;
          try {
            standing = await identity.confirm();
          } catch {
            // It can't be asked now.
          }
          if (standing === 'stands' || standing === null) {
            // The answer to the mark can be lost the same way, and then the server is asked for it too.
            if (marked === 'tried') {
              try {
                marked = (await got.server.marked(was)) ? 'yes' : 'no';
              } catch {
                // Not known yet. Sync waits, and the page asks before it starts one.
              }
            }
            // Asked again: the answers took a moment, and another tab may have signed somebody in meanwhile. The hint is then theirs.
            if (stopped) return { ok: false, why };
            if (!theirs(mark)) {
              if (readHint() === mark) keep(null);
              return elsewhere(why);
            }
            keep(was);
            if (marked === 'yes') {
              // Marked, and not finished. There is no way back from the mark: the page says the delete didn't finish, and nothing syncs.
              noteMarked(was, { asked });
              await hold(was, session);
            } else if (marked === 'no' && standing) {
              // It stopped before the mark, so the account is untouched, and things go back to as they were.
              unhalt(was);
              start(got, was);
            } else waiting = 'offline';
            return { ok: false, why };
          }
          // Only the server's word that there is no such user, after this delete asked for just that, is a delete that went through.
          if (standing !== 'gone' || !asked) {
            // The session is over on this device, and this delete did not remove the account: a token that ran out, an account shut
            // out, or an account some other device deleted. A failed delete, said as one. Nobody is signed in, the mark has nobody
            // to come back as, and the device stays theirs, so another account that signs in here is asked before it takes this progress.
            if (stopped) return { ok: false, why };
            if (standing === 'ended' && marked === 'yes') noteMarked(was, { asked, left: true });
            else if (standing === 'ended') halt({ account: was, left: true });
            else unhalt(was);
            if (readHint() === mark) keep(null);
            await leave(false);
            return { ok: false, why };
          }
        }
        // The next account to sign in here meets a device that has joined nobody. A device that had joined some other account still has.
        await device.clear(was).catch(() => {});
        // The mark stays on the server: it is what keeps another device's hour-long token out of the place the account was.
        unhalt(was);
        if (readHint() === mark) keep(null);
        await leave(true);
        return OK;
      } finally {
        ending = false;
        removing = false;
        tell();
        // What another tab wrote meanwhile was set aside until this was over.
        heard();
        // A start toward sync that came due while this ran was held off. With the account still here, it goes ahead now.
        // Not for an account whose earlier delete still can't be looked at: nothing starts for it until it has been.
        if (who !== null && unfinished === null && leaving !== who && !run && !beginning() && !stopped) void begin();
      }
    });
  };

  /** The page is back in front, or the network is. The server is asked whether the account still stands, then for what is new. */
  let checking = -1;
  const woke = () => {
    if (stopped || ending) return;
    // A page the browser kept aside hears nothing of what other tabs write meanwhile. So the hint is looked at as the page comes back.
    heard();
    if (stopped) return;
    if (who === null) {
      // A sign-out still owed is tried again, whatever the hint holds.
      if (owedNow() !== null) void inTurn(() => settleOwed());
      return;
    }
    // A delete that has not been looked at is looked at now, and nothing else starts for the account until it has been.
    if (unfinished !== null) return void inTurn(() => resume());
    // A delete in another tab of this browser marked the account and stopped, and this page was kept aside and heard none of it.
    if (leaving !== who && haltNow()?.account === who && haltNow()?.marked) void hold(who, session);
    if (leaving === who) {
      // Nothing syncs for an account that is marked. The server is asked only whether it stands: another device may have finished the delete, or the session may be over.
      const asked = { account: who, session };
      // A page that knew of the mark from what a delete wrote down may not have the server's side yet.
      void load()
        .then(async ({ server }) => {
          // The session's own news of its end is on its way, or was missed. It says what happened, and there is nothing left to ask about.
          if (server.identity.current() !== asked.account) return void inTurn(() => settle());
          const standing = await server.identity.confirm();
          if (standing !== 'stands') void inTurn(() => over(standing, asked));
        })
        .catch(() => {});
      return;
    }
    if (!run) {
      if (!beginning()) void begin();
      return;
    }
    // A sync that is still refused is looked into again: the mark of a delete on another device may be why by now.
    run.look();
    // One question at a time for a session. One still out for a session that has ended holds nobody up.
    if (checking === turn) return;
    const mine = turn;
    const asked = { account: who, session };
    const { sync } = run;
    const identity = loaded?.server.identity;
    // The session's own news of its end is on its way. It says what happened, and there is nothing left to ask about.
    if (identity && identity.current() !== who) return void inTurn(() => settle());
    checking = mine;
    void (async () => {
      try {
        // The answer is about the session that asked, whoever is signed in by the time it comes. `over` acts on it for that session alone.
        const standing = identity ? await identity.confirm() : 'stands';
        if (standing !== 'stands') return void inTurn(() => over(standing, asked));
      } catch {
        // It can't be asked. Sync will find the same.
      } finally {
        if (checking === mine) checking = -1;
      }
      // A try that fails the way the last one did changes nothing sync says, so the day is marked here: a page left open over days counts each one.
      if (mine === turn) {
        void sync.now().then(() => {
          if (run?.sync !== sync) return;
          through(sync);
          mark();
          tell();
        });
      }
    })();
  };

  function stop() {
    stopped = true;
    quit();
    unwake();
    unhint();
    unjoin();
    unwatch();
  }
  const unwake = options.wake?.(woke) ?? (() => {});
  // Another tab signed in or out.
  const unhint =
    hint.watch?.(() => {
      // Another tab's write got through, so storage is working again, and what is there is newer than what this tab meant to write.
      unwritten = null;
      heard();
    }) ?? (() => {});
  const unjoin =
    device.watch?.(() => {
      joinedElsewhere = true;
      heard();
    }) ?? (() => {});
  if (who !== null) void (unfinished !== null ? inTurn(() => resume()) : begin());
  // A sign-out an earlier visit couldn't finish is finished first, with no page asking for the server's side.
  else if (owedNow() !== null) void inTurn(() => settleOwed());

  return {
    state: () => state,
    asksAgain: () => loaded?.server.identity.asks ?? false,
    prepare: () => void load().catch(() => {}),
    signIn,
    signOut: () => inTurn(signOut),
    signOutAndErase: () => inTurn(async () => {
      if (who === null || stopped) return { ok: false, why: 'failed' };
      if (run?.sync.problem() === 'other-account' || leaving === who || unfinished !== null) {
        await signOut();
        return OK;
      }
      return eraseAndSignOut();
    }),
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
    stop,
  };
}
