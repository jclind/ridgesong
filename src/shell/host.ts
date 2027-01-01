/**
 * The controller host. It mounts one screen at a time into one element, hands it its
 * `ctx`, and tears it down in the order CONTRACTS.md gives: the screen's own `dispose`,
 * then the signal, the clock, the sound, the haptics, the live region, and the element.
 *
 * After a screen is disposed, nothing it kept can act: its timers never fire, and a call
 * it makes through `ctx` to move, speak, sound, or buzz does nothing. The one call that
 * still works is `store.record`, because dropping an answer is worse than saving it late.
 */
import type { Account } from '../core/account';
import type { Clock, Ctx, Dispose, Haptics, Mount, Navigation, Piano, Reminders, Route, Sound } from '../core/controller';
import type { Store } from '../core/storage';
import { ProgressPausedError } from '../core/storage';
import { screenClock } from './clock';
import type { Live } from './live';

/** The one thing the host does to the screen's element. */
export interface HostElement {
  replaceChildren(): void;
}

export interface HostDeps<Any extends Route> {
  readonly el: HostElement;
  readonly nav: Navigation<Any>;
  /** Where a failed mount lands. A failure there stops recovery. */
  readonly home: Any;
  readonly store: Store;
  /** The app's clock. Each screen gets its own view of it. */
  readonly clock: Clock;
  /** A fresh sound for one screen, as `engine.screen()` gives. */
  readonly sound: () => Sound;
  readonly live: Live;
  readonly haptics: Haptics;
  readonly piano?: Piano;
  readonly reminders: Reminders;
  readonly account: Account;
  /** Told when a screen throws from `mount` or `dispose`. The host carries on either way. */
  readonly problem?: (what: 'mount' | 'dispose', error: unknown) => void;
}

export interface Host<Any extends Route> {
  /** Disposes the screen on show, if any, then mounts `mount` for `route`. */
  show<Here extends Any>(mount: Mount<Here, Any>, route: Here): void;
  /** Disposes the screen on show and leaves the element empty. Safe to call twice. */
  dispose(): void;
  /** The route of the screen on show, or null. */
  route(): Any | null;
  /** The haptics of the screen on show, which do nothing once it is gone. For the shared button tick. */
  haptics(): Haptics;
}

const NOTHING = () => {};

/** `target`, with every method a no-op once `gone` says so. Values that are not functions pass through. */
function untilGone<T extends object>(target: T, gone: () => boolean): T {
  return new Proxy(target, {
    get(of, key, receiver) {
      const value: unknown = Reflect.get(of, key, receiver);
      if (typeof value === 'function') return (...args: unknown[]) => (gone() ? undefined : (value as (...a: unknown[]) => unknown).apply(of, args));
      if (typeof value === 'object' && value !== null && !Array.isArray(value)) return untilGone(value, gone);
      return value;
    },
  });
}

export function createHost<Any extends Route>(deps: HostDeps<Any>): Host<Any> {
  let teardown: Dispose | null = null;
  let recovering = false;
  let onShow: Any | null = null;
  let haptics: Haptics = { tap: NOTHING, notify: NOTHING, play: NOTHING, stop: NOTHING };

  const dispose = () => {
    const run = teardown;
    teardown = null;
    onShow = null;
    run?.();
  };

  return {
    show(mount, route) {
      if (!deps.store.writable()) return;
      dispose();
      let gone = false;
      const isGone = () => gone;
      const abort = new AbortController();
      const clock = screenClock(deps.clock, () => deps.store.writable());
      const sound = deps.sound();
      const ctx: Ctx<typeof route, Any> = {
        route,
        nav: {
          go: (to, options) => void ((gone && !options?.afterErase) || deps.nav.go(to, options)),
          back: (to) => void (gone || deps.nav.back(to)),
          href: (to) => deps.nav.href(to),
        },
        store: deps.store,
        clock: clock.clock,
        sound: untilGone(sound, isGone),
        live: untilGone(deps.live, isGone),
        haptics: untilGone(deps.haptics, isGone),
        ...(deps.piano ? { piano: deps.piano } : {}),
        reminders: deps.reminders,
        account: deps.account,
        signal: abort.signal,
      };
      haptics = ctx.haptics;
      let disposeScreen: Dispose = NOTHING;
      onShow = route;
      teardown = () => {
        try {
          disposeScreen();
        } catch (error) {
          deps.problem?.('dispose', error);
        }
        // From here on the screen is gone: whatever it still holds can do nothing.
        gone = true;
        abort.abort();
        clock.cancelAll();
        sound.hush();
        deps.haptics.stop();
        deps.live.clear();
        deps.el.replaceChildren();
      };
      try {
        const made = mount(deps.el as unknown as HTMLElement, ctx);
        // A screen that moved on while it was still mounting is already torn down. Its own dispose runs now.
        if (gone) made();
        else disposeScreen = made;
      } catch (error) {
        if (error instanceof ProgressPausedError) return;
        deps.problem?.(gone ? 'dispose' : 'mount', error);
        if (!gone) {
          dispose();
          if (!recovering && route.name !== deps.home.name) {
            recovering = true;
            try {
              deps.nav.go(deps.home, { replace: true });
            } finally {
              recovering = false;
            }
          }
        }
      }
    },
    dispose,
    route: () => onShow,
    haptics: () => haptics,
  };
}
