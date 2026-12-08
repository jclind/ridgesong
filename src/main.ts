import '@fontsource/onest/latin-400.css';
import '@fontsource/onest/latin-500.css';
import '@fontsource/onest/latin-700.css';
import './screens.css';
import './app.css';
import { BUILD } from './build';
import { startShell } from './shell';
import type { Screens } from './shell';
import { pageClock, webClockPage } from './shell/clock';
import { startTopEdge, webStandalone } from './shell/edge';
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
let now: (() => number) | undefined;
// The sound check needs the engine itself, for its log and its single voices. No other screen does.
// From the Home Screen an iPhone blurs the top of the page, so the app keeps clear of it there.
const topEdge = startTopEdge(document.documentElement, webStandalone(window));
// A deploy preview links its check pages from home. Opened from the Home Screen there is no address bar to reach them by.
const checks: readonly HomeLink[] = /^deploy-preview-\d+--/.test(window.location.hostname)
  ? [
      { label: 'Sound check', to: { name: 'sound' } },
      { label: 'Top edge check', to: { name: 'edge' } },
    ]
  : [];
let screens: Screens = {
  home: homePage(checks),
  credits,
  sound: plainPage(() => soundPage(engine, BUILD)),
  edge: (el, ctx) => plainPage(() => edgePage({ doc: document, control: topEdge, readings: webEdgeReadings(window), ask: ctx.route.params ?? {} }))(el, ctx),
};

// The dev hook seeds saved progress and moves the date. It replaces saved progress, so a
// production build must not hold it: the test in tests/pipeline.test.ts checks that.
if (import.meta.env.MODE !== 'production') {
  const [{ installDev }, { installSoundDev }, { THEORY }, parts] = await Promise.all([import('./dev/hook'), import('./dev/sound'), import('./courses'), import('./dev/parts')]);
  installSoundDev(window, engine, pianoReady);
  const dev = await installDev(window, THEORY);
  // The moved date reaches both the store's days and every screen's clock.
  clock = dev.clock(clock);
  now = dev.now;
  screens = { ...screens, parts: parts.mount };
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
});
