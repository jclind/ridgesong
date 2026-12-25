/**
 * The pages after a lesson. For the checkpoint that won the course's first card, they open
 * with the page about its mastery test: the card, plain, with a window onto its gold face
 * crossing it. Then the stats: the XP the lesson earned, added up as a ledger whose amounts
 * fly into the score on C, G, and the C above (`tally.ts`). Then, for the lesson that gave its day a lesson, the streak: the icon's three keys
 * press, it jumps on the chord and notes come out from behind it, the count rolls in, the
 * week arrives, and today's key fills. Continue takes those notes home. Into the streak
 * page, the stats page's notes swirl round the score and bring in its keys.
 * A failed checkpoint comes here for the streak alone, on its way home.
 *
 * A learner with no account is offered one on the way: a page of its own after the page
 * about the mastery test, and after any other lesson a row over the stats page's Continue
 * (`offer.ts`).
 *
 * A page plays only when the page before it sent the learner here. Reloaded, or come back
 * to, it is drawn the way it ends, with no motion and no sound, and Continue goes on from
 * there. So nothing is lost and nothing plays twice.
 */
import { FOIL, cardFace } from '../cards/face';
import { opensOn, tellsOfTest } from '../cards/opens';
import { sectionFace } from '../cards/section';
import type { Ctx, Dispose, Mount } from '../core/controller';
import { daysBetween } from '../core/day';
import type { Handoff } from '../core/handoff';
import type { CourseSpec, SectionSpec } from '../engine/course';
import type { Finished } from '../lesson/next';
import { savedOf } from '../offer/saved';
import { offersAccount } from '../offer/words';
import type { Place } from '../offer/words';
import { testWaits } from '../progress/mastery';
import { firstDay, streakOn } from '../progress/streak';
import { runXp } from '../progress/xp';
import type { XpPart } from '../progress/xp';
import { landsAfter, notesHome, notesToKeys } from '../shell/move';
import { esc, pill, stillness } from '../shell/parts';
import { HOME } from '../shell/routes';
import type { AppRoute, LessonEndRoute } from '../shell/routes';
import { octave } from '../streak/octave';
import { weekSaid, weekday, weeksTo } from '../streak/weeks';
import { NOTES, NOTE_COUNT } from './notes';
import { keepMarkup, offerPage } from './offer';
import { offerReminder } from './remind';
import { statsOf, testEnd } from './stats';
import { tallyPage } from './tally';
import type { LessonStats } from './stats';

export interface LessonEndOptions {
  readonly course: CourseSpec;
  readonly finished: Handoff<Finished>;
  /** Where progress is kept: a browser's storage, or the app on an iPhone. Left out, a browser. */
  readonly place?: Place;
}

// All in seconds from the page's arrival.
/** The page about the mastery test: when its card and its sentence arrive, when the window first crosses the card, and when Continue comes. */
const CARD = 0.15;
const SAYS = 0.5;
const CROSSES = 1.1;
const TEST_GO = 2.3;
const TEST_SAYS = 'Pass the test and this card turns gold.';
/** When the streak's build starts, and how long it lasts. The chord lands where it ends. */
const BUILD = 0.55;
const LASTS = 1;
const LAND = BUILD + LASTS;
const COUNT = LAND + 0.12;
const WEEK = LAND + 1;
const TODAY = LAND + 1.5;
const STREAK_GO = LAND + 1.8;
/** The icon starts to float once Continue has faded in, which is the last thing to move. */
const FLOAT = STREAK_GO + 0.3;
/** Continue is never in reach sooner than this, so a double tap can't skip a page. */
const SOONEST = 0.45;
/** Most of Continue's fade. It takes a tap once it can be seen. */
const FADE = 0.2;
/** How long a page takes to leave. */
const LEAVE = 0.17;

const ICON = '<svg class="bigkeys" viewBox="0 0 25 24" width="150" height="144" aria-hidden="true"><rect class="w" x="1" y="1" width="7.6" height="22" rx="1.6"/><rect class="w" x="8.6" y="1" width="7.6" height="22" rx="1.6"/><rect class="w" x="16.2" y="1" width="7.6" height="22" rx="1.6"/><rect class="b" x="5.8" y="1" width="5.6" height="13" rx="1.1"/><rect class="b" x="13.4" y="1" width="5.6" height="13" rx="1.1"/></svg>';

export function lessonEndMount({ course, finished, place = 'browser' }: LessonEndOptions): Mount<LessonEndRoute, AppRoute> {
  return (el, ctx): Dispose => {
    const params = ctx.route.params ?? {};
    const run = params.run ?? '';
    const note = finished.take();
    const events = ctx.store.events(course.id);
    const firstToday = params.day === 'first';
    const streak = firstToday && params.page === 'streak';
    // A mastery test has no stats, only the streak page when it gave its day a lesson.
    const stats = statsOf(events, run) ?? (streak ? testEnd(events, run) : null);
    // No such lesson, or one from long enough ago that its streak may be over: home says how things stand.
    if (!stats || daysBetween(stats.day, ctx.store.today()) > 1) {
      ctx.nav.go(HOME, { replace: true });
      return () => {};
    }
    // A failed checkpoint has no numbers to show.
    if (!stats.passed && !streak) {
      ctx.nav.go(HOME, { replace: true });
      return () => {};
    }
    /** Goes on to `to`. With `flown`, the streak's notes are on their way there too. */
    const go = (to: AppRoute, flown = false) => () => {
      finished.leave({ run, firstToday, ...(flown ? { lands: landsAfter(NOTE_COUNT) } : {}) });
      ctx.nav.go(to, { replace: true });
    };
    const toStats: AppRoute = { name: 'lesson-end', params: firstToday ? { run, day: 'first' } : { run } };
    const section = params.page === 'test' ? course.sections.find((item) => item.id === stats.section) : undefined;
    const waits = section && tellsOfTest(course, section) ? testWaits(events, section, ctx.store.today()) : 0;
    // Asked for by an address, for a card that has no such page or a test that has opened since: the stats, which play if this page would have.
    if (params.page === 'test' && waits === 0) {
      if (note) finished.leave(note);
      ctx.nav.go(toStats, { replace: true });
      return () => {};
    }
    const offering = offersAccount(ctx.account.state());
    const toOffer: AppRoute = { name: 'lesson-end', params: { run, ...(firstToday ? { day: 'first' as const } : {}), page: 'offer' } };
    if (params.page === 'offer') {
      // Signed in since, or a build with no accounts: there is nothing to offer, and the stats play if this page would have.
      if (!offering) {
        if (note) finished.leave(note);
        ctx.nav.go(toStats, { replace: true });
        return () => {};
      }
      // Sent here by the page before, it sends the stats page on the same way, and that page plays. Opened from the stats page, it goes back to one that is drawn as it ended.
      offerPage(el, ctx, course, note?.run === run ? go(toStats) : () => ctx.nav.go(toStats, { replace: true }));
      return () => {};
    }
    const page = pageIn(el, ctx, note?.run === run);
    if (section) testPage(page, ctx, section, opensOn(ctx.store.today(), waits), go(offering ? toOffer : toStats));
    else if (streak) streakPage(page, ctx, course, stats, go(HOME), (keys, notes) => notesHome(el, ctx.clock, keys, notes, go(HOME, true)));
    else statsPage(el, page, ctx, course, stats, run, firstToday, go, offering ? { place, to: toOffer } : null);
    return () => {};
  };
}

type Context = Ctx<LessonEndRoute, AppRoute>;

export interface Page {
  /** True when the page plays. False when it is drawn the way it ends. */
  readonly plays: boolean;
  /** Seconds a picture waits for its sound to reach the ear. */
  readonly late: number;
  /**
   * Draws the page and returns it. `goAt` is when Continue arrives, in seconds, and `next` is where it goes.
   * A page with its own way out gives `leaves`, which plays it and returns true, or returns false for the usual one.
   */
  show(inside: string, className: string, goAt: number, next: () => void, leaves?: (page: HTMLElement) => boolean): HTMLElement;
  /** Runs `run` at `seconds` from the page's arrival. */
  at(seconds: number, run: () => void): void;
}

/** A page that flows in a piece at a time, with Continue coming last in its own fixed place. */
function pageIn(el: HTMLElement, ctx: Context, plays: boolean): Page {
  const doc = el.ownerDocument;
  const still = stillness(doc);
  const at = (seconds: number, run: () => void) => void ctx.clock.after(seconds * 1000, run);
  return {
    plays,
    late: plays ? ctx.sound.latency() : 0,
    at,
    show(inside, className, goAt, next, leaves) {
      const page = doc.createElement('div');
      page.className = `ld ld22 ${className}${plays ? '' : ' settled'}`;
      page.innerHTML = inside;
      const bar = doc.createElement('div');
      bar.className = `go12 late${plays ? '' : ' ready settled'}`;
      bar.style.setProperty('--d', `${goAt}s`);
      const button = pill(doc, { label: 'Continue', wide: true, id: 'ldgo' });
      bar.append(button);
      el.replaceChildren(page, bar);
      if (plays) {
        // Out of reach until it can be seen: a button nobody can see shouldn't take a tap or the Enter key.
        bar.inert = true;
        at(Math.max(SOONEST, goAt), () => bar.classList.add('ready'));
        at(Math.max(SOONEST, goAt) + (still() ? 0 : FADE), () => (bar.inert = false));
      }
      let leaving = false;
      button.addEventListener('click', () => {
        if (leaving) return;
        leaving = true;
        // Started here, inside the tap, so the next page's sound plays even after a reload. Safari starts sound nowhere else.
        ctx.sound.wake();
        ctx.sound.hush();
        ctx.haptics.stop();
        if (still()) return next();
        if (leaves?.(page)) return;
        page.classList.add('out');
        bar.classList.add('out');
        at(LEAVE, next);
      }, { signal: ctx.signal });
      return page;
    },
  };
}

/** What a mastery test is, said once: the day it opens, the card it is for, and a look at what passing does to it. */
function testPage(page: Page, ctx: Context, section: SectionSpec, opens: string, next: () => void): void {
  const face = cardFace(sectionFace(section, false));
  const card = (foil: string) => `<div class="songcard14 v27 v34 turned40 card47${foil}"><div class="act34"><div class="tilt34"><div class="flip">${face}</div></div></div></div>`;
  const heading = `Mastery test opens ${opens}`;
  // The gold face lies over the plain one and shows only through a window that crosses it, so the card is never seen whole in gold.
  const inside = `<h1 class="prompt first flow" style="--d:0s">${esc(heading)}</h1>
    <div class="hint92 flow" style="--d:${CARD}s;--g:${CROSSES + page.late}s">${card('')}<div class="over92" aria-hidden="true">${card(` ${FOIL.join(' ')}`)}</div></div>
    <p class="say92 flow" style="--d:${SAYS}s">${TEST_SAYS}</p>`;
  page.show(inside, 'told92', TEST_GO, next);
  if (page.plays) ctx.live.say(`${heading}. ${TEST_SAYS}`);
}

/** What each part of the XP says on its row. */
const rowLabel = (part: XpPart, heading: string, stats: LessonStats): string => (part.kind === 'done' ? heading : part.kind === 'right' ? `${stats.right} of ${stats.total} right first try` : 'No misses');

/** The XP the lesson earned, added up on the page. Continue takes the score and its notes home, or brings the streak page's keys in with them. */
function statsPage(el: HTMLElement, page: Page, ctx: Context, course: CourseSpec, stats: LessonStats, run: string, toStreak: boolean, go: (to: AppRoute, flown?: boolean) => () => void, offer: { readonly place: Place; readonly to: AppRoute } | null): void {
  const events = ctx.store.events(course.id);
  const review = stats.section === null;
  const section = review ? course.sections.at(-1) : course.sections.find((item) => item.id === stats.section);
  // A practice lesson goes by its section's tune, and a review by the sections it is about.
  const practice = !review && stats.lesson === null;
  const all = course.sections.length > 1 ? `Sections 1 ${course.sections.length === 2 ? 'and' : 'to'} ${course.sections.length}` : section?.title;
  const title = (review ? all : practice ? section?.tune.title : section?.lessons.find((item) => item.id === stats.lesson)?.title) ?? '';
  const xp = runXp(events, run);
  const heading = xp?.kind === 'checkpoint' ? 'Checkpoint passed' : review ? 'Review done' : practice ? 'Practice done' : 'Lesson done';
  const rows = (xp?.parts ?? []).map((part) => ({ label: rowLabel(part, heading, stats), part }));
  const onward: AppRoute = toStreak ? { name: 'lesson-end', params: { run, day: 'first', page: 'streak' } } : HOME;
  tallyPage(page, ctx, title, rows, go(onward), (lift, notes) => (toStreak ? notesToKeys(el, ctx.clock, lift, notes, go(onward)) : notesHome(el, ctx.clock, lift, notes, go(HOME, true))));
  // The checkpoint that won the first section's card has just shown the whole page, so its stats say nothing more.
  const shown = xp?.kind === 'checkpoint' && section !== undefined && tellsOfTest(course, section);
  if (!offer || shown) return;
  const bar = el.querySelector('.go12');
  bar?.insertAdjacentHTML('afterbegin', keepMarkup(savedOf(ctx, course), offer.place, ctx.nav.href(offer.to)));
  // The page takes this one's place, so Not now comes back to the stats as they ended and Back skips both.
  bar?.querySelector('#keep')?.addEventListener('click', (event) => {
    event.preventDefault();
    ctx.nav.go(offer.to, { replace: true });
  }, { signal: ctx.signal });
}

function streakPage(page: Page, ctx: Context, course: CourseSpec, stats: LessonStats, next: () => void, fly: (keys: Element, notes: readonly HTMLElement[]) => boolean): void {
  const events = ctx.store.events(course.id);
  // The day the lesson was finished on, which may be yesterday by now.
  const { day } = stats;
  const { current: count } = streakOn(events, day);
  const week = weeksTo(events, day, 1)[0] ?? [];
  const dot = weekday(day);
  // The first visit lit two of the three keys, and this is the lesson that lights the last.
  const begun = course.warmup !== undefined && firstDay(events, day);
  // The week arrives with today still to fill.
  const arrives = week.map((mark, i) => (i === dot && page.plays ? 'today' : mark));
  const el = page.show(
    `<div class="bigwrap flow" style="--d:0s"><i class="ring25"></i>${NOTES}${ICON}</div>
    <h1 class="count col wait22"><span class="sr">${count} day streak</span><span class="roll" aria-hidden="true"><b>&nbsp;</b><b>${count}</b></span><span aria-hidden="true">day streak</span></h1>
    <div class="wait22"><svg class="ldweek" viewBox="0 0 352 84" role="img" aria-label="${weekSaid(week, 0, dot + 1)}">${octave(arrives, { letters: true, today: dot })}</svg></div>`,
    'keys22 staged22 spring25 r26',
    STREAK_GO,
    next,
    (shown) => {
      const icon = shown.querySelector('.bigkeys');
      return icon !== null && fly(icon, [...shown.querySelectorAll<HTMLElement>('.notes93 .n')]);
    },
  );
  // In the app, the first streak page offers the daily reminder over Continue.
  offerReminder(el.nextElementSibling, ctx, events);
  const keys = [...el.querySelectorAll('.bigkeys .w')];
  const add = (selector: string, ...names: string[]) => el.querySelector(selector)?.classList.add(...names);
  const wrap = el.querySelector<HTMLElement>('.bigwrap');
  if (begun && page.plays) add('.bigkeys', 'begun63');
  if (!page.plays || !wrap) {
    for (const key of keys) key.classList.add('down');
    for (const box of el.querySelectorAll('.wait22')) box.classList.add('in');
    add('.bigkeys', 'lit');
    add('.roll', 'on');
    return;
  }
  ctx.sound.cues.streak(BUILD);
  // One pattern for the whole page, hit and all, asked for with the sound so both count from this moment.
  ctx.haptics.play('streak', { B: BUILD, D: LASTS, L: LAND, today: TODAY, week: WEEK });
  const at = (seconds: number, run: () => void) => page.at(seconds + page.late, run);
  keys.forEach((key, i) => at(BUILD + (LASTS * i) / 3, () => {
    key.classList.add('down');
    wrap.dataset['step'] = String(i + 1);
  }));
  at(LAND, () => {
    delete wrap.dataset['step'];
    wrap.classList.add('launch', 'pop');
    add('.bigkeys', 'lit');
  });
  at(COUNT, () => {
    add('.count', 'in');
    add('.roll', 'on');
    ctx.live.say(`${count} day streak`);
  });
  at(WEEK, () => add('div.wait22', 'in'));
  at(TODAY, () => el.querySelectorAll('.ldweek rect')[dot]?.classList.add('pressed'));
  at(FLOAT, () => wrap.classList.add('floats'));
  // Hidden, it holds where it is.
  const doc = el.ownerDocument;
  const hold = () => wrap.classList.toggle('held', doc.hidden);
  doc.addEventListener('visibilitychange', hold, { signal: ctx.signal });
  hold();
}
