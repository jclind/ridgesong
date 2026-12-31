/**
 * Two sections, in the app itself: home moving on from the first to the second, and what
 * the course, the songbook, and a lesson make of there being more than one. Every build has
 * the same sections.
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
  /** Opens a state in the lesson it left open. Home starts a lesson over, so this goes in by the lesson's own address. */
  const openLesson = async (state) => {
    await open(state);
    const { run } = (await me.events()).filter((event) => event.type === 'start').at(-1);
    await tab.evaluate('location.hash = args', `#/lesson?${new URLSearchParams({ lesson: run.lesson, run: run.id, section: run.section })}`);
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
  const SECOND = '#/,The key of G,0,Lesson 1 of 8,G by ear,true';
  const THIRD = '#/,The 6m chord,0,Lesson 1 of 8,The 6m chord,true';
  const check = async (name, run) => {
    try {
      const wrong = (await run()).filter(([ok]) => !ok).map(([, what, got]) => `${what}: ${JSON.stringify(got)}`);
      note(wrong.length === 0, `two sections: ${name}`, wrong.join('\n'));
    } catch (error) {
      note(false, `two sections: ${name}`, `${error.message}, at ${await hash()}: ${await text('.screen')}`);
    }
  };
  /** Notes every frame of the move: where each ridge's strands are, where the butter ends, and when, and what the streak and the flag and Start have got to. */
  const watch = () => tab.evaluate(`
    window.__move = [];
    window.__beats = {};
    const boxes = (el) => [...el.querySelectorAll('.strand')].map((strand) => { const r = strand.getBoundingClientRect(); return [r.left, r.top, r.bottom]; });
    const beat = (name, now) => { window.__beats[name] ??= now; };
    const look = (now) => {
      const pan = document.querySelector('.pan');
      if (pan) {
        beat('slide', now);
        const svg = pan.firstElementChild.getBoundingClientRect();
        const butter = svg.left + pan.querySelector('.sweep').width.baseVal.value * (svg.width / pan.firstElementChild.viewBox.baseVal.width);
        window.__move.push({ now, from: boxes(pan.querySelector('.from-ridge')), next: boxes(pan.querySelector('.next-ridge')), butter, land: svg.left, across: document.documentElement.clientWidth, streak: document.querySelector('#streak').textContent.trim() + (document.querySelector('#streak').classList.contains('on') ? ' on' : '') });
      } else if (window.__beats.slide && document.querySelector('.ridge .here')) beat('flag', now);
      const start = document.querySelector('#start');
      if (start && !start.closest('[inert]')) beat('start', now);
      if (document.querySelector('#streak .down15')) beat('keys', now);
      if (document.querySelector('#streak.on')) beat('lit', now);
      if (document.querySelector('#streak .roll15.on')) beat('rolled', now);
      if (document.querySelector('#start.idle57c')) beat('rest', now);
      if (!window.__stop) requestAnimationFrame(look);
    };
    window.__stop = false;
    requestAnimationFrame(look);`);
  const restBoxes = () => tab.evaluate('return [...document.querySelectorAll("svg.ridge .strand")].map((strand) => { const r = strand.getBoundingClientRect(); return [r.left, r.top, r.bottom]; })');
  const flat = (list) => list.flat();
  const far = (a, b) => (a.length === b.length ? Math.max(...a.map((x, i) => Math.abs(x - b[i]))) : Infinity);
  /** A ridge's shape wherever it stands: each strand's place beside the first one's, and its top and foot. */
  const shape = (strands) => strands.flatMap(([left, top, bottom]) => [left - strands[0][0], top, bottom]);
  const inkedStops = () => tab.evaluate(`return document.querySelectorAll('.ridge .stop .dot[fill="var(--ink)"]').length`);
  /** Where the butter ends on the screen, at rest. */
  const edge = () => tab.evaluate('const s = document.querySelector("svg.ridge"); const r = s.getBoundingClientRect(); return [r.left + s.querySelector(".sweep").width.baseVal.value * r.width / 390, s.querySelector(".here") ? r.left + s.querySelector(".here circle").cx.baseVal.value * r.width / 390 : null]');

  for (const [width, height] of [[390, 844], [375, 667]]) {
    await tab.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
    await check(`at ${width} by ${height} home inks section 1's last stop, pauses, and moves on, and neither ridge changes shape`, async () => {
      await arrive();
      const t0 = Date.now();
      const began = [await text('#course'), await text('.closed'), await inkedStops()];
      const tall = await tab.evaluate('return document.querySelector(".card").getBoundingClientRect().height');
      await sleep(1300);
      const inked = await inkedStops();
      const [before, [poured]] = [await restBoxes(), await edge()];
      await watch();
      const since = await tab.evaluate('return performance.now()') - (Date.now() - t0);
      await until(() => me.has('#start.idle57c'), 'it to be over', 15_000);
      // The frame that sees Start at rest comes up to 16 ms after this does, and the watch stops only once it has.
      await until(() => tab.evaluate('return window.__beats.rest !== undefined'), 'the frame that sees Start at rest');
      const [frames, beats, after, [arrived, flag]] = [await tab.evaluate('window.__stop = true; return window.__move'), await tab.evaluate('return window.__beats'), await restBoxes(), await edge()];
      const ms = (name) => Math.round(beats[name] - since);
      const sizes = frames.map(({ from, next }) => Math.max(far(shape(from), shape(before)), far(shape(next), shape(after))));
      const lefts = frames.map(({ from }) => from[0][0]);
      const across = frames[0].across;
      const flow = frames.map(({ butter, land }) => butter - land);
      const order = ['slide', 'flag', 'start', 'keys', 'lit', 'rolled', 'rest'];
      const last = frames.at(-1);
      console.log(`       ${order.map((name) => `${name} ${ms(name)}`).join(', ')}`);
      return [
        [began.join() === 'Three chords in C,Section 1 doneThree chords in C,7' && inked === 8, 'it began as', [began, inked]],
        [ms('slide') > 1600 && ms('start') > 5200 && ms('start') < 6300 && ms('rolled') < 7600, 'the slide, Start, and the streak, in ms', beats],
        [order.every((name, i) => i === 0 || beats[name] > beats[order[i - 1]]), 'the streak was not last', beats],
        [frames.every(({ streak }) => streak === '7') && (await text('#streak')).trim() === '8', 'the streak in the move, and after', [frames[0].streak, last.streak]],
        [Math.abs(frames[0].butter - poured) < 2 && Math.abs(last.butter - arrived) < 2 && Math.abs(arrived - flag) < 0.5, 'the butter set off, arrived, and the flag, in px', [frames[0].butter, poured, last.butter, arrived, flag]],
        [flow.every((x, i) => i === 0 || x >= flow[i - 1] - 0.01) && frames.every(({ butter }) => butter > 0 && butter < across), 'the butter ran back, or off the screen', [Math.min(...frames.map(({ butter }) => butter)), Math.max(...frames.map(({ butter }) => butter))]],
        [frames.length > 40 && Math.max(...sizes) < 0.05, 'the most a ridge changed size or height, in px', [frames.length, Math.max(...sizes)]],
        [far(flat(frames[0].from), flat(before)) < 1 && far(flat(last.next), flat(after)) < 1, 'the jump at either end, in px', [frames[0].from, before, last.next, after]],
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
    for (const [way, when] of [['tap', 200], ['tap', 1200], ['tap', 3600], ['Enter', 1200], [' ', 4800], ['edge', 6300]]) {
      await arrive();
      const t0 = Date.now();
      // Where Start will be.
      const at = await tab.evaluate('const r = document.querySelector("#start").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }');
      await sleep(Math.max(0, when - (Date.now() - t0)));
      if (way === 'tap') await me.mouse(at);
      else if (way === 'edge') await me.mouse({ x: 195, y: 150 });
      else {
        await tab.evaluate('document.activeElement?.blur?.(); document.querySelector(".screen").focus()');
        await me.key(way, 'keyDown');
        await me.key(way, 'keyUp');
      }
      await sleep(120);
      const now = await home();
      if (when > 400) wrong.push([await tab.evaluate('const s = document.querySelector("#streak"); return s.classList.contains("on") && s.textContent.trim() === "8"'), `the streak, ${way} after ${when} ms`, await text('#streak')]);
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
    await sleep(1300);
    const held = [await text('#course'), await inkedStops()];
    await shown('#start');
    const streak = [(await text('#streak')).trim(), await tab.evaluate('return document.querySelector(".here") !== null')];
    await until(() => me.has('#start.idle57c'), 'the streak');
    const slid = await tab.evaluate('window.__stop = true; return window.__move.length');
    const end = await home();
    streak.push((await text('#streak')).trim());
    await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    return [[held.join() === 'Three chords in C,8' && slid === 0 && end === SECOND && streak.join() === '7,true,8', 'it went', [held, slid, end, streak]]];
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

  await check("the course has section 1 folded and done, section 2 open, section 3 to come, and nothing that isn't written; a lesson of section 1 can be played again and moves nothing", async () => {
    await open('section-done', '#/course');
    const rows = await tab.evaluate('return [...document.querySelectorAll(".list36 > li")].map((row) => row.className.split(" ").filter((name) => /done|open$|soon|label/.test(name)).join("+"))');
    const now = [await text('.row16.open .rowtext'), await text('#start')];
    await me.press('#section-three-chords-row');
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
      [rows.join() === 'done,open,soon57', 'the rows', rows],
      [now.join() === 'The key of GLesson 1 of 8,Start', 'the open row', now],
      [list.length === 7 && list[0] === '1The 1 chord', 'its lessons', list],
      [/lesson=one-chord/.test(at) && /section=three-chords/.test(at), 'the lesson', at],
      [after.join() === `${SECOND},false`, 'home', after],
    ];
  });

  await check(`a lesson in section 2 names its key, and the course's button goes on with it`, async () => {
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
      // A question heard by ear has the key's numbers in its label too, after the key's name.
      const key = await tab.evaluate('const pill = document.querySelector(".key72"); return (pill?.querySelector(":scope > span:not(.keynums82)") ?? pill)?.textContent ?? ""');
      prompts.push(`${key}: ${await text('.prompt')}`);
      await me.goOn(await me.answer(true));
    }
    return [[button.join() === 'Keep going,The key of GLesson 4 of 8', 'the course', button], [prompts.every((line) => /^Key of [CG]: \S/.test(line)), 'the questions', prompts]];
  });

  await check('a change heard by ear: one chord left out, then four to name, each saved with what was picked', async () => {
    await openLesson('heard-change');
    await until(() => me.has('.change82'), 'the change');
    const places = () => tab.evaluate('return [...document.querySelectorAll(".slot82")].map((one) => (one.classList.contains("given") ? "given" : one.classList.contains("at") ? "at" : one.classList.contains("empty") ? "empty" : one.classList.contains("right") ? "right" : one.classList.contains("fix") ? "fix" : "held")).join()');
    const missing = await me.now();
    const first = await places();
    await me.goOn(await me.answer(true));
    // The next one sets its key first. Its label holds the key's numbers, and the line over the row says what is playing.
    await until(() => me.has('#key'), 'the four chords');
    const four = await me.now();
    await until(() => tab.evaluate('return document.querySelector(".change82")?.dataset.now === "key" && getComputedStyle(document.querySelector(".cap82")).visibility === "visible"'), 'the key to play');
    const label = [await text('#key .keynums82'), await text('.cap82'), await text('#again .wplay82'), await places()];
    // Then a dot sits over the place whose chord is sounding, and the button is a stop.
    await until(() => me.has('.head82.on'), 'the dot', 12_000);
    await sleep(300);
    const dot = await tab.evaluate(`
      const head = document.querySelector('.head82');
      const dot = head.getBoundingClientRect();
      const place = [...document.querySelectorAll('.slot82')][Number(head.style.getPropertyValue('--k'))].getBoundingClientRect();
      return [Math.abs(dot.left + dot.width / 2 - (place.left + place.width / 2)) < 1, dot.bottom < place.top, document.querySelector('#again').getAttribute('aria-label'), getComputedStyle(document.querySelector('.cap82')).visibility];`);
    await me.press('#again');
    await sleep(200);
    const stopped = await tab.evaluate('return [document.querySelector(".change82").dataset.now, document.querySelector("#again").getAttribute("aria-label"), Boolean(document.querySelector(".head82.on"))]');
    // A tap on a place moves the caret there, and a tile fills it.
    await me.press('.slot82[data-s="2"]');
    const moved = await places();
    await me.press('.slot82[data-s="0"]');
    await me.answer(false);
    await sleep(300);
    const marked = [await places(), await text('.was82 i'), await tab.evaluate('return [getComputedStyle(document.querySelector(".tiles82")).visibility, document.querySelector("#again").disabled, Boolean(document.querySelector("#sheet #hear"))]')];
    const saved = (await me.events()).filter((event) => event.type === 'answer').slice(-2).map((event) => [event.questionId === missing.id || event.questionId === four.id, event.correct, event.given]);
    const gap = missing.shown.indexOf(null);
    const picked = saved[1]?.[2]?.labels ?? [];
    return [
      [first === missing.shown.map((shown) => (shown === null ? 'at' : 'given')).join(), 'the places of the first', first],
      [label.join('|') === '1451|Setting the key|Play again|at,empty,empty,empty', 'while the key plays', label],
      [dot.join() === 'true,true,Stop,hidden', 'while a chord sounds', dot],
      [stopped.join() === 'rest,Play again,false', 'after Stop', stopped],
      [moved === 'empty,empty,at,empty', 'the caret', moved],
      [marked[0] === 'fix,right,right,right' && marked[1] === `You: ${picked[0]}` && marked[2].join() === 'hidden,true,true', 'the marks', marked],
      [saved.length === 2 && JSON.stringify(saved[0]) === JSON.stringify([true, true, { label: missing.answer[gap] }]), 'the missing chord, saved', saved[0]],
      [saved[1]?.[0] === true && saved[1]?.[1] === false && picked.length === 4 && picked[0] !== four.answer[0] && picked.slice(1).join() === four.answer.slice(1).join(), 'the four chords, saved', saved[1]],
    ];
  });

  await check('a chord chart: one bar to name, then every bar to write again in another key, each saved with what was picked', async () => {
    await openLesson('read-chart');
    await until(() => me.has('.chart84'), 'the chart');
    const drawn = () => tab.evaluate(`
      const given = [...document.querySelectorAll('.slot82.given')];
      const wells = [...document.querySelectorAll('.slot82:not(.given)')];
      return {
        names: given.map((one) => one.textContent).join(' '), asked: given.findIndex((one) => one.classList.contains('asked84')),
        wells: wells.map((one) => one.textContent + ':' + ['at', 'empty', 'right', 'fix'].filter((mark) => one.classList.contains(mark)).join('+')).join(' '),
        numbers: [...document.querySelectorAll('.num84')].map((one) => (getComputedStyle(one).visibility === 'visible' ? one.textContent : '-')).join(' '),
        under: [...document.querySelectorAll('.tile small')].map((one) => one.textContent).join(' '), was: document.querySelector('.was82 i')?.textContent ?? '', into: document.querySelector('.into84')?.textContent ?? '',
      };`);
    // One bar is ringed, with a place under it. No number shows, on the chart or under a tile, until Check.
    const read = await me.now();
    const first = await drawn();
    await me.answer(false);
    await sleep(300);
    const missed = await drawn();
    const others = read.numbers.filter((_, bar) => bar !== read.asked).join(' ');
    await me.goOn(read);
    // The next chart has a second row for the new key. A tap on a place moves the caret there.
    await until(() => me.has('.into84'), 'the chart to move');
    const move = await me.now();
    const second = await drawn();
    await me.press('.slot82[data-s="2"]');
    const moved = (await drawn()).wells;
    await me.press('.slot82[data-s="0"]');
    await me.answer(true);
    await sleep(300);
    const done = await drawn();
    const heard = await me.has('#sheet #hear');
    const saved = (await me.events()).filter((event) => event.type === 'answer').slice(-2).map((event) => [event.questionId, event.correct, event.given]);
    const picked = saved[0]?.[2]?.label;
    return [
      [first.names === read.bars.join(' ') && first.asked === read.asked && first.wells === '?:at+empty' && first.numbers === '- - -' && first.under === '', 'the chart to read', first],
      [missed.wells === `${read.answer[0]}:fix` && missed.was === `You: ${picked}` && missed.numbers === others && missed.under !== '', 'the bar, marked', missed],
      [second.names === move.bars.join(' ') && second.asked === -1 && second.into === `Key of ${move.into}` && second.wells === '?:at+empty ?:empty ?:empty ?:empty' && second.numbers === '- - - -', 'the chart to move', second],
      [moved === '?:empty ?:empty ?:at+empty ?:empty', 'the caret', moved],
      [done.wells === move.answer.map((name) => `${name}:right`).join(' ') && done.numbers === move.numbers.join(' ') && done.under.split(' ').length === (await tab.evaluate('return document.querySelectorAll(".tile").length')) && heard, 'every bar, marked', done],
      [saved.length === 2 && saved[0][0] === read.id && saved[0][1] === false && typeof picked === 'string' && picked !== read.answer[0], 'the bar, saved', saved[0]],
      [saved[1]?.[0] === move.id && saved[1]?.[1] === true && JSON.stringify(saved[1]?.[2]) === JSON.stringify({ labels: move.answer }), 'the moved chart, saved', saved[1]],
    ];
  });

  await check('the chord under a word of a tune, then a phrase whose ending is named, each saved with what was picked', async () => {
    await open('tune-and-home');
    await me.press('#start');
    // The lesson is at its start, so its teaching screen comes first.
    await until(async () => (await text('#go'))?.trim() === 'Got it', 'the teaching screen');
    await sleep(400);
    await me.press('#go');
    await until(() => me.has('.tune86'), 'the tune');
    const tune = await me.now();
    const words = () => tab.evaluate(`return {
      lines: [...document.querySelectorAll('.sung86 .ln86')].map((one) => one.textContent), asked: document.querySelector('.sung86 .ask86')?.textContent ?? '', ringed: document.querySelectorAll('.tune47 .ask47').length,
      stops: document.querySelectorAll('.tune47 .st').length, button: document.querySelector('#again')?.getAttribute('aria-label'), lit: document.querySelector('.sung86 .lit86')?.textContent ?? null,
    }`);
    // It plays as it arrives, each word lighting as it is sung, and its button stops it.
    await until(() => me.has('#again.playing'), 'the tune playing');
    await until(() => me.has('.sung86 .lit86'), 'a word lit');
    const playing = await words();
    await me.press('#again');
    const stopped = await words();
    await me.answer(false);
    await sleep(300);
    const missed = await tab.evaluate('return document.querySelector("#sheet")?.textContent ?? ""');
    await me.goOn(tune);
    // A phrase plays whole, with its last place open and the two endings as its tiles.
    await until(() => me.has('.change82'), 'the phrase');
    const ending = await me.now();
    const look = () => tab.evaluate(`return {
      places: [...document.querySelectorAll('.slot82')].map((one) => (one.classList.contains('given') ? 'given' : one.classList.contains('at') ? 'at' : one.classList.contains('right') ? 'right' : one.classList.contains('fix') ? 'fix' : 'held')).join(),
      tiles: [...document.querySelectorAll('.tile')].map((one) => one.dataset.a).join(),
    }`);
    const first = await look();
    await me.answer(true);
    await sleep(300);
    const done = await look();
    const saved = (await me.events()).filter((event) => event.type === 'answer').slice(-2).map((event) => [event.questionId, event.correct, event.given]);
    const picked = saved[0]?.[2]?.label;
    const said = (tune.words[tune.stop] ?? '').replace(/^-/, '');
    // The words as they are sung, a line of them to a row: a part of a word joins the part before it.
    const starts = tune.lines ?? [0];
    const sung = starts.map((from, index) => tune.words.slice(from, starts[index + 1]).filter((word) => word !== '').reduce((line, word) => (word.startsWith('-') ? line + word.slice(1) : `${line} ${word}`.trim()), '')).join(' / ');
    const last = ending.answer.at(-1);
    return [
      [playing.lines.join(' / ') === sung && playing.asked === said && playing.ringed === 1 && playing.stops === tune.words.length, 'the words', playing],
      [playing.button === 'Stop' && playing.lit !== null && stopped.button === 'Play again' && stopped.lit === null, 'the button', [playing, stopped]],
      [missed.includes(`is the ${tune.answer} chord.`) && saved[0]?.[0] === tune.id && saved[0]?.[1] === false && typeof picked === 'string' && picked !== tune.answer, 'the tune, saved', [missed, saved[0]]],
      [ending.shown.slice(0, 3).every((shown) => shown !== null) && ending.shown[3] === null && first.places === 'given,given,given,at' && first.tiles === '1,6m' && ['1', '6m'].includes(last), 'the phrase', [ending.shown, first]],
      [done.places === 'given,given,given,right', 'the ending, marked', done],
      [saved[1]?.[0] === ending.id && saved[1]?.[1] === true && JSON.stringify(saved[1]?.[2]) === JSON.stringify({ label: last }), 'the ending, saved', saved[1]],
    ];
  });

  await check('which ending is home: each ending can be tried, either pick stands, and it is saved as right with what was picked', async () => {
    await open('which-is-home');
    await me.press('#start');
    // The lesson is at its start, so its teaching screen comes first.
    await until(async () => (await text('#go'))?.trim() === 'Got it', 'the teaching screen');
    await sleep(400);
    await me.press('#go');
    await until(() => me.has('.home85'), 'the phrase');
    const home = await me.now();
    const row = () => tab.evaluate(`
      const places = [...document.querySelectorAll('.home85 .slot82')];
      const last = places.at(-1);
      return {
        given: places.filter((one) => one.classList.contains('given')).map((one) => one.textContent).join(' '), last: last.textContent + ':' + ['at', 'empty', 'right', 'fix'].filter((mark) => last.classList.contains(mark)).join('+'),
        tiles: [...document.querySelectorAll('.pair85 .tile')].map((one) => one.dataset.a + ':' + ['right', 'fix', 'wrong', 'dim'].filter((mark) => one.classList.contains(mark)).join('+')).join(' '), check: document.querySelector('.go12 #go')?.disabled,
      };`);
    const first = await row();
    // The ending the course once marked wrong is the one picked.
    const other = home.choices.map(({ value }) => value).find((value) => value !== home.answer);
    await me.press(`.pair85 .tile[data-a="${other}"]`);
    await until(() => me.has('.home85 .head82.on'), 'the phrase playing');
    await me.press('.go12 #go');
    await until(() => me.has('#sheet'), 'the sheet');
    await sleep(300);
    const done = await row();
    const sheet = await tab.evaluate('return [document.querySelector(".sheet12 .shead b")?.textContent.trim() ?? "", document.querySelector("#sheet")?.textContent ?? ""]');
    const saved = (await me.events()).filter((event) => event.type === 'answer').at(-1);
    return [
      [first.given === home.numbers.join(' ') && first.last === '?:at+empty' && first.check === true, 'the phrase', first],
      [done.last === `${other}:right` && done.tiles === home.choices.map(({ value }) => `${value}:${value === other ? 'right' : 'dim'}`).join(' '), 'the pick stands', done],
      [!/Not quite/.test(sheet[0]) && sheet[1].includes('Either can be home.'), 'the sheet', sheet],
      [saved?.questionId === home.id && saved?.correct === true && JSON.stringify(saved?.given) === JSON.stringify({ label: other }), 'saved', saved],
    ];
  });

  await check('a question in two keys: its two tabs, the letters that fly up to one, and the slide to the other', async () => {
    await open('two-keys');
    await me.press('#start');
    // The lesson is at its start, so its teaching screen comes first, and its first question is the one in two keys.
    await until(async () => (await text('#go'))?.trim() === 'Got it', 'the teaching screen');
    await sleep(400);
    await me.press('#go');
    await until(() => me.has('#two76'), 'the tabs');
    await sleep(600);
    const look = () => tab.evaluate('return [document.querySelector(".key72").textContent, ...[...document.querySelectorAll(".one76")].map((one) => one.textContent + (one.classList.contains("now") ? "*" : "")), Math.round((document.querySelector(".strip76 i").getBoundingClientRect().left - document.querySelector("#two76").getBoundingClientRect().left) / document.querySelector(".one76").offsetWidth)].join()');
    const ask = await me.now();
    const letters = ask.steps.map((step) => /is (.*)\.$/.exec(step.right)[1].replaceAll(', ', ''));
    const names = ask.steps.map((step) => /^In (\S+) the (\S+) chord/.exec(step.right)).map(([, key, chord]) => `${chord} in ${key}`);
    const before = await look();
    await tab.evaluate('window.ran = []; document.addEventListener("animationstart", (event) => window.ran.push(event.animationName))');
    await me.answer(true);
    await sleep(700);
    const after = await look();
    const ran = await tab.evaluate('return [window.ran.filter((name) => name === "fly76").length, window.ran.includes("tab76")].join()');
    return [
      [before === `Key of C,${names[0]}*,${names[1]},0` && /^\d in C,\d in G$/.test(names.join()), 'before', before],
      [after === `Key of G,${names[0]}${letters[0]},${names[1]}${letters[1]}*,1`, 'after', after],
      [ran === '6,true', 'what moved', ran],
    ];
  });

  await check('a chord that is right for the key just played in: the key is pointed out, nothing is marked or saved, and the same chord again is marked', async () => {
    await open('two-keys');
    await me.press('#start');
    // The lesson is at its start, so its teaching screen comes first, and its first question is the one in two keys.
    await until(async () => (await text('#go'))?.trim() === 'Got it', 'the teaching screen');
    await sleep(400);
    await me.press('#go');
    await until(() => me.has('#two76'), 'the tabs');
    await sleep(600);
    const ask = await me.now();
    const keys = async (notes) => {
      for (const note of notes) await me.press(`#kb .hz[data-m="${note}"]`);
      await me.press('.go12 #go');
    };
    const answers = async () => (await me.events()).filter((event) => event.type === 'answer').length;
    // The first tab is in C. The chord in C on the second tab, in G, is the one that was just played.
    const slip = (ask.steps[1].slips ?? []).find((other) => other.key === ask.steps[0].key);
    if (!slip) return [[false, 'the chord in the key before', ask.steps[1]]];
    await keys(ask.steps[0].want);
    await until(() => tab.evaluate('return Boolean(document.querySelectorAll(".one76")[1]?.classList.contains("now") && document.querySelector(".go12 #go")?.disabled)'), 'the second tab');
    await sleep(700);
    const before = await answers();
    await keys(slip.want);
    await sleep(500);
    const nudged = await tab.evaluate('return [Boolean(document.querySelector("#sheet")), Boolean(document.querySelector(".key72.look81")), document.querySelector(".slip81")?.textContent ?? null, document.querySelectorAll("#kb .on").length, document.querySelector(".go12 #go").disabled]');
    const kept = await answers();
    await keys(slip.want);
    await until(() => me.has('#sheet'), 'the sheet');
    const marked = await tab.evaluate('return [document.querySelector(".sheet12 .shead b")?.textContent.trim(), Boolean(document.querySelector(".slip81")), Boolean(document.querySelector(".key72.look81"))]');
    return [
      [nudged.join('|') === `false|true|${slip.line}|0|true` && /^That's the \d chord in C\. This one is in G\.$/.test(slip.line), 'after the first', nudged],
      [kept === before, 'answers saved by then', [before, kept]],
      [marked.join() === 'Not quite,false,false', 'after the second', marked],
    ];
  });

  await check('a chord that is right for a key the learner has not just been in is a miss like any other', async () => {
    // Section 2's second lesson builds chords in G, and nothing in it or before it in the section is played in C.
    await open('section-2-lesson-2');
    await me.press('#start');
    await until(async () => (await text('#go'))?.trim() === 'Got it', 'the teaching screen');
    await sleep(400);
    await me.press('#go');
    await until(() => me.has('.foil60'), 'question 1');
    await sleep(600);
    // The first chord to build. The same number's chord in C, played here, says nothing about which key the learner read.
    let ask = await me.now();
    let other;
    for (let i = 0; i < 9; i += 1) {
      other = ask.form === 'keys' && ask.steps.length === 1 && ask.steps[0].want.length === 3 ? (ask.steps[0].slips ?? []).find((slip) => slip.key === 'C') : undefined;
      if (other) break;
      await me.goOn(await me.answer(true));
      await sleep(500);
      ask = await me.now();
    }
    if (!other) return [[false, 'a chord to build in G', ask.text]];
    for (const note of other.want) await me.press(`#kb .hz[data-m="${note}"]`);
    await me.press('.go12 #go');
    await until(() => me.has('#sheet'), 'the sheet');
    const marked = await tab.evaluate('return [document.querySelector(".sheet12 .shead b")?.textContent.trim(), Boolean(document.querySelector(".slip81")), Boolean(document.querySelector(".key72.look81"))]');
    return [[ask.key === 'G' && marked.join() === 'Not quite,false,false', 'the sheet', [ask.key, ask.text, marked]]];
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
    // The course's first card: the page about its mastery test, then the stats, then the streak.
    await until(async () => (await hash()).includes('page=test') && (await me.has('#ldgo')), 'the page about the mastery test');
    const told = await text('h1');
    await sleep(2900);
    await me.press('#ldgo');
    await until(() => me.has('.rows95'), 'the stats');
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
    return [[/^Mastery test opens \w+day$/.test(told), 'the page about the mastery test', told], [at === SECOND, 'home', at], [/lesson=hear-g/.test(lesson[0]) && /G by ear/.test(lesson[1]), 'the lesson', lesson]];
  });

  await check("section 2's checkpoint: lanterns on its own ridge, its own card and tune, and then home moves on to section 3", async () => {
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
    // Home moves on once more, to section 3.
    await until(() => me.has('.card.closing'), 'the move to begin');
    await until(async () => !(await me.has('.closed')), 'it to be over', 15_000);
    await sleep(700);
    const then = await home();
    await me.press('#tab-course');
    await sleep(400);
    const course = [await tab.evaluate('return document.querySelectorAll(".row16.done").length'), await text('.row16.open .rowtext'), await me.has('#start')];
    await me.press('#tab-songbook');
    await sleep(400);
    const songbook = [await text('.count57c'), await text('.fly57c h2')];
    return [
      [down[0] === '2 of 5 tunes' && /Theory section 2, face down, 7 of 8 lessons done; Theory section 3/.test(down[1]), 'the songbook before', down],
      [stops === 8 && card.join() === 'Key of G,Section 2,8', 'the lanterns and the card', [stops, card]],
      [off < 6, 'the lanterns land this far from the card, in px', off],
      [turned.join() === 'Ode to Joy,3', 'turned', turned],
      [then === THIRD, 'home', then],
      [course.join() === '2,The 6m chordLesson 1 of 8,true', 'the course', course],
      [songbook.join() === '3 of 5 tunes,Ode to Joy', 'the songbook after', songbook],
    ];
  });

  await check('with every section done, home says so over the review, and the course ends at the last of them', async () => {
    await open('section-3-done');
    const at = [await text('.card small'), await text('.card h2'), await tab.evaluate('return document.querySelectorAll(".dots69 i").length')];
    await tab.evaluate('location.hash = "#/course"');
    await sleep(500);
    const rows = await tab.evaluate('return document.querySelectorAll(".list16 > li").length');
    return [[at.join() === 'All 3 sections done,Review,3' && rows === 3, 'the end', [at, rows]]];
  });

  await check('a production build has the same sections, and opens the same saved progress on section 2', async () => {
    await open('section-done');
    await load(`${production}#/`);
    await sleep(500);
    const at = [await text('#course'), await text('.card small'), await text('.card h2')];
    await tab.evaluate('location.hash = "#/course"');
    await sleep(500);
    const course = [await tab.evaluate('return document.querySelectorAll(".soon57").length'), await me.has('#start')];
    return [[at.join() === 'The key of G,Lesson 1 of 8,G by ear' && course.join() === '1,true', 'it says', [at, course]]];
  });

  note(tab.errors.length === 0, 'two sections: no page error', tab.errors.join('\n'));
  await tab.send('Emulation.clearDeviceMetricsOverride');
}
