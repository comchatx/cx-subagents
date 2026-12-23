import { fork } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, expect, it } from "vitest";
import { alive, claim, clearStale, holder, make, put, readStatus, rootOf, runDir, writeStatus } from "../extensions/helper-line.js";
import { Box, firstUser, ROOT, scriptedModel } from "./world.js";

const undo: (() => void | Promise<void>)[] = [];
afterEach(async () => { for (const one of undo.splice(0).reverse()) await one(); });
const GUARD = "---\nname: guard\ndescription: Checks the store.\n---\nCheck what you are asked.\n";
const DUE = `export default (pi) => { pi.registerCommand("due", { description: "", handler: async (args) => { pi.events.emit("cx-schedule:due:v1", { version: 1, key: "k", prompt: "helper: guard\\nDUE-" + args, name: "Check" }); } }); }`;

/** A computer whose helper answers at once, but its first question only after a minute. */
async function world() {
  let asks = 0;
  const model = await scriptedModel((body) => { const helper = firstUser(body).includes("DUE-"); return { role: helper ? "helper" : "parent", answer: { parts: [{ text: "Checked." }], ...(helper && ++asks === 1 ? { holdMs: 60_000 } : {}) } }; });
  undo.push(model.close);
  const box = new Box(model.url, { extension: DUE, agents: { guard: GUARD } });
  undo.push(() => box.stop());
  const root = rootOf(join(box.home, "tenant"));
  const states = (): string[] => { try { return readdirSync(join(root, "runs")).sort().map((run) => String(readStatus(runDir(root, run))?.state)); } catch { return []; } };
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
