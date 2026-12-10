import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { importsIn } from '../support/imports';

/** Every `.ts` file under a folder, at any depth. */
function sources(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) return sources(path);
    return name.endsWith('.ts') ? [path] : [];
  });
}

describe('the dev folder', () => {
  const app = sources('src').filter((path) => !path.startsWith(join('src', 'dev')));

  it('is imported by the app\'s entry and by nothing else in the app', () => {
    expect(app.length).toBeGreaterThan(20);
    for (const path of app.filter((name) => name !== join('src', 'main.ts'))) {
      for (const from of importsIn(readFileSync(path, 'utf8'))) expect(/(^|\/)dev(\/|$)/.test(from), `${path} imports ${from}`).toBe(false);
    }
  });

  it('is loaded by the entry only on demand, inside the check for a build that is not production', () => {
    const main = readFileSync(join('src', 'main.ts'), 'utf8');
    // No static import of it: a static import would put it in every build.
    expect(main).not.toMatch(/^import[^(\n]*['"]\.\/dev\//m);
    const guard = main.indexOf("if (import.meta.env.MODE !== 'production' && import.meta.env.MODE !== 'preview') {");
    const end = main.indexOf('\n}', guard);
    expect(guard).toBeGreaterThan(-1);
    // The ways into the checkpoint are the one part a deploy preview holds, and it runs them only on a preview's address.
    const preview = main.indexOf("if (import.meta.env.MODE === 'preview' && onPreview) {");
    const previewEnd = main.indexOf('\n}', preview);
    expect(main).toContain("const onPreview = /^deploy-preview-\\d+--/.test(window.location.hostname);");
    const way = main.indexOf("import('./dev/preview')");
    expect(way).toBeGreaterThan(preview);
    expect(way).toBeLessThan(previewEnd);
    // The hook, the sound door, the shared parts' page, the lesson's samples, and the haptics log, and every mention of the folder, sit inside that check.
    const mentions = [...main.matchAll(/\.\/dev\/(?!preview')/g)].map((match) => match.index);
    expect(mentions).toHaveLength(6);
    for (const at of mentions) {
      expect(at).toBeGreaterThan(guard);
      expect(at).toBeLessThan(end);
    }
    expect(main).toContain("import('./dev/hook')");
    expect(main).toContain("import('./dev/sound')");
    expect(main).toContain("import('./dev/parts')");
    expect(main).toContain("import('./dev/lesson-sample')");
    expect(main).toContain("import('./dev/haptics')");
  });

  it("leaves section 2's stand-in to the entry, which asks for it in every build but production", () => {
    for (const path of sources('src').filter((name) => name !== join('src', 'main.ts'))) {
      const from = importsIn(readFileSync(path, 'utf8')).filter((name) => /stand-in$/.test(name));
      expect(from, path).toEqual([]);
    }
    const main = readFileSync(join('src', 'main.ts'), 'utf8');
    const guard = main.indexOf("if (import.meta.env.MODE !== 'production') {");
    const asks = [...main.matchAll(/stand-in'/g)].map((match) => match.index);
    expect(guard).toBeGreaterThan(-1);
    expect(asks).toHaveLength(1);
    expect(asks[0]).toBeGreaterThan(guard);
    expect(asks[0]).toBeLessThan(main.indexOf('\n}', guard));
  });

  it('does nothing when imported: no module in it runs code at the top level', () => {
    for (const path of sources(join('src', 'dev'))) {
      const code = readFileSync(path, 'utf8');
      for (const banned of ['window.ridgesongDev =', 'localStorage.', 'sessionStorage.']) {
        const lines = code.split('\n').filter((line) => line.includes(banned) && !line.startsWith(' ') && !line.startsWith('/'));
        expect(lines, `${path} uses ${banned} at the top level`).toEqual([]);
      }
    }
  });
});
