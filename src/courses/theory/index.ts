import type { CourseSpec } from '../../engine/course';
import { SECTION_1 } from './section1';
import { SECTION_2 } from './section2';
import { SECTION_3, SECTION_3_TUNE } from './section3';
import { WARMUP } from './warmup';

/**
 * The theory course. The sections still to be written are in `planned.ts`, and the course doesn't list them: an
 * app that shows what isn't there yet reads as unfinished, and App Review turns such apps away. A section
 * joins `sections` once it's written.
 */
export const THEORY: CourseSpec = {
  id: 'theory',
  title: 'Music theory',
  warmup: WARMUP,
  sections: [SECTION_1, SECTION_2, SECTION_3],
  tunes: [SECTION_3_TUNE],
  planned: [],
};

export { SECTION_1, SECTION_2, SECTION_3, WARMUP };
