import { describe, expect, it } from 'vitest';
import { FRAME_MS, createFakeClock, shiftClock } from '../../src/dev/clocks';

const START = Date.parse('2026-12-08T15:00:00Z');

describe('the fake clock', () => {
  it('does not move until it is told to', () => {
    const clock = createFakeClock(START);
    const fired: string[] = [];
    clock.after(10, () => fired.push('after'));
    clock.frame(() => fired.push('frame'));
    expect(clock.now()).toBe(START);
    expect(clock.elapsed()).toBe(0);
    expect(fired).toEqual([]);
  });

  it('fires timers in the order they come due, and ties in the order they were set', () => {
    const clock = createFakeClock(START);
    const fired: string[] = [];
    clock.after(300, () => fired.push('c'));
    clock.after(100, () => fired.push('a'));
    clock.after(100, () => fired.push('b'));
    clock.advance(299);
    expect(fired).toEqual(['a', 'b']);
    clock.advance(1);
    expect(fired).toEqual(['a', 'b', 'c']);
  });

  it('shows each callback the time it was due at, not the end of the step', () => {
    const clock = createFakeClock(START);
    const seen: number[] = [];
    clock.after(40, () => seen.push(clock.elapsed(), clock.now() - START));
    clock.advance(1000);
    expect(seen).toEqual([40, 40]);
    expect(clock.elapsed()).toBe(1000);
    expect(clock.now()).toBe(START + 1000);
  });

  it('runs a timer set from inside a timer in the same step', () => {
    const clock = createFakeClock(START);
    const seen: number[] = [];
    clock.after(10, () => clock.after(10, () => seen.push(clock.elapsed())));
    clock.advance(25);
    expect(seen).toEqual([20]);
  });

  it('repeats an `every` timer until it is canceled', () => {
    const clock = createFakeClock(START);
    let count = 0;
    const cancel = clock.every(100, () => count++);
    clock.advance(350);
    expect(count).toBe(3);
    cancel();
    cancel();
    clock.advance(1000);
    expect(count).toBe(3);
  });

  it('a canceled timer never fires, and canceling after it fired is safe', () => {
    const clock = createFakeClock(START);
    let count = 0;
    const cancelEarly = clock.after(50, () => count++);
    const cancelLate = clock.after(60, () => count++);
    cancelEarly();
    clock.advance(100);
    cancelLate();
    expect(count).toBe(1);
  });

  it('fires frames on a 60 a second grid, each with the steady time of its frame', () => {
    const clock = createFakeClock(START);
    const seen: number[] = [];
    const loop = (elapsed: number) => {
      seen.push(elapsed);
      if (seen.length < 3) clock.frame(loop);
    };
    clock.frame(loop);
    clock.advance(100);
    expect(seen).toHaveLength(3);
    expect(seen[0]).toBeCloseTo(FRAME_MS, 6);
    expect(seen[1]).toBeCloseTo(2 * FRAME_MS, 6);
    expect(seen[2]).toBeCloseTo(3 * FRAME_MS, 6);
  });

  it('a frame asked for inside a frame waits for the next one', () => {
    const clock = createFakeClock(START);
    let inner = 0;
    clock.frame(() => clock.frame(() => inner++));
    clock.advance(FRAME_MS + 1);
    expect(inner).toBe(0);
    clock.advance(FRAME_MS);
    expect(inner).toBe(1);
  });

  it('a frame fires on its own boundary when a timer is due at the same instant', () => {
    const clock = createFakeClock(START);
    const fired: string[] = [];
    clock.frame((elapsed) => fired.push(`frame at ${elapsed.toFixed(2)}`));
    clock.after(FRAME_MS, () => fired.push('timer'));
    clock.advance(FRAME_MS);
    expect(fired).toEqual(['timer', `frame at ${FRAME_MS.toFixed(2)}`]);
  });

  it('a frame asked for by a timer on a boundary waits for the next boundary', () => {
    const clock = createFakeClock(START);
    const seen: number[] = [];
    clock.after(FRAME_MS, () => clock.frame((elapsed) => seen.push(elapsed)));
    clock.advance(FRAME_MS * 1.5);
    expect(seen).toEqual([]);
    clock.advance(FRAME_MS);
    expect(seen[0]).toBeCloseTo(2 * FRAME_MS, 6);
  });

  it('a frame callback can cancel another callback of the same frame', () => {
    const clock = createFakeClock(START);
    const fired: string[] = [];
    const cancels: (() => void)[] = [];
    clock.frame(() => {
      fired.push('first');
      cancels[0]?.();
    });
    cancels.push(clock.frame(() => fired.push('second')));
    clock.frame(() => fired.push('third'));
    clock.advance(FRAME_MS);
    expect(fired).toEqual(['first', 'third']);
  });

  it('cancelAll inside a frame callback stops the rest of that frame', () => {
    const clock = createFakeClock(START);
    const fired: string[] = [];
    clock.frame(() => {
      fired.push('first');
      clock.cancelAll();
    });
    clock.frame(() => fired.push('second'));
    clock.after(FRAME_MS * 2, () => fired.push('timer'));
    clock.advance(100);
    expect(fired).toEqual(['first']);
  });

  it('a canceled frame never fires', () => {
    const clock = createFakeClock(START);
    let count = 0;
    clock.frame(() => count++)();
    clock.advance(100);
    expect(count).toBe(0);
  });

  it('orders a timer and a frame by time', () => {
    const clock = createFakeClock(START);
    const fired: string[] = [];
    clock.after(20, () => fired.push('timer at 20'));
    clock.frame(() => fired.push('frame'));
    clock.after(10, () => fired.push('timer at 10'));
    clock.advance(30);
    expect(fired).toEqual(['timer at 10', 'frame', 'timer at 20']);
  });

  it('counts what is still waiting', () => {
    const clock = createFakeClock(START);
    clock.after(10, () => {});
    clock.after(500, () => {});
    const stop = clock.every(10, () => {});
    clock.frame(() => {});
    expect(clock.pending()).toEqual({ timers: 2, intervals: 1, frames: 1 });
    clock.advance(100);
    expect(clock.pending()).toEqual({ timers: 1, intervals: 1, frames: 0 });
    stop();
    expect(clock.pending()).toEqual({ timers: 1, intervals: 0, frames: 0 });
  });

  it('cancelAll leaves nothing waiting and nothing fires after it', () => {
    const clock = createFakeClock(START);
    let count = 0;
    clock.after(10, () => count++);
    clock.every(10, () => count++);
    clock.frame(() => count++);
    clock.cancelAll();
    expect(clock.pending()).toEqual({ timers: 0, intervals: 0, frames: 0 });
    clock.advance(1000);
    expect(count).toBe(0);
  });

  it('a date change moves the device clock and leaves the steady clock and the timers alone', () => {
    const clock = createFakeClock(START);
    let firedAt = -1;
    clock.after(100, () => (firedAt = clock.elapsed()));
    clock.setNow(START - 86_400_000);
    expect(clock.now()).toBe(START - 86_400_000);
    expect(clock.elapsed()).toBe(0);
    clock.advance(100);
    expect(firedAt).toBe(100);
    clock.shiftDays(3);
    expect(clock.now()).toBe(START + 2 * 86_400_000 + 100);
  });

  it('a timer with no gap fires at once in the next step, and an `every` of zero cannot hang a step', () => {
    const clock = createFakeClock(START);
    let once = 0;
    let many = 0;
    clock.after(0, () => once++);
    clock.after(-5, () => once++);
    clock.every(0, () => many++);
    clock.advance(10);
    expect(once).toBe(2);
    expect(many).toBe(10);
  });

  it('refuses to go backward', () => {
    const clock = createFakeClock(START);
    expect(() => clock.advance(-1)).toThrow();
    expect(() => clock.advance(Number.NaN)).toThrow();
  });
});

describe('the shifted clock', () => {
  it('moves only the date, and reads the offset on every call', () => {
    const base = createFakeClock(START);
    let offset = 0;
    const clock = shiftClock(base, () => offset);
    let fired = 0;
    clock.after(50, () => fired++);
    clock.frame(() => fired++);
    clock.every(40, () => fired++);
    expect(clock.now()).toBe(START);
    offset = 86_400_000;
    expect(clock.now()).toBe(START + 86_400_000);
    base.advance(60);
    expect(fired).toBe(3);
    expect(clock.elapsed()).toBe(60);
    expect(clock.now()).toBe(START + 86_400_000 + 60);
  });
});
