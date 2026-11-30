# ROI: High
# Psych leverage: High — the palace method encodes; what keeps the material is the review loop,
#   and Anki's loop has years of tuning this app lacked: a new or failed card repeated within
#   the day, a way to park or skip a card, limits that keep a big import from flooding a
#   session. Each is retrieval practice or spacing done better, not decoration.
# Tech leverage: Medium; every item rides on what exists. A card is still a stop on a route,
#   schedules stay in `loci` and its `settings_json`, and one rating function serves the desktop
#   walk and the phone's Recall.
# Source: David, 2026-11-30: "I want to have a full replacement of Anki app".
# Status: in progress. Delivered: quick add (2026-12-01), learning steps (2026-12-01).
#   Planned, in order: undo a rating; suspend, bury, leech; daily limits; paste or CSV into a
#   route; typed answer; cloze; card templates and reverse cards; .apkg import; FSRS; image
#   occlusion; card browser; audio.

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
