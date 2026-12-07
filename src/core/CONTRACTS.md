# Core contracts

What the engine, the progress rules, and every screen agree on. The types live beside this page, and this page holds the rules the types can't. Change both in one pull request.

`tests/core/doc-examples.test.ts` compiles every `ts` block here, so an example that stops matching the types fails `npm run check`.

`DESIGN.md` wins over this page. Where `DESIGN.md` left a choice open, this page makes one and lists it under "Choices made here".

## Days

File: `day.ts`.

- A day is the learner's local calendar date, written `YYYY-MM-DD`. The type is `LocalDate`.
- An event's day is written down when the event happens and is never worked out again. After a trip, old events keep the dates they were given.
- `calendarDay(at)` is the date on the device at an instant. `dayOf(at, lastStoredDay)` is the date an event gets: the device's date, unless that is earlier than the last stored date, and then the last stored date.
- So a clock set back, or a flight west over the date line, lands on the last stored date. It can't open a second "today".
- `lastStoredDay(document)` is the latest `day` of any event in any course.
- Every "today" in the app is `ctx.store.today()`. Review, the streak, and the one-try rule all read stored days and that one today. Nothing calls `new Date()` to ask what day it is.
- A device clock set ahead and later corrected holds the app on the later date until the real date catches up. That follows from the rule, and nothing here softens it.
- Day arithmetic is `addDays` and `daysBetween`, which count calendar days and never 24-hour spans. Two dates compare with `<`.

```ts
import { addDays, dayOf } from './day';
import type { LocalDate } from './day';

const lastStored: LocalDate = '2026-12-08';
// The device clock was set back to December 5. Today is still December 8.
export const today = dayOf(Date.parse('2026-12-05T17:00:00Z'), lastStored, 'America/New_York');
// A question missed today is due tomorrow.
export const due = addDays(today, 1);
```

## Question IDs

File: `question-id.ts`.

The layout is `v<version>:<kind>:<part>:<part>...`, such as `v1:spellChord:C:1` or `v1:nameChord:F#m:7-m7b5:hear`. The kind is camelCase. A part is letters, digits, `#`, `.`, `_`, and `-`, with no colon and no space, and it starts with a letter, a digit, or `#`.

- One ID names one question. The engine rebuilds the whole question from its ID, with no stored pool.
- An ID is for good. It sits in saved events and in backup codes, so a shipped ID never comes to mean a different question. A question that changes gets a new kind or a new version.
- Review tracks a question by its ID. Two presentations that should share one review history share one ID. Hearing a chord and seeing it are separate IDs on purpose.
- IDs are unique within a course. The course is the log's key and is not part of the ID.
- A build can meet an ID it doesn't know, from a newer build's backup code or a retired kind. `parseQuestionId` returns `null` only for text that isn't laid out as an ID. Code that rebuilds questions skips an ID it can't rebuild and never throws on one. The event stays in the log.
- The checkpoint and practice rules sort questions into skills. The engine owns the skill names and exports a `SkillOf` function. The rules take it as an argument.
- The kinds that exist, and the parts each one's ID holds, are listed in `src/engine/README.md`.

## Events

File: `events.ts`.

The log holds two kinds of event. An `answer` is one question settled. An `end` is one run finished. A run is one sitting: the warm-up, a lesson, a checkpoint, a review lesson, a practice lesson, or a test try.

Every event carries three fields the store adds at the moment it happens:

- `id`, 72 random bits from `newId()`. Merging goes by it.
- `day`, the effective local date from `dayOf`.
- `at`, the device clock in epoch milliseconds, kept raw beside `day` even when `day` was held at the last stored date.

Rules:

- Events are facts. Nothing edits or removes one.
- An `answer` is recorded the moment the answer is given, not when the run ends. That is what lets a closed test resume.
- `correct` is `false` for a miss, whatever the screen then lets the learner do to put it right.
- A run's ID comes from `newId()` when the run starts. A run that has to resume after a reload, such as a test, rebuilds its question list from that ID, because nothing else is stored. The list is built from the run's ID and the log as it stood at the run's first answer, not the log as it is now, since the run's own answers change what review is due. The engine's `inputsForRun` works that out.
- An `end` says `completed` for a run nobody can fail, and `passed` or `failed` for a checkpoint or a test. A test with answers and no `end` by the close of its day has failed. Nothing is written for that.
- A log can hold an event whose `type` this build knows and whose run `kind` it doesn't, written by a newer build. Review counts such an `answer` like any other, because a miss is a miss wherever it happened, so `Store.events` has to hand it over. A rule that reads by run kind, such as the streak or a test try, skips a kind it doesn't know. The `Run` type lists only the kinds this build writes.

The two kinds are enough for the rules to work out everything else:

| The rule needs | It reads |
|---|---|
| The day's lesson for the streak | an `end` event on that `day`, by run kind |
| A missed day, a freeze used or earned | the days that have such an `end`, in date order |
| A test try used today | an `answer` in a `test` run for that section with that `day` |
| Where to resume a test | how many `answer` events the run has |
| A checkpoint's score | the run's `answer` events, sorted with `SkillOf` |
| What review is due | every `answer`, by `questionId` and `day`, whatever its run |
| The first visit is over | an `end` for the `warmup` run |

```ts
import { newId } from './events';
import type { ProgressEvent, Run } from './events';
import { questionId } from './question-id';
import type { Store } from './storage';

export function missThenFinish(store: Store): readonly ProgressEvent[] {
  const run: Run = { kind: 'lesson', id: newId(), section: '1', lesson: '1.2' };
  const miss = store.record('theory', { type: 'answer', run, questionId: questionId('spellChord', 'C', '1'), correct: false });
  const end = store.record('theory', { type: 'end', run, result: 'completed' });
  // The store stamped both. A screen never sets id, day, or at.
  return [miss, end];
}
```

## The storage document

File: `storage.ts`.

```json
{ "version": 1, "courses": { "theory": { "events": [] } } }
```

- The document is keyed by course and holds events. Nothing worked out from events is stored: no streak, no freeze count, no attempts. Two tabs then have nothing to disagree about except which events exist, and merging settles that.
- Merging two documents is the union of their events by `id`. Events never change, so where both sides hold an ID either copy will do. Merging the same document twice changes nothing.
- A merge keeps what it doesn't understand: a course this build has never heard of, and an event whose `type` it doesn't know. An older tab must not erase what a newer one wrote. The stored text carries those events through every write, and `Store.events` leaves them out, so the rules only ever see the two types they know.
- A merged log is ordered by `day`, then `at`, then `id`. Inside one day `at` can run backward after a clock change, so rules count a day's events and don't lean on their order.
- A backup code is this same document, compressed and encoded as text. Restoring one is a merge.
- The text sits under `STORAGE_KEY`. A document that won't parse moves to `UNREADABLE_KEY`, the app starts fresh, and `Store.problem()` says `unreadable`.
- A document whose `version` is higher than `STORAGE_VERSION` belongs to a newer build. This build doesn't rewrite it.
- A failed write sets `Store.problem()` to `write-failed`. The events stay in memory and go out with the next write that works.
- Plain JSON of this shape runs near 200 bytes an event, about 1.9 MB for two years of one lesson a day. The same log compressed and base64-encoded is about 0.27 MB. So the text the store writes should be the compressed form a backup code uses, not plain JSON.

### The backend

`StorageBackend` holds text under a key. On the web it wraps `localStorage`. In a native shell it is a file the app owns, which is why every method is async. `watch` reports another tab's write, and a backend with one writer leaves it out.

```ts
import type { StorageBackend } from './storage';

/** Enough of a backend for a test. */
export function memoryBackend(): StorageBackend {
  const texts = new Map<string, string>();
  return {
    read: (key) => Promise.resolve(texts.get(key) ?? null),
    write: (key, text) => {
      texts.set(key, text);
      return Promise.resolve();
    },
  };
}
```

### The store

`Store` is what a screen sees. `record` stamps the event and returns it at once, so a screen's timing never waits on storage. The write starts right away, inside a lock that covers the whole read, merge, and write. Where the browser has no Web Locks, the store keeps the events it wrote in memory and merges them back in on every `watch` call and before every write.

The host mounts no screen until the store has loaded.

## Controllers

File: `controller.ts`.

A screen is a module with one export, `mount(el, ctx)`. It builds the screen inside `el`, synchronously, and returns `dispose`.

`ctx` supplies:

| Field | What it is |
|---|---|
| `route` | The route this screen was mounted for, with its params. |
| `nav` | `go`, `back`, and `href`. Routes are data. |
| `store` | Saved progress: `today`, `events`, `record`, and `settled`, `problem`, `subscribe` for a screen that shows whether saving worked. |
| `clock` | `now`, `elapsed`, and the timers `after`, `every`, `frame`. |
| `sound` | `wake`, `awake`, `now`, `hush` today. The piano and the cues join it with the sound port. |
| `live` | The page's one live region. |
| `haptics` | Touch feedback. Does nothing on the web. |
| `reminders` | The daily reminder. Does nothing on the web. |
| `signal` | Aborts when the screen is disposed. |

A controller may not:

1. Read or change the document outside `el`. It may create elements to put inside `el`. It may listen on `window` or `document` only with `{ signal: ctx.signal }`.
2. Touch `location` or `history`, or build an address by hand. A route is a name and text params. The router alone decides what address a route gets, so a screen works the same under a hash address, a path address, or a native shell's own address. A link gets its `href` from `ctx.nav.href`.
3. Call `setTimeout`, `setInterval`, `requestAnimationFrame`, `Date.now`, `new Date()`, or `performance.now`. All of time comes from `ctx.clock`, so a test can drive it by hand.
4. Touch `localStorage`, `sessionStorage`, IndexedDB, or cookies. Progress goes through `ctx.store`.
5. Make an `AudioContext` or an audio element. Sound goes through `ctx.sound`, and a tap handler calls `ctx.sound.wake()` itself.
6. Call `navigator.vibrate`, the Notification API, or a native plugin. Those are `ctx.haptics` and `ctx.reminders`.
7. Do anything when the module is imported: no listener, no timer, no sound setting, no state at module scope. Two mounts of one module share nothing.
8. Act after an `await` without checking `ctx.signal.aborted` first. A font or a sample that loads after the screen is gone changes nothing.
9. Hold lesson content. Questions and words come from course data through the engine.

Teardown is split in two. When the host disposes a screen it calls the screen's `dispose`, then aborts `ctx.signal`, cancels everything started through `ctx.clock`, hushes `ctx.sound`, and empties `el`. `dispose` undoes what `ctx` never saw, such as an observer or an object URL. Calling `dispose` twice is safe.

Every controller passes a remount test: mount it, dispose it at three points partway through its sequence, mount it again. Afterward no timer, listener, frame, sound, or element outside `el` is left, and the second run matches the first.

```ts
import type { Mount } from './controller';

type Here = { readonly name: 'lesson-end'; readonly params: { readonly lesson: string } };
type Any = Here | { readonly name: 'home' };

export const mount: Mount<Here, Any> = (el, ctx) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Continue';
  el.replaceChildren(button);

  const goHome = () => {
    ctx.sound.wake();
    ctx.haptics.tap('light');
    ctx.nav.go({ name: 'home' }, { replace: true });
  };
  button.addEventListener('click', goHome);
  window.addEventListener('keydown', (event) => { if (event.key === 'Enter') goHome(); }, { signal: ctx.signal });

  const cancel = ctx.clock.after(600, () => ctx.live.say(`Lesson ${ctx.route.params.lesson} done.`));

  return () => {
    cancel();
    button.removeEventListener('click', goHome);
  };
};
```

## Who builds on what

- `src/core` imports nothing from the rest of `src`. A test holds that.
- The engine imports `day.ts` and `question-id.ts`, and reads the event types from `events.ts`. It never touches storage. Course data under `src/courses` imports only the engine. `tests/engine/boundaries.test.ts` holds both.
- The progress rules import all of core. They take what they need from the engine as arguments, such as `SkillOf` and a section's lesson IDs, so the two can be built at the same time without importing each other.
- Screens import the types in `controller.ts` and reach everything else through `ctx`.

## Choices made here

`DESIGN.md` doesn't settle these. Each can change, at the cost named.

1. **The log has `end` events as well as answers.** The streak needs to know a lesson was finished, and that can't be read from answers alone without the lesson's question list. Dropping `end` means storing that list or the result somewhere else.
2. **An `end` stores its result.** A checkpoint or test result is written as shown to the learner, so a later change to a pass rule doesn't rewrite history.
3. **Every event names its run in full**, kind and section and lesson, in place of pointing at a separate start event. Events then stand alone. It costs bytes, which compression takes back.
4. **Sections and lessons are named by ID text, not by position**, so reordering lessons doesn't change what an old event means.
5. **A test and a practice lesson belong to a section.** The card a test is taken on is that section's card.
6. **Event IDs are random**, 12 characters. No device ID and no counter, so two tabs never need to agree on anything to make one.
7. **`record` returns at once and the write follows.** Awaiting storage inside an answer's sound and motion would move timings that were tuned by ear.
8. **The backend is async** because a file in a native shell is.
9. **A route is `{ name, params }` with text params**, and each step that adds screens adds its routes to the union. Nothing here picks hash addresses over path addresses.
10. **The host does the common teardown**, and `ctx.signal` exists so a listener outside `el` can't outlive its screen.
11. **`Sound` has no voices yet.** They join with the sound port, when their real signatures are known.
12. **A merge keeps unknown courses and unknown event types, and a newer `version` is never rewritten.**
13. **The stored text should be the compressed form.** The progress rules' size test decides. The engine has no stake in it: it reads events the store has already loaded.
14. **An answer from a run kind this build doesn't know still counts for review.** Dropping it would hide a miss. The cost is that the store can't filter events by the `Run` type alone.
