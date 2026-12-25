/**
 * The three blocks on You, each the app's own drawing of one thing and a link to the page
 * that holds the rest: two weeks of the streak's keys, the cards the learner has, and a
 * ridge for each section they have reached, with a stop inked for each lesson done.
 * Nothing here names or draws a tune that isn't earned.
 */
import { cardRidge } from '../cards/ridge';
import { ridgeNotes } from '../cards/tune';
import type { LocalDate } from '../core/day';
import type { ProgressEvent } from '../core/events';
import type { CourseSpec } from '../engine/course';
import { stopNotes } from '../home/ridge';
import { firstVisitOver, lessonsDone } from '../progress/path';
import { ICONS, esc } from '../shell/parts';
import { slotsOf } from '../songbook/slots';
import { octave } from '../streak/octave';
import { weekSaid, weekday, weeksTo } from '../streak/weeks';
import type { Streak } from '../tabs';

const CHEVRON = '<svg class="go79" width="8" height="14" viewBox="0 0 8 14" aria-hidden="true"><path d="M1 1l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

interface BlockData {
  readonly events: readonly ProgressEvent[];
  readonly course: CourseSpec;
  readonly today: LocalDate;
  readonly href: string;
}

const head = (icon: string, count: number, word: string, looks = ''): string =>
  `<div class="head99${looks}"><span class="icon99">${icon}</span><b>${count}</b><span>${word}</span>${CHEVRON}</div>`;

export function streakBlock({ events, today, href, streak }: Omit<BlockData, 'course'> & { readonly streak: Streak }): string {
  const weeks = weeksTo(events, today, 2).map((week, at) => {
    const now = at === 1;
    return `<svg viewBox="0 0 352 ${now ? 84 : 66}" role="img" aria-label="${esc(weekSaid(week, 1 - at, now ? weekday(today) + 1 : 7))}">${octave(week, now ? { letters: true, today: weekday(today) } : {})}</svg>`;
  }).join('');
  return `<a class="block99" id="you-streak" href="${esc(href)}" aria-label="${streak.count} day streak. Open the streak">${head(ICONS.streak, streak.count, 'day streak', streak.todayDone ? ' on' : streak.headStart ? ' begun63' : '')}<div class="weeks99">${weeks}</div></a>`;
}

export function cardsBlock({ events, course, today, href, count }: BlockData & { readonly count: number }): string {
  const word = count === 1 ? 'card' : 'cards';
  const earned = count === 0 || (course.warmup && !firstVisitOver(events)) ? [] : slotsOf(events, course, today).filter((slot) => slot.kind === 'earned');
  const shelf = earned.map((slot, at) => {
    const foil = slot.test?.mastery.state === 'mastered';
    return `<span class="thumb57c${foil ? ' foil62' : ''}" style="--at:${at}">${cardRidge(ridgeNotes(slot), { width: 60, height: 36, radius: 0, pad: 4 })}${foil ? '<i class="gleam65"></i>' : ''}</span>`;
  }).join('');
  return `<a class="block99" id="you-cards" href="${esc(href)}" aria-label="${count} ${word}. Open the songbook">${head(ICONS.songbook, count, word)}${shelf ? `<div class="shelf99 f-m">${shelf}</div>` : '<p class="none99">Pass a section\'s checkpoint to win its card.</p>'}</a>`;
}

export function lessonsBlock({ events, course, href, count }: Omit<BlockData, 'today'> & { readonly count: number }): string {
  const word = count === 1 ? 'lesson' : 'lessons';
  const sections = course.sections.map((section) => ({ section, done: lessonsDone(events, section).size }));
  const now = sections.find(({ section, done }) => done < section.lessons.length);
  const reached = sections.filter((item) => item.done > 0 || item === now);
  // A section with every lesson done is inked and filled to its far side, as its card's ridge is.
  const trail = reached.map(({ section, done }) => cardRidge(stopNotes(section), { width: 310, height: 96, state: done >= section.lessons.length ? 'earned' : done })).join('');
  return `<a class="block99" id="you-lessons" href="${esc(href)}" aria-label="${count} ${word}. Open the course">${head(ICONS.course, count, word)}<div class="trail99${reached.length === 1 ? ' one99' : ''}">${trail}</div></a>`;
}
