import { describe, expect, it } from 'vitest';
import type { EventDraft, Run } from '../../src/core/events';
import { EDIT_LIMIT, LEARNER_LOG } from '../../src/core/name';
import { JOURNAL_PREFIX, STORAGE_KEY } from '../../src/core/storage';
import type { Store } from '../../src/core/storage';
import { decodeDocument, encodeDocument } from '../../src/store/codec';
import { createStore } from '../../src/store/store';
import type { StoreOptions } from '../../src/store/store';
import { streakOn } from '../../src/progress';
import { fakeLocks, origin, until } from '../support/origin';
import type { Tab } from '../support/origin';

const ZONE = 'America/New_York';
const at = (text: string) => Date.parse(text);
const run: Run = { kind: 'lesson', id: 'run-1', section: '1', lesson: 'chord-1' };
const finish: EventDraft = { type: 'end', run, result: 'completed' };

/** A store on a tab, with a clock the test sets. */
async function open(tab: Tab, start: string, more: Partial<StoreOptions> = {}): Promise<{ store: Store; clock: { now: number } }> {
  const clock = { now: at(start) };
  const store = await createStore({ backend: tab, now: () => clock.now, timeZone: ZONE, locks: fakeLocks(), ...more });
  return { store, clock };
}
/** The stored document, as the store wrote it. */
async function stored(texts: Map<string, string>) {
  const decoded = await decodeDocument(texts.get(STORAGE_KEY) ?? '');
  if (decoded.kind !== 'document') throw new Error('unreadable');
  return decoded.document;
}

describe("the learner's name, on one device", () => {
  it('is nothing until they give one, and then is what they gave, trimmed', async () => {
    const { store } = await open(origin().tab(), '2026-12-26T15:00:00Z');
    expect(store.name()).toBe('');
    expect(store.rename('  Sam ')).toBe('Sam');
    expect(store.name()).toBe('Sam');
  });

  it('is saved as one event in a log of its own, beside the courses, with what the store stamps on every event', async () => {
    const home = origin();
    const { store } = await open(home.tab(), '2026-12-26T15:00:00Z', { newId: () => 'name-1' });
    store.rename('Sam');
    await store.settled();
    expect(await stored(home.texts)).toEqual({ version: 1, courses: { [LEARNER_LOG]: { events: [{ type: 'name', name: 'Sam', edit: 1, id: 'name-1', day: '2026-12-26', at: at('2026-12-26T15:00:00Z') }] } } });
  });

  it('is in the journal before the call returns, as an answer is, and out of it once the document holds it', async () => {
    const home = origin();
    const { store } = await open(home.tab(), '2026-12-26T15:00:00Z', { newId: () => 'name-1' });
    store.rename('Sam');
    expect(JSON.parse(home.texts.get(`${JOURNAL_PREFIX}name-1`) ?? 'null')).toMatchObject({ course: LEARNER_LOG, event: { type: 'name', name: 'Sam' } });
    await store.settled();
    expect([...home.texts.keys()]).toEqual([STORAGE_KEY]);
    // A page that died before the save is found by the next one.
    const lost = origin();
    lost.texts.set(`${JOURNAL_PREFIX}name-9`, JSON.stringify({ version: 1, course: LEARNER_LOG, event: { type: 'name', name: 'Eve', edit: 1, id: 'name-9', day: '2026-12-26', at: 5 } }));
    expect((await open(lost.tab(), '2026-12-26T15:00:00Z')).store.name()).toBe('Eve');
  });

  it('tells whoever listens, and saves nothing and tells nobody when the name is the one it already is', async () => {
    const home = origin();
    const { store } = await open(home.tab(), '2026-12-26T15:00:00Z');
    let told = 0;
    store.subscribe(() => told++);
    store.rename('Sam');
    expect(told).toBe(1);
    store.rename(' Sam  ');
    store.rename('Sam');
    await store.settled();
    expect(told).toBe(1);
    expect((await stored(home.texts)).courses[LEARNER_LOG]?.events).toHaveLength(1);
    // Nothing to take away is nothing saved.
    const bare = await open(origin().tab(), '2026-12-26T15:00:00Z');
    bare.store.rename('   ');
    expect(bare.store.carried()).toEqual([]);
  });

  it('changes by a new event and is taken away by an empty one: nothing saved is edited or removed', async () => {
    const home = origin();
    const { store, clock } = await open(home.tab(), '2026-12-26T15:00:00Z');
    store.rename('Sam');
    clock.now += 1000;
    store.rename('Samantha');
    clock.now += 1000;
    expect(store.rename('')).toBe('');
    expect(store.name()).toBe('');
    await store.settled();
    expect((await stored(home.texts)).courses[LEARNER_LOG]?.events.map((event) => [event['name'], event['edit']])).toEqual([['Sam', 1], ['Samantha', 2], ['', 3]]);
    clock.now += 1000;
    store.rename('Sam');
    expect(store.name()).toBe('Sam');
  });

  it('stands as last given even when the clock has been set back since, or has not moved', async () => {
    const { store, clock } = await open(origin().tab(), '2026-12-26T15:00:00Z');
    store.rename('Sam');
    clock.now -= 3 * 24 * 60 * 60 * 1000;
    store.rename('Samantha');
    expect(store.name()).toBe('Samantha');
    // Many edits in one millisecond, where only the count tells them apart.
    for (const name of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
      store.rename(name);
      expect(store.name()).toBe(name);
    }
  });

  it('is cut to 24 characters, and is kept as the text it is, whatever it looks like', async () => {
    const home = origin();
    const { store } = await open(home.tab(), '2026-12-26T15:00:00Z');
    expect(store.rename('x'.repeat(60))).toBe('x'.repeat(24));
    const markup = '<img src=x> & "Sam"';
    expect(store.rename(markup)).toBe(markup);
    await store.settled();
    expect((await open(home.tab(), '2026-12-26T16:00:00Z')).store.name()).toBe(markup);
  });

  it('is there when the app opens again, and reaches a second tab that is open', async () => {
    const home = origin();
    const [one, two] = [await open(home.tab(), '2026-12-26T15:00:00Z'), await open(home.tab(), '2026-12-26T15:00:00Z')];
    let told = 0;
    two.store.subscribe(() => told++);
    one.store.rename('Sam');
    await one.store.settled();
    // The second tab holds the name a moment before it tells its listeners, so both are waited for.
    await until(() => two.store.name() === 'Sam' && told > 0);
    expect(two.store.name()).toBe('Sam');
    expect(told).toBeGreaterThan(0);
    expect((await open(home.tab(), '2026-12-27T15:00:00Z')).store.name()).toBe('Sam');
  });

  it('is no part of a course: the rules never see it, and it changes no streak and no day', async () => {
    const { store } = await open(origin().tab(), '2026-12-26T15:00:00Z');
    store.record('theory', finish);
    const before = { events: store.events('theory'), streak: streakOn(store.events('theory'), store.today()) };
    store.rename('Sam');
    expect(store.events('theory')).toEqual(before.events);
    expect(streakOn(store.events('theory'), store.today())).toEqual(before.streak);
    expect(store.events(LEARNER_LOG)).toEqual([]);
    expect(store.today()).toBe('2026-12-26');
  });
});

describe("the learner's name and the days of progress", () => {
  it('moves no day of progress when it comes from a device whose clock runs ahead: today stays, and no freeze is spent', async () => {
    const phoneClock = { now: at('2026-12-25T15:00:00Z') };
    const phone = await createStore({ backend: origin().tab(), now: () => phoneClock.now, timeZone: ZONE, locks: fakeLocks() });
    phone.record('theory', finish);

    // Next day on phone: 2026-12-26. Streak is 1 with 2 freezes intact.
    phoneClock.now = at('2026-12-26T15:00:00Z');
    expect(phone.today()).toBe('2026-12-26');
    expect(streakOn(phone.events('theory'), phone.today())).toMatchObject({ current: 1, freezes: 2 });

    // Second device has its clock 2 days ahead (2026-12-28, within the +2 day window firestore.rules allows)
    // and only edits the learner's name.
    const laptop = await createStore({ backend: origin().tab(), now: () => at('2026-12-28T15:00:00Z'), timeZone: ZONE, locks: fakeLocks() });
    laptop.rename('Sam');

    await phone.merge(laptop.carried());
    expect(phone.name()).toBe('Sam');
    // The learner log is no course; a name event must not move today forward or spend streak freezes.
    expect(phone.today()).toBe('2026-12-26');
    expect(streakOn(phone.events('theory'), phone.today())).toMatchObject({ current: 1, freezes: 2 });
  });

  it('holds no day once the clock is back, after a name given while the clock was two days ahead, now and after the app opens again', async () => {
    const home = origin();
    const clock = { now: at('2026-12-25T15:00:00Z') };
    const store = await createStore({ backend: home.tab(), now: () => clock.now, timeZone: ZONE, locks: fakeLocks() });
    store.record('theory', finish);

    // Clock temporarily jumps two days ahead while learner only edits their name, then returns to Dec 26.
    clock.now = at('2026-12-28T15:00:00Z');
    store.rename('Sam');
    await store.settled();

    clock.now = at('2026-12-26T15:00:00Z');
    expect(store.today()).toBe('2026-12-26');
    expect(streakOn(store.events('theory'), store.today())).toMatchObject({ current: 1, freezes: 2 });

    // Same after reopening from storage (lastDayStored must not count the learner log).
    const reopened = await createStore({ backend: home.tab(), now: () => at('2026-12-26T15:00:00Z'), timeZone: ZONE, locks: fakeLocks() });
    expect(reopened.today()).toBe('2026-12-26');
    expect(streakOn(reopened.events('theory'), reopened.today())).toMatchObject({ current: 1, freezes: 2 });
  });

  it('says which name stands after an edit that could not beat a name at the limit dated ahead of the clock', async () => {
    const home = origin();
    const existing = { type: 'name', name: 'Eve', edit: EDIT_LIMIT, id: 'top', day: '2026-12-26', at: at('2026-12-26T15:01:00Z') };
    home.texts.set(STORAGE_KEY, await encodeDocument({ version: 1, courses: { [LEARNER_LOG]: { events: [existing] } } }));
    const store = await createStore({ backend: home.tab(), now: () => at('2026-12-26T15:00:00Z'), timeZone: ZONE, locks: fakeLocks() });

    const kept = store.rename('Sam');
    expect(kept).toBe(store.name());
  });
});

describe("the learner's name, from elsewhere", () => {
  /** Two devices that have never met: each has its own storage and its own clock. */
  async function pair() {
    const [phone, laptop] = [await open(origin().tab(), '2026-12-26T15:00:00Z'), await open(origin().tab(), '2026-12-26T15:00:00Z')];
    /** What sync does: each device takes what the other holds. */
    const meet = async () => {
      await laptop.store.merge(phone.store.carried());
      await phone.store.merge(laptop.store.carried());
    };
    return { phone, laptop, meet };
  }

  it('is sent with everything else, in its own log, and follows the learner to a second device', async () => {
    const { phone, laptop, meet } = await pair();
    phone.store.rename('Sam');
    expect(phone.store.carried()).toMatchObject([{ course: LEARNER_LOG, event: { type: 'name', name: 'Sam', edit: 1 } }]);
    let told = 0;
    laptop.store.subscribe(() => told++);
    await meet();
    expect(laptop.store.name()).toBe('Sam');
    expect(told).toBeGreaterThan(0);
  });

  it('is the newest edit on both devices: an edit made after seeing another beats it, even from a device whose clock is days behind', async () => {
    const { phone, laptop, meet } = await pair();
    phone.store.rename('Sam');
    await meet();
    laptop.clock.now -= 5 * 24 * 60 * 60 * 1000;
    laptop.store.rename('Samantha');
    await meet();
    expect([phone.store.name(), laptop.store.name()]).toEqual(['Samantha', 'Samantha']);
    // And taking it away on one takes it away on the other.
    phone.store.rename('');
    await meet();
    expect([phone.store.name(), laptop.store.name()]).toEqual(['', '']);
  });

  it('is the same on both devices after each edits without having met: the later one by the clock stands, and nothing is lost from the log', async () => {
    const { phone, laptop, meet } = await pair();
    phone.store.rename('Sam');
    laptop.clock.now += 60_000;
    laptop.store.rename('Sami');
    await meet();
    expect([phone.store.name(), laptop.store.name()]).toEqual(['Sami', 'Sami']);
    expect(phone.store.carried()).toHaveLength(2);
    // The next edit, from either, beats both.
    phone.store.rename('Samuel');
    await meet();
    expect([phone.store.name(), laptop.store.name()]).toEqual(['Samuel', 'Samuel']);
    expect(laptop.store.carried().map(({ event }) => event['edit']).sort()).toEqual([1, 1, 2]);
  });

  it('rides a backup code, and restoring an older code never brings an old name back over a newer one', async () => {
    const { phone, laptop } = await pair();
    phone.store.rename('Sam');
    const old = await phone.store.backupCode();
    expect(await laptop.store.restore(old)).toEqual({ ok: true, added: 1 });
    expect(laptop.store.name()).toBe('Sam');
    laptop.store.rename('Samantha');
    expect(await laptop.store.restore(old)).toEqual({ ok: true, added: 0 });
    expect(laptop.store.name()).toBe('Samantha');
    // The code of a learner who took their name away takes it away where the code is restored.
    phone.store.rename('Samuel');
    phone.store.rename('');
    await laptop.store.restore(await phone.store.backupCode());
    expect(laptop.store.name()).toBe('');
  });

  it('counts for nothing when it is not laid out as a name, and is carried on all the same', async () => {
    const home = origin();
    const good = { type: 'name', name: 'Sam', edit: 1, id: 'good', day: '2026-12-20', at: 1 };
    const odd = [
      { ...good, id: 'long', name: 'x'.repeat(65), edit: 5 },
      { ...good, id: 'huge', name: 'Eve', edit: Number.MAX_SAFE_INTEGER },
      { ...good, id: 'spaced', name: ' Eve ', edit: 6 },
      { ...good, id: 'object', name: { toString: 'Eve' }, edit: 7 },
      { ...good, id: 'future', name: 'Eve', edit: 8, day: '9999-12-31' },
      { id: 'newer', type: 'portrait', day: '2026-12-21', at: 2 },
    ];
    home.texts.set(STORAGE_KEY, await encodeDocument({ version: 1, courses: { [LEARNER_LOG]: { events: [good, ...odd] } } }));
    const { store } = await open(home.tab(), '2026-12-26T15:00:00Z');
    expect(store.name()).toBe('Sam');
    expect(store.carried()).toHaveLength(7);
    expect(store.today()).toBe('2026-12-26');
    // The next edit still stands over all of them.
    store.rename('Samantha');
    expect(store.name()).toBe('Samantha');
    await store.settled();
    expect((await stored(home.texts)).courses[LEARNER_LOG]?.events).toHaveLength(8);
  });

  it('with a count at its limit from an edited code, still changes: edits then tie and the later one stands', async () => {
    const home = origin();
    home.texts.set(STORAGE_KEY, await encodeDocument({ version: 1, courses: { [LEARNER_LOG]: { events: [{ type: 'name', name: 'Eve', edit: EDIT_LIMIT, id: 'top', day: '2026-12-20', at: 1 }] } } }));
    const { store, clock } = await open(home.tab(), '2026-12-26T15:00:00Z');
    expect(store.name()).toBe('Eve');
    store.rename('Sam');
    expect(store.name()).toBe('Sam');
    clock.now += 1000;
    store.rename('Samantha');
    expect(store.name()).toBe('Samantha');
    // Dated ahead of the device as well, such a name can't be beaten yet, and the store says which name stands and not which was asked for.
    const ahead = origin();
    ahead.texts.set(STORAGE_KEY, await encodeDocument({ version: 1, courses: { [LEARNER_LOG]: { events: [{ type: 'name', name: 'Eve', edit: EDIT_LIMIT, id: 'top', day: '2026-12-26', at: at('2026-12-26T16:00:00Z') }] } } }));
    const stuck = await open(ahead.tab(), '2026-12-26T15:00:00Z');
    expect(stuck.store.rename('')).toBe('Eve');
    expect(stuck.store.name()).toBe('Eve');
    stuck.clock.now = at('2026-12-26T16:00:01Z');
    expect(stuck.store.rename('Sam')).toBe('Sam');
    stuck.clock.now += 1000;
    expect(stuck.store.rename('')).toBe('');
  });

  it('a build from before names carries one it was handed: it reads no name and loses none', async () => {
    // What such a build does with a log it has never heard of is in tests/store/edge-cases.test.ts. Here: the name is such a log and nothing more.
    const { phone, laptop, meet } = await pair();
    phone.store.record('theory', finish);
    phone.store.rename('Sam');
    await meet();
    const kinds = laptop.store.carried().map(({ course, event }) => `${course}:${String(event['type'])}`).sort();
    expect(kinds).toEqual(['learner:name', 'theory:end']);
    expect(laptop.store.events('theory')).toHaveLength(1);
  });
});
