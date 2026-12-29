/**
 * The startup screen on the built app, asked for with `?startup`, as the app shows it each
 * time it is opened: the mark and the name come up and go, the ground line lands on the
 * page's own, and the page is left as it would be with none. The check build plays it with
 * no sound, since a browser starts none before a tap.
 */
import { launchChrome, sleep, until } from './lib.mjs';

/** Watches the startup screen from before the page's own code runs. */
const WATCH = `(() => {
  const seen = (window.seenIntro = { frames: 0, up: 0, ground: null, wide: 0, left: null, began: null, gone: null });
  const look = () => {
    const intro = document.querySelector('.intro');
    if (intro) {
      seen.frames += 1;
      if (intro.classList.contains('begun')) {
        seen.began ??= performance.now();
        const line = intro.querySelector('b').getBoundingClientRect();
        if (line.width > 0) Object.assign(seen, { ground: line.top, left: line.left, wide: line.width });
        const mark = intro.querySelector('path').getBoundingClientRect();
        const name = intro.querySelector('span').getBoundingClientRect();
        if (mark.width > 40 && Math.abs(mark.top + mark.height / 2 - name.top - name.height / 2) < 12) seen.up += 1;
      }
    } else if (seen.frames && seen.gone === null) seen.gone = performance.now();
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
})();`;

/** The page's own ground line, and what is left behind on the page. */
const PAGE = `const land = document.querySelector('.land69 > .ridge')?.getBoundingClientRect();
  const hill = document.querySelector('.hill61')?.getBoundingClientRect();
  return { ...window.seenIntro, pageGround: land ? land.top + land.height * 348 / 356 - .75 : hill ? hill.bottom - 1.5 : null, room: document.querySelector('#app').clientWidth,
    intro: Boolean(document.querySelector('.intro')), rising: Boolean(document.querySelector('.intro-rise')), running: document.getAnimations().filter((one) => /^(intro|rise61)/.test(one.animationName ?? '') && one.playState === 'running').length, screen: document.querySelector('.screen').dataset.screen };`;

export async function proveIntro({ check, production, note }) {
  // A Chrome of its own: a tab another check left open on the app would write its saved progress back over a seed's.
  const chrome = await launchChrome();
  const tab = await chrome.newTab('about:blank');
  await tab.send('Page.addScriptToEvaluateOnNewDocument', { source: WATCH });
  await tab.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  const open = async (address) => {
    await tab.goto('about:blank');
    await tab.goto(address);
  };
  const gone = () => until(() => tab.evaluate('return window.seenIntro?.gone != null'), 'the startup screen to go');
  const begun = () => until(() => tab.evaluate('return window.seenIntro?.up > 0 || window.seenIntro?.gone != null'), 'the startup screen to begin');
  try {
    for (const [seed, screen] of [['lesson-3-next', 'home'], ['fresh', 'first']]) {
      await open(`${check}?seed=${seed}&startup`);
      await gone();
      await sleep(1100);
      const at = await tab.evaluate(PAGE);
      note(at.screen === screen && at.up > 0 && !at.intro && !at.rising && at.running === 0 && Math.abs(at.ground - at.pageGround) < 1 && at.left === 0 && at.wide === at.room, `the startup screen over ${screen}: the mark and the name come up together, the ground line lands on the page's own, edge to edge, and nothing of it is left`, JSON.stringify(at));
    }
    await open(`${check}?seed=lesson-3-next&startup`);
    await begun();
    const hash = await tab.evaluate('return location.hash');
    const from = await tab.evaluate('return performance.now()');
    for (const type of ['mousePressed', 'mouseReleased']) await tab.send('Input.dispatchMouseEvent', { type, x: 195, y: 690, button: 'left', clickCount: 1 });
    await gone();
    const tapped = await tab.evaluate(PAGE);
    note(tapped.gone - from < 500 && !tapped.rising && (await tab.evaluate('return location.hash')) === hash, 'a tap ends the startup screen, and presses nothing on the page behind it', JSON.stringify({ took: Math.round(tapped.gone - from), hash }));

    // The page behind it has a text box with the keyboard in it.
    await open(`${check}?seed=fresh&startup#/settings?page=backup`);
    await begun();
    await tab.evaluate('window.heard = 0; document.querySelector("#code").addEventListener("keydown", () => (window.heard += 1)); document.querySelector("#code").focus()');
    for (const type of ['keyDown', 'keyUp']) await tab.send('Input.dispatchKeyEvent', { type, key: 'a', code: 'KeyA', ...(type === 'keyDown' ? { text: 'a' } : {}) });
    await gone();
    const typed = await tab.evaluate('return { heard: window.heard, text: document.querySelector("#code").value }');
    note(typed.heard === 0 && typed.text === '', 'a key ends the startup screen, and never reaches the page behind it', JSON.stringify(typed));

    await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await open(`${check}?seed=lesson-3-next&startup`);
    await gone();
    const still = await tab.evaluate(PAGE);
    note(still.up > 0 && still.wide === 0 && !still.rising, 'with less motion the mark and the name are there, still, with no ground line and no rise', JSON.stringify(still));
    await tab.send('Emulation.setEmulatedMedia', { features: [] });

    await open(`${production}?startup`);
    await sleep(500);
    const site = await tab.evaluate('return { frames: window.seenIntro.frames, code: performance.getEntriesByType("resource").filter((one) => /intro/.test(one.name)).length }');
    note(site.frames === 0 && site.code === 0, 'production build in a browser: no startup screen, and none of its code is loaded', JSON.stringify(site));
    note(tab.errors.length === 0, 'the startup screen throws nothing', tab.errors);
  } finally {
    await chrome.close();
  }
}
