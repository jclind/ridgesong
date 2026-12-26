/**
 * The page the app opens on, the first time: its name, its ridge, and one button. The
 * button is here because a browser starts sound nowhere but inside a tap, and a phone can
 * take a second to do it. So this tap starts the sound, and the keyboard on the next page
 * never looks ready before it is.
 */
import { pill } from '../shell/parts';
import type { FirstCtx } from './keys';

/** The next page waits this long for sound, in ms, and then goes on without it. */
export const HOLD = 1500;
/** A wait shorter than this, in ms, shows nothing but the pressed button. */
export const UNSEEN = 150;

/** The speaker, with its waves as parts the stylesheet can move. */
const SPEAKER = '<svg class="speaker" width="22" height="18" viewBox="0 0 22 18" aria-hidden="true"><path d="M1.5 6.6h3L9 2.5v13l-4.5-4.1h-3z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path class="wave" d="M12.4 6.2a4 4 0 0 1 0 5.6"/><path class="wave" d="M15.2 3.8a7.4 7.4 0 0 1 0 10.4"/><path class="wave" d="M18 1.4a10.8 10.8 0 0 1 0 15.2"/></g></svg>';

/** The app icon's ridge, D, G, E, G, standing on the ground. It stretches to the space it has, so its heights keep their proportion. */
const LINE = 'M-40 394C-4 394 24 386 56 368C132 326 142 150 210 150C270 150 270 280.8 336 280.8C400 280.8 402 190 454 150C486 126 524 108 566 92';
const RIDGE = `<svg viewBox="0 96 512 344" preserveAspectRatio="none" aria-hidden="true"><g class="rise"><path d="${LINE}V460H-40Z" fill="var(--butter)"/><path d="${LINE}" fill="none" stroke="var(--ink)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></g></svg>`;

export function openingPage(el: HTMLElement, ctx: FirstCtx, next: () => void): void {
  const { sound, clock, signal } = ctx;
  // A learner with progress somewhere else has a backup code. In a build with accounts they may have an account in its place, and one page of Settings offers both.
  const back = ctx.account.state().status === 'unavailable' ? { href: ctx.nav.href({ name: 'settings', params: { page: 'backup' } }), label: 'I have a backup code' } : { href: ctx.nav.href({ name: 'settings', params: { page: 'played' } }), label: "I've played before" };
  el.innerHTML = `<a class="have79" id="have-code" href="${back.href}">${back.label}</a><h1 class="name61">Ridgesong</h1>
    <div class="hill61">${RIDGE}</div>
    <p class="prompt first lead61">Learn to hear and name chords</p>
    <p class="sub">Short lessons. No piano needed. Each section ends with a song you'll know.</p>
    <p class="sound61">${SPEAKER}Sound on</p>
    <div class="go12"></div>`;
  const button = pill(el.ownerDocument, { label: 'Get started', wide: true, id: 'go' });
  el.querySelector('.go12')?.append(button);
  // A context can say it runs before its clock moves, and nothing is heard until it does.
  const ready = () => sound.awake && sound.now() > 0;

  let pressed = false;
  // Heard on `el`: see `firstKeys`.
  el.addEventListener('click', (event) => {
    if (!(event.target instanceof Element) || !event.target.closest('#go')) return;
    sound.wake();
    if (pressed) return;
    pressed = true;
    if (ready()) return next();
    button.classList.add('pressed61');
    const from = clock.elapsed();
    clock.after(UNSEEN, () => {
      el.classList.add('waking61');
      button.innerHTML = `${SPEAKER}Turning sound on`;
    });
    const look = () => {
      if (ready() || clock.elapsed() - from >= HOLD) next();
      else clock.after(30, look);
    };
    clock.after(30, look);
  }, { signal });
}
