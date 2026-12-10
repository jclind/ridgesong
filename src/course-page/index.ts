/**
 * The course: every section on one page. The section the learner is in is an open card with
 * its ridge and the button that plays its next lesson. The sections nobody has written yet
 * are quiet rows under it. At the end is a row of small links, Credits among them.
 */
import { cardRidge } from '../cards/ridge';
import type { Mount } from '../core/controller';
import type { CourseSpec, SectionSpec } from '../engine/course';
import { stopNotes } from '../home/ridge';
import { nextUp, playLabel } from '../lesson/next';
import type { NextUp } from '../lesson/next';
import { esc, pillLink } from '../shell/parts';
import type { AppRoute, CourseRoute } from '../shell/routes';
import { addTabs, drawStreak, keepFocus, streakNow, toFirstVisit, topRow, watchTab } from '../tabs';

/** A small link at the end of the page. */
export interface PageLink {
  readonly label: string;
  readonly to: AppRoute;
}

export interface CourseOptions {
  readonly course: CourseSpec;
  /** Links beside Credits, which is how a deploy preview reaches its check pages from the Home Screen, where no address can be typed. */
  readonly links?: readonly PageLink[];
}

/** What a section's row holds beside its number. */
const rowText = (key: string, line: string) => `<span class="rowtext"><b>Key of ${esc(key)}</b><small>${esc(line)}</small></span>`;

/** The section the learner is in. Its button is added by the caller. */
function openRow(up: NextUp, number: number): string {
  const { section, done } = up;
  const total = section.lessons.length;
  const line = up.waitingFor === null ? `Lesson ${up.number} of ${total}` : `Until ${up.waitingFor === 'checkpoint' ? 'the checkpoint' : `section ${number + 1}`} is ready`;
  const tag = up.waitingFor === null ? '<span class="tag57b">Next</span>' : '';
  const ridge = cardRidge(stopNotes(section), { width: 330, height: 70, radius: 3.5, state: done.size, label: `Section ${number}: ${done.size} of ${total} lessons done` });
  return `<li class="row16 open"><div class="rowtop"><span class="num16">${number}</span>${rowText(section.key, line)}${tag}</div>${ridge}</li>`;
}

/** A section nobody has written yet. */
const plannedRow = (number: number, key: string, teaches: string) => `<li class="row16 locked soon57"><span class="num16">${number}</span>${rowText(key, teaches)}</li>`;

export function courseMount({ course, links = [] }: CourseOptions): Mount<CourseRoute, AppRoute> {
  return (el, ctx) => {
    if (toFirstVisit(ctx, course)) return () => {};
    const doc = el.ownerDocument;
    let drawn = '';
    const numberOf = (section: SectionSpec) => course.sections.indexOf(section) + 1;

    function refresh() {
      const up = nextUp(ctx.store.events(course.id), course);
      const streak = streakNow(ctx, course);
      const key = JSON.stringify([up.section.id, up.done.size, up.lesson.id, up.waitingFor, streak]);
      if (key === drawn) return;
      drawn = key;
      keepFocus(el, () => {
        // A section joins the list here when it's written: one that's finished folds shut above the open one.
        const planned = course.planned.map(({ key: name, teaches }, i) => plannedRow(course.sections.length + i + 1, name, teaches));
        const small: readonly PageLink[] = [{ label: 'Credits', to: { name: 'credits' } }, ...links];
        el.innerHTML = `${topRow('<h1 class="title60">The course</h1>')}
          <ol class="list list16 list29 list36">${openRow(up, numberOf(up.section))}${planned.length ? `<li class="label57">Being written</li>${planned.join('')}` : ''}</ol>
          <nav class="foot60" aria-label="More">${small.map(({ label, to }) => `<a class="footlink" id="to-${to.name}" href="${esc(ctx.nav.href(to))}">${esc(label)}</a>`).join('')}</nav>`;
        const label = up.waitingFor !== null ? playLabel(up) : up.done.size > 0 ? 'Continue' : 'Start';
        el.querySelector('.row16.open')?.append(pillLink(doc, { label, wide: true, id: 'start', href: ctx.nav.href(up.route), ghost: up.waitingFor !== null && streak.todayDone }));
        drawStreak(el, streak);
        addTabs(el, ctx, 'course');
      });
    }

    refresh();
    return watchTab(el, ctx, refresh);
  };
}
