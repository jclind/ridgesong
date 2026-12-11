import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/core/day';
import { slots } from '../../src/streak';
import { octave } from '../../src/streak/octave';
import { weekSaid, weekday, weeksTo } from '../../src/streak/weeks';
import { done, lessonsOn } from '../support/log';

// The test log's day 0, 2026-12-07, is a Monday.
const MONDAY = '2026-12-07';
const on = (count: number) => addDays(MONDAY, count);

describe('the calendar of weeks', () => {
  it('starts a week on Monday, over a year end and a leap day', () => {
    expect((['2026-12-07', '2026-12-13', '2026-12-14', '2027-01-01', '2028-02-29', '2023-12-31'] as const).map(weekday)).toEqual([0, 6, 0, 4, 1, 6]);
  });

  it('with nothing played, is blank but for today', () => {
    expect(weeksTo([], on(2), 2)).toEqual([['blank', 'blank', 'blank', 'blank', 'blank', 'blank', 'blank'], ['blank', 'blank', 'today', 'blank', 'blank', 'blank', 'blank']]);
  });

  it('never calls a day missed that came before the first lesson or that is still to come', () => {
    expect(weeksTo(lessonsOn(2, 3), on(4), 1)).toEqual([['blank', 'blank', 'done', 'done', 'today', 'blank', 'blank']]);
  });

  it('shows the days freezes covered, in this streak and in one that ended, and the day that ended it as missed', () => {
    // A learner starts with two freezes. Days 2 and 3 use them, and day 4 ends the streak.
    expect(weeksTo([...lessonsOn(0, 1), done.lesson(on(5))], on(6), 1)).toEqual([['done', 'done', 'freeze', 'freeze', 'miss', 'done', 'today']]);
  });

  it('turns over at midnight: the day that was today is done or missed, and the new one is today', () => {
    const events = lessonsOn(5, 6);
    expect(weeksTo(events, on(6), 1)[0]).toEqual(['blank', 'blank', 'blank', 'blank', 'blank', 'done', 'done']);
    expect(weeksTo(events, on(7), 2)).toEqual([['blank', 'blank', 'blank', 'blank', 'blank', 'done', 'done'], ['today', 'blank', 'blank', 'blank', 'blank', 'blank', 'blank']]);
  });

  it('says a week in words', () => {
    const [week] = weeksTo([...lessonsOn(0, 1), done.lesson(on(3))], on(4), 1);
    expect(weekSaid(week ?? [], 0, 5)).toBe('This week: 3 of 5 days played, 1 rest day, today to go');
    expect(weekSaid(week ?? [], 1)).toMatch(/^Last week: 3 of 7 days/);
  });
});

describe('a week as an octave', () => {
  const week = ['done', 'freeze', 'miss', 'today', 'blank', 'blank', 'blank'] as const;

  it('draws seven white keys first, in order, and a dashed one for each day that has not come', () => {
    const rects = [...octave(week).matchAll(/<rect [^>]*>/g)].map((match) => match[0]);
    expect(rects).toHaveLength(12);
    expect(rects.slice(0, 7).map((rect) => /fill="([^"]+)"/.exec(rect)?.[1])).toEqual(['var(--butter)', '#B9B8AF', '#FCFCF9', '#FCFCF9', '#FCFCF9', '#FCFCF9', '#FCFCF9']);
    expect(rects.filter((rect) => rect.includes('dasharray'))).toHaveLength(3);
  });

  it('outlines today and its dot only where it is asked to', () => {
    expect(octave(week)).not.toMatch(/open39|<circle/);
    expect(octave(week, { open: true, today: 3 })).toMatch(/class="open39".*<circle cx="176"/);
    // Played, the key needs no outline, and the dot stays.
    expect(octave(['done', 'blank', 'blank', 'blank', 'blank', 'blank', 'blank'], { open: true, today: 0 })).not.toContain('open39');
  });

  it("puts the freeze's rest on each frozen day's key, in the middle of it, and in its letter's place", () => {
    // The rest is drawn from 6.5 to 17.5 across its own box, so its middle is at 12 times the scale past where it is moved to.
    const marks = (drawing: string) => [...drawing.matchAll(/<g class="on80" transform="translate\(([\d.-]+) [\d.-]+\) scale\(([\d.]+)\)"/g)].map(([, x, scale]) => Math.round((Number(x) + 12 * Number(scale)) * 100) / 100);
    // Tuesday's key runs from 51 to 101.
    expect(marks(octave(week))).toEqual([76]);
    expect(marks(octave(['freeze', 'done', 'freeze', 'done', 'today', 'blank', 'blank']))).toEqual([26, 126]);
    expect(marks(octave(['done', 'done', 'miss', 'today', 'blank', 'blank', 'blank']))).toEqual([]);
    const letters = [...octave(week, { letters: true }).matchAll(/<text [^>]*>(\w)<\/text>/g)].map((match) => match[1]);
    expect(letters).toEqual(['M', 'W', 'T', 'F', 'S', 'S']);
    // No inner svg, which the page's rule for a week's svg would size.
    expect(octave(week)).not.toContain('<svg');
  });
});

describe('the freezes held', () => {
  const held = (drawing: string) => [...drawing.matchAll(/class="(held80|open80)"/g)].map((match) => match[1]);

  it('draws a rest for each freeze there can be, dark for one held and pale for one not', () => {
    expect(held(slots(2, null, 2))).toEqual(['held80', 'held80']);
    expect(held(slots(1, 6, 2))).toEqual(['held80', 'open80']);
    expect(held(slots(0, 3, 2))).toEqual(['open80', 'open80']);
  });

  it('says in words what the rests show, and when the next one comes', () => {
    const said = (drawing: string) => /aria-label="([^"]+)"/.exec(drawing)?.[1];
    expect(said(slots(2, null, 2))).toBe('2 rest days left');
    expect(said(slots(1, 6, 2))).toBe('1 rest day left. The next comes after 6 more days of lessons');
    expect(said(slots(0, 1, 2))).toBe('No rest days left. The next comes after 1 more day of lessons');
  });
});
