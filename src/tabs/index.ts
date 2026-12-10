/**
 * What home, the course, and the songbook have in common: the row across the top with the
 * streak, the tab bar, the first visit that comes before all three, and looking again when
 * what is saved or the date may have changed.
 */
import type { Ctx, Dispose, Route } from '../core/controller';
import type { CourseSpec } from '../engine/course';
import { firstVisitOver } from '../progress/path';
import { streakOn } from '../progress/streak';
import { ICONS, tabbar } from '../shell/parts';
import type { TabKey } from '../shell/parts';
import type { AppRoute } from '../shell/routes';

/** How often a screen looks at the date, in ms, so one left open past midnight turns over. */
const LOOK = 30_000;

type TabCtx = Ctx<Route, AppRoute>;

export interface Streak {
  readonly count: number;
  readonly todayDone: boolean;
}

/** Sends a learner who has finished nothing to the first visit, and says whether it did. */
export function toFirstVisit(ctx: TabCtx, course: CourseSpec): boolean {
  if (!course.warmup || firstVisitOver(ctx.store.events(course.id))) return false;
  ctx.nav.go({ name: 'first' }, { replace: true });
  return true;
}

export function streakNow(ctx: TabCtx, course: CourseSpec): Streak {
  const { current, todayDone } = streakOn(ctx.store.events(course.id), ctx.store.today());
  return { count: current, todayDone };
}

/** The row across the top: the screen's name at the left, in markup, and the streak at the right. */
export const topRow = (name: string): string =>
  `<header class="hdr60"><div class="bar60">${name}<div class="right60"><button type="button" class="chip" id="streak"></button></div></div></header>`;

/** Draws the streak in the top row. `ahead` draws it as it was before today's lesson, for home to light. */
export function drawStreak(el: HTMLElement, { count, todayDone }: Streak, ahead = false): void {
  const chip = el.querySelector<HTMLElement>('#streak');
  if (!chip) return;
  chip.className = `chip${todayDone && !ahead ? ' on' : ''}`;
  chip.setAttribute('aria-label', `${count} day streak, ${todayDone ? 'today done' : 'today to go'}. Open streak`);
  chip.innerHTML = `${ICONS.streak}<span class="n">${ahead ? count - 1 : count}</span>`;
}

/** Puts the tab bar at the end of the screen. */
export function addTabs(el: HTMLElement, ctx: TabCtx, here: TabKey): void {
  el.append(tabbar(el.ownerDocument, here, (tab) => ctx.nav.href({ name: tab })));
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
