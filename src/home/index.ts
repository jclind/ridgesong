/**
 * Home: the section's ridge with a stop a lesson, the next lesson's card, and the streak.
 *
 * Arriving from a lesson, home plays what the lesson did. Its stop inks and sounds its own
 * note, the butter runs on to the next stop, and the streak chip lights if the lesson was
 * the day's first. Only that one note plays: the tune stays hidden until its section ends.
 * The lesson that finishes a section moves home on to the next: the last stop inks, and
 * after a pause the two ridges slide by on one ground line as the butter runs from the one
 * to the other. The streak chip lights after all of it. A tap skips to the end of it.
 * From the first visit, the card it won drops into the Songbook tab, the butter runs in from
 * the left to the first stop and plants the flag, and two of the streak's three keys light.
 * A reload, or coming home any other way, draws the same home with nothing playing.
 *
 * At rest, home can be dragged sideways along the range, a section at a time, each with its
 * own ridge, card, and color of sky. It opens on the learner's own.
 *
 * With more than one course, the card has a tab for each. The other one's range comes up as
 * this one goes down, under a sky of its own.
 */
import type { Cancel, Dispose, Mount } from '../core/controller';
import type { LocalDate } from '../core/day';
import type { ProgressEvent } from '../core/events';
import type { Handoff } from '../core/handoff';
import type { CourseSpec, SectionSpec } from '../engine/course';
import { movedOnFrom, nextUp, startWords } from '../lesson/next';
import type { Finished, NextUp } from '../lesson/next';
import { lessonsDone } from '../progress/path';
import { DROP } from '../shell/carry';
import { pressInto } from '../shell/move';
import { MARK, esc, pill, pillLink, stillness } from '../shell/parts';
import type { AppRoute, HomeRoute } from '../shell/routes';
import { addTabs, drawStreak, keepFocus, streakNow, toFirstVisit, topRow, watchTab } from '../tabs';
import type { Streak } from '../tabs';
import { arriveBy, courseTabs, turnRange, watchCourses } from '../tabs/courses';
import type { Turn } from '../tabs/courses';
import { MOVE, MOVE_WIDTH, moveAt, moveDrawing } from './move';
import { STRIDE, peaksOf, rangeDrawing, skyAt } from './range';
import type { Peak } from './range';
import { RIDGE, fillTo, ridge, stopNotes, stopPoints } from './ridge';
import type { RidgeState } from './ridge';
import { slide } from './slide';

export interface HomeOptions {
  readonly course: CourseSpec;
  readonly finished?: Handoff<Finished>;
  /** Says the learner just came from the other course's home, and what its range looked like. */
  readonly turned?: Handoff<Turn>;
}

/** A second tap right after the button that led home lands on Start in the same spot. It is ignored for this long, in ms. */
const DOUBLE_TAP = 450;

// What a finished lesson plays, in ms. The stop inks at `ink` and its note sounds then. The
// dot settles, the butter runs for `sweep`, and the flag lands with the cue's last tap.
const INK = 350;
/** With the streak page's notes on their way, the stop's sound starts this long before the last one lands, so the ink, which waits for the sound, shows as it does. */
const LEAD = 60;
const SETTLE = 900;
const POUR = 250;
const SWEEP = 700;
/** From the first visit: when the butter starts in from the left, and how long it takes to the first stop. */
const FIRST = 950;
const COMES = 900;
/** Then the streak's first two keys light, this long after the flag, and home is at rest this long after that. */
const BEGINS = 450;
const BEGUN = 500;
/** When the chip starts, counted from home's arrival: half a second after the flag. Alone, it starts with the ink's place. */
const CHIP = 2750;
// The chip, in seconds from its cue's first sound: the keys press across the end of the whoosh, then it lights.
const KEYS = { from: 0.18, each: 0.09 };
const LIGHTS = 0.45;
const ROLLS = 0.53;
/** The chip's picture runs this far behind its cue's clock, in ms. */
const BEHIND = 30;

/** The chip is done this long after it starts, and home is at rest. */
const CHIP_DONE = 1400;

// The move to the next section, in ms. It starts this long after the last stop inks, which
// leaves the stop a moment to be looked at.
const LEAVE = 1500;
/** The flag lands this long after the butter gets there, Start comes this long after that, and the chip this long after Start. */
const FLAG = 100;
const START = 350;
const FADE = 500;
const LAST = 350;
/** A tap this soon doesn't skip: it is the rest of the one that led home. */
const GUARD = 450;

/** The app icon's line, through the notes D, G, E and G. */
const CURVE = `<svg class="curve" width="22" height="14" viewBox="-62 66 650 414" aria-hidden="true"><path d="${MARK}" fill="none" stroke="currentColor" stroke-width="47" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

interface View {
  readonly today: LocalDate;
  readonly up: NextUp;
  readonly streak: Streak;
}

/** What the card says over the lesson's name. */
function cardSays(up: NextUp, course: CourseSpec): string {
  if (up.waitingFor === null) return `Lesson ${up.number} of ${up.section.lessons.length}${up.lesson?.review ? ', review' : ''}`;
  // With no section on the way, the last one is where the course ends, and there is review each day.
  return course.planned.length === 0 ? (course.sections.length === 1 ? 'Section 1 done' : `All ${course.sections.length} sections done`) : `Until section ${course.sections.indexOf(up.section) + 2} is ready`;
}

/** How many colors of sky along each course's range starts from the one before it, so two courses open at once don't look alike. */
const SKY_APART = 5;

export function homeMount({ course, finished, turned }: HomeOptions): Mount<HomeRoute, AppRoute> {
  return (el, ctx): Dispose => {
    // Someone who has finished nothing has a first visit to play, or to pick back up.
    if (toFirstVisit(ctx, course)) return () => {};
    const doc = el.ownerDocument;
    const { clock, sound, haptics } = ctx;
    const still = stillness(doc);
    let shownAt = clock.elapsed();
    const note = finished?.take() ?? null;
    const left = turned?.take() ?? null;
    const sky = SKY_APART * (course.before?.length ?? 0);
    let drawn = '';
    let playing = false;
    /** True once Start is on its way into the lesson. A second tap does nothing. */
    let going = false;
    // The streak page's notes are flying here, and the stop inks as the last of them lands on it.
    const lands = still() ? undefined : note?.lands;
    const flown = lands !== undefined;
    const inkAt = lands === undefined ? INK : Math.max(INK, lands - LEAD);

    const read = (): View => {
      return { today: ctx.store.today(), up: nextUp(ctx.store.events(course.id), course), streak: streakNow(ctx, course) };
    };
    const keyOf = ({ today, up, streak }: View) => JSON.stringify([today, up.section.id, [...up.done].sort(), up.stop, up.lesson?.id, up.waitingFor, streak]);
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
    const chipName = (section: SectionSpec) => `Section ${numberOf(section)}, ${section.title}. Open the course`;
    const ridgeSvg = ({ up }: View) => `<svg class="ridge" style="left:${100 * STRIDE * course.sections.indexOf(up.section)}%" viewBox="0 0 ${RIDGE.width} ${RIDGE.height}" role="img" aria-label="Section ${numberOf(up.section)}: ${up.done.size} of ${up.section.lessons.length} lessons done"></svg>`;
    /** Draws home. With `closing`, the section on it is finished, and the card keeps that section's name over what it will say next. */
    function paint(view: View, closing: SectionSpec | null = null) {
      const { up } = view;
      const start = pillLink(doc, { label: startWords(up, view.streak), wide: true, id: 'start', href: ctx.nav.href(up.route), ghost: up.waitingFor !== null && view.streak.todayDone });
      const top = closing ?? up.section;
      el.innerHTML = `${topRow(`<h1><a class="sec60" id="course" href="${esc(ctx.nav.href({ name: 'course' }))}" aria-label="${esc(chipName(top))}">${CURVE}<span>${esc(top.title)}</span></a></h1>`)}
        <div class="range69">
          <div class="sky69"><div class="land69"></div></div>
          <div class="dots69" role="group" aria-label="Sections"></div>
          <div class="cards">${courseTabs(course)}<div class="track69"><div class="card"><small>${esc(cardSays(up, course))}</small><h2>${esc(up.lesson?.title ?? 'Review')}</h2></div></div></div>
        </div>`;
      const card = find<HTMLElement>('.card');
      card?.append(start);
      if (card && closing) {
        card.classList.add('closing');
        card.insertAdjacentHTML('beforeend', `<div class="closed"><small>Section ${numberOf(closing)} done</small><b>${esc(closing.title)}</b></div>`);
        hideNext(card, true);
      }
      addTabs(el, ctx, 'home', course);
      drawRange(closing ? finishedView(view, closing) : view);
      drawStreak(el, view.streak);
      drawn = keyOf(view);
    }

    // The range, and where home is along it.
    let peaks: readonly Peak[] = [];
    let here = 0;
    /** The section home is showing, and the one it last came to rest on. */
    let faced = -1;
    let stood = -1;
    /** Whether the keyboard was on a card that has gone by. */
    let lost = false;
    // A planned section goes by its key, which reads mid-sentence as "key of G".
    const nameOf = (i: number) => `Section ${i + 1}, ${(peaks[i]?.name ?? '').replace(/^Key of /, 'key of ')}`;

    /** Puts the range around the section a view is in, at rest. */
    function drawRange(view: View) {
      const { up } = view;
      const [land, dots, track] = [find('.land69'), find('.dots69'), find('.track69')];
      const card = track?.querySelector<HTMLElement>('.card:not(.away69)');
      if (!land || !dots || !track || !card) return;
      peaks = peaksOf(course, up);
      here = course.sections.indexOf(up.section);
      land.innerHTML = rangeDrawing(peaks, up.stop === null) + ridgeSvg(view);
      drawRidgeAtRest(view);
      dots.innerHTML = `${peaks.map(({ kind }) => `<i${kind === 'ahead' ? '' : ' class="got"'}></i>`).join('')}<button type="button" id="before" class="step69"></button><button type="button" id="after" class="step69"></button>`;
      const back = up.waitingFor === null ? `Back to lesson ${up.number}` : `Back to section ${here + 1}`;
      // The learner's own comes first, so it is the card that the rest of home finds.
      const place = (one: HTMLElement, i: number) => {
        one.dataset['i'] = String(i);
        one.style.left = `${100 * STRIDE * i}%`;
        return one;
      };
      track.replaceChildren(place(card, here), ...peaks.flatMap(({ kind, title }, i) => {
        if (i === here) return [];
        const away = doc.createElement('div');
        away.className = 'card away69';
        away.innerHTML = `<small>Section ${i + 1}${kind === 'done' ? ' done' : ''}</small><h2>${esc(title)}</h2>`;
        away.append(pill(doc, { label: back, wide: true, ghost: true }));
        return [place(away, i)];
      }));
      faced = -1;
      stood = here;
      lost = false;
      along.put(here, peaks.length - 1);
    }
    /** Draws home at a place along the range. */
    function showRange(place: number) {
      const [range, land, track] = [find<HTMLElement>('.range69'), find<HTMLElement>('.land69'), find<HTMLElement>('.track69')];
      if (!range || !land || !track) return;
      range.style.setProperty('--sky', skyAt(sky + place));
      land.style.transform = track.style.transform = place === 0 ? '' : `translateX(${-100 * STRIDE * place}%)`;
      // What can't be seen isn't there, for a screen reader or the Tab key either.
      [...land.querySelectorAll<SVGElement>('.peak69')].forEach((peak, i) => (peak.style.display = Math.abs(i - place) < 1.5 ? '' : 'none'));
      for (const one of track.querySelectorAll<HTMLElement>(':scope > .card')) {
        const gone = Math.abs(Number(one.dataset['i']) - place) > 0.9;
        if (gone && one.contains(doc.activeElement)) lost = true;
        one.style.visibility = gone ? 'hidden' : '';
      }
      face(Math.round(Math.min(peaks.length - 1, Math.max(0, place))));
    }
    /** Names the section home is showing: in the chip, in the dots, and on their buttons. */
    function face(i: number) {
      if (i === faced) return;
      const turned = faced >= 0;
      faced = i;
      if (i === here) find('.ridge')?.removeAttribute('aria-hidden');
      else find('.ridge')?.setAttribute('aria-hidden', 'true');
      el.querySelectorAll('.dots69 i').forEach((dot, k) => dot.classList.toggle('on', k === i));
      for (const [id, to] of [['before', i - 1], ['after', i + 1]] as const) {
        const step = find<HTMLButtonElement>(`#${id}`);
        if (!step) continue;
        // Not `disabled`, which would drop the keyboard's place at the last section.
        step.setAttribute('aria-disabled', String(!peaks[to]));
        step.setAttribute('aria-label', peaks[to] ? nameOf(to) : 'No more sections');
      }
      if (turned) nameChip(i);
    }
    function nameChip(i: number) {
      const chip = find('#course');
      const words = chip?.querySelector('span');
      if (!chip || !words) return;
      const now = doc.createElement('span');
      now.className = 'now69';
      now.textContent = peaks[i]?.name ?? '';
      words.replaceWith(now);
      chip.setAttribute('aria-label', `${nameOf(i)}. Open the course`);
    }
    const along = slide({
      el, range: '.range69', clock, signal: ctx.signal, still,
      may: () => !playing,
      apart: () => (find('.range69')?.clientWidth ?? RIDGE.width) * STRIDE,
      show: showRange,
      rested: (at) => {
        // A drag that began on Start stopped its ring.
        if (at === here) {
          find('#start')?.classList.remove('down57c');
          shownAt = clock.elapsed();
        }
        if (at !== stood) ctx.live.say(at === here ? nameOf(at) : `${nameOf(at)}. ${peaks[at]?.title ?? ''}`);
        stood = at;
        if (lost) find<HTMLElement>(`.track69 > [data-i="${at}"] :is(a, button)`)?.focus({ preventScroll: true });
        lost = false;
      },
    });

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
      // Home stays as it is while Start is on its way into the lesson.
      if (playing || going) return;
      const view = read();
      if (keyOf(view) === drawn) return;
      keepFocus(el, () => paint(view));
      ring();
    }

    /** What is still to come of whatever home is playing. */
    let coming: Cancel[] = [];
    const after = (ms: number, run: () => void) => void coming.push(clock.after(ms, run));

    /** Home is at rest, with everything played. */
    function rest(view: View) {
      playing = false;
      drawStreak(el, view.streak);
      refresh();
      ring();
    }

    /** The stop inks and pops with its note, the butter runs on, and the flag lands. With `leave`, the butter waits, and that says what happens next. */
    function playStop(view: View, stop: number, leave: (() => void) | null) {
      const points = stopPoints(stopNotes(view.up.section));
      // Past the last stop there's no butter until it has run there.
      find('.range69')?.classList.add('pours69');
      const before = litIn(view);
      before.delete(stop);
      // Where the flag was: the first stop not done before this lesson.
      const was = points.findIndex((_, i) => !before.has(i));
      const from = fillTo(points, was);
      const to = fillTo(points, view.up.stop);
      drawRidge(view, before, null, from);
      after(inkAt, () => {
        const late = sound.latency() * 1000;
        // The butter runs from 1.15 to 1.85 s after the ink, and the flag lands where it ends. In a move it lands with the move's end.
        const usual = sound.cues.times.fill.flag;
        const flag = leave ? (LEAVE + (still() ? 0 : MOVE.pour + FLAG)) / 1000 : usual;
        sound.cues.fill(stopNotes(view.up.section)[stop] ?? 72, 0, flag);
        haptics.play('homeRun', { from: (SETTLE + POUR) / 1000 + flag - usual, to: flag });
        after(late, () => ink(stop));
        after(late + SETTLE, () => find(`.ridge .stop[data-i="${stop}"] .dot`)?.setAttribute('r', '5.5'));
        after(late + SETTLE + POUR, () => {
          find('.halo35')?.classList.add('gone');
          if (!leave) sweep(from, to);
        });
        if (leave) after(late + LEAVE, leave);
        else after(late + SETTLE + POUR + SWEEP, () => {
          drawRidgeAtRest(view);
          find('.range69')?.classList.remove('pours69');
        });
      });
    }
    /** The first visit is over: the butter comes in from past the screen's left side, and plants the flag on the first stop. */
    function playFirst(view: View) {
      const { notes, lit, fill } = atRest(view);
      drawRidge(view, lit, null, 0);
      find('#streak')?.classList.remove('begun63');
      // The card the visit won drops into the Songbook tab.
      sound.cues.slot(DROP / 1000);
      const flag = (FIRST + COMES) / 1000;
      sound.cues.fill(notes[0] ?? 72, 0, flag, false);
      haptics.play('homeRun', { from: FIRST / 1000, to: flag });
      const late = sound.latency() * 1000;
      after(late + FIRST, () => sweep(0, fill, COMES));
      after(late + FIRST + COMES, () => {
        drawRidgeAtRest(view);
        find('.here')?.classList.add('plants62');
      });
      after(FIRST + COMES + BEGINS, () => begin(view));
    }
    /** The first visit lights two of the streak's three keys, so the first lesson lights the last one. */
    function begin(view: View) {
      const late = sound.latency() * 1000;
      const chip = find<HTMLElement>('#streak');
      if (!chip || !view.streak.headStart) return rest(view);
      sound.cues.headStart();
      haptics.play('headStart');
      const step = sound.cues.times.headStart.step * 1000;
      [...chip.querySelectorAll('.ic .g')].slice(0, 2).forEach((key, i) => after(late + step * i, () => key.classList.add('down15')));
      after(late + step + BEGUN, () => rest(view));
    }
    function ink(stop: number) {
      const group = find<SVGElement>(`.ridge .stop[data-i="${stop}"]`);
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
      const strand = find(`.ridge .strand[data-i="${stop}"]`);
      strand?.removeAttribute('stroke-dasharray');
      strand?.setAttribute('opacity', '1');
    }
    /** The butter's edge runs from one x to another, easing in and out with the whoosh. */
    function sweep(from: number, to: number, takes = SWEEP) {
      const edge = find('.sweep');
      if (!edge) return;
      if (still()) return edge.setAttribute('width', String(to));
      let began = -1;
      const step = (now: number) => {
        if (began < 0) began = now;
        const k = Math.min(1, (now - began) / takes);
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

    /** Home moves on to the next section. `view` is that section's home, and `lights` says the chip is to light after it. */
    function moveOn(view: View, from: SectionSpec, lights: boolean) {
      const ended = () => {
        shownAt = clock.elapsed();
        saySection(view);
        if (lights) after(LAST, () => lightChip(view));
        after(lights ? LAST + CHIP_DONE : FADE, () => rest(view));
      };
      const old = find('.ridge');
      if (!old || still()) {
        keepFocus(el, () => paint(view));
        if (lights) drawStreak(el, view.streak, true);
        return ended();
      }
      // The butter is still at the last stop, and the new ridge has no flag and no stop to tap yet.
      const all = atRest(finishedView(view, from));
      const was = { ...all, fill: fillTo(stopPoints(all.notes), all.notes.length - 1) };
      const next = { ...atRest(view), flag: null };
      const pan = doc.createElement('div');
      pan.className = 'ridge pan';
      pan.style.left = old.getAttribute('style')?.replace('left:', '') ?? '';
      const range = find<HTMLElement>('.range69');
      const first = course.sections.indexOf(from);
      pan.innerHTML = moveDrawing(was, next);
      const drawing = pan.firstElementChild as SVGElement;
      const butter = drawing.querySelector('.sweep');
      const show = (ms: number) => {
        const now = moveAt(ms, was, next);
        drawing.style.transform = now.transform;
        butter?.setAttribute('width', String(now.butter));
        range?.style.setProperty('--sky', skyAt(sky + first + now.slid));
      };
      drawing.style.width = `${MOVE_WIDTH}%`;
      show(0);
      old.replaceWith(pan);
      let began = -1;
      const step = (now: number) => {
        if (began < 0) began = now;
        show(now - began);
        if (now - began < MOVE.pour && pan.isConnected) clock.frame(step);
      };
      clock.frame(step);
      // Halfway, the words on the chip and the card become the next section's.
      const halfway = MOVE.lead + MOVE.slide / 2;
      after(halfway - 250, () => {
        find('#course')?.classList.add('turning');
        find('.card')?.classList.add('gone');
      });
      after(halfway, () => {
        find('.card')?.classList.add('named');
        el.querySelectorAll('.dots69 i').forEach((dot, i) => dot.classList.toggle('on', i === first + 1));
        const chip = find('#course');
        const words = chip?.querySelector('span');
        if (!chip || !words) return;
        words.textContent = view.up.section.title;
        chip.setAttribute('aria-label', chipName(view.up.section));
        chip.classList.remove('turning');
      });
      after(MOVE.pour + FLAG, () => {
        drawRange(view);
        find('.here')?.classList.add('lands');
      });
      after(MOVE.pour + FLAG + START, () => {
        const card = find<HTMLElement>('.card');
        if (!card) return;
        hideNext(card, false);
        card.querySelector('.closed')?.remove();
        card.classList.remove('closing', 'named', 'gone');
        card.classList.add('opening');
        ended();
      });
    }
    const saySection = ({ up }: View) => ctx.live.say(`Section ${numberOf(up.section)}, ${up.section.title}`);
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
      const start = target?.closest<HTMLElement>('#start');
      if (start && (along.moving || clock.elapsed() - shownAt < DOUBLE_TAP)) return event.preventDefault();
      if (start && going) return event.preventDefault();
      if (start && !(event.metaKey || event.ctrlKey || event.shiftKey)) {
        // Started here, inside the tap, so the lesson's sound plays. Safari starts sound nowhere else.
        sound.wake();
        const to = read().up.route;
        // The button's outline grows into the lesson, and the card's words go as it leaves them.
        going = pressInto(el, clock, start, () => ctx.nav.go(to), el.querySelectorAll('.track69 > .card:not(.away69) > :is(small, h2)'));
        if (going) event.preventDefault();
        return;
      }
      if (target?.closest('.away69 button')) return along.go(here);
      const step = target?.closest<HTMLButtonElement>('.step69');
      if (step && !playing) return along.go(along.at + (step.id === 'before' ? -1 : 1));
      const stop = target?.closest<SVGElement>('.land69 [data-m]');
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

    watchCourses(el, ctx, course, 'home', () => {
      const range = find<HTMLElement>('.sky69');
      turned?.leave(range ? { range: { html: range.innerHTML, sky: doc.defaultView?.getComputedStyle(range).backgroundColor ?? '' } } : {});
    });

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
      const chipAt = stop >= 0 ? inkAt - INK + CHIP : inkAt;
      if (lights) drawStreak(el, view.streak, true);
      if (stop >= 0) playStop(view, stop, closing && (() => moveOn(next, closing, lights)));
      // Where the notes land: the stop about to ink, or the streak when no stop does.
      if (flown) (stop >= 0 ? find(`.ridge .stop[data-i="${stop}"] .dot`) : find('#streak'))?.setAttribute('data-lands', '');
      // A move lights the chip itself, once it's over.
      if (closing) skips();
      else {
        if (lights) after(chipAt, () => lightChip(view));
        after(lights ? chipAt + CHIP_DONE : inkAt + SETTLE + POUR + SWEEP + 400, () => rest(view));
      }
    } else if (ended?.run.kind === 'warmup' && next.up.stop === 0 && !still()) {
      playing = true;
      playFirst(view);
    } else ring();
    if (left) arriveBy(el, ctx, course);
    if (left?.range) turnRange(el, ctx, left.range);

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
