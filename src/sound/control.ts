/**
 * The way to turn sound back on. A browser stops sound when the page goes to the
 * background or a call comes in, and only a tap can start it again. Any tap will do. This
 * button is there so the learner can see that sound is off and where to tap.
 */
import type { SoundEngine } from './engine';

/** Puts the button in `parent`, which should keep its size with or without it. It shows only while sound is blocked. Returns a function that removes it. */
export function mountSoundControl(parent: HTMLElement, engine: SoundEngine): () => void {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'sound-on';
  button.textContent = 'Turn sound on';
  button.hidden = true;
  button.addEventListener('click', () => engine.wake(true));
  const show = () => {
    button.hidden = engine.status() !== 'blocked';
  };
  const stop = engine.subscribe(show);
  show();
  parent.append(button);
  return () => {
    stop();
    button.remove();
  };
}
