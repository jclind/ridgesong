/**
 * The plain pages, as screens the host can mount: Credits, and a wrapper for a page built
 * elsewhere. Each keeps to the controller contract.
 */
import type { Mount } from '../core/controller';
import { creditsPage } from '../credits';
import type { AppRoute, CreditsRoute } from './routes';

/**
 * A page built outside the shell, as a screen: the page's element, and a dispose if it has
 * one. Its Back link goes to the screen before, and home when there is none.
 */
export function plainPage<R extends AppRoute>(make: () => { readonly el: HTMLElement; dispose?(): void }): Mount<R, AppRoute> {
  return (el, ctx) => {
    const page = make();
    const back = page.el.querySelector<HTMLAnchorElement>('a.back');
    if (back) back.href = ctx.nav.href({ name: 'home' });
    back?.addEventListener('click', (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey) return;
      event.preventDefault();
      ctx.nav.back();
    }, { signal: ctx.signal });
    el.replaceChildren(page.el);
    return () => page.dispose?.();
  };
}

export const credits: Mount<CreditsRoute, AppRoute> = plainPage(() => ({ el: creditsPage() }));
