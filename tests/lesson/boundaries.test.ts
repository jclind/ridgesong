import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importsIn } from '../support/imports';

const folder = join('src', 'lesson');
const files = readdirSync(folder).filter((name) => name.endsWith('.ts'));
/** A file's code with its comments left out, so a rule can name a word the comments use. */
const code = (name: string) =>
  readFileSync(join(folder, name), 'utf8')
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .join('\n');

describe('the lesson folder', () => {
  it('holds the files this test knows', () => {
    expect(files.sort()).toEqual(['asks.ts', 'bar.ts', 'daily.ts', 'index.ts', 'keys.ts', 'leave.ts', 'next.ts', 'review.ts', 'run.ts', 'screen.ts', 'sitting.ts', 'written.ts']);
  });

  it('imports core, the engine, the progress rules, the parts, routes, and slide of the shell, the ridge and tune of a card, and the staff: no store, no sound engine, no dev tool', () => {
    const allowed = (from: string) => from.startsWith('./') || from.startsWith('../core/') || from.startsWith('../engine/') || from.startsWith('../progress/') || from === '../shell/parts' || from === '../shell/routes' || from === '../shell/slide' || ['../cards/ridge', '../cards/section', '../cards/tune', '../notation/staff'].includes(from);
    for (const name of files) for (const from of importsIn(readFileSync(join(folder, name), 'utf8'))) expect(allowed(from), `${name} imports ${from}`).toBe(true);
  });

  it('keeps to the controller rules: no page timer, no page clock, no address, no storage, no sound or touch of its own', () => {
    const banned = ['setTimeout', 'setInterval', 'requestAnimationFrame', 'Date.now', 'new Date', 'performance.', 'location', 'history.', 'localStorage', 'sessionStorage', 'indexedDB', 'AudioContext', 'new Audio', 'navigator', 'window', 'document.'];
    for (const name of files) for (const word of banned) expect(code(name).includes(word), `${name} uses ${word}`).toBe(false);
  });

  it('sets every listener with the screen signal, except on the report box and the leave sheet, which go with the box', () => {
    for (const name of files) {
      const text = code(name);
      for (const match of text.matchAll(/(\w+)\.addEventListener\(/g)) {
        // The call's arguments, to its closing parenthesis.
        let depth = 1;
        let at = (match.index ?? 0) + match[0].length;
        for (; depth > 0 && at < text.length; at += 1) depth += text[at] === '(' ? 1 : text[at] === ')' ? -1 : 0;
        const call = text.slice(match.index, at);
        const onBox = match[1] === 'box' || match[1] === 'text';
        expect(onBox || /signal/.test(call), `${name}: ${call.slice(0, 80)}`).toBe(true);
      }
    }
  });

  it('holds no lesson content: no question words and no chord tables', () => {
    for (const name of files) {
      expect(code(name), name).not.toMatch(/'Build the \d chord'|Tap \d in C|\[60, 64, 67\]/);
    }
  });
});
