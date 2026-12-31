/**
 * The two ways a checkpoint ends, in the real shell, over saved progress and a clock the
 * script moves: the climb after a try that failed, and the lanterns and the section's card
 * after one that passed. `run.mjs` opens this at each phone size and reads the results.
 */
import '../../../src/screens.css';
import '../../../src/app.css';
import { checkpointEndMount } from '../../../src/checkpoint';
import { climbTimes } from '../../../src/checkpoint/climb';
import type { Haptics, Sound } from '../../../src/core/controller';
import { createHandoff } from '../../../src/core/handoff';
import { STORAGE_KEY } from '../../../src/core/storage';
// The theory course on its own, with no course beside it. `reading.mjs` checks the two together.
import { THEORY as WHOLE } from '../../../src/courses/theory';
import { createFakeClock } from '../../../src/dev/clocks';
import { memoryBackend } from '../../../src/dev/memory-backend';
import { seed } from '../../../src/dev/seed';
import { homeMount } from '../../../src/home';
import { lessonMount } from '../../../src/lesson';
import type { Finished, TryEnded } from '../../../src/lesson/next';
import { openRun } from '../../../src/lesson/run';
import { lessonEndMount } from '../../../src/lesson-end';
import { startShell } from '../../../src/shell';
import type { AppRoute } from '../../../src/shell/routes';
import { lanternTimes } from '../../../src/core/lanterns';
import { CUE_TIMES } from '../../../src/sound/cues';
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
    proveCheckpoint(): Promise<Line[]>;
  }
}

const NOON = Date.parse('2026-12-09T12:00:00Z');
const LATE = Date.parse('2026-12-09T23:50:00Z');
const MINUTE = 60_000;
// The lanterns of a ridge with as many stops as section 1 has lessons.
const LANTERNS = lanternTimes(CUE_TIMES.lanterns, THEORY.sections[0]?.lessons.length ?? 0);
const TUNE = [67, 72, 76, 72, 76, 74, 72, 69, 67];
/** Long enough for the celebration to be over and the card's buttons to be there, in ms. */
const TO_CARD = LANTERNS.end * 1000 + 1600;

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

window.proveCheckpoint = async () => {
  const lines: Line[] = [];
  const app = document.querySelector<HTMLElement>('#app') as HTMLElement;
  const screen = () => app.querySelector<HTMLElement>('.screen') as HTMLElement;
  const find = <T extends Element = HTMLElement>(selector: string) => screen().querySelector<T>(selector);
  const all = (selector: string) => [...screen().querySelectorAll<HTMLElement>(selector)];
  const section = THEORY.sections[0];
  if (!section) throw new Error('no section 1');
  /** The section's checkpoint, and how many stops its ridge has. */
  const CHECKPOINT = section.lessons.at(-1)?.id ?? '';
  const STOPS = section.lessons.length;

  const open = async (state: string, { at = NOON, hash = '#/credits', latency = 0, course = THEORY } = {}) => {
    const { text } = await seed(state, { course, now: at, timeZone: 'UTC' });
    const clock = createFakeClock(at);
    const store = await createStore({ backend: memoryBackend(text === null ? {} : { [STORAGE_KEY]: text }), now: () => clock.now(), timeZone: 'UTC', locks: null });
    const heard: string[] = [];
    const notes: { midi: number; at: number; level: number }[] = [];
    const cue = (name: string) => () => void heard.push(name);
    let hushes = 0;
    const sound = (): Sound => ({
      wake: () => {}, awake: true, now: () => 1, hush: () => void (hushes += 1), latency: () => latency,
      note: (midi, options) => void notes.push({ midi, at: clock.elapsed() + (options?.when ?? 0) * 1000, level: options?.level ?? 0 }),
      cues: {
        right: cue('right'), wrong: cue('wrong'), fill: cue('fill'), card: cue('card'), slot: cue('slot'), chip: cue('chip'), headStart: cue('headStart'), five: cue('five'), stats: cue('stats'), streak: cue('streak'), week: cue('week'), barFull: cue('barFull'), reveal: cue('reveal'),
        climb: (steps, sign) => void heard.push(`climb ${steps.map((step) => step.toFixed(2)).join(' ')} sign ${sign.toFixed(2)}`),
        lanterns: (_, still) => void heard.push(still ? 'lanterns, still' : 'lanterns'), beat: cue('beat'), question: cue('question'), times: CUE_TIMES,
      },
    });
    const haptics: Haptics = { tap: () => {}, notify: () => {}, play: (name, timing) => void heard.push(`felt ${name} ${JSON.stringify(timing ?? null)}`), stop: () => {} };
    const [finished, tried] = [createHandoff<Finished>(), createHandoff<TryEnded>()];
    history.replaceState(null, '', hash);
    const toy = (el: HTMLElement) => { el.innerHTML = '<p>toy</p>'; return () => {}; };
    const screens = { credits: toy, lesson: lessonMount({ course, finished, tried }), home: homeMount({ course, finished }), 'checkpoint-end': checkpointEndMount({ course, tried, finished }), 'lesson-end': lessonEndMount({ course, finished }) };
    const shell = startShell({ win: window, app, sound, store, clock, screens, haptics });

    /** A checkpoint answered with these marks, saved, and where it ended. `missing` picks the questions missed, by their place. */
    const answered = (marks: readonly boolean[], id: string, of = section) => {
      const lesson = of.lessons.at(-1)?.id ?? '';
      const run = { kind: 'checkpoint', id, section: of.id, lesson } as const;
      const { toSave } = openRun(store.events(course.id), of, lesson, id, store.today());
      if (!toSave) throw new Error('that run is saved already');
      store.record(course.id, { type: 'start', run, questions: toSave });
      marks.forEach((correct, i) => {
        const question = toSave[i];
        if (question) store.record(course.id, { type: 'answer', run, questionId: question.id, correct });
      });
      const passed = marks.length === 10 && marks.filter(Boolean).length >= 8;
      store.record(course.id, { type: 'end', run, result: passed ? 'passed' : 'failed' });
      return id;
    };
    /** Goes to the end of a run, as the lesson does: with a note, so it plays. */
    const arrive = (run: string, { streak, plays = true }: { streak?: string; plays?: boolean } = {}) => {
      if (plays) {
        const question = document.createElement('div');
        question.className = 'screen';
        question.innerHTML = '<div class="track60" style="height:22px;background:#eee"></div><h1 class="prompt">The question</h1>';
        tried.leave({ run, bar: { x: 78, y: 33, width: window.innerWidth - 104 }, question });
      }
      shell.nav.go({ name: 'checkpoint-end', params: { run, ...(streak === undefined ? {} : { streak }) } } as AppRoute);
    };
    const at_ = (route: AppRoute) => shell.nav.go(route);
    return { clock, store, shell, heard, notes, answered, arrive, go: at_, hushes: () => hushes, events: () => store.events(course.id) };
  };
  const at = () => `${screen().dataset['screen']} ${location.hash}`;
  const press = (selector: string, type = 'click', detail = 1) => find(selector)?.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, detail }));
  const down = (target: Element | null = screen()) => target?.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  const key = (name: string, repeat = false) => {
    const event = new KeyboardEvent('keydown', { key: name, repeat, bubbles: true, cancelable: true });
    (document.activeElement ?? document.body).dispatchEvent(event);
    return event;
  };
  const opacity = (selector: string) => Number(getComputedStyle(find(selector) as Element).opacity);
  const fails = (got: number) => [...Array.from({ length: got }, () => true), false, false, false];
  const PASS = [true, true, true, false, true, true, true, true, true, true];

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
  const dot = () => find<SVGGElement>('.you58c circle')?.getBoundingClientRect() as DOMRect;
  const outline = () => find<SVGPathElement>('.outline58c') as SVGPathElement;

  // ---- the climb ----
  await check('the climb at every score from 0 to 7: its heading, the dot on its step, the sign, and all of it on the screen', async () => {
    const HEADS = ["Let's go again", 'You climbed 1 step', 'You climbed 2 steps', 'You climbed 3 steps', 'You climbed 4 steps', '3 more to the top', '2 more to the top', '1 more to the top'];
    const wrong: (string | false)[] = [];
    const signs = new Set<string>();
    for (const [got, heading] of HEADS.entries()) {
      const { shell, answered, arrive, heard } = await open('checkpoint-next');
      // A few tries at each score, which miss different things.
      for (let i = 0; i < 6; i += 1) {
        arrive(answered(fails(got), `try ${got} ${i}`), { plays: false });
        signs.add(find('.sign58b')?.textContent ?? '');
        const steps = all('.land58c circle').map((stop) => stop.getBoundingClientRect()).filter((r) => r.width > 0);
        const inked = all('.land58c circle').filter((stop) => stop.getAttribute('fill') === 'var(--ink)').length;
        wrong.push(is(find('h1')?.textContent === heading, `${got} right, the heading`, find('h1')?.textContent), is(inked === got, `${got} right, steps inked`, inked), is(steps.length >= 7, 'steps', steps.length));
        wrong.push(is(/^Work on/.test(find('.sign58b')?.textContent ?? '') && section.lessons.some((lesson) => find('.sign58b')?.textContent?.replaceAll(' ', '') === `Workon${lesson.title}`.replaceAll(' ', '')), `${got} right, the sign`, find('.sign58b')?.textContent));
        wrong.push(is(heard.length === 0 && find('.old58c') === null && !find('.go12')?.inert, 'opened again it plays', heard));
        wrong.push(is(!/review|tomorrow|comes back/i.test(screen().textContent ?? ''), 'it mentions the review', screen().textContent));
        wrong.push(...misfit(`${got} right`, ['h1', '#home', '#go', '.sign58b rect', '.you58c circle'], [['.sign58b rect', 'h1'], ['.sign58b rect', '#go'], ['.sign58b rect', '.you58c circle'], ['.you58c circle', '#go'], ['h1', '#home']]));
        // The flag at the top isn't under the sign.
        const flag = all('.land58c > g').at(-1)?.getBoundingClientRect();
        const sign = find('.sign58b rect')?.getBoundingClientRect();
        wrong.push(is(Boolean(flag && sign) && !(sign as DOMRect && (sign as DOMRect).right > (flag as DOMRect).left + 4 && (sign as DOMRect).left < (flag as DOMRect).right && (sign as DOMRect).top < (flag as DOMRect).bottom && (sign as DOMRect).bottom > (flag as DOMRect).top), `${got} right, the sign and the flag`, [sign, flag]));
      }
      shell.stop();
    }
    // The sign names the earliest lesson a miss comes from, and a try with many misses reaches back to the first.
    wrong.push(is(signs.size >= 3, 'the signs seen', [...signs]));
    return wrong;
  });

  await check('the climb plays: the bar becomes the hill, a step and a note for each right answer, the sign, then Try again', async () => {
    const { shell, clock, heard, answered, arrive, events } = await open('checkpoint-next');
    const times = climbTimes(5);
    arrive(answered(fails(5), 'a try'));
    const start = outline().getBoundingClientRect();
    const wrong = [
      is(Math.abs(start.left - 78) < 2 && Math.abs(start.top - 33) < 2 && Math.abs(start.width - (window.innerWidth - 104)) < 3 && Math.abs(start.height - 22) < 3, 'it starts where the bar was', start),
      is(find('.old58c')?.inert === true && find('.go12')?.inert === true && opacity('h1') === 0, 'at the start', [find('.go12')?.inert, opacity('h1')]),
      is(heard.join('; ') === `climb ${times.notes.map((time) => time.toFixed(2)).join(' ')} sign ${times.sign.toFixed(2)}; felt climb ${JSON.stringify({ steps: times.steps, sign: times.sign })}`, 'heard and felt', heard),
    ];
    const xs: number[] = [];
    clock.advance(times.land * 1000 + 20);
    wrong.push(is(find('.old58c') === null, 'the question is gone', find('.old58c')?.className));
    for (const step of times.steps) {
      clock.advance(step * 1000 + 20 - clock.elapsed());
      xs.push(Math.round(dot().x));
    }
    wrong.push(is(xs.every((x, i) => i === 0 || x > (xs[i - 1] ?? 0) + 20), 'the dot walks up', xs), is(opacity('.sign58b') === 0, 'the sign is early', opacity('.sign58b')));
    clock.advance((times.result - (times.steps.at(-1) ?? 0)) * 1000 - 60);
    wrong.push(is(opacity('.sign58b') === 0 && opacity('h1') === 0, 'the result is early', [opacity('.sign58b'), opacity('h1')]));
    clock.advance(560);
    wrong.push(is(opacity('.sign58b') === 1 && opacity('h1') === 1, 'the sign and the heading', [opacity('.sign58b'), opacity('h1')]));
    clock.advance(1000);
    const moved = events().length;
    wrong.push(is(find('.go12')?.inert === false && opacity('.go12') === 1, 'Try again', opacity('.go12')));
    clock.advance(5000);
    wrong.push(is(clock.pending().frames === 0, 'frames once it is over', clock.pending()), is(events().length === moved, 'saved something', events().length));
    shell.stop();
    return wrong;
  });

  await check('nothing of the walk starts before the bar has landed and is still, and nothing gives the result away before the dot has stopped, at every score', async () => {
    const wrong: (string | false)[] = [];
    for (let got = 0; got < 8; got += 1) {
      const { shell, clock, answered, arrive } = await open('checkpoint-next');
      arrive(answered(fails(got), 'a try'));
      const times = climbTimes(got);
      const spoken = () => [...document.querySelectorAll('[aria-live]')].filter((line) => line.textContent?.includes('Work on')).length;
      const butter = () => find('#cut58c rect')?.getAttribute('width') ?? '';
      const look = () => ({ t: clock.elapsed() / 1000, shape: outline().getAttribute('d') ?? '', x: dot().x, butter: butter(), inked: all('.land58c circle[fill="var(--ink)"]').length, dot: opacity('.you58c'), told: opacity('h1') + opacity('.sign58b') + opacity('.go12') + spoken() });
      const seen = [look()];
      while ((seen.at(-1)?.t ?? 9) < times.end + 0.1) {
        clock.advance(16);
        seen.push(look());
      }
      const landed = seen.find((moment) => moment.t >= times.land);
      const last = seen.at(-1);
      const moved = seen.filter((moment) => moment.t > times.land + 0.02 && moment.shape !== last?.shape);
      const early = seen.filter((moment) => moment.t < times.land && (moment.dot > 0 || moment.inked > 0 || moment.x !== landed?.x));
      const walked = seen.filter((moment) => moment.t < (times.at[0] ?? 0) && (moment.x !== landed?.x || moment.inked > 0 || (moment.t > times.land + 0.02 && moment.butter !== seen.find((other) => other.t > times.land + 0.02)?.butter)));
      const told = seen.filter((moment) => moment.t < times.result && moment.told > 0);
      wrong.push(is(Boolean(landed) && moved.length === 0, `${got} right, the hill moves after it lands`, moved[0]), is(early.length === 0, `${got} right, the dot before the hill is still`, early[0]), is(walked.length === 0, `${got} right, the walk starts early`, walked[0]), is(told.length === 0, `${got} right, the result is early`, told[0]), is(last?.inked === got && (last?.told ?? 0) > 3, `${got} right, the end`, last));
      if (got) wrong.push(is(Number(last?.butter) > Number(landed?.butter) + 20, `${got} right, the butter climbs`, [landed?.butter, last?.butter]));
      shell.stop();
    }
    return wrong;
  });

  await check('a try with nothing right starts and ends at the foot, and a late speaker holds the walk back for its notes', async () => {
    const none = await open('checkpoint-next');
    none.arrive(none.answered(fails(0), 'none'));
    none.clock.advance(5000);
    const wrong = [is(find('h1')?.textContent === "Let's go again" && find('.go12')?.inert === false && none.heard[0]?.startsWith('climb  sign') === true, 'nothing right', none.heard)];
    const foot = dot().x;
    none.shell.stop();
    const late = await open('checkpoint-next', { latency: 0.3 });
    late.arrive(late.answered(fails(5), 'late'));
    const times = climbTimes(5);
    late.clock.advance((times.at[0] ?? 0) * 1000 + 250);
    const held = dot().x;
    late.clock.advance(5000);
    wrong.push(is(held - foot < 38 && dot().x > foot + 150 * (window.innerWidth / 390), 'the walk', [foot, held, dot().x]));
    late.shell.stop();
    return wrong;
  });

  await check("a tap or a key skips the climb's walk and presses nothing else; the tap that opened it, and a held key, skip nothing", async () => {
    const wrong: (string | false)[] = [];
    for (const way of ['tap', 'Enter', ' ']) {
      const { shell, clock, hushes, answered, arrive } = await open('checkpoint-next');
      arrive(answered(fails(6), 'a try'));
      clock.advance(100);
      const skip = () => (way === 'tap' ? down() : key(way));
      skip();
      const early = find('.go12')?.inert;
      clock.advance(400);
      key('Enter', true);
      const held = find('.go12')?.inert;
      const before = hushes();
      skip();
      const done = [find('.go12')?.inert, find('.old58c') === null, opacity('h1')];
      wrong.push(is(early === true && held === true && done.join() === 'false,true,1' && hushes() === before + 1, way, [early, held, done]));
      if (way === 'tap') {
        // The same tap's click lands where Try again now is.
        press('#go');
        wrong.push(is(at().startsWith('checkpoint-end'), 'the click after a skip', at()));
        press('#go');
        wrong.push(is(at().startsWith('lesson '), 'a second tap', at()));
      }
      shell.stop();
    }
    const { shell, clock, answered, arrive } = await open('checkpoint-next');
    arrive(answered(fails(6), 'a try'));
    clock.advance(400);
    down(find('#home'));
    press('#home');
    wrong.push(is(at() === 'home #/', 'the way home, in the middle of it', at()));
    shell.stop();
    return wrong;
  });

  await check('with less motion asked for, the climb stands finished at once and still sounds', () => still(async () => {
    const { shell, clock, heard, answered, arrive } = await open('checkpoint-next');
    arrive(answered(fails(6), 'a try'));
    const got = [find('.old58c') === null, find('.go12')?.inert, opacity('h1'), clock.pending().frames, heard.length];
    shell.stop();
    return [is(got.join() === 'true,false,1,0,2', 'at once', got)];
  }));

  await check('a try that was the first lesson today: its streak page comes on the way home, Try again carries it, and closing the next try plays it', async () => {
    const wrong: (string | false)[] = [];
    const leaves = await open('checkpoint-next');
    leaves.arrive(leaves.answered(fails(2), 'first'), { streak: 'first' });
    leaves.clock.advance(5000);
    press('#home');
    wrong.push(is(at() === 'lesson-end #/lesson-end?day=first&page=streak&run=first' && find('.ld.settled') === null && leaves.heard.includes('streak'), 'the way home', [at(), leaves.heard]));
    leaves.clock.advance(5000);
    press('#ldgo');
    // The streak's notes build for 1.1 s before home opens.
    leaves.clock.advance(1200);
    wrong.push(is(at() === 'home #/' && all('.ridge [data-m]').length === STOPS - 1 && find('.ridge .here') !== null, 'then home', [at(), all('.ridge [data-m]').length]));
    leaves.clock.advance(7000);
    wrong.push(is(!leaves.heard.includes('fill') && find('#streak')?.classList.contains('on') === true, 'home inked a stop, or left the day unlit', leaves.heard));
    leaves.shell.stop();

    const again = await open('checkpoint-next');
    again.arrive(again.answered(fails(2), 'first'), { streak: 'first' });
    again.clock.advance(5000);
    press('#go');
    wrong.push(is(new RegExp(`^lesson #/lesson\\?lesson=${CHECKPOINT}&run=[^&]+&section=${section.id}&streak=first$`).test(at()) && !at().includes('run=first'), 'Try again', at()), is(all('.track60').length === 1 && find('.foil60')?.style.width === '10%', 'its bar', find('.foil60')?.style.width));
    // Closed before a question is answered, the streak page is still owed, and it plays.
    again.clock.advance(1000);
    press('#close, .ltop .round');
    wrong.push(is(at() === 'lesson-end #/lesson-end?day=first&page=streak&run=first' && find('.ld.settled') === null, 'closing it', at()));
    again.shell.stop();

    const not = await open('lesson-3-done');
    not.arrive(not.answered(fails(2), 'second'));
    not.clock.advance(5000);
    press('#home');
    wrong.push(is(at() === 'home #/', 'not the first lesson today', at()));
    not.shell.stop();
    return wrong;
  });

  await check('past midnight a failed try still has its streak page, and a day after that it is home', async () => {
    const { shell, clock, answered, arrive } = await open('checkpoint-next', { at: LATE });
    arrive(answered(fails(4), 'late'), { streak: 'late' });
    clock.advance(20 * MINUTE);
    press('#home');
    const there = at();
    shell.nav.go({ name: 'credits' });
    clock.advance(24 * 60 * MINUTE);
    arrive('late', { plays: false });
    const old = at();
    arrive('no such run', { plays: false });
    const none = at();
    shell.stop();
    return [is(there.startsWith('lesson-end') && there.includes('page=streak'), 'past midnight', there), is(old === 'home #/', 'two days on', old), is(none === 'home #/', 'no such run', none)];
  });

  // ---- the lanterns ----
  await check("the lanterns: the mountain doesn't move until the page shrinks, and then it lands on the card's own ridge", async () => {
    const { shell, clock, heard, answered, arrive } = await open('checkpoint-next');
    arrive(answered(PASS, 'a pass'));
    const wrong = [is(heard[0] === 'lanterns' && heard[1] === `felt lanterns ${JSON.stringify({ stops: LANTERNS.stops, bursts: LANTERNS.bursts, land: LANTERNS.land, end: LANTERNS.end })}`, 'heard and felt', heard)];
    const spot = () => (find('.line58c') as Element).getBoundingClientRect();
    const first = spot();
    let most = 0;
    const lit: number[] = [];
    for (let ms = 0; ms < LANTERNS.shrink * 1000 - 40; ms += 40) {
      clock.advance(40);
      const now = spot();
      most = Math.max(most, Math.abs(now.x - first.x), Math.abs(now.y - first.y), Math.abs(now.width - first.width), Math.abs(now.height - first.height));
      lit.push(all('.st58c').filter((stop) => stop.getAttribute('fill') !== 'var(--paper)').length);
    }
    wrong.push(is(most === 0, 'the outline moved, in px', most), is(Math.max(...lit) === STOPS && lit.every((count, i) => i === 0 || count >= (lit[i - 1] ?? 0)), 'stops lit', lit.at(-1)));
    const ridge = (find('.face.front .mini > path') as Element).getBoundingClientRect();
    const small = find('.face.front .mini')?.getBoundingClientRect() as DOMRect;
    clock.advance((LANTERNS.end - LANTERNS.shrink) * 1000 - 5);
    const last = spot();
    wrong.push(is(Math.abs(last.left - ridge.left) < 1.5 && Math.abs(last.width - ridge.width) < 3 && Math.abs(last.top - ridge.top) < 1.5 && Math.abs(last.height - ridge.height) < 3, 'where it lands', [last, ridge, small]));
    clock.advance(60);
    wrong.push(is(find('.stage58c') === null, 'it is gone', find('.stage58c')?.className), is(clock.pending().frames === 0, 'frames after', clock.pending().frames));
    clock.advance(1600);
    wrong.push(is(find('h1')?.textContent === 'What tune did you climb?' && heard.at(-1) === 'question' && find('#play') !== null && !find('#play')?.closest('[inert]'), 'the card', [find('h1')?.textContent, heard]));
    wrong.push(...misfit('the card', ['h1', '#close', '.songcard14', '#play'], [['.songcard14', '#play'], ['.songcard14', 'h1']]));
    shell.stop();
    return wrong;
  });

  await check('a tap or a key skips the lanterns to the card and presses nothing else; the tap that started them, and a held key, skip nothing', async () => {
    const wrong: (string | false)[] = [];
    for (const way of ['tap', 'Enter', ' ']) {
      const { shell, clock, answered, arrive, hushes, events } = await open('checkpoint-next');
      arrive(answered(PASS, 'a pass'));
      const saved = events().length;
      const skip = () => (way === 'tap' ? down() : key(way));
      clock.advance(400);
      skip();
      const early = find('.stage58c') !== null;
      clock.advance(1000);
      key('Enter', true);
      const held = find('.stage58c') !== null;
      const before = hushes();
      skip();
      const gone = find('.stage58c') === null;
      if (way === 'tap') press('#close');
      clock.advance(1600);
      wrong.push(is(early && held && gone && hushes() > before && at().startsWith('checkpoint-end') && !find('#play')?.closest('[inert]'), way, [early, held, gone, at()]), is(events().length === saved, 'saved something', events().length - saved));
      shell.stop();
    }
    return wrong;
  });

  await check('with less motion asked for, the lanterns are one still picture with its three big bursts, then the card', () => still(async () => {
    const { shell, clock, heard, answered, arrive } = await open('checkpoint-next');
    arrive(answered(PASS, 'a pass'));
    const shown = (find('.st58c') as Element).getAttribute('fill');
    const html = find('.ridge58c')?.outerHTML;
    clock.advance(2000);
    const same = html === find('.ridge58c')?.outerHTML && clock.pending().frames === 0;
    clock.advance(3000);
    const got = [heard[0], shown !== 'var(--paper)', same, find('.stage58c') === null, !find('#play')?.closest('[inert]')];
    shell.stop();
    return [is(got.join() === 'lanterns, still,true,true,true,true', 'the still', got)];
  }));

  // ---- the card ----
  await check("the section's card: the whole tune, a wrong name that loses nothing, the right one saved at once, the turn, and on to the page about its mastery test, the stats, the streak, and home", async () => {
    const { shell, clock, heard, notes, answered, arrive, events } = await open('checkpoint-next');
    arrive(answered(PASS, 'a pass'), { streak: 'a pass' });
    clock.advance(TO_CARD);
    const wrong: (string | false)[] = [is(!/amazing|grace/i.test(screen().querySelector('.face.front')?.textContent ?? '') && find('.face.back')?.getAttribute('aria-hidden') === 'true', 'the card says its name', find('.face.front')?.textContent)];
    press('#play');
    const tune = notes.map((note) => note.midi);
    wrong.push(is(tune.join() === TUNE.join(), 'the tune', tune), is(find('h1')?.textContent === 'Know this tune?' && all('.opt').length === 3, 'it asks', find('h1')?.textContent));
    wrong.push(...misfit('the guess', ['h1', '.songcard14', '.opt[data-name="0"]', '.opt[data-name="2"]', '#again'], [['.songcard14', '.opts'], ['.opts', '#again']]));
    clock.advance(1000);
    const before = events().length;
    press('.opt[data-name="2"]');
    const missed = events().at(-1);
    clock.advance(1000);
    wrong.push(is(missed?.type === 'answer' && !missed.correct && missed.questionId.includes('nameTune') && all('.opt.no').length === 1 && find('#go') === null, 'a wrong name', missed));
    press('.opt[data-name="1"]');
    const named = events().at(-1);
    clock.advance(900);
    wrong.push(is(events().length === before + 2 && named?.type === 'answer' && named.correct && named.run.id === 'a pass', 'the right name, saved at once', named));
    wrong.push(is(Boolean(find('#go')?.closest('[inert]')), 'the button before it arrives', 'can be pressed'));
    clock.advance(6000);
    wrong.push(is(find('h1')?.textContent === "That's the one" && find('.songcard14.turned') !== null && find('#go')?.textContent === 'Keep your streak going' && all('.slots .in').length === 2 && heard.includes('card') && heard.includes('slot'), 'turned', [find('h1')?.textContent, all('.slots .in').length, heard]));
    // The course's first card says nothing of its mastery test under the strip: the next page is about it.
    wrong.push(is(find('.when90') === null, 'the line under the strip', find('.when90')?.textContent));
    wrong.push(...misfit('turned', ['h1', '.songcard14', '#go', '#again', '.strip'], [['.songcard14', '.strip'], ['.strip', '#go'], ['#go', '#again']]));
    press('#go');
    // The page says the day and what passing does. The gold face is over the plain one, hidden from a screen reader, and Continue can't be pressed until it has come.
    const told = [at(), find('.ld.settled') === null, /^Mastery test opens (Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day$/.test(find('h1')?.textContent ?? ''), find('.say92')?.textContent, find('.over92')?.getAttribute('aria-hidden'), find('.over92 .foil40') !== null, all('.hint92 .badge40').length, Boolean(find('#ldgo')?.closest('[inert]'))];
    wrong.push(is(told.join() === 'lesson-end #/lesson-end?day=first&page=test&run=a%20pass,true,true,Pass the test and this card turns gold.,true,true,0,true', 'the page about the test', told));
    clock.advance(3000);
    wrong.push(is(!find('#ldgo')?.closest('[inert]') && getComputedStyle(find('.over92 .face') as Element).animationName === 'peek92', 'the page, arrived', getComputedStyle(find('.over92 .face') as Element).animationName));
    wrong.push(...misfit('the page about the test', ['h1', '.hint92', '.say92', '#ldgo'], [['h1', '.hint92'], ['.hint92', '.say92'], ['.say92', '#ldgo']]));
    press('#ldgo');
    clock.advance(1000);
    wrong.push(is(at() === 'lesson-end #/lesson-end?day=first&run=a%20pass' && find('.ld.settled') === null && find('.score95 .sr')?.textContent === '34 XP', 'the stats', [at(), find('.score95 .sr')?.textContent]));
    clock.advance(3000);
    press('#ldgo');
    clock.advance(1000);
    wrong.push(is(at().includes('page=streak'), 'the streak', at()));
    clock.advance(6000);
    press('#ldgo');
    clock.advance(1200);
    wrong.push(is(at() === 'home #/' && all('.ridge [data-m]').length === STOPS - 1, 'home, before the stop inks', all('.ridge [data-m]').length));
    clock.advance(6000);
    wrong.push(is(all('.ridge [data-m]').length === STOPS && heard.includes('fill') && find('.card small')?.textContent === 'Until section 2 is ready', 'home, with its last stop', all('.ridge [data-m]').length));
    shell.stop();
    return wrong;
  });

  await check('reloaded on the card, it is silent and as far along as it was: face down until the tune is named, turned after', async () => {
    const { shell, clock, heard, answered, arrive, store } = await open('checkpoint-next');
    arrive(answered(PASS, 'a pass'), { plays: false });
    const wrong = [is(find('.stage58c') === null && find('#play') !== null && find('.songcard14.turned') === null && heard.length === 0, 'before the name', [at(), heard])];
    wrong.push(...misfit('reloaded', ['h1', '#close', '.songcard14', '#play'], [['.songcard14', '#play']]));
    store.record(THEORY.id, { type: 'answer', run: { kind: 'checkpoint', id: 'a pass', section: section.id, lesson: CHECKPOINT }, questionId: 'v1:nameTune:amazing-grace', correct: true });
    shell.nav.go({ name: 'credits' });
    // Even sent here with a note, a card that has turned stays turned.
    arrive('a pass');
    wrong.push(is(find('.stage58c') === null && find('.songcard14.turned') !== null && find('#go')?.textContent === 'Keep your streak going' && heard.length === 0, 'after it', [at(), heard]));
    clock.advance(1000);
    press('#go');
    wrong.push(is(at() === 'lesson-end #/lesson-end?page=test&run=a%20pass' && find('.ld.settled') === null, 'then', at()));
    // Come back to, the page about the test is at rest: nothing moves, the gold shows along one edge, and Continue goes on to the stats.
    shell.nav.go({ name: 'credits' });
    shell.nav.go({ name: 'lesson-end', params: { run: 'a pass', page: 'test' } });
    const rest = getComputedStyle(find('.over92 .face') as Element);
    wrong.push(is(find('.ld.settled') !== null && rest.animationName === 'none' && !find('#ldgo')?.closest('[inert]') && heard.length === 0, 'the page about the test, come back to', [at(), rest.animationName, heard]));
    wrong.push(...misfit('the page at rest', ['h1', '.hint92', '.say92', '#ldgo'], [['h1', '.hint92'], ['.hint92', '.say92'], ['.say92', '#ldgo']]));
    press('#ldgo');
    clock.advance(1000);
    wrong.push(is(at() === 'lesson-end #/lesson-end?run=a%20pass' && find('.score95') !== null, 'and on to the stats', at()));
    shell.stop();
    return wrong;
  });

  await check("a later section's card says which day its mastery test opens under the strip, and goes straight to the stats", async () => {
    const second = WHOLE.sections[1];
    if (!second) throw new Error('no section 2');
    const { shell, clock, answered, arrive } = await open('section-2-checkpoint-next', { course: WHOLE });
    arrive(answered(PASS, 'two', second));
    clock.advance(TO_CARD);
    press('#play');
    clock.advance(1000);
    press(`.opt[data-name="${second.card.names.indexOf(second.tune.title)}"]`);
    clock.advance(7000);
    // The same hollow star as the songbook's row, and one line. Nothing else on the page moves for it.
    const wrong: (string | false)[] = [is(/^Mastery test opens (Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day$/.test(find('.when90')?.textContent ?? '') && find('.when90 svg') !== null && !find('.when90')?.closest('[inert]'), 'when the test opens', find('.when90')?.textContent)];
    wrong.push(...misfit('turned', ['h1', '.songcard14', '#go', '#again', '.strip', '.when90'], [['.songcard14', '.strip'], ['.strip', '.when90'], ['.when90', '#go'], ['#go', '#again']]));
    press('#go');
    wrong.push(is(at() === 'lesson-end #/lesson-end?run=two' && find('.score95') !== null, 'the stats', at()));
    // Asked for by its address, the page about the test is the stats: only the course's first card has it.
    shell.nav.go({ name: 'credits' });
    shell.nav.go({ name: 'lesson-end', params: { run: 'two', page: 'test' } });
    wrong.push(is(at() === 'lesson-end #/lesson-end?run=two' && find('.score95') !== null && find('.told92') === null, 'its address', at()));
    shell.stop();
    return wrong;
  });

  await check('the X on the card goes home with its last stop, and a checkpoint passed again goes to the stats with no second card', async () => {
    const { shell, clock, answered, arrive } = await open('checkpoint-next');
    arrive(answered(PASS, 'a pass'));
    clock.advance(TO_CARD);
    press('#close');
    clock.advance(6000);
    const wrong = [is(at() === 'home #/' && all('.ridge [data-m]').length === STOPS, 'the X', [at(), all('.ridge [data-m]').length])];
    const again = await (async () => {
      arrive(answered(Array.from({ length: 10 }, () => true), 'again'));
      return [at(), find('.score95 .sr')?.textContent];
    })();
    wrong.push(is(again.join() === 'lesson-end #/lesson-end?run=again,40 XP', 'passed again', again));
    // A try that fails after a pass takes nothing back.
    shell.nav.go({ name: 'credits' });
    arrive(answered(fails(3), 'worse'), { plays: false });
    press('#home');
    wrong.push(is(at() === 'home #/' && all('.ridge [data-m]').length === STOPS, 'failed after a pass', all('.ridge [data-m]').length));
    shell.stop();
    return wrong;
  });

  await check('a pass that follows a failed try the same day still plays the streak page, once', async () => {
    const { shell, clock, heard, answered, arrive } = await open('checkpoint-next');
    answered(fails(2), 'first');
    arrive(answered(PASS, 'a pass'), { streak: 'first' });
    clock.advance(400 + 100);
    down();
    press('.songcard14');
    clock.advance(2000);
    press('#play');
    clock.advance(1000);
    press('.opt[data-name="1"]');
    clock.advance(6000);
    press('#go');
    // The page about the mastery test comes first and keeps the streak page owed.
    clock.advance(3000);
    press('#ldgo');
    clock.advance(1000);
    const stats = at();
    clock.advance(3000);
    press('#ldgo');
    clock.advance(1000);
    const streak = at();
    clock.advance(6000);
    press('#ldgo');
    clock.advance(7000);
    const home = at();
    shell.stop();
    return [is(stats.includes('day=first') && !stats.includes('page=') && streak.includes('page=streak') && home === 'home #/' && heard.filter((name) => name === 'streak').length === 1, 'the pages', [stats, streak, home])];
  });
  await wait(0);
  return lines;
};
