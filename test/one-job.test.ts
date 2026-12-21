import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { readCard, TAB, type ReadCard } from "../extensions/board-cards.js";
import { agentOf, busy, GENERAL, notStarted, readStatus, resumed, RUN, RUN_STATE, STARTS, STARTS_NOTHING, type RunState, unknownRun } from "../extensions/one-job.js";
import { Box, firstUser, said, scriptedModel, type Answer } from "./world.js";

const PERSON = "acct_7Qm2";
const boxes: Box[] = [];
const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const box of boxes.splice(0)) await box.stop();
  for (const close of closers.splice(0)) await close();
});

type Body = Parameters<Parameters<typeof scriptedModel>[0]>[0];
type Script = (body: Body, last: string) => { role: string; answer: Answer };
const text = (words: string): Answer => ({ parts: [{ text: words }] });
const start = (agent: string, task: string) => ({ functionCall: { name: "subagent", args: { agent, task } } });

/**
 * A test's own extension: `/fire <agent> <key> <task>` sends this package's start request as cx-schedule does, the key the task's id;
 * `/reload-now` reloads pi as the steward's command does; `/stop-run <id>` stops a run by pi-subagents' own control.
 */
const FIRE = `import { appendFileSync } from "node:fs";
import { join } from "node:path";
export default function (pi) {
  pi.registerCommand("fire", { description: "fire", handler: async (args, ctx) => {
    const [agent, key, ...task] = String(args).trim().split(" ");
    const request = { version: 1, agent, key, task: task.join(" ") };
    pi.events.emit(${JSON.stringify(RUN)}, request);
    appendFileSync(join(ctx.cwd, "fired.jsonl"), JSON.stringify({ agent, key, taken: request.taken === true }) + "\\n");
  } });
  pi.events.on(${JSON.stringify(RUN_STATE)}, (state) => { appendFileSync(join(process.cwd(), "states.jsonl"), JSON.stringify(state) + "\\n"); });
  pi.registerCommand("reload-now", { description: "reload", handler: async (_args, ctx) => { await ctx.reload(); } });
  pi.registerCommand("stop-run", { description: "stop", handler: async (args) => {
    pi.events.emit("subagents:rpc:v1:request", { version: 1, requestId: "stop-" + Date.now(), method: "stop", params: { id: String(args).trim() } });
  } });
}
`;

async function boxWith(script: Script, options: { readonly slots?: number; readonly agents?: Readonly<Record<string, string>> } = {}) {
  const model = await scriptedModel(script);
  closers.push(model.close);
  const box = new Box(model.url, { extension: FIRE, ...(options.agents === undefined ? {} : { agents: options.agents }), ...(options.slots === undefined ? {} : { subagent: { maxActiveAsyncRunsPerSession: options.slots } }) });
  boxes.push(box);
  mkdirSync(join(box.home, "tenant", "board", PERSON), { recursive: true });
  return { box, model, tab: join(box.home, "tenant", "board", PERSON, TAB) };
}

const cards = (tab: string): ReadCard[] => {
  if (!existsSync(tab)) return [];
  return readdirSync(tab).filter((name) => !name.startsWith(".")).sort().flatMap((name) => readCard(name, readFileSync(join(tab, name), "utf8")) ?? []);
};
const card = (tab: string, marker: string): ReadCard | undefined => cards(tab).find((one) => one.name.startsWith(marker));

async function eventually<T>(read: () => T, test: (value: T) => boolean, boundMs: number): Promise<T> {
  const until = Date.now() + boundMs;
  for (;;) {
    const value = read();
    if (test(value)) return value;
    if (Date.now() > until) throw new Error(`not so within ${boundMs} ms: ${JSON.stringify(value)}`);
    await new Promise((done) => setTimeout(done, 100));
  }
}
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
/** What this package said of each job another package asked for, in order. */
const states = (box: Box): RunState[] => {
  const file = join(box.home, "tenant", "states.jsonl");
  return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line) as RunState) : [];
};

/** Helpers by the marker their task begins with: each takes its seconds to answer `<marker>-DONE`, or fails with the status given. */
const helpers = (jobs: Readonly<Record<string, number | { readonly status: number }>>) => (body: Body): { role: string; answer: Answer } | undefined => {
  const first = firstUser(body);
  if (!first.startsWith("Task:")) return undefined;
  const marker = Object.keys(jobs).find((one) => first.includes(`${one}:`));
  if (marker === undefined) return undefined;
  const job = jobs[marker]!;
  return { role: marker, answer: typeof job === "number" ? { ...text(`${marker}-DONE`), holdMs: job * 1000 } : { parts: [], status: job.status } };
};
const ran = (model: { asked: readonly { role: string }[] }, marker: string): number => model.asked.filter((one) => one.role === marker).length;
const ended = (box: Box, toolName: string) => box.frames.filter(({ frame }) => frame["type"] === "tool_execution_end" && frame["toolName"] === toolName).map(({ frame }) => frame);
/** Each job's card, in the order its helper started, with when it started and ended. */
const order = (tab: string, markers: readonly string[]) => markers.map((marker) => card(tab, marker)).filter((one): one is ReadCard => one !== undefined).sort((a, b) => (a.at ?? 0) - (b.at ?? 0));

it("reads the job a call starts, the run a resume continues, and what a status reply says, by pi-subagents' canonical names", () => {
  expect(agentOf({ agent: "buy-box", task: "Check" })).toBe("buy-box");
  expect([agentOf({ action: "resume", id: "r1", agent: "buy-box" }), agentOf({ agent: "null" }), agentOf(undefined)]).toEqual([undefined, GENERAL, GENERAL]);
  // A call that can start work is the named helper's, else the general helper's, whatever else it holds.
  expect([agentOf({ workflow: "./sweep.js" }), agentOf({ workflow: "parallel", args: { tasks: [] } }), agentOf({ workflow: true }), agentOf({ workflow: "false", agent: "helper" }), agentOf({ options: { script: "return 1;" } })]).toEqual([GENERAL, GENERAL, GENERAL, GENERAL, GENERAL]);
  expect([agentOf({ tasks: [{ agent: "buy-box", task: "a" }] }), agentOf({ workflow: { steps: [] } }), agentOf({}), agentOf({ agent: "buy-box", workflow: "parallel" })]).toEqual([GENERAL, GENERAL, GENERAL, "buy-box"]);
  // An action that starts nothing has no owner; one that can, or one not known, has.
  expect([agentOf({ action: "status" }), agentOf({ action: "stop", id: "r" }), agentOf({ action: "validate", workflow: true })]).toEqual([undefined, undefined, undefined]);
  expect([agentOf({ action: "refine", agent: "buy-box" }), agentOf({ action: "schedule.run", id: "s" }), agentOf({ action: "schedule.run-due" }), agentOf({ action: "a-later-action" })]).toEqual(["buy-box", GENERAL, GENERAL, GENERAL]);
  // A schedule's run is the general helper's whatever agent the call names: pi-subagents runs the schedule's own target.
  expect([agentOf({ action: "schedule.run", id: "s", agent: "delegate" }), agentOf({ action: "schedule.run-due", agent: "buy-box" })]).toEqual([GENERAL, GENERAL]);
  expect([resumed({ action: "resume", id: "r1" }), resumed({ action: "resume", runId: "r2" }), resumed({ agent: "buy-box" })]).toEqual(["r1", "r2", undefined]);
  // As pi-subagents 0.90.0 answers `status`: the fleet's resolved agents, each run's steps with theirs, the label not read as a name.
  const reply = { success: true, data: {
    fleet: { version: 1, entries: [{ key: "fleet-1", agent: "buy-box" }], totalActive: 1, topLevelAsyncCapacity: { used: 2, limit: 2 }, omitted: 0 },
    asyncSnapshot: { runs: [
      { id: "a", kind: "subagent", label: "bb", state: "running", children: [{ id: "step:0", kind: "step", label: "bb", state: "running", agent: "buy-box" }] },
      { id: "b", kind: "subagent", label: "delegate", state: "paused", children: [{ id: "step:0", kind: "step", label: "delegate", state: "paused", agent: "delegate" }] },
      { id: "c", kind: "subagent", label: "oracle", state: "complete", children: [{ id: "step:0", kind: "step", label: "oracle", state: "complete", agent: "oracle" }] },
      { id: "d", kind: "subagent", label: "researcher", state: "running" },
      // A workflow holds the general helper whatever agents its children are.
      { id: "w", kind: "workflow", label: "delegate, delegate", state: "running", children: [{ id: "step:0", kind: "step", state: "running", agent: "delegate" }] },
    ] } } };
  const read = readStatus(reply)!;
  expect([...read.held].sort()).toEqual(["buy-box", "delegate", GENERAL]);
  expect(read.runs.get("w")).toEqual({ state: "running", agents: new Set(["delegate", GENERAL]) });
  expect(read.full).toBe(true);
  // With no cap set, pi-subagents 0.90.0 answers a limit of 0 (`src/extension/index.js:892`, `rpc.js:201`).
  const capped = (used: number, limit: number) => readStatus({ success: true, data: { fleet: { ...reply.data.fleet, topLevelAsyncCapacity: { used, limit } }, asyncSnapshot: { runs: [] } } })!.full;
  expect([capped(0, 0), capped(3, 0), capped(1, 2), capped(19, 20), capped(20, 20)]).toEqual([false, false, false, false, true]);
  expect(read.runs.get("c")).toEqual({ state: "complete", agents: new Set(["oracle"]) });
  expect([readStatus({ success: false }), readStatus({ success: true, data: {} })]).toEqual([undefined, undefined]);
});

it("knows each action of the installed pi-subagents as one that starts work or one that starts nothing", () => {
  const source = readFileSync(join("node_modules", "pi-subagents", "src", "shared", "types.js"), "utf8");
  const listed = /export const SUBAGENT_ACTIONS = (\[[^\]]*\]);/.exec(source)?.[1];
  expect([...(JSON.parse(listed ?? "[]") as string[])].sort()).toEqual([...STARTS_NOTHING, ...STARTS].sort());
});

it("refuses a second job for a named helper while it works, and starts another helper meanwhile", async () => {
  let turn = 0;
  const { box, model, tab } = await boxWith((body) => {
    const helper = helpers({ "JOB-A": 60, "JOB-C": 60 })(body);
    if (helper !== undefined) return helper;
    turn += 1;
    if (turn === 1) return { role: "parent-1", answer: { parts: [start("delegate", "JOB-A: check B0A")] } };
    // The name as cx may write it, padded: pi-subagents trims it and runs the same helper.
    if (turn === 2) return { role: "parent-2", answer: { parts: [start(" delegate ", "JOB-B: check B0B")] } };
    if (turn === 3) return { role: "parent-3", answer: { parts: [start(GENERAL, "JOB-C: titles of B0C")] } };
    return { role: "parent-4", answer: text("PARENT-DONE") };
  });
  box.prompt("Check B0A and B0B, and write titles for B0C.");
  await box.until(said("PARENT-DONE"), 90_000);
  // The refusal is no failed step: the call ran as pi-subagents' read-only `status`, and its result is the refusal's words.
  const calls = ended(box, "subagent");
  expect(calls.map((frame) => [frame["isError"] === true, JSON.stringify(frame).includes(busy("delegate"))])).toEqual([[false, false], [false, true], [false, false]]);
  expect(model.asked.find((one) => one.role === "parent-3")!.last).toContain(busy("delegate"));
  // Quiet: the status it ran is not what cx reads; cx reads the refusal alone.
  expect((calls[1]!["result"] as { content?: unknown } | undefined)?.content).toEqual([{ type: "text", text: busy("delegate") }]);
  await eventually(() => cards(tab), (all) => all.length === 2, 30_000);
  expect(ran(model, "JOB-B")).toBe(0);
}, 180_000);

it("lets one of two calls for a helper in one message through, the general helper as a named one", async () => {
  let turn = 0;
  const { box, tab } = await boxWith((body) => {
    const helper = helpers({ "JOB-D": 60, "JOB-E": 60, "JOB-G": 60, "JOB-H": 60 })(body);
    if (helper !== undefined) return helper;
    turn += 1;
    if (turn === 1) return { role: "parent-1", answer: { parts: [start("delegate", "JOB-D: check B0D"), start("delegate", "JOB-E: check B0E"), start(GENERAL, "JOB-G: titles of B0G"), start(GENERAL, "JOB-H: titles of B0H")] } };
    return { role: "parent-2", answer: text("PARENT-DONE") };
  }, { slots: 4 });
  box.prompt("Check B0D and B0E, and write titles for B0G and B0H.");
  await box.until(said("PARENT-DONE"), 90_000);
  const calls = ended(box, "subagent");
  expect(calls.filter((frame) => frame["isError"] === true)).toEqual([]);
  expect([busy("delegate"), busy(GENERAL)].map((words) => calls.filter((frame) => JSON.stringify(frame).includes(words)).length)).toEqual([1, 1]);
  const now = await eventually(() => cards(tab), (all) => all.length === 2, 30_000);
  expect(now.map((one) => one.agent).sort()).toEqual(["delegate", GENERAL]);
}, 180_000);

const workflow = (tasks: readonly { agent: string; task: string }[]) => ({ functionCall: { name: "subagent", args: { workflow: "parallel", args: { tasks } } } });

it("holds the general helper for a workflow by its own run, whatever its children are: cx's direct call is refused and a due job waits for its end", async () => {
  let turn = 0;
  const { box, model, tab } = await boxWith((body) => {
    const helper = helpers({ "WF-LEFT": 8, "WF-RIGHT": 8, "JOB-NEW": 2, "JOB-DUE": 2 })(body);
    if (helper !== undefined) return helper;
    turn += 1;
    if (turn === 1) return { role: "parent-1", answer: { parts: [workflow([{ agent: "delegate", task: "WF-LEFT: read" }, { agent: "delegate", task: "WF-RIGHT: write" }])] } };
    if (turn === 2) return { role: "parent-2", answer: { parts: [start(GENERAL, "JOB-NEW: a separate job")] } };
    return { role: "parent", answer: text("NOTED") };
  }, { slots: 4 });
  box.prompt("Give the workflow two parts, then ask the general helper on its own.");
  await eventually(() => ran(model, "WF-LEFT") + ran(model, "WF-RIGHT"), (n) => n === 2, 30_000);
  await eventually(() => ended(box, "subagent").length, (n) => n === 2, 30_000);
  const calls = ended(box, "subagent");
  expect(calls.map((frame) => [frame["isError"] === true, JSON.stringify(frame).includes(busy(GENERAL))])).toEqual([[false, false], [false, true]]);
  box.prompt(`/fire ${GENERAL} kd JOB-DUE: titles of B0D`);
  await pause(2_000);
  expect([ran(model, "JOB-NEW"), ran(model, "JOB-DUE")]).toEqual([0, 0]);
  // The due job runs once the workflow has ended, never beside it.
  const due = await eventually(() => card(tab, "JOB-DUE"), (one) => one?.state === "done", 60_000);
  const flow = cards(tab).find((one) => one.agent === GENERAL && one.steps !== undefined)!;
  expect([flow.state, due!.at! >= flow.ended!, ran(model, "JOB-NEW")]).toEqual(["done", true, 0]);
}, 180_000);

it("says a call's input is wrong while its helper is free, and refuses any call for it as busy while it works", async () => {
  let turn = 0;
  const missing = { functionCall: { name: "subagent", args: { workflow: "cx-missing-workflow" } } };
  const { box } = await boxWith((body) => {
    const helper = helpers({ "JOB-HELD": 10 })(body);
    if (helper !== undefined) return helper;
    const calls = [missing, start(GENERAL, "JOB-HELD: keep"), missing, workflow([{ agent: "delegate", task: "WF-X: x" }])];
    if (turn < calls.length) return { role: `parent-${turn}`, answer: { parts: [calls[turn++]!] } };
    return { role: "parent-end", answer: text("PARENT-DONE") };
  });
  box.prompt("Check each in turn.");
  await box.until(said("PARENT-DONE"), 60_000);
  const calls = ended(box, "subagent").map((frame) => [frame["isError"] === true, /Unknown workflow resource/.test(JSON.stringify(frame)), JSON.stringify(frame).includes(busy(GENERAL))]);
  // Free: the error. Busy: the refusal, for the wrong call and the valid one alike.
  expect(calls).toEqual([[true, true, false], [false, false, false], [false, false, true], [false, false, true]]);
}, 180_000);

for (const [shape, second] of [
  ["a direct call whose unset workflow is written \"false\"", { workflow: "false", agent: GENERAL, task: "RNEW: direct" }],
  ["a script given in options with no workflow", { options: { script: "return runs.run('main', {agent: 'delegate', task: 'RNEW: read'});" } }],
] as const) {
  it(`refuses ${shape} while a workflow holds the general helper`, async () => {
    let turn = 0;
    const steps = [workflow([{ agent: "delegate", task: "RLEFT: read" }, { agent: "delegate", task: "RRIGHT: read" }]), { functionCall: { name: "subagent", args: second } }];
    const { box, model } = await boxWith((body) => {
      const helper = helpers({ RLEFT: 7, RRIGHT: 7, RNEW: 2 })(body);
      if (helper !== undefined) return helper;
      if (turn < steps.length) return { role: `parent-${turn}`, answer: { parts: [steps[turn++]!] } };
      return { role: "parent-end", answer: text("PARENT-DONE") };
    }, { slots: 2 });
    box.prompt("Run the two reads, then the next one.");
    await box.until(said("PARENT-DONE"), 60_000);
    await pause(2_500);
    const calls = ended(box, "subagent").map((frame) => [frame["isError"] === true, JSON.stringify(frame).includes(busy(GENERAL))]);
    expect([calls, ran(model, "RNEW")]).toEqual([[[false, false], [false, true]], 0]);
  }, 120_000);
}

it("runs two jobs due together one after the other, a third due while two wait after them, and a task due again while it waits once", async () => {
  const { box, model, tab } = await boxWith((body) => helpers({ "JOB-1": 4, "JOB-2": 4, "JOB-3": 4 })(body) ?? { role: "parent", answer: text("NOTED") });
  box.prompt("/fire delegate k1 JOB-1: check B01");
  box.prompt("/fire delegate k2 JOB-2: check B02");
  await eventually(() => cards(tab), (all) => all.length === 1, 30_000);
  box.prompt("/fire delegate k3 JOB-3: check B03");
  box.prompt("/fire delegate k2 JOB-2: check B02");
  const done = await eventually(() => order(tab, ["JOB-1", "JOB-2", "JOB-3"]), (all) => all.length === 3 && all.every((one) => one.state === "done"), 90_000);
  expect(done.map((one) => one.name.slice(0, 5))).toEqual(["JOB-1", "JOB-2", "JOB-3"]);
  // One job at a time: each started once the one before it ended.
  for (let n = 1; n < done.length; n++) expect(done[n]!.at!).toBeGreaterThanOrEqual(done[n - 1]!.ended!);
  await pause(3_000);
  expect([ran(model, "JOB-1"), ran(model, "JOB-2"), ran(model, "JOB-3")]).toEqual([1, 1, 1]);
  expect(cards(tab)).toHaveLength(3);
  // cx's only requests are the three ends.
  expect(model.asked.filter((one) => one.role === "parent")).toHaveLength(3);
  // Each job's states as the taker hears them: waiting from when it came due, running at its run's start, done at its end.
  const said = states(box);
  for (const key of ["k1", "k2", "k3"]) expect(said.filter((one) => one.key === key && one.state !== "waiting").map((one) => one.state)).toEqual(["running", "done"]);
  // k2 due again while it waited is the same occurrence: said once.
  expect(said.filter((one) => one.key === "k2" && one.state === "waiting")).toHaveLength(1);
  const k2 = said.filter((one) => one.key === "k2");
  expect(k2.at(-1)!.started).toBe(k2.find((one) => one.state === "running")!.at);
  expect(k2.find((one) => one.state === "running")!.at).toBeGreaterThanOrEqual(said.find((one) => one.key === "k1" && one.state === "done")!.at - 1000);
}, 180_000);

it("forgets what waits at a reload: the task's next time runs it", async () => {
  const { box, model, tab } = await boxWith((body) => helpers({ "JOB-1": 8, "JOB-2": 4, "JOB-3": 4 })(body) ?? { role: "parent", answer: text("NOTED") });
  box.prompt("/fire delegate k1 JOB-1: check B01");
  await eventually(() => ran(model, "JOB-1"), (n) => n === 1, 30_000);
  box.prompt("/fire delegate k2 JOB-2: check B02");
  box.prompt("/fire delegate k3 JOB-3: check B03");
  box.prompt("/reload-now");
  await eventually(() => card(tab, "JOB-1")?.state, (state) => state === "done", 60_000);
  await pause(6_000);
  expect([ran(model, "JOB-2"), ran(model, "JOB-3")]).toEqual([0, 0]);
  // After the reload the helper is free and a new due job starts at once.
  box.prompt("/fire delegate k2 JOB-2: check B02");
  await eventually(() => card(tab, "JOB-2")?.state, (state) => state === "done", 60_000);
}, 180_000);

it("frees the line when a run is stopped and when one fails", async () => {
  const { box, model, tab } = await boxWith((body) => helpers({ "JOB-S": 60, "JOB-2": 2, "JOB-F": { status: 500 }, "JOB-3": 2 })(body) ?? { role: "parent", answer: text("NOTED") });
  box.prompt("/fire delegate ks JOB-S: check B0S");
  const stopped = await eventually(() => card(tab, "JOB-S"), (one) => one?.state === "working" && ran(model, "JOB-S") === 1, 30_000);
  box.prompt("/fire delegate k2 JOB-2: check B02");
  await pause(2_000);
  expect(ran(model, "JOB-2")).toBe(0);
  box.prompt(`/stop-run ${stopped!.run}`);
  await eventually(() => card(tab, "JOB-2")?.state, (state) => state === "done", 60_000);
  expect(card(tab, "JOB-S")!.state).toBe("stopped");
  box.prompt("/fire delegate kf JOB-F: check B0F");
  box.prompt("/fire delegate k3 JOB-3: check B03");
  await eventually(() => card(tab, "JOB-3")?.state, (state) => state === "done", 60_000);
  expect(card(tab, "JOB-F")!.state).toBe("failed");
}, 180_000);

it("refuses cx's own call for a helper with jobs in line, and the line goes on as it was", async () => {
  let asking = false;
  const { box, model, tab } = await boxWith((body, last) => {
    const helper = helpers({ "JOB-1": 6, "JOB-2": 2, "JOB-M": 2 })(body);
    if (helper !== undefined) return helper;
    if (last.startsWith("Check B0M") && !asking) { asking = true; return { role: "parent-call", answer: { parts: [start("delegate", "JOB-M: check B0M")] } }; }
    if (last.startsWith("[subagent]")) return { role: "parent-told", answer: text("PARENT-TOLD") };
    return { role: "parent", answer: text("NOTED") };
  });
  box.prompt("/fire delegate k1 JOB-1: check B01");
  await eventually(() => ran(model, "JOB-1"), (n) => n === 1, 30_000);
  box.prompt("/fire delegate k2 JOB-2: check B02");
  box.prompt("Check B0M now.");
  await box.until(said("PARENT-TOLD"), 30_000);
  expect(ended(box, "subagent").map((frame) => [frame["isError"] === true, JSON.stringify(frame).includes(busy("delegate"))])).toEqual([[false, true]]);
  expect(model.asked.find((one) => one.role === "parent-told")!.last).toContain(busy("delegate"));
  const done = await eventually(() => order(tab, ["JOB-1", "JOB-2"]), (all) => all.length === 2 && all.every((one) => one.state === "done"), 60_000);
  expect(done.map((one) => one.name.slice(0, 5))).toEqual(["JOB-1", "JOB-2"]);
  expect(ran(model, "JOB-M")).toBe(0);
}, 180_000);

it("refuses to bring back an ended job of a helper that is on another job", async () => {
  let turn = 0;
  let first = "";
  const { box, model, tab } = await boxWith((body, last) => {
    const helper = helpers({ "JOB-R": 1, "JOB-L": 30 })(body);
    if (helper !== undefined) return helper;
    if (last.startsWith("Bring it back")) { turn += 1; return turn === 1 ? { role: "parent-call", answer: { parts: [{ functionCall: { name: "subagent", args: { action: "resume", id: first, message: "Go on." } } }] } } : { role: "parent-told", answer: text("PARENT-TOLD") }; }
    if (last.startsWith("[subagent]")) return { role: "parent-told", answer: text("PARENT-TOLD") };
    return { role: "parent", answer: text("NOTED") };
  });
  box.prompt("/fire delegate kr JOB-R: check B0R");
  first = (await eventually(() => card(tab, "JOB-R"), (one) => one?.state === "done", 60_000))!.run!;
  box.prompt("/fire delegate kl JOB-L: check B0L");
  await eventually(() => ran(model, "JOB-L"), (n) => n === 1, 30_000);
  box.prompt("Bring it back.");
  await box.until(said("PARENT-TOLD"), 30_000);
  expect(ended(box, "subagent").map((frame) => [frame["isError"] === true, JSON.stringify(frame).includes(busy("delegate"))])).toEqual([[false, true]]);
  expect(model.asked.find((one) => one.role === "parent-told")!.last).toContain(busy("delegate"));
  expect(ran(model, "JOB-R")).toBe(1);
}, 180_000);

const SHORT = [
  { busy: "delegate", full: false, title: "the named helper busy and the general one free" },
  { busy: GENERAL, full: false, title: "the general helper busy" },
  { busy: undefined, full: false, title: "both free" },
  { busy: undefined, full: true, title: "both free, by the full id" },
] as const;

for (const one of SHORT) {
  it(`${one.full ? "brings back once" : "refuses, asking for the full id, to bring back by a short id"} a named helper's ended job, ${one.title}`, async () => {
    let turn = 0;
    let first = "";
    const asked = (): string => (one.full ? first : first.slice(0, 8));
    const { box, model, tab } = await boxWith((body, last) => {
      const helper = helpers({ "JOB-R": 1, "JOB-L": 30 })(body);
      if (helper !== undefined) return helper;
      if (last.startsWith("Bring it back")) { turn += 1; return turn === 1 ? { role: "parent-call", answer: { parts: [{ functionCall: { name: "subagent", args: { action: "resume", id: asked(), message: "Go on." } } }] } } : { role: "parent-told", answer: text("PARENT-TOLD") }; }
      if (last.startsWith("[subagent]")) return { role: "parent-told", answer: text("PARENT-TOLD") };
      return { role: "parent", answer: text("NOTED") };
    });
    box.prompt("/fire delegate kr JOB-R: check B0R");
    first = (await eventually(() => card(tab, "JOB-R"), (seen) => seen?.state === "done", 60_000))!.run!;
    if (one.busy !== undefined) {
      box.prompt(`/fire ${one.busy} kl JOB-L: check B0L`);
      await eventually(() => ran(model, "JOB-L"), (n) => n === 1, 30_000);
    }
    box.prompt("Bring it back.");
    await box.until(said("PARENT-TOLD"), 30_000);
    await pause(2_000);
    const words = unknownRun(asked());
    expect(ended(box, "subagent").map((frame) => [frame["isError"] === true, JSON.stringify(frame).includes(words)])).toEqual([[false, !one.full]]);
    expect(ran(model, "JOB-R")).toBe(one.full ? 2 : 1);
  }, 180_000);
}

it("does not start a helper whose plugin was removed or switched off while its files stay, as pi-subagents finds it, and tells cx as of a helper that cannot start", async () => {
  const jobs = { "JOB-W1": 1, "JOB-W2": 1, "JOB-Q2": 1, "JOB-D2": 1, "JOB-W3": 1, "JOB-Q3": 1, "JOB-D3": 1 };
  const { box, model, tab } = await boxWith((body) => helpers(jobs)(body) ?? { role: "parent", answer: text("NOTED") });
  const tenant = join(box.home, "tenant");
  // A plugin bringing three helpers as pi-subagents reads them: a plain name, a quoted name, and one in a folder under the declared one.
  const plugin = join(tenant, ".pi", "npm", "node_modules", "@example", "guard");
  const helper = (file: string, head: string): void => {
    mkdirSync(join(plugin, "agents", file, ".."), { recursive: true });
    writeFileSync(join(plugin, "agents", file), `---\n${head}\ndescription: Watches one offer.\n---\nWatch the offer the task names.\n`);
  };
  mkdirSync(plugin, { recursive: true });
  writeFileSync(join(plugin, "package.json"), JSON.stringify({ name: "@example/guard", version: "1.0.0", "pi-subagents": { agents: ["./agents"] } }));
  helper("watcher.md", "name: watcher");
  helper("quoted.md", 'name: "quoted"');
  helper(join("deep", "watch.md"), "name: deep-watch");
  const list = (packages: readonly unknown[]): void => writeFileSync(join(tenant, ".pi", "settings.json"), JSON.stringify({ packages }));
  const notices = (one: Box) => one.frames.filter(({ frame }) => frame["type"] === "message_end" && (frame["message"] as { customType?: string }).customType === "cx-subagents-job")
    .map(({ frame }) => (frame["message"] as { content: unknown }).content);
  const told = (key: string, agent: string): string => `The scheduled task with id ${key} named the helper ${agent}, which was not started: ${agent} came with @example/guard, which is no longer installed or is switched off. ` +
    `The task meets the same refusal at each due time until it is paused or changed, or the plugin that brings ${agent} is installed or switched back on.`;
  // Switched off, the list still names the plugin with nothing of it loaded: the seller's choice, said as such.
  const toldOff = (key: string, agent: string): string => `The scheduled task with id ${key} named the helper ${agent}, which was not started: ${agent} came with @example/guard, which the seller switched off on the plugins page. ` +
    `The task waits, meeting the same refusal at each due time, until it is paused or changed or the seller switches @example/guard back on.`;
  list(["npm:@example/guard@1.0.0"]);
  box.prompt("/fire watcher kw1 JOB-W1: check B0W");
  await eventually(() => card(tab, "JOB-W1")?.state, (state) => state === "done", 60_000);
  // Removed, the plugin leaves the list and its files stay; switched off, it stays listed with nothing of it loaded. pi reloads after each.
  const off = { source: "npm:@example/guard@1.0.0", extensions: [], skills: [], prompts: [], themes: [] };
  for (const [entries, at] of [[[], "2"], [[off], "3"]] as const) {
    list(entries);
    box.prompt("/reload-now");
    await pause(3_000);
    const fired = [["watcher", `kw${at}`, `JOB-W${at}`], ["quoted", `kq${at}`, `JOB-Q${at}`], ["deep-watch", `kd${at}`, `JOB-D${at}`]] as const;
    for (const [agent, key, marker] of fired) {
      const before = notices(box).length;
      box.prompt(`/fire ${agent} ${key} ${marker}: check B0W`);
      await eventually(() => [notices(box).length, ran(model, marker)], ([n, runs]) => n! > before || runs! > 0, 30_000);
      await pause(2_000);
      expect([notices(box).at(-1), ran(model, marker)]).toEqual([at === "3" ? toldOff(key, agent) : told(key, agent), 0]);
    }
  }
  // A pi started afresh on the same files, as the computer switched off and on with its disk kept, meets the same; a seller's own helper
  // of a removed helper's name is the one pi-subagents starts, and it starts.
  const again = await boxWith((body) => helpers({ "JOB-W4": 1, "JOB-Q4": 1 })(body) ?? { role: "parent", answer: text("NOTED") },
    { agents: { quoted: "---\nname: quoted\ndescription: The seller's own.\n---\nCheck what the task names.\n" } });
  const fresh = join(again.box.home, "tenant", ".pi");
  mkdirSync(join(fresh, "npm", "node_modules", "@example"), { recursive: true });
  cpSync(plugin, join(fresh, "npm", "node_modules", "@example", "guard"), { recursive: true });
  writeFileSync(join(fresh, "settings.json"), JSON.stringify({ packages: [] }));
  again.box.prompt("/fire watcher kw4 JOB-W4: check B0W");
  await eventually(() => [notices(again.box).length, ran(again.model, "JOB-W4")], ([n, runs]) => n! > 0 || runs! > 0, 30_000);
  again.box.prompt("/fire quoted kq4 JOB-Q4: check B0W");
  await eventually(() => ran(again.model, "JOB-Q4"), (runs) => runs > 0, 30_000);
  await pause(2_000);
  expect([notices(again.box), ran(again.model, "JOB-W4")]).toEqual([[told("kw4", "watcher")], 0]);
}, 300_000);

it("keeps a due job in line while both slots are taken and starts it when one frees, and tells cx of a helper that cannot start once at each refusal, in two sentences", async () => {
  const { box, model, tab } = await boxWith((body) => helpers({ "JOB-F1": 6, "JOB-F2": 30, "JOB-F3": 2 })(body) ?? { role: "parent", answer: text("NOTED") }, { slots: 2 });
  box.prompt("/fire delegate kf1 JOB-F1: check B0F");
  box.prompt(`/fire ${GENERAL} kf2 JOB-F2: titles of B0F`);
  await eventually(() => cards(tab), (all) => all.length === 2, 30_000);
  box.prompt("/fire oracle kf3 JOB-F3: review B0F");
  await pause(2_000);
  expect(ran(model, "JOB-F3")).toBe(0);
  await eventually(() => card(tab, "JOB-F3")?.state, (state) => state === "done", 60_000);
  expect(card(tab, "JOB-F3")!.at!).toBeGreaterThanOrEqual(card(tab, "JOB-F1")!.ended!);
  const before = model.asked.filter((one) => one.role === "parent").length;
  box.prompt("/fire nosuch-helper kn JOB-N: check B0N");
  await eventually(() => model.asked.filter((one) => one.role === "parent").length, (n) => n > before, 30_000);
  // The notice names the task and its helper, gives pi-subagents' reason by its first line, and says the refusal recurs: no folder of the
  // computer's, no list of agents, nothing asked of cx.
  const told = "The scheduled task with id kn named the helper nosuch-helper, which was not started: Unknown agent: nosuch-helper. " +
    "The task meets the same refusal at each due time until it is paused or changed, or the plugin that brings nosuch-helper is installed or switched back on.";
  const notices = () => box.frames.filter(({ frame }) => frame["type"] === "message_end" && (frame["message"] as { customType?: string }).customType === "cx-subagents-job")
    .map(({ frame }) => (frame["message"] as { content: unknown }).content);
  expect(model.asked.filter((one) => one.role === "parent").at(-1)!.last).toContain(told);
  expect(notices()).toEqual([told]);
  // The same task due again meets the same refusal, and cx is told again, once: one turn a refusal.
  await pause(3_000);
  const between = model.asked.filter((one) => one.role === "parent").length;
  box.prompt("/fire nosuch-helper kn JOB-N: check B0N");
  await eventually(() => notices().length, (n) => n === 2, 30_000);
  await pause(3_000);
  expect([notices(), model.asked.filter((one) => one.role === "parent").length - between]).toEqual([[told, told], 1]);
  expect(notStarted({ key: "t-1", agent: "buy-box", name: "Buy Box guard" }, "Unknown agent: buy-box. Did you mean 'buy-boxes'?\nEffective cwd: /tenant"))
    .toBe("The scheduled task “Buy Box guard” (id t-1) named the helper buy-box, which was not started: Unknown agent: buy-box. Did you mean 'buy-boxes'? " +
      "The task meets the same refusal at each due time until it is paused or changed, or the plugin that brings buy-box is installed or switched back on.");
}, 180_000);
