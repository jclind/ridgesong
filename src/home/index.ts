/**
 * Home: the section's ridge with a stop a lesson, the next lesson's card, and the streak.
 *
 * Arriving from a lesson, home plays what the lesson did. Its stop inks and sounds its own
 * note, the butter runs on to the next stop, and the streak chip lights if the lesson was
 * the day's first. Only that one note plays: the tune stays hidden until its section ends.
 * A reload, or coming home any other way, draws the same home with nothing playing.
 */
import type { Dispose, Mount } from '../core/controller';
import type { LocalDate } from '../core/day';
import type { Handoff } from '../core/handoff';
import type { CourseSpec } from '../engine/course';
import { nextUp } from '../lesson/next';
import type { Finished, NextUp } from '../lesson/next';
import { firstVisitOver } from '../progress/path';
import { streakOn } from '../progress/streak';
import { ICONS, esc, pillLink, stillness } from '../shell/parts';
import type { AppRoute, HomeRoute } from '../shell/routes';
import { RIDGE, fillTo, ridge, stopNotes, stopPoints } from './ridge';

/** A link home shows under the card. */
export interface HomeLink {
  readonly label: string;
  readonly to: AppRoute;
}

export interface HomeOptions {
  readonly course: CourseSpec;
  readonly finished?: Handoff<Finished>;
  /** Links beside Credits, which is how a deploy preview reaches its check pages from the Home Screen, where no address can be typed. */
  readonly links?: readonly HomeLink[];
}

/** A second tap right after the button that led home lands on Start in the same spot. It is ignored for this long, in ms. */
const DOUBLE_TAP = 450;
/** How often home looks at the date, in ms, so one left open past midnight turns over. */
const LOOK = 30_000;

// What a finished lesson plays, in ms. The stop inks at `ink` and its note sounds then. The
// dot settles, the butter runs for `sweep`, and the flag lands with the cue's last tap.
const INK = 350;
const SETTLE = 900;
const POUR = 250;
const SWEEP = 700;
/** When the chip starts, counted from home's arrival: half a second after the flag. Alone, it starts with the ink's place. */
const CHIP = 2750;
// The chip, in seconds from its cue's first sound: the keys press across the end of the whoosh, then it lights.
const KEYS = { from: 0.18, each: 0.09 };
const LIGHTS = 0.45;
const ROLLS = 0.53;
/** The chip's picture runs this far behind its cue's clock, in ms. */
const BEHIND = 30;

/** The app icon's line, through the notes D, G, E and G. */
const CURVE = '<svg class="curve" width="22" height="14" viewBox="-62 66 650 414" aria-hidden="true"><path d="M-40 394C-4 394 24 386 56 368C132 326 142 150 210 150C270 150 270 280.8 336 280.8C400 280.8 402 190 454 150C486 126 524 108 566 92" fill="none" stroke="currentColor" stroke-width="47" stroke-linecap="round" stroke-linejoin="round"/></svg>';

interface View {
  readonly today: LocalDate;
  readonly up: NextUp;
  readonly count: number;
  readonly todayDone: boolean;
}

/** What the card says over the lesson's name. */
function cardSays(up: NextUp, course: CourseSpec): string {
  if (up.waitingFor === null) return `Lesson ${up.number} of ${up.section.lessons.length}`;
  if (up.waitingFor === 'checkpoint') return 'Until the checkpoint is ready';
  return `Until section ${course.sections.indexOf(up.section) + 2} is ready`;
}

export function homeMount({ course, finished, links = [] }: HomeOptions): Mount<HomeRoute, AppRoute> {
  return (el, ctx): Dispose => {
    // Someone who has finished nothing has a first visit to play, or to pick back up.
    if (course.warmup && !firstVisitOver(ctx.store.events(course.id))) {
      ctx.nav.go({ name: 'first' }, { replace: true });
      return () => {};
    }
    const doc = el.ownerDocument;
    const { clock, sound, haptics } = ctx;
    const still = stillness(doc);
    const shownAt = clock.elapsed();
    const note = finished?.take() ?? null;
    let drawn = '';
    let playing = false;

    const read = (): View => {
      const events = ctx.store.events(course.id);
      const today = ctx.store.today();
      const streak = streakOn(events, today);
      return { today, up: nextUp(events, course), count: streak.current, todayDone: streak.todayDone };
    };
    const keyOf = ({ today, up, count, todayDone }: View) => JSON.stringify([today, up.section.id, [...up.done].sort(), up.stop, up.lesson.id, up.waitingFor, count, todayDone]);
    const stopOf = (view: View, lesson: string) => view.up.section.lessons.findIndex((item) => item.id === lesson);
    const litIn = (view: View) => new Set([...view.up.done].map((id) => stopOf(view, id)));
    const find = <T extends Element>(selector: string): T | null => el.querySelector<T>(selector);

    function drawRidge(view: View, lit: ReadonlySet<number>, flag: number | null, fill: number) {
      const svg = find<SVGElement>('.ridge');
      if (svg) svg.innerHTML = ridge({ notes: stopNotes(view.up.section), lit, flag, fill });
    }
    function drawRidgeAtRest(view: View) {
      drawRidge(view, litIn(view), view.up.stop, fillTo(stopPoints(stopNotes(view.up.section)), view.up.stop));
    }
    /** Draws the streak chip. `ahead` draws it as it was before today's lesson, for the chip to light. */
    function drawChip(view: View, ahead = false) {
      const chip = find<HTMLElement>('#streak');
      if (!chip) return;
      chip.className = `chip${view.todayDone && !ahead ? ' on' : ''}`;
      chip.setAttribute('aria-label', `${view.count} day streak, ${view.todayDone ? 'today done' : 'today to go'}. Open streak`);
      chip.innerHTML = `${ICONS.streak}<span class="n">${ahead ? view.count - 1 : view.count}</span>`;
    }

    function paint(view: View) {
      const { up } = view;
      const focused = doc.activeElement instanceof HTMLElement && el.contains(doc.activeElement) && doc.activeElement !== el ? doc.activeElement.id : '';
      const total = up.section.lessons.length;
      const start = pillLink(doc, { label: up.waitingFor === null ? 'Start' : 'Play it again', wide: true, id: 'start', href: ctx.nav.href(up.route), ghost: up.waitingFor !== null && view.todayDone });
      const credits: HomeLink = { label: 'Credits', to: { name: 'credits' } };
      el.innerHTML = `<header class="hdr60"><div class="bar60"><h1 class="sec60">${CURVE}<span>Key of ${esc(up.section.key)}</span></h1><div class="right60"><button type="button" class="chip" id="streak"></button></div></div></header>
        <svg class="ridge" viewBox="0 0 ${RIDGE.width} ${RIDGE.height}" role="img" aria-label="Section ${course.sections.indexOf(up.section) + 1}: ${up.done.size} of ${total} lessons done"></svg>
        <div class="cards"><div class="card"><small>${esc(cardSays(up, course))}</small><h2>${esc(up.lesson.title)}</h2></div></div>
        <nav class="foot60" aria-label="More">${[credits, ...links].map(({ label, to }) => `<a class="footlink" href="${esc(ctx.nav.href(to))}">${esc(label)}</a>`).join('')}</nav>`;
      find('.card')?.append(start);
      drawRidgeAtRest(view);
      drawChip(view);
      drawn = keyOf(view);
      if (focused) find<HTMLElement>(`#${focused}`)?.focus({ preventScroll: true });
    }
    /** Start's ring, which runs while home is waiting for a tap. It isn't there while a finished lesson plays, or on the quiet button. */
    function ring() {
      find('#start:not(.ghost)')?.classList.add('idle57c', 'p-bouncel');
    }
    /** Draws home again if anything on it has changed: the date, or what is saved, here or in another tab. */
    function refresh() {
      if (playing) return;
      const view = read();
      if (keyOf(view) === drawn) return;
      paint(view);
      ring();
    }

    const after = (ms: number, run: () => void) => void clock.after(ms, run);

    /** The stop inks and pops with its note, the butter runs on, and the flag lands. */
    function playStop(view: View, stop: number) {
      const points = stopPoints(stopNotes(view.up.section));
      const before = litIn(view);
      before.delete(stop);
      // Where the flag was: the first stop not done before this lesson.
      const was = points.findIndex((_, i) => !before.has(i));
      const from = fillTo(points, was);
      const to = fillTo(points, view.up.stop);
      drawRidge(view, before, null, from);
      after(INK, () => {
        const late = sound.latency() * 1000;
        sound.cues.fill(stopNotes(view.up.section)[stop] ?? 72);
        // The butter runs from 1.15 to 1.85 s after the ink, and the flag lands where it ends.
        haptics.play('homeRun', { from: (SETTLE + POUR) / 1000, to: sound.cues.times.fill.flag });
        after(late, () => ink(stop));
        after(late + SETTLE, () => find(`.stop[data-i="${stop}"] .dot`)?.setAttribute('r', '5.5'));
        after(late + SETTLE + POUR, () => {
          find('.halo35')?.classList.add('gone');
          sweep(from, to);
        });
        after(late + SETTLE + POUR + SWEEP, () => drawRidgeAtRest(view));
      });
    }
    function ink(stop: number) {
      const group = find<SVGElement>(`.stop[data-i="${stop}"]`);
      const dot = group?.querySelector('.dot');
      if (!group || !dot) return;
      dot.setAttribute('fill', 'var(--ink)');
      dot.setAttribute('r', '7');
      // The disc and the ring go behind the dot and in front of the ridge's line.
      for (const name of ['halo35', 'ping35']) {
        const circle = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
        for (const [key, value] of [['class', name], ['cx', dot.getAttribute('cx') ?? ''], ['cy', dot.getAttribute('cy') ?? ''], ['r', '19'], ['aria-hidden', 'true']] as const) circle.setAttribute(key, value);
        group.before(circle);
      }
      group.classList.add('pop35');
      const strand = find(`.strand[data-i="${stop}"]`);
      strand?.removeAttribute('stroke-dasharray');
      strand?.setAttribute('opacity', '1');
    }
    /** The butter's edge runs from one x to another, easing in and out with the whoosh. */
    function sweep(from: number, to: number) {
      const edge = find('.sweep');
      if (!edge) return;
      if (still()) return edge.setAttribute('width', String(to));
      let began = -1;
      const step = (now: number) => {
        if (began < 0) began = now;
        const k = Math.min(1, (now - began) / SWEEP);
        edge.setAttribute('width', String(from + (to - from) * k * k * (3 - 2 * k)));
        if (k < 1 && edge.isConnected) clock.frame(step);
      };
      clock.frame(step);
    }
    /** The chip's keys press, it lights, and its number rolls on. */
    function lightChip(view: View) {
      const chip = find<HTMLElement>('#streak');
      const number = chip?.querySelector('.n');
      if (!chip || !number) return;
      const late = sound.latency() * 1000;
      const at = (seconds: number, run: () => void) => after(seconds * 1000 + BEHIND + late, run);
      number.innerHTML = `<span class="roll15"><b>${view.count - 1}</b><b>${view.count}</b></span>`;
      sound.cues.chip();
      haptics.play('chipLit', { at: sound.cues.times.chip.land });
      const keys = [...chip.querySelectorAll('.ic .g')];
      keys.forEach((key, i) => at(KEYS.from + KEYS.each * i, () => key.classList.add('down15')));
      at(LIGHTS, () => {
        for (const key of keys) key.classList.remove('down15');
        chip.classList.add('on', 'lit15', 'ring28');
      });
      at(ROLLS, () => number.querySelector('.roll15')?.classList.add('on'));
    }

    el.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('#start') && clock.elapsed() - shownAt < DOUBLE_TAP) return event.preventDefault();
      if (target?.closest('#streak')) return ctx.nav.go({ name: 'streak' });
      const stop = target?.closest<SVGElement>('.ridge [data-m]');
      if (!stop) return;
      sound.wake();
      sound.note(Number(stop.dataset['m']));
    }, { signal: ctx.signal });
    // The ring stops the moment Start is pressed, and stays off if the finger slides away.
    const pressed = (event: Event) => {
      if (event.target instanceof Element) event.target.closest('#start')?.classList.add('down57c');
    };
    el.addEventListener('pointerdown', pressed, { signal: ctx.signal });
    el.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') pressed(event);
    }, { signal: ctx.signal });

    const view = read();
    paint(view);

    // What the lesson just finished did to home, if home was reached from one.
    const events = ctx.store.events(course.id);
    const ended = note ? events.find((event) => event.type === 'end' && event.run.id === note.run) : undefined;
    const lesson = ended?.run.kind === 'lesson' && ended.run.section === view.up.section.id ? ended.run.lesson : null;
    // A lesson played again inks nothing: its stop was inked already.
    const fresh = lesson !== null && view.up.done.has(lesson) && !events.some((event) => event.type === 'end' && event.run.kind === 'lesson' && event.run.lesson === lesson && event.run.id !== note?.run);
    const stop = fresh ? stopOf(view, lesson) : -1;
    // Past midnight the lesson was yesterday's, and the chip is right as it stands.
    const lights = note?.firstToday === true && ended?.day === view.today && view.todayDone;
    if (stop >= 0 || lights) {
      playing = true;
      const chipAt = stop >= 0 ? CHIP : INK;
      if (stop >= 0) playStop(view, stop);
      if (lights) {
        drawChip(view, true);
        after(chipAt, () => lightChip(view));
      }
      after(lights ? chipAt + 1400 : INK + SETTLE + POUR + SWEEP + 400, () => {
        playing = false;
        drawChip(view);
        refresh();
        ring();
      });
    } else ring();

    const unsubscribe = ctx.store.subscribe(refresh);
    clock.every(LOOK, refresh);
    doc.addEventListener('visibilitychange', refresh, { signal: ctx.signal });
    return unsubscribe;
  };
}
