import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importsIn } from '../support/imports';
import { TUNES } from '../../src/engine';

function files(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

const imports = (path: string) => importsIn(readFileSync(path, 'utf8'));

describe('who imports what', () => {
  it('the check reads an import however it is written', () => {
    const code = [
      "import { a } from './a';",
      'import type { B } from "../core/b";',
      "import './side';",
      "const c = await import('../store/c');",
      'const d = require("../progress/d");',
      'const e = await import(`./e`);',
      '// Words in a comment, such as from `pool`, are not imports.',
    ].join('\n');
    expect(importsIn(code).sort()).toEqual(['../core/b', '../progress/d', '../store/c', './a', './e', './side']);
  });

  it('the engine takes days, question IDs, and event types from core, and nothing else from outside itself', () => {
    const allowed = ['../core/day', '../core/question-id', '../core/events'];
    for (const path of files('src/engine').filter((name) => name.endsWith('.ts'))) {
      for (const from of imports(path)) expect(from.startsWith('./') || allowed.includes(from), `${path} imports ${from}`).toBe(true);
    }
  });

  it('the engine reads no clock, no storage, and no page', () => {
    for (const path of files('src/engine').filter((name) => name.endsWith('.ts'))) {
      const code = readFileSync(path, 'utf8');
      for (const banned of ['Date.now', 'new Date(', 'localStorage', 'document.', 'window.', 'Math.random']) expect(code.includes(banned), `${path} uses ${banned}`).toBe(false);
    }
  });

  it('course data imports only the engine', () => {
    for (const path of files('src/courses').filter((name) => name.endsWith('.ts'))) {
      for (const from of imports(path)) expect(from.startsWith('./') || /^(\.\.\/)+engine\//.test(from), `${path} imports ${from}`).toBe(true);
    }
  });
});

describe('no arrangement in the repo', () => {
  it('a tune is one melody line and one chord number per change, with nothing voiced', () => {
    for (const tune of Object.values(TUNES)) {
      // Where its lines of words start is not a note, and a second set of chords is chord numbers too.
      expect(Object.keys(tune).filter((key) => key !== 'lines' && key !== 'second').sort()).toEqual(['chords', 'stops', 'title']);
      for (const at of ('lines' in tune ? tune.lines : [])) expect(Number.isInteger(at) && at >= 0 && at < tune.stops.length).toBe(true);
      for (const stop of tune.stops) {
        expect(Object.keys(stop).sort()).toEqual(['beats', 'position', 'syllable']);
        expect(Number.isInteger(stop.position)).toBe(true);
      }
      const second = 'second' in tune ? tune.second : [];
      for (const change of [...tune.chords, ...second]) {
        expect(Object.keys(change).sort()).toEqual(['beat', 'chord']);
        expect(['1', '4', '5', '6m']).toContain(change.chord);
      }
      // "Amazing Grace" keeps one chord a bar at most, in bars of three.
      if (tune === TUNES['amazing-grace']) tune.chords.forEach((change, index) => expect(change.beat - (tune.chords[index - 1]?.beat ?? -3)).toBeGreaterThanOrEqual(3));
      // One chord a beat at most, and each a change from the one before: a chord struck again is how a card plays it, and is not here.
      for (const set of [tune.chords, second]) {
        set.forEach((change, index) => {
          expect(change.beat - (set[index - 1]?.beat ?? -1)).toBeGreaterThanOrEqual(1);
          expect(change.chord).not.toBe(set[index - 1]?.chord);
        });
      }
    }
  });

  it('no source file carries the transcribed note table by name', () => {
    const needle = ['play', 'Sheet'].join('');
    for (const path of [...files('src'), ...files('public')]) {
      if (/\.(ts|js|json|css|html|md)$/.test(path)) expect(readFileSync(path, 'utf8').includes(needle), path).toBe(false);
    }
  });
});
