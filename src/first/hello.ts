/** The first screen anyone sees. Tapping a key turns the sound on, and then Continue goes on. */
import { pill } from '../shell/parts';
import { firstKeys, spoken } from './keys';
import type { FirstCtx } from './keys';

export function helloPage(el: HTMLElement, ctx: FirstCtx, next: () => void): void {
  el.innerHTML = `<h1 class="prompt first hello12">Learn to hear and name chords</h1>
    <p class="sub">Short lessons on a keyboard. Each section ends with a song you'll know.</p>
    <div class="stage"><div class="kbwrap" id="kb"></div><p class="cap2">Tap any key to turn the sound on.</p></div>
    <div class="go12"></div>`;
  const go = pill(el.ownerDocument, { label: 'Continue', wide: true, id: 'go', disabled: true });
  go.addEventListener('click', next, { signal: ctx.signal });
  el.querySelector('.go12')?.append(go);
  const keys = firstKeys(el, ctx, (midi) => {
    keys.draw({ on: [midi] });
    go.disabled = false;
    const said = `That was ${spoken(midi)}. Can't hear it? Turn the volume up.`;
    const caption = el.querySelector('.cap2');
    if (caption) caption.textContent = said;
    ctx.live.say(said);
  });
  keys.draw({ on: [] });
}
