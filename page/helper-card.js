/*
 * A helper's card, as the 帮手 page draws it: its face and name with the keys that act on it, what it has at work, the scheduled tasks it
 * runs, its instruction, and one line that opens what it did before; and the views a press opens in the cards' place. The package hands
 * it out as the part `cx-subagents-helper-card` (`comchatx.parts`), which the board puts on this package's own page too. It defines
 * `window.cxHelperCard(host)` and that element, and needs no other package's part.
 * A helper is one conversation that stays. What it does from starting to being idle again is one stretch, one file of the tab, which may
 * hold several pieces of work (`pieces`). Its scheduled tasks and background commands are cx-schedule's own parts, placed here.
 *
 * `host`: `where`, the element the module draws in and owns; `agent`, one helper by its name, or none for every helper (the 帮手 page);
 * `tab`, the 帮手 tab's name where the module stands on another package's page, none on its own. It answers false and draws nothing where
 * `tab` is given and the board does not name it among the tabs the page reaches; else true.
 */
(() => {
  "use strict";
  /**
   * A helper's face is a number: the next of 108 ordered pairs of eleven colours. The colours stand round a ring in an order in which
   * neighbours differ most; face n in the first round takes a colour and its neighbour, in the next round the colour two along, and so on.
   * Forest with sand, either way round, is left out: forest left and sand right is cx.
   */
  const RING = ["lake", "rust", "sand", "lilac", "cobalt", "olive", "mauve", "forest", "jade", "plum", "rose"];
  const OWN = new Set(["forest", "sand"]);
  const PAIRS = RING.slice(1).flatMap((_, round) => RING.map((left, at) => [left, RING[(at + 1 + round) % RING.length]])).filter((two) => !two.every((one) => OWN.has(one)));
  const token = (name) => (OWN.has(name) ? `var(--cx-${name})` : `var(--helper-${name})`);
  const pair = (n) => PAIRS[((n % PAIRS.length) + PAIRS.length) % PAIRS.length];
  const STYLE = `
  /* The outline of what ended with no result, as the app's theme names it: the one value the board does not hand a page. */
  :root, [data-theme="light"] { --bad-line: #D8A398; }
  [data-theme="dark"] { --bad-line: #714F46; }
  /* The faces' colours, as cx-schedule's task row has them for the same faces. */
  :root, [data-theme="light"] {
    --helper-lake: #2B85AA; --helper-plum: #792F67; --helper-lilac: #9478C4; --helper-cobalt: #274893; --helper-jade: #0D844C; --helper-rust: #6F2A00; --helper-mauve: #846375; --helper-rose: #C1628A; --helper-olive: #848F1E;
  }
  [data-theme="dark"] {
    --helper-lake: #66B6DB; --helper-plum: #AF609A; --helper-lilac: #C0AAEC; --helper-cobalt: #5077CA; --helper-jade: #72D699; --helper-rust: #B66946; --helper-mauve: #A7919C; --helper-rose: #FF99C2; --helper-olive: #A2AE44;
  }
  .tk-bad { flex: 0 0 100%; margin: var(--space-2) 0 0; color: var(--bad); font-size: var(--size-small); line-height: var(--leading-small); }
  .unseen { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
  .hc-list { display: flex; flex-direction: column; gap: var(--space-4); margin: 0; padding: 0; list-style: none; }
  /* On a wide board, columns of 40rem at the most, all as wide as one another; how many there are is the script's to say (WIDE). */
  .hc-columns { display: flex; align-items: flex-start; gap: var(--space-7); }
  .hc-columns > .hc-list { flex: 0 1 40rem; min-width: 0; }
  /* A helper at work is outlined as the chat's running step is, a stretch that ended with no result as the build outlines what failed. */
  .hc-card, .hc-helper { position: relative; }
  .hc-card[data-state="working"], .hc-helper[data-state="working"] { border-color: var(--live-edge); }
  .hc-card[data-state="failed"], .hc-card[data-state="timeout"], .hc-card[data-state="off"] { border-color: var(--bad-line); }
  /* One measure between a card's blocks, the kit's smaller one inside them and between the head and what its keys open. */
  :is(.entry.hc-helper, .hc-add > .entry) > * + *:not([hidden]) { margin-top: var(--space-6); }
  .entry.hc-helper > .hc-head + :is(.hc-ask, .tk-bad, .cx-box, .hc-note), .entry.hc-helper > .tk-bad + :is(.tk-bad, .cx-box, .hc-note) { margin-top: var(--space-5); }
  .entry.hc-helper > .hc-foot { padding-top: var(--space-4); border-top: 1px solid var(--line); }
  :is(.hc-card, .hc-helper, .hc-all, .hc-add) :is(button, a):focus-visible { outline: 2px solid var(--act); outline-offset: 2px; }
  :is(.hc-card, .hc-add) .entry-field:focus-visible { outline: 2px solid var(--act); outline-offset: -2px; }

  /* The head: the face, and beside it the name's line, with 发消息 and ⋮ always at the same place, over the line that says how the helper
     stands, with 暂停 or 继续 and 停止 at its end. How long it has run stands before those keys, not after the state: beside 已暂停 it would
     read as how long the pause is. */
  .hc-head { display: flex; align-items: flex-start; gap: var(--space-5); }
  .hc-helper > .hc-head:not(:has(.hc-state)) { align-items: center; }
  .hc-id { flex: 1 1 auto; min-width: 0; }
  .hc-top { --row: calc(var(--space-7) + var(--space-2)); display: flex; align-items: flex-start; gap: var(--space-3); min-height: var(--row); }
  .hc-name { flex: 1 1 auto; min-width: 0; margin: 0; padding-top: var(--space-2); font-size: var(--size-body); font-weight: var(--weight-strong); line-height: var(--leading-small); overflow-wrap: anywhere; }
  .hc-name, .hc-name > button, .hc-run-name { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; }
  .hc-name:has(> button) { display: block; overflow: visible; padding-top: 0; }
  .hc-all .hc-name, .hc-all .hc-name > button { -webkit-line-clamp: unset; line-clamp: none; }
  .hc-state { --row: var(--space-7); display: flex; align-items: flex-start; gap: var(--space-4); min-height: var(--row); }
  .hc-state > .hc-now { flex: 1 1 auto; min-width: 0; display: flow-root; padding-top: calc((var(--row) - 1lh) / 2); font-weight: var(--weight-regular); }
  /* A face: cx's own figure with one ring in each of two colours, in a square of its own. */
  .hc-face { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 2.75rem; height: 2.75rem; }
  /* Where the board lends cx's card for a model and a level, the face is a press with an edge; the ring is dashed until the helper is here. */
  .hc-face-key { flex: none; display: inline-flex; padding: 0; border: 1px solid var(--edge); border-radius: var(--radius-round); background: var(--raised); }
  .hc-face-key > .hc-face { margin: -1px; }
  .hc-face-key:hover:not(:disabled), .hc-face-key[aria-expanded="true"] { background: var(--float-hover); }
  .hc-add .hc-face-key { border-style: dashed; }
  .hc-fig { display: inline-flex; --cx-forest: var(--a); --cx-forest-shade: var(--a); --cx-sand: var(--b); --cx-sand-shade: var(--b); }
  .hc-fig > svg { display: block; }

  /* The line that says how it stands or ended. */
  .hc-now { display: flex; align-items: baseline; gap: var(--space-4); margin: 0; color: var(--quiet); font-size: var(--size-small); line-height: var(--leading-small); }
  .hc-line { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
  .hc-line > .icon { width: var(--size-small); height: var(--size-small); margin-inline-end: var(--space-2); vertical-align: -0.125em; }
  .hc-age { flex: none; color: var(--quiet); font-size: var(--size-caption); font-variant-numeric: tabular-nums; white-space: nowrap; }
  /* On the state's last line, or under it where that line has no room. The line height puts its smaller words on the state's base line. */
  .hc-state .hc-age { float: inline-end; margin-inline-start: var(--space-4); line-height: calc(1lh + var(--space-1)); }
  .hc-helper[data-state="working"] > .hc-head .hc-line { color: var(--ink); }
  :is(.hc-card, .hc-all):is([data-state="failed"], [data-state="timeout"], [data-state="off"]) .hc-line { color: var(--bad); }
  /* Whose cx started a helper, on the organisation's board: the round account mark, the line's size, their name on hover. */
  .hc-who { flex: none; display: inline-grid; place-items: center; width: calc(var(--size-small) + var(--space-3)); height: calc(var(--size-small) + var(--space-3)); margin-inline-end: var(--space-2); border-radius: var(--radius-round); background: var(--ink); color: var(--raised); font-size: var(--size-caption); font-weight: var(--weight-strong); line-height: 1; vertical-align: middle; }

  /* A mark to press: a glyph in a round, its word on hover and in its name, as the Inbox's cards have it. */
  .hc-acts { flex: none; display: flex; align-items: center; min-height: var(--row); margin-inline-end: calc(var(--space-2) * -1); }
  .hc-mark { flex: none; display: inline-flex; align-items: center; justify-content: center; width: var(--space-7); height: var(--space-7); padding: 0; border: none; border-radius: var(--radius-round); background: none; color: var(--quiet); }
  .hc-mark:hover:not(:disabled, [aria-disabled="true"]), .hc-mark[aria-expanded="true"] { color: var(--ink); }
  .hc-mark[aria-disabled="true"] { opacity: 0.5; cursor: default; }
  .hc-mark > .icon { width: var(--size-body); height: var(--size-body); }
  /* 发消息's place while the helper waits for cx: ⋮ and the name stay where they were. */
  .hc-room { flex: none; width: var(--space-7); }
  /* ⋮ and its menu, in the form of main's (moreMenu in src/web/plugins-row.ts, .f-menu in src/web/site/forms.css): under its key, right
     edges together. 12px is main's --radius-large, which the board does not hand a page. */
  .hc-more { position: relative; flex: none; display: inline-flex; }
  .hc-menu { position: absolute; z-index: 3; top: calc(100% + var(--space-1)); inset-inline-end: 0; min-width: 10rem; max-width: calc(100vw - 2 * var(--space-6)); padding: var(--space-2); border: 1px solid var(--float-edge); border-radius: 12px; background: var(--raised); box-shadow: var(--float-shadow); font-size: var(--size-small); line-height: var(--leading-small); }
  .hc-menu > button { display: flex; align-items: center; width: 100%; min-height: var(--space-8); padding: 0 var(--space-4); border: none; border-radius: var(--radius); background: none; color: var(--ink); font: inherit; text-align: start; white-space: nowrap; }
  .hc-menu > button:hover, .hc-menu > button:focus-visible { background: var(--float-hover); }
  .hc-helper .hc-menu > button:focus-visible { outline-offset: -2px; }
  /* A question before the helper is removed: words, and the presses at the end. */
  .hc-ask { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-3) var(--space-4); }
  .hc-ask > p { flex: 1 1 16rem; margin: 0; font-size: var(--size-small); line-height: var(--leading-small); }
  .hc-ask > div { display: flex; gap: var(--space-4); margin-inline-start: auto; }
  .hc-note { margin: 0; color: var(--quiet); font-size: var(--size-small); line-height: var(--leading-small); }

  /* What it has at work stands right under the head that says how it stands, so no line parts them; a line parts it from what stays. */
  .hc-helper > .hc-going + :not(.unseen), .hc-helper > .hc-going + .unseen + * { padding-top: var(--space-6); border-top: 1px solid var(--line); }
  .hc-job { display: flex; flex-direction: column; gap: var(--space-4); min-width: 0; }
  .hc-job > * { margin: 0; }
  .hc-job > :is(.hc-tasks, .hc-files) { margin-top: var(--space-4); }
  /* The pieces of a stretch, a line each in the order they came, further apart than two lines of one piece, closer than the steps under
     them, which are the whole stretch's. Each is the press that renames it, under a pointer in the board's shade for a button; the room
     above and under its words is the key's border and not its padding, so a name past two lines is cut at the second. */
  .hc-lines { --row: calc(var(--space-7) + var(--space-2)); display: flex; flex-direction: column; min-width: 0; }
  .hc-lines > .hc-name { flex: none; }
  .hc-giver { display: flex; min-width: 0; white-space: pre; padding-block: var(--space-2); color: var(--quiet); font-size: var(--size-small); line-height: var(--leading-small); font-weight: var(--weight-regular); }
  .hc-quoted { display: inline-flex; min-width: 0; max-width: 100%; vertical-align: bottom; white-space: nowrap; }
  .hc-quoted bdi { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .hc-name > button { max-width: calc(100% + var(--space-2)); margin-inline-start: calc(var(--space-2) * -1); padding: 0 var(--space-2); border: none; border-block: var(--space-2) solid transparent; border-radius: var(--radius-small); background: none; color: inherit; font: inherit; text-align: start; overflow-wrap: anywhere; }
  .hc-lines > .entry-field, .hc-add .hc-id > .entry-field { --row: calc(var(--space-7) + var(--space-2)); width: calc(100% + 2 * var(--space-2)); height: var(--row); margin-inline-start: calc(var(--space-2) * -1 - 1px); padding: 0 var(--space-2); border-radius: var(--radius-small); font-size: var(--size-body); font-weight: var(--weight-strong); line-height: var(--leading-small); }
  .hc-job .hc-name, .hc-job .hc-lines > .entry-field { font-size: var(--size-small); }
  .hc-job .hc-lines { margin-block: calc(var(--space-2) * -1) var(--space-1); }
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
  .hc-steps > li:is([data-step="todo"], [data-step="held"]) .hc-step-mark, .hc-card[data-state="stopped"] .hc-steps > li[data-step="cut"] .hc-step-mark { color: var(--edge); }
  .hc-steps > li[data-step="cut"] .hc-step-mark { color: var(--bad); }
  /* What a helper wrote: each file the board's file box, one under another, as wide as its name. */
  .hc-files { display: flex; flex-direction: column; align-items: flex-start; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }
  .hc-files > li { display: flex; max-width: 100%; min-width: 0; }
  .hc-files .file-ref { text-align: start; cursor: pointer; }
  /* A quiet press: its words, how many it holds, and at its end a mark that leads on. It sits close under what it leads on from. */
  .hc-quiet { display: flex; align-items: center; gap: var(--space-3); width: fit-content; min-height: var(--space-7); margin-inline-start: calc(var(--space-2) * -1); padding: 0 var(--space-2); border: none; border-radius: var(--radius-small); background: none; color: var(--quiet); font-size: var(--size-small); line-height: var(--leading-small); text-align: start; }
  .hc-quiet:hover:not(:disabled) { color: var(--ink); }
  .hc-quiet > .icon { flex: none; width: var(--size-small); height: var(--size-small); }
  .hc-job > .hc-quiet { margin: calc(var(--space-4) * -1) 0 0 calc(var(--space-2) * -1); }

  /* 指令, and 定时任务 and 后台命令: a heading, a mark at its line's end taking no height from it, then what stands under it. */
  .hc-rules, .hc-tasks { display: flex; flex-direction: column; gap: var(--space-2); min-width: 0; }
  .hc-rules-head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); }
  .hc-rules-name, .hc-part > h3 { margin: 0; color: var(--quiet); font-size: var(--size-small); font-weight: var(--weight-strong); line-height: var(--leading-small); }
  .hc-rules-head > .hc-mark { margin-block: calc(var(--space-7) / -2); margin-inline-end: calc(var(--space-2) * -1); }
  .hc-rules-list, .hc-pages { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; }
  .hc-rule { padding: calc((var(--space-7) - 1lh) / 2) 0; color: var(--ink); font-size: var(--size-small); line-height: var(--leading-small); overflow-wrap: anywhere; }
  .hc-rule:focus-visible { outline: 2px solid var(--act); outline-offset: 2px; border-radius: var(--radius-small); }
  /* A part of cx-schedule's with no row takes no room and has no list. */
  .hc-bare .bp-rows { display: none; }

  /* What a press opens, in the cards' place: the way back, the helper's head on the page's ground with its columns those of a card, then the
     boxes. The way back stays at the page's top while a long list goes under it; what the keyboard brings into view stops below it. */
  .hc-all { display: flex; flex-direction: column; gap: var(--space-5); }
  .hc-all > .hc-back { position: sticky; top: 0; z-index: 1; margin: calc(var(--space-5) * -1) calc(var(--space-6) * -1) calc(var(--space-3) * -1); padding: var(--space-5) var(--space-6) var(--space-3); background: var(--ground); }
  .hc-all :is(button, a, li) { scroll-margin-top: calc(var(--space-8) + var(--space-6)); }
  .hc-all > .hc-head { padding-inline: calc(var(--space-5) + 1px); }
  .hc-all :is(h2, h3):focus { outline: none; }
  /* A finished stretch in the list: its pieces over how it ended, the whole width one press that opens it. */
  .hc-runs { display: flex; flex-direction: column; gap: var(--space-1); margin: 0; padding: 0; list-style: none; }
  .hc-run + .hc-run { border-top: 1px solid var(--line); padding-top: var(--space-1); }
  .hc-open { display: flex; flex-direction: column; align-items: stretch; width: calc(100% + 2 * var(--space-4)); margin-inline-start: calc(var(--space-4) * -1); padding: var(--space-3) var(--space-4); border: none; border-radius: var(--radius-small); background: none; color: inherit; font: inherit; text-align: start; }
  .hc-run-name { font-size: var(--size-small); line-height: var(--leading-small); overflow-wrap: anywhere; }
  .hc-run-name + .hc-run-name, .hc-run-name + .hc-run-name ~ .hc-now { margin-top: var(--space-3); }
  /* The × with its word at the foot of a stretch opened, under a line. */
  .entry.hc-card > .hc-unlist { margin-top: var(--space-5); padding-top: var(--space-4); border-top: 1px solid var(--line); }
  /* One site: its name, and its pages under it by the rest of their address: the colour of a press, one line, cut at its end. */
  .hc-site { margin: 0; font-size: var(--size-small); font-weight: var(--weight-strong); line-height: var(--leading-small); overflow-wrap: anywhere; }
  .hc-pages > li { min-width: 0; }
  .hc-page { display: flex; align-items: center; gap: var(--space-2); min-width: 0; min-height: var(--space-8); margin-inline: calc(var(--space-3) * -1); padding: 0 var(--space-3); border-radius: var(--radius-small); color: var(--act); font-size: var(--size-small); line-height: var(--leading-small); text-decoration: none; }
  .hc-page:hover { background: var(--hover); color: var(--act-hover); text-decoration: none; }
  :where([data-theme="dark"]) .hc-page:hover { background: var(--float-hover); }
  .hc-page > span[dir] { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .hc-out { flex: none; color: var(--quiet); }
  .entry > .hc-site + .hc-pages:not([hidden]), .hc-reads > .hc-pages { margin-top: var(--space-3); }
  .entry.hc-part > .hc-reads:not([hidden]) { margin-top: var(--space-5); }
  /* The files among them, each with its folder: beside every one in a box with the room, under every one in a narrower. */
  .hc-reads { container-type: inline-size; }
  .hc-reads > .hc-files > li { align-items: center; gap: var(--space-1) var(--space-4); }
  .hc-folder { min-width: 0; color: var(--quiet); font-size: var(--size-small); line-height: var(--leading-small); overflow-wrap: anywhere; }
  @container (max-width: 28rem) { .hc-reads > .hc-files > li { flex-direction: column; align-items: flex-start; } }

  /* The line that adds a helper, at the end of the list on the page's own ground: its mark in the column of the faces and its words in the
     column of the names, so what it opens into stands where it stood. */
  .hc-add-line { display: flex; align-items: center; gap: var(--space-5); width: 100%; min-height: calc(2.75rem + 2 * var(--space-4) + 2px); padding: 0 calc(var(--space-5) + 1px); border: none; border-radius: var(--radius); background: none; color: var(--quiet); font-size: var(--size-body); line-height: var(--leading-small); text-align: start; }
  .hc-add-line:hover:not(:disabled) { background: var(--hover); color: var(--ink); }
  .hc-add-mark { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 2.75rem; }
  .hc-add-mark > .icon { width: var(--size-lead); height: var(--size-lead); }
  /* With no helper there is no column of faces: it begins where the sentence over it begins, in ink, being all there is to press. */
  .board-empty + .hc-columns .hc-add-line { gap: var(--space-3); width: calc(100% + 2 * var(--space-3)); min-height: 2.75rem; margin: calc(var(--space-3) * -1); padding: 0 var(--space-3); color: var(--ink); }
  .board-empty + .hc-columns .hc-add-mark { width: auto; }
  /* The card it opens into, brought into view with the room the page keeps under it: the name typed where the name will stand, 指令 in one
     box of two lines that grows with the words, and the keys under the card. */
  .hc-add { scroll-margin-bottom: var(--space-7); }
  .hc-add .hc-head { align-items: center; }
  .hc-add .hc-id > .entry-field { width: calc(100% + var(--space-2) + 1px); }
  .hc-add .hc-id > .entry-field::placeholder { font-weight: var(--weight-regular); }
  .hc-add .hc-rules { gap: var(--space-3); }
  .hc-add textarea.entry-field { min-height: calc(2lh + 2 * var(--space-3) + 2px); font-size: var(--size-small); line-height: var(--leading-small); }
  .hc-add > :is(.tk-bad, .hc-add-keys) { margin-top: var(--space-4); }
  .hc-add-keys { display: flex; flex-wrap: wrap; gap: var(--space-4); }
  .hc-add-keys > .primary { display: inline-flex; align-items: center; }
  .hc-add-keys .hc-spin { flex: none; margin-inline-start: var(--space-3); }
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
        waiting: "等待 cx 回答", from: (name) => [name, "交代的"], waitingFor: (name) => ["等待", name, "回答"],
        paused: "已暂停",
        done: (at, t) => `${at} 完成，用时 ${t}`,
        stopped: (at) => `${at} 已停止`,
        limit: (at) => `${at} 达到时间上限，已停止`,
        off: "已中断", // whatever cut it off, which the record does not say
        named: (words, name) => `${words}“${name}”`,
        rename: "重命名", name: "名称",
        // 更多 is main's (`pl.head.more`); 删除 and 后台命令 are the 后台任务 page's words for the same things.
        pause: "暂停", resume: "继续", stop: "停止", cancel: "取消", options: "更多", del: "删除", schedule: "定时任务", commands: "后台命令",
        notDone: "没有成功，请重试。", failed: (at) => `${at} 失败`, yesterday: "昨天",
        // The question names what this helper has, in this order, and that its files stay where it has any.
        removeHelper: "删除帮手", removedHelper: "已删除帮手",
        removing: (name) => `正在删除“${name}”…`,
        removeAsk: (name, has) => {
          const gone = [has.rules && "指令", has.tasks && "定时任务", has.talk && "对话", has.past && "工作记录"].filter(Boolean);
          const all = [gone.slice(0, -1).join("、"), gone.at(-1)].filter(Boolean).join("和");
          return `删除“${name}”？${all === "" ? "" : `其${all}会一并删除${has.files ? "，文件会保留" : ""}。`}此操作无法撤销。`;
        },
        tell: "发消息", say: (name) => `给“${name}”发消息`, sent: "已交给 cx", give: "交给 cx",
        step: { done: "已完成", now: "进行中", todo: "未开始", held: "已暂停", cut: "未完成" },
        empty: "cx 会在需要时添加帮手。",
        page: "帮手",
        allFiles: (n) => `查看全部 ${n} 个文件`, references: (n) => `${n} 份参考资料`, createdFiles: (n) => `生成的 ${n} 个文件`,
        back: (name) => `← ${name}`, fileOpen: (name) => `${name}，在看板中查看`, newTab: "（在新标签页打开）",
        rules: "指令", noRules: "未设置指令", more: (n) => `查看其余 ${n} 项`, less: "收起", quote: "引用", ruleTitle: (helper) => `${helper} · 指令`,
        past: "工作记录", add: "添加帮手", added: "已添加帮手", rulesHere: "例如：负责查竞品的价格和差评，每次只列出有变化的",
        faceTip: "模型和思考强度", faceOf: (name) => `${name}：模型和思考强度`,
        unlist: "从列表中移除", unlisted: "已从列表中移除",
      },
      en: {
        seconds: (n) => `${n} sec`, minutes: (n) => `${n} min`, hoursMinutes: (hr, m) => `${hr} hr ${m} min`,
        now: { sent: "Working on it" },
        ran: (t) => `Running for ${t}`,
        waiting: "Waiting for cx's answer", from: (name) => ["From ", name], waitingFor: (name) => ["Waiting for ", name, " to answer"],
        paused: "Paused",
        done: (at, t) => `Done in ${t} · ${at}`,
        stopped: (at) => `Stopped · ${at}`,
        limit: (at) => `Stopped at the time limit · ${at}`,
        off: "Interrupted",
        named: (words, name) => `${words} “${name}”`,
        rename: "Rename", name: "Name",
        pause: "Pause", resume: "Resume", stop: "Stop", cancel: "Cancel", options: "More", del: "Delete", schedule: "Scheduled tasks", commands: "Background commands",
        notDone: "That did not go through. Try again.", failed: (at) => `Failed · ${at}`, yesterday: "Yesterday",
        removeHelper: "Delete helper", removedHelper: "Helper deleted",
        removing: (name) => `Deleting “${name}”…`,
        removeAsk: (name, has) => {
          const gone = [has.rules && "instructions", has.tasks && "scheduled tasks", has.talk && "conversation", has.past && "past work"].filter(Boolean);
          const all = [gone.slice(0, -1).join(", "), gone.at(-1)].filter(Boolean).join(" and ");
          return `Delete “${name}”? ${all === "" ? "" : `Its ${all} will be deleted. ${has.files ? "Its files stay. " : ""}`}This can't be undone.`;
        },
        tell: "Message", say: (name) => `Message “${name}”`, sent: "Sent to cx", give: "Send to cx",
        step: { done: "Done", now: "In progress", todo: "Not started", held: "Paused", cut: "Not finished" },
        empty: "cx adds helpers when needed.",
        page: "Helpers",
        allFiles: (n) => `Show all ${n} files`, references: (n) => (n === 1 ? "1 reference" : `${n} references`), createdFiles: (n) => (n === 1 ? "Created 1 file" : `Created ${n} files`),
        back: (name) => `← ${name}`, fileOpen: (name) => `${name}, show on the board`, newTab: " (Opens in a new tab)",
        rules: "Instructions", noRules: "No instructions set.", more: (n) => `View ${n} more`, less: "Show less", quote: "Quote", ruleTitle: (helper) => `${helper} · Instructions`,
        past: "Past work", add: "Add helper", added: "Helper added", rulesHere: "For example: handle competitor prices and bad reviews, and list only what changed",
        faceTip: "Model and thinking level", faceOf: (name) => `${name}: Model and thinking level`,
        unlist: "Remove from list", unlisted: "Removed from list",
      },
    };
    const w = () => (zh() ? WORDS.zh : WORDS.en);
    /** What the page sends for a helper: its name as a group chat names a person, then the seller's words. */
    const toCx = (name, words) => `**@${name}** ${words}`;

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
    /** A stretch's file read: its front matter, the pieces of work it holds, a line each, and the helper it was handed to, `agent`. */
    function readCard(file, raw) {
      const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(raw);
      if (match === null) return undefined;
      const facts = factsOf(match[1]);
      const at = Date.parse(facts.at), ended = Date.parse(facts.ended), since = Date.parse(facts.since);
      if (facts.kind !== "helper" || !Number.isFinite(at)) return undefined;
      const steps = Array.isArray(facts.steps) ? facts.steps.filter((one) => typeof one?.words === "string" && one.words !== "" && ["done", "now", "todo"].includes(one.state)) : [];
      const list = (value) => (Array.isArray(value) ? value.filter((one) => typeof one === "string" && one !== "") : []);
      const pieces = list(facts.pieces);
      const from = facts.from?.[zh() ? "zh" : "en"];
      return pressedAs({ file, from: typeof from === "string" && from ? facts.from : undefined, waitsForGiver: facts.waitsForGiver === true, agent: typeof facts.agent === "string" && facts.agent !== "" ? facts.agent : GENERAL, pieces: pieces.length > 0 ? pieces : [String(facts.title ?? "")], face: Number.isInteger(facts.face) ? facts.face : 0, state: String(facts.state ?? "done"), at, ended: Number.isFinite(ended) ? ended : undefined, took: typeof facts.took === "number" ? facts.took : undefined, ran: typeof facts.ran === "number" ? facts.ran : 0, since: Number.isFinite(since) ? since : undefined, files: list(facts.files), reads: list(facts.reads).filter(isRead), steps, press: typeof facts.press === "string" ? facts.press : undefined, startedBy: typeof facts.startedBy === "string" ? facts.startedBy : undefined });
    }
    /** A stretch's pieces in one breath, for a name a screen reader hears. */
    const namesOf = (one) => one.pieces.join(zh() ? "、" : ", ");
    /** The helper of an old card that names none. */
    const GENERAL = "helper";
    const OURS = /-subagent-[A-Za-z0-9_-]+\.md$/, HELPER_FILE = /^agent-[A-Za-z0-9_-]+\.md$/;
    /** The helper a run is for, from its file's name, `<start>-<helper>-subagent-<run>.md` (cx Helpers' `runFile`); none for a name without it. */
    const RUN_NAMED = /^\d{8}-\d{6}-(.+)-subagent-[A-Za-z0-9_-]+\.md$/;
    const helperIn = (file) => { const named = RUN_NAMED.exec(file)?.[1]; if (named === undefined) return undefined; try { return decodeURIComponent(named); } catch { return undefined; } };
    /** The model and level the seller chose, each absent where the helper goes with cx. */
    const CHOICES = ["model", "thinking"];
    const chosenIn = (facts) => Object.fromEntries(CHOICES.flatMap((key) => (typeof facts[key] === "string" && facts[key] !== "" ? [[key, facts[key]]] : [])));
    /** A helper's file read (`agent-<name>.md`): its name, one or one for each language (`{ zh, en }`), its face and the plugin that brought it (`by`) in its head, its 指令 under it, a line a rule. */
    function readHelper(file, raw) {
      const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n([\s\S]*))?$/.exec(raw);
      if (match === null) return undefined;
      const facts = factsOf(match[1]);
      if (facts.kind !== "agent" || typeof facts.agent !== "string" || facts.agent === "") return undefined;
      const rules = (match[2] ?? "").split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== "");
      const since = Date.parse(facts.since);
      const title = facts.title && typeof facts.title === "object" ? facts.title : undefined;
      return { file, agent: facts.agent, title: title ?? (typeof facts.title === "string" && facts.title !== "" ? facts.title : undefined), face: Number.isInteger(facts.face) ? facts.face : 0, since: Number.isFinite(since) ? since : undefined, rules, by: typeof facts.plugin === "string" ? facts.plugin : undefined, ...chosenIn(facts) };
    }
    /** A helper's name in the page's language: its file's, else the name cx knows it by. */
    const nameOf_ = ({ title, agent }) => (typeof title === "object" ? String((zh() ? title.zh : title.en) ?? title.en ?? title.zh ?? agent) : title ?? agent);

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
      if (state === "now") return ring();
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

    /** The stretches as last read, by file, and the helpers, by name, each with the time its file had then. */
    const cards = new Map(), helpers = new Map();
    /** What the seller has open: a piece's name as its field, by `lineKey`; and on a helper's card, by the helper's name, the question before it is removed, the message box, the line once a message went, and ⋮'s menu (`menuFor`). */
    const naming = new Set(), asking = new Set(), saying = new Set(), notes = new Set();
    const lineKey = (one, n) => `${one.file}#${n}`;
    let menuFor;
    /** The helpers whose removal pi has not answered; and those it removed, each with the reads begun by then: a list asked before that may still name one. */
    const removing = new Set(), gone = new Map();
    /** The helpers whose 指令 the seller opened whole; and each helper's message box, the board's own, kept while the page draws again so its words stay. */
    const rulesOpen = new Set(), boxes = new Map();
    /** A helper's card in the page, and its own controls alone: cx-schedule's parts, placed on it, name theirs with the same words. */
    const cardId = (agent) => `helper-${agent}`;
    const cardOf = (agent) => document.getElementById(cardId(agent));
    const PARTS = { tasks: "cx-schedule-tasks", commands: "cx-schedule-commands" }, PLACED = Object.values(PARTS).join(", ");
    const ofCard = (host, selector) => [...(host?.querySelectorAll(selector) ?? [])].filter((one) => one.closest(PLACED) === null);
    /** The keyboard on a card's control, its first key where none is named; hands back that control. */
    const focusCard = (agent, selector = "[data-act]") => { const to = ofCard(cardOf(agent), selector)[0]; to?.focus({ preventScroll: true }); return to; };
    const said = h("span", { class: "unseen", role: "status", id: "said" });
    page.after(said);
    let sayTimer;
    const say = (words) => { clearTimeout(sayTimer); said.textContent = ""; sayTimer = setTimeout(() => { said.textContent = words; }, 50); };
    /** What a press said at once, taken back where the press did not go through: the line under its row says what did. */
    const hush = () => { clearTimeout(sayTimer); said.textContent = ""; };
    /** The files whose last press did not go through, a stretch's or a helper's, to whether its line was drawn: under the head, an alert where first drawn, until the next press or a read that finds the file changed. */
    const jobFailed = new Map();
    /** Each refusal's read count: only a read begun after it, which finds the card changed, takes its line away. */
    const failedAt = new Map();
    /** A refusal: its line drawn, or, where its card is not drawn now, said at once and kept for when it is. */
    const refusedOn = (file) => {
      jobFailed.set(file, false);
      failedAt.set(file, reads);
      draw();
      if (jobFailed.get(file) === false) say(w().notDone);
    };
    const pressedAgain = (file) => { jobFailed.delete(file); failedAt.delete(file); };
    const changedSince = (file, mine) => { const since = failedAt.get(file); if (since !== undefined && mine > since) pressedAgain(file); };
    /** A file of the 帮手 tab as the board's calls name it: by its path on the module's own page, with the tab's name on another's. */
    const at = (file) => (tab === undefined ? file : { tab, file });
    const ring = () => h("span", { class: "hc-spin", "aria-hidden": "true" });

    /** A time since in the build's own words: seconds under a minute, then minutes, then hours and minutes. */
    const span = (seconds) => seconds < 60 ? w().seconds(Math.max(1, Math.floor(seconds))) : seconds < 3600 ? w().minutes(Math.floor(seconds / 60)) : w().hoursMinutes(Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60));
    const clock = (ms) => { const at = new Date(ms); return `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`; };
    const dayKey = (at) => `${at.getFullYear()}-${at.getMonth()}-${at.getDate()}`;
    /** A past time as a task's row says a run's: the clock alone for today's, the day before it for any other. */
    function rowTime(ms) {
      const at = new Date(ms), today = new Date(Date.now()), yesterday = new Date(Date.now());
      if (dayKey(at) === dayKey(today)) return clock(ms);
      yesterday.setDate(yesterday.getDate() - 1);
      const year = at.getFullYear() !== today.getFullYear();
      const day = dayKey(at) === dayKey(yesterday) ? w().yesterday
        : zh() ? `${year ? `${at.getFullYear()}年` : ""}${at.getMonth() + 1}月${at.getDate()}日 ${new Intl.DateTimeFormat("zh-CN", { weekday: "short" }).format(at)}`
          : new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}) }).format(at);
      return `${day}${zh() ? " " : ", "}${clock(ms)}`;
    }
    const atWork = (card) => card.state === "working" || card.state === "waiting" || card.state === "paused";

    /** The line that says how it stands or how it ended. */
    const quoted = (title) => h("span", { class: "hc-quoted" }, zh() ? "「" : "“", h("bdi", {}, nameOf_({ title })), zh() ? "」" : "”");
    function nowLine(card) {
      const end = card.ended ?? card.at;
      if (card.state === "working") return [h("span", { class: "kit-working" }, w().now.sent)];
      if (card.state === "waiting") return card.waitsForGiver && card.from ? w().waitingFor(quoted(card.from)) : [w().waiting];
      if (card.state === "paused") return [w().paused];
      // A job kept from another day says its day, as the 后台任务 page says a run's (main's row time).
      if (card.state === "done") return [w().done(rowTime(end), span(card.took ?? Math.round((end - card.at) / 1000)))];
      if (card.state === "stopped") return [w().stopped(rowTime(end))];
      // A failed run says the task row's word for a failed run, so one state reads one way on the card and the row.
      return [alertIcon(), card.state === "timeout" ? w().limit(rowTime(end)) : card.state === "failed" ? w().failed(rowTime(end)) : w().off];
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

    // ---- The model and thinking level behind a face: cx's own card, lent by the board (`cxBoard.modelCard`). Without it a face is a picture ----
    const lendsCard = typeof board?.modelCard === "function";
    /** The face whose card is open, by its place on the page. */
    let facing;
    const faceNow = (id) => document.getElementById(id)?.querySelector('[data-act="face"]');
    /** A face as a press. `facts` answers at the press what the card shows of the helper; `hear` takes what stands chosen once it is put away. */
    function faceKey(id, figure, name, facts, hear) {
      if (!lendsCard || board.context?.board === "organization") return figure;
      return h("button", { type: "button", class: "hc-face-key", "data-act": "face", "aria-haspopup": "dialog", "aria-expanded": String(facing === id), "aria-label": name === "" ? w().faceTip : w().faceOf(name), title: w().faceTip,
        onclick: () => { void openFace(id, facts, hear); } }, figure);
    }
    async function openFace(id, facts, hear) {
      const key = faceNow(id), drawn = window.getComputedStyle(key.querySelector(".hc-face"));
      facing = id;
      key.setAttribute("aria-expanded", "true");
      // The card draws the same face: it is handed the pair's two colours, which this page alone knows by name.
      const chosen = await board.modelCard({ ...facts(), colours: ["--a", "--b"].map((one) => drawn.getPropertyValue(one).trim()) }, key).catch(() => undefined);
      if (facing === id) facing = undefined;
      faceNow(id)?.setAttribute("aria-expanded", "false");
      if (chosen !== undefined) hear(chosenIn(chosen));
      // The page may have been drawn again meanwhile: the keyboard is put on the face that stands now.
      if (document.activeElement === document.body) faceNow(id)?.focus({ preventScroll: true });
    }
    /** The seller's choice written into the helper's own file, read again first, so what the package wrote meanwhile stays; its next start reads it. */
    async function choose({ agent, file }, chosen) {
      pressedAgain(file);
      try {
        await board.write(at(file), (await board.read(at(file))).replace(/^(---\r?\n)([\s\S]*?)(\r?\n---(?:\r?\n|$))/, (_, open, head, close) =>
          open + [...head.split(/\r?\n/).filter((line) => !CHOICES.some((key) => line.startsWith(`${key}: `))), ...Object.entries(chosen).map(([key, value]) => `${key}: ${JSON.stringify(value)}`)].join("\n") + close));
        const now = helpers.get(agent);
        if (now !== undefined) helpers.set(agent, { ...now, model: undefined, thinking: undefined, ...chosen });
        draw();
      } catch { refusedOn(file); }
    }

    /**
     * Writes the seller's name for the nth piece into its stretch's file, read again first, so what the package wrote meanwhile stays.
     * Until the write is answered the field stands, not to be changed; refused, the card draws the name the file holds.
     */
    async function rename(one, n, value, input) {
      const title = value.trim();
      if (title !== "" && title !== one.pieces[n]) {
        input.readOnly = true;
        try {
          const raw = await board.read(at(one.file));
          const next = titled(raw, n, title);
          if (next !== raw) await board.write(at(one.file), next);
          const now = cards.get(one.file);
          if (now !== undefined) cards.set(one.file, { ...now, pieces: now.pieces.map((each, m) => (m === n ? title : each)) });
        } catch { /* the name the file holds stands */ }
      }
      naming.delete(lineKey(one, n));
      draw();
    }
    const titled = (raw, n, title) => raw.replace(/^(---\r?\n)([\s\S]*?)(\r?\n---\r?\n)/, (_, open, head, close) => {
      const held = /^pieces: (.*)$/m.exec(head)?.[1];
      if (held === undefined) return `${open}${head.replace(/^title: .*$/m, () => `title: ${JSON.stringify(title)}`)}${close}`;
      const pieces = JSON.parse(held).map((each, m) => (m === n ? title : each));
      return `${open}${head.replace(/^pieces: .*$/m, () => `pieces: ${JSON.stringify(pieces)}`)}${close}`;
    });

    /** A card's file with the press in its head, in place of any it held: the task under the head is left as it is. */
    const withPress = (raw, press) => raw.replace(/^(---\r?\n)([\s\S]*?)(\r?\n---\r?\n)/, (_, open, head, close) =>
      `${open}${head.split(/\r?\n/).filter((line) => !line.startsWith("press: ")).join("\n")}\npress: ${JSON.stringify(press)}${close}`);
    /**
     * Writes the seller's press into the card's file, read again first, for the package to do; the card is drawn as the press leaves it at
     * once, and `land` puts the keyboard where the press sends it and hands back that control. Refused, the press did not happen: the card
     * stands as before it with main's line, and `home` focuses the key pressed, if the keyboard is still where the press sent it.
     */
    async function pressOn(one, press, back = () => {}, land = () => undefined, home = undefined) {
      const was = cards.get(one.file);
      if (press === "remove") cards.delete(one.file);
      else if (was !== undefined) cards.set(one.file, { ...pressedAs({ ...was, press }), modified: was.modified });
      pressedAgain(one.file);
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
        refusedOn(one.file);
        if (stays) home?.();
        read();
        return false;
      }
    }

    /** The message box for one helper, the board's own: Enter sends, Escape closes it and keeps what was written. */
    function sayBox(helper) {
      // One box a helper: the board names its control in the board's language at each change of language, and the words stay in it.
      const { agent } = helper;
      let box = boxes.get(agent);
      if (box === undefined) {
        box = board.box({ control: { name: { zh: WORDS.zh.give, en: WORDS.en.give } }, send: async (words) => {
          const text = words.trim();
          if (text === "") return;
          // Where the board could not send now it puts the words in the chat's box instead (`drafted`): the card then says nothing went.
          const answer = await board.send(toCx(nameOf_(helpers.get(agent) ?? helper), text), { card: fileOf(helper), ...(tab === undefined ? {} : { tab }) });
          saying.delete(agent);
          if (answer === "sent") notes.add(agent);
          boxes.delete(agent);
          draw();
          focusCard(agent, '[data-act="tell"]');
          if (answer === "sent") say(w().sent);
        } });
        box.addEventListener("keydown", (event) => { if (event.key === "Escape") { event.preventDefault(); saying.delete(agent); draw(); focusCard(agent, '[data-act="tell"]'); } });
        boxes.set(agent, box);
      }
      const field = box.querySelector("textarea, input");
      field?.setAttribute("aria-label", w().say(nameOf_(helper)));
      field?.setAttribute("data-act", "say");
      return box;
    }
    /** The file a message about a helper carries: its own; one the tab holds no file for, its newest stretch's. */
    const fileOf = (helper) => helper.file ?? [...cards.values()].filter((one) => one.agent === helper.agent).sort((a, b) => b.at - a.at)[0]?.file;
    const boxEnd = (agent) => { const field = ofCard(cardOf(agent), '[data-act="say"]')[0]; if (field) { field.focus({ preventScroll: true }); field.setSelectionRange?.(field.value.length, field.value.length); } };

    /** A page it read is an address; anything else it read is a file, by its path in cx's folder. */
    const isPage = (one) => /^https?:\/\//i.test(one);
    /** An address no browser can read is no page, nor a file, and the board's own files are none the seller put there: a list leaves them out. */
    const isRead = (one) => (isPage(one) ? URL.canParse(one) : !/^board\//.test(one));
    const nameIn = (path) => path.split("/").at(-1);
    /** A file's box, as the board draws a file a page names: a press shows the file on a tab of the board, which the board does itself. */
    const fileBox = (path, said = nameIn(path)) => h("button", { type: "button", class: "file-ref", dir: "auto", "data-act": "file", "data-cx-file": path, "aria-label": w().fileOpen(said) },
      icon("M7 3.5h7l4 4v13H7z", "M14 3.5v4h4"), h("span", { class: "file-ref-name" }, nameIn(path)));
    const filesOf = (paths) => h("ul", { class: "hc-files" }, paths.map((path) => h("li", {}, fileBox(path))));
    const turn = () => icon("M9.5 6l6 6-6 6");

    /** What stands in the cards' place: what is pressed is what opens. A stretch opened from its helper's list goes back to that list. */
    let view = null;
    function openView(next) {
      view = { ...next, back: view?.kind === "list" ? view : null };
      draw(); land();
    }
    const openJob = (one) => openView({ kind: "job", file: one.file });
    const openList = (agent) => openView({ kind: "list", agent });

    /** What a helper wrote and read so far: up to three files on the card, past three two and the press to them all; what it read, one press. */
    function lists(one) {
      const folds = one.files.length > 3;
      const leadsTo = (act, kind, words) => h("button", { type: "button", class: "hc-quiet", "data-act": act, onclick: () => openView({ kind, file: one.file }) }, h("span", {}, words), turn());
      return [
        one.files.length > 0 && filesOf(folds ? one.files.slice(0, 2) : one.files),
        folds && leadsTo("all", "files", w().allFiles(one.files.length)),
        one.reads.length > 0 && leadsTo("reads", "reads", w().references(one.reads.length)),
      ];
    }

    const pageHeight = () => Math.ceil(document.documentElement.getBoundingClientRect().height);
    /**
     * What `find` finds, brought into view. The board scrolls outside the page's frame and sizes the frame to the page's height after a
     * draw; where the page is not as high as `before` that draw, it is brought into view again when the frame takes its new size.
     */
    function reveal(find, before) {
      const show = () => find()?.scrollIntoView({ block: "nearest" });
      show();
      if (pageHeight() !== before) window.addEventListener("resize", show, { once: true });
    }
    /** The press each view is opened by, on the stretch it is of. */
    const CAME_BY = { reads: '[data-act="reads"]', files: '[data-act="all"]', job: '[data-act="open"]' };
    /** Back to where the seller came from, the keyboard on the press the seller came by and that press in view; from a stretch that ended meanwhile and left the card, on 工作记录. */
    function leave() {
      const was = view;
      view = was?.back ?? null;
      const before = pageHeight();
      draw();
      const host = was?.file === undefined ? null : document.getElementById(was.file), card = cardOf(was?.agent ?? cards.get(was?.file)?.agent);
      const press = ofCard(host, CAME_BY[was?.kind] ?? "[data-act]")[0] ?? ofCard(host, "[data-act]")[0] ?? ofCard(card, '[data-act="jobs"]')[0] ?? ofCard(card, "[data-act]")[0];
      press?.focus({ preventScroll: true });
      reveal(() => (press?.isConnected ? press : document.activeElement), before);
    }
    const leaveOnEscape = (event) => { if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); leave(); } };

    /** Percent codes as the letters they stand for, where a reader sees every one of them; a % that is no code leaves the words as they are. */
    function readable(words) {
      try { const read = decodeURIComponent(words); return /\p{C}/u.test(read) ? words : read; } catch { return words; }
    }
    /** The pages by site, in the order it first read one: each address as the browser reads it, so the site named is the site a press opens, and the rest of it, which is all that tells two pages of one site apart. */
    function sitesOf(pages) {
      const bySite = new Map();
      for (const { href, host, pathname, search, hash } of pages.map((one) => new URL(one))) {
        const site = host.replace(/^www\./, ""), words = readable(`${pathname}${search}${hash}`.replace(/^\/+|\/+$/g, "")) || site;
        bySite.set(site, [...(bySite.get(site) ?? []), { url: href, words }]);
      }
      return [...bySite];
    }
    /** A page: the rest of its address on one line, cut at its end. It opens in a new tab of the browser, as a link in the chat does. */
    const pageRow = ({ url, words }) => h("li", {}, h("a", { class: "hc-page", "data-act": "page", href: url, target: "_blank", rel: "noopener noreferrer", title: url },
      h("span", { dir: "ltr" }, words), h("span", { class: "hc-out", "aria-hidden": "true" }, "↗"), h("span", { class: "unseen" }, w().newTab)));
    /** A file it read, with the folder it stands in, which tells two of one name apart; the helpers' own folders say nothing to a seller. */
    function readRow(path) {
      const folder = path.split("/").slice(0, -1).join("/"), isShown = folder !== "" && !folder.startsWith("helpers/");
      return h("li", {}, fileBox(path, isShown ? path : undefined), isShown && h("span", { class: "hc-folder", dir: "auto", "aria-hidden": "true" }, folder));
    }
    /** All it read, a group a site and the files after them, each group as `box` makes it. */
    function readsOf(one, box) {
      const files = one.reads.filter((read) => !isPage(read));
      return [...sitesOf(one.reads.filter(isPage)).map(([site, pages]) => box(h("h4", { class: "hc-site", dir: "ltr" }, site), h("ul", { class: "hc-pages" }, pages.map(pageRow)))),
        ...(files.length > 0 ? [box(h("ul", { class: "hc-files" }, files.map(readRow)))] : [])];
    }
    /** The view's top in sight, the keyboard on the words that say what was pressed. */
    const nameIt = () => page.querySelector("#whole-name")?.focus({ preventScroll: true });
    function land() { page.querySelector(".hc-back")?.scrollIntoView({ block: "start" }); nameIt(); }

    /** The name fields open while the page draws again: each is put back as it stands, so its words, its caret and the keyboard stay. */
    let fields = new Map();
    function nameField(one, n) {
      const key = lineKey(one, n), title = one.pieces[n];
      const kept = fields.get(key);
      if (kept !== undefined) return kept;
      const back = () => ofCard(document.getElementById(one.file), `[data-act="name"][data-line="${n}"]`)[0]?.focus({ preventScroll: true });
      const input = h("input", { type: "text", class: "entry-field", dir: "auto", "aria-label": w().name, autocomplete: "off", value: title, "data-act": "name-field", "data-line": String(n), "data-key": key,
        onkeydown: (event) => {
          if (event.isComposing || input.readOnly) return;
          if (event.key === "Enter") { event.preventDefault(); input.dataset.settled = "1"; rename(one, n, input.value, input).then(back); }
          if (event.key === "Escape") { event.preventDefault(); input.dataset.settled = "1"; naming.delete(key); draw(); back(); }
        },
        // Leaving the field keeps the new name, as the signed page does, and the seller's move lands: the keyboard goes on to where Tab
        // sent it, and a press that took the keyboard out does what was pressed, on the control drawn in its place. The page's own redraw
        // while a name is typed is no leaving.
        onblur: (event) => {
          if (input.dataset.settled || drawing) return;
          const to = remembered(event.relatedTarget), press = pressed;
          pressed = null;
          input.dataset.settled = "1";
          rename(one, n, input.value, input);
          const now = drawnAgain(press ?? to);
          now?.focus({ preventScroll: true });
          if (press) now?.click();
        } });
      return input;
    }

    /** A stretch's pieces, a line each: a press that turns it into its field, where the seller renames it (sheet 9). In the opened view the keyboard lands on the first. */
    const lineId = (one, n, tag) => (tag === "h3" && n === 0 ? "whole-name" : `${one.file}-name-${n}`);
    const lineIds = (one, tag) => one.pieces.map((_, n) => lineId(one, n, tag)).join(" ");
    function lineOf(one, n, tag) {
      const key = lineKey(one, n), title = one.pieces[n];
      if (naming.has(key)) return nameField(one, n);
      return h(tag, { class: "hc-name", id: lineId(one, n, tag), tabindex: tag === "h3" && n === 0 ? "-1" : undefined, dir: "auto" },
        h("button", { type: "button", "data-act": "name", "data-line": String(n), title: w().rename, "aria-label": w().named(w().rename, title),
          onclick: () => { naming.add(key); draw(); const input = page.querySelector(`[data-act="name-field"][data-key="${CSS.escape(key)}"]`); input?.focus(); input?.select(); } }, title));
    }
    const linesOf = (one, tag) => h("div", { class: "hc-lines" },
      one.from && h("div", { class: "hc-giver" }, w().from(quoted(one.from))), one.pieces.map((_, n) => lineOf(one, n, tag)));

    // ---- The helper's own keys, in its head ----
    const PATHS = { tell: ["M5 6h14v10h-7.5L7.5 19.5V16H5z"], pause: ["M9 5.5v13", "M15 5.5v13"], resume: ["M8 5.5v13l10.5-6.5z"], stop: ["M6.5 6.5h11v11h-11z"], more: ["M12 6v.01M12 12v.01M12 18v.01"] };
    /**
     * 发消息, through cx: a helper at work reads the words where it is, one at rest, paused or stopped goes on from them. One that waits for
     * cx's answer has 停止 alone, as signed (「fe——B」), since words that reach it then are that answer; a box already open stays.
     */
    const hears = (now) => now?.state !== "waiting";
    function tellKey(helper) {
      const { agent } = helper, says = saying.has(agent) && !asking.has(agent);
      return h("button", { type: "button", class: "hc-mark", "data-act": "tell", "aria-label": w().say(nameOf_(helper)), title: w().tell, "aria-expanded": String(says), onclick: () => {
        notes.delete(agent);
        asking.delete(agent);
        if (says) { saying.delete(agent); draw(); focusCard(agent, '[data-act="tell"]'); } else { saying.add(agent); draw(); boxEnd(agent); }
      } }, icon(...PATHS.tell));
    }
    /** 暂停 or 继续, and 停止, while it has a stretch at work; 停止 asks nothing, since the helper takes the next words after it. */
    function workKeys(helper, one) {
      const { agent } = helper;
      const on = (act) => () => focusCard(agent, `[data-act="${act}"]`);
      const mark = (act, words, onclick, more = {}) => h("button", { type: "button", class: "hc-mark", "data-act": act, ...more, "aria-label": w().named(words, nameOf_(helper)), title: words, onclick }, icon(...PATHS[act]));
      return [
        one.state === "working" && mark("pause", w().pause, () => { pressOn(one, "pause", undefined, on("resume"), on("pause")); say(w().paused); }),
        // Until the package has written the pause, a press to go on would take its place in the file and be lost: the key waits, the keyboard on it.
        one.state === "paused" && mark("resume", w().resume, () => { if (cards.get(one.file)?.press !== "pause") pressOn(one, "resume", undefined, on("pause"), on("resume")); }, one.press === "pause" ? { "aria-disabled": "true", "aria-busy": "true" } : {}),
        mark("stop", w().stop, () => { notes.delete(agent); pressOn(one, "stop", undefined, on("tell"), on("stop")); say(w().stopped(clock(Date.now()))); }),
      ];
    }
    /**
     * ⋮, as main's (`moreMenu` in src/web/plugins-row.ts, `menu` in src/web/forms.ts): the arrows open it, Escape and Tab close it, a press
     * outside or the window left too. Its one row removes the helper, after a question; while pi has that, the key shows the ring, says what
     * it waits for and opens nothing. A plugin's helper has no ⋮, since it goes with its plugin.
     */
    function moreKey(helper) {
      const { agent } = helper, open = menuFor === agent, waits = removing.has(agent);
      const title = waits ? w().removing(nameOf_(helper)) : w().options;
      const show = () => { if (waits) return; menuFor = agent; draw(); focusCard(agent, '[data-act="remove-helper"]'); };
      return h("div", { class: "hc-more" },
        h("button", { type: "button", class: "hc-mark", "data-act": "options", title, ...(waits ? { "aria-label": title, "aria-disabled": "true", "aria-busy": "true" } : { "aria-label": w().named(title, nameOf_(helper)), "aria-haspopup": "menu", "aria-expanded": String(open) }),
          onclick: () => { if (menuFor === agent) shutMenu(true); else show(); },
          onkeydown: (event) => { if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); show(); } } }, waits ? ring() : icon(...PATHS.more)),
        open && h("div", { class: "hc-menu", role: "menu", "aria-label": w().options, onkeydown: (event) => {
          if (["Escape", "ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) event.preventDefault();
          // From the key, so Tab goes on from it, as main's.
          if (event.key === "Escape" || event.key === "Tab") shutMenu(true);
        } }, h("button", { type: "button", role: "menuitem", tabindex: "-1", "data-act": "remove-helper", onclick: () => ask(helper) }, w().removeHelper)));
    }
    /** The menu shut where it stands: nothing is drawn again, so a press outside that shuts it still lands on what it pressed. */
    function shutMenu(back) {
      const key = ofCard(cardOf(menuFor), '[data-act="options"]')[0];
      menuFor = undefined;
      page.querySelector(".hc-menu")?.remove();
      key?.setAttribute("aria-expanded", "false");
      if (back) key?.focus({ preventScroll: true });
    }
    window.addEventListener("pointerdown", (event) => { if (menuFor !== undefined && event.target.closest?.(".hc-more") === null) shutMenu(false); }, true);
    // The keyboard is not taken back to ⋮, which would take it from where it went.
    window.addEventListener("blur", () => { if (menuFor !== undefined) shutMenu(false); });

    /** The question before a helper is removed, as 定时任务's before its ×: the keyboard on 取消, Escape back to the key. */
    function ask(helper) {
      const { agent } = helper;
      menuFor = undefined;
      saying.delete(agent);
      notes.delete(agent);
      asking.add(agent);
      draw();
      focusCard(agent, '[data-act="keep"]');
    }
    function removalAsk(helper) {
      const { agent } = helper, id = `ask-${agent}`;
      const keep = () => { asking.delete(agent); draw(); focusCard(agent, '[data-act="options"]'); };
      const theirs = [...cards.values()].filter((one) => one.agent === agent), older = unreadOf(agent) > 0;
      // It names what this helper has. Its tasks are those cx-schedule's part has drawn; its older stretches, not read, may have written files.
      const has = { rules: helper.rules.length > 0, tasks: hasRow(placed.get(agent)?.tasks), talk: theirs.length > 0 || older, past: hasPast(agent, theirs), files: theirs.some((one) => one.files.length > 0) || older };
      return h("div", { class: "hc-ask", role: "group", "aria-labelledby": id, onkeydown: (event) => { if (event.key === "Escape") { event.preventDefault(); keep(); } } },
        h("p", { id, dir: "auto" }, w().removeAsk(nameOf_(helper), has)), h("div", {},
          h("button", { type: "button", "data-act": "keep", onclick: keep }, w().cancel),
          h("button", { type: "button", "data-act": "remove-yes", onclick: () => { void removeHelper(helper); } }, w().del)));
    }
    /**
     * A helper removed, by the package's own command (`remove-helper.ts`): the card stays, the ring in ⋮'s place, while the package stops
     * what is at work, ten seconds at most. Answered, it leaves with what the seller had open on it; refused, it stays, with main's line.
     */
    async function removeHelper(helper) {
      const { agent, file } = helper;
      asking.delete(agent);
      removing.add(agent);
      pressedAgain(file);
      draw();
      focusCard(agent, '[data-act="options"]');
      try { await board.command("cx-subagents", `remove ${agent}`); } catch {
        removing.delete(agent);
        refusedOn(file);
        return;
      }
      removing.delete(agent);
      gone.set(agent, reads);
      for (const open of [saying, notes, rulesOpen, boxes]) open.delete(agent);
      draw();
      say(w().removedHelper);
    }

    /** How a stretch stands or how it ended, and how long while it is at work. */
    function stateLine(one, tag, id) {
      const age = atWork(one) ? h("span", { class: "hc-age", "data-age": one.file, "aria-label": w().ran(span(ran(one))) }, span(ran(one))) : null;
      return h(tag, { class: "hc-now", id }, startedMark(one), h("span", { class: "hc-line" }, nowLine(one)), age);
    }
    /** The head: at rest it has no line for how it stands, and no room kept for one. */
    function headOf(helper, jobs, now) {
      const isBusy = jobs.some((one) => one.state === "working"), figure = helperFace(helper, jobs), id = cardId(helper.agent);
      const facts = () => ({ name: nameOf_(helper), line: document.getElementById(id)?.querySelector(".hc-state .hc-line")?.textContent, figure: isBusy ? "analysing" : "ready", ...chosenIn(helpers.get(helper.agent) ?? helper) });
      return h("div", { class: "hc-head" }, helper.file === undefined ? figure : faceKey(id, figure, nameOf_(helper), facts, (chosen) => { void choose(helper, chosen); }), h("div", { class: "hc-id" },
        h("div", { class: "hc-top" }, h("h3", { class: "hc-name", id: `${cardId(helper.agent)}-name`, dir: "auto" }, nameOf_(helper)),
          h("div", { class: "hc-acts" }, hears(now) ? tellKey(helper) : h("span", { class: "hc-room" }), helper.by === undefined && helper.file !== undefined && moreKey(helper))),
        now !== undefined && h("div", { class: "hc-state" }, stateLine(now, "p"), h("div", { class: "hc-acts" }, workKeys(helper, now)))));
    }
    /** What the head's keys open, right under it: the question, the line of a press refused, the message box, 「已交给 cx」. */
    function underHead(helper, now) {
      const { agent, file } = helper, asks = asking.has(agent), says = saying.has(agent) && !asks;
      return [asks && removalAsk(helper), now !== undefined && badLine(now.file), file !== undefined && badLine(file), says && sayBox(helper), notes.has(agent) && !says && !asks && h("p", { class: "hc-note" }, w().sent)];
    }

    /**
     * A stretch taken off the list, pressed in its own view alone (on the list, what the × removes was unclear, ruled 2026-12-10): back to
     * the list it was opened from, the keyboard on the row now in its place, else the one before; else on the card.
     */
    function removeJob(one) {
      const before = view;
      const listed = view?.back?.kind === "list" ? pastOf(one.agent) : [], at = listed.findIndex((each) => each.file === one.file);
      view = view?.back ?? null;
      // Refused, the job comes back where it was pressed, the keyboard on its remove key, the line under it; unless the seller moved on.
      // The press's own draw may close a list it emptied: the view as it stands then is the one the seller has not left.
      let left;
      void pressOn(one, "remove", () => { if (view === left) view = before; }, () => {
        left = view;
        const listedNow = [...page.querySelectorAll(".hc-all .hc-run")];
        const next = listedNow[Math.min(Math.max(at, 0), listedNow.length - 1)]?.querySelector('[data-act="open"]');
        const to = next ?? ofCard(cardOf(one.agent), '[data-act="jobs"]')[0] ?? ofCard(cardOf(one.agent), "[data-act]")[0] ?? page.querySelector('[data-act="back"], .hc-helper [data-act], .board-empty') ?? undefined;
        to?.focus({ preventScroll: true });
        return to;
      }, () => { const to = page.querySelector('.hc-unlist [data-act="remove"]'); to?.focus({ preventScroll: true }); return to; });
      say(w().unlisted);
    }
    /** A helper's finished stretches, newest first, as its list draws them. */
    const pastOf = (agent) => [...cards.values()].filter((one) => one.agent === agent && !atWork(one)).sort((a, b) => b.at - a.at || (a.file < b.file ? 1 : -1));
    /** Whether a helper has a stretch behind it, however that ended, read by now or only named by the tab's list. */
    const hasPast = (agent, jobs) => jobs.some((one) => !atWork(one)) || unreadOf(agent) > 0;

    const labelOf = (one, tag) => (one.pieces.some((_, n) => naming.has(lineKey(one, n))) ? { "aria-label": namesOf(one) } : { "aria-labelledby": lineIds(one, tag) });
    /** The stretch at work, on its helper's card: its pieces, then the steps, what it left running, the files and the references of the whole of it. */
    const stretch = (one, commands) => h("section", { class: "hc-card hc-job", id: one.file, "data-state": one.state, ...labelOf(one, "h4") }, linesOf(one, "h4"), stepsOf(one), commands, lists(one));
    /** A finished stretch in its helper's list: its pieces over the line that says how it ended, the whole of it one press into its view. */
    const rowOf = (one) => h("li", { class: "hc-card hc-run", id: one.file, "data-state": one.state },
      h("button", { type: "button", class: "hc-open", "data-act": "open", "aria-labelledby": lineIds(one, "span"), "aria-describedby": `${one.file}-now`, onclick: () => openJob(one) },
        one.pieces.map((title, n) => h("span", { class: "hc-run-name", id: lineId(one, n, "span"), dir: "auto", title }, title)), stateLine(one, "span", `${one.file}-now`)));
    /** A stretch in a view of its own: its work as the card draws it, every file of it, and once it is over the × that takes it off the list; the files stay. */
    const workOf = (one) => h("article", { class: "entry hc-card", id: one.file, "data-state": one.state, ...labelOf(one, "h3") },
      h("div", { class: "hc-job" }, linesOf(one, "h3"), badLine(one.file), stepsOf(one), one.files.length > 0 && filesOf(one.files)),
      !atWork(one) && h("div", { class: "hc-unlist" }, h("button", { type: "button", class: "hc-quiet", "data-act": "remove", "aria-label": w().named(w().unlist, namesOf(one)),
        onclick: () => removeJob(one) }, icon("M6.5 6.5l11 11", "M17.5 6.5l-11 11"), h("span", {}, w().unlist))));
    /** The line of a press that did not go through, in the task rows' form (`.tk-bad`): an alert once, then drawn plain. */
    function badLine(file) {
      const said = jobFailed.get(file);
      if (said === undefined) return null;
      jobFailed.set(file, true);
      return h("p", { class: "tk-bad", role: said ? undefined : "alert" }, w().notDone);
    }

    // ---- 定时任务 and 后台命令 on a helper's card ----
    /**
     * Both are cx-schedule's own parts, each drawing this helper's rows from its own tab with its own keys, under headings drawn as 指令's,
     * where the board says this page reaches the tab: with cx-schedule not installed there is no block and no word about it. An element is
     * made once a helper and put back at each draw, since it keeps its rows, its open question and its presses. With no row it stands
     * alone and out of sight, where it goes on reading; its first row and its last draw the card again, whose heading comes and goes so.
     */
    const placed = new Map();
    const hasRow = (part) => part?.querySelector(".tk-row") != null;
    function placedPart(agent, name) {
      const part = h(name, { runner: agent, fit: "card" });
      let had = false;
      new MutationObserver(() => { if (hasRow(part) !== had) { had = !had; draw(); } }).observe(part, { childList: true, subtree: true });
      part.none = () => ofCard(cardOf(agent), "[data-act]")[0];
      return part;
    }
    function partBlock(helper, key) {
      if (board?.context?.reaches?.includes("background-tasks") !== true) return null;
      const { agent } = helper;
      if (!placed.has(agent)) placed.set(agent, Object.fromEntries(Object.entries(PARTS).map(([each, name]) => [each, placedPart(agent, name)])));
      const part = placed.get(agent)[key], id = `${key}-${agent}`;
      if (!hasRow(part)) return h("div", { class: "unseen hc-bare" }, part);
      return h("section", { class: "hc-tasks", "aria-labelledby": id },
        h("div", { class: "hc-rules-head" }, h("h4", { class: "hc-rules-name", id }, key === "tasks" ? w().schedule : w().commands)),
        part);
    }

    /** A helper's card, what is happening now first: the head, the stretch at work with the commands it left running, then what stays, and at the foot what it did before. */
    function helperCard({ helper, jobs }) {
      const now = jobs.find(atWork), id = cardId(helper.agent);
      return h("li", {}, h("article", { class: "entry hc-helper", id, "data-agent": helper.agent, "data-state": now === undefined ? "rest" : now.state === "working" ? "working" : "going", "aria-labelledby": `${id}-name` },
        headOf(helper, jobs, now),
        underHead(helper, now),
        now !== undefined ? h("div", { class: "hc-going" }, stretch(now, partBlock(helper, "commands"))) : partBlock(helper, "commands"),
        partBlock(helper, "tasks"),
        rulesPart(helper),
        footOf(helper, jobs)));
    }
    const footOf = (helper, jobs) => hasPast(helper.agent, jobs) && h("div", { class: "hc-foot" }, h("button", { type: "button", class: "hc-quiet", "data-act": "jobs", onclick: () => openList(helper.agent) }, h("span", {}, w().past), turn()));

    /**
     * 指令: a heading, one quote key for the whole, titled by the helper, and the rules one a line. Past three the first two and one press
     * that brings the rest in place, the keyboard on the first of them, and 「收起」 that folds them again, the keyboard on that press.
     */
    function rulesPart(helper) {
      const { agent, file, rules: all } = helper;
      // A helper whose file the tab lists but has not answered has instructions not yet known: none are drawn.
      if (file === undefined && (inTab === undefined || inTab.has(`agent-${agent}.md`))) return null;
      const long = all.length > 3, open = rulesOpen.has(agent), title = w().ruleTitle(nameOf_(helper)), id = `rules-${agent}`;
      const fold = () => { if (open) rulesOpen.delete(agent); else rulesOpen.add(agent); const before = pageHeight(); draw(); const to = focusCard(agent, open ? '[data-act="rest"]' : '[data-rule="2"]'); if (open) reveal(() => to, before); };
      return h("section", { class: "hc-rules", "aria-labelledby": id },
        h("div", { class: "hc-rules-head" }, h("h4", { class: "hc-rules-name", id }, w().rules),
          board?.context?.quote !== false && typeof board?.quote === "function" && h("button", { type: "button", class: "hc-mark", "data-act": "quote", "aria-label": w().named(w().quote, title), title: w().quote,
            onclick: () => void Promise.resolve(board.quote({ text: all.length > 0 ? all.join("\n") : w().noRules, ...(file !== undefined ? { card: file, ...(tab === undefined ? {} : { tab }), title: nameOf_(helper) } : { title }) })).catch(() => {}) }, icon(...QUOTE))),
        all.length === 0 ? h("p", { class: "hc-note" }, w().noRules)
          : h("ul", { class: "hc-rules-list" }, (long && !open ? all.slice(0, 2) : all).map((words, n) => h("li", { class: "hc-rule", "data-rule": String(n), dir: "auto", tabindex: n === 2 ? "-1" : undefined }, words)),
            long && h("li", {}, h("button", { type: "button", class: "hc-quiet", "data-act": "rest", "aria-expanded": String(open), onclick: fold }, h("span", {}, open ? w().less : w().more(all.length - 2))))));
    }

    // ---- The views, all by one hand ----
    const pressedLine = (words) => h("h3", { class: "hc-now", id: "whole-name", tabindex: "-1" }, words);
    /**
     * A view: the way back (the cards' page by its name; on another package's page, whose name this one does not know, the helper), the
     * helper's head as its card has it, with what was pressed in the place of how it stands, then the boxes, in the cards' own columns.
     */
    function viewOf({ id, helper, from = tab === undefined ? w().page : nameOf_(helper), state, isBusy = false, line }, boxes) {
      return h("div", { class: "hc-all", id, "data-agent": helper.agent, "data-state": state, onkeydown: leaveOnEscape },
        h("div", { class: "hc-back" }, h("button", { type: "button", class: "hc-quiet", "data-act": "back", onclick: leave }, w().back(from))),
        h("div", { class: "hc-head" }, face({ face: helper.face, state: isBusy ? "working" : "done" }), h("div", { class: "hc-id" },
          h("div", { class: "hc-top" }, h("h2", { class: "hc-name", dir: "auto" }, nameOf_(helper))), h("div", { class: "hc-state" }, line))),
        inColumns("div", boxes));
    }
    /** A helper's finished stretches, a row each, newest first, each opening that stretch. The one at work stands on the card. */
    const listView = ({ helper, jobs }) => viewOf({ id: `list-${helper.agent}`, helper, isBusy: jobs.some((one) => one.state === "working"), line: pressedLine(w().past) },
      [h("section", { class: "entry", "aria-labelledby": "whole-name" }, h("ul", { class: "hc-runs" }, pastOf(helper.agent).map(rowOf)))]);
    /** What a stretch read, and nothing else of it: a card a site, a row a page. */
    const readsView = (one) => viewOf({ id: `reads-${one.file}`, helper: helperOf(one), isBusy: one.state === "working", line: pressedLine(w().references(one.reads.length)) },
      readsOf(one, (...parts) => h("section", { class: "entry hc-reads" }, parts)));
    /** Every file a stretch wrote, where the card shows the first two. */
    const filesView = (one) => viewOf({ id: `files-${one.file}`, helper: helperOf(one), isBusy: one.state === "working", line: pressedLine(w().createdFiles(one.files.length)) },
      [h("section", { class: "entry", "aria-labelledby": "whole-name" }, filesOf(one.files))]);
    /** One stretch whole: how it ended in the helper's head, its work, and what it read beside it. */
    function jobView(one) {
      const reads = one.reads.length > 0 && h("section", { class: "entry hc-part", id: "part-reads", "aria-labelledby": "whole-reads" },
        h("h3", { id: "whole-reads" }, w().references(one.reads.length)), readsOf(one, (...parts) => h("div", { class: "hc-reads" }, parts)));
      return viewOf({ id: `view-${one.file}`, helper: helperOf(one), from: view?.back?.kind === "list" ? w().past : undefined, state: one.state, isBusy: one.state === "working", line: stateLine(one, "p") },
        [workOf(one), reads].filter(Boolean));
    }

    /** The helpers as the page draws them, each from the time its file stands until it is removed, with its stretches, the one at work first and then newest first. */
    function groupsNow() {
      const byAgent = new Map();
      for (const one of cards.values()) { if (!byAgent.has(one.agent)) byAgent.set(one.agent, []); byAgent.get(one.agent).push(one); }
      for (const one of unread.values()) if (!byAgent.has(one.agent)) byAgent.set(one.agent, []);
      const out = [];
      for (const agent of new Set([...helpers.keys(), ...byAgent.keys()])) {
        const helper = helpers.get(agent) ?? helperOf({ agent, face: byAgent.get(agent)?.[0]?.face ?? 0 });
        if ((only !== undefined && agent !== only) || gone.has(agent)) continue;
        const jobs = (byAgent.get(agent) ?? []).sort((a, b) => Number(atWork(b)) - Number(atWork(a)) || b.at - a.at || (a.file < b.file ? 1 : -1));
        out.push({ helper, jobs });
      }
      // In the order the helpers came (the time their file says; else their earliest job): a card never changes its place as work comes
      // and goes (sheet 9, 「卡片从不换顺序」).
      const came = (group) => group.helper.since ?? Math.min(...group.jobs.map((one) => one.at), Infinity);
      return out.sort((a, b) => came(a) - came(b) || (a.helper.agent < b.helper.agent ? -1 : 1));
    }

    // ---- One more helper ----
    /**
     * A line at the end of the list, which opens where it stands into the card the new helper will have: its face, its name typed where the
     * name will stand, 指令 under it in one box that grows, the presses under the card, where the line stood.
     */
    const ADD = "add-helper";
    /** A key of an input method's composition; 229 is how a browser that has just ended one reports the key that ended it. */
    const isComposing = (event) => event.isComposing || event.keyCode === 229;
    /** Whether the line has been pressed, and whether the new helper's file is on its way to the tab. */
    let isOpen = false, isAdding = false;
    /** The card's fields and its key, made once and put back at each draw, so the words, the caret and the keyboard stay. */
    let fresh;
    const newCard = () => document.getElementById(ADD);
    const addNow = (act) => ofCard(newCard(), `[data-act="${act}"]`)[0];

    const addLine = () => h("li", { class: "hc-add", id: ADD }, h("button", { type: "button", class: "hc-add-line", "data-act": "open-add", onclick: openAdd },
      h("span", { class: "hc-add-mark", "aria-hidden": "true" }, icon("M12 5v14", "M5 12h14")), h("span", {}, w().add)));
    function openAdd() {
      const before = pageHeight();
      isOpen = true;
      draw();
      fresh.name.focus({ preventScroll: true });
      reveal(newCard, before);
    }
    /** Put away with what was typed in it, the keyboard back on the line. */
    function shutAdd() {
      isOpen = false;
      fresh = undefined;
      pressedAgain(ADD);
      draw();
      addNow("open-add")?.focus({ preventScroll: true });
    }
    function newFields() {
      const name = h("input", { type: "text", class: "entry-field", dir: "auto", autocomplete: "off", "data-act": "new-name" });
      const rules = h("textarea", { class: "entry-field", dir: "auto", "aria-labelledby": `${ADD}-rules`, "data-act": "new-rules" });
      const key = h("button", { type: "button", class: "primary", "data-act": "add", onclick: () => { void addHelper(); } });
      const ready = () => { key.disabled = !isAdding && name.value.trim() === ""; };
      name.addEventListener("input", ready);
      // Enter in the name goes on to the box. In the box Enter is a new line, and with ⌘ or Ctrl it adds.
      name.addEventListener("keydown", (event) => { if (event.key === "Enter" && !isComposing(event)) { event.preventDefault(); rules.focus(); } });
      rules.addEventListener("keydown", (event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !isComposing(event)) { event.preventDefault(); void addHelper(); } });
      return { name, rules, key, ready, chosen: {} };
    }
    /** The fields and the key in the page's language, as each draw finds them. */
    function dressed() {
      fresh ??= newFields();
      const { name, rules, key, ready } = fresh;
      for (const field of [name, rules]) field.readOnly = isAdding;
      name.placeholder = w().name;
      name.setAttribute("aria-label", w().name);
      rules.placeholder = w().rulesHere;
      key.replaceChildren(w().add, isAdding ? ring() : "");
      if (isAdding) key.setAttribute("aria-busy", "true"); else key.removeAttribute("aria-busy");
      ready();
      return fresh;
    }
    function addCard() {
      const { name, rules, key } = dressed();
      const puts = (event) => { if (event.key === "Escape" && !isComposing(event) && !isAdding) { event.preventDefault(); shutAdd(); } };
      return h("li", { class: "hc-add", id: ADD, onkeydown: puts }, h("article", { class: "entry", "aria-label": w().add },
        h("div", { class: "hc-head" }, faceKey(ADD, face({ face: nextFace(), state: "new" }), name.value.trim(), () => ({ name: name.value.trim(), figure: "sleeping", ...fresh.chosen }), (chosen) => { if (fresh !== undefined) fresh.chosen = chosen; }), h("div", { class: "hc-id" }, name)),
        h("section", { class: "hc-rules" }, h("h4", { class: "hc-rules-name", id: `${ADD}-rules` }, w().rules), rules)),
      badLine(ADD),
      h("div", { class: "hc-add-keys" }, key, !isAdding && h("button", { type: "button", "data-act": "shut-add", onclick: shutAdd }, w().cancel)));
    }

    /** A name for the helper's file, by the moment: a deleted helper's never comes again, since a task on the organization's board may still name it. */
    const freshName = () => `helper-${Date.now().toString(36)}`;
    /** The face after the last one given, as the package gives them (`nextFace` in extensions/board-cards.ts). */
    const nextFace = () => Math.max(-1, ...[...helpers.values(), ...cards.values()].map((one) => one.face)) + 1;
    /**
     * The new helper's file written, as the package writes one for a helper cx makes, never over one that stands: its facts, then its 指令.
     * With words in 指令 its head says `press: "start"`, and the package hands it them as its first work. Its card stands in the place of
     * the one typed in, the keyboard on 发消息. Refused, the words stay, with main's line under them.
     */
    async function addHelper() {
      const { name, rules, key } = fresh, title = name.value.trim();
      if (title === "" || isAdding) return;
      const agent = freshName(), file = `agent-${agent}.md`, words = rules.value.trim();
      const facts = { kind: "agent", agent, title, face: nextFace(), since: new Date().toISOString(), by: "seller", ...fresh.chosen, ...(words === "" ? {} : { press: "start" }) };
      const text = `---\n${Object.entries(facts).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join("\n")}\n---\n${words === "" ? "" : `${words}\n`}`;
      isAdding = true;
      pressedAgain(ADD);
      draw();
      key.focus({ preventScroll: true });
      const before = pageHeight();
      let kept;
      try { kept = await board.write(at(file), text, { at: 0 }); } catch {
        isAdding = false;
        refusedOn(ADD);
        key.focus({ preventScroll: true });
        reveal(newCard, before);
        return;
      }
      isAdding = isOpen = false;
      fresh = undefined;
      helpers.set(agent, { ...readHelper(file, text), modified: kept?.modified });
      draw();
      focusCard(agent);
      reveal(() => cardOf(agent), before);
      say(w().added);
    }

    /** The page drawn from the cards: a card a helper, in the order they came, and after the last the line that adds one, but on the organization's board, where whose it would be has no answer; with no helper one sentence over that line. */
    function cardsPage(groups) {
      if (only !== undefined) return groups.length === 0 ? [] : h("ul", { class: "hc-list" }, groups.map(helperCard));
      const last = board?.context?.board === "organization" ? [] : [isOpen ? addCard() : addLine()], cells = [...groups.map(helperCard), ...last];
      const nobody = groups.length === 0 ? [h("p", { class: "board-empty", tabindex: "-1" }, w().empty)] : [];
      return cells.length === 0 ? nobody : [...nobody, inColumns("ul", cells)];
    }

    /**
     * On a wide board the cards stand in columns, across in the order they came, each a list of its own that runs down by itself: a card's
     * column is its place in the order, so none moves because another grew, and nothing is measured. The Inbox's widths (cx-board-tasks 0.5.4).
     */
    const WIDE = ["(min-width: 43.5rem)", "(min-width: 65rem)"].map((from) => matchMedia(from));
    for (const one of WIDE) one.addEventListener("change", () => draw());
    function inColumns(tag, cells) {
      const many = Math.min(cells.length, 1 + (tab === undefined ? WIDE.filter((one) => one.matches).length : 0));
      return h("div", { class: "hc-columns" }, Array.from({ length: many }, (_, at) => h(tag, { class: "hc-list" }, cells.filter((_, n) => n % many === at))));
    }
    let drawing = false;
    /** The views of one stretch, by what was pressed. */
    const OF_STRETCH = { reads: readsView, files: filesView, job: jobView };
    const HOSTS = ".hc-card, .hc-helper, .hc-all, .hc-add";
    /** The fields a seller writes in: drawn again, each keeps its words, its caret and the keyboard. */
    const isTyped = (act) => ["name-field", "say", "new-name", "new-rules"].includes(act);
    /** The helpers as last drawn, by name, in their order. */
    let order = [];
    function draw() {
      drawing = true;
      const focused = document.activeElement;
      // A key of a part's own is not drawn again here: its node goes back with its part, and the keyboard with it.
      const inPart = page.contains(focused) && focused.closest(PLACED) !== null;
      const held = inPart ? undefined : remembered(focused);
      fields = new Map([...page.querySelectorAll('[data-act="name-field"]')].filter((input) => naming.has(input.dataset.key)).map((input) => [input.dataset.key, input]));
      const caret = isTyped(held?.act) ? [focused.selectionStart, focused.selectionEnd] : undefined;
      // With the last helper removed the keyboard is on the empty line, which no card or view holds; the next draw (the board's
      // answer, a moment later) puts it on the new line, so it stays where the seller is and the next Tab goes on from there.
      const empty = !held && page.contains(focused) && focused?.classList?.contains("board-empty");
      const groups = groupsNow(), stood = order, on = focused?.closest?.("[data-agent]")?.dataset.agent;
      order = groups.map(({ helper }) => helper.agent);
      if (view?.file !== undefined && (!cards.has(view.file) || gone.has(cards.get(view.file).agent))) view = view.back ?? null;
      if (view?.kind === "list" && !groups.some((group) => group.helper.agent === view.agent && hasPast(view.agent, group.jobs))) view = null;
      page.replaceChildren(...[view === null ? cardsPage(groups) : view.kind === "list" ? listView(groups.find((group) => group.helper.agent === view.agent)) : OF_STRETCH[view.kind](cards.get(view.file))].flat());
      if (inPart && page.contains(focused)) focused.focus({ preventScroll: true });
      const typing = isTyped(held?.act);
      if (held && !typing) { const to = drawnAgain(held); if (to !== undefined) to.focus({ preventScroll: true }); else if (view) nameIt(); }
      if (empty) (page.querySelector(".board-empty") ?? page.querySelector("[data-act]"))?.focus({ preventScroll: true });
      if (typing) { const input = drawnAgain(held); input?.focus({ preventScroll: true }); if (caret !== undefined) input?.setSelectionRange?.(caret[0], caret[1]); }
      fields = new Map();
      drawing = false;
      watchEnd();
      if (on !== undefined && !order.includes(on)) handPlace(on, stood);
      if (held !== undefined && view === null) queueMicrotask(() => handOn(held));
    }
    /** A helper gone with the keyboard on its card or in its list: the keyboard goes to the next card of those that stood under it, else the nearest above, else the empty line. */
    function handPlace(agent, stood) {
      if (!document.hasFocus()) return;
      const at = stood.indexOf(agent);
      const to = [...stood.slice(at + 1), ...stood.slice(0, at).reverse()].find((one) => order.includes(one));
      (ofCard(cardOf(to), "[data-act]")[0] ?? page.querySelector(".board-empty"))?.focus({ preventScroll: true });
    }
    /** A key of the head that left by itself (the stretch ended, or waits for cx) hands the keyboard to its card's first key; a press has put it where it goes by then. */
    function handOn(held) {
      if (!document.hasFocus() || document.activeElement !== document.body) return;
      const card = document.getElementById(held.host)?.closest(".hc-helper") ?? cardOf(cards.get(held.host)?.agent);
      ofCard(card, "[data-act]")[0]?.focus({ preventScroll: true });
    }

    /** A control in the page by what finds it once the page is drawn again: the card or view it stands in, what it does, and which of several that do the same. One inside a part is itself. */
    function remembered(one) {
      if (!page.contains(one)) return undefined;
      if (one.closest(PLACED) !== null) return { node: one };
      const host = one.closest(HOSTS);
      if (host === null || !page.contains(host)) return undefined;
      const { act, rule, line } = one.dataset;
      return { host: host.id, part: one.closest(".hc-part")?.id ?? "", act, rule, line, key: one.dataset.cxFile ?? one.getAttribute("href") ?? one.id };
    }
    /** That control drawn again. A file box that gave its place to the press to the whole list, as a fourth file comes, hands the keyboard to that press. */
    function drawnAgain(held) {
      if (held?.node !== undefined) return page.contains(held.node) ? held.node : undefined;
      const host = held === undefined ? null : document.getElementById(held.host);
      if (host === null) return undefined;
      if (held.rule !== undefined) return ofCard(host, `[data-rule="${held.rule}"]`)[0];
      if (held.line !== undefined) return ofCard(host, `[data-act="${held.act}"][data-line="${held.line}"]`)[0];
      const same = ofCard(host, held.act ? `[data-act="${held.act}"]` : "[id]").find((one) => (one.dataset.cxFile ?? one.getAttribute("href") ?? one.id) === held.key && (one.closest(".hc-part")?.id ?? "") === held.part);
      if (same !== undefined || !held.act) return same;
      return ofCard(host, held.act === "file" ? '[data-act="all"]' : `[data-act="${held.act}"]`)[0];
    }

    // The control on a card a pointer is pressing, until its click or a key: what a name's field hands the press on to.
    let pressed = null;
    window.addEventListener("pointerdown", (event) => {
      const to = event.target.closest?.("[data-act]");
      pressed = to && to.dataset.act !== "name-field" ? remembered(to) ?? null : null;
    }, true);
    for (const kind of ["click", "keydown", "pointercancel"]) window.addEventListener(kind, () => { pressed = null; }, true);

    /** Reads the tab: each stretch or helper whose file is new or changed is read again. */
    let reading = Promise.resolve();
    /** The files the tab's last list named; none before a list has answered. */
    let inTab;
    let waiting = null;
    let reads = 0;
    /**
     * A read that fails, its list or a file it needs, arms one timer if none is armed, and it reads again AGAIN_MS later; a whole read
     * disarms it. Each read is a job of its own on the computer, bounded at 10 s there: a slow one is not asked faster than it answers.
     * With cx's computer off nothing is asked by the clock: the board says that files changed when it comes on. Where that word comes before
     * the computer is seen to be on, the page asks once more (`told`).
     */
    const AGAIN_MS = 3000;
    let again = null, told = false;
    const arm = (error) => { if (error?.message === "box_not_running" && !told) return; told = false; again ??= setTimeout(() => { again = null; read(); }, AGAIN_MS); };
    /**
     * At the open each helper's newest `AT_OPEN` runs, by their last write, are read: they hold the one at work, a paused one, and the
     * newest finished. Its older ones are known from the tab's list, by the helper their file's name gives (`helperIn`), and read `AT_OPEN`
     * more each time the end of its opened list comes into view; one whose name gives none is read at the open. At most `AT_ONCE` at a time.
     */
    const AT_OPEN = 8, AT_ONCE = 8;
    /** How many of each helper's newest runs are read; and the runs the list names and the page has not read, by file, each with its helper: finished until read. */
    const reach = new Map(), unread = new Map();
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
      try { listed = await board.list(tab === undefined ? undefined : { tab }); } catch (error) { arm(error); return; }
      // A file not read keeps what was last read of it, so the rest are drawn; the read is not whole.
      let missed;
      const own = listed.filter((one) => !one.file.includes("/"));
      inTab = new Set(own.map((one) => one.file));
      // Another package's page draws its own helper alone: another helper's file and runs are neither read nor counted there.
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
      const want = new Map([...own.filter((one) => (only === undefined ? HELPER_FILE.test(one.file) : one.file === `agent-${only}.md`)), ...toRead].map((one) => [one.file, one]));
      let changed = false;
      for (const file of [...cards.keys()]) if (!want.has(file)) { cards.delete(file); changed = true; }
      for (const [agent, one] of [...helpers]) if (!want.has(one.file)) { helpers.delete(agent); changed = true; }
      // This list was asked after pi removed these, so what it names is there: a helper of the same name is another.
      for (const [agent, before] of [...gone]) if (mine > before) { gone.delete(agent); changed = true; }
      for (const agent of [...placed.keys()]) if (!helpers.has(agent) && !runs.some((one) => (one.agent ?? cards.get(one.file)?.agent) === agent)) placed.delete(agent);
      const counted = [...unread.keys()].join("\n");
      if (counted !== lastCounted) { lastCounted = counted; changed = true; }
      await inTurn([
        ...[...want.values()].map((listedOne) => async () => {
          if (HELPER_FILE.test(listedOne.file)) {
            const had = [...helpers.values()].find((one) => one.file === listedOne.file);
            if (had !== undefined && had.modified === listedOne.modified) return;
            let raw;
            try { raw = await board.read(at(listedOne.file)); } catch (error) { missed = error; return; }
            const one = readHelper(listedOne.file, raw);
            if (one === undefined) return;
            helpers.set(one.agent, { ...one, modified: listedOne.modified });
            if (had !== undefined) changedSince(listedOne.file, mine);
            changed = true;
            return;
          }
          const had = cards.get(listedOne.file);
          if (had !== undefined && had.modified === listedOne.modified) return;
          let raw;
          try { raw = await board.read(at(listedOne.file)); } catch (error) { missed = error; return; }
          const one = readCard(listedOne.file, raw);
          if (one === undefined || one.press === "remove") { if (had !== undefined) { cards.delete(listedOne.file); changed = true; } return; }
          if (!atWork(one)) notes.delete(one.agent);
          // A piece being named keeps the name its field was opened on; pieces that came meanwhile are drawn.
          const pieces = one.pieces.map((each, n) => (had !== undefined && naming.has(`${listedOne.file}#${n}`) ? had.pieces[n] ?? each : each));
          cards.set(listedOne.file, { ...one, pieces, modified: listedOne.modified });
          if (had !== undefined) changedSince(listedOne.file, mine);
          changed = true;
        }),
      ]);
      if (missed) arm(missed); else { clearTimeout(again); again = null; told = false; }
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
    board.on("files", (given) => { if (tab === undefined || !Array.isArray(given?.files) || given.files.some((one) => one.tab === tab)) { told = true; read(); } });
    if (tab === undefined) {
      board.on("context", () => { root.lang = zh() ? "zh" : "en"; document.title = w().page; draw(); });
      board.on("focus", (file) => { if (cards.size === 0 && helpers.size === 0) waiting = file; else focusOn_(file); });
      root.lang = zh() ? "zh" : "en";
      document.title = w().page;
    } else board.on("context", () => draw());
    read();
    // How long each helper at work has run, kept up to the second.
    setInterval(() => {
      for (const one of cards.values()) if (one.state === "working" || one.state === "waiting") for (const at of page.querySelectorAll(`[data-age="${CSS.escape(one.file)}"]`)) { const words = span(ran(one)); if (at.textContent !== words) { at.textContent = words; at.setAttribute("aria-label", w().ran(words)); } }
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
