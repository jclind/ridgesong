import { describe, expect, it } from 'vitest';
import { appRoute, slideBetween } from '../../src/shell/routes';
import type { AppRoute } from '../../src/shell/routes';

const YOU: AppRoute = { name: 'you' };
const SETTINGS: AppRoute = { name: 'settings' };
const BACKUP: AppRoute = { name: 'settings', params: { page: 'backup' } };

describe('an address written for About, which Settings replaced', () => {
  it('lands on Settings, and on the page that holds what its page held', () => {
    expect(appRoute({ name: 'about' })).toEqual({ name: 'settings' });
    expect(appRoute({ name: 'about', params: { page: 'backup' } })).toEqual(BACKUP);
    // Restoring is half of the backup code's page now.
    expect(appRoute({ name: 'about', params: { page: 'restore' } })).toEqual(BACKUP);
    expect(appRoute({ name: 'about', params: { page: 'reminder' } })).toEqual({ name: 'settings', params: { page: 'reminder' } });
    expect(appRoute({ name: 'about', params: { page: 'delete' } })).toEqual({ name: 'settings', params: { page: 'delete' } });
    // The account had a page of its own. Its rows are Settings' now.
    expect(appRoute({ name: 'about', params: { page: 'account' } })).toEqual({ name: 'settings' });
    expect(appRoute({ name: 'about', params: { page: 'nothing' } })).toEqual({ name: 'settings' });
  });

  it('knows You and Settings by their own names', () => {
    expect(appRoute({ name: 'you' })).toEqual(YOU);
    expect(appRoute({ name: 'settings', params: { page: 'signout' } })).toEqual({ name: 'settings', params: { page: 'signout' } });
  });
});

describe('the slide between pages behind the You tab', () => {
  it('goes on to a page one step further in, and back to one a step nearer', () => {
    expect(slideBetween(YOU, SETTINGS)).toBe('on');
    expect(slideBetween(SETTINGS, BACKUP)).toBe('on');
    expect(slideBetween(SETTINGS, { name: 'settings', params: { page: 'startover' } })).toBe('on');
    expect(slideBetween({ name: 'settings', params: { page: 'startover' } }, SETTINGS)).toBe('back');
    expect(slideBetween(SETTINGS, { name: 'credits' })).toBe('on');
    expect(slideBetween(SETTINGS, { name: 'privacy' })).toBe('on');
    expect(slideBetween(BACKUP, SETTINGS)).toBe('back');
    expect(slideBetween({ name: 'credits' }, SETTINGS)).toBe('back');
    expect(slideBetween({ name: 'privacy' }, SETTINGS)).toBe('back');
    expect(slideBetween(SETTINGS, YOU)).toBe('back');
  });

  it('is for no other move: a tab to a tab, a page that skips a step, or one page of Settings to another', () => {
    expect(slideBetween({ name: 'home' }, YOU)).toBeNull();
    expect(slideBetween(YOU, { name: 'streak' })).toBeNull();
    expect(slideBetween({ name: 'first' }, { name: 'settings', params: { page: 'played' } })).toBeNull();
    expect(slideBetween({ name: 'settings', params: { page: 'signout' } }, YOU)).toBeNull();
    expect(slideBetween(BACKUP, { name: 'settings', params: { page: 'delete' } })).toBeNull();
    expect(slideBetween(YOU, YOU)).toBeNull();
    expect(slideBetween(YOU, { name: 'privacy' })).toBeNull();
    expect(slideBetween({ name: 'privacy' }, { name: 'credits' })).toBeNull();
  });
});
