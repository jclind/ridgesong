/**
 * The ways in on a deploy preview: links that set up saved progress and
 * open the app there, for someone trying it on a phone. A deploy preview is the only
 * build that holds this file besides a check build, and the entry runs it only on a
 * preview's own address, where the saved progress is the preview's own.
 */
import type { ReminderChoice, ReminderPermission, Reminders } from '../core/controller';
import { NO_REMINDER } from '../core/web';
import type { CourseSpec } from '../engine';
import type { Finished } from '../lesson/next';
import { createDevTools } from './hook';

/**
 * Each link: its words, and the saved progress it sets up. One that `arrives` opens home as
 * the last lesson leaves it, playing what it did. One that `opens` a place opens that one
 * for the section the saved progress last finished, or the streak after its last lesson. A
 * link goes by its state's name, or by `word` where two share one.
 */
const TRIES: readonly { readonly label: string; readonly state: string; readonly word?: string; readonly arrives?: boolean; readonly opens?: 'songbook' | 'practice' | 'streak' | 'lesson' | 'about' | 'streak-page' | 'stats' | 'stats-first'; readonly reminder?: 'granted' | 'denied' }[] = [
  { label: 'First visit', state: 'fresh' },
  { label: 'First visit, three keys', state: 'first-tune' },
  { label: 'First visit, the card', state: 'first-card' },
  { label: 'Home after the first visit', state: 'warmed-up', word: 'first-home', arrives: true },
  { label: 'Home, Start', state: 'warmed-up' },
  { label: 'Home, Continue', state: 'lesson-3-next' },
  { label: 'Home, Resume', state: 'lesson-3-open' },
  { label: 'Home, Keep going', state: 'lesson-3-done' },
  { label: 'Streak page', state: 'lesson-3-done', word: 'streak-page', arrives: true, opens: 'streak' },
  { label: 'Stats page, then home', state: 'lesson-3-done', word: 'stats-home', opens: 'stats' },
  { label: 'Stats page, then the streak page', state: 'lesson-3-done', word: 'stats-streak', opens: 'stats-first' },
  { label: 'Review label', state: 'review-question', opens: 'lesson' },
  { label: "Yesterday's miss comes first", state: 'miss-comes-first', opens: 'lesson' },
  { label: 'Two keys', state: 'two-keys', opens: 'lesson' },
  { label: 'Review lesson next', state: 'review-lesson-next' },
  { label: 'Lesson 2, the 5 chord by ear', state: 'lesson-2-next' },
  { label: 'Lesson 4, the low note', state: 'lesson-4-next' },
  { label: 'Lesson 6, a change heard', state: 'lesson-6-next' },
  { label: 'Lesson 7, charts and tunes', state: 'lesson-7-next' },
  { label: 'Nothing left, the review', state: 'review-due' },
  { label: 'Before the checkpoint', state: 'checkpoint-next' },
  { label: 'Last question, 8 right', state: 'checkpoint-last' },
  { label: 'Last question, 2 misses', state: 'checkpoint-edge' },
  { label: 'Moving to section 2', state: 'section-done', arrives: true },
  { label: 'Section 2, partway', state: 'section-2-partway' },
  { label: 'Section 2, lesson 1, G by ear', state: 'section-2-lesson-1' },
  { label: 'Section 2, lesson 2, spell it in G', state: 'section-2-lesson-2' },
  { label: 'Section 2, lesson 3, move a chart', state: 'section-2-lesson-3' },
  { label: 'Section 2, lesson 4, name all four', state: 'section-2-lesson-4' },
  { label: 'Section 2, lesson 5, practice', state: 'section-2-lesson-5' },
  { label: 'Section 2, lesson 6, four chords in G', state: 'section-2-lesson-6' },
  { label: 'Section 2, lesson 7, a tune you earned', state: 'section-2-lesson-7' },
  { label: 'Section 2, before the checkpoint', state: 'section-2-checkpoint-next' },
  { label: 'Section 2, last question', state: 'section-2-last' },
  { label: 'Moving to section 3', state: 'section-2-done', arrives: true },
  { label: 'Section 3, lesson 1, the 6m chord', state: 'section-3-lesson-1' },
  { label: 'Section 3, lesson 2, 6m in G', state: 'section-3-lesson-2' },
  { label: 'Section 3, lesson 3, the common loops', state: 'section-3-lesson-3' },
  { label: 'Section 3, lesson 4, which is home', state: 'section-3-lesson-4' },
  { label: 'Section 3, lesson 5, practice', state: 'section-3-lesson-5' },
  { label: 'Section 3, lesson 6, loops in G', state: 'section-3-lesson-6' },
  { label: 'Section 3, lesson 7, 6m under a tune', state: 'section-3-lesson-7' },
  { label: 'Section 3, before the checkpoint', state: 'section-3-checkpoint-next' },
  { label: 'Section 3, last question', state: 'section-3-last' },
  { label: 'Moving to section 4', state: 'section-3-done', arrives: true },
  { label: 'Section 4, lesson 1, D by ear', state: 'section-4-lesson-1' },
  { label: 'Section 4, lesson 2, spell it in D', state: 'section-4-lesson-2' },
  { label: 'Section 4, lesson 3, charts in D', state: 'section-4-lesson-3' },
  { label: 'Section 4, lesson 4, loops in D', state: 'section-4-lesson-4' },
  { label: 'Section 4, lesson 5, practice', state: 'section-4-lesson-5' },
  { label: 'Section 4, lesson 6, three keys', state: 'section-4-lesson-6' },
  { label: 'Section 4, lesson 7, tunes in D', state: 'section-4-lesson-7' },
  { label: 'Section 4, before the checkpoint', state: 'section-4-checkpoint-next' },
  { label: 'Section 4, last question', state: 'section-4-last' },
  { label: 'Section 4, mastery test ready', state: 'section-4-test-ready', opens: 'songbook' },
  { label: 'A chord by sight, section 1', state: 'chord-by-sight', opens: 'lesson' },
  { label: 'A chord by sight, section 4', state: 'section-4-chord-by-sight', opens: 'lesson' },
  { label: 'Section 4, a missed loop comes back as another', state: 'section-4-loop-back', opens: 'lesson' },
  { label: 'Read a chart, move a chart', state: 'read-chart', opens: 'lesson' },
  { label: 'Four chords by ear', state: 'four-chords', opens: 'lesson' },
  { label: 'A missing chord, then four to name', state: 'heard-change', opens: 'lesson' },
  { label: 'Chord under a tune, which is home', state: 'tune-and-home', opens: 'lesson' },
  { label: 'Which ending is home', state: 'which-is-home', opens: 'lesson' },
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
  { label: 'Daily reminder, Allow', state: 'lesson-3-done', word: 'reminder', arrives: true, opens: 'streak', reminder: 'granted' },
  { label: "Daily reminder, Don't Allow", state: 'lesson-3-done', word: 'reminder-deny', arrives: true, opens: 'streak', reminder: 'denied' },
];

/** Where a try link keeps the app's reminder it stands in, for the tab. */
const REMINDER = 'ridgesong.preview.reminder';

interface StoodIn {
  readonly answer: 'granted' | 'denied';
  readonly permission: Exclude<ReminderPermission, 'unavailable'>;
  readonly choice: ReminderChoice;
}

/**
 * The app's daily reminder, stood in for on a preview after a try link asked for it: the
 * switch, the prompt answered the way the link said, and About's page. Nothing is sent.
 * `null` when no link asked.
 */
export function previewReminders(win: Window): Reminders | null {
  const read = (): StoodIn | null => {
    try {
      return JSON.parse(win.sessionStorage.getItem(REMINDER) ?? 'null') as StoodIn | null;
    } catch {
      return null;
    }
  };
  let kept = read();
  if (!kept) return null;
  const listeners = new Set<() => void>();
  const keep = (next: StoodIn) => {
    kept = next;
    win.sessionStorage.setItem(REMINDER, JSON.stringify(next));
    for (const changed of listeners) changed();
  };
  return {
    state: () => ({ permission: kept?.permission ?? 'not-asked', choice: kept?.choice ?? NO_REMINDER }),
    request: () => {
      if (kept && kept.permission === 'not-asked') keep({ ...kept, permission: kept.answer });
      return Promise.resolve(kept?.permission ?? 'denied');
    },
    save: (choice) => {
      if (kept) keep({ ...kept, choice });
      return Promise.resolve();
    },
    openSettings() {},
    subscribe: (changed) => {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
  };
}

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
    // A link for the reminder starts it never asked. Any other link leaves the site's, which has none.
    if (wanted.reminder) win.sessionStorage.setItem(REMINDER, JSON.stringify({ answer: wanted.reminder, permission: 'not-asked', choice: NO_REMINDER } satisfies StoodIn));
    else win.sessionStorage.removeItem(REMINDER);
    const events = await tools.seed(wanted.state);
    const ended = events.filter((event) => event.type === 'end').at(-1);
    // The section a place is opened for: the one whose checkpoint was passed last, or whose card was last tried or practiced. Lessons of the next section can come after either.
    const about = events.filter((event) => event.type === 'end' && (event.run.kind === 'test' || event.run.kind === 'practice' || (event.run.kind === 'checkpoint' && event.result === 'passed'))).at(-1);
    if (wanted.arrives && ended) note = { run: ended.run.id, firstToday: true };
    const to = (name: string, place: Readonly<Record<string, string>>) => `#/${name}?${new URLSearchParams(place).toString()}`;
    // A checkpoint or a test left open is where the app opens.
    const run = events.filter((event) => event.type === 'start').at(-1)?.run;
    const left = run && !events.some((event) => event.type === 'end' && event.run.id === run.id);
    if (left && run.kind === 'checkpoint') hash = to('lesson', { lesson: run.lesson, run: run.id, section: run.section });
    if (left && run.kind === 'lesson' && wanted.opens === 'lesson') hash = to('lesson', { lesson: run.lesson, run: run.id, section: run.section });
    if (left && run.kind === 'test') hash = to('test', { run: run.id, section: run.section });
    // The stats page after the last lesson, which plays: Continue goes home, or to the streak page as after the day's first lesson.
    if ((wanted.opens === 'stats' || wanted.opens === 'stats-first') && ended) {
      const first = wanted.opens === 'stats-first';
      note = { run: ended.run.id, firstToday: first };
      hash = to('lesson-end', first ? { day: 'first', run: ended.run.id } : { run: ended.run.id });
    } else if (wanted.opens === 'streak' && ended) hash = to('lesson-end', { day: 'first', page: 'streak', run: ended.run.id });
    else if (wanted.opens === 'about') hash = '#/about';
    else if (wanted.opens === 'streak-page') hash = '#/streak';
    else if (wanted.opens && wanted.opens !== 'lesson' && about && 'section' in about.run) hash = to(wanted.opens, { section: about.run.section });
  }
  win.history.replaceState(null, '', `${win.location.pathname}${rest ? `?${rest}` : ''}${hash}`);
  return note;
}
