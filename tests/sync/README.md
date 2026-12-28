# The tests of sync

From the fastest to the slowest.

- `sync.test.ts` holds one named case for each rule in `src/core/CONTRACTS.md`, Sync, against the server in memory in `tests/support/account.ts`. A fault that is fixed gets a case here that fails without the fix.
- `firestore-size.test.ts` checks UTF-8 byte weights and the limits before batching, without a server.
- `model.test.ts` plays 300 random scripts through the model below. `npm run check` runs the unit tests and model.
- `npm run stress:sync` plays the model on as many seeds as it is asked for. It is not part of `npm run check`.
- `rules.emulator.ts` and `firestore.emulator.ts` run the rules and the Firestore side against Firebase's emulator: `npm run check:sync`, which needs Java.

## The model

`tests/support/sync-world.ts` is a small world that the real `startSync` and the real store run inside. A seed makes a script of 10 to 120 steps. The world plays it, checks its rules after every step, then puts everything right, lets a few syncs go by, and checks the rules for a world at rest.

The world:

- One server with one or two accounts, each a stand-in from `account.ts` on one clock. It can show a write up to `SETTLE_MS` after its stamp, refuse an event, and never hold another.
- One to three devices. Each is a browser: one saved progress, one `localStorage` for what sync keeps, one set of named locks or none, and up to three tabs. A tab that closes gives up its locks, and a lock its code asks for after that is never given: a closed page runs nothing. A step that is not given the lock is skipped, and the rules at rest hold that the next one makes up for it. A tab is a store and maybe a sync, signed in to an account or to none.
- Its own time. `setTimeout` is replaced while a script plays, so a 30 second wait for a lock takes no real time and a script plays the same way every time.

What a step can do: record an answer, ask for a sync, let time pass, hold requests and let one go (answered, answered with the answer still on its way, or lost), open, close, or reload a tab, go offline and back, make saving fail and work again, arm `diskOnPull` to refuse a save on one of the next three nonempty pull pages, block `localStorage`, lose what sync kept, the device's account, the saved progress, or all of it, with the tabs open or between two visits, refuse an event and take it later, hand a tab an event the server can never hold, restore one device's backup code on another, end a sign-in and bring it back, stop a sync, have a listener stop it on its first word, sign out without erasing, erase a device only after its account holds every saved event and every event in the acting tab, sign in again to restore the log, sign in as another account, have the learner say yes, set the device's clock back, and keep a tab from hearing of another tab's saves for a while.

## The rules it checks

After every step:

- `mixed-accounts`: a page is merged, and a batch is sent, only while the device is the sync's own account's. No account's server holds an event unless a device that held it had joined that account.
- `key-overwritten`: sync writes the device's account only over nothing.
- `sent-not-held`: what sync kept never says the server holds an event it doesn't.
- `lost-own-event`: an event a device made and saved stays in its saved progress until a confirmed erase.
- `erased-unsent`: every event saved on the device or held by the acting tab was already held by its account. An event only another tab holds in memory is outside this promise. CONTRACTS.md also records the gap between the final read and commit and a tab running a build from before generations. The model uses this build's stores and does not manufacture those two gaps.
- `erased-server-event`: erasing a device changes no event on the server. A named script erases, signs in again, and restores the account copy. The model runs up to three final network saves followed by the store's synchronous local check. It plays an answer in another tab during those saves, with no pause in that tab, and refuses after a third miss. Sync confirms held IDs. It gathers no other tab's memory. The account and screen tests hold the Settings path and its refusal words.
- `after-stop`: after `stop()` nothing is merged, written down, said, or asked of the server.
- `unfit-sent`: an event the server can never hold is never sent.
- `unsaved-page-sent`: an ID from a page this sync could not save stays out of its pushes until its pull saves it. A new sync forgets that list. Any accepted repeat must have the same ID, course, day, and event text already held by that account. The model's server refuses a batch after sign-in ends before it holds anything, so this check has nothing to say there. `mixed-accounts` still checks whose device sends it and which accounts may hold it.
- `wait-refusal-split`: a refused push during the storage wait is never followed by a smaller part of that batch in the same sync step. Named scripts reload after storage recovers and end a sign-in during the wait.
- `unsaved-page-read`: after an unsaved merge, the same sync asks for no more pages before the hour-long retry is due, unless its clock went back. A reload, a new visit, or another tab has no wait and pulls at once. A named script fails on the middle page, asks again without pulling, reloads and pulls once, then recovers at rest.
- `owed-pull`: once a device's steps have ended, a sync that was asked to pull says nothing is wrong only if a pull reached the end of the log.

At rest, with every device online, saving, and signed in, after nine syncs each more than a minute apart and one of them an hour on:

- `not-converged`: every device on an account holds the server's events, the server holds the device's, except the ones it refuses or can never hold, and every tab holds what its device saved.
- `wrong-problem`: a sync says `refused` when its device holds an event the server refuses, `other-account` on another account's device, and otherwise nothing.
- `never-ends`: every sync that was asked for has ended.
- `reads-at-rest` and `pushes-at-rest`: one more sync reads no document and sends nothing.
- `reads-bound`: coming to rest, a sync read at most three times what the server holds. It reads the log once at worst, and each entry once more when it settles.
- `reads-next-visit` and `pushes-next-visit`: every tab is opened again, and the new visit reads no document and sends only events the server refuses.

Six rounds are enough to come to rest: everything unsent goes up in the first or second, the other devices read it in the next, and an entry is read once more a minute later before it settles.

## What the model leaves out, and why

Each of these is a known limit of sync or of the model. A seed that broke a rule for one of these reasons was not made to pass by loosening the rule: the model was changed to not do the thing, and it is written here.

- A device clock that jumps ahead of the clock that wrote what sync kept. That is a clock set forward between two visits, and also a clock set back while one tab stays open and another opens after: the older tab's clock is then ahead of the newer one's. Seed 145744 of the first wide run found the second, where a tab settled an entry a minute early and never read one the server showed late. In the model a clock is only set back, and every tab of the device is opened again when it is. `CONTRACTS.md` names this limit.
- `localStorage` answers at once, as a browser's does, so one tab's read and write of the device's account have nothing between them. With no lock, two accounts that start in the same instant on a new device both write, the later one wins, and the earlier one's next check finds it. A device store that took its time between the two could let both in.
- A device's account lost under an open tab comes back: the page that last read it writes it again at its next sync, as `webSyncDevice` does. So at rest every sync is asked once before the model looks at whose each device is.
- Saved progress lost under an open tab. The tab still holds every event in the page and saves them all at its next change. The model starts a new visit on such a device before it checks the world at rest, which is when sync finds the loss.
- A store that couldn't save tries again at its next change. At rest the model hands an empty merge to a tab whose sync brings it none, as the learner's next answer would.
- The cost of two tabs: an event sent twice, a log read twice. The model counts them and holds no rule against them.
- A newer build's saved progress, a document on the server the app didn't write, one event ID under two courses, and events removed on the server. `sync.test.ts` and the emulator tests hold the first two.
- Firestore itself. The stand-in server refuses and answers as `account.ts` says. `firestore.emulator.ts` plays a smaller random run against the emulator and the real rules.

## When a seed breaks a rule

`npm run stress:sync` prints the rule, the seeds that broke it, and the first of them shrunk to the fewest steps that still break it, with every step and what happened in it. To play one again:

```
npm run stress:sync -- --seed 2890
npm run stress:sync -- --script broken.json
```

`--script` takes the line of JSON a failure prints. `--seeds`, `--from`, and `--jobs` set how many seeds, the first one, and how many processes. `--stats` prints how often each thing happened.

A script is plain data, and every number in a step is read against what is there when it plays, so a script with steps taken out still plays. Changing the list of steps in `sync-world.ts`, or their weights, changes what every seed plays.

## Rules and save failures

Only Apple sign-in (`apple.com`) may read or write the owner's events. Course names allow 64 UTF-8 bytes and event JSON allows 65,536. The sender weighs the same bytes. The emulator cases check exact byte limits and one byte over for two-, three-, and four-byte characters. They also check another provider and a token without a provider. Dates still allow `0` for carried events with no real day and old dates from a device clock set back before its first event.

A page that cannot be saved ends the pull. Its events stay out of the saved cursor and sent list. Sync says `failed` and keeps `blockedAt` and the page's IDs as `unsaved` only in this sync, in this tab and visit. Neither goes into sync memory, and old fields there are ignored. Pull requests wait `RETRY_MS`, one hour, across focus and online events in this visit. A failed save starts the wait again. A clock set back makes the next try due. Own answers may still be sent, and the unsaved IDs stay out of this sync's pushes until a pull saves them. A push during the wait leaves a refused batch whole and asks for no extra pull. A pull that saves clears the delay.

A reload, a new visit, or another tab knows nothing of the wait or unsaved IDs and pulls at once from the settled place. A later save may have put a previously unsaved event in the store without putting it in `sent`. The first pull meets it again before pushing, unless the pull fails or stops at an earlier unsaved page. A later push can then repeat it. Firestore uses the same account and document ID and accepts only matching course, day, and JSON text. The repeat changes only its server stamp and costs another read. If sign-in ends between pull and push, the batch is refused and changes nothing. The model checks accepted repeats and the same sync's unsaved IDs separately, so a refused attempt is not mistaken for a changed event.
