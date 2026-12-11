import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { readCard, TAB, type ReadCard } from "../extensions/board-cards.js";
import { agentOf, busy, GENERAL, heldAgents, RUN } from "../extensions/one-job.js";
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

/** A test's own extension: `/fire <agent> <task>` sends this package's start request as cx-schedule does, and notes whether it was taken. */
const FIRE = `import { appendFileSync } from "node:fs";
import { join } from "node:path";
export default function (pi) {
  pi.registerCommand("fire", { description: "fire", handler: async (args, ctx) => {
    const [agent, ...task] = String(args).trim().split(" ");
    const request = { version: 1, agent, task: task.join(" ") };
    pi.events.emit(${JSON.stringify(RUN)}, request);
    appendFileSync(join(ctx.cwd, "fired.jsonl"), JSON.stringify({ agent, taken: request.taken === true }) + "\\n");
  } });
}
`;

async function boxWith(script: Script, options: { readonly fire?: boolean; readonly slots?: number } = {}) {
  const model = await scriptedModel(script);
  closers.push(model.close);
  const box = new Box(model.url, { ...(options.fire === true ? { extension: FIRE } : {}), ...(options.slots === undefined ? {} : { subagent: { maxActiveAsyncRunsPerSession: options.slots } }) });
  boxes.push(box);
  mkdirSync(join(box.home, "tenant", "board", PERSON), { recursive: true });
  return { box, model, tab: join(box.home, "tenant", "board", PERSON, TAB) };
}

const cards = (tab: string): ReadCard[] => {
  if (!existsSync(tab)) return [];
  return readdirSync(tab).filter((name) => !name.startsWith(".")).sort().flatMap((name) => readCard(name, readFileSync(join(tab, name), "utf8")) ?? []);
};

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

/** A helper whose task holds `marker`, its session opened by pi-subagents' `Task:`, takes `seconds` to answer `<marker>-DONE`. */
const working = (body: Body, marker: string, seconds: number): { role: string; answer: Answer } | undefined => {
  const first = firstUser(body);
  if (!first.startsWith("Task:") || !first.includes(marker)) return undefined;
  return { role: marker, answer: { ...text(`${marker}-DONE`), holdMs: seconds * 1000 } };
};

const ended = (box: Box, toolName: string) => box.frames.filter(({ frame }) => frame["type"] === "tool_execution_end" && frame["toolName"] === toolName).map(({ frame }) => frame);

it("reads the agent a call starts a job for, and the agents pi-subagents holds a run of, at work, queued or paused", () => {
  expect(agentOf({ agent: "buy-box", task: "Check" })).toBe("buy-box");
  expect([agentOf({ action: "resume", id: "r1", agent: "buy-box" }), agentOf({ workflow: "./sweep.js" }), agentOf({ agent: "null" }), agentOf(undefined)]).toEqual([undefined, undefined, undefined, undefined]);
  const reply = { success: true, data: { asyncSnapshot: { runs: [
    { id: "a", kind: "subagent", label: "buy-box", state: "running", children: [{ id: "a.0", kind: "step", label: "buy-box", state: "running", agent: "buy-box" }] },
    { id: "b", kind: "subagent", label: "helper", state: "paused" },
    { id: "c", kind: "subagent", label: "delegate", state: "queued" },
    { id: "d", kind: "subagent", label: "researcher", state: "complete", children: [{ id: "d.0", kind: "step", label: "researcher", state: "complete", agent: "researcher" }] },
    { id: "e", kind: "subagent", label: "oracle", state: "failed" },
  ] } } };
  expect([...heldAgents(reply)].sort()).toEqual(["buy-box", "delegate", "helper"]);
  expect([...heldAgents({ success: false })]).toEqual([]);
});

it("gives a named helper one job: a second job for it is refused with the reason, while another helper starts meanwhile", async () => {
  let turn = 0;
  const { box, model, tab } = await boxWith((body) => {
    const helper = working(body, "JOB-A", 60) ?? working(body, "JOB-C", 60);
    if (helper !== undefined) return helper;
    turn += 1;
    if (turn === 1) return { role: "parent-1", answer: { parts: [start("delegate", "JOB-A: Buy Box check of B0A")] } };
    if (turn === 2) return { role: "parent-2", answer: { parts: [start("delegate", "JOB-B: Buy Box check of B0B")] } };
    if (turn === 3) return { role: "parent-3", answer: { parts: [start(GENERAL, "JOB-C: titles of B0C")] } };
    return { role: "parent-4", answer: text("PARENT-DONE") };
  });
  box.prompt("Check B0A and B0B, and write titles for B0C.");
  await box.until(said("PARENT-DONE"), 90_000);
  const calls = ended(box, "subagent");
  expect(calls.map((frame) => frame["isError"] === true)).toEqual([false, true, false]);
  expect(JSON.stringify(calls[1])).toContain(busy("delegate"));
  expect(model.asked.find((one) => one.role === "parent-3")!.last).toContain(busy("delegate"));
  const now = await eventually(() => cards(tab), (all) => all.length === 2, 30_000);
  expect(now.map((card) => [card.name, card.state]).sort()).toEqual([["JOB-A: Buy Box check of B0A", "working"], ["JOB-C: titles of B0C", "working"]]);
  expect(model.asked.some((one) => one.role === "JOB-B")).toBe(false);
}, 180_000);

it("lets one of two calls for one named helper in the same message through and refuses the other, and starts two of the general helper", async () => {
  let turn = 0;
  const { box, tab } = await boxWith((body) => {
    const helper = working(body, "JOB-D", 60) ?? working(body, "JOB-E", 60) ?? working(body, "JOB-G", 60) ?? working(body, "JOB-H", 60);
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
  expect(now.map((card) => card.name.slice(0, 5)).filter((name) => name === "JOB-D" || name === "JOB-E")).toHaveLength(1);
  expect(now.map((card) => card.name.slice(0, 5)).filter((name) => name === "JOB-G" || name === "JOB-H").sort()).toEqual(["JOB-G", "JOB-H"]);
}, 180_000);

it("starts a scheduled job in its named helper with no turn of cx's, skips a start that meets the helper busy, and is woken once at the end", async () => {
  const { box, model, tab } = await boxWith((body) => {
    const helper = working(body, "JOB-S1", 8) ?? working(body, "JOB-S2", 8);
    if (helper !== undefined) return helper;
    return { role: "parent", answer: text("PARENT-SAW-THE-END") };
  }, { fire: true });
  const fired = (): { agent: string; taken: boolean }[] => {
    const file = join(box.home, "tenant", "fired.jsonl");
    return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { agent: string; taken: boolean }) : [];
  };
  box.prompt("/fire delegate JOB-S1: Buy Box check of B0S");
  const first = await eventually(() => cards(tab), (all) => all.length === 1, 30_000);
  expect(first.map((card) => [card.name, card.state, card.task])).toEqual([["JOB-S1: Buy Box check of B0S", "working", "JOB-S1: Buy Box check of B0S"]]);
  await eventually(() => model.asked.filter((one) => one.role === "JOB-S1").length, (n) => n >= 1, 30_000);
  box.prompt("/fire delegate JOB-S2: Buy Box check of B0S");
  await eventually(fired, (all) => all.length === 2, 10_000);
  await pause(3_000);
  expect(fired()).toEqual([{ agent: "delegate", taken: true }, { agent: "delegate", taken: true }]);
  expect(cards(tab)).toHaveLength(1);
  expect(model.asked.filter((one) => one.role === "parent")).toHaveLength(0);
  await box.until(said("PARENT-SAW-THE-END"), 60_000);
  await pause(2_000);
  const parent = model.asked.filter((one) => one.role === "parent");
  expect(parent).toHaveLength(1);
  expect(parent[0]!.last).toContain("JOB-S1-DONE");
  expect(model.asked.some((one) => one.role === "JOB-S2")).toBe(false);
  expect((await eventually(() => cards(tab), (all) => all[0]?.state === "done", 30_000)).map((card) => card.name)).toEqual(["JOB-S1: Buy Box check of B0S"]);
}, 180_000);

it("tells cx once when a scheduled job is not started because both slots are taken", async () => {
  const { box, model, tab } = await boxWith((body) => {
    const helper = working(body, "JOB-F1", 60) ?? working(body, "JOB-F2", 60) ?? working(body, "JOB-F3", 60);
    if (helper !== undefined) return helper;
    return { role: "parent", answer: text("PARENT-TOLD") };
  }, { fire: true });
  box.prompt("/fire delegate JOB-F1: check B0F");
  await eventually(() => cards(tab), (all) => all.length === 1, 30_000);
  box.prompt(`/fire ${GENERAL} JOB-F2: titles of B0F`);
  await eventually(() => cards(tab), (all) => all.length === 2, 30_000);
  box.prompt("/fire oracle JOB-F3: review B0F");
  await box.until(said("PARENT-TOLD"), 60_000);
  await pause(2_000);
  const parent = model.asked.filter((one) => one.role === "parent");
  expect(parent).toHaveLength(1);
  expect(parent[0]!.last).toContain("A scheduled task's job for oracle was not started: ");
  expect(parent[0]!.last).toContain("capacity");
  expect(cards(tab)).toHaveLength(2);
  expect(model.asked.some((one) => one.role === "JOB-F3")).toBe(false);
}, 180_000);
