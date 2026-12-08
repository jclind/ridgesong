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
