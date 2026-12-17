/** The page before a mastery test: the card, the rules in three numbers, and Start. */
import { cardFace } from '../cards/face';
import { sectionFace } from '../cards/section';
import type { SectionSpec } from '../engine/course';
import { POLICY } from '../progress/policy';
import { ICONS, esc } from '../shell/parts';

export function introPage(el: HTMLElement, section: SectionSpec, { songbook, practice }: { readonly songbook: string; readonly practice: string }): void {
  const face = sectionFace(section, false);
  const { questions, missesToFail, earMisses, triesPerDay } = POLICY.test;
  const spare = missesToFail - 1;
  // Fewer misses are allowed by ear than in all, and the fact says so in three words.
  const byEar = earMisses < spare ? `, ${earMisses} by ear` : '';
  const facts = ([[questions, 'questions'], [spare, `${spare === 1 ? 'miss' : 'misses'}${byEar}`], [triesPerDay, triesPerDay === 1 ? 'try a day' : 'tries a day']] as const).map(([count, what]) => `<div><dt>${count}</dt><dd>${what}</dd></div>`).join('');
  el.innerHTML = `<div class="ltop"><a class="round" id="close" aria-label="Back to the songbook" href="${songbook}">${ICONS.close}</a></div>
    <p class="newidea">Mastery test</p><h1 class="prompt first">${esc(face.title)}</h1>
    <div class="songcard14 v27 v34 turned40 card47"><div class="act34"><div class="tilt34"><div class="flip">${cardFace(face)}</div></div></div></div>
    <dl class="facts47">${facts}</dl>
    <div class="go tail end48"><a class="textbtn" id="practice" href="${practice}">Practice first</a><button type="button" class="pill wide" id="start">Start</button></div>`;
}
