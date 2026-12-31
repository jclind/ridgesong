/**
 * The sound check page: a button for every sound the app makes, what the audio context is
 * doing, and the log of what happened to it. It is for checking a phone by ear, above all
 * after the app has been in the background. It changes no saved progress.
 */
import type { Sound } from '../core/controller';
import { SESSION_TYPES } from './engine';
import type { SessionType, SoundEngine } from './engine';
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
      { id: 'five', label: 'Five in a row', play: (s) => {
          s.cues.right();
          s.cues.five();
        } },
      { id: 'wrong', label: 'Wrong', play: (s) => s.cues.wrong() },
    ],
  },
  {
    title: 'Home',
    entries: [
      { id: 'fill', label: 'Fill to the next stop', play: (s) => s.cues.fill(67) },
      { id: 'head-start', label: 'Streak head start', play: (s) => s.cues.headStart() },
      { id: 'chip', label: 'Streak chip', play: (s) => s.cues.chip() },
    ],
  },
  {
    title: 'Lesson done',
    entries: [
      { id: 'stats', label: 'Stats, the XP hits', play: (s) => s.cues.stats([0.3, 0.63, 0.96]) },
      { id: 'streak', label: 'Streak build', play: (s) => s.cues.streak(0.55) },
      { id: 'week', label: 'A full week', play: (s) => s.cues.week(Array.from({ length: 7 }, () => 'played')) },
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
  {
    title: 'Checkpoint',
    entries: [
      { id: 'climb', label: 'The climb, 7 right', play: (s) => s.cues.climb([0.1, 0.31, 0.54, 0.8, 1.11, 1.48, 1.93], 2.66) },
      { id: 'lanterns', label: 'Lanterns', play: (s) => s.cues.lanterns() },
      { id: 'question', label: 'Face-down card', play: (s) => s.cues.question() },
      { id: 'beat', label: 'A bar of beats', play: (s) => [0, 1, 2, 3].forEach((k) => s.cues.beat(k === 0, k * 0.8)) },
    ],
  },
];

/** What each session type does on an iPhone, in a line. The full account is beside `SessionType`. */
export const SESSION_NOTES: Readonly<Record<SessionType, { label: string; note: string }>> = {
  playback: { label: 'Playback', note: 'Stops other audio. Sounds with the silent switch on.' },
  ambient: { label: 'Ambient', note: 'Plays over other audio. The silent switch mutes it.' },
  transient: { label: 'Transient', note: 'On an iPhone, the same as Ambient.' },
  auto: { label: 'Auto', note: 'The browser picks. For this page on an iPhone, Ambient.' },
};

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

  // The audio session type, to try each with music playing in another app.
  const session = el('section', 'sessionpick');
  session.append(el('h2', '', 'Other audio'));
  const picks = el('div', 'soundrow');
  const pickOf = new Map<SessionType, HTMLButtonElement>();
  for (const type of SESSION_TYPES) {
    const button = el('button', 'play quiet', SESSION_NOTES[type].label);
    button.type = 'button';
    button.dataset.session = type;
    button.addEventListener('click', () => engine.setSessionType(type));
    pickOf.set(type, button);
    picks.append(button);
  }
  const sessionNote = el('p', 'sessionnote');
  session.append(picks, sessionNote);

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
    for (const [type, button] of pickOf) button.setAttribute('aria-pressed', String(type === now.asked));
    sessionNote.textContent = `${SESSION_NOTES[now.asked].note} ${now.type === 'none' ? 'This browser has no audio session.' : `The session says ${now.type}.`}`;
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

  page.append(back, head, facts, session, groups, tools, logTitle, log);
  return {
    el: page,
    dispose() {
      stop();
      window.clearInterval(timer);
      sound.hush();
    },
  };
}
