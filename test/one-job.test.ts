import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { readCard, TAB, type ReadCard } from "../extensions/board-cards.js";
import { agentOf, busy, GENERAL, readStatus, resumed, RUN, RUN_STATE, type RunState } from "../extensions/one-job.js";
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
  expect([agentOf({ action: "resume", id: "r1", agent: "buy-box" }), agentOf({ workflow: "./sweep.js" }), agentOf({ agent: "null" }), agentOf(undefined)]).toEqual([undefined, undefined, undefined, undefined]);
  expect([resumed({ action: "resume", id: "r1" }), resumed({ action: "resume", runId: "r2" }), resumed({ agent: "buy-box" })]).toEqual(["r1", "r2", undefined]);
  // As pi-subagents 0.90.0 answers `status`: the fleet's resolved agents, each run's steps with theirs, the label not read as a name.
  const reply = { success: true, data: {
    fleet: { version: 1, entries: [{ key: "fleet-1", agent: "buy-box" }], totalActive: 1, topLevelAsyncCapacity: { used: 2, limit: 2 }, omitted: 0 },
    asyncSnapshot: { runs: [
      { id: "a", kind: "subagent", label: "bb", state: "running", children: [{ id: "step:0", kind: "step", label: "bb", state: "running", agent: "buy-box" }] },
      { id: "b", kind: "subagent", label: "delegate", state: "paused", children: [{ id: "step:0", kind: "step", label: "delegate", state: "paused", agent: "delegate" }] },
      { id: "c", kind: "subagent", label: "oracle", state: "complete", children: [{ id: "step:0", kind: "step", label: "oracle", state: "complete", agent: "oracle" }] },
      { id: "d", kind: "subagent", label: "researcher", state: "running" },
    ] } } };
  const read = readStatus(reply)!;
  expect([...read.held].sort()).toEqual(["buy-box", "delegate"]);
  expect(read.full).toBe(true);
  expect(read.runs.get("c")).toEqual({ state: "complete", agents: new Set(["oracle"]) });
  expect([readStatus({ success: false }), readStatus({ success: true, data: {} })]).toEqual([undefined, undefined]);
});

it("refuses a second job for a named helper while it works, and starts another helper meanwhile", async () => {
  let turn = 0;
  const { box, model, tab } = await boxWith((body) => {
    const helper = helpers({ "JOB-A": 60, "JOB-C": 60 })(body);
    if (helper !== undefined) return helper;
    turn += 1;
    if (turn === 1) return { role: "parent-1", answer: { parts: [start("delegate", "JOB-A: check B0A")] } };
    if (turn === 2) return { role: "parent-2", answer: { parts: [start("delegate", "JOB-B: check B0B")] } };
    if (turn === 3) return { role: "parent-3", answer: { parts: [start(GENERAL, "JOB-C: titles of B0C")] } };
    return { role: "parent-4", answer: text("PARENT-DONE") };
  });
  box.prompt("Check B0A and B0B, and write titles for B0C.");
  await box.until(said("PARENT-DONE"), 90_000);
  expect(ended(box, "subagent").map((frame) => frame["isError"] === true)).toEqual([false, true, false]);
  expect(model.asked.find((one) => one.role === "parent-3")!.last).toContain(busy("delegate"));
  await eventually(() => cards(tab), (all) => all.length === 2, 30_000);
  expect(ran(model, "JOB-B")).toBe(0);
}, 180_000);

it("lets one of two calls for a named helper in one message through, and starts two of the general helper", async () => {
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
  expect(calls.filter((frame) => frame["isError"] === true).map((frame) => JSON.stringify(frame).includes(busy("delegate")))).toEqual([true]);
  const now = await eventually(() => cards(tab), (all) => all.length === 3, 30_000);
  expect(now.map((one) => one.name.slice(0, 5)).filter((name) => name === "JOB-G" || name === "JOB-H").sort()).toEqual(["JOB-G", "JOB-H"]);
}, 180_000);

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
  const waits = said.filter((one) => one.key === "k2" && one.state === "waiting");
  expect(waits).toHaveLength(2);
  expect(waits[1]!.at).toBe(waits[0]!.at);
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
  expect(ended(box, "subagent").map((frame) => frame["isError"] === true)).toEqual([true]);
  expect(model.asked.find((one) => one.role === "parent-told")!.last).toContain(busy("delegate"));
  const done = await eventually(() => order(tab, ["JOB-1", "JOB-2"]), (all) => all.length === 2 && all.every((one) => one.state === "done"), 60_000);
  expect(done.map((one) => one.name.slice(0, 5))).toEqual(["JOB-1", "JOB-2"]);
  expect(ran(model, "JOB-M")).toBe(0);
}, 180_000);

it("holds a helper by its canonical name: a job asked by an alias it was started by waits for the same helper by its own name", async () => {
  const checker = "---\nname: checker\naliases: guard-check\ndescription: Checks a listing\nsystemPromptMode: append\n---\n\nYou check a listing.\n";
  const { box, model, tab } = await boxWith((body) => helpers({ "JOB-A1": 1, "JOB-C1": 8, "JOB-A2": 2 })(body) ?? { role: "parent", answer: text("NOTED") }, { agents: { checker } });
  box.prompt("/fire guard-check ka1 JOB-A1: check B0A");
  await eventually(() => card(tab, "JOB-A1")?.state, (state) => state === "done", 60_000);
  box.prompt("/fire checker kc1 JOB-C1: check B0C");
  await eventually(() => ran(model, "JOB-C1"), (n) => n === 1, 30_000);
  box.prompt("/fire guard-check ka2 JOB-A2: check B0A");
  const done = await eventually(() => order(tab, ["JOB-C1", "JOB-A2"]), (all) => all.length === 2 && all.every((one) => one.state === "done"), 60_000);
  expect(done[1]!.at!).toBeGreaterThanOrEqual(done[0]!.ended!);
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
  expect(ended(box, "subagent").map((frame) => frame["isError"] === true)).toEqual([true]);
  expect(model.asked.find((one) => one.role === "parent-told")!.last).toContain(busy("delegate"));
  expect(ran(model, "JOB-R")).toBe(1);
}, 180_000);

it("keeps a due job in line while both slots are taken and starts it when one frees, and tells cx once of a helper that cannot start", async () => {
  const { box, model, tab } = await boxWith((body) => helpers({ "JOB-F1": 6, "JOB-F2": 30, "JOB-F3": 2 })(body) ?? { role: "parent", answer: text("NOTED") });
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
  expect(model.asked.filter((one) => one.role === "parent").at(-1)!.last).toContain("A scheduled task's job for nosuch-helper was not started: ");
}, 180_000);
