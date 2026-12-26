import { describe, expect, it } from 'vitest';
import type { Route } from '../../src/core/controller';
import { addressOf, createRouter, routeOf } from '../../src/shell/router';
import type { RouterPage } from '../../src/shell/router';
import { HOME, appRoute } from '../../src/shell/routes';
import type { AppRoute } from '../../src/shell/routes';

/** A page's history, as a list of entries and a place in it. */
function fakePage(start = '') {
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
    const route = appRoute({ name: 'about', params: { page } });
    expect(route).toEqual({ name: 'about', params: { page } });
    expect(addressOf(route)).toBe(`#/about?page=${page}`);
  }
});
