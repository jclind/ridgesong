/**
 * A repeatable source of picks. The same seed gives the same lesson, so a run that is
 * reloaded partway can build its question list again from its run ID.
 */

/** A function that returns the next number from 0 up to, not including, 1. */
export type Random = () => number;

export function seededRandom(seed: string): Random {
  // xmur3 turns the text into 32 bits, and mulberry32 steps from there.
  let hash = 1779033703 ^ seed.length;
  for (let index = 0; index < seed.length; index++) {
    hash = Math.imul(hash ^ seed.charCodeAt(index), 3432918353);
    hash = (hash << 13) | (hash >>> 19);
  }
  hash = Math.imul(hash ^ (hash >>> 16), 2246822507);
  hash = Math.imul(hash ^ (hash >>> 13), 3266489909);
  let state = (hash ^ (hash >>> 16)) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let next = state;
    next = Math.imul(next ^ (next >>> 15), next | 1);
    next ^= next + Math.imul(next ^ (next >>> 7), next | 61);
    return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
  };
}

/** One item of a list that isn't empty. */
export function pick<Item>(items: readonly Item[], random: Random): Item {
  if (!items.length) throw new Error('Nothing to pick from');
  return items[Math.floor(random() * items.length)] as Item;
}

/** A shuffled copy. */
export function shuffled<Item>(items: readonly Item[], random: Random): Item[] {
  const out = [...items];
  for (let index = out.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    const held = out[index] as Item;
    out[index] = out[other] as Item;
    out[other] = held;
  }
  return out;
}
