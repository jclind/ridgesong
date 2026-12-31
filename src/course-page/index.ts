/**
 * The course: every section on one page. The section the learner is in is an open card with
 * its ridge and the button that plays its next lesson. A section that's finished is one
 * row, which unfolds to its ridge, its tune, and its lessons to play again. A section not
 * reached yet is a quiet row. The sections nobody has written yet are quiet rows at the end, and the first of them is the open card once everything before it
 * is finished. A deploy preview puts small links to its check pages under the list. With more
 * than one course, a tab for each stands over the list.
 */
import { cardRidge } from '../cards/ridge';
import { sectionTune } from '../cards/section';
import { onceHeard, playTune, ridgeNotes } from '../cards/tune';
import type { Cancel, Mount } from '../core/controller';
import type { CourseSpec, LessonSpec, SectionSpec } from '../engine/course';
import { stopNotes } from '../home/ridge';
import { nextUp, startWords } from '../lesson/next';
import type { NextUp } from '../lesson/next';
import { lessonsDone } from '../progress/path';
import { pressInto } from '../shell/move';
import { esc, pillLink } from '../shell/parts';
import type { AppRoute, CourseRoute } from '../shell/routes';
import { addTabs, drawStreak, keepFocus, streakNow, toFirstVisit, topRow, watchTab } from '../tabs';
import { arriveBy, courseTabs, watchCourses } from '../tabs/courses';
import type { Turn } from '../tabs/courses';
import type { Handoff } from '../core/handoff';

/** A small link at the end of the page. */
export type PageLink = { readonly label: string } & ({ readonly to: AppRoute } | { /** An address, for a link that loads the app again. */ readonly href: string });

export interface CourseOptions {
  readonly course: CourseSpec;
  /** Small links under the list, which is how a deploy preview reaches its check pages from the Home Screen, where no address can be typed. */
  readonly links?: readonly PageLink[];
  /** Says the learner just came from the other course's tab. */
  readonly turned?: Handoff<Turn>;
}

/** What a section's row holds beside its number. */
const rowText = (name: string, line: string) => `<span class="rowtext"><b>${esc(name)}</b><small>${esc(line)}</small></span>`;

const NEXT = '<span class="tag57b">Next</span>';
const CHEVRON = '<svg class="chev36" width="14" height="8" viewBox="0 0 14 8" aria-hidden="true"><path d="M1 1l6 6 6-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const PLAY = '<svg width="14" height="14" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1l9 5-9 5z" fill="currentColor"/></svg><span>Play the tune</span>';
const STOP = '<svg width="14" height="14" viewBox="0 0 12 12" aria-hidden="true"><rect x="1.5" y="1.5" width="9" height="9" rx="2" fill="currentColor"/></svg><span>Stop</span>';
// How a tune plays, in seconds, as the songbook plays it.
const STYLE = { over: 0.35, least: 0.7, tail: 0.4 } as const;

/** The section the learner is in. Its button is added by the caller. */
function openRow(up: NextUp, number: number): string {
  const { section, done } = up;
  const total = section.lessons.length;
  const ridge = cardRidge(stopNotes(section), { width: 330, height: 70, radius: 3.5, state: done.size, label: `Section ${number}: ${done.size} of ${total} lessons done` });
  return `<li class="row16 open"><div class="rowtop"><span class="num16">${number}</span>${rowText(section.title, `Lesson ${up.number} of ${total}`)}${NEXT}</div>${ridge}</li>`;
}

/** A section that's finished, folded to one row. `open` unfolds it. Its checkpoint is won, so only its lessons are played again. */
function finishedRow(section: SectionSpec, number: number, open: boolean, href: (lesson: LessonSpec) => string): string {
  const tune = sectionTune(section);
  const { title } = tune;
  const id = `section-${esc(section.id)}`;
  const lessons = section.lessons.flatMap((lesson, i) => (lesson.kind === 'lesson' ? [`<li><a href="${esc(href(lesson))}" id="${id}-${esc(lesson.id)}"><span>${i + 1}</span>${esc(lesson.title)}</a></li>`] : []));
  return `<li class="row16 done fold36${open ? ' open36' : ''}" data-section="${esc(section.id)}"><button type="button" class="rowbtn29" id="${id}-row" data-open aria-expanded="${open}" aria-controls="${id}" aria-label="Section ${number}, ${esc(title)}, key of ${esc(section.key)}, finished"><span class="num16">${number}</span><span class="rowtext"><b>${esc(title)}</b><small>Key of ${esc(section.key)}</small></span>${CHEVRON}</button>
    <div class="panel36" id="${id}"${open ? '' : ' inert'}><div class="in36">${cardRidge(ridgeNotes(tune), { width: 330, height: 70, radius: 3.5, label: `${title} as a ridge` })}<button type="button" class="pill wide ghost playpill" id="${id}-play" data-play>${PLAY}</button><ol class="lessons36" aria-label="Play a lesson again">${lessons.join('')}</ol></div></div></li>`;
}

/** The next section, when nobody has written it yet. There is nothing in it to start. */
const waitingRow = (number: number, key: string, teaches: string, shape: readonly number[]) =>
  `<li class="row16 open next57b"><div class="rowtop"><span class="num16">${number}</span>${rowText(`Key of ${key}`, teaches)}${NEXT}</div>${cardRidge(shape, { width: 330, height: 70, state: 'locked', label: `Section ${number}, not open yet` })}</li>`;

/** A section that is written and not reached yet: its name, with its key under it as a finished one has. */
const writtenRow = (number: number, section: SectionSpec) => `<li class="row16 locked soon57"><span class="num16">${number}</span>${rowText(section.title, `Key of ${section.key}`)}</li>`;

/** A section still to come. */
const plannedRow = (number: number, key: string, teaches: string) => `<li class="row16 locked soon57"><span class="num16">${number}</span>${rowText(`Key of ${key}`, teaches)}</li>`;

export function courseMount({ course, links = [], turned }: CourseOptions): Mount<CourseRoute, AppRoute> {
  return (el, ctx) => {
    if (toFirstVisit(ctx, course)) return () => {};
    const doc = el.ownerDocument;
    let drawn = '';
    /** The finished sections that are unfolded, by ID. */
    const unfolded = new Set<string>();
    const numberOf = (section: SectionSpec) => course.sections.indexOf(section) + 1;

    // ---- a finished section's tune ----
    let timers: Cancel[] = [];
    let playing = false;
    const later = (seconds: number, run: () => void) => void timers.push(ctx.clock.after(seconds * 1000, run));
    const unlight = () => el.querySelectorAll('.lit').forEach((stop) => stop.classList.remove('lit'));
    function ended() {
      timers = [];
      playing = false;
      unlight();
      for (const button of el.querySelectorAll('[data-play]')) button.innerHTML = PLAY;
    }
    function quiet() {
      if (!playing) return;
      timers.forEach((cancel) => cancel());
      ctx.sound.hush();
      ended();
    }
    function press(button: Element, section: SectionSpec) {
      if (playing) return quiet();
      playing = true;
      button.innerHTML = STOP;
      onceHeard({ sound: ctx.sound, clock: ctx.clock, later }, () => playTune(sectionTune(section), {
        ...STYLE, sound: ctx.sound, later, end: ended,
        stop: (i) => {
          unlight();
          button.closest('.in36')?.querySelector(`.st[data-i="${i}"]`)?.classList.add('lit');
        },
      }));
    }
    function fold(row: HTMLElement, id: string) {
      quiet();
      const open = row.classList.toggle('open36');
      if (open) unfolded.add(id);
      else unfolded.delete(id);
      row.querySelector('[data-open]')?.setAttribute('aria-expanded', String(open));
      const panel = row.querySelector<HTMLElement>('.panel36');
      if (panel) panel.inert = !open;
    }
    /** True once Start is on its way into the lesson. A second tap does nothing. */
    let going = false;
    el.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const start = target?.closest<HTMLElement>('#start');
      if (start && going) return event.preventDefault();
      if (start && !(event.metaKey || event.ctrlKey || event.shiftKey)) {
        // Started here, inside the tap, so the lesson's sound plays. Safari starts sound nowhere else.
        ctx.sound.wake();
        const to = nextUp(ctx.store.events(course.id), course).route;
        // The button's outline grows into the lesson, and the rest of its row goes as it leaves them.
        going = pressInto(el, ctx.clock, start, () => ctx.nav.go(to), el.querySelectorAll('.row16.open > :not(#start)'));
        if (going) event.preventDefault();
        return;
      }
      const row = target?.closest<HTMLElement>('[data-section]');
      const section = course.sections.find((item) => item.id === row?.dataset['section']);
      if (!row || !section) return;
      const play = target?.closest('[data-play]');
      if (play) press(play, section);
      else if (target?.closest('[data-open]')) fold(row, section.id);
    }, { signal: ctx.signal });

    // A key held down presses a row once.
    el.addEventListener('keydown', (event) => {
      if (event.repeat && (event.key === 'Enter' || event.key === ' ') && event.target instanceof Element && event.target.closest('[data-section] button')) event.preventDefault();
    }, { signal: ctx.signal });

    function refresh() {
      if (doc.hidden) quiet();
      const events = ctx.store.events(course.id);
      const up = nextUp(events, course);
      const streak = streakNow(ctx, course);
      const key = JSON.stringify([up.section.id, up.done.size, up.lesson?.id, up.waitingFor, streak]);
      if (key === drawn) return;
      drawn = key;
      quiet();
      keepFocus(el, () => {
        const waiting = up.waitingFor !== null;
        const finished = course.sections.filter((section) => lessonsDone(events, section).size === section.lessons.length);
        const rows = finished.map((section) => finishedRow(section, numberOf(section), unfolded.has(section.id), (lesson) => ctx.nav.href({ name: 'lesson', params: { section: section.id, lesson: lesson.id } })));
        if (!waiting) rows.push(openRow(up, numberOf(up.section)));
        for (const section of course.sections) if (section !== up.section && !finished.includes(section)) rows.push(writtenRow(numberOf(section), section));
        const planned = course.planned.map(({ key: name, teaches, shape }, i) => (waiting && i === 0 ? waitingRow(course.sections.length + 1, name, teaches, shape) : plannedRow(course.sections.length + i + 1, name, teaches)));
        // Only a deploy preview has any. With none there is no row.
        el.innerHTML = `${topRow('<h1 class="title60">The course</h1>')}
          ${courseTabs(course)}<ol class="list list16 list29 list36">${rows.join('')}${planned.length ? `<li class="label57">Being written</li>${planned.join('')}` : ''}</ol>
          ${links.length === 0 ? '' : `<nav class="foot60" aria-label="More">${links.map((link) => `<a class="footlink" ${'to' in link ? `id="to-${link.to.name}" href="${esc(ctx.nav.href(link.to))}"` : `href="${esc(link.href)}"`}>${esc(link.label)}</a>`).join('')}</nav>`}`;
        if (!waiting) el.querySelector('.row16.open')?.append(pillLink(doc, { label: startWords(up, streak), wide: true, id: 'start', href: ctx.nav.href(up.route) }));
        drawStreak(el, streak);
        addTabs(el, ctx, 'course', course);
      });
    }

    refresh();
    watchCourses(el, ctx, course, 'course', () => turned?.leave({}));
    if (turned?.take()) arriveBy(el, ctx, course);
    return watchTab(el, ctx, refresh);
  };
}
