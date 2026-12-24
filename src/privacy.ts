/**
 * The privacy policy, as data, and the two ways it is drawn: a page inside the app at
 * `#/privacy`, and the text that fills `privacy.html`, a page with no script that a store
 * listing can link to. One list of words feeds both, so they can't drift apart.
 *
 * Every sentence here is a claim about what the code does. Change the words only in the
 * pull request that changes the code, and change `UPDATED` with them.
 * `tests/privacy.test.ts` holds the claims a test can check.
 */

/**
 * True once the About page offers signing in. `tests/privacy.test.ts` fails when this and
 * the entry disagree, so the step that starts sync turns it on.
 *
 * What the words say with it on, which that step has to make true:
 * - Signing in is Sign in with Apple, on About, and no progress is sent before it.
 * - It asks Apple for no name and no email address.
 * - The account is on Firebase Authentication, and the events on Cloud Firestore in the
 *   United States, readable only by their own account.
 * - Signing out leaves progress on the device and on the server.
 * - Delete account, on About, removes the account and its events from the server.
 */
export const ACCOUNTS_ON = false;

/** The day the words last changed. */
export const UPDATED = 'December 23, 2026';

/** Where a reader writes to. */
export const CONTACT = 'apps@jesselind.com';

export interface PolicyLink {
  readonly text: string;
  readonly href: string;
}

/** A run of words, with links among them. */
export type Words = string | readonly (string | PolicyLink)[];

/** One thing that leaves the device: what, and when and where to. */
export interface Leaves {
  readonly what: string;
  readonly when: string;
}

export interface PolicySection {
  readonly title: string;
  readonly paragraphs: readonly Words[];
  /** A short list after the paragraphs. */
  readonly list?: readonly Words[];
}

export interface Policy {
  readonly updated: string;
  readonly lead: string;
  /** Everything that leaves the device, at a glance. The sections say the rest. */
  readonly leaves: readonly Leaves[];
  readonly sections: readonly PolicySection[];
}

const mail: PolicyLink = { text: CONTACT, href: `mailto:${CONTACT}` };
/** The other companies' own pages about what they do with what reaches them. */
const NETLIFY: PolicyLink = { text: "Netlify's privacy policy", href: 'https://www.netlify.com/privacy/' };
const AKISMET: PolicyLink = { text: "Akismet's privacy policy", href: 'https://akismet.com/privacy/' };
const FIREBASE: PolicyLink = { text: "Google's page on privacy in Firebase", href: 'https://firebase.google.com/support/privacy' };

/** The policy. `accounts` is whether the app offers signing in. */
export function policy(accounts: boolean = ACCOUNTS_ON): Policy {
  return {
    updated: UPDATED,
    lead: accounts
      ? 'Ridgesong has no ads, no analytics, and no trackers. Your progress is saved on your device, and it stays there unless you sign in.'
      : 'Ridgesong has no ads, no analytics, no trackers, and no accounts. Your progress is saved on your device and is sent nowhere.',
    leaves: [
      { what: 'A report about a question', when: "When you send one. It goes to Netlify, the site's host, and then to me." },
      ...(accounts ? [{ what: 'Your progress', when: "Only after you sign in. It goes to Google's Firebase, so your devices hold the same progress." }] : []),
      { what: 'A backup code', when: 'When you copy one. It goes to your clipboard, and from there wherever you paste it.' },
      { what: 'Your IP address and browser type', when: 'Whenever a browser opens the site, as with any website. Netlify, the host, sees them.' },
    ],
    sections: [
      {
        title: 'What is saved on your device',
        paragraphs: [
          'Ridgesong saves your progress as a list of what happened in each lesson: which questions were asked, whether you got each one right, what you picked or played, how long it took, and the date and time. Your streak, your cards, and your XP are worked out from that list. It holds no name, no email address, and no ID for your device.',
          "In a browser, the list is kept in that browser's storage for this site. Ridgesong sets no cookies. In the iPhone app, the list is kept in the app's own storage on the phone, along with your daily reminder settings, the days the app offered the reminder, and the times of the reminders it has set. If you back up your phone, the backup includes it, as it does for other apps.",
        ],
      },
      {
        title: 'The backup code',
        paragraphs: ['The About page can copy a backup code. The code is that same list, packed into text. Ridgesong makes it on your device and puts it on your clipboard. Where it goes from there is up to you and your device: some phones and computers share a clipboard with each other. Anyone who has the code can load your progress from it.'],
      },
      {
        title: 'Reports about a question',
        paragraphs: [
          'The flag on an answer lets you report a question. A report holds what you wrote, which question it was, and which build of Ridgesong you were using. It holds nothing about your progress or who you are.',
          'The report goes to Netlify, which hosts the site. Netlify adds the time, your IP address, what kind of browser or phone sent it, and the address of the page it came from. It checks each report for spam with a service named Akismet, keeps it, and emails me a copy. I read reports to fix questions.',
          ['A report is kept until I delete it. To have yours deleted, write to ', mail, ' with roughly when you sent it and what it said.'],
        ],
      },
      {
        title: 'The site and its host',
        paragraphs: [
          "Netlify serves the site's files. Like any web host, it sees your IP address, what kind of browser you use, and which file was asked for, each time your browser asks for one. Ridgesong adds no analytics on top of that.",
          "Everything Ridgesong needs comes from the site itself, its typeface and its piano sounds included, so loading it sends your browser to no other company. Nothing follows you from site to site, so a browser's Do Not Track setting has nothing to turn off.",
          accounts
            ? 'The iPhone app carries its own copy of all of it. It contacts the site only to send a report, and Google only while you are signed in.'
            : 'The iPhone app carries its own copy of all of it. It contacts the site only to send a report.',
          accounts
            ? ['Each company says what it does with what it sees: ', NETLIFY, ', ', AKISMET, ', and ', FIREBASE, '.']
            : ['Each company says what it does with what it sees: ', NETLIFY, ' and ', AKISMET, '.'],
        ],
      },
      {
        title: 'The daily reminder',
        paragraphs: ['The iPhone app can remind you once a day, if you turn that on. The app works out each reminder from your progress and sets it on the phone itself. No server sends it, and nothing about it leaves the phone.'],
      },
      accounts
        ? {
            title: 'Signing in',
            paragraphs: [
              'Ridgesong works without an account, and your progress is sent nowhere until you sign in. Signing in is on the About page, with Sign in with Apple. It is there for one reason: so that your phone and your browser hold the same progress.',
            ],
            list: [
              'Apple gives Ridgesong an ID for your account. Ridgesong asks Apple for no name and no email address.',
              "Ridgesong keeps the account, and a copy of your progress under it, on Google's Firebase. The copy is the list described above, with what you did before you signed in, and the time each entry reached the server.",
              'Google stores this for Ridgesong in the United States. It sees your IP address when your device signs in or syncs, and it keeps the IP addresses of sign-ins for a few weeks to guard against abuse.',
              'Only your account can read your progress there. I run the server, so I can see it too. I use it for nothing but keeping your devices in step: no ads, no statistics, and no sharing.',
              'A signed-in device also remembers which account it joined and which entries it has sent.',
              'Signing out stops the syncing. Your progress stays on the device and on the server.',
            ],
          }
        : {
            title: 'Accounts',
            paragraphs: ['Ridgesong has no accounts. There is nothing to sign in to, and no server holds your progress.'],
          },
      {
        title: 'Deleting what is saved',
        paragraphs: [],
        list: [
          "In a browser, close every Ridgesong tab, then clear this site's data in the browser's settings. A tab left open saves your progress again.",
          'For the iPhone app, delete the app.',
          ...(accounts ? ['Delete account, on the About page, removes your account and every entry stored under it. Google clears them from its backups within about six months. Progress already on your devices stays until you remove it there.'] : []),
          ['For a report, write to ', mail, '.'],
        ],
      },
      {
        title: 'Children',
        paragraphs: [
          accounts
            ? ['Ridgesong is written for anyone learning music. It is not aimed at children under 13, and it never asks for a name, an age, or an email address. If you are a parent and think your child has an account, write to ', mail, ' and I will delete it.']
            : 'Ridgesong is written for anyone learning music. It is not aimed at children under 13, and it never asks for a name, an age, or an email address.',
        ],
      },
      {
        title: 'Who runs Ridgesong',
        paragraphs: [
          ['One person makes and runs Ridgesong, in the United States. Write to ', mail, ' about anything on this page. You can ask what is held about you, or ask for it to be deleted. If you live in the EU or the UK, you can also complain to your data protection authority.'],
          'When this page changes, the date at the top changes.',
        ],
      },
    ],
  };
}

const pieces = (words: Words): readonly (string | PolicyLink)[] => (typeof words === 'string' ? [words] : words);

/** Every word of a policy as one text, for a test and for a search. */
export function policyText(from: Policy = policy()): string {
  const said = (words: Words) => pieces(words).map((piece) => (typeof piece === 'string' ? piece : piece.text)).join('');
  return [
    from.lead,
    ...from.leaves.flatMap((row) => [row.what, row.when]),
    ...from.sections.flatMap((section) => [section.title, ...section.paragraphs.map(said), ...(section.list ?? []).map(said)]),
  ].join('\n');
}

const outside = (href: string) => /^https?:/.test(href);

/** Fills `into` with the policy: the date, the lead, what leaves the device, then each section. */
function draw(doc: Document, into: HTMLElement, from: Policy): void {
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] => {
    const made = doc.createElement(tag);
    if (className) made.className = className;
    if (text !== undefined) made.textContent = text;
    return made;
  };
  const fill = (el: HTMLElement, words: Words) => {
    for (const piece of pieces(words)) {
      if (typeof piece === 'string') {
        el.append(piece);
        continue;
      }
      const a = make('a', '', piece.text);
      a.href = piece.href;
      if (outside(piece.href)) {
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
      }
      el.append(a);
    }
    return el;
  };
  const leaves = make('dl', 'leaves');
  for (const row of from.leaves) leaves.append(make('dt', '', row.what), make('dd', '', row.when));
  const box = make('section', 'leavesbox');
  box.append(make('h2', '', 'What leaves your device'), leaves);
  into.append(make('h1', '', 'Privacy'), make('p', 'updated', `Updated ${from.updated}`), make('p', 'lead', from.lead), box);
  for (const section of from.sections) {
    into.append(make('h2', '', section.title), ...section.paragraphs.map((words) => fill(make('p'), words)));
    if (section.list) {
      const list = make('ul');
      list.append(...section.list.map((words) => fill(make('li'), words)));
      into.append(list);
    }
  }
}

/** The Privacy page inside the app. */
export function privacyPage(from: Policy = policy()): HTMLElement {
  const page = document.createElement('div');
  page.className = 'page policy';
  const back = document.createElement('a');
  back.href = '#';
  back.textContent = 'Back';
  back.className = 'back';
  page.append(back);
  draw(document, page, from);
  return page;
}

const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The policy as HTML text, for `privacy.html`. The build puts it where that page says `<!--policy-->`. */
export function policyHtml(from: Policy = policy()): string {
  const fill = (words: Words) =>
    pieces(words)
      .map((piece) => (typeof piece === 'string' ? esc(piece) : `<a href="${esc(piece.href)}"${outside(piece.href) ? ' rel="noopener noreferrer"' : ''}>${esc(piece.text)}</a>`))
      .join('');
  const leaves = from.leaves.map((row) => `<dt>${esc(row.what)}</dt><dd>${esc(row.when)}</dd>`).join('');
  const sections = from.sections.map((section) => {
    const paragraphs = section.paragraphs.map((words) => `<p>${fill(words)}</p>`).join('');
    const list = section.list ? `<ul>${section.list.map((words) => `<li>${fill(words)}</li>`).join('')}</ul>` : '';
    return `<h2>${esc(section.title)}</h2>${paragraphs}${list}`;
  });
  return [
    '<h1>Privacy</h1>',
    `<p class="updated">Updated ${esc(from.updated)}</p>`,
    `<p class="lead">${esc(from.lead)}</p>`,
    `<section class="leavesbox"><h2>What leaves your device</h2><dl class="leaves">${leaves}</dl></section>`,
    ...sections,
  ].join('\n      ');
}
