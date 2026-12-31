import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importsIn } from '../support/imports';

/** Each screen's folder, the files this test knows, and the other screens' modules it may read. */
const FOLDERS: Readonly<Record<string, { files: readonly string[]; from: readonly string[] }>> = {
  cards: { files: ['face.ts', 'guess.ts', 'handle.ts', 'opens.ts', 'ridge.ts', 'section.ts', 'tune.ts'], from: ['../home/ridge', '../streak/weeks'] },
  checkpoint: { files: ['card.ts', 'climb.ts', 'draw.ts', 'index.ts', 'lanterns.ts', 'sparks.ts', 'topic.ts'], from: ['../cards/guess', '../cards/opens', '../cards/section', '../home/ridge', '../lesson/next', '../songbook/slots'] },
  'course-page': { files: ['index.ts'], from: ['../cards/ridge', '../cards/section', '../cards/tune', '../home/ridge', '../lesson/next', '../tabs', '../tabs/courses'] },
  first: { files: ['card.ts', 'hello.ts', 'index.ts', 'keys.ts', 'opening.ts', 'place.ts', 'tune.ts'], from: ['../cards/guess', '../lesson/asks', '../lesson/keys', '../lesson/next', '../lesson/screen', '../lesson/sitting'] },
  home: { files: ['index.ts', 'move.ts', 'range.ts', 'ridge.ts', 'slide.ts'], from: ['../lesson/next', '../tabs', '../tabs/courses'] },
  'lesson-end': { files: ['index.ts', 'notes.ts', 'offer.ts', 'remind.ts', 'stats.ts', 'tally.ts'], from: ['../cards/face', '../cards/opens', '../cards/ridge', '../cards/section', '../cards/tune', '../home/ridge', '../lesson/next', '../offer/apple', '../offer/saved', '../offer/words', '../songbook/slots', '../streak/octave', '../streak/weeks'] },
  mastery: { files: ['blur.ts', 'index.ts', 'intro.ts', 'miss.ts', 'pass.ts', 'skills.ts'], from: ['../cards/face', '../cards/handle', '../cards/section', '../cards/tune', '../lesson/asks', '../lesson/next', '../lesson/run', '../lesson/screen'] },
  offer: { files: ['apple.ts', 'saved.ts', 'words.ts'], from: ['../songbook/slots'] },
  settings: { files: ['index.ts', 'reminder.ts'], from: ['../lesson/next', '../offer/apple', '../offer/saved', '../offer/words', '../tabs'] },
  songbook: { files: ['index.ts', 'slots.ts'], from: ['../cards/face', '../cards/handle', '../cards/opens', '../cards/ridge', '../cards/section', '../cards/tune', '../home/ridge', '../lesson/next', '../mastery/miss', '../tabs'] },
  streak: { files: ['index.ts', 'octave.ts', 'rest.ts', 'weeks.ts'], from: ['../lesson/next'] },
  tabs: { files: ['courses.ts', 'index.ts'], from: [] },
  you: { files: ['blocks.ts', 'index.ts'], from: ['../cards/ridge', '../cards/tune', '../home/ridge', '../offer/apple', '../offer/saved', '../offer/words', '../songbook/slots', '../streak/octave', '../streak/weeks', '../tabs'] },
};
const BANNED = ['setTimeout', 'setInterval', 'requestAnimationFrame', 'Date.now', 'new Date', 'performance.', 'location', 'history.', 'localStorage', 'sessionStorage', 'indexedDB', 'AudioContext', 'new Audio', 'navigator', 'window', 'document.'];

for (const [name, { files, from }] of Object.entries(FOLDERS)) {
  const folder = join('src', name);
  /** A file's code with its comments left out, so a rule can name a word the comments use. */
  const code = (file: string) =>
    readFileSync(join(folder, file), 'utf8')
      .split('\n')
      .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
      .join('\n');

  describe(`the ${name} folder`, () => {
    it('holds the files this test knows', () => {
      expect(readdirSync(folder).sort()).toEqual(files);
    });

    it('imports core, the engine, the progress rules, the parts, routes, slide, carry, and moves of the shell, and only the named modules of another screen', () => {
      const allowed = (path: string) => ['./', '../core/', '../engine', '../progress/'].some((start) => path.startsWith(start)) || ['../shell/parts', '../shell/routes', '../shell/slide', '../shell/carry', '../shell/move', ...from].includes(path);
      for (const file of files) for (const path of importsIn(readFileSync(join(folder, file), 'utf8'))) expect(allowed(path), `${file} imports ${path}`).toBe(true);
    });

    it('keeps to the controller rules: no page timer, no page clock, no address, no storage, no sound or touch of its own', () => {
      for (const file of files) for (const word of BANNED) expect(code(file).includes(word), `${file} uses ${word}`).toBe(false);
    });

    it('sets every listener with the screen signal', () => {
      for (const file of files) {
        const text = code(file);
        for (const match of text.matchAll(/addEventListener\(/g)) {
          let depth = 1;
          let at = (match.index ?? 0) + match[0].length;
          for (; depth > 0 && at < text.length; at += 1) depth += text[at] === '(' ? 1 : text[at] === ')' ? -1 : 0;
          expect(text.slice(match.index, at), file).toMatch(/signal/);
        }
      }
    });
  });
}
