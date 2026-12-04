# ROI: High
# Psych leverage: High — the folder vault (18) worked, but it was never used across machines:
#   Linux has no Google Drive client to replicate the folder, phones cannot see a synced
#   folder at all, and its passphrase was forgotten within two months, locking the vault for
#   good. A review schedule that does not reach the device in your hand is not reviewed.
# Tech leverage: High; a second VaultRemote over Drive's hidden app folder, as 18 planned
#   ("a second implementation of the same port rather than a redesign"). Engine, file format
#   and conflict rules unchanged. No server: Google sign-in is the only account.
# Status: delivered 2026-11-30 against a fake of the Drive REST API — the real sync engine
#   carries a palace and its schedule from one device to another through it, and goes quiet
#   after. Not yet driven against real Google: that needs the OAuth client from
#   docs/google-drive-sync.md. Android (24) is the next item and reuses all of it except the
#   desktop loopback sign-in.

Feature: Sync through Google Drive
  In order to review on whichever device is in my hand
  As a learner with several computers and a phone
  I want my palaces and review schedules kept in step through my Google account,
  with nothing to remember but the account itself

  Background:
    Given the desktop app, built with a Google OAuth client

  # Connecting

  Scenario: Signing in on the first device
    Given Settings with no vault connected
    When I press "Sign in with Google" and approve in my browser
    Then a vault is created in the app's hidden folder in my Google Drive
    And sync runs straight away
    And I am never asked for a passphrase

  Scenario: Signing in on another device
    Given a vault already in my Google Drive
    When I sign in with the same account on another device
    Then that vault is joined, not replaced
    And the first sync merges this device's palaces with the vault's

  Scenario: The app sees only its own folder
    When I sign in
    Then Google asks only for the app's own hidden folder, my email, and my identity
    And nothing else in my Drive is readable by the app

  Scenario: A restart asks for nothing
    Given a device connected to Google Drive in a previous session
    When the app starts
    Then sync is ready, and the first sync fetches the vault key from Drive

  Scenario: Abandoning a sign-in
    Given I pressed "Sign in with Google" and closed the browser tab
    When I press Cancel
    Then the card returns to its setup state
    And a late answer from Google connects nothing

  Scenario: Google revokes the sign-in
    Given a connected device whose Google sign-in was revoked or expired
    When I sync
    Then I am told to sign in again, and offered "Sign in again"
    And signing in again rejoins the same vault

  Scenario: A build with no Google client
    Given a build made without VITE_GOOGLE_CLIENT_ID and VITE_GOOGLE_CLIENT_SECRET
    Then "Sign in with Google" is disabled and says why
    And the folder vault still works

  # Syncing

  Scenario: A palace reaches the other device
    Given a palace with a route and a stop carrying a review schedule
    When I sync on one device and then on another
    Then the palace, its route and its schedule are present on the second device
    And a further sync on both uploads nothing

  Scenario: Google cannot read a palace by name
    Given a palace called "Sound 10–19"
    When I sync
    Then no file in the Drive folder contains that name
    # The files are encrypted as in 18. The key is kept beside them, so this hides content
    # from a casual look at the folder, not from Google or from someone holding the account.

  Scenario: A scan costs one listing, not one download per file
    When I sync a settled vault
    Then the vault is read with a single listing call
    # Each upload copies the file's header line into its Drive description.

  Scenario: Two files with one name
    Given two devices created the same vault file at the same moment
    Then every device reads the earliest created one
    And deleting that path deletes all of them
    # Drive allows duplicate names. Removing only one would let the other step up and bring
    # back whatever had just been deleted.

  Scenario: A file deleted elsewhere since the listing
    When I write a file another device deleted a moment ago
    Then it is created again rather than failing

  Scenario: A large palace
    Given a palace whose vault file is over 5 MB
    When I sync
    Then it uploads, because every upload is resumable

  # Leaving

  Scenario: Disconnecting
    When I disconnect
    Then this device forgets the vault and the Google sign-in
    And the vault in Drive and the palaces on this device are left alone

  # The folder vault

  Scenario: Forgotten folder passphrase
    Given a folder vault that is locked
    Then the card says the passphrase cannot be recovered, that my palaces stay on this
      device if I disconnect, and that I can then sign in with Google instead
