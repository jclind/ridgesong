/**
 * A later visit after a delete whose answer was lost, with Firebase Auth's own code: how it
 * starts, and what it does to a saved session the server won't renew. Only where Auth keeps
 * the session and how its requests are sent are stood in for. As it starts, Auth is told
 * there is no such user and drops the session before `firebaseServer` hands anything back,
 * so nothing is left for `confirm` to ask about. The app has read the session first.
 *
 * The token endpoint's answer is written as Firebase documents it. `firebase-gone.test.ts`
 * says why that is unproven until the first real delete.
 */
import { deleteApp, getApps } from 'firebase/app';
import { OAuthProvider, signInWithCredential } from 'firebase/auth';
import type { Persistence } from 'firebase/auth';
import { FetchProvider } from '@firebase/auth/internal';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAccount } from '../../src/account/session';
import { lockKit } from '../support/kit';

/** Where Auth keeps its session: one row for each key, as its IndexedDB store holds them. */
const saved = vi.hoisted(() => new Map<string, unknown>());
vi.mock('firebase/auth', async (original) => {
  const real = await original<typeof import('firebase/auth')>();
  /** A place to keep the session, as Auth's own code asks one of them. */
  class SavedSession {
    type = 'LOCAL';
    _isAvailable = () => Promise.resolve(true);
    _get = (key: string) => Promise.resolve(saved.get(key) ?? null);
    _set = (key: string, value: unknown) => Promise.resolve(void saved.set(key, value));
    _remove = (key: string) => Promise.resolve(void saved.delete(key));
    _addListener() {}
    _removeListener() {}
  }
  return { ...real, initializeAuth: (app: Parameters<typeof real.initializeAuth>[0]) => real.initializeAuth(app, { persistence: SavedSession as unknown as Persistence }) };
});

const { firebaseServer } = await import('../../src/account/firebase');

const UID = 'uid-alice';
const NOW = Date.parse('2026-12-26T15:00:00Z');
const HOUR = 3_600_000;
/** True once the account is deleted on the server. */
let gone = false;
let requests: string[] = [];
/** An ID token good for an hour from `NOW`, as far as Auth reads one: it checks no signature. */
const idToken = () => {
  const part = (value: unknown) => btoa(JSON.stringify(value)).replaceAll('=', '');
  return `${part({ alg: 'none' })}.${part({ sub: UID, aud: 'p', iss: 'https://securetoken.google.com/p', iat: NOW / 1000, exp: NOW / 1000 + 3600, auth_time: NOW / 1000, firebase: { sign_in_provider: 'apple.com' } })}.signature`;
};
const noSuchUser = () => new Response(JSON.stringify({ error: { code: 400, message: 'USER_NOT_FOUND' } }), { status: 400 });
const open = () =>
  firebaseServer({
    name: 'start',
    config: { apiKey: 'the-key', projectId: 'p' },
    way: { signIn: (auth) => signInWithCredential(auth, new OAuthProvider('apple.com').credential({ idToken: 'a-sign-in' })), again: () => Promise.resolve() },
  });
/** The page closes: Auth's copy in the page is gone, and what it saved stays. */
const close = () => Promise.all(getApps().map((app) => deleteApp(app)));

beforeEach(() => {
  saved.clear();
  requests = [];
  gone = false;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  // The saved rows as the app reads them, in the layout Auth's IndexedDB store has.
  vi.stubGlobal('indexedDB', {
    open() {
      type Asked = { result: unknown; onsuccess: (() => void) | null };
      const opening: Asked = { result: undefined, onsuccess: null };
      const database = {
        close() {},
        transaction: () => ({
          objectStore: () => ({
            get(key: string) {
              const asked: Asked = { result: undefined, onsuccess: null };
              queueMicrotask(() => {
                asked.result = saved.has(key) ? { fbase_key: key, value: saved.get(key) } : undefined;
                asked.onsuccess?.();
              });
              return asked;
            },
          }),
        }),
      };
      queueMicrotask(() => {
        opening.result = database;
        opening.onsuccess?.();
      });
      return opening;
    },
  });
  vi.stubGlobal('fetch', (input: unknown) => {
    const url = String(input);
    requests.push(url);
    if (url.includes('accounts:signInWithIdp')) return Promise.resolve(new Response(JSON.stringify({ localId: UID, idToken: idToken(), refreshToken: 'the-refresh-token', expiresIn: '3600', providerId: 'apple.com' })));
    if (url.includes('accounts:lookup')) return Promise.resolve(gone ? noSuchUser() : new Response(JSON.stringify({ users: [{ localId: UID, providerUserInfo: [{ providerId: 'apple.com', rawId: 'an-apple-user' }] }] })));
    if (url.includes('/v1/token')) return Promise.resolve(gone ? noSuchUser() : new Response(JSON.stringify({ error: { code: 400, message: 'TOKEN_EXPIRED' } }), { status: 400 }));
    return Promise.reject(new Error(`No answer written for ${url}`));
  });
  FetchProvider.initialize(globalThis.fetch, Headers, Response);
});
afterEach(async () => {
  await close();
  vi.unstubAllGlobals();
  FetchProvider.initialize(globalThis.fetch, Headers, Response);
  vi.useRealTimers();
});

describe("a later visit after the held token has run out, with Firebase Auth's own code", () => {
  it('keeps the session as Auth saved it where the app reads it: a user ID and a refresh token', async () => {
    const server = await open();
    expect(await server.identity.signIn()).toBe(UID);
    const row = saved.get('firebase:authUser:the-key:start') as { uid?: unknown; stsTokenManager?: { refreshToken?: unknown } };
    expect(row.uid).toBe(UID);
    expect(row.stsTokenManager?.refreshToken).toBe('the-refresh-token');
  });

  it('on a page that stays open, says the account is gone when asked', async () => {
    const server = await open();
    await server.identity.signIn();
    gone = true;
    vi.setSystemTime(NOW + 2 * HOUR);
    expect(await server.identity.confirm()).toBe('gone');
  });

  it("on a page that opens later, says the account is gone though Auth dropped the session as it started, and the delete that asked for it counts as finished", async () => {
    const first = await open();
    await first.identity.signIn();
    // The delete went through and its answer was lost. The page closed, and opens again two hours on.
    gone = true;
    await close();
    vi.setSystemTime(NOW + 2 * HOUR);
    requests = [];
    const server = await open();
    // Auth was told there is no such user as it started, and nobody is signed in by the time anything can ask.
    expect(server.identity.current()).toBeNull();
    expect(server.identity.goneAtStart?.()).toBe(UID);
    expect(requests.filter((url) => url.includes('/v1/token')).length).toBeGreaterThan(1);
    // The account on the page: its key names the account, and the delete wrote down that it had asked for the removal.
    const keys = { hint: UID as string | null, note: JSON.stringify({ account: UID, marked: true, asked: true }) as string | null, device: UID as string | null };
    const account = createAccount({
      store: { carried: () => [], merge: async () => 0, erase: async () => true, problem: () => null, settled: () => Promise.resolve() },
      server: () => Promise.resolve(server),
      sync: () =>
        Promise.resolve({
          start: () => {
            throw new Error('Nothing syncs for this account');
          },
          ...lockKit(),
        }),
      forget: () => Promise.resolve(),
      device: { read: () => Promise.resolve(keys.device), write: (next) => Promise.resolve(void (keys.device = next)), clear: () => Promise.resolve(void (keys.device = null)) },
      hint: { read: () => keys.hint, write: (next) => void (keys.hint = next) },
      halt: { read: () => keys.note, write: (next) => void (keys.note = next) },
    });
    for (let wait = 0; wait < 400 && account.state().status !== 'signed-out'; wait++) await new Promise((resolve) => setTimeout(resolve, 1));
    // Deleted, and said as nothing at all: nobody is signed in, the device is nobody's, and nothing of the account is written down.
    expect(account.state()).toEqual({ status: 'signed-out' });
    expect(keys).toEqual({ hint: null, note: null, device: null });
    account.stop();
  });

  it('on a page that opens later with the account still there, says only that nobody is signed in', async () => {
    const first = await open();
    await first.identity.signIn();
    await close();
    // The session ran out, and the server won't renew it. The account stands.
    vi.setSystemTime(NOW + 2 * HOUR);
    const server = await open();
    expect(server.identity.current()).toBeNull();
    expect(server.identity.goneAtStart?.() ?? null).toBeNull();
  });
});
