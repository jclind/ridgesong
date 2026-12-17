import { describe, expect, it } from 'vitest';
import type { ProgressEvent, Run } from '../../src/core/events';
import type { QuestionId } from '../../src/core/question-id';
import { STORAGE_KEY } from '../../src/core/storage';
import { POLICY, lastMissed, mastered, mayAnswer, streakOn, testFree, testOpens, testStatus, testTries, testTry, testWaits, tryAnswers } from '../../src/progress';
import { createStore } from '../../src/store/store';
import { answer, day, end, range, runs } from '../support/log';
import { fakeLocks, origin } from '../support/origin';

/** A test run with `count` answers on a day, the ones numbered in `missed` wrong. */
function tried(count: number, on = day(0), missed: readonly number[] = [], run: Run = runs.test()): { run: Run; events: ProgressEvent[] } {
  return { run, events: range(1, count).map((number) => answer(run, on, !missed.includes(number), `v1:spellChord:C:${number}`)) };
}

describe('a test allows one miss by ear', () => {
  const heard = (id: string) => id.includes(':hear');
  it('ends at the second miss by ear when the screen says which questions are by ear, and at the third miss of any kind', () => {
    const run = runs.test('1');
    const answers = (marks: readonly [QuestionId, boolean][]) => marks.map(([id, right]) => answer(run, day(0), right, id));
    const twoByEar = answers([['v1:spellChord:C:1', true], ['v1:nameChord:C:4:hear', false], ['v1:spellChord:C:4', true], ['v1:hearNote:C:5', false]]);
    expect(testTry(twoByEar, '1', run.id, day(0), POLICY.test, heard)).toMatchObject({ verdict: 'failed', misses: 2, earMisses: 2, recorded: false });
    // Nobody said which are by ear: the count of misses alone decides, and two is not three.
    expect(testTry(twoByEar, '1', run.id, day(0))).toMatchObject({ verdict: 'open', misses: 2, earMisses: 0 });
    // One by ear and one by sight leaves it open.
    const one = answers([['v1:spellChord:C:1', false], ['v1:nameChord:C:4:hear', false], ['v1:spellChord:C:4', true]]);
    expect(testTry(one, '1', run.id, day(0), POLICY.test, heard)).toMatchObject({ verdict: 'open', misses: 2, earMisses: 1 });
    // A result already written stands, whatever the rule would say.
    const ended = [...twoByEar, end(run, day(0), 'passed')];
    expect(testTry(ended, '1', run.id, day(0), POLICY.test, heard)).toMatchObject({ verdict: 'passed', recorded: true });
  });
});

describe('one try per card per local day', () => {
  it('a card with no try today is ready', () => {
    expect(testStatus([], '1', day(0))).toEqual({ state: 'ready' });
  });

  it('a try that failed today uses the day, and tomorrow is ready again', () => {
    const { run, events } = tried(6, day(0), [2, 4, 6]);
    const log = [...events, end(run, day(0), 'failed')];
    expect(testStatus(log, '1', day(0))).toEqual({ state: 'used', try: { runId: run.id, section: '1', day: day(0), answered: 6, misses: 3, earMisses: 0, verdict: 'failed', recorded: true } });
    expect(testStatus(log, '1', day(1))).toEqual({ state: 'ready' });
  });

  it('is per card: a try at one section\'s test leaves another section\'s alone', () => {
    const { events } = tried(6, day(0), [2, 4, 6]);
    expect(testStatus(events, '2', day(0))).toEqual({ state: 'ready' });
    expect(testTries(events, '2', day(0))).toEqual([]);
  });

  it('reads the stored date strings: a try stored on one day uses that day, whatever its timestamps say', () => {
    const { events } = tried(6, day(0), [2, 4, 6]);
    const tomorrowByClock = events.map((event) => ({ ...event, at: event.at + 86_400_000 }));
    expect(testStatus(tomorrowByClock, '1', day(0)).state).toBe('used');
    expect(testStatus(tomorrowByClock, '1', day(1)).state).toBe('ready');
  });

  it('the number of tries a day is a setting', () => {
    const first = tried(6, day(0), [2, 4, 6]);
    const two = { ...POLICY.test, triesPerDay: 2 };
    expect(testStatus(first.events, '1', day(0), two)).toEqual({ state: 'ready' });
    const second = tried(3, day(0), [1, 2, 3]);
    expect(testStatus([...first.events, ...second.events], '1', day(0), two)).toMatchObject({ state: 'used', try: { runId: second.run.id } });
  });

  it('two tries started on one day, as two tabs could, are both kept, and the first is the one resumed', () => {
    const first = tried(3, day(0));
    const second = tried(5, day(0));
    const log = [...second.events, ...first.events];
    expect(testTries(log, '1', day(0)).map((item) => item.runId)).toEqual([first.run.id, second.run.id]);
    expect(testStatus(log, '1', day(0))).toMatchObject({ state: 'resume', try: { runId: first.run.id } });
  });
});

describe('two tries started on one day in two tabs', () => {
  it('a try still open in one tab cannot go on once the day\'s try has failed in the other', () => {
    const failed = tried(3, day(0), [1, 2, 3]);
    const open = tried(1, day(0));
    for (const log of [[...failed.events, ...open.events], [...open.events, ...failed.events]]) {
      expect(testStatus(log, '1', day(0))).toMatchObject({ state: 'used', try: { runId: failed.run.id, verdict: 'failed' } });
    }
    // Tomorrow is a new day either way.
    expect(testStatus([...failed.events, ...open.events], '1', day(1))).toEqual({ state: 'ready' });
  });
});

describe('a try is used when the first question is answered, not when the intro opens', () => {
  it('opening the intro writes nothing, so the try is unused', () => {
    const run = runs.test();
    expect(testTry([], '1', run.id, day(0))).toBeNull();
    expect(testStatus([], '1', day(0))).toEqual({ state: 'ready' });
  });

  it('the first answer uses it, right or wrong', () => {
    for (const correct of [true, false]) {
      const run = runs.test();
      const log = [answer(run, day(0), correct)];
      expect(testStatus(log, '1', day(0))).toMatchObject({ state: 'resume', try: { runId: run.id, answered: 1, misses: correct ? 0 : 1, verdict: 'open' } });
    }
  });

  it('an answer in a lesson, a checkpoint, or a practice lesson uses no try', () => {
    const log = [answer(runs.lesson(), day(0)), answer(runs.checkpoint(), day(0)), answer(runs.practice(), day(0), false)];
    expect(testStatus(log, '1', day(0))).toEqual({ state: 'ready' });
  });
});

describe('each answer is saved as it is given', () => {
  it('a test closed or reloaded partway resumes at the same question that day', async () => {
    const home = origin();
    const clock = { now: Date.parse('2026-12-07T15:00:00Z') };
    const open = () => createStore({ backend: home.tab(), now: () => clock.now, timeZone: 'America/New_York', locks: fakeLocks() });
    const run = runs.test();

    const before = await open();
    for (const number of range(1, 7)) {
      before.record('theory', { type: 'answer', run, questionId: `v1:spellChord:C:${number}`, correct: number !== 4 });
      // Saved as it is given: the stored text already holds it before the next question.
      await before.settled();
      clock.now += 4000;
    }
    expect(home.texts.has(STORAGE_KEY)).toBe(true);

    // The tab is closed with no warning, and the page is opened again an hour later.
    clock.now += 3_600_000;
    const after = await open();
    const status = testStatus(after.events('theory'), '1', after.today());
    expect(status).toEqual({ state: 'resume', try: { runId: run.id, section: '1', day: '2026-12-07', answered: 7, misses: 1, earMisses: 0, verdict: 'open', recorded: false } });
  });

  it('left unfinished at the day\'s end, it counts as failed, with nothing written for that', () => {
    const { run, events } = tried(7, day(0), [4]);
    expect(testTry(events, '1', run.id, day(0))).toMatchObject({ verdict: 'open' });
    expect(testTry(events, '1', run.id, day(1))).toEqual({ runId: run.id, section: '1', day: day(0), answered: 7, misses: 1, earMisses: 0, verdict: 'failed', recorded: false });
    expect(events.some((event) => event.type === 'end')).toBe(false);
    expect(mastered(events, '1', day(1))).toBe(false);
  });
});

describe('a test still open on screen after midnight belongs to yesterday', () => {
  it('the next tap shows yesterday\'s miss screen, and today\'s try is unused', async () => {
    const home = origin();
    // 23:50 in New York on the 7th.
    const clock = { now: Date.parse('2026-12-08T04:50:00Z') };
    const store = await createStore({ backend: home.tab(), now: () => clock.now, timeZone: 'America/New_York', locks: fakeLocks() });
    const run = runs.test();
    for (const number of range(1, 5)) store.record('theory', { type: 'answer', run, questionId: `v1:spellChord:C:${number}`, correct: true });
    expect(testTry(store.events('theory'), '1', run.id, store.today())).toMatchObject({ verdict: 'open', answered: 5 });

    // The screen sits open for twenty minutes. Before it records the next tap, it asks where the try stands.
    clock.now += 20 * 60_000;
    expect(store.today()).toBe('2026-12-08');
    const stale = testTry(store.events('theory'), '1', run.id, store.today());
    expect(stale).toEqual({ runId: run.id, section: '1', day: '2026-12-07', answered: 5, misses: 0, earMisses: 0, verdict: 'failed', recorded: false });
    // It records nothing, so today's try is unused, and a new run today is a new try.
    expect(testStatus(store.events('theory'), '1', store.today())).toEqual({ state: 'ready' });
    const fresh = runs.test();
    store.record('theory', { type: 'answer', run: fresh, questionId: 'v1:spellChord:C:1', correct: true });
    expect(testStatus(store.events('theory'), '1', store.today())).toMatchObject({ state: 'resume', try: { runId: fresh.id, day: '2026-12-08', answered: 1 } });
  });

  it('an answer that slips into yesterday\'s run after midnight neither revives it nor uses today\'s try', () => {
    const { run, events } = tried(5, day(0));
    const late = answer(run, day(1), true, 'v1:spellChord:C:6');
    const log = [...events, late];
    expect(testTry(log, '1', run.id, day(1))).toMatchObject({ day: day(0), answered: 5, verdict: 'failed' });
    expect(testStatus(log, '1', day(1))).toEqual({ state: 'ready' });
  });
});

describe('the test\'s own rules', () => {
  it('the third miss ends it, whether or not the end was written', () => {
    const { run, events } = tried(9, day(0), [3, 6, 9]);
    expect(testTry(events, '1', run.id, day(0))).toMatchObject({ verdict: 'failed', recorded: false, misses: 3 });
    expect(testStatus(events, '1', day(0)).state).toBe('used');
  });

  it('a question answered in two tabs at once counts once, by its first answer', () => {
    const { run, events } = tried(5, day(0), [3, 4, 5]);
    const twice = [...tried(3, day(0), [3], run).events, answer(run, day(0), false, 'v1:spellChord:C:3'), answer(run, day(0), true, 'v1:spellChord:C:4')];
    expect(testTry(twice, '1', run.id, day(0))).toMatchObject({ verdict: 'open', answered: 4, misses: 1 });
    expect(tryAnswers(twice, { runId: run.id, day: day(0) }).map(({ correct }) => correct)).toEqual([true, true, false, true]);
    expect(testTry(events, '1', run.id, day(0))).toMatchObject({ verdict: 'failed', answered: 5 });
  });

  it('two misses do not end it', () => {
    const { run, events } = tried(11, day(0), [3, 7]);
    expect(testTry(events, '1', run.id, day(0))).toMatchObject({ verdict: 'open', answered: 11, misses: 2 });
  });

  it('twelve answers with fewer than three misses pass, and the card is mastered from then on', () => {
    const { run, events } = tried(12, day(0), [3, 7]);
    expect(testTry(events, '1', run.id, day(0))).toMatchObject({ verdict: 'passed', recorded: false });
    const log = [...events, end(run, day(0), 'passed')];
    expect(testTry(log, '1', run.id, day(0))).toMatchObject({ verdict: 'passed', recorded: true });
    expect(mastered(log, '1', day(0))).toBe(true);
    expect(mastered(log, '1', day(400))).toBe(true);
    expect(mastered(log, '2', day(0))).toBe(false);
  });

  it('a written result is kept as it was shown, even if the rule changes later', () => {
    const { run, events } = tried(20, day(0), [3]);
    const log = [...events, end(run, day(0), 'passed')];
    const stricter = { ...POLICY.test, missesToFail: 1 };
    expect(testTry(log, '1', run.id, day(5), stricter)).toMatchObject({ verdict: 'passed' });
    expect(testTry(events, '1', run.id, day(5), stricter)).toMatchObject({ verdict: 'failed' });
  });

  it('the length and the miss that ends it are settings', () => {
    const { run, events } = tried(5, day(0), [2]);
    expect(testTry(events, '1', run.id, day(0), { ...POLICY.test, questions: 5, missesToFail: 2 })).toMatchObject({ verdict: 'passed' });
    expect(testTry(events, '1', run.id, day(0), { ...POLICY.test, questions: 20, missesToFail: 1 })).toMatchObject({ verdict: 'failed' });
  });

  it('a try has as many questions as the list it saved, so one begun under an older rule ends where its own list does', () => {
    const { run, events } = tried(12, day(0), [3]);
    const listed = (count: number): ProgressEvent => ({ id: `list-${count}`, day: day(0), at: 0, type: 'start', run, questions: range(1, count).map((number) => ({ id: `v1:spellChord:C:${number}` })) });
    // Twelve answers finish a try with no list, and one whose list is twelve long. A list of twenty has eight to go.
    expect(testTry(events, '1', run.id, day(0))).toMatchObject({ verdict: 'passed', answered: 12 });
    expect(testTry([listed(12), ...events], '1', run.id, day(0))).toMatchObject({ verdict: 'passed' });
    expect(testTry([listed(20), ...events], '1', run.id, day(0))).toMatchObject({ verdict: 'open', answered: 12 });
    expect(testTry([listed(20), ...tried(20, day(0), [3], run).events], '1', run.id, day(0))).toMatchObject({ verdict: 'passed', answered: 20 });
  });

  it('a try whose answers are not to its saved list is as long as the rule says, since a build that can\'t read a list asks its own', () => {
    const run = runs.test();
    const listed: ProgressEvent = { id: 'old-list', day: day(0), at: 0, type: 'start', run, questions: range(1, 20).map((number) => ({ id: `v9:gone:${number}` })) };
    // Twelve answers to questions the saved list doesn't hold: the screen asked a list of its own, twelve long.
    const { events } = tried(12, day(0), [3], run);
    expect(testTry([listed, ...events], '1', run.id, day(0))).toMatchObject({ verdict: 'passed', answered: 12 });
    expect(testTry([listed, ...events.slice(0, 11)], '1', run.id, day(0))).toMatchObject({ verdict: 'open', answered: 11 });
  });

  it('a finished test counts as the day\'s lesson, passed or failed, and one left unfinished does not', () => {
    const { run, events } = tried(12, day(0));
    expect(streakOn([...events, end(run, day(0), 'passed')], day(0)).current).toBe(1);
    expect(streakOn([...events, end(run, day(0), 'failed')], day(0)).current).toBe(1);
    expect(streakOn(events, day(0)).current).toBe(0);
  });

  it('lists every try in the order they started', () => {
    const first = tried(4, day(0), [1, 2, 3]);
    const second = tried(20, day(3));
    const third = tried(2, day(5));
    const log = [...third.events, ...second.events, ...first.events];
    expect(testTries(log, '1', day(5)).map((item) => [item.day, item.verdict])).toEqual([[day(0), 'failed'], [day(3), 'passed'], [day(5), 'open']]);
  });
});

describe('whether an open try may take its next answer', () => {
  const run = runs.test();
  const other = runs.test();

  it('may, from its first answer to its last, while this screen knows every answer it holds', () => {
    expect(mayAnswer([], '1', run.id, day(0), 0)).toBe(true);
    const { events } = tried(7, day(0), [3], run);
    expect(mayAnswer(events, '1', run.id, day(0), 7)).toBe(true);
  });

  it("may not once another tab has begun the day's try, or answered in this one", () => {
    const { events } = tried(1, day(0), [], other);
    expect(mayAnswer(events, '1', run.id, day(0), 0)).toBe(false);
    expect(mayAnswer(events, '1', other.id, day(0), 0)).toBe(false);
    expect(mayAnswer(events, '1', other.id, day(0), 1)).toBe(true);
  });

  it("may not once the day's try is over, the day is over, or the card is mastered", () => {
    expect(mayAnswer(tried(5, day(0), [1, 3, 5], other).events, '1', run.id, day(0), 0)).toBe(false);
    expect(mayAnswer(tried(5, day(0), [], run).events, '1', run.id, day(1), 5)).toBe(false);
    expect(mayAnswer(tried(20, day(0), [], other).events, '1', run.id, day(3), 0)).toBe(false);
  });

  it('is about its own section alone', () => {
    const { events } = tried(5, day(0), [1, 3, 5], runs.test('2'));
    expect(mayAnswer(events, '1', run.id, day(0), 0)).toBe(true);
  });
});

describe('what a try got wrong', () => {
  it("is in the order answered, on the try's own day alone", () => {
    const run = runs.test();
    const log = [...tried(5, day(0), [2, 4], run).events, answer(run, day(1), false, 'v1:late')];
    expect(tryAnswers(log, { runId: run.id, day: day(0) }).map(({ correct }) => correct)).toEqual([true, false, true, false, true]);
    expect(lastMissed(log, '1', day(1))).toEqual(['v1:spellChord:C:2', 'v1:spellChord:C:4']);
  });

  it('is the latest try\'s, and nothing with no try or once the card is mastered', () => {
    expect(lastMissed([], '1', day(0))).toEqual([]);
    const log = [...tried(5, day(0), [2, 5]).events, ...tried(3, day(1), [1, 3]).events];
    expect(lastMissed(log, '1', day(2))).toEqual(['v1:spellChord:C:1', 'v1:spellChord:C:3']);
    expect(lastMissed(log, '2', day(2))).toEqual([]);
    expect(lastMissed([...log, ...tried(20, day(2), [7]).events], '1', day(2))).toEqual([]);
  });
});

describe('when a section\'s test opens', () => {
  const section = { id: '1', lessons: [{ id: 'chord-1' }, { id: 'checkpoint' }] };
  const passedOn = (on: number, id = '1') => end(runs.checkpoint('checkpoint', id), day(on), 'passed');

  it('is four days after its checkpoint was first passed', () => {
    expect(POLICY.test.opensAfterDays).toBe(4);
    const log = [passedOn(0), passedOn(2)];
    expect(testOpens(log, section)).toBe(day(4));
    expect([0, 1, 3, 4, 5, 40].map((on) => testWaits(log, section, day(on)))).toEqual([4, 3, 1, 0, 0, 0]);
  });

  it('is not held back by a checkpoint that failed, a lesson, or another section\'s checkpoint', () => {
    const log = [end(runs.checkpoint(), day(0), 'failed'), end(runs.lesson(), day(0)), passedOn(0, '2')];
    expect(testOpens(log, section)).toBeNull();
    expect(testWaits(log, section, day(0))).toBe(0);
    expect(testOpens([], section)).toBeNull();
  });

  it('counts the checkpoint of a section this one replaces whole, and of no other', () => {
    const heir = { ...section, id: 'new', replaces: [{ section: '1', lessons: {}, whole: true }, { section: '2', lessons: {} }] };
    expect(testOpens([passedOn(1)], heir)).toBe(day(5));
    expect(testOpens([passedOn(1, '2')], heir)).toBeNull();
  });

  it('lets a try already under way today go on', () => {
    const { events } = tried(3, day(1));
    expect(testWaits([passedOn(0), ...events], section, day(1))).toBe(0);
    // Tomorrow that try is over, and the wait is back.
    expect(testWaits([passedOn(0), ...events], section, day(2))).toBe(2);
  });

  it('the wait is a setting', () => {
    expect(testWaits([passedOn(0)], section, day(0), { ...POLICY.test, opensAfterDays: 0 })).toBe(0);
    expect(testWaits([passedOn(0)], section, day(0), { ...POLICY.test, opensAfterDays: 7 })).toBe(7);
  });

  it('has a try to take from the day it opens, until the day\'s try is used or the card is mastered', () => {
    const log = [passedOn(0)];
    expect([0, 3, 4, 5, 40].map((on) => testFree(log, section, day(on)))).toEqual([false, false, true, true, true]);
    // A try under way is still there to take. One that failed has used its day, and the next day has another.
    expect(testFree([...log, ...tried(3, day(4)).events], section, day(4))).toBe(true);
    const failed = [...log, ...tried(3, day(4), [1, 2, 3]).events];
    expect([4, 5].map((on) => testFree(failed, section, day(on)))).toEqual([false, true]);
    const passed = [...log, ...tried(POLICY.test.questions, day(4)).events];
    expect([4, 5, 40].map((on) => testFree(passed, section, day(on)))).toEqual([false, false, false]);
  });
});
