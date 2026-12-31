/**
 * The reading course on the built app, with real touches: the tabs between the two courses,
 * a question of every kind, a line played with the beat, and what happens to that line when
 * the learner goes to leave, or the app goes to the back, halfway through it.
 *
 * What to play is read from the question's ID in saved progress, the way a learner reads it
 * from the staff.
 */
import { inflateRawSync } from 'node:zlib';
import { sleep, until } from './lib.mjs';

const WHITE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const BEATS = { w: 4, hd: 3, h: 2, qd: 1.5, q: 1, e: 0.5 };
/** A line's notes: each key, and the beat it starts on, from 0. */
function read(text) {
  let start = 0;
  return text.split(/[._]/).flatMap((note) => {
    const [, pitch, length] = /^(r|[A-G]\d)(\w+)$/.exec(note);
    const own = start;
    start += BEATS[length];
    return pitch === 'r' ? [] : [{ midi: 12 * (Number(pitch[1]) + 1) + WHITE[pitch[0]], start: own }];
  });
}

/** `app` is the address of the built app with the dev hook. */
export async function proveReading({ chrome, app, note }) {
  const tab = await chrome.newTab('about:blank');
  await tab.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await tab.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  const has = (selector) => tab.evaluate('return Boolean(document.querySelector(args))', selector);
  const text = (selector) => tab.evaluate('return document.querySelector(args)?.textContent.replace(/\\s+/g, " ").trim() ?? null', selector);
  const touch = async (selector) => {
    const at = await tab.evaluate('const box = document.querySelector(args)?.getBoundingClientRect(); return box ? [box.left + box.width / 2, box.top + box.height * 0.8] : null', selector);
    if (!at) throw new Error(`nothing on the page is ${selector}`);
    await tab.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at[0], y: at[1] }] });
    await tab.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const key = (midi) => touch(`#kb .hz[data-m="${midi}"]`);
  const events = async (course) => {
    await sleep(500);
    const saved = await tab.evaluate('return localStorage.getItem("ridgesong.progress")');
    const document = JSON.parse(saved.startsWith('{') ? saved : inflateRawSync(Buffer.from(saved.replace(/^rs\d+\./, ''), 'base64url')).toString());
    return document.courses[course]?.events ?? [];
  };
  const open = async (seed, hash) => {
    await tab.goto('about:blank');
    await tab.goto(`${app}?seed=${seed}${hash}`);
    await until(() => has('.screen > *'), 'a screen');
    await sleep(600);
  };

  // ---- The tabs.
  await open('lesson-3-done', '#/');
  const before = [await text('.courses101 [aria-pressed="true"]'), await text('#streak .n')];
  await touch('#course-reading');
  await until(async () => (await text('.card > h2')) === 'Two landmarks', "the reading course's first lesson");
  await sleep(1100);
  const there = [await text('.courses101 [aria-pressed="true"]'), await text('#streak .n'), await has('.was101')];
  await touch('#tab-course');
  await until(() => has('.list'), 'the course page');
  const listed = [await text('.courses101 [aria-pressed="true"]'), await text('.row16.open b')];
  await touch('#course-theory');
  await until(async () => (await text('.row16.open b')) === 'Three chords in C', "theory's sections");
  await touch('#tab-home');
  await until(async () => (await text('.card > h2')) === 'The low note', "theory's next lesson on home");
  note(
    before.join() === 'Theory,3' && there.join() === 'Reading,3,false' && listed.join() === 'Reading,The first five notes',
    'the tabs go from one course to the other on home and on the course page, the choice follows to the other pages, and the streak is the same in both',
    JSON.stringify({ before, there, listed }),
  );

  // ---- Home with its tabs on every phone. Home never scrolls, and the tabs take their room from the ridge.
  const tall = [];
  for (const [width, height] of [[320, 553], [375, 553], [320, 568], [375, 667], [390, 844], [430, 932]]) {
    await tab.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
    for (const [seed, course] of [['section-2-partway', 'theory'], ['reading-lesson-3', 'reading'], ['reading-review-due', 'reading']]) {
      await open(seed, `#/home?course=${course}`);
      const over = await tab.evaluate('return document.documentElement.scrollHeight - innerHeight');
      if (over > 0) tall.push(`${width} by ${height}, ${seed}: ${over} px too tall`);
    }
  }
  await tab.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  note(tall.length === 0, 'home with a tab for each course fits six phone sizes with nothing to scroll', tall);

  // ---- A question of every kind on every phone, at the heights a phone's browser leaves: nothing past the bottom, where its own bar is, before the answer or after it.
  const past = [];
  for (const [width, height] of [[320, 553], [375, 553], [390, 640], [375, 667], [402, 690], [402, 714], [402, 740], [390, 764], [430, 790], [402, 812], [430, 932]]) {
    await tab.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
    for (const kind of ['read-note', 'play-note', 'play-line', 'mark-rhythm', 'which-line', 'play-in-time', 'in-time']) {
      await open('reading-lesson-3', `#/lesson?sample=${kind}`);
      const low = () => tab.evaluate('return Math.round(Math.max(document.documentElement.scrollHeight - innerHeight, document.querySelector("#sheet #go, .go12 #go").getBoundingClientRect().bottom - innerHeight))');
      const keys = await tab.evaluate('return document.querySelector("#kb")?.offsetHeight ?? null');
      const over = await low();
      if (over > 0 || (keys !== null && keys < 86)) past.push(`${width} by ${height}, ${kind}: ${over} px past the bottom, keys ${keys} px`);
    }
  }
  await tab.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  note(past.length === 0, 'a question of every kind fits eleven phone sizes, its button in reach and its piano tall enough to play', past);

  // ---- The teaching screens, which have words as well as a staff and the keys.
  const words = [];
  for (const [width, height] of [[320, 553], [375, 553], [375, 667], [390, 664], [402, 714], [390, 844]]) {
    await tab.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
    for (const lesson of ['two-landmarks', 'steps', 'long-and-short', 'skips', 'both', 'in-time']) {
      await open('reading-lesson-1', `#/lesson?section=first-five-notes&lesson=${lesson}`);
      const over = await tab.evaluate('return document.documentElement.scrollHeight - innerHeight');
      if (over > 0) words.push(`${width} by ${height}, ${lesson}: ${over} px too tall`);
    }
  }
  await tab.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  note(words.length === 0, 'every teaching screen fits six phone sizes', words);

  // ---- A key stays lit once it is played.
  const lit = () => tab.evaluate('return [...document.querySelectorAll("#kb g.on")].map((key) => key.dataset.m).join()');
  await open('reading-lesson-1', '#/lesson?sample=play-note');
  await key(65);
  await sleep(500);
  const shown = [await lit()];
  await key(64);
  await sleep(500);
  shown.push(await lit());
  await touch('#go');
  await until(() => has('#sheet'), 'the answer sheet');
  shown.push(await tab.evaluate('return [document.querySelector("#kb g.miss")?.dataset.m, document.querySelector("#kb g.on")?.dataset.m].join()'));
  await open('reading-lesson-1', '#/lesson?sample=play-line');
  for (const midi of [64, 62]) await key(midi);
  await sleep(500);
  shown.push(await lit());
  note(shown.join(' ') === '65 64 64,60 62', 'the key played last stays lit, and a wrong note shows on the keys beside the right one', shown.join(' '));

  // ---- A question of every kind, answered as it is written.
  const asked = new Map();
  /** Plays the question on the screen. `off` plays it an octave up, which is a wrong key. `skip` is a note of a line in time that is left out. */
  const play = async (id, off = 0, skip = -1) => {
    const [, kind, ...parts] = id.split(':');
    if (kind === 'readNote') await touch(`.tile[data-a="${parts[1][0]}"]`);
    else if (kind === 'whichLine') await touch(`.lines101 .tile[data-a="${'ABC'[Number(parts[6])]}"]`);
    else if (kind === 'markRhythm') for (const { start } of read(parts[3])) await touch(`.cell101[data-b="${start + 1}"]`);
    else if (kind === 'playNote') await key(read(`${parts[1]}q`)[0].midi + off);
    else if (kind === 'playLine') for (const { midi } of read(parts[3])) await key(midi);
    else {
      const beat = 60_000 / Number(parts[0]);
      await touch('#go');
      await until(() => tab.evaluate('return document.querySelector(".count101 b")?.classList.contains("on")'), 'the first click');
      const first = Date.now() + 4 * beat;
      for (const [i, { midi, start }] of read(parts[4]).entries()) {
        await sleep(Math.max(0, first + start * beat - Date.now()));
        if (i !== skip) await key(midi);
      }
      const last = Date.now();
      await until(() => has('#sheet'), 'the line to be over', 10_000);
      return (Date.now() - last) / beat;
    }
    await touch('#go');
    await until(() => has('#sheet'), 'the answer sheet');
  };
  const start = async (seed, lesson) => {
    await open(seed, `#/lesson?section=first-five-notes&lesson=${lesson}`);
    if (await has('.newidea')) await touch('#go');
    await until(() => has('.go12 #go'), 'the first question');
    await sleep(700);
    const run = (await events('reading')).filter((event) => event.type === 'start').at(-1);
    return run.questions.map(({ id }) => id);
  };
  for (const [seed, lesson, count] of [['reading-lesson-1', 'two-landmarks', 4], ['reading-lesson-3', 'long-and-short', 2], ['reading-lesson-4', 'skips', 6], ['reading-lesson-7', 'in-time', 3]]) {
    for (const id of (await start(seed, lesson)).slice(0, count)) {
      await play(id);
      asked.set(id.split(':')[1], [...(asked.get(id.split(':')[1]) ?? []), await tab.evaluate('return document.querySelector("#sheet").classList.contains("right")')]);
      await sleep(600);
      await touch('#sheet #go');
      await until(() => has('.go12 #go'), 'the next question');
      await sleep(600);
    }
  }
  const kinds = ['readNote', 'playNote', 'playLine', 'playInTime', 'markRhythm', 'whichLine'];
  note(kinds.every((kind) => asked.get(kind)?.length && asked.get(kind).every(Boolean)), 'a reading question of every kind is right when it is played as written', kinds.map((kind) => `${kind}: ${asked.get(kind)?.length ?? 0}`).join(', '));

  // ---- The octave, and a reload.
  const ids = await start('reading-lesson-1', 'two-landmarks');
  // The lesson plays its two landmarks in either order, so go on to the C. The keyboard has another C an octave up.
  for (const id of ids) {
    const isC = id === 'v1:playNote:treble:C4';
    await play(id, isC ? 12 : 0);
    if (isC) break;
    await sleep(600);
    await touch('#sheet #go');
    await until(() => has('.go12 #go'), 'the next question');
    await sleep(600);
  }
  const octave = [await text('#sheet .shead b'), await text('#sheet .why'), await text('.you101')];
  note(octave[0] === 'Not quite' && octave[1].startsWith("That's the other C.") && octave[2] === 'C', 'a written middle C played an octave up is wrong, and the C that was played is shown under it', octave.join(' / '));
  await tab.evaluate('history.replaceState(history.state, "", location.pathname + location.hash); location.reload()');
  await sleep(1500);
  const again = (await events('reading')).filter((event) => event.type === 'start').at(-1).questions.map(({ id }) => id);
  note(again.join() === ids.join(), 'a reloaded lesson has the same written lines');

  // ---- A line in time that is left halfway.
  const timed = await start('reading-lesson-7', 'in-time');
  const label = () => text('.go12 #go');
  const halfway = async () => {
    await touch('#go');
    await until(() => tab.evaluate('return document.querySelectorAll(".count101 .on").length > 0'), 'the first click');
    await sleep(400);
    return label();
  };
  const facts = { going: await halfway() };
  await tab.evaluate('Object.defineProperty(document, "hidden", { configurable: true, value: true }); document.dispatchEvent(new Event("visibilitychange")); delete document.hidden');
  await sleep(200);
  facts.hidden = await label();
  await sleep(9000);
  facts.marked = await has('#sheet');
  await play(timed[0]);
  facts.right = await tab.evaluate('return document.querySelector("#sheet").classList.contains("right")');
  await sleep(600);
  await touch('#sheet #go');
  await sleep(1200);
  await halfway();
  await touch('#close');
  await until(() => has('.leaving'), 'the sheet that asks before leaving');
  await sleep(500);
  facts.leaving = await label();
  note(facts.going === 'Start over' && facts.hidden === 'Start' && !facts.marked && facts.right && facts.leaving === 'Start', 'a line in time left halfway, for another app or to leave the lesson, goes back to its start with nothing marked, and can be played again', JSON.stringify(facts));
  // ---- A line in time with a note left out.
  const [gap] = await start('reading-lesson-7', 'in-time');
  const waited = await play(gap, 0, 2);
  const marks = await tab.evaluate('return document.querySelector("#sheet").classList.contains("right")');
  note(!marks && waited < 3, 'a line in time with a note left out is over two beats after its last key', `${waited.toFixed(1)} beats`);
  note(tab.errors.length === 0, 'the reading course throws nothing', tab.errors.slice(0, 3));
  await tab.close();
}
