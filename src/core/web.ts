/** The web's stand-ins for what only a native shell can do. They do nothing, on purpose. */
import type { Account } from './account';
import type { Haptics, ReminderChoice, Reminders } from './controller';

export const webHaptics: Haptics = {
  tap() {},
  notify() {},
  play() {},
  stop() {},
};

/** A choice with the reminder off and never offered. */
export const NO_REMINDER: ReminderChoice = { on: false, time: null, offered: [] };

export const webReminders: Reminders = {
  state: () => ({ permission: 'unavailable', choice: NO_REMINDER }),
  request: () => Promise.resolve('unavailable'),
  save: () => Promise.resolve(),
  openSettings() {},
  subscribe: () => () => {},
};

/** The account in a build that has none: nothing to sign in to, and nothing sent anywhere. */
export const noAccount: Account = {
  state: () => ({ status: 'unavailable' }),
  asksAgain: () => false,
  prepare() {},
  signIn: () => Promise.resolve({ ok: false, why: 'failed' }),
  signOut: () => Promise.resolve(),
  signOutAndErase: () => Promise.resolve({ ok: false, why: 'failed' }),
  join: () => Promise.resolve(),
  remove: () => Promise.resolve({ ok: false, why: 'failed' }),
  subscribe: () => () => {},
};

/**
 * Puts text on the clipboard, and says whether it got there. A browser allows it only inside
 * a tap, and Safari only when nothing was waited for first.
 */
export const webCopy = (win: Window) => async (text: string): Promise<boolean> => {
  try {
    await win.navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};
