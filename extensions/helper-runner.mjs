// One run of a helper: a detached process that owns one `pi --mode rpc` child on the run's own session, so the run outlives a reload of
// cx's pi and the steward's stop of its process group. It writes the run's `status.json`, appends pi's own events of the helper's tools to
// `events.jsonl`, takes the seller's and cx's words from `inbox/`, and at its end lets its helper go and starts the next in its line.
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, watch } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { bootId, readJob, readStatus, release, startNext, writeStatus, writeWhole } from "./helper-line.mjs";

/** How long one tool may be open before the run says so, once: a `bash` or an MCP call that never returns keeps a run at work for good. */
const OPEN_MS = Number(process.env["CX_HELPER_OPEN_MS"]) > 0 ? Number(process.env["CX_HELPER_OPEN_MS"]) : 30 * 60_000;
/** The events of pi's a card reads, appended as pi sends them; a run's other events are its session's own. */
const KEPT = new Set(["tool_execution_start", "tool_execution_end", "agent_start", "agent_end"]);

const dir = process.argv[2];
const job = readJob(dir);
if (job === undefined) process.exit(1);
const root = dirname(dirname(dir));
const before = readStatus(dir) ?? {};
const startedAt = Date.now();
writeStatus(dir, { state: "working", pid: process.pid, boot: bootId(), startedAt, firstAt: before.firstAt ?? startedAt, open: null, error: null, endedAt: null });

const sessionDir = join(dir, "session");
const hasSession = existsSync(sessionDir) && readdirSync(sessionDir).some((name) => name.endsWith(".jsonl"));
mkdirSync(sessionDir, { recursive: true });
const args = [job.cli, "--mode", "rpc", ...job.args, "--session-dir", sessionDir, "--session-id", job.run, ...(job.fork !== undefined && !hasSession ? ["--fork", job.fork] : [])];
const child = spawn(job.node, args, { cwd: job.cwd, env: { ...process.env, PI_SUBAGENT_CHILD: "1", CX_HELPER_RUN: dir }, stdio: ["pipe", "pipe", "pipe"] });
let stderr = "";
child.stderr.on("data", (chunk) => { stderr = (stderr + chunk.toString()).slice(-4000); });
const send = (command) => { try { child.stdin.write(`${JSON.stringify(command)}\n`); } catch { /* the child is gone; its exit ends the run */ } };

/** pi at work, from its `agent_start` to its `agent_settled`: between two attempts and while it compacts it still takes a steer. */
let streaming = false;
/** A prompt sent while the helper was idle, not yet begun. */
let awaiting = true;
let asked;
let lastText = "";
/** What `lastText` was before the helper's last message: a failed attempt's words go when the next attempt has spoken. */
let textBefore = "";
let lastStop;
let lastError;
let finished = false;
const open = new Map();
const told = new Set();

const finish = (failure) => {
  if (finished) return;
  finished = true;
  const now = Date.now();
  const state = asked === "pause" ? "paused" : asked === "stop" ? "stopped" : failure !== undefined || lastStop === "error" ? "failed" : "done";
  if (lastText !== "") writeWhole(join(dir, "result.md"), `${lastText}\n`);
  writeStatus(dir, {
    state, endedAt: now, ran: (before.ran ?? 0) + Math.max(0, Math.round((now - startedAt) / 1000)), pid: null, open: null,
    error: state === "failed" ? (failure ?? lastError ?? "The helper's model ended with an error.") : null,
    result: lastText !== "" ? "result.md" : null,
  });
  try { child.stdin.end(); } catch { /* gone */ }
  const kill = setTimeout(() => { try { child.kill("SIGKILL"); } catch { /* gone */ } }, 3_000);
  kill.unref();
  release(root, job.agent, job.run);
  startNext(root, job.agent);
  setTimeout(() => process.exit(0), 3_500).unref();
};

/** The words waiting in the run's inbox, oldest first, each taken once. */
const inbox = join(dir, "inbox");
mkdirSync(inbox, { recursive: true });
const take = () => {
  let names;
  try { names = readdirSync(inbox).filter((name) => name.endsWith(".json")).sort(); } catch { return []; }
  return names.flatMap((name) => {
    const file = join(inbox, name);
    let one;
    try { one = JSON.parse(readFileSync(file, "utf8")); } catch { return []; }
    rmSync(file, { force: true });
    return [one];
  });
};
const drain = () => {
  if (finished) return;
  for (const one of take()) {
    if (one.kind === "pause" || one.kind === "stop") {
      asked ??= one.kind;
      if (streaming || awaiting) send({ type: "abort" });
      if (!streaming) finish();
      return;
    }
    if (one.kind !== "message" || typeof one.text !== "string" || asked !== undefined) continue;
    if (!streaming) awaiting = true;
    send({ type: streaming ? "steer" : "prompt", message: one.text });
  }
};
try { watch(inbox, () => drain()).on("error", () => undefined); } catch { /* the poll below reads it */ }
setInterval(drain, 1_000).unref();

setInterval(() => {
  for (const [id, call] of open) {
    if (told.has(id) || Date.now() - call.since < OPEN_MS) continue;
    told.add(id);
    writeStatus(dir, { open: { tool: call.tool, since: call.since } });
  }
}, Math.min(30_000, OPEN_MS)).unref();

createInterface({ input: child.stdout }).on("line", (line) => {
  let event;
  try { event = JSON.parse(line); } catch { return; }
  if (event.type === "response") {
    if (event.success === false && (event.command === "prompt" || event.command === "steer")) finish(typeof event.error === "string" ? event.error : "pi refused the helper's message.");
    return;
  }
  if (KEPT.has(event.type)) appendFileSync(join(dir, "events.jsonl"), `${JSON.stringify(event)}\n`);
  if (event.type === "agent_start") { streaming = true; awaiting = false; }
  if (event.type === "tool_execution_start") open.set(event.toolCallId, { tool: event.toolName, since: Date.now() });
  if (event.type === "tool_execution_end") {
    open.delete(event.toolCallId);
    if (told.delete(event.toolCallId)) writeStatus(dir, { open: null });
  }
  if (event.type === "message_end" && event.message?.role === "assistant") {
    const words = (Array.isArray(event.message.content) ? event.message.content : []).filter((part) => part?.type === "text").map((part) => part.text).join("").trim();
    if (lastStop === "error") lastText = textBefore;
    textBefore = lastText;
    if (words !== "") lastText = words;
    lastStop = event.message.stopReason;
    lastError = typeof event.message.errorMessage === "string" ? event.message.errorMessage : undefined;
  }
  // An `agent_end` is not the end: pi may try a failed answer again, compact, or go on with queued words before it settles.
  if (event.type === "agent_settled") {
    streaming = false;
    // Words that came as the helper ended go on as its next prompt; with none, the run ends.
    setImmediate(() => {
      drain();
      if (!streaming && !awaiting) finish();
    });
  }
});
child.on("exit", (code) => { if (!finished) finish(asked !== undefined ? undefined : `The helper's pi ended${code === null ? "" : ` with code ${code}`}: ${stderr.trim().split("\n").at(-1) ?? ""}`.trim()); });
child.on("error", (error) => finish(`The helper's pi could not start: ${error.message}`));

send({ type: "prompt", message: job.prompt });
