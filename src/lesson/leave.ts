/**
 * The sheet the X brings up: one more tap before a lesson that is under way is left. A
 * lesson left starts over, so the sheet says so. A mastery test keeps its place until its
 * day ends. The note hops, lands, and leans over, unless nothing is lost.
 */
import type { Clock } from '../core/controller';
import { stillness } from '../shell/parts';

export interface Leaving {
  readonly what: 'lesson' | 'checkpoint' | 'test';
  /** Questions not yet right, or in a try, not yet answered. */
  readonly left: number;
  /** How far along the lesson is, for a screen reader, which can't see the bar behind the sheet. */
  readonly far: string;
  /** The note has come down from its hop. Not called when the sheet has gone by then, or where the device asks for less motion, since nothing hops. */
  lands(): void;
  stay(): void;
  leave(): void;
}

export interface LeaveSheet {
  readonly box: HTMLElement;
  /** Takes everything else on the screen out of reach. Asked again when the page behind is drawn again. */
  cover(): void;
}

/** With this many questions left or fewer, the sheet says how many. */
const NEAR = 3;
/** The second tap of a double tap on the X comes this soon, in ms, and presses nothing here. */
const SETTLES = 450;
/** How long the sheet takes to go, in ms. The stylesheet's `.leaving` takes as long. */
const GOES = 200;
/** When the note comes down from its hop, in ms from the sheet's start: `lean100` is 32% through its 1.7 s, and `hop100` at the end of its 0.8 s, each after 0.4 s. */
const LANDS = { leans: 944, hops: 1200 };

/** What leaving costs. */
export function leaveSays({ what, left }: Pick<Leaving, 'what' | 'left'>): readonly string[] {
  if (what === 'test') return ['You can come back to it until midnight.'];
  const over = "If you leave, you'll start over.";
  return left > NEAR ? [over] : [`Only ${left} question${left === 1 ? '' : 's'} to go.`, over];
}

/** An eighth note, its head in butter, as the ones round the streak. */
const NOTE = '<svg viewBox="0 0 24 30" aria-hidden="true"><ellipse cx="7.5" cy="23.5" rx="5.6" ry="4.2" transform="rotate(-22 7.5 23.5)"/><path d="M12.7 21.7V3.5c.9 4.8 7.4 5.4 5.9 11.6"/></svg>';

export function leaveSheet(el: HTMLElement, clock: Pick<Clock, 'after' | 'elapsed'>, asked: Leaving): LeaveSheet {
  const box = el.ownerDocument.createElement('div');
  box.className = 'leaving';
  box.innerHTML = `<div class="shade100"></div><div class="ask100" role="dialog" aria-modal="true" aria-labelledby="leave-title" aria-describedby="leave-line leave-far">
    <div class="note100${asked.what === 'test' ? '' : ' sad100'}">${NOTE}</div>
    <h2 id="leave-title">Leave this ${asked.what}?</h2><p id="leave-line">${leaveSays(asked).join('<br>')}</p><span class="sr" id="leave-far">${asked.far}</span>
    <button type="button" class="pill wide" id="stay">Keep going</button><button type="button" class="pill wide ghost" id="leave">Leave</button></div>`;
  const opened = clock.elapsed();
  let over = false;
  if (!stillness(el.ownerDocument)())
    clock.after(asked.what === 'test' ? LANDS.hops : LANDS.leans, () => {
      if (!over) asked.lands();
    });
  const rest = () => [...el.children].filter((child): child is HTMLElement => child instanceof HTMLElement && child !== box);
  const cover = () => {
    if (!over) for (const child of rest()) child.inert = true;
  };
  const stay = () => {
    if (over) return;
    over = true;
    for (const child of rest()) child.inert = false;
    box.inert = true;
    box.classList.add('gone100');
    clock.after(GOES, () => box.remove());
    asked.stay();
  };
  box.addEventListener('click', (event) => {
    if (over || !(event.target instanceof Element) || clock.elapsed() - opened < SETTLES) return;
    if (event.target.closest('#leave')) {
      over = true;
      asked.leave();
    } else if (event.target.closest('#stay, .shade100')) stay();
  });
  box.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    stay();
  });
  el.append(box);
  cover();
  box.querySelector<HTMLElement>('#stay')?.focus({ preventScroll: true });
  return { box, cover };
}
