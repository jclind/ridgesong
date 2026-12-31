/**
 * The remount check from CONTRACTS.md, for any screen: mount it, dispose it at three
 * points partway through its sequence, mount it again, and see that nothing is left and
 * that the last run matches an undisturbed one.
 *
 * It needs a real page, so it runs in a browser. The check plays the host's part itself,
 * in the contract's order: the screen's `dispose`, then the signal, the clock, the sound,
 * and `el`. A screen that keeps to `ctx` can leave nothing behind, so everything this
 * reports is a broken rule: a timer or listener the screen set on the page itself, an
 * element it put outside `el`, a sound it made on its own, or something it did after it
 * was disposed.
 *
 * Nothing here ships: `src/dev` is loaded only outside a production build.
 */
import type { Ctx, Dispose, Mount, Route } from '../core/controller';
import type { ProgressEvent } from '../core/events';
import type { Store } from '../core/storage';
import { noAccount, webReminders } from '../core/web';
import { CUE_TIMES } from '../sound/cues';
import { createStore } from '../store/store';
import { FRAME_MS, createFakeClock } from './clocks';
import type { FakeClock } from './clocks';
import { memoryBackend } from './memory-backend';

export interface RemountOptions<Here extends Route, Any extends Route> {
  readonly mount: Mount<Here, Any>;
  readonly route: Here;
  /** How long the screen's sequence runs, in milliseconds. Every run plays this much time. */
  readonly length: number;
  /** The three moments to dispose at, in milliseconds. Left out: a quarter, half, and three quarters of `length`. */
  readonly points?: readonly [number, number, number];
  /**
   * What a learner does during the sequence, such as a tap at 300 ms. Called once per mount,
   * before any time passes. `at` schedules a step on the run's own clock.
   */
  readonly drive?: (el: HTMLElement, at: (ms: number, step: () => void) => void) => void;
  /** Saved progress each mount starts from, as the stored text by key. Left out: nothing saved. */
  readonly saved?: Readonly<Record<string, string>>;
  /** The device clock at the start of every run, epoch milliseconds. */
  readonly startAt?: number;
  /** How long after its first `wake` sound can be heard, in milliseconds. Left out, 0. */
  readonly soundIn?: number;
  /** The course the store reads events for when it compares runs. */
  readonly course?: string;
}

export interface RemountReport {
  readonly ok: boolean;
  /** One line per thing found, each naming the run it was found in. */
  readonly problems: readonly string[];
}

/** What a run did that a learner or the app could notice, for comparing two runs. */
interface Trace {
  readonly html: string;
  readonly said: readonly string[];
  readonly went: readonly string[];
  readonly felt: readonly string[];
  readonly sound: readonly string[];
  readonly recorded: readonly string[];
}

export interface Watch {
  /** Lines for whatever is on the page now: timers and frames still waiting, listeners still set. Changes nothing. */
  pending(): string[];
  /** Lines for whatever the screen left on the page itself. Clears each one and empties the lists. */
  leftovers(): string[];
  stop(): void;
}

const PAGE_TARGETS = (): EventTarget[] => [window, document, document.documentElement, document.body];
const nameOf = (target: EventTarget) => (target === window ? 'window' : target === document ? 'document' : target === document.body ? 'body' : 'html');

/**
 * Watches the page's own timers, frames, listeners, and audio for anything set and not
 * cleared. The screen is not supposed to use any of them, so each one left is a finding.
 */
export function watchPage(): Watch {
  const real = {
    setTimeout: window.setTimeout,
    clearTimeout: window.clearTimeout,
    setInterval: window.setInterval,
    clearInterval: window.clearInterval,
    requestAnimationFrame: window.requestAnimationFrame,
    cancelAnimationFrame: window.cancelAnimationFrame,
    add: EventTarget.prototype.addEventListener,
    remove: EventTarget.prototype.removeEventListener,
    AudioContext: window.AudioContext,
    Audio: window.Audio,
  };
  const timeouts = new Set<number>();
  const intervals = new Set<number>();
  const frames = new Set<number>();
  const listeners: { target: EventTarget; type: string; listener: unknown; capture: boolean }[] = [];
  let audio = 0;

  // The page's timers, typed as the browser's: with Node's types loaded too, `setTimeout` reads as returning Node's handle.
  const startTimeout = real.setTimeout as unknown as (this: Window, run: () => void, ms?: number) => number;
  const startInterval = real.setInterval as unknown as (this: Window, run: TimerHandler, ms?: number, ...rest: unknown[]) => number;
  window.setTimeout = ((run: TimerHandler, ms?: number, ...rest: unknown[]) => {
    const id = startTimeout.call(window, () => {
      timeouts.delete(id);
      if (typeof run === 'function') (run as (...values: unknown[]) => void)(...rest);
    }, ms);
    timeouts.add(id);
    return id;
  }) as unknown as typeof window.setTimeout;
  window.clearTimeout = ((id?: number) => {
    if (id !== undefined) timeouts.delete(id);
    real.clearTimeout.call(window, id);
  }) as typeof window.clearTimeout;
  window.setInterval = ((run: TimerHandler, ms?: number, ...rest: unknown[]) => {
    const id = startInterval.call(window, run, ms, ...rest);
    intervals.add(id);
    return id;
  }) as unknown as typeof window.setInterval;
  window.clearInterval = ((id?: number) => {
    if (id !== undefined) intervals.delete(id);
    real.clearInterval.call(window, id);
  }) as typeof window.clearInterval;
  window.requestAnimationFrame = (run) => {
    const id = real.requestAnimationFrame.call(window, (time) => {
      frames.delete(id);
      run(time);
    });
    frames.add(id);
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    frames.delete(id);
    real.cancelAnimationFrame.call(window, id);
  };

  const captureOf = (options: unknown) => (typeof options === 'boolean' ? options : Boolean((options as AddEventListenerOptions | undefined)?.capture));
  const forget = (target: EventTarget, type: string, listener: unknown, capture: boolean) => {
    const index = listeners.findIndex((item) => item.target === target && item.type === type && item.listener === listener && item.capture === capture);
    if (index >= 0) listeners.splice(index, 1);
  };
  EventTarget.prototype.addEventListener = function (this: EventTarget, type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions) {
    if (listener && PAGE_TARGETS().includes(this)) {
      const capture = captureOf(options);
      const signal = typeof options === 'object' ? options.signal : undefined;
      if (!signal?.aborted) {
        forget(this, type, listener, capture);
        listeners.push({ target: this, type, listener, capture });
        // A listener tied to a signal goes when the signal does, which is the contract's way.
        if (signal) real.add.call(signal, 'abort', () => forget(this, type, listener, capture), { once: true });
        if (typeof options === 'object' && options.once) real.add.call(this, type, () => forget(this, type, listener, capture), { capture, once: true });
      }
    }
    real.add.call(this, type, listener, options);
  };
  EventTarget.prototype.removeEventListener = function (this: EventTarget, type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | EventListenerOptions) {
    if (listener) forget(this, type, listener, captureOf(options));
    real.remove.call(this, type, listener, options);
  };

  if (real.AudioContext) {
    window.AudioContext = new Proxy(real.AudioContext, {
      construct(target, args: ConstructorParameters<typeof AudioContext>) {
        audio += 1;
        return new target(...args);
      },
    });
  }
  window.Audio = new Proxy(real.Audio, {
    construct(target, args: ConstructorParameters<typeof Audio>) {
      audio += 1;
      return new target(...args);
    },
  });

  const pending = () => {
    const found: string[] = [];
    if (timeouts.size) found.push(`${timeouts.size} setTimeout left on the page`);
    if (intervals.size) found.push(`${intervals.size} setInterval left on the page`);
    if (frames.size) found.push(`${frames.size} requestAnimationFrame left on the page`);
    for (const item of listeners) found.push(`a "${item.type}" listener left on ${nameOf(item.target)}`);
    if (audio) found.push(`${audio} sound made outside ctx.sound`);
    return found;
  };
  return {
    pending,
    leftovers() {
      const found = pending();
      for (const id of timeouts) real.clearTimeout.call(window, id);
      for (const id of intervals) real.clearInterval.call(window, id);
      for (const id of frames) real.cancelAnimationFrame.call(window, id);
      for (const item of listeners.splice(0)) real.remove.call(item.target, item.type, item.listener as EventListener, item.capture);
      timeouts.clear();
      intervals.clear();
      frames.clear();
      audio = 0;
      return found;
    },
    stop() {
      window.setTimeout = real.setTimeout;
      window.clearTimeout = real.clearTimeout;
      window.setInterval = real.setInterval;
      window.clearInterval = real.clearInterval;
      window.requestAnimationFrame = real.requestAnimationFrame;
      window.cancelAnimationFrame = real.cancelAnimationFrame;
      EventTarget.prototype.addEventListener = real.add;
      EventTarget.prototype.removeEventListener = real.remove;
      if (real.AudioContext) window.AudioContext = real.AudioContext;
      window.Audio = real.Audio;
    },
  };
}

/** The page outside `inside`, as text: every element beside it and above it, and the root's attributes. */
function outside(inside: Element): string {
  const attributes = (element: Element) => [...element.attributes].map((attribute) => `${attribute.name}=${attribute.value}`).join(' ');
  const beside = (parent: Element) => [...parent.children].filter((child) => child !== inside && !child.contains(inside)).map((child) => child.outerHTML);
  return JSON.stringify({ html: attributes(document.documentElement), body: attributes(document.body), head: beside(document.head), bodyChildren: beside(document.body) });
}

const describeEvent = (event: ProgressEvent) => (event.type === 'answer' ? `answer ${event.run.kind} ${event.questionId} ${event.correct}` : event.type === 'end' ? `end ${event.run.kind} ${event.result}` : `start ${event.run.kind} ${event.questions.map((item) => item.id).join(' ')}`);

/** A run's events as text. Events of one millisecond have no order between them, so those go by their text. */
const inOrder = (events: readonly ProgressEvent[]): readonly string[] =>
  events
    .map((event) => ({ day: event.day, at: event.at, text: describeEvent(event) }))
    .sort((a, b) => a.day.localeCompare(b.day) || a.at - b.at || a.text.localeCompare(b.text))
    .map(({ text }) => text);

interface Run {
  readonly el: HTMLElement;
  readonly clock: FakeClock;
  /** Plays the run's clock forward to `ms` into the sequence, a frame at a time. */
  playTo(ms: number): Promise<void>;
  /** The host's teardown, in the contract's order. Returns lines for anything wrong with it. */
  dispose(): string[];
  trace(): Trace;
  /** What the screen did through `ctx` after it was disposed. */
  late(): readonly string[];
}

/** Checks one screen. Resolves with the report; never rejects for something the screen did. */
export async function checkRemount<Here extends Route, Any extends Route>(options: RemountOptions<Here, Any>): Promise<RemountReport> {
  const { length } = options;
  const points = options.points ?? [length * 0.25, length * 0.5, length * 0.75];
  const course = options.course ?? 'theory';
  const startAt = options.startAt ?? Date.UTC(2026, 11, 8, 17);
  const problems: string[] = [];
  // The real timer, taken before the page is watched, for letting promises settle.
  const realTimeout = window.setTimeout.bind(window);
  const settle = () => new Promise<void>((resolve) => realTimeout(resolve, 0));

  const frame = document.createElement('div');
  frame.dataset['remountCheck'] = '';
  document.body.append(frame);
  const before = outside(frame);
  const watch = watchPage();

  const start = async (): Promise<Run> => {
    const el = document.createElement('div');
    frame.replaceChildren(el);
    const clock = createFakeClock(startAt);
    const store: Store = await createStore({ backend: memoryBackend(options.saved), now: () => clock.now(), timeZone: 'UTC', locks: null });
    const abort = new AbortController();
    let disposed = false;
    const said: string[] = [];
    const went: string[] = [];
    const felt: string[] = [];
    const sound: string[] = [];
    const late: string[] = [];
    const note = (list: string[], line: string) => (disposed ? late : list).push(line);
    const where = (route: Route) => `${route.name}${route.params ? ` ${JSON.stringify(route.params)}` : ''}`;
    let wokenAt: number | null = null;
    const ctx: Ctx<Here, Any> = {
      route: options.route,
      nav: {
        go: (to, how) => note(went, `go ${where(to)}${how?.replace ? ' replace' : ''}`),
        back: () => note(went, 'back'),
        href: (to) => `#${where(to)}`,
      },
      store: {
        ...store,
        record: (id, draft) => {
          if (disposed) late.push(`store.record ${draft.type}`);
          return store.record(id, draft);
        },
      },
      // The run's own clock, with a note of anything asked of it once the screen is gone.
      clock: {
        now: () => clock.now(),
        elapsed: () => clock.elapsed(),
        after: (ms, step) => {
          if (disposed) late.push('clock.after');
          return clock.after(ms, step);
        },
        every: (ms, step) => {
          if (disposed) late.push('clock.every');
          return clock.every(ms, step);
        },
        frame: (step) => {
          if (disposed) late.push('clock.frame');
          return clock.frame(step);
        },
      },
      sound: {
        wake: () => {
          wokenAt ??= clock.elapsed();
          note(sound, 'wake');
        },
        get awake() {
          return wokenAt !== null && clock.elapsed() - wokenAt >= (options.soundIn ?? 0);
        },
        now: () => clock.elapsed() / 1000,
        hush: () => note(sound, 'hush'),
        latency: () => 0,
        note: (midi, options) => note(sound, `note ${midi} ${JSON.stringify(options ?? {})}`),
        cues: {
          right: (at) => note(sound, `cue right ${at ?? 0}`),
          wrong: (at) => note(sound, `cue wrong ${at ?? 0}`),
          fill: (stop, at, flag) => note(sound, `cue fill ${stop} ${at ?? 0} ${flag ?? ''}`),
          card: (at) => note(sound, `cue card ${at ?? 0}`),
          slot: (at) => note(sound, `cue slot ${at ?? 0}`),
          chip: (at) => note(sound, `cue chip ${at ?? 0}`),
          headStart: (at) => note(sound, `cue headStart ${at ?? 0}`),
          beat: (strong, at) => note(sound, `cue beat ${strong ? 'strong ' : ''}${at ?? 0}`),
          five: (at) => note(sound, `cue five ${at ?? 0}`),
          stats: (at) => note(sound, `cue stats ${at.join(' ')}`),
          streak: (at) => note(sound, `cue streak ${at ?? 0}`),
          week: (days, at) => note(sound, `cue week ${days.join(' ')} ${at ?? 0}`),
          barFull: (at) => note(sound, `cue barFull ${at ?? 0}`),
          reveal: (at) => note(sound, `cue reveal ${at ?? 0}`),
          climb: (steps, sign, at) => note(sound, `cue climb ${steps.map((t) => t.toFixed(3)).join(' ')} ${sign.toFixed(3)} ${at ?? 0}`),
          lanterns: (at, still) => note(sound, `cue lanterns ${at ?? 0}${still ? ' still' : ''}`),
          question: (at) => note(sound, `cue question ${at ?? 0}`),
          times: CUE_TIMES,
        },
      },
      live: { say: (text, urgency) => note(said, `${urgency ?? 'polite'}: ${text}`) },
      haptics: {
        tap: (weight) => note(felt, `tap ${weight ?? 'light'}`),
        notify: (kind) => note(felt, `notify ${kind}`),
        play: (name, timing) => note(felt, `play ${name} ${JSON.stringify(timing ?? {})}`),
        stop: () => note(felt, 'stop'),
      },
      reminders: webReminders,
      account: noAccount,
      signal: abort.signal,
    };

    let disposeScreen: Dispose = () => {};
    try {
      disposeScreen = options.mount(el, ctx);
    } catch (error) {
      problems.push(`mount threw: ${String(error)}`);
    }
    const steps: { at: number; step: () => void }[] = [];
    options.drive?.(el, (ms, step) => steps.push({ at: ms, step }));
    steps.sort((a, b) => a.at - b.at);

    return {
      el,
      clock,
      async playTo(ms) {
        await settle();
        while (clock.elapsed() < ms) {
          const next = Math.min(ms, clock.elapsed() + FRAME_MS, steps[0]?.at ?? Infinity);
          clock.advance(Math.max(0, next - clock.elapsed()));
          while (steps[0] && steps[0].at <= clock.elapsed()) steps.shift()?.step();
          await settle();
        }
      },
      dispose() {
        const found: string[] = [];
        for (const pass of ['dispose', 'a second dispose']) {
          try {
            disposeScreen();
          } catch (error) {
            found.push(`${pass} threw: ${String(error)}`);
          }
        }
        // From here on, anything the screen does through ctx is late, an abort listener's work included.
        disposed = true;
        abort.abort();
        clock.cancelAll();
        // The stand-in sound has nothing playing, so the host's hush has nothing to do here.
        el.replaceChildren();
        return found;
      },
      trace: () => ({ html: el.innerHTML, said: [...said], went: [...went], felt: [...felt], sound: [...sound], recorded: inOrder(store.events(course)) }),
      late: () => late,
    };
  };

  /** Disposes a run and reports what it left, then lets time pass to catch anything still alive. */
  const finish = async (run: Run, label: string) => {
    for (const line of run.dispose()) problems.push(`${label}: ${line}`);
    // Enough fake and real time for a stray promise, timer, or frame to show itself.
    run.clock.advance(length);
    await settle();
    await new Promise<void>((resolve) => realTimeout(resolve, 60));
    // A promise that settled after the first pass may have started a timer. Give it its time too.
    run.clock.advance(length);
    await settle();
    for (const line of run.late()) problems.push(`${label}: after dispose, the screen called ${line}`);
    const left = run.clock.pending();
    if (left.timers + left.intervals + left.frames > 0) problems.push(`${label}: after dispose, ${left.timers} timers, ${left.intervals} repeating timers, and ${left.frames} frames are still waiting on ctx.clock`);
    run.clock.cancelAll();
    for (const line of watch.leftovers()) problems.push(`${label}: ${line}`);
    if (run.el.childNodes.length) problems.push(`${label}: after dispose, the screen put something back in its element`);
    const after = outside(frame);
    if (after !== before) problems.push(`${label}: the page outside the screen's element changed`);
  };

  try {
    const first = await start();
    await first.playTo(length);
    const wanted = first.trace();
    await finish(first, 'the first run');

    for (const [index, point] of points.entries()) {
      const partial = await start();
      await partial.playTo(point);
      await finish(partial, `disposed at ${Math.round(point)} ms (stop ${index + 1} of 3)`);
    }

    const again = await start();
    await again.playTo(length);
    const got = again.trace();
    for (const part of ['html', 'said', 'went', 'felt', 'sound', 'recorded'] as const) {
      if (JSON.stringify(got[part]) !== JSON.stringify(wanted[part])) problems.push(`the run after the three stops differs from the first in ${part}: ${JSON.stringify(got[part]).slice(0, 300)} where the first had ${JSON.stringify(wanted[part]).slice(0, 300)}`);
    }
    await finish(again, 'the last run');
  } finally {
    watch.stop();
    frame.remove();
  }
  return { ok: problems.length === 0, problems };
}
