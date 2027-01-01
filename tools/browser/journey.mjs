/**
 * Section 1 from its first page to its last, in the production build, with real taps and
 * nothing seeded: a first visit, the seven lessons, the checkpoint and its card, the
 * card waiting for its mastery test, and what is left when there is nothing new to learn.
 * Every answer is right. The other checks hold the misses, the test, and each page's own cases.
 */
import { sleep, until } from './lib.mjs';
import { learner } from './learner.mjs';

const NAME = 'section 1 from the first visit to its card, in the production build: every lesson, the checkpoint, the card waiting for its test, and home with section 2 to start';

/** `production` is the address of a build with no dev hook, so nothing here can seed it. */
export async function proveJourney({ tab, production, note }) {
  const me = await learner(tab);
  const hash = () => tab.evaluate('return location.hash');
  const text = (selector) => tab.evaluate('return document.querySelector(args)?.textContent.replace(/\\s+/g, " ").trim() ?? null', selector);
  const shown = (selector, timeout) => until(() => tab.evaluate('const el = document.querySelector(args); return Boolean(el && !el.closest("[inert]") && getComputedStyle(el).opacity !== "0")', selector), selector, timeout);
  const settled = () => until(() => tab.evaluate('return Boolean(document.querySelector(".screen")?.children.length)'), 'a screen');
  const at = (start, what = start) => until(async () => (await hash()).startsWith(start), `the address ${what}`, 20_000);
  const load = async () => {
    await tab.goto('about:blank');
    await tab.goto(production);
    await settled();
    await sleep(600);
  };
  /** Every run that has ended, as `kind result`, oldest first. An event reaches the log a moment after it is saved. */
  const ends = async () => {
    await sleep(400);
    return (await me.events()).filter((event) => event.type === 'end').map((event) => `${event.run.kind} ${event.result}`);
  };
  /** Picks a tune's name from the ones offered. */
  const name = async (title) => {
    await until(() => me.has('.opt'), 'the names');
    await sleep(600);
    const index = await tab.evaluate('return [...document.querySelectorAll(".opt")].findIndex((one) => one.textContent.trim() === args)', title);
    if (index < 0) throw new Error(`no name offered is "${title}"`);
    await me.press(`.opt:nth-child(${index + 1})`);
  };
  /** Answers every question right until the address is no longer `start`, and says how many there were. */
  const play = async (start) => {
    let asked = 0;
    while ((await hash()).startsWith(start) && !(await me.has('.blur51'))) {
      await me.goOn(await me.answer(true));
      asked += 1;
      // The next question's Check waits for an answer. After the last one there is another page, or a test's reveal.
      await until(async () => !(await hash()).startsWith(start) || (await me.has('.blur51')) || (await me.has('.go12 #go:disabled')), 'the next question');
    }
    return asked;
  };
  /** Home's card and button, as a learner reads them. */
  const home = async () => {
    await at('#/', 'of home');
    await shown('#start');
    await sleep(500);
    return { card: [await text('.card > small'), await text('.card > h2')].join(': '), button: await text('#start') };
  };
  const { stops, id: section } = me.firstSection;
  const facts = [];
  const expect = (ok, what, got) => facts.push([ok, what, got]);

  await tab.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  try {
    // ---- a browser that has never opened the app ----
    await load();
    await tab.evaluate('localStorage.clear()');
    await load();
    expect((await hash()) === '#/first' && (await text('h1')) === 'Ridgesong' && (await me.events()).length === 0, 'a browser with nothing saved opens on', [await hash(), await text('h1')]);

    // ---- the first visit ----
    await me.press('#go');
    await at('#/first?page=hello');
    await me.press('#kb .hz[data-m="64"]');
    await me.press('#go');
    await at('#/first?page=questions');
    await sleep(600);
    const warmup = await play('#/first?page=questions');
    await at('#/first?page=tune');
    let dots = 0;
    for (; dots < 8 && !(await me.has('#go')); dots += 1) {
      const dot = await until(() => tab.evaluate('return document.querySelector("#kb g:has(.dot)")?.getAttribute("data-m") ?? null'), 'a dotted key');
      await me.press(`#kb .hz[data-m="${dot}"]`);
      await sleep(500);
    }
    await me.press('#go');
    await at('#/first?page=card');
    await name(me.tunes.warmup);
    await shown('#go', 20_000);
    const firstCard = await text('h1');
    await me.press('#go');
    const first = await home();
    expect(warmup === 4 && dots === 3 && firstCard === 'You knew it', 'the first visit: questions, dotted keys, and the card once named', [warmup, dots, firstCard]);
    expect((await ends()).join() === 'warmup completed' && first.card === `Lesson 1 of ${stops.length}: ${stops[0]?.title}`, 'the first visit ends at home, on lesson 1', [await ends(), first]);

    // ---- every stop of the section, in order ----
    const played = [];
    for (const [index, stop] of stops.entries()) {
      const before = await home();
      await me.press('#start');
      await at('#/lesson?');
      await sleep(700);
      const taught = await me.has('.newidea');
      if (taught) {
        await me.press('#go');
        await until(() => me.has('.go12 #go:disabled'), 'question 1');
        await sleep(500);
      }
      const asked = await play('#/lesson?');
      let named = null;
      if (stop.kind === 'checkpoint') {
        await at('#/checkpoint-end');
        await until(() => me.has('.stage58c'), 'the lanterns');
        await shown('#play', 20_000);
        await sleep(400);
        await me.press('#play');
        await name(me.tunes[section]);
        await shown('#go', 20_000);
        named = await text('h1');
        await sleep(400);
        await me.press('#go');
      }
      // The stats, and on the day's first lesson the streak after them.
      await at('#/lesson-end');
      // After the course's first card, the page about its mastery test comes before the stats.
      await until(() => me.has('.row95, .told92'), 'the stats');
      const done = await text('.row95 span');
      for (let pages = 0; pages < 3 && (await hash()).startsWith('#/lesson-end'); pages += 1) {
        const from = await hash();
        await me.press('#ldgo');
        await until(async () => (await hash()) !== from, 'the page after');
        await sleep(400);
      }
      played.push({ stop: `${index + 1} ${stop.title}`, card: before.card, taught, asked, done, ...(named === null ? {} : { named }) });
    }
    const lessons = played.filter((one, index) => stops[index]?.kind !== 'checkpoint');
    const checkpoint = played.find((one, index) => stops[index]?.kind === 'checkpoint');
    expect(lessons.length === stops.length - 1 && lessons.length === 7 && lessons.every((one, index) => one.card.startsWith(`Lesson ${index + 1} of ${stops.length}`) && one.card.endsWith(`: ${stops[index]?.title}`) && one.asked === stops[index]?.places && one.taught === stops[index]?.taught && one.done === 'Lesson done'), 'each lesson: home names it, a teaching screen where it has one, a question for each of its places, and Lesson done', lessons);
    expect(checkpoint !== undefined && checkpoint.asked === 10 && !checkpoint.taught && checkpoint.named === 'You knew it', 'the checkpoint: ten questions, no card to teach, and its tune named', checkpoint);
    const afterSection = await ends();
    expect(afterSection.join() === ['warmup completed', ...lessons.map(() => 'lesson completed'), 'checkpoint passed'].join(), 'what is saved after the section', afterSection);

    // ---- home with the section done, and its card, whose mastery test opens four days on ----
    // A production build has no clock to move, so the test itself is played in the check build: mastery.mjs.
    const rest = await home();
    const waiting = await text('.card');
    await me.press('#tab-songbook');
    await at('#/songbook');
    await shown('#way');
    await sleep(800);
    const card = async () => [await text('.fly57c .facetop'), await text('.when88'), await text('#way'), await me.has('.fly57c .foil40')];
    const earned = await card();
    await tab.evaluate('location.hash = "#/test?section=" + args', section);
    await sleep(900);
    const early = await hash();
    expect(rest.card === `Lesson 1 of 8: ${me.secondSection.first}` && earned.join() === `Key of C,Mastery test Opens ${new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(Date.now() + 4 * 86_400_000)},Practice,false` && early.startsWith('#/songbook'), 'home after the section, and its card: the mastery test opens in four days, a practice lesson is offered, and the test has no way in yet', { home: rest, waiting, earned, early });

    // ---- every answer says what was given, and a question on the lesson screen how long it took ----
    const answers = (await me.events()).filter((event) => event.type === 'answer' && !event.questionId.includes(':startTune:'));
    const bare = answers.filter((event) => {
      const given = event.given;
      const shaped = given !== undefined && (typeof given.label === 'string' || (Array.isArray(given.keys) && given.keys.length > 0 && given.keys.every((chord) => chord.length > 0)));
      const timed = event.questionId.includes(':nameTune:') || (Number.isInteger(event.ms) && event.ms > 0);
      return !shaped || !timed;
    });
    const names = answers.filter((event) => event.questionId.includes(':nameTune:')).map((event) => event.given?.label);
    expect(answers.length > 80 && bare.length === 0 && names.join() === [me.tunes.warmup, me.tunes[section]].join(), 'every answer saved with what was given, and each question with how long it took', { answers: answers.length, bare: bare.slice(0, 3), names });

    // ---- what is left ----
    const saved = await ends();
    expect(saved.at(-1) === 'checkpoint passed' && saved.length === afterSection.length, 'what is saved at the end', saved);
    await load();
    await me.press('#tab-songbook');
    await at('#/songbook');
    await shown('#way');
    const kept = await card();
    await me.press('#tab-home');
    const end = await home();
    const endCard = await text('.card');
    await me.press('#start');
    await at('#/lesson?');
    await until(async () => (await text('#go'))?.trim() === 'Got it', "the next section's first teaching screen");
    const begun = [await hash(), await text('h1')];
    expect(kept.join() === earned.join() && end.button === rest.button && endCard === waiting && begun[0].includes(`section=${me.secondSection.id}`) && begun[1] === me.secondSection.first, "after a reload: the card as it was, and home starting section 2's first lesson", { kept, end, endCard, begun });

    const wrong = facts.filter(([ok]) => !ok).map(([, what, got]) => `${what}: ${JSON.stringify(got)}`);
    note(wrong.length === 0, NAME, wrong.length ? wrong : `${warmup + played.reduce((sum, one) => sum + one.asked, 0)} questions. Saved: ${saved.join(', ')}. Home then says: ${end.card}`);
  } catch (error) {
    const wrong = facts.filter(([ok]) => !ok).map(([, what, got]) => `${what}: ${JSON.stringify(got)}`);
    note(false, NAME, [...wrong, `${error.message}, at ${await hash()}: ${(await text('.screen'))?.slice(0, 200)}`]);
  }
  await tab.evaluate('localStorage.clear()');
  await tab.send('Emulation.clearDeviceMetricsOverride');
}
