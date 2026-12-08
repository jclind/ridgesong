import '@fontsource/onest/latin-400.css';
import '@fontsource/onest/latin-500.css';
import '@fontsource/onest/latin-700.css';
import './app.css';
import { APP_NAME } from './name';

// The dev hook seeds saved progress and moves the date. It replaces saved progress, so a
// production build must not hold it: the test in tests/pipeline.test.ts checks that.
if (import.meta.env.MODE !== 'production') {
  const [{ installDev }, { THEORY }] = await Promise.all([import('./dev/hook'), import('./courses')]);
  await installDev(window, THEORY);
}

const app = document.querySelector<HTMLElement>('#app');
if (!app) throw new Error('index.html has no #app element');

const title = document.createElement('h1');
title.className = 'wordmark';
title.textContent = APP_NAME;
app.replaceChildren(title);
