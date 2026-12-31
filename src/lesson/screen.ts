/**
 * The lesson screen: the teaching screen, then each question with its answer sheet.
 *
 * Everything on the piano happens before Check, made by the learner or by the question.
 * Check damps the piano and plays the cue alone. The sheet has a button that plays the
 * right answer. A wrong chord is played on its marked keys before Continue, when the look
 * asks for that, and a missed question comes back at the end until it is right. The bar
 * along the top moves only on a right answer, and one page before the missed questions says
 * which ones come back.
 *
 * A checkpoint goes by once, with no miss coming back, and ends when its caller says the try
 * is over. The miss that ends it says so on its sheet, which asks for nothing but Continue.
 *
 * A mastery test goes by once too. Its sheets say whether the answer was right and, after a
 * miss, what it was, and nothing about why. Its bar moves on every answer.
 *
 * The screen holds no lesson content. It is handed asks, and it says what happened.
 */
import type { Cancel, Clock, Haptics, LiveRegion, Sound } from '../core/controller';
import type { Given } from '../core/events';
import { tryProgress } from '../core/storage';
import { esc, round, stillness } from '../shell/parts';
import { endSlide, slideOn } from '../shell/slide';
import { cardRidge } from '../cards/ridge';
import { onceHeard, playTune } from '../cards/tune';
import { lineMiss } from '../engine/reading';
import type { Score } from '../engine/score';
import { markTake, timingWords } from '../engine/timing';
import type { Take, Tap } from '../engine/timing';
import type { Ask, ChangeAsk, ChartAsk, HomeAsk, KeysAsk, LessonLook, LinesAsk, ListenAsk, ShownAsk, StaffAsk, TeachSpec, TuneAsk, WrittenAsk } from './asks';
import { lessonBar } from './bar';
import { leaveSheet } from './leave';
import type { LeaveSheet } from './leave';
import { keyboard, letter, letters, mountKeyFeel } from './keys';
import { countTimes, reviewHTML, reviewSaid } from './review';
import { openSitting } from './sitting';
import type { Place } from './sitting';
import { beatsHTML, chordsOf, countHTML, lineHTML, linesHTML, played } from './written';

export interface LessonSummary {
  /** First tries that were right. */
  readonly right: number;
  readonly total: number;
  /** One entry per question, in order: whether its first try was right. */
  readonly results: readonly boolean[];
}

/** What makes a lesson a checkpoint. */
export interface CheckpointTry {
  /** The right answers that reach the flag at the end of the bar. */
  readonly goal: number;
  /** How the try ended, or `null` while it goes on. Asked after each answer is handed to `onAnswer`. */
  over(): 'passed' | 'failed' | null;
}

/** What makes a lesson a mastery test. */
export interface TestTake {
  /** The miss that ends it. */
  readonly misses: number;
  /** How the try ended, or `null` while it goes on. */
  over(): 'passed' | 'failed' | null;
}

export interface LessonOptions {
  readonly teach?: TeachSpec;
  readonly asks: readonly Ask[];
  readonly look: LessonLook;
  /** True when a missed question comes back at the end until it is right. */
  readonly again: boolean;
  /** The key the learner was in before the first question, as the screen says it: the section's own. Left out, the first question has none. */
  readonly from?: string;
  /** Set for a checkpoint. */
  readonly checkpoint?: CheckpointTry;
  /** Set for a mastery test. */
  readonly test?: TestTake;
  /** The answers this run already holds, by question ID, misses first, when the screen picks a run back up. */
  readonly resume?: ReadonlyMap<string, readonly boolean[]>;
  /** True when the run has already shown its first question, so the teaching screen is skipped. */
  readonly started?: boolean;
  /** The first question is on the screen for the first time. */
  onStart?(): void;
  /** A question was settled. `correct` is false for a miss, whatever the learner then did to fix it. */
  onAnswer?(ask: Ask, correct: boolean, detail: AnswerDetail): void;
  onDone(summary: LessonSummary): void;
  /** The learner closed the lesson. With none, there is no close button. */
  onClose?(): void;
  /** Sends a report about a question, and says whether it went. With none, the sheet has no flag. */
  report?(ask: Ask, text: string): Promise<boolean> | undefined;
}

/** What the screen takes from `ctx`. */
export interface LessonCtx {
  readonly clock: Clock;
  readonly sound: Sound;
  readonly live: LiveRegion;
  readonly haptics: Haptics;
  readonly signal: AbortSignal;
}

// How long the piano rings in a lesson: the lengths handed to the piano for a chord and for a note.
const RING = { chord: 1, note: 0.56 } as const;
/** Seconds between the chords of the cadence that sets the key. */
const STEP = 0.8;
/** A second tap right after Check lands on Continue in the same spot. It is ignored for this long, in ms. */
const DOUBLE_TAP = 450;
/** Seconds a right chord of a change shows before the next one. */
const BETWEEN = 0.9;
/** How long a question's second key takes to slide over. The stylesheet's `tab76` takes as long. */
const TAB_SLIDE = 0.55;
const STRUM_AFTER = 380;
/** Seconds a question is on the screen before it's heard. The slide that brings it in is over by then. */
const HEARD = 0.7;
/** The hue of each key's color. Yellow and red are left out, since they say right and wrong. */
const HUES: Readonly<Record<string, number>> = { C: 240, G: 145, D: 305, A: 270, E: 120, F: 195, Bb: 335, Eb: 170, Ab: 220, 'A minor': 285, 'E minor': 320, 'D minor': 210 };
const GUIDE_FIRST = 650;
const GUIDE_AGAIN = 3200;
// The right-answer word changes a little from question to question.
const PRAISE = ['Nice', 'Right', "That's it", 'Yes'] as const;
/** Five right in a row has its own words, keys, and run of notes, which start this many seconds after Check. */
const FIVE = 5;
const FIVE_AT = 0.03;
const COUNTS = ['one', 'two', 'three', 'four'] as const;
const ORDINALS = ['first', 'second', 'third', 'fourth'] as const;
/** The widest a written line is drawn, and what the page's two sides take from it, in px. */
const PAGE = 440;
const SIDES = 40;
/** The least of a piano a finger can play, in px, and the least of its usual size a staff can be read at. */
const KEYS_LEAST = 88;
const STAFF_LEAST = 0.7;
/** How long a key stays lit after it is played with the beat, in ms. */
const KEY_LIT = 240;
/** Seconds a beat lasts as a teaching screen plays a line. */
const TEACH_BEAT = 0.6;
/** Seconds from the tap that starts a line in time to its first click, and from the last note played to its answer. */
const COUNT_AFTER = 0.35;
const TAKE_AFTER = 0.6;
/** A key this many ms before the first beat is the first note, come early. One before that was only being tried. */
const EARLY = 300;
/** How the tune of a tune question is played, in seconds. */
const TUNE = { over: 0.35, least: 0.9, tail: 0.8 } as const;

/** A chord, as three notes stacked. Round heads, so it isn't taken for a menu's three lines. */
const STACK = '<svg width="20" height="34" viewBox="0 0 12 20" aria-hidden="true"><ellipse cx="6" cy="3.5" rx="4.6" ry="3" fill="currentColor"/><ellipse cx="6" cy="10" rx="4.6" ry="3" fill="currentColor"/><ellipse cx="6" cy="16.5" rx="4.6" ry="3" fill="currentColor"/></svg>';
/** Sound coming from an answer tile that plays when tapped. */
const SOUNDS = '<svg class="sounds81" width="14" height="12" viewBox="0 0 14 12" aria-hidden="true"><path d="M1 4.2h2.4L6.6 1.5v9L3.4 7.8H1z" fill="currentColor"/><path d="M9 3.6a3.4 3.4 0 0 1 0 4.8M11 1.8a6 6 0 0 1 0 8.4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>';
/** Seconds between a chord and its low note alone. */
const LOW_AFTER = 1.6;
/** Seconds between the chords of a heard change. */
const CHANGE_STEP = 1;
const STOP = '<svg class="st82" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><rect x="1" y="1" width="12" height="12" rx="2.5" fill="currentColor"/></svg>';
const playIcon = (s = 12) => `<svg width="${s}" height="${s}" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1l9 5-9 5z" fill="currentColor"/></svg>`;
const CHECK = '<svg class="tick" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><circle cx="11" cy="11" r="11" fill="var(--ink)"/><path d="M6.5 11.5l3 3 6-7" fill="none" stroke="var(--butter)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const FLAG = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 14.5V2.5M3.5 2.5h8.2l-1.8 3.2 1.8 3.2H3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const AGAIN = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M11.6 9A5 5 0 1 1 11.1 4.3M11.4 1.2V4.5H8.1" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const WIN_TICK = '<svg class="tick56" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 12.5l4.5 4.5 8.5-10" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" pathLength="1"/></svg>';

const pc = (midi: number) => ((midi % 12) + 12) % 12;
const sameSet = (got: readonly number[], want: readonly number[]) => got.length === want.length && want.every((w) => got.some((m) => pc(m) === pc(w)));
const ascending = (midis: readonly number[]) => [...midis].sort((a, b) => a - b);

/** What the learner gave for a settled question, and how long it took, for the saved answer. */
export interface AnswerDetail {
  readonly given?: Given;
  /** Milliseconds from the question showing to its answer. */
  readonly ms: number;
}

/** One question's state. A new chord of a change starts a new one and carries a few fields over. */
interface State {
  picked: number[];
  step: number;
  /** When this chord of a change came up, in ms, unless it's the first. */
  began?: number;
  missed: number[];
  a?: string;
  checked?: boolean;
  ok?: boolean;
  slipped?: boolean;
  scored?: boolean;
  fixing?: boolean;
  fixpick?: number[];
  fixed?: boolean;
  guided?: boolean;
  grow?: boolean;
  /** The answer has just been checked and is right, so it bounces. */
  bounce?: boolean;
  /** This answer was the fifth right in a row. */
  five?: boolean;
  reported?: boolean;
  draft?: string;
  /** This answer was the miss that failed a checkpoint or a test. */
  out?: boolean;
  /** The question has had its one try that didn't count: a chord or note that is right for another key. */
  nudged?: boolean;
  /** The line that says so, and when it came up, in ms. It goes at the next Check. */
  nudge?: { line: string; at: number };
  /** A heard change: the number at each place, given or picked, and the place the next tile fills. */
  slots?: (string | null)[];
  at?: number;
  /** The chords that set its key have played before it once. */
  keyed?: boolean;
  /** A written line: the key played for each note, in order. The next key goes to the note at `at`. */
  line?: (number | null)[];
  /** The key played last, which stays lit. */
  lit?: number;
  /** A line played with the beat: it is under way, the moment its first beat is heard, in ms, the keys tapped, and how it went. */
  going?: boolean;
  from?: number;
  taps?: Tap[];
  take?: Take;
  /** A rhythm: the beats marked. */
  marked?: string[];
}

/**
 * Builds the lesson inside `el` and runs it. Every timer goes through `ctx.clock` and every
 * listener is on `el` or carries `ctx.signal`, so the host's teardown stops all of it.
 */
export function lessonScreen(el: HTMLElement, ctx: LessonCtx, options: LessonOptions): void {
  const { clock, sound, live, haptics } = ctx;
  const { look, checkpoint, test } = options;
  /** A try that can be failed, whichever kind it is. */
  const exam = checkpoint ?? test;
  const doc = el.ownerDocument;
  const closeBtn = options.onClose ? round(doc, { label: 'Close lesson', icon: 'close', id: 'close' }).outerHTML : '';

  // A run picked back up opens where it was, its answers in place and the bar already moved for them.
  const sitting = openSitting(options.asks, { again: options.again, ...(options.resume ? { resume: options.resume } : {}) });
  const misses = () => sitting.results().length - sitting.rights();
  const bar = lessonBar({ doc, clock, close: closeBtn, total: sitting.total, rights: test ? sitting.results().length : sitting.rights(), ...(checkpoint ? { goal: checkpoint.goal } : {}), ...(test ? { spare: test.misses - 1 } : {}) });
  bar.missed(misses());
  const still = stillness(doc);
  let st: State = { picked: [], step: 0, missed: [] };
  /** The key of the last answer that was marked, which is the key a learner may still be reading the next question in. */
  let lastKey = options.from;
  let timers: Cancel[] = [];
  let strum: Cancel | null = null;
  let guideT: Cancel | null = null;
  let cueAt = -1;
  /** The chords that set the key are the ones playing. */
  let keying = false;
  let playing = false;
  /** The stop of a tune that is lit, so a redraw while it plays keeps it lit. */
  let litStop = -1;
  let shownAt = 0;
  /** When the question on screen first showed, in ms, and the keys checked for each of its chords so far. */
  let askedAt = 0;
  let gave: number[][] = [];
  let focusPrompt = false;
  let started = options.started === true;
  /** The sheet that asks before the lesson is left, while it is up. */
  let leaving: LeaveSheet | null = null;
  /** Right answers since the last miss, and whether five in a row has had its moment. */
  let inRow = 0;
  let fived = false;

  const find = <T extends Element = HTMLElement>(selector: string): T | null => el.querySelector<T>(selector);
  const must = <T extends Element = HTMLElement>(selector: string): T => {
    const found = el.querySelector<T>(selector);
    if (!found) throw new Error(`The lesson screen has no ${selector}`);
    return found;
  };
  // Sound timing is musical, so it ignores the reduced-motion setting. Only animations honor it.
  const later = (run: () => void, seconds: number) => void timers.push(clock.after(seconds * 1000, run));
  const stopTimers = () => {
    timers.forEach((cancel) => cancel());
    timers = [];
  };
  const stopStrum = () => {
    strum?.();
    strum = null;
  };
  const stopGuide = () => {
    guideT?.();
    guideT = null;
  };
  const quiet = () => {
    stopTimers();
    stopGuide();
    stopStrum();
    sound.hush();
    cueAt = -1;
    playing = false;
    litStop = -1;
  };
  const twoFrames = (run: () => void) => void clock.frame(() => void clock.frame(run));

  // A chord rolls a little, bottom to top. A caller's own length is capped by the lesson's ring.
  const chord = (midis: readonly number[], when = 0, length: number = RING.chord, level = 0.17) => midis.forEach((m, j) => sound.note(m, { when: when + j * 0.035, length: Math.min(length, RING.chord), level }));
  const note = (m: number, when = 0) => sound.note(m, { when, length: RING.note, level: 0.24 });

  // Safari starts sound only inside a tap, so every tap and key press on the screen wakes it.
  for (const type of ['pointerdown', 'click', 'keydown'] as const) el.addEventListener(type, () => sound.wake(), { capture: true, signal: ctx.signal });
  mountKeyFeel(el, clock, haptics, ctx.signal);
  // With the beat, a key sounds and counts as the finger lands. Everywhere else it waits for the tap to be over, so a drag that began on a key plays nothing.
  el.addEventListener('pointerdown', (event) => {
    if (!st.going || leaving || !(event.target instanceof Element)) return;
    const key = event.target.closest('#kb [data-m]');
    const { ask } = entry();
    if (key && ask.form === 'staff') tapTake(ask, Number(key.getAttribute('data-m')));
  }, { signal: ctx.signal });
  // A call, or another app, stops the clicks and the page's timers with them. The line starts over and nothing is marked.
  doc.addEventListener('visibilitychange', () => {
    if (doc.hidden) dropTake();
  }, { signal: ctx.signal });

  // The screen is drawn again on every pick, so one listener on `el` routes each tap by what is under it.
  el.addEventListener('click', (event) => onClick(event), { signal: ctx.signal });
  el.addEventListener('keydown', (event) => onKeydown(event), { signal: ctx.signal });
  let handlers: { click: (event: MouseEvent, target: Element) => void } = { click: () => {} };
  function onClick(event: MouseEvent) {
    if (event.target instanceof Element && !event.target.closest('.leaving')) handlers.click(event, event.target);
  }
  function onKeydown(event: KeyboardEvent) {
    const target = event.target;
    if (!(target instanceof Element) || (event.key !== 'Enter' && event.key !== ' ')) return;
    // A key of the piano is a group in a drawing, which takes no click from the keyboard by itself.
    if (target.matches('.kb [data-m]')) {
      event.preventDefault();
      target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }
  }

  const entry = sitting.entry;

  // Draws the screen under the bar. The bar's row stays where it is, so a push runs on and
  // the close button keeps its focus.
  const paint = (html: string) => {
    endSlide(el);
    for (const child of [...el.children]) if (child !== bar.el && child !== leaving?.box) child.remove();
    if (bar.el.parentNode !== el) el.replaceChildren(bar.el);
    bar.el.insertAdjacentHTML('afterend', html);
    // A chord of a change that moves on by itself does so behind the sheet too.
    leaving?.cover();
    if (checkpoint) return bar.label(`${Math.min(checkpoint.goal, sitting.rights())} of ${checkpoint.goal} to the flag`);
    if (test) return bar.label(`${sitting.results().length} of ${sitting.total} answered`);
    const owed = sitting.owed();
    bar.label(`${sitting.results().length} of ${sitting.total} answered${owed ? `, ${owed} to get right` : ''}`);
  };

  // ---- The teaching screen. The keys stack each part the way the words say: each note
  // lights and sounds in turn, then a chord rings whole. That is the screen's one motion.
  function teach(spec: TeachSpec) {
    const draw = (on: readonly number[]) => {
      must('#tkb').innerHTML = keyboard({ w: 348, h: written ? keysHigh() : 180, on, gap: 3, r: 7, focus: true, label: on.length ? `Keyboard showing ${letters(on, ' ')}` : 'Keyboard' });
    };
    const stack = (midis: readonly number[], together: boolean) => {
      draw([]);
      midis.forEach((m, k) => later(() => {
        draw(midis.slice(0, k + 1));
        sound.note(m, { length: RING.chord, level: 0.2 });
      }, k * 0.34));
      if (together) later(() => chord(midis, 0, 1.8, 0.15), 1.15);
    };
    /** A part that is written music: its staff stands over the keys, and each note lights on both as it sounds. */
    const show = (line: Score, plays: boolean) => {
      must('#tstaff').innerHTML = lineHTML(line, { ...page(), given: [], checked: false, named: true, shown: true });
      const notes = played(line);
      draw(!plays && notes.length === 1 ? notes.map(({ midi }) => midi) : []);
      if (!plays) return;
      for (const { midi, beats, start } of notes) {
        const from = start * TEACH_BEAT;
        later(() => {
          draw([midi]);
          sound.note(midi, { length: beats * TEACH_BEAT, level: 0.2 });
        }, from);
        later(() => draw([]), from + beats * TEACH_BEAT * 0.94);
      }
    };
    const written = spec.parts.some((part) => part.line);
    const last = spec.parts[spec.parts.length - 1];
    // Written parts open on the first, which the rest are read from. A single note shows its key, since the keyboard has more than one C.
    const opens = written ? spec.parts[0] : last;
    const small = (notes: readonly number[], together: boolean) => (together || notes.length < 4 ? letters(notes) : `${letter(notes[0] ?? 60)} to ${letter(notes[notes.length - 1] ?? 60)}`);
    /** Whether a written part's letters say anything its label and its staff don't: up to three different notes. */
    const spelled = ({ notes, label }: TeachSpec['parts'][number]) => notes.length <= 3 && new Set(notes).size > 1 && letters(notes) !== label;
    const seg = spec.parts.map((part) => `<button data-c="${esc(part.label)}" aria-label="Hear ${esc(part.label)}, ${letters(part.notes, ' ')}"><span>${playIcon(11)}<b>${esc(part.label)}</b></span>${part.line && !spelled(part) ? '' : `<small>${small(part.notes, part.together === true)}</small>`}</button>`).join('');
    el.innerHTML = `<div class="ltop">${closeBtn}</div><p class="newidea">New idea</p><h1 class="prompt first">${esc(spec.title)}</h1><p class="sub">${esc(spec.text)}</p>`
      + `${spec.parts.length ? `<div class="seg${spec.parts.some(({ label }) => label.length > 3) ? ' words101' : ''}" role="group" aria-label="${spec.parts.every((part) => part.together) ? 'Hear each chord' : 'Hear each one'}">${seg}</div>` : ''}${written ? '<div id="tstaff"></div>' : ''}<div class="kbwrap teachkb${written ? ' under101' : ''}" id="tkb"></div>`
      + `<div class="go tail"><button class="pill wide${last ? ' ghost' : ''}" id="go">Got it</button></div>`;
    // The part the keys show is the ink one. Tapping another moves the ink to it.
    const mark = (label: string) => el.querySelectorAll('.seg button').forEach((b) => b.classList.toggle('sel', b.getAttribute('data-c') === label));
    if (opens) mark(opens.label);
    const line = opens?.line;
    if (line) fitted('teach', () => show(line, false));
    else draw(opens?.notes ?? []);
    handlers = {
      click: (_event, target) => {
        if (target.closest('#close')) return options.onClose?.();
        if (target.closest('#go')) return slideOn(el, clock, begin);
        const b = target.closest('.seg [data-c]');
        if (b) {
          const part = spec.parts.find((item) => item.label === b.getAttribute('data-c'));
          if (!part) return;
          quiet();
          mark(part.label);
          if (part.line) show(part.line, true);
          else stack(part.notes, part.together === true);
          // Got it turns solid once the new idea has been heard.
          const beats = part.line ? played(part.line).reduce((sum, note) => sum + note.beats, 0) : 0;
          if (part === last) later(() => find('#go')?.classList.remove('ghost'), part.line ? beats * TEACH_BEAT : part.together === true ? 1.4 : part.notes.length * 0.34 + 0.2);
          return;
        }
        const key = target.closest('#tkb [data-m]');
        if (key) note(Number(key.getAttribute('data-m')));
      },
    };
  }

  // ---- A hearing question: the chords that set the key, then the note or chord to name, which has one place in the middle of the page.
  // cueAt and playing live outside the page, so tapping a tile while it plays keeps them.
  /** The key's label plays the chords that set the key, so the play button leaves them out once they have been heard. */
  const keyPlays = (Q: ChangeAsk | ListenAsk) => Q.key !== undefined && Q.cadence.length > 0;
  function listen(Q: ListenAsk, key?: 'first' | 'alone') {
    quiet();
    const set = (k: number) => {
      cueAt = k;
      el.querySelectorAll('[data-c]').forEach((s) => s.classList.toggle('on', Number(s.getAttribute('data-c')) === k));
      markPlaying(Q);
    };
    const busy = (on: boolean) => {
      playing = on;
      find('#again')?.classList.toggle('playing', on);
      markPlaying(Q);
    };
    keying = key !== undefined;
    busy(true);
    const before = key ? Q.cadence : [];
    if (key === 'first') st.keyed = true;
    const lastChord = before.length - 1;
    before.forEach((c, k) => later(() => {
      set(k);
      chord(c, 0, k === lastChord ? 1.4 : 0.85, 0.11);
    }, k * STEP));
    if (before.length) later(() => set(-1), STEP * lastChord + 1.1);
    const from = before.length ? STEP * lastChord + 1.5 : 0;
    // The key's label plays the key and nothing after it.
    if (key === 'alone') return later(() => {
      set(-1);
      busy(false);
    }, from);
    const sounds = Q.voiced ?? Q.target;
    const [only] = sounds;
    // A low note comes after its chord, alone.
    const alone = Q.lead ? from + LOW_AFTER : from;
    if (Q.lead) {
      const lead = Q.lead;
      later(() => {
        keying = false;
        set(Q.cadence.length);
        chord(lead);
      }, from);
    }
    later(() => {
      keying = false;
      set(Q.cadence.length + (Q.lead ? 1 : 0));
      if (Q.what !== 'chord' && only !== undefined) note(only);
      else chord(sounds);
    }, alone);
    later(() => {
      set(-1);
      busy(false);
    }, alone + 1.8);
  }
  /** A hearing question's place, as a heard change has four: a dot over it as it sounds, and the pick shown in it. */
  function listenHTML(Q: ListenAsk): string {
    const c = Q.cadence.length;
    const got = st.a ?? null;
    const under = (was: string) => `<small class="was82">${was ? `<i>You: ${esc(was)}</i>` : ''}</small>`;
    // A low note has its chord before it: a place that holds three stacked note heads, with the dot over it while the chord sounds.
    const lead = Q.lead ? `<div class="place82"><span class="slot82 given lead83" role="img" aria-label="The chord">${STACK}</span>${under('')}</div>` : '';
    const ok = got === Q.answer;
    const place = st.checked
      ? `<div class="place82"><span class="slot82 ${ok ? 'right' : 'fix'}" role="img" aria-label="It is ${esc(Q.answer)}.${ok ? '' : ` You picked ${esc(got ?? '')}.`}"><b>${esc(Q.answer)}</b></span>${under(ok ? '' : got ?? '')}</div>`
      : `<div class="place82"><span class="slot82${got === null ? ' at empty' : ''}" role="img" aria-label="${got === null ? 'Not named yet' : `Your pick, ${esc(got)}`}"><b>${esc(got ?? '?')}</b></span>${under('')}</div>`;
    const head = `<i class="head82${cueAt >= c ? ' on' : ''}" style="--k:${Math.max(0, cueAt - c)}" aria-hidden="true"></i>`;
    return `<div class="change82" data-now="${nowOf()}"><p class="cap82" aria-hidden="true">${c ? 'Setting the key' : ''}</p><div class="slots82" role="group" aria-label="What plays, in order">${head}${lead}${place}</div>${playAgain(Q)}</div>`;
  }

  // ---- A question about a tune: it plays over its chords, its stops lighting as it goes.
  /** Lights the stop that is sounding, on the ridge and in the line of words. */
  const lightStop = () => {
    if (litStop < 0) return;
    find(`.tune47 .st[data-i="${litStop}"]`)?.classList.add('lit');
    find(`.sung86 [data-w="${litStop}"]`)?.classList.add('lit86');
  };
  function hum(Q: TuneAsk) {
    quiet();
    const busy = (on: boolean) => {
      playing = on;
      find('#again')?.classList.toggle('playing', on);
      find('#again')?.setAttribute('aria-label', on ? 'Stop' : 'Play again');
    };
    const unlight = () => {
      litStop = -1;
      el.querySelectorAll('.tune47 .lit, .sung86 .lit86').forEach((stop) => stop.classList.remove('lit', 'lit86'));
    };
    busy(true);
    playTune(Q.tune, {
      // A note lasts a beat and a half at least, so a quick tune's notes don't run into each other.
      ...TUNE, least: Math.min(TUNE.least, Math.round(Q.tune.beat * 150) / 100), sound, later: (seconds, run) => later(run, seconds),
      stop: (i) => {
        unlight();
        litStop = i;
        lightStop();
      },
      end: () => {
        unlight();
        busy(false);
      },
    });
  }
  /** A tune's words as a line: a syllable that carries on a word starts with a hyphen, and joins the one before it. */
  const sung = (Q: TuneAsk) => {
    const starts = Q.lines ?? [0];
    // A part of a word touches its neighbor, so its highlight stops at that side and covers no letter of it.
    const joins = (i: number) => (Q.words.slice(i + 1).find((next) => next !== '') ?? '').startsWith('-');
    const word = (text: string, i: number, first: boolean) => {
      if (!text) return '';
      const marks = [i === Q.stop ? 'ask86' : '', text.startsWith('-') ? 'jl86' : '', joins(i) ? 'jr86' : ''].filter(Boolean).join(' ');
      return `${text.startsWith('-') || first ? '' : ' '}<span data-w="${i}"${marks ? ` class="${marks}"` : ''}>${esc(text.replace(/^-/, ''))}</span>`;
    };
    return starts.map((from, n) => {
      const to = starts[n + 1] ?? Q.words.length;
      return `<span class="ln86${Q.stop >= from && Q.stop < to ? ' has86' : ''}">${Q.words.slice(from, to).map((text, k) => word(text, from + k, k === 0)).join('')}</span>`;
    }).join('');
  };
  /** The ridge with the asked stop ringed, the words in lines under it, and the button that plays the tune and stops it. */
  const tuneHTML = (Q: TuneAsk) => {
    const ridge = cardRidge(Q.tune.notes.map(([midi]) => midi), { height: 96, asked: Q.stop, label: `${Q.title} as a ridge, the stop on "${(Q.words[Q.stop] ?? '').replace(/^-/, '')}" ringed` });
    // Once the sheet is up with its own play button, this one goes and keeps its room, as on the other heard questions.
    const gone = st.checked === true && why(Q) !== '';
    const again = `<button class="play82${playing ? ' playing' : ''}${gone ? ' gone82' : ''}" id="again" aria-label="${playing ? 'Stop' : 'Play again'}"${gone ? ' disabled' : ''}><span class="pl82">${playIcon(12)}</span>${STOP}<span class="wplay82">Play again</span><span class="wstop82">Stop</span></button>`;
    return `<div class="tune47 tune86">${ridge}<p class="sung86" aria-hidden="true">${sung(Q)}</p>${again}</div>`;
  };

  // ---- A heard change: its chords play in a row, and a dot sits over each place as its chord sounds.
  const slotsOf = (Q: ChangeAsk) => st.slots ?? Q.shown;
  const openPlaces = (Q: ChangeAsk) => Q.shown.flatMap((shown, place) => (shown === null ? [place] : []));
  /** The numbers of the chords that set the key. Each lights as it sounds. */
  const keyNumbers = (Q: ChangeAsk | ListenAsk) => Q.cadenceLabels.map((label, k) => `<span data-c="${k}" class="${cueAt === k ? 'on' : ''}" aria-hidden="true">${esc(label)}</span>`).join('');
  /** What a question heard by ear is doing: at rest, setting the key, or playing what it asks about. */
  const nowOf = () => (!playing ? 'rest' : keying ? 'key' : 'chords');
  /** Marks what is drawn with where the playing has got to, without drawing the screen again. */
  const markPlaying = (Q: ChangeAsk | ListenAsk) => {
    find('.change82')?.setAttribute('data-now', nowOf());
    find('#again')?.setAttribute('aria-label', playing ? 'Stop' : 'Play again');
    const head = find('.head82');
    if (!head) return;
    const k = cueAt - Q.cadence.length;
    // The dot slides from one place to the next. It does not slide back to the first.
    head.classList.toggle('glide82', head.classList.contains('on') && k > 0);
    head.classList.toggle('on', k >= 0);
    if (k >= 0) head.style.setProperty('--k', String(k));
  };
  function playChange(Q: ChangeAsk, key?: 'first' | 'alone') {
    quiet();
    const set = (k: number) => {
      cueAt = k;
      el.querySelectorAll('[data-c]').forEach((s) => s.classList.toggle('on', Number(s.getAttribute('data-c')) === k));
      markPlaying(Q);
    };
    const busy = (on: boolean) => {
      playing = on;
      find('#again')?.classList.toggle('playing', on);
      markPlaying(Q);
    };
    keying = key !== undefined;
    busy(true);
    // The key is set before the first hearing. After that the change plays alone, and the key's label plays the key.
    const lead = key ? Q.cadence : [];
    if (key === 'first') st.keyed = true;
    lead.forEach((c, k) => later(() => {
      set(k);
      chord(c, 0, k === lead.length - 1 ? 1.4 : 0.85, 0.11);
    }, k * STEP));
    const from = lead.length ? STEP * (lead.length - 1) + 1.5 : 0;
    if (key === 'alone') return later(() => {
      set(-1);
      busy(false);
    }, from);
    Q.chords.forEach((c, k) => later(() => {
      keying = false;
      set(Q.cadence.length + k);
      chord(c, 0, 0.95, 0.15);
    }, from + k * CHANGE_STEP));
    later(() => {
      set(-1);
      busy(false);
    }, from + (Q.chords.length - 1) * CHANGE_STEP + 1.5);
  }

  /** The button under the places. It turns into a stop while it plays. After Check the sheet's button is the one that plays. A sheet with no line has no button, so this one stays. */
  const playAgain = (Q: ChangeAsk | ListenAsk): string => playButton(st.checked === true && why(Q) !== '');
  function playButton(gone: boolean): string {
    return `<button class="play82${playing ? ' playing' : ''}${gone ? ' gone82' : ''}" id="again" aria-label="${playing ? 'Stop' : 'Play again'}"${gone ? ' disabled' : ''}><span class="pl82">${playIcon(12)}</span>${STOP}<span class="wplay82">Play again</span><span class="wstop82">Stop</span></button>`;
  }

  /** A heard change as it is drawn: what it shows under the prompt, and what it is answered with. */
  function changeHTML(Q: ChangeAsk): { material: string; stage: string } {
    const slots = slotsOf(Q);
    const open = openPlaces(Q);
    const [only] = open;
    const one = open.length === 1 && only !== undefined;
    const c = Q.cadence.length;
    // A wrong pick stays under the right number.
    const under = (was: string) => `<small class="was82">${was ? `<i>You: ${esc(was)}</i>` : ''}</small>`;
    // One place: given, open, or marked once the answer is checked.
    const slot = (place: number) => {
      const got = slots[place] ?? null;
      const want = Q.answer[place] ?? '';
      if (Q.shown[place] !== null) return `<div class="place82"><span class="slot82 given" role="img" aria-label="Chord ${place + 1}, ${esc(want)}"><b>${esc(want)}</b></span>${under('')}</div>`;
      if (st.checked) {
        const ok = got === want;
        return `<div class="place82"><span class="slot82 ${ok ? 'right' : 'fix'}" role="img" aria-label="Chord ${place + 1} is ${esc(want)}.${ok ? '' : ` You picked ${esc(got ?? '')}.`}"><b>${esc(want)}</b></span>${under(ok ? '' : got ?? '')}</div>`;
      }
      const at = place === st.at && (!one || got === null);
      return `<div class="place82"><button class="slot82${got === null ? ' empty' : ''}${at ? ' at' : ''}" data-s="${place}" aria-label="Chord ${place + 1}, ${got === null ? 'not named yet' : esc(got)}" aria-pressed="${at}"><b>${esc(got ?? '?')}</b></button>${under('')}</div>`;
    };
    const head = `<i class="head82${cueAt >= c ? ' on' : ''}" style="--k:${Math.max(0, cueAt - c)}" aria-hidden="true"></i>`;
    const row = `<div class="slots82" role="group" aria-label="The chords, in order">${head}${Q.chords.map((_, place) => slot(place)).join('')}</div>`;
    const cur = st.at === undefined ? null : slots[st.at] ?? null;
    const want = one ? Q.answer[only] : undefined;
    // Once several places are marked, the tiles have nothing left to say. They keep their room so nothing moves.
    const tileRow = `<div class="tiles tiles82${Q.choices.length === 3 ? ' three' : ''}${st.checked && !one ? ' gone82' : ''}" role="group" aria-label="Answers">${Q.choices.map((choice) => {
      const a = choice.value;
      let cls = '';
      // One missing chord is marked on its tile, as any picked answer is. Several are marked in their places.
      if (st.checked) cls = !one ? ' dim' : a === want ? (st.ok ? ' right' : ' fix') : a === cur ? ' wrong' : ' dim';
      // With several places to fill, the tiles are a keypad, and the places hold what was picked.
      else if (one && a === cur) cls = ' on';
      return `<button class="tile${cls}" data-a="${esc(a)}" aria-pressed="${one && a === cur}"${st.checked ? ' tabindex="-1"' : ''}><b>${esc(a)}</b><small>${esc(choice.name)}</small></button>`;
    }).join('')}</div>`;
    const cap = `<p class="cap82" aria-hidden="true">${c ? 'Setting the key' : ''}</p>`;
    return { material: `<div class="change82" data-now="${nowOf()}">${cap}${row}${playAgain(Q)}</div>`, stage: tileRow };
  }

  /** A tile or a place of a heard change was tapped, or the button that plays its key. */
  function pickChange(Q: ChangeAsk, target: Element): boolean {
    if (target.closest('#key')) {
      playChange(Q, 'alone');
      return true;
    }
    const slots = (st.slots ??= [...Q.shown]);
    const place = target.closest('button.slot82');
    const tile = target.closest('.tile');
    if (!place && !tile) return false;
    if (st.checked) return true;
    if (place) st.at = Number(place.getAttribute('data-s'));
    else if (tile && st.at !== undefined) {
      slots[st.at] = tile.getAttribute('data-a');
      // The next tile fills the next place with no number yet, if one is left.
      const open = openPlaces(Q);
      const after = [...open.filter((k) => k > (st.at ?? 0)), ...open].find((k) => slots[k] === null);
      if (after !== undefined) st.at = after;
      // Nothing is selected once every place is filled.
      else if (open.length > 1) delete st.at;
    }
    question();
    return true;
  }

  // ---- A chord chart, in the squares a heard change has. Read: one bar's number is asked for, under its letter. Moved: every bar is written again in another key, in a second row.
  const chartOpen = (Q: ChartAsk) => (Q.asked === undefined ? Q.bars.map((_, bar) => bar) : [Q.asked]);
  const chartWant = (Q: ChartAsk, bar: number) => Q.answer[Q.asked === undefined ? bar : 0] ?? '';
  /** Plays the chart a bar at a time, with the dot over the bar that sounds. `first` is the bar the chords start at. */
  function playChart(Q: ChartAsk, chords: readonly (readonly number[])[] = Q.chords, first = 0) {
    quiet();
    const set = (k: number) => {
      cueAt = k;
      const head = find('.head82');
      if (!head) return;
      // The dot slides from one bar to the next. It does not slide back to the first.
      head.classList.toggle('glide82', head.classList.contains('on') && k > first);
      head.classList.toggle('on', k >= 0);
      if (k >= 0) head.style.setProperty('--k', String(k));
    };
    playing = true;
    chords.forEach((c, k) => later(() => {
      set(first + k);
      chord(c, 0, 0.95, 0.15);
    }, k * CHANGE_STEP));
    later(() => {
      set(-1);
      playing = false;
    }, (chords.length - 1) * CHANGE_STEP + 1.5);
  }
  function chartHTML(Q: ChartAsk): { material: string; stage: string } {
    const moves = Q.asked === undefined;
    const slots = st.slots ?? Q.bars.map(() => null);
    const under = (was: string) => `<small class="was82">${was ? `<i>You: ${esc(was)}</i>` : ''}</small>`;
    // After Check the sheet's button plays a moved chart in its new key, so the dot is over the new row then.
    const sounds = moves && st.checked ? 'moved' : 'given';
    const head = (row: 'given' | 'moved') => (row === sounds ? `<i class="head82${cueAt >= 0 ? ' on' : ''}" style="--k:${Math.max(0, cueAt)}" aria-hidden="true"></i>` : '');
    /** Where an answer goes: a bar's number, or its chord's name in the new key. */
    const well = (bar: number) => {
      const got = slots[bar] ?? null;
      const want = chartWant(Q, bar);
      const what = moves ? `Bar ${bar + 1} in ${esc(Q.into ?? '')}` : `The number of ${esc(Q.bars[bar] ?? '')}`;
      if (st.checked) {
        const ok = got === want;
        return `<span class="slot82 ${ok ? 'right' : 'fix'}" role="img" aria-label="${what} is ${esc(want)}.${ok ? '' : ` You picked ${esc(got ?? '')}.`}"><b>${esc(want)}</b></span>${under(ok ? '' : got ?? '')}`;
      }
      // One place has nowhere else for the caret to go, so it shows only while the place is empty.
      if (!moves) return `<span class="slot82${got === null ? ' at empty' : ''}" role="img" aria-label="${what}, ${got === null ? 'not named yet' : esc(got)}"><b>${esc(got ?? '?')}</b></span>${under('')}`;
      const at = bar === st.at;
      return `<button class="slot82${got === null ? ' empty' : ''}${at ? ' at' : ''}" data-s="${bar}" aria-label="${what}, ${got === null ? 'not named yet' : esc(got)}" aria-pressed="${at}"><b>${esc(got ?? '?')}</b></button>${under('')}`;
    };
    // Once the answer is checked, every bar has its number under its letter. Each keeps its room before that, so nothing moves.
    const number = (bar: number) => `<small class="num84${st.checked ? ' shown84' : ''}"${st.checked ? '' : ' aria-hidden="true"'}>${esc(Q.numbers[bar] ?? '')}</small>`;
    const given = `<div class="slots82" role="group" aria-label="The chart, in ${esc(Q.key ?? '')}">${head('given')}${Q.bars.map((letter, bar) => `<div class="place82"><span class="slot82 given${bar === Q.asked ? ' asked84' : ''}" role="img" aria-label="Bar ${bar + 1}, ${esc(letter)}"><b>${esc(letter)}</b></span>${!moves && bar === Q.asked ? well(bar) : number(bar)}</div>`).join('')}</div>`;
    const below = moves ? `<p class="into84"><span class="key72" style="--hue72:${HUES[Q.into ?? ''] ?? 0}">Key of <b>${esc(Q.into ?? '')}</b></span></p><div class="slots82" role="group" aria-label="The chart, in ${esc(Q.into ?? '')}">${head('moved')}${Q.bars.map((_, bar) => `<div class="place82">${well(bar)}</div>`).join('')}</div>` : '';
    const cur = st.at === undefined ? null : slots[st.at] ?? null;
    const [want] = Q.answer;
    // What a tile's small line says would give the answer away, so it waits for Check. Then a moved chart's tiles stay, each name over its number.
    const stage = `<div class="tiles tiles82 row84${Q.choices.length === 3 ? ' three' : ''}" role="group" aria-label="Answers">${Q.choices.map((choice) => {
      const a = choice.value;
      let cls = '';
      if (st.checked) cls = moves ? ' dim' : a === want ? (st.ok ? ' right' : ' fix') : a === cur ? ' wrong' : ' dim';
      else if (!moves && a === cur) cls = ' on';
      return `<button class="tile${cls}" data-a="${esc(a)}" aria-pressed="${!moves && a === cur}"${st.checked ? ' tabindex="-1"' : ''}><b>${esc(a)}</b>${st.checked ? `<small>${esc(choice.name)}</small>` : ''}</button>`;
    }).join('')}</div>`;
    return { material: `<div class="change82 chart84">${given}${below}</div>`, stage };
  }
  /** A tile or a place of a chart was tapped. */
  function pickChart(Q: ChartAsk, target: Element): boolean {
    const slots = (st.slots ??= Q.bars.map(() => null));
    const place = target.closest('button.slot82');
    const tile = target.closest('.tile');
    if (!place && !tile) return false;
    if (st.checked) return true;
    if (place) st.at = Number(place.getAttribute('data-s'));
    else if (tile && st.at !== undefined) {
      slots[st.at] = tile.getAttribute('data-a');
      const open = chartOpen(Q);
      const after = [...open.filter((k) => k > (st.at ?? 0)), ...open].find((k) => slots[k] === null);
      if (after !== undefined) st.at = after;
      else if (open.length > 1) delete st.at;
    }
    question();
    return true;
  }

  // ---- Which ending is home: a phrase stops before its last chord, and each ending plays it whole.
  const endingOf = (Q: HomeAsk, value: string | undefined) => (value === undefined ? undefined : Q.endings[Q.choices.findIndex((choice) => choice.value === value)]);
  /** Marks what is drawn with where the playing has got to: the dot over the chord that sounds, and the button that stops it. */
  const markHome = () => {
    const again = find('#again:not(.gone82)');
    again?.classList.toggle('playing', playing);
    again?.setAttribute('aria-label', playing ? 'Stop' : 'Play again');
    const head = find<HTMLElement>('.home85 .head82');
    if (!head) return;
    const on = cueAt >= 0;
    head.classList.toggle('glide82', head.classList.contains('on') && on && cueAt > 0);
    head.classList.toggle('on', on);
    if (on) head.style.setProperty('--k', String(cueAt));
  };
  /** Plays the phrase. With an ending it plays whole. With none it stops before its last chord. */
  function playHome(Q: HomeAsk, ending?: string) {
    quiet();
    const end = endingOf(Q, ending);
    const chords = end ? [...Q.chords, end] : Q.chords;
    const set = (k: number) => {
      cueAt = k;
      markHome();
    };
    playing = true;
    markHome();
    chords.forEach((c, k) => later(() => {
      set(k);
      chord(c, 0, 0.95, 0.15);
    }, k * CHANGE_STEP));
    later(() => {
      playing = false;
      set(-1);
    }, (chords.length - 1) * CHANGE_STEP + 1.5);
  }
  /** The row of places a heard change has, the last one open, over a tile for each ending. */
  function homeHTML(Q: HomeAsk): { material: string; stage: string } {
    const got = st.a ?? null;
    // Which ending is home is the ear's own call, so the ending that was picked is the one that stands.
    const home = got ?? Q.answer;
    const ok = got !== null;
    const under = (was: string) => `<small class="was82">${was ? `<i>You: ${esc(was)}</i>` : ''}</small>`;
    const given = (number: string, place: number) => `<span class="slot82 given" role="img" aria-label="Chord ${place + 1}, ${esc(number)}"><b>${esc(number)}</b></span>`;
    const head = `<i class="head82${cueAt >= 0 ? ' on' : ''}" style="--k:${Math.max(0, cueAt)}" aria-hidden="true"></i>`;
    const gone = st.checked === true && why(Q) !== '';
    const again = `<button class="play82${playing ? ' playing' : ''}${gone ? ' gone82' : ''}" id="again" aria-label="${playing ? 'Stop' : 'Play again'}"${gone ? ' disabled' : ''}><span class="pl82">${playIcon(12)}</span>${STOP}<span class="wplay82">Play again</span><span class="wstop82">Stop</span></button>`;
    const last = st.checked
      ? `<div class="place82"><span class="slot82 ${ok ? 'right' : 'fix'}" role="img" aria-label="You picked ${esc(home)}."><b>${esc(home)}</b></span>${under('')}</div>`
      : `<div class="place82"><span class="slot82${got === null ? ' at empty' : ''}" role="img" aria-label="${got === null ? 'The last chord, not picked yet' : `The last chord, ${esc(got)}`}"><b>${esc(got ?? '?')}</b></span>${under('')}</div>`;
    const row = `<div class="slots82" role="group" aria-label="The phrase">${head}${Q.numbers.map((number, place) => `<div class="place82">${given(number, place)}${under('')}</div>`).join('')}${last}</div>`;
    const stage = `<div class="tiles tiles82 pair85" role="group" aria-label="Endings. Each plays the phrase with its chord last.">${Q.choices.map((choice) => {
      const a = choice.value;
      const cls = st.checked ? (a === home ? ' right' : ' dim') : a === got ? ' on' : '';
      return `<button class="tile${cls}" data-a="${esc(a)}" aria-pressed="${a === got}"${st.checked ? ' tabindex="-1"' : ''}>${st.checked ? '' : SOUNDS}<b>${esc(a)}</b><small>${esc(choice.name)}</small></button>`;
    }).join('')}</div>`;
    return { material: `<div class="change82 home85">${row}${again}</div>`, stage };
  }
  /** An ending was tapped: it is the pick, and the phrase plays with it. */
  function pickHome(Q: HomeAsk, target: Element): boolean {
    const end = target.closest('.pair85 [data-a]');
    if (!end) return false;
    if (st.checked) return true;
    st.a = end.getAttribute('data-a') ?? '';
    playHome(Q, st.a);
    question();
    return true;
  }

  // ---- Written music. A line is played a key at a time, each key going to the note with the column behind it. A tap on a note takes the column back to it.
  /** How tall the screen is before it has to scroll, for the window as it is. A phone's browser covers some of the window with its bars, so the window's own height is too much. */
  let measured = { size: '', room: 800 };
  const room = () => {
    const view = doc.defaultView;
    const size = `${view?.innerWidth} by ${view?.innerHeight}`;
    if (measured.size !== size) {
      const probe = doc.createElement('i');
      probe.className = 'room101';
      el.append(probe);
      measured = { size, room: probe.offsetHeight || 800 };
      probe.remove();
    }
    return measured.room;
  };
  /** How much of their usual height the piano and the staff have on the screen that is up, which `fitted` finds. */
  let fit = { screen: '', keys: 1, staff: 1 };
  const page = () => ({ width: Math.min(PAGE, el.clientWidth - SIDES), tall: room(), scale: fit.staff });
  const keysHigh = () => Math.round((room() < 600 ? 116 : room() < 700 ? 138 : 180) * fit.keys);
  /**
   * Draws a screen with a staff so that nothing on it is past the bottom, where a phone's
   * browser has its own bar. It is drawn, measured, and drawn again with less: the piano gives
   * up its height first, down to what a finger needs, and then the staff. What was found
   * stands until the next question, or another window.
   */
  function fitted(screen: string, draw: () => void) {
    const name = `${screen}, ${room()}`;
    if (fit.screen === name) return draw();
    fit = { screen: name, keys: 1, staff: 1 };
    draw();
    // On a page that was just loaded the words may still be in another font, and take other room. They are measured again in their own.
    if (doc.fonts.status !== 'loaded') void doc.fonts.ready.then(() => {
      if (ctx.signal.aborted || fit.screen !== name || st.checked || st.going) return;
      fit = { ...fit, screen: '' };
      fitted(screen, draw);
    });
    for (let pass = 0; pass < 8; pass++) {
      const was = el.offsetHeight;
      if (was <= room()) return;
      // A little more than is over, since each drawing rounds.
      const over = was - room() + 1;
      const before = fit;
      const keys = find('.kbwrap')?.offsetHeight ?? 0;
      const staffs = [...el.querySelectorAll<SVGElement>('.staff')].reduce((sum, one) => sum + one.getBoundingClientRect().height, 0);
      const gives = Math.min(over, Math.max(0, keys - KEYS_LEAST));
      fit = {
        screen: name,
        keys: keys ? (fit.keys * (keys - gives)) / keys : fit.keys,
        staff: staffs ? Math.max(STAFF_LEAST, fit.staff * (1 - (over - gives) / staffs)) : fit.staff,
      };
      draw();
      // A window with a screen that is taller than it on purpose, as on a computer: less of a piano wouldn't help.
      if (el.offsetHeight >= was) {
        fit = before;
        return draw();
      }
    }
  }
  const isLine = (Q: StaffAsk) => Q.want.length > 1;
  const metered = (Q: StaffAsk) => (Q.score.meter === '3-4' ? 3 : 4);
  /** Plays a line as it is written, over its chords. `mark` puts a dot over each note as it sounds, which would give a line away before it is answered. */
  function playScore(score: Score, beat: number, mark: boolean) {
    quiet();
    playing = true;
    const busy = (on: boolean) => {
      playing = on;
      find('#again')?.classList.toggle('playing', on);
      find('#again')?.setAttribute('aria-label', on ? 'Stop' : 'Play again');
    };
    busy(true);
    const dot = (i: number) => {
      el.querySelectorAll('.playdot101').forEach((one) => one.classList.toggle('on', one.getAttribute('data-dot') === String(i)));
    };
    const notes = played(score);
    notes.forEach(({ midi, start, beats }, i) => later(() => {
      if (mark) dot(i);
      sound.note(midi, { length: Math.max(beats * beat * 0.92, 0.3), level: 0.24 });
    }, start * beat));
    for (const { start, beats, notes: chordNotes } of chordsOf(score)) later(() => chordNotes.forEach((midi) => sound.note(midi, { length: beats * beat * 0.92, level: 0.08 })), start * beat);
    const last = notes[notes.length - 1];
    later(() => {
      dot(-1);
      busy(false);
    }, last ? (last.start + last.beats) * beat + 0.2 : 0);
  }
  /**
   * What the keys show. The key played last stays lit, so a learner sees what they pressed. Once
   * a single note is checked, its key is lit whole, and the one played by mistake beside it: the
   * answer sheet covers the foot of the keys, where a dot would be. A checked line shows nothing on them: it can use one key twice, and what
   * was wrong is marked under its note.
   */
  function keysShown(Q: StaffAsk): { readonly on?: readonly number[]; readonly miss?: readonly number[]; readonly labels: boolean } {
    const lit = st.lit === undefined ? [] : [st.lit];
    if (!st.checked) return { on: Q.time ? [] : lit, labels: false };
    if (isLine(Q)) return { labels: false };
    return { on: Q.want, ...(st.ok ? {} : { miss: lit }), labels: true };
  }
  /** A key or a note of a line was tapped. */
  function pickLine(Q: StaffAsk, target: Element): boolean {
    if (st.checked) return false;
    const line = (st.line ??= Q.want.map(() => null));
    const spot = target.closest('.nhit');
    const key = target.closest('#kb [data-m]');
    if (spot) {
      // A note's place in the line counts the rests too.
      const i = played(Q.score).findIndex(({ place }) => String(place) === spot.getAttribute('data-n'));
      if (i >= 0) st.at = i;
      delete st.lit;
    } else if (key) {
      const m = Number(key.getAttribute('data-m'));
      note(m);
      st.lit = m;
      if (st.at === undefined) return true;
      line[st.at] = m;
      const after = [...line.keys()].filter((k) => k > (st.at ?? 0)).concat([...line.keys()]).find((k) => line[k] === null);
      // With every note played, the last one stays open, so another key changes it.
      if (after !== undefined) st.at = after;
    } else return false;
    question();
    return true;
  }

  // ---- A line played with the beat. A bar of clicks counts in, and the clicks go on under the line. The column moves with the beat, whatever is played.
  function startTake(Q: StaffAsk) {
    quiet();
    st.line = Q.want.map(() => null);
    st.taps = [];
    st.at = 0;
    delete st.from;
    st.going = true;
    question();
    live.say(`${COUNTS[metered(Q) - 1] ?? metered(Q)} clicks, then play.`);
    // Counted in only once the clicks can be heard. On a page that was just loaded, this tap is what starts the sound.
    onceHeard({ sound, clock, later: (seconds, run) => later(run, seconds) }, () => countIn(Q));
  }
  function countIn(Q: StaffAsk) {
    const meter = metered(Q);
    const notes = played(Q.score);
    const beats = Q.score.bars.length * meter;
    const late = sound.latency();
    // The first beat of the line, in seconds from now, as it is asked for. It is heard `late` after that.
    const first = COUNT_AFTER + meter * Q.beat;
    st.from = clock.elapsed() + (first + late) * 1000;
    for (let k = 0; k < meter + beats; k++) {
      sound.cues.beat(k % meter === 0, COUNT_AFTER + k * Q.beat);
      later(() => el.querySelectorAll('.count101 b').forEach((one, i) => one.classList.toggle('on', i === k % meter)), COUNT_AFTER + late + k * Q.beat);
    }
    for (const { start, beats: lasts, notes: chordNotes } of chordsOf(Q.score)) for (const midi of chordNotes) sound.note(midi, { when: first + start * Q.beat, length: lasts * Q.beat * 0.92, level: 0.07 });
    // The column goes to each note as its beat comes, and the ones behind it fade. Neither says what was played, or how.
    notes.forEach(({ start }, i) => later(() => {
      el.querySelectorAll('.column101').forEach((one) => one.classList.toggle('on', one.getAttribute('data-col') === String(i)));
      notes.slice(0, i).forEach(({ place }) => find(`.nt[data-at="${place}"]`)?.classList.add('done'));
    }, first + late + start * Q.beat));
    // With nothing played near the end, it is over a beat after the line is, and a bar after it whatever is still being played.
    later(() => !atEnd(Q) && endTake(Q), first + late + (beats + 1) * Q.beat);
    later(() => endTake(Q), first + late + (beats + meter) * Q.beat);
  }
  /** A key went down while the line was under way. It counts from the moment it went down and not from when it came up, which a tap elsewhere waits for. */
  function tapTake(Q: StaffAsk, m: number) {
    note(m);
    // The screen isn't drawn again while a line is under way, so the key is lit where it stands, for a moment.
    const key = find(`#kb g[data-m="${m}"]`);
    key?.classList.add('on');
    clock.after(KEY_LIT, () => key?.classList.remove('on'));
    if (st.from === undefined) return;
    const at = clock.elapsed() - st.from;
    // A key tried while the clicks count in only sounds.
    if (at < -EARLY) return;
    const taps = (st.taps ??= []);
    taps.push({ midi: m, at });
    if (!atEnd(Q)) return;
    // With every note given a key it is over. With some left out the learner may be behind and still playing, so another key is waited for.
    const count = taps.length;
    later(() => st.taps?.length === count && endTake(Q), count >= Q.want.length ? TAKE_AFTER : 2 * Q.beat);
  }
  /** Whether the line has been played to its end: a key about when the last note is due, or after. A stray key before that doesn't end it early. */
  function atEnd(Q: StaffAsk): boolean {
    const last = (played(Q.score).at(-1)?.start ?? 0) * Q.beat * 1000;
    return (st.taps?.at(-1)?.at ?? -Infinity) >= last - Q.beat * 500;
  }
  /** Puts a line that is under way back to its start, with nothing counted: the learner went to leave, or the app went to the back. */
  function dropTake() {
    if (!st.going) return;
    quiet();
    st.going = false;
    st.taps = [];
    delete st.from;
    question();
  }
  function endTake(Q: StaffAsk) {
    if (!st.going) return;
    st.going = false;
    const due = played(Q.score).map(({ midi, start }) => ({ midi, at: start * Q.beat * 1000 }));
    st.take = markTake(due, st.taps ?? [], Q.beat * 1000);
    st.line = st.take.notes.map(({ tap }) => tap?.midi ?? null);
    grade(Q);
  }

  /** A beat of a rhythm was tapped: marked, or taken back. */
  function pickBeat(target: Element): boolean {
    const beat = target.closest('.cell101')?.getAttribute('data-b');
    if (!beat) return false;
    if (st.checked) return true;
    const marked = st.marked ?? [];
    st.marked = marked.includes(beat) ? marked.filter((one) => one !== beat) : [...marked, beat];
    question();
    return true;
  }

  /** What was played or marked for a written question, as it is saved. */
  const gaveWritten = (Q: Ask): Given | undefined =>
    Q.form === 'staff' ? { keys: [Q.time ? (st.taps ?? []).map(({ midi }) => midi) : (st.line ?? []).filter((midi) => midi !== null)] }
      : Q.form === 'beats' ? { labels: [...(st.marked ?? [])].sort((a, b) => Number(a) - Number(b)) } : undefined;
  const sameLine = (got: readonly (number | null)[], want: readonly number[]) => got.length === want.length && want.every((midi, i) => got[i] === midi);
  const sameMarks = (got: readonly string[], want: readonly string[]) => got.length === want.length && want.every((beat) => got.includes(beat));

  function tiles(Q: ShownAsk | ListenAsk | TuneAsk | WrittenAsk): string {
    // On a question that shows its keys, the letter would give the answer away, so the tiles show numbers only until Check.
    const names = Q.form !== 'shown' || st.checked;
    // A chord compared with its answers: each tile plays its chord when tapped, until the answer is checked.
    const plays = Q.form === 'listen' && Q.compare !== undefined && !st.checked;
    // Three tiles sit in one row, so none is left alone on a second. Under a place in the middle of the page, four do too on a short screen.
    return `<div class="tiles${Q.form === 'listen' ? ' tiles82' : ''}${Q.form === 'written' ? ' letters101' : Q.choices.length === 3 ? ' three' : ''}" role="group" aria-label="${plays ? 'Answers. Each plays its chord.' : 'Answers'}">${Q.choices.map((choice) => {
      const a = choice.value;
      let cls = '';
      if (st.checked) cls = a === Q.answer ? (st.ok ? ' right' : ' fix') : a === st.a ? ' wrong' : ' dim';
      else if (a === st.a) cls = ' on';
      return `<button class="tile${cls}" data-a="${esc(a)}" aria-pressed="${a === st.a}"${st.checked ? ' tabindex="-1"' : ''}>${plays ? SOUNDS : ''}<b>${esc(a)}</b>${names && choice.name ? `<small>${esc(choice.name)}</small>` : ''}</button>`;
    }).join('')}</div>`;
  }

  const stepOf = (Q: KeysAsk) => {
    const step = Q.steps[st.step];
    if (!step) throw new Error('The question has no such chord');
    return step;
  };
  const lastStep = (Q: KeysAsk) => st.step === Q.steps.length - 1;

  // What the sheet says: one line. A wrong answer starts it with the answer. In a test that is all it says, and a right one says nothing.
  function why(Q: Ask): string {
    if (test) return st.ok ? '' : `It's ${Q.form === 'keys' ? letters(stepOf(Q).want) : Q.form === 'change' ? openPlaces(Q).map((place) => Q.answer[place]).join(', ') : Q.form === 'chart' ? Q.answer.join(', ') : Q.form === 'staff' ? letters(Q.want) : Q.form === 'beats' ? Q.answer.join(', ') : Q.answer}.`;
    if (Q.form === 'staff' && isLine(Q)) {
      if (st.ok) return (st.take && timingWords(st.take)) || Q.right;
      const extra = st.take?.extras.length ?? 0;
      return lineMiss(Q.score, st.line ?? []) || `Every note was there, with ${extra === 1 ? 'one' : extra} more.`;
    }
    // The right letter in another octave. Its name alone would say the learner had been right.
    if (Q.form === 'staff' && !st.ok && letter(st.line?.[0] ?? -1) === letters(Q.want)) return `That's the other ${letters(Q.want)}. ${Q.right}`;
    if (Q.form !== 'keys') return st.ok ? Q.right : Q.wrong;
    const step = stepOf(Q);
    if (Q.steps.length === 1) return st.ok ? step.right : step.wrong;
    if (!st.ok) return step.wrong;
    if (!st.missed.length) return Q.done ?? step.right;
    const n = st.missed.length === Q.steps.length ? `all ${COUNTS[st.missed.length - 1] ?? st.missed.length}` : (COUNTS[st.missed.length - 1] ?? `${st.missed.length}`);
    return `You ${look.fix === 'none' ? 'missed' : 'fixed'} ${n}.`;
  }

  // Fixing: each marked key also carries its letter, so the sheet's letters can be matched to the keys before they are played.
  function nameDots(want: readonly number[]) {
    for (const m of want) {
      const g = find<SVGGElement>(`#kb .wk[data-m="${m}"]`);
      const d = g?.querySelector('.dot');
      if (!g || !d) continue;
      const t = doc.createElementNS('http://www.w3.org/2000/svg', 'text');
      t.setAttribute('x', d.getAttribute('cx') ?? '0');
      t.setAttribute('y', '158');
      t.textContent = letter(m);
      g.append(t);
    }
  }

  /** The tabs over the piano in a question in two keys: each key, and the chord there once it's built. */
  function tabs(Q: KeysAsk, built: boolean): string {
    const ones = Q.steps.map((step, k) => {
      const got = k < st.step || (k === st.step && built);
      const chord = got ? step.want.map((m) => `<i>${letter(m)}</i>`).join('') : '';
      return `<div class="one76${k === st.step ? ' now' : ''}${got ? ' done' : ''}"><b>${esc(step.label)} in ${esc(step.key ?? '')}</b><span>${chord}</span></div>`;
    });
    return `<div class="two76${st.step > 0 ? ' second76' : ''}" id="two76" role="img" aria-label="Chord ${st.step + 1} of 2, in ${esc(stepOf(Q).key ?? '')}"><div class="strip76"><i></i></div>${ones.join('')}</div>`;
  }

  /** Sends the letters of a chord just built up from its keys to their tab. */
  function fly(Q: KeysAsk) {
    if (still()) return;
    const played = st.fixpick ?? st.picked;
    el.querySelectorAll<HTMLElement>('#two76 .now i').forEach((slot, k) => {
      const want = stepOf(Q).want[k] ?? 0;
      const key = find(`#kb g[data-m="${played.find((m) => pc(m) === pc(want)) ?? want}"] rect`)?.getBoundingClientRect();
      if (!key) return;
      const at = slot.getBoundingClientRect();
      slot.style.setProperty('--x76', `${(key.left + key.width / 2 - at.left - at.width / 2).toFixed(1)}px`);
      slot.style.setProperty('--y76', `${(key.bottom - 24 - at.top - at.height / 2).toFixed(1)}px`);
      slot.style.setProperty('--d76', `${k * 80}ms`);
      slot.classList.add('flies76');
    });
  }

  function question() {
    const { ask: Q } = entry();
    // Found on the question as it first shows. The answer sheet lies over it, and changes nothing about its size.
    const written = Q.form === 'staff' || Q.form === 'written' || Q.form === 'beats' || Q.form === 'lines';
    if (written && !st.checked) return fitted(`question ${sitting.asked()}`, drawQuestion);
    drawQuestion();
  }
  function drawQuestion() {
    const { ask: Q } = entry();
    // material: what the question shows, under the prompt. stage: what you answer with, low.
    let material = '';
    let stage: string;
    const keys = Q.form === 'keys';
    const many = keys && Q.steps.length > 1;
    const midStep = keys && many && st.checked === true && st.ok === true && !lastStep(Q);
    const sheetUp = st.checked === true && !midStep;

    // A question in two keys is in one at a time.
    const inKey = (keys ? stepOf(Q).key : undefined) ?? Q.key;
    const twoKeys = keys && Q.steps.some((step) => step.key !== undefined);
    // The second key's tab slides over from the first's. A pick draws the screen again, and the slide goes on from there.
    const slid = st.began === undefined ? TAB_SLIDE : (clock.elapsed() - st.began) / 1000;
    const before = twoKeys && slid < TAB_SLIDE ? Q.steps[st.step - 1]?.key : undefined;
    const hues = `--hue72:${HUES[inKey ?? ''] ?? 0}${before === undefined ? '' : `;--was72:${HUES[before] ?? 0};--at76:${(-slid).toFixed(2)}s`}`;
    const turns = before === undefined ? '' : ' turns76';
    // After a chord played in another key, the label swells. A pick draws the screen again, and the swell goes on from there.
    const nudge = st.nudge === undefined ? '' : `<p class="sub slip81">${esc(st.nudge.line)}</p>`;
    const looked = st.nudge === undefined ? '' : `;--at81:${((st.nudge.at - clock.elapsed()) / 1000).toFixed(2)}s`;
    // On a question heard by ear that sets its key first, the key's label is the button that plays those chords again.
    const byEar = Q.form === 'change' || Q.form === 'listen' ? Q : undefined;
    const pill = inKey === undefined ? '' : byEar && keyPlays(byEar) ? `<button class="key72 plays82" id="key" style="${hues}" aria-label="Key of ${esc(inKey)}. Hear the chords that set the key">${SOUNDS}<span>Key of <b>${esc(inKey)}</b></span><span class="keynums82">${keyNumbers(byEar)}</span></button>` : `<span class="key72${turns}${st.nudge === undefined ? '' : ' look81'}" style="${hues}${looked}">Key of <b>${esc(inKey)}</b></span>`;
    if (keys) {
      const want = stepOf(Q).want;
      const wrong = st.checked === true && !st.ok;
      // On a wrong answer: the right keys you pressed stay butter, the wrong ones turn red, and a dot marks each key you didn't find.
      const inWant = (m: number) => want.some((w) => pc(w) === pc(m));
      // Fixing: all of the right chord is marked, to be played.
      const on = st.fixing ? [] : wrong ? st.picked.filter(inWant) : st.picked;
      const miss = wrong ? st.picked.filter((m) => !inWant(m)) : [];
      const dots = st.fixing ? want : wrong ? want.filter((w) => !st.picked.some((m) => pc(m) === pc(w))) : [];
      const chips = !many || twoKeys ? '' : `<div class="steps" role="img" aria-label="Chord ${st.step + 1} of ${Q.steps.length}">${Q.steps.map((step, k) => `<span class="${k < st.step ? 'done' : k === st.step ? 'now' : ''}${st.missed.includes(k) ? (look.fix === 'none' ? ' missed' : ' fixed') : ''}${k === st.step && st.checked && st.ok ? (midStep ? ' done pop' : ' done') : ''}">${esc(step.label)}</span>`).join('')}</div>`;
      stage = `${twoKeys ? tabs(Q, st.checked === true && st.ok === true) : chips}
        <div class="kbwrap${midStep ? ' popkeys' : ''}" id="kb">${keyboard({ w: 348, h: 180, on, miss, gap: 3, r: 7, labels: st.checked === true, dots, focus: !st.checked || st.fixing === true, label: 'Keyboard' })}</div>`;
    } else if (Q.form === 'staff') {
      const time = Q.time === true;
      const drawn = lineHTML(Q.score, { ...page(), given: st.line ?? [], at: st.at, checked: st.checked === true, take: st.take, time });
      material = `<div class="written101">${time ? countHTML(metered(Q)) : ''}${drawn}</div>`;
      stage = `<div class="kbwrap" id="kb">${keyboard({ w: 348, h: keysHigh(), gap: 3, r: 7, ...keysShown(Q), focus: !st.checked, label: 'Keyboard' })}</div>`;
    } else if (Q.form === 'written') {
      material = `<div class="written101">${lineHTML(Q.score, { ...page(), given: [], checked: st.checked === true, named: true })}</div>`;
      stage = tiles(Q);
    } else if (Q.form === 'beats') {
      ({ material, stage } = beatsHTML(Q, { ...page(), marked: st.marked ?? [], checked: st.checked === true }));
    } else if (Q.form === 'lines') {
      material = `<div class="again101">${playButton(st.checked === true)}</div>`;
      stage = linesHTML(Q, { ...page(), picked: st.a, checked: st.checked === true });
    } else if (Q.form === 'shown') {
      material = `<div class="kbwrap shown" id="kb">${keyboard({ w: 348, h: 150, gap: 3, r: 7, on: st.checked ? Q.shown : [], dots: st.checked ? [] : Q.shown, labels: st.checked === true, label: `Keyboard with ${letters(Q.shown)} marked` })}</div>`;
      stage = tiles(Q);
    } else if (Q.form === 'tune') {
      material = tuneHTML(Q);
      stage = tiles(Q);
    } else if (Q.form === 'change') {
      ({ material, stage } = changeHTML(Q));
    } else if (Q.form === 'chart') {
      ({ material, stage } = chartHTML(Q));
    } else if (Q.form === 'home') {
      ({ material, stage } = homeHTML(Q));
    } else {
      material = listenHTML(Q);
      stage = tiles(Q);
    }

    // The hint goes with Check, and leaves its room behind so the keys stay where they are.
    if (Q.hint !== undefined) stage = `<p class="sub hint12">${st.checked ? '' : esc(Q.hint)}</p>${stage}`;

    const ready = keys ? st.picked.length === stepOf(Q).want.length : Q.form === 'staff' ? Q.time === true || (st.line ?? []).every((midi) => midi !== null) : Q.form === 'beats' ? (st.marked ?? []).length > 0 : Q.form === 'change' ? slotsOf(Q).every((value) => value !== null) : Q.form === 'chart' ? chartOpen(Q).every((bar) => (st.slots?.[bar] ?? null) !== null) : st.a !== undefined;
    // The Check button answers a right chord of a change itself, and the next chord's button starts as the last one ended.
    const won = look.win !== 'none' && st.checked === true && st.ok === true && midStep;
    const from = look.win !== 'none' && st.grow === true;
    st.grow = false;
    // A right answer bounces, and the sheet comes up just after. Drawn again later, neither moves.
    const fresh = st.bounce === true;
    const bounces = fresh && sheetUp && !still();
    st.bounce = false;
    const dress = won ? ` won56 w-${look.win}` : from ? ` from56 f-${look.win}` : '';
    // A line played with the beat has nothing to check until it's over, and then it checks itself. Its button starts it, and starts it over.
    const label56 = Q.form === 'staff' && Q.time && !st.checked ? (st.going ? 'Start over' : 'Start') : 'Check';
    const inner = won || from ? `<span class="lbl56">Check</span><span class="wash56"></span>${WIN_TICK}` : label56;
    // Check is always there. It's grey until there's something to check.
    const go = `<div class="go12"><button class="pill wide${sheetUp ? ' under' : ''}${st.going ? ' ghost' : ''}${bounces ? ' stays63' : ''}${dress}" id="${sheetUp ? 'check' : 'go'}" data-h="own" ${ready && !st.checked ? '' : 'disabled'}>${inner}</button></div>`;
    // A change with a missed chord ends grey, even when its last chord is right.
    const good = st.ok === true && !(many && st.missed.length) && !st.slipped;
    const spare = test ? test.misses - 1 - misses() : 0;
    // A try that ends before its last allowed miss ended on a miss by ear, and says so.
    const left = st.out ? `${ORDINALS[misses() - 1] ?? 'last'} miss${test && misses() < test.misses ? ' by ear' : ''}` : spare === 1 ? '1 miss left' : `${spare || 'no'} misses left`;
    const head = good && st.five ? 'Five in a row' : good ? (PRAISE[sitting.asked() % PRAISE.length] ?? PRAISE[0]) : test ? `Not quite, ${left}` : st.ok ? (look.fix === 'none' ? 'Almost' : 'Got there') : st.out ? (misses() >= 3 ? 'Not quite, third miss' : `Not quite, ${ORDINALS[misses() - 1] ?? 'last'} miss by ear`) : 'Not quite';
    const waiting = st.fixing === true && !st.fixed;
    // While a wrong chord waits to be played, the sheet's line is the instruction.
    const line = waiting && keys ? `Play ${letters(stepOf(Q).want)} on the marked keys.` : why(Q);
    const flag = !options.report ? '' : `<button class="flag${st.reported ? ' sent' : ''}" id="flag" aria-label="${st.reported ? 'Reported. Thanks' : 'Report a problem with this question'}"${st.reported ? ' aria-disabled="true"' : ''}>${FLAG}${st.reported ? '<span class="sentnote">Reported</span>' : ''}</button>`;
    const five = st.five ? `<span class="five63" aria-hidden="true">${[0, 1, 2, 3, 4].map((i) => `<i style="--d:${(FIVE_AT + sound.cues.times.five.run + i * sound.cues.times.five.step + sound.latency()).toFixed(3)}s"></i>`).join('')}</span>` : '';
    const sheet = !sheetUp ? '' : `<div class="sheet12${bounces ? ' waits63' : ''} ${good ? 'right' : st.ok ? 'almost' : 'wrong'}" id="sheet"><div class="bg12"></div><div class="edge12"></div>
        <div class="shead">${good ? CHECK : ''}<b>${head}</b>${five}
          ${flag}</div>
        ${line ? `<div class="hearrow"><button class="hear24" id="hear" aria-label="Hear the answer">${playIcon(13)}</button><p class="why">${esc(line)}</p></div>` : ''}
        <button class="pill wide${waiting && look.guide !== 'none' ? ' off56' : ''}" id="go"${!waiting ? '' : look.guide === 'none' ? ' disabled' : ' aria-disabled="true"'}>${test && st.out ? 'See result' : 'Continue'}</button></div>`;

    // The screen is redrawn on every pick, so keep keyboard focus on the same tile or key. Stop draws it again too, so the play button keeps it as well.
    const active = doc.activeElement;
    const had = active instanceof Element && el.contains(active) ? { a: active.getAttribute('data-a'), m: active.getAttribute('data-m'), s: active.getAttribute('data-s'), again: active.id === 'again' } : { a: null, m: null, s: null, again: false };
    // A missed question that comes back at the end has had a page to say so.
    const review = Q.review && !entry().back ? `<span class="review70">${AGAIN}Review</span>` : '';
    const label = [pill, review].filter(Boolean).join(' ');
    paint(`${label ? `<p class="over71" id="over">${label}</p>` : ''}<h1 class="prompt"${label ? ' aria-describedby="over"' : ''}>${esc(Q.text)}</h1>${nudge}${material}<div class="stage${bounces ? ' bounce63' : ''}${turns}" id="stage"${twoKeys ? ` style="${hues}"` : ''}>${stage}</div>${go}${sheet}`);
    const back = had.again ? find('#again') : had.s !== null ? find(`[data-s="${had.s}"]${had.a === null ? '' : `[data-a="${had.a}"]`}`) : had.a !== null ? find(`[data-a="${had.a}"]`) : had.m !== null ? find(`#kb g[data-m="${had.m}"]`) : null;
    if (back && back.getAttribute('tabindex') !== '-1') back.focus({ preventScroll: true });
    if (Q.form === 'tune') lightStop();
    if (fresh && twoKeys && st.ok) fly(Q);
    if (sheetUp) lift();
    if (waiting && keys) {
      nameDots(stepOf(Q).want);
      armGuide(Q);
    }
    // The sheet is announced through the page's one live region.
    if (sheetUp) {
      live.say(`${head}. ${keys && !st.ok ? `You pressed ${letters(st.picked)}. ` : ''}${line}`.trim());
      shownAt = clock.elapsed();
    }
    wire(Q, midStep);
  }

  /** The answers' own space above them, in px: the stage's top padding. */
  const SPACE = 24;
  /** True on a screen at most 600 px tall, where the sheet is shorter. The stylesheet has the same number. */
  const shortScreen = () => (doc.defaultView?.matchMedia('(max-height: 600px)').matches ?? false);

  // The answers slide up by the part of the sheet that sits above the Check button, and 12 px
  // more, never past the material above them that is still showing. The sheet rises at the same time.
  // Tiles that can't rise clear of it fade out.
  function lift() {
    const stageEl = must('#stage');
    const sheetEl = must('#sheet');
    const goEl = must('.go12');
    const above = stageEl.previousElementSibling;
    if (!(above instanceof HTMLElement)) return;
    // Measured once the fonts are in, since a line set in a fallback font has another height.
    void doc.fonts.ready.then(() => {
      if (ctx.signal.aborted || !stageEl.isConnected) return;
      // A hint is gone by now, so the answers can move into the room it left.
      const hint = stageEl.querySelector<HTMLElement>('.hint12')?.offsetHeight ?? 0;
      // A short screen has a shorter sheet, and the answers also move up through their own space above. That leaves the sheet's 12 px over the keys.
      const spare = shortScreen() ? SPACE : 0;
      // A play button that went as the sheet came is the last thing above them, and leaves them its room.
      const gone = above.lastElementChild instanceof HTMLElement && above.lastElementChild.matches('.play82.gone82') ? above.lastElementChild : null;
      // On a short screen the key's label sits beside a tune's button, and that row is still in use.
      const row = gone?.getBoundingClientRect();
      const beside = find('.over71')?.getBoundingClientRect();
      const shared = row !== undefined && beside !== undefined && beside.height > 0 && beside.top < row.bottom && beside.bottom > row.top;
      const freed = gone && !shared ? gone.offsetHeight + (parseFloat(getComputedStyle(gone).marginTop) || 0) : 0;
      const room = stageEl.offsetTop + hint - (above.offsetTop + above.offsetHeight) - 16 + spare + freed;
      const over = Math.round(goEl.getBoundingClientRect().top - sheetEl.getBoundingClientRect().top);
      const by = Math.max(0, Math.min(over + 12, room));
      // Answer tiles with no room to come clear would be left half under the sheet. They go, and the places or the sheet's line still give the answer.
      const tilesEl = stageEl.querySelector('.tiles');
      twoFrames(() => {
        if (!stageEl.isConnected) return;
        stageEl.style.transform = `translateY(-${by}px)`;
        tilesEl?.classList.toggle('sunk87', by < over);
      });
    });
  }

  /** On to the next chord. */
  function onStep() {
    st = nextStep();
    question();
    const { ask } = entry();
    const key = ask.form === 'keys' ? stepOf(ask).key : undefined;
    if (key !== undefined) live.say(`Now in the key of ${key}.`);
  }

  // The next chord of a change. A report and its draft belong to the whole question.
  const nextStep = (): State => ({
    picked: [], step: st.step + 1, began: clock.elapsed(), missed: st.missed, grow: st.checked === true && st.ok === true,
    ...(st.reported === undefined ? {} : { reported: st.reported }), ...(st.draft === undefined ? {} : { draft: st.draft }),
    ...(st.slipped === undefined ? {} : { slipped: st.slipped }), ...(st.scored === undefined ? {} : { scored: st.scored }),
    ...(st.nudged === undefined ? {} : { nudged: st.nudged }),
  });

  // What the play button on the sheet plays: your keys when right (as you voiced them), the right answer when wrong.
  function answer(Q: Ask): readonly number[] {
    if (Q.form === 'shown') return Q.shown;
    // A heard change plays whole, from its own button.
    if (Q.form === 'change' || Q.form === 'chart' || Q.form === 'home' || Q.form === 'staff' || Q.form === 'written' || Q.form === 'beats' || Q.form === 'lines') return [];
    // A chord heard in a spacing of its own plays again as it was heard.
    if (Q.form === 'listen') return Q.voiced ?? Q.target;
    if (Q.form === 'tune') return Q.target;
    return st.ok && !st.fixing ? ascending(st.picked) : stepOf(Q).want;
  }

  // The one place a question counts as right or missed. The bar follows it: a right answer
  // pushes, and a miss leaves it alone.
  function score(ok: boolean) {
    const { ask } = entry();
    const named = ask.form === 'change' ? openPlaces(ask).map((place) => st.slots?.[place] ?? '') : ask.form === 'chart' ? chartOpen(ask).map((bar) => st.slots?.[bar] ?? '') : [];
    const [label = st.a] = named;
    const given: Given | undefined = gaveWritten(ask) ?? (ask.form === 'keys' ? { keys: gave } : named.length > 1 ? { labels: named } : label === undefined ? undefined : { label });
    if (!tryProgress(() => options.onAnswer?.(ask, ok, { ...(given ? { given } : {}), ms: Math.round(clock.elapsed() - askedAt) }))) return;
    sitting.answer(ok);
    inRow = ok ? inRow + 1 : 0;
    // Once a lesson, and never on its last question, which has the bar's own ending. A test says nothing that isn't the verdict.
    if (inRow === FIVE && !fived && !test && sitting.rights() < sitting.total) {
      fived = true;
      st.five = true;
      sound.cues.five(FIVE_AT);
      haptics.play('five');
    }
    if (!ok) st.out = exam?.over() === 'failed';
    if (test) {
      bar.missed(misses());
      if (!st.out) (ok ? bar.push : bar.slide)(sitting.results().length);
    } else if (ok) bar.push(sitting.rights());
    if (!ok) return;
    // The push that fills a lesson's bar rings, right after the cue for the answer.
    if (!checkpoint && (test ? sitting.results().length : sitting.rights()) === sitting.total) sound.cues.barFull(0.03);
  }

  function grade(Q: Ask) {
    // A chord or note that is right for the key the learner was just in isn't marked, once a
    // question. The key's label is pointed out, the keys clear, and nothing is scored. Only
    // that key counts: the same notes are often another chord of this key, and then the miss
    // is a wrong number. A checkpoint and a test mark it.
    const slip = Q.form === 'keys' && !exam && !st.nudged ? stepOf(Q).slips?.find((other) => other.key === lastKey && sameSet(st.picked, other.want)) : undefined;
    if (slip) {
      const typing = doc.activeElement instanceof Element && el.contains(doc.activeElement);
      st.nudged = true;
      st.nudge = { line: slip.line, at: clock.elapsed() };
      st.picked = [];
      sound.hush();
      question();
      // Check is off again, so a learner on a keyboard is put back on the keys.
      if (typing) find('#kb [tabindex="0"]')?.focus({ preventScroll: true });
      live.say(slip.line);
      return;
    }
    delete st.nudge;
    // The first check of each chord is what the learner gave. A fix played after a miss is not.
    if (Q.form === 'keys' && gave.length === st.step) gave = [...gave, [...st.picked]];
    if (Q.form === 'keys') lastKey = stepOf(Q).key ?? Q.key ?? lastKey;
    else lastKey = Q.key ?? lastKey;
    st.checked = true;
    st.ok = Q.form === 'staff' ? sameLine(Q.time ? (st.taps ?? []).map(({ midi }) => midi) : st.line ?? [], Q.want) : Q.form === 'beats' ? sameMarks(st.marked ?? [], Q.answer) : Q.form === 'keys' ? sameSet(st.picked, stepOf(Q).want) : Q.form === 'change' ? Q.answer.every((want, place) => st.slots?.[place] === want) : Q.form === 'chart' ? chartOpen(Q).every((bar) => st.slots?.[bar] === chartWant(Q, bar)) : Q.form === 'home' ? st.a !== undefined : st.a === Q.answer;
    st.bounce = st.ok;
    stopTimers();
    cueAt = -1;
    playing = false;
    litStop = -1;
    // Check damps whatever the piano is still ringing and gives the verdict alone. The cue
    // judges what you just checked, so each right chord of a change gets one too.
    sound.hush();
    if (st.ok) sound.cues.right(0.03);
    else sound.cues.wrong(0.03);
    haptics.play(st.ok ? 'checkRight' : 'checkWrong');
    const many = Q.form === 'keys' && Q.steps.length > 1;
    const chordAsk = Q.form === 'keys' && stepOf(Q).want.length > 1;
    if (!st.ok) {
      st.slipped = true;
      if (many && !st.missed.includes(st.step)) st.missed.push(st.step);
    }
    // A chord that needed a fix still counts as missed. A checkpoint or a test counts a missed
    // chord of a change there and then, since it may be the miss that ends the try.
    const atEnd = Q.form !== 'keys' || lastStep(Q);
    if (!st.scored && (atEnd || (exam && !st.ok))) {
      st.scored = true;
      score(many ? !st.missed.length && st.ok : st.ok && !st.slipped);
    }
    // The miss that ends a try leaves nothing to play.
    if (!st.ok && chordAsk && look.fix !== 'none' && !st.out) {
      st.fixing = true;
      st.fixpick = [];
    }
    const mid = Q.form === 'keys' && many && st.ok && !lastStep(Q);
    question();
    // A right chord in the middle of the change moves on by itself.
    if (mid) later(onStep, BETWEEN);
  }

  // ---- The guide. A thin ring leaves each waiting key's dot and fades, and the dot swells a little with it.
  function ripple(midis: readonly number[], times: number) {
    for (const m of midis) {
      const g = find<SVGGElement>(`#kb g[data-m="${m}"]`);
      const d = g?.querySelector('.dot');
      if (!g || !d) continue;
      g.querySelector('.ripple56')?.remove();
      const r = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
      r.setAttribute('class', 'ripple56');
      for (const a of ['cx', 'cy', 'r']) r.setAttribute(a, d.getAttribute(a) ?? '0');
      g.classList.remove('beat56');
      void g.getBoundingClientRect();
      g.style.setProperty('--n', `${times}`);
      g.classList.add('beat56');
      g.append(r);
    }
  }
  function armGuide(Q: KeysAsk, now = false) {
    stopGuide();
    if (look.guide === 'none' || !st.fixing || st.fixed) return;
    const left = () => ascending(stepOf(Q).want.filter((m) => !(st.fixpick ?? []).includes(m)));
    const kb = must('#kb');
    kb.classList.add('fix56');
    const mark = () => left().forEach((m) => kb.querySelector(`g[data-m="${m}"]`)?.classList.add('target56'));
    const idle = () => {
      guideT = clock.after(GUIDE_AGAIN, () => {
        if (!st.fixing || st.fixed) return;
        ripple(left(), 1);
        idle();
      });
    };
    // First the wrong keys show alone, so the eye isn't pulled two ways. Then they give way.
    if (!st.guided) {
      guideT = clock.after(now ? 0 : GUIDE_FIRST, () => {
        st.guided = true;
        kb.querySelectorAll('.miss').forEach((g) => g.classList.remove('miss'));
        mark();
        ripple(left(), 2);
        idle();
        // The ripples that arrive by themselves are felt. The ones that repeat while the learner thinks are not.
        if (!now) haptics.play('guide');
      });
      return;
    }
    mark();
    if (now) ripple(left(), 1);
    idle();
  }

  /** The one of three lines that is asked about. The dot goes along it once the answer is out. */
  const playPicked = (Q: LinesAsk) => {
    const score = Q.scores[Q.plays];
    if (score) playScore(score, Q.beat, false);
  };

  /** Plays what a question is heard by. */
  function replay(Q: Ask) {
    // A tune's button is a stop while it plays.
    if (Q.form === 'tune' && playing) {
      quiet();
      return question();
    }
    if (Q.form === 'tune') return hum(Q);
    if (Q.form === 'home') {
      if (!playing) return playHome(Q, st.a);
      quiet();
      return question();
    }
    if (Q.form !== 'listen' && Q.form !== 'change' && Q.form !== 'lines') return;
    // The button is a stop while it plays.
    if (playing) {
      quiet();
      return question();
    }
    if (Q.form === 'lines') return playPicked(Q);
    // A tap before the first hearing still sets the key first. So does every tap where the key has no label to play it from.
    const key = st.keyed && keyPlays(Q) ? undefined : 'first';
    if (Q.form === 'listen') listen(Q, key);
    else playChange(Q, key);
  }

  /** The X. Once a question is answered there is something to lose, so a sheet asks first. */
  function close(onQuestion: boolean) {
    const answered = sitting.results().length;
    if (leaving || !options.onClose) return;
    if (answered === 0 || exam?.over()) return options.onClose();
    const left = sitting.total - (exam ? answered : sitting.rights());
    // Every question is right, so the lesson is done, and the X goes on as Continue does.
    if (left === 0) return next();
    endSlide(el);
    // The sheet stops what plays. A question closed before it was heard is heard after it.
    const asking = onQuestion && !st.checked;
    const unheard = asking && clock.elapsed() - askedAt < HEARD * 1000;
    if (st.going) dropTake();
    else if (playing) {
      quiet();
      question();
    } else if (asking) quiet();
    else {
      // The chord a finished repair is about to play stays silent too.
      stopStrum();
      sound.hush();
    }
    leaving = leaveSheet(el, clock, {
      what: test ? 'test' : checkpoint ? 'checkpoint' : 'lesson',
      left,
      far: `${answered} of ${sitting.total} answered.`,
      lands: () => haptics.play('noteLands'),
      stay: () => {
        leaving = null;
        find('#close')?.focus({ preventScroll: true });
        if (unheard) arrive(entry().ask);
      },
      leave: options.onClose,
    });
  }

  function wire(Q: Ask, midStep: boolean) {
    const keysOpen = Q.form === 'keys' && !st.checked;
    const fixing = Q.form === 'keys' && st.fixing === true && !st.fixed;
    handlers = {
      click: (event, target) => {
        if (target.closest('.report20')) return;
        if (target.closest('#close')) return close(true);
        if (target.closest('#again')) return replay(Q);
        if (Q.form === 'change' && pickChange(Q, target)) return;
        if (Q.form === 'chart' && pickChart(Q, target)) return;
        if (Q.form === 'home' && pickHome(Q, target)) return;
        if (Q.form === 'beats' && pickBeat(target)) return;
        if (Q.form === 'staff' && target.closest('#kb [data-m], .nhit')) {
          const m = Number(target.closest('#kb [data-m]')?.getAttribute('data-m'));
          // While a line is under way its keys answer as they go down. A click with no finger behind it is a keyboard's.
          if (st.going) return event.detail === 0 && target.closest('#kb') ? tapTake(Q, m) : undefined;
          if (Q.time || st.checked) return target.closest('#kb') ? note(m) : undefined;
          return void pickLine(Q, target);
        }
        if (Q.form === 'listen' && target.closest('#key')) return listen(Q, 'alone');
        const key = target.closest('#kb [data-m]');
        if (key && Q.form === 'keys') {
          const m = Number(key.getAttribute('data-m'));
          if (keysOpen) return pick(Q, m);
          if (fixing) return fix(Q, m);
          // With the sheet up the keys still play, for trying the answer out. Not in the moment
          // between two chords of a change, where a tap would sound over the cue and be lost.
          if (!midStep) note(m);
          return;
        }
        const tile = target.closest('.tile');
        if (tile) {
          if (st.checked) return;
          st.a = tile.getAttribute('data-a') ?? '';
          // A compared chord's tile plays its own chord, in place of whatever was sounding.
          const own = Q.form === 'listen' ? Q.compare?.[Q.choices.findIndex((choice) => choice.value === st.a)] : undefined;
          if (own) {
            quiet();
            chord(own);
          }
          return question();
        }
        if (target.closest('#flag')) {
          if (!st.reported) report(Q);
          return;
        }
        if (target.closest('#hear')) {
          if (Q.form === 'change') return playChange(Q);
          if (Q.form === 'home') return playHome(Q, st.a ?? Q.answer);
          if (Q.form === 'staff' || Q.form === 'written' || Q.form === 'beats') return playScore(Q.score, Q.form === 'written' ? 1 : Q.beat, true);
          if (Q.form === 'lines') return playPicked(Q);
          // A chart that was read gives the chord asked about. One that was moved plays in its new key.
          if (Q.form === 'chart') return Q.asked === undefined ? playChart(Q, Q.moved ?? Q.chords) : playChart(Q, [Q.chords[Q.asked] ?? []], Q.asked);
          // What a play button or the key's label started stops whole, so the rest of it can't sound over the answer.
          if (Q.form === 'listen' || Q.form === 'tune') {
            quiet();
            el.querySelectorAll('[data-c].on, .tune47 .lit, .sung86 .lit86').forEach((lit) => lit.classList.remove('on', 'lit', 'lit86'));
            find('#again')?.classList.remove('playing');
            if (Q.form === 'tune') find('#again')?.setAttribute('aria-label', 'Play again');
            if (Q.form === 'listen') markPlaying(Q);
          } else sound.hush();
          // With fixing on, the last sheet of a change plays every chord, in order.
          if (Q.form === 'keys' && Q.steps.length > 1 && look.fix !== 'none' && st.ok && lastStep(Q)) return Q.steps.forEach((step, k) => chord(step.want, 0.03 + k * 0.8, 0.78));
          const ms = answer(Q);
          const [only] = ms;
          if (ms.length === 1 && only !== undefined) note(only, 0.03);
          else chord(ms, 0.03);
          return;
        }
        if (target.closest('#go')) return go(Q, event, midStep);
      },
    };
    if (fixing) {
      const first = find(`#kb g[data-m="${stepOf(Q).want[0]}"]`);
      const active = doc.activeElement;
      if (first && !(active instanceof Element && active.id === 'hear')) first.focus({ preventScroll: true });
    } else if (st.checked && !midStep) find('#go')?.focus({ preventScroll: true });
  }

  function pick(Q: KeysAsk, m: number) {
    note(m);
    const need = stepOf(Q).want.length;
    const had = st.picked.length;
    const before = st.picked;
    // One key answers a find question, so a new tap moves the pick. A chord's keys toggle.
    st.picked = need === 1 ? [m] : st.picked.includes(m) ? st.picked.filter((x) => x !== m) : had < need ? [...st.picked, m] : st.picked;
    // A tap that changes the chord cancels its pending playback. A fourth key doesn't.
    if (st.picked !== before) stopStrum();
    // The key that completes a chord is followed by the chord, whole, so you hear what you built.
    if (need > 1 && st.picked.length === need && had < need) {
      const ms = ascending(st.picked);
      strum = clock.after(STRUM_AFTER, () => {
        chord(ms, 0, undefined, 0.15);
        haptics.play('chord');
      });
    }
    question();
  }

  // Fixing a wrong chord: each marked key lights as it's played. Other keys only sound.
  function fix(Q: KeysAsk, m: number) {
    note(m);
    const step = stepOf(Q);
    const want = step.want;
    const fixpick = st.fixpick ?? (st.fixpick = []);
    if (st.fixed || !want.includes(m) || fixpick.includes(m)) return;
    fixpick.push(m);
    const kb = must('#kb');
    const focused = kb.contains(doc.activeElement);
    kb.querySelector('svg')?.remove();
    kb.insertAdjacentHTML('beforeend', keyboard({ w: 348, h: 180, on: fixpick, gap: 3, r: 7, labels: true, dots: want.filter((w) => !fixpick.includes(w)), focus: true, label: 'Keyboard' }));
    nameDots(want);
    armGuide(Q);
    if (focused) kb.querySelector<SVGGElement>(`g[data-m="${m}"]`)?.focus({ preventScroll: true });
    if (fixpick.length < want.length) return;
    st.fixed = true;
    stopStrum();
    strum = clock.after(STRUM_AFTER, () => {
      chord(ascending(want), 0, undefined, 0.15);
      haptics.play('fixed');
    });
    stopGuide();
    const goEl = must<HTMLButtonElement>('#go');
    goEl.disabled = false;
    goEl.removeAttribute('aria-disabled');
    goEl.classList.remove('off56');
    find('.steps .now')?.classList.add('done', 'pop');
    const both = find('#two76');
    if (both) {
      both.outerHTML = tabs(Q, true);
      fly(Q);
    }
    // Played right, the sheet stops saying wrong: grey, "Got there", and what the chord is.
    const now = step.key === undefined ? `${letters(want)} is the ${step.label} chord.` : step.right;
    const sheetEl = must('#sheet');
    sheetEl.classList.replace('wrong', 'almost');
    // The full-bleed sheet's strip is swapped for a new one, since iOS reads its color only
    // when a fixed element comes or goes. src/app.css has the rule.
    const strip = find('#sheet > .edge12');
    strip?.replaceWith(strip.cloneNode());
    must('#sheet .shead b').textContent = 'Got there';
    must('#sheet .why').textContent = now;
    live.say(`Got there. ${now}`);
  }

  function go(Q: Ask, event: MouseEvent, midStep: boolean) {
    if (midStep) return;
    // The grey Continue of a waiting chord answers a tap by pointing at the keys.
    if (Q.form === 'keys' && st.fixing && !st.fixed) {
      haptics.play('nudge');
      return armGuide(Q, true);
    }
    if (st.checked && clock.elapsed() - shownAt < DOUBLE_TAP) return;
    // From the keyboard, focus goes to the next question's prompt instead of the page.
    if (st.checked && event.detail === 0) focusPrompt = true;
    stopStrum();
    if (!st.checked) return Q.form === 'staff' && Q.time ? startTake(Q) : grade(Q);
    stopTimers();
    // Moving on inside the change stops the last chord's answer, which would ring over the next. In a test the first chord missed ends the change.
    if (Q.form === 'keys' && !lastStep(Q) && !st.out && !(test && !st.ok)) {
      sound.hush();
      return onStep();
    }
    next();
  }

  // Report: a box over the question. Send stays grey until something is written, and
  // Cancel, Escape or a tap outside closes it and keeps the draft for this question. So does
  // a report that didn't go: the box stays, says so, and Send tries again.
  function report(Q: Ask) {
    const rest = [...el.children].filter((child): child is HTMLElement => child instanceof HTMLElement);
    const box = doc.createElement('div');
    box.className = 'report20';
    box.innerHTML = `<div class="rcard" role="dialog" aria-modal="true" aria-labelledby="rtitle" aria-describedby="rq">
        <h2 id="rtitle">Report this question</h2>
        <p class="rq" id="rq"></p>
        <textarea id="rtext" rows="3" maxlength="500" placeholder="What's wrong with it?" aria-label="What's wrong with it?"></textarea>
        <p class="said79 bad" id="rsaid" hidden></p>
        <div class="rrow"><button class="pill ghost" id="rcancel">Cancel</button><button class="pill" id="rsend" disabled>Send</button></div></div>`;
    // The box covers the prompt, so it names the question itself.
    const named = box.querySelector('.rq');
    if (named) named.textContent = Q.text;
    el.append(box);
    rest.forEach((child) => (child.inert = true));
    const text = must<HTMLTextAreaElement>('#rtext');
    const send = must<HTMLButtonElement>('#rsend');
    const cancel = must<HTMLButtonElement>('#rcancel');
    text.value = st.draft ?? '';
    let sending = false;
    // The box grows with what's written, up to six lines, so no line shows cut in half.
    const sync = () => {
      st.draft = text.value.trim() ? text.value : '';
      send.disabled = !st.draft || sending;
      // While it is on its way what was written can't change, and the box waits to hear, so no report goes twice.
      text.readOnly = sending;
      cancel.disabled = sending;
      text.style.height = 'auto';
      text.style.height = `${Math.min(text.scrollHeight, 6 * 22 + 24)}px`;
    };
    sync();
    text.addEventListener('input', sync);
    const close = (sent: boolean) => {
      if (sending) return;
      box.remove();
      rest.forEach((child) => (child.inert = false));
      const flag = find('#flag');
      if (sent && flag) {
        st.reported = true;
        flag.classList.add('sent');
        flag.setAttribute('aria-disabled', 'true');
        flag.setAttribute('aria-label', 'Reported. Thanks');
        flag.innerHTML = `${FLAG}<span class="sentnote">Reported</span>`;
        live.say('Report sent. Thanks.');
      }
      // Focus goes back to the flag either way. On Continue, a held Enter would press it.
      flag?.focus({ preventScroll: true });
    };
    const said = must('#rsaid');
    const post = async () => {
      if (sending) return;
      const going = options.report?.(Q, st.draft ?? '');
      if (!going) return close(true);
      sending = true;
      said.hidden = true;
      send.textContent = 'Sending';
      sync();
      const went = await going;
      if (ctx.signal.aborted) return;
      sending = false;
      if (went) return close(true);
      send.textContent = 'Send';
      sync();
      said.textContent = "Couldn't send it. Check your connection, then try again.";
      said.hidden = false;
      live.say(said.textContent, 'assertive');
      send.focus({ preventScroll: true });
    };
    // Escape closes it wherever focus is in the box.
    box.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      close(false);
    });
    // A tap outside closes it, but not a drag that began in the text and ended outside.
    let downOn: EventTarget | null = null;
    box.addEventListener('pointerdown', (event) => (downOn = event.target));
    box.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('#rcancel')) return close(false);
      if (target?.closest('#rsend')) return void post();
      if (event.target === box && downOn === box) close(false);
    });
    text.focus({ preventScroll: true });
    // On a short window scrolled down to the sheet, bring the box into view.
    box.firstElementChild?.scrollIntoView({ block: 'nearest' });
  }

  function render() {
    quiet();
    const { ask: Q } = entry();
    st = { picked: [], step: 0, missed: [] };
    if (Q.form === 'change') {
      st.slots = [...Q.shown];
      st.at = Q.shown.indexOf(null);
    }
    if (Q.form === 'chart') {
      st.slots = Q.bars.map(() => null);
      const [first] = chartOpen(Q);
      if (first !== undefined) st.at = first;
    }
    if (Q.form === 'staff') {
      st.line = Q.want.map(() => null);
      st.at = 0;
    }
    askedAt = clock.elapsed();
    gave = [];
    if (!started) {
      started = true;
      if (!tryProgress(() => options.onStart?.())) return;
    }
    question();
    if (focusPrompt) {
      focusPrompt = false;
      const h = find('h1');
      if (h) {
        h.tabIndex = -1;
        h.focus({ preventScroll: true });
      }
    }
    arrive(Q);
  }

  /** What a question plays by itself, a moment after it shows. */
  function arrive(Q: Ask) {
    if (Q.form === 'tune' || Q.form === 'lines') later(() => replay(Q), HEARD);
    if (Q.form === 'listen') later(() => listen(Q, 'first'), HEARD);
    if (Q.form === 'change') later(() => playChange(Q, 'first'), HEARD);
    if (Q.form === 'chart') later(() => playChart(Q), HEARD);
    if (Q.form === 'home') {
      later(() => playHome(Q), HEARD);
    }
    // What the question shows is also heard, as the question arrives.
    if (Q.form === 'shown') later(() => {
      const [only] = Q.shown;
      if (Q.shown.length === 1 && only !== undefined) note(only);
      else chord(Q.shown);
    }, HEARD);
  }

  // ---- The review page. It shows once, when the questions are done and before the first
  // missed one comes back, so a question missed again comes back with no second page. Each
  // card lands with a light tap and no sound. `arriving` is false for a run picked back up
  // here, which finds the cards laid down already.
  function review(arriving: boolean) {
    quiet();
    const missed = sitting.waiting();
    const counting = arriving && !still();
    paint(reviewHTML(missed, counting, esc));
    shownAt = clock.elapsed();
    handlers = {
      click: (event, target) => {
        if (target.closest('#close')) return close(false);
        // Pressed during the count, Continue stops it: `render` drops every timer.
        if (!target.closest('#go') || (arriving && clock.elapsed() - shownAt < DOUBLE_TAP)) return;
        focusPrompt = event.detail === 0;
        slideOn(el, clock, render);
      },
    };
    must('h1').focus({ preventScroll: true });
    live.say(reviewSaid(missed.length));
    if (!counting) return;
    const { lands, over } = countTimes(missed.length);
    lands.forEach((ms, j) => later(() => {
      find(`.card60b[data-card="${j}"]`)?.classList.add('in60b');
      haptics.tap('light');
    }, ms / 1000));
    later(() => find('.body60b')?.classList.remove('wait60b'), over / 1000);
  }

  function next() {
    const after = sitting.next();
    const place = exam?.over() ? 'end' : after;
    if (place === 'end') return show(place, true);
    // What was asked for is on the screen at once, and slides in.
    slideOn(el, clock, () => show(place, true));
  }

  function show(place: Place, arriving: boolean) {
    if (place === 'question') return render();
    if (place === 'review') return review(arriving);
    quiet();
    const results = sitting.results();
    tryProgress(() => options.onDone({ right: results.filter(Boolean).length, total: sitting.total, results }));
  }

  function begin() {
    show(sitting.place(), false);
  }

  el.classList.add('lift');
  if (options.teach && !started && !options.resume?.size) teach(options.teach);
  else begin();
}
