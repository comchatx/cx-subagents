import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Window } from "happy-dom";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { cardText, runFile, type Card } from "../extensions/board-cards.js";
import { ROOT } from "./world.js";

const windows: Window[] = [];
afterEach(async () => { for (const window of windows.splice(0)) await window.happyDOM.close(); });

type Press = { click(): void; getAttribute(name: string): string | null };
type Field = { value: string; dispatchEvent(event: unknown): boolean; getAttribute(name: string): string | null; selectionStart: number | null };
const settle = async (): Promise<void> => { for (let n = 0; n < 20; n++) await new Promise((done) => setTimeout(done, 0)); };
const T0 = Date.UTC(2026, 10, 19, 8, 0, 0);
const card = (file: string, more: Partial<Card>): Card => ({ file, name: file, face: 0, state: "working", at: T0, run: file, task: "task", ...more });

/**
 * The package's page as the board loads it, with the board's bridge stood in for: the tab's files, read and written, and what it hears.
 * The board hands the figure, the app's own, which draws a picture: here it is stood in for, or not handed at all.
 */
function page(files: Card[], locale: "zh" | "en" = "zh", figure = true, who: Record<string, unknown> = {}, extra: Record<string, string> = {}, commands = false) {
  const window = new Window({ url: "https://pages.invalid/", settings: { disableJavaScriptEvaluation: true } });
  windows.push(window);
  const html = readFileSync(join(ROOT, "page", "helpers.html"), "utf8");
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]!);
  expect(scripts).toHaveLength(1);
  window.document.write(html.replace(/<script>[\s\S]*?<\/script>/g, ""));
  window.document.documentElement.dataset["locale"] = locale;
  const store = new Map([...files.map((one, n): [string, { text: string; modified: number }] => [one.file, { text: cardText(one), modified: 1000 + n }]),
    ...Object.entries(extra).map(([file, text]): [string, { text: string; modified: number }] => [file, { text, modified: 1 }])]);
  const heard = new Map<string, (() => void)[]>();
  const asked: string[] = [];
  // The most reads out at once.
  const out = { now: 0, most: 0 };
  const refuse: { write: boolean; send: boolean; list: boolean; command?: string; gate?: Promise<void>; listGate?: Promise<void> | undefined; writeGate?: Promise<void> | undefined; once?: Set<string> } = { write: false, send: false, list: false };
  const called: string[] = [];
  const cxBoard: Record<string, unknown> = {
    context: { locale, ...who },
    on: (name: string, listener: () => void) => { heard.set(name, [...(heard.get(name) ?? []), listener]); },
    list: async () => { asked.push("list"); await refuse.listGate; if (refuse.list) throw new Error("board_unreadable"); return [...store].map(([file, one]) => ({ file, modified: one.modified, size: one.text.length })); },
    read: async (file: string) => { asked.push(`read ${file}`); out.now += 1; out.most = Math.max(out.most, out.now); await Promise.resolve(); out.now -= 1; if (refuse.once?.delete(file) === true) throw new Error("busy"); const one = store.get(file); if (one === undefined) throw new Error("missing"); return one.text; },
    write: async (file: string, text: string) => { asked.push(`write ${file}`); await refuse.writeGate; if (refuse.write) throw new Error("box_not_running"); const one = { text, modified: (store.get(file)?.modified ?? 0) + 1 }; store.set(file, one); return { file, modified: one.modified, size: text.length }; },
    // The board's two answers: sent, or put in the chat's box where it could not send now.
    send: async (text: string, options?: { card?: string }) => { asked.push(`send ${options?.card} ${text}`); return refuse.send ? "drafted" : "sent"; },
    // The chat's message box as the board hands it: a field and its control; Enter sends the field's words, emptied once they went.
    box: ({ placeholder, send, control }: { placeholder: string; send: (text: string) => Promise<unknown>; control?: { name?: unknown } }) => {
      const box = window.document.createElement("div");
      box.className = "cx-box";
      const field = window.document.createElement("textarea");
      field.setAttribute("placeholder", placeholder);
      field.addEventListener("keydown", (raw) => {
        const event = raw as unknown as { key: string; shiftKey?: boolean; preventDefault(): void };
        if (event.key !== "Enter" || event.shiftKey) return;
        event.preventDefault();
        const words = field.value;
        void send(words).then(() => { if (field.value === words) field.value = ""; }, () => {});
      });
      // The control takes the name the page gives it in both languages, drawn in the board's language at each change, else the chat's Send.
      const button = window.document.createElement("button");
      const name = control?.name as { zh?: unknown; en?: unknown } | undefined;
      const named = () => { const each = name?.[window.document.documentElement.dataset["locale"] === "en" ? "en" : "zh"]; const now = typeof each === "string" && typeof name?.zh === "string" && typeof name?.en === "string" ? each : "Send"; button.setAttribute("aria-label", now); button.setAttribute("title", now); };
      named();
      heard.set("context", [named, ...(heard.get("context") ?? [])]);
      box.append(field, button);
      return box;
    },
  };
  if (commands) cxBoard["command"] = async (name: string, text: string) => { called.push(`${name} ${text}`); await refuse.gate; if (refuse.command !== undefined) throw new Error(refuse.command); return "handled"; };
  const figures: { state: string }[] = [];
  Object.assign(window, { cxBoard, ...(figure ? { CxCharacter: { mount: (fig: { append(node: unknown): void }, options: { state: string }) => { figures.push(options); fig.append(window.document.createElement("svg")); } } } : {}) });
  const ticks: (() => void)[] = [];
  // The browser's word that an element came into view: here what the page watches is told so when the test says.
  const watched: { seen: (entries: { isIntersecting: boolean }[]) => void; on: unknown[] }[] = [];
  class Watch { readonly on: unknown[] = []; constructor(readonly seen: (entries: { isIntersecting: boolean }[]) => void) { watched.push(this); } observe(one: unknown) { this.on.push(one); } disconnect() { this.on.length = 0; } }
  new Function("window", "document", "CSS", "setInterval", "queueMicrotask", "IntersectionObserver", scripts[0]!)(window, window.document, window.CSS, (tick: () => void) => { ticks.push(tick); return 0; }, (run: () => void) => queueMicrotask(run), Watch);
  const seeEnd = async () => { for (const one of watched) if (one.on.length > 0) one.seen([{ isIntersecting: true }]); await settle(); };
  const hear = async (name: string, given?: unknown) => { for (const one of heard.get(name) ?? []) (one as (given?: unknown) => void)(given); await settle(); };
  const change = async (one: Card) => { store.set(one.file, { text: cardText(one), modified: (store.get(one.file)?.modified ?? 0) + 1 }); await hear("files"); };
  const tick = () => { for (const one of ticks) one(); };
  return { document: window.document, window, store, asked, called, figures, hear, change, tick, refuse, out, seeEnd };
}

/** A helper's own file, as the package that brings it writes it: its name, face and when it came, and its 指令 a rule a line. */
const helperFile = (agent: string, title: unknown, face: number, since: number, rules: string[] = []): [string, string] =>
  [`agent-${agent}.md`, `---\nkind: "agent"\nagent: ${JSON.stringify(agent)}\ntitle: ${JSON.stringify(title)}\nface: ${face}\nsince: ${JSON.stringify(new Date(since).toISOString())}\n---\n${rules.map((one) => `${one}\n`).join("")}`];
/** The cards as drawn: each helper's name, its jobs at work by name and line, and its folded line. */
const helperCards = (document: Window["document"]) => [...document.querySelectorAll(".hc-helper")].map((one) => [one.querySelector(".hc-head .hc-name")?.textContent,
  [...one.querySelectorAll(".hc-job")].map((job) => [job.querySelector(".hc-name")?.textContent ?? (job.querySelector('[data-act="name-field"]') as unknown as Field | null)?.value, job.getAttribute("data-state"), job.querySelector(".hc-line")?.textContent]),
  one.querySelector('[data-act="jobs"]')?.textContent ?? null]);
const time = (ms: number) => { const at = new Date(ms); return `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`; };

it("draws one card a helper, in the order the helpers came: its name, the job at work, and the finished ones folded into one line", async () => {
  const p = page([
    card("a-subagent-1.md", { agent: "buy-box", name: "守护 B0A", state: "working", at: T0 + 5000 }),
    card("b-subagent-2.md", { agent: "buy-box", name: "守护 B0B", state: "done", at: T0 + 4000, ended: T0 + 4060, took: 60 }),
    card("c-subagent-3.md", { name: "价格检查", state: "done", at: T0, ended: T0 + 245_000, took: 245 }),
    card("d-subagent-4.md", { name: "库存核对", state: "timeout", at: T0 + 1000, ended: T0 + 1_800_000 }),
    card("e-subagent-5.md", { name: "标题改写", state: "waiting", at: T0 + 2000 }),
  ], "zh", true, {}, Object.fromEntries([helperFile("helper", "helper", 0, T0 - 2), helperFile("buy-box", { zh: "Buy Box 帮手", en: "Buy Box helper" }, 4, T0 - 1)]));
  await settle();
  expect(helperCards(p.document)).toEqual([
    ["通用帮手", [["标题改写", "waiting", "等待 cx 回答"]], "已完成 1 项，未完成 1 项"],
    ["Buy Box 帮手", [["守护 B0A", "working", "正在处理"]], "已完成 1 项"],
  ]);
  // The figure works while a job of the helper works, and rests otherwise.
  expect(p.figures.map((one) => one.state)).toEqual(["ready", "analysing"]);
  expect([...p.document.querySelectorAll(".hc-helper .hc-face")].map((one) => one.getAttribute("data-face"))).toEqual(["lake-rust", "cobalt-olive"]);
  p.document.documentElement.dataset["locale"] = "en";
  await p.hear("context");
  expect(helperCards(p.document).map(([name, , folded]) => [name, folded])).toEqual([["General-purpose helper", "1 completed · 1 not finished"], ["Buy Box helper", "1 completed"]]);
  // No card or press takes the keyboard as the page opens.
  expect(p.document.activeElement).toBe(p.document.body);
});

it("reads each helper's newest eight runs at the open, counts the older from the list's names, and reads them eight at a time as its list's end comes into view", async () => {
  // Twelve finished runs of the Buy Box helper, an hour apart; ten of a helper a seller named, the newest at work.
  const hour = 3_600_000;
  const typed = "shop's 价格/检查-2 50%";
  const p = page([
    ...Array.from({ length: 12 }, (_, n) => card(runFile(T0 + n * hour, "buy-box", `g${n}`), { agent: "buy-box", name: `check ${n}`, state: "done", at: T0 + n * hour, ended: T0 + n * hour + 60_000, took: 60 })),
    ...Array.from({ length: 10 }, (_, n) => card(runFile(T0 + n * hour + 1, typed, `t${n}`), { agent: typed, name: `ask ${n}`, at: T0 + n * hour + 1, ...(n === 9 ? { state: "working" as const } : { state: "done" as const, ended: T0 + n * hour + 61_000, took: 60 }) })),
  ], "zh", true, {}, Object.fromEntries([helperFile("buy-box", { zh: "Buy Box 帮手", en: "Buy Box helper" }, 4, T0 - 1)]));
  await settle();
  const reads = () => p.asked.filter((one) => one.startsWith("read "));
  expect(reads()).toHaveLength(1 + 8 + 8);
  expect(reads().filter((one) => one.includes("-buy-box-")).sort()).toEqual(Array.from({ length: 8 }, (_, n) => `read ${runFile(T0 + (n + 4) * hour, "buy-box", `g${n + 4}`)}`).sort());
  expect(p.out.most).toBe(8);
  // The older runs count as finished, each under its own helper, its name read back from the file's name.
  expect(helperCards(p.document)).toEqual([
    ["Buy Box 帮手", [], "已完成 12 项"],
    [typed, [["ask 9", "working", "正在处理"]], "已完成 9 项"],
  ]);
  // The press reads nothing; the end of the list in view reads the next eight, newest first, until none is left.
  (p.document.querySelector('#helper-buy-box [data-act="jobs"]') as unknown as Press).click();
  await settle();
  expect(reads()).toHaveLength(17);
  expect(p.document.querySelectorAll(".hc-runs > li")).toHaveLength(8);
  await p.seeEnd();
  expect(reads()).toHaveLength(21);
  expect([p.document.querySelector(".hc-all h3")?.textContent, p.document.querySelectorAll(".hc-runs > li").length]).toEqual(["已完成 12 项", 12]);
  await p.seeEnd();
  expect(reads()).toHaveLength(21);
});

it("keeps a job a board link asked for through a refused read, reads it again with the next read, and opens it", async () => {
  const hour = 3_600_000;
  const p = page(Array.from({ length: 12 }, (_, n) => card(runFile(T0 + n * hour, "buy-box", `g${n}`), { agent: "buy-box", name: `check ${n}`, state: "done", at: T0 + n * hour, ended: T0 + n * hour + 60_000, took: 60 })));
  await settle();
  const old = runFile(T0, "buy-box", "g0");
  const reads = (file: string) => p.asked.filter((one) => one === `read ${file}`).length;
  expect(reads(old)).toBe(0);
  p.refuse.once = new Set([old]);
  await p.hear("focus", old);
  expect([reads(old), p.document.querySelector(".hc-all h2")?.textContent]).toEqual([1, undefined]);
  // The next read, the timer's or the board's word that files changed, asks again for the job alone: what was read is not read again.
  const before = p.asked.filter((one) => one.startsWith("read ")).length;
  await p.hear("files");
  expect([reads(old), p.asked.filter((one) => one.startsWith("read ")).length - before]).toEqual([2, 1]);
  expect(p.document.querySelector(".hc-all h2")?.textContent).toBe("check 0");
});

it("reads a run named before its helper was in the name at the open, as every run was read", async () => {
  const p = page([
    card("20261119-080000-subagent-old.md", { agent: "buy-box", name: "old", state: "done", at: T0, ended: T0 + 1000 }),
    card(runFile(T0 + 2000, "buy-box", "new"), { agent: "buy-box", name: "new", state: "done", at: T0 + 2000, ended: T0 + 3000 }),
  ]);
  await settle();
  expect(p.asked.filter((one) => one.startsWith("read ")).sort()).toEqual(["read 20261119-080000-subagent-old.md", `read ${runFile(T0 + 2000, "buy-box", "new")}`]);
  expect(helperCards(p.document)).toEqual([["buy-box", [], "已完成 2 项"]]);
});

it("opens a helper's finished jobs as a list, newest first, each opening its job, and from the job removes it from the list", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(T0 + 200_000);
  onTestFinished(() => now.mockRestore());
  const p = page([
    card("a-subagent-1.md", { name: "A", state: "done", at: T0 + 3, ended: T0 + 60_000, took: 60 }),
    card("b-subagent-2.md", { name: "B", state: "failed", at: T0 + 2, ended: T0 + 120_000 }),
    card("c-subagent-3.md", { name: "C", state: "stopped", at: T0 + 1, ended: T0 + 180_000 }),
  ], "zh");
  await settle();
  (p.document.querySelector('[data-act="jobs"]') as unknown as Press).click();
  await settle();
  const listed = () => [...p.document.querySelectorAll(".hc-all .hc-run")].map((one) => [one.id, one.querySelector(".hc-line")?.textContent]);
  expect([p.document.querySelector(".hc-all h3")?.textContent, listed()]).toEqual(["已完成 1 项，未完成 2 项",
    [["a-subagent-1.md", `${time(T0 + 60_000)} 完成，用时 1 分钟`], ["b-subagent-2.md", `${time(T0 + 120_000)} 失败`], ["c-subagent-3.md", `${time(T0 + 180_000)} 已停止`]]]);
  expect((p.document.activeElement as unknown as { id: string }).id).toBe("whole-name");
  (p.document.querySelector('#b-subagent-2\\.md [data-act="open"]') as unknown as Press).click();
  await settle();
  const remove = p.document.querySelector('.hc-unlist [data-act="remove"]') as unknown as Press;
  expect([remove.getAttribute("aria-label"), p.document.querySelector(".hc-unlist")?.textContent]).toEqual(["从列表中移除“B”", "从列表中移除"]);
  remove.click();
  await settle();
  // Back on the list, the keyboard on the row now in its place, and the removal said.
  expect([listed().map(([file]) => file), (p.document.activeElement as unknown as { closest(s: string): { id: string } | null }).closest(".hc-run")?.id, pressIn(p, "b-subagent-2.md")]).toEqual([["a-subagent-1.md", "c-subagent-3.md"], "c-subagent-3.md", '"remove"']);
  await new Promise((done) => setTimeout(done, 80));
  expect(p.document.getElementById("said")?.textContent).toBe("已从列表中移除");
  // The file stays until the package removes it, and the page draws no job whose file waits to be removed.
  await p.hear("files");
  expect(listed().map(([file]) => file)).toEqual(["a-subagent-1.md", "c-subagent-3.md"]);
});

/** A copy cx Helpers keeps of a scheduled task's card, as cx-schedule writes the card: its facts a line each, as JSON. */
const taskCopy = (id: string, name: string, runner: string, enabled = true): [string, string] => [`task-${id}.md`, `---\n${Object.entries({
  kind: "task", type: "schedule", id, name, schedule: { type: "cron", expr: "30 8 * * 1-5" }, enabled, runner, ...(enabled ? { next: T0 + 86_400_000 } : {}), runs: [],
}).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join("\n")}\n---\n`];

it("draws a helper's scheduled tasks on its card as the 后台任务 page draws them, from the copies alone, and presses them through /cron and the sync", async () => {
  const p = page([
    card("a-subagent-1.md", { agent: "buy-box", name: "守护 B0A", state: "working", at: T0 + 5 }),
    card("b-subagent-2.md", { agent: "buy-box", name: "守护 B0B", state: "done", at: T0 + 4, ended: T0 + 60_000, took: 60 }),
  ], "zh", true, {}, Object.fromEntries([
    helperFile("buy-box", "Buy Box 帮手", 0, T0 - 1),
    taskCopy("t1", "每天守护 Buy Box", "buy-box"), taskCopy("t2", "周报", "buy-box", false), taskCopy("t9", "无人认领", "ghost"),
  ]), true);
  await settle();
  const block = () => p.document.querySelector("#helper-buy-box .hc-tasks");
  expect([block()?.querySelector("h4")?.textContent, [...block()!.querySelectorAll(".tk-row")].map((row) => [row.getAttribute("data-fit"), row.querySelector(".tk-name")?.textContent])])
    .toEqual(["定时任务", [["card", "每天守护 Buy Box"], ["card", "周报"]]]);
  // A copy is no job and no helper: the folded line counts the one finished job, the list holds it alone, and the task with no helper stands no card up.
  expect(helperCards(p.document)).toEqual([["Buy Box 帮手", [["守护 B0A", "working", "正在处理"]], "已完成 1 项"]]);
  // Its keys are the card's own, under the card's prefix; a run pressed while the helper works is said running, as it goes in at once.
  const run = block()!.querySelector('[data-act="tk-run"]') as unknown as Press;
  run.click();
  await settle();
  expect(p.called).toEqual(["cron run t1"]);
  await new Promise((done) => setTimeout(done, 80));
  expect(p.document.getElementById("said")?.textContent).toBe("正在运行");
  (p.document.querySelector('[data-act="jobs"]') as unknown as Press).click();
  await settle();
  expect([...p.document.querySelectorAll(".hc-all .hc-run")].map((one) => one.id)).toEqual(["b-subagent-2.md"]);
});

it("draws no 定时任务 block where no copy names the helper, as with 定时任务 not installed", async () => {
  const p = page([card("a-subagent-1.md", { agent: "buy-box", state: "working" })], "zh", true, {}, Object.fromEntries([helperFile("buy-box", "Buy Box 帮手", 0, T0 - 1)]), true);
  await settle();
  expect([p.document.querySelector(".hc-tasks"), p.document.querySelectorAll(".hc-helper").length]).toEqual([null, 1]);
});

it("names a helper by its file's title, in the board's language where the title gives both, and lists its instruction a rule a line", async () => {
  const p = page([card("a-subagent-1.md", { agent: "buy-box", state: "working" })], "en", true, {}, Object.fromEntries([helperFile("buy-box", { zh: "Buy Box 帮手", en: "Buy Box helper" }, 0, T0 - 1, ["Check the offer first.", "Say when it moves."])]));
  await settle();
  expect([p.document.querySelector(".hc-helper .hc-head .hc-name")?.textContent, [...p.document.querySelectorAll(".hc-rule")].map((one) => one.textContent)]).toEqual(["Buy Box helper", ["Check the offer first.", "Say when it moves."]]);
  p.document.documentElement.dataset["locale"] = "zh";
  await p.hear("context");
  expect(p.document.querySelector(".hc-helper .hc-head .hc-name")?.textContent).toBe("Buy Box 帮手");
});

it("says a job on another day with its day, as the 后台任务 page says a run's", async () => {
  const p = page([card("a-subagent-1.md", { name: "Weekly", state: "done", at: T0 - 3 * 86_400_000, ended: T0 - 3 * 86_400_000 + 60_000, took: 60 })], "en");
  await settle();
  (p.document.querySelector('[data-act="jobs"]') as unknown as Press).click();
  await settle();
  expect(p.document.querySelector(".hc-run .hc-line")?.textContent).toMatch(/^Done in 1 min · [A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}(, \d{4})?, \d{2}:\d{2}$/);
});

it("says a helper stopped at its time limit so in English, naming no length of time", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(T0 + 1_900_000);
  try {
    const p = page([card("d-subagent-4.md", { name: "Stock check", state: "timeout", at: T0, ended: T0 + 1_800_000 })], "en");
    await settle();
    (p.document.querySelector('[data-act="jobs"]') as unknown as Press).click();
    await settle();
    expect(p.document.querySelector(".hc-run .hc-line")?.textContent).toBe(`Stopped at the time limit · ${time(T0 + 1_800_000)}`);
  } finally {
    now.mockRestore();
  }
});

it("draws a helper with its job, and the empty line where cx has handed nothing", async () => {
  const one = page([card("a-subagent-1.md", { name: "Rival comparison" })], "en");
  await settle();
  expect([...one.document.querySelectorAll(".hc-job .hc-name")].map((name) => name.textContent)).toEqual(["Rival comparison"]);
  expect(one.document.querySelector(".hc-job .hc-line")?.textContent).toBe("Working on it");
  const none = page([], "en");
  await settle();
  expect(none.document.querySelector(".board-empty")?.textContent).toBe("What cx hands to helpers will be here.");
  const zh = page([]);
  await settle();
  expect(zh.document.querySelector(".board-empty")?.textContent).toBe("cx 交给帮手的事会显示在这里。");
});

it("gives each helper the next of the 108 pairs, forest with sand never among them", async () => {
  const p = page(Array.from({ length: 120 }, (_, n) => card(`${String(n).padStart(3, "0")}-subagent-${n}.md`, { agent: `h${String(n).padStart(3, "0")}`, face: n, at: T0 + n })));
  await settle();
  const faces = [...p.document.querySelectorAll(".hc-helper .hc-face")].map((one) => one.getAttribute("data-face"));
  expect(faces.slice(0, 3)).toEqual(["lake-rust", "rust-sand", "sand-lilac"]);
  expect(new Set(faces.slice(0, 108)).size).toBe(108);
  expect(faces[108]).toBe(faces[0]);
  expect(faces.filter((one) => one === "forest-sand" || one === "sand-forest")).toEqual([]);
  expect(p.document.querySelector(".hc-face")?.getAttribute("style")).toBe("--a: var(--helper-lake); --b: var(--helper-rust);");
});

it("renames a helper on its card: the name becomes a field, Enter writes it into the card's file, Escape keeps the old one", async () => {
  const p = page([card("a-subagent-1.md", { name: "compare rivals" })]);
  await settle();
  const button = p.document.querySelector('[data-act="name"]') as unknown as Press;
  expect([button.getAttribute("aria-label"), button.getAttribute("title")]).toEqual(["重命名“compare rivals”", "重命名"]);
  button.click();
  let field = p.document.querySelector('[data-act="name-field"]') as unknown as Field;
  expect([field.value, field.getAttribute("aria-label"), (p.document.activeElement as unknown) === field]).toEqual(["compare rivals", "名称", true]);
  field.dispatchEvent(new p.window.KeyboardEvent("keydown", { key: "Escape" }));
  await settle();
  expect(p.asked.filter((one) => one.startsWith("write"))).toEqual([]);
  expect(p.document.activeElement?.getAttribute("data-act")).toBe("name");
  (p.document.querySelector('[data-act="name"]') as unknown as Press).click();
  field = p.document.querySelector('[data-act="name-field"]') as unknown as Field;
  field.value = "  竞品对比  ";
  field.dispatchEvent(new p.window.KeyboardEvent("keydown", { key: "Enter" }));
  await settle();
  expect(p.asked.filter((one) => one.startsWith("write"))).toEqual(["write a-subagent-1.md"]);
  expect(p.store.get("a-subagent-1.md")!.text).toMatch(/^title: "竞品对比"$/m);
  expect(p.document.querySelector(".hc-job .hc-name")?.textContent).toBe("竞品对比");
  expect(p.document.activeElement?.getAttribute("data-act")).toBe("name");
  // An empty name keeps the one it had.
  (p.document.querySelector('[data-act="name"]') as unknown as Press).click();
  field = p.document.querySelector('[data-act="name-field"]') as unknown as Field;
  field.value = "   ";
  field.dispatchEvent(new p.window.KeyboardEvent("keydown", { key: "Enter" }));
  await settle();
  expect(p.asked.filter((one) => one.startsWith("write"))).toHaveLength(1);
  expect(p.document.querySelector(".hc-job .hc-name")?.textContent).toBe("竞品对比");
});

it("draws 「未设置指令」 for a helper the tab holds no file for, as a job from before helpers had files", async () => {
  const p = page([card("a-subagent-1.md", { agent: "buy-box", name: "守护 B0A", state: "working" })]);
  await settle();
  // The board here hands no quote, so the block stands without its key.
  expect([p.document.querySelector("#helper-buy-box .hc-rules-name")?.textContent, p.document.querySelector("#helper-buy-box .hc-rules-none")?.textContent]).toEqual(["指令", "未设置指令"]);
});

it("keeps the name the file holds where the board refuses a rename's write, and writes the same name typed again", async () => {
  const p = page([card("a-subagent-1.md", { name: "compare rivals" })]);
  await settle();
  const rename = async (to: string) => {
    (p.document.querySelector('[data-act="name"]') as unknown as Press).click();
    const field = p.document.querySelector('[data-act="name-field"]') as unknown as Field;
    field.value = to;
    field.dispatchEvent(new p.window.KeyboardEvent("keydown", { key: "Enter" }));
    await settle();
  };
  p.refuse.write = true;
  await rename("竞品对比");
  expect([p.document.querySelector(".hc-job .hc-name")?.textContent, /^title: (.*)$/m.exec(p.store.get("a-subagent-1.md")!.text)?.[1]]).toEqual(["compare rivals", '"compare rivals"']);
  p.refuse.write = false;
  await rename("竞品对比");
  expect([p.document.querySelector(".hc-job .hc-name")?.textContent, /^title: (.*)$/m.exec(p.store.get("a-subagent-1.md")!.text)?.[1]]).toEqual(["竞品对比", '"竞品对比"']);
});

it("reads again only the cards whose files changed when the board says it changed, and keeps an open name's field and words", async () => {
  const p = page([card("a-subagent-1.md", { name: "one" }), card("b-subagent-2.md", { name: "two", at: T0 - 1 })]);
  await settle();
  p.asked.length = 0;
  (p.document.querySelectorAll('[data-act="name"]')[1] as unknown as Press).click();
  const field = p.document.querySelector('[data-act="name-field"]') as unknown as Field;
  field.value = "typed";
  await p.change(card("a-subagent-1.md", { name: "one", state: "done", ended: T0 + 1000, took: 1 }));
  expect(p.asked).toEqual(["list", "read a-subagent-1.md"]);
  // The job that ended leaves the card for its folded line.
  expect(helperCards(p.document)).toEqual([["通用帮手", [["typed", "working", "正在处理"]], "已完成 1 项"]]);
  const still = p.document.querySelector('[data-act="name-field"]') as unknown as Field;
  expect([still.value, (p.document.activeElement as unknown) === still]).toEqual(["typed", true]);
  // A card the package rewrites while its name is open keeps the seller's field; a file gone takes its card away.
  p.store.delete("a-subagent-1.md");
  await p.hear("files");
  expect([...p.document.querySelectorAll(".hc-card")].map((one) => one.id)).toEqual(["b-subagent-2.md"]);
});

it("draws only the package's cards: another file in its tab, or a file that is not a helper's card, is left out", async () => {
  const p = page([card("a-subagent-1.md", { name: "one" })]);
  p.store.set("notes.md", { text: "# mine", modified: 1 });
  p.store.set("x-subagent-9.md", { text: "---\nkind: finding\ntitle: \"old\"\nat: 2026-11-01T08:00:00.000Z\n---\n\nwords\n", modified: 1 });
  await p.hear("files");
  expect([...p.document.querySelectorAll(".hc-card")].map((one) => one.id)).toEqual(["a-subagent-1.md"]);
});

it("says its words in the board's language and changes them when the board's language changes", async () => {
  const p = page([card("a-subagent-1.md", { name: "one", state: "paused" })]);
  await settle();
  expect([p.document.title, p.document.querySelector(".hc-line")?.textContent]).toEqual(["帮手", "已暂停"]);
  p.document.documentElement.dataset["locale"] = "en";
  await p.hear("context");
  expect([p.document.title, p.document.documentElement.lang, p.document.querySelector(".hc-line")?.textContent]).toEqual(["Helpers", "en", "Paused"]);
});

it("draws cx's figure in each helper's face where the board hands it, and leaves the face's place empty where it does not, the card standing as it is", async () => {
  const cards = [card("a-subagent-1.md", { name: "竞品对比" }), card("b-subagent-2.md", { agent: "reviews", name: "评论汇总", face: 1, state: "done", at: T0 + 1, ended: T0 + 60_000, took: 60 })];
  const faces = (document: Window["document"]) => [...document.querySelectorAll(".hc-helper")].map((one) => [one.querySelector(".hc-face")?.getAttribute("data-face"), one.querySelector(".hc-fig")?.childElementCount, one.querySelector(".hc-head .hc-name")?.textContent]);
  const handed = page(cards);
  await settle();
  expect(faces(handed.document)).toEqual([["lake-rust", 1, "通用帮手"], ["rust-sand", 1, "reviews"]]);
  const none = page(cards, "zh", false);
  await settle();
  expect(faces(none.document)).toEqual([["lake-rust", 0, "通用帮手"], ["rust-sand", 0, "reviews"]]);
  expect(none.figures).toEqual([]);
  // The page carries no figure of its own.
  expect(readFileSync(join(ROOT, "page", "helpers.html"), "utf8")).not.toMatch(/CxCharacter\s*=|function \(root, factory\)/);
});

it("writes a name as it was typed, `$&`, `$1`, `$$` and their kin as the characters they are, as one string on the title line", async () => {
  const p = page([card("a-subagent-1.md", { name: "Rival comparison" })], "en");
  await settle();
  (p.document.querySelector('[data-act="name"]') as unknown as Press).click();
  const field = p.document.querySelector('[data-act="name-field"]') as unknown as Field;
  const typed = "A $& B $1 $$ $` $' C";
  field.value = typed;
  field.dispatchEvent(new p.window.KeyboardEvent("keydown", { key: "Enter" }));
  await settle();
  const text = p.store.get("a-subagent-1.md")!.text;
  expect([...text.matchAll(/^title: (.*)$/gm)].map((one) => one[1])).toEqual([JSON.stringify(typed)]);
  expect(p.document.querySelector(".hc-job .hc-name")?.textContent).toBe(typed);
});

it("runs a helper's time while its run runs: after a minute the one at work and the waiting one are a minute on, the paused one keeps its own", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(T0 + 10 * 60_000);
  try {
    const p = page([
      card("a-subagent-1.md", { name: "at work", at: T0, ran: 60, since: T0 + 9 * 60_000 }),
      card("b-subagent-2.md", { name: "waiting", state: "waiting", at: T0 - 1, ran: 60, since: T0 + 9 * 60_000 }),
      card("c-subagent-3.md", { name: "paused", state: "paused", at: T0 - 2, ran: 300 }),
    ], "en");
    await settle();
    const ages = () => [...p.document.querySelectorAll(".hc-card")].map((one) => one.querySelector(".hc-age")?.textContent);
    expect(ages()).toEqual(["2 min", "2 min", "5 min"]);
    now.mockReturnValue(T0 + 11 * 60_000);
    p.tick();
    expect(ages()).toEqual(["3 min", "3 min", "5 min"]);
    // Drawn again, as when the board says a file changed, each keeps the same time.
    await p.hear("context");
    expect(ages()).toEqual(["3 min", "3 min", "5 min"]);
  } finally {
    now.mockRestore();
  }
});

const lists = (document: Window["document"]) => [...document.querySelectorAll(".hc-card")].map((one) => [
  [...one.querySelectorAll('[data-act="file"]')].map((box) => [box.getAttribute("data-cx-file"), box.textContent]),
  one.querySelector('[data-act="all"]')?.textContent ?? null, one.querySelector('[data-act="reads"]')?.textContent ?? null,
]);
const FOUR = ["reports/rivals.md", "reports/prices.csv", "data/stock.csv", "reports/summary.md"];
const READS = ["data/orders.csv", "https://www.amazon.com/dp/B0EXAMPLE1"];

it("carries on a card what its helper wrote and read so far: up to three files, past three two and the press to all, what it read one press", async () => {
  const p = page([
    card("a-subagent-1.md", { at: T0 + 4, files: FOUR, reads: READS }),
    card("b-subagent-2.md", { at: T0 + 3, files: FOUR.slice(0, 3) }),
    card("c-subagent-3.md", { at: T0 + 2, reads: READS.slice(1) }),
    card("d-subagent-4.md", { at: T0 + 1 }),
  ]);
  await settle();
  expect(lists(p.document)).toEqual([
    [[["reports/rivals.md", "rivals.md"], ["reports/prices.csv", "prices.csv"]], "查看全部 4 个文件", "2 份参考资料"],
    [[["reports/rivals.md", "rivals.md"], ["reports/prices.csv", "prices.csv"], ["data/stock.csv", "stock.csv"]], null, null],
    [[], null, "1 份参考资料"],
    [[], null, null],
  ]);
  expect(p.document.querySelector('[data-act="file"]')?.getAttribute("aria-label")).toBe("rivals.md，在看板中查看");
  await p.window.happyDOM.close();
  const en = page([card("a-subagent-1.md", { files: FOUR, reads: READS.slice(1) }), card("b-subagent-2.md", { at: T0 - 1, reads: READS })], "en");
  await settle();
  expect(lists(en.document).map((one) => one.slice(1))).toEqual([["Show all 4 files", "1 reference"], [null, "2 references"]]);
});

it("opens one helper's whole list in the cards' place, and Escape or the way back returns to the press it came by", async () => {
  const p = page([card("a-subagent-1.md", { name: "竞品对比", files: FOUR, reads: READS }), card("b-subagent-2.md", { at: T0 - 1, files: FOUR })]);
  await settle();
  const at = (selector: string) => p.document.querySelector(selector) as unknown as Press & { focus(): void };
  at('#a-subagent-1\\.md [data-act="all"]').click();
  await settle();
  const listPage = () => ({
    back: p.document.querySelector('.hc-all [data-act="back"]')?.textContent, name: p.document.querySelector(".hc-all h2")?.textContent,
    parts: [...p.document.querySelectorAll(".hc-all section")].map((part) => [part.querySelector("h3")?.hasAttribute("hidden") ? null : part.querySelector("h3")?.textContent, [...part.querySelectorAll("li > *")].map((one) => one.getAttribute("data-cx-file") ?? one.getAttribute("href"))]),
    focus: (p.document.activeElement as unknown as { id: string }).id,
  });
  expect(listPage()).toEqual({ back: "← 帮手", name: "竞品对比", parts: [["生成的 4 个文件", FOUR], ["2 份参考资料", ["https://www.amazon.com/dp/B0EXAMPLE1", "data/orders.csv"]]], focus: "whole-files" });
  expect(p.document.querySelector(".hc-helper")).toBeNull();
  p.document.querySelector(".hc-all")!.dispatchEvent(new p.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await settle();
  expect([p.document.querySelector(".hc-all"), (p.document.activeElement as unknown as { textContent: string }).textContent]).toEqual([null, "查看全部 4 个文件"]);
  at('#a-subagent-1\\.md [data-act="reads"]').click();
  await settle();
  expect(listPage().focus).toBe("whole-reads");
  at('.hc-all [data-act="back"]').click();
  await settle();
  expect((p.document.activeElement as unknown as { textContent: string }).textContent).toBe("2 份参考资料");
  // The job opened whole: its files keep their heading where it read nothing.
  at('#b-subagent-2\\.md [data-act="all"]').click();
  await settle();
  expect(listPage().parts).toEqual([["生成的 4 个文件", FOUR]]);
});

it("takes what arrives while the page is open: the new file in its place, the keyboard where it was, and the press to all where a fourth file folds the list", async () => {
  const one = card("a-subagent-1.md", { files: FOUR.slice(0, 2) });
  const p = page([one]);
  await settle();
  const focusFile = (path: string) => (p.document.querySelector(`[data-cx-file="${path}"]`) as unknown as { focus(): void }).focus();
  const focused = () => { const on = p.document.activeElement as unknown as { getAttribute(name: string): string | null; textContent: string }; return on.getAttribute("data-cx-file") ?? on.textContent; };
  focusFile("reports/prices.csv");
  await p.change({ ...one, files: FOUR.slice(0, 3) });
  expect([lists(p.document)[0]![0]!.length, focused()]).toEqual([3, "reports/prices.csv"]);
  focusFile("data/stock.csv");
  await p.change({ ...one, files: FOUR, reads: READS.slice(0, 1) });
  expect([lists(p.document)[0], focused()]).toEqual([[[["reports/rivals.md", "rivals.md"], ["reports/prices.csv", "prices.csv"]], "查看全部 4 个文件", "1 份参考资料"], "查看全部 4 个文件"]);
  // On the list page a new file goes last, and the keyboard stays on the row it was on.
  (p.document.querySelector('[data-act="all"]') as unknown as Press).click();
  await settle();
  focusFile("reports/prices.csv");
  await p.change({ ...one, files: [...FOUR, "reports/fifth.md"], reads: READS.slice(0, 1) });
  expect([[...p.document.querySelectorAll('.hc-all [data-act="file"]')].map((box) => box.getAttribute("data-cx-file")), p.document.querySelector("#whole-files")?.textContent, focused()])
    .toEqual([[...FOUR, "reports/fifth.md", "data/orders.csv"], "生成的 5 个文件", "reports/prices.csv"]);
});

it("keeps the keyboard on a file's box in the part of the list it is in, where the file was both written and read", async () => {
  const one = card("a-subagent-1.md", { files: ["reports/shared.md"], reads: ["https://www.amazon.com/dp/B0EXAMPLE1", "reports/shared.md"] });
  const p = page([one]);
  await settle();
  (p.document.querySelector('[data-act="reads"]') as unknown as Press).click();
  await settle();
  const box = (part: string) => p.document.querySelector(`#part-${part} [data-cx-file="reports/shared.md"]`) as unknown as { focus(): void };
  box("reads").focus();
  await p.change({ ...one, files: ["reports/shared.md", "reports/new.md"] });
  const on = p.document.activeElement as unknown as { getAttribute(name: string): string | null; closest(selector: string): { id: string } | null };
  expect([on.getAttribute("data-cx-file"), on.closest("section")?.id, p.document.querySelectorAll("#part-files [data-cx-file]").length]).toEqual(["reports/shared.md", "part-reads", 2]);
});

const acts = (document: Window["document"], file: string) => [...document.getElementById(file)!.querySelectorAll(".hc-acts [data-act]")].map((one) => one.getAttribute("data-act"));
const focused = (p: ReturnType<typeof page>) => p.document.activeElement?.getAttribute("data-act");
const pressIn = (p: ReturnType<typeof page>, file: string) => /^press: (.*)$/m.exec(p.store.get(file)!.text)?.[1];

it("offers each job the presses its state takes, and writes a pause and a go-on into the card, drawn at once, the keyboard on the next", async () => {
  const p = page([
    card("a-subagent-1.md", { name: "竞品对比", state: "working", at: T0 + 5 }),
    card("b-subagent-2.md", { agent: "reviews", name: "评论汇总", state: "waiting", at: T0 + 4 }),
    card("c-subagent-3.md", { name: "价格检查", state: "done", at: T0 + 3, ended: T0 + 60_000, took: 60 }),
    card("d-subagent-4.md", { name: "库存核对", state: "stopped", at: T0 + 2, ended: T0 + 60_000 }),
  ]);
  await settle();
  expect(["a-subagent-1.md", "b-subagent-2.md"].map((file) => acts(p.document, file))).toEqual([["tell", "pause", "stop"], ["stop"]]);
  // A finished job's row in its helper's list: one that can be written to keeps its tell; its removal is in the job, opened.
  (p.document.querySelector('[data-act="jobs"]') as unknown as Press).click();
  await settle();
  expect(["c-subagent-3.md", "d-subagent-4.md"].map((file) => acts(p.document, file))).toEqual([["tell"], []]);
  (p.document.querySelector('[data-act="back"]') as unknown as Press).click();
  await settle();
  expect(p.document.querySelector('#a-subagent-1\\.md [data-act="pause"]')?.getAttribute("aria-label")).toBe("暂停“竞品对比”");
  (p.document.querySelector('#a-subagent-1\\.md [data-act="pause"]') as unknown as Press).click();
  expect(p.document.getElementById("a-subagent-1.md")?.querySelector(".hc-line")?.textContent).toBe("已暂停");
  expect(focused(p)).toBe("resume");
  await settle();
  expect(pressIn(p, "a-subagent-1.md")).toBe('"pause"');
  expect(p.store.get("a-subagent-1.md")!.text).toMatch(/\nrun: "a-subagent-1\.md"\npress: "pause"\n---\n/);
  // The package does it and writes the card paused, without the press; the go-on is written the same way.
  await p.change(card("a-subagent-1.md", { name: "竞品对比", state: "paused", at: T0 + 5 }));
  (p.document.querySelector('#a-subagent-1\\.md [data-act="resume"]') as unknown as Press).click();
  expect([p.document.getElementById("a-subagent-1.md")?.querySelector(".hc-line")?.textContent, focused(p)]).toEqual(["正在处理", "pause"]);
  expect(p.document.getElementById("a-subagent-1.md")?.querySelector(".hc-line > .kit-working")?.textContent).toBe("正在处理");
  await settle();
  expect(pressIn(p, "a-subagent-1.md")).toBe('"resume"');
  expect(p.store.get("a-subagent-1.md")!.text.match(/^press: /gm)).toHaveLength(1);
});

it("asks before a stop, goes back on Escape or Cancel, and on Stop writes it, the job leaving the card, the keyboard on the folded line", async () => {
  const p = page([card("a-subagent-1.md", { name: "Rival comparison", state: "working" })], "en");
  await settle();
  (p.document.querySelector('[data-act="stop"]') as unknown as Press).click();
  expect([p.document.querySelector(".hc-ask p")?.textContent, focused(p)]).toEqual(["Stop “Rival comparison”? It can't be resumed afterwards.", "keep"]);
  p.document.querySelector(".hc-ask")!.dispatchEvent(new p.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect([p.document.querySelector(".hc-ask"), focused(p)]).toEqual([null, "stop"]);
  (p.document.querySelector('[data-act="stop"]') as unknown as Press).click();
  (p.document.querySelector('[data-act="keep"]') as unknown as Press).click();
  expect([p.document.querySelector(".hc-ask"), focused(p)]).toEqual([null, "stop"]);
  (p.document.querySelector('[data-act="stop"]') as unknown as Press).click();
  (p.document.querySelector('[data-act="stop-yes"]') as unknown as Press).click();
  // The job leaves the card for its folded line, and the keyboard goes there.
  expect([p.document.getElementById("a-subagent-1.md"), focused(p), p.document.querySelector('[data-act="jobs"]')?.textContent]).toEqual([null, "jobs", "1 not finished"]);
  await settle();
  expect(pressIn(p, "a-subagent-1.md")).toBe('"stop"');
});


it("draws the card as its file stands where the board does not take the press", async () => {
  const p = page([card("a-subagent-1.md", { name: "A", state: "working" })]);
  await settle();
  p.refuse.write = true;
  (p.document.querySelector('[data-act="pause"]') as unknown as Press).click();
  expect(p.document.querySelector(".hc-card")?.getAttribute("data-state")).toBe("paused");
  await settle();
  expect([p.document.querySelector(".hc-card")?.getAttribute("data-state"), pressIn(p, "a-subagent-1.md")]).toEqual(["working", undefined]);
});

it("writes to a helper in the board's own message box, sends the words to cx with the helper named and the card, and says it went", async () => {
  const p = page([card("a-subagent-1.md", { name: "竞品对比", state: "working" })]);
  await settle();
  const tell = () => p.document.querySelector('[data-act="tell"]') as unknown as Press;
  expect([tell().getAttribute("aria-label"), tell().getAttribute("title"), tell().getAttribute("aria-expanded")]).toEqual(["给“竞品对比”发消息", "发消息", "false"]);
  tell().click();
  const field = p.document.querySelector(".hc-card .cx-box textarea") as unknown as Field;
  expect([field.getAttribute("aria-label"), field.getAttribute("placeholder"), (p.document.activeElement as unknown) === field, tell().getAttribute("aria-expanded")]).toEqual(["给“竞品对比”发消息", "给帮手发消息", true, "true"]);
  field.value = "加上德国站";
  // Escape closes the box and keeps the words; the box comes back with them.
  field.dispatchEvent(new p.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect([p.document.querySelector(".cx-box"), focused(p)]).toEqual([null, "tell"]);
  tell().click();
  const again = p.document.querySelector(".hc-card .cx-box textarea") as unknown as Field;
  expect(again.value).toBe("加上德国站");
  // A file that changes while the box is open leaves its words and the keyboard where they were.
  await p.change(card("a-subagent-1.md", { name: "竞品对比", state: "working", files: ["a.csv"] }));
  expect([(p.document.activeElement as unknown) === p.document.querySelector(".hc-card .cx-box textarea"), (p.document.querySelector(".hc-card .cx-box textarea") as unknown as Field).value]).toEqual([true, "加上德国站"]);
  again.dispatchEvent(new p.window.KeyboardEvent("keydown", { key: "Enter" }));
  await settle();
  expect(p.asked.filter((one) => one.startsWith("send"))).toEqual(["send a-subagent-1.md **@竞品对比** 加上德国站"]);
  expect([p.document.querySelector(".cx-box"), p.document.querySelector(".hc-note")?.textContent, focused(p), p.document.getElementById("said")?.textContent]).toEqual([null, "已交给 cx", "tell", ""]);
  await new Promise((done) => setTimeout(done, 80));
  expect(p.document.getElementById("said")?.textContent).toBe("已交给 cx");
  tell().click();
  expect([p.document.querySelector(".hc-note"), (p.document.querySelector(".hc-card .cx-box textarea") as unknown as Field).value]).toEqual([null, ""]);
});

const stepsOn = (document: Window["document"], file: string) => [...document.getElementById(file)!.querySelectorAll(".hc-steps > li")].map((one) => [one.getAttribute("data-step"), one.querySelector("span[dir]")?.textContent, one.querySelector(".hc-step-mark")?.firstElementChild?.tagName.toLowerCase()]);
const STEPS = [{ words: "读取评论", state: "done" }, { words: "对比价格", state: "now" }, { words: "写报告", state: "todo" }] as const;

it("draws a job's steps under its line as it stands: the one in work held while paused or waiting, cut off once it ended", async () => {
  const p = page([
    card("a-subagent-1.md", { agent: "a", state: "working", at: T0 + 6, steps: STEPS }),
    card("b-subagent-2.md", { agent: "b", state: "paused", at: T0 + 5, steps: STEPS }),
    card("c-subagent-3.md", { agent: "c", state: "waiting", at: T0 + 4, steps: STEPS }),
    card("d-subagent-4.md", { agent: "d", state: "stopped", at: T0 + 3, ended: T0 + 60_000, steps: STEPS }),
    card("f-subagent-6.md", { agent: "f", state: "working", at: T0 + 1 }),
  ]);
  await settle();
  const marks = (now: string, tag: string) => [["done", "读取评论（已完成）", "svg"], [now, `对比价格（${{ now: "进行中", held: "已暂停", cut: "未完成" }[now]}）`, tag], ["todo", "写报告（未开始）", "svg"]];
  expect(stepsOn(p.document, "a-subagent-1.md")).toEqual(marks("now", "span"));
  expect(stepsOn(p.document, "b-subagent-2.md")).toEqual(marks("held", "svg"));
  expect(stepsOn(p.document, "c-subagent-3.md")).toEqual(marks("held", "svg"));
  expect(p.document.getElementById("f-subagent-6.md")!.querySelector(".hc-steps")).toBeNull();
  // Under its name and line, and the question before a stop, before what it wrote.
  expect([...p.document.getElementById("a-subagent-1.md")!.children].map((child) => child.className)).toEqual(["hc-top", "hc-now", "hc-steps"]);
  // A job that ended shows its steps where it is opened.
  (p.document.querySelector('#helper-d [data-act="jobs"]') as unknown as Press).click();
  await settle();
  (p.document.querySelector('#d-subagent-4\\.md [data-act="open"]') as unknown as Press).click();
  await settle();
  expect(stepsOn(p.document, "d-subagent-4.md")).toEqual(marks("cut", "svg"));
});

it("draws the steps at once as a press leaves them, and in the board's language", async () => {
  const p = page([card("a-subagent-1.md", { state: "working", steps: STEPS, files: ["reports/a.md"] })], "en");
  await settle();
  expect(stepsOn(p.document, "a-subagent-1.md").map(([state, words]) => [state, words])).toEqual([["done", "读取评论 (Done)"], ["now", "对比价格 (In progress)"], ["todo", "写报告 (Not started)"]]);
  (p.document.querySelector('[data-act="pause"]') as unknown as Press).click();
  expect(stepsOn(p.document, "a-subagent-1.md")[1]![0]).toBe("held");
  await p.change(card("a-subagent-1.md", { state: "paused", steps: STEPS, files: ["reports/a.md"] }));
  (p.document.querySelector('[data-act="resume"]') as unknown as Press).click();
  expect(stepsOn(p.document, "a-subagent-1.md")[1]![0]).toBe("now");
  (p.document.querySelector('[data-act="stop"]') as unknown as Press).click();
  expect([...p.document.getElementById("a-subagent-1.md")!.children].map((child) => child.className)).toEqual(["hc-top", "hc-now", "hc-ask", "hc-steps", "hc-files"]);
  (p.document.querySelector('[data-act="stop-yes"]') as unknown as Press).click();
  (p.document.querySelector('[data-act="jobs"]') as unknown as Press).click();
  await settle();
  (p.document.querySelector('[data-act="open"]') as unknown as Press).click();
  await settle();
  expect(stepsOn(p.document, "a-subagent-1.md")[1]![0]).toBe("cut");
});

it("draws only the steps its file holds as steps: an entry with no words or a state of its own is left out", async () => {
  const p = page([card("a-subagent-1.md", { state: "working" })]);
  await settle();
  const text = p.store.get("a-subagent-1.md")!.text.replace(/\n---\n/, `\nsteps: ${JSON.stringify([{ words: "", state: "done" }, { words: "x", state: "deleted" }, { state: "now" }, "y", { words: "留下", state: "todo" }])}\n---\n`);
  p.store.set("a-subagent-1.md", { text, modified: 99 });
  await p.hear("files");
  expect(stepsOn(p.document, "a-subagent-1.md")).toEqual([["todo", "留下（未开始）", "svg"]]);
});

it("writes a press into the card's head alone: a line of the task that begins `press: ` stays", async () => {
  const p = page([card("a-subagent-1.md", { name: "竞品对比", state: "working", task: "check prices\npress: the hardest point first" })]);
  await settle();
  (p.document.querySelector('[data-act="pause"]') as unknown as Press).click();
  await settle();
  const text = p.store.get("a-subagent-1.md")!.text;
  expect(text.match(/^press: .*$/gm)).toEqual(['press: "pause"', "press: the hardest point first"]);
  expect(text.endsWith("check prices\npress: the hardest point first\n")).toBe(true);
  expect(text.indexOf('press: "pause"')).toBeLessThan(text.indexOf("\n---\n"));
});

it("says nothing went where the board put the words in the chat's box instead of sending them", async () => {
  const p = page([card("a-subagent-1.md", { name: "竞品对比", state: "working" })]);
  await settle();
  p.refuse.send = true;
  (p.document.querySelector('[data-act="tell"]') as unknown as Press).click();
  const field = p.document.querySelector(".hc-card .cx-box textarea") as unknown as Field;
  field.value = "加上德国站";
  field.dispatchEvent(new p.window.KeyboardEvent("keydown", { key: "Enter" }));
  await settle();
  await new Promise((done) => setTimeout(done, 80));
  expect(p.asked.filter((one) => one.startsWith("send"))).toEqual(["send a-subagent-1.md **@竞品对比** 加上德国站"]);
  expect([p.document.querySelector(".cx-box"), p.document.querySelector(".hc-note"), focused(p), p.document.getElementById("said")?.textContent]).toEqual([null, null, "tell", ""]);
});

it("names its box's control for where the words go, 交给 cx or Send to cx, in the board's language", async () => {
  for (const [locale, name] of [["zh", "交给 cx"], ["en", "Send to cx"]] as const) {
    const p = page([card("a-subagent-1.md", { name: "竞品对比", state: "working" })], locale);
    await settle();
    (p.document.querySelector('[data-act="tell"]') as unknown as Press).click();
    const control = p.document.querySelector(".hc-card .cx-box button");
    expect([control?.getAttribute("aria-label"), control?.getAttribute("title")]).toEqual([name, name]);
  }
});

it("keeps the words typed in a card's box when the board's language changes, the box the same and its control named in the new language, and brings back no sent words", async () => {
  const p = page([card("a-subagent-1.md", { name: "竞品对比", state: "working" })]);
  await settle();
  const tell = () => p.document.querySelector('[data-act="tell"]') as unknown as Press;
  const open = () => { const box = p.document.querySelector(".hc-card .cx-box"); if (box === null) { tell().click(); return p.document.querySelector(".hc-card .cx-box")!; } return box; };
  const seen = (box: NonNullable<ReturnType<Window["document"]["querySelector"]>>) => [box.querySelector("textarea")?.getAttribute("placeholder"), box.querySelector("button")?.getAttribute("aria-label"), (box.querySelector("textarea") as unknown as Field).value];
  const first = open();
  (first.querySelector("textarea") as unknown as Field).value = "加上德国站";
  p.document.documentElement.dataset["locale"] = "en";
  await p.hear("context");
  const after = open();
  expect([after === first, seen(after)]).toEqual([true, ["Message the helper", "Send to cx", "加上德国站"]]);
  after.querySelector("textarea")!.dispatchEvent(new p.window.KeyboardEvent("keydown", { key: "Enter" }));
  await settle();
  expect(p.asked.filter((one) => one.startsWith("send"))).toEqual(["send a-subagent-1.md **@竞品对比** 加上德国站"]);
  p.document.documentElement.dataset["locale"] = "zh";
  await p.hear("context");
  expect(seen(open())).toEqual(["给帮手发消息", "交给 cx", ""]);
});

// Who shares the board, as the platform tells a page (`cxBoard.context`): an organisation of three.
const PEOPLE = [{ person: "acct-ada", name: "Ada Lovelace", letter: "A" }, { person: "acct-wang", name: "王伟", letter: "王" }, { person: "acct-li", name: "李娜", letter: "李" }];

it("marks on the organisation's board whose cx started each helper, by their letter and name before how it stands, and on one's own board no one", async () => {
  const files = [
    card("a-subagent-1.md", { name: "竞品对比", startedBy: "acct-wang", at: T0 + 2000 }),
    card("b-subagent-2.md", { name: "Buy Box", startedBy: "acct-ada", at: T0 + 1000 }),
    card("c-subagent-3.md", { name: "Before 0.13", at: T0 }),
    card("d-subagent-4.md", { name: "One who left", startedBy: "acct-gone", at: T0 - 1000 }),
  ];
  const marks = (document: Window["document"]) => [...document.querySelectorAll(".hc-card")].map((one) => { const mark = one.querySelector(".hc-now > .hc-who"); return mark === null ? null : [mark.textContent, mark.getAttribute("title"), mark.getAttribute("aria-label")]; });
  const zh = page(files, "zh", true, { board: "organization", person: "acct-ada", people: PEOPLE });
  await settle();
  expect(marks(zh.document)).toEqual([["王", "由王伟发起", "由王伟发起"], ["A", "由 Ada Lovelace 发起", "由 Ada Lovelace 发起"], null, null]);
  // It stands before the line that says how the helper stands.
  expect(zh.document.querySelector(".hc-now > .hc-who + .hc-line")).not.toBeNull();
  const en = page(files, "en", true, { board: "organization", person: "acct-ada", people: PEOPLE });
  await settle();
  expect(marks(en.document)[0]).toEqual(["王", "Started by 王伟", "Started by 王伟"]);
  for (const who of [{ board: "own", person: "acct-ada", people: PEOPLE }, {}]) {
    const own = page(files, "zh", true, who);
    await settle();
    expect(marks(own.document)).toEqual([null, null, null, null]);
  }
});

it("names by their letter a member the board gives no name, in both languages, never undefined", async () => {
  const files = [card("a-subagent-1.md", { name: "Restock", startedBy: "acct-sam", at: T0 })];
  const people = [...PEOPLE, { person: "acct-sam", letter: "S" }];
  const mark = (document: Window["document"]) => { const one = document.querySelector(".hc-now > .hc-who")!; return [one.textContent, one.getAttribute("title"), one.getAttribute("aria-label")]; };
  const zh = page(files, "zh", true, { board: "organization", person: "acct-ada", people });
  await settle();
  expect(mark(zh.document)).toEqual(["S", "由 S 发起", "由 S 发起"]);
  const en = page(files, "en", true, { board: "organization", person: "acct-ada", people });
  await settle();
  expect(mark(en.document)).toEqual(["S", "Started by S", "Started by S"]);
});

/** The line under a job or a task row whose press did not go through: its words and its role; null where none stands. */
const bad = (row: { querySelector(selector: string): { textContent: string | null; getAttribute(name: string): string | null } | null } | null | undefined) => {
  const line = row?.querySelector(".tk-bad");
  return line === null || line === undefined ? null : [line.textContent, line.getAttribute("role")];
};

for (const press of ["pause", "stop", "remove"] as const) {
  it(`a job's ${press} the board does not take puts the job back at once as it stood, with main's line under it, though the board cannot be read after it`, async () => {
    const p = page([card("a-subagent-1.md", { name: "A", state: press === "remove" ? "done" : "working", ...(press === "remove" ? { ended: T0 + 60_000, took: 60 } : {}) })]);
    await settle();
    if (press === "remove") { (p.document.querySelector('[data-act="jobs"]') as unknown as Press).click(); await settle(); (p.document.querySelector('[data-act="open"]') as unknown as Press).click(); await settle(); }
    p.refuse.write = true;
    p.refuse.list = true;
    // By the keyboard: the key has it when it is pressed.
    const key = (act: string) => { const one = p.document.querySelector(`[data-act="${act}"]`) as unknown as Press & { focus(): void }; one.focus(); one.click(); };
    if (press === "stop") { key("stop"); key("stop-yes"); }
    else key(press);
    await settle();
    await new Promise((done) => setTimeout(done, 80));
    const job = p.document.getElementById("a-subagent-1.md");
    // The keyboard is back on the key where it was pressed.
    expect([job?.getAttribute("data-state"), bad(job), p.document.getElementById("said")?.textContent, pressIn(p, "a-subagent-1.md"), focused(p)])
      .toEqual([press === "remove" ? "done" : "working", ["没有成功，请重试。", "alert"], "", undefined, press]);
    // A whole read leaves it there to be read.
    p.refuse.list = false;
    await p.hear("files");
    expect(bad(p.document.getElementById("a-subagent-1.md"))?.[0]).toBe("没有成功，请重试。");
    // A read that finds the job's card changed takes it away.
    await p.change(card("a-subagent-1.md", { name: "A", state: "done", ended: T0 + 90_000, took: 90 }));
    expect(bad(p.document.getElementById("a-subagent-1.md"))).toBeNull();
  });
}

it("a job's pause the board refuses leaves the keyboard where the seller took it while the write was out", async () => {
  const p = page([card("a-subagent-1.md", { name: "A", state: "working" })]);
  await settle();
  let open = () => {};
  p.refuse.writeGate = new Promise<void>((done) => { open = done; });
  p.refuse.write = true;
  p.refuse.list = true;
  const pause = p.document.querySelector('[data-act="pause"]') as unknown as Press & { focus(): void };
  pause.focus(); pause.click();
  await settle();
  (p.document.querySelector('[data-act="tell"]') as unknown as { focus(): void }).focus();
  open();
  await settle();
  await new Promise((done) => setTimeout(done, 80));
  expect([bad(p.document.getElementById("a-subagent-1.md"))?.[0], focused(p)]).toEqual(["没有成功，请重试。", "tell"]);
});

it("a job's press after one that did not go through takes the line away at the press", async () => {
  const p = page([card("a-subagent-1.md", { name: "A", state: "working" })]);
  await settle();
  p.refuse.write = true;
  p.refuse.list = true;
  (p.document.querySelector('[data-act="pause"]') as unknown as Press).click();
  await settle();
  expect(bad(p.document.getElementById("a-subagent-1.md"))).toEqual(["没有成功，请重试。", "alert"]);
  p.refuse.write = false;
  (p.document.querySelector('[data-act="pause"]') as unknown as Press).click();
  expect(bad(p.document.getElementById("a-subagent-1.md"))).toBeNull();
});

for (const press of ["tk-switch", "tk-run", "tk-delete"] as const) {
  it(`a task row's ${press.slice(3)} the board refuses puts the row back at once as the last whole read had it, with main's line under it, though the board cannot be read after it`, async () => {
    const p = page([card("a-subagent-1.md", { agent: "buy-box", name: "守护 B0A", state: "done", at: T0, ended: T0 + 60_000, took: 60 })], "zh", true, {},
      Object.fromEntries([helperFile("buy-box", "Buy Box 帮手", 0, T0 - 1), taskCopy("t1", "每天守护 Buy Box", "buy-box")]), true);
    await settle();
    const row = () => p.document.querySelector("#helper-buy-box .tk-row");
    const before = [row()?.querySelector('[data-act="tk-switch"]')?.getAttribute("aria-checked"), row()?.querySelectorAll(".hc-spin").length];
    p.refuse.command = "box_not_running";
    p.refuse.list = true;
    (row()!.querySelector(`[data-act="${press}"]`) as unknown as Press).click();
    await settle();
    if (press === "tk-delete") { (row()!.querySelector('[data-act="tk-delete-yes"]') as unknown as Press).click(); await settle(); }
    await new Promise((done) => setTimeout(done, 80));
    expect([[row()?.querySelector('[data-act="tk-switch"]')?.getAttribute("aria-checked"), row()?.querySelectorAll(".hc-spin").length], bad(row()), p.document.getElementById("said")?.textContent])
      .toEqual([before, ["没有成功，请重试。", "alert"], ""]);
    p.refuse.list = false;
    await p.hear("files");
    expect(bad(row())?.[0]).toBe("没有成功，请重试。");
    const [file, text] = taskCopy("t1", "每天守护 Buy Box", "buy-box", false);
    p.store.set(file, { text, modified: (p.store.get(file)?.modified ?? 0) + 1 });
    await p.hear("files");
    expect(bad(row())).toBeNull();
  });
}

it("a task row's press refused while its row is not drawn is said at once, and its line stands under the row when it is drawn again", async () => {
  const p = page([card("a-subagent-1.md", { agent: "buy-box", name: "守护 B0A", state: "done", at: T0, ended: T0 + 60_000, took: 60 })], "zh", true, {},
    Object.fromEntries([helperFile("buy-box", "Buy Box 帮手", 0, T0 - 1), taskCopy("t1", "每天守护 Buy Box", "buy-box")]), true);
  await settle();
  const row = () => p.document.querySelector("#helper-buy-box .tk-row");
  let open!: () => void;
  p.refuse.gate = new Promise((done) => { open = done; });
  p.refuse.command = "box_not_running";
  (row()!.querySelector('[data-act="tk-switch"]') as unknown as Press).click();
  await settle();
  // The copy goes from the tab before the command is answered: the row is not drawn.
  const [file, text] = taskCopy("t1", "每天守护 Buy Box", "buy-box");
  p.store.delete(file);
  await p.hear("files");
  expect(row()).toBeNull();
  open();
  await settle();
  await new Promise((done) => setTimeout(done, 80));
  expect(p.document.getElementById("said")?.textContent).toBe("没有成功，请重试。");
  p.store.set(file, { text, modified: 5000 });
  await p.hear("files");
  expect(bad(row())).toEqual(["没有成功，请重试。", "alert"]);
});

it("a read begun before a task row's press was refused leaves the line under it, though it finds the card changed", async () => {
  const p = page([card("a-subagent-1.md", { agent: "buy-box", name: "守护 B0A", state: "done", at: T0, ended: T0 + 60_000, took: 60 })], "zh", true, {},
    Object.fromEntries([helperFile("buy-box", "Buy Box 帮手", 0, T0 - 1), taskCopy("t1", "每天守护 Buy Box", "buy-box")]), true);
  await settle();
  const row = () => p.document.querySelector("#helper-buy-box .tk-row");
  let answer!: () => void, list!: () => void;
  p.refuse.gate = new Promise((done) => { answer = done; });
  p.refuse.listGate = new Promise((done) => { list = done; });
  p.refuse.command = "box_not_running";
  (row()!.querySelector('[data-act="tk-switch"]') as unknown as Press).click();
  await settle();
  // A read begins, held, and the copy changes under it; then the press is refused.
  void p.hear("files");
  const [file, text] = taskCopy("t1", "每天守护 Buy Box", "buy-box", false);
  p.store.set(file, { text, modified: (p.store.get(file)?.modified ?? 0) + 1 });
  answer();
  await settle();
  expect(bad(row())).toEqual(["没有成功，请重试。", "alert"]);
  p.refuse.listGate = undefined;
  list();
  await settle();
  expect(bad(row())?.[0]).toBe("没有成功，请重试。");
  // A read begun after it, finding the card changed again, takes it away.
  p.store.set(file, { text, modified: (p.store.get(file)?.modified ?? 0) + 1 });
  await p.hear("files");
  expect(bad(row())).toBeNull();
});

it("names each piece of work a helper was given in one stretch: at work, in its list, and in the piece's own view", async () => {
  const words = ["看一遍价格", "把托盘调价", "看库存"];
  const both = { agent: "pricing", name: words[0]!, pieces: words, task: words.join("\n\n") };
  const p = page([card("a-subagent-1.md", both), card("b-subagent-2.md", { agent: "pricing", name: "一件", state: "done", at: T0 - 9, ended: T0, took: 9 })]);
  await settle();
  const names = (file: string) => [...p.document.getElementById(file)!.querySelectorAll(".hc-name, .hc-run-name")].map((one) => one.textContent);
  expect(names("a-subagent-1.md")).toEqual(words);
  await p.change(card("a-subagent-1.md", { ...both, state: "done", ended: T0 + 60_000, took: 60 }));
  (p.document.querySelector('[data-act="jobs"]') as unknown as Press).click();
  expect(names("a-subagent-1.md")).toEqual(words);
  expect(names("b-subagent-2.md")).toEqual(["一件"]);
  const row = p.document.getElementById("a-subagent-1.md")!.querySelector('[data-act="open"]')!;
  expect(row.getAttribute("aria-labelledby")!.split(" ").map((id) => p.document.getElementById(id)?.textContent).join("")).toBe(words.join(""));
  (row as unknown as Press).click();
  expect(names("a-subagent-1.md")).toEqual(words);
});
