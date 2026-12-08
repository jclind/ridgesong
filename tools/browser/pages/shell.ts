/**
 * Proves the shell in a real page. `run.mjs` reads the results.
 *
 * 1. The real router and host, on the page's own clock and history, with a busy toy
 *    screen: after a route change made each way a route can change, nothing of the old
 *    screen is left. The page's timers, frames, and listeners are counted by the same
 *    watcher the remount check uses.
 * 2. The remount check on the app's own screens.
 */
import type { Ctx, Mount, Route, Sound } from '../../../src/core/controller';
import type { Store } from '../../../src/core/storage';
import { creditsPage } from '../../../src/credits';
import { PART_NAMES, mount as partsMount } from '../../../src/dev/parts';
import { checkRemount, watchPage } from '../../../src/dev/remount';
import { startShell } from '../../../src/shell';
import { pageClock, webClockPage } from '../../../src/shell/clock';
import { credits, home, plainPage } from '../../../src/shell/pages';
import type { AppRoute } from '../../../src/shell/routes';
import { CUE_TIMES } from '../../../src/sound/cues';
import { soundPage } from '../../../src/sound/page';
import { startSound } from '../../../src/sound/web';

interface Line {
  readonly ok: boolean;
  readonly name: string;
  readonly detail: readonly string[];
}

declare global {
  interface Window {
    proveShell(): Promise<Line[]>;
  }
}

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const frames = (count: number) => new Promise<void>((done) => {
  const step = (left: number) => (left ? requestAnimationFrame(() => step(left - 1)) : done());
  step(count);
});

window.proveShell = async () => {
  const lines: Line[] = [];
  const note = (ok: boolean, name: string, detail: readonly string[] = []) => void lines.push({ ok, name, detail });

  // ---- the real shell, with toy screens ----
  const busy = { ticks: 0, frames: 0, keys: 0, late: 0, disposed: 0, ctx: null as Ctx<AppRoute, AppRoute> | null };
  let hushed = 0;
  const quiet = (label: string): Mount<AppRoute, AppRoute> => (el) => {
    const p = document.createElement('p');
    p.dataset['toy'] = label;
    p.textContent = label;
    el.replaceChildren(p);
    return () => {};
  };
  const screens = {
    home: quiet('home'),
    sound: quiet('sound'),
    // Everything a screen may do, done by the rules, and kept going until the host stops it.
    credits: ((el, ctx) => {
      busy.ctx = ctx;
      const p = document.createElement('p');
      p.dataset['toy'] = 'busy';
      el.replaceChildren(p);
      ctx.clock.every(20, () => {
        busy.ticks += 1;
        p.textContent = String(busy.ticks);
      });
      const move = () => {
        busy.frames += 1;
        ctx.clock.frame(move);
      };
      ctx.clock.frame(move);
      ctx.clock.after(60_000, () => (busy.late += 1));
      window.addEventListener('keydown', () => (busy.keys += 1), { signal: ctx.signal });
      document.addEventListener('visibilitychange', () => {}, { signal: ctx.signal });
      ctx.live.say('Busy screen.');
      const observer = new MutationObserver(() => {});
      observer.observe(el, { childList: true, subtree: true });
      return () => {
        busy.disposed += 1;
        observer.disconnect();
      };
    }) as Mount<AppRoute, AppRoute>,
    // A screen that leaves while it is still mounting, when asked to.
    parts: ((el, ctx) => {
      const p = document.createElement('p');
      p.dataset['toy'] = 'parts';
      el.replaceChildren(p);
      const stop = ctx.clock.every(20, () => (busy.late += 1));
      if (ctx.route.name === 'parts' && ctx.route.params?.part === 'leave') ctx.nav.go({ name: 'home' }, { replace: true });
      return stop;
    }) as Mount<AppRoute, AppRoute>,
  };
  const cue = () => {};
  const sound = (): Sound => ({ wake: () => {}, awake: true, now: () => 0, hush: () => void (hushed += 1), latency: () => 0, note: () => {}, cues: { right: cue, wrong: cue, fill: cue, card: cue, slot: cue, chip: cue, stats: cue, streak: cue, barFull: cue, reveal: cue, times: CUE_TIMES } });
  const app = document.querySelector<HTMLElement>('#app') as HTMLElement;
  history.replaceState(null, '', '#/');
  const shell = startShell({ win: window, app, sound, soundControl: () => () => {}, store: { record: () => ({}) } as unknown as Store, clock: pageClock(webClockPage(window)), screens });
  const screen = app.querySelector<HTMLElement>('.screen') as HTMLElement;
  const shown = () => ({ toys: [...screen.children].map((child) => (child as HTMLElement).dataset['toy'] ?? child.tagName), stamp: screen.dataset['screen'], hash: location.hash, focus: document.activeElement === screen, polite: app.querySelector('.liveline')?.textContent ?? null });
  const atStart = shown();
  note(atStart.toys.join() === 'home' && atStart.stamp === 'home' && !atStart.focus, 'the shell shows home at the bare address, stamps the screen with the route, and leaves focus alone on the first load', [JSON.stringify(atStart)]);
  const bodyAtRest = document.body.children.length;
  const appAtRest = app.children.length;
  // The watcher only looks while a screen is being torn down: `pending` changes nothing, so
  // whatever is gone afterward is gone because the host took it away.
  const watch = watchPage();

  const ways: [string, () => void, string][] = [
    ['ctx.nav.go', () => shell.nav.go({ name: 'home' }), 'home'],
    ["the browser's Back button", () => history.back(), 'home'],
    ['an address typed by hand', () => (location.hash = '#sound'), 'sound'],
    ['a link on the page', () => { const a = document.createElement('a'); a.href = shell.nav.href({ name: 'sound' }); screen.append(a); a.click(); }, 'sound'],
  ];
  for (const [way, leave, lands] of ways) {
    if (shell.current().name !== 'home') { shell.nav.go({ name: 'home' }); await frames(2); }
    shell.nav.go({ name: 'credits' });
    await wait(160);
    const running = { ...busy };
    const during = watch.pending();
    const old = busy.ctx as Ctx<AppRoute, AppRoute>;
    const hushedBefore = hushed;
    let aborted = false;
    old.signal.addEventListener('abort', () => (aborted = true));
    leave();
    await frames(3);
    await wait(120);
    const left = watch.pending();
    const after = { ...busy };
    // What a screen that kept its ctx might still try.
    old.clock.after(1, () => (busy.late += 1));
    old.clock.frame(() => (busy.late += 1));
    old.clock.every(1, () => (busy.late += 1));
    old.nav.go({ name: 'credits' });
    old.live.say('Too late.');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    await wait(160);
    const end = { ...busy };
    const now = shown();
    const problems = [
      running.ticks > 3 && running.frames > 3 ? '' : `the busy screen was not busy: ${running.ticks} ticks and ${running.frames} frames`,
      ['setTimeout', 'setInterval', 'requestAnimationFrame', '"keydown" listener', '"visibilitychange" listener'].every((kind) => during.some((line) => line.includes(kind))) ? '' : `the watcher did not see all five of the busy screen's timers, frames, and listeners while it ran: ${during.join('; ')}`,
      ...left,
      aborted && old.signal.aborted ? '' : 'the old signal was not aborted',
      after.disposed === running.disposed + 1 ? '' : `dispose ran ${after.disposed - running.disposed} times`,
      end.ticks === after.ticks && end.frames === after.frames ? '' : `the old screen still ran: ${end.ticks - after.ticks} ticks and ${end.frames - after.frames} frames after the change`,
      end.late === 0 && end.keys === running.keys ? '' : `the old screen acted after it was disposed: ${end.late} late timers, ${end.keys - running.keys} keys heard`,
      hushed === hushedBefore + 1 ? '' : `its sound was hushed ${hushed - hushedBefore} times`,
      now.toys.join() === lands && now.stamp === lands ? '' : `the screen holds ${now.toys.join()} stamped ${now.stamp}, not ${lands}`,
      now.hash === (lands === 'home' ? '#/' : `#/${lands}`) ? '' : `the address is ${now.hash}`,
      now.focus ? '' : 'focus did not move to the new screen',
      now.polite === '' ? '' : `the live region still says "${now.polite}"`,
      document.body.children.length === bodyAtRest && app.children.length === appAtRest ? '' : `the page gained elements: ${document.body.children.length - bodyAtRest} on body, ${app.children.length - appAtRest} in the app`,
      shell.current().name === lands ? '' : `the router says ${shell.current().name}`,
    ].filter(Boolean);
    note(problems.length === 0, `a route change by ${way} disposes the busy screen and leaves nothing behind`, problems.length ? problems : [`while it ran: ${during.join(', ')}. After: none. ${running.ticks} ticks and ${running.frames} frames before, 0 after`]);
  }

  // A screen that navigates from inside its own mount.
  shell.nav.go({ name: 'home' });
  await frames(2);
  location.hash = '#/parts?part=leave';
  await frames(3);
  await wait(120);
  const afterLeave = shown();
  const leftByLeaver = watch.pending();
  note(afterLeave.toys.join() === 'home' && afterLeave.hash === '#/' && leftByLeaver.length === 0 && busy.late === 0, 'a screen that moves on from inside its own mount is disposed, and the screen it went to is the only one on the page', [JSON.stringify(afterLeave), ...leftByLeaver]);

  // An address with no screen.
  location.hash = '#/nowhere?x=1';
  await frames(3);
  const lost = shown();
  note(lost.toys.join() === 'home' && lost.hash === '#/', 'an address the app does not have shows home and puts home in the address', [JSON.stringify(lost)]);

  shell.stop();
  await frames(2);
  const afterStop = watch.pending();
  watch.leftovers();
  watch.stop();
  note(afterStop.length === 0 && screen.children.length === 0, 'stopping the shell leaves no timer, frame, or listener of its own', afterStop);

  // ---- the remount check on the app's own screens ----
  const { engine } = startSound(window);
  const real: [string, Mount<AppRoute, AppRoute>, AppRoute][] = [
    ['home', home as Mount<AppRoute, AppRoute>, { name: 'home' }],
    ['credits', credits as Mount<AppRoute, AppRoute>, { name: 'credits' }],
    ['credits, built fresh', plainPage<AppRoute>(() => ({ el: creditsPage() })), { name: 'credits' }],
    ['sound check', plainPage<AppRoute>(() => soundPage(engine, 'check')), { name: 'sound' }],
    ['shared parts', partsMount as Mount<AppRoute, AppRoute>, { name: 'parts' }],
    ...PART_NAMES.map((part): [string, Mount<AppRoute, AppRoute>, AppRoute] => [`shared part "${part}"`, partsMount as Mount<AppRoute, AppRoute>, { name: 'parts', params: { part } }]),
  ];
  for (const [name, mount, route] of real) {
    const report = await checkRemount<AppRoute, Route>({
      mount: mount as unknown as Mount<AppRoute, Route>,
      route,
      length: 600,
      // A press on the first control 200 ms in, where the screen has one that stays on the page.
      drive: (el, at) => at(200, () => el.querySelector<HTMLElement>('#part, button.pill')?.click()),
    });
    note(report.ok, `remount check, the app's screen "${name}" passes`, report.problems.slice(0, 6));
  }
  return lines;
};
