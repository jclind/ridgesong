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

/** The start of the lock's name. The account's ID follows, so only one tab on an account pulls and pushes at a time. */
export const SYNC_LOCK = 'ridgesong.sync.';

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
/** How many refusals one push looks into before it gives up. Finding one refused event among 400 takes about nine. */
export const REFUSALS = 64;

export interface SyncOptions {
  readonly store: Store;
  readonly remote: Remote;
  /** The account's ID. */
  readonly account: string;
  readonly memory: SyncMemory;
  readonly device: SyncDevice;
  /** The device's clock, in milliseconds. Sync reads only how much time went by between two pulls. */
  readonly now: () => number;
  /** Web Locks, or `null` where the browser has none. */
  readonly locks?: SyncLocks | null;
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
  /** Why the last try didn't go through, or `null` when it did. */
  problem(): SyncProblem | null;
  /** Calls `changed` when the problem changes. Returns a function that stops it. */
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
}

function readMemory(text: string | null): Known | null {
  try {
    const value: unknown = text === null ? null : JSON.parse(text);
    if (typeof value !== 'object' || value === null || !('version' in value) || value.version !== MEMORY_VERSION) return null;
    const { settled, seen, sent } = value as { settled?: unknown; seen?: unknown; sent?: unknown };
    if (settled !== null && typeof settled !== 'string') return null;
    if (!Array.isArray(sent) || !sent.every((id) => typeof id === 'string')) return null;
    if (seen === null) return { settled, seen: null, sent: new Set(sent) };
    if (!Array.isArray(seen) || seen.length !== 2) return null;
    const [t, at]: unknown[] = seen;
    if (typeof t !== 'number' || typeof at !== 'number' || !Number.isFinite(t) || !Number.isFinite(at)) return null;
    return { settled, seen: { t, at }, sent: new Set(sent) };
  } catch {
    return null;
  }
}

const memoryText = (known: Known) => JSON.stringify({ version: MEMORY_VERSION, settled: known.settled, seen: known.seen ? [known.seen.t, known.seen.at] : null, sent: [...known.sent] });

/** Thrown inside a run that `stop` ended, to leave it where it stands. */
class Stopped extends Error {}

const failureOf = (error: unknown): RemoteFailure => (error instanceof RemoteError ? error.failure : 'failed');

/** Starts sync for one account: a pull and a push now, and a push after every change to the store. */
export function startSync(options: SyncOptions): Sync {
  const { store, remote, memory, device, account, now } = options;
  const locks = options.locks ?? null;
  const pushBatch = options.pushBatch ?? PUSH_BATCH;
  const pullPage = options.pullPage ?? PULL_PAGE;
  const known: Known = { settled: null, seen: null, sent: new Set() };
  /** Pulled in this visit and not saved by the store. The server holds them, so they are never pushed. The device may not after a reload, so they are not remembered. */
  const unsaved = new Set<string>();
  /** Sent alone in this visit and refused. Left out of later pushes, so the rest go, and tried again on the next visit. */
  const refused = new Set<string>();

  /** Why the last pull, and the last push, didn't go through. A push that worked says nothing about a pull that didn't. */
  const failed: { pull: RemoteFailure | null; push: RemoteFailure | null } = { pull: null, push: null };
  let other = false;
  let failure: SyncProblem | null = null;
  const listeners = new Set<() => void>();
  const tell = () => {
    const next = other ? 'other-account' : (failed.pull ?? failed.push);
    if (next === failure) return;
    failure = next;
    for (const changed of [...listeners]) {
      try {
        changed();
      } catch {
        // A listener that throws stops nothing.
      }
    }
  };
  const fail = (step: 'pull' | 'push', next: RemoteFailure | null) => {
    failed[step] = next;
    tell();
  };

  let stopped = false;
  const live = () => {
    if (stopped) throw new Stopped();
  };

  const remember = async () => {
    try {
      await memory.write(memoryText(known));
    } catch {
      // Forgotten, the next visit pulls everything again and sends what the server lacks.
    }
  };

  /** Whether this device's progress may go to this account: it has joined none yet, and joins this one now, or it joined this one before. */
  let joined: boolean | null = null;
  const join = async (): Promise<boolean> => {
    if (joined !== null) return joined;
    let holder: string | null = null;
    try {
      holder = await device.read();
    } catch {
      // As if it had joined none.
    }
    joined = holder === null || holder === account;
    if (holder === null) {
      try {
        await device.write(account);
      } catch {
        // Not kept, the next visit joins again.
      }
    }
    return joined;
  };

  /**
   * Reads the memory before every run, since another tab on this account writes it too,
   * and what that tab pulled and sent is true of this one: they share one store.
   */
  let checked = false;
  const recall = async () => {
    let text: string | null = null;
    try {
      text = await memory.read();
    } catch {
      // As if nothing were kept.
    }
    const kept = readMemory(text);
    if (kept) {
      known.settled = kept.settled;
      known.seen = kept.seen;
      for (const id of kept.sent) known.sent.add(id);
    }
    if (checked) return;
    checked = true;
    // The memory outlived the progress it describes: the store was lost, or never saved what it sent. Everything comes down again.
    const held = new Set(store.carried().map(({ event }) => event.id));
    for (const id of known.sent) {
      if (held.has(id)) continue;
      known.settled = null;
      break;
    }
  };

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
    let saved = true;
    /** Every entry so far in this pull is settled. One that isn't ends it: the settled place is one place, with nothing open before it. */
    let open = true;
    for (;;) {
      const sure = anchor ? anchor.t + Math.max(0, now() - anchor.at) : -Infinity;
      const entries = await remote.pull(after, pullPage);
      live();
      const events = entries.flatMap(({ event }) => (event ? [event] : []));
      await store.merge(events);
      live();
      // Held only in this page's memory, the events would be gone after a reload, and a place kept past them would never pull them again.
      const kept = store.problem();
      if (kept === 'write-failed' || kept === 'newer-build') saved = false;
      for (const { event } of events) (saved ? known.sent : unsaved).add(event.id);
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
      if (!last || entries.length < pullPage) break;
      after = last.cursor;
    }
    if (newest > (known.seen?.t ?? -Infinity)) known.seen = { t: newest, at: now() };
    await remember();
    return saved;
  };

  /**
   * Sends what the server lacks. With `split`, a batch the server refuses is halved until the
   * refused events stand alone, and the rest go. Without it the refusal is thrown, since it
   * may be the account that is refused and not an event.
   */
  const push = async (split: boolean) => {
    const batches: CarriedEvent[][] = [];
    let batch: CarriedEvent[] = [];
    let heavy = 0;
    for (const item of store.carried()) {
      const id = item.event.id;
      if (known.sent.has(id) || unsaved.has(id) || refused.has(id)) continue;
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
    let refusals = 0;
    const send = async (list: readonly CarriedEvent[]): Promise<void> => {
      live();
      try {
        await remote.push(list);
      } catch (error) {
        live();
        if (!split || failureOf(error) !== 'refused') throw error;
        refusals += 1;
        if (refusals > REFUSALS) throw error;
        const [only] = list;
        if (list.length === 1 && only) {
          refused.add(only.event.id);
          return;
        }
        const half = Math.ceil(list.length / 2);
        await send(list.slice(0, half));
        await send(list.slice(half));
        return;
      }
      for (const { event } of list) known.sent.add(event.id);
      await remember();
    };
    for (const list of batches) await send(list);
  };

  /** One pull, a push, or both. Resolves to false when sync has ended or may not go on. */
  const step = async (pulling: boolean): Promise<boolean> => {
    try {
      if (!(await join())) {
        other = true;
        tell();
        return false;
      }
      await recall();
      live();
      if (pulling) {
        try {
          fail('pull', (await pull()) ? null : 'failed');
        } catch (error) {
          if (error instanceof Stopped) throw error;
          fail('pull', failureOf(error));
          // With the pull refused or offline, the push would be too.
          return true;
        }
      }
      try {
        await push(pulling);
        fail('push', refused.size > 0 ? 'refused' : null);
      } catch (error) {
        if (error instanceof Stopped) throw error;
        // The server refuses a signed-out account and a bad event alike. A pull tells them apart: it reads, and sends nothing.
        if (failureOf(error) === 'refused' && !pulling) wanted = { pull: true };
        else fail('push', failureOf(error));
      }
      return true;
    } catch {
      return false;
    }
  };

  /**
   * One step at a time. A call while one runs waits for it, and runs again after if it asked
   * for more. With `locks`, one at a time across this account's tabs too: a second tab starts
   * its step after the first has written down what it pulled and sent.
   */
  let running: Promise<void> | null = null;
  let wanted: { pull: boolean } | null = null;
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
          const next = () => step(pulling);
          if (!(await (locks ? locks.request(SYNC_LOCK + account, next) : next()))) return;
        }
      } catch {
        // The lock was refused. The next call tries again.
      } finally {
        running = null;
      }
    })();
    return running;
  };

  const unsubscribe = store.subscribe(() => void run(false));
  void run(true);
  return {
    now: () => run(true),
    problem: () => failure,
    subscribe(changed) {
      listeners.add(changed);
      return () => void listeners.delete(changed);
    },
    stop() {
      stopped = true;
      wanted = null;
      unsubscribe();
    },
  };
}
