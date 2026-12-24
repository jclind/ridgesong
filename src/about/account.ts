/**
 * About's account: the row's value, the page behind it, and the page that deletes an account.
 * Each is led by one drawing of where the progress is: this browser, the account, and a line
 * between them that is the state. The same drawing asks the one question an account can
 * raise, and shows what a delete takes and what it leaves.
 *
 * A sync problem is said here and nowhere else in the app, so a lesson never shows one.
 */
import { cardRidge } from '../cards/ridge';
import type { AccountFailure, AccountState, AccountSync } from '../core/account';
import type { Ctx } from '../core/controller';
import { esc, pill, pillLink } from '../shell/parts';
import type { AppRoute } from '../shell/routes';

/** What the pages need of the learner's place on the ridge: its notes, and how many lessons are done. */
export interface Ridge {
  readonly notes: readonly number[];
  readonly done: number;
}

/** Where progress is kept, as the page names it. */
export interface PlaceWords {
  /** `This browser`, or `This phone`. */
  readonly here: string;
  /** `this browser`, or `this phone`, inside a sentence. */
  readonly device: string;
  /** `in this browser`, or `on this phone`: where progress is saved. */
  readonly kept: string;
}

/** What About's row says at its end. */
export function accountValue(state: AccountState): string {
  if (state.status === 'signed-out') return 'Sign in';
  if (state.status === 'signing-in') return 'Signing in';
  if (state.status !== 'signed-in') return '';
  return { starting: 'Syncing', ok: 'Synced', offline: 'Offline', trouble: 'Not syncing', asking: 'One question' }[state.sync];
}

/** True when the account holds this device's progress, or will as soon as sync goes through. */
export const savedInAccount = (state: AccountState): boolean => state.status === 'signed-in' && state.sync !== 'asking';

/** What the page says of sync, under the drawing. */
export function syncSaid(sync: Exclude<AccountSync, 'asking'>, { kept }: PlaceWords): string {
  if (sync === 'ok') return 'Synced. Sign in on another device and your progress is there too.';
  if (sync === 'starting') return 'Syncing.';
  if (sync === 'offline') return `Offline. Your progress is saved ${kept} and syncs when you're back online.`;
  return `Sync isn't working. Your progress is saved ${kept}, and sync tries again each time you open Ridgesong.`;
}

/** What the page says after a sign-in that didn't go through. Closing the sheet says nothing. */
export function signInSaid(why: AccountFailure): string | null {
  if (why === 'cancelled') return null;
  return why === 'offline' ? "Couldn't reach the server. Check your connection, then try again." : "Signing in didn't work. Try again.";
}

/** What the page says after a delete that didn't go through. Backing out of signing in again says nothing. */
export function removeSaid(why: AccountFailure): string | null {
  if (why === 'cancelled') return null;
  return why === 'offline' ? "Couldn't delete your account. Check your connection, then try again." : "Couldn't delete your account. Try again.";
}

const TICK = '<svg width="14" height="14" viewBox="0 0 22 22" aria-hidden="true"><path d="M5 11.5l4 4 8-9" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const PLUS = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1v10M1 6h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const CROSS = '<svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true"><path d="M1 1l10 10M11 1L1 11" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const BANG = '<svg width="4" height="14" viewBox="0 0 4 14" aria-hidden="true"><path d="M2 1.5v7" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="2" cy="12.3" r="1.4" fill="currentColor"/></svg>';
const CHEVRON = '<svg class="go79" width="8" height="14" viewBox="0 0 8 14" aria-hidden="true"><path d="M1 1l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** The line between the two places. */
export type Link = 'on' | 'busy' | 'off' | 'stuck' | 'plus' | 'cut';
/**
 * The account's place. `same`: a copy of this device's progress. `stale`: that copy, which may
 * be behind while sync isn't going through. `unseen`: an account this device can't see into,
 * signed out or not yet joined, so nothing is claimed of what it holds. `goes`: the account a
 * delete would take.
 */
export type Other = 'same' | 'stale' | 'unseen' | 'goes';

const LINKS: Readonly<Record<Link, string>> = {
  on: `<span class="link97 on97"><i>${TICK}</i></span>`,
  busy: '<span class="link97"><i></i></span>',
  off: '<span class="link97 off97"></span>',
  stuck: `<span class="link97 stuck97"><i>${BANG}</i></span>`,
  plus: `<span class="link97 plus97"><i>${PLUS}</i></span>`,
  cut: `<span class="link97 off97"><i>${CROSS}</i></span>`,
};

/** The drawing: this device's ridge, the account's, and the line between. `label` is what a screen reader says in its place. */
export function places(ridge: Ridge, link: Link, other: Other, label: string, { here }: PlaceWords): string {
  const size = { width: 150, height: 58, radius: 3.4, pad: 8, weight: 1.6 } as const;
  const mine = cardRidge(ridge.notes, { ...size, state: ridge.done });
  // An account this device can't see into is the dashed line the app draws for a tune not yet earned.
  const theirs = other === 'unseen' ? cardRidge(ridge.notes, { ...size, state: 'locked' }) : mine;
  return `<div class="places97" role="img" aria-label="${esc(label)}"><div class="place97">${mine}<b>${esc(here)}</b></div>${LINKS[link]}<div class="place97${other === 'same' ? '' : ` ${other}97`}">${theirs}<b>Your account</b></div></div>`;
}

type AboutCtx = Ctx<Extract<AppRoute, { name: 'about' }>, AppRoute>;

export interface AccountPageOptions {
  readonly ridge: () => Ridge;
  readonly words: PlaceWords;
}

const says = (text: string) => `<p class="says97" id="says">${esc(text)}</p>`;
const said = (text: string, good: boolean) => `<p class="said79 ${good ? 'good' : 'bad'}" id="said">${esc(text)}</p>`;

/** A page that draws itself. About calls `draw` when what is saved changes under it, and `stop` when the screen goes. */
export interface OwnPage {
  draw(): void;
  stop(): void;
}

/** Draws the account's page into `body`, and draws it again when the account changes. */
export function accountPage(body: HTMLElement, ctx: AboutCtx, { ridge, words }: AccountPageOptions): OwnPage {
  const doc = body.ownerDocument;
  const { device, kept } = words;
  /** What the last tap came to, said over the drawing until the next. */
  let note: { readonly text: string; readonly good: boolean } | null = null;
  let busy = false;

  function draw() {
    const state = ctx.account.state();
    const good = note?.good ? said(note.text, true) : '';
    const bad = note && !note.good ? said(note.text, false) : '';
    const sync = state.status === 'signed-in' ? state.sync : null;
    if (sync === 'asking') {
      body.innerHTML = `<h1 class="title79">Add ${esc(device)}'s progress?</h1>${places(ridge(), 'plus', 'unseen', `Adding would copy ${device}'s progress into your account`, words)}${says(`${words.here}'s progress was synced with a different account. Adding it copies it into the account you just signed in to, and that can't be undone. Signing out leaves everything as it is.`)}<div class="two97"></div>`;
      body.querySelector('.two97')?.append(pill(doc, { label: 'Add it', wide: true, id: 'join', disabled: busy }), pill(doc, { label: 'Sign out', wide: true, ghost: true, id: 'signout', disabled: busy }));
      return;
    }
    if (sync !== null) {
      const link: Link = sync === 'ok' ? 'on' : sync === 'starting' ? 'busy' : sync === 'offline' ? 'off' : 'stuck';
      const label = sync === 'ok' ? `${words.here} and your account hold the same progress` : sync === 'starting' ? 'Syncing' : sync === 'offline' ? `${words.here} is offline` : 'Sync is not working right now';
      // While sync isn't going through, the account's copy may be behind, so it is drawn faint.
      const other: Other = sync === 'offline' || sync === 'trouble' ? 'stale' : 'same';
      body.innerHTML = `<h1 class="title79">Account</h1>${places(ridge(), link, other, label, words)}${says(syncSaid(sync, words))}<div class="acts97"><button type="button" class="act97" id="signout"${busy ? ' disabled' : ''}><span><b>Sign out</b><small>Your progress stays ${esc(kept)}</small></span></button><a class="act97" id="to-delete" href="${ctx.nav.href({ name: 'about', params: { page: 'delete' } })}"><span><b>Delete account</b></span>${CHEVRON}</a></div>`;
      return;
    }
    const signing = state.status === 'signing-in';
    body.innerHTML = `<h1 class="title79">Account</h1>${good}${places(ridge(), 'off', 'unseen', `${words.here} is signed out`, words)}${says("Sign in to sync your progress between the devices you sign in on. Nothing is sent while you're signed out.")}`;
    body.append(pill(doc, { label: signing ? 'Signing in' : 'Sign in with Apple', wide: true, id: 'signin', disabled: signing || busy }));
    // What went wrong sits by the button it is about.
    if (bad) body.insertAdjacentHTML('beforeend', bad);
  }

  const tell = (text: string, good: boolean) => {
    note = { text, good };
    ctx.live.say(text, good ? 'polite' : 'assertive');
  };
  /** One tap at a time. The page draws when the tap is over, whatever else has drawn it since. */
  const during = async (work: () => Promise<void>) => {
    if (busy) return;
    busy = true;
    note = null;
    draw();
    try {
      await work();
    } finally {
      busy = false;
      if (!ctx.signal.aborted) draw();
    }
  };

  body.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('#signin')) {
      return void during(async () => {
        const result = await ctx.account.signIn();
        const text = result.ok ? null : signInSaid(result.why);
        if (text) tell(text, false);
      });
    }
    if (target?.closest('#join')) return void during(() => ctx.account.join());
    if (target?.closest('#signout')) {
      return void during(async () => {
        await ctx.account.signOut();
        tell(`Signed out. Your progress is still ${kept} and in your account.`, true);
      });
    }
  }, { signal: ctx.signal });

  // The tap that signs in must wait for nothing, so the code it needs is asked for as the page opens.
  if (ctx.account.state().status === 'signed-out') ctx.account.prepare();
  draw();
  let last = ctx.account.state();
  const stop = ctx.account.subscribe(() => {
    const now = ctx.account.state();
    // Sync's own news is read out. A tap's is said by the tap.
    if (now.status === 'signed-in' && last.status === 'signed-in' && now.sync !== last.sync && now.sync !== 'asking') ctx.live.say(syncSaid(now.sync, words));
    last = now;
    draw();
  });
  return { draw, stop };
}

/** Draws the page that deletes an account into `body`. */
export function deletePage(body: HTMLElement, ctx: AboutCtx, { ridge, words }: AccountPageOptions): OwnPage {
  const doc = body.ownerDocument;
  const { kept } = words;
  let failed: string | null = null;
  let busy = false;
  let deleted = false;
  /** The account the page opened on. If another tab signs somebody else in, the button here is not for them. */
  const opened = ctx.account.state();
  const account = opened.status === 'signed-in' ? opened.id : null;
  const stillTheirs = () => {
    const now = ctx.account.state();
    return now.status === 'signed-in' && now.id === account;
  };

  function draw() {
    if (deleted) {
      body.innerHTML = `<h1 class="title79">Account deleted</h1>${places(ridge(), 'off', 'unseen', `Your account is deleted, and ${words.device} keeps its progress`, words)}${says(`Your progress is still ${kept}.`)}`;
      body.append(pillLink(doc, { label: 'Done', wide: true, id: 'done', href: ctx.nav.href({ name: 'about' }) }));
      return;
    }
    body.innerHTML = `<h1 class="title79">Delete your account?</h1>${places(ridge(), 'cut', 'goes', `Deleting takes your account and leaves ${words.device}'s progress`, words)}${says(`This deletes your account and the copy of your progress kept with it. Progress ${kept} stays. Your other devices keep theirs too, and are signed out.`)}`;
    const button = pill(doc, { label: busy ? 'Deleting' : 'Delete account', wide: true, id: 'delete', disabled: busy });
    button.classList.add('del97');
    body.append(button);
    // What went wrong sits by the button it is about. Until then, what the tap leads to does.
    body.insertAdjacentHTML('beforeend', failed ? said(failed, false) : '<p class="note79">Apple will ask you to sign in once more first.</p>');
  }

  body.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target?.closest('#delete') || busy) return;
    busy = true;
    failed = null;
    draw();
    void ctx.account.remove().then((result) => {
      busy = false;
      deleted = result.ok;
      failed = result.ok ? null : removeSaid(result.why);
      if (ctx.signal.aborted) return;
      // Signed out, or somebody else signed in, from another tab while the delete ran: there is no account here to try again on.
      if (!deleted && !stillTheirs()) return ctx.nav.go({ name: 'about', params: { page: 'account' } }, { replace: true });
      draw();
      if (deleted) ctx.live.say(`Account deleted. Your progress is still ${kept}.`);
      else if (failed) ctx.live.say(failed, 'assertive');
    });
  }, { signal: ctx.signal });

  // The tap that deletes opens the way in again, and must wait for nothing, so the code it needs is asked for as the page opens.
  ctx.account.prepare();
  draw();
  // Signed out from under the page, in another tab or by the server: there is no account here to delete, so the account's page takes over.
  const stop = ctx.account.subscribe(() => {
    if (!deleted && !busy && !stillTheirs()) ctx.nav.go({ name: 'about', params: { page: 'account' } }, { replace: true });
  });
  return { draw, stop };
}
