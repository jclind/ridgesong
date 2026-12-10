/**
 * A card carried from one page to the next. The learner sees the card they just won go to
 * the songbook, so the next page doesn't have to say where it went.
 *
 * Both take `change`, which draws the next page in `el` at once. The motion is on top of
 * that page and takes no tap, so nothing waits for it, and leaving the page ends it.
 */
import { stillness } from './parts';

/** How long a card takes to reach the Songbook tab, in ms. Home's knock as it lands counts from this. */
export const DROP = 720;
/** How long a card takes to its place in the songbook, in ms. */
const MOVE = 560;

/** Runs `change`, then drops `card` from where it was into the page's Songbook tab. */
export function dropInTab(el: HTMLElement, card: HTMLElement, change: () => void): void {
  const face = card.querySelector('.face:not([aria-hidden])');
  if (!face || stillness(el.ownerDocument)()) return change();
  const from = card.getBoundingClientRect();
  const flyer = el.ownerDocument.createElement('div');
  flyer.className = 'carried63';
  flyer.inert = true;
  flyer.setAttribute('aria-hidden', 'true');
  flyer.style.cssText = `left:${from.left}px;top:${from.top}px;width:${from.width}px;height:${from.height}px`;
  const inner = el.ownerDocument.createElement('div');
  inner.className = 'songcard14 v34';
  inner.append(face.cloneNode(true));
  flyer.append(inner);
  // The page that leaves leaves without it.
  card.style.opacity = '0';
  change();
  const tab = el.querySelector<HTMLElement>('#tab-songbook');
  const to = tab?.querySelector('svg')?.getBoundingClientRect();
  if (!tab || !to) return;
  el.append(flyer);
  const [x, y] = [to.left + to.width / 2 - from.left - from.width / 2, to.top + to.height / 2 - from.top - from.height / 2];
  const all = { duration: DROP, fill: 'forwards' } as const;
  // Up a little, then down faster and faster, across as it goes, and small well before it lands.
  flyer.animate([{ translate: '0 0' }, { translate: '0 0', offset: 0.18 }, { translate: `${x}px 0` }], { ...all, easing: 'cubic-bezier(.45, 0, .55, 1)' });
  inner.animate([{ translate: '0 0', easing: 'ease-out' }, { translate: '0 -18px', offset: 0.3, easing: 'cubic-bezier(.6, 0, .9, .6)' }, { translate: `0 ${y}px` }], all);
  inner.animate([{ scale: 1, rotate: '0deg' }, { scale: 1.02, offset: 0.18, easing: 'cubic-bezier(.4, 0, .7, .9)' }, { scale: to.width / from.width, rotate: '-10deg' }], all).onfinish = () => {
    flyer.remove();
    if (tab.isConnected) tab.classList.add('caught63');
  };
}

/** Runs `change`, then moves `card` from where it was to the songbook's own card. The rest of the page fades in around it. */
export function moveToSongbook(el: HTMLElement, card: HTMLElement, change: () => void): void {
  if (stillness(el.ownerDocument)()) return change();
  const from = card.getBoundingClientRect();
  change();
  const stage = el.querySelector<HTMLElement>('.stage57c');
  const place = stage?.querySelector<HTMLElement>('.fly57c');
  if (!stage || !place) return;
  const to = place.getBoundingClientRect();
  const [x, y] = [from.left + from.width / 2 - to.left - to.width / 2, from.top + from.height / 2 - to.top - to.height / 2];
  place.animate([{ transform: `translate(${x}px, ${y}px) scale(${from.width / to.width}, ${from.height / to.height})` }, { transform: 'none' }], { duration: MOVE, easing: 'cubic-bezier(.45, 0, .15, 1)' });
  // Over the buttons it passes.
  stage.animate([{ zIndex: 2 }, { zIndex: 2 }], { duration: MOVE });
  for (const part of el.children) if (part !== stage) part.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MOVE, easing: 'ease-in' });
  // Its slot in the strip answers as it settles.
  el.querySelector('.thumb57c.on57c')?.animate([{ scale: 1 }, { scale: 1.2, offset: 0.35 }, { scale: 0.96, offset: 0.7 }, { scale: 1 }], { duration: 420, delay: MOVE - 60, easing: 'ease-out' });
}
