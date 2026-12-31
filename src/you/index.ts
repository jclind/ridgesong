/**
 * You, the fourth tab: what the learner has, in the app's own drawings, and the way to an
 * account that keeps it. The name comes first, then a lasting problem, the progress band,
 * the push for an account, and the earned cards. A second account is asked
 * its question here, alone on the page, before it takes what the device holds.
 */
import type { AccountState } from '../core/account';
import type { Ctx, Mount } from '../core/controller';
import type { Handoff } from '../core/handoff';
import { typedName } from '../core/name';
import { tryProgress } from '../core/storage';
import { everyEvent } from '../engine/course';
import type { CourseSpec } from '../engine/course';
import { appleButton, watchApple } from '../offer/apple';
import { savedOf } from '../offer/saved';
import { ASK_NO, ASK_YES, LEAVING, LEAVING_FINISH, UNDELETED, askLine, askTitle, offersAccount, onlyLine, placeOn, problemLine, pushHead, removeSaid, reportHref } from '../offer/words';
import type { Place } from '../offer/words';
import { esc, pill, round } from '../shell/parts';
import type { AppRoute, YouRoute } from '../shell/routes';
import { earnedSlots } from '../songbook/slots';
import { addTabs, keepFocus, streakNow, testWaiting, toFirstVisit, watchTab, youSays } from '../tabs';
import { earnedCards, fitName, nameRow, progressBand } from './blocks';

export interface YouOptions {
  readonly course: CourseSpec;
  /** The short commit this build was made from. A report of a problem carries it. */
  readonly build: string;
  /** Where a learner writes to. */
  readonly contact: string;
  /** Where progress is kept: a browser's storage, or the app on an iPhone. Left out, a browser. */
  readonly place?: Place;
  /** Words the page before left to be said on arriving, as Settings does after a delete. */
  readonly said?: Handoff<string>;
}

type YouCtx = Ctx<YouRoute, AppRoute>;

/** True for an account that is marked as being deleted, whose delete didn't finish. */
const unfinished = (state: AccountState): boolean => state.status === 'signed-in' && state.sync === 'leaving';

export function youMount({ course, build, contact, place = 'browser', said }: YouOptions): Mount<YouRoute, AppRoute> {
  return (el, ctx: YouCtx) => {
    /**
     * True while the account has something only this page can settle: a second account waits for its answer, or a delete
     * didn't finish and the button that finishes it is here. Either is shown whatever else is true of the learner.
     */
    const held = () => {
      const state = ctx.account.state();
      return state.status === 'signed-in' && (state.sync === 'asking' || state.sync === 'leaving');
    };
    // A learner in the middle of the first visit has no tabs yet, unless the account holds them here first. A device that
    // has played nothing can sign in to an account whose delete didn't finish, and this is where it finishes it or leaves.
    if (!held() && toFirstVisit(ctx, course)) return () => {};
    const doc = el.ownerDocument;
    /** True while the name's field is open. The page is not drawn again under it: what is typed, the keyboard, and a letter half composed all stay. */
    let editing = false;
    let signing = false;
    let acting = false;
    let asking = false;
    let failed: string | null = null;
    /** True while a tap on Finish deleting is at it, and what the last one said went wrong. */
    let finishing = false;
    let unfinishedSaid: string | null = null;
    /** What the page before left to say: a delete ends here, and its own words went with it. It is shown until the learner leaves the page or signs in. */
    const arrival = said?.take() ?? null;
    let arrived: string | null = arrival;
    if (arrived === UNDELETED) arrived = null;
    /** What the page was last drawn from. Drawn again only when that has changed, so a look at the clock moves nothing and takes focus from nothing. */
    let drawn = '';
    /** What is under the name's row, as last drawn. */
    let drawnUnder = '';
    /**
     * The name's size goes by whether it fits its row, so it is measured each time the row is drawn, and again whenever the
     * page or the name itself changes width: a turned phone, or the font arriving after the first drawing.
     */
    let measured: Element | null = null;
    const fit = () => {
      const name = el.querySelector<HTMLElement>('.name98');
      fitName(name);
      if (!widths || name === measured) return;
      if (measured) widths.unobserve(measured);
      if (name) widths.observe(name);
      measured = name;
    };
    const widths = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    widths?.observe(el);
    // A font that arrives can make the name longer than its box without the box changing size, which nothing above hears.
    const fonts = doc.fonts as FontFaceSet | undefined;
    const fontsIn = () => {
      if (!ctx.signal.aborted) fit();
    };
    fonts?.addEventListener?.('loadingdone', fontsIn);
    void fonts?.ready?.then(fontsIn);

    function draw() {
      const state = ctx.account.state();
      const saved = savedOf(ctx, course);
      const question = state.status === 'signed-in' && state.sync === 'asking';
      if (question) {
        // The question takes the whole page, the name's field with it.
        editing = false;
        const title = askTitle(place);
        const line = askLine(saved, place);
        const key = JSON.stringify(['asking', title, line, acting]);
        if (key === drawn) return;
        drawn = key;
        el.innerHTML = `<div class="about79 asks99"><h1 class="title79">${esc(title)}</h1><p class="lead79">${esc(line)}</p><div class="two99"></div></div>`;
        el.querySelector('.two99')?.append(
          pill(doc, { label: ASK_YES, wide: true, id: 'join', disabled: acting }),
          pill(doc, { label: ASK_NO, wide: true, ghost: true, id: 'signout', disabled: acting }),
        );
        if (!asking) ctx.live.say(`${title} ${line}`);
        asking = true;
        return;
      }
      // The question answered, a learner who came here from the first visit goes back to it.
      if (asking && toFirstVisit(ctx, course)) return;
      asking = false;
      const events = everyEvent(ctx.store, course);
      const earned = earnedSlots(ctx.store, course, ctx.store.today());
      // What a sign-in said went wrong, or with nothing from one, that a delete didn't finish and left nobody signed in.
      const beside = failed ?? (state.status === 'signed-out' && state.undeleted ? UNDELETED : null);
      // The words a delete arrived with. The push already says a delete that didn't finish, so those are not said twice.
      const note = arrived && arrived !== beside ? `<p class="said79 good" id="arrived">${esc(arrived)}</p>` : '';
      const push = offersAccount(state) && !note ? `<section class="push99" aria-label="Create an account"><div><h2>${esc(pushHead(saved))}</h2><p>${esc(onlyLine(place))}</p></div>${appleButton(signing || state.status === 'signing-in')}${beside ? `<p class="said79 bad" id="said">${esc(beside)}</p>` : ''}</section>` : '';
      // An account that is marked as being deleted, whose delete didn't finish. It can only be finished, and the box is the way to.
      const leaving = unfinished(state) ? `<div class="warn99" role="status"><p>${esc(LEAVING)}</p><div class="acts99"><button type="button" id="finish"${finishing ? ' disabled' : ''}>${esc(LEAVING_FINISH)}</button></div>${unfinishedSaid ? `<p class="said99" id="finish-said">${esc(unfinishedSaid)}</p>` : ''}</div>` : '';
      const problem = state.status === 'signed-in' && state.lasting ? `<div class="warn99" role="status"><p>${esc(problemLine(place))}</p><a id="report" href="${esc(reportHref(contact, state.lasting, build))}">Report it</a></div>` : '';
      const under = `${note}${leaving}${problem}${progressBand({ events, streak: streakNow(ctx, course), lessons: saved.lessons, streakHref: ctx.nav.href({ name: 'streak' }), courseHref: ctx.nav.href({ name: 'course' }) })}${push}${earnedCards({ earned, href: ctx.nav.href({ name: 'songbook' }) })}`;
      const page = `<header class="hdr60"><div class="bar60"><h1 class="title60">You</h1><div class="right60"></div></div></header><div class="you98">${nameRow(ctx.store.name(), editing)}<div class="under98">${under}</div></div>`;
      // While the name's field is open it is left as it is, with what is typed, the keyboard, and a letter half composed. What is under it is
      // still drawn, so a sign-in tapped meanwhile shows how it went. The row itself, the top row, and the tab bar wait for the field to close.
      const open = editing && el.querySelector('#name-field') ? el.querySelector<HTMLElement>('.under98') : null;
      if (open) {
        if (under !== drawnUnder) open.innerHTML = drawnUnder = under;
        return;
      }
      // The tab bar's star and dot are part of what is drawn.
      const key = JSON.stringify([page, youSays(state), testWaiting(ctx, course)]);
      if (key === drawn) return;
      drawn = key;
      drawnUnder = under;
      el.innerHTML = page;
      el.querySelector('.right60')?.append(round(doc, { label: 'Settings', icon: 'gear', id: 'gear', href: ctx.nav.href({ name: 'settings' }) }));
      addTabs(el, ctx, 'you', course);
      fit();
    }
    const redraw = () => keepFocus(el, draw);
    const refresh = () => {
      if (signing || ctx.account.state().status === 'signing-in') return;
      redraw();
    };
    watchApple(el, ctx, (busy) => {
      signing = busy;
      if (busy) failed = null;
      redraw();
    }, (_result, said) => {
      failed = said;
      redraw();
    });
    el.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('#name-edit') || target?.closest('#name-add')) {
        editing = true;
        redraw();
        const input = el.querySelector<HTMLInputElement>('#name-field');
        input?.focus();
        input?.select();
        return;
      }
      if (target?.closest('#finish')) {
        if (finishing) return;
        // Inside the tap: finishing shows the way in once more, and a browser opens that only from a tap that waited for nothing.
        const removing = ctx.account.remove();
        finishing = true;
        unfinishedSaid = null;
        redraw();
        void removing.then((result) => {
          if (ctx.signal.aborted) return;
          finishing = false;
          const now = ctx.account.state();
          // What went wrong is said under the button, so only while the button is there to try again.
          unfinishedSaid = !result.ok && unfinished(now) ? removeSaid(result.why) : null;
          // It went through. The words are said and stay on the page, as after a delete from Settings.
          if (result.ok) ctx.live.say((arrived = `Account deleted. Your progress is still ${placeOn(place)}.`));
          // The session ended with the delete unfinished. Nobody is signed in, and the page says so by the button that signs in.
          else if (now.status === 'signed-out' && now.undeleted) ctx.live.say(UNDELETED);
          else if (unfinishedSaid) ctx.live.say(unfinishedSaid, 'assertive');
          redraw();
        });
        return;
      }
      const join = target?.closest('#join');
      if (!join && !target?.closest('#signout')) return;
      const state = ctx.account.state();
      if (acting || state.status !== 'signed-in' || state.sync !== 'asking') return;
      acting = true;
      redraw();
      void (join ? ctx.account.join() : ctx.account.signOut()).finally(() => {
        if (ctx.signal.aborted) return;
        acting = false;
        redraw();
      });
    }, { signal: ctx.signal });
    /** Closes the field and puts the keyboard's place on whatever opens it again. */
    const finishName = () => {
      editing = false;
      redraw();
      el.querySelector<HTMLElement>(ctx.store.name() ? '#name-edit' : '#name-add')?.focus();
    };
    // The field stops at the name's limit, counted the way the name is. A letter half composed is left alone until it is whole.
    const cut = (event: Event) => {
      const field = el.querySelector<HTMLInputElement>('#name-field');
      if (!field || event.target !== field || ('isComposing' in event && event.isComposing === true)) return;
      const typed = typedName(field.value);
      if (typed !== field.value) field.value = typed;
    };
    el.addEventListener('input', cut, { signal: ctx.signal });
    el.addEventListener('compositionend', cut, { signal: ctx.signal });
    el.addEventListener('submit', (event) => {
      if (!(event.target instanceof Element) || event.target.id !== 'name-form') return;
      event.preventDefault();
      if (!editing) return;
      const before = ctx.store.name();
      if (!tryProgress(() => { ctx.store.rename(el.querySelector<HTMLInputElement>('#name-field')?.value ?? before); })) return;
      // What the page now shows, which is what the store says stands.
      const kept = ctx.store.name();
      finishName();
      // Said only for a name that changed: the name itself is the learner's own words, and is not read back.
      if (kept !== before) ctx.live.say(kept ? 'Name saved' : 'Name removed');
    }, { signal: ctx.signal });
    el.addEventListener('keydown', (event) => {
      // While a letter is being composed, Escape belongs to the keyboard that composes it.
      if (!editing || event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      finishName();
    }, { signal: ctx.signal });
    redraw();
    const stopTab = watchTab(el, ctx, refresh);
    let wasOut = offersAccount(ctx.account.state());
    const stopAccount = ctx.account.subscribe(() => {
      // What a sign-in said went wrong is about that try. Once the account has moved on, it is said no more.
      if (!offersAccount(ctx.account.state())) failed = null;
      // The same for a try at finishing a delete, once the account is no longer one to finish deleting.
      if (!unfinished(ctx.account.state())) unfinishedSaid = null;
      // What a delete said is over once somebody signs in again.
      const out = offersAccount(ctx.account.state());
      if (wasOut && !out) arrived = null;
      wasOut = out;
      redraw();
    });
    if (arrival) ctx.live.say(arrival);
    return () => {
      stopTab();
      stopAccount();
      widths?.disconnect();
      fonts?.removeEventListener?.('loadingdone', fontsIn);
    };
  };
}
