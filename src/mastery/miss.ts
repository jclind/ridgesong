/**
 * A mastery test that ended at its second miss: how each skill went, when the next try is,
 * and a practice lesson on what was missed.
 */
import type { Ctx } from '../core/controller';
import type { Question } from '../engine/questions';
import type { TryAnswer } from '../progress/mastery';
import { ICONS } from '../shell/parts';
import { missesSaid, missedSkills, rowSaid, skillRows } from './skills';

/** A small clock, beside when the next try is. */
export const CLOCK = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 4.75V8l2.25 1.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
/** When the next try is, once today's is used. */
export const TOMORROW = 'Next try tomorrow';
/** How often the page looks at the day, in ms. */
const LOOK = 30_000;
/** When the first dot lands, and how long after it the next does, in seconds. */
const [FIRST, APART] = [0.25, 0.045];

export interface MissPageOptions {
  readonly questions: readonly Question[];
  readonly answers: readonly TryAnswer[];
  /** True when the learner came straight from the second miss. */
  readonly plays: boolean;
  /** Addresses. */
  readonly songbook: string;
  readonly practice: string;
  readonly test: string;
  /** Whether a try is free today: the page is from a day that's over. */
  ready(): boolean;
}

export function missPage(el: HTMLElement, ctx: Ctx, options: MissPageOptions): void {
  const rows = skillRows(options.questions, options.answers);
  const right = options.answers.filter((answer) => answer.correct).length;
  const li = (row: (typeof rows)[number]) => {
    const missed = row.marks.some(({ mark }) => mark === 'miss');
    const name = `<span class="nm50">${row.name}</span>`;
    const dots = row.marks.map(({ mark, place }) => `<i class="${mark}" style="--d:${(FIRST + place * APART).toFixed(3)}s"></i>`).join('');
    return `<li${missed ? ' class="miss53"' : ''}>${missed ? `<span class="who53">${name}<span class="lab53" aria-hidden="true">Missed</span></span>` : name}<span class="sr">: ${rowSaid(row)}.</span><span class="dots50" aria-hidden="true">${dots}</span></li>`;
  };
  el.innerHTML = `<a class="round back53" id="close" aria-label="Back to the songbook" href="${options.songbook}">${ICONS.close}</a>
    <i class="sp53 a53"></i><i class="sp53 b53"></i><p class="newidea top53">Mastery test</p><h1 class="prompt first">${right} right</h1><p class="next53"></p>
    <ul class="skills50 rows53 small54 paper55${options.plays ? '' : ' settled'}" style="--n53:${rows.length}">${rows.map(li).join('')}</ul>
    <i class="sp53 c53"></i><i class="sp53 d53"></i><a class="pill go53" id="go"></a>`;

  const next = el.querySelector('.next53');
  const go = el.querySelector<HTMLAnchorElement>('#go');
  let was: boolean | null = null;
  /** The next try, and the way on. The day after, today's try is the way on. */
  const look = () => {
    const ready = options.ready();
    if (ready === was || !next || !go) return;
    was = ready;
    next.innerHTML = ready ? "<span>Today's try is ready</span>" : `${CLOCK}<span>${TOMORROW}</span>`;
    go.href = ready ? options.test : options.practice;
    go.textContent = ready ? 'Try again' : 'Practice';
    if (ready) go.removeAttribute('aria-label');
    else go.setAttribute('aria-label', `Practice ${missedSkills(rows)}`);
  };
  look();
  ctx.clock.every(LOOK, look);
  if (options.plays) ctx.live.say(`${right} right. ${missesSaid(rows)} ${TOMORROW}.`);
}
