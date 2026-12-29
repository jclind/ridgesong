/**
 * Accounts and sync in real browsers, on Firebase's emulators: `npm run check:accounts`.
 *
 * It builds the app twice, as a production build and with `--mode check`, serves both on
 * this machine, and drives two headless Chromes, each with a profile of its own, so they are
 * two devices. The check build signs in on the emulators with a made-up Apple sign-in, which
 * is the real account and sync code with only the way in stood in for.
 *
 * 1. A production build has no account rows in Settings, no page that deletes one, and no
 *    offer of one, and asks nothing of Firebase.
 * 2. Before sign-in the You tab wears its dot and the check build loads none of Firebase.
 *    The You page loads the code to sign in with, and still sends nothing.
 * 3. Signing in from You sends what was played before it, the push and the dot go, and an
 *    answer given after goes up by itself. No word on the page says sync.
 * 4. A second device signs in from the first page's link, gets all of it, and opens home.
 *    An answer given on the first arrives when the second comes back to the front.
 * 5. Signing out, from Settings, asks once, clears the device after a last save, and keeps the server copy.
 * 6. Deleting the account, from Settings, asks once, empties the server, leaves progress on
 *    the device, and signs the second device out the next time it comes to the front.
 * 7. Another account that signs in on that device meets the question first, alone on the
 *    You page. No signs it out with nothing sent, and yes sends the device's progress to it.
 * 8. The site's own Sign in with Apple, `src/account/apple.ts`, in the window it opens, with
 *    a page of the Auth emulator's standing in for Apple's: the window asks for no scopes,
 *    the delete page says the window will show once more, and deleting ends Apple's access
 *    with the token that second window handed back. The emulator has no answer to that one
 *    request, so the check answers it and reads what was sent. The page is served with the
 *    Content-Security-Policy a build with a Firebase config gets, pointed at the emulators
 *    where it names Firebase's own hosts, and nothing the page does is refused by it. This
 *    step needs the internet: Firebase loads a script of Google's to hear from its window.
 * 9. Two tabs of one browser, the second in the middle of a lesson. When the first signs in,
 *    signs out, or deletes the account, the second loads again and starts from what is
 *    saved: on the same question, with every answer kept, as whoever is signed in then.
 * 10. A delete that stops after the account is marked, with the request that removes the
 *    account dropped. The account stands, marked, with its events erased, You says the delete
 *    didn't finish, nothing played after is sent, and Finish deleting ends it.
 * 11. Before that, a device with nothing on it signs in to the marked account from the first
 *    page's link. It lands on You, with the delete that didn't finish and its one button,
 *    and not back on the first visit. Settings is a tap away, and signing out there works.
 * 12. A browser with no Web Locks, on the check build, is as a build with no accounts: no
 *    offer of one, no account rows, a backup code as the first page's only way back, and
 *    none of Firebase loaded or asked.
 * 13. A later visit after a delete whose answer was lost, once the token the device holds has
 *    run out. Firebase drops the session it had saved as it starts, before the app can ask
 *    about it. The app has read that session first, from where Firebase keeps it, asks the
 *    token endpoint, and on its word that there is no such user counts the delete finished:
 *    nobody is signed in, nothing says the account wasn't deleted, and the device is
 *    nobody's. The emulator can't make a token run out or give that answer, so the check
 *    ages the saved token by hand and answers the token endpoint as Firebase documents it.
 *    What it proves is Firebase's own code in a real browser, and where it keeps its session.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'vite';
import { contentPolicy } from '../headers.ts';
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
const device = async (url, before) => tabOf(await launchChrome(), url, before);
/** A tab of `chrome`, which a second one shares its storage, its locks, and its session with. */
async function tabOf(chrome, url, before) {
  const tab = await chrome.newTab('about:blank');
  await tab.send('Network.enable');
  await before?.(tab);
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
  /** The You page is past its push only once somebody is signed in, and has no question to ask: the numbers show and the button is gone. */
  const signedIn = () => until(async () => (await has('.band98')) && !(await has('#apple')), 'the You page to be signed in', 20_000);
  /** The page comes back to the front, as far as the page can tell. */
  const wake = () => tab.evaluate('document.dispatchEvent(new Event("visibilitychange"))');
  /** How many times the tab has loaded a page. */
  const loads = () => tab.events.filter((event) => event.method === 'Page.loadEventFired').length;
  return { chrome, tab, asked, text, has, click, go, stored, keys, signedIn, wake, loads, me: await learner(tab) };
}
/** What was asked of Firebase or Google: the emulators, or a host of theirs. A file of the site's own is not, whatever its name. */
const firebaseAsked = (urls) => urls.filter((url) => url.includes(':9099') || url.includes(':8085') || /google|firebase/.test(new URL(url).hostname));
const ids = async (who) => (await who.me.events()).map((event) => event.id).sort();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// 1. A production build.
{
  const site = await device(`${live.url}/?seed=lesson-3-next#/settings`);
  await until(() => site.has('.foot99'), 'Settings');
  const rows = await site.tab.evaluate('return [...document.querySelectorAll(".row79 b")].map((row) => row.textContent)');
  await site.go('#/settings?page=delete');
  await sleep(200);
  const title = await site.text('.title79');
  await site.go('#/');
  await until(() => site.has('.tabs57, #go'), 'home, or the first visit');
  const scripts = site.asked().filter((url) => url.endsWith('.js'));
  const offered = await site.has('.dot99, #apple, .push99, .keep99');
  note(!rows.includes('Sign out') && !rows.includes('Delete account') && title === 'Settings' && !offered && firebaseAsked(site.asked()).length === 0 && scripts.length > 0, 'a production build has no account rows, no page that deletes one, and no offer of one, and asks nothing of Firebase', [`rows: ${rows.join(', ')}`, `scripts: ${scripts.length}`]);
  await site.chrome.close();
}

// 2. Before sign-in, on the check build.
const phone = await device(`${check.url}/?seed=lesson-3-next&server=emulator&apple=alice#/`);
await until(() => phone.has('.tabs57'), 'home');
{
  const dot = await phone.tab.evaluate('return document.querySelector("#tab-you")?.getAttribute("aria-label") ?? null');
  const before = phone.asked();
  note(dot === 'You. No account yet' && (await phone.has('#tab-you .dot99')) && firebaseAsked(before).length === 0 && !before.some((url) => /emulator-|firestore-|sync-/.test(url)), 'before sign-in the You tab wears a dot, and the page has loaded none of Firebase and sent nothing', `the tab says: ${dot}`);
}
await phone.go('#/you');
await until(() => phone.has('#apple'), 'the button that signs in');
await sleep(600);
{
  const push = await phone.text('.push99 p');
  note(push === 'Your progress is saved only in this browser.' && firebaseAsked(phone.asked()).length === 0 && phone.asked().some((url) => /emulator-[\w-]+\.js$/.test(url)), "the You page says progress is saved only here, loads the code to sign in with, and still sends nothing", `it says: ${push}`);
}

// 3. Signing in.
const played = await ids(phone);
await phone.click('#apple');
await phone.signedIn();
const alice = await phone.stored('ridgesong.account');
await until(async () => same(await held(alice), played), 'what was played to reach the server', 20_000);
{
  const [sent, made] = [await held(alice), await accounts()];
  const page = await phone.tab.evaluate('return { push: Boolean(document.querySelector(".push99, #apple")), dot: Boolean(document.querySelector(".dot99")), words: document.querySelector(".screen").textContent }');
  note(played.length > 0 && same(sent, played) && same(made, [alice]) && !page.push && !page.dot && !/sync/i.test(page.words), 'signing in sends what was played before it, and the push and the dot go, with no word about syncing', `${played.length} events on the device, ${sent.length} on the server, account ${alice} of ${made.join(', ')}`);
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
/** How many requests the page has made to Firestore that write, and that read. A write is what the rules read the delete's mark for. */
const asksOf = (who) => ({ writes: who.asked().filter((url) => url.includes(':8085') && url.includes(':commit')).length, reads: who.asked().filter((url) => url.includes(':8085') && !url.includes(':commit')).length });
const asksBefore = asksOf(phone);
const first = await phone.me.answer(true);
const after = await until(async () => {
  const now = await ids(phone);
  return now.length > played.length ? now : null;
}, 'the answer to be saved');
const answered = after.filter((id) => !played.includes(id));
await until(async () => same(await held(alice), await ids(phone)), 'the answer to reach the server', 20_000);
await sleep(500);
note(answered.length > 0, 'an answer given while signed in goes up by itself', [`new events: ${answered.join(', ')}`, `requests to Firestore for it: ${asksOf(phone).writes - asksBefore.writes} that write, ${asksOf(phone).reads - asksBefore.reads} that read`]);

// 4. A second device, with nothing on it: the app's first page links to the page that signs in.
const laptop = await device(`${check.url}/?seed=fresh&server=emulator&apple=alice#/`);
await until(() => laptop.has('#have-code'), "the app's first page");
const offered = await laptop.text('#have-code');
await laptop.click('#have-code');
await until(() => laptop.has('#apple'), 'the button that signs in');
const bare = await ids(laptop);
await laptop.click('#apple');
await until(async () => same(await ids(laptop), await ids(phone)), 'the second device to hold the same events', 20_000);
await until(async () => (await laptop.tab.evaluate('return location.hash')) === '#/', 'home, once the progress is in');
{
  const got = await ids(laptop);
  note(offered === "I've played before" && bare.length === 0 && (await laptop.stored('ridgesong.account')) === alice && answered.every((id) => got.includes(id)), 'a second device that signs in to the account from the first page gets all of it, the answer among it, and opens home', `${got.length} events`);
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

// 5. Signing out, from Settings, which asks once and clears the device.
{
  const before = await ids(laptop);
  await laptop.go('#/settings');
  await until(() => laptop.has('.foot99'), 'Settings');
  const danger = await laptop.text('[aria-label="Danger zone"]');
  await laptop.go('#/settings?page=signout');
  const asks = await until(() => laptop.text('.lead79'), 'the page that asks');
  await laptop.click('#signout');
  await until(() => laptop.has('#have-code'), 'the first page, signed out', 30_000);
  const keys = await laptop.keys();
  note(danger.includes('Delete account') && asks === "Your progress is saved to your account. This browser goes back to the start, and signing in brings your progress back." && same(keys, ['ridgesong.sync']) && (await laptop.stored('ridgesong.sync')) === '' && same(await ids(laptop), []) && same(await held(alice), before), 'Settings sign-out asks once, clears the device and its account records, opens the first page, and leaves every event on the server', `server: ${before.length}, device: ${(await ids(laptop)).length}`);
  await laptop.click('#have-code');
  await laptop.click('#apple');
  await until(async () => same(await ids(laptop), before), 'signing in to restore every event', 30_000);
  await laptop.go('#/you');
  await laptop.signedIn();
  note(!(await laptop.has('#join')) && same(await ids(laptop), before), 'signing back in restores everything without a second-account question');
}

// 6. Deleting the account, on the phone.
{
  const before = await ids(phone);
  await phone.go('#/settings?page=delete');
  const asks = await until(() => phone.text('.lead79'), 'the page that asks');
  await phone.click('#delete');
  await until(async () => (await phone.tab.evaluate('return location.hash')) === '#/you' && (await phone.has('#arrived')) && !(await phone.has('.push99')), 'You, with the account gone', 20_000);
  note(asks.startsWith('This deletes your account and the progress saved to it.') && same(await held(alice), []) && same(await accounts(), []) && same(await ids(phone), before) && same(await phone.keys(), ['ridgesong.sync']) && (await phone.stored('ridgesong.sync')) === '', 'deleting the account asks once, empties the server and removes the account, leaves progress on the device, and leaves the device joined to nobody', `${before.length} events still on the device`);
  const onLaptop = await ids(laptop);
  await laptop.wake();
  await until(async () => (await laptop.stored('ridgesong.account')) === null, 'the second device to be signed out', 20_000);
  await sleep(500);
  note(same(await ids(laptop), onLaptop) && same(await held(alice), []) && (await laptop.has('#apple')), 'the second device is signed out when it next comes to the front, keeps its progress, and sends nothing to the account that is gone');
}

// 7. Another account on the laptop, which joined the one that is gone.
{
  await laptop.tab.goto(`${check.url}/?apple=bob#/you`);
  await until(() => laptop.has('#apple'), 'the button that signs in');
  await laptop.click('#apple');
  await until(() => laptop.has('#join'), 'the question', 20_000);
  const bob = await laptop.stored('ridgesong.account');
  const title = await laptop.text('.title79');
  await sleep(800);
  const asked = bob !== alice && title === "Add this browser's progress?" && !(await laptop.has('.tabs57')) && same(await held(bob), []);
  await laptop.click('#signout');
  await until(() => laptop.has('#apple'), 'the button that signs in again');
  note(asked && same(await held(bob), []) && (await laptop.stored('ridgesong.account')) === null && (await laptop.stored('ridgesong.sync')) === alice, 'another account that signs in on the device is asked first, on a page with no other way on, and No signs it out with nothing sent', `account ${bob}`);
  await laptop.click('#apple');
  await laptop.click('#join');
  await laptop.signedIn();
  await until(async () => same(await held(bob), await ids(laptop)), "the device's progress to reach the account", 20_000);
  note(same(await held(bob), await ids(laptop)) && (await laptop.stored('ridgesong.sync')) === bob, "Yes joins the device to the account and sends the device's progress to it", `${(await held(bob)).length} events`);
}

// 8. The site's own window, under the policy a build with a config is served with. Google's script host and every directive but two are
// the real ones. Where the real policy names Firebase's hosts and the project's sign-in domain, this one names the emulators.
const real = contentPolicy({ apiKey: 'demo', projectId: PROJECT, authDomain: `${PROJECT}.firebaseapp.com` });
const policy = real.replace('https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com', `${AUTH} ${FIRESTORE}`).replace(`frame-src https://${PROJECT}.firebaseapp.com`, `frame-src ${AUTH}`);
if (!policy.includes(`connect-src 'self' ${AUTH} ${FIRESTORE};`) || !policy.includes(`frame-src ${AUTH};`) || !policy.includes("script-src 'self' https://apis.google.com;")) throw new Error(`the policy is not the one this check knows: ${real}`);
const guarded = await serve(path.join(out, 'check'), { 'content-security-policy': policy });
/** Keeps whatever the policy refuses, from the page's first moment. */
const refusals = (tab) => tab.send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.__refused = []; document.addEventListener("securitypolicyviolation", (event) => window.__refused.push(`${event.violatedDirective} ${event.blockedURI}`));' });
const site = await device(`${guarded.url}/?seed=lesson-3-next&server=window#/you`, refusals);
{
  await until(() => site.has('#apple'), 'the button that signs in');
  await sleep(800);
  /** A click as a finger's, so the browser lets it open a window. */
  const tap = (selector) => site.tab.send('Runtime.evaluate', { expression: `document.querySelector(${JSON.stringify(selector)}).click()`, userGesture: true });
  const seen = new Set();
  /** The sign-in window the page just opened, to read its address and press its buttons. */
  const opened = async () => {
    const target = await until(async () => (await site.chrome.send('Target.getTargets')).targetInfos.find((info) => info.type === 'page' && info.url.includes('/emulator/auth/handler') && !seen.has(info.targetId)), "the sign-in window, which needs Google's script from the internet", 30_000);
    seen.add(target.targetId);
    const { sessionId } = await site.chrome.send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
    const run = async (expression) => (await site.chrome.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, sessionId)).result.value;
    const press = async (selector) => {
      await until(() => run(`Boolean(document.querySelector(${JSON.stringify(selector)}))`), `${selector} in the sign-in window`, 20_000);
      await run(`document.querySelector(${JSON.stringify(selector)}).click()`);
    };
    return { id: target.targetId, url: new URL(target.url), press, run };
  };
  const played = await ids(site);
  await tap('#apple');
  const first = await opened();
  await first.press('.js-new-account');
  // The emulator's page fills in somebody made up, and signs in only once it has. Its button may be drawn a moment before it listens.
  await until(async () => {
    await first.press('#autogen-button');
    await sleep(300);
    return first.run('Boolean(document.querySelector("#email-input")?.value)');
  }, "the emulator's page to make somebody up");
  const who = await first.run('document.querySelector("#email-input").value');
  await first.press('#sign-in');
  await until(async () => !(await site.chrome.send('Target.getTargets')).targetInfos.some((info) => info.targetId === first.id), 'the sign-in window to close', 30_000);
  await site.signedIn();
  const carol = await site.stored('ridgesong.account');
  await until(async () => same(await held(carol), played), 'what was played to reach the server', 20_000);
  note(first.url.searchParams.get('providerId') === 'apple.com' && !first.url.searchParams.get('scopes') && (await accounts()).includes(carol), "the site's own window signs in with Apple, asking for no scopes, and what was played goes up", `the window asked: ${[...first.url.searchParams.keys()].join(', ')}`);

  await site.go('#/settings?page=delete');
  const says = await until(() => site.text('#asks'), 'the delete page to say the window will show once more');
  // The emulator has no answer to the request that ends Apple's access, so this answers it and keeps what was sent.
  await site.tab.send('Fetch.enable', { patterns: [{ urlPattern: '*accounts:revokeToken*' }] });
  const from = site.tab.events.length;
  let sent = null;
  const answering = (async () => {
    const answered = new Set();
    while (!sent) {
      const paused = await until(() => site.tab.events.slice(from).find((event) => event.method === 'Fetch.requestPaused' && !answered.has(event.params.requestId)), "the request that ends Apple's access", 60_000);
      answered.add(paused.params.requestId);
      // The browser asks first whether it may send it. The emulator answers that one itself.
      if (paused.params.request.method !== 'POST') {
        await site.tab.send('Fetch.continueRequest', { requestId: paused.params.requestId });
        continue;
      }
      sent = { url: paused.params.request.url, body: JSON.parse(paused.params.request.postData ?? '{}') };
      await site.tab.send('Fetch.fulfillRequest', { requestId: paused.params.requestId, responseCode: 200, responseHeaders: [{ name: 'Access-Control-Allow-Origin', value: '*' }, { name: 'Content-Type', value: 'application/json' }], body: Buffer.from('{}').toString('base64') });
    }
  })();
  await tap('#delete');
  const second = await opened();
  // The learner the first window made up is listed, among the others. One press, once the window's page has loaded and listens, and the window closes.
  const theirs = `[...document.querySelectorAll('.js-reuse-account')].find((item) => item.textContent.includes(${JSON.stringify(who)}))`;
  await until(() => second.run(`document.readyState === "complete" && Boolean(${theirs})`), 'the second sign-in window to list the learner');
  await sleep(500);
  await second.run(`${theirs}.click()`);
  await until(async () => !(await site.chrome.send('Target.getTargets')).targetInfos.some((info) => info.targetId === second.id), 'the second sign-in window to close', 30_000);
  /** Says where the page stood, since a timeout alone says nothing. */
  const stood = async (error) => {
    console.log(`       the page: ${(await site.text('.screen'))?.slice(0, 300)}`);
    console.log(`       asked last: ${site.asked().slice(-8).join(' | ')}`);
    throw error;
  };
  await answering.catch(stood);
  await until(async () => (await site.tab.evaluate('return location.hash')) === '#/you' && (await site.has('#arrived')) && !(await site.has('.push99')), 'You, with the account gone', 30_000).catch(stood);
  await site.tab.send('Fetch.disable');
  const refused = await site.tab.evaluate('return window.__refused ?? null');
  note(Array.isArray(refused) && refused.length === 0, "nothing the page did, from loading to signing in to deleting, was refused by the policy a build with a config is served with", [`the policy: ${policy}`, ...(refused ?? ['the page kept no list'])]);
  note(
    says === 'Apple will ask you to sign in once more first.' && sent?.url.includes(':9099/') && sent.body.providerId === 'apple.com' && sent.body.tokenType === 'ACCESS_TOKEN' && typeof sent.body.token === 'string' && sent.body.token.length > 0 && typeof sent.body.idToken === 'string' && !(await accounts()).includes(carol) && same(await held(carol), []) && same(await ids(site), played),
    "deleting says the window will show once more, shows it, ends Apple's access with the token it handed back, and removes the account and its events",
    [`the page said: ${says}`, `sent: ${JSON.stringify({ ...sent?.body, idToken: sent?.body.idToken ? 'a session token' : undefined })}`],
  );
}

// 9. Two tabs of one browser. What one does to the account, the other starts over on, from what is saved: it follows
// nothing while it runs. The second tab is in the middle of a lesson each time, and loses no answer and no place.
const pair = [];
{
  const one = await device(`${check.url}/?seed=lesson-3-next&server=emulator&apple=carol#/you`);
  await until(() => one.has('#apple'), 'the button that signs in');
  // The second tab takes what the first one seeded, and names the same server and learner, which a tab keeps for itself.
  const two = await tabOf(one.chrome, `${check.url}/?server=emulator&apple=carol#/`);
  pair.push(one, two);
  await until(() => two.tab.evaluate('const el = document.querySelector("#start"); return Boolean(el && !el.closest("[inert]") && getComputedStyle(el).opacity !== "0")'), 'home, in the second tab');
  await sleep(600);
  await two.me.press('#start');
  await until(async () => (await two.tab.evaluate('return location.hash')).startsWith('#/lesson?'), 'the lesson, in the second tab', 20_000);
  await sleep(700);
  if (await two.has('.newidea')) {
    await two.me.press('#go');
    await until(() => two.has('.go12 #go:disabled'), 'question 1');
    await sleep(500);
  }
  /** Answers the question on the screen and goes on, so the next one is showing with nothing answered on it. */
  const play = async () => {
    const before = (await ids(two)).length;
    const ask = await two.me.answer(true);
    await until(async () => (await ids(two)).length > before, 'the answer to be saved', 15_000);
    await two.me.goOn(ask);
    await until(async () => (await two.has('.prompt')) && !(await two.has('#sheet')), 'the next question');
    await sleep(700);
  };
  /** Where the second tab is: its address, with the run in it, the question it asks, and what the device holds. */
  const place = async () => ({ ...(await two.tab.evaluate('return { hash: location.hash, asks: document.querySelector(".prompt")?.textContent ?? null }')), held: await ids(two) });
  /** Waits for the second tab to have loaded `more` times since `from`, and for its lesson to be back on the screen. */
  const startedOver = async (from, more, what) => {
    await until(() => two.loads() >= from + more, what, 30_000);
    await until(() => two.has('.prompt'), 'the lesson, after the page loaded again', 20_000);
    await sleep(900);
  };
  const said = (at) => JSON.stringify({ hash: at.hash, asks: at.asks, held: at.held.length });

  // Signing in, in the first tab.
  await play();
  let [was, loaded] = [await place(), two.loads()];
  await one.click('#apple');
  await one.signedIn();
  const carol = await one.stored('ridgesong.account');
  await startedOver(loaded, 1, 'the second tab to start over on the sign-in');
  let now = await place();
  const signedIn = { same: same(was, now) && was.hash.includes('run=') && was.asks !== null, loads: two.loads() - loaded };
  // The page that loaded is signed in: what it answers next goes up, with everything from before.
  await play();
  await until(async () => same(await held(carol), await ids(two)), 'an answer given after the page loaded again to reach the server', 20_000);
  note(signedIn.same && signedIn.loads === 1, 'two tabs, signing in: the other tab loads again once, on the same question of the same lesson with every answer kept, and is signed in', [`it was at ${said(was)}`, `it is at ${said(now)}`, `loads: ${signedIn.loads}`]);

  // Hold a final network read while the second tab answers. It must stay active.
  loaded = two.loads();
  await one.go('#/settings?page=signout');
  await until(() => one.text('.lead79'), 'the page that asks');
  await two.tab.evaluate(`
    window.signOutWasInert = false;
    window.signOutObserver = new MutationObserver(() => {
      if (document.querySelector('#app')?.inert) window.signOutWasInert = true;
    });
    window.signOutObserver.observe(document.querySelector('#app'), { attributes: true, attributeFilter: ['inert'] });
  `);
  const fromSave = one.tab.events.length;
  await one.tab.send('Fetch.enable', { patterns: [{ urlPattern: '*:8085/*:runQuery*' }] });
  await one.click('#signout');
  const continued = new Set();
  let saving;
  while (!saving) {
    const paused = await until(() => one.tab.events.slice(fromSave).find((event) => event.method === 'Fetch.requestPaused' && !continued.has(event.params.requestId)), 'the final save request');
    continued.add(paused.params.requestId);
    if (paused.params.request.method === 'POST') saving = paused.params;
    else await one.tab.send('Fetch.continueRequest', { requestId: paused.params.requestId });
  }
  await play();
  was = await place();
  const active = await two.tab.evaluate('return !document.querySelector("#app").inert && !window.signOutWasInert');
  await one.tab.send('Fetch.continueRequest', { requestId: saving.requestId });
  await one.tab.send('Fetch.disable');
  await until(async () => (await one.has('#have-code')) || (await one.has('#said')), 'sign-out or its refusal', 30_000);
  const refused = await one.has('#said');
  const deviceHeld = refused ? await ids(two) : [];
  const serverHeld = await held(carol);
  note(active && was.held.every((id) => refused ? deviceHeld.includes(id) : serverHeld.includes(id)), 'two tabs, an answer during sign-out: it reaches the server or a refused sign-out keeps it on the device; tab two is never inert');
  if (refused) await two.tab.evaluate('window.signOutObserver.disconnect()');
  if (refused) await one.click('#signout');
  await until(() => one.has('#have-code'), 'the first page, signed out', 30_000);
  await until(() => two.loads() > loaded, 'the second tab to reload after the erase', 30_000);
  await until(() => two.has('#have-code'), 'the second tab on the first page', 30_000);
  const onServer = await held(carol);
  note((await two.stored('ridgesong.account')) === null && (await ids(two)).length === 0 && same(onServer, was.held), 'two tabs, signing out: both open the first page with no progress, and the server keeps every answer', `server: ${onServer.length}, device: ${(await ids(two)).length}`);

  // Signing back in restores the original sitting, which can still be finished.
  await one.click('#have-code');
  await one.click('#apple');
  await until(async () => same(await ids(two), onServer), 'signing in to restore both tabs', 30_000);
  await one.go('#/you');
  await one.signedIn();
  await two.go(was.hash);
  await until(() => two.has('.prompt'), 'the restored question');
  await sleep(900);
  now = await place();
  note(same(was, now), 'signing in after an erase restores the same sitting and every saved answer');
  await play();
  await until(async () => same(await held(carol), await ids(two)), 'the next answer to reach the account', 20_000);
  [was, loaded] = [await place(), two.loads()];
  await one.go('#/settings?page=delete');
  await until(() => one.text('.lead79'), 'the page that asks');
  await one.click('#delete');
  await until(async () => (await one.tab.evaluate('return location.hash')) === '#/you' && (await one.has('#arrived')) && !(await one.has('.push99')), 'You, with the account gone', 30_000);
  // Once for the delete's mark, and once for its end.
  await startedOver(loaded, 2, 'the second tab to start over on the delete, twice');
  now = await place();
  const deleted = { same: same(was, now), loads: two.loads() - loaded, hint: await two.stored('ridgesong.account') };
  await play();
  await sleep(1500);
  const left = { server: await held(carol), accounts: await accounts(), device: (await ids(two)).length };
  await two.go('#/you');
  await until(() => two.has('#apple'), 'You, in the second tab, with nobody signed in');
  note(deleted.same && deleted.loads === 2 && deleted.hint === null && same(left.server, []) && !left.accounts.includes(carol) && left.device > was.held.length, 'two tabs, deleting the account: the other tab loads again for the delete and for its end, on the same question with every answer kept, and ends signed out with nothing put back on the server', [`it is at ${said(now)}`, `loads: ${deleted.loads}`, `the server holds ${left.server.length}, the device ${left.device}`]);
  await one.chrome.close();
}

// 10. A delete that stops after the account is marked. There is no way back from the mark: the page says the delete
// didn't finish, nothing is sent, and the one button finishes it.
{
  const tablet = await device(`${check.url}/?seed=lesson-3-next&server=emulator&apple=dave#/you`);
  pair.push(tablet);
  await until(() => tablet.has('#apple'), 'the button that signs in');
  await tablet.click('#apple');
  await tablet.signedIn();
  const dave = await tablet.stored('ridgesong.account');
  const before = await ids(tablet);
  await until(async () => same(await held(dave), before), 'what was played to reach the server', 20_000);
  /** The mark of an account that is being deleted, read past the rules. */
  const marked = async () => (await fetch(`${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents/leaving/${dave}`, { headers: owner })).status === 200;
  // The request that removes the account gets no answer, as on a connection that drops just then. Everything before it goes through.
  await tablet.tab.send('Fetch.enable', { patterns: [{ urlPattern: '*accounts:delete*' }] });
  let failing = true;
  const dropped = (async () => {
    const seen = new Set();
    while (failing) {
      const paused = tablet.tab.events.find((event) => event.method === 'Fetch.requestPaused' && !seen.has(event.params.requestId));
      if (!paused) {
        await sleep(50);
        continue;
      }
      seen.add(paused.params.requestId);
      // The browser asks first whether it may send. That is let through, and the request itself is dropped.
      if (paused.params.request.method !== 'POST') await tablet.tab.send('Fetch.continueRequest', { requestId: paused.params.requestId });
      else await tablet.tab.send('Fetch.failRequest', { requestId: paused.params.requestId, errorReason: 'ConnectionFailed' });
    }
  })();
  await tablet.go('#/settings?page=delete');
  await until(() => tablet.text('.lead79'), 'the page that asks');
  await tablet.click('#delete');
  const said = await until(() => tablet.text('#said'), 'the page to say the delete failed', 40_000);
  await tablet.go('#/you');
  await until(() => tablet.has('#finish'), "You, saying the delete didn't finish", 20_000);
  const box = await tablet.tab.evaluate('return { line: document.querySelector(".warn99 p")?.textContent ?? null, button: document.querySelector("#finish")?.textContent ?? null, keep: document.body.textContent.includes("Keep my account"), dot: document.querySelector("#tab-you")?.getAttribute("aria-label") ?? null }');
  // Something played now stays on the device: nothing syncs for an account that is marked.
  await tablet.go('#/');
  await until(() => tablet.tab.evaluate('const el = document.querySelector("#start"); return Boolean(el && !el.closest("[inert]") && getComputedStyle(el).opacity !== "0")'), 'home');
  await sleep(600);
  await tablet.me.press('#start');
  await until(async () => (await tablet.tab.evaluate('return location.hash')).startsWith('#/lesson?'), 'the lesson', 20_000);
  await sleep(700);
  if (await tablet.has('.newidea')) {
    await tablet.me.press('#go');
    await until(() => tablet.has('.go12 #go:disabled'), 'question 1');
    await sleep(500);
  }
  await tablet.me.answer(true);
  await until(async () => (await ids(tablet)).length > before.length, 'the answer to be saved', 15_000);
  await sleep(1500);
  const stopped = { server: await held(dave), marked: await marked(), stands: (await accounts()).includes(dave), device: (await ids(tablet)).length };
  note(
    said === "Couldn't delete your account. Check your connection, then try again." && box.line === "Deleting your account didn't finish." && box.button === 'Finish deleting' && !box.keep && box.dot === "You. Deleting your account didn't finish" && same(stopped.server, []) && stopped.marked && stopped.stands && stopped.device > before.length,
    "a delete that stops after the account is marked: the page says it couldn't delete, You says the delete didn't finish with one button, the account stands marked with its events erased, and nothing played after is sent",
    [`the page said: ${said}`, `You said: ${JSON.stringify(box)}`, `after: ${JSON.stringify({ ...stopped, server: stopped.server.length })}`],
  );
  // 11. A device with nothing on it signs in to the marked account, from the first page's link.
  {
    const bare = await device(`${check.url}/?seed=fresh&server=emulator&apple=dave#/`);
    pair.push(bare);
    await until(() => bare.has('#have-code'), "the app's first page");
    await bare.click('#have-code');
    await until(() => bare.has('#apple'), 'the button that signs in');
    await bare.click('#apple');
    await until(() => bare.has('#finish'), "You, saying the delete didn't finish, on a device that has played nothing", 20_000);
    await sleep(500);
    const landed = await bare.tab.evaluate('return { hash: location.hash, line: document.querySelector(".warn99 p")?.textContent ?? null, button: document.querySelector("#finish")?.textContent ?? null, gear: Boolean(document.querySelector("#gear")), first: Boolean(document.querySelector("#have-code")) }');
    const account = await bare.stored('ridgesong.account');
    note(landed.hash === '#/you' && landed.line === "Deleting your account didn't finish." && landed.button === 'Finish deleting' && landed.gear && !landed.first && account === dave && (await ids(bare)).length === 0, "a device that has played nothing, signed in to the marked account from the first page, lands on You with the delete that didn't finish, and is not sent back to the first visit", `landed: ${JSON.stringify(landed)}`);
    // The way out is there too: the gear, Settings, and its sign-out page.
    await bare.click('#gear');
    await until(() => bare.has('.foot99'), 'Settings');
    const rows = await bare.tab.evaluate('return [...document.querySelectorAll(".row79 b")].map((row) => row.textContent)');
    await bare.go('#/settings?page=signout');
    await until(() => bare.text('.lead79'), 'the page that asks');
    await bare.click('#signout');
    await until(async () => (await bare.stored('ridgesong.account')) === null, 'nobody to be signed in', 20_000);
    await until(() => bare.has('#have-code'), 'the first visit, for a learner who has played nothing and is signed out');
    note(rows.includes('Sign out') && (await marked()) && (await accounts()).includes(dave), 'that device can sign out from Settings, which leaves the account as it was and the device on the first visit', `rows: ${rows.join(', ')}`);
    await bare.chrome.close();
  }
  // The connection is back. Finish deleting removes the account, and the mark stays on the server.
  failing = false;
  await dropped;
  await tablet.tab.send('Fetch.disable');
  await tablet.go('#/you');
  await until(() => tablet.has('#finish'), 'You again');
  await tablet.click('#finish');
  await until(() => tablet.has('#arrived'), 'You, with the account gone', 40_000);
  note(!(await tablet.has('.push99')), 'Finish deleting shows its arrival note without an account push');
  const done = { server: await held(dave), marked: await marked(), stands: (await accounts()).includes(dave), device: (await ids(tablet)).length, keys: await tablet.keys(), joined: await tablet.stored('ridgesong.sync') };
  note(same(done.server, []) && done.marked && !done.stands && done.device === stopped.device && same(done.keys, ['ridgesong.sync']) && done.joined === '', 'Finish deleting removes the account, leaves its mark on the server and the progress on the device, and leaves the device joined to nobody', [`after: ${JSON.stringify({ ...done, server: done.server.length })}`]);
  await tablet.chrome.close();
}

// 12. A browser with no Web Locks. Chrome has them, so the page is opened with them taken away.
{
  const without = (tab) => tab.send('Page.addScriptToEvaluateOnNewDocument', { source: 'delete Navigator.prototype.locks;' });
  const old = await device(`${check.url}/?seed=lesson-3-next&server=emulator&apple=erin#/you`, without);
  pair.push(old);
  await until(() => old.has('.band98'), 'You');
  await sleep(600);
  const you = { locks: await old.tab.evaluate('return "locks" in navigator'), offered: await old.has('.dot99, #apple, .push99, .keep99') };
  await old.go('#/settings');
  await until(() => old.has('.foot99'), 'Settings');
  const rows = await old.tab.evaluate('return [...document.querySelectorAll(".row79 b")].map((row) => row.textContent)');
  await old.go('#/settings?page=delete');
  await sleep(200);
  const title = await old.text('.title79');
  // The first page, for a learner with nothing saved: a backup code is the one way back.
  await old.tab.goto(`${check.url}/?seed=fresh&server=emulator&apple=erin#/`);
  await until(() => old.has('#have-code'), "the app's first page");
  const back = await old.text('#have-code');
  const asked = old.asked();
  note(
    !you.locks && !you.offered && !rows.includes('Sign out') && !rows.includes('Delete account') && title === 'Settings' && back === 'I have a backup code' && firebaseAsked(asked).length === 0 && !asked.some((url) => /emulator-|firestore-|sync-/.test(url)),
    'a browser with no Web Locks is as a build with no accounts: no offer of one, no account rows, a backup code on the first page, and none of Firebase loaded or asked',
    [`You: ${JSON.stringify(you)}`, `rows: ${rows.join(', ')}`, `the first page offers: ${back}`],
  );
  await old.chrome.close();
}

// 13. A later visit, after a delete whose answer was lost and after the held token has run out.
{
  const late = await device(`${check.url}/?seed=lesson-3-next&server=emulator&apple=frank#/you`);
  pair.push(late);
  await until(() => late.has('#apple'), 'the button that signs in');
  await late.click('#apple');
  await late.signedIn();
  const frank = await late.stored('ridgesong.account');
  const before = await ids(late);
  await until(async () => same(await held(frank), before), 'what was played to reach the server', 20_000);
  // The delete had marked the account and asked for it to be removed, and wrote both down. The account went, and the page never heard.
  await late.tab.evaluate('localStorage.setItem("ridgesong.account.halt", args)', JSON.stringify({ account: frank, marked: true, asked: true }));
  await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:delete`, { method: 'POST', headers: { ...owner, 'content-type': 'application/json' }, body: JSON.stringify({ localId: frank }) });
  // Hours pass: the token Firebase saved has run out. This writes to the row where Firebase keeps its session, which is the row the app reads.
  const aged = await late.tab.evaluate(`return new Promise((resolve) => {
    const opening = indexedDB.open('firebaseLocalStorageDb');
    opening.onerror = () => resolve(null);
    opening.onsuccess = () => {
      const store = opening.result.transaction('firebaseLocalStorage', 'readwrite').objectStore('firebaseLocalStorage');
      const all = store.getAll();
      all.onsuccess = () => {
        const row = all.result.find((each) => String(each.fbase_key).startsWith('firebase:authUser:'));
        if (!row || row.value.uid !== args || typeof row.value.stsTokenManager?.refreshToken !== 'string') return resolve(null);
        row.value.stsTokenManager.expirationTime = 1;
        store.put(row).onsuccess = () => (opening.result.close(), resolve(row.fbase_key));
      };
    };
  })`, frank);
  // The token endpoint answers as Firebase documents it for a deleted user. The emulator's own answer is another, as `tests/sync/auth.emulator.ts` holds.
  await late.tab.send('Fetch.enable', { patterns: [{ urlPattern: '*securetoken.googleapis.com/v1/token*' }] });
  let answering = true;
  const refreshes = [];
  const answered = (async () => {
    const seen = new Set();
    while (answering) {
      const paused = late.tab.events.find((event) => event.method === 'Fetch.requestPaused' && !seen.has(event.params.requestId));
      if (!paused) {
        await sleep(30);
        continue;
      }
      seen.add(paused.params.requestId);
      const { requestId, request } = paused.params;
      // The browser asks first whether it may send. That is let through to the emulator, which says yes.
      if (request.method !== 'POST') await late.tab.send('Fetch.continueRequest', { requestId });
      else {
        refreshes.push(request.postData ?? '');
        const body = Buffer.from(JSON.stringify({ error: { code: 400, message: 'USER_NOT_FOUND', errors: [{ message: 'USER_NOT_FOUND', domain: 'global', reason: 'invalid' }] } })).toString('base64');
        await late.tab.send('Fetch.fulfillRequest', { requestId, responseCode: 400, responseHeaders: [{ name: 'content-type', value: 'application/json' }, { name: 'access-control-allow-origin', value: '*' }], body });
      }
    }
  })();
  await late.tab.send('Page.reload');
  await until(() => late.has('#apple'), 'You, with nobody signed in', 30_000);
  await sleep(600);
  const after = {
    key: await late.stored('ridgesong.account'),
    note: await late.stored('ridgesong.account.halt'),
    joined: await late.stored('ridgesong.sync'),
    said: await late.text('#said'),
    finish: await late.has('#finish'),
    device: (await ids(late)).length,
  };
  answering = false;
  await answered;
  await late.tab.send('Fetch.disable');
  note(
    typeof aged === 'string' && refreshes.length >= 2 && refreshes.every((sent) => sent.startsWith('grant_type=refresh_token&refresh_token=')) && after.key === null && after.note === null && after.joined === '' && after.said === null && !after.finish && after.device === before.length,
    "a later visit after a delete whose answer was lost, with the held token run out: Firebase drops its saved session as it starts, the app has read it first and asks the token endpoint, and on its word that there is no such user nobody is signed in, nothing says the account wasn't deleted, and the device is nobody's",
    [`Firebase's saved row: ${aged}`, `refreshes asked of the token endpoint: ${refreshes.length}`, `after: ${JSON.stringify(after)}`],
  );
  await late.chrome.close();
}

const errors = [...phone.tab.errors, ...laptop.tab.errors, ...site.tab.errors, ...pair.flatMap((each) => each.tab.errors)];

note(errors.length === 0, 'no page threw', errors);
await phone.chrome.close();
await laptop.chrome.close();
await site.chrome.close();
await live.close();
await check.close();
await guarded.close();
const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length} of ${results.length} passed`);
process.exit(failed.length > 0 ? 1 : 0);
