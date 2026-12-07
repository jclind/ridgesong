import type { CourseSpec } from '../../engine/course';
import { SECTION_1 } from './section1';

/** The theory course. More sections join `sections` as they are written. */
export const THEORY: CourseSpec = {
  id: 'theory',
  title: 'Music theory',
  sections: [SECTION_1],
};

export { SECTION_1 };
