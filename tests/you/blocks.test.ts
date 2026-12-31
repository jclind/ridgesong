import { describe, expect, it } from 'vitest';
import type { ProgressEvent } from '../../src/core/events';
import { THEORY } from '../../src/courses';
import { cardRidge } from '../../src/cards/ridge';
import { ridgeNotes } from '../../src/cards/tune';
import { earnedSlots, slotsOf } from '../../src/songbook/slots';
import { earnedCards, fitName, nameRow, progressBand } from '../../src/you/blocks';
import { answer, day, done, end, range, runs } from '../support/log';

const first = THEORY.sections[0];
if (!first) throw new Error('The course needs a section');
const today = day(14);
const won = first.lessons.map((lesson) => end(lesson.kind === 'checkpoint' ? runs.checkpoint(lesson.id, first.id) : runs.lesson(lesson.id, first.id), day(0), lesson.kind === 'checkpoint' ? 'passed' : 'completed'));
const cards = (events: readonly ProgressEvent[]) => earnedCards({ earned: earnedSlots({ events: (id) => (id === THEORY.id ? events : []) }, THEORY, today), href: '#/songbook' });
const band = (count = 12, lessons = 11, todayDone = true, headStart = false, events: readonly ProgressEvent[] = []) => progressBand({ events, streak: { count, todayDone, headStart }, lessons, streakHref: '#/streak', courseHref: '#/course' });

describe('the name row', () => {
  it('shows the initial, name heading, and edit control, or the person and add control', () => {
    expect(nameRow('Sam')).toContain('aria-hidden="true">S</span>');
    expect(nameRow('Sam')).toContain('<h2 class="name98" dir="auto">Sam</h2>');
    expect(nameRow('Sam')).toContain('aria-label="Edit name" id="name-edit"');
    expect(nameRow('')).toContain('id="name-add">Add your name</button>');
    expect(nameRow('')).toContain('<circle cx="10"');
    expect(nameRow('')).not.toContain('<h2');
  });

  it('escapes a name everywhere it appears and gives the input its typing hints', () => {
    const name = `<b>&"'`;
    const safe = `&lt;b&gt;&amp;&quot;'`;
    const row = nameRow(name);
    const form = nameRow(name, true);
    expect(row).toContain(`>${safe}</h2>`);
    expect(form).toContain(`value="${safe}"`);
    // The badge's one letter is text too.
    for (const markup of [row, form]) expect(markup).toContain('<span class="badge98" aria-hidden="true">&lt;</span>');
    for (const markup of [row, form]) {
      expect(markup).not.toContain(name);
      for (const label of markup.matchAll(/aria-label="([^"]*)"/g)) expect(label[1]).not.toContain('<');
    }
    for (const attr of ['aria-label="Your name"', 'placeholder="Your name"', 'autocomplete="nickname"', 'enterkeyhint="done"', 'autocapitalize="words"', 'dir="auto"']) expect(form).toContain(attr);
    // The browser counts `maxlength` in units of text, and cuts a pasted flag in half before the page sees it. The page does the cutting.
    expect(form).not.toContain('maxlength');
    expect(form).toContain('id="name-save"');
  });

  it('draws every name large, and marks one of several words, which may wrap where one word may not', () => {
    for (const name of ['Sam', 'W'.repeat(24)]) {
      expect(nameRow(name)).toContain('<h2 class="name98" dir="auto">');
      expect(nameRow(name)).not.toContain('long98');
    }
    expect(nameRow('Alexandria Montgomery')).toContain('<h2 class="name98 words98" dir="auto">');
    expect(nameRow('山田\u3000太郎')).toContain('<h2 class="name98 words98" dir="auto">');
  });

  it('lets the name say which way it reads, shown and in its field, so one written right to left is cut at its end', () => {
    const name = 'عبدالرحمن بن محمد العلي';
    expect(nameRow(name)).toContain('<h2 class="name98 words98" dir="auto">');
    expect(nameRow(name, true)).toContain('id="name-field" dir="auto"');
  });

  it('picks the size by whether the name fits its row on one line, not by a count of letters', () => {
    const box = (scrollWidth: number, clientWidth: number, classes: string[]) => ({
      scrollWidth,
      clientWidth,
      classList: { add: (name: string) => void classes.push(name), remove: (name: string) => void classes.splice(0, classes.length, ...classes.filter((held) => held !== name)) },
    });
    // It fits: large, and a size picked for a longer name before is taken back.
    const fits = ['name98', 'long98'];
    fitName(box(204, 204, fits));
    expect(fits).toEqual(['name98']);
    // One pixel too long: small.
    const long = ['name98'];
    fitName(box(205, 204, long));
    expect(long).toEqual(['name98', 'long98']);
    // No name on the page, or a page that measures nothing, as in a test: nothing happens.
    fitName(null);
    const unmeasured = ['name98'];
    fitName(box(Number.NaN, Number.NaN, unmeasured));
    expect(unmeasured).toEqual(['name98']);
  });
});

describe('the progress band', () => {
  it('labels three numbers and links only streak and lessons', () => {
    const markup = band();
    expect(markup).toContain('nav class="band98" aria-label="Your progress"');
    expect(markup).toContain('id="you-streak" href="#/streak" aria-label="12 day streak. Open the streak"');
    expect(markup).toContain('<b>12</b>');
    expect(markup).toContain('id="you-xp" role="group" aria-label="0 XP"');
    expect(markup).toContain('id="you-lessons" href="#/course" aria-label="11 lessons. Open the course"');
    expect(markup.match(/<a /g)).toHaveLength(2);
    expect(band(1, 1)).toContain('1 lesson. Open the course');
    expect(band(389, 7454)).toContain('<b>7,454</b>');
    const run = runs.lesson();
    const events = [...range(1, 744).map(() => done.lesson(today)), end(run, today), ...range(1, 5).map((n) => answer(run, today, n < 5, `v1:test:${n}`))];
    expect(band(389, 24, true, false, events)).toContain('aria-label="7,454 XP"');
  });

  it('uses total XP from the log, mutes zeroes, and lights the streak or its head start', () => {
    // A lesson completed with no recorded questions earns its completion XP.
    expect(band(12, 11, true, false, [done.lesson(today)])).toContain('aria-label="10 XP"');
    expect(band(0, 0, false).match(/zero98/g)).toHaveLength(3);
    expect(band()).toContain('streak98 on');
    expect(band(0, 0, false, true)).toContain('streak98 begun63 zero98');
  });
});

describe('earned cards', () => {
  it('counts earned slots, draws at card size, and labels each as the songbook does', () => {
    const markup = cards(won);
    const earned = slotsOf(won, THEORY, today).filter((slot) => slot.kind === 'earned');
    expect(markup).toContain('aria-label="2 earned">2</span>');
    expect(markup).toContain('id="you-songbook" href="#/songbook">Songbook');
    expect(markup.match(/class="thumb57c card98/g)).toHaveLength(2);
    for (const slot of earned) {
      expect(markup).toContain(`aria-label="${slot.title}"`);
      expect(markup).toContain(cardRidge(ridgeNotes(slot), { width: 148, height: 90, radius: 0, pad: 6 }));
    }
    expect(markup).not.toContain('viewBox="0 0 60 36"');
  });

  it('shows none before the first visit ends, and a muted line with zero cards', () => {
    const markup = cards([]);
    expect(markup).toContain('aria-label="0 earned">0</span>');
    expect(markup).toContain('<p class="none98">Pass a section\'s checkpoint to win its card.</p>');
    expect(markup).not.toContain('card98');
    expect(markup).not.toContain(THEORY.warmup?.tune.title);
    expect(cards([done.warmup(today)])).toContain('aria-label="1 earned"');
  });

  it('uses the songbook foil and mastered label', () => {
    const test = runs.test(first.id);
    const mastered = [...won, ...range(1, 12).map((n) => answer(test, day(5), true, `v1:test:${n}`))];
    const markup = cards(mastered);
    const slot = slotsOf(mastered, THEORY, today).find((s) => s.kind === 'earned' && s.test?.mastery.state === 'mastered');
    if (slot?.kind !== 'earned') throw new Error('Expected a mastered card');
    expect(markup).toContain(`aria-label="${slot.title}, mastered"`);
    expect(markup.match(/foil62/g)).toHaveLength(1);
    expect(markup).toContain('<i class="gleam65"></i>');
    expect(cards(won)).not.toContain('foil62');
  });

  it('shows no name or drawing from an unearned slot', () => {
    const events = [done.warmup(today)];
    const markup = cards(events);
    for (const section of THEORY.sections) expect(markup).not.toContain(section.tune.title);
    for (const slot of slotsOf(events, THEORY, today)) {
      if (slot.kind === 'earned') continue;
      expect(markup).not.toContain(cardRidge(slot.shape, { width: 148, height: 90, radius: 0, pad: 6 }));
    }
  });
});
