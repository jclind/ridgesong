/**
 * The offer of an account, after a lesson, to a learner who has none. The whole page comes
 * once by itself, after the card of the course's first section is won, and shows that card.
 * After any other lesson it is one row over the stats page's Continue, which opens the page.
 * Neither is a wall: Not now is always there, and Continue stays the way on.
 */
import { cardRidge } from '../cards/ridge';
import { ridgeNotes } from '../cards/tune';
import type { Ctx } from '../core/controller';
import type { ProgressEvent } from '../core/events';
import type { CourseSpec } from '../engine/course';
import { stopNotes } from '../home/ridge';
import { sectionNow } from '../lesson/next';
import { appleButton, watchApple } from '../offer/apple';
import { count, savedOf } from '../offer/saved';
import type { Saved } from '../offer/saved';
import { countedLine, offerWords, offersAccount, pushHead } from '../offer/words';
import type { Place } from '../offer/words';
import { lessonsDone } from '../progress/path';
import { esc } from '../shell/parts';
import { earnedSlots } from '../songbook/slots';

const CHEVRON = '<svg class="go79" width="8" height="14" viewBox="0 0 8 14" aria-hidden="true"><path d="M1 1l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SIZE = { width: 310, height: 96 } as const;

/** What the page shows of what there is to lose: the newest card the learner has, or with none, the section they are in as far as they have come. */
export function keptCard(ctx: Pick<Ctx, 'store'>, course: CourseSpec): string {
  const events = ctx.store.events(course.id);
  const earned = earnedSlots(ctx.store, course, ctx.store.today());
  const card = earned.filter((slot) => slot.course === course.id).at(-1) ?? earned.at(-1);
  // A card is named only once it is earned, and this one is.
  if (card) return `<div class="card99" role="img" aria-label="Your card: ${esc(card.title)}"><small>Key of ${esc(card.key)}</small><h2>${esc(card.title)}</h2>${cardRidge(ridgeNotes(card), SIZE)}</div>`;
  const section = sectionNow(events, course);
  const done = lessonsDone(events, section).size;
  const said = `${done} of ${count(section.lessons.length, 'lesson')}`;
  return `<div class="card99" role="img" aria-label="Section ${course.sections.indexOf(section) + 1}: ${said} done"><small>Section ${course.sections.indexOf(section) + 1}</small><h2>${said}</h2>${cardRidge(stopNotes(section), { ...SIZE, state: done })}</div>`;
}

/** The page, as markup. `busy` is a sign-in under way, and `said` what the last one said went wrong. Not now takes a tap all the while: a sign-in that hangs is no wall. */
export function offerMarkup(card: string, saved: Pick<Saved, 'cards'>, busy = false, said: string | null = null): string {
  const { head, line } = offerWords(saved);
  return `<div class="won99">${card}<h1>${esc(head)}</h1><p>${esc(line)}</p><div class="two99">${appleButton(busy)}<button type="button" class="plain99" id="notnow">Not now</button></div>${said ? `<p class="said79 bad" id="said">${esc(said)}</p>` : ''}</div>`;
}

/**
 * True for the run that won a section's card: its checkpoint's first pass. A checkpoint
 * passed again wins nothing, and the page that follows the win does not follow it.
 */
export const wonCardWith = (events: readonly ProgressEvent[], section: string, run: string): boolean =>
  events.find((event) => event.type === 'end' && event.run.kind === 'checkpoint' && event.run.section === section && event.result === 'passed')?.run.id === run;

/**
 * Draws the page in `el`. `next` goes on, once: after Not now, after a sign-in that went
 * through, and when somebody signs in from another tab while the page is up. Returns a
 * function that stops it following the account.
 */
export function offerPage(el: HTMLElement, ctx: Ctx, course: CourseSpec, next: () => void): () => void {
  const card = keptCard(ctx, course);
  const saved = savedOf(ctx, course);
  let said: string | null = null;
  let gone = false;
  const onward = () => {
    if (gone) return;
    gone = true;
    next();
  };
  const draw = (busy: boolean) => {
    el.innerHTML = offerMarkup(card, saved, busy || ctx.account.state().status === 'signing-in', said);
  };
  draw(false);
  ctx.live.say(`${offerWords(saved).head}. ${offerWords(saved).line}`);
  /** True while this page's own tap is signing in. Any other sign-in under way is somebody else's, and the page follows the account for it. */
  let tapped = false;
  watchApple(el, ctx, (busy) => {
    tapped = busy;
    if (busy) said = null;
    draw(busy);
  }, (result, why) => {
    said = why;
    if (result.ok) return onward();
    draw(false);
    el.querySelector<HTMLElement>('#apple')?.focus({ preventScroll: true });
  });
  el.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('#notnow')) onward();
  }, { signal: ctx.signal });
  // Signed in from another tab: there is nothing left to offer.
  return ctx.account.subscribe(() => {
    if (!offersAccount(ctx.account.state())) return onward();
    // A sign-in started somewhere else has ended, or started: the button says how things stand.
    if (!tapped && !gone) draw(false);
  });
}

/**
 * Keeps the row over Continue in `bar` while a learner is offered an account, and takes it
 * away when they have one, whichever tab they signed in from. Returns a function that stops it.
 */
export function keepRow(bar: Element | null, ctx: Ctx, course: CourseSpec, place: Place, href: string, open: () => void): () => void {
  if (!bar) return () => {};
  const follow = () => {
    const row = bar.querySelector('#keep');
    const wanted = offersAccount(ctx.account.state());
    if (row && !wanted) row.remove();
    if (!row && wanted) bar.insertAdjacentHTML('afterbegin', keepMarkup(savedOf(ctx, course), place, href));
  };
  follow();
  // The page takes this one's place, so Not now comes back to the stats as they ended and Back skips both.
  bar.addEventListener('click', (event) => {
    if (!(event.target instanceof Element) || !event.target.closest('#keep')) return;
    event.preventDefault();
    open();
  }, { signal: ctx.signal });
  return ctx.account.subscribe(follow);
}

/** The row over Continue: what an account would save, in the learner's own numbers, and the way to the page. */
export const keepMarkup = (saved: Pick<Saved, 'lessons' | 'streak'>, place: Place, href: string): string =>
  `<a class="keep99" id="keep" href="${esc(href)}"><span><b>${esc(pushHead(saved))}</b><small>${esc(countedLine(saved, place))}</small></span>${CHEVRON}</a>`;
