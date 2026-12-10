import type { CourseSpec } from '../../engine/course';
import { PLANNED } from './planned';
import { SECTION_1 } from './section1';
import { WARMUP } from './warmup';

/** The theory course. A section moves from `planned` to `sections` once it's written. */
export const THEORY: CourseSpec = {
  id: 'theory',
  title: 'Music theory',
  warmup: WARMUP,
  sections: [SECTION_1],
  planned: PLANNED,
};

export { SECTION_1, WARMUP };
