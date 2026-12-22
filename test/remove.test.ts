import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { Box, ROOT, said, scriptedModel } from "./world.js";

const PERSON = "acct_7Qm2";
let box: Box | undefined;
let close: (() => Promise<void>) | undefined;
afterEach(async () => { await box?.stop(); await close?.(); box = undefined; close = undefined; });

/** A page's key for it is to come: here a command of the test's own calls it. */
const REMOVE = `import { removeHelper } from ${JSON.stringify(join(ROOT, "extensions", "remove-helper.ts"))};
export default function (pi) {
  pi.registerCommand("test-remove", { description: "Remove a helper", handler: async (args, ctx) => { ctx.ui.notify("REMOVED " + args.trim() + ": " + String(await removeHelper(pi, ctx, args.trim())), "info"); } });
}
`;

it("removes a helper's own tasks from the real scheduler, and leaves every task of the seller's own and of another helper", async () => {
  const tasks = [["Mine", "Check the price of B0A."], ["Of de-ads", "helper: de-ads\nRead the ads."], ["Of uk-ads", "helper: uk-ads\nRead the ads."], ["Of cx by name", "helper: cx\nRead the listings."], ["Named in words", "Ask helper: de-ads how it goes."]];
  let next = 0;
  const model = await scriptedModel(() => {
    const [name, prompt] = tasks[next++] ?? [];
    return { role: "parent", answer: name === undefined ? { parts: [{ text: "ALL-SET" }] } : { parts: [{ functionCall: { name: "scheduler_create", args: { name, prompt, type: "cron", schedule: "0 9 * * 1-5" } } }] } };
  });
  close = model.close;
  const one = box = new Box(model.url, { extension: REMOVE, packages: ["@amaster.ai/pi-task-scheduler", "@comchatx/cx-schedule"].map((name) => join(ROOT, "node_modules", name)) });
  const person = join(one.home, "tenant", "board", PERSON);
  mkdirSync(person, { recursive: true });
  one.prompt("Set my tasks.");
  await one.until(said("ALL-SET"), 60_000);
  const kept = (): string[] => {
    const file = (readdirSync(one.home, { recursive: true }) as string[]).find((name) => /(^|\/)tasks-[0-9a-f]{64}\.json$/.test(name))!;
    return (JSON.parse(readFileSync(join(one.home, file), "utf8")) as { name: string }[]).map((task) => task.name).sort();
  };
  const until = async (test: () => boolean): Promise<void> => { for (const end = Date.now() + 15_000; !test() && Date.now() < end;) await new Promise((done) => setTimeout(done, 50)); };
  const all = tasks.map(([name]) => name).sort();
  expect(kept()).toEqual(all);
  await until(() => { try { return readdirSync(join(person, "background-tasks")).length === tasks.length; } catch { return false; } });
  const remove = async (name: string): Promise<string> => {
    const told = one.until((frame) => frame["method"] === "notify" && String(frame["message"]).startsWith(`REMOVED ${name}:`), 30_000);
    one.prompt(`/test-remove ${name}`);
    return String((await told as { message?: unknown }).message);
  };
  expect(await remove("cx")).toContain("no helper has it");
  expect(await remove("de-ads")).toBe("REMOVED de-ads: undefined");
  const left = all.filter((name) => name !== "Of de-ads");
  await until(() => kept().length === left.length);
  expect(kept()).toEqual(left);
}, 120_000);
