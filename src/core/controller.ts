/**
 * The contract every screen follows. A screen is a module that exports `mount`.
 * CONTRACTS.md says what a controller may and may not do.
 */
import type { Account } from './account';
import type { LocalDate } from './day';
import type { Store } from './storage';

/** Tears a screen down. Safe to call twice. After it returns, nothing the screen started may run. */
export type Dispose = () => void;

/** Stops one timer, frame, or subscription. Safe to call twice, and after the thing has fired. */
export type Cancel = () => void;

/**
 * A place in the app, as data. A screen never builds or reads an address; the router
 * turns a route into one and back. Params are text so any route survives a reload.
 */
export interface Route {
  readonly name: string;
  readonly params?: Readonly<Record<string, string>>;
}

export interface Navigation<Any extends Route = Route> {
  /** Shows another screen. `replace` skips it on Back. `afterErase` completes a committed erase even after this screen leaves. */
  go(to: Any, options?: { readonly replace?: boolean; readonly afterErase?: boolean }): void;
  /**
   * Goes to the screen before this one, or to the app's first screen when there is none.
   * Handed a route, it goes back to the nearest screen under this one that is that route, so
   * the screens between are under it no more and Back from there never opens them. With no
   * such screen under this one, the route takes the place of this screen and of the screens
   * of the same name right under it, as Settings is under one of its own pages.
   */
  back(to?: Any): void;
  /** The address for a route, for the `href` of a real link. Treat it as opaque. */
  href(to: Any): string;
}

/** The only clock and the only timers a screen uses, so a test can drive time by hand. */
export interface Clock {
  /** The device clock, epoch milliseconds. A learner can set it back. For the date, use `ctx.store.today()`. */
  now(): number;
  /** Milliseconds on a steady clock that never jumps. For measuring spans. */
  elapsed(): number;
  /** Runs `run` once after `ms`. In place of `setTimeout`. */
  after(ms: number, run: () => void): Cancel;
  /** Runs `run` every `ms`. In place of `setInterval`. */
  every(ms: number, run: () => void): Cancel;
  /** Runs `run` before the next paint, with `elapsed()` at that frame. In place of `requestAnimationFrame`. */
  frame(run: (elapsed: number) => void): Cancel;
}

/** How a piano note is let go. `at` is how far through its length the key comes up, and `release` is the time constant of the fade after it, in seconds. */
export interface NoteRelease {
  readonly release: number;
  readonly at: number;
}

export interface NoteOptions {
  /** Seconds from now, or from `from`. Left out, the note starts at once. */
  readonly when?: number;
  /** How long the note lasts, in seconds, before its release. Left out, 1.4. */
  readonly length?: number;
  /** How loud, where a single lesson note is 0.22. */
  readonly level?: number;
  /** `fade`, the one a note gets unless it asks, is the release picked for lessons and for keys the learner taps: let go three tenths of the way through, then a slow fall. `ring` holds the key for most of the length, for a tune played on a card. */
  readonly shape?: 'ring' | 'fade' | NoteRelease;
  /** For a key struck on a real piano: starts past the quiet at the front of the sample, so it sounds sooner. */
  readonly struck?: boolean;
  /** An audio clock time to count `when` from, so a passage scheduled note by note keeps one clock. */
  readonly from?: number;
}

/** When the parts of the longer cues fall, in seconds from the cue's start. A screen times its motion to these. */
export interface CueTimes {
  readonly card: { readonly run: number; readonly land: number };
  readonly chip: { readonly whoosh: number; readonly land: number };
  readonly fill: { readonly whoosh: number; readonly flag: number };
  readonly streak: { readonly taps: readonly number[]; readonly land: number; readonly today: number };
  readonly week: { readonly from: number; readonly step: number };
  readonly headStart: { readonly step: number };
  readonly five: { readonly run: number; readonly step: number };
  readonly barFull: { readonly run: number; readonly step: number };
  readonly reveal: { readonly build: number; readonly hit: number; readonly glints: number };
  /** For nine stops. `lanternTimes` has them for another number. */
  readonly lanterns: { readonly stops: readonly number[]; readonly bursts: readonly number[]; readonly land: number; readonly shrink: number; readonly end: number; readonly settled: number };
}

/** What a day of the streak page's week sounds like: a note, a soft knock, or nothing. */
export type WeekDay = 'played' | 'freeze' | 'silent';

/**
 * The cues: every sound that is not a lesson note. Each takes `at`, seconds from now, and
 * plays through the cue output, under the piano. Picking an answer is silent on purpose.
 */
export interface Cues {
  /** A right answer. */
  right(at?: number): void;
  /** A wrong answer. */
  wrong(at?: number): void;
  /** The fill running to the next stop. `note` is that stop's own note: the cue plays it on the piano and ends on it an octave up. `flag` is when the flag lands, if that isn't the usual time. With `inks` false no stop was finished, and the piano is left out. */
  fill(note: number, at?: number, flag?: number, inks?: boolean): void;
  /** A card turning over to show its tune. With `leap`, the name picked for it leaps into it first, and gets there that many seconds after `at`. */
  card(at?: number, leap?: number): void;
  /** A tune dropping into its songbook slot. */
  slot(at?: number): void;
  /** The streak chip lighting. */
  chip(at?: number): void;
  /** The streak's head start after the first visit: a note for each of the two keys that light. */
  headStart(at?: number): void;
  /** Five right answers in a row, after the right-answer cue. */
  five(at?: number): void;
  /** The stats page: C, G, and the C above, one on each hit as the XP adds up. `at` is when each rings, and a time that is not a number leaves its note out. */
  stats(at: readonly [number, number, number]): void;
  /** The streak page's build, chord, and bass. */
  streak(at?: number): void;
  /** A week of the streak page played as a run up the scale, Monday on C. `days` is the week's seven days, and a day that is neither sounds nothing. */
  week(days: readonly WeekDay[], at?: number): void;
  /** The test bar filling, after the right-answer cue. */
  barFull(at?: number): void;
  /** The mastered card's reveal: the build and the hit. */
  reveal(at?: number): void;
  /** The climb after a failed checkpoint: one note up the scale at each time in `steps`, then a wood tap at `sign`. */
  climb(steps: readonly number[], sign: number, at?: number): void;
  /** A passed checkpoint: its ridge's stops lighting, nine of them unless `count` says, the fireworks, and the page closing in on the card. `still` is for a learner who asked for less motion: only the big fireworks, soon. */
  lanterns(at?: number, still?: boolean, count?: number): void;
  /** A card asking its question: two soft notes that don't settle. */
  question(at?: number): void;
  readonly times: CueTimes;
}

/**
 * Sound. The object in `ctx` belongs to one mounted screen: `hush` stops what this screen
 * queued and nothing else. A sound that can't be heard within 400 ms is dropped, not
 * kept for later.
 */
export interface Sound {
  /** Starts or resumes audio. Call it inside a tap handler; Safari allows it nowhere else. */
  wake(): void;
  /** True when sound can be heard now. */
  readonly awake: boolean;
  /** The audio clock in seconds. Schedule sound against this, not against `Clock`. */
  now(): number;
  /**
   * Seconds ahead of now a run of sounds is asked for, so its first starts on its moment like
   * the rest. Left out, none: a sound asked for now starts now, as on the site. In the app such
   * a sound starts when the ask reaches the player, which is a little late.
   */
  readonly ahead?: number;
  /** Stops and forgets every sound this screen queued. The host also calls it at dispose. */
  hush(): void;
  /** How long sound takes to reach the ear after it is scheduled, in seconds, 0.3 at most. Bluetooth headphones add a tenth of a second or more. A picture that must land with a sound waits this long. */
  latency(): number;
  /** One note on the piano. Until the piano's samples have loaded, a small synth plays it. */
  note(midi: number, options?: NoteOptions): void;
  readonly cues: Cues;
}

/** The page's one live region, which a screen reader speaks. */
export interface LiveRegion {
  say(text: string, urgency?: 'polite' | 'assertive'): void;
}

/** Seconds a named haptic pattern is timed by, such as when a page's chord lands. */
export type HapticTiming = Readonly<Record<string, number | readonly number[]>>;

/** Touch feedback. Does nothing on the web. */
export interface Haptics {
  tap(weight?: 'light' | 'medium' | 'heavy'): void;
  notify(kind: 'success' | 'warning' | 'error'): void;
  /**
   * Plays a pattern by name, asked for together with the sound it belongs to so both count
   * from the same moment. A shell that has no pattern of that name does nothing.
   */
  play(name: string, timing?: HapticTiming): void;
  /** Stops a pattern that is still playing. The host also calls it at dispose. */
  stop(): void;
}

/** What a screen does with a real piano's keys. Notes are MIDI numbers, anywhere on the instrument. */
export interface PianoListener {
  /** A key went down. `held` is every key down now, in the order they were struck. */
  down(midi: number, held: readonly number[]): void;
  /** The last key held came up. */
  lifted(): void;
  /** The sustain pedal went down. */
  pedal(): void;
}

/** A real piano plugged into the device. */
export interface Piano {
  /** Whether the app plays each key. Off for an instrument that makes its own sound. */
  readonly sounds: boolean;
  /** Hears the piano until `signal` aborts. */
  listen(listener: PianoListener, signal: AbortSignal): void;
}

/** `unavailable` is the answer on the web, where there are no reminders. */
export type ReminderPermission = 'granted' | 'denied' | 'not-asked' | 'unavailable';

/** A local time of day. */
export interface TimeOfDay {
  /** 0 to 23. */
  readonly hour: number;
  readonly minute: number;
}

/**
 * What the learner chose about the daily reminder. It belongs to the device, as its
 * notifications do, so it is kept there and never in saved progress.
 */
export interface ReminderChoice {
  readonly on: boolean;
  /** The time they set, or `null` for Automatic, which the progress rules work out. */
  readonly time: TimeOfDay | null;
  /** The days the streak page offered the switch, oldest first. */
  readonly offered: readonly LocalDate[];
}

export interface ReminderState {
  readonly permission: ReminderPermission;
  readonly choice: ReminderChoice;
}

/**
 * The daily reminder. A screen reads what is known with `state`, and the shell sets the
 * reminders themselves to match the log and the choice. On the web the permission is
 * `unavailable` and every method does nothing.
 */
export interface Reminders {
  /** What is known now. The system's answer is read again each time the app comes to the front. */
  state(): ReminderState;
  /** Shows the system's permission prompt, or answers at once if it was answered before. Call it only from a tap. Saves nothing. */
  request(): Promise<ReminderPermission>;
  /** Keeps the choice on this device and sets the reminders to match. */
  save(choice: ReminderChoice): Promise<void>;
  /** Opens the app's page in the system's Settings, where notifications are turned back on. */
  openSettings(): void;
  /** Calls `changed` after the state changes. Returns a function that stops it. */
  subscribe(changed: () => void): () => void;
}

/**
 * Everything a screen may reach outside its own element.
 * `Here` is the route this screen is mounted for. `Any` is every route it may go to.
 */
export interface Ctx<Here extends Route = Route, Any extends Route = Route> {
  readonly route: Here;
  readonly nav: Navigation<Any>;
  readonly store: Store;
  readonly clock: Clock;
  readonly sound: Sound;
  readonly live: LiveRegion;
  readonly haptics: Haptics;
  /** A real piano to answer on, where the build listens for one. */
  readonly piano?: Piano;
  readonly reminders: Reminders;
  /** The learner's account, and how its sync stands. In a build with no accounts the state is `unavailable`. */
  readonly account: Account;
  /**
   * Aborts when the screen is disposed. Pass it to any listener on `window` or `document`,
   * and check it after any `await`, so nothing outlives the screen.
   */
  readonly signal: AbortSignal;
}

/** The shape of a screen module's one export. It builds the screen inside `el` and returns its teardown. */
export type Mount<Here extends Route = Route, Any extends Route = Route> = (el: HTMLElement, ctx: Ctx<Here, Any>) => Dispose;
