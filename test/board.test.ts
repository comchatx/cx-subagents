import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { readCard, TAB, type ReadCard } from "../extensions/board-cards.js";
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
/** A helper of the seller's own beside the package's. */
const LISTER = { lister: "---\nname: lister\ndescription: Lists one part\n---\nDo the task.\n" };

/** A box with the person's board made, as the computer makes it, and the model the test scripts. */
async function boxWith(script: (body: Body, last: string) => { role: string; answer: Answer }, options: ConstructorParameters<typeof Box>[1] = {}) {
  const model = await scriptedModel(script);
  closers.push(model.close);
  const box = new Box(model.url, options);
  boxes.push(box);
  mkdirSync(join(box.home, "tenant", "board", PERSON), { recursive: true });
  return { box, model, tab: join(box.home, "tenant", "board", PERSON, TAB) };
}

/** The cards in the package's tab, each read as its page reads it. */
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

const TASK = "CARD-TASK-41: look through the US store's listings for thin titles\nStart with B0A, then B0B and B0C.\nSay which could improve.";

it("puts a helper in its tab at work when it starts, the task's first line its name, and rewrites the same card done when it ends, its result first among its files", async () => {
  const { box, tab } = await boxWith((body, last) => {
    if (firstUser(body).includes("CARD-TASK-41")) {
      if (last.startsWith("[bash]")) return { role: "helper", answer: { parts: [{ text: "CHILD-RESULT: B0A and B0C have thin titles; B0B is fine." }] } };
      return { role: "helper", answer: { parts: [{ functionCall: { name: "bash", args: { command: "sleep 4; echo checked" } } }] } };
    }
    if (last.includes("ended: 已完成")) return { role: "parent", answer: { parts: [{ text: "PARENT-RELAY" }] } };
    if (last.startsWith("[helper_start]")) return { role: "parent", answer: { parts: [{ text: "PARENT-HANDED" }] } };
    return { role: "parent", answer: { parts: [call({ task: TASK })] } };
  });
  const before = Date.now();
  box.prompt("Look through our listings.");
  await box.until(said("PARENT-HANDED"), 60_000);
  const [started] = await eventually(() => cards(tab), (list) => list.length === 1, 10_000);
  expect(started!.file).toMatch(/^\d{8}-\d{6}-helper-subagent-[A-Za-z0-9_-]+\.md$/);
  expect(started).toMatchObject({ name: "CARD-TASK-41: look through the US store's listings for thin titles", face: 0, state: "working", task: TASK });
  expect(started!.at).toBeGreaterThanOrEqual(before - 1000);
  expect(started!.dir).toBe(join(box.home, "tenant", ".pi", "cx-helpers", "runs", started!.run));
  await box.until(said("PARENT-RELAY"), 90_000);
  const [ended, ...more] = await eventually(() => cards(tab), (list) => list[0]?.state === "done", 10_000);
  expect(more).toEqual([]);
  expect(ended).toMatchObject({ file: started!.file, name: started!.name, face: 0, at: started!.at, task: TASK });
  expect(ended!.took).toBeGreaterThanOrEqual(4);
  expect(ended!.ended).toBeGreaterThan(ended!.at);
  expect(ended!.files![0]).toBe(`.pi/cx-helpers/runs/${started!.run}/result.md`);
  expect(readFileSync(join(box.home, "tenant", ended!.files![0]!), "utf8")).toContain("CHILD-RESULT");
  expect(readdirSync(join(tab, ".."))).toEqual([TAB]);
}, 180_000);

it("writes one card a run: two helpers, two files, two faces, each ended on its own", async () => {
  const { box, tab } = await boxWith((body, last) => {
    for (const name of ["RUN-ONE", "RUN-TWO"]) {
      if (firstUser(body).includes(name)) {
        if (last.startsWith("[bash]")) return { role: "helper", answer: { parts: [{ text: `${name}-RESULT` }] } };
        return { role: "helper", answer: { parts: [{ functionCall: { name: "bash", args: { command: "sleep 3; echo done" } } }] } };
      }
    }
    if (last.includes("ended:")) return { role: "parent", answer: { parts: [{ text: "PARENT-RELAY" }] } };
    if (last.startsWith("[helper_start]")) return { role: "parent", answer: { parts: [{ text: "PARENT-HANDED" }] } };
    // Two jobs at once go to two helpers: a helper, the general one too, takes one job at a time.
    return { role: "parent", answer: { parts: [call({ task: "RUN-ONE: the US store" }), call({ agent: "lister", task: "RUN-TWO: the UK store" })] } };
  }, { agents: LISTER });
  box.prompt("Look at both stores.");
  await box.until(said("PARENT-HANDED"), 60_000);
  const started = await eventually(() => cards(tab), (list) => list.length === 2, 10_000);
  expect(started.map((one) => one.name).sort()).toEqual(["RUN-ONE: the US store", "RUN-TWO: the UK store"]);
  expect(started.map((one) => one.face).sort()).toEqual([0, 1]);
  const ended = await eventually(() => cards(tab), (list) => list.length === 2 && list.every((one) => one.state === "done"), 120_000);
  expect(ended.map((one) => one.file).sort()).toEqual(started.map((one) => one.file).sort());
}, 180_000);

it("writes a new job, with its own title and result, when cx sends a run that ended more words, its helper's face kept", async () => {
  const { box, tab } = await boxWith((body, last) => {
    if (firstUser(body).includes("AGAIN-TASK")) {
      if (last.includes("ALSO-UK")) return { role: "helper", answer: { parts: [{ text: "UK-DONE" }] } };
      return { role: "helper", answer: { parts: [{ text: "US-DONE" }] } };
    }
    if (last.includes("UK-DONE")) return { role: "parent", answer: { parts: [{ text: "PARENT-BOTH" }] } };
    if (last.includes("US-DONE")) { return { role: "parent", answer: { parts: [{ functionCall: { name: "helper_message", args: { agent: "helper", message: "ALSO-UK: now the UK store." } } }] } }; }
    if (last.startsWith("[helper_")) return { role: "parent", answer: { parts: [{ text: "PARENT-HANDED" }] } };
    return { role: "parent", answer: { parts: [call({ task: "AGAIN-TASK: the US store" })] } };
  });
  box.prompt("Check the US store.");
  await box.until(said("PARENT-BOTH"), 120_000);
  const both = await eventually(() => cards(tab), (list) => list.length === 2 && list.every((one) => one.state === "done"), 10_000);
  const us = both.find((one) => one.name === "AGAIN-TASK: the US store")!, uk = both.find((one) => one !== us)!;
  expect(readdirSync(join(box.home, "tenant", ".pi", "cx-helpers", "runs")).sort()).toEqual([us.run, uk.run].sort());
  expect(uk).toMatchObject({ agent: us.agent, face: 0, name: "ALSO-UK: now the UK store.", state: "done" });
  expect([us, uk].map((one) => readFileSync(join(box.home, "tenant", one.files![0]!), "utf8").trim())).toEqual(["US-DONE", "UK-DONE"]);
}, 180_000);

it("says the helper waits for cx's answer while it asks cx, and at work again once cx answers it", async () => {
  const { box, tab } = await boxWith((body, last) => {
    if (firstUser(body).includes("ASKING-TASK")) {
      if (last.includes("WITH-SHIPPING")) return { role: "helper", answer: { parts: [{ functionCall: { name: "bash", args: { command: "sleep 3; echo compared" } } }] } };
      if (last.startsWith("[bash]")) return { role: "helper", answer: { parts: [{ text: "ASKED-RESULT" }] } };
      return { role: "helper", answer: { parts: [{ functionCall: { name: "contact_supervisor", args: { reason: "need_decision", message: "Compare prices with shipping, or without?" } } }] } };
    }
    const asked = /(\S+) asks you/.exec(last);
    // cx takes a moment to answer, so the card is read while the helper waits.
    if (asked !== null) return { role: "parent", answer: { parts: [{ functionCall: { name: "helper_message", args: { agent: asked[1], message: "WITH-SHIPPING" } } }], holdMs: 2_500 } };
    if (last.includes("ended:")) return { role: "parent", answer: { parts: [{ text: "PARENT-RELAY" }] } };
    if (last.startsWith("[helper_")) return { role: "parent", answer: { parts: [{ text: "PARENT-HANDED" }] } };
    return { role: "parent", answer: { parts: [call({ task: "ASKING-TASK: compare rivals" })] } };
  });
  box.prompt("Compare our rivals.");
  await box.until(said("PARENT-HANDED"), 60_000);
  const seen: string[] = [];
  await eventually(() => { const state = cards(tab)[0]?.state; if (state !== undefined && seen.at(-1) !== state) seen.push(state); return seen; }, (list) => list.includes("done"), 120_000);
  // A helper that asks at its first step may already wait when its card is first drawn.
  expect(seen.slice(seen.indexOf("waiting"))).toEqual(["waiting", "working", "done"]);
  expect(["working", "waiting"]).toContain(seen[0]);
}, 180_000);
