import type { CourseSpec } from '../engine/course';
import { READING as READING_ALONE } from './reading';
import { THEORY as THEORY_ALONE } from './theory';

/** The theory course, with the one after it. Theory has the first visit, so it is where everyone starts. */
export const THEORY: CourseSpec = { ...THEORY_ALONE, after: [READING_ALONE] };
/** The reading course: written music, up to a lead sheet. */
export const READING: CourseSpec = { ...READING_ALONE, before: [THEORY_ALONE] };

/** Every course the app holds, by ID. Saved progress is keyed the same way. */
export const COURSES: Readonly<Record<string, CourseSpec>> = { [THEORY.id]: THEORY, [READING.id]: READING };

/** The same, in the order of their tabs. A learner starts in the first. */
export const SHELF = [THEORY, READING] as const;
