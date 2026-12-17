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

  it('catches a lesson renamed with no map, a lesson the map leaves out, and a section with no map at all', () => {
    const [first] = THEORY.sections;
    const [old] = first?.replaces ?? [];
    if (!first || !old) throw new Error('section 1 no longer replaces section c');
    const renamed = { ...first, lessons: first.lessons.map((lesson) => (lesson.id === 'low-note' ? { ...lesson, id: 'the-low-note' } : lesson)) };
    expect(orphans({ ...THEORY, sections: [renamed, ...THEORY.sections.slice(1)] })).toEqual(['three-chords/low-note']);

    // Section c's lessons are gone from the course, so each is in the map of the section that took its place, with something it counts as or with nothing.
    const { 'chord-1': dropped, ...rest } = old.lessons;
    expect(dropped).toBe('one-chord');
    const others = THEORY.sections.slice(1);
    expect(orphans({ ...THEORY, sections: [{ ...first, replaces: [{ ...old, lessons: rest }] }, ...others] })).toEqual(['c/chord-1']);
    const { replaces: gone, ...alone } = first;
    expect(gone).toHaveLength(1);
    expect(orphans({ ...THEORY, sections: [alone, ...others] })).toHaveLength(9);
  });
});
