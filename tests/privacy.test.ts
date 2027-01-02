/**
 * The privacy policy says what the app saves and sends. These hold the claims a test can
 * check against the code, and that the page inside the app and `privacy.html` say the same.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONTACT, UPDATED, policy, policyHtml, policyText } from '../src/privacy';
import { reportBody } from '../src/report';
import { addressOf } from '../src/shell/router';
import { appRoute } from '../src/shell/routes';
import { importsIn } from './support/imports';

const root = path.resolve(import.meta.dirname, '..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const walk = (dir: string): string[] => readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : entry.name.endsWith('.ts') ? [path.join(dir, entry.name)] : []));
/** A file's code with its comments left out. */
const code = (file: string) =>
  read(file)
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .join('\n');
const unescaped = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

const off = policyText(policy(false));
const on = policyText(policy(true));

describe('the privacy policy', () => {
  it.each([false, true])('offers Start over with accounts: %s', (accounts) => {
    expect(policyText(policy(accounts))).toContain("Start over, in Settings when you're signed out, erases your progress and your name from the device. In the iPhone app, your daily reminder settings stay.");
  });
  it('has a date and one address to write to', () => {
    expect(UPDATED).toMatch(/^[A-Z][a-z]+ \d{1,2}, 20\d\d$/);
    expect(CONTACT).toBe('apps@jesselind.com');
    for (const text of [off, on]) {
      expect(text.match(/[\w.+-]+@[\w.-]+\.\w+/g)).toEqual(expect.arrayContaining([CONTACT]));
      for (const address of text.match(/[\w.+-]+@[\w.-]+\.\w+/g) ?? []) expect(address).toBe(CONTACT);
    }
  });

  it('is written the way the app is: no dash used as punctuation, no curly quote', () => {
    for (const text of [off, on]) expect(text).not.toMatch(/[\u2013\u2014\u2018\u2019\u201C\u201D]/);
  });

  it('describes Sign in with Apple and what an account sends', () => {
    for (const fact of ['unless you sign in', 'your progress is sent nowhere until you sign in', 'Sign in with Apple', 'no name and no email address', "Google's Firebase", 'in the United States', 'Signing out removes your progress from the device, once the account holds all of it. It stays on the server.', 'Delete account, in Settings, removes your account and every entry stored under it']) expect(on, fact).toContain(fact);
    expect(on).not.toContain('no accounts');
  });

  it('keeps the two variants apart, and the build picks: the entry and the build config each hand over whether there is a Firebase config', () => {
    expect(off).toContain('Ridgesong has no accounts.');
    for (const word of ['with Apple', 'Google', 'Firebase', 'Delete account', 'sync']) expect(off.includes(word), word).toBe(false);
    for (const word of ['Apple', 'Google', 'Firebase', 'Delete account']) expect(on, word).toContain(word);
    // tests/pipeline.test.ts builds both ways and reads the words each build wrote.
    expect(read('src/main.ts')).toContain('privacy: plainPage(() => ({ el: privacyPage(policy(firebase !== null)) })),');
    expect(read('vite.config.ts')).toContain('policyHtml(policy(firebaseConfig(config) !== null))');
    expect(read('src/privacy.ts')).not.toMatch(/accounts: boolean =|from: Policy =/);
  });

  it('says in both variants that a name is optional, kept with progress, and carried by a backup code', () => {
    for (const text of [off, on]) {
      expect(text).toContain('It holds no email address and no ID for your device.');
      expect(text).toContain('You can give a name on the You page. It is kept on your device with your progress, and a backup code carries it.');
      expect(text).toContain('You can change it or take it away at any time.');
      expect(text).toContain('The code is that same list, with your name if you gave one, packed into text.');
      expect(text).toContain('It never asks for an age or an email address, and a name is yours to give or leave out.');
      expect(text).toContain('A name you changed or took away stays in the list, where nothing shows it, until you delete the list');
    }
    expect(on).toContain('If you make an account, it is saved to the account with your progress, so it shows on your other devices, and deleting the account deletes it there. No other learner sees it.');
    expect(on).toContain('The copy is the list described above, with your name if you gave one, what you did before you signed in, and the time each entry reached the server.');
    expect(off).not.toContain('it is saved to the account');
  });

  it('says only with accounts that a deletion record stays without a name or progress', () => {
    const record = "Ridgesong keeps a record of the deletion for good, so a device that was offline can't put your progress back. It holds the account's ID and the time, and no name and no progress.";
    expect(on).toContain(record);
    expect(off).not.toContain(record);
  });

  it('confirms that each company it shares anything with protects it as well, which App Review asks for in those words', () => {
    for (const text of [off, on]) expect(text).toContain('Each company that gets anything from Ridgesong gives it the same protection this page describes, or better.');
  });

  it('names what a report holds, field for field', () => {
    expect([...new URLSearchParams(reportBody({ question: '', text: '', build: '' })).keys()].sort()).toEqual(['build', 'form-name', 'question', 'text']);
    for (const text of [off, on]) expect(text).toContain('A report holds what you wrote, which question it was, and which build of Ridgesong you were using.');
  });

  it('is right that the app sets no cookies and keeps progress only in the storage the store names', () => {
    const files = walk('src').filter((file) => !file.startsWith(path.join('src', 'dev')));
    expect(files.length).toBeGreaterThan(25);
    for (const file of files) {
      for (const word of ['document.cookie', 'cookieStore', 'sessionStorage', 'serviceWorker', 'caches.', 'navigator.storage', 'window.name', 'sendBeacon', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'RTCPeerConnection', 'new Image(']) expect(code(file).includes(word), `${file} uses ${word}`).toBe(false);
    }
    // Progress stays in the store's backends. The account also keeps its session and the device's account.
    expect(files.filter((file) => code(file).includes('localStorage')).sort()).toEqual(['src/account/firebase.ts', 'src/account/web.ts', 'src/store/native-backend.ts', 'src/store/web-backend.ts'].map((file) => path.normalize(file)));
    expect(files.filter((file) => code(file).includes('indexedDB'))).toEqual([path.join('src', 'account', 'firebase.ts')]);
  });

  it('names every file that asks the network, with accounts and sync behind a build config', () => {
    const files = walk('src').filter((file) => !file.startsWith(path.join('src', 'dev')));
    const asking = files.filter((file) => /\bfetch\(/.test(code(file)));
    expect(asking.sort()).toEqual(['src/account/apple-app.ts', 'src/account/firebase.ts', 'src/main.ts', 'src/sound/web.ts'].map((file) => path.normalize(file)));
    const firebase = files.filter((file) => importsIn(read(file)).some((from) => /^(firebase|@firebase)(\/|$)/.test(from)));
    expect(firebase.sort()).toEqual(['src/account/apple-app.ts', 'src/account/apple.ts', 'src/account/emulator.ts', 'src/account/firebase.ts', 'src/sync/firestore.ts'].map((file) => path.normalize(file)));
    // tests/account/boundaries.test.ts holds the config gate and that nothing loaded with
    // the page reaches these files. tests/pipeline.test.ts builds with and without a config.
    // The entry's two are the report, from the site and from the app.
    expect(code('src/main.ts').match(/\bfetch\(/g)).toHaveLength(2);
    expect(code('src/main.ts')).toMatch(/const sendReport = inApp \? netlifyReports\(\(url, init\) => fetch\(url, \{ \.\.\.init, mode: 'no-cors' \}\), BUILD, SITE\) : netlifyReports\(\(url, init\) => fetch\(url, init\), BUILD\);/);
  });

  it('is right that the daily reminder is set on the phone, with no push from a server', () => {
    const swift = readdirSync(path.join(root, 'ios', 'App', 'App')).filter((name) => name.endsWith('.swift')).map((name) => read(path.join('ios', 'App', 'App', name))).join('\n');
    expect(swift).toContain('UNCalendarNotificationTrigger');
    for (const word of ['registerForRemoteNotifications', 'didRegisterForRemoteNotificationsWithDeviceToken', 'URLSession', 'NWConnection', 'os_log', 'Logger(']) expect(swift.includes(word), word).toBe(false);
    // The reminder's words stay in a debug simulator build. Apple's error log is debug only.
    const lines = swift.split('\n');
    const logs = lines.flatMap((line, at) => (/\b(NSLog|print)\(/.test(line) ? [at] : []));
    expect(logs).toHaveLength(2);
    for (const at of logs) expect([lines[at - 1]?.trim(), lines[at + 1]?.trim()]).toEqual(['#if DEBUG', '#endif']);
    expect(read('ios/App/App/RidgeReminders.swift')).toMatch(/#if targetEnvironment\(simulator\)\s+#if DEBUG\s+NSLog\([^\n]+\n\s*#endif\s+#endif/);
    // No package but Capacitor's own is in the app.
    expect(read(path.join('ios', 'App', 'CapApp-SPM', 'Package.swift')).match(/\.package\(/g)).toHaveLength(1);
  });

  it('has a page inside the app, which Settings links to', () => {
    expect(appRoute({ name: 'privacy' })).toEqual({ name: 'privacy' });
    expect(addressOf({ name: 'privacy' })).toBe('#/privacy');
    expect(read('src/main.ts')).toContain('privacy: plainPage(() => ({ el: privacyPage(policy(firebase !== null)) })),');
    // It is made of the same text as the page of its own, so the two can't differ.
    expect(read('src/privacy.ts')).toContain('page.innerHTML = `<a class="back" href="#">Back</a>${policyHtml(from)}`;');
    // Settings gets the policy's address to write to and the router's address for privacy.
    expect(read('src/main.ts')).toContain('contact: CONTACT,');
    expect(read('src/main.ts')).toMatch(/settings: settingsMount\(\{[^\n]*privacy: addressOf\(\{ name: 'privacy' \}\)/);
  });

  it('says the same on the page of its own: every word, with the address as a link', () => {
    for (const from of [policy(false), policy(true)]) {
      const html = policyHtml(from);
      const words = unescaped(html);
      for (const line of policyText(from).split('\n')) expect(words, line).toContain(line);
      expect(words).toContain(`Updated ${UPDATED}`);
      expect(html).toContain(`<a href="mailto:${CONTACT}">${CONTACT}</a>`);
      // A link to another company's own policy says where it leads and hands that site nothing about this one.
      for (const link of html.match(/<a href="https:[^>]*>/g) ?? []) expect(link, link).toMatch(/^<a href="https:\/\/(www\.netlify\.com\/privacy\/|akismet\.com\/privacy\/|firebase\.google\.com\/support\/privacy)" target="_blank" rel="noopener noreferrer">$/);
      expect(html.match(/<a href="https:/g)).toHaveLength(html.includes("Firebase") ? 3 : 2);
      expect(html).not.toMatch(/<script|javascript:|style=|href="http:/);
      for (const address of html.match(/mailto:[^"]+/g) ?? []) expect(address).toBe(`mailto:${CONTACT}`);
    }
  });
});
