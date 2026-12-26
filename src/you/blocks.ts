/** The name, progress band, and earned cards on You. Nothing here draws an unearned tune. */
import { cardRidge } from '../cards/ridge';
import { ridgeNotes } from '../cards/tune';
import type { LocalDate } from '../core/day';
import type { ProgressEvent } from '../core/events';
import { initialOf, NAME_CEILING } from '../core/name';
import type { CourseSpec } from '../engine/course';
import { firstVisitOver } from '../progress/path';
import { totalXp } from '../progress/xp';
import { ICONS, esc } from '../shell/parts';
import { slotsOf } from '../songbook/slots';
import type { Streak } from '../tabs';

const CHEVRON = '<svg width="8" height="14" viewBox="0 0 8 14" aria-hidden="true"><path d="M1 1l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const PEN = '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l.9-3.9L14.3 2.7a1.7 1.7 0 0 1 2.4 0l.6.6a1.7 1.7 0 0 1 0 2.4L6.9 16.1z"/><path d="M12.6 4.4l3 3"/></g></svg>';
const NOTE = '<svg width="20" height="25" viewBox="0 0 24 30" aria-hidden="true"><ellipse cx="7.5" cy="23.5" rx="5.6" ry="4.2" transform="rotate(-22 7.5 23.5)" fill="currentColor"/><path d="M12.7 21.7V3.5c.9 4.8 7.4 5.4 5.9 11.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
const num = (n: number) => n.toLocaleString('en-US');

/**
 * The name's row: the badge, then the name and its pencil, or the field that changes it, which opens holding the name.
 * The name is drawn large on one line, and `fitName` makes it smaller where that doesn't fit. The field's `maxlength`
 * counts units of text, two for some code points, so it is only a ceiling: the page cuts what is typed with `typedName`.
 * The name and the field take their direction from the name itself, so one written right to left is cut at its end.
 */
export function nameRow(name: string, editing = false): string {
  const row = name
    ? `<div class="line98"><h2 class="name98${/\s/.test(name) ? ' words98' : ''}" dir="auto">${esc(name)}</h2><button class="pen98" type="button" aria-label="Edit name" id="name-edit">${PEN}</button></div>`
    : '<button class="add98" type="button" id="name-add">Add your name</button>';
  const form = `<form class="form98" id="name-form"><input class="input98" id="name-field" dir="auto" aria-label="Your name" placeholder="Your name" autocomplete="nickname" enterkeyhint="done" autocapitalize="words" maxlength="${NAME_CEILING * 2}" value="${esc(name)}"><button class="save98" type="submit" id="name-save">Save</button></form>`;
  return `<section class="who98" aria-label="Your name"><span class="badge98" aria-hidden="true">${name ? esc(initialOf(name)) : ICONS.you}</span>${editing ? form : row}</section>`;
}

/** What `fitName` reads and changes of the name's heading. */
export interface NameBox {
  readonly classList: { add(name: string): void; remove(name: string): void };
  readonly scrollWidth: number;
  readonly clientWidth: number;
}

/**
 * Picks the name's size by whether it fits, once it is on the page: large on one line if that fits the row, else small.
 * Small, a name of several words wraps at its spaces to two lines at most, and a name of one word stays on one line. What
 * still doesn't fit ends in an ellipsis. The styles do the rest: `long98` is the small size.
 */
export function fitName(name: NameBox | null): void {
  if (!name) return;
  // Measured at the large size, on one line.
  name.classList.remove('long98');
  if (name.scrollWidth > name.clientWidth) name.classList.add('long98');
}

export function progressBand({ events, streak, lessons, streakHref, courseHref }: {
  readonly events: readonly ProgressEvent[];
  readonly streak: Streak;
  readonly lessons: number;
  readonly streakHref: string;
  readonly courseHref: string;
}): string {
  const tile = (kind: string, count: number, word: string, icon: string, href?: string, looks = '') => {
    const label = `${num(count)} ${word}${href ? `. Open the ${kind === 'streak' ? 'streak' : 'course'}` : ''}`;
    const attrs = `class="number98 ${kind}98${looks}${count === 0 ? ' zero98' : ''}" id="you-${kind}"${href ? ` href="${esc(href)}"` : ' role="group"'} aria-label="${label}"`;
    return `<${href ? 'a' : 'div'} ${attrs}><span class="icon98">${icon}</span><b>${num(count)}</b><span class="word98">${word}</span></${href ? 'a' : 'div'}>`;
  };
  return `<nav class="band98" aria-label="Your progress">${tile('streak', streak.count, 'day streak', ICONS.streak, streakHref, streak.todayDone ? ' on' : streak.headStart ? ' begun63' : '')}${tile('xp', totalXp(events), 'XP', NOTE)}${tile('lessons', lessons, lessons === 1 ? 'lesson' : 'lessons', ICONS.course, courseHref)}</nav>`;
}

export function earnedCards({ events, course, today, href }: {
  readonly events: readonly ProgressEvent[];
  readonly course: CourseSpec;
  readonly today: LocalDate;
  readonly href: string;
}): string {
  const earned = course.warmup && !firstVisitOver(events) ? [] : slotsOf(events, course, today).filter((slot) => slot.kind === 'earned');
  const cards = earned.map((slot, at) => {
    const foil = slot.test?.mastery.state === 'mastered';
    return `<a class="thumb57c card98${foil ? ' foil62' : ''}" id="you-card-${at}" href="${esc(href)}" aria-label="${esc(foil ? `${slot.title}, mastered` : slot.title)}" style="--at:${at}">${cardRidge(ridgeNotes(slot), { width: 148, height: 90, radius: 0, pad: 6 })}${foil ? '<i class="gleam65"></i>' : ''}</a>`;
  }).join('');
  return `<section class="cards98" aria-label="Earned cards"><div class="heading98"><h2>Your cards<span class="count98" aria-label="${num(earned.length)} earned">${num(earned.length)}</span></h2><a class="book98" id="you-songbook" href="${esc(href)}">Songbook ${CHEVRON}</a></div>${cards ? `<div class="owned98">${cards}</div>` : '<p class="none98">Pass a section\'s checkpoint to win its card.</p>'}</section>`;
}
