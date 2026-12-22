import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, expect, it } from "vitest";
import { takeIn020 } from "../extensions/from-020.mjs";
import { alive, readStatus, rootOf, runDir, runs, settle } from "../extensions/helper-line.mjs";
import { message, start, stop } from "../extensions/helper-ops.js";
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
const update = async (): Promise<void> => { takeIn020(root()); settle(root()); await new Promise((done) => setTimeout(done, 3_000)); };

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
const cutLine = (run: string): void => { process.kill(-(status(run)["pid"] as number), "SIGKILL"); };

it.each([["stopped", oldStop], ["paused", oldPause]] as const)("leaves a job that was %s while it waited in 0.21.0's line as it is: it never runs, holds nobody, and is no work of its helper's", async (state, press) => {
  const first = begin("LONG-A");
  await until("at work", () => bodies.length === 1);
  const waited = begin("LEFT-B");
  expect(press(cwd, waited)).toBe(true);
  await ended(first);
  const files = (): string[] => ["job.json", "status.json"].map((name) => readFileSync(join(runDir(root(), waited), name), "utf8"));
  const [before, asWas] = [bodies.length, files()];
  await update();
  expect([bodies.length, files()]).toEqual([before, asWas]);
  expect(runs(root())).toEqual([first, waited].sort());
  // Words by its id are refused at once, and its helper takes new work.
  expect(message(cwd, waited, "GO-ON")).toEqual({ ok: false, words: "No helper is named helper, or it has had no work yet." });
  const next = start(asked("NEW-C"));
  if (!next.ok) throw new Error(next.words);
  await ended(next.run);
  expect([times("NEW-C"), times("LEFT-B")]).toEqual([1, 0]);
  // A stop takes it where it was paused, and a removal takes it with its helper.
  expect(stop(cwd, waited)).toBe(state === "paused");
  expect(status(waited)["state"]).toBe("stopped");
  rmSync(join(cwd, ".pi", "agents", "helper.md"));
  expect(await removeHelper({ sendUserMessage: () => undefined } as unknown as ExtensionAPI, { cwd, isProjectTrusted: () => true, sessionManager: { getSessionId: () => "s1" } } as unknown as ExtensionContext, "helper")).toBeUndefined();
  expect(runs(root())).toEqual([]);
}, 90_000);

it("runs a job that waited in 0.21.0's line, once", async () => {
  const first = begin("LONG-A");
  await until("at work", () => bodies.length === 1);
  const waited = begin("WAITED-B");
  cutLine(first);
  await until("cut", () => !alive(status(first)["pid"]));
  await update();
  await ended(waited);
  expect(times("WAITED-B")).toBe(1);
}, 90_000);

it.each([["waited", "MORE"], ["was paused as it waited", "PAUSED-MORE"]])("gives a finished job the words it was sent on 0.21.0 where it %s to go on, once, and its task not again", async (_how, words) => {
  const done = begin("TASK-B");
  await ended(done);
  const first = begin("LONG-A");
  await until("at work", () => bodies.length === 2);
  expect(oldMessage(cwd, done, words).ok).toBe(true);
  expect(status(done)["state"]).toBe("queued");
  if (words === "PAUSED-MORE") oldPause(cwd, done);
  cutLine(first);
  await until("cut", () => !alive(status(first)["pid"]));
  await update();
  if (words === "PAUSED-MORE") message(cwd, done, "GO-ON");
  await ended(done);
  expect([times("TASK-B"), times(words)]).toEqual([1, 1]);
}, 90_000);

it("sends no task again to a job that went on once on 0.21.0 and was paused at work", async () => {
  const done = begin("TASK-B");
  await ended(done);
  expect(oldMessage(cwd, done, "LONG-MORE").ok).toBe(true);
  await until("at work", () => bodies.length === 2);
  await new Promise((next) => setTimeout(next, 300));
  oldPause(cwd, done);
  await ended(done, "paused");
  await update();
  message(cwd, done, "GO-ON");
  await ended(done);
  expect([times("TASK-B"), times("LONG-MORE"), times("GO-ON")]).toEqual([1, 1, 1]);
}, 90_000);
