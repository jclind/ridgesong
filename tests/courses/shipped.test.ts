import { describe, expect, it } from 'vitest';
import { THEORY } from '../../src/courses';
import { SHIPPED } from '../../src/courses/theory/shipped';
import type { CourseSpec } from '../../src/engine/course';

/** Each shipped ID the course has lost track of: neither still in it nor listed by a section that replaces its own. */
function orphans(course: CourseSpec): string[] {
  const lost: string[] = [];
  for (const { section, lessons } of SHIPPED) {
    const live = course.sections.find((item) => item.id === section);
    const heir = course.sections.find((item) => item.replaces?.some((old) => old.section === section));
    const map = heir?.replaces?.find((old) => old.section === section)?.lessons;
    for (const lesson of lessons) {
      if (live?.lessons.some((item) => item.id === lesson)) continue;
      if (map && Object.hasOwn(map, lesson)) continue;
      lost.push(`${section}/${lesson}`);
    }
  }
  return lost;
}

describe('shipped IDs', () => {
  it('every section and lesson a production build held is still in the course, or listed by the section that replaced it', () => {
    expect(orphans(THEORY)).toEqual([]);
  });

  it('lists every section and lesson the course holds now', () => {
    const shipped = new Set(SHIPPED.flatMap(({ section, lessons }) => lessons.map((lesson) => `${section}/${lesson}`)));
    const now = THEORY.sections.flatMap((section) => section.lessons.map((lesson) => `${section.id}/${lesson.id}`));
    expect(now.filter((id) => !shipped.has(id))).toEqual([]);
  });

  it('catches a lesson renamed with no map, and passes once the new section lists it', () => {
    const [first] = THEORY.sections;
    if (!first) throw new Error('the course has no section');
    const renamed = { ...first, lessons: first.lessons.map((lesson) => (lesson.id === 'chord-1' ? { ...lesson, id: 'one-chord' } : lesson)) };
    expect(orphans({ ...THEORY, sections: [renamed] })).toEqual(['c/chord-1']);

    const moved = { ...renamed, id: 'three-chords', replaces: [{ section: 'c', lessons: Object.fromEntries(first.lessons.map((lesson) => [lesson.id, null])) }] };
    expect(orphans({ ...THEORY, sections: [moved] })).toEqual([]);
  });
});
