# Design decisions

What has been decided about Ridgesong, and why where the reason is short. Code and pull requests follow this file. Undecided things live in `IDEAS.md`.

## What it is

- A free web app that teaches music theory in short lessons on one path. Answers are tapped on an on-screen piano keyboard.
- For people who play by ear or from chord charts and lack the names.
- No promise of a result. The first three sections teach four common chords, 1, 4, 5, and 6m, in C and G, by sight and by ear, and nothing claims more until a test with learners shows it. Scale numbers are the method, not the goal.
- No sign-up and no placement quiz before the first question.

## The course

- Theory and hearing share one path. A unit goes: hear it, name it, spell it on the keyboard.
- A blind listening question for an idea arrives a unit or two after the idea is taught, and returns through review.
- Each new idea opens with a short card: a sentence or two, a keyboard picture, a sound.
- A cadence sets the key before every listening question.
- Keys in order: C first, then G and D, then F and Bb, then the rest.
- Twelve sections. Section 1 is three chords in C, in eight lessons: the scale numbers and the 1 chord, the 5, the 4, the low note, a practice lesson with nothing new, a change heard, charts and the chord under a tune, and a checkpoint. A section's ridge has a stop for each lesson, and its tune can have more notes than that.
- Section 2 is the key of G: the three chords heard in G before anything is spelled there, G spelled, a chart moved from C to G, four chords named by ear in C, a practice lesson, four chords named in G, the chord under a word of "Amazing Grace" in both keys, and a checkpoint, which builds one chord in C and then in G. Its tune is the second line of "Ode to Joy", which ends at home.
- Section 3 is the 6m chord: the chord in C, the chord in G, the loops most songs go around, which chord is home, a practice lesson, the loops in G, the chord under a word of a tune with the 6m in it, and a checkpoint. Its tune is the closing line of "Auld Lang Syne". The lesson's tune is "Loch Lomond", which is on no card, so the section's own tune stays a surprise.
- When a tune has more notes than its section has lessons, the notes that are stops fall on a steady beat, two beats apart after at most a pickup note, so the stops light evenly as the tune plays. Decided 2026-12-16, after stops chosen for the shape they drew lit unevenly and were hard to follow.
- A tune's name goes on no screen before its checkpoint is passed, so no card and no first visit offers another section's tune as a wrong guess. The first visit's third name changed from "Ode to Joy" to "London Bridge" on 2026-12-16 for that.
- Section 1 was the key of C in nine lessons, with six chords and a lesson in G, until 2026-12-15. A lesson finished there counts as the lesson here that teaches the same chord, its passed checkpoint finishes this section, and its passed mastery test keeps the card mastered. `replaces` in the section's data holds the map.
- What a finished section taught keeps coming back in the next one's lessons when it's due. Every question names its key, since two keys can come up in one lesson.
- The app holds several courses from the start, so a second one can be added without reshaping saved progress.
- Flats and sharps are written Bb and F#, because the music symbols fall back to another font.

## The ridge

- The path is a mountain ridge whose rises and dips trace a public-domain tune. Each lesson is one note of the phrase, and its height is the pitch. A phrase can have more notes than its section has lessons. The section then picks which notes are stops, and the tune still plays every note.
- A finished lesson sounds only its own note. The tune stays hidden until the section ends.
- A finished section lights the whole ridge, plays the phrase, then names the tune. Each section is a new tune and a new key.

## Rules

- A lesson is ten questions. A missed question comes back at the end of the lesson.
- Review is in the lessons, so a learner only ever has one button to press. A lesson takes up to three questions that are due from earlier ones, and each says Review at the right end of the row over it.
- Each section has one review lesson, which teaches nothing new. Half of it is by ear. The other half is what is due, then what was missed most, then what was seen longest ago. It is one of the section's stops, so a review never takes the place of a lesson and leaves the learner where they were.
- Once the course has no lesson left, home offers a review each day: what is due, then what was seen longest ago, with one question about a finished section's tune at the end. It has no labels, and it is never refused.
- Review goes by what is asked of the learner, not by the one question. A chord heard is one thing to review in any key and any spacing, and it comes back spaced another way or in another key, so it can't be known by its sound alone. A low note is the same, in any key and any spacing, and a note heard in any key and either octave. Everything else is reviewed as the one question it is.
- Review follows boxes of 1, 2, 4, 8, 16, 32, and 64 days. If any answer to a question on a given day was a miss, that question is due the next day. A right answer moves it on only when it was due. No screen says when a question comes back.
- What is due is taken in this order: a question whose last answer was a miss first, the newest miss first, and then the rest, the longest overdue first. So a question missed yesterday is asked again today, in a lesson's review places and in the daily review. A lesson still takes three at most, and only about what that lesson may review. Decided 2026-12-24: taken oldest first, a miss stood behind everything that had waited longer, and by the fourth section a made-up learner who missed nothing had 131 things due and three places a lesson.
- A chord is first heard beside its answers. Each tile plays its own chord when tapped, with a small speaker in its corner to say so, and the learner matches by ear before Check. From the next lesson the chord is heard alone, and the tiles are silent.
- The low note question plays a chord, then its lowest note alone, and asks for that note's number. The chord has a place of its own before the question mark, holding three stacked note heads.
- A change is heard as well as built. One question plays three or four chords with every number showing but one, and asks for the chord left out. Another plays the chords that set the key, then four chords, and asks for each one's number. Either is one question, so one wrong place makes it a miss.
- An answer tile never names a chord the learner hasn't been taught. A chord question has a tile for each chord taught so far, up to four. Three tiles sit in one row. The lesson that teaches the first chord borrows the next one, so there are two to choose between.
- By ear, a tile is one the question can have. A chord is a tile by ear from the lesson after it is taught, when the ear may first be asked it alone, and a lesson's place by ear shows the answers its pool holds. So "The 4 chord" hears the 1 or the 5 on two tiles, and "6m in G" hears the 6m, the 1, or the 4 on three. Changed 2026-12-22, when two outside test runs found a tile in three lessons that was never right.
- A day is the learner's local day, stored at the moment of the answer.
- One lesson keeps the streak. Two streak freezes come free. A missed day uses one, and one returns after seven days with a lesson.
- The checkpoint passes at 8 right of 10 with no more than one of its five questions by ear missed. The third miss ends the try at once, and so does the second miss by ear, and no miss comes back in it. The by-ear limit came on 2026-12-16, from a review that found a learner who reads well and never listens passing on sight alone. No screen explains the rule: the sheet that ends a try says which miss it was, and the page after says Two missed by ear. It can be taken again right away, as often as the learner likes. A try that failed still counts as the day's lesson, and its misses come due in review as any miss does. No screen mentions that.
- The mastery test is 12 questions, 6 of them by ear, the last one about the section's tune. The third miss ends it, and so does the second miss by ear, as in a checkpoint. The page before it says 2 misses, 1 by ear. The limit by ear and the single tune question came on 2026-12-16: three questions about one tune of two chords had been half its by-ear side. It opens four days after the checkpoint is passed, so the card is mastered on what stayed and not on what was just played. Each card allows one try a day, and a try is used when its first question is answered. A test that was finished keeps the streak, passed or failed, and so does a practice lesson. Changed 2026-12-15 from 20 questions, out at the second miss, open at once, and no streak.
- A checkpoint is half by ear, so it can't be passed by building alone. No place in it holds the same chord every try: its chords by ear are drawn from mixed pools, in any of a heard chord's spacings, and the same chord can come twice. It asks for two chords of a four-chord change and not all four, since one wrong place of four would spend its one miss by ear.
- A chord, a low note, or a note by ear is drawn as its answer first and its spacing or octave second, in every lesson, checkpoint, test, and practice lesson. So a chord asked once is as likely as any other to come again, and an earlier answer rules nothing out. A low note's chord has the three spacings a heard chord has, and a note heard is in the octave from middle C or the one under it, so either can come twice in a sitting. Changed 2026-12-22, after two outside test runs found that a low note or a note never came twice in a sitting and a chord came again less often than chance.
- A mastery test's word of its tune is drawn as its chord first and a word over that chord second, and its tiles are only the chords the tune has. So section 1's tune is a 1 or a 4 at even odds. Changed 2026-12-23: Amazing Grace has no 5 and Ode to Joy no 4, so one tile was never right, and the 1 was the answer 72 and 62 percent of the time.
- Every chord heard alone has its own number as its low note, in one of three spacings, so the low-note lesson's rule holds wherever a chord is heard. A chord shown on the keyboard to name is drawn from its root too, as its lesson teaches it, where its three keys fit.
- A place by ear draws any question of its pool. It doesn't take what is due first or what is new first, since either would make the answer predictable. Some changes with a chord left out show only the 1, so the 4 and the 5 have no number on the screen to be matched to by sound. A question that lets each answer be played first never comes back in review.
- A question never gives its answer away. A change with a chord left out shows chords that fit every answer, so "1 ? 5 1" can be missing the 1, the 4, or the 5. A change with two chords to name comes with every pair the section's chords make, so "1 ? ? 1" can hold any two. A chart's every bar asks for each number once, so which bar is ringed says nothing. A loop can repeat a chord or leave one out. A sitting hears a change once, with places given or whole, and shows a change with a chord left out, such as "1 ? 5 1", once, so one answer isn't another's. `tests/courses/guessing.test.ts` holds each of these. The charts and the two-chord changes changed 2026-12-22, after two outside test runs found that a chart's first bar was always the 4 and that some tiles could never fill a two-chord change.
- A hard question has a step before it. A note is first heard beside its answers, and section 1 asks only for the notes 1, 4, and 5 by ear, which are the low notes of its chords. Two chords of a change are named before all four. A practice lesson is eight places by ear and two for what is due.
- Which ending is home has no wrong answer. A phrase is tried with each ending once, and either pick stands. After that a phrase plays whole and the learner names the ending it had, the 1 or the 6m, which has a right answer. Each opening comes with both endings.
- Amazing Grace's card plays its 4 chord with F as its low note since 2026-12-16, so the low-note lesson's rule holds on the tune.
- No hearts, no leaderboards, and no usage counting.

## The first visit

- Six steps: an opening page, a keyboard to try, a few questions, three keys that start a tune, the tune's card, and home with lesson 1 next.
- The opening page is the app's name, the icon's ridge at the width of the screen, two lines on what the app is, and Get started, with a speaker and Sound on over it. The ridge rises once as the page opens.
- Get started is what starts the sound, because a browser starts it nowhere but inside a tap, and a phone can take a second to. The keyboard shows once sound runs, so it never looks ready before it is, or after 1.5 seconds without it. A wait past 150 ms turns the button's words to Turning sound on, with the speaker's waves moving. A shorter one shows only the press.
- The keyboard asks for a tap on any key and says which it was. Continue stays off until then. A reload goes back to the opening page, since a page that just loaded has no sound.
- The questions are find home, find 2, name 3, and find 5, all in C. They run on the lesson's own screen, with its bar, sheets, and sounds, and a missed one comes back. A line under the first says where home is, and it goes once Check is pressed. There is no close button, since there is no home to close to yet.
- The dotted keys play the first three notes of Hot Cross Buns, a public-domain tune. A key with no dot sounds, and a line says which it was.
- Each page slides in from the right as the one before it leaves to the left, and so does home at the end.
- Finish leads to the card, which waits a second and a half and then plays the whole tune while its ridge lights, then asks for its name out of three. A wrong name goes gray and the guess goes on, so the tune can't be lost.
- The right name saves the tune on the tap, before any motion. Its button lights, the other names go, and it leaps into the card's question mark with a knock. Only then does the card shake and turn over, so the turn is seen to come from the tap. A section's card does the same. Then a strip of the songbook fills its first slot, and Continue goes home. The strip is a picture, and opens nothing.
- Continue takes the card home with it. As the page slides away the card lifts off it and drops into the Songbook tab, which dips and fills as it lands with a knock, in seven tenths of a second. Then the butter comes in and the flag is planted.
- Then two of the streak's three keys light, on the first two of the streak's three notes. The first lesson lights the third, so a learner starts with two thirds of a streak. The keys stay lit on every screen with the streak until that lesson, and the count stays 0. The streak isn't given whole, because the streak page after lesson 1 is where the streak is learned.
- Someone who has finished nothing gets the first visit. Anyone with one finished run of any kind is past it, so a learner from before it existed never sees it.
- The log says which step a learner is on, so a visit closed partway opens where it stopped. There the first tap starts the sound. The tune plays by itself only on the way from Finish. A reload of the card opens on the names, silent.
- A finished visit can't be played again: each step replaces the last in the address, and each of its addresses then goes home.
- Home plays its end: the butter runs in from the left to the first stop and plants the flag there. A reload of home plays nothing.
- It isn't the day's lesson and starts no streak. A missed question in it does come due for review.
- A held Enter or Space presses a button once, never the one on the next step too.
- The card gives up height before a short phone has to scroll.

## The lesson

- A lesson opens on a teaching screen when it brings a new idea: the idea in a line or two, a row of buttons that each stack a chord or a run of notes on the keys, and Got it, which turns solid once the new idea has been heard. The keys sit where a question's keys do, with the row of buttons on top of them and Got it where Check will be, so neither moves when the first question slides in. The idea's words stay under its title.
- Each question has the piano before Check and the verdict after it. A tap plays and selects, a chord plays whole once its last key is down, and a chord the question shows plays as it arrives. Check damps the piano and plays the right or wrong cue alone. The sheet that rises has a button that plays the answer.
- The key a question is in is a soft pill over it, Key of C, so the question's own words leave it out: Tap the 1. Each key has its own color, and none is the butter or the blush, which say right and wrong. A pill comes in with its question and doesn't move or sound when the key is a new one, because it's there on every question.
- A question in two keys, Build the 5 in both keys, has a tab for each key on top of the piano, named for the chord and its key, 5 in C and 5 in G. The open tab and the piano's surround are the key's color. A right chord's letters fly up from its keys to the tab, then the tab slides to the next key and everything in the first key's color turns to the second's, in about half a second and with no sound. A tap during the slide counts. With reduced motion nothing flies or slides.
- A change heard by ear shows a row of places in the middle of the page, one for each chord, over a Play again button and the answer tiles. A place whose number is given is an outline. An empty one is a dashed well with a question mark. The place the next tile fills is white with an ink ring and a caret that pulses, and a tap on a place moves the caret there. A tile fills that place, and the caret goes to the next empty one. Check waits until every place holds a number.
- As the change plays, a dot sits over the place whose chord is sounding and slides on to the next. The places stay still. Play again says Stop while it plays, and a tap stops it.
- A change with every chord to name is heard after the chords that set its key, the first time only. Setting the key shows over the row while they play. The key's pill holds their numbers, 1 4 5 1, each lit as it sounds, and a tap on the pill plays them again.
- After Check each place holds the right number, butter where the pick was right and ink where it was wrong, with the pick under it: You: 4. A single chord left out is marked on its tile too. With several, the tiles go and keep their room. Play again goes the same way, and the sheet's button plays the change.
- A chord or a note heard by ear is laid out as a heard change is, with one place. The chords that set the key play before the first hearing only, with Setting the key over the place and their numbers lit in the key's pill. After that Play again plays the chord or note alone, and a tap on the pill plays the key. Picked 2026-12-14, over the big play button with a row of chips under it.
- The place holds a question mark, then the pick, and after Check the right number, with the pick under a wrong one. The dot sits over the place while its chord or note sounds. For a low note it sits over the chord's place first, then moves to the question mark.
- On a screen at most 740 px tall, four answers sit in one row, on every question that has four. That is most phones with the browser's bars showing, and it leaves the sheet room to come up under the answers.
- After Check the Play again button is gone, since the sheet has its own, and the tiles rise into the room it leaves.
- Answers that still can't rise clear of the sheet fade out, so the sheet never lies over half of one. A chart's do on all but a tall screen. Its places hold the answer and the pick, and the sheet's line says the answer.
- A chord chart is a row of four squares, one bar each, holding the chords' names. It plays once as it arrives, a bar a second, with the dot over the bar that sounds. Picked 2026-12-14, over a line of bars between barlines and a card of two bars a row.
- A chart that is read has one bar ringed in ink, with a place under it for that chord's number. The tiles show numbers alone until Check, since a name under one would give the answer.
- A chart that is moved has a second row of places under the first, labeled with the new key's pill. A tile fills the place with the caret and the caret moves on, as on a heard change. The tiles are chord names in the new key, in the order of their names, so a tile's place doesn't say its number. Changed 2026-12-22, when an outside test found that the order of numbers let a learner who knew only the first key pick by place.
- After Check every bar's number shows under its name, so the chart reads in numbers too. A moved chart's tiles stay, each name over its number. A chart's tiles sit in one row, four as well as three, so the sheet covers none of them. The sheet's button plays the bar asked about, or the moved chart in its new key.
- A question about a tune draws the tune's ridge with the stop asked about ringed, and the tune's words in lines under it. Each word lights as it is sung, with its stop, and the word asked about is bold and underlined. On a screen at most 700 px tall only the line that holds that word shows. Picked 2026-12-15, over a word under every stop, which ran together on a tune of 17 notes, and over the asked word alone.
- Its button is the heard questions' Play again, and it is Stop while the tune plays. After Check it goes, as theirs does.
- Under a tune, a chord rings on into the next one for six tenths of a second, and for no more than half its own time. A note lasts a beat and a half at least, up to nine tenths of a second. "Hot Cross Buns" changes chord every four tenths of a second, and without those limits its two chords sounded together for nearly half the tune. "Amazing Grace" sounds as it did.
- The first visit's tune plays an octave higher when a lesson asks about its chords, so it sits over them as a section's tune does.
- Which ending sounds like home is a heard change's row of four places, the first three holding a phrase's numbers and the last one open. The phrase plays as it arrives and stops short. Under it is a tile for each ending, the 1 and the 6m. A tile plays the phrase whole with its chord last and is the pick, so the last ending tried stands, and Check opens after the first. Picked 2026-12-15, over the two endings stacked beside the row as the buttons, and the phrase written out twice with each line a button.
- The chords that set the key don't play before it, since they would name home. Both endings have the key's home note on top. The sheet's line is in numbers, as the row is.
- It teaches and is never held against the learner: no checkpoint and no mastery test asks it.
- A question slides in from the right as the one before it leaves to the left, in just under half a second. The bar and the button at the foot stay where they are, and the sheet drops. The new question is there at once, so a tap during the slide counts. A question that plays something waits for the slide. A change's chords are one question, so nothing slides between them. With reduced motion there is no slide.
- A right answer moves where it was given: its tile hops, or its keys dip, and the sheet comes up two tenths of a second later. Check stays where it is until then. A wrong answer's sheet comes at once, since there is nothing to enjoy. With reduced motion neither waits.
- Five right in a row, once a lesson, has a sheet of its own. It says Five in a row, and five small keys in it press one after another under a quick run up a C chord. A miss starts the count again. It never lands on the lesson's last question, where the bar rings, and a mastery test has none.
- The answers slide up by the part of the sheet above the Check button, never past what the question shows.
- On a screen at most 600 px tall, a sheet with a play button is shorter: the button stands beside the heading and its line. The answers also move up through their own 24 px of space, so a wrong chord's sheet starts 12 px under the keys it marks.
- The sheet is a card that floats over the bottom of the screen: 8 px in from the screen's sides and bottom, above Safari's toolbar and the home indicator, with 38 px corners on all four sides. Its Continue button lands exactly where the Check button was, so the button never moves when the sheet comes up. Nothing fixed lies across the bottom of the page, so iOS paints the strip around Safari's toolbar in the page's paper whatever the sheet shows. A sheet whose color ran to the edge left that strip in a stale color: WebKit reads it only when a fixed element comes or goes. `?sheet=edge` shows that version, with a fix for the stale color, to compare on a phone until one is picked.
- A right chord between the chords of a change gets the Press look on the Check button, and the next chord's button starts where that one ended.
- A chord or a note that is right for the key the learner was just in isn't marked wrong, once each time the question is shown. That key is the key of the last answer that was marked, and the section's own key before the first. No other key counts, because the same notes are often another chord of the question's own key: C, E, G is the 4 chord in G and the 1 chord in C. Build the 4 chord in G, answered with F, A, C after a question in C, gets a line under the question, That's the 4 chord in C. This one is in G. The key's pill is ringed and swells three times, the keys clear, and there is no sound. Nothing is saved and the bar doesn't move. The line and the ring go at the next Check, which is judged like any other, the same chord included. A checkpoint and a mastery test mark it wrong at once, because reading the key is part of what they ask.
- A wrong chord is played on its marked keys before Continue. The wrong keys show alone for a moment, then the keys to play take a pale fill and a ring leaves each dot, twice, and again every few seconds while nothing is played. The question still counts as missed.
- The bar along the top is the mastery test's striped butter bar. It opens a tenth full. Each right answer pushes it, a little less each time, with a swell, stripes that race, and bits thrown off its front end. The pushes are worked out from the number of questions, so the bar is full on the last right answer whatever the length of the lesson. That push adds a shine and a run of glass notes.
- A miss changes nothing on the bar: no color, no shake, no mark. The bar's spoken label still says how many are left to get right.
- The bar counts what the lesson saves. A question is one answer, judged at its last Check. A change of several chords is one question, so its chords in between don't push, and one wrong chord makes the whole change a miss. A chord fixed on the spot is still a miss. The question pushes the bar when it comes back and is right.
- The bar is one element for the whole lesson, so a push runs on when Continue comes early. A lesson picked back up opens with the bar where it was and no push.
- A missed question comes back at the end of the lesson, and again until it is answered right. Each miss is due again the next day.
- Before the first missed question comes back, one page says Review mistakes over a stack of cards: the first miss on top with its words, and the rest as the edges of the cards under it. Each card lands with one light tap and no sound. Continue sits where Check was, and pressing it during the count stops the count. With reduced motion the whole stack is there at once.
- The review page shows once a sitting. A question missed again comes back with no second page. A reload on the page opens it again with the cards already down. A reload on the first missed question opens it too, because nothing is saved between the two.
- The cards are card gray, because ink on white is an answer tile and these take no tap. An ear or a keyboard says what kind of question it was. It names its question's key. When two misses read the same, the card adds what was shown, but never the notes of a question heard by ear, which would give away its answer.
- A stack of up to six sits 9 px a card. A taller one closes up to stay within 45 px, and the count stays within 2 seconds.
- A black key's tap zone reaches past the key: 16 percent of a white key's width at the top, 6 percent at the key's foot. A key shows the press while the finger is down and flashes once after a tap.
- The lesson asks for touch feedback by name: a key, a right or wrong Check, a chord built, a chord fixed, the guide's ripple, a card landing on the review page, and a tap on a Continue that is waiting. The patterns belong to the iOS app. On the web every one does nothing.
- Closing a lesson goes home. If a question was answered, home's button says Resume and picks the same sitting back up at the question it reached, on that day or a later one. A reload does too.
- A sitting saves its questions when the first one shows, so a reload asks the same ones.
- The report flag on the sheet sends a few lines about a question to Netlify Forms. It is on since release, when the site's form detection was turned on. `REPORTS_ON` in `src/report.ts` is the one switch.
- The words on the sheets are written from the question, and each says a thing once. A wrong answer's line doesn't lead with the answer, because its key or tile is already marked. A note heard is named as heard, not counted. A chord built in a key with a black key names that key's scale, since every other white key no longer gives the chord.
- A major key's three major chords have a word each: the 1 sounds like home, the 4 leans away from home, and the 5 pulls back toward home. Each chord's teaching card says so, the sheet says it when the chord is heard, and the line that ends a change is made of them: Home, away, then the pull back. A minor chord is dark.

## The end of a lesson

- A finished lesson opens the stats page, which is XP, added up. Picked 2026-12-19 from four rounds of designs (Tally, pumped, in violet). Under the lesson's name, a ledger of up to three rows comes in one at a time: Lesson done +10 XP (Practice done, Review done, or Checkpoint passed +25 XP), N of M right first try +N XP, and No misses +5 XP when nothing was missed. A row worth nothing is left out. Each row's amount lifts off and flies into the score, which swells a little as it hits and lets out slowly until the next. The next row comes in a moment after the hit before it, so each note of the cue belongs to one hit. The score rolls up on C, G, and the C above, with the G left out when there are two rows, so the last hit always rings on the high C. On the last hit the score swells more and stays a little bigger, a soft ring of violet leaves it, and the streak page's seven notes burst out of it and stay round it, drifting and shining as on the streak page. Once Continue is there, the score and its notes float together.
- XP has a color of its own, violet, `--xp` (#6A4BC4): the score, the word XP beside it on its baseline, every row's amount, and the notes' heads. Picked 2026-12-19 over amber, teal, and ink.
- Continue on the stats page takes the score and its notes home the way the streak page does. After the day's first lesson it goes to the streak page instead: the notes wind round the score, faster and tighter, the score shrinks away inside them, and the keys grow out of the middle of the swirl where the streak page has them, as the notes go in behind them to burst out again on the streak page's chord. Picked 2026-12-20 as Swirl, so the streak page opens and closes the same way.
- Time is the time between saved answers. One gap counts for two minutes at most, so a lesson left open or picked up the next day isn't timed by the gap. The stats page doesn't show it.
- After the day's first lesson, and no other, the streak page follows. A mastery test counts, passed or failed, since it keeps the streak: after the reveal its button says Continue in place of Open your songbook and goes to the streak page, and after a miss the X and the practice lesson's stats each lead there. The card waits in the songbook. The page is owed once: a reload in the reveal still leads to it, and a practice lesson that carried it pays it. Settled 2026-12-18. The icon's three keys press as the sound climbs, it jumps on the chord and notes come out from behind it, the count rolls in, the week arrives, and today's key fills. Whether a lesson was the day's first is settled as it ends and kept in the address.
- The streak counts to the day the lesson was finished on, so a lesson finished just before midnight shows its own day. The page's address, opened two days later or more, goes home.
- A page plays only when the page before it sent the learner there. Reloaded, or come back to, it stands as it ended, with no sound and no motion, and Continue goes on from there. So nothing plays twice, and a reload loses nothing.
- Once the streak page has all come in, its icon floats: 6 px up and back, 3.2 seconds a cycle, easing both ways from where it landed, until the page goes. It holds while the page is hidden, and with reduced motion it stands still.
- Seven notes come out from behind the icon as it jumps, and stay round it: quarter notes, a half note, eighths, and pairs of eighths, in ink with butter heads. Each drifts a few px on its own time, and every 4.8 seconds a shine crosses them from left to right: each swells a little in its turn as its head pales. On a screen up to 600 px tall the ones above the icon sit lower and wider. They hold while the page is hidden, and with reduced motion they stand still. They took the place of six butter dots on 2026-12-17.
- Continue on the streak page takes the notes home, in three beats. It builds for 1.1 seconds: the notes turn round the keys, from a sixth of a turn a second up to 2.4, the ring draws in, the keys sink and then shake, and the page's words fade. It lets go: the keys spring up and are gone, home opens in a circle from where they were, and the notes are thrown wide and hang over the ridge for half a second, barely turning. Then each in turn, a tenth of a second apart, leans back and dives onto the stop the lesson was. The stop inks as the last one lands, 2.75 seconds after the tap. When no stop inks, as after a lesson played again or a checkpoint that failed, they land on the streak. It makes no sound of its own. With reduced motion Continue goes home at once. Picked on 2026-12-17, in the third round of mockups.
- Continue takes no tap until it can be seen, so a double tap never skips a page.

## The checkpoint

- It opens on question 1. The bar has a flag at its end, on the eighth right answer, and fills on right answers alone. It says nothing about misses. The third miss's sheet says Not quite, third miss, and has nothing to fix first. A try that ends on its second miss by ear says Not quite, second miss by ear.
- The result is saved as the answer that decides it is checked. A tab closed on that answer, or anywhere after it, loses nothing. A try closed sooner resumes as a lesson does.
- The page after it plays only when the last question sent the learner there. Reloaded, it stands as it ended, silent.

### Not passed: the climb

- The bar bends down and becomes a hill, its front end the slope and its flag the flag at the top. A dot walks up it with a step and a note for each right answer, and stops short.
- It takes its time, because where the dot stops is the news. There are five beats: the question clears and the bar bends down, which takes 1.15 seconds; the hill stands still for 0.35; the dot walks, 0.14 seconds for a step at the foot and 0.34 near the top, each landing on its note; it stops for 0.4, longer than any step; then the heading, 0.2 later the sign, and 0.5 after that Try again. With 7 right that is 4.3 seconds. With none right there is no walk, and it is over in 2.2, because a learner may see it often.
- Nothing gives the result away before the dot has stopped. The bar's butter runs back down to the foot as it bends and climbs again with the dot, and the steps are drawn alike until the dot reaches them. A screen reader hears the result when the heading shows.
- The heading says what's left from three to go, as in 1 more to the top, and the steps climbed below that, as in You climbed 4 steps. With none right it says Let's go again.
- A sign on the hill says which lesson to work on, by the lesson's own title. A missed question belongs to the lesson that opens on it, or else to the one that taught the newest idea in it. When the misses come from several lessons it names the earliest, because the later ones build on it.
- Try again starts a new try. The X goes home.
- If the try was the day's first lesson, the streak page comes on the way home and not before. Try again carries it along, so it plays once, after whichever try ends the sitting. There is no stats page after a try that failed.
- On a short phone the top of the hill is lower and a long sign takes two lines, so neither reaches the heading.

### Passed: the lanterns and the card

- Night falls behind the section's ridge, its stops light one at a time, each sending up a firework, and three big ones open over it. The mountain doesn't move until the page shrinks around it, at one scale, into the section's card.
- The card is face down on a question mark. Play it plays the whole tune for the first time, then it asks Know this tune? with three names. A wrong name goes gray and the guess goes on. The right one turns the card and puts it in the songbook's strip, and the tune plays again with its chords. Under the strip a card says which day its mastery test opens, with the songbook's hollow star and one line, Mastery test opens Monday, so the wait is known from the day the card is won. The first visit's card has no test and no such line, and the course's first card has a page for it in place of the line. Added on 2026-12-17.
- The course's first card is followed by a page about its mastery test, once: Mastery test opens Monday, the card, and Pass the test and this card turns gold. It comes between the card and the stats, and arrives and leaves as the stats and the streak do. The card on it is plain. Its gold face shows only through a slanted window that crosses the card, waits about three and a half seconds, and crosses again, so a learner sees what passing does and never the gold card whole before it is earned. Come back to, or with less motion asked for, the gold shows along one edge and nothing moves. The page has no sound. Picked on 2026-12-17 over a second line under the strip, the card turning gold on the page, the wait drawn on the streak's keys, words alone, and a gold card tucked behind the plain one, which read as a second card to win.
- Then come the stats, the streak page if the day owes one, and home, where the last stop inks and home moves on to the next section. The card's X goes home at once.
- The songbook has the card as soon as the checkpoint is passed. A reload before the tune is named finds the card face down, and after it the card turned. The lanterns never play twice.
- A checkpoint passed again goes to the stats, with no second card.
- A tap, Enter, or Space skips either animation and presses nothing else. With reduced motion the climb stands finished and the lanterns are one still picture for 2.4 seconds.

## The mastery test

### The way in

- A section's card in the songbook gets a button under it once the section is finished, the one filled button on the screen. It says Take the mastery test, Finish the mastery test for a try left partway today with a butter star, and Practice before the test opens, once today's try is used, or once the card is mastered.
- The card's corner says how it stands: turned up, with gold under it, while a try is free and none is begun, Question 6 of 12 for one left partway, or a Mastered tag. The card's slot in the strip has the same corner from the day the test opens until the card is mastered, and never before, so gold always means a test that has opened. The Songbook tab wears the test button's star, small, while a try is there to take, on home, the course, and the songbook, because nothing else outside the songbook says a test has opened. A day's try used, or the card mastered, takes the star off. Added on 2026-12-17.
- A card with no try to take today says when the next one is beside its button, and not on the card: the test button's star, hollow, then Mastery test in ink over Opens Friday or Next try tomorrow in gray, with a smaller Practice button at the row's end. The day a test opens is said by its name, and tomorrow on the last day, since the wait is shorter than a week. The words are on two lines on every phone, so the row keeps its shape whatever the day's name. Picked on 2026-12-15 over a clock and words in the card's corner, a quarter rest for each day, a corner that turned a little each day, a line under the button, and a grayed button with a lock.
- Until the test opens, its address goes to the card. Every card has one row under it, the same height, so the strip doesn't move from card to card. The first visit's tune has no test, and says Your first tune.
- The page before a test shows the card, and three facts: 12 questions, 2 misses allowed, 1 try a day. Start begins it, and Practice first is a quiet link above Start. Opening this page uses nothing.

### The test

- The questions are drawn fresh each try from everything the section teaches. Half are by ear, shared between hearing chords, hearing notes, and the tune, and half are by sight, shared between building, finding, and naming. The last three are about its tune: the tune plays, the stop of one word is ringed, and the learner names the chord under it.
- The bar is the lesson's, with a circle after it for each miss allowed, which fill as misses come. The bar moves on every question answered, right or missed, because it shows how far the test is. A miss moves it without the swell.
- A right answer's sheet says so and nothing more. A wrong one's gives the answer and can play it. It never asks for the fix a lesson asks for: a fix walks the learner through the answer, and a test has no hints. A change ends at its first wrong chord.
- The sheet says Not quite, 1 miss left after the first miss, Not quite, no misses left after the second, and Not quite, third miss after the next, with See result in Continue's place. The test ends there, whatever is left.
- A wrong answer on question 12 with fewer than two misses before it passes, at 11 of 12 with none.
- A try has as many questions as the list it saved when it began, so one begun under an older rule ends where its own list does.
- Every answer is saved as given, and the result with the answer that decides it. A try reloaded, left, or opened in a second tab goes on from its next question. Two tabs get one try between them: the first answer takes the day's try, and the other tab goes to it.
- A try not finished by midnight has failed, and it was that day's. A tap on a test left open past midnight saves nothing and shows that try's result, and the new day's try is free.

### Not passed

- The screen says how many were right and lists the section's skills with a dot for every question. A butter dot is right, an x is a miss, and a small gray dot was never asked. A skill with a miss is tinted and has a paper tag that says Missed. Next try tomorrow is in the corner, with a clock. Nothing mentions review.
- The one button is Practice. After midnight the corner says Today's try is ready and the button is Try again.

### Passed

- The screen goes dark and the card turns, faster and faster, until it is a blur in a beam of light. At 2.8 seconds it stops on its foil face with the hit, the light goes, and confetti flies. Then come Play it again and Open your songbook, or Continue when the streak page is next, and 2.6 seconds after the hit the tune.
- The card is foil from then on: butter stripes, an ink ridge, two ink lines around the edge, and the Mastered tag. It is foil in the songbook and on its slot.
- The pass is saved before any of this starts. It plays once: a reload partway, Back, and a second tab all show the foil card in the songbook.
- Open your songbook carries the card there: it moves from where it was to its place on the songbook's page as the rest fades in, and its slot in the strip answers. A card won at a checkpoint doesn't travel, because the stats come next and have no tab bar.
- A tap, Enter, or Space skips to the foil card and presses nothing else. A key held down skips nothing. With reduced motion the card doesn't turn, and the hit and the tune come when they always do.
- A mastered card plays its tune arranged, at the reveal and from the songbook's Play it. Section 1's is a slow gospel "Amazing Grace" in 9/8, about 15 seconds long, with a run up two octaves to close it. It was written for the app. It lives in the section's course data, under `card.mastered`.

### The practice lesson

- Eight questions in the lesson's own screen, six about the skills missed and two about others. The questions missed come back second and fourth, and a third one seventh. With no miss to work from, it is a spread over the whole section.
- It has no miss limit, and a missed question comes back at the end as in any lesson. It can be played at any time once the section is finished, as often as the learner likes, and it counts as the day's lesson. The stats say Practice done.

## Home

- The header is one row that stays at the top as the page scrolls: the section's name at the left beside the app icon's line, the streak at the right, and a thin line under them. It says the name, such as The 6m chord, and not the key, because sections 2 and 3 are both in G. A section not written yet shows its key while the range is dragged past it. The name opens the course. Home, the course, and the songbook have the same row: 12 px over its chips, counted from the bottom of the phone's status bar, and 12 px under them, to the line. It is the same in a browser tab and from the Home Screen.
- The ridge has a stop for each lesson, with the flag on the next one. Butter fills it from the left edge to the flag, before a section's first lesson too. A lit stop takes a tap 18 px from its middle, and sounds its note.
- The card has the next lesson and its button. The words are in `startWords` in `src/lesson/next.ts`, and the course's button says the same ones. The first that fits is used:

| Where the learner is | The button |
|---|---|
| The lesson, the checkpoint, or the review was left partway | Resume |
| No lesson is left | Start, or Keep going once today has its lesson. No button on the course |
| The checkpoint is next, before any try or after one that failed | Take the checkpoint |
| The course's first lesson is next, with the streak's head start lit | Complete your streak |
| A section's first lesson is next | Start |
| Today has its lesson | Keep going |
| Any other lesson | Continue |

- The button's ring bounces 2 s a bounce while home waits for a tap. A tap in home's first 450 ms is ignored, because it is the second half of a double tap on the button before.
- After a lesson, home plays it: the stop inks on its own note, the butter runs on, the flag lands, and after the day's first lesson the streak lights. The ring waits for that to end. A lesson played again inks nothing. Any other way of coming home shows home at rest.
- After the streak page, the stop waits for that page's notes: it inks as the last one lands, 1.6 seconds after home opens in place of a third of a second, and the butter, the flag, and the streak follow from there.
- Start, on home and on the course, presses in and opens onto the lesson. It sinks to 95% of its size in 0.08 seconds, and the lesson is drawn under home as it gets there. Its word fades and its ink parts from the middle to both ends, onto the lesson waiting under it, until only a thin rim of ink is left. That window then grows into the shape of the screen, its corners round all the way, and cuts home away as it goes. What showed through the button holds still, and the lesson's other parts firm up from the top down: each comes from faint where it stands, 30 ms after the part above it. None of them moves. They rose 12 px at first, and a part still sliding after the window had passed it read as the layout jumping, so on 2026-12-18 the rise was dropped. The window has left the screen 0.4 seconds after the tap. It makes no sound. With reduced motion the lesson opens at once. Picked on 2026-12-18, from four rounds of mockups. The version before it took 0.85 seconds to a screen of plain paper and 1.5 to the lesson: the white button with an ink outline read badly, and there was a moment with nothing on the screen.
- The lesson that finishes a section moves home on to the next. The card says which section is done, the last stop inks, and a second and a half later home slides from the one ridge to the other, which takes 3.4 seconds. Both ridges are one drawing, on one ground line with low ground between them.
- The butter makes the same trip in one go. It runs from the last stop down the finished ridge's far side, along the low ground, and up to the next ridge's first stop, with its front edge always on the screen. It sets off a quarter second before the ridges slide, and gets there just after they come to rest.
- Halfway, the key in the header and the words on the card become the next section's. The flag lands as the butter arrives, and a third of a second later Start comes in. The streak lights last, after the day's first lesson: until then it shows yesterday's number, and Start can be pressed while it fills. Start comes about six seconds after home opened and the streak is done at about seven.
- Neither ridge changes shape or height as it goes, and neither bounces. A tap, Enter, or Space skips to the end and presses nothing else. With reduced motion the last stop inks, and then the next section is there. It plays once: a reload, Back, and a second tab all show the next section at rest.
- The checkpoint is a section's last lesson, and home starts it like any other. After a try that failed, home is as it was before it. With every stop done the card offers the review until the next section is ready, so today can still have its lesson.
- Home can be dragged sideways through every section of the course, by a finger or a mouse on the ridge or the card, a trackpad, the arrow keys, or a tap on either half of the row of dots. The ridges are one range on one ground line, and each section's card slides under its ridge. A drag goes one section, as little as 36 px of it is enough, and it never bounces. Home opens on the learner's own section, and can't be dragged while a lesson plays.
- Home never scrolls on a phone. Every section's card is as tall as the tallest, so the range doesn't jump as it goes by, and up to 406 px wide the longest card says two lines. The ridge gives up those 27 px on a phone under 740 px tall.
- A finished section's ridge is inked and full of butter, its stops sound their notes, and its card has the tune's name. A section to come is a dashed outline with no stops. Its card says what it teaches and not the tune's name, which is still a surprise. Both cards have a button back to the lesson.
- The sky behind the ridge has a color for each section, and one blends into the next as the range goes by. The twelve go once around the color wheel, blue to green to peach to pink to violet, all equally light and soft, skipping yellow, which is the butter's. The land is the page's paper. The range slides the same sky from one section to the next when a section is finished.
- Home fits a phone's screen and never scrolls up or down, as far down as the 553 px an iPhone SE has in Safari. On a short one the land moves up 24 px into the empty sky and then gets smaller, and the low ground shows at its two sides. A swipe that slants up or down still goes along the range. Room to spare is shared over the ridge, over the card, and under it.
- An app left open past midnight turns over by itself: the streak's keys go gray for the new day. It looks every 30 seconds and each time the app comes back to the front.

## The tabs

- Home, Course, and Songbook sit in a bar at the bottom of those three screens, and on no other. It is fixed to the bottom of the page in paper, with its tabs over the home indicator.
- Each tab is a link, so each is a step in the browser's history, and Back undoes it. The streak page and Settings go back to the page they were opened from.
- A tab keeps its scroll place while the app is open. A screen the app itself leads to, such as home after a lesson, starts at its top.
- A tap on the tab that's already open goes to its top and adds no step. In the first 450 ms it does nothing, because it is the second half of a double tap.
- A learner whose first visit isn't over gets that in place of any of the three.

## The course

- One page, with a top row like home's that says The course. The learner's section is an open card: its number, its name, which lesson is next, its ridge small, and the button home has, in the same words.
- The sections nobody has written yet are quiet rows under Being written, with each one's key and what it will teach. They take no tap, and they don't name their tunes.
- A finished section folds to one row with its tune's name. A tap opens it on the ridge, Play the tune, and its lessons, each of which can be played again. A tap on the row again folds it. The next section becomes the open card, with a Next tag and, until it's written, no button.
- A section that's written and not reached yet is a quiet row above Being written.
- On a deploy preview the page ends with one quiet row of small links: the two check pages, and more ways in, to home's button, the streak page, review, the checkpoint, section 2, and the mastery test.

## The songbook

- One big card, and under it a strip with a slot for each of the thirteen tunes: the first visit's, then one a section. Four to a row. A slot with a butter ridge is a tune the learner has, one that can still be mastered has its corner turned up, and a mastered one is striped foil that a shine crosses every eight seconds. The line over the card counts them. The newest one opens first.
- Everyone past the first visit has Hot Cross Buns, including a learner from before there was a first visit.
- A section's card has the mastery test under it, and turns foil once it's passed. That is under The mastery test.
- A tune that's earned has its name, its words, its ridge, and a round Play button at its right. The card keeps still while the tune plays. A ring inside the button fills over the tune's length, butter on a plain card and paper on foil. With reduced motion there is no ring. The first visit's plays at 0.42 seconds a beat and section 1's at 0.6 with its chords under it, both with the long ring, and each stop lights with its note. The button is a stop square until it ends. The tune stops when another card opens, when the learner leaves the screen, and when the app goes to the back.
- The tune waits up to 1.5 seconds for a phone's sound to start, so its first notes aren't lost.
- The tune being earned is face down: a question mark, its ridge inked as far as its section's lessons are done, and a button that says Finish section 2 to turn it over, which goes to the next lesson. Its slot fills with butter from the bottom by the same count. It has no Play and no name, and its stops sound nothing.
- An empty slot is a plain dashed box, with nothing written in it. A screen reader hears which section earns it. It opens on an outline: the section, its key, what it teaches, and the dashed shape of its tune.
- The tapped card grows up out of its slot in 420 ms as the old one shrinks back into its own in 360. A second tap partway takes the old card from where it is. With reduced motion the card changes at once.
- The card gives up height before a short phone has to scroll, and then the slots do. On the shortest phones, under 650 px, the slots become squares, seven to a row.

## The streak page

- Behind the streak in the tabs' top row: the count, and the last four weeks as octaves of piano keys, Monday on C. A day with a lesson is butter, a freeze gray with a quarter rest on it, a missed day white. A day still to come, or before the first lesson ever, is dashed, because it can't be missed. A dot sits under today.
- Tapping a week plays it: a note a day up the scale, a wood tap for a freeze, nothing for a day without a lesson, and the C above after a full week. A week with nothing to hear is a picture and no button.
- The freezes held are beside the count: a quarter rest for each of the two there can be, dark for one held and pale for one not, on the icon's line and ending at the keys' right edge. The rest is the freeze's mark, a beat with no note that the tune still counts. A frozen day's key carries it, in the day's letter's place on this week's row, and so does the legend, which calls it a Rest day. That is the learner's word for a freeze, here and to a screen reader. No sentence says how many are left or when the next comes. A screen reader hears both.
- While today's lesson is still to play, its key has a heavy outline and the foot has a button for it. With today done, the button's place stays empty.

## The daily reminder

- In the app only. Settled 2026-12-21 from two rounds of designs. One notification a day at most, none on a day that has its lesson, and none before the first lesson. There is no other kind, so there is one setting and no tab of them, and nothing asks on launch.
- The streak page offers it with one row over Continue: Daily reminder and a switch. Turning the switch on is what shows iOS's prompt. Allow leaves it on, and the row says around when it comes. Don't Allow turns the row into a plain line, "You can turn it on later in Settings". The row comes on the first streak page drawn in the app and once more a week later, while iOS hasn't been asked. After that only Settings has it.
- Automatic is the time by default: 5 PM until 7 days have a lesson, then the earlier middle of when the day's first lesson ended over the last 14 days with one, rounded down to the quarter hour and kept between 9 AM and 9 PM. Picked over a fixed 5 PM, since someone who plays at 8 AM would hear it hours after playing.
- What it says goes by the streak on that day: "Your 12-day streak ends at midnight. One lesson keeps it." with no rest day left, "One lesson keeps your 12-day streak going." with one, and what's next with no streak, like "Lesson 3 of The 6m chord is next." On the first day without a lesson after a mastery test opens it names the test: "The mastery test for The 6m chord is open, and taking it keeps your 12-day streak." A try keeps the streak, passed or failed. It names the section, never the tune.
- iOS can't skip one day of a repeating notification, so the app sets a week of single ones and sets them again whenever it opens. Someone who stops opening it hears a week of them and then nothing.
- Settings' row reads Daily reminder with Automatic, the time, Off, or Off in iPhone Settings at its end. Its page has Remind me and a switch, and while that's on, Automatic (with the time it works out to) and Set a time as two lines with a tick. Set a time shows the time big, starting from Automatic's, and tapping it picks another. With iOS saying no, the page says so and has Open iPhone Settings.

## Saved progress

- Progress is saved in the browser, or on the phone in the app, where a page says "this iPhone" in place of "this browser", as an append-only log of answers, keyed by course. The streak, the freezes, and test attempts are worked out from that log.
- Settled 2026-12-25: a fourth tab, You, takes About's place. A learner in the middle of the first visit has no tab bar, so the page can't be reached with nothing on it.
- Settled 2026-12-26: the You page's three gray blocks were hard to read at a glance, and a page picked after two more rounds took their place. From the top: the learner's name beside a card-shaped badge with its first letter, one gray band with three numbers, each under its icon and over its word (day streak, XP, lessons), the push for an account while there is none, and the earned cards drawn large, two across, under their count and a link to the Songbook. The streak opens the streak page and the lessons open the Course. XP has no page and opens nothing. A number at zero is muted. The two weeks of keys and the ridges of lessons are gone from the page. A signed-in learner's page says nothing of the account: Settings does.
- Settled 2026-12-26: a learner can give a name, on the You page, and change it or take it away. It is the first thing the app keeps about a person and not their playing. It is at most 24 characters, any script, and nothing else about it is checked. The first limit was 40, which no row on a phone holds: it became 24 the same day, before any build that keeps a name had shipped. The name is drawn large on one line where it fits its row and smaller where it doesn't, and the size goes by the fit, never by a count of letters. Small, a name of several words wraps at its spaces to two lines at most, a name of one word is never broken, and what still doesn't fit ends in an ellipsis. It is kept on the device with no account. With an account it follows the learner to their other devices, where the newest edit stands, a backup code carries it, deleting the account takes it off the server, and signing out leaves it on the device. It is saved as an event in a log of its own, so none of that needed a rule of its own, and the server's rules did not change. No other page shows it and no report carries it.
- Settings is behind the gear: Daily reminder in the app, Backup code, and with an account Sign out and Delete account, with Credits, Contact, and the build small at the foot. The backup code's page copies the code and, lower down, restores from one. With nothing saved it has only the box to paste one into. An address written for About lands on Settings.
- The backup code's page copies a backup code, about 1,100 characters after three lessons. The code is made before the tap, since Safari refuses a copy that waited on anything. Where a browser refuses the copy, the page shows the code, selected.
- Restore from a code adds a code's events to what is saved and never replaces any. A code that added something leaves its result where the box was, with a button home. The opening page has an "I have a backup code" link to it.

## The look

- Light background, flat, spacious. One accent color, with other colors only where color carries meaning.
- Colors: board `#E6E6E0`, paper `#F4F4EF`, card `#E7E6DE`, ink `#2A2A27`, muted `#65655E`, butter `#F3DB80`.
- The typeface is Onest at weights 400, 500, and 700, served from the site.
- Line drawings and geometry. No mascot and no characters.
- One motion idea per screen. Animations honor reduced motion. Sound timing does not change with it.
- Nothing on a screen selects on a long press, except text boxes.
- A screen is as tall as the visible page, with no fixed minimum height, and keeps clear of the notch and the home indicator.
- Opened from an iPhone's Home Screen, iOS 26 and later blur the top of the page, and the blur reaches past the safe area (WebKit bug 301994). A page has no switch for it, but WebKit hides the blur when it finds a fixed element across the top of the page and takes it for the page's own bar. So from the Home Screen a real strip of paper, `#topbar`, is fixed over the top, and the screen starts 24 px below the safe area. Home, the course, and the songbook start at the safe area, because their top row has 12 px of plain paper over its chips, and the strip covers exactly that. A painted `::before` strip does not count. In a browser tab the top is left alone. `src/shell/edge.ts` holds the rule, and the check page at `#/edge` switches between it and the other ways tried.
- In a window wider than 430 px the screen is a 430 px column on the board.
- The app's icon is the name's own melody. The note letters in riDGEsonG, in order, are D, G, E, G, and the icon is a ridge through those four pitches at their true heights, in butter with an ink line on paper. It runs off both edges, still rising on the right.

## The stylesheet

- The screens share one stylesheet, `src/screens.css`, in one order, oldest design round first. Where two rules set the same thing, the later one wins. That is what every design page that loaded both already showed.
- Four rules were written for one screen and match on others. Each is kept to its screen, or off one, by the `data-screen` the shell stamps:
  - Three rules lay out and light the warm-up card's small ridge on the first visit. Every other small ridge lays itself out and lights a stop at 7 px.
  - The map's and the cards' stops ease their size and fill. Home's stops change at once.
- `touch-action: manipulation` is on every button, link, and piano key, on every screen, so a fast double tap never zooms the page.
- Where two picked designs of one screen differ, the later pick wins: section complete takes its card's top row and 28 px margin from the later round, and the map takes its links without underlines and its 2 px gap after a folded section.

## Sound

- The piano is the Salamander Grand Piano V3 by Alexander Holm, under CC BY 3.0. The samples enter the repo in the same pull request as their full notice, never before it.
- Cue sounds are synthesized in the app, not played from files.
- A screen that queues sounds drops them when it leaves.
- Safari starts sound only from inside a tap, so a tap handler wakes the audio context itself.
- A piano note is let go three tenths of the way through its length and then falls slowly. That is the release for lessons, for keys the learner taps, and for a stop's note on the path. A tune played on a card keeps the long ring.
- Picking an answer makes no sound.
- Cues sit under the piano, at 0.3 of its level.
- A phone can stop a page's sound and not give it back. Any tap brings it back, and nothing on a screen says sound is off. A slow start is waited for, and an audio context that's really stuck is thrown away for a new one. A sound that would be heard more than 400 ms late is dropped. `src/core/CONTRACTS.md` has the rules.
- The mastered card's reveal has its build and its hit, and after them the arrangement.

## Code

- Plain TypeScript on Vite, with no component framework. Each screen is a controller that owns its own element and returns a function that tears it down.
- TypeScript is pinned to 6.0.3, not 7. typescript-eslint 8.75.0, the current release, refuses to load under TypeScript 7 ("typescript-eslint does not support TS 7.0"). The engine's type check and its 686 tests pass on both 6.0.3 and 7.0.2, so the move to 7 waits only on the linter.
- Vitest is 5.1.2 and Vite is 8.4.1.
- Asset paths in the build are relative, and nothing in the app depends on the host's redirect or headers to run.
- Addresses are hash addresses, `#/name`, for the same reason. The older `#credits` and `#sound` still open.
- A route change moves focus to the new screen and scrolls to its top, or to where a tab was left.
- The shell plays the touch tick for every button, so a screen never does.
- The app has a web app manifest and icons, so a phone can add it to its home screen and open it without the browser's bars.
- One branch, `main`. Every change arrives by pull request, and `npm run check` passes first.
- The repo has no license file.

## Hosting

- Netlify builds `main`, and each pull request gets a deploy preview.
- The site sent `X-Robots-Tag: noindex` until release and sends no such header since. Netlify adds its own to deploy previews.

## After the first release

- An iOS app follows: this same app inside a native shell, so every sound and animation carries over. Settled 2026-12-19: iPhone only and portrait only for the first version, free with nothing to buy, and Sign in with Apple as the one way to sign in. The XP rule is 10 for a finished lesson, 1 for each question right the first time, 5 more when none was missed, 25 for a passed checkpoint, and 50 for a passed mastery test, with nothing extra for the day's first lesson and no boosts. Inside the app every sound plays over the learner's own music and is heard with the silent switch on, since the switch is on for many phones all day.
- Accounts and sync come after that, on the web and in the app together, and before any course beyond this one. The saved log is already shaped for sync: its events never change and two logs merge by event ID, so an account adds a place to upload them, not a new kind of data.
- Settled 2026-12-23: sync starts only when a learner signs in, and there is no silent account before that. A learner who never signs in sends nothing anywhere, and the site loads no Firebase code for them. Sign in with Apple is the one way in. Answers from before signing in go up on the first sync. Signing out leaves progress on the device. Deleting an account removes the account and its events on the server, and leaves progress on the device. A device's progress joins the first account that syncs it, and when another account signs in there the app asks before adding the device's progress to it: yes joins, and no signs out. `src/core/CONTRACTS.md` has the rules under Sync and Accounts.
- Settled 2026-12-25, with Sign in with Apple written: it asks Apple for no name and no email, on the site and in the app. Deleting an account always shows the way in once more first, and the page that asks says so. Deleting also ends the app's access with Apple, and an account whose access can't be ended is not deleted: the learner is told it didn't go through and tries again. A build has accounts only when it is built with a Firebase config, and the same build is the only one whose Content-Security-Policy lets the page reach Google and Firebase. A deploy preview built with a config signs in for real from one link of its own.
- Settled 2026-12-25, the account as a learner meets it. Accounts are offered and never required. With none, the You page leads with a butter block: a bold heading on one line, one line that says progress is saved only on this iPhone, and Continue with Apple, and the You tab wears a dot. The same offer is a page of its own once, after the first section's card is won, and one row over Continue after each other lesson, which counts the learner's own lessons and streak since nothing else on that page does. Not now and Continue always go on. No screen says sync, synced, or offline. The one problem a learner is shown is a save that has gone wrong on three days in a row that the app was opened, as one box on You with a way to report it. Sign out and Delete account each ask once, on a page of Settings. The question a second account is asked stands alone on the You page. The app's words say this iPhone, and the site's say this browser. The button is black, to Apple's guidelines. Its logo is the system font's own character for it, which only an Apple device draws, so it shows in the iOS app and on an iPhone, an iPad, or a Mac, and is left out anywhere else. Apple's own logo files are not in the repo: their license is for members of Apple's developer program and limits passing them on, and this repo is public. That is the choice for now, made on 2026-12-25.
- Settled 2026-12-26: App Check is off at launch. Turning it on needs code in the app and a third-party script on the site, and the launch is small. What that leaves open: anyone with an Apple account can sign in and call the database directly, without the app. The rules hold them to their own account's paths, so they can read and change nothing of anyone else's. They could use up the free plan's daily quota, and then saving to an account stops for everyone until the next day. Progress on each device is not touched by that, since the device's own log is where it is kept. Come back to it if the daily quota is ever hit by something other than real use, and before the project moves to a paid plan, where the same calls would cost money.
