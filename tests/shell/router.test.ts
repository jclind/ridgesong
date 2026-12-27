import { describe, expect, it } from 'vitest';
import type { Route, Sound } from '../../src/core/controller';
import { createFakeClock } from '../../src/dev/clocks';
import { memoryBackend } from '../../src/dev/memory-backend';
import { createStore } from '../../src/store/store';
import { startShell } from '../../src/shell';
import { addressOf, createRouter, routeOf } from '../../src/shell/router';
import type { RouterPage } from '../../src/shell/router';
import { HOME, appRoute } from '../../src/shell/routes';
import type { AppRoute } from '../../src/shell/routes';

/** A page's history, as a list of entries and a place in it. */
function fakePage(start = '') {
  const entries: { hash: string; depth: number | null }[] = [{ hash: start, depth: null }];
  /** What each entry's state holds besides its depth. Kept beside the entries, which the cases below read whole. */
  const trails = new WeakMap<object, readonly string[]>();
  const entry = (hash: string, depth: number, trail?: readonly string[]) => {
    const made = { hash, depth };
    if (trail) trails.set(made, [...trail]);
    return made;
  };
  let at = 0;
  let heard: (() => void) | null = null;
  const page: RouterPage = {
    hash: () => (entries[at]?.hash ?? '').replace(/^#/, ''),
    push(hash, depth, trail) {
      entries.splice(at + 1, Infinity, entry(hash, depth, trail));
      at += 1;
    },
    replace(hash, depth, trail) {
      entries[at] = entry(hash, depth, trail);
    },
    back(steps = 1) {
      if (at > 0) {
        at = Math.max(0, at - steps);
        heard?.();
      }
    },
    depth: () => entries[at]?.depth ?? null,
    trail: () => trails.get(entries[at] ?? {}) ?? null,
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
    where: () => at,
    /** What a typed address or a plain link does: a new entry the app did not make. */
    visit(hash: string) {
      entries.splice(at + 1, Infinity, { hash, depth: null });
      at += 1;
      heard?.();
    },
    forward() {
      at += 1;
      heard?.();
    },
    listening: () => heard !== null,
  };
}

const start = (hash = '', known: (route: Route) => AppRoute = appRoute) => {
  const fake = fakePage(hash);
  const shown: AppRoute[] = [];
  const sent: boolean[] = [];
  const router = createRouter<AppRoute>({
    page: fake.page,
    known,
    home: HOME,
    show(route, byCode) {
      shown.push(route);
      sent.push(byCode);
    },
  });
  return { ...fake, shown, sent, router };
};

describe('an address', () => {
  it('is #/ for home, #/name for a route, and params as a sorted query', () => {
    expect(addressOf({ name: 'home' })).toBe('#/');
    expect(addressOf({ name: 'credits' })).toBe('#/credits');
    expect(addressOf({ name: 'parts', params: { state: 'on', part: 'pill' } })).toBe('#/parts?part=pill&state=on');
  });

  it('reads back to the route it was made from, whatever the params hold', () => {
    const routes: Route[] = [{ name: 'home' }, { name: 'lesson', params: { lesson: 's1-l3' } }, { name: 'card', params: { tune: 'a b&c=d/é?#', n: '' } }];
    for (const route of routes) expect(routeOf(addressOf(route))).toEqual(route);
  });

  it('opens the older addresses with no slash', () => {
    expect(routeOf('sound')).toEqual({ name: 'sound' });
    expect(routeOf('#credits')).toEqual({ name: 'credits' });
  });

  it('is home when it is empty or cannot be read', () => {
    for (const hash of ['', '#', '#/', '/', '#/Not A Name', '#/../etc', '#/<script>']) expect(routeOf(hash), hash).toEqual({ name: 'home' });
    // A param that is not valid text is dropped and the rest still counts.
    expect(routeOf('#/parts?part=%E0%A4%A&state=on')).toEqual({ name: 'parts', params: { state: 'on' } });
  });
});

describe('the router', () => {
  it('says whether the app asked for a screen, or a link, Back, or Forward did', () => {
    const { router, visit, forward, sent, shown } = start();
    router.nav.go({ name: 'lesson' });
    router.nav.back();
    forward();
    visit('#/course');
    router.nav.go({ name: 'home' }, { replace: true });
    expect(shown.map(({ name }) => name)).toEqual(['lesson', 'home', 'lesson', 'course', 'home']);
    expect(sent).toEqual([true, false, false, false, true]);
  });

  it('shows the route the address names when it starts, without calling show, and writes the address in full', () => {
    const { router, shown, entries } = start('#sound');
    expect(router.current()).toEqual({ name: 'sound' });
    expect(shown).toEqual([]);
    expect(entries).toEqual([{ hash: '#/sound', depth: 0 }]);
  });

  it('shows home for a name the app does not have, and puts home in the address', () => {
    const { router, entries } = start('#/nowhere');
    expect(router.current()).toEqual(HOME);
    expect(entries[0]?.hash).toBe('#/');
  });

  it('go adds an entry and shows the route', () => {
    const { router, shown, entries, where } = start();
    router.nav.go({ name: 'credits' });
    expect(shown).toEqual([{ name: 'credits' }]);
    expect(entries.map((entry) => entry.hash)).toEqual(['#/', '#/credits']);
    expect(where()).toBe(1);
  });

  it('go to the route already on show does nothing', () => {
    const { router, shown, entries } = start('#/credits');
    router.nav.go({ name: 'credits' });
    expect(shown).toEqual([]);
    expect(entries).toHaveLength(1);
  });

  it('go with replace swaps the entry, so Back skips it', () => {
    const { router, shown, entries } = start();
    router.nav.go({ name: 'credits' });
    router.nav.go({ name: 'sound' }, { replace: true });
    expect(entries.map((entry) => entry.hash)).toEqual(['#/', '#/sound']);
    router.nav.back();
    expect(router.current()).toEqual(HOME);
    expect(shown).toEqual([{ name: 'credits' }, { name: 'sound' }, HOME]);
  });

  it('back goes to the screen before, and to home when the app opened on this screen', () => {
    const deep = start();
    deep.router.nav.go({ name: 'credits' });
    deep.router.nav.back();
    expect(deep.router.current()).toEqual(HOME);
    expect(deep.where()).toBe(0);

    // Opened straight on Credits: there is nothing of the app's to go back to, so back shows home and leaves no entry behind.
    const direct = start('#/credits');
    direct.router.nav.back();
    expect(direct.router.current()).toEqual(HOME);
    expect(direct.entries).toEqual([{ hash: '#/', depth: 0 }]);
    expect(direct.shown).toEqual([HOME]);
  });

  it('follows the browser: Back, Forward, and an address typed by hand', () => {
    const { router, shown, visit, forward, page, entries } = start();
    router.nav.go({ name: 'credits' });
    page.back();
    expect(router.current()).toEqual(HOME);
    forward();
    expect(router.current()).toEqual({ name: 'credits' });
    visit('#sound');
    expect(router.current()).toEqual({ name: 'sound' });
    // The typed address was rewritten in full, and it sits one deeper, so back from it returns to Credits.
    expect(entries.at(-1)).toEqual({ hash: '#/sound', depth: 2 });
    router.nav.back();
    expect(router.current()).toEqual({ name: 'credits' });
    expect(shown.map((route) => route.name)).toEqual(['credits', 'home', 'credits', 'sound', 'credits']);
  });

  it('a typed address the app does not have shows home and says so in the address', () => {
    const { router, visit, entries } = start('#/credits');
    visit('#/nowhere?x=1');
    expect(router.current()).toEqual(HOME);
    expect(entries.at(-1)?.hash).toBe('#/');
  });

  it('gives a link its address, and that address opens the same route', () => {
    const { router } = start();
    const href = router.nav.href({ name: 'parts', params: { part: 'tabs' } });
    expect(href).toBe('#/parts?part=tabs');
    expect(appRoute(routeOf(href))).toEqual({ name: 'parts', params: { part: 'tabs' } });
  });

  it('never shows a route the app has no screen for', () => {
    // A production build has no parts page: its `known` sends that name home.
    const noParts = (route: Route): AppRoute => (appRoute(route).name === 'parts' ? HOME : appRoute(route));
    const { router, shown } = start('#/parts?part=pill', noParts);
    expect(router.current()).toEqual(HOME);
    router.nav.go({ name: 'parts' });
    expect(router.current()).toEqual(HOME);
    expect(shown).toEqual([]);
    expect(router.nav.href({ name: 'parts' })).toBe('#/');
  });

  it('stops listening when stopped', () => {
    const { router, listening } = start();
    expect(listening()).toBe(true);
    router.stop();
    expect(listening()).toBe(false);
  });
});

describe('going back to a screen under this one', () => {
  const YOU: AppRoute = { name: 'you' };
  const SETTINGS: AppRoute = { name: 'settings' };
  const SIGNOUT: AppRoute = { name: 'settings', params: { page: 'signout' } };
  /** Home, then You, Settings, and the page that asks before a sign-out, as a learner opens them. */
  const opened = () => {
    const app = start('/');
    for (const route of [YOU, SETTINGS, SIGNOUT]) app.router.nav.go(route);
    return app;
  };

  it('lands on that screen with the ones between under it no more, so Back from it opens neither', () => {
    const app = opened();
    app.router.nav.back(YOU);
    expect(app.router.current()).toEqual(YOU);
    expect(app.entries[app.where()]?.hash).toBe('#/you');
    // What is under You is what was under it before Settings was ever opened.
    app.router.nav.back();
    expect(app.router.current()).toEqual(HOME);
    expect(app.shown.at(-1)).toEqual(HOME);
    expect(app.shown.filter((route) => route.name === 'settings')).toHaveLength(2);
  });

  it('goes back to the nearest one, when the screen is under this one twice', () => {
    const app = opened();
    app.router.nav.go(YOU);
    app.router.nav.go(SETTINGS);
    const before = app.where();
    app.router.nav.back(YOU);
    expect(app.where()).toBe(before - 1);
    expect(app.router.current()).toEqual(YOU);
  });

  it('still knows what is under a screen after a reload, from what each entry keeps', () => {
    const app = opened();
    app.router.stop();
    // The page loads again on the same entry, and a new router starts on it.
    const again = createRouter<AppRoute>({ page: app.page, known: appRoute, home: HOME, show: () => {} });
    expect(again.current()).toEqual(SIGNOUT);
    again.nav.back(YOU);
    expect(again.current()).toEqual(YOU);
    // The You that was opened first, two entries back, and not a new one in this page's place.
    expect(app.where()).toBe(1);
    expect(app.entries.map(({ hash }) => hash)).toEqual(['#/', '#/you', '#/settings', '#/settings?page=signout']);
  });

  it("takes the place of this screen and of its own kind right under it when it is not under them, so Back opens neither", () => {
    // Settings opened from an old address for About, with no You under it, and then the page that asks.
    const app = start('/');
    app.router.nav.go({ name: 'course' });
    app.visit('#/about');
    app.router.nav.go(SIGNOUT);
    app.router.nav.back(YOU);
    expect(app.router.current()).toEqual(YOU);
    expect(app.shown.at(-1)).toEqual(YOU);
    // You is where Settings was, and the course is under it.
    expect(app.entries.slice(0, app.where() + 1).map(({ hash }) => hash)).toEqual(['#/', '#/course', '#/you']);
    app.router.nav.back();
    expect(app.router.current()).toEqual({ name: 'course' });
  });

  it("puts the screen in this one's place when it is not under it, as after an address typed by hand", () => {
    const app = start('/settings?page=signout');
    app.router.nav.back(YOU);
    expect(app.router.current()).toEqual(YOU);
    expect(app.entries).toHaveLength(1);
    expect(app.entries[0]?.hash).toBe('#/you');
    // A screen is never found under itself.
    const alone = start('/you');
    alone.router.nav.back(YOU);
    expect(alone.entries).toHaveLength(1);
    expect(alone.router.current()).toEqual(YOU);
  });

  it('forgets what was under an address typed over it only as far as it must', () => {
    const app = opened();
    app.visit('#/credits');
    app.router.nav.back(YOU);
    expect(app.router.current()).toEqual(YOU);
    expect(app.entries[app.where()]?.hash).toBe('#/you');
  });
});

describe('run IDs from addresses', () => {
  for (const name of ['lesson', 'checkpoint-end', 'lesson-end', 'test', 'test-end', 'practice', 'review']) {
    it(`drops malformed run and streak IDs on ${name}`, () => {
      for (const run of ['', 'short', 'a'.repeat(13), 'a'.repeat(11) + '+']) {
        const route: Route = appRoute({ name, params: { run, streak: run } });
        expect(route.params?.['run']).toBeUndefined();
        expect(route.params?.['streak']).toBeUndefined();
      }
    });
    it(`keeps a generated ID on ${name}`, () => {
      expect((appRoute({ name, params: { run: 'Ab01_cd-Ef23' } }) as Route).params?.['run']).toBe('Ab01_cd-Ef23');
    });
  }
});


it('does not turn an inherited page name into a route or a function', () => {
  for (const page of ['toString', 'constructor', 'valueOf', 'hasOwnProperty']) {
    // About's old addresses land on Settings, and a page About never had lands on Settings itself.
    const route = appRoute({ name: 'about', params: { page } });
    expect(route).toEqual({ name: 'settings' });
    expect(addressOf(route)).toBe('#/settings');
  }
});


it('opens an existing test try with an older ID and keeps its address on resume', () => {
  const saved = ['test-last:run-12'] as const;
  const known = (route: Route) => appRoute(route, saved);
  const { router, shown } = start('#/test?section=1', known);
  const resume: AppRoute = { name: 'test', params: { section: '1', run: saved[0] } };
  router.nav.go(resume);
  expect(router.current()).toEqual(resume);
  expect(shown).toEqual([resume]);
  expect(router.nav.href(resume)).toContain('run=test-last%3Arun-12');
});


it('uses the current saved runs on reads, links, and navigation', () => {
  const saved: string[] = [];
  const { router, visit } = start('#/lesson?run=lesson-3-done%3Arun-4', (route) => appRoute(route, saved));
  expect((router.current() as Route).params?.['run']).toBeUndefined();
  saved.push('lesson-3-done:run-4', 'checkpoint-last:run-9', 'test-last:run-12');
  for (const name of ['lesson', 'checkpoint-end', 'lesson-end', 'test', 'test-end', 'practice', 'review'] as const) {
    for (const run of saved) {
      const route = { name, params: { run, streak: run } };
      const href = router.nav.href(route);
      visit(href);
      expect(router.current()).toEqual(route);
      router.nav.go(HOME);
      router.nav.go(route);
      expect(router.current()).toEqual(route);
    }
    const absent: Route = appRoute({ name, params: { run: 'unsaved', streak: 'test-last:run-12-extra' } }, saved);
    expect(absent.params?.['run']).toBeUndefined();
    expect(absent.params?.['streak']).toBeUndefined();
  }
});


it('lets the shell resume a saved test and leaves routes without run params independent of progress', async () => {
  const clock = createFakeClock(Date.parse('2026-12-08T20:00:00Z'));
  const store = await createStore({ backend: memoryBackend(), now: () => clock.now(), timeZone: 'UTC', locks: null });
  const id = 'restored:test-try';
  store.record('other', { type: 'start', run: { kind: 'test', id, section: '1' }, questions: [] });
  await store.settled();
  const location = { hash: '#/test?section=1', pathname: '/', search: '' };
  const node = () => ({
    ownerDocument: doc, dataset: {}, classList: { remove() {} }, scrollTop: 0,
    replaceChildren() {}, append() {}, setAttribute() {}, querySelectorAll: () => [],
    addEventListener() {}, removeEventListener() {}, scrollTo() {}, focus() {},
  });
  const doc = { createElement: () => node() };
  const history = {
    state: null as unknown,
    replaceState(state: unknown, _title: string, url: string) { this.state = state; location.hash = '#' + (url.split('#')[1] ?? ''); },
    pushState(state: unknown, title: string, url: string) { this.replaceState(state, title, url); },
  };
  const win = { document: doc, location, history, scrollY: 0, scrollTo() {}, addEventListener() {}, removeEventListener() {} } as unknown as Window;
  const mounted: string[] = [];
  const shell = startShell({
    win, app: node() as unknown as HTMLElement, store, clock,
    sound: () => ({ hush() {} }) as unknown as Sound,
    screens: {
      home: () => () => {},
      test: (_el, ctx) => {
        const run = ctx.route.params?.run;
        if (!run) ctx.nav.go({ name: 'test', params: { section: '1', run: id } });
        else mounted.push(run);
        return () => {};
      },
    },
  });
  expect(mounted).toEqual([id]);
  expect((shell.current() as Route).params?.['run']).toBe(id);
  shell.stop();
  // The browser's shell checks use a toy store on routes that need no run.
  location.hash = '#/';
  const toy = startShell({ win, app: node() as unknown as HTMLElement, store: {} as typeof store, clock, sound: () => ({ hush() {} }) as unknown as Sound, screens: { home: () => () => {} } });
  expect(toy.current()).toEqual(HOME);
  toy.stop();
});
