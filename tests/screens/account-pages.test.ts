import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAccount } from '../../src/account/session';
import type { Account, AccountResult, AccountState } from '../../src/core/account';
import type { Ctx, Haptics, Navigation, Sound } from '../../src/core/controller';
import type { EventDraft, Run } from '../../src/core/events';
import type { Store } from '../../src/core/storage';
import { ProgressPausedError } from '../../src/core/storage';
import { cleanName } from '../../src/core/name';
import { createHandoff } from '../../src/core/handoff';
import { webReminders } from '../../src/core/web';
import { THEORY } from '../../src/courses';
import { createFakeClock } from '../../src/dev/clocks';
import { offerPage } from '../../src/lesson-end/offer';
import { ASKS_AGAIN, LEAVING, UNDELETED, removeSaid } from '../../src/offer/words';
import { esc } from '../../src/shell/parts';
import { firstMount } from '../../src/first';
import { settingsMount } from '../../src/settings';
import { createHost } from '../../src/shell/host';
import { LIVE_GAP, createLive } from '../../src/shell/live';
import { addressOf, createRouter } from '../../src/shell/router';
import type { RouterPage } from '../../src/shell/router';
import { HOME, appRoute } from '../../src/shell/routes';
import type { AppRoute } from '../../src/shell/routes';
import { SLIDE, slideOn } from '../../src/shell/slide';
import { CUE_TIMES } from '../../src/sound/cues';
import { createStore } from '../../src/store/store';
import { startSync } from '../../src/sync';
import { youSays } from '../../src/tabs';
import { youMount } from '../../src/you';
import { lockKit } from '../support/kit';
import { day, done } from '../support/log';
import { fakeLocks, origin } from '../support/origin';
import { world } from '../support/servers';

const NOW = Date.parse('2026-12-23T15:00:00Z');
const run: Run = { kind: 'lesson', id: 'run-1', section: '1', lesson: 'chord-1' };
const answer: EventDraft = { type: 'answer', run, questionId: 'v1:spellChord:C:1', correct: true };

const until = async (doneCheck: () => boolean, what = 'it') => {
  for (let wait = 0; wait < 400 && !doneCheck(); wait++) await new Promise((resolve) => setTimeout(resolve, 1));
  expect(doneCheck(), what).toBe(true);
};
const rest = () => new Promise((resolve) => setTimeout(resolve, 25));

/** Minimal DOM-like element for running screen controllers and slideOn in Node. */
class MiniElement {
  id = '';
  className = '';
  type = '';
  value = '';
  selectionStart = 0;
  selectionEnd = 0;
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
  htmlWrites = 0;

  constructor(readonly tagName: string, doc: MiniDocument) {
    this.ownerDocument = doc;
  }

  get innerHTML(): string {
    return this.html;
  }

  set innerHTML(value: string) {
    this.htmlWrites += 1;
    this.html = value;
    this.children.length = 0;
    // Only the name controls need parsed markup in these mount checks.
    for (const match of value.matchAll(/<(input|form|button)[^>]*id="(name-[^"]+)"[^>]*>/g)) {
      const node = new MiniElement(match[1] ?? '', this.ownerDocument);
      node.id = match[2] ?? '';
      node.value = (/value="([^"]*)"/.exec(match[0])?.[1] ?? '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
      this.append(node);
    }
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

  insertAdjacentHTML(_where: string, markup: string): void {
    this.html += markup;
  }

  contains(other: MiniElement | null): boolean {
    for (let cur = other; cur !== null; cur = cur.parent) if (cur === this) return true;
    return false;
  }

  focus(): void {
    this.ownerDocument.activeElement = this;
  }

  select(): void {
    this.selectionStart = 0;
    this.selectionEnd = this.value.length;
  }

  setSelectionRange(start: number, end: number): void {
    this.selectionStart = start;
    this.selectionEnd = end;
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

  emit(type: string, target: MiniElement, key = '', isComposing = false): void {
    const event = { target, key, isComposing, preventDefault: () => {} };
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event);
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
    cues: { right: noop, wrong: noop, fill: noop, card: noop, slot: noop, chip: noop, headStart: noop, five: noop, stats: noop, streak: noop, week: noop, barFull: noop, reveal: noop, climb: noop, lanterns: noop, question: noop, times: CUE_TIMES },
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
    signOutAndErase: overrides.signOutAndErase ?? (async () => { set({ status: 'signed-out' }); return { ok: true, erased: true }; }),
    join: overrides.join ?? (() => Promise.resolve()),
    remove: overrides.remove ?? (async () => (set({ status: 'signed-out' }), { ok: true })),
    subscribe(changed) {
      listeners.add(changed);
      return () => void listeners.delete(changed);
    },
  };
  return { account, set };
}

function fakeRouterPage(start = '#/you') {
  const entries: { hash: string; depth: number | null }[] = [{ hash: start, depth: null }];
  let at = 0;
  let heard: (() => void) | null = null;
  const page: RouterPage = {
    hash: () => (entries[at]?.hash ?? '').replace(/^#/, ''),
    push(hash, depth) {
      entries.splice(at + 1, Infinity, { hash, depth });
      at += 1;
    },
    replace(hash, depth) {
      entries[at] = { hash, depth };
    },
    back() {
      if (at > 0) {
        at -= 1;
        heard?.();
      }
    },
    depth: () => entries[at]?.depth ?? null,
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
  };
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

let savedElement: unknown;
beforeAll(() => {
  savedElement = (globalThis as { Element?: unknown }).Element;
  (globalThis as { Element?: unknown }).Element = MiniElement;
});
afterAll(() => {
  (globalThis as { Element?: unknown }).Element = savedElement;
});

describe('You, Settings, and the offer, run as the host runs them', () => {
  it('shows the extra sign-in note only when the account says so, including on an open delete page', () => {
    const doc = new MiniDocument();
    const el = new MiniElement('div', doc);
    const clock = createFakeClock(NOW);
    const live = createLive({ polite: { textContent: '' }, assertive: { textContent: '' } }, clock);
    let asks = false;
    const signedIn = { status: 'signed-in', id: 'alice', sync: 'ok' } as const;
    const { account, set } = fakeAccount(signedIn, { asksAgain: () => asks });
    const host = createHost<AppRoute>({ home: { name: 'home' }, el, nav: { go: () => {}, back: () => {}, href: () => '#/' }, store: fakeStore(), clock, sound: fakeSound, live, haptics: fakeHaptics, reminders: webReminders, account });
    const settings = settingsMount({ course: THEORY, build: 'abc1234', contact: 'apps@jesselind.com', copy: () => Promise.resolve(true) });
    const markup = () => el.children.map((child) => child.innerHTML).join('');
    host.show(settings, { name: 'settings', params: { page: 'delete' } });
    expect(markup()).not.toContain('id="asks"');
    asks = true;
    set(signedIn);
    expect(markup()).toContain(`<p class="lead79" id="asks">${ASKS_AGAIN}</p>`);
    host.show(settings, { name: 'settings', params: { page: 'delete' } });
    expect(markup()).toContain('id="asks"');
    host.show(settings, { name: 'settings', params: { page: 'signout' } });
    expect(markup()).not.toContain('id="asks"');
    host.dispose();
  });

  it('Sign out and Delete account announcements are not cleared before the live region speaks them', async () => {
    for (const [page, expected] of [['signout', 'Signed out. Your progress is saved to your account.'], ['delete', 'Account deleted.']] as const) {
      const doc = new MiniDocument();
      const el = new MiniElement('div', doc);
      const clock = createFakeClock(NOW);
      const lines = { polite: { textContent: '' as string | null }, assertive: { textContent: '' as string | null } };
      const live = createLive(lines, clock);
      const { account } = fakeAccount({ status: 'signed-in', id: 'alice', sync: 'ok' });
      const store = fakeStore(page === 'signout' ? [] : undefined);
      // Settings' own words go when it does, so it leaves them for You to say on arriving, as the entry wires it.
      const said = createHandoff<string>();
      const settings = settingsMount({ course: THEORY, build: 'abc1234', contact: 'apps@jesselind.com', copy: () => Promise.resolve(true), said });
      const first = firstMount({ course: THEORY, said });
      const you = youMount({ course: THEORY, build: 'abc1234', contact: 'apps@jesselind.com', said });

      /** How the page asked to leave. It must ask to go back to You, so the router leaves Settings and this page behind. */
      const asked: string[] = [];
      const nav: Navigation<AppRoute> = {
        go(to) {
          asked.push(`go ${to.name}`);
          if (to.name === 'first') host.show(first, to);
          else if (to.name === 'you') host.show(you, to);
          else if (to.name === 'settings') host.show(settings, to);
        },
        // The router goes back to the You under Settings. Here there is no history, so You is shown in its place.
        back(to) {
          asked.push(`back ${to?.name ?? ''}`);
          if (to?.name === 'you') host.show(you, to);
        },
        href: (to) => `#/${to.name}`,
      };
      const host = createHost<AppRoute>({ home: { name: 'home' }, el, nav, store, clock, sound: fakeSound, live, haptics: fakeHaptics, reminders: webReminders, account });
      host.show(settings, { name: 'settings', params: { page } });

      el.clickId(page);
      await Promise.resolve();
      await Promise.resolve();
      clock.advance(LIVE_GAP + 10);

      expect(lines.polite.textContent, page).toContain(expected);
      // And they are on the page, for a learner who reads it.
      if (page === 'delete') {
        expect(el.innerHTML).toContain(`<p class="said79 good" id="arrived">${expected} Your progress is still in this browser.</p>`);
        expect(el.innerHTML).not.toContain('class="push99"');
      } else expect(el.innerHTML).not.toContain('id="arrived"');
      expect(asked, page).toEqual([page === 'delete' ? 'back you' : 'go first']);
      host.dispose();
    }
  });

  it('a lasting save failure still counts days and clears when storage cannot be written while reads still succeed', async () => {
    const w = world();
    const store = await createStore({ backend: origin().tab(), now: () => NOW, timeZone: 'America/New_York', locks: fakeLocks() });
    store.record('theory', answer);
    await store.settled();
    const keys = new Map<string, string>();
    const server = w.server(() => 'alice');
    const dayClock = { now: '2026-12-01' };
    let wake = () => {};
    let troubleWriteBlocked = true;

    const joined = {
      read: () => Promise.resolve(keys.get('device') ?? null),
      write: (uid: string) => Promise.resolve(void keys.set('device', uid)),
      clear: (uid: string) => Promise.resolve(void (keys.get('device') === uid && keys.delete('device'))),
    };
    const account = createAccount({
      store,
      server: () => Promise.resolve(server),
      sync: () =>
        Promise.resolve({
          start: (uid, remote) => startSync({ store, remote, account: uid, memory: { read: () => Promise.resolve(keys.get(`sync.${uid}`) ?? null), write: (text) => Promise.resolve(void keys.set(`sync.${uid}`, text)) }, device: joined, now: () => NOW }),
          ...lockKit(),
        }),
      forget: (uid) => Promise.resolve(void keys.delete(`sync.${uid}`)),
      device: joined,
      hint: {
        read: () => keys.get('hint') ?? null,
        write: (uid) => void (uid === null ? keys.delete('hint') : keys.set('hint', uid)),
      },
      wake(again) {
        wake = again;
        return () => {};
      },
      trouble: {
        // Storage is full: reads still succeed and return what was stored (null here), while writes throw QuotaExceededError.
        read: () => keys.get('trouble') ?? null,
        write(text) {
          if (troubleWriteBlocked) throw new Error('QuotaExceededError');
          if (text === null) keys.delete('trouble');
          else keys.set('trouble', text);
        },
        today: () => dayClock.now,
      },
    });

    await account.signIn();
    await until(() => {
      const s = account.state();
      return s.status === 'signed-in' && s.sync === 'ok';
    }, 'initial sync');

    // Three days of failed saves while storage cannot be written: the page should still hold the days and report lasting.
    w.events('uid-alice').fail('failed');
    for (const date of ['2026-12-02', '2026-12-03', '2026-12-04']) {
      dayClock.now = date;
      wake();
      await until(() => {
        const s = account.state();
        return s.status === 'signed-in' && s.sync === 'trouble';
      }, date);
      await rest();
    }
    expect(account.state()).toMatchObject({ status: 'signed-in', sync: 'trouble', lasting: { kind: 'failed', days: 3 } });
    // Storage takes a write again. The next try, on the same day, puts the days where a reload finds them.
    troubleWriteBlocked = false;
    wake();
    await rest();
    expect(JSON.parse(keys.get('trouble') ?? 'null')).toMatchObject({ days: ['2026-12-02', '2026-12-03', '2026-12-04'] });
    account.stop();
  });

  it('Back returns to You in one tap after an account is signed out from under Sign out or Delete account', () => {
    const doc = new MiniDocument();
    const el = new MiniElement('div', doc);
    const clock = createFakeClock(NOW);
    const live = createLive({ polite: { textContent: '' }, assertive: { textContent: '' } }, clock);
    const { account, set } = fakeAccount({ status: 'signed-in', id: 'alice', sync: 'ok' });
    const store = fakeStore();
    const settings = settingsMount({ course: THEORY, build: 'abc1234', contact: 'apps@jesselind.com', copy: () => Promise.resolve(true) });
    const you = youMount({ course: THEORY, build: 'abc1234', contact: 'apps@jesselind.com' });

    const { page, visit } = fakeRouterPage('#/you');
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

    // Learner opens Settings from You, then opens Sign out.
    visit('#/settings');
    visit('#/settings?page=signout');
    expect(router.current()).toEqual({ name: 'settings', params: { page: 'signout' } });

    // Another tab signs the learner out; Settings redirects back to Settings.
    set({ status: 'signed-out' });
    expect(router.current()).toEqual({ name: 'settings' });

    // One tap on Back from Settings must return to You, not stay on a duplicate Settings entry.
    router.nav.back();
    expect(router.current()).toEqual({ name: 'you' });
    router.stop();
    host.dispose();
  });

  it('a second slide started within SLIDE ms is not cut short by the first slide timer', () => {
    const doc = new MiniDocument();
    const el = new MiniElement('div', doc);
    const clock = createFakeClock(NOW);

    slideOn(el as unknown as HTMLElement, clock, () => {
      el.innerHTML = '<p>Settings</p>';
    });
    expect(el.classList.contains('came62')).toBe(true);

    // 200 ms into the first slide, the learner taps a row to start a second slide.
    clock.advance(200);
    slideOn(el as unknown as HTMLElement, clock, () => {
      el.innerHTML = '<p>Backup</p>';
    });
    expect(el.classList.contains('came62')).toBe(true);
    expect(el.querySelectorAll(':scope > .left62')).toHaveLength(1);

    // At t = SLIDE (460 ms), the second slide has only been running for 260 ms and must still be active.
    clock.advance(SLIDE - 200);
    expect(el.classList.contains('came62')).toBe(true);
    expect(el.querySelectorAll(':scope > .left62')).toHaveLength(1);
  });

  it('offerPage re-enables Continue with Apple if opened while signing-in and that sign-in fails or is cancelled', () => {
    const doc = new MiniDocument();
    const el = new MiniElement('div', doc);
    const clock = createFakeClock(NOW);
    const live = createLive({ polite: { textContent: '' }, assertive: { textContent: '' } }, clock);
    const { account, set } = fakeAccount({ status: 'signing-in' });
    const abort = new AbortController();
    const ctx: Ctx = {
      route: { name: 'lesson-end', params: { run: 'r', page: 'offer' } },
      nav: { go: () => {}, back: () => {}, href: () => '#/' },
      store: fakeStore(),
      clock,
      sound: fakeSound(),
      live,
      haptics: fakeHaptics,
      reminders: webReminders,
      account,
      signal: abort.signal,
    };

    const stop = offerPage(el as unknown as HTMLElement, ctx, THEORY, () => {});
    expect(el.innerHTML).toContain('id="apple" disabled>Signing in</button>');

    // The in-flight sign-in fails or is cancelled, returning the account to signed-out.
    set({ status: 'signed-out' });
    expect(el.innerHTML).toContain('Continue with Apple</button>');
    expect(el.innerHTML).not.toContain('id="apple" disabled');
    stop();
    abort.abort();
  });

  it('Settings links to Privacy, Credits, and Contact in order, with IDs to keep focus across redraws', () => {
    const doc = new MiniDocument();
    const el = new MiniElement('div', doc);
    const clock = createFakeClock(NOW);
    const live = createLive({ polite: { textContent: '' }, assertive: { textContent: '' } }, clock);
    const { account } = fakeAccount({ status: 'unavailable' });
    const host = createHost<AppRoute>({ home: HOME, el, nav: { go: () => {}, back: () => {}, href: addressOf }, store: fakeStore(), clock, sound: fakeSound, live, haptics: fakeHaptics, reminders: webReminders, account });
    host.show(settingsMount({ course: THEORY, build: '4c1e9a7', contact: 'apps@jesselind.com', copy: () => Promise.resolve(true), privacy: addressOf({ name: 'privacy' }) }), { name: 'settings' });
    const markup = el.children.map((child) => child.innerHTML).join('');
    const foot = /<p class="foot99">.*?<\/p>/.exec(markup)?.[0] ?? '';
    expect([...foot.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map((match) => [match[2], match[1]])).toEqual([
      ['Privacy', '#/privacy'], ['Credits', '#/credits'], ['Contact', 'mailto:apps@jesselind.com'],
    ]);
    const footAnchors = [...foot.matchAll(/<a\b[^>]*>/g)].map((m) => m[0]);
    expect(footAnchors.length).toBeGreaterThan(0);
    for (const anchor of footAnchors) expect(anchor, anchor).toMatch(/\bid="[^"]+"/);
    host.dispose();
  });

  it('Settings links to the iPhone app where it is given the address, as on the site, and has no row for it in the app', () => {
    const appStore = 'https://apps.apple.com/app/ridgesong/id1';
    const drawn = (given: { readonly appStore?: string }) => {
      const doc = new MiniDocument();
      const el = new MiniElement('div', doc);
      const clock = createFakeClock(NOW);
      const live = createLive({ polite: { textContent: '' }, assertive: { textContent: '' } }, clock);
      const { account } = fakeAccount({ status: 'unavailable' });
      const host = createHost<AppRoute>({ home: HOME, el, nav: { go: () => {}, back: () => {}, href: addressOf }, store: fakeStore(), clock, sound: fakeSound, live, haptics: fakeHaptics, reminders: webReminders, account });
      host.show(settingsMount({ course: THEORY, build: '4c1e9a7', contact: 'apps@jesselind.com', copy: () => Promise.resolve(true), ...given }), { name: 'settings' });
      const markup = el.children.map((child) => child.innerHTML).join('');
      host.dispose();
      return markup;
    };
    expect(drawn({ appStore })).toContain(`<a class="row79" id="row-app" href="${appStore}"><span><b>iPhone app</b></span><span class="val96">App Store`);
    expect(drawn({})).not.toContain('row-app');
  });

  it('You Report it link carries an ID and You does not rebuild DOM on a no-op 30s tick', () => {
    const doc = new MiniDocument();
    const el = new MiniElement('div', doc);
    const clock = createFakeClock(NOW);
    const live = createLive({ polite: { textContent: '' }, assertive: { textContent: '' } }, clock);
    const { account } = fakeAccount({ status: 'signed-in', id: 'alice', sync: 'trouble', lasting: { kind: 'refused', days: 3 } });
    const host = createHost<AppRoute>({ home: { name: 'home' }, el, nav: { go: () => {}, back: () => {}, href: () => '#/' }, store: fakeStore(), clock, sound: fakeSound, live, haptics: fakeHaptics, reminders: webReminders, account });
    host.show(youMount({ course: THEORY, build: 'abc1234', contact: 'apps@jesselind.com' }), { name: 'you' });

    const reportAnchor = /<a\b[^>]*>Report it<\/a>/.exec(el.innerHTML)?.[0] ?? '';
    const writesAfterMount = el.htmlWrites;
    clock.advance(30_000);
    expect({ hasId: /\bid="[^"]+"/.test(reportAnchor), writesAfter30s: el.htmlWrites }).toEqual({ hasId: true, writesAfter30s: writesAfterMount });
    host.dispose();
  });

  it("You says a delete didn't finish, with the one button that finishes it: the tap deletes from inside it, says what went wrong, and says the account is deleted when it is", async () => {
    const doc = new MiniDocument();
    const el = new MiniElement('div', doc);
    const clock = createFakeClock(NOW);
    const lines = { polite: { textContent: '' as string | null }, assertive: { textContent: '' as string | null } };
    const live = createLive(lines, clock);
    const leaving: AccountState = { status: 'signed-in', id: 'alice', sync: 'leaving' };
    let answer: (result: AccountResult) => void = () => {};
    let taps = 0;
    const { account, set } = fakeAccount(leaving, {
      remove: () => {
        taps += 1;
        return new Promise<AccountResult>((resolve) => (answer = resolve));
      },
    });
    const host = createHost<AppRoute>({ home: { name: 'home' }, el, nav: { go: () => {}, back: () => {}, href: () => '#/' }, store: fakeStore(), clock, sound: fakeSound, live, haptics: fakeHaptics, reminders: webReminders, account });
    host.show(youMount({ course: THEORY, build: 'abc1234', contact: 'apps@jesselind.com' }), { name: 'you' });
    expect(el.innerHTML).toContain(`<p>${esc(LEAVING)}</p><div class="acts99"><button type="button" id="finish">Finish deleting</button></div>`);
    expect(el.innerHTML).not.toContain('Keep my account');
    expect(youSays(account.state())).toBe("Deleting your account didn't finish");
    // The tap deletes before anything else happens, and a second tap meanwhile does nothing.
    el.clickId('finish');
    expect(taps).toBe(1);
    expect(el.innerHTML).toContain('<button type="button" id="finish" disabled>');
    el.clickId('finish');
    expect(taps).toBe(1);
    // It failed: the page says so under the button, and the button is there to try again.
    answer({ ok: false, why: 'offline' });
    await Promise.resolve();
    await Promise.resolve();
    expect(el.innerHTML).toContain(`<p class="said99" id="finish-said">${esc(removeSaid('offline') ?? '')}</p>`);
    expect(el.innerHTML).toContain('<button type="button" id="finish">');
    // It went through: nobody is signed in, the box is gone, and a screen reader hears what happened.
    el.clickId('finish');
    set({ status: 'signed-out' });
    answer({ ok: true });
    await Promise.resolve();
    await Promise.resolve();
    clock.advance(LIVE_GAP + 10);
    expect(el.innerHTML).not.toContain('id="finish"');
    expect(lines.polite.textContent).toContain('Account deleted. Your progress is still in this browser.');
    expect(el.innerHTML).toContain('<p class="said79 good" id="arrived">Account deleted. Your progress is still in this browser.</p>');
    // Somebody signs in again, and the words about the old account go.
    set({ status: 'signed-in', id: 'bob', sync: 'ok' });
    await Promise.resolve();
    expect(el.innerHTML).not.toContain('id="arrived"');
    host.dispose();
  });

  it('a delete that fails says so and stays on its page, and one that ends signed out goes to You, which says so by the button', async () => {
    for (const ends of ['leaving', 'signed-out'] as const) {
      const doc = new MiniDocument();
      const el = new MiniElement('div', doc);
      const clock = createFakeClock(NOW);
      const lines = { polite: { textContent: '' as string | null }, assertive: { textContent: '' as string | null } };
      const live = createLive(lines, clock);
      const after: AccountState = ends === 'leaving' ? { status: 'signed-in', id: 'alice', sync: 'leaving' } : { status: 'signed-out', undeleted: true };
      const { account, set } = fakeAccount({ status: 'signed-in', id: 'alice', sync: 'ok' }, { remove: async () => (set(after), { ok: false, why: 'failed' }) });
      const said = createHandoff<string>();
      const settings = settingsMount({ course: THEORY, build: 'abc1234', contact: 'apps@jesselind.com', copy: () => Promise.resolve(true), said });
      const you = youMount({ course: THEORY, build: 'abc1234', contact: 'apps@jesselind.com', said });
      const asked: string[] = [];
      const nav: Navigation<AppRoute> = {
        go: () => {},
        back(to) {
          asked.push(`back ${to?.name ?? ''}`);
          if (to?.name === 'you') host.show(you, to);
        },
        href: (to) => `#/${to.name}`,
      };
      const host = createHost<AppRoute>({ home: { name: 'home' }, el, nav, store: fakeStore(), clock, sound: fakeSound, live, haptics: fakeHaptics, reminders: webReminders, account });
      host.show(settings, { name: 'settings', params: { page: 'delete' } });
      el.clickId('delete');
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      clock.advance(LIVE_GAP + 10);
      if (ends === 'leaving') {
        expect(asked).toEqual([]);
        // The page says what failed and no more. What the learner is asked is on You.
        expect(el.children.map((child) => child.innerHTML).join('')).toContain(`>${esc(removeSaid('failed') ?? '')}<`);
        expect(lines.assertive.textContent).toBe("Couldn't delete your account. Try again.");
      } else {
        expect(asked).toEqual(['back you']);
        expect(el.innerHTML).toContain(esc(UNDELETED));
        // The push says it, so it is not drawn a second time over the band.
        expect(el.innerHTML).not.toContain('id="arrived"');
        expect(lines.polite.textContent).toContain(UNDELETED);
        expect(lines.polite.textContent).not.toContain('Account deleted');
      }
      host.dispose();
    }
  });

  it("shows a device that has played nothing the delete that didn't finish, and does not send it back to the first visit: it can finish deleting on You, and sign out from Settings", async () => {
    const doc = new MiniDocument();
    const el = new MiniElement('div', doc);
    const clock = createFakeClock(NOW);
    const live = createLive({ polite: { textContent: '' }, assertive: { textContent: '' } }, clock);
    const { account, set } = fakeAccount({ status: 'signed-out' }, { signIn: async () => (set({ status: 'signed-in', id: 'alice', sync: 'starting' }), { ok: true }) });
    const settings = settingsMount({ course: THEORY, build: 'abc1234', contact: 'apps@jesselind.com', copy: () => Promise.resolve(true) });
    const you = youMount({ course: THEORY, build: 'abc1234', contact: 'apps@jesselind.com' });
    /** Every page the app was sent to, by name. The first visit is never one of them. */
    const went: string[] = [];
    const nav: Navigation<AppRoute> = {
      go(to) {
        went.push(to.name);
        if (to.name === 'you') host.show(you, to);
        if (to.name === 'settings') host.show(settings, to);
      },
      back: () => {},
      href: (to) => `#/${to.name}`,
    };
    /** Everything drawn: the markup, and the ID of each part made by hand. */
    const drawn = (node: MiniElement): string => `${node.innerHTML}${node.children.map((child) => `[#${child.id}]${drawn(child)}`).join('')}`;
    // Nothing played: the first visit is not over, and any tab would send this learner back to it.
    const host = createHost<AppRoute>({ home: { name: 'home' }, el, nav, store: fakeStore([]), clock, sound: fakeSound, live, haptics: fakeHaptics, reminders: webReminders, account });
    // From the first page, "Played before?", and a sign-in there to an account another device's delete left marked.
    host.show(settings, { name: 'settings', params: { page: 'played' } });
    el.clickId('apple');
    await Promise.resolve();
    await Promise.resolve();
    set({ status: 'signed-in', id: 'alice', sync: 'leaving' });
    expect(went).toEqual(['you']);
    expect(host.route()?.name).toBe('you');
    expect(drawn(el)).toContain(esc(LEAVING));
    expect(drawn(el)).toContain('id="finish"');
    // The gear is there, and Settings has the way out: its sign-out page opens for them, and sends them nowhere.
    expect(drawn(el)).toContain('[#gear]');
    host.show(settings, { name: 'settings' });
    expect(drawn(el)).toContain('Sign out');
    host.show(settings, { name: 'settings', params: { page: 'signout' } });
    expect(drawn(el)).toContain('[#signout]');
    expect(went).toEqual(['you']);
    // You opened again, as by Back, is still theirs.
    host.show(you, { name: 'you' });
    expect(went).toEqual(['you']);
    expect(drawn(el)).toContain('id="finish"');
    // Signed out, they are a learner in the middle of the first visit again.
    set({ status: 'signed-out' });
    host.show(you, { name: 'you' });
    expect(went).toEqual(['you', 'first']);
    host.dispose();
  });

  it("says the right thing when Finish deleting ends with nobody signed in: that the account wasn't deleted, and nothing from that try once they sign in again", async () => {
    const doc = new MiniDocument();
    const el = new MiniElement('div', doc);
    const clock = createFakeClock(NOW);
    const lines = { polite: { textContent: '' as string | null }, assertive: { textContent: '' as string | null } };
    const live = createLive(lines, clock);
    const leaving: AccountState = { status: 'signed-in', id: 'alice', sync: 'leaving' };
    let ends: AccountState = { status: 'signed-out', undeleted: true };
    const { account, set } = fakeAccount(leaving, { remove: async () => (set(ends), { ok: false, why: 'failed' }) });
    const host = createHost<AppRoute>({ home: { name: 'home' }, el, nav: { go: () => {}, back: () => {}, href: () => '#/' }, store: fakeStore(), clock, sound: fakeSound, live, haptics: fakeHaptics, reminders: webReminders, account });
    host.show(youMount({ course: THEORY, build: 'abc1234', contact: 'apps@jesselind.com' }), { name: 'you' });
    // The session ended during the try. The page says the account wasn't deleted, by the button that signs in, and so does a screen reader.
    el.clickId('finish');
    await Promise.resolve();
    await Promise.resolve();
    clock.advance(LIVE_GAP + 10);
    expect(el.innerHTML).toContain(esc(UNDELETED));
    expect(lines.assertive.textContent).not.toBe(removeSaid('failed'));
    expect(lines.polite.textContent).toContain(UNDELETED);
    // Signed in again, the box is back with nothing said under it: what went wrong was about the try before.
    set(leaving);
    expect(el.innerHTML).toContain('id="finish"');
    expect(el.innerHTML).not.toContain('id="finish-said"');
    // A try that fails with the account still here does say so, and that goes too when the account moves on.
    ends = leaving;
    el.clickId('finish');
    await Promise.resolve();
    await Promise.resolve();
    clock.advance(LIVE_GAP + 10);
    expect(el.innerHTML).toContain(`<p class="said99" id="finish-said">${esc(removeSaid('failed') ?? '')}</p>`);
    expect(lines.assertive.textContent).toBe(removeSaid('failed'));
    set({ status: 'signed-out' });
    set(leaving);
    expect(el.innerHTML).not.toContain('id="finish-said"');
    host.dispose();
  });

  it('You clears a prior sign-in failure once the account signs in and later signs out again', async () => {
    const doc = new MiniDocument();
    const el = new MiniElement('div', doc);
    const clock = createFakeClock(NOW);
    const live = createLive({ polite: { textContent: '' }, assertive: { textContent: '' } }, clock);
    const failSignIn = (): Promise<AccountResult> => Promise.resolve({ ok: false, why: 'failed' });
    const { account, set } = fakeAccount({ status: 'signed-out' }, { signIn: failSignIn });
    const host = createHost<AppRoute>({ home: { name: 'home' }, el, nav: { go: () => {}, back: () => {}, href: () => '#/' }, store: fakeStore(), clock, sound: fakeSound, live, haptics: fakeHaptics, reminders: webReminders, account });
    host.show(youMount({ course: THEORY, build: 'abc1234', contact: 'apps@jesselind.com' }), { name: 'you' });

    // Sign-in fails on You, showing the error line.
    el.clickId('apple');
    await Promise.resolve();
    await Promise.resolve();
    expect(el.innerHTML).toContain("Signing in didn't work. Try again.");

    // Another tab signs in, then signs out again.
    set({ status: 'signed-in', id: 'alice', sync: 'ok' });
    set({ status: 'signed-out' });

    // The old sign-in error must not reappear on the freshly signed-out You page.
    expect(el.innerHTML).not.toContain("Signing in didn't work. Try again.");
    host.dispose();
  });
});


describe('editing the name on You', () => {
  function setup(initial = 'Sam') {
    const doc = new MiniDocument();
    const el = new MiniElement('div', doc);
    const clock = createFakeClock(NOW);
    const lines = { polite: { textContent: '' as string | null }, assertive: { textContent: '' as string | null } };
    const live = createLive(lines, clock);
    const { account, set } = fakeAccount({ status: 'signed-in', id: 'alice', sync: 'ok' });
    let name = initial;
    const renamed: string[] = [];
    let changed = () => {};
    const store: Store = {
      ...fakeStore(),
      name: () => name,
      rename(text) {
        renamed.push(text);
        name = cleanName(text);
        changed();
        return name;
      },
      subscribe(listener) { changed = listener; return () => {}; },
    };
    const host = createHost<AppRoute>({ home: { name: 'home' }, el, nav: { go: () => {}, back: () => {}, href: (to) => `#/${to.name}` }, store, clock, sound: fakeSound, live, haptics: fakeHaptics, reminders: webReminders, account });
    host.show(youMount({ course: THEORY, build: 'abc1234', contact: 'apps@jesselind.com' }), { name: 'you' });
    const control = (id: string) => {
      const found = el.querySelector(`#${id}`);
      if (!found) throw new Error(`Missing ${id}`);
      return found;
    };
    const type = (text: string) => {
      const input = control('name-field');
      input.value = text;
      el.emit('input', input);
    };
    const save = () => {
      el.emit('submit', control('name-form'));
      clock.advance(LIVE_GAP + 10);
    };
    return { doc, el, clock, lines, set, host, store, renamed, control, type, save, changed: (outsideName?: string) => { if (outsideName !== undefined) name = outsideName; changed(); } };
  }

  it('saves the typed text through the store and announces the kept name', () => {
    const w = setup();
    w.el.clickId('name-edit');
    const field = w.control('name-field');
    expect(w.doc.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 3]);
    w.type('  Robin  ');
    w.save();
    expect(w.renamed).toEqual(['  Robin  ']);
    expect(w.el.innerHTML).toContain('>Robin</h2>');
    expect(w.lines.polite.textContent).toContain('Name saved');
    expect(w.doc.activeElement?.id).toBe('name-edit');
    w.host.dispose();
  });

  it('keeps the name form intact when its generation retires just before its write', () => {
    const w = setup();
    w.el.clickId('name-edit');
    w.type('Changed');
    w.store.rename = () => { throw new ProgressPausedError(); };
    expect(() => w.save()).not.toThrow();
    expect(w.store.name()).toBe('Sam');
    expect(w.control('name-field').value).toBe('Changed');
    expect(w.lines.polite.textContent).toBe('');
    w.host.dispose();
  });

  it('removes an empty name and returns focus to Add your name', () => {
    const w = setup();
    w.el.clickId('name-edit');
    w.type('');
    w.save();
    expect(w.renamed).toEqual(['']);
    expect(w.lines.polite.textContent).toContain('Name removed');
    expect(w.doc.activeElement?.id).toBe('name-add');
    w.host.dispose();
  });

  it('says nothing when the kept name is unchanged', () => {
    const w = setup();
    w.el.clickId('name-edit');
    w.type('  Sam  ');
    w.save();
    expect(w.renamed).toEqual(['  Sam  ']);
    expect(w.lines.polite.textContent).toBe('');
    w.host.dispose();
  });

  it('Escape saves nothing and returns focus to the row', () => {
    for (const initial of ['Sam', '']) {
      const w = setup(initial);
      w.el.clickId(initial ? 'name-edit' : 'name-add');
      w.type('Discard this');
      // While a letter is being composed, Escape belongs to the keyboard that composes it, and the field stays.
      w.el.emit('keydown', w.control('name-field'), 'Escape', true);
      expect(w.el.innerHTML).toContain('name-field');
      w.el.emit('keydown', w.control('name-field'), 'Escape');
      expect(w.renamed).toEqual([]);
      expect(w.el.innerHTML).not.toContain('name-field');
      expect(w.doc.activeElement?.id).toBe(initial ? 'name-edit' : 'name-add');
      w.host.dispose();
    }
  });

  it('keeps typed text and focus through account, store, and clock redraws', () => {
    const w = setup();
    w.el.clickId('name-edit');
    w.type(`<b>&"' draft`);
    w.control('name-field').setSelectionRange(2, 5);
    w.set({ status: 'signed-in', id: 'alice', sync: 'trouble', lasting: { kind: 'refused', days: 3 } });
    w.changed('Another name');
    w.clock.advance(30_000);
    expect(w.control('name-field').value).toBe(`<b>&"' draft`);
    expect(w.doc.activeElement).toBe(w.control('name-field'));
    expect([w.control('name-field').selectionStart, w.control('name-field').selectionEnd]).toEqual([2, 5]);
    expect(w.renamed).toEqual([]);
    w.save();
    expect(w.renamed).toEqual([`<b>&"' draft`]);
    w.host.dispose();
  });
});

describe('the Danger zone and clearing pages', () => {
  const markup = (el: MiniElement): string => el.innerHTML + el.textContent + el.children.map(markup).join('');
  function setup(initial: AccountState, store: Store, overrides: Partial<Account> = {}) {
    const doc = new MiniDocument();
    const el = new MiniElement('div', doc);
    const clock = createFakeClock(NOW);
    const words: string[] = [];
    const { account, set } = fakeAccount(initial, overrides);
    const routes: string[] = [];
    const said = createHandoff<string>();
    const host = createHost<AppRoute>({ home: HOME, el, nav: { go: (to) => { routes.push(to.name); }, back: (to) => { routes.push(to?.name ?? 'back'); }, href: addressOf }, store, clock, sound: fakeSound, live: { say: (text) => { words.push(text); }, clear: () => {} }, haptics: fakeHaptics, reminders: webReminders, account });
    const settings = settingsMount({ course: THEORY, build: 'check', contact: 'apps@jesselind.com', copy: async () => true, said });
    return { el, host, settings, set, routes, said, words, account };
  }

  it.each(['signed-out', 'unavailable', 'signed-in'] as const)('shows only the appropriate danger row for %s', async (status) => {
    const store = await createStore({ backend: origin().tab(), now: () => NOW });
    const initial: AccountState = status === 'signed-in' ? { status, id: 'account', sync: 'ok' } : { status };
    const page = setup(initial, store);
    page.host.show(page.settings, { name: 'settings' });
    expect(markup(page.el).includes('Danger zone')).toBe(status === 'signed-in');
    store.rename('Learner');
    page.host.show(page.settings, { name: 'settings' });
    expect(markup(page.el)).toContain('Danger zone');
    expect(markup(page.el).includes('row-startover')).toBe(status !== 'signed-in');
    expect(markup(page.el).includes('row-delete')).toBe(status === 'signed-in');
    page.host.dispose();
  });

  it.each([false, true])('Settings without accounts shows Start over and its heading only with saved progress: %s', async (saved) => {
    const store = await createStore({ backend: origin().tab(), now: () => NOW });
    if (saved) store.record('theory', answer);
    const page = setup({ status: 'unavailable' }, store);
    page.host.show(page.settings, { name: 'settings' });
    const html = markup(page.el);
    const rows = [...html.matchAll(/<b>([^<]+)<\/b>/g)].map((match) => match[1]);
    expect(rows).toEqual(saved ? ['Backup code', 'Start over'] : ['Backup code']);
    expect(html.includes('<h2 class="h99">Danger zone</h2>')).toBe(saved);
    page.host.dispose();
  });

  it('asks once, erases through the store, keeps an unfinished delete note, and leaves words for the first page', async () => {
    const store = await createStore({ backend: origin().tab(), now: () => NOW });
    store.rename('Learner');
    const page = setup({ status: 'signed-out', undeleted: true }, store);
    page.host.show(page.settings, { name: 'settings', params: { page: 'startover' } });
    expect(markup(page.el)).toContain('Start over?');
    expect(markup(page.el)).toContain('This erases your lessons, streak, cards, and name from this browser.');
    expect(markup(page.el)).toContain('Cancel');
    expect(page.el.querySelector('#startover')?.className).toContain('del99');
    page.el.clickId('startover');
    await until(() => page.routes.includes('first'));
    expect(store.carried()).toEqual([]);
    expect(page.said.take()).toBe('Progress erased.');
    expect(page.account.state()).toEqual({ status: 'signed-out', undeleted: true });
    page.host.dispose();
  });

  it.each(['offline', 'failed'] as const)('keeps the sign-out page and says why when %s', async (why) => {
    const store = fakeStore();
    const page = setup({ status: 'signed-in', id: 'account', sync: 'ok' }, store, { signOutAndErase: async () => ({ ok: false, why }) });
    page.host.show(page.settings, { name: 'settings', params: { page: 'signout' } });
    expect(markup(page.el)).toContain('Your progress is saved to your account. This browser goes back to the start');
    page.el.clickId('signout');
    await rest();
    expect(markup(page.el)).toContain('id="said"');
    expect(page.words.at(-1)).toContain(why === 'offline' ? "when you're online." : 'in a moment.');
    expect(page.routes).toEqual([]);
    page.host.dispose();
  });

  it('redirects an empty Start over address to Settings', async () => {
    const store = await createStore({ backend: origin().tab(), now: () => NOW });
    const page = setup({ status: 'unavailable' }, store);
    page.host.show(page.settings, { name: 'settings', params: { page: 'startover' } });
    expect(page.routes).toEqual(['settings']);
    expect(markup(page.el)).not.toContain('Start over?');
    page.host.dispose();
  });

  it.each(['signout', 'startover'] as const)('opens the first page and leaves its words when %s commits after Settings was left', async (which) => {
    const store = await createStore({ backend: origin().tab(), now: () => NOW });
    store.rename('Learner');
    await store.settled();
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    const erase = store.erase;
    store.erase = async (check) => { await waiting; return erase(check); };
    const page = setup(which === 'signout' ? { status: 'signed-in', id: 'account', sync: 'ok' } : { status: 'unavailable' }, store, {
      signOutAndErase: async () => { await store.erase(); store.rename('After erase'); return { ok: true, erased: true }; },
    });
    page.host.show(page.settings, { name: 'settings', params: { page: which } });
    page.el.clickId(which);
    page.host.show(() => () => {}, { name: 'you' });
    release();
    await until(() => page.routes.includes('first'));
    expect(page.said.take()).toBe(which === 'signout' ? 'Signed out. Your progress is saved to your account.' : 'Progress erased.');
    page.host.dispose();
  });

  it('hides the push only while the delete arrival note is drawn, and keeps the tab dot', () => {
    const page = setup({ status: 'signed-out' }, fakeStore());
    const you = youMount({ course: THEORY, build: 'check', contact: 'apps@jesselind.com', said: page.said });
    page.said.leave('Account deleted. Your progress is still in this browser.');
    page.host.show(you, { name: 'you' });
    expect(markup(page.el)).toContain('id="arrived"');
    expect(markup(page.el)).not.toContain('class="push99"');
    expect(markup(page.el)).toContain('dot99');
    page.host.show(page.settings, { name: 'settings' });
    page.host.show(you, { name: 'you' });
    expect(markup(page.el)).not.toContain('id="arrived"');
    expect(markup(page.el)).toContain('class="push99"');
    page.said.leave('Account deleted. Your progress is still in this browser.');
    page.host.show(you, { name: 'you' });
    page.set({ status: 'signed-in', id: 'account', sync: 'ok' });
    page.set({ status: 'signed-out' });
    expect(markup(page.el)).not.toContain('id="arrived"');
    expect(markup(page.el)).toContain('class="push99"');
    page.host.dispose();
  });
});
