/**
 * The dev hook: what a scripted run or a person at the console uses to put the app in a
 * known state and to move its date. It exists only outside a production build, because
 * seeding replaces saved progress.
 *
 *   ridgesongDev.states                 every state's name and what it should show
 *   await ridgesongDev.seed('review-due')   replace saved progress with that state, then reload
 *   ridgesongDev.shiftDays(1)           move the app's date a day on, then reload
 *   ridgesongDev.setNow('2026-12-25T09:00')
 *   ridgesongDev.reset()                back to the real date
 *   ridgesongDev.clear()                forget saved progress
 *
 * The address does the same before the app starts: `?seed=review-due`, `?days=3`,
 * `?now=2026-12-25T09:00`. With `?seed=`, `?name=Sam` gives the seeded learner that name.
 * The hook takes those words out of the address once it has used them, so a reload doesn't
 * seed again.
 *
 * The date offset lives in `sessionStorage`, so it lasts through reloads in one tab and
 * never reaches another tab or another visit.
 */
import type { Clock } from '../core/controller';
import type { ProgressEvent } from '../core/events';
import { ERASE_KEY, STORAGE_KEY, UNREADABLE_KEY } from '../core/storage';
import type { CourseSpec } from '../engine';
import { shiftClock } from './clocks';
import { SEED_STATES, seed } from './seed';

/** Where the date offset is kept, in milliseconds. */
export const OFFSET_KEY = 'ridgesong.dev.clockOffset';

const DAY_MS = 86_400_000;

export interface DevTools {
  readonly states: readonly { readonly name: string; readonly about: string }[];
  /** Replaces saved progress with a named state that ends now, by the shifted date, and returns its log. `named` is a name the learner has given. Reload after it. */
  seed(name: string, named?: string): Promise<readonly ProgressEvent[]>;
  /** Removes saved progress. Reload after it. */
  clear(): void;
  /** The app's clock: the device clock plus the offset. The host hands this to the store. */
  now(): number;
  /** The offset in milliseconds. */
  offset(): number;
  shiftDays(days: number): void;
  /** Sets the app's date and time. Takes epoch milliseconds or text `Date.parse` reads. */
  setNow(when: number | string): void;
  /** Back to the device's own date. */
  reset(): void;
  /** A clock for `ctx.clock`: the host's own, with the date moved. */
  clock(base: Clock): Clock;
}

/** The parts of a page the hook touches. A test passes stand-ins. */
export interface DevPage {
  readonly localStorage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;
  readonly sessionStorage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  /** The device clock. */
  deviceNow(): number;
}

export function createDevTools(page: DevPage, course: CourseSpec): DevTools {
  const offset = () => {
    const stored = Number(page.sessionStorage.getItem(OFFSET_KEY));
    return Number.isFinite(stored) ? stored : 0;
  };
  const setOffset = (ms: number) => {
    if (ms === 0) page.sessionStorage.removeItem(OFFSET_KEY);
    else page.sessionStorage.setItem(OFFSET_KEY, String(ms));
  };
  const now = () => page.deviceNow() + offset();
  /** Events a page recorded and had not saved yet would be merged into whatever is stored next. */
  const emptyJournal = () => {
    const keys: string[] = [];
    for (let index = 0; index < page.localStorage.length; index++) {
      const key = page.localStorage.key(index);
      if (key?.startsWith(STORAGE_KEY) || key === ERASE_KEY) keys.push(key);
    }
    for (const key of keys) page.localStorage.removeItem(key);
  };
  return {
    states: SEED_STATES.map(({ name, about }) => ({ name, about })),
    async seed(name, named) {
      const seeded = await seed(name, { course, now: now(), ...(named ? { name: named } : {}) });
      page.localStorage.removeItem(UNREADABLE_KEY);
      emptyJournal();
      if (seeded.text === null) page.localStorage.removeItem(STORAGE_KEY);
      else page.localStorage.setItem(STORAGE_KEY, seeded.text);
      return seeded.events;
    },
    clear() {
      page.localStorage.removeItem(STORAGE_KEY);
      page.localStorage.removeItem(UNREADABLE_KEY);
      emptyJournal();
    },
    now,
    offset,
    shiftDays: (days) => setOffset(offset() + days * DAY_MS),
    setNow(when) {
      const at = typeof when === 'number' ? when : Date.parse(when);
      if (!Number.isFinite(at)) throw new Error(`"${String(when)}" is not a date`);
      setOffset(at - page.deviceNow());
    },
    reset: () => setOffset(0),
    clock: (base) => shiftClock(base, offset),
  };
}

/**
 * Applies what the address asks for, in this order: the date, then the seed, so a state
 * seeded with `?now=` ends at that moment. Returns the query with those words taken out.
 */
export async function applyAddress(tools: DevTools, search: string): Promise<string> {
  const params = new URLSearchParams(search);
  const when = params.get('now');
  const days = params.get('days');
  const state = params.get('seed');
  const named = params.get('name');
  if (when !== null) tools.setNow(/^\d+$/.test(when) ? Number(when) : when);
  if (days !== null) {
    const count = Number(days);
    if (!Number.isFinite(count)) throw new Error(`"${days}" is not a number of days`);
    tools.shiftDays(count);
  }
  if (state !== null) await tools.seed(state, named ?? undefined);
  for (const used of ['now', 'days', 'seed', 'name']) params.delete(used);
  const rest = params.toString();
  return rest ? `?${rest}` : '';
}

declare global {
  interface Window {
    ridgesongDev?: DevTools;
  }
}

/** Installs the hook on a real page and applies the address. The app's entry awaits this before it opens the store. */
export async function installDev(win: Window, course: CourseSpec): Promise<DevTools> {
  const tools = createDevTools(
    {
      localStorage: win.localStorage,
      sessionStorage: win.sessionStorage,
      deviceNow: () => Date.now(),
    },
    course,
  );
  win.ridgesongDev = tools;
  const rest = await applyAddress(tools, win.location.search);
  if (rest !== win.location.search) win.history.replaceState(win.history.state, '', `${win.location.pathname}${rest}${win.location.hash}`);
  return tools;
}
