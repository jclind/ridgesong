import { describe, expect, it } from 'vitest';
import type { Haptics } from '../../src/core/controller';
import { createFakeClock } from '../../src/dev/clocks';
import { pageClock, screenClock } from '../../src/shell/clock';
import type { ClockPage } from '../../src/shell/clock';
import { LIVE_GAP, createLive } from '../../src/shell/live';
import { mountPress, pressPattern } from '../../src/shell/press';
import type { PressTarget } from '../../src/shell/press';

describe('a screen\'s clock', () => {
  it('runs timers, repeating timers, and frames off the clock under it', () => {
    const base = createFakeClock(0);
    const { clock, waiting } = screenClock(base);
    const seen: string[] = [];
    clock.after(100, () => seen.push('after'));
    const stop = clock.every(40, () => seen.push('every'));
    clock.frame((elapsed) => seen.push(`frame ${Math.round(elapsed)}`));
    expect(waiting()).toBe(3);
    base.advance(100);
    stop();
    base.advance(200);
    expect(seen).toEqual(['frame 17', 'every', 'every', 'after']);
    expect(waiting()).toBe(0);
  });

  it('cancelAll stops everything waiting and makes every later timer a no-op', () => {
    const base = createFakeClock(0);
    const { clock, cancelAll, waiting } = screenClock(base);
    const seen: string[] = [];
    clock.after(10, () => seen.push('after'));
    clock.every(10, () => seen.push('every'));
    clock.frame(() => seen.push('frame'));
    cancelAll();
    clock.after(1, () => seen.push('late'));
    clock.frame(() => seen.push('late frame'));
    base.advance(500);
    expect(seen).toEqual([]);
    expect(waiting()).toBe(0);
    expect(base.pending()).toEqual({ timers: 0, intervals: 0, frames: 0 });
  });

  it('a timer cancelled by another timer due at the same moment does not run', () => {
    const base = createFakeClock(0);
    const { clock } = screenClock(base);
    const seen: string[] = [];
    let cancelSecond = () => {};
    clock.after(10, () => { seen.push('first'); cancelSecond(); });
    cancelSecond = clock.after(10, () => seen.push('second'));
    base.advance(50);
    expect(seen).toEqual(['first']);
  });

  it('cancelling twice, or after the timer fired, is safe', () => {
    const base = createFakeClock(0);
    const { clock } = screenClock(base);
    const cancel = clock.after(10, () => {});
    base.advance(20);
    cancel();
    cancel();
    expect(base.pending().timers).toBe(0);
  });
});

describe("the page's clock", () => {
  it('passes each call to the page and cancels by the id it was given', () => {
    const calls: string[] = [];
    let frame: ((time: number) => void) | null = null;
    const page: ClockPage = {
      now: () => 1000,
      elapsed: () => 42,
      setTimeout: (_run, ms) => (calls.push(`setTimeout ${ms}`), 7),
      clearTimeout: (id) => void calls.push(`clearTimeout ${id}`),
      setInterval: (_run, ms) => (calls.push(`setInterval ${ms}`), 8),
      clearInterval: (id) => void calls.push(`clearInterval ${id}`),
      requestAnimationFrame: (run) => ((frame = run), calls.push('requestAnimationFrame'), 9),
      cancelAnimationFrame: (id) => void calls.push(`cancelAnimationFrame ${id}`),
    };
    const clock = pageClock(page);
    expect([clock.now(), clock.elapsed()]).toEqual([1000, 42]);
    clock.after(300, () => {})();
    clock.every(50, () => {})();
    let at = -1;
    const cancelFrame = clock.frame((elapsed) => (at = elapsed));
    (frame as unknown as (time: number) => void)(123456);
    // A frame is handed the steady clock, not the browser's own frame stamp.
    expect(at).toBe(42);
    cancelFrame();
    expect(calls).toEqual(['setTimeout 300', 'clearTimeout 7', 'setInterval 50', 'clearInterval 8', 'requestAnimationFrame', 'cancelAnimationFrame 9']);
  });
});

describe('the live region', () => {
  const rig = () => {
    const clock = createFakeClock(0);
    const lines = { polite: { textContent: '' as string | null }, assertive: { textContent: '' as string | null } };
    return { clock, lines, live: createLive(lines, clock) };
  };

  it('says a line politely unless told it cannot wait', () => {
    const { clock, lines, live } = rig();
    live.say('Right.');
    live.say('Sound is off.', 'assertive');
    clock.advance(LIVE_GAP);
    expect(lines).toEqual({ polite: { textContent: 'Right.' }, assertive: { textContent: 'Sound is off.' } });
  });

  it('empties the line before the words go in, so the same words said twice are a change each time', () => {
    const { clock, lines, live } = rig();
    live.say('Right.');
    clock.advance(LIVE_GAP);
    live.say('Right.');
    expect(lines.polite.textContent).toBe('');
    clock.advance(LIVE_GAP - 1);
    expect(lines.polite.textContent).toBe('');
    clock.advance(1);
    expect(lines.polite.textContent).toBe('Right.');
  });

  it('says only the last of two lines asked for at once', () => {
    const { clock, lines, live } = rig();
    live.say('One.');
    live.say('Two.');
    clock.advance(LIVE_GAP * 3);
    expect(lines.polite.textContent).toBe('Two.');
    expect(clock.pending().timers).toBe(0);
  });

  it('clear empties both lines and drops words still waiting', () => {
    const { clock, lines, live } = rig();
    live.say('Shown.');
    clock.advance(LIVE_GAP);
    live.say('Waiting.', 'assertive');
    live.clear();
    clock.advance(LIVE_GAP * 3);
    expect(lines).toEqual({ polite: { textContent: '' }, assertive: { textContent: '' } });
  });
});

/** An element as far as the press tick reads it: which selectors it matches, and what it sits inside. */
function target(own: string[], inside: Record<string, PressTarget> = {}, attributes: Record<string, string> = {}, disabled = false): PressTarget {
  const self: PressTarget = {
    matches: (selector) => own.includes(selector),
    closest: (selector) => (own.includes(selector) ? self : (inside[selector] ?? null)),
    getAttribute: (name) => attributes[name] ?? null,
    disabled,
  };
  return self;
}
const PRESSABLE = 'button, [role="button"], a.pill';
const SELECTS = '.tile, .seg button, [role="radio"], [role="tab"]';

describe('the shared button tick', () => {
  it('is a tap for a plain button, and for something inside one', () => {
    const button = target([PRESSABLE]);
    expect(pressPattern(button)).toBe('tap');
    expect(pressPattern(target([], { [PRESSABLE]: button }))).toBe('tap');
  });

  it('is the lighter pattern for a control that picks one of several', () => {
    expect(pressPattern(target([PRESSABLE, SELECTS]))).toBe('select');
  });

  it('is nothing for a disabled control, one inside something inert, one with its own pattern, a piano key, or plain text', () => {
    expect(pressPattern(target([PRESSABLE], {}, {}, true))).toBeNull();
    expect(pressPattern(target([PRESSABLE], {}, { 'aria-disabled': 'true' }))).toBeNull();
    expect(pressPattern(target([PRESSABLE], { '[inert]': target([]) }))).toBeNull();
    expect(pressPattern(target([PRESSABLE], {}, { 'data-h': 'own' }))).toBeNull();
    expect(pressPattern(target([PRESSABLE], { '.kb [data-m]': target([]) }))).toBeNull();
    expect(pressPattern(target([]))).toBeNull();
    expect(pressPattern(null)).toBeNull();
  });

  it('listens for a finger going down, sends the pattern to the haptics of the moment, and stops when told', () => {
    const sent: string[] = [];
    const haptics = { play: (name: string) => void sent.push(name) } as unknown as Haptics;
    let handler: ((event: Event) => void) | null = null;
    const calls: string[] = [];
    const el = {
      addEventListener: (type: string, listener: (event: Event) => void, capture: boolean) => ((handler = listener), calls.push(`add ${type} ${capture}`)),
      removeEventListener: (type: string, listener: (event: Event) => void, capture: boolean) => void calls.push(`remove ${type} ${capture} ${listener === handler}`),
    } as unknown as Pick<HTMLElement, 'addEventListener' | 'removeEventListener'>;
    const stop = mountPress(el, () => haptics);
    (handler as unknown as (event: Event) => void)({ target: target([PRESSABLE]) } as unknown as Event);
    (handler as unknown as (event: Event) => void)({ target: target([]) } as unknown as Event);
    expect(sent).toEqual(['tap']);
    stop();
    expect(calls).toEqual(['add pointerdown true', 'remove pointerdown true true']);
  });
});
