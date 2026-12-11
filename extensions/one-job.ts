import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { NO_CLOCK_MS, SUBAGENT_TOOL } from "./hand-out.js";

/**
 * What another package sends on the session's bus to have a named helper start a job, as cx-schedule does for a task whose first line
 * names one. The bus calls each listener before `emit` returns, so the request comes back with `taken` set where this package is
 * installed, and the sender, finding it unset, gives the work to cx itself.
 */
export const RUN = "cx-subagents:run:v1";
export type RunRequest = { readonly version: 1; readonly agent: string; readonly task: string; taken?: boolean };

/** The task of a job this package starts, under the call id pi-subagents gives the run (`rpc-spawn-<requestId>`), for its card. */
export const JOB = "cx-subagents:job";

const RPC_REQUEST = "subagents:rpc:v1:request";
const RPC_REPLY = "subagents:rpc:v1:reply:";
/** The states of a run pi-subagents' status names that hold its helper: at work, waiting its turn, or paused and able to go on. */
const HOLDING = new Set(["queued", "running", "paused"]);

/**
 * The package's own agent, `agents/helper.md`: each call of it starts a new helper with a card of its own, so a job for it never meets
 * one already at work. Every other agent, a plugin's named helper such as `buy-box`, is one helper and takes one job at a time.
 */
export const GENERAL = "helper";

/** The words cx's call is refused with: which helper, and when it is free. */
export const busy = (agent: string): string =>
  `${agent} is still on a job: a helper takes one job at a time. It is free when that job ends, and its end wakes you.`;

/** The words cx is told with when a job another package asked for was not started, pi-subagents' own reason after them. */
export const notStarted = (agent: string, reason: string): string =>
  `A scheduled task's job for ${agent} was not started: ${reason} The task runs again at its next time.`;

const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {});
const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() !== "" && value !== "null" ? value : undefined);

/**
 * The agent a `subagent` call starts a job for: a single run's `agent`. A call with an `action` manages runs, a `resume` among them, and
 * starts no new job; a workflow starts its children from its script, which the call does not name.
 */
export function agentOf(input: unknown): string | undefined {
  const call = record(input);
  if (text(call["action"]) !== undefined || text(call["workflow"]) !== undefined || text(call["script"]) !== undefined) return undefined;
  return text(call["agent"]);
}

/** The agents a `status` reply names on a run that holds them: the run's steps' agents, or the run's own label where it lists none. */
export function heldAgents(reply: unknown): Set<string> {
  const held = new Set<string>();
  const runs = record(record(record(reply)["data"])["asyncSnapshot"])["runs"];
  const walk = (node: Record<string, unknown>, into: Set<string>): void => {
    const agent = text(node["agent"]);
    if (agent !== undefined) into.add(agent);
    for (const child of Array.isArray(node["children"]) ? node["children"] : []) walk(record(child), into);
  };
  for (const run of Array.isArray(runs) ? runs.map(record) : []) {
    if (!HOLDING.has(String(run["state"]))) continue;
    const named = new Set<string>();
    walk(run, named);
    if (named.size === 0 && text(run["label"]) !== undefined) named.add(text(run["label"])!);
    for (const agent of named) held.add(agent);
  }
  return held;
}

/**
 * One helper, one job. A `subagent` call that starts a job for an agent other than `GENERAL` that pi-subagents holds a run of, at work or paused, is refused with
 * `busy`, and cx judges what to do; so is the second of two calls for one agent in the same message, which pi checks one after another
 * before either runs. A job another package asks for on `RUN` starts by pi-subagents' own `spawn`, with no turn of cx's: where the agent
 * is held it is not started, and nothing keeps it; where pi-subagents refuses it, both slots taken among the reasons, cx is told once.
 */
export function oneJob(pi: ExtensionAPI): void {
  /** Agents whose job was let through and has not yet come back from its call or its `spawn`, by who asked. */
  const starting = new Map<string, string>();
  let requests = 0;

  const ask = (requestId: string, method: string, params: Record<string, unknown>): Promise<Record<string, unknown>> => new Promise((done) => {
    const off = pi.events.on(`${RPC_REPLY}${requestId}`, (reply) => { if (typeof off === "function") off(); done(record(reply)); });
    pi.events.emit(RPC_REQUEST, { version: 1, requestId, method, params, source: { extension: "cx-subagents" } });
  });
  const nextId = (): string => `cx-subagents-job-${process.pid}-${requests++}`;
  const held = async (agent: string): Promise<boolean> =>
    agent !== GENERAL && ([...starting.values()].includes(agent) || heldAgents(await ask(nextId(), "status", {})).has(agent));

  pi.on("tool_call", async (event) => {
    if (event.toolName !== SUBAGENT_TOOL) return undefined;
    const agent = agentOf(event.input);
    if (agent === undefined) return undefined;
    if (await held(agent)) return { block: true, reason: busy(agent) };
    starting.set(event.toolCallId, agent);
    return undefined;
  });
  pi.on("tool_result", (event) => { starting.delete(event.toolCallId); });

  pi.events.on(RUN, (data) => {
    const request = data as RunRequest;
    const agent = text(request?.agent);
    if (request?.version !== 1 || agent === undefined || typeof request.task !== "string") return;
    request.taken = true;
    void (async () => {
      if (await held(agent)) return;
      const requestId = nextId();
      starting.set(requestId, agent);
      pi.events.emit(JOB, { toolCallId: `rpc-spawn-${requestId}`, task: request.task });
      try {
        const reply = await ask(requestId, "spawn", { agent, task: request.task, context: "fresh", timeoutMs: NO_CLOCK_MS });
        if (reply["success"] !== true) {
          const reason = text(record(reply["error"])["message"]) ?? "pi-subagents gave no reason.";
          pi.sendMessage({ customType: "cx-subagents-job", content: notStarted(agent, reason), display: false }, { triggerTurn: true, deliverAs: "followUp" });
        }
      } finally {
        starting.delete(requestId);
      }
    })();
  });
}

export default function (pi: ExtensionAPI): void {
  oneJob(pi);
}
