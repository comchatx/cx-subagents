---
name: cx-subagents
description: "What cx Helpers adds to pi-subagents' helpers: how a scheduled task names a helper, one job at a time for each helper, and where each helper and each of its runs is kept on the seller's board (`/tenant/board/<person>/helpers/`) - its instructions, its run cards and the copies of its tasks."
---

## Handing work to a helper

- pi-subagents starts a helper and runs it in the background. Its result comes back to cx when it ends.
- The first line of a helper's task is its name on the seller's card and in the chat. The work itself follows on the next lines.
- A scheduled task whose prompt's first line is `helper: <name>`, the name in letters, digits, `.`, `_` and `-`, runs in that helper at each due time, as the helper's job and not as a turn of cx's. The rest of the prompt is the task, and the task's name is the job's name.
- A helper does one job at a time. While it works, a call that starts it again is refused with words that say so. A scheduled job for it waits in line and starts when the job before it ends.
- A scheduled job whose helper came with a plugin that is removed or switched off is not started, and cx is told which plugin and why.

## A helper's own file

- Each helper has one file, `/tenant/board/<person>/helpers/agent-<name>.md`, `<name>` being the name pi-subagents knows it by.
- This package writes its head: `kind: "agent"`, `agent`, `title` (the name the card shows, in one or both languages), `face` and `since`.
- Under the head are the seller's instructions for the helper (指令), one rule a line. cx may write them there.
- Nothing passes those instructions to a run: a run gets the task it is given.

## A run's record

- Each run is a card, `/tenant/board/<person>/helpers/<start>-<helper>-subagent-<run>.md`.
- Its head holds, one JSON value a line:
  - `kind: "helper"`, `title`, `face`, `state` and `at`;
  - where known: `ended`, `took`, `ran`, `since`, `run`, `dir`, `files`, `reads`, `steps` and `startedBy`.
- `state` is one of `working`, `waiting` (for cx's answer), `paused`, `done`, `failed`, `timeout`, `stopped`, or `off` (cx's computer stopped under the run).
- `files` lists what the run wrote and `reads` what it read, each once.
- The package rewrites the card from pi-subagents' events as the run goes, so an edit cx makes to it is replaced at the next one.
- A seller's press on the card is a `press:` line in its head (`pause`, `resume`, `stop` or `remove`), which the package carries out.

## Copies of a helper's tasks

- `/tenant/board/<person>/helpers/task-<id>.md` is a copy of a scheduled task's own card, for each task whose first line names a helper.
- Each copy is rewritten from that card whenever it changes. A task changes through the scheduler's tools.

## Where it shows

- The board's 帮手 / Helpers tab draws these files where the board is installed.
- Without the board the files are written the same, where the seller's board folder exists.
- Another plugin's page that names this one may place a helper's card by the part `cx-subagents-helper-card`.

## A plugin's own helper

- A plugin ships a helper by listing a folder of agent files under `"pi-subagents": { "agents": ["./agents"] }` in its `package.json`.
- The helper's name is the agent file's `name`.
