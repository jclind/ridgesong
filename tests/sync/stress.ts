/**
 * The model on a run of seeds, for `npm run stress:sync`, which starts this in a few
 * processes and hands each its seeds in `SYNC_STRESS`. It writes what it found as one line
 * of JSON to the file named there, and breaks no test itself: the tool reads the lines.
 */
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { describe, play, scriptOf, shrink } from '../support/sync-world';
import type { Script } from '../support/sync-world';

interface Asked {
  /** The first seed and how many, or one script to play again. */
  readonly from?: number;
  readonly count?: number;
  readonly script?: Script;
  /** Print every step of each script that breaks a rule. */
  readonly trace?: boolean;
  /** Where the findings go. */
  readonly out: string;
}

it('plays the seeds it was handed', async () => {
  const asked = JSON.parse(process.env.SYNC_STRESS ?? '{}') as Asked;
  const scripts = asked.script ? [asked.script] : Array.from({ length: asked.count ?? 0 }, (_, index) => scriptOf((asked.from ?? 0) + index));
  const stats: Record<string, number> = {};
  const broken: { seed: number; code: string; message: string; steps: number; text?: string }[] = [];
  /** The first script to break each rule is shrunk and written out whole. The rest are counted. */
  const shown = new Set<string>();
  for (const script of scripts) {
    const outcome = await play(script);
    for (const [name, value] of Object.entries(outcome.stats)) stats[name] = name.startsWith('most') ? Math.max(stats[name] ?? 0, value) : (stats[name] ?? 0) + value;
    if (outcome.ok) continue;
    const code = outcome.code ?? '';
    if (shown.has(code) && !asked.trace) {
      broken.push({ seed: script.seed, code, message: outcome.message ?? '', steps: script.ops.length });
      continue;
    }
    shown.add(code);
    const small = await shrink(script, code);
    const again = await play(small, { trace: true });
    broken.push({ seed: script.seed, code, message: again.message ?? '', steps: small.ops.length, text: `${describe(small)}\n${again.trace.join('\n')}` });
  }
  writeFileSync(asked.out, JSON.stringify({ played: scripts.length, stats, broken }));
});
