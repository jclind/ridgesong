/**
 * A prototype, on a deploy preview and in a check build only: `?piano` answers a lesson on a
 * piano plugged into the computer. `?piano=own` is for one that makes its own sound, so the app
 * plays nothing over it. A line over the tabs says what was found.
 */
import type { Piano } from '../core/controller';
import { webPiano } from '../piano/web';
import type { PianoFound } from '../piano/web';

const SAYS = { unsupported: "This browser can't hear a piano. Chrome can.", refused: 'The browser was told not to listen for a piano' } as const;

const words = (found: PianoFound): string => ('cannot' in found ? SAYS[found.cannot] : found.name === null ? 'No piano found. Plug one in.' : `Listening to ${found.name}`);

/** The piano the address asks for, or `null`. */
export function previewPiano(win: Window): Piano | null {
  const asked = new URLSearchParams(win.location.search).get('piano');
  if (asked === null) return null;
  const line = win.document.createElement('p');
  line.setAttribute('role', 'status');
  line.dataset['piano'] = '';
  line.style.cssText = 'position:fixed;z-index:20;left:50%;bottom:calc(env(safe-area-inset-bottom) + 74px);transform:translateX(-50%);max-width:calc(100vw - 32px);margin:0;padding:4px 12px;border-radius:14px;background:var(--ink);color:var(--paper);font-size:13px;line-height:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none';
  win.document.body.append(line);
  let going: number | undefined;
  return webPiano(win, asked !== 'own', (found) => {
    win.clearTimeout(going);
    line.textContent = words(found);
    line.hidden = false;
    // A piano that is there needs no line for long. A problem stays until it is fixed.
    if ('name' in found && found.name !== null) going = win.setTimeout(() => { line.hidden = true; }, 4000);
  });
}
