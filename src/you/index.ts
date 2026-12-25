/**
 * You, the fourth tab: what the learner has, in the app's own drawings, and the way to an
 * account that keeps it.
 */
import type { Ctx, Mount } from '../core/controller';
import type { CourseSpec } from '../engine/course';
import { appleButton, watchApple } from '../offer/apple';
import { savedOf } from '../offer/saved';
import { ASK_NO, ASK_YES, SIGNED_IN, askLine, askTitle, countedLine, offersAccount, problemLine, pushHead, reportHref } from '../offer/words';
import type { Place } from '../offer/words';
import { esc, pill, round } from '../shell/parts';
import type { AppRoute, YouRoute } from '../shell/routes';
import { addTabs, keepFocus, streakNow, toFirstVisit, watchTab } from '../tabs';
import { cardsBlock, lessonsBlock, streakBlock } from './blocks';

export interface YouOptions {
  readonly course: CourseSpec;
  /** The short commit this build was made from. A report of a problem carries it. */
  readonly build: string;
  /** Where a learner writes to. */
  readonly contact: string;
  /** Where progress is kept: a browser's storage, or the app on an iPhone. Left out, a browser. */
  readonly place?: Place;
}

type YouCtx = Ctx<YouRoute, AppRoute>;

export function youMount({ course, build, contact, place = 'browser' }: YouOptions): Mount<YouRoute, AppRoute> {
  return (el, ctx: YouCtx) => {
    if (toFirstVisit(ctx, course)) return () => {};
    const doc = el.ownerDocument;
    let signing = false;
    let acting = false;
    let asking = false;
    let failed: string | null = null;

    function draw() {
      const state = ctx.account.state();
      const saved = savedOf(ctx, course);
      const question = state.status === 'signed-in' && state.sync === 'asking';
      if (question) {
        const title = askTitle(place);
        const line = askLine(saved, place);
        el.innerHTML = `<div class="about79 asks99"><h1 class="title79">${esc(title)}</h1><p class="lead79">${esc(line)}</p><div class="two99"></div></div>`;
        el.querySelector('.two99')?.append(
          pill(doc, { label: ASK_YES, wide: true, id: 'join', disabled: acting }),
          pill(doc, { label: ASK_NO, wide: true, ghost: true, id: 'signout', disabled: acting }),
        );
        if (!asking) ctx.live.say(`${title} ${line}`);
        asking = true;
        return;
      }
      asking = false;
      const events = ctx.store.events(course.id);
      const today = ctx.store.today();
      const push = offersAccount(state) ? `<section class="push99" aria-label="Create an account"><div><h2>${esc(pushHead(saved))}</h2><p>${esc(countedLine(saved, place))}</p></div>${appleButton(signing || state.status === 'signing-in')}${failed ? `<p class="said79 bad" id="said">${esc(failed)}</p>` : ''}</section>` : '';
      const problem = state.status === 'signed-in' && state.lasting ? `<div class="warn99" role="status"><p>${esc(problemLine(place))}</p><a href="${esc(reportHref(contact, state.lasting, build))}">Report it</a></div>` : '';
      el.innerHTML = `<header class="hdr60"><div class="bar60"><h1 class="title60">You</h1><div class="right60"></div></div></header><div class="you99">${push || problem}${streakBlock({ events, today, streak: streakNow(ctx, course), href: ctx.nav.href({ name: 'streak' }) })}${cardsBlock({ events, today, course, count: saved.cards, href: ctx.nav.href({ name: 'songbook' }) })}${lessonsBlock({ events, course, count: saved.lessons, href: ctx.nav.href({ name: 'course' }) })}${state.status === 'signed-in' ? `<p class="kept99">${SIGNED_IN}</p>` : ''}</div>`;
      el.querySelector('.right60')?.append(round(doc, { label: 'Settings', icon: 'gear', id: 'gear', href: ctx.nav.href({ name: 'settings' }) }));
      addTabs(el, ctx, 'you', course);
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
    redraw();
    const stopTab = watchTab(el, ctx, refresh);
    const stopAccount = ctx.account.subscribe(redraw);
    return () => {
      stopTab();
      stopAccount();
    };
  };
}
