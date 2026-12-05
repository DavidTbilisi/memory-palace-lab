# ROI: High
# Psych leverage: High — the palace method encodes; what keeps the material is the review loop,
#   and Anki's loop has years of tuning this app lacked: a new or failed card repeated within
#   the day, a way to park or skip a card, limits that keep a big import from flooding a
#   session. Each is retrieval practice or spacing done better, not decoration.
# Tech leverage: Medium; every item rides on what exists. A card is still a stop on a route,
#   schedules stay in `loci` and its `settings_json`, and one rating function serves the desktop
#   walk and the phone's Recall.
# Source: David, 2026-11-30: "I want to have a full replacement of Anki app".
# Status: the planned items are delivered. Delivered 2026-12-01: quick add, learning steps, undo a rating,
#   suspend / skip today / leech, daily limits. Delivered 2026-12-04: paste or file into a route.
#   Delivered 2026-12-05: typed answer, cloze, reverse cards, .apkg import, FSRS, image occlusion, card browser, sounds; pictures and sounds from a deck file.
#   If a real deck needs them: card templates (own fields, a picture or sound as the question), FSRS weights fitted to
#   the learner and a retention of their choice.

Feature: Anki parity
  In order to keep everything I learn in one app
  As a learner who used Anki for plain cards
  I want this app to add, schedule and manage cards as well as Anki does,
  with every card still a stop on a route

  # Quick add

  Scenario: Add a stop by typing it on the desktop
    Given a palace with an active route in the Routes tab
    When I type a cue and an answer in the route's quick-add row and press Enter
    Then a node titled with the answer appears under everything on the canvas
    And it is the route's next stop, labelled with the cue
    And the cursor is back in the cue field

  Scenario: Add a stop from the phone
    Given the phone's Add tab with a route picked
    When I type a cue and an answer and press "Add stop"
    Then the card is that route's next stop
    And the same route is picked the next time I open the tab

  Scenario: A note without a route still goes to the Inbox
    Given the phone's Add tab left on "Inbox"
    When I save a note
    Then it is a node in the Inbox palace, on no route, as before

  # Learning steps

  Scenario: A quick-added card is learned the day it is added
    Given a card I just added with quick add
    Then it is due straight away
    When I rate it Good
    Then it is due again in 10 minutes
    When I rate it Good again
    Then it is due in 1 day, and from then on by the usual schedule

  Scenario: A failed card comes back the same day
    Given a card I knew, due for review
    When I rate it Again
    Then it is due again in 10 minutes, not tomorrow
    And its lapse is counted
    When I then rate it Good
    Then it is due in 1 day

  Scenario: Steps within a learning card
    Given a card on a learning step
    Then Again sends it back to the first step, due in 1 minute
    And Hard repeats the step it is on
    And Easy ends the steps at once

  Scenario: The phone's Recall repeats a learning card in the same session
    Given Recall with one due card
    When I rate it Again
    Then the same card is asked again after the rest of the queue
    And each rating button shows when it would bring the card back

  Scenario: A stop placed on the canvas keeps its first review a day later
    Given a stop added by clicking a node in Route mode
    Then it is first due a day later, as before

  # Undo a rating

  Scenario: Take back a mis-tapped rating on the phone
    Given Recall, just after I rated a card
    When I press "Undo last rating"
    Then the card's schedule is what it was before the rating
    And the card is asked again, unrevealed
    And a copy queued for its learning step is gone

  Scenario: Take back the last rating in a desktop walk
    Given a walk that moved on after I rated a stop
    When I press U or the Undo button
    Then the stop's schedule is what it was before the rating
    And the walk is back on that stop, ready to be rated again
    And the rating no longer counts in the walk's summary

  Scenario: The log says a rating was taken back
    When a rating is undone
    Then a "walk_rating_undone" event is recorded beside the rating it takes back

  Scenario: The last stop of a walk cannot be undone
    Given I rated the last stop and the walk ended with its summary
    Then Undo is not offered

  # Suspend, skip today, leech

  Scenario: Suspend a stop
    Given a due stop
    When I suspend it from the Routes tab, the Review page, or the phone's Recall
    Then it is never due: no due mark, no place in the queue, no count toward what is due
    And a walk of its route still visits it
    When I resume it in the Routes tab, or on the phone in its palace
    Then it is due again by its own schedule, which did not move

  Scenario: Skip a stop for today
    Given a due stop
    When I press "Skip today" on the Review page or in the phone's Recall
    Then it leaves the queue without a rating
    And it is due again when the next day starts

  Scenario: A leech is pointed out
    Given a card failed 8 times after I had known it
    Then the Routes tab marks its stop "leech"
    And the phone's Recall says so on the card and suggests re-encoding or suspending it

  # Daily limits

  Scenario: A day's queue takes on only so many new stops and reviews
    Given Settings › Review with "New stops a day" 20 and "Reviews a day" 200
    And 50 due stops never reviewed before
    Then the Review page and the phone's Recall list the 20 that have waited longest
    And both say "30 new stops left for another day: today's limit is reached."

  Scenario: What was done today counts
    Given I already met 20 new stops today
    Then no further new stop is listed today, and reviews still are

  Scenario: A card being learned is never held back
    Given a card on its learning steps and both limits used up
    Then the card is still listed

  Scenario: Go past the limit on the phone
    Given Recall finished with stops left for another day
    When I press "Review them anyway"
    Then Recall lists everything due, for this visit

  Scenario: Limits do not hide a stop from the rest of the app
    Given a stop the limits held back
    Then its route still marks it due in the Routes tab
    And the Strength tab still counts it as due

  # Paste or file into a route

  Scenario: Bring a deck over from Anki
    Given a deck exported from Anki as "Notes in Plain Text (.txt)"
    When I open Import notes, upload the file and pick a route or "New route"
    Then each note is a node under everything on the canvas and the route's next stop
    And the front is the stop's cue, the back's first line its answer, and the rest its note
    And tags, deck, note type and id columns are left out
    And every card is due now on its learning steps, within the daily limits, in the deck's order

  Scenario: Paste a list of cards
    Given the Cards tab of Import notes
    When I paste lines of "cue; answer; note", split by tabs, semicolons or commas
    Then the preview lists each card, and I can leave some out

  Scenario: Cards that cannot come over are counted
    Given a deck where some answers are only a picture or a sound
    Then the dialog says how many cards will be left out before I import

  Scenario: A large deck comes in parts
    Given a deck of more than 500 cards
    Then the dialog takes the first 500 and says how many are left

  # Typed answer

  Scenario: Type an answer and see how it differs
    Given a recall-first walk or the phone's Recall asking a stop
    When I type an answer and reveal it
    Then it says "Correct", or marks what does not belong and what I left out
    And I rate the card myself

  Scenario: Typing is optional
    Given a card whose answer field I leave empty
    When I reveal it
    Then nothing is checked, and the next card's field does not take the cursor

  Scenario: Type card after card
    Given I typed the last answer
    When I rate that card
    Then the next card's field is empty and has the cursor

  Scenario: What counts as a mistake
    Then capitals, spacing and curly quotes do not, and accents and punctuation do
    And a date is right however it is written
    And a Failure card has no field, since its answer is an explanation

  # Cloze

  Scenario: One card for each numbered blank
    Given a stop whose node is titled "{{c1::Tbilisi}} is the capital of {{c2::Georgia::country}}"
    Then it has two cards, each on its own schedule
    And the first asks "[…] is the capital of Georgia"
    And the second asks "Tbilisi is the capital of [country]"
    And blanks with the same number are asked together

  Scenario: Type the missing words
    Given a cloze card with the answer field
    When I type only the missing words and reveal it
    Then it says "Correct", and shows the words and the whole sentence

  Scenario: Bring cloze notes over from Anki
    Given an Anki text export with a cloze note
    When I import it into a route
    Then its sentence is the node's title, with its marks, and its other fields are the note
    And the stop has no cue, since the sentence is the question

  # Reverse cards

  Scenario: Ask a route both ways
    Given a route with a stop labelled "Capital of Georgia" on the node "Tbilisi"
    When I turn on "Ask both ways" in the route's menu
    Then the stop has a second card, due now as a new one, that shows "Tbilisi" and asks for its cue
    And the cue stays hidden, also in the Routes list, until I reveal it
    And each way moves on its own schedule

  Scenario: New cards follow their route
    Given a route asked both ways
    When I add a card to it by quick add, import, or the phone's Add tab
    Then that card is asked both ways too

  Scenario: Stop asking both ways
    When I turn "Ask both ways" off
    Then the reverse cards are no longer asked, and turning it on again brings their schedules back

  # Anki deck files

  Scenario: Bring a deck over with what I already know
    Given an .apkg file exported from Anki with its scheduling information
    When I upload it in the desktop app's Import window and import it into a route
    Then each note is a stop: its first field the cue, its second the answer, the rest the note
    And a card I knew in Anki is due on the day Anki had for it, with its interval, ease and lapses
    And a card I had not learned starts as a new card, due now

  Scenario: Notes with more than one card
    Given a deck with a reversed note and a cloze note
    Then the reversed note is asked both ways, and each way and each blank keeps its own schedule

  Scenario: A deck larger than one import
    Given a deck of 1,200 notes
    When I import the first 500
    Then the window stays open with the next 500, for the same route

  Scenario: A deck file outside the desktop app
    Given the browser version
    When I upload an .apkg file
    Then I am told to export the deck as plain text instead

  # FSRS

  Scenario: Schedule reviews with FSRS
    Given "Schedule reviews with FSRS" is on in Settings
    When I rate a card I knew with an interval of 30 days and an ease of 2.3, on its due day
    Then its memory state is worked out from that interval and ease, as Anki does
    And Hard, Good and Easy bring it back in 53, 69 and 103 days

  Scenario: A card recalled late
    Given a card FSRS gives a stability of 20 days
    When I rate it Good 20 days after it was due
    Then it waits longer than if I had rated it on its due day

  Scenario: Learning steps stay
    Given a new card with FSRS on
    Then it still comes back after a minute and after ten minutes before it is counted in days

  Scenario: Turn FSRS off again
    When I turn it off and rate a card
    Then the card goes on from the interval it had, by the usual schedule

  # Image occlusion

  Scenario: Hide parts of a picture
    Given a picture on the canvas
    When I select it, press "Hide a part", name the part and drag its box over the picture
    Then that part is a card, due now, on a route named after the picture
    And the next part joins the same route

  Scenario: Asked for a part on the desktop
    Given a recall-first walk of that route
    Then the whole picture is in view with every part covered and the asked one outlined
    When I reveal it
    Then only that part is uncovered

  Scenario: Asked for a part on the phone
    Given a due card whose box lies on a picture
    Then the phone's Recall shows the picture, covered the same way

  # Card browser

  Scenario: Find a stop in any palace
    Given stops in several palaces
    When I open Review › Cards and type words from a stop's cue, answer, note or tags
    Then only the stops that hold all of those words are listed
    And clicking an answer opens that stop in its palace

  Scenario: Change many stops at once
    Given the list filtered to leeches
    When I select all of them and press "Suspend"
    Then all of them are out of review, in whichever palace they are
    And I can find them under "Suspended or skipped" and resume them

  # Sounds

  Scenario: Hear the answer
    Given a node whose note holds a sound I added from a file
    When a review on the desktop or the phone asks for that node
    Then nothing is heard until I reveal the answer
    And then the sound plays by itself, and I can play it again

  Scenario: A deck file brings its pictures and sounds
    Given an Anki deck exported with Include media
    When I import it
    Then each card's pictures and sounds are in its note
    And the import says how many it left out
