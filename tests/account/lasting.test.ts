import { describe, expect, it } from 'vitest';
import { LASTING_DAYS, lastingOf, troubleFrom, troubled } from '../../src/account/lasting';

describe('a save to the account that keeps going wrong', () => {
  it('is said on the third day it went wrong, and not before', () => {
    expect(LASTING_DAYS).toBe(3);
    let kept = troubled(null, 'alice', 'refused', '2026-12-01');
    expect(lastingOf(kept, 'alice')).toBeNull();
    kept = troubled(kept, 'alice', 'refused', '2026-12-02');
    expect(lastingOf(kept, 'alice')).toBeNull();
    kept = troubled(kept, 'alice', 'failed', '2026-12-05');
    expect(lastingOf(kept, 'alice')).toEqual({ kind: 'failed', days: 3 });
  });

  it('counts a day once, however often it went wrong that day', () => {
    let kept = troubled(null, 'alice', 'refused', '2026-12-01');
    for (let again = 0; again < 5; again++) kept = troubled(kept, 'alice', 'refused', '2026-12-01');
    expect(kept.days).toEqual(['2026-12-01']);
  });

  it("starts again for another account, and says nothing of one account's days to another", () => {
    let kept = troubled(null, 'alice', 'refused', '2026-12-01');
    kept = troubled(kept, 'alice', 'refused', '2026-12-02');
    kept = troubled(kept, 'alice', 'refused', '2026-12-03');
    expect(lastingOf(kept, 'bob')).toBeNull();
    expect(troubled(kept, 'bob', 'failed', '2026-12-04')).toEqual({ account: 'bob', kind: 'failed', days: ['2026-12-04'] });
  });

  it('keeps no more days than it takes to say so', () => {
    let kept = troubled(null, 'alice', 'refused', '2026-12-01');
    for (const day of ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']) kept = troubled(kept, 'alice', 'refused', day);
    expect(kept.days).toEqual(['2026-12-03', '2026-12-04', '2026-12-05']);
    expect(lastingOf(kept, 'alice')).toEqual({ kind: 'refused', days: 3 });
  });

  it('reads what it kept, and takes anything else for nothing kept', () => {
    const kept = troubled(null, 'alice', 'failed', '2026-12-01');
    expect(troubleFrom(JSON.stringify(kept))).toEqual(kept);
    for (const text of [null, '', 'x', '[]', '{}', '{"account":"a","kind":"offline","days":[]}', '{"account":"a","kind":"failed","days":[1]}']) expect(troubleFrom(text), String(text)).toBeNull();
  });
});
