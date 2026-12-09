import '@fontsource/onest/latin-400.css';
import '@fontsource/onest/latin-500.css';
import '@fontsource/onest/latin-700.css';
import './screens.css';
import './app.css';
import { BUILD } from './build';
import type { Haptics } from './core/controller';
import { THEORY } from './courses';
import { lessonMount } from './lesson';
import type { LessonMountOptions } from './lesson';
import { REPORTS_ON, netlifyReports } from './report';
import { startShell } from './shell';
import type { Screens } from './shell';
import { pageClock, webClockPage } from './shell/clock';
import { sheetEdgeFor, startTopEdge, webStandalone } from './shell/edge';
import { edgePage, webEdgeReadings } from './shell/edge-page';
import { credits, homePage, plainPage } from './shell/pages';
import type { HomeLink } from './shell/pages';
import { mountSoundControl } from './sound/control';
import { soundPage } from './sound/page';
import { loadPiano, startSound } from './sound/web';
import { openWebStore } from './store';

const { engine } = startSound(window);
// The piano loads with the page and decodes without a tap, so the first note is usually already a piano.
const pianoReady = engine.load(() => loadPiano(window));

let clock = pageClock(webClockPage(window));
let haptics: Haptics | undefined;
let now: (() => number) | undefined;
// The sound check needs the engine itself, for its log and its single voices. No other screen does.
// From the Home Screen an iPhone blurs the top of the page, so the app keeps clear of it there.
const topEdge = startTopEdge(document.documentElement, webStandalone(window));
// The lesson's answer sheet is a floating card. `?sheet=edge` shows the full-bleed sheet instead, to compare.
document.documentElement.dataset['sheet'] = sheetEdgeFor(window.location.search);
// A deploy preview links its check pages from home. Opened from the Home Screen there is no address bar to reach them by.
const checks: readonly HomeLink[] = /^deploy-preview-\d+--/.test(window.location.hostname)
  ? [
      { label: 'Sound check', to: { name: 'sound' } },
      { label: 'Top edge check', to: { name: 'edge' } },
    ]
  : [];
// A report about a question goes to Netlify Forms. The flag shows only once the site takes them.
const sendReport = netlifyReports((url, init) => fetch(url, init), BUILD);
const report: LessonMountOptions['report'] = (ask, text) => sendReport(ask.id, text);
let screens: Screens = {
  home: homePage(checks),
  credits,
  sound: plainPage(() => soundPage(engine, BUILD)),
  edge: (el, ctx) => plainPage(() => edgePage({ doc: document, control: topEdge, readings: webEdgeReadings(window), ask: ctx.route.params ?? {} }))(el, ctx),
  lesson: lessonMount({ course: THEORY, ...(REPORTS_ON ? { report } : {}) }),
};

// The dev hook seeds saved progress and moves the date. It replaces saved progress, so a
// production build must not hold it: the test in tests/pipeline.test.ts checks that.
if (import.meta.env.MODE !== 'production') {
  const [{ installDev }, { installSoundDev }, parts, { samples }, { loggedHaptics }] = await Promise.all([import('./dev/hook'), import('./dev/sound'), import('./dev/parts'), import('./dev/lesson-sample'), import('./dev/haptics')]);
  haptics = loggedHaptics(window);
  installSoundDev(window, engine, pianoReady);
  const dev = await installDev(window, THEORY);
  // The moved date reaches both the store's days and every screen's clock.
  clock = dev.clock(clock);
  now = dev.now;
  screens = { ...screens, parts: parts.mount, lesson: lessonMount({ course: THEORY, samples, report }) };
}

const app = document.querySelector<HTMLElement>('#app');
if (!app) throw new Error('index.html has no #app element');

startShell({
  win: window,
  app,
  sound: () => engine.screen(),
  soundControl: (slot) => mountSoundControl(slot, engine),
  store: await openWebStore({ now }),
  clock,
  screens,
  ...(haptics ? { haptics } : {}),
});
