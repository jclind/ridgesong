/**
 * The privacy policy says what the app saves and sends. These hold the claims a test can
 * check against the code, and that the page inside the app and `privacy.html` say the same.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ACCOUNTS_ON, CONTACT, UPDATED, policy, policyHtml, policyText } from '../src/privacy';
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

  it('says there are no accounts until the app offers signing in, and then says what signing in sends', () => {
    expect(off).toContain('Ridgesong has no accounts.');
    for (const word of ['Google', 'Firebase', 'Apple', 'Delete account', 'sync']) expect(off.includes(word), word).toBe(false);
    for (const fact of ['unless you sign in', 'your progress is sent nowhere until you sign in', 'Sign in with Apple', 'no name and no email address', "Google's Firebase", 'in the United States', 'Signing out stops the syncing', 'Delete account, on the About page, removes your account and every entry stored under it']) expect(on, fact).toContain(fact);
    expect(on).not.toContain('no accounts');
  });

  it('is switched to the signing-in words by the same change that starts sync', () => {
    // Sync is started by an import of the sync folder, or of Firebase, from outside that folder. Until one is there, no progress is sent and the policy says so.
    const starts = walk('src')
      .filter((file) => !file.startsWith(path.join('src', 'sync')))
      .filter((file) => importsIn(read(file)).some((from) => /(^|\/)sync(\/|$)/.test(from) || /^(firebase|@firebase|@capacitor-firebase)(\/|$)/.test(from)));
    expect(starts.length > 0, starts.join(', ')).toBe(ACCOUNTS_ON);
    expect(policyText()).toBe(ACCOUNTS_ON ? on : off);
  });

  it('names what a report holds, field for field', () => {
    expect([...new URLSearchParams(reportBody({ question: '', text: '', build: '' })).keys()].sort()).toEqual(['build', 'form-name', 'question', 'text']);
    for (const text of [off, on]) expect(text).toContain('A report holds what you wrote, which question it was, and which build of Ridgesong you were using.');
  });

  it('is right that the app sets no cookies and keeps progress only in the storage the store names', () => {
    const files = walk('src').filter((file) => !file.startsWith(path.join('src', 'dev')));
    expect(files.length).toBeGreaterThan(25);
    for (const file of files) {
      for (const word of ['document.cookie', 'cookieStore', 'indexedDB', 'sessionStorage', 'serviceWorker', 'caches.', 'navigator.storage', 'window.name', 'sendBeacon', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'RTCPeerConnection', 'new Image(']) expect(code(file).includes(word), `${file} uses ${word}`).toBe(false);
    }
    // Only the store's two backends name the browser's storage.
    expect(files.filter((file) => code(file).includes('localStorage')).sort()).toEqual([path.join('src', 'store', 'native-backend.ts'), path.join('src', 'store', 'web-backend.ts')]);
  });

  it('is right that the app sends nothing but a report: the only requests are the report and the piano samples', () => {
    const asking = walk('src').filter((file) => !file.startsWith(path.join('src', 'dev')) && /\bfetch\(/.test(code(file)));
    expect(asking.sort()).toEqual([path.join('src', 'main.ts'), path.join('src', 'sound', 'web.ts')]);
    // The entry's two are the report, from the site and from the app.
    expect(code('src/main.ts').match(/\bfetch\(/g)).toHaveLength(2);
    expect(code('src/main.ts')).toMatch(/const sendReport = inApp \? netlifyReports\(\(url, init\) => fetch\(url, \{ \.\.\.init, mode: 'no-cors' \}\), BUILD, SITE\) : netlifyReports\(\(url, init\) => fetch\(url, init\), BUILD\);/);
  });

  it('is right that the daily reminder is set on the phone, with no push from a server', () => {
    const swift = readdirSync(path.join(root, 'ios', 'App', 'App')).filter((name) => name.endsWith('.swift')).map((name) => read(path.join('ios', 'App', 'App', name))).join('\n');
    expect(swift).toContain('UNCalendarNotificationTrigger');
    for (const word of ['registerForRemoteNotifications', 'didRegisterForRemoteNotificationsWithDeviceToken', 'URLSession', 'NWConnection', 'os_log', 'Logger(']) expect(swift.includes(word), word).toBe(false);
    // A reminder's words name the streak and the next lesson. The one line that logs them is for the simulator's check, and a phone's build leaves it out.
    const lines = swift.split('\n');
    const logs = lines.flatMap((line, at) => (/\b(NSLog|print)\(/.test(line) ? [at] : []));
    expect(logs).toHaveLength(1);
    for (const at of logs) expect([lines[at - 1]?.trim(), lines[at + 1]?.trim()]).toEqual(['#if targetEnvironment(simulator)', '#endif']);
    // No package but Capacitor's own is in the app.
    expect(read(path.join('ios', 'App', 'CapApp-SPM', 'Package.swift')).match(/\.package\(/g)).toHaveLength(1);
  });

  it('has a page inside the app, which About links to', () => {
    expect(appRoute({ name: 'privacy' })).toEqual({ name: 'privacy' });
    expect(addressOf({ name: 'privacy' })).toBe('#/privacy');
    expect(read('src/main.ts')).toContain('privacy: plainPage(() => ({ el: privacyPage() })),');
    // It is made of the same text as the page of its own, so the two can't differ.
    expect(read('src/privacy.ts')).toContain('page.innerHTML = `<a class="back" href="#">Back</a>${policyHtml(from)}`;');
    // And About's address to write to is the policy's.
    expect(read('src/main.ts')).toContain('contact: CONTACT,');
    expect(read('src/about/index.ts')).toContain("row('Privacy', { name: 'privacy' })");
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
