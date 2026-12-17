/**
 * What home, the course, and the songbook have in common: the row across the top with the
 * streak, the tab bar, the first visit that comes before all three, and looking again when
 * what is saved or the date may have changed.
 */
import type { Ctx, Dispose, Route } from '../core/controller';
import type { CourseSpec } from '../engine/course';
import { testFree } from '../progress/mastery';
import { firstVisitOver, lessonsDone } from '../progress/path';
import { firstDay, streakOn } from '../progress/streak';
import { ICONS, tabbar } from '../shell/parts';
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

/** Sends a learner who has finished nothing to the first visit, and says whether it did. */
export function toFirstVisit(ctx: TabCtx, course: CourseSpec): boolean {
  if (!course.warmup || firstVisitOver(ctx.store.events(course.id))) return false;
  ctx.nav.go({ name: 'first' }, { replace: true });
  return true;
}

export function streakNow(ctx: TabCtx, course: CourseSpec): Streak {
  const [events, today] = [ctx.store.events(course.id), ctx.store.today()];
  const { current, todayDone } = streakOn(events, today);
  return { count: current, todayDone, headStart: course.warmup !== undefined && firstDay(events, today) };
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
  const [events, today] = [ctx.store.events(course.id), ctx.store.today()];
  return course.sections.some((section) => lessonsDone(events, section).size === section.lessons.length && testFree(events, section, today));
}

/** Puts the tab bar at the end of the screen. The Songbook tab wears the test button's star while a mastery test is there to take, which nothing else outside the songbook says. */
export function addTabs(el: HTMLElement, ctx: TabCtx, here: TabKey, course: CourseSpec): void {
  const bar = tabbar(el.ownerDocument, here, (tab) => ctx.nav.href({ name: tab }));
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
  return ctx.store.subscribe(refresh);
}
