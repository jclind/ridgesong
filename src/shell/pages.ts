/**
 * The plain pages, as screens the host can mount: home as it stands before its design is
 * built, Credits, and a wrapper for a page built elsewhere. Each keeps to the controller contract.
 */
import type { Mount } from '../core/controller';
import { creditsPage } from '../credits';
import { APP_NAME } from '../name';
import type { AppRoute, CreditsRoute, HomeRoute } from './routes';

/** A link home shows under Credits. */
export interface HomeLink {
  readonly label: string;
  readonly to: AppRoute;
}

/**
 * Home until its design is built: the name, the way into the next lesson, and the way to
 * the credits. `more` adds links under Credits, which is how a deploy preview reaches the
 * check pages from the Home Screen, where no address can be typed.
 */
export const homePage =
  (more: readonly HomeLink[] = []): Mount<HomeRoute, AppRoute> =>
  (el, ctx) => {
    const doc = el.ownerDocument;
    const page = doc.createElement('div');
    page.className = 'home';
    const title = doc.createElement('h1');
    title.className = 'wordmark';
    title.textContent = APP_NAME;
    const lesson = doc.createElement('a');
    lesson.className = 'pill homestart';
    lesson.href = ctx.nav.href({ name: 'lesson' });
    lesson.textContent = 'Start the next lesson';
    const links = doc.createElement('div');
    links.className = 'footlinks';
    for (const { label, to } of [{ label: 'Credits', to: { name: 'credits' } as AppRoute }, ...more]) {
      const link = doc.createElement('a');
      link.className = 'footlink';
      link.href = ctx.nav.href(to);
      link.textContent = label;
      links.append(link);
    }
    page.append(title, lesson, links);
    el.replaceChildren(page);
    return () => {};
  };

export const home: Mount<HomeRoute, AppRoute> = homePage();

/**
 * A page built outside the shell, as a screen: the page's element, and a dispose if it has
 * one. Its Back link goes where the router says home is, whatever address the page wrote.
 */
export function plainPage<R extends AppRoute>(make: () => { readonly el: HTMLElement; dispose?(): void }): Mount<R, AppRoute> {
  return (el, ctx) => {
    const page = make();
    const back = page.el.querySelector<HTMLAnchorElement>('a.back');
    if (back) back.href = ctx.nav.href({ name: 'home' });
    el.replaceChildren(page.el);
    return () => page.dispose?.();
  };
}

export const credits: Mount<CreditsRoute, AppRoute> = plainPage(() => ({ el: creditsPage() }));
