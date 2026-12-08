/**
 * Every place in the app, as data. The router turns a route into an address and back, and
 * no other code builds or reads one.
 */
import type { Route } from '../core/controller';

export type HomeRoute = { readonly name: 'home' };
export type CreditsRoute = { readonly name: 'credits' };
/** The sound check page. Linked from nowhere; reached by its address. */
export type SoundRoute = { readonly name: 'sound' };
/** The shared parts on their own, for the checks that compare them with the designs. Not in a production build. */
export type PartsRoute = { readonly name: 'parts'; readonly params?: { readonly part?: string; readonly state?: string } };

/** The top edge check page, for an iPhone opened from the Home Screen. `top` and `band` open it in a known state. */
export type EdgeRoute = { readonly name: 'edge'; readonly params?: { readonly top?: string; readonly band?: string } };

export type AppRoute = HomeRoute | CreditsRoute | SoundRoute | EdgeRoute | PartsRoute;
export type RouteName = AppRoute['name'];

/** The route an empty or unknown address shows, and where `back` lands when there is nowhere to go back to. */
export const HOME: HomeRoute = { name: 'home' };

/** Route names an address may use. A name outside this list shows home. */
export const ROUTE_NAMES: readonly RouteName[] = ['home', 'credits', 'sound', 'edge', 'parts'];

export const isRouteName = (name: string): name is RouteName => (ROUTE_NAMES as readonly string[]).includes(name);

/** Narrows a parsed address to a route the app has. Anything else is home. */
export function appRoute(route: Route): AppRoute {
  if (!isRouteName(route.name)) return HOME;
  if (route.name === 'parts') return route.params ? { name: 'parts', params: route.params } : { name: 'parts' };
  if (route.name === 'edge') return route.params ? { name: 'edge', params: route.params } : { name: 'edge' };
  return { name: route.name };
}
