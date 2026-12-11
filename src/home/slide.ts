/**
 * Going along the range: a finger or a mouse drags it, a trackpad swipes it, and the arrow
 * keys and the dots' two buttons step it. It always comes to rest on a section, one section
 * a drag, and it never runs past where it's going. This keeps the place and nothing else:
 * home draws it.
 */
import type { Cancel, Clock } from '../core/controller';

/** A press that has gone this far, in px, is a drag. */
const DRAG = 6;
/** It has to go this far sideways for each px up or down. */
const SLANT = 0.6;
/** A drag that ends this far from where it began goes on to the next section. */
const ENOUGH = 36;
/** A finger thrown back faster than this as it lets go, in px a ms, has changed its mind. */
const BACK = 0.3;
/** How hard it's drawn to where it's going, per ms, and how close to it counts as there, in sections. */
const PULL = 0.0125;
const THERE = 0.001;
/** Past either end it follows a finger this much. */
const GIVE = 0.22;
/** The swipe is over when a trackpad has been quiet this long, in ms. */
const QUIET = 110;

export interface SlideOptions {
  readonly el: HTMLElement;
  /** What can be dragged, as a selector. */
  readonly range: string;
  readonly clock: Clock;
  readonly signal: AbortSignal;
  readonly still: () => boolean;
  /** Whether it may be moved now. */
  readonly may: () => boolean;
  /** How far apart two sections are, in px. */
  readonly apart: () => number;
  /** Draws it at a place, where 0 is the first section and 1.5 is halfway from the second to the third. */
  readonly show: (along: number) => void;
  /** It has come to rest on a section it was moved to. */
  readonly rested: (at: number) => void;
}

export interface Slide {
  /** The section it's at, or on its way to. */
  readonly at: number;
  readonly moving: boolean;
  /** Puts it on a section, at rest, out of any hand that had it. `last` is the last section there is. */
  put(at: number, last: number): void;
  /** Goes to a section. */
  go(to: number): void;
}

export function slide({ el, range, clock, signal, still, may, apart, show, rested }: SlideOptions): Slide {
  let [along, at, last] = [0, 0, 0];
  let running: Cancel | null = null;
  let quiet: Cancel | null = null;
  let grab: { readonly id: number; readonly x: number; readonly y: number; from: number; began: number; moved: boolean; trail: { readonly t: number; readonly x: number }[] } | null = null;
  let swiped: { readonly from: number; readonly began: number } | null = null;
  /** A drag ended on this event's press, so the click that follows presses nothing. */
  let swallow = false;

  const within = (to: number) => Math.min(last, Math.max(0, to));
  const draw = (to: number) => {
    along = to;
    show(along);
  };
  const halt = () => {
    running?.();
    running = null;
  };

  function go(to: number, speed = 0) {
    halt();
    at = within(to);
    const off = along - at;
    const end = () => {
      running = null;
      draw(at);
      rested(at);
    };
    if (still() || Math.abs(off) < THERE) return end();
    // A long way takes longer, so the sections can be seen going by.
    const pull = PULL / (1 + 0.1 * Math.max(0, Math.abs(off) - 1));
    // It leaves at the finger's own speed, unless that would carry it past.
    const push = (speed * off < 0 ? speed : 0) + pull * off;
    const carry = push * off > 0 ? push : 0;
    let began = -1;
    const step = (now: number) => {
      if (began < 0) began = now;
      const t = now - began;
      const left = (off + carry * t) * Math.exp(-pull * t);
      if (Math.abs(left) < THERE) return end();
      draw(at + left);
      running = clock.frame(step);
    };
    running = clock.frame(step);
  }

  /** Lets go of it: on to the next section, or back. `speed` is in sections a ms. */
  function release(from: number, began: number, speed = 0) {
    const went = along - began;
    const on = Math.sign(went);
    const enough = Math.abs(went) * apart() > ENOUGH && speed * on * apart() > -BACK;
    go(enough ? from + on : from, speed);
  }

  function put(to: number, end: number) {
    halt();
    quiet?.();
    [grab, swiped, quiet] = [null, null, null];
    last = end;
    at = within(to);
    draw(at);
  }

  /** The section a hand takes it from: the one it's on its way to, or the nearest when that's far off. */
  const taken = () => (Math.abs(at - along) > 1 ? Math.round(along) : at);
  const inRange = (event: Event) => event.target instanceof Element && event.target.closest(range) !== null;
  const doc = el.ownerDocument;

  el.addEventListener('pointerdown', (event) => {
    swallow = false;
    if (grab || swiped || !event.isPrimary || event.button !== 0 || !may() || !inRange(event)) return;
    grab = { id: event.pointerId, x: event.clientX, y: event.clientY, from: at, began: along, moved: false, trail: [] };
  }, { signal });

  doc.addEventListener('pointermove', (event) => {
    if (!grab || event.pointerId !== grab.id) return;
    const [x, y] = [event.clientX - grab.x, event.clientY - grab.y];
    if (!grab.moved) {
      // A slanted swipe is still a swipe. One up or down is the page's, and the browser takes it.
      if (Math.abs(x) < DRAG || Math.abs(x) < Math.abs(y) * SLANT) return;
      grab.moved = true;
      // It may have been on its way somewhere, and is caught where it is.
      [grab.from, grab.began] = [taken(), along];
      halt();
    }
    const t = clock.elapsed();
    grab.trail = [...grab.trail.filter((point) => t - point.t < 90), { t, x }];
    // One section a drag, so it stops at the next. Past the first or the last it gives a little.
    const to = Math.max(grab.from - 1, Math.min(grab.from + 1, grab.began - x / apart()));
    draw(within(to) + (to - within(to)) * GIVE);
  }, { signal });

  const letGo = (event: PointerEvent) => {
    if (!grab || event.pointerId !== grab.id) return;
    const { from, began, moved, trail } = grab;
    grab = null;
    if (!moved) return;
    // Only a click that comes with it.
    swallow = event.type === 'pointerup';
    clock.after(80, () => (swallow = false));
    const [first, end] = [trail[0], trail.at(-1)];
    const held = clock.elapsed() - (end?.t ?? 0) > 90;
    const speed = !held && first && end && end.t > first.t ? (first.x - end.x) / (end.t - first.t) / apart() : 0;
    release(from, began, speed);
  };
  doc.addEventListener('pointerup', letGo, { signal });
  doc.addEventListener('pointercancel', letGo, { signal });

  // The end of a drag presses nothing.
  el.addEventListener('click', (event) => {
    if (!swallow) return;
    swallow = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true, signal });
  // A mouse would pick a link up and carry it off.
  el.addEventListener('dragstart', (event) => {
    if (inRange(event)) event.preventDefault();
  }, { signal });

  el.addEventListener('wheel', (event) => {
    if (Math.abs(event.deltaX) <= Math.abs(event.deltaY) || !inRange(event)) return;
    // Sideways would otherwise go back a page.
    event.preventDefault();
    if (grab || !may()) return;
    if (!swiped) {
      halt();
      swiped = { from: taken(), began: along };
    }
    const { from, began } = swiped;
    // One swipe goes one section at most, however long it coasts.
    draw(Math.max(within(from - 1), Math.min(within(from + 1), along + event.deltaX / apart())));
    quiet?.();
    quiet = clock.after(QUIET, () => {
      [swiped, quiet] = [null, null];
      release(from, began);
    });
  }, { passive: false, signal });

  el.addEventListener('keydown', (event) => {
    const by = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (by === 0 || event.altKey || event.ctrlKey || event.metaKey || !may() || !inRange(event)) return;
    event.preventDefault();
    if (within(at + by) !== at) go(at + by);
  }, { signal });

  return {
    get at() {
      return at;
    },
    get moving() {
      return running !== null || grab?.moved === true || swiped !== null;
    },
    put,
    go: (to) => go(to),
  };
}
