/**
 * The ways in on a deploy preview: links that set up saved progress and
 * open the app there, for someone trying it on a phone. A deploy preview is the only
 * build that holds this file besides a check build, and the entry runs it only on a
 * preview's own address, where the saved progress is the preview's own.
 */
import type { CourseSpec } from '../engine';
import type { Finished } from '../lesson/next';
import { createDevTools } from './hook';

/**
 * Each link: its words, and the saved progress it sets up. One that `arrives` opens home as
 * the last lesson leaves it, playing what it did. One that `opens` a place opens that one
 * for the section the saved progress last finished, or the streak after its last lesson. A
 * link goes by its state's name, or by `word` where two share one.
 */
const TRIES: readonly { readonly label: string; readonly state: string; readonly word?: string; readonly arrives?: boolean; readonly opens?: 'songbook' | 'practice' | 'streak' | 'lesson' | 'about' | 'streak-page' }[] = [
  { label: 'First visit', state: 'fresh' },
  { label: 'First visit, three keys', state: 'first-tune' },
  { label: 'First visit, the card', state: 'first-card' },
  { label: 'Home after the first visit', state: 'warmed-up', word: 'first-home', arrives: true },
  { label: 'Home, Start', state: 'warmed-up' },
  { label: 'Home, Continue', state: 'lesson-3-next' },
  { label: 'Home, Resume', state: 'lesson-3-open' },
  { label: 'Home, Keep going', state: 'lesson-3-done' },
  { label: 'Streak page', state: 'lesson-3-done', word: 'streak-page', arrives: true, opens: 'streak' },
  { label: 'Review label', state: 'review-question', opens: 'lesson' },
  { label: 'Two keys', state: 'two-keys', opens: 'lesson' },
  { label: 'Review lesson next', state: 'review-lesson-next' },
  { label: 'Lesson 2, the 5 chord by ear', state: 'lesson-2-next' },
  { label: 'Lesson 4, the low note', state: 'lesson-4-next' },
  { label: 'Lesson 6, a change heard', state: 'lesson-6-next' },
  { label: 'Lesson 7, charts and tunes', state: 'lesson-7-next' },
  { label: 'Nothing left, the review', state: 'course-done' },
  { label: 'Before the checkpoint', state: 'checkpoint-next' },
  { label: 'Last question, 8 right', state: 'checkpoint-last' },
  { label: 'Last question, 2 misses', state: 'checkpoint-edge' },
  { label: 'Moving to section 2', state: 'section-done', arrives: true },
  { label: 'Section 2, partway', state: 'section-2-partway' },
  { label: 'Guided chord, low note', state: 'section-2-partway', word: 'guided' },
  { label: 'Missing chord, four chords by ear', state: 'heard-change', opens: 'lesson' },
  { label: 'Read a chart, move a chart', state: 'read-chart', opens: 'lesson' },
  { label: 'Chord under a tune, which is home', state: 'tune-and-home', opens: 'lesson' },
  { label: 'Section 2, last question', state: 'section-2-last' },
  { label: 'Mastery test in 3 days', state: 'test-waiting', opens: 'songbook' },
  { label: 'Mastery test ready', state: 'test-ready', opens: 'songbook' },
  { label: 'Test, question 12', state: 'test-last' },
  { label: 'Test, 2 misses used', state: 'test-edge' },
  { label: 'Mastered card', state: 'mastered', opens: 'songbook' },
  { label: 'Practice lesson', state: 'test-failed', opens: 'practice' },
  { label: 'About', state: 'lesson-3-done', word: 'about', opens: 'about' },
  { label: 'One freeze held', state: 'freeze-used', opens: 'streak-page' },
  { label: 'No freezes held', state: 'freezes-gone', opens: 'streak-page' },
  { label: 'Two freezes held', state: 'lesson-3-done', word: 'freezes-full', opens: 'streak-page' },
];

/** The word in the address that asks for one. */
const WORD = 'try';

/** The links, for the row at the end of the course. Each is an address that loads the app again. */
export const tryLinks = (): readonly { label: string; href: string }[] => TRIES.map(({ label, state, word = state }) => ({ label, href: `./?${WORD}=${word}` }));

/**
 * Sets up what the address asks for, if it asks, and points the address at it. Await it
 * before the store opens. Returns the lesson just finished, when the link opens on a page that plays what it did.
 */
export async function applyTry(win: Window, course: CourseSpec): Promise<Finished | null> {
  const params = new URLSearchParams(win.location.search);
  const asked = params.get(WORD);
  if (asked === null) return null;
  const wanted = TRIES.find(({ state, word = state }) => word === asked);
  params.delete(WORD);
  const rest = params.toString();
  let hash = '';
  let note: Finished | null = null;
  if (wanted) {
    const tools = createDevTools({ localStorage: win.localStorage, sessionStorage: win.sessionStorage, deviceNow: () => Date.now() }, course);
    const events = await tools.seed(wanted.state);
    const ended = events.filter((event) => event.type === 'end').at(-1);
    // The section a place is opened for: the last run that ended in one. A review lesson names none, and one can come after the checkpoint.
    const about = events.filter((event) => event.type === 'end' && 'section' in event.run).at(-1);
    if (wanted.arrives && ended) note = { run: ended.run.id, firstToday: true };
    const to = (name: string, place: Readonly<Record<string, string>>) => `#/${name}?${new URLSearchParams(place).toString()}`;
    // A checkpoint or a test left open is where the app opens.
    const run = events.filter((event) => event.type === 'start').at(-1)?.run;
    const left = run && !events.some((event) => event.type === 'end' && event.run.id === run.id);
    if (left && run.kind === 'checkpoint') hash = to('lesson', { lesson: run.lesson, run: run.id, section: run.section });
    if (left && run.kind === 'lesson' && wanted.opens === 'lesson') hash = to('lesson', { lesson: run.lesson, run: run.id, section: run.section });
    if (left && run.kind === 'test') hash = to('test', { run: run.id, section: run.section });
    if (wanted.opens === 'streak' && ended) hash = to('lesson-end', { day: 'first', page: 'streak', run: ended.run.id });
    else if (wanted.opens === 'about') hash = '#/about';
    else if (wanted.opens === 'streak-page') hash = '#/streak';
    else if (wanted.opens && wanted.opens !== 'lesson' && about && 'section' in about.run) hash = to(wanted.opens, { section: about.run.section });
  }
  win.history.replaceState(null, '', `${win.location.pathname}${rest ? `?${rest}` : ''}${hash}`);
  return note;
}
