import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { ensureHelper, faceOf, factsOf, helperFaces, helpersIn, pluginOf, toStart } from "../extensions/helper-files.js";

const scratches: string[] = [];
afterEach(() => { for (const one of scratches.splice(0)) rmSync(one, { recursive: true, force: true }); });

function person() {
  const root = mkdtempSync(join(tmpdir(), "cx-subagents-helpers-"));
  scratches.push(root);
  const tab = join(root, "subagents");
  mkdirSync(tab, { recursive: true });
  return { root, tab };
}

it("reads a helper file's title as the 帮手 page shows it, in each language, and its face", () => {
  const file = (title: string | undefined, face = "4") => `---\nkind: "agent"\nagent: "buy-box"\n${title === undefined ? "" : `title: ${title}\n`}face: ${face}\n---\nKeep it short.\n`;
  expect(factsOf("buy-box", file('{"zh":"购物车守护","en":"Buy Box guard"}'))).toEqual({ title: { zh: "购物车守护", en: "Buy Box guard" }, face: 4 });
  expect(factsOf("buy-box", file('{"en":"Buy Box guard"}'))).toEqual({ title: { zh: "Buy Box guard", en: "Buy Box guard" }, face: 4 });
  expect(factsOf("buy-box", file('"Buy Box guard"'))).toEqual({ title: { zh: "Buy Box guard", en: "Buy Box guard" }, face: 4 });
  expect(factsOf("buy-box", file(undefined))).toEqual({ title: { zh: "buy-box", en: "buy-box" }, face: 4 });
  expect(factsOf("buy-box", file('"Buy Box guard"', "x"))).toBeUndefined();
  expect(factsOf("buy-box", "# not a helper's file\n")).toBeUndefined();
  const p = person();
  writeFileSync(join(p.tab, "agent-buy-box.md"), file('"Buy Box guard"'));
  writeFileSync(join(p.tab, "agent-delegate.md"), "no head\n");
  expect([...helpersIn(p.tab)]).toEqual([["buy-box", { title: { zh: "Buy Box guard", en: "Buy Box guard" }, face: 4 }]]);
});

it("finds the helper a seller added by its file's `press: \"start\"`, hands its words over with every line of them, and writes the file again without that line alone", () => {
  const p = person(), file = join(p.tab, "agent-helper-1.md");
  const head = '---\nkind: "agent"\nagent: "helper-1"\ntitle: "Rivals"\nface: 2\n';
  writeFileSync(file, `${head}press: "start"\n---\nOnly in Chinese.\n\npress: "start"\n---\nEvery day.\n`);
  writeFileSync(join(p.tab, "agent-resting.md"), `${head}---\npress: "start"\n`);
  const [one, ...more] = toStart(p.tab);
  expect([one!.agent, one!.words, more]).toEqual(["helper-1", 'Only in Chinese.\n\npress: "start"\n---\nEvery day.', []]);
  one!.letGo();
  expect(readFileSync(file, "utf8")).toBe(`${head}---\nOnly in Chinese.\n\npress: "start"\n---\nEvery day.\n`);
  expect(toStart(p.tab)).toEqual([]);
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
  expect(factsOf("buy-box", readFileSync(join(p.tab, "agent-buy-box.md"), "utf8"))).toEqual({ title, face: 2 });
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
