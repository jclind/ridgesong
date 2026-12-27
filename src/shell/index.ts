/**
 * The shell: the one place that puts the router, the host, and the live region together.
 * `main.ts` calls `startShell` once.
 *
 * What the page holds, in order: the screen's element, then the live region's two lines. A
 * screen draws only inside the screen's
 * element. The host stamps the route's name on it as `data-screen`, which is how a rule
 * in the stylesheet is kept to one screen.
 */
import type { Account } from '../core/account';
import type { Clock, Haptics, Mount, Navigation, Reminders, Route, Sound } from '../core/controller';
import type { Store } from '../core/storage';
import { noAccount, webHaptics, webReminders } from '../core/web';
import { createHost } from './host';
import { mountLive } from './live';
import { mountPress } from './press';
import { TABS, stillness } from './parts';
import { createRouter, webRouterPage } from './router';
import { HOME, appRoute, slideBetween } from './routes';
import type { AppRoute, RouteName } from './routes';
import { endSlide, slideOn } from './slide';

/** A screen for every route name. A name with no screen, such as `parts` in a production build, shows home. */
export type Screens = { readonly [Name in RouteName]?: Mount<Extract<AppRoute, { name: Name }>, AppRoute> };

/** A tap on the tab that's already open, this soon after it opened, is the second half of a double tap, in ms. */
const DOUBLE_TAP = 450;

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
  /** The daily reminder. Left out, the web's, which says reminders are unavailable. */
  readonly reminders?: Reminders;
  /** The learner's account. Left out, none: this build has no accounts. */
  readonly account?: Account;
}

export interface Shell {
  readonly nav: Navigation<AppRoute>;
  /** The route on screen. */
  current(): AppRoute;
  /** Takes the app off the page: disposes the screen and stops every listener the shell set. */
  stop(): void;
}

export function startShell({ win, app, sound, store, clock, screens, haptics = webHaptics, reminders = webReminders, account = noAccount }: ShellOptions): Shell {
  const doc = win.document;
  const screen = doc.createElement('div');
  screen.className = 'screen';
  // A route change moves focus here, so a keyboard or a screen reader starts at the new screen's top.
  screen.tabIndex = -1;
  app.replaceChildren(screen);
  const live = mountLive(app, clock);

  const known = (route: Route): AppRoute => {
    const needsRun = route.params?.['run'] !== undefined || route.params?.['streak'] !== undefined;
    const courses = needsRun ? [...new Set(store.carried().map(({ course }) => course))] : [];
    const found = appRoute(route, courses.flatMap((course) => store.events(course).map((event) => event.run.id)), store.carried().length > 0);
    return screens[found.name] ? found : HOME;
  };
  // The host and the router need each other: the host's screens navigate, and the router's changes mount screens.
  const nav: Navigation<AppRoute> = {
    go: (to, options) => router.nav.go(to, options),
    back: (to) => router.nav.back(to),
    href: (to) => router.nav.href(to),
  };
  const host = createHost<AppRoute>({
    el: screen,
    home: HOME,
    nav,
    store,
    clock,
    sound,
    live,
    haptics,
    reminders,
    account,
    problem: (what, error) => console.error(`ridgesong: a screen threw in ${what}`, error),
  });
  // Where each tab was scrolled to when it was last left. The browser's own guess, made before
  // the screen is drawn, would be wrong.
  win.history.scrollRestoration = 'manual';
  const places = new Map<RouteName, number>();
  const isTab = (name: RouteName) => TABS.some(({ key }) => key === name);
  // Opened from the Home Screen the screen may be what scrolls, not the page.
  const scrolled = () => Math.max(win.scrollY, screen.scrollTop);
  const scrollTo = (top: number, behavior: ScrollBehavior = 'instant') => {
    win.scrollTo({ top, behavior });
    screen.scrollTo({ top, behavior });
  };
  let shown: RouteName | null = null;
  let shownRoute: AppRoute | null = null;
  let shownAt = 0;
  const show = (route: AppRoute, moved: boolean, sent = false) => {
    const mount = screens[route.name] as Mount<AppRoute, AppRoute> | undefined;
    if (!mount) return;
    if (shown && isTab(shown)) places.set(shown, scrolled());
    // Settings slides in over You, and a page of Settings over Settings. Back slides the other way.
    const way = shownRoute ? slideBetween(shownRoute, route) : null;
    shown = route.name;
    shownRoute = route;
    shownAt = clock.elapsed();
    const draw = () => {
      screen.dataset['screen'] = route.name;
      host.show(mount, route);
    };
    if (way) slideOn(screen, clock, draw, way === 'back');
    else {
      endSlide(screen);
      draw();
    }
    // The screen went straight on to another, which has had its turn here.
    if (shown !== route.name) return;
    // A tab keeps its place, unless the app itself led there, as a lesson leads home.
    scrollTo(isTab(route.name) && !sent ? (places.get(route.name) ?? 0) : 0);
    if (moved) screen.focus({ preventScroll: true });
  };
  const still = stillness(doc);
  // A tap on the tab that's already open goes to its top. The link itself leads nowhere new.
  const again = (event: MouseEvent) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || !(event.target instanceof Element)) return;
    if (!event.target.closest('.tab57[aria-current]')) return;
    event.preventDefault();
    if (clock.elapsed() - shownAt >= DOUBLE_TAP) scrollTo(0, still() ? 'instant' : 'smooth');
  };
  screen.addEventListener('click', again);
  const router = createRouter<AppRoute>({ page: webRouterPage(win), known, home: HOME, show: (route, sent) => show(route, true, sent) });
  const stopPress = mountPress(screen, () => host.haptics());
  // Check the fence inside each input task too: its storage event may still be waiting.
  // Timers use the same check in the host. When the fence falls, reload the saved place.
  let paused = false;
  const ready = () => {
    const writable = store.writable();
    if (!writable) {
      paused = true;
      app.inert = true;
    } else if (paused) win.location.reload();
    return writable && !paused;
  };
  const guard = (event: Event) => {
    if (ready()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const inputs = ['click', 'pointerdown', 'pointerup', 'pointercancel', 'keydown', 'keyup', 'submit', 'input', 'change', 'compositionend'];
  for (const input of inputs) app.addEventListener(input, guard, { capture: true });
  const stopFence = store.subscribe(ready);
  if (ready()) show(router.current(), false);

  return {
    nav,
    current: () => router.current(),
    stop() {
      router.stop();
      stopFence();
      for (const input of inputs) app.removeEventListener(input, guard, { capture: true });
      stopPress();
      screen.removeEventListener('click', again);
      host.dispose();
    },
  };
}
