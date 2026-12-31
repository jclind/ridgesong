/**
 * The third-party work the app ships, and the page that credits it. `NOTICE` at the top of
 * the repo says the same, and a test keeps the two in step. The piano's license asks for
 * its credit wherever the samples are served, so this page ships in the same build as them.
 */

export interface Credit {
  /** What it is in the app. */
  readonly part: string;
  readonly title: string;
  readonly author: string;
  readonly source: string;
  readonly license: string;
  readonly licenseUrl: string;
  /** What was changed from the source. */
  readonly changes: string;
  /** Where the changed copies came from, when someone else made them. */
  readonly via?: { readonly label: string; readonly url: string };
}

export const CREDITS: readonly Credit[] = [
  {
    part: 'Piano',
    title: 'Salamander Grand Piano V3',
    author: 'Alexander Holm',
    source: 'https://archive.org/details/SalamanderGrandPianoV3',
    license: 'Creative Commons Attribution 3.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/3.0/',
    changes: 'The app uses 17 of the notes, as the MP3 copies made by the Tone.js project, each cut to its first 6 seconds.',
    via: { label: 'The Tone.js copies', url: 'https://github.com/Tonejs/audio' },
  },
  {
    part: 'Typeface',
    title: 'Onest',
    author: 'The Onest Project Authors',
    source: 'https://github.com/simpals/onest',
    license: 'SIL Open Font License 1.1',
    // The site's copy, by its full address, so it opens in the browser. In the app its own copy would open in place of the app, with no way back.
    licenseUrl: 'https://ridgesong.jesselind.com/licenses/Onest-OFL.txt',
    changes: 'Unchanged, from the @fontsource/onest package.',
  },
  {
    part: 'Music symbols',
    title: 'Bravura',
    author: 'Steinberg Media Technologies GmbH',
    source: 'https://github.com/steinbergmedia/bravura',
    license: 'SIL Open Font License 1.1',
    licenseUrl: 'https://ridgesong.jesselind.com/licenses/Bravura-OFL.txt',
    changes: 'The app uses the outlines of 12 symbols, turned into drawings.',
  },
];

const link = (href: string, text: string): HTMLAnchorElement => {
  const a = document.createElement('a');
  a.href = href;
  a.textContent = text;
  if (/^https?:/.test(href)) {
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
  }
  return a;
};

/** The Credits page. */
export function creditsPage(): HTMLElement {
  const page = document.createElement('div');
  page.className = 'page credits';
  const back = link('#', 'Back');
  back.className = 'back';
  const title = document.createElement('h1');
  title.textContent = 'Credits';
  const list = document.createElement('dl');
  for (const credit of CREDITS) {
    const part = document.createElement('dt');
    part.textContent = credit.part;
    const what = document.createElement('dd');
    const name = document.createElement('p');
    name.className = 'work';
    name.append(link(credit.source, credit.title), ` by ${credit.author}`);
    const terms = document.createElement('p');
    terms.append('Licensed under ', link(credit.licenseUrl, credit.license), '.');
    const changes = document.createElement('p');
    changes.textContent = credit.changes;
    what.append(name, terms, changes);
    if (credit.via) {
      const via = document.createElement('p');
      via.append(link(credit.via.url, credit.via.label));
      what.append(via);
    }
    list.append(part, what);
  }
  page.append(back, title, list);
  return page;
}
