/**
 * Three keys with a dot, one at a time, which turn out to start a tune. Only the dotted key
 * moves things on. Any other sounds and says which it was. After the third, Finish goes to
 * the card, and the keys still play.
 */
import type { WarmupTune } from '../engine/course';
import { pill } from '../shell/parts';
import { firstKeys, spoken } from './keys';
import type { FirstCtx } from './keys';

export function tunePage(el: HTMLElement, ctx: FirstCtx, tune: WarmupTune, finish: () => void): void {
  const three = tune.notes.slice(0, 3).map(([midi]) => midi);
  let got = 0;
  el.innerHTML = `<h1 class="prompt first hello12">Tap the key with the dot</h1>
    <p class="sub">Three keys, one at a time.</p>
    <div class="stage"><div class="kbwrap" id="kb"></div><p class="cap2"></p></div>
    <div class="go12 spacer31" aria-hidden="true"></div>`;
  const say = (selector: string, text: string) => {
    const line = el.querySelector(selector);
    if (line) line.textContent = text;
  };
  const draw = () => {
    const dot = three[got];
    keys.draw({ on: three.slice(0, got), dots: dot === undefined ? [] : [dot], focus: dot !== undefined }, dot);
  };
  const keys = firstKeys(el, ctx, (midi) => {
    const dot = three[got];
    if (dot === undefined) return;
    if (midi !== dot) {
      const wrong = `That was ${spoken(midi)}. Try the dotted key.`;
      say('.cap2', wrong);
      return ctx.live.say(wrong);
    }
    got += 1;
    const last = got === three.length;
    const typing = keys.focused();
    say('.cap2', '');
    draw();
    const left = `${three.length - got} to go.`;
    say('.sub', last ? 'Finish to hear the rest.' : left);
    if (!last) return ctx.live.say(left);
    say('h1', 'That was the start of a tune');
    ctx.live.say('That was the start of a tune. Finish to hear the rest.');
    const button = pill(el.ownerDocument, { label: 'Finish', wide: true, id: 'go' });
    button.addEventListener('click', finish, { signal: ctx.signal });
    const foot = el.querySelector('.go12');
    foot?.classList.remove('spacer31');
    foot?.removeAttribute('aria-hidden');
    foot?.append(button);
    if (typing) button.focus({ preventScroll: true });
  });
  draw();
}
