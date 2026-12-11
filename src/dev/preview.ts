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
 * link goes by its state's name, or by `word` where two share one. `look` is one of the review label's looks.
 */
const TRIES: readonly { readonly label: string; readonly state: string; readonly word?: string; readonly arrives?: boolean; readonly opens?: 'songbook' | 'practice' | 'streak' | 'lesson'; readonly look?: string }[] = [
  { label: 'First visit', state: 'fresh' },
  { label: 'First visit, three keys', state: 'first-tune' },
  { label: 'First visit, the card', state: 'first-card' },
  { label: 'Home after the first visit', state: 'warmed-up', word: 'first-home', arrives: true },
  { label: 'Home, Start', state: 'warmed-up' },
  { label: 'Home, Continue', state: 'lesson-3-next' },
  { label: 'Home, Resume', state: 'lesson-3-open' },
  { label: 'Home, Keep going', state: 'lesson-3-done' },
  { label: 'Streak page', state: 'lesson-3-done', word: 'streak-page', arrives: true, opens: 'streak' },
  { label: 'Review label, words', state: 'review-question', word: 'review-words', opens: 'lesson', look: 'words' },
  { label: 'Review label, tag', state: 'review-question', word: 'review-tag', opens: 'lesson', look: 'tag' },
  { label: 'Review label, circle', state: 'review-question', word: 'review-circle', opens: 'lesson', look: 'circle' },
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
];

/** The word in the address that asks for one. */
const WORD = 'try';
/** The word that picks a look for the review label, while there are three to choose from. */
const LOOK = 'label';

/** The links, for the row at the end of the course. Each is an address that loads the app again. */
export const tryLinks = (): readonly { label: string; href: string }[] => TRIES.map(({ label, state, word = state }) => ({ label, href: `./?${WORD}=${word}` }));

/**
 * Sets up what the address asks for, if it asks, and points the address at it. Await it
 * before the store opens. Returns the lesson just finished, when the link opens on a page that plays what it did.
 */
export async function applyTry(win: Window, course: CourseSpec): Promise<Finished | null> {
  const params = new URLSearchParams(win.location.search);
  const asked = params.get(WORD);
  const showLook = () => (win.document.documentElement.dataset['label'] = params.get(LOOK) ?? '');
  if (asked === null) {
    showLook();
    return null;
  }
  const wanted = TRIES.find(({ state, word = state }) => word === asked);
  params.delete(WORD);
  if (wanted?.look !== undefined) params.set(LOOK, wanted.look);
  showLook();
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
    else if (wanted.opens && wanted.opens !== 'lesson' && ended && 'section' in ended.run) hash = to(wanted.opens, { section: ended.run.section });
  }
  win.history.replaceState(null, '', `${win.location.pathname}${rest ? `?${rest}` : ''}${hash}`);
  return note;
}
