/**
 * The songbook: one big card, and under it a strip with a slot for every tune in the
 * course. A tap on a slot brings its card up out of the strip as the old card goes back
 * into its own. A tune the learner has can be played, from the button on its card, and the
 * ring around that button fills as it plays. One being earned is face down, with its ridge
 * filled as far as its section's lessons go. A slot still to come opens on an
 * outline. Neither of those plays, or says what its tune is.
 */
import { BADGE, FOIL, cardFace } from '../cards/face';
import { SHEEN, handle, level } from '../cards/handle';
import { cardRidge } from '../cards/ridge';
import { onceHeard, playTune, ridgeNotes } from '../cards/tune';
import type { Cancel, Mount } from '../core/controller';
import { addDays } from '../core/day';
import type { LocalDate } from '../core/day';
import type { CourseSpec } from '../engine/course';
import { nextUp } from '../lesson/next';
import { TOMORROW } from '../mastery/miss';
import { esc, stillness } from '../shell/parts';
import type { AppRoute, SongbookRoute } from '../shell/routes';
import { weekday } from '../streak/weeks';
import { addTabs, drawStreak, keepFocus, streakNow, toFirstVisit, topRow, watchTab } from '../tabs';
import { slotsOf } from './slots';
import type { EarnedSlot, Mastery, Slot, TurningSlot } from './slots';

// How a tune plays, in seconds. Each note rings a little past its length, and the button
// says Stop a little past the last beat.
const OVER = 0.35;
const LEAST = 0.7;
const TAIL = 0.4;

// How one card takes another's place. The old one is gone halfway back to its slot, and the new one grows up out of its own.
const OUT = { duration: 360, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'forwards' } as const;
const IN = { duration: 420, easing: 'cubic-bezier(.25, 1.15, .4, 1)' } as const;

const icon = (shape: string) => `<svg width="18" height="18" viewBox="0 0 12 12" aria-hidden="true">${shape}</svg>`;
const PLAY = `${icon('<path d="M2 1l9 5-9 5z" fill="currentColor"/>')}<span>Play it</span>`;
const STOP = `${icon('<rect x="1.5" y="1.5" width="9" height="9" rx="2" fill="currentColor"/>')}<span>Stop</span>`;
const RING = '<svg class="ring67" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="19"/><circle class="go67" cx="24" cy="24" r="19" pathLength="1"/></svg>';
const STAR = '<svg class="star67" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><path d="M11 2.2l2.7 5.5 6 .9-4.35 4.25 1 6L11 16l-5.35 2.85 1-6L2.3 8.6l6-.9z"/></svg>';
/** A turned-up corner with gold under it, on a card that can be mastered and isn't yet. */
const FOLD = '<svg class="fold65" viewBox="0 0 24 24" aria-hidden="true"><path class="gold" d="M0 0H12A12 12 0 0 1 24 12V24Z"/><path class="flap" d="M0 0L24 24H6A6 6 0 0 1 0 18Z"/></svg>';

const done = ({ done: count, total }: TurningSlot) => `${count} of ${total} lessons done`;

/** The test button's star, hollow while there's no try to take. */
const HOLLOW = '<svg class="star88" width="20" height="20" viewBox="0 0 22 22" aria-hidden="true"><path d="M11 2.2l2.7 5.5 6 .9-4.35 4.25 1 6L11 16l-5.35 2.85 1-6L2.3 8.6l6-.9z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
/** The day a test opens, `days` after `today`, by its name. The wait is shorter than a week, so the name says which day. */
export function opensOn(today: LocalDate, days: number): string {
  if (days === 1) return 'tomorrow';
  return WEEKDAYS[weekday(addDays(today, days))] ?? 'soon';
}
/** When the next try is, for a card with none to take today: the day the test opens, or tomorrow once today's is used. Empty for any other card. */
function nextTry(mastery: Mastery, today: LocalDate): string {
  if (mastery.state === 'waiting') return `Opens ${opensOn(today, mastery.days)}`;
  return mastery.state === 'missed' ? TOMORROW : '';
}

/** What an earned card's corner says about its mastery test. The corner is turned up while a try is free, and a card with none to take today says so beside its button. */
function corner(mastery: Mastery | undefined): string {
  if (mastery?.state === 'mastered') return BADGE;
  if (mastery?.state === 'open') return `<span>Question ${mastery.answered + 1} of ${mastery.questions}</span>`;
  return mastery?.state === 'ready' ? FOLD : '';
}

/** A slot's big card, on its face. */
function face(slot: Slot): string {
  if (slot.kind === 'earned') return cardFace(slot, corner(slot.test?.mastery));
  const top = `<div class="facetop"><span>Key of ${esc(slot.key)}</span></div>`;
  const inside = (markup: string) => `<div class="face">${markup}</div>`;
  if (slot.kind === 'turning') return inside(`${SHEEN}${top}<div class="qmark" aria-hidden="true">?</div>${cardRidge(slot.shape, { state: slot.done, label: `Section ${slot.section}: ${done(slot)}` })}`);
  return inside(`${top}<h2>Section ${slot.section}</h2><p>${esc(slot.teaches)}</p>${cardRidge(slot.shape, { radius: 3, state: 'locked', label: `Section ${slot.section}'s tune, not earned` })}`);
}

/** A slot's place in the strip. */
function thumb(slot: Slot, at: number): string {
  const button = (looks: string, label: string, inside: string, style = '') => `<button type="button" class="thumb57c${looks}" id="slot-${at}" data-k="${at}" aria-pressed="false" aria-label="${esc(label)}"${style}>${inside}</button>`;
  const foil = slot.kind === 'earned' && slot.test?.mastery.state === 'mastered';
  if (slot.kind === 'earned') return button(foil ? ' foil62' : '', foil ? `${slot.title}, mastered` : slot.title, cardRidge(ridgeNotes(slot), { width: 60, height: 36, radius: 0, pad: 4 }) + (foil ? '<i class="gleam65"></i>' : slot.test && slot.test.mastery.state !== 'waiting' ? FOLD : ''), ` style="--at:${at}"`);
  if (slot.kind === 'turning') return button(' down57c fill57c', `Section ${slot.section}, face down, ${done(slot)}`, '<b aria-hidden="true">?</b>', ` style="--p:${(slot.done / slot.total).toFixed(3)}"`);
  return button(' empty57c', `Section ${slot.section}, key of ${slot.key}, not earned`, '');
}

/** What the live region says when a slot opens. */
function said(slot: Slot, today: LocalDate): string {
  if (slot.kind === 'earned') {
    const { mastery } = slot.test ?? {};
    const how = mastery?.state === 'mastered' ? ', mastered' : mastery?.state === 'missed' ? `. ${TOMORROW}` : mastery?.state === 'open' ? `. Question ${mastery.answered + 1} of ${mastery.questions}` : mastery?.state === 'waiting' ? `. Mastery test opens ${opensOn(today, mastery.days)}` : '';
    return `${slot.title}, key of ${slot.key}${how}`;
  }
  return slot.kind === 'turning' ? `Section ${slot.section}, face down` : `Section ${slot.section}, key of ${slot.key}, not earned`;
}

export function songbookMount({ course }: { readonly course: CourseSpec }): Mount<SongbookRoute, AppRoute> {
  return (el, ctx) => {
    if (toFirstVisit(ctx, course)) return () => {};
    const doc = el.ownerDocument;
    const { clock, sound, live } = ctx;
    const still = stillness(doc);
    const read = () => slotsOf(ctx.store.events(course.id), course, ctx.store.today());
    const earned = () => slots.filter((slot) => slot.kind === 'earned').length;

    let slots = read();
    let streak = streakNow(ctx, course);
    // The newest tune opens first, unless the address asks for a section's.
    const asked = ctx.route.params?.section;
    const at = asked === undefined ? -1 : slots.findIndex((slot) => slot.kind === 'earned' && slot.test?.section === asked);
    let open = at >= 0 ? at : Math.max(0, earned() - 1);

    el.innerHTML = `${topRow('<h1 class="title60">Songbook</h1>')}
      <p class="prompt first count57c"></p>
      <div class="stage57c mid57b"></div>
      <div class="ctl57c"></div>
      <div class="film57c f-m" role="group" aria-label="All ${slots.length} slots"></div>`;
    addTabs(el, ctx, 'songbook');
    const must = (selector: string): HTMLElement => {
      const found = el.querySelector<HTMLElement>(selector);
      if (!found) throw new Error(`The songbook has no ${selector}`);
      return found;
    };
    const [count, stage, under, strip] = [must('.count57c'), must('.stage57c'), must('.ctl57c'), must('.film57c')];

    // ---- the tune ----
    let timers: Cancel[] = [];
    let playing = false;
    const later = (seconds: number, run: () => void) => void timers.push(clock.after(seconds * 1000, run));
    const unlight = () => stage.querySelectorAll('.lit').forEach((stop) => stop.classList.remove('lit'));
    const button = (on: boolean) => {
      const play = stage.querySelector('#play');
      if (play) play.innerHTML = on ? STOP : PLAY;
    };
    /** Fills the ring around the button over the tune's length. */
    function ring(seconds: number) {
      const play = stage.querySelector('#play');
      if (!play || still()) return;
      play.insertAdjacentHTML('beforeend', RING);
      play.querySelector('.go67')?.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: seconds * 1000, fill: 'forwards' });
    }
    function ended() {
      timers = [];
      unlight();
      button(false);
      playing = false;
    }
    function quiet() {
      timers.forEach((cancel) => cancel());
      sound.hush();
      ended();
    }
    function press(slot: EarnedSlot) {
      if (playing) return quiet();
      quiet();
      playing = true;
      // The card keeps still while it plays.
      if (card) level(card.el);
      button(true);
      onceHeard({ sound, clock, later }, () => ring(playTune(slot, {
        over: OVER, least: LEAST, tail: TAIL, sound, later, end: ended,
        stop: (i) => {
          unlight();
          stage.querySelector(`.fly57c:not([inert]) .st[data-i="${i}"]`)?.classList.add('lit');
        },
      })));
    }

    // ---- the card ----
    let card: { el: HTMLElement; arriving: Animation | null; released: AbortController } | null = null;
    let leaving: HTMLElement | null = null;

    /** Puts a slot's card on the stage. */
    function place(slot: Slot) {
      const fly = doc.createElement('div');
      fly.className = 'fly57c';
      const looks = slot.kind === 'empty' ? ['ghost57c'] : ['v27', 'v34', ...(slot.kind === 'earned' && slot.test?.mastery.state === 'mastered' ? FOIL : [])];
      fly.innerHTML = `<div class="songcard14 turned40 ${looks.join(' ')}"><div class="act34"><div class="tilt34"><div class="flip">${face(slot)}</div></div></div></div>`;
      if (slot.kind === 'earned') fly.querySelector('.face')?.insertAdjacentHTML('beforeend', `<button type="button" class="round67" id="play">${PLAY}</button>`);
      stage.append(fly);
      const released = new AbortController();
      ctx.signal.addEventListener('abort', () => released.abort(), { signal: released.signal });
      const held = fly.querySelector<HTMLElement>('.v34');
      if (held) handle(held, released.signal, () => playing, still);
      card = { el: fly, arriving: null, released };
    }
    /** The transform that lays the stage over a slot. */
    function over(at: number): string {
      const slot = strip.querySelector<HTMLElement>(`[data-k="${at}"]`);
      if (!slot) return 'translateY(40px) scale(.2)';
      const [to, from] = [slot.getBoundingClientRect(), stage.getBoundingClientRect()];
      const x = to.left + to.width / 2 - from.left - from.width / 2;
      const y = to.top + to.height / 2 - from.top - from.height / 2;
      return `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${(to.width / from.width).toFixed(4)}, ${(to.height / from.height).toFixed(4)})`;
    }
    function bring(from: number, to: number) {
      const slot = slots[to];
      if (!slot) return;
      leaving?.remove();
      leaving = null;
      const old = card;
      if (!old) return place(slot);
      // Where the old card is now: a tap that lands while it's still arriving takes it from there.
      const now = doc.defaultView?.getComputedStyle(old.el);
      const start = { transform: now?.transform ?? 'none', opacity: now?.opacity ?? '1' };
      old.arriving?.cancel();
      old.released.abort();
      old.el.inert = true;
      old.el.querySelector('#play')?.removeAttribute('id');
      place(slot);
      if (still() || !card) return old.el.remove();
      const out = old.el.animate([start, { opacity: 0, offset: 0.5 }, { transform: over(from), opacity: 0 }], OUT);
      out.onfinish = () => old.el.remove();
      leaving = old.el;
      card.arriving = card.el.animate([{ transform: over(to), opacity: 0.3 }, { opacity: 1, offset: 0.25 }, { transform: 'none', opacity: 1 }], IN);
    }

    // ---- the rows ----
    /** What an earned card offers: its test, or a practice lesson when there's no try to take today. */
    function wayOn(section: string, { state }: Mastery): string {
      const test = state === 'ready' || state === 'open';
      const href = ctx.nav.href({ name: test ? 'test' : 'practice', params: { section } });
      return `<a class="pill wide" id="way" href="${esc(href)}">${test ? STAR : ''}${state === 'ready' ? 'Take the mastery test' : test ? 'Finish the mastery test' : 'Practice'}</a>`;
    }
    let drawn = '';
    /** Draws what's under the card, if it has changed. */
    function drawUnder() {
      const markup = underneath(slots[open]);
      if (markup === drawn) return;
      drawn = markup;
      keepFocus(el, () => (under.innerHTML = markup));
    }
    function underneath(slot: Slot | undefined): string {
      if (slot?.kind === 'earned') {
        if (!slot.test) return '<p class="got57c">Your first tune</p>';
        const { section, mastery } = slot.test;
        const next = nextTry(mastery, ctx.store.today());
        // The words go first in the row, and the button keeps to its end.
        return wayOn(section, mastery) + (next ? `<p class="when88">${HOLLOW}<span>Mastery test <span>${next}</span></span></p>` : '');
      }
      // A card face down goes to the lesson that gets it nearer to turning over.
      if (slot?.kind === 'turning') return `<a class="pill wide" id="way" href="${esc(ctx.nav.href(nextUp(ctx.store.events(course.id), course).route))}">Finish section ${slot.section} to turn it over</a>`;
      return `<p class="got57c">You earn this one in section ${slot?.section ?? ''}</p>`;
    }
    function drawRing() {
      strip.querySelectorAll('[data-k]').forEach((slot, at) => {
        slot.classList.toggle('on57c', at === open);
        slot.setAttribute('aria-pressed', String(at === open));
      });
    }
    function drawStrip() {
      count.textContent = `${earned()} of ${slots.length} tunes`;
      keepFocus(el, () => (strip.innerHTML = slots.map(thumb).join('')));
      drawRing();
    }

    function select(at: number) {
      const slot = slots[at];
      if (!slot || at === open) return;
      const from = open;
      const held = under.contains(doc.activeElement) || stage.contains(doc.activeElement);
      quiet();
      open = at;
      drawRing();
      drawUnder();
      bring(from, at);
      // The button that had focus may be gone.
      if (held) strip.querySelector<HTMLElement>(`[data-k="${at}"]`)?.focus({ preventScroll: true });
      live.say(said(slot, ctx.store.today()));
    }

    /** Draws what has changed: a lesson finished in another tab, or a new day. */
    function refresh() {
      if (doc.hidden) quiet();
      const nowStreak = streakNow(ctx, course);
      if (JSON.stringify(nowStreak) !== JSON.stringify(streak)) drawStreak(el, (streak = nowStreak));
      const next = read();
      const before = slots[open];
      if (JSON.stringify(next) === JSON.stringify(slots)) return drawUnder();
      slots = next;
      drawStrip();
      const slot = slots[open];
      drawUnder();
      if (!slot || JSON.stringify(slot) === JSON.stringify(before)) return;
      quiet();
      keepFocus(el, () => {
        card?.released.abort();
        stage.replaceChildren();
        place(slot);
      });
    }

    el.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const slot = target?.closest<HTMLElement>('[data-k]');
      if (slot) return select(Number(slot.dataset['k']));
      const now = slots[open];
      if (target?.closest('#play') && now?.kind === 'earned') press(now);
    }, { signal: ctx.signal });
    el.addEventListener('keydown', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      // A held Enter or Space repeats. Only the first press counts.
      if (event.repeat && (event.key === 'Enter' || event.key === ' ') && target?.closest('button')) return event.preventDefault();
      // Left and right step along the strip.
      const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
      const slot = target?.closest<HTMLElement>('[data-k]');
      if (!step || !slot || event.altKey || event.ctrlKey || event.metaKey) return;
      const next = strip.querySelector<HTMLElement>(`[data-k="${Number(slot.dataset['k']) + step}"]`);
      if (!next) return;
      event.preventDefault();
      next.focus();
      select(Number(next.dataset['k']));
    }, { signal: ctx.signal });

    drawStreak(el, streak);
    drawStrip();
    drawUnder();
    const first = slots[open];
    if (first) place(first);
    const stopWatching = watchTab(el, ctx, refresh);
    return () => {
      stopWatching();
      // An animation outlives the element it was on.
      for (const animation of stage.getAnimations({ subtree: true })) animation.cancel();
    };
  };
}
