/**
 * The dev door to the pages after a lesson. Each plays only when the page before it sent
 * the learner there, so an address alone can't show one playing. This takes the last lesson
 * in saved progress, hands over the note the lesson would have, and goes.
 *
 *   ridgesongFinish('stats')          the stats, then the streak, then home
 *   ridgesongFinish('streak')
 *   ridgesongFinish('offer')          the offer of an account, then the stats, in a build with accounts and nobody signed in
 *   ridgesongFinish('home', false)    home after a lesson that wasn't its day's first
 */
import type { Navigation } from '../core/controller';
import type { Handoff } from '../core/handoff';
import type { CourseId, Store } from '../core/storage';
import type { Finished } from '../lesson/next';
import { HOME } from '../shell/routes';
import type { AppRoute } from '../shell/routes';

export type FinishPage = 'stats' | 'streak' | 'offer' | 'home';

declare global {
  interface Window {
    ridgesongFinish?: (page: FinishPage, firstToday?: boolean) => void;
  }
}

export function installFinish(win: Window, store: Pick<Store, 'events'>, course: CourseId, finished: Handoff<Finished>, nav: Pick<Navigation<AppRoute>, 'go'>): void {
  win.ridgesongFinish = (page, firstToday = true) => {
    const run = store.events(course).filter((event) => event.type === 'end' && (event.run.kind === 'lesson' || event.run.kind === 'checkpoint')).at(-1)?.run.id;
    if (run === undefined) throw new Error('no lesson is done');
    const params = { run, ...(firstToday ? { day: 'first' } : {}), ...(page === 'streak' || page === 'offer' ? { page } : {}) };
    const route: AppRoute = page === 'home' ? HOME : { name: 'lesson-end', params };
    finished.leave({ run, firstToday });
    nav.go(route);
  };
}
