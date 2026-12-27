import { describe, expect, it } from 'vitest';
import { youSays } from '../../src/tabs';

describe("the You tab's dot", () => {
  it('is worn while the device has no account, and says so', () => {
    expect(youSays({ status: 'signed-out' })).toBe('No account yet');
    expect(youSays({ status: 'signing-in' })).toBe('No account yet');
  });

  it('is worn while a save to the account has kept going wrong, and while the account has a question', () => {
    expect(youSays({ status: 'signed-in', id: 'a', sync: 'trouble', lasting: { kind: 'refused', days: 3 } })).toBe('A problem with your account');
    expect(youSays({ status: 'signed-in', id: 'a', sync: 'asking' })).toBe('A question about your account');
  });

  it('is not worn for anything sync says that has not lasted, or in a build with no accounts', () => {
    for (const sync of ['starting', 'ok', 'offline', 'trouble'] as const) expect(youSays({ status: 'signed-in', id: 'a', sync }), sync).toBe('');
    expect(youSays({ status: 'unavailable' })).toBe('');
  });
});
