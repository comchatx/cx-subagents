import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { copyTasks, ensureHelper, faceOf, factsOf, GENERAL_TITLE, helperFaces, helpersIn, pluginOf, SCHEDULE_TAB, type TaskReader } from "../extensions/helper-files.js";

const scratches: string[] = [];
afterEach(() => { for (const one of scratches.splice(0)) rmSync(one, { recursive: true, force: true }); });

function person() {
  const root = mkdtempSync(join(tmpdir(), "cx-subagents-helpers-"));
  scratches.push(root);
  const tab = join(root, "subagents");
  mkdirSync(join(root, SCHEDULE_TAB), { recursive: true });
  mkdirSync(tab, { recursive: true });
  return { root, tab, task: (id: string, body: string) => writeFileSync(join(root, SCHEDULE_TAB, `schedule-${id}.md`), body) };
}
/** As cx-schedule reads its own cards: the id and the runner a card names, none for another file. */
const read: TaskReader = (file, body) => {
  const id = /^id: "(.*)"$/m.exec(body)?.[1], runner = /^runner: "(.*)"$/m.exec(body)?.[1];
  return file.startsWith("schedule-") && id !== undefined && runner !== undefined ? { id, runner } : undefined;
};
const card = (id: string, runner: string, name = id) => `---\nkind: "task"\nid: "${id}"\nname: "${name}"\nrunner: "${runner}"\n---\n`;
const copies = (tab: string) => Object.fromEntries(readdirSync(tab).filter((one) => one.startsWith("task-")).sort().map((one) => [one, readFileSync(join(tab, one), "utf8")]));

it("reads a helper file's title as the 帮手 page shows it, in each language, and its face", () => {
  const file = (title: string | undefined, face = "4") => `---\nkind: "agent"\nagent: "buy-box"\n${title === undefined ? "" : `title: ${title}\n`}face: ${face}\n---\nKeep it short.\n`;
  expect(factsOf("buy-box", file('{"zh":"购物车守护","en":"Buy Box guard"}'), "helper")).toEqual({ title: { zh: "购物车守护", en: "Buy Box guard" }, face: 4 });
  expect(factsOf("buy-box", file('{"en":"Buy Box guard"}'), "helper")).toEqual({ title: { zh: "Buy Box guard", en: "Buy Box guard" }, face: 4 });
  expect(factsOf("buy-box", file('"Buy Box guard"'), "helper")).toEqual({ title: { zh: "Buy Box guard", en: "Buy Box guard" }, face: 4 });
  expect(factsOf("buy-box", file(undefined), "helper")).toEqual({ title: { zh: "buy-box", en: "buy-box" }, face: 4 });
  // The general helper, its file written with its own name as its title, is named as the page names it.
  expect(factsOf("helper", file('"helper"', "0"), "helper")).toEqual({ title: GENERAL_TITLE, face: 0 });
  expect(factsOf("buy-box", file('"Buy Box guard"', "x"), "helper")).toBeUndefined();
  expect(factsOf("buy-box", "# not a helper's file\n", "helper")).toBeUndefined();
  const p = person();
  writeFileSync(join(p.tab, "agent-buy-box.md"), file('"Buy Box guard"'));
  writeFileSync(join(p.tab, "agent-delegate.md"), "no head\n");
  writeFileSync(join(p.tab, "task-t1.md"), card("t1", "buy-box"));
  expect([...helpersIn(p.tab, "helper")]).toEqual([["buy-box", { title: { zh: "Buy Box guard", en: "Buy Box guard" }, face: 4 }]]);
  // The 帮手 page names the general helper with these same words.
  const page = readFileSync(join(import.meta.dirname, "..", "page", "helpers.html"), "utf8");
  expect([page.includes(`general: "${GENERAL_TITLE.zh}"`), page.includes(`general: "${GENERAL_TITLE.en}"`)]).toEqual([true, true]);
});

it("copies each task a helper runs, byte for byte, and leaves cx's own and any other file out", () => {
  const p = person();
  p.task("t1", card("t1", "buy-box"));
  p.task("t2", card("t2", "cx"));
  writeFileSync(join(p.root, SCHEDULE_TAB, "notes.md"), "# mine\n");
  copyTasks(p.root, p.tab, read);
  expect(copies(p.tab)).toEqual({ "task-t1.md": card("t1", "buy-box") });
});

it("follows the cards: a changed one is copied again, one gone or now cx's takes its copy away, and with no reader no copy stays", () => {
  const p = person();
  p.task("t1", card("t1", "buy-box"));
  p.task("t3", card("t3", "helper"));
  copyTasks(p.root, p.tab, read);
  p.task("t1", card("t1", "buy-box", "renamed"));
  p.task("t3", card("t3", "cx"));
  copyTasks(p.root, p.tab, read);
  expect(copies(p.tab)).toEqual({ "task-t1.md": card("t1", "buy-box", "renamed") });
  rmSync(join(p.root, SCHEDULE_TAB, "schedule-t1.md"));
  p.task("t4", card("t4", "helper"));
  copyTasks(p.root, p.tab, read);
  expect(Object.keys(copies(p.tab))).toEqual(["task-t4.md"]);
  // 定时任务 not installed: no reader, no copies.
  copyTasks(p.root, p.tab, undefined);
  expect(copies(p.tab)).toEqual({});
});

it("writes a helper's file once, keeping the one its package wrote, and reads the faces the files hold", () => {
  const p = person();
  expect(ensureHelper(p.tab, "helper", () => 3, Date.UTC(2026, 11, 14))).toBe(3);
  writeFileSync(join(p.tab, "agent-buy-box.md"), '---\nkind: "agent"\nagent: "buy-box"\ntitle: "Buy Box helper"\nface: 7\n---\nAsk me first.\n');
  expect(ensureHelper(p.tab, "buy-box", () => 9, Date.UTC(2026, 11, 14))).toBe(7);
  expect(readFileSync(join(p.tab, "agent-buy-box.md"), "utf8")).toContain("Ask me first.");
  expect([helperFaces(p.tab).sort(), faceOf('---\nkind: "agent"\nface: 2\n---\n'), faceOf("---\nface: 2\n---\n"), faceOf("no head")]).toEqual([[3, 7], 2, undefined, undefined]);
  // A name no agent file could carry gets no file.
  expect(ensureHelper(p.tab, "../x", () => 1, 0)).toBeUndefined();
});

it("never writes over a helper's file that stands, a face it cannot read left as it is, and reads a head saved with CRLF", () => {
  const p = person();
  const edited = '---\nkind: agent\nagent: "buy-box"\ntitle: "Buy Box 帮手"\n---\nAsk me first.\n';
  writeFileSync(join(p.tab, "agent-buy-box.md"), edited);
  expect(ensureHelper(p.tab, "buy-box", () => 5, Date.UTC(2026, 11, 14))).toBe(5);
  expect(readFileSync(join(p.tab, "agent-buy-box.md"), "utf8")).toBe(edited);
  writeFileSync(join(p.tab, "agent-crlf.md"), '---\r\nkind: "agent"\r\nagent: "crlf"\r\nface: 6\r\n---\r\nA rule.\r\n');
  expect(ensureHelper(p.tab, "crlf", () => 9, 0)).toBe(6);
});

it("writes the name a helper's package gives it into a new file, and into one it wrote with the bare name, never over a name the seller wrote", () => {
  const p = person();
  const title = { zh: "Buy Box 帮手", en: "Buy Box helper" };
  expect(ensureHelper(p.tab, "buy-box", () => 2, Date.UTC(2026, 11, 15), title)).toBe(2);
  expect(factsOf("buy-box", readFileSync(join(p.tab, "agent-buy-box.md"), "utf8"), "helper")).toEqual({ title, face: 2 });
  // A file this package wrote before the name was given: the bare name takes it; the face, the time and the 指令 under it stay.
  const bare = '---\nkind: "agent"\nagent: "guard"\ntitle: "guard"\nface: 5\nsince: "2026-12-01T00:00:00.000Z"\n---\nAsk me first.\n';
  writeFileSync(join(p.tab, "agent-guard.md"), bare);
  expect(ensureHelper(p.tab, "guard", () => 9, 0, title)).toBe(5);
  expect(readFileSync(join(p.tab, "agent-guard.md"), "utf8")).toBe(bare.replace('title: "guard"', `title: ${JSON.stringify(title)}`));
  // A name in both languages, or any other, is the seller's or another package's, and stands.
  for (const kept of ['{"zh":"我的守护","en":"My guard"}', '"Guard of mine"']) {
    const file = `---\nkind: "agent"\nagent: "mine"\ntitle: ${kept}\nface: 6\n---\n`;
    writeFileSync(join(p.tab, "agent-mine.md"), file);
    expect(ensureHelper(p.tab, "mine", () => 9, 0, title)).toBe(6);
    expect(readFileSync(join(p.tab, "agent-mine.md"), "utf8")).toBe(file);
  }
});

it("marks a helper's file with the plugin that brings it, in a new file and in one that stands, and changes nothing else", () => {
  const p = person(), title = { zh: "看护", en: "Guard" };
  ensureHelper(p.tab, "buy-box", () => 2, 0, title, "@comchatx/cx-featured-offer");
  expect(pluginOf(p.tab, "buy-box")).toBe("@comchatx/cx-featured-offer");
  const stood = `---\nkind: "agent"\nagent: "mine"\ntitle: "My own"\nface: 6\n---\nplugin: "not-a-mark"\n`;
  writeFileSync(join(p.tab, "agent-mine.md"), stood);
  expect(pluginOf(p.tab, "mine")).toBeUndefined();
  ensureHelper(p.tab, "mine", () => 9, 0, undefined, "a-plugin");
  expect(readFileSync(join(p.tab, "agent-mine.md"), "utf8")).toBe(stood.replace('agent: "mine"\n', 'agent: "mine"\nplugin: "a-plugin"\n'));
  ensureHelper(p.tab, "mine", () => 9, 0, title, "b-plugin");
  expect(pluginOf(p.tab, "mine")).toBe("b-plugin");
  ensureHelper(p.tab, "mine", () => 9, 0);
  expect(pluginOf(p.tab, "mine")).toBe("b-plugin");
});
