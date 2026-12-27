import { describe, expect, it } from 'vitest';
import type { CarriedEvent } from '../../src/core/storage';
import { progressPeers } from '../../src/store/peers';
import { createStore } from '../../src/store/store';
import { fakeLocks, origin } from '../support/origin';

function pages() {
  const held = new Set<string>();
  const receivers = new Set<(data: unknown) => void>();
  const manager = {
    query: async () => ({ held: [...held].map((name) => ({ name })), pending: [] }),
    request: (name: string, work: () => Promise<void>) => { held.add(name); return work(); },
  } as unknown as Pick<LockManager, 'query' | 'request'>;
  const channel = (quiet: boolean) => ({
    postMessage: (data: unknown) => { for (const receiver of receivers) queueMicrotask(() => receiver(data)); },
    addEventListener: (_type: string, listener: (event: { data: unknown }) => void) => {
      if (!quiet) receivers.add((data) => listener({ data }));
    },
  }) as unknown as Pick<BroadcastChannel, 'postMessage' | 'addEventListener'>;
  return { open: (id: string, quiet = false) => progressPeers(manager, channel(quiet), id, 10) };
}
const now = () => Date.parse('2026-12-27T12:00:00Z');
const draft = { type: 'end', run: { kind: 'warmup', id: 'first' }, result: 'completed' } as const;

describe('confirming every live browser page before erasing', () => {
  it('includes a second page whose journal and document could not be written', async () => {
    const home = origin();
    const live = pages();
    const locks = fakeLocks();
    let reloads = 0;
    const actor = await createStore({ backend: home.tab(), peers: live.open('actor'), now, locks });
    const blocked = home.tab();
    const other = await createStore({ backend: blocked, peers: live.open('other'), now, locks, onErase: () => { reloads++; } });
    blocked.failWrites = true;
    const event = other.record('theory', draft);
    await other.settled();
    expect(actor.carried()).toEqual([]);
    const saved: CarriedEvent[] = [];
    expect(await actor.erase(async () => {
      saved.push(...actor.carried());
      expect(() => other.record('theory', draft)).toThrow('being erased');
      return true;
    })).toBe(true);
    expect(saved.map(({ event: entry }) => entry.id)).toContain(event.id);
    expect(actor.carried()).toEqual([]);
    expect(other.carried()).toEqual([]);
    expect(reloads).toBe(1);
  });

  it('refuses an erase if a live page cannot answer and thaws the device', async () => {
    const home = origin();
    const live = pages();
    const actor = await createStore({ backend: home.tab(), peers: live.open('actor'), now });
    await live.open('frozen-page', true).start(() => [], () => {});
    actor.record('theory', draft);
    let saved = false;
    await expect(actor.erase(async () => { saved = true; return true; })).rejects.toThrow('Another page');
    expect(saved).toBe(false);
    expect(actor.carried()).toHaveLength(1);
    actor.record('theory', draft);
    await actor.settled();
    expect(actor.carried()).toHaveLength(2);
  });

  it('releases peers after a failed final save without erasing their memory', async () => {
    const home = origin();
    const live = pages();
    const actor = await createStore({ backend: home.tab(), peers: live.open('actor'), now });
    const other = await createStore({ backend: home.tab(), peers: live.open('other'), now });
    other.record('theory', draft);
    expect(await actor.erase(async () => false)).toBe(false);
    other.record('theory', draft);
    await other.settled();
    expect(other.carried()).toHaveLength(2);
  });
});

it('unpauses a peer when a new visit clears a freeze left by a closed eraser', async () => {
  const home = origin();
  const live = pages();
  const driver = live.open('closed-eraser');
  await driver.start(() => [], () => {});
  const other = await createStore({ backend: home.tab(), peers: live.open('other'), now });
  const backend = home.tab();
  await backend.write('ridgesong.erase', JSON.stringify({ id: '', frozen: true }));
  await driver.collect();
  expect(() => other.record('theory', draft)).toThrow('being erased');
  await createStore({ backend, now });
  // No release message ever comes from the closed page. The recovered fence is enough.
  other.record('theory', draft);
  await other.settled();
  expect(other.carried()).toHaveLength(1);
});
