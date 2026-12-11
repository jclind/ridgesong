/**
 * About: where progress is saved, the backup code out and back in, the credits, and an
 * address to write to. Progress lives in one browser, so this is the page that says so and
 * gives the way to carry it to another.
 *
 * Round 79 has three looks, until one is picked. `scroll` is one page with everything on
 * it. `rows` is a short list, each row opening a page of its own. `card` draws what is
 * saved and puts the two buttons under it. Round 80 adds two that put the card over the
 * rows: `stack`, where every row opens a page, and `quick`, where Copy is on the page itself.
 */
import { cardRidge } from '../cards/ridge';
import type { Cancel, Ctx, Mount } from '../core/controller';
import type { RestoreResult } from '../core/storage';
import { creditsList } from '../credits';
import type { CourseSpec } from '../engine/course';
import { stopNotes } from '../home/ridge';
import { sectionNow } from '../lesson/next';
import { firstVisitOver, lessonsDone } from '../progress/path';
import { streakOn } from '../progress/streak';
import { esc, pill, pillLink, round } from '../shell/parts';
import type { AboutRoute, AppRoute } from '../shell/routes';
import { slotsOf } from '../songbook/slots';

export interface AboutOptions {
  readonly course: CourseSpec;
  /** The short commit this build was made from. */
  readonly build: string;
  /** Where a learner writes to. */
  readonly contact: string;
  /** Puts text on the clipboard and says whether it got there. Called inside the tap, since a browser copies nowhere else. */
  readonly copy: (text: string) => Promise<boolean>;
}

type Look = 'scroll' | 'rows' | 'card' | 'stack' | 'quick';
type AboutCtx = Ctx<AboutRoute, AppRoute>;

/** How long the button says Copied, in ms. */
export const COPIED_FOR = 2400;

const TICK = '<svg width="16" height="16" viewBox="0 0 22 22" aria-hidden="true"><path d="M5 11.5l4 4 8-9" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CHEVRON = '<svg class="go79" width="8" height="14" viewBox="0 0 8 14" aria-hidden="true"><path d="M1 1l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const WHERE = 'Saved in this browser only';
const NONE = 'Nothing is saved in this browser yet';
const KEEP = 'Keep a backup code in your notes, and paste it here or on another device to bring your progress back.';
const COPIED = 'Keep the code outside this browser, like in your notes.';
/** On the page that only copies: where the code goes back in is another page, so it is named. */
const KEEP_HERE = 'Keep this code in your notes. To bring your progress back, paste it under Restore from a code, in any browser.';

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
export function restoreSaid(result: RestoreResult, saved: Saved): { readonly text: string; readonly good: boolean } {
  if (!result.ok) {
    return result.reason === 'newer-build'
      ? { good: false, text: 'That code is from a newer Ridgesong. Reload this page, then paste it again.' }
      : { good: false, text: "That isn't a backup code. Copy the whole code, then paste it again." };
  }
  if (result.added === 0) return { good: true, text: 'Nothing new in that code. This browser already has it.' };
  return { good: true, text: `Restored: ${savedSaid(saved)}.` };
}

export function aboutMount(options: AboutOptions): Mount<AboutRoute, AppRoute> {
  const { course, build, contact } = options;
  return (el, ctx) => {
    const doc = el.ownerDocument;
    const asked = doc.documentElement.dataset['about'];
    const look: Look = asked === 'rows' || asked === 'card' || asked === 'stack' || asked === 'quick' ? asked : 'scroll';
    const page = ctx.route.params?.page;
    let timers: Cancel[] = [];
    // The code is made ahead of the tap. A copy that waits on anything is refused by Safari.
    let code: string | null = null;
    const make = () => void ctx.store.backupCode().then((made) => {
      if (!ctx.signal.aborted) code = made;
    });
    /** True once a code has been pasted in, so the restore box stays open through the redraw that follows. */
    let pasting = page === 'restore';
    /** True when the page opened with nothing saved. It keeps that layout after a restore, so nothing moves under the learner. */
    const startedEmpty = ctx.store.events(course.id).length === 0;
    let copied = false;
    let said: { readonly text: string; readonly good: boolean } | null = null;
    let restored = false;
    let copyFailed = false;

    const empty = () => startedEmpty;
    const make$ = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] => {
      const made = doc.createElement(tag);
      if (className) made.className = className;
      if (text !== undefined) made.textContent = text;
      return made;
    };

    /** Copy, and whatever stands under it. Where a copy is refused, the code itself, to select by hand. */
    const backup = (under?: HTMLElement): HTMLElement => {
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
      if (under) box.append(under);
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

    const foot = (links: readonly HTMLElement[]): HTMLElement => {
      const nav = make$('p', 'foot79');
      const mail = make$('a', '', contact);
      mail.href = `mailto:${contact}`;
      nav.append(...links, mail, make$('span', 'build79', `Build ${build}`));
      return nav;
    };

    const top = (): HTMLElement => {
      const row = make$('div', 'ltop');
      row.append(round(doc, { label: 'Back', icon: 'back', id: 'back' }));
      return row;
    };

    /** The second button of a page that holds both: it opens the restore box where it stands. */
    const second = (label: string): HTMLElement => (pasting ? restore() : pill(doc, { label, wide: true, ghost: true, id: 'paste' }));

    function scroll(): HTMLElement[] {
      const body = make$('div', 'about79');
      const progress = make$('section', 'part79');
      progress.append(make$('h2', '', 'Your progress'));
      if (empty()) {
        pasting = true;
        progress.append(make$('p', 'lead79', `${restored ? WHERE : NONE}.`), restore());
      } else {
        progress.append(make$('p', 'lead79', `${WHERE}. ${KEEP}`), backup(second('Paste a code')));
      }
      const credits = make$('section', 'part79 credits');
      credits.append(make$('h2', '', 'Credits'), creditsList());
      body.append(make$('h1', 'title79', 'About'), progress, credits, foot([]));
      return [top(), body];
    }

    /** A page with one job, opened from a row: the code out, or a code in. */
    function subpage(): HTMLElement[] | null {
      const body = make$('div', 'about79');
      if (page === 'backup') {
        body.append(make$('h1', 'title79', 'Back up progress'), make$('p', 'lead79', KEEP_HERE), backup());
        return [top(), body];
      }
      if (page === 'restore') {
        pasting = true;
        body.append(make$('h1', 'title79', 'Restore from a code'), restore());
        return [top(), body];
      }
      return null;
    }

    const row = (label: string, to: AppRoute, sub?: string): HTMLElement => {
      const link = make$('a', 'row79');
      link.href = ctx.nav.href(to);
      link.innerHTML = `<span><b>${esc(label)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span>${CHEVRON}`;
      return link;
    };
    const mailRow = (): HTMLElement => {
      const mail = make$('a', 'row79');
      mail.href = `mailto:${contact}`;
      mail.innerHTML = `<span><b>Contact</b><small class="mail79">${esc(contact)}</small></span>`;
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

    function rows(): HTMLElement[] {
      const sub = subpage();
      if (sub) return sub;
      const body = make$('div', 'about79');
      body.append(
        make$('h1', 'title79', 'About'),
        list([...(empty() ? [] : [row('Back up progress', toBackup, WHERE)]), row('Restore from a code', toRestore), row('Credits', { name: 'credits' }), mailRow()]),
        make$('p', 'foot79', `Build ${build}`),
      );
      return [top(), body];
    }

    /** What is saved, drawn: the section's ridge and three numbers. With nothing saved, one line holds the numbers' place. */
    const picture = (bare: boolean): HTMLElement => {
      const events = ctx.store.events(course.id);
      const saved = savedOf(ctx, course);
      const section = sectionNow(events, course);
      const box = make$('div', `saved79${restored ? ' new79' : ''}`);
      box.setAttribute('role', 'img');
      box.setAttribute('aria-label', bare ? NONE : `Saved: ${savedSaid(saved)}`);
      box.innerHTML = `${cardRidge(stopNotes(section), { width: 310, height: 96, state: lessonsDone(events, section).size })}
        ${bare ? `<p class="none80">${NONE}</p>` : `<div class="stats"><div class="stat"><b>${saved.lessons}</b><small>${saved.lessons === 1 ? 'lesson' : 'lessons'}</small></div><div class="stat"><b>${saved.cards}</b><small>${saved.cards === 1 ? 'card' : 'cards'}</small></div><div class="stat"><b>${saved.streak}</b><small>day streak</small></div></div>`}`;
      return box;
    };

    function card(): HTMLElement[] {
      const body = make$('div', 'about79 card79');
      const credits = make$('a', '', 'Credits');
      credits.href = ctx.nav.href({ name: 'credits' });
      if (empty()) pasting = true;
      // The line under the picture says where it is saved, and after a copy, what to do with the code.
      const where = make$('p', 'where79', copied ? COPIED : empty() && !restored ? NONE : WHERE);
      where.id = 'where';
      body.append(make$('h1', 'title79', 'Your progress'), picture(false), where, empty() ? restore() : backup(second('I have a code')), foot([credits]));
      return [top(), body];
    }

    /** Round 80: the card over the rows. `quick` keeps Copy on this page, and `stack` gives it a row. */
    function stack(quick: boolean): HTMLElement[] {
      const sub = subpage();
      if (sub) return sub;
      const body = make$('div', 'about79 card79 stack80');
      const bare = empty();
      const parts: HTMLElement[] = [make$('h1', 'title79', 'About'), picture(bare)];
      // With Copy on the page, a line over it says where progress is, and after a copy, what to do with the code. Without, the row says it.
      if (!bare && quick) {
        const where = make$('p', 'where79', copied ? COPIED : WHERE);
        where.id = 'where';
        parts.push(where, backup());
      }
      parts.push(
        list([...(bare || quick ? [] : [row('Back up progress', toBackup, WHERE)]), row('Restore from a code', toRestore), row('Credits', { name: 'credits' }), mailRow()]),
        make$('p', 'foot79', `Build ${build}`),
      );
      body.append(...parts);
      return [top(), body];
    }

    function draw() {
      const typed = el.querySelector<HTMLTextAreaElement>('#code')?.value ?? '';
      el.replaceChildren(...(look === 'rows' ? rows() : look === 'card' ? card() : look === 'stack' || look === 'quick' ? stack(look === 'quick') : scroll()));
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
      copied = true;
      button.classList.add('done79');
      button.innerHTML = `${TICK}Copied`;
      const where = el.querySelector<HTMLElement>('#where');
      if (where) where.textContent = COPIED;
      ctx.live.say('Backup code copied. Keep it outside this browser, like in your notes.');
      timers.forEach((cancel) => cancel());
      timers = [ctx.clock.after(COPIED_FOR, () => {
        button.classList.remove('done79');
        button.textContent = 'Copy backup code';
      })];
    }

    async function onRestore() {
      const text = el.querySelector<HTMLTextAreaElement>('#code')?.value.trim() ?? '';
      if (!text) return;
      const result = await ctx.store.restore(text);
      if (ctx.signal.aborted) return;
      said = restoreSaid(result, savedOf(ctx, course));
      restored = result.ok && result.added > 0;
      draw();
      ctx.live.say(said.text, result.ok ? 'polite' : 'assertive');
      if (!restored) el.querySelector<HTMLTextAreaElement>('#code')?.focus({ preventScroll: true });
    }

    el.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('#back')) return ctx.nav.back();
      const copy = target?.closest<HTMLButtonElement>('#copy');
      if (copy) return void onCopy(copy);
      if (target?.closest('#paste')) {
        pasting = true;
        draw();
        return el.querySelector<HTMLTextAreaElement>('#code')?.focus();
      }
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
      // What is saved changed under the page, in another tab or by a restore. A box being typed in is left alone.
      if (!pasting) draw();
    });
    return () => {
      unsubscribe();
      timers.forEach((cancel) => cancel());
    };
  };
}
