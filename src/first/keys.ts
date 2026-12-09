/**
 * The keyboard on the hello screen and under the dotted keys: 348 by 180, played by a tap
 * or by Enter and Space, with a lesson's press and haptic. Each tap wakes sound first,
 * because a browser starts it nowhere else.
 */
import type { Ctx } from '../core/controller';
import { keyboard, mountKeyFeel } from '../lesson/keys';
import type { AppRoute, FirstRoute } from '../shell/routes';

export type FirstCtx = Ctx<FirstRoute, AppRoute>;

export const SPOKEN = ['C', 'C sharp', 'D', 'E flat', 'E', 'F', 'F sharp', 'G', 'A flat', 'A', 'B flat', 'B'] as const;
/** A key's letter, as it is said. */
export const spoken = (midi: number): string => SPOKEN[midi % 12] ?? '';

export interface KeysState {
  readonly on: readonly number[];
  readonly dots?: readonly number[];
  /** Whether a keyboard can move onto the keys. */
  readonly focus?: boolean;
}

export interface FirstKeys {
  /** Draws the keys again. Focus stays on the key it was on, or goes to `focusOn` from there. */
  draw(state: KeysState, focusOn?: number): void;
  /** Whether keyboard focus is on one of the keys. */
  focused(): boolean;
}

/**
 * Wires the keys in `el`'s `#kb` and the page's one button, `#go`. `play` hears the key,
 * after its note has sounded.
 *
 * The button is heard on `el`, as the page after it listens there too. A listener on the
 * button itself would mount that page while the tap was still on its way up to `el`, and
 * the new page would take it for a tap of its own.
 */
export function firstKeys(el: HTMLElement, ctx: FirstCtx, play: (midi: number) => void, go: () => void): FirstKeys {
  const { sound, clock, haptics, signal } = ctx;
  for (const type of ['pointerdown', 'click', 'keydown'] as const) el.addEventListener(type, () => sound.wake(), { capture: true, signal });
  mountKeyFeel(el, clock, haptics, signal);
  const keyAt = (target: EventTarget | null) => (target instanceof Element ? target.closest<SVGElement>('#kb [data-m]') : null);
  el.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('#go')) return go();
    const key = keyAt(event.target);
    if (!key) return;
    const midi = Number(key.dataset['m']);
    sound.note(midi, { length: 1.6, level: 0.24 });
    play(midi);
  }, { signal });
  el.addEventListener('keydown', (event) => {
    const key = keyAt(event.target);
    if (!key || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    key.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  }, { signal });
  const focusedKey = () => keyAt(el.ownerDocument.activeElement);
  return {
    focused: () => focusedKey() !== null,
    draw({ on, dots = [], focus = true }, focusOn) {
      const kb = el.querySelector('#kb');
      if (!kb) return;
      const had = focusedKey()?.dataset['m'];
      kb.innerHTML = keyboard({ w: 348, h: 180, gap: 3, r: 7, label: 'Keyboard', on, dots, focus });
      for (const midi of dots) kb.querySelector(`g[data-m="${midi}"]`)?.setAttribute('aria-label', `${spoken(midi)}, the key with the dot`);
      if (had !== undefined) kb.querySelector<SVGElement>(`g[data-m="${focusOn ?? had}"][tabindex]`)?.focus({ preventScroll: true });
    },
  };
}
