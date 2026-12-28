import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DefaultResourceLoader, SettingsManager } from "@earendil-works/pi-coding-agent";
import { afterEach, expect, it } from "vitest";
import { ROOT } from "./world.js";

const scratches: string[] = [];
afterEach(() => { for (const scratch of scratches.splice(0)) rmSync(scratch, { recursive: true, force: true }); });

/** What the pinned pi loads from this package alone, as a click installs it. */
async function loaded() {
  const home = mkdtempSync(join(tmpdir(), "cx-subagents-package-"));
  scratches.push(home);
  const agentDir = join(home, "agent");
  const cwd = join(home, "tenant");
  for (const directory of [agentDir, cwd]) mkdirSync(directory);
  writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ defaultProjectTrust: "always", packages: [ROOT] }));
  const loader = new DefaultResourceLoader({ cwd, agentDir, settingsManager: SettingsManager.create(cwd, agentDir) });
  await loader.reload();
  return { skills: loader.getSkills().skills, extensions: loader.getExtensions() };
}

it("lists its one skill and loads its two extensions: the helpers' cards on pi's tool calls and sessions, and cx's helpers", async () => {
  const { skills, extensions } = await loaded();
  expect(skills.map((one) => [one.name, one.filePath])).toEqual([["cx-subagents", join(ROOT, "skills", "cx-subagents", "SKILL.md")]]);
  expect(extensions.errors).toEqual([]);
  expect(extensions.extensions.map((one) => one.resolvedPath)).toEqual([join(ROOT, "extensions", "board-cards.ts"), join(ROOT, "extensions", "helpers.ts")]);
  expect(extensions.extensions.map((one) => [...one.handlers.keys()].sort())).toEqual([["agent_end", "context", "session_shutdown", "session_start", "tool_call"], ["agent_settled", "agent_start", "message_end", "model_select", "session_shutdown", "session_start"]]);
  expect([...extensions.extensions[1]!.tools.keys()].sort()).toEqual(["helper_message", "helper_pause", "helper_start", "helper_status", "helper_stop"]);
});

it("ships its extensions with the runner, its one helper, its page and the card module with its fill script, and cx-board for the Plugins page", () => {
  const packed = Object.values(JSON.parse(execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: ROOT, encoding: "utf8" })) as Record<string, { files: { path: string }[] }>);
  expect(packed).toHaveLength(1);
  expect(packed[0]!.files.map((file) => file.path).sort()).toEqual(["LICENSE", "README.md", "README.zh-CN.md", "agents/helper.md", "extensions/agents.ts", "extensions/board-cards.ts", "extensions/from-020.ts", "extensions/helper-files.ts", `extensions/${readdirSync(join(ROOT, "extensions")).find((file) => /^helper-line-.*mjs$/.test(file))}`, "extensions/helper-line.ts", "extensions/helper-ops.ts", "extensions/helper-runner.mjs", "extensions/helper-runs.ts", "extensions/helpers.ts", "extensions/in-helper.ts", "extensions/old-runs.ts", "extensions/one-job.ts", "extensions/own-folder.ts", "extensions/remove-helper.ts", "extensions/run-watch.ts", "extensions/runs.ts", "extensions/steps.ts", "extensions/take-in.ts", "package.json", "page/helper-card.js", "page/helpers.html", "prompts/listing-sweep.md", "prompts/review-report.md", "prompts/rival-batch.md", "scripts/fill-helper-card.mjs", "skills/cx-subagents/SKILL.md"]);
  const manifest = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { pi: unknown; "pi-subagents": unknown; dependencies?: unknown; peerDependencies?: unknown; devDependencies: Record<string, string>; comchatx: Record<string, unknown> };
  expect(manifest.pi).toEqual({ extensions: ["./extensions/board-cards.ts", "./extensions/helpers.ts"], prompts: ["./prompts"], skills: ["./skills"] });
  // Its one agent file is what a helper cx makes is, and no helper itself: it is not listed as a plugin's helpers are.
  expect(manifest["pi-subagents"]).toBeUndefined();
  expect(manifest.comchatx["builds"]).toEqual([
    // The board comes with it: the helpers' cards are drawn there.
    { on: "@comchatx/cx-board", need: "required", why: { en: "Puts helpers' cards on the board.", zh: "用于在看板上放帮手的卡片。" } },
    // 定时任务 is optional: with it, a helper's card draws the tasks it runs; without it, there are none to draw.
    { on: "@comchatx/cx-schedule", need: "optional" },
  ]);
  // A notice of a helper's is headed in the seller's inbox by these words (signed 2026-12-14).
  expect(manifest.comchatx["notices"]).toEqual({ "subagent-notify": { zh: "帮手的消息", en: "Message from a helper" } });
  expect(manifest.devDependencies["@earendil-works/pi-coding-agent"]).toBe("1.8.0");
  // The Plugins page lists a package's skills from this field alone: the skill is cx's, and the page lists none.
  expect(manifest.comchatx).not.toHaveProperty("skills");
  // A helper's steps are rpiv-todo's, which npm installs with the package, at the version tested.
  expect([manifest.dependencies, manifest.peerDependencies]).toEqual([{ "@juicesharp/rpiv-todo": "2.15.0" }, undefined]);
});

it("loads rpiv-todo's `todo` tool and the helper's folder in a helper alone: its helper names both files, which pi does not load for cx", async () => {
  const helper = readFileSync(join(ROOT, "agents", "helper.md"), "utf8");
  expect(/^subagentOnlyExtensions: (.*)$/m.exec(helper)?.[1]).toBe("../extensions/steps.ts, ../extensions/own-folder.ts");
  expect(readFileSync(join(ROOT, "extensions", "steps.ts"), "utf8")).toMatch(/^import rpivTodo from "@juicesharp\/rpiv-todo";$/m);
  const { extensions } = await loaded();
  expect(extensions.extensions.flatMap((one) => [...one.tools.keys()])).not.toContain("todo");
  // cx's own words pass as typed: only a helper's first prompt is told its folder.
  expect(extensions.extensions.filter((one) => one.handlers.has("input"))).toEqual([]);
});

it("a helper is told who reads its answer and by which road its question reaches the seller, as facts and with no word on when to ask", () => {
  const helper = readFileSync(join(ROOT, "agents", "helper.md"), "utf8");
  expect(helper).toContain("\n\nThe seller reads what you return too, and knows a file by its title, not its path. Its path, given once, is for cx, which opens it. What you want to know of the seller reaches them through cx.\n\n");
});

it("the comchatx field carries no description, which the Plugins page never draws: the card's Chinese line is about", () => {
  const field = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { comchatx: Record<string, unknown> }).comchatx;
  expect(field["description"]).toBeUndefined();
  expect(field["about"]).toMatch(/[一-鿿]/);
});

it("the card line is the signed words, in English and in Chinese", () => {
  const manifest = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { description: string; comchatx: Record<string, unknown> };
  expect(manifest.description).toBe("Lets cx hand off long jobs; follow them on the board.");
  expect(manifest.comchatx["about"]).toBe("让 cx 把费时的事交给帮手去做，在看板上看进度。");
});

it("the card's name is comchatx.name, the one signed on 2026-11-11", () => {
  const field = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { comchatx: { name?: unknown; nameZh?: unknown } }).comchatx;
  expect(field.name).toBe("cx Helpers");
  expect(field.nameZh).toBe("cx 帮手");
});

it("declares its own tab on the board, the folder helpers, 帮手 in Chinese and Helpers in English, drawn by its own page", () => {
  const field = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { comchatx: { board?: unknown } }).comchatx;
  // Its page calls the scheduler's `/cron` for the tasks a helper runs, and no other command.
  expect(field.board).toEqual({ tab: "helpers", page: "page/helpers.html", name: { zh: "帮手", en: "Helpers" }, commands: ["cron", "cx-background", "cx-subagents"] });
  // The address part of the tab, read from the manifest: lowercase letters, digits and hyphens alone, in no interface language.
  expect((field.board as { tab: string }).tab).toMatch(/^[a-z0-9-]+$/);
});

it("hands out its card as the part cx-subagents-helper-card, the module that defines it, for the page of a package that names this one", () => {
  const manifest = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { name: string; comchatx: Record<string, unknown> };
  expect(manifest.comchatx["parts"]).toEqual({ "cx-subagents-helper-card": "page/helper-card.js" });
  const prefix = `${manifest.name.split("/").at(-1)}-`;
  for (const name of Object.keys(manifest.comchatx["parts"] as object)) expect(name.startsWith(prefix)).toBe(true);
  expect(readFileSync(join(ROOT, "page", "helper-card.js"), "utf8")).toContain('const PART = "cx-subagents-helper-card";');
});

it("its skill states facts in English, 45 to 60 lines, names no pi-subagents tool and no event, and keeps the seller's instructions in the helper's file", () => {
  const skill = readFileSync(join(ROOT, "skills", "cx-subagents", "SKILL.md"), "utf8");
  const lines = skill.trimEnd().split("\n");
  expect(lines.length).toBeGreaterThanOrEqual(45);
  expect(lines.length).toBeLessThanOrEqual(60);
  expect(skill).not.toMatch(/`subagent`|\bsubagent_[a-z]+|subagent:|cx-schedule:|cx-subagents:run|\bmust\b|\bnever\b|\bonly\b/i);
  expect(skill).toContain("指令");
  expect(skill).toContain("helper: <name>");
});

it("draws its page with its own card module, taken in whole at the page's marked region after the row's", () => {
  const page = readFileSync(join(ROOT, "page", "helpers.html"), "utf8");
  const start = "/* helper-card.js: from here to its end mark, written by scripts/fill-helper-card.mjs */\n";
  const end = "\n/* helper-card.js: end */";
  expect(page.indexOf(start)).toBeGreaterThan(page.indexOf("/* task-row.js: end */"));
  expect(page.slice(page.indexOf(start) + start.length, page.indexOf(end))).toBe(readFileSync(join(ROOT, "page", "helper-card.js"), "utf8").trimEnd());
});

it("draws a task's row with 定时任务's own module, taken in whole at its page's marked region", () => {
  // 定时任务 ships the module (`page/task-row.js`); the dev pin is the version it is compared with.
  const module = join(ROOT, "node_modules", "@comchatx", "cx-schedule", "page", "task-row.js");
  const page = readFileSync(join(ROOT, "page", "helpers.html"), "utf8");
  const start = "/* task-row.js: from here to its end mark, written by scripts/fill-task-row.mjs */\n";
  const end = "\n/* task-row.js: end */";
  expect(page.indexOf(start)).toBeGreaterThan(0);
  expect(page.slice(page.indexOf(start) + start.length, page.indexOf(end))).toBe(readFileSync(module, "utf8").trimEnd());
});
