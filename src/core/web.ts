/** The web's stand-ins for what only a native shell can do. They do nothing, on purpose. */
import type { Haptics, Reminders } from './controller';

export const webHaptics: Haptics = {
  tap() {},
  notify() {},
  play() {},
  stop() {},
};

export const webReminders: Reminders = {
  permission: () => Promise.resolve('unavailable'),
  request: () => Promise.resolve('unavailable'),
  setDaily: () => Promise.resolve(),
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
