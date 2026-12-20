# Memory Palace ROI Backlog

This backlog ranks high-ROI features from both technical and psychological perspectives.

Execution rule:
- Work top to bottom.
- Finish one file before starting the next.
- Run tests before every commit.
- Do not commit if verification is red.

Ranking logic:
- `ROI` favors features that improve recall, reduce loss of work, or create measurable learning gains.
- `Psych` captures memory science leverage: retrieval, spacing, distinctiveness, dual coding, chunking, and interference reduction.
- `Tech` captures platform leverage: reusable infrastructure, observability, and features that unlock later work.

## Rank Order

1. [Analytics Foundation](./01-analytics-foundation.feature)
   Why first: everything after this gets smarter if we can measure what actually helps.

2. [Recall-First Walk Mode](./02-recall-first-walk-mode.feature)
   Why second: forced retrieval is the strongest direct memory upgrade.

3. [Spaced Review Queue](./03-spaced-review-queue.feature)
   Why third: retrieval becomes durable only when the schedule adapts over time.

4. [Memory Strength Dashboard](./04-memory-strength-dashboard.feature)
   Why fourth: analytics becomes actionable only when weak areas are visible.

5. [Semantic Magic Theme Engine](./05-semantic-magic-theme-engine.feature)
   Why fifth: neon and magic become useful when they encode meaning instead of decoration.

6. [Encoding Assistant](./06-encoding-assistant.feature)
   Why sixth: dry facts need help becoming vivid, image-rich memory material.

7. [Contrast and Confusion Nodes](./07-contrast-and-confusion-nodes.feature)
   Why seventh: confusion is often a discrimination problem, not a storage problem.

8. [Media Cues](./08-media-cues.feature)
   Why eighth: images and audio add dual coding, but only after the core review loop exists.

## Delivery Notes

- `01` through `04` are the cognitive core.
- `05` is where the interface becomes more magical without sacrificing precision.
- `06` through `08` expand encoding power once analytics and review loops are stable.

## Wiki-Derived Additions (2026-09)

Items `09`–`15` come from a diff between this app and the Neural OS wiki. The app's last
feature commit is 2026-06-26; the wiki added 213 files after that date, roughly 70 of them
in `learning-systems/` and `encoders/`. Each item below names the wiki page that owns the
idea, and those pages now ship in `theSystem/wiki/` (see `npm run sync:thesystem`).

Ranked by the same ROI logic as `01`–`08`:

9. [NEDF Slots and Four Schedules](./09-nedf-slots-and-four-schedules.feature)
   Why first: `grep -ri nedf src/` returns nothing, while NEDF appears in ten `theSystem/`
   docs. Per `encoded-spaced-repetition`, giving each slot its own schedule buys 4× retrieval
   pressure per concept at roughly 1× authoring cost — and the scheduling machinery is already built.

10. [METER Event Bridge](./10-meter-event-bridge.feature)
    Why second: cheapest item here. The app's `AnalyticsEvent` maps almost one-to-one onto
    METER's event schema, an Anki bridge already exists, and until this ships palace work is
    invisible to every Neural OS report.

11. [Encode-Speed Telemetry](./11-encode-speed-telemetry.feature)
    Why third: the app times recall and never times encoding, so half the loop is unmeasured —
    and it is the half that decides whether a graph can be built live.

12. [Attribute Channels and Count-Shape](./12-attribute-channels-and-count-shape.feature)
    Why fourth: the newest wiki pages (`multi-attribute-encoding`, `multi-valued-attributes`)
    have no home in a single content blob. The count-shape half is a canvas layout command —
    something the wiki cannot do and this app can.

13. [Storm and Siege Sessions](./13-storm-and-siege-sessions.feature)
    Why fifth: the review queue implements Siege only. Storm is the accumulation phase, and
    without it the app cannot get a learner to volume.

14. [Generated Loci Stores](./14-generated-loci-stores.feature)
    Why sixth: palaces that build themselves from a number code. Removes the hand-placement
    ceiling, and generating palaces is this app's unique capability.

15. [Concept Glyphs](./15-concept-glyphs.feature)
    Why last of the new set: smallest change, real payoff at zoom, but it depends on nothing
    and can be picked up whenever.

`07-contrast-and-confusion-nodes` drew on wiki material — `confusion-triage`,
`word-knowledge-links`, `tip-of-the-tongue`, and a seeded confusion map at
`wiki/assets/confusion-map-fr-seed.json` in the wiki repo — and was ranked alongside `12`
rather than after `08`. Delivered 2026-09: confusion links, capture after Again, pulled-forward
Distinguishers, and hotspots on the Strength tab.

## Workflow Items

16. [Information Architecture](./16-information-architecture.feature)
    Why: reference content was split across five unlinked surfaces. Delivered 2026-09.

17. [Route Builder](./17-route-builder.feature)
    Why: the route is the walk order every review depends on, yet building one took two
    clicks per stop and routes were invisible on the canvas. Part 1 (builder) shipped first;
    part 2 added walk direction, review settings, notes, sections, and DSL/MCP support.
    Delivered 2026-09.

18. [Device Sync Vault](./18-device-sync-vault.feature)
    Why here: it changes no palace concept and adds no psychology — it removes the reason a
    palace stops being reviewed, which is that its schedule lives on a machine you are not
    sitting at. Ranked after the route work because a route and its stops are what sync
    carries, and the shape of both had to settle first. Optional and off by default: no
    server and no account, just a folder the learner already syncs and a passphrase only
    they hold.

## Follow-ups

19. [Adaptive Review Interventions](./19-adaptive-review-interventions.feature)
    Why next: analytics should not stop at observation. The highest payoff now is converting
    weak signals into direct actions like re-encode, split a route, add confusion contrast, or
    shorten a cognitively expensive sequence. Written in April beside `04` and left on its
    branch; it builds on the Strength tab's weak stops, route friction, and palace hotspots.

20. [Timeline Palaces](./20-timeline-palaces.feature)
    Why: the wiki's Reflective district names a "timeline / biography palace" as its default,
    and the app had none. A palace holds what happened; it does not hold when. This is a third
    generated store: dated events on a scaled axis with eras as rooms, a typed image for each
    date, cards in both directions, and an order drill. Two sequential PRs.

21. [Review Habit Logging](./21-review-habit-logging.feature)
    Why: the app measured recall but not why review stops. On one learner's data only 2 of 11 walks
    were finished, most early closes came within the first four stops, and the queue had grown to nearly every stop, with nothing to
    say whether boredom, tiredness or interruptions caused it. Three small events answer that:
    a daily queue snapshot, energy at the start of a walk, and a one-tap reason when a walk ends early.

22. [Redraw Mode](./22-redraw-mode.feature)
    Why: a walk shows each stop's cue, so review is flip-and-grade with nothing to make, and the
    learner said that is what made it boring. Redraw covers the palace, has the route drawn from
    memory, then lays the drawing over the real palace to mark each stop Right, Missing or Wrong.
    Drawing is the creative act; the palace stays the answer key.

23. [Sync through Google Drive](./23-google-drive-sync.feature)
    Why: the folder vault (18) never reached a second machine. Linux has no Drive client to
    replicate the folder, a phone cannot see one, and the passphrase was forgotten. A second
    VaultRemote over Drive's hidden app folder, with Google sign-in as the only lock, fixes
    all three and is the ground the Android app (24) stands on.

25. [Anki Parity](./25-anki-parity.feature)
    Why: David wants one app instead of this one plus Anki. Every card stays a stop on a route;
    what is copied is the review loop around it. Delivered so far: quick add, learning
    steps, importing a deck into a route, typed answers, cloze and reverse cards, Anki deck files, FSRS, hidden parts of a picture, a card browser, sounds, and the pictures and sounds of a deck file. One item at a time, each its own commit.

26. [OSNF Check](./26-osnf-check.feature)
    Why: a review rates a card, but nothing asked whether the whole encoding held. The check lists
    what a node lacks, then asks five questions a day later, and each miss points to its own fix.
