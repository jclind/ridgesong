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
import { coursesOf, everyEvent, lastPlayed } from '../engine/course';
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
 * is what a notification fires by. Where a clock set back, or a flight west, leaves the wall's
 * date before the log's last day, they start from the log's day: a lesson played now is
 * stamped with it, so that is the day it keeps.
 */
export function reminderItems(store: Store, course: CourseSpec, state: ReminderState, at: number): readonly ReminderItem[] {
  const { choice, permission } = state;
  if (!choice.on || permission !== 'granted') return [];
  const events = everyEvent(store, course);
  // The lesson it names is the next one of the course they played last, and a test's section is in whichever course has it.
  const open = lastPlayed(store, course);
  const courses = coursesOf(course);
  const about = (section: string | null) => courses.find((one) => one.sections.some(({ id }) => id === section)) ?? open;
  const minute = choice.time ? choice.time.hour * 60 + choice.time.minute : automaticMinute(events);
  const wall = calendarDay(at);
  const today = store.today() > wall ? store.today() : wall;
  // On a day the wall hasn't reached yet, no time of it has gone.
  return reminderDays(events, today, today === wall ? minuteOfDay(at) : -1, minute, courses.flatMap((one) => one.sections)).map((day) => ({
    day: day.day,
    hour: Math.floor(day.minute / 60),
    minute: day.minute % 60,
    body: reminderSays(day, store.events(about(day.section).id), about(day.section)),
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

/** How long the app's first page waits for the system to say whether notifications are allowed, in ms. The system can take minutes, as on a phone just started, and the page shows without it. */
const WAITS = 300;

/** Reads what the system and the device know, then keeps the reminders set for as long as the page lives. */
export async function appReminders({ win, plugin, store, course, now = () => Date.now() }: AppRemindersOptions): Promise<Reminders> {
  /** The system's answer, or `null` when the plugin couldn't say. */
  const read = async (): Promise<Answer | null> => (await plugin.permission().catch(() => null))?.permission ?? null;
  const reading = read();
  const [first, kept] = await Promise.all([Promise.race([reading, new Promise<'late'>((done) => void setTimeout(() => done('late'), WAITS))]), plugin.load().catch(() => ({ text: null }))]);
  /** False until the system has answered once. Until then nothing is set, since setting none would clear the week iOS already holds. */
  let known = first !== 'late';
  const choice = readChoice(kept.text);
  // A reminder that is on was allowed when it was turned on, so until the system says otherwise it shows as on.
  let state: ReminderState = { permission: first === 'late' ? (choice.on ? 'granted' : 'not-asked') : (first ?? 'not-asked'), choice };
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
    // An empty log clears the week whatever the system says: progress that was erased reminds nobody.
    if (!known && everyEvent(store, course).length > 0) return;
    queue = queue.then(async () => {
      const items = reminderItems(store, course, state, now());
      const text = JSON.stringify(items);
      if (text === sent) return;
      // Forgotten first: a set that fails partway leaves iOS holding neither list.
      sent = '';
      await plugin.schedule({ items });
      sent = text;
    }).catch(() => {
      // Set again on the next change. A reminder that didn't get set is no reason to stop a page.
    });
  };
  // Each read and each prompt takes a number. An answer that a later one overtook is dropped,
  // so a slow read from coming to the front can't undo an Allow given since.
  let asked = 0;
  const refresh = async (answer = read()) => {
    const mine = ++asked;
    // Read first: a choice saved while the system answers stays saved.
    const permission = await answer;
    if (mine !== asked || permission === null) return;
    known = true;
    change({ ...state, permission });
    sync();
  };
  // One write at a time, and each writes the choice as it is then, so the last one saved is the one kept.
  let keeping = Promise.resolve();

  store.subscribe(sync);
  // Notifications can be turned off or on in Settings while the app is away.
  win.document.addEventListener('visibilitychange', () => {
    if (!win.document.hidden) void refresh();
  });
  if (known) sync();
  else void refresh(reading);

  return {
    state: () => state,
    request: async () => {
      ++asked;
      const permission = (await plugin.request().catch(() => null))?.permission ?? (await read()) ?? 'denied';
      ++asked;
      known = true;
      change({ ...state, permission });
      sync();
      return permission;
    },
    save: async (choice) => {
      change({ ...state, choice });
      sync();
      keeping = keeping.then(() => plugin.keep({ text: JSON.stringify(state.choice) })).catch(() => {});
      await keeping;
    },
    openSettings: () => void plugin.openSettings().catch(() => {}),
    subscribe: (changed) => {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
  };
}
