import '@fontsource/onest/latin-400.css';
import '@fontsource/onest/latin-500.css';
import '@fontsource/onest/latin-700.css';
import './app.css';
import { APP_NAME } from './name';

const app = document.querySelector<HTMLElement>('#app');
if (!app) throw new Error('index.html has no #app element');

const title = document.createElement('h1');
title.className = 'wordmark';
title.textContent = APP_NAME;
app.replaceChildren(title);
