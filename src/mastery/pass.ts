/**
 * A mastery test passed: the page goes dark, the card turns foil, and the tune plays. The
 * try was saved as its last answer was, so closing this page loses nothing, and it plays
 * only for a learner who came straight from that answer.
 */
import { cardFace } from '../cards/face';
import { handle } from '../cards/handle';
import { sectionFace } from '../cards/section';
import { onceHeard, playTune } from '../cards/tune';
import type { Cancel, Ctx } from '../core/controller';
import type { SectionSpec } from '../engine/course';
import { stillness } from '../shell/parts';
import { blur, blurStage, turnPlan } from './blur';

// In seconds after the hit: when the buttons come, when the tune starts, and when a card
// that was skipped to starts its own.
const BUTTONS = 0.7;
const TUNE = 2.6;
const SKIPPED = 0.5;
/** A tap this soon is the tail of the one that led here, in seconds. */
const GUARD = 0.45;
/** How a mastered card's plain tune rings, in seconds. */
const RINGS = { over: 0.35, least: 0.9, tail: 0.4 } as const;

const REPLAY = '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M3.5 9a5.5 5.5 0 1 0 1.8-4.1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M4.6 1.8v3.6h3.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export interface PassPageOptions {
  readonly section: SectionSpec;
  readonly right: number;
  readonly total: number;
  /** What the way on says: Open your songbook, or Continue when the streak page comes next. */
  readonly goes?: string;
  onLeave(): void;
}

export function passPage(el: HTMLElement, ctx: Ctx, { section, right, total, goes = 'Open your songbook', onLeave }: PassPageOptions): void {
  const { clock, sound, haptics, live, signal } = ctx;
  const still = stillness(el.ownerDocument);
  const tune = sectionFace(section, true);
  const card = `<div class="songcard14 v27 v34 shake34 turned40 card48"><i class="ring27" aria-hidden="true"></i><div class="act34"><div class="tilt34"><div class="flip">${cardFace(tune)}</div></div></div></div>`;
  el.innerHTML = `<i class="dim48" aria-hidden="true"></i><p class="newidea">Mastery test</p><h1 class="prompt first">${right} of ${total}</h1>${blurStage(card)}
    <div class="go tail end48"><button type="button" class="textbtn late48" id="again">${REPLAY}<span>Play it again</span></button><button type="button" class="pill wide late48" id="go">${goes}</button></div>`;
  const stage = el.querySelector<HTMLElement>('.stage48');
  const held = el.querySelector<HTMLElement>('.songcard14');
  const below = el.querySelector<HTMLElement>('.end48');
  if (!stage || !held || !below) return;

  // ---- The tune.
  let timers: Cancel[] = [];
  const later = (seconds: number, run: () => void) => void timers.push(clock.after(seconds * 1000, run));
  const unlight = () => el.querySelectorAll('.lit').forEach((stop) => stop.classList.remove('lit'));
  function play() {
    timers.forEach((cancel) => cancel());
    timers = [];
    sound.hush();
    unlight();
    onceHeard({ sound, clock, later }, () => playTune(tune, {
      ...RINGS, sound, later, end: unlight,
      stop: (i) => {
        unlight();
        el.querySelector(`.st[data-i="${i}"]`)?.classList.add('lit');
      },
    }));
  }

  // ---- The reveal. Its sound is asked for whole, and the picture runs as far behind it as the ear does.
  const times = sound.cues.times.reveal;
  const late = sound.latency();
  const reveal = blur(stage, turnPlan(times), still());
  const began = clock.elapsed() / 1000;
  const time = () => clock.elapsed() / 1000 - began;
  let landed = false;
  below.inert = true;
  el.classList.add('dimmed48');
  sound.cues.reveal();
  haptics.play('reveal', { build: times.build, hit: times.hit });

  /** The card is foil: the buttons come and the tune starts. `skipped` is for a tap that asked for it early. */
  function land(skipped: boolean) {
    if (landed) return;
    landed = true;
    el.classList.remove('dimmed48');
    if (!skipped) {
      stage?.classList.add('hit');
      held?.classList.add('landed');
    }
    live.say(`Mastered. ${right} of ${total} right.`);
    clock.after((skipped ? 0 : BUTTONS) * 1000, () => {
      if (below) below.inert = false;
      for (const button of el.querySelectorAll('.late48')) button.classList.add('in');
    });
    // The tune counts from the hit as it was asked for, since a note waits for the ear by itself.
    later(Math.max(0, skipped ? SKIPPED : TUNE - late), play);
  }
  const step = () => {
    if (skipping) return;
    const t = time() - late;
    const more = reveal.frame(Math.max(0, t));
    if (t >= times.hit) land(false);
    if (more) clock.frame(step);
  };
  let skipping = false;
  function skip(): boolean {
    if (landed || time() < GUARD) return false;
    skipping = true;
    sound.hush();
    haptics.stop();
    reveal.finish();
    land(true);
    return true;
  }
  step();

  // A tap, Enter, or Space goes straight to the foil card, and the rest of it presses nothing.
  let swallow = false;
  el.addEventListener('pointerdown', () => (swallow = skip()), { capture: true, signal });
  el.addEventListener('click', (event) => {
    if (!swallow) return;
    swallow = false;
    event.stopImmediatePropagation();
  }, { capture: true, signal });
  el.addEventListener('keydown', (event) => {
    if (event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return;
    if (skip()) event.preventDefault();
  }, { capture: true, signal });
  el.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('#again')) play();
    else if (target?.closest('#go')) onLeave();
  }, { signal });
  handle(held, signal, () => !landed, still);
}
