/**
 * Accounts and sync in real browsers, on Firebase's emulators: `npm run check:accounts`.
 *
 * It builds the app twice, as a production build and with `--mode check`, serves both on
 * this machine, and drives two headless Chromes, each with a profile of its own, so they are
 * two devices. The check build signs in on the emulators with a made-up Apple sign-in, which
 * is the real account and sync code with only the way in stood in for.
 *
 * 1. A production build has no account row, opens no account page, and asks nothing of Firebase.
 * 2. Before sign-in the check build loads none of Firebase and sends nothing.
 * 3. Signing in sends what was played before it, and an answer given after goes up by itself.
 * 4. A second device that signs in to the same account gets all of it, and an answer given
 *    on the first arrives when the second comes back to the front.
 * 5. Signing out leaves progress on the device and on the server, and sends nothing after.
 * 6. Deleting the account empties the server and removes the account, leaves progress on the
 *    device, and signs the second device out the next time it comes to the front.
 * 7. Another account that signs in on that device meets the question first. No signs it out
 *    with nothing sent, and yes sends the device's progress to it.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'vite';
import { learner } from './learner.mjs';
import { launchChrome, serve, sleep, until } from './lib.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const PROJECT = 'demo-ridgesong';
const AUTH = 'http://127.0.0.1:9099';
const FIRESTORE = 'http://127.0.0.1:8085';
const results = [];
const note = (ok, name, detail) => {
  results.push({ ok, name });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  for (const line of [detail].flat().filter(Boolean)) console.log(`       ${line}`);
};

/** The emulators' own word that lets a request past the rules, to read what the server holds. */
const owner = { Authorization: 'Bearer owner' };
/** The IDs of the events the server holds for an account. */
async function held(uid) {
  const ids = [];
  let token = '';
  do {
    const answer = await (await fetch(`${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents/learners/${uid}/events?pageSize=300${token ? `&pageToken=${token}` : ''}`, { headers: owner })).json();
    for (const document of answer.documents ?? []) ids.push(document.name.split('/').at(-1).slice(1));
    token = answer.nextPageToken ?? '';
  } while (token);
  return ids.sort();
}
/** The ID of every account the Auth emulator holds. */
const accounts = async () => ((await (await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:query`, { method: 'POST', headers: { ...owner, 'content-type': 'application/json' }, body: '{}' })).json()).userInfo ?? []).map((user) => user.localId);

try {
  await fetch(`${FIRESTORE}/`);
  await fetch(`${AUTH}/`);
} catch {
  console.error('The Auth and Firestore emulators are not running. `npm run check:accounts` starts them around this script.');
  process.exit(1);
}
await fetch(`${FIRESTORE}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
await fetch(`${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });

const out = mkdtempSync(path.join(tmpdir(), 'ridgesong-accounts-'));
process.on('exit', () => rmSync(out, { recursive: true, force: true }));
for (const mode of ['production', 'check']) await build({ root, mode, logLevel: 'silent', build: { outDir: path.join(out, mode), emptyOutDir: true } });
const [live, check] = [await serve(path.join(out, 'production')), await serve(path.join(out, 'check'))];

/** A device: a Chrome with its own profile, one tab, and every address that tab has asked for. */
async function device(url) {
  const chrome = await launchChrome();
  const tab = await chrome.newTab('about:blank');
  await tab.send('Network.enable');
  await tab.goto(url);
  const asked = () => tab.events.filter((event) => event.method === 'Network.requestWillBeSent').map((event) => event.params.request.url);
  const text = (selector) => tab.evaluate('return document.querySelector(args)?.textContent ?? null', selector);
  const has = (selector) => tab.evaluate('return Boolean(document.querySelector(args))', selector);
  const click = async (selector) => {
    await until(() => has(selector), `${selector} to press`);
    await tab.evaluate('document.querySelector(args).click()', selector);
  };
  const go = async (hash) => {
    await tab.evaluate('location.hash = args', hash);
    await sleep(150);
  };
  const stored = (key) => tab.evaluate('return localStorage.getItem(args)', key);
  const keys = () => tab.evaluate('return Object.keys(localStorage).filter((key) => key.startsWith("ridgesong.sync") || key === "ridgesong.account").sort()');
  const says = (start) => until(async () => (await text('#says'))?.startsWith(start), `the page to say "${start}"`, 20_000);
  /** The page comes back to the front, as far as the page can tell. */
  const wake = () => tab.evaluate('document.dispatchEvent(new Event("visibilitychange"))');
  return { chrome, tab, asked, text, has, click, go, stored, keys, says, wake, me: await learner(tab) };
}
const firebaseAsked = (urls) => urls.filter((url) => url.includes(':9099') || url.includes(':8085') || /googleapis|firebase/.test(url));
const ids = async (who) => (await who.me.events()).map((event) => event.id).sort();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// 1. A production build.
{
  const site = await device(`${live.url}/#/about`);
  await until(() => site.has('.about79'), 'About');
  const rows = await site.tab.evaluate('return [...document.querySelectorAll(".row79 b")].map((row) => row.textContent)');
  await site.go('#/about?page=account');
  const title = await site.text('.title79');
  await site.go('#/about?page=delete');
  const scripts = site.asked().filter((url) => url.endsWith('.js'));
  note(!rows.includes('Account') && title === 'About' && (await site.text('.title79')) === 'About' && firebaseAsked(site.asked()).length === 0 && scripts.length > 0, 'a production build has no account row and no account page, and asks nothing of Firebase', [`rows: ${rows.join(', ')}`, `scripts: ${scripts.length}`]);
  await site.chrome.close();
}

// 2. Before sign-in, on the check build.
const phone = await device(`${check.url}/?seed=lesson-3-next&server=emulator&apple=alice#/about`);
await until(() => phone.has('.about79'), 'About');
{
  const value = await phone.tab.evaluate('return [...document.querySelectorAll(".row79")].find((row) => row.querySelector("b")?.textContent === "Account")?.querySelector(".val96")?.textContent ?? null');
  const before = phone.asked();
  note(value === 'Sign in' && firebaseAsked(before).length === 0 && !before.some((url) => /emulator-|firestore-|sync-/.test(url)), 'before sign-in About offers it, and the page has loaded none of Firebase and sent nothing', `account row: ${value}`);
}
await phone.go('#/about?page=account');
await until(() => phone.has('#signin'), 'the sign-in button');
await sleep(600);
note(firebaseAsked(phone.asked()).length === 0 && phone.asked().some((url) => /emulator-[\w-]+\.js$/.test(url)), "the account's page loads the code to sign in with, and still sends nothing");

// 3. Signing in.
const played = await ids(phone);
await phone.click('#signin');
await phone.says('Synced');
const alice = await phone.stored('ridgesong.account');
{
  const [sent, made] = [await held(alice), await accounts()];
  note(played.length > 0 && same(sent, played) && same(made, [alice]), 'signing in sends what was played before it', `${played.length} events on the device, ${sent.length} on the server, account ${alice} of ${made.join(', ')}`);
}
// A lesson started from home, with real taps.
await phone.go('#/');
await until(() => phone.tab.evaluate('const el = document.querySelector("#start"); return Boolean(el && !el.closest("[inert]") && getComputedStyle(el).opacity !== "0")'), 'home');
await sleep(600);
await phone.me.press('#start');
await until(async () => (await phone.tab.evaluate('return location.hash')).startsWith('#/lesson?'), `the lesson, from ${await phone.tab.evaluate('return location.hash + " " + document.querySelector("#start")?.textContent')}`, 20_000);
await sleep(700);
if (await phone.has('.newidea')) {
  await phone.me.press('#go');
  await until(() => phone.has('.go12 #go:disabled'), 'question 1');
  await sleep(500);
}
const first = await phone.me.answer(true);
const after = await until(async () => {
  const now = await ids(phone);
  return now.length > played.length ? now : null;
}, 'the answer to be saved');
const answered = after.filter((id) => !played.includes(id));
await until(async () => same(await held(alice), await ids(phone)), 'the answer to reach the server', 20_000);
note(answered.length > 0, 'an answer given while signed in goes up by itself', `new events: ${answered.join(', ')}`);

// 4. A second device.
const laptop = await device(`${check.url}/?seed=fresh&server=emulator&apple=alice#/about?page=account`);
await until(() => laptop.has('#signin'), 'the sign-in button');
const bare = await ids(laptop);
await laptop.click('#signin');
await laptop.says('Synced');
await until(async () => same(await ids(laptop), await ids(phone)), 'the second device to hold the same events', 20_000);
{
  const got = await ids(laptop);
  note(bare.length === 0 && (await laptop.stored('ridgesong.account')) === alice && answered.every((id) => got.includes(id)), 'a second device that signs in to the account gets all of it, the answer among it', `${got.length} events`);
}
{
  // One more answer on the phone, which the laptop pulls when it comes back to the front.
  const before = (await ids(phone)).length;
  await phone.me.goOn(first);
  await phone.me.answer(true);
  await until(async () => (await ids(phone)).length > before, 'a second answer', 15_000);
  await until(async () => same(await held(alice), await ids(phone)), 'it to reach the server', 20_000);
  await laptop.wake();
  await until(async () => same(await ids(laptop), await ids(phone)), 'the second device to pull it', 20_000);
  note(true, "an answer given on one device arrives on the other when that one comes back to the front");
}

// 5. Signing out.
{
  const before = await ids(laptop);
  await laptop.click('#signout');
  await until(() => laptop.has('#said'), 'the page to say it signed out');
  const said = await laptop.text('#said');
  const keys = await laptop.keys();
  await laptop.go('#/about');
  await until(() => laptop.has('.rows79'), 'About');
  const onServer = await held(alice);
  note(said === 'Signed out. Your progress is still in this browser and in your account.' && same(keys, ['ridgesong.sync']) && (await laptop.stored('ridgesong.sync')) === alice && same(await ids(laptop), before) && same(onServer, before), 'signing out leaves progress on the device and on the server, and forgets all but which account the device joined', `keys left: ${keys.join(', ')}`);
  // Back in as the same account: no question, since the device joined it before.
  await laptop.go('#/about?page=account');
  await laptop.click('#signin');
  await laptop.says('Synced');
  note(!(await laptop.has('#join')), 'signing back in to the same account asks nothing');
}

// 6. Deleting the account, on the phone.
{
  const before = await ids(phone);
  await phone.go('#/about?page=delete');
  await phone.click('#delete');
  await until(() => phone.has('#done'), 'the page to say the account is deleted', 20_000);
  const title = await phone.text('.title79');
  note(title === 'Account deleted' && same(await held(alice), []) && same(await accounts(), []) && same(await ids(phone), before) && same(await phone.keys(), ['ridgesong.sync']) && (await phone.stored('ridgesong.sync')) === '', 'deleting the account empties the server and removes the account, leaves progress on the device, and leaves the device joined to nobody', `${before.length} events still on the device`);
  const onLaptop = await ids(laptop);
  await laptop.wake();
  await until(async () => (await laptop.stored('ridgesong.account')) === null, 'the second device to be signed out', 20_000);
  await sleep(500);
  note(same(await ids(laptop), onLaptop) && same(await held(alice), []) && (await laptop.has('#signin')), 'the second device is signed out when it next comes to the front, keeps its progress, and sends nothing to the account that is gone');
}

// 7. Another account on the laptop, which joined the one that is gone.
{
  await laptop.tab.goto(`${check.url}/?apple=bob#/about?page=account`);
  await until(() => laptop.has('#signin'), 'the sign-in button');
  await laptop.click('#signin');
  await until(() => laptop.has('#join'), 'the question', 20_000);
  const bob = await laptop.stored('ridgesong.account');
  const title = await laptop.text('.title79');
  await sleep(800);
  const asked = bob !== alice && title === "Add this browser's progress?" && same(await held(bob), []);
  await laptop.click('#signout');
  await until(() => laptop.has('#signin'), 'the sign-in button again');
  note(asked && same(await held(bob), []) && (await laptop.stored('ridgesong.account')) === null && (await laptop.stored('ridgesong.sync')) === alice, 'another account that signs in on the device is asked first, and No signs it out with nothing sent', `account ${bob}`);
  await laptop.click('#signin');
  await laptop.click('#join');
  await laptop.says('Synced');
  note(same(await held(bob), await ids(laptop)) && (await laptop.stored('ridgesong.sync')) === bob, "Yes joins the device to the account and sends the device's progress to it", `${(await held(bob)).length} events`);
}

const errors = [...phone.tab.errors, ...laptop.tab.errors];
note(errors.length === 0, 'no page threw', errors);
await phone.chrome.close();
await laptop.chrome.close();
await live.close();
await check.close();
const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length} of ${results.length} passed`);
process.exit(failed.length > 0 ? 1 : 0);
