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
type FreezeLook = 'legend' | 'keys' | 'line' | 'slots' | 'corner' | '';
const freezeLook = (doc: Document): FreezeLook => {
  const asked = doc.documentElement.dataset['freezes'];
  return asked === 'legend' || asked === 'keys' || asked === 'line' || asked === 'slots' || asked === 'corner' ? asked : '';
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

/**
 * Round 80: the freeze gets a mark of its own, and the words go. Four marks to pick from,
 * each drawn in a 24 by 24 box: a snowflake, a fermata (music's sign for hold), a quarter
 * rest, and the gray key a frozen day already is.
 */
type Ice = 'flake' | 'hold' | 'rest' | 'key';
const iceOf = (doc: Document): Ice => {
  const asked = doc.documentElement.dataset['ice'];
  return asked === 'hold' || asked === 'rest' || asked === 'key' ? asked : 'flake';
};
const LINE = 'fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"';
const ICE: Readonly<Record<Exclude<Ice, 'key'>, string>> = {
  flake: `<g ${LINE} stroke-width="1.8">${[0, 60, 120, 180, 240, 300].map((turn) => `<path transform="rotate(${turn} 12 12)" d="M12 12V2.4M9.5 4.6L12 7.1l2.5-2.5"/>`).join('')}</g>`,
  hold: `<path d="M2.6 18.2a9.4 9.4 0 0 1 18.8 0c-1.2-5.2-4.8-7.6-9.4-7.6s-8.2 2.4-9.4 7.6z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><circle cx="12" cy="17" r="2.2" fill="currentColor"/>`,
  rest: `<path d="M9.6 2l5.6 6.8c-1.8 1.6-2 3.2-.8 4.9l2 2.9c-2.9-1-4.9-.2-4.7 1.6.1 1.1.9 1.9 2.1 2.9l-.6.7c-3.2-1.5-5.1-3.4-4.8-5.3.3-1.8 2.3-2.6 4.7-2.1L8.6 9.8c2-1.7 2.7-3.3 1.5-5.1L9 2.5z" fill="currentColor" stroke="currentColor" stroke-width=".8" stroke-linejoin="round"/>`,
};
/** The part of the 24 by 24 box each mark fills, as a viewBox, so a mark's edges are the edges of what is drawn. */
const BOX: Readonly<Record<Ice, readonly [number, number, number, number]>> = { flake: [1.5, 1.5, 21, 21], hold: [1.5, 7.5, 21, 13], rest: [6.5, 1, 11, 22], key: [4, 0, 16, 24] };
/** A mark's width and height in px when it stands `tall` high. The fermata is wide, so it is sized by its width. */
const sized = (ice: Ice, tall: number): readonly [number, number] => {
  const [, , w, h] = BOX[ice];
  const scale = ice === 'hold' ? (tall * 1.15) / w : tall / h;
  return [Math.round(w * scale * 10) / 10, Math.round(h * scale * 10) / 10];
};
/** One mark, held or not. A key that is held is the calendar's gray key, and one that isn't is its dashed outline. */
const mark = (ice: Ice, held: boolean): string =>
  ice === 'key'
    ? `<rect x="5" y="1" width="14" height="22" rx="3.5" fill="${held ? '#B9B8AF' : '#FCFCF9'}" stroke="var(--ink)" stroke-width="1.6"${held ? '' : ' stroke-dasharray="2.6 2.6"'}/>`
    : `<g class="${held ? 'h80' : 'e80'}">${ICE[ice]}</g>`;
/** A slot for one freeze. `part` of it is held: 1 for a freeze in hand. A key fills from the bottom up, a seventh for each lesson day toward the next. The drawn marks stay pale until they are whole. */
const slot = (ice: Ice, toward: number, tall = 30): string => {
  const part = ice === 'key' || toward >= 1 ? toward : 0;
  const cut = Math.round((1 - part) * 240) / 10;
  const inked = part <= 0 ? '' : part >= 1 ? mark(ice, true) : `<svg x="0" y="${cut}" width="24" height="${24 - cut}" viewBox="0 ${cut} 24 ${24 - cut}">${mark(ice, true)}</svg>`;
  const [w, h] = sized(ice, tall);
  return `<svg class="slot80" width="${w}" height="${h}" viewBox="${BOX[ice].join(' ')}" aria-hidden="true">${part >= 1 ? '' : mark(ice, false)}${inked}</svg>`;
};
const said80 = ({ freezes, nextIn }: View): string => `${left(freezes)}${nextIn === null ? '' : `. The next comes after ${days(nextIn)}`}`;

/** Beside the count: a slot for each freeze there can be, at the end of the count's row. */
const slots80 = (view: View, ice: Ice, most: number, toEarn: number): string =>
  `<div class="slots80" role="img" aria-label="${said80(view)}">${Array.from({ length: most }, (_, at) => slot(ice, at < view.freezes ? 1 : at === view.freezes && view.nextIn !== null ? (toEarn - view.nextIn) / toEarn : 0)).join('')}</div>`;

/** In the corner: the mark and a number, across from Back. */
const corner80 = (doc: Document, view: View, ice: Ice): HTMLElement => {
  const box = doc.createElement('div');
  box.className = `count80${view.freezes > 0 ? ' on' : ''}`;
  box.setAttribute('role', 'img');
  box.setAttribute('aria-label', said80(view));
  box.innerHTML = `${slot(ice, view.freezes > 0 ? 1 : 0, 24)}<b>${view.freezes}</b>`;
  return box;
};

/** The legend, with the mark where the gray swatch was. */
const legend80 = (ice: Ice): string =>
  ice === 'key'
    ? '<p class="key"><i class="k grey"></i>Freeze <i class="k miss"></i>Missed</p>'
    : `<p class="key key80"><svg class="ki80" width="${sized(ice, 16)[0]}" height="${sized(ice, 16)[1]}" viewBox="${BOX[ice].join(' ')}" aria-hidden="true">${mark(ice, true)}</svg>Freeze <i class="k miss"></i>Missed</p>`;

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

    const ice = iceOf(doc);
    const iced = freezeLook(doc) === 'slots' || freezeLook(doc) === 'corner';

    const weekRow = (week: Week, at: number, today: LocalDate): string => {
      const back = WEEKS - 1 - at;
      const now = back === 0;
      const said = weekSaid(week, back, now ? weekday(today) + 1 : 7);
      const frozen = iced && ice !== 'key' ? { frozen: { drawing: ICE[ice], box: BOX[ice], size: sized(ice, 16) } } : {};
      const drawing = octave(week, now ? { letters: true, today: weekday(today), open: true, ...frozen } : frozen);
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
      if (look === 'corner') top.append(corner80(doc, view, ice));
      const heading = `<h1 class="big${view.todayDone ? ' on' : view.headStart ? ' begun63' : ''}"><span class="bigicon">${ICONS.streak}</span><b>${view.count}</b> day streak</h1>`;
      const head = look === 'keys' ? `<div class="head79">${heading}${keys79(view, POLICY.freezes.most, POLICY.freezes.lessonDaysToEarn)}</div>`
        : look === 'slots' ? `<div class="head80">${heading}${slots80(view, ice, POLICY.freezes.most, POLICY.freezes.lessonDaysToEarn)}</div>` : heading;
      page.innerHTML = `${head}${look === 'line' ? line79(view) : ''}
        <div class="month32">${view.weeks.map((week, at) => weekRow(week, at, view.today)).join('')}</div>
        ${look === 'legend' ? legend79(view) : iced ? legend80(ice) : '<p class="key"><i class="k grey"></i>Freeze <i class="k miss"></i>Missed</p>'}`;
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
