# Ridgesong

A music theory course in short lessons. You answer on an on-screen piano keyboard, and each lesson takes a few minutes.

Play it at https://ridgesong.jesselind.com. Progress is saved in your browser, with no account.

It is for people who already play by ear or from chord charts and never learned the names. The aim after a month is that you can name the chords in what you play and recognize them when you hear them.

## Status

Early. The first section's eight lessons, its checkpoint, and its mastery test play, with a stats page and a streak after each day's first, and home has the section's ridge. The course lists every section, and the songbook holds the first two tunes. What comes after section 1 is not here yet. The About page gives a backup code that moves your progress to another browser, and a flag on each answer reports a question that looks wrong. The site also has a Credits page, a sound check page at `#/sound` that plays every sound the app makes, and a top edge check at `#/edge` for an iPhone that opens the app from its Home Screen.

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

## Contact

Bug reports and questions: apps@jesselind.com
