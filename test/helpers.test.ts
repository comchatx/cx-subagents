import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, expect, it } from "vitest";
import { alive, helperDir, helperKey, pieces, readStatus, rootOf, runDir, runs, writeStatus } from "../extensions/helper-line.js";
import helpersDefault, { END, endWords, helpers, WIDGET, widgetLine } from "../extensions/helpers.js";
import { ownerOf, QUESTION } from "../extensions/helper-runs.js";
import { standing, start, tidy } from "../extensions/helper-ops.js";
import { SCHEDULE_READER } from "../extensions/board-cards.js";
import { removeHelper } from "../extensions/remove-helper.js";
import { DUE, DUE_STATE, notStarted, RUN, RUN_STATE, type RunState } from "../extensions/one-job.js";

const ROOT = resolve(import.meta.dirname, "..");
/** The models that can be asked: a provider with its own, and one that sells other makers'. */
const OFFERED = ["google/gemini-3.6-flash", "google/gemini-3.6-pro", "balance/deepseek/deepseek-v5", "balance/qwen/qwen-4"];
const FAKE = resolve(import.meta.dirname, "fixtures", "fake-pi.mjs");
const KEYS = ["FAKE_PI_SCRIPT", "FAKE_PI_LOG", "PI_CODING_AGENT_DIR", "CX_PERSON_FACTS", "PI_SUBAGENT_CHILD"] as const;
const kept = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
const ends: (() => void)[] = [];
let cwd = "";

beforeEach(() => {
  cwd = realpathSync(mkdtempSync(join(tmpdir(), "cx-helpers-")));
  mkdirSync(join(cwd, "agent"), { recursive: true });
  mkdirSync(join(cwd, "board", "acct_1"), { recursive: true });
  mkdirSync(join(cwd, ".pi", "agents"), { recursive: true });
  for (const name of ["helper", "lister"]) writeFileSync(join(cwd, ".pi", "agents", `${name}.md`), `---\nname: ${name}\ndescription: Does one part\n---\nDo the task.\n`);
  process.env["PI_CODING_AGENT_DIR"] = join(cwd, "agent");
  delete process.env["CX_PERSON_FACTS"];
  delete process.env["PI_SUBAGENT_CHILD"];
});
afterEach(async () => {
  for (const end of ends.splice(0)) end();
  const runs = join(rootOf(cwd), "runs");
  // A runner at work names itself in its run's status; one just started for the next job, in its helper's claim.
  const claims = join(rootOf(cwd), "at-work");
  const pids = [
    ...(existsSync(runs) ? readdirSync(runs) : []).map((run) => readStatus(runDir(rootOf(cwd), run))?.pid),
    ...(existsSync(claims) ? readdirSync(claims) : []).map((agent) => { try { return Number(readFileSync(join(claims, agent, "pid"), "utf8").split(" ")[0]); } catch { return undefined; } }),
  ];
  for (const pid of pids) if (typeof pid === "number" && pid > 0) try { process.kill(-pid, "SIGKILL"); } catch { /* gone */ }
  for (const key of KEYS) { if (kept[key] === undefined) delete process.env[key]; else process.env[key] = kept[key]; }
  await new Promise((done) => setTimeout(done, 50));
  rmSync(cwd, { recursive: true, force: true });
});

type Tool = { name: string; promptGuidelines: string[]; execute: (id: string, params: Record<string, unknown>, signal: undefined, update: undefined, ctx: unknown) => Promise<{ content: { text: string }[]; details: Record<string, unknown> }> };
type Sent = { readonly customType: string; readonly content: string; readonly display: boolean; readonly details?: Record<string, unknown>; readonly as: string | undefined; readonly wakes: boolean | undefined };

/** cx's pi with this package's helpers on it: its tools, what it sent cx, the steward's widget, its bus. */
function cx() {
  const tools = new Map<string, Tool>();
  const handlers = new Map<string, ((event: unknown, ctx: unknown) => void)[]>();
  const sent: Sent[] = [];
  const widget: (string[] | undefined)[] = [];
  const bus = new EventEmitter();
  const commands: string[] = [];
  /** cx's conversation as pi holds it, for the seller's last message. */
  const branch: unknown[] = [];
  const says = (text: string): void => { branch.push({ type: "message", message: { role: "user", content: [{ type: "text", text }] } }); };
  /** `reading`: the conversation holds each message as it is sent; else it waits in pi's line. */
  const line = { reading: true };
  const pi = {
    registerTool: (tool: Tool) => tools.set(tool.name, tool),
    registerCommand: () => undefined,
    on: (name: string, handler: (event: unknown, ctx: unknown) => void) => handlers.set(name, [...(handlers.get(name) ?? []), handler]),
    sendMessage: (message: Omit<Sent, "as" | "wakes">, how?: { deliverAs?: string; triggerTurn?: boolean }) => {
      sent.push({ ...message, as: how?.deliverAs, wakes: how?.triggerTurn });
      // pi 1.11.0 names a message to its extensions only where it goes into a turn, not one that starts none.
      if (line.reading && how?.triggerTurn !== false) fire("message_end", { message: { role: "custom", ...message } });
    },
    sendUserMessage: (words: string, how?: { expandPromptTemplates?: boolean }) => { if (how?.expandPromptTemplates === true) commands.push(words); },
    getThinkingLevel: () => "low",
    events: { on: (channel: string, handler: (data: unknown) => void) => { bus.on(channel, handler); return () => bus.off(channel, handler); }, emit: (channel: string, data: unknown) => bus.emit(channel, data) },
  } as unknown as ExtensionAPI;
  const ctx = { cwd, ui: { setWidget: (key: string, lines: string[] | undefined) => { if (key === WIDGET) widget.push(lines); } }, model: { provider: "google", id: "gemini-3.6-flash" }, modelRegistry: { getAvailable: () => OFFERED.map((one) => ({ provider: one.split("/")[0], id: one.slice(one.indexOf("/") + 1) })) }, sessionManager: { getSessionFile: () => join(cwd, "cx.jsonl"), getBranch: () => branch } };
  helpers(pi, { cli: FAKE });
  const fire = (name: string, event: Record<string, unknown> = {}) => { for (const handler of handlers.get(name) ?? []) handler({ type: name, ...event }, ctx); };
  fire("session_start");
  ends.push(() => fire("session_shutdown"));
  const leave = async (reason: string): Promise<void> => { for (const handler of handlers.get("session_shutdown") ?? []) await handler({ type: "session_shutdown", reason }, ctx); };
  const call = async (name: string, params: Record<string, unknown>) => (await tools.get(name)!.execute("c1", params, undefined, undefined, ctx));
  return { pi, says, commands, tools, sent, widget, bus, call, ctx, line, fire, leave };
}

async function until<T>(read: () => T, test: (value: T) => boolean, boundMs = 15_000): Promise<T> {
  const end = Date.now() + boundMs;
  for (;;) {
    const value = read();
    if (test(value)) return value;
    if (Date.now() > end) throw new Error(`not so within ${boundMs} ms: ${JSON.stringify(value)}`);
    await new Promise((done) => setTimeout(done, 25));
  }
}
const status = (run: string) => readStatus(runDir(rootOf(cwd), run)) ?? {};
const ended = (run: string) => until(() => status(run), (one) => one["endedAt"] !== undefined && !alive(one["pid"]));

it("gives cx the five tools, and nothing inside a helper's own pi", () => {
  expect([...cx().tools.keys()].sort()).toEqual(["helper_message", "helper_pause", "helper_start", "helper_status", "helper_stop"]);
  process.env["PI_SUBAGENT_CHILD"] = "1";
  const seen: string[] = [];
  helpersDefault({ registerTool: (tool: Tool) => seen.push(tool.name), on: (name: string) => seen.push(name), events: { on: (name: string) => seen.push(name) } } as unknown as ExtensionAPI);
  expect(seen).toEqual([]);
});

it("starts pi in the requested folder, keeps the result with cx and refuses to hand work across folders", async () => {
  const one = cx(), log = join(cwd, "calls"), work = join(cwd, "work here");
  mkdirSync(work);
  process.env["FAKE_PI_LOG"] = log;
  process.env["FAKE_PI_SCRIPT"] = JSON.stringify([{ tools: [{ id: "t1", name: "bash", ms: 500 }], say: "ready" }]);
  const startIn = (folder: string) => one.call("helper_start", { agent: "helper", task: "Write", cwd: folder });
  const run = String((await startIn("work here")).details["run"]);
  const other = await startIn(cwd);
  await ended(run);
  expect(JSON.parse(readFileSync(log, "utf8").split("\n")[0]!)).toMatchObject({ cwd: work, run: runDir(rootOf(cwd), run) });
  expect(other.details).toMatchObject({ refused: true });
  const after = await startIn(cwd);
  expect(after.details).toMatchObject({ refused: true });
  expect(after.content[0]!.text).toContain(work);
  expect(runs(rootOf(cwd))).toEqual([run]);
  expect(readFileSync(join(runDir(rootOf(cwd), run), "result.md"), "utf8")).toBe("ready\n");
  expect(readdirSync(work)).toEqual([]);
});

it("refuses a missing working folder without creating it or a run", async () => {
  const answer = await cx().call("helper_start", { agent: "helper", task: "Write", cwd: "missing" });
  expect(answer.details).toMatchObject({ refused: true });
  expect(answer.content[0]!.text).toContain("missing");
  expect(existsSync(join(cwd, "missing"))).toBe(false);
  expect(runs(rootOf(cwd))).toEqual([]);
});

it("starts a helper on cx's model, tells cx its end once with what it returned, and counts it for the steward while it works", async () => {
  process.env["FAKE_PI_SCRIPT"] = JSON.stringify([{ tools: [{ id: "t1", name: "bash", ms: 1_500 }], say: "B0A and B0C have thin titles." }]);
  const one = cx();
  const answer = await one.call("helper_start", { agent: "helper", task: "Titles\nCheck the US titles." });
  const run = String(answer.details["run"]);
  expect(answer.content[0]!.text).toBe("helper has started, 正在处理. Its end wakes you.");
  // Counted at work from its start.
  await until(() => one.widget.at(-1), (lines) => lines !== undefined);
  expect(one.widget.filter((lines) => lines !== undefined)).toEqual(one.widget.filter((lines) => lines !== undefined).map(() => widgetLine(["running"])));
  await ended(run);
  const told = await until(() => one.sent.filter((sent) => sent.customType === END), (list) => list.length === 1);
  expect(told[0]).toMatchObject({ display: true, as: "steer", details: { run, state: "done" } });
  expect(told[0]!.content).toBe(`helper ended: 已完成.\nWhat it returned:\nB0A and B0C have thin titles.`);
  await until(() => one.widget.at(-1), (lines) => lines === undefined);
  expect(status(run)).toMatchObject({ owner: "acct_1" });
  // The run's job carries cx's model and thinking level.
  const job = JSON.parse(readFileSync(join(runDir(rootOf(cwd), run), "job.json"), "utf8")) as { args: string[] };
  expect(job.args.slice(0, 4)).toEqual(["--model", "google/gemini-3.6-flash", "--thinking", "low"]);
  // Another session of cx's on the same computer, or the next one, does not tell it again.
  const two = cx();
  await new Promise((done) => setTimeout(done, 1_200));
  expect([one.sent.filter((sent) => sent.customType === END).length, two.sent.length]).toEqual([1, 0]);
}, 30_000);

it("tells cx each question once, and hands cx's answer back", async () => {
  process.env["FAKE_PI_SCRIPT"] = JSON.stringify([{ tools: [{ id: "t1", name: "bash", ms: 3_000 }], say: "done" }]);
  const one = cx();
  const run = String((await one.call("helper_start", { agent: "helper", task: "Rivals\nCompare." })).details["run"]);
  const dir = runDir(rootOf(cwd), run);
  await until(() => status(run)["state"], (state) => state === "working");
  mkdirSync(join(dir, "asks"), { recursive: true });
  writeFileSync(join(dir, "asks", "1.json"), JSON.stringify({ message: "With shipping?", at: Date.now() }));
  const asked = await until(() => one.sent.filter((sent) => sent.customType === QUESTION), (list) => list.length === 1);
  expect(asked[0]).toMatchObject({ display: false, details: { run } });
  expect(asked[0]!.content).toBe("helper asks you, and is 等待 cx 回答:\nWith shipping?\nAnswer with helper_message.");
  expect((await one.call("helper_status", { agent: "helper" })).content[0]!.text).toBe(`helper: 等待 cx 回答.\nIts question: With shipping?`);
  expect((await one.call("helper_message", { agent: "helper", message: "Yes." })).content[0]!.text).toBe("Your answer reached helper, which goes on.");
  await ended(run);
  await new Promise((done) => setTimeout(done, 1_200));
  expect(one.sent.filter((sent) => sent.customType === QUESTION)).toHaveLength(1);
}, 30_000);

it("lists the helpers, each with what it is doing and what it did last, makes one of a name no helper has, and says what a press on a run that ended did not do", async () => {
  process.env["FAKE_PI_SCRIPT"] = JSON.stringify([{ tools: [{ id: "t1", name: "bash", ms: 1_500 }], say: "one" }, { say: "two" }]);
  const one = cx();
  expect((await one.call("helper_status", {})).content[0]!.text).toBe("- helper: no work yet\n- lister: no work yet");
  const first = String((await one.call("helper_start", { agent: "helper", task: "First\nOne." })).details["run"]);
  const second = await one.call("helper_start", { agent: "helper", task: "Second\nTwo." });
  expect(second.content[0]!.text).toBe("helper is at work and reads this after its current step. Its end wakes you.");
  expect(second.details).toEqual({ run: first });
  const listed = (await one.call("helper_status", {})).content[0]!.text;
  expect(listed.split("\n")).toEqual([`- helper: 正在处理 · “First”, “Second”; 0 done`, "- lister: no work yet"]);
  await ended(first);
  expect((await one.call("helper_status", {})).content[0]!.text).toMatch(/^- helper: 已完成 · “First”, “Second”, \d{4}-\d\d-\d\dT\d\d:\d\dZ; 2 done$/m);
  // One stopped before it began, as 0.21.0 leaves it, is not what cx means by the helper's name.
  const left = runDir(rootOf(cwd), "20991231-000000-left00");
  mkdirSync(left, { recursive: true });
  writeFileSync(join(left, "job.json"), JSON.stringify({ run: "20991231-000000-left00", agent: "helper", prompt: "Left.", task: "Left." }));
  writeStatus(left, { run: "20991231-000000-left00", agent: "helper", owner: "acct_1", state: "stopped", askedAt: 1, endedAt: 2 });
  expect((await one.call("helper_pause", { agent: "helper" })).content[0]!.text).toBe(`helper is 已完成, so nothing was paused.`);
  expect((await one.call("helper_stop", { agent: "nothing" })).content[0]!.text).toBe("nothing is not known, so nothing was stopped.");
  const made = await one.call("helper_start", { agent: "de-ads", title: "德国站广告", task: "Bids\nRaise them." });
  expect(made.content[0]!.text).toMatch(/^de-ads has started, 正在处理\. It is a new helper\./);
  expect(readFileSync(join(cwd, "board", "acct_1", "helpers", "agent-de-ads.md"), "utf8")).toMatch(/title: "德国站广告"\nface: 0\n/);
  await ended(String(made.details["run"]));
  // Told where the seller's Instructions for it are, by its own name.
  expect(readFileSync(join(helperDir(rootOf(cwd), helperKey("de-ads", "acct_1")), "agent.md"), "utf8")).toContain("under the head of `helpers/agent-de-ads.md` on their board: go by them in every piece of work");
  // Known from then on, to a session that starts later too, beside the helpers a plugin or the seller brings.
  expect(cx().tools.get("helper_start")!.promptGuidelines.at(-1)).toBe("The helpers here as this session started: 德国站广告 (its name for your tools: de-ads), helper, lister.");
  expect((await one.call("helper_start", { agent: "de ads", task: "x" })).details).toEqual({ refused: true });
  expect((await one.call("helper_start", { agent: "de-ads", task: "x", fork: true })).content[0]!.text).toContain("has a conversation already");
}, 30_000);

it("runs a job another package asks for on the bus, says its states under its key, and runs a key on its way once", async () => {
  process.env["FAKE_PI_SCRIPT"] = JSON.stringify([{ tools: [{ id: "t1", name: "bash", ms: 1_000 }], say: "checked" }]);
  const one = cx();
  const states: RunState[] = [];
  const due: unknown[] = [];
  one.bus.on(RUN_STATE, (data: RunState) => states.push(data));
  one.bus.on(DUE_STATE, (data) => due.push(data));
  const request = { version: 1, agent: "lister", task: "Check.", key: "t1", name: "Buy Box guard" } as Record<string, unknown>;
  one.bus.emit(RUN, request);
  one.bus.emit(RUN, { ...request });
  expect(request["taken"]).toBe(true);
  await until(() => states.map((one) => one.state), (list) => list.includes("done"));
  expect(states.map((one) => [one.key, one.agent, one.state])).toEqual([["t1", "lister", "running"], ["t1", "lister", "done"]]);
  expect(due).toEqual(states.map((one) => ({ ...one, by: "lister" })));
  const runs = readdirSync(join(rootOf(cwd), "runs"));
  expect(runs).toHaveLength(1);
  expect(JSON.parse(readFileSync(join(runDir(rootOf(cwd), runs[0]!), "job.json"), "utf8"))).toMatchObject({ title: "Buy Box guard" });
  // A due task goes into the stretch of a helper at work at once, and is said to run; one whose helper is paused is not started, and nothing is said of it.
  one.bus.emit(RUN, { ...request, key: "t4", task: "Long." });
  one.bus.emit(RUN, { ...request, key: "t5", task: "Beside it." });
  await until(() => states.filter((each) => each.key === "t5").map((each) => each.state), (list) => list.length === 1);
  expect(states.at(-1)).toMatchObject({ key: "t5", state: "running" });
  expect(readdirSync(join(rootOf(cwd), "runs"))).toHaveLength(2);
  await one.call("helper_pause", { agent: "lister" });
  await until(() => states.filter((each) => each.state === "paused").map((each) => each.key).sort(), (list) => list.length === 2);
  one.bus.emit(RUN, { ...request, key: "t6" });
  expect(states.filter((each) => each.key === "t6")).toEqual([]);
  expect(readdirSync(join(rootOf(cwd), "runs"))).toHaveLength(2);
  // cx-schedule's due time, for a helper its first line names; one no plugin brings is not started, and cx is told.
  const dueRequest = { version: 1, key: "t2", prompt: "helper: nobody\nCheck." } as Record<string, unknown>;
  one.bus.emit(DUE, dueRequest);
  expect(dueRequest["taken"]).toEqual({ by: "cx-subagents" });
  expect(states.at(-1)).toMatchObject({ key: "t2", agent: "nobody", state: "not-started" });
  expect(one.sent.at(-1)).toMatchObject({ customType: "cx-subagents-job", display: false, as: "followUp" });
  // A prompt no helper line opens is not this package's.
  const plain = { version: 1, key: "t3", prompt: "Check the titles." } as Record<string, unknown>;
  one.bus.emit(DUE, plain);
  expect(plain["taken"]).toBeUndefined();
}, 30_000);

it("a helper's question and its end each wake cx once, also after cx has settled", async () => {
  process.env["FAKE_PI_SCRIPT"] = JSON.stringify([{ tools: [{ id: "t1", name: "bash", ms: 4_000 }], say: "Two thin titles." }]);
  const one = cx();
  const run = String((await one.call("helper_start", { agent: "helper", task: "Titles" })).details["run"]), asks = join(runDir(rootOf(cwd), run), "asks");
  await until(() => status(run)["state"], (state) => state === "working");
  mkdirSync(asks, { recursive: true });
  writeFileSync(join(asks, "1.json"), JSON.stringify({ at: Date.now(), message: "With shipping?" }));
  await ended(run);
  await until(() => one.sent, (list) => list.length === 2);
  one.fire("agent_settled", { aborted: false });
  one.fire("agent_settled", { aborted: true });
  // Another start of cx reads the same files.
  one.fire("session_start");
  await new Promise((done) => setTimeout(done, 1_500));
  expect(one.sent.map((sent) => [sent.content.split("\n")[1], sent.wakes])).toEqual([["With shipping?", true], ["What it returned:", true]]);
}, 30_000);

it("counts a helper as waiting only while cx is at rest and has left its question unanswered", async () => {
  process.env["FAKE_PI_SCRIPT"] = JSON.stringify([{ tools: [{ id: "t1", name: "bash", ms: 60_000 }], say: "late" }]);
  const one = cx();
  const run = String((await one.call("helper_start", { agent: "helper", task: "Titles" })).details["run"]), asks = join(runDir(rootOf(cwd), run), "asks");
  const now = (state: "running" | "queued") => until(() => String(one.widget.at(-1)), (line) => line === String(widgetLine([state])));
  await until(() => status(run)["state"], (state) => state === "working");
  await now("running");
  // The question wakes cx, so no message of the seller's is needed yet.
  mkdirSync(asks, { recursive: true });
  writeFileSync(join(asks, "1.json"), JSON.stringify({ at: Date.now(), message: "With shipping?" }));
  await until(() => one.sent, (list) => list.length === 1);
  one.fire("agent_start");
  expect(String(one.widget.at(-1))).toBe(String(widgetLine(["running"])));
  // cx ends its turn without an answer, or the seller stops it.
  one.fire("agent_settled", { aborted: false });
  await now("queued");
  one.fire("agent_start");
  await now("running");
  one.fire("agent_settled", { aborted: true });
  await now("queued");
  writeFileSync(join(asks, "1.answer.json"), JSON.stringify({ text: "Yes", at: Date.now() }));
  await now("running");
}, 30_000);

it("keeps a helper counted at work where its question, not read before the turn ended, starts cx's next turn", async () => {
  process.env["FAKE_PI_SCRIPT"] = JSON.stringify([{ tools: [{ id: "t1", name: "bash", ms: 60_000 }], say: "late" }]);
  const one = cx();
  one.line.reading = false;
  const run = String((await one.call("helper_start", { agent: "helper", task: "Titles" })).details["run"]), asks = join(runDir(rootOf(cwd), run), "asks");
  await until(() => one.widget.at(-1), (lines) => lines !== undefined);
  await until(() => status(run)["state"], (state) => state === "working");
  mkdirSync(asks, { recursive: true });
  writeFileSync(join(asks, "1.json"), JSON.stringify({ at: Date.now(), message: "With shipping?" }));
  await until(() => one.sent, (list) => list.length === 1);
  one.fire("agent_settled", { aborted: false });
  expect(one.sent).toHaveLength(2);
  await new Promise((done) => setTimeout(done, 1_200));
  expect(one.widget.map(String)).not.toContain(String(widgetLine(["queued"])));
}, 30_000);

it("tells an end as the page says it, its error where it failed, and cuts a long result", () => {
  const dir = runDir(rootOf(cwd), "r1");
  mkdirSync(dir, { recursive: true });
  writeStatus(dir, { state: "failed", error: "429 quota" });
  expect(endWords({ state: "failed", agent: "helper", error: "429 quota" }, dir)).toBe("helper ended: 失败.\n429 quota");
  // A question of a run the computer's stop cut comes with that end, one that was answered does not.
  const cut = "helper ended: 已中断.";
  mkdirSync(join(dir, "asks"));
  const ask = (n: number, one: object): void => { writeFileSync(join(dir, "asks", `${n}.json`), JSON.stringify({ at: Date.now(), ...one })); };
  writeStatus(dir, { state: "off", error: null });
  expect(endWords({ state: "off", agent: "helper" }, dir)).toBe(cut);
  ask(2, { message: "With shipping?" });
  expect(endWords({ state: "off", agent: "helper" }, dir)).toBe(`${cut}\nBefore that it had asked you this, which nobody answered. It no longer waits for an answer:\nWith shipping?`);
  writeFileSync(join(dir, "asks", "2.answer.json"), JSON.stringify({ text: "yes" }));
  expect(endWords({ state: "off", agent: "helper" }, dir)).toBe(cut);
  writeStatus(dir, { state: "done", error: null, result: "result.md" });
  writeFileSync(join(dir, "result.md"), "字".repeat(40_001));
  const words = endWords({ state: "done", agent: "helper", result: "result.md" }, dir);
  expect(words).toContain(`${"字".repeat(40_000)}…\n(The whole is in ${join(dir, "result.md")}.)`);
  expect(words).not.toContain("字".repeat(40_001));
});

it("lets a helper go whose run a stop of the computer cut, at the next session's start: off, not counted, the work pi had not read started, a due job on its key taken, and cx's words going on from it", async () => {
  process.env["FAKE_PI_SCRIPT"] = JSON.stringify([{ on: "LONG", tools: [{ id: "t1", name: "bash", ms: 60_000 }], say: "late" }, { say: "done" }]);
  const asked = (task: string, key: string) => ({ cwd, agent: "helper", task, key, owner: ownerOf(cwd), cli: FAKE });
  const first = start(asked("Titles\nLONG check.", "k1"));
  const cutRun = String(first.ok && first.run);
  const { pid } = await until(() => status(cutRun), (one) => one["state"] === "working" && typeof one["pid"] === "number") as { pid: number };
  const next = start(asked("Prices\nCheck.", "k2"));
  expect(next).toMatchObject({ ok: true, run: cutRun });
  await until(() => status(cutRun)["pieces"], (n) => n === 2);
  // The computer stops: the runner and the helper's pi go, their run still at work by its status.
  process.kill(-pid, "SIGKILL");
  await until(() => alive(pid), (on) => !on);
  const one = cx();
  expect(status(cutRun)).toMatchObject({ state: "off" });
  // cx is told the cut once, in the words helper_status gives for it.
  const told = await until(() => one.sent.filter((sent) => sent.customType === END && sent.details?.["run"] === cutRun), (list) => list.length === 1);
  expect(told[0]).toMatchObject({ display: true, as: "steer", details: { run: cutRun, state: "off" } });
  expect(told[0]!.content).toBe(`helper ended: 已中断.`);
  expect(standing(runDir(rootOf(cwd), cutRun))).toBe("已中断");
  const nextRun = readdirSync(join(rootOf(cwd), "runs")).find((run) => run !== cutRun)!;
  await ended(nextRun);
  expect(pieces(runDir(rootOf(cwd), nextRun)).map((each) => each.key)).toEqual(["k2"]);
  await until(() => one.widget.at(-1), (lines) => lines === undefined);
  // A scheduled job on the cut run's key is not held back by it.
  const due = { version: 1, key: "k1", prompt: "helper: helper\nAgain." } as Record<string, unknown>;
  one.bus.emit(DUE, due);
  expect(readdirSync(join(rootOf(cwd), "runs")).filter((run) => pieces(runDir(rootOf(cwd), run)).some((each) => each.key === "k1"))).toHaveLength(2);
  // cx's words to the cut run go on from it, and are not left for a runner that is gone.
  const answer = await one.call("helper_message", { agent: "helper", message: "Go on." });
  expect(answer.content[0]!.text).toMatch(/reads your words after its current step|has started on your words/);
  expect(one.sent.filter((sent) => sent.customType === END && sent.details?.["state"] === "off")).toHaveLength(1);
}, 60_000);

const TAB_DIR = (): string => join(cwd, "board", "acct_1", "helpers");
const helperFile = (agent: string, title: string, more = "", rules = ""): void => { mkdirSync(TAB_DIR(), { recursive: true }); writeFileSync(join(TAB_DIR(), `agent-${agent}.md`), `---\nkind: "agent"\nagent: "${agent}"\ntitle: ${JSON.stringify(title)}\nface: 0\n${more}---\n${rules}`); };
/** The words each helper's pi was given, in order. */
const prompts = (): string[] => (existsSync(join(cwd, "fake.log")) ? readFileSync(join(cwd, "fake.log"), "utf8").trim().split("\n") : []).flatMap((line) => { const { command } = JSON.parse(line) as { command?: { type: string; message: string } }; return command?.type === "prompt" ? [command.message] : []; });

it("gives a helper the seller added on the page the words of its 指令 as its first work, once, asking it to tidy its file; one added with none rests", async () => {
  process.env["FAKE_PI_LOG"] = join(cwd, "fake.log");
  const one = cx();
  helperFile("resting", "Resting");
  helperFile("helper-1", "竞品", 'by: "seller"\npress: "start"\n', "只看有变化的。\n每天一次。\n");
  await until(prompts, (all) => all.length === 1);
  expect(prompts()[0]).toMatch(/UTC\.\n\n只看有变化的。\n每天一次。\n\n\(The seller gave these words for 「指令」/);
  expect(prompts()[0]!.endsWith(tidy("helper-1"))).toBe(true);
  expect(readFileSync(join(TAB_DIR(), "agent-helper-1.md"), "utf8")).not.toContain("press:");
  const [told] = await until(() => one.sent.filter((sent) => sent.customType === END), (list) => list.length === 1);
  // cx is told of it by the name on its card, and who added it.
  expect(told!.content).toMatch(/^竞品 \(added by the seller\) ended: 已完成\./);
  await new Promise((done) => setTimeout(done, 1_200));
  expect(prompts()).toHaveLength(1);
}, 30_000);

it("says that a helper just added reads its instructions and has no other work, until it is given some, and takes it by the name on its card", async () => {
  process.env["FAKE_PI_SCRIPT"] = JSON.stringify([{ tools: [{ id: "t1", name: "bash", ms: 4_000 }], say: "Done." }]);
  const one = cx(), said = async (tool: string, params: Record<string, unknown>) => (await one.call(tool, params)).content[0]!.text;
  helperFile("helper-1", "标题帮手", 'by: "seller"\npress: "start"\n', "只写五点。\n");
  const reading = "It is reading the instructions the seller just wrote for it, and has been given no other work yet.";
  await until(() => runs(rootOf(cwd)), (all) => all.length === 1);
  expect(await said("helper_status", { agent: "标题帮手" })).toBe(`标题帮手 (its name for your tools: helper-1): 正在处理. ${reading}`);
  expect(await said("helper_status", {})).toContain(`- 标题帮手 (its name for your tools: helper-1): 正在处理. ${reading} · “`);
  const before = "Before these words, it was reading the instructions the seller just wrote for it and had been given no other work.";
  expect(await said("helper_start", { agent: "标题帮手", task: "Write B0A's title." })).toBe(`标题帮手 is at work and reads this after its current step. ${before} Its end wakes you.`);
  expect(await said("helper_status", { agent: "helper-1" })).toBe("标题帮手 (its name for your tools: helper-1): 正在处理.");
  expect(await said("helper_message", { agent: "helper-1", message: "In German." })).toBe("标题帮手 is at work and reads your words after its current step. Its end wakes you.");
  expect(await said("helper_stop", { agent: "helper-1" })).toBe("标题帮手 stops at its next step (已停止).");
}, 30_000);

it("does nothing by a name two cards show, and tells of the other card where the name is a helper's own for the tools", async () => {
  process.env["FAKE_PI_SCRIPT"] = JSON.stringify([{ tools: [{ id: "t1", name: "bash", ms: 4_000 }], say: "Done." }]);
  const one = cx(), said = async (tool: string, params: Record<string, unknown>) => (await one.call(tool, params)).content[0]!.text;
  helperFile("helper-1", "Scout"); helperFile("helper-2", "Scout");
  const cards = readdirSync(TAB_DIR());
  for (const [tool, more] of [["helper_start", { task: "Look." }], ["helper_message", { message: "Look." }], ["helper_pause", {}], ["helper_stop", {}], ["helper_status", {}]] as const) {
    await expect(said(tool, { agent: "Scout", ...more }), tool).rejects.toThrow("2 helpers are shown as Scout, and nothing was done. Their names for your tools: helper-1, helper-2.");
  }
  expect([runs(rootOf(cwd)), readdirSync(TAB_DIR())]).toEqual([[], cards]);
  // helper-1 is one helper's name for the tools and another's on its card.
  helperFile("helper-3", "helper-1");
  const both = "Scout (its name for your tools: helper-1; also shown as helper-1: helper-3)";
  expect(await said("helper_start", { agent: "helper-1", task: "Look." })).toBe(`${both} has started, 正在处理. Its end wakes you.`);
  expect(await said("helper_stop", { agent: "helper-1" })).toBe(`${both} stops at its next step (已停止).`);
  expect(runs(rootOf(cwd)).map((run) => readStatus(runDir(rootOf(cwd), run))!.agent)).toEqual(["helper-1"]);
}, 30_000);

it("asks for the tidying where cx makes a helper or hands on words the seller wrote on a 指令, and nowhere else", async () => {
  process.env["FAKE_PI_LOG"] = join(cwd, "fake.log");
  const one = cx(), asked = () => prompts().map((words) => words.includes("The seller gave these words for 「指令」"));
  await ended(String((await one.call("helper_start", { agent: "de-ads", task: "Watch the German ads." })).details["run"]));
  await ended(String((await one.call("helper_start", { agent: "de-ads", task: "And this week?" })).details["run"]));
  one.says('<quote board="helpers" card="agent-de-ads.md" from="帮手 · de-ads">底价 19.99 不能动。</quote>\n\n底价改成 18.99。');
  await ended(String((await one.call("helper_message", { agent: "de-ads", message: "The floor is 18.99 now." })).details["run"]));
  await ended(String((await one.call("helper_start", { agent: "de-ads", task: "The floor is 18.99 now." })).details["run"]));
  one.says("How are the ads?");
  await ended(String((await one.call("helper_start", { agent: "de-ads", task: "How are the ads?" })).details["run"]));
  expect(asked()).toEqual([true, false, true, true, false]);
}, 60_000);

it("says a hand-over that threw is not started, on the task's row and to cx, with why", async () => {
  const one = cx(), states: string[] = [];
  one.bus.on(DUE_STATE, (said: { state?: string }) => { if (said.state !== undefined) states.push(said.state); });
  mkdirSync(rootOf(cwd), { recursive: true });
  // The helpers' folder cannot be made, as on a full disk.
  writeFileSync(join(rootOf(cwd), "helpers"), "");
  one.bus.emit(DUE, { version: 1, key: "k1", name: "Guard", prompt: "helper: helper\nCheck." });
  expect(states).toEqual(["not-started"]);
  expect(one.sent.at(-1)!.content).toMatch(/^The scheduled task “Guard” \(id k1\) named the helper helper, which was not started: E[A-Z]+/);
});

it("gives cx no turn for due scheduled work that ended with nothing to say, and one for news, a failure, and work of cx's own", async () => {
  process.env["FAKE_PI_SCRIPT"] = JSON.stringify([{ on: "QUIET", say: "" }, { on: "NEWS", say: "Price lost." }, { on: "BREAKS", error: "No answer." }]);
  const one = cx();
  const states: string[] = [];
  one.bus.on(DUE_STATE, (said: { state: string }) => { states.push(said.state); });
  const due = (key: string, task: string): void => { one.bus.emit(DUE, { version: 1, key, prompt: `helper: helper\n${task}` }); };
  const told = (): string[] => one.sent.filter((sent) => sent.customType === END).map((sent) => String(sent.details?.["state"]));
  const ends = async (n: number): Promise<void> => { await until(() => states.filter((state) => state !== "running").length, (count) => count === n); };
  due("k1", "QUIET check.");
  await ends(1);
  expect([states.at(-1), told()]).toEqual(["done", []]);
  due("k1", "NEWS check.");
  await ends(2);
  expect(told()).toEqual(["done"]);
  due("k1", "BREAKS check.");
  await ends(3);
  expect(told()).toEqual(["done", "failed"]);
  await one.call("helper_start", { agent: "helper", task: "QUIET work of cx's." });
  await until(told, (list) => list.length === 3);
}, 60_000);

it("removes a helper: its work stopped, its scheduled tasks, cards, records and conversation gone, its files and every other helper kept", async () => {
  process.env["FAKE_PI_SCRIPT"] = JSON.stringify([{ on: "LONG", tools: [{ id: "t1", name: "bash", ms: 60_000 }], say: "late" }, { say: "done" }]);
  const one = cx();
  const tab = join(cwd, "board", "acct_1", "helpers");
  const run = String((await one.call("helper_start", { agent: "de-ads", task: "LONG work." })).details["run"]);
  const other = String((await one.call("helper_start", { agent: "uk-ads", task: "Other." })).details["run"]);
  await until(() => status(run)["state"], (state) => state === "working");
  await ended(other);
  const card = (name: string, agent: string): void => writeFileSync(join(tab, name), `---\nkind: "helper"\nagent: "${agent}"\ntitle: "x"\nface: 0\nstate: "done"\nat: "2026-12-01T00:00:00.000Z"\nrun: "${name}"\n---\n\nx\n`);
  card("20261201-000000-de-ads-subagent-a.md", "de-ads");
  card("20261201-000000-uk-ads-subagent-b.md", "uk-ads");
  // As cx-schedule keeps its tasks and its cards: the card of a task that names no helper says `cx`.
  const tasks = join(cwd, "board", "acct_1", "background-tasks");
  mkdirSync(tasks, { recursive: true });
  const stored: Record<string, unknown>[] = [];
  const { dataDirOf, tasksFile } = await import(SCHEDULE_READER) as { dataDirOf: (cwd: string, trusted: boolean) => string; tasksFile: (dir: string, session: string) => string };
  const kept = tasksFile(dataDirOf(cwd, true), "s1");
  mkdirSync(dirname(kept), { recursive: true });
  const task = (id: string, runner: string): void => {
    writeFileSync(join(tasks, `schedule-${id}.md`), `---\nkind: "task"\ntype: "schedule"\nid: "${id}"\nname: "x"\nrunner: "${runner}"\n---\n`);
    stored.push({ id, name: "x", prompt: runner === "cx" && id !== "t-cx" ? "Check the price." : `helper: ${runner}\nCheck.` });
    writeFileSync(kept, JSON.stringify(stored));
  };
  task("t-de", "de-ads");
  task("t-own", "cx");
  task("t-cx", "cx");
  task("t-uk", "uk-ads");
  mkdirSync(join(cwd, "helpers", "acct_1", "work"), { recursive: true });
  writeFileSync(join(cwd, "helpers", "acct_1", "work", "bids.csv"), "a");
  const ctx = { cwd, isProjectTrusted: () => true, sessionManager: { getSessionId: () => "s1" } } as unknown as ExtensionContext;
  expect(await removeHelper(one.pi, ctx, "de-ads")).toBeUndefined();
  expect(one.commands).toEqual(["/cron delete t-de"]);
  // cx's own name is no helper's: every task of the seller's own bears it on its card.
  mkdirSync(helperDir(rootOf(cwd), helperKey("cx", "acct_1")), { recursive: true });
  expect(await removeHelper(one.pi, ctx, "cx")).toContain("no helper has it");
  expect((await one.call("helper_start", { agent: "cx", task: "x" })).content[0]!.text).toContain("no helper has it");
  expect(one.commands).toHaveLength(1);
  rmSync(helperDir(rootOf(cwd), helperKey("cx", "acct_1")), { recursive: true });
  expect(readdirSync(tab).filter((name) => name.includes("de-ads"))).toEqual([]);
  expect(readdirSync(tab).filter((name) => name.includes("uk-ads")).sort()).toEqual(["20261201-000000-uk-ads-subagent-b.md", "agent-uk-ads.md"]);
  expect(readdirSync(join(rootOf(cwd), "runs"))).toEqual([other]);
  expect(readdirSync(join(rootOf(cwd), "helpers"))).toEqual(["uk-ads@acct_1"]);
  expect(existsSync(join(cwd, "helpers", "acct_1", "work", "bids.csv"))).toBe(true);
  expect((await one.call("helper_status", {})).content[0]!.text).not.toContain("de-ads");
  expect(await removeHelper(one.pi, ctx, "lister")).toContain("goes with it");
  // A task of its on the organization's board stays and comes due: it runs in no other helper, and cx is told.
  one.bus.emit(DUE, { version: 1, key: "t-org", name: "Guard", prompt: "helper: de-ads\nCheck." });
  expect(one.sent.at(-1)!.content).toContain("named the helper de-ads, which was not started");
  expect(readdirSync(join(rootOf(cwd), "runs"))).toEqual([other]);
}, 30_000);

it("hands over once more what cx had not read as it came to rest: for the seller's next message after a Stop, at once otherwise, and never again once read", () => {
  const one = cx();
  one.line.reading = false;
  const due = (key: string) => one.bus.emit(DUE, { version: 1, key, name: "Guard", prompt: "helper: nobody\nCheck." });
  const how = () => one.sent.splice(0).map((sent) => sent.as);
  due("t1");
  expect(how()).toEqual(["followUp"]);
  one.fire("agent_settled", { aborted: true });
  expect(how()).toEqual(["nextTurn"]);
  one.fire("agent_settled", { aborted: false });
  expect(how()).toEqual([]);
  due("t2");
  one.line.reading = true;
  one.fire("agent_settled", { aborted: false });
  expect(how()).toEqual(["followUp", "steer"]);
  one.fire("agent_settled", { aborted: false });
  expect(how()).toEqual([]);
});

const jobArgs = (run: string): string[] => (JSON.parse(readFileSync(join(runDir(rootOf(cwd), run), "job.json"), "utf8")) as { args: string[] }).args.slice(0, 4);

it("starts a helper on the model and level its file names, cx's where it names none, and goes on with those its file names then", async () => {
  process.env["FAKE_PI_SCRIPT"] = JSON.stringify([{ say: "done" }]);
  const one = cx();
  helperFile("a", "A", 'model: "balance/qwen/qwen-4"\nthinking: "high"\n');
  helperFile("b", "B", 'thinking: "max"\n');
  const first = String((await one.call("helper_start", { agent: "a", task: "One." })).details["run"]), second = String((await one.call("helper_start", { agent: "b", task: "Two." })).details["run"]);
  expect(jobArgs(first)).toEqual(["--model", "balance/qwen/qwen-4", "--thinking", "high"]);
  expect(jobArgs(second)).toEqual(["--model", "google/gemini-3.6-flash", "--thinking", "max"]);
  await ended(first);
  helperFile("a", "A", 'model: "google/gemini-3.6-pro"\n');
  const next = String((await one.call("helper_message", { agent: "a", message: "Go on." })).details["run"]);
  expect(next).not.toBe(first);
  expect(jobArgs(next)).toEqual(["--model", "google/gemini-3.6-pro", "--thinking", "low"]);
  await ended(second);
}, 30_000);

it("starts nothing where the model a helper's file names is gone, and says to cx what is offered there now, with a due task's work", async () => {
  const one = cx();
  helperFile("a", "A", 'model: "balance/deepseek/deepseek-v4"\n');
  helperFile("b", "B", 'model: "openai/gpt-7"\n');
  const refused = await one.call("helper_start", { agent: "a", task: "One." });
  expect(refused.details).toEqual({ refused: true });
  expect(refused.content[0]!.text).toBe("A was not started: balance/deepseek/deepseek-v4, the model on the `model` line of board/acct_1/helpers/agent-a.md, is not offered any more. Offered there now: balance/deepseek/deepseek-v5. Write the current one of the same series on that line, start the helper again and tell the seller in one line. Where none is of that series, tell the seller, who chooses.");
  expect((await one.call("helper_start", { agent: "b", task: "One." })).content[0]!.text).toContain("Nothing of openai can be used now. Tell the seller; which other model it takes is theirs to choose.");
  one.bus.emit(DUE, { version: 1, key: "k1", name: "Guard", prompt: "helper: a\nCheck the price." });
  expect(one.sent.at(-1)!.content).toMatch(/^The scheduled task “Guard” \(id k1\) did not run: a was not started: .+ is handed this time's work with helper_start:\nCheck the price\.$/);
  expect(runs(rootOf(cwd))).toEqual([]);
  // The first work of a helper the seller added: told once, with its words, which stay in its file.
  helperFile("c", "竞品", 'by: "seller"\nmodel: "openai/gpt-7"\npress: "start"\n', "每天看差评。\n");
  const about = () => one.sent.filter((sent) => sent.content.startsWith("The first work of 竞品"));
  await until(about, (list) => list.length > 0);
  await new Promise((done) => setTimeout(done, 1_200));
  expect(about().map((sent) => [sent.wakes, sent.content.includes("Nothing of openai can be used now."), sent.content.endsWith("The work it was given:\n每天看差评。")])).toEqual([[true, true, true]]);
  expect(readFileSync(join(TAB_DIR(), "agent-c.md"), "utf8")).toMatch(/model: "openai\/gpt-7"\n---\n每天看差评。\n$/);
}, 30_000);

it.each([
  ["removed", [], true], ["switched off", [{ source: ROOT, extensions: [], skills: [], prompts: [], themes: [] }], true], ["updated", [ROOT], false],
] as const)("at a reload with the plugin %s, its helpers at work are stopped and counted no more, or go on", async (_what, packages, gone) => {
  process.env["FAKE_PI_SCRIPT"] = JSON.stringify([{ tools: [{ id: "t1", name: "bash", ms: 60_000 }], say: "late" }]);
  const list = (all: readonly unknown[]): void => writeFileSync(join(cwd, "agent", "settings.json"), JSON.stringify({ packages: all }));
  list([ROOT]);
  const one = cx(), states: unknown[] = [];
  one.bus.on(DUE_STATE, (said: { key?: string; state?: string }) => states.push([said.key, said.state]));
  one.bus.emit(DUE, { version: 1, key: "k1", name: "Guard", prompt: "helper: helper\nCheck." });
  const run = await until(() => runs(rootOf(cwd))[0], (id) => id !== undefined && status(id)["state"] === "working");
  await until(() => states.at(-1), (said) => said !== undefined);
  const card = "20261201-000000-helper-subagent-a.md";
  mkdirSync(TAB_DIR(), { recursive: true });
  writeFileSync(join(TAB_DIR(), card), `---\nkind: "helper"\nagent: "helper"\ntitle: "x"\nface: 0\nstate: "working"\nat: "2026-12-01T00:00:00.000Z"\nrun: "${run!}"\ndir: ${JSON.stringify(runDir(rootOf(cwd), run!))}\n---\n\nx\n`);
  list(packages);
  await one.leave("reload");
  expect(status(run!)["state"]).toBe(gone ? "stopped" : "working");
  expect(one.widget.at(-1) === undefined).toBe(gone);
  expect(readFileSync(join(TAB_DIR(), card), "utf8")).toContain(gone ? 'state: "stopped"' : 'state: "working"');
  expect(states.at(-1)).toEqual(["k1", gone ? "stopped" : "running"]);
  // Nothing is told to a cx that is loading anew.
  expect(one.sent).toEqual([]);
}, 30_000);

it("starts no helper of a removed plugin's, by the mark in its own file once the plugin's files are gone, and lists it no more", async () => {
  process.env["FAKE_PI_SCRIPT"] = JSON.stringify([{ say: "checked" }]);
  const tab = join(cwd, "board", "acct_1", "helpers");
  mkdirSync(tab, { recursive: true });
  const file = (name: string, head = "") => writeFileSync(join(tab, `agent-${name}.md`), `---\nkind: "agent"\nagent: "${name}"\n${head}title: "${name}"\nface: 0\n---\n`);
  file("buy-box", 'plugin: "@comchatx/cx-featured-offer"\n');
  file("de-ads");
  const one = cx();
  const states: RunState[] = [];
  one.bus.on(RUN_STATE, (data: RunState) => states.push(data));
  one.bus.emit(DUE, { version: 1, key: "t1", name: "Guard", prompt: "helper: buy-box\nCheck." });
  expect(states.at(-1)).toMatchObject({ key: "t1", state: "not-started" });
  expect(one.sent.at(-1)!.content).toBe(notStarted({ key: "t1", agent: "buy-box", name: "Guard" }, "", { name: "@comchatx/cx-featured-offer", off: false }));
  expect(existsSync(join(rootOf(cwd), "helpers", "buy-box@acct_1"))).toBe(false);
  expect((await one.call("helper_start", { agent: "buy-box", task: "x" })).content[0]!.text).toContain("no longer installed");
  expect((await one.call("helper_status", {})).content[0]!.text).toBe("- de-ads: no work yet\n- helper: no work yet\n- lister: no work yet");
  expect(one.tools.get("helper_start")!.promptGuidelines.at(-1)).not.toContain("buy-box");
}, 30_000);

it("tells cx what is so of a task whose helper's plugin was removed, naming no way out; one unknown or switched off reads as before", () => {
  const job = { key: "t1", agent: "buy-box", name: "Guard" }, name = "@comchatx/cx-featured-offer";
  expect(notStarted(job, "Any reason.", { name, off: false })).toBe("The scheduled task “Guard” (id t1) did not run: the plugin that brought its helper buy-box, @comchatx/cx-featured-offer, is not installed any more. Whether it comes back is the seller's to say; until then the task only wakes you for nothing.");
  expect(notStarted(job, "Any reason.", { name, off: true })).toBe("The scheduled task “Guard” (id t1) named the helper buy-box, which was not started: Any reason. The task waits, meeting the same refusal at each due time, until it is paused or changed or the seller switches @comchatx/cx-featured-offer back on.");
  expect(notStarted(job, "No helper is named buy-box")).toBe("The scheduled task “Guard” (id t1) named the helper buy-box, which was not started: No helper is named buy-box. The task meets the same refusal at each due time until it is paused or changed, or the plugin that brings buy-box is installed or switched back on.");
});
