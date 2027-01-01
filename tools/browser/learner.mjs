/**
 * A learner for the checks: real taps on the app's own page, and the right or a wrong
 * answer to whatever question of a lesson is on the screen.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';
import { sleep, until } from './lib.mjs';

/** `answers.ts`, built so this machine's Node can run it. */
async function answers() {
  const out = mkdtempSync(path.join(tmpdir(), 'ridgesong-answers-'));
  process.on('exit', () => rmSync(out, { recursive: true, force: true }));
  await build({ configFile: false, logLevel: 'silent', build: { ssr: path.join(import.meta.dirname, 'answers.ts'), outDir: out, emptyOutDir: true, rollupOptions: { output: { entryFileNames: 'answers.mjs' } } } });
  return import(pathToFileURL(path.join(out, 'answers.mjs')).href);
}

export async function learner(tab) {
  const { asksOf, savedEvents, warmupAsks, tuneTitles, firstSection, secondSection } = await answers();
  const saved = () => tab.evaluate('const era = JSON.parse(localStorage.getItem("ridgesong.erase") ?? "null"); const key = era?.id ? `ridgesong.progress.generation.${era.id}.ridgesong.progress` : "ridgesong.progress"; return localStorage.getItem(key)');
  const spot = (selector) => until(() => tab.evaluate('const el = document.querySelector(args); if (!el || el.disabled || el.closest("[inert]") || document.querySelector(".came62")) return null; el.scrollIntoView({ block: "nearest" }); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }', selector), `${selector} to press`);
  const mouse = async (point) => {
    for (const type of ['mousePressed', 'mouseReleased']) await tab.send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
  };
  const press = async (selector) => mouse(await spot(selector));
  const has = (selector) => tab.evaluate('return Boolean(document.querySelector(args))', selector);
  const key = (name, type, autoRepeat = false) => tab.send('Input.dispatchKeyEvent', { type, key: name, code: name === ' ' ? 'Space' : name, windowsVirtualKeyCode: name === ' ' ? 32 : 13, autoRepeat, ...(type === 'keyDown' ? { text: name === ' ' ? ' ' : '\r' } : {}) });

  /** The question on the screen, or `null` off the lesson. */
  async function now() {
    const run = await tab.evaluate('return new URLSearchParams(location.hash.split("?")[1] ?? "").get("run")');
    const text = await saved();
    const heading = await tab.evaluate('return document.querySelector(".prompt")?.textContent ?? ""');
    // The warm-up's questions are in no run's list. Each has its own words, so the screen's say which it is.
    if (await tab.evaluate('return location.hash.startsWith("#/first?page=questions")')) return warmupAsks().find((ask) => ask.text === heading) ?? null;
    if (run === null) return null;
    // A run's list is saved as its first question shows, which can be a moment after the question is drawn.
    const asks = await until(async () => {
      try {
        return await asksOf(await saved(), run);
      } catch {
        return null;
      }
    }, `run ${run} to start`);
    const tries = new Map();
    for (const event of await savedEvents(text)) if (event.type === 'answer' && event.run.id === run) tries.set(event.questionId, event.correct);
    // The first not answered, and after those the first missed one. With its sheet up it is the last that was.
    // One that comes back may have other words than it had the first time.
    const reads = (ask) => ask.text === heading || ask.again === heading;
    const next = asks.find((ask) => !tries.has(ask.id)) ?? asks.find((ask) => tries.get(ask.id) === false && reads(ask)) ?? asks.at(-1);
    if (!next || !reads(next)) throw new Error(`the screen asks "${heading}", and the run is at "${next?.text}"`);
    return next;
  }
  /** The keys a learner plays for a step: what it wants, without the ones that are down already. */
  const left = (step) => step.want.filter((note) => !(step.given ?? []).includes(note));
  const keys = async (notes) => {
    for (const note of notes) await press(`#kb .hz[data-m="${note}"]`);
  };
  /** Which chord of a change the screen is at, from 0. */
  const at = async () => Math.max(0, await tab.evaluate('return [...document.querySelectorAll(".steps span, .one76")].findIndex((one) => one.classList.contains("now"))'));
  /** Answers the question on the screen, and stops at its sheet. Nothing is saved until the first answer, so the run has to have been started. */
  async function answer(right) {
    const ask = await now();
    const wrong = (step) => [60, 62, 64, 65, 67, 69, 71].filter((note) => !step.want.some((want) => want % 12 === note % 12)).slice(0, left(step).length);
    if (ask.form === 'keys') {
      for (const [i, step] of ask.steps.entries()) {
        await keys(right ? left(step) : wrong(step));
        await press('.go12 #go');
        if (!right) break;
        if (i < ask.steps.length - 1) await until(async () => (await at()) === i + 1 && (await has('.go12 #go:disabled')), 'the next chord');
      }
    } else if (ask.form === 'change') {
      // Each tile fills the next place with no number. A wrong answer misses the first of them.
      const open = ask.shown.flatMap((shown, place) => (shown === null ? [place] : []));
      for (const [i, place] of open.entries()) await press(right || i > 0 ? `.tile[data-a="${ask.answer[place]}"]` : `.tile:not([data-a="${ask.answer[place]}"])`);
      await press('.go12 #go');
    } else if (ask.form === 'chart') {
      // A chart that is read has one answer. One that is moved has a tile for each bar in order, and a wrong answer misses the first.
      for (const [i, want] of ask.answer.entries()) await press(right || i > 0 ? `.tile[data-a="${want}"]` : `.tile:not([data-a="${want}"])`);
      await press('.go12 #go');
    } else {
      await press(right ? `.tile[data-a="${ask.answer}"]` : `.tile:not([data-a="${ask.answer}"])`);
      await press('.go12 #go');
    }
    await until(() => has('#sheet'), 'the answer sheet');
    return ask;
  }
  /** Continue, on the sheet. A missed chord is played on the marked keys first. A change it was part of goes on to its end. */
  async function goOn(ask) {
    await sleep(600);
    if (await has('#sheet #go[aria-disabled="true"]')) {
      await keys(ask.steps[await at()].want);
      await sleep(400);
    }
    await press('#sheet #go');
    // A mastery test leaves a change at its first wrong chord.
    const test = await tab.evaluate('return location.hash.startsWith("#/test")');
    const change = ask.form === 'keys' && !test ? ask.steps.length : 1;
    // The next page has slid in, and the picture of this one is gone.
    await sleep(500);
    // A change answered right is over, and the question after it may be a change too.
    const same = (await tab.evaluate('return document.querySelector(".prompt")?.textContent ?? ""')) === ask.text;
    if (change > 1 && same) {
      for (let left = change; left > 0 && (await has('.steps .now, .one76.now')) && !(await has('#sheet')); left -= 1) {
        await keys(ask.steps[await at()].want);
        await press('.go12 #go');
        await sleep(900);
      }
      if (await has('#sheet')) {
        await sleep(600);
        await press('#sheet #go');
      }
    }
  }
  return { press, mouse, spot, has, key, now, answer, goOn, events: async () => savedEvents(await saved()), tunes: tuneTitles(), firstSection: firstSection(), secondSection: secondSection() };
}
