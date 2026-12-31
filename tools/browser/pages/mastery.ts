/**
 * The mastery test's pages in the real shell, over saved progress and a clock the script
 * moves: the songbook's card, the page before a test, the test, where it ends, and the
 * practice lesson. `run.mjs` opens this at each phone size and reads the results.
 */
import '../../../src/screens.css';
import '../../../src/app.css';
import type { Haptics, Sound } from '../../../src/core/controller';
import { createHandoff } from '../../../src/core/handoff';
import { STORAGE_KEY } from '../../../src/core/storage';
// The theory course on its own, with no course beside it. `reading.mjs` checks the two together.
import { THEORY as WHOLE } from '../../../src/courses/theory';
import { STAND_IN, oneSection, withStandIn } from '../../../tests/support/sample-section';
import { createFakeClock } from '../../../src/dev/clocks';
import { memoryBackend } from '../../../src/dev/memory-backend';
import { seed } from '../../../src/dev/seed';
import { buildTest, isReading, questionById, skillOfQuestion } from '../../../src/engine';
import type { CourseSpec, Skill } from '../../../src/engine';
import { homeMount } from '../../../src/home';
import type { Finished } from '../../../src/lesson/next';
import { lessonEndMount } from '../../../src/lesson-end';
import { lessonMount } from '../../../src/lesson';
import { reviewMount } from '../../../src/lesson/daily';
import { practiceMount, testEndMount, testMount } from '../../../src/mastery';
import type { TestEnded } from '../../../src/mastery';
import { POLICY, mastered, streakOn, testStatus } from '../../../src/progress';
import { startShell } from '../../../src/shell';
import type { AppRoute } from '../../../src/shell/routes';
import { opensOn } from '../../../src/cards/opens';
import { songbookMount } from '../../../src/songbook';
import { CUE_TIMES } from '../../../src/sound/cues';
import { createStore } from '../../../src/store/store';

/** These checks are about a screen at a place in a course, and most of them at the place where the course ends. They play a course of one section, so the end is a checkpoint away. */
const THEORY = oneSection(WHOLE);

interface Line {
  readonly ok: boolean;
  readonly name: string;
  readonly detail: readonly string[];
}

declare global {
  interface Window {
    proveMastery(): Promise<Line[]>;
  }
}

const NOON = Date.parse('2026-12-09T12:00:00Z');
const LATE = Date.parse('2026-12-09T23:50:00Z');
const MINUTE = 60_000;
const HIT = CUE_TIMES.reveal.hit * 1000;
const TUNE = [67, 72, 76, 72, 76, 74, 72, 69, 67];

/** A link's address reaches the router on the page's own time. */
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

window.proveMastery = async () => {
  const lines: Line[] = [];
  const app = document.querySelector<HTMLElement>('#app') as HTMLElement;
  const screen = () => app.querySelector<HTMLElement>('.screen') as HTMLElement;
  const find = <T extends Element = HTMLElement>(selector: string) => screen().querySelector<T>(selector);
  const all = (selector: string) => [...screen().querySelectorAll<HTMLElement>(selector)];
  const section = THEORY.sections[0];
  if (!section) throw new Error('no section 1');

  const open = async (state: string, { at = NOON, hash = '#/credits', latency = 0, course = THEORY as CourseSpec } = {}) => {
    const { text } = await seed(state, { course, now: at, timeZone: 'UTC' });
    const clock = createFakeClock(at);
    const store = await createStore({ backend: memoryBackend(text === null ? {} : { [STORAGE_KEY]: text }), now: () => clock.now(), timeZone: 'UTC', locks: null });
    const heard: string[] = [];
    const notes: { midi: number; at: number; level: number }[] = [];
    const cue = (name: string) => () => void heard.push(name);
    let hushes = 0;
    const sound = (): Sound => ({
      wake: () => {}, awake: true, now: () => 1, hush: () => void (hushes += 1), latency: () => latency,
      note: (midi, options) => void notes.push({ midi, at: Math.round(clock.elapsed() + (options?.when ?? 0) * 1000), level: options?.level ?? 0 }),
      cues: { right: cue('right'), wrong: cue('wrong'), fill: cue('fill'), card: cue('card'), slot: cue('slot'), chip: cue('chip'), headStart: cue('headStart'), five: cue('five'), stats: cue('stats'), streak: cue('streak'), week: cue('week'), barFull: cue('barFull'), reveal: cue('reveal'), climb: cue('climb'), lanterns: cue('lanterns'), beat: cue('beat'), question: cue('question'), times: CUE_TIMES },
    });
    const haptics: Haptics = { tap: () => {}, notify: () => {}, play: (name, timing) => void heard.push(`felt ${name} ${JSON.stringify(timing ?? null)}`), stop: () => {} };
    const [finished, tested] = [createHandoff<Finished>(), createHandoff<TestEnded>()];
    history.replaceState(null, '', hash);
    const toy = (el: HTMLElement) => { el.innerHTML = '<p>toy</p>'; return () => {}; };
    const mastery = { course, finished, tested };
    const shell = startShell({ win: window, app, sound, store, clock, haptics, screens: { credits: toy, songbook: songbookMount({ course }), home: homeMount({ course, finished }), 'lesson-end': lessonEndMount({ course, finished }), test: testMount(mastery), 'test-end': testEndMount(mastery), practice: practiceMount(mastery), lesson: lessonMount({ course, finished }), review: reviewMount({ course, finished }) } });
    const events = () => store.events(course.id);
    /** The last run that was started. */
    const run = () => events().filter((event) => event.type === 'start').at(-1)?.run.id ?? '';
    const go = (route: AppRoute) => shell.nav.go(route);
    /** Opens the seeded test where it was left. */
    const test = (id = section.id) => {
      const it = run();
      go({ name: 'test', params: { section: id, run: it } });
      clock.advance(600);
      return it;
    };
    /** Goes to where a test ended, as the test itself does: with a note, so it plays. */
    const arrive = (id = run()) => {
      tested.leave({ run: id });
      go({ name: 'test-end', params: { run: id } });
      return id;
    };
    return { clock, store, shell, heard, notes, events, run, go, test, arrive, hushes: () => hushes };
  };
  type Opened = Awaited<ReturnType<typeof open>>;
  const at = () => `${screen().dataset['screen']} ${location.hash}`;
  const press = (selector: string, detail = 1) => find(selector)?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }));
  const down = (target: Element | null = screen()) => target?.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  const key = (name: string, repeat = false) => {
    const event = new KeyboardEvent('keydown', { key: name, repeat, bubbles: true, cancelable: true });
    (document.activeElement ?? document.body).dispatchEvent(event);
    return event;
  };
  const words = () => screen().textContent ?? '';
  /** The question on the screen, from the run's saved list and how many it has answered. */
  const asked = ({ events, run }: Opened) => {
    const own = events().filter((event) => event.run.id === run());
    const start = own.find((event) => event.type === 'start');
    const answered = new Set(own.flatMap((event) => (event.type === 'answer' ? [event.questionId] : [])));
    const id = start?.type === 'start' ? start.questions.find((question) => !answered.has(question.id))?.id : undefined;
    return id === undefined ? null : questionById(id);
  };
  /** Answers the question on the screen, and stops at its sheet. */
  const answer = (it: Opened, right: boolean) => {
    const question = asked(it);
    if (!question) throw new Error(`no question, at ${at()}`);
    if (question.kind === 'pickChange' || question.kind === 'moveChart') {
      // Each tile fills the next place with no number. A wrong answer misses the first of them.
      for (const [place, want] of question.answer.entries()) all('.tile').find((one) => (one.dataset['a'] === want) === (right || place > 0))?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      press('.go12 #go');
    } else if (typeof question.answer === 'string') {
      const tile = all('.tile').find((one) => (one.dataset['a'] === question.answer) === right);
      tile?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      press('.go12 #go');
    } else if (isReading(question)) {
      throw new Error('A mastery test has no written music');
    } else {
      const chords = question.kind === 'followChange' ? question.answer : question.kind === 'transposeChord' ? [question.sourceNotes, question.answer] : [question.answer];
      for (const [i, pitches] of chords.entries()) {
        const wanted = new Set(pitches.map((pitch) => pitch % 12));
        const keys = all('#kb .hz[data-m]').map((one) => Number(one.dataset['m'])).filter((midi, n, list) => list.findIndex((other) => other % 12 === midi % 12) === n);
        const picks = keys.filter((midi) => wanted.has(midi % 12) === right).slice(0, pitches.length);
        for (const midi of picks) press(`#kb .hz[data-m="${midi}"]`);
        press('.go12 #go');
        if (!right) break;
        if (i < chords.length - 1) it.clock.advance(1500);
      }
    }
    it.clock.advance(1000);
    if (!find('#sheet')) throw new Error(`no sheet after ${question.id}`);
  };
  const goOn = (it: Opened) => {
    press('#sheet #go');
    it.clock.advance(900);
  };
  const still = async (run: () => Promise<readonly (string | false)[]>) => {
    const real = window.matchMedia;
    window.matchMedia = (query) => (query.includes('reduced-motion') ? ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} } as unknown as MediaQueryList) : real.call(window, query));
    try {
      return await run();
    } finally {
      window.matchMedia = real;
    }
  };
  /** What doesn't fit: the page running past the screen, or any of `selectors` off it, or two of `apart` touching. */
  const misfit = (where: string, selectors: readonly string[], apart: readonly (readonly [string, string])[] = []): string[] => {
    document.getAnimations().forEach((animation) => { if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish(); });
    const wrong: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > window.innerWidth) wrong.push(`${root.scrollWidth} px wide`);
    if (root.scrollHeight > window.innerHeight) wrong.push(`${root.scrollHeight} px tall`);
    const box = (selector: string) => find(selector)?.getBoundingClientRect();
    for (const selector of selectors) {
      const r = box(selector);
      if (!r || r.width === 0) wrong.push(`no ${selector}`);
      else if (r.left < 4 || r.right > window.innerWidth - 4 || r.top < 4 || r.bottom > window.innerHeight - 4) wrong.push(`${selector} is at ${[r.left, r.top, r.right, r.bottom].map(Math.round).join(' ')}`);
    }
    for (const [one, two] of apart) {
      const [a, b] = [box(one), box(two)];
      if (a && b && a.left < b.right && b.left < a.right && a.top < b.bottom + 4 && b.top < a.bottom + 4) wrong.push(`${one} (${[a.left, a.top, a.right, a.bottom].map(Math.round).join(' ')}) is over ${two} (${[b.left, b.top, b.right, b.bottom].map(Math.round).join(' ')})`);
    }
    return wrong.map((line) => `${where}: ${line}`);
  };
  const check = async (name: string, run: () => Promise<readonly (string | false)[]>) => {
    try {
      const problems = (await run()).filter((line): line is string => Boolean(line));
      lines.push({ ok: problems.length === 0, name, detail: problems });
    } catch (error) {
      lines.push({ ok: false, name, detail: [error instanceof Error ? `${error.message} ${error.stack?.split('\n')[1] ?? ''}` : String(error)] });
    }
  };
  const is = (ok: boolean, what: string, got: unknown): string | false => !ok && `${what}: ${JSON.stringify(got)}`;

  // ---- the songbook's card ----
  await check("the songbook's card says where the test stands, with one button for what comes next, and every card keeps the strip where it is", async () => {
    const wrong: (string | false)[] = [];
    const tops = new Set<number>();
    for (const [state, corner, label, name] of [['test-waiting', '', 'Practice', 'practice'], ['test-ready', '', 'Take the mastery test', 'test'], ['test-open', 'Question 6 of 12', 'Finish the mastery test', 'test'], ['test-failed', '', 'Practice', 'practice'], ['mastered', 'Mastered', 'Practice', 'practice']] as const) {
      const { shell, clock, store } = await open(state, { hash: `#/songbook?section=${section.id}` });
      clock.advance(600);
      const way = find<HTMLAnchorElement>('#way');
      // A card with no try to take today says when the next is, beside its button and in the button's row. The corner is turned up only while a try is free.
      const next = state === 'test-waiting' ? `Mastery test Opens ${opensOn(store.today(), 3)}` : state === 'test-failed' ? 'Mastery test Next try tomorrow' : undefined;
      wrong.push(is(find('.when88')?.textContent === next, `${state}, the next try`, find('.when88')?.textContent));
      wrong.push(is((find('.fly57c .fold65') !== null) === (state === 'test-ready') && (find('#slot-1 .fold65') !== null) === (state !== 'test-waiting' && state !== 'mastered'), `${state}, the turned corner`, [find('.fly57c .fold65') !== null, find('#slot-1 .fold65') !== null]));
      if (next) wrong.push(...misfit(`${state}, the row`, ['.when88', '.star88'], [['.when88', '#way']]));
      wrong.push(is(find('.fly57c .facetop')?.textContent === `Key of C${corner}`, `${state}, the top line`, find('.fly57c .facetop')?.textContent));
      wrong.push(is(way?.textContent === label && way.hash === `#/${name}?section=${section.id}` && way.classList.contains('pill'), `${state}, the button`, way?.outerHTML));
      wrong.push(is((find('.fly57c .foil40') !== null) === (state === 'mastered') && (find('.thumb57c.foil62') !== null) === (state === 'mastered'), `${state}, foil`, find('.fly57c')?.innerHTML.slice(0, 80)));
      wrong.push(is(find('#play') !== null && find('.fly57c h2')?.textContent === 'Amazing Grace', `${state}, the tune`, words()));
      wrong.push(...misfit(state, ['#play', '#way', '.fly57c .songcard14', '#slot-12'], [['#way', '#slot-0'], ['#way', '.fly57c .songcard14'], ['#play', '.fly57c h2'], ['#play', '.fly57c .facetop'], ['#play', '.fly57c .mini']]));
      const ridge = find('.fly57c .mini')?.getBoundingClientRect();
      wrong.push(is((ridge?.height ?? 0) > 34, `${state}, the ridge's height`, ridge?.height));
      for (const slot of [0, 1, 2, 5]) {
        press(`#slot-${slot}`);
        clock.advance(600);
        tops.add(Math.round(find('#slot-12')?.getBoundingClientRect().top ?? 0));
        wrong.push(is(/mastery test|Practice/.test(find('#way')?.textContent ?? '') === (slot === 1), `${state}, a test button on slot ${slot}`, find('#way')?.textContent));
      }
      shell.stop();
    }
    wrong.push(is(tops.size === 1, "the strip's places", [...tops]));
    return wrong;
  });

  await check('midnight turns the card: a try used yesterday is free again, and one left partway has failed', async () => {
    const wrong: (string | false)[] = [];
    for (const state of ['test-failed', 'test-open']) {
      const { shell, clock, store, events } = await open(state, { at: LATE, hash: `#/songbook?section=${section.id}` });
      const before = events().length;
      clock.advance(11 * MINUTE);
      wrong.push(is(find('#way')?.textContent === 'Take the mastery test' && find('.fly57c .facetop')?.textContent === 'Key of C' && find('.when88') === null, state, find('.screen .ctl57c')?.textContent));
      wrong.push(is(testStatus(events(), section.id, store.today()).state === 'ready' && events().length === before, `${state}, the log`, testStatus(events(), section.id, store.today())));
      shell.stop();
    }
    return wrong;
  });

  // ---- the page before a test ----
  await check('the page before a test says the rules, writes nothing, and fits; Start begins a try that is used by its first answer', async () => {
    const it = await open('test-ready');
    const { shell, clock, events, store, go } = it;
    const before = events().length;
    go({ name: 'test', params: { section: section.id } });
    const early = at();
    press('#start');
    const onDouble = at() === early;
    clock.advance(600);
    const fit = misfit('the page', ['#close', 'h1', '.card47', '.facts47', '#practice', '#start'], [['.facts47', '#practice'], ['.card47', '.facts47'], ['h1', '.card47']]);
    const facts = find('.facts47')?.textContent;
    const none = events().length - before;
    press('#start');
    clock.advance(600);
    const status = () => testStatus(events(), section.id, store.today()).state;
    const started = [at().includes('run='), find('.foil60') !== null, status()];
    const { length } = events().filter((event) => event.type === 'start').at(-1)?.type === 'start' ? (events().filter((event) => event.type === 'start').at(-1) as { questions: readonly unknown[] }).questions : [];
    answer(it, true);
    const after = status();
    shell.stop();
    return [...fit, is(onDouble, 'the second half of a double tap starts it', at()), is(facts === '12questions2misses, 1 by ear1try a day', 'the rules', facts), is(none === 0, 'events before Start', none), is(started.join() === 'true,true,ready', 'started', started), is(length === 12, 'questions', length), is(after === 'resume', 'after one answer', after)];
  });

  // ---- the test ----
  await check('a right answer says so and no more; a miss gives the answer, with no reason, no fix, and no word of review', async () => {
    // A try from its first question, so a chord to build is still to come.
    const it = await open('test-ready');
    it.go({ name: 'test', params: { section: section.id, run: 'said-0000001' } });
    it.clock.advance(600);
    const spare = () => find('.spare47')?.getAttribute('aria-label');
    const wrong: (string | false)[] = [is(spare() === '2 misses left' && find('.spare47 .used') === null, 'misses left', spare())];
    answer(it, true);
    wrong.push(is(find('#sheet .hearrow') === null && find('#sheet #go')?.textContent === 'Continue', 'a right sheet', find('#sheet')?.textContent));
    goOn(it);
    // A chord to build is what a lesson asks a learner to fix.
    while (!['spellChord', 'followChange', 'transposeChord'].includes(asked(it)?.kind ?? '')) {
      answer(it, true);
      goOn(it);
    }
    const before = find<HTMLElement>('.foil60')?.style.width;
    answer(it, false);
    const sheet = find('#sheet')?.textContent ?? '';
    wrong.push(is(/^Not quite, 1 miss left/.test(sheet.trim()) && /It's [^.]+\./.test(sheet), 'a wrong sheet', sheet));
    wrong.push(is(find('#hear') !== null && find('#sheet #go')?.getAttribute('aria-disabled') === null, 'it waits for a fix', find('#sheet')?.innerHTML.slice(-200)));
    wrong.push(is(spare() === '1 miss left' && find('.spare47 .used') !== null, 'misses left after one', spare()));
    wrong.push(is(find<HTMLElement>('.foil60')?.style.width !== before, 'the bar moved on a miss', before));
    wrong.push(is(!/review|tomorrow|comes back|again/i.test(words()), 'it mentions', words()));
    goOn(it);
    wrong.push(is(at().startsWith('test ') && find('#sheet') === null, 'the next question', at()));
    it.shell.stop();
    return wrong;
  });

  await check('the third miss ends it there, saved at once; See result goes to the skills, and nothing can be answered again today', async () => {
    const it = await open('test-edge');
    const run = it.test();
    const before = find<HTMLElement>('.foil60')?.style.width;
    answer(it, false);
    const ends = it.events().filter((event) => event.type === 'end' && event.run.id === run);
    const wrong: (string | false)[] = [
      is(/^Not quite, third miss/.test((find('#sheet')?.textContent ?? '').trim()), 'the sheet', find('#sheet')?.textContent),
      is(find('#sheet #go')?.textContent === 'See result', 'the button', find('#sheet #go')?.textContent),
      is(find<HTMLElement>('.foil60')?.style.width === before, 'the bar moved', [before, find<HTMLElement>('.foil60')?.style.width]),
      is(ends.length === 1 && ends[0]?.type === 'end' && ends[0].result === 'failed', 'the end', ends),
    ];
    goOn(it);
    wrong.push(is(at().startsWith('test-end ') && find('h1')?.textContent === '8 right', 'where it went', [at(), find('h1')?.textContent]));
    it.go({ name: 'test', params: { section: section.id, run: 'another-0001' } });
    // The try gave the day its lesson, so its end page still owes the streak page.
    wrong.push(is(at() === `test-end #/test-end?run=${encodeURIComponent(run)}&streak=${encodeURIComponent(run)}`, 'a second try today', at()));
    it.go({ name: 'test', params: { section: section.id } });
    wrong.push(is(at().startsWith('test-end '), 'the page before a test, today', at()));
    it.shell.stop();
    return wrong;
  });

  await check('a try closed on its third miss, before its result was saved, has it saved as it is opened again', async () => {
    const wrong: (string | false)[] = [];
    for (const name of ['test', 'test-end'] as const) {
      const it = await open('test-edge');
      const run = it.run();
      const question = asked(it);
      if (question) it.store.record(THEORY.id, { type: 'answer', run: { kind: 'test', id: run, section: section.id }, questionId: question.id, correct: false });
      it.go(name === 'test' ? { name, params: { section: section.id, run } } : { name, params: { run } });
      const ends = it.events().flatMap((event) => (event.type === 'end' && event.run.id === run ? [event.result] : []));
      wrong.push(is(ends.join() === 'failed' && at().startsWith('test-end ') && find('h1')?.textContent === '8 right', name, [ends, at()]));
      it.shell.stop();
    }
    return wrong;
  });

  await check('a wrong last answer with no misses passes on 11, and the bar fills without its sound', async () => {
    const it = await open('test-last');
    const run = it.test();
    answer(it, false);
    const ended = it.events().find((event) => event.type === 'end' && event.run.id === run);
    const wrong = [is(ended?.type === 'end' && ended.result === 'passed', 'the end', ended), is(find<HTMLElement>('.foil60')?.style.width === '100%', 'the bar', find<HTMLElement>('.foil60')?.style.width), is(!it.heard.includes('barFull'), 'it sounds like a right answer', it.heard)];
    goOn(it);
    wrong.push(is(find('h1')?.textContent === '11 of 12' && find('.blur51') !== null, 'the reveal', at()));
    it.shell.stop();
    return wrong;
  });

  await check('every kind of question fits: on the keys, by ear, on the tiles, and about the tune', async () => {
    const wrong: (string | false)[] = [];
    const kinds = new Set<Skill>();
    const it = await open('test-ready');
    for (let n = 0; n < 3; n += 1) {
      const run = { kind: 'test', id: `fit-${n}`, section: section.id } as const;
      const items = buildTest(section, run.id, POLICY.test.questions, POLICY.test.byEar);
      // One test whole, which holds every skill, and a few places of two more.
      for (const place of n === 0 ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] : n === 1 ? [1, 4, 7, 10] : [2, 5, 8, 11]) {
        // The question at each place comes first in a list of its own.
        const item = items[place];
        if (!item) continue;
        const id = `fit-${n}-${place}`;
        it.store.record(THEORY.id, { type: 'start', run: { ...run, id }, questions: [item.choices ? { id: item.question.id, choices: item.choices } : { id: item.question.id }] });
        it.go({ name: 'test', params: { section: section.id, run: id } });
        it.clock.advance(500);
        kinds.add(skillOfQuestion(item.question));
        wrong.push(...misfit(item.question.id, ['.prompt', '.spare47', '.fill60', '#close']).filter((line) => !/px tall/.test(line)));
        // A question about the tune fits whole, with its answers and Check.
        if (item.question.kind === 'tuneChord') wrong.push(...misfit(item.question.id, ['.tune47 .mini', '.sung86', '#again', '.tile', '.go12 #go'], [['#again', '.tile'], ['.prompt', '.tune47 .mini'], ['.sung86', '#again']]));
      }
    }
    wrong.push(is(kinds.size === 6, 'kinds seen', [...kinds]));
    it.shell.stop();
    return wrong;
  });

  await check('a question about the tune plays it, lights its stops, and gives the chord under the ringed word', async () => {
    const it = await open('test-last', { latency: 0.2 });
    it.test();
    const question = asked(it);
    const lit = () => find('.tune47 .lit')?.dataset['i'];
    const early = it.notes.length;
    it.clock.advance(300);
    const played = it.notes.filter(({ midi }) => midi >= 60).slice(0, 9).map(({ midi }) => midi);
    const seen = [lit(), find('#again.playing') !== null];
    it.clock.advance(8500);
    const after = [lit(), find('#again.playing') !== null];
    const before = it.notes.length;
    press('#again');
    const again = it.notes.length - before;
    // While it plays, the word being sung is lit in the line under the ridge, and the button stops it.
    it.clock.advance(300);
    const sung = [find('.sung86 .lit86')?.textContent, find('#again')?.getAttribute('aria-label')];
    press('#again');
    const stopped = [find('.sung86 .lit86') === null, find('.tune47 .lit') === null, find('#again')?.getAttribute('aria-label'), find('#again.playing') === null];
    const ringed = find('.sung86 .ask86')?.textContent;
    const line = find('.sung86')?.textContent;
    answer(it, false);
    const sheet = find('#sheet')?.textContent ?? '';
    it.shell.stop();
    return [
      is(question?.kind === 'tuneChord' && question.syllable === ringed, 'the word', [question, ringed]),
      is(early >= 0 && played.join() === TUNE.join(), 'the tune', played), is(seen[0] === '0' && seen[1] === true, 'while it plays', seen), is(after[0] === undefined && after[1] === false, 'after', after), is(again > 12, 'Play again', again),
      is(sung.join() === 'A,Stop' && stopped.join() === 'true,true,Play again,true', 'stopped', [sung, stopped]), is(line === 'Amazing grace how sweet the sound', 'the words', line),
      is(question?.kind === 'tuneChord' && sheet.includes(`It's ${question.answer}.`), 'the answer', sheet),
    ];
  });

  await check("a chord or note heard by ear sets its key once, its label plays the key again, and the sheet's button stops whatever was playing", async () => {
    const it = await open('test-ready');
    const run = { kind: 'test', id: 'by-ear', section: section.id } as const;
    const item = buildTest(section, run.id, POLICY.test.questions, POLICY.test.byEar).find(({ question }) => question.kind === 'hearNote' || question.kind === 'hearBass' || (question.kind === 'nameChord' && question.presentation !== 'see'));
    if (!item) return ['the test asks nothing by ear'];
    it.store.record(THEORY.id, { type: 'start', run, questions: [item.choices ? { id: item.question.id, choices: item.choices } : { id: item.question.id }] });
    it.go({ name: 'test', params: { section: section.id, run: run.id } });
    const now = () => [find('.change82')?.dataset['now'], find('#again')?.getAttribute('aria-label'), find('#key .keynums82 .on')?.textContent ?? '', find('.head82.on') !== null].join();
    const place = () => find('.slots82 .place82:last-child .slot82');
    // The key plays before the first hearing, with its numbers lit in the key's label, then what is asked about.
    it.clock.advance(800);
    const setting = now();
    const empty = [all('.slot82').length - (item.question.kind === 'hearBass' ? 1 : 0), place()?.classList.contains('empty'), place()?.textContent];
    it.clock.advance(9000);
    const first = it.notes.length;
    // Play again leaves the key out, and is a stop while it plays.
    press('#again');
    it.clock.advance(item.question.kind === 'hearBass' ? 1700 : 100);
    const sounding = now();
    it.clock.advance(6000);
    const alone = it.notes.length - first;
    // A second press stops it, and leaves a learner on a keyboard where they were.
    find('#again')?.focus();
    press('#again');
    it.clock.advance(item.question.kind === 'hearBass' ? 1700 : 100);
    press('#again');
    const stopped = [now(), document.activeElement?.id];
    it.clock.advance(6000);
    const from = it.notes.length;
    // The key's label plays the key and nothing after it.
    press('#key');
    it.clock.advance(100);
    const keyed = now();
    it.clock.advance(6000);
    const key = it.notes.length - from;
    // A pick shows in the place. After a miss the place holds the answer, over the pick.
    const question = asked(it);
    all('.tile').find((one) => one.dataset['a'] !== question?.answer)?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    const picked = [place()?.classList.contains('empty'), place()?.textContent === all('.tile.on')[0]?.dataset['a']];
    press('.go12 #go');
    it.clock.advance(1000);
    const marked = [place()?.classList.contains('fix'), place()?.textContent === question?.answer, find('.was82 i')?.textContent === `You: ${all('.tile.wrong')[0]?.dataset['a']}`, find<HTMLButtonElement>('#again')?.disabled];
    // The key is playing when the sheet's button is pressed: the rest of the key never sounds.
    press('#key');
    it.clock.advance(100);
    const before = it.notes.length;
    press('#sheet #hear');
    const answerNotes = it.notes.length - before;
    it.clock.advance(6000);
    const late = it.notes.length - before - answerNotes;
    it.shell.stop();
    return [
      is(setting === 'key,Stop,1,false', 'while the key plays', setting), is(empty.join() === '1,true,?', 'the place', empty),
      is(sounding === 'chords,Stop,,true', 'played again', sounding), is(alone > 0 && key > 0 && first === key + alone, 'the key once, then alone', { first, alone, key }),
      is(stopped.join() === 'rest,Play again,,false,again', 'stopped', stopped), is(keyed === 'key,Stop,1,false', "the key's label", keyed), is(picked.join() === 'false,true', 'a pick', picked), is(marked.join() === 'true,true,true,true', 'the marks', marked),
      is(answerNotes > 0 && late === 0, "the sheet's button", { answerNotes, late }),
    ];
  });

  // ---- midnight, and the clock ----
  await check("a test open past midnight belongs to yesterday: its next tap saves nothing and shows yesterday's skills, and today's try is free", async () => {
    const it = await open('test-open', { at: LATE });
    const run = it.test();
    const before = it.events().length;
    it.clock.advance(11 * MINUTE);
    const tap = find('.tile, #kb .hz[data-m]');
    tap?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    it.clock.advance(600);
    const wrong = [
      is(at() === `test-end #/test-end?run=${encodeURIComponent(run)}`, 'where it went', at()),
      is(it.events().length === before, 'events saved', it.events().length - before),
      is(/^Today's try is ready$/.test(find('.next53')?.textContent ?? '') && find('#go')?.textContent === 'Try again', 'the page', words()),
      is(it.events().every((event) => event.type !== 'end' || event.run.id !== run), 'an end', run),
    ];
    press('#go');
    await wait(50);
    it.clock.advance(600);
    wrong.push(is(find('#start') !== null, 'today', at()));
    it.shell.stop();
    return wrong;
  });

  await check('the miss screen left open past midnight offers the new try, and a clock set back gives no second one', async () => {
    const it = await open('test-edge', { at: LATE });
    it.test();
    answer(it, false);
    goOn(it);
    const tonight = [find('.next53')?.textContent, find('#go')?.textContent];
    it.clock.advance(11 * MINUTE);
    const tomorrow = [find('.next53')?.textContent, find('#go')?.textContent];
    it.shell.stop();
    const back = await open('test-failed');
    // The store's day never goes back, so yesterday's date is today's still.
    back.clock.setNow(NOON - 24 * 60 * MINUTE);
    back.go({ name: 'test', params: { section: section.id } });
    const refused = at();
    back.shell.stop();
    return [is(tonight.join() === 'Next try tomorrow,Practice', 'tonight', tonight), is(tomorrow.join() === "Today's try is ready,Try again", 'after midnight', tomorrow), is(refused.startsWith('test-end '), 'the clock set back', refused)];
  });

  // ---- the miss screen ----
  await check('the miss screen: every question is a dot in its skill, the missed ones marked, and it fits with three long rows missed', async () => {
    const wrong: (string | false)[] = [];
    for (let n = 0; n < 6; n += 1) {
      const it = await open('test-ready');
      const run = { kind: 'test', id: `miss-${n}`, section: section.id } as const;
      const items = buildTest(section, run.id, POLICY.test.questions, POLICY.test.byEar);
      it.store.record(THEORY.id, { type: 'start', run, questions: items.map(({ question, choices }) => (choices ? { id: question.id, choices } : { id: question.id })) });
      // Three misses end it: an early one, and the last two answers.
      const last = [2, 4, 7, 9, 10, 11][n] ?? 2;
      const first = Math.max(0, last - 2 - n);
      const missed = [first, last - 1, last];
      items.slice(0, last + 1).forEach(({ question }, place) => it.store.record(THEORY.id, { type: 'answer', run, questionId: question.id, correct: !missed.includes(place) }));
      it.store.record(THEORY.id, { type: 'end', run, result: 'failed' });
      it.arrive(run.id);
      it.clock.advance(3000);
      const dots = (of: string) => all(`.dots50 ${of}`).length;
      wrong.push(is(find('h1')?.textContent === `${last - 2} right`, 'the heading', find('h1')?.textContent));
      wrong.push(is(dots('i') === 12 && dots('.right') === last - 2 && dots('.miss') === 3 && dots('.left') === 11 - last, `dots after ${last + 1}`, [dots('i'), dots('.right'), dots('.miss'), dots('.left')]));
      const skills = new Set(missed.map((place) => skillOfQuestion((items[place] as (typeof items)[number]).question)));
      wrong.push(is(all('.miss53').length === skills.size && all('.lab53').length === skills.size, 'rows marked', all('.miss53').map((row) => row.textContent)));
      wrong.push(is(/^Practice [a-z]/.test(find('#go')?.getAttribute('aria-label') ?? '') && find<HTMLAnchorElement>('#go')?.hash === `#/practice?section=${section.id}`, 'Practice', find('#go')?.outerHTML));
      wrong.push(is(!/review/i.test(words()), 'it mentions review', words()));
      wrong.push(...misfit(`miss ${n}`, ['#close', '.top53', 'h1', '.next53', '.rows53', '#go'], [['.rows53', '#go'], ['h1', '.rows53'], ['.top53', '#close']]));
      for (const row of all('.rows53 li')) {
        const [name, marks] = [row.querySelector('.nm50'), row.querySelector('.dots50')].map((one) => one?.getBoundingClientRect());
        if (name && marks && name.right > marks.left - 4 && name.bottom > marks.top) wrong.push(`miss ${n}: "${row.textContent}" runs into its dots`);
      }
      it.shell.stop();
    }
    return wrong;
  });

  await check('the dots land only on the way from the test: opened again they stand, and two days on it is the card', async () => {
    const it = await open('test-failed');
    const run = it.arrive();
    const moving = find('.rows53.settled') === null;
    it.go({ name: 'credits' });
    it.go({ name: 'test-end', params: { run } });
    const stands = find('.rows53.settled') !== null;
    it.clock.advance(48 * 60 * MINUTE);
    it.go({ name: 'credits' });
    it.go({ name: 'test-end', params: { run } });
    const later = at();
    it.shell.stop();
    return [is(moving && stands, 'plays', [moving, stands]), is(later === `songbook #/songbook?section=${section.id}`, 'two days on', later)];
  });

  // ---- the reveal ----
  await check('the reveal: dark until the hit, foil with it, then the buttons and the tune, each waiting for the ear', async () => {
    const wrong: (string | false)[] = [];
    for (const latency of [0, 0.25]) {
      const it = await open('mastered', { latency });
      it.arrive();
      const late = latency * 1000;
      const asks = it.heard.filter((name) => name.startsWith('reveal') || name.startsWith('felt reveal'));
      it.clock.advance(HIT - 700);
      const before = [screen().classList.contains('dimmed48'), find('.spinning48') !== null, find('.stage48.hit') === null, find('.end48')?.inert];
      it.clock.advance(late + 660);
      const just = find('.stage48.hit') === null;
      it.clock.advance(80);
      const hit = [find('.foil40') !== null, find('.stage48.hit') !== null, !screen().classList.contains('dimmed48'), find('.badge40')?.textContent, all('.badge40').length];
      it.clock.advance(600);
      const waits = find('.end48')?.inert;
      it.clock.advance(150);
      const there = [find('.end48')?.inert, all('.late48.in').length];
      const silent = it.notes.length;
      it.clock.advance(6000);
      // The tune is the loudest thing in the arrangement.
      const notes = it.notes.filter(({ level }) => level >= 0.24);
      wrong.push(is(asks.join() === 'reveal,felt reveal {"build":0.3,"hit":2.8}', 'what it asks for', asks));
      wrong.push(is(before.join() === 'true,true,true,true' && just, `${latency} s late, before the hit`, [before, just]));
      wrong.push(is(hit.join() === 'true,true,true,Mastered,1', `${latency} s late, the hit`, hit));
      wrong.push(is(waits === true && there.join() === 'false,2', 'the buttons', [waits, there]));
      wrong.push(is(silent === 0 && notes.slice(0, 9).map(({ midi }) => midi).join() === TUNE.join() && Math.abs((notes[0]?.at ?? 0) - (HIT + 2600)) < 60, 'the tune', [silent, notes[0]]));
      wrong.push(is(find('.spinning48') === null && find<HTMLElement>('.flip')?.style.transform === '', 'the card after', find('.songcard14')?.className));
      wrong.push(...misfit('the pass', ['.newidea', 'h1', '.songcard14', '#again', '#go'], [['h1', '.songcard14'], ['.songcard14', '#again']]));
      press('#go');
      wrong.push(is(at() === `songbook #/songbook?section=${section.id}` && find('.fly57c .foil40') !== null, 'Open your songbook', at()));
      it.shell.stop();
    }
    return wrong;
  });

  await check('a tap, Enter, or Space skips to the foil card and presses nothing; a held key skips nothing', async () => {
    const wrong: (string | false)[] = [];
    for (const way of ['tap', 'Enter', ' '] as const) {
      const it = await open('mastered');
      it.arrive();
      it.clock.advance(200);
      down();
      key('Enter', true);
      wrong.push(is(find('.foil40') === null, `${way}: too soon, or held`, find('.songcard14')?.className));
      it.clock.advance(1200);
      key('Enter', true);
      wrong.push(is(find('.foil40') === null, `${way}: held`, find('.songcard14')?.className));
      const hushes = it.hushes();
      if (way === 'tap') {
        down(find('#go'));
        press('#go');
      } else key(way);
      wrong.push(is(find('.foil40') !== null && !screen().classList.contains('dimmed48') && it.hushes() > hushes && at().startsWith('test-end'), `${way}: skipped`, [find('.songcard14')?.className, at()]));
      it.clock.advance(100);
      wrong.push(is(find('.end48')?.inert === false, `${way}: the buttons`, find('.end48')?.inert));
      it.clock.advance(3000);
      wrong.push(is(it.notes.some(({ midi }) => midi === TUNE[0]) && it.heard.filter((name) => name === 'reveal').length === 1, `${way}: the tune`, it.notes.length));
      it.shell.stop();
    }
    return wrong;
  });

  await check('it plays once: reloaded, come back to, or opened in another tab it is the card in the songbook', async () => {
    const it = await open('mastered');
    const run = it.run();
    it.go({ name: 'test-end', params: { run } });
    const reloaded = [at(), it.heard.length, find('.fly57c .foil40') !== null];
    it.go({ name: 'test', params: { section: section.id, run } });
    const test = at();
    it.go({ name: 'test', params: { section: section.id } });
    const again = at();
    it.shell.stop();
    const card = `songbook #/songbook?section=${section.id}`;
    return [is(reloaded.join() === `${card},0,true`, 'reloaded', reloaded), is(test === card && again === card, 'the test', [test, again])];
  });

  await check('with reduced motion the card never turns, and the hit and the tune come when they always do', () => still(async () => {
    const it = await open('mastered');
    it.arrive();
    let turned = false;
    for (let t = 0; t < HIT; t += 100) {
      it.clock.advance(100);
      turned ||= find('.spinning48') !== null || find<HTMLElement>('.flip')?.style.transform !== '';
    }
    it.clock.advance(200);
    const foil = find('.foil40') !== null;
    it.clock.advance(6000);
    const { notes } = it;
    it.shell.stop();
    return [is(!turned, 'it turned', turned), is(foil, 'foil at the hit', foil), is(notes.length > 9, 'the tune', notes.length)];
  }));

  // ---- practice ----
  await check('a practice lesson asks six about what was missed, brings a miss back, and is the day\'s lesson; then the stats and the streak', async () => {
    const it = await open('test-failed');
    // The test that failed kept its own day. The practice lesson is played the day after, where it is the day's first.
    const kept = streakOn(it.events(), it.store.today()).todayDone;
    it.clock.advance(24 * 60 * MINUTE);
    const missed = it.events().filter((event) => event.type === 'answer' && event.run.kind === 'test' && !event.correct).flatMap((event) => (event.type === 'answer' ? [event.questionId] : []));
    const skills = new Set(missed.flatMap((id) => { const question = questionById(id); return question ? [skillOfQuestion(question)] : []; }));
    const before = streakOn(it.events(), it.store.today());
    it.go({ name: 'practice', params: { section: section.id } });
    it.clock.advance(600);
    const address = at();
    const start = it.events().filter((event) => event.type === 'start').at(-1);
    const ids = start?.type === 'start' ? start.questions.map(({ id }) => id) : [];
    const about = ids.map((id) => { const question = questionById(id); return Boolean(question && skills.has(skillOfQuestion(question))); });
    const wrong: (string | false)[] = [
      is(kept, 'a finished test keeps its day', kept),
      is(/^practice #\/practice\?run=.+&section=|^practice #\/practice\?section=.+&run=/.test(address), 'the address', address),
      is(start?.run.kind === 'practice' && ids.length === 8 && ids[1] === missed[0] && ids[3] === missed[1], 'the list', [ids, missed]),
      is(about.map((one) => (one ? 'M' : 'O')).join('') === 'MMOMMOMM', 'the order', about),
      is(find('.spare47') === null, 'it counts misses', find('.ltop')?.innerHTML.slice(-80)),
    ];
    for (let n = 0; n < 8; n += 1) {
      answer(it, true);
      goOn(it);
    }
    it.clock.advance(2500);
    wrong.push(is(at().startsWith('lesson-end ') && find('h1')?.textContent === 'Amazing Grace' && find('.row95 span')?.textContent === 'Practice done' && find('.score95 .sr')?.textContent === '23 XP', 'the stats', words()));
    const after = streakOn(it.events(), it.store.today());
    wrong.push(is(!before.todayDone && after.todayDone && after.current === before.current + 1, 'the day', [before, after]));
    press('#ldgo');
    it.clock.advance(5000);
    wrong.push(is(location.hash.includes('page=streak'), 'the streak page', location.hash));
    press('#ldgo');
    it.clock.advance(4000);
    wrong.push(is(location.hash === '#/', 'home', location.hash));
    it.shell.stop();
    return wrong;
  });

  await check('a practice lesson opens for any finished section at any time, and for no other; a finished one sends its address to the card', async () => {
    const wrong: (string | false)[] = [];
    for (const state of ['test-ready', 'test-open', 'mastered']) {
      const it = await open(state);
      it.go({ name: 'practice', params: { section: section.id } });
      it.clock.advance(500);
      wrong.push(is(find('.foil60') !== null && at().startsWith('practice '), state, at()));
      press('#close');
      wrong.push(is(at() === `songbook #/songbook?section=${section.id}`, `${state}, closed`, at()));
      it.shell.stop();
    }
    const early = await open('lesson-3-done');
    for (const name of ['practice', 'test'] as const) {
      early.go({ name, params: { section: section.id } });
      wrong.push(is(at() === 'home #/', `${name} of a section not finished`, at()));
      early.go({ name, params: { section: 'nowhere' } });
      wrong.push(is(at() === 'home #/', `${name} of no section`, at()));
    }
    early.shell.stop();
    return wrong;
  });

  // ---- review ----
  await check('a question from an earlier lesson has a label over it, and nothing else on the screen moves for it; missed, it comes back without one', async () => {
    const it = await open('review-question');
    const spot = it.events().filter((event) => event.type === 'start').at(-1)?.run;
    if (spot?.kind !== 'lesson') throw new Error('no lesson open');
    const here = () => it.go({ name: 'lesson', params: { section: spot.section, lesson: spot.lesson, run: spot.id } });
    here();
    it.clock.advance(900);
    const label = () => find('.review70')?.textContent ?? null;
    const top = () => Math.round(find('.prompt')?.getBoundingClientRect().top ?? -1);
    const wrong: (string | false)[] = [];
    const marked = [label(), top(), Math.round(find('.review70')?.getBoundingClientRect().bottom ?? 0) <= top()];
    it.go({ name: 'credits' });
    here();
    it.clock.advance(900);
    wrong.push(is(marked[0] === 'Review' && marked[2] === true && label() === 'Review', 'the label, and after a reload', [marked, label()]));
    const start = it.events().filter((event) => event.type === 'start').at(-1);
    const list = start?.type === 'start' ? start.questions.map(({ review }) => review === true) : [];
    const seen: boolean[] = [];
    const tops = new Set<number>();
    // The lesson is open on its fifth question, the first of the three that come back.
    const FROM = 4;
    let missed = false;
    for (let place = FROM; place < 10; place += 1) {
      seen.push(label() !== null);
      tops.add(top());
      // One is missed: the first that is on tiles. With the marked keys left unplayed, only a question on tiles can be.
      const miss: boolean = !missed && typeof asked(it)?.answer === 'string';
      if (miss) missed = true;
      answer(it, !miss);
      goOn(it);
    }
    wrong.push(is(missed, 'a question on tiles to miss', list));
    wrong.push(is(seen[0] === true && seen.join() === list.slice(FROM).join() && list.filter(Boolean).length === 3, 'labels', [seen, list]), is(tops.size === 1, 'the prompt moved', [...tops]));
    wrong.push(is(find('h1')?.textContent === 'Review mistakes', 'the mistakes', find('h1')?.textContent));
    // The slide is over, so nothing of the page's own may start to move it again.
    const moves = getComputedStyle(find('.body60b') as HTMLElement).animationName;
    wrong.push(is(!screen().classList.contains('came62') && moves === 'none', 'the page moves twice', moves));
    it.clock.advance(2000);
    press('#go');
    it.clock.advance(900);
    wrong.push(is(find('#kb, #again') !== null && label() === null, 'the missed one back', [label(), find('h1')?.textContent]));
    it.shell.stop();
    return wrong;
  });

  await check("a section's review lesson says so on home, and two of its ten places come from before", async () => {
    const it = await open('review-lesson-next', { hash: '#/' });
    it.clock.advance(600);
    const card = [find('.card small')?.textContent, find('.card h2')?.textContent];
    it.go({ name: 'lesson' });
    it.clock.advance(900);
    const start = it.events().filter((event) => event.type === 'start').at(-1);
    const list = start?.type === 'start' ? start.questions.map(({ review }) => review === true) : [];
    it.shell.stop();
    return [is(card.join() === 'Lesson 5 of 8, review,Practice by ear', 'the card', card), is(list.join() === [0, 0, 0, 1, 0, 0, 0, 0, 1, 0].map(Boolean).join(), 'its questions', list)];
  });

  await check("with no lesson left, home starts a review: ten questions that end on the tune, one that was left starting over from home and going on at its own address, and the day's lesson", async () => {
    const it = await open('review-due', { hash: '#/' });
    it.clock.advance(600);
    const home = () => [find('.card small')?.textContent, find('.card h2')?.textContent, find('#start')?.textContent, find('#start')?.classList.contains('ghost')].join();
    const wrong = [is(home() === 'Until section 2 is ready,Review,Start,false', 'home', home())];
    it.go({ name: 'review' });
    it.clock.advance(900);
    const run = it.run();
    const start = it.events().filter((event) => event.type === 'start').at(-1);
    const list = start?.type === 'start' ? start.questions.map(({ id }) => id) : [];
    wrong.push(is(start?.run.kind === 'review' && list.length === 10 && new Set(list).size === 10 && list.filter((id) => id.includes(':tuneChord:')).length === 1 && list[9]?.includes(':tuneChord:') === true, 'the list', list));
    answer(it, true);
    press('#close');
    it.clock.advance(600);
    press('#leave');
    it.clock.advance(600);
    wrong.push(is(home() === 'Until section 2 is ready,Review,Start,false' && find<HTMLAnchorElement>('#start')?.hash === '#/review', 'home, after leaving it', [home(), find<HTMLAnchorElement>('#start')?.hash]));
    it.go({ name: 'review', params: { run } });
    it.clock.advance(900);
    for (let place = 1; place < 10; place += 1) {
      wrong.push(is(asked(it)?.id === list[place] && find('.review70') === null, `question ${place + 1}`, [asked(it)?.id, list[place]]));
      if (place === 9) wrong.push(is(find('h1')?.textContent?.endsWith(' in Amazing Grace?') === true, 'the tune by name', find('h1')?.textContent));
      answer(it, true);
      goOn(it);
    }
    it.clock.advance(4000);
    const stats = [find('h1')?.textContent, find('.score95 .sr')?.textContent, ...all('.row95').map((one) => one.textContent)];
    wrong.push(is(stats.join() === 'Three chords in C,25 XP,Review done+10 XP,10 of 10 right first try+10 XP,No misses+5 XP', 'the stats', stats));
    press('#ldgo');
    it.clock.advance(7000);
    wrong.push(is(at().includes('page=streak'), 'the streak', at()));
    press('#ldgo');
    it.clock.advance(7000);
    wrong.push(is(home() === 'Until section 2 is ready,Review,Keep going,true', 'home after', home()));
    it.go({ name: 'review', params: { run } });
    wrong.push(is(at() === 'home #/', 'the same one again', at()));
    it.shell.stop();
    const early = await open('lesson-3-done');
    early.go({ name: 'review' });
    wrong.push(is(at() === 'home #/', 'with lessons left', at()));
    early.shell.stop();
    return wrong;
  });

  // ---- any section ----
  await check('section 2 has a test of its own: its card, its questions, and a miss that leaves section 1 alone', async () => {
    const course = withStandIn(THEORY);
    const it = await open('section-2-done', { course });
    // Its test opens four days after its checkpoint.
    it.clock.advance(POLICY.test.opensAfterDays * 24 * 60 * MINUTE);
    it.go({ name: 'songbook', params: { section: STAND_IN.id } });
    it.clock.advance(500);
    const card = [find('.fly57c h2')?.textContent, find<HTMLAnchorElement>('#way')?.hash];
    it.go({ name: 'test', params: { section: STAND_IN.id } });
    it.clock.advance(600);
    const title = find('h1')?.textContent;
    press('#start');
    it.clock.advance(600);
    const start = it.events().filter((event) => event.type === 'start').at(-1);
    const keys = start?.type === 'start' ? start.questions.map(({ id }) => id.split(':')[2]) : [];
    // Misses until it ends: at the third, or at the second by ear.
    for (let miss = 0; miss < POLICY.test.missesToFail && !at().startsWith('test-end '); miss += 1) {
      answer(it, false);
      goOn(it);
    }
    const ended = [at().startsWith('test-end '), find('h1')?.textContent];
    const status = [STAND_IN.id, section.id].map((id) => testStatus(it.events(), id, it.store.today()).state);
    // The test gave the day its lesson, so the X goes by the streak page.
    press('#close');
    await wait(50);
    it.clock.advance(500);
    const owed = location.hash.includes('page=streak');
    it.go({ name: 'songbook', params: { section: STAND_IN.id } });
    it.clock.advance(500);
    const back = [find('.fly57c .facetop')?.textContent, find('.when88')?.textContent].join(' / ');
    const gold = mastered(it.events(), section.id, it.store.today());
    it.shell.stop();
    return [is(card.join() === `Come, Thou Fount,#/test?section=${STAND_IN.id}`, 'the card', card), is(title === 'Come, Thou Fount', 'the page', title), is(keys.length === 12 && keys.filter((name) => name === 'G').length > 7, 'the questions', keys), is(ended.join() === 'true,0 right', 'the end', ended), is(status.join() === 'used,ready' && !gold, 'each section', status), is(owed, 'the X goes by the streak page', location.hash), is(back === 'Key of G / Mastery test Next try tomorrow', 'its card after', back)];
  });

  // Kept last. Ahead of the others, its ten openings left two later checks reading an address that had not changed yet.
  await check("the Songbook tab wears the test's star while a try is there to take, on home and in the songbook, and at no other time", async () => {
    const wrong: (string | false)[] = [];
    for (const [state, starred] of [['test-waiting', false], ['test-ready', true], ['test-open', true], ['test-failed', false], ['mastered', false]] as const) {
      const got: boolean[] = [];
      for (const hash of ['#/', '#/songbook']) {
        const { shell, clock } = await open(state, { hash });
        clock.advance(600);
        const tab = find('#tab-songbook');
        got.push(tab?.querySelector('.star92') !== null);
        // The star adds to the tab's name for a screen reader, and takes no room from its drawing or its word.
        if (starred) wrong.push(is(tab?.textContent === 'Songbook, a mastery test is open', `${state} ${hash}: the tab's name`, tab?.textContent), ...misfit(`${state} ${hash}`, ['#tab-home', '#tab-songbook', '#tab-songbook .star92'], [['#tab-home', '#tab-songbook']]));
        shell.stop();
      }
      wrong.push(is(got.every((has) => has === starred), `${state}: the star`, got));
    }
    return wrong;
  });

  // ---- the X. After the rest for the same reason: it opens many addresses. ----
  await check('the X asks before a lesson is left, and a lesson left starts over', async () => {
    const wrong: (string | false)[] = [];
    const lesson = async (state: string) => {
      const it = await open(state);
      const left = it.events().filter((event) => event.type === 'start').at(-1)?.run;
      if (left?.kind !== 'lesson' && left?.kind !== 'checkpoint') throw new Error(`${state} has no lesson open`);
      it.go({ name: 'lesson', params: { section: left.section, lesson: left.lesson, run: left.id } });
      return { it, left };
    };
    const sheet = () => [find('.leaving h2')?.textContent, find('#leave-line')?.innerHTML].join(' ');
    const over = "If you leave, you'll start over.";
    /** The page's name alone: Chrome drops an address change when a page has made many, as this one has by now. `checkpoint.mjs` reads the address in the app. */
    const home = () => screen().dataset['screen'] === 'home';

    // Four of ten answered.
    const { it, left } = await lesson('lesson-3-open');
    it.clock.advance(900);
    press('#close');
    const covered = [...screen().children].every((child) => child.matches('.leaving') || (child instanceof HTMLElement && child.inert));
    wrong.push(is(sheet() === `Leave this lesson? ${over}` && covered && document.activeElement?.id === 'stay' && find('#leave-far')?.textContent === '4 of 10 answered.', 'the sheet', [sheet(), covered, document.activeElement?.id]));
    // The rest of a double tap lands on the sheet, and presses nothing.
    for (const part of ['.shade100', '#leave', '#stay']) press(part);
    it.clock.advance(300);
    wrong.push(is(find('.leaving') !== null && at().startsWith('lesson '), 'a double tap', at()));
    it.clock.advance(300);
    const here = location.hash;
    key('Escape');
    it.clock.advance(300);
    wrong.push(is(find('.leaving') === null && location.hash === here && document.activeElement?.id === 'close' && ![...screen().children].some((child) => (child as HTMLElement).inert), 'Escape', [location.hash, document.activeElement?.id]));
    for (const part of ['.shade100', '#stay']) {
      press('#close');
      it.clock.advance(600);
      press(part);
      it.clock.advance(300);
      wrong.push(is(find('.leaving') === null && location.hash === here, part, location.hash));
    }
    press('#close');
    it.clock.advance(600);
    press('#leave');
    it.clock.advance(600);
    wrong.push(is(home() && find('#start')?.textContent === 'Continue' && find<HTMLAnchorElement>('#start')?.hash === '#/lesson', 'left', [at(), find('#start')?.textContent]));
    it.go({ name: 'lesson' });
    it.clock.advance(900);
    if (find('.newidea')) press('#go');
    it.clock.advance(900);
    wrong.push(is(it.run() !== '' && it.run() !== left.id && find('.foil60')?.style.width === '10%', 'opened again', [it.run(), find('.foil60')?.style.width]));
    // With nothing answered there is nothing to lose.
    press('#close');
    it.clock.advance(100);
    wrong.push(is(home(), 'nothing answered', at()));
    it.shell.stop();

    // The phone nudges once, as the note comes down, and not at all when the sheet has gone by then or nothing moves.
    const nudges = async () => {
      const { it: felt } = await lesson('lesson-3-open');
      const count = () => felt.heard.filter((line) => line.startsWith('felt noteLands')).length;
      const counts: number[] = [];
      felt.clock.advance(900);
      press('#close');
      for (const ms of [900, 100, 3000]) counts.push((felt.clock.advance(ms), count()));
      press('#stay');
      felt.clock.advance(300);
      press('#close');
      felt.clock.advance(600);
      press('#stay');
      felt.clock.advance(3000);
      felt.shell.stop();
      return [...counts, count()].join();
    };
    const moves = await nudges();
    let rests = '';
    await still(async () => {
      rests = await nudges();
      return [];
    });
    wrong.push(is(moves === '0,1,1,1' && rests === '0,0,0,0', 'the nudge', [moves, rests]));

    // To the end: the count, and the X on the last sheet of a finished lesson.
    const { it: end, left: whole } = await lesson('lesson-3-open');
    end.clock.advance(900);
    const said: string[] = [];
    for (let place = 4; place < 10; place += 1) {
      press('#close');
      said.push(find('#leave-line')?.innerHTML ?? 'no sheet');
      end.clock.advance(600);
      press('#stay');
      end.clock.advance(300);
      answer(end, true);
      if (place < 9) goOn(end);
    }
    wrong.push(is(said.join('|') === [over, over, over, `Only 3 questions to go.<br>${over}`, `Only 2 questions to go.<br>${over}`, `Only 1 question to go.<br>${over}`].join('|'), 'what it says', said));
    press('#close');
    end.clock.advance(100);
    wrong.push(is(at().startsWith('lesson-end ') && end.events().some((event) => event.type === 'end' && event.run.id === whole.id), 'every question right', at()));
    end.shell.stop();

    // A checkpoint counts what is not answered yet.
    const { it: exam } = await lesson('checkpoint-last');
    exam.clock.advance(900);
    press('#close');
    wrong.push(is(sheet() === `Leave this checkpoint? Only 1 question to go.<br>${over}` && find('.sad100') !== null, 'a checkpoint', sheet()));
    exam.shell.stop();
    return wrong;
  });

  await check('the leave sheet stops what plays and what is about to, a question closed before it was heard is heard after it, and a change that moves on does so behind the sheet', async () => {
    const wrong: (string | false)[] = [];
    const it = await open('miss-comes-first');
    const left = it.events().filter((event) => event.type === 'start').at(-1)?.run;
    if (left?.kind !== 'lesson') return ['no lesson open'];
    it.go({ name: 'lesson', params: { section: left.section, lesson: left.lesson, run: left.id } });
    // Closed at once, before its key plays.
    it.clock.advance(100);
    press('#close');
    it.clock.advance(5000);
    const under = it.notes.length;
    press('#stay');
    it.clock.advance(1500);
    const after = it.notes.length;
    wrong.push(is(under === 0 && after > 0 && find('#again.playing') !== null, 'closed before it was heard', [under, after]));
    // Closed while it plays.
    press('#close');
    const cut = it.notes.length;
    it.clock.advance(5000);
    wrong.push(is(it.notes.length === cut && find('.leaving') !== null && find('#again.playing') === null, 'closed while it plays', [cut, it.notes.length]));
    press('#stay');
    it.clock.advance(3000);
    wrong.push(is(it.notes.length === cut, 'it does not start again by itself', it.notes.length - cut));
    it.shell.stop();

    const two = await open('two-keys', { course: WHOLE });
    const run = two.events().filter((event) => event.type === 'start').at(-1)?.run;
    if (run?.kind !== 'lesson') return [...wrong, 'no lesson in two keys open'];
    two.go({ name: 'lesson', params: { section: run.section, lesson: run.lesson, run: run.id } });
    two.clock.advance(900);
    // The first question has a change in it. It is answered, and the next one like it is closed in the middle.
    let question = asked(two);
    for (let n = 0; n < 9 && (n === 0 || (question?.kind !== 'transposeChord' && question?.kind !== 'followChange')); n += 1) {
      answer(two, true);
      goOn(two);
      question = asked(two);
    }
    const chord = question?.kind === 'transposeChord' ? question.sourceNotes : question?.kind === 'followChange' ? question.answer[0] : undefined;
    if (!chord) return [...wrong, 'no second change in the lesson'];
    const wanted = new Set(chord.map((pitch) => pitch % 12));
    for (const pitch of wanted) press(`#kb .hz[data-m="${all('#kb .hz[data-m]').map((one) => Number(one.dataset['m'])).find((midi) => midi % 12 === pitch) ?? 0}"]`);
    press('.go12 #go');
    press('#close');
    const first = find('.leaving') !== null;
    two.clock.advance(1500);
    const stage = find('#stage');
    wrong.push(is(first && find('.leaving') !== null && stage?.inert === true && document.activeElement?.id === 'stay', 'a change that moves on', [first, find('.leaving') !== null, stage?.inert, document.activeElement?.id]));
    press('#stay');
    two.clock.advance(300);
    wrong.push(is(find('.leaving') === null && find('#stage')?.inert === false && find('.go12 #go') !== null, 'and back', find('#stage')?.inert));
    // The change's second chord missed and put right, and the X tapped before the whole chord sounds.
    const second = question?.kind === 'transposeChord' ? question.answer : question?.kind === 'followChange' ? (question.answer[1] ?? []) : [];
    const need = new Set(second.map((pitch) => pitch % 12));
    const keyed = all('#kb .hz[data-m]').map((one) => Number(one.dataset['m'])).filter((midi, n, list) => list.findIndex((other) => other % 12 === midi % 12) === n);
    for (const midi of keyed.filter((one) => !need.has(one % 12)).slice(0, second.length)) press(`#kb .hz[data-m="${midi}"]`);
    press('.go12 #go');
    two.clock.advance(1000);
    // The keys to play are marked in one octave. A key outside it only sounds.
    for (const midi of all('#kb .hz[data-m]').map((one) => Number(one.dataset['m'])).filter((one) => need.has(one % 12))) press(`#kb .hz[data-m="${midi}"]`);
    const mended = find('#sheet #go')?.getAttribute('aria-disabled') === null;
    press('#close');
    const silent = two.notes.length;
    two.clock.advance(1000);
    wrong.push(is(mended && find('.leaving') !== null && two.notes.length === silent, 'a chord put right as the X is tapped', [mended, find('.leaving') !== null, two.notes.length - silent]));
    two.shell.stop();
    return wrong;
  });

  return lines;
};
