import { fork } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, expect, it } from "vitest";
import { alive, claim, clearStale, holder, make, put, readStatus, rootOf, runDir, runs, settle, writeStatus } from "../extensions/helper-line.js";
import { Box, firstUser, ROOT, scriptedModel } from "./world.js";

const undo: (() => void | Promise<void>)[] = [];
afterEach(async () => { for (const one of undo.splice(0).reverse()) await one(); });
const GUARD = "---\nname: guard\ndescription: Checks the store.\n---\nCheck what you are asked.\n";
const DUE = `export default (pi) => { pi.registerCommand("due", { description: "", handler: async (args) => { pi.events.emit("cx-schedule:due:v1", { version: 1, key: "k", prompt: "helper: guard\\nDUE-" + args, name: "Check" }); } }); }`;

/** A computer whose helper answers its first question after `holdMs`, and the others at once. */
async function world(holdMs = 60_000) {
  let asks = 0;
  const model = await scriptedModel((body) => { const helper = firstUser(body).includes("DUE-"); return { role: helper ? "helper" : "parent", answer: { parts: [{ text: "Checked." }], ...(helper && ++asks === 1 ? { holdMs } : {}) } }; });
  undo.push(model.close);
  const box = new Box(model.url, { extension: DUE, agents: { guard: GUARD } });
  undo.push(() => box.stop());
  const root = rootOf(join(box.home, "tenant"));
  // In the order they were asked: two asked within one second have names that sort either way.
  const states = (): string[] => { try { return readdirSync(join(root, "runs")).map((run) => readStatus(runDir(root, run))).sort((a, b) => (a?.askedAt ?? 0) - (b?.askedAt ?? 0)).map((one) => String(one?.state)); } catch { return []; } };
  return { model, box, root, states, helperAsks: () => asks };
}

it("runs a due task at its next time after its helper's runner was killed at work, and tells cx of the cut", async () => {
  const { model, box, root, states, helperAsks } = await world();
  box.prompt("/due 1");
  await expect.poll(helperAsks, { timeout: 30_000 }).toBe(1);
  const pid = Number(readStatus(runDir(root, readdirSync(join(root, "runs"))[0]!))?.pid);
  process.kill(pid, "SIGKILL");
  await expect.poll(() => alive(pid), { timeout: 5_000 }).toBe(false);
  box.prompt("/due 2");
  await expect.poll(states, { timeout: 30_000 }).toEqual(["off", "done"]);
  await expect.poll(() => model.asked.filter((one) => one.role === "parent").map((one) => one.last).join("\n"), { timeout: 10_000 }).toContain("已中断");
  box.prompt("/due 3");
  await expect.poll(states, { timeout: 30_000 }).toEqual(["off", "done", "done"]);
}, 90_000);

it("passes a due task over while the run before it is at work", async () => {
  const { box, states, helperAsks } = await world();
  box.prompt("/due 1");
  await expect.poll(helperAsks, { timeout: 30_000 }).toBe(1);
  box.send({ type: "prompt", message: "/due 2", id: "second" });
  await box.until((frame) => frame["id"] === "second", 10_000);
  await new Promise((done) => setTimeout(done, 1_500));
  expect(states()).toEqual(["working"]);
}, 60_000);

it("leaves another person's work alone at pi's start and at a due time, and theirs goes on as theirs", async () => {
  const { box, root } = await world(0);
  await box.kill();
  const tenant = join(box.home, "tenant"), log = join(box.home, "log"), cli = join(box.home, "pi.mjs");
  mkdirSync(join(tenant, "board", "p1"), { recursive: true });
  writeFileSync(log, "");
  // A pi that says whose it is and what it is handed, and ends.
  writeFileSync(cli, `import { appendFileSync } from "node:fs"; process.stdin.once("data", (said) => { appendFileSync(${JSON.stringify(log)}, process.env.CX_PERSON + " " + String(said).match(/THEIR-\\d/)[0] + "\\n"); process.exit(0); });`);
  const theirs = (agent: string, status: Record<string, unknown>, ...pieces: string[]): string => {
    const run = make(root, { agent, helper: `${agent}@p2`, cwd: tenant, node: process.execPath, cli, args: [] }, "p2", (dir: string) => { pieces.forEach((text, at) => { put(dir, { kind: "piece", text, key: "k" }, at + 1); }); });
    writeStatus(runDir(root, run), status);
    return run;
  };
  const cutRun = theirs("guard", { state: "working", startedAt: 1, pid: 999_999 }, "THEIR-1", "THEIR-2"), waits = theirs("buyer", {}, "THEIR-3");
  claim(root, "guard@p2", cutRun);
  // At work, on a task whose key both have.
  const live = theirs("clerk", { state: "working", startedAt: 1, pid: process.pid }, "THEIR-4");
  claim(root, "clerk@p2", live);
  const all = (): unknown => runs(root).filter((run) => readStatus(runDir(root, run))?.owner === "p2").map((run) => [run, readStatus(runDir(root, run)), readdirSync(join(runDir(root, run), "inbox"))]);
  const before = all();
  box.start();
  box.prompt("/due 1");
  await expect.poll(() => runs(root).filter((run) => readStatus(runDir(root, run))?.owner === "p1").map((run) => readStatus(runDir(root, run))?.state), { timeout: 30_000 }).toEqual(["done"]);
  expect(all()).toEqual(before);
  expect([holder(root, "guard@p2"), holder(root, "clerk@p2"), readFileSync(log, "utf8")]).toEqual([cutRun, live, ""]);
  expect(JSON.stringify(box.frames)).not.toContain("THEIR-");

  const person = process.env["CX_PERSON"];
  process.env["CX_PERSON"] = "p2";
  undo.push(() => { if (person === undefined) delete process.env["CX_PERSON"]; else process.env["CX_PERSON"] = person; });
  settle(root, "p2");
  await expect.poll(() => readFileSync(log, "utf8").trim().split("\n").sort(), { timeout: 10_000 }).toEqual(["p2 THEIR-1", "p2 THEIR-2", "p2 THEIR-3"]);
  expect(readStatus(runDir(root, cutRun))?.state).toBe("off");
  expect(readStatus(runDir(root, waits))?.startedAt).toBeDefined();
  expect(readStatus(runDir(root, live))?.state).toBe("working");
}, 60_000);

it("lets the helper go before it writes a run's end", async () => {
  const place = realpathSync(mkdtempSync(join(tmpdir(), "cx-order-"))), log = join(place, "log"), hook = join(place, "hook.mjs");
  undo.push(() => { rmSync(place, { recursive: true, force: true }); });
  writeFileSync(log, "");
  // Each rename the runner makes, with what a status then says.
  writeFileSync(hook, `import fs from "node:fs"; import { syncBuiltinESMExports } from "node:module";
if (process.argv[1]?.endsWith("helper-runner.mjs")) { const real = fs.renameSync; fs.renameSync = (from, to) => { const said = String(to).endsWith("status.json") ? JSON.parse(fs.readFileSync(from, "utf8")).state : ""; real(from, to); fs.appendFileSync(${JSON.stringify(log)}, (String(to).includes(".gone.") ? "let go" : said) + "\\n"); }; syncBuiltinESMExports(); }`);
  const before = process.env["NODE_OPTIONS"];
  process.env["NODE_OPTIONS"] = `--import=${pathToFileURL(hook).href}`;
  undo.push(() => { if (before === undefined) delete process.env["NODE_OPTIONS"]; else process.env["NODE_OPTIONS"] = before; });
  const { start } = await import("../extensions/helper-ops.js");
  mkdirSync(join(place, ".pi"));
  // A pi that ends at once: its run has failed.
  const cli = join(place, "pi.mjs");
  writeFileSync(cli, "process.exit(1);");
  expect(start({ cwd: place, agent: "helper", task: "Check.", owner: "p1", cli, makes: true }).ok).toBe(true);
  await expect.poll(() => readFileSync(log, "utf8"), { timeout: 10_000 }).toContain("failed");
  const said = readFileSync(log, "utf8").split("\n").filter(Boolean);
  expect(said.indexOf("let go")).toBeGreaterThan(-1);
  expect(said.indexOf("let go")).toBeLessThan(said.indexOf("failed"));
}, 20_000);

it("keeps the claim of the run that comes next, whenever it comes, 12,000 times", async () => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "cx-claim-"))), root = rootOf(cwd), key = "guard@p1";
  undo.push(() => { rmSync(cwd, { recursive: true, force: true }); });
  const line = readdirSync(join(ROOT, "extensions")).find((name) => /^helper-line-.*\.mjs$/.test(name))!;
  const ending = fork(join(ROOT, "test", "fixtures", "ending-run.mjs"), [pathToFileURL(join(ROOT, "extensions", line)).href]);
  undo.push(() => { ending.kill(); });
  let lost = 0;
  const errors: string[] = [];
  const one = (): string => make(root, { agent: "guard", helper: key, cwd, args: [] }, "p1", (dir: string) => put(dir, { kind: "piece", text: "x" }));
  let old = one(), next = one();
  claim(root, key, old);
  for (let n = 0; n < 12_000; n++) {
    writeFileSync(join(root, "at-work", key, "pid"), String(ending.pid));
    writeStatus(runDir(root, old), { state: "working", pid: ending.pid });
    const said = new Promise<{ error?: string }>((done) => { ending.once("message", (message) => { done(message as { error?: string }); }); });
    ending.send({ root, key, run: old });
    for (;;) { clearStale(root, key); if (claim(root, key, next)) break; }
    try { writeFileSync(join(root, "at-work", key, "pid"), "1"); } catch { lost++; }
    const { error } = await said;
    if (error !== undefined) errors.push(error);
    if (holder(root, key) !== next) { lost++; claim(root, key, next); }
    [old, next] = [next, old];
  }
  expect({ lost, errors }).toEqual({ lost: 0, errors: [] });
}, 120_000);
