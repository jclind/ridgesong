/**
 * The router. A route is a name and text params; this file alone decides what address it
 * gets. Addresses live after the `#`, so the app runs from any folder, with no server rule,
 * and inside a native shell:
 *
 *   #/                    home
 *   #/credits             a route by name
 *   #/parts?part=pill     params, as a query after the name
 *
 * The older `#credits` and `#sound`, with no slash, still open their pages.
 */
import type { Navigation, Route } from '../core/controller';

/** The part of a page's history the router uses. A test passes a stand-in. */
export interface RouterPage {
  /** The address after the `#`, without it. Empty at the app's bare address. */
  hash(): string;
  /** Adds a history entry at `hash`, which starts with `#`. `depth` rides in the entry's state, and so does `trail`. */
  push(hash: string, depth: number, trail?: readonly string[]): void;
  /** Swaps the current entry for `hash`. */
  replace(hash: string, depth: number, trail?: readonly string[]): void;
  /** The browser's Back, `steps` entries at once. Left out, one. */
  back(steps?: number): void;
  /** The `depth` saved with the current entry, or null when the app did not make it. */
  depth(): number | null;
  /** The `trail` saved with the current entry: the address of each entry the app made up to this one, oldest first. A page that keeps none leaves this out. */
  trail?(): readonly string[] | null;
  /** Calls `changed` when Back, Forward, or a typed address moves the page. Returns a function that stops it. */
  listen(changed: () => void): () => void;
}

const NAME = /^[a-z][a-z0-9-]*$/;

/** The address for a route: `#/` for home, `#/name`, and params as a sorted query. */
export function addressOf(route: Route, home = 'home'): string {
  const params = Object.entries(route.params ?? {}).filter(([, value]) => value !== undefined);
  params.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const query = params.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join('&');
  return `#/${route.name === home ? '' : route.name}${query ? `?${query}` : ''}`;
}

/** The route an address names. `hash` is the text after the `#`. An address this cannot read is home. */
export function routeOf(hash: string, home = 'home'): Route {
  const text = hash.startsWith('#') ? hash.slice(1) : hash;
  const [path = '', query = ''] = text.split('?', 2);
  const name = path.replace(/^\//, '').replace(/\/$/, '');
  if (name !== '' && !NAME.test(name)) return { name: home };
  const params: Record<string, string> = {};
  for (const pair of query.split('&')) {
    if (!pair) continue;
    const at = pair.indexOf('=');
    try {
      const key = decodeURIComponent(at < 0 ? pair : pair.slice(0, at));
      if (key) params[key] = decodeURIComponent(at < 0 ? '' : pair.slice(at + 1).replace(/\+/g, ' '));
    } catch {
      // A param that is not valid text is dropped; the rest of the address still counts.
    }
  }
  return Object.keys(params).length ? { name: name || home, params } : { name: name || home };
}

export interface Router<Any extends Route> {
  readonly nav: Navigation<Any>;
  /** The route the address names now. */
  current(): Any;
  /** Stops listening to the page. */
  stop(): void;
}

export interface RouterOptions<Any extends Route> {
  readonly page: RouterPage;
  /** Turns whatever an address says into a route the app has. */
  readonly known: (route: Route) => Any;
  readonly home: Any;
  /**
   * Called after every change of route, with the new one. Not called for the first route.
   * `sent` is true when the app's code asked for it, and false for a link, Back, or Forward.
   */
  readonly show: (route: Any, sent: boolean) => void;
}

/**
 * Starts the router on a page. It rewrites an address it does not know to the route it
 * showed in its place, so the address bar never names a page that is not on screen.
 */
export function createRouter<Any extends Route>({ page, known, home, show }: RouterOptions<Any>): Router<Any> {
  const read = () => known(routeOf(page.hash(), home.name));
  const address = (route: Route) => addressOf(route, home.name);
  // How many entries the app has added under this one. Back leaves the app at 0.
  let depth = page.depth() ?? 0;
  let here = read();
  /**
   * The address of each entry up to this one, by its depth. It rides in each entry's state,
   * so it is known after a reload too. An entry nobody told us of is an empty place in it.
   */
  let trail: string[] = [];
  /** Sets the trail for the entry at `depth`, which holds `address`, from what is known of the entries under it. */
  const lay = (under: readonly string[], current: string) => {
    trail = Array.from({ length: depth + 1 }, (_, at) => (at === depth ? current : (under[at] ?? '')));
  };
  lay(page.trail?.() ?? [], address(here));
  if (`#${page.hash()}` !== address(here) || page.depth() === null) page.replace(address(here), depth, trail);

  /** A route to put in the place of the entry a move back is on its way to, and that entry's depth. Any other move ends it. */
  let pending: { readonly to: Any; readonly depth: number } | null = null;
  const moved = () => {
    const next = read();
    const saved = page.depth();
    // An address typed by hand has no depth of its own: it sits on top of where we were.
    depth = saved ?? depth + 1;
    // What this page has seen of the entries under the one landed on is the latest word on them: an entry's own
    // trail was written when it was made, and an entry under it may have been replaced since. The entry's trail
    // fills in what this page never saw, as after a reload, or going Forward past where it has been.
    const kept = (saved === null ? null : page.trail?.()) ?? [];
    lay(Array.from({ length: depth }, (_, at) => trail[at] || kept[at] || ''), address(next));
    if (`#${page.hash()}` !== address(next) || saved === null) page.replace(address(next), depth, trail);
    const waited = pending;
    pending = null;
    // The entry landed on is the one the move back was for, and is only on the way: the route asked for takes its
    // place, and that is what is shown. What is on screen is still the page that asked, so `here` stays that page
    // for the comparison. A move that landed anywhere else was somebody else's, and nothing is put in its place.
    if (waited && saved === waited.depth) return go(waited.to, { replace: true });
    if (address(next) === address(here)) return;
    here = next;
    show(here, false);
  };
  const stop = page.listen(moved);

  const go = (to: Any, options?: { readonly replace?: boolean }) => {
    pending = null;
    const next = known(to);
    if (options?.replace) {
      lay(trail, address(next));
      page.replace(address(next), depth, trail);
    } else {
      if (address(next) === address(here)) return;
      depth += 1;
      lay(trail, address(next));
      page.push(address(next), depth, trail);
    }
    if (address(next) === address(here)) return;
    here = next;
    show(here, true);
  };

  return {
    nav: {
      go,
      back(to) {
        if (to !== undefined) {
          // The nearest entry under this one that is that route. Going back to it leaves the ones between behind.
          const wanted = address(known(to));
          const at = depth > 0 ? trail.lastIndexOf(wanted, depth - 1) : -1;
          if (at >= 0) return page.back(depth - at);
          // Not under this one. It takes the place of this screen and of every screen of this one's own name right
          // under it, as Settings is under one of its pages, so Back from it opens none of them.
          let lowest = depth;
          while (lowest > 0 && trail[lowest - 1] && known(routeOf(trail[lowest - 1] ?? '', home.name)).name === here.name) lowest -= 1;
          if (lowest === depth) return go(to, { replace: true });
          pending = { to, depth: lowest };
          return page.back(depth - lowest);
        }
        if (depth > 0) page.back();
        else go(home, { replace: true });
      },
      href: (to) => address(known(to)),
    },
    current: () => here,
    stop,
  };
}

/** The real page's history. */
export function webRouterPage(win: Window): RouterPage {
  const state = (depth: number, trail?: readonly string[]) => ({ ...(typeof win.history.state === 'object' && win.history.state !== null ? (win.history.state as object) : {}), ridgesongDepth: depth, ...(trail ? { ridgesongTrail: [...trail] } : {}) });
  const url = (hash: string) => `${win.location.pathname}${win.location.search}${hash}`;
  return {
    hash: () => win.location.hash.slice(1),
    push: (hash, depth, trail) => win.history.pushState(state(depth, trail), '', url(hash)),
    replace: (hash, depth, trail) => win.history.replaceState(state(depth, trail), '', url(hash)),
    back: (steps = 1) => win.history.go(-steps),
    depth() {
      const saved = (win.history.state as { ridgesongDepth?: unknown } | null)?.ridgesongDepth;
      return typeof saved === 'number' ? saved : null;
    },
    trail() {
      const saved = (win.history.state as { ridgesongTrail?: unknown } | null)?.ridgesongTrail;
      return Array.isArray(saved) && saved.every((address) => typeof address === 'string') ? (saved as string[]) : null;
    },
    listen(changed) {
      // Back and Forward fire popstate. An address typed or followed by a plain link fires both; one pass handles it.
      let queued = false;
      const heard = () => {
        if (queued) return;
        queued = true;
        queueMicrotask(() => {
          queued = false;
          changed();
        });
      };
      win.addEventListener('popstate', heard);
      win.addEventListener('hashchange', heard);
      return () => {
        win.removeEventListener('popstate', heard);
        win.removeEventListener('hashchange', heard);
      };
    },
  };
}
