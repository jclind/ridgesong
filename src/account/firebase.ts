/**
 * The server's side of an account on Firebase: Firebase Auth says who is signed in, and Cloud
 * Firestore holds each account's events. Firestore Lite asks Auth, on the same app, for the
 * learner's token before every request, so the remote needs only the account's ID.
 *
 * This file and what it imports are all of Firebase the app holds. It is loaded by
 * `import()` alone, and only once a learner signs in or has before.
 *
 * How a learner gets in is a `Way`, handed in. Sign in with Apple on the site is one, in
 * `apple.ts`, and in the app another, in `apple-app.ts`. The emulators have a made-up one, in
 * `emulator.ts`.
 */
import { initializeApp } from 'firebase/app';
import { browserLocalPersistence, deleteUser, indexedDBLocalPersistence, initializeAuth, onAuthStateChanged, reload, signOut } from 'firebase/auth';
import type { Auth, PopupRedirectResolver, User } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore/lite';
import type { Firestore } from 'firebase/firestore/lite';
import { AccountError } from '../core/account';
import type { AccountFailure } from '../core/account';
import { eraseEvents, firestoreRemote, isLeaving, markLeaving } from '../sync/firestore';
import type { FirebaseConfig } from './config';
import type { Server } from './server';

/** How a learner gets in. A rejection is Firebase's own error, or an `AccountError`. */
export interface Way {
  /**
   * True when `again` shows the way in once more: a window on the site, the system's sheet
   * in the app. Left out, `again` shows nothing, as the emulators' does.
   */
  readonly asks?: boolean;
  /**
   * Firebase's code for a sign-in window, for a way that opens one. Auth is handed it as it
   * starts, so the window's side is ready before the tap that opens it. A way with no window
   * leaves it out, and then none of that code is loaded.
   */
  readonly popup?: PopupRedirectResolver;
  /** Shows the way in and signs the learner in on `auth`. Called inside a tap. */
  signIn(auth: Auth): Promise<unknown>;
  /** Has the learner sign in once more as `user`. Firebase deletes an account only after a recent sign-in. Called inside a tap. */
  again(user: User): Promise<unknown>;
  /**
   * Tells the company the learner signed in with that this app's access is over. Apple asks
   * it of any app that deletes an account. Called after `again` and before anything of the account is erased.
   */
  revoke?(auth: Auth): Promise<void>;
}

export interface FirebaseOptions {
  readonly config: FirebaseConfig;
  readonly way: Way;
  /** Points Auth and Firestore somewhere else before either is used, as at the emulators. */
  readonly connect?: (auth: Auth, db: Firestore) => void;
  /** The app's name in Firebase's own list. Left out, the usual one, which is the one a page uses. A test that holds two devices names each. */
  readonly name?: string;
}

const codeOf = (error: unknown): string => {
  const code: unknown = typeof error === 'object' && error !== null && 'code' in error ? error.code : null;
  return typeof code === 'string' ? code : '';
};
/** The learner closed the sheet, or opened a second. Nothing is wrong. */
const CANCELLED = ['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled'];
/** The server says the session is over: the account was deleted, shut out, or signed out everywhere. */
const ENDED = ['auth/user-token-expired', 'auth/user-disabled', 'auth/user-not-found', 'auth/invalid-user-token'];

/** Where requests to one of Firebase Auth's hosts go: Google's address, or the emulator's when Auth is on it. */
function hostBase(auth: Auth, host: string): string {
  const emulator = auth.emulatorConfig;
  return emulator ? `${emulator.protocol}://${emulator.host}${emulator.port === null ? '' : `:${emulator.port}`}/${host}` : `https://${host}`;
}
/** Where Firebase Auth's own requests go. */
export const authBase = (auth: Auth): string => hostBase(auth, auth.config.apiHost);

/** True when an answer is the server's refusal that there is no such user: its own code, and nothing that only looks like it. */
async function saysNoSuchUser(answer: Response): Promise<boolean> {
  if (answer.ok) return false;
  const said: unknown = await answer.json();
  const message: unknown = typeof said === 'object' && said !== null && 'error' in said && typeof said.error === 'object' && said.error !== null && 'message' in said.error ? said.error.message : '';
  return typeof message === 'string' && message.split(' ')[0] === 'USER_NOT_FOUND';
}

/**
 * True only when Firebase's token endpoint says the refresh token's user was not found, which is its answer for a
 * user who was deleted. The token a device holds is good for an hour, and after that the lookup below can't be asked,
 * so this is the one way left to tell an account that is gone from a session that is over. Anything else is not a
 * yes: a refresh token that ran out or was revoked, a user shut out, a server that can't be reached, an answer that
 * went through, and any code this doesn't know.
 *
 * The refresh token goes to that endpoint and nowhere else, in the request Firebase's own code makes with it, and is
 * neither kept nor written to a log. What comes back is read for its error and dropped.
 */
export async function goneByRefresh(auth: Auth, refreshToken: string): Promise<boolean> {
  if (refreshToken === '') return false;
  try {
    const answer = await fetch(`${hostBase(auth, auth.config.tokenApiHost)}/v1/token?key=${encodeURIComponent(auth.config.apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(refreshToken)}`,
      signal: AbortSignal.timeout(20_000),
    });
    return await saysNoSuchUser(answer);
  } catch {
    return false;
  }
}

/**
 * True only when the server itself says there is no such user. Asked with the token the user
 * still holds, which is good for up to an hour after the account is deleted. Once that token
 * has run out and can't be renewed, the token endpoint is asked what became of the user it was
 * for. Anything else, a server that can't be reached among it, is not a yes.
 */
async function noSuchUser(auth: Auth, user: User): Promise<boolean> {
  // Read first: the try for a token below can end the session on the device.
  const { refreshToken } = user;
  let idToken: string;
  try {
    idToken = await user.getIdToken();
  } catch {
    return goneByRefresh(auth, refreshToken);
  }
  try {
    const answer = await fetch(`${authBase(auth)}/v1/accounts:lookup?key=${encodeURIComponent(auth.config.apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
      signal: AbortSignal.timeout(20_000),
    });
    return await saysNoSuchUser(answer);
  } catch {
    return false;
  }
}

/** What Firebase Auth saved of who is signed in on this device, as far as this file reads it. */
interface Saved {
  readonly uid: string;
  readonly refreshToken: string;
}
const savedFrom = (value: unknown): Saved | null => {
  if (typeof value !== 'object' || value === null || !('uid' in value) || typeof value.uid !== 'string' || !('stsTokenManager' in value)) return null;
  const tokens: unknown = value.stsTokenManager;
  const refreshToken: unknown = typeof tokens === 'object' && tokens !== null && 'refreshToken' in tokens ? tokens.refreshToken : null;
  return typeof refreshToken === 'string' && refreshToken !== '' ? { uid: value.uid, refreshToken } : null;
};
/** How long the read of what Firebase saved may take. Another tab can hold its database for a while, and the page doesn't wait on that. */
const SAVED_WAIT = 2000;

/**
 * Reads the session Firebase Auth saved for this app, from where Auth itself keeps it, before Auth starts. As it
 * starts, Auth asks the server about that session, and drops one it can't renew. It gives a deleted user and a
 * session that ran out the same treatment, and after it nobody is signed in and nothing is left to ask about. Read
 * first, the refresh token can still be shown to the token endpoint, which tells the two apart.
 *
 * Auth keeps the row in IndexedDB: the database `firebaseLocalStorageDb`, the store `firebaseLocalStorage`, a row
 * of `fbase_key` and `value`. Where the browser has no IndexedDB it keeps the same value as JSON in `localStorage`
 * under the same key. That layout is Auth's own and no part of what it promises, so `npm run check:accounts` holds
 * it against the real thing in a browser. Nothing is written, and no database is made where Auth has made none. A
 * read that fails, or a row of another shape, is nobody saved: the page then says what it said before this was read.
 */
function savedSession(key: string): Promise<Saved | null> {
  return new Promise((resolve) => {
    let over = false;
    const done = (value: unknown) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      resolve(savedFrom(value));
    };
    /** Where Auth keeps it in a browser with no IndexedDB. */
    const elsewhere = () => {
      try {
        // Asked of the page, where there is one. Outside a browser there is no such storage to ask.
        const text = typeof self === 'undefined' ? null : self.localStorage.getItem(key);
        done(text === null ? null : JSON.parse(text));
      } catch {
        done(null);
      }
    };
    const timer = setTimeout(() => done(null), SAVED_WAIT);
    if (typeof indexedDB === 'undefined') return elsewhere();
    try {
      const opening = indexedDB.open('firebaseLocalStorageDb');
      // No such database, so Auth has saved nothing there. Calling the upgrade off leaves none behind.
      opening.onupgradeneeded = () => opening.transaction?.abort();
      opening.onerror = elsewhere;
      opening.onblocked = () => done(null);
      opening.onsuccess = () => {
        const database = opening.result;
        try {
          const asked = database.transaction('firebaseLocalStorage', 'readonly').objectStore('firebaseLocalStorage').get(key);
          asked.onsuccess = () => {
            database.close();
            const row: unknown = asked.result;
            if (typeof row === 'object' && row !== null && 'value' in row) done(row.value);
            else elsewhere();
          };
          asked.onerror = () => {
            database.close();
            done(null);
          };
        } catch {
          database.close();
          done(null);
        }
      };
    } catch {
      elsewhere();
    }
  });
}

/** A failure by its name here. */
export function accountError(error: unknown): AccountError {
  if (error instanceof AccountError) return error;
  const code = codeOf(error);
  const why: AccountFailure = CANCELLED.includes(code) ? 'cancelled' : code === 'auth/network-request-failed' ? 'offline' : 'failed';
  return new AccountError(why, error);
}

/** Resolves once Firebase Auth has read the session it kept, so `current` is right from the first call. */
export async function firebaseServer({ config, way, connect, name }: FirebaseOptions): Promise<Server> {
  // One app for the page. The session Firebase keeps is under the app's name, so a second app would not see it.
  const app = name === undefined ? initializeApp(config) : initializeApp(config, name);
  // Read before Auth starts, since Auth drops a saved session it can't renew as it starts.
  const saved = await savedSession(`firebase:authUser:${config.apiKey}:${app.name}`);
  // `initializeAuth`, not `getAuth`: the session is kept in IndexedDB, and nothing of the popup is loaded unless a way in asks for it.
  const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence], ...(way.popup ? { popupRedirectResolver: way.popup } : {}) });
  const db = getFirestore(app);
  connect?.(auth, db);
  await auth.authStateReady();
  /**
   * The account Auth had saved and dropped as it started, when the token endpoint says there is no such user. Asked
   * only then: a visit where Auth kept its session, or had none saved, sends nothing. Only that answer counts. A
   * session that ran out, a user shut out, a sign-out in another tab, and a server out of reach all leave this `null`.
   */
  const goneAtStart = saved !== null && auth.currentUser === null && (await goneByRefresh(auth, saved.refreshToken)) ? saved.uid : null;
  const ask = async <Value>(request: () => Promise<Value>): Promise<Value> => {
    try {
      return await request();
    } catch (error) {
      throw accountError(error);
    }
  };
  /** The account whose way in has been told that the app's access is over, since its last sign-in of any kind. Only that account can be deleted. */
  let told: string | null = null;
  /** The learner signed in, who has to be `account` when one is named: another tab can sign somebody else in on the same session. */
  const signedIn = (account?: string): User => {
    if (!auth.currentUser || (account !== undefined && auth.currentUser.uid !== account)) throw new AccountError('failed');
    return auth.currentUser;
  };
  return {
    identity: {
      asks: way.asks === true,
      current: () => auth.currentUser?.uid ?? null,
      goneAtStart: () => goneAtStart,
      watch: (changed) => onAuthStateChanged(auth, (user) => changed(user?.uid ?? null)),
      signIn: () =>
        ask(async () => {
          told = null;
          await way.signIn(auth);
          return signedIn().uid;
        }),
      signOut: () =>
        ask(() => {
          told = null;
          return signOut(auth);
        }),
      async confirm() {
        const user = auth.currentUser;
        if (!user) return 'ended';
        try {
          await reload(user);
          return 'stands';
        } catch (error) {
          if (!ENDED.includes(codeOf(error))) throw accountError(error);
          // Firebase gives one name to a user who is no more and to a token that has run out. So the server is asked once more, in its own words.
          const gone = await noSuchUser(auth, user);
          // Firebase signs out by itself for most of these. This covers the rest.
          // Only the session that was asked about. The same learner may have signed in again since, and that session is another.
          if (auth.currentUser === user) await signOut(auth).catch(() => {});
          return gone ? 'gone' : 'ended';
        }
      },
      again: (account) =>
        ask(async () => {
          // A new sign-in is a new hold on the account for Apple, and it has not been told of this one.
          told = null;
          await way.again(signedIn(account));
        }),
      revoke: (account) =>
        ask(async () => {
          const user = signedIn(account);
          told = null;
          await way.revoke?.(auth);
          // Told of this session alone. If it ended while Apple was being told, nobody is marked as told.
          if (auth.currentUser === user) told = account;
        }),
      remove: (account) =>
        ask(async () => {
          // Looked at here and not carried over from `revoke`: telling Apple and erasing take a while, and another tab may have signed out or signed somebody else in meanwhile. Then nothing is deleted.
          const user = signedIn(account);
          // Nor is anybody deleted whose way in was not told first, whoever calls this.
          if (told !== account) throw new AccountError('failed');
          told = null;
          await deleteUser(user);
        }),
    },
    remote: (account) => firestoreRemote(db, account),
    mark: async (account) => {
      signedIn(account);
      await markLeaving(db, account);
    },
    marked: (account) => isLeaving(db, account),
    erase: (account) => eraseEvents(db, account),
  };
}
