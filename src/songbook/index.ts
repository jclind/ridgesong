/**
 * The songbook: one big card, and under it a strip with a slot for every tune in the
 * course. A tap on a slot brings its card up out of the strip as the old card goes back
 * into its own. A tune the learner has can be played. One being earned is face down, with
 * its ridge filled as far as its section's lessons go. A slot still to come opens on an
 * outline. Neither of those plays, or says what its tune is.
 */
import { BADGE, FOIL, cardFace } from '../cards/face';
import { SHEEN, handle } from '../cards/handle';
import { cardRidge } from '../cards/ridge';
import { onceHeard, playTune } from '../cards/tune';
import type { Cancel, Mount } from '../core/controller';
import type { CourseSpec } from '../engine/course';
import { CLOCK, TOMORROW } from '../mastery/miss';
import { POLICY } from '../progress/policy';
import { esc, stillness } from '../shell/parts';
import type { AppRoute, SongbookRoute } from '../shell/routes';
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

const icon = (shape: string) => `<svg width="14" height="14" viewBox="0 0 12 12" aria-hidden="true">${shape}</svg>`;
const PLAY = `${icon('<path d="M2 1l9 5-9 5z" fill="currentColor"/>')}<span>Play it</span>`;
const STOP = `${icon('<rect x="1.5" y="1.5" width="9" height="9" rx="2" fill="currentColor"/>')}<span>Stop</span>`;

const done = ({ done: count, total }: TurningSlot) => `${count} of ${total} lessons done`;

/** What an earned card's top line says about its mastery test. */
function corner(mastery: Mastery | undefined): string {
  if (mastery?.state === 'mastered') return BADGE;
  if (mastery?.state === 'open') return `<span>Question ${mastery.answered + 1} of ${POLICY.test.questions}</span>`;
  return mastery?.state === 'missed' ? `<span class="next62">${CLOCK}${TOMORROW}</span>` : '';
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
  if (slot.kind === 'earned') return button(foil ? ' foil62' : '', foil ? `${slot.title}, mastered` : slot.title, cardRidge(slot.notes.map(([midi]) => midi), { width: 50, height: 30, radius: 0, pad: 4 }));
  if (slot.kind === 'turning') return button(' down57c fill57c', `Section ${slot.section}, face down, ${done(slot)}`, '<b aria-hidden="true">?</b>', ` style="--p:${(slot.done / slot.total).toFixed(3)}"`);
  return button(' empty57c', `Section ${slot.section}, key of ${slot.key}, not earned`, String(at));
}

/** What the live region says when a slot opens. */
function said(slot: Slot): string {
  if (slot.kind === 'earned') {
    const { mastery } = slot.test ?? {};
    const how = mastery?.state === 'mastered' ? ', mastered' : mastery?.state === 'missed' ? `. ${TOMORROW}` : mastery?.state === 'open' ? `. Question ${mastery.answered + 1} of ${POLICY.test.questions}` : '';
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
      const play = under.querySelector('#play');
      if (play) play.innerHTML = on ? STOP : PLAY;
    };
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
      button(true);
      onceHeard({ sound, clock, later }, () => playTune(slot, {
        over: OVER, least: LEAST, tail: TAIL, sound, later, end: ended,
        stop: (i) => {
          unlight();
          stage.querySelector(`.fly57c:not([inert]) .st[data-i="${i}"]`)?.classList.add('lit');
        },
      }));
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
      stage.append(fly);
      const released = new AbortController();
      ctx.signal.addEventListener('abort', () => released.abort(), { signal: released.signal });
      const held = fly.querySelector<HTMLElement>('.v34');
      if (held) handle(held, released.signal, () => false, still);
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
      place(slot);
      if (still() || !card) return old.el.remove();
      const out = old.el.animate([start, { opacity: 0, offset: 0.5 }, { transform: over(from), opacity: 0 }], OUT);
      out.onfinish = () => old.el.remove();
      leaving = old.el;
      card.arriving = card.el.animate([{ transform: over(to), opacity: 0.3 }, { opacity: 1, offset: 0.25 }, { transform: 'none', opacity: 1 }], IN);
    }

    // ---- the rows ----
    /** What an earned card offers after its tune: its test, or a practice lesson when there's no try to take today. */
    function wayOn(section: string, { state }: Mastery): string {
      const test = state === 'ready' || state === 'open';
      const href = ctx.nav.href({ name: test ? 'test' : 'practice', params: { section } });
      return `<a class="pill wide ghost" id="way" href="${esc(href)}">${state === 'ready' ? 'Take the mastery test' : test ? 'Finish the mastery test' : 'Practice'}</a>`;
    }
    function drawUnder() {
      const slot = slots[open];
      // Room for the test's button on every card, once one has it, so the strip never moves.
      const tests = slots.some((one) => one.kind === 'earned' && one.test);
      for (const part of [stage, under]) part.classList.toggle('two62', tests);
      if (slot?.kind === 'earned') under.innerHTML = `<button type="button" class="pill wide playpill" id="play">${PLAY}</button>${slot.test ? wayOn(slot.test.section, slot.test.mastery) : ''}`;
      else under.innerHTML = `<p class="got57c">${slot?.kind === 'turning' ? `Finish section ${slot.section} to turn it over` : `You earn this one in section ${slot?.section ?? ''}`}</p>`;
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
      const held = under.contains(doc.activeElement);
      quiet();
      open = at;
      drawRing();
      drawUnder();
      bring(from, at);
      // The button that had focus may be gone.
      if (held) strip.querySelector<HTMLElement>(`[data-k="${at}"]`)?.focus({ preventScroll: true });
      live.say(said(slot));
    }

    /** Draws what has changed: a lesson finished in another tab, or a new day. */
    function refresh() {
      if (doc.hidden) quiet();
      const nowStreak = streakNow(ctx, course);
      if (JSON.stringify(nowStreak) !== JSON.stringify(streak)) drawStreak(el, (streak = nowStreak));
      const next = read();
      const before = slots[open];
      if (JSON.stringify(next) === JSON.stringify(slots)) return;
      slots = next;
      drawStrip();
      const slot = slots[open];
      if (!slot || JSON.stringify(slot) === JSON.stringify(before)) return;
      quiet();
      drawUnder();
      card?.released.abort();
      stage.replaceChildren();
      place(slot);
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
