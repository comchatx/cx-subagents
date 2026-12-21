import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync, watch, type FSWatcher } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { endState, JOB } from "./one-job.js";
import type { Folder, RunEnded, Runs, RunStarted, ToolEvent } from "./runs.js";

/** pi-subagents' events for a background run, on the session's bus (`pi-subagents` `src/shared/types.js`). */
export const STARTED = "subagent:async-started";
export const COMPLETE = "subagent:async-complete";
/** pi-subagents' control of a run on the same bus: a request, and its reply under the request's own id (`src/extension/rpc.js`). */
export const RPC_REQUEST = "subagents:rpc:v1:request";
const RPC_REPLY = "subagents:rpc:v1:reply:";
/** A question a helper asks cx, as it reaches cx's conversation (`subagent_supervisor_request`), with the run in its details. */
export const QUESTION = "subagent_supervisor_request";
/**
 * The call pi-subagents makes before a workflow, `parallel` among them, starts one helper (`docs/workflows.md`): it carries that helper's
 * task, and the workflow's run and the helper's key in it, which the helper's start names too.
 */
export const LAUNCH = "subagent_launch";
const launchOf = (workflow: unknown, key: unknown): string => `${String(workflow)} ${String(key)}`;
/** The `subagent` calls whose words are kept, the latest, for a start that names its call after the call's own result. */
const ASKED_KEPT = 64;
/** pi-subagents' line in a run's `events.jsonl` after which it writes no event of the helper's (`TRUNCATED_EVENT_TYPE`, at 50 MiB). */
const TRUNCATED = "subagent.events.truncated";

const text = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);
const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {});

/** What a `subagent` call asked: its task, or each step's of a chain or a parallel run, as given, a workflow's in its `args`. */
function taskOf(input: Record<string, unknown>): string {
  const own = text(input["task"]);
  if (own !== undefined && own.trim() !== "") return own;
  const args = record(input["args"]);
  const steps = [input["tasks"], input["chain"], args["tasks"], args["chain"]].flatMap((list) => (Array.isArray(list) ? list : [])).map((step) => text(record(step)["task"]) ?? "").filter((one) => one.trim() !== "");
  return steps.join("\n\n");
}

/** The paths of what a run that finished well made for the seller: the report pi-subagents keeps for each of its results. */
export function reportsOf(event: Record<string, unknown>): string[] {
  const results = endState(event) === "done" && Array.isArray(event["results"]) ? event["results"].map(record) : [];
  return results.flatMap((one) => text(one["savedOutputPath"]) ?? text(one["artifactPath"]) ?? []);
}

/** A run's `status.json`; none where it cannot be read. */
function statusOf(dir: string): Record<string, unknown> | undefined {
  try { return record(JSON.parse(readFileSync(join(dir, "status.json"), "utf8"))); } catch { return undefined; }
}

/** When a run started, ms: the `startedAt` its `status.json` holds when the run is announced, the launch's or, where the runner has written already, the runner's. */
function startOf(dir: string | undefined): number | undefined {
  if (dir === undefined) return undefined;
  const at = statusOf(dir)?.["startedAt"];
  return typeof at === "number" ? at : undefined;
}

/**
 * What a run's folder says. Cut by a stop of cx's computer: where the computer keeps pi-subagents' folder in `/tmp`, a stop clears it,
 * so the run has no `status.json`; where it keeps it on its disk (`comchatx.env`), the run's `status.json` still says it runs or waits
 * its turn, under a boot of the computer that is not this one. Where the system gives no boot, a run whose folder stands is taken as not
 * cut. Ended: its `status.json` says it no longer runs or waits its turn.
 */
export function folderOf(dir: string, boot: string | undefined): Folder {
  const status = statusOf(dir);
  if (status === undefined) return { cut: !existsSync(join(dir, "status.json")), workflow: false };
  const state = text(status["state"]);
  const ran = text(status["bootId"]);
  const atWork = state === "running" || state === "queued";
  return {
    cut: atWork && boot !== undefined && ran !== undefined && ran !== boot,
    workflow: status["mode"] === "workflow",
    ...(state === undefined || ["running", "queued", "pending"].includes(state) ? {} : { ended: { state: endState(status), at: typeof status["endedAt"] === "number" ? status["endedAt"] : undefined } }),
  };
}

/**
 * One run's `events.jsonl`, read as pi-subagents appends it, each new whole line handed on once; a line cut at the file's end waits for
 * its rest, and a character cut at a chunk's edge for its other bytes. Its folder is watched, so a line is read when it is written.
 */
class Follower {
  #at = 0;
  #rest = "";
  /** One decoder for the whole file, so a character cut by a chunk's edge is read whole with the next chunk. */
  readonly #decoder = new TextDecoder();
  #watcher: FSWatcher | undefined;
  constructor(readonly path: string, readonly heard: (event: Record<string, unknown>) => void) {}

  start(dir: string): void {
    try { this.#watcher = watch(dir, () => this.read()); } catch { return; }
    this.#watcher.on("error", () => this.stop());
    this.read();
  }

  read(): void {
    let fd: number;
    try { fd = openSync(this.path, "r"); } catch { return; }
    try {
      const size = fstatSync(fd).size;
      while (this.#at < size) {
        const chunk = Buffer.alloc(Math.min(1 << 20, size - this.#at));
        const got = readSync(fd, chunk, 0, chunk.length, this.#at);
        if (got <= 0) break;
        this.#at += got;
        const lines = (this.#rest + this.#decoder.decode(chunk.subarray(0, got), { stream: true })).split("\n");
        this.#rest = lines.pop() ?? "";
        for (const line of lines) {
          if (line.trim() === "") continue;
          let event: unknown;
          try { event = JSON.parse(line); } catch { continue; }
          this.heard(record(event));
        }
      }
    } finally {
      closeSync(fd);
    }
  }

  stop(): void { this.#watcher?.close(); this.#watcher = undefined; }
}

/** pi-subagents' background runs, as the card sees them. */
export function piSubagentsRuns(pi: ExtensionAPI): Runs {
  const started: ((run: RunStarted) => void)[] = [];
  const ended: ((run: RunEnded) => void)[] = [];
  const asked = new Map<string, string>();
  /** The name a job another package asked for is titled by, its task's own, under the run's call id. */
  const titled = new Map<string, string>();
  const running = new Set<string>();
  /** The runs a `resume` being asked continues, by who asks: a `subagent` call's id, or a press. */
  const resuming = new Map<string, string>();
  const followers = new Map<string, Follower>();
  /** The runs whose `events.jsonl` reached its bound: their lists are filled from the helper's session file at the end. */
  const cut = new Set<string>();
  let requests = 0;

  const unfollow = (run: string): void => { followers.get(run)?.stop(); followers.delete(run); cut.delete(run); };

  /** One request to pi-subagents' control: whether it took it. */
  const control = (method: string, params: Record<string, unknown>): Promise<boolean> => new Promise((done) => {
    const requestId = `cx-subagents-${process.pid}-${requests++}`;
    const off = pi.events.on(`${RPC_REPLY}${requestId}`, (reply) => { if (typeof off === "function") off(); done(record(reply)["success"] === true); });
    pi.events.emit(RPC_REQUEST, { version: 1, requestId, method, params, source: { extension: "cx-subagents" } });
  });

  pi.on("session_shutdown", () => { for (const run of [...followers.keys()]) unfollow(run); });
  pi.on("tool_call", (event) => {
    const input = record(event.input);
    if (event.toolName === LAUNCH) asked.set(launchOf(input["workflowRunId"], input["key"]), taskOf(input));
    if (event.toolName !== "subagent") return;
    const from = text(input["id"]) ?? text(input["runId"]);
    if (input["action"] === "resume" && from !== undefined) resuming.set(event.toolCallId, from);
    asked.set(event.toolCallId, taskOf(input));
    running.add(event.toolCallId);
    for (const old of asked.keys()) if (asked.size > ASKED_KEPT) asked.delete(old);
  });
  pi.on("tool_result", (event) => { running.delete(event.toolCallId); resuming.delete(event.toolCallId); });
  // A job another package asked this one to start has no call of cx's: its card's task comes with the run's call id.
  pi.events.on(JOB, (data) => {
    const job = record(data);
    const id = text(job["toolCallId"]);
    if (id !== undefined && typeof job["task"] === "string") asked.set(id, job["task"]);
    if (id !== undefined && typeof job["name"] === "string") titled.set(id, job["name"]);
    for (const old of asked.keys()) if (asked.size > ASKED_KEPT) asked.delete(old);
    for (const old of titled.keys()) if (titled.size > ASKED_KEPT) titled.delete(old);
  });

  pi.events.on(STARTED, (data) => {
    const event = record(data);
    const run = text(event["id"]);
    if (run === undefined) return;
    const toolCallId = text(event["toolCallId"]);
    const dir = text(event["asyncDir"]);
    const parent = text(event["parentWorkflowRunId"]);
    const base = { run, at: startOf(dir), dir, agent: text(event["agent"]), workflow: event["mode"] === "workflow" };
    if (parent !== undefined) {
      for (const listener of started) listener({ ...base, stepOf: parent, task: asked.get(launchOf(parent, event["workflowKey"])) ?? "" });
      return;
    }
    // A run continued from another starts with no call of its own; while one resume alone is asked, the run is that one's.
    const continues = toolCallId === undefined && resuming.size === 1 ? [...resuming.values()][0] : undefined;
    const own = asked.get(launchOf(event["parentWorkflowRunId"], event["workflowKey"])) ?? (toolCallId === undefined ? undefined : asked.get(toolCallId));
    const task = own ?? (running.size === 1 ? asked.get([...running][0]!) : undefined) ?? "";
    const title = toolCallId === undefined ? undefined : titled.get(toolCallId);
    for (const listener of started) listener({ ...base, continues, task, title });
  });

  pi.events.on(COMPLETE, (data) => {
    const event = record(data);
    const run = text(event["id"]) ?? text(event["runId"]);
    if (run === undefined) return;
    // The run's end reads its log once more, for the lines written since the last look; where the log stopped at its bound, what the
    // helper wrote and read after it is taken from its session file.
    followers.get(run)?.read();
    const sessions = cut.has(run) ? [...new Set([...(Array.isArray(event["results"]) ? event["results"].map((one) => text(record(one)["sessionFile"])) : []), text(event["sessionFile"])].filter((one): one is string => one !== undefined))] : [];
    unfollow(run);
    const end: RunEnded = {
      run, state: endState(event), agent: text(event["agent"]), dir: text(event["asyncDir"]), reports: reportsOf(event), sessions,
      // The run's end is its result's own time, pi-subagents' `timestamp`. The result's `durationMs` counts from the runner's own later
      // start, so the card reads it only where it holds no start.
      at: typeof event["timestamp"] === "number" ? event["timestamp"] : undefined,
      span: typeof event["durationMs"] === "number" ? event["durationMs"] : undefined,
    };
    for (const listener of ended) listener(end);
  });

  return {
    onStarted: (listener) => { started.push(listener); },
    onEnded: (listener) => { ended.push(listener); },
    follow: (run, dir, heard) => {
      if (followers.has(run)) return;
      const follower = new Follower(join(dir, "events.jsonl"), (event) => {
        if (event["type"] === TRUNCATED) cut.add(run);
        const id = text(event["toolCallId"]);
        const phase = event["type"] === "tool_execution_start" ? "start" : event["type"] === "tool_execution_end" ? "end" : undefined;
        if (id === undefined || phase === undefined) return;
        const one: ToolEvent = { phase, id, name: event["toolName"], args: event["args"], result: event["result"], isError: event["isError"] === true };
        heard(one);
      });
      followers.set(run, follower);
      follower.start(dir);
    },
    folder: folderOf,
    pause: (run) => control("interrupt", { id: run }),
    stop: (run) => control("stop", { id: run }),
    resume: (run, message) => {
      const key = `press:${requests}`;
      resuming.set(key, run);
      return control("resume", { id: run, message }).finally(() => resuming.delete(key));
    },
    asking: (message) => (message["role"] === "custom" && message["customType"] === QUESTION ? text(record(message["details"])["runId"]) : undefined),
  };
}
