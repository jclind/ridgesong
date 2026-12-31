# Engine

Music facts, questions, review, and the lesson builders. Plain TypeScript with no dependencies. Everything it returns is JSON-serializable data.

The engine is pure. It reads no clock, no storage, and no page, and it never calls `Math.random`. "Today" and the answer log are passed in. `tests/engine/boundaries.test.ts` holds this.

`src/core/CONTRACTS.md` has the rules for days, question IDs, and saved events. This page covers what the engine adds.

## Files

| File | What it holds |
|---|---|
| `pitch.ts` | Note spelling, pitch classes, MIDI numbers |
| `keys.ts` | Eleven major keys, their relative minors, spelled scales |
| `chords.ts` | Triads and sevenths of a key, chord numbers, naming a chord from its notes |
| `progressions.ts` | Voicing a chord or a change in a playable range, and the cadence that sets the key |
| `tunes.ts` | What a tune is, one melody line and the plain chords under it, and the tunes a question can ask about |
| `questions.ts` | The question kinds, checking an answer, and building a question again from its ID |
| `score.ts` | A line of written music, and its text in a question's ID |
| `lines.ts` | Writes new lines from rules and a seed |
| `reading.ts` | The question kinds about written music, their review families, and their words |
| `timing.ts` | How a line played with the beat went, note by note |
| `skills.ts` | The skills the learner sees |
| `review.ts` | The review boxes, replayed from the answer log |
| `course.ts` | The shape of course data, and when a lesson may ask a question |
| `lesson.ts` | The lesson builder and the daily review builder |
| `check.ts` | What is wrong with a section's data, in plain sentences |
| `explain.ts` | The answer sheet's line for a right and a wrong answer, the line that ends a change, the small name on an answer tile, and a chord or note as it is in another key, with the line for a learner who played it |
| `random.ts` | A seeded source of picks |

## Question kinds

A chord number is `1`, `2m`, `3m`, `4`, `5`, `6m`, or `7dim` in a major key. Scale numbers run 1 to 7.

| Kind | ID | The learner | Answer |
|---|---|---|---|
| `findHome` | `v1:findHome:C` | taps the home note | one tap, any octave |
| `findNote` | `v1:findNote:C:6` | taps the key for a scale number | one tap, any octave |
| `nameNote` | `v1:nameNote:C:3` | sees a named note and picks its number | a label |
| `hearNote` | `v1:hearNote:C:3` | hears a note after the cadence and picks its number | a label |
| `hearNote` | `v1:hearNote:C:3:compare` | hears a note and can play each answer beside it before picking | a label |
| `hearNote` | `v2:hearNote:C:3:low` | hears the same note an octave under middle C's | a label |
| `spellChord` | `v1:spellChord:C:5` | builds a chord | three taps, any octave and order |
| `nameChord` | `v1:nameChord:C:5:see` | sees a chord and picks its number | a label |
| `nameChord` | `v1:nameChord:C:5:hear` | hears a chord after the cadence and picks its number | a label |
| `nameChord` | `v2:nameChord:C:5:hear:wide` | hears the same chord in a named spacing, its root at the bottom | a label |
| `nameChord` | `v1:nameChord:C:5:compare` | hears a chord and can play each answer beside it before picking | a label |
| `hearBass` | `v1:hearBass:C:4` | hears a chord, then its lowest note alone, and picks that note's number | a label |
| `hearBass` | `v2:hearBass:C:4:wide` | the same, with the chord spaced `mid` or `wide`. Version 1 is the `low` spacing | a label |
| `followChange` | `v1:followChange:C:1:4:5` | builds two to four chords in order | three taps per chord |
| `fillChange` | `v1:fillChange:C:1-4-5-1:2` | hears three or four chords, sees every number but one, and picks the chord left out | a label |
| `pickChange` | `v1:pickChange:C:1-5-6m-4` | hears four chords after the cadence and names each one in order | a label per chord |
| `pickChange` | `v1:pickChange:C:1-5-6m-4:0.3` | hears four chords with the numbers at the given places showing, here the first and the last, and names the rest | a label per chord |
| `readChart` | `v1:readChart:C:1-4-5-1:2` | sees a chart of four bars in chord names and picks the number of the chord in one bar | a label |
| `moveChart` | `v1:moveChart:C:G:1-4-5-1` | sees a chart in one key and writes it again in another, a chord's name for each bar | a label per bar |
| `transposeChord` | `v1:transposeChord:C:G:5` | builds a chord in one key, then in another | three taps each |
| `tuneChord` | `v1:tuneChord:C:amazing-grace:6` | hears the tune over its chords and names the chord under one word | a label |
| `findHomeChord` | `v1:findHomeChord:C:6m-4-5:1` | hears three chords stop short, tries the phrase ending on the 1 and on the 6m, and picks the ending that sounds like home | a label |

Written music has six kinds of its own, in `reading.ts`. A line is four parts of an ID, its clef, key, meter, and notes, and a fifth for its chords when it has any: `treble:C:4-4:E4q.D4q.C4h_G4w`. A note is a letter, an accidental if it has one, an octave, and a length, `.` joins the notes of a bar, and `_` joins the bars. `w`, `h`, `q`, and `e` are the whole, half, quarter, and eighth, with `d` after one that is dotted. A rest is `r` and a length. The pitch is always spelled in full, whatever the key signature. `t` after a length is kept for a tie, which nothing writes yet.

| Kind | ID | The learner | Answer |
|---|---|---|---|
| `readNote` | `v1:readNote:treble:G4` | sees a written note and picks its letter | a label |
| `playNote` | `v1:playNote:treble:G4` | sees a written note and plays it | that key, in that octave |
| `playLine` | `v1:playLine:treble:C:4-4:E4q.D4q.C4h` | plays a written line | each key in order, in its octave |
| `playInTime` | `v1:playInTime:66:treble:C:4-4:E4q.D4q.C4h` | plays a written line with the beat, 66 to the minute | the same. When each came is shown and never marked |
| `markRhythm` | `v1:markRhythm:treble:C:4-4:E4q.D4q.C4h` | marks the beats a note starts on | the beats, counted from 1 through every bar |
| `whichLine` | `v1:whichLine:treble:C:4-4:C4q.D4q.E4q.D4q:C4q.E4q.F4q.D4q:C4q.D4q.F4q.E4q:1` | sees three lines and picks the one that plays, here the second | `A`, `B`, or `C` |

- A shipped ID never comes to mean a different question. To change what a question asks, add a kind or raise the version.
- `questionById` returns `null` for an ID it can't rebuild. It never throws.
- Hearing a chord and seeing it are separate IDs, so review tracks them apart.
- A heard chord has three spacings of its own, each with its root the lowest note: `low` and `mid` are the three notes stacked close, from the C below middle C and from middle C, and `wide` is the root, the fifth over it, and the third above that. They are version 2 IDs. Version 1's heard chord keeps the notes it shipped with, which is not always root position. Only a three-note chord has spacings.
- The answer tiles of a label question are not part of the question. The builder picks them for the lesson the question is asked in. A chord question's tiles are the chords the section has taught by that lesson, up to four, so it has two or three tiles early on. With one chord taught, the second tile is the next chord the section teaches.
- The prompts and the sheet's lines are the words a learner reads. One changes only with the course's copy, and `tests/engine/explain.test.ts` names each sheet line.

## Review

- What sits in a box is a family of questions, which `reviewKey` names from an ID. A chord heard is one family in any key and any spacing, `hear:4`. A note heard is one family in any key and either octave, `hearNote:5`. Every other question is a family of its own, so a chord built in G and the same chord built in C are reviewed apart. An ID this build can't rebuild into a question is a family of its own too, so one from a newer build's backup moves no family here.
- A written line is in the family of what it takes to read: `line:skip:even` for one whose widest move is a skip and whose notes are all one length, `line:step:mixed`, and the same under `time` for a line in time. A rhythm is `rhythm:beats`, and three lines to tell apart `which:line`. A family that is due comes back as another line of the family, from `readingMembers`. A line of notes all alike comes back as one bar, so a review is never longer than what taught it.
- A lesson draws a written line by its ID and not by its family, so one lesson can ask several of a kind, and it takes a line never played before while there is one.
- An answer to any question of a family moves the family. A family that is due comes back as one question, and where the lesson may ask more than one of its questions, not the one asked last, nor one that sounds the same notes under another ID. A review lesson's own by-ear places do the same for a chord that is due. `familyMembers` lists what a due family can come back as, and a lesson counts what it has asked by family. A chord heard comes back in its named spacings, and as version 1 only where that spacing has its own number as its low note: version 1 played the 1 in C, and the 4, the 5, and the 6m in G, with another note at the bottom. An old ID in a saved log still names its family. A daily review, like a review place in a lesson, never asks a question that is guided or only teaches, whether it is due or fills a place.
- Only an ID in a shape this build writes joins a family. Any other is a family of its own, so an answer from a newer build can't move a family here.
- Boxes are 1, 2, 4, 8, 16, 32, and 64 days. A first right day puts a family in the 2-day box.
- The unit is the learner's local day as stored on each answer. Review never reads a clock time.
- If any answer to a question on a day was a miss, that day is a miss day and the question is due the next day. The order of the day's answers doesn't matter, and neither does which lesson they were in.
- A day with only right answers moves the question up one box, however many times it was asked that day, and only if it was due. A right answer before that changes nothing.
- An answer counts whatever kind of run it came from.

## Lessons

Course data is a list of lessons. A lesson has ten places, each with a pool of questions to draw from, the ideas it teaches, and the ideas it may review. A lesson that brings a new idea also has `teach`, its teaching screen: a title, a line or two, and the parts to hear, each a chord or a run of notes on the lesson keyboard (MIDI 60 to 76), the new idea last.

- A lesson may ask a question only when every idea in it has been taught, in that lesson or an earlier one.
- A listening question waits longer. Each idea sets how many lessons pass after it is taught before the ear is tested on it alone.
- A place may name its own answer tiles, in `tiles`, where the lesson means to narrow them: a phrase with its ending to name has the tiles 1 and 6m. They follow the place's questions wherever the lesson draws one. A section may name tiles a question keeps wherever it is asked, in `tilesOf`: section 3's phrases with an ending to name keep the 1 and the 6m in its mastery test, a practice lesson, and a review, since the 4 and the 5 never end them. A section may name the tiles of a heard note, in `noteTiles`, when it asks for fewer than four notes by ear: section 1's are 1, 4, and 5, in a lesson, a review, and its mastery test alike.
- A chord or a note compared with its answers is the exception, and `isGuided` names it. It is how a chord is first heard, so it may be asked in the lesson that teaches the chord. It has an ID of its own, apart from the chord heard alone, and it never comes back as a review.
- A low note's tiles are the notes the taught chords stand on. A chord's low note is one family to review in any key and any spacing, `hearBass:4`. Its chord has the spacings a heard chord has, and the `low` one is version 1's, so no two IDs sound the same notes.
- By ear, a chord is a tile once its listening delay has passed, so no tile names a chord the ear can't be asked yet. A lesson's place by ear, unless it is guided, shows the answers its pool holds and no others, where those are two to four: "The 4 chord" asks the 1 or the 5 by ear, and "6m in G" the 6m, the 1, or the 4. A place's `tiles` and a section's `tilesOf` come first.
- A heard change joins its chords' numbers with a dash in one part of its ID, and `fillChange` ends with the place left out, counting from 0. Its chords sound from their roots, close, from the C below middle C. Four chords to name have one set of tiles for every place: the change's own chords, and other taught chords up to four. The answer is right only when every chord is. Each is reviewed as itself.
- A chart has four bars, one chord of three notes in each, and its ID joins their numbers with a dash, as a heard change's does. `readChart` ends with the bar asked about, counting from 0. `moveChart` names the key the chart is written in, then the key it goes to, and the two are different keys that both have every chord. Its tiles are the chart's own chords and other taught chords up to four, each by its name in the new key, in the order of their names. In the order of their numbers, a learner who knew only the first key could pick by place. The answer is right only when every bar is. A chart is read by sight, so it waits for no listening delay, and each is reviewed as itself.
- A phrase that finds home has three chords of three notes in a major key, joined with a dash in its ID as a heard change's are, and its ID ends with `1` or `6m`, the ending the course once marked as home. Its chords sound as a heard change's do. Each ending has its root at the bottom and the key's home note on top, so the ear goes by the chord and not by the top note. Its tiles are its two endings and no others. Which ending is home is the ear's own call, so either pick stands: the screen marks nothing wrong, the answer is saved as right with the ending that was picked, and the question never comes back. The question with a right answer is the one after it, a phrase heard whole with its ending to name, which is a `fillChange` with its last place left out and the tiles 1 and 6m.
- A tune's `stops` hold its words, a part of a word starting with a hyphen when it carries on the one before, as `-ny` after `pen`. `spoken` gives the part alone, which is what the prompt says. `lines` lists the stops that start a line of the words. A tune holds one chord number for each change, and no chord twice in a row.
- A second due review about a note's number, or about a word of the same tune, waits behind every other due review. So the white keys of an early lesson, or three words of one tune, don't fill a later lesson's review places.
- A question that only teaches never comes back as a review: a phrase tried with each ending, and a chord or a note compared with its answers.
- Up to three due reviews take the places a lesson marks as yielding. They are taken in `dueInTurn`'s order: a family whose last day with an answer had a miss first, the newest miss first, then the rest, the longest overdue first. The rule has no number in it: three places a lesson is `LESSON_REVIEWS`. A review has to be about ideas the lesson may review, and past its listening delay. A due family comes back as one of its questions that passes both. Or it is a question an earlier section taught: those keep coming back, with that section's answer tiles.
- A lesson asks a family once, with two exceptions. A chord heard in a named spacing is itself, and so is a low note and a note heard, so each can come again in another key, spacing, or octave. That keeps the last of three from being known before it sounds. A course's heard chords are all in named spacings, each with its root lowest. And a four-chord change is heard once, whole or with places given, and a change with a chord left out shows its screen, such as "1 ? 5 1", once, so the answer to one is never the answer to another. `heardOnce` names both. A mastery test and a practice lesson keep the same rules.
- A chord, a low note, or a note by ear is drawn by its answer first, among those its pool has left in that kind and key, and by spacing or octave second. `evenAnswer` does it for a lesson, a checkpoint, a mastery test, and a practice lesson. Drawn the plain way, a chord asked once in one spacing would have fewer left than the others and come again less often than chance. A mastery test and a practice lesson draw a word of a tune the same way, its chord first and a word over it second, and its tiles are the chords under the tune's words that the card can ask, by `placeTiles`.
- A place by ear draws any question of its pool, in a review lesson too. A place by sight draws what is due first in a review lesson, and then one the learner has never had, if its pool has one. By ear either rule would make the answer the thing just missed or the new chord.
- A place draws a question the lesson hasn't used. A question repeats only when the whole lesson has fewer than ten different questions. A sitting's saved answers, its stats, and picking it back up all go by question, so a section's lessons each need ten different ones.
- A checkpoint's mix is fixed and it takes no reviews. At least half its places are answered by ear, whatever each draws, and `check.ts` holds every checkpoint to that. A section marked `onPage` is about reading, and half its checkpoint is lines to play instead.
- A section with `test: false` has no mastery test, so its card is won for good and nothing offers one.
- Every other place draws a question the learner has never had, if its pool has one.
- A section's review lesson, marked `review`, gives every yielding place to questions seen rather than heard, since its other places are by ear: what is due, then what was missed on the most days, then what was seen longest ago.
- The review lesson of a section marked `onPage` takes what is due, with one single note at most, and fills the rest from its own pools with lines never played.
- The daily review takes every due review, in the same order, then fills from the section's pools with what was seen longest ago. Its last question is about a finished section's tune. It always has ten questions.
- Both builders take a seed, the run's ID. The same seed, answers, and day give the same questions.
- A run's own answers change what is due. So a run takes its answers and its day from `inputsForRun`: the whole log and today until its first answer, and after that the log as it stood at that first answer, on that answer's day. That is how a run reloaded at question six gets the same question six, even past midnight.

## The first visit

A course may have a `warmup`: the first visit's questions, each with the words it shows, and its tune, with the note list, how long a beat lasts, and the names to pick from. `check.ts` checks it. The tune may have `chords`, the plain chords under it, for a lesson that asks which chord is under one of its words. Then the tune is in `TUNES` under the same `id`, and `check.ts` holds the two together: the same notes, and under each word the chord the question's answer names. The first visit itself plays the tune alone. Two of its saved answers, `v1:startTune:TUNE` and `v1:nameTune:TUNE`, are no kind in the table above, so no build asks them again.

## A section's card

A section's `tune` is its melody, note by note, with an `id` that saved answers know it by. Its ridge has a stop for each of its lessons, each on a note of the tune. A section whose tune has more notes than it has lessons lists the notes that are stops in `ridge`, by their place in the tune, and `ridgeOf` gives the list either way. A `tuneChord` ID names a note by its place in the tune, so the tune's notes stay as they are when a section's lessons change, and only `ridge` does. Its `card` is what its checkpoint earns: the line under the tune's title, how long a beat lasts, the plain chords under the tune, and the names to pick from. `check.ts` checks it. The guess is saved as `v1:nameTune:TUNE` on the run that passed, and no build asks it again.

A section's `testOnly` is the questions its mastery test may ask and no lesson does, such as the chord under a word of its tune. `card.mastered` is the arrangement a mastered card plays: timed notes, each with its MIDI number, when it starts and how long it lasts in seconds, and its level, with its fade if it has one of its own. A note that is one of the tune's says which, by its place in the tune, and the ridge's stop on that note lights with it. Without one the card plays its own tune. Adding one changes data only.

A lesson may ask about a tune in a key other than its own: the lesson screen moves the tune and its chords to the question's key, by the shorter way up or down. A tune a lesson asks about that is on no card is in the course's `tunes`, with its key, its speed, and its chords, and its notes are the ones `TUNES` holds under the same `id`. `check.ts` holds a card and a lesson tune to the same rule: under each word a question can ask about, the chord that sounds is the chord the answer names. It also fails a card, or the first visit, that offers another section's tune as a wrong guess.

## The mastery test and the practice lesson

`mastery.ts` builds both from one section and a seed, the run's ID. A test ends on one question about the section's tune. Neither holds more than one change named whole, since four chords right at once is the heaviest thing a section asks. Neither asks a question that lets each answer be played first, and a question about a tune is about the section's own tune while it has one left to ask. `buildTest` shares its questions out among the section's skills and ends on the tune. Given a count to ask by ear, it shares that many among hearing chords, hearing notes, and the tune, and the rest among building, finding, and naming, where the section has them. `buildPractice` takes the questions missed in the last try and asks six about their skills and two about others, with the missed questions second and fourth, and a third one seventh. Neither reads a lesson's pools in order or takes reviews.

## Adding a section or a lesson

Write the section as data under `src/courses` and add it to its course's `sections`. `check.ts` then checks it with no test written for it: `tests/courses/every-section.test.ts` runs `courseProblems` on every course in `COURSES` and builds every lesson and the daily review. It fails with one plain sentence per problem, such as a lesson with nine places, a place with nothing to draw from, an idea no lesson teaches, a ridge whose stops don't match the lessons, a ridge whose second half draws its first half again, an ID two sections share, or a question asked before the lesson that teaches it.

What that check can't know is what the section means to teach. A section's own test file, like `tests/courses/section1.test.ts`, holds those: the order of its lessons, its checkpoint's mix, when a named change may appear.

## Reordering a section

Move entries in the `LESSONS` list of the section's file under `src/courses`. Nothing else stores a lesson's position. Then run the tests: `tests/courses/section1.test.ts` fails if the new order asks about an idea before the lesson that teaches it, or tests the ear on an idea too soon.

Saved events name lessons by ID, so reordering does not change what an old event means. Renaming a lesson's ID, removing a lesson, or rewriting a section does, so a section that takes another's place says so in `replaces`. `src/core/CONTRACTS.md`, under "Course changes", has the rules and the fixtures that check them.
