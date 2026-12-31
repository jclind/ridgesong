/**
 * Home, the pages after a lesson, and the streak page, in the real shell, over seeded
 * progress and a clock the script moves. `run.mjs` opens this at each phone size and reads
 * the results. `lesson.ts` plays the way from a lesson to home. This holds the cases a
 * lesson played straight through doesn't reach: no lesson played, a streak lost, a freeze
 * used, the checkpoint, midnight, a reload, and an old address.
 */
import '../../../src/screens.css';
import '../../../src/app.css';
import type { Haptics, Sound } from '../../../src/core/controller';
import { createHandoff } from '../../../src/core/handoff';
import { STORAGE_KEY } from '../../../src/core/storage';
// The theory course on its own, with no course beside it. `reading.mjs` checks the two together.
import { THEORY as WHOLE } from '../../../src/courses/theory';
import { createFakeClock } from '../../../src/dev/clocks';
import { memoryBackend } from '../../../src/dev/memory-backend';
import { seed } from '../../../src/dev/seed';
import { homeMount } from '../../../src/home';
import type { Finished } from '../../../src/lesson/next';
import { lessonEndMount } from '../../../src/lesson-end';
import { startShell } from '../../../src/shell';
import { CUE_TIMES } from '../../../src/sound/cues';
import { createStore } from '../../../src/store/store';
import { streakMount } from '../../../src/streak';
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
    proveHome(): Promise<Line[]>;
  }
}

/** Ten to midnight on a Wednesday. */
const LATE = Date.parse('2026-12-09T23:50:00Z');
const NOON = Date.parse('2026-12-09T12:00:00Z');
const MINUTE = 60_000;

window.proveHome = async () => {
  const lines: Line[] = [];
  const app = document.querySelector<HTMLElement>('#app') as HTMLElement;
  const screen = () => app.querySelector<HTMLElement>('.screen') as HTMLElement;
  const find = <T extends HTMLElement>(selector: string) => screen().querySelector<T>(selector);
  const all = (selector: string) => [...screen().querySelectorAll<HTMLElement>(selector)];
  const tap = (selector: string) => find(selector)?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));

  /** The app over a seeded state, `at` epoch milliseconds. */
  const open = async (state: string, { at = NOON, hash = '#/', note = false, first = true, course = THEORY } = {}) => {
    const { text } = await seed(state, { course, now: at, timeZone: 'UTC' });
    const clock = createFakeClock(at);
    const store = await createStore({ backend: memoryBackend(text === null ? {} : { [STORAGE_KEY]: text }), now: () => clock.now(), timeZone: 'UTC', locks: null });
    const ends = store.events(course.id).filter((event) => event.type === 'end' && event.run.kind === 'lesson');
    const run = ends.at(-1)?.run.id ?? '';
    const heard: string[] = [];
    const woken: number[] = [];
    const cue = (name: string) => () => void heard.push(name);
    const sound = (): Sound => ({
      wake: () => void woken.push(clock.elapsed()), awake: true, now: () => clock.elapsed() / 1000, hush: () => {}, latency: () => 0, note: cue('note'),
      cues: { right: cue('right'), wrong: cue('wrong'), fill: cue('fill'), card: cue('card'), slot: cue('slot'), chip: cue('chip'), headStart: cue('headStart'), five: cue('five'), stats: cue('stats'), streak: cue('streak'), week: cue('week'), barFull: cue('barFull'), reveal: cue('reveal'), climb: cue('climb'), lanterns: cue('lanterns'), beat: cue('beat'), question: cue('question'), times: CUE_TIMES },
    });
    const haptics: Haptics = { tap: () => {}, notify: () => {}, play: (name) => void heard.push(`felt ${name}`), stop: () => {} };
    const finished = createHandoff<Finished>();
    if (note) finished.leave({ run, firstToday: first });
    history.replaceState(null, '', hash.replace('RUN', run));
    const lesson = () => () => {};
    const screens = { lesson, home: homeMount({ course, finished }), 'lesson-end': lessonEndMount({ course, finished }), streak: streakMount({ course }) };
    const shell = startShell({ win: window, app, sound, store, clock, screens, haptics });
    return { clock, store, shell, heard, woken, run, finished };
  };
  const chip = () => ({ on: find('#streak')?.classList.contains('on') ?? null, count: find('#streak')?.textContent?.trim() ?? '', said: find('#streak')?.getAttribute('aria-label') ?? '' });
  /** How far the ridge's butter reaches. */
  const butter = () => {
    const flag = find('.ridge .here circle')?.getAttribute('cx');
    const edge = find('.ridge .sweep')?.getAttribute('width');
    return edge && edge === flag ? 'to the flag' : `${edge} px, with the flag at ${flag}`;
  };
  const card = () => ({ small: find('.card small')?.textContent, title: find('.card h2')?.textContent, button: find('#start')?.textContent, href: find('#start')?.getAttribute('href') ?? '', ring: find('#start.idle57c') !== null });
  /** What doesn't fit: the page running sideways, or part of it out of reach or under the header. */
  const misfit = async (): Promise<string[]> => {
    // Measured at rest, not on the way in.
    document.getAnimations().forEach((animation) => { if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish(); });
    const wrong: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > window.innerWidth) wrong.push(`${root.scrollWidth} px wide in a window of ${window.innerWidth}`);
    window.scrollTo(0, root.scrollHeight);
    const header = find('.hdr60')?.getBoundingClientRect();
    if (header && Math.round(header.top) !== 0) wrong.push(`scrolled down, the header is at ${header.top}`);
    window.scrollTo(0, 0);
    for (const el of all('a, button, h1, h2, small, .score95, .row95, .ridge, .ldweek, .bigkeys, .week32 svg')) {
      const box = el.getBoundingClientRect();
      // The cards of the sections beside this one wait out of sight.
      if (box.width === 0 || getComputedStyle(el).visibility === 'hidden' || el.getAttribute('aria-hidden') === 'true') continue;
      if (box.left < -0.5 || box.right > window.innerWidth + 0.5) wrong.push(`${el.tagName} "${el.textContent?.trim().slice(0, 20)}" runs from ${box.left} to ${box.right}`);
      if (box.bottom + window.scrollY > root.scrollHeight + 0.5) wrong.push(`${el.tagName} "${el.textContent?.trim().slice(0, 20)}" ends below the page`);
      el.scrollIntoView({ block: 'center' });
      const now = el.getBoundingClientRect();
      const under = document.elementFromPoint(now.x + now.width / 2, now.y + now.height / 2);
      if (el.matches('a, button') && under && !el.contains(under)) wrong.push(`${el.tagName} "${el.textContent?.trim().slice(0, 20)}" is under ${under.tagName}.${under.getAttribute('class') ?? ''}`);
    }
    window.scrollTo(0, 0);
    return wrong;
  };
  /** One case: opens it, reads problems, and closes the app again. */
  const check = async (name: string, run: () => Promise<readonly (string | false)[]>) => {
    try {
      const problems = (await run()).filter((line): line is string => Boolean(line));
      lines.push({ ok: problems.length === 0, name, detail: problems });
    } catch (error) {
      lines.push({ ok: false, name, detail: [String(error)] });
    }
  };
  const is = (ok: boolean, what: string, got: unknown): string | false => !ok && `${what}: ${JSON.stringify(got)}`;

  await check('someone who has only finished the first visit: home has lesson 1, no note lit, and a streak of 0, and the streak page has nothing missed and nothing to play', async () => {
    const { shell, clock, heard } = await open('warmed-up');
    const home = [is(chip().count === '0' && chip().on === false, 'the chip', chip()), is(card().small === 'Lesson 1 of 8' && card().button === 'Complete your streak' && card().href === '#/lesson' && card().ring, 'the card', card()), is(all('.ridge [data-m]').length === 0, 'stops lit', all('.ridge [data-m]').length), is(butter() === 'to the flag', 'the butter', butter())];
    home.push(...(await misfit()));
    home.push(is(document.documentElement.scrollHeight <= window.innerHeight, 'home is taller than the screen', document.documentElement.scrollHeight));
    clock.advance(500);
    tap('#streak');
    const page = [is(find('h1')?.textContent === '0 day streak', 'the streak page', find('h1')?.textContent), is(all('button.week32').length === 0, 'weeks to tap', all('button.week32').length), is(find('#start')?.textContent === 'Start lesson 1', 'its button', find('#start')?.textContent), is(all('.week32 rect[stroke-dasharray]').length === 27, 'dashed days', all('.week32 rect[stroke-dasharray]').length)];
    page.push(...(await misfit()));
    tap('#back');
    await new Promise((done) => setTimeout(done, 50));
    page.push(is(shell.current().name === 'home', 'Back went to', shell.current()), is(heard.length === 0, 'it played', heard));
    shell.stop();
    return [...home, ...page];
  });

  // The other checks here run on a course of one section, whose cards each say one line. The course a learner
  // has says two lines on some, and every card is as tall as the tallest.
  await check('home with every section of the course fits the screen, with nothing to scroll: a card that says two lines makes every card as tall', async () => {
    const { shell } = await open('lesson-3-next', { course: WHOLE });
    const wrong: (string | false)[] = [...(await misfit())];
    // Up to 406 px wide the longest card says two lines, and the stylesheet's rule for that width has the same number.
    const tall = Math.max(...all('.track69 > .card h2').map((line) => line.getBoundingClientRect().height));
    wrong.push(is(tall > 40 === window.innerWidth <= 406, 'the cards that say two lines', [tall, window.innerWidth]));
    wrong.push(is(document.documentElement.scrollHeight <= window.innerHeight, 'home is taller than the screen', [document.documentElement.scrollHeight, window.innerHeight]));
    shell.stop();
    return wrong;
  });

  await check('a double tap does not land on Start, and a tap a moment later does', async () => {
    const { shell, clock } = await open('lesson-3-next');
    // A tap that gets through starts the press.
    const pressed = () => find('.moves93') !== null;
    clock.advance(300);
    tap('#start');
    const early = pressed();
    clock.advance(300);
    tap('#start');
    const later = pressed();
    shell.stop();
    return [is(!early && later, 'taps that got through', [early, later])];
  });

  const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
  /** Runs `run` as for someone who asked their device for less motion. */
  const still = async (run: () => Promise<readonly (string | false)[]>) => {
    const real = window.matchMedia;
    window.matchMedia = (query) => (query.includes('reduced-motion') ? ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} } as unknown as MediaQueryList) : real.call(window, query));
    try {
      return await run();
    } finally {
      window.matchMedia = real;
    }
  };
  /** The box the moves between home and a lesson play in. */
  const box = () => screen().querySelector<HTMLElement>(':scope > .moves93');
  const held = () => [...screen().children].filter((part) => part !== box()).every((part) => (part as HTMLElement).inert);

  await check('Start presses in before the lesson opens: sound is woken inside the tap, home takes no tap meanwhile, the lesson is drawn 0.08 s later under home, which is kept over it in the box until the window has grown, and with less motion asked for it opens at once', async () => {
    const wrong: (string | false)[] = [];
    const { shell, clock, woken } = await open('lesson-3-next');
    clock.advance(600);
    tap('#start');
    wrong.push(is(screen().dataset['screen'] === 'home' && box()?.querySelector('.twin93')?.textContent === 'Continue' && box()?.querySelector('.ink93') !== null && held() && woken.length === 1 && find('#start')?.style.visibility === 'hidden', 'pressed', [screen().dataset['screen'], box()?.innerHTML.slice(0, 200), held(), woken]));
    tap('#start');
    wrong.push(is(screen().querySelectorAll('.moves93').length === 1, 'a second tap', screen().querySelectorAll('.moves93').length));
    clock.advance(70);
    wrong.push(is(screen().dataset['screen'] === 'home', 'before the button is down', screen().dataset['screen']));
    clock.advance(20);
    wrong.push(is(screen().dataset['screen'] === 'lesson' && location.hash.startsWith('#/lesson') && box() !== null && screen().lastElementChild === box(), 'the lesson, under the box', [screen().dataset['screen'], location.hash, box() !== null]));
    // Home's parts are in a copy of the screen in the box, which takes no tap, and the lesson's own parts are held by nothing.
    const kept = box()?.querySelector<HTMLElement>(':scope > .left93');
    wrong.push(is(kept?.dataset['screen'] === 'home' && kept.id === '' && kept.querySelector('#start') !== null && box()?.inert === true && app.querySelectorAll(':scope > .screen').length === 1, 'home, kept over the lesson', [kept?.outerHTML.slice(0, 120), app.querySelectorAll(':scope > .screen').length]));
    wrong.push(is(![...screen().children].some((part) => part !== box() && (part as HTMLElement).inert) && screen().querySelector(':scope > :not(.moves93) #start') === null, 'the lesson under it', [...screen().children].map((part) => `${part.className}:${String((part as HTMLElement).inert)}`)));
    // The window grows and the box goes by its own time.
    for (let i = 0; i < 100 && box(); i += 1) await wait(20);
    wrong.push(is(box() === null && find('.left93') === null && find('#start') === null, 'the box was left', box()?.outerHTML.slice(0, 120)));
    shell.stop();
    wrong.push(...(await still(async () => {
      const calm = await open('lesson-3-next');
      calm.clock.advance(600);
      tap('#start');
      const none = box() === null;
      for (let i = 0; i < 50 && screen().dataset['screen'] !== 'lesson'; i += 1) await wait(20);
      const led = screen().dataset['screen'];
      calm.shell.stop();
      return [is(none && led === 'lesson', 'with less motion', [none, led])];
    })));
    return wrong;
  });

  await check("Continue on the streak page takes its notes home: they build for 1.1 s over a page that takes no tap, home is drawn as the keys let go with its stop marked for them, the stop inks as the last note lands, and with less motion asked for home opens at once", async () => {
    const wrong: (string | false)[] = [];
    const address = '#/lesson-end?run=RUN&day=first&page=streak';
    const { shell, clock, heard } = await open('lesson-3-done', { hash: address, note: true });
    clock.advance(4000);
    const count = () => box()?.querySelectorAll('.flies93').length;
    const mark = () => screen().querySelector('[data-lands]');
    wrong.push(is(all('.notes93 .n').length === 7 && all('.sparks25').length === 0, 'the notes round the icon', all('.notes93 .n').length));
    tap('#ldgo');
    wrong.push(is(screen().dataset['screen'] === 'lesson-end' && count() === 7 && box()?.querySelector('.keys93 .bigkeys') !== null && held(), 'the build', [screen().dataset['screen'], count(), held()]));
    clock.advance(1090);
    wrong.push(is(screen().dataset['screen'] === 'lesson-end', 'before the keys let go', screen().dataset['screen']));
    clock.advance(20);
    wrong.push(is(screen().dataset['screen'] === 'home' && location.hash === '#/' && mark()?.matches('.ridge .stop[data-i="2"] .dot') === true && mark()?.getAttribute('fill') === 'var(--paper)' && screen().lastElementChild === box() && count() === 7 && !held(), 'home, as the keys let go', [screen().dataset['screen'], mark()?.outerHTML, count(), held()]));
    // The last of seven notes lands 1650 ms after home is drawn, and the stop's sound starts 60 ms before that.
    clock.advance(1560);
    const before = [heard.includes('fill'), mark()?.getAttribute('fill')];
    clock.advance(40);
    const after = [heard.includes('fill'), screen().querySelector('.ridge .stop[data-i="2"] .dot')?.getAttribute('fill')];
    wrong.push(is(before.join() === 'false,var(--paper)' && after.join() === 'true,var(--ink)', 'the ink, with the last note', [before, after]));
    clock.advance(6000);
    wrong.push(is(chip().on === true && heard.filter((one) => !one.startsWith('felt')).join() === 'streak,fill,chip' && find('#start.idle57c') !== null, 'home at rest', [chip(), heard]));
    // The box goes by its own time, once the last ring has left the stop, if home has not drawn itself again first.
    for (let i = 0; i < 250 && box(); i += 1) await wait(20);
    wrong.push(is(box() === null, 'the box was left', box()?.outerHTML.slice(0, 120)));
    shell.stop();
    wrong.push(...(await still(async () => {
      const calm = await open('lesson-3-done', { hash: address, note: true });
      calm.clock.advance(4000);
      tap('#ldgo');
      const at = [screen().dataset['screen'], box() === null, mark() === null].join();
      calm.clock.advance(400);
      const inked = screen().querySelector('.ridge .stop[data-i="2"] .dot')?.getAttribute('fill');
      calm.shell.stop();
      return [is(at === 'home,true,true' && inked === 'var(--ink)', 'with less motion', [at, inked])];
    })));
    return wrong;
  });

  await check('a lit stop sounds its note and one that is not lit does nothing', async () => {
    const { shell, heard } = await open('lesson-3-next');
    all('.ridge .stop').forEach((stop) => stop.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    shell.stop();
    return [is(heard.join() === 'note,note', 'heard', heard)];
  });

  /** A drag of `dx` px by `dy`, from the middle of something, in 12 steps over 240 ms. Says whether the click that ends a mouse's drag got through. */
  const drag = (clock: ReturnType<typeof createFakeClock>, on: string, dx: number, dy = 0, held = () => {}) => {
    const el = find(on) as HTMLElement;
    const box = el.getBoundingClientRect();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    const send = (type: string, k: number) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, isPrimary: true, pointerId: 1, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x + dx * k, clientY: y + dy * k }));
    send('pointerdown', 0);
    for (let i = 1; i <= 12; i += 1) {
      clock.advance(20);
      send('pointermove', i / 12);
    }
    held();
    send('pointerup', 1);
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 });
    const stop = (event: Event) => event.preventDefault();
    let through = false;
    const seen = (event: Event) => { through = !event.defaultPrevented; stop(event); };
    document.addEventListener('click', seen);
    el.dispatchEvent(click);
    document.removeEventListener('click', seen);
    clock.advance(1600);
    return through;
  };
  /** The section home is showing, by its key, its card, its dot, and where its land and card stand. */
  const shown = () => {
    const seen = all('.track69 > .card').filter((one) => getComputedStyle(one).visibility !== 'hidden');
    const dots = all('.dots69 i');
    const left = seen[0]?.getBoundingClientRect().left ?? NaN;
    return [find('#course > span')?.textContent, seen.length, seen[0]?.querySelector('small')?.textContent, dots.findIndex((dot) => dot.classList.contains('on')), Math.round(left - (find('.range69')?.getBoundingClientRect().left ?? 0))].join(' | ');
  };
  const FIRST = 'Three chords in C | 1 | Lesson 3 of 8 | 0 | 20';
  const SECOND = 'Key of G | 1 | Section 2 | 1 | 20';
  const THIRD = 'Key of D | 1 | Section 3 | 2 | 20';

  await check('home goes along the range: a drag on the land or the card goes one section, a short one and one up or down go nowhere, and no drag presses anything', async () => {
    const { shell, clock, heard } = await open('lesson-3-next');
    const wrong: (string | false)[] = [];
    const see = (want: string, what: string) => wrong.push(is(shown() === want, what, shown()));
    see(FIRST, 'at first');
    clock.advance(600);
    wrong.push(is(!drag(clock, '.ridge', -20) && shown() === FIRST, 'a short drag', shown()));
    drag(clock, '.ridge', -8, -120);
    see(FIRST, 'a drag up');
    drag(clock, '.sky69', 120);
    see(FIRST, 'past the first');
    wrong.push(is(!drag(clock, '#start', -60), 'a drag on Start pressed it', null));
    see(SECOND, 'a drag on Start');
    wrong.push(is(shell.current().name === 'home' && find('.ridge')?.getAttribute('aria-hidden') === 'true', 'left home', shell.current()), ...(await misfit()));
    let land = NaN;
    drag(clock, '.sky69', -900, 0, () => (land = (find('.sky69')?.getBoundingClientRect().left ?? 0) - (find('.land69')?.getBoundingClientRect().left ?? 0)));
    // On a short screen the land is narrower than the sky, and in the middle of it.
    const [sky, own] = ['.sky69', '.land69'].map((one) => find(one)?.getBoundingClientRect().width ?? 0) as [number, number];
    const far = (2 * own * 540) / 390 - (sky - own) / 2;
    wrong.push(is(Math.abs(land - far) < 1, 'the farthest one drag took it, in px', [land, far]));
    see(THIRD, 'a long drag');
    drag(clock, '.dots69', 45);
    see(SECOND, 'a drag back');
    drag(clock, '.sky69', 200);
    see(FIRST, 'home again');
    wrong.push(is(find('.ridge')?.hasAttribute('aria-hidden') === false && card().ring && heard.every((one) => one === 'felt tap'), 'at rest again', [card(), heard]));
    shell.stop();
    return wrong;
  });

  await check('the range goes by the arrow keys, the dots, and the button back, which a double tap does not turn into Start', async () => {
    const { shell, clock } = await open('lesson-3-next');
    const wrong: (string | false)[] = [];
    const see = (want: string, what: string) => { clock.advance(1600); wrong.push(is(shown() === want, what, shown())); };
    const key = (name: string) => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
    const back = () => all('.away69 button').find((one) => getComputedStyle(one).visibility !== 'hidden');
    wrong.push(is(find('#before')?.ariaDisabled === 'true' && find('#after')?.getAttribute('aria-label') === 'Section 2, key of G', 'the dots at the first', find('.dots69')?.innerHTML));
    tap('#after');
    see(SECOND, 'a tap on the dots');
    tap('#before');
    see(FIRST, 'a tap back');
    find('#start')?.focus();
    key('ArrowRight');
    see(SECOND, 'the right arrow');
    wrong.push(is(document.activeElement === back(), 'the focus', document.activeElement?.outerHTML));
    key('ArrowRight');
    see(THIRD, 'the right arrow again');
    let went = 0;
    const count = (event: Event) => { if (!event.defaultPrevented && event.target instanceof Element && event.target.closest('#start')) went += 1; event.preventDefault(); };
    document.addEventListener('click', count);
    back()?.click();
    clock.advance(350);
    tap('#start');
    see(FIRST, 'the button back');
    wrong.push(is(went === 0, 'a double tap pressed Start', went));
    document.removeEventListener('click', count);
    tap('#start');
    wrong.push(is(find('.moves93') !== null, 'Start after it', find('.moves93')));
    shell.stop();
    // Start is on its way into the lesson, so the far end of the range is seen from home opened again.
    const far = await open('lesson-3-next');
    find('#start')?.focus();
    for (let i = 0; i < 15; i += 1) { key('ArrowRight'); far.clock.advance(1600); }
    wrong.push(is(shown() === 'Key of D minor | 1 | Section 12 | 11 | 20' && find('#after')?.ariaDisabled === 'true', 'the last', shown()), ...(await misfit()));
    far.shell.stop();
    return wrong;
  });

  await check('a finished lesson plays with home held still, and only then can it be dragged', async () => {
    const { shell, clock } = await open('lesson-3-done', { note: true });
    clock.advance(500);
    drag(clock, '.sky69', -200);
    const during = shown();
    clock.advance(6000);
    drag(clock, '.sky69', -200);
    const after = shown();
    shell.stop();
    return [is(during.startsWith('Three chords in C | 1 | Lesson 4'), 'while it played', during), is(after === SECOND, 'after', after)];
  });

  await check('home left open past midnight turns over, and so does the streak page: the keys go gray, the count stays, and after the freezes run out it is 0', async () => {
    const { shell, clock, heard } = await open('lesson-3-done', { at: LATE });
    const before = chip();
    clock.advance(11 * MINUTE);
    const after = chip();
    shell.nav.go({ name: 'streak' });
    const open39 = find('.open39') !== null && find('#start')?.textContent === 'Start lesson 4' && !find('h1')?.classList.contains('on');
    clock.advance(24 * 60 * MINUTE);
    const nextDay = find('h1')?.textContent;
    const frozen = all('.week32 rect[fill="#B9B8AF"]').length;
    clock.advance(3 * 24 * 60 * MINUTE);
    const lost = find('h1')?.textContent;
    shell.stop();
    return [is(before.on === true && before.count === '3', 'before midnight', before), is(after.on === false && after.count === '3' && after.said.includes('today to go'), 'after midnight', after), is(open39, 'the streak page after midnight', screen().textContent), is(nextDay === '3 day streak' && frozen === 1, 'a day missed', [nextDay, frozen]), is(lost === '0 day streak', 'four days missed', lost), is(heard.length === 0, 'it played', heard)];
  });

  await check('a lesson finished elsewhere, such as in another tab, shows on home as it is saved', async () => {
    const { shell, store } = await open('lesson-3-next');
    const before = card().small;
    store.record(THEORY.id, { type: 'end', run: { kind: 'lesson', id: 'elsewhere', section: 'three-chords', lesson: 'four-chord' }, result: 'completed' });
    const after = card().small;
    shell.stop();
    return [is(before === 'Lesson 3 of 8' && after === 'Lesson 4 of 8' && chip().on === null, 'the card', [before, after])];
  });

  await check('a freeze used keeps the count, and the day it covered is gray on the streak page', async () => {
    const { shell } = await open('freeze-used');
    const home = chip();
    shell.nav.go({ name: 'streak' });
    const week = all('.week32').at(-1)?.getAttribute('aria-label') ?? '';
    const grays = all('.week32 rect[fill="#B9B8AF"]').length;
    const wrong = await misfit();
    shell.stop();
    return [is(home.count === '3' && home.on === false, 'the chip', home), is(grays === 1 && week.includes('1 rest day'), 'the week', [grays, week]), ...wrong];
  });

  await check('a lost streak is 0, with the card still there to start again', async () => {
    const { shell } = await open('streak-lost');
    const home = [is(chip().count === '0' && chip().on === false, 'the chip', chip()), is(card().button === 'Continue', 'the card', card())];
    shell.stop();
    return home;
  });

  await check('a week plays its days, a held key plays it once, and the live region says it', async () => {
    const { shell, clock, heard } = await open('lesson-3-done');
    shell.nav.go({ name: 'streak' });
    tap('button.week32');
    clock.advance(60);
    const dark = all('button.week32 rect').filter((rect) => rect.style.fill !== '').length;
    const repeat = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true });
    find('button.week32')?.dispatchEvent(repeat);
    const said = document.querySelector('.liveline')?.textContent;
    clock.advance(2000);
    const left = all('button.week32 rect').filter((rect) => rect.style.fill !== '').length;
    shell.stop();
    return [is(heard.join() === 'week', 'heard', heard), is(dark === 1 && left === 0, 'keys dark during and after', [dark, left]), is(repeat.defaultPrevented, 'a repeat got through', repeat.key), is(said === 'This week: 3 days.', 'said', said)];
  });

  await check('at the checkpoint, the flag is on the last stop and the card starts it, and after a failed try home is the same', async () => {
    const before = await open('checkpoint-next');
    const untried = [card(), find('.ridge')?.innerHTML];
    before.shell.nav.go({ name: 'streak' });
    const streak = find('#start')?.textContent;
    before.shell.stop();
    const { shell } = await open('checkpoint-failed');
    const home = [is(JSON.stringify([card(), find('.ridge')?.innerHTML]) === JSON.stringify(untried), 'after a failed try', [card(), untried[0]]), is(all('.ridge [data-m]').length === 7 && find('.ridge .here') !== null, 'the ridge', all('.ridge [data-m]').length), ...(await misfit())];
    home.push(is(card().small === 'Lesson 8 of 8' && card().title === 'Checkpoint' && card().button === 'Take the checkpoint', 'the card names it', card()), is(streak === 'Start lesson 8', "the streak page's button", streak), is(chip().on === true, "a failed try is the day's lesson", chip()));
    shell.stop();
    return home;
  });

  await check('with every stop done and today done, the ridge is full, there is no flag, and the button is the quiet one', async () => {
    const { shell } = await open('section-done');
    const home = [is(card().small === 'Until section 2 is ready' && !card().ring && find('#start')?.classList.contains('ghost') === true, 'the card', card()), is(all('.ridge [data-m]').length === 8 && find('.ridge .here') === null && find('.sweep')?.getAttribute('width') === '400', 'the ridge', all('.ridge [data-m]').length), is(chip().on === true, 'the chip', chip()), ...(await misfit())];
    shell.stop();
    return home;
  });

  await check('home plays a finished lesson once: the stop, the butter, then the chip, with no ring until they end, and opened again it plays nothing', async () => {
    const { shell, clock, heard } = await open('lesson-3-done', { note: true });
    const start = [all('.ridge [data-m]').length, chip().count, card().ring];
    clock.advance(400);
    const inked = find('.stop.pop35') !== null && find('.halo35') !== null;
    clock.advance(2000);
    const flagged = find('.ridge .here') !== null && all('.ridge [data-m]').length === 3 && chip().on === false && butter() === 'to the flag';
    clock.advance(900);
    const lit = chip().on;
    clock.advance(2000);
    const end = [chip().count, card().ring];
    const first = heard.join();
    shell.nav.go({ name: 'streak' });
    shell.nav.go({ name: 'home' });
    clock.advance(6000);
    shell.stop();
    return [is(JSON.stringify(start) === '[2,"2",false]', 'at first', start), is(inked, 'the stop did not pop', inked), is(flagged, 'the flag had not landed alone', flagged), is(lit === true, 'the chip', lit), is(JSON.stringify(end) === '["3",true]', 'at rest', end), is(first === 'fill,felt homeRun,chip,felt chipLit' && heard.join() === first, 'heard', heard)];
  });

  await check("home after a second lesson the same day lights no chip, and after yesterday's lights none either", async () => {
    const second = await open('lesson-3-done', { note: true, first: false });
    second.clock.advance(6000);
    second.shell.stop();
    const late = await open('lesson-3-done', { at: LATE, hash: '#/lesson-end?run=RUN&day=first&page=streak', note: true });
    late.clock.advance(9 * MINUTE + 50_000);
    // Continue comes the day after the lesson.
    late.clock.advance(MINUTE);
    tap('#ldgo');
    late.clock.advance(6000);
    const yesterday = chip();
    late.shell.stop();
    return [is(second.heard.join() === 'fill,felt homeRun', 'after a second lesson', second.heard), is(!late.heard.includes('chip') && yesterday.on === false && yesterday.count === '3', 'after midnight', [late.heard, yesterday])];
  });

  await check('the stats and the streak fit, and reloaded each stands at rest with no sound and Continue ready', async () => {
    const wrong: (string | false)[] = [];
    const stats = await open('lesson-3-done', { hash: '#/lesson-end?run=RUN&day=first' });
    wrong.push(is(find('.ld.settled') !== null && find('.go12')?.inert === false && find('.score95 .sr')?.textContent === '19 XP', 'the stats', screen().textContent), ...(await misfit()));
    if (document.documentElement.scrollHeight > window.innerHeight) wrong.push(`the stats page is ${document.documentElement.scrollHeight} px tall`);
    tap('#ldgo');
    wrong.push(is(stats.woken.length === 1, 'sound woken inside the tap on Continue', stats.woken));
    stats.clock.advance(200);
    wrong.push(is(location.hash.includes('page=streak') && stats.heard.join() === 'streak,felt streak', 'Continue on the stats', [location.hash, stats.heard]));
    stats.shell.stop();
    const streak = await open('lesson-3-done', { hash: '#/lesson-end?run=RUN&day=first&page=streak' });
    wrong.push(is(find('.ld.settled') !== null && find('.go12')?.inert === false && find('.roll.on') !== null && find('.bigkeys.lit') !== null && all('.wait22.in').length === 2 && find('.ldweek rect:nth-child(3)')?.getAttribute('fill') === 'var(--butter)', 'the streak', screen().innerHTML.slice(0, 300)), ...(await misfit()));
    if (document.documentElement.scrollHeight > window.innerHeight) wrong.push(`the streak page is ${document.documentElement.scrollHeight} px tall`);
    streak.clock.advance(8000);
    wrong.push(is(streak.heard.length === 0, 'reloaded, it played', streak.heard));
    streak.shell.stop();
    return wrong;
  });

  await check("the streak's icon floats once its page has come in: up 6 px and back from where it rests, with nothing but its notes moving beside it, and both hold while the page is hidden", async () => {
    const wrong: (string | false)[] = [];
    const address = '#/lesson-end?run=RUN&day=first&page=streak';
    const { shell, clock } = await open('lesson-3-done', { hash: address, note: true });
    const floats = () => document.getAnimations().filter((animation) => animation instanceof CSSAnimation && animation.animationName === 'float') as CSSAnimation[];
    clock.advance(3600);
    wrong.push(is(floats().length === 0 && find('.go12')?.inert === false, 'before it has all come in', floats().length));
    // Whatever was still on its way in is in.
    document.getAnimations().forEach((animation) => { if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish(); });
    const boxes = () => all('.bigwrap, .ring25, .count, .ldweek, #ldgo').map((el) => { const box = el.getBoundingClientRect(); return [box.x, box.y, box.width, box.height].map((n) => n.toFixed(2)).join(); }).join(' ');
    const y = () => find('.bigkeys')?.getBoundingClientRect().y ?? 0;
    const rest = y();
    clock.advance(100);
    const [float] = floats();
    const timing = float?.effect?.getComputedTiming();
    wrong.push(is(floats().length === 1 && (float?.effect as KeyframeEffect).target === find('.bigkeys') && timing?.iterations === Infinity && Number(timing.duration) >= 2800 && Number(timing.duration) <= 3500, 'the float', [floats().length, timing]));
    // The notes round the icon drift, and a shine crosses them. Nothing else moves.
    const named = (animation: Animation) => (animation instanceof CSSAnimation ? animation.animationName : 'a script');
    const ofNotes = () => document.getAnimations().filter((animation) => ['drift93', 'shine93', 'glint93'].includes(named(animation)));
    const others = document.getAnimations().filter((animation) => animation !== float && animation.playState === 'running' && !ofNotes().includes(animation));
    wrong.push(is(others.length === 0, 'others moving', others.map(named)));
    wrong.push(is(all('.notes93 .n').length === 7 && ofNotes().filter((animation) => named(animation) === 'drift93').length === 7 && ofNotes().every((animation) => animation.playState === 'running'), 'the notes', ofNotes().map(named)));
    // Sixteen steps through one cycle: from rest, up, and back, with no step bigger than the easing makes it, slow at both ends.
    const still = boxes();
    const path: number[] = [];
    for (let i = 0; float && i <= 16; i += 1) {
      float.currentTime = (Number(timing?.duration) * i) / 16;
      path.push(y() - rest);
      wrong.push(is(boxes() === still, `at step ${i} something else had moved`, boxes()));
    }
    const steps = path.slice(1).map((at, i) => at - (path[i] ?? 0));
    const near = (a: number | undefined, b: number) => Math.abs((a ?? NaN) - b) < 0.1;
    wrong.push(is(near(path[0], 0) && near(path[8], -6) && near(path[16], 0) && near(path[4], -3) && near(path[12], -3) && path.every((at) => at < 0.1) && steps.every((step) => Math.abs(step) < 1.4) && [0, 7, 8, 15].every((i) => Math.abs(steps[i] ?? 9) < 0.4), 'its way up and back', path.map((at) => at.toFixed(2))));
    const hide = (hidden: boolean) => {
      Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      Reflect.deleteProperty(document, 'hidden');
    };
    hide(true);
    const held = [float?.playState, ...new Set(ofNotes().map((animation) => animation.playState))].join();
    hide(false);
    wrong.push(is(held === 'paused,paused' && float?.playState === 'running' && ofNotes().every((animation) => animation.playState === 'running'), 'hidden, then back', [held, float?.playState]));
    tap('#ldgo');
    // The notes build for 1.1 s before home opens.
    clock.advance(1200);
    wrong.push(is(screen().dataset['screen'] === 'home' && floats().length === 0, 'after Continue', floats().length));
    shell.stop();
    const again = await open('lesson-3-done', { hash: address });
    again.clock.advance(8000);
    wrong.push(is(find('.ld.settled') !== null && document.getAnimations().length === 0, 'reloaded', document.getAnimations().length));
    again.shell.stop();
    return wrong;
  });

  await check("the pages after a lesson: yesterday's still opens and counts to its own day, an older one and one that is not there go home", async () => {
    const wrong: (string | false)[] = [];
    const last = await open('lesson-3-done', { at: LATE, hash: '#/credits' });
    last.clock.advance(20 * MINUTE);
    location.hash = `#/lesson-end?run=${encodeURIComponent(last.run)}&day=first&page=streak`;
    await new Promise((done) => setTimeout(done, 50));
    wrong.push(is(find('.count .sr')?.textContent === '3 day streak' && find('.ldweek circle')?.getAttribute('cx') === '126', "yesterday's", find('.count .sr')?.textContent));
    last.clock.advance(24 * 60 * MINUTE);
    last.shell.nav.go({ name: 'streak' });
    location.hash = `#/lesson-end?run=${encodeURIComponent(last.run)}&day=first`;
    await new Promise((done) => setTimeout(done, 50));
    wrong.push(is(location.hash === '#/' && screen().dataset['screen'] === 'home', 'two days on', location.hash));
    location.hash = '#/lesson-end?run=nothing';
    await new Promise((done) => setTimeout(done, 50));
    wrong.push(is(location.hash === '#/' && screen().dataset['screen'] === 'home', 'a run that is not there', location.hash), is(last.heard.length === 0, 'it played', last.heard));
    last.shell.stop();
    return wrong;
  });
  return lines;
};
