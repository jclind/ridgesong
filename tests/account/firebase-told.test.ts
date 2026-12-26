import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Way } from '../../src/account/firebase';

const mockState = vi.hoisted(() => ({
  user: null as { uid: string; seq: number } | null,
  seq: 0,
  deleted: [] as { uid: string; seq: number }[],
  watchers: new Set<(user: { uid: string; seq: number } | null) => void>(),
}));

vi.mock('firebase/app', () => ({
  initializeApp: () => ({}),
}));

vi.mock('firebase/auth', () => ({
  browserLocalPersistence: {},
  indexedDBLocalPersistence: {},
  initializeAuth: () => ({
    get currentUser() {
      return mockState.user;
    },
    authStateReady: () => Promise.resolve(),
  }),
  onAuthStateChanged: (_auth: unknown, cb: (user: { uid: string; seq: number } | null) => void) => {
    mockState.watchers.add(cb);
    return () => void mockState.watchers.delete(cb);
  },
  reload: () => Promise.resolve(),
  signOut: () => {
    mockState.user = null;
    for (const cb of mockState.watchers) cb(null);
    return Promise.resolve();
  },
  deleteUser: (user: { uid: string; seq: number }) => {
    mockState.deleted.push(user);
    mockState.user = null;
    return Promise.resolve();
  },
}));

vi.mock('firebase/firestore/lite', () => ({
  getFirestore: () => ({}),
}));

const { firebaseServer } = await import('../../src/account/firebase');

beforeEach(() => {
  mockState.user = null;
  mockState.seq = 0;
  mockState.deleted.length = 0;
  mockState.watchers.clear();
});

describe('who Apple has been told of, on Firebase', () => {
  it('does not allow remove() to delete a new sign-in using a stale told flag left from an earlier revoke()', async () => {
    let revokes = 0;
    let duringRevoke: (() => Promise<void>) | null = null;
    const way: Way = {
      asks: true,
      signIn: async () => {
        mockState.user = { uid: 'uid-alice', seq: ++mockState.seq };
      },
      again: async () => {},
      revoke: async () => {
        revokes += 1;
        await duringRevoke?.();
      },
    };
    const server = await firebaseServer({ config: { apiKey: 'k', projectId: 'p' }, way });

    // Alice signs in, re-authenticates, and starts revoke().
    expect(await server.identity.signIn()).toBe('uid-alice');
    await server.identity.again('uid-alice');
    // Another tab signs Alice out while revoke() is in flight.
    duringRevoke = () => server.identity.signOut();
    await server.identity.revoke('uid-alice');
    expect(revokes).toBe(1);
    await expect(server.identity.remove('uid-alice')).rejects.toMatchObject({ why: 'failed' });

    // Later, Alice signs in again (a fresh session and fresh Apple grant).
    duringRevoke = null;
    expect(await server.identity.signIn()).toBe('uid-alice');
    expect(mockState.user?.seq).toBe(2);

    // Calling remove() without revoking the new Apple grant must be refused.
    await expect(server.identity.remove('uid-alice')).rejects.toMatchObject({ why: 'failed' });
    expect(mockState.deleted).toEqual([]);
  });

  it('clears told on again() so remove() cannot delete after a new sign-in again without calling revoke() again', async () => {
    const way: Way = {
      asks: true,
      signIn: async () => {
        mockState.user = { uid: 'uid-alice', seq: ++mockState.seq };
      },
      again: async () => {},
      revoke: async () => {},
    };
    const server = await firebaseServer({ config: { apiKey: 'k', projectId: 'p' }, way });

    await server.identity.signIn();
    await server.identity.again('uid-alice');
    await server.identity.revoke('uid-alice');
    // Erase failed before remove() was called. Later, a second delete calls again() (fresh Apple grant),
    // and remove() must refuse unless revoke() is called again since that again().
    await server.identity.again('uid-alice');
    await expect(server.identity.remove('uid-alice')).rejects.toMatchObject({ why: 'failed' });
    expect(mockState.deleted).toEqual([]);
  });
});
