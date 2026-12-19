import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importsIn } from '../support/imports';
import { POLICY } from '../../src/progress';
import { RUN_KINDS, isRunKind } from '../../src/core/events';

const sources = (folder: string) => readdirSync(folder).filter((name) => name.endsWith('.ts')).map((name) => join(folder, name));
const imports = (path: string) => importsIn(readFileSync(path, 'utf8'));
const fromCoreOrHere = (from: string) => from.startsWith('./') || /^\.\.\/core\/[a-z-]+$/.test(from);

describe('who imports what', () => {
  it('the progress rules import core and nothing else: what they need from the engine comes in as arguments', () => {
    expect(sources('src/progress').length).toBeGreaterThan(4);
    for (const path of sources('src/progress')) for (const from of imports(path)) expect(fromCoreOrHere(from), `${path} imports ${from}`).toBe(true);
  });

  it('the store imports core and nothing else', () => {
    for (const path of sources('src/store')) for (const from of imports(path)) expect(fromCoreOrHere(from), `${path} imports ${from}`).toBe(true);
  });

  it('the progress rules read no clock, no storage, and no page: today and the events are handed to them', () => {
    for (const path of sources('src/progress')) {
      const code = readFileSync(path, 'utf8');
      for (const banned of ['Date.now', 'new Date(', 'localStorage', 'document.', 'window.', 'navigator', 'Math.random', 'calendarDay(', 'dayOf(']) expect(code.includes(banned), `${path} uses ${banned}`).toBe(false);
    }
  });

  it('only the web and native backends touch the browser\'s storage and clock', () => {
    for (const path of sources('src/store').filter((name) => !name.endsWith('web-backend.ts') && !name.endsWith('native-backend.ts'))) {
      const code = readFileSync(path, 'utf8');
      for (const banned of ['Date.now', 'new Date(', 'localStorage', 'window.', 'navigator']) expect(code.includes(banned), `${path} uses ${banned}`).toBe(false);
    }
  });
});

describe('the settings', () => {
  it('name every run kind this build writes, so a new kind has to say whether it keeps the streak', () => {
    expect(Object.keys(POLICY.dayLesson).sort()).toEqual([...RUN_KINDS].sort());
  });

  it('are the defaults written down in the design record', () => {
    expect(POLICY.dayLesson).toEqual({ lesson: true, checkpoint: true, review: true, practice: true, warmup: false, test: true });
    expect(POLICY.failedCheckpoint).toEqual({ inksStop: false, retry: 'at-once', countsAsDayLesson: true, missesGoToReview: true });
    expect(POLICY.freezes).toEqual({ atStart: 2, most: 2, lessonDaysToEarn: 7 });
    expect(POLICY.checkpoint).toEqual({ questions: 10, right: 8, earMisses: 1 });
    expect(POLICY.test).toEqual({ questions: 12, byEar: 6, missesToFail: 3, earMisses: 1, triesPerDay: 1, opensAfterDays: 4 });
  });

  it('a run kind is known only if this build writes it', () => {
    for (const kind of RUN_KINDS) expect(isRunKind(kind)).toBe(true);
    for (const kind of ['duel', '', 'Lesson', null, undefined, 3]) expect(isRunKind(kind)).toBe(false);
  });
});
