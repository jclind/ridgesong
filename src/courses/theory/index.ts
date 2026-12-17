import type { CourseSpec } from '../../engine/course';
import { PLANNED } from './planned';
import { SECTION_1 } from './section1';
import { SECTION_2 } from './section2';
import { SECTION_3, SECTION_3_TUNE } from './section3';
import { WARMUP } from './warmup';

/** The theory course. A section moves from `planned` to `sections` once it's written. */
export const THEORY: CourseSpec = {
  id: 'theory',
  title: 'Music theory',
  warmup: WARMUP,
  sections: [SECTION_1, SECTION_2, SECTION_3],
  tunes: [SECTION_3_TUNE],
  planned: PLANNED,
};

export { SECTION_1, SECTION_2, SECTION_3, WARMUP };
