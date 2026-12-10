/**
 * Two sections, in the app itself: home moving on from the first to the second, and what
 * the course, the songbook, and a lesson make of there being two. A check build has the
 * stand-in for section 2. A production build has section 1 alone.
 */
import { sleep, until } from './lib.mjs';
import { learner } from './learner.mjs';

/** `base` is the address of a build that holds the dev hook, and `production` of one that doesn't. */
export async function proveSections({ chrome, tab, base, production, note }) {
  const me = await learner(tab);
  const text = (selector, at = tab) => at.evaluate('return document.querySelector(args)?.textContent ?? null', selector);
  const hash = (at = tab) => at.evaluate('return location.hash');
  const screen = (at = tab) => until(() => at.evaluate('return Boolean(document.querySelector(".screen")?.children.length)'), 'a screen');
  const shown = (selector, at = tab, timeout) => until(() => at.evaluate('const el = document.querySelector(args); return Boolean(el && !el.closest("[inert]") && getComputedStyle(el).opacity !== "0")', selector), selector, timeout);
  const load = async (address, at = tab) => {
    await at.goto('about:blank');
    await at.goto(address);
    await screen(at);
  };
  const open = async (state, at = '#/') => {
    await load(`${base}?seed=${state}${at}`);
    await sleep(500);
  };
  const reload = async (at = tab) => {
    const from = at.events.length;
    await at.send('Page.reload');
    await until(() => at.events.slice(from).some((event) => event.method === 'Page.loadEventFired'), 'the reload');
    await screen(at);
    await sleep(300);
  };
  /** Home, as the checkpoint that passed section 1 leaves it. */
  const arrive = async (firstToday = true) => {
    await open('section-done', '#/credits');
    await tab.evaluate('window.ridgesongFinish("home", args)', firstToday);
    await until(() => me.has('.card.closing'), 'the move to begin');
  };
  const home = async (at = tab) => [await hash(at), await text('#course', at), await at.evaluate('return document.querySelectorAll(".ridge [data-m]").length'), await text('.card > small', at), await text('.card > h2', at), await at.evaluate('return Boolean(document.querySelector(".ridge .here")) && !document.querySelector(".pan, .closed") && !document.querySelector("#start").closest("[inert]")')].join();
  const SECOND = '#/,Key of G,0,Lesson 1 of 8,G is home,true';
  const check = async (name, run) => {
    try {
      const wrong = (await run()).filter(([ok]) => !ok).map(([, what, got]) => `${what}: ${JSON.stringify(got)}`);
      note(wrong.length === 0, `two sections: ${name}`, wrong.join('\n'));
    } catch (error) {
      note(false, `two sections: ${name}`, `${error.message}, at ${await hash()}: ${await text('.screen')}`);
    }
  };
  /** Notes every frame of the move: where each ridge is and how big, and when. */
  const watch = () => tab.evaluate(`
    window.__move = [];
    const box = (el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; };
    const look = (now) => {
      const pan = document.querySelector('.pan');
      if (pan) window.__move.push({ now, from: box(pan.querySelector('.from-ridge > path:nth-of-type(2)')), next: box(pan.querySelector('.next-ridge > path:nth-of-type(3)')), across: pan.getBoundingClientRect().width });
      if (!window.__stop) requestAnimationFrame(look);
    };
    window.__stop = false;
    requestAnimationFrame(look);`);
  const restBox = () => tab.evaluate('const r = document.querySelector("svg.ridge > path:nth-of-type(2)").getBoundingClientRect(); return [r.left, r.top, r.width, r.height]');
  const far = (a, b) => Math.max(...a.map((x, i) => Math.abs(x - b[i])));

  for (const [width, height] of [[390, 844], [375, 667]]) {
    await tab.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
    await check(`at ${width} by ${height} home inks section 1's last stop, pauses, and moves on, and neither ridge changes shape`, async () => {
      await arrive();
      const t0 = Date.now();
      const began = [await text('#course'), await text('.closed'), await tab.evaluate('return document.querySelectorAll(".ridge [data-m]").length')];
      const tall = await tab.evaluate('return document.querySelector(".card").getBoundingClientRect().height');
      await sleep(2900);
      const inked = await tab.evaluate('return document.querySelectorAll(".ridge [data-m]").length');
      const before = await restBox();
      await watch();
      await until(() => me.has('.pan'), 'the slide');
      const slid = Date.now() - t0;
      await shown('#start');
      const took = Date.now() - t0;
      await until(async () => !(await me.has('.closed')), 'it to be over');
      const [frames, after] = [await tab.evaluate('window.__stop = true; return window.__move'), await restBox()];
      const sizes = frames.map(({ from, next }) => Math.max(far(from.slice(1), before.slice(1)), far(next.slice(1), after.slice(1))));
      const lefts = frames.map(({ from }) => from[0]);
      const across = frames[0].across;
      return [
        [began.join() === 'Key of C,Section 1 doneThe key of C,8' && inked === 9, 'it began as', [began, inked]],
        [slid > 3400 && slid < 5200 && took > 6500 && took < 9500, 'the slide and the end, in ms', [slid, took]],
        [frames.length > 40 && Math.max(...sizes) < 0.05, 'the most a ridge changed size or height, in px', [frames.length, Math.max(...sizes)]],
        [far(frames[0].from, before) < 1 && far(frames.at(-1).next, after) < 1, 'the jump at either end, in px', [frames[0].from, before, frames.at(-1).next, after]],
        [lefts.every((x, i) => i === 0 || x <= lefts[i - 1] + 0.01) && lefts[0] - lefts.at(-1) > across, 'it slid', [lefts[0], lefts.at(-1)]],
        [(await home()) === SECOND, 'it ended as', await home()],
        [Math.abs((await tab.evaluate('return document.querySelector(".card").getBoundingClientRect().height')) - tall) < 0.5, 'the card changed height', tall],
      ];
    });
  }
  await tab.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });

  await check('a reload shows the end of it, and so does Back, another tab, and the app closed partway', async () => {
    await reload();
    await sleep(600);
    const again = [await home(), await me.has('.card.closing')];
    await arrive();
    await sleep(4600);
    await reload();
    const partway = await home();
    await arrive();
    await sleep(1000);
    const other = await chrome.newTab(await tab.evaluate('return location.href'));
    await screen(other);
    await sleep(400);
    const there = await home(other);
    await other.close();
    await me.press('#tab-course');
    await sleep(500);
    const course = await hash();
    await tab.evaluate('history.back()');
    await sleep(700);
    return [[again.join() === `${SECOND},false`, 'reloaded', again], [partway === SECOND, 'closed partway', partway], [there === SECOND, 'another tab', there], [course === '#/course', 'a tab tapped in the middle of it', course], [(await home()) === SECOND, 'Back', await home()]];
  });

  await check('a tap or a key skips to the end and presses nothing, whatever it has got to; the tap that led home skips nothing', async () => {
    const wrong = [];
    for (const [way, when] of [['tap', 200], ['tap', 1500], ['tap', 5200], ['Enter', 1500], [' ', 5200]]) {
      await arrive();
      const t0 = Date.now();
      // Where Start will be.
      const at = await tab.evaluate('const r = document.querySelector("#start").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }');
      await sleep(Math.max(0, when - (Date.now() - t0)));
      if (way === 'tap') await me.mouse(at);
      else {
        await tab.evaluate('document.activeElement?.blur?.(); document.querySelector(".screen").focus()');
        await me.key(way, 'keyDown');
        await me.key(way, 'keyUp');
      }
      await sleep(120);
      const now = await home();
      if (when < 400) wrong.push([now !== SECOND && (await hash()) === '#/', `a tap after ${when} ms`, now]);
      else wrong.push([now === SECOND, `${way} after ${when} ms`, now]);
    }
    await sleep(600);
    await me.press('#start');
    await until(async () => (await hash()).startsWith('#/lesson?'), 'the lesson');
    return wrong;
  });

  await check('with less motion asked for nothing slides: the stop inks, and then section 2 is there', async () => {
    await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await arrive();
    await watch();
    await sleep(2600);
    const held = [await text('#course'), await tab.evaluate('return document.querySelectorAll(".ridge [data-m]").length')];
    await shown('#start');
    const slid = await tab.evaluate('window.__stop = true; return window.__move.length');
    const end = await home();
    await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    return [[held.join() === 'Key of C,9' && slid === 0 && end === SECOND, 'it went', [held, slid, end]]];
  });

  await check('on a phone four times as slow it slides smoothly and ends on time', async () => {
    await tab.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await arrive();
    const t0 = Date.now();
    await watch();
    await shown('#start', tab, 15_000);
    const took = Date.now() - t0;
    const frames = await tab.evaluate('window.__stop = true; return window.__move.map(({ now }) => now)');
    await tab.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const gaps = frames.slice(1).map((now, i) => now - frames[i]).sort((a, b) => a - b);
    const rate = Math.round((1000 * gaps.length) / (frames.at(-1) - frames[0]));
    console.log(`       4 times as slow: ${rate} frames a second, the longest gap ${Math.round(gaps.at(-1))} ms, ${took} ms in all`);
    return [[rate >= 30 && gaps.at(-1) < 150, 'frames a second, and the longest gap in ms', [rate, gaps.at(-1)]], [took < 9500, 'in all, in ms', took]];
  });

  await check("the course has section 1 folded and done, section 2 open, and the rest being written; a lesson of section 1 can be played again and moves nothing", async () => {
    await open('section-done', '#/course');
    const rows = await tab.evaluate('return [...document.querySelectorAll(".list36 > li")].map((row) => row.className.split(" ").filter((name) => /done|open$|soon|label/.test(name)).join("+"))');
    const now = [await text('.row16.open .rowtext'), await text('#start')];
    await me.press('#section-c-row');
    await sleep(500);
    const list = await tab.evaluate('return [...document.querySelectorAll(".lessons36 a")].map((link) => link.textContent)');
    await me.press('.lessons36 li:nth-child(1) a');
    await until(async () => (await hash()).startsWith('#/lesson?'), 'the lesson');
    await sleep(500);
    const at = await hash();
    await me.press('.teach #go, #go');
    await until(() => me.has('.foil60'), 'question 1');
    for (let i = 0; i < 10; i += 1) {
      await sleep(400);
      await me.goOn(await me.answer(true));
    }
    await until(() => me.has('#ldgo'), 'the stats');
    await sleep(2500);
    await me.press('#ldgo');
    await sleep(1200);
    const after = [await home(), await me.has('.card.closing')];
    return [
      [rows.join() === `done,open,label57,${Array(10).fill('soon57').join()}`, 'the rows', rows],
      [now.join() === 'Key of GLesson 1 of 8,Start', 'the open row', now],
      [list.length === 8 && list[0] === '1The scale numbers', 'its lessons', list],
      [/lesson=scale-numbers/.test(at) && /section=c/.test(at), 'the lesson', at],
      [after.join() === `${SECOND},false`, 'home', after],
    ];
  });

  await check('a lesson in section 2 names its key, and Continue goes on with it', async () => {
    await open('section-2-partway', '#/course');
    const button = [await text('#start'), await text('.row16.open .rowtext')];
    await me.press('#start');
    await until(async () => (await hash()).startsWith('#/lesson?'), 'the lesson');
    await sleep(500);
    await me.press('.teach #go, #go');
    await until(() => me.has('.foil60'), 'question 1');
    const prompts = [];
    for (let i = 0; i < 4; i += 1) {
      await sleep(400);
      prompts.push(await text('.prompt'));
      await me.goOn(await me.answer(true));
    }
    return [[button.join() === 'Continue,Key of GLesson 4 of 8', 'the course', button], [prompts.every((line) => / (in|from|to) [CG]\b/.test(line)), 'the questions', prompts]];
  });

  await check('from section 1\'s last question to section 2\'s first lesson, every page in order', async () => {
    await open('checkpoint-last');
    const { run } = (await me.events()).filter((event) => event.type === 'start').at(-1);
    await tab.evaluate('location.hash = args', `#/lesson?lesson=${run.lesson}&run=${encodeURIComponent(run.id)}&section=${run.section}`);
    await until(() => me.has('.foil60'), 'the question');
    await sleep(400);
    await me.goOn(await me.answer(true));
    await until(() => me.has('.stage58c'), 'the lanterns');
    await until(async () => !(await me.has('.stage58c')), 'the card');
    await shown('#play');
    await me.press('#play');
    await until(() => me.has('.opt'), 'the names');
    await sleep(600);
    await me.press('.opt[data-name="1"]');
    await shown('#go');
    await sleep(600);
    await me.press('#go');
    await until(() => me.has('#ldgo'), 'the stats');
    await sleep(2500);
    await me.press('#ldgo');
    await until(async () => (await hash()).includes('page=streak'), 'the streak page');
    await sleep(4500);
    await me.press('#ldgo');
    await until(() => me.has('.card.closing'), 'the move to begin');
    await until(async () => !(await me.has('.closed')), 'it to be over', 15_000);
    const at = await home();
    await sleep(700);
    await me.press('#start');
    await until(async () => (await hash()).startsWith('#/lesson?'), 'the lesson');
    await sleep(600);
    const lesson = [await hash(), await text('.screen')];
    return [[at === SECOND, 'home', at], [/lesson=stand-in-home/.test(lesson[0]) && /G is home/.test(lesson[1]), 'the lesson', lesson]];
  });

  await check("section 2's checkpoint: lanterns on its own ridge, its own card and tune, and then home waits for section 3", async () => {
    await open('section-2-last');
    const { run } = (await me.events()).filter((event) => event.type === 'start').at(-1);
    await tab.evaluate('location.hash = "#/songbook"');
    await sleep(500);
    const down = [await text('.count57c'), await tab.evaluate('return [...document.querySelectorAll(".thumb57c")].slice(0, 4).map((slot) => slot.getAttribute("aria-label")).join("; ")')];
    await tab.evaluate('location.hash = args', `#/lesson?lesson=${run.lesson}&run=${encodeURIComponent(run.id)}&section=${run.section}`);
    await until(() => me.has('.foil60'), 'the question');
    await sleep(400);
    await me.goOn(await me.answer(true));
    await until(() => me.has('.stage58c'), 'the lanterns');
    const stops = await tab.evaluate('return document.querySelectorAll(".st58c").length');
    // How far the show's last picture of the ridge is from the card's own.
    await tab.evaluate(`
      const box = (selector) => { const r = document.querySelector(selector).getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; };
      const look = () => {
        if (!document.querySelector('.line58c')) return;
        const [show, card] = [box('.line58c'), box('.face.front .mini > path')];
        window.__off = Math.max(...show.map((x, i) => Math.abs(x - card[i])));
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);`);
    await until(async () => !(await me.has('.stage58c')), 'the card');
    await shown('#play');
    const off = await tab.evaluate('return window.__off');
    const card = [await text('.face.front .facetop'), await text('.newidea'), await tab.evaluate('return document.querySelectorAll(".face.front .st").length')];
    await me.press('#play');
    await until(() => me.has('.opt'), 'the names');
    await sleep(600);
    await me.press('.opt[data-name="0"]');
    await shown('#go');
    await sleep(600);
    const turned = [await text('.face.back h2'), await tab.evaluate('return document.querySelectorAll(".slots .in").length')];
    await me.press('#go');
    await until(() => me.has('#ldgo'), 'the stats');
    await sleep(2500);
    await me.press('#ldgo');
    await until(async () => (await hash()).includes('page=streak'), 'the streak page');
    await sleep(4500);
    await me.press('#ldgo');
    await sleep(4500);
    const then = [await text('#course'), await tab.evaluate('return document.querySelectorAll(".ridge [data-m]").length'), await text('.card small'), await me.has('.card.closing')];
    await me.press('#tab-course');
    await sleep(400);
    const course = [await tab.evaluate('return document.querySelectorAll(".row16.done").length'), await text('.next57b .num16'), await me.has('#start')];
    await me.press('#tab-songbook');
    await sleep(400);
    const songbook = [await text('.count57c'), await text('.fly57c h2')];
    return [
      [down[0] === '2 of 13 tunes' && /Section 2, face down, 7 of 8 lessons done; Section 3/.test(down[1]), 'the songbook before', down],
      [stops === 8 && card.join() === 'Key of G,Section 2,8', 'the lanterns and the card', [stops, card]],
      [off < 6, 'the lanterns land this far from the card, in px', off],
      [turned.join() === 'Come, Thou Fount,3', 'turned', turned],
      [then.join() === 'Key of G,8,Until section 3 is ready,false', 'home', then],
      [course.join() === '2,3,false', 'the course', course],
      [songbook.join() === '3 of 13 tunes,Come, Thou Fount', 'the songbook after', songbook],
    ];
  });

  await check('a production build ends at section 1, with the same saved progress', async () => {
    await open('section-done');
    await load(`${production}#/`);
    await sleep(500);
    const at = [await text('#course'), await text('.card small')];
    await tab.evaluate('location.hash = "#/course"');
    await sleep(500);
    const course = [await tab.evaluate('return document.querySelectorAll(".soon57").length'), await me.has('#start')];
    return [[at.join() === 'Key of C,Until section 2 is ready' && course.join() === '10,false', 'it says', [at, course]]];
  });

  note(tab.errors.length === 0, 'two sections: no page error', tab.errors.join('\n'));
  await tab.send('Emulation.clearDeviceMetricsOverride');
}
