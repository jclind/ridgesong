/**
 * Saved progress from every course that has shipped, read under the course as it is now.
 * Each folder under `tests/fixtures/progress` holds logs recorded from one course, with what
 * each learner had earned then. Nothing earned may be lost: a finished stop, a card, a
 * mastered card, the streak, or an answer that review counts.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { LocalDate } from '../../src/core/day';
import type { ProgressEvent } from '../../src/core/events';
import { parseQuestionId } from '../../src/core/question-id';
import { STORAGE_KEY } from '../../src/core/storage';
import { THEORY } from '../../src/courses';
import { memoryBackend } from '../../src/dev/memory-backend';
import type { CourseSpec } from '../../src/engine/course';
import { questionById } from '../../src/engine/questions';
import { nextUp } from '../../src/lesson/next';
import { lessonsDone, masteredSection, sectionDone, streakOn } from '../../src/progress';
import { slotsOf } from '../../src/songbook/slots';
import { createStore } from '../../src/store/store';
import type { Earned } from '../fixtures/progress/earned';

interface Fixture {
  readonly state: string;
  readonly course: string;
  readonly now: number;
  readonly timeZone: string;
  readonly today: LocalDate;
  readonly text: string;
  readonly earned: Earned;
  /** The name the learner had given, in a folder recorded with one. */
  readonly name?: string;
}

const ROOT = join(import.meta.dirname, '../fixtures/progress');
const fixtures: readonly (Fixture & { readonly folder: string })[] = readdirSync(ROOT, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .flatMap((dir) => readdirSync(join(ROOT, dir.name)).filter((file) => file.endsWith('.json')).map((file) => ({ folder: dir.name, ...(JSON.parse(readFileSync(join(ROOT, dir.name, file), 'utf8')) as Fixture) })));

const storeOf = (fixture: Fixture) => createStore({ backend: memoryBackend({ [STORAGE_KEY]: fixture.text }), now: () => fixture.now, timeZone: fixture.timeZone, locks: null });
async function eventsOf(fixture: Fixture): Promise<readonly ProgressEvent[]> {
  return (await storeOf(fixture)).events(fixture.course);
}

/** Saved answers that no build asks again, so they need no question to rebuild. */
const NEVER_ASKED = new Set(['startTune', 'nameTune']);

/** What a course takes away from a learner who earned `earned`, one line each. Empty when nothing is lost. */
function lost(events: readonly ProgressEvent[], earned: Earned, course: CourseSpec, today: LocalDate): string[] {
  const out: string[] = [];
  const live = (id: string) => course.sections.find((section) => section.id === id);
  const heir = (id: string) => course.sections.find((section) => section.replaces?.some((old) => old.section === id));

  for (const stop of earned.lessons) {
    const [sectionId = '', lessonId = ''] = stop.split('/');
    const own = live(sectionId);
    if (own?.lessons.some((lesson) => lesson.id === lessonId)) {
      if (!lessonsDone(events, own).has(lessonId)) out.push(`the stop ${stop} is no longer done`);
      continue;
    }
    const next = heir(sectionId);
    const map = next?.replaces?.find((old) => old.section === sectionId)?.lessons;
    if (!next || !map || !Object.hasOwn(map, lessonId)) {
      out.push(`the stop ${stop} has no place in the course`);
      continue;
    }
    const now = map[lessonId];
    if (now && !lessonsDone(events, next).has(now)) out.push(`the stop ${stop} doesn't count as ${next.id}/${now}`);
  }
  for (const id of earned.cards) {
    const section = live(id) ?? heir(id);
    if (!section || !sectionDone(events, section)) out.push(`the card of section ${id} is gone`);
  }
  for (const id of earned.mastered) {
    const section = live(id) ?? heir(id);
    if (!section || !masteredSection(events, section, today)) out.push(`the mastered card of section ${id} is gone`);
  }
  // A rule can add to a streak: since 2026-12-15 a finished mastery test is a day's lesson, and one taken before then counts too.
  // It can't shorten one. A longer streak may have spent a freeze to get there, and with the same streak no freeze is gone.
  const { current, best, freezes, coveredDays } = streakOn(events, today);
  const longer = current > earned.streak.current;
  const kept = current >= earned.streak.current && best >= earned.streak.best && (longer || (freezes >= earned.streak.freezes && coveredDays.every((covered) => earned.streak.coveredDays.includes(covered))));
  if (!kept) out.push('the streak got shorter, or lost a freeze with nothing to show for it');
  for (const id of earned.answered) {
    const kind = parseQuestionId(id)?.kind;
    if (!(kind && NEVER_ASKED.has(kind)) && !questionById(id)) out.push(`the answer to ${id} can't be read for review`);
  }
  return out;
}

describe('saved progress from every shipped course', () => {
  it('has recorded logs to read', () => {
    expect(fixtures.length).toBeGreaterThan(0);
  });

  for (const fixture of fixtures) {
    it(`${fixture.folder}/${fixture.state}: nothing earned is lost, and every page can place the learner`, async () => {
      const events = await eventsOf(fixture);
      expect(events.length).toBeGreaterThan(0);
      expect(lost(events, fixture.earned, THEORY, fixture.today)).toEqual([]);
      expect(() => nextUp(events, THEORY)).not.toThrow();
      expect(() => slotsOf(events, THEORY, fixture.today)).not.toThrow();
    });
  }
});

describe("a learner's name in saved progress", () => {
  it('is read from every log recorded with one, and is none in a log from before names', async () => {
    const named = fixtures.filter((fixture) => fixture.name !== undefined);
    expect(named.length).toBeGreaterThan(0);
    for (const fixture of fixtures) expect((await storeOf(fixture)).name(), `${fixture.folder}/${fixture.state}`).toBe(fixture.name ?? '');
    expect(named.every((fixture) => fixture.name === 'Sam Ridge' && fixture.folder === '2026-12-named')).toBe(true);
  });

  it('is no part of the progress beside it: the same learner reads the same with the name as without', async () => {
    for (const fixture of fixtures.filter((item) => item.name !== undefined)) {
      const events = await eventsOf(fixture);
      expect(events.some((event) => (event as { type: string }).type === 'name')).toBe(false);
      expect(lost(events, fixture.earned, THEORY, fixture.today)).toEqual([]);
    }
  });
});

describe('a rule that came after a log was recorded', () => {
  it('counts a mastery test already taken as its day\'s lesson, which adds a day to those streaks and takes none away', async () => {
    for (const state of ['mastered', 'test-failed']) {
      const fixture = fixtures.find((item) => item.folder === '2026-12-c' && item.state === state);
      if (!fixture) throw new Error(`the ${state} fixture is missing`);
      // Each took its test on a day with no lesson, which was no part of a streak when the log was recorded.
      expect(fixture.earned.streak.current).toBe(9);
      expect(streakOn(await eventsOf(fixture), fixture.today)).toMatchObject({ current: 10, best: 10, freezes: fixture.earned.streak.freezes });
    }
  });
});

describe('the check itself', () => {
  const mastered = fixtures.find((item) => item.folder === '2026-12-c' && item.state === 'mastered');
  const [first] = THEORY.sections;

  it('fails a course whose section 1 says nothing of section c, which the learner finished', async () => {
    if (!mastered || !first) throw new Error('the mastered fixture or section 1 is missing');
    const events = await eventsOf(mastered);
    const { replaces: map, ...alone } = first;
    expect(map?.[0]?.section).toBe('c');
    const found = lost(events, mastered.earned, { ...THEORY, sections: [alone] }, mastered.today);
    expect(found).toContain('the stop c/chord-1 has no place in the course');
    expect(found).toContain('the card of section c is gone');
    expect(found).toContain('the mastered card of section c is gone');
  });

  it("fails it with one lesson left out of the map, or with the old checkpoint no longer finishing the section", async () => {
    const [old] = first?.replaces ?? [];
    if (!mastered || !first || !old) throw new Error('the mastered fixture, section 1, or its map is missing');
    const events = await eventsOf(mastered);
    const { 'chord-1': dropped, ...rest } = old.lessons;
    expect(dropped).toBe('one-chord');
    expect(lost(events, mastered.earned, { ...THEORY, sections: [{ ...first, replaces: [{ ...old, lessons: rest }] }] }, mastered.today)).toContain('the stop c/chord-1 has no place in the course');
    const part: CourseSpec = { ...THEORY, sections: [{ ...first, replaces: [{ section: old.section, lessons: old.lessons }] }] };
    expect(lost(events, mastered.earned, part, mastered.today)).toEqual(['the card of section c is gone', 'the mastered card of section c is gone']);
  });
});
