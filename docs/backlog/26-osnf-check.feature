# ROI: High
# Psych leverage: High, because a delayed recall test from the name alone shows which part of an
#   encoding failed, and each failed part has its own fix.
# Tech leverage: High, because it reads the NEDF slots, pictures and event log that already exist.
# Wiki source: once-seen-never-forget-protocol.md (Stage C.4, "The promise" and Stage R)
# Status: built 2026-12-20. The inspector's NEDF section lists what a node lacks (a picture, each
#   slot). A complete node can be checked in 24 hours; the Review page then asks five questions, one
#   at a time, self-graded. `osnf_check_started` and `osnf_checked` events hold the whole state, so
#   there is no new stored field, and review schedules are not touched.
# Not built: the 7, 30 and 90 day checks, a sleep gate, the drill ladder, `osnf::*` METER events, and
#   the check on the phone. Worth adding if the 24-hour check gets used.

Feature: OSNF check
  In order to know that an encoding holds, not only that I wrote it
  As a learner
  I want to see what a node lacks and be asked five questions about it a day later

  Scenario: See what is missing
    Given a node with a Name-hook and nothing else
    When I open its NEDF slots
    Then the OSNF check lists Picture, Essence, Distinguisher and Failure as missing
    And the check cannot be started

  Scenario: Start the check
    Given a node with a picture and all four slots
    When I press "Check me in 24 hours"
    Then the inspector says when the questions come

  Scenario: Answer the five questions
    Given a check started more than 24 hours ago
    When I open the Review page and press Start
    Then I am asked for its picture, scene, distinguisher, failure and one use
    And each answer is hidden until I ask for it

  Scenario: Fix what failed
    Given I missed at least one question
    When the check ends
    Then each miss names its fix and I can open the node
    And the node can be checked again in 24 hours
