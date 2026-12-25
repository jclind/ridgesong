/**
 * You, the fourth tab: what the learner has, in the app's own drawings, and the way to an
 * account that keeps it.
 */
import type { Ctx, Mount } from '../core/controller';
import type { CourseSpec } from '../engine/course';
import type { Place } from '../offer/words';
import type { AppRoute, YouRoute } from '../shell/routes';
import { addTabs, toFirstVisit, watchTab } from '../tabs';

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

export function youMount({ course }: YouOptions): Mount<YouRoute, AppRoute> {
  return (el, ctx: YouCtx) => {
    if (toFirstVisit(ctx, course)) return () => {};
    const refresh = () => {
      el.innerHTML = '<header class="hdr60"><div class="bar60"><h1 class="title60">You</h1></div></header>';
      addTabs(el, ctx, 'you', course);
    };
    refresh();
    return watchTab(el, ctx, refresh);
  };
}
