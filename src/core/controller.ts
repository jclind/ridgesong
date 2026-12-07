/**
 * The contract every screen follows. A screen is a module that exports `mount`.
 * CONTRACTS.md says what a controller may and may not do.
 */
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
  /** Shows another screen. `replace` swaps the current entry, so Back skips it. */
  go(to: Any, options?: { readonly replace?: boolean }): void;
  /** Goes to the screen before this one, or to the app's first screen when there is none. */
  back(): void;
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

/**
 * Sound, as far as the lifecycle goes. The voices (piano notes, cues) join this interface
 * with the sound port. The object in `ctx` belongs to one mounted screen.
 */
export interface Sound {
  /** Starts or resumes audio. Call it inside a tap handler; Safari allows it nowhere else. */
  wake(): void;
  /** True when sound can be heard now. */
  readonly awake: boolean;
  /** The audio clock in seconds. Schedule sound against this, not against `Clock`. */
  now(): number;
  /** Stops and forgets every sound this screen queued. The host also calls it at dispose. */
  hush(): void;
}

/** The page's one live region, which a screen reader speaks. */
export interface LiveRegion {
  say(text: string, urgency?: 'polite' | 'assertive'): void;
}

/** Touch feedback. Does nothing on the web. */
export interface Haptics {
  tap(weight?: 'light' | 'medium' | 'heavy'): void;
  notify(kind: 'success' | 'warning' | 'error'): void;
}

/** `unavailable` is the answer on the web, where there are no reminders. */
export type ReminderPermission = 'granted' | 'denied' | 'not-asked' | 'unavailable';

export interface DailyReminder {
  /** Local time of day, 0 to 23. */
  readonly hour: number;
  readonly minute: number;
  readonly title: string;
  readonly body: string;
}

/** The daily reminder. On the web every method does nothing and permission is `unavailable`. */
export interface Reminders {
  permission(): Promise<ReminderPermission>;
  /** Shows the system's permission prompt. Call it only from a tap. */
  request(): Promise<ReminderPermission>;
  /** Sets the one daily reminder, or clears it with `null`. */
  setDaily(reminder: DailyReminder | null): Promise<void>;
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
  readonly reminders: Reminders;
  /**
   * Aborts when the screen is disposed. Pass it to any listener on `window` or `document`,
   * and check it after any `await`, so nothing outlives the screen.
   */
  readonly signal: AbortSignal;
}

/** The shape of a screen module's one export. It builds the screen inside `el` and returns its teardown. */
export type Mount<Here extends Route = Route, Any extends Route = Route> = (el: HTMLElement, ctx: Ctx<Here, Any>) => Dispose;
