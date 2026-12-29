import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { alive, helperDir, helperKey, readStatus, rootOf, runDir } from "../extensions/helper-line.js";
import { message, pause, start, stop } from "../extensions/helper-ops.js";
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
/** The helper's own conversation, as pi keeps it. */
const session = (): string => { const folder = join(helperDir(rootOf(cwd), helperKey("helper", "acct_1")), "session"); try { return readdirSync(folder).map((name) => readFileSync(join(folder, name), "utf8")).join(""); } catch { return ""; } };
async function until(test: () => boolean, boundMs = 60_000): Promise<void> {
  const end = Date.now() + boundMs;
  while (!test()) {
    if (Date.now() > end) throw new Error(`not so within ${boundMs} ms: ${JSON.stringify(status())}`);
    await new Promise((done) => setTimeout(done, 25));
  }
}
const ended = () => until(() => status()["endedAt"] != null && !alive(status()["pid"]));

/** A job on a model that gives the answers in turn, the last one again after them; `bodies` holds each request it was sent. */
async function job(answers: readonly Answer[], settings: Record<string, unknown> = {}): Promise<readonly string[]> {
  const bodies: string[] = [];
  const model = await scriptedModel((body) => { bodies.push(JSON.stringify(body)); return { role: "helper", answer: answers[Math.min(bodies.length, answers.length) - 1]! }; });
  close = model.close;
  writeFileSync(join(cwd, "agent", "settings.json"), JSON.stringify({ defaultProvider: "google", defaultModel: "gemini-3.6-flash", defaultThinkingLevel: "low", transport: "sse", quietStartup: true, defaultProjectTrust: "always", cacheWarming: "off", extensions: ["-builtin:llama.cpp"], retry: { enabled: true, maxRetries: 3, baseDelayMs: 200 }, ...settings }));
  writeFileSync(join(cwd, "agent", "models.json"), JSON.stringify({ providers: { google: { baseUrl: model.url, apiKey: "cmx-placeholder-key" } } }));
  const done = start({ cwd, agent: "helper", task: "Check the titles.", owner: "acct_1", cli: CLI });
  if (!done.ok) throw new Error(done.words);
  run = done.run;
  return bodies;
}
const say = (words: string): Answer => ({ parts: [{ text: words }] });
const busy = (code: number): Answer => ({ parts: [], status: code });
const SLOW_RETRY = { retry: { enabled: true, maxRetries: 3, baseDelayMs: 4_000 } };

it.each([503, 429])("ends a job done where the model's service answered %i once and pi's next attempt went through", async (code) => {
  const bodies = await job([busy(code), say("Three titles are thin.")]);
  await ended();
  expect(status()).toMatchObject({ state: "done" });
  expect(status()).not.toHaveProperty("error");
  expect(result()).toBe("Three titles are thin.");
  expect(bodies).toHaveLength(2);
}, 90_000);

it("ends a job failed with pi's last error once pi gives up", async () => {
  const bodies = await job([busy(503), { ...busy(503), error: "the last failure" }], { retry: { enabled: true, maxRetries: 1, baseDelayMs: 200 } });
  await ended();
  expect(status()).toMatchObject({ state: "failed", error: expect.stringContaining("the last failure") });
  expect(bodies).toHaveLength(2);
}, 90_000);

it.each([
  ["fails", busy(503), "failed", undefined], ["ends with no words", say(""), "done", undefined], ["answers", say("The whole answer."), "done", "The whole answer."],
] as const)("keeps no words of an answer that broke off where pi's next attempt %s", async (_how, next, state, kept) => {
  await job([{ ...say("EARLY-HALF"), broken: true }, next], { retry: { enabled: true, maxRetries: 1, baseDelayMs: 200 } });
  await ended();
  expect(status()["state"]).toBe(state);
  expect(status()["result"] === undefined ? undefined : result()).toBe(kept);
}, 90_000);

it("names no result for a job that said nothing, where the one before it had one", async () => {
  await job([say("First answer."), say("")]);
  await ended();
  expect(status()["result"]).toBe("result.md");
  run = (message(cwd, run, "Go on.") as { run: string }).run;
  await ended();
  expect(status()).toMatchObject({ state: "done" });
  expect(status()).not.toHaveProperty("result");
}, 90_000);

it("hands the helper words that come while pi waits to try again, in its next attempt", async () => {
  const bodies = await job([busy(503), say("Both read.")], SLOW_RETRY);
  await until(() => session().includes('"stopReason":"error"'));
  const { startedAt } = status();
  expect(message(cwd, run, "MID-WORDS-7c").ok).toBe(true);
  await ended();
  // The same start went on: a job ended by the first answer would have started again for the words.
  expect(status()).toMatchObject({ startedAt });
  expect(status()).toMatchObject({ state: "done" });
  expect(status()).not.toHaveProperty("error");
  expect(bodies.at(-1)).toContain("MID-WORDS-7c");
}, 90_000);

it.each([["paused", pause], ["stopped", stop]] as const)("ends a job %s that is pressed while pi waits to try again, with no further attempt", async (state, press) => {
  const bodies = await job([busy(503), say("Not asked for.")], SLOW_RETRY);
  await until(() => session().includes('"stopReason":"error"'));
  press(cwd, run);
  await ended();
  expect(status()).toMatchObject({ state });
  expect(status()).not.toHaveProperty("error");
  expect(bodies).toHaveLength(1);
}, 90_000);

it("goes on through a compaction in the middle of a job, and hands the helper the words that come during it", async () => {
  const over: Answer = { parts: [], status: 400, error: "The input token count (1200000) exceeds the maximum number of tokens allowed (1048576)." };
  const bodies = await job([
    { parts: [{ functionCall: { name: "bash", args: { command: "seq 1 4000" } } }] }, over,
    { ...say("SUMMARY-3a"), holdMs: 3_000 }, say("Finished after it."),
  ], { compaction: { enabled: true, reserveTokens: 16_384, keepRecentTokens: 100 } });
  await until(() => bodies.length === 3);
  expect(message(cwd, run, "MID-WORDS-7c").ok).toBe(true);
  await ended();
  expect(status()).toMatchObject({ state: "done" });
  expect(status()).not.toHaveProperty("error");
  expect(result()).toBe("Finished after it.");
  expect(bodies.slice(3).join("\n")).toContain("SUMMARY-3a");
  expect(bodies.at(-1)).toContain("MID-WORDS-7c");
}, 90_000);
