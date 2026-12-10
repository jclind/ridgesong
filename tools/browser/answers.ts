/**
 * What a check needs to answer a lesson's questions the way a learner would: the questions
 * of a run, as the screen shows them, read out of the browser's saved progress.
 */
import { THEORY } from '../../src/courses';
import type { Ask } from '../../src/lesson/asks';
import { askFor } from '../../src/lesson/asks';
import { openRun } from '../../src/lesson/run';
import { decodeDocument } from '../../src/store/codec';
import { readableEvents } from '../../src/store/document';

/** Everything saved, oldest first. */
export async function savedEvents(text: string | null) {
  const decoded = text === null ? null : await decodeDocument(text);
  return decoded?.kind === 'document' ? readableEvents(decoded.document, THEORY.id) : [];
}

/** The questions of a run that has been started. */
export async function asksOf(text: string | null, run: string): Promise<readonly Ask[]> {
  const events = await savedEvents(text);
  const start = events.find((event) => event.type === 'start' && event.run.id === run);
  const section = THEORY.sections.find((item) => start && 'section' in start.run && item.id === start.run.section);
  if (!start || !section || !('lesson' in start.run)) throw new Error(`no run ${run} was started`);
  return openRun(events, section, start.run.lesson, run, start.day).items.map(askFor);
}
