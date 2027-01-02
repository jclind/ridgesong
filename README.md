# Ridgesong

A music theory course in short lessons. You answer on an on-screen piano keyboard, and each lesson takes a few minutes.

Play it at https://ridgesong.jesselind.com, or get the [iPhone app](https://apps.apple.com/app/ridgesong/id6854837277) on the App Store. Progress is saved on your device. An account is optional, and keeps your devices in step.

It is for people who already play by ear or from chord charts and never learned the names. The first three sections teach four common chords, 1, 4, 5, and 6m, in C and G, by sight and by ear.

## Status

Early. The first three sections play, each with eight lessons that end in a checkpoint, and a mastery test, with a stats page and a streak after each day's first, and home has each section's ridge. The course lists every section, and the songbook holds a tune for the first visit and one for each section. What comes after section 3 is not here yet. The You tab shows your streak, cards, and lessons, and Settings, behind its gear, gives a backup code that moves your progress to another browser, and a flag on each answer reports a question that looks wrong. The site also has a Credits page, a privacy policy at https://ridgesong.jesselind.com/privacy.html, a sound check page at `#/sound` that plays every sound the app makes, and a top edge check at `#/edge` for an iPhone that opens the app from its Home Screen.

## Run it

Needs Node 26.

```sh
npm install
npm run dev      # local server
npm run check    # types, lint, tests, and a production build
npm run check:browser   # the checks that need a Chrome on the machine
```

`npm run check` has to pass before a pull request is merged.

## Layout

- `src/` is the app. Plain TypeScript, built with Vite.
- `tests/` holds the Vitest tests.
- `tools/browser/` holds the checks that run in a headless Chrome. Set `CHROME_PATH` if Chrome isn't in a usual place.
- `netlify.toml` sets the redirect and the response headers for the hosted site.
- `DESIGN.md` records what has been decided. `IDEAS.md` holds what hasn't.
- `NOTICE` lists third-party work that ships with the app. The app's Credits page says the same.
- `privacy.html` is the privacy policy as a page of its own. Its words are in `src/privacy.ts`.
- `support.html` is the help page the App Store's support link opens.

## Contact

Bug reports and questions: apps@jesselind.com
