import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { EventEmitter } from "node:events";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { afterEach, expect, it } from "vitest";
import { DUE, DUE_STATE, endState, JOB, RUN, RUN_STATE } from "../extensions/one-job.js";
import { COMPLETE, reportsOf, STARTED } from "../extensions/pi-subagents-runs.js";
import boardCardsDefault, { arrival, boardCards, CARD_MAX_BYTES, cardText, LISTS_MAX_BYTES, personDir, readCard, runFile, STEPS_MAX_BYTES, stepsOf, TAB, withArrival, withReport, type Card } from "../extensions/board-cards.js";
import { HELPER_NAME } from "../extensions/helper-files.js";
import type { RunEnded, Runs, RunStarted, ToolEvent } from "../extensions/runs.js";

const scratches: string[] = [];
const sessions: (() => void)[] = [];
afterEach(() => {
  for (const end of sessions.splice(0)) end();
  for (const scratch of scratches.splice(0)) rmSync(scratch, { recursive: true, force: true });
});

type Handler = (event: Record<string, unknown>, ctx: { cwd: string }) => void;
const T0 = Date.UTC(2026, 10, 5, 9, 30, 0);

/**
 * The extension on a bus of its own, as pi hands it one: pi's events by name, and the session's bus pi-subagents emits on. `facts` is
 * what the computer hands the person's pi (`CX_PERSON_FACTS`), with `BOARD` standing for the board's directory under the session's.
 */
function session(people: readonly string[] = ["acct_1"], facts?: (cwd: string) => string, boot?: string) {
  const cwd = mkdtempSync(join(tmpdir(), "cx-subagents-cards-"));
  scratches.push(cwd);
  for (const person of people) mkdirSync(join(cwd, "board", person), { recursive: true });
  const clock = { at: T0 };
  const handlers = new Map<string, Handler[]>();
  const bus = new EventEmitter();
  const pi = {
    on: (name: string, handler: Handler) => { handlers.set(name, [...(handlers.get(name) ?? []), handler]); },
    events: { on: (channel: string, handler: (data: unknown) => void) => { bus.on(channel, handler); return () => bus.off(channel, handler); }, emit: (channel: string, data: unknown) => bus.emit(channel, data) },
  } as unknown as ExtensionAPI;
  const before = process.env["CX_PERSON_FACTS"];
  if (facts === undefined) delete process.env["CX_PERSON_FACTS"]; else process.env["CX_PERSON_FACTS"] = facts(cwd);
  boardCards(pi, { now: () => clock.at, boot: () => boot });
  const fire = (name: string, event: Record<string, unknown>) => { for (const handler of handlers.get(name) ?? []) handler(event, { cwd }); };
  sessions.push(() => { fire("session_shutdown", { type: "session_shutdown" }); if (before === undefined) delete process.env["CX_PERSON_FACTS"]; else process.env["CX_PERSON_FACTS"] = before; });
  const person = join(cwd, "board", people[0] ?? "none");
  const tab = join(person, TAB);
  return {
    cwd, clock, person, tab,
    start: () => fire("session_start", { type: "session_start", reason: "startup" }),
    call: (toolCallId: string, input: Record<string, unknown>, toolName = "subagent") => fire("tool_call", { type: "tool_call", toolCallId, toolName, input }),
    result: (toolCallId: string) => fire("tool_result", { type: "tool_result", toolCallId }),
    bus,
    fire,
    started: (data: Record<string, unknown>) => bus.emit(STARTED, data),
    complete: (data: Record<string, unknown>) => bus.emit(COMPLETE, data),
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

/** A run's folder as pi-subagents keeps it: its status and the events it appends. */
function runDir(cwd: string, run: string, startedAt?: number) {
  const dir = join(cwd, "runs", run);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "status.json"), JSON.stringify({ runId: run, state: "running", ...(startedAt === undefined ? {} : { startedAt }) }));
  writeFileSync(join(dir, "events.jsonl"), "");
  const log = join(dir, "events.jsonl");
  // macOS's file events can drop a change made just after a watch begins, which inotify on cx's computer does not: the log is touched
  // again a moment later, so the follower hears the line either way.
  const event = (line: Record<string, unknown>) => { appendFileSync(log, `${JSON.stringify(line)}\n`); setTimeout(() => { try { const now = new Date(); utimesSync(log, now, now); } catch { /* gone with its test */ } }, 100); };
  return { dir, event };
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

it("puts a helper in its own tab at its start: at work, the task's first line its name, the first face, the task as its words", () => {
  const s = session();
  s.start();
  s.call("c1", { agent: "helper", task: "\n  Check   the US titles  \nthen the UK." });
  s.started({ id: "run-1", toolCallId: "c1", agent: "helper", asyncDir: "/nowhere/run-1" });
  expect(s.files()).toEqual(["20261105-093000-helper-subagent-run-1.md"]);
  expect(s.card("20261105-093000-helper-subagent-run-1.md")).toEqual({
    file: "20261105-093000-helper-subagent-run-1.md", agent: "helper", name: "Check the US titles", face: 0, state: "working", at: T0, ran: 0, since: T0, run: "run-1", dir: "/nowhere/run-1", startedBy: basename(s.person), task: "\n  Check   the US titles  \nthen the UK.",
  });
  // Nothing goes to the person's to-do places any more.
  expect(readdirSync(s.person)).toEqual([TAB]);
  // Its helper has a file of its own where none stood: its name as pi-subagents knows it, its face, when it came, and no instruction.
  expect(s.helper("helper")).toBe(`---\nkind: "agent"\nagent: "helper"\ntitle: "helper"\nface: 0\nsince: "${new Date(T0).toISOString()}"\n---\n`);
});

it("leaves cx's call as asked, the card keeping the task: a helper's folder is said in the helper", () => {
  const s = session();
  s.start();
  const one = { agent: "helper", task: "Check the US titles." };
  const two = { tasks: [{ agent: "helper", task: "Price A." }, { agent: "helper", task: "Price B." }] };
  s.call("c1", one);
  s.call("c2", two);
  expect([one, two]).toEqual([{ agent: "helper", task: "Check the US titles." }, { tasks: [{ agent: "helper", task: "Price A." }, { agent: "helper", task: "Price B." }] }]);
  s.started({ id: "run-1", toolCallId: "c1" });
  expect(s.card("20261105-093000-helper-subagent-run-1.md")?.task).toBe("Check the US titles.");
  expect(readdirSync(s.cwd)).toEqual(["board"]);
});

it("draws one parallel call as one job of the general helper, its helpers that job's steps by their own tasks, done as each ends well", () => {
  const s = session();
  const tasks = ["Price A.\nIn the US.", "Price B.", "Price C."].map((task) => ({ agent: "helper", task }));
  s.call("c1", { workflow: "parallel", args: { tasks } });
  s.started({ id: "run-w", mode: "workflow", agent: "workflow" });
  tasks.forEach((one, at) => s.call(`c1/${at + 1}`, { workflowRunId: "run-w", key: `task-${at + 1}`, ...one }, "subagent_launch"));
  for (const n of [3, 1, 2]) s.started({ id: `run-${n}`, toolCallId: `own-${n}`, mode: "single", agent: "helper", parentWorkflowRunId: "run-w", workflowKey: `task-${n}` });
  expect(s.files()).toEqual(["20261105-093000-helper-subagent-run-w.md"]);
  const job = () => s.card("20261105-093000-helper-subagent-run-w.md")!;
  expect([job().agent, job().name, job().steps]).toEqual(["helper", "Price A.", [{ words: "Price C.", state: "now" }, { words: "Price A.", state: "now" }, { words: "Price B.", state: "now" }]]);
  s.complete({ id: "run-1", state: "complete", success: true });
  s.complete({ id: "run-3", state: "failed", success: false });
  expect(job().steps).toEqual([{ words: "Price C.", state: "now" }, { words: "Price A.", state: "done" }, { words: "Price B.", state: "now" }]);
  expect(job().state).toBe("working");
});

it("gives each new helper the next face, one after the highest a card or a helper holds, and each job its helper's", () => {
  const s = session();
  for (const [n, [run, agent]] of [["run-a", "a"], ["run-b", "b"], ["run-c", "c"], ["run-d", "a"]].entries()) {
    s.clock.at = T0 + n * 1000;
    s.call(`c${n}`, { agent, task: run });
    s.started({ id: run, toolCallId: `c${n}`, agent });
  }
  expect(s.files().map((name) => [s.card(name)?.agent, s.card(name)?.face])).toEqual([["a", 0], ["b", 1], ["c", 2], ["a", 0]]);
  // A helper whose own package wrote its file keeps the face it was given there.
  writeFileSync(join(s.tab, "agent-buy-box.md"), '---\nkind: "agent"\nagent: "buy-box"\ntitle: "Buy Box helper"\nface: 7\nsince: "2026-11-20T10:00:00.000Z"\n---\nAsk me first.\n');
  s.clock.at = T0 + 9000;
  s.call("c9", { agent: "buy-box", task: "guard" });
  s.started({ id: "run-g", toolCallId: "c9", agent: "buy-box" });
  expect(s.card("20261105-093009-buy-box-subagent-run-g.md")?.face).toBe(7);
  expect(s.helper("buy-box")).toContain("Ask me first.");
});

it("ends a card as pi-subagents' result says: done with when and how long, at its time limit, stopped, paused, or failed", () => {
  expect(endState({ state: "complete", success: true })).toBe("done");
  expect(endState({ success: true })).toBe("done");
  expect(endState({ state: "failed", timedOut: true })).toBe("timeout");
  expect(endState({ state: "stopped", stopped: true })).toBe("stopped");
  expect(endState({ state: "paused" })).toBe("paused");
  expect(endState({ state: "failed" })).toBe("failed");
  expect(endState({ state: "rejected" })).toBe("failed");
  const s = session();
  s.call("c1", { task: "compare rivals" });
  s.started({ id: "run-1", toolCallId: "c1" });
  s.clock.at = T0 + 300_000;
  s.complete({ id: "run-1", state: "complete", success: true, timestamp: T0 + 245_400, durationMs: 245_400, results: [{ output: "words" }] });
  expect(s.card("20261105-093000-helper-subagent-run-1.md")).toMatchObject({ name: "compare rivals", face: 0, state: "done", at: T0, ended: T0 + 245_400, took: 245, task: "compare rivals" });
});

it("keeps the name the seller wrote on the card, and the card's face, when the package rewrites it", () => {
  const s = session();
  s.call("c1", { task: "compare rivals" });
  s.started({ id: "run-1", toolCallId: "c1" });
  const file = join(s.tab, "20261105-093000-helper-subagent-run-1.md");
  writeFileSync(file, readFileSync(file, "utf8").replace(/^title: .*$/m, `title: ${JSON.stringify("竞品对比")}`));
  s.complete({ id: "run-1", state: "complete", success: true, durationMs: 1000 });
  expect(s.card("20261105-093000-helper-subagent-run-1.md")).toMatchObject({ name: "竞品对比", face: 0, state: "done" });
});

it("says a helper waits for cx's answer while it asks cx, and is at work again once the answer comes", async () => {
  const s = session();
  const run = runDir(s.cwd, "run-1");
  s.call("c1", { task: "compare rivals" });
  s.started({ id: "run-1", toolCallId: "c1", asyncDir: run.dir });
  const state = () => s.card("20261105-093000-helper-subagent-run-1.md")?.state;
  run.event({ type: "tool_execution_start", toolCallId: "t1", toolName: "read", args: { path: "a.csv" } });
  run.event({ type: "tool_execution_end", toolCallId: "t1", toolName: "read" });
  // A word to cx that waits for nothing: a progress note.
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
  // An ask through pi-intercom waits alike.
  run.event({ type: "tool_execution_start", toolCallId: "t4", toolName: "intercom", args: { action: "ask", message: "which store?" } });
  await eventually(state, (one) => one === "waiting");
  s.complete({ id: "run-1", state: "complete", success: true, durationMs: 1000 });
  expect(state()).toBe("done");
  // Its end stops the reading: a line after it changes nothing.
  run.event({ type: "tool_execution_end", toolCallId: "t4", toolName: "intercom" });
  await new Promise((done) => setTimeout(done, 200));
  expect(state()).toBe("done");
});

it("goes on reading a run at work from where its file is when a new session starts", async () => {
  const s = session();
  const run = runDir(s.cwd, "run-1");
  s.call("c1", { task: "compare rivals" });
  s.started({ id: "run-1", toolCallId: "c1", asyncDir: run.dir });
  // The session ends; pi-subagents' runner goes on, and the next session in the same tree reads the run its card names.
  for (const end of sessions.splice(0)) end();
  const handlers = new Map<string, Handler[]>();
  boardCards({ on: (name: string, handler: Handler) => handlers.set(name, [...(handlers.get(name) ?? []), handler]), events: { on: () => () => {}, emit: () => true } } as unknown as ExtensionAPI);
  const fire = (name: string) => { for (const handler of handlers.get(name) ?? []) handler({ type: name }, { cwd: s.cwd }); };
  fire("session_start");
  sessions.push(() => fire("session_shutdown"));
  run.event({ type: "tool_execution_start", toolCallId: "t1", toolName: "contact_supervisor", args: { reason: "interview_request" } });
  await eventually(() => s.card("20261105-093000-helper-subagent-run-1.md")?.state, (one) => one === "waiting");
});

it("times a run from the start pi-subagents gives it, and runs on while the helper waits for an answer", async () => {
  const s = session();
  const run = runDir(s.cwd, "run-1", T0 - 30_000);
  s.call("c1", { task: "compare rivals" });
  s.started({ id: "run-1", toolCallId: "c1", asyncDir: run.dir });
  const file = "20261105-092930-helper-subagent-run-1.md";
  expect(s.card(file)).toMatchObject({ at: T0 - 30_000, ran: 0, since: T0 - 30_000 });
  s.clock.at = T0 + 90_000;
  run.event({ type: "tool_execution_start", toolCallId: "t1", toolName: "contact_supervisor", args: { reason: "need_decision" } });
  await eventually(() => s.card(file)?.state, (state) => state === "waiting");
  expect(s.card(file)).toMatchObject({ ran: 0, since: T0 - 30_000 });
  s.clock.at = T0 + 600_000;
  run.event({ type: "tool_execution_end", toolCallId: "t1", toolName: "contact_supervisor" });
  await eventually(() => s.card(file)?.state, (state) => state === "working");
  expect(s.card(file)).toMatchObject({ ran: 0, since: T0 - 30_000 });
  s.complete({ id: "run-1", state: "paused", timestamp: T0 + 630_000, durationMs: 655_000 });
  const after = s.card(file)!;
  expect([after.state, after.ran, after.since, after.took]).toEqual(["paused", 660, undefined, 660]);
});

it("goes on from what a helper's earlier runs took when it is continued, so a helper continued twice is done after its three runs' time", () => {
  const s = session();
  s.start();
  const file = "20261105-093000-helper-subagent-run-1.md";
  s.call("c1", { task: "compare rivals" });
  s.started({ id: "run-1", toolCallId: "c1", asyncDir: runDir(s.cwd, "run-1", T0).dir });
  s.complete({ id: "run-1", state: "complete", timestamp: T0 + 100_000, durationMs: 96_000 });
  s.result("c1");
  expect(s.card(file)).toMatchObject({ state: "done", ended: T0 + 100_000, took: 100, ran: 100 });
  for (const [n, start, ms, took] of [[2, T0 + 3_600_000, 50_000, 150], [3, T0 + 7_200_000, 30_000, 180]] as const) {
    s.call(`c${n}`, { action: "resume", id: `run-${n - 1}`, message: "go on" });
    s.started({ id: `run-${n}`, asyncDir: runDir(s.cwd, `run-${n}`, start).dir });
    expect(s.card(file)).toMatchObject({ state: "working", run: `run-${n}`, at: T0, ran: took - ms / 1000, since: start });
    s.complete({ id: `run-${n}`, state: "complete", timestamp: start + ms, durationMs: ms - 4_000 });
    s.result(`c${n}`);
    expect(s.card(file)).toMatchObject({ state: "done", took, ran: took });
  }
});

it("counts a run from its launch to its result's own end, so a pause after ten seconds never shows less when the runner started later", () => {
  const s = session();
  s.start();
  const file = "20261105-093000-helper-subagent-run-1.md";
  // pi-subagents writes the launch's start before it announces the run; its runner starts five seconds later and times itself from there.
  s.call("c1", { task: "compare rivals" });
  s.started({ id: "run-1", toolCallId: "c1", asyncDir: runDir(s.cwd, "run-1", T0).dir });
  s.clock.at = T0 + 10_000;
  const live = s.card(file)!;
  expect((s.clock.at - live.since!) / 1000).toBe(10);
  // Paused at ten seconds; the runner ends a second later, its own duration six seconds; the result reaches the package later still.
  s.clock.at = T0 + 40_000;
  s.complete({ id: "run-1", state: "paused", timestamp: T0 + 11_000, durationMs: 6_000 });
  expect(s.card(file)).toMatchObject({ state: "paused", ended: T0 + 11_000, took: 11, ran: 11 });
  s.call("c2", { action: "resume", id: "run-1", message: "go on" });
  s.started({ id: "run-2", asyncDir: runDir(s.cwd, "run-2", T0 + 60_000).dir });
  expect(s.card(file)).toMatchObject({ state: "working", ran: 11, since: T0 + 60_000 });
});

it("marks off a card at work whose run's folder outlived the stop on the disk, its status still at work under another boot, and keeps it off at the end pi-subagents then gives it", () => {
  const s = session(["acct_1"], undefined, "boot-now");
  const status = (run: string, state: string, bootId?: string) => {
    const dir = join(s.cwd, "runs", run);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "status.json"), JSON.stringify({ runId: run, state, ...(bootId === undefined ? {} : { bootId }) }));
    return dir;
  };
  const cases = [["cut", "running", "boot-before"], ["queued", "queued", "boot-before"], ["here", "running", "boot-now"], ["unknown", "running", undefined], ["ended-unheard", "complete", "boot-before"]] as const;
  for (const [n, [name, state, bootId]] of cases.entries()) {
    s.call(`c${n}`, { task: name });
    s.started({ id: `run-${name}`, toolCallId: `c${n}`, asyncDir: status(`run-${name}`, state, bootId) });
    s.result(`c${n}`);
    s.clock.at += 1000;
  }
  s.start();
  const states = () => s.files().map((name) => [s.card(name)?.name, s.card(name)?.state]);
  expect(states()).toEqual([["cut", "off"], ["queued", "off"], ["here", "working"], ["unknown", "working"], ["ended-unheard", "done"]]);
  // pi-subagents reconciles the cut run as failed, and that end reaches the package.
  s.complete({ id: "run-cut", state: "failed", success: false, durationMs: 10 });
  s.complete({ id: "run-ended-unheard", state: "complete", success: true, durationMs: 10 });
  expect(states()).toEqual([["cut", "off"], ["queued", "off"], ["here", "working"], ["unknown", "working"], ["ended-unheard", "done"]]);
});

it("marks off, when a session starts, a card at work whose run's folder went with cx's computer, and only that one", () => {
  const s = session();
  const kept = runDir(s.cwd, "run-kept");
  s.call("c1", { task: "kept" });
  s.started({ id: "run-kept", toolCallId: "c1", asyncDir: kept.dir });
  s.result("c1");
  s.clock.at += 1000;
  s.call("c2", { task: "lost" });
  s.started({ id: "run-lost", toolCallId: "c2", asyncDir: join(s.cwd, "runs", "run-lost") });
  s.result("c2");
  s.clock.at += 1000;
  s.call("c3", { task: "ended" });
  s.started({ id: "run-ended", toolCallId: "c3", asyncDir: join(s.cwd, "runs", "run-ended") });
  s.complete({ id: "run-ended", state: "complete", success: true, durationMs: 10 });
  s.start();
  expect(s.files().map((name) => [s.card(name)?.name, s.card(name)?.state])).toEqual([["kept", "working"], ["lost", "off"], ["ended", "done"]]);
});

it("writes on the board the computer names for the asker, where it holds several people's, and on none where nothing names one", () => {
  const unnamed = session(["acct_1", "acct_2"]);
  unnamed.call("c1", { task: "no board named" });
  unnamed.started({ id: "run-1", toolCallId: "c1" });
  expect(["acct_1", "acct_2"].map((person) => readdirSync(join(unnamed.cwd, "board", person)))).toEqual([[], []]);
  const named = session(["acct_1", "acct_2"], (cwd) => `The person in this session is acct_2. Their board directory is ${join(cwd, "board", "acct_2")}/.`);
  named.call("c1", { task: "the asker's" });
  named.started({ id: "run-1", toolCallId: "c1" });
  expect(readdirSync(join(named.cwd, "board", "acct_2", TAB))).toEqual(["20261105-093000-helper-subagent-run-1.md", "agent-helper.md"]);
  expect(readdirSync(join(named.cwd, "board", "acct_1"))).toEqual([]);
  expect(personDir("/tenant", "The person in this session is acct_9. Their board directory is /tenant/board/acct_9/.")).toBe("/tenant/board/acct_9");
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

it("lists what a helper wrote and read as each of the four tools' calls ends well, each once, first first, while it works", async () => {
  const s = session();
  const run = runDir(s.cwd, "run-1");
  s.call("c1", { task: "compare rivals" });
  s.started({ id: "run-1", toolCallId: "c1", asyncDir: run.dir });
  const card = () => s.card("20261105-093000-helper-subagent-run-1.md");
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
  s.complete({ id: "run-1", state: "stopped", stopped: true, durationMs: 1000 });
  expect([card()?.state, card()?.files, card()?.reads?.length]).toEqual(["stopped", ["reports/rivals.md", "reports/prices.csv"], 3]);
});

it("reads the run's log once more at its end, so a call that ended just before is on the card", () => {
  const s = session();
  const run = runDir(s.cwd, "run-1");
  s.call("c1", { task: "compare rivals" });
  s.started({ id: "run-1", toolCallId: "c1", asyncDir: run.dir });
  run.event({ type: "tool_execution_start", toolCallId: "t1", toolName: "write", args: { path: "out.md" } });
  run.event({ type: "tool_execution_end", toolCallId: "t1", toolName: "write", isError: false });
  s.complete({ id: "run-1", state: "complete", success: true, durationMs: 1000 });
  expect(s.card("20261105-093000-helper-subagent-run-1.md")).toMatchObject({ state: "done", files: ["out.md"] });
});

it("takes from the helper's session file what it wrote and read after its log stopped at its bound", () => {
  const s = session();
  const run = runDir(s.cwd, "run-1");
  s.call("c1", { task: "compare rivals" });
  s.started({ id: "run-1", toolCallId: "c1", asyncDir: run.dir });
  run.event({ type: "tool_execution_start", toolCallId: "t1", toolName: "write", args: { path: "first.md" } });
  run.event({ type: "tool_execution_end", toolCallId: "t1", toolName: "write" });
  run.event({ type: "subagent.events.truncated", maxBytes: 52428800 });
  const said = (message: Record<string, unknown>) => JSON.stringify({ type: "message", message });
  const sessionFile = join(run.dir, "child.jsonl");
  writeFileSync(sessionFile, [
    JSON.stringify({ type: "session", cwd: s.cwd }),
    said({ role: "assistant", content: [{ type: "toolCall", id: "t1", name: "write", arguments: { path: "first.md" } }, { type: "toolCall", id: "t2", name: "write", arguments: { path: "late.md" } }] }),
    said({ role: "toolResult", toolCallId: "t1", toolName: "write", isError: false }),
    said({ role: "toolResult", toolCallId: "t2", toolName: "write", isError: false }),
    said({ role: "assistant", content: [{ type: "toolCall", id: "t3", name: "fetch_content", arguments: { url: "https://example.com/a" } }, { type: "toolCall", id: "t4", name: "write", arguments: { path: "failed.md" } }] }),
    said({ role: "toolResult", toolCallId: "t3", toolName: "fetch_content", isError: false }),
    said({ role: "toolResult", toolCallId: "t4", toolName: "write", isError: true }),
  ].join("\n"));
  s.complete({ id: "run-1", state: "complete", success: true, durationMs: 1000, results: [{ sessionFile }] });
  expect(s.card("20261105-093000-helper-subagent-run-1.md")).toMatchObject({ files: ["first.md", "late.md"], reads: ["https://example.com/a"] });
});

it("reads a name whole where a chunk's edge cuts one of its characters", () => {
  const s = session();
  const run = runDir(s.cwd, "run-1");
  // A line long enough that the path's 库 starts one byte before the follower's first 1 MiB chunk ends.
  const start = (pad: string) => `${JSON.stringify({ type: "x", pad })}\n${JSON.stringify({ type: "tool_execution_start", toolCallId: "t1", toolName: "write", args: { path: "reports/库存.md" } })}\n`;
  const at = Buffer.from(start("")).indexOf(Buffer.from("库"));
  writeFileSync(join(run.dir, "events.jsonl"), `${start("a".repeat((1 << 20) - 1 - at))}${JSON.stringify({ type: "tool_execution_end", toolCallId: "t1", toolName: "write" })}\n`);
  expect(readFileSync(join(run.dir, "events.jsonl")).subarray((1 << 20) - 1, (1 << 20) + 2).toString()).toBe("库");
  s.call("c1", { task: "stock" });
  s.started({ id: "run-1", toolCallId: "c1", asyncDir: run.dir });
  expect(s.card("20261105-093000-helper-subagent-run-1.md")?.files).toEqual(["reports/库存.md"]);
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
    { version: 1, agent: "helper", helper: { title: { zh: "通用帮手", en: "General-purpose helper" }, face: 0 } },
  ]);
  writeFileSync(join(s.tab, "agent-buy-box.md"), file("Featured offer"));
  await eventually(() => told.length, (n) => n === 3);
  expect(told[2]).toEqual({ version: 1, agent: "buy-box", helper: { title: { zh: "Featured offer", en: "Featured offer" }, face: 4 } });
  // A file the helpers' tab gains that changes no helper tells nothing.
  writeFileSync(join(s.tab, "notes.md"), "# mine\n");
  await new Promise((done) => setTimeout(done, 300));
  expect(told).toHaveLength(3);
  // cx-schedule's own channel hears the same facts, under the helper that runs its task.
  expect(toldSchedule).toEqual(told.map((one) => { const { agent, ...rest } = one as { agent: string }; return { ...rest, by: agent }; }));
});

it("copies a task a helper runs at the next job asked for and at the end of cx's turn, where the 后台任务 tab came after the session's start", async () => {
  const s = session();
  s.start();
  const tasks = join(s.person, "background-tasks");
  const card = (id: string) => `---\nkind: "task"\ntype: "schedule"\nid: "${id}"\nname: "${id}"\nrunner: "buy-box"\n---\n`;
  const copied = () => (existsSync(s.tab) ? readdirSync(s.tab).filter((one) => one.startsWith("task-")).sort() : []);
  // cx-schedule's reader is read once the session starts; the tab is made after it, as when a seller's first task is made.
  await new Promise((done) => setTimeout(done, 500));
  mkdirSync(tasks, { recursive: true });
  writeFileSync(join(tasks, "schedule-t1.md"), card("t1"));
  await new Promise((done) => setTimeout(done, 300));
  expect(copied()).toEqual([]);
  s.bus.emit(RUN, { version: 1, agent: "buy-box", task: "Check.", key: "t1" });
  expect(copied()).toEqual(["task-t1.md"]);
  writeFileSync(join(tasks, "schedule-t2.md"), card("t2"));
  s.fire("agent_end", { type: "agent_end" });
  expect(copied()).toEqual(["task-t1.md", "task-t2.md"]);
  writeFileSync(join(tasks, "schedule-t3.md"), card("t3"));
  s.bus.emit(DUE, { version: 1, key: "t3", prompt: "helper: buy-box\nCheck." });
  expect(copied()).toEqual(["task-t1.md", "task-t2.md", "task-t3.md"]);
});

it("loads as pi loads it: the default export takes pi's events", () => {
  const seen: string[] = [];
  boardCardsDefault({ on: (name: string) => seen.push(name), events: { on: (name: string) => seen.push(name) } } as unknown as ExtensionAPI);
  expect(seen.sort()).toEqual([COMPLETE, STARTED, JOB, RUN, DUE, HELPER_NAME, "agent_end", "agent_end", "context", "session_shutdown", "session_shutdown", "session_start", "tool_call", "tool_call", "tool_result"].sort());
});

const todo = (tasks: unknown[], more: Record<string, unknown> = {}) => ({ content: [{ type: "text", text: "ok" }], details: { action: "update", params: {}, tasks, nextId: tasks.length + 1, ...more } });

it("puts the report a finished run made first among a finished run's files, and none on a run paused, stopped or cut short", () => {
  const results = [{ artifactPath: "/tenant/.pi/sessions/subagent-artifacts/run-1_helper_output.md" }];
  const report = ".pi/sessions/subagent-artifacts/run-1_helper_output.md";
  expect(withReport(["notes.md"], reportsOf({ state: "complete", results }), "/tenant")).toEqual({ files: [report, "notes.md"] });
  expect(withReport([report], reportsOf({ state: "complete", results }), "/tenant")).toEqual({ files: [report] });
  expect(withReport(undefined, reportsOf({ state: "complete", results: [{ savedOutputPath: "/tenant/out/brief.md", artifactPath: "/tenant/.pi/x.md" }] }), "/tenant")).toEqual({ files: ["out/brief.md"] });
  for (const state of ["paused", "stopped", "failed"]) expect(withReport(["notes.md"], reportsOf({ state, results }), "/tenant")).toEqual({ files: ["notes.md"] });
  expect(withReport(undefined, reportsOf({ state: "complete", timedOut: true, results }), "/tenant")).toEqual({});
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

it("puts a helper's steps on its card as each `todo` call ends well, and keeps them through its file and at its end", async () => {
  const s = session();
  const run = runDir(s.cwd, "run-1");
  s.call("c1", { task: "compare rivals" });
  s.started({ id: "run-1", toolCallId: "c1", asyncDir: run.dir });
  const card = () => s.card("20261105-093000-helper-subagent-run-1.md");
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
  expect(card()?.steps).toEqual([{ words: "Read", state: "done" }, { words: "Write", state: "now" }]);
  s.complete({ id: "run-1", state: "complete", success: true, durationMs: 1000 });
  expect([card()?.state, card()?.steps]).toEqual(["done", [{ words: "Read", state: "done" }, { words: "Write", state: "now" }]]);
  // An empty list writes no line.
  expect(cardText({ file: "x.md", name: "x", face: 0, state: "working", at: T0, run: "x", task: "t", steps: [] })).not.toMatch(/^steps:/m);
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
    "(The card “Same” on the seller's board is helper run run-old.)",
    "(The card “Same” on the seller's board is helper run run-new.)",
    "(The card “a *b* @c <i>” on the seller's board is helper run run-odd.)",
    "**@Same** typed, not from a card",
    `<board from="待办" card="20261105-093000-subagent-run-old.md"></board>`,
  ]);
});

it("keeps a helper's steps when it goes on, paused, done or failed, until it lists its steps again", async () => {
  for (const ended of ["done", "failed", "paused"] as const) {
    const s = session();
    s.start();
    const file = "20261105-093000-subagent-run-1.md";
    mkdirSync(s.tab, { recursive: true });
    writeFileSync(join(s.tab, file), cardText({ file, name: "Rivals", face: 0, state: ended, at: T0, run: "run-1", task: "t", steps: [{ words: "Read", state: "done" }, { words: "Write", state: "now" }] }));
    s.call("c2", { action: "resume", id: "run-1", message: "go on" });
    const run = runDir(s.cwd, "run-2");
    s.started({ id: "run-2", asyncDir: run.dir });
    expect([ended, s.card(file)?.state, s.card(file)?.run, s.card(file)?.steps]).toEqual([ended, "working", "run-2", [{ words: "Read", state: "done" }, { words: "Write", state: "now" }]]);
    run.event({ type: "tool_execution_start", toolCallId: "t1", toolName: "todo", args: {} });
    run.event({ type: "tool_execution_end", toolCallId: "t1", toolName: "todo", result: todo([{ id: 1, subject: "Add Japan", status: "in_progress" }]), isError: false });
    expect(await eventually(() => s.card(file)?.steps, (steps) => steps?.length === 1)).toEqual([{ words: "Add Japan", state: "now" }]);
    s.result("c2");
  }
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

it("names as starter the person whose pi writes a helper's card, on every write, whatever id the card held", () => {
  const s = session(["acct-ann"]);
  s.call("c1", { task: "lost" });
  s.started({ id: "run-lost", toolCallId: "c1", asyncDir: join(s.cwd, "runs", "run-lost") });
  s.result("c1");
  const [name] = s.files();
  // The card as an import or a hand left it, naming another member.
  const file = join(s.tab, name!);
  writeFileSync(file, readFileSync(file, "utf8").replace('startedBy: "acct-ann"', 'startedBy: "acct-bob"'));
  expect(s.card(name!)?.startedBy).toBe("acct-bob");
  s.start();
  expect([s.card(name!)?.state, s.card(name!)?.startedBy]).toEqual(["off", "acct-ann"]);
});

it("names a helper as the package that brings it says on the bus, heard before or after the session's start, and at its job's start", () => {
  const s = session();
  const title = { zh: "Buy Box 帮手", en: "Buy Box helper" };
  // Heard before this package's start: the file is made at the start, so the card stands before the helper's first job.
  s.bus.emit(HELPER_NAME, { agent: "buy-box", title });
  s.start();
  expect(s.helper("buy-box")).toMatch(/^title: {"zh":"Buy Box 帮手","en":"Buy Box helper"}$/m);
  // A file written with the bare name at a job's start takes the name when it is heard.
  s.started({ id: "run-1", agent: "guard", toolCallId: "call-1" });
  expect(s.helper("guard")).toMatch(/^title: "guard"$/m);
  s.bus.emit(HELPER_NAME, { agent: "guard", title: { zh: "守护", en: "Guard" } });
  expect(s.helper("guard")).toMatch(/^title: {"zh":"守护","en":"Guard"}$/m);
  // A name heard first is written when the helper's first job makes its file; one with no name in both languages is not heard.
  s.bus.emit(HELPER_NAME, { agent: "late", title: { zh: "迟到" } });
  s.started({ id: "run-2", agent: "late", toolCallId: "call-2" });
  expect(s.helper("late")).toMatch(/^title: "late"$/m);
});

it("a job a scheduled task started is titled with the task's name; one with no name given keeps the task's first line, as one cx hands out does", () => {
  const s = session();
  s.start();
  s.bus.emit(JOB, { toolCallId: "rpc-spawn-1", task: "Buy Box check of B0EXAMPLE1.\nSay who holds it.", name: "Buy Box guard" });
  s.started({ id: "run-1", agent: "buy-box", toolCallId: "rpc-spawn-1" });
  s.bus.emit(JOB, { toolCallId: "rpc-spawn-2", task: "Buy Box check of B0EXAMPLE2.\nSay who holds it." });
  s.clock.at += 1000;
  s.started({ id: "run-2", agent: "buy-box", toolCallId: "rpc-spawn-2" });
  s.call("call-3", { agent: "helper", task: "Compare rivals' titles.\nList three." });
  s.clock.at += 1000;
  s.started({ id: "run-3", agent: "helper", toolCallId: "call-3" });
  const names = Object.fromEntries(s.files().map((file) => [s.card(file)!.run, s.card(file)!.name]));
  expect(names).toEqual({ "run-1": "Buy Box guard", "run-2": "Buy Box check of B0EXAMPLE2.", "run-3": "Compare rivals' titles." });
});

it("a job's card made before keeps its title: a name the seller gave it, or a run started before the task's name was handed", () => {
  const s = session();
  s.start();
  s.bus.emit(JOB, { toolCallId: "rpc-spawn-1", task: "Buy Box check of B0EXAMPLE1." });
  s.started({ id: "run-1", agent: "buy-box", toolCallId: "rpc-spawn-1" });
  const [file] = s.files();
  writeFileSync(join(s.tab, file!), readFileSync(join(s.tab, file!), "utf8").replace(/^title: .*$/m, `title: ${JSON.stringify("My guard")}`));
  s.bus.emit(JOB, { toolCallId: "rpc-spawn-1", task: "Buy Box check of B0EXAMPLE1.", name: "Buy Box guard" });
  s.started({ id: "run-1", agent: "buy-box", toolCallId: "rpc-spawn-1" });
  expect(s.card(file!)).toMatchObject({ run: "run-1", name: "My guard" });
});

it("draws a card from any source of runs, not pi-subagents' alone: its start, its tools' calls, a press and its end", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "cx-subagents-runs-"));
  scratches.push(cwd);
  mkdirSync(join(cwd, "board", "acct_1"), { recursive: true });
  const tab = join(cwd, "board", "acct_1", TAB);
  const handlers = new Map<string, Handler[]>();
  const pi = { on: (name: string, handler: Handler) => { handlers.set(name, [...(handlers.get(name) ?? []), handler]); }, events: { on: () => () => undefined, emit: () => undefined } } as unknown as ExtensionAPI;
  let start: ((run: RunStarted) => void) | undefined;
  let end: ((run: RunEnded) => void) | undefined;
  let heard: ((event: ToolEvent) => void) | undefined;
  const pressed: string[] = [];
  const runs: Runs = {
    onStarted: (listener) => { start = listener; },
    onEnded: (listener) => { end = listener; },
    follow: (_run, _dir, listener) => { heard = listener; },
    folder: () => ({ cut: false, workflow: false }),
    pause: async (run) => { pressed.push(`pause ${run}`); return true; },
    stop: async () => false,
    resume: async () => false,
    asking: () => undefined,
  };
  const before = process.env["CX_PERSON_FACTS"];
  delete process.env["CX_PERSON_FACTS"];
  sessions.push(() => { if (before !== undefined) process.env["CX_PERSON_FACTS"] = before; });
  boardCards(pi, { now: () => T0, runs });
  for (const handler of handlers.get("session_start") ?? []) handler({ type: "session_start" }, { cwd });

  start!({ run: "r1", at: T0, dir: join(cwd, "r1"), agent: "helper", workflow: false, task: "Three titles\nWrite three titles." });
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

  end!({ run: "r1", state: "done", at: T0 + 90_000, reports: [join(cwd, "out", "titles-report.md")], sessions: [] });
  expect(card()).toMatchObject({ state: "done", took: 90, files: ["out/titles-report.md", "titles.md"] });
});
