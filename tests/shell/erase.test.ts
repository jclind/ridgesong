import { expect, it } from 'vitest';
import type { Sound } from '../../src/core/controller';
import { ERASE_KEY } from '../../src/core/storage';
import { createFakeClock } from '../../src/dev/clocks';
import { startShell } from '../../src/shell';
import { createStore } from '../../src/store/store';
import { origin } from '../support/origin';

const draft = { type: 'end', run: { kind: 'warmup', id: 'first' }, result: 'completed' } as const;

function page(hash: string) {
  const doc: { createElement: () => object } = { createElement: () => node() };
  const node = () => Object.assign(new EventTarget(), {
    ownerDocument: doc, dataset: {}, classList: { remove() {} }, scrollTop: 0, inert: false,
    replaceChildren() {}, append() {}, setAttribute() {}, querySelectorAll: () => [], scrollTo() {}, focus() {},
  });
  let reloads = 0;
  const location = { hash, pathname: '/', search: '', reload: () => { reloads++; } };
  const history = {
    state: null as unknown,
    replaceState(state: unknown, _title: string, url: string) { this.state = state; location.hash = '#' + (url.split('#')[1] ?? ''); },
    pushState(state: unknown, title: string, url: string) { this.replaceState(state, title, url); },
  };
  const win = Object.assign(new EventTarget(), { document: doc, location, history, scrollY: 0, scrollTo() {} }) as unknown as Window;
  const app = node() as unknown as HTMLElement;
  return { win, app, location, reloads: () => reloads };
}

it('opens the first page with nothing saved when an erased device reloads at an old lesson address', async () => {
  const home = origin();
  const store = await createStore({ backend: home.tab(), now: () => 0 });
  store.record('theory', draft);
  await store.settled();
  await store.erase();
  const fresh = await createStore({ backend: home.tab(), now: () => 0 });
  const view = page('#/lesson?lesson=four-chord&run=old-sitting&section=three-chords');
  const mounted: string[] = [];
  const shell = startShell({ ...view, clock: createFakeClock(0), store: fresh, sound: () => ({ hush() {} }) as Sound, screens: {
    first: () => { mounted.push('first'); return () => {}; },
    lesson: () => { mounted.push('lesson'); return () => {}; },
  } });
  expect(shell.current()).toEqual({ name: 'first' });
  expect(view.location.hash).toBe('#/first');
  expect(mounted).toEqual(['first']);
  expect(fresh.carried()).toEqual([]);
  shell.stop();
});

it('stops a timer safely when the generation moves inside its callback', async () => {
  const home = origin();
  const store = await createStore({ backend: home.tab(), now: () => 0 });
  store.record('theory', draft);
  await store.settled();
  const view = page('#/');
  const clock = createFakeClock(0);
  let advanced = false;
  const shell = startShell({ ...view, clock, store, sound: () => ({ hush() {} }) as Sound, screens: {
    home: (_el, ctx) => {
      ctx.clock.after(10, () => {
        home.texts.set(ERASE_KEY, JSON.stringify({ id: 'next' }));
        store.record('theory', draft);
        advanced = true;
      });
      return () => {};
    },
  } });
  expect(() => clock.advance(20)).not.toThrow();
  expect(advanced).toBe(false);
  expect(view.app.inert).toBe(false);
  expect(store.carried()).toHaveLength(0);
  shell.stop();
});
