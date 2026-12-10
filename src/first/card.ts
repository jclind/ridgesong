/**
 * The card at the end of the first visit. It plays the rest of the tune, asks what it was,
 * and turns over on the right name. A wrong name goes gray and the guess goes on, so the
 * tune can't be lost. The right one saves the tune at once, before any of the motion.
 *
 * It plays by itself only when the learner came from Finish. Reloaded, it opens on the
 * question, silent, with a button to hear the tune.
 */
import { SHEEN, SPARKS, handle, level } from '../cards/handle';
import { cardRidge } from '../cards/ridge';
import type { Cancel } from '../core/controller';
import type { WarmupTune } from '../engine/course';
import { esc, stillness } from '../shell/parts';
import type { FirstCtx } from './keys';

// The right name, in seconds from the tap. The card shakes, flips at `flip`, and lands with
// the cue's chord. Then the songbook's strip arrives, its first slot fills, and the buttons come.
const LAND = 0.9;
const FLIP = 0.74;
const STRIP = LAND + 0.35;
const SLOT = LAND + 0.7;
const BUTTONS = LAND + 1;
/** The card can be handled again this long after it lands. */
const SETTLED = 0.45;
/** A tap this soon after the buttons change was meant for what was there before, in ms. */
const DOUBLE_TAP = 450;
/** Slots in the strip: the first visit's tune, then one a section. */
const SLOTS = 13;

const REPLAY = '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M3.5 9a5.5 5.5 0 1 0 1.8-4.1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M4.6 1.8v3.6h3.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export interface CardPageOptions {
  readonly tune: WarmupTune;
  /** True when the learner came here from Finish. */
  readonly plays: boolean;
  /** True when an earlier guess was wrong. */
  readonly guessedWrong: boolean;
  onGuess(right: boolean): void;
  onDone(): void;
}

export function cardPage(el: HTMLElement, ctx: FirstCtx, { tune, plays, guessedWrong, onGuess, onDone }: CardPageOptions): void {
  const { clock, sound, live, haptics, signal } = ctx;
  const doc = el.ownerDocument;
  const still = stillness(doc);
  const notes = tune.notes.map(([midi]) => midi);
  const onsets = tune.notes.map((_, i) => tune.notes.slice(0, i).reduce((sum, [, beats]) => sum + beats, 0) * tune.beat);
  const total = tune.notes.reduce((sum, [, beats]) => sum + beats, 0) * tune.beat;
  let timers: Cancel[] = [];
  let missed = guessedWrong;
  let busy = false;
  let changedAt = -Infinity;

  const title = esc(tune.title);
  const top = '<div class="facetop"><span>Warm-up</span></div>';
  el.innerHTML = `<p class="newidea lead31">You played three notes</p><h1 class="prompt first titled" tabindex="-1">Here is the rest</h1>
    <div class="songcard14 v27 v34 shake34"><i class="ring27" aria-hidden="true"></i><span class="sparks27" aria-hidden="true">${SPARKS}</span><div class="act34"><div class="tilt34"><div class="flip">
      <div class="face front">${SHEEN}${top}<div class="qmark" aria-hidden="true">?</div>${cardRidge(notes, { label: 'The tune as a ridge' })}</div>
      <div class="face back" aria-hidden="true">${SHEEN}${top}<h2>${title}</h2><p>${esc(tune.words)}</p>${cardRidge(notes, { label: `${tune.title} as a ridge` })}</div>
    </div></div></div></div><div class="under33"></div><div class="below14"></div>`;
  const must = (selector: string): HTMLElement => {
    const found = el.querySelector<HTMLElement>(selector);
    if (!found) throw new Error(`The card page has no ${selector}`);
    return found;
  };
  const card = must('.songcard14');
  const heading = must('h1');
  const below = must('.below14');

  const later = (seconds: number, run: () => void) => void timers.push(clock.after(seconds * 1000, run));
  const unlight = () => el.querySelectorAll('.lit').forEach((stop) => stop.classList.remove('lit'));
  const quiet = () => {
    timers.forEach((cancel) => cancel());
    timers = [];
    sound.hush();
    unlight();
  };

  /** Plays the tune, each stop of the ridge growing as its note reaches the ear. `then` runs once it is over. */
  function playTune(then?: () => void) {
    quiet();
    const late = sound.latency();
    tune.notes.forEach(([midi, beats], i) => {
      const when = onsets[i] ?? 0;
      sound.note(midi, { when, length: Math.max(0.6, beats * tune.beat + 0.3), level: 0.22, shape: 'ring' });
      later(late + when, () => {
        unlight();
        el.querySelector(`.face:not([aria-hidden]) .st[data-i="${i}"]`)?.classList.add('lit');
      });
    });
    later(late + total + 0.3, () => {
      unlight();
      then?.();
    });
  }

  function show(html: string) {
    below.innerHTML = html;
    changedAt = clock.elapsed();
  }
  const again = (late: string) => `<button type="button" class="textbtn${late}" id="again">${REPLAY}<span>Play it again</span></button>`;

  function ask() {
    heading.textContent = 'Know this tune?';
    show(`<div class="opts" role="group" aria-label="Know this tune?">${tune.names.map((name, i) => `<button type="button" class="opt" data-h="own" data-name="${i}">${esc(name)}</button>`).join('')}</div>${again('')}`);
  }

  function guess(button: HTMLButtonElement, name: string, typed: boolean) {
    const right = name === tune.title;
    onGuess(right);
    if (right) return reveal(typed);
    missed = true;
    quiet();
    sound.cues.wrong(0.03);
    haptics.play('checkWrong');
    button.classList.add('no');
    button.disabled = true;
    live.say(`Not ${name}. Pick again.`);
    if (typed) el.querySelector<HTMLElement>('.opt:not(.no)')?.focus({ preventScroll: true });
  }

  function reveal(typed: boolean) {
    quiet();
    must('.under33').innerHTML = `<div class="strip late27 warm" role="img" aria-label="In your songbook: 1 tune"><div class="slots"><i class="new"></i>${'<i></i>'.repeat(SLOTS - 1)}</div><small>In your songbook</small></div>`;
    show(`<button type="button" class="pill wide late27" id="go">Continue</button>${again(' late27')}`);
    const strip = must('.strip');
    const next = must('#go');
    sound.cues.card(0.03);
    sound.cues.slot(SLOT + 0.07);
    haptics.play('claim', { land: LAND, slot: SLOT });
    if (typed) heading.focus({ preventScroll: true });
    // Pictures wait for the sound they go with to reach the ear.
    const late = sound.latency();
    const at = (seconds: number, run: () => void) => later(late + seconds, run);
    busy = true;
    level(card);
    at(LAND + SETTLED, () => (busy = false));
    if (!still()) {
      card.classList.add('shaking');
      at(FLIP, () => {
        card.classList.remove('shaking');
        card.classList.add('flipping', 'turned');
      });
    }
    at(LAND, () => {
      card.classList.add('turned', 'landed');
      card.classList.remove('flipping');
      must('.face.front').setAttribute('aria-hidden', 'true');
      must('.face.back').removeAttribute('aria-hidden');
      const verdict = missed ? "That's the one" : 'You knew it';
      heading.textContent = verdict;
      live.say(`${verdict}. ${tune.title} is in your songbook.`);
    });
    // What hasn't arrived yet takes no tap and no Enter.
    for (const part of [strip, next, must('#again')]) {
      part.inert = true;
      at(part === strip ? STRIP : BUTTONS, () => {
        part.inert = false;
        part.classList.add('in');
      });
    }
    at(SLOT, () => must('.slots .new').classList.add('in'));
    if (typed) at(BUTTONS + 0.02, () => {
      if (doc.activeElement === heading) next.focus({ preventScroll: true });
    });
  }

  for (const type of ['pointerdown', 'click', 'keydown'] as const) el.addEventListener(type, () => sound.wake(), { capture: true, signal });
  el.addEventListener('click', (event) => {
    const button = event.target instanceof Element ? event.target.closest('button') : null;
    if (!button || clock.elapsed() - changedAt < DOUBLE_TAP) return;
    if (button.id === 'again') return playTune();
    if (button.id === 'go') return onDone();
    const name = tune.names[Number(button.dataset['name'])];
    if (name !== undefined) guess(button, name, event.detail === 0);
  }, { signal });
  handle(card, signal, () => busy, still);

  if (!plays) return ask();
  live.say('Here is the rest.');
  playTune(() => {
    ask();
    live.say('Know this tune?');
  });
}
