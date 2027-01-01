/**
 * Real lessons from section 1, played through the real shell and the real lesson screen,
 * with saved progress in memory and a clock the script moves. `run.mjs` reads the results.
 *
 * The script answers by reading the run's saved question list, as a learner who knows the
 * answers would, and taps the same controls a finger would. Six sittings, in the order the
 * path offers them: one all right, one with misses and a report, one closed partway and
 * picked up the next day, one with a wrong chord in the middle of a change, one reloaded on
 * its review page with a question missed twice, and one with every question missed.
 *
 * After each one it goes on through the pages after a lesson to home, as a learner does, and
 * checks what each shows and plays: the streak after the day's first lesson and no other.
 *
 * In every sitting it reads the bar's width at rest after each answer, and looks for the
 * review page where it should be and nowhere else.
 *
 * Then the remount check on the lesson screen: sample lessons and a real one.
 */
import '../../../src/screens.css';
import '../../../src/app.css';
import type { Haptics, Mount, Route, Sound } from '../../../src/core/controller';
import type { AnswerEvent, RunStartEvent } from '../../../src/core/events';
import { createHandoff } from '../../../src/core/handoff';
import { THEORY as WHOLE } from '../../../src/courses';
import { SECTION_1 } from '../../../src/courses/theory';
import { createFakeClock } from '../../../src/dev/clocks';
import { samples } from '../../../src/dev/lesson-sample';
import { memoryBackend } from '../../../src/dev/memory-backend';
import { checkRemount } from '../../../src/dev/remount';
import { questionById, reviewSchedule } from '../../../src/engine';
import { tallyTimes } from '../../../src/lesson-end/tally';
import { homeMount } from '../../../src/home';
import { lessonMount } from '../../../src/lesson';
import { askFor } from '../../../src/lesson/asks';
import type { Ask } from '../../../src/lesson/asks';
import { barSteps } from '../../../src/lesson/bar';
import { LOW, HIGH } from '../../../src/lesson/keys';
import type { Finished } from '../../../src/lesson/next';
import { lessonEndMount } from '../../../src/lesson-end';
import { nextLesson } from '../../../src/progress';
import { startShell } from '../../../src/shell';
import type { AppRoute } from '../../../src/shell/routes';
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
    proveLesson(): Promise<Line[]>;
  }
}

const ZONE = 'America/New_York';
const START = Date.parse('2026-12-08T15:00:00Z');
const pc = (midi: number) => ((midi % 12) + 12) % 12;

window.proveLesson = async () => {
  const lines: Line[] = [];
  const note = (ok: boolean, name: string, detail: readonly string[] = []) => void lines.push({ ok, name, detail });

  const clock = createFakeClock(START);
  const store = await createStore({ backend: memoryBackend(), now: () => clock.now(), timeZone: ZONE, locks: null });
  // The first visit is over, or home would open on it.
  store.record(THEORY.id, { type: 'end', run: { kind: 'warmup', id: 'warmup' }, result: 'completed' });
  const heard: string[] = [];
  const cue = (name: string) => () => void heard.push(name);
  const sound = (): Sound => ({
    wake: () => {}, awake: true, now: () => clock.elapsed() / 1000, hush: () => {}, latency: () => 0, note: () => {},
    cues: { right: cue('right'), wrong: cue('wrong'), fill: cue('fill'), card: cue('card'), slot: cue('slot'), chip: cue('chip'), headStart: cue('headStart'), five: cue('five'), stats: cue('stats'), streak: cue('streak'), week: cue('week'), barFull: cue('barFull'), reveal: cue('reveal'), climb: cue('climb'), lanterns: cue('lanterns'), question: cue('question'), times: CUE_TIMES },
  });
  const reports: { id: string | null; text: string }[] = [];
  const finished = createHandoff<Finished>();
  const screens = { home: homeMount({ course: THEORY, finished }), 'lesson-end': lessonEndMount({ course: THEORY, finished }), lesson: lessonMount({ course: THEORY, finished, report: (ask, text) => void reports.push({ id: ask.id, text }) }) };
  const app = document.querySelector<HTMLElement>('#app') as HTMLElement;
  /** The light taps the app asked for, such as the review page's count. */
  let taps = 0;
  const haptics: Haptics = { tap: () => void (taps += 1), notify: () => {}, play: () => {}, stop: () => {} };
  const start = () => startShell({ win: window, app, sound, store, clock, screens, haptics });
  let shell = start();
  const restart = () => {
    shell.stop();
    shell = start();
  };

  const screen = () => app.querySelector<HTMLElement>('.screen') as HTMLElement;
  const find = (selector: string) => screen().querySelector<HTMLElement | SVGElement>(selector);
  const tap = (selector: string) => {
    const target = find(selector);
    if (!target) throw new Error(`nothing to tap at ${selector}, on "${screen().querySelector('h1')?.textContent ?? ''}"`);
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  };
  /** The moment after a tap that goes on, with the next question where its slide takes it. */
  const arrived = () => {
    clock.advance(50);
    screen().querySelector('.left62')?.dispatchEvent(new AnimationEvent('animationend', { animationName: 'left62' }));
  };
  const events = () => store.events(THEORY.id);
  const startOf = (runId: string) => events().find((event): event is RunStartEvent => event.type === 'start' && event.run.id === runId);
  const runId = () => new URLSearchParams(location.hash.split('?')[1] ?? '').get('run') ?? '';
  const asksOf = (runId: string): Ask[] => (startOf(runId)?.questions ?? []).map((listed) => {
    const question = questionById(listed.id);
    if (!question) throw new Error(`no question ${listed.id}`);
    const run = startOf(runId)?.run;
    const lesson = SECTION_1.lessons.find((item) => run && 'lesson' in run && item.id === run.lesson);
    return askFor({ question, review: listed.review === true, ...(listed.choices ? { choices: listed.choices } : {}) }, { ...(lesson ? { lesson } : {}) });
  });
  /** The keys to play for a step: the ones that aren't down already. */
  const left = (step: { readonly want: readonly number[]; readonly given?: readonly number[] }) => step.want.filter((m) => !step.given?.includes(m));
  const wrongKeys = (want: readonly number[], count: number) => {
    const out: number[] = [];
    for (let m = LOW; m <= HIGH && out.length < count; m++) if (!want.some((w) => pc(w) === pc(m)) && !out.some((o) => pc(o) === pc(m))) out.push(m);
    return out;
  };

  // ---- the bar ----
  /** How full the bar is drawn, 0 to 1, or -1 where there is no bar. */
  const full = () => Number.parseFloat(find('.foil60')?.style.width ?? '-100') / 100;
  /** What was wrong with the bar or the review page, in the sitting being played. */
  const wrongs: string[] = [];
  const near = (a: number, b: number | undefined) => b !== undefined && Math.abs(a - b) < 0.0001;
  /** Checks the bar at rest. `rights` is how many of the sitting's questions have been right. */
  const barAt = (rights: number, when: string, total = 10) => {
    const want = barSteps(total)[rights];
    if (!near(full(), want)) wrongs.push(`${when}: the bar is at ${full()}, not ${want}`);
  };

  /** Settles one question as the script was asked to: right, or wrong first and then fixed where the screen asks for that. `sheetUp` runs with the last sheet up and everything at rest. */
  const settle = (ask: Ask, wrongAt: number | null, reportText: string | null, sheetUp: () => void = () => {}) => {
    if (ask.form === 'keys') {
      ask.steps.forEach((step, index) => {
        const wrong = wrongAt === index;
        for (const m of wrong ? wrongKeys(step.want, left(step).length) : left(step)) tap(`#kb g[data-m="${m}"]`);
        const last = index === ask.steps.length - 1;
        clock.advance(400);
        if (ask.lands && last) {
          // Check waits for the landing to be heard.
          if (!find('.go12 #go:disabled')) wrongs.push('Check opened before the change landed');
          clock.advance(1500);
        }
        tap('#go');
        if (!wrong && !last) {
          // A right chord in the middle of a change moves on by itself.
          clock.advance(1000);
          return;
        }
        if (wrong && step.want.length > 1) {
          clock.advance(700);
          // The keys to play can be reached by Tab, so the fix can be done without a pointer.
          const keys = [...document.querySelectorAll('#kb g[data-m]')];
          fixable.push(keys.length > 0 && keys.every((key) => key.getAttribute('tabindex') === '0') && document.activeElement?.matches('#kb g[data-m]') === true);
          for (const m of step.want) tap(`#kb g[data-m="${m}"]`);
          clock.advance(400);
        }
        if (reportText !== null && last) report(reportText);
        clock.advance(1200);
        if (last) sheetUp();
        tap('#sheet #go');
        arrived();
      });
      return;
    }
    // A change with one chord left out, and a chart with one bar asked for, each have one tile to pick, as a chord to name has.
    const right = ask.form === 'change' ? (ask.answer[ask.shown.indexOf(null)] ?? '') : ask.form === 'chart' ? (ask.answer[0] ?? '') : ask.answer;
    const pick = wrongAt === null ? right : (ask.choices.find((choice) => choice.value !== right)?.value ?? '');
    tap(`.tile[data-a="${pick}"]`);
    tap('#go');
    if (reportText !== null) report(reportText);
    clock.advance(1200);
    sheetUp();
    tap('#sheet #go');
    arrived();
  };
  const report = (text: string) => {
    tap('#flag');
    const box = find('#rtext') as HTMLTextAreaElement;
    box.value = text;
    box.dispatchEvent(new Event('input'));
    tap('#rsend');
  };

  /** Opens the next lesson from home's link and plays it. `misses` maps a question's place to the chord to get wrong, 0 for a single answer. */
  /** For each wrong chord, whether its keys could be reached by Tab and one had focus. */
  const fixable: boolean[] = [];
  /** For each sitting opened from home, whether the screen kept the class its answers slide with. */
  const lifted: boolean[] = [];
  const sit = async (plan: ReadonlyMap<number, number> | ((asks: readonly Ask[]) => ReadonlyMap<number, number>), options: { stopAfter?: number; reportAt?: number } = {}) => {
    const id = await open();
    lifted.push(screen().classList.contains('lift'));
    if (find('.newidea')) tap('#go');
    arrived();
    const asks = asksOf(id);
    const misses = typeof plan === 'function' ? plan(asks) : plan;
    const queue = asks.map((ask, slot) => ({ ask, slot, back: false }));
    let rights = 0;
    const bars = new Set<unknown>([find('.ltop')]);
    barAt(0, 'at the start', asks.length);
    for (let at = 0; at < queue.length; at++) {
      // The review page: after the last question, only when one was missed, and never again.
      const want = at === asks.length;
      if (want !== (find('.deck60b') !== null)) wrongs.push(want ? 'no review page before the first miss came back' : `a review page before question ${at + 1}`);
      if (options.stopAfter === at) return { id, asks, misses, stopped: at };
      if (find('.deck60b')) reviewed(queue.slice(at).map((entry) => entry.ask));
      const entry = queue[at];
      if (!entry) break;
      const shown = find('h1')?.textContent;
      // One that comes back has the words that stand on their own.
      const says = entry.back ? entry.ask.again ?? entry.ask.text : entry.ask.text;
      if (shown !== says) throw new Error(`question ${at + 1} shows "${shown}", the saved list says "${says}"`);
      const wrongAt = entry.back ? null : (misses.get(entry.slot) ?? null);
      if (wrongAt !== null) queue.push({ ...entry, back: true });
      else rights += 1;
      const checkAt = goBox();
      settle(entry.ask, wrongAt, options.reportAt === at ? 'The keys look wrong here.' : null, () => {
        barAt(rights, `answer ${at + 1}, ${wrongAt === null ? 'right' : 'missed'}`, asks.length);
        bars.add(find('.ltop'));
        if (goBox() !== checkAt) wrongs.push(`answer ${at + 1}: Continue is at ${goBox()}, and Check was at ${checkAt}`);
        lastGo = goBox();
        const left = queue.length - at - 1;
        if ((full() === 1) !== (left === 0)) wrongs.push(`answer ${at + 1}: the bar is ${full() === 1 ? 'full' : 'not full'} with ${left} to go`);
      });
    }
    if (bars.size !== 1) wrongs.push(`the bar was ${bars.size} elements in one lesson`);
    return { id, asks, misses, stopped: null };
  };
  /** Where the button at the foot of the screen is drawn, with the page scrolled all the way down. */
  const goBox = () => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    const box = find('#sheet #go, .go12 #go')?.getBoundingClientRect();
    return box ? [box.left, box.top, box.right, box.bottom].map((x) => Math.round(x)).join(' ') : 'nowhere';
  };
  let lastGo = '';
  /** Looks the review page over once its count is done, and goes on to the first missed question. */
  const reviewed = (missed: readonly Ask[]) => {
    if (goBox() !== lastGo) wrongs.push(`the review page's Continue is at ${goBox()}, and the sheet's was at ${lastGo}`);
    if (document.documentElement.scrollHeight > window.innerHeight) wrongs.push(`the review page is ${document.documentElement.scrollHeight} px tall in a window of ${window.innerHeight}`);
    const before = full();
    const felt = taps;
    const heard0 = heard.length;
    if (document.activeElement !== find('h1')) wrongs.push('the review page did not take focus to its heading');
    clock.advance(100);
    const said = document.querySelector('.liveline')?.textContent ?? '';
    if (!said.startsWith('Review mistakes. ')) wrongs.push(`the review page was announced as "${said}"`);
    clock.advance(2500);
    const cards = [...screen().querySelectorAll('.card60b')];
    if (cards.length !== missed.length || cards.some((card, j) => !card.textContent?.includes(missed[j]?.again ?? missed[j]?.text ?? '-') || !card.classList.contains('in60b'))) wrongs.push(`the review page has ${cards.length} cards for ${missed.length} misses`);
    if (taps - felt !== missed.length) wrongs.push(`the review page tapped ${taps - felt} times for ${missed.length} misses`);
    if (heard.length !== heard0) wrongs.push('the review page played a cue');
    if (full() !== before) wrongs.push('the review page moved the bar');
    tap('#go');
    arrived();
  };
  /** Taps home's link to the next lesson, and waits for the address to name the new sitting. */
  async function open(): Promise<string> {
    // Home ignores a tap in its first moment, which would be the second half of a double tap.
    clock.advance(500);
    tap('#start');
    // The button presses in, and the lesson opens when its outline has filled the screen.
    clock.advance(900);
    for (let tries = 0; tries < 100 && !(screen().dataset['screen'] === 'lesson' && runId()); tries++) await new Promise((done) => setTimeout(done, 10));
    // The lesson's parts come in a part at a time, by the page's own time. What is measured is the lesson once they are in.
    document.getAnimations().forEach((animation) => { if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish(); });
    clock.advance(50);
    const id = runId();
    if (!id) throw new Error(`home's link did not open a lesson: ${location.hash}`);
    return id;
  }
  const answersOf = (id: string) => events().filter((event): event is AnswerEvent => event.type === 'answer' && event.run.id === id);
  const endsOf = (id: string) => events().filter((event) => event.type === 'end' && event.run.id === id);
  const at = () => screen().dataset['screen'];
  /** Goes from a finished lesson to home as a learner does. Returns what was wrong on the way. `reload` reloads the streak page partway through. */
  const leave = (id: string, { first, right, total = 10, found, streak, reload = false }: { first: boolean; right: number; total?: number; found: number; streak: number; reload?: boolean }): string[] => {
    const wrong: string[] = [];
    const say = (ok: boolean, text: string) => void (ok || wrong.push(text));
    const said = () => document.querySelector('.liveline')?.textContent ?? '';
    say(endsOf(id).length === 1, `${endsOf(id).length} ends`);
    say(at() === 'lesson-end' && runId() === id && location.hash.includes('day=first') === first, `the lesson ended on ${location.hash}`);
    say(heard.at(-1) === 'stats', `the stats page opened with ${heard.at(-1)}`);
    const bar = () => find('.go12') as HTMLElement | null;
    // The XP: 10 for the lesson, 1 for each first-try right, and 5 more for none missed, one row each, with a row worth nothing left out.
    const xp = 10 + right + (right === total ? 5 : 0);
    const rows = right === 0 ? 1 : right === total ? 3 : 2;
    const { go } = tallyTimes(rows);
    say(bar()?.inert === true, 'Continue could be pressed as the stats arrived');
    clock.advance(go * 1000 - 100);
    say(bar()?.inert === true, 'Continue could be pressed before it could be seen');
    clock.advance(400);
    say(bar()?.inert === false, 'Continue never came');
    const rowsSaid = [...screen().querySelectorAll('.row95')].map((row) => row.textContent);
    say(find('.score95 .sr')?.textContent === `${xp} XP` && rowsSaid.length === rows && rowsSaid[0] === 'Lesson done+10 XP' && (right === 0 || rowsSaid[1] === `${right} of ${total} right first try+${right} XP`), `the stats say ${find('.score95 .sr')?.textContent}: ${rowsSaid.join(' | ')}`);
    say(said().includes(`${xp} XP`), `the stats were announced as "${said()}"`);
    /** Continue, pressed twice. The streak page takes longer to leave: its notes build before home opens. */
    const press = (leaves = 200) => {
      tap('#ldgo');
      tap('#ldgo');
      clock.advance(leaves);
    };
    let from = heard.length;
    // Into the streak page the swirl draws it 200 ms after the tap. Home is drawn once the notes have built, as from the streak page.
    press(first ? 200 : 1200);
    if (first) {
      say(at() === 'lesson-end' && location.hash.includes('page=streak'), `after the stats comes ${location.hash}`);
      say(heard.slice(from).join() === 'streak', `the streak page opened with ${heard.slice(from).join()}`);
      clock.advance(2000);
      if (reload) {
        restart();
        clock.advance(1500);
        say(heard.slice(from).join() === 'streak', `reloaded, the streak page played ${heard.slice(from + 1).join()}`);
        say(find('.settled') !== null && bar()?.inert === false, 'reloaded, the streak page is not at rest');
      } else {
        say(bar()?.inert === true, 'Continue could be pressed in the middle of the streak');
        clock.advance(2000);
      }
      say(find('.count .sr')?.textContent === `${streak} day streak` && find('.roll.on') !== null && find('.bigkeys.lit') !== null, `the streak page says "${find('.count .sr')?.textContent}"`);
      say(reload || said().includes(`${streak} day streak`), `the streak was announced as "${said()}"`);
      from = heard.length;
      press(1200);
    }
    say(at() === 'home' && location.hash === '#/', `Continue led to ${location.hash}`);
    const chip = () => find('#streak') as HTMLElement | null;
    // Home starts with the lesson's stop still open, and plays it.
    const lit = () => screen().querySelectorAll('.ridge [data-m]').length;
    say(lit() === found - 1 && chip()?.classList.contains('on') === !first && find('.idle57c') === null, 'home did not start as it was before the lesson');
    clock.advance(7500);
    say(heard.slice(from).join() === (first ? 'fill,chip' : 'fill'), `home played ${heard.slice(from).join()}`);
    say(lit() === found && find('.ridge')?.getAttribute('aria-label') === `Section 1: ${found} of 8 lessons done`, `home shows ${lit()} stops lit`);
    say(chip()?.classList.contains('on') === true && chip()?.textContent?.trim().endsWith(String(streak)) === true && find('#start.idle57c') !== null, `home came to rest with the chip at "${chip()?.textContent}"`);
    return wrong;
  };
  const next = () => nextLesson(events(), SECTION_1);

  history.replaceState(null, '', '#/');
  restart();

  // ---- 1. The first lesson, all right ----
  try {
    const before = heard.length;
    const one = await sit(new Map());
    const answers = answersOf(one.id);
    const fives = heard.slice(before).filter((name) => name === 'five').length;
    const played = heard.slice(before).filter((name) => name !== 'stats' && name !== 'five');
    const left = leave(one.id, { first: true, right: 10, found: 1, streak: 1, reload: true });
    const problems = [
      (startOf(one.id)?.run as { lesson?: string } | undefined)?.lesson === 'one-chord' ? '' : 'the run was not the first lesson, one-chord',
      answers.length === 10 && answers.every((answer) => answer.correct) ? '' : `${answers.length} answers, ${answers.filter((answer) => !answer.correct).length} wrong`,
      answers.map((answer) => answer.questionId).join() === one.asks.map((ask) => ask.id).join() ? '' : 'the answers are not the saved questions in order',
      played.slice(0, -1).every((name) => name === 'right') && played.at(-1) === 'barFull' && played.length - 1 === one.asks.reduce((sum, ask) => sum + (ask.form === 'keys' ? ask.steps.length : 1), 0) ? '' : `the cues were ${played.join(' ')}`,
      fives === 1 ? '' : `five in a row had its moment ${fives} times`,
      ...left,
      lifted[0] === true ? '' : 'the screen opened from home lost its lift class, so the answers jump',
      next() === 'five-chord' ? '' : `the next lesson is ${next()}`,
      ...wrongs.splice(0),
    ].filter(Boolean);
    note(!problems.length, 'scripted run: lesson 1, "The 1 chord", answered all right: ten answers saved in the order shown, the right cue on each Check and the glass notes after the last, one end, the stats, the day\'s streak, reloaded partway and at rest, then home, where the stop lights and the chip answers, and lesson 2 is next', problems.length ? problems : [one.asks.map((ask) => ask.form).join(' ')]);
  } catch (error) {
    note(false, 'scripted run: lesson 1 answered all right', [String(error)]);
  }

  // ---- 2. The second lesson, with misses, a wrong chord fixed on the keys, and a report ----
  try {
    // The misses are chosen once the list is known: the first chord to build, and the first tile question that has a wrong answer.
    const id = await open();
    // Back to home and in again: the same sitting is not reopened, a new one starts.
    shell.nav.go({ name: 'home' });
    clock.advance(50);
    const two = await sit((asks) => {
      const missed = new Map<number, number>();
      const chordAt = asks.findIndex((ask) => ask.form === 'keys' && (ask.steps[0]?.want.length ?? 0) > 1);
      if (chordAt >= 0) missed.set(chordAt, 0);
      const tileAt = asks.findIndex((ask) => ask.form !== 'keys' && ask.form !== 'feel');
      if (tileAt >= 0) missed.set(tileAt, 0);
      return missed;
    }, { reportAt: 2 });
    const missed = two.misses;
    const asks = two.asks;
    const answers = answersOf(two.id);
    const wrongIds = [...missed.keys()].sort((a, b) => a - b).map((slot) => two.asks[slot]?.id);
    const later = reviewSchedule(answersOf(two.id).map((answer) => ({ questionId: answer.questionId, correct: answer.correct, day: answer.day })), store.today());
    const problems = [
      two.id !== id ? '' : 'leaving and opening the lesson again picked the left sitting back up',
      answersOf(id).length === 0 ? '' : 'the left sitting has answers',
      missed.size === 2 ? '' : `only ${missed.size} misses could be planned in ${asks.map((ask) => ask.form).join(' ')}`,
      answers.length === asks.length + missed.size ? '' : `${answers.length} answers for ${missed.size} misses`,
      answers.filter((answer) => !answer.correct).map((answer) => answer.questionId).join() === wrongIds.join() ? '' : 'the misses saved are not the questions missed',
      answers.slice(asks.length).every((answer) => answer.correct) && answers.slice(asks.length).map((answer) => answer.questionId).join() === wrongIds.join() ? '' : 'the misses did not come back at the end, in order, answered right',
      wrongIds.every((wrongId) => later.some((item) => item.questionId === wrongId && item.dueDay > store.today())) ? '' : 'a missed question is not due on a later day',
      fixable.length === 1 && fixable[0] === true ? '' : `the keys of the wrong chord could not be reached by Tab: ${fixable.join()}`,
      reports.length === 1 && reports[0]?.text === 'The keys look wrong here.' && reports[0]?.id === two.asks[2]?.id ? '' : `reports: ${JSON.stringify(reports)}`,
      ...leave(two.id, { first: false, right: asks.length - 2, total: asks.length, found: 2, streak: 1 }),
      next() === 'four-chord' ? '' : `the next lesson is ${next()}`,
      ...wrongs.splice(0),
    ].filter(Boolean);
    note(!problems.length, 'scripted run: lesson 2, "The 5 chord", with a wrong chord played right on its marked keys and a wrong tile: both saved as misses, both back at the end and answered right, both due again on a later day, and a report sent', problems.length ? problems : [`missed ${wrongIds.join(', ')}`]);
  } catch (error) {
    note(false, 'scripted run: lesson 2 with misses', [String(error)]);
  }

  // ---- 3. Closed partway and picked up the next day ----
  try {
    const three = await sit(new Map(), { stopAfter: 3 });
    const address = location.hash;
    const shownBefore = three.asks.map((ask) => ask.text);
    // The page goes away, and the learner comes back to the same address a day later.
    shell.stop();
    clock.shiftDays(1);
    history.replaceState(null, '', address);
    shell = start();
    clock.advance(50);
    const back = find('h1')?.textContent;
    const teach = Boolean(find('.newidea'));
    barAt(3, 'picked back up', three.asks.length);
    if (find('.debris60 i') || find('.track60')?.style.top) wrongs.push('picked back up, the bar played a push');
    const starts = events().filter((event) => event.type === 'start' && event.run.id === three.id).length;
    const now = asksOf(three.id).map((ask) => ask.text);
    // Finish it from the fourth question.
    three.asks.slice(3).forEach((ask, k) => settle(ask, null, null, () => barAt(4 + k, `question ${4 + k}`, three.asks.length)));
    const answers = answersOf(three.id);
    const problems = [
      !teach && back === shownBefore[3] ? '' : `after the reload the screen shows ${teach ? 'the teaching screen' : `"${back}"`}, not question 4, "${shownBefore[3]}"`,
      starts === 1 ? '' : `${starts} saved lists`,
      now.join('|') === shownBefore.join('|') ? '' : 'the saved list changed',
      answers.length === 10 && answers.slice(3).every((answer) => answer.day > (answers[0]?.day ?? '')) ? '' : `${answers.length} answers`,
      ...leave(three.id, { first: true, right: 10, found: 3, streak: 2 }),
      next() === 'low-note' ? '' : `the next lesson is ${next()}`,
      ...wrongs.splice(0),
    ].filter(Boolean);
    note(!problems.length, 'scripted run: lesson 3, "The 4 chord", closed after three answers and opened at its address the next day: it goes on at question 4 of the list saved the day before, and finishes', problems.length ? problems : [`saved list: ${startOf(three.id)?.questions.length} questions, still one`]);
  } catch (error) {
    note(false, 'scripted run: lesson 3 picked up the next day', [String(error)]);
  }

  // ---- 4. A wrong chord in the middle of a change ----
  try {
    const changeOf = (asks: readonly Ask[]) => asks.findIndex((ask) => ask.form === 'keys' && ask.steps.length > 1);
    const four = await sit((asks) => new Map(changeOf(asks) >= 0 ? [[changeOf(asks), 1]] : []));
    const changeAt = changeOf(four.asks);
    const answers = answersOf(four.id);
    const change = four.asks[changeAt];
    const problems = [
      changeAt >= 0 ? '' : 'the lesson had no change in it',
      answers.filter((answer) => !answer.correct).map((answer) => answer.questionId).join() === (change?.id ?? '') ? '' : 'the change was not saved as the one miss',
      answers.length === 11 && answers[10]?.questionId === change?.id && answers[10]?.correct ? '' : `${answers.length} answers; the change did not come back at the end`,
      ...leave(four.id, { first: false, right: 9, found: 4, streak: 2 }),
      ...wrongs.splice(0),
    ].filter(Boolean);
    note(!problems.length, 'scripted run: lesson 4, "The low note", with the second chord of a change wrong and fixed on its keys: one miss saved for the whole change, which comes back at the end', problems.length ? problems : [`the change: ${change?.text}`]);
  } catch (error) {
    note(false, 'scripted run: lesson 4 with a change missed', [String(error)]);
  }

  // ---- 5. Reloaded on the review page, and a question missed again there ----
  try {
    const five = await sit(new Map([[2, 0], [6, 0]]), { stopAfter: 10 });
    const felt = taps;
    const saved = events().length;
    restart();
    clock.advance(50);
    const cards = screen().querySelectorAll('.card60b').length;
    const whole = find('.wait60b') === null;
    barAt(8, 'reloaded on the review page');
    clock.advance(3000);
    const same = events().length === saved && taps === felt;
    tap('#go');
    clock.advance(50);
    const [a, b] = [five.asks[2], five.asks[6]] as [Ask, Ask];
    const firstBack = find('h1')?.textContent;
    // The first miss is missed again: no page, and it comes back behind the other.
    settle(a, 0, null, () => barAt(8, 'missed again'));
    const second = find('h1')?.textContent;
    const pages = find('.deck60b') !== null;
    // A reload here opens the question and no page.
    restart();
    clock.advance(50);
    const reload = find('.deck60b') !== null;
    barAt(8, 'reloaded on the second miss');
    settle(b, null, null, () => barAt(9, 'the second miss right'));
    const third = find('h1')?.textContent;
    settle(a, null, null, () => barAt(10, 'the last right answer'));
    const answers = answersOf(five.id);
    const problems = [
      cards === 2 && whole && same ? '' : `after the reload: ${cards} cards, ${whole ? 'laid down' : 'being counted'}, ${taps - felt} taps, ${events().length - saved} events`,
      firstBack === a.text && second === b.text && third === a.text ? '' : `the misses came back as "${firstBack}", "${second}", "${third}"`,
      !pages && !reload ? '' : 'a second review page',
      answers.length === 13 && answers.filter((answer) => !answer.correct).length === 3 ? '' : `${answers.length} answers`,
      ...leave(five.id, { first: false, right: 8, found: 5, streak: 2 }),
      ...wrongs.splice(0),
    ].filter(Boolean);
    note(!problems.length, 'scripted run: lesson 5, reloaded on its review page: the page is there again with its cards laid down, no taps and nothing saved, the bar is where it was, and a question missed again comes back with no second page', problems);
  } catch (error) {
    note(false, 'scripted run: lesson 5 reloaded on its review page', [String(error)]);
  }

  // ---- 6. Every question missed, and Continue pressed in the middle of the count ----
  try {
    const six = await sit(new Map(Array.from({ length: 10 }, (_, slot) => [slot, 0])), { stopAfter: 10 });
    const felt = taps;
    const cards = screen().querySelectorAll('.card60b').length;
    // Measured where the page comes to rest, not on its way in.
    document.getAnimations().forEach((animation) => animation.finish());
    const deck = find('.deck60b')?.getBoundingClientRect();
    const tall = document.documentElement.scrollHeight;
    const ends = [...screen().querySelectorAll('.card60b')].map((card) => card.getBoundingClientRect().bottom);
    if (tall > window.innerHeight) wrongs.push(`with ten cards the review page is ${tall} px tall in a window of ${window.innerHeight}`);
    if (!deck || ends.some((end) => end > deck.bottom + 1) || deck.left < 0 || deck.right > window.innerWidth) wrongs.push('the stack of ten runs out of its box');
    barAt(0, 'every question missed');
    // A second tap of the one that pressed the sheet's Continue lands on this one, and is ignored.
    tap('#go');
    const held = find('.deck60b') !== null;
    clock.advance(560);
    const during = screen().querySelectorAll('.in60b').length;
    tap('#go');
    const gone = find('.deck60b:not(.left62 *)') === null;
    clock.advance(3000);
    const counted = taps - felt;
    six.asks.forEach((ask, k) => settle(ask, null, null, () => barAt(k + 1, `miss ${k + 1} right`)));
    const played = heard.filter((name) => name !== 'stats');
    const left = leave(six.id, { first: false, right: 0, found: 6, streak: 2 });
    const problems = [
      cards === 10 ? '' : `${cards} cards`,
      held ? '' : 'a double tap went through the review page',
      during > 0 && during < 10 && counted === during && gone ? '' : `Continue came with ${during} cards down, and ${counted} taps in all`,
      answersOf(six.id).length === 20 ? '' : `${answersOf(six.id).length} answers`,
      ...left,
      played.at(-1) === 'barFull' && played.slice(-25).filter((name) => name === 'barFull').length === 1 ? '' : 'the glass notes did not play on the last answer alone',
      ...wrongs.splice(0),
    ].filter(Boolean);
    note(!problems.length, 'scripted run: lesson 6, every question missed: ten cards, Continue in the middle of the count stops it, and the bar goes from a tenth to full on the misses alone', problems);
  } catch (error) {
    note(false, 'scripted run: lesson 6 with every question missed', [String(error)]);
  }
  shell.stop();

  // ---- the remount check on the lesson screen ----
  const sampleMount = lessonMount({ course: THEORY, samples }) as unknown as Mount<AppRoute, Route>;
  const cases: [string, AppRoute, (el: HTMLElement, at: (ms: number, step: () => void) => void) => void, { length: number; points: readonly [number, number, number] }?][] = [
    ['the sample lesson, Got it, a key, Check', { name: 'lesson', params: { sample: 'picked' } }, (el, at) => {
      at(200, () => el.querySelector<HTMLElement>('#go')?.click());
      at(700, () => el.querySelector('#kb g[data-m="69"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
      at(1300, () => el.querySelector<HTMLElement>('#go')?.click());
    }],
    ['the sample lesson, a wrong chord being fixed', { name: 'lesson', params: { sample: 'picked' } }, (el, at) => {
      const key = (m: number) => () => el.querySelector('#kb g[data-m="' + m + '"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      at(100, () => el.querySelector<HTMLElement>('#go')?.click());
      // Question 1 right, then on to the question that shows a chord.
      at(200, key(69));
      at(300, () => el.querySelector<HTMLElement>('#go')?.click());
      at(900, () => el.querySelector<HTMLElement>('#go')?.click());
      at(1000, () => el.querySelector<HTMLElement>('.tile[data-a="1"]')?.click());
      at(1100, () => el.querySelector<HTMLElement>('#go')?.click());
    }],
    ['a real lesson from saved progress', { name: 'lesson', params: { section: '1', lesson: 'chord-1', run: 'remount-run' } }, (el, at) => {
      at(200, () => el.querySelector<HTMLElement>('#go')?.click());
      at(800, () => el.querySelector<HTMLElement>('.tile, #kb g[data-m="60"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    }],
    // Two questions, the first missed. Stopped in the middle of the bar's push, as the review
    // page counts, and in the middle of the push that fills the bar.
    ['the bar pushing, the review page counting, and the bar filling', { name: 'lesson', params: { sample: 'two' } }, (el, at) => {
      const key = (m: number) => () => el.querySelector(`#kb g[data-m="${m}"]`)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      const go = () => el.querySelector<HTMLElement>('#sheet #go, .go12 #go')?.click();
      at(100, key(60));
      at(200, go);
      at(800, go);
      at(900, () => el.querySelector<HTMLElement>('.tile[data-a="5"]')?.click());
      at(1000, go);
      at(1600, go);
      at(2200, go);
      at(2300, key(69));
      at(2400, go);
    }, { length: 3600, points: [1300, 2100, 2700] }],
    // Both missed, so the page has a second card still to land when the screen goes.
    ['the review page, its count cut off', { name: 'lesson', params: { sample: 'two' } }, (el, at) => {
      const go = () => el.querySelector<HTMLElement>('#sheet #go, .go12 #go')?.click();
      at(100, () => el.querySelector('#kb g[data-m="60"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
      at(200, go);
      at(800, go);
      at(900, () => el.querySelector<HTMLElement>('.tile[data-a="1"]')?.click());
      at(1000, go);
      at(1600, go);
    }, { length: 2900, points: [1700, 2100, 2350] }],
  ];
  for (const [name, route, drive, time = { length: 2400 }] of cases) {
    const report = await checkRemount<AppRoute, Route>({ mount: sampleMount, route, ...time, drive, startAt: START });
    note(report.ok, `remount check, the lesson screen: ${name}`, report.problems.slice(0, 6));
  }
  return lines;
};
