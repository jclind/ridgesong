import { describe, expect, it } from 'vitest';
import type { Ctx, Haptics, Mount, Navigation, Sound } from '../../src/core/controller';
import type { Store } from '../../src/core/storage';
import { noAccount, webReminders } from '../../src/core/web';
import { createFakeClock } from '../../src/dev/clocks';
import { createHost } from '../../src/shell/host';
import { createLive } from '../../src/shell/live';
import type { AppRoute } from '../../src/shell/routes';
import { CUE_TIMES } from '../../src/sound/cues';

/** A host with stand-ins that write down everything asked of them, in order. */
function rig() {
  const log: string[] = [];
  const clock = createFakeClock(Date.UTC(2026, 11, 8, 17));
  const el = { children: 0, replaceChildren: () => void (log.push('el emptied'), (el.children = 0)) };
  const nav: Navigation<AppRoute> = {
    go: (to, options) => void log.push(`go ${to.name}${options?.replace ? ' replace' : ''}`),
    back: () => void log.push('back'),
    href: (to) => `#/${to.name}`,
  };
  let sounds = 0;
  const sound = (): Sound => {
    const id = ++sounds;
    const cue = (name: string) => () => void log.push(`sound ${id} cue ${name}`);
    return {
      wake: () => void log.push(`sound ${id} wake`),
      awake: true,
      now: () => clock.elapsed() / 1000,
      hush: () => void log.push(`sound ${id} hush`),
      latency: () => 0,
      note: (midi) => void log.push(`sound ${id} note ${midi}`),
      cues: { right: cue('right'), wrong: cue('wrong'), fill: cue('fill'), card: cue('card'), slot: cue('slot'), chip: cue('chip'), headStart: cue('headStart'), five: cue('five'), stats: cue('stats'), streak: cue('streak'), week: cue('week'), barFull: cue('barFull'), reveal: cue('reveal'), climb: cue('climb'), lanterns: cue('lanterns'), beat: cue('beat'), question: cue('question'), times: CUE_TIMES },
    };
  };
  const lines = { polite: { textContent: '' as string | null }, assertive: { textContent: '' as string | null } };
  const live = createLive(lines, clock);
  const haptics: Haptics = { tap: (weight) => void log.push(`tap ${weight ?? 'light'}`), notify: (kind) => void log.push(`notify ${kind}`), play: (name) => void log.push(`play ${name}`), stop: () => void log.push('haptics stop') };
  const recorded: string[] = [];
  const store = { writable: () => true, record: (course: string) => (recorded.push(course), {}) } as unknown as Store;
  const problems: string[] = [];
  const host = createHost<AppRoute>({ home: { name: 'home' }, el, nav, store, clock, sound, live, haptics, reminders: webReminders, account: noAccount, problem: (what, error) => problems.push(`${what}: ${String(error)}`) });
  return { host, nav, log, clock, el, lines, recorded, problems };
}

type AnyCtx = Ctx<AppRoute, AppRoute>;
/** A screen that hands its ctx out and writes down its own dispose. */
const screen = (name: string, log: string[], keep: { ctx?: AnyCtx } = {}, onDispose?: () => void): Mount<AppRoute, AppRoute> => (_el, ctx) => {
  keep.ctx = ctx;
  log.push(`${name} mounted for ${ctx.route.name}`);
  return () => {
    log.push(`${name} disposed`);
    onDispose?.();
  };
};

describe('the host', () => {
  it('mounts a screen with its route, and says which route is on show', () => {
    const { host, log } = rig();
    expect(host.route()).toBeNull();
    host.show(screen('a', log), { name: 'credits' });
    expect(log).toEqual(['a mounted for credits']);
    expect(host.route()).toEqual({ name: 'credits' });
  });

  it("tears a screen down in the contract's order: its dispose, the signal, the clock, the sound, the haptics, the live region, the element", () => {
    const { host, log, clock, lines } = rig();
    const keep: { ctx?: AnyCtx } = {};
    host.show(screen('a', log, keep), { name: 'home' });
    const ctx = keep.ctx as AnyCtx;
    // When the signal goes, the clock has not been cancelled yet: the signal comes first.
    ctx.signal.addEventListener('abort', () => log.push(`signal aborted with ${clock.pending().timers} timer waiting`));
    ctx.clock.after(500, () => log.push('timer fired'));
    ctx.live.say('Lesson done.');
    clock.advance(100);
    expect(lines.polite.textContent).toBe('Lesson done.');
    log.length = 0;
    host.dispose();
    expect(log).toEqual(['a disposed', 'signal aborted with 1 timer waiting', 'sound 1 hush', 'haptics stop', 'el emptied']);
    expect(lines.polite.textContent).toBe('');
    // The clock was cancelled between the signal and the sound: the timer never fires.
    clock.advance(1000);
    expect(log).not.toContain('timer fired');
    expect(clock.pending()).toEqual({ timers: 0, intervals: 0, frames: 0 });
    expect(host.route()).toBeNull();
  });

  it('disposes the screen on show before it mounts the next, and gives the next its own signal, clock, and sound', () => {
    const { host, log } = rig();
    const first: { ctx?: AnyCtx } = {};
    const second: { ctx?: AnyCtx } = {};
    host.show(screen('a', log, first), { name: 'home' });
    host.show(screen('b', log, second), { name: 'credits' });
    expect(log).toEqual(['a mounted for home', 'a disposed', 'sound 1 hush', 'haptics stop', 'el emptied', 'b mounted for credits']);
    expect(first.ctx?.signal.aborted).toBe(true);
    expect(second.ctx?.signal.aborted).toBe(false);
    second.ctx?.sound.note(60);
    expect(log.at(-1)).toBe('sound 2 note 60');
  });

  it('leaves nothing a disposed screen kept able to act: no timer, frame, move, word, sound, or buzz', () => {
    const { host, log, clock, lines } = rig();
    const keep: { ctx?: AnyCtx } = {};
    host.show(screen('a', log, keep), { name: 'home' });
    const ctx = keep.ctx as AnyCtx;
    ctx.clock.after(10, () => log.push('timer'));
    ctx.clock.every(10, () => log.push('interval'));
    ctx.clock.frame(() => log.push('frame'));
    host.show(screen('b', log), { name: 'credits' });
    log.length = 0;
    // Everything the old screen still holds is tried.
    ctx.clock.after(1, () => log.push('late timer'));
    ctx.clock.every(1, () => log.push('late interval'));
    ctx.clock.frame(() => log.push('late frame'));
    ctx.nav.go({ name: 'sound' });
    ctx.nav.back();
    ctx.live.say('Too late.', 'assertive');
    ctx.sound.wake();
    ctx.sound.note(60);
    ctx.sound.cues.right();
    ctx.sound.hush();
    ctx.haptics.tap();
    ctx.haptics.play('tap');
    clock.advance(1000);
    expect(log).toEqual([]);
    expect(lines.assertive.textContent).toBe('');
    expect(clock.pending()).toEqual({ timers: 0, intervals: 0, frames: 0 });
    // A link's address is still an address, and the cue times are still numbers.
    expect(ctx.nav.href({ name: 'credits' })).toBe('#/credits');
    expect(ctx.sound.cues.times.card.land).toBe(CUE_TIMES.card.land);
  });

  it('still saves an answer a disposed screen records, because dropping it is worse', () => {
    const { host, log, recorded } = rig();
    const keep: { ctx?: AnyCtx } = {};
    host.show(screen('a', log, keep), { name: 'home' });
    host.dispose();
    keep.ctx?.store.record('theory', {} as never);
    expect(recorded).toEqual(['theory']);
  });

  it('dispose is safe twice, and a screen that throws from dispose is still torn down', () => {
    const { host, log, problems } = rig();
    host.show(screen('a', log, {}, () => { throw new Error('boom'); }), { name: 'home' });
    host.dispose();
    host.dispose();
    expect(log).toEqual(['a mounted for home', 'a disposed', 'sound 1 hush', 'haptics stop', 'el emptied']);
    expect(problems).toEqual(['dispose: Error: boom']);
  });

  it('a screen that throws from mount is reported, torn down, and the host carries on', () => {
    const { host, log, problems } = rig();
    host.show(() => { throw new Error('no'); }, { name: 'home' });
    expect(problems).toEqual(['mount: Error: no']);
    host.show(screen('b', log), { name: 'credits' });
    expect(log).toEqual(['sound 1 hush', 'haptics stop', 'el emptied', 'b mounted for credits']);
    expect(host.route()).toEqual({ name: 'credits' });
  });

  it('replaces a failed screen with home once, and stops when home throws', () => {
    const { host, log, clock } = rig();
    const keep: { ctx?: AnyCtx } = {};
    host.show((_el, ctx) => {
      keep.ctx = ctx;
      ctx.clock.after(1, () => log.push('late timer'));
      throw new Error('bad screen');
    }, { name: 'lesson' });
    expect(log).toContain('go home replace');
    expect(keep.ctx?.signal.aborted).toBe(true);
    host.show(() => { throw new Error('bad home'); }, { name: 'home' });
    expect(log.filter((line) => line === 'go home replace')).toHaveLength(1);
    clock.advance(10);
    expect(log).not.toContain('late timer');
  });

  it('a screen that moves on while it is still mounting is disposed once, and the screen it went to stays', () => {
    const { host, log } = rig();
    const leaver: Mount<AppRoute, AppRoute> = (_el, ctx) => {
      log.push('leaver mounted');
      // What a route change does: the router calls show again before this mount has returned.
      host.show(screen('b', log), { name: 'credits' });
      void ctx;
      return () => log.push('leaver disposed');
    };
    host.show(leaver, { name: 'home' });
    expect(log).toEqual(['leaver mounted', 'sound 1 hush', 'haptics stop', 'el emptied', 'b mounted for credits', 'leaver disposed']);
    expect(host.route()).toEqual({ name: 'credits' });
    log.length = 0;
    host.dispose();
    expect(log).toEqual(['b disposed', 'sound 2 hush', 'haptics stop', 'el emptied']);
  });

  it("hands the shared button tick the haptics of the screen on show, which stop with it", () => {
    const { host, log } = rig();
    host.haptics().play('tap');
    expect(log).toEqual([]);
    host.show(screen('a', log), { name: 'home' });
    const mine = host.haptics();
    mine.play('tap');
    expect(log.at(-1)).toBe('play tap');
    host.dispose();
    log.length = 0;
    mine.play('tap');
    expect(log).toEqual([]);
  });
});


it('tries home once when home sends a new learner to a failing first visit', () => {
  const { host, nav, problems } = rig();
  let homes = 0;
  const first: Mount<AppRoute, AppRoute> = () => { throw new Error('first failed'); };
  nav.go = (route) => {
    if (route.name === 'home') {
      homes += 1;
      // Bound the old loop so a failure is a count, not an exhausted stack.
      if (homes > 3) return;
      host.show((_el, ctx) => {
        ctx.nav.go({ name: 'first' }, { replace: true });
        return () => {};
      }, route);
    } else host.show(first, route);
  };
  host.show(first, { name: 'first' });
  expect(homes).toBe(1);
  expect(problems).toHaveLength(2);
  expect(host.route()).toBeNull();
  // A later independent failure gets its own single recovery attempt.
  host.show(first, { name: 'first' });
  expect(homes).toBe(2);
});
