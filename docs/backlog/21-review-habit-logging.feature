# ROI: High
# Psych leverage: High, because it measures why review stops, which no recall rating can show.
# Tech leverage: Medium, because it adds three events and reuses the due queue, walk state and event log.
# Status: built 2026-11-30, one PR.
#   Why now: on one learner's machine 110 of 117 stops were due, 10 had ever been reviewed, and 2 of
#   11 walks were finished; of the 6 closed early, 4 stopped within the first four stops. The app logged every rating
#   but not the queue's history, the learner's state, or why walks ended, so the cause of the
#   drop-off could not be read from the data.
#   Built: a `review_queue_snapshot` once a local day (stops in review, never reviewed, due, due over
#   a day late, mean days late, paused-and-due), counted before the daily limits hold any back; a one-tap energy question (1 to 5) when a walk
#   starts, asked again after 30 minutes, with the answer also stamped on every rating as `energy`;
#   and a one-tap "why" (Bored, Tired, Interrupted, Done for now) when a walk is closed before its
#   last stop. `walk_closed` now carries `ratedCount`. Skipping either question logs nothing.
# Not built: a report on Insights. Read the events from the event feed or the database for now; the
#   report is worth building once two weeks of events exist to design it against.
# Not fixable by logging: build time for stops made by the CLI or MCP. Only canvas edits are timed
#   (backlog 11), so a palace written by a script has no encode times.

Feature: Review habit logging
  In order to see why review stops, not only how recall went
  As a learner
  I want the app to log the size of my queue each day, my energy when I start, and why I stopped

  Background:
    Given analytics, walks, and the cross-palace due queue already exist

  Scenario: Log the queue once a day
    Given every palace has loaded
    And no queue snapshot exists for today
    When the app is open
    Then a review_queue_snapshot event records how many stops are in review, never reviewed, due, and due over a day late
    And no second snapshot is logged that day

  Scenario: Ask for energy when a walk starts
    Given no energy answer was given in the last 30 minutes
    When a walk starts
    Then a one-tap question asks for energy from 1 to 5
    And an answer logs walk_energy_rated and is stamped on each rating as energy
    And skipping logs nothing and does not ask again for 30 minutes

  Scenario: Ask why a walk stopped early
    Given a walk is open before its last stop
    When the learner closes it
    Then a one-tap question offers Bored, Tired, Interrupted, and Done for now
    And an answer logs walk_quit_explained with the stop reached and how many stops were rated
    And dismissing logs nothing

  Scenario: Do not ask about a finished walk
    Given a walk reaches its last stop and is rated
    When the walk ends
    Then no why question is shown
