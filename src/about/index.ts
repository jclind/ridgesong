/**
 * About: where progress is saved, the backup code out and back in, the credits, and an
 * address to write to. Progress lives in one browser, so this is the page that says so and
 * gives the way to carry it to another.
 *
 * Round 79 has three looks, until one is picked. `scroll` is one page with everything on
 * it. `rows` is a short list, each row opening a page of its own. `card` draws what is
 * saved and puts the two buttons under it.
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

type Look = 'scroll' | 'rows' | 'card';
type AboutCtx = Ctx<AboutRoute, AppRoute>;

/** How long the button says Copied, in ms. */
export const COPIED_FOR = 2400;

const TICK = '<svg width="16" height="16" viewBox="0 0 22 22" aria-hidden="true"><path d="M5 11.5l4 4 8-9" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CHEVRON = '<svg class="go79" width="8" height="14" viewBox="0 0 8 14" aria-hidden="true"><path d="M1 1l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const WHERE = 'Saved in this browser only';
const KEEP = 'Keep it somewhere outside this browser, like your notes.';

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
      : { good: false, text: "That isn't a whole backup code. Copy all of it, then paste again." };
  }
  if (result.added === 0) return { good: true, text: 'Nothing new in that code. This browser already has it.' };
  return { good: true, text: `Restored: ${savedSaid(saved)}.` };
}

export function aboutMount(options: AboutOptions): Mount<AboutRoute, AppRoute> {
  const { course, build, contact } = options;
  return (el, ctx) => {
    const doc = el.ownerDocument;
    const asked = doc.documentElement.dataset['about'];
    const look: Look = asked === 'rows' || asked === 'card' ? asked : 'scroll';
    const page = ctx.route.params?.page;
    let timers: Cancel[] = [];
    // The code is made ahead of the tap. A copy that waits on anything is refused by Safari.
    let code: string | null = null;
    const make = () => void ctx.store.backupCode().then((made) => {
      if (!ctx.signal.aborted) code = made;
    });
    /** True once a code has been pasted in, so the restore box stays open through the redraw that follows. */
    let pasting = page === 'restore';
    let said: { readonly text: string; readonly good: boolean } | null = null;
    let restored = false;
    let copyFailed = false;

    const empty = () => ctx.store.events(course.id).length === 0;
    const make$ = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] => {
      const made = doc.createElement(tag);
      if (className) made.className = className;
      if (text !== undefined) made.textContent = text;
      return made;
    };

    /**
     * Copy, whatever stands under it, and the line that says what to do with a copied code.
     * The line keeps its room when empty, so nothing below moves.
     */
    const backup = (under?: HTMLElement): HTMLElement => {
      const box = make$('div', 'save79');
      const button = pill(doc, { label: 'Copy backup code', wide: true, id: 'copy' });
      const note = make$('p', 'note79');
      note.id = 'copied';
      box.append(button, ...(under ? [under] : []), note);
      if (copyFailed && code !== null) {
        note.textContent = "Copying didn't work here. Select all of this and copy it.";
        const text = make$('textarea', 'code79');
        text.id = 'code-out';
        text.readOnly = true;
        text.rows = 3;
        text.value = code;
        text.setAttribute('aria-label', 'Your backup code');
        box.append(text);
      }
      return box;
    };

    /** The box a code is pasted into, its button, and what came of it. */
    const restore = (): HTMLElement => {
      const box = make$('div', 'load79');
      const text = make$('textarea', 'code79');
      text.id = 'code';
      text.rows = 3;
      text.placeholder = 'Paste a backup code';
      text.setAttribute('aria-label', 'Backup code');
      text.autocapitalize = 'off';
      text.spellcheck = false;
      text.setAttribute('autocomplete', 'off');
      text.setAttribute('autocorrect', 'off');
      const line = make$('p', `said79${said ? (said.good ? ' good' : ' bad') : ''}`, said?.text ?? '');
      line.id = 'said';
      const button = restored
        ? pillLink(doc, { label: 'Go home', wide: true, id: 'home', href: ctx.nav.href({ name: 'home' }) })
        : pill(doc, { label: 'Restore', wide: true, id: 'restore', disabled: true });
      box.append(text, button, line);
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
        progress.append(make$('p', 'lead79', 'Nothing is saved in this browser yet. If you have a backup code, paste it here.'), restore());
      } else {
        progress.append(make$('p', 'lead79', `${WHERE}. A backup code is a copy you keep, to bring it back here or on another device.`), backup(second('Paste a code')));
      }
      const credits = make$('section', 'part79 credits');
      credits.append(make$('h2', '', 'Credits'), creditsList());
      body.append(make$('h1', 'title79', 'About'), progress, credits, foot([]));
      return [top(), body];
    }

    function rows(): HTMLElement[] {
      const body = make$('div', 'about79');
      if (page === 'backup') {
        body.append(make$('h1', 'title79', 'Back up progress'), make$('p', 'lead79', `${WHERE}. A backup code is a copy you keep, to bring it back here or on another device.`), backup());
        return [top(), body];
      }
      if (page === 'restore') {
        pasting = true;
        body.append(make$('h1', 'title79', 'Restore from a code'), restore());
        return [top(), body];
      }
      const list = make$('nav', 'rows79');
      list.setAttribute('aria-label', 'About');
      const row = (label: string, to: AppRoute, sub?: string) => {
        const link = make$('a', 'row79');
        link.href = ctx.nav.href(to);
        link.innerHTML = `<span><b>${esc(label)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span>${CHEVRON}`;
        return link;
      };
      const mail = make$('a', 'row79');
      mail.href = `mailto:${contact}`;
      mail.innerHTML = `<span><b>Contact</b><small>${esc(contact)}</small></span>`;
      list.append(
        ...(empty() ? [] : [row('Back up progress', { name: 'about', params: { page: 'backup' } }, WHERE)]),
        row('Restore from a code', { name: 'about', params: { page: 'restore' } }),
        row('Credits', { name: 'credits' }),
        mail,
      );
      body.append(make$('h1', 'title79', 'About'), list, make$('p', 'foot79', `Build ${build}`));
      return [top(), body];
    }

    function card(): HTMLElement[] {
      const body = make$('div', 'about79 card79');
      const events = ctx.store.events(course.id);
      const saved = savedOf(ctx, course);
      const section = sectionNow(events, course);
      const picture = make$('div', `saved79${restored ? ' new79' : ''}`);
      picture.setAttribute('role', 'img');
      picture.setAttribute('aria-label', `Saved: ${savedSaid(saved)}`);
      picture.innerHTML = `${cardRidge(stopNotes(section), { width: 310, height: 96, state: lessonsDone(events, section).size })}
        <div class="stats"><div class="stat"><b>${saved.lessons}</b><small>${saved.lessons === 1 ? 'lesson' : 'lessons'}</small></div><div class="stat"><b>${saved.cards}</b><small>${saved.cards === 1 ? 'card' : 'cards'}</small></div><div class="stat"><b>${saved.streak}</b><small>day streak</small></div></div>`;
      const credits = make$('a', '', 'Credits');
      credits.href = ctx.nav.href({ name: 'credits' });
      if (empty()) pasting = true;
      body.append(picture, make$('p', 'where79', empty() ? 'Nothing saved in this browser yet' : WHERE), empty() ? restore() : backup(second('I have a code')), foot([credits]));
      return [top(), body];
    }

    function draw() {
      const typed = el.querySelector<HTMLTextAreaElement>('#code')?.value ?? '';
      el.replaceChildren(...(look === 'rows' ? rows() : look === 'card' ? card() : scroll()));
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
      const note = el.querySelector<HTMLElement>('#copied');
      if (note) note.textContent = KEEP;
      ctx.live.say(`Backup code copied. ${KEEP}`);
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
