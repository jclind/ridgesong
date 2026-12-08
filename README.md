# Ridgesong

A music theory course in short lessons. You answer on an on-screen piano keyboard, and each lesson takes a few minutes.

It is for people who already play by ear or from chord charts and never learned the names. The aim after a month is that you can name the chords in what you play and recognize them when you hear them.

## Status

Early. The repo has the build pipeline and one page. The lessons are not here yet.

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
- `NOTICE` lists third-party work that ships with the app.

## Contact

Bug reports and questions: apps@jesselind.com
