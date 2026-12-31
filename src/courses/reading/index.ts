import type { CourseSpec } from '../../engine/course';
import { SECTION_1 } from './section1';

/**
 * The reading course: written music for someone who plays by ear or from chord names, up to a
 * lead sheet they have never seen. A section joins `sections` once it's written, and the
 * course doesn't list the ones still to come, as the theory course doesn't.
 */
export const READING: CourseSpec = {
  id: 'reading',
  title: 'Reading',
  sections: [SECTION_1],
  planned: [],
};
