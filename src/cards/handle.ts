/**
 * Handling a card. It leans toward a mouse, and under a finger it leans and follows a
 * little while held, then springs back when let go.
 */

/** The light across a face, which moves as the card leans. */
export const SHEEN = '<i class="sheen34" aria-hidden="true"></i>';
/** The dots a card throws off as it lands: where each starts, in percent, and how far it goes. */
export const SPARKS = ([[8, 0, -22, -26], [22, 0, -10, -34], [38, 0, -4, -38], [50, 0, 0, -40], [62, 0, 4, -38], [78, 0, 10, -34], [92, 0, 22, -26], [0, 18, -12, -22], [100, 18, 12, -22], [0, 46, -12, -12], [100, 46, 12, -12]] as const)
  .map(([left, top, x, y]) => `<i style="left:${left}%;top:${top}%;--x:${x}px;--y:${y}px"></i>`)
  .join('');

/** Leans the card. `px` and `py` run from -1 to 1 across it. */
function lean(card: HTMLElement, px: number, py: number, held: boolean): void {
  const style = card.querySelector<HTMLElement>('.tilt34')?.style;
  if (!style) return;
  const set = (name: string, value: string) => style.setProperty(name, value);
  set('--ry', `${(px * 14).toFixed(2)}deg`);
  set('--rx', `${(-py * 12).toFixed(2)}deg`);
  set('--mx', px.toFixed(3));
  set('--so', Math.min(1, Math.hypot(px, py) * 1.3).toFixed(3));
  set('--ex', `${(-px * 4).toFixed(2)}px`);
  set('--ey', `${(-py * 4).toFixed(2)}px`);
  set('--tx', `${held ? (px * 8).toFixed(2) : 0}px`);
  set('--ty', `${held ? (py * 8).toFixed(2) : 0}px`);
}

/** Puts the card back level. */
export function level(card: HTMLElement): void {
  card.querySelector('.tilt34')?.classList.remove('live', 'held');
  lean(card, 0, 0, false);
}

/** Wires a card. `busy` says when it can't be handled, and `still` that the learner asked for less motion. */
export function handle(card: HTMLElement, signal: AbortSignal, busy: () => boolean, still: () => boolean): void {
  // One finger holds the card. A second one is ignored until the first lets go.
  let down: number | null = null;
  const at = ({ clientX, clientY }: PointerEvent): [number, number] => {
    const box = card.getBoundingClientRect();
    const across = (value: number) => Math.max(-1, Math.min(1, value * 2 - 1));
    return [across((clientX - box.left) / box.width), across((clientY - box.top) / box.height)];
  };
  // A button on the card is pressed, and doesn't pick the card up.
  const pressed = ({ target }: Event) => target instanceof Element && target.closest('button') !== null;
  const mark = (...names: string[]) => card.querySelector('.tilt34')?.classList.add(...names);
  card.addEventListener('pointerdown', (event) => {
    if (busy() || pressed(event) || down !== null || (event.pointerType === 'mouse' && event.button !== 0)) return;
    down = event.pointerId;
    try {
      card.setPointerCapture(event.pointerId);
    } catch {
      // The finger was already up. The card levels when the next one lifts.
    }
    mark('live', 'held');
    lean(card, ...at(event), true);
  }, { signal });
  card.addEventListener('pointermove', (event) => {
    if (busy() || (down !== null && event.pointerId !== down)) return;
    // A finger leans the card only while it is down. A mouse leans it by hovering, unless less motion was asked for.
    if (down === null && (event.pointerType !== 'mouse' || still())) return;
    mark('live');
    lean(card, ...at(event), down !== null);
  }, { signal });
  const letGo = (event: PointerEvent) => {
    if (down !== null && event.pointerId !== down) return;
    down = null;
    level(card);
  };
  card.addEventListener('pointerup', letGo, { signal });
  card.addEventListener('pointercancel', letGo, { signal });
  card.addEventListener('pointerleave', () => {
    if (down === null) level(card);
  }, { signal });
  // A long press on an iPhone would otherwise start selecting the title over the card.
  card.addEventListener('touchstart', (event) => {
    if (event.cancelable && !pressed(event)) event.preventDefault();
  }, { passive: false, signal });
}
