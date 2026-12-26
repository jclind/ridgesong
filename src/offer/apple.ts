/**
 * The button that makes an account or signs in to one. It is drawn to Apple's guidelines
 * for a button of an app's own: black on this light page, the logo before the title, and
 * both in the system's font. Until the real Sign in with Apple is written, it signs in to
 * whatever the build has.
 *
 * The logo is no file. Apple's system font holds it as a character, so nothing of Apple's
 * ships with the app. That character draws only on an Apple device, and anywhere else it is
 * an empty box, so it is in the markup always and shown only where `showsAppleLogo` says it
 * will draw. The entry asks once and marks the page with `APPLE_LOGO_MARK`, and the
 * stylesheet shows the logo on a page with that mark and nowhere else.
 */
import type { AccountResult } from '../core/account';
import type { Ctx } from '../core/controller';
import { signInSaid } from './words';

export const APPLE = 'Continue with Apple';

/** The attribute on the page's root element that says Apple's logo will draw here. */
export const APPLE_LOGO_MARK = 'data-apple-logo';

/**
 * True where the system font's logo character draws: in the iOS app always, and on the site
 * on an iPhone, an iPad, or a Mac, in any browser. An iPad that asks for desktop sites says
 * it is a Mac, which serves as well.
 */
export const showsAppleLogo = ({ inApp, userAgent }: { readonly inApp: boolean; readonly userAgent: string }): boolean => inApp || /\b(iPhone|iPad|iPod|Macintosh)\b/.test(userAgent);

/** The logo: the system font's own character. It is decoration, hidden from a screen reader, so the button's name is its title alone. */
const LOGO = '<span class="logo99" aria-hidden="true">&#xF8FF;</span>';

/** The button, as markup. While a sign-in is under way it says so and takes no tap. */
export const appleButton = (busy = false): string => `<button type="button" class="apple99" id="apple"${busy ? ' disabled' : ''}>${busy ? 'Signing in' : `${LOGO}${APPLE}`}</button>`;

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
      // The button takes no focus while it is busy, so a press from the keyboard left the keyboard nowhere. After a sign-in that
      // didn't go through, it is put back on the button. Focus that is somewhere, as in a field, stays there.
      const doc = el.ownerDocument;
      if (said && (!doc.activeElement || doc.activeElement === doc.body)) el.querySelector<HTMLElement>('#apple')?.focus({ preventScroll: true });
    });
  }, { signal: ctx.signal });
}
