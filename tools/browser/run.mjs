/**
 * The checks that need a real browser: `npm run check:browser`.
 *
 * It builds the pages in `pages/` against the app's own source, serves them on this
 * machine, opens them in a headless Chrome, and prints what happened. It exits 1 if
 * anything was not as expected.
 *
 * 1. Two tabs on one saved progress, with Web Locks and without, including the write
 *    order that loses an event if nothing repairs it, and a page that leaves between an
 *    answer and its save.
 * 2. The remount check on a screen that keeps the controller rules and on screens that
 *    each break one.
 * 3. The dev hook on the built app: `?seed=` and `?days=` work in a build made with
 *    `--mode check`, and a production build ignores them.
 * 4. The first visit on the built app: a fresh browser plays it with real taps and keys.
 * 5. The four tabs: home, the course, the songbook, and You, at five phone sizes, the space over
 *    and under their top row, and the streak's icon.
 * 6. The checkpoint and the mastery test: their pages at each phone size, with the clock
 *    moved by hand, and each played through on the built app with real taps.
 * 7. Two sections on the built app: home moving from one to the next, and section 2 played.
 * 8. The shell: a route change made each way disposes the old screen with nothing left on
 *    the page, the remount check passes on the app's own screens, and the built app opens
 *    each address, the older ones included, and can be added to a home screen.
 * 9. Settings, You, the freezes held, and a short screen, on the built app: a backup code copied
 *    out and pasted into a browser with nothing saved, a rest for each freeze, a wrong
 *    chord's sheet clear of the keys it marks, and a heard question's sheet clear of its answers.
 * 10. The startup screen on the built app: it lands on the page's own ground, a tap ends it, and the site has none.
 * 11. The reading course on the built app: the tabs between the two courses, a question of every kind, and a line played with the beat.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'vite';
import { proveCheckpoint } from './checkpoint.mjs';
import { proveIntro } from './intro.mjs';
import { proveJourney } from './journey.mjs';
import { launchChrome, serve, sleep, until } from './lib.mjs';
import { proveMastery } from './mastery.mjs';
import { proveReading } from './reading.mjs';
import { proveSections } from './sections.mjs';

const here = import.meta.dirname;
const results = [];
const note = (ok, name, detail) => {
  results.push({ ok, name });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  for (const line of [detail].flat().filter(Boolean)) console.log(`       ${line}`);
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sorted = (ids) => [...ids].sort();

const out = mkdtempSync(path.join(tmpdir(), 'ridgesong-browser-'));
// The built pages go with the process however it ends. The Chrome and its profile are the launcher's to clear.
process.on('exit', () => rmSync(out, { recursive: true, force: true }));
await build({
  root: path.join(here, 'pages'),
  configFile: false,
  base: './',
  logLevel: 'silent',
  build: { outDir: out, emptyOutDir: true, target: 'es2022', rollupOptions: { input: { tabs: path.join(here, 'pages', 'tabs.html'), remount: path.join(here, 'pages', 'remount.html'), shell: path.join(here, 'pages', 'shell.html'), lesson: path.join(here, 'pages', 'lesson.html'), home: path.join(here, 'pages', 'home.html'), places: path.join(here, 'pages', 'places.html'), first: path.join(here, 'pages', 'first.html'), checkpoint: path.join(here, 'pages', 'checkpoint.html'), mastery: path.join(here, 'pages', 'mastery.html') } } },
});
// The app itself, built both ways.
const root = path.resolve(here, '../..');
for (const mode of ['check', 'production']) await build({ root, mode, logLevel: 'silent', build: { outDir: path.join(out, mode), emptyOutDir: true } });
const site = await serve(out);
const chrome = await launchChrome();

try {
  // ---- two tabs ----
  const a = await chrome.newTab(`${site.url}/tabs.html`);
  const b = await chrome.newTab(`${site.url}/tabs.html`);
  const hasLocks = await a.evaluate('return window.tab.hasLocks()');

  /**
   * Loads both tabs again, empties storage, and opens a store in each as asked. The order
   * matters: a store that is still open puts its events back when storage is cleared.
   */
  const fresh = async (locks, more = {}, opening = [a, b]) => {
    for (const tab of [a, b]) await tab.goto(`${site.url}/tabs.html`);
    await a.evaluate('localStorage.clear()');
    for (const [tab, name] of [[a, 'a'], [b, 'b']]) if (opening.includes(tab)) await tab.evaluate('await window.tab.open(args)', { name, locks, ...more });
  };
  /** What storage holds, read from a tab that may have no store open. */
  const peek = (tab) => tab.evaluate('return { stored: await window.tab.stored(), journal: window.tab.journal() }');
  const settle = async (tabs = [a, b]) => {
    // A write in one tab wakes the other, which may write in turn. Quiet means two rounds with nothing new.
    let last = '';
    for (let quiet = 0; quiet < 2; ) {
      for (const tab of tabs) await tab.evaluate('await window.tab.settled()');
      await sleep(60);
      const now = JSON.stringify(await Promise.all(tabs.map((tab) => tab.evaluate('return [window.tab.writes(), await window.tab.stored()]'))));
      quiet = now === last ? quiet + 1 : 0;
      last = now;
    }
  };
  const state = async (tab) => tab.evaluate('return { known: window.tab.known(), stored: await window.tab.stored(), journal: window.tab.journal(), writes: window.tab.writes(), heard: window.tab.heard(), problem: window.tab.problem() }');

  note(hasLocks, 'this Chrome has Web Locks');

  // An old write that lands after an erase stays in the retired generation.
  {
    await fresh(false);
    await b.evaluate('window.tab.holdWrites(true); await window.tab.record(1)');
    await until(() => b.evaluate('return window.tab.held() > 0'), 'the second tab to hold its old write');
    await a.evaluate('await window.tab.erase()');
    await b.evaluate('await window.tab.release(); window.tab.holdWrites(false)');
    await until(() => b.evaluate('return window.tab.reloaded()'), 'the second tab to request a reload after erasing');
    await b.goto(`${site.url}/tabs.html`);
    await b.evaluate('await window.tab.open({ name: "fresh", locks: false })');
    const cleared = await b.evaluate('return { known: window.tab.known(), stored: await window.tab.stored(), journal: window.tab.journal() }');
    note(cleared.known.length === 0 && cleared.stored.length === 0 && cleared.journal.length === 0, 'an erase reaches both tabs and a paused old write cannot bring the log back', JSON.stringify(cleared));
  }

  // The network save leaves tab two free to answer. A local recheck saves its new event.
  {
    await fresh(true);
    await a.evaluate('window.tab.signOut()');
    await until(() => a.evaluate('return window.tab.saving()'), 'the held final save');
    const accepted = await b.evaluate('return window.tab.record(1)');
    await b.evaluate('await window.tab.settled()');
    const inert = await b.evaluate('return Boolean(document.querySelector("#app")?.inert || document.body.inert)');
    await a.evaluate('window.tab.releaseSave()');
    const outcome = await until(() => a.evaluate('return window.tab.signOutResult() === null ? null : { erased: window.tab.signOutResult(), saved: window.tab.saved(), stored: await window.tab.stored() }'), 'the checked erase to finish');
    note(!inert && accepted.every((id) => outcome.erased ? outcome.saved.includes(id) : outcome.stored.includes(id)), 'an answer in tab two during the final save is saved before erasing or stays on the device after refusal; tab two stays active', JSON.stringify(outcome));
  }

  // 1. Web Locks on, both tabs record at once.
  {
    await fresh(true);
    const [fromA, fromB] = await Promise.all([a.evaluate('return window.tab.record(25, 4)'), b.evaluate('return window.tab.record(25, 4)')]);
    await settle();
    const all = sorted([...fromA, ...fromB]);
    const [inA, inB] = [await state(a), await state(b)];
    note(same(inA.stored, all) && same(inA.known, all) && same(inB.known, all) && !inA.problem && !inB.problem, 'Web Locks on: 25 events from each tab at once, all 50 stored and known to both tabs', `writes: a ${inA.writes}, b ${inB.writes}. storage events heard: a ${inA.heard}, b ${inB.heard}`);
  }

  // 2. Web Locks on, tab a stopped in the middle of its write. Tab b must wait for the lock.
  {
    await fresh(true);
    await a.evaluate('window.tab.holdWrites(true)');
    const [idA] = await a.evaluate('return window.tab.record(1)');
    await until(() => a.evaluate('return window.tab.held() === 1'), 'tab a to reach its write');
    const [idB] = await b.evaluate('return window.tab.record(1)');
    await sleep(400);
    const waited = await state(b);
    await a.evaluate('window.tab.holdWrites(false); await window.tab.release()');
    await settle();
    const end = await state(a);
    note(waited.writes === 0 && same(waited.stored, []) && same(end.stored, sorted([idA, idB])), 'Web Locks on: while tab a holds the lock mid-write, tab b writes nothing, and both events are stored once a finishes', `tab b after 400 ms of waiting: ${waited.writes} writes. At the end: a ${end.writes} writes, b ${(await state(b)).writes} writes`);
  }

  // 3. No Web Locks, the order that overwrites: both tabs past their last read, then a writes, then b.
  {
    await fresh(false);
    await a.evaluate('window.tab.holdWrites(true)');
    await b.evaluate('window.tab.holdWrites(true)');
    // Tab b goes first and reads the journal before tab a has recorded, so its write will
    // lack tab a's event. Recorded together, each finds the other's event in the journal.
    const [idB] = await b.evaluate('return window.tab.record(1)');
    await until(() => b.evaluate('return window.tab.held() === 1'), 'tab b to reach its write');
    const [idA] = await a.evaluate('return window.tab.record(1)');
    await until(() => a.evaluate('return window.tab.held() === 1'), 'tab a to reach its write');
    const afterA = await a.evaluate('window.tab.holdWrites(false); return window.tab.release()');
    const afterB = await b.evaluate('window.tab.holdWrites(false); return window.tab.release()');
    const overwritten = same(afterA, sorted([idA, idB])) && same(afterB, [idB]);
    await settle();
    const [inA, inB] = [await state(a), await state(b)];
    const both = sorted([idA, idB]);
    note(overwritten, 'no Web Locks: the bad order happened for real, and tab b\'s write replaced tab a\'s event', `storage after a's write: [${afterA}]. After b's write: [${afterB}]`);
    note(same(inA.stored, both) && same(inA.known, both) && same(inB.known, both), 'no Web Locks: the overwritten event went back, and both tabs know both events', `stored at the end: [${inA.stored}]. writes: a ${inA.writes}, b ${inB.writes}. storage events heard: a ${inA.heard}, b ${inB.heard}`);
  }

  // 4. No Web Locks, the same order, and tab a closes before it can hear of b's write.
  {
    await fresh(false);
    await a.evaluate('window.tab.holdWrites(true)');
    await b.evaluate('window.tab.holdWrites(true)');
    const [idB] = await b.evaluate('return window.tab.record(1)');
    await until(() => b.evaluate('return window.tab.held() === 1'), 'tab b to reach its write');
    const [idA] = await a.evaluate('return window.tab.record(1)');
    await until(() => a.evaluate('return window.tab.held() === 1'), 'tab a to reach its write');
    await a.evaluate('window.tab.holdWrites(false); return window.tab.release()');
    await until(() => b.evaluate('return window.tab.heard() >= 1'), 'tab b to hear of tab a\'s write');
    // Tab a leaves. It will never hear that its event was overwritten.
    await a.goto('about:blank');
    const afterB = await b.evaluate('window.tab.holdWrites(false); return window.tab.release()');
    await settle([b]);
    const inB = await state(b);
    note(same(afterB, [idB]) && same(inB.stored, sorted([idA, idB])), 'no Web Locks: tab a closed after its write was overwritten, and tab b put a\'s event back from the text its storage event carried', `storage after b's write: [${afterB}]. At the end: [${inB.stored}]. b wrote ${inB.writes} times`);
    await a.goto(`${site.url}/tabs.html`);
  }

  // 5. No Web Locks, both tabs record at once.
  {
    await fresh(false);
    const [fromA, fromB] = await Promise.all([a.evaluate('return window.tab.record(25, 4)'), b.evaluate('return window.tab.record(25, 4)')]);
    await settle();
    const all = sorted([...fromA, ...fromB]);
    const [inA, inB] = [await state(a), await state(b)];
    note(same(inA.stored, all) && same(inA.known, all) && same(inB.known, all) && !inA.problem && !inB.problem, 'no Web Locks: 25 events from each tab at once, all 50 stored and known to both tabs', `writes: a ${inA.writes}, b ${inB.writes}. storage events heard: a ${inA.heard}, b ${inB.heard}`);
  }
  // 6 to 8. The journal: a page that dies between an answer and its save, with Web Locks and without.
  for (const locks of [true, false]) {
    const mode = locks ? 'Web Locks on' : 'no Web Locks';

    // 6. Tab a's save is held, and tab a leaves. Nobody else is recording. A new page opens.
    {
      await fresh(locks);
      await a.evaluate('window.tab.holdWrites(true)');
      const [idA] = await a.evaluate('return window.tab.record(1)');
      await until(() => a.evaluate('return window.tab.held() === 1'), 'tab a to reach its write');
      await a.goto('about:blank');
      const left = await state(b);
      await a.goto(`${site.url}/tabs.html`);
      await a.evaluate('await window.tab.open(args)', { name: 'a2', locks });
      await settle();
      const end = await state(a);
      note(
        same(left.stored, []) && same(left.journal, [idA]) && same(end.known, [idA]) && same(end.stored, [idA]) && same(end.journal, []) && !end.problem,
        `${mode}: tab a left with its answer unsaved, the answer was in the journal, and the next page to open saved it`,
        `after tab a left: document [${left.stored}], journal [${left.journal}]. After the next page opened: document [${end.stored}], journal [${end.journal}]`,
      );
    }

    // 7. The same, and tab b stays open. It finds the entry the next time it saves.
    {
      await fresh(locks);
      await a.evaluate('window.tab.holdWrites(true)');
      const [idA] = await a.evaluate('return window.tab.record(1)');
      await until(() => a.evaluate('return window.tab.held() === 1'), 'tab a to reach its write');
      await a.goto('about:blank');
      const [idB] = await b.evaluate('return window.tab.record(1)');
      await settle([b]);
      const end = await state(b);
      const both = sorted([idA, idB]);
      note(same(end.known, both) && same(end.stored, both) && same(end.journal, []) && !end.problem, `${mode}: tab a left with its answer unsaved, and tab b saved it with its own at its next save`, `document [${end.stored}], journal [${end.journal}], tab b wrote ${end.writes} times`);
      await a.goto(`${site.url}/tabs.html`);
    }

    // 8. Tab a saves and leaves before it clears the journal. The event is in both places, and must count once.
    // Tab b has no store open here: one that did would clear the entry itself when it heard of the save.
    {
      await fresh(locks, {}, [a]);
      await a.evaluate('window.tab.keepJournal(true)');
      const [idA] = await a.evaluate('return window.tab.record(1)');
      await until(async () => same(await a.evaluate('return window.tab.stored()'), [idA]), 'tab a\'s save to land');
      await a.goto('about:blank');
      const left = await peek(b);
      await a.goto(`${site.url}/tabs.html`);
      await a.evaluate('await window.tab.open(args)', { name: 'a2', locks });
      await b.evaluate('await window.tab.open(args)', { name: 'b', locks });
      await settle();
      const [inA, inB] = [await state(a), await state(b)];
      note(
        same(left.stored, [idA]) && same(left.journal, [idA]) && same(inA.known, [idA]) && same(inB.known, [idA]) && same(inA.stored, [idA]) && same(inA.journal, []),
        `${mode}: tab a left after its save and before it cleared the journal, and the event counts once`,
        `after tab a left: document [${left.stored}], journal [${left.journal}]. After the next pages opened: known [${inA.known}] and [${inB.known}], document [${inA.stored}], journal [${inA.journal}]`,
      );
    }

    // 9. Both tabs record at once, and the journal ends empty.
    {
      await fresh(locks);
      const [fromA, fromB] = await Promise.all([a.evaluate('return window.tab.record(25, 4)'), b.evaluate('return window.tab.record(25, 4)')]);
      await settle();
      const all = sorted([...fromA, ...fromB]);
      const end = await state(a);
      note(same(end.stored, all) && same(end.journal, []), `${mode}: after 25 events from each tab at once, every event is in the document once and the journal is empty`, `journal [${end.journal}]`);
    }
  }
  // 10. Web Locks on. Tab a is reloaded in the middle of a save, holding the lock, while tab b
  // waits for it. Chrome keeps the old page for the back button, and when the new page asks
  // for the lock Chrome 158 drops the old page's hold and then grants the lock to nobody.
  // Each save waits `lockWait` and goes ahead without it.
  {
    const lockWait = 400;
    await fresh(true, { lockWait });
    await a.evaluate('window.tab.holdWrites(true)');
    const [idA] = await a.evaluate('return window.tab.record(1)');
    await until(() => a.evaluate('return window.tab.held() === 1'), 'tab a to reach its write');
    const [idB] = await b.evaluate('return window.tab.record(1)');
    await until(async () => (await b.evaluate('return window.tab.lockState()')).pending === 1, 'tab b to wait for the lock');
    await a.goto(`${site.url}/tabs.html?again`);
    const began = Date.now();
    await a.evaluate('await window.tab.open(args)', { name: 'a2', locks: true, lockWait });
    const opened = Date.now() - began;
    await settle();
    const lock = await b.evaluate('return window.tab.lockState()');
    const [inA, inB] = [await state(a), await state(b)];
    const both = sorted([idA, idB]);
    note(
      same(inA.stored, both) && same(inA.known, both) && same(inB.known, both) && same(inA.journal, []) && !inA.problem && !inB.problem,
      'Web Locks on: tab a was reloaded mid-save while tab b waited for the lock, and both events were saved whether or not the browser handed the lock on',
      [`afterward the browser showed ${lock.held} holding the lock and ${lock.pending} waiting. ${lock.held === 0 && lock.pending > 0 ? 'Nobody was ever granted it, so each save went ahead after its wait' : 'The lock was handed on'}`, `the new page opened in ${opened} ms with a wait of ${lockWait} ms. writes: a ${inA.writes}, b ${inB.writes}`],
    );
  }
  note(a.errors.length + b.errors.length === 0, 'neither tab threw an error', [...a.errors, ...b.errors]);
  await a.evaluate('localStorage.clear()');
  await b.close();

  // ---- the remount check ----
  await a.goto(`${site.url}/remount.html`);
  const lines = await a.evaluate('return window.proveRemount()');
  for (const line of lines) {
    const wanted = line.expected === null ? 'passes' : `is caught: /${line.expected}/`;
    note(line.asExpected, `remount check, screen "${line.screen}" ${wanted}`, line.asExpected && line.expected !== null ? line.report.problems.slice(0, 1) : line.asExpected ? [] : line.report.problems.slice(0, 6));
  }
  const clean = lines.find((line) => line.screen === 'clean');
  // Each broken screen breaks one rule, so the check should name that rule's mark and no other kind.
  note(Boolean(clean?.report.ok), 'remount check: the clean screen has no finding at all', clean?.report.problems ?? []);

  // ---- the shell ----
  await a.goto(`${site.url}/shell.html`);
  for (const line of await a.evaluate('return window.proveShell()')) note(line.ok, `shell: ${line.name}`, line.ok ? line.detail.slice(0, 1) : line.detail);

  // ---- the lesson ----
  // In two small windows: the smallest phone, and a small phone with Safari's bars showing.
  for (const [width, height] of [[320, 568], [375, 553]]) {
    await a.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
    await a.goto('about:blank');
    await a.goto(`${site.url}/lesson.html`);
    for (const line of await a.evaluate('return window.proveLesson()')) note(line.ok, `lesson at ${width} by ${height}: ${line.name}`, line.ok ? line.detail.slice(0, 1) : line.detail);
  }
  // Home, the pages after a lesson, and the streak page, on a tall phone and three short ones.
  for (const [width, height] of [[390, 844], [375, 667], [375, 553], [320, 568]]) {
    await a.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
    await a.goto('about:blank');
    await a.goto(`${site.url}/home.html`);
    const wide = await a.evaluate('return window.innerWidth');
    if (wide !== width) note(false, `home at ${width} by ${height}: the page is laid out as wide as the phone`, `${wide} px`);
    for (const line of await a.evaluate('return window.proveHome()')) note(line.ok, `home at ${width} by ${height}: ${line.name}`, line.ok ? line.detail.slice(0, 1) : line.detail);
  }
  // The three tabs, at the same sizes and at a narrow tall one.
  for (const [width, height] of [[390, 844], [375, 667], [375, 553], [320, 568], [320, 844]]) {
    await a.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
    await a.goto('about:blank');
    await a.goto(`${site.url}/places.html`);
    for (const line of await a.evaluate('return window.provePlaces()')) note(line.ok, `tabs at ${width} by ${height}: ${line.name}`, line.detail);
  }
  // The first visit, at the same sizes.
  for (const [width, height] of [[390, 844], [375, 667], [375, 553], [320, 568]]) {
    await a.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
    await a.goto('about:blank');
    await a.goto(`${site.url}/first.html`);
    const wide = await a.evaluate('return window.innerWidth');
    if (wide !== width) note(false, `first visit at ${width} by ${height}: the page is laid out as wide as the phone`, `${wide} px`);
    for (const line of await a.evaluate('return window.proveFirst()')) note(line.ok, `first visit at ${width} by ${height}: ${line.name}`, line.ok ? line.detail.slice(0, 1) : line.detail);
  }
  // The two ends of a checkpoint, at the same sizes, and then the checkpoint played through in the app.
  for (const [width, height] of [[390, 844], [375, 667], [375, 553], [320, 568]]) {
    await a.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
    await a.goto('about:blank');
    await a.goto(`${site.url}/checkpoint.html`);
    for (const line of await a.evaluate('return window.proveCheckpoint()')) note(line.ok, `checkpoint at ${width} by ${height}: ${line.name}`, line.detail);
  }
  await a.send('Emulation.clearDeviceMetricsOverride');
  await proveCheckpoint({ chrome, tab: a, base: `${site.url}/check/index.html`, note });
  // The mastery test's pages at the same sizes, and then the test played through in the app.
  for (const [width, height] of [[390, 844], [375, 667], [375, 553], [320, 568]]) {
    await a.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
    await a.goto('about:blank');
    await a.goto(`${site.url}/mastery.html`);
    for (const line of await a.evaluate('return window.proveMastery()')) note(line.ok, `mastery test at ${width} by ${height}: ${line.name}`, line.detail);
  }
  await a.send('Emulation.clearDeviceMetricsOverride');
  await proveMastery({ chrome, tab: a, base: `${site.url}/check/index.html`, note });
  // From one section to the next, and a course with two of them.
  await proveSections({ chrome, tab: a, base: `${site.url}/check/index.html`, production: `${site.url}/production/index.html`, note });

  // The bar and the review page as drawn, on the page's own clock, with motion and without.
  // Two questions, both missed, then both right.
  {
    const click = (selector) => a.evaluate('const el = document.querySelector(args); if (!el) throw new Error("no " + args); el.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }))', selector);
    const answer = async (pick) => {
      await click(pick);
      await click('#go');
      await until(() => a.evaluate('return Boolean(document.querySelector("#sheet"))'), 'the answer sheet');
    };
    const onward = async () => {
      await sleep(550);
      await click('#sheet #go, .go12 #go');
    };
    const bar = () => a.evaluate('return { width: Number.parseFloat(document.querySelector(".foil60").style.width), bits: document.querySelectorAll(".debris60 i").length, swell: document.querySelector(".track60").style.top, shine: Number(document.querySelector(".foil60").style.getPropertyValue("--s") || -1), taps: (window.__haptics || []).filter((felt) => felt.name === "tap").length }');
    const run = async (motion) => {
      await a.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: motion ? 'no-preference' : 'reduce' }] });
      await a.goto('about:blank');
      await a.goto(`${site.url}/check/index.html#/lesson?sample=two`);
      await until(() => a.evaluate('return Boolean(document.querySelector(".fill60"))'), 'the sample lesson');
      const seen = { start: await bar() };
      await answer('#kb g[data-m="60"]');
      await sleep(300);
      seen.missed = await bar();
      await onward();
      await answer('.tile[data-a="1"]');
      await onward();
      const before = await bar();
      const page = await a.evaluate('const cards = [...document.querySelectorAll(".card60b")]; await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); return { seen: cards.map((card) => Number(getComputedStyle(card).opacity)), waiting: Boolean(document.querySelector(".wait60b")), focus: document.activeElement?.textContent }');
      await sleep(1300);
      const after = await bar();
      seen.page = { ...page, taps: after.taps - before.taps, width: after.width, waited: await a.evaluate('return document.querySelectorAll(".card60b").length === [...document.querySelectorAll(".card60b")].filter((card) => getComputedStyle(card).opacity === "1").length') };
      await onward();
      await answer('#kb g[data-m="69"]');
      await sleep(150);
      seen.push = await bar();
      await onward();
      await answer('.tile[data-a="5"]');
      await sleep(600);
      seen.fill = await bar();
      await sleep(900);
      seen.full = await bar();
      return seen;
    };
    const moved = await run(true);
    const still = await run(false);
    await a.send('Emulation.setEmulatedMedia', { features: [] });
    const steps = (seen) => seen.start.width === 10 && seen.missed.width === 10 && seen.page.width === 10 && seen.full.width === 100 && seen.full.bits === 0 && seen.full.swell === '' && seen.missed.bits === 0 && seen.missed.swell === '';
    note(
      steps(moved) && moved.push.width > 10 && moved.push.width < 75 && moved.push.bits > 0 && moved.push.swell.startsWith('-') && moved.fill.shine > 0.2 && moved.page.waiting && same(moved.page.seen, [0, 0]) && moved.page.taps === 2 && moved.page.waited && moved.page.focus === 'Review mistakes',
      'the bar and the review page, with motion: a miss leaves the bar at a tenth, a push swells and throws bits, the last one shines and fills it, and the cards land one by one with a tap each',
      JSON.stringify(moved),
    );
    note(
      steps(still) && still.push.width === 75 && still.push.bits === 0 && still.push.swell === '' && still.fill.width === 100 && still.fill.shine === -1 && !still.page.waiting && same(still.page.seen, [1, 1]) && still.page.taps === 0,
      'the bar and the review page, with reduced motion: the bar is at its new place at once with no swell, bits, or shine, and both cards are there at once with no taps',
      JSON.stringify(still),
    );
  }

  // ---- the answer sheet at the bottom edge ----
  // In iPhone Safari the page ends above the floating toolbar, and iOS paints the strip
  // around the toolbar in the color of a fixed element across the bottom of the page.
  // WebKit's test for that element is run here as its source has it (src/shell/edge.ts and
  // src/app.css name the functions): the point 4 px above the middle of the bottom edge,
  // pointer-events ignored. Walking up from the element there, the first that is fixed or
  // sticky, nine tenths of the page wide or more, and not empty is the bar. Its color is the
  // first background on the way that is visible, over 10 px each way, and nine tenths wide,
  // and a second, different one means no color. No desktop Chrome draws Safari's toolbar.
  //
  // WebKit runs the test only when a fixed element comes or goes, and keeps the answer until
  // the next time. The page records the test at the first frame after the fixed elements
  // change, as WebKit would, so a color that changes in place is not read again.
  {
    const webkitBottom = `() => {
      const all = document.createElement('style');
      all.textContent = '* { pointer-events: auto !important; }';
      document.head.append(all);
      const hit = document.elementFromPoint(innerWidth / 2, innerHeight - 4);
      all.remove();
      let color = null;
      for (let el = hit; el; el = el.parentElement) {
        const css = getComputedStyle(el);
        const box = el.getBoundingClientRect();
        const wide = box.width >= innerWidth * 0.9;
        const painted = css.backgroundColor !== 'rgba(0, 0, 0, 0)';
        if (wide && painted && box.height > 10) color = color === null || color === css.backgroundColor ? css.backgroundColor : 'several';
        if ((css.position === 'fixed' || css.position === 'sticky') && wide && (painted || el.firstChild)) {
          if (!window.bottomIds.has(el)) window.bottomIds.set(el, window.bottomIds.size + 1);
          return { bar: (el.id ? '#' + el.id : '.' + el.className) + ' ' + window.bottomIds.get(el), color: color === 'several' ? null : color };
        }
      }
      return { bar: null, color: null };
    }`;
    // Watches the fixed elements on every frame and runs WebKit's test when they change.
    const record = `
      window.bottomIds = new Map();
      window.bottomReads = [];
      window.bottomTest = ${webkitBottom};
      let last = [];
      const watch = () => {
        const now = [...document.querySelectorAll('body *')].filter((el) => getComputedStyle(el).position === 'fixed' && el.getClientRects().length > 0);
        if (now.length !== last.length || now.some((el, at) => el !== last[at])) {
          last = now;
          window.bottomReads.push(window.bottomTest());
        }
        requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);`;
    const press = async (selector) => {
      await until(() => a.evaluate('return Boolean(document.querySelector(args)) && !document.querySelector(".came62")', selector), selector);
      const point = await a.evaluate('const el = document.querySelector(args); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }', selector);
      for (const type of ['mousePressed', 'mouseReleased']) await a.send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
    };
    const box = (selector) => `(() => { const el = document.querySelector('${selector}'); if (!el) return null; const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; })()`;
    // What the bottom of the page shows now, and what WebKit last read.
    const look = () =>
      a.evaluate(`
        const sheet = document.querySelector('#sheet');
        const bg = document.querySelector('#sheet > .bg12');
        const css = bg && getComputedStyle(bg);
        const wideFixed = [...document.querySelectorAll('body *')].filter((el) => {
          const r = el.getBoundingClientRect();
          return getComputedStyle(el).position === 'fixed' && el.getClientRects().length > 0 && r.width >= innerWidth * 0.9 && r.bottom > innerHeight - 60;
        }).length;
        return {
          kind: sheet ? sheet.classList[1] : 'none',
          high: innerHeight,
          wide: innerWidth,
          sheet: ${box('#sheet')},
          bg: ${box('#sheet > .bg12')},
          button: ${box('#sheet #go')},
          stage: ${box('#stage')},
          color: css ? css.backgroundColor : null,
          corners: css ? [css.borderTopLeftRadius, css.borderTopRightRadius, css.borderBottomRightRadius, css.borderBottomLeftRadius] : null,
          rise: css ? css.animationName : null,
          lift: document.querySelector('#stage').style.transform,
          wideFixed,
          now: window.bottomTest(),
          read: window.bottomReads.at(-1) ?? null,
          reads: window.bottomReads.length,
        };`);
    const sheetUp = async () => {
      const count = await a.evaluate('return window.bottomReads.length');
      await press('#go');
      await until(() => a.evaluate('return Boolean(document.querySelector("#sheet"))'), 'the answer sheet');
      // The reading WebKit's schedule takes at the sheet's first frame, while it still rises.
      // Two frames on, the page has run the test if the fixed elements changed.
      const first = await a.evaluate('const rising = getComputedStyle(document.querySelector("#sheet > .bg12")).transform; await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); return window.bottomReads.length > args ? { ...window.bottomReads[args], rising } : null', count);
      await sleep(800);
      return { first, ...(await look()) };
    };
    const onward = async () => {
      await sleep(700);
      await press('#sheet #go');
      await until(() => a.evaluate('return !document.querySelector("#sheet")'), 'the next question');
      // It has slid in.
      await sleep(500);
      return look();
    };
    // The sample lesson, from its first question to its first chord, which is answered wrong
    // and then played right on the marked keys.
    const run = async (sheet, bottom, extra = '') => {
      await a.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 62, bottom } });
      await a.goto('about:blank');
      await a.goto(`${site.url}/check/index.html${sheet === 'edge' ? '?sheet=edge' : ''}#/lesson?sample=picked`);
      await until(() => a.evaluate('return Boolean(document.querySelector(".newidea"))'), 'the sample lesson');
      await a.evaluate(record + extra);
      await press('#go');
      const seen = {};
      await until(() => a.evaluate('return Boolean(document.querySelector("#kb g[data-m=\\"69\\"]"))'), 'the first question');
      seen.before = await look();
      // "Tap the 6": A is right.
      await press('#kb g[data-m="69"]');
      seen.right = await sheetUp();
      await onward();
      for (const answer of ['5', '3', '4']) {
        await press(`[data-a="${answer}"]`);
        await sheetUp();
        const after = await onward();
        if (answer === '3') seen.next = after;
      }
      // "Build the 5 chord": C, E, G is wrong, and G, B, D fixes it.
      for (const key of [60, 64, 67]) await press(`#kb g[data-m="${key}"]`);
      seen.wrong = await sheetUp();
      for (const key of [67, 71, 74]) await press(`#kb g[data-m="${key}"]`);
      await sleep(800);
      seen.fixed = await look();
      return seen;
    };
    await a.send('Emulation.setDeviceMetricsOverride', { width: 402, height: 874, deviceScaleFactor: 1, mobile: true });
    // Netlify's deploy previews add a box like this one across the bottom. The app hides it.
    // This one lets taps through, so the run still finishes when the box shows. WebKit's test
    // ignores pointer-events, so it would still find it.
    const netlify = `const box = document.createElement('div'); box.setAttribute('data-netlify-deploy-id', 'x'); box.style.cssText = 'background: transparent; bottom: 0px; margin: 0px; padding: 0px; position: fixed; z-index: 2147483647; left: 0px; width: 100%; height: 48px; pointer-events: none;'; box.append(document.createElement('iframe')); document.body.append(box);`;
    const card = {};
    const edge = {};
    for (const bottom of [0, 34]) {
      card[bottom] = await run('card', bottom, netlify);
      edge[bottom] = await run('edge', bottom);
    }
    await a.send('Emulation.setSafeAreaInsetsOverride', { insets: {} });
    await a.send('Emulation.clearDeviceMetricsOverride');

    const butter = 'rgb(243, 219, 128)';
    const blush = 'rgb(242, 199, 190)';
    const grey = 'rgb(220, 218, 208)';
    const states = (seen) => [seen.before, seen.right, seen.wrong, seen.fixed, seen.next];
    const colors = (seen) => seen.right.color === butter && seen.wrong.color === blush && seen.fixed.color === grey && seen.right.rise.startsWith('rise12');
    const show = (seen) => Object.entries(seen).map(([name, at]) => `${name} ${JSON.stringify(at)}`);

    // The card: 8 px in from the screen's sides and bottom, all four corners round, above the
    // safe area, and the answers clear of it. Its Continue sits where the Check button was, 20
    // px from the sides and 22 px above the safe area, so the button doesn't move when the card
    // comes up. Nothing fixed sits across the bottom, so WebKit's test finds no bar in any state
    // and the strip around the toolbar stays paper.
    const floats = (at, bottom) =>
      at.sheet[0] === 8 && at.sheet[2] === at.wide - 8 && at.sheet[3] === at.high - bottom - 8 && same(at.bg, at.sheet) && at.corners.every((corner) => corner === '38px') && at.stage[3] <= at.sheet[1] - 12
      && same(at.button, [20, at.high - bottom - 22 - 52, at.wide - 20, at.high - bottom - 22]);
    const noBar = (seen) => states(seen).every((at) => at.now.bar === null && at.wideFixed === 0 && (at.read === null || at.read.bar === null));
    note(
      [0, 34].every((bottom) => [card[bottom].right, card[bottom].wrong, card[bottom].fixed].every((at) => floats(at, bottom)) && noBar(card[bottom]) && colors(card[bottom])),
      'the answer sheet is a card 8 px in from the sides and the bottom with 38 px corners, above the safe area, with Continue where Check was, with the answers clear of it, and WebKit\'s bottom test finds no bar before, with the right, wrong, and fixed sheets, or after, even with a box like Netlify\'s on the page',
      [0, 34].flatMap((bottom) => show(card[bottom]).map((line) => `card, safe area ${bottom}: ${line}`)),
    );

    // The full-bleed sheet at ?sheet=edge: its color runs to the bottom of the screen and
    // Continue sits 22 px above the safe area. WebKit reads the sheet's color at the sheet's
    // first frame, reads again when the color changes, and finds nothing once it is gone.
    const toEdge = (at, bottom) => at.bg[3] === at.high && at.bg[2] - at.bg[0] === 402 && at.button[3] === at.high - bottom - 22 && at.sheet[3] === at.high - bottom;
    const reads = (seen) =>
      seen.right.first?.bar?.startsWith('.edge12') && seen.right.first.color === butter && seen.right.first.rising !== 'none' &&
      seen.wrong.first?.bar?.startsWith('.edge12') && seen.wrong.first.color === blush &&
      seen.fixed.read?.bar?.startsWith('.edge12') && seen.fixed.read.bar !== seen.wrong.first.bar && seen.fixed.read.color === grey &&
      seen.next.read?.bar === null && seen.before.now.bar === null;
    note(
      [0, 34].every((bottom) => [edge[bottom].right, edge[bottom].wrong, edge[bottom].fixed].every((at) => toEdge(at, bottom)) && reads(edge[bottom]) && colors(edge[bottom])) &&
        edge[0].right.lift === edge[34].right.lift && edge[0].wrong.lift === edge[34].wrong.lift,
      'at ?sheet=edge the sheet\'s color runs to the bottom of the screen, Continue sits 22 px above the safe area, and WebKit\'s test, run when fixed elements come and go, reads butter, blush, and then grey from a new strip as the sheet rises and changes, and nothing once it is gone',
      [0, 34].flatMap((bottom) => show(edge[bottom]).map((line) => `edge, safe area ${bottom}: ${line}`)),
    );
  }

  // ---- the dev hook on the built app ----
  const KEY = 'ridgesong.progress';
  await a.goto(`${site.url}/check/index.html`);
  await a.evaluate('localStorage.clear(); sessionStorage.clear()');
  // The page's load event comes before the entry has finished seeding. The heading shows once it has.
  const started = () => until(() => a.evaluate('return Boolean(document.querySelector("h1"))'), 'the app to start');
  await a.goto(`${site.url}/check/index.html?seed=lesson-3-done&days=2&keep=1`);
  await started();
  const seeded = await a.evaluate(`return { text: localStorage.getItem('${KEY}'), offset: Number(sessionStorage.getItem('ridgesong.dev.clockOffset')), search: location.search, shown: document.querySelector('h1')?.textContent, states: window.ridgesongDev?.states.length, ahead: window.ridgesongDev ? window.ridgesongDev.now() - Date.now() : null }`);
  const twoDays = 2 * 86_400_000;
  note(
    Boolean(seeded.text?.startsWith('rs1.')) && seeded.offset === twoDays && seeded.search === '?keep=1' && seeded.shown === 'Three chords in C' && seeded.states > 10 && Math.abs(seeded.ahead - twoDays) < 50,
    'check build: ?seed= and ?days= seed saved progress and move the date before the app starts, and leave the address without them',
    `stored text: ${seeded.text?.length ?? 0} characters. Address afterward: "${seeded.search}". ${seeded.states} states listed`,
  );
  await a.goto(`${site.url}/check/index.html?keep=1`);
  await started();
  const reloaded = await a.evaluate(`return { same: localStorage.getItem('${KEY}') === args, offset: Number(sessionStorage.getItem('ridgesong.dev.clockOffset')) }`, seeded.text);
  note(reloaded.same && reloaded.offset === twoDays, 'check build: a reload keeps the seeded progress and the moved date');
  // The app opens the store when it starts, so what is saved here is real saved progress: the text the check build seeded.
  await a.evaluate('localStorage.clear(); sessionStorage.clear(); localStorage.setItem(args[0], args[1])', [KEY, seeded.text]);
  await a.goto(`${site.url}/production/index.html?seed=fresh&days=2`);
  await started();
  const shipped = await a.evaluate(`return { text: localStorage.getItem('${KEY}'), offset: sessionStorage.getItem('ridgesong.dev.clockOffset'), search: location.search, hook: typeof window.ridgesongDev, shown: document.querySelector('h1')?.textContent }`);
  note(shipped.text === seeded.text && shipped.offset === null && shipped.hook === 'undefined' && shipped.shown === 'Three chords in C', 'production build: ?seed=fresh changes nothing, and there is no hook on the page', `saved progress ${shipped.text === seeded.text ? 'as it was' : 'changed'}, ${shipped.text?.length ?? 0} characters`);
  await a.evaluate('localStorage.clear()');

  // A phone that's slow to start sound. The context starts suspended, only a resume asked
  // for inside a click counts, and it runs `startsIn` ms after that. What a person would
  // hear is read off the way out to the speakers. This is a model of a phone, not a phone.
  const slowPhone = (startsIn) => `{ const Real = window.AudioContext; window.__contexts = []; window.__heard = []; window.__clicks = []; let inTap = false;
    addEventListener('click', () => { inTap = true; __clicks.push(performance.now()); setTimeout(() => { inTap = false; }, 0); }, true);
    window.AudioContext = class extends Real {
      constructor(options) { super(options); __contexts.push(this); super.suspend(); this.ear = super.createAnalyser(); this.ear.fftSize = 512; const wave = new Float32Array(512); let loud = false;
        const listen = setInterval(() => { if (this.state === 'closed') return clearInterval(listen); this.ear.getFloatTimeDomainData(wave); const now = wave.some((x) => Math.abs(x) > 0.004); if (now && !loud) __heard.push(performance.now()); loud = now; }, 4); }
      resume() { if (inTap && !this.asked) { this.asked = true; setTimeout(() => { if (this.state !== 'closed') super.resume(); }, ${startsIn}); } return new Promise(() => {}); }
    };
    const connect = AudioNode.prototype.connect; AudioNode.prototype.connect = function (to, ...rest) { if (to instanceof AudioDestinationNode && to.context.ear) connect.call(this, to.context.ear); return connect.call(this, to, ...rest); }; }`;

  // ---- the first visit, in the built app ----
  // A fresh browser plays it with a real mouse and a real keyboard, on the page's own
  // clock, and reloads partway. It leaves a finished first visit saved, which every case
  // below needs: home would open on it otherwise.
  {
    const press = async (selector) => {
      await until(() => a.evaluate('const el = document.querySelector(args); return Boolean(el) && !el.disabled && !el.closest("[inert]") && !document.querySelector(".came62")', selector), `${selector} to press`);
      const point = await a.evaluate('const r = document.querySelector(args).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }', selector);
      for (const type of ['mousePressed', 'mouseReleased']) await a.send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
    };
    const enter = (type, autoRepeat = false) => a.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, autoRepeat, ...(type === 'keyDown' ? { text: '\r' } : {}) });
    const at = () => a.evaluate('return { hash: location.hash, stamp: document.querySelector(".screen")?.dataset.screen, h1: document.querySelector("h1")?.textContent, sheet: Boolean(document.querySelector("#sheet")), on: document.querySelectorAll(".kb .on").length }');
    const heading = (text) => until(() => a.evaluate('return document.querySelector("h1")?.textContent === args', text), `the heading "${text}"`);
    const load = async (address) => {
      await a.goto('about:blank');
      await a.goto(`${site.url}/${address}`);
      await started();
      return at();
    };
    const answer = async (pick) => {
      await press(pick);
      await press('.go12 #go');
      await until(() => a.evaluate('return Boolean(document.querySelector("#sheet"))'), 'the answer sheet');
      await sleep(600);
      await press('#sheet #go');
    };
    await a.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });

    // The sound, where the check build's door can see it: nothing before the first tap, and running after it.
    await load('check/index.html');
    await until(() => a.evaluate('return Boolean(document.querySelector(".hill61"))'), 'the opening page');
    const context = () => a.evaluate('return window.ridgesongSound.engine.facts().context');
    const asleep = await context();
    await press('#go');
    await until(async () => (await context()) === 'running', 'sound to start inside the first tap');
    await press('#kb g[data-m="64"]');
    const caption = await a.evaluate('return document.querySelector(".cap2").textContent');
    await a.evaluate('localStorage.clear()');
    note(asleep === 'none' && caption === 'That was E.', "check build: on the opening page no sound exists before a tap, and Get started starts it", `context ${asleep}, then running`);

    // Get started, on phones that take this long to start sound. The page after it never shows before sound runs, unless sound takes longer than the page waits.
    const started61 = [];
    for (const startsIn of [0, 100, 800, 1000, 3000]) {
      await a.goto('about:blank');
      const { identifier } = await a.send('Page.addScriptToEvaluateOnNewDocument', { source: `${slowPhone(startsIn)} try { localStorage.clear(); } catch {} window.__went = null; window.__words = []; new MutationObserver(() => { const go = document.querySelector('#go'); if (document.querySelector('.hill61:not(.left62 *)') && go && __words.at(-1) !== go.textContent) __words.push(go.textContent); if (document.querySelector('#kb g') && __went === null) __went = performance.now(); }).observe(document, { subtree: true, childList: true, characterData: true });` });
      await load('check/index.html');
      await a.evaluate('return window.ridgesongSound.ready');
      await press('#go');
      await until(() => a.evaluate('return Boolean(document.querySelector("#kb g"))'), 'the keyboard');
      const took = await a.evaluate('return Math.round(__went - __clicks[0])');
      const state = await a.evaluate('return ridgesongSound.engine.facts().context');
      await press('#kb g[data-m="65"]');
      await sleep(250);
      started61.push({ startsIn, took, state, ...(await a.evaluate('return { heard: __heard.length ? Math.round(__heard[0] - __clicks[1]) : null, words: __words, contexts: __contexts.length }')) });
      await a.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    }
    await a.evaluate('localStorage.clear()');
    note(
      started61.every(({ startsIn, took, state, heard, words, contexts }) => contexts === 1 && (startsIn < 1500 ? took >= startsIn && took < startsIn + 130 && state === 'running' && heard !== null && heard < 150 : took >= 1500 && took < 1600) && same(words, startsIn > 150 ? ['Get started', 'Turning sound on'] : ['Get started'])),
      'check build: Get started goes on as soon as sound runs, the first key is then heard at once, and a phone slower than 1.5 seconds is not waited for',
      started61.map(({ startsIn, took, heard, words }) => `sound in ${startsIn} ms: the keyboard came ${took} ms after the tap, its first key was heard after ${heard ?? 'no'} ms, and the button said ${words.join(', then ')}`),
    );

    const opened = await load('production/index.html');
    await press('#go');
    await heading('Try the keyboard');
    // Enter on a key plays it. Enter held on Continue goes one page on, however long it's held.
    await a.evaluate('document.querySelector(\'#kb g[data-m="62"]\').focus()');
    await enter('keyDown');
    await enter('keyUp');
    await a.evaluate('document.querySelector("#go").focus()');
    await enter('keyDown');
    for (let i = 0; i < 12; i += 1) {
      await sleep(40);
      await enter('keyDown', true);
    }
    await enter('keyUp');
    const held = await at();
    note(
      opened.hash === '#/first' && opened.stamp === 'first' && opened.h1 === 'Ridgesong' && held.hash === '#/first?page=questions' && held.h1 === 'Tap home, the 1' && !held.sheet && held.on === 0,
      'production build: a fresh browser opens on the first visit, and Enter held on Continue goes one page on and presses nothing there',
      [JSON.stringify(opened), JSON.stringify(held)],
    );
    await answer('#kb g[data-m="60"]');
    await heading('Tap the 2');
    await answer('#kb g[data-m="62"]');
    await heading('E is which number?');
    const reloaded = await load('production/index.html');
    await answer('[data-a="3"]');
    await heading('Tap the 5');
    await answer('#kb g[data-m="67"]');
    await heading('Tap the key with the dot');
    for (const key of [64, 62, 60]) await press(`#kb g[data-m="${key}"]`);
    await heading('That was the start of a tune');
    await press('#go');
    await heading('Here is the rest');
    await sleep(4000);
    const during = await at();
    await heading('Know this tune?');
    await sleep(550);
    await press('[data-name="1"]');
    // The card is turning. What was earned is saved already, so a reload here goes home.
    await sleep(300);
    const turning = await at();
    const home = await load('production/index.html#/first?page=card');
    const next = await a.evaluate('return { small: document.querySelector(".card small")?.textContent, streak: document.querySelector("#streak")?.textContent.trim() }');
    note(
      reloaded.hash === '#/first?page=questions' && reloaded.h1 === 'E is which number?' && during.h1 === 'Here is the rest' && turning.hash === '#/first?page=card' && home.hash === '#/' && home.stamp === 'home' && next.small === 'Lesson 1 of 8' && next.streak === '0',
      'production build: the first visit plays through to the named tune, a reload halfway opens the next question, and a reload as the card turns opens home',
      [JSON.stringify(reloaded), JSON.stringify(during), JSON.stringify(turning), JSON.stringify(home), JSON.stringify(next)],
    );
    await a.send('Emulation.clearDeviceMetricsOverride');
  }

  // ---- the addresses of the built app ----
  {
    const at = () => a.evaluate('const s = document.querySelector(".screen"); return { hash: location.hash, stamp: s?.dataset.screen, focus: document.activeElement === s, h1: document.querySelector("h1")?.textContent ?? null, tabs: Boolean(document.querySelector(".tabs57")), lines: document.querySelectorAll(".liveline").length }');
    const open = async (address) => {
      await a.goto('about:blank');
      await a.goto(`${site.url}/${address}`);
      await until(() => a.evaluate('return Boolean(document.querySelector(".screen")?.children.length)'), `a screen at ${address}`);
      return at();
    };
    const first = await open('check/index.html');
    note(first.hash === '#/' && first.stamp === 'home' && first.h1 === 'Three chords in C' && !first.focus && first.lines === 2, 'check build: the bare address opens home, writes #/ into the address, and the page holds the live region', JSON.stringify(first));
    await a.evaluate('document.querySelector("#tab-you").click()');
    await until(() => a.evaluate('return Boolean(document.querySelector("#gear"))'), 'the You page');
    await a.evaluate('document.querySelector("#gear").click()');
    await until(() => a.evaluate('return Boolean(document.querySelector(".foot99"))'), 'Settings');
    // Settings slides in over a picture of You, tab bar and all. The picture is gone when the slide is over.
    await until(() => a.evaluate('return !document.querySelector(".left62")'), 'the slide to end');
    const onSettings = await at();
    await a.evaluate('document.querySelector("#back").click()');
    await until(() => a.evaluate('return Boolean(document.querySelector("#gear")) && !document.querySelector(".left62")'), 'the You page again');
    const backOnYou = await at();
    await a.evaluate('history.forward()');
    await until(() => a.evaluate('return Boolean(document.querySelector(".foot99"))'), 'Settings after Forward');
    const backAgain = await at();
    note(
      onSettings.hash === '#/settings' && onSettings.stamp === 'settings' && onSettings.focus && !onSettings.tabs && backOnYou.hash === '#/you' && backOnYou.stamp === 'you' && backOnYou.focus && backOnYou.tabs && backAgain.stamp === 'settings',
      "check build: You's gear opens Settings and moves focus to the new screen, its Back button returns to You, and the browser's Forward button shows Settings again",
      [JSON.stringify(onSettings), JSON.stringify(backOnYou)],
    );
    // On a window wider than the column, what slides out stays inside it. The tab bar is fixed to the page, so the screen's `overflow` alone doesn't cut it off.
    await a.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await a.evaluate('document.querySelector("#back").click()');
    await until(() => a.evaluate('return Boolean(document.querySelector("#gear")) && !document.querySelector(".left62")'), 'the You page on a wide window');
    const left = await a.evaluate('return document.querySelector("#app").getBoundingClientRect().left');
    const beside = async () => (await a.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: left, height: 900, scale: 1 } })).data;
    const empty = await beside();
    // The motions are held in the frame the picture first shows in, so the slide is caught partway however slow the machine is.
    const caught = await a.evaluate('document.querySelector("#gear").click(); for (let i = 0; i < 120 && !document.querySelector(".left62"); i++) await new Promise(requestAnimationFrame); for (const motion of document.getAnimations()) { motion.pause(); motion.currentTime = 150; } return document.querySelectorAll(".left62 > .tabs57").length');
    const partway = await beside();
    note(caught === 1 && left > 400 && partway === empty, "check build: on a wide window You's tab bar slides out inside the column, and nothing shows beside it", `${caught} bar in the picture, ${left} px beside the column, ${partway === empty ? 'nothing drawn there' : 'something drawn there'}`);
    await until(() => a.evaluate('return !document.querySelector(".left62")'), 'the slide on a wide window to end');
    await a.send('Emulation.clearDeviceMetricsOverride');
    // Every tab reloaded comes back to itself, in the build that ships.
    const reloads = [];
    for (const address of ['#/', '#/course', '#/songbook', '#/you']) {
      await open(`production/index.html${address}`);
      await a.send('Page.reload');
      await sleep(600);
      const now = await at();
      reloads.push(`${now.hash} ${now.stamp} ${now.tabs}`);
    }
    note(same(reloads, ['#/ home true', '#/course course true', '#/songbook songbook true', '#/you you true']), 'production build: each tab opens by its address and comes back to itself on a reload', JSON.stringify(reloads));
    const old = await open('check/index.html#sound');
    const older = await open('check/index.html#credits');
    note(old.hash === '#/sound' && old.stamp === 'sound' && old.h1 === 'Sound check' && older.hash === '#/credits' && older.stamp === 'credits', 'check build: the older addresses #sound and #credits still open their pages, and the address is rewritten in full', [JSON.stringify(old), JSON.stringify(older)]);
    const lost = await open('check/index.html#/nowhere');
    const parts = await open('check/index.html#/parts?part=tabs');
    const shippedParts = await open('production/index.html#/parts?part=tabs');
    note(lost.hash === '#/' && lost.stamp === 'home' && parts.stamp === 'parts' && parts.tabs && shippedParts.hash === '#/' && shippedParts.stamp === 'home', 'an address the app does not have opens home, and the shared parts page is in the check build and not in the production build', [JSON.stringify(lost), JSON.stringify(shippedParts)]);
    const install = await a.evaluate(`
      const link = document.querySelector('link[rel="manifest"]');
      const manifest = await (await fetch(link.href)).json();
      const icons = await Promise.all([...manifest.icons.map((icon) => new URL(icon.src, link.href).href), document.querySelector('link[rel="apple-touch-icon"]').href].map(async (src) => { const got = await fetch(src); return got.ok && got.headers.get('content-type') === 'image/png'; }));
      return { display: manifest.display, start: new URL(manifest.start_url, link.href).href, scope: new URL(manifest.scope, link.href).href, page: location.href.split('#')[0], icons };`);
    note(install.display === 'standalone' && install.icons.length === 4 && install.icons.every(Boolean) && install.page.startsWith(install.scope) && install.start === install.scope, 'production build: the manifest loads from the page, its start address and scope are the folder the app is served from, and every icon it names is there', JSON.stringify(install));
  }

  // ---- the top row of home, the course, and the songbook ----
  // The space over the row's chips, from the bottom of the phone's status bar, is the space
  // under them, to the line. With every inset an iPhone has, in a browser tab and opened
  // from the Home Screen, at the top of the page and scrolled.
  for (const [width, height] of [[390, 844], [320, 568]]) {
    await a.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
    for (const fromHome of [false, true]) {
      const script = fromHome ? await a.send('Page.addScriptToEvaluateOnNewDocument', { source: 'Object.defineProperty(Navigator.prototype, "standalone", { get: () => true, configurable: true });' }) : null;
      const rows = [];
      for (const inset of [0, 47, 54, 59]) {
        await a.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: inset } });
        for (const place of ['#/', '#/course', '#/songbook', '#/you']) {
          await a.goto('about:blank');
          await a.goto(`${site.url}/check/index.html?seed=lesson-3-done${place}`);
          await until(() => a.evaluate('return Boolean(document.querySelector(".hdr60"))'), `a top row at ${place}`);
          rows.push(await a.evaluate(`
            const row = document.querySelector('.hdr60');
            const line = getComputedStyle(row, '::after');
            const spaces = () => {
              const foot = row.getBoundingClientRect().bottom - Number.parseFloat(line.bottom) - Number.parseFloat(line.height);
              return [...row.querySelectorAll('.chip, .sec60, #gear')].map((chip) => { const box = chip.getBoundingClientRect(); return [box.top - args.inset, foot - box.bottom].join('+'); });
            };
            const topbar = document.querySelector('#topbar').getBoundingClientRect();
            const atTop = spaces();
            window.scrollTo(0, 300);
            await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
            return { at: args.place + ' ' + args.inset, spaces: [...new Set([...atTop, ...spaces()])].join(' '), line: line.height, bar: topbar.height, over: topbar.bottom - args.inset };`, { inset, place }));
        }
      }
      if (script) await a.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: script.identifier });
      note(rows.every((row) => row.spaces === '12+12' && row.line === '1px' && (fromHome ? row.over === 12 : row.bar === 0)), `the top row at ${width} by ${height}, ${fromHome ? 'from the Home Screen' : 'in a browser tab'}: 12 px over the chips and 12 px under, on home, the course, the songbook, and You with its gear, with a safe area of 0, 47, 54, and 59 px`, rows.filter((row) => row.spaces !== '12+12').map((row) => JSON.stringify(row)));
    }
  }
  await a.send('Emulation.setSafeAreaInsetsOverride', { insets: {} });

  // ---- the streak's icon, in the app ----
  // The page's own clock: it lands, stands still, and then floats. Asked for less motion, it stands still.
  {
    await a.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    const float = async (reduce) => {
      await a.send('Emulation.setEmulatedMedia', { features: reduce ? [{ name: 'prefers-reduced-motion', value: 'reduce' }] : [] });
      await a.goto('about:blank');
      await a.goto(`${site.url}/check/index.html?seed=lesson-3-done#/credits`);
      await until(() => a.evaluate('return Boolean(document.querySelector(".credits"))'), 'Credits');
      await a.evaluate('window.ridgesongFinish("streak")');
      await until(() => a.evaluate('return Boolean(document.querySelector(".bigwrap.floats"))'), 'the icon to float');
      return a.evaluate(`
        const at = (selector) => document.querySelector(selector).getBoundingClientRect().y;
        const seen = [];
        const began = performance.now();
        while (performance.now() - began < 3400) {
          await new Promise((done) => requestAnimationFrame(done));
          seen.push({ now: performance.now(), icon: at('.bigkeys'), rest: ['.bigwrap', '.count', '.ldweek', '#ldgo'].map(at).join() });
        }
        const icon = seen.map((one) => one.icon);
        // How fast it goes, so a frame this machine was late for is not taken for a jump.
        const fastest = Math.max(...seen.slice(1).map((one, i) => Math.abs(one.icon - icon[i]) / Math.max(16, one.now - seen[i].now)));
        return { from: icon[0], low: Math.max(...icon), high: Math.min(...icon), perSecond: fastest * 1000, rest: new Set(seen.map((one) => one.rest)).size };`);
    };
    const moving = await float(false);
    const still = await float(true);
    await a.send('Emulation.setEmulatedMedia', { features: [] });
    note(moving.low - moving.high > 5 && moving.low - moving.high < 6.5 && moving.low - moving.from < 0.5 && moving.perSecond < 12 && moving.rest === 1, "the streak's icon floats about 6 px up from where it landed, with no jump, and nothing else on the page moves", JSON.stringify(moving));
    note(still.low === still.high && still.rest === 1, "asked for less motion, the streak's icon stands still", JSON.stringify(still));
  }
  await a.send('Emulation.clearDeviceMetricsOverride');

  // ---- a chord shown on the keys, on the shortest page it must fit ----
  {
    await a.send('Emulation.setDeviceMetricsOverride', { width: 375, height: 548, deviceScaleFactor: 1, mobile: true });
    await a.goto('about:blank');
    await a.goto(`${site.url}/check/index.html?seed=played-before`);
    const has = (selector) => a.evaluate('return Boolean(document.querySelector(args))', selector);
    const press = (selector) => a.evaluate('document.querySelector(args).click()', selector);
    await until(() => has('#start'), 'home before lesson 2');
    // Home ignores a tap on Start this soon after it appears.
    await sleep(700);
    await press('#start');
    await until(() => has('.newidea'), 'the teaching card of the 1 chord');
    await press('#go');
    await until(() => has('.kbwrap.shown'), 'the chord shown');
    const fit = await a.evaluate('return { page: document.documentElement.scrollHeight, window: innerHeight, check: Math.round(document.querySelector(".go12 .pill").getBoundingClientRect().bottom) };');
    note(fit.page <= fit.window && fit.check <= fit.window, 'a chord shown on the keys fits a 375 by 548 page with its answers and Check, with no scroll', JSON.stringify(fit));
    await a.send('Emulation.clearDeviceMetricsOverride');
  }

  // ---- Settings, You, the freezes held, and the sheet on a short screen ----
  {
    await a.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    const open = async (seed, place, waitFor) => {
      await a.goto('about:blank');
      await a.goto(`${site.url}/check/index.html?seed=${seed}${place}`);
      await until(() => a.evaluate(`return Boolean(document.querySelector(${JSON.stringify(waitFor)}))`), `${waitFor} at ${place}`);
    };

    // Settings is rows over a small foot, and the code copied on its backup page restores it in a browser with nothing saved.
    await open('lesson-3-done', '#/settings', '.foot99');
    const settings = await a.evaluate(`return { title: document.querySelector('h1')?.textContent, rows: [...document.querySelectorAll('.row79 b')].map((row) => row.textContent).join(), foot: [...document.querySelectorAll('.foot99 a')].map((link) => link.textContent + ' ' + link.getAttribute('href')).join(), build: document.querySelector('.foot99 span')?.textContent ?? '', danger: document.querySelector('h2.h99')?.textContent, account: document.body.textContent.includes('Sign out') };`);
    note(settings.title === 'Settings' && settings.rows === 'Backup code,Start over' && settings.danger === 'Danger zone' && settings.foot === 'Privacy #/privacy,Credits #/credits,Contact mailto:apps@jesselind.com' && /^Build \S+$/.test(settings.build) && !settings.account, 'Settings, in a build with no accounts and no reminder, shows Backup code and Start over under Danger zone, over privacy, the credits, the address, and the build', JSON.stringify(settings));
    await a.evaluate(`document.querySelector('#foot-privacy').click();`);
    await until(() => a.evaluate('return Boolean(document.querySelector(".policy h1"))'), 'the privacy policy from Settings');
    const privacy = await a.evaluate(`return { hash: location.hash, title: document.querySelector('.policy h1')?.textContent, words: document.querySelector('.policy')?.textContent ?? '' };`);
    note(privacy.hash === '#/privacy' && privacy.title === 'Privacy' && privacy.words.includes('What leaves your device') && privacy.words.includes('You can give a name on the You page.'), 'Settings opens the privacy policy inside the app, with its words about the name', JSON.stringify(privacy));
    await a.evaluate(`document.querySelector('.policy .back').click();`);
    await until(() => a.evaluate('return location.hash === "#/settings" && Boolean(document.querySelector("#foot-privacy"))'), 'Settings after the privacy policy');
    await a.evaluate(`document.querySelector('.row79').click();`);
    await until(() => a.evaluate('return Boolean(document.querySelector("#copy"))'), 'the Copy button');
    // The code is made ahead of the tap. Give it a moment, as a learner reading the page does.
    await sleep(300);
    const copied = await a.evaluate(`
      let code = '';
      navigator.clipboard.writeText = (text) => { code = text; return Promise.resolve(); };
      document.querySelector('#copy').click();
      await new Promise((done) => setTimeout(done, 200));
      return { code, button: document.querySelector('#copy').textContent, hash: location.hash, restore: Boolean(document.querySelector('#code')), heads: [...document.querySelectorAll('h1, h2')].map((head) => head.textContent).join() };`);
    note(copied.code.startsWith('rs1.') && copied.button === 'Copied' && copied.hash === '#/settings?page=backup' && copied.restore && copied.heads === 'Backup code,Restore from a code', 'the backup code page copies a code, the button says Copied, and the box to restore from one is on the same page', JSON.stringify({ ...copied, code: `${copied.code.length} characters` }));
    const refused = await a.evaluate(`
      navigator.clipboard.writeText = () => Promise.reject(new Error('refused'));
      document.querySelector('#copy').click();
      await new Promise((done) => setTimeout(done, 200));
      const box = document.querySelector('#code-out');
      return { shown: box?.value.startsWith('rs1.') === true, selected: box ? box.selectionEnd - box.selectionStart === box.value.length : false };`);
    note(refused.shown && refused.selected, 'where the browser refuses a copy, the code is shown and selected', JSON.stringify(refused));

    // Before the first visit is over, the app's first page links to the same page, which has nothing to copy yet.
    await open('fresh', '#/settings', '.foot99');
    const emptySettings = await a.evaluate(`return { rows: [...document.querySelectorAll('.row79 b')].map((row) => row.textContent).join(), danger: Boolean(document.querySelector('h2.h99')) };`);
    note(emptySettings.rows === 'Backup code' && !emptySettings.danger, 'Settings with nothing saved has no Start over row or Danger zone heading', JSON.stringify(emptySettings));
    await open('fresh', '#/settings?page=backup', '#code');
    const bare = await a.evaluate(`return { heads: [...document.querySelectorAll('h1, h2')].map((head) => head.textContent).join(), lead: document.querySelector('.lead79')?.textContent, copy: Boolean(document.querySelector('#copy')) };`);
    note(bare.heads === 'Backup code' && bare.lead === 'Paste a backup code to bring your progress to this browser.' && !bare.copy, 'with nothing saved, the backup code page has only the box to paste one into', JSON.stringify(bare));
    const paste = (text) => a.evaluate(`
      const box = document.querySelector('#code');
      box.value = args;
      box.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#restore').click();
      await new Promise((done) => setTimeout(done, 400));
      const said = document.querySelector('#said');
      return { said: said?.textContent, kind: said?.className, home: Boolean(document.querySelector('#home')), box: Boolean(document.querySelector('#code')) };`, text);
    const bad = await paste('not a code');
    note(bad.said === "That isn't a backup code. Copy the whole code, then paste it again." && bad.kind.includes('bad') && bad.box && !bad.home, 'a pasted text that is no code is refused, and the box stays', JSON.stringify(bad));
    const good = await paste(`${copied.code.slice(0, 600)}\n${copied.code.slice(600)}`);
    note(good.said === 'Restored: 3 lessons, 1 card, a 3 day streak.' && good.kind.includes('good') && good.home, 'the code restores the lessons, the card, and the streak in a browser with nothing saved, with a line break in the code', JSON.stringify(good));
    await a.evaluate(`document.querySelector('#home').click();`);
    await until(() => a.evaluate('return Boolean(document.querySelector(".hdr60"))'), 'home after a restore');
    const after = await a.evaluate(`return { hash: location.hash, streak: document.querySelector('.hdr60 .chip')?.textContent.trim() };`);
    note((after.hash === '#/' || after.hash === '') && after.streak === '3', 'Go home opens home with the restored streak', JSON.stringify(after));

    // You, in a build with no accounts: the name, the three numbers, and the cards, with nothing about an account.
    await open('lesson-3-done', '#/you', '.band98');
    const you = await a.evaluate(`return { title: document.querySelector('h1')?.textContent, add: document.querySelector('#name-add')?.textContent, numbers: [...document.querySelectorAll('.band98 > *')].map((item) => item.getAttribute('aria-label') + ' ' + (item.getAttribute('href') ?? 'no link')), cards: document.querySelector('.count98')?.getAttribute('aria-label') + ' ' + document.querySelectorAll('.owned98 a[href="#/songbook"]').length, book: document.querySelector('#you-songbook')?.getAttribute('href'), push: Boolean(document.querySelector('.push99, .warn99, #apple')), dot: Boolean(document.querySelector('.dot99')), tabs: [...document.querySelectorAll('.tabs57 a')].map((tab) => tab.textContent.trim()).join(',') }`);
    note(you.title === 'You' && you.add === 'Add your name' && /^3 day streak\. Open the streak #\/streak\|[1-9]\d* XP no link\|3 lessons\. Open the course #\/course$/.test(you.numbers.join('|')) && you.cards === '1 earned 1' && you.book === '#/songbook' && !you.push && !you.dot && you.tabs === 'Home,Course,Songbook,You', 'You shows a place for a name, the streak, the XP, and the lessons, and the cards, each but the XP a link to its page, with no push, no dot, and no word about an account in a build that has none', JSON.stringify(you));

    // The name: typed, saved, there after a reload, and never read as markup.
    {
      const focused = () => a.evaluate('return document.activeElement?.id ?? null');
      const type = (text) => a.send('Input.insertText', { text });
      const key = async (name, code) => {
        for (const kind of ['keyDown', 'keyUp']) await a.send('Input.dispatchKeyEvent', { type: kind, key: name, code: name, windowsVirtualKeyCode: code, ...(kind === 'keyDown' && name === 'Enter' ? { text: '\r' } : {}) });
      };
      const shown = () => a.evaluate(`return { name: document.querySelector('.name98')?.textContent ?? null, badge: document.querySelector('.badge98')?.textContent.trim() ?? null, field: document.querySelector('#name-field')?.value ?? null, wide: document.documentElement.scrollWidth > innerWidth }`);
      await a.evaluate(`document.querySelector('#name-add').click()`);
      const opened = await focused();
      await type('  <b>Sam</b> & "co"  ');
      // The page hears of something saved elsewhere while the field is open. The field and what is typed stay as they are.
      await a.evaluate(`document.dispatchEvent(new Event('visibilitychange'))`);
      await sleep(80);
      const typing = { ...(await shown()), focus: await focused() };
      await key('Enter', 13);
      await sleep(80);
      const saved = { ...(await shown()), focus: await focused(), markup: await a.evaluate(`return document.querySelectorAll('.who98 b').length`), said: await a.evaluate(`return [...document.querySelectorAll('[aria-live]')].map((region) => region.textContent).join('')`) };
      // Escape leaves the name as it was.
      await a.evaluate(`document.querySelector('#name-edit').click()`);
      await type('Somebody else');
      await key('Escape', 27);
      await sleep(80);
      const escaped = { ...(await shown()), focus: await focused() };
      await a.evaluate('await new Promise((resolve) => setTimeout(resolve, 300)); location.reload()');
      await until(() => a.evaluate(`return Boolean(document.querySelector('.band98'))`), 'You after a reload');
      const reloaded = await shown();
      // A name stops at twenty-four letters as it is typed, and one that long in one word stays on the page, on one line, clear of the pencil.
      await a.evaluate(`document.querySelector('#name-edit').click()`);
      await a.evaluate(`document.querySelector('#name-field').select()`);
      await type('W'.repeat(60));
      const stopped = (await shown()).field;
      await key('Enter', 13);
      await sleep(80);
      const long = { ...(await shown()), stopped, ...(await a.evaluate(`const name = document.querySelector('.name98').getBoundingClientRect(); const pen = document.querySelector('#name-edit').getBoundingClientRect(); return { lines: Math.round(name.height / parseFloat(getComputedStyle(document.querySelector('.name98')).lineHeight)), clear: name.right <= pen.left, small: document.querySelector('.name98').classList.contains('long98') }`)) };
      // A short name is drawn large again.
      await a.evaluate(`document.querySelector('#name-edit').click()`);
      await a.evaluate(`document.querySelector('#name-field').select()`);
      await type('Sam');
      await key('Enter', 13);
      await sleep(80);
      const short = await a.evaluate(`return { name: document.querySelector('.name98').textContent, small: document.querySelector('.name98').classList.contains('long98') }`);
      // An empty field takes the name away.
      await a.evaluate(`document.querySelector('#name-edit').click()`);
      await a.evaluate(`document.querySelector('#name-field').select()`);
      await key('Backspace', 8);
      await key('Enter', 13);
      await sleep(80);
      const gone = { ...(await shown()), add: await a.evaluate(`return document.querySelector('#name-add')?.textContent ?? null`), focus: await focused() };
      const text = '<b>Sam</b> & "co"';
      note(
        opened === 'name-field' && typing.field === '  <b>Sam</b> & "co"  ' && typing.focus === 'name-field' && saved.name === text && saved.badge === '<' && saved.markup === 0 && saved.focus === 'name-edit' && saved.said.includes('Name saved') &&
          escaped.name === text && escaped.focus === 'name-edit' && reloaded.name === text && long.stopped === 'W'.repeat(24) && long.name === 'W'.repeat(24) && !long.wide && long.lines === 1 && long.clear && long.small && short.name === 'Sam' && !short.small && gone.name === null && gone.add === 'Add your name' && gone.focus === 'name-add',
        'the name on You: typed in a field that a change elsewhere leaves alone, saved trimmed and as text, kept across a reload, left alone by Escape, stopped at twenty-four letters as it is typed, small on one line and clear of the pencil when it is long, large when it is short, and taken away by an empty field',
        JSON.stringify({ opened, typing, saved, escaped, reloaded, long, short, gone }),
      );
    }

    // A sign-in tapped while the name's field is open shows how it went, under the field, and the field keeps what is typed.
    {
      const state = () => a.evaluate(`return { field: document.querySelector('#name-field')?.value ?? null, focus: document.activeElement?.id ?? null, apple: document.querySelector('#apple')?.textContent.trim() ?? null, said: document.querySelector('#said')?.textContent ?? null, band: Boolean(document.querySelector('.band98')) }`);
      await open('lesson-3-done', '&account=signin-fails#/you', '#apple');
      await a.evaluate(`document.querySelector('#name-add').click()`);
      await a.send('Input.insertText', { text: 'Sam' });
      await a.evaluate(`document.querySelector('#apple').click()`);
      await until(() => a.evaluate(`return Boolean(document.querySelector('#said'))`), 'the word that signing in failed, with the field open');
      const failed = await state();
      await open('lesson-3-done', '&account=out#/you', '#apple');
      await a.evaluate(`document.querySelector('#name-add').click()`);
      await a.send('Input.insertText', { text: 'Sam' });
      await a.evaluate(`document.querySelector('#apple').click()`);
      await until(() => a.evaluate(`return !document.querySelector('#apple')`), 'the push to go once signed in, with the field open');
      const signedIn = await state();
      await a.evaluate(`document.querySelector('#name-form').requestSubmit()`);
      await sleep(80);
      const named = await a.evaluate(`return document.querySelector('.name98')?.textContent ?? null`);
      // Pressed from the keyboard, the button gets the keyboard's place back once a sign-in that failed is over.
      await open('lesson-3-done', '&account=signin-fails#/you', '#apple');
      await a.evaluate(`document.querySelector('#apple').focus(); document.querySelector('#apple').click()`);
      await until(() => a.evaluate(`return Boolean(document.querySelector('#said'))`), 'the word that signing in failed');
      const pressed = await state();
      // Accounts go off again for this tab. Left on, the stand-in would bring this learner's progress into every state seeded after it.
      await open('lesson-3-done', '&account=off#/you', '.band98');
      note(failed.field === 'Sam' && failed.focus === 'name-field' && failed.said !== null && failed.band && signedIn.field === 'Sam' && signedIn.focus === 'name-field' && signedIn.apple === null && signedIn.band && named === 'Sam' && pressed.focus === 'apple', "with the name's field open, a sign-in that fails says so and one that works takes the push away, and the field keeps the keyboard and what was typed until it is saved. A sign-in pressed from the keyboard that fails leaves the keyboard on the button", JSON.stringify({ failed, signedIn, named, pressed }));
    }

    // The freezes held: a rest for each one there can be beside the count, and one on each frozen day's key.
    for (const [seed, held, frozen, said] of [['freeze-used', 1, 1, '1 rest day left. The next comes after 6 more days of lessons'], ['freezes-gone', 0, 2, 'No rest days left. The next comes after 3 more days of lessons'], ['lesson-3-done', 2, 0, '2 rest days left']]) {
      await open(seed, '#/streak', '.slots80');
      const page = await a.evaluate(`
        const box = (selector) => document.querySelector(selector).getBoundingClientRect();
        const middle = (at) => at.top + at.height / 2;
        return {
          slots: document.querySelectorAll('.slots80 svg').length,
          held: document.querySelectorAll('.slots80 .held80').length,
          said: document.querySelector('.slots80').getAttribute('aria-label'),
          frozen: document.querySelectorAll('.month32 .on80').length,
          offLine: Math.abs(middle(box('.slots80')) - middle(box('.bigicon svg'))),
          offEdge: Math.abs(box('.slots80').right - box('.month32').right),
          legend: document.querySelector('.key80').textContent.replace(/\\s+/g, ' ').trim(),
        };`);
      note(page.slots === 2 && page.held === held && page.frozen === frozen && page.said === said && page.offLine <= 1 && page.offEdge <= 1 && page.legend === 'Rest day Missed', `the streak page with ${held} of 2 freezes held: ${held} dark rests beside the count, on the icon's line and to the keys' right edge, and a rest on ${frozen} frozen ${frozen === 1 ? 'day' : 'days'}`, JSON.stringify(page));
    }

    // A wrong chord's sheet stays clear of the keys it marks, on a tall phone and on two short ones.
    for (const [width, height] of [[390, 844], [375, 553], [320, 568]]) {
      await a.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
      // A lesson of section 2 at its start, whose first question is a chord to build.
      await open('two-keys', '#/', '#start');
      // Home takes a moment to settle after a seed, and a tap before then goes nowhere. The lesson's teaching screen comes before its question.
      await until(() => a.evaluate(`
        const go = document.querySelector('#go');
        if (!location.hash.startsWith('#/lesson')) document.querySelector('#start')?.click();
        else if (go?.textContent.trim() === 'Got it') go.click();
        return Boolean(location.hash.startsWith('#/lesson') && go && go.textContent.trim() !== 'Got it' && document.querySelector('#two76') && document.querySelector('#kb g[data-m]'));`), 'the keys of a lesson');
      await sleep(600);
      const sheet = await a.evaluate(`
        const tap = (selector) => document.querySelector(selector).dispatchEvent(new MouseEvent('click', { bubbles: true }));
        for (const m of [60, 62, 64]) tap('#kb g[data-m="' + m + '"]');
        await new Promise((done) => setTimeout(done, 400));
        tap('#go');
        await new Promise((done) => setTimeout(done, 1800));
        const keys = document.querySelector('#kb').getBoundingClientRect();
        const up = document.querySelector('.sheet12').getBoundingClientRect();
        return { said: document.querySelector('.sheet12 .shead')?.textContent.trim(), keysEnd: Math.round(keys.bottom), sheetTop: Math.round(up.top), sheetEnd: Math.round(up.bottom), tall: window.innerHeight, prompt: Math.round(document.querySelector('.prompt')?.getBoundingClientRect().bottom ?? -1), keysTop: Math.round(keys.top) };`);
      note(sheet.said === 'Not quite' && sheet.sheetTop >= sheet.keysEnd && sheet.sheetEnd <= sheet.tall && sheet.keysTop >= sheet.prompt, `a wrong chord at ${width} by ${height}: the sheet starts under the marked keys, and the keys stay under the question`, JSON.stringify(sheet));
    }

    // After a wrong answer the sheet never lies over part of an answer. The answers rise clear of it, or fade out where there is no room,
    // and nothing drawn above them is covered. On two short phones, and on two sizes a phone has with the browser's bars showing.
    for (const [width, height] of [[375, 548], [320, 568], [375, 635], [390, 664]]) {
      await a.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
      for (const [sample, what] of [['two', 'a chord shown on the keys'], ['listen', 'a chord heard'], ['change', 'a change with a chord left out'], ['home', 'a phrase and its endings'], ['tune', 'a tune'], ['chart', 'a chord chart']]) {
        await a.goto('about:blank');
        await a.goto(`${site.url}/check/index.html#/lesson?sample=${sample}`);
        const quiet = () => until(() => a.evaluate('return Boolean(document.querySelector(".tile")) && !document.querySelector("#sheet") && !document.querySelector(".head82.on, .tune47 .lit, #again.playing, [data-now=key]")'), `${sample} at rest`, 30000);
        if (sample === 'two') {
          // Its first question is on the keys. The one after it shows a chord over four answers.
          await until(() => a.evaluate('return Boolean(document.querySelector("#kb .hz"))'), 'the keys');
          await sleep(600);
          await a.evaluate(`document.querySelector('#kb .hz[data-m="69"]').dispatchEvent(new MouseEvent('click', { bubbles: true })); document.querySelector('.go12 #go').click();`);
          await until(() => a.evaluate('return Boolean(document.querySelector("#sheet #go"))'), 'the first sheet');
          await sleep(900);
          await a.evaluate('document.querySelector("#sheet #go").click()');
        }
        await quiet();
        const atRest = await a.evaluate('return document.scrollingElement.scrollHeight - innerHeight');
        await a.evaluate('document.querySelector(".tile").click()');
        await sleep(300);
        await quiet();
        await a.evaluate('document.querySelector(".go12 #go").click()');
        await sleep(1800);
        const fit = await a.evaluate(`
          const box = (one) => one.getBoundingClientRect();
          const tiles = document.querySelector('.tiles');
          const drawn = [...document.querySelectorAll('.prompt, .change82 .slots82, .change82 .was82 i, .change82 .num84, .sung86, .tune47 .mini, #again:not(.gone82)')].map((one) => box(one).bottom);
          return { gone: tiles.classList.contains('sunk87') && getComputedStyle(tiles).opacity === '0', tilesTop: Math.round(box(tiles).top), tilesEnd: Math.round(box(tiles).bottom), sheetTop: Math.round(box(document.querySelector('.sheet12')).top), drawnEnd: Math.round(Math.max(...drawn)), scroll: document.scrollingElement.scrollHeight - innerHeight };`);
        const clear = fit.tilesEnd <= fit.sheetTop && fit.tilesTop >= fit.drawnEnd;
        // Only a chart, and a tune on the smaller of the two mid sizes, are too tall to keep their answers.
        const mayGo = sample === 'chart' || (sample === 'tune' && height === 635);
        note((clear || (mayGo && fit.gone)) && fit.drawnEnd <= fit.sheetTop && fit.scroll === 0 && atRest === 0, `${what} at ${width} by ${height}: no scroll, and after a wrong answer the answers are ${mayGo ? 'clear of the sheet or gone' : 'clear of the sheet'}, with nothing drawn under it`, JSON.stringify({ ...fit, atRest }));
      }
    }
    await a.send('Emulation.clearDeviceMetricsOverride');
  }

  // ---- the top of the screen, opened from the Home Screen ----
  // An iPhone blurs the top of a Home Screen web app, past the safe area. No desktop Chrome
  // shows the blur. These cases prove where things sit, with a safe area of 62 px, and run
  // WebKit's own test for a bar (src/shell/edge.ts) against each way of keeping clear.
  {
    const asHomeScreen = await a.send('Page.addScriptToEvaluateOnNewDocument', { source: 'Object.defineProperty(Navigator.prototype, "standalone", { get: () => true, configurable: true });' });
    await a.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 62, bottom: 34 } });
    const phone = { width: 402, height: 874, deviceScaleFactor: 1, mobile: true };
    await a.send('Emulation.setDeviceMetricsOverride', phone);
    // WebKit's test: the point 4 px below the middle of the top edge, with pointer-events
    // ignored. The element there or one it sits inside is the bar if it is fixed or sticky,
    // nine tenths of the page wide or more, and has a background or a child.
    const webkitBar = `(() => {
      const all = document.createElement('style');
      all.textContent = '* { pointer-events: auto !important; }';
      document.head.append(all);
      const hit = document.elementFromPoint(innerWidth / 2, 4);
      all.remove();
      for (let el = hit; el; el = el.parentElement) {
        const css = getComputedStyle(el);
        if (css.position !== 'fixed' && css.position !== 'sticky') continue;
        const filled = css.backgroundColor !== 'rgba(0, 0, 0, 0)' || css.backgroundImage !== 'none' || el.firstChild;
        if (el.getBoundingClientRect().width >= innerWidth * 0.9 && filled) return el.id ? '#' + el.id : el.tagName.toLowerCase() + '.' + el.className;
      }
      return null;
    })()`;
    const top = () =>
      a.evaluate(`
        const app = document.querySelector('#app');
        const strip = getComputedStyle(app, '::before');
        const bar = document.querySelector('#topbar');
        const barBox = bar.getBoundingClientRect();
        const first = [...document.querySelectorAll('.screen a, .screen button, .screen h1, .screen b')].map((el) => Math.round(el.getBoundingClientRect().top)).sort((x, y) => x - y)[0];
        const under = document.elementFromPoint(201, 70);
        return {
          mode: document.documentElement.dataset.top,
          pad: getComputedStyle(app).paddingTop,
          bar: getComputedStyle(bar).display === 'none' ? null : [getComputedStyle(bar).position, barBox.top, barBox.width, barBox.height, getComputedStyle(bar).backgroundColor],
          strip: strip.content === 'none' ? null : strip.height,
          webkit: ${webkitBar},
          first,
          under: under === bar ? 'bar' : under === app ? 'app' : under?.closest('.screen') ? 'screen' : String(under?.tagName),
          wide: document.documentElement.scrollWidth,
        };`);
    const open = async (address, ready) => {
      await a.goto('about:blank');
      await a.goto(`${site.url}/${address}`);
      await until(() => a.evaluate(`return Boolean(document.querySelector(${JSON.stringify(ready)}))`), `a screen at ${address}`);
      return top();
    };
    const pick = (value) => a.evaluate(`document.querySelector('[data-edge="${value}"]').click()`);
    const paper = 'rgb(244, 244, 239)';

    const credits = await open('production/index.html#/credits', '.credits');
    const home = await open('production/index.html', '#start');
    const sound = await open('production/index.html#/sound', '[data-sound]');
    const barred = (at, band) => at.mode === 'bar' && at.pad === `${62 + band}px` && same(at.bar, ['fixed', 0, 402, 62 + Math.max(band, 12), paper]) && at.strip === null && at.webkit === '#topbar' && at.first >= 62 + Math.max(band, 12) && at.under === 'bar' && at.wide === 402;
    note(barred(credits, 24) && barred(home, 0) && barred(sound, 24), 'production build, as a Home Screen app with a 62 px safe area: on Credits and the sound check a real strip of paper is fixed over the top 86 px, and on home over the top 74, WebKit\'s test finds it, and nothing to read or tap is higher', [JSON.stringify(credits), JSON.stringify(home), JSON.stringify(sound)]);

    // The tab bar, over the home indicator. WebKit tints the strip around Safari's toolbar from
    // the fixed element 4 px above the middle of the page's bottom edge.
    const bars = [];
    for (const address of ['#/', '#/course', '#/songbook']) {
      await open(`production/index.html${address}`, '.tabs57');
      bars.push(await a.evaluate(`
        window.scrollTo(0, document.documentElement.scrollHeight);
        const bar = document.querySelector('.tabs57');
        const box = bar.getBoundingClientRect();
        const last = Math.max(...[...document.querySelectorAll('.screen a, .screen button')].filter((el) => !bar.contains(el)).map((el) => el.getBoundingClientRect().bottom));
        return { bottom: box.bottom, wide: box.width, tabs: Math.round(bar.querySelector('a').getBoundingClientRect().bottom), above: last <= box.top, paper: getComputedStyle(bar).backgroundColor, hit: Boolean(document.elementFromPoint(201, 870)?.closest('.tabs57')) };`));
    }
    note(bars.every((bar) => bar.bottom === 874 && bar.wide === 402 && bar.tabs === 874 - 34 - 8 && bar.above && bar.paper === paper && bar.hit), 'production build, with a 34 px home indicator: the tab bar runs to the bottom edge in paper, its tabs end 8 px over the indicator, and scrolled to the end nothing on the page is under it', JSON.stringify(bars));

    // The lesson, with its answer sheet up. It starts below the bar like any screen, and the
    // sheet sits where it does in a browser tab, measured again below once the tab is plain.
    const press = async (selector) => {
      await until(() => a.evaluate('return !document.querySelector(".came62")'), 'the slide to end');
      const point = await a.evaluate('const el = document.querySelector(args); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }', selector);
      if (!point) throw new Error(`nothing to press at ${selector}`);
      for (const type of ['mousePressed', 'mouseReleased']) await a.send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
    };
    const lessonSheet = async () => {
      await open('check/index.html#/lesson?sample=picked', '.newidea');
      await press('#go');
      await until(() => a.evaluate('return Boolean(document.querySelector("#kb g[data-m=\\"69\\"]"))'), 'the first question');
      await press('#kb g[data-m="69"]');
      await press('#go');
      await until(() => a.evaluate('return Boolean(document.querySelector("#sheet"))'), 'the answer sheet');
      await sleep(700);
      return a.evaluate(`
        const box = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; };
        const screen = document.querySelector('.screen');
        return {
          mode: document.documentElement.dataset.top,
          pad: getComputedStyle(document.querySelector('#app')).paddingTop,
          prompt: box(document.querySelector('.prompt'))[0],
          top: Math.round(screen.getBoundingClientRect().top),
          sheet: box(document.querySelector('#sheet')),
          button: box(document.querySelector('#sheet #go')),
          webkit: ${webkitBar},
        };`);
    };
    const lessonHome = await lessonSheet();

    const edge = await open('production/index.html#/edge', '[data-edge]');
    const scrolled = () => a.evaluate('window.scrollTo(0, 300); const el = document.elementFromPoint(201, 70); return { y: Math.round(window.scrollY), under: el === document.querySelector("#topbar") ? "bar" : el === document.querySelector("#app") ? "app" : el?.closest(".screen") ? "screen" : String(el?.tagName) }');
    const behindBar = await scrolled();
    await a.evaluate('window.scrollTo(0, 0)');
    await pick('cover');
    const cover = await top();
    const behindCover = await scrolled();
    await a.evaluate('window.scrollTo(0, 0)');
    await pick('40');
    await pick('bar');
    const wider = await top();
    await pick('0');
    const none = await top();
    await pick('40');
    await a.evaluate('location.hash = "#/credits"');
    await until(() => a.evaluate('return Boolean(document.querySelector(".credits"))'), 'Credits after the top edge check');
    const kept = await top();
    note(
      edge.webkit === '#topbar' && behindBar.y === 300 && behindBar.under === 'bar' && cover.mode === 'cover' && cover.bar === null && cover.strip === '86px' && cover.webkit === null && behindCover.under === 'app' &&
        wider.pad === '102px' && wider.bar?.[3] === 102 && none.pad === '62px' && none.bar?.[3] === 74 && none.webkit === '#topbar' && kept.mode === 'bar' && kept.pad === '102px',
      'the top edge check: scrolled, the bar hides what passes under the clock; Covered paints a strip WebKit\'s test does not find; a band of 40 moves the screen to 102 px and holds on the next screen; a band of 0 still leaves a 12 px bar for WebKit to find',
      [JSON.stringify(behindBar), JSON.stringify(cover), JSON.stringify(none), JSON.stringify(kept)],
    );

    // The frame: the page never scrolls, the screen scrolls in its own box, and keys and focus still scroll it.
    await a.evaluate('location.hash = "#/edge"');
    await until(() => a.evaluate('return Boolean(document.querySelector("[data-edge]"))'), 'the top edge check again');
    await pick('frame');
    await pick('24');
    const frame = await a.evaluate(`
      const screen = document.querySelector('.screen');
      window.scrollTo(0, 300);
      const page = Math.round(window.scrollY);
      screen.scrollTop = 300;
      const under = document.elementFromPoint(201, 70);
      return { page, box: Math.round(screen.getBoundingClientRect().top), scrolled: screen.scrollTop, tall: screen.scrollHeight > screen.clientHeight, doc: document.documentElement.scrollHeight, under: under === document.querySelector('#app') ? 'app' : under?.closest('.screen') ? 'screen' : String(under?.tagName), webkit: ${webkitBar} };`);
    await a.evaluate('document.querySelector(".screen").scrollTop = 0; document.querySelector(".screen").focus()');
    for (const type of ['keyDown', 'keyUp']) await a.send('Input.dispatchKeyEvent', { type, key: 'End', code: 'End', windowsVirtualKeyCode: 35 });
    await sleep(300);
    const byKey = await a.evaluate('return document.querySelector(".screen").scrollTop');
    await a.evaluate('document.querySelector("a.back").focus()');
    await sleep(100);
    const byFocus = await a.evaluate('return document.querySelector(".screen").scrollTop');
    await a.evaluate('document.querySelector(".screen").scrollTop = 400; location.hash = "#/sound"');
    await until(() => a.evaluate('return Boolean(document.querySelector("[data-sound]"))'), 'the sound check from the frame');
    const fresh = await a.evaluate('const screen = document.querySelector(".screen"); return { scrolled: screen.scrollTop, tall: screen.scrollHeight > screen.clientHeight + 400, focused: document.activeElement === screen, mode: document.documentElement.dataset.top }');
    note(
      frame.page === 0 && frame.box === 86 && frame.scrolled === 300 && frame.tall && frame.doc === 874 && frame.under === 'app' && frame.webkit === null && byKey > 300 && byFocus === 0 && fresh.scrolled === 0 && fresh.tall && fresh.focused && fresh.mode === 'frame',
      'the frame: the page never scrolls, the screen scrolls in a box that starts 86 px down so nothing passes above it, End scrolls the box and focus scrolls it back, and the next screen starts at its top with focus',
      [JSON.stringify(frame), `End: ${byKey}, focus on Back: ${byFocus}`, JSON.stringify(fresh)],
    );

    // The ruler hangs from the true top of the screen. On a phone a Home Screen app's top: 0
    // is below the clock, so the page is shorter than the screen by that much: 62 px here.
    const rulerRows = async () => {
      await a.evaluate('location.hash = "#/edge"');
      await until(() => a.evaluate('return Boolean(document.querySelector("[data-edge=ruler]"))'), 'the ruler button');
      return a.evaluate(`
        if (document.querySelector('.edgeruler').hidden) document.querySelector('[data-edge="ruler"]').click();
        const r = document.querySelector('.edgeruler');
        const box = r.getBoundingClientRect();
        const facts = Object.fromEntries([...document.querySelectorAll('.fact')].map((tile) => [tile.querySelector('small').textContent, tile.querySelector('b').textContent]));
        return { rows: [...r.children].map((li) => Math.round(li.getBoundingClientRect().top)), labels: [...r.children].map((li) => parseInt(li.textContent, 10)), right: box.right, width: box.width, z: getComputedStyle(r).zIndex, facts };`);
    };
    const tests = {};
    for (const mode of ['bar', 'frame', 'cover', 'off']) {
      await rulerRows();
      await pick(mode);
      tests[mode] = await a.evaluate(`return ${webkitBar}`);
    }
    const full = await rulerRows();
    await a.send('Emulation.setDeviceMetricsOverride', { ...phone, height: 812, screenWidth: 402, screenHeight: 874 });
    await sleep(100);
    const below = await rulerRows();
    await a.send('Emulation.setDeviceMetricsOverride', phone);
    note(
      full.rows.length === 18 && full.rows.every((y, i) => y === full.labels[i]) && below.rows.every((y, i) => y === below.labels[i] - 62) && below.facts['Page top on screen'] === '62 px' &&
        full.facts['Safe area at the top'] === '62 px' && full.facts['Fixed top: 0 box'] === '0 px' && full.facts['Viewport offset'] === '0 px' && full.right <= 201 && Number(full.z) > 9 &&
        same(tests, { bar: '#topbar', frame: null, cover: null, off: null }),
      'the ruler: each row says its distance from the screen\'s top, also when the page starts 62 px down; it keeps left of the point WebKit tests, so with it showing, WebKit\'s test finds the bar only in Bar',
      [JSON.stringify({ full: full.rows.slice(0, 4), below: below.rows.slice(0, 4), right: full.right, facts: below.facts }), JSON.stringify(tests)],
    );

    // A browser tab: the app leaves the top alone, as it did before.
    await a.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: asHomeScreen.identifier });
    const tab = await open('production/index.html#/credits', '.credits');
    const tabEdge = await open('production/index.html#/edge?top=frame&band=12', '[data-edge]');
    const lessonTab = await lessonSheet();
    note(
      lessonHome.mode === 'bar' && lessonHome.pad === '86px' && lessonHome.top === 86 && lessonHome.prompt >= 86 && lessonHome.webkit === '#topbar' &&
        lessonTab.mode === 'off' && lessonTab.top === 62 && same(lessonHome.sheet, lessonTab.sheet) && same(lessonHome.button, lessonTab.button),
      'the lesson as a Home Screen app: the screen starts below the bar at 86 px, WebKit\'s test finds the bar, and the answer sheet sits where it does in a browser tab',
      [JSON.stringify(lessonHome), JSON.stringify(lessonTab)],
    );
    note(tab.mode === 'off' && tab.pad === '62px' && tab.bar === null && tab.strip === null && tab.webkit === null && tabEdge.mode === 'frame' && tabEdge.pad === '74px', 'in a browser tab the screen starts at the safe area with no bar, and the check page opens in the state its address names', [JSON.stringify(tab), JSON.stringify(tabEdge)]);
    // Only a deploy preview has small links under the course's list. Anywhere else there is no row for them.
    const links = await open('production/index.html#/course', '.title60').then(() => a.evaluate('return { links: [...document.querySelectorAll(".footlink")].map((link) => link.textContent), row: Boolean(document.querySelector(".foot60")) }'));
    note(links.links.length === 0 && !links.row, 'the course has no small links under its list off a deploy preview', JSON.stringify(links));
    await a.send('Emulation.setSafeAreaInsetsOverride', { insets: {} });
    await a.send('Emulation.clearDeviceMetricsOverride');
  }

  // ---- sound ----
  // The sound check page in a real browser: every sound plays without an error, and the
  // rules that bring sound back are run against a real audio context made to misbehave.
  // What a context does on an iPhone after the app was in the background is not something
  // a desktop Chrome can show. These cases prove the rules do what they say when it happens.
  const tap = async (selector) => {
    const point = await a.evaluate('const el = document.querySelector(args); if (!el || el.hidden) return null; el.scrollIntoView({ block: "center" }); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }', selector);
    if (!point) throw new Error(`nothing to tap at ${selector}`);
    await a.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
    await a.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
  };
  const sound = () => a.evaluate('const s = window.ridgesongSound; return { facts: s.engine.facts(), log: s.engine.log(), buttons: [...document.querySelectorAll("[data-sound]")].map((el) => el.dataset.sound) }');
  const openSound = async () => {
    // A change of the word after the # alone is no page load, so each case starts from a blank page.
    await a.goto('about:blank');
    await a.goto(`${site.url}/check/index.html#sound`);
    await until(() => a.evaluate('return Boolean(window.ridgesongSound && document.querySelector("[data-sound]"))'), 'the sound check page');
    return a.evaluate('return window.ridgesongSound.ready');
  };
  /** Runs in the page before any sound: the first audio context made is handed to `spoil`, and every context is kept in `__contexts`. */
  const spoilFirst = (spoil) =>
    a.evaluate(`const Real = window.AudioContext; window.__contexts = []; window.AudioContext = class extends Real { constructor(options) { super(options); window.__contexts.push(this); if (window.__contexts.length === 1) { ${spoil} } } };`);

  const pianoIn = await openSound();
  const first = await sound();
  const SOUNDS = ['piano', 'piano-ring', 'right', 'five', 'wrong', 'fill', 'head-start', 'chip', 'stats', 'streak', 'week', 'card', 'slot', 'bar-full', 'reveal', 'climb', 'lanterns', 'question', 'beat'];
  note(pianoIn === true && first.facts.piano && first.facts.context === 'none' && same(first.buttons, [...SOUNDS, 'synth', 'stop', 'rebuild']), 'sound check page: the piano loads without a tap, no audio context exists before one, and there is a button for every picked sound', `buttons: ${first.buttons.join(', ')}`);
  for (const name of [...SOUNDS, 'synth']) {
    await tap(`[data-sound="${name}"]`);
    await sleep(40);
  }
  const clockAt = (await sound()).facts.clock;
  await sleep(300);
  const played = await sound();
  note(played.facts.context === 'running' && played.facts.clock > clockAt + 0.2 && played.facts.rebuilt === 0 && a.errors.length === 0, 'sound check page: every sound plays on one running context, whose clock moves, with no error and no rebuild', [`log: ${played.log.join(' | ')}`, ...a.errors]);
  await tap('[data-sound="stop"]');

  // A context that stays suspended whatever is asked of it.
  await openSound();
  await spoilFirst('this.suspend(); this.resume = () => new Promise(() => {});');
  await tap('[data-sound="right"]');
  await sleep(600);
  await tap('[data-sound="right"]');
  const waiting = await sound();
  await sleep(3600);
  const stuck = await sound();
  await tap('[data-sound="piano"]');
  await sleep(200);
  const back = await sound();
  const contexts = await a.evaluate('return window.__contexts.map((c) => c.state)');
  note(
    waiting.facts.rebuilt === 0 && stuck.facts.rebuilt === 0 && stuck.facts.status === 'blocked' && back.facts.context === 'running' && back.facts.rebuilt === 1 && back.facts.piano && same(contexts, ['closed', 'running']) && back.log.some((line) => /rebuild: still suspended 4\d\d\d ms after a tap/.test(line)),
    'a context still suspended 4 seconds after a tap is thrown away by the next tap and by nothing sooner, and that tap already plays on a new one, with the piano still loaded',
    `contexts: ${contexts.join(', ')}. log: ${back.log.join(' | ')}`,
  );

  // A context that says running while its clock stands still.
  await openSound();
  await spoilFirst('Object.defineProperty(this, "currentTime", { get: () => 1.5 });');
  await tap('[data-sound="right"]');
  await sleep(700);
  await tap('[data-sound="right"]');
  await sleep(300);
  const tooSoon = await sound();
  await sleep(400);
  await tap('[data-sound="right"]');
  await sleep(150);
  const frozen = await sound();
  const after = await a.evaluate('return window.__contexts.map((c) => c.state)');
  note(tooSoon.facts.rebuilt === 0 && frozen.facts.rebuilt === 1 && frozen.facts.context === 'running' && same(after, ['closed', 'running']) && frozen.log.some((line) => line.includes('the audio clock stood at 1.500')), 'a running context whose clock reads the same at two taps over 600 ms apart is rebuilt at the second, and that tap already plays on the new one', `log: ${frozen.log.slice(-4).join(' | ')}`);

  // The page goes to the background and comes back with its context stopped, as on a phone.
  await openSound();
  await spoilFirst('');
  await tap('[data-sound="right"]');
  await sleep(100);
  const other = await chrome.newTab('about:blank');
  await chrome.send('Target.activateTarget', { targetId: other.targetId });
  await until(() => a.evaluate('return document.visibilityState === "hidden"'), 'the sound page to be hidden');
  await a.evaluate('const c = window.__contexts[0]; await c.suspend(); c.resume = () => new Promise(() => {});');
  await chrome.send('Target.activateTarget', { targetId: a.targetId });
  await until(() => a.evaluate('return document.visibilityState === "visible"'), 'the sound page to be shown');
  await sleep(550);
  const returned = await sound();
  note(returned.facts.status === 'blocked' && returned.facts.rebuilt === 0 && returned.facts.context === 'suspended' && returned.log.some((line) => line.includes('page hidden')) && returned.log.some((line) => line.includes('resume, page back, while suspended')), 'back from the background with a stopped context: a resume is tried and nothing is rebuilt', `log: ${returned.log.slice(-6).join(' | ')}`);
  await a.evaluate('delete window.__contexts[0].resume');
  await tap('[data-sound="right"]');
  await sleep(200);
  const woken = await sound();
  note(woken.facts.context === 'running' && woken.facts.status === 'on' && woken.facts.rebuilt === 0, 'and one tap brings the same context back');
  await other.close();

  // The session type. Chrome has no audio session, so the page is given one that takes what it is told.
  await openSound();
  await a.evaluate('window.__session = { type: "auto" }; Object.defineProperty(navigator, "audioSession", { value: window.__session, configurable: true });');
  await spoilFirst('');
  await tap('[data-sound="right"]');
  await sleep(150);
  const asWeb = await a.evaluate('return { type: window.__session.type, pressed: [...document.querySelectorAll("[data-session]")].filter((el) => el.getAttribute("aria-pressed") === "true").map((el) => el.dataset.session), all: [...document.querySelectorAll("[data-session]")].map((el) => el.dataset.session), note: document.querySelector(".sessionnote").textContent }');
  const noteTop = await a.evaluate('return document.querySelector(".sounds").getBoundingClientRect().top + scrollY');
  await tap('[data-session="ambient"]');
  await sleep(100);
  const switched = await a.evaluate('return { type: window.__session.type, pressed: [...document.querySelectorAll("[data-session]")].filter((el) => el.getAttribute("aria-pressed") === "true").map((el) => el.dataset.session), note: document.querySelector(".sessionnote").textContent, states: window.__contexts.map((c) => c.state), top: document.querySelector(".sounds").getBoundingClientRect().top + scrollY }');
  await tap('[data-sound="right"]');
  await sleep(150);
  const onNew = await sound();
  const typeWhenMade = await a.evaluate('return { states: window.__contexts.map((c) => c.state), type: window.__session.type }');
  note(
    asWeb.type === 'playback' && same(asWeb.pressed, ['playback']) && same(asWeb.all, ['playback', 'ambient', 'transient', 'auto']) && switched.type === 'ambient' && same(switched.pressed, ['ambient']) && same(switched.states, ['closed']) && switched.top === noteTop && switched.note.includes('The session says ambient.') && same(typeWhenMade.states, ['closed', 'running']) && typeWhenMade.type === 'ambient' && onNew.facts.rebuilt === 1 && onNew.log.some((line) => line.includes('rebuild: the session type changed to ambient')) && onNew.log.some((line) => line.includes('session type ambient asked for, the session says ambient')),
    'the session type: a web page asks for playback, the switch on the sound check page asks for another at once, throws the context away, moves nothing below it, and the next sound plays on a new context under the new type',
    `before: ${asWeb.type}. After the switch: ${switched.type}, contexts ${typeWhenMade.states.join(', ')}. Note: "${switched.note}"`,
  );

  // Inside the app: the bridge object is on the window before the page's script runs, and the
  // app's bridge answers the page's calls. This one answers the sound player's as the app
  // would, says it holds no clip, and counts every live audio context the page makes.
  await a.goto('about:blank');
  const bridge = `
    window.Capacitor = { isNativePlatform: () => true };
    window.__session = { type: "auto" };
    Object.defineProperty(navigator, "audioSession", { value: window.__session, configurable: true });
    window.__live = 0;
    const Live = window.AudioContext;
    window.AudioContext = function (...args) { window.__live += 1; return new Live(...args); };
    window.__calls = [];
    const answer = (method) => {
      if (method === "clock") return { now: performance.now() / 1000 + 100 };
      if (method === "play") return { missing: true };
      if (method === "info") return { latency: 0.01, running: true, category: "Playback", mixes: true };
      if (method === "read") return { text: null };
      if (method === "keys") return { keys: [] };
      return {};
    };
    const promised = (names) => names.map((name) => ({ name, rtype: "promise" }));
    window.Capacitor.PluginHeaders = [
      // The app's bridge lists a native plugin's listener methods with its own, as the app does.
      { name: "RidgeAudio", methods: [...promised(["load", "note", "clip", "play", "hush", "info", "clock", "removeListener"]), { name: "addListener", rtype: "callback" }] },
      { name: "RidgeStore", methods: promised(["read", "write", "keys", "remove"]) },
      { name: "RidgeHaptics", methods: promised(["play", "stop"]) },
    ];
    window.Capacitor.nativeCallback = (plugin, method) => {
      window.__calls.push({ plugin, method });
      return "listener";
    };
    window.Capacitor.nativePromise = (plugin, method, options) => {
      window.__calls.push({ plugin, method, key: options && options.key, plays: options && options.plays, start: options && options.start, events: options && options.events });
      return new Promise((resolve) => setTimeout(() => resolve(answer(method)), 2));
    };`;
  const { identifier: bridgeScript } = await a.send('Page.addScriptToEvaluateOnNewDocument', { source: bridge });
  await a.goto(`${site.url}/production/index.html#sound`);
  await until(() => a.evaluate('return Boolean(document.querySelector("[data-sound]"))'), 'the sound check page with the app\'s bridge');
  await until(() => a.evaluate('return window.__calls.some((call) => call.method === "clip" && call.key === "right []")'), 'the right-answer cue handed to the app ahead of time');
  // The startup screen shows in the app, over whichever page it opens on, and takes the taps until it goes.
  await until(() => a.evaluate('return !document.querySelector(".intro")'), 'the startup screen to go');
  const opened = await a.evaluate('return { sounded: window.__calls.filter((call) => call.plugin === "RidgeAudio" && (["note", "play", "wake"].includes(call.method) || call.plays)).length, code: performance.getEntriesByType("resource").filter((one) => /assets\\/intro-/.test(one.name)).length, page: document.querySelector(".screen").dataset.screen }');
  note(opened.sounded === 0 && opened.code > 0 && opened.page === 'sound', "production build with the app's bridge object on the window: the startup screen shows and goes, and the app's player is asked to play nothing and never woken", JSON.stringify(opened));
  const sentAt = await a.evaluate('return performance.now() / 1000 + 100');
  await tap('[data-sound="right"]');
  await until(() => a.evaluate('return window.__calls.some((call) => call.method === "clip" && call.key === "right []" && call.plays)'), 'the right-answer cue played by the app');
  const inApp = await a.evaluate('return { type: window.__session.type, live: window.__live, calls: window.__calls.filter((call) => call.plugin === "RidgeAudio"), state: document.querySelector(".fact b").textContent }');
  // The page the app opens on has a ground, so the startup screen's line lands on it, and the phone is nudged once. Ended by a tap, it lands on nothing.
  const nudges = [];
  for (const ended of [false, true]) {
    await a.goto('about:blank');
    await a.goto(`${site.url}/production/index.html`);
    await until(() => a.evaluate('return Boolean(document.querySelector(".intro.begun"))'), 'the startup screen to begin');
    if (ended) await tap('.intro');
    await until(() => a.evaluate('return !document.querySelector(".intro")'), 'the startup screen to go');
    nudges.push(await a.evaluate('return window.__calls.filter((call) => call.plugin === "RidgeHaptics" && call.method === "play").map((call) => call.events.map((event) => event.t))'));
  }
  note(same(nudges, [[[0.32, 0.32]], []]), "production build with the app's bridge object on the window: the startup screen nudges the phone once, as its line lands, and not at all when a tap ends it", JSON.stringify(nudges));
  await a.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: bridgeScript });
  const methods = new Set(inApp.calls.map((call) => call.method));
  const appPlayed = inApp.calls.filter((call) => call.method === 'clip' && call.key === 'right []' && call.plays);
  note(
    inApp.type === 'auto' && inApp.live === 0 && ['clock', 'load', 'info', 'play', 'clip'].every((name) => methods.has(name)) && appPlayed.length === 1 && appPlayed[0].start > sentAt - 0.5 && appPlayed[0].start < sentAt + 1 && inApp.state.startsWith('the app plays'),
    'production build with the app\'s bridge object on the window: the app\'s player plays the sound, on the player\'s clock, and the page makes no audio context and never asks the session for a type',
    `session type ${inApp.type}, live contexts ${inApp.live}, calls ${[...methods].join(', ')}, context fact "${inApp.state}"`,
  );

  // An interruption that ends: the context says interrupted, a tap's resume leaves it suspended, and the engine resumes again by itself.
  await openSound();
  await spoilFirst('this.__state = null; Object.defineProperty(this, "state", { get: () => this.__state ?? Object.getOwnPropertyDescriptor(Real.prototype.__proto__, "state").get.call(this), configurable: true });');
  await tap('[data-sound="right"]');
  await sleep(150);
  // The phone takes the audio away. Nothing resumes it until asked twice, as on an iPhone.
  await a.evaluate('const c = window.__contexts[0]; await c.suspend(); c.__real = c.resume; c.__asked = 0; c.resume = () => { c.__asked += 1; if (c.__state === "interrupted") { c.__state = "suspended"; setTimeout(() => c.dispatchEvent(new Event("statechange")), 20); return new Promise(() => {}); } c.__state = null; return c.__real(); }; c.__state = "interrupted"; c.dispatchEvent(new Event("statechange"));');
  await sleep(550);
  const cut = await sound();
  // One finger down, held: no finger up, so no click and no second tap.
  const point = await a.evaluate('const el = document.querySelector("[data-sound=\\"right\\"]"); el.scrollIntoView({ block: "center" }); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }');
  await a.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
  await sleep(250);
  const held = await sound();
  const asked = await a.evaluate('return window.__contexts[0].__asked');
  await a.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
  await sleep(150);
  const lifted = await sound();
  note(
    cut.facts.status === 'blocked' && cut.facts.context === 'interrupted' && asked === 2 && held.facts.context === 'running' && held.facts.rebuilt === 0 && held.log.some((line) => line.includes('resume, the interruption ended, while suspended')) && lifted.facts.context === 'running' && lifted.facts.rebuilt === 0 && (await a.evaluate('return window.__contexts.length')) === 1,
    'an interrupted context that a tap\'s resume leaves suspended is resumed again at once: it runs while the finger is still down, on the same context, with no rebuild',
    `resumes asked for: ${asked}. log: ${held.log.slice(-5).join(' | ')}`,
  );

  // A phone that's slow to start sound, and a page with keys on it.
  const keyAt = async () => a.evaluate('const r = document.querySelector("#kb g[data-m=\\"65\\"]").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height * 0.9 }');
  const slowRun = async (startsIn, taps) => {
    await a.goto('about:blank');
    const { identifier } = await a.send('Page.addScriptToEvaluateOnNewDocument', { source: slowPhone(startsIn) });
    await a.goto(`${site.url}/check/index.html?seed=first-tune`);
    await until(() => a.evaluate('return Boolean(window.ridgesongSound && document.querySelector("#kb g"))'), 'the three keys');
    await a.evaluate('return window.ridgesongSound.ready');
    const point = await keyAt();
    const from = Date.now();
    for (const { at, hold } of taps) {
      await sleep(Math.max(0, at - (Date.now() - from)));
      await a.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
      await sleep(hold);
      await a.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
    }
    await sleep(taps.length === 1 ? startsIn + 250 : 250);
    const got = await a.evaluate('return { clicks: __clicks.map((at) => Math.round(at - __clicks[0])), heard: __heard.map((at) => Math.round(at - __clicks[0])), contexts: __contexts.length, rebuilt: ridgesongSound.engine.facts().rebuilt, log: ridgesongSound.engine.log() }');
    await a.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    return got;
  };
  const quiet = [];
  const spam = [];
  for (const startsIn of [500, 700, 800, 1000, 1500, 3000]) {
    const one = await slowRun(startsIn, [{ at: 0, hold: 80 }, { at: startsIn + 500, hold: 80 }]);
    const next = one.heard.find((at) => at >= (one.clicks[1] ?? Infinity));
    quiet.push({ startsIn, heard: one.heard, clicks: one.clicks, ok: one.contexts === 1 && one.rebuilt === 0 && one.heard[0] === next && next - one.clicks[1] < 150 && one.log.some((line) => / context running, \d+ ms after the tap/.test(line)) });
    const many = await slowRun(startsIn, Array.from({ length: Math.ceil(startsIn / 300) + 1 }, (_, i) => ({ at: i * 300, hold: 80 })));
    spam.push({ startsIn, heard: many.heard[0], ok: many.contexts === 1 && many.rebuilt === 0 && many.heard[0] < startsIn + 150 });
  }
  note(quiet.every(({ ok }) => ok), 'a phone that takes 500, 700, 800, 1000, 1500, or 3000 ms to start sound, tapped once: the late note is dropped, the one context is kept, and the next tap is heard at once', quiet.map(({ startsIn, clicks, heard }) => `${startsIn} ms: tapped at ${clicks.join(', ')}, heard at ${heard.join(', ') || 'no time'}`));
  note(spam.every(({ ok }) => ok), 'the same phones, tapped every 300 ms: the taps start nothing over, and sound comes as soon as the phone allows it', spam.map(({ startsIn, heard }) => `${startsIn} ms: heard at ${heard ?? 'no time'}`));
  const fast = await slowRun(0, [{ at: 0, hold: 80 }]);
  const heldLong = await slowRun(0, [{ at: 0, hold: 500 }]);
  const heldSlow = await slowRun(300, [{ at: 0, hold: 500 }]);
  note([fast, heldLong].every((run) => run.contexts === 1 && run.heard[0] < 150) && heldSlow.contexts === 1 && heldSlow.heard[0] < 450, 'a key held for 500 ms is heard as soon as a quick tap is, on the context its finger down made', `quick ${fast.heard[0]} ms, held ${heldLong.heard[0]} ms, held on a phone that takes 300 ms ${heldSlow.heard[0]} ms`);

  // The production build: the same page with no dev door, and the credits. The cases above left the first visit half played.
  await a.goto('about:blank');
  await a.goto(`${site.url}/check/index.html?seed=warmed-up`);
  await until(() => a.evaluate('return Boolean(document.querySelector("#start"))'), 'home');
  await a.goto('about:blank');
  await a.goto(`${site.url}/production/index.html#sound`);
  await until(() => a.evaluate('return Boolean(document.querySelector("[data-sound]"))'), 'the sound check page in the production build');
  await tap('[data-sound="reveal"]');
  await sleep(200);
  const shippedSound = await a.evaluate('return { door: typeof window.ridgesongSound, state: document.querySelector(".fact b").textContent, lines: document.querySelectorAll(".soundlog li").length, build: document.querySelector(".build").textContent }');
  note(shippedSound.door === 'undefined' && shippedSound.state === 'running' && shippedSound.lines >= 1 && /^Build \S+$/.test(shippedSound.build), 'production build: the sound check page plays and shows the log and the build, with no dev door on the page', `${shippedSound.build}, context ${shippedSound.state}, ${shippedSound.lines} log lines`);
  await tap('[data-sound="stop"]');
  await a.goto('about:blank');
  await a.goto(`${site.url}/production/index.html`);
  await started();
  await tap('#tab-you');
  await until(() => a.evaluate('return Boolean(document.querySelector("#gear"))'), 'the You page');
  await tap('#gear');
  await until(() => a.evaluate('return Boolean(document.querySelector(\'.foot99 a[href="#/credits"]\')) && !document.querySelector(".left62")'), 'Settings, with Credits at its foot');
  await tap('.foot99 a[href="#/credits"]');
  await until(() => a.evaluate('return Boolean(document.querySelector(".credits"))'), 'the Credits page');
  const credits = await a.evaluate('return { text: document.querySelector(".credits").textContent, links: [...document.querySelectorAll(".credits a")].map((el) => el.getAttribute("href")) }');
  const samples = await a.evaluate('return performance.getEntriesByType("resource").map((entry) => entry.name).filter((name) => name.endsWith(".mp3")).length');
  note(
    samples === 17 && ['Salamander Grand Piano V3', 'Alexander Holm', 'Creative Commons Attribution 3.0', 'cut to its first 6 seconds'].every((fact) => credits.text.includes(fact)) && credits.links.includes('https://archive.org/details/SalamanderGrandPianoV3') && credits.links.includes('https://creativecommons.org/licenses/by/3.0/'),
    'production build: the app that fetched the 17 piano samples links to Credits, which names the author, the title, the source, the license, and the changes',
    `${samples} samples fetched. Links: ${credits.links.join(', ')}`,
  );
  // Last, the whole of section 1 played through once, from a browser with nothing saved.
  await proveReading({ chrome, app: `${site.url}/check/index.html`, note });
  await proveIntro({ check: `${site.url}/check/index.html`, production: `${site.url}/production/index.html`, note });
  await proveJourney({ tab: a, production: `${site.url}/production/index.html`, note });
  note(a.errors.length === 0, 'no page threw an error', a.errors);
} finally {
  await chrome.close();
  await site.close();
  rmSync(out, { recursive: true, force: true });
}

const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length} of ${results.length} as expected`);
process.exit(failed.length ? 1 : 0);
