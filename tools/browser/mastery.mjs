/**
 * The mastery test played through in the app itself, with real taps: a try that fails and
 * its practice lesson, one that passes, and what a reload, Back, a second tab, a held key,
 * and a slow phone do to each. The pages in `pages/mastery.ts` hold the cases that need a
 * clock moved by hand.
 */
import { sleep, until } from './lib.mjs';
import { learner } from './learner.mjs';

/** `base` is the address of a build that holds the dev hook. */
export async function proveMastery({ chrome, tab, base, note }) {
  const me = await learner(tab);
  const hash = (at = tab) => at.evaluate('return location.hash');
  const text = (selector, at = tab) => at.evaluate('return document.querySelector(args)?.textContent ?? null', selector);
  const shown = (selector, at = tab) => until(() => at.evaluate('const el = document.querySelector(args); return Boolean(el && !el.closest("[inert]") && getComputedStyle(el).opacity !== "0")', selector), selector);
  /** Everything saved. An event is saved to a journal at once, and a moment later to the log this reads. */
  const saved = async (type, kind) => {
    await sleep(400);
    return (await me.events()).filter((event) => event.type === type && event.run.kind === kind);
  };
  const ends = async () => (await saved('end', 'test')).map((event) => event.result).join();
  const settled = () => until(() => tab.evaluate('return Boolean(document.querySelector(".screen")?.children.length)'), 'a screen');
  const reload = async () => {
    const from = tab.events.length;
    await tab.send('Page.reload');
    await until(() => tab.events.slice(from).some((event) => event.method === 'Page.loadEventFired'), 'the reload');
    await settled();
    await sleep(400);
  };
  const open = async (state, at = '#/') => {
    await tab.goto('about:blank');
    await tab.goto(`${base}?seed=${state}${at}`);
    await settled();
    await sleep(800);
  };
  const go = async (address) => {
    await tab.evaluate('location.hash = args', address);
    await sleep(700);
  };
  /** The question a seeded test is open on. */
  const openRun = async (state) => {
    await open(state);
    const { run } = (await me.events()).filter((event) => event.type === 'start').at(-1);
    await go(`#/test?section=${run.section}&run=${encodeURIComponent(run.id)}`);
    await until(() => me.has('.foil60'), 'the question');
    return run;
  };
  const section = async () => (await me.events()).filter((event) => event.type === 'end' && event.run.kind === 'checkpoint').at(-1).run.section;
  const startFromCard = async () => {
    await shown('#way');
    await me.press('#way');
    await shown('#start');
    await sleep(600);
    await me.press('#start');
    await until(() => me.has('.foil60'), 'question 1');
    await sleep(500);
  };
  const play = async (marks) => {
    // A try can end before the marks run out: the second miss by ear ends it, as the third miss of any kind does.
    for (const right of marks) {
      if ((await hash()).startsWith('#/test-end')) break;
      await me.goOn(await me.answer(right)).then(() => sleep(400));
    }
  };
  const bar = () => tab.evaluate('return Math.round(Number.parseFloat(document.querySelector(".foil60").style.width))');
  // The card's top line, then what its row says about the next try when it says anything, its button, and whether it's foil.
  const card = async () => [[await text('.fly57c .facetop'), await text('.when88')].filter(Boolean).join(' / '), await text('#way'), await me.has('.fly57c .foil40')].join(' | ');
  /** What a card's row says when its test opens `days` days on: the day's name. */
  const opens = (days) => `Mastery test Opens ${new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(Date.now() + days * 86_400_000)}`;
  /** The streak page a test that gave its day a lesson ends on, then home: what the page said and where it went. */
  const streakThenHome = async () => {
    await until(async () => /page=streak/.test(await hash()), 'the streak page');
    await shown('#ldgo');
    const said = await text('.count .sr');
    await me.press('#ldgo');
    await until(async () => (await hash()) === '#/', 'home');
    await sleep(3200);
    return said;
  };
  const check = async (name, run) => {
    try {
      const wrong = (await run()).filter(([ok]) => !ok).map(([, what, got]) => `${what}: ${JSON.stringify(got)}`);
      note(wrong.length === 0, `the mastery test: ${name}`, wrong.join('\n'));
    } catch (error) {
      note(false, `the mastery test: ${name}`, `${error.message}, at ${await hash()}: ${await text('.screen')}`);
    }
  };
  await tab.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });

  await check('from the card, twelve questions with one missed, the reveal, the streak page the day owes, and a card that stays foil', async () => {
    await open('test-ready');
    const at = await section();
    await go(`#/songbook?section=${at}`);
    const before = await card();
    await startFromCard();
    const widths = [];
    for (let i = 0; i < 12; i += 1) {
      const ask = await me.answer(i !== 6);
      if (i === 11) await sleep(1200);
      widths.push(await bar());
      if (i < 11) {
        await me.goOn(ask);
        await sleep(400);
      }
    }
    const won = await ends();
    const [start] = (await saved('start', 'test')).slice(-1);
    await sleep(600);
    await me.press('#sheet #go');
    await until(() => me.has('.blur51'), 'the reveal');
    const dark = await me.has('.dimmed48');
    await shown('.end48 #go');
    const pass = [await text('h1'), await me.has('.songcard14 .foil40, .songcard14.foil40'), dark, await text('.end48 #go')].join();
    await sleep(600);
    await me.press('.end48 #go');
    // The test gave its day a lesson, so the streak page comes before home.
    const streak = await streakThenHome();
    await go(`#/songbook?section=${at}`);
    await until(() => me.has('.fly57c'), 'the songbook');
    await sleep(600);
    const after = await card();
    await reload();
    const again = await card();
    await tab.evaluate('history.back()');
    await sleep(700);
    const back = await hash();
    return [
      [before === 'Key of C | Take the mastery test | false', 'the card before', before],
      [widths.length === 12 && widths.every((width, i) => i === 0 || width >= widths[i - 1]) && widths.at(-1) === 100, 'the bar', widths],
      [won === 'passed' && start.questions.length === 12 && new Set(start.questions.map(({ id }) => id)).size === 12, 'the try', [won, start.questions]],
      [pass === '11 of 12,true,true,Continue', 'the reveal', pass],
      [/^\d+ day streak$/.test(streak ?? ''), 'the streak page', streak],
      [after === 'Key of CMastered | Practice | true' && again === after, 'the card after, and reloaded', [after, again]],
      [!/test/.test(back), 'Back went to a page of the test', back],
    ];
  });

  await check('a test that is not open yet: the card says when it opens and offers a practice lesson, and no address starts a try', async () => {
    await open('test-waiting');
    const at = await section();
    await go(`#/songbook?section=${at}`);
    const before = await card();
    const tries = [];
    for (const address of [`#/test?section=${at}`, `#/test?section=${at}&run=early-000001`]) {
      await go(address);
      await sleep(400);
      tries.push(await hash());
    }
    const none = (await saved('answer', 'test')).length + (await saved('start', 'test')).length;
    return [
      [before === `Key of C / ${opens(3)} | Practice | false`, 'the card', before],
      [tries.every((address) => address.startsWith('#/songbook')), 'where the test\'s addresses go', tries],
      [none === 0, 'nothing saved', none],
    ];
  });

  await check('a try reloaded or left partway goes on where it was, and the card says so', async () => {
    await open('test-ready');
    const at = await section();
    await go(`#/songbook?section=${at}`);
    await startFromCard();
    const first = await text('.prompt');
    await reload();
    const same = (await text('.prompt')) === first;
    await play([true, true, true]);
    const here = [await text('.prompt'), await bar(), await hash()];
    await reload();
    const there = [await text('.prompt'), await bar(), await hash()];
    await tab.evaluate('history.back()');
    await sleep(700);
    const back = [await hash(), await card()];
    await me.press('#way');
    await until(() => me.has('.foil60'), 'the question again');
    await sleep(500);
    const resumed = [await text('.prompt'), await bar(), await hash()];
    await me.press('#close');
    await sleep(700);
    const asks = await text('#leave-line');
    await me.press('#leave');
    await sleep(600);
    return [
      [asks === 'You can come back to it until midnight.', 'the sheet', asks],
      [same, 'question 1 after a reload', first],
      [here.join() === there.join() && here.join() === resumed.join(), 'reloaded, and opened from the card', [here, there, resumed]],
      [back[0].startsWith('#/songbook') && back[1] === 'Key of CQuestion 4 of 12 | Finish the mastery test | false', 'Back', back],
      [(await hash()).startsWith('#/songbook'), 'closed', await hash()],
    ];
  });

  await check('closed on the answer that decides it, the try is settled: a third miss, and a pass with its reveal unseen', async () => {
    const wrong = [];
    await openRun('test-edge');
    await me.answer(false);
    const failed = await ends();
    await reload();
    wrong.push([failed === 'failed' && (await hash()).startsWith('#/test-end') && (await text('h1')) === '8 right', 'the third miss', [failed, await hash()]]);
    await openRun('test-last');
    await me.answer(true);
    const passed = await ends();
    await reload();
    wrong.push([passed === 'passed' && (await hash()).startsWith('#/songbook') && !(await me.has('.blur51')) && (await card()) === 'Key of CMastered | Practice | true', 'a pass', [passed, await hash(), await card()]]);
    await openRun('test-last');
    const ask = await me.answer(true);
    await me.goOn(ask);
    await until(() => me.has('.blur51'), 'the reveal');
    await sleep(1500);
    await reload();
    // Reloaded in the reveal, the pass still owes the day's streak page, drawn at rest. The card is foil in the songbook.
    const owedAgain = await hash();
    await go(`#/songbook?section=${await section()}`);
    wrong.push([/page=streak/.test(owedAgain) && !(await me.has('.blur51')) && (await card()) === 'Key of CMastered | Practice | true' && (await ends()) === 'passed', 'closed in the reveal', [owedAgain, await card()]]);
    return wrong;
  });

  await check('failed at the third miss, no address gives another try today, the practice lesson after it carries the streak page the test owes to the end of its stats, and then nothing owes it', async () => {
    await open('test-ready');
    const at = await section();
    await go(`#/songbook?section=${at}`);
    await startFromCard();
    await play([true, false, true, false, false]);
    await until(async () => (await hash()).startsWith('#/test-end'), 'the miss screen');
    const ended = await hash();
    const said = [await text('h1'), await text('.next53'), await text('#go')].join();
    const tries = [];
    for (const address of [`#/test?section=${at}`, `#/test?section=${at}&run=another-0001`, `#/test?section=${at}&${ended.split('?')[1]}`]) {
      await go(address);
      tries.push((await hash()) === ended);
    }
    await reload();
    const still = [await hash(), await text('h1')];
    await sleep(500);
    const label = await tab.evaluate('return document.querySelector("#close")?.getAttribute("aria-label")');
    await me.press('#go');
    await until(() => me.has('.foil60'), 'the practice lesson');
    await sleep(500);
    await play([true, false, true]);
    await reload();
    const partway = [await hash(), await bar()];
    const list = (await saved('start', 'practice')).length;
    // The miss comes back at the end, as in any lesson.
    for (let i = 0; i < 8 && (await hash()).startsWith('#/practice'); i += 1) {
      if (!(await me.has('#kb, .tile'))) {
        await shown('#go');
        await me.press('#go');
        await until(() => me.has('#kb, .tile'), 'the missed question');
        await sleep(500);
      }
      await play([true]);
      await sleep(600);
    }
    await until(async () => (await hash()).startsWith('#/lesson-end'), 'the stats');
    await sleep(2500);
    const stats = await text('.screen');
    // The failed test gave the day its lesson, and the practice lesson carried its streak page here.
    await me.press('#ldgo');
    const carried = await streakThenHome();
    const home = await me.has('#streak');
    const practice = (await saved('end', 'practice')).length;
    // The practice lesson paid the page the test owed, so the miss page opened again owes nothing: its X goes to the card.
    await go(ended);
    const paid = await tab.evaluate('return document.querySelector("#close")?.getAttribute("aria-label")');
    await me.press('#close');
    await sleep(700);
    const closedTo = await hash();
    const book = await card();
    return [
      [said === '2 right,Next try tomorrow,Practice', 'the miss screen', said],
      [tries.every(Boolean), 'another try', tries],
      [still[0] === ended && still[1] === '2 right', 'reloaded', still],
      [ended.includes('streak=') && label === 'Close', 'the X while the streak page is owed', [ended, label]],
      [list === 1 && partway[0].startsWith('#/practice?') && partway[1] > 10, 'reloaded partway', [list, partway]],
      [/Practice done/.test(stats) && /7 of 8 right first try/.test(stats), 'the stats', stats],
      [home && practice === 1 && /^\d+ day streak$/.test(carried ?? ''), 'the streak page, then home', [home, practice, carried]],
      [paid === 'Back to the songbook' && closedTo.startsWith('#/songbook'), 'the X once it is paid', [paid, closedTo]],
      [book === 'Key of C / Mastery test Next try tomorrow | Practice | false', 'the card', book],
    ];
  });

  await check('two tabs get one try between them: the first answer claims it, and the other tab goes on from there', async () => {
    await open('test-ready');
    const at = await section();
    await go(`#/test?section=${at}`);
    const other = await chrome.newTab(await tab.evaluate('return location.origin + location.pathname + location.hash'));
    await other.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    const them = await learner(other);
    await until(() => them.has('#start'), 'the other tab');
    await sleep(700);
    await them.press('#start');
    await until(() => them.has('.foil60'), 'a test in the other tab');
    await tab.send('Page.bringToFront');
    await me.press('#start');
    await until(() => me.has('.foil60'), 'a test in this one');
    await sleep(600);
    const runs = [await hash(), await hash(other)];
    await me.goOn(await me.answer(false));
    await sleep(700);
    const mine = await hash();
    await other.send('Page.bringToFront');
    await them.press('.tile, #kb .hz[data-m]');
    await sleep(900);
    const sent = await hash(other);
    // The same try in both tabs now: a question answered in one isn't answered again in the other.
    await tab.send('Page.bringToFront');
    await me.goOn(await me.answer(true));
    await sleep(600);
    await other.send('Page.bringToFront');
    await them.press('.tile, #kb .hz[data-m]');
    await sleep(900);
    const prompts = [await text('.prompt'), await text('.prompt', other)];
    const answers = await saved('answer', 'test');
    await other.close();
    await tab.send('Page.bringToFront');
    return [
      [runs[0] !== runs[1], 'two tests begun', runs],
      [sent === mine && new Set(answers.map((event) => event.run.id)).size === 1 && answers.length === 2, 'one try', [mine, sent, answers.length]],
      [prompts[0] === prompts[1], 'both tabs ask', prompts],
    ];
  });

  await check('Enter held down on the last sheet goes no further than the reveal, or the miss screen', async () => {
    const wrong = [];
    for (const [state, right] of [['test-last', true], ['test-edge', false]]) {
      await openRun(state);
      await me.answer(right);
      await sleep(700);
      await tab.evaluate('document.querySelector("#sheet #go").focus()');
      await me.key('Enter', 'keyDown');
      let early = false;
      for (let i = 0; i < 60; i += 1) {
        await me.key('Enter', 'keyDown', true);
        await sleep(60);
        if (right && i === 20) early = await me.has('.foil40');
      }
      wrong.push([(await hash()).startsWith('#/test-end') && !early, `${state}: it went to`, [await hash(), early]]);
      await me.key('Enter', 'keyUp');
    }
    return wrong;
  });

  await check('a tap skips to the foil card and presses nothing under it', async () => {
    await openRun('test-last');
    await me.goOn(await me.answer(true));
    await until(() => me.has('.blur51'), 'the reveal');
    await sleep(900);
    const before = await me.has('.foil40');
    await me.mouse({ x: 195, y: 800 });
    await sleep(250);
    const after = [await me.has('.foil40'), await me.has('.dimmed48'), (await hash()).startsWith('#/test-end')];
    return [[!before && after.join() === 'true,false,true', 'skipped', [before, after]]];
  });

  await check('on a phone four times as slow the hit lands on time and the card keeps turning', async () => {
    await openRun('test-last');
    await tab.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await me.answer(true);
    await sleep(900);
    await tab.evaluate(`
      window.__seen = { from: 0, hit: 0, frames: 0, turns: new Set() };
      const look = (now) => {
        const seen = window.__seen;
        if (document.querySelector('.blur51')) {
          seen.from ||= now;
          seen.frames += 1;
          const turn = document.querySelector('.flip')?.style.transform;
          if (turn) seen.turns.add(turn);
          if (document.querySelector('.foil40')) { seen.hit ||= now; return; }
        }
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);`);
    await me.press('#sheet #go');
    await until(() => tab.evaluate('return window.__seen.hit > 0'), 'the hit', 15_000);
    const seen = await tab.evaluate('const { from, hit, frames, turns } = window.__seen; return { took: Math.round(hit - from), rate: Math.round(frames / ((hit - from) / 1000)), turns: turns.size }');
    await shown('.end48 #go');
    await tab.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    return [[seen.took > 2500 && seen.took < 3300, 'the hit, in ms', seen], [seen.rate >= 20 && seen.turns >= 30, 'frames', seen]];
  });

  await check('section 2, once it is finished, has a test of its own, four days after its checkpoint', async () => {
    await open('section-2-done');
    const at = await section();
    await go(`#/songbook?section=${at}`);
    const early = await card();
    let before;
    let first;
    let heading;
    let after;
    let other;
    try {
      // The app's date moves four days on, over the same saved progress. The offset lasts in this tab until it is cleared.
      await tab.goto('about:blank');
      await tab.goto(`${base}?days=4#/songbook?section=${at}`);
      await settled();
      await sleep(800);
      before = await card();
      await startFromCard();
      first = (await text('.prompt')) ?? '';
      await play([false, true, false, false]);
      await until(async () => (await hash()).startsWith('#/test-end'), 'the miss screen');
      heading = await text('h1');
      await sleep(600);
      await me.press('#close');
      await streakThenHome();
      await go(`#/songbook?section=${at}`);
      await sleep(700);
      after = await card();
      await me.press('#slot-1');
      await sleep(700);
      other = await card();
    } finally {
      // The date goes back, whatever happened, so the checks after this one run today.
      await tab.evaluate('sessionStorage.removeItem("ridgesong.dev.clockOffset")');
    }
    return [
      [early === `Key of G / ${opens(4)} | Practice | false`, 'its card on the day of the checkpoint', early],
      [before === 'Key of G | Take the mastery test | false' && Boolean(first), 'its card', [before, first]],
      [heading === '1 right', 'the miss screen', heading],
      [after === 'Key of G / Mastery test Next try tomorrow | Practice | false', 'its card after', after],
      [other === 'Key of C | Take the mastery test | false', "section 1's card", other],
    ];
  });

  await tab.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  note(tab.errors.length === 0, 'the mastery test: no page error', tab.errors.join('\n'));
  await tab.send('Emulation.clearDeviceMetricsOverride');
}
