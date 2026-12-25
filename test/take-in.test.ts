import { existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { cardText, OLD_TAB, readCard, TAB, takeInOld, type Card } from "../extensions/board-cards.js";
import { nth, takeIn } from "../extensions/take-in.js";
import { Box, scriptedModel } from "./world.js";

const PERSON = "acct_9Fd1";
const fresh = (): string => realpathSync(mkdtempSync(join(tmpdir(), "cx-take-in-")));
const put = (path: string, text: string, at?: number): void => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
  if (at !== undefined) utimesSync(path, at / 1000, at / 1000);
};
const tree = (dir: string): string[] => {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => join(one.parentPath, one.name).slice(dir.length + 1)).sort();
};

it("names a file's second copy before its extension", () => {
  expect([nth("a.md", 2), nth("notes", 3), nth(".env", 2), nth("x.tar.gz", 2)]).toEqual(["a-2.md", "notes-3", ".env-2", "x.tar-2.gz"]);
});

it("takes an old folder in whole, each file under its name with its time and bytes, folders walked, and the old folder gone", () => {
  const root = fresh();
  const at = Date.UTC(2026, 10, 3, 9, 15);
  put(join(root, "old", "a.md"), "A", at);
  put(join(root, "old", "deep", "b.csv"), "B", at);
  expect(takeIn(join(root, "old"), join(root, "new"))).toEqual(new Map([[join(root, "old", "a.md"), join(root, "new", "a.md")], [join(root, "old", "deep", "b.csv"), join(root, "new", "deep", "b.csv")]]));
  expect([tree(join(root, "new")), existsSync(join(root, "old"))]).toEqual([["a.md", join("deep", "b.csv")], false]);
  expect([readFileSync(join(root, "new", "a.md"), "utf8"), statSync(join(root, "new", "deep", "b.csv")).mtimeMs]).toEqual(["A", at]);
});

it("finds nothing to do where there is no old folder, and makes nothing", () => {
  const root = fresh();
  expect(takeIn(join(root, "old"), join(root, "new")).size).toBe(0);
  expect(existsSync(join(root, "new"))).toBe(false);
});

it("writes over no file the new folder holds: other bytes come in as the next name, the same bytes drop the old copy", () => {
  const root = fresh();
  put(join(root, "new", "a.md"), "theirs");
  put(join(root, "new", "a-2.md"), "also theirs");
  put(join(root, "new", "same.md"), "S");
  put(join(root, "old", "a.md"), "mine");
  put(join(root, "old", "same.md"), "S");
  put(join(root, "old", "inbox.json"), "{\"order\":[1]}");
  put(join(root, "new", "inbox.json"), "{\"order\":[2]}");
  takeIn(join(root, "old"), join(root, "new"));
  const read = (name: string): string => readFileSync(join(root, "new", name), "utf8");
  expect(tree(join(root, "new"))).toEqual(["a-2.md", "a-3.md", "a.md", "inbox-2.json", "inbox.json", "same.md"]);
  expect([read("a.md"), read("a-2.md"), read("a-3.md"), read("same.md"), read("inbox.json"), read("inbox-2.json")]).toEqual(["theirs", "also theirs", "mine", "S", "{\"order\":[2]}", "{\"order\":[1]}"]);
  expect(existsSync(join(root, "old"))).toBe(false);
});

it("takes up a move stopped between the link and the unlink: the file stands once, in the new folder", () => {
  const root = fresh();
  put(join(root, "old", "a.md"), "A");
  put(join(root, "old", "b.md"), "B");
  mkdirSync(join(root, "new"));
  linkSync(join(root, "old", "a.md"), join(root, "new", "a.md"));
  takeIn(join(root, "old"), join(root, "new"));
  expect([tree(join(root, "new")), existsSync(join(root, "old"))]).toEqual([["a.md", "b.md"], false]);
});

it("takes in at the next call a file written under the old name after the move", () => {
  const root = fresh();
  put(join(root, "old", "a.md"), "A");
  takeIn(join(root, "old"), join(root, "new"));
  put(join(root, "old", "late.md"), "L");
  expect(takeIn(join(root, "old"), join(root, "new"))).toEqual(new Map([[join(root, "old", "late.md"), join(root, "new", "late.md")]]));
  expect(tree(join(root, "new"))).toEqual(["a.md", "late.md"]);
});

const card = (over: Partial<Card>): Card => ({ file: "20261103-091500-subagent-r1.md", name: "Rivals", face: 0, state: "done", at: Date.UTC(2026, 10, 3, 9, 15), run: "r1", task: "Compare rivals.", ...over });

it("takes in the person's old tab and old helpers' folders, names the cards' files in the new folder, and leaves another person's folders", () => {
  const tenant = fresh();
  const person = join(tenant, "board", PERSON);
  const work = `${OLD_TAB}/${PERSON}/20261103-091500`;
  put(join(person, OLD_TAB, "20261103-091500-subagent-r1.md"), cardText(card({ files: [`${work}/rivals.md`, "report.md"], reads: [`${work}/notes.md`, "https://a.example/1"] })));
  put(join(tenant, work, "rivals.md"), "R");
  put(join(tenant, work, "notes.md"), "N");
  put(join(tenant, OLD_TAB, "acct_other", "20261102-080000", "theirs.md"), "T");
  takeInOld(tenant, person);
  const moved = `${TAB}/${PERSON}/20261103-091500`;
  expect([tree(join(person, TAB)), existsSync(join(person, OLD_TAB))]).toEqual([["20261103-091500-subagent-r1.md"], false]);
  expect(tree(join(tenant, TAB))).toEqual([join(PERSON, "20261103-091500", "notes.md"), join(PERSON, "20261103-091500", "rivals.md")]);
  expect(tree(join(tenant, OLD_TAB))).toEqual([join("acct_other", "20261102-080000", "theirs.md")]);
  const read = readCard("20261103-091500-subagent-r1.md", readFileSync(join(person, TAB, "20261103-091500-subagent-r1.md"), "utf8"));
  expect(read).toMatchObject({ files: [`${moved}/rivals.md`, "report.md"], reads: [`${moved}/notes.md`, "https://a.example/1"], state: "done", name: "Rivals" });
});

it("names on a card the file a continued helper wrote again in the old folder as the move named it: the earlier and the later, each its own", () => {
  const tenant = fresh();
  const person = join(tenant, "board", PERSON);
  const start = `${PERSON}/20261103-091500`;
  // The first start on this version took report.md in; the helper, continued, wrote report.md again where its session names it.
  put(join(tenant, TAB, start, "report.md"), "v1");
  put(join(tenant, OLD_TAB, start, "report.md"), "v2");
  put(join(person, TAB, "20261103-091500-subagent-r1.md"), cardText(card({ files: [`${TAB}/${start}/report.md`, `${OLD_TAB}/${start}/report.md`] })));
  takeInOld(tenant, person);
  const read = readCard("20261103-091500-subagent-r1.md", readFileSync(join(person, TAB, "20261103-091500-subagent-r1.md"), "utf8"));
  expect(read?.files).toEqual([`${TAB}/${start}/report.md`, `${TAB}/${start}/report-2.md`]);
  expect(read?.files?.map((path) => readFileSync(join(tenant, path), "utf8"))).toEqual(["v1", "v2"]);
});

it("leaves a card that names no file of the old folder as it is", () => {
  const tenant = fresh();
  const person = join(tenant, "board", PERSON);
  const text = cardText(card({ files: ["report.md"] }));
  put(join(person, TAB, "20261103-091500-subagent-r1.md"), text, Date.UTC(2026, 10, 3, 10));
  takeInOld(tenant, person);
  expect(statSync(join(person, TAB, "20261103-091500-subagent-r1.md")).mtimeMs).toBe(Date.UTC(2026, 10, 3, 10));
});

const boxes: Box[] = [];
const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const box of boxes.splice(0)) await box.stop();
  for (const close of closers.splice(0)) await close();
});

/** The steward's reload, as its own extension calls it: a command whose handler calls `ctx.reload()`. */
const RELOAD = `export default function (pi) { pi.registerCommand("test-reload", { description: "reload", handler: async (_args, ctx) => { await ctx.reload(); } }); }\n`;

it("on pi, takes in a board of the old layout at the reload after an update: the cards stand in the tab and read as cards", async () => {
  const model = await scriptedModel(() => ({ role: "cx", answer: { parts: [{ text: "OK" }] } }));
  closers.push(model.close);
  const box = new Box(model.url, { extension: RELOAD });
  boxes.push(box);
  // pi answers a command only once its session has started, so the old layout is laid after the start and only the reload can take it in.
  box.send({ type: "get_state" });
  await box.until((frame) => frame["type"] === "response" && frame["command"] === "get_state", 30_000);
  const tenant = join(box.home, "tenant");
  const person = join(tenant, "board", PERSON);
  const work = `${OLD_TAB}/${PERSON}/20261103-091500`;
  put(join(person, OLD_TAB, "20261103-091500-subagent-r1.md"), cardText(card({ files: [`${work}/rivals.md`] })));
  put(join(person, OLD_TAB, "20261103-101500-subagent-r2.md"), cardText(card({ file: "20261103-101500-subagent-r2.md", run: "r2", name: "Titles", state: "failed" })));
  put(join(tenant, work, "rivals.md"), "R");
  box.send({ type: "prompt", message: "/test-reload" });
  const tab = join(person, TAB);
  const until = Date.now() + 30_000;
  const read = () => (existsSync(tab) ? readdirSync(tab) : []).filter((name) => !name.startsWith(".")).sort().map((name) => readCard(name, readFileSync(join(tab, name), "utf8")));
  // The cards' paths are written after the old folder is gone.
  while ((existsSync(join(person, OLD_TAB)) || read().some((one) => one?.files?.some((path) => path.startsWith(`${OLD_TAB}/`)))) && Date.now() < until) await new Promise((done) => setTimeout(done, 100));
  const cards = read();
  expect([existsSync(join(person, OLD_TAB)), existsSync(join(tenant, OLD_TAB)), readFileSync(join(tenant, TAB, PERSON, "20261103-091500", "rivals.md"), "utf8")]).toEqual([false, false, "R"]);
  expect(cards.map((one) => [one?.name, one?.state, one?.files])).toEqual([["Rivals", "done", [`${TAB}/${PERSON}/20261103-091500/rivals.md`]], ["Titles", "failed", undefined]]);
}, 60_000);
