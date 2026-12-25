import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Window } from "happy-dom";
import { afterEach, expect, it } from "vitest";
import { cardText, type Card } from "../extensions/board-cards.js";
import { ROOT } from "./world.js";

const windows: Window[] = [];
afterEach(async () => { for (const window of windows.splice(0)) await window.happyDOM.close(); });

type Press = { click(): void; focus(): void; getAttribute(name: string): string | null; id: string };
const settle = async (): Promise<void> => { for (let n = 0; n < 20; n++) await new Promise((done) => setTimeout(done, 0)); };
const T0 = Date.UTC(2026, 10, 19, 8, 0, 0);
const card = (file: string, more: Partial<Card>): Card => ({ file, name: file, face: 0, state: "working", at: T0, run: file, task: "task", ...more });
const helperFile = (agent: string, title: unknown, face: number, rules: string[] = []): [string, string] =>
  [`agent-${agent}.md`, `---\nkind: "agent"\nagent: ${JSON.stringify(agent)}\ntitle: ${JSON.stringify(title)}\nface: ${face}\nsince: ${JSON.stringify(new Date(T0 - 1).toISOString())}\n---\n${rules.map((one) => `${one}\n`).join("")}`];
/** A task's card in cx-schedule's own tab, which its part reads. */
const task = (id: string, name: string, runner: string): [string, string] => [`schedule-${id}.md`, `---\n${Object.entries({
  kind: "task", type: "schedule", id, name, schedule: { type: "cron", expr: "30 8 * * 1-5" }, enabled: true, runner, next: T0 + 86_400_000, runs: [],
}).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join("\n")}\n---\n`];

/** The two modules as the board puts them in a page of another package: cx-schedule's, with its part, then the card's. */
const helpersPage = readFileSync(join(ROOT, "page", "helpers.html"), "utf8");
const ROW_START = "/* task-row.js: from here to its end mark, written by scripts/fill-task-row.mjs */\n";
const rowModule = helpersPage.slice(helpersPage.indexOf(ROW_START) + ROW_START.length, helpersPage.indexOf("\n/* task-row.js: end */"));
const cardModule = readFileSync(join(ROOT, "page", "helper-card.js"), "utf8");

/**
 * Another package's page, the Buy Box page, which requires cx Helpers: its own words around one element the card is mounted in. The
 * board's bridge is stood in for as the platform gives a page that reaches the 帮手 tab and cx-schedule's: `list({ tab })`, `read({ tab, file })`,
 * `write({ tab, file }, text)`, and the `files` notice with each reached entry carrying its `tab`. The page's own tab holds nothing here.
 */
/** `reaches` null: a board without the rule, which names none. */
/** `by: "part"`: the page places the card as the part, the element the module defines, and calls nothing itself. */
function host(helpers: Record<string, string>, reaches: unknown = ["helpers", "background-tasks"], locale: "zh" | "en" = "zh", by: "call" | "part" = "call") {
  const window = new Window({ url: "https://pages.invalid/", settings: { disableJavaScriptEvaluation: true } });
  windows.push(window);
  window.document.write('<!doctype html><html><head></head><body class="kit"><main id="host"><h1>Buy Box</h1><div id="buy"></div><p id="stores">stores</p></main></body></html>');
  window.document.documentElement.dataset["locale"] = locale;
  const store = new Map(Object.entries(helpers).map(([file, text], n) => [file, { text, modified: 1 + n }]));
  const heard = new Map<string, ((value?: unknown) => void)[]>();
  const asked: string[] = [];
  const called: string[] = [];
  /** What the board refuses next: the next `write` many writes, and one read of each file named. */
  const refuse: { writes: number; reads: Set<string>; hold?: Promise<void> } = { writes: 0, reads: new Set<string>() };
  const TABS = ["helpers", "background-tasks"], tabOf = (file: string) => TABS[Number(file.startsWith("schedule-"))];
  const named = (at: unknown): string => { const one = at as { tab?: unknown; file?: unknown }; if (one?.tab !== tabOf(String(one?.file))) throw new Error("no_reach"); return String(one.file); };
  const cxBoard = {
    context: { locale, ...(reaches === null ? {} : { reaches }) },
    on: (name: string, listener: (value?: unknown) => void) => { heard.set(name, [...(heard.get(name) ?? []), listener]); },
    list: async (given?: { tab?: string }) => { asked.push(`list ${given?.tab}`); if (!TABS.includes(String(given?.tab))) return []; return [...store].filter(([file]) => tabOf(file) === given!.tab).map(([file, one]) => ({ file, modified: one.modified, size: one.text.length })); },
    read: async (at: unknown) => { const file = named(at); asked.push(`read ${tabOf(file)}/${file}`); if (refuse.reads.delete(file)) throw new Error("box_not_running"); const one = store.get(file); if (one === undefined) throw new Error("no_file"); return one.text; },
    write: async (at: unknown, text: string) => { const file = named(at); asked.push(`write helpers/${file}`); if (refuse.hold) await refuse.hold; if (refuse.writes > 0) { refuse.writes--; throw new Error("no_press"); } const one = { text, modified: (store.get(file)?.modified ?? 0) + 1 }; store.set(file, one); return { file, modified: one.modified, size: text.length }; },
    send: async (text: string, options?: { card?: unknown; tab?: unknown }) => { asked.push(`send ${JSON.stringify(options)} ${text}`); return "sent"; },
    quote: async (given: { text: string; card?: unknown; tab?: unknown; title?: string }) => { asked.push(`quote ${JSON.stringify({ card: given.card, tab: given.tab })} ${given.title}`); },
    show: async (...args: unknown[]) => { asked.push(`show ${JSON.stringify(args)}`); },
    command: async (name: string, text: string) => { called.push(`${name} ${text}`); return "handled"; },
    box: ({ send }: { send: (text: string) => Promise<unknown> }) => {
      const box = window.document.createElement("div");
      box.className = "cx-box";
      const field = window.document.createElement("textarea");
      field.addEventListener("keydown", (raw) => { const event = raw as unknown as { key: string; preventDefault(): void }; if (event.key === "Enter") { event.preventDefault(); void send(field.value); } });
      box.append(field);
      return box;
    },
  };
  Object.assign(window, { cxBoard });
  const mount = by === "call"
    ? 'window.shown = window.cxHelperCard({ where: document.getElementById("buy"), agent: "buy-box", tab: "helpers" });'
    : 'const part = document.createElement("cx-subagents-helper-card"); part.setAttribute("agent", "buy-box"); document.getElementById("buy").append(part);';
  const script = `${rowModule}\n${cardModule}\n${mount}`;
  new Function("window", "document", "CSS", "setInterval", "queueMicrotask", "MutationObserver", "matchMedia", script)(window, window.document, window.CSS, () => 0, (run: () => void) => queueMicrotask(run), window.MutationObserver, () => ({ matches: true, addEventListener: () => {} }));
  const hear = async (name: string, value?: unknown) => { for (const one of heard.get(name) ?? []) one(value); await settle(); };
  const where = by === "call" ? window.document.getElementById("buy")! : window.document.querySelector("#buy > cx-subagents-helper-card")!;
  const press = (selector: string) => { const one = where.querySelector(selector) as unknown as Press | null; if (one === null) throw new Error(`no ${selector}`); one.focus(); one.click(); };
  return { window, document: window.document, where, store, asked, called, refuse, hear, press, shown: (window as unknown as { shown: unknown }).shown };
}

const tab = (one: Card): [string, string] => [one.file, cardText(one)];
const BUY_BOX = { zh: "Buy Box 帮手", en: "Buy Box helper" };

it("draws the one helper it is mounted for, read from the 帮手 tab by name, with the 定时任务 line signed for another page", async () => {
  const p = host(Object.fromEntries([
    helperFile("buy-box", BUY_BOX, 4, ["每 2 小时检查一次"]), helperFile("helper", "helper", 0),
    tab(card("a-subagent-1.md", { agent: "buy-box", name: "守护 B0A", state: "working", at: T0 + 5 })),
    tab(card("c-subagent-3.md", { name: "价格检查", state: "done", at: T0, ended: T0 + 60_000, took: 60 })),
    task("t1", "每天守护 Buy Box", "buy-box"), task("t2", "别人的", "helper"),
  ]));
  await settle();
  expect(p.shown).toBe(true);
  // One card, the Buy Box helper's alone; the host's own words around it stand as they were.
  expect([...p.where.querySelectorAll(".hc-helper")].map((one) => one.querySelector(".hc-top .hc-name")?.textContent)).toEqual(["Buy Box 帮手"]);
  expect([p.document.querySelector("#host > h1")?.textContent, p.document.querySelector("#stores")?.textContent]).toEqual(["Buy Box", "stores"]);
  expect([...p.where.querySelectorAll(".tk-row .tk-name")].map((one) => one.textContent)).toEqual(["每天守护 Buy Box"]);
  expect(p.where.querySelector(".hc-tasks .hc-note")?.textContent).toBe("定时任务只在 cx 的电脑开机时运行，即你正在使用 cx 时，或在「cx 的电脑」卡片里把「自动关机」设为「永不」之后。");
  // Every call named the 帮手 tab: the page's own tab was never listed or read.
  expect(p.asked.every((one) => /^(list|read) (helpers|background-tasks)(\/|$)/.test(one))).toBe(true);
  // One column, whatever the page's width: the card stands in the place its page gives it.
  expect(p.where.querySelectorAll(".hc-columns > .hc-list")).toHaveLength(0);
  p.document.documentElement.dataset["locale"] = "en";
  await p.hear("context");
  expect([p.where.querySelector(".hc-helper .hc-top .hc-name")?.textContent, p.where.querySelector(".hc-tasks .hc-note")?.textContent])
    .toEqual(["Buy Box helper", "Scheduled tasks run only while cx's computer is on, that is, while you use cx or after you set Switch off when idle to Never on cx's computer card."]);
});

it("reads the file of the one helper it is mounted for and no other's", async () => {
  const agent = (name: string) => `---\nkind: "agent"\nagent: ${JSON.stringify(name)}\ntitle: ${JSON.stringify(name)}\nface: 4\n---\n`;
  const page = host({ "agent-buy-box.md": agent("buy-box"), "agent-helper.md": agent("helper"), "agent-helper-2.md": agent("helper-2") });
  await settle();
  await page.hear("files", [{ file: "agent-helper.md", tab: "helpers" }]);
  expect(page.asked.filter((one) => one.startsWith("read "))).toEqual(["read helpers/agent-buy-box.md"]);
  expect(page.where.textContent).toContain("buy-box");
});

it("draws the same card where the page places the part by its name, in the element, once however often the element is put back", async () => {
  const files = Object.fromEntries([helperFile("buy-box", BUY_BOX, 4), helperFile("helper", "helper", 0), task("t1", "每天守护 Buy Box", "buy-box")]);
  const p = host(files, ["helpers", "background-tasks"], "zh", "part");
  await settle();
  expect([...p.where.querySelectorAll(".hc-helper")].map((one) => one.querySelector(".hc-top .hc-name")?.textContent)).toEqual(["Buy Box 帮手"]);
  expect([...p.where.querySelectorAll(".tk-row .tk-name")].map((one) => one.textContent)).toEqual(["每天守护 Buy Box"]);
  const lists = p.asked.filter((one) => one === "list helpers").length;
  // Moved within the page, the element keeps what it drew and reads nothing again.
  p.document.getElementById("stores")!.append(p.where);
  await settle();
  expect(p.where.querySelectorAll(".hc-helper")).toHaveLength(1);
  expect(p.asked.filter((one) => one === "list helpers")).toHaveLength(lists);
});

it("presses every key of the card through the 帮手 tab: the task row's three, rename, pause, stop, a message and 引用", async () => {
  const p = host(Object.fromEntries([
    helperFile("buy-box", BUY_BOX, 4, ["每 2 小时检查一次"]),
    tab(card("a-subagent-1.md", { agent: "buy-box", name: "守护 B0A", state: "working", at: T0 + 5 })),
    task("t1", "每天守护 Buy Box", "buy-box"),
  ]));
  await settle();
  p.press('.tk-row [data-act="run"]');
  await settle();
  p.press('.tk-row [data-act="switch"]');
  await settle();
  expect(p.called).toEqual(["cron run t1", "cron disable t1"]);
  p.press('.tk-row [data-act="delete"]');
  await settle();
  p.press('.tk-row [data-act="delete-yes"]');
  await settle();
  expect(p.called).toEqual(["cron run t1", "cron disable t1", "cron delete t1"]);

  p.press('[data-act="name"]');
  await settle();
  const field = p.where.querySelector('[data-act="name-field"]') as unknown as { value: string; dispatchEvent(event: unknown): boolean };
  field.value = "守护 B0C";
  field.dispatchEvent(new p.window.KeyboardEvent("keydown", { key: "Enter" }));
  await settle();
  expect(p.store.get("a-subagent-1.md")?.text).toContain('title: "守护 B0C"');

  p.press('[data-act="tell"]');
  await settle();
  const box = p.where.querySelector('[data-act="say"]') as unknown as { value: string; dispatchEvent(event: unknown): boolean };
  box.value = "先看 B0A";
  box.dispatchEvent(new p.window.KeyboardEvent("keydown", { key: "Enter" }));
  await settle();
  p.press('[data-act="pause"]');
  await settle();
  expect(p.store.get("a-subagent-1.md")?.text).toContain('press: "pause"');
  p.press('[data-act="stop"]');
  await settle();
  expect(p.store.get("a-subagent-1.md")?.text).toContain('press: "stop"');
  expect(p.asked.filter((one) => one.startsWith("write"))).toEqual(["write helpers/a-subagent-1.md", "write helpers/a-subagent-1.md", "write helpers/a-subagent-1.md"]);

  p.press('[data-act="quote"]');
  await settle();
  // The message and the quote name their card in the 帮手 tab, as the board takes a reached tab's card.
  expect(p.asked.filter((one) => one.startsWith("send") || one.startsWith("quote"))).toEqual([
    `send {"card":"agent-buy-box.md","tab":"helpers"} **@Buy Box 帮手** 先看 B0A`, `quote {"card":"agent-buy-box.md","tab":"helpers"} Buy Box 帮手`]);
});

it("opens 「工作记录」 and a stretch in place inside its mount, back to the press it came by, and removes a job from the list by the 帮手 tab", async () => {
  const p = host(Object.fromEntries([
    helperFile("buy-box", BUY_BOX, 4),
    tab(card("a-subagent-1.md", { agent: "buy-box", name: "A", state: "done", at: T0 + 3, ended: T0 + 60_000, took: 60 })),
    tab(card("b-subagent-2.md", { agent: "buy-box", name: "B", state: "failed", at: T0 + 2, ended: T0 + 120_000 })),
  ]));
  await settle();
  p.press('[data-act="jobs"]');
  await settle();
  // The list stands in the mount, the host's own words still around it, and nothing turned the board to another tab.
  expect([[...p.where.querySelectorAll(".hc-all .hc-run")].map((one) => one.id), p.document.querySelector("#stores")?.textContent]).toEqual([["a-subagent-1.md", "b-subagent-2.md"], "stores"]);
  expect(p.where.querySelector('.hc-all [data-act="back"]')?.textContent).toBe("← Buy Box 帮手");
  p.press('#b-subagent-2\\.md [data-act="open"]');
  await settle();
  expect([p.where.querySelector(".hc-all .hc-card")?.id, p.where.querySelector('[data-act="back"]')?.textContent]).toEqual(["b-subagent-2.md", "← 工作记录"]);
  p.press('[data-act="back"]');
  await settle();
  expect((p.document.activeElement as unknown as { closest(s: string): { id: string } | null }).closest(".hc-run")?.id).toBe("b-subagent-2.md");
  p.press('[data-act="back"]');
  await settle();
  expect((p.document.activeElement as unknown as Press).getAttribute("data-act")).toBe("jobs");
  p.press('[data-act="jobs"]');
  await settle();
  p.press('#a-subagent-1\\.md [data-act="open"]');
  await settle();
  p.press('[data-act="remove"]');
  await settle();
  expect([p.store.get("a-subagent-1.md")?.text.includes('press: "remove"'), p.asked.some((one) => one.startsWith("show"))]).toEqual([true, false]);
});

it("reads again at the board's word that the 帮手 tab changed, and not at a change of the page's own tab", async () => {
  const p = host(Object.fromEntries([helperFile("buy-box", BUY_BOX, 4), tab(card("a-subagent-1.md", { agent: "buy-box", name: "A", state: "working" }))]));
  await settle();
  const lists = () => p.asked.filter((one) => one === "list helpers").length;
  const before = lists();
  await p.hear("files", { files: [{ file: "stores.md", modified: 9 }] });
  expect(lists()).toBe(before);
  p.store.set("a-subagent-1.md", { text: cardText(card("a-subagent-1.md", { agent: "buy-box", name: "A", state: "done", ended: T0 + 60_000, took: 60 })), modified: 9 });
  await p.hear("files", { files: [{ tab: "helpers", file: "a-subagent-1.md", modified: 9 }] });
  expect([lists(), p.where.querySelector('[data-act="jobs"]')?.textContent]).toEqual([before + 1, "工作记录"]);
});

it("draws nothing and answers false where the board does not name the 帮手 tab among those the page reaches, calling nothing", async () => {
  for (const reaches of [null, ["buy-box"]]) {
    const p = host(Object.fromEntries([helperFile("buy-box", BUY_BOX, 4)]), reaches);
    await settle();
    expect([p.shown, p.where.childElementCount, p.asked, p.document.getElementById("said")]).toEqual([false, 0, [], null]);
  }
});

/** The name a job's card draws, and the one its file holds. */
const names = (p: ReturnType<typeof host>, file: string) => [p.where.querySelector(`[id="${file}"] [data-act="name"]`)?.textContent, /^title: (.*)$/m.exec(p.store.get(file)!.text)?.[1]];
const rename = async (p: ReturnType<typeof host>, file: string, to: string, leave: "Enter" | "blur" = "Enter") => {
  p.press(`[id="${file}"] [data-act="name"]`);
  await settle();
  const field = p.where.querySelector('[data-act="name-field"]') as unknown as { value: string; dispatchEvent(event: unknown): boolean; blur(): void };
  field.value = to;
  if (leave === "Enter") field.dispatchEvent(new p.window.KeyboardEvent("keydown", { key: "Enter" })); else field.blur();
  await settle();
};

it("keeps the name the file holds where a rename's write is refused, after a press or on leaving the field, and writes the same name typed again", async () => {
  for (const leave of ["Enter", "blur"] as const) {
    const p = host(Object.fromEntries([helperFile("buy-box", BUY_BOX, 4), tab(card("a-subagent-1.md", { agent: "buy-box", name: "Guard B0A", state: "working" }))]));
    await settle();
    // A pause the board took, then a rename it refused, as a second write within one press's allowance is.
    p.press('[data-act="pause"]');
    await settle();
    p.refuse.writes = 1;
    await rename(p, "a-subagent-1.md", "X", leave);
    expect([...names(p, "a-subagent-1.md"), p.store.get("a-subagent-1.md")!.text.includes('press: "pause"')]).toEqual(["Guard B0A", '"Guard B0A"', true]);
    await rename(p, "a-subagent-1.md", "X");
    expect(names(p, "a-subagent-1.md")).toEqual(["X", '"X"']);
  }
});

it("keeps the name the file holds where a rename's own read is refused, through a notice of the tab, and writes the same name typed again", async () => {
  const p = host(Object.fromEntries([helperFile("buy-box", BUY_BOX, 4), tab(card("a-subagent-1.md", { agent: "buy-box", name: "Guard B0A", state: "working" }))]));
  await settle();
  p.refuse.reads.add("a-subagent-1.md");
  await rename(p, "a-subagent-1.md", "X");
  await p.hear("files", { files: [{ tab: "helpers", file: "a-subagent-1.md", modified: 2 }] });
  expect([...names(p, "a-subagent-1.md"), p.asked.filter((one) => one.startsWith("write"))]).toEqual(["Guard B0A", '"Guard B0A"', []]);
  await rename(p, "a-subagent-1.md", "X");
  expect(names(p, "a-subagent-1.md")).toEqual(["X", '"X"']);
});

it("draws no instructions, no 「未设置指令」 and no 引用 for a helper whose file has not answered, and its rules once it does", async () => {
  const p = host(Object.fromEntries([helperFile("buy-box", BUY_BOX, 4, ["每 2 小时检查一次", "丢失时先告诉我"]), tab(card("a-subagent-1.md", { agent: "buy-box", name: "Guard B0A", state: "working" }))]));
  p.refuse.reads.add("agent-buy-box.md");
  await settle();
  expect([p.where.querySelectorAll(".hc-helper").length, p.where.querySelector(".hc-rules"), p.where.querySelector('[data-act="quote"]')]).toEqual([1, null, null]);
  await p.hear("files", { files: [{ tab: "helpers", file: "agent-buy-box.md", modified: 1 }] });
  expect([...p.where.querySelectorAll(".hc-rule")].map((one) => one.textContent)).toEqual(["每 2 小时检查一次", "丢失时先告诉我"]);
  p.press('[data-act="quote"]');
  await settle();
  expect(p.asked.filter((one) => one.startsWith("quote"))).toEqual([`quote {"card":"agent-buy-box.md","tab":"helpers"} Buy Box 帮手`]);
});

it("keeps the field, with the words typed and not to be changed, until the rename's write is answered, and never draws the old name meanwhile", async () => {
  const p = host(Object.fromEntries([helperFile("buy-box", BUY_BOX, 4), tab(card("a-subagent-1.md", { agent: "buy-box", name: "Guard B0A", state: "working" }))]));
  await settle();
  let answer = (): void => {};
  p.refuse.hold = new Promise<void>((done) => { answer = done; });
  await rename(p, "a-subagent-1.md", "X");
  const field = () => p.where.querySelector('[id="a-subagent-1.md"] [data-act="name-field"]') as unknown as { value: string; readOnly: boolean } | null;
  expect([field()?.value, field()?.readOnly, p.where.querySelector('[id="a-subagent-1.md"] [data-act="name"]')]).toEqual(["X", true, null]);
  // A notice meanwhile draws the card again; the field stands.
  await p.hear("files", { files: [{ tab: "helpers", file: "agent-buy-box.md", modified: 1 }] });
  expect([field()?.value, field()?.readOnly]).toEqual(["X", true]);
  answer();
  await settle();
  expect([field(), ...names(p, "a-subagent-1.md")]).toEqual([null, "X", '"X"']);
});

it("has no line that adds a helper and no ⋮ on another package's page: its helper goes with its plugin", async () => {
  const [file, text] = helperFile("buy-box", BUY_BOX, 4);
  const p = host({ [file]: text.replace('agent: "buy-box"\n', 'agent: "buy-box"\nplugin: "@comchatx/cx-featured-offer"\n') });
  await settle();
  expect([p.where.querySelectorAll(".hc-helper").length, p.where.querySelector("#add-helper"), p.where.querySelector('[data-act="options"]')]).toEqual([1, null, null]);
});

it("draws no tasks where the page does not reach cx-schedule's tab, as with cx-schedule not installed", async () => {
  const p = host(Object.fromEntries([helperFile("buy-box", BUY_BOX, 4), task("t1", "每天守护 Buy Box", "buy-box")]), ["helpers"]);
  await settle();
  expect([p.where.querySelectorAll(".hc-helper").length, p.where.querySelector("cx-schedule-tasks, .hc-tasks")]).toEqual([1, null]);
});
