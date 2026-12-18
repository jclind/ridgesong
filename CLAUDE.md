# Ridgesong

A music theory course in short lessons. `DESIGN.md` records what is decided and wins over this file. `IDEAS.md` holds what isn't decided.

## This repo is public

Treat every commit, branch name, and pull request text as public.

- No email addresses other than apps@jesselind.com.
- No machine names, private network names or addresses, or home folder paths.
- No names of people, and no quotes from conversations.
- The README does not say how the app was built.
- Commits use the GitHub noreply address set in this repo's git config. Check `git config user.email` before the first commit in a new clone.
- Before pushing, grep the tree and `git log -p` for the things above.

Anything private a session needs, such as where the design mockups live, goes in `CLAUDE.local.md`, which git ignores.

## Rules

- `npm run check` passes before a pull request is opened: types, ESLint, Vitest, and a production build.
- Work on a branch. Changes reach `main` only by pull request.
- Versions are pinned exactly in `package.json`. `DESIGN.md` says why TypeScript is 6.0.3. Try TypeScript 7 again when typescript-eslint supports it.
- Third-party work that ships with the app is listed in `NOTICE` in the same pull request that adds it. Piano samples never enter the repo without their notice.
- Only arrangements written for this app enter the repo. Never commit note data transcribed from someone else's arrangement.
- Asset paths stay relative, and nothing may depend on `netlify.toml`'s redirect or headers to run. `tests/pipeline.test.ts` checks the paths.
- A screen never selects on a long press, and is sized to the visible page with safe-area padding. `src/app.css` has both rules.
- The engine in `src/engine` is pure: no clock, no storage, no page, no `Math.random`. Course content is data under `src/courses`, and a section's lesson order is the order of its `LESSONS` list. `src/engine/README.md` lists the question kinds and their IDs. A shipped question ID never changes meaning. A shipped section or lesson ID stays in the course, or the section that replaces it maps it in `replaces`, and saved progress recorded before a course change goes in `tests/fixtures/progress` first. `src/core/CONTRACTS.md` has the rules under "Course changes".
- A question never gives its answer away, and a hard question has a step before it. A review of the lessons settled the rules: what a change with a chord left out may show, no fixed place in a checkpoint, a place by ear that draws any question, one miss by ear in a checkpoint and a mastery test, and nothing guided in a test or in review. `DESIGN.md` lists them and `tests/courses/guessing.test.ts` holds them. A new section meets them before it ships.
- The progress rules in `src/progress` are pure too: they are handed the events and today, and they import only `src/core`. Every default a person might change is a value in `src/progress/policy.ts`. `src/progress/README.md` lists the rules and the test that names each. The store in `src/store` is the only code that writes saved progress. It puts each new event in the journal, one small key for each, before `record` returns, and clears it after the save that holds the event is confirmed.
- `src/dev` holds the state seeder, the fake clock, the dev hook, and the remount check. The entry loads it only when the build's mode is not `production`, because seeding replaces saved progress, and nothing else in `src` imports it. A deploy preview is built with `--mode preview`, which holds one file of it, `preview.ts`: the links that set up home's button, the streak page, a checkpoint, a lesson of any section, or a mastery test to try. `src/dev/README.md` lists the states. `npm run check:browser` runs the checks that need a real Chrome: two tabs on one saved progress, and the remount check. It is not part of `npm run check`.
- `src/core/CONTRACTS.md` holds the rules for days, question IDs, saved events, the storage document, and what a screen's controller may touch. Read it before working on the engine, saved progress, or a screen. Change it and the types in `src/core` in the same pull request.
- `src/shell` is the router, the host that mounts and tears down screens, the live region, the button tick, the shared parts, and the moves from one page to the next: the slide, the card that is carried, and in `move.ts` the way into a lesson and the way home from the streak page. Only `router.ts` reads or writes an address, and a screen takes nothing from the shell but `parts.ts`, `routes.ts`, and those moves. `src/core/CONTRACTS.md` has what each guarantees.
- `src/screens.css` is the screens' one stylesheet, in one order, with later rules winning. A rule meant for one screen whose selector matches on others is written `:where([data-screen="name"]) selector`. A step that builds a screen deletes the rules its picked design does not use. `src/app.css` loads after it and holds what belongs to the page.
- `src/lesson` is the lesson screen. Its mount finds the learner's lesson and saves a sitting's question list when the first question shows. The screen draws asks it is handed and holds no lesson content: a lesson's teaching screen and questions are course data, and the sheet's words come from `src/engine/explain.ts`. `sitting.ts` is the order of a sitting and its count of rights, `bar.ts` the bar that follows that count, and `review.ts` the page before the misses come back. `src/dev/lesson-sample.ts` holds the designs' samples, for the parity checks, in builds that are not production. `tests/lesson/boundaries.test.ts` holds what it may import and touch.
- `src/first` is the first visit. `place.ts` reads the log and says which step a learner is on, and nothing else keeps a place. Its questions and its tune are course data, in `src/courses/theory/warmup.ts`.
- `src/lesson-end` is the stats and the streak after a lesson, with the page about the mastery test before them when the course's first card was just won, `src/home` is home, its ridge, the range of every section's ridge that it drags along, and the move from one section to the next, and `src/streak` is the streak page and the calendar it shares. `src/lesson/next.ts` says what a learner plays next, and home, the course, and the streak page all ask it. A page that plays on arriving takes a note from `src/core/handoff.ts` and draws itself at rest without one. `tests/screens/boundaries.test.ts` holds what each may import and touch.
- `src/checkpoint` is where a checkpoint ends: the climb after a try that failed, and the lanterns and the section's card after one that passed. The lesson saves the result before either plays. `topic.ts` works out what the climb's sign says.
- `src/mastery` is a section's mastery test and its practice lesson: the page before a test, the skills after one that failed, and the reveal after one that passed. The questions come from `src/engine/mastery.ts`, and the lesson's screen asks them. The log alone says where a test stands, and every page asks it on opening.
- `src/course-page` is the course and `src/songbook` is the songbook, whose `slots.ts` reads the log for what each slot holds. `src/tabs` is what those two and home share, with the star on the Songbook tab while a mastery test is there to take, and `src/cards` is the card that leans under a finger, the small ridge on it, the tune it plays, the guess at its name, and the day its mastery test opens, as the songbook, a checkpoint's end, and the page after the course's first card all say it. Sections not written yet are in `src/courses/theory/planned.ts`. A tune a lesson asks about that is on no card is in the course's `tunes`. `tests/support/sample-section.ts` is a sample section for the engine's tests, and no build holds it. Nothing on a screen names a tune before it's earned.
- `src/about` is the About page and its two pages for the backup code. The store makes and reads the code. The page only puts it on the clipboard, through a function the entry hands it, and hands a pasted one back.
- `src/sound` is the only code that makes an audio context. A screen asks for a note or a cue by name through `ctx.sound` and never builds a sound. The voices' numbers were tuned by ear and are checked against the designs sample by sample, so change one only on a decision recorded in `DESIGN.md`. The rules that bring sound back on a phone, and the log the sound check page at `#sound` shows, are in `src/core/CONTRACTS.md` under Sound. `npm run check:browser` runs them against a real audio context made to misbehave.

## Writing

Plain words, short sentences, active voice, sentence-case headings. No em dashes.
