# Changelog

## v0.34.0 — 2026-12-18

### Bring your Anki history, and take your decks back to Anki

- **An Anki deck file now brings each card's review history.** Old reviews show up in Insights, dated when they happened. The palace is saved as soon as the import brings history.
- **Settings → Data → Export as Anki deck** saves every reviewed route as an `.apkg` file that Anki can open. Each card keeps its schedule and stays suspended if it was. Pictures and sounds go with it. Review history and NEDF or timeline cards are not exported.
- **Pictures and sounds on the question side of an Anki card are now asked with the question,** on the desktop walk and in the phone's Recall. On a reverse card they show with the answer.

### Formulas and daily limits

- **Formulas on cards are rendered.** Anki's `\( … \)` and `\[ … \]` marks show as math on the phone's Recall, the desktop walk and the card browser. A formula that can't be read shows as written.
- **Set daily limits for a single deck.** On the Review page, the gauge button on a deck's row sets its new and review cards a day. A parent deck's limit covers its subdecks. The phone applies these limits, but they can only be set on the desktop, and they don't sync.

### Phone

- **Palaces fold into their groups,** so a deck is easier to find.
- **Recall has a deck picker,** and a group's deck can be started straight from Palaces.
- **The Add tab has a search box** to find a route by typing.

### Fixes

- **Pictures added on Windows now reach your other devices.** Update the Windows app and sync once to upload the pictures it held back.
- **Multiple choice no longer shows the question as one of the answers.** When a stop is named after its own word, the buttons show the meanings instead.

## v0.33.0 — 2026-12-06

### Multiple choice, a lighter review

- **Turn on Choices to pick the answer instead of recalling it.** The button is on the desktop walk bar (with Recall-first on) and at the top of the phone's Recall screen. Each stop is asked with its own node and up to 3 others from the same route, then the rest of the palace, each shown with its title and picture. On the desktop the keys 1-4 pick.
- A stop titled with a number (a number palace) shows its image instead: the first phrase of its note, such as "Velvet" for 48. The number would be given away by the stop's place.
- The reveal says whether the pick was right, and you still rate the card. A reverse card offers cues to pick from. Other cards (NEDF, timeline, cloze) are still asked the usual way.

### Suspend a palace or a route on the phone

- **A palace's page on the phone has Suspend buttons.** One for the whole palace, and one on each route, so an imported deck can be parked in one tap. Once all of its cards are suspended, the button says Resume and puts them back in review.
- A card skipped for today stays skipped when its palace or route is resumed.

### Delete by dragging to the left on the phone

- **Drag a palace or an Inbox note to the left, past half the row, to delete it.** The row offers **Undo** for five seconds before anything is deleted.
- A deleted palace goes to the full app's Trash, where it can be restored for 30 days.

## v0.32.0 — 2026-12-05

### Pictures and sounds from Anki decks

- **A deck file brings its pictures and sounds.** Export it from Anki with **Include media** ticked. Each card's pictures and sounds go into its note, after the text, and play or show when the answer is revealed, as a sound added in the app does.
- The import window says how many it left out: ones not in the file, over 1 MB each, or videos.
- A picture or sound on the question side of a card also shows only with the answer, for now.

### Fixes

- **A sound no longer hides the question in a wide window.** The walk bar now shows a small button that plays the sound again, instead of a full player.

## v0.31.0 — 2026-12-05

### Sounds

- **Add a sound to a node.** In the inspector, under the note, press **Add a sound** and pick an audio file of up to 1 MB, about a minute of MP3. It sits in the note with a player. **Remove sounds** takes it out again.
- **Reviews play it.** When a review reveals the node, on the desktop or the phone, its first sound plays by itself and can be played again.
- Sounds are kept inside the palace, as pasted pictures are, so they sync and export with it.
- Not included: recording in the app, sounds from an Anki deck file, and a sound as the question.

### Card browser

- **Every stop in one list.** Open **Review › Cards**: it lists the stops of all your palaces with their cue, answer, route, state and next review. Search cues, answers, notes and tags, and filter by palace or by state (due, new, being learned, known, leeches, suspended or skipped).
- **Change many at once.** Tick stops, or all that match, then suspend them, resume them or set their review time.
- **Click an answer** to open that stop in its palace, where you edit it.
- The list shows the answers, so it gives away what a review would ask. The review queue itself still hides them.
- Not included: deleting stops or editing them in the list.

### Hide parts of a picture

- **Turn a diagram into cards.** Paste or drop a picture on the canvas, select it and press **Hide a part** in the Node tab. Name the box, drag it over what to hide, and press **Hide another part** for the next one. Each part is a card, due now, on a route named after the picture.
- **A recall-first walk shows the whole picture** with its parts covered and the asked one outlined. **Reveal** uncovers that part only; the others stay covered. You can type the answer, as on any card.
- **The phone's Recall shows the picture too.** It does this for any stop whose box lies on a picture.
- A part's name is not printed over the picture. To select a part again, click its edge or its stop in the Routes tab.
- Not included: a picture you have rotated, the palace background, and making parts on the phone. Keep the picture itself off the route: as a stop, it is covered whole.

### FSRS

- **Anki's newer scheduler, FSRS.** Turn on **Settings › Review › Schedule reviews with FSRS**. It tracks how well you hold each card and times the next review for a 90% chance of recall, so a card you still knew long after it was due waits longer. It is off until you turn it on.
- It uses the same formulas and default weights as Anki (FSRS-6). A card you already know changes over the next time you rate it, from the interval and ease it has. Learning steps, lapses and leeches work as before.
- An imported Anki deck that used FSRS keeps its memory state.
- Turn it on on every device you review on (on the phone: **Full app › Settings**). A device with it off schedules the card its own way, and the next FSRS rating works the memory out again.
- Not included: weights fitted to your own history, and a retention other than 90%.

### Anki deck files

- **Import an Anki deck with its schedule.** In **Import notes › Cards**, upload an `.apkg` or `.colpkg` file: each note becomes a stop, and a card you already know keeps its due day, interval, ease and lapses. Export it from Anki with **Include scheduling information** ticked, or every card starts as new.
- Notes with a second card are asked both ways, each blank of a cloze note keeps its own schedule, and suspended notes stay suspended.
- A deck of more than 500 notes goes in 500 at a time: the window stays open for the rest.
- Desktop app only. Text is imported; pictures, sounds, tags, subdecks, card templates and review history are not. The first field is the cue and the second the answer, so check the preview for decks with their own fields.

### Reverse cards

- **Ask both ways.** In a route's **More actions** menu, turn on **Ask both ways**: each stop with a cue is also asked from its answer, so "Capital of Georgia → Tbilisi" comes back as "Tbilisi → Capital of Georgia". Each way has its own schedule, and the reverse starts as a new card. Cards you add to that route later follow.
- Turn it off and the reverse cards stop; their schedules are kept for when you turn it on again. Cloze, NEDF and timeline cards already ask in their own ways and get no reverse.
- **Update every device before you use it.** A device on v0.30.0 or older drops the setting and the reverse schedules when it saves the palace.

### Fixes

- **An Event → date card no longer shows its date in the walk bar** before you reveal it.
- **A box keeps its colour when you edit its title or content.** Saving from the Node tab set it back to light blue.

## v0.30.0 — 2026-12-05

### The phone app updates itself

- **A banner offers each new version.** Tap **Update**: the app downloads it and Android installs it over the old one, so your palaces stay. The first time, Android asks you to allow this app to install updates. **Settings › About** in the full app has the same check.
- v0.30.0 itself still has to be installed by hand; the updates after it come this way.

### Cloze cards

- **Hide words in a sentence.** Title a node `{{c1::Tbilisi}} is the capital of {{c2::Georgia}}` and put it on a route: each number is a card of its own, with its own schedule. The card shows the sentence with that blank as […], or with your hint if you write `{{c2::Georgia::country}}`. These are Anki's own marks, and they work wherever you type a title, also in quick add and on the phone.
- **Typed answers** expect only the missing words.
- **Anki cloze notes come over** with the text import: the sentence becomes the card and the other fields its note.
- **Update every device before you use cloze cards.** A device still on v0.29.0 or older drops their schedules when it saves the palace, so they would start over.

### Type the answer

- **Type it before you reveal it.** A recall-first walk and the phone's **Recall** have an optional answer field. Press Enter (or **Show answer**) and the card says **Correct**, or strikes out what does not belong and underlines what you missed. You still rate the card yourself.
- **The walk runs from the keyboard.** While you type answers, the next card's field already has the cursor: type, Enter, 1–4. Leave the field empty and everything works as before.
- Capitals, spacing and curly quotes are not mistakes; accents and punctuation are. A date is right however you write it. Failure cards have no field, since their answer is an explanation.

### Fixes

- **The walk bar shows its cue again beside open side panels.** It squeezed the question and the answer to nothing; now it wraps onto a second line.
- **An autosave no longer undoes what you are typing.** If the palace saved while you edited a node's title or content, the unsaved text could vanish or come out scrambled.

## v0.29.0 — 2026-12-04

### Import cards from Anki

- **Bring a deck over.** In Anki, export the deck as **Notes in Plain Text (.txt)**. In **Import notes**, upload the file and pick a route or **New route**. Each note becomes a node under everything on the canvas and the route's next stop: the front is the cue, the back is the answer. Or open the **Cards** tab and paste lines of "cue; answer; note".
- Imported cards are due at once and learned in steps, in the deck's order. The daily limits still apply, so a big deck does not flood a day.
- The text comes over, not the review history, tags, pictures or sounds. A card whose answer is only a picture or a sound is left out, and the dialog says how many. One import takes up to 500 cards.

### Fixes

- **Adding many nodes at once is faster.** With a long route open in the Routes tab, the app redrew the whole list once for every new node.
- **A quote mark inside a CSV field is kept**, as in 5" pipe.

## v0.28.0 — 2026-12-04

### Redraw a route from memory

- **Redraw.** Beside the route picker, **Redraw** covers the palace with a blank sheet. Draw the route's stops from memory, in order; **Undo** and **Clear** fix strokes.
- **Compare with the palace.** The sheet lifts and your drawing stays on top in amber. A panel lists the stops in route order: mark each **Right**, **Missing** or **Wrong**.
- **Save score.** The score is right ÷ stops, shown under the walk bar and logged. Due stops are rescheduled as a review: Right counts as Good, Missing or Wrong as Again. Stops that are not due, suspended or skipped stops, and stops with their own NEDF or timeline cards, keep their schedules. **Cancel** changes nothing.

### Why reviews stop

- **Why did you stop?** Closing a walk before its last stop asks one question under the walk bar: Bored, Tired, Interrupted or Done for now. One tap logs the answer, with the stop you reached; the ✕ logs nothing.
- **Energy at the start.** A walk opens with "Energy right now?" from 1 (drained) to 5 (sharp). The answer is kept for 30 minutes, so the walks after it do not ask again, and each rating in those walks records it. Skipping it logs nothing.
- **The queue, day by day.** Once a day the app logs how many stops are in review, never reviewed, due, and more than a day late. Until now only today's schedule was kept, so a growing backlog left no trace.

### Removed

- **The System page is gone.** So are its thinking pipelines, and **Run as pipeline** and **Open System** in the Library. The guides they came from are still in the Library, **Add as node** still puts a document on the canvas, and graphs and routes you made with a pipeline are ordinary nodes and routes, so they stay.
- **Storm sessions are gone.** So are the Storm bar, its summary and records, the phase filter in Insights, and **Wake time** in Settings. Routes a Storm made stay, with their schedules. All reviews now count toward the daily goal, the streak and the Strength tab, including any made during an old Storm.
- **The VS Code extension for Palace DSL files is gone.** The app's own DSL editor and `palace lint` still check them.

## v0.27.1 — 2026-12-01

### Fixes

- **Sync through Google Drive works in the installed app.** v0.27.0 was built without its Google sign-in, so Settings › Sync said "This build has no Google sign-in configured" and could not sync. An account you were already signed in with keeps working after this update.
- **The phone app is on the release page.** Install the `.apk` over the one you have, and your palaces stay. The phone does not update itself, so each new version is a new APK.

## v0.27.0 — 2026-12-01

### Quick add

- **Add a stop by typing it.** In the Routes tab, the active route has a **Cue** and **Answer** row. Type both and press Enter: the answer becomes a new node under everything on the canvas, added as the route's next stop, and the cue is what a review asks. The cursor goes back to the cue, ready for the next one. Drag the nodes to their places whenever you like.
- **On the phone, Notes is now Add.** Pick a route, type a cue and an answer, and **Add stop** puts it on that route. The phone remembers the route for the next card. Leave it on **Inbox** for a note to place later, as before.
- A stop added this way is due straight away and is learned the same day (see below). A stop you place on the canvas is still first asked a day later.

### Learning steps

- **A failed card comes back the same day.** **Again** used to send a card to tomorrow. It now returns in 10 minutes, and once you pass it, it goes back to days. How often a card you knew was failed is counted.
- **A new quick-added card is learned in steps.** It is due at once, then 10 minutes after a **Good**, then a day later. **Again** restarts the steps a minute out, **Hard** repeats the step, **Easy** ends them.
- **Daily limits.** A day's queue takes on 20 stops you have never reviewed and 200 reviews, the ones that have waited longest first; the rest stay for another day, and the Review page and the phone's Recall say how many. A card you are learning today is never held back. Change both numbers in Settings › Review; they are kept per device. On the phone, **Review them anyway** goes past the limit for that visit.
- **Suspend a stop, or skip it today.** **Suspend** parks a stop: it is never due until you resume it, and walks of its route still visit it. **Skip today** takes it out of the queue until tomorrow without a rating. Both are on the Review page's due stops and under the card in the phone's Recall; the Routes tab has a pause button on each stop, which also resumes it, and on the phone a suspended stop has **Resume reviews** in its palace.
- **Leeches are pointed out.** A card failed 8 times after you knew it is marked **leech** in the Routes tab, and the phone's Recall says so on the card: re-encode it or suspend it.
- **Undo a rating.** A mis-tap no longer stands. On the phone, **Undo last rating** appears under the card after each rating. In a desktop walk, press **U** or the undo arrow: the walk returns to that stop with its schedule as it was. The last stop of a walk, which ends it, cannot be undone.
- **On the phone, Recall repeats it for you.** A card on its steps is asked again in the same session, after the rest of the queue, and each rating button shows when it would bring the card back (10m, 1d, 6d).

### Sync through Google Drive

- **Sign in with Google.** Settings › Sync › **Sign in with Google** keeps your palaces and review schedules in step through a hidden app folder in your Google Drive. Sign in with the same account on each device. There is no passphrase to remember, and the app cannot see anything else in your Drive.
- **No unlock on start.** A Google Drive vault is ready as soon as the app opens.
- **A forgotten passphrase is not a dead end.** A locked folder vault now says what to do: disconnect, and your palaces stay on this device, then sign in with Google or start a new vault.
- Setup for builders: the app needs your own Google OAuth client. See `docs/google-drive-sync.md`.

### Android (first build)

- **The app builds for Android.** A debug APK installs on a phone.
- **Phone layout.** The app stays clear of the status and gesture bars. The header is one row that scrolls sideways. The palace list and the side panels slide over the canvas, and a tap beside the palace list closes it. Buttons are finger-sized on touch screens. Settings fit the screen width.
- **Google sign-in on a phone.** After you pick your account, the browser shows a **Back to Memory Palace Lab** button. Phones offer Google Drive sync only, because a phone app cannot open a folder that Dropbox or Syncthing fills.
- Phones skip the self-updater: a new version is a new APK.
- **A light app for the phone.** A phone opens a small app with three tabs: **Palaces** (each palace's picture, to pan and pinch, over its stops and notes, which you can edit), **Add** (a new stop goes onto a route, or a quick note to an **Inbox** palace to place later on the desktop) and **Recall** (every due stop, one card at a time). It loads about a tenth of the full app's code at startup, and the canvas editor only when you open a palace. **Full app** in its header switches to everything; Settings › **Light app** switches back.
- **Recall cards you can read at arm's length.** The cue, the answer and the buttons are larger, and the route and stop being asked are printed large above the cue instead of in small grey text.
- **The phone's Back button goes back a screen.** It returns to the screen you were on before — out of an open palace, or to the previous tab or page — and closes the app only from the first one.
- **Stops count from 0.** The first stop of a route is stop 0 everywhere: the Routes panel, the badges on the canvas, route notices, the Review page and the phone. A walk's **Step 1/10** still counts how far through the walk you are.
- Setup for builders: `npx tauri android build --apk` needs the Android SDK, NDK and JDK 21, with `ANDROID_HOME`, `NDK_HOME` and `JAVA_HOME` set. On Windows, build with the MSVC toolchain.

### New app icon

- **An archway with a lit path.** The app now has its own icon: a cream archway on slate blue, with a glowing path of three stops leading in. It replaces Tauri's placeholder on Linux, Windows, macOS and Android, and on iOS once that build exists. On Android the arch is drawn smaller, so round and squircle launchers don't cut off the pillars. To change it, replace `app-icon.png` and `app-icon-android.png`, then run `npm run icons`.

### Note for sync

- If you sync with a device that is still on v0.26 or older, update it too. An older version does not know about suspending, skipping or learning steps, so once it saves a palace and that sync reaches your other devices, suspended and skipped stops are due again and the lapse counts behind the leech mark start over. The stops and their review dates are kept.

## v0.26.0 — 2026-11-04

### What to fix when reviewing again is not working

- **Suggested next.** Insights › Strength now lists what to do about weak material, beyond reviewing it again, most urgent first. The most urgent suggestion is also a **Fix first** card at the top of the Review page.
- **Re-encode a node that keeps failing.** A node rated Again or Hard on 3 of its last 5 reviews is suggested for a new image. **Re-encode** opens it under a banner. When you have changed it, **Done** starts its reviews again as a new memory, its NEDF and timeline cards included. **Cancel** leaves its schedule alone.
- **Link two nodes you keep mixing up.** A pair you said you mixed up in review, but have not linked, is linked as a confusion in one click. A linked pair whose node has no Distinguisher yet opens that node for you to write one.
- **Fix a route that costs too much to walk.** A route the Strength tab marks unsteady or costly gets one concrete proposal. A route of 8 or more stops is split in two, at a section boundary or before its slowest stop. A shorter route has the stops you last missed moved into a short route of their own, "‹route› · weak spots". **Fix route** shows exactly what will change, and nothing changes until you click **Apply**. Stops keep their schedules, and **Undo** puts them back, keeping any reviews you made since.

### Did it help?

- **Before and after, for each change.** The Strength tab lists every suggestion you acted on. Once 3 reviews follow it, it shows how often you recalled what it touched (Good or Easy) before and after, such as "Re-encoded Closure: 20% → 80% Good or Easy".

### Small fixes

- The **Recall-first** button now tells screen readers whether it is on.

## v0.25.0 — 2026-11-04

### Timeline palaces

- **A palace for dates.** **Generate store › Create timeline** makes a palace where events sit on a time axis by their date, so a 22-year gap is drawn wider than a 7-year one. Events that would overlap, including two on the same date, stack into lanes below each other.
- **Dates as you write them.** A year (`1901`), a month (`1969-07`), a day (`1969-07-20`), a year before the common era (`490 BCE`), or a span such as `1910–1913`, which draws a bar to its end.
- **An image for every date.** Each event gets a node above it named like **1901 · image**. Rename it to your own image for that date.
- **Eras are rooms.** Name a stretch of time, such as *Principia years, 1900–1913*, and it is drawn as a coloured band behind the axis. Its events become a section of the route.
- **Walked in date order.** The timeline's route follows the dates and is in review from the start. Change an event's date in the inspector and it moves, with its stop and its review schedule. A date image still showing its placeholder is renamed to the new date. One you have renamed keeps your name.
- **Nothing of yours is deleted silently.** Removing an event asks before deleting a date image you have named. **Go to 1901** in the toolbar jumps to the nearest event.

### Review a timeline both ways

- **Two cards per event, each on its own schedule.** **Event → date** shows the event and asks when it happened. **Date → event** shows the date and your image for it, and asks what happened.
- **The date stays hidden until you reveal it.** On an Event → date card, the event is the cue, so it shows. Its date image, the date on its stop and the date in the inspector stay hidden until **Reveal**. Next up and the Review page name the stop by its number, so they do not give the date away either.
- **Order drill.** **Order drill** in the timeline panel shows up to five neighbouring events without dates, shuffled, centred on the one you know least well. Put them back in order and check. Events out of place are marked with their dates, and their Event → date cards come due now. Events on the same date count as right in either order.

## v0.24.0 — 2026-10-31

### A palace tree that works like a file explorer

- **Current palace folds away.** In the sidebar, **Current palace** now folds like **Hierarchy editor** and starts folded, so the palace list has room. Click its heading to rename the palace, change its background or move it to the trash.
- **Right-click to create.** Right-click a group, a palace or empty space for **New palace…** or **New group…**, and type the name in place. Enter creates it, and Escape cancels. A name such as `Bible/Gospels` makes nested groups. A group you make stays listed while it is empty, and **Remove group** in its menu takes it away again.
- **Drag to reorganise.** Drag a palace or a whole group onto another group to move it there, or onto empty space to move it to the top level. The group a palace leaves stays listed, as an empty folder would.

### Review by deck

- **Due stops are grouped into decks.** The Review page groups them by palace group, such as Bible › OT › 01 Law. Each deck shows how many stops are due, and **Review deck** starts at its soonest one.
- **Switch a deck off.** A deck that is switched off leaves the review queue, the due badge and the counts, and so do the decks inside it, until you switch it back on. Insights' Strength tab still counts every palace.
- **Choose when a stop comes back.** Set the next review of one stop, or of every stop in a deck, to **Now**, **+1 day**, **+3 days**, **+1 week** or an exact date and time. A stop's NEDF cards move with it.
- **Stops without a label are numbered.** The review queue names them **Stop 3** on their route instead of **Unlabelled stop**. It still never shows the node, which is the answer.

### Fixes

- **Add as node** in the Library no longer opens the canvas zoomed in to 800% on the new node. The node now lands in the middle of the view at your current zoom.

### Note for sync

- Groups you make by hand while they are empty, and decks you switch off, are kept on this device only. Palaces moved into a group sync as before, because the group is part of the palace.

## v0.23.1 — 2026-09-29

### Sync that remembers its folder and says what it is doing

- **The sync folder is remembered across updates.** The connection to your vault folder is now kept in a small file in the app's data folder, next to your palaces, instead of only in the window's own storage, which could lose it. The first time this version starts, it copies an existing connection into that file. If an earlier update already made the app forget the folder, connect to it once more. The passphrase is still never saved.
- **Setting up says what will happen.** The Sync card lists the steps. When you pick a folder, it tells you whether it already holds a vault or is empty. An existing vault asks for its passphrase and offers **Join vault and sync**. An empty folder asks for a new passphrase twice before **Create vault and sync**. A folder that holds other files offers a **Memory Palace Vault** subfolder instead.
- **Sync status in the header.** Once a vault is connected, the header shows **Unlock sync**, **Syncing…**, **N to resolve**, **Sync failed**, or when the last sync ran. Clicking it syncs, or takes you to the passphrase field.
- **Unlocking syncs.** **Unlock and sync** and connecting both run a sync straight away. Nothing syncs in the background.
- **Fixed:** a wrong passphrase on a device that had synced before could show the connected view while sync was still locked.

## v0.23.0 — 2026-09-29

### Recall that stays hidden until you reveal it

- **The whole stop is hidden until you reveal it.** In a Recall-first walk, **Reveal** used to hide only the note in the walk bar, while the node's name stayed on the canvas, in the Routes list and in the cue itself. Now every node on the route you are walking is covered until you reveal it: you stand at the place and say what is stored there. The stop you are asked about is outlined and says **Recall?**, or the question of its NEDF card.
- **Nothing gives it away.** A hidden node's image caption, concept glyph and edges are hidden too, since a link to a neighbour can name it. Its stop reads **Hidden until revealed** in the Routes list, and the inspector does not open it. The cue bar shows the stop's own label, such as "by the door", or asks **What is stored at this stop?** The name appears when you reveal it.
- **What you have revealed stays shown.** A node you revealed earlier in the walk stays visible for the rest of it, and nodes that are not on the route are never hidden. Leaving the walk shows everything again.
- **The review queue no longer names the answer.** The Review page and the **Next up** bar name a due stop by its label, or **Unlabelled stop**, and the NEDF card it asks, such as **· Distinguisher card**, instead of the node's title.

## v0.22.0 — 2026-09-29

### Memory strength

- **A Strength tab in Insights.** Beside Analytics and Difficulty, **Strength** shows what is weak and what to review next. Only daily (Siege) reviews count; Storm reviews and draft routes are left out.
- **Needs attention.** Up to 8 stops, weakest first, each marked Critical, Weak, Stable or Strong. A stop with NEDF cards is as strong as its weakest card, and a stop due for a day or more counts as overdue. Click a stop to start a review at it.
- **Palace health.** Each palace gets a health score, its due, overdue and weak stops, its own trend, and its weakest stop. Click a palace to open it.
- **Trend.** A 7-day chart of recall, and whether it is improving, stagnating or decaying: the last three days you reviewed against the three before them.
- **Route friction.** Routes that are hard to walk are marked **Unstable** or **Cognitively expensive**, with the reasons in plain words, such as "33% of recalls failed" or "slow to recall". Click a route to walk it.

### Confusion pairs

- **Link look-alike nodes.** Two concepts you keep mixing up can be linked as a confusion: **Mark as confusion** when connecting them, or **Confused with…** in a node's Distinguisher. A confusion link is drawn as a dashed amber line. It is not a relationship between the ideas, so Difficulty and graph analysis leave it out.
- **A real discrimination card.** When a node has a confusion link, its Distinguisher card asks **"Which is it: A or B? Say why."**
- **Say why you missed.** After you rate a recall **Again**, the walk moves on as before and a strip asks what happened: **Mixed it up with…** another node, or **Couldn't produce it**. The first time you log a pair, the app offers to link them.
- **Mix-ups come back sooner.** Logging a mix-up makes both nodes' Distinguisher cards due now, so you drill telling them apart while it matters. If a node has no Distinguisher yet, the app says so.
- **Confusion hotspots.** The Strength tab lists the pairs you mix up most. Click one to review its Distinguisher.
- **In the DSL and MCP.** A `<>Neighbour` line under a node declares a confusion link. An empty or self link is error E161, a pair declared twice is warning W162, and an unknown node is warning W163. The MCP edge tools take `kind: "confusion"`, and `node_get` lists a node's `confusedWith`.

### Note for sync

- If you sync with a device that is still on v0.21 or older, update it too. An older version draws confusion links as ordinary arrows and counts them in Difficulty and graph analysis. The link type is kept on the canvas, so the links come back as confusion links once a device on v0.22 opens the palace.

## v0.21.0 — 2026-09-29

### Concept glyphs

- **One symbol per concept.** Give a node a concept glyph, one emoji or character that stands for that concept and nothing else in the palace. Set it in the inspector, under the title. Renaming the node or rewriting its content keeps the glyph.
- **No two concepts share a mark.** A glyph another node in the palace already holds is refused, and the inspector names that node, such as **🔦 is already Attention Framework's concept glyph.**
- **Changing it is deliberate.** Once a node has a glyph, you change it with **Change glyph**, and the inspector reminds you that a new mark reads as a new concept. **Remove** clears it.
- **See it on the canvas.** The glyph sits in a chip above its node. Zoom out far enough that the labels disappear and the glyph fills the node instead, so the palace still reads at a glance.
- **Glyphs from the wiki.** Wiki concept pages carry a glyph. **Add as node** from the Library gives the new node that glyph, unless the palace already uses it; then the node is added without it and the inspector says why.
- **In the DSL and MCP.** Write `@glyph 🔦` under a node in the Palace DSL. An invalid glyph is error E151, and a glyph used twice is warning W152, with the first node keeping it. The MCP node tools read and set `glyph`, and `null` clears it.

### Fixes

- A Library document opened a second time no longer stays stuck on **Loading document**.

### Note for sync

- If you sync with a device that is still on v0.20 or older, update it too. An older version does not know about glyphs, so once it saves a palace and that sync reaches your other devices, the palace's glyphs are gone. The nodes themselves are kept.

## v0.20.0 — 2026-09-28

### Generated loci stores

- **Palaces that lay themselves out.** A store is a palace the app builds for you, whose cells you find by address instead of walking to them. Choose **Generate store** in the sidebar. The app makes the structure and the addresses; every image in it is yours, starting as a placeholder you rename.
- **Four-level block.** Give a theme and get a block: the theme, 5 branches of 5 stickers, and 125 cells addressed **1.1.1** to **5.5.5**, with each sticker's five cells stacked under it and arrows keeping each branch in order. Rename the stickers to your own images and fill the cells; a cell keeps its address whatever you put in it. The block also gets a route in address order, hidden and not in review until you turn it on.
- **Table of support images.** Grow a table from your two-digit number images, one number at a time. **Add number** asks for your image for the number, three images that come to mind one from the next, and three parts of each. The nine parts become cells **47.1** to **47.9**, and each number takes its place on a 10 × 10 grid by its digits. Type a number the table already holds to edit it.
- **Go to address.** In a store, the toolbar has a **Go to address** box: type **2.3.4** in a block, or **47.3** in a table, and the canvas jumps straight to that cell. Spaces or no dots work too, such as **3 2 4** or **473**. The command palette also finds cells by address.
- **Stores look different.** A store has a **Store** badge in the sidebar and is drawn as a dashed square on the atlas map, so it isn't mistaken for a palace you walk. Selecting a store node shows its address in the inspector.
- **Nothing you stored is overwritten without asking.** The store panel shows how many cells you have filled. **Regenerate** on a block puts every node back in its place and redraws any you deleted. Editing a number rewrites its cluster. Either way, if a node holds your material, the app asks first: keep it, or replace it. Undo reverses both.

### Note for sync

- If you sync with a device that is still on v0.19 or older, update it too. An older version does not know about stores, so once it saves a store and that sync reaches your other devices, the store becomes an ordinary palace: its badge, panel and **Go to address** disappear. Its nodes and their content are kept.

## v0.19.0 — 2026-09-28

### Storm sessions

- **Run a Storm.** The daily reviews are the slow, steady part of learning, the Siege. A Storm is the other part: one big push of new material. Start one from the Review page with a target, typed in or picked from presets (100, 200, 400, 700, 1000). The app remembers your last target. The Storm runs in the open palace, on a new route of its own, such as **Storm · 28 Sep**.
- **Follow it on the canvas.** While a Storm runs, a bar above the canvas shows how many new nodes you have encoded against the target, a progress bar, your active time and, after the first minute, your rate per hour. Active time leaves out the time you were away. **Stop** ends the Storm early.
- **Everything you encode goes into the review queue.** Each new node you encode becomes the next stop on the Storm's route. Its first review is due at your wake time after the next night, not 24 hours later, so you sleep on it before it is tested. A node encoded late in the evening, or after midnight, is due that same morning. Set your wake time in **Settings › Review**. It defaults to 07:00.
- **See how it went.** When the Storm reaches its target or you stop it, a summary shows what you encoded against the target, your active time and rate, and when the stops are first due. **Personal best** is marked when you beat every earlier Storm.

### Keeping Storm and daily reviews apart

- **The daily goal and streak count daily reviews only.** A burst of reviews during a Storm no longer meets the goal or keeps a streak by itself. When there were Storm reviews today, the Review page says how many were left out.
- **Retention by phase.** In Insights, the retention chart and heatmap can show **Siege and Storm**, **Siege only** or **Storm only**.
- **Storm records.** A new card in Insights shows the most you have encoded in a Storm, your fastest rate, and your last five Storms.
- **Speed bands leave Storms out.** The Fast / Typical / Slow bands describe your ordinary encoding, so encodes made during a Storm, which is fast on purpose, don't shift them.
- **METER.** A finished Storm is sent to METER as an encoding event, `palace.storm_completed`, counting the nodes encoded.

### Note for sync

- If you sync with a device that is still on v0.18 or older, update it too. An older version does not know Storm events, so it counts Storm reviews toward the daily goal and streak, and it shows no Storm records.

## v0.18.0 — 2026-09-27

### Attribute channels

- **Give a node attributes, one per channel.** A node's inspector has a new **Attributes** section. Each attribute has a name, its values, and one of seven channels: **Spatial** (where is it?), **Sensory** (how does it feel?), **State** (what condition is it in?), **Relation** (what does it connect to?), **Pattern** (what larger structure does it resemble?), **Temporal** (when does it happen?) and **Priority** (how important is it?).
- **Two attributes on one channel are flagged.** If two attributes answer the same question, one of them is on the wrong channel, so the inspector points it out. Several values of one attribute are fine. Using more than four channels on one node gets a gentle note, since a scene is easiest to recall with three or four.
- **Choose how to remember several values.** Once an attribute has more than one value, the inspector asks "Will anything ever ask you for all of them?":
  - **Dissolve** is for when you never need the whole set. **Split into separate nodes** turns each value into its own linked node, and one undo puts it back.
  - **Address** is for when a small, ordered key picks the value, like a row in a table.
  - **Enumerate** is for when you will be asked for the whole set. It keeps a count, and the inspector warns if the values don't add up to it.
- **Attributes in the DSL.** Under a node, `@A spatial where: north tower` writes an attribute, and `@A temporal days [enumerate 3]: Mon | Wed | Fri` gives it a route and a count. Exporting a palace writes them back. Problems show as warnings W123–W127. Applying DSL takes the attributes from the text, so a node written without `@A` lines has its attributes cleared, as with `@image`.
- **Attributes over MCP.** `node_create` and `node_update` take an `attributes` list, and `node_get` returns it. Problems such as two attributes on one channel are returned as `attributeWarnings` rather than refused.

### Count-shape layout

- **Lay a set out by its size.** Select a node with two or more outgoing edges, and the inspector's **Count-shape** section asks whether the set is ordered.
  - **Polygon (unordered)** places the linked nodes on the corners of a shape of their own size: two on an axis, three on a triangle, four on a square, up to a ring of seven. If a member goes missing later, its empty corner shows before you read a single label.
  - **Ladder (ordered)** stacks them top to bottom in their current order.
  - One undo puts the nodes back.
- **Above seven, a ladder.** A set of more than seven only offers the ladder. At that size a polygon can no longer be read at a glance, so an empty corner would not show a missing member.
- **Count-shape over MCP.** A new `node_count_shape` tool does the same for a node, with `shape` set to `polygon` or `ladder`.

### Note for sync

- If you sync with a device that is still on v0.17 or older, update it too. An older version drops attributes when it saves a palace, and the next sync removes them on your other devices as well.

## v0.17.0 — 2026-09-26

### Encode speed

- **See how long each encode takes.** The app now times how long you spend building a node or an edge, counting only active time. Any gap with no input counts for at most a minute, and time with the app hidden doesn't count. Changing an existing node or edge is counted as a re-edit, not a new encode. Nodes made several at a time, for example by applying DSL, are not timed.
- **Speed bands.** Once you have 12 timed node encodes, each node is labelled **Fast**, **Typical** or **Slow** compared with your own encodes over the last 90 days. Until then its time is shown without a band. Bands are worked out across all your palaces.
- **Encode time in Difficulty and the inspector.** The Difficulty table has an **Encode** column, such as "38s · Fast", and the node inspector shows the same badge. It's for information only and doesn't change a node's difficulty.
- **Encode speed in Insights.** A new section shows your median encode time for nodes and for edges over the last four weeks, and weekly charts with first encodes and re-edits as separate lines. The charts can also be shown as a table. Until your encodes span four weeks, the section shows how many days it has so far. Recent events lists each encode with its time, such as "new node - 38s".

### Fixes

- **The header no longer covers its own buttons.** In windows up to 1280px wide, including the desktop app's default size, the buttons on the right of the header could sit on top of the page buttons and tabs, so clicking a tab such as Insights › Difficulty could hit the wrong button. Below 1280px those buttons now move to a second row.

## v0.16.0 — 2026-09-25

### NEDF slots

- **Encode a concept four ways.** A node's inspector has a new **NEDF** section with four slots: **Name-hook** (a sound-alike or image), **Essence** (what it does), **Distinguisher** (a question and why it is this concept and not its neighbour), and **Failure** (a scene where it breaks, and the fix). A small square shows at a glance which slots are filled. A pair slot counts only once both halves are written.
- **Each slot has its own review schedule.** Once a stop's node has slots, each filled slot is a separate card. Failing one slot does not reset the others. The inspector shows when each slot is next due.
- **Walks ask one slot per stop.** A walk asks the most overdue slot at each stop, and the walk bar names the kind of card: Recognition, Recall, Discrimination, or Diagnosis. The node stays covered until you reveal the answer. Nodes without slots are walked as before.
- **NEDF in Insights.** A new section shows how often each slot is recalled and lists encoded concepts that still have no Failure slot. Click one to jump to it on the canvas.
- **NEDF in the DSL.** Under a node, `@N`, `@E`, `@D question => reason` and `@F scenario => correction` lines write the slots, and exporting a palace writes them back. A pair with one half missing gets the new warning W009. Applying DSL takes the slots from the text, so a node written without NEDF lines has its slots cleared, as with `@image`.
- **NEDF over MCP.** `node_create` and `node_update` take a `nedf` field (set a slot to `null` to clear it). `node_get` returns the slots and each slot's schedule, and `route_list` returns slot schedules per stop.

### Note for sync

- If you sync with a device that is still on v0.15 or older, update it too. An older version drops NEDF slots and their schedules when it saves a palace, and the next sync removes them on your other devices as well.

## v0.15.0 — 2026-09-25

### Routes

- **Walk a route backwards.** Each route has a walk direction in its menu in the Routes tab: **Forward**, **Reverse**, or **Alternate each walk**. A reverse walk starts at the last stop, the walk bar says **Reverse**, and the arrows on the canvas point back along the route. Alternate switches direction every time you walk the route.
- **Draft routes.** Turn off **Include in review** in a route's menu while you are still building it. The route shows a **Draft** badge, and its stops are never due. Their review history is kept, so turning review back on picks up where they left off.
- **Route notes.** The open route has a notes field, and other route cards show their notes.
- **Sections for long routes.** On a route with more than 12 stops, the divider button on a stop starts a named section there, such as a room or a floor. Stops are grouped under their section in the Routes tab, and the walk bar shows which section you are in.
- **Route settings in the DSL.** On a route's tag line, `#color:`, `#hidden`, `#direction:` and `#review:off` set the route's color, visibility, walk direction and review, and `:` lines before the first stop are its notes. Exporting a palace writes them. Applying DSL now takes these settings from the text, so a route written without `#hidden` is shown again. A tag with a bad value, such as `#direction:up`, gets the new warning W702. `palace fmt` now formats files that have route tags instead of refusing them.
- **Route settings over MCP.** `route_list` returns each route's color, visibility, walk direction, review setting, notes and sections. `route_update` can change any of these as well as the name.

### Note for sync

- If you sync with a device that is still on v0.14 or older, update it too. An older version drops these new route settings when it saves a palace, and the next sync removes them on your other devices as well.

## v0.14.2 — 2026-09-24

### Updates

- **Release notes in Settings too.** When **Check for updates** in Settings › About finds a newer version, that version's release notes now appear under the **Install and restart** button, so you can see what changed before you install. Links in the notes open in your browser.

## v0.14.1 — 2026-09-24

### Updates

- **See what's new before you update.** When an update is available, the banner at the top of the app now has a **What's new** button. It opens that version's release notes, so you can read what changed before pressing **Install & restart**. Links in the notes open in your browser.
- Release notes on GitHub now list what changed in each version, instead of only linking to the changelog.

## v0.14.0 — 2026-09-24

### Sync between devices

- **Keep palaces in step across computers.** Settings has a new Sync card (desktop app only). Pick a folder that your devices share, such as Dropbox, iCloud Drive, Syncthing, or a USB stick. Set a passphrase, name the device, and press **Sync now**. Each device pushes its changes to the folder and pulls in the others'. No server is involved.
- **Everything in the folder is encrypted.** Palaces and images are unreadable without the passphrase. The folder doesn't even reveal which kind of file each image is. The passphrase is never saved, so you type it once each time you open the app.
- **Images travel too.** Palace backgrounds and node images arrive on the other device intact. An image that is used by several palaces is uploaded once.
- **You decide on conflicts.** If a palace changed on two devices, the sync stops before writing anything and asks, palace by palace: **keep mine**, **take theirs**, or **keep both**. Keep both saves the other version as a separate copy.
- **Deleting a palace syncs.** A palace deleted on one device is removed on the others. If it was edited elsewhere in the meantime, you're asked first.
- **Reclaim space.** A separate button deletes images in the folder that no palace uses any more. To stay safe, it skips images added in the last week and won't run while any file in the folder is unreadable or still downloading.

### Fixes

- Settings sections with multi-word titles, such as "METER bridge", now have an accessible name for screen readers.

## v0.13.0 — 2026-09-23

### Palaces

- **Search and collapse the palace list.** The Palaces panel now has a search box (filters by name, alias, or atlas path) and collapse-all/expand-all buttons for the atlas folder tree, so it stays manageable as the list of palaces grows.

### Fixes

- **A stop's saved view could drift off after a fast zoom.** Zooming in or out and immediately clicking a node to add it as a route stop could save a view that was a step behind — the walk would then return to a view that was slightly off-center or zoomed further out than intended. The saved view is now corrected in the moment after it's captured.

## v0.12.0 — 2026-09-21

### Routes

- **Route metadata shows on the route's card.** Tags written under a route in the DSL, such as `#difficulty:advanced #prereq:Gate of SOLID`, now appear as small chips under the route's name in the Routes tab, on every route that has them, so routes can be compared at a glance. Long values are shortened, with the full text on hover. Edit them in the DSL editor.

### Fixes

- The release workflow's final check can now read the draft release it checks; on v0.11.0 it failed for lack of access although the release was complete.

## v0.11.0 — 2026-09-21

### Route metadata is kept

- **Route tags are saved with the route.** Tags you write under a route header in the DSL editor, such as `#difficulty:advanced #prereq:Gate of SOLID`, used to vanish as soon as the editor lost focus. They are now saved with the route, survive a reload, and are written back into the DSL (on one line under the route header). The MCP server's `route_list` returns them too.
- **`#prereq` names a node, as the docs say.** A prerequisite can be a node's title — spaces included, up to the next `#` tag — its `[id]`, or the id made from its title. Route names still work. Before, only route names were accepted and a value stopped at the first space.
- The DSL editor no longer marks `#key:value` tags such as `#difficulty:advanced` as invalid.

### Fixes

- **Save Checkpoint can be clicked in a narrow window.** With the Learn panel open (as it is for a new palace) the toolbar ran on under the storage status button, which took the clicks meant for Save Checkpoint. Button labels now follow the toolbar's own width and the tools wrap when even the icons don't fit.
- **Dialogs stay on top of the canvas controls.** tldraw's menus, tool bar and style panel showed through the app's dialogs and could be clicked through them; the style panel covered the Close button of the CAST quick reference. The canvas now keeps its controls beneath dialogs.
- Releases are built into a single draft: the release workflow could create two drafts for one version and split the installers between them.

## v0.10.0 — 2026-09-21

### Images as nodes

- **An image you insert is a node.** Paste, drop, or add an image to the canvas and it behaves like any other node: connect it to other nodes, give it a title and a description, tag it, add it to routes, and walk it. It is titled after its file name, and the title shows as a caption under the image.
- Images that were already on a canvas can be turned into nodes from the inspector (**Make it a node**). The palace background stays a background.
- The DSL editor and the MCP server treat image nodes like any other node.

## v0.9.1 — 2026-09-19

### Fixes

- **A copy of a node is a node of its own.** Duplicating or pasting a node on the canvas carried the original's identity, so the palace could not be saved at all: saving stopped with "UNIQUE constraint failed: canvas_objects.id" and every later change stayed unsaved too. Copies now get their own identity as they are made, and a palace that already holds copies is put right the next time it is saved, keeping each copy with its own title and content.
- **The Linux AppImage starts on newer systems again.** On Fedora 44 and other systems with Mesa 26, the AppImage's web page process crashed on start. The AppImage now uses the system's copies of the libraries that Mesa loads (`libwayland-client` and some X11 libraries), not the older copies it bundled.

## v0.9.0 — 2026-09-17

### Route builder

- **Build routes by clicking.** Press **Route**, then click nodes in walk order; each click adds the next stop, and a first route is created if the palace has none.
  - Double-clicking empty canvas adds a new node as the next stop.
  - **Add selected** appends the canvas selection in selection order, left to right, top to bottom, or as the shortest walk.
  - A node already on the route is not added again by accident.
- **Each stop keeps a view.** Zoom and pan before clicking a node, and walks return to that view, like the scenes of a film.
  - The camera button in the Route mode banner turns this off.
  - A stop's view can be saved, replaced, or removed later from the Routes tab.
- **Routes tab** beside the node inspector.
  - It lists every route with its color, stop and due counts, and controls to show/hide, walk, rename, reorder, and delete it.
  - Drag stops (or use the arrow keys) to reorder them, give a stop its own label, and undo a removal.
- **Routes on the canvas:** arrows in each route's color with numbered stops. Hidden routes stay off the canvas, and a walk shows only the walked route.
- **Inspector and walk bar.** The node inspector lists a node's routes and can add it to one. The walk bar picks which route to walk.
- **Route data fixes.**
  - Deleting a node removes its stops, and undo brings them back.
  - The desktop app keeps route order after a reload instead of sorting by name.
  - Applying the DSL keeps the active route and a running walk.
  - A node listed twice in a DSL route gets two stops.
  - The last rating of a walk is recorded with its walk session.

### Library, navigation, and settings

- **One Library** (Start here, Guides, Wiki, Glossary, Reference) with a single search, including a mirror of the ~420-page Neural OS wiki. **Encode this** turns any document into a runnable pipeline.
- **Grouped navigation** (Graph, Review, Insights, System, Library) and one **Settings** page: review goal, AI key, idle tips, atlas level names, backup and restore, updates, and the METER bridge.
- **One definition of "due"** now drives the navigation badge, the Review page, Insights, and the Next-up card.

### Cleaner workspace

- **Secondary controls stay out of the way.**
  - One **Storage and save status** button replaces three status popovers.
  - Navigation group labels expand on hover.
  - The version shows when you hover the title.
  - The content formatting bar appears while you edit a node's content.
- **The formatting buttons work.** Bold, Italic, Underline, and the list buttons now format the selection; before, pressing one dropped the selection.

### Learning tools

- **Difficulty** (Insights → Difficulty) estimates the learner-relative cost of each node and each palace: walls, learning order, and what's left to learn. It adds colored badges on the canvas and lets you override a node's estimate.
- **New System pipeline:** How to Learn a Language (12 loci).

### METER bridge

- **Live mirroring.** The desktop app can copy analytics events into METER's `events.jsonl` as they happen (Settings › METER bridge). It is on only when the app was started with `METER_DATA_DIR`, or when a directory is set in Settings.
- **No duplicates.** `palace meter backfill` writes past events with the same ids as the live bridge, so the two never duplicate each other.

### Palace CLI

- **New `palace` command** (`npm run palace -- <cmd>`, or `bin/palace`).
  - It offers the MCP server's database operations on the command line.
  - It also has `lint`, `fmt`, `hash`, and `cast decode | encode | table` for DSL files.
  - See `docs/cli.md`.

### Fixes

- **Background image.** It can now be adjusted, locked, replaced, and removed. Replacing it no longer stacks a second image, and a new background goes behind the graph.
- **DSL editor.** Documents that create nodes apply again.
- **`?path` queries** find multi-word node titles. The new warning W805 flags an ambiguous path; quote the titles to choose.
- **MCP imports.** Palaces imported through MCP now record a `palace_created` event.
- **Import notes.** The placeholders read as examples instead of looking like pasted data.
- **Dropdowns on macOS.** Their text is readable in the macOS app (WebKit).
- **DSL docs.** The Palace DSL reference now describes edge tokens and alias forms the way the parser reads them.

### Database

- **New columns.** On first start, the desktop app adds three database columns: `routes.sort_index`, `routes.settings_json`, and `loci.settings_json`. The MCP server adds them when it opens an older database, and older app versions ignore them.

## v0.8.0 — 2026-06-11

### Self-update

- The desktop app now updates itself: it checks GitHub releases on startup and offers a one-click **Install & restart** when a newer version is published. Updates are cryptographically signed and verified (tauri-plugin-updater).
- This is the first updater-enabled build — installs of v0.8.0 and newer update in-app automatically; v0.7.0 and older need one final manual install.

### Small improvements

- The app version is shown in the header and the Help Center.
- Release/signing flow documented in `docs/releasing.md`.

## v0.7.0 — 2026-06-11

### MCP support (Model Context Protocol)

- **New `memory-palace` MCP server** (`mcp-server/`, run with `npm run mcp`): Claude and other MCP clients can now read, build, and analyze palaces directly.
  - 31 tools: palace/node/edge/route/locus CRUD, `palace_apply_dsl` / `palace_import_dsl`, `graph_analyze` / `graph_crux` / `graph_motifs`, `review_queue`, `analytics_list`, DSL/JSON export.
  - Resources: any palace as DSL (`palace://{id}/dsl`), the DSL spec, and all theSystem memory-science docs.
  - Prompts: `nine-dive-drill`, `comprehension-protocol`, `encoding-assistant`.
  - Writes go through the same canvas-snapshot semantics as the app itself (the row tables are re-derived from the tldraw blob), inside a single SQLite transaction.
- **Live refresh**: the running app watches for external MCP edits and reloads the open palace in place; a conflict banner protects unsaved work. A manual **Refresh** toolbar button uses the same path.
- Project-scoped `.mcp.json` registers both the domain server and the dev-only Tauri debug bridge. Docs in `docs/mcp.md`.

### App improvements

- Node content links are clickable (**Ctrl+click**) and open externally — including `obsidian://` links back to source notes.
- Persistence failures (save/open/create/reload) now show an error banner instead of failing silently; a failed save no longer pretends to be saved.
- Node content HTML is sanitized (DOMPurify) and the webview runs under a Content Security Policy.
- Route deletion asks for confirmation; browser/web mode warns that storage is temporary; the Review tab shows a due-loci badge.
- DSL apply failures surface as diagnostics in the DSL pane.
- AI encoding suggestions use the current Claude model (`claude-sonnet-4-6`).

### Build

- Dev builds link on the windows-gnu toolchain again: the app lib builds as `rlib` only, and the debug bridge plugin is behind an opt-in `mcp-bridge` cargo feature (requires MSVC).
- Dependency security fixes (`npm audit` clean).

## v0.6.0 and earlier

See the [release notes on GitHub](https://github.com/DavidTbilisi/memory-palace-lab/releases).
