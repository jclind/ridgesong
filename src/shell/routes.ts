/**
 * Every place in the app, as data. The router turns a route into an address and back, and
 * no other code builds or reads one.
 */
import { isNewId } from '../core/events';
import type { Route } from '../core/controller';

export type HomeRoute = { readonly name: 'home' };
/** The course: every section, on one page. */
export type CourseRoute = { readonly name: 'course' };
/** The songbook: a card for every tune. It opens on a section's card when `section` names one, and on the newest otherwise. */
export type SongbookRoute = { readonly name: 'songbook'; readonly params?: { readonly section?: string } };
export type CreditsRoute = { readonly name: 'credits' };
/** The privacy policy. `privacy.html` holds the same words on a page of its own. */
export type PrivacyRoute = { readonly name: 'privacy' };
/** About: where progress is saved, and the backup code. `page` is `backup` or `restore` where those have pages of their own. */
export type AboutRoute = { readonly name: 'about'; readonly params?: { readonly page?: string } };
/** The sound check page. Linked from nowhere; reached by its address. */
export type SoundRoute = { readonly name: 'sound' };
/** The shared parts on their own, for the checks that compare them with the designs. Not in a production build. */
export type PartsRoute = { readonly name: 'parts'; readonly params?: { readonly part?: string; readonly state?: string } };

/** The top edge check page, for an iPhone opened from the Home Screen. `top` and `band` open it in a known state. */
export type EdgeRoute = { readonly name: 'edge'; readonly params?: { readonly top?: string; readonly band?: string } };

/**
 * A lesson. With no params it is the learner's next lesson. `run` names the sitting, so a
 * reload picks the same one back up. `streak` is a run that gave today its lesson and whose
 * streak page has not been shown, carried along while a checkpoint is tried again. `sample` asks for a fixed sample lesson, which only a
 * build that is not production has.
 */
export type LessonRoute = { readonly name: 'lesson'; readonly params?: { readonly section?: string; readonly lesson?: string; readonly run?: string; readonly streak?: string; readonly sample?: string } };
/**
 * What a checkpoint ends in: the hill it climbed, or the mountain lighting up and the
 * section's card. `run` is the try. `streak` is a run whose streak page is still to come.
 */
export type CheckpointEndRoute = { readonly name: 'checkpoint-end'; readonly params?: { readonly run?: string; readonly streak?: string } };
/**
 * The pages after a lesson: the stats, then, for the lesson that gave its day a lesson, the
 * streak. `run` is the sitting they are about. `day` is `first` when that sitting was the
 * day's first, and `page` is `streak` on the second page, so a reload comes back to the
 * same one. Before the stats of the checkpoint that won the course's first card, `page` is
 * `test`: the page that says what a mastery test is and when the card's opens.
 */
export type LessonEndRoute = { readonly name: 'lesson-end'; readonly params?: { readonly run?: string; readonly day?: string; readonly page?: string } };
/** A section's mastery test. With no `run` it is the page before it. `run` is the try, so a reload picks it back up. */
export type TestRoute = { readonly name: 'test'; readonly params?: { readonly section?: string; readonly run?: string } };
/** What a mastery test ends in: the card turning foil, or the skills and where the misses were. `run` is the try. */
/** `streak` is a run whose streak page is still to come: the test's own, when it gave its day a lesson. */
export type TestEndRoute = { readonly name: 'test-end'; readonly params?: { readonly run?: string; readonly streak?: string } };
/** The practice lesson of a section's card. `run` names the sitting. */
export type PracticeRoute = { readonly name: 'practice'; readonly params?: { readonly section?: string; readonly run?: string; readonly streak?: string } };
/** The review, which home offers once the course has no lesson left. `run` names the sitting. */
export type ReviewRoute = { readonly name: 'review'; readonly params?: { readonly run?: string } };
/** The streak page, behind home's streak chip. */
export type StreakRoute = { readonly name: 'streak' };
/**
 * The first visit. With no `page` it is the opening page. The page shown is worked out from
 * what is saved, so an address that names another page is moved on to the right one.
 */
export type FirstRoute = { readonly name: 'first'; readonly params?: { readonly page?: string } };
export type AppRoute = HomeRoute | CourseRoute | SongbookRoute | CreditsRoute | PrivacyRoute | AboutRoute | SoundRoute | EdgeRoute | PartsRoute | LessonRoute | CheckpointEndRoute | LessonEndRoute | TestRoute | TestEndRoute | PracticeRoute | ReviewRoute | StreakRoute | FirstRoute;
export type RouteName = AppRoute['name'];

/** The route an empty or unknown address shows, and where `back` lands when there is nowhere to go back to. */
export const HOME: HomeRoute = { name: 'home' };

/** Route names an address may use. A name outside this list shows home. */
export const ROUTE_NAMES: readonly RouteName[] = ['home', 'course', 'songbook', 'credits', 'privacy', 'about', 'sound', 'edge', 'parts', 'lesson', 'checkpoint-end', 'lesson-end', 'test', 'test-end', 'practice', 'review', 'streak', 'first'];

export const isRouteName = (name: string): name is RouteName => (ROUTE_NAMES as readonly string[]).includes(name);

/** Narrows a parsed address to a route the app has. Anything else is home. */
export function appRoute(route: Route, savedRunIds: readonly string[] = []): AppRoute {
  if (route.params) {
    route = { ...route, params: Object.fromEntries(Object.entries(route.params).filter(([key, value]) =>
      (key !== 'run' && key !== 'streak') || isNewId(value) || savedRunIds.includes(value),
    )) };
  }
  if (!isRouteName(route.name)) return HOME;
  if (route.name === 'parts') return route.params ? { name: 'parts', params: route.params } : { name: 'parts' };
  if (route.name === 'edge') return route.params ? { name: 'edge', params: route.params } : { name: 'edge' };
  if (route.name === 'lesson') return route.params ? { name: 'lesson', params: route.params } : { name: 'lesson' };
  if (route.name === 'checkpoint-end') return route.params ? { name: 'checkpoint-end', params: route.params } : { name: 'checkpoint-end' };
  if (route.name === 'lesson-end') return route.params ? { name: 'lesson-end', params: route.params } : { name: 'lesson-end' };
  if (route.name === 'songbook') return route.params ? { name: 'songbook', params: route.params } : { name: 'songbook' };
  if (route.name === 'test') return route.params ? { name: 'test', params: route.params } : { name: 'test' };
  if (route.name === 'test-end') return route.params ? { name: 'test-end', params: route.params } : { name: 'test-end' };
  if (route.name === 'practice') return route.params ? { name: 'practice', params: route.params } : { name: 'practice' };
  if (route.name === 'review') return route.params ? { name: 'review', params: route.params } : { name: 'review' };
  if (route.name === 'about') return route.params ? { name: 'about', params: route.params } : { name: 'about' };
  if (route.name === 'first') return route.params ? { name: 'first', params: route.params } : { name: 'first' };
  return { name: route.name };
}
