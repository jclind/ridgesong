/**
 * A card won face down: the learner hears its tune, says what it is, and it turns over.
 * The end of the first visit and the end of a section each have one. A wrong name goes
 * gray and the guess goes on, so the tune can't be lost. The right one is handed to
 * `onGuess` at once, before any of the motion.
 */
import type { Cancel, Ctx } from '../core/controller';
import { tryProgress } from '../core/storage';
import { esc, stillness } from '../shell/parts';
import { SHEEN, SPARKS, handle, level } from './handle';
import { HOLLOW } from './opens';
import { cardRidge } from './ridge';
import type { CardRidge } from './ridge';
import { onceHeard, playTune, ridgeNotes } from './tune';
import type { CardTune, TuneStyle } from './tune';

// The right name, in seconds from the tap. Its button is pressed and lights, the other names
// go, and it leaps into the card's question mark, which it reaches at `LEAP`.
const LEAP = 0.85;
// Then, in seconds from there, the card shakes, flips at `FLIP`, and lands with the cue's
// chord. The songbook's strip arrives, its slot fills, and the buttons come.
const LAND = 0.9;
const FLIP = 0.74;
const STRIP = LAND + 0.35;
const SLOT = LAND + 0.7;
const BUTTONS = LAND + 1;
const TUNE = LAND + 1.3;
/** The card can be handled again this long after it lands. */
const SETTLED = 0.45;
/** A tap this soon after the buttons change was meant for what was there before, in ms. */
const DOUBLE_TAP = 450;
/** Slots in the strip: the first visit's tune, then one a section. */
const SLOTS = 13;

const REPLAY = '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M3.5 9a5.5 5.5 0 1 0 1.8-4.1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M4.6 1.8v3.6h3.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const PLAY = '<svg width="14" height="14" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1l9 5-9 5z" fill="currentColor"/></svg>';

export interface GuessCardOptions {
  readonly tune: CardTune & { readonly title: string; readonly words: string };
  /** The card's top line. */
  readonly top: string;
  /** The line over the heading, as markup, and the heading the page opens with. */
  readonly above: string;
  readonly heading: string;
  readonly ridge?: CardRidge;
  /** The names to pick from, the right one among them, in the order shown. */
  readonly names: readonly string[];
  /** Whether an earlier guess was wrong. */
  readonly missed: boolean;
  readonly style: TuneStyle;
  /** Tunes in the songbook before this one. */
  readonly before: number;
  /** The button after the turn. */
  readonly next: string;
  /** Whether the tune plays by itself once the card has turned. */
  readonly encore?: boolean;
  /** The day the card's mastery test opens, by its name, for a card whose test is still to open. It is said under the strip once the card has turned. */
  readonly opens?: string;
  /** A name was picked: whether it was the tune's own, and the name. */
  onGuess(right: boolean, name: string): void;
  onNext(): void;
}

export interface GuessCard {
  readonly card: HTMLElement;
  /** The box under the card that the buttons are in. */
  readonly below: HTMLElement;
  /** One button, which plays the tune and then asks. */
  offer(): void;
  /** Asks what the tune is. */
  ask(): void;
  /** The card already turned, with nothing moving. */
  turned(): void;
  /** Plays the tune. `then` runs once it is over. */
  play(then?: () => void): void;
  quiet(): void;
}

export function guessCard(el: HTMLElement, ctx: Pick<Ctx, 'clock' | 'sound' | 'live' | 'haptics' | 'signal'>, options: GuessCardOptions): GuessCard {
  const { tune, names, style, before } = options;
  const { clock, sound, live, haptics, signal } = ctx;
  const doc = el.ownerDocument;
  const still = stillness(doc);
  const notes = ridgeNotes(tune);
  let missed = options.missed;
  let timers: Cancel[] = [];
  let busy = false;
  let turned = false;
  let changedAt = -Infinity;

  const title = esc(tune.title);
  const top = `<div class="facetop"><span>${esc(options.top)}</span></div>`;
  el.innerHTML = `${options.above}<h1 class="prompt first titled" tabindex="-1">${esc(options.heading)}</h1>
    <div class="songcard14 v27 v34 shake34"><i class="ring27" aria-hidden="true"></i><span class="sparks27" aria-hidden="true">${SPARKS}</span><div class="act34"><div class="tilt34"><div class="flip">
      <div class="face front">${SHEEN}${top}<div class="qmark" aria-hidden="true">?</div>${cardRidge(notes, { ...options.ridge, label: 'The tune as a ridge' })}</div>
      <div class="face back" aria-hidden="true">${SHEEN}${top}<h2>${title}</h2><p>${esc(tune.words)}</p>${cardRidge(notes, { ...options.ridge, label: `${tune.title} as a ridge` })}</div>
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

  function play(then?: () => void) {
    quiet();
    playTune(turned ? tune : { ...tune, chords: [] }, {
      ...style, sound, later,
      stop: (i) => {
        unlight();
        el.querySelector(`.face:not([aria-hidden]) .st[data-i="${i}"]`)?.classList.add('lit');
      },
      end: () => {
        unlight();
        then?.();
      },
    });
  }
  /** Plays it from a tap, once sound has started. */
  function press() {
    quiet();
    onceHeard({ sound, clock, later }, () => play());
  }

  function show(html: string) {
    below.innerHTML = html;
    changedAt = clock.elapsed();
  }
  const again = (late: string) => `<button type="button" class="textbtn${late}" id="again">${REPLAY}<span>Play it again</span></button>`;

  function offer() {
    show(`<button type="button" class="pill wide playpill" id="play">${PLAY}<span>Play it</span></button>`);
  }
  function ask() {
    heading.textContent = 'Know this tune?';
    show(`<div class="opts" role="group" aria-label="Know this tune?">${names.map((name, i) => `<button type="button" class="opt" style="--i:${i}" data-h="own" data-name="${i}">${esc(name)}</button>`).join('')}</div>${again('')}`);
  }

  function guess(button: HTMLButtonElement, name: string, typed: boolean) {
    const right = name === tune.title;
    if (!tryProgress(() => options.onGuess(right, name))) return;
    if (right) return reveal(button, typed);
    missed = true;
    quiet();
    sound.cues.wrong(0.03);
    haptics.play('checkWrong');
    button.classList.add('no');
    button.disabled = true;
    live.say(`Not ${name}. Pick again.`);
    if (typed) el.querySelector<HTMLElement>('.opt:not(.no)')?.focus({ preventScroll: true });
  }

  const verdict = () => (missed ? "That's the one" : 'You knew it');
  /** The songbook's strip, its newest slot still empty, and the buttons. `late` is the class that keeps each hidden until its moment. */
  function after(late: string) {
    const slots = Array.from({ length: SLOTS }, (_, i) => `<i${i < before ? ' class="in warm"' : i === before ? ' class="new"' : ''}></i>`).join('');
    const when = options.opens === undefined ? '' : `<p class="when90${late}">${HOLLOW}<span>Mastery test opens ${esc(options.opens)}</span></p>`;
    must('.under33').innerHTML = `<div class="strip${late} warm" role="img" aria-label="In your songbook: ${before + 1} tune${before ? 's' : ''}"><div class="slots">${slots}</div><small>In your songbook</small></div>${when}`;
    show(`<button type="button" class="pill wide${late}" id="go">${esc(options.next)}</button>${again(late)}`);
  }
  function faceUp() {
    turned = true;
    card.classList.add('turned');
    must('.face.front').setAttribute('aria-hidden', 'true');
    must('.face.back').removeAttribute('aria-hidden');
    heading.textContent = verdict();
  }

  function reveal(button: HTMLElement, typed: boolean) {
    quiet();
    const leap = still() ? 0 : LEAP;
    sound.cues.card(0.03, leap);
    sound.cues.slot(leap + SLOT + 0.07);
    haptics.play('claim', { land: leap + LAND, slot: leap + SLOT });
    if (typed) heading.focus({ preventScroll: true });
    busy = true;
    level(card);
    if (!leap) return turn(typed);
    // The name leaves its place for the middle of the question mark.
    const from = button.getBoundingClientRect();
    const to = must('.qmark').getBoundingClientRect();
    button.style.setProperty('--dx', `${to.x + to.width / 2 - from.x - from.width / 2}px`);
    button.style.setProperty('--dy', `${to.y + to.height / 2 - from.y - from.height / 2}px`);
    button.classList.add('yes62');
    below.classList.add('named62');
    below.inert = true;
    later(sound.latency() + leap, () => {
      below.classList.remove('named62');
      below.inert = false;
      card.classList.add('struck62');
      turn(typed);
    });
  }
  /** The card turns over, from the moment the name reaches it. */
  function turn(typed: boolean) {
    after(' late27');
    const strip = must('.strip');
    const next = must('#go');
    // Pictures wait for the sound they go with to reach the ear.
    const late = still() ? sound.latency() : 0;
    const at = (seconds: number, run: () => void) => later(late + seconds, run);
    at(LAND + SETTLED, () => (busy = false));
    if (!still()) {
      card.classList.add('shaking');
      at(FLIP, () => {
        card.classList.remove('shaking');
        card.classList.add('flipping', 'turned');
      });
    }
    at(LAND, () => {
      card.classList.add('landed');
      card.classList.remove('flipping');
      faceUp();
      live.say(`${verdict()}. ${tune.title} is in your songbook.${options.opens === undefined ? '' : ` Its mastery test opens ${options.opens}.`}`);
    });
    // What hasn't arrived yet takes no tap and no Enter.
    for (const part of [strip, next, must('#again'), ...el.querySelectorAll<HTMLElement>('.when90')]) {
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
    if (options.encore) later(TUNE, () => play());
  }

  for (const type of ['pointerdown', 'click', 'keydown'] as const) el.addEventListener(type, () => sound.wake(), { capture: true, signal });
  el.addEventListener('click', (event) => {
    const button = event.target instanceof Element ? event.target.closest('button') : null;
    if (!button || clock.elapsed() - changedAt < DOUBLE_TAP) return;
    if (button.id === 'again') return press();
    if (button.id === 'play') {
      ask();
      live.say('Know this tune?');
      if (event.detail === 0) el.querySelector<HTMLElement>('.opt:not(.no)')?.focus({ preventScroll: true });
      return press();
    }
    if (button.id === 'go') return options.onNext();
    const name = names[Number(button.dataset['name'])];
    if (name !== undefined) guess(button, name, event.detail === 0);
  }, { signal });
  handle(card, signal, () => busy, still);

  return {
    card, below, offer, ask, play, quiet,
    turned() {
      card.classList.add('snap34');
      faceUp();
      after('');
      must('.slots .new').className = 'in';
    },
  };
}
