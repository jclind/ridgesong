/**
 * A stand-in for the server's side of accounts, with no server behind it: for a deploy
 * preview and a dev build, where there is no Apple button yet and nothing to sign in to. It
 * keeps who is signed in, and each account's events, in the page's own `localStorage`, so
 * every state of the account's screens can be tried and nothing is sent anywhere.
 *
 * A dev build has it only once its address asks, with `?account=` and a state. It can also
 * run on Firebase's emulators, which is the real code with a made-up way in:
 * `?server=emulator`, and `?apple=` and a name to say which learner signs in.
 */
import { AccountError } from '../core/account';
import type { AccountFailure } from '../core/account';
import type { CarriedEvent } from '../core/storage';
import type { Server } from '../account/server';
import { LASTING_DAYS } from '../account/lasting';
import { ACCOUNT_KEY, HALT_KEY, TROUBLE_KEY } from '../account/web';
import { SYNC_DEVICE_KEY } from '../sync/memory';
import { RemoteError } from '../sync/remote';
import type { Entry, Remote, RemoteFailure } from '../sync/remote';

/** Who is signed in, as the stand-in keeps it. */
export const SESSION_KEY = 'ridgesong.standin.session';
/** The start of the key an account's events are under. */
export const EVENTS_PREFIX = 'ridgesong.standin.events.';
/** Accounts that were deleted, so the same learner is somebody new after. */
export const GONE_KEY = 'ridgesong.standin.gone';
/** Accounts marked as being deleted. Nothing is added to one from then on, and the mark is never taken away. */
export const LEAVING_KEY = 'ridgesong.standin.leaving';
/** What a try link asked to go wrong, kept for the tab. */
export const FAULTS_KEY = 'ridgesong.standin.faults';
/** Which learner the made-up way in signs in, kept for the tab. Left out, `first`. */
export const APPLE_KEY = 'ridgesong.standin.apple';
/** Whether the stand-in says the way in will show once more, kept for the tab. */
export const ASKS_KEY = 'ridgesong.standin.asks';
/** Set for the tab once its address has asked for accounts. Until then a dev build has none, as a production build has none. */
export const ON_KEY = 'ridgesong.standin.on';
/** Set for the tab when the dev build runs on Firebase's emulators. */
export const EMULATOR_KEY = 'ridgesong.standin.emulator';


/** What a try link can ask to go wrong: signing in, sync, or the delete. */
export interface Faults {
  readonly signIn?: AccountFailure;
  readonly sync?: RemoteFailure;
  readonly remove?: AccountFailure;
}

interface Held {
  readonly id: string;
  readonly course: string;
  readonly text: string;
  readonly at: number;
}

/** The parts of a page the stand-in touches. A test passes its own. */
export interface StandInPage {
  readonly localStorage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  readonly sessionStorage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  /** Hears another tab change `localStorage`. */
  addEventListener?(type: 'storage', listener: (event: StorageEvent) => void): void;
  removeEventListener?(type: 'storage', listener: (event: StorageEvent) => void): void;
}

const json = <Value>(text: string | null, otherwise: Value): Value => {
  try {
    return text === null ? otherwise : (JSON.parse(text) as Value);
  } catch {
    return otherwise;
  }
};

/** The account a learner's name stands for. A learner whose account was deleted is a new one. */
export function standInUid(page: StandInPage, name: string): string {
  const gone = json<string[]>(page.localStorage.getItem(GONE_KEY), []);
  for (let made = 1; ; made++) {
    const uid = made === 1 ? `stand-in-${name}` : `stand-in-${name}-${made}`;
    if (!gone.includes(uid)) return uid;
  }
}

export function standInServer(page: StandInPage): Server {
  const faults = (): Faults => json<Faults>(page.sessionStorage.getItem(FAULTS_KEY), {});
  const current = () => page.localStorage.getItem(SESSION_KEY);
  const watchers = new Set<(account: string | null) => void>();
  const set = (account: string | null) => {
    if (account === null) page.localStorage.removeItem(SESSION_KEY);
    else page.localStorage.setItem(SESSION_KEY, account);
    for (const changed of [...watchers]) changed(account);
  };
  const who = () => page.sessionStorage.getItem(APPLE_KEY) ?? 'first';
  const held = (uid: string) => json<Held[]>(page.localStorage.getItem(EVENTS_PREFIX + uid), []);
  const leaving = () => json<string[]>(page.localStorage.getItem(LEAVING_KEY), []);
  /** The account's events, as the rules let this page at them: only while it is signed in as that account. */
  const allowed = (uid: string) => {
    const fault = faults().sync;
    if (fault) throw new RemoteError(fault);
    if (current() !== uid) throw new RemoteError('refused');
  };
  const remote = (uid: string): Remote => ({
    weigh: ({ event }) => JSON.stringify(event).length,
    push(list) {
      return Promise.resolve().then(() => {
        allowed(uid);
        // Nothing is added to an account that is marked as being deleted.
        if (leaving().includes(uid)) throw new RemoteError('refused');
        const events = held(uid);
        const at = Date.now();
        for (const { course, event } of list) if (!events.some(({ id }) => id === event.id)) events.push({ id: event.id, course, text: JSON.stringify(event), at });
        page.localStorage.setItem(EVENTS_PREFIX + uid, JSON.stringify(events));
      });
    },
    pull(after, size) {
      return Promise.resolve().then((): Entry[] => {
        allowed(uid);
        const from = after === null ? 0 : Number(after) + 1;
        return held(uid)
          .map((entry, index) => ({ entry, index }))
          .slice(Number.isInteger(from) && from >= 0 ? from : 0)
          .slice(0, size)
          .map(({ entry, index }) => {
            const event = json<CarriedEvent['event'] | null>(entry.text, null);
            return { cursor: String(index), at: entry.at, event: event ? { course: entry.course, event } : null };
          });
      });
    },
    latest() {
      return Promise.resolve().then(() => {
        allowed(uid);
        return held(uid).at(-1)?.at ?? null;
      });
    },
  });
  return {
    identity: {
      asks: page.sessionStorage.getItem(ASKS_KEY) === '1',
      current,
      watch(changed) {
        watchers.add(changed);
        const heard = (event: StorageEvent) => {
          if (event.key === SESSION_KEY || event.key === null) changed(current());
        };
        page.addEventListener?.('storage', heard);
        return () => {
          watchers.delete(changed);
          page.removeEventListener?.('storage', heard);
        };
      },
      signIn() {
        const fault = faults().signIn;
        if (fault) return Promise.reject(new AccountError(fault));
        const account = standInUid(page, who());
        set(account);
        return Promise.resolve(account);
      },
      signOut() {
        set(null);
        return Promise.resolve();
      },
      confirm() {
        const account = current();
        if (account === null) return Promise.resolve('ended');
        if (!json<string[]>(page.localStorage.getItem(GONE_KEY), []).includes(account)) return Promise.resolve('stands');
        set(null);
        return Promise.resolve('gone');
      },
      again(asked) {
        return current() === asked ? Promise.resolve() : Promise.reject(new AccountError('failed'));
      },
      // The stand-in has nobody to tell.
      revoke: (asked) => (current() === asked ? Promise.resolve() : Promise.reject(new AccountError('failed'))),
      remove(asked) {
        const fault = faults().remove;
        if (fault) return Promise.reject(new AccountError(fault));
        const account = current();
        if (account === null || account !== asked) return Promise.reject(new AccountError('failed'));
        page.localStorage.setItem(GONE_KEY, JSON.stringify([...json<string[]>(page.localStorage.getItem(GONE_KEY), []), account]));
        set(null);
        return Promise.resolve();
      },
    },
    remote,
    // The stand-in's mark, which its own pushes are refused by, as the rules refuse them.
    mark(uid) {
      if (current() !== uid) return Promise.reject(new AccountError('failed'));
      if (!leaving().includes(uid)) page.localStorage.setItem(LEAVING_KEY, JSON.stringify([...leaving(), uid]));
      return Promise.resolve();
    },
    marked: (uid) => Promise.resolve(leaving().includes(uid)),
    erase(uid) {
      return Promise.resolve().then(() => {
        allowed(uid);
        // The delete a try link asked to fail goes no further than this.
        if (faults().remove) throw new RemoteError(faults().remove === 'offline' ? 'offline' : 'failed');
        page.localStorage.removeItem(EVENTS_PREFIX + uid);
      });
    },
  };
}

/**
 * The server a dev build loads, or `null` for a tab whose address never asked for accounts.
 * A dev build is what the browser checks run, and they check the app as a production build
 * has it, which is with no accounts. So accounts are off until the address says `?account=`,
 * `?server=`, or `?apple=`, and then on for the tab. `?account=off` turns them off again.
 *
 * `?account=` and a name from `STAND_IN_STATES` puts the stand-in in that state first, as a
 * preview's try link does. `?server=emulator` runs on Firebase's emulators in its place, and
 * `?server=window` does with the site's own sign-in window as the way in.
 * All three words are taken out of the address.
 */
export function devServer(win: Window, emulator: () => Promise<{ emulatorServer(who: () => string): Promise<Server>; emulatorWindowServer(): Promise<Server> }>): (() => Promise<Server>) | null {
  const page: ResetPage = win;
  const params = new URLSearchParams(win.location.search);
  const asked = params.get('server');
  const apple = params.get('apple');
  const state = params.get('account');
  if (state === 'off') {
    resetStandIn(page);
    page.sessionStorage.removeItem(ON_KEY);
  } else if (state !== null) {
    const setup = STAND_IN_STATES[state];
    if (!setup) throw new Error(`ridgesong: no account state named "${state}". There is ${Object.keys(STAND_IN_STATES).join(', ')}, and off`);
    resetStandIn(page, setup);
  }
  if ((state !== null && state !== 'off') || asked !== null || apple !== null) page.sessionStorage.setItem(ON_KEY, '1');
  if (asked !== null) {
    if (asked === 'emulator') page.sessionStorage.setItem(EMULATOR_KEY, '1');
    else if (asked === 'window') page.sessionStorage.setItem(EMULATOR_KEY, 'window');
    else page.sessionStorage.removeItem(EMULATOR_KEY);
  }
  if (apple !== null) page.sessionStorage.setItem(APPLE_KEY, apple);
  for (const used of ['server', 'apple', 'account']) params.delete(used);
  const rest = params.toString();
  const search = rest ? `?${rest}` : '';
  if (search !== win.location.search) win.history.replaceState(win.history.state, '', `${win.location.pathname}${search}${win.location.hash}`);
  if (page.sessionStorage.getItem(ON_KEY) !== '1') return null;
  const who = () => page.sessionStorage.getItem(APPLE_KEY) ?? 'first';
  const onEmulator = page.sessionStorage.getItem(EMULATOR_KEY);
  if (onEmulator === 'window') return async () => (await emulator()).emulatorWindowServer();
  return onEmulator === '1' ? async () => (await emulator()).emulatorServer(who) : () => Promise.resolve(standInServer(page));
}

/** What a try link sets up: who is signed in as the page opens, which account the device joined before, and what goes wrong. */
export interface StandInSetup {
  /** True to say `again` will show the way in once more, as Apple's does. The stand-in still shows nothing. */
  readonly asks?: boolean;
  /** True for the learner `first` already signed in. */
  readonly signedIn?: boolean;
  /** An account the device's progress joined on an earlier visit. */
  readonly joined?: string;
  readonly faults?: Faults;
  /** True for a save that has already gone wrong on enough days to be shown. With `faults.sync` it shows at once. */
  readonly lasting?: boolean;
  /** True for an account that is marked as being deleted, by a delete that didn't finish. */
  readonly leaving?: boolean;
  /** True for a delete that didn't finish and left nobody signed in. */
  readonly undeleted?: boolean;
}

/** A page whose `localStorage` can be listed, to clear the stand-in's keys. */
export type ResetPage = StandInPage & { readonly localStorage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'> };

/** The states a try link, or `?account=` in a dev build, can put the stand-in in. */
export const STAND_IN_STATES: Readonly<Record<string, StandInSetup>> = {
  out: {},
  in: { signedIn: true },
  asks: { signedIn: true, asks: true },
  offline: { signedIn: true, faults: { sync: 'offline' } },
  trouble: { signedIn: true, faults: { sync: 'refused' } },
  lasting: { signedIn: true, faults: { sync: 'refused' }, lasting: true },
  ask: { signedIn: true, joined: 'somebody-else' },
  'signin-fails': { faults: { signIn: 'offline' } },
  'delete-fails': { signedIn: true, faults: { remove: 'offline' } },
  leaving: { signedIn: true, leaving: true },
  undeleted: { undeleted: true },
};

/**
 * Puts the stand-in, and what the account and sync keep on the page, back to nothing, then
 * sets up what a try link asks for. Saved progress is not touched.
 */
export function resetStandIn(page: ResetPage, setup: StandInSetup = {}): void {
  const keys: string[] = [];
  for (let index = 0; index < page.localStorage.length; index++) {
    const key = page.localStorage.key(index);
    if (key !== null && (key === ACCOUNT_KEY || key === TROUBLE_KEY || key === HALT_KEY || key === SYNC_DEVICE_KEY || key.startsWith(`${SYNC_DEVICE_KEY}.`) || key.startsWith('ridgesong.standin.'))) keys.push(key);
  }
  for (const key of keys) page.localStorage.removeItem(key);
  for (const key of [FAULTS_KEY, APPLE_KEY, EMULATOR_KEY, ASKS_KEY]) page.sessionStorage.removeItem(key);
  if (setup.asks) page.sessionStorage.setItem(ASKS_KEY, '1');
  if (setup.faults) page.sessionStorage.setItem(FAULTS_KEY, JSON.stringify(setup.faults));
  if (setup.joined) page.localStorage.setItem(SYNC_DEVICE_KEY, setup.joined);
  if (setup.undeleted) page.localStorage.setItem(HALT_KEY, JSON.stringify({ account: standInUid(page, 'first'), left: true }));
  if (setup.signedIn) {
    const account = standInUid(page, 'first');
    page.localStorage.setItem(SESSION_KEY, account);
    page.localStorage.setItem(ACCOUNT_KEY, account);
    // Days long past: only how many there are is counted.
    if (setup.leaving) page.localStorage.setItem(LEAVING_KEY, JSON.stringify([account]));
    if (setup.lasting) page.localStorage.setItem(TROUBLE_KEY, JSON.stringify({ account, kind: 'refused', days: Array.from({ length: LASTING_DAYS }, (_, day) => `2000-01-0${day + 1}`) }));
  }
}
