/**
 * Telling an account that is gone from a session that is over, on Firebase, once the token the
 * device holds has run out. Firebase's own code gives both one error, so the server is asked in
 * its own words: the lookup while the token is still good, and the token endpoint after.
 *
 * The token endpoint's answer for a deleted user is written here as Firebase documents it,
 * `USER_NOT_FOUND`. The Auth emulator answers `INVALID_REFRESH_TOKEN` there instead, which
 * `tests/sync/auth.emulator.ts` holds, so the documented answer is unproven until the first
 * real delete.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Way } from '../../src/account/firebase';

interface FakeUser {
  uid: string;
  refreshToken: string;
  getIdToken: () => Promise<string>;
}
const mock = vi.hoisted(() => ({
  user: null as FakeUser | null,
  /** What `reload` rejects with, by Firebase's code, or `null` for a session that stands. */
  reload: null as string | null,
  emulator: null as { protocol: string; host: string; port: number | null } | null,
}));

vi.mock('firebase/app', () => ({ initializeApp: (_config: unknown, name?: string) => ({ name: name ?? '[DEFAULT]' }) }));
vi.mock('firebase/auth', () => ({
  browserLocalPersistence: {},
  indexedDBLocalPersistence: {},
  initializeAuth: () => ({
    get currentUser() {
      return mock.user;
    },
    get emulatorConfig() {
      return mock.emulator;
    },
    config: { apiKey: 'the-key', apiHost: 'identitytoolkit.googleapis.com', tokenApiHost: 'securetoken.googleapis.com' },
    authStateReady: () => Promise.resolve(),
  }),
  onAuthStateChanged: () => () => {},
  reload: () => (mock.reload === null ? Promise.resolve() : Promise.reject(Object.assign(new Error(mock.reload), { code: mock.reload }))),
  signOut: () => {
    mock.user = null;
    return Promise.resolve();
  },
  deleteUser: () => Promise.resolve(),
}));
vi.mock('firebase/firestore/lite', () => ({ getFirestore: () => ({}) }));

const { firebaseServer } = await import('../../src/account/firebase');

const REFRESH = 'the-refresh-token';
const LOOKUP = 'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=the-key';
const TOKEN = 'https://securetoken.googleapis.com/v1/token?key=the-key';
/** An answer as Firebase documents its errors: the code is the message. */
const refused = (message: string, status = 400) => new Response(JSON.stringify({ error: { code: status, message, errors: [{ message, reason: 'invalid', domain: 'global' }] } }), { status });

interface Asked {
  readonly url: string;
  readonly method: string | undefined;
  readonly type: string | null;
  readonly body: string;
}
let asked: Asked[] = [];
/** What each address answers. One left out can't be reached. */
let answers: Record<string, () => Response> = {};
const logged: unknown[][] = [];

beforeEach(() => {
  asked = [];
  answers = {};
  logged.length = 0;
  mock.reload = null;
  mock.emulator = null;
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    asked.push({ url, method: init.method, type: new Headers(init.headers).get('content-type'), body: typeof init.body === 'string' ? init.body : '' });
    const answer = answers[url];
    return answer ? Promise.resolve(answer()) : Promise.reject(new TypeError('Failed to fetch'));
  });
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, level).mockImplementation((...words: unknown[]) => void logged.push(words));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A device signed in as Alice. `fresh`: the token it holds is still good. Otherwise it has run out and can't be renewed. */
async function device(fresh: boolean) {
  const way: Way = {
    signIn: async () => {
      mock.user = { uid: 'uid-alice', refreshToken: REFRESH, getIdToken: () => (fresh ? Promise.resolve('the-id-token') : Promise.reject(Object.assign(new Error('expired'), { code: 'auth/user-token-expired' }))) };
    },
    again: async () => {},
  };
  const server = await firebaseServer({ config: { apiKey: 'the-key', projectId: 'p' }, way });
  await server.identity.signIn();
  return server;
}
/** Every place the refresh token went. */
const sentTo = () => asked.filter(({ url, body }) => url.includes(REFRESH) || body.includes(REFRESH)).map(({ url }) => url);

/** Where Firebase Auth keeps the session it saved for this app, and what it keeps there, as far as the app reads it. */
const SAVED_KEY = 'firebase:authUser:the-key:[DEFAULT]';
const savedUser = (uid = 'uid-alice') => ({ uid, apiKey: 'the-key', appName: '[DEFAULT]', stsTokenManager: { refreshToken: REFRESH, accessToken: 'an-old-id-token', expirationTime: 1 } });
/**
 * As much of IndexedDB as reading one saved row asks, in the layout Firebase Auth keeps: a database
 * `firebaseLocalStorageDb`, a store `firebaseLocalStorage`, and rows of `fbase_key` and `value`.
 * `rows` of `null` is a browser where Auth has never saved anything, so there is no such database.
 */
function savedIn(rows: Map<string, unknown> | null) {
  const seen = { opened: [] as string[], made: [] as string[], wrote: 0 };
  const later = (work: () => void) => void queueMicrotask(work);
  type Asked = { result: unknown; transaction: { abort(): void } | null; onsuccess: (() => void) | null; onerror: (() => void) | null; onupgradeneeded: (() => void) | null; onblocked: (() => void) | null };
  const asking = (): Asked => ({ result: undefined, transaction: null, onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null });
  const database = (held: Map<string, unknown>) => ({
    close() {},
    transaction(store: string, mode?: string) {
      if (store !== 'firebaseLocalStorage') throw new Error(`no store ${store}`);
      if (mode !== undefined && mode !== 'readonly') seen.wrote += 1;
      return {
        objectStore: () => ({
          get(key: string) {
            const request = asking();
            later(() => {
              request.result = held.has(key) ? { fbase_key: key, value: held.get(key) } : undefined;
              request.onsuccess?.();
            });
            return request;
          },
        }),
      };
    },
  });
  vi.stubGlobal('indexedDB', {
    open(name: string) {
      seen.opened.push(name);
      const request = asking();
      later(() => {
        if (name === 'firebaseLocalStorageDb' && rows !== null) {
          request.result = database(rows);
          return request.onsuccess?.();
        }
        // No such database: the browser makes one, unless whoever asked calls it off.
        let off = false;
        request.transaction = { abort: () => void (off = true) };
        request.onupgradeneeded?.();
        if (off) return request.onerror?.();
        seen.made.push(name);
        request.result = database(new Map());
        request.onsuccess?.();
      });
      return request;
    },
  });
  return seen;
}
/** The server's side as a page that opens loads it. Firebase has dropped the session it had saved, unless `kept`. */
async function opened(kept = false) {
  mock.user = kept ? { uid: 'uid-alice', refreshToken: REFRESH, getIdToken: () => Promise.resolve('the-id-token') } : null;
  return firebaseServer({ config: { apiKey: 'the-key', projectId: 'p' }, way: { signIn: async () => {}, again: async () => {} } });
}

describe('whether an account is gone, once the token the device holds has run out', () => {
  it('asks nothing of the token endpoint while the session stands: the ordinary path sends the refresh token nowhere', async () => {
    const server = await device(true);
    expect(await server.identity.confirm()).toBe('stands');
    expect(asked).toEqual([]);
  });

  it('goes by the lookup alone while the token is still good, and the refresh token is sent nowhere', async () => {
    for (const [says, standing] of [['USER_NOT_FOUND', 'gone'], ['TOKEN_EXPIRED', 'ended'], ['USER_DISABLED', 'ended']] as const) {
      asked = [];
      const server = await device(true);
      mock.reload = 'auth/user-token-expired';
      answers[LOOKUP] = () => refused(says);
      expect(await server.identity.confirm(), says).toBe(standing);
      expect(asked.map(({ url }) => url)).toEqual([LOOKUP]);
      expect(sentTo()).toEqual([]);
      expect(server.identity.current()).toBeNull();
      mock.reload = null;
    }
  });

  it('asks the token endpoint when the token has run out, and takes its word that there is no such user for an account that is gone', async () => {
    const server = await device(false);
    mock.reload = 'auth/user-token-expired';
    answers[TOKEN] = () => refused('USER_NOT_FOUND');
    expect(await server.identity.confirm()).toBe('gone');
    expect(server.identity.current()).toBeNull();
    // One request, as Firebase documents it, to the token endpoint and nowhere else.
    expect(asked).toEqual([{ url: TOKEN, method: 'POST', type: 'application/x-www-form-urlencoded', body: `grant_type=refresh_token&refresh_token=${REFRESH}` }]);
    expect(sentTo()).toEqual([TOKEN]);
    expect(logged).toEqual([]);
  });

  it('takes anything else the token endpoint says for a session that is over, never for an account that is gone', async () => {
    const others: Record<string, () => Response> = {
      'the refresh token ran out or was revoked': () => refused('TOKEN_EXPIRED'),
      'the user is shut out': () => refused('USER_DISABLED'),
      'the refresh token is not one, which is also what the emulator says of a deleted user': () => refused('INVALID_REFRESH_TOKEN'),
      'a code this app does not know': () => refused('SOMETHING_NEW'),
      'a code that only starts the same way': () => refused('USER_NOT_FOUND_IN_TENANT'),
      'the server fell over': () => refused('INTERNAL', 500),
      'the words of no such user on an answer that went through': () => new Response(JSON.stringify({ error: { message: 'USER_NOT_FOUND' } }), { status: 200 }),
      'new tokens, for a user who stands': () => new Response(JSON.stringify({ id_token: 'new', refresh_token: 'newer', expires_in: '3600' }), { status: 200 }),
      'an answer that is not JSON': () => new Response('<html>Bad gateway</html>', { status: 400 }),
      'JSON with no error in it': () => new Response('{}', { status: 400 }),
      'an error whose message is not text': () => new Response(JSON.stringify({ error: { message: { USER_NOT_FOUND: true } } }), { status: 400 }),
    };
    for (const [what, answer] of Object.entries(others)) {
      asked = [];
      const server = await device(false);
      mock.reload = 'auth/user-token-expired';
      answers[TOKEN] = answer;
      expect(await server.identity.confirm(), what).toBe('ended');
      expect(sentTo(), what).toEqual([TOKEN]);
      mock.reload = null;
    }
    // Out of reach: nothing answers.
    asked = [];
    const server = await device(false);
    mock.reload = 'auth/user-token-expired';
    answers = {};
    expect(await server.identity.confirm()).toBe('ended');
    expect(logged).toEqual([]);
  });

  it('asks nobody when the device holds no refresh token, and when Firebase has another error to give', async () => {
    const bare = await device(false);
    if (mock.user) mock.user.refreshToken = '';
    mock.reload = 'auth/user-token-expired';
    expect(await bare.identity.confirm()).toBe('ended');
    expect(asked).toEqual([]);
    // The server could not be reached at all: that is no answer about the account, and nothing is guessed.
    const away = await device(false);
    mock.reload = 'auth/network-request-failed';
    await expect(away.identity.confirm()).rejects.toMatchObject({ why: 'offline' });
    expect(asked).toEqual([]);
    expect(away.identity.current()).toBe('uid-alice');
  });

  it("asks the emulator's token endpoint when Auth is on the emulator, and no address of Google's", async () => {
    mock.emulator = { protocol: 'http', host: '127.0.0.1', port: 9099 };
    const server = await device(false);
    mock.reload = 'auth/user-token-expired';
    const there = 'http://127.0.0.1:9099/securetoken.googleapis.com/v1/token?key=the-key';
    answers[there] = () => refused('INVALID_REFRESH_TOKEN');
    expect(await server.identity.confirm()).toBe('ended');
    expect(asked.map(({ url }) => url)).toEqual([there]);
  });
});

describe('whether an account is gone, on a later visit, when Firebase dropped its saved session as it started', () => {
  it('reads the session Firebase had saved before Firebase starts, asks the token endpoint about it, and says the account is gone on its word that there is no such user', async () => {
    const seen = savedIn(new Map([[SAVED_KEY, savedUser()]]));
    answers[TOKEN] = () => refused('USER_NOT_FOUND');
    const server = await opened();
    expect(server.identity.current()).toBeNull();
    expect(server.identity.goneAtStart?.()).toBe('uid-alice');
    // One request, to the token endpoint, and the saved row was only read.
    expect(asked).toEqual([{ url: TOKEN, method: 'POST', type: 'application/x-www-form-urlencoded', body: `grant_type=refresh_token&refresh_token=${REFRESH}` }]);
    expect(sentTo()).toEqual([TOKEN]);
    expect(seen).toEqual({ opened: ['firebaseLocalStorageDb'], made: [], wrote: 0 });
    expect(logged).toEqual([]);
    // It is said of that start. With nobody signed in, there is still nobody to ask about.
    expect(await server.identity.confirm()).toBe('ended');
  });

  it('says nothing of an account for any other answer: a session that ran out, a user shut out, a server out of reach, or a user who stands', async () => {
    const others: Record<string, (() => Response) | null> = {
      'the refresh token ran out or was revoked': () => refused('TOKEN_EXPIRED'),
      'the user is shut out': () => refused('USER_DISABLED'),
      "the emulator's answer for a deleted user": () => refused('INVALID_REFRESH_TOKEN'),
      'a code this app does not know': () => refused('SOMETHING_NEW'),
      'new tokens, for a user who stands and was signed out in another tab': () => new Response(JSON.stringify({ id_token: 'new', refresh_token: 'newer' }), { status: 200 }),
      'out of reach': null,
    };
    for (const [what, answer] of Object.entries(others)) {
      asked = [];
      savedIn(new Map([[SAVED_KEY, savedUser()]]));
      answers = answer ? { [TOKEN]: answer } : {};
      const server = await opened();
      expect(server.identity.goneAtStart?.() ?? null, what).toBeNull();
      expect(sentTo(), what).toEqual([TOKEN]);
    }
    expect(logged).toEqual([]);
  });

  it('asks nothing when Firebase kept the session it had saved: the ordinary visit sends the refresh token nowhere', async () => {
    savedIn(new Map([[SAVED_KEY, savedUser()]]));
    const server = await opened(true);
    expect(server.identity.current()).toBe('uid-alice');
    expect(server.identity.goneAtStart?.() ?? null).toBeNull();
    expect(asked).toEqual([]);
  });

  it('asks nothing when nothing was saved, and makes no database where Firebase has none', async () => {
    const shapes: [string, Map<string, unknown> | null][] = [
      ['a browser Firebase never saved to', null],
      ['a database with no row for this app', new Map([['firebase:authUser:another-key:[DEFAULT]', savedUser()]])],
      ['a row that is not a user', new Map([[SAVED_KEY, 'nonsense']])],
      ['a user with no refresh token', new Map([[SAVED_KEY, { uid: 'uid-alice', stsTokenManager: {} }]])],
    ];
    for (const [what, rows] of shapes) {
      const seen = savedIn(rows);
      const server = await opened();
      expect(server.identity.goneAtStart?.() ?? null, what).toBeNull();
      expect(asked, what).toEqual([]);
      expect(seen.made, what).toEqual([]);
      expect(seen.wrote, what).toBe(0);
    }
  });

  it("reads the row from localStorage where the browser has no IndexedDB, which is the other place Firebase saves it", async () => {
    vi.stubGlobal('indexedDB', undefined);
    vi.stubGlobal('self', { localStorage: { getItem: (key: string) => (key === SAVED_KEY ? JSON.stringify(savedUser()) : null) } });
    answers[TOKEN] = () => refused('USER_NOT_FOUND');
    const server = await opened();
    expect(server.identity.goneAtStart?.()).toBe('uid-alice');
    expect(sentTo()).toEqual([TOKEN]);
  });
});

