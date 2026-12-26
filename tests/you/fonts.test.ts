import { describe, expect, it } from 'vitest';
import type { Ctx } from '../../src/core/controller';
import { noAccount, webReminders } from '../../src/core/web';
import { THEORY } from '../../src/courses';
import { createFakeClock } from '../../src/dev/clocks';
import type { AppRoute, YouRoute } from '../../src/shell/routes';
import type { Store } from '../../src/core/storage';
import { youMount } from '../../src/you';
import { day, done } from '../support/log';

describe("the name's size on You", () => {
  it('is measured again when the fonts have arrived: a font can make the name longer than its box with the box no wider', async () => {
    // A learner past the first visit, with a name.
    const store = { today: () => day(14), events: () => [done.warmup(day(14)), done.lesson(day(14))], name: () => 'Christopher', problem: () => null, subscribe: () => () => {} } as unknown as Store;
    // The heading is as wide as its row lets it be, 200 px, whatever it holds. Before the font arrives the name fits it exactly.
    const state = { arrived: false };
    const classes = new Set(['name98']);
    const heading = {
      get scrollWidth() {
        return classes.has('long98') ? 160 : state.arrived ? 215 : 200;
      },
      get clientWidth() {
        return classes.has('long98') ? 160 : 200;
      },
      classList: { add: (name: string) => void classes.add(name), remove: (name: string) => void classes.delete(name) },
    };
    const heard = new Set<() => void>();
    let ready: () => void = () => {};
    const node = () => ({ className: '', id: '', textContent: '', innerHTML: '', setAttribute() {}, removeAttribute() {}, append() {}, querySelector: () => null, insertAdjacentHTML() {} });
    const doc = {
      activeElement: null,
      fonts: {
        ready: new Promise<void>((resolve) => (ready = resolve)),
        addEventListener: (type: string, listener: () => void) => void (type === 'loadingdone' && heard.add(listener)),
        removeEventListener: (_type: string, listener: () => void) => void heard.delete(listener),
      },
      createElement: node,
      addEventListener() {},
      removeEventListener() {},
    };
    const el = { ownerDocument: doc, innerHTML: '', append() {}, addEventListener() {}, querySelector: (selector: string) => (selector === '.name98' ? heading : null) } as unknown as HTMLElement;
    const controller = new AbortController();
    const ctx = {
      route: { name: 'you' },
      nav: { go() {}, back() {}, href: () => '#/' },
      store,
      clock: createFakeClock(Date.parse('2026-12-26T15:00:00Z')),
      sound: {},
      live: { say() {}, clear() {} },
      haptics: { tap() {}, notify() {}, play() {}, stop() {} },
      reminders: webReminders,
      account: noAccount,
      signal: controller.signal,
    } as unknown as Ctx<YouRoute, AppRoute>;
    const dispose = youMount({ course: THEORY, build: 'abc1234', contact: 'apps@jesselind.com' })(el, ctx);
    expect(classes.has('long98')).toBe(false);
    // The font arrives. No box changed size, so nothing but the fonts says so.
    state.arrived = true;
    for (const listener of heard) listener();
    expect(classes.has('long98')).toBe(true);
    // And where the browser only keeps the promise, that does it too.
    classes.delete('long98');
    ready();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(classes.has('long98')).toBe(true);
    void dispose?.();
    expect(heard.size).toBe(0);
  });
});
