/**
 * The streak page, behind home's streak chip: the count, and the last four weeks as octaves
 * of piano keys. Tapping a week plays it. While today's lesson is still to play there is a
 * button for it at the foot, and its place is kept when there isn't.
 */
import type { Cancel, Mount, WeekDay } from '../core/controller';
import type { LocalDate } from '../core/day';
import type { CourseSpec } from '../engine/course';
import { nextUp, playLabel } from '../lesson/next';
import type { NextUp } from '../lesson/next';
import { POLICY } from '../progress/policy';
import { firstDay, streakOn } from '../progress/streak';
import { ICONS, pillLink, round } from '../shell/parts';
import type { AppRoute, StreakRoute } from '../shell/routes';
import { octave } from './octave';
import { playedIn, weekName, weekSaid, weekday, weeksTo } from './weeks';
import type { Mark, Week } from './weeks';

const WEEKS = 4;
/** How often the page looks at the date, in ms, so one left open past midnight turns over. */
const LOOK = 30_000;
/** Seconds a key stays down as its day sounds. */
const DIP = 0.14;
const SOUNDS: Readonly<Record<Mark, WeekDay>> = { done: 'played', freeze: 'freeze', miss: 'silent', today: 'silent', blank: 'silent' };
/** What a key darkens to as it sounds. */
const DARK: Readonly<Record<WeekDay, string>> = { played: '#D9C062', freeze: '#9F9E95', silent: '' };

interface View {
  readonly today: LocalDate;
  readonly count: number;
  readonly todayDone: boolean;
  /** True while the first visit's two keys wait for a first lesson. */
  readonly headStart: boolean;
  readonly weeks: readonly Week[];
  readonly up: NextUp;
  /** Freezes held now, and the days with a lesson until the next, or `null` while the most are held. */
  readonly freezes: number;
  readonly nextIn: number | null;
}

/** Round 79: three looks for the freezes left, until one is picked. With no look, the page is as it was. */
type FreezeLook = 'legend' | 'keys' | 'line' | '';
const freezeLook = (doc: Document): FreezeLook => {
  const asked = doc.documentElement.dataset['freezes'];
  return asked === 'legend' || asked === 'keys' || asked === 'line' ? asked : '';
};
const days = (count: number) => `${count} more ${count === 1 ? 'day' : 'days'} of lessons`;
const left = (count: number) => (count === 0 ? 'No freezes left' : `${count} ${count === 1 ? 'freeze' : 'freezes'} left`);

/** By the legend: the count at the end of the legend's row, and a second row for when the next comes. That row keeps its room when empty. */
const legend79 = ({ freezes, nextIn }: View): string =>
  `<p class="key key79"><i class="k grey"></i>Freeze <i class="k miss"></i>Missed <b>${left(freezes)}</b></p>
        <p class="next79">${nextIn === null ? '' : `The next comes after ${days(nextIn)}`}</p>`;

/** Spare keys: one key a freeze, beside the count. A held one is gray. The next one fills from the bottom, a seventh for each day with a lesson. */
const keys79 = ({ freezes, nextIn }: View, most: number, toEarn: number): string => {
  const said = `${left(freezes)}${nextIn === null ? '' : `. The next comes after ${days(nextIn)}`}`;
  const [w, h, gap] = [22, 52, 6];
  const key = (at: number): string => {
    const x = at * (w + gap) + 1;
    if (at < freezes) return `<rect x="${x}" y="1" width="${w}" height="${h}" rx="5" fill="#B9B8AF" stroke="var(--ink)" stroke-width="1.5"/>`;
    const part = at === freezes && nextIn !== null ? (toEarn - nextIn) / toEarn : 0;
    const fill = Math.round(part * (h - 3) * 10) / 10;
    return `<rect x="${x}" y="1" width="${w}" height="${h}" rx="5" fill="#FCFCF9" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="3 3"/>`
      + (fill > 0 ? `<path d="M${x + 1.5} ${h - 0.5 - fill}h${w - 3}v${fill - 3}a3.5 3.5 0 0 1 -3.5 3.5h${-(w - 10)}a3.5 3.5 0 0 1 -3.5 -3.5z" fill="#B9B8AF"/>` : '');
  };
  const width = most * w + (most - 1) * gap + 2;
  return `<div class="spare79"><svg width="${width}" height="${h + 2}" viewBox="0 0 ${width} ${h + 2}" role="img" aria-label="${said}">${Array.from({ length: most }, (_, at) => key(at)).join('')}</svg>
        <small><b>${left(freezes)}</b>${nextIn === null ? '' : `Next in ${nextIn} lesson ${nextIn === 1 ? 'day' : 'days'}`}</small></div>`;
};

/** Under the count: plain words, on two lines' room whatever they say. */
const line79 = ({ freezes, nextIn }: View): string =>
  `<p class="sub79">${left(freezes)}. ${nextIn === null ? 'Each covers a missed day.' : `The next comes after ${days(nextIn)}.`}</p>`;

export function streakMount({ course }: { readonly course: CourseSpec }): Mount<StreakRoute, AppRoute> {
  return (el, ctx) => {
    const doc = el.ownerDocument;
    let timers: Cancel[] = [];
    let drawn = '';
    let weeks: readonly Week[] = [];

    const read = (): View => {
      const events = ctx.store.events(course.id);
      const today = ctx.store.today();
      const streak = streakOn(events, today);
      return { today, count: streak.current, todayDone: streak.todayDone, headStart: course.warmup !== undefined && !streak.todayDone && firstDay(events, today), weeks: weeksTo(events, today, WEEKS), up: nextUp(events, course), freezes: streak.freezes, nextIn: streak.nextFreezeIn };
    };
    const quiet = () => {
      timers.forEach((cancel) => cancel());
      timers = [];
      ctx.sound.hush();
      for (const key of el.querySelectorAll<SVGElement>('.week32 rect')) key.style.fill = '';
    };

    const weekRow = (week: Week, at: number, today: LocalDate): string => {
      const back = WEEKS - 1 - at;
      const now = back === 0;
      const said = weekSaid(week, back, now ? weekday(today) + 1 : 7);
      const drawing = octave(week, now ? { letters: true, today: weekday(today), open: true } : {});
      const svg = `viewBox="0 0 352 ${now ? 84 : 66}"`;
      // A week with nothing to hear is a picture. A button that did nothing would be a dead end.
      if (!week.some((mark) => SOUNDS[mark] !== 'silent')) return `<div class="week32"><svg ${svg} role="img" aria-label="${said}">${drawing}</svg></div>`;
      return `<button type="button" class="week32" data-w="${at}" aria-label="${said}. Play"><svg ${svg} aria-hidden="true">${drawing}</svg></button>`;
    };

    function refresh() {
      const view = read();
      const key = JSON.stringify([view.today, view.count, view.todayDone, view.headStart, view.weeks, view.up.lesson?.id, view.up.waitingFor, view.up.partway, view.freezes, view.nextIn]);
      if (key === drawn) return;
      const focused = doc.activeElement instanceof HTMLElement && el.contains(doc.activeElement) ? doc.activeElement.dataset['w'] : undefined;
      quiet();
      drawn = key;
      weeks = view.weeks;
      const top = doc.createElement('div');
      top.className = 'ltop';
      top.append(round(doc, { label: 'Back', icon: 'back', id: 'back' }));
      const page = doc.createElement('div');
      page.className = 'you you32 you39';
      const look = freezeLook(doc);
      const heading = `<h1 class="big${view.todayDone ? ' on' : view.headStart ? ' begun63' : ''}"><span class="bigicon">${ICONS.streak}</span><b>${view.count}</b> day streak</h1>`;
      page.innerHTML = `${look === 'keys' ? `<div class="head79">${heading}${keys79(view, POLICY.freezes.most, POLICY.freezes.lessonDaysToEarn)}</div>` : heading}${look === 'line' ? line79(view) : ''}
        <div class="month32">${view.weeks.map((week, at) => weekRow(week, at, view.today)).join('')}</div>
        ${look === 'legend' ? legend79(view) : '<p class="key"><i class="k grey"></i>Freeze <i class="k miss"></i>Missed</p>'}`;
      const go = doc.createElement('div');
      go.className = 'go39';
      if (!view.todayDone) go.append(pillLink(doc, { label: playLabel(view.up), wide: true, id: 'start', href: ctx.nav.href(view.up.route) }));
      el.replaceChildren(top, page, go);
      if (focused !== undefined) el.querySelector<HTMLElement>(`[data-w="${focused}"]`)?.focus({ preventScroll: true });
    }

    function play(at: number) {
      const week = weeks[at];
      if (!week) return;
      quiet();
      ctx.sound.wake();
      const days = week.map((mark) => SOUNDS[mark]);
      const { from, step } = ctx.sound.cues.times.week;
      const late = ctx.sound.latency();
      ctx.sound.cues.week(days);
      const keys = el.querySelectorAll<SVGElement>(`.week32[data-w="${at}"] rect`);
      const later = (seconds: number, run: () => void) => void timers.push(ctx.clock.after((seconds + late) * 1000, run));
      days.forEach((day, i) => {
        const key = keys[i];
        if (!key || day === 'silent') return;
        later(from + i * step, () => (key.style.fill = DARK[day]));
        later(from + i * step + DIP, () => (key.style.fill = ''));
      });
      const played = playedIn(week);
      ctx.live.say(`${weekName(WEEKS - 1 - at)}: ${played} ${played === 1 ? 'day' : 'days'}.`);
    }

    el.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('#back')) return ctx.nav.back();
      const week = target?.closest<HTMLElement>('button.week32');
      if (week) play(Number(week.dataset['w']));
    }, { signal: ctx.signal });
    // A held Enter or Space repeats. Only the first press plays.
    el.addEventListener('keydown', (event) => {
      if (event.repeat && (event.key === 'Enter' || event.key === ' ') && event.target instanceof Element && event.target.closest('button')) event.preventDefault();
    }, { signal: ctx.signal });

    refresh();
    const unsubscribe = ctx.store.subscribe(refresh);
    ctx.clock.every(LOOK, refresh);
    doc.addEventListener('visibilitychange', refresh, { signal: ctx.signal });
    return unsubscribe;
  };
}
