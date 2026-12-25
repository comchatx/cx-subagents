---
name: cx-subagents
description: "How cx Helpers runs helpers: the five helper tools, the one conversation each helper keeps, how a scheduled task names a helper, and where each helper and each stretch of its work is kept on the Helpers tab of the seller's board (`/tenant/board/<person>/helpers/`), with its instructions and its cards."
---

## Handing work to a helper

- A helper is a pi session of its own beside cx's, with a name, a face, a folder and one conversation it keeps, for the person whose cx made it.
- `helper_start` hands a helper a piece of work, which it does in the background. A name no helper has makes a new helper, which starts knowing the task alone. The first line of `task` names the work on the seller's card and in the chat, and `title` is a new helper's name as the seller reads it. Work for a helper at work goes into its conversation at once. The helper reads it after its current step and settles what comes first.
- A run is one stretch of a helper's work, from its start to its rest, on one card. Its end comes back to cx, and so does a question it asks. The end of a stretch that was given a second piece of work brings all the helper said from then on.
- The tools take a helper by its name, or by the name on its card where one helper alone has that and no other goes by it for the tools, and mean its latest run; no helper is named `cx`. `helper_message` gives a helper cx's words: the answer to its question, words it reads after its current step while it works, or lets a paused one go on. Once its last job is over, they start a new one in the same conversation, with their first line as its title.
- `helper_pause` pauses a helper, which keeps what it did and what waits for it, and takes no new work until it goes on or is stopped. `helper_stop` stops what it is on for good, with every piece of work in it, and the helper takes new work. A command a helper runs in the background keeps it at work until the command ends; a pause or a stop ends the command, unfinished.
- `helper_status` lists the helpers here, each with what it is doing and what it did last, in the 帮手 tab's own words.
- A scheduled task whose first line is `helper: <name>`, the name in letters, digits, `.`, `_` and `-`, goes to that helper at each due time and is not a turn of cx's. The rest of the task's words are the work. A due time that finds the task's last run still open, or its helper paused, starts nothing; the next one does.
- A helper whose plugin is removed or switched off takes no work and is not listed, and cx is told which plugin and why.

## Where a run stands

The 帮手 tab says it in these words, and so does `helper_status`:

| The tab says | The run |
|---|---|
| 正在处理 | is at work |
| 等待 cx 回答 | asked cx a question and waits for the answer |
| 已暂停 | was paused, and goes on with `helper_message` |
| 已完成 | ended with what it made |
| 已停止 | was stopped, and does not go on; words to the helper start a new job |
| 失败 | ended on an error |
| 已中断 | was at work when cx 的电脑 switched off |

## A helper's own file

- Each helper has one file on the 帮手 tab, `agent-<name>.md`, `<name>` being the helper's name.
- This package writes its head: `kind: "agent"`, `agent`, `title` (the name the card shows, in one or both languages), `face`, `since`, `plugin` where a plugin brought the helper, and `by: "seller"` where the seller added it. `model` (`provider/id`) and `thinking` stand there where the helper is not to go with cx's own.
- Under the head are the seller's 指令 for the helper, which it keeps itself: from the seller's words, as cx hands them on or the add card does, it writes what holds for later, and goes by it in every piece of work. They hold no leave, no condition and no step the seller did not give. A helper made for a job done once needs none.
- A helper the seller adds on the tab starts at once on the words they typed as its 指令.

## A run's card

- Each run is a card on the 帮手 tab, `<start>-<helper>-subagent-<run>.md`.
- Its head holds, one JSON value a line:
  - `kind: "helper"`, `title`, `face`, `state` and `at`;
  - where known: `ended`, `took`, `ran`, `since`, `run`, `dir`, `files`, `reads`, `steps`, `startedBy` and `pieces`, the first line of each piece of work where there are two or more.
- `files` lists what the run wrote and `reads` what it read, each once, as paths from `/tenant`. So is a path a helper names in its answer: its own folder is `/tenant/helpers/<person>/<start>/`, beside the board's folder and not in it.
- The package rewrites the card as the run goes, so an edit cx makes to it is replaced at the next one.
- A seller's press on the card is a `press:` line in its head (`pause`, `resume`, `stop` or `remove`), which the package carries out.

## Where it shows

- The 看板's 帮手 / Helpers tab draws these files where the 看板 is installed. Without the 看板 the files are written the same, where the seller's 看板 folder exists.
- Another plugin's page that names this one may place a helper's card by the part `cx-subagents-helper-card`.

## A plugin's own helper

- A plugin ships a helper by listing a folder of agent files under `"pi-subagents": { "agents": ["./agents"] }` in its `package.json`. The helper's name is the agent file's `name`, and the words under its head are added to the helper's instructions.
