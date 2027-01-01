/**
 * The review page: the one stop between a lesson's last question and the missed ones coming
 * back. A stack of cards, the first miss on top and the rest as the edges under it. The
 * cards are the misses, so the page counts them by laying them down one at a time.
 */
import type { Ask } from './asks';
import { letters } from './keys';

/** Milliseconds after the page opens that the first card lands, once the page has come in. */
const FIRST = 420;
/** Milliseconds between cards, and the longest all of them may take. */
const APART = 300;
const LONGEST = 1200;
/** Milliseconds a card takes to land, and a little over. */
const LANDED = 400;
/** How far down the stack each card sits, and how much narrower it is, with the most the whole stack may. */
const DROP = { each: 9, all: 45 } as const;
const SHRINK = { each: 0.06, all: 0.24 } as const;

/** When each of `n` cards lands, and when the count is over, in milliseconds. */
export function countTimes(n: number): { readonly lands: readonly number[]; readonly over: number } {
  const apart = n > 1 ? Math.min(APART, LONGEST / (n - 1)) : 0;
  const lands = Array.from({ length: n }, (_, j) => FIRST + j * apart);
  return { lands, over: (lands[n - 1] ?? 0) + LANDED };
}

/** How far apart the cards of a stack of `n` sit. A tall stack closes up, so it never outgrows the page. */
export function stackSpread(n: number): { readonly drop: number; readonly shrink: number } {
  const gaps = Math.max(1, n - 1);
  return { drop: Math.min(DROP.each, DROP.all / gaps), shrink: Math.min(SHRINK.each, SHRINK.all / gaps) };
}

export interface CardText {
  readonly text: string;
  /** The question's key or keys, and what it showed when another miss reads the same. */
  readonly more: string | null;
}

/**
 * What each card says. Two misses that read the same each add what was shown. What was
 * played stays unsaid: its notes are the answer, and the question is about to be asked again.
 */
export function cardTexts(missed: readonly Ask[]): readonly CardText[] {
  const times = new Map<string, number>();
  for (const { text } of missed) times.set(text, (times.get(text) ?? 0) + 1);
  return missed.map((ask) => {
    const keys = ask.form === 'keys' ? ask.steps.flatMap((step) => step.key ?? []) : [];
    const key = keys.length ? [`Keys of ${keys.join(' and ')}`] : ask.key === undefined ? [] : [`Key of ${ask.key}`];
    const twice = (times.get(ask.text) ?? 0) > 1;
    // A chart read adds the chord asked about, and one moved adds the chart, neither of which is its answer. A phrase adds its numbers, which the screen shows too.
    const showed = !twice ? [] : ask.form === 'shown' ? [letters(ask.shown)] : ask.form === 'chart' ? [ask.asked === undefined ? ask.bars.join(' ') : ask.bars[ask.asked] ?? ''] : ask.form === 'home' ? [ask.numbers.join(' ')] : [];
    return { text: ask.text, more: [...key, ...showed].join(': ') || null };
  });
}

/** The page's line for a screen reader. */
export function reviewSaid(n: number): string {
  return `Review mistakes. ${n === 1 ? 'One missed question comes' : `${n} missed questions come`} back.`;
}

// Answered on the keys or about the keys, or by ear. Plain drawings, so neither reads as a play button.
const KEYS = '<svg viewBox="0 0 18 18" aria-hidden="true"><rect x="1.75" y="3.75" width="14.5" height="10.5" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M6.6 9.5v4.5M11.4 9.5v4.5" stroke="currentColor" stroke-width="1.3"/><rect x="5" y="3.75" width="3.2" height="6" rx=".8" fill="currentColor"/><rect x="9.8" y="3.75" width="3.2" height="6" rx=".8" fill="currentColor"/></svg>';
const EAR = '<svg viewBox="0 0 18 18" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4.4 7.2a4.7 4.7 0 0 1 9.4 0c0 2.5-1.9 3.2-2.6 4.7-.6 1.3-.4 4.2-3 4.2-1.5 0-2.5-1-2.7-2.4"/><path d="M6.9 7.3a2.2 2.2 0 0 1 4.4 0c0 1.5-1.7 1.5-1.7 3"/></g></svg>';

/** The questions answered by ear: a chord or a note heard, a heard change, a tune over its chords, a phrase and its endings, and a new chord after the 1. */
const BY_EAR: readonly string[] = ['listen', 'change', 'tune', 'home', 'feel'] satisfies readonly Ask['form'][];

const round = (value: number) => Number(value.toFixed(4));

/** The page's markup, under the bar. With `counting`, the cards wait to be laid down one at a time. */
export function reviewHTML(missed: readonly Ask[], counting: boolean, esc: (text: string) => string): string {
  const { drop, shrink } = stackSpread(missed.length);
  const cards = cardTexts(missed).map(({ text, more }, j) => {
    // Only the first card's face can be seen. The rest are read out and not drawn.
    const face = `<span class="txt60b">${esc(text)}</span>${more === null ? '' : ` <span class="more60b">${esc(more)}</span>`}`;
    return `<li class="card60b" data-card="${j}" style="--j:${j}">${j === 0 ? `<span class="dot60b">${BY_EAR.includes(missed[0]?.form ?? '') ? EAR : KEYS}</span>${face}` : `<span class="under60b">${face}</span>`}</li>`;
  });
  const gaps = Math.max(0, missed.length - 1);
  return `<div class="body60b${counting ? ' wait60b' : ''}"><h1 class="prompt" tabindex="-1">Review mistakes</h1>`
    + `<ol class="deck60b" role="list" style="--drop:${round(drop)}px;--shrink:${round(shrink)};padding-bottom:${round(gaps * drop)}px">${cards.join('')}</ol></div>`
    + '<div class="go12"><button class="pill wide" id="go">Continue</button></div>';
}
