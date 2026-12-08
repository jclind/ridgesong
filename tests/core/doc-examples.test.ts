import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '../..');
const core = path.join(root, 'src/core');
const page = readFileSync(path.join(core, 'CONTRACTS.md'), 'utf8');
const blocks = [...page.matchAll(/^```ts\n([\s\S]*?)^```$/gm)].map((match) => match[1] ?? '');

// The scratch projects sit under node_modules so the type packages resolve and git, ESLint, and Vitest all ignore them.
const scratch = path.join(root, 'node_modules/.cache', `doc-examples-${process.pid}`);

/** Type checks each text as its own module, as if it sat in src/core, with the repo's compiler settings. */
function compile(name: string, sources: readonly string[]): Promise<{ code: number; output: string }> {
  const dir = path.join(scratch, name);
  mkdirSync(dir, { recursive: true });
  sources.forEach((source, index) => {
    const text = source.replace(/from '\.\/([^']+)'/g, (_, file: string) => `from '${path.join(core, file)}'`);
    writeFileSync(path.join(dir, `example-${index + 1}.ts`), text);
  });
  writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({ extends: path.join(root, 'tsconfig.json'), include: ['*.ts'] }));
  const tsc = path.join(root, 'node_modules/typescript/bin/tsc');
  return new Promise((resolve) => {
    execFile(process.execPath, [tsc, '-p', dir, '--pretty', 'false'], (error, stdout, stderr) => {
      resolve({ code: error ? Number(error.code ?? 1) : 0, output: stdout + stderr });
    });
  });
}

describe('the examples in CONTRACTS.md', () => {
  afterAll(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  it('are found: one for days, events, the backend, a controller, and a screen asking for sound', () => {
    expect(blocks).toHaveLength(5);
    expect(blocks.join('\n')).toMatch(/ctx\.sound\.cues\.fill\(/);
    expect(blocks.join('\n')).toMatch(/dayOf\(/);
    expect(blocks.join('\n')).toMatch(/store\.record\(/);
    expect(blocks.join('\n')).toMatch(/StorageBackend/);
    expect(blocks.join('\n')).toMatch(/export const mount: Mount</);
  });

  it('compile against the types with the repo\'s own settings', async () => {
    const { code, output } = await compile('good', blocks);
    expect(output).toBe('');
    expect(code).toBe(0);
  }, 60_000);

  it('would fail if an example broke a contract', async () => {
    const broken = [
      "import type { Mount } from './controller';\nexport const mount: Mount = (el) => { el.replaceChildren(); };\n",
      "import type { Store } from './storage';\nexport const f = (store: Store) => store.record('theory', { type: 'answer', day: '2026-12-07' });\n",
    ];
    const { code, output } = await compile('broken', broken);
    expect(code).not.toBe(0);
    expect(output).toMatch(/example-1\.ts.*error TS2322/);
    expect(output).toMatch(/example-2\.ts.*error TS/);
  }, 60_000);
});
