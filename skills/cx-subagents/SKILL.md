---
name: cx-subagents
description: "How cx Helpers runs helpers: the five helper tools, one job at a time for each helper, how a scheduled task names a helper, and where each helper and each of its runs is kept on the 帮手 tab of the seller's 看板 (`/tenant/board/<person>/helpers/`) - its 指令, its run cards and the copies of its tasks."
---

## Handing work to a helper

- `helper_start` hands a helper a piece of work, which it does in the background. Its end comes back to cx, and so does a question it asks.
- The first line of a helper's task is its name on the seller's card and in the chat. The work itself follows on the next lines.
- `helper_message` gives a run cx's words: the answer to its question, words it takes in at its next step while it works, or, once it has paused or ended, the same run going on with them on its card.
- `helper_pause` pauses a run, which keeps what it did; `helper_stop` stops it for good. `helper_status` says where runs stand, in the 帮手 tab's own words.
- A scheduled task whose first line is `helper: <name>`, the name in letters, digits, `.`, `_` and `-`, runs in that helper at each due time, as the helper's job and not as a turn of cx's. The rest of the task's words are the job, and the task's name is the job's name.
- A helper does one job at a time. A job for a helper that is on another one is 排队中 and starts when that one ends, whoever asked for it.
- A helper whose plugin is removed or switched off is not started, and cx is told which plugin and why.

## Where a run stands

The 帮手 tab says it in these words, and so does `helper_status`:

| The tab says | The run |
|---|---|
| 排队中 | waits for its helper to end the job it is on |
| 正在处理 | is at work |
| 等待 cx 回答 | asked cx a question and waits for the answer |
| 已暂停 | was paused, and goes on with `helper_message` |
| 已完成 | ended with what it made |
| 已停止 | was stopped, and does not go on |
| 出错，已停止 | ended on an error |
| cx 的电脑关机，已中断 | was at work when cx 的电脑 switched off |

## A helper's own file

- Each helper has one file on the 帮手 tab, `agent-<name>.md`, `<name>` being the helper's name.
- This package writes its head: `kind: "agent"`, `agent`, `title` (the name the card shows, in one or both languages), `face` and `since`.
- Under the head are the seller's 指令 for the helper, one rule a line. cx may write them there.
- Nothing passes the 指令 to a run: a run gets the task it is given.

## A run's card

- Each run is a card on the 帮手 tab, `<start>-<helper>-subagent-<run>.md`.
- Its head holds, one JSON value a line:
  - `kind: "helper"`, `title`, `face`, `state` and `at`;
  - where known: `ended`, `took`, `ran`, `since`, `run`, `dir`, `files`, `reads`, `steps` and `startedBy`.
- `files` lists what the run wrote and `reads` what it read, each once.
- The package rewrites the card as the run goes, so an edit cx makes to it is replaced at the next one.
- A seller's press on the card is a `press:` line in its head (`pause`, `resume`, `stop` or `remove`), which the package carries out.

## Copies of a helper's tasks

- The 帮手 tab holds a copy of each scheduled task whose first line names a helper, beside that helper's cards.
- Each copy is rewritten from the task's own card on the 后台任务 tab whenever it changes. A task changes through the scheduler's tools.

## Where it shows

- The 看板's 帮手 / Helpers tab draws these files where the 看板 is installed. Without the 看板 the files are written the same, where the seller's 看板 folder exists.
- Another plugin's page that names this one may place a helper's card by the part `cx-subagents-helper-card`.

## A plugin's own helper

- A plugin ships a helper by listing a folder of agent files under `"pi-subagents": { "agents": ["./agents"] }` in its `package.json`. The helper's name is the agent file's `name`, and the words under its head are added to the helper's instructions.
