/**
 * Sync: the learner's events on the server, the same on every device signed in to one
 * account. It pulls what the server has that this device lacks and merges it through the
 * store, then pushes what this device has that the server lacks. Events never change, so
 * that union is all there is to it. CONTRACTS.md, "Sync", has the rules.
 */
import type { CarriedEvent, Store } from '../core/storage';
import { RemoteError } from './remote';
import type { Cursor, Remote, RemoteFailure } from './remote';

/** Where sync keeps what it knows of the server between visits, for one account. Losing it costs one full pull and nothing else. */
export interface SyncMemory {
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
}

/** Which account this device's saved progress has joined. One for the device, whoever is signed in. */
export interface SyncDevice {
  read(): Promise<string | null>;
  write(account: string): Promise<void>;
}

/** The one part of Web Locks sync uses. The browser's own lock manager fits. */
export interface SyncLocks {
  request<Result>(name: string, run: () => Promise<Result>): Promise<Result>;
}

/** The lock's name: one for the device, whatever the account, since every account's sync reads and writes the one store. */
export const SYNC_LOCK = 'ridgesong.sync';

/** The layout of what `SyncMemory` holds. A text in any other layout is read as nothing known. */
const MEMORY_VERSION = 1;

/** The most events one push sends. */
export const PUSH_BATCH = 400;
/** The most one push weighs, by `Remote.weigh`. */
export const PUSH_WEIGHT = 1_000_000;
/** The most entries one pull asks for. */
export const PULL_PAGE = 500;
/**
 * How long the server may take to show an entry after the moment it stamped on it, in
 * milliseconds. Two entries taken in at nearly one moment can show up out of order, so an
 * entry counts as settled, with nothing older still to come, only once it was read this long
 * after its stamp.
 */
export const SETTLE_MS = 60_000;
/**
 * How long a step waits to be given the lock, in ms. A wait this long means the lock is not
 * coming for now: another tab's step or delete is taking long, a tab was frozen while it held
 * it, or the browser lost track of it. The step is then skipped and its work is left to the
 * next one. It never goes ahead without the lock, since what it sent could land after a
 * delete that another tab finished holding it.
 */
export const LOCK_WAIT = 30_000;
/** How many refusals one push looks into before it gives up. Finding one refused event among 400 takes about nine. */
export const REFUSALS = 64;
/**
 * How long sync waits before retrying refused events or a pull whose save failed, in ms. A visit
 * can last for days in the app, and an event can be refused for a moment: its day comes, or
 * the sign-in ended for one push and was back before sync could tell.
 */
export const RETRY_MS = 60 * 60_000;

export interface SyncOptions {
  readonly store: Store;
  readonly remote: Remote;
  /** The account's ID. */
  readonly account: string;
  readonly memory: SyncMemory;
  readonly device: SyncDevice;
  /**
   * A clock in milliseconds. Sync reads only how much time went by between two pulls, so the
   * entry hands it one a changed device clock can't jump while the page is open:
   * `performance.timeOrigin + performance.now()`.
   */
  readonly now: () => number;
  /** Web Locks, or `null` where the browser has none. */
  readonly locks?: SyncLocks | null;
  /** How long a step waits to be given the lock before it is skipped, in ms. Left out, `LOCK_WAIT`. */
  readonly lockWait?: number;
  readonly pushBatch?: number;
  readonly pullPage?: number;
}

/**
 * Why sync isn't going through. `other-account`: this device's progress has joined another
 * account, and sync does nothing until the entry has asked the learner and written this
 * account to `SyncDevice`.
 */
export type SyncProblem = RemoteFailure | 'other-account';

export interface Sync {
  /** Pulls, then pushes. Resolves once that is done, or has failed. Never rejects. */
  now(): Promise<void>;
  /** True only when this run has confirmed the server holds every event handed in. */
  holds(events: readonly CarriedEvent[]): boolean;
  /** Why the last try didn't go through, or `null` when it did. */
  problem(): SyncProblem | null;
  /**
   * Calls `changed` when the problem changes, and again each time the server refuses a pull or a push while the
   * problem is `refused` as before: why the server refuses can change while what sync says of it does not, and whoever
   * listens looks into each one. Returns a function that stops it.
   */
  subscribe(changed: () => void): () => void;
  /** Ends sync. A request already on its way finishes, and nothing is merged, sent, or kept after it. */
  stop(): void;
}

interface Known {
  /** Every entry up to here is in the store, and the server will show none before it that it hasn't shown. A pull starts just after it. */
  settled: Cursor | null;
  /** The newest stamp any pull read, and the device's time when it was read. The server's clock was at least `t` then. */
  seen: { readonly t: number; readonly at: number } | null;
  /** The ID of every event this device knows the server holds: pulled from it and saved, or pushed and confirmed. */
  readonly sent: Set<string>;
  /** The ID of every event the server refused when it was sent alone. Left out of pushes, so the rest go, and sent again when a visit starts and each `RETRY_MS` after. */
  readonly refused: Set<string>;
}

function readMemory(text: string | null): Known | null {
  try {
    const value: unknown = text === null ? null : JSON.parse(text);
    if (typeof value !== 'object' || value === null || !('version' in value) || value.version !== MEMORY_VERSION) return null;
    const { settled, seen, sent, refused } = value as { settled?: unknown; seen?: unknown; sent?: unknown; refused?: unknown };
    const ids = (list: unknown): list is string[] => Array.isArray(list) && list.every((id) => typeof id === 'string');
    if ((settled !== null && typeof settled !== 'string') || !ids(sent) || !ids(refused)) return null;
    if (seen === null) return { settled, seen: null, sent: new Set(sent), refused: new Set(refused) };
    if (!Array.isArray(seen) || seen.length !== 2) return null;
    const [t, at]: unknown[] = seen;
    if (typeof t !== 'number' || typeof at !== 'number' || !Number.isFinite(t) || !Number.isFinite(at)) return null;
    return { settled, seen: { t, at }, sent: new Set(sent), refused: new Set(refused) };
  } catch {
    return null;
  }
}

const memoryText = (known: Known) => JSON.stringify({ version: MEMORY_VERSION, settled: known.settled, seen: known.seen ? [known.seen.t, known.seen.at] : null, sent: [...known.sent], refused: [...known.refused] });

/** Thrown inside a run that `stop` ended, to leave it where it stands. */
class Stopped extends Error {}

/** Thrown inside a step when the device is found to be another account's, or can't say whose it is. */
class Away extends Error {
  constructor(readonly other: boolean) {
    super('The device is not this account\'s');
  }
}

const failureOf = (error: unknown): RemoteFailure => (error instanceof RemoteError ? error.failure : 'failed');

/** Starts sync for one account: a pull and a push now, and a push after every change to the store. */
export function startSync(options: SyncOptions): Sync {
  const { store, remote, memory, device, account, now } = options;
  const locks = options.locks ?? null;
  const lockWait = options.lockWait ?? LOCK_WAIT;
  const pushBatch = options.pushBatch ?? PUSH_BATCH;
  const pullPage = options.pullPage ?? PULL_PAGE;
  const known: Known = { settled: null, seen: null, sent: new Set(), refused: new Set() };
  /** The last pull whose page could not be saved. Only this sync waits for storage to recover. */
  let blockedAt: number | null = null;
  /** Pulled but not saved in this sync. These IDs stay out of its pushes until a pull saves them. */
  const unsaved = new Set<string>();

  /** Why the last pull, and the last push, didn't go through. A push that worked says nothing about a pull that didn't. `lock`: the last step was not given the device's lock, and did nothing. */
  const failed: { lock: RemoteFailure | null; join: RemoteFailure | null; pull: RemoteFailure | null; push: RemoteFailure | null } = { lock: null, join: null, pull: null, push: null };
  let other = false;
  let stopped = false;
  let failure: SyncProblem | null = null;
  const listeners = new Set<() => void>();
  const tell = (again = false) => {
    const next = other ? 'other-account' : (failed.lock ?? failed.join ?? failed.pull ?? failed.push);
    if (stopped || (next === failure && !(again && next === 'refused'))) return;
    failure = next;
    for (const changed of [...listeners]) {
      if (stopped) return;
      try {
        changed();
      } catch {
        // A listener that throws stops nothing.
      }
    }
  };
  /** `again`: the server refused something in this step. It is told though sync said `refused` already. */
  const fail = (step: 'lock' | 'join' | 'pull' | 'push', next: RemoteFailure | null, again = false) => {
    failed[step] = next;
    tell(again);
  };

  const live = () => {
    if (stopped) throw new Stopped();
  };

  const remember = async () => {
    if (stopped) return;
    try {
      await memory.write(memoryText(known));
    } catch {
      // Forgotten, the next visit pulls everything again and sends what the server lacks.
    }
  };

  /**
   * Whether this device's progress may go to this account: it has joined none yet, and joins
   * this one now, or it joined this one before. Read before every step, since another tab can
   * change it. `unknown` when the device can't say or can't keep it: a merge into the wrong
   * account can't be undone, so sync waits.
   */
  const join = async (): Promise<'joined' | 'other' | 'unknown'> => {
    let holder: string | null;
    try {
      holder = await device.read();
    } catch {
      return 'unknown';
    }
    live();
    if (holder === account) return 'joined';
    if (holder !== null) return 'other';
    try {
      await device.write(account);
    } catch {
      return 'unknown';
    }
    return 'joined';
  };

  /**
   * Checks, in the middle of a step, that the device is still this account's. Another tab can
   * hand it to another account while a request is on its way, and what that account pulled
   * into the store must not go up to this one.
   */
  const guard = async () => {
    let holder: string | null;
    try {
      holder = await device.read();
    } catch {
      throw new Away(false);
    }
    live();
    if (holder !== account) throw new Away(holder !== null);
  };

  /**
   * Takes in what the memory holds. The place is read once, when sync starts. `sent` is read
   * before every step, since another tab on this account writes it too, and what that tab
   * sent is on the server whoever sent it. The other tab's place is not taken: this tab's
   * store may not have heard of the events yet.
   */
  let recalled = false;
  const recall = async () => {
    let text: string | null = null;
    try {
      text = await memory.read();
    } catch {
      // As if nothing were kept.
    }
    const kept = readMemory(text);
    for (const id of kept?.sent ?? []) {
      known.sent.add(id);
      // Another tab got it through, so it is refused no longer.
      known.refused.delete(id);
    }
    if (recalled) return;
    recalled = true;
    known.settled = kept?.settled ?? null;
    known.seen = kept?.seen ?? null;
    for (const id of kept?.refused ?? []) known.refused.add(id);
    // The memory outlived the progress it describes: the store was lost, or never saved what it sent. Everything comes down again.
    const held = holds();
    for (const id of known.sent) {
      if (held.has(id)) continue;
      known.settled = null;
      break;
    }
  };
  const holds = () => new Set(store.carried().map(({ event }) => event.id));

  /** True while a pull's own merge is in the store. The change it tells of asks for no push: the step's own follows. */
  let merging = false;

  /**
   * Pulls from the settled place to the end. Resolves to whether the store saved everything it brought.
   *
   * An entry is settled once it was read `SETTLE_MS` or more after its stamp, by the server's
   * clock. Sync can't read that clock. It knows the least it can be: the newest stamp it has
   * read, plus the time gone by on the device since it read it.
   */
  const pull = async (): Promise<boolean> => {
    if (!known.seen) {
      // A first pull has read no stamp yet. With the newest one, all but the last minute of a long log settles on this pull and is never read again.
      const latest = await remote.latest();
      live();
      if (latest !== null) known.seen = { t: latest, at: now() };
    }
    // A clock set back says nothing of the time gone by. The server's clock was at least `t` at any moment after `t` was read.
    if (known.seen && now() < known.seen.at) known.seen = { t: known.seen.t, at: now() };
    const anchor = known.seen;
    let newest = anchor?.t ?? -Infinity;
    let after = known.settled;
    const whole = after === null;
    let saved = true;
    /** Every entry so far in this pull is settled. One that isn't ends it: the settled place is one place, with nothing open before it. */
    let open = true;
    for (;;) {
      const sure = anchor ? anchor.t + Math.max(0, now() - anchor.at) : -Infinity;
      const entries = await remote.pull(after, pullPage);
      live();
      const events = entries.flatMap(({ event }) => (event ? [event] : []));
      await guard();
      merging = true;
      try {
        await store.merge(events);
      } finally {
        merging = false;
      }
      live();
      // Held only in this page's memory, the events would be gone after a reload, and a place kept past them would never pull them again.
      const kept = store.problem();
      if (kept === 'write-failed' || kept === 'newer-build') {
        saved = false;
        blockedAt = now();
      }
      for (const { event } of events) {
        (saved ? known.sent : unsaved).add(event.id);
        if (saved) unsaved.delete(event.id);
        known.refused.delete(event.id);
      }
      for (const { at } of entries) newest = Math.max(newest, at);
      // Each page is judged by what was known when it was read. A later page's stamps say nothing of what this one could have missed.
      const floor = Math.max(sure, newest) - SETTLE_MS;
      for (const entry of entries) {
        open &&= saved && entry.at <= floor;
        if (!open) break;
        known.settled = entry.cursor;
      }
      await remember();
      live();
      const last = entries[entries.length - 1];
      if (!saved || !last || entries.length < pullPage) break;
      after = last.cursor;
    }
    if (newest > (known.seen?.t ?? -Infinity)) known.seen = { t: newest, at: now() };
    if (saved) blockedAt = null;
    if (whole && saved) {
      // The whole log came down and was saved. An ID still missing is on neither side, and kept, it would bring the whole log down on every visit.
      const held = holds();
      for (const id of known.sent) if (!held.has(id)) known.sent.delete(id);
    }
    await remember();
    return saved;
  };

  /** `items` in lists of at most `pushBatch` events and `PUSH_WEIGHT`, without the ones the server can never hold. */
  const batchesOf = (items: readonly CarriedEvent[]): CarriedEvent[][] => {
    const batches: CarriedEvent[][] = [];
    let batch: CarriedEvent[] = [];
    let heavy = 0;
    for (const item of items) {
      const weight = remote.weigh(item);
      if (weight === null) continue;
      if (batch.length > 0 && (batch.length >= pushBatch || heavy + weight > PUSH_WEIGHT)) {
        batches.push(batch);
        batch = [];
        heavy = 0;
      }
      batch.push(item);
      heavy += weight;
    }
    if (batch.length > 0) batches.push(batch);
    return batches;
  };

  /**
   * Sends what the server lacks. With `split`, a batch the server refuses is halved until the
   * refused events stand alone, and the rest go. Without it the refusal is thrown, since it
   * may be the account that is refused and not an event.
   *
   * When a visit starts, and again once `RETRY_MS` has gone by, the ones refused before are
   * sent the same way after the new events: the day one was held back for may have come, the
   * rules may have changed, or it was the sign-in that was refused and not the event. Only a
   * step that pulls does this, so the entry's own syncs set the pace, and an answer's push never does.
   */
  let retried: number | null = null;
  /** True when the server refused something in the push now running, or the last one that ran. */
  let refusedNow = false;
  /** A clock set back says nothing of the time gone by, so the try is due. */
  const due = () => retried === null || now() < retried || now() - retried >= RETRY_MS;
  const push = async (split: boolean) => {
    refusedNow = false;
    const carried = store.carried();
    const waiting = carried.filter(({ event: { id } }) => !known.sent.has(id) && !unsaved.has(id));
    const fresh = waiting.filter(({ event: { id } }) => !known.refused.has(id));
    let again: CarriedEvent[] | null = null;
    if (split && due()) {
      // What is left of the list: the events the device still holds, the server lacks, and could be sent. In the list's own order, which the last try turned.
      const held = new Map(waiting.map((item) => [item.event.id, item] as const));
      again = [...known.refused].flatMap((id) => {
        const item = held.get(id);
        return item && remote.weigh(item) !== null ? [item] : [];
      });
      const before = known.refused.size;
      known.refused.clear();
      for (const { event } of again) known.refused.add(event.id);
      if (known.refused.size !== before) await remember();
    }
    /** Refused alone in this push, and not written down until a read has shown the account is not what was refused. */
    const found: string[] = [];
    /** On the list already, and refused alone again. They go to the back of it, so a try that was cut off starts with the others next time. */
    const still: string[] = [];
    let refusals = 0;
    const send = async (list: readonly CarriedEvent[]): Promise<void> => {
      await guard();
      try {
        await remote.push(list);
      } catch (error) {
        live();
        if (failureOf(error) === 'refused') refusedNow = true;
        if (!split || failureOf(error) !== 'refused') throw error;
        refusals += 1;
        if (refusals > REFUSALS) throw error;
        const [only] = list;
        if (list.length === 1 && only) {
          (known.refused.has(only.event.id) ? still : found).push(only.event.id);
          return;
        }
        const half = Math.ceil(list.length / 2);
        await send(list.slice(0, half));
        await send(list.slice(half));
        return;
      }
      live();
      for (const { event } of list) {
        known.sent.add(event.id);
        known.refused.delete(event.id);
      }
      await remember();
    };
    let thrown: unknown = null;
    /** The refused events had their try: all of them, or as many as one push looks into. */
    let tried = false;
    try {
      for (const list of batchesOf(fresh)) await send(list);
      if (again) {
        try {
          for (const list of batchesOf(again)) await send(list);
          tried = true;
        } catch (error) {
          // Refused past what one push looks into: enough for now. Anything else, and the next step tries them again.
          if (failureOf(error) === 'refused') tried = true;
          throw error;
        }
      }
    } catch (error) {
      if (error instanceof Stopped || error instanceof Away) throw error;
      thrown = error;
    }
    if (found.length + still.length > 0 && (thrown === null || failureOf(thrown) === 'refused')) {
      live();
      // A sign-in can end between the pull and here, and then every event is refused. A read tells: it throws, nothing is held against the events, and the try doesn't count.
      await remote.latest();
      live();
      for (const id of still) {
        known.refused.delete(id);
        known.refused.add(id);
      }
      // Written down, so the next visit starts past them and each visit finds more, however many there are.
      for (const id of found) known.refused.add(id);
      if (tried) retried = now();
      await remember();
    } else if (tried && thrown === null) retried = now();
    if (thrown !== null) throw thrown;
  };

  /**
   * A pull that was asked for and didn't reach its end, since the device couldn't say whose it
   * is or was another account's: before it started, or between two of its pages. The next step
   * that can makes it. A pull the server failed is not owed: its failure stands until one is asked for.
   */
  let owed = false;

  /** One pull, a push, or both. Resolves to false when sync has ended or may not go on. */
  const step = async (asked: boolean): Promise<boolean> => {
    const pulling = asked || owed;
    try {
      live();
      // This step has the lock, or the device has none. What a skipped one said is over, and the next word is this step's.
      failed.lock = null;
      owed = pulling;
      const place = await join();
      live();
      other = place === 'other';
      fail('join', place === 'unknown' ? 'failed' : null);
      // A listener may have stopped sync on hearing that.
      live();
      if (place !== 'joined') return place === 'unknown';
      await recall();
      live();
      // A clock set back makes the next try due, and the old time is dropped: kept, it would start a wait again when the clock passed it.
      if (blockedAt !== null && now() < blockedAt) blockedAt = null;
      const waiting = blockedAt !== null && now() - blockedAt < RETRY_MS;
      if (pulling) {
        try {
          const saved = waiting ? false : await pull();
          owed = false;
          fail('pull', saved ? null : 'failed');
          live();
        } catch (error) {
          live();
          if (error instanceof Away) throw error;
          owed = false;
          fail('pull', failureOf(error), failureOf(error) === 'refused');
          // With the pull refused or offline, the push would be too: not this step's, and not the one a page it merged asked for.
          if (wanted && !wanted.pull) wanted = null;
          return true;
        }
      }
      try {
        await push(pulling && !waiting);
        fail('push', known.refused.size > 0 ? 'refused' : null, refusedNow);
      } catch (error) {
        live();
        if (error instanceof Away) throw error;
        // The server refuses a signed-out account and a bad event alike. A pull tells them apart: it reads, and sends nothing.
        if (failureOf(error) === 'refused' && !pulling && !waiting) wanted = { pull: true };
        else fail('push', failureOf(error), failureOf(error) === 'refused');
      }
      return true;
    } catch (error) {
      if (!(error instanceof Away) || stopped) return false;
      other = error.other;
      fail('join', error.other ? null : 'failed');
      return !error.other;
    }
  };

  /**
   * One step at a time. A call while one runs waits for it, and runs again after if it asked
   * for more. With `locks`, one at a time across this account's tabs too: a second tab starts
   * its step after the first has written down what it pulled and sent.
   */
  let running: Promise<void> | null = null;
  let wanted: { pull: boolean } | null = null;
  /** Ends a wait for the lock, so `stop` isn't followed by a step that was still waiting its turn. */
  let halt: (() => void) | null = null;
  /**
   * A step that was not given the device's lock does nothing: no read and no write. Run without the lock, its push could
   * still be on its way when another tab, holding the lock, finishes deleting the account, and land after. So it is
   * skipped. Its pull is owed, what it would have sent stays on the device, and the next step makes both: the next
   * change to the store, or the next sync asked for. Sync says `failed` meanwhile, so nobody takes a skipped sync
   * for one that went through.
   */
  const skip = (pulling: boolean): boolean => {
    owed = owed || pulling;
    fail('lock', 'failed');
    return true;
  };
  /** `work` inside the lock, or at once on a device with none. When the lock is refused, or doesn't come within `lockWait`, `work` is not run and `skipped` says so. */
  const turn = (work: () => Promise<boolean>, skipped: () => boolean): Promise<boolean> => {
    if (!locks) return work();
    const held = locks;
    return new Promise<boolean>((resolve) => {
      let state: 'waiting' | 'running' | 'gave-up' = 'waiting';
      const give = (stopping: boolean) => {
        if (state !== 'waiting') return;
        state = 'gave-up';
        clearTimeout(timer);
        halt = null;
        resolve(stopping ? false : skipped());
      };
      const timer = setTimeout(() => give(false), lockWait);
      halt = () => give(true);
      try {
        held
          .request(SYNC_LOCK, async () => {
            if (state !== 'waiting') return;
            state = 'running';
            clearTimeout(timer);
            halt = null;
            // Held until the step is over.
            resolve(await work());
          })
          .catch(() => give(false));
      } catch {
        give(false);
      }
    });
  };
  const run = (withPull: boolean): Promise<void> => {
    if (stopped) return Promise.resolve();
    wanted = { pull: (wanted?.pull ?? false) || withPull };
    if (running) return running;
    running = (async () => {
      try {
        // A call made in the same breath as this one, as the entry's first `now()` right after starting, is this same step.
        await Promise.resolve();
        while (wanted && !stopped) {
          const { pull: pulling } = wanted;
          wanted = null;
          // A step that may not go on ends here. A sync asked for while it ran still gets its own step: the device may be this account's again by then.
          await turn(() => step(pulling), () => skip(pulling));
        }
      } finally {
        running = null;
      }
    })();
    return running;
  };

  const unsubscribe = store.subscribe(() => {
    if (!merging) void run(false);
  });
  void run(true);
  return {
    now: () => run(true),
    holds: (events) => events.every(({ event }) => known.sent.has(event.id)),
    problem: () => failure,
    subscribe(changed) {
      listeners.add(changed);
      return () => void listeners.delete(changed);
    },
    stop() {
      stopped = true;
      wanted = null;
      unsubscribe();
      halt?.();
    },
  };
}
