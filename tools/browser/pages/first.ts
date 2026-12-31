/**
 * The first visit, in the real shell with the real lesson screen, over saved progress in
 * memory and a clock the script moves. `run.mjs` opens this at each phone size and reads
 * the results. One visit is played straight through. The rest are the cases it doesn't
 * reach: a reload on each page, someone who played before there was a first visit, another
 * tab, a held key, a tap too soon, less motion, and no sound.
 */
import '../../../src/screens.css';
import '../../../src/app.css';
import type { Haptics, NoteOptions, Sound } from '../../../src/core/controller';
import type { ProgressEvent } from '../../../src/core/events';
import { STORAGE_KEY } from '../../../src/core/storage';
// The theory course on its own, with no course beside it. `reading.mjs` checks the two together.
import { THEORY as WHOLE } from '../../../src/courses/theory';
import { WARMUP } from '../../../src/courses/theory';
import { createFakeClock } from '../../../src/dev/clocks';
import { memoryBackend } from '../../../src/dev/memory-backend';
import { seed } from '../../../src/dev/seed';
import { firstMount } from '../../../src/first';
import { BREATH } from '../../../src/first/card';
import { firstVisit } from '../../../src/first/place';
import { homeMount } from '../../../src/home';
import { firstVisitOver, streakOn } from '../../../src/progress';
import { startShell } from '../../../src/shell';
import { CUE_TIMES } from '../../../src/sound/cues';
import { createHandoff } from '../../../src/core/handoff';
import type { Finished } from '../../../src/lesson/next';
import { createStore } from '../../../src/store/store';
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
    proveFirst(): Promise<Line[]>;
  }
}

const NOON = Date.parse('2026-12-09T12:00:00Z');
/** The tune's length in ms, and when the names to pick from arrive. */
const TUNE = WARMUP.tune.notes.reduce((sum, [, beats]) => sum + beats, 0) * WARMUP.tune.beat * 1000;
const NAMES = BREATH + TUNE + 800;
/** How long the right name takes to reach the card, in ms. */
const LEAP = 850;
const [WRONG, RIGHT] = [WARMUP.tune.names.findIndex((name) => name !== WARMUP.tune.title), WARMUP.tune.names.indexOf(WARMUP.tune.title)];
/** What settles each question, right and wrong. */
const ANSWERS = [['#kb [data-m="60"]', '#kb [data-m="64"]'], ['#kb [data-m="62"]', '#kb [data-m="60"]'], ['[data-a="3"]', '[data-a="1"]'], ['#kb [data-m="67"]', '#kb [data-m="65"]']] as const;

window.proveFirst = async () => {
  const lines: Line[] = [];
  const app = document.querySelector<HTMLElement>('#app') as HTMLElement;
  const screen = () => app.querySelector<HTMLElement>('.screen') as HTMLElement;
  const find = <T extends HTMLElement>(selector: string) => screen().querySelector<T>(selector);
  const all = (selector: string) => [...screen().querySelectorAll<HTMLElement>(selector)];
  /** Lets go of the page long enough for an address the page changed itself to reach the app. */
  const breath = () => new Promise((done) => setTimeout(done, 50));
  const tap = (selector: string, detail = 1) => {
    const el = find(selector);
    if (!el) throw new Error(`nothing to tap at ${selector} on ${screen().textContent?.slice(0, 80)}`);
    // A finger can't press a button that is off or out of reach, and neither can this.
    if (el.closest('[inert]') || (el instanceof HTMLButtonElement && el.disabled)) return false;
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    return el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }));
  };

  interface Heard {
    readonly name: string;
    readonly at: number;
    readonly options?: NoteOptions;
  }
  /** The app over a seeded state. `latency` is the sound's, in seconds. `startsIn` is how long after the first tap sound runs, in ms, and `null` is never. */
  const open = async (state: string, { hash = '#/', latency = 0, startsIn = 0 as number | null } = {}) => {
    const { text } = await seed(state, { course: THEORY, now: NOON, timeZone: 'UTC' });
    const clock = createFakeClock(NOON);
    const store = await createStore({ backend: memoryBackend(text === null ? {} : { [STORAGE_KEY]: text }), now: () => clock.now(), timeZone: 'UTC', locks: null });
    const heard: Heard[] = [];
    const felt: string[] = [];
    let woken = 0;
    let wokenAt: number | null = null;
    const awake = () => startsIn !== null && wokenAt !== null && clock.elapsed() - wokenAt >= startsIn;
    const cue = (name: string) => (at: unknown) => void heard.push({ name, at: typeof at === 'number' ? at : 0 });
    const sound = (): Sound => ({
      wake: () => {
        woken += 1;
        wokenAt ??= clock.elapsed();
      },
      get awake() { return awake(); },
      now: () => (awake() ? 1 + clock.elapsed() / 1000 : 0), hush: () => void heard.push({ name: 'hush', at: 0 }), latency: () => latency,
      note: (midi, options = {}) => void heard.push({ name: `${midi}`, at: options.when ?? 0, options }),
      cues: { right: cue('right'), wrong: cue('wrong'), fill: cue('fill'), card: cue('card'), slot: cue('slot'), chip: cue('chip'), headStart: cue('headStart'), five: cue('five'), stats: cue('stats'), streak: cue('streak'), week: cue('week'), barFull: cue('barFull'), reveal: cue('reveal'), climb: cue('climb'), lanterns: cue('lanterns'), beat: cue('beat'), question: cue('question'), times: CUE_TIMES },
    });
    const haptics: Haptics = { tap: () => {}, notify: () => {}, play: (name) => void felt.push(name), stop: () => {} };
    history.replaceState(null, '', hash);
    const over = createHandoff<Finished>();
    const start = () => startShell({ win: window, app, sound, store, clock, haptics, screens: { home: homeMount({ course: THEORY, finished: over }), first: firstMount({ course: THEORY, over }), lesson: () => () => {} } });
    let shell = start();
    return {
      clock, store, heard, felt,
      woken: () => woken,
      events: (): readonly ProgressEvent[] => store.events(THEORY.id),
      /** What sounded since the last time this was asked. */
      sounds: () => heard.splice(0).filter(({ name }) => name !== 'hush').map(({ name }) => name).join(),
      /** The app as a reload makes it: the same progress and address, and nothing else. */
      reload: () => {
        shell.stop();
        heard.length = 0;
        shell = start();
      },
      at: () => ({ screen: screen().dataset['screen'] ?? '', hash: location.hash, h1: find('h1')?.textContent ?? '' }),
      stop: () => shell.stop(),
    };
  };
  type App = Awaited<ReturnType<typeof open>>;
  /** Get started, on a phone whose sound is ready at once: the keyboard is there when the tap is over. */
  const begin = () => tap('#go');
  const settle = (app: App, question: number, right = true) => {
    tap(ANSWERS[question]?.[right ? 0 : 1] ?? '');
    tap('#go');
    app.clock.advance(1200);
    tap('#sheet #go');
    app.clock.advance(500);
  };
  const playThree = () => [64, 62, 60].forEach((midi) => tap(`#kb [data-m="${midi}"]`));
  const kinds = (events: readonly ProgressEvent[]) => events.map((event) => (event.type === 'answer' ? `${event.questionId.split(':').slice(1).join(':')} ${event.correct ? 'right' : 'wrong'}` : event.type)).join(', ');

  /** What doesn't fit: the page running sideways or scrolling, or a control off the screen or under another thing. */
  const misfit = async (where: string): Promise<string[]> => {
    await document.fonts.ready;
    document.getAnimations().forEach((animation) => { if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish(); });
    const wrong: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > window.innerWidth) wrong.push(`${where}: ${root.scrollWidth} px wide in a window of ${window.innerWidth}`);
    if (root.scrollHeight > window.innerHeight) wrong.push(`${where}: ${root.scrollHeight} px tall in a window of ${window.innerHeight}`);
    const shown = all('button, h1, p, .sub, .kb, .songcard14, .strip, .tile').filter((el) => el.textContent?.trim() || el.matches('.kb, .songcard14, .strip'));
    for (const el of shown) {
      const box = el.getBoundingClientRect();
      if (box.width === 0 || getComputedStyle(el).visibility === 'hidden' || el.closest('[inert], [aria-hidden="true"]')) continue;
      const what = `${where}: ${el.tagName} "${el.textContent?.trim().slice(0, 24)}"`;
      if (box.left < -0.5 || box.right > window.innerWidth + 0.5 || box.bottom > window.innerHeight + 0.5 || box.top < -0.5) wrong.push(`${what} runs from ${Math.round(box.left)}, ${Math.round(box.top)} to ${Math.round(box.right)}, ${Math.round(box.bottom)}`);
      const under = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      if (el.matches('button:not(.tile)') && under && !el.contains(under)) wrong.push(`${what} is under ${under.tagName}.${under.getAttribute('class') ?? ''}`);
    }
    // Text and drawings clear of each other, top to bottom.
    const stack = all('.name61, .hill61, .prompt, .sub, .sound61, .kb, .cap2, .songcard14, .opts, .strip, .go12').filter((el) => el.getBoundingClientRect().height > 0 && (el.textContent !== '' || el.matches('.hill61')) && !el.closest('[inert]'));
    stack.forEach((el, i) => {
      const next = stack[i + 1]?.getBoundingClientRect();
      const bottom = el.getBoundingClientRect().bottom;
      if (next && !find('#sheet') && next.top < bottom - 0.5) wrong.push(`${where}: ${el.className} ends at ${Math.round(bottom)} and ${stack[i + 1]?.className} starts at ${Math.round(next.top)}`);
    });
    // With the sheet up, the keys sit above it.
    const [kb, sheet] = [find('.stage .kb')?.getBoundingClientRect(), find('#sheet')?.getBoundingClientRect()];
    if (kb && sheet && kb.bottom > sheet.top + 0.5) wrong.push(`${where}: the sheet covers ${Math.round(kb.bottom - sheet.top)} px of the keys`);
    // Each face of the card holds what is on it.
    for (const face of all('.songcard14 .face')) {
      const [title, ridge] = [face.querySelector('p, .qmark'), face.querySelector('.mini')] as [HTMLElement | null, Element | null];
      const ridgeTop = face.clientHeight - Number.parseFloat(getComputedStyle(face).paddingBottom) - (ridge?.clientHeight ?? 0);
      if (title && title.offsetTop + title.offsetHeight > ridgeTop + 0.5) wrong.push(`${where}: the ridge on the card starts at ${ridgeTop} and the words over it end at ${title.offsetTop + title.offsetHeight}`);
    }
    return wrong;
  };
  const check = async (name: string, run: () => Promise<readonly (string | false)[]>) => {
    try {
      const problems = (await run()).filter((line): line is string => Boolean(line));
      lines.push({ ok: problems.length === 0, name, detail: problems });
    } catch (error) {
      lines.push({ ok: false, name, detail: [String(error)] });
    }
  };
  const is = (ok: boolean, what: string, got: unknown): string | false => !ok && `${what}: ${JSON.stringify(got)}`;

  await check('a whole visit: hello, four questions with one missed, three dotted keys, the card named wrong and then right, and home with lesson 1 next. Everything fits without scrolling', async () => {
    const it = await open('fresh');
    const wrong: (string | false)[] = [];
    const page = it.at();
    wrong.push(is(page.screen === 'first' && page.hash === '#/first' && page.h1 === 'Ridgesong' && find('.lead61')?.textContent === 'Learn to hear and name chords', 'a fresh browser opened', page), ...(await misfit('the opening page')));
    begin();
    // The picture's parts leave by their own width, so the narrow link has to be as wide as the page's column.
    const link = find('.left62 > .have79')?.getBoundingClientRect().width ?? 0;
    wrong.push(is(link >= screen().clientWidth - 41, 'the link on the page sliding out is as wide as', link));
    wrong.push(is(it.woken() > 0 && it.at().hash === '#/first?page=hello' && it.at().h1 === 'Try the keyboard' && find('.cap2')?.textContent === 'Tap any key.', 'Get started led to', it.at()));
    wrong.push(is(find<HTMLButtonElement>('#go')?.disabled === true && it.events().length === 0, 'hello before a key', kinds(it.events())), ...(await misfit('hello')));
    tap('#kb [data-m="66"]');
    wrong.push(is(it.woken() > 0 && it.sounds() === '66' && find('.cap2')?.textContent === "That was F sharp.", 'a key on hello', find('.cap2')?.textContent), ...(await misfit('hello, a key tapped')));
    tap('#go');
    // The tap that left hello must not press anything here: the first question is open and nothing is checked.
    wrong.push(is(it.at().hash === '#/first?page=questions' && find('#sheet') === null && it.at().h1 === 'Tap home, the 1' && find<HTMLButtonElement>('#go')?.disabled === true, 'Continue led to', [it.at(), find('#sheet')?.textContent]));
    wrong.push(is(find('#close') === null && find('.hint12')?.textContent?.includes('Home is C') === true, 'the first question', screen().textContent), ...(await misfit('question 1')));
    wrong.push(is(kinds(it.events()) === 'start', 'saved by Continue', kinds(it.events())));
    // Missed, so it comes back.
    tap(ANSWERS[0][1]);
    tap('#go');
    // The keys rise two frames after the fonts are known to be in.
    await breath();
    it.clock.advance(1200);
    wrong.push(is(find('.hint12')?.textContent === '', 'the hint once checked', find('.hint12')?.textContent), ...(await misfit('question 1 missed')));
    tap('#sheet #go');
    it.clock.advance(500);
    for (const question of [1, 2, 3]) {
      wrong.push(...(await misfit(`question ${question + 1}`)));
      settle(it, question);
    }
    wrong.push(is(it.at().h1 === 'Review mistakes', 'after the last question', it.at().h1), ...(await misfit('the review page')));
    it.clock.advance(1000);
    tap('#go');
    it.sounds();
    settle(it, 0);
    wrong.push(is(it.at().hash === '#/first?page=tune' && it.at().h1 === 'Tap the key with the dot', 'after the questions', it.at()), ...(await misfit('the dotted keys')));
    it.sounds();
    tap('#kb [data-m="65"]');
    wrong.push(is(find('.cap2')?.textContent === 'That was F. Try the dotted key.' && all('.dot').length === 1, 'a key with no dot', find('.cap2')?.textContent), ...(await misfit('a key with no dot')));
    tap('#kb [data-m="64"]');
    wrong.push(is(find('.sub')?.textContent === '2 to go.' && find('.cap2')?.textContent === '', 'one dot in', find('.sub')?.textContent));
    tap('#kb [data-m="62"]');
    tap('#kb [data-m="60"]');
    wrong.push(is(it.at().h1 === 'That was the start of a tune' && find('#go')?.textContent === 'Finish', 'three dots in', it.at().h1), ...(await misfit('Finish')));
    tap('#kb [data-m="72"]');
    wrong.push(is(it.sounds() === '65,64,62,60,72', 'the keys', it.heard), is(firstVisit(it.events(), WARMUP).page === 'tune', 'the place before Finish', firstVisit(it.events(), WARMUP).page));
    tap('#go');
    wrong.push(is(it.at().h1 === 'Here is the rest' && find('.opts') === null, 'Finish led to', it.at()), ...(await misfit('the card')));
    it.clock.advance(BREATH - 20);
    wrong.push(is(it.sounds() === '', 'the tune came early', it.heard));
    it.clock.advance(20);
    const tune = it.heard.filter(({ options }) => options?.shape === 'ring');
    wrong.push(is(tune.map(({ name }) => name).join() === WARMUP.tune.notes.map(([midi]) => midi).join(), 'the tune', tune));
    it.clock.advance(450);
    wrong.push(is(all('.st.lit').map((stop) => stop.dataset['i']).join() === '1', 'the stop lit for the second note', all('.st.lit').length));
    it.clock.advance(NAMES - BREATH - 450 - 20);
    wrong.push(is(find('.opts') === null, 'the names came early', true));
    it.clock.advance(40);
    wrong.push(is(it.at().h1 === 'Know this tune?' && all('.opt').length === 3, 'the names', it.at().h1), ...(await misfit('the names')));
    it.sounds();
    it.clock.advance(500);
    tap(`[data-name="${WRONG}"]`);
    wrong.push(is(it.sounds() === 'wrong' && all('.opt.no').length === 1 && find('.opts') !== null, 'a wrong name', screen().textContent), is(firstVisitOver(it.events()) === false, 'a wrong name ended the visit', kinds(it.events())));
    tap(`[data-name="${RIGHT}"]`);
    // Saved on the tap, before any of the motion.
    wrong.push(is(firstVisitOver(it.events()), 'the right name was not saved at once', kinds(it.events())), is(it.sounds() === 'card,slot', 'the right name', it.heard));
    it.clock.advance(LEAP - 20);
    wrong.push(is(find('.opt.yes62') !== null && find('.songcard14.struck62') === null && tap(`[data-name="${WRONG === 0 ? 2 : 0}"]`) === false, 'the name on its way to the card', find('.below14')?.outerHTML));
    it.clock.advance(1820);
    wrong.push(is(tap('#go') === false, 'Continue took a tap before it arrived', it.at()));
    it.clock.advance(1200);
    wrong.push(is(it.at().h1 === "That's the one" && find('.songcard14.turned.landed') !== null && find('.slots .new.in') !== null && find('.strip.in') !== null, 'the card turned', it.at().h1), ...(await misfit('the card, claimed')));
    tap('#again');
    it.clock.advance(100);
    wrong.push(is(find('.face.back .st.lit')?.dataset['i'] === '0' && find('.face.front .lit') === null, 'played again, it lit', all('.lit').map((stop) => stop.dataset['i'])));
    it.sounds();
    tap('#go');
    wrong.push(is(it.sounds() === 'slot,fill' && find('.here') === null && find('.sweep')?.getAttribute('width') === '0', 'home as the butter sets off', find('.ridge')?.outerHTML.slice(0, 200)));
    // The card is on its way to the Songbook tab, and the page that left went without it.
    wrong.push(is(all('.carried63 .face').length === 1 && all('.carried63 [id], .carried63:not([inert])').length === 0 && find('.left62 .songcard14')?.style.opacity === '0', 'the card on its way', find('.carried63')?.outerHTML.slice(0, 200)));
    wrong.push(is(find('#streak')?.className === 'chip' && all('.chip .g.down15').length === 0, 'the streak before its head start', find('#streak')?.className));
    it.clock.advance(1900);
    wrong.push(is(find('.here.plants62') !== null && find('.sweep')?.getAttribute('width') === '38' && find('#start.idle57c') === null, 'the flag planted', find('.sweep')?.outerHTML));
    it.clock.advance(450);
    wrong.push(is(it.sounds() === 'headStart' && all('.chip .g.down15').length === 1, "the streak's head start", all('.chip .g').map((key) => key.getAttribute('class'))));
    it.clock.advance(800);
    wrong.push(is(find('#streak.begun63')?.getAttribute('aria-label') === '0 day streak, one lesson starts it. Open streak' && find('#streak.on') === null, 'the streak with two keys lit', find('#streak')?.outerHTML.slice(0, 160)));
    wrong.push(is(find('#start.idle57c') !== null, 'home at rest', find('#start')?.className));
    wrong.push(is(it.at().screen === 'home' && it.at().hash === '#/' && find('.card small')?.textContent === 'Lesson 1 of 8' && find('#start')?.getAttribute('href') === '#/lesson', 'Continue led to', [it.at(), find('.card small')?.textContent]));
    // Two events saved in one millisecond have no order between them, so the list is sorted.
    const expected = 'start, findHome:C wrong, findNote:C:2 right, nameNote:C:3 right, findNote:C:5 right, findHome:C right, startTune:hot-cross-buns right, nameTune:hot-cross-buns wrong, nameTune:hot-cross-buns right, end';
    const sorted = (list: string) => list.split(', ').sort().join();
    wrong.push(is(sorted(kinds(it.events())) === sorted(expected), 'saved', kinds(it.events())), is(it.events().every((event) => event.run.kind === 'warmup' && event.run.id === it.events()[0]?.run.id), 'the runs', it.events().map((event) => event.run)));
    wrong.push(is(streakOn(it.events(), it.store.today()).current === 0 && find('#streak')?.textContent === '0', 'the streak', find('#streak')?.textContent));
    it.stop();
    return wrong;
  });

  await check('a reload opens the same page, silent, whatever page the address names', async () => {
    const wrong: (string | false)[] = [];
    const pages = [['fresh', '#/first', 'Ridgesong'], ['first-question', '#/first?page=questions', 'Tap the 2'], ['first-tune', '#/first?page=tune', 'Tap the key with the dot'], ['first-card', '#/first?page=card', 'Know this tune?']] as const;
    for (const [state, hash, h1] of pages) {
      for (const from of ['#/', ...pages.map(([, address]) => address), '#/first?page=hello', '#/first?page=nowhere']) {
        const it = await open(state, { hash: from });
        it.clock.advance(NAMES + 500);
        wrong.push(is(it.at().hash === hash && it.at().h1 === h1 && it.sounds() === '', `${state} from ${from}`, [it.at(), it.sounds()]));
        it.stop();
      }
    }
    return wrong;
  });

  await check('a visit closed partway picks up where it was: the bar, the questions left, and a name already guessed wrong', async () => {
    const it = await open('first-question');
    const wrong: (string | false)[] = [is(find('.foil60')?.style.width === '42.5%', 'the bar', find('.foil60')?.style.width)];
    settle(it, 1, false);
    settle(it, 2);
    it.reload();
    wrong.push(is(it.at().h1 === 'Tap the 5', 'reloaded with one left', it.at().h1));
    settle(it, 3);
    it.reload();
    wrong.push(is(it.at().h1 === 'Review mistakes', 'reloaded with a miss to come back', it.at().h1));
    it.clock.advance(500);
    tap('#go');
    settle(it, 1);
    playThree();
    it.reload();
    wrong.push(is(it.at().h1 === 'Tap the key with the dot' && all('.kb .on').length === 0, 'reloaded before Finish', it.at().h1));
    playThree();
    tap('#go');
    it.clock.advance(1000);
    it.reload();
    wrong.push(is(it.at().h1 === 'Know this tune?' && it.sounds() === '', 'reloaded during the tune', it.at().h1));
    it.clock.advance(500);
    tap('#again');
    wrong.push(is(it.sounds() === WARMUP.tune.notes.map(([midi]) => midi).join(), 'Play it again', it.heard));
    tap(`[data-name="${WRONG}"]`);
    it.reload();
    it.clock.advance(500);
    tap(`[data-name="${RIGHT}"]`);
    it.clock.advance(LEAP + 1000);
    wrong.push(is(it.at().h1 === "That's the one", 'named after a wrong guess and a reload', it.at().h1));
    // Closed while the card turns. The tune is saved, so home is next.
    it.reload();
    wrong.push(is(it.at().screen === 'home' && it.at().hash === '#/', 'reloaded after the claim', it.at()));
    it.stop();
    return wrong;
  });

  await check('a finished visit, and one never played by someone with a lesson done, go home from every address and from Back', async () => {
    const wrong: (string | false)[] = [];
    for (const state of ['warmed-up', 'played-before', 'lesson-3-done']) {
      for (const hash of ['#/', '#/first', '#/first?page=hello', '#/first?page=questions', '#/first?page=tune', '#/first?page=card']) {
        const it = await open(state, { hash });
        wrong.push(is(it.at().screen === 'home' && it.at().hash === '#/', `${state} at ${hash}`, it.at()));
        it.stop();
      }
    }
    const it = await open('first-card');
    it.clock.advance(500);
    tap(`[data-name="${RIGHT}"]`);
    it.clock.advance(LEAP + 2500);
    tap('#go');
    const deep = history.length;
    location.hash = '#/first?page=card';
    await breath();
    wrong.push(is(it.at().screen === 'home' && it.at().hash === '#/', 'the card by its address, finished', it.at()));
    it.stop();
    // From the opening page to home leaves one entry behind, so Back has no page of the visit to show.
    const straight = await open('fresh');
    const before = history.length;
    begin();
    tap('#kb [data-m="60"]');
    tap('#go');
    [0, 1, 2, 3].forEach((question) => settle(straight, question));
    playThree();
    tap('#go');
    straight.clock.advance(NAMES + 500);
    tap(`[data-name="${RIGHT}"]`);
    straight.clock.advance(LEAP + 1000);
    wrong.push(is(straight.at().h1 === 'You knew it', 'named at once', straight.at().h1));
    straight.clock.advance(2000);
    tap('#go');
    wrong.push(is(straight.at().screen === 'home' && history.length === before, 'entries a visit left behind', [history.length, before, deep]));
    straight.stop();
    return wrong;
  });

  await check('two tabs: a visit started in another tab is joined and not started twice, and one finished there ends here', async () => {
    const wrong: (string | false)[] = [];
    const run = { kind: 'warmup', id: 'other' } as const;
    const hello = await open('fresh');
    begin();
    hello.store.record(THEORY.id, { type: 'start', run, questions: [] });
    hello.store.record(THEORY.id, { type: 'answer', run, questionId: 'v1:findHome:C', correct: true });
    tap('#kb [data-m="60"]');
    tap('#go');
    wrong.push(is(hello.events().filter((event) => event.type === 'start').length === 1 && hello.at().h1 === 'Tap the 2', 'started in another tab', [kinds(hello.events()), hello.at().h1]));
    settle(hello, 1);
    wrong.push(is(hello.events().at(-1)?.run.id === 'other', 'the run an answer went to', hello.events().at(-1)));
    hello.stop();
    // The same, while Get started waits for sound.
    const waiting = await open('fresh', { startsIn: null });
    begin();
    waiting.store.record(THEORY.id, { type: 'start', run, questions: [] });
    waiting.clock.advance(1600);
    wrong.push(is(waiting.at().hash === '#/first?page=questions', 'started in another tab during the wait for sound', waiting.at()));
    waiting.stop();
    for (const state of ['fresh', 'first-question', 'first-tune', 'first-card']) {
      const it = await open(state);
      it.store.record(THEORY.id, { type: 'end', run, result: 'completed' });
      wrong.push(is(it.at().screen === 'home', `${state}, finished in another tab`, it.at()));
      it.stop();
    }
    return wrong;
  });

  await check('Get started waits for sound and no longer than it has to: at once when it is ready, the moment it starts, and 1.5 seconds at most', async () => {
    const wrong: (string | false)[] = [];
    /** What the page shows `after` ms into the wait. */
    const face = () => ({ h1: it.at().h1, pressed: find('#go')?.classList.contains('pressed61') === true, words: find('#go')?.textContent ?? '' });
    const held = { h1: 'Ridgesong', pressed: true, words: 'Turning sound on' };
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    let it = await open('fresh', { startsIn: 100 });
    it.clock.advance(5000);
    wrong.push(is(it.woken() === 0 && same(face(), { h1: 'Ridgesong', pressed: false, words: 'Get started' }), 'the opening page untouched', [it.woken(), face()]));
    find('.hill61')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    wrong.push(is(it.woken() === 0, 'a tap off the button', it.woken()));
    begin();
    wrong.push(is(same(face(), { h1: 'Ridgesong', pressed: true, words: 'Get started' }), 'just pressed', face()));
    it.clock.advance(99);
    const quick = face();
    it.clock.advance(50);
    wrong.push(is(quick.words === 'Get started' && it.at().h1 === 'Try the keyboard' && !screen().matches('.waking61'), 'a start of 100 ms', [quick, it.at()]));
    it.stop();

    it = await open('fresh', { startsIn: 1000 });
    begin();
    it.clock.advance(160);
    wrong.push(is(same(face(), held), 'held', face()), ...(await misfit('the opening page, held')));
    // Tapped again and again. The wait is the first tap's.
    for (let i = 0; i < 4; i += 1) {
      begin();
      it.clock.advance(200);
    }
    wrong.push(is(same(face(), held), 'held, 960 ms in', face()));
    it.clock.advance(80);
    wrong.push(is(it.at().h1 === 'Try the keyboard' && find<HTMLButtonElement>('#go')?.disabled === true && !screen().matches('.waking61') && it.sounds() === '', 'a start of 1 second', it.at()));
    it.reload();
    wrong.push(is(it.at().hash === '#/first' && it.at().h1 === 'Ridgesong', 'reloaded on the keyboard', it.at()));
    it.stop();

    it = await open('fresh', { startsIn: null });
    begin();
    it.clock.advance(1490);
    const last = face();
    it.clock.advance(50);
    wrong.push(is(same(last, held) && it.at().h1 === 'Try the keyboard', 'sound that never starts', [last, it.at()]));
    it.stop();
    return wrong;
  });

  await check('a held key plays once and presses nothing after it, and a key pressed once plays', async () => {
    const wrong: (string | false)[] = [];
    const key = (selector: string, repeat: boolean, name = 'Enter') => {
      const event = new KeyboardEvent('keydown', { key: name, repeat, bubbles: true, cancelable: true });
      (find(selector) ?? screen()).dispatchEvent(event);
      return event.defaultPrevented;
    };
    const it = await open('fresh', { startsIn: 400 });
    tap('#go', 0);
    const onHold = key('#go', true);
    it.clock.advance(450);
    wrong.push(is(onHold && key('#go', true) && it.at().h1 === 'Try the keyboard' && it.woken() > 0, 'Enter held on Get started', it.at()));
    find('#kb g[data-m="62"]')?.focus();
    key('#kb g[data-m="62"]', false, ' ');
    const held = [key('#kb g[data-m="62"]', true), key('#kb g[data-m="62"]', true, ' ')];
    wrong.push(is(it.sounds() === '62' && held.every(Boolean), 'a key held on hello', held), is(document.activeElement?.getAttribute('data-m') === '62', 'focus after it', document.activeElement?.outerHTML.slice(0, 60)));
    tap('#go', 0);
    const onQuestions = [key('#go', true), key('#kb g[data-m="60"]', true), key('#kb g[data-m="60"]', true, ' ')];
    wrong.push(is(onQuestions.every(Boolean) && it.sounds() === '' && all('.kb .on:not(.left62 *)').length === 0, 'Enter held into the questions', onQuestions));
    it.stop();
    const tune = await open('first-tune');
    find('#kb g[data-m="64"]')?.focus();
    for (const midi of [64, 62, 60]) {
      wrong.push(is(document.activeElement?.getAttribute('data-m') === `${midi}` && document.activeElement.getAttribute('aria-label')?.includes('the key with the dot') === true, 'focus on the dotted key', document.activeElement?.outerHTML.slice(0, 120)));
      key(`#kb g[data-m="${midi}"]`, false);
    }
    wrong.push(is(document.activeElement?.id === 'go' && document.activeElement.textContent === 'Finish', 'focus after the third', document.activeElement?.outerHTML.slice(0, 60)), is(key('#go', true), 'Enter held onto Finish', false));
    tune.stop();
    const card = await open('first-card');
    card.clock.advance(500);
    tap(`[data-name="${WRONG}"]`, 0);
    wrong.push(is(document.activeElement instanceof HTMLElement && document.activeElement.matches('.opt:not(.no)'), 'focus after a wrong name', document.activeElement?.outerHTML.slice(0, 60)));
    tap(`[data-name="${RIGHT}"]`, 0);
    card.clock.advance(LEAP + 1000);
    wrong.push(is(document.activeElement === find('h1') && key('#go', true), 'focus while the card turns', document.activeElement?.outerHTML.slice(0, 60)));
    card.clock.advance(1500);
    wrong.push(is(document.activeElement?.id === 'go', 'focus once Continue is there', document.activeElement?.outerHTML.slice(0, 60)));
    card.stop();
    return wrong;
  });

  await check('a tap meant for what was there before is ignored: the names as they arrive, and the buttons after the claim', async () => {
    const it = await open('first-tune');
    playThree();
    tap('#go');
    it.clock.advance(NAMES + 300);
    tap(`[data-name="${WRONG}"]`);
    const early = all('.opt.no').length;
    it.clock.advance(300);
    tap(`[data-name="${WRONG}"]`);
    const wrong = [is(early === 0 && all('.opt.no').length === 1, 'a name tapped as it arrived, and after', [early, all('.opt.no').length])];
    tap(`[data-name="${RIGHT}"]`);
    tap('#again');
    it.clock.advance(LEAP + 1500);
    wrong.push(is(find('.songcard14.turned') !== null && !it.heard.slice(-3).some(({ options }) => options?.shape === 'ring'), 'Play it again pressed as the card turned', it.heard.slice(-3)));
    it.stop();
    return wrong;
  });

  await check('pictures wait for a late sound, and with the sound off everything still goes on', async () => {
    const it = await open('first-tune', { latency: 0.25, startsIn: null });
    playThree();
    tap('#go');
    it.clock.advance(BREATH + 240);
    const before = all('.st.lit').length;
    it.clock.advance(40);
    const wrong = [is(before === 0 && find('.st.lit')?.dataset['i'] === '0', 'the first stop', before)];
    it.clock.advance(NAMES + 1000);
    tap(`[data-name="${RIGHT}"]`);
    it.clock.advance(LEAP + 1100);
    const turned = find('.songcard14.landed') !== null;
    it.clock.advance(100);
    wrong.push(is(!turned && find('.songcard14.landed') !== null, 'the card landed', turned));
    it.clock.advance(2000);
    tap('#go');
    wrong.push(is(it.at().screen === 'home', 'the end', it.at()));
    it.stop();
    return wrong;
  });

  await check('with less motion asked for, the card turns with no shake, at the same moment as its sound', async () => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (query) => (query.includes('reduced-motion') ? ({ matches: true } as MediaQueryList) : real(query));
    try {
      const it = await open('first-card');
      it.clock.advance(500);
      tap(`[data-name="${RIGHT}"]`);
      const shook = find('.songcard14.shaking') !== null;
      it.clock.advance(850);
      const early = find('.songcard14.turned') !== null;
      it.clock.advance(100);
      const landed = find('.songcard14.turned.landed') !== null;
      it.stop();
      return [is(!shook && !early && landed, 'shook, turned early, landed', [shook, early, landed])];
    } finally {
      window.matchMedia = real;
    }
  });

  await check('a screen reader hears each step, and the card shows it one face at a time', async () => {
    const said = () => [...document.querySelectorAll('.liveline')].map((line) => line.textContent).join('');
    const faces = () => all('.songcard14 .face').map((face) => face.getAttribute('aria-hidden')).join();
    const it = await open('first-tune');
    const wrong: (string | false)[] = [];
    tap('#kb [data-m="65"]');
    it.clock.advance(200);
    wrong.push(is(said().includes('Try the dotted key.'), 'a key with no dot', said()));
    playThree();
    it.clock.advance(200);
    wrong.push(is(said().includes('Finish to hear the rest.'), 'the third key', said()));
    tap('#go');
    it.clock.advance(200);
    wrong.push(is(said() === 'Here is the rest.' && faces() === ',true', 'the card', [said(), faces()]));
    it.clock.advance(NAMES + 500);
    wrong.push(is(said() === 'Know this tune?', 'the names', said()));
    tap(`[data-name="${WRONG}"]`);
    it.clock.advance(200);
    wrong.push(is(said() === `Not ${WARMUP.tune.names[WRONG]}. Pick again.`, 'a wrong name', said()));
    tap(`[data-name="${RIGHT}"]`);
    it.clock.advance(LEAP + 1200);
    wrong.push(is(said() === "That's the one. Hot Cross Buns is in your songbook." && faces() === 'true,', 'the right name', [said(), faces()]));
    it.stop();
    return wrong;
  });
  return lines;
};
