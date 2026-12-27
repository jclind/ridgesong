import { afterEach, describe, expect, it, vi } from 'vitest';
import { EDIT_LIMIT, NAME_CEILING, NAME_LIMIT, charactersByHand, charactersOf, cleanName, initialOf, isNameEvent, newestName, typedName } from '../../src/core/name';
import type { NameEvent } from '../../src/core/name';

const named = (name: string, edit: number, more: Partial<NameEvent> = {}): NameEvent => ({ type: 'name', id: `id-${name}-${edit}`, day: '2026-12-26', at: 1_000, name, edit, ...more });

describe('a name on a browser with no Intl.Segmenter', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });
  /** The name's rules as such a browser loads them. */
  const withoutSegmenter = async () => {
    vi.resetModules();
    vi.stubGlobal('Intl', Object.fromEntries(Object.getOwnPropertyNames(Intl).filter((key) => key !== 'Segmenter').map((key) => [key, Reflect.get(Intl, key)])));
    return import('../../src/core/name');
  };

  it('reads every name a browser with one saved: whether a stored name counts goes by code points, which every device counts the same', async () => {
    const plain = await withoutSegmenter();
    for (const name of [`${'a'.repeat(23)}🇺🇸`, '👨‍👩‍👧‍👦'.repeat(4), `${'a'.repeat(23)}👋🏽`, `${'e\u0301'.repeat(24)}`, 'a'.repeat(40)]) {
      const entry = named(name, 1);
      expect(isNameEvent(entry), name).toBe(true);
      expect(plain.isNameEvent(entry), name).toBe(true);
      expect(plain.newestName([entry])?.name, name).toBe(name);
    }
    // And both refuse the same ones: space around the name, or more code points than the ceiling.
    for (const name of [' Sam', 'Sam ', 'a'.repeat(65), '👨‍👩‍👧‍👦'.repeat(10)]) {
      expect(isNameEvent(named(name, 1)), name).toBe(false);
      expect(plain.isNameEvent(named(name, 1)), name).toBe(false);
    }
  });

  it('keeps a character whole as it is typed, working out by hand what stays together: an accent, a flag, a family, a skin tone', async () => {
    const plain = await withoutSegmenter();
    for (const name of [`${'a'.repeat(23)}e\u0301`, `${'a'.repeat(23)}🇺🇸`, `${'a'.repeat(23)}👨‍👩‍👧‍👦`, `${'a'.repeat(23)}👋🏽`, `${'a'.repeat(23)}🏴󠁧󠁢󠁳󠁣󠁴󠁿`]) {
      expect(plain.typedName(name), name).toBe(name);
      expect(plain.cleanName(`a${name}`), name).toBe('a'.repeat(24));
    }
    expect(plain.initialOf('e\u0301lodie')).toBe('E\u0301');
    expect(plain.initialOf('🇺🇸 Sam')).toBe('🇺🇸');
  });

  it('counts by hand as the browser counts, for the characters a name is likely to hold', () => {
    for (const text of ['Sam', 'e\u0301lodie', '🇺🇸🇫🇷 two flags', '👨‍👩‍👧‍👦 and 👋🏽', '🏴󠁧󠁢󠁳󠁣󠁴󠁿x', '山田 太郎', 'عبدالرحمن', '1️⃣ one']) expect(charactersByHand(text), text).toEqual(charactersOf(text));
  });
});

describe('a name as it is kept', () => {
  it('is trimmed, and is any script', () => {
    expect(cleanName('  Sam \n')).toBe('Sam');
    expect(cleanName('Αλεξάνδρα')).toBe('Αλεξάνδρα');
    expect(cleanName('山田 太郎')).toBe('山田 太郎');
    expect(cleanName('   ')).toBe('');
  });

  it(`is cut to ${NAME_LIMIT} characters, counted so that none is cut in half, and trimmed again where the cut leaves a space`, () => {
    expect(NAME_LIMIT).toBe(24);
    expect(cleanName('a'.repeat(25))).toBe('a'.repeat(24));
    // Each of these is two units of text and one character.
    const long = '𝄞'.repeat(25);
    expect(Array.from(cleanName(long))).toHaveLength(24);
    expect(cleanName(long)).toBe('𝄞'.repeat(24));
    expect(cleanName(`${'a'.repeat(23)} b`)).toBe('a'.repeat(23));
  });

  it('counts a character as a reader does, so a flag, a family, a skin tone, or a letter with its accent is one, and none is cut in half', () => {
    // Twenty-three letters and a flag are twenty-four characters, and twenty-five code points.
    const flag = `${'a'.repeat(23)}🇺🇸`;
    expect(cleanName(flag)).toBe(flag);
    expect(typedName(flag)).toBe(flag);
    // One more letter in front, and the flag is the twenty-fifth: it goes whole, with neither half left behind.
    expect(cleanName(`a${flag}`)).toBe('a'.repeat(24));
    const family = `${'a'.repeat(22)}👨‍👩‍👧‍👦`;
    expect(cleanName(family)).toBe(family);
    expect(cleanName(`aa${family}`).endsWith('\u200D')).toBe(false);
    expect(cleanName(`aa${family}`)).toBe('a'.repeat(24));
    const wave = `${'a'.repeat(23)}👋🏽`;
    expect(cleanName(wave)).toBe(wave);
    // A letter and its accent written as two code points stay together, in the name and at its end.
    expect(cleanName(`${'a'.repeat(23)}e\u0301x`)).toBe(`${'a'.repeat(23)}e\u0301`);
    expect(isNameEvent(named(flag, 1))).toBe(true);
  });

  it('holds at most 64 code points, however few characters a reader counts, and still cuts none in half', () => {
    expect(NAME_CEILING).toBe(64);
    // Each family is seven code points: nine are sixty-three, and a tenth would pass the ceiling.
    const families = '👨‍👩‍👧‍👦'.repeat(12);
    expect(cleanName(families)).toBe('👨‍👩‍👧‍👦'.repeat(9));
    expect(typedName(families)).toBe('👨‍👩‍👧‍👦'.repeat(9));
    expect(Array.from(cleanName(families)).length).toBeLessThanOrEqual(NAME_CEILING);
    expect(isNameEvent(named(families, 1))).toBe(false);
  });

  it('is cut whole from a paste of any length: the field has no limit of its own to cut a flag in half first', () => {
    // Ten flags of Scotland are ten characters and seventy code points. Nine fit under the ceiling.
    const pasted = '🏴󠁧󠁢󠁳󠁣󠁴󠁿'.repeat(10);
    expect(typedName(pasted)).toBe('🏴󠁧󠁢󠁳󠁣󠁴󠁿'.repeat(9));
    expect(typedName(pasted)).toBe(cleanName(pasted));
  });

  it('is cut the same way as it is typed, with its spaces left for the learner to finish', () => {
    expect(typedName('Sam ')).toBe('Sam ');
    expect(typedName('  Sam')).toBe('  Sam');
    expect(typedName('W'.repeat(60))).toBe('W'.repeat(24));
    expect(typedName('𝄞'.repeat(30))).toBe('𝄞'.repeat(24));
    // What the field may hold is never more than the name it becomes could be.
    expect(Array.from(cleanName(typedName(` ${'a'.repeat(30)}`))).length).toBeLessThanOrEqual(NAME_LIMIT);
  });

  it('is nothing when it is no text', () => {
    for (const odd of [null, undefined, 5, {}, ['Sam']]) expect(cleanName(odd)).toBe('');
  });

  it('has a first letter, in capitals, whatever the script', () => {
    expect(initialOf('sam')).toBe('S');
    expect(initialOf('  émile')).toBe('É');
    expect(initialOf('𝄞 clef')).toBe('𝄞');
    expect(initialOf('山田')).toBe('山');
    expect(initialOf('')).toBe('');
    // The first character as a reader counts it: a letter keeps its accent, and a flag or a singer is whole.
    expect(initialOf('e\u0301lodie')).toBe('E\u0301');
    expect(initialOf('🇺🇸 Sam')).toBe('🇺🇸');
    expect(initialOf('👩‍🎤 Sam')).toBe('👩‍🎤');
  });
});

describe('a stored entry that is a name', () => {
  it('is one laid out as a name, and an empty name is one: it takes the name away', () => {
    expect(isNameEvent(named('Sam', 1))).toBe(true);
    expect(isNameEvent(named('', 2))).toBe(true);
    expect(isNameEvent(named('a'.repeat(NAME_LIMIT), EDIT_LIMIT))).toBe(true);
  });

  it('is not one with a name too long, with space around it, or that is no text', () => {
    for (const name of ['a'.repeat(65), ' Sam', 'Sam ', 5, null, undefined, ['Sam'], { name: 'Sam' }]) expect(isNameEvent({ ...named('x', 1), name }), JSON.stringify(name)).toBe(false);
  });

  it('is not one with an edit that is no count, a day or a time no clock gives, no ID, or another type', () => {
    for (const edit of [0, -1, 1.5, EDIT_LIMIT + 1, Number.MAX_SAFE_INTEGER, Infinity, NaN, '2', null, undefined]) expect(isNameEvent({ ...named('Sam', 1), edit }), String(edit)).toBe(false);
    for (const day of ['0100-01-01', '9999-12-31', '2026-13-01', 'today', 20261226, undefined]) expect(isNameEvent({ ...named('Sam', 1), day }), String(day)).toBe(false);
    for (const at of [9e15, -9e15, NaN, '1000', undefined]) expect(isNameEvent({ ...named('Sam', 1), at }), String(at)).toBe(false);
    expect(isNameEvent({ ...named('Sam', 1), id: '' })).toBe(false);
    expect(isNameEvent({ ...named('Sam', 1), type: 'answer' })).toBe(false);
    for (const odd of [null, undefined, 'name', 5, []]) expect(isNameEvent(odd)).toBe(false);
  });
});

describe('the name that stands', () => {
  it('is none in a log with no name', () => {
    expect(newestName([])).toBeNull();
    expect(newestName([{ id: 'a', type: 'answer' }, { id: 'b', type: 'name', name: ' not laid out ' }])).toBeNull();
  });

  it('is the highest edit, whatever the clocks said and whatever order the entries are in', () => {
    const [first, second] = [named('Sam', 1, { at: 9_000, day: '2026-12-30' }), named('Samantha', 2, { at: 1_000, day: '2026-12-01' })];
    expect(newestName([first, second])?.name).toBe('Samantha');
    expect(newestName([second, first])?.name).toBe('Samantha');
  });

  it('is, of two edits made apart with the same count, the later by day, then by clock, then by ID, the same on every device', () => {
    const here = named('Sam', 2, { id: 'a', at: 5_000 });
    for (const [there, wins] of [
      [named('Sami', 2, { id: 'b', at: 4_000, day: '2026-12-27' }), 'Sami'],
      [named('Sami', 2, { id: 'b', at: 6_000 }), 'Sami'],
      [named('Sami', 2, { id: 'b', at: 4_000 }), 'Sam'],
      [named('Sami', 2, { id: 'b', at: 5_000 }), 'Sami'],
    ] as const) {
      expect(newestName([here, there])?.name).toBe(wins);
      expect(newestName([there, here])?.name).toBe(wins);
    }
  });

  it('can be an empty one, which is a name taken away', () => {
    expect(newestName([named('Sam', 1), named('', 2)])?.name).toBe('');
  });

  it('passes over entries that are not laid out as a name, however high they count', () => {
    expect(newestName([named('Sam', 1), { ...named('a'.repeat(65), 9) }, { ...named('Eve', 1), edit: Number.MAX_SAFE_INTEGER }])?.name).toBe('Sam');
  });
});
