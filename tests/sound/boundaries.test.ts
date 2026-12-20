import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importsIn } from '../support/imports';

const folder = join('src', 'sound');
const files = readdirSync(folder).filter((name) => name.endsWith('.ts'));
const read = (name: string) => readFileSync(join(folder, name), 'utf8');

describe('the sound folder', () => {
  it('holds the files this test knows', () => {
    expect(files.sort()).toEqual(['cues.ts', 'engine.ts', 'page.ts', 'player.ts', 'voices.ts', 'web.ts']);
  });

  it('imports only the core and itself', () => {
    for (const name of files) {
      for (const from of importsIn(read(name))) expect(from.startsWith('./') || from.startsWith('../core/'), `${name} imports ${from}`).toBe(true);
    }
  });

  it('keeps the browser out of the voices, the cues, and the two engines, so their rules run in a test', () => {
    // The page, its clock, its timers, and its randomness come in through SoundEnv and the rig.
    const banned = ['window', 'document', 'navigator', 'performance.', 'setTimeout', 'setInterval', 'Date.now', 'new Date', 'Math.random', 'localStorage', 'fetch('];
    for (const name of ['voices.ts', 'cues.ts', 'engine.ts', 'player.ts']) {
      const code = read(name)
        .split('\n')
        .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
        .join('\n');
      for (const word of banned) expect(code.includes(word), `${name} uses ${word}`).toBe(false);
    }
  });

  it('makes an audio context in one place', () => {
    for (const name of files.filter((file) => file !== 'web.ts')) expect(read(name), name).not.toMatch(/new\s+\(?[\w.]*AudioContext|webkitAudioContext/);
  });

  it('is reached by screens through ctx.sound alone: nothing in the app imports it but the entry and the dev folder', () => {
    const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(dir, entry.name)) : entry.name.endsWith('.ts') ? [join(dir, entry.name)] : []));
    const others = walk('src').filter((path) => !path.startsWith(folder) && !path.startsWith(join('src', 'dev')) && path !== join('src', 'main.ts'));
    expect(others.length).toBeGreaterThan(20);
    for (const path of others) {
      for (const from of importsIn(readFileSync(path, 'utf8'))) expect(/(^|\/)sound(\/|$)/.test(from), `${path} imports ${from}`).toBe(false);
    }
  });
});
