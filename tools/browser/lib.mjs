/**
 * What the browser checks share: a headless Chrome driven over its debugging socket, and a
 * small static server. No packages, only Node 26 and a Chrome on the machine.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';

const CHROME_PATHS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];

/** The Chrome to run: `CHROME_PATH` if set, or the first usual place that has one. */
export function findChrome() {
  const found = [process.env.CHROME_PATH, ...CHROME_PATHS].find((candidate) => candidate && existsSync(candidate));
  if (!found) throw new Error('No Chrome found. Set CHROME_PATH to a Chrome or Chromium binary.');
  return found;
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits until `test` returns something truthy, and returns it. Throws with `what` after `timeout` ms. */
export async function until(test, what, timeout = 10_000) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await test();
    if (value) return value;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(20);
  }
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.mp3': 'audio/mpeg', '.txt': 'text/plain; charset=utf-8' };

/** Serves a folder on a free port of this machine only. `headers` go on every answer, as a host's own would. */
export async function serve(dir, headers = {}) {
  const root = path.resolve(dir);
  const server = createServer((request, response) => {
    const name = decodeURIComponent(new URL(request.url ?? '/', 'http://x').pathname);
    const file = path.join(root, name.endsWith('/') ? `${name}index.html` : name);
    if (!file.startsWith(root + path.sep) || !existsSync(file)) {
      response.writeHead(404).end('not found');
      return;
    }
    response.writeHead(200, { ...headers, 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    response.end(readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return { url: `http://127.0.0.1:${port}`, close: () => new Promise((resolve) => server.close(resolve)) };
}

/**
 * Starts a headless Chrome with a fresh profile and connects to it. Every tab it opens
 * shares one profile, so two tabs on one address share `localStorage`, Web Locks, and
 * `storage` events, as two tabs of a learner's browser do.
 */
/** Every Chrome this process started and has not closed, with its profile folder. */
const live = new Set();
let watching = false;
/** Kills what is left, without waiting. It runs as the process goes, where nothing can be awaited. */
function reap() {
  for (const one of live) {
    try {
      one.chrome.kill('SIGKILL');
    } catch {
      // Gone already.
    }
    try {
      rmSync(one.profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    } catch {
      // Chrome may still be letting go of a file. The folder is in the system's temp space.
    }
  }
  live.clear();
}
/**
 * A check that throws, or is stopped by a signal, never reaches its own `close`. So the
 * first launch hooks the ways a process ends: `exit` covers a throw and a plain exit, and
 * each signal is turned into an exit with the code a shell would report for it.
 */
function watch() {
  if (watching) return;
  watching = true;
  process.on('exit', reap);
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) process.on(signal, () => process.exit(code));
}

export async function launchChrome({ args = [] } = {}) {
  watch();
  const profile = mkdtempSync(path.join(tmpdir(), 'ridgesong-chrome-'));
  const chrome = spawn(
    findChrome(),
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--mute-audio',
      '--autoplay-policy=no-user-gesture-required',
      // A tab that isn't in front still gets its timers on time. Without these a second tab's timers drop to one a second.
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      ...args,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  const mine = { chrome, profile };
  live.add(mine);
  chrome.once('exit', () => live.delete(mine));
  const portFile = path.join(profile, 'DevToolsActivePort');
  await until(() => existsSync(portFile) && readFileSync(portFile, 'utf8').includes('\n'), 'Chrome to start', 20_000);
  const [port, browserPath] = readFileSync(portFile, 'utf8').split('\n');
  const socket = new WebSocket(`ws://127.0.0.1:${port}${browserPath}`);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('could not connect to Chrome')), { once: true });
  });

  let ids = 0;
  const waiting = new Map();
  const listeners = new Set();
  socket.addEventListener('message', (message) => {
    const data = JSON.parse(message.data);
    if (data.id !== undefined) {
      const pending = waiting.get(data.id);
      waiting.delete(data.id);
      if (!pending) return;
      if (data.error) pending.reject(new Error(`${pending.method}: ${data.error.message}`));
      else pending.resolve(data.result);
    } else {
      for (const listener of listeners) listener(data);
    }
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++ids;
      waiting.set(id, { resolve, reject, method });
      socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });

  /** Opens a tab on `url` and waits for it to load. */
  const newTab = async (url) => {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const call = (method, params) => send(method, params, sessionId);
    const events = [];
    const heard = (data) => {
      if (data.sessionId === sessionId) events.push(data);
    };
    listeners.add(heard);
    const errors = [];
    listeners.add((data) => {
      if (data.sessionId !== sessionId) return;
      if (data.method === 'Runtime.exceptionThrown') errors.push(data.params.exceptionDetails.exception?.description ?? data.params.exceptionDetails.text);
    });
    await call('Page.enable');
    await call('Runtime.enable');
    const tab = {
      targetId,
      sessionId,
      send: call,
      /** Every protocol event this tab has sent, oldest first. */
      events,
      /** Uncaught errors the page threw. */
      errors,
      async goto(to) {
        const from = events.length;
        await call('Page.navigate', { url: to });
        await until(() => events.slice(from).some((event) => event.method === 'Page.loadEventFired'), `${to} to load`);
      },
      /**
       * Runs `body` in the page as the inside of an async function and returns what it
       * returns, which has to survive JSON. `args` is handed over as `args`. Throws what the page threw.
       */
      async evaluate(body, args = null) {
        const expression = `(async (args) => { ${body}\n})(${JSON.stringify(args)})`;
        const { result, exceptionDetails } = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
        return result.value;
      },
      async close() {
        listeners.delete(heard);
        await send('Target.closeTarget', { targetId });
      },
    };
    await tab.goto(url);
    return tab;
  };

  return {
    send,
    newTab,
    async close() {
      // A Chrome that does not answer is killed after two seconds.
      const gone = new Promise((resolve) => (chrome.exitCode === null && chrome.signalCode === null ? chrome.once('exit', resolve) : resolve()));
      send('Browser.close').catch(() => chrome.kill());
      const timer = setTimeout(() => chrome.kill('SIGKILL'), 2000);
      await gone;
      clearTimeout(timer);
      live.delete(mine);
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}
