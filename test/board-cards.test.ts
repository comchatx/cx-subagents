import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { EventEmitter } from "node:events";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { afterEach, expect, it, onTestFinished } from "vitest";
import { DUE_STATE, RUN_STATE } from "../extensions/one-job.js";
import boardCardsDefault, { arrival, boardCards, CARD_MAX_BYTES, cardsIn, cardText, LISTS_MAX_BYTES, oldSteps, personDir, readCard, runFile, STEPS_MAX_BYTES, stepsOf, TAB, WHOSE, withArrival, withReport, type Card } from "../extensions/board-cards.js";
import { HELPER_NAME, pluginOf } from "../extensions/helper-files.js";
import { claim, put, readStatus, release, rootOf, runDir as folderOf, writeStatus } from "../extensions/helper-line.js";
import { helperNames, start } from "../extensions/helper-ops.js";
import { helperRuns } from "../extensions/helper-runs.js";
import type { RunEnded, Runs, RunStarted, ToolEvent } from "../extensions/runs.js";

const scratches: string[] = [];
const sessions: (() => void)[] = [];
afterEach(() => {
  for (const end of sessions.splice(0)) end();
  for (const scratch of scratches.splice(0)) rmSync(scratch, { recursive: true, force: true });
});

type Handler = (event: Record<string, unknown>, ctx: { cwd: string }) => void;
const T0 = Date.UTC(2026, 10, 5, 9, 30, 0);
const BOOT = "boot-now";

/** A pi with the card's extension on it, its handlers and its bus, as pi hands an extension both. */
function piOf(cwd: string) {
  const handlers = new Map<string, Handler[]>();
  const bus = new EventEmitter();
  const pi = {
    on: (name: string, handler: Handler) => { handlers.set(name, [...(handlers.get(name) ?? []), handler]); },
    events: { on: (channel: string, handler: (data: unknown) => void) => { bus.on(channel, handler); return () => bus.off(channel, handler); }, emit: (channel: string, data: unknown) => bus.emit(channel, data) },
  } as unknown as ExtensionAPI;
  const fire = (name: string, event: Record<string, unknown>) => { for (const handler of handlers.get(name) ?? []) handler(event, { cwd }); };
  return { pi, handlers, bus, fire };
}

/**
 * The extension on a pi of its own, reading this package's runs as the runner writes them. `facts` is what the computer hands the
 * person's pi (`CX_PERSON_FACTS`), with `BOARD` standing for the board's directory under the session's; `owner` the person whose pi
 * started the runs.
 */
function session(people: readonly string[] = ["acct_1"], facts?: (cwd: string) => string, boot: string | undefined = BOOT) {
  const cwd = mkdtempSync(join(tmpdir(), "cx-subagents-cards-"));
  scratches.push(cwd);
  for (const person of people) mkdirSync(join(cwd, "board", person), { recursive: true });
  const clock = { at: T0 };
  const { pi, handlers, bus, fire } = piOf(cwd);
  const before = process.env["CX_PERSON_FACTS"];
  if (facts === undefined) delete process.env["CX_PERSON_FACTS"]; else process.env["CX_PERSON_FACTS"] = facts(cwd);
  const runs = helperRuns(pi);
  boardCards(pi, { now: () => clock.at, boot: () => boot, runs });
  sessions.push(() => { fire("session_shutdown", { type: "session_shutdown" }); if (before === undefined) delete process.env["CX_PERSON_FACTS"]; else process.env["CX_PERSON_FACTS"] = before; });
  const person = personDir(cwd) ?? join(cwd, "board", people[0] ?? "none");
  const owner = basename(person);
  const tab = join(person, TAB);
  const root = rootOf(cwd);
  /** A run at work, as the runner writes it at its start: its job and its status, then read. */
  const run = (id: string, job: { readonly agent?: string; readonly task?: string; readonly title?: string; readonly at?: number; readonly pid?: number; readonly boot?: string | null; readonly who?: string } = {}) => {
    const dir = folderOf(root, id);
    mkdirSync(dir, { recursive: true });
    const at = job.at ?? clock.at;
    writeFileSync(join(dir, "job.json"), JSON.stringify({ run: id, agent: job.agent ?? "helper", task: job.task ?? "compare rivals", ...(job.title === undefined ? {} : { title: job.title }) }));
    writeStatus(dir, { run: id, agent: job.agent ?? "helper", owner: job.who ?? owner, state: "working", askedAt: at, firstAt: at, startedAt: at, pid: job.pid ?? process.pid, boot: job.boot === null ? undefined : job.boot ?? boot });
    if (!existsSync(join(dir, "events.jsonl"))) writeFileSync(join(dir, "events.jsonl"), "");
    runs.look();
    return { dir, event: (line: Record<string, unknown>) => appendFileSync(join(dir, "events.jsonl"), `${JSON.stringify(line)}\n`) };
  };
  const HOLD = `helper@${owner}`;
  /** A run's end, as the runner writes it: its helper let go first. */
  const end = (id: string, state: string, at: number = clock.at, result?: string) => {
    const dir = folderOf(root, id);
    release(root, HOLD, id);
    if (result !== undefined) writeFileSync(join(dir, "result.md"), result);
    writeStatus(dir, { state, endedAt: at, pid: null, ...(result === undefined ? {} : { result: "result.md" }) });
    runs.look();
  };
  /** The same run going on, from its session, at `at`: it holds its helper before its runner starts. */
  const again = (id: string, at: number) => { claim(root, HOLD, id); writeStatus(folderOf(root, id), { state: "working", startedAt: at, endedAt: null, pid: process.pid }); runs.look(); };
  return {
    cwd, clock, person, tab, root, bus, fire, run, end, again, look: () => runs.look(),
    start: () => fire("session_start", { type: "session_start", reason: "startup" }),
    // The jobs' cards; a helper's own file (`agent-<name>.md`) beside them is read on its own.
    files: (place = tab) => (existsSync(place) ? readdirSync(place).filter((name) => name.includes("-subagent-")).sort() : []),
    helper: (agent: string, place = tab) => { const file = join(place, `agent-${agent}.md`); return existsSync(file) ? readFileSync(file, "utf8") : undefined; },
    card: (name: string, place = tab) => readCard(name, readFileSync(join(place, name), "utf8")),
    /** What cx's model reads of these messages, after the extension's `context` hook. */
    context: (messages: Record<string, unknown>[]): Record<string, unknown>[] => {
      const handler = handlers.get("context")?.[0] as unknown as ((event: Record<string, unknown>, ctx: { cwd: string }) => { messages: Record<string, unknown>[] } | undefined) | undefined;
      return handler?.({ type: "context", messages }, { cwd })?.messages ?? messages;
    },
  };
}

async function eventually<T>(read: () => T, test: (value: T) => boolean, boundMs = 5_000): Promise<T> {
  const until = Date.now() + boundMs;
  for (;;) {
    const value = read();
    if (test(value)) return value;
    if (Date.now() > until) throw new Error(`not so within ${boundMs} ms: ${JSON.stringify(value)}`);
    await new Promise((done) => setTimeout(done, 25));
  }
}

const FILE = "20261105-093000-helper-subagent-run-1.md";

it("puts a helper in its own tab at its start: at work, the task's first line its name, the first face, the task as its words", () => {
  const s = session();
  s.start();
  const { dir } = s.run("run-1", { task: "\n  Check   the US titles  \nthen the UK." });
  expect(s.files()).toEqual([FILE]);
  expect(s.card(FILE)).toEqual({
    file: FILE, agent: "helper", name: "Check the US titles", face: 0, state: "working", at: T0, ran: 0, since: T0, run: "run-1", dir, startedBy: basename(s.person), task: "\n  Check   the US titles  \nthen the UK.",
  });
  // Nothing goes to the person's to-do places any more.
  expect(readdirSync(s.person)).toEqual([TAB]);
  // Its helper has a file of its own where none stood: its name, its face, when it came, and no instruction.
  expect(s.helper("helper")).toBe(`---\nkind: "agent"\nagent: "helper"\ntitle: "helper"\nface: 0\nsince: "${new Date(T0).toISOString()}"\n---\n`);
});

it("gives each new helper the next face, one after the highest a card or a helper holds, and each job its helper's", () => {
  const s = session();
  s.start();
  for (const [n, [run, agent]] of [["run-a", "a"], ["run-b", "b"], ["run-c", "c"], ["run-d", "a"]].entries()) {
    s.clock.at = T0 + n * 1000;
    s.run(run!, { agent: agent!, task: run! });
  }
  expect(s.files().map((name) => [s.card(name)?.agent, s.card(name)?.face])).toEqual([["a", 0], ["b", 1], ["c", 2], ["a", 0]]);
  // A helper whose own package wrote its file keeps the face it was given there.
  writeFileSync(join(s.tab, "agent-buy-box.md"), '---\nkind: "agent"\nagent: "buy-box"\ntitle: "Buy Box helper"\nface: 7\nsince: "2026-11-20T10:00:00.000Z"\n---\nAsk me first.\n');
  s.clock.at = T0 + 9000;
  s.run("run-g", { agent: "buy-box", task: "guard" });
  expect(s.card("20261105-093009-buy-box-subagent-run-g.md")?.face).toBe(7);
  expect(s.helper("buy-box")).toContain("Ask me first.");
});

it("ends a card as the run's status says: done with when and how long, stopped, paused, failed, or off", () => {
  const s = session();
  s.start();
  for (const [n, state] of ["done", "stopped", "paused", "failed", "off"].entries()) {
    s.clock.at = T0 + n * 1000;
    s.run(`run-${state}`, { task: state });
    s.end(`run-${state}`, state, T0 + n * 1000 + 245_400);
  }
  expect(s.files().map((name) => [s.card(name)?.name, s.card(name)?.state])).toEqual([["done", "done"], ["stopped", "stopped"], ["paused", "paused"], ["failed", "failed"], ["off", "off"]]);
  expect(s.card(FILE.replace("run-1", "run-done"))).toMatchObject({ face: 0, at: T0, ended: T0 + 245_400, took: 245, task: "done" });
});

it("keeps the name the seller wrote on the card, and the card's face, when the package rewrites it", () => {
  const s = session();
  s.start();
  s.run("run-1");
  const file = join(s.tab, FILE);
  writeFileSync(file, readFileSync(file, "utf8").replace(/^title: .*$/m, `title: ${JSON.stringify("竞品对比")}`));
  s.end("run-1", "done", T0 + 1000);
  expect(s.card(FILE)).toMatchObject({ name: "竞品对比", face: 0, state: "done" });
});

it("says a helper waits for cx's answer while it asks cx, and is at work again once the answer comes", async () => {
  const s = session();
  s.start();
  const run = s.run("run-1");
  const state = () => s.card(FILE)?.state;
  run.event({ type: "tool_execution_start", toolCallId: "t1", toolName: "read", args: { path: "a.csv" } });
  run.event({ type: "tool_execution_end", toolCallId: "t1", toolName: "read" });
  // A note of progress in an event file from before 0.27.0 waits for nothing.
  run.event({ type: "tool_execution_start", toolCallId: "t2", toolName: "contact_supervisor", args: { reason: "progress_update", message: "half way" } });
  run.event({ type: "tool_execution_end", toolCallId: "t2", toolName: "contact_supervisor" });
  await new Promise((done) => setTimeout(done, 200));
  expect(state()).toBe("working");
  run.event({ type: "tool_execution_start", toolCallId: "t3", toolName: "contact_supervisor", args: { reason: "need_decision", message: "with shipping?" } });
  await eventually(state, (one) => one === "waiting");
  // Half a line is read once its rest is written.
  appendFileSync(join(run.dir, "events.jsonl"), '{"type":"tool_execution_end","toolCallId":"t3",');
  await new Promise((done) => setTimeout(done, 200));
  expect(state()).toBe("waiting");
  appendFileSync(join(run.dir, "events.jsonl"), '"toolName":"contact_supervisor"}\n');
  await eventually(state, (one) => one === "working");
  s.end("run-1", "done", T0 + 1000);
  expect(state()).toBe("done");
  // Its end stops the reading: a line after it changes nothing.
  run.event({ type: "tool_execution_start", toolCallId: "t4", toolName: "contact_supervisor", args: { reason: "need_decision", message: "late" } });
  await new Promise((done) => setTimeout(done, 200));
  expect(state()).toBe("done");
});

it("goes on reading a run at work from where its file is when a new session starts", async () => {
  const s = session();
  s.start();
  const run = s.run("run-1");
  // The session ends; the runner goes on, and the next session in the same tree reads the run its card names.
  for (const end of sessions.splice(0)) end();
  const next = piOf(s.cwd);
  boardCards(next.pi, { boot: () => BOOT, runs: helperRuns(next.pi) });
  next.fire("session_start", { type: "session_start" });
  sessions.push(() => next.fire("session_shutdown", { type: "session_shutdown" }));
  run.event({ type: "tool_execution_start", toolCallId: "t1", toolName: "contact_supervisor", args: { reason: "interview_request" } });
  await eventually(() => s.card(FILE)?.state, (one) => one === "waiting");
});

it("times a run from its start, and runs on while the helper waits for an answer", async () => {
  const s = session();
  s.start();
  const run = s.run("run-1", { at: T0 - 30_000 });
  const file = "20261105-092930-helper-subagent-run-1.md";
  expect(s.card(file)).toMatchObject({ at: T0 - 30_000, ran: 0, since: T0 - 30_000 });
  run.event({ type: "tool_execution_start", toolCallId: "t1", toolName: "contact_supervisor", args: { reason: "need_decision" } });
  await eventually(() => s.card(file)?.state, (state) => state === "waiting");
  expect(s.card(file)).toMatchObject({ ran: 0, since: T0 - 30_000 });
  run.event({ type: "tool_execution_end", toolCallId: "t1", toolName: "contact_supervisor" });
  await eventually(() => s.card(file)?.state, (state) => state === "working");
  s.end("run-1", "paused", T0 + 630_000);
  const after = s.card(file)!;
  expect([after.state, after.ran, after.since, after.took]).toEqual(["paused", 660, undefined, 660]);
});

it("goes on on the same card from what its earlier starts took, so a run continued twice is done after its three starts' time", () => {
  const s = session();
  s.start();
  s.run("run-1");
  s.end("run-1", "done", T0 + 100_000);
  expect(s.card(FILE)).toMatchObject({ state: "done", ended: T0 + 100_000, took: 100, ran: 100 });
  for (const [start, ms, took] of [[T0 + 3_600_000, 50_000, 150], [T0 + 7_200_000, 30_000, 180]] as const) {
    s.again("run-1", start);
    expect(s.files()).toEqual([FILE]);
    expect(s.card(FILE)).toMatchObject({ state: "working", run: "run-1", at: T0, ran: took - ms / 1000, since: start });
    s.end("run-1", "done", start + ms);
    expect(s.card(FILE)).toMatchObject({ state: "done", took, ran: took });
  }
});

it("ends, at the first session after an update, the card of a job an older version left paused", () => {
  const s = session();
  s.start();
  s.run("run-1");
  s.end("run-1", "paused", T0 + 50_000);
  writeFileSync(join(folderOf(s.root, "run-1"), "job.json"), JSON.stringify({ run: "run-1", agent: "helper", prompt: "x", task: "x" }));
  s.start();
  expect(s.card(FILE)).toMatchObject({ state: "stopped", run: "run-1" });
  expect(readStatus(folderOf(s.root, "run-1"))).toMatchObject({ byUpdate: true });
});

it("marks off, when a session starts, a card at work whose run's runner is gone, under another boot or by its own end, or whose folder went, and keeps it off", () => {
  const s = session();
  s.start();
  const dead = 2 ** 22 + 12_345;
  const cases = [["other boot", { boot: "boot-before" }], ["no runner", { pid: dead }], ["here", {}], ["no boot", { boot: null }], ["ended unheard", {}], ["folder gone", {}]] as const;
  for (const [n, [name, how]] of cases.entries()) {
    s.clock.at = T0 + n * 1000;
    s.run(`run-${n}`, { task: name, ...how });
  }
  // A run ends while no session looks: the status says so, and the next session ends its card.
  writeStatus(folderOf(s.root, "run-4"), { state: "done", endedAt: T0 + 60_000, pid: null });
  rmSync(folderOf(s.root, "run-5"), { recursive: true });
  const states = () => s.files().map((name) => [s.card(name)?.name, s.card(name)?.state]);
  s.start();
  expect(states()).toEqual([["other boot", "off"], ["no runner", "off"], ["here", "working"], ["no boot", "working"], ["ended unheard", "done"], ["folder gone", "off"]]);
});

it("writes on the board the computer names for the asker, where it holds several people's, and reads no other person's runs", () => {
  const unnamed = session(["acct_1", "acct_2"]);
  unnamed.start();
  unnamed.run("run-1", { task: "no board named", who: "" });
  expect(["acct_1", "acct_2"].map((person) => readdirSync(join(unnamed.cwd, "board", person)))).toEqual([[], []]);
  const named = session(["acct_1", "acct_2"], (cwd) => `The person in this session is acct_2. Their board directory is ${join(cwd, "board", "acct_2")}/.`);
  named.start();
  named.run("run-1", { task: "the asker's" });
  named.run("run-2", { task: "another's", who: "acct_1" });
  expect(readdirSync(join(named.cwd, "board", "acct_2", TAB))).toEqual(["20261105-093000-helper-subagent-run-1.md", "agent-helper.md"]);
  expect(readdirSync(join(named.cwd, "board", "acct_1"))).toEqual([]);
  expect(personDir("/tenant", "The person in this session is acct_9. Their board directory is /tenant/board/acct_9/.")).toBe("/tenant/board/acct_9");
});

it("lists what a helper wrote and read as each of the four tools' calls ends well, each once, first first, while it works", async () => {
  const s = session();
  s.start();
  const run = s.run("run-1");
  const card = () => s.card(FILE);
  const call = (id: string, toolName: string, args: Record<string, unknown>, isError = false) => {
    run.event({ type: "tool_execution_start", toolCallId: id, toolName, args });
    run.event({ type: "tool_execution_end", toolCallId: id, toolName, result: {}, isError });
  };
  call("t1", "write", { path: "reports/rivals.md", content: "#" });
  await eventually(card, (one) => one?.files?.length === 1);
  call("t2", "fetch_content", { urls: ["https://www.amazon.com/dp/B0EXAMPLE1", "https://sellercentral.amazon.com/help"] });
  call("t3", "read", { path: `${s.cwd}/data/orders.csv` });
  call("t4", "edit", { path: "./reports/rivals.md", edits: [] });
  call("t5", "write", { path: "reports/fail.md" }, true);
  call("t6", "bash", { command: "echo hi > reports/by-command.md" });
  call("t7", "read", { path: "/etc/hosts" });
  call("t8", "fetch_content", { url: "https://www.amazon.com/dp/B0EXAMPLE1" });
  call("t9", "write", { path: "reports/prices.csv" });
  const now = await eventually(card, (one) => one?.files?.length === 2);
  expect([now?.state, now?.files, now?.reads]).toEqual(["working", ["reports/rivals.md", "reports/prices.csv"], ["https://www.amazon.com/dp/B0EXAMPLE1", "https://sellercentral.amazon.com/help", "data/orders.csv"]]);
  // A call cut by the run's end has no end line, and lists nothing.
  run.event({ type: "tool_execution_start", toolCallId: "t10", toolName: "write", args: { path: "reports/cut.md" } });
  s.end("run-1", "stopped", T0 + 1000);
  expect([card()?.state, card()?.files, card()?.reads?.length]).toEqual(["stopped", ["reports/rivals.md", "reports/prices.csv"], 3]);
});

it("reads the run's log once more at its end, so a call that ended just before is on the card, and the report it made first", () => {
  const s = session();
  s.start();
  const run = s.run("run-1");
  run.event({ type: "tool_execution_start", toolCallId: "t1", toolName: "write", args: { path: "out.md" } });
  run.event({ type: "tool_execution_end", toolCallId: "t1", toolName: "write", isError: false });
  s.end("run-1", "done", T0 + 1000, "Three titles.");
  expect(s.card(FILE)).toMatchObject({ state: "done", files: [`.pi/cx-helpers/runs/run-1/result.md`, "out.md"] });
});

it("reads a name whole where a chunk's edge cuts one of its characters", async () => {
  const s = session();
  s.start();
  const dir = folderOf(s.root, "run-1");
  mkdirSync(dir, { recursive: true });
  // A line long enough that the path's 库 starts one byte before the follower's first 1 MiB chunk ends.
  const start = (pad: string) => `${JSON.stringify({ type: "x", pad })}\n${JSON.stringify({ type: "tool_execution_start", toolCallId: "t1", toolName: "write", args: { path: "reports/库存.md" } })}\n`;
  const at = Buffer.from(start("")).indexOf(Buffer.from("库"));
  writeFileSync(join(dir, "events.jsonl"), `${start("a".repeat((1 << 20) - 1 - at))}${JSON.stringify({ type: "tool_execution_end", toolCallId: "t1", toolName: "write" })}\n`);
  expect(readFileSync(join(dir, "events.jsonl")).subarray((1 << 20) - 1, (1 << 20) + 2).toString()).toBe("库");
  s.run("run-1", { task: "stock" });
  await eventually(() => s.card(FILE)?.files, (files) => files !== undefined);
  expect(s.card(FILE)?.files).toEqual(["reports/库存.md"]);
});

it("names a run's file by its start, its helper and its run, the helper's name as it was given, and leaves out a name too long", () => {
  // The 帮手 page's reading of the name, `page/helper-card.js` `helperIn`.
  const helperIn = (file: string) => { const named = /^\d{8}-\d{6}-(.+)-subagent-[A-Za-z0-9_-]+\.md$/.exec(file)?.[1]; return named === undefined ? undefined : decodeURIComponent(named); };
  expect(runFile(T0, "buy-box", "run-1")).toBe("20261105-093000-buy-box-subagent-run-1.md");
  expect(helperIn(runFile(T0, "buy-box", "run-1"))).toBe("buy-box");
  const typed = "shop's 价格/检查-subagent-2 50%";
  expect(runFile(T0, typed, "run-1")).toMatch(/^20261105-093000-[^/]+-subagent-run-1\.md$/);
  expect(helperIn(runFile(T0, typed, "run-1"))).toBe(typed);
  expect(runFile(T0, "长".repeat(20), "run-1")).toBe("20261105-093000-subagent-run-1.md");
  expect(helperIn("20261105-093000-subagent-run-1.md")).toBeUndefined();
});

it("cuts a card's words where the whole file would pass what the board reads", () => {
  const card = { file: "x-subagent-r.md", name: "long", face: 3, state: "working" as const, at: T0, run: "r", task: "字".repeat(20_000) };
  const raw = cardText(card);
  expect(Buffer.byteLength(raw)).toBeLessThanOrEqual(CARD_MAX_BYTES);
  expect(raw.endsWith("…\n")).toBe(true);
  expect(readCard("x-subagent-r.md", raw)).toMatchObject({ name: "long", face: 3, state: "working" });
});

it("names a file by its path in cx's folder, and lists none outside it nor any address that is not a web page's", () => {
  expect(arrival("write", { path: "a/b.md" }, "/tenant")).toEqual({ files: ["a/b.md"], reads: [] });
  expect(arrival("edit", { path: "/tenant/a/../c.md" }, "/tenant")).toEqual({ files: ["c.md"], reads: [] });
  expect(arrival("read", { path: "@notes/x.md" }, "/tenant")).toEqual({ files: [], reads: ["notes/x.md"] });
  expect(arrival("read", { path: "../etc/passwd" }, "/tenant")).toEqual({ files: [], reads: [] });
  // What pi and the packages keep in the tree is not the seller's: a skill, its references, a session's files.
  expect(arrival("read", { path: "/tenant/.pi/npm/node_modules/cx-amazon-ads/skills/amazon-ads/SKILL.md" }, "/tenant")).toEqual({ files: [], reads: [] });
  // The rule is the folder: a file of the seller's own whose name begins with a dot is theirs.
  expect(arrival("read", { path: "/tenant/report/.columns.json" }, "/tenant")).toEqual({ files: [], reads: ["report/.columns.json"] });
  expect(arrival("read", { path: "notes/.cache/door.md" }, "/tenant")).toEqual({ files: [], reads: [] });
  expect(arrival("read", { path: ".pi/sessions/subagent-artifacts/run_output.md" }, "/tenant")).toEqual({ files: [], reads: [] });
  expect(arrival("write", { path: ".drafts/a.md" }, "/tenant")).toEqual({ files: [".drafts/a.md"], reads: [] });
  expect(arrival("write", { path: "/tenant" }, "/tenant")).toEqual({ files: [], reads: [] });
  expect(arrival("fetch_content", { url: " https://a.example/x ", urls: ["file:///etc/hosts", "http://b.example", 4] }, "/tenant")).toEqual({ files: [], reads: ["https://a.example/x", "http://b.example"] });
  expect(arrival("bash", { command: "ls" }, "/tenant")).toEqual({ files: [], reads: [] });
});

it("keeps a card's lists through its file and within their bound, the earliest kept", () => {
  const base: Card = { file: "x-subagent-r.md", name: "n", face: 0, state: "working", at: T0, run: "r", task: "t" };
  const one = withArrival(base, { files: ["a.md", "a.md"], reads: ["https://a.example/1"] });
  expect(readCard(one.file, cardText(one))).toMatchObject({ files: ["a.md"], reads: ["https://a.example/1"] });
  const long = Array.from({ length: 2000 }, (_, n) => `https://example.com/${"p".repeat(40)}/${n}`);
  const full = withArrival(base, { files: [], reads: long });
  expect(full.reads?.[0]).toBe(long[0]);
  expect(Buffer.byteLength(JSON.stringify(full.reads))).toBeLessThanOrEqual(LISTS_MAX_BYTES);
  expect(Buffer.byteLength(cardText(full))).toBeLessThanOrEqual(CARD_MAX_BYTES);
});

it("tells each helper's title and face at the session's start, with no task, and again only when its file changes", async () => {
  const s = session();
  mkdirSync(s.tab, { recursive: true });
  const file = (title: string) => `---\nkind: "agent"\nagent: "buy-box"\ntitle: ${JSON.stringify(title)}\nface: 4\n---\n`;
  writeFileSync(join(s.tab, "agent-buy-box.md"), file("Buy Box guard"));
  writeFileSync(join(s.tab, "agent-helper.md"), `---\nkind: "agent"\nagent: "helper"\ntitle: "helper"\nface: 0\n---\n`);
  const told: unknown[] = [];
  s.bus.on(RUN_STATE, (data) => told.push(data));
  const toldSchedule: unknown[] = [];
  s.bus.on(DUE_STATE, (data) => toldSchedule.push(data));
  s.start();
  // One message a helper, in the order the folder lists them.
  expect([...told].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))).toEqual([
    { version: 1, agent: "buy-box", helper: { title: { zh: "Buy Box guard", en: "Buy Box guard" }, face: 4 } },
    { version: 1, agent: "helper", helper: { title: { zh: "helper", en: "helper" }, face: 0 } },
  ]);
  writeFileSync(join(s.tab, "agent-buy-box.md"), file("Featured offer"));
  await eventually(() => told.length, (n) => n === 3);
  expect(told[2]).toEqual({ version: 1, agent: "buy-box", helper: { title: { zh: "Featured offer", en: "Featured offer" }, face: 4 } });
  // A helper paused is said to be, and said again once it is not.
  const card = join(s.tab, "20261214-080000-buy-box-subagent-r1.md");
  const run = (state: string) => `---\nkind: "helper"\nagent: "buy-box"\ntitle: "x"\nface: 4\nstate: "${state}"\nat: "2026-12-14T08:00:00.000Z"\nrun: "r1"\n---\n\nx\n`;
  writeFileSync(card, run("paused"));
  await eventually(() => told.length, (n) => n === 4);
  expect(told[3]).toEqual({ version: 1, agent: "buy-box", helper: { title: { zh: "Featured offer", en: "Featured offer" }, face: 4, paused: true } });
  writeFileSync(card, run("done"));
  await eventually(() => told.length, (n) => n === 5);
  expect(told[4]).toEqual(told[2]);
  // A file the helpers' tab gains that changes no helper tells nothing.
  writeFileSync(join(s.tab, "notes.md"), "# mine\n");
  await new Promise((done) => setTimeout(done, 300));
  expect(told).toHaveLength(5);
  // cx-schedule's own channel hears the same facts, under the helper that runs its task.
  expect(toldSchedule).toEqual(told.map((one) => { const { agent, ...rest } = one as { agent: string }; return { ...rest, by: agent }; }));
});

it("tells cx the run of the card a seller's message was written on, read from the board's own mark, where two cards bear one name", () => {
  const s = session();
  s.start();
  mkdirSync(s.tab, { recursive: true });
  const at = (file: string, run: string, name: string, state: "working" | "done") => writeFileSync(join(s.tab, file), cardText({ file, name, face: 0, state, at: T0, run, task: "t" }));
  at("20261105-093000-subagent-run-old.md", "run-old", "Same", "done");
  at("20261105-093100-subagent-run-new.md", "run-new", "Same", "working");
  at("20261105-093200-subagent-run-odd.md", "run-odd", "a *b* @c\n<i>", "working");
  const said = (words: string, card: string | undefined, timestamp: number) => ({ role: "user", timestamp, content: card === undefined ? words : `${words}\n\n<board from="${TAB}" card="${card.replaceAll("&", "&amp;").replaceAll("\"", "&quot;")}"></board>` });
  const read = s.context([
    said("**@Same** first", "20261105-093000-subagent-run-old.md", 1),
    said("**@Same** second", "20261105-093100-subagent-run-new.md", 1),
    said("**@a *b* @c <i>** third", "20261105-093200-subagent-run-odd.md", 2),
    said("**@Same** typed, not from a card", undefined, 3),
    { role: "user", timestamp: 4, content: `**@Same** from another tab\n\n<board from="待办" card="20261105-093000-subagent-run-old.md"></board>` },
  ]).map((one) => String(one["content"]).split("\n\n").at(-1));
  expect(read).toEqual([
    "(The card “Same” on the seller's board is the helper helper.)",
    "(The card “Same” on the seller's board is the helper helper.)",
    "(The card “a *b* @c <i>” on the seller's board is the helper helper.)",
    "**@Same** typed, not from a card",
    `<board from="待办" card="20261105-093000-subagent-run-old.md"></board>`,
  ]);
});

it("reads a card with no state as done, as the page does: a press it cannot do writes it back done, not at work", () => {
  const s = session();
  s.start();
  const file = "20261105-093000-subagent-run-bare.md";
  const text = cardText({ file, name: "bare", face: 0, state: "done", at: T0, run: "run-bare", task: "t" }).replace(/^state: .*\n/m, "").replace(/\n---\n/, `\npress: "pause"\n---\n`);
  writeFileSync(join(s.tab, file), text);
  s.start();
  expect(s.card(file)).toMatchObject({ state: "done" });
  expect(readFileSync(join(s.tab, file), "utf8")).not.toMatch(/^press: /m);
});

it("draws a card from any source of runs: its start, its tools' calls, a press and its end", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "cx-subagents-runs-"));
  scratches.push(cwd);
  mkdirSync(join(cwd, "board", "acct_1"), { recursive: true });
  const tab = join(cwd, "board", "acct_1", TAB);
  const handlers = new Map<string, Handler[]>();
  const pi = { on: (name: string, handler: Handler) => { handlers.set(name, [...(handlers.get(name) ?? []), handler]); }, events: { on: () => () => undefined, emit: () => undefined }, sendMessage: (message: { content: string }, how: unknown) => { told.push([message.content, how]); } } as unknown as ExtensionAPI;
  const told: unknown[] = [];
  let start: ((run: RunStarted) => void) | undefined;
  let end: ((run: RunEnded) => void) | undefined;
  let heard: ((event: ToolEvent) => void) | undefined;
  const pressed: string[] = [];
  const runs: Runs = {
    onStarted: (listener) => { start = listener; },
    onEnded: (listener) => { end = listener; },
    follow: (_run, _dir, listener) => { heard = listener; },
    folder: () => ({ cut: false }),
    pause: async (run) => { pressed.push(`pause ${run}`); return true; },
    stop: async () => false,
    resume: async (run) => { pressed.push(`resume ${run}`); return true; },
  };
  const before = process.env["CX_PERSON_FACTS"];
  delete process.env["CX_PERSON_FACTS"];
  sessions.push(() => { if (before !== undefined) process.env["CX_PERSON_FACTS"] = before; });
  boardCards(pi, { now: () => T0, runs });
  for (const handler of handlers.get("session_start") ?? []) handler({ type: "session_start" }, { cwd });

  start!({ run: "r1", at: T0, dir: join(cwd, "r1"), agent: "helper", task: "Three titles\nWrite three titles." });
  const name = readdirSync(tab).find((one) => one.endsWith("-subagent-r1.md"))!;
  const card = () => readCard(name, readFileSync(join(tab, name), "utf8"))!;
  expect(card()).toMatchObject({ agent: "helper", name: "Three titles", state: "working", run: "r1", dir: join(cwd, "r1") });

  heard!({ phase: "start", id: "c1", name: "write", args: { path: "titles.md" } });
  heard!({ phase: "end", id: "c1", name: "write", isError: false });
  heard!({ phase: "start", id: "c2", name: "contact_supervisor", args: { reason: "need_decision" } });
  expect(card()).toMatchObject({ files: ["titles.md"], state: "waiting" });
  heard!({ phase: "end", id: "c2", name: "contact_supervisor" });
  expect(card().state).toBe("working");

  writeFileSync(join(tab, name), readFileSync(join(tab, name), "utf8").replace("---\n\n", "press: \"pause\"\n---\n\n"));
  for (const handler of handlers.get("session_start") ?? []) handler({ type: "session_start" }, { cwd });
  await eventually(() => pressed, (all) => all.length > 0);
  expect(pressed).toEqual(["pause r1"]);

  // 继续 is done once, looked at again before the run has started, and told to cx without a turn.
  end!({ run: "r1", state: "paused", at: T0 + 30_000, reports: [] });
  writeFileSync(join(tab, name), readFileSync(join(tab, name), "utf8").replace("---\n\n", "press: \"resume\"\n---\n\n"));
  for (let look = 0; look < 2; look += 1) { for (const handler of handlers.get("session_start") ?? []) handler({ type: "session_start" }, { cwd }); await new Promise((done) => setTimeout(done, 50)); }
  expect(pressed).toEqual(["pause r1", "resume r1"]);
  expect(card()).toMatchObject({ state: "working", since: T0 });
  expect(card().press).toBeUndefined();
  expect(told).toEqual([["The seller let helper go on, and it is 正在处理 again.", { triggerTurn: false }]]);

  end!({ run: "r1", state: "done", at: T0 + 90_000, reports: [join(cwd, "out", "titles-report.md")] });
  expect(card()).toMatchObject({ state: "done", took: 120, files: ["out/titles-report.md", "titles.md"] });
});

it("loads as pi loads it: the default export takes pi's events, and draws nothing in a helper's own pi", () => {
  const seen: string[] = [];
  const pi = { on: (name: string) => seen.push(name), events: { on: (name: string) => seen.push(name) } } as unknown as ExtensionAPI;
  boardCardsDefault(pi);
  expect(seen.sort()).toEqual([HELPER_NAME, WHOSE, "agent_end", "context", "session_shutdown", "session_shutdown", "session_start", "session_start", "tool_call"].sort());
  seen.length = 0;
  process.env["PI_SUBAGENT_CHILD"] = "1";
  try { boardCardsDefault(pi); } finally { delete process.env["PI_SUBAGENT_CHILD"]; }
  expect(seen).toEqual([]);
});

const todo = (tasks: unknown[], more: Record<string, unknown> = {}) => ({ content: [{ type: "text", text: "ok" }], details: { action: "clear", params: {}, tasks, nextId: tasks.length + 1, ...more } });

it("puts the report a finished run made first among its files, each once", () => {
  const report = "/tenant/.pi/cx-helpers/runs/run-1/result.md";
  expect(withReport(["notes.md"], [report], "/tenant")).toEqual({ files: [".pi/cx-helpers/runs/run-1/result.md", "notes.md"] });
  expect(withReport([".pi/cx-helpers/runs/run-1/result.md"], [report], "/tenant")).toEqual({ files: [".pi/cx-helpers/runs/run-1/result.md"] });
  expect(withReport(["notes.md"], [], "/tenant")).toEqual({ files: ["notes.md"] });
  expect(withReport(undefined, [], "/tenant")).toEqual({});
});

it("puts a helper's steps on its card as each `todo` call ends well, and keeps them through its file and at its end", async () => {
  const s = session();
  s.start();
  const run = s.run("run-1");
  const card = () => s.card(FILE);
  const call = (id: string, result: unknown, isError = false, toolName = "todo") => {
    run.event({ type: "tool_execution_start", toolCallId: id, toolName, args: {} });
    run.event({ type: "tool_execution_end", toolCallId: id, toolName, result, isError });
  };
  call("t1", todo([{ id: 1, subject: "Read", status: "in_progress" }, { id: 2, subject: "Write", status: "pending" }]));
  await eventually(card, (one) => one?.steps?.length === 2);
  expect(card()?.steps).toEqual([{ words: "Read", state: "now" }, { words: "Write", state: "todo" }]);
  // A refused call, an error, and another tool's result leave them as they are.
  call("t2", todo([], { error: "bad" }));
  call("t3", todo([{ id: 1, subject: "Lost", status: "pending" }]), true);
  call("t4", todo([{ id: 1, subject: "Other", status: "pending" }]), false, "bash");
  // The log is read in order: once a later call's file is on the card, the three before it were read.
  run.event({ type: "tool_execution_start", toolCallId: "w1", toolName: "write", args: { path: "out.md" } });
  run.event({ type: "tool_execution_end", toolCallId: "w1", toolName: "write", result: {}, isError: false });
  await eventually(card, (one) => one?.files?.length === 1);
  expect(card()?.steps).toEqual([{ words: "Read", state: "now" }, { words: "Write", state: "todo" }]);
  call("t5", todo([{ id: 1, subject: "Read", status: "completed" }, { id: 2, subject: "Write", status: "in_progress" }]));
  await eventually(card, (one) => one?.steps?.[0]?.state === "done");
  s.end("run-1", "done", T0 + 1000);
  expect([card()?.state, card()?.steps]).toEqual(["done", [{ words: "Read", state: "done" }, { words: "Write", state: "now" }]]);
  // An empty list writes no line.
  expect(cardText({ file: "x.md", name: "x", face: 0, state: "working", at: T0, run: "x", task: "t", steps: [] })).not.toMatch(/^steps:/m);
});

it("begins a new stretch's steps with none of the last one's, though the helper's list holds them still, but for one it takes up again", () => {
  const list = (action: string, params: Record<string, unknown>, subjects: readonly string[]) => todo(subjects.map((subject, n) => ({ id: n + 1, subject, status: "pending" })), { action, params });
  const read = (...calls: ReturnType<typeof todo>[]) => { const old = oldSteps(); return calls.map((call) => stepsOf(call, old(call))?.map((one) => one.words)).at(-1); };
  const before = ["Old A", "Old B"], both = list("create", { tasks: [{}, {}] }, [...before, "New C", "New D"]);
  expect(read(both)).toEqual(["New C", "New D"]);
  expect(read(list("create", {}, [...before, "New C"]), list("create", {}, [...before, "New C", "New D"]))).toEqual(["New C", "New D"]);
  expect(read(list("list", {}, before), both)).toEqual(["New C", "New D"]);
  expect(read(both, list("update", { id: 2 }, [...before, "New C", "New D"]))).toEqual(["Old B", "New C", "New D"]);
  // A refused first call says nothing of what was there; a cleared list counts from 1 again.
  expect(read(todo([], { error: "bad", action: "create" }), both)).toEqual(["New C", "New D"]);
  expect(read(list("list", {}, before), todo([]), list("create", {}, ["New"]))).toEqual(["New"]);
});

it("leaves every other file and folder in the tab as it is when a session starts, a task's copy of an earlier version's too, and draws none as work", () => {
  const s = session();
  mkdirSync(join(s.tab, "task-august.md"), { recursive: true });
  const files = { "task-t1.md": '---\nkind: "task"\ntype: "schedule"\nid: "t1"\nname: "x"\nrunner: "de-ads"\n---\n', "task-prices.md": "Check the prices.", "notes.md": "x" };
  for (const [name, text] of Object.entries(files)) writeFileSync(join(s.tab, name), text);
  s.start();
  expect(readdirSync(s.tab).sort()).toEqual([...Object.keys(files), "task-august.md"].sort());
  expect(Object.keys(files).map((name) => readFileSync(join(s.tab, name), "utf8"))).toEqual(Object.values(files));
  expect(cardsIn(dirname(s.tab))).toEqual([]);
});

it("tells cx which helper a message written on a helper's own card means", () => {
  const s = session();
  s.start();
  writeFileSync(join(s.tab, "agent-de-ads.md"), `---\nkind: "agent"\nagent: "de-ads"\ntitle: "德国站广告"\nface: 0\n---\n`);
  const from = (file: string) => String(s.context([{ role: "user", timestamp: 7, content: `How is it?\n\n<board from="helpers" card="${file}"></board>` }])[0]!["content"]).split("\n\n").at(-1);
  expect(from("agent-de-ads.md")).toBe("(The card “德国站广告” on the seller's board is the helper de-ads.)");
});

it("marks a helper's file with the plugin that brings it as work of its starts, and leaves the mark once the plugin is gone", () => {
  const s = session();
  const agent = mkdtempSync(join(tmpdir(), "cx-agent-")), pkg = join(agent, "cx-guard"), kept = process.env["PI_CODING_AGENT_DIR"];
  onTestFinished(() => { if (kept === undefined) delete process.env["PI_CODING_AGENT_DIR"]; else process.env["PI_CODING_AGENT_DIR"] = kept; rmSync(agent, { recursive: true, force: true }); });
  process.env["PI_CODING_AGENT_DIR"] = agent;
  mkdirSync(join(pkg, "agents"), { recursive: true });
  writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "cx-guard", "pi-subagents": { agents: ["./agents"] } }));
  writeFileSync(join(pkg, "agents", "guard.md"), "---\nname: guard\ndescription: Guards\n---\nGuard.\n");
  s.start();
  for (const name of ["guard", "mine"]) writeFileSync(join(s.tab, `agent-${name}.md`), `---\nkind: "agent"\nagent: "${name}"\ntitle: "x"\nface: 0\n---\n`);
  writeFileSync(join(agent, "settings.json"), JSON.stringify({ packages: [pkg] }));
  s.start();
  s.run("run-1", { agent: "guard" });
  s.run("run-2", { agent: "mine" });
  expect([pluginOf(s.tab, "guard"), pluginOf(s.tab, "mine")]).toEqual(["cx-guard", undefined]);
  writeFileSync(join(agent, "settings.json"), JSON.stringify({ packages: [] }));
  s.start();
  s.run("run-3", { agent: "guard" });
  expect(pluginOf(s.tab, "guard")).toBe("cx-guard");
});

it("says whose a conversation is: a helper's of this person, by its name, title and face, and nobody's else", () => {
  const s = session();
  s.bus.emit(HELPER_NAME, { agent: "guard", title: { zh: "守护", en: "Guard" } });
  s.start();
  for (const [key, id] of [["guard@acct_1", "talk-1"], ["guard@acct_2", "talk-2"]] as const) {
    mkdirSync(join(s.root, "helpers", key), { recursive: true });
    writeFileSync(join(s.root, "helpers", key, "id"), id);
  }
  const whose = (id: string): unknown => { let one: unknown; s.bus.emit(WHOSE, { id, is: (helper: unknown) => { one = helper; } }); return one; };
  expect(whose("talk-1")).toEqual({ agent: "guard", title: { zh: "守护", en: "Guard" }, face: expect.any(Number) });
  expect(whose("talk-2")).toBeUndefined();
  expect(whose("cx-own")).toBeUndefined();
});

it("starts no work of a helper named by a plugin that was removed before its first work, its files still there or gone, and lists it no more", () => {
  const s = session(), agent = mkdtempSync(join(tmpdir(), "cx-agent-")), kept = process.env["PI_CODING_AGENT_DIR"];
  onTestFinished(() => { if (kept === undefined) delete process.env["PI_CODING_AGENT_DIR"]; else process.env["PI_CODING_AGENT_DIR"] = kept; rmSync(agent, { recursive: true, force: true }); });
  process.env["PI_CODING_AGENT_DIR"] = agent;
  const cwd = join(s.root, "..", ".."), pkg = join(cwd, ".pi", "npm", "node_modules", "cx-guard"), settings = join(cwd, ".pi", "settings.json");
  mkdirSync(join(pkg, "agents"), { recursive: true });
  writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "cx-guard", "pi-subagents": { agents: ["./agents"] } }));
  writeFileSync(join(pkg, "agents", "guard.md"), "---\nname: guard\ndescription: Guards\n---\nGuard.\n");
  writeFileSync(settings, JSON.stringify({ packages: ["npm:cx-guard"] }));
  s.bus.emit(HELPER_NAME, { agent: "guard", title: { zh: "守护", en: "Guard" } });
  s.start();
  expect(helperNames(cwd, "acct_1")).toContain("guard");
  writeFileSync(settings, JSON.stringify({ packages: [] }));
  const refused = () => { expect(start({ cwd, agent: "guard", task: "Check.", key: "t1", owner: "acct_1" })).toMatchObject({ ok: false }); expect(helperNames(cwd, "acct_1")).not.toContain("guard"); };
  refused();
  rmSync(pkg, { recursive: true });
  refused();
});

it("lists a stretch's pieces by their own titles where they have one, and keeps their words whole", async () => {
  const s = session();
  s.start();
  s.run("run-1", { task: "Rivals\nCompare." });
  const dir = folderOf(s.root, "run-1");
  put(dir, { kind: "piece", text: "Rivals\nCompare." }, 1);
  put(dir, { kind: "piece", text: "Check my store.", title: "Buy Box 看护" }, 2);
  writeStatus(dir, { pieces: 2 });
  await eventually(() => s.card(FILE)?.pieces, (pieces) => pieces?.length === 2);
  expect(s.card(FILE)).toMatchObject({ pieces: ["Rivals", "Buy Box 看护"], task: "Rivals\nCompare.\n\nCheck my store." });
});

it("keeps a helper's steps when it goes on, paused, done or failed, until it lists its steps again", async () => {
  for (const ended of ["done", "failed", "paused"] as const) {
    const s = session();
    s.start();
    const run = s.run("run-1");
    run.event({ type: "tool_execution_start", toolCallId: "t0", toolName: "todo", args: {} });
    run.event({ type: "tool_execution_end", toolCallId: "t0", toolName: "todo", result: todo([{ id: 1, subject: "Read", status: "completed" }, { id: 2, subject: "Write", status: "in_progress" }]), isError: false });
    await eventually(() => s.card(FILE)?.steps, (steps) => steps?.length === 2);
    s.end("run-1", ended, T0 + 1000);
    s.again("run-1", T0 + 60_000);
    expect([ended, s.card(FILE)?.state, s.card(FILE)?.run, s.card(FILE)?.steps]).toEqual([ended, "working", "run-1", [{ words: "Read", state: "done" }, { words: "Write", state: "now" }]]);
    run.event({ type: "tool_execution_start", toolCallId: "t1", toolName: "todo", args: {} });
    run.event({ type: "tool_execution_end", toolCallId: "t1", toolName: "todo", result: todo([{ id: 1, subject: "Add Japan", status: "in_progress" }]), isError: false });
    expect(await eventually(() => s.card(FILE)?.steps, (steps) => steps?.length === 1)).toEqual([{ words: "Add Japan", state: "now" }]);
  }
});

it("names as starter the person whose pi writes a helper's card, on every write, whatever id the card held", () => {
  const s = session(["acct-ann"]);
  s.start();
  s.run("run-1");
  const file = join(s.tab, FILE);
  // The card as an import or a hand left it, naming another member.
  writeFileSync(file, readFileSync(file, "utf8").replace('startedBy: "acct-ann"', 'startedBy: "acct-bob"'));
  expect(s.card(FILE)?.startedBy).toBe("acct-bob");
  s.end("run-1", "done", T0 + 1000);
  expect([s.card(FILE)?.state, s.card(FILE)?.startedBy]).toEqual(["done", "acct-ann"]);
});

it("names a helper as the package that brings it says on the bus, heard before or after the session's start, and at its job's start", () => {
  const s = session();
  const title = { zh: "Buy Box 帮手", en: "Buy Box helper" };
  // Heard before this package's start: the file is made at the start, so the card stands before the helper's first job.
  s.bus.emit(HELPER_NAME, { agent: "buy-box", title });
  s.start();
  expect(s.helper("buy-box")).toMatch(/^title: {"zh":"Buy Box 帮手","en":"Buy Box helper"}$/m);
  // A file written with the bare name at a job's start takes the name when it is heard.
  s.run("run-1", { agent: "guard" });
  expect(s.helper("guard")).toMatch(/^title: "guard"$/m);
  s.bus.emit(HELPER_NAME, { agent: "guard", title: { zh: "守护", en: "Guard" } });
  expect(s.helper("guard")).toMatch(/^title: {"zh":"守护","en":"Guard"}$/m);
  // One with no name in both languages is not heard.
  s.bus.emit(HELPER_NAME, { agent: "late", title: { zh: "迟到" } });
  s.run("run-2", { agent: "late" });
  expect(s.helper("late")).toMatch(/^title: "late"$/m);
});

it("titles a job a scheduled task started with the task's name; one with no name given keeps the task's first line, as one cx hands out does", () => {
  const s = session();
  s.start();
  s.run("run-1", { agent: "buy-box", task: "Buy Box check of B0EXAMPLE1.\nSay who holds it.", title: "Buy Box guard" });
  s.clock.at += 1000;
  s.run("run-2", { agent: "buy-box", task: "Buy Box check of B0EXAMPLE2.\nSay who holds it." });
  s.clock.at += 1000;
  s.run("run-3", { agent: "helper", task: "Compare rivals' titles.\nList three." });
  const names = Object.fromEntries(s.files().map((file) => [s.card(file)!.run, s.card(file)!.name]));
  expect(names).toEqual({ "run-1": "Buy Box guard", "run-2": "Buy Box check of B0EXAMPLE2.", "run-3": "Compare rivals' titles." });
});

it("keeps the title a seller gave a card when its run starts again", () => {
  const s = session();
  s.start();
  s.run("run-1", { agent: "buy-box", task: "Buy Box check of B0EXAMPLE1." });
  const [file] = s.files();
  writeFileSync(join(s.tab, file!), readFileSync(join(s.tab, file!), "utf8").replace(/^title: .*$/m, `title: ${JSON.stringify("My guard")}`));
  s.end("run-1", "paused", T0 + 1000);
  s.again("run-1", T0 + 2000);
  expect(s.card(file!)).toMatchObject({ run: "run-1", name: "My guard", state: "working" });
});

it("reads a helper's steps from rpiv-todo's whole list, in its order: done, in work, not started; a deleted or empty one left out", () => {
  expect(stepsOf(todo([
    { id: 1, subject: "Read the reviews", status: "completed" },
    { id: 2, subject: "Compare prices\nby country", activeForm: "Comparing prices", status: "in_progress" },
    { id: 3, subject: "Old idea", status: "deleted" },
    { id: 4, subject: "  ", status: "pending" },
    { id: 5, subject: "Write the report", status: "pending" },
    { id: 6, subject: "x".repeat(300), status: "pending" },
  ]))).toEqual([
    { words: "Read the reviews", state: "done" },
    { words: "Compare prices", state: "now" },
    { words: "Write the report", state: "todo" },
    { words: `${"x".repeat(199)}…`, state: "todo" },
  ]);
  expect(stepsOf(todo([]))).toEqual([]);
  // A refused call, or a result with no list, changes nothing.
  expect(stepsOf(todo([{ id: 1, subject: "a", status: "pending" }], { error: "id 9 not found" }))).toBeUndefined();
  expect(stepsOf({ content: [] })).toBeUndefined();
  expect(stepsOf(undefined)).toBeUndefined();
});

it("keeps the first steps while they fit their bound", () => {
  const steps = stepsOf(todo(Array.from({ length: 100 }, (_, n) => ({ id: n + 1, subject: `step ${n} ${"y".repeat(180)}`, status: "pending" }))))!;
  expect(steps.length).toBeGreaterThan(20);
  expect(steps.length).toBeLessThan(100);
  expect(steps[0]!.words.startsWith("step 0 ")).toBe(true);
  expect(Buffer.byteLength(JSON.stringify(steps))).toBeLessThanOrEqual(STEPS_MAX_BYTES);
});

it("puts a job that started and ended between two looks on a card named by its task, ended", () => {
  const s = session();
  s.start();
  const dir = folderOf(s.root, "run-q");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "job.json"), JSON.stringify({ run: "run-q", agent: "helper", task: "Quick look at the US titles" }));
  writeStatus(dir, { run: "run-q", agent: "helper", owner: basename(s.person), state: "queued", askedAt: T0 });
  s.look();
  writeStatus(dir, { state: "done", startedAt: T0 + 100, firstAt: T0 + 100, endedAt: T0 + 900 });
  s.look();
  const [file, ...more] = s.files();
  expect(more).toEqual([]);
  expect(s.card(file!)).toMatchObject({ run: "run-q", name: "Quick look at the US titles", state: "done" });
});

it("puts a job no look saw before its end on one card, failed, and draws none for one that ended before the session", () => {
  const s = session();
  const ended = (run: string, task: string): void => {
    const dir = folderOf(s.root, run);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "job.json"), JSON.stringify({ run, agent: "helper", task }));
    writeStatus(dir, { run, agent: "helper", owner: basename(s.person), state: "failed", startedAt: T0 + 100, firstAt: T0 + 100, endedAt: T0 + 900 });
  };
  ended("run-old", "An old one");
  s.start();
  s.look();
  expect(s.files()).toEqual([]);
  ended("run-new", "Shorter, please");
  s.look();
  s.look();
  const [file, ...more] = s.files();
  expect(more).toEqual([]);
  expect(s.card(file!)).toMatchObject({ run: "run-new", name: "Shorter, please", state: "failed" });
});

it("puts no card on the board for a job that waited and was ended before it started", () => {
  const s = session();
  s.start();
  const dir = folderOf(s.root, "run-w");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "job.json"), JSON.stringify({ run: "run-w", agent: "pricing", prompt: "Waits behind another" }));
  writeStatus(dir, { run: "run-w", agent: "pricing", owner: basename(s.person), state: "queued", askedAt: T0 });
  s.look();
  writeStatus(dir, { state: "stopped", byUpdate: true, endedAt: T0 + 900 });
  s.look();
  expect(s.files()).toEqual([]);
});

it.each([["new", undefined], ["gone on", 1]])("names both pieces where the board first sees the helper at work with two, a run %s", (_what, earlier) => {
  const s = session();
  s.start();
  const dir = folderOf(s.root, "run-2");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "job.json"), JSON.stringify({ run: "run-2", agent: "helper", task: "First" }));
  if (earlier === undefined) writeStatus(dir, { run: "run-2", agent: "helper", owner: basename(s.person), state: "queued", askedAt: T0 });
  else { writeStatus(dir, { run: "run-2", agent: "helper", owner: basename(s.person), state: "working", startedAt: T0, firstAt: T0, pieces: 1 }); s.look(); writeStatus(dir, { state: "paused", endedAt: T0 + 50 }); }
  s.look();
  put(dir, { kind: "piece", text: "First" }, 1);
  put(dir, { kind: "piece", text: "Second" }, 2);
  writeStatus(dir, { state: "working", startedAt: T0 + 100, firstAt: T0, pieces: 2 });
  s.look();
  const working = s.card(s.files()[0]!)?.pieces;
  writeStatus(dir, { state: "done", endedAt: T0 + 900 });
  s.look();
  expect([working, s.card(s.files()[0]!)?.pieces, s.card(s.files()[0]!)?.state]).toEqual([["First", "Second"], ["First", "Second"], "done"]);
});
