import { describe, expect, it } from 'vitest';
import type { ProgressEvent } from '../../src/core/events';
import { THEORY } from '../../src/courses';
import type { SectionSpec } from '../../src/engine';
import { lessonsDone } from '../../src/progress/path';
import { firstDay, streakOn } from '../../src/progress/streak';
import { cardsBlock, lessonsBlock, streakBlock } from '../../src/you/blocks';
import { answer, day, done, end, lessonsOn, range, runs } from '../support/log';

const first = THEORY.sections[0];
const second = THEORY.sections[1];
if (!first || !second) throw new Error('The course needs two sections');
const today = day(14);
const finished = (section: SectionSpec) => section.lessons.map((lesson) =>
  end(lesson.kind === 'checkpoint' ? runs.checkpoint(lesson.id, section.id) : runs.lesson(lesson.id, section.id), day(0), lesson.kind === 'checkpoint' ? 'passed' : 'completed'));
const won = finished(first);
const data = (events: readonly ProgressEvent[] = []) => ({ events, today, course: THEORY });
const cards = (events: readonly ProgressEvent[], count = 0) => cardsBlock({ ...data(events), count, href: '#/songbook' });
const lessons = (events: readonly ProgressEvent[]) => lessonsBlock({ ...data(events), count: THEORY.sections.reduce((sum, section) => sum + lessonsDone(events, section).size, 0), href: '#/course' });
const streak = (events: readonly ProgressEvent[], on = today) => {
  const value = streakOn(events, on);
  return streakBlock({ events, today: on, href: '#/streak', streak: { count: value.current, todayDone: value.todayDone, headStart: firstDay(events, on) } });
};

describe('the streak block', () => {
  it('counts the streak, labels the link, and draws last week and this week with their own labels', () => {
    const markup = streak(lessonsOn(...range(3, 14)));
    expect(markup).toContain('<b>12</b><span>day streak</span>');
    expect(markup).toContain('href="#/streak" aria-label="12 day streak. Open the streak"');
    expect(markup.match(/role="img"/g)).toHaveLength(2);
    expect(markup).toContain('viewBox="0 0 352 66" role="img" aria-label="Last week: 7 of 7 days played"');
    expect(markup).toContain('viewBox="0 0 352 84" role="img" aria-label="This week: 1 of 1 day played"');
    expect(markup.match(/<text /g)).toHaveLength(7);
    expect(markup.match(/<circle /g)).toHaveLength(1);
  });

  it('lights the head only when today is done, and gives the first visit its head start', () => {
    expect(streak(lessonsOn(13, 14))).toContain('class="head99 on"');
    expect(streak(lessonsOn(13))).toContain('class="head99"');
    expect(streak([])).not.toContain('class="head99 on"');
    expect(streak([done.warmup(today)])).toContain('class="head99 begun63"');
    expect(streak([done.warmup(today), done.lesson(today)])).toContain('class="head99 on"');
    expect(streak(lessonsOn(13))).toContain('today to go');
  });
});

describe('the cards block', () => {
  it('draws only earned cards as spans, with no unearned tune named anywhere', () => {
    const markup = cards(won, 2);
    expect(markup).toContain('<b>2</b><span>cards</span>');
    expect(markup).toContain('aria-label="2 cards. Open the songbook"');
    expect(markup.match(/<span class="thumb57c/g)).toHaveLength(2);
    expect(markup.match(/viewBox="0 0 60 36"/g)).toHaveLength(2);
    expect(markup).toContain('style="--at:1"');
    expect(markup).not.toContain('<button');
    for (const section of THEORY.sections.slice(1)) expect(markup).not.toContain(section.tune.title);
    const onlyWarmup = cards([done.warmup(today)], 1);
    expect(onlyWarmup.match(/<span class="thumb57c/g)).toHaveLength(1);
    for (const section of THEORY.sections) expect(onlyWarmup).not.toContain(section.tune.title);
  });

  it('uses the singular for one card, including the link label', () => {
    const markup = cards([done.warmup(today)], 1);
    expect(markup).toContain('<b>1</b><span>card</span>');
    expect(markup).toContain('aria-label="1 card. Open the songbook"');
  });

  it('shows the no-card line and no shelf before the first visit ends', () => {
    const markup = cards([]);
    expect(markup).toContain('<b>0</b><span>cards</span>');
    expect(markup).toContain('<p class="none99">Pass a section\'s checkpoint to win its card.</p>');
    expect(markup).not.toContain('shelf99');
    expect(markup).not.toContain('thumb57c');
    expect(markup).not.toContain(THEORY.warmup?.tune.title);
  });

  it('gives a mastered card foil and a gleam, and leaves the other cards plain', () => {
    const test = runs.test(first.id);
    const mastered = [...won, ...range(1, 12).map((n) => answer(test, day(5), true, `v1:test:${n}`))];
    const markup = cards(mastered, 2);
    expect(markup.match(/class="thumb57c foil62"/g)).toHaveLength(1);
    expect(markup.match(/<i class="gleam65"><\/i>/g)).toHaveLength(1);
    expect(cards(won, 2)).not.toContain('foil62');
  });
});

describe('the lessons block', () => {
  it('draws the current section at full width with no lessons done', () => {
    const markup = lessons([]);
    expect(markup).toContain('class="trail99 one99"');
    expect(markup.match(/class="mini"/g)).toHaveLength(1);
    expect(markup).toContain('viewBox="0 0 310 96"');
    expect(markup).toContain('aria-label="0 lessons. Open the course"');
  });

  it('counts a single lesson in the singular and inks its stop', () => {
    const markup = lessons([end(runs.lesson(first.lessons[0]?.id ?? '', first.id), today)]);
    expect(markup).toContain('<b>1</b><span>lesson</span>');
    expect(markup).toContain('aria-label="1 lesson. Open the course"');
    expect(markup).toContain('class="trail99 one99"');
    expect(markup.match(/r="4" fill="var\(--ink\)"/g)).toHaveLength(1);
  });

  it('draws the finished section and the next one, even before its first lesson', () => {
    const markup = lessons(won);
    expect(markup).toContain('class="trail99"');
    expect(markup.match(/class="mini"/g)).toHaveLength(2);
    expect(markup).toContain(`<b>${first.lessons.length}</b><span>lessons</span>`);
    expect(markup).toContain(`aria-label="${first.lessons.length} lessons. Open the course"`);
    expect(markup.match(/r="4" fill="var\(--ink\)"/g)).toHaveLength(first.lessons.length);
    expect(lessons([...won, end(runs.lesson(second.lessons[0]?.id ?? '', second.id), today)]).match(/class="mini"/g)).toHaveLength(2);
  });

  it('draws a ridge for each of four sections, two to a row, when a course has four', () => {
    // The course has three today. A fourth is on its way, so the trail is drawn for one more.
    const fourth: SectionSpec = { ...first, id: 'a-fourth' as SectionSpec['id'] };
    const course = { ...THEORY, sections: [...THEORY.sections, fourth] };
    const events = [...THEORY.sections.flatMap(finished), end(runs.lesson(fourth.lessons[0]?.id ?? '', fourth.id), today)];
    const markup = lessonsBlock({ events, course, count: 25, href: '#/course' });
    expect(markup.match(/class="mini"/g)).toHaveLength(4);
    expect(markup).toContain('class="trail99"');
    expect(markup).not.toContain('one99');
    expect(markup).toContain('aria-label="25 lessons. Open the course"');
  });

  it('keeps every section with progress, in course order, even when an earlier one is unfinished', () => {
    const later = [end(runs.lesson(second.lessons[0]?.id ?? '', second.id), today)];
    expect(lessons(later).match(/class="mini"/g)).toHaveLength(2);
    const all = THEORY.sections.flatMap(finished);
    expect(lessons(all).match(/class="mini"/g)).toHaveLength(THEORY.sections.length);
  });
});

it('never says sync in any block, for new, playing, and finished learners', () => {
  for (const [events, count] of [[[], 0], [[done.warmup(today)], 1], [won, 2], [THEORY.sections.flatMap(finished), THEORY.sections.length + 1]] as const) {
    for (const markup of [streak(events), cards(events, count), lessons(events)]) expect(markup).not.toMatch(/sync/i);
  }
});
