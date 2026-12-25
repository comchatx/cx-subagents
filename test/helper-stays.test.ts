import { execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { alive, bootId, carry, helperDir, items, make, put, readStatus, rootOf, runDir, runs, settle, writeStatus } from "../extensions/helper-line.js";
import { endOld } from "../extensions/from-020.js";
import { message, openAsk, pause, start, stop, type Asked } from "../extensions/helper-ops.js";
import { ROOT, scriptedModel, type Answer } from "./world.js";

// The runner on a real pi: the pinned one, or the `cli.js` that `CX_TEST_PI` names.
const CLI = process.env["CX_TEST_PI"] ?? join(ROOT, "node_modules", "@earendil-works", "pi-coding-agent", "dist", "cli.js");
const KEYS = ["PI_CODING_AGENT_DIR", "PI_OFFLINE", "PI_TELEMETRY"] as const;
const kept = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
let cwd = "";
let run = "";
let close: (() => Promise<void>) | undefined;

beforeEach(() => {
  cwd = realpathSync(mkdtempSync(join(tmpdir(), "cx-helper-settled-")));
  mkdirSync(join(cwd, "agent"), { recursive: true });
  mkdirSync(join(cwd, ".pi", "agents"), { recursive: true });
  writeFileSync(join(cwd, ".pi", "agents", "helper.md"), "---\nname: helper\ndescription: Does one part\ninheritSkills: false\n---\nDo the task.\n");
  Object.assign(process.env, { PI_CODING_AGENT_DIR: join(cwd, "agent"), PI_OFFLINE: "1", PI_TELEMETRY: "0" });
});
afterEach(async () => {
  const pid = run === "" ? undefined : status()["pid"];
  if (typeof pid === "number" && pid > 0) try { process.kill(-pid, "SIGKILL"); } catch { /* gone */ }
  await close?.();
  for (const key of KEYS) { if (kept[key] === undefined) delete process.env[key]; else process.env[key] = kept[key]; }
  run = "";
  rmSync(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const status = (): Record<string, unknown> => ({ ...readStatus(runDir(rootOf(cwd), run)) });
const result = (): string => readFileSync(join(runDir(rootOf(cwd), run), "result.md"), "utf8").trim();
const events = (): string => { try { return readFileSync(join(runDir(rootOf(cwd), run), "events.jsonl"), "utf8"); } catch { return ""; } };
async function until(test: () => boolean, boundMs = 60_000): Promise<void> {
  const end = Date.now() + boundMs;
  while (!test()) {
    if (Date.now() > end) throw new Error(`not so within ${boundMs} ms: ${JSON.stringify(status())}`);
    await new Promise((done) => setTimeout(done, 25));
  }
}
const ended = () => until(() => status()["endedAt"] != null && !alive(status()["pid"]));

type Body = { readonly contents?: readonly { readonly role: string; readonly parts?: readonly Record<string, unknown>[] }[] };
/** A model on loopback that answers by the request; the requests it was sent, each as its text. */
async function model(answer: (all: string, last: string, n: number) => Answer, retry: Record<string, unknown> = { enabled: false }): Promise<string[]> {
  const bodies: string[] = [];
  const served = await scriptedModel((body, last) => { const all = JSON.stringify((body as Body).contents); bodies.push(all); return { role: "helper", answer: answer(all, last, bodies.length) }; });
  close = served.close;
  writeFileSync(join(cwd, "agent", "settings.json"), JSON.stringify({ defaultProvider: "google", defaultModel: "gemini-3.6-flash", defaultThinkingLevel: "low", transport: "sse", quietStartup: true, defaultProjectTrust: "always", cacheWarming: "off", extensions: ["-builtin:llama.cpp", COMMANDS], retry }));
  writeFileSync(join(cwd, "agent", "models.json"), JSON.stringify({ providers: { google: { baseUrl: served.url, apiKey: "cmx-placeholder-key" } } }));
  return bodies;
}
const COMMANDS = join(ROOT, "test", "fixtures", "commands.ts");
const asked = (task: string, over: Partial<Asked> = {}): Asked => ({ cwd, agent: "helper", task, owner: "acct_1", cli: CLI, ...over });
const begin = (task: string): string => { const done = start(asked(task)); if (!done.ok) throw new Error(done.words); return run = done.run; };
const bash = (words: string, command: string): Answer => ({ parts: [...(words === "" ? [] : [{ text: words }]), { functionCall: { name: "bash", args: { command } } }] });
const bg = (command: string): Answer => ({ parts: [{ functionCall: { name: "bg_run", args: { command } } }] });
const root = (): string => rootOf(cwd);
const count = (all: string, words: string): number => all.split(words).length - 1;
/** The computer switched off under the helper: its runner and its pi gone at once, nothing written. */
const powerCut = (pi: number): void => { for (const pid of [status()["pid"] as number, pi]) try { process.kill(pid, "SIGKILL"); } catch { /* gone */ } };
/** The pi a runner started: its one child. */
const piOf = (): number => Number(execFileSync("pgrep", ["-P", String(status()["pid"])], { encoding: "utf8" }).trim().split("\n")[0]);
const say = (words: string): Answer => ({ parts: [{ text: words }] });

it("goes on in one conversation from one stretch of work to the next, each on a run of its own", async () => {
  const bodies = await model((_all, _last, n) => say(`ANSWER-${n}`));
  const first = begin("FIRST-WORK");
  await ended();
  const second = begin("SECOND-WORK");
  await ended();
  expect(second).not.toBe(first);
  expect(result()).toBe("ANSWER-2");
  expect(bodies[1]).toMatch(/FIRST-WORK[\s\S]*ANSWER-1[\s\S]*SECOND-WORK/);
  expect(readdirSync(join(helperDir(root(), "helper@acct_1"), "session"))).toHaveLength(1);
}, 90_000);

it.each([
  ["while it writes its answer to the first", [bash("", "true"), { ...say("A-RESULT"), holdMs: 2_000 }, bash("", "true"), say("B-RESULT")], 2],
  ["in the first's tool, the first's answer told on the way to the second", [bash("", "sleep 2"), bash("A-RESULT", "true"), say("B-RESULT")], 1],
] as const)("hands cx both answers where a second piece came %s", async (_when, answers, at) => {
  const bodies = await model((_all, _last, n) => answers[n - 1] as Answer);
  begin("PIECE-A");
  await until(() => bodies.length === at);
  expect(start(asked("PIECE-B"))).toMatchObject({ ok: true, run });
  await ended();
  expect(result()).toBe("A-RESULT\n\nB-RESULT");
  expect(status()).toMatchObject({ state: "done", pieces: 2 });
}, 90_000);

it("keeps no words of an answer that broke off, in a stretch of two pieces", async () => {
  const answers = [bash("", "sleep 2"), { ...say("B-HALF"), broken: true }, say("A-RESULT and B-RESULT")];
  const bodies = await model((_all, _last, n) => answers[n - 1]!, { enabled: true, maxRetries: 1, baseDelayMs: 200 });
  begin("PIECE-A");
  await until(() => bodies.length === 1);
  start(asked("PIECE-B"));
  await ended();
  expect(result()).toBe("A-RESULT and B-RESULT");
}, 90_000);

it("keeps a stretch of one piece to the helper's last words", async () => {
  await model((_all, _last, n) => (n === 1 ? bash("Looking first.", "true") : say("The answer.")));
  begin("PIECE-A");
  await ended();
  expect(result()).toBe("The answer.");
}, 90_000);

it.each([
  ["one piece that ends with no words, whatever it said on its way", [bash("Looking first.", "true"), say("")], false, true],
  ["two pieces, the first with news and the second with none", [bash("", "sleep 2"), bash("A-RESULT", "true"), say("")], true, undefined],
] as const)("says whether a stretch had nothing to say: %s", async (_what, answers, second, silent) => {
  const bodies = await model((_all, _last, n) => answers[n - 1] as Answer);
  begin("PIECE-A");
  await until(() => bodies.length >= 1);
  if (second) start(asked("PIECE-B"));
  await ended();
  expect(status()["state"]).toBe("done");
  expect(status()["silent"]).toBe(silent);
}, 90_000);

it.each([
  ["due alone", { key: "task-1" }, undefined, [say("NO_REPLY")], 1, true, undefined],
  ["due after news", { key: "task-1" }, { key: "task-2" }, [bash("", "sleep 2"), bash("NEWS-1", "true"), say("NO_REPLY")], 2, undefined, "NEWS-1"],
  ["cx's own", {}, undefined, [say("All done, NO_REPLY needed.")], 0, undefined, "All done, NO_REPLY needed."],
] as const)("gives a piece that came due a word for nothing to tell, which nobody is shown: %s", async (_what, first, second, answers, asks, silent, told) => {
  const bodies = await model((_all, _last, n) => answers[n - 1] as Answer);
  const done = start(asked("PIECE-A", first));
  if (!done.ok) throw new Error(done.words);
  run = done.run;
  await until(() => bodies.length === 1);
  if (second !== undefined) start(asked("PIECE-B", second));
  await ended();
  expect(count(bodies.at(-1)!, "answer NO_REPLY and nothing else")).toBe(asks);
  expect(status()).toMatchObject({ state: "done" });
  expect([status()["silent"], status()["result"] === undefined ? undefined : result()]).toEqual([silent, told]);
}, 90_000);

it.each([
  ["an answer, then its own command's end", [bg("sleep 2"), say("The Buy Box was just lost."), say("NO_REPLY")], undefined, "The Buy Box was just lost."],
  ["an answer, then a look at that command", [bg("sleep 2"), say("The Buy Box was just lost."), bash("Checking the log.", "true"), say("NO_REPLY")], undefined, "The Buy Box was just lost."],
  ["a note on its way alone", [bash("Now recording the lines.", "true"), say("NO_REPLY")], true, "Now recording the lines."],
  ["an answer, then another", [bg("sleep 2"), say("The Buy Box was just lost."), say("It is back.")], undefined, "It is back."],
] as const)("tells what a due piece found where nothing more came after it: %s", async (_what, answers, silent, told) => {
  const bodies = await model((_all, _last, n) => answers[n - 1] as Answer);
  const done = start(asked("PIECE-A", { key: "task-1" }));
  if (!done.ok) throw new Error(done.words);
  run = done.run;
  await ended();
  expect(bodies).toHaveLength(answers.length);
  expect([status()["state"], status()["silent"], result()]).toEqual(["done", silent, told]);
}, 90_000);

it("sends a piece the power cut before pi read it once more, and one pi had read not again", async () => {
  let cut = false;
  const bodies = await model((_all, _last, n) => (cut ? say("AFTER-CUT") : n === 1 ? bash("", "sleep 30") : say("no")));
  const first = begin("PIECE-READ");
  await until(() => bodies.length === 1 && events().includes("tool_execution_start"));
  start(asked("PIECE-UNREAD"));
  // Its runner took it and pi was sent it: it waits in pi for the end of the tool.
  await until(() => status()["pieces"] === 2);
  await new Promise((done) => setTimeout(done, 300));
  powerCut(piOf());
  await until(() => !alive(status()["pid"]));
  cut = true;
  settle(root(), "acct_1");
  expect(status()).toMatchObject({ state: "off" });
  const next = runs(root()).filter((one) => one !== first);
  expect(next).toHaveLength(1);
  run = next[0]!;
  await ended();
  expect(bodies).toHaveLength(2);
  expect([count(bodies[1]!, "PIECE-READ"), count(bodies[1]!, "PIECE-UNREAD")]).toEqual([1, 1]);
  settle(root(), "acct_1");
  expect(runs(root())).toHaveLength(2);
}, 90_000);

it("starts at the next session work whose record was made as the power went, and nothing of a record made half", async () => {
  const bodies = await model(() => say("DONE"));
  begin("BEFORE");
  await ended();
  const job = JSON.parse(readFileSync(join(runDir(root(), run), "job.json"), "utf8")) as Record<string, unknown>;
  run = make(root(), { ...job, task: "RECORDED" }, "acct_1", (dir: string) => put(dir, { kind: "piece", text: "RECORDED" }));
  make(root(), { ...job, task: "HALF" }, "acct_1", () => undefined);
  settle(root(), "acct_1");
  settle(root(), "acct_1");
  await ended();
  expect(bodies).toHaveLength(2);
  expect(count(bodies[1]!, "RECORDED")).toBe(1);
}, 90_000);

it("goes on at once with work that reached a stretch as it ended", async () => {
  const bodies = await model((_all, _last, n) => say(`ANSWER-${n}`));
  const first = begin("FIRST-WORK");
  await until(() => typeof status()["pid"] === "number");
  const runner = status()["pid"];
  await ended();
  // The runner looks once more for late work after its end is written, and would be a third.
  await until(() => !alive(runner));
  // As a start does that saw the helper at work a moment before it ended.
  put(runDir(root(), first), { kind: "piece", text: "LATE-WORK" });
  // Of two that send it on, one gets it: the other, whose move does not go through, starts no run with nothing in it.
  chmodSync(join(runDir(root(), first), "inbox"), 0o500);
  expect(carry(root(), first)).toBeUndefined();
  expect(runs(root())).toEqual([first]);
  chmodSync(join(runDir(root(), first), "inbox"), 0o700);
  settle(root(), "acct_1");
  await until(() => runs(root()).every((one) => one === first || readStatus(runDir(root(), one))?.endedAt != null));
  const next = runs(root()).filter((one) => one !== first);
  expect(next.map((one) => readStatus(runDir(root(), one))?.state)).toEqual(["done"]);
  run = next[0]!;
  await ended();
  expect(bodies[1]).toMatch(/FIRST-WORK[\s\S]*LATE-WORK/);
  expect(bodies).toHaveLength(2);
}, 90_000);

it("stops every piece of a stretch, one pi has not read among them, and takes new work in the same conversation", async () => {
  const bodies = await model((all) => (all.includes("NEW-WORK") ? say("NEW-DONE") : bash("", "sleep 30")));
  begin("PIECE-A");
  await until(() => events().includes("tool_execution_start"));
  start(asked("PIECE-STOPPED"));
  await until(() => status()["pieces"] === 2);
  await new Promise((done) => setTimeout(done, 300));
  stop(cwd, run);
  await ended();
  expect(status()).toMatchObject({ state: "stopped" });
  begin("NEW-WORK");
  await ended();
  expect(result()).toBe("NEW-DONE");
  expect(bodies.at(-1)).toContain("PIECE-A");
  expect(bodies.at(-1)).not.toContain("PIECE-STOPPED");
}, 90_000);

it("stays while a command of its own runs, reads new work at once, and hears the command's end in its conversation", async () => {
  const flag = join(cwd, "made");
  const bodies = await model((_all, last, n) => (n === 1 ? bg(`sleep 5; echo x > ${flag}`) : last.includes("COMMAND-ENDED") ? say("The command made it.") : last.includes("PIECE-B") ? say("B-RESULT") : say("Started it.")));
  begin("PIECE-A");
  await until(() => bodies.length === 2);
  await new Promise((done) => setTimeout(done, 1_000));
  expect(status()).toMatchObject({ state: "working" });
  start(asked("PIECE-B"));
  await until(() => bodies.some((one) => one.includes("PIECE-B")));
  expect(existsSync(flag)).toBe(false);
  await ended();
  expect(existsSync(flag)).toBe(true);
  expect(status()).toMatchObject({ state: "done" });
  expect(result()).toBe("Started it.\n\nB-RESULT\n\nThe command made it.");
}, 90_000);

it("keeps every piece that waited behind a tool as its helper was paused, and sends each once", async () => {
  const bodies = await model((_all, _last, n) => (n === 1 ? bash("", "sleep 30") : say(`ANSWER-${n}`)));
  begin("PIECE-A");
  await until(() => events().includes("tool_execution_start"));
  for (const one of ["PIECE-B", "PIECE-C", "PIECE-D"]) { start(asked(one)); await new Promise((done) => setTimeout(done, 150)); }
  await until(() => status()["pieces"] === 4);
  pause(cwd, run);
  await ended();
  expect(status()["state"]).toBe("paused");
  message(cwd, run, "CONTINUE");
  await until(() => status()["state"] === "done");
  await ended();
  expect(["PIECE-A", "PIECE-B", "PIECE-C", "PIECE-D", "CONTINUE"].map((one) => count(bodies.at(-1)!, one))).toEqual([1, 1, 1, 1, 1]);
}, 90_000);

it("gives cx's words to the question that is open, not to one a pause withdrew", async () => {
  const ask = (message: string): Answer => ({ parts: [{ functionCall: { name: "contact_supervisor", args: { reason: "need_decision", message } } }] });
  const bodies = await model((_all, last, n) => (n === 1 ? ask("QUESTION-1?") : last.includes("GO-ON") ? bash("", "sleep 1") : last.startsWith("[bash]") ? ask("QUESTION-2?") : say("DONE")));
  const dir = (): string => runDir(root(), run);
  begin("PIECE-A");
  await until(() => openAsk(dir())?.message === "QUESTION-1?");
  pause(cwd, run);
  await ended();
  message(cwd, run, "GO-ON");
  await until(() => status()["state"] === "working");
  expect(openAsk(dir())).toBeUndefined();
  await until(() => openAsk(dir())?.message === "QUESTION-2?");
  expect(message(cwd, run, "ANSWER-TO-2")).toMatchObject({ ok: true, words: "Your answer reached helper, which goes on." });
  await until(() => status()["state"] === "done");
  await ended();
  expect(count(bodies.at(-1)!, "ANSWER-TO-2")).toBe(1);
}, 90_000);

it("tells a helper that goes on that its pause ended the command it had running", async () => {
  const bodies = await model((_all, _last, n) => (n === 1 ? bg("sleep 30") : say("Said.")));
  begin("PIECE-A");
  await until(() => bodies.length === 2);
  await new Promise((done) => setTimeout(done, 700));
  // Pressed twice before the runner took the first, as a card looked at twice is.
  pause(cwd, run);
  pause(cwd, run);
  await ended();
  expect(status()).toMatchObject({ state: "paused" });
  message(cwd, run, "Go on.");
  await until(() => status()["state"] === "done");
  await ended();
  expect(bodies.at(-1)).toMatch(/Go on\.[\s\S]*\\n\\n\(Your pause ended the command you had running in the background, unfinished\.\)/);
}, 90_000);

it("kills the command a helper waits on when the helper is stopped", async () => {
  const flag = join(cwd, "made");
  const bodies = await model((_all, _last, n) => (n === 1 ? bg(`sleep 4; echo x > ${flag}`) : say("Started it.")));
  begin("PIECE-A");
  await until(() => bodies.length === 2);
  await new Promise((done) => setTimeout(done, 700));
  stop(cwd, run);
  await ended();
  await new Promise((done) => setTimeout(done, 4_500));
  expect(status()).toMatchObject({ state: "stopped" });
  expect(existsSync(flag)).toBe(false);
}, 90_000);

it("leaves a 0.20 job at work to its runner over an update: words reach it, nothing starts beside it, and once it has ended it does not go on", async () => {
  const bodies = await model((_all, _last, n) => say(`ANSWER-${n}`));
  run = "20261101-100000-live00";
  const dir = runDir(root(), run);
  // Its runner, which reads `inbox/` itself and lets go of its helper by the helper's name alone.
  const runner = spawn("sleep", ["60"], { detached: true, stdio: "ignore" });
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "agent.md"), "Do the task.\n");
  writeFileSync(join(dir, "job.json"), JSON.stringify({ run, agent: "helper", cwd, node: process.execPath, cli: CLI, args: ["--append-system-prompt", join(dir, "agent.md")], prompt: "OLD-LIVE", task: "OLD-LIVE" }));
  writeStatus(dir, { run, agent: "helper", owner: "acct_1", askedAt: 1, state: "working", key: "task-1", pid: runner.pid, boot: bootId(), startedAt: 2, firstAt: 2 });
  endOld(root());
  settle(root(), "acct_1");
  expect(message(cwd, run, "MID-UPDATE")).toMatchObject({ ok: true, run });
  expect(items(join(dir, "inbox")).map((one) => [one.kind, one.text])).toEqual([["message", "MID-UPDATE"]]);
  expect(status()).toMatchObject({ state: "working", pid: runner.pid });
  expect(runs(root())).toEqual([run]);
  // It ends, having read the words, and is as any other run of the older version.
  process.kill(runner.pid!, "SIGKILL");
  rmSync(join(dir, "inbox", items(join(dir, "inbox"))[0]!.name));
  writeStatus(dir, { state: "done", endedAt: 3, pid: null });
  expect(message(cwd, run, "AFTER-IT")).toMatchObject({ ok: false });
  expect(bodies).toHaveLength(0);
}, 90_000);

it("tells a helper that has worked before, with each piece and message, that a file it read may have changed, and a new one not", async () => {
  const told = (all: string): number => count(all, "may have been changed since");
  const answers = [say("ONE"), bash("", "sleep 2"), say("TWO"), say("THREE")];
  const bodies = await model((_all, _last, n) => answers[n - 1] ?? say("MORE"));
  begin("PIECE-A");
  await ended();
  expect(told(bodies[0]!)).toBe(0);
  const due = start(asked("PIECE-B", { key: "task-1" }));
  if (!due.ok) throw new Error(due.words);
  run = due.run;
  await until(() => bodies.length === 2);
  expect(told(bodies[1]!)).toBe(1);
  message(cwd, run, "A-WORD");
  await ended();
  expect(told(bodies[2]!)).toBe(2);
}, 90_000);

it("opens each piece, a due task and a message alike, with the time it was given, in UTC to the minute", async () => {
  const answers = [say("ONE"), bash("", "sleep 2"), say("TWO"), say("THREE")];
  const bodies = await model((_all, _last, n) => answers[n - 1] ?? say("MORE"));
  const minute = (at: number): string => new Date(at).toISOString().slice(0, 16).replace("T", " ");
  const from = Date.now();
  begin("PIECE-A");
  await ended();
  const due = start(asked("PIECE-B", { key: "task-1" }));
  if (!due.ok) throw new Error(due.words);
  run = due.run;
  await until(() => bodies.length === 2);
  message(cwd, run, "A-WORD");
  await ended();
  const given = [...bodies[2]!.matchAll(/"Given to you at (\d{4}-\d\d-\d\d \d\d:\d\d) UTC\.\\n\\n(PIECE-A|PIECE-B|A-WORD)/g)];
  expect(given.map((one) => one[2])).toEqual(["PIECE-A", "PIECE-B", "A-WORD"]);
  for (const one of given) expect(one[1]! >= minute(from) && one[1]! <= minute(Date.now())).toBe(true);
}, 90_000);

/** Two long pieces, the second's answer past the length a conversation is kept under, so pi asks for a summary, which `summary` answers. */
async function longOne(summary: Answer): Promise<string[]> {
  let work = 0;
  const bodies = await model((all) => (/context checkpoint summary/.test(all) ? summary : { ...say(`ANSWER-${work += 1}`), tokens: work === 2 ? 120_000 : 20 }));
  begin(`PIECE-A ${"a ".repeat(45_000)}`);
  await ended();
  begin(`PIECE-B ${"b ".repeat(45_000)}`);
  await until(() => bodies.length === 3);
  return bodies;
}

it("makes a long conversation short when a stretch has ended, and works on words that came meanwhile, once", async () => {
  const bodies = await longOne({ ...say("THE-SUMMARY"), holdMs: 2_000 });
  expect(status()["state"]).toBe("working");
  expect(start(asked("PIECE-C"))).toMatchObject({ ok: true, run });
  await ended();
  expect(result()).toBe("ANSWER-2\n\nANSWER-3");
  expect(bodies).toHaveLength(4);
  expect(bodies[3]).toMatch(/THE-SUMMARY[\s\S]*PIECE-B[\s\S]*ANSWER-2[\s\S]*PIECE-C/);
  expect(bodies[3]).not.toContain("PIECE-A");
}, 90_000);

it("goes on with its whole conversation where it could not be made short", async () => {
  const bodies = await longOne({ parts: [], status: 400 });
  await ended();
  expect(status()).toMatchObject({ state: "done" });
  expect(result()).toBe("ANSWER-2");
  begin("PIECE-C");
  await ended();
  expect(bodies).toHaveLength(4);
  expect(bodies[3]).toMatch(/PIECE-A[\s\S]*PIECE-B[\s\S]*PIECE-C/);
}, 90_000);

it("stops at once while its conversation is being made short, and keeps it whole", async () => {
  const bodies = await longOne({ ...say("THE-SUMMARY"), holdMs: 20_000 });
  const from = Date.now();
  stop(cwd, run);
  await ended();
  expect(Date.now() - from).toBeLessThan(10_000);
  expect(status()).toMatchObject({ state: "stopped" });
  begin("PIECE-C");
  await ended();
  expect(bodies.at(-1)).toMatch(/PIECE-A[\s\S]*PIECE-C/);
}, 90_000);
