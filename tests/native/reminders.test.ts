import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProgressEvent } from '../../src/core/events';
import type { Store } from '../../src/core/storage';
import { THEORY } from '../../src/courses';
import { appReminders, readChoice } from '../../src/native/reminders';
import type { ReminderItem, ReminderPlugin } from '../../src/native/reminders';
import { createStore } from '../../src/store/store';
import { origin } from '../support/origin';
import { day, lessonsOn } from '../support/log';

/** A store with a log and a day, and the one listener the keeper sets. */
function storeOf(events: ProgressEvent[], today = day(3)) {
  let changed = () => {};
  const store = {
    events: () => events,
    today: () => today,
    subscribe: (listener: () => void) => {
      changed = listener;
      return () => {};
    },
  } as unknown as Store;
  return { store, add: (event: ProgressEvent) => (events.push(event), changed()) };
}

/** The plugin, answering as iOS would, with what it was asked to set. */
function pluginOf(permission: 'granted' | 'denied' | 'not-asked', kept: string | null = null) {
  const sets: (readonly ReminderItem[])[] = [];
  const plugin: ReminderPlugin = {
    permission: () => Promise.resolve({ permission }),
    request: vi.fn(() => Promise.resolve({ permission: 'granted' as const })),
    load: () => Promise.resolve({ text: kept }),
    keep: vi.fn(() => Promise.resolve()),
    schedule: ({ items }) => {
      sets.push(items);
      return Promise.resolve();
    },
    openSettings: () => Promise.resolve(),
  };
  return { plugin, sets };
}

const settle = () => new Promise((done) => setTimeout(done, 0));
const win = { document: { hidden: false, addEventListener() {} } } as unknown as Window;

describe('the choice kept on the phone', () => {
  it('reads back what was kept, and anything else as never chosen', () => {
    expect(readChoice('{"on":true,"time":{"hour":20,"minute":15},"offered":["2026-12-07"]}')).toEqual({ on: true, time: { hour: 20, minute: 15 }, offered: ['2026-12-07'] });
    expect(readChoice(null)).toEqual({ on: false, time: null, offered: [] });
    expect(readChoice('not json')).toEqual({ on: false, time: null, offered: [] });
    expect(readChoice('{"on":"yes","time":{"hour":25,"minute":0},"offered":["2026-02-30",4]}')).toEqual({ on: false, time: null, offered: [] });
  });
});

describe('the reminders the app sets', () => {
  // Noon on the device, so today's 23:59 is still to come.
  beforeEach(() => void vi.spyOn(Date, 'now').mockReturnValue(Date.parse(`${day(3)}T12:00:00`)));
  afterEach(() => void vi.restoreAllMocks());

  it('are none while the reminder is off, and a week once it is turned on', async () => {
    const { store } = storeOf(lessonsOn(0, 1, 2));
    const { plugin, sets } = pluginOf('granted');
    const reminders = await appReminders({ win, plugin, store, course: THEORY });
    await settle();
    expect(sets).toEqual([[]]);
    await reminders.save({ on: true, time: { hour: 23, minute: 59 }, offered: [] });
    await settle();
    const week = sets.at(-1) ?? [];
    expect(week).toHaveLength(7);
    expect(week[0]).toMatchObject({ day: day(3), hour: 23, minute: 59, body: 'One lesson keeps your 3-day streak going.' });
    expect(plugin.keep).toHaveBeenCalledWith({ text: JSON.stringify({ on: true, time: { hour: 23, minute: 59 }, offered: [] }) });
  });

  it('are none while iOS says no, whatever the choice', async () => {
    const { store } = storeOf(lessonsOn(0, 1, 2));
    const { plugin, sets } = pluginOf('denied', '{"on":true,"time":null,"offered":[]}');
    await appReminders({ win, plugin, store, course: THEORY });
    await settle();
    expect(sets).toEqual([[]]);
  });

  it('are set again when a lesson is saved, and today\'s goes', async () => {
    const { store, add } = storeOf(lessonsOn(0, 1, 2));
    const { plugin, sets } = pluginOf('granted', '{"on":true,"time":{"hour":23,"minute":59},"offered":[]}');
    await appReminders({ win, plugin, store, course: THEORY });
    await settle();
    expect(sets.at(-1)?.[0]?.day).toBe(day(3));
    add(lessonsOn(3)[0] as ProgressEvent);
    await settle();
    expect(sets.at(-1)?.[0]?.day).toBe(day(4));
    // A change that moves no reminder sets nothing again.
    const count = sets.length;
    add(lessonsOn(3)[0] as ProgressEvent);
    await settle();
    expect(sets).toHaveLength(count);
  });

  it('start from the log\'s day when a clock set back leaves the wall\'s date before it, so a lesson played now clears that day', async () => {
    const { store } = storeOf(lessonsOn(0, 1, 2), day(5));
    const { plugin, sets } = pluginOf('granted', '{"on":true,"time":{"hour":23,"minute":59},"offered":[]}');
    await appReminders({ win, plugin, store, course: THEORY });
    await settle();
    expect(sets.at(-1)?.[0]?.day).toBe(day(5));
    expect(sets.at(-1)).toHaveLength(7);
  });

  it('asks iOS only when asked to, and says what it answered', async () => {
    const { store } = storeOf(lessonsOn(0));
    const { plugin } = pluginOf('not-asked');
    const reminders = await appReminders({ win, plugin, store, course: THEORY });
    expect(reminders.state().permission).toBe('not-asked');
    expect(plugin.request).not.toHaveBeenCalled();
    const heard = vi.fn();
    reminders.subscribe(heard);
    expect(await reminders.request()).toBe('granted');
    expect(reminders.state().permission).toBe('granted');
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('never hold up the first page for a system that is slow to answer, and set the week once it has', async () => {
    const { store, add } = storeOf(lessonsOn(0, 1, 2));
    let answer: (value: { permission: 'granted' }) => void = () => {};
    const { plugin, sets } = pluginOf('granted', '{"on":true,"time":{"hour":23,"minute":59},"offered":[]}');
    plugin.permission = () => new Promise((done) => (answer = done));
    const reminders = await appReminders({ win, plugin, store, course: THEORY });
    // It is on, so it was allowed once, and shows as on.
    expect(reminders.state()).toEqual({ permission: 'granted', choice: { on: true, time: { hour: 23, minute: 59 }, offered: [] } });
    // Nothing is set until it answers, whatever is saved meanwhile: an empty week would clear the one iOS holds.
    for (const event of lessonsOn(3)) add(event);
    await settle();
    expect(sets).toEqual([]);
    answer({ permission: 'granted' });
    await settle();
    expect(reminders.state().permission).toBe('granted');
    expect(sets.at(-1)).toHaveLength(7);
  });

  it('clear the week when progress is erased, even while the system has yet to answer', async () => {
    const log = lessonsOn(0, 1, 2);
    let changed = () => {};
    const store = { ...storeOf([]).store, events: () => log, subscribe: (listener: () => void) => ((changed = listener), () => {}) } as unknown as Store;
    const { plugin, sets } = pluginOf('granted', '{"on":true,"time":{"hour":23,"minute":59},"offered":[]}');
    plugin.permission = () => new Promise(() => {});
    await appReminders({ win, plugin, store, course: THEORY });
    changed();
    await settle();
    expect(sets).toEqual([]);
    log.length = 0;
    changed();
    await settle();
    expect(sets).toEqual([[]]);
  });

  it('drop a slow read from coming to the front once the learner has allowed since', async () => {
    const { store } = storeOf(lessonsOn(0, 1, 2));
    let answer: (value: { permission: 'not-asked' }) => void = () => {};
    let visible: () => void = () => {};
    const page = { document: { hidden: false, addEventListener: (_: string, listener: () => void) => (visible = listener) } } as unknown as Window;
    const { plugin, sets } = pluginOf('not-asked', '{"on":true,"time":{"hour":23,"minute":59},"offered":[]}');
    const reminders = await appReminders({ win: page, plugin, store, course: THEORY });
    plugin.permission = () => new Promise((done) => (answer = done));
    visible();
    expect(await reminders.request()).toBe('granted');
    answer({ permission: 'not-asked' });
    await settle();
    expect(reminders.state().permission).toBe('granted');
    expect(sets.at(-1)).toHaveLength(7);
  });

  it('keep the last of two quick saves', async () => {
    const { store } = storeOf(lessonsOn(0));
    const { plugin } = pluginOf('granted');
    const reminders = await appReminders({ win, plugin, store, course: THEORY });
    await Promise.all([reminders.save({ on: true, time: null, offered: [] }), reminders.save({ on: false, time: null, offered: [] })]);
    expect(vi.mocked(plugin.keep).mock.calls.at(-1)?.[0].text).toBe(JSON.stringify({ on: false, time: null, offered: [] }));
  });

  it('set a list again after a set of it failed', async () => {
    const { store, add } = storeOf(lessonsOn(0, 1, 2));
    const { plugin, sets } = pluginOf('granted', '{"on":true,"time":{"hour":23,"minute":59},"offered":[]}');
    const schedule = plugin.schedule;
    let fail = true;
    plugin.schedule = (options) => (fail ? ((fail = false), Promise.reject(new Error('add'))) : schedule(options));
    await appReminders({ win, plugin, store, course: THEORY });
    await settle();
    expect(sets).toHaveLength(0);
    add(lessonsOn(0)[0] as ProgressEvent);
    await settle();
    expect(sets.at(-1)).toHaveLength(7);
  });
});


it('clears the scheduled week after a real store erase and keeps the reminder choice', async () => {
  const store = await createStore({ backend: origin().tab(), now: () => Date.parse(`${day(3)}T12:00:00`) });
  await store.merge(lessonsOn(0, 1, 2).map((event) => ({ course: 'theory', event: event as unknown as import('../../src/core/storage').CarriedEvent['event'] })));
  const choice = { on: true, time: { hour: 23, minute: 59 }, offered: [] };
  const { plugin, sets } = pluginOf('granted', JSON.stringify(choice));
  const reminders = await appReminders({ win, plugin, store, course: THEORY, now: () => Date.parse(`${day(3)}T12:00:00`) });
  await settle();
  expect(sets.at(-1)).toHaveLength(7);
  await store.erase();
  await settle();
  expect(sets.at(-1)).toEqual([]);
  expect(reminders.state().choice).toEqual(choice);
  expect(plugin.keep).not.toHaveBeenCalled();
});
