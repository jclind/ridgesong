/**
 * About: where progress is saved, the backup code out and back in, the credits, and an
 * address to write to. Progress lives in one browser, so this is the page that says so and
 * gives the way to carry it to another.
 *
 * The page is a picture of what is saved over a short list. Each row opens a page with one
 * job: the code out, a code in, the credits. The address to write to is the last row.
 */
import { cardRidge } from '../cards/ridge';
import type { Cancel, Ctx, Mount } from '../core/controller';
import type { RestoreResult, StoreProblem } from '../core/storage';
import type { CourseSpec } from '../engine/course';
import { stopNotes } from '../home/ridge';
import { sectionNow } from '../lesson/next';
import { firstVisitOver, lessonsDone } from '../progress/path';
import { streakOn } from '../progress/streak';
import { esc, pill, pillLink, round } from '../shell/parts';
import type { AboutRoute, AppRoute } from '../shell/routes';
import { slotsOf } from '../songbook/slots';
import { accountPage, accountValue, deletePage, savedInAccount } from './account';
import type { OwnPage, Ridge } from './account';
import { reminderPage, reminderValue } from './reminder';

export interface AboutOptions {
  readonly course: CourseSpec;
  /** The short commit this build was made from. */
  readonly build: string;
  /** Where a learner writes to. */
  readonly contact: string;
  /** Puts text on the clipboard and says whether it got there. Called inside the tap, since a browser copies nowhere else. */
  readonly copy: (text: string) => Promise<boolean>;
  /** Where progress is kept: a browser's storage, or the app on a phone. Left out, a browser. */
  readonly place?: Place;
}

export type Place = 'browser' | 'phone';

type AboutCtx = Ctx<AboutRoute, AppRoute>;

/** How long the button says Copied, in ms. */
export const COPIED_FOR = 2400;

const TICK = '<svg width="16" height="16" viewBox="0 0 22 22" aria-hidden="true"><path d="M5 11.5l4 4 8-9" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CHEVRON = '<svg class="go79" width="8" height="14" viewBox="0 0 8 14" aria-hidden="true"><path d="M1 1l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** What the page says about where progress is kept. `keep` is over the Copy button: where the code goes back in is another page, so it is named. */
const WORDS: Readonly<Record<Place, { readonly where: string; readonly none: string; readonly keep: string; readonly here: string; readonly away: string; readonly kept: string }>> = {
  browser: {
    where: 'Saved in this browser only',
    kept: 'in this browser',
    none: 'Nothing is saved in this browser yet',
    keep: 'Keep this code in your notes. To bring your progress back, paste it under Restore from a code, in any browser.',
    here: 'This browser',
    away: 'this browser',
  },
  phone: {
    where: 'Saved on this phone only',
    kept: 'on this phone',
    none: 'Nothing is saved on this phone yet',
    keep: 'Keep this code in your notes. To bring your progress back, paste it under Restore from a code, in the app or any browser.',
    here: 'This phone',
    away: 'the app',
  },
};

/** What is saved, in the three numbers a learner knows it by. */
export interface Saved {
  readonly lessons: number;
  readonly cards: number;
  readonly streak: number;
}

export function savedOf(ctx: Pick<AboutCtx, 'store'>, course: CourseSpec): Saved {
  const events = ctx.store.events(course.id);
  const today = ctx.store.today();
  const lessons = course.sections.reduce((sum, section) => sum + lessonsDone(events, section).size, 0);
  // Before the first visit ends there is no card, though the songbook's list starts with its tune.
  const cards = course.warmup && !firstVisitOver(events) ? 0 : slotsOf(events, course, today).filter((slot) => slot.kind === 'earned').length;
  return { lessons, cards, streak: streakOn(events, today).current };
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** The three numbers as words, for the line after a restore and for a screen reader. */
export const savedSaid = ({ lessons, cards, streak }: Saved) => `${count(lessons, 'lesson')}, ${count(cards, 'card')}, a ${streak} day streak`;

/** What the page says after a code is pasted. */
export function restoreSaid(result: RestoreResult, saved: Saved, problem: StoreProblem | null = null, place: Place = 'browser'): { readonly text: string; readonly good: boolean } {
  const { here } = WORDS[place];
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

export function aboutMount(options: AboutOptions): Mount<AboutRoute, AppRoute> {
  const { course, build, contact, place = 'browser' } = options;
  const { where: WHERE, none: NONE, keep: KEEP, away, here, kept } = WORDS[place];
  const words = { here, device: here.toLowerCase(), kept };
  return (el, ctx) => {
    const doc = el.ownerDocument;
    const page = ctx.route.params?.page;
    let timers: Cancel[] = [];
    // The code is made ahead of the tap. A copy that waits on anything is refused by Safari.
    let code: string | null = null;
    const make = () => void ctx.store.backupCode().then((made) => {
      if (!ctx.signal.aborted) code = made;
    });
    /** True on the page a code is pasted into, so a change to what is saved doesn't redraw the box being typed in. */
    const pasting = page === 'restore';
    /** True when the page opened with nothing saved. It keeps that layout after a restore, so nothing moves under the learner. */
    const startedEmpty = ctx.store.events(course.id).length === 0;
    let said: { readonly text: string; readonly good: boolean } | null = null;
    let restored = false;
    let restoring = false;
    let copyFailed = false;
    let stopReminder: (() => void) | null = null;
    /** The account's page or the page that deletes one, once drawn. Each draws itself from then on. */
    let own: OwnPage | null = null;
    /** The learner's place on the section's ridge, for the account's drawing. */
    const ridgeNow = (): Ridge => {
      const events = ctx.store.events(course.id);
      const section = sectionNow(events, course);
      return { notes: stopNotes(section), done: lessonsDone(events, section).size };
    };
    const hasAccounts = () => ctx.account.state().status !== 'unavailable';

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
        box.append(done, pillLink(doc, { label: 'Go home', wide: true, id: 'home', href: ctx.nav.href({ name: 'home' }) }));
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

    /** A page with one job, opened from a row: the code out, or a code in. */
    function subpage(): HTMLElement[] | null {
      const body = make$('div', 'about79');
      if (page === 'backup') {
        body.append(make$('h1', 'title79', 'Back up progress'), make$('p', 'lead79', KEEP), backup());
        return [top(), body];
      }
      if (page === 'restore') {
        body.append(make$('h1', 'title79', 'Restore from a code'), restore());
        return [top(), body];
      }
      if (page === 'reminder' && ctx.reminders.state().permission !== 'unavailable') {
        body.classList.add('rem96');
        stopReminder?.();
        stopReminder = reminderPage(body, ctx, () => ctx.store.events(course.id));
        return [top(), body];
      }
      if (page === 'account' && hasAccounts()) {
        own = accountPage(body, ctx, { ridge: ridgeNow, words });
        return [top(), body];
      }
      // Only a signed-in learner has an account to delete.
      if (page === 'delete' && ctx.account.state().status === 'signed-in') {
        own = deletePage(body, ctx, { ridge: ridgeNow, words });
        return [top(), body];
      }
      return null;
    }

    const row = (label: string, to: AppRoute, sub?: string, value?: string): HTMLElement => {
      const link = make$('a', 'row79');
      link.href = ctx.nav.href(to);
      link.innerHTML = `<span><b>${esc(label)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span>${value ? `<span class="val96">${esc(value)}${CHEVRON}</span>` : CHEVRON}`;
      return link;
    };
    /** The address to write to: its name where a row's name goes, and the address where a row's arrow goes. */
    const mailRow = (): HTMLElement => {
      const mail = make$('a', 'row79');
      mail.href = `mailto:${contact}`;
      mail.innerHTML = `<span><b>Contact</b></span><small class="mail80">${esc(contact)}</small>`;
      return mail;
    };
    const list = (links: readonly HTMLElement[]): HTMLElement => {
      const nav = make$('nav', 'rows79');
      nav.setAttribute('aria-label', 'About');
      nav.append(...links);
      return nav;
    };
    const toBackup: AppRoute = { name: 'about', params: { page: 'backup' } };
    const toRestore: AppRoute = { name: 'about', params: { page: 'restore' } };
    const toReminder: AppRoute = { name: 'about', params: { page: 'reminder' } };
    const toAccount: AppRoute = { name: 'about', params: { page: 'account' } };
    /** The account's row, in a build that has accounts. */
    const accountRow = (): HTMLElement[] => (hasAccounts() ? [row('Account', toAccount, undefined, accountValue(ctx.account.state()))] : []);
    /** The daily reminder's row, in the app only. */
    const reminderRow = (): HTMLElement[] => {
      const state = ctx.reminders.state();
      return state.permission === 'unavailable' ? [] : [row('Daily reminder', toReminder, undefined, reminderValue(state))];
    };

    /** What is saved, drawn: the section's ridge and three numbers. With nothing saved, one line holds the numbers' place. */
    const picture = (bare: boolean): HTMLElement => {
      const events = ctx.store.events(course.id);
      const saved = savedOf(ctx, course);
      const section = sectionNow(events, course);
      const box = make$('div', 'saved79');
      box.setAttribute('role', 'img');
      box.setAttribute('aria-label', bare ? NONE : `Saved: ${savedSaid(saved)}`);
      box.innerHTML = `${cardRidge(stopNotes(section), { width: 310, height: 96, state: lessonsDone(events, section).size })}
        ${bare ? `<p class="none80">${NONE}</p>` : `<div class="stats"><div class="stat"><b>${saved.lessons}</b><small>${saved.lessons === 1 ? 'lesson' : 'lessons'}</small></div><div class="stat"><b>${saved.cards}</b><small>${saved.cards === 1 ? 'card' : 'cards'}</small></div><div class="stat"><b>${saved.streak}</b><small>day streak</small></div></div>`}`;
      return box;
    };

    function about(): HTMLElement[] {
      const body = make$('div', 'about79');
      const bare = ctx.store.events(course.id).length === 0;
      body.append(
        make$('h1', 'title79', 'About'),
        picture(bare),
        // "This browser only" is said under Back up progress while it is true. Once the account has the progress, the account's row says so.
        list([...accountRow(), ...(bare ? [] : [row('Back up progress', toBackup, savedInAccount(ctx.account.state()) ? undefined : WHERE)]), row('Restore from a code', toRestore), ...reminderRow(), row('Credits', { name: 'credits' }), mailRow()]),
        make$('p', 'foot79', `Build ${build}`),
      );
      return [top(), body];
    }

    function draw() {
      // The account's two pages draw themselves, and keep what a tap on them came to.
      if (own) return own.draw();
      const typed = el.querySelector<HTMLTextAreaElement>('#code')?.value ?? '';
      el.replaceChildren(...(subpage() ?? about()));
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
      ctx.live.say(`Backup code copied. Keep it outside ${away}, like in your notes.`);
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

    el.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('#back')) return ctx.nav.back();
      const copy = target?.closest<HTMLButtonElement>('#copy');
      if (copy) return void onCopy(copy);
      if (target?.closest('#restore')) return void onRestore();
    }, { signal: ctx.signal });
    el.addEventListener('input', (event) => {
      if (!(event.target instanceof HTMLTextAreaElement) || event.target.id !== 'code') return;
      const button = el.querySelector<HTMLButtonElement>('#restore');
      if (button) button.disabled = event.target.value.trim() === '';
    }, { signal: ctx.signal });

    make();
    draw();
    const unsubscribe = ctx.store.subscribe(() => {
      make();
      // What is saved changed under the page, in another tab or by a restore. A box being typed in is left alone, and so is the reminder's page, which draws itself.
      if (!pasting && page !== 'reminder') draw();
    });
    // The row's value and where progress is saved follow the account.
    const stopAccountRow = page === undefined ? ctx.account.subscribe(draw) : () => {};
    // The row's value follows the reminder, when Settings changed it while the app was away.
    const stopRow = page === undefined ? ctx.reminders.subscribe(draw) : () => {};
    return () => {
      unsubscribe();
      stopRow();
      stopAccountRow();
      stopReminder?.();
      own?.stop();
      timers.forEach((cancel) => cancel());
    };
  };
}
