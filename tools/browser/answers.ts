/**
 * What a check needs to answer a lesson's questions the way a learner would: the questions
 * of a run, as the screen shows them, read out of the browser's saved progress.
 */
import { THEORY } from '../../src/courses';
import { WARMUP } from '../../src/courses/theory';
import type { Ask } from '../../src/lesson/asks';
import { askFor } from '../../src/lesson/asks';
import { warmupAsks as asksOfWarmup } from '../../src/first/place';
import { openList } from '../../src/lesson/run';
import { decodeDocument } from '../../src/store/codec';
import { readableEvents } from '../../src/store/document';

/** The course as every build holds it. */
const COURSE = THEORY;

/** Everything saved, oldest first. */
export async function savedEvents(text: string | null) {
  const decoded = text === null ? null : await decodeDocument(text);
  return decoded?.kind === 'document' ? readableEvents(decoded.document, COURSE.id) : [];
}

/** The questions of a run that has been started, whatever kind it is. */
export async function asksOf(text: string | null, run: string): Promise<readonly Ask[]> {
  const events = await savedEvents(text);
  const start = events.find((event) => event.type === 'start' && event.run.id === run);
  const section = COURSE.sections.find((item) => start && 'section' in start.run && item.id === start.run.section);
  if (!start || !section) throw new Error(`no run ${run} was started`);
  const lesson = 'lesson' in start.run ? section.lessons.find((item) => 'lesson' in start.run && item.id === start.run.lesson) : undefined;
  return openList(events, run, () => []).items.map((item) => askFor(item, { section, course: COURSE, ...(lesson ? { lesson } : {}) }));
}

/** The warm-up's questions, which no section holds and no run's list names. */
export const warmupAsks = (): readonly Ask[] => asksOfWarmup(WARMUP);

/** What each tune is called: the warm-up's, and a section's under the section's ID. A screen names one only once it's earned, so a check that has to pick the name gets it here. */
export const tuneTitles = (): Readonly<Record<string, string>> => ({ warmup: WARMUP.tune.title, ...Object.fromEntries(COURSE.sections.map((section) => [section.id, section.tune.title])) });

/** The section after the first: its ID, and the title of its first lesson. */
export const secondSection = () => ({ id: COURSE.sections[1]?.id ?? '', first: COURSE.sections[1]?.lessons[0]?.title ?? '' });

/** The stops of the course's first section, in order: each one's title and kind, whether it opens on a teaching screen, and how many questions it asks. */
export const firstSection = () => ({ id: COURSE.sections[0]?.id ?? '', stops: (COURSE.sections[0]?.lessons ?? []).map(({ title, kind, teach, slots }) => ({ title, kind, taught: teach !== undefined, places: slots.length })) });
