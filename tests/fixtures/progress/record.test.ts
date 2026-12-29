/**
 * Records saved progress from the course as it is now, for `tests/progress/lineage.test.ts`
 * to read under every later course. Skipped unless `RECORD_FIXTURES` names a folder:
 *
 *   RECORD_FIXTURES=2026-12-c npx vitest run tests/fixtures/progress/record.test.ts
 *
 * Run it once, before a change to the course ships, and commit the folder it writes. Never
 * record over a folder that is already committed: its point is that it holds an older course.
 *
 * `RECORD_NAME` gives every learner recorded that name, so the folder also holds a name as
 * the build of its day saved one:
 *
 *   RECORD_FIXTURES=2026-12-named RECORD_NAME='Sam Ridge' npx vitest run tests/fixtures/progress/record.test.ts
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { THEORY } from '../../../src/courses';
import { seed } from '../../../src/dev/seed';
import { earnedFrom } from './earned';

const FOLDER = process.env.RECORD_FIXTURES;
const NAME = process.env.RECORD_NAME;
/** Three in the afternoon in New York on 2026-12-12. */
const NOW = Date.parse('2026-12-12T20:00:00Z');
const ZONE = 'America/New_York';

/** The learners kept, each a state from the seeder. The last four came with the course of three sections: partway through sections 2 and 3, and every section finished. */
const STATES = ['warmed-up', 'lesson-3-open', 'freeze-used', 'checkpoint-failed', 'section-done', 'test-failed', 'mastered', 'section-2-partway', 'section-3-lesson-5', 'section-3-done', 'review-done'] as const;

it.skipIf(!FOLDER)('records saved progress from the current course', async () => {
  if (!FOLDER) return;
  const dir = join(import.meta.dirname, FOLDER);
  if (existsSync(dir)) throw new Error(`${dir} is already recorded. A recorded folder is never written over.`);
  mkdirSync(dir);
  for (const name of STATES) {
    const seeded = await seed(name, { course: THEORY, now: NOW, timeZone: ZONE, ...(NAME ? { name: NAME } : {}) });
    if (seeded.text === null) throw new Error(`${name} saves nothing`);
    const fixture = { state: name, course: THEORY.id, now: NOW, timeZone: ZONE, today: seeded.today, text: seeded.text, earned: earnedFrom(seeded.events, THEORY, seeded.today), ...(NAME ? { name: NAME } : {}) };
    writeFileSync(join(dir, `${name}.json`), `${JSON.stringify(fixture, null, 2)}\n`);
  }
});
