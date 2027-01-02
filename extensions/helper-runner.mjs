// One run of a helper: a detached process that owns one `pi --mode rpc` child, so the run outlives a reload of
// cx's pi and the steward's stop of its process group. It writes the run's `status.json`, appends what the card draws of the helper's tools to
// `events.jsonl`, takes the seller's and cx's words from `inbox/`, and at its end lets its helper go. The session is its helper's, which every run of the helper goes on.
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, rmSync, watch } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { bootId, carry, conversation, givenAt, items, move, NOW, readJob, readStatus, release, textOf, writeStatus, writeWhole } from "./helper-line-60f7fc90.mjs";

/** The widget the helper's pi says its running commands with. */
const COMMANDS = "cx-helpers.commands";
/** What a card reads of a tool's arguments, by the tool. Everything else of a call stands in the helper's own session, and nowhere twice. */
const READ = { write: ["path"], edit: ["path"], read: ["path"], fetch_content: ["url", "urls"], intercom: ["action"] };
/** What a card reads of a `todo`'s result, in the result's own shape: each step's id, state and words, which step was updated, and how many a call made. */
function listOf({ action, params, tasks, error } = {}) {
  if (error !== undefined || !Array.isArray(tasks)) return { error: true };
  const made = Array.isArray(params?.tasks) ? { tasks: params.tasks.map(() => null) } : {};
  return { action, params: { id: params?.id, ...made }, tasks: tasks.map(({ id, status, subject }) => ({ id, status, subject })) };
}
/** A tool's start or end as the card reads it: its name, whether it failed, the arguments above, and the list a `todo` leaves. */
function kept({ type, toolCallId, toolName, args, result, isError }) {
  if (type === "tool_execution_start") return { type, toolCallId, toolName, args: Object.fromEntries((READ[toolName] ?? []).map((key) => [key, args?.[key]])) };
  if (type === "tool_execution_end") return { type, toolCallId, toolName, isError, ...(toolName === "todo" ? { result: { details: listOf(result?.details) } } : {}) };
}

const dir = process.argv[2];
const job = readJob(dir);
// An older version's runner that outlived the update starts the next in its line with this file.
if (job?.helper === undefined) process.exit(1);
const root = dirname(dirname(dir));
const before = readStatus(dir) ?? {};
const startedAt = Date.now();
writeStatus(dir, { state: "working", pid: process.pid, boot: bootId(), startedAt, firstAt: before.firstAt ?? startedAt, error: null, endedAt: null });

const { folder: sessionDir, id: sessionId } = conversation(dir, job);
const hasSession = existsSync(sessionDir) && readdirSync(sessionDir).some((name) => name.endsWith(".jsonl"));
mkdirSync(sessionDir, { recursive: true });
const args = [job.cli, "--mode", "rpc", ...job.args, "--session-dir", sessionDir, "--session-id", sessionId, ...(job.fork !== undefined && !hasSession ? ["--fork", job.fork] : [])];
const child = spawn(job.node, args, { cwd: job.workDir ?? job.cwd, env: { ...process.env, PI_SUBAGENT_CHILD: "1", CX_HELPER_RUN: dir }, stdio: ["pipe", "pipe", "pipe"] });
let stderr = "";
child.stderr.on("data", (chunk) => { stderr = (stderr + chunk.toString()).slice(-4000); });
// A write to a pi that has shut its pipe fails here, after the call: unheard, it would end this runner and leave the run at work for good.
child.stdin.on("error", () => undefined);
const send = (command) => { try { child.stdin.write(`${JSON.stringify(command)}\n`); } catch { /* the child is gone; its exit ends the run */ } };

/** pi at work, from its `agent_start` to its `agent_settled`: between two attempts and while it compacts it still takes a steer. */
let streaming = false;
/** A prompt sent while the helper was idle, not yet begun. */
let awaiting = false;
/** Words went in; and a second piece of work after them. */
let began = false;
let more = false;
/** The helper's own commands still running in the background, as its pi says (`in-helper.ts`): while one runs, the helper stays. */
let commands = 0;
let asked;
/** What the helper said last; once a second piece is in, all it said from then on too, as its last words may be of one piece alone. */
let said = [];
/** What `said` was before the helper's last message: a failed attempt's words go when the next attempt has spoken. */
let saidBefore = said;
/** What goes with a piece that came due by itself, and with no other: a turn wants an end, so the model has a word for none. */
const DUE = "If the work asks for an answer every time, give it. Otherwise, if this check turns up nothing the seller would want to hear of, answer NO_REPLY and nothing else.";
/** Whether it has given an answer: a message with words that ended its turn. A later turn with nothing to say, as a command's end brings, takes none back. */
let answered = false;
let lastStop;
let lastError;
let finished = false;

const finish = (failure) => {
  if (finished) return;
  finished = true;
  const now = Date.now();
  const state = asked === "pause" ? "paused" : asked === "stop" ? "stopped" : failure !== undefined || lastStop === "error" ? "failed" : "done";
  if (state === "paused") for (const q of items(join(dir, "peers"))) {
    if (q.op !== "start") rmSync(join(dir, "peers", q.name), { force: true });
  }
  if (said.length > 0) writeWhole(join(dir, "result.md"), `${said.join("\n\n")}\n`);
  // Let go before its end is written: a run that ended may be cleared by whoever gives the next work, and two would remove one claim.
  release(root, job.helper, job.run);
  writeStatus(dir, {
    state, endedAt: now, ran: (before.ran ?? 0) + Math.max(0, Math.round((now - startedAt) / 1000)), pid: null,
    error: state === "failed" ? (failure ?? lastError ?? "The helper's model ended with an error.") : null,
    // A pause ends the helper's pi and its commands with it: the helper is told when it goes on.
    commandsCut: state === "paused" && commands > 0 ? commands : null,
    silent: state === "done" && !answered && !(more && said.length > 0) ? true : null,
    result: said.length > 0 ? "result.md" : null,
  });
  try { child.stdin.end(); } catch { /* gone */ }
  const kill = setTimeout(() => { try { child.kill("SIGKILL"); } catch { /* gone */ } }, 3_000);
  kill.unref();
  carry(root, job.run);
  setTimeout(() => process.exit(0), 3_500).unref();
};

const returns = new Map(), released = new Set(), unread = [];
const inbox = join(dir, "inbox");
mkdirSync(inbox, { recursive: true });
/** Words to pi: a prompt where it is at rest, else a steer, which it reads after the tool it is in. */
const say = (text, receipts = []) => {
  unread.push(receipts);
  if (!began && before.commandsCut > 0) text += `\n\n(Your pause ended ${before.commandsCut === 1 ? "the command you had" : `the ${before.commandsCut} commands you had`} running in the background, unfinished.)`;
  if (existsSync(join(dir, "waiting"))) rmSync(join(dir, "waiting"), { force: true });
  began = true;
  if (!streaming) awaiting = true;
  send({ type: streaming ? "steer" : "prompt", message: text });
};
const drain = () => {
  if (finished || asked !== undefined) return;
  const all = items(inbox);
  const press = all.findIndex((one) => one.kind === "pause" || one.kind === "stop");
  if (press >= 0) {
    asked = all[press].kind;
    rmSync(join(inbox, all[press].name), { force: true });
    // What came before a stop is stopped with it, in pi's queue too; what came after, and all that a pause found, is kept.
    if (asked === "stop") { for (const one of all.slice(0, press)) move(inbox, join(dir, "pieces"), one.name); send({ type: "clear_queue" }); }
    if (streaming || awaiting) send({ type: "abort" });
    if (!streaming) finish();
    return;
  }
  // pi cannot read a steer until its current tool returns. Any incoming work releases a review call.
  if (all.length || unread.length) for (const q of items(join(dir, "peers"))) {
    if (q.op !== "start" || !q.review || q.at < startedAt || released.has(q.name)) continue;
    const end = all.find(one => one.settle === q.name);
    released.add(q.name);
    writeWhole(join(dir, "peers", `${q.name}.ack`), JSON.stringify({ text: end?.text ?? "New correspondence. Review results will arrive separately." }));
    if (end) returns.set(end.name, q.call);
  }
  for (const one of all) {
    if (returns.has(one.name)) continue;
    // pi takes no second prompt while the first begins: the rest goes in at its `agent_start`.
    if (awaiting) return;
    if (typeof one.text !== "string" || !move(inbox, join(dir, "pieces"), one.name)) continue;
    if (one.settle) rmSync(join(dir, "peers", one.settle), { force: true });
    if (one.kind === "piece") { more ||= began; writeStatus(dir, { pieces: items(join(dir, "pieces")).filter((each) => each.kind === "piece").length }); }
    say([givenAt(), one.text, ...(hasSession || began ? [NOW] : []), ...(one.key === undefined ? [] : [DUE]), ...(one.note === undefined ? [] : [one.note])].join("\n\n"), one.settle ? [one.name] : []);
  }
};
const rest = () => {
  if (streaming || awaiting || commands > 0) return;
  if (items(join(dir, "peers")).length) writeWhole(join(dir, "waiting"), "");
  else finish();
};
try { watch(inbox, () => drain()).on("error", () => undefined); } catch { /* the poll below reads it */ }
setInterval(() => {
  drain();
  if (!finished && existsSync(join(dir, "waiting")) && !items(join(dir, "peers")).length) rest();
}, 1_000).unref();

createInterface({ input: child.stdout }).on("line", (line) => {
  let event;
  try { event = JSON.parse(line); } catch { return; }
  if (event.type === "response") {
    if (event.command === "clear_queue" && !streaming && asked === undefined) {
      const late = event.data?.steering ?? [];
      if (late.length > 0) {
        say(late.join("\n\n"), unread.splice(-late.length).flat());
      }
      drain();
      rest();
    }
    if (event.success === false && (event.command === "prompt" || event.command === "steer")) finish(typeof event.error === "string" ? event.error : "pi refused the helper's message.");
    return;
  }
  if (event.type === "extension_ui_request" && event.method === "setWidget" && event.widgetKey === COMMANDS) {
    commands = Number(event.widgetLines?.[0]) || 0;
    // A command's end wakes pi; one that ended without a word leaves the helper at rest.
    if (commands === 0) setTimeout(rest, 5_000).unref();
    return;
  }
  const drawn = kept(event);
  if (drawn !== undefined) appendFileSync(join(dir, "events.jsonl"), `${JSON.stringify(drawn)}\n`);
  if (event.type === "agent_start") {
    if (!existsSync(join(dir, "ready"))) writeWhole(join(dir, "ready"), "");
    streaming = true; awaiting = false; drain();
  }
  if (event.type === "message_end" && event.message?.role === "user") {
    for (const file of unread.shift() ?? []) move(join(root, "notices"), join(root, "notices", "sent"), file);
  }
  if (event.type === "message_end" && event.message?.role === "toolResult") {
    for (const [file, call] of returns) if (call === event.message.toolCallId) {
      const end = items(inbox).find(one => one.name === file);
      if (end?.settle && move(inbox, join(dir, "pieces"), file)) rmSync(join(dir, "peers", end.settle), { force: true });
      move(join(root, "notices"), join(root, "notices", "sent"), file);
      returns.delete(file);
    }
  }
  if (event.type === "message_end" && event.message?.role === "assistant") {
    const words = textOf(event.message.content).trim().replace(/^NO_REPLY$/, "");
    if (lastStop === "error") said = saidBefore;
    saidBefore = said;
    const answer = words !== "" && event.message.stopReason === "stop";
    if (answer || (words !== "" && (more || !answered))) said = more ? [...said, words] : [words];
    answered ||= answer;
    // An answer the model's most output cut off ended nothing: it counts as one that failed.
    const ranOut = event.message.stopReason === "length";
    lastStop = ranOut ? "error" : event.message.stopReason;
    lastError = ranOut ? "The helper's last answer ran out before it was finished: its work is not done, and any words here are unfinished or from before it." : typeof event.message.errorMessage === "string" ? event.message.errorMessage : undefined;
  }
  // An `agent_end` is not the end: pi may try a failed answer again, compact, or go on with queued words before it settles.
  if (event.type === "agent_settled") {
    streaming = false;
    // Words steered as pi settled wait in its queue: pi hands them back, and they go on as its next prompt.
    if (asked !== undefined) finish(); else send({ type: "clear_queue" });
  }
});
child.on("exit", (code) => { if (!finished) finish(asked !== undefined ? undefined : `The helper's pi ended${code === null ? "" : ` with code ${code}`}: ${stderr.trim().split("\n").at(-1) ?? ""}`.trim()); });
child.on("error", (error) => finish(`The helper's pi could not start: ${error.message}`));

drain();
if (!awaiting) finish("The helper was given no work.");
