/**
 * The streak page's offer of the daily reminder: one row over Continue, Daily reminder and
 * a switch. Turning it on is what asks the system, so nothing asks on its own. It shows
 * only in the app, only while the system hasn't been asked, on the first streak page the
 * app draws and once more a week after that, and again on a page drawn again the same day.
 */
import type { Ctx, ReminderChoice } from '../core/controller';
import { addDays } from '../core/day';
import type { LocalDate } from '../core/day';
import type { ProgressEvent } from '../core/events';
import { timeOf, timeSaid } from '../lesson/next';
import { automaticMinute } from '../progress/reminder';

/** Times the row is offered, and the days between the two. */
const OFFERS = 2;
const AGAIN_AFTER = 7;

/** True when the streak page on `today` offers the switch. */
export function offersReminder(choice: ReminderChoice, today: LocalDate): boolean {
  const last = choice.offered.at(-1);
  if (last === undefined || last === today) return true;
  return choice.offered.length < OFFERS && addDays(last, AGAIN_AFTER) <= today;
}

/** The time the reminder comes at, said: the one set, or Automatic's. */
export const reminderTime = (choice: ReminderChoice, events: readonly ProgressEvent[]): string =>
  timeSaid(choice.time ?? timeOf(automaticMinute(events)));

/** Puts the row at the top of the page's Continue bar, when today offers it. */
export function offerReminder(bar: Element | null, ctx: Ctx, events: readonly ProgressEvent[]): void {
  const { permission, choice } = ctx.reminders.state();
  const today = ctx.store.today();
  if (!bar || permission !== 'not-asked' || !offersReminder(choice, today)) return;
  if (!choice.offered.includes(today)) void ctx.reminders.save({ ...choice, offered: [...choice.offered, today] });
  const doc = bar.ownerDocument;
  const row = doc.createElement('div');
  row.className = 'row96';
  row.innerHTML = `<span class="what96">Daily reminder<small class="when96"></small></span>
    <button type="button" class="switch96" role="switch" aria-checked="false" aria-label="Daily reminder"><i></i></button>`;
  bar.prepend(row);
  const flip = row.querySelector<HTMLButtonElement>('.switch96');
  const when = row.querySelector('.when96');
  /** Said no, here or in Settings: a plain line, not something to tap. */
  const declined = () => {
    row.classList.remove('on96');
    row.classList.add('off96');
    row.replaceChildren(Object.assign(doc.createElement('span'), { className: 'what96', textContent: 'You can turn it on later in Settings' }));
  };
  const turnedOn = () => {
    const time = reminderTime(ctx.reminders.state().choice, events);
    if (when) when.textContent = `Around ${time}`;
    row.classList.add('on96');
    return time;
  };
  let busy = false;
  flip?.addEventListener('click', () => {
    if (busy) return;
    const now = ctx.reminders.state();
    if (now.permission === 'denied') return declined();
    const on = flip.getAttribute('aria-checked') !== 'true';
    flip.setAttribute('aria-checked', String(on));
    // Asked once. After that the switch only turns the reminder on and off.
    if (now.permission === 'granted') {
      void ctx.reminders.save({ ...now.choice, on });
      if (on) turnedOn();
      else row.classList.remove('on96');
      return;
    }
    busy = true;
    void ctx.reminders.request().then((answer) => {
      busy = false;
      // Allowed is a yes to the switch, even if the page has gone since.
      if (answer === 'granted') void ctx.reminders.save({ ...ctx.reminders.state().choice, on: true });
      if (ctx.signal.aborted) return;
      if (answer === 'granted') return ctx.live.say(`Daily reminder on, around ${turnedOn()}`);
      flip.setAttribute('aria-checked', 'false');
      declined();
      ctx.live.say('You can turn the daily reminder on later in Settings');
    });
  }, { signal: ctx.signal });
  // Turned off in Settings while the page is up. Once the page is gone, the first change ends this.
  const stop = ctx.reminders.subscribe(() => {
    if (ctx.signal.aborted) return void stop();
    if (ctx.reminders.state().permission === 'denied' && !row.classList.contains('off96')) declined();
  });
}
