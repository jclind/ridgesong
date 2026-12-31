/**
 * Proves the shell in a real page. `run.mjs` reads the results.
 *
 * 1. The real router and host, on the page's own clock and history, with a busy toy
 *    screen: after a route change made each way a route can change, nothing of the old
 *    screen is left. The page's timers, frames, and listeners are counted by the same
 *    watcher the remount check uses.
 * 2. The remount check on the app's own screens.
 */
import '../../../src/screens.css';
import '../../../src/app.css';
import { settingsMount } from '../../../src/settings';
import { youMount } from '../../../src/you';
import type { Ctx, Mount, Route, Sound } from '../../../src/core/controller';
import { STORAGE_KEY } from '../../../src/core/storage';
import type { Store } from '../../../src/core/storage';
// The theory course on its own, with no course beside it. `reading.mjs` checks the two together.
import { THEORY as WHOLE } from '../../../src/courses/theory';
import { creditsPage } from '../../../src/credits';
import { PART_NAMES, mount as partsMount } from '../../../src/dev/parts';
import { memoryBackend } from '../../../src/dev/memory-backend';
import { checkRemount, watchPage } from '../../../src/dev/remount';
import { seed } from '../../../src/dev/seed';
import { checkpointEndMount } from '../../../src/checkpoint';
import { courseMount } from '../../../src/course-page';
import { firstMount } from '../../../src/first';
import { homeMount } from '../../../src/home';
import { lessonEndMount } from '../../../src/lesson-end';
import { reviewMount } from '../../../src/lesson/daily';
import { practiceMount, testEndMount, testMount } from '../../../src/mastery';
import { startShell } from '../../../src/shell';
import { pageClock, webClockPage } from '../../../src/shell/clock';
import { credits, plainPage } from '../../../src/shell/pages';
import type { AppRoute } from '../../../src/shell/routes';
import { songbookMount } from '../../../src/songbook';
import { CUE_TIMES } from '../../../src/sound/cues';
import { soundPage } from '../../../src/sound/page';
import { startSound } from '../../../src/sound/web';
import { createStore } from '../../../src/store/store';
import { streakMount } from '../../../src/streak';
import { oneSection } from '../../../tests/support/sample-section';

/** These checks are about a screen at a place in a course, and most of them at the place where the course ends. They play a course of one section, so the end is a checkpoint away. */
const THEORY = oneSection(WHOLE);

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
  const sound = (): Sound => ({ wake: () => {}, awake: true, now: () => 0, hush: () => void (hushed += 1), latency: () => 0, note: () => {}, cues: { right: cue, wrong: cue, fill: cue, card: cue, slot: cue, chip: cue, headStart: cue, five: cue, stats: cue, streak: cue, week: cue, barFull: cue, reveal: cue, climb: cue, lanterns: cue, beat: cue, question: cue, times: CUE_TIMES } });
  const app = document.querySelector<HTMLElement>('#app') as HTMLElement;
  history.replaceState(null, '', '#/');
  const shell = startShell({ win: window, app, sound, store: { writable: () => true, subscribe: () => () => {}, carried: () => [], record: () => ({}) } as unknown as Store, clock: pageClock(webClockPage(window)), screens });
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

  // ---- and on the first visit, home, the pages after a lesson, and the streak page, from saved progress ----
  const startAt = Date.UTC(2026, 11, 9, 17);
  const progress = async (state: string) => {
    const { text } = await seed(state, { course: THEORY, now: startAt, timeZone: 'UTC' });
    const saved = text === null ? {} : { [STORAGE_KEY]: text };
    const store = await createStore({ backend: memoryBackend(saved), now: () => startAt, timeZone: 'UTC', locks: null });
    const run = store.events(THEORY.id).filter((event) => event.type === 'end').at(-1)?.run.id ?? '';
    const open = store.events(THEORY.id).filter((event) => event.type === 'start').at(-1)?.run.id ?? '';
    return { saved, run, open };
  };
  const click = (selector: string) => (el: HTMLElement) => void el.querySelector(selector)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  type Step = [ms: number, step: (el: HTMLElement) => void];
  interface Case {
    readonly name: string;
    readonly state: string;
    /** Arrived from a lesson, so the page plays. */
    readonly plays?: boolean;
    readonly screen: 'home' | 'course' | 'songbook' | 'stats' | 'streak-build' | 'streak' | 'opening' | 'hello' | 'questions' | 'tune' | 'card' | 'checkpoint-end' | 'test' | 'test-run' | 'test-end' | 'practice' | 'review' | 'you' | 'settings' | 'settings-backup';
    readonly length: number;
    readonly points: readonly [number, number, number];
    readonly steps?: readonly Step[];
  }
  const cases: Case[] = [
    { name: 'home with nothing played, a tap on the chip', state: 'warmed-up', screen: 'home', length: 1200, points: [100, 500, 900], steps: [[800, click('#streak')]] },
    { name: 'home at rest, a tap on a stop and on Start', state: 'lesson-3-next', screen: 'home', length: 1200, points: [100, 450, 900], steps: [[200, click('#start')], [300, click('.ridge [data-m]')], [600, (el) => el.querySelector('#start')?.dispatchEvent(new Event('pointerdown', { bubbles: true }))]] },
    { name: 'home playing a finished lesson', state: 'lesson-3-done', plays: true, screen: 'home', length: 6000, points: [900, 1800, 3150] },
    { name: 'the stats page playing', state: 'lesson-3-done', plays: true, screen: 'stats', length: 2400, points: [200, 1000, 1700], steps: [[1900, click('#ldgo')]] },
    { name: 'the stats page at rest', state: 'lesson-3-done', screen: 'stats', length: 800, points: [100, 300, 500], steps: [[200, click('#ldgo')]] },
    { name: 'the streak build', state: 'lesson-3-done', plays: true, screen: 'streak-build', length: 4200, points: [1200, 1600, 3000], steps: [[3900, click('#ldgo')]] },
    { name: 'the streak page, two weeks played', state: 'year', screen: 'streak', length: 2400, points: [350, 900, 1500], steps: [[300, click('[data-w="1"]')], [800, click('[data-w="3"]')]] },
    { name: "the first visit's opening page, Get started pressed and the wait for sound", state: 'fresh', screen: 'opening', length: 2000, points: [100, 300, 700], steps: [[200, click('#go')], [900, click('#go')]] },
    { name: "the first visit's hello, a key tapped and then Continue", state: 'fresh', screen: 'hello', length: 900, points: [100, 400, 700], steps: [[200, click('#kb [data-m="64"]')], [600, click('#go')]] },
    { name: "the first visit's questions, one missed and then one right", state: 'first-question', screen: 'questions', length: 5200, points: [300, 900, 2700], steps: [[200, click('#kb [data-m="64"]')], [500, click('#go')], [1400, click('#sheet #go')], [2000, click('[data-a="3"]')], [2200, click('#go')], [4200, click('#sheet #go')]] },
    { name: "the first visit's dotted keys, a wrong key among them, then Finish", state: 'first-tune', screen: 'tune', length: 1600, points: [350, 700, 1100], steps: [[200, click('#kb [data-m="67"]')], [400, click('#kb [data-m="64"]')], [600, click('#kb [data-m="62"]')], [800, click('#kb [data-m="60"]')], [1400, click('#go')]] },
    { name: "the first visit's card playing its tune, a wrong name, the right one, and Continue", state: 'first-card', plays: true, screen: 'card', length: 12600, points: [2500, 8500, 10200], steps: [[8000, click('[data-name="0"]')], [9400, click('[data-name="1"]')], [12200, click('#go')]] },
    { name: "the first visit's card reloaded, the tune played again", state: 'first-card', screen: 'card', length: 3000, points: [400, 1100, 2200], steps: [[700, click('#again')]] },
    { name: 'the course, a tap on the streak', state: 'lesson-3-next', screen: 'course', length: 700, points: [100, 300, 450], steps: [[500, click('#streak')]] },
    { name: 'the songbook playing, then another card, and back to play again', state: 'lesson-3-next', screen: 'songbook', length: 3400, points: [700, 1250, 2400], steps: [[200, click('#play')], [1100, click('#slot-1')], [1300, click('#slot-8')], [1600, click('#slot-0')], [2000, click('#play')], [3000, click('#play')]] },
    { name: 'the climb after a failed checkpoint, then Try again', state: 'checkpoint-failed', plays: true, screen: 'checkpoint-end', length: 5600, points: [300, 1400, 3000], steps: [[5400, click('#go')]] },
    { name: 'the climb at rest, and the way home', state: 'checkpoint-failed', screen: 'checkpoint-end', length: 600, points: [100, 250, 450], steps: [[400, click('#home')]] },
    { name: 'a checkpoint passed: the lanterns, the card, its tune, a wrong name, the right one, and on', state: 'section-done', plays: true, screen: 'checkpoint-end', length: 24_000, points: [2500, 6000, 16_000], steps: [[8000, click('#play')], [14_000, click('[data-name="0"]')], [15_000, click('[data-name="1"]')], [23_500, click('#go')]] },
    { name: "the section's card opened again, its tune played, and the way home", state: 'section-done', screen: 'checkpoint-end', length: 3000, points: [300, 1000, 2000], steps: [[600, click('#play')], [2500, click('#close')]] },
    { name: 'the course with section 1 finished, its row opened and its tune played', state: 'section-done', screen: 'course', length: 2400, points: [350, 900, 1800], steps: [[200, click('[data-open]')], [600, click('[data-play]')], [1500, click('[data-play]')], [2000, click('[data-play]')]] },
    { name: "the songbook playing the section's tune", state: 'section-done', screen: 'songbook', length: 2400, points: [350, 900, 1800], steps: [[200, click('#play')], [1500, click('#slot-0')], [2000, click('#slot-1')]] },
    { name: "the songbook on a card whose mastery test is ready, another card, and back", state: 'test-ready', screen: 'songbook', length: 2400, points: [350, 900, 1800], steps: [[200, click('#slot-1')], [600, click('#play')], [1200, click('#slot-0')], [1500, click('#slot-1')]] },
    { name: "the songbook playing a mastered section's tune", state: 'mastered', screen: 'songbook', length: 2400, points: [350, 900, 1800], steps: [[200, click('#slot-1')], [400, click('#play')]] },
    { name: 'the page before a mastery test, a tap too soon to start it', state: 'test-ready', screen: 'test', length: 900, points: [100, 300, 600], steps: [[200, click('#start')]] },
    { name: "a mastery test's last question, which plays the tune, answered, then See result", state: 'test-last', screen: 'test-run', length: 4000, points: [400, 1800, 3000], steps: [[1200, click('.tile')], [1500, click('#go')], [3600, click('#sheet #go')]] },
    { name: 'a mastery test on its second miss', state: 'test-edge', screen: 'test-run', length: 2400, points: [300, 900, 1500], steps: [[500, click('.tile, #kb .hz[data-m]')], [700, click('#go')], [2200, click('#sheet #go')]] },
    { name: 'the miss screen, then Practice', state: 'test-failed', plays: true, screen: 'test-end', length: 2000, points: [100, 400, 900], steps: [[1800, click('#go')]] },
    { name: 'a mastery test passed: the reveal, the tune, played again, and on', state: 'mastered', plays: true, screen: 'test-end', length: 14_000, points: [1500, 2900, 7000], steps: [[10_000, click('#again')], [13_500, click('#go')]] },
    { name: 'a mastery test passed and the reveal skipped', state: 'mastered', plays: true, screen: 'test-end', length: 3000, points: [600, 1100, 2000], steps: [[1000, (el) => el.dispatchEvent(new Event('pointerdown', { bubbles: true }))]] },
    { name: 'a practice lesson', state: 'test-failed', screen: 'practice', length: 2400, points: [300, 900, 1500], steps: [[500, click('.tile, #kb .hz[data-m]')], [700, click('#go')]] },
    { name: 'the review', state: 'review-due', screen: 'review', length: 2400, points: [300, 900, 1500], steps: [[500, click('.tile, #kb .hz[data-m]')], [700, click('#go')]] },
    { name: 'the streak page with today to go, Back', state: 'freeze-used', screen: 'streak', length: 900, points: [100, 300, 600], steps: [[500, click('#back')]] },
    { name: 'You', state: 'lesson-3-done', screen: 'you', length: 900, points: [100, 300, 600] },
    { name: 'Settings', state: 'lesson-3-done', screen: 'settings', length: 900, points: [100, 300, 600] },
    { name: 'Settings, the backup code page, Copy', state: 'lesson-3-done', screen: 'settings-backup', length: 3600, points: [300, 900, 3200], steps: [[500, click('#copy')]] },
    { name: 'Settings, a text that is no code, pasted', state: 'lesson-3-done', screen: 'settings-backup', length: 1500, points: [200, 700, 1200], steps: [[300, (el) => { const box = el.querySelector<HTMLTextAreaElement>('#code'); if (box) { box.value = 'not a code'; box.dispatchEvent(new Event('input', { bubbles: true })); } }], [400, click('#restore')]] },
  ];
  for (const { name, state, plays = false, screen: which, length, points, steps = [] } of cases) {
    const { saved, run, open } = await progress(state);
    const section = THEORY.sections[0]?.id ?? '';
    const finished = { leave: () => {}, take: () => (plays ? { run, firstToday: true } : null) };
    const mastery = { course: THEORY, finished, tested: { leave: () => {}, take: () => (plays ? { run } : null) } };
    const params = { run, day: 'first', ...(which === 'streak-build' ? { page: 'streak' } : {}) };
    const first = which === 'opening' || which === 'hello' || which === 'questions' || which === 'tune' || which === 'card';
    const route: AppRoute = first ? (which === 'opening' ? { name: 'first' } : { name: 'first', params: { page: which } }) : which === 'home' || which === 'course' || which === 'songbook' ? { name: which } : which === 'streak' ? { name: 'streak' } : which === 'checkpoint-end' ? { name: 'checkpoint-end', params: { run, streak: run } } : which === 'test' ? { name: 'test', params: { section } } : which === 'test-run' ? { name: 'test', params: { section, run: open } } : which === 'test-end' ? { name: 'test-end', params: { run } } : which === 'practice' ? { name: 'practice', params: { section, run: 'a-practice' } } : which === 'review' ? { name: 'review', params: { run: 'review' } } : which === 'you' ? { name: 'you' } : which === 'settings' ? { name: 'settings' } : which === 'settings-backup' ? { name: 'settings', params: { page: 'backup' } } : { name: 'lesson-end', params };
    const mount = first ? firstMount({ course: THEORY, finished: { leave: () => {}, take: () => plays || null }, begun: { leave: () => {}, take: () => (which === 'hello' ? true : null) } }) : which === 'home' ? homeMount({ course: THEORY, finished }) : which === 'course' ? courseMount({ course: THEORY }) : which === 'songbook' ? songbookMount({ course: THEORY }) : which === 'streak' ? streakMount({ course: THEORY }) : which === 'checkpoint-end' ? checkpointEndMount({ course: THEORY, finished, tried: { leave: () => {}, take: () => (plays ? { run, bar: { x: 78, y: 33, width: 286 }, question: document.createElement('div') } : null) } }) : which === 'test' || which === 'test-run' ? testMount(mastery) : which === 'test-end' ? testEndMount(mastery) : which === 'practice' ? practiceMount(mastery) : which === 'review' ? reviewMount(mastery) : which === 'you' ? youMount({ course: THEORY, build: 'check', contact: 'apps@jesselind.com' }) : which === 'settings' || which === 'settings-backup' ? settingsMount({ course: THEORY, build: 'check', contact: 'apps@jesselind.com', copy: () => Promise.resolve(true) }) : lessonEndMount({ course: THEORY, finished });
    const report = await checkRemount<AppRoute, Route>({
      mount: mount as unknown as Mount<AppRoute, Route>,
      route,
      saved,
      startAt,
      course: THEORY.id,
      length,
      points,
      ...(which === 'opening' ? { soundIn: 1000 } : {}),
      drive: (el, at) => steps.forEach(([ms, step]) => at(ms, () => step(el))),
    });
    note(report.ok, `remount check, ${name}`, report.problems.slice(0, 6));
  }
  return lines;
};
