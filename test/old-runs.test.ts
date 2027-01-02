import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, expect, it } from "vitest";
import { helperDir, helperKey, readStatus, rootOf, runDir, runs, settle, writeStatus, writeWhole } from "../extensions/helper-line.js";
import { clearOld, toldMark } from "../extensions/old-runs.js";
import { removeHelper } from "../extensions/remove-helper.js";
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
  writeWhole(join(dir, "pieces", "1766000000000-a1b2c3.json"), JSON.stringify({ kind: "piece", text: run }));
  writeWhole(join(dir, "events.jsonl"), "{}\n");
  mkdirSync(join(dir, "asks"));
  for (const name of ["1.json", "1.answer.json", "1.told"]) writeFileSync(join(dir, "asks", name), "{}");
  mkdirSync(join(dir, "inbox"));
  writeFileSync(join(dir, `open-${endedAt}`), "");
  if (report) writeWhole(join(dir, "result.md"), `Report of ${run}\n`);
  writeStatus(dir, { run, agent, owner, state: "done", startedAt: endedAt - 60_000, endedAt, ...(report ? { result: "result.md" } : {}), ...change });
  if (told) writeFileSync(join(dir, toldMark(readStatus(dir)) ?? "told-0"), "");
}
const names = (run: string): string[] => { try { return readdirSync(runDir(root, run)).sort(); } catch { return []; } };
/** The runs whose record stands. */
const whole = (): string[] => runs(root).filter((run: string) => existsSync(join(runDir(root, run), "job.json")));
const LEFT = ["result.md", "status.json"], report = (run: string): string => readFileSync(join(runDir(root, run), "result.md"), "utf8");

it("clears old peer letters and delivered receipts, not pending or another person's", () => {
  ran("before", 32); ran("latest", 1);
  const dir = runDir(root, "before"), sent = join(root, "notices", "sent"), id = "20270102-132200-abcdef.json";
  mkdirSync(sent, { recursive: true }); mkdirSync(join(dir, "peers"));
  for (const file of ["ready", "waiting", "peers/56683c4e-5be6-4794-a4f6-b0a287f60fc1.json.ack", `pieces/end-${id}`]) writeFileSync(join(dir, file), "");
  for (const [file, owner] of [[join(sent, id), ME], [join(sent, `end-${id}`), "other"], [join(sent, "..", id), ME]] as const) {
    writeFileSync(file, JSON.stringify({ owner })); utimesSync(file, 1, 1);
  }
  clearOld(root, ME, NOW);
  expect(names("before")).toEqual(LEFT);
  expect(readdirSync(sent)).toEqual([`end-${id}`]); expect(existsSync(join(sent, "..", id))).toBe(true);
});

it("leaves of a run that ended 30 days ago its report and its status, untouched; what can go on is never cleared", () => {
  ran("done-29", 29); ran("done-30", 30); ran("failed-31", 31, { state: "failed" }, { report: false }); ran("stopped-31", 31, { state: "stopped" }, { report: false });
  // Paused, or cut by the computer's stop, which leaves no end of its own.
  ran("paused-400", 400, { state: "paused" }); ran("off-400", 400, { state: "off", endedAt: null });
  // The latest of a helper is what cx's next words go on from.
  ran("latest-400", 400, {}, { agent: "ads" }); ran("before-it", 401, {}, { agent: "ads" });
  const said = readFileSync(join(runDir(root, "done-30"), "status.json"), "utf8");
  clearOld(root, ME, NOW);
  expect(whole()).toEqual(["done-29", "latest-400", "off-400", "paused-400"]);
  expect([names("done-30"), report("done-30"), readFileSync(join(runDir(root, "done-30"), "status.json"), "utf8")]).toEqual([LEFT, "Report of done-30\n", said]);
  expect([names("failed-31"), names("stopped-31"), names("before-it")]).toEqual([["status.json"], ["status.json"], LEFT]);
  // A second time changes nothing, and neither a session's start nor a due task trips over what is left.
  const before = readdirSync(join(root, "runs"), { recursive: true });
  clearOld(root, ME, NOW); settle(root, ME);
  expect(readdirSync(join(root, "runs"), { recursive: true })).toEqual(before);
});

it("leaves alone what is at work or waits, another person's, and an end cx was not told of; one that ended with nothing to say goes", () => {
  ran("newest", 1);
  ran("working", 40, { state: "working", endedAt: null }); ran("queued", 40, { state: "queued", startedAt: null, endedAt: null });
  ran("theirs", 40, {}, { owner: "acct_2" }); ran("untold", 200, {}, { told: false });
  ran("quiet", 40, { silent: true }, { told: false, report: false });
  writeWhole(join(runDir(root, "quiet"), "pieces", "1766000000000-a1b2c3.json"), JSON.stringify({ kind: "piece", text: "due", key: "task" }));
  // Silent, but with work of cx's own among it, whose end cx has yet to hear.
  ran("asked", 40, { silent: true }, { told: false });
  clearOld(root, ME, NOW);
  expect(whole()).toEqual(["asked", "newest", "queued", "theirs", "untold", "working"]);
  expect(names("quiet")).toEqual(["status.json"]);
});

it("a silent end cx was not told of goes on proof alone: one piece at least, every one read, and each a task's", () => {
  ran("newest", 1);
  const keyed = JSON.stringify({ kind: "piece", text: "due", key: "task" }), one = "1766000000000-a1b2c3.json", other = "1766000000001-d4e5f6.json";
  const silent = (run: string, files: Record<string, string>): string => { ran(run, 200, { silent: true }, { told: false }); const dir = join(runDir(root, run), "pieces"); rmSync(join(dir, one)); for (const [name, text] of Object.entries(files)) writeWhole(join(dir, name), text); return dir; };
  silent("proven", { [one]: keyed, [other]: keyed }); silent("empty", {}); silent("broken", { [one]: keyed, [other]: "{" }); silent("asked", { [one]: keyed, [other]: JSON.stringify({ kind: "piece", text: "cx's" }) });
  rmSync(silent("none", {}), { recursive: true });
  const lent = join(cwd, "lent"); mkdirSync(lent); writeFileSync(join(lent, one), keyed);
  const linked = silent("linked", {}); rmSync(linked, { recursive: true }); symlinkSync(lent, linked);
  const shut = silent("shut", { [one]: keyed }), sealed = join(silent("sealed", { [one]: keyed, [other]: keyed }), other);
  chmodSync(shut, 0o000); chmodSync(sealed, 0o000);
  try { clearOld(root, ME, NOW); } finally { chmodSync(shut, 0o700); chmodSync(sealed, 0o600); }
  expect(whole()).toEqual(["asked", "broken", "empty", "linked", "newest", "none", "sealed", "shut"]);
  expect(names("proven")).toEqual(LEFT);
});

it("follows no link, neither a run's folder nor one within it", () => {
  ran("newest", 1); ran("old", 40);
  const away = join(cwd, "away"), file = "1766000000000-a1b2c3.json";
  mkdirSync(away); for (const name of [file, "1.json", "job.json"]) writeFileSync(join(away, name), "another's");
  for (const folder of ["pieces", "asks", "inbox"]) { rmSync(join(runDir(root, "old"), folder), { recursive: true }); symlinkSync(away, join(runDir(root, "old"), folder)); }
  // A whole run of another place, linked in among the runs: old, told and this person's.
  ran("elsewhere", 40); const real = join(cwd, "elsewhere"); renameSync(runDir(root, "elsewhere"), real); symlinkSync(real, runDir(root, "elsewhere"));
  const before = readdirSync(real, { recursive: true });
  clearOld(root, ME, NOW);
  expect(readdirSync(away).sort()).toEqual(["1.json", file, "job.json"].sort());
  expect(readdirSync(real, { recursive: true })).toEqual(before);
  expect(names("old")).toEqual(["asks", "inbox", "pieces", ...LEFT]);
});

it("a job that went on after a pause cx heard of stays until cx has heard of its next end", () => {
  ran("newest", 1); ran("again", 40, {}, { told: false });
  // The mark of the earlier pause.
  writeFileSync(join(runDir(root, "again"), `told-${NOW - 60 * DAY}`), "");
  clearOld(root, ME, NOW);
  expect(whole()).toEqual(["again", "newest"]);
  writeFileSync(join(runDir(root, "again"), toldMark(readStatus(runDir(root, "again")))!), "");
  clearOld(root, ME, NOW);
  expect([whole(), names("again")]).toEqual([["newest"], LEFT]);
});

it("keeps a run whole whose owner, start or end is not known; a computer that names no person writes an empty owner, which is known", () => {
  ran("newest", 1); ran("never", 200, { state: "stopped", startedAt: null, byUpdate: true }); ran("odd-start", 200, { startedAt: "x" }); ran("odd-end", 200, { endedAt: "x" }); ran("no-end", 200, { endedAt: null });
  ran("whose", 200, { owner: null }); ran("nobody", 200, {}, { owner: "" }); ran("nobody-new", 1, {}, { owner: "" }); ran("no-status", 200); rmSync(join(runDir(root, "no-status"), "status.json"));
  const before = readdirSync(join(root, "runs"), { recursive: true });
  clearOld(root, ME, NOW);
  expect(readdirSync(join(root, "runs"), { recursive: true })).toEqual(before);
  clearOld(root, "", NOW);
  expect(whole()).toEqual(["never", "newest", "no-end", "no-status", "nobody-new", "odd-end", "odd-start", "whose"]);
});

it("a folder that cannot be read, or a file that cannot be taken away, leaves the report where it is, and the next time goes on", () => {
  ran("newest", 1); ran("shut", 40); ran("held", 40);
  const shut = runDir(root, "shut"), pieces = join(runDir(root, "held"), "pieces");
  const before = names("shut");
  chmodSync(shut, 0o300); chmodSync(pieces, 0o500);
  try {
    clearOld(root, ME, NOW);
    chmodSync(shut, 0o700);
    expect([names("shut"), report("shut"), report("held")]).toEqual([before, "Report of shut\n", "Report of held\n"]);
    expect(names("held")).toEqual(expect.arrayContaining([...LEFT, "pieces"]));
  } finally { chmodSync(shut, 0o700); chmodSync(pieces, 0o700); }
  clearOld(root, ME, NOW);
  expect([names("shut"), names("held"), report("shut"), report("held")]).toEqual([LEFT, LEFT, "Report of shut\n", "Report of held\n"]);
});

it("stopped after any file, the next time ends it, though the marker of its end is gone already", () => {
  ran("newest", 1); ran("whole", 40);
  const files = readdirSync(runDir(root, "whole"), { recursive: true }).map(String).filter((name) => ![...LEFT, "asks", "inbox", "pieces", "job.json"].includes(name));
  // The job goes first, then the others one by one.
  files.forEach((_, n) => { ran(`cut-${n}`, 40); for (const name of ["job.json", ...files.slice(0, n + 1)]) rmSync(join(runDir(root, `cut-${n}`), name)); });
  clearOld(root, ME, NOW);
  expect(files.length).toBeGreaterThan(5);
  for (const n of files.keys()) expect([names(`cut-${n}`), report(`cut-${n}`)]).toEqual([LEFT, `Report of cut-${n}\n`]);
});

it("touches no file it does not know by its name, nor what a link leads to", () => {
  ran("newest", 1); ran("old", 40);
  const dir = runDir(root, "old"), away = join(cwd, "away");
  mkdirSync(away); writeFileSync(join(away, "1766000000000-a1b2c3.json"), "outside");
  writeFileSync(join(dir, "notes.md"), "the seller's"); writeFileSync(join(dir, "pieces", "list.json"), "kept"); mkdirSync(join(dir, "more")); writeFileSync(join(dir, "more", "job.json"), "kept"); symlinkSync(away, join(dir, "link"));
  clearOld(root, ME, NOW);
  expect(readdirSync(dir, { recursive: true }).map(String).sort()).toEqual(["link", "link/1766000000000-a1b2c3.json", "more", "more/job.json", "notes.md", "pieces", "pieces/list.json", ...LEFT]);
  expect(readFileSync(join(away, "1766000000000-a1b2c3.json"), "utf8")).toBe("outside");
});

it("a helper the seller removes takes what is left of its old runs along, and no other helper's", async () => {
  const none = { owner: "" };
  ran("mine-new", 1, {}, none); ran("mine-old", 40, {}, none); ran("other-new", 1, {}, { ...none, agent: "ads" }); ran("other-old", 40, {}, { ...none, agent: "ads" });
  clearOld(root, "", NOW);
  expect(names("mine-old")).toEqual(LEFT);
  expect(await removeHelper({ sendUserMessage: () => {} } as unknown as ExtensionAPI, { cwd } as unknown as ExtensionContext, "guard")).toBeUndefined();
  expect(runs(root)).toEqual(["other-new", "other-old"]);
  expect(existsSync(helperDir(root, helperKey("guard", "")))).toBe(false);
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
    await expect.poll(() => names("old"), { timeout: 30_000 }).toEqual(LEFT);
    expect(whole()).toContain("tomorrow");
    box.prompt("/due");
    await expect.poll(() => names("tomorrow"), { timeout: 30_000 }).toEqual(LEFT);
    // Their markers are gone: a new session still tells cx nothing of their ends.
    await box.kill(); box.start();
    box.prompt("Good morning");
    await expect.poll(() => model.asked.some((one) => one.last.includes("Good morning")), { timeout: 30_000 }).toBe(true);
    expect(JSON.stringify([model.asked, box.frames])).not.toMatch(/Report of (?:old|tomorrow)/);
  } finally { await box.stop(); await model.close(); }
}, 90_000);
