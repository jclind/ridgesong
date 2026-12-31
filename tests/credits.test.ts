/**
 * The piano's license asks for five things wherever the samples go: the author, the title,
 * the source, the license with its link, and what was changed. `NOTICE` and the Credits
 * page both have to say all five, and say the same.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CREDITS } from '../src/credits';

const root = path.resolve(import.meta.dirname, '..');
const notice = readFileSync(path.join(root, 'NOTICE'), 'utf8').replace(/\s+/g, ' ');

describe('the credits', () => {
  it('name the author, the title, the source, the license with its link, and the changes of each work', () => {
    expect(CREDITS.map((credit) => credit.part)).toEqual(['Piano', 'Typeface', 'Music symbols']);
    for (const credit of CREDITS) {
      for (const field of [credit.title, credit.author, credit.source, credit.license, credit.licenseUrl, credit.changes]) expect(field.length, credit.part).toBeGreaterThan(4);
      expect(credit.source).toMatch(/^https:\/\//);
      // A link to a file of the app's own would open it in place of the app, which has no way back from it.
      expect(credit.licenseUrl).toMatch(/^https:\/\//);
    }
  });

  it('give the piano its full notice', () => {
    const piano = CREDITS[0];
    expect(piano).toMatchObject({
      title: 'Salamander Grand Piano V3',
      author: 'Alexander Holm',
      source: 'https://archive.org/details/SalamanderGrandPianoV3',
      license: 'Creative Commons Attribution 3.0',
      licenseUrl: 'https://creativecommons.org/licenses/by/3.0/',
    });
    expect(piano?.changes).toContain('MP3 copies made by the Tone.js project');
    expect(piano?.changes).toContain('cut to its first 6 seconds');
  });

  it('NOTICE says the same as the page, for every work', () => {
    for (const credit of CREDITS) {
      expect(notice, credit.title).toContain(credit.title.split(' ')[0]);
      expect(notice, credit.author).toContain(credit.author);
      expect(notice, credit.source).toContain(credit.source);
    }
    for (const fact of ['Salamander Grand Piano V3', 'Creative Commons Attribution 3.0', 'https://creativecommons.org/licenses/by/3.0/', 'MP3 copies made by the Tone.js project', 'first 6 seconds', 'SIL Open Font License, Version 1.1']) {
      expect(notice, fact).toContain(fact);
    }
  });

  it('cover every kind of third-party file the app ships: fonts and piano samples, and nothing else', () => {
    const kinds = new Set<string>();
    const walk = (folder: string) => {
      for (const entry of readdirSync(folder, { withFileTypes: true })) {
        if (entry.isDirectory()) walk(path.join(folder, entry.name));
        else kinds.add(path.extname(entry.name));
      }
    };
    walk(path.join(root, 'src'));
    walk(path.join(root, 'public'));
    // A new kind of file here, such as a sound pack's .wav, needs its own entry in NOTICE and on the page first.
    // The .png, .svg, and .json files are the app's own icon and its manifest, checked by name below.
    expect([...kinds].sort()).toEqual(['.css', '.json', '.md', '.mp3', '.png', '.svg', '.ts', '.txt']);
  });

  it("ships no picture but the app's own icon, which is drawn for it and needs no credit", () => {
    const pictures: string[] = [];
    const walk = (folder: string) => {
      for (const entry of readdirSync(folder, { withFileTypes: true })) {
        const full = path.join(folder, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(png|svg|jpe?g|gif|webp|avif|ico|json)$/.test(entry.name)) pictures.push(path.relative(root, full));
      }
    };
    walk(path.join(root, 'src'));
    walk(path.join(root, 'public'));
    expect(pictures.sort()).toEqual(['public/icons/apple-touch-icon.png', 'public/icons/icon-192.png', 'public/icons/icon-512.png', 'public/icons/icon-maskable-512.png', 'public/icons/icon.svg', 'public/manifest.json']);
  });
});
