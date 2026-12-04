# ROI: High
# Psych leverage: Very High, because free recall by drawing is a generation task: the learner makes
#   the route again instead of recognising it, and the real palace is the answer key.
# Tech leverage: Medium, because it reuses routes, the stop schedule, and the event log; the pad is a
#   plain SVG over the canvas, not a second tldraw editor.
# Status: built 2026-11-30, one PR stacked on backlog 21.
#   Why: a walk shows each stop's cue, so it is flip-and-grade, and the learner found reviewing
#   boring for having no creative act in it. Drawing the route from memory is the creative act;
#   comparing it with the palace keeps the palace as the single source of truth.
#   Built: Redraw (walk bar, beside the route picker, not during a walk) covers the canvas and its
#   panels with a blank sheet. The learner draws the route's stops in order (Undo, Clear), then
#   Compare with the palace lifts the sheet: the drawing stays on top in amber, the canvas can be
#   panned underneath, and a panel lists the stops in route order with their title and content for
#   marking Right, Missing or Wrong. Save score (once every stop is marked) logs `redraw_scored`:
#   stops, right, missing, wrong, scorePct (right ÷ stops), drawMs, strokes, rescheduled, and the mark
#   for each node. A due stop without cards of its own is rescheduled (Right = Good, Missing or
#   Wrong = Again); a stop that is not due, a suspended or skipped stop, a stop with NEDF or timeline cards, and stops on a
#   draft route keep their schedules. Cancel logs nothing.
# Not built: keeping the drawings (only the stroke count is logged), and a history of redraw scores
#   on Insights. Both are worth adding if redraw becomes the learner's main review.

Feature: Redraw mode
  In order to review a palace by making it again, not by flipping through its cues
  As a learner
  I want to draw a route from memory, then lay it over the real palace and mark each stop

  Background:
    Given a palace with a route of stops

  Scenario: Draw on a blank sheet
    Given no walk is open
    When the learner starts Redraw for the route
    Then the canvas and its side panels are covered
    And strokes drawn on the sheet can be undone or cleared

  Scenario: Compare with the palace
    Given a redraw has been drawn
    When the learner chooses Compare with the palace
    Then the drawing stays on top of the visible palace
    And each stop is listed in route order to mark Right, Missing or Wrong

  Scenario: Save the score
    Given every stop is marked
    When the learner saves the score
    Then a redraw_scored event logs the counts, the score as right ÷ stops, and each stop's mark
    And each due stop without its own cards is rated Good for Right and Again otherwise

  Scenario: Cancel
    When the learner cancels a redraw
    Then nothing is logged and no schedule changes
