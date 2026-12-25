import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { CONTINUE_PAUSED, readCard, TAB, type ReadCard } from "../extensions/board-cards.js";
import { Box, firstUser, said, scriptedModel, type Answer } from "./world.js";

const PERSON = "acct_7Qm2";
const boxes: Box[] = [];
const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const box of boxes.splice(0)) await box.stop();
  for (const close of closers.splice(0)) await close();
});

type Body = Parameters<Parameters<typeof scriptedModel>[0]>[0];
const call = (args: Record<string, unknown>) => ({ functionCall: { name: "helper_start", args: { agent: "helper", ...args } } });
const text = (words: string) => ({ parts: [{ text: words }] });
const tool = (name: string, args: Record<string, unknown>): Answer => ({ parts: [{ functionCall: { name, args } }] });

async function boxWith(script: (body: Body, last: string) => { role: string; answer: Answer }) {
  const model = await scriptedModel(script);
  closers.push(model.close);
  const box = new Box(model.url);
  boxes.push(box);
  mkdirSync(join(box.home, "tenant", "board", PERSON), { recursive: true });
  return { box, model, tab: join(box.home, "tenant", "board", PERSON, TAB) };
}

const cards = (tab: string): ReadCard[] => {
  let names: string[];
  try { names = readdirSync(tab); } catch { return []; }
  return names.filter((name) => !name.startsWith(".")).sort().flatMap((name) => readCard(name, readFileSync(join(tab, name), "utf8")) ?? []);
};

async function eventually<T>(read: () => T, test: (value: T) => boolean, boundMs: number): Promise<T> {
  const until = Date.now() + boundMs;
  for (;;) {
    const value = read();
    if (test(value)) return value;
    if (Date.now() > until) throw new Error(`not so within ${boundMs} ms: ${JSON.stringify(value)}`);
    await new Promise((done) => setTimeout(done, 100));
  }
}

/** A press as the page writes it: the card read, one `press` line put at the end of its front matter, the whole file written again. */
const press = (tab: string, file: string, what: string): void => {
  const raw = readFileSync(join(tab, file), "utf8");
  writeFileSync(join(tab, file), raw.replace(/\n---\n/, `\npress: ${JSON.stringify(what)}\n---\n`));
};
const pressed = (tab: string, file: string): boolean => /^press: /m.test(readFileSync(join(tab, file), "utf8"));

it("pauses a helper at the card's press, lets it go on on the same card, its files kept, and ends it there", async () => {
  const read: string[] = [], helped: string[] = [];
  const { box, model, tab } = await boxWith((body, last) => {
    if (firstUser(body).includes("PAUSE-TASK")) {
      helped.push(JSON.stringify(body.contents));
      if (last.includes(CONTINUE_PAUSED)) return { role: "helper-again", answer: tool("bash", { command: "sleep 2; echo again" }) };
      if (last.startsWith("[write]")) return { role: "helper", answer: tool("bash", { command: "sleep 30; echo never" }) };
      if (last.startsWith("[bash]")) return { role: "helper", answer: text("HELPER-DONE") };
      return { role: "helper", answer: tool("write", { path: "notes.md", content: "B0A: thin title" }) };
    }
    read.push(JSON.stringify(body.contents));
    if (last.includes("ended:")) return { role: "parent", answer: text("PARENT-NOTED") };
    if (last.startsWith("[helper_start]")) return { role: "parent", answer: text("PARENT-HANDED") };
    return { role: "parent", answer: { parts: [call({ task: "PAUSE-TASK: check titles" })] } };
  });
  box.prompt("Check titles.");
  const [first] = await eventually(() => cards(tab), (list) => list[0]?.files?.length === 1, 60_000);
  // Pressed once the helper is in its long command, so the package's own write of the file list cannot take the press (a fact of DEVELOPING.md).
  await eventually(() => { try { return readFileSync(join(first!.dir!, "events.jsonl"), "utf8"); } catch { return ""; } }, (log) => /"tool_execution_start"[^\n]*"bash"/.test(log), 30_000);
  press(tab, first!.file, "pause");
  const paused = (await eventually(() => cards(tab), (list) => list[0]?.state === "paused", 20_000).catch((error: Error) => {
    // A pause not taken is told with what the run's folder said at that moment, read before the box stops and takes the folder.
    const read = (name: string): string => { try { return readFileSync(join(first!.dir!, name), "utf8"); } catch (missing) { return String(missing); } };
    throw new Error(`${error.message}\nstatus.json: ${read("status.json")}\nlast events:\n${read("events.jsonl").trimEnd().split("\n").slice(-12).join("\n")}`);
  }))[0]!;
  expect(paused).toMatchObject({ file: first!.file, run: first!.run, files: ["notes.md"] });
  expect(pressed(tab, first!.file)).toBe(false);
  press(tab, first!.file, "resume");
  // The same run goes on from its session, on the same card.
  const again = (await eventually(() => cards(tab), (list) => list[0]?.state === "working", 20_000))[0]!;
  expect(again).toMatchObject({ file: first!.file, run: first!.run, name: first!.name, face: 0, at: first!.at, files: ["notes.md"] });
  expect(again.ended).toBeUndefined();
  const [done, ...more] = await eventually(() => cards(tab), (list) => list[0]?.state === "done", 60_000);
  expect(more).toEqual([]);
  // Finished, the card's first file is what the run returned; paused, it had none.
  expect(done).toMatchObject({ file: first!.file, run: first!.run, files: [`.pi/cx-helpers/runs/${first!.run}/result.md`, "notes.md"] });
  expect(model.asked.some((one) => one.role === "helper-again")).toBe(true);
  // cx reads once that the seller let the helper go on, with the end that wakes it, and the helper is told once to go on.
  const last = (await eventually(() => read, (list) => list.at(-1)?.includes("HELPER-DONE") === true, 20_000)).at(-1)!;
  expect(last.split("The seller let helper go on, and it is 正在处理 again.")).toHaveLength(2);
  expect(read.slice(0, -1).filter((words) => words.includes("The seller let helper go on"))).toEqual([]);
  expect(helped.at(-1)!.split(CONTINUE_PAUSED)).toHaveLength(2);
}, 180_000);

it("stops a helper at the card's press, takes a remove press off a card at work, and removes the card once it has ended", async () => {
  const { box, tab } = await boxWith((body, last) => {
    if (firstUser(body).includes("STOP-TASK")) return { role: "helper", answer: tool("bash", { command: "sleep 30; echo never" }) };
    if (last.includes("ended:")) return { role: "parent", answer: text("PARENT-NOTED") };
    if (last.startsWith("[helper_start]")) return { role: "parent", answer: text("PARENT-HANDED") };
    return { role: "parent", answer: { parts: [call({ task: "STOP-TASK: check titles" })] } };
  });
  box.prompt("Check titles.");
  await box.until(said("PARENT-HANDED"), 60_000);
  const [card] = await eventually(() => cards(tab), (list) => list[0]?.state === "working", 10_000);
  press(tab, card!.file, "remove");
  await eventually(() => pressed(tab, card!.file), (still) => !still, 10_000);
  expect(cards(tab)[0]).toMatchObject({ file: card!.file, state: "working" });
  press(tab, card!.file, "stop");
  await eventually(() => cards(tab), (list) => list[0]?.state === "stopped", 20_000);
  press(tab, card!.file, "remove");
  await eventually(() => existsSync(join(tab, card!.file)), (stands) => !stands, 10_000);
  expect(cards(tab)).toEqual([]);
}, 180_000);

it("writes a job of its own, with its own title and clock, when cx sends a finished helper more words, and tells cx whose a helper's question is and which card a seller's message means", async () => {
  let resumed = false;
  let asked = false;
  const { box, model, tab } = await boxWith((body, last) => {
    if (firstUser(body).includes("MORE-TASK")) {
      if (last.includes("MORE-WORK")) return { role: "helper-more", answer: text("MORE-DONE") };
      if (last.startsWith("[bash]")) return { role: "helper", answer: text("FIRST-DONE") };
      if (!asked) { asked = true; return { role: "helper", answer: tool("contact_supervisor", { reason: "need_decision", message: "Which store?" }) }; }
      return { role: "helper", answer: tool("bash", { command: "sleep 1; echo ok" }) };
    }
    const request = /(\S+) asks you/.exec(last);
    if (request !== null) return { role: "parent-asked", answer: tool("helper_message", { agent: request[1], message: "The US store." }) };
    const ended = /(\S+) ended:/.exec(last);
    if (ended !== null && !resumed) {
      resumed = true;
      return { role: "parent", answer: tool("helper_message", { agent: ended[1], message: "MORE-WORK: the German store too" }) };
    }
    if (ended !== null) return { role: "parent", answer: text("PARENT-ALL-DONE") };
    if (last.startsWith("[helper_")) return { role: "parent", answer: text("PARENT-HANDED") };
    if (last.startsWith("**@")) return { role: "parent-told", answer: text("PARENT-TOLD") };
    return { role: "parent", answer: { parts: [call({ task: "MORE-TASK: compare rivals" })] } };
  });
  box.prompt("Compare rivals.");
  const [first] = await eventually(() => cards(tab), (list) => list[0]?.state === "done", 90_000);
  await box.until(said("PARENT-ALL-DONE"), 60_000);
  // The card follows the run by its own watch, up to a second after cx is told.
  const both = await eventually(() => cards(tab), (list) => list.length === 2 && list.every((one) => one.state === "done"), 10_000);
  const more = both.find((one) => one.run !== first!.run)!;
  expect(both.find((one) => one.run === first!.run)).toEqual(first);
  expect(more).toMatchObject({ agent: first!.agent, name: "MORE-WORK: the German store too", face: 0, state: "done" });
  expect(more.at!).toBeGreaterThanOrEqual(first!.ended!);
  expect(model.asked.some((one) => one.role === "helper-more")).toBe(true);
  expect(model.asked.find((one) => one.role === "parent-asked")!.last).toContain("helper asks you, and is 等待 cx 回答:\nWhich store?");
  // As the board sends a page's message: the words, then its own mark naming the tab and the card written on.
  box.prompt(`**@MORE-TASK: compare rivals** add Japan\n\n<board from="helpers" card="${first!.file}"></board>`);
  await box.until(said("PARENT-TOLD"), 60_000);
  expect(model.asked.find((one) => one.role === "parent-told")!.last).toContain(`(The card “MORE-TASK: compare rivals” on the seller's board is the helper helper.)`);
}, 240_000);
