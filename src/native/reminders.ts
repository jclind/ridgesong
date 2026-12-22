/**
 * The daily reminder in the app: the learner's choice kept on the device, and the
 * reminders themselves set to match the log. iOS can't skip one day of a repeating
 * notification, so the rule hands back a week of single ones, and they are all set again
 * when the app opens, comes to the front, saves an event, or the choice changes. A learner
 * who stops opening the app hears a week of them and then nothing.
 */
import type { ReminderChoice, ReminderPermission, ReminderState, Reminders, TimeOfDay } from '../core/controller';
import { calendarDay, isLocalDate, minuteOfDay } from '../core/day';
import type { Store } from '../core/storage';
import { NO_REMINDER } from '../core/web';
import type { CourseSpec } from '../engine/course';
import { reminderSays } from '../lesson/next';
import { automaticMinute, reminderDays } from '../progress/reminder';

type Answer = Exclude<ReminderPermission, 'unavailable'>;

/** One reminder for the plugin to set: a local day and time, and what it says. */
export interface ReminderItem {
  readonly day: string;
  readonly hour: number;
  readonly minute: number;
  readonly body: string;
}

/** The RidgeReminders plugin, in `ios/App/App/RidgeReminders.swift`. */
export interface ReminderPlugin {
  permission(): Promise<{ permission: Answer }>;
  request(): Promise<{ permission: Answer }>;
  /** The choice as it was kept, or `null` before anything was. */
  load(): Promise<{ text: string | null }>;
  keep(options: { text: string }): Promise<void>;
  /** Replaces every reminder the app has set with these. */
  schedule(options: { items: readonly ReminderItem[] }): Promise<void>;
  openSettings(): Promise<void>;
}

const isTime = (value: unknown): value is TimeOfDay => {
  if (typeof value !== 'object' || value === null) return false;
  const { hour, minute } = value as Record<string, unknown>;
  return Number.isInteger(hour) && Number.isInteger(minute) && (hour as number) >= 0 && (hour as number) < 24 && (minute as number) >= 0 && (minute as number) < 60;
};

/** The choice from its kept text. Anything this build can't read is the choice never made. */
export function readChoice(text: string | null): ReminderChoice {
  if (text === null) return NO_REMINDER;
  try {
    const kept = JSON.parse(text) as Record<string, unknown>;
    const { on, time, offered } = kept;
    return { on: on === true, time: isTime(time) ? { hour: time.hour, minute: time.minute } : null, offered: Array.isArray(offered) ? offered.filter(isLocalDate) : [] };
  } catch {
    return NO_REMINDER;
  }
}

/**
 * The week of reminders the log and the choice call for, at the instant `at`. None unless the
 * learner turned it on and the system allows it. The days are the wall calendar's, since that
 * is what a notification fires by, even where a clock set back keeps the log's day later.
 */
export function reminderItems(store: Store, course: CourseSpec, state: ReminderState, at: number): readonly ReminderItem[] {
  const { choice, permission } = state;
  if (!choice.on || permission !== 'granted') return [];
  const events = store.events(course.id);
  const minute = choice.time ? choice.time.hour * 60 + choice.time.minute : automaticMinute(events);
  return reminderDays(events, calendarDay(at), minuteOfDay(at), minute, course.sections).map((day) => ({
    day: day.day,
    hour: Math.floor(day.minute / 60),
    minute: day.minute % 60,
    body: reminderSays(day, events, course),
  }));
}

export interface AppRemindersOptions {
  readonly win: Window;
  readonly plugin: ReminderPlugin;
  readonly store: Store;
  readonly course: CourseSpec;
  /** The clock the store stamps events with. Left out, the device clock. A dev build passes its moved one. */
  readonly now?: (() => number) | undefined;
}

/** Reads what the system and the device know, then keeps the reminders set for as long as the page lives. */
export async function appReminders({ win, plugin, store, course, now = () => Date.now() }: AppRemindersOptions): Promise<Reminders> {
  const read = async (): Promise<Answer> => (await plugin.permission().catch(() => ({ permission: 'not-asked' as const }))).permission;
  let state: ReminderState = { permission: await read(), choice: readChoice((await plugin.load().catch(() => ({ text: null }))).text) };
  const listeners = new Set<() => void>();
  const change = (next: ReminderState) => {
    const moved = JSON.stringify(next) !== JSON.stringify(state);
    state = next;
    if (moved) for (const changed of listeners) changed();
  };

  // One setting at a time, and only when the list changed, since each replaces all of them.
  let sent = '';
  let queue = Promise.resolve();
  const sync = () => {
    queue = queue.then(async () => {
      const items = reminderItems(store, course, state, now());
      const text = JSON.stringify(items);
      if (text === sent) return;
      await plugin.schedule({ items });
      sent = text;
    }).catch(() => {
      // Set again on the next change. A reminder that didn't get set is no reason to stop a page.
    });
  };
  const refresh = async () => {
    // Read first: a choice saved while the system answers stays saved.
    const permission = await read();
    change({ ...state, permission });
    sync();
  };

  store.subscribe(sync);
  // Notifications can be turned off or on in Settings while the app is away.
  win.document.addEventListener('visibilitychange', () => {
    if (!win.document.hidden) void refresh();
  });
  sync();

  return {
    state: () => state,
    request: async () => {
      const { permission } = await plugin.request().catch(() => ({ permission: 'denied' as const }));
      change({ ...state, permission });
      sync();
      return permission;
    },
    save: async (choice) => {
      change({ ...state, choice });
      await plugin.keep({ text: JSON.stringify(choice) }).catch(() => {});
      sync();
    },
    openSettings: () => void plugin.openSettings().catch(() => {}),
    subscribe: (changed) => {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
  };
}
