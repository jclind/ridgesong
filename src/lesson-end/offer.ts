/**
 * The offer of an account, after a lesson, to a learner who has none. The whole page comes
 * once by itself, after the card of the course's first section is won, and shows that card.
 * After any other lesson it is one row over the stats page's Continue, which opens the page.
 * Neither is a wall: Not now is always there, and Continue stays the way on.
 */
import { cardRidge } from '../cards/ridge';
import { ridgeNotes } from '../cards/tune';
import type { Ctx } from '../core/controller';
import type { CourseSpec } from '../engine/course';
import { stopNotes } from '../home/ridge';
import { sectionNow } from '../lesson/next';
import { appleButton, watchApple } from '../offer/apple';
import { count, savedOf } from '../offer/saved';
import type { Saved } from '../offer/saved';
import { countedLine, offerWords, pushHead } from '../offer/words';
import type { Place } from '../offer/words';
import { lessonsDone } from '../progress/path';
import { esc } from '../shell/parts';
import { slotsOf } from '../songbook/slots';

const CHEVRON = '<svg class="go79" width="8" height="14" viewBox="0 0 8 14" aria-hidden="true"><path d="M1 1l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SIZE = { width: 310, height: 96 } as const;

/** What the page shows of what there is to lose: the newest card the learner has, or with none, the section they are in as far as they have come. */
export function keptCard(ctx: Pick<Ctx, 'store'>, course: CourseSpec): string {
  const events = ctx.store.events(course.id);
  const card = slotsOf(events, course, ctx.store.today()).filter((slot) => slot.kind === 'earned').at(-1);
  // A card is named only once it is earned, and this one is.
  if (card) return `<div class="card99" role="img" aria-label="Your card: ${esc(card.title)}"><small>Key of ${esc(card.key)}</small><h2>${esc(card.title)}</h2>${cardRidge(ridgeNotes(card), SIZE)}</div>`;
  const section = sectionNow(events, course);
  const done = lessonsDone(events, section).size;
  const said = `${done} of ${count(section.lessons.length, 'lesson')}`;
  return `<div class="card99" role="img" aria-label="Section ${course.sections.indexOf(section) + 1}: ${said} done"><small>Section ${course.sections.indexOf(section) + 1}</small><h2>${said}</h2>${cardRidge(stopNotes(section), { ...SIZE, state: done })}</div>`;
}

/** The page, as markup. `busy` is a sign-in under way, and `said` what the last one said went wrong. */
export function offerMarkup(card: string, saved: Pick<Saved, 'cards'>, busy = false, said: string | null = null): string {
  const { head, line } = offerWords(saved);
  return `<div class="won99">${card}<h1>${esc(head)}</h1><p>${esc(line)}</p><div class="two99">${appleButton(busy)}<button type="button" class="plain99" id="notnow"${busy ? ' disabled' : ''}>Not now</button></div>${said ? `<p class="said79 bad" id="said">${esc(said)}</p>` : ''}</div>`;
}

/** Draws the page in `el`. `next` goes on, after Not now and after a sign-in that went through. */
export function offerPage(el: HTMLElement, ctx: Ctx, course: CourseSpec, next: () => void): void {
  const card = keptCard(ctx, course);
  const saved = savedOf(ctx, course);
  let said: string | null = null;
  const draw = (busy: boolean) => {
    el.innerHTML = offerMarkup(card, saved, busy || ctx.account.state().status === 'signing-in', said);
  };
  draw(false);
  ctx.live.say(`${offerWords(saved).head}. ${offerWords(saved).line}`);
  watchApple(el, ctx, (busy) => {
    if (busy) said = null;
    draw(busy);
  }, (result, why) => {
    said = why;
    if (result.ok) return next();
    draw(false);
    el.querySelector<HTMLElement>('#apple')?.focus({ preventScroll: true });
  });
  el.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('#notnow')) next();
  }, { signal: ctx.signal });
}

/** The row over Continue: what an account would save, in the learner's own numbers, and the way to the page. */
export const keepMarkup = (saved: Pick<Saved, 'lessons' | 'streak'>, place: Place, href: string): string =>
  `<a class="keep99" id="keep" href="${esc(href)}"><span><b>${esc(pushHead(saved))}</b><small>${esc(countedLine(saved, place))}</small></span>${CHEVRON}</a>`;
