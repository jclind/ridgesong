/**
 * The parts more than one screen draws: the pill button, the round button, and the tab
 * bar. Their looks are in `src/screens.css`; this file is their markup, so every screen
 * builds them the same way and a check can compare one part with its design.
 *
 * Every plain button ticks as the finger goes down, sent by the host for anything that
 * matches `PRESSABLE` in `press.ts`. A part needs no listener for that.
 */

/** Whether the person asked their device for less motion. Read each time, since the setting can change. */
export function stillness(doc: Document): () => boolean {
  const query = doc.defaultView?.matchMedia('(prefers-reduced-motion: reduce)');
  return () => query?.matches === true;
}

/** Text made safe to put in markup. */
export const esc = (text: string): string => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

/** The app icon's line, through the notes D, G, E and G. */
export const MARK = 'M-40 394C-4 394 24 386 56 368C132 326 142 150 210 150C270 150 270 280.8 336 280.8C400 280.8 402 190 454 150C486 126 524 108 566 92';

/** Drawings, as markup. Each is hidden from a screen reader; its control carries the name. */
export const ICONS = {
  close: '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M1 1l12 12M13 1L1 13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  // Back, out of a screen: an arrow with a tail. Previous and next, within one: a bare chevron.
  back: '<svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true"><path d="M7 1L1 7l6 6M1 7h14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  previous: '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 2L4 8l6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  next: '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 2l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  // The three places, drawn the way the app draws them: the ridge, the list, the card.
  home: '<svg width="26" height="22" viewBox="0 0 26 22" aria-hidden="true"><path d="M1 19c4 0 5-13 9-13s4 7 7 7 3-5 8-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M1 21h24" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  course: '<svg width="24" height="22" viewBox="0 0 24 22" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="4" cy="4" r="2.6"/><path d="M11 4h12"/><circle cx="4" cy="11" r="2.6"/><path d="M11 11h12"/><circle cx="4" cy="18" r="2.6"/><path d="M11 18h12"/></g></svg>',
  // The streak: three piano keys, gray until today has its lesson.
  streak: '<svg class="ic" width="25" height="24" viewBox="0 0 25 24" aria-hidden="true"><rect class="g" x="1" y="1" width="7.6" height="22" rx="2"/><rect class="g" x="8.6" y="1" width="7.6" height="22" rx="2"/><rect class="g" x="16.2" y="1" width="7.6" height="22" rx="2"/><rect class="d" x="5.8" y="1" width="5.6" height="13" rx="1.5"/><rect class="d" x="13.4" y="1" width="5.6" height="13" rx="1.5"/></svg>',
  // A person. The app asks for no name and no picture, so there is nothing of the learner's own to draw.
  you: '<svg width="22" height="22" viewBox="0 0 20 20" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="10" cy="6.6" r="3.5"/><path d="M3.2 18c.8-3.7 3.5-5.6 6.8-5.6s6 1.9 6.8 5.6"/></g></svg>',
  // Settings, in the weight of the tab bar's drawings.
  gear: '<svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-linecap="round"><path d="M18.40 11.00L20.40 11.00M16.23 16.23L17.65 17.65M11.00 18.40L11.00 20.40M5.77 16.23L4.35 17.65M3.60 11.00L1.60 11.00M5.77 5.77L4.35 4.35M11.00 3.60L11.00 1.60M16.23 5.77L17.65 4.35" stroke-width="3.4"/><circle cx="11" cy="11" r="6.3" stroke-width="1.8" fill="var(--card)"/><circle cx="11" cy="11" r="2.4" stroke-width="1.8"/></g></svg>',
  songbook: '<svg width="20" height="24" viewBox="0 0 20 24" aria-hidden="true"><rect x="1.5" y="1.5" width="17" height="21" rx="4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M4.5 17c2.2 0 2.6-6.5 5-6.5s2.4 3.5 5.5 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
} as const;

export interface PillOptions {
  readonly label: string;
  /** As wide as the screen's column. */
  readonly wide?: boolean;
  /** An outline in place of the filled pill, for the quieter of two choices. */
  readonly ghost?: boolean;
  readonly id?: string;
  readonly disabled?: boolean;
  /** Set when the control sends its own haptic on the tap, so the shared tick stays out. */
  readonly ownHaptic?: boolean;
}

const pillClass = (options: PillOptions) => `pill${options.wide ? ' wide' : ''}${options.ghost ? ' ghost' : ''}`;

/** The app's main button. */
export function pill(doc: Document, options: PillOptions): HTMLButtonElement {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = pillClass(options);
  button.textContent = options.label;
  if (options.id) button.id = options.id;
  if (options.disabled) button.disabled = true;
  if (options.ownHaptic) button.dataset['h'] = 'own';
  return button;
}

/** A pill that is a link to another screen. `href` comes from `ctx.nav.href`. */
export function pillLink(doc: Document, options: PillOptions & { readonly href: string }): HTMLAnchorElement {
  const link = doc.createElement('a');
  link.className = `${pillClass(options)} linkpill`;
  link.href = options.href;
  link.textContent = options.label;
  if (options.id) link.id = options.id;
  return link;
}

export interface RoundOptions {
  /** What a screen reader says, since the button shows only a drawing. */
  readonly label: string;
  readonly icon: keyof typeof ICONS;
  readonly id?: string;
  /** With an address the round control is a link. `href` comes from `ctx.nav.href`. */
  readonly href?: string;
}

/** The 44 px round control at a screen's top corner: close, or back. */
export function round(doc: Document, options: RoundOptions): HTMLButtonElement | HTMLAnchorElement {
  let control: HTMLButtonElement | HTMLAnchorElement;
  if (options.href === undefined) {
    const button = doc.createElement('button');
    button.type = 'button';
    control = button;
  } else {
    const link = doc.createElement('a');
    link.href = options.href;
    control = link;
  }
  control.className = 'round';
  control.setAttribute('aria-label', options.label);
  control.innerHTML = ICONS[options.icon];
  if (options.id) control.id = options.id;
  return control;
}

export const TABS = [
  { key: 'home', label: 'Home' },
  { key: 'course', label: 'Course' },
  { key: 'songbook', label: 'Songbook' },
  { key: 'you', label: 'You' },
] as const;
export type TabKey = (typeof TABS)[number]['key'];

/** The dot a tab wears when its page has something for the learner to see. */
export const TAB_DOT = '<i class="dot99" aria-hidden="true"></i>';

/**
 * The bar at the foot of home, the course map, the songbook, and You. `here` is the tab the
 * screen is on. `href` gives each tab's address, from `ctx.nav.href`. `youSays` is what the
 * You tab's dot stands for, said after its name, when it wears one.
 */
export function tabbar(doc: Document, here: TabKey, href: (tab: TabKey) => string, youSays = ''): HTMLElement {
  const nav = doc.createElement('nav');
  nav.className = 'tabs57';
  nav.setAttribute('aria-label', 'Main');
  for (const { key, label } of TABS) {
    const tab = doc.createElement('a');
    tab.className = `tab57${key === here ? ' on' : ''}`;
    tab.id = `tab-${key}`;
    tab.href = href(key);
    if (key === here) tab.setAttribute('aria-current', 'page');
    tab.innerHTML = ICONS[key];
    const name = doc.createElement('span');
    name.textContent = label;
    tab.append(name);
    if (key === 'you' && youSays) {
      tab.setAttribute('aria-label', `${label}. ${youSays}`);
      tab.insertAdjacentHTML('beforeend', TAB_DOT);
    }
    nav.append(tab);
  }
  return nav;
}
