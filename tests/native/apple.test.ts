import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountError } from '../../src/core/account';

/** The app's plugin, stood in for: what the sheet does next, and what it was called with. */
const sheet = vi.hoisted(() => ({ next: (): Promise<unknown> => Promise.resolve({}), calls: [] as unknown[][] }));
vi.mock('@capacitor/core', () => ({
  registerPlugin: (name: string) =>
    name === 'RidgeApple'
      ? {
          signIn: (...args: unknown[]) => {
            sheet.calls.push(args);
            return sheet.next();
          },
        }
      : {},
}));

const { appleSheet } = await import('../../src/native');

beforeEach(() => {
  sheet.calls.length = 0;
});

describe("the app's Sign in with Apple sheet, from the page", () => {
  it('is asked for with nothing, and hands back the token, the nonce, and the code alone', async () => {
    sheet.next = () => Promise.resolve({ identityToken: 'a.b.c', nonce: 'raw', authorizationCode: 'code', email: 'an address', fullName: { givenName: 'Some' }, user: '000123' });
    expect(await appleSheet()).toEqual({ identityToken: 'a.b.c', nonce: 'raw', authorizationCode: 'code' });
    expect(sheet.calls).toEqual([[]]);
  });

  it('is cancelled when the learner closes the sheet, and failed for anything else', async () => {
    sheet.next = () => Promise.reject(Object.assign(new Error('The operation couldn’t be completed.'), { code: 'cancelled' }));
    await expect(appleSheet()).rejects.toMatchObject({ why: 'cancelled' });
    sheet.next = () => Promise.reject(Object.assign(new Error('no'), { code: 'failed' }));
    await expect(appleSheet()).rejects.toMatchObject({ why: 'failed' });
    sheet.next = () => Promise.reject(new Error('not implemented'));
    const error: unknown = await appleSheet().catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(AccountError);
    expect((error as AccountError).why).toBe('failed');
  });

  it('is failed when any of the three is missing or empty', async () => {
    for (const got of [{}, { identityToken: 'a.b.c', nonce: 'raw' }, { identityToken: 'a.b.c', nonce: '', authorizationCode: 'code' }, { identityToken: 5, nonce: 'raw', authorizationCode: 'code' }]) {
      sheet.next = () => Promise.resolve(got);
      await expect(appleSheet(), JSON.stringify(got)).rejects.toMatchObject({ why: 'failed' });
    }
  });
});
