/**
 * The sound check page: a button for every sound the app makes, what the audio context is
 * doing, and the log of what happened to it. It is for checking a phone by ear, above all
 * after the app has been in the background. It changes no saved progress.
 */
import type { Sound } from '../core/controller';
import type { SoundEngine } from './engine';
import { synth } from './voices';

interface Entry {
  readonly id: string;
  readonly label: string;
  play(sound: Sound): void;
}

interface Group {
  readonly title: string;
  readonly entries: readonly Entry[];
}

/** Every picked sound, as the screens will ask for it. `id` is the button's `data-sound`. */
export const SOUNDS: readonly Group[] = [
  {
    title: 'Lesson notes',
    entries: [
      { id: 'piano', label: 'Piano', play: (s) => s.note(60) },
      { id: 'piano-ring', label: 'Piano, long ring', play: (s) => s.note(60, { shape: 'ring' }) },
    ],
  },
  {
    title: 'Answers',
    entries: [
      { id: 'right', label: 'Right', play: (s) => s.cues.right() },
      { id: 'wrong', label: 'Wrong', play: (s) => s.cues.wrong() },
    ],
  },
  {
    title: 'Home',
    entries: [
      { id: 'fill', label: 'Fill to the next stop', play: (s) => s.cues.fill(67) },
      { id: 'chip', label: 'Streak chip', play: (s) => s.cues.chip() },
    ],
  },
  {
    title: 'Lesson done',
    entries: [
      { id: 'stats', label: 'Stats tiles', play: (s) => s.cues.stats([0.3, 0.63, 0.96]) },
      { id: 'streak', label: 'Streak build', play: (s) => s.cues.streak(0.55) },
    ],
  },
  {
    title: 'Songbook',
    entries: [
      { id: 'card', label: 'Card turning', play: (s) => s.cues.card() },
      { id: 'slot', label: 'Tune into its slot', play: (s) => s.cues.slot() },
    ],
  },
  {
    title: 'Mastery test',
    entries: [
      {
        id: 'bar-full',
        label: 'Bar full',
        play: (s) => {
          s.cues.right();
          s.cues.barFull();
        },
      },
      { id: 'reveal', label: 'Card reveal', play: (s) => s.cues.reveal() },
    ],
  },
];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};

export function soundPage(engine: SoundEngine, build: string): { el: HTMLElement; dispose(): void } {
  const bench = engine.bench();
  const sound = bench.sound;
  const page = el('div', 'page soundcheck');
  const back = el('a', 'back', 'Back');
  back.href = '#';
  const head = el('header', 'soundhead');
  head.append(el('h1', '', 'Sound check'), el('span', 'build', `Build ${build}`));

  // What the context is doing, as tiles.
  const facts = el('div', 'facts');
  const fact = (label: string) => {
    const tile = el('div', 'fact');
    const value = el('b');
    tile.append(value, el('small', '', label));
    facts.append(tile);
    return value;
  };
  const [state, clock, piano, rebuilt] = [fact('Context'), fact('Audio clock'), fact('Lesson notes'), fact('Rebuilds')];

  const groups = el('div', 'sounds');
  for (const group of SOUNDS) {
    const box = el('section', 'soundgroup');
    box.append(el('h2', '', group.title));
    const row = el('div', 'soundrow');
    for (const entry of group.entries) {
      const button = el('button', 'play', entry.label);
      button.type = 'button';
      button.dataset.sound = entry.id;
      button.addEventListener('click', () => {
        sound.wake();
        entry.play(sound);
      });
      row.append(button);
    }
    box.append(row);
    groups.append(box);
  }

  // The tools: the synth that covers for the piano, a way to stop, and the rebuild by hand.
  const tools = el('div', 'soundrow tools');
  const tool = (id: string, label: string, run: () => void) => {
    const button = el('button', 'play quiet', label);
    button.type = 'button';
    button.dataset.sound = id;
    button.addEventListener('click', run);
    tools.append(button);
  };
  tool('synth', 'Synth note', () => {
    sound.wake();
    bench.play((rig, now) => synth(rig, 72, now, 0.9, 0.27));
  });
  tool('stop', 'Stop', () => sound.hush());
  tool('rebuild', 'Rebuild sound', () => engine.reset('asked for on the sound check page'));

  const logTitle = el('h2', '', 'Log');
  const log = el('ol', 'soundlog');
  log.setAttribute('aria-label', 'What happened to sound, oldest first');

  let lines = -1;
  let last = '';
  const draw = () => {
    const now = engine.facts();
    state.textContent = now.context;
    piano.textContent = now.piano ? 'Piano' : 'Synth';
    rebuilt.textContent = String(now.rebuilt);
    const all = engine.log();
    const tail = all[all.length - 1] ?? '';
    if (all.length === lines && tail === last) return;
    lines = all.length;
    last = tail;
    log.replaceChildren(...(all.length ? all : ['Nothing yet. Tap a sound.']).map((line) => el('li', '', line)));
  };
  const tick = () => {
    clock.textContent = engine.facts().clock.toFixed(1);
  };
  const stop = engine.subscribe(draw);
  const timer = window.setInterval(tick, 200);
  draw();
  tick();

  page.append(back, head, facts, groups, tools, logTitle, log);
  return {
    el: page,
    dispose() {
      stop();
      window.clearInterval(timer);
      sound.hush();
    },
  };
}
