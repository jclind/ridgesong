/** The page side of sound: which page events reach the engine, and where the piano's files are. */
import { describe, expect, it } from 'vitest';
import { ANCHORS, sampleName } from '../../src/sound/voices';
import { SESSION } from '../../src/sound/engine';
import { inShell, loadPiano, sampleUrl, sessionFor, startSound, webSoundEnv } from '../../src/sound/web';
import { FakeContext } from '../support/audio';

type Heard = { type: string; listener: (event: unknown) => void; capture: boolean };

function fakePage(visibility = 'visible') {
  const onWindow: Heard[] = [];
  const onDocument: Heard[] = [];
  const made: FakeContext[] = [];
  const fetched: string[] = [];
  const listen = (list: Heard[]) => ({
    addEventListener: (type: string, listener: (event: unknown) => void, capture = false) => void list.push({ type, listener, capture }),
    removeEventListener: (type: string, listener: (event: unknown) => void) => {
      const at = list.findIndex((item) => item.type === type && item.listener === listener);
      if (at >= 0) list.splice(at, 1);
    },
  });
  const page = {
    ...listen(onWindow),
    document: { ...listen(onDocument), visibilityState: visibility },
    navigator: {},
    performance: { now: () => 1234 },
    setTimeout: (run: () => void) => {
      run();
      return 0;
    },
    // Called with `new`, as the browser's is. A function that returns an object hands that object back.
    AudioContext: function (options: unknown) {
      const context = new FakeContext('suspended');
      (context as unknown as { options: unknown }).options = options;
      made.push(context);
      return context;
    },
    OfflineAudioContext: class {
      decodeAudioData(bytes: ArrayBuffer): Promise<unknown> {
        return Promise.resolve({ decoded: bytes.byteLength });
      }
    },
    fetch: (url: string) => {
      fetched.push(url);
      return Promise.resolve({ ok: !url.includes('missing'), status: 404, arrayBuffer: () => Promise.resolve(new ArrayBuffer(url.length)) });
    },
  };
  const fire = (list: Heard[], type: string, event: unknown = {}) => list.filter((item) => item.type === type).forEach((item) => item.listener(event));
  return { page: page as unknown as Window, raw: page, onWindow, onDocument, made, fetched, fire };
}

describe('the piano files', () => {
  it('every anchor note has an address, relative and fingerprinted by the build', () => {
    for (const anchor of ANCHORS) {
      const url = sampleUrl(anchor);
      expect(url, sampleName(anchor)).toMatch(new RegExp(`${sampleName(anchor)}[^/]*\\.mp3$`));
      expect(url).not.toMatch(/^https?:/);
    }
    expect(sampleUrl(61)).toBeUndefined();
  });

  it('loads all 17 through an offline decoder, which needs no tap', async () => {
    const { page, fetched } = fakePage();
    const samples = await loadPiano(page);
    expect([...samples.keys()].sort((a, b) => a - b)).toEqual([...ANCHORS]);
    expect(fetched).toHaveLength(17);
  });

  it('fails as a whole when one file is missing, or the browser has no offline decoder', async () => {
    const { page, raw } = fakePage();
    raw.fetch = () => Promise.resolve({ ok: false, status: 404, arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) });
    await expect(loadPiano(page)).rejects.toThrow(/: 404$/);
    const bare = fakePage();
    (bare.raw as { OfflineAudioContext?: unknown }).OfflineAudioContext = undefined;
    await expect(loadPiano(bare.page)).rejects.toThrow('no offline audio context');
  });

  it("takes a status of 0 with the file's bytes, the way the iOS app's own server answers a sound file", async () => {
    const { page, raw } = fakePage();
    raw.fetch = (url: string) => Promise.resolve({ ok: false, status: 0, arrayBuffer: () => Promise.resolve(new ArrayBuffer(url.length)) });
    expect((await loadPiano(page)).size).toBe(17);
  });
});

describe('the page events', () => {
  it('makes the context the low-latency way, and returns null where the browser has none', () => {
    const { page, raw, made } = fakePage();
    expect(webSoundEnv(page).makeContext()).not.toBeNull();
    expect((made[0] as unknown as { options: unknown }).options).toEqual({ latencyHint: 'interactive' });
    (raw as { AudioContext?: unknown }).AudioContext = undefined;
    expect(webSoundEnv(page).makeContext()).toBeNull();
    // Older Safari has it under another name.
    (raw as { webkitAudioContext?: unknown }).webkitAudioContext = function () {
      return new FakeContext();
    };
    expect(webSoundEnv(page).makeContext()).not.toBeNull();
  });

  it('hears every finger down and key down before the screen does, and every click and key up', () => {
    const { page, onWindow, made, fire } = fakePage();
    const { engine } = startSound(page);
    expect(onWindow.map((item) => `${item.type}${item.capture ? ' capture' : ''}`).sort()).toEqual(['click capture', 'keydown capture', 'keyup capture', 'pageshow', 'pointerdown capture']);
    engine.screen().wake();
    const context = made[0];
    if (!context) throw new Error('no context');
    for (const type of ['pointerdown', 'keydown', 'click', 'keyup']) {
      context.become('suspended');
      fire(onWindow, type);
      expect(context.state, type).toBe('running');
    }
  });

  it('a click with no context makes none', () => {
    const { page, onWindow, made, fire } = fakePage();
    startSound(page);
    fire(onWindow, 'pointerdown');
    fire(onWindow, 'click');
    expect(made).toHaveLength(0);
  });

  it('tells the engine when the page is hidden, shown, and restored from the back button', () => {
    const { page, raw, onWindow, onDocument, fire } = fakePage();
    const { engine } = startSound(page);
    raw.document.visibilityState = 'hidden';
    fire(onDocument, 'visibilitychange');
    raw.document.visibilityState = 'visible';
    fire(onDocument, 'visibilitychange');
    fire(onWindow, 'pageshow', { persisted: false });
    fire(onWindow, 'pageshow', { persisted: true });
    expect(engine.log().map((line) => line.slice(13))).toEqual(['page hidden', 'page visible', 'page visible']);
  });

  it('stop takes every listener off again', () => {
    const { page, onWindow, onDocument } = fakePage();
    startSound(page).stop();
    expect(onWindow).toEqual([]);
    expect(onDocument).toEqual([]);
  });
});

describe('the page and the app', () => {
  const withBridge = (bridge: unknown) => {
    const made = fakePage();
    (made.raw as { Capacitor?: unknown }).Capacitor = bridge;
    (made.raw.navigator as { audioSession?: unknown }).audioSession = { type: 'auto' };
    return made;
  };
  const typeOf = (page: Window) => (page.navigator as unknown as { audioSession: { type: string } }).audioSession.type;

  it('a log line is stamped to the millisecond', () => {
    expect(webSoundEnv(fakePage().page).stamp()).toMatch(/^\d\d:\d\d:\d\d\.\d\d\d$/);
  });

  it('knows the iOS app by the bridge object the app puts on the window, and nothing else', () => {
    expect(inShell(fakePage().page)).toBe(false);
    expect(inShell(withBridge({ isNativePlatform: () => true }).page)).toBe(true);
    // The same library loaded on a web page says it is not native.
    expect(inShell(withBridge({ isNativePlatform: () => false }).page)).toBe(false);
    expect(inShell(withBridge({}).page)).toBe(false);
    expect(inShell(withBridge({ isNativePlatform: () => 'yes' }).page)).toBe(false);
    expect(
      inShell(
        withBridge({
          isNativePlatform: () => {
            throw new Error('no');
          },
        }).page,
      ),
    ).toBe(false);
  });

  it('on the web the page asks the session for playback, and inside the app for ambient, which never stops other audio', () => {
    expect(SESSION).toEqual({ web: 'playback', shell: 'ambient' });
    const web = withBridge(undefined);
    expect(sessionFor(web.page)).toBe('playback');
    startSound(web.page).engine.screen().wake();
    expect(typeOf(web.page)).toBe('playback');
    const app = withBridge({ isNativePlatform: () => true });
    expect(sessionFor(app.page)).toBe('ambient');
    const { engine } = startSound(app.page);
    engine.screen().wake();
    expect(typeOf(app.page)).toBe('ambient');
    expect(engine.facts().asked).toBe('ambient');
  });
});
