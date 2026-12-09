/**
 * The shell: the one place that puts the router, the host, and the live region together.
 * `main.ts` calls `startShell` once.
 *
 * What the page holds, in order: the screen's element, then the live region's two lines. A
 * screen draws only inside the screen's
 * element. The host stamps the route's name on it as `data-screen`, which is how a rule
 * in the stylesheet is kept to one screen.
 */
import type { Clock, Haptics, Mount, Navigation, Route, Sound } from '../core/controller';
import type { Store } from '../core/storage';
import { webHaptics, webReminders } from '../core/web';
import { createHost } from './host';
import { mountLive } from './live';
import { mountPress } from './press';
import { createRouter, webRouterPage } from './router';
import { HOME, appRoute } from './routes';
import type { AppRoute, RouteName } from './routes';

/** A screen for every route name. A name with no screen, such as `parts` in a production build, shows home. */
export type Screens = { readonly [Name in RouteName]?: Mount<Extract<AppRoute, { name: Name }>, AppRoute> };

export interface ShellOptions {
  readonly win: Window;
  /** The page's root element. The shell replaces what is in it. */
  readonly app: HTMLElement;
  /** One screen's sound. The host asks for a new one at every mount. */
  readonly sound: () => Sound;
  readonly store: Store;
  readonly clock: Clock;
  readonly screens: Screens;
  /** Touch feedback. Left out, the web's, which does nothing. A build that is not production passes one that logs each name. */
  readonly haptics?: Haptics;
}

export interface Shell {
  readonly nav: Navigation<AppRoute>;
  /** The route on screen. */
  current(): AppRoute;
  /** Takes the app off the page: disposes the screen and stops every listener the shell set. */
  stop(): void;
}

export function startShell({ win, app, sound, store, clock, screens, haptics = webHaptics }: ShellOptions): Shell {
  const doc = win.document;
  const screen = doc.createElement('div');
  screen.className = 'screen';
  // A route change moves focus here, so a keyboard or a screen reader starts at the new screen's top.
  screen.tabIndex = -1;
  app.replaceChildren(screen);
  const live = mountLive(app, clock);

  const known = (route: Route): AppRoute => {
    const found = appRoute(route);
    return screens[found.name] ? found : HOME;
  };
  // The host and the router need each other: the host's screens navigate, and the router's changes mount screens.
  const nav: Navigation<AppRoute> = {
    go: (to, options) => router.nav.go(to, options),
    back: () => router.nav.back(),
    href: (to) => router.nav.href(to),
  };
  const host = createHost<AppRoute>({
    el: screen,
    nav,
    store,
    clock,
    sound,
    live,
    haptics,
    reminders: webReminders,
    problem: (what, error) => console.error(`ridgesong: a screen threw in ${what}`, error),
  });
  const show = (route: AppRoute, moved: boolean) => {
    const mount = screens[route.name] as Mount<AppRoute, AppRoute> | undefined;
    if (!mount) return;
    screen.dataset['screen'] = route.name;
    host.show(mount, route);
    win.scrollTo(0, 0);
    // Opened from the Home Screen the screen may be what scrolls, not the page.
    screen.scrollTop = 0;
    if (moved) screen.focus({ preventScroll: true });
  };
  const router = createRouter<AppRoute>({ page: webRouterPage(win), known, home: HOME, show: (route) => show(route, true) });
  const stopPress = mountPress(screen, () => host.haptics());
  show(router.current(), false);

  return {
    nav,
    current: () => router.current(),
    stop() {
      router.stop();
      stopPress();
      host.dispose();
    },
  };
}
