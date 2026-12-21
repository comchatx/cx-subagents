import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { helperControl, NO_CLOCK_MS, SUBAGENT_TOOL } from "./hand-out.js";
import { removedWith, type Gone } from "./removed-helper.js";

/**
 * What another package sends on the session's bus to have a named helper do a job, as cx-schedule does for a task whose first line
 * names one: `key` is the task's id, and `name`, where given, the task's own name, the job's title in its helper's list. The bus calls each listener before `emit` returns, so the request comes back with `taken` set where
 * this package is installed, and the sender, finding it unset, gives the work to cx itself.
 */
export const RUN = "cx-subagents:run:v1";
export type RunRequest = { readonly version: 1; readonly agent: string; readonly task: string; readonly key?: string; readonly name?: string; taken?: boolean };

/**
 * How a job another package asked for stands, sent on the session's bus under its key: `waiting` in its helper's line since `at`;
 * `running` since its run's start; its run's end at `at`, with `started`; or `not-started`, dropped at `at`.
 */
export const RUN_STATE = "cx-subagents:run:v1:state";
export type EndState = "done" | "failed" | "stopped" | "paused" | "timeout";
export type RunState = { readonly version: 1; readonly key: string; readonly agent: string; readonly state: "waiting" | "running" | "not-started" | EndState; readonly at: number; readonly started?: number };

/**
 * cx-schedule's word that a task is due, `{ version: 1, key, name?, prompt }`, its contract and its names. A prompt whose first line is
 * `helper: <agent>` is taken here: the request comes back with `taken: { by }`, and the rest of the prompt is the helper's job. Any other
 * is left as it came, and cx-schedule gives it to cx. The states of a job taken from either event are said on both channels, `RUN_STATE`
 * and cx-schedule's `DUE_STATE`, with `by` the helper that runs it.
 */
export const DUE = "cx-schedule:due:v1";
export const DUE_STATE = "cx-schedule:run:v1:state";
export type DueRequest = { readonly version: 1; readonly key: string; readonly name?: string; readonly prompt: string; taken?: { readonly by: string } };
const NAMED = /^helper:[ \t]*([A-Za-z0-9][A-Za-z0-9._-]*)[ \t]*\r?\n([\s\S]*\S[\s\S]*)$/;
/** The helper a prompt names on its first line and the task after it; none where it names none. */
export function namedHelper(prompt: unknown): { readonly agent: string; readonly task: string } | undefined {
  const named = typeof prompt === "string" ? NAMED.exec(prompt) : null;
  return named === null ? undefined : { agent: named[1]!, task: named[2]!.replace(/^\s+/, "") };
}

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
 * The package's own agent, `agents/helper.md`: cx's general helper. Like every other agent, a plugin's named helper such as `buy-box`,
 * it is one helper and takes one job at a time; a workflow, however many helpers it starts, is one job of it.
 */
export const GENERAL = "helper";
/** How pi-subagents' status names a workflow run (`kindForMode`, `src/runs/shared/async-status-projection.js:80` in 0.90.0). */
const WORKFLOW_KIND = "workflow";

/** The words cx's call is refused with: which helper, and when it is free. */
export const busy = (agent: string): string =>
  `${agent} is still on a job: a helper takes one job at a time. It is free when that job ends, and its end wakes you.`;

/** The words a `resume` is refused with where no run has the id as given, as a short id: whose run it is cannot be told from it. */
export const unknownRun = (id: string): string =>
  `No run has the id ${id}, so nothing was brought back. Ask again with the run's full id, as pi-subagents' status lists it.`;

/** The words cx's call is refused with where pi-subagents' status could not be read. */
export const unread = (agent: string): string =>
  `Whether ${agent} is on a job could not be read just now, so this job was not started.`;

/**
 * The words cx is told with when a job another package asked for was not started: the task, its helper and pi-subagents' reason by its
 * first line alone, whose further lines name the computer's folders and its agents; then that the same refusal comes at each due time.
 */
export const notStarted = (job: { readonly key: string; readonly agent: string; readonly name?: string }, reason: string, off?: string): string => {
  const first = reason.trim().split("\n")[0]!.trim();
  const task = job.name === undefined ? `with id ${job.key}` : `“${job.name}” (id ${job.key})`;
  return `The scheduled task ${task} named the helper ${job.agent}, which was not started: ${/[.?!]$/.test(first) ? first : `${first}.`} ` +
    (off === undefined ? `The task meets the same refusal at each due time until it is paused or changed, or the plugin that brings ${job.agent} is installed or switched back on.`
      : `The task waits, meeting the same refusal at each due time, until it is paused or changed or the seller switches ${off} back on.`);
};

const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {});
const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() !== "" && value !== "null" ? value : undefined);
/**
 * An agent's name as pi-subagents reads it before it looks the agent up: trimmed (`resolveAgentName`, `src/agents/agents.js:455` in
 * 0.90.0, not exported by the package, so its one step is mirrored here). The gate holds and compares the name pi-subagents runs.
 */
const agentName = (value: unknown): string | undefined => text(value)?.trim();
const kept = <K, V>(map: Map<K, V>): void => { for (const old of map.keys()) { if (map.size <= KEPT) return; map.delete(old); } };

/**
 * pi-subagents 0.90.0's `subagent` actions that start no work: its `SUBAGENT_ACTIONS` (`src/shared/types.js:133`, not exported by the
 * package) less `STARTS`. A call with one of these is admitted without a helper; any other call, with no action or an action not listed
 * here, is admitted by its owner.
 */
export const STARTS_NOTHING: ReadonlySet<string> = new Set([
  "list", "get", "models", "children.list", "guide", "validate", "create", "update", "delete", "eject", "disable", "enable", "reset",
  "mission.create", "mission.list", "mission.show", "mission.update", "mission.resolve-decision", "mission.attach-run", "mission.close",
  "worktree.discard", "worktree.cleanup", "lane.status", "lane.recordMerge", "lane.recordSupersession", "refine.show", "refine.rollback",
  "inspector.open", "inspector.command", "inspector.status", "inspector.close", "project.open", "project.status", "project.close", "status",
  "debug.run", "grant-spawn-budget", "interrupt", "steer", "stop", "command.status", "command.yield", "command.cancel", "dismiss", "doctor",
  "watchdog.status", "watchdog.check", "watchdog.configure", "watchdog.recommend-model", "schedule.create", "schedule.list",
  "schedule.show", "schedule.history", "schedule.pause", "schedule.resume", "schedule.delete",
]);

/** pi-subagents 0.90.0's `subagent` actions that can start work: a run brought back, an agent's refinement, a schedule run now. */
export const STARTS: readonly string[] = Object.freeze(["resume", "refine", "schedule.run", "schedule.run-due"]);

/**
 * The helper that owns a `subagent` call that can start work: the helper it names in `agent`, else the general helper, whatever else
 * the call holds; a schedule's run, the general helper's always. A call that starts nothing has none, and a `resume` is read by
 * `resumed`, by the run it brings back.
 */
export function agentOf(input: unknown): string | undefined {
  const call = record(input);
  const action = text(call["action"]);
  if (action !== undefined && (STARTS_NOTHING.has(action) || action === "resume")) return undefined;
  // A schedule's run is the general helper's whatever `agent` the call carries: pi-subagents runs the schedule's own target.
  if (action === "schedule.run" || action === "schedule.run-due") return GENERAL;
  return agentName(call["agent"]) ?? GENERAL;
}

/** A refused call, made pi-subagents' read-only `status`, so pi runs no job and its result is then the refusal's words (`refusedResult`). */
export function asStatus(input: Record<string, unknown>): void {
  for (const key of Object.keys(input)) delete input[key];
  input["action"] = "status";
}
export const refusedResult = (reason: string): { content: { type: "text"; text: string }[]; isError: false; details: { mode: "management"; refused: true; results: [] } } =>
  ({ content: [{ type: "text", text: reason }], isError: false, details: { mode: "management", refused: true, results: [] } });

/** The run a `subagent` call's `resume` continues; none for any other call. */
export function resumed(input: unknown): string | undefined {
  const call = record(input);
  return text(call["action"]) === "resume" ? text(call["id"]) ?? text(call["runId"]) : undefined;
}

/** What a `status` reply tells: the agents a run holds and whether every slot is taken; none where the reply is no successful status. */
export type Status = { readonly held: ReadonlySet<string>; readonly full: boolean; readonly runs: ReadonlyMap<string, { readonly state: string; readonly agents: ReadonlySet<string> }> };

/**
 * A `status` reply read: each run's agents are its steps' `agent` and the fleet's resolved `agent`, pi-subagents' canonical names, never
 * a run's label; a run holds them while queued, running or paused. Every slot is taken where the fleet's capacity says so, never where
 * it names no cap.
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
    // A workflow is one job of the general helper, whatever agents its children are.
    if (run["kind"] === WORKFLOW_KIND) agents.add(GENERAL);
    const id = text(run["id"]);
    if (id !== undefined) runs.set(id, { state, agents });
    if (HOLDING.has(state)) for (const agent of agents) held.add(agent);
  }
  const capacity = record(fleet["topLevelAsyncCapacity"]);
  // pi-subagents answers a limit of 0 where no cap is set: no slot is ever taken then.
  const full = typeof capacity["used"] === "number" && typeof capacity["limit"] === "number" && capacity["limit"] > 0 && capacity["used"] >= capacity["limit"];
  return { held, full, runs };
}

type Waiting = { readonly key: string; readonly agent: string; readonly task: string; readonly since: number; readonly name?: string };

/** How long a question to pi-subagents waits for its answer, and how old a start not yet seen running must be before it is asked about. */
/** `removed`: the package a helper would start from that is removed or switched off, as `removedWith` answers it; a check that fails answers none. */
export type Bounds = { readonly askMs?: number; readonly staleMs?: number; readonly removed?: (cwd: string, agent: string) => Promise<Gone | undefined> };

/**
 * One helper, one job. A helper is held from the moment a job for it is let through, before anything is awaited, until pi-subagents
 * says that job's run ended; pi-subagents' own status, read after, holds it too for a run this package did not let through. cx's call
 * for a held helper, or one with jobs waiting, is refused with `busy`, and cx judges what to do (decision D233); an unreadable status
 * refuses with `unread`. A refusal is no failed step: the call runs as pi-subagents' read-only `status` and its result is the words, whatever else the call held. A job another package asks for on `RUN` waits in that helper's line, keyed by its task, a task already waiting
 * added once; when the helper is free the first in line starts, by pi-subagents' own `spawn`, with no turn of cx's. `GENERAL` is held as
 * any helper is; a call that runs several helpers at once is one job of it. A job is admitted by the name it was
 * given. Where a start or a run's end meets a hold, pi-subagents is asked once whether anything runs behind it, and a hold it says
 * nothing runs behind is let go: an end that never came, or a start that never began, frees its helper at the next start or end.
 */
export function oneJob(pi: ExtensionAPI, bounds: Bounds = {}): void {
  const askMs = bounds.askMs ?? 5_000;
  const staleMs = bounds.staleMs ?? 30_000;
  const removed = bounds.removed ?? removedWith;
  let cwd = process.cwd();
  pi.on("session_start", (_event, ctx) => { cwd = ctx.cwd; });
  /** The calls refused, by id, with the words their result is given. */
  const refusals = new Map<string, string>();
  /** The helper each job let through holds, by who asked: a `subagent` call's id or `rpc-spawn-<requestId>`; since when; its run once it starts. */
  const holding = new Map<string, { by: string; since: number; run?: string }>();
  const holder = new Map<string, string>();
  const line = new Map<string, Waiting[]>();
  const agentOfRun = new Map<string, string>();
  /** The key each job another package asked for runs under, by who asked, then by its run, with its start. */
  const keyOf = new Map<string, Waiting>();
  const jobOfRun = new Map<string, { readonly job: Waiting; readonly started: number }>();
  let requests = 0;

  const nextId = (): string => `cx-subagents-job-${process.pid}-${requests++}`;
  /** One question to pi-subagents' control: its answer, or none where none comes within `askMs`. */
  const ask = (requestId: string, method: string, params: Record<string, unknown>): Promise<Record<string, unknown> | undefined> => new Promise((done) => {
    let off: (() => void) | undefined;
    const late = setTimeout(() => { off?.(); done(undefined); }, askMs);
    const unsubscribe = pi.events.on(`${RPC_REPLY}${requestId}`, (reply) => { clearTimeout(late); off?.(); done(record(reply)); });
    off = typeof unsubscribe === "function" ? unsubscribe : undefined;
    pi.events.emit(RPC_REQUEST, { version: 1, requestId, method, params, source: { extension: "cx-subagents" } });
  });
  const status = async (): Promise<Status | undefined> => readStatus(await ask(nextId(), "status", {}));
  const hold = (agent: string, by: string): void => { holding.set(agent, { by, since: Date.now() }); holder.set(by, agent); kept(holder); };
  const letGo = (by: string): string | undefined => {
    const agent = holder.get(by);
    holder.delete(by);
    if (agent !== undefined && holding.get(agent)?.by === by) holding.delete(agent);
    return agent;
  };
  const waiting = (agent: string): Waiting[] => line.get(agent) ?? [];
  /** Whether a task's earlier occurrence is still on its way: in a line, being started, or at work. */
  const onItsWay = (key: string): boolean =>
    [...line.values()].some((jobs) => jobs.some((one) => one.key === key)) || [...keyOf.values()].some((one) => one.key === key) || [...jobOfRun.values()].some((one) => one.job.key === key);
  const report = (job: Waiting, state: RunState["state"], at: number, started?: number): void => {
    const said = { version: 1, key: job.key, agent: job.agent, state, at, ...(started === undefined ? {} : { started }) } satisfies RunState;
    pi.events.emit(RUN_STATE, said);
    pi.events.emit(DUE_STATE, { ...said, by: job.agent });
  };
  const tell = (job: Waiting, reason: string, off?: string): void => {
    pi.sendMessage({ customType: "cx-subagents-job", content: notStarted(job, reason, off), display: false }, { triggerTurn: true, deliverAs: "followUp" });
  };
  /** A run that ended, as this package then tells it: its end, from pi-subagents' event or its status. */
  const ended = (run: string, state: EndState, at: number): void => {
    const ran = jobOfRun.get(run);
    jobOfRun.delete(run);
    if (ran !== undefined) report(ran.job, state, at, ran.started);
  };

  /**
   * Whether the helper is free once pi-subagents is asked: a hold with nothing at work behind it, by pi-subagents' status, is let go.
   * A start not yet seen running is left alone until `staleMs`, as its run may still be on its way; no answer leaves the hold.
   */
  const unstick = async (agent: string): Promise<boolean> => {
    const held = holding.get(agent);
    if (held === undefined) return true;
    if (held.run === undefined && Date.now() - held.since < staleMs) return false;
    const now = await status();
    if (now === undefined || holding.get(agent) !== held) return !holding.has(agent);
    // The run the hold is for, by its own id, where the status lists it: still at work, the helper stays held.
    const own = held.run === undefined ? undefined : now.runs.get(held.run);
    if (own !== undefined ? HOLDING.has(own.state) : now.held.has(agent)) return false;
    letGo(held.by);
    // A start that got neither an answer nor a run is not sent again: it may have been taken. Its task's next due time runs it.
    keyOf.delete(held.by);
    if (held.run !== undefined) {
      const state = now.runs.get(held.run)?.state;
      ended(held.run, state === "complete" ? "done" : state === "stopped" ? "stopped" : "failed", Date.now());
    }
    return true;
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
      // No answer: the job stays first and is asked about again at the next start or end.
      if (now === undefined || now.held.has(agent) || now.full) { letGo(by); return; }
      waiting(agent).shift();
      // pi-subagents would start a helper from a plugin removed or switched off, by the files left in place: it is not started, as one it
      // refuses. A check that could not answer starts the job as before.
      const gone = await removed(cwd, next.agent).catch(() => undefined);
      if (gone !== undefined) {
        letGo(by);
        report(next, "not-started", Date.now());
        if (gone.off) tell(next, `${next.agent} came with ${gone.name}, which the seller switched off on the plugins page.`, gone.name);
        else tell(next, `${next.agent} came with ${gone.name}, which is no longer installed or is switched off.`);
        drain(agent);
        return;
      }
      keyOf.set(by, next);
      kept(keyOf);
      pi.events.emit(JOB, { toolCallId: by, task: next.task, ...(next.name === undefined ? {} : { name: next.name }) });
      const reply = await ask(requestId, "spawn", { agent: next.agent, task: next.task, context: "fresh", timeoutMs: NO_CLOCK_MS, control: helperControl() });
      // No answer to the start: its run may still begin, so the helper stays held until it is seen, or found not to have begun.
      if (reply === undefined) return;
      if (reply["success"] !== true) {
        letGo(by);
        keyOf.delete(by);
        report(next, "not-started", Date.now());
        tell(next, text(record(reply["error"])["message"]) ?? "pi-subagents gave no reason.");
        drain(agent);
      }
    })();
  };
  /** A start or an end met the helper's line: a hold nothing runs behind is let go, then the first job is tried. */
  const kick = async (agent: string): Promise<void> => {
    if (waiting(agent).length === 0) return;
    if (holding.has(agent) && !(await unstick(agent))) return;
    drain(agent);
  };

  pi.on("tool_call", async (event) => {
    if (event.toolName !== SUBAGENT_TOOL) return undefined;
    const input = event.input as Record<string, unknown>;
    const refuse = (reason: string): undefined => { asStatus(input); refusals.set(event.toolCallId, reason); kept(refusals); return undefined; };
    const fresh = agentOf(input);
    if (fresh !== undefined) {
      const agent = fresh;
      if (waiting(agent).length > 0) return refuse(busy(fresh));
      if (holding.has(agent) && !(await unstick(agent))) return refuse(busy(fresh));
      // Held before anything more is awaited, so a second start for the helper meanwhile, a call or a due job, finds it held.
      if (holding.has(agent) || waiting(agent).length > 0) return refuse(busy(fresh));
      hold(agent, event.toolCallId);
      const now = await status();
      if (now === undefined) { letGo(event.toolCallId); return refuse(unread(fresh)); }
      if (now.held.has(agent)) { letGo(event.toolCallId); return refuse(busy(fresh)); }
      return undefined;
    }
    const back = resumed(input);
    if (back === undefined) return undefined;
    const known = agentOfRun.get(back);
    // The same job going on: a resume of the run that holds the helper.
    if (known !== undefined && holding.get(known)?.run === back) return undefined;
    const now = await status();
    if (now === undefined) return refuse(unread(known ?? "the helper"));
    const run = now.runs.get(back);
    if (run !== undefined && HOLDING.has(run.state)) return undefined;
    if (run === undefined && known === undefined) return refuse(unknownRun(back));
    // A run that ended, brought back, is a new job for its helper: checked and held with nothing awaited between.
    const agents = [...(run?.agents ?? (known === undefined ? [] : [known]))];
    const taken = agents.find((agent) => holding.has(agent) || now.held.has(agent) || waiting(agent).length > 0);
    if (taken !== undefined) return refuse(busy(taken));
    for (const agent of agents) hold(agent, event.toolCallId);
    return undefined;
  });

  pi.on("tool_result", (event) => {
    const refused = refusals.get(event.toolCallId);
    if (refused !== undefined) { refusals.delete(event.toolCallId); return refusedResult(refused); }
    const agent = holder.get(event.toolCallId);
    if (agent !== undefined && holding.get(agent)?.run === undefined) { letGo(event.toolCallId); void kick(agent); }
  });

  pi.events.on(STARTED, (data) => {
    const event = record(data);
    const run = text(event["id"]);
    const by = text(event["toolCallId"]);
    // A helper a workflow starts is a step of the workflow's job, which holds the general helper; it holds nothing of its own.
    if (run === undefined || text(event["parentWorkflowRunId"]) !== undefined) return;
    const agent = (event["mode"] === "workflow" ? undefined : text(event["agent"])) ?? GENERAL;
    agentOfRun.set(run, agent);
    kept(agentOfRun);
    if (by === undefined) return;
    const job = keyOf.get(by);
    if (job !== undefined) {
      keyOf.delete(by);
      const started = Date.now();
      jobOfRun.set(run, { job, started });
      kept(jobOfRun);
      report(job, "running", started);
    }
    const was = holder.get(by);
    const held = was === undefined ? undefined : holding.get(was);
    if (held?.by === by) held.run = run;
    else if (was !== undefined) holder.delete(by);
  });

  pi.events.on(COMPLETE, (data) => {
    const event = record(data);
    const run = text(event["id"]) ?? text(event["runId"]);
    for (const held of [...holding.values()]) if (held.run !== undefined && held.run === run) letGo(held.by);
    if (run !== undefined) ended(run, endState(event), typeof event["timestamp"] === "number" ? event["timestamp"] : Date.now());
    // A run's end frees its helper, or a slot: every line tries its first job, once pi-subagents' own handlers of the end have run.
    // Meanwhile a call for a helper with jobs waiting is refused, so none goes before them.
    setTimeout(() => { for (const agent of [...line.keys()]) void kick(agent); }, 0);
  });

  const take = (agent: string, task: string, key: string, given: unknown): void => {
    // A task has one occurrence at a time: one still waiting, being started or at work stands, and this one is not started.
    if (onItsWay(key)) { void kick(agent); return; }
    const name = text(given)?.trim();
    const job = { key, agent, task, since: Date.now(), ...(name === undefined ? {} : { name }) };
    line.set(agent, [...waiting(agent), job]);
    report(job, "waiting", job.since);
    void kick(agent);
  };
  pi.events.on(RUN, (data) => {
    const request = data as RunRequest;
    const agent = agentName(request?.agent);
    if (request?.version !== 1 || agent === undefined || typeof request.task !== "string") return;
    request.taken = true;
    take(agent, request.task, text(request.key) ?? request.task, request.name);
  });
  // A run reaches this package by one of the two events, as the installed cx-schedule sends one or the other: nothing is taken twice.
  pi.events.on(DUE, (data) => {
    const request = data as DueRequest;
    const named = request?.version === 1 && typeof request.key === "string" ? namedHelper(request.prompt) : undefined;
    if (named === undefined) return;
    request.taken = { by: "cx-subagents" };
    take(named.agent, named.task, request.key, request.name);
  });

  pi.on("session_shutdown", () => { holding.clear(); holder.clear(); line.clear(); keyOf.clear(); jobOfRun.clear(); refusals.clear(); });
}

export default function (pi: ExtensionAPI): void {
  oneJob(pi);
}
