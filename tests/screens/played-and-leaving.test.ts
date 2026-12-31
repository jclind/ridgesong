import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Account, AccountState } from '../../src/core/account';
import type { Haptics, Navigation, Sound } from '../../src/core/controller';
import type { Store } from '../../src/core/storage';
import { webReminders } from '../../src/core/web';
import { THEORY } from '../../src/courses';
import { createFakeClock } from '../../src/dev/clocks';
import { firstMount } from '../../src/first';
import { homeMount } from '../../src/home';
import { PLAYED, settingsMount } from '../../src/settings';
import { createHost } from '../../src/shell/host';
import { createLive } from '../../src/shell/live';
import { createRouter } from '../../src/shell/router';
import type { RouterPage } from '../../src/shell/router';
import { HOME, appRoute } from '../../src/shell/routes';
import type { AppRoute } from '../../src/shell/routes';
import { SLIDE, slideOn } from '../../src/shell/slide';
import { CUE_TIMES } from '../../src/sound/cues';
import { youMount } from '../../src/you';
import { day, done } from '../support/log';

const NOW = Date.parse('2026-12-23T15:00:00Z');

/** Minimal DOM-like element matching tests/screens/account-pages.test.ts. */
class MiniElement {
  id = '';
  className = '';
  type = '';
  href = '';
  disabled = false;
  inert = false;
  textContent = '';
  readonly dataset: Record<string, string> = {};
  readonly attrs = new Map<string, string>();
  readonly children: MiniElement[] = [];
  parent: MiniElement | null = null;
  private html = '';
  private readonly listeners = new Map<string, Set<(event: unknown) => void>>();
  readonly ownerDocument: MiniDocument;

  constructor(readonly tagName: string, doc: MiniDocument) {
    this.ownerDocument = doc;
  }

  get innerHTML(): string {
    return this.html;
  }

  set innerHTML(value: string) {
    this.html = value;
    this.children.length = 0;
  }

  readonly classList = {
    add: (...names: string[]) => {
      const set = new Set(this.className.split(/\s+/).filter(Boolean));
      for (const name of names) set.add(name);
      this.className = [...set].join(' ');
    },
    remove: (...names: string[]) => {
      const set = new Set(this.className.split(/\s+/).filter(Boolean));
      for (const name of names) set.delete(name);
      this.className = [...set].join(' ');
    },
    contains: (name: string) => this.className.split(/\s+/).includes(name),
  };

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
    if (name === 'id') this.id = value;
  }

  removeAttribute(name: string): void {
    this.attrs.delete(name);
    if (name === 'id') this.id = '';
  }

  append(...nodes: MiniElement[]): void {
    for (const node of nodes) {
      node.parent = this;
      this.children.push(node);
    }
  }

  replaceChildren(...nodes: MiniElement[]): void {
    this.children.length = 0;
    this.html = '';
    this.append(...nodes);
  }

  remove(): void {
    if (!this.parent) return;
    const at = this.parent.children.indexOf(this);
    if (at >= 0) this.parent.children.splice(at, 1);
    this.parent = null;
  }

  contains(other: MiniElement | null): boolean {
    for (let cur = other; cur !== null; cur = cur.parent) if (cur === this) return true;
    return false;
  }

  focus(): void {
    this.ownerDocument.activeElement = this;
  }

  closest(selector: string): MiniElement | null {
    const id = selector.startsWith('#') ? selector.slice(1) : null;
    if (id !== null && this.id === id) return this;
    for (let cur = this.parent; cur !== null; cur = cur.parent) {
      if (id !== null && cur.id === id) return cur;
    }
    return null;
  }

  querySelector(selector: string): MiniElement | null {
    const idMatch = /^#([\w-]+)$/.exec(selector) ?? /^\[id="([^"]+)"\]$/.exec(selector);
    const clsMatch = /^\.([\w-]+)$/.exec(selector);
    const walk = (node: MiniElement): MiniElement | null => {
      for (const child of node.children) {
        if (idMatch && child.id === idMatch[1]) return child;
        if (clsMatch && child.classList.contains(clsMatch[1] ?? '')) return child;
        const deeper = walk(child);
        if (deeper) return deeper;
      }
      return null;
    };
    const found = walk(this);
    if (found) return found;
    if (clsMatch && this.html.includes(`class="${clsMatch[1]}"`)) {
      const box = new MiniElement('div', this.ownerDocument);
      box.className = clsMatch[1] ?? '';
      this.append(box);
      return box;
    }
    return null;
  }

  querySelectorAll(selector: string): MiniElement[] {
    if (selector === ':scope > .left62') return this.children.filter((child) => child.classList.contains('left62'));
    if (selector === '[id]') {
      const out: MiniElement[] = [];
      const walk = (node: MiniElement) => {
        for (const child of node.children) {
          if (child.id) out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
    }
    return [];
  }

  cloneNode(deep = false): MiniElement {
    const copy = new MiniElement(this.tagName, this.ownerDocument);
    copy.id = this.id;
    copy.className = this.className;
    copy.html = this.html;
    if (deep) copy.append(...this.children.map((child) => child.cloneNode(true)));
    return copy;
  }

  addEventListener(type: string, listener: (event: unknown) => void, options?: { signal?: AbortSignal }): void {
    if (options?.signal?.aborted) return;
    let list = this.listeners.get(type);
    if (!list) this.listeners.set(type, (list = new Set()));
    list.add(listener);
    options?.signal?.addEventListener('abort', () => list.delete(listener));
  }

  clickId(id: string): void {
    const target = new MiniElement('button', this.ownerDocument);
    target.id = id;
    const event = { target, preventDefault: () => {} };
    for (const listener of [...(this.listeners.get('click') ?? [])]) listener(event);
  }
}

class MiniDocument {
  activeElement: MiniElement | null = null;
  readonly defaultView = { matchMedia: () => ({ matches: false }) };

  createElement(tag: string): MiniElement {
    return new MiniElement(tag, this);
  }

  addEventListener(): void {}
}

function fakeSound(): Sound {
  const noop = () => {};
  return {
    wake: noop,
    awake: true,
    now: () => 0,
    hush: noop,
    latency: () => 0,
    note: noop,
    cues: { right: noop, wrong: noop, fill: noop, card: noop, slot: noop, chip: noop, headStart: noop, five: noop, stats: noop, streak: noop, week: noop, barFull: noop, reveal: noop, climb: noop, lanterns: noop, beat: noop, question: noop, times: CUE_TIMES },
  };
}

const fakeHaptics: Haptics = { tap: () => {}, notify: () => {}, play: () => {}, stop: () => {} };

function fakeAccount(initial: AccountState, overrides: Partial<Pick<Account, 'signIn' | 'signOut' | 'signOutAndErase' | 'remove' | 'join' | 'prepare' | 'asksAgain'>> = {}) {
  let current = initial;
  const listeners = new Set<() => void>();
  const set = (next: AccountState) => {
    current = next;
    for (const changed of [...listeners]) changed();
  };
  const account: Account = {
    state: () => current,
    asksAgain: overrides.asksAgain ?? (() => false),
    prepare: overrides.prepare ?? (() => {}),
    signIn: overrides.signIn ?? (() => Promise.resolve({ ok: true })),
    signOut: overrides.signOut ?? (async () => set({ status: 'signed-out' })),
    signOutAndErase: overrides.signOutAndErase ?? (async () => { set({ status: 'signed-out' }); return { ok: true }; }),
    join: overrides.join ?? (() => Promise.resolve()),
    remove: overrides.remove ?? (async () => (set({ status: 'signed-out' }), { ok: true })),
    subscribe(changed) {
      listeners.add(changed);
      return () => void listeners.delete(changed);
    },
  };
  return { account, set };
}

function fakeStore(events = [done.warmup(day(14)), done.lesson(day(14))]): Store {
  return {
    writable: () => true,
    today: () => day(14),
    events: () => events,
    record: () => {
      throw new Error('unexpected record');
    },
    name: () => '',
    rename: (name) => name,
    erase: () => Promise.resolve(true),
    carried: () => [],
    merge: () => Promise.resolve(0),
    backupCode: () => Promise.resolve('rs1.code'),
    restore: () => Promise.resolve({ ok: true, added: 0 }),
    settled: () => Promise.resolve(),
    problem: () => null,
    subscribe: () => () => {},
  };
}

/** A router page whose `back()` delivers popstate asynchronously, as window.history.go() does in browsers. */
function asyncRouterPage(start = '#/you') {
  const entries: { hash: string; depth: number | null; trail?: readonly string[] }[] = [{ hash: start, depth: null }];
  let at = 0;
  let heard: (() => void) | null = null;
  const pendingBacks: number[] = [];
  const page: RouterPage = {
    hash: () => (entries[at]?.hash ?? '').replace(/^#/, ''),
    push(hash, depth, trail) {
      entries.splice(at + 1, Infinity, { hash, depth, ...(trail ? { trail: [...trail] } : {}) });
      at += 1;
    },
    replace(hash, depth, trail) {
      entries[at] = { hash, depth, ...(trail ? { trail: [...trail] } : {}) };
    },
    back(steps = 1) {
      pendingBacks.push(steps);
    },
    depth: () => entries[at]?.depth ?? null,
    trail: () => entries[at]?.trail ?? null,
    listen(changed) {
      heard = changed;
      return () => {
        heard = null;
      };
    },
  };
  return {
    page,
    entries,
    visit(hash: string) {
      entries.splice(at + 1, Infinity, { hash, depth: null });
      at += 1;
      heard?.();
    },
    flushBacks() {
      while (pendingBacks.length > 0) {
        const steps = pendingBacks.shift() ?? 1;
        if (at > 0) {
          at = Math.max(0, at - steps);
          heard?.();
        }
      }
    },
  };
}

const fullMarkup = (node: MiniElement): string => node.innerHTML + node.children.map(fullMarkup).join('');

let savedElement: unknown;
beforeAll(() => {
  savedElement = (globalThis as { Element?: unknown }).Element;
  (globalThis as { Element?: unknown }).Element = MiniElement;
});
afterAll(() => {
  (globalThis as { Element?: unknown }).Element = savedElement;
});

describe('the page for a learner who has played before, leaving an account page, and a slide that is cut short', () => {
  it('Played before sends a second account whose device has another account\'s progress to You to answer the question, not Home', async () => {
    const doc = new MiniDocument();
    const el = new MiniElement('div', doc);
    const clock = createFakeClock(NOW);
    const live = createLive({ polite: { textContent: '' }, assertive: { textContent: '' } }, clock);
    const { account, set } = fakeAccount({ status: 'signed-out' }, {
      signIn: async () => {
        set({ status: 'signed-in', id: 'bob', sync: 'starting' });
        return { ok: true };
      },
    });
    const routes: AppRoute[] = [];
    const nav: Navigation<AppRoute> = {
      go(to) {
        routes.push(to);
      },
      back() {},
      href: (to) => `#/${to.name}`,
    };
    const host = createHost<AppRoute>({ home: { name: 'home' }, el, nav, store: fakeStore(), clock, sound: fakeSound, live, haptics: fakeHaptics, reminders: webReminders, account });
    host.show(settingsMount({ course: THEORY, build: 'abc1234', contact: 'apps@jesselind.com', copy: () => Promise.resolve(true) }), { name: 'settings', params: { page: 'played' } });

    el.clickId('apple');
    await Promise.resolve();
    await Promise.resolve();

    // Sync finds another account's progress on this device and moves to 'asking'.
    set({ status: 'signed-in', id: 'bob', sync: 'asking' });

    // The question lives on You, not Home (and Home bounces a bare/warmup-only device straight back to First with no tab bar).
    expect(routes).toEqual([{ name: 'you' }]);
    host.dispose();
  });

  it('Played before does not get stuck forever on "Bringing your progress back." when sync settles before done runs or when already signed in', async () => {
    const doc = new MiniDocument();
    const el = new MiniElement('div', doc);
    const clock = createFakeClock(NOW);
    const live = createLive({ polite: { textContent: '' }, assertive: { textContent: '' } }, clock);
    // Sync finishes (or learner was already signed in after returning from an empty/offline attempt).
    const { account } = fakeAccount({ status: 'signed-in', id: 'alice', sync: 'ok' });
    const routes: AppRoute[] = [];
    const nav: Navigation<AppRoute> = {
      go(to) {
        routes.push(to);
      },
      back() {},
      href: (to) => `#/${to.name}`,
    };
    const host = createHost<AppRoute>({ home: { name: 'home' }, el, nav, store: fakeStore(), clock, sound: fakeSound, live, haptics: fakeHaptics, reminders: webReminders, account });
    host.show(settingsMount({ course: THEORY, build: 'abc1234', contact: 'apps@jesselind.com', copy: () => Promise.resolve(true) }), { name: 'settings', params: { page: 'played' } });

    // Learner taps Continue with Apple on Played before while already signed in (or sync settles before the tap's .then).
    el.clickId('apple');
    await Promise.resolve();
    await Promise.resolve();

    // Must not sit permanently on "Bringing your progress back." without moving on.
    const stuck = fullMarkup(el).includes('Bringing your progress back.') && routes.length === 0;
    expect(stuck).toBe(false);
    host.dispose();
  });

  it('Played before does not silently bounce an offline sign-in back to the first visit with no explanation', async () => {
    const doc = new MiniDocument();
    const el = new MiniElement('div', doc);
    const clock = createFakeClock(NOW);
    const live = createLive({ polite: { textContent: '' }, assertive: { textContent: '' } }, clock);
    const { account, set } = fakeAccount({ status: 'signed-out' }, {
      signIn: async () => {
        set({ status: 'signed-in', id: 'alice', sync: 'starting' });
        return { ok: true };
      },
    });
    const store = fakeStore([]); // Bare device on first visit.
    const settings = settingsMount({ course: THEORY, build: 'abc1234', contact: 'apps@jesselind.com', copy: () => Promise.resolve(true) });
    const home = homeMount({ course: THEORY });
    const first = firstMount({ course: THEORY });
    const nav: Navigation<AppRoute> = {
      go(to) {
        if (to.name === 'home') host.show(home, to);
        else if (to.name === 'first') host.show(first, to);
        else if (to.name === 'settings') host.show(settings, to);
      },
      back() {},
      href: (to) => `#/${to.name}`,
    };
    const host = createHost<AppRoute>({ home: { name: 'home' }, el, nav, store, clock, sound: fakeSound, live, haptics: fakeHaptics, reminders: webReminders, account });
    host.show(settings, { name: 'settings', params: { page: 'played' } });

    el.clickId('apple');
    await Promise.resolve();
    await Promise.resolve();

    // Sync cannot reach the server, so nothing came down.
    set({ status: 'signed-in', id: 'alice', sync: 'offline' });

    // Must not silently dump the learner back on the first visit's opening page with zero explanation.
    expect(host.route()?.name).not.toBe('first');
    host.dispose();
  });

  it('Played before says so when the account holds nothing, with a way on and the backup code, and goes home once progress is here', async () => {
    const doc = new MiniDocument();
    const el = new MiniElement('div', doc);
    const clock = createFakeClock(NOW);
    const live = createLive({ polite: { textContent: '' }, assertive: { textContent: '' } }, clock);
    const { account, set } = fakeAccount({ status: 'signed-in', id: 'alice', sync: 'starting' });
    const routes: AppRoute[] = [];
    const host = createHost<AppRoute>({ home: { name: 'home' }, el, nav: { go: (to) => void routes.push(to), back() {}, href: (to) => `#/${to.name}` }, store: fakeStore([]), clock, sound: fakeSound, live, haptics: fakeHaptics, reminders: webReminders, account });
    host.show(settingsMount({ course: THEORY, build: 'abc1234', contact: 'apps@jesselind.com', copy: () => Promise.resolve(true) }), { name: 'settings', params: { page: 'played' } });
    expect(fullMarkup(el)).toContain(PLAYED.wait);
    expect(fullMarkup(el)).not.toContain('id="foot-settings"');
    // The account is reached, and holds nothing.
    set({ status: 'signed-in', id: 'alice', sync: 'ok' });
    expect(routes).toEqual([]);
    expect(fullMarkup(el)).toContain(PLAYED.none);
    expect(fullMarkup(el)).not.toContain(PLAYED.wait);
    // There are no tabs yet, so this page is the way to signing out and deleting the account.
    expect(fullMarkup(el)).toContain('id="foot-settings" href="#/settings"');
    // It couldn't be reached: the page says that, and nothing about syncing.
    set({ status: 'signed-in', id: 'alice', sync: 'offline' });
    expect(fullMarkup(el)).toContain(PLAYED.away);
    for (const said of Object.values(PLAYED)) expect(said).not.toMatch(/sync/i);
    host.dispose();
  });

  it('You asks a second account its question in the middle of the first visit too, and goes back to the first visit once it is answered', () => {
    const doc = new MiniDocument();
    const el = new MiniElement('div', doc);
    const clock = createFakeClock(NOW);
    const live = createLive({ polite: { textContent: '' }, assertive: { textContent: '' } }, clock);
    const { account, set } = fakeAccount({ status: 'signed-in', id: 'bob', sync: 'asking' });
    const routes: AppRoute[] = [];
    // Nothing finished on the device: the first visit is not over.
    const host = createHost<AppRoute>({ home: { name: 'home' }, el, nav: { go: (to) => void routes.push(to), back() {}, href: (to) => `#/${to.name}` }, store: fakeStore([]), clock, sound: fakeSound, live, haptics: fakeHaptics, reminders: webReminders, account });
    host.show(youMount({ course: THEORY, build: 'abc1234', contact: 'apps@jesselind.com' }), { name: 'you' });
    expect(routes).toEqual([]);
    expect(fullMarkup(el)).toContain("Add this browser's progress?");
    // Answered no: signed out, with the first visit still to finish.
    set({ status: 'signed-out' });
    expect(routes).toEqual([{ name: 'first' }]);
    host.dispose();
  });

  it('Settings calls nav.back() only once when the account changes twice before async history navigation completes', () => {
    const doc = new MiniDocument();
    const el = new MiniElement('div', doc);
    const clock = createFakeClock(NOW);
    const live = createLive({ polite: { textContent: '' }, assertive: { textContent: '' } }, clock);
    const { account, set } = fakeAccount({ status: 'signed-in', id: 'alice', sync: 'ok' });
    const store = fakeStore();
    const settings = settingsMount({ course: THEORY, build: 'abc1234', contact: 'apps@jesselind.com', copy: () => Promise.resolve(true) });
    const you = youMount({ course: THEORY, build: 'abc1234', contact: 'apps@jesselind.com' });

    const { page, visit, flushBacks } = asyncRouterPage('#/you');
    const router = createRouter<AppRoute>({
      page,
      known: appRoute,
      home: HOME,
      show(route) {
        if (route.name === 'you') host.show(you, route);
        else if (route.name === 'settings') host.show(settings, route);
      },
    });
    const host = createHost<AppRoute>({ home: { name: 'home' }, el, nav: router.nav, store, clock, sound: fakeSound, live, haptics: fakeHaptics, reminders: webReminders, account });
    host.show(you, { name: 'you' });

    visit('#/settings');
    visit('#/settings?page=signout');
    expect(router.current()).toEqual({ name: 'settings', params: { page: 'signout' } });

    // Another tab signs Alice out and begins signing Bob in before popstate runs.
    set({ status: 'signed-out' });
    set({ status: 'signing-in' });
    flushBacks();

    // Should have gone back once to Settings, not twice past Settings to You.
    expect(router.current()).toEqual({ name: 'settings' });
    router.stop();
    host.dispose();
  });

  it('a slide into a route that immediately redirects does not leave two .left62 overlays or leak the inner timer', () => {
    const doc = new MiniDocument();
    const el = new MiniElement('div', doc);
    const clock = createFakeClock(NOW);
    el.innerHTML = '<p>Settings</p>';

    // Mirrors startShell sliding from Settings to settings?page=signout while signed out,
    // which synchronously redirects back to Settings (triggering a nested slideOn).
    slideOn(el as unknown as HTMLElement, clock, () => {
      el.replaceChildren();
      slideOn(el as unknown as HTMLElement, clock, () => {
        el.innerHTML = '<p>Settings again</p>';
      }, true);
    }, false);

    // Must not leave two .left62 pictures stacked on top of the screen.
    expect(el.querySelectorAll(':scope > .left62')).toHaveLength(1);

    // Advance 200 ms, then start a fresh slide; the leaked inner timer from t=0 must not cut this new slide short at t=SLIDE.
    clock.advance(200);
    slideOn(el as unknown as HTMLElement, clock, () => {
      el.innerHTML = '<p>Backup</p>';
    }, false);
    clock.advance(SLIDE - 200);
    expect(el.classList.contains('came62')).toBe(true);
  });
});
