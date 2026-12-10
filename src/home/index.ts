/**
 * Home: the section's ridge with a stop a lesson, the next lesson's card, and the streak.
 *
 * Arriving from a lesson, home plays what the lesson did. Its stop inks and sounds its own
 * note, the butter runs on to the next stop, and the streak chip lights if the lesson was
 * the day's first. Only that one note plays: the tune stays hidden until its section ends.
 * The lesson that finishes a section moves home on to the next: the last stop inks, and
 * after a pause the two ridges slide by on one ground line. A tap skips to the end of it.
 * A reload, or coming home any other way, draws the same home with nothing playing.
 */
import type { Cancel, Dispose, Mount } from '../core/controller';
import type { LocalDate } from '../core/day';
import type { ProgressEvent } from '../core/events';
import type { Handoff } from '../core/handoff';
import type { CourseSpec, SectionSpec } from '../engine/course';
import { movedOnFrom, nextUp } from '../lesson/next';
import type { Finished, NextUp } from '../lesson/next';
import { lessonsDone } from '../progress/path';
import { esc, pillLink, stillness } from '../shell/parts';
import type { AppRoute, HomeRoute } from '../shell/routes';
import { addTabs, drawStreak, keepFocus, streakNow, toFirstVisit, topRow, watchTab } from '../tabs';
import type { Streak } from '../tabs';
import { MOVE_WIDTH, moveAt, moveDrawing } from './move';
import { RIDGE, fillTo, ridge, stopNotes, stopPoints } from './ridge';
import type { RidgeState } from './ridge';

export interface HomeOptions {
  readonly course: CourseSpec;
  readonly finished?: Handoff<Finished>;
}

/** A second tap right after the button that led home lands on Start in the same spot. It is ignored for this long, in ms. */
const DOUBLE_TAP = 450;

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

// The move to the next section, in ms. It starts once the last stop's butter is in, or the
// chip has lit, and has been looked at for a moment.
const PAUSE = { stop: 1000, chip: 1400 } as const;
const MOVE = 2800;
/** The flag lands this long after the ridge stops, and Start comes this long after that. */
const FLAG = 250;
const START = 350;
const FADE = 500;
/** A tap this soon doesn't skip: it is the rest of the one that led home. */
const GUARD = 450;

/** The app icon's line, through the notes D, G, E and G. */
const CURVE = '<svg class="curve" width="22" height="14" viewBox="-62 66 650 414" aria-hidden="true"><path d="M-40 394C-4 394 24 386 56 368C132 326 142 150 210 150C270 150 270 280.8 336 280.8C400 280.8 402 190 454 150C486 126 524 108 566 92" fill="none" stroke="currentColor" stroke-width="47" stroke-linecap="round" stroke-linejoin="round"/></svg>';

interface View {
  readonly today: LocalDate;
  readonly up: NextUp;
  readonly streak: Streak;
}

/** What the card says over the lesson's name. */
function cardSays(up: NextUp, course: CourseSpec): string {
  if (up.waitingFor === null) return `Lesson ${up.number} of ${up.section.lessons.length}`;
  return `Until section ${course.sections.indexOf(up.section) + 2} is ready`;
}

export function homeMount({ course, finished }: HomeOptions): Mount<HomeRoute, AppRoute> {
  return (el, ctx): Dispose => {
    // Someone who has finished nothing has a first visit to play, or to pick back up.
    if (toFirstVisit(ctx, course)) return () => {};
    const doc = el.ownerDocument;
    const { clock, sound, haptics } = ctx;
    const still = stillness(doc);
    let shownAt = clock.elapsed();
    const note = finished?.take() ?? null;
    let drawn = '';
    let playing = false;

    const read = (): View => {
      return { today: ctx.store.today(), up: nextUp(ctx.store.events(course.id), course), streak: streakNow(ctx, course) };
    };
    const keyOf = ({ today, up, streak }: View) => JSON.stringify([today, up.section.id, [...up.done].sort(), up.stop, up.lesson.id, up.waitingFor, streak]);
    const stopOf = (view: View, lesson: string) => view.up.section.lessons.findIndex((item) => item.id === lesson);
    const litIn = (view: View) => new Set([...view.up.done].map((id) => stopOf(view, id)));
    const find = <T extends Element>(selector: string): T | null => el.querySelector<T>(selector);

    function drawRidge(view: View, lit: ReadonlySet<number>, flag: number | null, fill: number) {
      const svg = find<SVGElement>('.ridge');
      if (svg) svg.innerHTML = ridge({ notes: stopNotes(view.up.section), lit, flag, fill });
    }
    function atRest(view: View): RidgeState {
      const notes = stopNotes(view.up.section);
      return { notes, lit: litIn(view), flag: view.up.stop, fill: fillTo(stopPoints(notes), view.up.stop) };
    }
    function drawRidgeAtRest(view: View) {
      const { lit, flag, fill } = atRest(view);
      drawRidge(view, lit, flag, fill);
    }
    const numberOf = (section: SectionSpec) => course.sections.indexOf(section) + 1;
    const chipName = (section: SectionSpec) => `Section ${numberOf(section)}, key of ${section.key}. Open the course`;
    const ridgeSvg = ({ up }: View) => `<svg class="ridge" viewBox="0 0 ${RIDGE.width} ${RIDGE.height}" role="img" aria-label="Section ${numberOf(up.section)}: ${up.done.size} of ${up.section.lessons.length} lessons done"></svg>`;
    /** Draws home. With `closing`, the section on it is finished, and the card keeps that section's name over what it will say next. */
    function paint(view: View, closing: SectionSpec | null = null) {
      const { up } = view;
      const start = pillLink(doc, { label: up.waitingFor === null ? 'Start' : 'Play it again', wide: true, id: 'start', href: ctx.nav.href(up.route), ghost: up.waitingFor !== null && view.streak.todayDone });
      const top = closing ?? up.section;
      el.innerHTML = `${topRow(`<h1><a class="sec60" id="course" href="${esc(ctx.nav.href({ name: 'course' }))}" aria-label="${esc(chipName(top))}">${CURVE}<span>Key of ${esc(top.key)}</span></a></h1>`)}
        ${ridgeSvg(closing ? finishedView(view, closing) : view)}
        <div class="cards"><div class="card"><small>${esc(cardSays(up, course))}</small><h2>${esc(up.lesson.title)}</h2></div></div>`;
      const card = find<HTMLElement>('.card');
      card?.append(start);
      if (card && closing) {
        card.classList.add('closing');
        card.insertAdjacentHTML('beforeend', `<div class="closed"><small>Section ${numberOf(closing)} done</small><b>${esc(closing.title)}</b></div>`);
        hideNext(card, true);
      }
      addTabs(el, ctx, 'home');
      drawRidgeAtRest(closing ? finishedView(view, closing) : view);
      drawStreak(el, view.streak);
      drawn = keyOf(view);
    }
    /** The home of a section that has just been finished, on the same day. */
    function finishedView(view: View, section: SectionSpec): View {
      const lesson = section.lessons.at(-1);
      if (!lesson) throw new Error(`section ${section.id} has no lesson`);
      return { ...view, up: { section, done: new Set(section.lessons.map(({ id }) => id)), stop: null, lesson, number: section.lessons.length, waitingFor: null, route: { name: 'lesson' } } };
    }
    /** What a card says next can't be reached until it shows. */
    function hideNext(card: HTMLElement, hidden: boolean) {
      for (const part of card.querySelectorAll<HTMLElement>(':scope > :not(.closed)')) part.inert = hidden;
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
      keepFocus(el, () => paint(view));
      ring();
    }

    /** What is still to come of whatever home is playing. */
    let coming: Cancel[] = [];
    const after = (ms: number, run: () => void) => void coming.push(clock.after(ms, run));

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
      number.innerHTML = `<span class="roll15"><b>${view.streak.count - 1}</b><b>${view.streak.count}</b></span>`;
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

    /** Home moves on to the next section. `view` is that section's home. */
    function moveOn(view: View, from: SectionSpec) {
      const old = find('.ridge');
      if (!old || still()) return settle();
      const was = atRest(finishedView(view, from));
      const next = atRest(view);
      const pan = doc.createElement('div');
      pan.className = 'ridge pan';
      // No flag yet, and no stop to tap.
      pan.innerHTML = moveDrawing(was, { ...next, flag: null });
      const drawing = pan.firstElementChild as SVGElement;
      drawing.style.width = `${MOVE_WIDTH}%`;
      drawing.style.transform = moveAt(0);
      old.replaceWith(pan);
      let began = -1;
      const step = (now: number) => {
        if (began < 0) began = now;
        const k = Math.min(1, (now - began) / MOVE);
        drawing.style.transform = moveAt(k);
        if (k < 1 && pan.isConnected) clock.frame(step);
      };
      clock.frame(step);
      // Halfway, the words on the chip and the card become the next section's.
      after(MOVE / 2 - 250, () => {
        find('#course')?.classList.add('turning');
        find('.card')?.classList.add('gone');
      });
      after(MOVE / 2, () => {
        find('.card')?.classList.add('named');
        const chip = find('#course');
        const words = chip?.querySelector('span');
        if (!chip || !words) return;
        words.textContent = `Key of ${view.up.section.key}`;
        chip.setAttribute('aria-label', chipName(view.up.section));
        chip.classList.remove('turning');
      });
      after(MOVE + 60, () => {
        pan.outerHTML = ridgeSvg(view);
        drawRidge(view, next.lit, null, next.fill);
      });
      after(MOVE + FLAG, () => {
        drawRidgeAtRest(view);
        find('.here')?.classList.add('lands');
        haptics.tap('light');
      });
      after(MOVE + FLAG + START, () => {
        const card = find<HTMLElement>('.card');
        if (!card) return;
        hideNext(card, false);
        card.classList.remove('closing');
        card.classList.add('opening');
        shownAt = clock.elapsed();
        saySection(view);
      });
      after(MOVE + FLAG + START + FADE, settle);
    }
    const saySection = ({ up }: View) => ctx.live.say(`Section ${numberOf(up.section)}, key of ${up.section.key}`);
    /** Puts home at rest, wherever it has got to. */
    function settle() {
      coming.forEach((cancel) => cancel());
      coming = [];
      playing = false;
      const closed = find('.card.closing') !== null;
      const view = read();
      keepFocus(el, () => paint(view));
      if (closed) {
        shownAt = clock.elapsed();
        saySection(view);
      }
      ring();
    }

    el.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('#start') && clock.elapsed() - shownAt < DOUBLE_TAP) return event.preventDefault();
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

    const next = read();

    // What the lesson just finished did to home, if home was reached from one.
    const events = ctx.store.events(course.id);
    const closing = note ? movedOnFrom(events, course, note.run) : null;
    // The home the lesson left: the section it finished, or the one the learner is in.
    const view = closing ? finishedView(next, closing) : next;
    paint(next, closing);
    const ended = note ? events.find((event) => event.type === 'end' && event.run.id === note.run) : undefined;
    const lesson = (ended?.run.kind === 'lesson' || ended?.run.kind === 'checkpoint') && ended.run.section === view.up.section.id ? ended.run.lesson : null;
    // A lesson played again inks nothing, since its stop was inked already. A failed checkpoint inks nothing either.
    const inked = (log: readonly ProgressEvent[]) => lesson !== null && lessonsDone(log, view.up.section).has(lesson);
    const fresh = lesson !== null && inked(events) && !inked(events.filter((event) => event !== ended));
    const stop = fresh ? stopOf(view, lesson) : -1;
    // Past midnight the lesson was yesterday's, and the chip is right as it stands.
    const lights = note?.firstToday === true && ended?.day === view.today && view.streak.todayDone;
    if (stop >= 0 || lights) {
      playing = true;
      const chipAt = stop >= 0 ? CHIP : INK;
      if (stop >= 0) playStop(view, stop);
      if (lights) {
        drawStreak(el, view.streak, true);
        after(chipAt, () => lightChip(view));
      }
      if (closing) {
        after(lights ? chipAt + PAUSE.chip : INK + SETTLE + POUR + SWEEP + PAUSE.stop, () => moveOn(next, closing));
        skips();
      } else {
        after(lights ? chipAt + 1400 : INK + SETTLE + POUR + SWEEP + 400, () => {
          playing = false;
          drawStreak(el, view.streak);
          refresh();
          ring();
        });
      }
    } else ring();

    /** A tap, Enter, or Space goes straight to the next section, and presses nothing else. A button or a link still does what it says. */
    function skips() {
      let swallow = false;
      const free = (event: Event) => !(event.target instanceof Element && event.target.closest('a, button'));
      const skip = (event: Event) => {
        if (!playing || !free(event) || clock.elapsed() - shownAt < GUARD) return false;
        sound.hush();
        haptics.stop();
        settle();
        return true;
      };
      el.addEventListener('pointerdown', (event) => (swallow = skip(event)), { capture: true, signal: ctx.signal });
      el.addEventListener('click', (event) => {
        if (!swallow) return;
        swallow = false;
        event.preventDefault();
        event.stopImmediatePropagation();
      }, { capture: true, signal: ctx.signal });
      el.addEventListener('keydown', (event) => {
        if (event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return;
        if (skip(event)) event.preventDefault();
      }, { capture: true, signal: ctx.signal });
    }

    return watchTab(el, ctx, refresh);
  };
}
