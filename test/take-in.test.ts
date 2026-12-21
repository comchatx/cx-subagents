import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { cardText, OLD_TAB, readCard, TAB, takeInOld, type Card } from "../extensions/board-cards.js";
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

it("reads a helper's card taken in from the old tab as it read there: the same bytes, time and card", () => {
  const tenant = fresh();
  const person = join(tenant, "board", PERSON);
  const text = cardText(card({ files: ["report.md"] }));
  put(join(person, OLD_TAB, "20261103-091500-subagent-r1.md"), text, Date.UTC(2026, 10, 3, 10));
  const before = readCard("20261103-091500-subagent-r1.md", text);
  takeInOld(tenant, person);
  const now = join(person, TAB, "20261103-091500-subagent-r1.md");
  expect([readFileSync(now, "utf8"), statSync(now).mtimeMs, readCard("20261103-091500-subagent-r1.md", readFileSync(now, "utf8"))]).toEqual([text, Date.UTC(2026, 10, 3, 10), before]);
  expect(before).toMatchObject({ name: "Rivals", state: "done", files: ["report.md"] });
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
  while (existsSync(join(person, OLD_TAB)) && Date.now() < until) await new Promise((done) => setTimeout(done, 100));
  const cards = readdirSync(tab).filter((name) => !name.startsWith(".")).sort().map((name) => readCard(name, readFileSync(join(tab, name), "utf8")));
  expect([existsSync(join(person, OLD_TAB)), existsSync(join(tenant, OLD_TAB)), readFileSync(join(tenant, TAB, PERSON, "20261103-091500", "rivals.md"), "utf8")]).toEqual([false, false, "R"]);
  expect(cards.map((one) => [one?.name, one?.state, one?.files])).toEqual([["Rivals", "done", [`${TAB}/${PERSON}/20261103-091500/rivals.md`]], ["Titles", "failed", undefined]]);
}, 60_000);
