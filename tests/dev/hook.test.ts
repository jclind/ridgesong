import { describe, expect, it } from 'vitest';
import { JOURNAL_PREFIX, STORAGE_KEY, UNREADABLE_KEY } from '../../src/core/storage';
import { THEORY } from '../../src/courses';
import { SECTION_1 } from '../../src/courses/theory';
import { nextLesson, streakOn } from '../../src/progress';
import { createStore } from '../../src/store/store';
import { createFakeClock } from '../../src/dev/clocks';
import { OFFSET_KEY, applyAddress, createDevTools } from '../../src/dev/hook';
import { memoryBackend } from '../../src/dev/memory-backend';

const DAY = 86_400_000;
/** Noon UTC, so the day is the same in any zone a test machine is set to. */
const DEVICE = Date.parse('2026-12-08T12:00:00Z');

function storage(start: Record<string, string> = {}) {
  const items = new Map(Object.entries(start));
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
    key: (index: number) => [...items.keys()][index] ?? null,
    get length() {
      return items.size;
    },
  };
}

function page(saved: Record<string, string> = {}) {
  const local = storage(saved);
  const session = storage();
  let device = DEVICE;
  const tools = createDevTools({ localStorage: local, sessionStorage: session, deviceNow: () => device }, THEORY);
  return { local, session, tools, tick: (ms: number) => (device += ms) };
}

/** The saved text opened the way the app opens it, at the hook's own clock. */
async function opened(text: string | undefined, now: number) {
  const store = await createStore({ backend: memoryBackend(text === undefined ? {} : { [STORAGE_KEY]: text }), now: () => now, locks: null });
  return { store, events: store.events(THEORY.id) };
}

describe('the dev hook', () => {
  it('lists every state with what it should show', () => {
    const { tools } = page();
    expect(tools.states.map((state) => state.name)).toContain('checkpoint-failed');
    expect(tools.states.every((state) => state.about.length > 10)).toBe(true);
  });

  it('seeds a state that the store opens with no problem, ending today', async () => {
    const { tools, local } = page();
    await tools.seed('lesson-3-done');
    const { store, events } = await opened(local.items.get(STORAGE_KEY), tools.now());
    expect(store.problem()).toBeNull();
    expect(streakOn(events, store.today())).toMatchObject({ current: 3, todayDone: true });
    expect(nextLesson(events, SECTION_1)).toBe(SECTION_1.lessons[3]?.id);
  });

  it('replaces what was saved, and the copy of unreadable text with it', async () => {
    const { tools, local } = page({ [STORAGE_KEY]: 'old', [UNREADABLE_KEY]: 'older' });
    await tools.seed('warmed-up');
    expect(local.items.get(STORAGE_KEY)?.startsWith('rs1.')).toBe(true);
    expect(local.items.has(UNREADABLE_KEY)).toBe(false);
    await tools.seed('fresh');
    expect(local.items.has(STORAGE_KEY)).toBe(false);
  });

  it('clear forgets saved progress', () => {
    const { tools, local } = page({ [STORAGE_KEY]: 'old', [UNREADABLE_KEY]: 'older' });
    tools.clear();
    expect(local.items.size).toBe(0);
  });

  it('seed and clear empty the journal, so an event a dead page left there does not join the new state', async () => {
    const left = { [`${JOURNAL_PREFIX}a`]: 'one', [`${JOURNAL_PREFIX}b`]: 'two', other: 'kept' };
    const seeded = page({ [STORAGE_KEY]: 'old', ...left });
    await seeded.tools.seed('warmed-up');
    expect([...seeded.local.items.keys()].sort()).toEqual(['other', STORAGE_KEY].sort());
    const cleared = page({ [STORAGE_KEY]: 'old', ...left });
    cleared.tools.clear();
    expect([...cleared.local.items.keys()]).toEqual(['other']);
  });

  it('moves the date by days, keeps the move in the session, and follows the device clock', () => {
    const { tools, session, tick } = page();
    expect(tools.offset()).toBe(0);
    tools.shiftDays(2);
    tools.shiftDays(-0.5);
    expect(tools.now()).toBe(DEVICE + 1.5 * DAY);
    expect(session.items.get(OFFSET_KEY)).toBe(String(1.5 * DAY));
    tick(1000);
    expect(tools.now()).toBe(DEVICE + 1.5 * DAY + 1000);
    tools.reset();
    expect(tools.now()).toBe(DEVICE + 1000);
    expect(session.items.has(OFFSET_KEY)).toBe(false);
  });

  it('sets the date from text or a number, and refuses what is not a date', () => {
    const { tools } = page();
    tools.setNow('2026-12-25T09:00:00Z');
    expect(tools.now()).toBe(Date.parse('2026-12-25T09:00:00Z'));
    tools.setNow(DEVICE - DAY);
    expect(tools.offset()).toBe(-DAY);
    expect(() => tools.setNow('soon')).toThrow(/not a date/);
    expect(tools.offset()).toBe(-DAY);
  });

  it('ignores an offset that is not a number', () => {
    const { tools, session } = page();
    session.items.set(OFFSET_KEY, 'tomorrow');
    expect(tools.now()).toBe(DEVICE);
  });

  it('a seeded state ends at the shifted date, and a day later the streak is waiting on today', async () => {
    const { tools, local } = page();
    tools.shiftDays(30);
    await tools.seed('lesson-3-done');
    const text = local.items.get(STORAGE_KEY);
    const then = await opened(text, tools.now());
    expect(then.store.today()).toBe('2027-01-07');
    expect(streakOn(then.events, then.store.today())).toMatchObject({ current: 3, todayDone: true });
    tools.shiftDays(1);
    const next = await opened(text, tools.now());
    expect(streakOn(next.events, next.store.today())).toMatchObject({ current: 3, todayDone: false });
  });

  it('hands out a clock with the date moved and the timers left alone', () => {
    const { tools } = page();
    const base = createFakeClock(DEVICE);
    const clock = tools.clock(base);
    tools.shiftDays(1);
    let fired = false;
    clock.after(10, () => (fired = true));
    base.advance(10);
    expect(fired).toBe(true);
    expect(clock.now()).toBe(DEVICE + DAY + 10);
  });
});

describe('the address', () => {
  it('sets the date first, then seeds, and hands back the address without those words', async () => {
    const { tools, local } = page();
    const rest = await applyAddress(tools, '?seed=review-due&now=2026-12-25T12:00:00Z&days=1&lesson=4');
    expect(rest).toBe('?lesson=4');
    expect(tools.now()).toBe(Date.parse('2026-12-26T12:00:00Z'));
    const { store, events } = await opened(local.items.get(STORAGE_KEY), tools.now());
    expect(store.today()).toBe('2026-12-26');
    expect(streakOn(events, store.today())).toMatchObject({ todayDone: false });
    expect(nextLesson(events, SECTION_1)).toBeNull();
  });

  it('takes epoch milliseconds for now', async () => {
    const { tools } = page();
    expect(await applyAddress(tools, `?now=${DEVICE + 5 * DAY}`)).toBe('');
    expect(tools.offset()).toBe(5 * DAY);
  });

  it('changes nothing when the address asks for nothing', async () => {
    const { tools, local, session } = page({ [STORAGE_KEY]: 'kept' });
    expect(await applyAddress(tools, '?lesson=4')).toBe('?lesson=4');
    expect(await applyAddress(tools, '')).toBe('');
    expect(local.items.get(STORAGE_KEY)).toBe('kept');
    expect(session.items.size).toBe(0);
  });

  it('refuses a state it does not have and a day count that is not a number, and saves nothing', async () => {
    const { tools, local } = page({ [STORAGE_KEY]: 'kept' });
    await expect(applyAddress(tools, '?seed=nope')).rejects.toThrow(/no seed state/);
    await expect(applyAddress(tools, '?days=many&seed=fresh')).rejects.toThrow(/not a number/);
    expect(local.items.get(STORAGE_KEY)).toBe('kept');
  });
});
