/**
 * Settings, behind You's gear: what a learner rarely needs. The daily reminder, in the app.
 * The backup code, out and back in. On the site, the iPhone app's page in the App Store. With an account, Sign out and Delete account. Without one, Start over. At the
 * foot, small: the credits, an address to write to, and the build.
 *
 * Each row opens a page with one job. Sign out and Delete account each open a page that
 * says what the tap leaves and what it takes, and asks once. The page is plain rows, so
 * nothing here needs explaining twice.
 */
import type { Cancel, Mount } from '../core/controller';
import type { Handoff } from '../core/handoff';
import type { RestoreResult, StoreProblem } from '../core/storage';
import type { CourseSpec } from '../engine/course';
import { appleButton, watchApple } from '../offer/apple';
import { savedOf, savedSaid } from '../offer/saved';
import type { Saved } from '../offer/saved';
import { ASKS_AGAIN, CANCEL, DANGER_ZONE, ERASED, ERASE_FAILED, SIGNED_OUT, START_OVER, START_OVER_TITLE, SIGNED_IN, UNDELETED, placeName, placeOn, removeLine, removeSaid, signOutLine, signOutSaid, startOverLine } from '../offer/words';
import type { Place } from '../offer/words';
import { esc, pill, pillLink, round } from '../shell/parts';
import { HOME } from '../shell/routes';
import type { AppRoute, SettingsRoute } from '../shell/routes';
import { keepFocus } from '../tabs';
import { reminderPage, reminderValue } from './reminder';

export interface SettingsOptions {
  readonly course: CourseSpec;
  /** The short commit this build was made from. */
  readonly build: string;
  /** Where a learner writes to. */
  readonly contact: string;
  /** Puts text on the clipboard and says whether it got there. Called inside the tap, since a browser copies nowhere else. */
  readonly copy: (text: string) => Promise<boolean>;
  /** Where progress is kept: a browser's storage, or the app on an iPhone. Left out, a browser. */
  readonly place?: Place;
  /** True in a build that has the privacy page, which links to it from the foot. */
  readonly privacy?: string;
  /** The iPhone app's page in the App Store, on the site. The app itself has no row for it. */
  readonly appStore?: string;
  /** Words for the screen after an action: the first page after an erase, or You after a delete. */
  readonly said?: Handoff<string>;
}

/** How long the button says Copied, in ms. */
export const COPIED_FOR = 2400;

const TICK = '<svg width="16" height="16" viewBox="0 0 22 22" aria-hidden="true"><path d="M5 11.5l4 4 8-9" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CHEVRON = '<svg class="go79" width="8" height="14" viewBox="0 0 8 14" aria-hidden="true"><path d="M1 1l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** What the backup code's page says over the Copy button. Where the code goes back in is the same page, lower down, so it is named. */
export const KEEP = 'The button copies a code that holds your progress. Keep it in your notes. Pasted under Restore from a code, on any device, it brings your progress back.';
/**
 * What the page for a learner who has played before says: before signing in, while their
 * account is looked at, when it holds nothing, and when it couldn't be reached.
 */
export const PLAYED = {
  ask: 'Sign in to bring back what you saved to your account.',
  wait: 'Bringing your progress back.',
  none: 'Nothing is saved to this account yet.',
  away: "Couldn't reach your account. Check your connection. Your progress comes back when it can.",
} as const;
/** What it says with nothing saved: there is nothing to copy, only a code to bring in. */
export const bringSaid = (place: Place): string => `Paste a backup code to bring your progress to ${placeName(place)}.`;

/** What the page says after a code is pasted. */
export function restoreSaid(result: RestoreResult, saved: Saved, problem: StoreProblem | null = null, place: Place = 'browser'): { readonly text: string; readonly good: boolean } {
  const here = placeName(place).replace(/^t/, 'T');
  // The code was read, and nothing kept it. Saying Restored would be untrue after a reload.
  if (result.ok && problem === 'write-failed') return { good: false, text: `${here} couldn't save it. Free some storage space, then paste the code again.` };
  // A newer build's text is saved here, and this page leaves it alone. The newer build loads on a reload and keeps the code.
  if (result.ok && problem === 'newer-build') return { good: false, text: 'A newer Ridgesong saved your progress here. Reload this page, then paste the code again.' };
  if (!result.ok) {
    return result.reason === 'newer-build'
      ? { good: false, text: 'That code is from a newer Ridgesong. Reload this page, then paste it again.' }
      : { good: false, text: "That isn't a backup code. Copy the whole code, then paste it again." };
  }
  if (result.added === 0) return { good: true, text: `Nothing new in that code. ${here} already has it.` };
  return { good: true, text: `Restored: ${savedSaid(saved)}.` };
}

/** A row: its name, and at its end a value and the arrow. `id` is how the keyboard's place is found again after the rows are drawn again. */
export const rowMarkup = (id: string, label: string, href: string, value = ''): string =>
  `<a class="row79" id="${esc(id)}" href="${esc(href)}"><span><b>${esc(label)}</b></span>${value ? `<span class="val96">${esc(value)}${CHEVRON}</span>` : CHEVRON}</a>`;

/** The foot: the links a learner rarely needs, small, and the build. */
export function footMarkup(links: readonly { readonly label: string; readonly href: string }[], build: string): string {
  return `<p class="foot99">${links.map(({ label, href }) => `<a id="foot-${esc(label.toLowerCase())}" href="${esc(href)}">${esc(label)}</a>`).join('')}<span>Build ${esc(build)}</span></p>`;
}

/** A page that asks once before it acts: what the tap leaves and takes, the button, and Cancel. `said` is what went wrong the last time. */
export function confirmMarkup({ title, line, said = '', note = '' }: { readonly title: string; readonly line: string; readonly said?: string; readonly note?: string }): string {
  return `<h1 class="title79">${esc(title)}</h1><p class="lead79">${esc(line)}</p>${note ? `<p class="lead79" id="asks">${esc(note)}</p>` : ''}<div class="two99"></div>${said ? `<p class="said79 bad" id="said">${esc(said)}</p>` : ''}`;
}

export function settingsMount(options: SettingsOptions): Mount<SettingsRoute, AppRoute> {
  const { course, build, contact, place = 'browser', privacy, appStore, said: arrival } = options;
  return (el, ctx) => {
    const doc = el.ownerDocument;
    const page = ctx.route.params?.page;
    const signedIn = () => ctx.account.state().status === 'signed-in';
    const toSettings: AppRoute = { name: 'settings' };
    // Only a signed-in learner has an account to leave or delete.
    if (((page === 'signout' || page === 'delete') && !signedIn()) || (page === 'startover' && (signedIn() || ctx.account.state().status === 'signing-in' || (ctx.store.carried().length === 0 && ctx.store.problem() === null)))) {
      ctx.nav.go(toSettings, { replace: true });
      return () => {};
    }
    let timers: Cancel[] = [];
    // The code is made ahead of the tap. A copy that waits on anything is refused by Safari.
    let code: string | null = null;
    const make = () => void ctx.store.backupCode().then((made) => {
      if (!ctx.signal.aborted) code = made;
    });
    /** True on the page a code is pasted into, so a change to what is saved doesn't redraw the box being typed in. */
    const pasting = page === 'backup';
    /** True when the page opened with nothing saved. It keeps that layout after a restore, so nothing moves under the learner. */
    const startedEmpty = ctx.store.events(course.id).length === 0 && ctx.store.name() === '';
    let said: { readonly text: string; readonly good: boolean } | null = null;
    let restored = false;
    let restoring = false;
    let copyFailed = false;
    let stopReminder: (() => void) | null = null;
    /** True once the page is on its way to another. A move back takes a moment, and nothing is drawn, followed, or asked for twice in it. */
    let leaving = false;
    /** Leaves a page whose account is gone from under it, once: back, to Settings under it. */
    const away = () => {
      if (leaving) return;
      leaving = true;
      ctx.nav.back();
    };
    /** True while a sign-out or a delete is under way, and what the last one said went wrong. */
    let busy = false;
    let failed: string | null = null;
    /** Whether the delete page, as drawn, says the way in will be shown once more. */
    let noted = false;
    /** The account a page that acts on one opened for. If another tab signs somebody else in, the button is not for them. */
    const opened = ctx.account.state();
    const stillTheirs = () => {
      const now = ctx.account.state();
      return opened.status === 'signed-in' && now.status === 'signed-in' && now.id === opened.id;
    };

    const make$ = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] => {
      const made = doc.createElement(tag);
      if (className) made.className = className;
      if (text !== undefined) made.textContent = text;
      return made;
    };

    /** Copy. Where a copy is refused, the code itself, to select by hand. */
    const backup = (): HTMLElement => {
      const box = make$('div', 'save79');
      box.append(pill(doc, { label: 'Copy backup code', wide: true, id: 'copy' }));
      if (copyFailed && code !== null) {
        const text = make$('textarea', 'code79');
        text.id = 'code-out';
        text.readOnly = true;
        text.rows = 3;
        text.value = code;
        text.setAttribute('aria-label', 'Your backup code');
        box.append(make$('p', 'note79', "Copying didn't work here. Select all of this and copy it."), text);
      }
      return box;
    };

    /**
     * The box a code is pasted into, its button, and what came of it. A code that added
     * something leaves its result where the box was, so the button under it stays put.
     */
    const restore = (): HTMLElement => {
      const box = make$('div', 'load79');
      if (restored && said) {
        const done = make$('p', 'said79 good done79', said.text);
        done.id = 'said';
        box.append(done, pillLink(doc, { label: 'Go home', wide: true, id: 'home', href: ctx.nav.href(HOME) }));
        return box;
      }
      const text = make$('textarea', 'code79');
      text.id = 'code';
      text.rows = 3;
      // A code adds to what is here. With something saved, the box says so, since Restore can read as replace.
      text.placeholder = startedEmpty ? 'Paste a backup code' : "Paste a backup code. It adds to what's saved here.";
      text.setAttribute('aria-label', 'Backup code');
      text.autocapitalize = 'off';
      text.spellcheck = false;
      text.setAttribute('autocomplete', 'off');
      text.setAttribute('autocorrect', 'off');
      box.append(text, pill(doc, { label: 'Restore', wide: true, id: 'restore', disabled: true }));
      if (said) {
        const line = make$('p', `said79${said.good ? ' good' : ' bad'}`, said.text);
        line.id = 'said';
        box.append(line);
      }
      return box;
    };

    const top = (): HTMLElement => {
      const row = make$('div', 'ltop');
      row.append(round(doc, { label: 'Back', icon: 'back', id: 'back' }));
      return row;
    };

    /** The two buttons of a page that asks once. */
    const two = (body: HTMLElement, act: HTMLButtonElement) => {
      act.disabled = busy;
      body.querySelector('.two99')?.append(act, pill(doc, { label: CANCEL, wide: true, ghost: true, id: 'cancel', disabled: busy }));
    };

    /** A page with one job, opened from a row. */
    function subpage(): HTMLElement[] | null {
      const body = make$('div', 'about79');
      if (page === 'backup') {
        // With nothing saved there is nothing to copy, only a code to bring in.
        if (startedEmpty) body.append(make$('h1', 'title79', 'Backup code'), make$('p', 'lead79', bringSaid(place)), restore());
        else body.append(make$('h1', 'title79', 'Backup code'), make$('p', 'lead79', KEEP), backup(), make$('h2', 'h99', 'Restore from a code'), restore());
        return [top(), body];
      }
      if (page === 'reminder' && ctx.reminders.state().permission !== 'unavailable') {
        body.classList.add('rem96');
        stopReminder?.();
        stopReminder = reminderPage(body, ctx, () => ctx.store.events(course.id));
        return [top(), body];
      }
      if (page === 'signout') {
        body.innerHTML = confirmMarkup({ title: 'Sign out?', line: signOutLine(place), said: failed ?? '' });
        two(body, pill(doc, { label: busy ? 'Signing out' : 'Sign out', wide: true, id: 'signout' }));
        return [top(), body];
      }
      if (page === 'startover') {
        body.innerHTML = confirmMarkup({ title: START_OVER_TITLE, line: startOverLine(place), said: failed ?? '' });
        const act = pill(doc, { label: START_OVER, wide: true, id: 'startover' });
        act.classList.add('del99');
        two(body, act);
        return [top(), body];
      }
      if (page === 'delete') {
        noted = ctx.account.asksAgain();
        body.innerHTML = confirmMarkup({ title: 'Delete your account?', line: removeLine(place), said: failed ?? '', note: noted ? ASKS_AGAIN : '' });
        const act = pill(doc, { label: busy ? 'Deleting' : 'Delete account', wide: true, id: 'delete' });
        act.classList.add('del99');
        two(body, act);
        return [top(), body];
      }
      // For a learner who has played before, from the app's first page: their account, or a backup code.
      if (page === 'played' && ctx.account.state().status !== 'unavailable') {
        const state = ctx.account.state();
        const backup = () => pillLink(doc, { label: 'I have a backup code', wide: true, ghost: true, id: 'to-backup', href: ctx.nav.href({ name: 'settings', params: { page: 'backup' } }) });
        const onward = (label: string) => pillLink(doc, { label, wide: true, id: 'onward', href: ctx.nav.href(HOME) });
        const title = '<h1 class="title79">Played before?</h1>';
        if (state.status !== 'signed-in') {
          body.innerHTML = `${title}<p class="lead79">${PLAYED.ask}</p><div class="two99">${appleButton(state.status === 'signing-in' || busy)}</div>${failed ? `<p class="said79 bad" id="said">${esc(failed)}</p>` : ''}`;
          body.querySelector('.two99')?.append(backup());
          return [top(), body];
        }
        // Signed in. While the first look at the account is under way there is nothing to do but wait. After it, the page
        // says how it came out, and never sends a learner on with no word: the first visit would look as if nothing happened.
        const waiting = state.sync === 'starting';
        const reached = state.sync === 'ok';
        // Until the first visit is over there are no tabs, and so no gear. Signing out and deleting the account are in Settings, so this is the way there.
        const foot = `<p class="foot99"><a id="foot-settings" href="${esc(ctx.nav.href({ name: 'settings' }))}">Settings</a>${privacy ? `<a id="foot-privacy" href="${esc(privacy)}">Privacy</a>` : ''}</p>`;
        body.innerHTML = `${title}<p class="lead79" id="played-said">${waiting ? PLAYED.wait : reached ? PLAYED.none : PLAYED.away}</p><div class="two99"></div>${waiting ? '' : foot}`;
        if (!waiting) body.querySelector('.two99')?.append(onward(reached ? 'Get started' : 'Go on for now'), backup());
        return [top(), body];
      }
      return null;
    }

    function settings(): HTMLElement[] {
      const body = make$('div', 'about79');
      const reminder = ctx.reminders.state();
      const to = (name: string) => ctx.nav.href({ name: 'settings', params: { page: name } });
      const rows = [
        // The daily reminder is the app's. A browser has none to set.
        ...(reminder.permission === 'unavailable' ? [] : [rowMarkup('row-reminder', 'Daily reminder', to('reminder'), reminderValue(reminder))]),
        rowMarkup('row-backup', 'Backup code', to('backup')),
        ...(appStore ? [rowMarkup('row-app', 'iPhone app', appStore, 'App Store')] : []),
        ...(signedIn() ? [rowMarkup('row-signout', 'Sign out', to('signout'), SIGNED_IN)] : []),
      ];
      const danger = signedIn() ? rowMarkup('row-delete', 'Delete account', to('delete')) : ctx.account.state().status !== 'signing-in' && (ctx.store.carried().length > 0 || ctx.store.problem() !== null) ? rowMarkup('row-startover', START_OVER, to('startover')) : '';
      const links = [...(privacy ? [{ label: 'Privacy', href: privacy }] : []), { label: 'Credits', href: ctx.nav.href({ name: 'credits' }) }, { label: 'Contact', href: `mailto:${contact}` }];
      body.innerHTML = `<h1 class="title79">Settings</h1><nav class="rows79" aria-label="Settings">${rows.join('')}</nav>${danger ? `<h2 class="h99">${DANGER_ZONE}</h2><nav class="rows79" aria-label="${DANGER_ZONE}">${danger}</nav>` : ''}${footMarkup(links, build)}`;
      return [top(), body];
    }

    /** Draws the page again, and keeps the keyboard's place on the control it was on: the account and the reminder change under an open page. */
    const draw = () => keepFocus(el, paint);
    function paint() {
      const typed = el.querySelector<HTMLTextAreaElement>('#code')?.value ?? '';
      el.replaceChildren(...(subpage() ?? settings()));
      const text = el.querySelector<HTMLTextAreaElement>('#code');
      if (text && typed && !restored) {
        text.value = typed;
        el.querySelector<HTMLButtonElement>('#restore')?.removeAttribute('disabled');
      }
    }

    async function onCopy(button: HTMLButtonElement) {
      // Made ahead in every case but a tap in the first instant, which waits and may then be refused.
      const text = code ?? (await ctx.store.backupCode());
      code = text;
      const ok = await options.copy(text);
      if (ctx.signal.aborted) return;
      if (!ok) {
        copyFailed = true;
        draw();
        el.querySelector<HTMLTextAreaElement>('#code-out')?.select();
        ctx.live.say("Copying didn't work here. Select all of the code and copy it.");
        return;
      }
      copyFailed = false;
      button.classList.add('done79');
      button.innerHTML = `${TICK}Copied`;
      ctx.live.say(`Backup code copied. Keep it somewhere other than ${placeName(place)}, like in your notes.`);
      timers.forEach((cancel) => cancel());
      timers = [ctx.clock.after(COPIED_FOR, () => {
        button.classList.remove('done79');
        button.textContent = 'Copy backup code';
      })];
    }

    async function onRestore() {
      const text = el.querySelector<HTMLTextAreaElement>('#code')?.value.trim() ?? '';
      const button = el.querySelector<HTMLButtonElement>('#restore');
      // One at a time: a second tap while the first is still reading would answer Nothing new over it.
      if (!text || restoring) return;
      restoring = true;
      if (button) button.disabled = true;
      let result: RestoreResult;
      try {
        result = await ctx.store.restore(text);
      } finally {
        restoring = false;
      }
      if (ctx.signal.aborted) return;
      const problem = ctx.store.problem();
      said = restoreSaid(result, savedOf(ctx, course), problem, place);
      restored = result.ok && result.added > 0 && problem !== 'write-failed' && problem !== 'newer-build';
      draw();
      ctx.live.say(said.text, result.ok ? 'polite' : 'assertive');
      if (!restored) el.querySelector<HTMLTextAreaElement>('#code')?.focus({ preventScroll: true });
    }

    /**
     * On the page for a learner who has played before, once they are in: goes on when there
     * is somewhere to go, and says whether it did. With progress on the device, home shows
     * it. A device whose progress was saved to another account brings nothing down until the
     * learner says it may be added, so that one goes to You, which asks. With nothing here,
     * the page stays and says why: the account holds nothing, or couldn't be reached.
     */
    const arrived = (): boolean => {
      const now = ctx.account.state();
      if (page !== 'played' || leaving || now.status !== 'signed-in' || now.sync === 'starting') return false;
      const to: AppRoute | null = now.sync === 'asking' || now.sync === 'leaving' ? { name: 'you' } : now.sync === 'ok' && ctx.store.events(course.id).length > 0 ? HOME : null;
      if (!to) return false;
      leaving = true;
      ctx.nav.go(to, { replace: true });
      return true;
    };
    /** One tap at a time on a page that acts on the account. */
    const during = (work: () => Promise<void>) => {
      if (busy) return;
      busy = true;
      failed = null;
      draw();
      void work().finally(() => {
        if (leaving) return;
        busy = false;
        if (!ctx.signal.aborted) draw();
      });
    };
    /**
     * Goes to You, which says `words` as it arrives. Back to the You this came from, where
     * there is one, so Settings and this page are under it no more: Back from You must never
     * open the page that asked, for an account that is gone.
     */
    const toYou = (words: string) => {
      leaving = true;
      arrival?.leave(words);
      ctx.nav.back({ name: 'you' });
    };
    const toFirst = (words: string) => {
      leaving = true;
      arrival?.leave(words);
      ctx.nav.go({ name: 'first' }, { replace: true, afterErase: true });
    };
    const onSignOut = () => during(async () => {
      const result = await ctx.account.signOutAndErase();
      if (result.ok && result.erased) return toFirst(SIGNED_OUT);
      if (ctx.signal.aborted) return;
      if (!result.ok) {
        failed = signOutSaid(result.why);
        ctx.live.say(failed, 'assertive');
        return;
      }
      leaving = true;
      ctx.nav.back({ name: 'you' });
    });
    const onStartOver = () => during(async () => {
      if (signedIn() || ctx.account.state().status === 'signing-in') return away();
      try {
        if (await ctx.store.erase()) return toFirst(ERASED);
        if (!ctx.signal.aborted) { failed = ERASE_FAILED; ctx.live.say(failed, 'assertive'); }
      } catch {
        failed = ERASE_FAILED;
        ctx.live.say(failed, 'assertive');
      }
    });
    const onDelete = () => during(async () => {
      const result = await ctx.account.remove();
      if (ctx.signal.aborted) return;
      if (result.ok) return toYou(`Account deleted. Your progress is still ${placeOn(place)}.`);
      const now = ctx.account.state();
      // The session ended with the delete unfinished. Nobody is signed in, and You says so by the button that signs in.
      if (now.status === 'signed-out' && now.undeleted) return toYou(UNDELETED);
      // Signed out, or somebody else signed in, from another tab while the delete ran: there is no account here to try again on.
      if (!stillTheirs()) return away();
      failed = removeSaid(result.why);
      if (failed) ctx.live.say(failed, 'assertive');
    });

    el.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('#back') || target?.closest('#cancel')) return ctx.nav.back();
      const copy = target?.closest<HTMLButtonElement>('#copy');
      if (copy) return void onCopy(copy);
      if (target?.closest('#restore')) return void onRestore();
      if (target?.closest('#signout')) return onSignOut();
      if (target?.closest('#delete')) return onDelete();
      if (target?.closest('#startover')) return onStartOver();
    }, { signal: ctx.signal });
    el.addEventListener('input', (event) => {
      if (!(event.target instanceof HTMLTextAreaElement) || event.target.id !== 'code') return;
      const button = el.querySelector<HTMLButtonElement>('#restore');
      if (button) button.disabled = event.target.value.trim() === '';
    }, { signal: ctx.signal });
    if (page === 'played') {
      watchApple(el, ctx, (now) => {
        busy = now;
        if (now) failed = null;
        draw();
      }, (_result, why) => {
        failed = why;
        // A sign-in that changed nothing brings no news to wait for, so the page looks now.
        if (!arrived()) draw();
      });
    }
    // The tap that deletes opens the way in again, and must wait for nothing, so the code it needs is asked for as the page opens.
    if (page === 'delete') ctx.account.prepare();

    // Signed in already, with progress here or a question to answer: there is nothing for this page to do.
    if (arrived()) return () => {};
    make();
    draw();
    const unsubscribe = ctx.store.subscribe(() => {
      // What the account holds has come down.
      if (arrived()) return;
      make();
      // What is saved changed under the page, in another tab or by a restore. A box being typed in is left alone, and so is the reminder's page, which draws itself.
      if (!pasting && page !== 'reminder') draw();
    });
    const stopAccount = ctx.account.subscribe(() => {
      if (leaving) return;
      // Signed out from under a page that acts on the account, in another tab or by the server: there is no account here to act on.
      // Back, to Settings under it. Putting Settings in this page's place would leave two of it, and Back would seem to do nothing.
      if (page === 'startover' && !busy && (signedIn() || ctx.account.state().status === 'signing-in')) return away();
      if ((page === 'signout' || page === 'delete') && !busy && !stillTheirs()) return away();
      if (page === 'played' && arrived()) return;
      // The account's two rows follow the account.
      if (page === undefined || page === 'played') draw();
      // The delete page is drawn again only for its note, which can come a moment after the page when the server's side is still loading.
      else if (page === 'delete' && ctx.account.asksAgain() !== noted) draw();
    });
    // The row's value follows the reminder, when the system's settings changed it while the app was away.
    const stopRow = page === undefined ? ctx.reminders.subscribe(draw) : () => {};
    return () => {
      unsubscribe();
      stopRow();
      stopAccount();
      stopReminder?.();
      timers.forEach((cancel) => cancel());
    };
  };
}
