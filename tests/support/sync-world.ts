/**
 * A world for sync to run in, for the randomized model test. The real `startSync` and the
 * real store run inside it, against the stand-in server in `account.ts`. A script of small
 * steps drives it, and rules that must always hold are checked after every step and again
 * once everything has come to rest.
 *
 * The world: one server with an account or two. A few devices, each a browser: one saved
 * progress, one `localStorage` for what sync keeps, one set of named locks, and a tab or
 * more. Each tab is a store and maybe a sync. Time is the world's own: `setTimeout` is
 * replaced while a script plays, so a wait for a lock takes no real time, and the same
 * script always plays the same way.
 *
 * A script is plain data, made from a seed by `scriptOf`. Every number in a step is read
 * against what is there when it plays, so a script with steps taken out still plays, and
 * `shrink` leans on that. `tests/sync/README.md` says what the model covers and leaves out.
 */
import type { EventDraft, Run } from '../../src/core/events';
import { ERASE_KEY, JOURNAL_PREFIX, STORAGE_KEY } from '../../src/core/storage';
import type { CarriedEvent, StorageBackend, Store } from '../../src/core/storage';
import { journalEntry } from '../../src/store/document';
import { createStore } from '../../src/store/store';
import type { Locks } from '../../src/store/store';
import { startSync, webSyncDevice, webSyncMemory } from '../../src/sync';
import type { Sync, SyncDevice, SyncMemory } from '../../src/sync';
import { SYNC_DEVICE_KEY, SYNC_PREFIX } from '../../src/sync/memory';
import { RemoteError } from '../../src/sync/remote';
import type { Remote } from '../../src/sync/remote';
import { RETRY_MS, SETTLE_MS } from '../../src/sync/sync';
import { account } from './account';
import type { Account } from './account';
import { origin } from './origin';
import type { Origin, Tab } from './origin';

/** One step of a script: its name, and numbers read against what is there when it plays. */
export type Op = readonly [name: string, ...args: number[]];

export interface Setup {
  readonly devices: number;
  readonly accounts: number;
  /** One bit for each device: set, the device's browser has no Web Locks. */
  readonly noLocks: number;
  readonly pullPage: number;
  readonly pushBatch: number;
}

export interface Script {
  readonly seed: number;
  readonly setup: Setup;
  readonly ops: readonly Op[];
}

export interface Outcome {
  readonly ok: boolean;
  /** Which rule broke, as a short name. `shrink` keeps a script only while it breaks the same one. */
  readonly code?: string;
  readonly message?: string;
  /** The step it broke at, or the script's length for a rule that broke at rest. */
  readonly at?: number;
  readonly trace: readonly string[];
  /** How often each thing happened, to see what a run of seeds covered. */
  readonly stats: Readonly<Record<string, number>>;
}

const BASE = Date.parse('2026-12-23T15:00:00Z');
const NAMES = ['alice', 'bob', 'carol'];
const run: Run = { kind: 'lesson', id: 'run-1', section: '1', lesson: 'chord-1' };
const answer: EventDraft = { type: 'answer', run, questionId: 'v1:spellChord:C:1', correct: true };
/** How long each rest round waits before it syncs: a little more than an entry takes to settle. */
const ROUND = SETTLE_MS + 1000;
/** How many rounds everything is given to come to rest. `tests/sync/README.md` says why six. */
const ROUNDS = 6;

/** A random number maker for a seed: mulberry32. The same seed gives the same numbers on any machine. */
export function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** Each step's name, how often it is drawn, and how many numbers it takes. */
const STEPS: readonly (readonly [name: string, weight: number, args: number])[] = [
  ['record', 14, 2],
  ['ask', 12, 2],
  ['release', 20, 2],
  ['pass', 10, 1],
  ['drain', 4, 0],
  ['open', 3, 2],
  ['close', 2, 2],
  ['reload', 4, 2],
  ['net', 3, 2],
  ['disk', 2, 2],
  ['diskOnPull', 2, 2],
  ['local', 1, 2],
  ['lose', 2, 2],
  ['refuse', 2, 2],
  ['allow', 1, 1],
  ['made', 1, 3],
  ['auth', 2, 3],
  ['stop', 1, 2],
  ['out', 2, 3],
  ['erase', 2, 3],
  ['in', 3, 3],
  ['yes', 3, 3],
  ['lag', 2, 1],
  ['hold', 2, 1],
  ['back', 1, 2],
  ['arm', 1, 2],
  ['deaf', 2, 2],
  ['copy', 1, 3],
];

/**
 * What a seed leans toward, so a run of seeds is not all the same thin mix: a seed's
 * remainder by the number of these picks one, and the steps named are drawn that many times as often.
 */
const LEANINGS: readonly Readonly<Record<string, number>>[] = [
  {},
  { in: 4, yes: 4, out: 3, open: 2 },
  { refuse: 6, allow: 4, made: 3, auth: 3 },
  { lose: 5, reload: 3, disk: 3, local: 4 },
  { hold: 3, release: 2, stop: 5, arm: 6, pass: 2, close: 2 },
  { open: 4, reload: 3, close: 2, pass: 2, lag: 3, deaf: 3, copy: 3 },
];

/** The script for a seed. */
export function scriptOf(seed: number): Script {
  const next = random(seed);
  const pick = (count: number) => Math.floor(next() * count);
  const devices = 1 + pick(3);
  const accounts = next() < 0.6 ? 1 : 2;
  let noLocks = 0;
  for (let device = 0; device < devices; device++) if (next() < 0.15) noLocks |= 1 << device;
  const setup: Setup = { devices, accounts, noLocks, pullPage: [1, 2, 3, 5, 500][pick(5)] as number, pushBatch: [1, 2, 3, 400][pick(4)] as number };
  const leaning = LEANINGS[seed % LEANINGS.length] ?? {};
  const weights = STEPS.map(([name, weight]) => weight * (leaning[name] ?? 1));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const ops: Op[] = [];
  // Every device opens a tab first, most of them signed in to the first account.
  for (let device = 0; device < devices; device++) ops.push(['open', device, next() < 0.7 ? 0 : pick(8)]);
  if (next() < 0.5) ops.push(['hold', 0]);
  const length = 10 + pick(110);
  for (let index = 0; index < length; index++) {
    let roll = next() * total;
    let step = STEPS[0] as (typeof STEPS)[number];
    for (let at = 0; at < STEPS.length; at++) {
      roll -= weights[at] as number;
      if (roll < 0) {
        step = STEPS[at] as (typeof STEPS)[number];
        break;
      }
    }
    ops.push([step[0], ...Array.from({ length: step[2] }, () => pick(1000))]);
  }
  return { seed, setup, ops };
}

/** A promise that never settles: what a page that is gone gets for everything it asks. */
const never = <Value>() => new Promise<Value>(() => undefined);

/**
 * `setTimeout` and `clearTimeout` on the world's own time. Nothing waits for real: a timer
 * runs when the script moves time to it.
 */
function worldTimers() {
  const real = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
  const waiting = new Map<number, { at: number; run: () => void }>();
  let made = 0;
  const timers = {
    now: 0,
    install() {
      globalThis.setTimeout = ((work: (...args: unknown[]) => void, ms = 0, ...args: unknown[]) => {
        made += 1;
        waiting.set(made, { at: timers.now + Math.max(0, ms), run: () => work(...args) });
        return made;
      }) as unknown as typeof setTimeout;
      globalThis.clearTimeout = ((id?: number) => void waiting.delete(id ?? 0)) as unknown as typeof clearTimeout;
    },
    restore() {
      globalThis.setTimeout = real.setTimeout;
      globalThis.clearTimeout = real.clearTimeout;
    },
    /** When the next timer is due, or `null`. */
    next(): number | null {
      let first: number | null = null;
      for (const { at } of waiting.values()) if (first === null || at < first) first = at;
      return first;
    },
    /** Runs the oldest timer that is due. Returns false when none is. */
    runOne(): boolean {
      for (const [id, timer] of waiting) {
        if (timer.at > timers.now) continue;
        // A `Map` keeps the order timers were made in, so the first one found that is due is the oldest made.
        let oldest: [number, { at: number; run: () => void }] = [id, timer];
        for (const other of waiting) if (other[1].at < oldest[1].at) oldest = other;
        waiting.delete(oldest[0]);
        oldest[1].run();
        return true;
      }
      return false;
    },
  };
  return timers;
}

/** Lets every promise that is already due run. `setImmediate` is not replaced. */
const breath = () => new Promise<void>((resolve) => setImmediate(resolve));

/**
 * Web Locks for one browser: one line of waiters for each name, and a tab that closes gives
 * up what it holds and what it waits for, as a browser does for it. A closed tab runs nothing
 * more, so a lock its code asks for after that is never given: here its sync lives on, and
 * would hold the lock on a request that never answers.
 */
function lockManager() {
  interface Waiter {
    readonly owner: object;
    readonly go: () => void;
  }
  const lines = new Map<string, { holder: Waiter | null; waiting: Waiter[] }>();
  /** The tabs that have closed. */
  const closed = new WeakSet<object>();
  const grant = (name: string) => {
    const line = lines.get(name);
    if (!line || line.holder) return;
    const first = line.waiting.shift();
    if (!first) return;
    line.holder = first;
    // A browser grants a lock in a task of its own, never inside the call that asked.
    void Promise.resolve().then(first.go);
  };
  const release = (name: string, waiter: Waiter) => {
    const line = lines.get(name);
    if (line?.holder !== waiter) return;
    line.holder = null;
    grant(name);
  };
  return {
    of(owner: object): Locks {
      return {
        request<Result>(name: string, work: () => Promise<Result>): Promise<Result> {
          return new Promise<Result>((resolve, reject) => {
            if (closed.has(owner)) return;
            const waiter: Waiter = {
              owner,
              go: () => {
                work().then(resolve, reject).finally(() => release(name, waiter));
              },
            };
            const line = lines.get(name) ?? { holder: null, waiting: [] };
            lines.set(name, line);
            line.waiting.push(waiter);
            grant(name);
          });
        },
      };
    },
    drop(owner: object) {
      closed.add(owner);
      for (const [name, line] of lines) {
        line.waiting = line.waiting.filter((waiter) => waiter.owner !== owner);
        if (line.holder?.owner === owner) release(name, line.holder);
      }
    },
  };
}

interface Device {
  readonly index: number;
  readonly home: Origin;
  /** The browser's `localStorage`, as far as sync uses it. */
  readonly local: Map<string, string>;
  /** `localStorage` throws while true. */
  blocked: boolean;
  /** While true, a tab is not told of another tab's save. It hears of every one, in order, once this ends. */
  deaf: boolean;
  /** Saved progress can't be written while true. */
  diskFails: boolean;
  online: boolean;
  /** How far the clock sync is handed stands from the world's. It only ever goes down: a clock set ahead between visits is a known limit. */
  offset: number;
  readonly locks: ReturnType<typeof lockManager> | null;
  readonly tabs: TabState[];
  /** Events made on this device, and whether saved progress has held each. One that has must stay. */
  readonly mine: Map<string, boolean>;
  /** The step that last wrote the device's account. */
  keyAt: number;
  /** The next event made here is one the server refuses. */
  refuseNext: boolean;
  made: number;
  opened: number;
}

interface SyncRun {
  sync: Sync;
  readonly account: string;
  readonly tab: TabState;
  stopped: boolean;
  /** Documents its pulls have read. */
  read: number;
  /** Every `now()` asked of it, and whether it has ended. */
  readonly asked: { done: boolean }[];
  /** A pull was asked for, and none has reached the end of the server's log and been merged since. */
  owes: boolean;
  /** The last page that came was the log's last. */
  short: boolean;
}

interface TabState {
  readonly name: string;
  readonly device: Device;
  readonly raw: Tab;
  store: Store | null;
  run: SyncRun | null;
  /** The account to sign in to once the store has loaded. */
  wants: string | null;
  /** The sign-in has ended: the server refuses everything this tab asks. */
  ended: boolean;
  dead: boolean;
  /** The next time its sync says anything, the listener stops it, as an entry that signs out on a problem would. */
  armed: boolean;
  /** Saves by other tabs that this one has not been told of yet. */
  readonly unheard: (() => void)[];
  readonly offset: number;
}

interface Request {
  readonly tab: TabState;
  readonly label: string;
  readonly serve: () => Promise<unknown>;
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: unknown) => void;
  served: { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly error: unknown } | null;
}

export interface PlayOptions {
  /** Keep a line for every step and everything that happened in it. */
  readonly trace?: boolean;
  /** Stands between sync and the server, for the model's own test: a remote that misbehaves has to break a rule. */
  readonly spoil?: (remote: Remote) => Remote;
}

/** Plays a script. Never rejects for a rule that broke: the outcome says which. */
export async function play(script: Script, options: PlayOptions = {}): Promise<Outcome> {
  const timers = worldTimers();
  timers.install();
  const trace: string[] = [];
  const stats: Record<string, number> = {};
  const count = (name: string, by = 1) => void (stats[name] = (stats[name] ?? 0) + by);
  const say = (text: string) => {
    if (options.trace) trace.push(text);
  };
  const faults: { code: string; message: string }[] = [];
  const fault = (code: string, message: string) => {
    say(`  !! ${code}: ${message}`);
    faults.push({ code, message });
  };
  let at = 0;

  const { setup } = script;
  /** The server's clock. Every account is on the one server. */
  const clock = { now: BASE };
  const names = NAMES.slice(0, setup.accounts);
  const servers = new Map<string, Account>(names.map((name) => [name, account(BASE, clock)]));
  const serverOf = (name: string) => servers.get(name) as Account;
  /** Events the server refuses from anyone, and events it can never hold. */
  const refused = new Set<string>();
  const unfit = new Set<string>();
  /** The accounts each event may be on: the ones a device that held it had joined. */
  const allowed = new Map<string, Set<string>>();
  const allow = (id: string, name: string) => {
    const list = allowed.get(id);
    if (list) list.add(name);
    else allowed.set(id, new Set([name]));
  };
  let hold = false;
  /**
   * Devices that start a new visit before the world is checked at rest: ones that lost their
   * saved progress under an open tab. The tab still holds every event and saves them at its
   * next change, and sync finds the loss when a visit starts.
   */
  const stale = new Set<Device>();
  const pending: Request[] = [];
  const runs: SyncRun[] = [];
  /** The events of every push any tab has made, in order. */
  const pushed: string[][] = [];

  const devices: Device[] = Array.from({ length: setup.devices }, (_, index) => ({
    index,
    home: origin(),
    local: new Map<string, string>(),
    blocked: false,
    deaf: false,
    diskFails: false,
    online: true,
    offset: 0,
    locks: (setup.noLocks >> index) & 1 ? null : lockManager(),
    tabs: [],
    mine: new Map<string, boolean>(),
    keyAt: -1,
    refuseNext: false,
    made: 0,
    opened: 0,
  }));

  /** The ID of every event in the device's saved progress: the document and the journal. */
  const stored = (device: Device): Set<string> => {
    const ids = new Set<string>();
    const era = JSON.parse(device.home.texts.get(ERASE_KEY) ?? 'null') as { id: string } | null;
    const base = era?.id ? `${STORAGE_KEY}.generation.${era.id}.` : '';
    const text = device.home.texts.get(base + STORAGE_KEY);
    if (text !== undefined) {
      const document = JSON.parse(text) as { courses: Record<string, { events: { id: string }[] }> };
      for (const log of Object.values(document.courses)) for (const event of log.events) ids.add(event.id);
    }
    for (const [key, entry] of device.home.texts) {
      if (!key.startsWith(base + JOURNAL_PREFIX)) continue;
      const read = journalEntry(entry);
      if (read) ids.add(read.id);
    }
    return ids;
  };
  const inTab = (tab: TabState): string[] => tab.store?.carried().map(({ event }) => event.id) ?? [];
  /** Everything the device holds: saved, or only in an open tab. */
  const holds = (device: Device): Set<string> => {
    const ids = stored(device);
    for (const tab of device.tabs) for (const id of inTab(tab)) ids.add(id);
    return ids;
  };
  const keyOf = (device: Device): string | null => device.local.get(SYNC_DEVICE_KEY) ?? null;

  /**
   * Writes the account the device has joined. From then on everything the device holds may
   * go to that account. Sync may write it only over nothing: over another account's, written
   * in an earlier step, it has taken the device without the learner's yes.
   */
  const setKey = (device: Device, name: string, by: 'sync' | 'learner') => {
    const before = keyOf(device);
    if (by === 'sync' && before !== null && before !== name && device.keyAt !== at) fault('key-overwritten', `sync for ${name} took device ${device.index} from ${before}`);
    device.local.set(SYNC_DEVICE_KEY, name);
    device.keyAt = at;
    for (const id of holds(device)) allow(id, name);
  };

  /** The device's `localStorage` as sync is handed it. */
  const localOf = (device: Device) => {
    const box = {
      getItem: (key: string) => device.local.get(key) ?? null,
      setItem: (key: string, text: string) => {
        if (key === SYNC_DEVICE_KEY) setKey(device, text, 'sync');
        else device.local.set(key, text);
      },
    } as unknown as Storage;
    return () => {
      if (device.blocked) throw new Error('storage blocked');
      return box;
    };
  };

  const diskOnPull = new Map<Device, number>();

  const startOn = (tab: TabState, name: string) => {
    const { device } = tab;
    const store = tab.store as Store;
    const server = serverOf(name);
    const inner = server.remote();
    const synced = { account: name, tab, stopped: false, read: 0, asked: [], owes: true, short: false } as unknown as SyncRun;
    /** A save outside this sync's pull does not confirm that its pulled page was saved. */
    const unsaved = new Set<string>();
    let unsavedAt: number | null = null;
    let waiting = false;
    let refusedWait: { at: number; ids: readonly string[] } | null = null;
    const kept = { memory: webSyncMemory(localOf(device), name), device: webSyncDevice(localOf(device)) };
    const memory: SyncMemory = {
      read: () => {
        // Each step reads memory once. Two store changes may ask for separate steps.
        refusedWait = null;
        const elapsed = unsavedAt === null ? Infinity : clock.now + tab.offset - unsavedAt;
        waiting = elapsed >= 0 && elapsed < RETRY_MS;
        return tab.dead ? never() : kept.memory.read();
      },
      write(text) {
        if (synced.stopped) fault('after-stop', `${tab.name} wrote its memory after stop`);
        return tab.dead ? never() : kept.memory.write(text);
      },
    };
    const joined: SyncDevice = {
      read: () => (tab.dead ? never() : kept.device.read()),
      write(next) {
        if (synced.stopped) fault('after-stop', `${tab.name} wrote the device's account after stop`);
        return tab.dead ? never() : kept.device.write(next);
      },
    };
    const watched: Store = {
      ...store,
      async merge(events) {
        if (synced.stopped) fault('after-stop', `${tab.name} merged after stop`);
        if (keyOf(device) !== name) fault('mixed-accounts', `${tab.name} merged ${name}'s events into a device that is ${String(keyOf(device))}'s`);
        if (events.length > 0) count('merges');
        const last = synced.short;
        if (last) synced.owes = false;
        synced.short = false;
        const left = diskOnPull.get(device);
        if (events.length > 0 && left !== undefined) {
          if (left <= 1) {
            diskOnPull.delete(device);
            device.diskFails = true;
            for (const other of device.tabs) other.raw.failWrites = true;
            count('saves refused during pulls');
          } else diskOnPull.set(device, left - 1);
        }
        const result = await store.merge(events);
        const failed = store.problem() === 'write-failed' || store.problem() === 'newer-build';
        if (failed) unsavedAt = clock.now + tab.offset;
        else if (last) unsavedAt = null;
        for (const { event } of events) {
          if (failed) unsaved.add(event.id);
          else unsaved.delete(event.id);
        }
        return result;
      },
    };
    const issue = <Value>(label: string, serve: () => Promise<Value>): Promise<Value> => {
      if (synced.stopped) fault('after-stop', `${tab.name} asked the server to ${label} after stop`);
      if (tab.dead) return never();
      if (!device.online) {
        say(`  ${tab.name} ${label}: offline`);
        return Promise.reject(new RemoteError('offline'));
      }
      const asked = async () => {
        if (tab.ended) throw new RemoteError('refused');
        return serve();
      };
      if (pending.some((other) => other.tab !== tab && other.tab.device === device && !other.tab.dead)) count('requests made while another tab of the device had one on its way');
      if (!hold) {
        say(`  ${tab.name} ${label}`);
        return asked();
      }
      say(`  ${tab.name} ${label}: held as request ${pending.length}`);
      return new Promise<Value>((resolve, reject) => pending.push({ tab, label, serve: asked, resolve: resolve as (value: unknown) => void, reject, served: null }));
    };
    const remote: Remote = {
      weigh: inner.weigh,
      push(list) {
        if (keyOf(device) !== name) fault('mixed-accounts', `${tab.name} sent to ${name} from a device that is ${String(keyOf(device))}'s`);
        for (const item of list) if (inner.weigh(item) === null) fault('unfit-sent', `${tab.name} sent ${item.event.id}, which the server can never hold`);
        const ids = list.map(({ event }) => event.id);
        for (const id of ids) if (unsaved.has(id)) fault('unsaved-page-sent', `${tab.name} sent ${id} before its own pull saved it`);
        if (refusedWait?.at === at && ids.length < refusedWait.ids.length && ids.every((id) => refusedWait?.ids.includes(id))) fault('wait-refusal-split', `${tab.name} split a refusal while its pull was waiting`);
        pushed.push(ids);
        return issue(`push ${ids.join(' ')} to ${name}`, async () => {
          count('pushes');
          const before = new Map(server.held.map(({ id, course, text }) => [id, { course, text }]));
          await inner.push(list);
          // A new sync forgot the unsaved IDs. A repeat that goes through must be the same event on this account.
          // Check after acceptance: an ended sign-in refuses the whole batch and changes nothing.
          for (const { course, event } of list) {
            const held = before.get(event.id);
            if (held && (held.course !== course || held.text !== JSON.stringify(event))) fault('unsaved-page-sent', `${tab.name} changed ${event.id} already held by ${name}`);
          }
          count('events sent twice', ids.filter((id) => before.has(id)).length);
        }).catch((error: unknown) => {
          if (waiting && error instanceof RemoteError && error.failure === 'refused') refusedWait = { at, ids };
          throw error;
        });
      },
      pull(after, page) {
        const elapsed = unsavedAt === null ? Infinity : clock.now + tab.offset - unsavedAt;
        if (elapsed >= 0 && elapsed < RETRY_MS) fault('unsaved-page-read', `${tab.name} pulled again before storage's retry was due`);
        return issue(`pull ${name} after ${String(after)}`, async () => {
          count(after === null ? 'pulls from the start' : 'pulls');
          const entries = await inner.pull(after, page);
          synced.read += entries.length;
          count('documents read', entries.length);
          return entries;
        }).then((entries) => {
          synced.short = entries.length < page;
          return entries;
        });
      },
      latest: () => issue(`latest of ${name}`, () => inner.latest()),
    };
    count('syncs started');
    say(`  ${tab.name} starts sync as ${name}`);
    synced.sync = startSync({ store: watched, remote: options.spoil?.(remote) ?? remote, account: name, memory, device: joined, now: () => clock.now + tab.offset, locks: device.locks?.of(tab) ?? null, pushBatch: setup.pushBatch, pullPage: setup.pullPage });
    synced.sync.subscribe(() => {
      if (synced.stopped) fault('after-stop', `${tab.name} said ${String(synced.sync.problem())} after stop`);
      count(`said ${String(synced.sync.problem())}`);
      say(`  ${tab.name} says ${String(synced.sync.problem())}`);
      if (tab.armed) {
        tab.armed = false;
        count('syncs stopped by their own listener');
        stop(tab);
      }
    });
    tab.run = synced;
    tab.wants = null;
    runs.push(synced);
  };

  const openTab = (device: Device, wants: string | null) => {
    const raw = device.home.tab();
    raw.failWrites = device.diskFails;
    const tab: TabState = { name: `d${device.index}t${device.opened++}`, device, raw, store: null, run: null, wants, ended: false, dead: false, armed: false, unheard: [], offset: device.offset };
    device.tabs.push(tab);
    const backend: StorageBackend = {
      peek: (key) => device.home.texts.get(key) ?? null,
      read: (key) => (tab.dead ? never() : raw.read(key)),
      write: (key, text) => (tab.dead ? never() : raw.write(key, text)),
      keys: (prefix) => (tab.dead ? never() : raw.keys(prefix)),
      remove: (key) => (tab.dead ? never() : raw.remove(key)),
      watch: (key, changed) =>
        raw.watch?.(key, (text) => {
          if (tab.dead) return;
          if (device.deaf) tab.unheard.push(() => changed(text));
          else changed(text);
        }) ?? (() => undefined),
    };
    say(`  ${tab.name} opens${wants ? `, signed in as ${wants}` : ''}`);
    void createStore({
      backend,
      now: () => clock.now,
      timeZone: 'UTC',
      locks: device.locks?.of(tab) ?? null,
      newId: () => `d${device.index}e${device.made++}`,
      // No compressing: it runs off the page's own thread, and would end when it liked.
      streams: {},
      onErase: () => {
        if (tab.dead) return;
        stop(tab);
        kill(tab);
        openTab(device, null);
      },
      onError: (error) => fault('threw', `a subscriber of ${tab.name}'s store threw ${String(error)}`),
    }).then((store) => {
      if (tab.dead) return;
      tab.store = store;
      if (tab.wants) startOn(tab, tab.wants);
    });
    return tab;
  };

  /** The page is gone: nothing it asked for answers, and its locks are let go. A request already on its way still reaches the server. */
  const kill = (tab: TabState) => {
    tab.dead = true;
    tab.device.tabs.splice(tab.device.tabs.indexOf(tab), 1);
    tab.device.locks?.drop(tab);
    say(`  ${tab.name} closes`);
  };

  const stop = (tab: TabState) => {
    if (!tab.run || tab.run.stopped) return;
    tab.run.stopped = true;
    tab.run.sync.stop();
    say(`  ${tab.name} stops sync`);
  };

  const ask = (synced: SyncRun) => {
    const mark = { done: false };
    synced.asked.push(mark);
    synced.owes = true;
    void synced.sync.now().then(() => {
      mark.done = true;
      if (!synced.stopped && !synced.tab.dead && synced.sync.problem() === null && synced.owes) fault('owed-pull', `a sync asked of ${synced.tab.name} ended with nothing wrong, and its pull never reached its end`);
    });
  };

  /** Runs everything that is due, timers included, until nothing is. */
  const settle = async () => {
    for (let turns = 0; ; turns++) {
      await breath();
      if (!timers.runOne()) return;
      if (turns > 20_000) {
        fault('never-quiet', 'timers kept coming with no time passing');
        return;
      }
    }
  };

  const advance = async (ms: number) => {
    const until = timers.now + ms;
    for (;;) {
      await settle();
      const next = timers.next();
      if (next === null || next > until) break;
      timers.now = next;
      clock.now = BASE + next;
    }
    timers.now = until;
    clock.now = BASE + until;
    await settle();
  };

  /**
   * Lets one held request go. `how`: 0 reaches the server and its answer comes back, 1
   * reaches the server and the answer is still on its way, 2 is lost. An answer for a
   * device that has gone offline is lost too.
   */
  const release = async (index: number, how: number) => {
    const request = pending[index];
    if (!request) return;
    const { tab } = request;
    const lost = how === 2 || !tab.device.online;
    if (lost && !request.served) {
      pending.splice(index, 1);
      say(`  request "${request.label}" of ${tab.name} is lost on its way`);
      if (!tab.dead) request.reject(new RemoteError('offline'));
      return;
    }
    const first = !request.served;
    request.served ??= await request.serve().then(
      (value) => ({ ok: true as const, value }),
      (error: unknown) => ({ ok: false as const, error }),
    );
    if (how === 1 && first) {
      say(`  request "${request.label}" of ${tab.name} reaches the server`);
      return;
    }
    pending.splice(pending.indexOf(request), 1);
    if (tab.dead) return;
    if (lost) {
      say(`  the answer to "${request.label}" of ${tab.name} is lost`);
      request.reject(new RemoteError('offline'));
    } else if (request.served.ok) {
      say(`  request "${request.label}" of ${tab.name} is answered`);
      request.resolve(request.served.value);
    } else {
      say(`  request "${request.label}" of ${tab.name} is ${request.served.error instanceof RemoteError ? request.served.error.failure : 'failed'}`);
      request.reject(request.served.error);
    }
  };

  const drain = async () => {
    for (let turns = 0; pending.length > 0 && turns < 10_000; turns++) {
      await release(0, 0);
      await settle();
    }
    await settle();
  };

  const hear = (device: Device) => {
    for (const tab of device.tabs) for (const told of tab.unheard.splice(0)) told();
  };

  const tabOf = (d: number, t: number): TabState | null => {
    const device = devices[d % devices.length] as Device;
    return device.tabs[t % Math.max(1, device.tabs.length)] ?? null;
  };

  const born = (device: Device, id: string, saved: boolean) => {
    device.mine.set(id, saved);
    const key = keyOf(device);
    if (key !== null) allow(id, key);
    if (device.refuseNext) {
      device.refuseNext = false;
      refuse(id);
    }
  };
  const refuse = (id: string) => {
    refused.add(id);
    for (const server of servers.values()) server.refuses.add(id);
    say(`  the server refuses ${id} from now on`);
  };

  const steps: Record<string, (...args: number[]) => void | Promise<void>> = {
    record(d = 0, t = 0) {
      const tab = tabOf(d, t);
      if (!tab?.store) return;
      let event;
      try { event = tab.store.record('theory', answer); }
      catch (error) {
        // A generation change noticed inside this tap reloads before accepting the answer.
        if (tab.dead) return;
        throw error;
      }
      say(`  ${tab.name} records ${event.id}`);
      born(tab.device, event.id, !tab.device.diskFails);
    },
    /** An event as a restored code or another build made it. One in four is one the server can never hold. */
    made(d = 0, t = 0, kind = 0) {
      const tab = tabOf(d, t);
      if (!tab?.store) return;
      const id = `d${tab.device.index}m${tab.device.made++}`;
      if (kind % 4 === 0) {
        unfit.add(id);
        for (const server of servers.values()) server.unfit.add(id);
      }
      const event: CarriedEvent = { course: 'theory', event: { id, type: 'hint', day: '2026-12-23', at: 1 } };
      say(`  ${tab.name} is handed ${id}${unfit.has(id) ? ', which the server can never hold' : ''}`);
      void tab.store.merge([event]);
      born(tab.device, id, false);
    },
    ask(d = 0, t = 0) {
      const tab = tabOf(d, t);
      if (tab?.run && !tab.run.stopped) ask(tab.run);
    },
    pass: (which = 0) => advance([1, 500, 5000, 25_000, 31_000, ROUND, 300_000][which % 7] as number),
    release: (index = 0, how = 0) => (pending.length > 0 ? release(index % pending.length, [0, 0, 0, 1, 2][how % 5] as number) : undefined),
    drain,
    open(d = 0, who = 0) {
      const device = devices[d % devices.length] as Device;
      if (device.tabs.length >= 3) return;
      // Signed in to the first account, to another, or to none.
      const wants = who === 0 ? (names[0] as string) : who % 4 === 3 ? null : (names[(who >> 2) % names.length] as string);
      openTab(device, wants);
    },
    close(d = 0, t = 0) {
      const tab = tabOf(d, t);
      if (tab) kill(tab);
    },
    reload(d = 0, t = 0) {
      const tab = tabOf(d, t);
      if (!tab) return;
      const wants = tab.run && !tab.run.stopped ? tab.run.account : tab.wants;
      kill(tab);
      openTab(tab.device, wants);
    },
    net(d = 0, on = 0) {
      const device = devices[d % devices.length] as Device;
      device.online = on % 3 !== 0;
      say(`  device ${device.index} is ${device.online ? 'online' : 'offline'}`);
    },
    disk(d = 0, ok = 0) {
      const device = devices[d % devices.length] as Device;
      device.diskFails = ok % 3 === 0;
      for (const tab of device.tabs) tab.raw.failWrites = device.diskFails;
      say(`  device ${device.index} ${device.diskFails ? 'can\'t save' : 'can save'}`);
    },
    diskOnPull(d = 0, page = 0) {
      const device = devices[d % devices.length] as Device;
      diskOnPull.set(device, 1 + page % 3);
      say(`  device ${device.index} will refuse a save on pull page ${1 + page % 3}`);
    },
    local(d = 0, ok = 0) {
      const device = devices[d % devices.length] as Device;
      device.blocked = ok % 3 === 0;
      say(`  device ${device.index}'s localStorage ${device.blocked ? 'is blocked' : 'works'}`);
    },
    /** Loses what sync keeps, the device's account, saved progress, or all of it: with the tabs open, or between two visits. */
    lose(d = 0, what = 0) {
      const device = devices[d % devices.length] as Device;
      const between = what % 10 >= 5;
      const signedIn = device.tabs.map((tab) => (tab.run && !tab.run.stopped ? tab.run.account : tab.wants));
      if (between) for (const tab of [...device.tabs]) kill(tab);
      const kind = what % 5;
      if (kind === 0 || kind === 2 || kind === 4) for (const key of [...device.local.keys()]) if (key.startsWith(SYNC_PREFIX)) device.local.delete(key);
      if (kind === 1 || kind === 2 || kind === 4) device.local.delete(SYNC_DEVICE_KEY);
      if (kind === 3 || kind === 4) {
        device.home.texts.clear();
        device.mine.clear();
        stale.add(device);
        // A save a tab had not heard of yet is gone with the rest.
        for (const tab of device.tabs) tab.unheard.length = 0;
      }
      say(`  device ${device.index} loses ${['what sync kept', 'its account', 'all of localStorage', 'its saved progress', 'everything'][kind] as string}${between ? ' between two visits' : ''}`);
      if (between && signedIn.length > 0) openTab(device, signedIn[0] ?? null);
    },
    refuse(d = 0, which = 0) {
      const device = devices[d % devices.length] as Device;
      const onServer = new Set([...servers.values()].flatMap((server) => server.held.map(({ id }) => id)));
      const open = [...holds(device)].filter((id) => !onServer.has(id) && !refused.has(id) && !unfit.has(id)).sort();
      const id = open[which % Math.max(1, open.length)];
      if (id === undefined) device.refuseNext = true;
      else refuse(id);
    },
    /** A refused event's day comes. */
    allow(which = 0) {
      const id = [...refused].sort()[which % Math.max(1, refused.size)];
      if (id === undefined) return;
      refused.delete(id);
      for (const server of servers.values()) server.refuses.delete(id);
      say(`  the server takes ${id} from now on`);
    },
    auth(d = 0, t = 0, ok = 0) {
      const tab = tabOf(d, t);
      if (!tab) return;
      tab.ended = ok % 2 === 0;
      say(`  ${tab.name}'s sign-in ${tab.ended ? 'ends' : 'is good again'}`);
    },
    stop(d = 0, t = 0) {
      const tab = tabOf(d, t);
      if (tab) stop(tab);
    },
    /** A preserving sign-out, such as No to a second account. Settings erase is separate. */
    out(d = 0, t = 0, clear = 0) {
      const tab = tabOf(d, t);
      if (!tab) return;
      const name = tab.run?.account;
      stop(tab);
      tab.run = null;
      tab.wants = null;
      if (name !== undefined && clear % 2 === 0 && !tab.device.blocked) {
        tab.device.local.delete(SYNC_PREFIX + name);
      }
      say(`  ${tab.name} signs out`);
    },
    async erase(d = 0, t = 0, racing = 0) {
      const tab = tabOf(d, t);
      if (!tab?.store || !tab.run || tab.run.stopped) return;
      const device = tab.device;
      if (!device.online || device.diskFails || device.blocked || hold || pending.some((request) => request.tab.device === device)) return;
      const name = tab.run.account;
      if (tab.run.sync.problem() !== null) return;
      for (const other of device.tabs) stop(other);
      const beforeServer = new Set((servers.get(name)?.held ?? []).map(({ id }) => id));
      let erased = new Set<string>();
      let volatile: string[] = [];
      let committed = false;
      for (let round = 0; round < 3; round++) {
        startOn(tab, name);
        const final = (tab.run as SyncRun).sync;
        const saving = final.now();
        await drain();
        await saving;
        // This is the last network response before the local step. Another tab can answer here.
        const other = device.tabs.find((other) => other !== tab && other.store && !other.dead);
        if (other && round < racing % 4) {
          steps['record']?.(d, device.tabs.indexOf(other));
          count('answers during sign-out saves');
        }
        let missing = false;
        try {
          if (final.problem() !== null) break;
          committed = await tab.store.erase(() => {
            missing = !final.holds(tab.store?.carried() ?? []);
            if (missing) return false;
            erased = new Set([...stored(device), ...inTab(tab)]);
            volatile = [...holds(device)].filter((id) => !erased.has(id));
            return true;
          });
        } catch {
          // The network save can reveal a disk failure. A precommit failure refuses sign-out.
          committed = false;
        } finally { stop(tab); }
        if (committed || !missing) break;
        count('sign-out rechecks');
      }
      if (!committed) {
        startOn(tab, name);
        count('refused device erases');
        return;
      }
      const onServer = new Set((servers.get(name)?.held ?? []).map(({ id }) => id));
      for (const id of beforeServer) if (!onServer.has(id)) fault('erased-server-event', `erasing device ${device.index} removed ${id} from the server`);
      for (const id of erased) {
        if (!onServer.has(id)) fault('erased-unsent', `device ${device.index} erased ${id}, absent from its account`);
        device.mine.delete(id);
      }
      // Only another tab's memory can hold these. This tab cannot save or promise them.
      for (const id of volatile) device.mine.delete(id);
      for (const key of [...device.local.keys()]) if (key === SYNC_DEVICE_KEY || key.startsWith(SYNC_PREFIX)) device.local.delete(key);
      for (const other of [...device.tabs]) kill(other);
      openTab(device, null);
      count('confirmed device erases');
      say(`  device ${device.index} erases its confirmed account copy`);
    },
    in(d = 0, t = 0, who = 0) {
      const tab = tabOf(d, t);
      if (!tab) return;
      const name = names[who % names.length] as string;
      stop(tab);
      tab.run = null;
      if (tab.store) startOn(tab, name);
      else tab.wants = name;
    },
    /** The learner says yes: this device's progress may go to the account that is signed in. */
    yes(d = 0, t = 0, again = 0) {
      const tab = tabOf(d, t);
      if (!tab?.run || tab.run.stopped || tab.device.blocked || tab.run.sync.problem() !== 'other-account') return;
      const name = tab.run.account;
      say(`  the learner says yes on ${tab.name}: the device is ${name}'s`);
      count('times the learner said yes');
      setKey(tab.device, name, 'learner');
      if (again % 2 === 0) {
        stop(tab);
        startOn(tab, name);
      } else ask(tab.run);
    },
    lag(which = 0) {
      const lag = [0, 0, 1000, 30_000, SETTLE_MS - 1000, SETTLE_MS][which % 6] as number;
      for (const server of servers.values()) server.limits.lag = lag;
      say(`  the server shows a write ${lag} ms after its stamp`);
    },
    hold(on = 0) {
      hold = on % 2 === 0;
      say(`  requests are ${hold ? 'held' : 'answered at once'}`);
    },
    arm(d = 0, t = 0) {
      const tab = tabOf(d, t);
      if (tab) tab.armed = true;
    },
    /** A tab's saves stop reaching the device's other tabs for a while, and then all reach them. */
    deaf(d = 0, on = 0) {
      const device = devices[d % devices.length] as Device;
      device.deaf = on % 2 === 0;
      say(`  device ${device.index}'s tabs ${device.deaf ? 'stop hearing' : 'hear'} of each other's saves`);
      if (!device.deaf) hear(device);
    },
    /** A backup code from one device is restored on another: the same events on both, and sync had no part in it. */
    copy(from = 0, d = 0, t = 0) {
      const source = devices[from % devices.length] as Device;
      const tab = tabOf(d, t);
      const events = source.tabs.find((other) => other.store)?.store?.carried();
      if (!tab?.store || !events || source === tab.device) return;
      const had = holds(tab.device);
      say(`  ${tab.name} restores a backup code from device ${source.index}`);
      void tab.store.merge(events);
      for (const { event } of events) if (!had.has(event.id)) born(tab.device, event.id, false);
    },
    /**
     * The device's clock is set back between two visits: every tab is opened again with the
     * new one. A tab left open would keep the old clock, ahead of a newer tab's, which is the
     * known limit of a clock that jumps forward.
     */
    back(d = 0, which = 0) {
      const device = devices[d % devices.length] as Device;
      device.offset -= [1000, 60_000, 3_600_000][which % 3] as number;
      say(`  device ${device.index}'s clock is set back, and its tabs are opened again`);
      for (const tab of [...device.tabs]) {
        const wants = tab.run && !tab.run.stopped ? tab.run.account : tab.wants;
        kill(tab);
        openTab(device, wants);
      }
    },
  };

  /** The rules that hold after every step. */
  const check = () => {
    // With no request of the device's on its way, every step of its tabs has run to its end.
    for (const synced of runs) {
      if (synced.stopped || synced.tab.dead || pending.some((request) => request.tab.device === synced.tab.device && !request.tab.dead)) continue;
      if (synced.sync.problem() === null && synced.owes) fault('owed-pull', `${synced.tab.name} says nothing is wrong, and the pull it was asked for never reached its end`);
    }
    const onServer = new Map([...servers].map(([name, server]) => [name, new Set(server.held.map(({ id }) => id))]));
    for (const [name, ids] of onServer) for (const id of ids) if (!allowed.get(id)?.has(name)) fault('mixed-accounts', `${name}'s server holds ${id}, which no device that joined ${name} held`);
    for (const device of devices) {
      for (const [key, text] of device.local) {
        if (!key.startsWith(SYNC_PREFIX)) continue;
        const ids = onServer.get(key.slice(SYNC_PREFIX.length));
        const { sent } = JSON.parse(text) as { sent: string[] };
        for (const id of sent) if (!ids?.has(id)) fault('sent-not-held', `device ${device.index} says ${key.slice(SYNC_PREFIX.length)}'s server holds ${id}, and it doesn't`);
      }
      const saved = stored(device);
      for (const [id, was] of device.mine) {
        if (saved.has(id)) device.mine.set(id, true);
        else if (was) fault('lost-own-event', `device ${device.index} made ${id} and saved it, and its saved progress no longer holds it`);
        // Made while the device couldn't save, and gone with the last tab that held it.
        else if (!device.tabs.some((tab) => inTab(tab).includes(id))) device.mine.delete(id);
      }
    }
  };

  /** Everything is put right, a few syncs go by with more than a minute between, and then the rules for a world at rest are checked. */
  const rest = async () => {
    say('rest');
    hold = false;
    diskOnPull.clear();
    for (const device of devices) {
      device.online = true;
      device.blocked = false;
      device.diskFails = false;
      device.deaf = false;
      hear(device);
      for (const tab of device.tabs) {
        tab.raw.failWrites = false;
        tab.ended = false;
        tab.armed = false;
      }
    }
    await drain();
    for (const device of stale) {
      for (const tab of [...device.tabs]) {
        const wants = tab.run && !tab.run.stopped ? tab.run.account : tab.wants;
        kill(tab);
        openTab(device, wants);
      }
    }
    // A page that remembers the account its device lost puts it back at its next sync.
    for (const synced of runs) if (!synced.stopped && !synced.tab.dead) ask(synced);
    await settle();
    // Every device that has joined an account has a tab signed in to it.
    for (const device of devices) {
      const key = keyOf(device);
      if (key === null) continue;
      if (device.tabs.some((tab) => tab.wants === key || (tab.run && !tab.run.stopped && tab.run.account === key))) continue;
      const [tab] = device.tabs;
      if (!tab) openTab(device, key);
      else {
        stop(tab);
        tab.run = null;
        if (tab.store) startOn(tab, key);
        else tab.wants = key;
      }
    }
    await settle();
    // A store that couldn't save tries again at its next change. A tab whose sync brings it none gets an empty one here, as the learner's next answer would be.
    for (const device of devices) for (const tab of device.tabs) if (!tab.run || tab.run.stopped || tab.run.account !== keyOf(device)) void tab.store?.merge([]);
    await settle();
    const live = () => runs.filter((synced) => !synced.stopped && !synced.tab.dead);
    const startRead = new Map(live().map((synced) => [synced, synced.read]));
    // A few syncs, then the hour after which refused events are sent again, then a few more.
    for (let round = 0; round < ROUNDS + 3; round++) {
      await advance(round === ROUNDS ? RETRY_MS : ROUND);
      for (const synced of live()) ask(synced);
      await settle();
      check();
    }
    for (const synced of runs) if (!synced.tab.dead && synced.asked.some((mark) => !mark.done)) fault('never-ends', `a sync asked of ${synced.tab.name} never ended`);
    // At rest: one more sync reads no document and sends nothing.
    const before = { read: new Map(live().map((synced) => [synced, synced.read])), pushes: stats.pushes ?? 0 };
    await advance(ROUND);
    for (const synced of live()) ask(synced);
    await settle();
    for (const [synced, read] of before.read) if (synced.read !== read) fault('reads-at-rest', `${synced.tab.name} read ${synced.read - read} documents with nothing new on the server`);
    if ((stats.pushes ?? 0) !== before.pushes) fault('pushes-at-rest', `${(stats.pushes ?? 0) - before.pushes} pushes went up with nothing new to send`);

    for (const [name, server] of servers) {
      const onServer = new Set(server.held.map(({ id }) => id));
      for (const device of devices) {
        if (keyOf(device) !== name) continue;
        const kept = stored(device);
        for (const id of onServer) if (!kept.has(id)) fault('not-converged', `device ${device.index} lacks ${id}, which ${name}'s server holds`);
        let held = false;
        for (const id of kept) {
          if (onServer.has(id) || unfit.has(id)) continue;
          if (refused.has(id)) held = true;
          else fault('not-converged', `${name}'s server lacks ${id}, which device ${device.index} holds and the server would take`);
        }
        for (const tab of device.tabs) {
          const mine = inTab(tab).sort();
          if (mine.join() !== [...kept].sort().join()) fault('not-converged', `${tab.name} holds ${mine.length} events and its device's saved progress holds ${kept.size}`);
          if (!tab.run || tab.run.stopped || tab.run.account !== name) continue;
          const problem = tab.run.sync.problem();
          if (problem !== (held ? 'refused' : null)) fault('wrong-problem', `${tab.name} says ${String(problem)} at rest, and ${held ? 'it holds an event the server refuses' : 'nothing is wrong'}`);
          // To get here a sync reads the log once, and each entry once more when it settles.
          const read = tab.run.read - (startRead.get(tab.run) ?? 0);
          count('most documents read coming to rest, in logs', 0);
          stats['most documents read coming to rest, in logs'] = Math.max(stats['most documents read coming to rest, in logs'] ?? 0, onServer.size === 0 ? 0 : read / onServer.size);
          if (read > READS_BOUND * onServer.size) fault('reads-bound', `${tab.name} read ${read} documents coming to rest, and ${name}'s server holds ${onServer.size}`);
        }
      }
    }
    for (const device of devices) {
      for (const tab of device.tabs) {
        if (!tab.run || tab.run.stopped || tab.run.account === keyOf(device)) continue;
        if (tab.run.sync.problem() !== 'other-account') fault('wrong-problem', `${tab.name} is signed in to ${tab.run.account} on ${String(keyOf(device))}'s device and says ${String(tab.run.sync.problem())}`);
      }
    }
    if (faults.length > 0) return;
    // The next visit: every tab is opened again. What sync kept is enough to read no document, and only a refused event is sent, once.
    say('the next visit');
    const kept = devices.map((device) => [...stored(device)].sort().join());
    const sentBefore = pushed.length;
    for (const device of devices) {
      for (const tab of [...device.tabs]) {
        const wants = tab.run && !tab.run.stopped ? tab.run.account : null;
        kill(tab);
        openTab(device, wants);
      }
    }
    await settle();
    await advance(ROUND);
    for (const synced of live()) ask(synced);
    await settle();
    for (const synced of live()) if (synced.read > 0) fault('reads-next-visit', `${synced.tab.name} read ${synced.read} documents on a new visit with nothing new on the server`);
    for (const ids of pushed.slice(sentBefore)) if (!ids.every((id) => refused.has(id))) fault('pushes-next-visit', `a new visit sent ${ids.join(' ')} with nothing new to send`);
    devices.forEach((device, index) => {
      if ([...stored(device)].sort().join() !== kept[index]) fault('not-converged', `device ${index}'s saved progress changed on a new visit with nothing new anywhere`);
    });
  };

  try {
    for (at = 0; at < script.ops.length; at++) {
      const [name, ...args] = script.ops[at] as Op;
      say(`${at} ${name} ${args.join(' ')}`);
      count(`step ${name}`);
      await steps[name]?.(...args);
      await settle();
      check();
      if (faults.length > 0) break;
    }
    if (faults.length === 0) await rest();
    if (faults.length === 0) check();
  } catch (error) {
    faults.push({ code: 'model-error', message: error instanceof Error ? (error.stack ?? error.message) : String(error) });
  } finally {
    timers.restore();
  }
  const [first] = faults;
  if (!first) return { ok: true, trace, stats };
  return { ok: false, code: first.code, message: first.message, at, trace, stats };
}

/** The most documents one sync may read coming to rest, in server logs. `tests/sync/README.md` says where the number comes from. */
export const READS_BOUND = 3;

/**
 * The smallest script found that still breaks the same rule: steps are taken out, half of
 * what is left at a time and then one by one, for as long as the rule still breaks.
 */
export async function shrink(script: Script, code: string, options: PlayOptions = {}): Promise<Script> {
  let ops = [...script.ops];
  const breaks = async (candidate: readonly Op[]) => {
    const outcome = await play({ ...script, ops: candidate }, { ...options, trace: false });
    return !outcome.ok && outcome.code === code;
  };
  // Nothing after the step it broke at matters.
  const first = await play(script, { ...options, trace: false });
  if (!first.ok && first.at !== undefined && first.at < ops.length && (await breaks(ops.slice(0, first.at + 1)))) ops = ops.slice(0, first.at + 1);
  for (let size = Math.ceil(ops.length / 2); size >= 1; ) {
    let cut = false;
    for (let from = 0; from < ops.length; ) {
      const without = [...ops.slice(0, from), ...ops.slice(from + size)];
      if (await breaks(without)) {
        ops = without;
        cut = true;
      } else from += size;
    }
    if (size === 1 && !cut) break;
    size = size === 1 ? 1 : Math.ceil(size / 2);
  }
  // Smaller numbers read more easily, where the rule still breaks with them.
  for (let index = 0; index < ops.length; index++) {
    const [name, ...args] = ops[index] as Op;
    for (let arg = 0; arg < args.length; arg++) {
      for (const small of [0, 1, 2]) {
        if ((args[arg] as number) <= small) break;
        const tried: Op = [name, ...args.slice(0, arg), small, ...args.slice(arg + 1)];
        const candidate = [...ops.slice(0, index), tried, ...ops.slice(index + 1)];
        if (await breaks(candidate)) {
          ops = candidate;
          args[arg] = small;
          break;
        }
      }
    }
  }
  return { ...script, ops };
}

/** A script as lines a person can read, and its JSON, to play again with `play`. */
export function describe(script: Script): string {
  const { setup } = script;
  return [`seed ${script.seed}: ${setup.devices} devices, ${setup.accounts} accounts, pages of ${setup.pullPage}, batches of ${setup.pushBatch}${setup.noLocks ? `, no Web Locks on devices ${[0, 1, 2].filter((device) => (setup.noLocks >> device) & 1).join(' and ')}` : ''}`, ...script.ops.map((op, index) => `  ${index} ${op.join(' ')}`), JSON.stringify(script)].join('\n');
}
