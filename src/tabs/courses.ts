/**
 * Which of the app's courses is open, and the tabs on home and on the course page that change
 * it. The two pages share one tab bar, one streak, and one songbook, so a course is a side of
 * the same app and not another app.
 *
 * Nothing about it is saved. The course that is open is the one the learner went to last, and
 * after a reload the one they last played, which the log says. So it follows them to another
 * device with everything else.
 */
import type { Ctx, Mount, Route } from '../core/controller';
import { createHandoff } from '../core/handoff';
import type { Handoff } from '../core/handoff';
import type { Store } from '../core/storage';
import { coursesOf, everyEvent, lastPlayed } from '../engine/course';
import type { CourseSpec } from '../engine/course';
import { firstVisitOver } from '../progress/path';
import { esc, stillness } from '../shell/parts';
import type { AppRoute } from '../shell/routes';

type Log = Pick<Store, 'events'>;

export interface Shelf {
  /** The course a page is about: the one its address names, or names a section or a sitting of, or else the one that is open. */
  of(route: Route, store: Log): CourseSpec;
  /** What home looked like as the learner left for the other course, for that course's home to come in over. */
  readonly turned: Handoff<Turn>;
}
/** A range on its way out: its drawing, and its sky. */
export interface Turn {
  readonly html: string;
  readonly sky: string;
}

export function createShelf(first: CourseSpec): Shelf {
  const courses = coursesOf(first);
  let picked: CourseSpec | null = null;
  return {
    turned: createHandoff<Turn>(),
    of({ params = {} }, store) {
      // The first visit comes before every course, and the first course has it.
      if (!firstVisitOver(everyEvent(store, first))) return courses[0] ?? first;
      const named = courses.find(({ id }) => id === params['course']);
      if (named) return (picked = named);
      const { section, run, streak } = params;
      const about = courses.find(({ sections }) => section !== undefined && sections.some(({ id }) => id === section))
        ?? courses.find(({ id }) => [run, streak].some((sitting) => sitting !== undefined && store.events(id).some((event) => event.run.id === sitting)));
      return about ?? picked ?? lastPlayed(store, first);
    },
  };
}

/** A screen for whichever course its page is about. `make` is called with the course each time the page is mounted. */
export const onShelf = <Here extends Route, Any extends Route>(shelf: Shelf, make: (course: CourseSpec) => Mount<Here, Any>): Mount<Here, Any> =>
  (el, ctx) => make(shelf.of(ctx.route, ctx.store))(el, ctx);

/** A tab for each course, the open one joined to what is under it. Nothing for an app with one course. */
export function courseTabs(course: CourseSpec): string {
  const courses = coursesOf(course);
  if (courses.length < 2) return '';
  return `<div class="courses101" role="group" aria-label="Course">${courses.map(({ id, title }) => `<button type="button" id="course-${esc(id)}" data-course="${esc(id)}" aria-pressed="${id === course.id}">${esc(title)}</button>`).join('')}</div>`;
}

/** Goes to the other course's `page` when its tab is tapped. `leave` runs first, while the page is still there. */
export function watchCourses(el: HTMLElement, ctx: Ctx<Route, AppRoute>, course: CourseSpec, page: 'home' | 'course', leave: () => void = () => {}): void {
  el.addEventListener('click', (event) => {
    const to = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-course]')?.dataset['course'] : undefined;
    if (to === undefined || to === course.id) return;
    leave();
    // In place of this page, so Back leaves both courses' pages at once.
    ctx.nav.go({ name: page, params: { course: to } }, { replace: true });
  }, { signal: ctx.signal });
}

/** On a page the other course's tab led to: says the course, and puts the keyboard back on its tab. */
export function arriveBy(el: HTMLElement, ctx: Ctx<Route, AppRoute>, course: CourseSpec): void {
  if (ctx.route.params?.['course'] !== course.id) return;
  ctx.live.say(`${course.title} course`);
  // After the shell has put focus on the screen itself.
  ctx.clock.frame(() => el.querySelector<HTMLElement>(`#course-${course.id}`)?.focus({ preventScroll: true }));
}

/** How long one range takes to give way to the other, in ms. The stylesheet's moves are over by then. */
const TURN = 900;

/** Lays the range the learner left over the one that is coming in, which rises as it sinks. */
export function turnRange(el: HTMLElement, ctx: Pick<Ctx, 'clock'>, { html, sky }: Turn): void {
  const now = el.querySelector<HTMLElement>('.sky69');
  if (!now || stillness(el.ownerDocument)()) return;
  const was = el.ownerDocument.createElement('div');
  was.className = 'was101';
  was.setAttribute('aria-hidden', 'true');
  was.innerHTML = html;
  // Nothing finds its own part by a name the copy also has.
  for (const named of was.querySelectorAll('[id]:not(clipPath)')) named.removeAttribute('id');
  now.append(was);
  now.style.setProperty('--was-sky', sky);
  now.classList.add('turning101');
  ctx.clock.after(TURN, () => {
    was.remove();
    now.classList.remove('turning101');
  });
}
