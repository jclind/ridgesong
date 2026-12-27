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
- `lastStoredDay(document)` is the latest `day` of a readable event in a course this build has. Unknown courses and unreadable events stay stored but do not hold today ahead. `COURSE_IDS` in `storage.ts` lists the courses this build has, and a test keeps it matched to the course registry. The learner's name is in no course, and its day is no part of this: a name given on a device whose clock runs ahead moves no day of progress.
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

The layout is `v<version>:<kind>:<part>:<part>...`, such as `v1:spellChord:C:1`, `v1:nameChord:F#m:7-m7b5:hear`, or `v2:nameChord:C:4:hear:wide`. The kind is camelCase. A part is letters, digits, `#`, `.`, `_`, and `-`, with no colon and no space, and it starts with a letter, a digit, or `#`.

- One ID names one question. The engine rebuilds the whole question from its ID, with no stored pool.
- An ID is for good. It sits in saved events and in backup codes, so a shipped ID never comes to mean a different question. A question that changes gets a new kind or a new version.
- Review tracks a family of questions, and the engine's `reviewKey` names a question's family from its ID. Most families are one question, named by its ID. A chord heard is one family in any key and any spacing, a chord's low note one in any key and any spacing, and a note heard one in any key and either octave, because the ear is asked the same thing each time. Hearing a chord and seeing it are separate families on purpose, and so is a chord built in one key and in another. An ID from before families counts in the family it names, so no saved answer is left out. An ID this build can't rebuild into a question is a family of its own, whatever it looks like: a version or a shape this build doesn't write, or a key, a chord, or a spacing it doesn't have.
- A build writes more than one version. `questionId` writes version 1 and `questionIdAt` a named version. Version 2 holds a heard chord with its spacing, such as `v2:nameChord:C:4:hear:wide`, a low note whose chord is spaced `mid` or `wide`, such as `v2:hearBass:C:4:mid`, and a note heard in the octave under middle C's, such as `v2:hearNote:C:5:low`. A low note's `low` spacing and a note in the octave from middle C stay version 1, so no two IDs sound the same notes. A version 1 ID is never rewritten as a version 2 one.
- IDs are unique within a course. The course is the log's key and is not part of the ID.
- A build can meet an ID it doesn't know, from a newer build's backup code or a retired kind. `parseQuestionId` returns `null` only for text that isn't laid out as an ID. Code that rebuilds questions skips an ID it can't rebuild and never throws on one. The event stays in the log.
- The practice rules sort questions into skills. The engine owns the skill names and exports a `SkillOf` function. The rules take it as an argument.
- The kinds that exist, and the parts each one's ID holds, are listed in `src/engine/README.md`.

## Events

File: `events.ts`.

A course's log holds three kinds of event. A `start` is the list of questions a run asks, saved once. An `answer` is one question settled. An `end` is one run finished. A run is one sitting: the warm-up, a lesson, a checkpoint, a review lesson, a practice lesson, or a test try. A fourth kind, `name`, is the learner's name. It is in a log of its own and no rule of progress reads it: see The learner's name below.

Every event carries three fields the store adds at the moment it happens:

- `id`, 72 random bits from `newId()`. Merging goes by it.
- `day`, the effective local date from `dayOf`.
- `at`, the device clock in epoch milliseconds, kept raw beside `day` even when `day` was held at the last stored date.

Rules:

- Events are facts. Nothing edits or removes one.
- An `answer` is recorded the moment the answer is given, not when the run ends. That is what lets a closed test resume.
- `correct` is `false` for a miss, whatever the screen then lets the learner do to put it right.
- An `answer` says what was given when the screen knows, in `given`: the tile or name picked as `{ label }`, the tiles picked for a change named by ear or a chart that is moved as `{ labels }`, one for each chord or bar in order, or the keys pressed as `{ keys }`, MIDI numbers in the order picked, one list for each chord of a change as first checked, up to the chord that settled the question. A fix played after a miss is not in it. `ms` is the time from the question showing to its answer. Both are optional: answers saved before them have neither, and the first visit's "play the first three notes" has neither. A rule that reads `given` goes through `givenOf`, which returns `null` for a shape this build can't read. Nothing reads either yet. They are kept because history can't be filled in later: what a learner confuses, in which key, and how long they hesitate.
- A run's ID comes from `newId()` when the run starts.
- A run saves its question list in one `start` event when its first question shows: each question's ID, and for a question answered on tiles, the tiles in the order shown. A run picked back up after a reload asks that list, whatever the day, the clock, the log, or the build has done since. The lesson and the first visit write one so far. Each later run kind writes one from the step that builds its screen.
- The first visit is the exception. Its questions and their words are fixed course data, so a visit picked back up in a newer build asks that build's questions, and an answer already saved for one of them still counts.
- A run has at most one `start`. A screen that finds one for its run never writes another.
- A `start` whose list holds a question this build can't rebuild, such as one from a newer build, is not used. The same holds when its choices cannot be drawn by that question in its presentation, repeat, have fewer than `FEWEST_CHOICES` tiles, or omit a right answer. A phrase that finds home must keep both endings. The screen builds the list the older way, below, and saves nothing over it.
- A run with no `start`, written by a build from before it, rebuilds its list from its ID and the log as it stood at the run's first answer, not the log as it is now, since the run's own answers change what review is due. The engine's `inputsForRun` works that out. It draws its line by stored day and clock time, so an answer from another run stamped in the same millisecond, or a clock set back during the run, can move a question. Nothing saved is lost either way.
- A list is built when the screen opens and saved when its first question shows. A teaching screen left open across midnight saves the list built the day before. Review then runs a day behind for that one sitting, which is all it costs.
- An `end` says `completed` for a run nobody can fail, and `passed` or `failed` for a checkpoint or a test. The screen works the result out and writes it, and every later rule reads it, so a change to a pass rule never rewrites a result a learner was shown.
- Two tabs can each start a test try before either has an answer. Once as many of the day's tries are decided as the rule allows, a try still open in another tab can't go on: `testStatus` says `used`, and the screen holding the open try asks it before recording each answer.
- A test try is one `test` run, and it belongs to the day of its first answer. Only answers given on that day count toward it. With no `end`, a try has failed at the miss that ends the test, has passed once every question is answered, and has failed when its day closes with questions left. Nothing is written for that last case.
- A log can hold an event whose `type` this build knows and whose run `kind` it doesn't, written by a newer build. Review counts such an `answer` like any other, because a miss is a miss wherever it happened, so `Store.events` hands it over. A rule that reads by run kind, such as the streak or a test try, skips a kind it doesn't know. The `Run` type lists only the kinds this build writes, so an event from `Store.events` can carry a `run.kind` outside it. `isRunKind` says which is which.

The three kinds are enough for the rules to work out everything else:

| The rule needs | It reads |
|---|---|
| The day's lesson for the streak | an `end` event on that `day`, by run kind |
| A missed day, a freeze used or earned | the days that have such an `end`, in date order |
| A lesson done and its stop inked | an `end` for that lesson's run: `completed`, or `passed` for a checkpoint |
| A test try used today | a `test` run for that section whose first `answer` has that `day` |
| Where to resume a test | how many `answer` events the run has on its own day |
| A checkpoint's score | the run's `answer` events |
| What review is due | every `answer`, by `questionId` and `day`, whatever its run |
| The questions of a run picked back up | the run's `start` |
| The first visit is over | any `end`, from any kind of run |
| Where the first visit stands | the `answer` events of its `warmup` runs |

```ts
import { newId } from './events';
import type { ProgressEvent, Run } from './events';
import { questionId } from './question-id';
import type { Store } from './storage';

export function missThenFinish(store: Store): readonly ProgressEvent[] {
  const run: Run = { kind: 'lesson', id: newId(), section: '1', lesson: '1.2' };
  const asked = questionId('spellChord', 'C', '1');
  const start = store.record('theory', { type: 'start', run, questions: [{ id: asked }] });
  const miss = store.record('theory', { type: 'answer', run, questionId: asked, correct: false });
  const end = store.record('theory', { type: 'end', run, result: 'completed' });
  // The store stamped all three. A screen never sets id, day, or at.
  return [start, miss, end];
}
```

## The learner's name

File: `name.ts`.

The name is the one thing saved that is about the person and not their playing. A learner types it on the You page. It is kept as events, so everything that holds for an event holds for it with no rule of its own: it is saved inside the tap, it merges by ID, a backup code carries it, sync sends it, and deleting the account takes it off the server.

```json
{ "id": "…", "day": "2026-12-26", "at": 1798300800000, "type": "name", "name": "Sam", "edit": 1 }
```

- A name is a `name` event in the log called `learner` (`LEARNER_LOG`), which sits beside the courses in the stored document and is no course. A build from before names carries that log as it carries any course it has never heard of, and an event type it doesn't know, so it loses no name and shows none.
- Nothing edits or removes a name event. A new name is a new event. An event whose `name` is empty takes the name away.
- `name` is trimmed and holds at most `NAME_LIMIT` characters, 24, counted as a reader counts them: `Intl.Segmenter` says where each ends, so a letter with its accent, a flag, a face with its skin tone, or a family is one, and none is cut in half. It also holds at most `NAME_CEILING` code points, 64, since one character can be many. The badge's initial is the first character counted the same way. Where a browser has no `Intl.Segmenter`, the characters are worked out by hand: a mark, a joiner, a skin tone, a tag, and the second letter of a flag stay with what comes before them. That keeps an accent, a flag, a family, and a waving hand whole. It knows nothing of scripts whose letters join in other ways, and counts code points there. The field has no `maxlength`, which a browser counts in units of text and cuts a pasted flag in half by. It is any script, and nothing else about it is checked. `cleanName` makes text into a name that way, and `typedName` cuts what a field holds the same way while it is typed, so the field stops where the name does.
- Whether a stored name counts goes only by what every device agrees on: it is text with no space around it and at most `NAME_CEILING` code points. It never goes by the count of characters, since two browsers can count a flag or a family differently, and a name one of them saved has to be a name on the other. The 24 limit what the field takes and what `rename` saves, and nothing that is read.
- The name is text everywhere: on the page, in a field's value, in a label, and in anything said to a screen reader. It is never read as markup.
- The newest edit stands, on every device. `edit` is one more than the highest the device had seen when the edit was made, and the highest stands. So an edit made after another always beats it, whatever either clock said: a clock set back, or two devices whose clocks disagree, can't bring an old name back. Two edits made on two devices that had not met carry the same count, and then the later one stands by the log's own order, `day`, then `at`, then `id`. `newestName` works it out, and every device that holds the same events picks the same one.
- An entry that is not laid out as a name counts for nothing and is carried on like any entry this build can't read: a name with space around it or more than 64 code points, an `edit` that is no whole number from 1 to `EDIT_LIMIT`, a day or a time no clock gives. An edit at `EDIT_LIMIT`, which only an edited code holds, ties with the edits after it, and they go by the log's order.
- `Store.name()` is the name that stands, or empty text. `Store.rename(text)` cleans the text and records the event, the way `record` does: journal first, then the document. It records nothing when that is the name already, and returns the name that then stands. `Store.events` never hands a name over, for any log.
- A name's `day` is no day of progress. `lastStoredDay` leaves the `learner` log out, so a name given on a device whose clock runs ahead moves no "today", spends no freeze, and holds no later event to its day, on that device or any other. A build from before this rule counts a name's day like any other.
- The Backup code page counts a name as something saved: a device that holds only a name has a code to copy.
- With no account the name stays on the device and is sent nowhere. With one it goes to the server as an event like any other, as a document under `learners/{uid}/events` whose course field says `learner`. The rules in `firestore.rules` did not change for it, and `tests/sync/rules.emulator.ts` holds that they take it. Signing out leaves it on the device. Deleting the account deletes it from the server with every other event, and leaves it on the device.
- Nothing else reads the name: no report carries it, and no page but You shows it.

`tests/core/name.test.ts` holds the rules, `tests/store/name.test.ts` the store's side, two devices and a backup code among it, and `tests/account/session.test.ts` the account's. `tests/fixtures/progress/2026-12-named` holds saved progress with a name as the build of its day wrote it, and `tests/progress/lineage.test.ts` reads the name from it under every later build.

## The storage document

File: `storage.ts`.

```json
{ "version": 1, "courses": { "theory": { "events": [] }, "learner": { "events": [] } } }
```

- The document is keyed by course and holds events. `learner` is the one key that is no course: the log of the learner's name. Nothing worked out from events is stored: no streak, no freeze count, no attempts, and no name apart from its events. Two tabs then have nothing to disagree about except which events exist, and merging settles that.
- Event IDs are unique across the whole document. Merging two documents is the union of their events by `id`, across all courses. Where both sides hold an ID, the copy already held wins. Reading a document keeps the first occurrence of each ID. Merging the same document twice changes nothing. A containment check counts an ID anywhere in the document, even when another tab holds its copy under another course.
- A merge keeps what it doesn't understand: a course this build has never heard of, and an event whose `type` it doesn't know. An older tab must not erase what a newer one wrote. A build from before step 8 keeps a `start` this way, and reads the run's list the older way. The stored text carries those events through every write, and `Store.events` leaves them out, so the rules only ever see the three types they know.
- An entry of a known type that isn't laid out as that type, such as an answer with no day or a lesson run with no lesson, is carried the same way and left out the same way. So is one whose day is outside 1970 to 2999 or whose `at` is past what a `Date` holds, which no phone's clock gives and only an edited code can: a streak counted from the year 100 would take seconds, and 9999-12-31 has no day after it. Such a day doesn't count toward today either. An entry with no `id` can't be merged, and it is dropped.
- A merged log is ordered by `day`, then `at`, then `id`. Inside one day `at` can run backward after a clock change, so rules count a day's events and don't lean on their order.
- The stored text is `rs1.` followed by the document as JSON, compressed with raw deflate and written in URL-safe base64. A backup code is that same text. Plain JSON is still read, and a browser with no `CompressionStream`, or one whose `CompressionStream` refuses raw deflate, writes it. A new layout gets a new prefix.
- Restoring a backup code is a merge. Events dated more than two days after the device's real local date are left out, as the server refuses them. An old date is taken: a device whose clock was once far behind made it honestly. This does not change dates already saved on the device. Whitespace inside a pasted code is ignored. `Store.restore` says how many events the code added, and refuses text that is no code and a code from a newer build. It also refuses, as no code, text longer than `RESTORE_LIMIT` (16 MiB) or text that unpacks to more than that, so a small pasted text can't unpack into all of a phone's memory. The store's own text is read with no such limit: a long log is never taken for a damaged one. A page that found a newer build's text writes nothing, so a code restored there is kept only until the page closes, and About asks for a reload and the code again. Only a later layout's prefix is a newer build's: `rs0.` is no code.
- The text sits under `STORAGE_KEY`. A document that won't parse moves to `UNREADABLE_KEY`, the app starts fresh, and `Store.problem()` says `unreadable` until the page is closed. If the copy under `UNREADABLE_KEY` can't be written, the unreadable text is not written over.
- A document whose `version` is higher than `STORAGE_VERSION` belongs to a newer build. This build reads what it can of it and never rewrites it. `Store.problem()` says `newer-build`, and events recorded in that page wait in the journal, where a build that can write the document finds them. Text with a later prefix, `rs2.` and up, is a newer build's too, and so is a document with a later `version` in a layout this build can't read. Neither is damaged, so neither is moved to `UNREADABLE_KEY` or written over. A newer build's text that `watch` hands over counts the same for the life of the page, even when the key reads older, since in the app it can be the one copy the newer build wrote. Once a newer build's text has been read, an earlier write failure is no longer what `problem()` says. A backup code from a page that found a newer build's text gone again carries this build's version.
- A failed write or a failed read sets `Store.problem()` to `write-failed`. The events stay in memory and go out with the next write that works. Nothing is written when the read failed, since that write would be blind. A compressed document in a browser that can't decompress is left alone the same way, and so is one that `watch` hands over, for the life of the page.
- The size test, `tests/store/size.test.ts`, builds two heavy years: a lesson or review lesson every day, a second sitting on one day in three, a test try a week. Every sitting saves its question list too. That is 15,884 events, 3.19 MB as plain JSON and 0.56 MB as stored. The test fails past `STORED_LIMIT`, 1,000,000 characters, and it also fails if plain JSON would have fit, because then the compression is no longer earning its place.

### The journal

Compressing the document takes about 25 ms, and a phone can close the app inside that time. So an answer is saved twice: at once and alone in the journal, then with everything else in the document.

- `record` writes the new event under `JOURNAL_PREFIX` followed by the event's ID before it returns. The text is plain JSON, `{ "version": 1, "course": "theory", "event": { ... } }`, a few hundred characters. Nothing waits on that write.
- One key holds one event. Two tabs never write the same key, so the journal needs no lock, which matters because no lock can be taken inside a tap.
- An entry is removed only after a save of the document that holds its event is confirmed: the backend's `write` of that document resolved, or a read found the event already in the stored text. An event recorded while a save was in flight keeps its entry until a later save holds it.
- Every read, merge, and write starts by reading the journal entries the page has not seen, and merges them by event ID like any other events. So a page that loads finds what a page that died left, and a tab that is open finds another tab's unsaved events at its next save.
- A page can die at any point. Before the journal write, the answer was never given as far as storage knows. After it and before the save, the next page finds the entry and saves it. After the save and before the entry is removed, the next page finds an event the document already holds, merges it to nothing, and removes the entry.
- A tab may remove another tab's entry, by the same rule: only for an event its own confirmed save held.
- Entries are removed after the lock is let go. One key holds one event, so removing it needs no lock, and a slow removal holds nobody up.
- Text under the prefix that is no entry this build can read, such as one with a later `version`, is left where it is and never read as events.
- A journal that can't be written, or read, or cleared stops nothing. The event is in memory and the save of the document follows as before. A removal that failed is tried again after the next confirmed save.
- "Saved inside the tap" is as true as the backend is synchronous. `localStorage` is. What the browser does between `setItem` returning and the bytes reaching the disk is the browser's.

### The backend

`StorageBackend` holds text under a key. On the web it wraps `localStorage`. In the iOS app it writes `localStorage` first, which is stored before `write` returns, and copies every write to a file the app owns, because iOS can clear a web view's storage when the phone runs short of space and never clears the app's files. A key `localStorage` has lost is read back from its file, and a file that is there but can't be read rejects, so nothing is written over it blind. A save is confirmed once both copies have it. WebKit puts `localStorage` on disk a moment after the call, so after a kill the file can be the newer copy, and after a file write that failed it is the older one. So when the two differ at open, the store reads the file, `localStorage`'s text goes to the store through `watch`, as another writer's would, and the two merge by event ID. The file is the copy that lasts, so until a write puts the merged text in both, it is what a save is confirmed against, and a read of the key rejects while the file can't be read. A missing file is given `localStorage`'s text at open. The file is why every method is async. `watch` reports another tab's write, and a backend with one writer leaves it out.

- A write is whole or not at all. A reader never finds half of a text. A file backend writes a new file beside the old one and renames it over, because the system can stop the app partway through a write.
- Where the storage allows it, the text is stored before `write` returns, not only before its promise resolves. The journal leans on that.
- `keys(prefix)` lists the keys that start with a prefix, and `remove(key)` takes one away. The journal is the only user of both. Removing a key that isn't there is not an error.
- `watch` passes the text the other writer stored when the backend knows it, as a `storage` event does. A third writer may have replaced that text by the time anyone reads the key, and the events in it are still wanted.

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
    keys: (prefix) => Promise.resolve([...texts.keys()].filter((key) => key.startsWith(prefix))),
    remove: (key) => {
      texts.delete(key);
      return Promise.resolve();
    },
  };
}
```

### The store

`Store` is what a screen sees. `record` stamps the event, puts it in the journal, and returns it at once, so a screen's timing never waits on storage. The write of the document starts right away, inside a lock that covers the whole read, merge, and write.

The store never forgets an event it has seen, whether it read it, recorded it, restored it, or was handed it by `watch`, and it merges all of them into every write. On every `watch` call it takes in the text it was handed, reads the stored text again, and writes only if that text lacks an event it knows.

A save waits `LOCK_WAIT`, two seconds, to be given the lock. A save takes tens of milliseconds, so a wait that long means the lock is not coming. Then the save goes ahead without it, under the rules below, and so does every later save until that request is granted. Two ways this happens: a tab is frozen in the background while it holds the lock, and a page is reloaded while it holds the lock and another tab waits. In the second, Chrome 158 keeps the old page for the back button, drops its hold when the new page asks, and then grants the lock to nobody: `npm run check:browser` runs that case. The journal means nothing recorded in those two seconds can be lost.

Where the browser has no Web Locks, or the lock doesn't come, three things stand in for it:

- Just before it writes, the store reads the text once more. If the text changed while the document was being compressed, the write gives way and the whole pass runs again on the new text. After five in a row it writes anyway, unless the text it read is a newer build's. This is also what keeps a newer build's text from being written over when it appears between the read and the write. A page that holds the lock does this too, because the lock no longer proves nobody else wrote: a tab that stopped waiting may have saved while this page sat frozen with the lock.
- An event one tab overwrote goes back as soon as that tab hears of the write, and at its next write even if it never hears.
- If the tab that wrote the event has closed, the tab that overwrote it still gets the event from the text `watch` handed over, and writes it back.

What is left is two tabs that both write in the instant between that last read and the write, where the one overwritten then closes before it hears and the other's backend passes no text. No browser that lacks Web Locks is in that position with `localStorage`, since its `storage` event carries the text.

The journal narrows this further. Two tabs that each record before either starts its save find each other's events in the journal, and neither write drops anything. The order above still happens when one tab read the journal before the other recorded, and the three things above repair it as they did.

A subscriber that throws stops nothing. The other subscribers are still called, the write still starts, and the error goes to `onError`, which by default throws it again from a timer so the page's own error handling sees it.

The code is in `src/store`: `createStore` takes the backend, the clock, and the locks, and `openWebStore` wires the browser's own. `openWebStore` takes another clock in place of the device's, for a scripted run that moves the date.

`name` and `rename` are the learner's name, above. `rename` is the one other way an event is recorded, and it goes the way `record` goes.

`carried` and `merge` are for sync. `carried` hands over every stored event of every course as it was stored, the ones this build can't read among them, so a newer build's events reach the learner's other devices. `merge` takes events from elsewhere by ID, the way `restore` takes a code: it reads them as a stored document is read, leaves out an entry with no ID or no course, saves the rest, and says how many were new. Called while a write has failed, it tries the write again, so events it was handed before and holds only in the page get saved.

The store is the only code that writes saved progress, with one exception outside the shipped app: the state seeder in `src/dev` replaces it with text the store itself wrote to memory. A production build does not hold the seeder.

The host mounts no screen until the store has loaded.

## Sync

Files: `src/sync`, and `firestore.rules` at the root of the repo.

Sync puts a learner's events on a server, so every device signed in to one account holds the same log. Events never change and two logs merge by event ID, so sync is that merge with the server as the other side, and adds no kind of data. Nothing is sent until a learner signs in.

What is on the server:

- Each event is one document, `learners/{uid}/events/e{id}`, holding its course as `c`, its day as a number as `d`, the event as JSON text as `e`, and the moment the server took it in as `t`. The event goes as text because Firestore holds no list inside a list, and an answer's `keys` is one. Text keeps every event as it was, one this build can't read included. The `e` before the ID is there because Firestore keeps IDs of the shape `__x__` for itself, and an event's ID can have that shape.
- The rules let a learner signed in with Apple (`apple.com`) read and add only their own events. Nothing of an event but its server stamp is changed in place: sending an event the server already holds is let through only when it sends the same course, day, and text, so a device that lost track of what it sent can send it again. The event gets a new stamp, and other devices read it once more. A learner may delete their own events, which only Delete account does, through `eraseEvents`. The web config is public, and the rules are what protect the data.
- Deleting an account is one way from the moment it is marked. The mark is `leaving/{uid}`, which Delete account writes before it erases anything. It holds `at`, the server's time, and nothing else. Once it is there the rules let nothing be added to the account's events by anyone: no new event, no event sent again, and no name. A device that is still signed in holds a token that is good for up to an hour, and with the mark it can put nothing back while the events are erased or after the account is gone. The events can still be read and deleted by the learner's devices, which is how any of them finishes the delete.
- Only the learner writes the mark, once, and only within five minutes of signing in, read from the token's `auth_time`. A delete always is, since it shows the way in again first. A device left signed in can't mark an account, which it could not go on to delete. Nobody changes the mark and nobody removes it: there is no rule for either, so an account that is marked can only be finished deleting. The rules hold no day on which a mark stops counting. The learner's devices may look for the mark, with a `get`, and nobody may list marks. `markLeaving` and `isLeaving` in `firestore.ts` write it and look for it, and `tests/sync/rules.emulator.ts` holds each of these.
- A mark is what stays on the server after a delete: a document named by the account's ID, holding the time it was written, and no name, no progress, and nothing of Apple's. A TTL policy on `at` clears it. The policy is the only thing that takes a mark away, so its offset is also how long an account whose delete never finished stays marked.
- The mark costs one read for each push, however many events the push carries, since only adding to the events asks the rules about it. A page also looks for it once as it starts sync for an account, and once each time its sync is refused. Reading events costs nothing more.
- The rules refuse a day more than two past the server's own. A device with its clock set ahead holds itself to that day, as the days rule says, and without this every other device would be held to it too. Its events stay on it until the day comes. There is no lower day bound: a device clock set back before its first event can write an old day. A carried event with no real day uses `0`.
- The rules take only an ID made of the characters `newId` uses, up to 48 of them, a course of up to 64 UTF-8 bytes, and a text of up to 65,536 UTF-8 bytes. `Remote.weigh` says the same of an event before it is sent, and an event that can't go is never sent, so it can't stand in the way of the rest. Only a restored code or another build makes one.
- A document the app didn't write, whose ID or day is not its event's, is read as no event.

How a sync goes:

- A sync pulls first, then pushes. A pull merges what it reads through `Store.merge`. A push sends what `Store.carried` holds that the server doesn't, in batches of at most `PUSH_BATCH` events and `PUSH_WEIGHT` bytes of event JSON on Firestore. The store stays the only code that writes saved progress.
- Sync pulls and pushes when it starts and when the entry asks it to, and pushes after every change to the store. One runs at a time, a sync asked for while one runs gets a step of its own after it, and with `locks` one runs at a time across the device's tabs, whatever their account, so a second tab starts after the first has written down what it sent. A pull's own merge asks for no push of its own: the push that follows it is the one. A lock that isn't given within `LOCK_WAIT`, or can't be asked for, is gone without, at the cost of an event sent twice.
- The remote is Firestore Lite, which asks the server each time and keeps no queue. The full client holds a write until the network is back and never says it failed. The device's own log is the queue. A request that takes longer than `TIME_LIMIT` counts as offline. Lite names a failure by its HTTP status alone: no answer and a 500 are both `offline` here, and every 400 it has no name for is `refused`.
- When the server refuses a push, sync pulls, to see that the account itself is not what is refused. If a storage wait skips the pull, the push leaves a refused batch whole, does not retry the refused list, and asks for no extra pull. Otherwise it halves the batch until each refused event stands alone, sends the rest, and says `refused`. Before it writes the refused events down it reads from the server once more: a sign-in that ended after the pull has every event refused, and then nothing is held against them. It looks into at most `REFUSALS` refusals in one push, so many refused events are found over a few visits, and the events behind them wait until then. At the first sync of a visit, and again at the first one asked for once `RETRY_MS` has gone by, the ones refused before are sent again the same way after the new events, so one whose day has come goes though another never will. A visit in the app can last for days, and a sign-in that ended for one push and was back before that read marks good events refused: they go at the next try. An event refused again goes to the back of the list, so a try cut off at `REFUSALS` starts with the others next time. A try gets through about thirty refused events, so one whose day has come waits a try for each thirty that stand before it. When the read that follows a try fails, the sign-in was what was refused, and the try doesn't count. One that came down from the server, that another tab sent, or that can no longer be sent, leaves the list.

What sync keeps, under `ridgesong.sync.` and the account's ID in `localStorage`. None of it is saved progress:

- `sent`, the ID of every event it knows the server holds: pulled and saved, or pushed and confirmed. It is read again before every step, since another tab writes it too.
- `refused`, the ID of every event the server refused alone.
- `settled`, a place in the server's order. Every entry up to it is in the store, and the server will show nothing before it that it hasn't shown. A pull starts just after it. A page reads it once, when sync starts, and never takes another tab's: its own store may not have heard of that tab's events yet.
- `seen`, the newest stamp any pull has read, with the device's time when it read it.
- An entry is settled once it was read `SETTLE_MS` or more after its stamp, since two events the server takes in at nearly the same moment can show up out of order. Sync can't read the server's clock. It knows the least that clock can be: the newest stamp it has read, plus the time gone by on the device since. So a new entry is read on the next pull too, and after a minute never again, and a pull with nothing new reads nothing. Each page is judged by what was known when it was read. The entry hands sync `performance.timeOrigin + performance.now()` for its clock, which a changed device clock can't move while the page is open. A device clock that jumps ahead of the one that wrote `seen` can still settle an entry early on the first pull after, and then an entry the server shows late is not read until the log is pulled whole again. That is a clock set forward between two visits, or set back while one tab stays open and another opens: the older tab's clock is then ahead of the newer one's.
- A pull moves `settled` only past entries the store has saved. When the store says `write-failed` or `newer-build`, the pull says `failed`, the push still runs, and what was pulled is neither sent back nor written down as held.
- Lost or unreadable, what sync keeps is nothing known: the next sync pulls everything and sends only what the server lacks. When it names an event the store doesn't hold, the store lost its progress, and the next pull starts from the beginning. An ID still on neither side after that pull is forgotten.
- Sync trusts `sent`. If an account's events are removed on the server, the devices don't send them again. Signing out and deleting an account clear the account's key, with `forgetSyncMemory`.

What stays only in one sync, in one tab and one visit:

- `unsaved`, the IDs read in pull pages this sync's store could not save. They stay out of its pushes until a pull saves them. A later save outside a pull does not clear them. This list claims no saved progress and moves no cursor.
- `blockedAt`, the device time of a pull whose page could not be saved, or `null`. Pulls wait `RETRY_MS` from that time. A failed save starts the wait again. A clock set back makes the next try due and drops the old time, so a try that then fails for another reason starts no wait. A pull that saves clears the wait.
- Neither field is read from or written to sync memory. Old fields in that memory are ignored, with no version change. A reload, a new visit, or another tab starts with neither and pulls at once. If that pull cannot save, it starts its own wait.

A later save can put an unsaved page's events in the store without putting them in `sent`. After a reload the first sync pulls from `settled` before pushing, so it meets those events again and either saves them into `sent` or keeps their IDs in this sync's `unsaved`. A pull that fails, for any reason and at any page, skips that step's push, but a later store change can push before another pull reaches the event. A storage wait can also leave a previously unsaved event beyond the page this sync reached. Waiting for a lock or for a pull's answer cannot let a push pass it in the same sync, since steps run one at a time. Another tab can still push.

Such a repeat is harmless: Firestore writes to the same account and `e{id}`, and the rules accept only the same course, day, and JSON text. Only the server stamp changes, so the event may be read again and no event is lost. Different content is refused. A sign-in that ends between pull and push has the batch refused and changes nothing. The device's account is checked before every batch, and the server permits only the signed-in owner, so losing this list sends nothing to another account without the learner's agreement.

One device, one account:

- The account the device's progress has joined is one record, made once for the page by `webAccount`. Every sync it starts is handed that one, and the account reads, writes, and clears the same one. On the web it is `webSyncDevice` on `localStorage`, handed the window. In the iOS app the entry hands `webAccount` the app's own files, and the record is `backendSyncDevice` on them: `join` writes the file, a delete removes it, and `localStorage` never holds it.
- The web's record remembers the account only once it has read it, and a page that opened signed out reads it at no other time. So the page's record looks once as it is made, and `webAccount` reads it again each time the store changes. A `localStorage` cleared under any open page, signed in or not, has the account back by the time the store has saved its progress again, even when the try made at the clearing failed.
- In the app sync is always handed a lock: `pageLocks`, one the page keeps. The app has one page, so that is all the lock there is to hold, and unlike the web view's lock manager it can't be missing or refuse to answer. On the web the browser's lock manager is asked. A browser with none has no account, as under Accounts, so sync never starts there.
- `ridgesong.sync` names the account this device's progress has joined. It joins the first account that syncs it. On the web the key is in `localStorage`, beside saved progress, and `webSyncDevice` keeps it there. A `localStorage` cleared under an open page loses both, and the page's store saves its progress again from what it holds, so `webSyncDevice` remembers the account in the page and writes it again too: at its next read, and as soon as the page hears of the clearing when the entry hands it `window`. The entry makes one for the page. In the app the entry keeps it in the app's own files, with `backendSyncDevice` handed those files: iOS can clear `localStorage` and keep the files that hold saved progress, and a device that forgot its account while it kept its progress would join the next account to sign in. It is never handed the store's mirrored backend, which answers from `localStorage` first: after a file write that failed, or a `localStorage` rolled back, the two copies can name different accounts. A file takes longer to answer than `localStorage`, so in the app sync is always handed `locks`: without the lock, two accounts started together could both read no account and both write their own, and a sync stopped mid-write could write over the account that joined after it. For any other account sync does nothing and says `other-account`, since a merge into a second account can't be undone. The account asks the learner, writes the account there, and starts sync again, as Accounts below says. Sync reads the key before every step, and again before it merges a page or sends a batch, since another tab can hand the device to another account while a request is on its way. When the key can't be read or written, sync says `failed` and waits. A pull it couldn't start, or had to leave between two pages because the device was no longer this account's, is made by the next step that can. Deleting an account forgets the device's account on purpose, with the record's `clear`. `clear` is handed the account that was deleted and forgets only that one, so a device another tab has handed to somebody else since stays theirs. On the web it looks at the key and writes it with nothing in it, in one go. A key that is gone is a `localStorage` that was cleared, and the account is put back over it. A key with nothing in it is put back by no page, and every page that reads it or hears of it forgets the account too. In the app `clear` removes the file.

What sync says:

- A failed pull or push loses nothing. What the pages before a failure brought stays merged, and the next pull starts from the settled place. `Sync.problem()` says `offline` when the server didn't answer, `refused` when it said no, as for an account signed out or an event the rules won't take, and `failed` for anything else, and the next sync tries again. Whoever listens is told when the problem changes, and again each time the server refuses a pull or a push while the problem is `refused` as before: why the server refuses can change while what sync says of it does not, and the account looks into each one. A refusal that only stands, with nothing sent, tells nobody. A pull's failure stands until a pull goes through, whatever a push does in between. When `Store.problem()` says `write-failed` or `newer-build`, the pull stops after that page and says `failed`, the existing lasting-problem state. It keeps no place past that page. Pull requests in this sync wait `RETRY_MS` (one hour) before trying again, across focus and online events in the same visit. A failed save starts the wait again. Own answers may still go up while pulls wait. A reload, a new visit, or another tab pulls at once.
- `stop` ends sync where it stands. A request on its way finishes, and nothing is merged, sent, written down, or said after it.

Tests:

- `firebase/*` is imported only by `src/sync/firestore.ts` and the two files of `src/account` that sign a learner in, and nothing the entry imports outright leads to any of them, so the site loads none of Firebase until a learner signs in. `tests/sync/boundaries.test.ts` and `tests/account/boundaries.test.ts` hold both.
- `tests/sync/sync.test.ts` runs the loop against a server in memory, in `npm run check`, and `tests/sync/model.test.ts` plays it on random scripts in a world of devices, tabs, and accounts. `npm run stress:sync` plays as many scripts as it is asked for. `tests/sync/README.md` has the model's rules and what it leaves out. `npm run check:sync` runs the rules, the Firestore side, and the account on Firebase against Firebase's emulators, which need Java. It is not part of `npm run check`.

## Accounts

Files: `account.ts`, `src/account`, and `src/about/account.ts`.

An account is what starts sync. A learner signs in from the You page, or from the offer of an account after a lesson, and from then on their events go to the server and come back to every device signed in to the same account. Signing in is the only thing that sends anything: a learner who never does sends nothing anywhere, and the site loads none of the code that would.

Which builds have accounts:

- A build has accounts when the entry hands the shell one. A build gets one when it is built with a Firebase config, read from `VITE_FIREBASE_CONFIG` as JSON. Sign in with Apple is the one way in: Apple's window on the site, and the system's sheet in the app. The entry reads the config as one whole word, `import.meta.env.VITE_FIREBASE_CONFIG`, which the build replaces with the config's text or with nothing. With nothing the build drops the block, so a build with no config holds no Firebase code in any file. The live site is built with none.
- A deploy preview is handed a stand-in, below, and so is a dev build once its address asks for one. Until it does a dev build has none, so the browser checks see the app as a production build has it. A deploy preview built with a config has the real server's side too, and is on it only from its own try link, `?try=apple`, until any other link is opened. That link starts from nothing saved, and every other link is on the stand-in, so a link's made-up progress never reaches a real account. A page keeps the side it loaded, so when a link opened in another tab moves the preview to the other side, the page loads again. A link changes the key that says which side before it puts anything of the other side back to nothing. From the moment a page hears of the move, nothing else on it hears storage at all, so neither its store nor its device's account can write its own back onto the other side before the reload lands, and it loads neither side's server. A page the browser kept for Back or Forward heard nothing while it was away, and loads again when it is shown. A dev build is never handed the real server's side, whatever config its environment holds, and neither is a preview's build opened at any address but a preview's own.
- The site's Content-Security-Policy follows the build. `tools/headers.ts` makes it and the build writes it to `_headers`: with no config the page may ask only the site itself, and with one it may also load Google's script for the sign-in window, frame the project's own sign-in domain, and reach Firebase Auth and Cloud Firestore. `netlify.toml` holds no policy, since a browser holds a page to every policy it is sent.
- A browser with no Web Locks gets no account, in any build. `webAccount` makes none there and the entry hands the shell none, so the page is as a build with no config: no offer of an account, no push on You, no sign-in for a learner who has played before, and no account rows in Settings. Nothing of the server loads, and no key of an account is read or written. Progress on the device works as ever. That is Safari before 15.4, and any page not served securely. A sign-out and a delete are only safe while no other tab is partway through a step of sync or a delete of its own, and the lock is what says so. The app never asks the web view for its lock manager: it has one page, and `pageLocks`, the page's own lock. `tests/account/web.test.ts` holds this, and `npm run check:accounts` opens the check build with the lock manager taken away.
- A screen reaches the account through `ctx.account` and nothing else. In a build with none the state is `unavailable`, every method does nothing, and no screen draws anything about one: You has no push and no line, its tab wears no dot, Settings has no rows for an account, and no lesson ends with an offer.

What loads, and when:

- The account in the page is `createAccount` in `session.ts`. It names no server. It is handed one to load, and the sync loop to load, and both come by `import()`.
- It keeps one key in `localStorage`, `ridgesong.account`, the ID of the account signed in on this device. With no such key nothing is loaded, until the page that offers signing in opens and calls `prepare`. With one, the state is `signed-in` from the first moment, and the server's side loads behind the page.
- A browser opens a sign-in window only from a tap that waited for nothing. So the page that offers the button calls `prepare` as it opens, and `signIn` and `remove` call the way in inside the tap when the code is there.
- On the site, Firebase readies its sign-in window as Auth starts, where the browser is Safari or on a phone: it loads a script from Google and a frame from the project's sign-in domain. So there, the page that offers the button asks those two for that much before any tap, and so does every visit of a learner who is signed in. Nothing of the learner's goes with it. No other browser asks until the tap, and the app never does.
- When another tab signs somebody in, signs out, or begins or ends a delete, this tab loads again and starts from what is saved. It follows none of that while it runs. A tab hears of the change by the key, which the tab that acted writes: a `storage` event, and a look at the key each time the page comes back, since a page the browser kept aside hears nothing. Coming back is the page turning visible, the network returning, and `pageshow` for a page the browser put back from the ones it keeps for Back and Forward, which is not always told it is visible. A tab also starts over when another tab changes which account the device's progress has joined while this one is asking whether to join: nothing else would tell it the question was answered. It then stops its account and calls `reload`, which `webAccount` hands it as `location.reload()`. A change that leaves the page what it is asks for nothing: another tab's sign-in under way, with nobody signed in here. While the page is itself signing in, signing out, or deleting, the look waits until that is over. Nothing is lost by loading again: an answer is saved as it is given, and a lesson under way opens again on the question it was on. `npm run check:accounts` holds that, for each of the three changes, with the other tab in the middle of a lesson.
- There are two records of who is signed in: the key, and the session the server's side keeps. A learner is signed in here only while both name them, and either one saying otherwise stops sync for them. Nobody is taken up from news: a sign-in in this page takes its own learner up, and any other is another tab's, which this page starts over for. A page that has nobody, and finds the key and the session agreed on somebody, starts over too.
- The key is written only by the tab that acted: a sign-in writes it, and a sign-out or a delete clears it, and only while it still names their account. A sign-in writes it only while the session is still the one it made: if another tab signed somebody else in meanwhile, the sign-in fails and the key is that tab's. The failed sign-in leaves the sign-in's mark where it is, since that tab is between its session and its key, and a page that loaded on an empty key just then would end its session.
- The one key a tab clears on its own is the one it opened with, when the server's side loads and holds no such session: a key left by a visit long over. A session with no key, found the same way, is one a sign-out couldn't reach, and it is ended there and never taken up. The first look is made as the server's side loads, whether or not it says anything by itself then.
- While a sign-in or a delete is under way the key holds a mark, which names nobody signed in and is not nothing. A sign-in's mark is `HINT_CHANGING` alone, since nobody is signed in yet. A delete's is that sign and then the account being deleted, `deleting(account)`. The session changes a moment before a tab can write whose it is, and a delete takes a while. A page that opens on a sign-in's mark has nobody signed in and ends no session, so a page that loads the server's side just then can't take the session for one left behind. A sign-in that fails puts back what the key held, a delete's mark among it, and clears only a sign-in's mark that was there before it.
- A sign-in meets a delete's mark in one case only. A tab that hears one loads again, and the page that opens on it is signed in as that account, as below, so a sign-in there does nothing. A learner who signs out on that page is signed out over the mark, and can start a sign-in. One that is backed out of, or fails, puts the mark back: the delete it names may still be running in another tab, which goes by the mark when it ends. A sign-in's mark may be one a tab that died left behind, and a page can't tell, so a sign-in does start over one, and one that fails clears it.
- A delete's mark says whose delete it is, so a delete cut short is never taken for one that finished. A page that opens on the mark, as after the app was closed while it said Deleting, comes back signed in as that account and starts nothing for it: no sync and no sign-in, since somebody is signed in. A tap on Delete account there only looks, and shows no way in: the delete it finds may have gone through, and then there is nobody to sign in again as. Found finished, the tap says the account is deleted. Anything else, it says the delete didn't go through, the page shows how things stand, and the next tap is a delete like any other. A learner is never shown a signed-out page for an account that still exists. The page then looks, holding the lock the delete held, so a delete still running in another tab is over first. It asks for the lock through `behind`, which runs the look only while the lock is really held. If the lock doesn't come, that tab is still at it, and this page waits for its word. After each wait it looks again at the mark and at who is signed in, and an answer about an account that is no longer this page's to look at says nothing. Then it asks the server. The account stands, and the server holds no mark for it: the delete stopped before it touched anything, the key names the account again, and sync starts as before. The account stands and is marked: the key names it again, the state says `leaving`, and nothing syncs, as below. The server says there is no such user, and the delete had written down that it asked for the account to be removed: it went through, the mark goes, the device is nobody's, and nobody is signed in. The session is over any other way, or there is none for it here: the mark goes and nobody is signed in, with the device still theirs, so another account that signs in is asked before it takes this progress. While the server can't be asked, the page stays as it is and looks again each time it comes back. A tab that was open and heard the mark loaded again on it, so it is such a page too. A sign-out asked for meanwhile signs the learner out here at once. The session is ended only behind the lock the delete holds, so a delete still running in another tab is never cut off by it: until the lock is free the sign-out is owed, as below. A sign-out that was already under way when another tab set the mark ends no session at all, since the session is that tab's to end with the account. Once their session is ended the mark goes with it, since there is nobody to come back as. Where the session couldn't be ended the sign-out is owed: the next visit opens signed out, and finishing the sign-out takes the mark. An owed sign-out is forgotten as soon as a page opens on a key that names somebody plainly: they are signed in again, and the note would otherwise be taken for a sign-out under a later delete's mark. A page that is closed while its own delete is failing leaves the mark as it is, for the next visit to look at.
- The lock is always there to wait behind: a browser with none has no account. A lock that can't be asked for is a lock that didn't come. `heldBehind` says `busy`, the look is tried again when the page comes back, and `heldAlone` rejects, so a delete fails before it has done anything.
- When the key can't be written, as with storage full or blocked, the tab goes by what it meant to write, so a sign-in still holds for the visit. It goes back to the stored key as soon as another tab writes it, and starts over on it.

A page says the way in will be shown once more only when `asksAgain()` is true. It never guesses while the server's side is still loading. When the server's side loads and the answer turns true, listeners are told only if somebody is signed in, since only they can delete: a page that offers the button is never drawn again under a finger for it. Both of Apple's ways say true, always: Firebase deletes an account only after a recent sign-in, and what ends Apple's access comes only from a sign-in. The stand-in and the emulators' way show nothing and say false.

Signing in and syncing:

- Signing in starts sync for that account, and the first sync sends what was played before it. Sync is started once for an account, whoever else reports the sign-in: a second tap, the server's own news of it, another tab, or the page coming back.
- Before sync starts in a page, the server is asked whether the account still stands. It is asked again each time the page comes back to the front or the network returns, and then sync is asked for what is new. The server answers `stands`, `gone`, or `ended`, and only `gone`, its own word that there is no such user, is an account that is gone. Gone, this device is signed out, progress stays on it, and nothing of the account stays written down. `ended` is a session that is over while the account may well stand: a token that ran out, or an account shut out. The device is signed out the same way and stays that account's, so another account that signs in here is asked before it takes this progress. Every place that asks goes by the answer as it was given: before the first sync, when the page comes back, after a refusal, and after a sign-in again that failed. A session that ends with no word of why, as when the browser drops it, is `ended` too. When the server can't be asked before the first sync, sync waits and the state says `offline`. The server is asked only about a session that is still there, and an answer is about the session it was asked of. One that comes after that session has ended, by a sign-out or another sign-in, is set aside, even when the same learner has signed in again, and a question still out for a session that has ended holds nobody else's up.
- A device's token is good for up to an hour after its account is deleted somewhere else. The server takes nothing from it in that hour: the delete marked the account first, and the rules add nothing to a marked account. When sync says it was refused, the page looks for the mark, at every refusal by the server and not only the first, and again when it comes back while sync is still refused. The mark is there by another device's doing: this device is signed out, with its progress kept and nothing said, and its session is ended too, since nothing else would end it before its token runs out. A session that won't end is written down as owed, as a sign-out's is. There is no mark: it asks whether the account stands, and is signed out the same way when it is gone. A mark that a delete in this browser wrote, as in a tab that heard nothing of it, puts the page in `leaving` in place of signing it out.
- What a screen sees of sync is one word. `starting`: the first pull and push of this visit are under way. `ok`: the last sync went through. `offline`: sync said `offline`. `trouble`: sync said `refused` or `failed`. `asking`: sync said `other-account`.
- A learner is shown none of those words. No screen says syncing, synced, or offline, and `offline` and a `trouble` that has not lasted draw nothing at all. A lesson never shows a sync problem, and never waits on one.
- The one thing shown is a save that keeps going wrong. The state has `lasting` once sync has said `refused` or `failed` on `LASTING_DAYS` days, which is three, that the app was opened, with nothing getting through between them. A day that only said `offline` is not one of them, and it clears nothing. The days are kept under `ridgesong.account.trouble`, for one account, a day counted once however often it went wrong. They are forgotten when a whole sync that was asked for, as a visit starts or the page comes back, ends with nothing wrong, and at no other moment: sync says nothing is wrong for an instant between a pull that worked and a push that won't. They are read from storage each time, since another tab adds a day or forgets them all. Days that storage wouldn't take, as when it is full, are kept in the page, tried again at each mark, and counted together with what another tab kept meanwhile. Signing out and deleting an account forget its days, so nothing with a deleted account's ID is left and an account that comes back starts its count again. `lasting` is on the state only while sync still says `trouble`, so a day offline shows nothing and the box is back with the next refusal. `src/account/lasting.ts` has the rule. The day is marked each time sync says so and each time it is asked again, so a page that comes back to the front on a later day counts that day. A page that stays in front past midnight, and is never hidden, counts no new day until it is.

What a learner sees:

- The words are in `src/offer/words.ts`, and every screen that says anything about an account takes them from there. None of them says "sync": a learner saves progress to an account, or has it only on this iPhone, which the site calls this browser. `tests/offer/words.test.ts` holds that.
- The You page is, from the top: the learner's name, the box for a delete that didn't finish, the box for a save that keeps going wrong, a band of three numbers, the push for an account, and the earned cards. The name's row holds the name and a pencil, or "Add your name", and either opens a field in the row's place. Saving an empty field takes the name away and Escape leaves it as it was. A screen reader hears "Name saved" or "Name removed", and never the name read back. While the field is open its row is left as it is, so what is typed, the keyboard, and a letter half composed all stay. What is under the row is still drawn again, so a sign-in tapped meanwhile shows how it went. The row, the top row, and the tab bar are drawn when the field closes. The page says a name was saved or removed only when the name the store says stands has changed. The band's streak opens the streak page and its lessons open the course. XP has no page and is no link. Nothing of an unearned tune shows among the cards.
- With no account, the You page has the push under the band: a heading, one line that says progress is saved only here, and the button. The band shows the numbers, so the line doesn't. The row after a lesson has no blocks under it, so its line counts the learner's own lessons and streak, and counts only what there is. Either heading promises to save a streak only when there is one. The You tab wears a dot on every tab page while there is no account, while the account has a question, and while a save has kept going wrong, and at no other time. `youSays` in `src/tabs` says which, for a screen reader.
- The offer comes after a lesson too, and is never a wall. The page of its own comes once by itself, between the page about the mastery test and the stats, for the checkpoint that wins the first section's card, and shows the newest card the learner has. After any other lesson it is one row over the stats page's Continue, with no button of its own, that opens the same page. Not now and Continue always go on, also while a sign-in is under way, so one that hangs is no wall. A sign-in from that page goes on as Not now does, and so does one made in another tab while the page is up. The row follows the account too. The checkpoint's stats leave the row out only for the pass that won the card: passed again, it is a lesson like any other.
- A page that offers the button calls `prepare` as it opens: the You page while signed out, the offer's page, and the page for a learner who has played before.
- The page for a learner who has played before, which the app's first page links to, never sends a learner on with no word. Signed in, it waits for the first look at the account. With progress on the device then, home shows it. With a question to answer, You asks it, and asks it in the middle of the first visit too, when there are no tabs. With an account whose delete didn't finish, You shows that, in the middle of the first visit too: the page is drawn whole there, with its gear, so the learner can finish the delete or sign out from Settings, and is sent back to the first visit only once nobody is signed in and they open a tab again. With nothing here, the page stays and says why: the account holds nothing, or couldn't be reached. Either way it has a way on and the backup code.
- The question a second account is asked is the You page itself, with no header, no tab bar, and no way on but its two answers. It names what the device holds, in the learner's own numbers when there are both.
- A save that keeps going wrong is one box on the You page, under the name, and nowhere else: one line, and Report it, which opens a message to the contact address with a code and the build in its subject. The code is `R` for refused or `F` for failed, and the count of days.
- Sign out and Delete account are rows of Settings, there only while signed in. Each opens a page that says what the tap leaves and what it takes, and asks once. Both end on the You page, signed out, with Settings and the page that asked under it no more, so Back from You opens neither: the page asks the router to go back to You, with `nav.back(route)`. Where You is not under Settings, as after an address typed by hand, You takes the place of Settings and its page. You says what happened to a screen reader on arriving: Settings' own words go when it does, so it leaves them in a handoff. A page that acts on an account goes back, to Settings under it, once, when that account is signed out from under it. Settings keeps the keyboard's place when the account or the reminder changes under it.
- An address written for About, which Settings replaced, lands on Settings: `appRoute` maps it, and each of About's pages to the page that holds what it held.

One device, one account:

- When sync says `other-account`, the state is `asking`, and nothing goes up or comes down until the learner answers. `join` is yes: it writes the account to `ridgesong.sync` and starts sync again. `signOut` is no. A yes is to the account that asked. If somebody else is signed in by the time it is acted on, it does nothing.
- A device with nothing saved is never asked, however often an account comes back to it. It has nothing to add to the wrong account, so it joins. A name alone is something saved, and such a device is asked. A store that couldn't read what is saved, or found a newer build's, may hold progress it can't show, and counts as having some. Whether it has anything is looked at once it is known who asks and the store has settled, since what another tab saved may still be on its way into this tab's store, which looks empty until it is in. Until then the state is `starting`, not `asking`. One thing is past this: an answer another tab put in the journal and never got into the document, because that tab closed within a moment of it. This tab never hears of a journal entry, so if that answer was all the device held, the device still looks bare here, and the answer goes to the account that joins.

Signing out:

- `signOut` stops sync, then forgets what sync kept for the account, then clears the key, then ends the session, in that order. It ends the session only while the key is still clear: the code may take a while to load, and another tab may have signed the same learner in again. Progress stays on the device and in the account, and `ridgesong.sync` stays, so another account that signs in here is asked first. The state changes last, and nothing starts sync meanwhile, so a sign-in that starts the moment the state changes comes after everything the sign-out does.
- It signs out on this device even when the session's code can't be loaded, as on a page that is offline, or won't end the session. Nobody is signed in from then on: the key is gone, and the key is what says who is. What is left is the session's own record in the browser's storage. So the sign-out is written down as owed, under `ridgesong.account.leaving`, and finished as soon as the code loads: when the page comes back or the network does, and as the next visit opens, with no page asking for the server's side. A real sign-in makes a session of its own and settles it too. `tests/account/session.test.ts` holds this under "a sign-out the device could not finish".
- Another tab follows: it hears the key change, stops its own sync, and takes up whoever signs in next once its own session says the same.

Deleting an account:

- `remove` has the learner sign in again, syncs once more, then stops sync, tells whoever signed them in that the app's access is over, marks the account on the server as being deleted, forgets what sync kept, deletes the account's events on the server, deletes the account, and forgets the device's account, in that order. Progress stays on the device. One delete runs at a time, and none while a sign-out is ending. Everything before the mark leaves the account untouched when it fails: the sign-in, the last sync, telling Apple, and writing the mark itself. What Apple is told with is good once and for five minutes, and the last sync and the wait for the lock have spent some of that. The mark is the point of no return. It comes before the erase so that nothing another device sends can land while the events are erased and be left behind.
- The last sync is so this device holds everything the server does: after a delete the device is the only place the progress stays. When that sync says `offline`, `failed`, or `refused`, or no sync has started for the account in this page yet, the delete stops before the mark and nothing has changed. Sync is held off only once the learner has signed in again, so a sync that was starting when they tapped Delete still starts. For an account that was only asking there is no last sync, since this device never took its progress. Finishing a delete of an account that is already marked has none either: nothing syncs for it.
- Nothing may land on the server after the events are deleted. So `remove` waits for a request this tab had on its way before it deletes anything, and nothing starts sync in this tab until it is over. It marks the key as changing first, so another tab stops its own sync, and it forgets and deletes holding the lock every step of sync on the device holds, so a step another tab had on its way is over first and none starts meanwhile. The lock is held until a delete that was given up on has landed. `heldAlone` in `web.ts` is that hold. When the lock isn't given within `LOCK_WAIT`, another tab's step is still running, and nothing is deleted: the delete fails and the learner tries again. When the delete fails the hint is put back.
- A request that takes longer than `TIME_LIMIT` is given up on and is still on its way. So `eraseEvents` first waits for every request the page has on its way to the server, and when it gives up on one of its own, its error's `settled` says when none is left. `remove` waits for that before sync starts again, or sync would count as held what a late delete is about to take. A tab sees only its own requests. A push another tab gave up on, which lands in the seconds a delete takes, is past this. The hour after a delete on another device is not: the mark shuts it.
- Only the account the learner asked to delete is deleted. `Identity.again` and `Identity.remove` are handed its ID and refuse when somebody else is signed in, as after a sign-in in another tab. A sign-out or a sign-in from another tab partway through fails the delete, and is never taken for one that went through. `remove` looks again after each wait, and writes the key back after a failed delete only while no other tab has written it. The page then starts over on what the other tab wrote.
- The device's account is forgotten only when it names the account deleted, and the record itself looks and forgets together. An account that was only asking leaves the device with the account it joined. Firebase deletes an account only after a recent sign-in, so the sign-in comes first, before anything is taken away. A learner who backs out of it has changed nothing, and sync never stopped.
- With the key cleared and the device's account forgotten, the next account to sign in on the device joins without a question.
- A delete that fails after the mark leaves the account marked, and there is no undo: no taking the mark away, no putting back what was erased, and no keeping the account. The state's sync word is `leaving`, the key names the account, and nothing syncs. You shows one line, "Deleting your account didn't finish.", and one button, Finish deleting, which calls `remove` from inside the tap. That shows the way in once more, tells Apple, erases what is left, and removes the account. When the sign-in again fails, and the learner did not back out of it, the server is asked whether the account stands before the tap says it failed: the account may be gone already, by a delete whose answer was lost or one another device finished, and then there is nobody to sign in again as. Gone, nobody is signed in and nothing is left to finish. The tap says the account is deleted when this device had asked for that. A learner who changes their mind finishes the delete and makes an account again, and the progress on the device goes up to it.
- Any device signed in to a marked account is in the same place. A page asks the server for the mark as it starts sync for an account, before the first sync, so a sign-in to a marked account, on any device, lands on `leaving`. A device that has played nothing lands there too, on You, in the middle of the first visit: it can finish the delete there, or sign out from Settings. A page that finds an account marked writes that down, under `ridgesong.account.halt`, as a delete on this device does when it marks one, and then the server need not be asked. A page that opens on an account written down as marked is `leaving` from its first moment, before the server answers and while it can't be reached, so a page that loads again on You is never drawn as any other signed-in page first. The server is still asked whether the account stands. When the answer to the mark was lost, the server is asked for it, and no sync starts until it is known.
- A delete that fails is never said to have finished. `Identity.confirm` answers `stands`, `gone`, or `ended`, and `gone` only when the server itself says there is no such user: Firebase gives a deleted account and a token that ran out the same error, so `firebase.ts` asks the server with the token the user still holds. That token is good for an hour. Once it has run out and can't be renewed, `firebase.ts` asks Firebase's token endpoint what became of the user the refresh token was for, and only its answer `USER_NOT_FOUND` is `gone`. A refresh token that ran out or was revoked, a user shut out, a server that can't be reached, and any answer the code doesn't know are `ended`. The token endpoint is asked there and nowhere else, never while the session stands. The refresh token goes to that endpoint alone, in the request Firebase's own code makes with it, and is neither kept anywhere new nor written to a log. Firebase documents that answer, and its own code expects it. The Auth emulator does not give it: it says `INVALID_REFRESH_TOKEN` of a deleted user, as of a token that never was. So `tests/account/firebase-gone.test.ts` holds the reading against the documented answer, `tests/sync/auth.emulator.ts` holds the request, the shape of a refusal, and what the emulator says, and the documented answer is unproven until the first real delete. After a step that failed, the delete counts as done only on `gone`, and only once it had asked for the account to be removed. `ended`, or `gone` before that, is a failed delete: the result says so, nobody is signed in, the mark goes, and the device stays theirs. The same holds wherever the server is asked after a delete stopped: when the page comes back, on a later visit, and at the next try. An ended session never forgets the device's account, and never takes away what the delete wrote down.
- What a delete writes down under `ridgesong.account.halt` is three things: that it marked the account, that it asked the server to remove it, and that nobody is signed in after a delete that didn't finish. The first two go when the delete finishes or the server says the account is gone, and at no other time: a sign-out, a sign-in again to the same account, and a later try that stops early all keep them. So once this device asked for the account to be removed, the server's word that it is gone means that delete went through, whichever try hears it. Whichever news of that comes first, nothing of a deleted account's ID stays in a key, and when the delete had asked for the removal the device is nobody's, as after one that ran to its end.
- A learner who signs out of a marked account, or whose session ended on one, however it ended and on whichever device marked it, has `undeleted` on the signed-out state until the next sign-in, and You says "Your account wasn't deleted. Sign in to finish deleting it." by the button that signs in. So does a page that opens on a delete's mark with no session left, when the delete had marked the account and never asked for it to be removed. When Finish deleting ends that way, You says that line to a screen reader, and not that the delete failed. What a try at finishing said went wrong is shown only while the button is there, and goes when the account moves on. The device that was signed out because another device's delete marked the account says nothing.
- Each half of what is loaded, the server's side and the sync loop, is loaded once. A second copy of the server's side would not hold the session the first one does.
- The answer to a delete can be lost on its way back. After any failure the server is asked whether the account still stands. Gone, the delete counts as done. When the server can't be asked, nothing is sent until it can.
- A second device signed in to the account is signed out the next time it asks, and keeps its progress. It still names the deleted account in `ridgesong.sync`, so the next account to sign in on it is asked first.

The server's side:

- `Server` in `src/account/server.ts` is what the account needs of one: `identity`, which says who is signed in, signs in and out, confirms, and deletes, a `remote` for one account's events, and `erase`. `firebase.ts` is the app's, on Firebase Auth and Firestore Lite. Lite asks Auth, on the same app, for the learner's token before every request, so the remote is handed only the account's ID.
- How a learner gets in is a `Way`, handed to `firebaseServer`: `signIn`, `again` for the sign-in a delete needs, `revoke`, which tells Apple the app's access is over before the account goes, `asks`, true when `again` shows the learner something, and `popup`, Firebase's code for a sign-in window, for a way that opens one. `emulator.ts` has the one for Firebase's emulators, which takes an Apple sign-in whose token is plain JSON.
- `apple.ts` is the site's way. It opens Firebase's window on Apple, `signInWithPopup`, and hands Firebase the window's code as Auth starts, so the window's side is ready before the tap: Safari opens a window only from a tap that waited for nothing. `again` opens the window once more and keeps Apple's token from it, and `revoke` hands that token to Firebase's `revokeAccessToken`.
- `apple-app.ts` is the app's way. The entry hands it the sheet, `appleSheet` in `src/native`, which shows the system's Sign in with Apple sheet through the `RidgeApple` plugin and hands back the identity token, the nonce the token was made for, and the authorization code. It signs in with `signInWithCredential` from the token and the nonce. It imports none of Firebase's code for a sign-in window and hands Auth none, so in the app none of it runs. `again` shows the sheet once more and keeps what it hands back, and `revoke` sends that sheet's code to Identity Platform's `accounts:revokeToken` as a `CODE`, with the learner's own ID token and the web config's key. That is the request Firebase's iOS SDK makes, written out, since the web SDK revokes only from the site's token. It carries no secret: Firebase holds Apple's key and trades the code itself.
- Neither way asks Apple for a scope, so Apple hands over no name and no email, and nothing reads either. `tests/account/boundaries.test.ts` holds that for the account's files, for the plugin's Swift, and for the page's side of the plugin. The plugin makes a new nonce for each sheet, gives Apple its SHA-256, and hands the page the nonce itself.
- `revoke` uses what the last `again` handed back, once, whether or not it goes through, and only for the learner it was handed back for. An `again` that was given up on and ends late keeps nothing. With nothing to use, or when Apple's access can't be ended, `revoke` rejects and the account is not deleted: the learner is told the delete didn't go through, and the next try shows the way in again. An account is never deleted with the app's access to Apple left standing. The app's request is given up on after `REVOKE_LIMIT`, as offline, so a request with no answer never holds a delete for good.
- `Identity.revoke` tells Apple, and `Identity.remove` deletes the user. They are two steps so that the erase can come between them. `remove` looks again at who is signed in, and deletes nothing when the learner is no longer the one: telling Apple and erasing take a while. On Firebase it also deletes nobody whose way in was not told since their last sign-in of any kind, whoever calls it.
- `src/dev/account.ts` is a stand-in with no server behind it. It keeps who is signed in and each account's events in the page's own `localStorage`, so a deploy preview and a dev build can show every state and send nothing. A dev build runs on the emulators when its address says `?server=emulator`, and with the site's own sign-in window as the way in when it says `?server=window`, where a page of the Auth emulator's stands in for Apple's.

Tests:

- `tests/account/session.test.ts` runs the account against a stand-in server, in `npm run check`, with the real sync loop and a real store. `tests/account/tabs.test.ts`, `tests/account/races.test.ts`, and `tests/account/crossings.test.ts` run two tabs on storage they share, with the web's own keys, and `tests/account/web.test.ts` holds `heldAlone`, `heldBehind`, that a browser with no Web Locks gets no account, and what `webAccount` hands sync on the web and in the app: the record, and the lock. `tests/account/boundaries.test.ts` holds what the folder imports, that nothing loaded with the page leads to the server, the sync loop, or Firebase, and that a server is handed over only in the block a config opens, a preview's, and a dev build's. `tests/pipeline.test.ts` holds the same of every built site, and the policy each build writes. `tests/account/apple.test.ts` and `tests/account/apple-app.test.ts` hold the two ways, `tests/native/apple.test.ts` the sheet's page side, and `tests/native/ios.test.ts` the entitlement and the privacy manifest. `tests/sync/apple.emulator.ts` runs the app's way against the Auth emulator, in `npm run check:sync`, and `npm run check:accounts` drives the site's window in a real browser on the emulators.
- `tests/account/lasting.test.ts` holds the rule for a save that keeps going wrong, and `tests/account/session.test.ts` plays it over days. `tests/offer/words.test.ts` holds every word a learner reads about an account, `tests/tabs/you-dot.test.ts` the dot, `tests/screens/account-pages.test.ts` the pages run as the host runs them, `tests/you/blocks.test.ts` the name's row, the band, and the cards, `tests/settings/said.test.ts` Settings' rows and pages, `tests/lesson-end/offer.test.ts` the offer after a lesson, and `tests/shell/behind-you.test.ts` About's old addresses and the slide.
- `tests/sync/auth.emulator.ts` runs the account on Firebase against the Auth and Firestore emulators with the real rules. `npm run check:accounts` drives it in two real browsers. Neither is part of `npm run check`.

## Controllers

File: `controller.ts`.

A screen is a module with one export, `mount(el, ctx)`. It builds the screen inside `el`, synchronously, and returns `dispose`.

`ctx` supplies:

| Field | What it is |
|---|---|
| `route` | The route this screen was mounted for, with its params. |
| `nav` | `go`, `back`, and `href`. Routes are data. |
| `store` | Saved progress: `today`, `events`, `record`, the learner's `name` and `rename`, and `settled`, `problem`, `subscribe` for a screen that shows whether saving worked. |
| `clock` | `now`, `elapsed`, and the timers `after`, `every`, `frame`. |
| `sound` | The piano, the cues, `wake`, `awake`, `now`, `hush`, and `latency`. See Sound below. |
| `live` | The page's one live region. |
| `haptics` | Touch feedback: `tap`, `notify`, a pattern by name with `play`, and `stop`. Does nothing on the web. |
| `account` | The learner's account: `state`, `asksAgain`, `prepare`, `signIn`, `signOut`, `join`, `remove`, and `subscribe`. In a build with no accounts the state is `unavailable`. See Accounts above. |
| `reminders` | The daily reminder: `state` (the system's permission and the learner's choice), `request` from a tap, `save`, `openSettings`, and `subscribe`. On the web the permission is `unavailable` and nothing is sent. See The daily reminder below. |
| `signal` | Aborts when the screen is disposed. |

If a screen throws while mounting, the host tears it down and replaces its address with home. Recovery makes one attempt, then stops if home or a screen it opens throws.

A controller may not:

1. Read or change the document outside `el`. It may create elements to put inside `el`. It may listen on `window` or `document` only with `{ signal: ctx.signal }`. It may ask whether the device wants less motion, through `el.ownerDocument.defaultView`, as `src/lesson/bar.ts` does for motion it draws itself.
2. Touch `location` or `history`, or build an address by hand. A route is a name and text params. The router alone decides what address a route gets, so a screen works the same under a hash address, a path address, or a native shell's own address. A link gets its `href` from `ctx.nav.href`.
3. Call `setTimeout`, `setInterval`, `requestAnimationFrame`, `Date.now`, `new Date()`, or `performance.now`. All of time comes from `ctx.clock`, so a test can drive it by hand.
4. Touch `localStorage`, `sessionStorage`, IndexedDB, or cookies. Progress goes through `ctx.store`.
5. Make an `AudioContext` or an audio element. Sound goes through `ctx.sound`, and a tap handler calls `ctx.sound.wake()` itself.
6. Call `navigator.vibrate`, the Notification API, or a native plugin. Those are `ctx.haptics` and `ctx.reminders`.
7. Do anything when the module is imported: no listener, no timer, no sound setting, no state at module scope. Two mounts of one module share nothing.
8. Act after an `await` without checking `ctx.signal.aborted` first. A font or a sample that loads after the screen is gone changes nothing.
9. Hold lesson content. Questions and words come from course data through the engine.

Teardown is split in two. When the host disposes a screen it calls the screen's `dispose`, then aborts `ctx.signal`, cancels everything started through `ctx.clock`, hushes `ctx.sound`, stops `ctx.haptics`, empties the live region, and empties `el`. `dispose` undoes what `ctx` never saw, such as an observer or an object URL. Calling `dispose` twice is safe.

Every controller passes a remount test: mount it, dispose it at three points partway through its sequence, mount it again. Afterward no timer, listener, frame, sound, or element outside `el` is left, and the second run matches the first. `checkRemount` in `src/dev/remount.ts` is that test: it plays the host's part in a real page, with a clock it moves by hand.

## The daily reminder

The learner's choice (on or off, Automatic or a set time, and the days the streak page offered it) belongs to the device, as its notifications do. The app keeps it outside saved progress, so the store stays the only writer of progress and a backup code never carries it.

A screen reads `ctx.reminders.state()` and changes the choice with `save`. It never sets a notification. The shell does that: in the app, `src/native/reminders.ts` sets the next week of single notifications from `reminderDays` in `src/progress/reminder.ts` and the words in `src/lesson/next.ts`, and sets them all again when the app opens, comes to the front, the log changes, or the choice is saved. A day with its lesson gets none, and nothing comes before the first lesson.

`request` shows the system's prompt the first time and answers at once after that. Call it only from a tap: nothing asks on its own. The streak page offers the switch on the first streak page drawn in the app and once more a week later, while the system hasn't been asked, and About has the row from then on.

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

## The shell

Files: `src/shell`. `main.ts` calls `startShell` once. It puts the screen's element and the live region's two lines in the page's root.

**Routes** (`routes.ts`) drop `run` and `streak` params unless they have the exact 12-character shape made by `newId` or exactly match a run ID in saved progress. The shell supplies the saved IDs each time; the route helper stays pure. Section and lesson params used in saved events must resolve through the course data.

**The router** (`router.ts`) is the one place that reads or writes an address. A route's address is `#/name`, with its params as a query in key order, and home is `#/`. Everything sits after the `#`, so the app runs from any folder with no server rule. The older `#credits` and `#sound` still open their pages, and the router rewrites them in full. An address it cannot read, or a name with no screen, shows home and puts `#/` in the address. `nav.back()` returns to the screen before. When the app was opened straight onto a screen there is none, so it shows home in the same history entry. The router keeps how deep the app is in the history entry's state to tell the two apart. `nav.back(route)` goes back to the nearest screen under this one that is that route, so the screens between are under it no more. The router knows what is under a screen from a trail of addresses that rides in each history entry's state, so it knows after a reload too. With no such screen under this one, the route takes the place of this screen and of the screens of the same name right under it. What the page has seen of the entries under one is the latest word on them, since an entry's own trail was written when it was made and an entry under it may have been replaced since. A move back that is still on its way is given up when the app makes another move, and it replaces nothing unless it lands on the entry it was for.

**The host** (`host.ts`) mounts one screen at a time and tears it down in the order above. What it adds to that order:

- A screen gets its own signal, its own clock, and its own `Sound` at every mount.
- After a screen is disposed, everything it kept from `ctx` does nothing: a timer it starts never fires, `nav.go` and `nav.back` are ignored, `live.say`, every sound, and every haptic are dropped. `store.record` still saves, because losing an answer is worse than a late write.
- A screen that calls `nav.go` from inside its own `mount` is disposed as soon as that `mount` returns, and the screen it went to stays.
- A screen that throws from `mount` or `dispose` is reported to the console and torn down like any other.

**The screen's element** carries `data-screen`, the route's name. `src/screens.css` uses it to keep a rule to one screen. A route change scrolls the page to the top and moves focus to that element, so a keyboard or a screen reader starts at the top of the new screen. The first load leaves focus alone.

**Scroll places.** The shell keeps how far each tab, home, the course, the songbook, and You, was scrolled when it was last left, in memory. A link, Back, or Forward that leads to a tab puts it there again. `nav.go` from a screen's code starts it at the top. A tap on the tab that is already open goes to the top.

**A note for the next screen** (`src/core/handoff.ts`). A screen that plays a sequence on arriving must not play it again when it is reloaded or come back to. So the screen that sends the learner there leaves a note as it goes, and the next one takes it when it mounts. The note is read once and lives in memory. With no note, a screen draws the end of its sequence and plays nothing. The entry makes one, `Finished`, and hands it to the lesson, the practice lesson, the pages after them, and home. The checkpoint and the mastery test each have one for the page after them.

**The live region** (`live.ts`) is two lines, one polite and one assertive. `say` empties the line and writes the words 60 ms later, so the same words said twice are read twice. Of two lines asked for at once, the later is read. The host empties both when a screen goes.

**The button tick** (`press.ts`). The shell plays the `tap` pattern through `ctx.haptics` when a finger goes down on a button, a `[role="button"]`, or a pill link, and `select` when the control picks one of several: `.tile`, a button in `.seg`, `[role="radio"]`, `[role="tab"]`. A screen does not tick its own buttons. It gets no tick on a disabled control, anything inside `[inert]`, a piano key, or a control marked `data-h="own"`, which is how a screen says it plays a pattern of its own for that press.

**Shared parts** (`parts.ts`) builds the pill, the round button, and the tab bar, with the designs' class names. A screen imports them from there, the routes from `routes.ts`, and a move from one page to the next from `slide.ts`, `carry.ts`, or `move.ts`, and nothing else from the shell.

**Pages behind the You tab.** Settings slides in over You, and a page of Settings or the credits over Settings, with the slide the first visit's pages use. Back slides the other way, a slide cut short by the next takes its timer with it, and a slide whose page went straight on to another that slid in lays no picture of its own. The shell does it, for a move by a link, by `nav.go`, or by the Back button, so no screen starts it. `slideBetween` in `routes.ts` says which moves slide: one step further in or one step back, and no other.

**The moves between home, a lesson, and the pages after it** (`move.ts`). `pressInto` plays the way into a lesson from the button that was pressed, `notesHome` the way home from the streak page or the stats page, and `notesToKeys` the way from the stats page into the streak page. Each is handed `go`, which draws the next page in the screen's element at once, and the clock of the screen that is leaving, which times it: `go` runs 80 ms after the tap into a lesson, 1100 ms after it on the way home, and 200 ms after it into the streak page, so a check with a clock it moves by hand moves the page on by moving that clock. Each returns false, having done nothing, when the person asked for less motion, and the caller goes on its usual way. What moves is in a box that takes no tap, the last child of the screen's element, put back there once the next page is drawn. It goes when the move is over, or with the page under it when the host clears the element, so a screen that is left partway leaves nothing behind. The parts of the page that is leaving are `inert` from the tap, and the screen's element itself is never held, moved, scaled, or clipped. `pressInto` draws the lesson under the page it leaves: just before `go`, that page's parts are moved into a copy of the screen's element inside the box, with the screen's class and `data-screen` and no id, and the copy is what the growing window cuts away. The lesson mounts into an element that holds nothing else, and the box is put back after. For the third of a second that follows, a search of the element can also find the parts of the page before it, inside `.moves93`, after the lesson's own. The page `notesHome` leads to marks the place the notes land on with `data-lands` as it mounts. With no mark, the notes fade where they hang. `landsAfter` says how long after that page is drawn the last note lands, and the page that sends the notes leaves that in its note for the next one. `notesToKeys` brings in the streak page's keys itself: once that page is drawn it finds `.bigwrap` and `.bigkeys` in it, stops the wrap's own rise, and grows the keys out of the swirl, all within `KEYS_GROWN` ms, before the streak page's build presses its first key. With no keys found it ends there, and the streak page rises in on its own. `tests/shell/move.test.ts` holds that the streak page still draws both and that the move is over in time.

`tests/shell` holds each of these rules. `npm run check:browser` runs the real router and host in a page, with a toy screen that keeps timers, frames, and listeners going, and changes the route four ways: `nav.go`, the Back button, a typed address, and a link. After each it counts what is left on the page, which has to be nothing. It runs the remount check on the app's own screens too.

## Sound

Files: `src/sound/`. The `Sound` type a screen sees is in `controller.ts`.

A screen asks for a sound by what it means and never builds one. It gets:

| On `ctx.sound` | What it does |
|---|---|
| `wake()` | Starts or resumes audio. A tap handler calls it before it asks for a sound. |
| `awake` | True when sound can be heard now. |
| `now()` | The audio clock in seconds. |
| `hush()` | Stops what this screen queued. The host calls it at dispose. |
| `latency()` | Seconds between scheduling a sound and hearing it, 0.3 at most. A picture that must land with a sound waits this long. |
| `note(midi, options)` | One piano note. `when`, `length`, `level`, `shape`, and `from`, an audio clock time to count from. |
| `cues` | `right`, `wrong`, `fill(note, at, flag, inks)`, `card(at, leap)`, `slot`, `chip`, `headStart`, `five`, `stats(at)`, `streak`, `week(days)`, `barFull`, `reveal`, `climb(steps, sign)`, `lanterns(at, still, count)`, `question`. Each takes `at`, seconds from now. |
| `cues.times` | When the parts of the longer cues fall, so motion is timed to the sound from one set of numbers. |

Picking an answer makes no sound, on purpose. There is no cue for it.

The rules the engine keeps:

- **One audio context for the page**, made the first time anything asks for sound. Before it is made the audio session is asked for a type, below.
- **The audio session type is one setting, `SESSION`, with a value for the web and one for the iOS app.** On an iPhone the type decides two things together: whether the app's sound stops other apps' audio, and whether the silent switch mutes it. `playback` sounds under the silent switch and stops other audio. `ambient` plays over other audio and is muted by the switch. `transient` is the same as `ambient` there, and `auto` gives a Web Audio page `ambient`. No type does both. The web asks for `playback`, because a lesson has to be heard. `setSessionType` asks for another type and throws the context away, and the sound check page has a switch for it.
- **Inside the iOS app the app's own player plays every sound, and the page makes no live audio context.** WebKit plays a page's sound in a process whose session the app can't set (WebKit bug 167788), so no session type both plays over other audio and sounds under the silent switch. The app's player does both, with the Playback category and mix-with-others. The page knows it is in the app by the `Capacitor` object the app's bridge puts on the window, so one build serves both. `src/sound/player.ts` is the engine there, with the same `Sound` for every screen. A piano note goes to the player as numbers, and the player makes it from the same samples by the rule in `piano`. Every other sound runs through the same voices and cues, rendered on an offline context, and goes to the player as a clip it keeps by name, so the second time only the name crosses. Every cue places its parts at its moment plus `at`, so a cue is rendered from 0 and `at` is how long the player waits. Until the player has the piano, notes are rendered on the page the same way. The cues asked for with no time of their own to cover a render, such as a right or a wrong answer's, are rendered when the piano loads, so the first of each is on time. Each sound goes to the player with the moment it starts on the player's clock, which the page sets beside its own once and again whenever it comes back to the front, so a tune keeps its notes in their places however long each call takes. The player adds voices as sounds are queued and never cuts one that hasn't started, so a tune queued all at once plays every note. `latency()` is the player's own time to the ear, and the player says when headphones change it.
- **Every sound takes one way out.** A cue voice goes through the cue gain, at 0.3, then the screen's output, then the speakers. A piano note skips the cue gain. Each mounted screen has its own output, so one screen's `hush` cannot cut another's sound. A hushed output fades in 30 ms and is unplugged 200 ms later.
- **A note is the piano.** Until its 17 samples have loaded, and if they fail to load, a small synth plays it. A note is let go the lesson way, `fade`, unless it asks for `ring`, which is for a tune played on a card.
- **A cue is scheduled whole, at the call**, against the audio clock read once. Nothing in a cue waits on a timer, so a page that is slow to draw cannot pull a cue's parts apart.
- **A sound that would be heard more than 400 ms late is dropped, and the context it waited for is kept.** A sound asked for while the context starts is queued. If the context still isn't running 400 ms later, that sound is unplugged, so a tap is never answered long after it. With no tap to start the context, every sound asked for after that is dropped until one comes.

Sound stops on a phone for reasons a page cannot see: another app, a call, the screen locking. So the engine keeps rules for bringing it back. `tapped` runs at every finger down and key down, before the screen's own handlers, and `lifted` at every click and key up. An iPhone starts sound for a finger that lifts, not for one that goes down, so every wait counts from the lift.

- **Not running: resume.** Every tap asks, and a tap never starts over a start that's under way. A phone that has to wake Bluetooth headphones or stop another app's audio can take a second or two to start the first time.
- **Not running 4 seconds after a tap: stuck.** The next tap throws the context away and starts a new one, inside that tap. Nothing is thrown away between taps, while a finger is down, or for time the page spent hidden. Four seconds is past the 3 second start the checks run, which is slower than a phone should ever be. The piano's samples belong to no one context and are kept.
- **An interruption that ends suspended: resume again.** On an iPhone a resume asked for while the context is interrupted ends the interruption and leaves the context suspended, and it takes a second resume to start it. The engine asks for that one itself, the moment the state changes, while the page is in front. A sound the tap asked for is queued meanwhile and plays when the context starts.
- **Running, with a clock that has not moved.** If the audio clock reads the same at two taps more than 600 ms apart, the context is rebuilt the same way. The 600 ms counts from the first tap that saw the reading, so quick taps on a silent phone add up to it. A clock still at 0 gets the 4 seconds instead, because it may belong to a phone still waking its speakers.
- **An audio session that says `interrupted` under a running context** is rebuilt, at most once in five seconds. A session with no `state` at all, which is what iOS 27 has, is never read as broken.
- **A resume asked for outside a tap** is tried when the page comes back to the front and when a screen asks for a sound with no tap. If it has not taken in 400 ms, sounds are dropped until a tap brings sound back. Nothing on the screen says so. A screen that meant to play by itself and couldn't has its own play button.

One fault is past these rules: a context that says running, whose clock moves, and that is silent (WebKit bug 240646). Nothing a page can read tells it apart from sound that works. The sound check page has a button that rebuilds by hand.

The engine keeps a log of the last 60 things that happened to sound: a context made, each change of its state, the session type asked for and what the session answered, each change of the session's state, the page hidden and shown with the audio clock's reading, each resume, how many milliseconds after the tap the context ran, and each rebuild with its reason, stamped to the millisecond. The sound check page, at `#sound`, shows it, with the state and the clock live and a button for every sound.

`ctx.haptics.play(name, timing)` asks for a pattern by name, in the same call stack as the sound it belongs to and with the same numbers, so both count from one moment. On the web it does nothing. In a build that is not production the shell is handed haptics that log each name, as `{ name, at }` on `window.__haptics`, so a check can see which pattern a screen asked for and when.

```ts
import type { Mount } from './controller';

type Here = { readonly name: 'home' };

export const mount: Mount<Here, Here> = (el, ctx) => {
  const stop = document.createElement('button');
  stop.type = 'button';
  stop.textContent = 'Lesson 3';
  el.replaceChildren(stop);

  const finish = () => {
    ctx.sound.wake();
    // The stop's own note, the whoosh, and the flag, scheduled together.
    ctx.sound.cues.fill(67);
    const { whoosh, flag } = ctx.sound.cues.times.fill;
    ctx.haptics.play('homeRun', { from: whoosh, to: flag });
    // The flag is drawn when the ear hears it land.
    ctx.clock.after((flag + ctx.sound.latency()) * 1000, () => stop.classList.add('flagged'));
  };
  stop.addEventListener('click', finish, { signal: ctx.signal });

  return () => {};
};
```

## Course changes

Saved events name a section and a lesson by ID and are never changed. So when a section is rewritten, the new course data says what the old IDs count as, and the progress rules read that each time they work out the path. No saved data is rewritten.

- `src/courses/theory/shipped.ts` lists every section and lesson ID a production build has held. Each stays in the course, or is listed in the `replaces` of the section that took its place. `tests/courses/shipped.test.ts` holds that. A shipped ID is never given to a new section or lesson.
- A section's `replaces` names each old section it stands in for, with every one of its lessons mapped to a lesson of the new section or to `null`. A finished old lesson inks the new lesson it is mapped to. `null` inks nothing, for an old lesson the new section has nothing like. With `whole`, a passed old checkpoint finishes the whole new section, and a mastered old card is a mastered new one.
- An old lesson's answers count for review and its `end` counts for the streak whatever the map says, since neither reads lessons.
- A run of an old lesson left partway is not offered as Resume. Its answers stay in the log.
- `masteredSection` is the card's mastery, its own test or a replaced section's. `mastered` still reads one section ID, for the test's own tries.
- A tune's notes don't change once it ships, because a `tuneChord` ID names a note by its place in the tune. A section's `ridge` lists the notes that are its stops, one a lesson, so a section can gain or lose a lesson by changing `ridge` and leaving the tune alone. A card draws and lights the stops and plays every note.
- `courseProblems` names a section that replaces one the course still holds, two sections replacing the same one, an empty map, and a map to a lesson the section doesn't have.
- `tests/fixtures/progress` holds saved progress recorded from each course that shipped, with what each learner had earned. `tests/progress/lineage.test.ts` reads every one under the course as it is now and fails if a finished stop, a card, a mastered card, the streak, or an answer review counts would be lost. A rule may add to a streak, as counting a finished mastery test as a day's lesson did on 2026-12-15, tests already taken included. It may not shorten one. The longer streak may have spent a freeze that the shorter one still held, since an extra day with a lesson can earn a freeze sooner and a missed day then uses it. With the streak the same, no freeze may be gone. Before a change to the course ships, record the course as it was: `RECORD_FIXTURES=<folder> npx vitest run tests/fixtures/progress/record.test.ts`, then commit the folder. A recorded folder is never written over.

## Who builds on what

- `src/core` imports nothing from the rest of `src`. A test holds that.
- The engine imports `day.ts` and `question-id.ts`, and reads the event types from `events.ts`. It never touches storage. Course data under `src/courses` imports only the engine. `tests/engine/boundaries.test.ts` holds both.
- The store in `src/store` imports only core. Only its web backend and the iOS app's backend, which writes `localStorage` before its file, name `localStorage`, `window`, or the device clock.
- The progress rules in `src/progress` import only core. They take what they need from the engine as arguments, such as `SkillOf` and a section's lesson IDs, and they are handed the events and today, so they read no clock and no storage. `tests/progress/boundaries.test.ts` holds this and the line above. `src/progress/README.md` lists the rules.
- Screens import the types in `controller.ts` and reach everything else through `ctx`. A screen that asks questions also reads course data through the engine, and the rules in `src/progress` that say what comes next.
- The lesson in `src/lesson` imports core, the engine, the progress rules, and `parts.ts` and `routes.ts` from the shell. It never imports the store or the sound engine. `tests/lesson/boundaries.test.ts` holds this.
- Home, the course, the songbook, the pages after a lesson, and the streak page keep to the same list, and each names the few modules it reads from another screen. `tests/screens/boundaries.test.ts` holds this.
- Sync in `src/sync` imports only core, and only its `firestore.ts` imports Firebase. `tests/sync/boundaries.test.ts` holds this.
- The account in `src/account` imports core and sync. Its `session.ts` takes sync's types alone and names no page, and only `firebase.ts` and `emulator.ts` import Firebase. No screen imports the folder: a screen has `ctx.account`. `tests/account/boundaries.test.ts` holds this.
- The shell in `src/shell` imports core and the credits. The entry hands it the store, the clock, and the sound, so it names none of them. `tests/shell/boundaries.test.ts` holds this, and that only `router.ts` touches an address.

## Choices made here

`DESIGN.md` doesn't settle these. Each can change, at the cost named.

1. **The log has `end` events as well as answers.** The streak needs to know a lesson was finished, and that can't be read from answers alone without the lesson's question list. Dropping `end` means storing that list or the result somewhere else.
2. **An `end` stores its result.** A checkpoint or test result is written as shown to the learner, so a later change to a pass rule doesn't rewrite history.
3. **Every event names its run in full**, kind and section and lesson, in place of pointing at a separate start event. Events then stand alone. It costs bytes, which compression takes back.
4. **Sections and lessons are named by ID text, not by position**, so reordering lessons doesn't change what an old event means.
5. **A test and a practice lesson belong to a section.** The card a test is taken on is that section's card.
6. **Event IDs are random**, 12 characters. No device ID and no counter, so two tabs never need to agree on anything to make one.
7. **`record` returns at once and the write follows.** Awaiting storage inside an answer's sound and motion would move timings that were tuned by ear. The journal closes the gap that leaves: the event is stored on its own before `record` returns.
8. **The backend is async** because a file in a native shell is. The iOS app's backend still stores each write in `localStorage` before it returns, so the journal's promise holds there too.
9. **A route is `{ name, params }` with text params**, and each step that adds screens adds its routes to the union. Nothing here picks hash addresses over path addresses.
10. **The host does the common teardown**, and `ctx.signal` exists so a listener outside `el` can't outlive its screen.
11. **`Sound` takes a cue by name and a note by number, and no voice.** A screen that could reach a marimba would tune one, and the cues were picked by ear as wholes. A single voice is in reach only of the dev build's sound door. The cost is that a new cue is a change to `Sound`.
12. **A merge keeps unknown courses and unknown event types, and a newer `version` is never rewritten.**
13. **The stored text is the compressed form**, and a backup code is the same text. Plain JSON of two years is past the 1 MB limit and the compressed text is under half of it. The cost is that the stored text can't be read by eye in the browser's tools, and that every write compresses the whole document.
14. **An answer from a run kind this build doesn't know still counts for review.** Dropping it would hide a miss. The cost is that the store can't filter events by the `Run` type alone, and that `run.kind` on a handed-over event is checked with `isRunKind` before a rule reads by it.
15. **A page that meets a newer build's document says so and saves nothing.** The other choices were to refuse to start, or to write and risk erasing what the newer build added.
16. **A test try with no `end` gets its verdict from its answers.** A try closed in the instant between its last answer and its `end` is then still the pass or the fail it was. The cost is that such a try's verdict follows the current rule, not the rule on the day it was taken.
17. **Backup and restore are on `Store`**, because the page that offers them is a screen and reaches saved progress only through `ctx.store`.
18. **A save stops waiting for the lock after two seconds.** Waiting for good would leave every later answer in the journal and nothing in the document. The cost is that two tabs can then write at once, which the rules for a browser with no Web Locks already cover.
19. **The journal is one key for each event, not one key for all of them.** Two tabs that rewrite one shared key can each erase the other's entry, and a lock can't be taken inside a tap. With a key for each event nothing is ever rewritten. The cost is that a backend has to list keys and remove one, and that a page reads a few small keys when it loads.
20. **Addresses are hash addresses.** A path address needs the host to send every path to the app, and the rule in `CLAUDE.md` is that nothing may depend on that. The cost is an address with `#/` in it. Changing it is a change to `router.ts` alone, since no screen builds an address.
21. **The shell ticks every button**, in place of each screen remembering to. The cost is the `data-h="own"` mark on a control with its own pattern.
22. **A run saves its question list when it starts**, in one `start` event, in place of rebuilding it from the log. A rebuild could change after a reload, a clock change, or a new build with new lesson data, so a learner picking a lesson back up could see other questions. The cost is a few hundred characters a sitting, about a fifth more stored text over two years of heavy use.
23. **A rewritten section maps the old IDs at read time**, in place of a one-time migration that writes new events. Written events would go into every backup code, and an old tab and a new one could each write them. The cost is a lookup each time the path is worked out.
24. **An answer keeps what was given and how long it took**, before anything reads them. The cost is a few characters an answer, which compression takes most of.
25. **Review goes by family, not by question ID**, so that a chord heard in a new key or a new spacing is the same thing to review, and a due one can come back as a question the learner can't have memorized. The cost is that what counts as one family is a rule in the engine, and changing it later moves when saved answers come due. Nothing saved changes.
26. **The account's ID is kept in a key of its own, `ridgesong.account`**, beside the session Firebase keeps. Reading the session takes Firebase's code, and a learner who never signed in must load none of it. The cost is two records of who is signed in. The server's side wins where they differ, and a session with no key is ended.
27. **A sync that is refused and one that failed are one word to a screen, `trouble`.** A learner can do the same about both, which is nothing, and the next sync tries again. The cost is that the page can't say an event was refused for a clock set ahead.
28. **A failed delete puts the account back as it was.** The other choice was to leave it half emptied and say so. The cost is that events a learner asked to delete are sent again until the next try goes through.
