/**
 * The model of sync on many seeds: `npm run stress:sync`.
 *
 *   npm run stress:sync                       10,000 seeds from 0
 *   npm run stress:sync -- --seeds 50000 --from 100000 --jobs 4
 *   npm run stress:sync -- --seed 1234        one seed, shrunk, with every step printed
 *   npm run stress:sync -- --script file.json one script, as a failure printed it
 *
 * Each job is a Vitest process that plays its share of the seeds through
 * `tests/sync/stress.ts`. A seed that breaks a rule is printed with the rule's name. The
 * first seed to break each rule is shrunk to the fewest steps that still break it and
 * printed whole, with every step, so it can be read and played again. It exits 1 if any
 * seed broke a rule. `tests/sync/README.md` says what the model covers.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const flag = (name) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? undefined : args[at + 1];
};
const one = flag('seed');
const file = flag('script');
const seeds = one !== undefined || file !== undefined ? 1 : Number(flag('seeds') ?? 10_000);
const from = Number(one ?? flag('from') ?? 0);
// Half the cores at most: other work is going on beside this.
const jobs = Math.max(1, Math.min(Number(flag('jobs') ?? Math.floor(availableParallelism() / 2)), Math.ceil(seeds / 200)));
/** How many seeds one process plays before it writes down what it found. */
const SHARE = 500;

const root = path.resolve(import.meta.dirname, '..');
const out = mkdtempSync(path.join(tmpdir(), 'ridgesong-stress-'));
process.on('exit', () => rmSync(out, { recursive: true, force: true }));

/** Plays one share in a process of its own, and resolves to what it wrote. */
const playShare = (asked, name) =>
  new Promise((resolve, reject) => {
    const written = path.join(out, `${name}.json`);
    const child = spawn(process.execPath, [path.join(root, 'node_modules', 'vitest', 'vitest.mjs'), 'run', '--config', 'vitest.stress.config.ts', '--silent=false'], {
      cwd: root,
      env: { ...process.env, SYNC_STRESS: JSON.stringify({ ...asked, out: written }) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let said = '';
    child.stdout.on('data', (text) => (said += text));
    child.stderr.on('data', (text) => (said += text));
    child.on('close', () => {
      try {
        resolve(JSON.parse(readFileSync(written, 'utf8')));
      } catch {
        reject(new Error(`A share of the seeds wrote nothing:\n${said}`));
      }
    });
  });

const shares = [];
if (file !== undefined) shares.push({ script: JSON.parse(readFileSync(file, 'utf8')), trace: true });
else if (one !== undefined) shares.push({ from, count: 1, trace: true });
else for (let first = from; first < from + seeds; first += SHARE) shares.push({ from: first, count: Math.min(SHARE, from + seeds - first) });

const started = Date.now();
const stats = {};
const broken = [];
let played = 0;
let next = 0;
const work = async () => {
  while (next < shares.length) {
    const index = next++;
    const result = await playShare(shares[index], `share-${index}`);
    played += result.played;
    for (const [name, value] of Object.entries(result.stats)) stats[name] = name.startsWith('most') ? Math.max(stats[name] ?? 0, value) : (stats[name] ?? 0) + value;
    broken.push(...result.broken);
    if (shares.length > 1) process.stdout.write(`\r${played} of ${seeds} seeds, ${broken.length} broke a rule`);
  }
};
await Promise.all(Array.from({ length: jobs }, work));
if (shares.length > 1) process.stdout.write('\n');

const rules = new Map();
for (const found of broken) rules.set(found.code, [...(rules.get(found.code) ?? []), found]);
for (const [code, list] of rules) {
  list.sort((a, b) => a.steps - b.steps || a.seed - b.seed);
  console.log(`\n${code}: ${list.length} seeds, the first few: ${list.slice(0, 12).map(({ seed }) => seed).join(' ')}`);
  const whole = list.find(({ text }) => text);
  if (whole) console.log(`${whole.message}\n${whole.text}`);
}
if (flag('stats') !== undefined || args.includes('--stats')) {
  console.log('\nWhat happened, over every seed:');
  for (const name of Object.keys(stats).sort()) console.log(`  ${name}: ${Math.round(stats[name] * 100) / 100}`);
}
console.log(`\n${played} seeds in ${Math.round((Date.now() - started) / 1000)} s on ${jobs} jobs: ${broken.length === 0 ? 'every rule held' : `${broken.length} broke a rule`}`);
process.exit(broken.length === 0 ? 0 : 1);
