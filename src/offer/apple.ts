/**
 * The button that makes an account or signs in to one. It is drawn to Apple's guidelines
 * for a button of an app's own: black on this light page, the title in the system's font.
 * Apple's logo is not on it yet: the logo has to be Apple's own file, which comes in with
 * the real Sign in with Apple. Until then the button signs in to whatever the build has.
 */
import type { AccountResult } from '../core/account';
import type { Ctx } from '../core/controller';
import { signInSaid } from './words';

export const APPLE = 'Continue with Apple';

/** The button, as markup. While a sign-in is under way it says so and takes no tap. */
export const appleButton = (busy = false): string => `<button type="button" class="apple99" id="apple"${busy ? ' disabled' : ''}>${busy ? 'Signing in' : APPLE}</button>`;

/**
 * Signs in on a tap on the button inside `el`. `drawn` is called when the button should be
 * drawn again, busy or not, and `done` with what the sign-in came to and what to say of it.
 * The code a sign-in needs is asked for now, so the tap waits for nothing.
 */
export function watchApple(el: HTMLElement, ctx: Pick<Ctx, 'account' | 'signal' | 'live'>, drawn: (busy: boolean) => void, done: (result: AccountResult, said: string | null) => void): void {
  let busy = false;
  if (ctx.account.state().status === 'signed-out') ctx.account.prepare();
  el.addEventListener('click', (event) => {
    if (!(event.target instanceof Element) || !event.target.closest('#apple') || busy) return;
    busy = true;
    drawn(true);
    void ctx.account.signIn().then((result) => {
      busy = false;
      if (ctx.signal.aborted) return;
      const said = result.ok ? null : signInSaid(result.why);
      drawn(false);
      if (said) ctx.live.say(said, 'assertive');
      done(result, said);
    });
  }, { signal: ctx.signal });
}
