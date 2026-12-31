/**
 * A checkpoint passed for the first time: the celebration, then the section's card, face
 * down. The learner hears the whole tune for the first time, says what it is, and the card
 * turns over.
 *
 * The celebration plays once, for a learner who came straight from the last question.
 * Reloaded, the page opens on the card, silent, as far along as it was.
 */
import { guessCard } from '../cards/guess';
import { sectionTune } from '../cards/section';
import type { Ctx } from '../core/controller';
import { lanternTimes } from '../core/lanterns';
import type { SectionSpec } from '../engine/course';
import { ICONS, stillness } from '../shell/parts';
import { lanterns, lanternsStill } from './lanterns';

export interface SectionCardOptions {
  readonly section: SectionSpec;
  /** The section's place in the course, from 1. */
  readonly number: number;
  /** How many tunes were in the songbook before this one. */
  readonly before: number;
  /** True when the learner came straight from the last question. */
  readonly plays: boolean;
  /** Whether they have named the tune already. */
  readonly named: boolean;
  /** Whether an earlier guess was wrong. */
  readonly missed: boolean;
  /** The day the section's mastery test opens, by its name. */
  readonly opens?: string;
  /** A name was picked: whether it was the tune's own, and the name. */
  onGuess(right: boolean, name: string): void;
  onNext(): void;
  onLeave(): void;
}

/** The card's small drawing, which the celebration ends on. */
const RIDGE = { radius: 4.5, pad: 12, inset: 12, weight: 2 } as const;
/** A tap this soon after the celebration starts is the tail of the one that started it, in seconds. */
const GUARD = 0.45;
/** With less motion, how long the celebration's still picture shows, in seconds. */
const STILL = 2.4;
// After the page has closed in on the card, in seconds: its words, its "?", and its button.
const WORDS = 0.15;
const ASKS = 0.35;
const BUTTON = 1;

export function sectionCard(el: HTMLElement, ctx: Ctx, options: SectionCardOptions): void {
  const { clock, sound, haptics, live, signal } = ctx;
  const doc = el.ownerDocument;
  const { section, number, plays } = options;
  const page = guessCard(el, ctx, {
    tune: sectionTune(section), top: `Key of ${section.key}`,
    above: `<div class="ltop"><button type="button" class="round" id="close" aria-label="Close">${ICONS.close}</button></div><p class="newidea">Section ${number}</p>`,
    heading: section.card.asks ?? 'What tune did you climb?', ridge: RIDGE, names: section.card.names, missed: options.missed, before: options.before,
    next: 'Keep your streak going', encore: true, ...(options.opens === undefined ? {} : { opens: options.opens }), style: { over: 0.35, least: 0.9, tail: 0.4 },
    onGuess: options.onGuess, onNext: options.onNext,
  });
  if (options.named) page.turned();
  else page.offer();

  let busy = false;
  el.addEventListener('click', (event) => {
    if (!busy && event.target instanceof Element && event.target.closest('#close')) options.onLeave();
  }, { signal });
  if (!plays || options.named) return;

  // ---- The celebration, over the card.
  busy = true;
  const ridge = page.card.querySelector<SVGSVGElement>('.face.front .mini');
  const parts = ['.ltop', '.newidea', '.titled', '.face.front .facetop', '.face.front .qmark', '.below14'].flatMap((selector) => el.querySelector<HTMLElement>(selector) ?? []);
  if (!ridge) return;
  const [bar, small, title, top, mark, below] = parts;
  const rest = [...el.children].filter((child): child is HTMLElement => 'inert' in child);
  for (const part of parts) part.style.opacity = '0';
  for (const child of rest) child.inert = true;

  const stops = section.lessons.length;
  const times = lanternTimes(sound.cues.times.lanterns, stops);
  const still = stillness(doc)();
  const show = lanterns(el, times, page.card, ridge);
  const fade = (part: HTMLElement | undefined, up = false) => {
    if (!part) return;
    part.style.opacity = '';
    if (!still) part.animate([{ opacity: 0, transform: up ? 'translateY(10px)' : 'none' }, { opacity: 1, transform: 'none' }], { duration: 350, easing: 'cubic-bezier(.2,.8,.2,1)' });
  };
  let landed = false;
  function land() {
    if (landed) return;
    landed = true;
    show.remove();
    clock.after(WORDS * 1000, () => {
      for (const part of [bar, small, title, top]) fade(part);
      live.say('What tune did you climb?');
    });
    sound.cues.question(ASKS + 0.02);
    clock.after((ASKS + sound.latency()) * 1000, () => fade(mark));
    clock.after(BUTTON * 1000, () => {
      fade(below, true);
      for (const child of rest) child.inert = false;
      busy = false;
    });
  }

  const late = sound.latency();
  const t0 = clock.elapsed() / 1000;
  const time = () => clock.elapsed() / 1000 - t0;
  sound.cues.lanterns(0, still, stops);
  live.say('You made it!');
  haptics.play('lanterns', still ? { bursts: [times.settled] } : { stops: times.stops, bursts: times.bursts, land: times.land, end: times.end });
  if (still) {
    show.frame(lanternsStill(times));
    clock.after(STILL * 1000, land);
  } else {
    show.frame(0);
    const step = () => {
      if (landed) return;
      // Every picture waits for its sound to reach the ear.
      const t = time() - late;
      if (t >= times.end) return land();
      show.frame(Math.max(0, t));
      clock.frame(step);
    };
    clock.frame(step);
  }

  // A tap, Enter, or Space goes straight to the card.
  let swallow = false;
  const skip = () => {
    if (landed || time() < GUARD) return false;
    sound.hush();
    haptics.stop();
    land();
    return true;
  };
  el.addEventListener('pointerdown', () => (swallow = skip()), { capture: true, signal });
  el.addEventListener('click', (event) => {
    // The rest of a tap that skipped it presses nothing.
    if (!swallow) return;
    swallow = false;
    event.stopImmediatePropagation();
  }, { capture: true, signal });
  el.addEventListener('keydown', (event) => {
    if (event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return;
    if (skip()) event.preventDefault();
  }, { capture: true, signal });
}
