/**
 * Sync: the learner's events on the server, the same on every device signed in to one
 * account. It pulls what the server has that this device lacks and merges it through the
 * store, then pushes what this device has that the server lacks. Events never change, so
 * that union is all there is to it. CONTRACTS.md, "Sync", has the rules.
 */
import type { Store } from '../core/storage';
import { RemoteError } from './remote';
import type { Cursor, Remote, RemoteFailure } from './remote';

/** Where sync keeps what it knows of the server between visits. Losing it costs one full pull and nothing else. */
export interface SyncMemory {
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
}

/** The layout of what `SyncMemory` holds. A text in any other layout is read as nothing known. */
const MEMORY_VERSION = 1;

/** The most events one push sends. Firestore takes at most 500 writes in one batch. */
export const PUSH_BATCH = 400;
/** The most entries one pull asks for. */
export const PULL_PAGE = 500;

export interface SyncOptions {
  readonly store: Store;
  readonly remote: Remote;
  readonly memory: SyncMemory;
  readonly pushBatch?: number;
  readonly pullPage?: number;
}

export interface Sync {
  /** Pulls, then pushes. Resolves once that is done, or has failed. Never rejects. */
  now(): Promise<void>;
  /** Why the last try didn't go through, or `null` when it did. */
  problem(): RemoteFailure | null;
  /** Calls `changed` when the problem changes. Returns a function that stops it. */
  subscribe(changed: () => void): () => void;
  /** Stops pushing on every change. A pull or push already going finishes. */
  stop(): void;
}

interface Known {
  cursor: Cursor | null;
  /** The ID of every event this device knows the server holds: pulled from it, or pushed and confirmed. */
  readonly sent: Set<string>;
}

function readMemory(text: string | null): Known {
  try {
    const value: unknown = text === null ? null : JSON.parse(text);
    if (typeof value === 'object' && value !== null && 'version' in value && value.version === MEMORY_VERSION) {
      const { cursor, sent } = value as { cursor?: unknown; sent?: unknown };
      if ((cursor === null || typeof cursor === 'string') && typeof sent === 'string') return { cursor, sent: new Set(sent === '' ? [] : sent.split(' ')) };
    }
  } catch {
    // Text that is no memory of this layout is nothing known.
  }
  return { cursor: null, sent: new Set() };
}

/** Event IDs are URL-safe base64, with no space in them, so one space between each keeps the memory short. */
const memoryText = (known: Known) => JSON.stringify({ version: MEMORY_VERSION, cursor: known.cursor, sent: [...known.sent].join(' ') });

/** Starts sync for one account: a pull and a push now, and a push after every change to the store. */
export function startSync(options: SyncOptions): Sync {
  const { store, remote, memory } = options;
  const pushBatch = options.pushBatch ?? PUSH_BATCH;
  const pullPage = options.pullPage ?? PULL_PAGE;
  let known: Known | null = null;
  /** Why the last pull, and the last push, didn't go through. A push that worked says nothing about a pull that didn't. */
  const failed: { pull: RemoteFailure | null; push: RemoteFailure | null } = { pull: null, push: null };
  let failure: RemoteFailure | null = null;
  const listeners = new Set<() => void>();
  const fail = (step: 'pull' | 'push', next: RemoteFailure | null) => {
    failed[step] = next;
    const now = failed.pull ?? failed.push;
    if (now === failure) return;
    failure = now;
    for (const changed of [...listeners]) {
      try {
        changed();
      } catch {
        // A listener that throws stops nothing.
      }
    }
  };

  const remember = async (held: Known) => {
    try {
      await memory.write(memoryText(held));
    } catch {
      // Forgotten, the next visit pulls everything again and sends what the server lacks.
    }
  };

  const recall = async (): Promise<Known> => {
    if (known) return known;
    let text: string | null = null;
    try {
      text = await memory.read();
    } catch {
      // As if nothing were known.
    }
    known ??= readMemory(text);
    return known;
  };

  const pull = async (held: Known) => {
    for (let first = true; ; first = false) {
      const from = held.cursor;
      const overlap = first && from !== null;
      const pulled = await remote.pull(from, pullPage, overlap);
      await store.merge(pulled.events);
      // Held only in this page's memory, the events would be gone after a reload, and a place kept past them would never pull them again.
      const kept = store.problem();
      if (kept === 'write-failed' || kept === 'newer-build') throw new RemoteError('failed');
      for (const { event } of pulled.events) held.sent.add(event.id);
      held.cursor = pulled.cursor;
      await remember(held);
      if (pulled.read < pullPage) return;
      // A page that started early can be all events pulled before, and end where the last pull did. The next page starts from there.
      // Any other full page that didn't move the cursor would come back the same forever.
      if (!overlap && pulled.cursor === from) return;
    }
  };

  const push = async (held: Known) => {
    const waiting = store.carried().filter(({ event }) => !held.sent.has(event.id));
    for (let from = 0; from < waiting.length; from += pushBatch) {
      const batch = waiting.slice(from, from + pushBatch);
      await remote.push(batch);
      for (const { event } of batch) held.sent.add(event.id);
      await remember(held);
    }
  };

  /** One pull, push, or both at a time. A call while one runs waits for it, and runs again after if it asked for more. */
  let running: Promise<void> | null = null;
  let wanted: { pull: boolean } | null = null;
  let stopped = false;
  const run = (withPull: boolean): Promise<void> => {
    wanted = { pull: (wanted?.pull ?? false) || withPull };
    if (running) return running;
    running = (async () => {
      while (wanted) {
        const { pull: pulling } = wanted;
        wanted = null;
        const held = await recall();
        const failureOf = (error: unknown) => (error instanceof RemoteError ? error.failure : 'failed');
        if (pulling) {
          try {
            await pull(held);
            fail('pull', null);
          } catch (error) {
            fail('pull', failureOf(error));
            // With the pull refused or offline, the push would be too.
            continue;
          }
        }
        try {
          await push(held);
          fail('push', null);
        } catch (error) {
          fail('push', failureOf(error));
        }
      }
      running = null;
    })();
    return running;
  };

  const unsubscribe = store.subscribe(() => {
    if (!stopped) void run(false);
  });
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
      unsubscribe();
    },
  };
}
