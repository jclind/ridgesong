import { expect, it, vi } from 'vitest';
import type { Ctx } from '../../src/core/controller';
import { createHandoff } from '../../src/core/handoff';
import { ProgressPausedError } from '../../src/core/storage';
import { THEORY } from '../../src/courses';
import { firstMount } from '../../src/first';
import { warmupList } from '../../src/first/place';
import type { AppRoute, FirstRoute } from '../../src/shell/routes';
import { createStore } from '../../src/store/store';
import { origin } from '../support/origin';

const captured = vi.hoisted(() => ({ finish: () => {} }));
vi.mock('../../src/first/tune', () => ({ tunePage: (_el: unknown, _ctx: unknown, _tune: unknown, finish: () => void) => { captured.finish = finish; } }));

it('stops Finish safely when the generation retires before its answer is recorded', async () => {
  const warmup = THEORY.warmup as NonNullable<typeof THEORY.warmup>;
  const store = await createStore({ backend: origin().tab(), now: () => Date.parse('2026-12-27T12:00:00Z') });
  const run = { kind: 'warmup', id: 'first' } as const;
  store.record(THEORY.id, { type: 'start', run, questions: warmupList(warmup) });
  for (const ask of warmupList(warmup)) store.record(THEORY.id, { type: 'answer', run, questionId: ask.id, correct: true });
  await store.settled();
  const finished = createHandoff<true>();
  const el = { addEventListener() {}, classList: { remove() {} } } as unknown as HTMLElement;
  const ctx = { store, route: { name: 'first', params: { page: 'tune' } }, signal: new AbortController().signal, nav: { go: () => { throw new Error('Unexpected navigation'); } } } as unknown as Ctx<FirstRoute, AppRoute>;
  const dispose = firstMount({ course: THEORY, finished })(el, ctx);
  store.record = () => { throw new ProgressPausedError(); };
  expect(() => captured.finish()).not.toThrow();
  expect(finished.take()).toBeNull();
  dispose();
});
