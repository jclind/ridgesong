import '@fontsource/onest/latin-400.css';
import '@fontsource/onest/latin-500.css';
import '@fontsource/onest/latin-700.css';
import './screens.css';
import './app.css';
import { APPLE_LOGO_MARK, showsAppleLogo } from './offer/apple';
import { settingsMount } from './settings';
import { youMount } from './you';
import { firebaseConfig } from './account/config';
import type { FirebaseConfig } from './account/config';
import type { Server } from './account/server';
import { webAccount } from './account/web';
import { BUILD } from './build';
import type { Haptics, Reminders } from './core/controller';
import { createHandoff } from './core/handoff';
import type { Store } from './core/storage';
import { webCopy } from './core/web';
import { SHELF, THEORY } from './courses';
import { checkpointEndMount } from './checkpoint';
import { courseMount } from './course-page';
import type { PageLink } from './course-page';
import { firstMount } from './first';
import { homeMount } from './home';
import { lessonMount } from './lesson';
import { reviewMount } from './lesson/daily';
import type { LessonMountOptions } from './lesson';
import type { Finished, TryEnded } from './lesson/next';
import { lessonEndMount } from './lesson-end';
import { practiceMount, testEndMount, testMount } from './mastery';
import type { TestEnded } from './mastery';
import { CONTACT, policy, privacyPage } from './privacy';
import { REPORTS_ON, netlifyReports } from './report';
import { startShell } from './shell';
import type { Screens, Shell } from './shell';
import { pageClock, webClockPage } from './shell/clock';
import { sheetEdgeFor, startTopEdge, webStandalone } from './shell/edge';
import { edgePage, webEdgeReadings } from './shell/edge-page';
import { credits, plainPage } from './shell/pages';
import { addressOf } from './shell/router';
import { soundPage } from './sound/page';
import { songbookMount } from './songbook';
import { inShell, loadPiano, startAppSound, startSound } from './sound/web';
import { openNativeStore, openWebStore } from './store';
import { streakMount } from './streak';
import { createShelf, onShelf } from './tabs/courses';

// Inside the iOS app the page also has the app's files, its haptics, and its sound player. The site never loads that code.
const inApp = inShell(window);
// The startup screen, each time the app is opened. An account loads the app again in the middle, and that shows none.
// The site has none either. A preview and a dev build show it where the address asks, with `?startup`.
const opens = inApp ? window.performance.getEntriesByType('navigation').every((entry) => (entry as PerformanceNavigationTiming).type !== 'reload') : import.meta.env.MODE !== 'production' && new URLSearchParams(window.location.search).has('startup');
const introCode = opens ? import('./intro') : null;
const native = inApp ? await import('./native') : null;

// In the app, the app's player plays every sound, so the silent switch doesn't mute it and other apps' audio keeps playing.
const { engine } = native ? startAppSound(window, native.appPlayer) : startSound(window);
// The piano loads with the page and decodes without a tap, so the first note is usually already a piano.
const pianoReady = engine.load(() => loadPiano(window));

let clock = pageClock(webClockPage(window));
// A pattern is timed by the sound it belongs to, so it waits as long as the sound takes to reach the ear.
let haptics: Haptics | undefined = native?.appHaptics(() => engine.latency());
const intro = (await introCode)?.startIntro({ doc: document, clock, ...(haptics ? { haptics } : {}) });
let now: (() => number) | undefined;
let reminders: Reminders | undefined;
let started: ((shell: Shell, store: Store) => void) | undefined;
// Accounts and sync. A build has them when it has a server's side to load, and a learner who never signs in loads none of it.
// A build with a Firebase config in its environment has them, with Sign in with Apple as the one way in: the system's sheet in
// the app, and Apple's window on the site. A preview and a dev build also have a stand-in to try them with.
let server: (() => Promise<Server>) | undefined;
let firebase: FirebaseConfig | null = null;
// The build writes the config's own text in here, or nothing. With nothing, it drops this block, and with it every file of Firebase.
if (import.meta.env.VITE_FIREBASE_CONFIG) {
  const config = firebaseConfig(import.meta.env.VITE_FIREBASE_CONFIG);
  firebase = config;
  if (!config) console.warn('ridgesong: VITE_FIREBASE_CONFIG is not a Firebase config, so this build has no accounts');
  else server = native ? async () => (await import('./account/apple-app')).appServer(config, native.appleSheet) : async () => (await import('./account/apple')).appleServer(config);
}
// The sound check needs the engine itself, for its log and its single voices. No other screen does.
// From the Home Screen an iPhone blurs the top of the page, so the app keeps clear of it there.
const topEdge = startTopEdge(document.documentElement, webStandalone(window));
// The lesson's answer sheet is a floating card. `?sheet=edge` shows the full-bleed sheet instead, to compare.
document.documentElement.dataset['sheet'] = sheetEdgeFor(window.location.search);
// Apple's logo on the button is a character of the system's font, which only an Apple device draws.
document.documentElement.toggleAttribute(APPLE_LOGO_MARK, showsAppleLogo({ inApp, userAgent: window.navigator.userAgent }));
const course = THEORY;
// Which course is open. A page about a lesson or a card gets the course that has it.
const shelf = createShelf(SHELF);
/** The site's one address. */
const SITE = 'https://ridgesong.jesselind.com/';
// A deploy preview links its check pages from the course. Opened from the Home Screen there is no address bar to reach them by.
const onPreview = /^deploy-preview-\d+--/.test(window.location.hostname);
const checks: PageLink[] = onPreview
  ? [
      { label: 'Sound check', to: { name: 'sound' } },
      { label: 'Top edge check', to: { name: 'edge' } },
    ]
  : [];
// A finished lesson hands the pages after it the sitting they are about. It is kept in memory, so a reload plays nothing again.
const finished = createHandoff<Finished>();
const tried = createHandoff<TryEnded>();
const tested = createHandoff<TestEnded>();
// What Settings leaves for You to say to a screen reader, after a sign-out or a delete.
const said = createHandoff<string>();
// It also links ways into home, the streak page, the checkpoint, section 2, and the mastery test, each of which replaces the preview's saved
// progress. Netlify builds a preview with `--mode preview`, and no other build holds them.
/** Lessons that are never saved, which no production build has. */
let samples: LessonMountOptions['samples'];
if (import.meta.env.MODE === 'preview' && onPreview) {
  const { applyTry, previewReminders, previewServer, readingSamples, tryLinks } = await import('./dev/preview');
  samples = readingSamples;
  // The stand-in, or Sign in with Apple itself once a link asks for it in a preview built with a Firebase config.
  server = previewServer(window, server);
  const ended = await applyTry(window, course);
  if (ended) finished.leave(ended);
  reminders = previewReminders(window) ?? undefined;
  checks.push(...tryLinks(firebase !== null));
}
// A preview's build opened at any other address, as by a deploy's own permanent link, has no accounts, as before: its real side is reached only from the link that asks.
if (import.meta.env.MODE === 'preview' && !onPreview) server = undefined;
// A report about a question goes to Netlify Forms. The flag shows only once the site takes them.
// The app's pages come from the app itself, so it posts to the site, and needs no answer back.
const sendReport = inApp ? netlifyReports((url, init) => fetch(url, { ...init, mode: 'no-cors' }), BUILD, SITE) : netlifyReports((url, init) => fetch(url, init), BUILD);
const report: LessonMountOptions['report'] = (ask, text) => sendReport(ask.id, text);
const mastery = { tested, finished, ...(REPORTS_ON ? { report } : {}) };
let screens: Screens = {
  home: onShelf(shelf, (open) => homeMount({ course: open, finished, turned: shelf.turned })),
  course: onShelf(shelf, (open) => courseMount({ course: open, links: checks, turned: shelf.turned })),
  songbook: onShelf(shelf, (open) => songbookMount({ course: open })),
  first: firstMount({ course, over: finished, said, ...(REPORTS_ON ? { report } : {}) }),
  credits,
  // The policy's words follow the build: one with a Firebase config says what signing in sends.
  privacy: plainPage(() => ({ el: privacyPage(policy(firebase !== null)) })),
  you: onShelf(shelf, (open) => youMount({ course: open, build: BUILD, contact: CONTACT, place: inApp ? 'phone' : 'browser', said })),
  settings: settingsMount({ course, build: BUILD, contact: CONTACT, copy: webCopy(window), place: inApp ? 'phone' : 'browser', privacy: addressOf({ name: 'privacy' }), said }),
  // The two check pages are the site's, for a phone to open by address. The app has no address bar, so the build made for it leaves them out.
  ...(import.meta.env.VITE_FOR_APP
    ? {}
    : {
        sound: plainPage(() => soundPage(engine, BUILD)),
        edge: ((el, ctx) => plainPage(() => edgePage({ doc: document, control: topEdge, readings: webEdgeReadings(window), ask: ctx.route.params ?? {} }))(el, ctx)) satisfies Screens['edge'],
      }),
  lesson: onShelf(shelf, (open) => lessonMount({ course: open, finished, tried, ...(samples ? { samples } : {}), ...(REPORTS_ON ? { report } : {}) })),
  'checkpoint-end': onShelf(shelf, (open) => checkpointEndMount({ course: open, tried, finished })),
  'lesson-end': onShelf(shelf, (open) => lessonEndMount({ course: open, finished, place: inApp ? 'phone' : 'browser' })),
  test: onShelf(shelf, (open) => testMount({ ...mastery, course: open })),
  'test-end': onShelf(shelf, (open) => testEndMount({ ...mastery, course: open })),
  practice: onShelf(shelf, (open) => practiceMount({ ...mastery, course: open })),
  review: onShelf(shelf, (open) => reviewMount({ course: open, finished, ...(REPORTS_ON ? { report } : {}) })),
  streak: onShelf(shelf, (open) => streakMount({ course: open })),
};

// The dev hook seeds saved progress and moves the date. It replaces saved progress, so a
// production build must not hold it: the test in tests/pipeline.test.ts checks that.
if (import.meta.env.MODE !== 'production' && import.meta.env.MODE !== 'preview') {
  const [{ installDev }, { installSoundDev }, parts, lessons, { loggedHaptics }, { installFinish }, { devServer }] = await Promise.all([import('./dev/hook'), import('./dev/sound'), import('./dev/parts'), import('./dev/lesson-sample'), import('./dev/haptics'), import('./dev/finish'), import('./dev/account')]);
  // No accounts unless the address asks: the stand-in with `?account=`, or Firebase's emulators with `?server=emulator`.
  // A dev build never signs in for real, whatever config its environment holds: it makes up progress, and the checks run it.
  server = devServer(window, () => import('./account/emulator')) ?? undefined;
  haptics = loggedHaptics(window);
  installSoundDev(window, engine, pianoReady);
  started = (shell, store) => installFinish(window, store, course.id, finished, shell.nav);
  const dev = await installDev(window, course);
  // The moved date reaches both the store's days and every screen's clock.
  clock = dev.clock(clock);
  now = dev.now;
  screens = { ...screens, parts: parts.mount, lesson: onShelf(shelf, (open) => lessonMount({ course: open, samples: lessons.samples, report, finished, tried })) };
}

const app = document.querySelector<HTMLElement>('#app');
if (!app) throw new Error('index.html has no #app element');

const store = native ? await openNativeStore({ files: native.appFiles, now }) : await openWebStore({ now });
// The app sets the daily reminder from the log. The site has none, and a preview's try link stands one in.
if (native) reminders = await native.appReminders({ win: window, plugin: native.reminderPlugin, store, course, now });
// A browser with no Web Locks gets no account, and is then as a build that has none.
const account = (server && webAccount({ win: window, store, server, ...(native ? { files: native.appFiles } : {}) })) ?? undefined;
const shell = startShell({
  win: window,
  app,
  sound: () => engine.screen(),
  store,
  clock,
  screens,
  ...(haptics ? { haptics } : {}),
  ...(reminders ? { reminders } : {}),
  ...(account ? { account } : {}),
});
started?.(shell, store);
intro?.ready();
