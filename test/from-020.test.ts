import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, expect, it } from "vitest";
import { endOld } from "../extensions/from-020.js";
import { alive, items, readStatus, rootOf, runDir, runs, settle, writeStatus } from "../extensions/helper-line.js";
import { message, start } from "../extensions/helper-ops.js";
import { removeHelper } from "../extensions/remove-helper.js";
import { ROOT, scriptedModel, type Answer } from "./world.js";

// 0.21.0 itself, from npm: what stands on a computer before the update is what it wrote.
const OLD: string = "cx-subagents-021/extensions/helper-ops.ts";
const { message: oldMessage, pause: oldPause, start: oldStart, stop: oldStop } = await import(OLD) as Pick<typeof import("../extensions/helper-ops.js"), "message" | "pause" | "start" | "stop">;

const CLI = join(ROOT, "node_modules", "@earendil-works", "pi-coding-agent", "dist", "cli.js");
const KEYS = ["PI_CODING_AGENT_DIR", "PI_OFFLINE", "PI_TELEMETRY"] as const;
const kept = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
let cwd: string;
let bodies: string[];
let close: (() => Promise<void>) | undefined;
const root = (): string => rootOf(cwd);
const status = (run: string): Record<string, unknown> => ({ ...readStatus(runDir(root(), run)) });
const asked = (task: string) => ({ cwd, agent: "helper", task, owner: "acct_1", cli: CLI });
const begin = (task: string): string => { const done = oldStart(asked(task)); if (!done.ok) throw new Error(done.words); return done.run; };
const times = (words: string): number => bodies.at(-1)!.split(words).length - 1;
async function until(what: string, test: () => boolean): Promise<void> {
  for (const end = Date.now() + 40_000; !test(); await new Promise((done) => setTimeout(done, 25))) if (Date.now() > end) throw new Error(`not so: ${what} ${JSON.stringify(runs(root()).map(status))}`);
}
const ended = (run: string, state = "done"): Promise<void> => until(`${run} ${state}`, () => status(run)["state"] === state && !alive(status(run)["pid"]));
/** The update: a session of this version starts. */
const update = async (): Promise<void> => { endOld(root()); settle(root(), "acct_1"); await new Promise((done) => setTimeout(done, 1_500)); };

beforeEach(async () => {
  cwd = realpathSync(mkdtempSync(join(tmpdir(), "cx-helper-020-")));
  mkdirSync(join(cwd, "agent"), { recursive: true });
  mkdirSync(join(cwd, "board", "acct_1"), { recursive: true });
  mkdirSync(join(cwd, ".pi", "agents"), { recursive: true });
  writeFileSync(join(cwd, ".pi", "agents", "helper.md"), "---\nname: helper\ndescription: Does one part\ninheritSkills: false\n---\nDo the task.\n");
  Object.assign(process.env, { PI_CODING_AGENT_DIR: join(cwd, "agent"), PI_OFFLINE: "1", PI_TELEMETRY: "0" });
  bodies = [];
  const say = (words: string): Answer => ({ parts: [{ text: words }] });
  const served = await scriptedModel((body, last) => {
    bodies.push(JSON.stringify((body as { contents?: unknown }).contents));
    return { role: "helper", answer: last.includes("LONG") ? { parts: [{ functionCall: { name: "bash", args: { command: "sleep 3" } } }] } : say("DONE") };
  });
  close = served.close;
  writeFileSync(join(cwd, "agent", "settings.json"), JSON.stringify({ defaultProvider: "google", defaultModel: "gemini-3.6-flash", defaultThinkingLevel: "low", transport: "sse", quietStartup: true, defaultProjectTrust: "always", retry: { enabled: false } }));
  writeFileSync(join(cwd, "agent", "models.json"), JSON.stringify({ providers: { google: { baseUrl: served.url, apiKey: "cmx-placeholder-key" } } }));
});
afterEach(async () => {
  for (const run of runs(root())) { const pid = status(run)["pid"]; if (typeof pid === "number") try { process.kill(-pid, "SIGKILL"); } catch { /* gone */ } }
  await close?.();
  for (const key of KEYS) { if (kept[key] === undefined) delete process.env[key]; else process.env[key] = kept[key]; }
  rmSync(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

/** The line of a helper of 0.21.0's whose runner is gone before it starts the next: what waits stays waiting. */
const cutLine = async (run: string): Promise<void> => { process.kill(-(status(run)["pid"] as number), "SIGKILL"); await until("cut", () => !alive(status(run)["pid"])); };
const ok = (done: { readonly ok: boolean }): void => { expect(done.ok).toBe(true); };
/** A job at work, and what one that waits behind it goes through, `done` one that had ended before. */
const waiting = async (then: (run: string) => void): Promise<string> => { const first = begin("LONG-A"); await until("at work", () => bodies.length === 1); const run = begin("TASK-B"); then(run); await cutLine(first); return run; };
const requeued = async (then: (run: string) => void): Promise<string> => { const run = begin("TASK-B"); await ended(run); const first = begin("LONG-A"); await until("at work", () => bodies.length === 2); then(run); expect(status(run)["state"]).not.toBe("done"); await cutLine(first); return run; };

const rows: readonly (readonly [string, "ended" | "as it was", () => Promise<string>])[] = [
  ["waited", "ended", () => waiting(() => undefined)],
  ["waited and got more words", "ended", () => waiting((run) => ok(oldMessage(cwd, run, "MORE")))],
  ["was stopped as it waited", "as it was", () => waiting((run) => { oldStop(cwd, run); })],
  ["got more words as it waited, then was stopped", "as it was", () => waiting((run) => { ok(oldMessage(cwd, run, "MORE")); oldStop(cwd, run); })],
  ["was paused as it waited", "ended", () => waiting((run) => { oldPause(cwd, run); })],
  ["had ended", "as it was", async () => { const run = begin("TASK-B"); await ended(run); return run; }],
  ["had ended and waited to go on with new words", "ended", () => requeued((run) => ok(oldMessage(cwd, run, "MORE")))],
  ["had ended and waited to go on with the same words", "ended", () => requeued((run) => ok(oldMessage(cwd, run, "TASK-B")))],
  ["had ended, waited to go on, and was paused", "ended", () => requeued((run) => { ok(oldMessage(cwd, run, "MORE")); oldPause(cwd, run); })],
  ["had gone on once and was paused at work", "ended", async () => {
    const run = begin("TASK-B");
    await ended(run);
    ok(oldMessage(cwd, run, "LONG-MORE"));
    await until("at work", () => bodies.length === 2);
    await new Promise((next) => setTimeout(next, 300));
    oldPause(cwd, run);
    await ended(run, "paused");
    return run;
  }],
  ["was cut at work", "ended", async () => { const run = begin("LONG-A"); await until("at work", () => bodies.length === 1); await cutLine(run); return run; }],
];
it.each(rows)("runs nothing of a 0.21.0 job that %s: it is %s, and its helper takes new work", async (_what, end, left) => {
  const run = await left();
  const [there, before, asWas] = [runs(root()), bodies.length, status(run)];
  await update();
  expect([bodies.length, runs(root())]).toEqual([before, there]);
  expect(existsSync(join(runDir(root(), run), "inbox"))).toBe(false);
  if (end === "ended") expect(status(run)).toMatchObject({ state: "stopped", byUpdate: true }); else expect(status(run)).toEqual(asWas);
  // Words by its id are refused at once, a second start changes nothing, and its helper takes new work.
  const now = status(run);
  expect(message(cwd, run, "GO-ON").ok).toBe(false);
  await update();
  expect(status(run)).toEqual(now);
  const next = start(asked("NEW-C"));
  if (!next.ok) throw new Error(next.words);
  await ended(next.run);
  expect([times("NEW-C"), times("TASK-B"), times("MORE")]).toEqual([1, 0, 0]);
  rmSync(join(cwd, ".pi", "agents", "helper.md"));
  expect(await removeHelper({ sendUserMessage: () => undefined } as unknown as ExtensionAPI, { cwd, isProjectTrusted: () => true, sessionManager: { getSessionId: () => "s1" } } as unknown as ExtensionContext, "helper")).toBeUndefined();
  expect(runs(root())).toEqual([]);
}, 90_000);

it("starts a session over a run of no helper's, whatever it holds", () => {
  for (const [run, state, job] of [["a", "stopped", { run: "a", agent: "helper" }], ["b", "queued", { run: "b", agent: "helper" }], ["c", "done", undefined], ["d", undefined, {}]] as const) {
    const dir = runDir(root(), run);
    mkdirSync(join(dir, "inbox"), { recursive: true });
    if (job !== undefined) writeFileSync(join(dir, "job.json"), JSON.stringify(job));
    if (state !== undefined) writeStatus(dir, { run, agent: "helper", owner: "acct_1", state });
    writeFileSync(join(dir, "inbox", "1.json"), JSON.stringify({ kind: "message", text: "LEFT", at: 1 }));
  }
  settle(root(), "acct_1");
  expect(runs(root())).toEqual(["a", "b", "c", "d"]);
  expect(runs(root()).map((run) => items(join(runDir(root(), run), "inbox")).length)).toEqual([1, 1, 1, 1]);
});
