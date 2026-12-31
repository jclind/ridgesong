/**
 * What home, the course, the songbook, and You have in common: the row across the top with
 * the streak, the tab bar, the first visit that comes before all four, and looking again
 * when what is saved or the date may have changed.
 */
import type { AccountState } from '../core/account';
import type { Ctx, Dispose, Route } from '../core/controller';
import { coursesOf, everyEvent, hasFirstVisit } from '../engine/course';
import type { CourseSpec } from '../engine/course';
import { testFree } from '../progress/mastery';
import { firstVisitOver, lessonsDone } from '../progress/path';
import { firstDay, streakOn } from '../progress/streak';
import { ICONS, TAB_DOT, tabbar } from '../shell/parts';
import type { TabKey } from '../shell/parts';
import type { AppRoute } from '../shell/routes';

/** How often a screen looks at the date, in ms, so one left open past midnight turns over. */
const LOOK = 30_000;

type TabCtx = Ctx<Route, AppRoute>;

export interface Streak {
  readonly count: number;
  readonly todayDone: boolean;
  /** True until a learner who has had the first visit finishes a first lesson, and for that day. The visit lights two of the streak's three keys, and that lesson lights the last. */
  readonly headStart: boolean;
}

/** Sends a learner who has finished nothing, in any course, to the first visit, and says whether it did. */
export function toFirstVisit(ctx: TabCtx, course: CourseSpec): boolean {
  if (!course.warmup || firstVisitOver(everyEvent(ctx.store, course))) return false;
  ctx.nav.go({ name: 'first' }, { replace: true });
  return true;
}

/** The learner's one streak, which a lesson in any course keeps. */
export function streakNow(ctx: TabCtx, course: CourseSpec): Streak {
  const [events, today] = [everyEvent(ctx.store, course), ctx.store.today()];
  const { current, todayDone } = streakOn(events, today);
  return { count: current, todayDone, headStart: hasFirstVisit(course) && firstDay(events, today) };
}

/** The row across the top: the screen's name at the left, in markup, and the streak at the right. */
export const topRow = (name: string): string =>
  `<header class="hdr60"><div class="bar60">${name}<div class="right60"><button type="button" class="chip" id="streak"></button></div></div></header>`;

/** Draws the streak in the top row. `ahead` draws it as it was before today's lesson, for home to light. */
export function drawStreak(el: HTMLElement, { count, todayDone, headStart }: Streak, ahead = false): void {
  const chip = el.querySelector<HTMLElement>('#streak');
  if (!chip) return;
  chip.className = `chip${todayDone && !ahead ? ' on' : headStart ? ' begun63' : ''}`;
  chip.setAttribute('aria-label', `${count} day streak, ${todayDone ? 'today done' : headStart ? 'one lesson starts it' : 'today to go'}. Open streak`);
  chip.innerHTML = `${ICONS.streak}<span class="n">${ahead ? count - 1 : count}</span>`;
}

/** The test button's star, small, for the Songbook tab. */
const STAR = '<svg class="star92" width="14" height="14" viewBox="0 0 22 22" aria-hidden="true"><path d="M11 2.2l2.7 5.5 6 .9-4.35 4.25 1 6L11 16l-5.35 2.85 1-6L2.3 8.6l6-.9z"/></svg>';

/** True while a card in the songbook has a try at its mastery test to take today. */
export function testWaiting(ctx: TabCtx, course: CourseSpec): boolean {
  const today = ctx.store.today();
  return coursesOf(course).some(({ id, sections }) => {
    const events = ctx.store.events(id);
    return sections.some((section) => lessonsDone(events, section).size === section.lessons.length && testFree(events, section, today));
  });
}

/**
 * What the You tab's dot stands for, or nothing when it wears none. It wears one while the
 * device's progress is in no account, while a save to the account has kept going wrong, and
 * after a delete that stopped partway: the things the You page has for a learner to see to. A build with no accounts has neither.
 */
export function youSays(state: AccountState): string {
  if (state.status === 'signed-out' || state.status === 'signing-in') return 'No account yet';
  if (state.status !== 'signed-in') return '';
  if (state.sync === 'asking') return 'A question about your account';
  if (state.sync === 'leaving') return "Deleting your account didn't finish";
  return state.lasting ? 'A problem with your account' : '';
}

/**
 * Puts the tab bar at the end of the screen. The Songbook tab wears the test button's star while a mastery test is there to take, which nothing else outside the songbook says.
 * The You tab wears a dot for what `youSays` says.
 */
export function addTabs(el: HTMLElement, ctx: TabCtx, here: TabKey, course: CourseSpec): void {
  const bar = tabbar(el.ownerDocument, here, (tab) => ctx.nav.href({ name: tab }), youSays(ctx.account.state()));
  if (testWaiting(ctx, course)) bar.querySelector('#tab-songbook')?.insertAdjacentHTML('beforeend', `${STAR}<span class="sr">, a mastery test is open</span>`);
  el.append(bar);
}

/** Redraws the screen with `paint`, and keeps the keyboard's place on the control it was on. */
export function keepFocus(el: HTMLElement, paint: () => void): void {
  const active = el.ownerDocument.activeElement;
  const id = active && active !== el && el.contains(active) ? active.id : '';
  paint();
  if (id) el.querySelector<HTMLElement>(`[id="${id}"]`)?.focus({ preventScroll: true });
}

/** Opens the streak page from the chip, and calls `refresh` whenever what is saved or the date may have changed. */
export function watchTab(el: HTMLElement, ctx: TabCtx, refresh: () => void): Dispose {
  el.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('#streak')) ctx.nav.go({ name: 'streak' });
  }, { signal: ctx.signal });
  ctx.clock.every(LOOK, refresh);
  el.ownerDocument.addEventListener('visibilitychange', refresh, { signal: ctx.signal });
  // The You tab's dot follows the account, on the bar as it stands: a screen is not drawn again for it.
  const stopAccount = ctx.account.subscribe(() => {
    const tab = el.querySelector('#tab-you');
    if (!tab) return;
    const says = youSays(ctx.account.state());
    tab.querySelector('.dot99')?.remove();
    if (says) {
      tab.setAttribute('aria-label', `You. ${says}`);
      tab.insertAdjacentHTML('beforeend', TAB_DOT);
    } else tab.removeAttribute('aria-label');
  });
  const stopStore = ctx.store.subscribe(refresh);
  return () => {
    stopAccount();
    stopStore();
  };
}
