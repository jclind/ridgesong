/**
 * Proves the remount check on screens made for it: one that keeps every rule and passes,
 * and one for each rule broken, which the check has to catch. `run.mjs` reads the results.
 */
import type { Ctx, Mount, Route } from '../../../src/core/controller';
import { checkRemount } from '../../../src/dev/remount';
import type { RemountReport } from '../../../src/dev/remount';

type Here = Route & { name: 'toy' };
const ROUTE: Here = { name: 'toy' };
const LENGTH = 1200;

/** What every toy screen does, and does by the rules: a count that ticks, a bar that moves each frame, a button, a key handler. */
function wellBehaved(el: HTMLElement, ctx: Ctx<Here, Route>): { count: HTMLElement } {
  const count = document.createElement('p');
  const bar = document.createElement('div');
  const button = document.createElement('button');
  button.textContent = 'Check';
  count.textContent = '0';
  el.append(count, bar, button);
  let ticks = 0;
  ctx.clock.every(100, () => {
    ticks += 1;
    count.textContent = String(ticks);
  });
  const move = (elapsed: number) => {
    bar.style.width = `${Math.min(100, Math.round(elapsed / 10))}px`;
    ctx.clock.frame(move);
  };
  ctx.clock.frame(move);
  ctx.clock.after(250, () => ctx.live.say('Lesson 1'));
  ctx.clock.after(900, () => ctx.haptics.notify('success'));
  button.addEventListener('click', () => {
    ctx.sound.wake();
    ctx.haptics.tap();
    ctx.store.record('theory', { type: 'answer', run: { kind: 'practice', id: 'toy', section: '1' }, questionId: 'v1:spellChord:C:1', correct: true });
    ctx.live.say('Right');
  });
  window.addEventListener('keydown', () => ctx.live.say('key'), { signal: ctx.signal });
  document.addEventListener('visibilitychange', () => {}, { signal: ctx.signal });
  return { count };
}

/** State at module scope, which rule 7 forbids. One toy uses it. */
let mounts = 0;

const SCREENS: Record<string, { mount: Mount<Here, Route>; catches: RegExp | null }> = {
  clean: {
    catches: null,
    mount(el, ctx) {
      wellBehaved(el, ctx);
      const observer = new MutationObserver(() => {});
      observer.observe(el, { childList: true });
      return () => observer.disconnect();
    },
  },
  'raw timeout': {
    catches: /setTimeout left on the page/,
    mount(el, ctx) {
      const { count } = wellBehaved(el, ctx);
      const again = () => {
        count.dataset['late'] = 'yes';
        window.setTimeout(again, 2000);
      };
      window.setTimeout(again, 2000);
      return () => {};
    },
  },
  'raw interval': {
    catches: /setInterval left on the page/,
    mount(el, ctx) {
      wellBehaved(el, ctx);
      window.setInterval(() => {}, 500);
      return () => {};
    },
  },
  'raw frame loop': {
    catches: /requestAnimationFrame left on the page/,
    mount(el, ctx) {
      wellBehaved(el, ctx);
      const loop = () => void window.requestAnimationFrame(loop);
      window.requestAnimationFrame(loop);
      return () => {};
    },
  },
  'listener with no signal': {
    catches: /a "resize" listener left on window/,
    mount(el, ctx) {
      wellBehaved(el, ctx);
      window.addEventListener('resize', () => {});
      return () => {};
    },
  },
  'element outside el': {
    catches: /the page outside the screen's element changed/,
    mount(el, ctx) {
      wellBehaved(el, ctx);
      const toast = document.createElement('div');
      toast.textContent = 'Saved';
      document.body.append(toast);
      return () => {};
    },
  },
  'class on the root': {
    catches: /the page outside the screen's element changed/,
    mount(el, ctx) {
      wellBehaved(el, ctx);
      document.documentElement.classList.add('in-lesson');
      return () => {};
    },
  },
  'own audio context': {
    catches: /sound made outside ctx\.sound/,
    mount(el, ctx) {
      wellBehaved(el, ctx);
      void new AudioContext();
      return () => {};
    },
  },
  'state at module scope': {
    catches: /differs from the first in html/,
    mount(el, ctx) {
      wellBehaved(el, ctx);
      mounts += 1;
      const badge = document.createElement('span');
      badge.textContent = `visit ${mounts}`;
      el.append(badge);
      return () => {};
    },
  },
  'acts after dispose': {
    catches: /after dispose, the screen called (polite|assertive): loaded/,
    mount(el, ctx) {
      wellBehaved(el, ctx);
      // Something that finishes loading just after the screen is gone, and code after the
      // await that never checks ctx.signal.aborted, which rule 8 forbids.
      const loaded = new Promise<void>((resolve) => ctx.signal.addEventListener('abort', () => resolve()));
      void loaded.then(() => ctx.live.say('loaded'));
      return () => {};
    },
  },
  'timer after dispose': {
    catches: /after dispose, the screen called clock\.after/,
    mount(el, ctx) {
      wellBehaved(el, ctx);
      // The same mistake, with a timer in place of the announcement. The host has already canceled the screen's timers by then.
      const loaded = new Promise<void>((resolve) => ctx.signal.addEventListener('abort', () => resolve()));
      void loaded.then(() => ctx.clock.after(5000, () => {}));
      return () => {};
    },
  },
  'dispose not safe twice': {
    catches: /a second dispose threw/,
    mount(el, ctx) {
      wellBehaved(el, ctx);
      let observer: MutationObserver | null = new MutationObserver(() => {});
      return () => {
        if (!observer) throw new Error('already disposed');
        observer.disconnect();
        observer = null;
      };
    },
  },
};

export interface ProofLine {
  readonly screen: string;
  /** What the check was expected to say, or `null` for the screen that should pass. */
  readonly expected: string | null;
  readonly report: RemountReport;
  /** True when the check said what was expected and nothing else of another kind. */
  readonly asExpected: boolean;
}

declare global {
  interface Window {
    proveRemount(): Promise<ProofLine[]>;
  }
}

window.proveRemount = async () => {
  const lines: ProofLine[] = [];
  for (const [screen, { mount, catches }] of Object.entries(SCREENS)) {
    mounts = 0;
    const report = await checkRemount<Here, Route>({
      mount,
      route: ROUTE,
      length: LENGTH,
      // The learner taps Check 300 ms in, and presses a key at 700 ms.
      drive: (el, at) => {
        at(300, () => el.querySelector('button')?.click());
        at(700, () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' })));
      },
    });
    const asExpected = catches === null ? report.ok : !report.ok && report.problems.some((problem) => catches.test(problem));
    lines.push({ screen, expected: catches?.source ?? null, report, asExpected });
  }
  return lines;
};
