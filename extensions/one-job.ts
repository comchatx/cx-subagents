import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { NO_CLOCK_MS, SUBAGENT_TOOL } from "./hand-out.js";

/**
 * What another package sends on the session's bus to have a named helper do a job, as cx-schedule does for a task whose first line
 * names one: `key` is the task's id. The bus calls each listener before `emit` returns, so the request comes back with `taken` set where
 * this package is installed, and the sender, finding it unset, gives the work to cx itself.
 */
export const RUN = "cx-subagents:run:v1";
export type RunRequest = { readonly version: 1; readonly agent: string; readonly task: string; readonly key?: string; taken?: boolean };

/**
 * How a job another package asked for stands, sent on the session's bus under its key: `waiting` in its helper's line since `at`;
 * `running` since its run's start; its run's end at `at`, with `started`; or `not-started`, dropped at `at`.
 */
export const RUN_STATE = "cx-subagents:run:v1:state";
export type EndState = "done" | "failed" | "stopped" | "paused" | "timeout";
export type RunState = { readonly version: 1; readonly key: string; readonly agent: string; readonly state: "waiting" | "running" | "not-started" | EndState; readonly at: number; readonly started?: number };

/** A run's end as pi-subagents reports it: at its time limit, paused, stopped, done, or else failed. */
export function endState(event: Record<string, unknown>): EndState {
  const state = typeof event["state"] === "string" ? event["state"] : undefined;
  if (event["timedOut"] === true) return "timeout";
  if (state === "paused") return "paused";
  if (event["stopped"] === true || state === "stopped") return "stopped";
  if (state === "complete" || (state === undefined && event["success"] === true)) return "done";
  return "failed";
}

/** The task of a job this package starts, under the call id pi-subagents gives the run (`rpc-spawn-<requestId>`), for its card. */
export const JOB = "cx-subagents:job";

const STARTED = "subagent:async-started";
const COMPLETE = "subagent:async-complete";
const RPC_REQUEST = "subagents:rpc:v1:request";
const RPC_REPLY = "subagents:rpc:v1:reply:";
/** The states of a run pi-subagents' status names that hold its helper: at work, waiting its turn, or paused and able to go on. */
const HOLDING = new Set(["queued", "running", "paused"]);
/** How many names, runs and calls each map keeps, the oldest let go first: a session's runs, far past what two slots hold at once. */
const KEPT = 200;

/**
 * The package's own agent, `agents/helper.md`: each call of it starts a new helper with a card of its own, so a job for it never meets
 * one already at work. Every other agent, a plugin's named helper such as `buy-box`, is one helper and takes one job at a time.
 */
export const GENERAL = "helper";

/** The words cx's call is refused with: which helper, and when it is free. */
export const busy = (agent: string): string =>
  `${agent} is still on a job: a helper takes one job at a time. It is free when that job ends, and its end wakes you.`;

/** The words cx's call is refused with where pi-subagents' status could not be read. */
export const unread = (agent: string): string =>
  `Whether ${agent} is on a job could not be read just now, so this job was not started.`;

/** The words cx is told with when a job another package asked for was not started, the reason after them. */
export const notStarted = (agent: string, reason: string): string =>
  `A scheduled task's job for ${agent} was not started: ${reason} The task runs again at its next time.`;

const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {});
const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() !== "" && value !== "null" ? value : undefined);
const kept = <K, V>(map: Map<K, V>): void => { for (const old of map.keys()) { if (map.size <= KEPT) return; map.delete(old); } };

/**
 * The agent a `subagent` call starts a new job for: a single run's `agent`. A call with an `action` manages runs (a `resume` is read by
 * `resumed`); a workflow starts its children from its script, which the call does not name.
 */
export function agentOf(input: unknown): string | undefined {
  const call = record(input);
  if (text(call["action"]) !== undefined || text(call["workflow"]) !== undefined || text(call["script"]) !== undefined) return undefined;
  return text(call["agent"]);
}

/** The run a `subagent` call's `resume` continues; none for any other call. */
export function resumed(input: unknown): string | undefined {
  const call = record(input);
  return text(call["action"]) === "resume" ? text(call["id"]) ?? text(call["runId"]) : undefined;
}

/** What a `status` reply tells: the agents a run holds and whether every slot is taken; none where the reply is no successful status. */
export type Status = { readonly held: ReadonlySet<string>; readonly full: boolean; readonly runs: ReadonlyMap<string, { readonly state: string; readonly agents: ReadonlySet<string> }> };

/**
 * A `status` reply read: each run's agents are its steps' `agent` and the fleet's resolved `agent`, pi-subagents' canonical names, never
 * a run's label; a run holds them while queued, running or paused. Every slot is taken where the fleet's capacity says so.
 */
export function readStatus(reply: unknown): Status | undefined {
  const answer = record(reply);
  const data = record(answer["data"]);
  const fleet = record(data["fleet"]);
  if (answer["success"] !== true || !Array.isArray(fleet["entries"])) return undefined;
  const held = new Set<string>();
  for (const entry of fleet["entries"]) { const agent = text(record(entry)["agent"]); if (agent !== undefined) held.add(agent); }
  const runs = new Map<string, { state: string; agents: Set<string> }>();
  const walk = (node: Record<string, unknown>, into: Set<string>): void => {
    const agent = text(node["agent"]);
    if (agent !== undefined) into.add(agent);
    for (const child of Array.isArray(node["children"]) ? node["children"] : []) walk(record(child), into);
  };
  const listed = record(data["asyncSnapshot"])["runs"];
  for (const run of Array.isArray(listed) ? listed.map(record) : []) {
    const agents = new Set<string>();
    walk(run, agents);
    const state = String(run["state"]);
    const id = text(run["id"]);
    if (id !== undefined) runs.set(id, { state, agents });
    if (HOLDING.has(state)) for (const agent of agents) held.add(agent);
  }
  const capacity = record(fleet["topLevelAsyncCapacity"]);
  const full = typeof capacity["used"] === "number" && typeof capacity["limit"] === "number" && capacity["used"] >= capacity["limit"];
  return { held, full, runs };
}

type Waiting = { readonly key: string; readonly agent: string; readonly task: string; readonly since: number };

/**
 * One helper, one job. A helper is held from the moment a job for it is let through, before anything is awaited, until pi-subagents
 * says that job's run ended; pi-subagents' own status, read after, holds it too for a run this package did not let through. cx's call
 * for a held helper, or one with jobs waiting, is refused with `busy`, and cx judges what to do (decision D233); an unreadable status
 * refuses with `unread`. A job another package asks for on `RUN` waits in that helper's line, keyed by its task, a task already waiting
 * added once; at each run's end the first in line starts, by pi-subagents' own `spawn`, with no turn of cx's. Each call of `GENERAL`
 * starts a new helper, so its jobs are never held, only started one after another. Names are pi-subagents' canonical ones, learned as
 * each run starts.
 */
export function oneJob(pi: ExtensionAPI): void {
  /** The helper each job let through holds, by who asked: a `subagent` call's id or `rpc-spawn-<requestId>`; its run once it starts. */
  const holding = new Map<string, { by: string; run?: string }>();
  const holder = new Map<string, string>();
  const line = new Map<string, Waiting[]>();
  /** The canonical name pi-subagents gave each name a job was asked by, learned when its run starts. */
  const canonical = new Map<string, string>();
  const asked = new Map<string, string>();
  const agentOfRun = new Map<string, string>();
  /** The key each job another package asked for runs under, by who asked, then by its run, with its start. */
  const keyOf = new Map<string, Waiting>();
  const jobOfRun = new Map<string, { readonly job: Waiting; readonly started: number }>();
  let requests = 0;

  const identity = (name: string): string => canonical.get(name) ?? name;
  const nextId = (): string => `cx-subagents-job-${process.pid}-${requests++}`;
  const ask = (requestId: string, method: string, params: Record<string, unknown>): Promise<Record<string, unknown>> => new Promise((done) => {
    const off = pi.events.on(`${RPC_REPLY}${requestId}`, (reply) => { if (typeof off === "function") off(); done(record(reply)); });
    pi.events.emit(RPC_REQUEST, { version: 1, requestId, method, params, source: { extension: "cx-subagents" } });
  });
  const status = async (): Promise<Status | undefined> => readStatus(await ask(nextId(), "status", {}));
  const hold = (agent: string, by: string): void => { holding.set(agent, { by }); holder.set(by, agent); kept(holder); };
  const letGo = (by: string): string | undefined => {
    const agent = holder.get(by);
    holder.delete(by);
    if (agent !== undefined && holding.get(agent)?.by === by) holding.delete(agent);
    return agent;
  };
  const waiting = (agent: string): Waiting[] => line.get(agent) ?? [];
  const report = (job: Waiting, state: RunState["state"], at: number, started?: number): void => {
    pi.events.emit(RUN_STATE, { version: 1, key: job.key, agent: job.agent, state, at, ...(started === undefined ? {} : { started }) } satisfies RunState);
  };
  const tell = (agent: string, reason: string): void => {
    pi.sendMessage({ customType: "cx-subagents-job", content: notStarted(agent, reason), display: false }, { triggerTurn: true, deliverAs: "followUp" });
  };

  /** The first job in the helper's line, started where the helper is free and a slot is open; otherwise it stays first. */
  const drain = (agent: string): void => {
    const next = waiting(agent)[0];
    if (next === undefined || holding.has(agent)) return;
    const requestId = nextId();
    const by = `rpc-spawn-${requestId}`;
    hold(agent, by);
    void (async () => {
      const now = await status();
      if (now === undefined) {
        letGo(by);
        waiting(agent).shift();
        report(next, "not-started", Date.now());
        tell(next.agent, "whether the helper was on a job could not be read.");
        drain(agent);
        return;
      }
      if ((agent !== GENERAL && now.held.has(agent)) || now.full) { letGo(by); return; }
      waiting(agent).shift();
      asked.set(by, next.agent);
      kept(asked);
      keyOf.set(by, next);
      kept(keyOf);
      pi.events.emit(JOB, { toolCallId: by, task: next.task });
      const reply = await ask(requestId, "spawn", { agent: next.agent, task: next.task, context: "fresh", timeoutMs: NO_CLOCK_MS });
      if (reply["success"] !== true) {
        letGo(by);
        keyOf.delete(by);
        report(next, "not-started", Date.now());
        tell(next.agent, text(record(reply["error"])["message"]) ?? "pi-subagents gave no reason.");
        drain(agent);
      } else if (agent === GENERAL) {
        letGo(by);
        drain(agent);
      }
    })();
  };

  pi.on("tool_call", async (event) => {
    if (event.toolName !== SUBAGENT_TOOL) return undefined;
    const fresh = agentOf(event.input);
    if (fresh !== undefined) {
      const agent = identity(fresh);
      if (agent === GENERAL) return undefined;
      // Held before anything is awaited, so a second start for the helper meanwhile, a call or a due job, finds it held.
      if (holding.has(agent) || waiting(agent).length > 0) return { block: true, reason: busy(fresh) };
      hold(agent, event.toolCallId);
      asked.set(event.toolCallId, fresh);
      kept(asked);
      const now = await status();
      if (now === undefined) { letGo(event.toolCallId); return { block: true, reason: unread(fresh) }; }
      if (now.held.has(agent)) { letGo(event.toolCallId); return { block: true, reason: busy(fresh) }; }
      return undefined;
    }
    const back = resumed(event.input);
    if (back === undefined) return undefined;
    const known = agentOfRun.get(back);
    if (known !== undefined && identity(known) === GENERAL) return undefined;
    // The same job going on: a resume of the run that holds the helper.
    if (known !== undefined && holding.get(identity(known))?.run === back) return undefined;
    const now = await status();
    if (now === undefined) return { block: true, reason: unread(known ?? "the helper") };
    const run = now.runs.get(back);
    if (run !== undefined && HOLDING.has(run.state)) return undefined;
    // A run that ended, brought back, is a new job for its helper: checked and held with nothing awaited between.
    const agents = [...(run?.agents ?? (known === undefined ? [] : [known]))].map(identity).filter((agent) => agent !== GENERAL);
    const taken = agents.find((agent) => holding.has(agent) || now.held.has(agent) || waiting(agent).length > 0);
    if (taken !== undefined) return { block: true, reason: busy(taken) };
    for (const agent of agents) hold(agent, event.toolCallId);
    return undefined;
  });

  pi.on("tool_result", (event) => {
    const agent = holder.get(event.toolCallId);
    if (agent !== undefined && holding.get(agent)?.run === undefined) { letGo(event.toolCallId); drain(agent); }
  });

  pi.events.on(STARTED, (data) => {
    const event = record(data);
    const run = text(event["id"]);
    const agent = text(event["agent"]);
    const by = text(event["toolCallId"]);
    if (run === undefined || agent === undefined) return;
    agentOfRun.set(run, agent);
    kept(agentOfRun);
    if (by === undefined) return;
    const job = keyOf.get(by);
    if (job !== undefined) {
      const started = Date.now();
      jobOfRun.set(run, { job, started });
      kept(jobOfRun);
      report(job, "running", started);
    }
    const named = asked.get(by);
    if (named !== undefined && named !== agent) { canonical.set(named, agent); kept(canonical); }
    const was = holder.get(by);
    if (was === undefined) return;
    // The helper is held under its canonical name from here on.
    if (holding.get(was)?.by === by) holding.delete(was);
    if (agent !== GENERAL) { holding.set(agent, { by, run }); holder.set(by, agent); } else holder.delete(by);
  });

  pi.events.on(COMPLETE, (data) => {
    const event = record(data);
    const run = text(event["id"]) ?? text(event["runId"]);
    for (const held of [...holding.values()]) if (held.run !== undefined && held.run === run) letGo(held.by);
    const ran = run === undefined ? undefined : jobOfRun.get(run);
    if (ran !== undefined) report(ran.job, endState(event), typeof event["timestamp"] === "number" ? event["timestamp"] : Date.now(), ran.started);
    // A run's end frees its helper, or a slot: every line tries its first job, once pi-subagents' own handlers of the end have run.
    // Meanwhile a call for a helper with jobs waiting is refused, so none goes before them.
    setTimeout(() => { for (const agent of [...line.keys()]) drain(agent); }, 0);
  });

  pi.events.on(RUN, (data) => {
    const request = data as RunRequest;
    const named = text(request?.agent);
    if (request?.version !== 1 || named === undefined || typeof request.task !== "string") return;
    request.taken = true;
    const agent = identity(named);
    const key = text(request.key) ?? request.task;
    const jobs = waiting(agent);
    const already = jobs.find((one) => one.key === key);
    const job = already ?? { key, agent: named, task: request.task, since: Date.now() };
    if (already === undefined) jobs.push(job);
    line.set(agent, jobs);
    report(job, "waiting", job.since);
    drain(agent);
  });

  pi.on("session_shutdown", () => { holding.clear(); holder.clear(); line.clear(); keyOf.clear(); jobOfRun.clear(); });
}

export default function (pi: ExtensionAPI): void {
  oneJob(pi);
}
