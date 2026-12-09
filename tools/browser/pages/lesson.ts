/**
 * Real lessons from section 1, played through the real shell and the real lesson screen,
 * with saved progress in memory and a clock the script moves. `run.mjs` reads the results.
 *
 * The script answers by reading the run's saved question list, as a learner who knows the
 * answers would, and taps the same controls a finger would. Four sittings, in the order the
 * path offers them: one all right, one with misses and a report, one closed partway and
 * picked up the next day, and one with a wrong chord in the middle of a change.
 *
 * Then the remount check on the lesson screen: a sample lesson and a real one.
 */
import '../../../src/screens.css';
import '../../../src/app.css';
import type { Mount, Route, Sound } from '../../../src/core/controller';
import type { AnswerEvent, RunStartEvent } from '../../../src/core/events';
import { THEORY } from '../../../src/courses';
import { SECTION_1 } from '../../../src/courses/theory';
import { createFakeClock } from '../../../src/dev/clocks';
import { samples } from '../../../src/dev/lesson-sample';
import { memoryBackend } from '../../../src/dev/memory-backend';
import { checkRemount } from '../../../src/dev/remount';
import { questionById, reviewSchedule } from '../../../src/engine';
import { lessonMount } from '../../../src/lesson';
import { askFor } from '../../../src/lesson/asks';
import type { Ask } from '../../../src/lesson/asks';
import { LOW, HIGH } from '../../../src/lesson/keys';
import { nextLesson } from '../../../src/progress';
import { startShell } from '../../../src/shell';
import { home } from '../../../src/shell/pages';
import type { AppRoute } from '../../../src/shell/routes';
import { CUE_TIMES } from '../../../src/sound/cues';
import { createStore } from '../../../src/store/store';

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
  const heard: string[] = [];
  const cue = (name: string) => () => void heard.push(name);
  const sound = (): Sound => ({
    wake: () => {}, awake: true, now: () => clock.elapsed() / 1000, hush: () => {}, latency: () => 0, note: () => {},
    cues: { right: cue('right'), wrong: cue('wrong'), fill: cue('fill'), card: cue('card'), slot: cue('slot'), chip: cue('chip'), stats: cue('stats'), streak: cue('streak'), barFull: cue('barFull'), reveal: cue('reveal'), times: CUE_TIMES },
  });
  const reports: { id: string | null; text: string }[] = [];
  const screens = { home, lesson: lessonMount({ course: THEORY, report: (ask, text) => void reports.push({ id: ask.id, text }) }) };
  const app = document.querySelector<HTMLElement>('#app') as HTMLElement;
  let shell = startShell({ win: window, app, sound, soundControl: () => () => {}, store, clock, screens });
  const restart = () => {
    shell.stop();
    shell = startShell({ win: window, app, sound, soundControl: () => () => {}, store, clock, screens });
  };

  const screen = () => app.querySelector<HTMLElement>('.screen') as HTMLElement;
  const find = (selector: string) => screen().querySelector<HTMLElement | SVGElement>(selector);
  const tap = (selector: string) => {
    const target = find(selector);
    if (!target) throw new Error(`nothing to tap at ${selector}, on "${screen().querySelector('h1')?.textContent ?? ''}"`);
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  };
  const events = () => store.events(THEORY.id);
  const startOf = (runId: string) => events().find((event): event is RunStartEvent => event.type === 'start' && event.run.id === runId);
  const runId = () => new URLSearchParams(location.hash.split('?')[1] ?? '').get('run') ?? '';
  const asksOf = (runId: string): Ask[] => (startOf(runId)?.questions ?? []).map((listed) => {
    const question = questionById(listed.id);
    if (!question) throw new Error(`no question ${listed.id}`);
    return askFor(listed.choices ? { question, choices: listed.choices, review: false } : { question, review: false });
  });
  const wrongKeys = (want: readonly number[]) => {
    const out: number[] = [];
    for (let m = LOW; m <= HIGH && out.length < want.length; m++) if (!want.some((w) => pc(w) === pc(m)) && !out.some((o) => pc(o) === pc(m))) out.push(m);
    return out;
  };

  /** Settles one question as the script was asked to: right, or wrong first and then fixed where the screen asks for that. */
  const settle = (ask: Ask, wrongAt: number | null, reportText: string | null) => {
    if (ask.form === 'keys') {
      ask.steps.forEach((step, index) => {
        const wrong = wrongAt === index;
        for (const m of wrong ? wrongKeys(step.want) : step.want) tap(`#kb g[data-m="${m}"]`);
        clock.advance(400);
        tap('#go');
        const last = index === ask.steps.length - 1;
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
        clock.advance(500);
        tap('#sheet #go');
        clock.advance(50);
      });
      return;
    }
    const pick = wrongAt === null ? ask.answer : (ask.choices.find((choice) => choice.value !== ask.answer)?.value ?? '');
    tap(`.tile[data-a="${pick}"]`);
    tap('#go');
    if (reportText !== null) report(reportText);
    clock.advance(500);
    tap('#sheet #go');
    clock.advance(50);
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
    clock.advance(50);
    const asks = asksOf(id);
    const misses = typeof plan === 'function' ? plan(asks) : plan;
    const queue = asks.map((ask, slot) => ({ ask, slot, back: false }));
    for (let at = 0; at < queue.length; at++) {
      if (options.stopAfter === at) return { id, asks, misses, stopped: at };
      const entry = queue[at];
      if (!entry) break;
      const shown = find('h1')?.textContent;
      if (shown !== entry.ask.text) throw new Error(`question ${at + 1} shows "${shown}", the saved list says "${entry.ask.text}"`);
      const wrongAt = entry.back ? null : (misses.get(entry.slot) ?? null);
      settle(entry.ask, wrongAt, options.reportAt === at ? 'The keys look wrong here.' : null);
      if (wrongAt !== null) queue.push({ ...entry, back: true });
    }
    return { id, asks, misses, stopped: null };
  };
  /** Taps home's link to the next lesson, and waits for the address to name the new sitting. */
  async function open(): Promise<string> {
    tap('a.homestart');
    for (let tries = 0; tries < 100 && !(screen().dataset['screen'] === 'lesson' && runId()); tries++) await new Promise((done) => setTimeout(done, 10));
    clock.advance(50);
    const id = runId();
    if (!id) throw new Error(`home's link did not open a lesson: ${location.hash}`);
    return id;
  }
  const answersOf = (id: string) => events().filter((event): event is AnswerEvent => event.type === 'answer' && event.run.id === id);
  const endsOf = (id: string) => events().filter((event) => event.type === 'end' && event.run.id === id);
  const onHome = () => screen().dataset['screen'] === 'home' && location.hash === '#/';
  const next = () => nextLesson(events(), SECTION_1);

  history.replaceState(null, '', '#/');
  restart();

  // ---- 1. The first lesson, all right ----
  try {
    const before = heard.length;
    const one = await sit(new Map());
    const answers = answersOf(one.id);
    const problems = [
      (startOf(one.id)?.run as { lesson?: string } | undefined)?.lesson === 'scale-numbers' ? '' : 'the run was not the first lesson, scale-numbers',
      answers.length === 10 && answers.every((answer) => answer.correct) ? '' : `${answers.length} answers, ${answers.filter((answer) => !answer.correct).length} wrong`,
      answers.map((answer) => answer.questionId).join() === one.asks.map((ask) => ask.id).join() ? '' : 'the answers are not the saved questions in order',
      endsOf(one.id).length === 1 ? '' : `${endsOf(one.id).length} ends`,
      heard.slice(before).every((name) => name === 'right') && heard.length - before === one.asks.reduce((sum, ask) => sum + (ask.form === 'keys' ? ask.steps.length : 1), 0) ? '' : `the cues were ${heard.slice(before).join(' ')}`,
      onHome() ? '' : `the lesson ended on ${location.hash}`,
      lifted[0] === true ? '' : 'the screen opened from home lost its lift class, so the answers jump',
      next() === 'chord-1' ? '' : `the next lesson is ${next()}`,
    ].filter(Boolean);
    note(!problems.length, 'scripted run: lesson 1, "The scale numbers", answered all right: ten answers saved in the order shown, R19 on each Check, one end, home, and lesson 2 is next', problems.length ? problems : [one.asks.map((ask) => ask.form).join(' ')]);
  } catch (error) {
    note(false, 'scripted run: lesson 1 answered all right', [String(error)]);
  }

  // ---- 2. The second lesson, with misses, a wrong chord fixed on the keys, and a report ----
  try {
    // The misses are chosen once the list is known: the first chord to build, and the first tile question.
    const id = await open();
    // Back to home and in again: the same sitting is not reopened, a new one starts.
    shell.nav.go({ name: 'home' });
    clock.advance(50);
    const two = await sit((asks) => {
      const missed = new Map<number, number>();
      const chordAt = asks.findIndex((ask) => ask.form === 'keys' && (ask.steps[0]?.want.length ?? 0) > 1);
      if (chordAt >= 0) missed.set(chordAt, 0);
      const tileAt = asks.findIndex((ask) => ask.form !== 'keys');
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
      answers.length === 10 + missed.size ? '' : `${answers.length} answers for ${missed.size} misses`,
      answers.filter((answer) => !answer.correct).map((answer) => answer.questionId).join() === wrongIds.join() ? '' : 'the misses saved are not the questions missed',
      answers.slice(10).every((answer) => answer.correct) && answers.slice(10).map((answer) => answer.questionId).join() === wrongIds.join() ? '' : 'the misses did not come back at the end, in order, answered right',
      wrongIds.every((wrongId) => later.some((item) => item.questionId === wrongId && item.dueDay > store.today())) ? '' : 'a missed question is not due on a later day',
      fixable.length === 1 && fixable[0] === true ? '' : `the keys of the wrong chord could not be reached by Tab: ${fixable.join()}`,
      reports.length === 1 && reports[0]?.text === 'The keys look wrong here.' && reports[0]?.id === two.asks[2]?.id ? '' : `reports: ${JSON.stringify(reports)}`,
      endsOf(two.id).length === 1 && onHome() ? '' : 'the lesson did not end, or did not go home',
      next() === 'chord-5' ? '' : `the next lesson is ${next()}`,
    ].filter(Boolean);
    note(!problems.length, 'scripted run: lesson 2, "The 1 chord", with a wrong chord played right on its marked keys and a wrong tile: both saved as misses, both back at the end and answered right, both due again on a later day, and a report sent', problems.length ? problems : [`missed ${wrongIds.join(', ')}`]);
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
    shell = startShell({ win: window, app, sound, soundControl: () => () => {}, store, clock, screens });
    clock.advance(50);
    const back = find('h1')?.textContent;
    const teach = Boolean(find('.newidea'));
    const starts = events().filter((event) => event.type === 'start' && event.run.id === three.id).length;
    const now = asksOf(three.id).map((ask) => ask.text);
    // Finish it from the fourth question.
    const queue = three.asks.slice(3);
    for (const ask of queue) settle(ask, null, null);
    const answers = answersOf(three.id);
    const problems = [
      !teach && back === shownBefore[3] ? '' : `after the reload the screen shows ${teach ? 'the teaching screen' : `"${back}"`}, not question 4, "${shownBefore[3]}"`,
      starts === 1 ? '' : `${starts} saved lists`,
      now.join('|') === shownBefore.join('|') ? '' : 'the saved list changed',
      answers.length === 10 && answers.slice(3).every((answer) => answer.day > (answers[0]?.day ?? '')) ? '' : `${answers.length} answers`,
      endsOf(three.id).length === 1 && onHome() ? '' : 'the lesson did not end, or did not go home',
      next() === 'chord-4' ? '' : `the next lesson is ${next()}`,
    ].filter(Boolean);
    note(!problems.length, 'scripted run: lesson 3, "The 5 chord", closed after three answers and opened at its address the next day: it goes on at question 4 of the list saved the day before, and finishes', problems.length ? problems : [`saved list: ${startOf(three.id)?.questions.length} questions, still one`]);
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
      endsOf(four.id).length === 1 && onHome() ? '' : 'the lesson did not end, or did not go home',
    ].filter(Boolean);
    note(!problems.length, 'scripted run: lesson 4, "The 4 chord", with the second chord of a change wrong and fixed on its keys: one miss saved for the whole change, which comes back at the end', problems.length ? problems : [`the change: ${change?.text}`]);
  } catch (error) {
    note(false, 'scripted run: lesson 4 with a change missed', [String(error)]);
  }
  shell.stop();

  // ---- the remount check on the lesson screen ----
  const sampleMount = lessonMount({ course: THEORY, samples }) as unknown as Mount<AppRoute, Route>;
  const cases: [string, AppRoute, (el: HTMLElement, at: (ms: number, step: () => void) => void) => void][] = [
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
  ];
  for (const [name, route, drive] of cases) {
    const report = await checkRemount<AppRoute, Route>({ mount: sampleMount, route, length: 2400, drive, startAt: START });
    note(report.ok, `remount check, the lesson screen: ${name}`, report.problems.slice(0, 6));
  }
  return lines;
};
