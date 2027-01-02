// A stand-in for `pi --mode rpc` in the runner's tests: it answers each command as pi's RPC mode does, and plays the turn its script
// (`FAKE_PI_SCRIPT`, JSON) gives for each prompt: the first turn whose `on` the prompt holds, else the next in order. It writes what it was sent and how it was started to `FAKE_PI_LOG`.
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

const log = process.env.FAKE_PI_LOG;
const note = (one) => { if (log) appendFileSync(log, `${JSON.stringify(one)}\n`); };
const script = JSON.parse(process.env.FAKE_PI_SCRIPT ?? "[]");
note({ started: process.argv.slice(2), cwd: process.cwd(), child: process.env.PI_SUBAGENT_CHILD, run: process.env.CX_HELPER_RUN });
if (process.env.FAKE_PI_EXIT !== undefined) process.exit(Number(process.env.FAKE_PI_EXIT));

const out = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);
/** The conversation as pi keeps it, a prompt when it begins and a steer once the turn takes it: what a runner's successor reads. */
const session = process.argv[process.argv.indexOf("--session-dir") + 1];
const keep = (text) => { mkdirSync(session, { recursive: true }); appendFileSync(join(session, "s.jsonl"), `${JSON.stringify({ type: "message", timestamp: new Date().toISOString(), message: { role: "user", content: [{ type: "text", text }] } })}\n`); };
const steers = [];
let turn = 0;
let streaming = false;
let aborted = false;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function play(message) {
  const step = script.find((one) => one.on !== undefined && message.includes(one.on)) ?? script.filter((one) => one.on === undefined)[turn++] ?? { say: `did: ${message}` };
  streaming = true;
  aborted = false;
  keep(message);
  out({ type: "agent_start" });
  for (const tool of step.tools ?? []) {
    out({ type: "tool_execution_start", toolCallId: tool.id, toolName: tool.name, args: tool.args ?? {} });
    const until = Date.now() + (tool.ms ?? 0);
    while (Date.now() < until && !aborted) await sleep(20);
    if (aborted) break;
    out({ type: "tool_execution_end", toolCallId: tool.id, toolName: tool.name, result: tool.result ?? {}, isError: tool.isError === true });
  }
  for (const one of steers.splice(0)) keep(one);
  const stopReason = aborted ? "aborted" : step.error !== undefined ? "error" : step.ranOut === true ? "length" : "stop";
  out({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: aborted ? "" : step.say ?? "" }], stopReason, ...(step.error === undefined ? {} : { errorMessage: step.error }) } });
  out({ type: "agent_end", messages: [] });
  streaming = false;
  out({ type: "agent_settled", aborted });
}

createInterface({ input: process.stdin }).on("line", (line) => {
  const command = JSON.parse(line);
  note({ command });
  if (command.type === "prompt") { out({ type: "response", command: "prompt", success: true }); void play(command.message); }
  if (command.type === "clear_queue") out({ type: "response", command: "clear_queue", success: true, data: { steering: [], followUp: [] } });
  if (command.type === "steer") steers.push(command.message);
  if (command.type === "steer") out({ type: "response", command: "steer", success: true });
  if (command.type === "abort") { aborted = true; out({ type: "response", command: "abort", success: true }); if (!streaming) out({ type: "agent_end", messages: [] }); }
});
process.stdin.on("end", () => process.exit(0));
