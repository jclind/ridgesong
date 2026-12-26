import type { Auth, User } from 'firebase/auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountError } from '../../src/core/account';

/** Firebase's window, stood in for: what each call was handed, and what the sign-in before a delete hands back. */
const calls = vi.hoisted(() => ({ signIn: [] as unknown[][], again: [] as unknown[][], revoke: [] as unknown[][], token: 'apple-token' as string | undefined }));
vi.mock('firebase/auth', async (original) => ({
  ...(await original<typeof import('firebase/auth')>()),
  signInWithPopup: (...args: unknown[]) => {
    calls.signIn.push(args);
    return Promise.resolve({});
  },
  reauthenticateWithPopup: (...args: unknown[]) => {
    calls.again.push(args);
    return Promise.resolve({ _tokenResponse: { providerId: 'apple.com', ...(calls.token ? { oauthAccessToken: calls.token } : { oauthIdToken: 'an-id-token' }) } });
  },
  revokeAccessToken: (...args: unknown[]) => {
    calls.revoke.push(args);
    return Promise.resolve();
  },
}));

const { browserPopupRedirectResolver, OAuthProvider } = await import('firebase/auth');
const { appleWay } = await import('../../src/account/apple');

const auth = { currentUser: { uid: 'alice' } } as Auth;
const user = { uid: 'alice' } as User;
beforeEach(() => {
  calls.signIn.length = 0;
  calls.again.length = 0;
  calls.revoke.length = 0;
  calls.token = 'apple-token';
});

describe("the site's Sign in with Apple", () => {
  it('opens a window for Apple and asks it for nothing: no scopes, so no name and no email', async () => {
    await appleWay().signIn(auth);
    const [handed, provider, resolver] = calls.signIn[0] ?? [];
    expect(handed).toBe(auth);
    expect(provider).toBeInstanceOf(OAuthProvider);
    const asked = provider as InstanceType<typeof OAuthProvider>;
    expect(asked.providerId).toBe('apple.com');
    expect(asked.getScopes()).toEqual([]);
    expect(asked.getCustomParameters()).toEqual({});
    // The window's code is Auth's own, handed over as Auth starts, so no call names it.
    expect(resolver).toBeUndefined();
  });

  it("hands Firebase the window's code to start with, and says a delete will show the window once more", () => {
    const way = appleWay();
    expect(way.popup).toBe(browserPopupRedirectResolver);
    expect(way.asks).toBe(true);
  });

  it("tells Apple the site's access is over with the token the sign-in before a delete handed back, once", async () => {
    const way = appleWay();
    await way.again(user);
    expect(calls.again[0]?.[0]).toBe(user);
    const again = calls.again[0]?.[1] as InstanceType<typeof OAuthProvider>;
    expect(again.providerId).toBe('apple.com');
    expect(again.getScopes()).toEqual([]);
    expect(again.getCustomParameters()).toEqual({});
    await way.revoke?.(auth);
    expect(calls.revoke).toEqual([[auth, 'apple-token']]);
    // Apple takes a token once, so a second delete has to sign in again first.
    await expect(way.revoke?.(auth)).rejects.toBeInstanceOf(AccountError);
    expect(calls.revoke).toHaveLength(1);
  });

  it('deletes nothing when there is no token to tell Apple with', async () => {
    const way = appleWay();
    await expect(way.revoke?.(auth)).rejects.toMatchObject({ why: 'failed' });
    calls.token = undefined;
    await way.again(user);
    await expect(way.revoke?.(auth)).rejects.toMatchObject({ why: 'failed' });
    expect(calls.revoke).toEqual([]);
  });

  it("keeps one server's token from another's", async () => {
    const [one, other] = [appleWay(), appleWay()];
    await one.again(user);
    await expect(other.revoke?.(auth)).rejects.toMatchObject({ why: 'failed' });
  });
});
