# Changelog

## 0.28.0

- cx is no longer told when one of a helper's tools has been open for thirty minutes. The helper's card still shows the work and its time, and Stop still stops it.
- This package no longer shortens a helper's conversation once it is past 100,000 tokens. Where billion-context is installed, it asks the helper to shorten it. Without it, pi's own setting decides.

## 0.27.0

- The helpers' page no longer carries its own copy of the card and of cx-schedule's task row: the board hands it both. It looks as before and is about 30 % lighter.
- A helper has one way to ask cx: a question it needs answered to go on. The structured interview and the note of progress are gone.
- A run's record no longer keeps the whole result of each tool a second time. It stands in the helper's own conversation.

## 0.26.0

- cx is now told that more words to a helper whose last job is over are a new piece of work, and that their first line names it, as with a helper's first job. That line is the job's title on the card and in the work log.
- A helper's card shown on another plugin's page reads that helper's own file alone, no longer every helper's.
- A helper's card on another plugin's page no longer puts a sentence of its own over the scheduled tasks. What stands there now comes from cx-schedule, here 0.17.0.
- The record files of a helper's run that is over go 30 days after its end. A paused run, one cut by the computer's stop and each helper's latest stay whole. Reports stay.

## 0.25.0

- What cx asks of a helper whose last job is over is a new job, with its own title, its own time and its own line in the work log. The helper keeps its conversation. A helper you paused goes on with the same job, as before.

## 0.24.1

- The box that opens on a helper's card no longer says "Message the helper" in it. A screen reader still reads its name.
- Tells another plugin that asks whose a conversation is, so that a list of what was changed can name the helper.
- Work that has ended is read once a minute, no longer every second, so a computer with a long past of helpers' work has less to do at rest.

## 0.24.0

- cx reads that a helper you just added is still at its Instructions and has been given no other work, so it does not take that for the work you ask for next.
- cx knows a helper by the name on its card. Its inner name stands only where cx needs it to call the helper.
- References leave out the board's own files. “Sent to cx” leaves a card once its helper's work has ended.
- Press a helper's face to choose its model and thinking level. Without a choice it uses the same as cx. This needs a board that lends cx's card; on an older one the face stays a picture.
- A helper without a model of its own goes on with the model cx has that day, also after a pause or an end. Until now it kept the one of its first start.
- Continue can be pressed once the pause has taken hold. Until now a press right after Pause could be lost.
- A helper you add with its first Instructions, and that cannot start, is told to cx. Until now nobody heard of it.
- A helper whose chosen model is no longer offered is not started. cx is told which models are offered now, moves the helper to one of the same series that is still offered and says so.
- Removing cx Helpers, or switching it off, asks the helpers at work to stop and waits up to ten seconds for them. One that takes longer may still finish. Until now they all worked on, and cx's computer stayed on. An update stops nothing.
- cx reads that you let a paused helper go on, and which helpers you added yourself.
- A press on Continue is taken once. Now and then the helper was told twice to go on.
- A helper whose question cx left unanswered is counted as waiting, no longer as working.
- A helper's word on how its work goes no longer wakes cx: cx reads it at its next turn. Its end, a failure and a question wake cx as before.
- With cx's computer off the page no longer asks for its cards every three seconds; it reads them again once the computer comes on.

## 0.23.0

- The Helpers page is new. You can add a helper yourself, with a name and, if you like, Instructions: it starts at once on what you write. What a helper is doing stands first on its card, then the tasks it runs, its Instructions and its past work. References, files and past work each open by themselves. A wide board shows the cards in two or three columns.
- Message, Pause and Stop stand beside a helper's name and act on the whole helper. Stop asks no question, since the helper takes new words after it. A helper you or cx added can be removed from ⋮, after one question.
- A helper tidies the words you give it for its Instructions: what is for later work stays, and what was for now is done.
- A helper's scheduled tasks and the commands it left running are drawn by cx-schedule itself, so they follow it at once. While a helper is paused its tasks show no next run. This needs cx-schedule 0.15.0.
- A new stretch of work starts with no steps of the last one on its card.
- cx is told of a helper by the name on its card.
- A scheduled task whose helper could not be started, for whatever reason, says so on its row, and cx is told why. Until now some failures were silent.
- What a helper found reaches the chat also when something of its own ends after its answer. Until now a command it had left running could wake it once more, and its having nothing to add took the answer back.
- A helper whose program dies as it is given work is written down as failed. Until now it could read as at work until something else looked.
- Work cut by a stop of cx's computer reads 已中断 / Interrupted.

## 0.22.4

- What a helper returned or asked while cx was at work reaches cx also when the seller presses Stop, takes back a waiting message or switches the computer off meanwhile. Until now it was lost, and a helper that had asked went on waiting for an answer to a question cx never read. After a Stop cx stays at rest and reads it with the seller's next message. A question nobody had answered when the computer went off comes with the word that the work was cut, as one that no longer waits.

## 0.22.3

- A scheduled task goes on at its next time after its helper's program was killed at work, and cx is told that the work was cut. Until now every time was passed over until the computer or pi started again, and nothing said so.
- On a computer several people share, what a stop of the computer cut goes on for the person whose it is and for nobody else. Until now it went on with the first of them whose cx started, on that person's board.
- A helper given work at the moment its last work ends keeps its hold: before, very rarely, a further piece could start a second run beside the first.
- A scheduled task that asks for an answer every time gets one every time. A check that finds nothing new still ends in silence.

## 0.22.2

- A helper is told that the seller reads its answer too and knows a file by its title, with the path given once for cx, and that what it wants to know of the seller reaches them through cx.

## 0.22.1

- A helper starts after an update while the computer stays on. After the update to 0.22.0, none did until the computer was restarted, and a scheduled task that came due was written down as done.

## 0.22.0

- A helper is one lasting conversation for the person whose cx made it. New work goes into it, at once where the helper is at work, and pi hands it over after the step it is in; nothing waits in a line. A scheduled task that comes due goes in the same way.
- A helper given more work while it works shows each piece's name on its card, in its list and in the piece's own view.
- cx makes a helper by handing work to a name no helper has. There is no general helper on a new computer; one that is there stays as any other helper.
- A helper stays at work while a command it started in the background runs, and the command's end goes into its conversation.
- With each new piece of work, a helper is told that files it read before may have changed, so what the seller changes in their Instructions holds from then on.
- A helper's conversation is made short by pi's own compaction when a stretch of work has ended and it is longer than 100,000 tokens.
- cx names a helper, not a run: its tools take the helper's name, and what it reads bears no run's id. `helper_status` lists every helper, and cx is told the names at each session's start.
- A pause keeps every piece of work that waited, and cx's words after it go to the question that is open.
- Due scheduled work that ends with nothing to say gives cx no turn.
- What you write in a helper's Instructions reaches every helper, not the Buy Box one alone. For a helper that is to go on working, cx writes there what you asked for and the limits you set.
- When a plugin is gone, its helper takes no more scheduled work, and cx no longer lists it.
- The scheduled tasks on a helper's card are drawn as cx-schedule 0.14.0 draws them: a run you stopped reads 已停止 / Stopped, no longer 失败 / Failed.
- A helper whose answer ran out before it was finished is said to have failed, no longer to be done.
- A task that comes due while its helper is paused leaves nothing on its row.
- A message you send from a helper's card tells cx which helper it is. A scheduled task's piece of work is listed by the task's own name.
- A helper can be removed by a command, `/cx-subagents remove <name>`, with its scheduled tasks and cards.
- A job an earlier version left waiting or paused is stopped by the update, and cx tells you once; ask again for what you still want. Finished jobs stay, and scheduled tasks go on at their next time.
- The skill's description is in English throughout, so the Plugins page draws it.

## 0.21.0

- Installing cx Helpers installs the board with it: `@comchatx/cx-board` is a required build. A helper on a computer that has no board goes on working as before.
- A half answer from an attempt that failed is no longer handed to cx as what the helper returned, where pi's next attempt fails or says nothing.
- A helper no longer shows 失败 / Failed because the model's service was busy for a moment. A job ends when pi has settled, so pi's own next attempt decides it; before, the first failed answer ended the job. A compaction pi makes to go on with a job no longer ends it either.

## 0.20.3

- When cx's pi next starts after a stop of the computer cut a run, cx is told, once, as it is told a run's end: 「Helper run … ended: cx 的电脑关机，已中断.」, the words `helper_status` gives. Before, nothing told cx, and it could say the run was still at work.

## 0.20.2

- A failed run says 失败 / Failed, as the task row says a failed run, on its card and in the helpers' finished list, and to cx (`helper_status` and the end it is told). Before, it said 出错，已停止 / Stopped by an error.

## 0.20.1

- A helper starts again on a computer where the seller installed rpiv-todo, as every base install does. Before, pi refused to start the helper, its `todo` tool given twice: by the seller's copy and by the one this package loads in a helper. Now this package's copy adds `todo` only where no other gives one, and the seller's copy keeps the helper's steps otherwise.

## 0.20.0

- Helpers run in this package's own runner, not pi-subagents'. A helper's job is a detached process that runs pi in RPC mode on the run's own session, in cx's folder under `.pi/cx-helpers/runs/`, so it outlives a reload of cx's pi and a stop of cx's turn. A helper loads every extension, skill and MCP server the seller has, as cx does.
- cx has five tools: `helper_start`, `helper_message`, `helper_pause`, `helper_stop` and `helper_status`. A helper asks cx with `contact_supervisor`, and cx answers with `helper_message`. pi-subagents' `subagent` tool is no longer this package's.
- A helper takes one job at a time, whoever asks: a job for a helper at work is 排队中 and starts when that job ends. Before, cx's call for a busy helper was refused.
- Words to a run that ended or paused go on with the same run, on the same card.
- A run that a stop of cx's computer cut is marked off when cx's pi next starts, so its helper takes its next job, a scheduled job on its key starts, and words to it go on from its session.
- A run's end, a helper's question and a tool open thirty minutes are each told to cx once, with the run's state in the 帮手 tab's words.
- A plugin's helpers are still listed under `"pi-subagents": { "agents": [...] }`; no plugin changes. `comchatx.builds` no longer names pi-subagents, and `comchatx.env` no longer sets its folder.
- Parallel and chain calls, a run's time limit and continuing an old pi-subagents run are gone.

## 0.19.0

- The helper's card is handed out as a part, `cx-subagents-helper-card` in `comchatx.parts`: the page of a plugin that names cx Helpers places the element, and the board puts the card's module in that page. A page that takes the module in whole and calls `cxHelperCard` draws as before.
- A skill for cx, `skills/cx-subagents/SKILL.md`: a scheduled task's `helper:` line, one job a helper, and the files each helper and its runs are kept in on the board.
- cx-schedule's due task, `cx-schedule:due:v1`, is taken where its first line names a helper, as `cx-subagents:run:v1` is, and each job's state is also said on `cx-schedule:run:v1:state`, with the helper's title and face.
- The board is an optional build: without it a helper works, its result comes back to cx, and its files are written the same.

## 0.18.3

- A scheduled task whose helper came with a plugin the seller switched off on the plugins page is still not started, and cx is now told so: the seller switched the plugin off, and the task waits until it is paused or changed or the seller switches that plugin back on. Before, the notice said the plugin "is no longer installed or is switched off", naming no one, and listed switching it back on as a way out. A removed plugin's notice is unchanged.

## 0.18.2

- A scheduled task whose helper came with a plugin that was removed, or switched off, is not started at its due time. Before, pi-subagents still found the helper in the plugin's files, which a removal leaves until npm's next run, and ran it. cx is told as for a helper that cannot start, the reason naming the plugin the helper came with.
- The notice's first sentence says the helper was not started, without saying by whom; its second, that the plugin that brings the helper installed or switched back on also ends the refusal.

## 0.18.1

- When a scheduled task's helper cannot be started, cx is told in two sentences which task, which helper and pi-subagents' reason in its first line, and that the same refusal comes at each due time until the task is paused or changed, or a plugin that defines the helper is installed. Before, the notice carried pi-subagents' whole refusal, with the computer's folders and its list of agents.

## 0.18.0

- The 帮手 page and a helper's card on another package's page open as fast with many finished runs as with few. At the open each helper's eight newest runs are read; its older ones are counted in its folded line from the tab's list and read when the line is pressed, eight more each time the end of the list comes into view. No more than eight reads are asked for at once.
- A run's file name now holds its helper's name: `<start>-<helper>-subagent-<run>.md`. Runs named before stay as they are and are read at the open.

## 0.17.2

- A job a scheduled task starts is titled with the task's own name in its helper's list, where cx-schedule hands it one. Before, it was titled with the first line of the task's instructions. A job cx hands out itself keeps its first line, a job finished before keeps its title, and a name you gave a job's card stands.

## 0.17.1

- A helper whose tool has been open four minutes no longer starts a turn of cx's that prints the run's status into the chat: each run this package starts, by cx's own call or as a job another package asks for, carries pi-subagents' `control.activeNoticeAfterMs` at thirty minutes: a tool open that long is stuck, and cx is told and may look, while a check's own tools end long before. The notice for a helper whose model has gone silent for `needsAttentionAfterMs` still comes. A call that names its own `control` keeps it.
- On the 帮手 page and on a card another package's page draws, a press that did not go through puts its row back at once, as it stood before the press, without waiting for another read: a job's pause, stop or remove whose write the board refuses, and a task row's switch, run or delete whose command it refuses. 「没有成功，请重试。」 / "That did not go through. Try again." stands under the row, in the task rows' form, said once as an alert; it stays until the row's next press or a read, begun after the press was refused, that finds the row's card changed. A row not drawn at the refusal keeps its line for when it is, and a screen reader hears the line at once. What the press said at once is taken back. A remove refused from the job's own view brings that view back. Before, the row stayed drawn as pressed until a read came, and only a screen reader heard the line.

## 0.17.0

- The helper's card is a module of its own, `page/helper-card.js`, which the 帮手 page is filled from and draws as before. A page of a package that requires this one takes it in whole and mounts it for its helper: it reads and writes the 帮手 tab by name, as the board lets a page reach a required package's tab, every key works as on the 帮手 page, 「已完成 N 项」 and a job open in place, and under 定时任务 it prints the line signed for it. Where the board does not let the page reach the 帮手 tab, it draws nothing and answers false. `scripts/fill-helper-card.mjs` fills it into a page.
- A helper is shown by the name the package that brings it gives it: that package says it on pi's bus (`cx-subagents:helper-name:v1`) at its session's start, and this package writes it into the helper's file, made then if none stands, and into one whose title is still the bare name. A title the seller or another package wrote is never changed.

## 0.16.5

- Where the box sets no cap on background helpers, a job due from a scheduled task starts: pi-subagents answers a limit of 0 then, which was read as every slot taken, so each due job would have waited in its helper's line for good.
- The box's config this package's tests run with sets no cap on background helpers, as pi-subagents' own default: a third helper handed work while two are at work starts, where with a cap of two it was refused ("Active async run capacity exhausted: 2/2 used.") and a paused helper kept its slot. The tests that hold a due job in line while every slot is taken set their cap of two themselves.
- A read of the tab that fails, its list or any file it needs, is tried again 3 s later, one try at a time, until a read is whole; a page whose last read was whole reads nothing. A helper's task stayed on with ▶ after an off once the one read after the board's copy changed was refused, a task whose file was refused once on opening the page stayed away, and a page drawn anew while the list was refused stayed empty. Where the timer fired while a long read went on to succeed, one more list starts at that read's end, queued behind it, and then nothing: no two reads at once, and nothing old drawn.

## 0.16.4

- The rows of a helper's 定时任务 are drawn by cx-schedule 0.10.4's row module, which draws a task whose maker left the organisation off on the organisation's board. A helper's copies come from the person's own board and carry no maker, so the card's rows are drawn as before.

## 0.16.3

- A press on a helper's scheduled task sends its `/cron` at the press itself, and no `/cx-schedule sync` (the board's `commands` is `["cron"]` alone), another press of the same task out or not, from cx-schedule 0.10.3's row module: the board refuses a command a page makes more than a few seconds after a press, so a press kept waiting behind a slow answer was never sent. The row is drawn with each press out over the task's copy until the read after its answer, with no ▶ while a switch press is out.
- The dev pin follows cx-schedule 0.10.3.

## 0.16.2

- A press on a helper's scheduled task answers by its scheduler command: a `/cx-schedule sync` refused or cut off after a `/cron` that pi took no longer fails it or says it did not go through. From cx-schedule 0.10.2's row module, the copy of the task is read again after every answer, granted or refused, and decides what waits: switched off, and on again a few seconds later while the off is out, the task ends on, and a refused press no longer drops what waits behind it.
- The dev pin follows cx-schedule 0.10.2.

## 0.16.1

- The scheduled tasks on a helper's card keep a press made while an earlier one of the same task is still being answered: each row's presses are sent in the order pressed, one at a time, from cx-schedule 0.10.1's row module, so the card and the 后台任务 page behave alike. Switched off and on and then run before the first answer, a task is turned off, on and run.
- The dev pin follows cx-schedule 0.10.1.

## 0.16.0

- Each helper's title and face are said on the session's bus, `cx-subagents:run:v1:state` with no task (`{ version: 1, agent, helper: { title: { zh, en }, face } }`), at each session start and when a helper's file is made or changed, so cx-schedule draws a helper's face on its tasks' rows before the helper has run.
- The scheduled tasks a helper runs are copied onto its card again at each job another package asks for and at the end of cx's turn, so a task made in a session that began with no 后台任务 tab is on its helper's card at once.
- The card's faces take their colours and their pair from cx-schedule's row module; the card at rest is unchanged.
- The dev pin follows cx-schedule 0.10.0.

## 0.15.0

- The 帮手 page draws one card a helper, in the order the helpers came: its face and name, its 指令, its 定时任务 where cx-schedule is installed, the job at work, and its finished jobs folded into one line, 「已完成 {n} 项，未完成 {m} 项」 / "{n} completed · {m} not finished", which opens them as a list, newest first; an opened finished job offers 从列表中移除 / Remove from list. It drew a card a run.
- Each helper has a file of its own in the tab, `agent-<name>.md`: its name, face, when it came and its 指令. The package that brings a helper writes it; this package writes one where none stands and never writes over one. The general helper is named 「通用帮手」 / "General-purpose helper".
- The general helper takes one job at a time, as every helper does. A workflow, in any of its forms, is one job of the general helper, held by its own run until it ends whatever agents its children are, each child run a step on its card; the line after a Stop counts helpers.
- A call refused for a busy helper reaches cx as an ordinary result with the refusal's words, run as pi-subagents' read-only `status`; the chat draws a step done, not a failed one. A call is admitted by its owner alone, the helper it names, else the general helper: while that helper works, every call for it that can start work is refused as busy, whatever else it holds, an input error included, which cx meets when it calls again on a free helper. Only pi-subagents' actions that start nothing pass. A schedule's run is the general helper's whatever `agent` the call carries; a resume by an id pi-subagents' status does not list, as a short id, is refused with words that ask for the run's full id.
- With cx-schedule installed, the scheduled tasks a helper runs are drawn on its card with cx-schedule's own row, `page/task-row.js`, from copies of cx-schedule's cards the package keeps in the tab; their keys call `/cron` and `/cx-schedule sync` (`comchatx.board.commands`). cx-schedule is an optional build.
- A helper's 定时任务 rows keep the places they had when the page was opened, a switched task staying where it is at the height it had, and the keyboard comes back to the same task's key after the page draws again.
- The notice type `subagent-notify` is headed 「帮手的消息」 / "Message from a helper" (`comchatx.notices`).
- One helper, one job: a named helper, every agent but `helper`, is held from the moment a job for it is let through until that job's run ends, and pi-subagents' status holds it too. cx's call for a held helper, or one with jobs waiting, is refused with words cx reads (which helper, that it is free when that job ends); a status that cannot be read refuses too. A resume that brings back an ended run is a new job and is checked. A job is admitted by the name it was given, trimmed as pi-subagents trims it. Each call of `helper` still starts a new helper.
- Another package starts a named helper's job by sending `cx-subagents:run:v1`, `{ version: 1, agent, task, key }`, on the session's bus; the request comes back `taken`. Jobs wait in their helper's line in the order they came due, one occurrence of a task at a time (one still waiting or at work stands, and the new one is not started), and each starts when the helper is free and a slot open, by pi-subagents' RPC `spawn` with no turn of cx's, on a card named by its task. What waits is gone at a reload. Where a due job or a run's end meets a hold, pi-subagents is asked once whether that helper has a run at work, and a hold nothing runs behind is let go; a question unanswered in 5 s is read as held and asked again at the next due job or end. A job pi-subagents refuses is told to cx once. How each such job stands, waiting, running, its run's end or not started, is sent on `cx-subagents:run:v1:state` under its key.
- The job's end wakes cx once, as any helper's does; nothing here silences it.
- The tests run on pi 1.8.0.

## 0.14.0

- The tab's folder and the helpers' folders are `helpers`, a plain name in no interface language, in place of `帮手`: the board's tab and its address, `board/<person>/helpers/`, and a new helper's folder, `helpers/<person>/<start>/` in cx's folder. The seller still reads the tab as 帮手 / Helpers.
- At each session start, what the old name left is taken in: the person's old tab into the new one, and their old helpers' folders into `helpers/<person>/`. Each file is linked in under its own name before it leaves the old folder, so it keeps its name, its time and its bytes; a name the new folder holds already is not written over, and other bytes come in as `-2`. A card's files in the old folder are named in the new. An old folder left empty is removed; nothing records the step, and a step stopped half way is taken up at the next start.

## 0.13.0

- Each helper's card names whose pi started it, `startedBy`, the id of the person whose board holds it, written from that person's pi at every write of the card, whatever id the card held. On the organisation's board the helpers page draws that person's round letter before the line that says how the helper stands, named 「由{name}发起」 / "Started by {name}" from the people the board names, the letter in the name's place where the board gives no name; one's own board draws none.

## 0.12.1

- The package ships 3 Try it templates, `rival-batch`, `listing-sweep`, `review-report`, each in English with its Chinese in `comchatx.prompts`.

## 0.12.0

- What cx is told of helpers says what the seller asked by installing them, in the terms of pi-subagents' own rule: work that would hold the chat for many minutes is handed to a helper without a further request, as the operator's standing instruction, and which work that is stays cx's judgement. It said whether to hand work out was cx's own judgement and the seller need not ask.
- The package is developed and tested against pi 1.7.0 and pi-subagents 0.90.0, the versions a seller's computer runs, and names pi-subagents 0.90.0 as tested.

## 0.11.7

- A helper started by a `parallel` call, or by any other workflow, is named on its card by its own task's first line, and the card holds the task. It was named `helper`, with no words.
- The line after a Stop counts the helpers still working. It counted a workflow's own card as one more.

## 0.11.6

- What cx is told of a hand-out gives the call that starts a helper, with its whole task, and says a `label` tells the helper nothing. pi-subagents starts a helper whose call has no task.

## 0.11.5

- The README says a helper is paid the same way as cx, in both languages, in place of from the same balance.

## 0.11.4

- After a Stop that leaves helpers working, the package sends one notice after pi-subagents' own: 「{n} 个帮手仍在工作，可在“帮手”看板中暂停或停止。」 / "A helper is still working. Pause or stop it from the Helpers board." ("{n} helpers are still working. Pause or stop them from the Helpers board." for more than one). {n} counts the cards still working or waiting. The notice's message is the JSON of `{ "form": "comchatx.notice/1", "zh", "en" }`, and the page draws the seller's language; a page that does not read that form prints the JSON as written. With no helper working, nothing is sent.

## 0.11.3

- The tests' box removes its home only once pi has exited and every pi-subagents background runner it started there is killed and gone: a runner leads a process group of its own, which stopping pi does not reach, and one still writing its run made the removal fail with ENOTEMPTY. Nothing in the package changes; 0.11.2's words are first published here.

## 0.11.2

- The README's line on what a card does not list says data cx buys from a data source / cx 从数据源买的数据, in place of `cx get`, and so does the sentence a helper is given about its own folder: data cx buys from a data source stays where it lands.

## 0.11.1

- No clock stops what cx hands out in a workflow either. Each call of cx's that starts runs and names no limit, a workflow as well as a single run, carries the largest `timeoutMs` pi-subagents takes, and a workflow's own limit is what each child that names none is given: pi-subagents' own roles, such as `delegate`, no longer stop at its 30 minutes there. A limit cx names stays cx's.

## 0.11.0

- A card whose run ended while no session heard its end no longer stays 正在处理 / Working on it: the next session's start ends it from its run's `status.json`, with that run's state and end.
- A card with no state reads as done in the extension, as the page already drew it.
- The package no longer moves cards from `todo/` and `done/`, where 0.3.5 and earlier wrote them.
- A helper stopped at its time limit says 「{at} 达到时间上限，已停止」 / "Stopped at the time limit · {at}" on its card, in place of the 30-minute words: no clock of 30 minutes stops a helper since 0.9.0.

## 0.10.1

- cx reads, beside the `subagent` tool, that a helper that failed or that the seller stopped is not continued: what is left of its work starts a new helper, with its own card and its own clock, on the model cx uses now. A resumed run keeps the model it was started with.

## 0.10.0

- A helper's time is its runs' own, as pi-subagents keeps it: from the `startedAt` its `status.json` holds when the package hears the run start, to the result's own end, for each run. It runs on while the helper waits for cx and stands while it is paused. A helper continued goes on from what its earlier runs took instead of starting lower, and a helper continued twice is done after its three runs' time.
- cx reads, with the sentence on handing out work, that the first line of a helper's task is its name on the seller's card and in the chat, so a few words naming the work; and that a helper's result wakes cx, so waiting on it within the same turn holds the seller's chat until it ends.
- A working card's 正在处理 / Working on it line takes the board kit's working shimmer (`kit-working`, cx-board 0.4.0) in place of plain words.
- The tests run on pi 1.6.0, the box's pin.
- A helper card that is waiting when you update can keep a wrong time for that run, after it finishes too; the helper's later runs count right.

## 0.9.0

- No clock stops a helper. The helper, wherever it runs, and any single run of another agent cx starts carry the largest `timeoutMs` pi-subagents takes, 2,147,483,647 ms, about 24.8 days of counted run time. The helper's frontmatter carries it, and so does cx's call where cx names none, a limit written as `"null"` counting as none, as pi-subagents reads it. A child of another agent inside a chain, parallel tasks or a workflow keeps that agent's own limit, pi-subagents' 30 minutes where it names none. pi-subagents' own "needs attention" notice gives cx a turn when a helper holds a tool call open. The README no longer says a helper stops at 30 minutes.
- A helper that finished has, first among its card's files, the report pi-subagents keeps for its run: its result's `savedOutputPath`, else its `artifactPath` under the session folder. A helper paused, stopped or cut short adds none. A report in pi-subagents' own artifact folder is removed by its clean-up after `artifactConfig.cleanupDays`, seven days by default, and the card's file then no longer opens; one written to a path the call named stays.
- 参考资料 / References lists only the files a helper read in the seller's own tree, leaving out those under a folder whose name begins with a dot, such as the packages' skills under `.pi`, and listing a file of the seller's whose own name begins with a dot; the web pages it fetched stay. A card with none draws no references.
- A helper that goes on with `resume`, after a pause, a finish or a failure, keeps the steps its card held until it lists its steps again.
- cx reads, beside the `subagent` tool, that more of the same work goes on with the helper that did it through `resume`: within minutes of its last step that is cheap, later it reads its whole earlier run again, and unrelated work starts a new helper. This sentence replaces the earlier one on the cache.

## 0.8.0

- Each new `helper` started fresh has a folder of its own, `帮手/<person>/<its start>/` beside the seller's folders in cx's folder, however cx starts it: one task, a parallel workflow or a chain, scripted or, with workflow scripts off, compiled by pi-subagents. The helper's own extension, `extensions/own-folder.ts`, makes the folder at the helper's first prompt and tells it there, once, where the folder is, that bought data stays where it lands, and that a place the task names wins. It still starts in cx's folder, so it loads the seller's plugins; a continued helper's session already holds that prompt, so it is told nothing again and keeps the same folder. cx's call and the card keep the task as cx asked it. A helper started with `context: "fork"`, and a child of another of pi-subagents' agents such as `worker`, gets a card and no folder; its files land where it writes them.
- cx reads one more fact beside the `subagent` tool: telling a helper more about the same work reuses what it has already read, and input the model's provider still holds in its cache may cost less; and that a helper started with `context: "fork"` carries cx's conversation and is told no folder of its own. Nothing times or closes a helper.

## 0.7.1

- The tile's mark on the Plugins page is the signed drawing.

## 0.7.0

- The card line, the README's first paragraph and its section on cx's computer stopping say what the card shows now: `description` "Lets cx hand off long jobs; follow them on the board.", `comchatx.about` 「让 cx 把费时的事交给帮手去做，在看板上看进度。」.
- A helper lists its own steps with rpiv-todo's `todo` tool (`@juicesharp/rpiv-todo` 2.15.0, now a dependency), loaded in a helper alone by `subagentOnlyExtensions` in `agents/helper.md`; cx has no such tool.
- The card carries the helper's latest list as `steps`, read from each `todo` call that ends well in the run's `events.jsonl`, within 6 KiB, and keeps it at the end. A done or failed helper that is continued shows no steps until it lists them again; a paused one keeps its list.
- The page draws the steps under the card's head as the signed sheet does: done, in progress, not started; a step in progress shows paused while the helper is paused or waits, and not finished once the card ended.

## 0.6.0

- A card offers the presses its state allows: 暂停 / Pause on a working card, 继续 / Resume on a paused one, 停止 / Stop on any at work, asked once first, and 移除 / Remove on one no longer at work. The page writes the press into the card's head; the package does it through pi-subagents' own control (`interrupt`, `resume`, `stop`) and writes the card again as the run stands, and a remove deletes the card's file. A press that does not fit, or that pi-subagents refuses, is taken out.
- 给帮手发消息 / Message on a card opens the board's own message box, its control named 交给 cx / Send to cx; the words go to cx in the chat as `**@name** words` with the card, and where the board sent them the card says 已交给 cx / Sent to cx. cx passes them on to the helper, and continues an ended helper with `resume` rather than starting a new one; a resumed helper keeps its card.
- cx reads which card a helper's question comes from, and the run of the card a seller's message was written on, by the board's own mark on the message.
- `comchatx.env` asks the computer to keep pi-subagents' runs in `{data}/pi-subagents`, on its disk across a stop; a run a stop cut is marked `off` by its folder and its boot.

## 0.5.0

- A card carries what its helper wrote and read so far, while it works and after: up to three files as the board's file box, past three two and 查看全部 {count} 个文件 / Show all {count} files, and {count} 份参考资料 / {count} references, with "1 reference" in English.
- Either press opens that helper's whole list in the cards' place: the files it wrote, then what it read, pages before files; ← 帮手 / ← Helpers or Escape goes back to the press it came by, brought back into view. A file's box shows the file on the board; a page opens in a new tab.
- The package follows each run's `events.jsonl` and rewrites the card when a `write`, `edit`, `read` or `fetch_content` call that ends well adds an entry that fits, reads it once more at the run's end, and takes from the helper's session file what its log no longer held past its 50 MiB bound.

## 0.4.0

- The board tab 帮手 / Helpers, `page/helpers.html`, declared in `comchatx.board`: one card a helper, with its face, its name, its state line and how long it has run, in three groups, in progress, completed and not finished, newest first. The seller renames a helper by pressing its name.
- Each face is cx's figure as the board hands every page; a board that hands none leaves the face's place empty, and the package carries no figure of its own.
- The card moves from `todo/` to `board/<person>/帮手/`, with `kind: "helper"` and a state: working, waiting for cx's answer, done, failed, stopped at the 30-minute limit, stopped, or off when cx's computer was stopped under the run.
- At each session's start the package's own earlier cards move into `帮手/`, from the person's `todo/` and `done/` and from those of each tab of the board, handled ones as finished; only a file whose head is what the package wrote moves; where a file already stands at its place in `帮手/`, the earlier card stays where it is and nothing is written.
- A card's time runs only while its helper works (`ran`, `since`), a pause counted as a wait, and a name is written as the seller typed it. A name being typed stands until the seller ends it; leaving the field keeps it, and Tab or a press lands where the seller sent it.
- The person is the one the session names, where a computer holds more than one board.
- The tests run against pi-subagents 0.89.1 on pi 1.5.2, and `comchatx.builds` names 0.89.1 as tested.

## 0.3.5

- The README, in English and Chinese, gains a paragraph after the first, signed on 2026-11-19: what a helper's card does not list, and where the data's cost is shown.

## 0.3.4

- The README's first paragraph, in English and Chinese, is the one signed on 2026-11-18, which names no other plugin: 「费时间的事，cx 可以交给帮手在后台去做……适合一次查很多商品、做一大批对比这类要花时间的事。」.
- `comchatx.builds` gives each link its reason, signed on 2026-11-18: pi-subagents "Lets helpers work in the background." / 「用于让帮手在后台做事。」 (its `tested` version kept), and `@comchatx/cx-board`, now an object, "Puts helpers' cards on the board." / 「用于在看板上放帮手的卡片。」.

## 0.3.3

- The card's name is the one signed on 2026-11-17: "cx Helpers" on the English page (`comchatx.name`) and 「cx 帮手」 on the Chinese page (`comchatx.nameZh`).
- The README, in English and Chinese, calls each plugin of ours it names by the card's name signed on 2026-11-17.
- The README names each other plugin it speaks of by the card's name in its own language, a link to that plugin's page on npm, never by the npm name.

## 0.3.2

- The card's name is the one signed on 2026-11-11, "Helpers", in `comchatx.name`, the same on the Chinese and the English page.
- The README, in English and Chinese, calls each of our plugins by its card's name, not its npm name.

## 0.3.1

- The card line and the Overview are the words signed on 2026-11-10: `description` "Lets cx hand off long jobs, with results on the board.", `comchatx.about` 「让 cx 把费时的事交给帮手去做，结果放上看板。」, and a README in each language for the seller, with three things to ask.
- How it is built, its tests and its release move from the README to `DEVELOPING.md`.

## 0.3.0

- One agent of the package's own, `helper` (`agents/helper.md`, listed under `pi-subagents.agents`). It runs in the background and inherits Pi's skills catalog. It declares no `extensions`, so it loads the extensions the seller installed. A helper started through it holds the skills and the tools of the seller's other plugins; pi-subagents' own agents hold neither.
- A second extension, `extensions/hand-out.ts`, keeps one sentence beside the `subagent` tool's guidelines at each run's start: whether to hand a piece of work to a helper is cx's own judgement, and the seller need not ask for it. It says nothing of which work to hand out. cx gets it once in each request, and a fresh helper none, since a fresh helper is offered no `subagent` tool. A helper started with `context: "fork"` carries cx's conversation, and the sentence with it, because that is what a fork is. Whether a helper may hand work on stays pi-subagents' own setting, unchanged.
- `comchatx.builds` names the pi-subagents version the package is tested with, `{ "on": "pi-subagents", "tested": "0.87.0" }`. The link keeps its name, so the Plugins page installs as before.
- The tests run against pi-subagents 0.87.0 on pi 1.5.0.

## 0.2.1

- The README in Chinese, `README.zh-CN.md`, which the Plugins page draws as the Overview in Chinese.
- `comchatx.description` is removed: the Plugins page never drew it, and the card's Chinese line is `about`.

## 0.2.0

- One extension, `extensions/board-cards.ts`, puts each background run of pi-subagents on the board as a card. At the start the card holds the task, its first line as the title. At the end the same file holds the result, or 超时 with what the run had at its deadline.
- The skill `cx-subagents` is gone, and with it the `comchatx.skills` field. When cx works in the background is cx's own judgement with the `subagent` tool.
- `comchatx.builds` names `pi-subagents` and `@comchatx/cx-board`, both required.
- The tests run against pi-subagents 0.85.0 on pi 1.4.0.

## 0.1.1

- The skill's needs sentence names pi-subagents' `subagent` tool: where no `subagent` tool is offered, pi-subagents is not installed, and the seller installs it in Plugins. A package named in `builds` is known by its tools.

## 0.1.0

- One skill, `cx-subagents`: when cx hands a long task to a helper in the background with pi-subagents' `subagent` tool, and that the result comes back into the conversation.
