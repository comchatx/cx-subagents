import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { oldSteps, stepsOf } from "../extensions/board-cards.js";
import { alive, claim, clearStale, helperDir, holder, NOW, readStatus, release, rootOf, runDir, writeStatus } from "../extensions/helper-line.js";
import { message, openAsk, PAGE_STATE, pause, standing, start, stop, type Asked } from "../extensions/helper-ops.js";
import { watchRuns } from "../extensions/run-watch.js";

const FAKE = resolve(import.meta.dirname, "fixtures", "fake-pi.mjs");
const KEYS = ["FAKE_PI_SCRIPT", "FAKE_PI_LOG", "FAKE_PI_EXIT", "CX_HELPER_OPEN_MS", "PI_CODING_AGENT_DIR"] as const;
/** The helper `asked` starts, as its claim and its folder name it: one for each person. */
const HELPER = "helper@acct_1";
const kept = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
let cwd = "";
const undo: (() => void)[] = [];
let log = "";

beforeEach(() => {
  cwd = realpathSync(mkdtempSync(join(tmpdir(), "cx-helper-runner-")));
  log = join(cwd, "fake.log");
  mkdirSync(join(cwd, "agent"), { recursive: true });
  mkdirSync(join(cwd, ".pi", "agents"), { recursive: true });
  for (const name of ["helper", "lister"]) writeFileSync(join(cwd, ".pi", "agents", `${name}.md`), `---\nname: ${name}\ndescription: Does one part\ninheritSkills: false\n---\nDo the task.\n`);
  process.env["PI_CODING_AGENT_DIR"] = join(cwd, "agent");
  process.env["FAKE_PI_LOG"] = log;
});
afterEach(async () => {
  for (const one of undo.splice(0)) one();
  // Every runner a test started has ended, or is ended here, before its folder goes.
  const runs = join(rootOf(cwd), "runs");
  // A runner at work names itself in its run's status; one just started for the next job, in its helper's claim.
  const claims = join(rootOf(cwd), "at-work");
  const pids = [
    ...(existsSync(runs) ? readdirSync(runs) : []).map((run) => readStatus(runDir(rootOf(cwd), run))?.pid),
    ...(existsSync(claims) ? readdirSync(claims) : []).map((agent) => { try { return Number(readFileSync(join(claims, agent, "pid"), "utf8").split(" ")[0]); } catch { return undefined; } }),
  ];
  for (const pid of pids) if (typeof pid === "number" && pid > 0) try { process.kill(-pid, "SIGKILL"); } catch { /* gone */ }
  for (const key of KEYS) { if (kept[key] === undefined) delete process.env[key]; else process.env[key] = kept[key]; }
  await new Promise((done) => setTimeout(done, 50));
  rmSync(cwd, { recursive: true, force: true });
});

const asked = (over: Partial<Asked> = {}): Asked => ({ cwd, agent: "helper", task: "Check the titles.", owner: "acct_1", cli: FAKE, ...over });
/** A piece as pi is handed it: the time, then its words. */
const given = (words: string): unknown => expect.stringMatching(new RegExp(`^Given to you at \\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d UTC\\.\\n\\n${words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
const script = (turns: readonly Record<string, unknown>[]): void => { process.env["FAKE_PI_SCRIPT"] = JSON.stringify(turns); };
const status = (run: string) => readStatus(runDir(rootOf(cwd), run)) ?? {};
const logged = (): Record<string, unknown>[] => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter((one) => one !== "").map((one) => JSON.parse(one) as Record<string, unknown>) : []);

async function until<T>(read: () => T, test: (value: T) => boolean, boundMs = 15_000): Promise<T> {
  const end = Date.now() + boundMs;
  for (;;) {
    const value = read();
    if (test(value)) return value;
    if (Date.now() > end) throw new Error(`not so within ${boundMs} ms: ${JSON.stringify(value)}`);
    await new Promise((done) => setTimeout(done, 25));
  }
}
const ended = (run: string) => until(() => status(run), (one) => one["endedAt"] !== undefined && !alive(one["pid"]));
const started = (done: ReturnType<typeof start>): string => { if (!done.ok) throw new Error(done.words); return done.run; };

it("runs a piece of work in a runner of its own: the helper's pi on the helper's own conversation, its tools' calls kept, its last words the result", async () => {
  const step = { id: 1, subject: "Read them", status: "completed" };
  const list = { action: "create", params: { action: "create", subject: "Read them", description: "THE-ORDERS" }, tasks: [{ ...step, description: "THE-ORDERS", metadata: { rows: "THE-ORDERS" } }] };
  script([{ tools: [
    { id: "t1", name: "write", args: { path: "a.md", content: "THE-WHOLE-FILE" }, result: { content: [{ type: "text", text: "WROTE-IT" }] } },
    { id: "t2", name: "bash", args: { command: "cat orders.csv" }, result: { content: [{ type: "text", text: "A-SELLERS-ORDERS" }] }, isError: true },
    { id: "t3", name: "todo", args: { action: "create" }, result: { content: [{ type: "text", text: "THE-LIST-IN-WORDS" }], details: list } },
  ], say: "Three titles are thin." }]);
  const done = start(asked());
  expect(done).toMatchObject({ ok: true, words: expect.stringContaining("正在处理") });
  const run = started(done);
  const end = await ended(run);
  const dir = runDir(rootOf(cwd), run);
  expect(end).toMatchObject({ run, agent: "helper", owner: "acct_1", state: "done", result: "result.md" });
  expect(end["startedAt"]).toBe(end["firstAt"]);
  expect(readFileSync(join(dir, "result.md"), "utf8")).toBe("Three titles are thin.\n");
  // What the card draws and no more: the contents of a call stand in the helper's session alone.
  expect(readFileSync(join(dir, "events.jsonl"), "utf8").trim().split("\n").map((one) => JSON.parse(one) as unknown)).toEqual([
    { type: "tool_execution_start", toolCallId: "t1", toolName: "write", args: { path: "a.md" } }, { type: "tool_execution_end", toolCallId: "t1", toolName: "write", isError: false },
    { type: "tool_execution_start", toolCallId: "t2", toolName: "bash", args: {} }, { type: "tool_execution_end", toolCallId: "t2", toolName: "bash", isError: true },
    { type: "tool_execution_start", toolCallId: "t3", toolName: "todo", args: {} }, { type: "tool_execution_end", toolCallId: "t3", toolName: "todo", isError: false, result: { details: { action: "create", params: {}, tasks: [step] } } },
  ]);
  // Started as pi in RPC mode, the helper's own words appended, no skills where the helper takes none, on its own session; marked a helper's pi.
  const own = helperDir(rootOf(cwd), HELPER);
  const [first] = logged();
  const argv = first!["started"] as string[];
  expect(argv.slice(0, 2)).toEqual(["--mode", "rpc"]);
  expect(argv).toEqual(expect.arrayContaining(["--append-system-prompt", join(own, "agent.md"), "--no-skills", "--session-dir", join(own, "session"), "--session-id", run]));
  expect(argv).not.toContain("--no-context-files");
  expect(argv).not.toContain("--fork");
  expect([first!["child"], first!["run"]]).toEqual(["1", dir]);
  expect(readFileSync(join(own, "agent.md"), "utf8")).toBe("Do the task.\n");
  // The runner lets its helper go just after it writes its end.
  await until(() => holder(rootOf(cwd), HELPER), (one) => one === undefined);
}, 30_000);

it("keeps of a helper's lists what draws the same steps as the whole results: steps of an earlier stretch, several made at once, one taken up again, a refusal, a cleared list", async () => {
  const task = (id: number, status: string) => ({ id, status, subject: `Step ${String(id)}`, description: "THE-ORDERS", metadata: { rows: "THE-ORDERS" } });
  const old = [task(1, "completed"), task(2, "pending")], made = [task(3, "in_progress"), task(4, "pending")];
  const lists = [
    { action: "create", params: { tasks: [{ subject: "Step 3" }, { subject: "Step 4" }] }, tasks: [...old, ...made] },
    { action: "update", params: { id: 2, status: "in_progress", description: "THE-ORDERS" }, tasks: [old[0], task(2, "in_progress"), ...made] },
    { action: "update", params: { id: 9 }, tasks: [...old, ...made], error: "THE-ORDERS: no step 9" },
    { action: "clear", params: {}, tasks: [] },
    { action: "create", params: { subject: "Step 1" }, tasks: [task(1, "pending")] },
  ];
  script([{ tools: [...lists.map((details, at) => ({ id: `t${String(at)}`, name: "todo", args: {}, result: { details } })), { id: "t9", name: "todo", args: {}, result: { content: [] }, isError: true }], say: "Done." }]);
  const run = started(start(asked()));
  await ended(run);
  const events = readFileSync(join(runDir(rootOf(cwd), run), "events.jsonl"), "utf8");
  expect(events).not.toContain("THE-ORDERS");
  const drawn = (results: readonly unknown[]) => { const past = oldSteps(); return results.map((result) => stepsOf(result, past(result))?.map((one) => one.words)); };
  const kept = events.trim().split("\n").map((one) => JSON.parse(one) as { type: string; result?: unknown }).filter((one) => one.type === "tool_execution_end").map((one) => one.result);
  expect(drawn(kept)).toEqual([["Step 3", "Step 4"], ["Step 2", "Step 3", "Step 4"], undefined, [], ["Step 1"], undefined]);
  expect(drawn(kept)).toEqual(drawn([...lists.map((details) => ({ details })), { content: [] }]));
}, 30_000);

it("puts work for a helper at work into the same stretch at once, and starts another helper, or another person's of the same name, beside it", async () => {
  script([{ on: "ONE", tools: [{ id: "t1", name: "bash", ms: 1_500 }], say: "one" }, { on: "OTHER", say: "three" }]);
  const one = started(start(asked({ task: "ONE" })));
  // Asked before the first prompt has begun: it waits for pi to begin, and goes in then.
  expect(start(asked({ task: "TWO" }))).toMatchObject({ ok: true, run: one, words: expect.stringContaining("is at work and reads this") });
  const other = started(start(asked({ agent: "lister", task: "OTHER" })));
  const theirs = started(start(asked({ owner: "acct_2", task: "OTHER" })));
  expect(new Set([one, other, theirs]).size).toBe(3);
  await ended(other);
  await ended(theirs);
  expect(await ended(one)).toMatchObject({ state: "done", pieces: 2 });
  const sent = logged().map((each) => each["command"] as { type?: string; message?: string } | undefined).filter((each) => each?.message?.endsWith("\n\nONE") || each?.message?.includes("\n\nTWO"));
  expect(sent).toEqual([{ type: "prompt", message: given("ONE") }, { type: "steer", message: given(`TWO\n\n${NOW}`) }]);
  expect(readdirSync(join(rootOf(cwd), "runs")).sort()).toEqual([one, other, theirs].sort());
}, 30_000);

it("takes cx's words into a run at work at its next step, and starts a new run in the same conversation with words to one that ended, its time its own", async () => {
  script([{ on: "Check", tools: [{ id: "t1", name: "bash", ms: 1_500 }], say: "first" }, { on: "UK", say: "again" }]);
  const run = started(start(asked()));
  await until(() => status(run)["state"], (state) => state === "working");
  await until(logged, (lines) => lines.some((one) => (one["command"] as { type?: string } | undefined)?.type === "prompt"));
  expect(message(cwd, run, "Add Japan.")).toMatchObject({ ok: true });
  const first = await ended(run);
  expect(logged().map((one) => one["command"] as { type?: string; message?: string } | undefined).filter((one) => one?.type === "steer")).toEqual([{ type: "steer", message: given(`Add Japan.\n\n${NOW}`) }]);
  const again = message(cwd, run, "Now the UK.");
  expect(again).toMatchObject({ ok: true, words: expect.stringContaining("as a new job, 正在处理") });
  const next = (again as { run: string }).run;
  expect(next).not.toBe(run);
  const second = await ended(next);
  expect(second).toMatchObject({ state: "done", firstAt: second["startedAt"] });
  expect(second["firstAt"] as number).toBeGreaterThanOrEqual(first["endedAt"] as number);
  // The one before keeps its end, its time and its result.
  expect(status(run)).toEqual(first);
  expect([run, next].map((one) => readFileSync(join(runDir(rootOf(cwd), one), "result.md"), "utf8"))).toEqual(["first\n", "again\n"]);
  // The second start reopened the run's session, under the same id, and was given the words as its prompt.
  const starts = logged().filter((one) => one["started"] !== undefined).map((one) => one["started"] as string[]);
  expect(starts.map((argv) => argv[argv.indexOf("--session-id") + 1])).toEqual([run, run]);
  expect(logged().filter((one) => (one["command"] as { type?: string } | undefined)?.type === "prompt").map((one) => (one["command"] as { message: string }).message)).toEqual([given("Check the titles."), given(`Now the UK.\n\n${NOW}`)]);
}, 30_000);

it("pauses a run at work at its next step, holds its helper from new work until it goes on or is stopped, and starts a new run with words to a stopped one", async () => {
  script([{ tools: [{ id: "t1", name: "bash", ms: 10_000 }], say: "never" }]);
  const run = started(start(asked()));
  await until(() => status(run)["state"], (state) => state === "working");
  await until(logged, (lines) => lines.some((one) => (one["command"] as { type?: string } | undefined)?.type === "prompt"));
  expect(pause(cwd, run)).toBe(true);
  expect((await ended(run))["state"]).toBe("paused");
  expect(standing(runDir(rootOf(cwd), run))).toBe(PAGE_STATE["paused"]);
  expect([pause(cwd, run), stop(cwd, "no-such-run")]).toEqual([false, false]);
  expect(start(asked({ task: "later" }))).toMatchObject({ ok: false, paused: true, words: expect.stringContaining("已暂停") });
  expect(stop(cwd, run)).toBe(true);
  expect(status(run)["state"]).toBe("stopped");
  script([{ say: "short" }]);
  const next = message(cwd, run, "Shorter, please.\nThree lines.") as { ok: boolean; run: string };
  expect(next.ok).toBe(true);
  expect(next.run).not.toBe(run);
  expect((await ended(next.run))["state"]).toBe("done");
  expect(status(run)["state"]).toBe("stopped");
}, 30_000);

it("ends a run failed, with pi's own last line, where the helper's pi ends or its model errs", async () => {
  process.env["FAKE_PI_EXIT"] = "3";
  const gone = await ended(started(start(asked())));
  expect(gone).toMatchObject({ state: "failed", error: expect.stringContaining("code 3") });
  delete process.env["FAKE_PI_EXIT"];
  script([{ error: "429 quota" }]);
  expect(await ended(started(start(asked())))).toMatchObject({ state: "failed", error: "429 quota" });
  // An answer cut off at the model's most output is no end of the work, and is said as such.
  script([{ ranOut: true }]);
  expect(await ended(started(start(asked())))).toMatchObject({ state: "failed", error: expect.stringContaining("ran out") });
}, 30_000);

it("writes a helper whose pi shut its pipe before it died down as failed, when words came for it in between", async () => {
  const cli = join(cwd, "shuts.cjs");
  writeFileSync(cli, 'console.log(JSON.stringify({ type: "tool_execution_start", toolCallId: "t1", toolName: "bash" })); require("fs").closeSync(0); setTimeout(() => process.exit(1), 2_000);');
  const run = started(start(asked({ cli })));
  await until(() => { try { return readFileSync(join(runDir(rootOf(cwd), run), "events.jsonl"), "utf8"); } catch { return ""; } }, (all) => all.includes("tool_execution_start"));
  await new Promise((done) => setTimeout(done, 200));
  started(start(asked({ cli, task: "And these." })));
  expect(await ended(run)).toMatchObject({ state: "failed", error: "The helper's pi ended with code 1:" });
}, 30_000);

it("says once of a tool that stays open past its bound, and clears it when the tool ends", async () => {
  process.env["CX_HELPER_OPEN_MS"] = "300";
  script([{ tools: [{ id: "t1", name: "bash", ms: 1_500 }], say: "done" }]);
  const run = started(start(asked()));
  const open = await until(() => status(run)["open"] as { tool?: string; since?: number } | undefined, (one) => one !== undefined);
  expect(open?.tool).toBe("bash");
  expect((await ended(run))["open"]).toBeUndefined();
}, 30_000);

it("lets a helper go whose run's runner is gone, marking the run off, so its next work starts", async () => {
  script([{ say: "next" }]);
  const root = rootOf(cwd);
  const dead = 2 ** 22 + 12_345;
  const cut = "20261105-093000-cut000";
  mkdirSync(runDir(root, cut), { recursive: true });
  writeStatus(runDir(root, cut), { run: cut, agent: "helper", owner: "acct_1", state: "working", pid: dead, startedAt: 1 });
  writeFileSync(join(runDir(root, cut), "job.json"), JSON.stringify({ run: cut, agent: "helper", helper: HELPER }));
  expect(claim(root, HELPER, cut)).toBe(true);
  const next = started(start(asked()));
  expect(status(cut)["state"]).toBe("off");
  expect((await ended(next))["state"]).toBe("done");
  // The runner lets its helper go just after it writes its end.
  await until(() => holder(root, HELPER), (one) => one === undefined);
  // A claim taken and whose runner died before it said it works: let go, the run kept to be started again.
  const waiting = "20261105-093100-wait00";
  mkdirSync(runDir(root, waiting), { recursive: true });
  writeStatus(runDir(root, waiting), { run: waiting, agent: "helper", state: "queued", askedAt: 1 });
  expect(claim(root, "helper", waiting)).toBe(true);
  writeFileSync(join(root, "at-work", "helper", "pid"), String(dead));
  clearStale(root, "helper");
  expect([holder(root, "helper"), status(waiting)["state"]]).toEqual([undefined, "queued"]);
}, 30_000);

it("refuses a helper no plugin brings, naming the ones there are, one whose plugin was removed, and one whose plugin the seller switched off, at a start and at a run's going on", async () => {
  expect(start(asked({ agent: "nobody" }))).toEqual({ ok: false, words: "No helper is named nobody. The helpers here: helper, lister." });
  const pkg = join(cwd, "pkg");
  mkdirSync(join(pkg, "agents"), { recursive: true });
  writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "cx-guard", "pi-subagents": { agents: ["./agents"] } }));
  writeFileSync(join(pkg, "agents", "guard.md"), "---\nname: guard\ndescription: Guards\n---\nGuard.\n");
  // Removed from the list, its files still on disk: not found.
  writeFileSync(join(cwd, "agent", "settings.json"), JSON.stringify({ packages: [] }));
  expect(start(asked({ agent: "guard" }))).toMatchObject({ ok: false, words: expect.stringMatching(/^No helper is named guard\./) });
  writeFileSync(join(cwd, "agent", "settings.json"), JSON.stringify({ packages: [{ source: pkg, extensions: [], skills: [], prompts: [], themes: [] }] }));
  expect(start(asked({ agent: "guard" }))).toMatchObject({ ok: false, gone: { off: true } });
  expect(existsSync(join(rootOf(cwd), "runs")) ? readdirSync(join(rootOf(cwd), "runs")) : []).toEqual([]);
  // A run it did while on is not continued while it is off, and its status is left as it was.
  const old = runDir(rootOf(cwd), "r-old");
  mkdirSync(old, { recursive: true });
  writeStatus(old, { run: "r-old", agent: "guard", state: "done", startedAt: 1, endedAt: 2 });
  writeFileSync(join(old, "job.json"), JSON.stringify({ run: "r-old", agent: "guard", helper: "guard@", task: "Before." }));
  const before = readFileSync(join(old, "status.json"), "utf8");
  expect(message(cwd, "r-old", "Go on.")).toMatchObject({ ok: false, gone: { off: true } });
  expect(readFileSync(join(old, "status.json"), "utf8")).toEqual(before);
  writeFileSync(join(cwd, "agent", "settings.json"), JSON.stringify({ packages: [pkg] }));
  // On again, it starts; a pi that cannot start ends the run failed.
  expect(await ended(started(start(asked({ agent: "guard", cli: join(cwd, "no-pi.mjs") }))))).toMatchObject({ state: "failed" });
}, 30_000);

it("reads the question a run waits on, and writes cx's answer beside it, the run then at work again", () => {
  const dir = runDir(rootOf(cwd), "r1");
  mkdirSync(join(dir, "asks"), { recursive: true });
  writeStatus(dir, { run: "r1", agent: "helper", state: "working", pid: process.pid });
  writeFileSync(join(dir, "job.json"), JSON.stringify({ helper: "helper", run: "r1", agent: "helper" }));
  expect([openAsk(dir), standing(dir)]).toEqual([undefined, "正在处理"]);
  writeFileSync(join(dir, "asks", "2.json"), JSON.stringify({ message: "With shipping?" }));
  expect([openAsk(dir), standing(dir)]).toEqual([{ n: 2, message: "With shipping?" }, "等待 cx 回答"]);
  expect(message(cwd, "r1", "Yes.")).toMatchObject({ ok: true });
  expect(JSON.parse(readFileSync(join(dir, "asks", "2.answer.json"), "utf8"))).toMatchObject({ text: "Yes." });
  expect([openAsk(dir), standing(dir)]).toEqual([undefined, "正在处理"]);
  expect(message(cwd, "nothing", "x")).toEqual({ ok: false, words: "No helper is named nothing, or it has had no work yet." });
});

it("hands on the runs that ended between two looks in the order they ended, whatever their names", () => {
  const root = rootOf(cwd);
  for (const [run, endedAt] of [["a-later", 200], ["b-sooner", 100]] as const) {
    mkdirSync(runDir(root, run), { recursive: true });
    writeStatus(runDir(root, run), { run, agent: "helper", owner: "acct_1", state: "done", endedAt });
  }
  const order: string[] = [];
  const watcher = watchRuns(() => root, () => "acct_1", (run) => { order.push(run); });
  watcher.look();
  watcher.stop();
  expect(order).toEqual(["b-sooner", "a-later"]);
});

/** Runs that ended, under a watch whose looks come as `seconds` says and which hears nothing of the folders; the status files it reads, and what it hands on. */
function resting(count: number) {
  const root = join(cwd, String(count)), read = fs.readFileSync, files: string[] = [], heard: string[] = [];
  for (let n = 0; n < count; n++) { mkdirSync(runDir(root, `run-${n}`), { recursive: true }); writeStatus(runDir(root, `run-${n}`), { run: `run-${n}`, agent: "helper", owner: "acct_1", state: "done", startedAt: 1, endedAt: 2 }); }
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const deaf = vi.spyOn(fs, "watch").mockReturnValue({ on: () => undefined, close: () => undefined } as never);
  fs.readFileSync = ((...given: Parameters<typeof read>) => { files.push(String(given[0])); return read(...given); }) as typeof read;
  syncBuiltinESMExports();
  undo.push(() => { watcher.stop(); vi.useRealTimers(); deaf.mockRestore(); fs.readFileSync = read; syncBuiltinESMExports(); });
  const watcher = watchRuns(() => root, () => "acct_1", (run, _dir, now, before) => { heard.push(`${run} ${before?.state} ${now.state} ${now.endedAt}`); });
  const seconds = (n: number): number => { files.length = 0; vi.advanceTimersByTime(n * 1_000); return files.length; };
  return { root, heard, seconds };
}

it("reads a run that ended once a minute, however many there are, and one that is woken as it goes on and ends", () => {
  for (const count of [6, 720]) {
    const { root, heard, seconds } = resting(count);
    expect([seconds(1), seconds(58), seconds(1), seconds(59), seconds(5)]).toEqual([count, 0, count, 0, count]);
    heard.length = 0;
    writeStatus(runDir(root, "run-3"), { state: "queued", endedAt: null });
    claim(root, HELPER, "run-3");
    seconds(1);
    writeStatus(runDir(root, "run-3"), { state: "working", startedAt: 3 });
    seconds(1);
    release(root, HELPER, "run-3");
    writeStatus(runDir(root, "run-3"), { state: "failed", endedAt: 4 });
    seconds(1);
    expect([heard, seconds(50)]).toEqual([["run-3 done queued undefined", "run-3 queued working undefined", "run-3 working failed 4"], 0]);
    undo.pop()!();
  }
});

it("hands on a run made and ended between two looks as one that was waiting, once, and one that ended before the first look as none", () => {
  const { root, heard, seconds } = resting(2);
  seconds(1);
  expect(heard).toEqual(["run-0 undefined done 2", "run-1 undefined done 2"]);
  heard.length = 0;
  mkdirSync(runDir(root, "run-new"), { recursive: true });
  writeStatus(runDir(root, "run-new"), { run: "run-new", agent: "helper", owner: "acct_1", state: "failed", startedAt: 3, firstAt: 3, endedAt: 4 });
  seconds(60);
  expect(heard).toEqual(["run-new queued failed 4"]);
});

it("starts a new run with words that come as a run lets go of its helper, its end not yet written", async () => {
  script([{ say: "first" }]);
  const run = started(start(asked())), dir = runDir(rootOf(cwd), run);
  await ended(run);
  writeStatus(dir, { state: "working", endedAt: null });
  const before = status(run);
  const next = message(cwd, run, "Now the UK.") as { run: string };
  expect(next.run).not.toBe(run);
  await ended(next.run);
  expect(status(run)).toEqual(before);
}, 30_000);

it("starts a new run with words that found the run at work, which ended before its helper was looked for", async () => {
  script([{ say: "first" }]);
  const run = started(start(asked())), dir = runDir(rootOf(cwd), run), file = join(dir, "status.json");
  await ended(run);
  const over = readFileSync(file, "utf8"), read = fs.readFileSync;
  writeStatus(dir, { state: "working", endedAt: null });
  // Its end is written right after its status was first read.
  let reads = 0;
  fs.readFileSync = ((...given: Parameters<typeof read>) => { const said = read(...given); if (given[0] === file && ++reads === 1) writeFileSync(file, over); return said; }) as typeof read;
  syncBuiltinESMExports();
  undo.push(() => { fs.readFileSync = read; syncBuiltinESMExports(); });
  const next = message(cwd, run, "Now the UK.") as { run: string };
  undo.pop()!();
  expect(reads).toBeGreaterThan(1);
  expect(next.run).not.toBe(run);
  await ended(next.run);
  expect(readFileSync(file, "utf8")).toBe(over);
}, 30_000);

it("hands on within a minute, once, the end of a run woken and ended between two looks", () => {
  const { root, heard, seconds } = resting(6);
  seconds(1);
  heard.length = 0;
  writeStatus(runDir(root, "run-3"), { state: "queued", endedAt: null });
  claim(root, HELPER, "run-3");
  writeStatus(runDir(root, "run-3"), { state: "working", startedAt: 3 });
  release(root, HELPER, "run-3");
  writeStatus(runDir(root, "run-3"), { state: "failed", endedAt: 4 });
  seconds(60);
  expect(heard).toEqual(["run-3 done failed 4"]);
  seconds(120);
  expect(heard).toHaveLength(1);
});
