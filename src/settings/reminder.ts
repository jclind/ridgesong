/**
 * Settings' daily reminder: the row's value, and its page. The page has the switch, and while
 * it's on, Automatic or Set a time. Automatic says the time it works out to now. If the
 * system says no, the page says so and opens the app's page in Settings.
 */
import type { Ctx, ReminderChoice, ReminderState } from '../core/controller';
import type { ProgressEvent } from '../core/events';
import { timeOf, timeSaid } from '../lesson/next';
import { POLICY } from '../progress/policy';
import { automaticMinute } from '../progress/reminder';
import { lessonDays } from '../progress/streak';
import { esc, pill } from '../shell/parts';

const TICK = '<svg class="tick96" width="18" height="14" viewBox="0 0 18 14" aria-hidden="true"><path d="M1.5 7.5l5 4.5L16.5 1.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const DOWN = '<svg class="down96" width="14" height="8" viewBox="0 0 14 8" aria-hidden="true"><path d="M1 1l6 6 6-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
/** How long the switch slides before the page under it changes, in ms. */
const SLIDE = 200;

/** What the row says at its end. */
export function reminderValue({ permission, choice }: ReminderState): string {
  if (permission === 'denied') return 'Off in iPhone Settings';
  if (permission !== 'granted' || !choice.on) return 'Off';
  return choice.time ? timeSaid(choice.time) : 'Automatic';
}

/** What Automatic says it works out to: around when they usually play, or the starting time until there are enough days to go on. */
export function automaticSaid(events: readonly ProgressEvent[]): string {
  const time = timeSaid(timeOf(automaticMinute(events)));
  return lessonDays(events).length >= POLICY.reminder.needs ? `Around ${time}, when you usually play` : `${time} until you've played ${POLICY.reminder.needs} days`;
}

const asValue = ({ hour, minute }: { readonly hour: number; readonly minute: number }) => `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

/** Draws the page's body into `body`, and draws it again whenever something on it changes. */
export function reminderPage(body: HTMLElement, ctx: Ctx, events: () => readonly ProgressEvent[]): () => void {
  const doc = body.ownerDocument;
  let busy = false;
  const save = (choice: ReminderChoice) => void ctx.reminders.save(choice);

  function draw() {
    const { permission, choice } = ctx.reminders.state();
    const title = '<h1 class="title79">Daily reminder</h1>';
    if (permission === 'denied') {
      body.innerHTML = `${title}<p class="lead79">Notifications for Ridgesong are off in your iPhone's Settings.</p><div class="go96"></div>`;
      body.querySelector('.go96')?.append(pill(doc, { label: 'Open iPhone Settings', wide: true, id: 'settings' }));
      return;
    }
    const on = permission === 'granted' && choice.on;
    const set = choice.time;
    const modes = `<div class="modes96" role="radiogroup" aria-label="When it comes">
        <button type="button" class="mode96" role="radio" aria-checked="${set === null}" data-mode="auto"><span><b>Automatic</b><small>${esc(automaticSaid(events()))}</small></span>${TICK}</button>
        <button type="button" class="mode96" role="radio" aria-checked="${set !== null}" data-mode="set"><span><b>Set a time</b></span>${TICK}</button>
        ${set ? `<label class="big96"><span class="sr">Reminder time</span><input type="time" id="time" value="${asValue(set)}" step="900"><b aria-hidden="true">${timeSaid(set)}</b>${DOWN}</label>` : ''}
      </div>`;
    body.innerHTML = `${title}
      <div class="remcard96">
        <div class="line96"><span>Remind me</span><button type="button" class="switch96" id="remind" role="switch" aria-checked="${on}" aria-label="Remind me"><i></i></button></div>
        ${on ? modes : ''}
      </div>`;
  }

  /** True while the switch slides, so the page under it waits to change. */
  let sliding = false;
  body.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const { permission, choice } = ctx.reminders.state();
    if (target?.closest('#settings')) return ctx.reminders.openSettings();
    if (busy || sliding) return;
    const mode = target?.closest<HTMLElement>('[data-mode]')?.dataset['mode'];
    if (mode === 'auto' && choice.time) return save({ ...choice, time: null });
    // Set a time starts from the time Automatic had.
    if (mode === 'set' && !choice.time) return save({ ...choice, time: timeOf(automaticMinute(events())) });
    const flip = target?.closest<HTMLButtonElement>('#remind');
    if (!flip) return;
    flip.setAttribute('aria-checked', String(!(permission === 'granted' && choice.on)));
    if (permission === 'granted') {
      // Saved at once, so leaving can't lose it. Only the page under the switch waits for it to slide.
      sliding = true;
      ctx.clock.after(SLIDE, () => {
        sliding = false;
        draw();
      });
      return save({ ...choice, on: !choice.on });
    }
    busy = true;
    void ctx.reminders.request().then((answer) => {
      busy = false;
      // Allowed is a yes to the switch, even if the page has gone since.
      if (answer === 'granted') save({ ...ctx.reminders.state().choice, on: true });
      if (!ctx.signal.aborted && answer !== 'granted') draw();
    });
  }, { signal: ctx.signal });
  body.addEventListener('input', (event) => {
    if (!(event.target instanceof HTMLInputElement) || event.target.id !== 'time') return;
    const [hour, minute] = event.target.value.split(':').map(Number);
    const shown = body.querySelector('.big96 b');
    if (shown && hour !== undefined && minute !== undefined && Number.isInteger(hour) && Number.isInteger(minute)) shown.textContent = timeSaid({ hour, minute });
  }, { signal: ctx.signal });
  body.addEventListener('change', (event) => {
    if (!(event.target instanceof HTMLInputElement) || event.target.id !== 'time') return;
    const [hour, minute] = event.target.value.split(':').map(Number);
    if (hour === undefined || minute === undefined || !Number.isInteger(hour) || !Number.isInteger(minute)) return;
    save({ ...ctx.reminders.state().choice, time: { hour, minute } });
  }, { signal: ctx.signal });

  draw();
  // A saved choice, or Settings changed while the app was away.
  return ctx.reminders.subscribe(() => {
    if (sliding) return;
    // A time being picked is left alone, unless the picker is no longer on the page's to show.
    const { permission, choice } = ctx.reminders.state();
    const typing = doc.activeElement?.id === 'time' && permission === 'granted' && choice.on && choice.time !== null;
    if (!typing) draw();
  });
}
