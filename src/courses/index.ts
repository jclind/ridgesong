import type { CourseSpec } from '../engine/course';
import { THEORY } from './theory';

/** Every course the app holds, by ID. Saved progress is keyed the same way. */
export const COURSES: Readonly<Record<string, CourseSpec>> = { [THEORY.id]: THEORY };

export { THEORY };
