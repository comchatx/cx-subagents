import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, expect, it } from "vitest";
import { helperDir, helperKey, readStatus, rootOf, runDir, runs, settle, writeStatus, writeWhole } from "../extensions/helper-line.js";
import { clearOld, leftOf, toldMark } from "../extensions/old-runs.js";
import { removeHelper } from "../extensions/remove-helper.js";
import { watchRuns } from "../extensions/run-watch.js";
import { Box, scriptedModel } from "./world.js";

const NOW = Date.UTC(2027, 0, 20), DAY = 86_400_000, ME = "acct_1";
let cwd: string, root: string;
beforeEach(() => { cwd = mkdtempSync(join(tmpdir(), "cx-old-runs-")); root = rootOf(cwd); });
afterEach(() => { rmSync(cwd, { recursive: true, force: true }); });

/** A run as its runner leaves it, that ended so many days ago. */
function ran(run: string, days: number, change: Record<string, unknown> = {}, { told = true, report = true, agent = "guard", owner = ME } = {}): void {
  const dir = runDir(root, run), endedAt = NOW - days * DAY;
  mkdirSync(join(dir, "pieces"), { recursive: true });
  writeWhole(join(dir, "job.json"), JSON.stringify({ run, agent, helper: helperKey(agent, owner), task: run }));
  writeWhole(join(dir, "pieces", "1.json"), JSON.stringify({ kind: "piece", text: run }));
  writeWhole(join(dir, "events.jsonl"), "{}\n");
  if (report) writeWhole(join(dir, "result.md"), `Report of ${run}\n`);
  writeStatus(dir, { run, agent, owner, state: "done", startedAt: endedAt - 60_000, endedAt, ...(report ? { result: "result.md" } : {}), ...change });
  if (told) writeFileSync(join(dir, toldMark(readStatus(dir)) ?? "told-0"), "");
}
const names = (run: string): string[] => { try { return readdirSync(runDir(root, run)).sort(); } catch { return []; } };
const whole = (): string[] => runs(root).filter((run: string) => existsSync(join(runDir(root, run), "status.json")));

it("leaves of a run that ended 30 days ago its report alone, and nothing of one with no report; what can go on is kept 90 days", () => {
  ran("done-29", 29); ran("done-30", 30); ran("failed-31", 31, { state: "failed" }, { report: false }); ran("stopped-31", 31, { state: "stopped" }, { report: false });
  ran("paused-89", 89, { state: "paused" }); ran("paused-90", 90, { state: "paused" });
  // Cut by the computer's stop: it has no end of its own.
  ran("off-89", 89, { state: "off", endedAt: null }); ran("off-91", 91, { state: "off", endedAt: null });
  // The latest of a helper is what cx's next words go on from.
  ran("latest-89", 89, {}, { agent: "ads" }); ran("before-it", 90, {}, { agent: "ads" }); ran("latest-91", 91, {}, { agent: "stock" });
  clearOld(root, ME, NOW);
  expect(whole()).toEqual(["done-29", "latest-89", "off-89", "paused-89"]);
  expect([names("done-30"), readFileSync(join(runDir(root, "done-30"), "result.md"), "utf8")]).toEqual([["result.md"], "Report of done-30\n"]);
  expect([names("failed-31"), names("stopped-31"), names("before-it"), names("latest-91")]).toEqual([[], [], ["result.md"], ["result.md"]]);
  // A second time changes nothing, and neither a session's start nor a due task trips over a report left alone.
  const before = readdirSync(join(root, "runs"), { recursive: true });
  clearOld(root, ME, NOW); settle(root, ME);
  expect(readdirSync(join(root, "runs"), { recursive: true })).toEqual(before);
});

it("leaves alone what is at work or waits, another person's, and an end cx was not told of; one that ended with nothing to say goes", () => {
  ran("newest", 1);
  ran("working", 40, { state: "working", endedAt: null }); ran("queued", 40, { state: "queued", startedAt: null, endedAt: null });
  ran("theirs", 40, {}, { owner: "acct_2" }); ran("untold", 200, {}, { told: false });
  ran("quiet", 40, { silent: true }, { told: false, report: false });
  writeWhole(join(runDir(root, "quiet"), "pieces", "1.json"), JSON.stringify({ kind: "piece", text: "due", key: "task" }));
  // Silent, but with work of cx's own among it, whose end cx has yet to hear.
  ran("asked", 40, { silent: true }, { told: false });
  clearOld(root, ME, NOW);
  expect(whole()).toEqual(["asked", "newest", "queued", "theirs", "untold", "working"]);
  expect(names("quiet")).toEqual([]);
});

it("a job that went on after a pause cx heard of stays until cx has heard of its next end", () => {
  ran("newest", 1); ran("again", 40, {}, { told: false }); ran("cut-again", 100, { state: "off", endedAt: null }, { told: false });
  // Marks of an earlier pause, and of an earlier cut.
  writeFileSync(join(runDir(root, "again"), `told-${NOW - 60 * DAY}`), ""); writeFileSync(join(runDir(root, "cut-again"), "told-off-1"), "");
  clearOld(root, ME, NOW);
  expect(whole()).toEqual(["again", "cut-again", "newest"]);
  for (const run of ["again", "cut-again"]) writeFileSync(join(runDir(root, run), toldMark(readStatus(runDir(root, run)))!), "");
  clearOld(root, ME, NOW);
  expect(whole()).toEqual(["newest"]);
});

it("keeps a job that never began, and one whose times cannot be read", () => {
  ran("newest", 1); ran("never", 200, { state: "stopped", startedAt: null, byUpdate: true }); ran("odd-start", 200, { startedAt: "x" }); ran("odd-end", 200, { endedAt: "x" }); ran("no-end", 200, { endedAt: null });
  clearOld(root, ME, NOW);
  expect(whole()).toEqual(["never", "newest", "no-end", "odd-end", "odd-start"]);
});

it("ends what a stop of the computer left half done, before the report was put back or after, of this person alone", () => {
  ran("newest", 1); ran("before", 40); ran("after", 40); ran("theirs", 40, {}, { owner: "acct_2" }); ran("whose", 40);
  const gone = (run: string): string => join(root, "runs", `.gone-${run}`);
  for (const run of ["before", "after", "theirs", "whose"]) renameSync(runDir(root, run), gone(run));
  mkdirSync(runDir(root, "after")); renameSync(join(gone("after"), "result.md"), join(runDir(root, "after"), "result.md"));
  rmSync(join(gone("whose"), "status.json"));
  const kept = [readdirSync(gone("theirs")), readdirSync(gone("whose"))];
  clearOld(root, ME, NOW);
  expect([names("before"), names("after"), readFileSync(join(runDir(root, "before"), "result.md"), "utf8")]).toEqual([["result.md"], ["result.md"], "Report of before\n"]);
  expect(readdirSync(join(root, "runs")).sort()).toEqual([".gone-theirs", ".gone-whose", "after", "before", "newest"]);
  expect([readdirSync(gone("theirs")), readdirSync(gone("whose"))]).toEqual(kept);
});

it("the list of reports left names no run that holds more than its report, and nothing outside the runs", () => {
  ran("live", 0, { state: "working", endedAt: null }, { agent: "ads" }); ran("old", 40); ran("newest", 1);
  clearOld(root, ME, NOW);
  const list = join(helperDir(root, helperKey("guard", ME)), "reports");
  writeFileSync(list, `${readFileSync(list, "utf8")}live\n../helpers\n.\ngone-long-ago\n`);
  expect(leftOf(root, helperKey("guard", ME))).toEqual(["old"]);
});

it("a helper the seller removes takes the reports left of its old runs along, and no other helper's", async () => {
  ran("mine-new", 1); ran("mine-old", 40); ran("other-new", 1, {}, { agent: "ads" }); ran("other-old", 40, {}, { agent: "ads" });
  const owner = "";
  for (const run of runs(root)) writeStatus(runDir(root, run), { owner: null });
  for (const run of runs(root)) { const job = join(runDir(root, run), "job.json"); writeWhole(job, readFileSync(job, "utf8").replace(`@${ME}`, `@${owner}`)); }
  clearOld(root, owner, NOW);
  expect(leftOf(root, helperKey("guard", owner))).toEqual(["mine-old"]);
  expect(await removeHelper({ sendUserMessage: () => {} } as unknown as ExtensionAPI, { cwd } as unknown as ExtensionContext, "guard")).toBeUndefined();
  expect(runs(root)).toEqual(["other-new", "other-old"]);
  expect(existsSync(helperDir(root, helperKey("guard", owner)))).toBe(false);
});

it("a report left alone tells nobody of an end", () => {
  ran("newest", 1); ran("old", 40);
  clearOld(root, ME, NOW);
  const heard: string[] = [], watcher = watchRuns(() => root, () => ME, (run) => { heard.push(run); });
  watcher.look(); watcher.look(); watcher.stop();
  expect(heard).toEqual(["newest"]);
});

it("clears at a session's start, and at a due time once a day has passed since: a computer kept on for a guard has no new session", async () => {
  const model = await scriptedModel(() => ({ role: "helper", answer: { parts: [{ text: "Checked." }] } }));
  const box = new Box(model.url, { extension: `export default (pi) => { pi.registerCommand("due", { description: "", handler: async () => { const now = Date.now; Date.now = () => now() + 2 * ${DAY}; pi.events.emit("cx-schedule:due:v1", { version: 1, key: "k", prompt: "helper: guard\\nCheck.", name: "Check" }); Date.now = now; } }); }`, agents: { guard: "---\nname: guard\ndescription: Checks the store.\n---\nCheck.\n" } });
  try {
    await box.kill();
    root = rootOf(join(box.home, "tenant"));
    mkdirSync(join(box.home, "tenant", "board", "p1"), { recursive: true });
    const ago = (days: number): Record<string, unknown> => ({ startedAt: Date.now() - days * DAY, endedAt: Date.now() - days * DAY });
    ran("newest", 0, ago(0.5), { owner: "p1" }); ran("old", 0, ago(31), { owner: "p1" }); ran("tomorrow", 0, ago(29), { owner: "p1" });
    box.start();
    await expect.poll(() => names("old"), { timeout: 30_000 }).toEqual(["result.md"]);
    expect(whole()).toContain("tomorrow");
    box.prompt("/due");
    await expect.poll(() => names("tomorrow"), { timeout: 30_000 }).toEqual(["result.md"]);
  } finally { await box.stop(); await model.close(); }
}, 90_000);
