/*
 * A helper's card, as the 帮手 page draws it: its face and name, its instruction, the scheduled tasks it runs, the job it has at work, and
 * one line that opens the jobs it finished, in place. This file is the one copy: cx Helpers' own page takes it in whole at the region
 * marked `helper-card.js` (`scripts/fill-helper-card.mjs`), after cx-schedule's `task-row.js`, and its tests hold the region to this file;
 * the package hands it out as the part `cx-subagents-helper-card` (`comchatx.parts`), which the board puts in the page of a package that
 * names cx Helpers. It defines `window.cxHelperCard(host)` and that element, and draws only where `window.cxTaskRow` is on the page.
 *
 * `host`: `where`, the element the module draws in and owns; `agent`, one helper by the name pi-subagents knows it by, or none for every
 * helper (the 帮手 page); `tab`, the 帮手 tab's name where the module stands on another package's page, none on its own. It answers false
 * and draws nothing where `tab` is given and the board does not name it among the tabs the page reaches; else true.
 */
(() => {
  "use strict";
  const STYLE = `
  /* The outline of what ended with no result, as the app's theme names it: the one value the board does not hand a page. */
  :root, [data-theme="light"] { --bad-line: #D8A398; }
  [data-theme="dark"] { --bad-line: #714F46; }
  .unseen { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
  .hc-list { display: flex; flex-direction: column; gap: var(--space-4); margin: 0; padding: 0; list-style: none; }
  /* A card's state: a helper at work is outlined as the chat's running step is, one that ended with no result as the build outlines what failed. */
  .hc-card { position: relative; }
  .hc-card[data-state="working"] { border-color: var(--live-edge); }
  .hc-card[data-state="failed"], .hc-card[data-state="timeout"], .hc-card[data-state="off"] { border-color: var(--bad-line); }

  /* The head: the face, the name over the line that says how it stands. */
  .hc-head { display: flex; align-items: flex-start; gap: var(--space-3); }
  .hc-id { flex: 1 1 auto; min-width: 0; }
  .hc-top { --row: calc(var(--space-7) + var(--space-2)); display: flex; align-items: flex-start; gap: var(--space-3); min-height: var(--row); }
  .hc-name { flex: 1 1 auto; min-width: 0; margin: 0; padding-top: var(--space-2); font-size: var(--size-body); font-weight: var(--weight-strong); line-height: var(--leading-small); overflow-wrap: anywhere; }
  .hc-name, .hc-name > button, .hc-card[data-state="working"] .hc-line { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; }
  .hc-name:has(> button) { display: block; overflow: visible; padding-top: 0; }
  /* Under a pointer the name takes the board's own shade behind it, as any button does, and nothing else. */
  .hc-name > button { max-width: calc(100% + var(--space-2)); min-height: var(--row); -webkit-box-pack: center; margin-inline-start: calc(var(--space-2) * -1); padding: 0 var(--space-2); border: none; border-radius: var(--radius-small); background: none; color: inherit; font: inherit; text-align: start; overflow-wrap: anywhere; }
  /* The name's field stands where the name stood, in the name's own box and letters, so nothing around it moves. */
  .hc-top > .entry-field { flex: 1 1 auto; min-width: 0; height: var(--row); margin-inline-start: calc(var(--space-2) * -1 - 1px); padding: 0 var(--space-2); border-radius: var(--radius-small); font-size: var(--size-body); font-weight: var(--weight-strong); line-height: var(--leading-small); }
  .hc-card .entry-field:focus-visible { outline: 2px solid var(--act); outline-offset: -2px; }

  /* A face: cx's own figure with one ring in each of two colours, a little into the card's padding so its figure lines up with the words. */
  .hc-face { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 3.5rem; height: 2.75rem; margin-inline-start: calc(var(--space-2) * -1); }
  .hc-fig { display: inline-flex; --cx-forest: var(--a); --cx-forest-shade: var(--a); --cx-sand: var(--b); --cx-sand-shade: var(--b); }
  .hc-fig > svg { display: block; }

  /* The line that says how it stands, and how long at its end while it is at work. */
  .hc-now { display: flex; align-items: baseline; gap: var(--space-4); margin: 0; color: var(--quiet); font-size: var(--size-small); line-height: var(--leading-small); }
  .hc-line { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
  .hc-line > .icon { width: var(--size-small); height: var(--size-small); margin-inline-end: var(--space-2); vertical-align: -0.125em; }
  .hc-age { flex: none; color: var(--quiet); font-size: var(--size-caption); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .hc-card[data-state="working"] .hc-line { color: var(--ink); }
  .hc-card[data-state="failed"] .hc-line, .hc-card[data-state="timeout"] .hc-line, .hc-card[data-state="off"] .hc-line { color: var(--bad); }

  /* The steps: done with a filled tick and quiet words, the one in work with the build's ring and strong words, one not started with a dashed round. */
  .hc-steps { display: flex; flex-direction: column; gap: var(--space-2); margin: 0; padding: 0; list-style: none; font-size: var(--size-small); line-height: var(--leading-small); }
  .hc-steps > li { display: flex; align-items: flex-start; gap: var(--space-3); min-width: 0; overflow-wrap: anywhere; }
  .hc-steps > li > span:last-child { min-width: 0; }
  .hc-step-mark { flex: none; display: inline-flex; align-items: center; justify-content: center; width: var(--size-small); height: 1lh; }
  .hc-step-mark > svg { display: block; width: var(--size-small); height: var(--size-small); }
  /* The build's ring, as the Plugins page draws it; the board hands a page its colours and not that rule. */
  .hc-spin { display: inline-block; width: var(--size-caption); height: var(--size-caption); border: 1.5px solid var(--live-edge); border-top-color: var(--ink); border-radius: var(--radius-round); animation: hc-spin 0.8s linear infinite; }
  @keyframes hc-spin { to { transform: rotate(1turn); } }
  /* still under reduced motion, as main's own ring '.f-spin' is (forms.css); the Plugins page's ring only slows. */
  @media (prefers-reduced-motion: reduce) { .hc-spin { animation: none; } }
  .hc-steps > li[data-step="done"] { color: var(--quiet); }
  .hc-steps > li[data-step="now"] { font-weight: var(--weight-strong); }
  .hc-steps > li[data-step="todo"] .hc-step-mark, .hc-steps > li[data-step="held"] .hc-step-mark { color: var(--edge); }
  .hc-steps > li[data-step="cut"] .hc-step-mark { color: var(--bad); }
  .hc-card[data-state="stopped"] .hc-steps > li[data-step="cut"] .hc-step-mark { color: var(--edge); }

  /* What a helper wrote, under its head: each file the board's file box, one under another, as wide as its name. Past three the list
     stops at two and one press under it leads to the whole list, so a card never holds more than three rows of files. */
  .hc-files { display: flex; flex-direction: column; align-items: flex-start; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }
  .hc-files > li { display: flex; max-width: 100%; min-width: 0; }
  .hc-files .file-ref { text-align: start; cursor: pointer; }
  /* A page it read, by its address: the colour of a press, one line, cut at its end; under a pointer the board's shade for a button. It
     opens where a link in the chat opens, in a new tab of the browser. */
  .hc-page { display: inline-flex; align-items: center; gap: var(--space-3); min-width: 0; max-width: calc(100% + var(--space-2) * 2); min-height: var(--space-7); margin-inline: calc(var(--space-2) * -1); padding: 0 var(--space-2); border-radius: var(--radius-small); color: var(--act); font-size: var(--size-small); line-height: var(--leading-small); text-decoration: none; }
  .hc-page:hover { background: var(--hover); color: var(--act-hover); text-decoration: none; }
  :where([data-theme="dark"]) .hc-page:hover { background: var(--float-hover); }
  .hc-page > .icon { flex: none; width: var(--size-small); height: var(--size-small); }
  .hc-page > span[dir] { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* A quiet press: its words, how many it holds, and at its end a mark that leads on. */
  .hc-quiet { display: flex; align-items: center; gap: var(--space-3); width: fit-content; min-height: var(--space-7); margin-inline-start: calc(var(--space-2) * -1); padding: 0 var(--space-2); border: none; border-radius: var(--radius-small); background: none; color: var(--quiet); font-size: var(--size-small); line-height: var(--leading-small); }
  .hc-quiet:hover:not(:disabled) { color: var(--ink); }
  .hc-quiet > .icon { flex: none; width: var(--size-small); height: var(--size-small); }
  /* A press sits close under the list it leads on from, one to a row. */
  .entry.hc-card > .hc-quiet { margin-top: 0; }
  .hc-card :is(button, a):focus-visible, .hc-all :is(button, a):focus-visible { outline: 2px solid var(--act); outline-offset: 2px; }

  /* One helper's whole list, in the cards' place: the way back, the helper, then what it wrote and what it read. The way back stays at the
     page's top while a long list goes under it; a row the keyboard brings into view stops below it. */
  .hc-all { display: flex; flex-direction: column; align-items: flex-start; gap: var(--space-5); }
  .hc-all > .hc-head, .hc-all > section, .hc-all > .hc-back { align-self: stretch; }
  .hc-all > .hc-back { position: sticky; top: 0; z-index: 1; margin: calc(var(--space-5) * -1) calc(var(--space-6) * -1) calc(var(--space-3) * -1); padding: var(--space-5) var(--space-6) var(--space-3); background: var(--ground); }
  html:has(.hc-all) { scroll-padding-top: calc(var(--space-8) + var(--space-6)); }
  .hc-all > section { display: flex; flex-direction: column; gap: var(--space-3); min-width: 0; }
  .hc-all h3 { margin: 0; color: var(--quiet); font-size: var(--size-small); font-weight: var(--weight-strong); line-height: var(--leading-small); }
  .hc-all .hc-name { padding-top: 0; }
  .hc-all :is(h2, h3):focus { outline: none; }
  .hc-all[data-state="failed"] .hc-line, .hc-all[data-state="timeout"] .hc-line, .hc-all[data-state="off"] .hc-line { color: var(--bad); }

  /* A mark to press beside the name: a glyph in a round, its word on hover and in its name, as the Inbox's cards have it. */
  .hc-acts { flex: none; display: flex; align-items: center; min-height: var(--row); margin-inline-end: calc(var(--space-2) * -1); }
  .hc-mark { flex: none; display: inline-flex; align-items: center; justify-content: center; width: var(--space-7); height: var(--space-7); padding: 0; border: none; border-radius: var(--radius-round); background: none; color: var(--quiet); }
  .hc-mark:hover:not(:disabled), .hc-mark[aria-expanded="true"] { color: var(--ink); }
  .hc-mark > .icon { width: var(--size-body); height: var(--size-body); }
  /* A question before a stop: words, and the presses at the end. */
  .hc-ask { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-3) var(--space-4); }
  .hc-ask > p { flex: 1 1 16rem; margin: 0; font-size: var(--size-small); line-height: var(--leading-small); }
  .hc-ask > div { display: flex; gap: var(--space-4); margin-inline-start: auto; }
  /* The message for the helper is written in the chat's own message box, which the board hands the page as it is. */
  .hc-card > .cx-box { margin: 0; }
  .hc-note { margin: 0; color: var(--quiet); font-size: var(--size-small); line-height: var(--leading-small); }
  /* Whose cx started a helper, on the organisation's board: the round account mark, the line's size, their name on hover. */
  .hc-who { flex: none; display: inline-grid; place-items: center; width: calc(var(--size-small) + var(--space-3)); height: calc(var(--size-small) + var(--space-3)); border-radius: var(--radius-round); background: var(--ink); color: var(--raised); font-size: var(--size-caption); font-weight: var(--weight-strong); line-height: 1; vertical-align: middle; }
  .hc-now > .hc-who { margin-inline-end: var(--space-2); }

  /* ---- One card a helper ---- */
  /* A helper's card: the kit's card holding the helper's face and name, its instruction, the pieces of work it has at work and a row for
     each it did before. Outlined as the chat's running step is while any piece of it works, as a card at work was. */
  .hc-helper { position: relative; }
  .hc-helper[data-state="working"] { border-color: var(--live-edge); }
  .hc-helper > .hc-head .hc-top { align-items: center; }
  .hc-helper > .hc-head .hc-name { padding-top: 0; }
  .hc-helper :is(button, a):focus-visible { outline: 2px solid var(--act); outline-offset: 2px; }
  /* 指令: its heading drawn as the whole list heads a part, the one quote key at the line's end taking no height from it, then a rule
     a line, each as tall as a key, and the card's own quiet press for the rest. */
  .hc-rules { display: flex; flex-direction: column; gap: var(--space-2); min-width: 0; }
  .hc-rules-head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); }
  .hc-rules-name { margin: 0; color: var(--quiet); font-size: var(--size-small); font-weight: var(--weight-strong); line-height: var(--leading-small); }
  .hc-rules-head > .hc-mark { margin-block: calc(var(--space-7) / -2); margin-inline-end: calc(var(--space-2) * -1); }
  .hc-rules-list { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; }
  .hc-rule { padding: calc((var(--space-7) - 1lh) / 2) 0; color: var(--ink); font-size: var(--size-small); line-height: var(--leading-small); overflow-wrap: anywhere; }
  .hc-rule:focus-visible { outline: 2px solid var(--act); outline-offset: 2px; border-radius: var(--radius-small); }
  .hc-rules-none { margin: 0; color: var(--quiet); font-size: var(--size-small); line-height: var(--leading-small); }
  /* What it is doing now: each piece at work as sheet 9 drew a card at work, the helper's face standing for it, under a line. Its name
     is the size of its steps, so the helper's name heads the card. */
  .hc-going { display: flex; flex-direction: column; gap: var(--space-5); padding-top: var(--space-5); border-top: 1px solid var(--line); }
  .hc-job { display: flex; flex-direction: column; gap: var(--space-4); min-width: 0; }
  .hc-job > * { margin: 0; }
  /* a quiet press keeps 0.13.0's pull to the left, so its words stand in the card's column as they do on a card of 0.13.0. */
  .hc-job > .hc-quiet { margin-inline-start: calc(var(--space-2) * -1); }
  /* and sits close under what it leads on from, the file strip or the press before it, as on 0.13.0's card ('.entry.hc-card >
     .hc-quiet { margin-top: 0 }' under the kit's space between a card's parts): the job's gap is taken back, 0 between them. */
  .hc-job > .hc-quiet { margin-top: calc(var(--space-4) * -1); }
  .hc-going > .hc-job + .hc-job { padding-top: var(--space-5); border-top: 1px solid var(--line); }
  .hc-job .hc-top { --row: var(--space-8); }
  .hc-job .hc-name, .hc-job .hc-top > .entry-field { font-size: var(--size-small); }
  .hc-job > .hc-now { margin-top: calc(var(--space-4) * -1); }
  /* What it did before: a row a piece of work, its name over the line that says how it ended, the whole of it one press that opens
     the piece in a view of its own, its keys at its end; under a pointer the board's shade for a button, as the kit gives every one. */
  .hc-runs { display: flex; flex-direction: column; gap: var(--space-1); margin: 0; padding: 0; list-style: none; }
  .hc-helper > .hc-runs { padding-top: var(--space-4); border-top: 1px solid var(--line); }
  .hc-run { display: flex; flex-direction: column; gap: var(--space-3); min-width: 0; }
  .hc-run > .hc-top { --row: auto; align-items: center; }
  .hc-open { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; align-items: stretch; margin-inline-start: calc(var(--space-4) * -1); padding: var(--space-3) var(--space-4); border: none; border-radius: var(--radius-small); background: none; color: inherit; font: inherit; text-align: start; }
  .hc-run-name { font-size: var(--size-small); line-height: var(--leading-small); overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; }
  .hc-run[data-state="working"] .hc-run-name { font-weight: var(--weight-strong); }
  .hc-run > .hc-ask, .hc-run > .cx-box, .hc-run > .hc-note { margin-bottom: var(--space-3); }
  .entry.hc-helper > .hc-quiet { margin-top: 0; }
  /* A view of its own (sheet 9's list page, grown): one piece of work whole, or one helper's every piece. */
  .hc-all > .hc-whole, .hc-all > .hc-runs { align-self: stretch; }
  .hc-whole { display: flex; flex-direction: column; gap: var(--space-5); min-width: 0; }
  .hc-whole > * { margin: 0; }
  .hc-part { display: flex; flex-direction: column; gap: var(--space-3); min-width: 0; }
  .hc-all > .hc-runs .hc-run + .hc-run, .hc-all > section > .hc-runs .hc-run + .hc-run { border-top: 1px solid var(--line); padding-top: var(--space-1); }
  /* a piece or a helper opened in a view of its own shows its whole name; rows and cards keep 0.13.0's two lines. */
  .hc-all .hc-name, .hc-all .hc-name > button { -webkit-line-clamp: unset; line-clamp: none; }
  /* 「定时任务」 on a helper's card: the 后台任务 page's rows (task-row.js, 'fit: "card"'), under a heading drawn as 指令's. */
  .hc-tasks { display: flex; flex-direction: column; gap: var(--space-2); min-width: 0; }
  .hc-tasks > .bp-rows { margin: 0; }
  .tk-row > .hc-ask > p { flex-basis: 14rem; overflow-wrap: anywhere; }
  /* the finished pieces, one quiet press under a line at the card's foot; the × with its word at the foot of a piece opened. */
  .hc-ended, .hc-unlist { padding-top: var(--space-4); border-top: 1px solid var(--line); }
  .hc-all > .hc-unlist { align-self: stretch; }
  .hc-all > section > .hc-runs { align-self: stretch; }
`;

  /** The module's own style, once a document. */
  function styled(doc) {
    if (doc.getElementById("cx-helper-card-style") !== null) return;
    const style = doc.createElement("style");
    style.id = "cx-helper-card-style";
    style.textContent = STYLE;
    doc.head.append(style);
  }

  window.cxHelperCard = (host) => {
    const board = window.cxBoard;
    // On another package's page the board names the tabs the page reaches; one it does not name, or a board that names none, draws no card.
    const { where: page, agent: only, tab } = host;
    if (tab !== undefined && !(Array.isArray(board?.context?.reaches) && board.context.reaches.includes(tab))) return false;
    styled(document);
    const root = document.documentElement;
    const zh = () => !/^en\b/i.test(root.dataset.locale || board?.context?.locale || root.lang);

    /** Every line the page prints, by language, as the signed sheet draws it; a scheduled task's row prints the 后台任务 page's (`task-row.js`). */
    const WORDS = {
      zh: {
        seconds: (n) => `${n} 秒`, minutes: (n) => `${n} 分钟`, hoursMinutes: (hr, m) => `${hr} 小时 ${m} 分钟`,
        now: { sent: "正在处理" },
        ran: (t) => `已运行 ${t}`,
        waiting: "等待 cx 回答",
        paused: "已暂停",
        done: (at, t) => `${at} 完成，用时 ${t}`,
        stopped: (at) => `${at} 已停止`,
        limit: (at) => `${at} 达到时间上限，已停止`,
        off: "cx 的电脑关机，已中断",
        named: (words, name) => `${words}“${name}”`,
        rename: "重命名", name: "名称",
        pause: "暂停", resume: "继续", stop: "停止", remove: "移除", cancel: "取消",
        stopAsk: (name) => `停止“${name}”？停止后无法继续。`,
        tell: "发消息", say: (name) => `给“${name}”发消息`, sayHere: "给帮手发消息", sent: "已交给 cx", give: "交给 cx",
        step: { done: "已完成", now: "进行中", todo: "未开始", held: "已暂停", cut: "未完成" },
        empty: "cx 交给帮手的事会显示在这里。",
        page: "帮手",
        allFiles: (n) => `查看全部 ${n} 个文件`, references: (n) => `${n} 份参考资料`, createdFiles: (n) => `生成的 ${n} 个文件`,
        back: (name) => `← ${name}`, fileOpen: (name) => `${name}，在看板中查看`, newTab: "（在新标签页打开）",
        // The 指令 heading and its lines, as the Buy Box drawing has them (ruled 2026-12-09).
        rules: "指令", noRules: "未设置指令", more: (n) => `查看其余 ${n} 项`, quote: "引用", ruleTitle: (helper) => `${helper} · 指令`,
        // A helper's finished jobs folded into one line, the word the × carries in an opened job, and what a screen reader hears after it
        // (signed 2026-12-14); one kind alone prints alone.
        ended: (done, cut) => [done > 0 && `已完成 ${done} 项`, cut > 0 && `未完成 ${cut} 项`].filter(Boolean).join("，"),
        unlist: "从列表中移除", unlisted: "已从列表中移除",
        // cx's own helper, where no package names it: the name the signed card draws.
        general: "通用帮手",
      tasksLine: "定时任务只在 cx 的电脑开机时运行，即你正在使用 cx 时，或在「cx 的电脑」卡片里把「自动关机」设为「永不」之后。",
      },
      en: {
        seconds: (n) => `${n} sec`, minutes: (n) => `${n} min`, hoursMinutes: (hr, m) => `${hr} hr ${m} min`,
        now: { sent: "Working on it" },
        ran: (t) => `Running for ${t}`,
        waiting: "Waiting for cx's answer",
        paused: "Paused",
        done: (at, t) => `Done in ${t} · ${at}`,
        stopped: (at) => `Stopped · ${at}`,
        limit: (at) => `Stopped at the time limit · ${at}`,
        off: "Interrupted when cx's computer switched off",
        named: (words, name) => `${words} “${name}”`,
        rename: "Rename", name: "Name",
        pause: "Pause", resume: "Resume", stop: "Stop", remove: "Remove", cancel: "Cancel",
        stopAsk: (name) => `Stop “${name}”? It can't be resumed afterwards.`,
        tell: "Message", say: (name) => `Message “${name}”`, sayHere: "Message the helper", sent: "Sent to cx", give: "Send to cx",
        step: { done: "Done", now: "In progress", todo: "Not started", held: "Paused", cut: "Not finished" },
        empty: "What cx hands to helpers will be here.",
        page: "Helpers",
        allFiles: (n) => `Show all ${n} files`, references: (n) => (n === 1 ? "1 reference" : `${n} references`), createdFiles: (n) => (n === 1 ? "Created 1 file" : `Created ${n} files`),
        back: (name) => `← ${name}`, fileOpen: (name) => `${name}, show on the board`, newTab: " (Opens in a new tab)",
        rules: "Instructions", noRules: "No instructions set.", more: (n) => `View ${n} more`, quote: "Quote", ruleTitle: (helper) => `${helper} · Instructions`,
        ended: (done, cut) => [done > 0 && `${done} completed`, cut > 0 && `${cut} not finished`].filter(Boolean).join(" · "),
        unlist: "Remove from list", unlisted: "Removed from list",
        general: "General-purpose helper",
      tasksLine: "Scheduled tasks run only while cx's computer is on, that is, while you use cx or after you set Switch off when idle to Never on cx's computer card.",
      },
    };
    const w = () => (zh() ? WORDS.zh : WORDS.en);
    /** What the page sends for a helper: its name as a group chat names a person, then the seller's words. */
    const toCx = (name, words) => `**@${name}** ${words}`;

    // A face is a number the package gives each helper in order; its two colours are the row module's (task-row.js), drawn there once for both pages.
    const token = (name) => rows.token(name);
    const pair = (n) => rows.pair(n);

    /** Whose cx started a helper, on the organisation's board only: their round letter, 「由{name}发起」 / "Started by {name}", a name not in
     *  Chinese characters spaced off (Claude's "Started by Claude", the member's name for Claude's), from the people the board names. */
    const startedMark = (one) => {
      const who = board?.context?.board === "organization" && typeof one.startedBy === "string" ? (board.context.people ?? []).find((person) => person.person === one.startedBy) : undefined;
      if (who === undefined) return null;
      // A member the board gives no name is named by their letter.
      const name = who.name ?? who.letter;
      const words = zh() ? (/^[一-鿿]/.test(name) ? `由${name}发起` : `由 ${name} 发起`) : `Started by ${name}`;
      return h("span", { class: "hc-who", role: "img", title: words, "aria-label": words }, who.letter);
    };
    const h = (tag, attrs, ...children) => {
      const node = document.createElement(tag);
      for (const [key, value] of Object.entries(attrs ?? {})) {
        if (value === undefined || value === null || value === false) continue;
        if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
        else node.setAttribute(key, value === true ? "" : String(value));
      }
      for (const child of children.flat(Infinity)) if (child !== undefined && child !== null && child !== false) node.append(child);
      return node;
    };
    const icon = (...paths) => {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("class", "icon"); svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("aria-hidden", "true");
      for (const d of paths) { const path = document.createElementNS("http://www.w3.org/2000/svg", "path"); path.setAttribute("d", d); svg.append(path); }
      return svg;
    };
    const alertIcon = () => icon("M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z", "M12 8v5", "M12 16.4v.1");
    // The quote mark of 指令: main's 引用.
    const QUOTE = ["M10 6.5C7 7.5 5 9.8 5 13v4.5h5V13H7.2", "M19 6.5c-3 1-5 3.3-5 6.5v4.5h5V13h-2.8"];

    /** A file's front matter, one fact a line as JSON. */
    function factsOf(head) {
      const facts = {};
      for (const line of head.split(/\r?\n/)) {
        const at = line.indexOf(": ");
        if (at <= 0) continue;
        try { facts[line.slice(0, at)] = JSON.parse(line.slice(at + 2)); } catch { facts[line.slice(0, at)] = line.slice(at + 2); }
      }
      return facts;
    }
    /** A job's file read: its front matter and the task under it, and the helper it was handed to, `agent`; none is cx's general helper. */
    function readCard(file, raw) {
      const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(raw);
      if (match === null) return undefined;
      const facts = factsOf(match[1]);
      const at = Date.parse(facts.at), ended = Date.parse(facts.ended), since = Date.parse(facts.since);
      if (facts.kind !== "helper" || !Number.isFinite(at)) return undefined;
      const steps = Array.isArray(facts.steps) ? facts.steps.filter((one) => typeof one?.words === "string" && one.words !== "" && ["done", "now", "todo"].includes(one.state)) : [];
      const list = (value) => (Array.isArray(value) ? value.filter((one) => typeof one === "string" && one !== "") : []);
      return pressedAs({ file, raw, agent: typeof facts.agent === "string" && facts.agent !== "" ? facts.agent : GENERAL, name: String(facts.title ?? ""), face: Number.isInteger(facts.face) ? facts.face : 0, state: String(facts.state ?? "done"), at, ended: Number.isFinite(ended) ? ended : undefined, took: typeof facts.took === "number" ? facts.took : undefined, ran: typeof facts.ran === "number" ? facts.ran : 0, since: Number.isFinite(since) ? since : undefined, files: list(facts.files), reads: list(facts.reads), pieces: list(facts.pieces), steps, press: typeof facts.press === "string" ? facts.press : undefined, startedBy: typeof facts.startedBy === "string" ? facts.startedBy : undefined });
    }
    /**
     * A helper's file read (`agent-<name>.md`): its name and face in its head, the seller's instruction under it, a line a rule. The package
     * that brings the helper writes it; its name may be one for each language (`{ zh, en }`).
     */
    const GENERAL = "helper";
    const OURS = /-subagent-[A-Za-z0-9_-]+\.md$/, HELPER_FILE = /^agent-[A-Za-z0-9_-]+\.md$/, TASK_COPY = /^task-([A-Za-z0-9_-]{1,80})\.md$/;
    /** The helper a run is for, from its file's name, `<start>-<helper>-subagent-<run>.md` (cx Helpers' `runFile`); none for a name without it. */
    const RUN_NAMED = /^\d{8}-\d{6}-(.+)-subagent-[A-Za-z0-9_-]+\.md$/;
    const helperIn = (file) => { const named = RUN_NAMED.exec(file)?.[1]; if (named === undefined) return undefined; try { return decodeURIComponent(named); } catch { return undefined; } };
    function readHelper(file, raw) {
      const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n([\s\S]*))?$/.exec(raw);
      if (match === null) return undefined;
      const facts = factsOf(match[1]);
      if (facts.kind !== "agent" || typeof facts.agent !== "string" || facts.agent === "") return undefined;
      const rules = (match[2] ?? "").split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== "");
      const since = Date.parse(facts.since);
      const title = facts.title && typeof facts.title === "object" ? facts.title : undefined;
      return { file, agent: facts.agent, title: title ?? (typeof facts.title === "string" && facts.title !== "" ? facts.title : undefined), face: Number.isInteger(facts.face) ? facts.face : 0, since: Number.isFinite(since) ? since : undefined, rules };
    }
    /** A helper's name in the page's language: its file's, else cx's own words for the general helper, else the name pi-subagents knows it by. */
    const nameOf_ = (helper) => {
      const title = helper.title;
      if (title && typeof title === "object") return String((zh() ? title.zh : title.en) ?? title.en ?? title.zh ?? helper.agent);
      if (typeof title === "string" && !(helper.agent === GENERAL && title === GENERAL)) return title;
      return helper.agent === GENERAL ? w().general : helper.agent;
    };

    // The time a helper ran is its runs' own: what its earlier runs took, and its present run from the start pi-subagents gave it; paused, it stands.
    const ran = (card) => card.ran + ((card.state === "working" || card.state === "waiting") && card.since !== undefined ? Math.max(0, Math.floor((Date.now() - card.since) / 1000)) : 0);

    /**
     * A card as the seller's press leaves it, while the press waits in its file for the package to do: paused, at work again, stopped, or
     * gone. The package writes the card again once it is done, and the card is then drawn as the run stands.
     */
    function pressedAs(one) {
      if (one.press === "pause" && (one.state === "working" || one.state === "waiting")) return { ...one, state: "paused", ran: ran(one), since: undefined };
      if (one.press === "resume" && one.state === "paused") return { ...one, state: "working", since: Date.now() };
      if (one.press === "stop" && atWork(one)) return { ...one, state: "stopped", ended: Date.now(), ran: ran(one), since: undefined };
      return one;
    }

    const NS = "http://www.w3.org/2000/svg";
    const draft = (markup) => { const svg = document.createElementNS(NS, "svg"); svg.setAttribute("viewBox", "0 0 16 16"); svg.setAttribute("aria-hidden", "true"); svg.innerHTML = markup; return svg; };
    /** A step's mark: a filled tick, the build's ring, a dashed round, a round with two bars where it was paused, a round with a bar where it was cut off. */
    function stepMark(state) {
      if (state === "now") return h("span", { class: "hc-spin", "aria-hidden": "true" });
      if (state === "done") return draft('<circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M4.8 8.3l2.2 2.2 4.2-4.6" fill="none" stroke="var(--raised)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>');
      if (state === "held") return draft('<circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M6.4 5.6v4.8M9.6 5.6v4.8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>');
      if (state === "cut") return draft('<circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M5.2 8h5.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>');
      return draft('<circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-dasharray="2.4 2.2"/>');
    }
    /** A step as its card stands: the one in work held while the helper is paused or waits, and cut off once it ended, done or not, while the step was still in work. */
    const stepAs = (card, state) => state !== "now" ? state : card.state === "paused" || card.state === "waiting" ? "held" : card.state === "working" ? "now" : "cut";
    function stepsOf(one) {
      if (one.steps.length === 0) return null;
      return h("ol", { class: "hc-steps" }, one.steps.map((step) => {
        const state = stepAs(one, step.state);
        return h("li", { "data-step": state }, h("span", { class: "hc-step-mark" }, stepMark(state)), h("span", { dir: "auto" }, step.words, h("span", { class: "unseen" }, zh() ? `（${w().step[state]}）` : ` (${w().step[state]})`)));
      }));
    }

    /** The cards as last read, by file, each with the time its file had then. */
    const cards = new Map();
    /** The helpers as last read, by name, each with the time its file had then. */
    const helpers = new Map();
    /** What the seller has open on a card: its name's field. */
    const naming = new Set();
    /** What the seller has open on a card besides: the question before a stop, the message box, and the line once a message went. */
    const asking = new Set();
    const saying = new Set();
    const notes = new Set();
    /** The helpers whose instruction the seller opened past its first two lines. */
    const rulesOpen = new Set();
    /** Each card's message box, the board's own, kept while the page draws again so its words stay. */
    const boxes = new Map();
    const said = h("span", { class: "unseen", role: "status", id: "said" });
    page.after(said);
    let sayTimer;
    const say = (words) => { clearTimeout(sayTimer); said.textContent = ""; sayTimer = setTimeout(() => { said.textContent = words; }, 50); };
    /** What a press said at once, taken back where the press did not go through: the line under its row says what did. */
    const hush = () => { clearTimeout(sayTimer); said.textContent = ""; };
    /**
     * The jobs and the task rows whose last press did not go through: file → whether its line was drawn. The line is drawn under the row,
     * an alert where it is first drawn, until the row's next press or a read that finds its card changed (`task-row.js` `failedLine` for a
     * task row); a row not drawn keeps it until it is, and the reader hears it at once.
     */
    const jobFailed = new Map(), tkFailed = new Map();
    /** Each refusal's read count: only a read begun after it, which finds the card changed, takes its line away. */
    const failedAt = new Map();
    /** A refusal: its line under its row; a row not drawn now (its line not yet drawn) is said at once, its line kept for when it is. */
    const refusedOn = (failed, file) => {
      failed.set(file, false);
      failedAt.set(file, reads);
      draw();
      if (failed.get(file) === false) say(rows.words().notDone);
    };
    /** A row pressed again: its line goes. */
    const pressedAgain = (failed, file) => { failed.delete(file); failedAt.delete(file); };
    /** A read found this row's card changed: its line goes where the read began after the refusal. */
    const changedSince = (failed, file, mine) => { const since = failedAt.get(file); if (since !== undefined && mine > since) pressedAgain(failed, file); };
    /** A file of the 帮手 tab as the board's calls name it: by its path on the module's own page, with the tab's name on another's. */
    const at = (file) => (tab === undefined ? file : { tab, file });

    /** A time since in the build's own words: seconds under a minute, then minutes, then hours and minutes. */
    const span = (seconds) => seconds < 60 ? w().seconds(Math.max(1, Math.floor(seconds))) : seconds < 3600 ? w().minutes(Math.floor(seconds / 60)) : w().hoursMinutes(Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60));
    const clock = (ms) => { const at = new Date(ms); return `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`; };
    const atWork = (card) => card.state === "working" || card.state === "waiting" || card.state === "paused";

    /** The line that says how it stands or how it ended. */
    function nowLine(card) {
      const end = card.ended ?? card.at;
      if (card.state === "working") return [h("span", { class: "kit-working" }, w().now.sent)];
      if (card.state === "waiting") return [w().waiting];
      if (card.state === "paused") return [w().paused];
      // A job kept from another day says its day, as the 后台任务 page says a run's (main's row time).
      if (card.state === "done") return [w().done(rows.rowTime(end), span(card.took ?? Math.round((end - card.at) / 1000)))];
      if (card.state === "stopped") return [w().stopped(rows.rowTime(end))];
      // A failed run says the task row's word for a failed run, so one state reads one way on the card and the row.
      return [alertIcon(), card.state === "timeout" ? w().limit(rows.rowTime(end)) : card.state === "failed" ? rows.words().didAt(rows.words().did.error, rows.rowTime(end)) : w().off];
    }

    /** A face: cx's figure, as the board hands it, in the card's two colours. At work it works, waiting or ended well it rests, ended badly it sleeps. */
    function face(card) {
      const fig = h("span", { class: "hc-fig" });
      const state = card.state === "working" ? "analysing" : card.state === "done" || card.state === "waiting" ? "ready" : "sleeping";
      // A board that hands no figure leaves the face's place empty; the card stands as it is.
      if (window.CxCharacter !== undefined) queueMicrotask(() => window.CxCharacter.mount(fig, { size: 28, state, motion: "auto" }));
      const [left, right] = pair(card.face);
      return h("span", { class: "hc-face", "aria-hidden": "true", "data-face": `${left}-${right}`, style: `--a: ${token(left)}; --b: ${token(right)};` }, fig);
    }
    /** The helper a job was handed to; one the tab holds no file for is drawn in the job's face. */
    const helperOf = (one) => helpers.get(one.agent) ?? { agent: one.agent, face: one.face, rules: [], file: undefined };
    /** A helper's face rests unless a job of it works. */
    const helperFace = (helper, jobs) => face({ face: helper.face, state: jobs.some((one) => one.state === "working") ? "working" : "done" });

    /**
     * Writes the seller's name into the card's file, read again first, so what the package wrote meanwhile stays. Until the write is
     * answered the field stands with the words typed, not to be changed; then the card draws the name the file holds: the new one, or,
     * where the board refused the read or the write, the one before, and the same name typed again is written.
     */
    async function rename(card, value, input) {
      const name = value.trim();
      if (name !== "" && name !== card.name) {
        input.readOnly = true;
        try {
          const raw = await board.read(at(card.file));
          const next = raw.replace(/^title: .*$/m, () => `title: ${JSON.stringify(name)}`);
          if (next !== raw) await board.write(at(card.file), next);
          const now = cards.get(card.file);
          if (now !== undefined) now.name = name;
        } catch { /* the name the file holds stands */ }
      }
      naming.delete(card.file);
      draw();
    }

    /**
     * Writes the seller's press into the card's file, read again first, for the package to do; the card is drawn as the press leaves it at
     * once. Where the board does not take the read or the write, the press did not happen: the card is drawn at once as it stood before it,
     * with main's line under it, and read again; a read may not come while a board that refused the press cannot be read either.
     */
    /** A card's file with the press in its head, in place of any it held: the task under the head is left as it is. */
    const withPress = (raw, press) => raw.replace(/^(---\r?\n)([\s\S]*?)(\r?\n---\r?\n)/, (_, open, head, close) =>
      `${open}${head.split(/\r?\n/).filter((line) => !line.startsWith("press: ")).join("\n")}\npress: ${JSON.stringify(press)}${close}`);
    /**
     * `land` puts the keyboard where the press sends it, after the press's own draw, and hands back that control. Refused, the keyboard
     * goes back to the key pressed, which `home` focuses, if it is still where the press sent it, or nowhere since that control went.
     */
    async function pressOn(one, press, back = () => {}, land = () => undefined, home = undefined) {
      const was = cards.get(one.file);
      if (press === "remove") cards.delete(one.file);
      else if (was !== undefined) cards.set(one.file, { ...pressedAs({ ...was, press }), modified: was.modified });
      pressedAgain(jobFailed, one.file);
      draw();
      const landed = land();
      try {
        const raw = await board.read(at(one.file));
        await board.write(at(one.file), withPress(raw, press));
        return true;
      } catch {
        // As the last whole read had it: a later read draws it again only where its file changed.
        if (was !== undefined) cards.set(one.file, was);
        const on = document.activeElement;
        const stays = landed !== undefined && (on === landed || ((on === null || on === document.body) && !landed.isConnected));
        back();
        hush();
        refusedOn(jobFailed, one.file);
        if (stays) home?.();
        read();
        return false;
      }
    }

    /** The message box for one card, the board's own: Enter sends, Escape closes it and keeps what was written. */
    function sayBox(one) {
      // One box a card: the board names its control in the board's language at each change of language, and the words stay in it.
      let box = boxes.get(one.file);
      if (box === undefined) {
        box = board.box({ placeholder: w().sayHere, control: { name: { zh: WORDS.zh.give, en: WORDS.en.give } }, send: async (words) => {
          const text = words.trim();
          if (text === "") return;
          // Where the board could not send now it puts the words in the chat's box instead (`drafted`): the card then says nothing went.
          const answer = await board.send(toCx(cards.get(one.file)?.name ?? one.name, text), { card: one.file, ...(tab === undefined ? {} : { tab }) });
          saying.delete(one.file);
          if (answer === "sent") notes.add(one.file);
          boxes.delete(one.file);
          draw();
          focusOn(one, '[data-act="tell"]');
          if (answer === "sent") say(w().sent);
        } });
        box.addEventListener("keydown", (event) => { if (event.key === "Escape") { event.preventDefault(); saying.delete(one.file); draw(); focusOn(one, '[data-act="tell"]'); } });
        boxes.set(one.file, box);
      }
      const field = box.querySelector("textarea, input");
      field?.setAttribute("aria-label", w().say(one.name));
      field?.setAttribute("placeholder", w().sayHere);
      field?.setAttribute("data-act", "say");
      return box;
    }
    const boxEnd = (one) => { const field = document.getElementById(one.file)?.querySelector('[data-act="say"]'); if (field) { field.focus({ preventScroll: true }); field.setSelectionRange?.(field.value.length, field.value.length); } };

    /** A page it read is an address; anything else it read is a file, by its path in cx's folder. */
    const isPage = (one) => /^https?:\/\//i.test(one);
    /** A file's box, as the board draws a file a page names: a press shows the file on a tab of the board, which the board does itself. */
    const fileBox = (path) => h("button", { type: "button", class: "file-ref", dir: "auto", "data-act": "file", "data-cx-file": path, "aria-label": w().fileOpen(path.split("/").at(-1)) },
      icon("M7 3.5h7l4 4v13H7z", "M14 3.5v4h4"), h("span", { class: "file-ref-name" }, path.split("/").at(-1)));
    /** A page by its address, without its scheme: it opens in a new tab of the browser, as a link in the chat does. */
    const pageLink = (address) => h("a", { class: "hc-page", "data-act": "page", href: address, target: "_blank", rel: "noopener noreferrer", title: address.replace(/^https?:\/\//i, "") },
      icon("M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z", "M3.5 12h17", "M12 3.5c2.7 2.3 2.7 14.7 0 17", "M12 3.5c-2.7 2.3-2.7 14.7 0 17"), h("span", { dir: "ltr" }, address.replace(/^https?:\/\//i, "")), h("span", { class: "unseen" }, w().newTab));
    const row = (one) => h("li", {}, isPage(one) ? pageLink(one) : fileBox(one));
    const turn = () => icon("M9.5 6l6 6-6 6");

    /**
     * What stands in the cards' place. One job whole (sheet 9's list page, grown to hold the job's head, keys and steps too), which a row
     * opens and a card's 参考资料 opens at its part; or one helper's finished jobs, which its card's folded line opens. A job opened from
     * that list goes back to it.
     */
    let view = null;
    function openJob(one, at) {
      view = { kind: "job", file: one.file, at, back: view?.kind === "list" ? view : null };
      draw(); land();
    }
    function openList(agent) {
      view = { kind: "list", agent, back: null };
      draw(); land();
    }

    /** What a helper wrote and read so far: up to three files on the card, past three two and the press to them all; what it read, one press. */
    function lists(one) {
      const folds = one.files.length > 3;
      return [
        one.files.length > 0 && h("ul", { class: "hc-files" }, (folds ? one.files.slice(0, 2) : one.files).map(row)),
        folds && h("button", { type: "button", class: "hc-quiet", "data-act": "all", onclick: () => openJob(one, "files") }, h("span", {}, w().allFiles(one.files.length)), turn()),
        one.reads.length > 0 && h("button", { type: "button", class: "hc-quiet", "data-act": "reads", onclick: () => openJob(one, "reads") }, h("span", {}, w().references(one.reads.length)), turn()),
      ];
    }

    /**
     * Back to where the seller came from, the keyboard on the press the seller came by and that press in view. The board scrolls outside
     * the page's frame and sizes the frame to the page's height after this draw; where the height is not the view's, the press is brought
     * into view again when the frame takes its new size. From a job opened from its helper's list, back to that list.
     */
    function leave() {
      const was = view;
      view = was?.back ?? null;
      const height = () => Math.ceil(document.documentElement.getBoundingClientRect().height);
      const before = height();
      draw();
      const host = was?.kind === "job" ? document.getElementById(was.file) : null;
      const agent = was?.kind === "list" ? was.agent : cards.get(was?.file)?.agent;
      const press = host ? host.querySelector(was.at === "reads" ? '[data-act="reads"]' : was.at === "files" ? '[data-act="all"]' : '[data-act="open"]') ?? host.querySelector("[data-act]")
        : agent !== undefined ? document.getElementById(`helper-${agent}`)?.querySelector('[data-act="jobs"]') : null;
      press?.focus({ preventScroll: true });
      press?.scrollIntoView({ block: "nearest" });
      if (height() !== before) window.addEventListener("resize", () => document.activeElement?.scrollIntoView({ block: "nearest" }), { once: true });
    }
    const leaveOnEscape = (event) => { if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); leave(); } };

    /** One piece's whole lists, in its view: the files it wrote, then what it read, pages before files, each under its heading. */
    function wholeLists(one) {
      const pages = one.reads.filter(isPage), opened = one.reads.filter((read) => !isPage(read));
      const part = (key, words, items) => items.length > 0 && h("section", { class: "hc-part", id: `part-${key}`, "aria-labelledby": `whole-${key}` },
        h("h3", { id: `whole-${key}`, tabindex: "-1" }, words(items.length)), h("ul", { class: "hc-files" }, items.map(row)));
      return [part("files", w().createdFiles, one.files), part("reads", w().references, [...pages, ...opened])];
    }
    /** The keyboard lands on the part the seller asked for, brought into view by the board's own scroll; else on the view's name at its top. */
    function land() {
      const at = view?.kind === "job" && (view.at === "reads" || view.at === "files") ? document.getElementById(`whole-${view.at}`) : null;
      if (at) { at.focus({ preventScroll: true }); at.scrollIntoView({ block: "start" }); return; }
      document.querySelector(".hc-back")?.scrollIntoView({ block: "start" });
      document.getElementById("whole-name")?.focus({ preventScroll: true });
    }

    /** The name fields open while the page draws again: each is put back as it stands, so its words, its caret and the keyboard stay. */
    let fields = new Map();
    function nameField(one) {
      const kept = fields.get(one.file);
      if (kept !== undefined) return kept;
      const input = h("input", { type: "text", class: "entry-field", dir: "auto", "aria-label": w().name, autocomplete: "off", value: one.name, "data-act": "name-field",
        onkeydown: (event) => {
          if (event.isComposing || input.readOnly) return;
          if (event.key === "Enter") { event.preventDefault(); input.dataset.settled = "1"; rename(one, input.value, input).then(() => focusOn(one, '[data-act="name"]')); }
          if (event.key === "Escape") { event.preventDefault(); input.dataset.settled = "1"; naming.delete(one.file); draw(); focusOn(one, '[data-act="name"]'); }
        },
        // Leaving the field keeps the new name, as the signed page does, and the seller's move lands: the keyboard goes on to where Tab
        // sent it, and a press that took the keyboard out does what was pressed, on the control drawn in its place. The page's own redraw
        // while a name is typed is no leaving.
        onblur: (event) => {
          if (input.dataset.settled || drawing) return;
          const to = event.relatedTarget, act = to?.dataset?.act, host = to?.closest?.(".hc-card, .hc-helper, .hc-all")?.id;
          const press = pressed;
          pressed = null;
          input.dataset.settled = "1";
          rename(one, input.value, input);
          if (press) { const now = document.getElementById(press.host)?.querySelectorAll(`[data-act="${press.act}"]`)[press.n]; now?.focus({ preventScroll: true }); now?.click(); }
          else if (act && host) document.getElementById(host)?.querySelector(`[data-act="${act}"]`)?.focus({ preventScroll: true });
        } });
      return input;
    }
    /** A piece's name: a press that turns it into its field, where the seller renames it (sheet 9). In its view it heads the view. */
    function nameOf(one, mode) {
      if (naming.has(one.file)) return nameField(one);
      const inView = mode === "view";
      return h(inView ? "h2" : mode === "open" ? "h4" : "h3", { class: "hc-name", id: inView ? "whole-name" : `${one.file}-name`, tabindex: inView ? "-1" : undefined, dir: "auto" },
        h("button", { type: "button", "data-act": "name", title: w().rename, "aria-label": w().named(w().rename, one.name), onclick: () => { naming.add(one.file); draw(); const input = document.getElementById(one.file)?.querySelector('[data-act="name-field"]'); input?.focus(); input?.select(); } }, one.name));
    }

    /** What the seller can do with a piece: write to it through cx while it works, is paused or ended with something to go on from; pause it
     *  at work and let a paused one go on; stop one at work after a question; remove one that is no longer at work. */
    function actsOf(one, says) {
      const hears = one.state === "working" || one.state === "paused" || one.state === "done" || one.state === "failed";
      const mark = (act, words, paths, onclick) => h("button", { type: "button", class: "hc-mark", "data-act": act, "aria-label": w().named(words, one.name), title: words, onclick }, icon(...paths));
      return [
        hears && h("button", { type: "button", class: "hc-mark", "data-act": "tell", "aria-label": w().say(one.name), title: w().tell, "aria-expanded": String(says),
          onclick: () => { notes.delete(one.file); if (saying.has(one.file)) { saying.delete(one.file); draw(); focusOn(one, '[data-act="tell"]'); } else { saying.add(one.file); draw(); boxEnd(one); } } }, icon("M5 6h14v10h-7.5L7.5 19.5V16H5z")),
        one.state === "working" && mark("pause", w().pause, ["M9 5.5v13", "M15 5.5v13"], () => { pressOn(one, "pause", undefined, () => focusOn(one, '[data-act="resume"]'), () => focusOn(one, '[data-act="pause"]')); say(w().paused); }),
        one.state === "paused" && mark("resume", w().resume, ["M8 5.5v13l10.5-6.5z"], () => { pressOn(one, "resume", undefined, () => focusOn(one, '[data-act="pause"]'), () => focusOn(one, '[data-act="resume"]')); }),
        atWork(one) && mark("stop", w().stop, ["M6.5 6.5h11v11h-11z"], () => { asking.add(one.file); draw(); focusOn(one, '[data-act="keep"]'); }),
      ];
    }
    /** A piece removed: the keyboard on what now stands in its place, or, from its view, back where the seller came from. */
    // Pressed in the opened job alone (its × moved there with its word, ruled 2026-12-10: on the list, what its remove would remove was unclear): back to the list it
    // was opened from, the keyboard on the row that now stands in its place, else the one before; from the card, or with none left, on the
    // card's folded line, else the card's first key.
    function removeJob(one) {
      const before = view;
      const back = view?.kind === "job" && view.file === one.file ? view.back ?? null : view;
      const listed = back?.kind === "list" ? pastOf(one.agent) : [];
      const at = listed.findIndex((each) => each.file === one.file);
      view = back;
      // Refused, the job comes back where it was pressed, the keyboard on its remove key, the line under it; unless the seller moved on.
      // The press's own draw may close a list it emptied: the view as it stands then is the one the seller has not left.
      let left;
      void pressOn(one, "remove", () => { if (view === left) view = before; }, () => {
        left = view;
        const rows = [...page.querySelectorAll(".hc-all .hc-run")];
        const next = rows[Math.min(Math.max(at, 0), rows.length - 1)]?.querySelector('[data-act="open"]');
        const card = document.getElementById(`helper-${one.agent}`);
        const to = next ?? card?.querySelector('[data-act="jobs"]') ?? card?.querySelector("[data-act]") ?? page.querySelector('[data-act="back"], .hc-helper [data-act], .board-empty') ?? undefined;
        to?.focus({ preventScroll: true });
        return to;
      }, () => landStopped(one));
      say(w().unlisted);
    }
    /** A helper's finished jobs, newest first, as its list draws them. */
    const pastOf = (agent) => [...cards.values()].filter((one) => one.agent === agent && !atWork(one)).sort((a, b) => b.at - a.at || (a.file < b.file ? 1 : -1));

    /**
     * One piece of work, drawn three ways. `open`: at work on its helper's card, as sheet 9 drew a card at work, the helper's face
     * standing for it. `row`: a line on its
     * helper's card or list, its name over how it stands, the two one press into its view. `view`: in a view of its own.
     */
    function job(one, mode) {
      const hears = one.state === "working" || one.state === "paused" || one.state === "done" || one.state === "failed";
      const asks = asking.has(one.file) && atWork(one);
      const says = saying.has(one.file) && hears && !asks;
      const age = atWork(one) ? h("span", { class: "hc-age", "data-age": one.file, "aria-label": w().ran(span(ran(one))) }, span(ran(one))) : null;
      const now = h(mode === "row" ? "span" : "p", { class: "hc-now", id: mode === "row" ? `${one.file}-now` : undefined }, startedMark(one), h("span", { class: "hc-line" }, nowLine(one)), age);
      const acts = h("div", { class: "hc-acts" }, actsOf(one, says));
      const ask = asks && h("div", { class: "hc-ask", role: "group", "aria-label": w().stopAsk(one.name), onkeydown: (event) => { if (event.key === "Escape") { event.preventDefault(); asking.delete(one.file); draw(); focusOn(one, '[data-act="stop"]'); } } },
        h("p", {}, w().stopAsk(one.name)), h("div", {},
          h("button", { type: "button", "data-act": "keep", onclick: () => { asking.delete(one.file); draw(); focusOn(one, '[data-act="stop"]'); } }, w().cancel),
          h("button", { type: "button", "data-act": "stop-yes", onclick: () => { asking.delete(one.file); saying.delete(one.file); notes.delete(one.file); pressOn(one, "stop", undefined, () => landStopped(one), () => focusOn(one, '[data-act="stop"]')); say(w().stopped(clock(Date.now()))); } }, w().stop)));
      const note = notes.has(one.file) && !says && h("p", { class: "hc-note" }, w().sent);
      const bad = badLine(one);
      const box = says && sayBox(one);
      // Work given to a helper at work goes into the same stretch: its name stands under the first piece's.
      const more = one.pieces.length > 1 && h("span", { class: "hc-part", id: `${one.file}-more` }, one.pieces.slice(1).map((name) => h("span", { class: "hc-run-name", dir: "auto", title: name }, name)));
      const label = naming.has(one.file) ? { "aria-label": one.name } : { "aria-labelledby": mode === "view" ? "whole-name" : `${one.file}-name` };
      if (mode === "row") {
        return h("li", { class: "hc-card hc-run", id: one.file, "data-state": one.state },
          h("div", { class: "hc-top" }, h("button", { type: "button", class: "hc-open", "data-act": "open", "aria-labelledby": `${one.file}-name ${one.file}-more`, "aria-describedby": `${one.file}-now`, onclick: () => openJob(one) }, h("span", { class: "hc-run-name", id: `${one.file}-name`, dir: "auto", title: one.name }, one.name), more, now), acts),
          ask, bad, box, note);
      }
      const top = h("div", { class: "hc-top" }, nameOf(one, mode), acts);
      if (mode === "view") return h("article", { class: "hc-card hc-whole", id: one.file, "data-state": one.state, ...label }, h("div", { class: "hc-head" }, face({ face: helperOf(one).face, state: one.state }), h("div", { class: "hc-id" }, top, more, now)), ask, bad, stepsOf(one), wholeLists(one), box, note);
      return h("section", { class: "hc-card hc-job", id: one.file, "data-state": one.state, ...label }, top, more, now, ask, bad, stepsOf(one), lists(one), box, note);
    }
    /** The line under a job whose last press did not go through, in the task rows' form (`.tk-bad`): an alert once, then drawn plain. */
    function badLine(one) {
      const said = jobFailed.get(one.file);
      if (said === undefined) return null;
      jobFailed.set(one.file, true);
      return h("p", { class: "tk-bad", role: said ? undefined : "alert" }, rows.words().notDone);
    }

    // ---- 「定时任务」 on a helper's card ----
    /**
     * The tasks a helper runs: the 后台任务 page's row (`task-row.js`, cx-schedule's, taken in whole above), fitted to a card, for each copy
     * cx Helpers keeps of a task card that names a helper as its `runner` (`task-<id>.md`). A copy is drawn here alone; its keys call the
     * scheduler's `/cron run|enable|disable|delete <id>`, and the copy follows the card cx-schedule's watch of the scheduler's folder writes.
     * With 定时任务 not installed there is no copy and no block.
     */
    const tkTasks = new Map(), tkCalling = new Map(), tkAnswered = new Map();
    /** Whether the board lets the page call a command; one that cannot leaves the rows without keys. */
    let tkKeyed = typeof board?.command === "function";
    const tkAsking = new Set(), tkOpen = new Set(), tkEvery = new Set(), tkGone = new Set();
    const tkFocus = (one, selector) => document.getElementById(one.file)?.querySelector(selector)?.focus({ preventScroll: true });
    const VERBS = { run: "run", on: "enable", off: "disable", delete: "delete" };
    const tkRefused = (error) => { if (error?.message === "unavailable") tkKeyed = false; };
    /**
     * A press: the scheduler's command at the press itself, since the board refuses a command a page makes later than a press; pi runs a
     * row's commands in the order they come. A row takes each press as it comes and is drawn with each press out over its copy; answered,
     * drawn as the next read finds it; refused, the press leaves the row at once, which is drawn as the last whole read had it, with main's
     * line under it.
     */
    async function tkPress(one, press) {
      if (!tkKeyed) return false;
      const mine = { press, done: false };
      tkCalling.set(one.file, [...(tkCalling.get(one.file) ?? []), mine]);
      pressedAgain(tkFailed, one.file);
      draw();
      let granted = true;
      try { await board.command("cron", `${VERBS[press]} ${one.id}`); } catch (error) { granted = false; tkRefused(error); }
      if (!granted) {
        // What the press said at once (▶'s 正在运行) did not happen: the line under the row says what did.
        hush();
        const left = (tkCalling.get(one.file) ?? []).filter((each) => each !== mine);
        if (left.length === 0) tkCalling.delete(one.file); else tkCalling.set(one.file, left);
        refusedOn(tkFailed, one.file);
        return false;
      }
      if (granted && press === "delete") tkGone.add(one.file);
      mine.done = true;
      tkAnswered.set(one.file, reads);
      await read();
      return granted;
    }
    const rows = window.cxTaskRow({ h, icon, zh, state: { asking: tkAsking, open: tkOpen, every: tkEvery, calling: tkCalling, failed: tkFailed }, keyed: () => tkKeyed,
      press: (one, press) => tkPress(one, press), draw: () => draw(), focusOn: tkFocus, say, page, context: () => board?.context,
      fit: "card", prefix: "tk-", level: "h5", within: (one) => document.getElementById(`tasks-${one.runner}`)?.closest("section") ?? null,
      none: (one) => document.getElementById(`helper-${one.runner}`)?.querySelector("[data-act]") ?? null });
    /** A helper's 「定时任务」: the tasks whose `runner` is this helper, as the 后台任务 page lists them, under the card's own heading. */
    const tasksOf = (agent) => [...tkTasks.values()].filter((one) => one.runner === agent && !tkGone.has(one.file));
    function tkBlock(helper) {
      const shown = tasksOf(helper.agent).map((one) => rows.shown(one));
      if (shown.length === 0) return null;
      const id = `tasks-${helper.agent}`;
      return h("section", { class: "hc-tasks", "aria-labelledby": id },
        h("div", { class: "hc-rules-head" }, h("h4", { class: "hc-rules-name", id }, rows.words().schedule)),
        // On another package's page the card says when its tasks run, in the words signed for it; the 帮手 page does not.
        tab !== undefined && h("p", { class: "hc-note" }, w().tasksLine),
        h("ul", { class: "bp-rows" }, rows.sorted(shown).map((one) => rows.row(one))));
    }


    /**
     * A helper's card: its face and name; its instruction; the scheduled tasks that name it (「定时任务」, drawn as the 后台任务 page draws
     * them); the job it has at work, one; and the jobs it finished, one line that opens them as a list. The parts that change least stand
     * first, so a job starting or ending moves nothing above it.
     */
    function helperCard({ helper, jobs }) {
      const going = jobs.filter(atWork), past = jobs.filter((one) => !atWork(one));
      const later = unreadOf(helper.agent), done = past.filter((one) => one.state === "done").length + later;
      const id = `helper-${helper.agent}`;
      return h("li", {}, h("article", { class: "entry hc-helper", id, "data-agent": helper.agent, "data-state": jobs.some((one) => one.state === "working") ? "working" : going.length > 0 ? "going" : "rest", "aria-labelledby": `${id}-name` },
        h("div", { class: "hc-head" }, helperFace(helper, jobs), h("div", { class: "hc-id" }, h("div", { class: "hc-top" }, h("h3", { class: "hc-name", id: `${id}-name`, dir: "auto" }, nameOf_(helper))))),
        rulesPart(helper),
        tkBlock(helper),
        going.length > 0 && h("div", { class: "hc-going" }, going.map((one) => job(one, "open"))),
        past.length + later > 0 && h("div", { class: "hc-ended" }, h("button", { type: "button", class: "hc-quiet", "data-act": "jobs", onclick: () => openList(helper.agent) }, h("span", {}, w().ended(done, past.length + later - done)), turn()))));
    }
    /**
     * 指令: a heading, the rules one a line, and one quote key for the whole, the quote titled by the helper. Up to three lines whole; past
     * three the first two and one press (「查看其余 N 项」) that brings the rest in place, the keyboard on the first of them. With none,
     * 「未设置指令」, which the key quotes. The words are quoted from the helper's own file, a card of this tab, titled by its name.
     */
    let landRule = null;
    function rulesPart(helper) {
      // A helper whose file the tab lists but has not answered has instructions not yet known: none are drawn. One the tab holds no file
      // for, as a job from before helpers had files, says 「未设置指令」, as a file that holds none does.
      if (helper.file === undefined && (inTab === undefined || inTab.has(`agent-${helper.agent}.md`))) return null;
      const all = helper.rules;
      const folds = !rulesOpen.has(helper.agent) && all.length > 3;
      const lines = (folds ? all.slice(0, 2) : all).map((words, n) => h("li", { class: "hc-rule", "data-rule": String(n), dir: "auto", ...(landRule === helper.agent && n === 2 ? { tabindex: "-1" } : {}) }, words));
      const title = w().ruleTitle(nameOf_(helper));
      const id = `rules-${helper.agent}`;
      return h("section", { class: "hc-rules", "aria-labelledby": id },
        h("div", { class: "hc-rules-head" }, h("h4", { class: "hc-rules-name", id }, w().rules),
          board?.context?.quote !== false && typeof board?.quote === "function" && h("button", { type: "button", class: "hc-mark", "data-act": "quote", "aria-label": w().named(w().quote, title), title: w().quote,
            onclick: () => void Promise.resolve(board.quote({ text: all.length > 0 ? all.join("\n") : w().noRules, ...(helper.file !== undefined ? { card: helper.file, ...(tab === undefined ? {} : { tab }), title: nameOf_(helper) } : { title }) })).catch(() => {}) }, icon(...QUOTE))),
        lines.length > 0 ? h("ul", { class: "hc-rules-list" }, lines, folds && h("li", {}, h("button", { type: "button", class: "hc-quiet", "data-act": "rest",
          onclick: () => { rulesOpen.add(helper.agent); landRule = helper.agent; draw(); landRule = null; document.getElementById(id)?.closest(".hc-rules")?.querySelector('[data-rule="2"]')?.focus({ preventScroll: true }); } },
          h("span", {}, w().more(all.length - 2)))))
          : h("p", { class: "hc-rules-none" }, w().noRules));
    }

    /**
     * One helper's finished jobs, in a view of its own: the way back, the helper, then the card's folded line as the list's heading and a
     * row a job, newest first, each opening that job. The one at work stands on the card.
     */
    function listView({ helper, jobs }) {
      const past = jobs.filter((one) => !atWork(one));
      const later = unreadOf(helper.agent), done = past.filter((one) => one.state === "done").length + later;
      return h("div", { class: "hc-all", id: `list-${helper.agent}`, onkeydown: leaveOnEscape },
        h("div", { class: "hc-back" }, h("button", { type: "button", class: "hc-quiet", "data-act": "back", onclick: leave }, w().back(tab === undefined ? w().page : nameOf_(helper)))),
        h("div", { class: "hc-head" }, helperFace(helper, jobs), h("div", { class: "hc-id" }, h("h2", { class: "hc-name", id: "whole-name", tabindex: "-1", dir: "auto" }, nameOf_(helper)))),
        h("section", { "aria-labelledby": `ended-${helper.agent}` }, h("h3", { id: `ended-${helper.agent}` }, w().ended(done, past.length + later - done)), h("ul", { class: "hc-runs" }, past.map((one) => job(one, "row")))));
    }
    /** One job in a view of its own: the way back, then the job, whole. */
    function jobView(one) {
      const from = view?.back?.kind === "list" || tab !== undefined ? nameOf_(helperOf(one)) : w().page;
      return h("div", { class: "hc-all", id: `view-${one.file}`, "data-state": one.state, onkeydown: leaveOnEscape },
        h("div", { class: "hc-back" }, h("button", { type: "button", class: "hc-quiet", "data-act": "back", onclick: leave }, w().back(from))), job(one, "view"),
        // The × of each finished job, here with its word; the files it wrote stay.
        !atWork(one) && h("div", { class: "hc-unlist" }, h("button", { type: "button", class: "hc-quiet", "data-act": "remove", "aria-label": w().named(w().unlist, one.name),
          onclick: () => removeJob(one) }, icon("M6.5 6.5l11 11", "M17.5 6.5l-11 11"), h("span", {}, w().unlist))));
    }

    /** The keyboard on a control of the job's: the control, where it stands. */
    const focusOn = (one, selector) => { const to = document.getElementById(one.file)?.querySelector(selector) ?? undefined; to?.focus({ preventScroll: true }); return to; };
    /** A job stopped leaves the card for the folded line: the keyboard goes there, or, in its view, to the view's removal. */
    const landStopped = (one) => {
      const to = (view?.kind === "job" && view.file === one.file ? page.querySelector('.hc-unlist [data-act="remove"]') : null)
        ?? document.getElementById(`helper-${one.agent}`)?.querySelector('[data-act="jobs"]') ?? document.getElementById(one.file)?.querySelector("[data-act]") ?? undefined;
      to?.focus({ preventScroll: true });
      return to;
    };

    /**
     * The helpers as the page draws them: each with its jobs, at work first and then newest first. A helper stands where it has a job or an
     * instruction; a copy of a task stands on its helper's card alone, and stands no helper up.
     */
    function groupsNow() {
      const byAgent = new Map();
      for (const one of cards.values()) { if (!byAgent.has(one.agent)) byAgent.set(one.agent, []); byAgent.get(one.agent).push(one); }
      for (const one of unread.values()) if (!byAgent.has(one.agent)) byAgent.set(one.agent, []);
      const out = [];
      for (const agent of new Set([...helpers.keys(), ...byAgent.keys(), ...(only !== undefined && tasksOf(only).length > 0 ? [only] : [])])) {
        const helper = helpers.get(agent) ?? helperOf({ agent, face: byAgent.get(agent)?.[0]?.face ?? 0 });
        const jobs = (byAgent.get(agent) ?? []).sort((a, b) => Number(atWork(b)) - Number(atWork(a)) || b.at - a.at || (a.file < b.file ? 1 : -1));
        if (only !== undefined ? agent !== only : jobs.length === 0 && unreadOf(agent) === 0 && helper.rules.length === 0) continue;
        out.push({ helper, jobs });
      }
      // In the order the helpers came (the time their file says; else their earliest job): a card never changes its place as work comes
      // and goes (sheet 9, 「卡片从不换顺序」).
      const came = (group) => group.helper.since ?? Math.min(...group.jobs.map((one) => one.at), Infinity);
      return out.sort((a, b) => came(a) - came(b) || (a.helper.agent < b.helper.agent ? -1 : 1));
    }

    /** The page drawn from the cards: a card a helper, one list in the order the helpers came, two or three columns where the page is wide. */
    function cardsPage(groups) {
      if (only !== undefined) return groups.length === 0 ? [] : h("ul", { class: "hc-list", "data-n": "1" }, groups.map(helperCard));
      return groups.length === 0 ? h("p", { class: "board-empty", tabindex: "-1" }, w().empty) : h("ul", { class: "hc-list hc-helpers", "data-n": String(groups.length) }, groups.map(helperCard));
    }

    let drawing = false;
    function draw() {
      drawing = true;
      const focused = document.activeElement;
      const host = focused?.closest?.(".hc-card, .hc-helper, .hc-all");
      const held = host && page.contains(host) ? { file: host.id, part: focused.closest(".hc-part")?.id ?? "", act: focused.dataset.act, rule: focused.dataset.rule, task: focused.closest(".tk-row")?.id, key: focused.dataset.cxFile ?? focused.getAttribute("href") ?? focused.id } : undefined;
      fields = new Map([...page.querySelectorAll('[data-act="name-field"]')].filter((input) => naming.has(input.closest(".hc-card")?.id)).map((input) => [input.closest(".hc-card").id, input]));
      const caret = held?.act === "name-field" || held?.act === "say" ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : undefined;
      // With the last job removed the keyboard is on the empty line, which no card or view holds; the next draw (the board's
      // answer, a moment later) puts it on the new line, so it stays where the seller is and the next Tab goes on from there.
      const empty = !held && page.contains(focused) && focused?.classList?.contains("board-empty");
      const groups = groupsNow();
      if (view?.kind === "job" && !cards.has(view.file)) view = view.back ?? null;
      if (view?.kind === "list" && !groups.some((group) => group.helper.agent === view.agent && (group.jobs.some((one) => !atWork(one)) || unreadOf(view.agent) > 0))) view = null;
      page.replaceChildren(...[view?.kind === "job" ? jobView(cards.get(view.file)) : view?.kind === "list" ? listView(groups.find((group) => group.helper.agent === view.agent)) : cardsPage(groups)].flat());
      if (held && !naming.has(held.file) && held.act !== "name-field" && held.act !== "say") (findHeld(held) ?? (view ? document.getElementById("whole-name") : null))?.focus({ preventScroll: true });
      if (empty) (page.querySelector(".board-empty") ?? page.querySelector("[data-act]"))?.focus({ preventScroll: true });
      for (const act of ["name-field", "say"]) if (held?.act === act && (act === "say" ? saying : naming).has(held.file)) { const input = document.getElementById(held.file)?.querySelector(`[data-act="${act}"]`); input?.focus({ preventScroll: true }); if (caret !== undefined) input?.setSelectionRange(caret[0], caret[1]); }
      fields = new Map();
      drawing = false;
      watchEnd();
    }

    /**
     * The control the keyboard was on, drawn again: the same file or page by what it holds and the part of the list it is in, a file both
     * written and read standing in each, else the same press. A file box that gave its place to the press to the whole list, as a fourth
     * file comes, hands the keyboard to that press. A rule the keyboard was on, by its place.
     */
    function findHeld(held) {
      const host = document.getElementById(held.file);
      if (!host) return undefined;
      if (held.rule !== undefined) return host.querySelector(`[data-rule="${held.rule}"]`) ?? undefined;
      // A scheduled task's key, on the same task wherever its row stands.
      if (held.task !== undefined && held.act) return document.getElementById(held.task)?.querySelector(`[data-act="${held.act}"]`) ?? undefined;
      const same = [...host.querySelectorAll(held.act ? `[data-act="${held.act}"]` : "[id]")].find((one) => (one.dataset.cxFile ?? one.getAttribute("href") ?? one.id) === held.key && (one.closest(".hc-part")?.id ?? "") === held.part);
      if (same) return same;
      if (held.act === "file") return host.querySelector('[data-act="all"]') ?? undefined;
      return held.act ? host.querySelector(`[data-act="${held.act}"]`) ?? undefined : undefined;
    }

    // The control on a card a pointer is pressing, until its click or a key: what a name's field hands the press on to.
    let pressed = null;
    window.addEventListener("pointerdown", (event) => {
      const to = event.target.closest?.("[data-act]"), host = to?.closest(".hc-card, .hc-helper, .hc-all");
      pressed = to && host && to.dataset.act !== "name-field" ? { act: to.dataset.act, host: host.id, n: [...host.querySelectorAll(`[data-act="${to.dataset.act}"]`)].indexOf(to) } : null;
    }, true);
    for (const kind of ["click", "keydown", "pointercancel"]) window.addEventListener(kind, () => { pressed = null; }, true);

    /**
     * Reads the tab: each job, helper or task copy whose file is new or changed is read again; a card the seller is naming keeps its field
     * until it is left. A task row pressed is drawn pressed until the first read begun after its press was answered.
     */
    let reading = Promise.resolve();
    /** The files the tab's last list named; none before a list has answered. */
    let inTab;
    let waiting = null;
    let reads = 0;
    /**
     * A read that fails, its list or a file it needs, arms one timer if none is armed, and it reads again AGAIN_MS later; a whole read
     * disarms it. Every ask (the opening, an answer, the board's word that the files changed) starts a read or waits on the next, so only a
     * failed read leaves the page short. One list and a read of each file are each a job of their own on the computer, bounded at 10 s
     * there: a few seconds apart, a computer that answers slowly is not asked faster than it answers.
     */
    const AGAIN_MS = 3000;
    let again = null;
    const arm = () => { again ??= setTimeout(() => { again = null; read(); }, AGAIN_MS); };
    /**
     * What is read, and when. At the open each helper's newest `AT_OPEN` runs, by their last write, are read: they hold the one at work, a
     * paused one, and the newest finished. Its older runs are counted from the tab's list as finished, by the helper their file's name
     * gives (`helperIn`), and read only when its folded line is pressed, `AT_OPEN` more each time the end of its list comes into view. A
     * run whose file was named before the helper was in its name is read at the open, as every run was: their number is what stood when
     * the name changed (0.18.0), and it only falls as the seller removes them. The board is asked at most `AT_ONCE` at a time.
     */
    const AT_OPEN = 8, AT_ONCE = 8;
    /** How many of each helper's newest runs are read: `AT_OPEN`, and more as its list is read on. */
    const reach = new Map();
    /** The runs the list names and the page has not read, by file, each with its helper: counted as finished until read. */
    const unread = new Map();
    const unreadOf = (agent) => { let n = 0; for (const one of unread.values()) if (one.agent === agent) n += 1; return n; };
    /** Each ask in its turn, at most `AT_ONCE` out at once, in the order given. */
    const inTurn = async (asks) => {
      let next = 0;
      await Promise.all(Array.from({ length: Math.min(AT_ONCE, asks.length) }, async () => { while (next < asks.length) await asks[next++](); }));
    };
    /** The end of a helper's list in view, while it has runs not read: the next `AT_OPEN` of them are read, and drawn under it. */
    const ends = typeof IntersectionObserver === "function" ? new IntersectionObserver((seen) => {
      if (view?.kind !== "list" || !seen.some((one) => one.isIntersecting) || unreadOf(view.agent) === 0) return;
      reach.set(view.agent, (reach.get(view.agent) ?? AT_OPEN) + AT_OPEN);
      read();
    }) : undefined;
    function watchEnd() {
      ends?.disconnect();
      if (view?.kind !== "list" || unreadOf(view.agent) === 0) return;
      const end = page.querySelector(".hc-all .hc-runs > li:last-child") ?? page.querySelector(".hc-all h3");
      if (end) ends?.observe(end);
    }
    const read = () => (reading = reading.then(async () => {
      const mine = ++reads;
      let listed;
      // A list not read keeps the card as drawn, each press out still over its task.
      try { listed = await board.list(tab === undefined ? undefined : { tab }); } catch { arm(); return; }
      // A file not read keeps what was last read of it, so the rest are drawn; the read is not whole.
      let missed = false;
      const own = listed.filter((one) => !one.file.includes("/"));
      inTab = new Set(own.map((one) => one.file));
      // Another package's page draws its own helper alone: another helper's runs are neither read nor counted there.
      const runs = own.filter((one) => OURS.test(one.file)).map((one) => ({ ...one, agent: helperIn(one.file) })).filter((one) => only === undefined || one.agent === undefined || one.agent === only);
      const newest = new Map();
      for (const one of runs) if (one.agent !== undefined) { if (!newest.has(one.agent)) newest.set(one.agent, []); newest.get(one.agent).push(one); }
      const reached = new Set();
      for (const [agent, theirs] of newest) for (const one of theirs.sort((a, b) => b.modified - a.modified || (a.file < b.file ? 1 : -1)).slice(0, reach.get(agent) ?? AT_OPEN)) reached.add(one.file);
      // A run is read where it is among its helper's newest, its name names no helper, it was read before (again, if it changed), or another tab shows it.
      const toRead = runs.filter((one) => one.agent === undefined || reached.has(one.file) || cards.has(one.file) || one.file === waiting);
      const readNow = new Set(toRead.map((one) => one.file));
      unread.clear();
      for (const one of runs) if (!readNow.has(one.file)) unread.set(one.file, { agent: one.agent });
      const want = new Map([...own.filter((one) => HELPER_FILE.test(one.file)), ...toRead].map((one) => [one.file, one]));
      // A task copy is drawn under its card's own name, `schedule-<id>.md`, as the 后台任务 page draws the card.
      const copies = new Map(own.flatMap((one) => { const id = TASK_COPY.exec(one.file)?.[1]; return id === undefined ? [] : [[`schedule-${id}.md`, one]]; }));
      let changed = false;
      for (const file of [...cards.keys()]) if (!want.has(file)) { cards.delete(file); changed = true; }
      for (const [agent, one] of [...helpers]) if (!want.has(one.file)) { helpers.delete(agent); changed = true; }
      for (const file of [...tkTasks.keys()]) if (!copies.has(file)) { tkTasks.delete(file); changed = true; }
      for (const file of tkGone) if (!copies.has(file)) tkGone.delete(file);
      const counted = [...unread.keys()].join("\n");
      if (counted !== lastCounted) { lastCounted = counted; changed = true; }
      await inTurn([
        ...[...copies].map(([file, listedOne]) => async () => {
          const had = tkTasks.get(file);
          if (had !== undefined && had.modified === listedOne.modified) return;
          let raw;
          try { raw = await board.read(at(listedOne.file)); } catch { missed = true; return; }
          const one = rows.readTask(file, raw);
          if (one === undefined || one.runner === undefined) return;
          tkTasks.set(file, { ...one, modified: listedOne.modified });
          if (had !== undefined) changedSince(tkFailed, file, mine);
          changed = true;
        }),
        ...[...want.values()].map((listedOne) => async () => {
          if (HELPER_FILE.test(listedOne.file)) {
            const had = [...helpers.values()].find((one) => one.file === listedOne.file);
            if (had !== undefined && had.modified === listedOne.modified) return;
            let raw;
            try { raw = await board.read(at(listedOne.file)); } catch { missed = true; return; }
            const one = readHelper(listedOne.file, raw);
            if (one === undefined) return;
            helpers.set(one.agent, { ...one, modified: listedOne.modified });
            changed = true;
            return;
          }
          const had = cards.get(listedOne.file);
          if (had !== undefined && had.modified === listedOne.modified) return;
          let raw;
          try { raw = await board.read(at(listedOne.file)); } catch { missed = true; return; }
          const one = readCard(listedOne.file, raw);
          if (one === undefined || one.press === "remove") { if (had !== undefined) { cards.delete(listedOne.file); changed = true; } return; }
          if (had !== undefined && naming.has(listedOne.file)) one.name = had.name;
          cards.set(listedOne.file, { ...one, modified: listedOne.modified });
          if (had !== undefined) changedSince(jobFailed, listedOne.file, mine);
          changed = true;
        }),
      ]);
      for (const [file, before] of [...tkAnswered]) {
        if (mine <= before) continue;
        tkAnswered.delete(file);
        const left = (tkCalling.get(file) ?? []).filter((each) => !each.done);
        if (left.length === 0) tkCalling.delete(file); else tkCalling.set(file, left);
        changed = true;
      }
      if (missed) arm(); else { clearTimeout(again); again = null; }
      if (changed || page.childElementCount === 0) draw();
      // A job a link asked for stays asked for through a read that missed it, and is read again with the next read.
      if (waiting !== null) { const file = waiting; if (cards.has(file) || [...helpers.values()].some((each) => each.file === file)) { waiting = null; focusOn_(file); } else if (!missed || !inTab.has(file)) waiting = null; }
    }));
    /** The unread runs as last counted, so a change in them alone draws again. */
    let lastCounted = "";
    /** A job or a helper another tab's page shows here (`show("helpers", { file })`, heard as `focus`): the job opened, or the helper's list. */
    function focusOn_(file) {
      const one = cards.get(file);
      if (one !== undefined) { view = null; openJob(one); return; }
      const helper = [...helpers.values()].find((each) => each.file === file);
      if (helper !== undefined) { view = null; openList(helper.agent); return; }
      // A run not read yet is read, then opened.
      if (unread.has(file)) { waiting = file; read(); }
    }

    if (board === undefined) { page.replaceChildren(h("p", { class: "board-empty" }, w().empty)); return true; }
    // On another package's page the board's word that files changed names each reached tab's; no list of files is anything at all.
    board.on("files", (given) => { if (tab === undefined || !Array.isArray(given?.files) || given.files.some((one) => one.tab === tab)) read(); });
    if (tab === undefined) {
      board.on("context", () => { root.lang = zh() ? "zh" : "en"; document.title = w().page; draw(); });
      board.on("focus", (file) => { if (cards.size === 0 && helpers.size === 0) waiting = file; else focusOn_(file); });
      root.lang = zh() ? "zh" : "en";
      document.title = w().page;
    } else board.on("context", () => draw());
    read();
    // How long each helper at work has run, and each task's run under way, kept up to the second.
    setInterval(() => {
      for (const one of cards.values()) if (one.state === "working" || one.state === "waiting") for (const at of page.querySelectorAll(`[data-age="${CSS.escape(one.file)}"]`)) { const words = span(ran(one)); if (at.textContent !== words) { at.textContent = words; at.setAttribute("aria-label", w().ran(words)); } }
      rows.tick(page);
    }, 1000);
    return true;
  };

  /**
   * The card as a part another plugin's page places by name: `<cx-subagents-helper-card agent="buy-box"></cx-subagents-helper-card>`, the
   * helper by the name pi-subagents knows it by, or none for every helper. It draws the first time the page puts it in the document,
   * reaching the 帮手 tab as `tab` names it, `helpers` where none is given; a later move of the element keeps what it holds.
   */
  const PART = "cx-subagents-helper-card";
  if (window.customElements !== undefined && window.customElements.get(PART) === undefined) {
    window.customElements.define(PART, class extends window.HTMLElement {
      connectedCallback() {
        if (this.dataset.drawn !== undefined) return;
        this.dataset.drawn = "";
        window.cxHelperCard({ where: this, agent: this.getAttribute("agent") ?? undefined, tab: this.getAttribute("tab") ?? "helpers" });
      }
    });
  }
})();
