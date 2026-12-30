# Dev tools

Code for putting the app in a known state and checking a screen. None of it ships: the entry loads this folder only when the build's mode is not `production`, and `tests/pipeline.test.ts` fails if a production build holds any of it. The reason is the seeder, which replaces saved progress.

To use it against a built copy, run `npm run build:check`. That writes `dist-check/`, the same site with the hook in. `npm run dev` has it too.

## The state seeder

`seed.ts` makes saved progress for a named situation by playing a learner through the real store, the real builders, and the course data. Nothing is written by hand, so every seeded log is one the app could have produced. A state always ends now, by the clock it is given.

| State | What the app should show |
| --- | --- |
| `fresh` | The first visit, from its start. Nothing saved. |
| `first-question` | The first visit with its first question answered. The second is next. |
| `first-tune` | The first visit's dotted keys, its questions done. |
| `first-card` | The first visit's card, its tune still to name. |
| `played-before` | Home. One lesson, and no first visit. |
| `warmed-up` | Warm-up finished today. Lesson 1 next, no streak. |
| `lesson-3-next` | Two lessons, on the two days before today. Streak 2, today open. |
| `lesson-3-done` | Three lessons, the third today. Streak 3, today kept. |
| `lesson-3-open` | The third lesson left today after four questions. Home's button says Continue, and starts it over. |
| `lesson-2-next`, `lesson-4-next`, `lesson-6-next`, `lesson-7-next` | That lesson of section 1 is next, every lesson before it done, one a day. Today open. |
| `checkpoint-next` | Every lesson done, the last one yesterday. |
| `checkpoint-last` | On the checkpoint's tenth question, eight right. |
| `checkpoint-edge` | On the checkpoint's tenth question, seven right and two missed. |
| `checkpoint-failed` | Checkpoint failed today. Still the next stop, today kept. |
| `section-done` | Section 1's checkpoint passed today. Section 2 is next. |
| `section-2-partway` | Three lessons of section 2 done, the third today. |
| `section-2-lesson-1` to `section-2-lesson-7`, and the same for sections 3 and 4 | That lesson is next, everything before it done, one a day. Today open. |
| `miss-comes-first` | Lesson 7 open today on its sixth question, the first of its review places. It is the chord missed by ear in lesson 6 yesterday, spaced another way, ahead of the reviews that have waited longer. |
| `two-keys` | Section 2's third lesson is open today on its first question, a chord to build in C and then in G. |
| `read-chart` | The same lesson, open on its second question, a chord chart in G with one bar to name. The next moves a chart from C to G. |
| `four-chords` | Section 2's fourth lesson is open today on its first question, four chords to name by ear. |
| `heard-change` | Section 2's seventh lesson is open today on its third question, a change heard with one chord left out. The next names four chords by ear. |
| `earned-tune` | The same lesson, open on its first question, the chord under a word of section 1's tune. |
| `tune-and-home` | Section 3's seventh lesson is open today on its first question, the chord under a word of a tune that is on no card. The next asks which ending sounds like home. |
| `which-is-home` | Section 3's fourth lesson is open today on its first question, which asks which ending sounds like home. |
| `section-2-checkpoint-next`, `section-3-checkpoint-next`, `section-4-checkpoint-next` | Every lesson of that section done, the last one yesterday. Its checkpoint is next. |
| `section-2-last`, `section-3-last`, `section-4-last` | On the tenth question of that section's checkpoint, eight right. |
| `section-2-done`, `section-3-done`, `section-4-done` | That section's checkpoint passed today. |
| `review-due` | Every section finished, the last one yesterday. Today open, and the review is what there is to play. |
| `review-done` | Every section finished, and today's review lesson done. |
| `freeze-used` | One missed day, covered by a freeze. One freeze left. |
| `freezes-gone` | Two missed days, each covered. Streak 5, no freezes, the next in 3 days of lessons. |
| `streak-lost` | Three lessons, then three missed days. Streak 0, no freezes. |
| `test-waiting` | Section 1 finished yesterday. Its mastery test opens in three days, and its card offers a practice lesson. |
| `test-ready` | Section 1 finished four days ago, a lesson of section 2 each day since. Its mastery test opens today, not tried. |
| `test-last` | On the mastery test's twelfth question, no misses. It passes on either answer. |
| `test-edge` | On the mastery test's eleventh question, two misses. Another ends it. |
| `test-open` | Today's mastery test try is five questions in. |
| `test-failed` | Today's try failed. Next try tomorrow. |
| `mastered` | Mastery test passed today. |
| `section-4-test-ready` | The first four sections finished, the fourth four days ago. Its mastery test opens today, not tried. |
| `chord-by-sight`, `section-4-chord-by-sight` | A lesson open today on its first question, a chord shown on the keys to name: section 1's second lesson, and section 4's sixth. The tiles are numbers with nothing under them until Check. |
| `section-4-loop-back` | Section 4's sixth lesson open on its eighth question, the first of its review places. Two loops in D were missed the day before, in lesson 5. They come first, ahead of the reviews that have waited longer, and each comes back as another loop. |
| `year` | Every section, then a review lesson a day for a year. For speed checks. |

A new state is a few lines in `SEED_STATES` and a test in `tests/dev/seed.test.ts` that says what the progress rules make of it. The test that lists the names fails until both are there.

## The startup screen

The app shows it each time it is opened, and the site never does. `?startup` in the address shows it in a dev build, a check build, or a deploy preview. It goes with a seed or a try link, as in `?seed=lesson-3-next&startup`.

## The dev hook

`hook.ts` puts `ridgesongDev` on the page.

```js
ridgesongDev.states                  // every state and what it should show
await ridgesongDev.seed('review-due') // replace saved progress, then reload
ridgesongDev.shiftDays(1)            // the app's date moves a day on, then reload
ridgesongDev.setNow('2026-12-25T09:00')
ridgesongDev.reset()                 // back to the real date
ridgesongDev.clear()                 // forget saved progress
```

The address does the same before the app starts: `?seed=review-due`, `?days=3`, `?now=2026-12-25T09:00`. With `?seed=`, `?name=Sam` gives the seeded learner that name. A state it doesn't have stops the app from starting, with the reason in the console. The date is applied first, so `?now=...&seed=...` seeds a state that ends at that moment. The hook takes those words out of the address once used, so a reload doesn't seed again.

The date offset is kept in `sessionStorage`. It lasts through reloads in one tab and never reaches another tab.

The host isn't built yet. When it is, it reads the date through the hook where there is one: `openWebStore({ now: window.ridgesongDev?.now })` for the store, and `ridgesongDev.clock(base)` for `ctx.clock`. Until then the offset is stored and nothing reads it.

## The pages after a lesson

The stats, the streak, and home after a lesson each play only when the page before sent the learner there, so an address alone shows them at rest. `finish.ts` takes the last lesson in saved progress, such as a seeded one, and goes to one of them as if that lesson had just ended:

```js
ridgesongFinish('stats')         // then Continue leads on through the streak to home
ridgesongFinish('streak')
ridgesongFinish('home', false)   // after a lesson that wasn't its day's first
```

## Clocks

`clocks.ts` has two.

- `createFakeClock(startAt)` only moves when told. `advance(ms)` fires each timer and frame that comes due, in order, with frames on a 60 a second grid. `setNow` and `shiftDays` jump the date the way a learner changing the device clock would, and leave timers alone. `pending()` counts what is still waiting.
- `shiftClock(base, offset)` is a real clock with its date moved, for a run in a browser where animations should play as they do for a learner.

## The remount check

`remount.ts` runs the remount test from `src/core/CONTRACTS.md` on any screen. It needs a page, so it runs in a browser:

```ts
const report = await checkRemount({ mount, route, length: 1200, drive: (el, at) => at(300, () => el.querySelector('button')?.click()) });
```

It mounts the screen, plays `length` milliseconds on a fake clock, and disposes it the way the host does. Then it does the same three more times, stopping partway, and once more to the end. It reports a timer, frame, or listener set on the page itself, a sound made outside `ctx.sound`, any change outside the screen's element, anything done through `ctx` after dispose, a timer started on `ctx.clock` after dispose, a `dispose` that throws when called twice, and a last run that differs from the first.

It can't see a listener on an element outside `el` other than `window`, `document`, the root, and the body, and it can't see network requests left open.

`npm run check:browser` proves it on a screen that keeps the rules and on eleven that each break one.
It runs it on the app's own screens as well: home, the course, the songbook, the stats, the streak, the two ends of a checkpoint, the mastery test, where it ends, the practice lesson, the review, Credits, the sound check, and the shared parts page.

`watchPage` in the same file is the counter of timers, frames, and listeners left on the page. The browser check uses it on the real router and host too, where the clock is the page's own.

## The shared parts page

`parts.ts` is a screen at `#/parts` that shows the parts every screen shares: the pill, the outlined pill, the round close button, the round back link, and the tab bar. `#/parts?part=pill` shows one part alone, where it sits in the designs, with `id="part"` on it. That is the page a part is measured on, and the page to look at after changing a shared part. A press says the part's name through the live region.

## The sound door

`sound.ts` puts `ridgesongSound` on the page in a build that is not `production`. A screen can ask `ctx.sound` for a note or a cue and for nothing smaller. This door also plays one voice at a time, which is what a check needs to compare a voice with the designs sample by sample.

```js
ridgesongSound.sound.cues.right()      // a cue, as a screen asks for it
ridgesongSound.sound.note(60)          // a piano note
ridgesongSound.voices.marimba(84)      // one voice: marimba, glass, block, tick, whoosh, synth
await ridgesongSound.ready             // true once the piano has loaded
ridgesongSound.engine.log()            // what happened to the audio context
ridgesongSound.engine.facts()          // its state, its clock, how many times it was rebuilt
```

The sound check page at `#/sound` and the top edge check at `#/edge` are not part of this folder. They change no saved progress, so they ship, and a phone can open them on the hosted site. A deploy preview links both from the end of the course, because an app opened from the Home Screen has no address bar.

## The ways in on a deploy preview

`preview.ts` is the one part of this folder a deploy preview holds. Netlify builds a preview with `--mode preview`, and on a preview's own address the end of the course page links ways in. Among them: `fresh` and `first-tune`, which open the first visit at its start and at its three dotted keys, `first-home`, which opens home as the first visit leaves it, `warmed-up`, `lesson-3-next`, `lesson-3-open`, and `lesson-3-done`, which open home with a different word on its button, `streak-page`, which plays the streak page after `lesson-3-done`'s last lesson, `stats-home` and `stats-streak`, which play the stats page after that lesson, with Continue going home or to the streak page, and the states `checkpoint-next`, `checkpoint-last`, `checkpoint-edge`, `section-done`, `section-2-partway`, `section-2-last`, `test-ready`, `test-last`, `test-edge`, `mastered`, and `test-failed`. Each lesson of sections 2 to 4 has one too, `section-4-lesson-1` to `section-4-lesson-7`, with `section-4-checkpoint-next`, `section-4-last`, and `section-4-test-ready`, which opens the songbook on section 4's card with its mastery test to take. `chord-by-sight` and `section-4-chord-by-sight` open a lesson on a chord shown on the keys, and `section-4-loop-back` opens one on a missed loop that comes back as another. Each replaces that preview's saved progress and opens the app there. The one for `section-done` opens home as it moves to section 2, each time it's followed. The ones for `test-ready` and `mastered` open the songbook on that card, and the one for `test-failed` opens the practice lesson. `review-question` opens a lesson on a question with the review label, `miss-comes-first` opens one on yesterday's miss in the first review place, `two-keys` opens one on a question in two keys, `heard-change` opens one on a change heard with one chord left out, with four chords to name after it, `review-lesson-next` opens home on a section's review lesson, and `course-done` opens it with only the review left. Each is an address, `?try=` and its name, that works in a fresh browser. A production build holds none of it, and `tests/pipeline.test.ts` checks that.

## The stand-in for accounts

`account.ts` stands in for the server's side of accounts: who is signed in, and each account's events. It keeps both in the page's own `localStorage`, under `ridgesong.standin.`, so every state of You, Settings, and the offer of an account can be tried and nothing is sent anywhere. There is no Apple sheet yet, so Continue with Apple on these builds signs in a made-up learner at once.

A deploy preview always has it. Its try links, at the end of the course, open each page in each state:

- You: `you` with no account and no name, `you-in` signed in with a name, `you-problem` with a save that has kept going wrong, `you-leaving` signed in to an account whose delete didn't finish, `you-leaving-fresh` the same on a device that has played nothing, where the first visit is not over, reached as a learner reaches it, from the page for one who has played before, `you-ask` on a device another account was saved to before, and `you-signin-fails`.
- You, the name and the numbers: `you-long` with a name of two words and 24 characters, the most a name holds, and `you-far` a year in, with a streak in the hundreds and XP in the thousands.
- You, for other learners: `you-new` after the first visit alone, `you-one` with one lesson, `you-streak-lost`, `you-froze` with a day a freeze covered, `you-three` with three sections reached, and `you-mastered` with a foil card.
- Settings: `settings` with no account, `settings-in` signed in, and `settings-reminder` with the app's daily reminder row. `signout`, `startover`, `delete`, `delete-asks`, and `delete-fails` are the pages that ask once. `backup` is the backup code's page, `backup-new` the same with nothing saved, and `played` the page the first page's link opens, with `played-none` for an account that holds nothing and `played-away` for one that couldn't be reached.
- After a lesson: `offer` is the page after the first section's card, and `after` the stats page with the offer's row over Continue.

Every try link, these or any other, first puts the stand-in back to nobody signed in and nothing on its server, since sync would bring the last link's progress into the next.

A deploy preview built with a Firebase config in `VITE_FIREBASE_CONFIG` lists one more link, `apple`, "Sign in with Apple, for real". It starts from nothing saved and puts the preview on the real server's side, where it stays until any other link is opened. Every other link is on the stand-in, so made-up progress never reaches a real account. Firebase lets a sign-in window open only from a domain on the project's list, so the preview's own address has to be added there first.

A dev build has no accounts until its address asks, since the browser checks run a dev build and check the app as a production build has it. Any of the words below turns accounts on for the tab, and `?account=off` turns them off:

- `?account=` and one of `out`, `in`, `asks`, `offline`, `trouble`, `lasting`, `ask`, `signin-fails`, `delete-fails`, `leaving`, `undeleted` puts the stand-in in that state. `leaving` is signed in to an account that is marked as being deleted, which is also where a delete that fails on the stand-in ends, since it fails after the mark. `undeleted` is signed out after a delete that didn't finish. `asks` is signed in and says Apple will ask for a sign-in once more before deleting, though the stand-in shows nothing. `lasting` is `trouble` that has already gone on for three days, which is the only one of them a learner is shown. With `?seed=`, it does so over that saved progress.
- `?server=emulator` runs on Firebase's Auth and Firestore emulators in place of the stand-in. That is the real account and sync code, with only the way in made up. `?apple=` and a name says which learner signs in, so two browsers that name the same one are one account. Both are kept for the tab. Start the emulators first: `npx firebase-tools emulators:start --only auth,firestore --project demo-ridgesong`.
- `?server=window` runs on the emulators too, with the site's own way in: the window `src/account/apple.ts` opens, where a page of the Auth emulator's stands in for Apple's. The browser needs the internet for it, since Firebase loads a script of Google's to talk to the window.

`npm run check:accounts` is that second way, driven: it starts the emulators, builds the app, and takes two browsers through signing in from You and from the first page's link, an answer going up and coming down, signing out and deleting from Settings, and a second account's question on the same device. It also runs two tabs of one browser, a delete that stops after the account is marked, a device with nothing on it that signs in to that account, and a page with the browser's lock manager taken away, which must have no accounts at all.

`ridgesongFinish('offer')` in the console opens the offer of an account as the page before it leaves it, and `ridgesongFinish('stats', false)` the stats page with the offer's row.

A seeded event's ID is made of the letters the server takes, so a seeded log syncs like a played one.

## The haptics log

`haptics.ts` gives the shell touch feedback that logs each pattern's name and the page clock, on `window.__haptics`, in the shape the designs' own log has. The web has no motor, so this is how the parity checks compare which pattern a screen asks for, and when.

## The lesson's samples

`lesson-sample.ts` is the design's own six-question lesson: the 5 chord's teaching screen, then a note to find, a chord shown, a note and a chord heard, a chord to build, and a change. It opens at `#/lesson?sample=picked`, with the looks the design picked, and at `#/lesson?sample=plain`, as the question screen was first drawn. Two more bring their misses back as a real lesson does: `sample=ten`, the ten questions the progress bar and the review page were drawn with, and `sample=two`, the shortest lesson that can reach both. A sample saves nothing and its report goes nowhere. The parity checks compare the lesson screen with its design on it, because parity is about the screen, not the content.

`tools/browser/pages/lesson.ts` plays six real lessons of section 1 through the real shell, on saved progress in memory and the fake clock, reading the bar after every answer, and runs the remount check on the lesson screen.

Settings' `?page=startover` asks once and clears saved progress, the name, and device account records, then opens the first page. Its Danger zone appears only with a row: Start over while signed out with something saved, Delete account while signed in. Settings sign-out now clears the device only after a confirmed last save and opens the first page. A refused sign-out stays on its page. You after a completed delete has the arrival note and no account push until the page is left or somebody signs in. Seeding clears all progress generations and the erase record before installing the seed.
