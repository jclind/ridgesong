import { describe, expect, it } from 'vitest';
import { createRouter } from '../../src/shell/router';
import type { RouterPage } from '../../src/shell/router';
import { HOME, appRoute } from '../../src/shell/routes';
import type { AppRoute } from '../../src/shell/routes';

/** A page's history matching tests/shell/router.test.ts, with optional async back(). */
function fakePage(start = '', asyncBack = false) {
  const entries: { hash: string; depth: number | null; trail?: readonly string[] }[] = [{ hash: start, depth: null }];
  let at = 0;
  let heard: (() => void) | null = null;
  const queuedBacks: number[] = [];
  const stepBack = (steps: number) => {
    if (at > 0) {
      at = Math.max(0, at - steps);
      heard?.();
    }
  };
  const page: RouterPage = {
    hash: () => (entries[at]?.hash ?? '').replace(/^#/, ''),
    push(hash, depth, trail) {
      entries.splice(at + 1, Infinity, { hash, depth, ...(trail ? { trail: [...trail] } : {}) });
      at += 1;
    },
    replace(hash, depth, trail) {
      entries[at] = { hash, depth, ...(trail ? { trail: [...trail] } : {}) };
    },
    back(steps = 1) {
      if (asyncBack) queuedBacks.push(steps);
      else stepBack(steps);
    },
    depth: () => entries[at]?.depth ?? null,
    trail: () => entries[at]?.trail ?? null,
    listen(changed) {
      heard = changed;
      return () => {
        heard = null;
      };
    },
  };
  return {
    page,
    entries,
    where: () => at,
    visit(hash: string) {
      entries.splice(at + 1, Infinity, { hash, depth: null });
      at += 1;
      heard?.();
    },
    forward() {
      at += 1;
      heard?.();
    },
    flushBacks() {
      while (queuedBacks.length > 0) stepBack(queuedBacks.shift() ?? 1);
    },
  };
}

const start = (hash = '', asyncBack = false) => {
  const fake = fakePage(hash, asyncBack);
  const shown: AppRoute[] = [];
  const router = createRouter<AppRoute>({
    page: fake.page,
    known: appRoute,
    home: HOME,
    show(route) {
      shown.push(route);
    },
  });
  return { ...fake, shown, router };
};

const YOU: AppRoute = { name: 'you' };
const COURSE: AppRoute = { name: 'course' };
const SETTINGS: AppRoute = { name: 'settings' };
const SIGNOUT: AppRoute = { name: 'settings', params: { page: 'signout' } };

describe("the router's trail after an entry is replaced, and a move back that another move overtakes", () => {
  it('calls show when Forward after a replaced entry returns to signout and back(YOU) lands on the existing You entry', () => {
    // Course -> Settings -> Sign out (no You under Settings).
    const app = start('/course');
    app.router.nav.go(SETTINGS);
    app.router.nav.go(SIGNOUT);

    // First sign-out replaces Settings (index 1) with You. Index 2 (signout) stays in forward history with its old trail.
    app.router.nav.back(YOU);
    expect(app.router.current()).toEqual(YOU);

    // Learner signs in again and presses Forward back to Sign out, then signs out a second time.
    app.forward();
    expect(app.router.current()).toEqual(SIGNOUT);
    const shownBefore = app.shown.length;

    app.router.nav.back(YOU);

    // Router must call show(YOU); otherwise the host stays stuck showing Sign out while the URL says #/you.
    expect(app.router.current()).toEqual(YOU);
    expect(app.shown.slice(shownBefore)).toEqual([YOU]);
  });

  it('does not land on the wrong route when an earlier entry in the trail was replaced before going Forward', () => {
    const app = start('/');
    app.router.nav.go(YOU);
    app.router.nav.go(SETTINGS);
    app.router.nav.go(SIGNOUT);

    // Go back twice to You (index 1), replace index 1 with Course, then go Forward twice back to Sign out.
    app.router.nav.back();
    app.router.nav.back();
    app.router.nav.go(COURSE, { replace: true });
    app.forward();
    app.forward();
    expect(app.router.current()).toEqual(SIGNOUT);

    // Index 1 is now Course, not You. back(YOU) must land on You, never on Course.
    app.router.nav.back(YOU);
    expect(app.router.current()).toEqual(YOU);
  });

  it('does not overwrite an unrelated entry when another navigation fires before an async pending back(route) settles', () => {
    // Course -> Settings -> Sign out, with async browser history.go().
    const app = start('/course', true);
    app.router.nav.go(SETTINGS);
    app.router.nav.go(SIGNOUT);

    // Starts an async back(1) with pending = YOU.
    app.router.nav.back(YOU);
    // Before popstate fires, the learner follows a link or types #/credits.
    app.visit('#/credits');

    // The typed #/credits must not be hijacked and replaced by the stale pending YOU.
    expect(app.router.current()).toEqual({ name: 'credits' });
    expect(app.entries[app.where()]?.hash).toBe('#/credits');
  });

  it("gives up a move back that the app's own next move overtakes: the entry it lands on later is left as it was", () => {
    const app = start('/course', true);
    app.router.nav.go(SETTINGS);
    app.router.nav.go(SIGNOUT);
    // The move back is on its way when the page itself goes somewhere else, in this entry's place.
    app.router.nav.back(YOU);
    app.router.nav.go({ name: 'credits' }, { replace: true });
    // Now the browser makes the move back. It lands on Settings, which stays Settings.
    app.flushBacks();
    expect(app.entries[app.where()]?.hash).toBe('#/settings');
    expect(app.router.current()).toEqual(SETTINGS);
  });
});
