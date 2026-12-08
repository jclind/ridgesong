/**
 * Touch feedback that logs each pattern by name, for a build that is not production. The
 * web has no motor to play one, so this is how a check sees that a screen asked for the
 * right pattern at the right moment. The log has the shape the designs' own haptics keep,
 * `{ name, at }` on `window.__haptics`, so the parity checks read both sides alike.
 */
import type { Haptics } from '../core/controller';

interface Fired {
  readonly name: string;
  readonly at: number;
}

declare global {
  interface Window {
    __haptics?: Fired[];
  }
}

export function loggedHaptics(page: Window): Haptics {
  const log = (page.__haptics ??= []);
  const fire = (name: string) => {
    log.push({ name, at: Math.round(page.performance.now()) });
    if (log.length > 80) log.shift();
  };
  return {
    tap: () => fire('tap'),
    notify: (kind) => fire(kind),
    play: (name) => fire(name),
    stop: () => {},
  };
}
