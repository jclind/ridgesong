/**
 * The ways in on a deploy preview: links that set up saved progress and
 * open the app there, for someone trying it on a phone. A deploy preview is the only
 * build that holds this file besides a check build, and the entry runs it only on a
 * preview's own address, where the saved progress is the preview's own.
 */
import type { CourseSpec } from '../engine';
import type { Finished } from '../lesson/next';
import { createDevTools } from './hook';

/** Each link: its words, and the saved progress it sets up. One that `arrives` opens home as the last lesson leaves it, playing what it did. */
const TRIES: readonly { readonly label: string; readonly state: string; readonly arrives?: boolean }[] = [
  { label: 'Before the checkpoint', state: 'checkpoint-next' },
  { label: 'Last question, 8 right', state: 'checkpoint-last' },
  { label: 'Last question, 2 misses', state: 'checkpoint-edge' },
  { label: 'Moving to section 2', state: 'section-done', arrives: true },
  { label: 'Section 2, partway', state: 'section-2-partway' },
  { label: 'Section 2, last question', state: 'section-2-last' },
];

/** The word in the address that asks for one. */
const WORD = 'try';

/** The links, for the row at the end of the course. Each is an address that loads the app again. */
export const tryLinks = (): readonly { label: string; href: string }[] => TRIES.map(({ label, state }) => ({ label, href: `./?${WORD}=${state}` }));

/**
 * Sets up what the address asks for, if it asks, and points the address at it. Await it
 * before the store opens. Returns the lesson home is to open on, when the link asks for that.
 */
export async function applyTry(win: Window, course: CourseSpec): Promise<Finished | null> {
  const params = new URLSearchParams(win.location.search);
  const asked = params.get(WORD);
  if (asked === null) return null;
  const wanted = TRIES.find(({ state }) => state === asked);
  params.delete(WORD);
  const rest = params.toString();
  let hash = '';
  let note: Finished | null = null;
  if (wanted) {
    const tools = createDevTools({ localStorage: win.localStorage, sessionStorage: win.sessionStorage, deviceNow: () => Date.now() }, course);
    const events = await tools.seed(wanted.state);
    const ended = events.filter((event) => event.type === 'end').at(-1);
    if (wanted.arrives && ended) note = { run: ended.run.id, firstToday: true };
    // A checkpoint left open is where the app opens.
    const run = events.filter((event) => event.type === 'start').at(-1)?.run;
    if (run?.kind === 'checkpoint' && !events.some((event) => event.type === 'end' && event.run.id === run.id)) hash = `#/lesson?lesson=${encodeURIComponent(run.lesson)}&run=${encodeURIComponent(run.id)}&section=${encodeURIComponent(run.section)}`;
  }
  win.history.replaceState(null, '', `${win.location.pathname}${rest ? `?${rest}` : ''}${hash}`);
  return note;
}
