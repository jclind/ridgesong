/**
 * Home, the course, the songbook, and You as four tabs, in the real shell, over seeded progress
 * and a clock the script moves. `run.mjs` opens this at each phone size and reads the
 * results. The card's swap and a smooth scroll run on the page's own time, so a case that
 * looks at one waits for it.
 */
import '../../../src/screens.css';
import '../../../src/app.css';
import type { Haptics, NoteOptions, Sound } from '../../../src/core/controller';
import { createHandoff } from '../../../src/core/handoff';
import { questionId } from '../../../src/core/question-id';
import { STORAGE_KEY } from '../../../src/core/storage';
import { THEORY as WHOLE } from '../../../src/courses';
import { courseMount } from '../../../src/course-page';
import { createFakeClock } from '../../../src/dev/clocks';
import { memoryBackend } from '../../../src/dev/memory-backend';
import { seed } from '../../../src/dev/seed';
import { homeMount } from '../../../src/home';
import type { Finished } from '../../../src/lesson/next';
import { startShell } from '../../../src/shell';
import { settingsMount } from '../../../src/settings';
import { youMount } from '../../../src/you';
import { credits } from '../../../src/shell/pages';
import { songbookMount } from '../../../src/songbook';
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
    provePlaces(): Promise<Line[]>;
  }
}

const NOON = Date.parse('2026-12-09T12:00:00Z');
const LATE = Date.parse('2026-12-09T23:50:00Z');
const MINUTE = 60_000;
/** Hot Cross Buns as the songbook plays it: each note, and the beats before it. */
const TUNE: readonly (readonly [midi: number, beats: number])[] = [[64, 1], [62, 1], [60, 2], [64, 1], [62, 1], [60, 2], [60, 0.5], [60, 0.5], [60, 0.5], [60, 0.5], [62, 0.5], [62, 0.5], [62, 0.5], [62, 0.5], [64, 1], [62, 1], [60, 2]];
const BEAT = 0.42;
const LASTS = TUNE.reduce((sum, [, beats]) => sum + beats, 0) * BEAT * 1000;
/** A word from the name of any tune but the one the learner has. */
const SECRET = /amazing|grace|fount|nettleton|largo|silent|through|auld|lang|chariot|vision|slane|our help|elise|moses|merry/i;

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

window.provePlaces = async () => {
  const lines: Line[] = [];
  const app = document.querySelector<HTMLElement>('#app') as HTMLElement;
  const screen = () => app.querySelector<HTMLElement>('.screen') as HTMLElement;
  const find = <T extends HTMLElement>(selector: string) => screen().querySelector<T>(selector);
  const all = (selector: string) => [...screen().querySelectorAll<HTMLElement>(selector)];
  const tap = (selector: string) => find(selector)?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
  /** Follows a link as a tap does, and waits for the browser to have gone there. */
  const follow = async (selector: string) => {
    find(selector)?.click();
    await wait(30);
  };
  const back = async () => {
    history.back();
    await wait(60);
  };
  const at = () => `${screen().dataset['screen']} ${location.hash}`;

  const open = async (state: string, { at: start = NOON, hash = '#/', startsIn = 0 } = {}) => {
    const { text } = await seed(state, { course: THEORY, now: start, timeZone: 'UTC' });
    const clock = createFakeClock(start);
    const store = await createStore({ backend: memoryBackend(text === null ? {} : { [STORAGE_KEY]: text }), now: () => clock.now(), timeZone: 'UTC', locks: null });
    const heard: { midi: number; at: number; options: NoteOptions | undefined }[] = [];
    const felt: string[] = [];
    const other: string[] = [];
    let hushes = 0;
    let woken = -1;
    const cue = (name: string) => () => void other.push(name);
    const awake = () => woken >= 0 && clock.elapsed() - woken >= startsIn;
    const sound = (): Sound => ({
      wake: () => { if (woken < 0) woken = clock.elapsed(); },
      get awake() { return awake(); },
      now: () => (awake() ? 1 : 0), hush: () => void (hushes += 1), latency: () => 0,
      note: (midi, options) => void heard.push({ midi, at: clock.elapsed(), options }),
      cues: { right: cue('right'), wrong: cue('wrong'), fill: cue('fill'), card: cue('card'), slot: cue('slot'), chip: cue('chip'), headStart: cue('headStart'), five: cue('five'), stats: cue('stats'), streak: cue('streak'), week: cue('week'), barFull: cue('barFull'), reveal: cue('reveal'), climb: cue('climb'), lanterns: cue('lanterns'), question: cue('question'), times: CUE_TIMES },
    });
    const haptics: Haptics = { tap: () => {}, notify: () => {}, play: (name) => void felt.push(name), stop: () => {} };
    history.replaceState(null, '', hash);
    const toy = (el: HTMLElement) => { el.innerHTML = '<p>toy</p>'; return () => {}; };
    const screens = { first: toy, lesson: toy, credits, you: youMount({ course: THEORY, build: 'check', contact: 'apps@jesselind.com' }), settings: settingsMount({ course: THEORY, build: 'check', contact: 'apps@jesselind.com', copy: () => Promise.resolve(true) }), home: homeMount({ course: THEORY, finished: createHandoff<Finished>() }), course: courseMount({ course: THEORY, links: [{ label: 'Sound check', to: { name: 'sound' } }] }), songbook: songbookMount({ course: THEORY }), streak: streakMount({ course: THEORY }) };
    const shell = startShell({ win: window, app, sound, store, clock, screens, haptics });
    return { clock, store, shell, heard, felt, other, hushes: () => hushes };
  };
  const chip = () => ({ on: find('#streak')?.classList.contains('on') ?? null, count: find('#streak')?.textContent?.trim() ?? '' });
  const button = () => find('#play')?.textContent ?? null;
  const card = () => find('.fly57c:not([inert])');
  const lit = () => all('.st.lit').map((stop) => stop.dataset['i']).join();

  /** What doesn't fit at this size: anything sideways, under the tab bar, or out of reach. */
  const misfit = async (where: string, { scrolls }: { scrolls: boolean }): Promise<string[]> => {
    document.getAnimations().forEach((animation) => { if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish(); });
    await wait(0);
    const wrong: string[] = [];
    const root = document.documentElement;
    const bar = find('.tabs57')?.getBoundingClientRect();
    if (root.scrollWidth > window.innerWidth) wrong.push(`${root.scrollWidth} px wide`);
    if (!bar || Math.round(bar.bottom) !== window.innerHeight || bar.left > 0.5 || bar.right < window.innerWidth - 0.5) wrong.push(`the tab bar is at ${JSON.stringify(bar)}`);
    if (!scrolls && root.scrollHeight > window.innerHeight) wrong.push(`the page is ${root.scrollHeight} px tall`);
    // Scrolled to the end, the last thing on the page is above the bar.
    window.scrollTo(0, root.scrollHeight);
    const last = Math.max(...all('a, button, p, small, b, svg').filter((el) => !el.closest('.tabs57, .hdr60')).map((el) => el.getBoundingClientRect().bottom));
    if (bar && last > bar.top + 0.5) wrong.push(`something ends at ${last}, under the bar's top at ${bar.top}`);
    if (Math.round(find('.hdr60')?.getBoundingClientRect().top ?? -1) !== 0) wrong.push('the top row scrolled away');
    for (const el of all('a, button').filter((control) => !control.closest('[inert]'))) {
      el.scrollIntoView({ block: 'nearest' });
      const box = el.getBoundingClientRect();
      if (box.left < -0.5 || box.right > window.innerWidth + 0.5) wrong.push(`"${el.textContent}" runs from ${box.left} to ${box.right}`);
      const under = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      if (!under || !el.contains(under)) wrong.push(`"${el.getAttribute('aria-label') ?? el.textContent}" is under ${under?.tagName}.${under?.getAttribute('class') ?? ''}`);
      if (box.height < 40) wrong.push(`"${el.textContent}" is ${box.height} px tall`);
    }
    // The text on a card stays on it.
    for (const el of all('.fly57c:not([inert]) :is(h2, p, .mini), .row16 b, .row16 small')) {
      const box = el.getBoundingClientRect();
      const holder = (el.closest('.face, .row16') as HTMLElement).getBoundingClientRect();
      if (box.left < holder.left - 0.5 || box.right > holder.right + 0.5 || box.bottom > holder.bottom + 0.5 || box.height < 12) wrong.push(`"${el.textContent?.slice(0, 20) || 'the ridge'}" is off its card, ${box.height} px tall`);
    }
    window.scrollTo(0, 0);
    return wrong.map((line) => `${where}: ${line}`);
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

  await check('the tab bar is on home, the course, the songbook, and You, names the one that is open, and is nowhere else', async () => {
    const { shell } = await open('lesson-3-next');
    const wrong: (string | false)[] = [];
    for (const name of ['home', 'course', 'songbook', 'you'] as const) {
      shell.nav.go({ name });
      const tabs = all('.tabs57 a').map((tab) => `${tab.textContent} ${tab.getAttribute('href')}${tab.getAttribute('aria-current') ? ' open' : ''}`);
      const expected = ['Home #/', 'Course #/course', 'Songbook #/songbook', 'You #/you'].map((tab) => (tab.toLowerCase().startsWith(name) ? `${tab} open` : tab));
      wrong.push(is(tabs.join() === expected.join(), name, tabs));
    }
    for (const name of ['lesson', 'streak', 'credits', 'settings', 'first'] as const) {
      shell.nav.go({ name });
      wrong.push(is(find('.tabs57') === null, name, 'has a tab bar'));
    }
    shell.stop();
    return wrong;
  });

  await check("a tab is a step in the browser's history, a second tap on it is not, and home's chip opens the course", async () => {
    const { shell, clock } = await open('lesson-3-next');
    await follow('#course');
    const steps = [at()];
    await follow('#tab-songbook');
    steps.push(at());
    const long = history.length;
    await follow('#tab-songbook');
    clock.advance(1000);
    await follow('#tab-songbook');
    const same = history.length === long;
    await back();
    steps.push(at());
    await back();
    steps.push(at());
    shell.stop();
    return [is(steps.join() === 'course #/course,songbook #/songbook,course #/course,home #/', 'went', steps), is(same, 'a second tap added a step', history.length)];
  });

  await check('Settings, Credits, and the streak page go back to where they were opened from', async () => {
    const { shell } = await open('lesson-3-next', { hash: '#/course' });
    // The course has no link of its own under its list any more. A deploy preview's check pages are all that is there.
    const links = all('.footlink').map((link) => link.textContent).join();
    await follow('#tab-you');
    const you = at();
    await follow('#gear');
    const there = at();
    // Credits is a link at the foot of Settings, and its Back link returns there.
    await follow('.foot99 a[href="#/credits"]');
    const deeper = at();
    await follow('a.back');
    await wait(60);
    const up = at();
    tap('#back');
    await wait(60);
    const backAt = at();
    // The streak's number on You opens the streak page, as home's chip does.
    await follow('#you-streak[href="#/streak"]');
    tap('#back');
    await wait(60);
    const again = at();
    shell.stop();
    // Opened by its address there is no screen before it, so Back is home.
    const alone = await open('lesson-3-next', { hash: '#/credits' });
    await follow('a.back');
    const home = at();
    alone.shell.stop();
    // An address written for About lands on Settings.
    const typed = await open('lesson-3-next', { hash: '#/about' });
    const landed = at();
    tap('#back');
    await wait(60);
    const homeToo = at();
    typed.shell.stop();
    return [is(links === 'Sound check', 'the links', links), is(you === 'you #/you' && there === 'settings #/settings' && deeper === 'credits #/credits' && up === 'settings #/settings' && backAt === 'you #/you' && again === 'you #/you', 'went', [you, there, deeper, up, backAt, again]), is(landed.startsWith('settings ') && home === 'home #/' && homeToo === 'home #/', 'Back from a typed address', [landed, home, homeToo])];
  });

  await check('a tab keeps its place, a screen the app leads to starts at its top, and a tap on the open tab goes to its top', async () => {
    const { shell, clock } = await open('lesson-3-next', { hash: '#/course' });
    const top = () => Math.round(window.scrollY);
    window.scrollTo(0, 200);
    clock.advance(1000);
    await follow('#tab-songbook');
    const songbook = top();
    await follow('#tab-course');
    const byTab = top();
    await back();
    await back();
    const byBack = [at(), top()];
    // The second half of a double tap on the tab just opened leaves the page alone.
    await follow('#tab-course');
    await wait(400);
    const doubled = top();
    clock.advance(1000);
    await follow('#tab-course');
    for (let i = 0; i < 40 && top() > 0; i += 1) await wait(50);
    const again = top();
    window.scrollTo(0, 150);
    await follow('#start');
    // The button presses in, and the lesson opens when its outline has filled the screen.
    clock.advance(900);
    shell.nav.go({ name: 'course' }, { replace: true });
    const led = top();
    shell.stop();
    return [is(songbook === 0 && byTab === 200, 'by a tab', [songbook, byTab]), is(byBack.join() === 'course #/course,200', 'by Back', byBack), is(doubled === 200 && again === 0, 'tapped again', [doubled, again]), is(led === 0, 'led there', led)];
  });

  await check('an address opens its tab, and before the first visit is over it opens that instead', async () => {
    const wrong: (string | false)[] = [];
    for (const [hash, lands] of [['#/course', 'course #/course'], ['#/songbook', 'songbook #/songbook'], ['#/', 'home #/']] as const) {
      const { shell } = await open('warmed-up', { hash });
      wrong.push(is(at() === lands && find('.tab57.on') !== null, hash, at()));
      shell.stop();
      for (const state of ['fresh', 'first-question', 'first-card']) {
        const early = await open(state, { hash });
        wrong.push(is(at().startsWith('first ') && location.hash.startsWith('#/first'), `${state} at ${hash}`, at()));
        early.shell.stop();
      }
    }
    return wrong;
  });

  await check('the course: lesson 1 to start, then the next one to go on with, then the checkpoint', async () => {
    const wrong: (string | false)[] = [];
    const cases = [
      ['warmed-up', 'Lesson 1 of 8', 'Next', 'Complete your streak', '#/lesson', 0],
      ['lesson-3-next', 'Lesson 3 of 8', 'Next', 'Continue', '#/lesson', 2],
      ['checkpoint-next', 'Lesson 8 of 8', 'Next', 'Take the checkpoint', '#/lesson', 7],
      ['checkpoint-failed', 'Lesson 8 of 8', 'Next', 'Take the checkpoint', '#/lesson', 7],
    ] as const;
    for (const [state, small, tag, label, href, inked] of cases) {
      const { shell } = await open(state, { hash: '#/course' });
      const start = find('#start');
      const got = [find('.row16.open small')?.textContent, find('.tag57b')?.textContent ?? null, start?.textContent, start?.getAttribute('href'), all('.row16.open .st[fill="var(--ink)"]').length];
      wrong.push(is(JSON.stringify(got) === JSON.stringify([small, tag, label, href, inked]), state, got));
      wrong.push(is(find('h1')?.textContent === 'The course' && all('.soon57').length === 11 && all('.soon57 a, .soon57 button').length === 0, 'the sections still to come', all('.soon57').length));
      wrong.push(is(!SECRET.test(screen().innerHTML), 'it names a tune', screen().innerHTML.match(SECRET)), ...(await misfit(state, { scrolls: true })));
      shell.stop();
    }
    return wrong;
  });

  await check("the button says where the learner is, in the same words and to the same place on home and the course, and home changes nothing else after a failed try", async () => {
    const wrong: (string | false)[] = [];
    const cases = [
      ['warmed-up', 'Complete your streak'],
      ['lesson-3-next', 'Continue'],
      ['lesson-3-open', 'Resume'],
      ['lesson-3-done', 'Keep going'],
      ['checkpoint-next', 'Take the checkpoint'],
      ['checkpoint-last', 'Resume'],
      ['checkpoint-failed', 'Take the checkpoint'],
    ] as const;
    for (const [state, words] of cases) {
      const { shell, store } = await open(state);
      const button = () => [find('#start')?.textContent, find('#start')?.getAttribute('href')].join(' ');
      const home = button();
      shell.nav.go({ name: 'course' });
      const course = button();
      const run = store.events(THEORY.id).filter((event) => event.type === 'start').at(-1)?.run.id ?? '';
      const lands = words === 'Resume' ? `run=${encodeURIComponent(run)}` : '#/lesson';
      wrong.push(is(home === course && home.startsWith(`${words} `) && home.includes(lands), state, [home, course]));
      shell.stop();
    }
    const { shell } = await open('section-done');
    const home = find('#start')?.textContent;
    shell.nav.go({ name: 'course' });
    wrong.push(is(home === 'Keep going' && find('#start') === null, 'with nothing left', [home, find('#start')?.textContent]));
    shell.stop();
    return wrong;
  });

  await check('a lesson left in another tab turns the button to Resume on home and the course, and a finished one turns it on', async () => {
    const wrong: (string | false)[] = [];
    for (const hash of ['#/', '#/course']) {
      const { shell, store } = await open('lesson-3-next', { hash });
      const run = { kind: 'lesson', id: 'elsewhere', section: 'three-chords', lesson: 'four-chord' } as const;
      const says = [find('#start')?.textContent];
      store.record(THEORY.id, { type: 'answer', run, questionId: questionId('spellChord', 'C', '5'), correct: true });
      says.push(find('#start')?.textContent);
      store.record(THEORY.id, { type: 'end', run, result: 'completed' });
      says.push(find('#start')?.textContent);
      wrong.push(is(says.join() === 'Continue,Resume,Keep going', hash, says));
      shell.stop();
    }
    return wrong;
  });

  await check('the course with section 1 finished: one row that opens to its ridge and its tune, and section 2 next, which nothing starts', async () => {
    const { shell, clock, heard, hushes } = await open('section-done', { hash: '#/course' });
    const row = find('.row16.done') as HTMLElement;
    const opener = find('[data-open]');
    const panel = find('.panel36') as HTMLElement;
    const wrong: (string | false)[] = [
      is(all('.row16.done').length === 1 && row.querySelector('b')?.textContent === 'Amazing Grace' && panel.inert && panel.getBoundingClientRect().height < 1 && opener?.getAttribute('aria-expanded') === 'false', 'folded', row.textContent),
      is(screen().textContent?.includes('Being written') === true, 'the label', screen().textContent?.slice(0, 120)),
      is(find('.tag57b')?.textContent === 'Next' && find('#start') === null && all('.soon57').length === 10 && all('.soon57 a, .soon57 button').length === 0, 'section 2', [find('.tag57b')?.textContent, all('.soon57').length]),
      ...(await misfit('folded', { scrolls: true })),
    ];
    tap('[data-open]');
    await wait(500);
    wrong.push(is(!panel.inert && panel.getBoundingClientRect().height > 100 && opener?.getAttribute('aria-expanded') === 'true', 'open', panel.getBoundingClientRect().height), ...(await misfit('open', { scrolls: true })));
    const play = () => find('[data-play]')?.textContent;
    const was = play();
    tap('[data-play]');
    clock.advance(10);
    const during = [play(), lit()];
    tap('[data-play]');
    wrong.push(is(was === 'Play the tune' && during.join() === 'Stop,0' && heard[0]?.midi === 67 && heard.filter((note) => (note.options?.level ?? 0) > 0.2).length === 9, 'the tune', [was, during, heard.length]));
    const before = hushes();
    tap('[data-play]');
    clock.advance(500);
    tap('[data-open]');
    wrong.push(is(hushes() > before && play() === 'Play the tune' && lit() === '' && panel.inert, 'folding it stops the tune', [play(), lit()]));
    shell.stop();
    return wrong;
  });

  await check("the songbook with section 1 finished: its card is face up and plays with its chords, a failed try turns nothing over", async () => {
    const failed = await open('checkpoint-failed', { hash: '#/songbook' });
    const wrong: (string | false)[] = [is(find('.count57c')?.textContent === '1 of 13 tunes' && !SECRET.test(screen().innerHTML), 'after a failed try', find('.count57c')?.textContent)];
    failed.shell.stop();
    const { shell, clock, heard } = await open('section-done', { hash: '#/songbook' });
    wrong.push(is(find('.count57c')?.textContent === '2 of 13 tunes' && card()?.querySelector('h2')?.textContent === 'Amazing Grace' && card()?.querySelector('.qmark') === null && button() === 'Play it' && find('#slot-1')?.getAttribute('aria-pressed') === 'true', 'the card', card()?.textContent), ...(await misfit('finished', { scrolls: false })));
    tap('#play');
    clock.advance(10);
    const tune = heard.filter((note) => (note.options?.level ?? 0) > 0.2);
    wrong.push(is(tune.map((note) => note.midi).join() === '67,72,76,72,76,74,72,69,67' && Math.abs((tune[1]?.options?.when ?? 0) - 0.6) < 0.001 && heard.length > tune.length, 'the tune', heard));
    shell.stop();
    return wrong;
  });

  await check('the songbook: everyone past the first visit has Hot Cross Buns, whether they played it or were here before it, and no more', async () => {
    const wrong: (string | false)[] = [];
    for (const state of ['warmed-up', 'played-before', 'lesson-3-next', 'checkpoint-next']) {
      const { shell } = await open(state, { hash: '#/songbook' });
      wrong.push(is(find('.count57c')?.textContent === '1 of 13 tunes' && find('.face h2')?.textContent === 'Hot Cross Buns' && button() === 'Play it' && all('[data-k]').length === 13 && all('.thumb57c:not(.down57c, .empty57c)').length === 1 && all('[aria-pressed="true"]').map((slot) => slot.dataset['k']).join() === '0', state, [find('.count57c')?.textContent, find('.face h2')?.textContent, button()]));
      wrong.push(is(!SECRET.test(screen().innerHTML), `${state}: it names a tune`, screen().innerHTML.match(SECRET)), ...(await misfit(`${state}, Hot Cross Buns`, { scrolls: false })));
      shell.stop();
    }
    return wrong;
  });

  await check("a card that isn't earned plays nothing and gives nothing away: section 1's, face down with its ridge part inked, and one still to come", async () => {
    const wrong: (string | false)[] = [];
    for (const [state, done] of [['warmed-up', 0], ['lesson-3-next', 2], ['checkpoint-next', 7]] as const) {
      const { shell, heard, other, clock } = await open(state, { hash: '#/songbook' });
      tap('#slot-1');
      wrong.push(is(card()?.querySelector('.qmark') !== null && card()?.querySelector('h2') === null && button() === null && find('#way')?.textContent === 'Finish section 1 to turn it over' && find('#way')?.getAttribute('href') === '#/lesson', `${state}, section 1`, card()?.textContent));
      wrong.push(is(card()?.querySelectorAll('.st[fill="var(--ink)"]').length === done && find('#slot-1')?.style.getPropertyValue('--p') === (done / 8).toFixed(3) && find('#slot-1')?.getAttribute('aria-label') === `Section 1, face down, ${done} of 8 lessons done`, `${state}, lessons done`, find('#slot-1')?.outerHTML));
      wrong.push(...(await misfit(`${state}, section 1`, { scrolls: false })));
      for (const el of card()?.querySelectorAll('*') ?? []) el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      tap('#slot-8');
      wrong.push(is(card()?.querySelector('h2')?.textContent === 'Section 8' && card()?.querySelector('.st, .qmark, .v34') === null && button() === null && find('.got57c')?.textContent === 'You earn this one in section 8', `${state}, section 8`, card()?.textContent));
      wrong.push(...(await misfit(`${state}, section 8`, { scrolls: false })));
      for (const el of card()?.querySelectorAll('*') ?? []) el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      clock.advance(20_000);
      wrong.push(is(heard.length === 0 && other.length === 0, `${state}, heard`, [heard, other]), is(!SECRET.test(screen().innerHTML) && find('[data-m]') === null, `${state}, gave away`, screen().innerHTML.match(SECRET)));
      shell.stop();
    }
    return wrong;
  });

  await check("a face-down card's button goes to the next lesson, or back to the one left partway, also one begun in another tab", async () => {
    const wrong: (string | false)[] = [];
    const { shell, store } = await open('lesson-3-next', { hash: '#/songbook' });
    tap('#slot-1');
    find('#way')?.focus();
    const before = find('#way')?.getAttribute('href');
    const run = { kind: 'lesson', id: 'begun elsewhere', section: 'three-chords', lesson: 'four-chord' } as const;
    void store.record(THEORY.id, { type: 'start', run, questions: [{ id: 'v1:x' }] });
    void store.record(THEORY.id, { type: 'answer', run, questionId: 'v1:x', correct: true });
    const after = find('#way')?.getAttribute('href') ?? '';
    wrong.push(is(before === '#/lesson' && /run=begun/.test(after) && document.activeElement?.id === 'way', 'the link', [before, after, document.activeElement?.id]));
    await follow('#way');
    wrong.push(is(at().startsWith('lesson #/lesson?'), 'it went to', at()));
    shell.stop();
    return wrong;
  });

  await check('an empty slot is a dashed box with nothing written in it, which a screen reader hears by its section', async () => {
    const wrong: (string | false)[] = [];
    for (const [state, empty] of [['lesson-3-next', 11], ['section-done', 11]] as const) {
      const { shell } = await open(state, { hash: '#/songbook' });
      const slots = all('.thumb57c.empty57c');
      const said = slots.map((slot) => slot.getAttribute('aria-label') ?? '');
      const size = find('#slot-0')?.getBoundingClientRect();
      wrong.push(is(slots.length === empty && slots.every((slot) => slot.textContent === '' && slot.children.length === 0 && getComputedStyle(slot).borderTopStyle === 'dashed'), `${state}, written in them`, slots.map((slot) => slot.outerHTML)));
      wrong.push(is(said.every((line, i) => new RegExp(`^Section ${i + 13 - empty}, key of .+, not earned$`).test(line)), `${state}, said`, said));
      wrong.push(is(slots.every((slot) => { const box = slot.getBoundingClientRect(); return Math.abs(box.width - (size?.width ?? 0)) < 0.1 && box.height === size?.height; }), `${state}, the size of the rest`, size));
      slots.at(-1)?.click();
      wrong.push(is(card()?.querySelector('h2')?.textContent === 'Section 12', `${state}, a tap opens`, card()?.textContent));
      shell.stop();
    }
    return wrong;
  });

  await check('Play it plays the whole tune, lights each stop with its note, and gives the button back', async () => {
    const { shell, clock, heard, hushes } = await open('warmed-up', { hash: '#/songbook' });
    tap('#play');
    const wrong = [is(button() === 'Stop', 'the button', button())];
    let when = 0;
    wrong.push(is(heard.length === TUNE.length, 'notes', heard.length));
    for (const [i, [midi, beats]] of TUNE.entries()) {
      const note = heard[i];
      const good = note?.midi === midi && Math.abs((note.options?.when ?? 0) - when) < 0.001 && Math.abs((note.options?.length ?? 0) - Math.max(0.7, beats * BEAT + 0.35)) < 0.001 && note.options?.level === 0.22 && note.options.shape === 'ring';
      wrong.push(is(good, `note ${i}`, note));
      when += beats * BEAT;
    }
    clock.advance(10);
    const first = lit();
    clock.advance(BEAT * 1000);
    const second = lit();
    const before = hushes();
    clock.advance(LASTS + 370 - BEAT * 1000 - 10);
    const during = button();
    clock.advance(60);
    wrong.push(is(first === '0' && second === '1', 'stops lit', [first, second]), is(during === 'Stop' && button() === 'Play it' && lit() === '', 'at the end', [during, button(), lit()]), is(hushes() === before, 'the last note was cut off', hushes() - before));
    shell.stop();
    return wrong;
  });

  await check('a ring around the button fills as the tune plays, the card keeps still, and a lean never takes the button away', async () => {
    const { shell, clock } = await open('warmed-up', { hash: '#/songbook' });
    const wrong: (string | false)[] = [];
    const tilt = () => find('.fly57c .tilt34');
    const point = (type: string, x: number, y: number, pointerType: string, on: Element | null = find('.fly57c .songcard14')) => {
      const box = (find('.fly57c') as HTMLElement).getBoundingClientRect();
      on?.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType, pointerId: 1, clientX: box.left + box.width * x, clientY: box.top + box.height * y }));
    };
    const touch = (selector: string) => { const event = new Event('touchstart', { bubbles: true, cancelable: true }); find(selector)?.dispatchEvent(event); return event.defaultPrevented; };
    for (const [x, y] of [[0.9, 0.3], [0.05, 0.05], [0.95, 0.95], [0.95, 0.05]] as const) {
      point('pointermove', x, y, 'mouse');
      await wait(350);
      const box = (find('#play') as HTMLElement).getBoundingClientRect();
      for (const [at, down] of [[0.5, 0.5], [0.2, 0.5], [0.8, 0.5], [0.5, 0.2], [0.5, 0.8]] as const) {
        const under = document.elementFromPoint(box.left + box.width * at, box.top + box.height * down);
        wrong.push(is(under?.closest('#play') !== null && under !== null, `leaned to ${x}, ${y}, pressed at ${at}, ${down}`, under?.getAttribute('class')));
      }
    }
    wrong.push(is(tilt()?.classList.contains('live') === true, 'a mouse leans it', tilt()?.className));
    tap('#play');
    wrong.push(is(!tilt()?.classList.contains('live') && tilt()?.style.getPropertyValue('--ry') === '0.00deg', 'level as it plays', tilt()?.getAttribute('style')));
    point('pointermove', 0.9, 0.9, 'mouse');
    point('pointerdown', 0.1, 0.9, 'touch');
    wrong.push(is(!tilt()?.classList.contains('live'), 'leaned while it played', tilt()?.className));
    clock.advance(10);
    const ring = find('#play .go67')?.getAnimations()[0]?.effect?.getComputedTiming().duration;
    wrong.push(is(Math.abs(Number(ring) - LASTS - 400) < 5, "the ring's length", [ring, LASTS]));
    tap('#play');
    wrong.push(is(find('.ring67') === null && button() === 'Play it', 'stopped', find('#play')?.innerHTML));
    point('pointerdown', 0.9, 0.3, 'touch', find('#play'));
    wrong.push(is(!tilt()?.classList.contains('held') && !touch('#play') && touch('.fly57c .songcard14'), 'a finger on the button', tilt()?.className));
    point('pointerdown', 0.1, 0.9, 'touch');
    wrong.push(is(tilt()?.classList.contains('held') === true, 'a finger on the card', tilt()?.className));
    shell.stop();
    return wrong;
  });

  await check('the tune stops at a tap on Stop, at another card, when the page is hidden, and when the learner leaves, and a held key starts it once', async () => {
    const wrong: (string | false)[] = [];
    const ways: [string, () => void | Promise<void>][] = [
      ['Stop', () => void tap('#play')],
      ['another card', () => void tap('#slot-1')],
      ['another tab', () => follow('#tab-home')],
      ['Back', back],
    ];
    for (const [way, stop] of ways) {
      const { shell, clock, hushes } = await open('warmed-up', { hash: '#/course' });
      await follow('#tab-songbook');
      tap('#play');
      clock.advance(1000);
      const before = hushes();
      await stop();
      const stops = document.querySelectorAll('.st.lit').length;
      clock.advance(2000);
      wrong.push(is(hushes() > before && stops === 0 && document.querySelectorAll('.st.lit').length === 0 && button() !== 'Stop', way, [before, hushes(), stops, button()]));
      shell.stop();
    }
    const { shell, clock, heard, hushes } = await open('warmed-up', { hash: '#/songbook' });
    const held = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true });
    find('#play')?.dispatchEvent(held);
    tap('#play');
    clock.advance(500);
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    const before = hushes();
    document.dispatchEvent(new Event('visibilitychange'));
    Reflect.deleteProperty(document, 'hidden');
    wrong.push(is(held.defaultPrevented, 'a repeat got through', held.key), is(hushes() > before && button() === 'Play it' && heard.length === TUNE.length, 'the page hidden', [hushes() - before, button()]));
    shell.stop();
    return wrong;
  });

  await check("a tune waits for a phone's sound to start, up to a second and a half", async () => {
    const wrong: (string | false)[] = [];
    for (const [startsIn, from, to] of [[0, 0, 0], [600, 600, 640], [9000, 1500, 1540]] as const) {
      const { shell, clock, heard } = await open('warmed-up', { hash: '#/songbook', startsIn });
      const began = clock.elapsed();
      tap('#play');
      clock.advance(3000);
      const late = (heard[0]?.at ?? -1) - began;
      wrong.push(is(heard.length === TUNE.length && late >= from && late <= to, `sound in ${startsIn} ms`, [heard.length, late]));
      shell.stop();
    }
    return wrong;
  });

  await check('the strip: left and right step along it, the live region says the card, a press is felt, and one card leaves as the next comes', async () => {
    const { shell, clock, felt } = await open('lesson-3-next', { hash: '#/songbook' });
    const wrong: (string | false)[] = [];
    const key = (name: string) => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
    find('#slot-0')?.focus();
    key('ArrowRight');
    key('ArrowRight');
    const two = [document.activeElement?.id, card()?.textContent];
    key('ArrowLeft');
    key('ArrowLeft');
    key('ArrowLeft');
    await wait(120);
    wrong.push(is(two.join() === 'slot-2,Key of GSection 2F#, numbers in a new key', 'stepped to', two), is(document.activeElement?.id === 'slot-0' && find('#slot-0')?.getAttribute('aria-pressed') === 'true', 'stepped back to', document.activeElement?.id));
    find('#slot-8')?.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    tap('#slot-8');
    wrong.push(is(felt.at(-1) === 'tap', 'felt', felt), is(all('.fly57c').length === 2 && all('.fly57c[inert]').length === 1, 'cards as one leaves', all('.fly57c').length));
    await wait(100);
    // Again before the last has finished: two cards at most.
    tap('#slot-1');
    wrong.push(is(all('.fly57c').length === 2, 'cards at a second tap', all('.fly57c').length));
    await wait(500);
    clock.advance(100);
    const said = [...document.querySelectorAll('.liveline')].map((line) => line.textContent).join('');
    wrong.push(is(all('.fly57c').length === 1 && card() !== null && getComputedStyle(card() as HTMLElement).transform === 'none', 'cards at rest', all('.fly57c').length), is(said === 'Section 1, face down', 'said', said));
    shell.stop();
    return wrong;
  });

  await check('with less motion asked for, a card changes at once', async () => {
    const real = window.matchMedia;
    window.matchMedia = (query) => (query.includes('reduced-motion') ? ({ matches: true } as MediaQueryList) : real.call(window, query));
    const { shell } = await open('lesson-3-next', { hash: '#/songbook' });
    tap('#slot-1');
    const got = [all('.fly57c').length, document.getAnimations().filter((animation) => !(animation instanceof CSSTransition)).length];
    window.matchMedia = real;
    shell.stop();
    return [is(got.join() === '1,0', 'cards and animations', got)];
  });

  await check('left open past midnight the streak turns over on both, and a tune goes on playing', async () => {
    const wrong: (string | false)[] = [];
    for (const hash of ['#/course', '#/songbook']) {
      const { shell, clock, hushes } = await open('lesson-3-done', { at: LATE, hash });
      const before = chip();
      clock.advance(10 * MINUTE - 2000);
      tap('#play');
      const quiet = hushes();
      clock.advance(1000);
      // The date is looked at every 30 seconds, and as the app comes back to the front.
      clock.advance(1500);
      document.dispatchEvent(new Event('visibilitychange'));
      wrong.push(is(before.on === true && chip().on === false && chip().count === before.count, hash, [before, chip()]));
      if (hash === '#/songbook') wrong.push(is(button() === 'Stop' && hushes() === quiet, 'the tune', button()));
      clock.advance(MINUTE);
      shell.stop();
    }
    return wrong;
  });

  await check('a lesson finished in another tab shows as it is saved, on both, and the keyboard keeps its place', async () => {
    const finish = (store: Awaited<ReturnType<typeof open>>['store'], lesson: string) => void store.record(THEORY.id, { type: 'end', run: { kind: 'lesson', id: `elsewhere ${lesson}`, section: 'three-chords', lesson }, result: 'completed' });
    const course = await open('lesson-3-next', { hash: '#/course' });
    find('#start')?.focus();
    finish(course.store, 'four-chord');
    const wrong = [is(find('.row16.open small')?.textContent === 'Lesson 4 of 8' && document.activeElement?.id === 'start' && chip().on === true, 'the course', [find('.row16.open small')?.textContent, document.activeElement?.id])];
    course.shell.stop();
    const book = await open('lesson-3-next', { hash: '#/songbook' });
    tap('#play');
    find('#slot-1')?.focus();
    finish(book.store, 'four-chord');
    wrong.push(is(find('#slot-1')?.style.getPropertyValue('--p') === '0.375' && document.activeElement?.id === 'slot-1' && button() === 'Stop', 'the songbook', [find('#slot-1')?.outerHTML, document.activeElement?.id, button()]));
    tap('#slot-1');
    finish(book.store, 'low-note');
    wrong.push(is(all('.fly57c').length === 1 && card()?.querySelectorAll('.st[fill="var(--ink)"]').length === 4, 'its open card', all('.fly57c').length));
    book.shell.stop();
    return wrong;
  });
  return lines;
};
