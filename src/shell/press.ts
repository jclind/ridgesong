/**
 * What every plain button does as the finger goes down: a light tick. It is sent from one
 * place, so no screen has to remember it. A control that answers with its own pattern on
 * the tap, like Check, carries `data-h="own"` and is left alone. Piano keys have their own
 * tick, sent by the keyboard.
 */
import type { Haptics } from '../core/controller';

/** The part of an element this reads. */
export interface PressTarget {
  closest(selector: string): PressTarget | null;
  matches(selector: string): boolean;
  getAttribute(name: string): string | null;
  readonly disabled?: boolean;
}

/** Controls that tick. */
export const PRESSABLE = 'button, [role="button"], a.pill';
/** Controls that pick one of several, which get the lighter pattern. */
export const SELECTS = '.tile, .seg button, [role="radio"], [role="tab"]';

/** The pattern a finger down on `target` sends, or null for none. The names are the shell's haptic patterns. */
export function pressPattern(target: PressTarget | null): 'tap' | 'select' | null {
  if (!target || typeof target.closest !== 'function') return null;
  // The keyboard sends its own tick, with the key's own pattern.
  if (target.closest('.kb [data-m]')) return null;
  const control = target.closest(PRESSABLE);
  if (!control) return null;
  if (control.disabled || control.getAttribute('aria-disabled') === 'true' || control.closest('[inert]') || control.getAttribute('data-h') === 'own') return null;
  return control.matches(SELECTS) ? 'select' : 'tap';
}

/** Listens on `el` for a finger going down and sends the tick. Returns a function that stops it. */
export function mountPress(el: Pick<HTMLElement, 'addEventListener' | 'removeEventListener'>, haptics: () => Haptics): () => void {
  const down = (event: Event) => {
    const pattern = pressPattern(event.target as unknown as PressTarget | null);
    if (pattern) haptics().play(pattern);
  };
  el.addEventListener('pointerdown', down, true);
  return () => el.removeEventListener('pointerdown', down, true);
}
