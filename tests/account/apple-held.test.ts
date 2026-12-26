import type { Auth, User } from 'firebase/auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountError } from '../../src/core/account';
import type { AppleProof, Send } from '../../src/account/apple-app';

const mocks = vi.hoisted(() => ({
  reauthPopup: null as ((user: unknown, provider: unknown) => Promise<unknown>) | null,
  reauthCred: null as ((user: unknown, credential: unknown) => Promise<unknown>) | null,
  revokeCalls: [] as unknown[][],
  revokeImpl: null as ((...args: unknown[]) => Promise<void>) | null,
}));

vi.mock('firebase/auth', async (original) => ({
  ...(await original<typeof import('firebase/auth')>()),
  signInWithPopup: () => Promise.resolve({}),
  signInWithCredential: () => Promise.resolve({}),
  reauthenticateWithPopup: (user: unknown, provider: unknown) =>
    mocks.reauthPopup ? mocks.reauthPopup(user, provider) : Promise.resolve({}),
  reauthenticateWithCredential: (user: unknown, credential: unknown) =>
    mocks.reauthCred ? mocks.reauthCred(user, credential) : Promise.resolve({}),
  revokeAccessToken: (...args: unknown[]) => {
    mocks.revokeCalls.push(args);
    return mocks.revokeImpl ? mocks.revokeImpl(...args) : Promise.resolve();
  },
}));

const { appleWay } = await import('../../src/account/apple');
const { appWay } = await import('../../src/account/apple-app');

const userOf = (uid: string) => ({ uid, getIdToken: () => Promise.resolve(`id-token-${uid}`) }) as unknown as User;
const authOf = (uid: string) =>
  ({
    currentUser: userOf(uid),
    config: { apiHost: 'identitytoolkit.googleapis.com', apiKey: 'test-key' },
    emulatorConfig: null,
  }) as unknown as Auth;

const popupResult = (token: string) => ({ _tokenResponse: { providerId: 'apple.com', oauthAccessToken: token } });
const proofOf = (code: string): AppleProof => ({ identityToken: 'a.b.c', nonce: `nonce-${code}`, authorizationCode: code });

beforeEach(() => {
  mocks.reauthPopup = null;
  mocks.reauthCred = null;
  mocks.revokeCalls.length = 0;
  mocks.revokeImpl = null;
});

describe('what a delete holds to end Apple\'s access with', () => {
  it("is used once on the site: a token whose revoke failed is not sent again, and the next try signs in again first", async () => {
    mocks.reauthPopup = () => Promise.resolve(popupResult('tok-once'));
    mocks.revokeImpl = () => Promise.reject(new Error('network error'));

    const way = appleWay();
    await way.again(userOf('alice'));
    await expect(way.revoke?.(authOf('alice'))).rejects.toThrow('network error');

    mocks.revokeImpl = () => Promise.resolve();
    await expect(way.revoke?.(authOf('alice'))).rejects.toBeInstanceOf(AccountError);
    expect(mocks.revokeCalls).toHaveLength(1);
  });

  it("is one learner's on the site: a token kept from another account is never sent", async () => {
    mocks.reauthPopup = () => Promise.resolve(popupResult('alice-tok'));

    const way = appleWay();
    await way.again(userOf('alice'));
    await expect(way.revoke?.(authOf('bob'))).rejects.toBeInstanceOf(AccountError);
    expect(mocks.revokeCalls).toHaveLength(0);
  });

  it('is the last sign-in\'s on the site: one that was given up on and ends late keeps nothing', async () => {
    let finishAlice!: () => void;
    let calls = 0;
    mocks.reauthPopup = () => {
      calls += 1;
      if (calls === 1) return new Promise((resolve) => (finishAlice = () => resolve(popupResult('alice-tok'))));
      return Promise.resolve(popupResult('bob-tok'));
    };

    const way = appleWay();
    const first = way.again(userOf('alice'));
    await way.again(userOf('bob'));
    finishAlice();
    await first;

    await way.revoke?.(authOf('bob'));
    expect(mocks.revokeCalls.map(([, tok]) => tok)).toEqual(['bob-tok']);
  });

  it("is one learner's in the app: a code kept from another account is never sent", async () => {
    const sent: string[] = [];
    const send: Send = (_url, init) => {
      sent.push(String(init.body));
      return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve('') });
    };

    const way = appWay(() => Promise.resolve(proofOf('alice-code')), send);
    await way.again(userOf('alice'));
    await expect(way.revoke?.(authOf('bob'))).rejects.toBeInstanceOf(AccountError);
    expect(sent).toEqual([]);
  });

  it('is the last sheet\'s in the app: one that was given up on and ends late keeps nothing', async () => {
    let finishAlice!: () => void;
    let calls = 0;
    const sheet = () => {
      calls += 1;
      if (calls === 1) return new Promise<AppleProof>((resolve) => (finishAlice = () => resolve(proofOf('alice-code'))));
      return Promise.resolve(proofOf('bob-code'));
    };
    const sent: Record<string, unknown>[] = [];
    const send: Send = (_url, init) => {
      sent.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve('') });
    };

    const way = appWay(sheet, send);
    const first = way.again(userOf('alice'));
    await way.again(userOf('bob'));
    finishAlice();
    await first;

    await way.revoke?.(authOf('bob'));
    expect(sent.map((body) => body['token'])).toEqual(['bob-code']);
  });
});
