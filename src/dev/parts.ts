/**
 * The shared parts on a screen of their own, one at a time or all together, so a check can
 * compare each with the same part in the designs. `?part=` names one: pill, ghost, close,
 * back, or tabs. Not in a production build.
 */
import type { Mount } from '../core/controller';
import { pill, round, tabbar } from '../shell/parts';
import type { AppRoute, PartsRoute } from '../shell/routes';

export const PART_NAMES = ['pill', 'ghost', 'close', 'back', 'tabs'] as const;
export type PartName = (typeof PART_NAMES)[number];

export const mount: Mount<PartsRoute, AppRoute> = (el, ctx) => {
  const doc = el.ownerDocument;
  const here = ctx.nav.href(ctx.route);
  const box = (className: string, ...children: Node[]) => {
    const div = doc.createElement('div');
    div.className = className;
    div.append(...children);
    return div;
  };
  const builders: Record<PartName, () => Node> = {
    // Each sits where its design has it: the top row holds a round control, the foot holds a pill.
    pill: () => box('done-btns', pill(doc, { label: 'Continue', wide: true, id: 'part' })),
    ghost: () => box('go tail', pill(doc, { label: 'Got it', wide: true, ghost: true, id: 'part' })),
    close: () => box('ltop', round(doc, { label: 'Close lesson', icon: 'close', id: 'part' })),
    back: () => box('ltop', round(doc, { label: 'Back to home', icon: 'back', id: 'part', href: here })),
    tabs: () => tabbar(doc, 'home', () => here),
  };
  const asked = ctx.route.params?.part;
  const one = PART_NAMES.find((name) => name === asked);
  if (one) {
    el.replaceChildren(builders[one]());
  } else {
    const title = doc.createElement('h1');
    title.className = 'partstitle';
    title.textContent = 'Shared parts';
    el.replaceChildren(
      title,
      ...PART_NAMES.filter((name) => name !== 'tabs').map((name) => {
        const label = doc.createElement('small');
        label.className = 'partlabel';
        label.textContent = name;
        return box('partrow', label, builders[name]());
      }),
      builders.tabs(),
    );
  }
  const said = (event: Event) => {
    const control = (event.target as Element | null)?.closest('button, a');
    if (!control) return;
    if (control.tagName === 'A') event.preventDefault();
    ctx.sound.wake();
    ctx.live.say(`${control.getAttribute('aria-label') ?? control.textContent ?? 'A part'} pressed.`);
  };
  el.addEventListener('click', said);
  return () => el.removeEventListener('click', said);
};
