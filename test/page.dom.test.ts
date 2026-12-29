import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Window } from "happy-dom";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { cardText, newHelper, runFile, TAB, type Card } from "../extensions/board-cards.js";
import { faceOf } from "../extensions/helper-files.js";
import { namedHelper } from "../extensions/one-job.js";
import { CARD, PAGE, pageWithParts, ROW } from "./parts.js";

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
/** Whether cx-schedule is installed beside this package. */
let row = true;
function page(files: Card[], locale: "zh" | "en" = "zh", figure = true, who: Record<string, unknown> = {}, extra: Record<string, string> = {}, wide = 0) {
  const window = new Window({ url: "https://pages.invalid/", settings: { disableJavaScriptEvaluation: true } });
  windows.push(window);
  const html = pageWithParts(row);
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]!);
  window.document.write(html.replace(/<script>[\s\S]*?<\/script>/g, ""));
  window.document.documentElement.dataset["locale"] = locale;
  const store = new Map([...files.map((one, n): [string, { text: string; modified: number }] => [one.file, { text: cardText(one), modified: 1000 + n }]),
    ...Object.entries(extra).map(([file, text]): [string, { text: string; modified: number }] => [file, { text, modified: 1 }])]);
  const heard = new Map<string, (() => void)[]>();
  const asked: string[] = [];
  // The most reads out at once.
  const out = { now: 0, most: 0 };
  const refuse: { write: boolean; send: boolean; list: boolean; command?: string; gate?: Promise<void>; listGate?: Promise<void> | undefined; writeGate?: Promise<void> | undefined; once?: Set<string> } = { write: false, send: false, list: false };
  const called: string[] = [], quoted: unknown[] = [];
  const cxBoard: Record<string, unknown> = {
    context: { locale, ...who },
    on: (name: string, listener: () => void) => { heard.set(name, [...(heard.get(name) ?? []), listener]); },
    quote: async (what: unknown) => { quoted.push(what); },
    list: async () => { asked.push("list"); await refuse.listGate; if (refuse.list) throw new Error("board_unreadable"); return [...store].map(([file, one]) => ({ file, modified: one.modified, size: one.text.length })); },
    read: async (file: string) => { asked.push(`read ${file}`); out.now += 1; out.most = Math.max(out.most, out.now); await Promise.resolve(); out.now -= 1; if (refuse.once?.delete(file) === true) throw new Error("busy"); const one = store.get(file); if (one === undefined) throw new Error("missing"); return one.text; },
    write: async (file: string, text: string, given?: { at?: number }) => { asked.push(`write ${file}${given?.at === undefined ? "" : ` at ${given.at}`}`); await refuse.writeGate; if (refuse.write || (given?.at === 0 && store.has(file))) throw new Error("box_not_running"); const one = { text, modified: (store.get(file)?.modified ?? 0) + 1 }; store.set(file, one); return { file, modified: one.modified }; },
    // The board's two answers: sent, or put in the chat's box where it could not send now.
    send: async (text: string, options?: { card?: string }) => { asked.push(`send ${options?.card} ${text}`); return refuse.send ? "drafted" : "sent"; },
    // The chat's message box as the board hands it: a field and its control; Enter sends the field's words, emptied once they went.
    box: ({ placeholder = "", send, control }: { placeholder?: string; send: (text: string) => Promise<unknown>; control?: { name?: unknown } }) => {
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
  // cx's card for a model and a level, on a board that lends it.
  if (who["modelCard"] !== undefined) cxBoard["modelCard"] = who["modelCard"];
  cxBoard["command"] = async (name: string, text: string) => { called.push(`${name} ${text}`); await refuse.gate; if (refuse.command !== undefined) throw new Error(refuse.command); return "handled"; };
  const figures: { state: string }[] = [];
  Object.assign(window, { cxBoard, ...(figure ? { CxCharacter: { mount: (fig: { append(node: unknown): void }, options: { state: string }) => { figures.push(options); fig.append(window.document.createElement("svg")); } } } : {}) });
  const ticks: (() => void)[] = [], widths: (() => void)[] = [];
  // The browser's word that an element came into view: here what the page watches is told so when the test says.
  const watched: { seen: (entries: { isIntersecting: boolean }[]) => void; on: unknown[] }[] = [];
  class Watch { readonly on: unknown[] = []; constructor(readonly seen: (entries: { isIntersecting: boolean }[]) => void) { watched.push(this); } observe(one: unknown) { this.on.push(one); } disconnect() { this.on.length = 0; } }
  new Function("window", "document", "CSS", "setInterval", "queueMicrotask", "IntersectionObserver", "MutationObserver", "matchMedia", scripts.join("\n;\n"))(window, window.document, window.CSS, (tick: () => void) => { ticks.push(tick); return 0; }, (run: () => void) => queueMicrotask(run), Watch, window.MutationObserver, (query: string) => { const one = { matches: Number(/([\d.]+)rem/.exec(query)![1]) <= wide / 16, addEventListener: (_: string, run: () => void) => { widths.push(() => { one.matches = Number(/([\d.]+)rem/.exec(query)![1]) <= wide / 16; run(); }); } }; return one; });
  const seeEnd = async () => { for (const one of watched) if (one.on.length > 0) one.seen([{ isIntersecting: true }]); await settle(); };
  const hear = async (name: string, given?: unknown) => { for (const one of heard.get(name) ?? []) (one as (given?: unknown) => void)(given); await settle(); };
  const change = async (one: Card) => { store.set(one.file, { text: cardText(one), modified: (store.get(one.file)?.modified ?? 0) + 1 }); await hear("files"); };
  const tick = () => { for (const one of ticks) one(); };
  /** The board drawn at another width, in px. */
  const widen = (px: number) => { wide = px; for (const one of widths) one(); };
  return { document: window.document, window, store, asked, called, quoted, figures, hear, change, tick, refuse, out, seeEnd, widen };
}

/** A helper's own file, as the package that brings it writes it: its name, face and when it came, and its 指令 a rule a line. */
const helperFile = (agent: string, title: unknown, face: number, since: number, rules: string[] = []): [string, string] =>
  [`agent-${agent}.md`, `---\nkind: "agent"\nagent: ${JSON.stringify(agent)}\ntitle: ${JSON.stringify(title)}\nface: ${face}\nsince: ${JSON.stringify(new Date(since).toISOString())}\n---\n${rules.map((one) => `${one}\n`).join("")}`];
/** The cards as drawn: each helper's name, how it stands, what it is on, and whether it has past work. */
const helperCards = (document: Window["document"]) => [...document.querySelectorAll(".hc-helper")].map((one) => [one.querySelector(".hc-top .hc-name")?.textContent, one.querySelector(".hc-state .hc-line")?.textContent ?? null,
  [...one.querySelectorAll(".hc-job")].flatMap((job) => [...job.querySelectorAll(".hc-lines .hc-name, .hc-lines input")].map((name) => (name as unknown as Field).value ?? name.textContent)), one.querySelector('[data-act="jobs"]')?.textContent ?? null]);
/** The pair of colours a face's number stands for, as cx-schedule's row module gives it. */
function helperFaceOf(n: number): string { const window = {} as { cxTaskRow?: (host: unknown) => { pair(face: number): string[] } }; new Function("window", "document", ROW)(window, { currentScript: null, getElementById: () => ({}) }); return window.cxTaskRow!({ h: () => ({}), icon: () => ({}), zh: () => true, state: {} }).pair(n).join("-"); }
const at = (p: ReturnType<typeof page>, selector: string) => p.document.querySelector(selector) as unknown as Press & { focus(): void };
/** The keyboard's press: the key has the keyboard, then is pressed. */
const press = (p: ReturnType<typeof page>, selector: string) => { const one = at(p, selector); one.focus(); one.click(); };
const key = (p: ReturnType<typeof page>, on: { dispatchEvent(event: never): unknown } | null, name: string, more: Record<string, unknown> = {}) => { on!.dispatchEvent(new p.window.KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...more }) as never); };
const said = async (p: ReturnType<typeof page>) => { await new Promise((done) => setTimeout(done, 80)); return p.document.getElementById("said")?.textContent; };
const time = (ms: number) => { const at = new Date(ms); return `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`; };

it("draws one card a helper, in the order the helpers came: its name, how it stands, what it is on, and its past work behind one press with no number", async () => {
  const p = page([
    card("a-subagent-1.md", { agent: "buy-box", name: "守护 B0A", state: "working", at: T0 + 5000 }),
    card("b-subagent-2.md", { agent: "buy-box", name: "守护 B0B", state: "done", at: T0 + 4000, ended: T0 + 4060, took: 60 }),
    card("e-subagent-5.md", { agent: "titles", name: "标题改写", state: "waiting", at: T0 + 2000 }),
  ], "zh", true, {}, Object.fromEntries([helperFile("titles", "标题", 0, T0 - 2), helperFile("buy-box", { zh: "Buy Box 帮手", en: "Buy Box helper" }, 4, T0 - 1), helperFile("resting", "评论", 2, T0)]));
  await settle();
  expect(helperCards(p.document)).toEqual([
    ["标题", "等待 cx 回答", ["标题改写"], null],
    ["Buy Box 帮手", "正在处理", ["守护 B0A"], "工作记录"],
    ["评论", null, [], null],
  ]);
  // The figure works while the helper works, and rests otherwise.
  expect(p.figures.map((one) => one.state)).toEqual(["ready", "analysing", "ready"]);
  expect([...p.document.querySelectorAll(".hc-helper .hc-face")].map((one) => one.getAttribute("data-face"))).toEqual(["lake-rust", "cobalt-olive", "sand-lilac"]);
  p.document.documentElement.dataset["locale"] = "en";
  await p.hear("context");
  expect(helperCards(p.document)[1]).toEqual(["Buy Box helper", "Working on it", ["守护 B0A"], "Past work"]);
  // No card or press takes the keyboard as the page opens.
  expect(p.document.activeElement).toBe(p.document.body);
});

it("draws a card's blocks in one order: what it is on with the commands it left, its tasks, its 指令, its past work", async () => {
  const p = page([
    card("a-subagent-1.md", { agent: "buy-box", name: "守护", steps: [{ words: "读取", state: "now" }], files: ["a.md"], reads: ["https://a.com/x"] }),
    card("b-subagent-2.md", { agent: "buy-box", state: "done", at: T0 - 9, ended: T0, took: 9 }),
  ], "zh", true, { reaches: ["background-tasks"] }, Object.fromEntries([helperFile("buy-box", "守护", 0, T0 - 10, ["先问我"])]));
  await settle();
  const part = (name: string) => p.document.querySelector(`#helper-buy-box cx-schedule-${name}`)!;
  const blocks = () => [...p.document.querySelector("#helper-buy-box")!.children].map((one) => one.className);
  // The parts read out of sight, with no heading, until they have a row.
  expect([part("tasks").getAttribute("runner"), part("tasks").getAttribute("fit"), blocks()]).toEqual(["buy-box", "card", ["hc-head", "hc-going", "unseen hc-bare", "hc-rules", "hc-foot"]]);
  const row = (name: string) => { const one = p.document.createElement("div"); one.className = "tk-row"; part(name).append(one); return one; };
  const task = row("tasks");
  row("commands");
  await settle();
  expect(blocks()).toEqual(["hc-head", "hc-going", "hc-tasks", "hc-rules", "hc-foot"]);
  expect([...p.document.querySelector(".hc-job")!.children].map((one) => one.className || one.tagName.toLowerCase())).toEqual(["hc-lines", "hc-steps", "hc-tasks", "hc-files", "hc-quiet"]);
  expect([...p.document.querySelectorAll(".hc-tasks h4")].map((one) => one.textContent)).toEqual(["后台命令", "定时任务"]);
  // The element is the same one through every draw, so a question open in it stays; its last row takes the heading with it.
  const kept = part("tasks");
  await p.hear("context");
  expect(part("tasks") === kept).toBe(true);
  task.remove();
  await settle();
  expect(blocks()).toEqual(["hc-head", "hc-going", "unseen hc-bare", "hc-rules", "hc-foot"]);
});

it("reads each helper's newest eight runs at the open, knows the older by the list's names, and reads them eight at a time as its list's end comes into view", async () => {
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
  // The older runs are past work, each under its own helper, its name read back from the file's name.
  expect(helperCards(p.document)).toEqual([
    ["Buy Box 帮手", null, [], "工作记录"],
    [typed, "正在处理", ["ask 9"], "工作记录"],
  ]);
  // The press reads nothing; the end of the list in view reads the next eight, newest first, until none is left.
  (p.document.querySelector('#helper-buy-box [data-act="jobs"]') as unknown as Press).click();
  await settle();
  expect(reads()).toHaveLength(17);
  expect(p.document.querySelectorAll(".hc-runs > li")).toHaveLength(8);
  await p.seeEnd();
  expect(reads()).toHaveLength(21);
  expect([p.document.querySelector("#whole-name")?.textContent, p.document.querySelectorAll(".hc-runs > li").length]).toEqual(["工作记录", 12]);
  await p.seeEnd();
  expect(reads()).toHaveLength(21);
});

it("with cx's computer off asks for its list at most twice, and reads by itself once the board says the computer is on", async () => {
  const later = new Map<unknown, () => void>(), real = globalThis.setTimeout, realClear = globalThis.clearTimeout;
  const spies = [
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((done: () => void, ms?: number) => { if (ms !== 3000) return real(done, ms); const id = {}; later.set(id, done); return id; }) as never),
    vi.spyOn(globalThis, "clearTimeout").mockImplementation(((id: never) => { if (!later.delete(id)) realClear(id); }) as never),
  ];
  try {
    const p = page([card(runFile(T0, "buy-box", "g0"), { agent: "buy-box", name: "check", state: "done", at: T0, ended: T0 + 60_000, took: 60 })]);
    await settle();
    const board = (p.window as unknown as { cxBoard: { list(given?: unknown): Promise<unknown> } }).cxBoard, list = board.list.bind(board);
    let asked = 0, why: string | undefined = "box_not_running";
    board.list = async (given) => { asked += 1; if (why !== undefined) throw new Error(why); return list(given); };
    /** A minute by the clock, from the board's word that files changed. */
    const minute = async (): Promise<number> => { asked = 0; await p.hear("files"); await settle(); for (let n = 0; n < 20; n++) { const due = [...later.values()]; later.clear(); for (const again of due) again(); await settle(); } return asked; };
    expect(await minute()).toBe(2);
    why = "board_unreadable";
    expect(await minute()).toBe(21);
    why = undefined;
    expect(await minute()).toBe(1);
  } finally { for (const spy of spies) spy.mockRestore(); }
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
  expect([reads(old), p.document.querySelector(".hc-all")]).toEqual([1, null]);
  // The next read, the timer's or the board's word that files changed, asks again for the job alone: what was read is not read again.
  const before = p.asked.filter((one) => one.startsWith("read ")).length;
  await p.hear("files");
  expect([reads(old), p.asked.filter((one) => one.startsWith("read ")).length - before]).toEqual([2, 1]);
  expect(p.document.querySelector(".hc-all h3.hc-name")?.textContent).toBe("check 0");
});

it("reads a run named before its helper was in the name at the open, as every run was read", async () => {
  const p = page([
    card("20261119-080000-subagent-old.md", { agent: "buy-box", name: "old", state: "done", at: T0, ended: T0 + 1000 }),
    card(runFile(T0 + 2000, "buy-box", "new"), { agent: "buy-box", name: "new", state: "done", at: T0 + 2000, ended: T0 + 3000 }),
  ]);
  await settle();
  expect(p.asked.filter((one) => one.startsWith("read ")).sort()).toEqual(["read 20261119-080000-subagent-old.md", `read ${runFile(T0 + 2000, "buy-box", "new")}`]);
  expect(helperCards(p.document)).toEqual([["buy-box", null, [], "工作记录"]]);
});

it("opens a helper's past work as a list, newest first, each opening its stretch, and from the job removes it from the list", async () => {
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
  expect([p.document.querySelector(".hc-all #whole-name")?.textContent, listed()]).toEqual(["工作记录",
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

it("names a helper by its file's title, in the board's language where the title gives both, and lists its instruction a rule a line", async () => {
  const p = page([card("a-subagent-1.md", { agent: "buy-box", state: "working" })], "en", true, {}, Object.fromEntries([helperFile("buy-box", { zh: "Buy Box 帮手", en: "Buy Box helper" }, 0, T0 - 1, ["Check the offer first.", "Say when it moves."])]));
  await settle();
  expect([p.document.querySelector(".hc-helper .hc-top .hc-name")?.textContent, [...p.document.querySelectorAll(".hc-rule")].map((one) => one.textContent)]).toEqual(["Buy Box helper", ["Check the offer first.", "Say when it moves."]]);
  p.document.documentElement.dataset["locale"] = "zh";
  await p.hear("context");
  expect(p.document.querySelector(".hc-helper .hc-top .hc-name")?.textContent).toBe("Buy Box 帮手");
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

it("stands without cx-schedule: every card, its face, its times and its refusals, and no block of tasks", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(T0 + 90_000_000);
  const drawn = async (with_: boolean) => {
    row = with_;
    const p = page([card("d-subagent-1.md", { name: "One", state: "failed", at: T0, ended: T0 + 60_000 }), card("d-subagent-2.md", { name: "Two", state: "stopped", at: T0, ended: T0 + 60_000 })]);
    await settle();
    (p.document.querySelector('[data-act="jobs"]') as unknown as Press).click();
    await settle();
    return p.document.getElementById("page")!.innerHTML;
  };
  try {
    const alone = await drawn(false);
    expect(alone).toContain("昨天");
    expect(alone).toMatch(/data-face="[a-z]+-[a-z]+"/);
    expect(alone).toBe(await drawn(true));
  } finally { row = true; now.mockRestore(); }
});

it("says with no helper that cx adds them when needed, over the line that adds one, in both languages", async () => {
  for (const [locale, empty, add] of [["zh", "cx 会在需要时添加帮手。", "添加帮手"], ["en", "cx adds helpers when needed.", "Add helper"]] as const) {
    const p = page([], locale);
    await settle();
    expect([p.document.querySelector(".board-empty")?.textContent, p.document.querySelector('[data-act="open-add"]')?.textContent, p.document.querySelectorAll(".hc-helper").length]).toEqual([empty, add, 0]);
  }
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
  expect([p.document.querySelector("#helper-buy-box .hc-rules-name")?.textContent, p.document.querySelector("#helper-buy-box .hc-rules .hc-note")?.textContent]).toEqual(["指令", "未设置指令"]);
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
  const p = page([card("a-subagent-1.md", { name: "one" }), card("b-subagent-2.md", { agent: "b", name: "two", at: T0 + 1 })]);
  await settle();
  p.asked.length = 0;
  (p.document.querySelectorAll('[data-act="name"]')[1] as unknown as Press).click();
  const field = p.document.querySelector('[data-act="name-field"]') as unknown as Field;
  field.value = "typed";
  await p.change(card("a-subagent-1.md", { name: "one", state: "done", ended: T0 + 1000, took: 1 }));
  expect(p.asked).toEqual(["list", "read a-subagent-1.md"]);
  // The stretch that ended leaves the card for its past work.
  expect(helperCards(p.document)).toEqual([["helper", null, [], "工作记录"], ["b", "正在处理", ["typed"], null]]);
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
  const faces = (document: Window["document"]) => [...document.querySelectorAll(".hc-helper")].map((one) => [one.querySelector(".hc-face")?.getAttribute("data-face"), one.querySelector(".hc-fig")?.childElementCount, one.querySelector(".hc-top .hc-name")?.textContent]);
  const handed = page(cards);
  await settle();
  expect(faces(handed.document)).toEqual([["lake-rust", 1, "helper"], ["rust-sand", 1, "reviews"]]);
  const none = page(cards, "zh", false);
  await settle();
  expect(faces(none.document)).toEqual([["lake-rust", 0, "helper"], ["rust-sand", 0, "reviews"]]);
  expect(none.figures).toEqual([]);
  // The page carries no figure of its own.
  expect(PAGE + CARD).not.toMatch(/CxCharacter\s*=|function \(root, factory\)/);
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
      card("a-subagent-1.md", { agent: "a", name: "at work", at: T0, ran: 60, since: T0 + 9 * 60_000 }),
      card("b-subagent-2.md", { agent: "b", name: "waiting", state: "waiting", at: T0 + 1, ran: 60, since: T0 + 9 * 60_000 }),
      card("c-subagent-3.md", { agent: "c", name: "paused", state: "paused", at: T0 + 2, ran: 300 }),
    ], "en");
    await settle();
    const ages = () => [...p.document.querySelectorAll(".hc-helper")].map((one) => one.querySelector(".hc-age")?.textContent);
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
    card("a-subagent-1.md", { agent: "a", at: T0 + 1, files: FOUR, reads: READS }),
    card("b-subagent-2.md", { agent: "b", at: T0 + 2, files: FOUR.slice(0, 3) }),
    card("c-subagent-3.md", { agent: "c", at: T0 + 3, reads: READS.slice(1) }),
    card("d-subagent-4.md", { agent: "d", at: T0 + 4 }),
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
  const en = page([card("a-subagent-1.md", { files: FOUR, reads: READS.slice(1) }), card("b-subagent-2.md", { agent: "b", at: T0 + 1, reads: READS })], "en");
  await settle();
  expect(lists(en.document).map((one) => one.slice(1))).toEqual([["Show all 4 files", "1 reference"], [null, "2 references"]]);
});

it("opens files and references each by themselves, a site a card and an address a line, and goes back by Escape or ← to the press each came by", async () => {
  const reads = ["https://www.amazon.com/dp/B0EXAMPLE1", "data/a/notes.md", "https://help.shopify.com/en/manual?x=%E4%BB%B7", "https://amazon.com/", "helpers/p/agent-x.md", "https://%zz"];
  const p = page([card("a-subagent-1.md", { name: "竞品对比", files: FOUR, reads })]);
  await settle();
  press(p, '[data-act="all"]');
  await settle();
  const view = () => [p.document.querySelector('[data-act="back"]')?.textContent, p.document.querySelector(".hc-all h2")?.textContent, p.document.querySelector("#whole-name")?.textContent, (p.document.activeElement as unknown as { id: string }).id];
  expect([view(), [...p.document.querySelectorAll(".hc-all [data-act=file]")].map((one) => one.getAttribute("data-cx-file"))]).toEqual([["← 帮手", "helper", "生成的 4 个文件", "whole-name"], FOUR]);
  expect([p.document.querySelector(".hc-helper"), p.document.querySelector(".hc-all .hc-page")]).toEqual([null, null]);
  key(p, p.document.querySelector(".hc-all") as never, "Escape");
  expect([p.document.querySelector(".hc-all"), focused(p)]).toEqual([null, "all"]);
  // An address no browser can read is left out, of the number too.
  expect(at(p, '[data-act="reads"]').getAttribute("data-act") && p.document.querySelector('[data-act="reads"]')?.textContent).toBe("5 份参考资料");
  press(p, '[data-act="reads"]');
  await settle();
  expect(view()).toEqual(["← 帮手", "helper", "5 份参考资料", "whole-name"]);
  expect([...p.document.querySelectorAll(".hc-reads")].map((one) => [one.querySelector(".hc-site")?.textContent ?? null, [...one.querySelectorAll(".hc-page > span[dir]")].map((line) => line.textContent), [...one.querySelectorAll("li")].flatMap((line) => line.querySelector(".hc-page") ? [] : [[line.querySelector(".file-ref-name")?.textContent, line.querySelector(".hc-folder")?.textContent ?? null]])])).toEqual([
    ["amazon.com", ["dp/B0EXAMPLE1", "amazon.com"], []],
    ["help.shopify.com", ["en/manual?x=价"], []],
    // The folder a file stands in tells two of one name apart; the helpers' own folders say nothing to a seller.
    [null, [], [["notes.md", "data/a"], ["agent-x.md", null]]],
  ]);
  press(p, '[data-act="back"]');
  expect(focused(p)).toBe("reads");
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
  expect([[...p.document.querySelectorAll('.hc-all [data-act="file"]')].map((box) => box.getAttribute("data-cx-file")), p.document.querySelector("#whole-name")?.textContent, focused()])
    .toEqual([[...FOUR, "reports/fifth.md"], "生成的 5 个文件", "reports/prices.csv"]);
});

it("keeps the keyboard on a file's box in the part of an opened stretch it is in, where the file was both written and read", async () => {
  const one = card("a-subagent-1.md", { files: ["reports/shared.md"], reads: ["board/acct-1/helpers/agent-a.md", "https://www.amazon.com/dp/B0EXAMPLE1", "reports/shared.md"] });
  const p = page([one]);
  await settle();
  await p.change({ ...one, state: "done", ended: T0 + 1000, took: 1 });
  press(p, '[data-act="jobs"]');
  press(p, '[data-act="open"]');
  // The board's own files are none the seller put there.
  expect(p.document.getElementById("part-reads")!.textContent).not.toContain("agent-a.md");
  (p.document.querySelector(`#part-reads [data-cx-file="reports/shared.md"]`) as unknown as { focus(): void }).focus();
  await p.change({ ...one, state: "done", ended: T0 + 1000, took: 1, files: ["reports/shared.md", "reports/new.md"] });
  const on = p.document.activeElement as unknown as { getAttribute(name: string): string | null; closest(selector: string): { id: string } | null };
  expect([on.getAttribute("data-cx-file"), on.closest("section")?.id, p.document.querySelectorAll(".hc-job [data-cx-file]").length]).toEqual(["reports/shared.md", "part-reads", 2]);
});

const acts = (document: Window["document"], agent: string) => [...document.querySelectorAll(`#helper-${agent} .hc-head [data-act]`)].map((one) => one.getAttribute("data-act"));
const focused = (p: ReturnType<typeof page>) => p.document.activeElement?.getAttribute("data-act");
const pressIn = (p: ReturnType<typeof page>, file: string) => /^press: (.*)$/m.exec(p.store.get(file)!.text)?.[1];

it("offers in a helper's head what its state takes, on the whole helper, and writes a pause and a go-on into the stretch's file, drawn at once, the keyboard on the next", async () => {
  const file = "a-subagent-1.md";
  const p = page([
    card(file, { agent: "a", name: "竞品对比", state: "working", at: T0 + 5 }),
    card("b-subagent-2.md", { agent: "b", name: "评论汇总", state: "waiting", at: T0 + 6 }),
    card("c-subagent-3.md", { agent: "c", name: "价格检查", state: "stopped", at: T0 + 7, ended: T0 + 60_000 }),
  ], "zh", true, {}, Object.fromEntries([helperFile("a", "竞品", 0, T0), helperFile("b", "评论", 1, T0 + 1), helperFile("c", "价格", 2, T0 + 2)]));
  await settle();
  expect(["a", "b", "c"].map((agent) => acts(p.document, agent))).toEqual([["tell", "options", "pause", "stop"], ["options", "stop"], ["tell", "options"]]);
  expect(at(p, '#helper-a [data-act="pause"]').getAttribute("aria-label")).toBe("暂停“竞品”");
  const line = () => p.document.querySelector("#helper-a .hc-state .hc-line")?.textContent;
  press(p, '#helper-a [data-act="pause"]');
  expect([line(), focused(p)]).toEqual(["已暂停", "resume"]);
  await settle();
  expect(p.store.get(file)!.text).toMatch(/\nrun: "a-subagent-1\.md"\npress: "pause"\n---\n/);
  // Until the pause is confirmed a press to go on would be lost, so the key waits and writes nothing.
  const written = p.store.get(file)!.text, go = '#helper-a [data-act="resume"]';
  expect(at(p, go).getAttribute("aria-disabled")).toBe("true");
  press(p, go);
  await settle();
  expect([line(), focused(p), p.store.get(file)!.text]).toEqual(["已暂停", "resume", written]);
  // The package does it and writes the card paused, without the press; the go-on is written the same way.
  await p.change(card(file, { agent: "a", name: "竞品对比", state: "paused", at: T0 + 5 }));
  expect([at(p, go).getAttribute("aria-disabled"), focused(p)]).toEqual([null, "resume"]);
  press(p, go);
  expect([line(), focused(p)]).toEqual(["正在处理", "pause"]);
  await settle();
  expect([pressIn(p, file), p.store.get(file)!.text.match(/^press: /gm)?.length]).toEqual(['"resume"', 1]);
});

it("stops at one press with no question, the stretch leaving the card for its past work, the keyboard on 发消息, since the helper takes new words", async () => {
  const p = page([card("a-subagent-1.md", { name: "Rival comparison", state: "working" })], "en");
  await settle();
  press(p, '[data-act="stop"]');
  expect([p.document.querySelector(".hc-ask"), p.document.getElementById("a-subagent-1.md"), focused(p), p.document.querySelector('[data-act="jobs"]')?.textContent]).toEqual([null, null, "tell", "Past work"]);
  await settle();
  expect(pressIn(p, "a-subagent-1.md")).toBe('"stop"');
  expect(await said(p)).toMatch(/^Stopped · \d\d:\d\d$/);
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
  expect([tell().getAttribute("aria-label"), tell().getAttribute("title"), tell().getAttribute("aria-expanded")]).toEqual(["给“helper”发消息", "发消息", "false"]);
  tell().click();
  const field = p.document.querySelector(".hc-helper .cx-box textarea") as unknown as Field;
  expect([field.getAttribute("aria-label"), field.getAttribute("placeholder"), (p.document.activeElement as unknown) === field, tell().getAttribute("aria-expanded")]).toEqual(["给“helper”发消息", "", true, "true"]);
  field.value = "加上德国站";
  // Escape closes the box and keeps the words; the box comes back with them.
  field.dispatchEvent(new p.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  expect([p.document.querySelector(".cx-box"), focused(p)]).toEqual([null, "tell"]);
  tell().click();
  const again = p.document.querySelector(".hc-helper .cx-box textarea") as unknown as Field;
  expect(again.value).toBe("加上德国站");
  // A file that changes while the box is open leaves its words and the keyboard where they were.
  await p.change(card("a-subagent-1.md", { name: "竞品对比", state: "working", files: ["a.csv"] }));
  expect([(p.document.activeElement as unknown) === p.document.querySelector(".hc-helper .cx-box textarea"), (p.document.querySelector(".hc-helper .cx-box textarea") as unknown as Field).value]).toEqual([true, "加上德国站"]);
  again.dispatchEvent(new p.window.KeyboardEvent("keydown", { key: "Enter" }));
  await settle();
  expect(p.asked.filter((one) => one.startsWith("send"))).toEqual(["send a-subagent-1.md **@helper** 加上德国站"]);
  expect([p.document.querySelector(".cx-box"), p.document.querySelector(".hc-note")?.textContent, focused(p), p.document.getElementById("said")?.textContent]).toEqual([null, "已交给 cx", "tell", ""]);
  await new Promise((done) => setTimeout(done, 80));
  expect(p.document.getElementById("said")?.textContent).toBe("已交给 cx");
  // It stays while the helper works, and goes as its work ends, here or by cx's stop.
  await p.change(card("a-subagent-1.md", { name: "竞品对比", state: "working", files: ["a.csv", "b.csv"] }));
  expect(p.document.querySelector(".hc-head ~ .hc-note")?.textContent).toBe("已交给 cx");
  await p.change(card("a-subagent-1.md", { name: "竞品对比", state: "done", ended: T0 + 1000, files: ["a.csv", "b.csv"] }));
  expect(p.document.querySelector(".hc-head ~ .hc-note")).toBeNull();
  tell().click();
  expect([p.document.querySelector(".hc-head ~ .hc-note"), (p.document.querySelector(".hc-helper .cx-box textarea") as unknown as Field).value]).toEqual([null, ""]);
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
  await settle();
  await p.change(card("a-subagent-1.md", { state: "paused", steps: STEPS, files: ["reports/a.md"] }));
  (p.document.querySelector('[data-act="resume"]') as unknown as Press).click();
  expect(stepsOn(p.document, "a-subagent-1.md")[1]![0]).toBe("now");
  (p.document.querySelector('[data-act="stop"]') as unknown as Press).click();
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
  const field = p.document.querySelector(".hc-helper .cx-box textarea") as unknown as Field;
  field.value = "加上德国站";
  field.dispatchEvent(new p.window.KeyboardEvent("keydown", { key: "Enter" }));
  await settle();
  await new Promise((done) => setTimeout(done, 80));
  expect(p.asked.filter((one) => one.startsWith("send"))).toEqual(["send a-subagent-1.md **@helper** 加上德国站"]);
  expect([p.document.querySelector(".cx-box"), p.document.querySelector(".hc-head ~ .hc-note"), focused(p), p.document.getElementById("said")?.textContent]).toEqual([null, null, "tell", ""]);
});

it("names its box's control for where the words go, 交给 cx or Send to cx, in the board's language", async () => {
  for (const [locale, name] of [["zh", "交给 cx"], ["en", "Send to cx"]] as const) {
    const p = page([card("a-subagent-1.md", { name: "竞品对比", state: "working" })], locale);
    await settle();
    (p.document.querySelector('[data-act="tell"]') as unknown as Press).click();
    const control = p.document.querySelector(".hc-helper .cx-box button");
    expect([control?.getAttribute("aria-label"), control?.getAttribute("title")]).toEqual([name, name]);
  }
});

it("keeps the words typed in a card's box when the board's language changes, the box the same and its control named in the new language, and brings back no sent words", async () => {
  const p = page([card("a-subagent-1.md", { name: "竞品对比", state: "working" })]);
  await settle();
  const tell = () => p.document.querySelector('[data-act="tell"]') as unknown as Press;
  const open = () => { const box = p.document.querySelector(".hc-helper .cx-box"); if (box === null) { tell().click(); return p.document.querySelector(".hc-helper .cx-box")!; } return box; };
  const seen = (box: NonNullable<ReturnType<Window["document"]["querySelector"]>>) => [box.querySelector("textarea")?.getAttribute("placeholder"), box.querySelector("button")?.getAttribute("aria-label"), (box.querySelector("textarea") as unknown as Field).value];
  const first = open();
  (first.querySelector("textarea") as unknown as Field).value = "加上德国站";
  p.document.documentElement.dataset["locale"] = "en";
  await p.hear("context");
  const after = open();
  expect([after === first, seen(after)]).toEqual([true, ["", "Send to cx", "加上德国站"]]);
  after.querySelector("textarea")!.dispatchEvent(new p.window.KeyboardEvent("keydown", { key: "Enter" }));
  await settle();
  expect(p.asked.filter((one) => one.startsWith("send"))).toEqual(["send a-subagent-1.md **@helper** 加上德国站"]);
  p.document.documentElement.dataset["locale"] = "zh";
  await p.hear("context");
  expect(seen(open())).toEqual(["", "交给 cx", ""]);
});

// Who shares the board, as the platform tells a page (`cxBoard.context`): an organisation of three.
const PEOPLE = [{ person: "acct-ada", name: "Ada Lovelace", letter: "A" }, { person: "acct-wang", name: "王伟", letter: "王" }, { person: "acct-li", name: "李娜", letter: "李" }];

it("marks on the organisation's board whose cx started each helper, by their letter and name before how it stands, and on one's own board no one", async () => {
  const files = [
    card("a-subagent-1.md", { agent: "a", name: "竞品对比", startedBy: "acct-wang", at: T0 }),
    card("b-subagent-2.md", { agent: "b", name: "Buy Box", startedBy: "acct-ada", at: T0 + 1 }),
    card("c-subagent-3.md", { agent: "c", name: "Before 0.13", at: T0 + 2 }),
    card("d-subagent-4.md", { agent: "d", name: "One who left", startedBy: "acct-gone", at: T0 + 3 }),
  ];
  const marks = (document: Window["document"]) => [...document.querySelectorAll(".hc-helper")].map((one) => { const mark = one.querySelector(".hc-now > .hc-who"); return mark === null ? null : [mark.textContent, mark.getAttribute("title"), mark.getAttribute("aria-label")]; });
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

for (const what of ["pause", "stop", "remove"] as const) {
  it(`a job's ${what} the board does not take puts the job back at once as it stood, with main's line under it, though the board cannot be read after it`, async () => {
    const p = page([card("a-subagent-1.md", { name: "A", state: what === "remove" ? "done" : "working", ...(what === "remove" ? { ended: T0 + 60_000, took: 60 } : {}) })]);
    await settle();
    if (what === "remove") { (p.document.querySelector('[data-act="jobs"]') as unknown as Press).click(); await settle(); (p.document.querySelector('[data-act="open"]') as unknown as Press).click(); await settle(); }
    p.refuse.write = true;
    p.refuse.list = true;
    press(p, `[data-act="${what}"]`);
    await settle();
    await new Promise((done) => setTimeout(done, 80));
    // Under the head on the card, in the opened stretch where it was pressed there.
    const job = p.document.getElementById("a-subagent-1.md"), on = () => (what === "remove" ? p.document.querySelector(".hc-all") : p.document.querySelector(".hc-helper"));
    // The keyboard is back on the key where it was pressed.
    expect([job?.getAttribute("data-state"), bad(on()), p.document.getElementById("said")?.textContent, pressIn(p, "a-subagent-1.md"), focused(p)])
      .toEqual([what === "remove" ? "done" : "working", ["没有成功，请重试。", "alert"], "", undefined, what]);
    // A whole read leaves it there to be read.
    p.refuse.list = false;
    await p.hear("files");
    expect(bad(on())?.[0]).toBe("没有成功，请重试。");
    // A read that finds the job's card changed takes it away.
    await p.change(card("a-subagent-1.md", { name: "A", state: "done", ended: T0 + 90_000, took: 90 }));
    expect(bad(on())).toBeNull();
  });
}

it("a job's pause the board refuses leaves the keyboard where the seller took it while the write was out", async () => {
  const p = page([card("a-subagent-1.md", { name: "A", state: "working" })]);
  await settle();
  let open = () => {};
  p.refuse.writeGate = new Promise<void>((done) => { open = done; });
  p.refuse.write = true;
  p.refuse.list = true;
  press(p, '[data-act="pause"]');
  await settle();
  (p.document.querySelector('[data-act="tell"]') as unknown as { focus(): void }).focus();
  open();
  await settle();
  await new Promise((done) => setTimeout(done, 80));
  expect([bad(p.document.querySelector(".hc-helper"))?.[0], focused(p)]).toEqual(["没有成功，请重试。", "tell"]);
});

it("a job's press after one that did not go through takes the line away at the press", async () => {
  const p = page([card("a-subagent-1.md", { name: "A", state: "working" })]);
  await settle();
  p.refuse.write = true;
  p.refuse.list = true;
  (p.document.querySelector('[data-act="pause"]') as unknown as Press).click();
  await settle();
  expect(bad(p.document.querySelector(".hc-helper"))).toEqual(["没有成功，请重试。", "alert"]);
  p.refuse.write = false;
  (p.document.querySelector('[data-act="pause"]') as unknown as Press).click();
  expect(bad(p.document.querySelector(".hc-helper"))).toBeNull();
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

const add = (p: ReturnType<typeof page>) => p.document.getElementById("add-helper")!;
const typed = (p: ReturnType<typeof page>, name: string, rules = "") => {
  const [to, box] = ["new-name", "new-rules"].map((act) => add(p).querySelector(`[data-act="${act}"]`) as unknown as Field);
  to!.value = name; box!.value = rules;
  to!.dispatchEvent(new p.window.Event("input", { bubbles: true }));
};

it("adds a helper from its last line: a file no helper has the name of, the next face, and with words in 指令 the press that starts it on them", async () => {
  const p = page([card("a-subagent-1.md", { agent: "buy-box", face: 6 })], "zh", true, {}, Object.fromEntries([helperFile("buy-box", "守护", 4, T0), helperFile("helper-1", "竞品", 2, T0 + 1)]));
  await settle();
  // It stands after the last card, and opens where it stands with the keyboard in the name.
  expect([...p.document.querySelectorAll(".hc-list > li")].at(-1)?.id).toBe("add-helper");
  press(p, '[data-act="open-add"]');
  expect([focused(p), add(p).querySelector(".hc-face")?.getAttribute("data-face"), (add(p).querySelector('[data-act="add"]') as unknown as { disabled: boolean }).disabled]).toEqual(["new-name", helperFaceOf(7), true]);
  typed(p, "  评论 ", " 每天看差评。\n只列新的。 \n");
  press(p, '[data-act="add"]');
  await settle();
  const added = (title: string) => [...p.store].map(([file, one]) => [file, one.text] as const).find(([, text]) => text.includes(`title: "${title}"`))!;
  const [file, text] = added("评论"), name = /^agent-(helper-[a-z0-9]+)\.md$/.exec(file)![1]!;
  expect(p.asked).toContain(`write ${file} at 0`);
  expect(text.replace(name, "NAME")).toMatch(/^---\nkind: "agent"\nagent: "NAME"\ntitle: "评论"\nface: 7\nsince: "[^"]+"\nby: "seller"\npress: "start"\n---\n每天看差评。\n只列新的。\n$/);
  expect([helperCards(p.document).at(-1), p.document.activeElement?.closest(".hc-helper")?.id, await said(p)]).toEqual([["评论", null, [], null], `helper-${name}`, "已添加帮手"]);
  // With nothing typed in 指令 there is no press, and nothing starts.
  press(p, '[data-act="open-add"]');
  typed(p, "广告");
  key(p, add(p).querySelector('[data-act="new-rules"]') as never, "Enter", { ctrlKey: true });
  await settle();
  expect(added("广告")[1]).toMatch(/face: 8\nsince: "[^"]+"\nby: "seller"\n---\n$/);
});

it("gives a new helper a name no helper before it had, so a deleted one's task on the organization's board reaches nobody", async () => {
  const p = page([]);
  await settle();
  const adds = async (title: string): Promise<string> => {
    const before = new Set(p.store.keys());
    press(p, '[data-act="open-add"]');
    typed(p, title);
    press(p, '[data-act="add"]');
    await settle();
    return [...p.store.keys()].find((file) => !before.has(file))!;
  };
  const first = await adds("竞品");
  // Its task was moved to the organization's board and keeps the prompt that names it; then it is deleted, and another is added.
  const prompt = `helper: ${/^agent-(.+)\.md$/.exec(first)![1]}\nCheck.`;
  p.store.delete(first);
  await p.hear("files");
  const second = await adds("评论");
  expect(p.store.get(second)!.text).toContain('title: "评论"');
  expect(second).not.toBe(`agent-${namedHelper(prompt)!.agent}.md`);
});

it("gives a new helper the same face the package gives one cx makes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cx-faces-")), tab = join(dir, TAB);
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  for (const [cards, files] of [[[], []], [[0, 5], [2]], [[1], [7, 3]]] as const) {
    rmSync(tab, { recursive: true, force: true });
    mkdirSync(tab, { recursive: true });
    const drawn = cards.map((face, n) => card(`c${n}-subagent-${n}.md`, { agent: `c${n}`, face, state: "done", ended: T0 }));
    const own = files.map((face, n) => helperFile(`f${n}`, `f${n}`, face, T0));
    for (const one of drawn) writeFileSync(join(tab, one.file), cardText(one));
    for (const [file, text] of own) writeFileSync(join(tab, file), text);
    newHelper(dir, "made", undefined);
    const p = page([...drawn], "zh", true, {}, Object.fromEntries(own));
    await settle();
    press(p, '[data-act="open-add"]');
    expect(add(p).querySelector(".hc-face")?.getAttribute("data-face")).toBe(helperFaceOf(faceOf(readFileSync(join(tab, "agent-made.md"), "utf8"))!));
  }
});

it("adds nothing while a word is being composed, puts the card away on Escape, keeps the words where the write is refused, and offers no line on the organisation's board", async () => {
  const p = page([]);
  await settle();
  press(p, '[data-act="open-add"]');
  const name = add(p).querySelector('[data-act="new-name"]') as never;
  key(p, name, "Escape", { isComposing: true });
  key(p, name, "Escape", { keyCode: 229 });
  expect(add(p).querySelector('[data-act="new-name"]')).not.toBeNull();
  key(p, name, "Enter", { keyCode: 229 });
  expect(focused(p)).toBe("new-name");
  key(p, name, "Enter");
  expect(focused(p)).toBe("new-rules");
  typed(p, "竞品", "看价格");
  p.refuse.write = true;
  press(p, '[data-act="add"]');
  await settle();
  expect([bad(add(p)), focused(p), (add(p).querySelector('[data-act="new-rules"]') as unknown as Field).value]).toEqual([["没有成功，请重试。", "alert"], "add", "看价格"]);
  key(p, name, "Escape");
  expect([focused(p), p.document.querySelector(".hc-add input"), bad(add(p))]).toEqual(["open-add", null, null]);
  const shared = page([], "zh", true, { board: "organization", people: PEOPLE });
  await settle();
  expect([shared.document.getElementById("add-helper"), shared.document.querySelector(".board-empty")?.textContent]).toEqual([null, "cx 会在需要时添加帮手。"]);
});

it("deletes a helper from ⋮ after a question that names what goes with it, by the package's own command, the keyboard on the next card", async () => {
  const p = page([card("a-subagent-1.md", { agent: "a", state: "done", ended: T0, files: ["x.md"] })], "zh", true, {}, Object.fromEntries([helperFile("a", "竞品", 0, T0, ["只看新的"]), helperFile("b", "评论", 1, T0 + 1)]));
  await settle();
  press(p, '#helper-a [data-act="options"]');
  expect([focused(p), at(p, '#helper-a [data-act="options"]').getAttribute("aria-expanded")]).toEqual(["remove-helper", "true"]);
  key(p, p.document.activeElement as never, "Escape");
  expect([p.document.querySelector(".hc-menu"), focused(p)]).toEqual([null, "options"]);
  press(p, '#helper-a [data-act="options"]');
  press(p, '[data-act="remove-helper"]');
  expect([p.document.querySelector(".hc-ask p")?.textContent, focused(p)]).toEqual(["删除“竞品”？其指令、对话和工作记录会一并删除，文件会保留。此操作无法撤销。", "keep"]);
  key(p, p.document.querySelector(".hc-ask") as never, "Escape");
  expect([p.document.querySelector(".hc-ask"), focused(p), p.called]).toEqual([null, "options", []]);
  let answer!: () => void;
  p.refuse.gate = new Promise((done) => { answer = done; });
  press(p, '#helper-a [data-act="options"]');
  press(p, '[data-act="remove-helper"]');
  press(p, '[data-act="remove-yes"]');
  // While pi has it ⋮ says what it waits for, and no longer that it opens a menu.
  const waits = at(p, '#helper-a [data-act="options"]');
  expect([p.called, waits.getAttribute("aria-label"), waits.getAttribute("aria-busy"), waits.getAttribute("aria-haspopup")]).toEqual([["cx-subagents remove a"], "正在删除“竞品”…", "true", null]);
  waits.click();
  expect(p.document.querySelector(".hc-menu")).toBeNull();
  answer();
  await settle();
  expect([helperCards(p.document).map(([name]) => name), p.document.activeElement?.closest(".hc-helper")?.id, await said(p)]).toEqual([["评论"], "helper-b", "已删除帮手"]);
  // Refused, it stays, with main's line.
  p.refuse.command = "refused";
  press(p, '#helper-b [data-act="options"]');
  press(p, '[data-act="remove-helper"]');
  press(p, '[data-act="remove-yes"]');
  await settle();
  expect(bad(p.document.querySelector("#helper-b"))).toEqual(["没有成功，请重试。", "alert"]);
});

it("offers no ⋮ on a helper a plugin brings, since it goes with its plugin", async () => {
  const [file, text] = helperFile("buy-box", "守护", 0, T0);
  const p = page([], "zh", true, {}, { [file]: text.replace('agent: "buy-box"\n', 'agent: "buy-box"\nplugin: "cx-guard"\n') });
  await settle();
  expect(acts(p.document, "buy-box")).toEqual(["tell"]);
});

it("folds 指令 past three to two and one press, opens the rest in place and folds them again, the keyboard on what each press leads to", async () => {
  const p = page([], "zh", true, {}, Object.fromEntries([helperFile("a", "竞品", 0, T0, ["一", "二", "三"]), helperFile("b", "评论", 1, T0 + 1, ["一", "二", "三", "四"])]));
  await settle();
  const rules = (agent: string) => [...p.document.querySelectorAll(`#helper-${agent} .hc-rule`)].map((one) => one.textContent), rest = () => p.document.querySelector('#helper-b [data-act="rest"]')?.textContent;
  expect([rules("a"), rules("b"), rest()]).toEqual([["一", "二", "三"], ["一", "二"], "查看其余 2 项"]);
  press(p, '[data-act="rest"]');
  expect([rules("b"), rest(), p.document.activeElement?.textContent]).toEqual([["一", "二", "三", "四"], "收起", "三"]);
  press(p, '[data-act="rest"]');
  expect([rules("b"), rest(), focused(p)]).toEqual([["一", "二"], "查看其余 2 项", "rest"]);
  // One quote key for the whole, naming the helper's own file.
  press(p, '#helper-b [data-act="quote"]');
  expect(p.quoted).toEqual([{ text: "一\n二\n三\n四", card: "agent-b.md", title: "评论" }]);
});

it("stands the cards in one, two or three columns by the board's width, across in the order they came", async () => {
  const p = page([], "zh", true, {}, Object.fromEntries(["a", "b", "c", "d"].map((name, n) => helperFile(name, name, n, T0 + n))), 695);
  await settle();
  const columns = () => [...p.document.querySelectorAll(".hc-columns > .hc-list")].map((list) => [...list.children].map((one) => one.querySelector(".hc-name")?.textContent ?? one.id).join(" "));
  expect(columns()).toEqual(["a b c d add-helper"]);
  p.widen(696);
  expect(columns()).toEqual(["a c add-helper", "b d"]);
  p.widen(1040);
  expect(columns()).toEqual(["a d", "b add-helper", "c"]);
});

it("opens cx's card at a helper's face and keeps what is chosen as two lines of its file, none where it goes with cx", async () => {
  const facts: Record<string, unknown>[] = [];
  let shut: (chosen?: Record<string, unknown>) => void = () => {};
  const modelCard = (given: Record<string, unknown>) => { facts.push(given); return new Promise((done) => { shut = done; }); };
  const p = page([card("a-subagent-1.md", { agent: "buy-box" })], "en", true, { modelCard }, Object.fromEntries([helperFile("buy-box", "Guard", 0, T0, ["List only what changed."])]));
  await settle();
  const face = '#helper-buy-box [data-act="face"]', file = () => p.store.get("agent-buy-box.md")!.text, before = file();
  expect([at(p, face).getAttribute("aria-label"), at(p, face).getAttribute("aria-expanded")]).toEqual(["Guard: Model and thinking level", "false"]);
  press(p, face);
  expect(at(p, face).getAttribute("aria-expanded")).toBe("true");
  expect(facts[0]).toMatchObject({ name: "Guard", line: "Working on it", figure: "analysing" });
  expect(facts[0]).not.toHaveProperty("model");
  shut({ model: "balance/qwen/qwen-4", thinking: "high" });
  await settle();
  expect(file()).toBe(before.replace("\n---\n", '\nmodel: "balance/qwen/qwen-4"\nthinking: "high"\n---\n'));
  expect([at(p, face).getAttribute("aria-expanded"), p.document.activeElement?.getAttribute("data-act")]).toEqual(["false", "face"]);
  // What stands chosen is handed on; put away unchanged, nothing is written; the same as cx again, both lines go.
  press(p, face);
  expect(facts[1]).toMatchObject({ model: "balance/qwen/qwen-4", thinking: "high" });
  const writes = p.asked.filter((one) => one.startsWith("write")).length;
  shut();
  await settle();
  expect(p.asked.filter((one) => one.startsWith("write"))).toHaveLength(writes);
  press(p, face);
  shut({});
  await settle();
  expect(file()).toBe(before);
  // A write refused leaves the file and says so on the card.
  p.refuse.write = true;
  press(p, face);
  shut({ thinking: "low" });
  await settle();
  expect([file(), p.document.querySelector("#helper-buy-box .tk-bad") !== null]).toEqual([before, true]);
});

it("writes what was chosen at the new helper's face into its file, and takes no press at a face where the board lends no card or is the organization's", async () => {
  const p = page([], "zh", true, { modelCard: async () => ({ model: "google/gemini-3.6-pro" }) });
  await settle();
  press(p, '[data-act="open-add"]');
  press(p, '#add-helper [data-act="face"]');
  await settle();
  typed(p, "评论");
  press(p, '[data-act="add"]');
  await settle();
  expect([...p.store.values()].map((one) => one.text).join("")).toMatch(/by: "seller"\nmodel: "google\/gemini-3.6-pro"\n---\n$/);
  const files = Object.fromEntries([helperFile("buy-box", "守护", 0, T0)]);
  for (const who of [{}, { modelCard: async () => ({}), board: "organization" }]) {
    const other = page([card("a-subagent-1.md", { agent: "buy-box" })], "zh", true, who, files);
    await settle();
    expect([other.document.querySelector("#helper-buy-box .hc-face") !== null, other.document.querySelector('[data-act="face"]')]).toEqual([true, null]);
  }
});
