import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { Box, firstUser, said, scriptedModel, SELLER_PLUGIN, type Answer } from "./world.js";

const TASK = "HELPER-TASK-4d2";
const boxes: Box[] = [];
const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const box of boxes.splice(0)) await box.stop();
  for (const close of closers.splice(0)) await close();
});

type Body = Parameters<Parameters<typeof scriptedModel>[0]>[0];
type Turn = { role: string; answer: Answer };
const text = (words: string): Answer => ({ parts: [{ text: words }] });
const tool = (name: string, args: Record<string, unknown>): Answer => ({ parts: [{ functionCall: { name, args } }] });
const userTexts = (body: Body): string => (body.contents ?? []).filter((one) => one.role === "user").flatMap((one) => one.parts ?? []).map((part) => (typeof part["text"] === "string" ? part["text"] : "")).join("\n");

async function boxWith(script: (body: Body, last: string) => Turn, options: ConstructorParameters<typeof Box>[1] = {}) {
  const model = await scriptedModel(script);
  closers.push(model.close);
  const box = new Box(model.url, options);
  boxes.push(box);
  return { model, box };
}

it("hands work to the package's helper in the background: cx answers the next message while it works, and its end wakes cx with what it returned", async () => {
  const { model, box } = await boxWith((body, last) => {
    if (firstUser(body).includes(TASK)) {
      if (last.startsWith("[bash]")) return { role: "helper", answer: text("HELPER-RESULT: B0A and B0C have thin titles.") };
      return { role: "helper", answer: tool("bash", { command: "sleep 6; echo checked" }) };
    }
    if (last.includes("ended: 已完成")) return { role: "parent", answer: text("PARENT-RELAY: B0A and B0C need better titles.") };
    if (last.startsWith("[helper_start]")) return { role: "parent", answer: text("PARENT-HANDED") };
    if (last.includes("2+2")) return { role: "parent", answer: text("PARENT-ANSWER: 4.") };
    return { role: "parent", answer: tool("helper_start", { agent: "helper", task: `Titles\n${TASK}: review the US store's listings.` }) };
  }, { packages: [SELLER_PLUGIN] });
  box.prompt("Research our US listings and tell me which could improve.");
  await box.until(said("PARENT-HANDED"), 60_000);
  await box.until((frame) => frame["type"] === "agent_settled", 10_000);
  box.prompt("Meanwhile: What is 2+2?");
  await box.until(said("PARENT-ANSWER"), 30_000);
  const answered = box.at(said("PARENT-ANSWER"))!;
  await box.until(said("PARENT-RELAY"), 90_000);
  expect(answered).toBeLessThan(model.asked.find((one) => one.role === "helper" && one.last.startsWith("[bash]"))!.at);
  const handed = box.frames.find(({ frame }) => frame["type"] === "tool_execution_end" && frame["toolName"] === "helper_start")!.frame;
  expect(JSON.stringify(handed)).toMatch(/Started helper run [0-9]{8}-[0-9]{6}-[a-z0-9]{6} \(helper\), 正在处理/);
  // The end came as the helpers' own message, drawn in the chat, which started cx's turn that relayed it.
  const notice = box.frames.find(({ frame }) => frame["type"] === "message_end" && (frame["message"] as { customType?: string }).customType === "subagent-notify")!.frame;
  expect(notice["message"]).toMatchObject({ role: "custom", display: true });
  expect(JSON.stringify(notice)).toContain("HELPER-RESULT");
  // The helper holds what the seller installed: the other plugin's skill and tool, and the package's helper words; no helper of its own.
  const helper = model.asked.find((one) => one.role === "helper")!;
  expect(helper.system).toContain("SELLER-SKILL-91c");
  expect(helper.system).toContain("You are a helper cx handed one piece of work to.");
  expect(helper.tools).toEqual(expect.arrayContaining(["seller_lookup", "contact_supervisor", "bash"]));
  expect(helper.tools.filter((name) => name.startsWith("helper_"))).toEqual([]);
  expect(model.asked[0]!.tools).toEqual(expect.arrayContaining(["helper_start", "helper_message", "helper_pause", "helper_stop", "helper_status"]));
  expect(model.asked[0]!.tools).not.toContain("contact_supervisor");
}, 180_000);

it("tells cx a helper's question, and hands the helper cx's answer as its tool's result", async () => {
  let run = "";
  const { model, box } = await boxWith((body, last) => {
    if (firstUser(body).includes(TASK)) {
      if (last.startsWith("[contact_supervisor]")) return { role: "helper-after", answer: text(`HELPER-RESULT: ${last.includes("WITH-SHIPPING") ? "with shipping" : "?"}`) };
      return { role: "helper", answer: tool("contact_supervisor", { reason: "need_decision", message: "Compare with shipping?" }) };
    }
    if (last.includes("ended: 已完成")) return { role: "parent", answer: text("PARENT-RELAY") };
    const asked = /Helper run (\S+) \(helper\) asks you/.exec(last);
    if (asked !== null) { run = asked[1]!; return { role: "parent", answer: tool("helper_message", { run, message: "WITH-SHIPPING" }) }; }
    if (last.startsWith("[helper_message]")) return { role: "parent", answer: text("PARENT-REPLIED") };
    if (last.startsWith("[helper_start]")) return { role: "parent", answer: text("PARENT-HANDED") };
    return { role: "parent", answer: tool("helper_start", { task: `Rivals\n${TASK}: compare rivals.` }) };
  });
  box.prompt("Compare our rivals.");
  await box.until(said("PARENT-RELAY"), 120_000);
  expect(model.asked.find((one) => one.role === "helper-after")!.last).toContain("**cx's answer:**\\nWITH-SHIPPING");
  expect(model.asked.filter((one) => one.role === "parent").map((one) => one.last).find((one) => one.includes("asks you"))).toContain("Compare with shipping?");
  expect(run).not.toBe("");
}, 180_000);

it("starts a forked helper from cx's conversation, and a second job for a busy helper when the first ends", async () => {
  const MARK = "FORK-MARK-5e1";
  const read = new Set<string>();
  const { model, box } = await boxWith((body, last) => {
    const users = userTexts(body);
    const turn = ((): Turn => {
    if (users.includes("SECOND-JOB")) return { role: "second", answer: text("SECOND-DONE") };
    if (users.includes("FIRST-JOB")) {
      if (last.startsWith("[bash]")) return { role: "first-after", answer: text("FIRST-DONE") };
      return { role: "first", answer: tool("bash", { command: "sleep 4; echo ok" }) };
    }
    if (last.includes("SECOND-DONE")) return { role: "parent", answer: text("PARENT-BOTH") };
    if (last.includes("ended:")) return { role: "parent", answer: text("PARENT-ONE") };
    if (last.startsWith("[helper_start]")) return { role: "parent", answer: text("PARENT-HANDED") };
    return { role: "parent", answer: { parts: [{ functionCall: { name: "helper_start", args: { task: "First\nFIRST-JOB", fork: true } } }, { functionCall: { name: "helper_start", args: { task: "Second\nSECOND-JOB" } } }] } };
    })();
    if (users.includes(MARK)) read.add(turn.role);
    return turn;
  });
  box.prompt(`${MARK}: two jobs for the helper.`);
  await box.until(said("PARENT-BOTH"), 150_000).catch((error: Error) => {
    // Told with what the model was asked and what each run's folder said, read before the box stops and takes the folders.
    const runs = join(box.home, "tenant", ".pi", "cx-helpers", "runs");
    const status = existsSync(runs) ? readdirSync(runs).map((run) => { try { return readFileSync(join(runs, run, "status.json"), "utf8"); } catch (missing) { return String(missing); } }) : [];
    throw new Error(`${error.message}\nasked: ${model.asked.map((one) => `${one.role}: ${one.last.slice(0, 200)}`).join("\n")}\nruns: ${status.join("\n")}\nframes: ${box.frames.filter(({ frame }) => /error|custom|queue|agent_(start|end|settled)/.test(JSON.stringify(frame).slice(0, 300))).map(({ at, frame }) => `${at} ${JSON.stringify(frame).slice(0, 300)}`).join("\n")}`);
  });
  // The fork read cx's conversation; the second job, a fresh one, did not.
  const second = model.asked.find((one) => one.role === "second")!;
  expect([read.has("first"), read.has("second")]).toEqual([true, false]);
  // One job a helper at a time: the second asked its model only after the first ended.
  expect(second.at).toBeGreaterThan(model.asked.find((one) => one.role === "first-after")!.at);
  const queued = box.frames.filter(({ frame }) => frame["type"] === "tool_execution_end" && frame["toolName"] === "helper_start").map(({ frame }) => JSON.stringify(frame));
  expect(queued.filter((one) => one.includes("排队中"))).toHaveLength(1);
}, 180_000);
