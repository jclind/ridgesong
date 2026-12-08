/**
 * The plain pages, as screens the host can mount: home as it stands before its design is
 * built, Credits, and a wrapper for a page built elsewhere. Each keeps to the controller contract.
 */
import type { Mount } from '../core/controller';
import { creditsPage } from '../credits';
import { APP_NAME } from '../name';
import type { AppRoute, CreditsRoute, HomeRoute } from './routes';

/** Home until step 9 builds it: the name, and the way to the credits. */
export const home: Mount<HomeRoute, AppRoute> = (el, ctx) => {
  const doc = el.ownerDocument;
  const page = doc.createElement('div');
  page.className = 'home';
  const title = doc.createElement('h1');
  title.className = 'wordmark';
  title.textContent = APP_NAME;
  const credits = doc.createElement('a');
  credits.className = 'footlink';
  credits.href = ctx.nav.href({ name: 'credits' });
  credits.textContent = 'Credits';
  page.append(title, credits);
  el.replaceChildren(page);
  return () => {};
};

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
