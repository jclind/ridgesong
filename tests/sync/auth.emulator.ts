/**
 * An account on Firebase, against the Auth and Firestore emulators with the real rules:
 * Firestore Lite sending the signed-in learner's token, two devices on one account, and what
 * Delete account leaves behind. `npm run check:sync` runs this.
 */
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Socket } from 'node:net';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { connectAuthEmulator } from 'firebase/auth';
import type { Auth } from 'firebase/auth';
import { collection, getDocs } from 'firebase/firestore';
import { connectFirestoreEmulator } from 'firebase/firestore/lite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AUTH_EMULATOR, EMULATOR_PROJECT, FIRESTORE_EMULATOR, emulatorServer, emulatorWay } from '../../src/account/emulator';
import { firebaseServer, goneByRefresh } from '../../src/account/firebase';
import type { Server } from '../../src/account/server';
import { createAccount } from '../../src/account/session';
import type { AccountOptions } from '../../src/account/session';
import type { Account } from '../../src/core/account';
import type { EventDraft, Run } from '../../src/core/events';
import type { CarriedEvent, Store } from '../../src/core/storage';
import { createStore } from '../../src/store/store';
import { startSync } from '../../src/sync';
import type { SyncDevice, SyncMemory } from '../../src/sync';
import { RemoteError } from '../../src/sync/remote';
import { lockKit } from '../support/kit';
import { fakeLocks, origin } from '../support/origin';

let env: RulesTestEnvironment;
beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: EMULATOR_PROJECT, firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8085 } });
});
afterAll(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  // Every account the Auth emulator holds.
  await fetch(`${AUTH_EMULATOR}/emulator/v1/projects/${EMULATOR_PROJECT}/accounts`, { method: 'DELETE' });
});

/** One device's copy of Firebase, signing in as the learner `who` names. */
let devices = 0;
const device = (who: string | (() => string)): Promise<Server> => emulatorServer(typeof who === 'string' ? () => who : who, `device-${devices++}`);
const made = (id: string): CarriedEvent => ({ course: 'theory', event: { id, type: 'hint', day: '2026-12-23', at: 1 } });
/** What the server holds for an account, read past the rules. */
async function held(uid: string): Promise<string[]> {
  let ids: string[] = [];
  await env.withSecurityRulesDisabled(async (context) => {
    ids = (await getDocs(collection(context.firestore(), 'learners', uid, 'events'))).docs.map((document) => document.id).sort();
  });
  return ids;
}
const refused = async (request: Promise<unknown>) => {
  const error: unknown = await request.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(RemoteError);
  expect((error as RemoteError).failure).toBe('refused');
};

describe('an account on Firebase', () => {
  it("sends the signed-in learner's token with every Firestore request, and none before sign-in or after sign-out", async () => {
    const phone = await device('alice');
    expect(phone.identity.current()).toBeNull();
    // Nobody is signed in: the rules refuse the read and the write.
    await refused(phone.remote('anyone').pull(null, 10));
    await refused(phone.remote('anyone').push([made('a1')]));

    const alice = await phone.identity.signIn();
    expect(phone.identity.current()).toBe(alice);
    await phone.remote(alice).push([made('a1'), made('a2')]);
    expect((await phone.remote(alice).pull(null, 10)).map(({ event }) => event?.event.id).sort()).toEqual(['a1', 'a2']);
    expect(await held(alice)).toEqual(['ea1', 'ea2']);
    // The token is Alice's, so another account's events stay out of reach, by name or by guess.
    await refused(phone.remote('bob').pull(null, 10));
    await refused(phone.remote('bob').push([made('b1')]));

    await phone.identity.signOut();
    expect(phone.identity.current()).toBeNull();
    await refused(phone.remote(alice).pull(null, 10));
    await refused(phone.remote(alice).push([made('a3')]));
    expect(await held(alice)).toEqual(['ea1', 'ea2']);
  });

  it('gives one learner one account on every device, and another learner another', async () => {
    const [phone, laptop, other] = [await device('alice'), await device('alice'), await device('bob')];
    const [onPhone, onLaptop, bob] = [await phone.identity.signIn(), await laptop.identity.signIn(), await other.identity.signIn()];
    expect(onLaptop).toBe(onPhone);
    expect(bob).not.toBe(onPhone);
    await phone.remote(onPhone).push([made('a1')]);
    expect((await laptop.remote(onLaptop).pull(null, 10)).map(({ event }) => event?.event.id)).toEqual(['a1']);
    expect(await other.remote(bob).pull(null, 10)).toEqual([]);
    await refused(other.remote(onPhone).pull(null, 10));
  });

  it('tells every watcher who is signed in, as it changes', async () => {
    const phone = await device('alice');
    const seen: (string | null)[] = [];
    const stop = phone.identity.watch((account) => seen.push(account));
    const alice = await phone.identity.signIn();
    await phone.identity.signOut();
    stop();
    await phone.identity.signIn();
    // Firebase says who is signed in when the watch starts, then each change.
    expect(seen).toEqual([null, alice, null]);
  });

  it('erases every event of the account and no other, however many batches it takes', async () => {
    const [phone, other] = [await device('alice'), await device('bob')];
    const [alice, bob] = [await phone.identity.signIn(), await other.identity.signIn()];
    await phone.remote(alice).push(Array.from({ length: 23 }, (_, index) => made(`a${index}`)));
    await other.remote(bob).push([made('b1')]);
    // Bob may not erase Alice's.
    await refused(other.erase(alice));
    expect(await held(alice)).toHaveLength(23);
    await phone.erase(alice);
    expect(await held(alice)).toEqual([]);
    expect(await held(bob)).toEqual(['eb1']);
    // Erasing nothing is no error.
    await phone.erase(alice);
  });

  it('deletes the account once the learner has signed in again, and the same learner is then somebody new', async () => {
    let who = 'alice';
    const phone = await device(() => who);
    const alice = await phone.identity.signIn();
    // Signing in again as somebody else proves nothing.
    who = 'mallory';
    await expect(phone.identity.again(alice)).rejects.toMatchObject({ why: 'failed' });
    expect(phone.identity.current()).toBe(alice);
    who = 'alice';
    // And only the account signed in is proved or deleted: another tab may have signed somebody else in on the same session.
    await expect(phone.identity.again('somebody-else')).rejects.toMatchObject({ why: 'failed' });
    await expect(phone.identity.remove('somebody-else')).rejects.toMatchObject({ why: 'failed' });
    expect(phone.identity.current()).toBe(alice);
    await phone.identity.again(alice);
    await phone.identity.revoke(alice);
    await phone.identity.remove(alice);
    expect(phone.identity.current()).toBeNull();
    // With no session on the device there is nobody to ask about.
    expect(await phone.identity.confirm()).toBe('ended');
    const again = await phone.identity.signIn();
    expect(again).not.toBe(alice);
  });

  it('finds out on a second device that the account was deleted, and signs that device out', async () => {
    const [phone, laptop] = [await device('alice'), await device('alice')];
    const alice = await phone.identity.signIn();
    await laptop.identity.signIn();
    expect(await laptop.identity.confirm()).toBe('stands');
    await phone.identity.again(alice);
    await phone.identity.revoke(alice);
    await phone.erase(alice);
    await phone.identity.remove(alice);
    // The laptop's token is still good for up to an hour, which is why sync asks before it starts and each time the page comes back.
    expect(laptop.identity.current()).toBe(alice);
    const seen: (string | null)[] = [];
    laptop.identity.watch((account) => seen.push(account));
    // The server is asked in its own words, and says there is no such user.
    expect(await laptop.identity.confirm()).toBe('gone');
    expect(laptop.identity.current()).toBeNull();
    expect(seen.at(-1)).toBeNull();
    await refused(laptop.remote(alice).push([made('late')]));
    expect(await held(alice)).toEqual([]);
  });

  it('marks the account as being deleted with the sign-in the delete has just made, and from then on no device adds to it while any of them can finish the erase', async () => {
    const [phone, laptop] = [await device('alice'), await device('alice')];
    const alice = await laptop.identity.signIn();
    await phone.identity.signIn();
    await laptop.remote(alice).push([made('one')]);
    expect(await phone.marked(alice)).toBe(false);
    await phone.identity.again(alice);
    await phone.identity.revoke(alice);
    // The real token's sign-in time is what the rules read, and it is a moment old.
    await phone.mark(alice);
    expect(await laptop.marked(alice)).toBe(true);
    // Neither device adds anything, and both still read.
    await refused(laptop.remote(alice).push([made('late')]));
    await refused(phone.remote(alice).push([made('late')]));
    expect((await laptop.remote(alice).pull(null, 10)).map(({ event }) => event?.event.id)).toEqual(['one']);
    // Marked already is no error, and the laptop can finish the erase the phone began.
    await laptop.mark(alice);
    await laptop.erase(alice);
    expect(await held(alice)).toEqual([]);
    await refused(laptop.remote(alice).push([made('after')]));
    expect(await held(alice)).toEqual([]);
    // Nobody marks, or looks for the mark of, an account that is not the one signed in.
    await expect(phone.mark('somebody-else')).rejects.toMatchObject({ why: 'failed' });
    await refused(phone.marked('somebody-else'));
  });

  it("can't ask whether the account stands when the server is out of reach, and says so", async () => {
    // The Auth emulator behind a door this test can shut.
    const sockets = new Set<Socket>();
    const door = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        const headers = Object.fromEntries(Object.entries(request.headers).filter(([name, value]) => typeof value === 'string' && name !== 'host' && name !== 'content-length')) as Record<string, string>;
        void fetch(`${AUTH_EMULATOR}${request.url ?? ''}`, { method: request.method ?? 'GET', headers, ...(chunks.length > 0 ? { body: Buffer.concat(chunks) } : {}) }).then(async (answer) => {
          response.writeHead(answer.status, { 'content-type': answer.headers.get('content-type') ?? 'application/json' });
          response.end(Buffer.from(await answer.arrayBuffer()));
        });
      });
    });
    door.on('connection', (socket) => sockets.add(socket));
    await new Promise<void>((resolve) => door.listen(0, '127.0.0.1', resolve));
    const { port } = door.address() as { port: number };
    const phone = await firebaseServer({
      config: { apiKey: 'demo', projectId: EMULATOR_PROJECT },
      way: emulatorWay(() => 'alice'),
      name: `device-${devices++}`,
      connect(auth, db) {
        connectAuthEmulator(auth, `http://127.0.0.1:${port}`, { disableWarnings: true });
        connectFirestoreEmulator(db, FIRESTORE_EMULATOR.host, FIRESTORE_EMULATOR.port);
      },
    });
    const alice = await phone.identity.signIn();
    expect(await phone.identity.confirm()).toBe('stands');
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => door.close(resolve));
    await expect(phone.identity.confirm()).rejects.toMatchObject({ why: 'offline' });
    // Nothing was decided: the learner is still signed in.
    expect(phone.identity.current()).toBe(alice);
  });
});

/**
 * What the token endpoint says of a refresh token, which is how the app tells an account that is gone from a session
 * that is over once the token a device holds has run out. Firebase documents `USER_NOT_FOUND` for a deleted user's
 * refresh. The emulator does not give that answer: it forgets a deleted user's tokens, and says what it says of a
 * token that never was. So the emulator shows the request, the shape of a refusal, and every answer that must not
 * count as gone. That the real endpoint says `USER_NOT_FOUND` is unproven until the first real delete.
 */
describe("Firebase's token endpoint, asked about a refresh token on the emulator", () => {
  const post = async (path: string, body: string, type = 'application/json', headers: Record<string, string> = {}) => {
    const answer = await fetch(`${AUTH_EMULATOR}/${path}`, { method: 'POST', headers: { 'content-type': type, ...headers }, body });
    return { status: answer.status, body: (await answer.json()) as Record<string, unknown> };
  };
  /** A learner signed in with no SDK, so the test holds the tokens itself. */
  const signedIn = async (sub: string) => (await post('identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=demo', JSON.stringify({ postBody: `id_token=${encodeURIComponent(JSON.stringify({ sub }))}&providerId=apple.com`, requestUri: 'http://localhost', returnSecureToken: true }))).body as { idToken: string; refreshToken: string; localId: string };
  const refresh = (token: string) => post('securetoken.googleapis.com/v1/token?key=demo', `grant_type=refresh_token&refresh_token=${encodeURIComponent(token)}`, 'application/x-www-form-urlencoded');
  /** As much of Auth as the question reads: the key, the host, and where the emulator is. */
  const auth = { config: { apiKey: 'demo', tokenApiHost: 'securetoken.googleapis.com' }, emulatorConfig: { protocol: 'http', host: '127.0.0.1', port: 9099 } } as unknown as Auth;
  const code = (answer: { body: Record<string, unknown> }) => (answer.body.error as { message?: unknown } | undefined)?.message;

  it('takes the request the app sends, and answers a user who stands with new tokens, which is no word that anybody is gone', async () => {
    const live = await signedIn('live');
    const answer = await refresh(live.refreshToken);
    expect(answer.status).toBe(200);
    expect(Object.keys(answer.body)).toEqual(expect.arrayContaining(['id_token', 'refresh_token']));
    expect(await goneByRefresh(auth, live.refreshToken)).toBe(false);
  });

  it("refuses in the shape the app reads, with the code as the error's message, and none of what it says here counts as gone", async () => {
    // A user who was deleted. The lookup, asked with the token still held, says there is no such user, in this same shape.
    const gone = await signedIn('gone');
    expect((await post('identitytoolkit.googleapis.com/v1/accounts:delete?key=demo', JSON.stringify({ idToken: gone.idToken }))).status).toBe(200);
    const lookup = await post('identitytoolkit.googleapis.com/v1/accounts:lookup?key=demo', JSON.stringify({ idToken: gone.idToken }));
    expect([lookup.status, code(lookup)]).toEqual([400, 'USER_NOT_FOUND']);
    // The token endpoint is where the emulator and Firebase's documents part. Documented: USER_NOT_FOUND. The emulator: the
    // answer it gives a token that never was. If this line ever fails, the emulator has caught up, and the app's reading can be proved here.
    const deleted = await refresh(gone.refreshToken);
    expect([deleted.status, code(deleted)]).toEqual([400, 'INVALID_REFRESH_TOKEN']);
    expect(await goneByRefresh(auth, gone.refreshToken)).toBe(false);
    // A user who is shut out stands, and so does one whose token is nonsense.
    const off = await signedIn('off');
    expect((await post(`identitytoolkit.googleapis.com/v1/projects/${EMULATOR_PROJECT}/accounts:update`, JSON.stringify({ localId: off.localId, disableUser: true }), 'application/json', { authorization: 'Bearer owner' })).status).toBe(200);
    const shut = await refresh(off.refreshToken);
    expect([shut.status, code(shut)]).toEqual([400, 'USER_DISABLED']);
    expect(await goneByRefresh(auth, off.refreshToken)).toBe(false);
    expect(code(await refresh('nonsense'))).toBe('INVALID_REFRESH_TOKEN');
    expect(await goneByRefresh(auth, 'nonsense')).toBe(false);
  });
});

const run: Run = { kind: 'lesson', id: 'run-1', section: '1', lesson: 'chord-1' };
const answer: EventDraft = { type: 'answer', run, questionId: 'v1:spellChord:C:1', correct: true };
const openStore = (): Promise<Store> => createStore({ backend: origin().tab(), now: () => Date.now(), timeZone: 'America/New_York', locks: fakeLocks() });

/** A device: a store, and the account on it as the app wires it, with its keys in memory. */
async function learner(who: string) {
  const store = await openStore();
  const keys = new Map<string, string>();
  const memory = (account: string): SyncMemory => ({ read: () => Promise.resolve(keys.get(`sync.${account}`) ?? null), write: (text) => Promise.resolve(void keys.set(`sync.${account}`, text)) });
  const joined: SyncDevice & { clear(): Promise<void> } = {
    read: () => Promise.resolve(keys.get('device') ?? null),
    write: (account) => Promise.resolve(void keys.set('device', account)),
    clear: () => Promise.resolve(void keys.delete('device')),
  };
  let server: Server | null = null;
  const options: AccountOptions = {
    store,
    server: async () => (server ??= await device(who)),
    sync: () => Promise.resolve({ start: (account, remote) => startSync({ store, remote, account, memory: memory(account), device: joined, now: () => Date.now() }), ...lockKit() }),
    forget: (account) => Promise.resolve(void keys.delete(`sync.${account}`)),
    device: joined,
    hint: { read: () => keys.get('hint') ?? null, write: (account) => void (account === null ? keys.delete('hint') : keys.set('hint', account)) },
  };
  const account = createAccount(options);
  return { store, keys, account, ids: () => store.carried().map(({ event }) => event.id).sort() };
}
const synced = (account: Account) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`sync is ${JSON.stringify(account.state())}`)), 15_000);
    const check = () => {
      const state = account.state();
      if (state.status !== 'signed-in' || state.sync !== 'ok') return;
      clearTimeout(timer);
      resolve();
    };
    account.subscribe(check);
    check();
  });
const signedIn = (account: Account): string => {
  const state = account.state();
  if (state.status !== 'signed-in') throw new Error(`not signed in: ${state.status}`);
  return state.id;
};

describe('the account on a device, on Firebase', () => {
  it('sends nothing before sign-in, sends what was played before it on the first sync, and brings it to a second device', async () => {
    const phone = await learner('alice');
    phone.store.record('theory', answer);
    await phone.store.settled();
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    expect(await phone.account.signIn()).toEqual({ ok: true });
    await synced(phone.account);
    const alice = signedIn(phone.account);
    expect(await held(alice)).toEqual(phone.ids().map((id) => `e${id}`));

    const laptop = await learner('alice');
    await laptop.account.signIn();
    await synced(laptop.account);
    expect(laptop.ids()).toEqual(phone.ids());
    phone.account.stop();
    laptop.account.stop();
  });

  it('a preserving sign-out leaves progress on the device and in the account, and forgets what sync kept', async () => {
    const phone = await learner('alice');
    phone.store.record('theory', answer);
    await phone.account.signIn();
    await synced(phone.account);
    const alice = signedIn(phone.account);
    expect(phone.keys.has(`sync.${alice}`)).toBe(true);
    await phone.account.signOut();
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    expect(phone.ids()).toHaveLength(1);
    expect(await held(alice)).toHaveLength(1);
    expect([...phone.keys.keys()]).toEqual(['device']);
    // Played while signed out, it goes nowhere.
    phone.store.record('theory', answer);
    await phone.store.settled();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await held(alice)).toHaveLength(1);
    phone.account.stop();
  });

  it('Settings sign-out clears only the device and signing in restores every event', async () => {
    const phone = await learner('returning');
    phone.store.record('theory', answer);
    phone.store.rename('Learner');
    await phone.account.signIn();
    await synced(phone.account);
    const uid = signedIn(phone.account);
    const before = phone.ids();
    expect(await phone.account.signOutAndErase()).toEqual({ ok: true, erased: true });
    expect(phone.ids()).toEqual([]);
    expect(phone.store.name()).toBe('');
    expect(await held(uid)).toEqual(before.map((id) => `e${id}`));
    await phone.account.signIn();
    await synced(phone.account);
    expect(phone.ids()).toEqual(before);
    expect(phone.store.name()).toBe('Learner');
    phone.account.stop();
  });

  it('deletes the account and its events on the server, and leaves progress on the device', async () => {
    const phone = await learner('alice');
    phone.store.record('theory', answer);
    phone.store.record('theory', { type: 'end', run, result: 'completed' });
    await phone.account.signIn();
    await synced(phone.account);
    const alice = signedIn(phone.account);
    expect(await held(alice)).toHaveLength(2);
    expect(await phone.account.remove()).toEqual({ ok: true });
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    expect(await held(alice)).toEqual([]);
    expect(phone.ids()).toHaveLength(2);
    // Neither key is left, so the next account to sign in here is joined without a question.
    expect([...phone.keys.keys()]).toEqual([]);
    await phone.account.signIn();
    await synced(phone.account);
    const next = signedIn(phone.account);
    expect(next).not.toBe(alice);
    expect(await held(next)).toHaveLength(2);
    phone.account.stop();
  });
});
