import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Ctx, Mount, Route } from '../../src/core/controller';
import type { LocalDate } from '../../src/core/day';
import type { EventDraft, ProgressEvent, Run, RunEndEvent } from '../../src/core/events';
import type { QuestionId } from '../../src/core/question-id';
import type { StorageDocument } from '../../src/core/storage';

const core = path.resolve(import.meta.dirname, '../../src/core');

/**
 * What the types must refuse. `npm run typecheck` checks this function: each line marked
 * `@ts-expect-error` has to be an error, or the type check fails. It is never called.
 */
export function refusedByTheTypes(ctx: Ctx<Route, { readonly name: 'home' }>): unknown[] {
  const run: Run = { kind: 'lesson', id: 'r', section: '1', lesson: '1.1' };

  // @ts-expect-error a day is a date, not any text
  const day: LocalDate = 'tomorrow';

  // @ts-expect-error an ID starts with its version
  const id: QuestionId = 'spellChord:C:1';

  // @ts-expect-error a lesson run names its lesson
  const noLesson: Run = { kind: 'lesson', id: 'r', section: '1' };

  // @ts-expect-error a warm-up belongs to no section
  const warmup: Run = { kind: 'warmup', id: 'r', section: '1' };

  // @ts-expect-error the store stamps the day, a screen can't
  const stamped: EventDraft = { type: 'answer', run, questionId: 'v1:findHome:C', correct: true, day: '2026-12-07' };

  // @ts-expect-error an answer says whether it was right
  const noVerdict: EventDraft = { type: 'answer', run, questionId: 'v1:findHome:C' };

  // @ts-expect-error a run ends one of three ways
  const result: RunEndEvent['result'] = 'done';

  // @ts-expect-error the document stores no streak, only events
  const withStreak: StorageDocument = { version: 1, courses: {}, streak: 3 };

  // @ts-expect-error a stored event is never changed
  const change = (event: ProgressEvent) => { event.day = '2026-12-08'; };

  // @ts-expect-error a log is never appended to in place
  const push = (document: StorageDocument, event: ProgressEvent) => document.courses.theory?.events.push(event);

  // @ts-expect-error mount returns its teardown
  const noDispose: Mount = (el) => { el.replaceChildren(); };

  // @ts-expect-error a screen goes only to routes the app has
  const lost = () => ctx.nav.go({ name: 'nowhere' });

  // @ts-expect-error a route's params are text, so it survives a reload
  const badRoute: Route = { name: 'lesson', params: { lesson: 3 } };

  return [day, id, noLesson, warmup, stamped, noVerdict, result, withStreak, change, push, noDispose, lost, badRoute];
}

describe('src/core', () => {
  const files = readdirSync(core).filter((name) => name.endsWith('.ts'));

  it('imports nothing from the rest of the app', () => {
    expect(files.length).toBeGreaterThanOrEqual(6);
    for (const name of files) {
      const text = readFileSync(path.join(core, name), 'utf8');
      const specifiers = [...text.matchAll(/(?:from|import)\s+['"]([^'"]+)['"]/g)].map((match) => match[1] ?? '');
      for (const specifier of specifiers) expect(specifier, `${name} imports ${specifier}`).toMatch(/^\.\/[a-z-]+$/);
    }
  });

  it('uses no clock, timer, or storage of its own outside what it defines', () => {
    for (const name of files) {
      const text = readFileSync(path.join(core, name), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(text, name).not.toMatch(/Date\.now\(|new Date\(\)|setTimeout\(|setInterval\(|requestAnimationFrame\(|localStorage\.|sessionStorage\./);
    }
  });
});
