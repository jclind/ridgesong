/** What the review page says and how its stack is laid out. */
import { describe, expect, it } from 'vitest';
import type { Ask } from '../../src/lesson/asks';
import { cardTexts, countTimes, reviewHTML, reviewSaid, stackSpread } from '../../src/lesson/review';

const keys = (text: string): Ask => ({ form: 'keys', id: null, text, steps: [] });
const shown = (text: string, notes: number[]): Ask => ({ form: 'shown', id: null, text, shown: notes, choices: [], answer: '', right: '', wrong: '' });
const heard = (text: string, notes: number[]): Ask => ({ form: 'listen', id: null, text, what: 'chord', cadence: [], cadenceLabels: [], target: notes, choices: [], answer: '', right: '', wrong: '' });

describe('the cards', () => {
  it('say what was missed, what was shown when two read the same, and never the notes of one heard', () => {
    expect(cardTexts([shown('Which chord is this?', [62, 67, 71]), keys('Tap 6 in C'), heard('Which number is this note?', [64])]).map((card) => card.more)).toEqual([null, null, null]);
    expect(cardTexts([shown('Which chord is this?', [62, 67, 71]), keys('Tap 6 in C'), heard('Which chord is this?', [65, 69, 72])])).toEqual([
      { text: 'Which chord is this?', more: 'D, G, B' },
      { text: 'Tap 6 in C', more: null },
      { text: 'Which chord is this?', more: null },
    ]);
  });

  it('say which chord of a chart was asked about, or which chart was moved, when two read the same', () => {
    const chart = (bars: string[], asked?: number): Ask => ({ form: 'chart', id: null, key: 'G', text: asked === undefined ? 'Move this chart to C' : 'Which number is this chord?', bars, chords: [], numbers: [], ...(asked === undefined ? { into: 'C' } : { asked }), choices: [], answer: [], right: '', wrong: '' });
    expect(cardTexts([chart(['G', 'C', 'D', 'G'], 1)]).map((card) => card.more)).toEqual(['Key of G']);
    expect(cardTexts([chart(['G', 'C', 'D', 'G'], 1), chart(['G', 'C', 'D', 'G'], 2), chart(['G', 'Em', 'C', 'D']), chart(['G', 'D', 'C', 'G'])]).map((card) => card.more)).toEqual(['Key of G: C', 'Key of G: D', 'Key of G: G Em C D', 'Key of G: G D C G']);
  });

  it('say which phrase was asked about when two questions about home read the same', () => {
    const home = (numbers: string[]): Ask => ({ form: 'home', id: null, key: 'C', text: 'Which ending sounds like home?', chords: [], numbers, endings: [], choices: [], answer: '1', right: '', wrong: '' });
    expect(cardTexts([home(['1', '4', '5'])]).map((card) => card.more)).toEqual(['Key of C']);
    expect(cardTexts([home(['1', '4', '5']), home(['6m', '5', '4'])]).map((card) => card.more)).toEqual(['Key of C: 1 4 5', 'Key of C: 6m 5 4']);
  });

  it('mark a question answered by ear with the ear, and any other with the keys', () => {
    const home: Ask = { form: 'home', id: null, key: 'C', text: 'Which ending sounds like home?', chords: [], numbers: [], endings: [], choices: [], answer: '1', right: '', wrong: '' };
    const tune: Ask = { form: 'tune', id: null, key: 'C', text: 'Which chord is under "cross"?', title: 'Hot Cross Buns', tune: { notes: [], beat: 0.4 }, words: [], stop: 0, target: [], choices: [], answer: '5', right: '', wrong: '' };
    const mark = (ask: Ask) => /<span class="dot60b"><svg[^>]*>(.*?)<\/svg>/.exec(reviewHTML([ask], false, (text) => text))?.[1];
    const [ear, keysMark] = [mark(heard('Which chord is this?', [60])), mark(keys('Tap 6 in C'))];
    expect(ear).not.toBe(keysMark);
    expect([mark(home), mark(tune)]).toEqual([ear, ear]);
    expect(mark(shown('Which chord is this?', [60]))).toBe(keysMark);
  });

  it('say the key, so the same words in two keys read apart', () => {
    const inKey = (ask: Ask, key: string): Ask => ({ ...ask, key });
    expect(cardTexts([inKey(keys('Tap the 6'), 'G'), inKey(keys('Tap the 6'), 'A minor'), inKey(shown('Which chord is this?', [62]), 'C'), inKey(shown('Which chord is this?', [64]), 'C')]).map((card) => card.more)).toEqual(['Key of G', 'Key of A minor', 'Key of C: D', 'Key of C: E']);
  });

  it('say both keys of a question in two', () => {
    const step = { want: [], label: '5', key: 'C', right: '', wrong: '' };
    expect(cardTexts([{ form: 'keys', id: null, text: 'Build the 5 in both keys', key: 'C', steps: [step, { ...step, key: 'G' }] }])[0]?.more).toBe('Keys of C and G');
  });

  it('are one for each miss, with only the first one\'s words drawn, and nothing that can be pressed but Continue', () => {
    for (const n of [1, 2, 4, 10]) {
      const html = reviewHTML(Array.from({ length: n }, (_, k) => keys(`Tap ${k + 1}`)), true, (text) => text);
      expect(html.match(/<li /g)).toHaveLength(n);
      expect(html.match(/under60b/g) ?? []).toHaveLength(n - 1);
      expect(html.match(/<button|<a |role="button"|tabindex="0"/g)).toEqual(['<button']);
    }
  });

  it('escape their words', () => {
    expect(reviewHTML([keys('<b>')], false, (text) => text.replace('<', '&lt;'))).toContain('&lt;b>');
  });

  it('wait to land only when they are counted', () => {
    expect(reviewHTML([keys('a')], true, (text) => text)).toContain('wait60b');
    expect(reviewHTML([keys('a')], false, (text) => text)).not.toContain('wait60b');
  });
});

describe('the stack', () => {
  it('sits as the design drew it up to five cards, and closes up past that so it never outgrows the page', () => {
    expect(stackSpread(4)).toEqual({ drop: 9, shrink: 0.06 });
    for (let n = 1; n <= 24; n++) {
      const { drop, shrink } = stackSpread(n);
      expect(drop * (n - 1)).toBeLessThanOrEqual(45.001);
      expect(shrink * (n - 1)).toBeLessThanOrEqual(0.2401);
    }
  });

  it('is counted a card at a time, 300 ms apart, and inside 2 seconds however many there are', () => {
    expect(countTimes(4).lands).toEqual([420, 720, 1020, 1320]);
    expect(countTimes(1)).toEqual({ lands: [420], over: 820 });
    for (let n = 1; n <= 24; n++) expect(countTimes(n).over).toBeLessThanOrEqual(2020);
  });
});

describe('what a screen reader hears', () => {
  it('names the page and how many come back', () => {
    expect(reviewSaid(1)).toBe('Review mistakes. One missed question comes back.');
    expect(reviewSaid(4)).toBe('Review mistakes. 4 missed questions come back.');
  });
});
