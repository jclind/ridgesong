/** A keyboard to try. Continue stays off until a key is down. */
import { pill } from '../shell/parts';
import { firstKeys, spoken } from './keys';
import type { FirstCtx } from './keys';

export function helloPage(el: HTMLElement, ctx: FirstCtx, next: () => void): void {
  el.innerHTML = `<h1 class="prompt first hello12">Try the keyboard</h1>
    <div class="stage"><div class="kbwrap" id="kb"></div><p class="cap2">Tap any key.</p></div>
    <div class="go12"></div>`;
  const go = pill(el.ownerDocument, { label: 'Continue', wide: true, id: 'go', disabled: true });
  el.querySelector('.go12')?.append(go);
  const keys = firstKeys(el, ctx, (midi) => {
    keys.draw({ on: [midi] });
    go.disabled = false;
    const said = `That was ${spoken(midi)}.`;
    const caption = el.querySelector('.cap2');
    if (caption) caption.textContent = said;
    ctx.live.say(said);
  }, next);
  keys.draw({ on: [] });
}
