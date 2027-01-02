# Developing cx-subagents

Install it in your own pi with `pi install npm:@comchatx/cx-subagents`. What the code or a test says is not repeated here: this page holds why, what other packages rely on, and what is known and left as it is.

## The parts

- **For cx:** `extensions/board-cards.ts` writes the cards, `extensions/helpers.ts` holds the tools, the messages cx is told and the bus. **For a helper alone:** `in-helper.ts`, loaded by the runner, and `steps.ts` and `own-folder.ts`, named in `agents/helper.md`. The runner marks a helper's process `PI_SUBAGENT_CHILD=1`; in it the two for cx return at once.
- **The runner,** `helper-runner.mjs`, is a detached process in a group of its own, so it outlives a reload of cx's pi and the steward's stop of cx's process group. It and what it shares with the extensions are plain JavaScript, because Node strips no types from a file under `node_modules`.
- **A file Node keeps is named by what it holds.** After an update pi reads `.ts` files anew, but an `.mjs` once loaded stays in memory under its name until pi ends. So the shared file is `helper-line-<hash>.mjs`, taken through `helper-line.ts` alone; a change to it is a new name, which `test/update.test.ts` gives.
- **The page,** `page/helpers.html`, holds no code but the call that draws it. The board puts this package's part, `helper-card.js`, and cx-schedule's into its head, as into the page of a package that names this one; `test/package.test.ts` is red where the page holds a copy of either.

## Why it is so

- **`helper_start.cwd` changes where the helper's pi works, not where its records live.** Name an existing folder, absolute or relative to cx. The child inherits cx's OS permissions (the seller's user in the box); no folder or worktree is created. A new helper defaults to cx's folder. Later assignments keep its folder, even after it rests, because pi looks up the session by folder and id. Name another helper for another folder. The folder supplies its own `.pi` plugins, skills and settings; ancestor `AGENTS.md` files still apply. Sessions, cards, questions and results stay with cx. Peer review paths still resolve against the supervisor workspace, not the helper's working folder.

- **One helper, one conversation.** Whoever asks, the work goes to the helper: it starts a run where the helper rests, and goes into the run where it is at work. A run is one stretch, from start to rest.
- **A piece of work is one file that only moves by a rename,** so of two that try, one does. The helper's conversation is the one record of what pi read (`giveBack`).
- **cx reads a helper's name, never a run's id,** and beside it the name on the helper's card (`called`), since the seller knows it by no other.
- **When cx hands work to a helper is cx's own judgement.** The guidelines say what helpers are, not when to use one.
- **A helper keeps its own 指令 tidy because it is asked, once, where the words come in** (`tidy`): with the words typed on the page's card, with the first work of a helper cx makes, and with what cx hands on after the seller quoted a 指令. Left to itself no helper did it, in 24 runs on two models; asked, it did in 12 of 15.
- **`press: "start"`** in a helper's file is how the page hands over the words of a helper the seller added. They are given first and the line taken out after: a computer that goes off between the two gives them twice, rather than never.
- **`plugin` in a helper's file** is what tells, once a plugin's files are gone, its helper from one cx made: a removed plugin's helper takes no work and is not listed (`goneOf`). A file from before the mark, whose plugin is gone too, reads as one cx made.
- **The faces are numbered in two places,** the page's `nextFace` and `board-cards.ts`'s, since each makes helpers. One test holds the two together.
- **A new run shows none of the last one's steps.** rpiv-todo keeps one list with the conversation, so `oldSteps` leaves out what stood there before the run's first list. `steps.ts` registers `todo` only where no other extension gave one, because pi refuses to start with one tool twice and a seller may have rpiv-todo too.
- **Told means read.** What waits behind cx's work is in pi's memory alone, and pi's `clear_queue` empties it at a Stop and names nothing. So a marker is made in the run's folder only at pi's `message_end`; what cx has not read when it rests is handed over once more, after a Stop for the seller's next message; and the rest at the next session's start.
- **The time opens every piece, and a sentence says that files may have changed** (`givenAt`, `NOW`): a helper has no clock, and its conversation shows a file as it was when read.
- **What 0.20.x and 0.21.0 left unfinished** is ended by `from-020.ts`, whose head says when it goes. `take-in.ts` moves the folders of the name before 0.14.0, 帮手, at each session start.

## What other packages rely on

- **A plugin's helper.** `"pi-subagents": { "agents": ["./agents"] }` in its `package.json`; the helper is the agent file's `name`. It says the name a seller reads in its own `session_start`, not as it loads, since pi's bus keeps nothing for a late listener: `pi.events.emit("cx-subagents:helper-name:v1", { agent, title: { zh, en } })`.
- **A job for a helper.** `cx-subagents:run:v1`, `{ version: 1, agent, task, key, name? }`, or cx-schedule's `cx-schedule:due:v1` with a prompt whose first line is `helper: <agent>`. The request comes back with `taken` set where this package is on; else the sender gives the work to cx. A task has one occurrence at a time, and a paused helper's is dropped without a word and not made up later.
- **Whose a conversation is.** `pi.events.emit("cx-sources:whose-conversation:v1", { id, is })`: where `id` is the session of one of this person's helpers, `is({ agent, title, face })` is called before `emit` returns; else nothing answers.
- **How a job stands, and a helper's facts,** go out on `cx-subagents:run:v1:state` (`agent`) and `cx-schedule:run:v1:state` (`by`). A state is `running`, an end or `not-started`, `off` said as `failed`. Facts carry no key: `helper: { title: { zh, en }, face, paused? }`, at each session start and when one changes.
- **The card on another package's page.** `comchatx.parts` hands out `<cx-subagents-helper-card agent="buy-box">`, for a package that names this one in `comchatx.builds`. The page:
  - names cx-schedule too, where the card is to show the helper's tasks and commands, and declares the commands `cron` and `cx-background`, and `cx-subagents` where its helper is not a plugin's own and so can be removed;
  - restyles no `.hc-*` or `.tk-*` class;
  - uses no id `said` or `whole-name`, and none that begins `helper-`, `rules-`, `list-`, `reads-`, `files-`, `view-`, `part-`, `whole-`, `tasks-`, `commands-` or `schedule-`.
- **Tasks and commands on a card** are cx-schedule's own parts, `<cx-schedule-tasks>` and `<cx-schedule-commands>`, placed where the page reaches the tab `background-tasks`. They need cx-schedule 0.15.0: an earlier one draws a paused helper's next run, and commands that have ended.
- **The steward** counts helpers by the widget `subagent-async`, in the shape pi-subagents gave it. A helper is `queued` there while its question waits for the seller's next message, cx having come to rest without an answer.
- **cx's card at a face** is the board's `cxBoard.modelCard`, which answers `{ model?, thinking? }`. An answer lets one write to another tab through, which the page uses for the helper's file.

## Known, and left so

**Work**

- A helper is stopped at a reload only where the seller's list held this package as the session started and holds it no more; one still at work ten seconds later is no longer counted, its task's row says stopped, and it may work on to its end.
- A `/command` sent to a helper at work is refused by pi, and the run ends `failed`.
- An answer of cx's that lands as a pause does may not reach the helper, which reads that its question was withdrawn.
- A pause or a stop pressed between a run's claim and its runner's first write is lost; the seller presses again.
- Nothing stops a tool that never returns, and cx is not told, so the computer stays on, and billed, until it ends or the run is stopped. The card shows the work and its time.
- The note that a job could not start has no run and so no marker: in line as the computer goes off, it is lost.
- A reload of pi between a Stop and the next message tells an end twice.
- A helper started with `fork: true`, and one a plugin brings, is told no folder of its own.
- Where two places bring one helper name, the later wins: the user's packages, the project's, the agent folder's `agents/`, the project's `.pi/agents/`.
- Where pi-subagents is on beside this package, both offer helpers and share the steward's widget.

**Cards**

- The board hands a page at most 2,000 of a tab's files, by name, and nothing folds old cards: a helper that runs hourly gets there in about 83 days, and then its newest runs are not drawn.
- A paused run older than its helper's eight newest is drawn as past work until its list is read down to it.
- A card lists what the tools `write`, `edit`, `read` and `fetch_content` touched, not what a command wrote or fetched, nor bought data. Files and references share 24 KiB, steps have 6 KiB; later ones are left off.
- Two writes of one card at one moment, a rename and a press, or either and the package's own, can lose the earlier one; the next look draws the file.
- A new helper's name is the page's clock in milliseconds: two pages that add one in the same millisecond, or a clock set back, can give a name already used.
- A helper's steps are in the language the model writes them in; no prompt asks for another (ruled 2026-12-02).
- With several people's boards on a computer and nobody named, no card is written.
- 「已交给 cx」 stays after the seller takes the message back from the chat (ruled 2026-12-14).
- `.pi/cx-helpers/runs/` is never cleared.

## Tests

`npm test` runs on the pi pinned for development. No test calls a model: those that start pi run a scripted one on loopback. The `*.chrome.test.ts` files need Google Chrome (`CHROME_PATH`) and are skipped without it; Playwright's Chromium does not do.

## Release

`.github/workflows/release.yml` publishes each version on a `v<version>` tag.
