/**
 * Every question section 1's lessons can ask becomes something the lesson screen can show,
 * with its keys on the keyboard and the words for its sheet.
 */
import { describe, expect, it } from 'vitest';
import { THEORY } from '../../src/courses';
import { SECTION_1, SECTION_2, SECTION_3 } from '../../src/courses/theory';
import { STAND_IN, withStandIn } from '../support/sample-section';
import { buildLesson, createQuestion, lessonPool } from '../../src/engine';
import type { Question } from '../../src/engine';
import { askFor } from '../../src/lesson/asks';
import { HIGH, HIT, LOW, inRange, keyboard, letters, onKeyboard } from '../../src/lesson/keys';

const lessons = SECTION_1.lessons.filter((lesson) => lesson.kind === 'lesson');
const pc = (midi: number) => ((midi % 12) + 12) % 12;

describe('askFor on every question a lesson can ask', () => {
  for (const lesson of lessons) {
    it(`shows each question of "${lesson.title}"`, () => {
      const items = lessonPool(lesson).map((question: Question) => ({ question, review: false, ...(question.kind === 'feelChord' ? { choices: question.feelings } : typeof question.answer === 'string' ? { choices: [...new Set(['1', '4', '5', question.answer])] } : {}) }));
      for (const item of items) {
        const ask = askFor(item, { section: SECTION_1, course: THEORY });
        expect(ask.id).toBe(item.question.id);
        expect(ask.text).toBe(item.question.prompt);
        if (ask.form === 'keys') {
          expect(ask.steps.length).toBeGreaterThan(0);
          for (const step of ask.steps) {
            // Every key to press is on the keyboard, once each.
            for (const midi of step.want) expect(midi >= LOW && midi <= HIGH).toBe(true);
            expect(new Set(step.want.map(pc)).size).toBe(step.want.length);
            expect(step.right).not.toBe('');
            expect(step.wrong).not.toBe('');
          }
        } else if (ask.form === 'change') {
          for (const want of ask.answer) expect(ask.choices.map((choice) => choice.value)).toContain(want);
          expect(ask.shown).toHaveLength(ask.chords.length);
          expect(ask.right).not.toBe('');
        } else if (ask.form === 'chart') {
          for (const want of ask.answer) expect(ask.choices.map((choice) => choice.value)).toContain(want);
          expect(ask.right).not.toBe('');
        } else {
          expect(ask.choices.map((choice) => choice.value)).toContain(ask.answer);
          expect(ask.right).not.toBe('');
          // A wrong answer's line names the answer, or calls the 1 home. The answer's tile is marked too. How a new chord sounds has no wrong answer.
          if (ask.form !== 'feel') expect(ask.wrong.includes(ask.answer) || ask.wrong.includes('home')).toBe(true);
          if (ask.form === 'shown') for (const midi of ask.shown) expect(midi >= LOW && midi <= HIGH).toBe(true);
          if (ask.form === 'listen') {
            expect(ask.cadence.length).toBe(ask.cadenceLabels.length);
            expect(ask.target.length).toBeGreaterThan(0);
          }
        }
      }
    });
  }

  it('turns each built lesson into an ask a question, a word of the first visit\'s tune among them', () => {
    for (const lesson of lessons) {
      const built = buildLesson(SECTION_1, lesson.id, [], '2026-12-07', `seed-${lesson.id}`);
      expect(built.items.map((item) => askFor(item, { section: SECTION_1, course: THEORY }))).toHaveLength(lesson.slots.length);
    }
  });

  it('names a tile by its letter or chord', () => {
    const question = createQuestion({ kind: 'nameChord', key: 'C', chord: '6m', presentation: 'hear' });
    const ask = askFor({ question, choices: ['1', '6m'], review: false });
    expect(ask.form).toBe('listen');
    if (ask.form === 'listen') expect(ask.choices).toEqual([{ value: '1', name: 'C' }, { value: '6m', name: 'Am' }]);
  });

  it('asks a change one chord at a time, with a line for each', () => {
    const question = createQuestion({ kind: 'followChange', key: 'C', steps: ['1', '4', '5'] });
    const ask = askFor({ question, review: false });
    expect(ask.form).toBe('keys');
    if (ask.form !== 'keys') return;
    expect(ask.steps.map((step) => step.label)).toEqual(['1', '4', '5']);
    expect(ask.steps.map((step) => letters(step.want))).toEqual(['C, E, G', 'F, A, C', 'G, B, D']);
    expect(ask.steps[1]?.wrong).toBe("It's F, A, C.");
  });

  it('puts both chords of a question in two keys on the keys from their roots, as the sheet names them', () => {
    for (const degree of [1, 2, 4, 5, 6] as const) {
      const ask = askFor({ question: createQuestion({ kind: 'transposeChord', sourceKey: 'C', targetKey: 'G', degree }), review: false });
      if (ask.form !== 'keys') throw new Error('not on the keys');
      expect(ask.steps).toHaveLength(2);
      // The 1 in C is C, E, G on the keys, and not G, C, E as it is spaced to be heard.
      for (const step of ask.steps) expect(step.right, `degree ${degree}`).toBe(`In ${step.key ?? ''} the ${step.label} chord is ${letters(step.want)}.`);
    }
  });

  it('asks a tune question with its section, whose tune it is, and refuses one without', () => {
    const tunes = SECTION_1.testOnly.map(createQuestion).filter((question) => question.kind === 'tuneChord');
    expect(tunes.length).toBeGreaterThan(0);
    for (const question of tunes) {
      const item = { question, choices: ['1', '4', '5'], review: false };
      const ask = askFor(item, { section: SECTION_1 });
      expect(ask).toMatchObject({ form: 'tune', answer: question.answer, stop: question.stop, title: SECTION_1.tune.title });
      if (ask.form !== 'tune') continue;
      expect(ask.text).toContain(`"${(ask.words[ask.stop] ?? '').replace(/^-/, '')}"`);
      expect(ask.target.every((key) => key >= 60 && key <= 76)).toBe(true);
      expect(() => askFor(item)).toThrow(/No tune/);
    }
  });

  it("plays an earlier section's tune in the key the question asks in, its notes and its chords moved the same way", () => {
    const stop = 5;
    const ask = (key: 'C' | 'G') => askFor({ question: createQuestion({ kind: 'tuneChord', key, tune: 'amazing-grace', stop }), choices: ['1', '4', '5'], review: false }, { section: SECTION_2, course: THEORY });
    const [inC, inG] = [ask('C'), ask('G')];
    if (inC.form !== 'tune' || inG.form !== 'tune') throw new Error('not a tune question');
    expect(inC.tune.notes).toEqual([[67, 1], [72, 2], [76, 0.5], [72, 0.5], [76, 2], [74, 1], [72, 2], [69, 1], [67, 2]]);
    // G is a fourth below C, which is the shorter way there.
    expect(inG.tune.notes).toEqual(inC.tune.notes.map(([midi, beats]) => [midi - 5, beats]));
    expect(inG.tune.chords).toEqual(SECTION_1.card.chords.map(({ beat, notes }) => ({ beat, notes: notes.map((midi) => midi - 5) })));
    expect([inC.key, inG.key, inC.title, inG.title]).toEqual(['C', 'G', 'Amazing Grace', 'Amazing Grace']);
    expect(inG.answer).toBe(inC.answer);
  });

  it('plays a tune that is on no card from the course, and refuses one the course has no way to play', () => {
    const [extra] = THEORY.tunes ?? [];
    if (!extra) throw new Error('the course has no lesson tune');
    const question = createQuestion({ kind: 'tuneChord', key: 'G', tune: 'loch-lomond', stop: 4 });
    const item = { question, choices: ['1', '4', '5', '6m'], review: false };
    const ask = askFor(item, { section: SECTION_3, course: THEORY });
    expect(ask).toMatchObject({ form: 'tune', title: 'Loch Lomond', answer: '6m', key: 'G' });
    if (ask.form !== 'tune') return;
    expect(ask.tune.chords).toEqual(extra.chords);
    expect(ask.tune.notes).toHaveLength(21);
    expect(ask.tune.notes[0]).toEqual([62, 1]);
    expect(ask.words).toHaveLength(21);
    expect(() => askFor(item, { section: SECTION_3, course: { ...THEORY, tunes: [] } })).toThrow(/No tune/);
  });

  it('every tune question of sections 2 and 3 has its tune to play', () => {
    for (const section of [SECTION_2, SECTION_3]) {
      const specs = [...section.lessons.flatMap((lesson) => lesson.slots.flatMap((slot) => slot.pool)), ...section.testOnly].filter((spec) => spec.kind === 'tuneChord');
      expect(specs.length).toBeGreaterThan(0);
      for (const spec of specs) {
        const ask = askFor({ question: createQuestion(spec), choices: ['1', '4', '5'], review: false }, { section, course: THEORY });
        expect(ask.form).toBe('tune');
        if (ask.form === 'tune') expect(ask.tune.notes.every(([midi]) => midi >= 55 && midi <= 84)).toBe(true);
      }
    }
  });

  it('shows a chord to name from its root, as its lesson teaches it, where its three keys fit the keyboard', () => {
    const shown = (key: 'C' | 'G', chord: '1' | '4' | '5' | '6m') => {
      const ask = askFor({ question: createQuestion({ kind: 'nameChord', key, chord, presentation: 'see' }), choices: ['1', '4', '5', '6m'], review: false });
      return ask.form === 'shown' ? ask.shown : [];
    };
    // E minor is E, G, B, low to high, and not G, B, E.
    expect(shown('G', '6m')).toEqual([64, 67, 71]);
    expect(shown('C', '6m')).toEqual([69, 72, 76]);
    expect(shown('C', '1')).toEqual([60, 64, 67]);
    expect(shown('G', '5')).toEqual([62, 66, 69]);
    for (const key of ['C', 'G'] as const) for (const chord of ['1', '4', '5', '6m'] as const) expect(shown(key, chord).every((midi) => midi >= 60 && midi <= 76), `${key} ${chord}`).toBe(true);
  });

  it('draws every note of the tune under a tune question, whichever of them the section has stops on', () => {
    const picked = { ...SECTION_1, ridge: [0, 1, 2, 4, 5, 6, 7, 8] };
    for (const question of SECTION_1.testOnly.map(createQuestion).filter((one) => one.kind === 'tuneChord')) {
      const item = { question, choices: ['1', '4', '5'], review: false };
      expect(askFor(item, { section: picked })).toEqual(askFor(item, { section: SECTION_1 }));
    }
  });
});

describe('the lesson keyboard', () => {
  it('places a chord inside its range, turning over one that would run off the top', () => {
    expect(onKeyboard([0, 4, 7])).toEqual([60, 64, 67]);
    // A minor, A C E, fits as it stacks. B diminished's upper notes would not, so they drop under.
    expect(onKeyboard([9, 0, 4])).toEqual([69, 72, 76]);
    expect(onKeyboard([11, 2, 5])).toEqual([65, 71, 74]);
    expect(inRange(84)).toBe(72);
    expect(inRange(43)).toBe(67);
  });

  it('draws the hit zones the design picked: black keys reach 16 percent of a white key past themselves at the top, 6 at their foot', () => {
    expect(HIT).toEqual({ top: 0.16, bottom: 0.06 });
    const svg = keyboard({ w: 348, h: 180, gap: 3 });
    const zones = [...svg.matchAll(/<path class="hz hzb" data-m="(\d+)" fill="transparent" d="M([\d.]+) 0H([\d.]+)L([\d.]+) ([\d.]+)H([\d.]+)Z"\/>/g)];
    expect(zones.map((zone) => Number(zone[1]))).toEqual([61, 63, 66, 68, 70, 73, 75]);
    const kw = (348 - 3 * 9) / 10;
    const [, , left, right, footRight, foot, footLeft] = (zones[0] ?? []).map(Number);
    const blackLeft = kw + 1.5 - (kw * 0.62) / 2;
    expect(left).toBeCloseTo(blackLeft - kw * 0.16, 0);
    expect(right).toBeCloseTo(blackLeft + kw * 0.62 + kw * 0.16, 0);
    expect(footLeft).toBeCloseTo(blackLeft - kw * 0.06, 0);
    expect(footRight).toBeCloseTo(blackLeft + kw * 0.62 + kw * 0.06, 0);
    expect(foot).toBeCloseTo(180 * 0.6, 0);
    // Ten white zones under them, edge to edge.
    expect([...svg.matchAll(/<path class="hz" data-m=/g)]).toHaveLength(10);
  });

  it('lets each key take focus only when asked, and names it for a screen reader', () => {
    expect(keyboard({})).not.toContain('tabindex');
    const svg = keyboard({ focus: true, on: [61] });
    expect(svg).toContain('data-m="61" tabindex="0" role="button" aria-pressed="true" aria-label="C sharp"');
  });
});

describe('a question played on the keys knows the same answer in the section\'s other key', () => {
  // Section 1 is all in C. The section after it is in G and moves back to C, so it has two keys to mix up.
  const TWO_KEYS = STAND_IN;
  const course = withStandIn(THEORY);
  const ask = (question: Question, section = true) => askFor({ question, review: false, ...(typeof question.answer === 'string' ? { choices: [question.answer] } : {}) }, section ? { section: TWO_KEYS, course } : {});
  const slipsOf = (question: Question, section = true) => {
    const made = ask(question, section);
    return made.form === 'keys' ? made.steps.map((step) => step.slips ?? []) : [];
  };
  it('a chord in G carries the chord in C, on the keyboard, and a chord in C the one in G', () => {
    expect(slipsOf(createQuestion({ kind: 'spellChord', key: 'G', chord: '4' }))).toEqual([[{ key: 'C', want: onKeyboard([5, 9, 0]), line: "That's the 4 chord in C. This one is in G." }]]);
    expect(slipsOf(createQuestion({ kind: 'spellChord', key: 'C', chord: '1' }))).toEqual([[{ key: 'G', want: onKeyboard([7, 11, 2]), line: "That's the 1 chord in G. This one is in C." }]]);
  });
  it('each key of a question in two carries the other', () => {
    const lines = slipsOf(createQuestion({ kind: 'transposeChord', sourceKey: 'C', targetKey: 'G', degree: 4 })).map((list) => list.map(({ line }) => line));
    expect(lines).toEqual([["That's the 4 chord in G. This one is in C."], ["That's the 4 chord in C. This one is in G."]]);
  });
  it('with no section there is no other key to have read', () => {
    expect(slipsOf(createQuestion({ kind: 'spellChord', key: 'G', chord: '4' }), false)).toEqual([[]]);
    expect(ask(createQuestion({ kind: 'spellChord', key: 'G', chord: '4' }), false)).not.toHaveProperty('steps.0.slips');
  });
  it('every key to press for one is on the keyboard, and never the answer itself', () => {
    for (const lesson of TWO_KEYS.lessons) {
      for (const question of lessonPool(lesson)) {
        const made = ask(question);
        if (made.form !== 'keys') continue;
        for (const step of made.steps) {
          for (const { want } of step.slips ?? []) {
            for (const midi of want) expect(midi >= LOW && midi <= HIGH).toBe(true);
            expect(want.map(pc).sort(), question.id).not.toEqual(step.want.map(pc).sort());
          }
        }
      }
    }
  });
});
