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
const ICE_SAID = { flake: 'snowflake', hold: 'fermata', rest: 'rest', key: 'gray key' } as const;
const TRIES: readonly { readonly label: string; readonly state: string; readonly word?: string; readonly arrives?: boolean; readonly opens?: 'songbook' | 'practice' | 'streak' | 'lesson' | 'about' | 'streak-page'; /** A look to show it in, as the address spells it. The entry reads it on every load. */ readonly looks?: string }[] = [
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
  { label: 'Two keys', state: 'move-to-g', word: 'two-keys', opens: 'lesson' },
  { label: 'Review lesson next', state: 'review-lesson-next' },
  { label: 'Nothing left, the review', state: 'course-done' },
  { label: 'Before the checkpoint', state: 'checkpoint-next' },
  { label: 'Last question, 8 right', state: 'checkpoint-last' },
  { label: 'Last question, 2 misses', state: 'checkpoint-edge' },
  { label: 'Moving to section 2', state: 'section-done', arrives: true },
  { label: 'Section 2, partway', state: 'section-2-partway' },
  { label: 'Section 2, last question', state: 'section-2-last' },
  { label: 'Mastery test ready', state: 'test-ready', opens: 'songbook' },
  { label: 'Test, question 20', state: 'test-last' },
  { label: 'Test, 1 miss used', state: 'test-edge' },
  { label: 'Mastered card', state: 'mastered', opens: 'songbook' },
  { label: 'Practice lesson', state: 'test-failed', opens: 'practice' },
  // Round 79, until each is picked.
  { label: 'About, one scroll', state: 'lesson-3-done', word: 'about-scroll', opens: 'about', looks: 'about=scroll' },
  { label: 'About, rows', state: 'lesson-3-done', word: 'about-rows', opens: 'about', looks: 'about=rows' },
  { label: 'About, your card', state: 'lesson-3-done', word: 'about-card', opens: 'about', looks: 'about=card' },
  { label: 'New browser, one scroll', state: 'fresh', word: 'new-scroll', looks: 'about=scroll' },
  { label: 'New browser, rows', state: 'fresh', word: 'new-rows', looks: 'about=rows' },
  { label: 'New browser, your card', state: 'fresh', word: 'new-card', looks: 'about=card' },
  { label: 'Freezes, legend', state: 'freeze-used', word: 'freeze-legend', opens: 'streak-page', looks: 'freezes=legend' },
  { label: 'Freezes, spare keys', state: 'freeze-used', word: 'freeze-keys', opens: 'streak-page', looks: 'freezes=keys' },
  { label: 'Freezes, under the count', state: 'freeze-used', word: 'freeze-line', opens: 'streak-page', looks: 'freezes=line' },
  { label: 'No freezes, legend', state: 'freezes-gone', word: 'gone-legend', opens: 'streak-page', looks: 'freezes=legend' },
  { label: 'No freezes, spare keys', state: 'freezes-gone', word: 'gone-keys', opens: 'streak-page', looks: 'freezes=keys' },
  { label: 'No freezes, under the count', state: 'freezes-gone', word: 'gone-line', opens: 'streak-page', looks: 'freezes=line' },
  { label: 'Two freezes, legend', state: 'lesson-3-done', word: 'full-legend', opens: 'streak-page', looks: 'freezes=legend' },
  { label: 'Two freezes, spare keys', state: 'lesson-3-done', word: 'full-keys', opens: 'streak-page', looks: 'freezes=keys' },
  { label: 'Two freezes, under the count', state: 'lesson-3-done', word: 'full-line', opens: 'streak-page', looks: 'freezes=line' },
  { label: 'About, card over rows', state: 'lesson-3-done', word: 'about-stack', opens: 'about', looks: 'about=stack' },
  { label: 'About, card, Copy, rows', state: 'lesson-3-done', word: 'about-quick', opens: 'about', looks: 'about=quick' },
  { label: 'New browser, card over rows', state: 'fresh', word: 'new-stack', looks: 'about=stack' },
  ...(['flake', 'hold', 'rest', 'key'] as const).flatMap((ice) => (['slots', 'corner'] as const).flatMap((where) => ([['One freeze', 'freeze-used', 'freeze'], ['No freezes', 'freezes-gone', 'gone'], ['Two freezes', 'lesson-3-done', 'full']] as const).map(([said, state, word]) => (
    { label: `${said}, ${ICE_SAID[ice]}, ${where === 'slots' ? 'beside the count' : 'in the corner'}`, state, word: `${word}-${where}-${ice}`, opens: 'streak-page' as const, looks: `freezes=${where}&ice=${ice}` }
  )))),
  { label: 'Short screen, sheet rises', state: 'move-to-g', word: 'short-rise', opens: 'lesson', looks: 'short=rise' },
  { label: 'Short screen, compact sheet', state: 'move-to-g', word: 'short-compact', opens: 'lesson', looks: 'short=compact' },
];

/** The word in the address that asks for one. */
const WORD = 'try';

/** The links, for the row at the end of the course. Each is an address that loads the app again. */
export const tryLinks = (): readonly { label: string; href: string }[] => TRIES.map(({ label, state, word = state, looks }) => ({ label, href: `./?${WORD}=${word}${looks ? `&${looks}` : ''}` }));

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
    else if (wanted.opens && wanted.opens !== 'lesson' && ended && 'section' in ended.run) hash = to(wanted.opens, { section: ended.run.section });
  }
  win.history.replaceState(null, '', `${win.location.pathname}${rest ? `?${rest}` : ''}${hash}`);
  return note;
}
