# Progress rules

What the app works out from the saved log: the streak, the freezes, the place on the path, a checkpoint's result, where a mastery test stands, XP, and the daily reminder's days. Nothing here is stored. Every function is handed the events and today, and gives the same answer for the same inputs.

The store that saves the log is in `src/store`. The contracts both follow are in `src/core/CONTRACTS.md`.

## The settings

`policy.ts` holds every default a person might want to change. Each is one value, and each has a test that fails when the value changes.

| Setting | Default | What it decides |
|---|---|---|
| `dayLesson` | lesson, checkpoint, review, practice, test: yes. warm-up: no | Which finished runs keep the streak |
| `failedCheckpoint.inksStop` | `false` | Whether a failed checkpoint inks its stop on the path |
| `failedCheckpoint.retry` | `'at-once'` | When a failed checkpoint can be taken again. The other value is `'next-day'` |
| `failedCheckpoint.countsAsDayLesson` | `true` | Whether a failed checkpoint keeps the streak |
| `failedCheckpoint.missesGoToReview` | `true` | Whether a failed checkpoint's misses come due in review |
| `freezes` | 2 at the start, 2 at most, 7 lesson days to earn one | The freeze reserve |
| `checkpoint` | 10 questions, 8 right, 1 miss by ear | A checkpoint's pass rule, when its section brings none |
| `test` | 12 questions, 6 by ear, out at miss 3 or at the second miss by ear, 1 try a day, open 4 days after the checkpoint | The mastery test |
| `reminder` | 7 days set ahead; Automatic is 5 PM until 7 days with a lesson, then the earlier middle of when the day's first lesson ended over the last 14 such days, rounded down to the quarter hour and kept between 9 AM and 9 PM | The daily reminder |
| `xp` | 10 for a finished lesson, review, or practice lesson, 25 for a passed checkpoint, 50 for a passed mastery test; 1 for each question right the first time and 5 more when all were, except on a test | What a finished run earns |

## The rules and their tests

| Rule | Function | Test file |
|---|---|---|
| A finished lesson, review lesson, practice lesson, or mastery test is the day's lesson. The warm-up isn't. | `countsAsDayLesson`, `lessonDays` | `tests/progress/streak.test.ts` |
| The streak rises one a day. A missed day uses a freeze, which keeps the number. With none left, the streak ends. | `streakOn` | `tests/progress/streak.test.ts` |
| A freeze returns after seven days with a lesson. Missed days pause the count. Nothing banks while two are held. | `streakOn` | `tests/progress/streak.test.ts` |
| Missed days are taken in date order. | `streakOn` | `tests/progress/streak.test.ts` |
| The run that gave its day a lesson, which no run before it had, is the day's first. | `keepsTheDay` | `tests/progress/streak.test.ts` |
| Every day a freeze has covered, streaks that ended included, is kept for the calendar. | `streakOn`, as `coveredDays` | `tests/progress/streak.test.ts` |
| A checkpoint passes at 8 of 10 with no more than one miss by ear. The third miss ends it, and so does the second miss by ear. The screen says which questions are by ear, since these rules don't know a question's kind. | `checkpointScore`, `checkpointVerdict`, `lostByEar` | `tests/progress/checkpoint.test.ts` |
| What a failed checkpoint does. | `lessonsDone`, `mayTakeCheckpoint`, `countsAsDayLesson`, `eventsForReview` | `tests/progress/checkpoint.test.ts` |
| One test try per card per local day, used at the first answer. | `testStatus` | `tests/progress/mastery.test.ts` |
| A test resumes at the same question that day, and fails if its day ends first. | `testTries`, `testTry` | `tests/progress/mastery.test.ts` |
| A try still open in a second tab can't go on once the day's tries are decided. | `testStatus` | `tests/progress/mastery.test.ts` |
| An answer may be saved only to the try that has the day, at the question it has reached. | `mayAnswer` | `tests/progress/mastery.test.ts` |
| What a try answered, and what the last failed one missed, for the miss screen and the practice lesson. | `tryAnswers`, `lastMissed` | `tests/progress/mastery.test.ts` |
| A question answered in two tabs at once counts once, by its first answer. | `testTries`, `tryAnswers` | `tests/progress/mastery.test.ts` |
| A test open past midnight belongs to yesterday. | `testTry` | `tests/progress/mastery.test.ts` |
| A finished run earns XP for finishing, for each question right the first time, and for none missed. A failed run earns nothing, and a run that ended twice counts once. | `runXp`, `totalXp`, `firstTries` | `tests/progress/xp.test.ts` |
| A try has as many questions as the list it saved when it began, so a rule that changes the count leaves a try under way alone. One with an answer its list doesn't hold is as long as the rule says. | `testTries` | `tests/progress/mastery.test.ts` |
| A test opens some days after its checkpoint was first passed, or the checkpoint of a section it replaces whole. A try under way that day goes on. | `testOpens`, `testWaits` | `tests/progress/mastery.test.ts` |
| A try is there to take once the test has opened, until the card is mastered or the day's try is used. | `testFree` | `tests/progress/mastery.test.ts` |
| A lesson is done when a run of it is finished. The next lesson is the first one not done. | `lessonsDone`, `nextLesson` | `tests/progress/path.test.ts` |
| A lesson of a section that a rewritten one replaces counts as the lesson its map names. With `whole`, a passed old checkpoint finishes the new section and a mastered old card is a mastered new one. | `lessonsDone`, `masteredSection`, `wholeFrom` | `tests/progress/path.test.ts` |
| Saved progress from every course that shipped loses nothing under the course as it is now. A rule may add days to a streak, and the longer streak may have spent a freeze to keep going. It may not shorten one, or cost a freeze with the streak the same. | all of the above, with `streakOn` | `tests/progress/lineage.test.ts` |
| Automatic's time: 5 PM until there are enough days with a lesson, then when the day's first lesson usually ends, rounded down and kept in the day's hours. | `automaticMinute` | `tests/progress/reminder.test.ts` |
| The reminder comes on 7 days, none before the first lesson, none on a day with its lesson, and not today once its time has gone. Each day says the streak keeps going while a freeze is held, ends at midnight once none is, or what's next with no streak. | `reminderDays` | `tests/progress/reminder.test.ts` |
| A won card's open mastery test is said on the first day without a lesson since it opened, and on no other. | `reminderDays` | `tests/progress/reminder.test.ts` |
| The first visit is over once any run is finished. | `firstVisitOver` | `tests/progress/path.test.ts` |
| The daily review is offered once the course has no lesson left. | `reviewOffered` | `tests/progress/path.test.ts` |
| What is due is taken with the last-missed first, the newest miss first, then the longest overdue. The order is the engine's, and the rules here only hand it the answers, through `eventsForReview`. It has no number to set. | the engine's `dueInTurn` | `tests/engine/review-order.test.ts` |

`tests/progress/flow.test.ts` runs one learner through all of it with the real store and the real engine.

## How a screen uses them

A screen reads `ctx.store.events(course)` and `ctx.store.today()` and passes both in. It never keeps a result between events.

- Before building a lesson, pass the events through `eventsForReview`, then through the engine's `inputsForRun`.
- After each answer of a checkpoint, call `checkpointScore`, then `checkpointVerdict`. Once the verdict is `complete`, record the `end` with that result at once, before any of the motion, so a tab closed on the last answer loses nothing. No miss comes back.
- Before recording each test answer, call `mayAnswer`, and `testTry` with the run's ID. If it says `failed` with an earlier `day`, the test was left open past midnight: show that day's miss screen and record nothing.
- When `testTry` says a verdict is decided and `recorded` is false, record the `end` with that verdict.
