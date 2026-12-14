import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { copyTasks, ensureHelper, faceOf, helperFaces, SCHEDULE_TAB, type TaskReader } from "../extensions/helper-files.js";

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
  // A name pi-subagents would not take gets no file.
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
