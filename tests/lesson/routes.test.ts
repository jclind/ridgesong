import { describe, expect, it, vi } from 'vitest';
import type { Ctx, Mount, Route } from '../../src/core/controller';
import type { ProgressEvent } from '../../src/core/events';
import { isNewId, newId } from '../../src/core/events';
import { createHandoff } from '../../src/core/handoff';
import { THEORY } from '../../src/courses';
import { lessonMount } from '../../src/lesson';
import { reviewMount } from '../../src/lesson/daily';
import { practiceMount, testMount } from '../../src/mastery';
import { appRoute } from '../../src/shell/routes';
import type { AppRoute } from '../../src/shell/routes';

vi.mock('../../src/lesson/screen', () => ({ lessonScreen: vi.fn() }));
vi.mock('../../src/mastery/intro', () => ({ introPage: vi.fn() }));

function found<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Missing test course data');
  return value;
}

const course = THEORY;
const section = found(course.sections[0]);
const finished: ProgressEvent[] = course.sections.flatMap((section) => section.lessons.map((lesson, index) => ({
  id: `${section.id}-${index}`, type: 'end', day: '2026-12-07', at: index,
  run: { kind: lesson.kind, id: `${section.id}-${lesson.id}`, section: section.id, lesson: lesson.id },
  result: lesson.kind === 'checkpoint' ? 'passed' : 'completed',
})));
const mastery = { course, tested: createHandoff<{ run: string }>(), finished: createHandoff<{ run: string; firstToday: boolean }>() };

function mountAt(mount: Mount<never, AppRoute>, route: Route) {
  const record = vi.fn();
  const go = vi.fn();
  const ctx = {
    route: appRoute(route), store: { events: () => finished, today: () => '2026-12-26', record },
    nav: { go, href: () => '' }, clock: { elapsed: () => 0 }, signal: new AbortController().signal,
  } as unknown as Ctx<never, AppRoute>;
  mount({ addEventListener: vi.fn() } as unknown as HTMLElement, ctx);
  return { record, go };
}

describe('address params before a screen writes', () => {
  const lesson = found(section.lessons.find((lesson) => !lesson.teach && lesson.kind === 'lesson'));
  const checkpoint = found(section.lessons.find((lesson) => lesson.kind === 'checkpoint'));
  const mounts = [
    [lessonMount({ course }), { name: 'lesson', params: { section: section.id, lesson: lesson.id } }],
    [lessonMount({ course }), { name: 'lesson', params: { section: section.id, lesson: checkpoint.id } }],
    [practiceMount(mastery), { name: 'practice', params: { section: section.id } }],
    [testMount(mastery), { name: 'test', params: { section: section.id } }],
    [reviewMount({ course, finished: mastery.finished }), { name: 'review' }],
  ] as const;

  for (const [mount, route] of mounts) {
    it(`treats a malformed run as absent on ${route.name} ${'params' in route && 'lesson' in route.params ? route.params.lesson : ''}`, () => {
      const { record, go } = mountAt(mount, { ...route, params: { ...('params' in route ? route.params : {}), run: 'invalid' } });
      expect(record).not.toHaveBeenCalled();
      if (route.name !== 'test') {
        const target = go.mock.calls[0]?.[0] as Route;
        expect(isNewId(target.params?.['run'] ?? '')).toBe(true);
      }
    });
  }

  it('opens no test and no practice for a section that has no mastery test, however finished it is', () => {
    const plain = { ...section, test: false as const };
    const alone = { ...course, sections: [plain] };
    for (const [mount, name] of [[testMount({ ...mastery, course: alone }), 'test'], [practiceMount({ ...mastery, course: alone }), 'practice']] as const) {
      const { record, go } = mountAt(mount, { name, params: { section: section.id } });
      expect(record).not.toHaveBeenCalled();
      expect(go).toHaveBeenCalledWith({ name: 'home' }, { replace: true });
    }
  });

  it('drops unknown sections and lessons before recording', () => {
    for (const params of [{ section: 'unknown', lesson: 'unknown' }, { section: section.id, lesson: 'unknown' }]) {
      const { record, go } = mountAt(lessonMount({ course }), { name: 'lesson', params: { ...params, run: newId() } });
      expect(record).not.toHaveBeenCalled();
      expect(go).toHaveBeenCalledWith({ name: 'home' }, { replace: true });
    }
  });
});
