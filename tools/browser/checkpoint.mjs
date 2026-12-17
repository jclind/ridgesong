/**
 * The checkpoint played through in the app itself, with real taps: a try that fails, one
 * that passes, and what a reload, Back, a second tab, a held key, and a slow phone do to
 * each. The pages in `pages/checkpoint.ts` hold the cases that need a clock moved by hand.
 */
import { sleep, until } from './lib.mjs';
import { learner } from './learner.mjs';

/** `base` is the address of a build that holds the dev hook. */
export async function proveCheckpoint({ chrome, tab, base, note }) {
  const me = await learner(tab);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const hash = (at = tab) => at.evaluate('return location.hash');
  const text = (selector, at = tab) => at.evaluate('return document.querySelector(args)?.textContent ?? null', selector);
  const shown = (selector, at = tab) => until(() => at.evaluate('const el = document.querySelector(args); return Boolean(el && !el.closest("[inert]") && getComputedStyle(el).opacity !== "0")', selector), selector);
  /** How each try ended. An event is saved to a journal at once, and a moment later to the log this reads. */
  const ends = async () => {
    await sleep(400);
    return (await me.events()).filter((event) => event.type === 'end' && event.run.kind === 'checkpoint').map((event) => event.result);
  };
  const reload = async () => {
    const from = tab.events.length;
    await tab.send('Page.reload');
    await until(() => tab.events.slice(from).some((event) => event.method === 'Page.loadEventFired'), 'the reload');
    await until(() => tab.evaluate('return Boolean(document.querySelector(".screen")?.children.length)'), 'a screen');
    await sleep(300);
  };
  const open = async (state, at = '#/') => {
    await tab.goto('about:blank');
    await tab.goto(`${base}?seed=${state}${at}`);
    await until(() => tab.evaluate('return Boolean(document.querySelector(".screen")?.children.length)'), 'a screen');
    await sleep(800);
  };
  /** The question a seeded checkpoint is open on. */
  const openRun = async (state) => {
    await open(state);
    const { run } = (await me.events()).filter((event) => event.type === 'start').at(-1);
    await tab.evaluate('location.hash = args', `#/lesson?lesson=${run.lesson}&run=${encodeURIComponent(run.id)}&section=${run.section}`);
    await until(() => me.has('.foil60'), 'the question');
    await sleep(300);
  };
  const bar = () => tab.evaluate('return Math.round(Number.parseFloat(document.querySelector(".foil60").style.width))');
  const check = async (name, run) => {
    try {
      const wrong = (await run()).filter(([ok]) => !ok).map(([, what, got]) => `${what}: ${JSON.stringify(got)}`);
      note(wrong.length === 0, `the checkpoint: ${name}`, wrong.join('\n'));
    } catch (error) {
      note(false, `the checkpoint: ${name}`, `${error.message}, at ${await hash()}: ${await text('.screen')}`);
    }
  };
  await tab.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });

  await check('started from home it goes straight to question 1; three misses in a row end it on the third, and the climb comes at rest after a reload', async () => {
    await open('checkpoint-next');
    await me.press('#start');
    await until(() => me.has('.foil60'), 'question 1');
    const start = [await bar(), await me.has('.goal58c'), await me.has('.teach, .teachcard')];
    const sheets = [];
    const asked = [];
    for (let i = 0; i < 3; i += 1) {
      await sleep(500);
      const ask = await me.answer(false);
      asked.push(ask);
      sheets.push([await text('#sheet h2, #sheet b'), await bar(), (await ends()).join()]);
      if (i < 2) await me.goOn(ask);
    }
    const words = await text('#sheet');
    // Each miss is saved with what was given and how long it took: wrong keys, or a wrong tile.
    const misses = (await me.events()).filter((event) => event.type === 'answer' && event.run.kind === 'checkpoint');
    const given = misses.map((event, i) => {
      const ask = asked[i];
      const keys = event.given?.keys;
      const fits = ask?.form === 'keys'
        ? Array.isArray(keys) && keys.length === 1 && keys[0].length === ask.steps[0].want.length && !keys[0].every((midi) => ask.steps[0].want.includes(midi))
        : typeof event.given?.label === 'string' && event.given.label !== ask?.answer;
      return { fits, given: event.given, ms: event.ms, ok: fits && Number.isInteger(event.ms) && event.ms > 0 };
    });
    await sleep(600);
    await me.press('#sheet #go');
    await shown('#go');
    const climb = [await text('h1'), /^Work on/.test((await text('.sign58b')) ?? ''), (await hash()).startsWith('#/checkpoint-end?')];
    const saved = (await me.events()).length;
    await reload();
    const again = [await text('h1'), await me.has('.old58c'), (await me.events()).length === saved, await tab.evaluate('return !document.querySelector(".go12").inert')];
    return [
      [start.join() === '10,true,false', 'question 1', start],
      [sheets.map(([, width, ended]) => `${width} ${ended}`).join() === '10 ,10 ,10 failed', 'the three misses', sheets],
      [/Not quite, third miss/.test(words) && !/tomorrow|comes back|review/i.test(words), 'the third miss says', words],
      [given.length === 3 && given.every((one) => one.ok), 'each miss saved with what was given and how long it took', given],
      [climb.join() === "Let's go again,true,true", 'the climb', climb],
      [again.join() === "Let's go again,false,true,true", 'reloaded', again],
    ];
  });

  await check('Try again is a new try, a try reloaded partway goes on where it was, and Back from it is home', async () => {
    const before = await hash();
    await sleep(500);
    await me.press('#go');
    await until(() => me.has('.foil60'), 'the new try');
    await sleep(500);
    const first = await me.answer(true);
    await me.goOn(first);
    await sleep(700);
    const asked = await text('.prompt');
    const at = [await bar(), await hash()];
    await reload();
    const then = [await bar(), await hash()];
    const same = (await text('.prompt')) === asked;
    await tab.evaluate('history.back()');
    await sleep(600);
    const back = await hash();
    return [
      [!at[1].includes(before.match(/run=([^&]+)/)[1] + '&section') && at[1].includes('streak='), 'a new run that still owes the streak page', at[1]],
      [at[0] === 21 && then[0] === 21 && at[1] === then[1] && same, 'reloaded', [at, then]],
      [back === '#/', 'Back', back],
    ];
  });

  await check('a lesson and a try left partway: home says Resume, and it goes back to the question it was on', async () => {
    const found = [];
    for (const [state, answered] of [['lesson-3-open', 4], ['checkpoint-last', 9]]) {
      await open(state);
      const words = await text('#start');
      const { run } = (await me.events()).filter((event) => event.type === 'start').at(-1);
      await me.press('#start');
      await until(() => me.has('.foil60'), 'the question');
      await sleep(400);
      const back = (await hash()).includes(`run=${encodeURIComponent(run.id)}`);
      const ask = await me.now();
      const tried = (await me.events()).filter((event) => event.type === 'answer' && event.run.id === run.id);
      found.push([words, back, tried.length === answered && !tried.some((event) => event.questionId === ask.id)].join());
      if (state !== 'lesson-3-open') continue;
      // One more answer, and the X: home still says Resume, and the answer counts.
      await me.answer(true);
      await sleep(700);
      await me.goOn(ask);
      await sleep(600);
      await me.press('.ltop .round');
      await until(() => me.has('#start'), 'home');
      await sleep(600);
      const again = await text('#start');
      await me.press('#start');
      await until(() => me.has('.foil60'), 'the question again');
      found.push([again, (await hash()).includes(`run=${encodeURIComponent(run.id)}`), (await me.events()).filter((event) => event.type === 'answer' && event.run.id === run.id).length].join());
    }
    return [[same(found, ['Resume,true,true', 'Resume,true,5', 'Resume,true,true']), 'resumed', found]];
  });

  await check('a chord that is right for the key just played in gets no second try in a checkpoint', async () => {
    // Section 1 is all in one key. Section 2's checkpoint has a question in two, a chord built in C and then in G.
    await open('section-2-checkpoint-next');
    await me.press('#start');
    await until(() => me.has('.foil60'), 'question 1');
    // The run's start reaches the log a moment after question 1 shows.
    await sleep(500);
    // The question in two keys, with every one before it answered right. On its second chord, the chord in its first key is the one that was just played.
    let ask = await me.now();
    let slip;
    for (let i = 0; i < 9; i += 1) {
      slip = ask.form === 'keys' && ask.steps.length > 1 ? (ask.steps[1].slips ?? []).find((other) => other.key === ask.steps[0].key) : undefined;
      if (slip) break;
      await sleep(500);
      await me.goOn(await me.answer(true));
      await sleep(400);
      ask = await me.now();
    }
    if (!slip) return [[false, 'a question in two keys', ask.text]];
    await sleep(500);
    for (const note of ask.steps[0].want) await me.press(`#kb .hz[data-m="${note}"]`);
    await me.press('.go12 #go');
    await until(() => tab.evaluate('return Boolean(document.querySelectorAll(".one76")[1]?.classList.contains("now") && document.querySelector(".go12 #go")?.disabled)'), 'the second chord');
    await sleep(700);
    for (const note of slip.want) await me.press(`#kb .hz[data-m="${note}"]`);
    await me.press('.go12 #go');
    await until(() => me.has('#sheet'), 'the sheet');
    const marked = await tab.evaluate('return [document.querySelector(".sheet12 .shead b")?.textContent.trim().split(",")[0], Boolean(document.querySelector(".slip81")), Boolean(document.querySelector(".key72.look81"))]');
    return [[marked.join() === 'Not quite,false,false', 'the sheet', [ask.text, slip.line, marked]]];
  });

  await check('seven right and three missed: the bar fills on right answers alone, and one more was needed', async () => {
    await open('checkpoint-next');
    await me.press('#start');
    await until(() => me.has('.foil60'), 'question 1');
    const widths = [];
    for (const right of [true, false, true, true, true, false, true, true, true, false]) {
      await sleep(500);
      const ask = await me.answer(right);
      await sleep(900);
      widths.push(await bar());
      await me.goOn(ask);
    }
    await shown('#go');
    await sleep(300);
    const heading = await text('h1');
    const dots = await tab.evaluate('return [...document.querySelectorAll(".land58c circle")].filter((dot) => dot.getAttribute("fill") === "var(--ink)").length');
    await me.press('#home');
    await sleep(500);
    const page = await hash();
    await until(() => me.has('#ldgo'), 'the streak page');
    await sleep(4500);
    await me.press('#ldgo');
    await sleep(1500);
    const home = [await hash(), await tab.evaluate('return document.querySelectorAll(".ridge [data-m]").length'), await text('.card h2'), await text('#start')];
    return [
      [widths.join() === '21,21,33,44,55,55,66,78,89,89', 'the bar', widths],
      [heading === '1 more to the top' && dots === 7, 'the climb', [heading, dots]],
      [page.includes('page=streak'), 'the streak page on the way home', page],
      [home.join() === '#/,7,Checkpoint,Take the checkpoint', 'home', home],
    ];
  });

  await check('ten answers with two missed pass it: nothing comes back, the card plays its tune, and the songbook and the course have it', async () => {
    await open('checkpoint-next');
    await me.press('#start');
    await until(() => me.has('.foil60'), 'question 1');
    let full = 0;
    // One of the two misses is by ear, the third question, and one by sight, the sixth. Two by ear would end the try.
    for (const right of [true, true, false, true, true, false, true, true, true, true]) {
      await sleep(500);
      const ask = await me.answer(right);
      await sleep(900);
      full = await bar();
      await me.goOn(ask);
    }
    const saved = await ends();
    await until(() => me.has('.stage58c'), 'the lanterns');
    const under = await tab.evaluate('return document.querySelector(".songcard14")?.closest("[inert]") !== null');
    await until(async () => !(await me.has('.stage58c')), 'the card');
    await shown('#play');
    await me.press('#play');
    await until(() => me.has('.opt'), 'the names');
    await sleep(600);
    await me.press('.opt[data-name="2"]');
    await sleep(300);
    await me.press('.opt[data-name="1"]');
    await shown('#go');
    await sleep(600);
    const turned = [await text('h1'), await text('#go')];
    await me.press('#go');
    // The course's first card: a page about its mastery test, then the stats.
    await until(() => me.has('.told92 #ldgo, .told92 + .go12 #ldgo'), 'the page about the mastery test');
    const told = [await text('h1'), await text('.say92'), (await hash()).includes('page=test')];
    await sleep(2900);
    await me.press('#ldgo');
    await until(() => me.has('.stats'), 'the stats');
    const stats = await text('.stats');
    await sleep(2300);
    await me.press('#ldgo');
    await until(async () => (await hash()).includes('page=streak'), 'the streak page');
    await sleep(4500);
    await me.press('#ldgo');
    // Home moves on to section 2, whose ridge has no stop done yet.
    await shown('#start');
    const home = [await hash(), await tab.evaluate('return document.querySelectorAll(".ridge [data-m]").length'), await text('.card small')];
    await me.press('#tab-course');
    await sleep(400);
    const course = [await text('.row16.done b'), await me.has('#start')];
    await me.press('#tab-songbook');
    await sleep(400);
    const songbook = [await text('.count57c'), await text('.fly57c h2')];
    return [
      [full === 100 && saved.join() === 'passed', 'the pass', [full, saved]],
      [under, 'the card under the lanterns takes taps', under],
      [turned.join() === "That's the one,Keep your streak going", 'turned', turned],
      [/^Mastery test opens \w+day,Pass the test and this card turns gold\.,true$/.test(told.join()), 'the page about the mastery test', told],
      [stats.startsWith('8 of 108/10') || stats.includes('8/10'), 'the stats', stats],
      [home.join() === '#/,0,Lesson 1 of 8', 'home', home],
      [course.join() === 'Amazing Grace,true' && songbook.join() === '2 of 13 tunes,Amazing Grace', 'the course and the songbook', [course, songbook]],
    ];
  });

  await check('a tab closed on the last answer, or in the middle of the reveal, loses nothing: it opens on the card, silent, and after the name on the turned card', async () => {
    await openRun('checkpoint-last');
    await me.answer(true);
    const saved = await ends();
    await reload();
    const onCard = [await text('h1'), await me.has('.stage58c'), await me.has('#play')];
    await openRun('checkpoint-last');
    await me.answer(true);
    await sleep(700);
    await me.press('#sheet #go');
    await until(() => me.has('.stage58c'), 'the lanterns');
    await sleep(2500);
    await reload();
    const midway = [await text('h1'), await me.has('.stage58c'), await me.has('#play')];
    await sleep(400);
    await me.press('#play');
    await until(() => me.has('.opt'), 'the names');
    await sleep(600);
    await me.press('.opt[data-name="1"]');
    await sleep(150);
    await reload();
    const named = [await text('h1'), await me.has('.songcard14.turned'), await me.has('.opt'), await text('#go')];
    await tab.evaluate('location.hash = "#/songbook"');
    await sleep(600);
    const songbook = await text('.count57c');
    return [
      [saved.join() === 'passed', 'saved on the answer', saved],
      [onCard.join() === 'What tune did you climb?,false,true', 'closed on the answer', onCard],
      [midway.join() === 'What tune did you climb?,false,true', 'closed in the lanterns', midway],
      [named.join() === 'You knew it,true,false,Keep your streak going', 'closed after the name', named],
      [songbook === '2 of 13 tunes', 'the songbook', songbook],
    ];
  });

  await check('a wrong last answer with eight right still passes, and a third miss with seven right fails', async () => {
    await openRun('checkpoint-last');
    await me.answer(false);
    const passed = await ends();
    const sheet = await text('#sheet');
    await openRun('checkpoint-edge');
    await me.answer(false);
    const failed = await ends();
    await openRun('checkpoint-edge');
    await me.answer(true);
    const right = await ends();
    return [[passed.join() === 'passed' && !/third miss/.test(sheet), 'eight right and a miss', [passed, sheet]], [failed.join() === 'failed', 'two misses and a third', failed], [right.join() === 'passed', 'two misses and then right', right]];
  });

  await check('open in two tabs, the first answer ends it for both', async () => {
    await openRun('checkpoint-edge');
    const at = await tab.evaluate('return location.href');
    const other = await chrome.newTab(at);
    await other.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    const them = await learner(other);
    await until(() => them.has('.foil60'), 'the other tab');
    await sleep(500);
    await me.answer(true);
    await sleep(400);
    const ask = await them.answer(false);
    await sleep(700);
    const saved = await ends();
    const answers = (await me.events()).filter((event) => event.type === 'answer' && event.run.kind === 'checkpoint').length;
    await them.goOn(ask);
    await until(async () => (await hash(other)).startsWith('#/checkpoint-end'), 'the other tab to go on');
    const there = await until(() => text('h1', other), 'its heading');
    await other.close();
    return [[saved.join() === 'passed', 'the end', saved], [answers === 10, 'answers saved', answers], [there === 'What tune did you climb?', 'the other tab went to', there]];
  });

  await check('Enter held down on the last sheet goes no further than the climb', async () => {
    await openRun('checkpoint-edge');
    await me.answer(false);
    await sleep(700);
    await tab.evaluate('document.querySelector("#sheet #go").focus()');
    await me.key('Enter', 'keyDown');
    for (let i = 0; i < 60; i += 1) {
      await me.key('Enter', 'keyDown', true);
      await sleep(60);
    }
    const at = await hash();
    await me.key('Enter', 'keyUp');
    return [[at.startsWith('#/checkpoint-end'), 'it went to', at]];
  });

  await check('on a phone four times as slow, the climb and the lanterns end on time', async () => {
    await tab.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const timed = async (right, over) => {
      await openRun('checkpoint-edge');
      await me.answer(right);
      await sleep(900);
      await tab.evaluate(`
        window.__frames = [];
        let on = false;
        const look = (now) => {
          if (location.hash.startsWith('#/checkpoint-end')) window.__frames.push(now);
          on = true;
          if (window.__frames.length < 2000) requestAnimationFrame(look);
        };
        requestAnimationFrame(look);`);
      await me.press('#sheet #go');
      await until(async () => (await hash()).startsWith('#/checkpoint-end'), 'the end');
      const from = Date.now();
      await until(over, 'it to be over', 15_000);
      const took = Date.now() - from;
      const frames = await tab.evaluate('return window.__frames.length');
      return { took, rate: Math.round(frames / (took / 1000)) };
    };
    const climb = await timed(false, () => tab.evaluate('const go = document.querySelector(".climb58b .go12"); return Boolean(go && !go.inert)'));
    const lanterns = await timed(true, async () => !(await me.has('.stage58c')) && (await me.has('#play')));
    await tab.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const times = await tab.evaluate('return 1');
    return [[climb.took > 3600 && climb.took < 5100 && times === 1, 'the climb, in ms', climb], [lanterns.took > 5500 && lanterns.took < 9000, 'the lanterns, in ms', lanterns], [climb.rate >= 20 && lanterns.rate >= 20, 'frames a second', [climb, lanterns]]];
  });
  await tab.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  note(tab.errors.length === 0, 'the checkpoint: no page error', tab.errors.join('\n'));
  await tab.send('Emulation.clearDeviceMetricsOverride');
}
