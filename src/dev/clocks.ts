/**
 * Clocks for tests and scripted runs. A screen only ever sees `Clock` through `ctx.clock`,
 * so swapping one of these in is all it takes to drive time by hand.
 *
 * Nothing here ships: `src/dev` is loaded only outside a production build.
 */
import type { Cancel, Clock } from '../core/controller';

/** One frame at 60 a second, in milliseconds. */
export const FRAME_MS = 1000 / 60;

export interface Pending {
  /** `after` timers that have not fired or been canceled. */
  readonly timers: number;
  /** `every` timers that have not been canceled. */
  readonly intervals: number;
  /** `frame` callbacks waiting for the next frame. */
  readonly frames: number;
}

export interface FakeClock extends Clock {
  /**
   * Moves time forward by `ms`, firing every timer and frame that comes due, in order.
   * The device clock and the steady clock move together. Frames fire on a fixed grid,
   * one every `FRAME_MS`, and only while a callback is waiting.
   */
  advance(ms: number): void;
  /** Jumps the device clock to `epochMs`, as a learner changing the date would. The steady clock and every timer stay put. */
  setNow(epochMs: number): void;
  /** Jumps the device clock by whole days, forward or back. */
  shiftDays(days: number): void;
  /** What is still waiting. All zeros means nothing is left running. */
  pending(): Pending;
  /** Cancels everything waiting, as a host does when it disposes a screen. */
  cancelAll(): void;
}

interface Timer {
  readonly id: number;
  due: number;
  /** The gap for an `every` timer, or `null` for one that fires once. */
  readonly repeat: number | null;
  readonly run: () => void;
}

const DAY_MS = 86_400_000;
/** A timer loop this long inside one `advance` is a bug in the code under test, not a slow test. */
const MOST_FIRINGS = 1_000_000;

/** A clock that only moves when told to. `startAt` is the device clock's first reading, epoch milliseconds. */
export function createFakeClock(startAt: number): FakeClock {
  let device = startAt;
  let steady = 0;
  let ids = 0;
  const timers = new Map<number, Timer>();
  /** Each waiting frame callback, with the frame boundary it was asked for. */
  const frames = new Map<number, { readonly due: number; readonly run: (elapsed: number) => void }>();

  const add = (ms: number, repeat: number | null, run: () => void): Cancel => {
    const id = ++ids;
    // A gap under zero or not a number is treated as none, as the browser's timers treat it.
    // An `every` with no gap would never let time pass, so it steps one millisecond.
    const least = repeat === null ? 0 : 1;
    const gap = Number.isFinite(ms) && ms > least ? ms : least;
    timers.set(id, { id, due: steady + gap, repeat: repeat === null ? null : gap, run });
    return () => void timers.delete(id);
  };

  const nextTimer = (): Timer | null => {
    let first: Timer | null = null;
    for (const timer of timers.values()) if (first === null || timer.due < first.due || (timer.due === first.due && timer.id < first.id)) first = timer;
    return first;
  };
  /** The first frame boundary after `from`. A frame asked for exactly on a boundary waits for the next one. */
  const nextFrameAt = (from: number) => (Math.floor(from / FRAME_MS + 1e-9) + 1) * FRAME_MS;

  const moveTo = (time: number) => {
    device += time - steady;
    steady = time;
  };

  return {
    now: () => device,
    elapsed: () => steady,
    after: (ms, run) => add(ms, null, run),
    every: (ms, run) => add(ms, ms, run),
    frame(run) {
      const id = ++ids;
      // The boundary is fixed when the frame is asked for, so a timer that fires on the same boundary first can't push it a frame later.
      frames.set(id, { due: nextFrameAt(steady), run });
      return () => void frames.delete(id);
    },
    advance(ms) {
      if (!(ms >= 0)) throw new Error('advance takes zero or more milliseconds');
      const end = steady + ms;
      for (let fired = 0; ; fired++) {
        if (fired > MOST_FIRINGS) throw new Error('a timer keeps rescheduling itself with no gap');
        const timer = nextTimer();
        const timerDue = timer && timer.due <= end ? timer.due : Infinity;
        let frameAt = Infinity;
        for (const waiting of frames.values()) if (waiting.due < frameAt) frameAt = waiting.due;
        const frameDue = frameAt <= end ? frameAt : Infinity;
        if (timerDue === Infinity && frameDue === Infinity) break;
        if (timer && timerDue <= frameDue) {
          moveTo(Math.max(steady, timerDue));
          if (timer.repeat === null) timers.delete(timer.id);
          else timer.due = steady + timer.repeat;
          timer.run();
        } else {
          moveTo(Math.max(steady, frameDue));
          // Callbacks asked for during this frame wait for the next one, as in a browser. One
          // canceled by an earlier callback of the same frame is gone from the map by its turn.
          const due = [...frames].filter(([, waiting]) => waiting.due <= frameDue);
          for (const [id, waiting] of due) if (frames.delete(id)) waiting.run(steady);
        }
      }
      moveTo(end);
    },
    setNow(epochMs) {
      device = epochMs;
    },
    shiftDays(days) {
      device += days * DAY_MS;
    },
    pending() {
      let once = 0;
      let repeating = 0;
      for (const timer of timers.values()) {
        if (timer.repeat === null) once += 1;
        else repeating += 1;
      }
      return { timers: once, intervals: repeating, frames: frames.size };
    },
    cancelAll() {
      timers.clear();
      frames.clear();
    },
  };
}

/**
 * A real clock with its date moved. Timers and frames are the base clock's own, so
 * animations run as they do for a learner, and only `now` is shifted. `offsetMs` is read
 * on every call, so a scripted run can move the date while the page is open.
 */
export function shiftClock(base: Clock, offsetMs: () => number): Clock {
  return {
    now: () => base.now() + offsetMs(),
    elapsed: () => base.elapsed(),
    after: (ms, run) => base.after(ms, run),
    every: (ms, run) => base.every(ms, run),
    frame: (run) => base.frame(run),
  };
}
