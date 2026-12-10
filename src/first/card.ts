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

export interface CardPageOptions {
  readonly tune: WarmupTune;
  /** True when the learner came here from Finish. */
  readonly plays: boolean;
  /** True when an earlier guess was wrong. */
  readonly guessedWrong: boolean;
  onGuess(right: boolean): void;
  onDone(): void;
}

export function cardPage(el: HTMLElement, ctx: FirstCtx, { tune, plays, guessedWrong, onGuess, onDone }: CardPageOptions): void {
  const { live } = ctx;
  const page = guessCard(el, ctx, {
    tune, top: 'Warm-up', above: '<p class="newidea lead31">You played three notes</p>', heading: 'Here is the rest',
    names: tune.names, missed: guessedWrong, before: 0, next: 'Continue',
    style: { over: 0.3, least: 0.6, tail: 0.3 },
    onGuess, onNext: onDone,
  });
  if (!plays) return page.ask();
  live.say('Here is the rest.');
  page.play(() => {
    page.ask();
    live.say('Know this tune?');
  });
}
