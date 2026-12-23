import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { afterEach, expect, it } from "vitest";
import { Box, firstUser, ROOT, scriptedModel } from "./world.js";

const undo: (() => void | Promise<void>)[] = [];
afterEach(async () => { for (const one of undo.splice(0).reverse()) await one(); });

/** 0.21.0 as npm has it, a development dependency: its extensions, too, take a file of plain JavaScript that Node keeps. */
const OLD = realpathSync(dirname(createRequire(import.meta.url).resolve("cx-subagents-021/package.json")));
const GUARD = "---\nname: guard\ndescription: Checks the store.\n---\nCheck what you are asked.\n";
/** What the computer has beside the package: its own command that reads the plugins again, as after 「更新」, and a task that comes due. */
const OWN = `export default (pi) => {
  pi.registerCommand("again", { description: "", handler: async (_args, ctx) => { await ctx.reload(); } });
  pi.registerCommand("due", { description: "", handler: async (args) => { pi.events.emit("cx-schedule:due:v1", { version: 1, key: "k-" + args, prompt: "helper: guard\\nDUE-" + args, name: "Check" }); } });
}`;

it("runs its own code after an update while pi goes on: a task that comes due starts its helper", async () => {
  const model = await scriptedModel((body) => ({ role: firstUser(body).includes("DUE-") ? "helper" : "parent", answer: { parts: [{ text: "Checked." }] } }));
  undo.push(model.close);
  const place = realpathSync(mkdtempSync(join(tmpdir(), "cx-subagents-update-"))), own = join(place, "plugin");
  undo.push(() => { rmSync(place, { recursive: true, force: true }); });
  symlinkSync(join(ROOT, "node_modules"), join(place, "node_modules"));
  const install = (from: string): void => {
    rmSync(own, { recursive: true, force: true });
    mkdirSync(own);
    for (const part of ["package.json", "agents", "extensions", "skills", "prompts", "page"]) if (existsSync(join(from, part))) cpSync(join(from, part), join(own, part), { recursive: true });
  };
  install(OLD);
  const box = new Box(model.url, { own, extension: OWN, agents: { guard: GUARD } });
  undo.push(() => box.stop());
  const runs = join(box.home, "tenant", ".pi", "cx-helpers", "runs");
  const done = (): string[] => (existsSync(runs) ? readdirSync(runs) : []).filter((run) => { try { return (JSON.parse(readFileSync(join(runs, run, "status.json"), "utf8")) as { state: string }).state === "done"; } catch { return false; } });
  box.prompt("/due 1");
  await expect.poll(() => done().length, { timeout: 40_000 }).toBe(1);

  // cx answers the first helper's end, and pi reads no plugin again while it does.
  await box.until((frame) => frame["type"] === "agent_settled", 20_000);
  install(ROOT);
  box.send({ type: "prompt", message: "/again", id: "again" });
  await box.until((frame) => frame["id"] === "again", 20_000);
  box.prompt("/due 2");
  await expect.poll(() => done().length, { timeout: 40_000 }).toBe(2);
  // The helper's lasting conversation is this version's own: 0.21.0 makes none.
  expect(readdirSync(join(box.home, "tenant", ".pi", "cx-helpers", "helpers"))).toHaveLength(1);
}, 100_000);

it("names each file Node keeps by what it holds, so that a changed one is a new one to a pi that goes on", () => {
  const dir = join(ROOT, "extensions"), files = readdirSync(dir), kept = files.filter((file) => /\.(mjs|cjs|js)$/.test(file) && file !== "helper-runner.mjs");
  expect(kept).toHaveLength(1);
  for (const file of kept) {
    const hash = createHash("sha256").update(readFileSync(join(dir, file))).digest("hex").slice(0, 8);
    expect(file, `${file} has changed: rename it, and its name in helper-line.ts and helper-runner.mjs`).toMatch(new RegExp(`-${hash}\\.mjs$`));
  }
  // The runner is a process of its own and is read anew at each start: no extension takes it in.
  for (const file of files.filter((one) => one.endsWith(".ts"))) expect(readFileSync(join(dir, file), "utf8"), file).not.toMatch(/(from|import\()\s*"[^"]*helper-runner/);
});
