import '@fontsource/onest/latin-400.css';
import '@fontsource/onest/latin-500.css';
import '@fontsource/onest/latin-700.css';
import './app.css';
import { BUILD } from './build';
import { creditsPage } from './credits';
import { APP_NAME } from './name';
import { mountSoundControl } from './sound/control';
import { soundPage } from './sound/page';
import { loadPiano, startSound } from './sound/web';

const { engine } = startSound(window);
// The piano loads with the page and decodes without a tap, so the first note is usually already a piano.
const pianoReady = engine.load(() => loadPiano(window));

// The dev hook seeds saved progress and moves the date. It replaces saved progress, so a
// production build must not hold it: the test in tests/pipeline.test.ts checks that.
if (import.meta.env.MODE !== 'production') {
  const [{ installDev }, { installSoundDev }, { THEORY }] = await Promise.all([import('./dev/hook'), import('./dev/sound'), import('./courses')]);
  installSoundDev(window, engine, pianoReady);
  await installDev(window, THEORY);
}

const app = document.querySelector<HTMLElement>('#app');
if (!app) throw new Error('index.html has no #app element');

function home(): HTMLElement {
  const page = document.createElement('div');
  page.className = 'home';
  const title = document.createElement('h1');
  title.className = 'wordmark';
  title.textContent = APP_NAME;
  const credits = document.createElement('a');
  credits.className = 'footlink';
  credits.href = '#credits';
  credits.textContent = 'Credits';
  page.append(title, credits);
  return page;
}

// A top bar that keeps its height whether or not it shows anything, so the control for
// turning sound back on can appear without moving the page, and the screen under it.
const bar = document.createElement('div');
bar.className = 'topbar';
const screen = document.createElement('div');
screen.className = 'screen';
app.replaceChildren(bar, screen);
mountSoundControl(bar, engine);

// Three pages by the word after the # in the address, until the router arrives.
let leave = () => {};
function show(): void {
  leave();
  leave = () => {};
  const name = window.location.hash.slice(1);
  if (name === 'sound') {
    const page = soundPage(engine, BUILD);
    leave = page.dispose;
    screen.replaceChildren(page.el);
  } else if (name === 'credits') {
    screen.replaceChildren(creditsPage());
  } else {
    screen.replaceChildren(home());
  }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', show);
show();
