/**
 * The card at the end of the first visit. It plays the rest of the tune, asks what it was,
 * and turns over on the right name.
 *
 * It plays by itself only when the learner came from Finish. Reloaded, it opens on the
 * question, silent, with a button to hear the tune.
 */
import { guessCard } from '../cards/guess';
import type { WarmupTune } from '../engine/course';
import type { FirstCtx } from './keys';

/** The card is there this long, in ms, before its tune starts: the slide that brings it in, then a breath. */
export const BREATH = 1500;

export interface CardPageOptions {
  readonly tune: WarmupTune;
  /** True when the learner came here from Finish. */
  readonly plays: boolean;
  /** True when an earlier guess was wrong. */
  readonly guessedWrong: boolean;
  /** A name was picked: whether it was the tune's own, and the name. */
  onGuess(right: boolean, name: string): void;
  onDone(): void;
}

export function cardPage(el: HTMLElement, ctx: FirstCtx, { tune, plays, guessedWrong, onGuess, onDone }: CardPageOptions): void {
  const { clock, live } = ctx;
  const page = guessCard(el, ctx, {
    // The first visit plays the tune alone, turned over too. Its chords are for the lesson that asks about them.
    tune: { ...tune, chords: [] }, top: 'Warm-up', above: '<p class="newidea lead31">You played three notes</p>', heading: 'Here is the rest',
    names: tune.names, missed: guessedWrong, before: 0, next: 'Continue',
    style: { over: 0.3, least: 0.6, tail: 0.8 },
    onGuess, onNext: onDone,
  });
  if (!plays) return page.ask();
  live.say('Here is the rest.');
  clock.after(BREATH, () => page.play(() => {
    page.ask();
    live.say('Know this tune?');
  }));
}
