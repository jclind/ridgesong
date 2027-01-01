/** A piano plugged into a computer or an Android phone, through the browser's own MIDI. Safari has none. */
import { createPiano, isControls, readMidi } from './index';
import type { PianoInput } from './index';

/** What the page knows of the piano: its name, `null` when none is plugged in, or that this browser can't or may not listen. */
export type PianoFound = { readonly name: string | null } | { readonly cannot: 'unsupported' | 'refused' };

/** Asks the browser for its pianos and listens to every one, as they come and go. */
export function webPiano(win: Window, sounds: boolean, found: (what: PianoFound) => void): PianoInput {
  const input = createPiano(sounds);
  const { navigator } = win;
  if (typeof navigator.requestMIDIAccess !== 'function') {
    found({ cannot: 'unsupported' });
    return input;
  }
  void navigator.requestMIDIAccess().then(
    (access) => {
      let last: string | null | undefined;
      const wire = () => {
        const inputs = [...access.inputs.values()].filter((port) => port.state === 'connected' && !isControls(port.name ?? ''));
        for (const port of inputs) port.onmidimessage = (event) => {
          const message = event.data && readMidi(event.data);
          if (message) input.hear(message);
        };
        const name = inputs.length ? inputs.map((port) => port.name ?? 'Piano').join(', ') : null;
        if (name === last) return;
        last = name;
        input.forget();
        found({ name });
      };
      access.onstatechange = wire;
      wire();
    },
    () => found({ cannot: 'refused' }),
  );
  return input;
}
