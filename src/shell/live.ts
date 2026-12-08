/**
 * The page's one live region: two lines a screen reader speaks and nobody sees, one for
 * news that can wait and one for news that cannot. A screen says something through
 * `ctx.live` and never makes a live region of its own.
 */
import type { Clock, LiveRegion } from '../core/controller';

/** The one thing asked of each line's element. */
export interface LiveLine {
  textContent: string | null;
}

/** How long a line is left empty before the new words go in, so the same words said twice are spoken twice. */
export const LIVE_GAP = 60;

export interface Live extends LiveRegion {
  /** Empties both lines, when a screen leaves, so its last words are not read on the next one. */
  clear(): void;
}

export function createLive(lines: { readonly polite: LiveLine; readonly assertive: LiveLine }, clock: Pick<Clock, 'after'>): Live {
  const waiting: { polite: (() => void) | null; assertive: (() => void) | null } = { polite: null, assertive: null };
  return {
    say(text, urgency = 'polite') {
      const line = lines[urgency];
      waiting[urgency]?.();
      // A screen reader speaks a change. Words equal to the last ones are no change, so the line is emptied first.
      line.textContent = '';
      waiting[urgency] = clock.after(LIVE_GAP, () => {
        waiting[urgency] = null;
        line.textContent = text;
      });
    },
    clear() {
      for (const urgency of ['polite', 'assertive'] as const) {
        waiting[urgency]?.();
        waiting[urgency] = null;
        lines[urgency].textContent = '';
      }
    },
  };
}

/** Makes the two lines inside `parent`. They take no room and cannot be seen. */
export function mountLive(parent: HTMLElement, clock: Pick<Clock, 'after'>): Live {
  const line = (urgency: 'polite' | 'assertive') => {
    const el = parent.ownerDocument.createElement('div');
    el.className = 'liveline';
    el.setAttribute('aria-live', urgency);
    el.setAttribute('aria-atomic', 'true');
    if (urgency === 'assertive') el.setAttribute('role', 'alert');
    else el.setAttribute('role', 'status');
    parent.append(el);
    return el;
  };
  return createLive({ polite: line('polite'), assertive: line('assertive') }, clock);
}
