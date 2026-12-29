/**
 * One page sliding on to the next: the old one leaves to the left as the new one comes in
 * from the right. The new page is there at once, so nothing waits for the motion, and a tap
 * partway lands on it. What slides out is a picture of the old one, last in the new one's element.
 */
import type { Clock } from '../core/controller';
import { stillness } from './parts';

/** How long the slide takes, in ms. The stylesheet's `came62` takes as long. */
export const SLIDE = 460;

/** The timer that ends each element's slide. A slide that is cut short by the next takes its timer with it. */
const ending = new WeakMap<HTMLElement, () => void>();
/** How many slides each element has started. A slide whose `change` led straight to another slide knows by this that it is over. */
const turns = new WeakMap<HTMLElement, number>();

/** Ends whatever slide `el` is in, where it would have ended. */
export function endSlide(el: HTMLElement): void {
  ending.get(el)?.();
  ending.delete(el);
  el.classList.remove('came62', 'back99');
  for (const old of el.querySelectorAll(':scope > .left62')) old.remove();
}

/** Runs `change`, which draws the next page in `el`, and slides that page in. With `back` it comes from the left, as a page gone back to does. */
export function slideOn(el: HTMLElement, clock: Pick<Clock, 'after'>, change: () => void, back = false): void {
  endSlide(el);
  const turn = (turns.get(el) ?? 0) + 1;
  turns.set(el, turn);
  if (stillness(el.ownerDocument)()) return change();
  const old = el.cloneNode(true) as HTMLElement;
  // Nothing finds its own button by a name the picture also has.
  for (const named of old.querySelectorAll('[id]')) named.removeAttribute('id');
  old.removeAttribute('tabindex');
  old.classList.add('left62');
  if (back) old.classList.add('back99');
  old.inert = true;
  old.setAttribute('aria-hidden', 'true');
  change();
  // The page that was drawn went straight on to another, which slid in by itself. This slide is over, and its picture is not wanted.
  if (turns.get(el) !== turn) return;
  el.append(old);
  el.classList.add('came62');
  if (back) el.classList.add('back99');
  // A change to another screen stops this one's clock, and then the motion's own end ends it.
  ending.set(el, clock.after(SLIDE, () => endSlide(el)));
  old.addEventListener('animationend', (event) => {
    if (event.animationName === 'left62' || event.animationName === 'right99') endSlide(el);
  });
}
