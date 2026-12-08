/**
 * The checks that need a real browser: `npm run check:browser`.
 *
 * It builds the two pages in `pages/` against the app's own source, serves them on this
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
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'vite';
import { launchChrome, serve, sleep, until } from './lib.mjs';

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
await build({
  root: path.join(here, 'pages'),
  configFile: false,
  base: './',
  logLevel: 'silent',
  build: { outDir: out, emptyOutDir: true, target: 'es2022', rollupOptions: { input: { tabs: path.join(here, 'pages', 'tabs.html'), remount: path.join(here, 'pages', 'remount.html') } } },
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

  // ---- the dev hook on the built app ----
  const KEY = 'ridgesong.progress';
  await a.goto(`${site.url}/check/index.html`);
  await a.evaluate('localStorage.clear(); sessionStorage.clear()');
  // The page's load event comes before the entry has finished seeding. The wordmark shows once it has.
  const started = () => until(() => a.evaluate('return Boolean(document.querySelector("h1"))'), 'the app to start');
  await a.goto(`${site.url}/check/index.html?seed=lesson-3-done&days=2&keep=1`);
  await started();
  const seeded = await a.evaluate(`return { text: localStorage.getItem('${KEY}'), offset: Number(sessionStorage.getItem('ridgesong.dev.clockOffset')), search: location.search, shown: document.querySelector('h1')?.textContent, states: window.ridgesongDev?.states.length, ahead: window.ridgesongDev ? window.ridgesongDev.now() - Date.now() : null }`);
  const twoDays = 2 * 86_400_000;
  note(
    Boolean(seeded.text?.startsWith('rs1.')) && seeded.offset === twoDays && seeded.search === '?keep=1' && seeded.shown === 'Ridgesong' && seeded.states > 10 && Math.abs(seeded.ahead - twoDays) < 50,
    'check build: ?seed= and ?days= seed saved progress and move the date before the app starts, and leave the address without them',
    `stored text: ${seeded.text?.length ?? 0} characters. Address afterward: "${seeded.search}". ${seeded.states} states listed`,
  );
  await a.goto(`${site.url}/check/index.html?keep=1`);
  await started();
  const reloaded = await a.evaluate(`return { same: localStorage.getItem('${KEY}') === args, offset: Number(sessionStorage.getItem('ridgesong.dev.clockOffset')) }`, seeded.text);
  note(reloaded.same && reloaded.offset === twoDays, 'check build: a reload keeps the seeded progress and the moved date');
  await a.evaluate('localStorage.clear(); sessionStorage.clear(); localStorage.setItem(args, "kept")', KEY);
  await a.goto(`${site.url}/production/index.html?seed=fresh&days=2`);
  await started();
  const shipped = await a.evaluate(`return { text: localStorage.getItem('${KEY}'), offset: sessionStorage.getItem('ridgesong.dev.clockOffset'), search: location.search, hook: typeof window.ridgesongDev, shown: document.querySelector('h1')?.textContent }`);
  note(shipped.text === 'kept' && shipped.offset === null && shipped.hook === 'undefined' && shipped.shown === 'Ridgesong', 'production build: ?seed=fresh changes nothing, and there is no hook on the page', `saved progress still "${shipped.text}"`);
  await a.evaluate('localStorage.clear()');
  note(a.errors.length === 0, 'no page threw an error', a.errors);
} finally {
  await chrome.close();
  await site.close();
  rmSync(out, { recursive: true, force: true });
}

const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length} of ${results.length} as expected`);
process.exit(failed.length ? 1 : 0);
