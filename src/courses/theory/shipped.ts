/**
 * Every section and lesson ID of this course that a production build has held. Saved
 * progress names them, so each one stays in the course or is listed in the `replaces` of
 * the section that took its place. `tests/courses/shipped.test.ts` holds that.
 *
 * Add a section here in the pull request that first ships it. Never take one out, and
 * never give a new section or lesson an ID from this list.
 */
import type { LessonSpec, SectionSpec } from '../../engine/course';

export interface ShippedSection {
  readonly section: SectionSpec['id'];
  readonly lessons: readonly LessonSpec['id'][];
}

export const SHIPPED: readonly ShippedSection[] = [
  {
    section: 'c',
    lessons: ['scale-numbers', 'chord-1', 'chord-5', 'chord-4', 'minor-2-6', 'minor-3-all-six', 'hear-1-4-5', 'move-to-g', 'checkpoint'],
  },
  {
    section: 'three-chords',
    lessons: ['one-chord', 'five-chord', 'four-chord', 'low-note', 's1-practice', 'hear-a-change', 'charts-and-tunes', 's1-checkpoint'],
  },
  {
    section: 'key-of-g',
    lessons: ['hear-g', 'spell-g', 'move-a-chart', 'four-chords', 's2-practice', 'four-chords-in-g', 'tune-you-earned', 's2-checkpoint'],
  },
  {
    section: 'six-minor',
    lessons: ['six-minor', 'six-minor-in-g', 'loops', 'which-is-home', 's3-practice', 'loops-in-g', 'under-a-tune', 's3-checkpoint'],
  },
  {
    section: 'key-of-d',
    lessons: ['hear-d', 'spell-d', 'charts-in-d', 'loops-in-d', 's4-practice', 'three-keys', 'tunes-in-d', 's4-checkpoint'],
  },
];
