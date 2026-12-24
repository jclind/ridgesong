import { describe, expect, it } from 'vitest';
import { accountValue, places, removeSaid, savedInAccount, signInSaid, syncSaid } from '../../src/about/account';
import type { AccountState } from '../../src/core/account';

const browser = { here: 'This browser', device: 'this browser', kept: 'in this browser' };
const phone = { here: 'This phone', device: 'this phone', kept: 'on this phone' };
const signedIn = (sync: Extract<AccountState, { status: 'signed-in' }>['sync']): AccountState => ({ status: 'signed-in', id: 'uid', sync });

describe("what About's account row says", () => {
  it('names the one thing to do, or how sync stands', () => {
    expect(accountValue({ status: 'signed-out' })).toBe('Sign in');
    expect(accountValue({ status: 'signing-in' })).toBe('Signing in');
    expect((['starting', 'ok', 'offline', 'trouble', 'asking'] as const).map((sync) => accountValue(signedIn(sync)))).toEqual(['Syncing', 'Synced', 'Offline', 'Not syncing', 'One question']);
  });

  it('says nothing in a build with no accounts', () => {
    expect(accountValue({ status: 'unavailable' })).toBe('');
  });

  it('counts progress as in the account once signed in, and not while the question is open', () => {
    expect((['starting', 'ok', 'offline', 'trouble'] as const).map((sync) => savedInAccount(signedIn(sync)))).toEqual([true, true, true, true]);
    for (const state of [signedIn('asking'), { status: 'signed-out' }, { status: 'signing-in' }, { status: 'unavailable' }] as const) expect(savedInAccount(state)).toBe(false);
  });
});

describe("what the account's page says", () => {
  it('says where progress is whenever sync is not going through, in the words of the place', () => {
    expect(syncSaid('offline', browser)).toBe("Offline. Your progress is saved in this browser and syncs when you're back online.");
    expect(syncSaid('offline', phone)).toBe("Offline. Your progress is saved on this phone and syncs when you're back online.");
    expect(syncSaid('trouble', browser)).toBe("Sync isn't working. Your progress is saved in this browser, and sync tries again each time you open Ridgesong.");
    expect(syncSaid('trouble', phone)).toContain('saved on this phone');
  });

  it('says Synced only when the last sync went through', () => {
    expect(syncSaid('ok', browser)).toMatch(/^Synced\./);
    for (const sync of ['starting', 'offline', 'trouble'] as const) expect(syncSaid(sync, browser)).not.toMatch(/Synced/);
  });

  it('says nothing when the learner closed the sheet, and what to do when the network or the sign-in failed', () => {
    expect(signInSaid('cancelled')).toBeNull();
    expect(signInSaid('offline')).toContain('Check your connection');
    expect(signInSaid('failed')).toBe("Signing in didn't work. Try again.");
    expect(removeSaid('cancelled')).toBeNull();
    expect(removeSaid('offline')).toBe("Couldn't delete your account. Check your connection, then try again.");
    expect(removeSaid('failed')).toBe("Couldn't delete your account. Try again.");
  });
});

describe('the drawing of where progress is', () => {
  const ridge = { notes: [60, 64, 67, 64, 60], done: 2 };
  const drawn = (link: Parameters<typeof places>[1], other: Parameters<typeof places>[2]) => places(ridge, link, other, 'What a screen reader says', browser);

  it('names both places and reads as one picture to a screen reader', () => {
    const html = drawn('on', 'same');
    expect(html).toContain('role="img" aria-label="What a screen reader says"');
    expect(html).toContain('<b>This browser</b>');
    expect(html).toContain('<b>Your account</b>');
    expect(places(ridge, 'on', 'same', 'x', phone)).toContain('<b>This phone</b>');
  });

  it("draws the account as this device's own ridge only when it holds a copy of it", () => {
    const inked = (html: string) => (html.match(/fill="var\(--ink\)"/g) ?? []).length;
    // Two stops done, on each side.
    expect(inked(drawn('on', 'same'))).toBe(4);
    expect(inked(drawn('off', 'stale'))).toBe(4);
    expect(inked(drawn('cut', 'goes'))).toBe(4);
    // An account this device can't see into claims no progress: a dashed line, no stops, no fill.
    const unseen = drawn('plus', 'unseen');
    expect(inked(unseen)).toBe(2);
    expect(unseen).toContain('stroke-dasharray');
    expect(unseen).toContain('class="place97 unseen97"');
  });

  it('marks each state its own way', () => {
    expect(drawn('on', 'same')).toContain('class="link97 on97"');
    expect(drawn('off', 'stale')).toContain('class="place97 stale97"');
    expect(drawn('cut', 'goes')).toContain('class="place97 goes97"');
    expect(drawn('on', 'same')).toContain('class="place97">');
  });
});
