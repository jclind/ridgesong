/**
 * A prototype, on a deploy preview and in a check build only: `?piano` answers a lesson on a
 * piano plugged into the computer. A switch in the corner says what was found, and turns the
 * app's sound for each key off, for a piano that makes its own. It also shows the sound's delay, as the browser tells it. `?piano=own` starts with it off.
 */
import type { Piano } from '../core/controller';
import { webPiano } from '../piano/web';
import type { PianoFound } from '../piano/web';

const SAYS = { unsupported: 'Open this in Chrome to use a piano', refused: 'Piano access is blocked' } as const;

/** The piano the address asks for, or `null`. `latency` is how long the browser says its sound takes to reach the speaker, in seconds. */
export function previewPiano(win: Window, latency: () => number): Piano | null {
  const asked = new URLSearchParams(win.location.search).get('piano');
  if (asked === null) return null;
  const box = win.document.createElement('button');
  box.type = 'button';
  box.dataset['piano'] = '';
  box.style.cssText = 'position:fixed;z-index:20;left:16px;bottom:16px;max-width:calc(100vw - 32px);min-height:44px;padding:8px 16px;border-radius:22px;background:var(--ink);color:var(--paper);font-size:14px;line-height:20px;text-align:left';
  box.textContent = 'Looking for a piano';
  win.document.body.append(box);
  let found: PianoFound | undefined;
  const input = webPiano(win, asked !== 'own', (what) => {
    found = what;
    draw();
  });
  // The browser knows its delay only once it has played, and headphones change it.
  win.setInterval(draw, 1000);
  // Called at once by a browser that has no MIDI, before there is an input to ask.
  function draw() {
    if (!found) return;
    if ('cannot' in found) box.textContent = SAYS[found.cannot];
    else if (found.name === null) box.textContent = 'No piano found. Plug one in.';
    else {
      const late = Math.round(latency() * 1000);
      box.textContent = `${found.name}. App sound is ${input.piano.sounds ? `on${late > 0 ? `, ${late} ms late` : ''}` : 'off'}.`;
    }
  }
  box.addEventListener('click', () => {
    input.setSounds(!input.piano.sounds);
    draw();
  });
  return input.piano;
}
