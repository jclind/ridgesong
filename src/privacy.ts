/**
 * The privacy policy, as data, and the two ways it is drawn: a page inside the app at
 * `#/privacy`, and the text that fills `privacy.html`, a page with no script that a store
 * listing can link to. One list of words feeds both, so they can't drift apart.
 *
 * Every sentence here is a claim about what the code does. Change the words only in the
 * pull request that changes the code, and change `UPDATED` with them.
 * `tests/privacy.test.ts` holds the claims a test can check.
 */

/** The day the words last changed. */
export const UPDATED = 'January 2, 2027';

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

/**
 * The policy. `accounts` is whether the build has accounts, which is whether it was built
 * with a Firebase config. The entry and the build each hand it that fact, so no page says
 * there are no accounts where there is a way to sign in, and none describes signing in
 * where there is none. The live site's words change on the day its build gets a config:
 * set `UPDATED` to that day.
 *
 * What the words say with accounts, which the code has to keep true:
 * - Signing in is Sign in with Apple, on You, and no progress is sent before it.
 * - It asks Apple for no name and no email address.
 * - In Safari and in a phone's browser, a page with the sign-in button loads Google's script and
 *   the sign-in address's frame before a tap, with no learner details or progress.
 * - The account is on Firebase Authentication, and the events on Cloud Firestore in the
 *   United States, with the name if given, readable only by their own account.
 * - Signing out clears the device once the account holds all its progress.
 * - Delete account, in Settings, removes the account and its events, the name among them,
 *   and ends access to Apple. A record of the deletion stays, the account's ID and the
 *   time, with no name or progress, and Google clears the rest from backups within about six months.
 */
export function policy(accounts: boolean): Policy {
  return {
    updated: UPDATED,
    lead: accounts
      ? 'Ridgesong has no ads, no analytics, and no trackers. Your progress is saved on your device, and Ridgesong sends it nowhere unless you sign in.'
      : 'Ridgesong has no ads, no analytics, no trackers, and no accounts. Your progress is saved on your device, and Ridgesong sends it nowhere.',
    leaves: [
      { what: 'A report about a question', when: "When you send one. It goes to Netlify, the site's host, to Akismet for a spam check, and then to me." },
      ...(accounts ? [{ what: 'Your progress', when: "Only after you sign in. It goes to Google's Firebase, so your devices hold the same progress." }] : []),
      { what: 'A backup code', when: 'When you copy one. It goes to your clipboard, and from there wherever you paste it.' },
      { what: 'Your IP address and browser type', when: 'Whenever a browser opens the site, as with any website, and whenever a report is sent. Netlify, the host, sees them.' },
    ],
    sections: [
      {
        title: 'What is saved on your device',
        paragraphs: [
          'Ridgesong saves your progress as a list of what happened in each lesson: which questions were asked, whether you got each one right, what you picked or played, how long it took, and the date and time. Your streak, your cards, and your XP are worked out from that list. It holds no email address and no ID for your device.',
          accounts
            ? 'You can give a name on the You page. It is kept on your device with your progress, and a backup code carries it. If you make an account, it is saved to the account with your progress, so it shows on your other devices, and deleting the account deletes it there. No other learner sees it. You can change it or take it away at any time. A name you changed or took away stays in the list, where nothing shows it, until you delete the list as Deleting what is saved says below.'
            : 'You can give a name on the You page. It is kept on your device with your progress, and a backup code carries it. You can change it or take it away at any time. A name you changed or took away stays in the list, where nothing shows it, until you delete the list as Deleting what is saved says below.',
          "In a browser, the list is kept in that browser's storage for this site. Ridgesong sets no cookies. In the iPhone app, the list is kept in the app's own storage on the phone, along with your daily reminder settings, the days the app offered the reminder, and the times of the reminders it has set. If you back up your phone, the backup includes it, as it does for other apps.",
        ],
      },
      {
        title: 'The backup code',
        paragraphs: ['Settings, behind the gear on the You page, can copy a backup code. The code is that same list, with your name if you gave one, packed into text. Ridgesong makes it on your device and puts it on your clipboard. Where it goes from there is up to you and your device: some phones and computers share a clipboard with each other. Anyone who has the code can load your progress from it.'],
      },
      {
        title: 'Reports about a question',
        paragraphs: [
          'The flag on an answer lets you report a question. A report holds what you wrote, which question it was, and which build of Ridgesong you were using. It holds nothing about your progress or who you are.',
          'The report goes to Netlify, which hosts the site. Netlify adds the time, your IP address, what kind of browser or phone sent it, and, from a browser, the address of the page it came from. It checks each report for spam with a service named Akismet, keeps it, and emails me a copy. I read reports to fix questions.',
          ['A report is kept until I delete it. To have yours deleted, write to ', mail, ' with roughly when you sent it and what it said.'],
        ],
      },
      {
        title: 'The site and its host',
        paragraphs: [
          "Netlify serves the site's files. Like any web host, it sees your IP address, what kind of browser you use, and which file was asked for, each time your browser asks for one. Ridgesong adds no analytics on top of that.",
          accounts
            ? "Everything Ridgesong needs comes from the site itself, its typeface and its piano sounds included. Loading it sends your browser to no other company, except on a page that offers Sign in with Apple, as Signing in says below. Safari on an iPhone may ask Apple about the Ridgesong app, to show a banner for it. Nothing follows you from site to site, so a browser's Do Not Track setting has nothing to turn off."
            : "Everything Ridgesong needs comes from the site itself, its typeface and its piano sounds included, so loading it sends your browser to no other company. Safari on an iPhone may ask Apple about the Ridgesong app, to show a banner for it. Nothing follows you from site to site, so a browser's Do Not Track setting has nothing to turn off.",
          accounts
            ? 'The iPhone app carries its own copy of all of it. It contacts the site only to send a report, and Google only when you sign in and while you are signed in.'
            : 'The iPhone app carries its own copy of all of it. It contacts the site only to send a report.',
          accounts
            ? ['Each company that gets anything from Ridgesong gives it the same protection this page describes, or better. Each says what it does with what it sees: ', NETLIFY, ', ', AKISMET, ', and ', FIREBASE, '.']
            : ['Each company that gets anything from Ridgesong gives it the same protection this page describes, or better. Each says what it does with what it sees: ', NETLIFY, ' and ', AKISMET, '.'],
        ],
      },
      {
        title: 'The daily reminder',
        paragraphs: ['The iPhone app can remind you once a day, if you turn that on. The app works out each reminder from your progress and sets it on the phone itself. No server sends it, and Ridgesong sends nothing about it anywhere.'],
      },
      accounts
        ? {
            title: 'Signing in',
            paragraphs: [
              'Ridgesong works without an account, and your progress is sent nowhere until you sign in. Signing in is with Sign in with Apple, and the You page offers it. It is there for one reason: so that your phone and your browser hold the same progress.',
            ],
            list: [
              'Apple gives Ridgesong an ID for your account. Ridgesong asks Apple for no name and no email address.',
              "In Safari and in a phone's browser, a page that offers the sign-in button readies the sign-in window before you tap it. Your browser asks Google for a script and Ridgesong's sign-in address for a frame. Nothing about you or your progress goes with that.",
              "Ridgesong keeps the account, and a copy of your progress under it, on Google's Firebase. The copy is the list described above, with your name if you gave one, what you did before you signed in, and the time each entry reached the server.",
              'Google stores this for Ridgesong in the United States. It sees your IP address when your device signs in or syncs, and it keeps the IP addresses of sign-ins for a few weeks to guard against abuse.',
              'Only your account can read your progress there. I run the server, so I can see it too. I use it for nothing but keeping your devices in step: no ads, no statistics, and no sharing.',
              'A signed-in device also remembers which account it joined and which entries it has sent.',
              'Signing out removes your progress from the device, once the account holds all of it. It stays on the server.',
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
          "Start over, in Settings when you're signed out, erases your progress and your name from the device. In the iPhone app, your daily reminder settings stay.",
          "In a browser, close every Ridgesong tab, then clear this site's data in the browser's settings. A tab left open saves your progress again. The browser's history still lists the pages you opened, until you clear that too.",
          'For the iPhone app, delete the app. A backup of the phone made before that still holds it.',
          ...(accounts ? ["Delete account, in Settings, removes your account and every entry stored under it, your name included, and ends Ridgesong's access to your Apple account. Ridgesong keeps a record of the deletion for good, so a device that was offline can't put your progress back. It holds the account's ID and the time, and no name and no progress. Google clears the rest from its backups within about six months. Progress already on your devices stays until you remove it there."] : []),
          ['For a report, write to ', mail, '.'],
        ],
      },
      {
        title: 'Children',
        paragraphs: [
          accounts
            ? ['Ridgesong is written for anyone learning music. It is not aimed at children under 13. It never asks for an age or an email address, and a name is yours to give or leave out. If you are a parent and think your child has an account, write to ', mail, ' and I will help you delete it.']
            : 'Ridgesong is written for anyone learning music. It is not aimed at children under 13. It never asks for an age or an email address, and a name is yours to give or leave out.',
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
export function policyText(from: Policy): string {
  const said = (words: Words) => pieces(words).map((piece) => (typeof piece === 'string' ? piece : piece.text)).join('');
  return [
    from.lead,
    ...from.leaves.flatMap((row) => [row.what, row.when]),
    ...from.sections.flatMap((section) => [section.title, ...section.paragraphs.map(said), ...(section.list ?? []).map(said)]),
  ].join('\n');
}

const outside = (href: string) => /^https?:/.test(href);

const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * The policy as HTML text. The build puts it in `privacy.html`, where that page says
 * `<!--policy-->`, and the page inside the app is made of the same text. A link to another
 * site opens outside the app.
 */
export function policyHtml(from: Policy): string {
  const fill = (words: Words) =>
    pieces(words)
      .map((piece) => (typeof piece === 'string' ? esc(piece) : `<a href="${esc(piece.href)}"${outside(piece.href) ? ' target="_blank" rel="noopener noreferrer"' : ''}>${esc(piece.text)}</a>`))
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

/** The Privacy page inside the app: the same text, under a Back link. */
export function privacyPage(from: Policy): HTMLElement {
  const page = document.createElement('div');
  page.className = 'page policy';
  page.innerHTML = `<a class="back" href="#">Back</a>${policyHtml(from)}`;
  return page;
}
