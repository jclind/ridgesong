/**
 * The page's clock and timers, as the `Clock` a screen gets. This file and the sound
 * engine's page wiring are the only code in `src` that sets a timer on the page itself.
 */
import type { Cancel, Clock } from '../core/controller';
import { tryProgress } from '../core/storage';

/** The parts of a page a clock needs. A test passes stand-ins. */
export interface ClockPage {
  now(): number;
  elapsed(): number;
  setTimeout(run: () => void, ms: number): number;
  clearTimeout(id: number): void;
  setInterval(run: () => void, ms: number): number;
  clearInterval(id: number): void;
  requestAnimationFrame(run: (time: number) => void): number;
  cancelAnimationFrame(id: number): void;
}

export function webClockPage(win: Window): ClockPage {
  return {
    now: () => Date.now(),
    elapsed: () => win.performance.now(),
    setTimeout: (run, ms) => win.setTimeout(run, ms),
    clearTimeout: (id) => win.clearTimeout(id),
    setInterval: (run, ms) => win.setInterval(run, ms),
    clearInterval: (id) => win.clearInterval(id),
    requestAnimationFrame: (run) => win.requestAnimationFrame(run),
    cancelAnimationFrame: (id) => win.cancelAnimationFrame(id),
  };
}

export function pageClock(page: ClockPage): Clock {
  return {
    now: () => page.now(),
    elapsed: () => page.elapsed(),
    after(ms, run) {
      const id = page.setTimeout(run, ms);
      return () => page.clearTimeout(id);
    },
    every(ms, run) {
      const id = page.setInterval(run, ms);
      return () => page.clearInterval(id);
    },
    frame(run) {
      // A frame's own time is the page's steady clock, the same one `elapsed` reads.
      const id = page.requestAnimationFrame(() => run(page.elapsed()));
      return () => page.cancelAnimationFrame(id);
    },
  };
}

export interface ScreenClock {
  readonly clock: Clock;
  /** Cancels every timer and frame started through `clock` and still waiting, and makes every later one a no-op. */
  cancelAll(): void;
  /** How many timers and frames are waiting. */
  waiting(): number;
}

/**
 * One screen's view of a clock: it remembers what the screen started, so the host can
 * cancel all of it at dispose. After `cancelAll`, a timer the screen asks for never runs.
 */
export function screenClock(base: Clock, mayRun: () => boolean = () => true): ScreenClock {
  const live = new Set<Cancel>();
  let over = false;
  const track = (start: (run: () => void) => Cancel, once: boolean, run: () => void): Cancel => {
    if (over) return () => {};
    let cancel: Cancel = () => {};
    const stop: Cancel = () => {
      live.delete(stop);
      cancel();
    };
    cancel = start(() => {
      // A timer that was cancelled in the same turn it came due does not run.
      if (over || !live.has(stop)) return;
      if (once) live.delete(stop);
      if (mayRun()) tryProgress(run);
    });
    live.add(stop);
    return stop;
  };
  return {
    clock: {
      now: () => base.now(),
      elapsed: () => base.elapsed(),
      after: (ms, run) => track((step) => base.after(ms, step), true, run),
      every: (ms, run) => track((step) => base.every(ms, step), false, run),
      frame: (run) => {
        let time = 0;
        return track(
          (step) =>
            base.frame((elapsed) => {
              time = elapsed;
              step();
            }),
          true,
          () => run(time),
        );
      },
    },
    cancelAll() {
      over = true;
      for (const stop of [...live]) stop();
      live.clear();
    },
    waiting: () => live.size,
  };
}
