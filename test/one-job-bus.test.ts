import { EventEmitter } from "node:events";
import { expect, it } from "vitest";
import { DUE, DUE_STATE, JOB, namedHelper, oneJob, RUN, RUN_STATE, type DueRequest, type RunState } from "../extensions/one-job.js";

/**
 * pi as the extension meets it, on a bus whose listeners run before `emit` returns, and a stand-in for pi-subagents' control: its runs
 * as `status` reports them, each `spawn` a run that starts at once, and, where the test says so, no answer at all.
 */
function world(options: { readonly announce?: boolean; readonly removed?: (cwd: string, agent: string) => Promise<{ readonly name: string; readonly off: boolean } | undefined> } = {}) {
  const bus = new EventEmitter();
  const hooks = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  const runs = new Map<string, { agent: string; state: string }>();
  const spawns: string[] = [];
  const states: RunState[] = [];
  const told: string[] = [];
  let answering = true;
  let n = 0;
  const events = { emit: (name: string, data: unknown) => { bus.emit(name, data); }, on: (name: string, handler: (data: unknown) => void) => { bus.on(name, handler); return () => { bus.off(name, handler); }; } };
  bus.on("subagents:rpc:v1:request", (request: { requestId: string; method: string; params: { agent?: string; task?: string } }) => {
    if (!answering) return;
    const reply = (data: unknown): void => { setTimeout(() => bus.emit(`subagents:rpc:v1:reply:${request.requestId}`, { version: 1, requestId: request.requestId, success: true, data }), 1); };
    if (request.method === "status") {
      const live = [...runs].filter(([, one]) => one.state === "running");
      reply({ fleet: { version: 1, entries: live.map(([, one]) => ({ agent: one.agent })), topLevelAsyncCapacity: { used: live.length, limit: 2 } },
        asyncSnapshot: { runs: [...runs].map(([id, one]) => ({ id, kind: "subagent", label: one.agent, state: one.state, children: [{ id: "step:0", kind: "step", agent: one.agent, state: one.state }] })) } });
    }
    if (request.method === "spawn") {
      const id = `run-${++n}`;
      spawns.push(String(request.params.task));
      runs.set(id, { agent: String(request.params.agent), state: "running" });
      reply({});
      if (options.announce !== false) setTimeout(() => bus.emit("subagent:async-started", { id, agent: request.params.agent, toolCallId: `rpc-spawn-${request.requestId}` }), 2);
    }
  });
  bus.on(RUN_STATE, (state: RunState) => { states.push(state); });
  const dueStates: Record<string, unknown>[] = [];
  bus.on(DUE_STATE, (state: Record<string, unknown>) => { dueStates.push(state); });
  const jobs: Record<string, unknown>[] = [];
  bus.on(JOB, (job: Record<string, unknown>) => { jobs.push({ ...job }); });
  const pi = { events, on: (name: string, hook: (event: unknown, ctx: unknown) => unknown) => { hooks.set(name, hook); }, sendMessage: (message: { content: string }) => { told.push(message.content); } };
  oneJob(pi as never, { askMs: 50, staleMs: 100, removed: options.removed ?? (async () => undefined) });
  const fire = (key: string, task: string): void => { events.emit(RUN, { version: 1, agent: "buy-box", key, task }); };
  const end = (id: string, announce: boolean): void => { runs.get(id)!.state = "complete"; if (announce) bus.emit("subagent:async-complete", { id, state: "complete", timestamp: Date.now() }); };
  return { runs, spawns, states, dueStates, told, fire, end, jobs, events, answer: (on: boolean) => { answering = on; } };
}
const settle = (ms = 30): Promise<void> => new Promise((done) => setTimeout(done, ms));

it("a run whose end never came is let go at the next due time, once pi-subagents says nothing runs behind it, and the line runs", async () => {
  const w = world();
  w.fire("k1", "Check A");
  await settle();
  expect(w.spawns).toEqual(["Check A"]);
  // The run ends; its end is never heard. The next due time asks pi-subagents, which says nothing runs: the hold goes, and it starts.
  w.end("run-1", false);
  w.fire("k2", "Check B");
  await settle(60);
  expect(w.spawns).toEqual(["Check A", "Check B"]);
  expect(w.states.filter((one) => one.key === "k1").map((one) => one.state)).toEqual(["waiting", "running", "done"]);
  // While that one runs, the next waits; its end, heard, starts it.
  w.fire("k3", "Check C");
  await settle(60);
  expect(w.spawns).toEqual(["Check A", "Check B"]);
  w.end("run-2", true);
  await settle(60);
  expect(w.spawns).toEqual(["Check A", "Check B", "Check C"]);
});

it("a start whose run was never seen holds its helper only until it is older than the bound and pi-subagents says nothing runs", async () => {
  const w = world({ announce: false });
  w.fire("k1", "Check A");
  await settle();
  expect(w.spawns).toEqual(["Check A"]);
  // Its run is never announced, and pi-subagents' status holds none.
  w.runs.clear();
  w.fire("k2", "Check B");
  await settle(20);
  // Within the bound the start may still be on its way: nothing more starts.
  expect(w.spawns).toEqual(["Check A"]);
  await settle(120);
  w.fire("k3", "Check C");
  await settle(60);
  expect(w.spawns).toEqual(["Check A", "Check B"]);
});

it("with no status answer nothing starts, nothing is lost and nothing starts twice; the next due time asks again", async () => {
  const w = world();
  w.answer(false);
  w.fire("k1", "Check A");
  w.fire("k2", "Check B");
  await settle(120);
  expect(w.spawns).toEqual([]);
  expect(w.told).toEqual([]);
  // k1 due again while it waits: still once. pi-subagents answers again from here.
  w.answer(true);
  w.fire("k1", "Check A");
  await settle(60);
  expect(w.spawns).toEqual(["Check A"]);
  w.end("run-1", true);
  await settle(60);
  expect(w.spawns).toEqual(["Check A", "Check B"]);
  expect(w.states.filter((one) => one.key === "k1" && one.state === "waiting")).toHaveLength(1);
});

it("a task due again while its earlier run waits or works is not started again and says nothing new; another task for the helper still waits its turn", async () => {
  const w = world();
  w.fire("k1", "Check A");
  await settle();
  expect(w.spawns).toEqual(["Check A"]);
  // The next interval comes before the first check ends.
  w.fire("k1", "Check A");
  w.fire("k2", "Check B");
  await settle(60);
  expect(w.spawns).toEqual(["Check A"]);
  expect(w.states.filter((one) => one.key === "k1").map((one) => one.state)).toEqual(["waiting", "running"]);
  w.end("run-1", true);
  await settle(60);
  expect(w.spawns).toEqual(["Check A", "Check B"]);
  // Once its run has ended, the task's next due time runs it again.
  w.end("run-2", true);
  w.fire("k1", "Check A");
  await settle(60);
  expect(w.spawns).toEqual(["Check A", "Check B", "Check A"]);
});

it("a job asked for with its task's name hands that name on with the task for its card; a request with none, as cx-schedule sent before, hands the task alone", async () => {
  const w = world();
  const named = { version: 1, agent: "buy-box", key: "k1", task: "Buy Box check of B0EXAMPLE1.", name: "  Buy Box guard " } as Record<string, unknown>;
  w.events.emit(RUN, named);
  await settle();
  w.end("run-1", true);
  await settle(60);
  w.fire("k2", "Buy Box check of B0EXAMPLE2.");
  await settle(60);
  expect(named["taken"]).toBe(true);
  expect(w.spawns).toEqual(["Buy Box check of B0EXAMPLE1.", "Buy Box check of B0EXAMPLE2."]);
  expect(w.jobs).toEqual([
    { toolCallId: expect.stringMatching(/^rpc-spawn-/), task: "Buy Box check of B0EXAMPLE1.", name: "Buy Box guard" },
    { toolCallId: expect.stringMatching(/^rpc-spawn-/), task: "Buy Box check of B0EXAMPLE2." },
  ]);
});

it("a job whose helper came with a plugin the seller switched off is not started; cx is told the seller switched it off and the task waits, the plugin named as the list names it", async () => {
  for (const plugin of ["@example/guard", "@example/notes"]) {
    const off = world({ removed: async () => ({ name: plugin, off: true }) });
    off.fire("k1", "Check A");
    await settle(60);
    expect([off.spawns, off.states.map((one) => one.state)]).toEqual([[], ["waiting", "not-started"]]);
    expect(off.told).toEqual([`The scheduled task with id k1 named the helper buy-box, which was not started: buy-box came with ${plugin}, which the seller switched off on the plugins page. ` +
      `The task waits, meeting the same refusal at each due time, until it is paused or changed or the seller switches ${plugin} back on.`]);
  }
});

it("a job whose helper the check says came with a removed or switched-off plugin is not started and cx is told; a check that fails or throws starts it as before", async () => {
  const named = world({ removed: async () => ({ name: "@example/guard", off: false }) });
  named.fire("k1", "Check A");
  await settle(60);
  expect([named.spawns, named.states.map((one) => one.state), named.told.length]).toEqual([[], ["waiting", "not-started"], 1]);
  expect(named.told[0]).toContain("buy-box came with @example/guard, which is no longer installed or is switched off.");
  for (const removed of [async () => { throw new Error("no answer"); }, () => Promise.reject(new Error("no answer"))]) {
    const failing = world({ removed });
    failing.fire("k1", "Check A");
    await settle(60);
    expect([failing.spawns, failing.told]).toEqual([["Check A"], []]);
  }
});

it("reads the helper a scheduled prompt names on its first line, and the task after it", () => {
  expect(namedHelper("helper: buy-box\n\nCheck A")).toEqual({ agent: "buy-box", task: "Check A" });
  expect(namedHelper("Check A")).toBeUndefined();
  expect(namedHelper("helper: buy-box")).toBeUndefined();
  expect(namedHelper("Helper: buy-box\nCheck A")).toBeUndefined();
});

it("takes a due task whose prompt names a helper, from cx-schedule's event as from its own, and says its states on both channels", async () => {
  const w = world();
  const due: DueRequest = { version: 1, key: "t1", name: "Morning check", prompt: "helper: buy-box\nCheck A" };
  w.events.emit(DUE, due);
  expect(due.taken).toEqual({ by: "cx-subagents" });
  await settle();
  expect(w.spawns).toEqual(["Check A"]);
  expect(w.jobs.at(-1)).toMatchObject({ task: "Check A", name: "Morning check" });
  w.end("run-1", true);
  await settle(60);
  expect(w.states.map((one) => one.state)).toEqual(["waiting", "running", "done"]);
  expect(w.dueStates.map((one) => [one["key"], one["state"], one["by"]])).toEqual([["t1", "waiting", "buy-box"], ["t1", "running", "buy-box"], ["t1", "done", "buy-box"]]);
  // A job asked on this package's own event is said on cx-schedule's channel too.
  w.fire("t2", "Check B");
  await settle();
  expect(w.dueStates.at(-1)).toMatchObject({ key: "t2", state: "running", by: "buy-box" });
});

it("leaves a due task untaken where its prompt names no helper or its version is not one it knows, so cx-schedule gives it to cx", async () => {
  const w = world();
  const plain: DueRequest = { version: 1, key: "t1", prompt: "Check A" };
  const later = { version: 2, key: "t2", prompt: "helper: buy-box\nCheck B" };
  w.events.emit(DUE, plain);
  w.events.emit(DUE, later);
  await settle();
  expect(plain.taken).toBeUndefined();
  expect((later as { taken?: unknown }).taken).toBeUndefined();
  expect(w.spawns).toEqual([]);
  expect(w.dueStates).toEqual([]);
});
