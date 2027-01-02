import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { NOW } from "../extensions/helper-line.js";
import { cardsIn } from "../extensions/board-cards.js";
import { pause, stop } from "../extensions/helper-ops.js";
import { Box, firstUser, said, scriptedModel, SELLER_PLUGIN, type Answer } from "./world.js";

const TASK = "HELPER-TASK-4d2";

it.each([true, false])("returns findings once to the maker and a revision verdict to cx (question: %s)", async question => {
  const seen: string[] = [];
  const { box, model } = await boxWith((body, last) => {
    const first = firstUser(body);
    if (first.includes("REVIEW-WORK")) {
      if (last.startsWith("[peer]")) return { role: "reviewer", answer: text("PRIVATE-FINDINGS") };
      if (!question || last.startsWith("[contact_supervisor]")) return { role: "reviewer", answer: tool("peer", { op: "approve" }) };
      return { role: "reviewer", answer: tool("contact_supervisor", { message: "WHICH-UNIT?" }) };
    }
    if (first.includes("MAKE-WORK")) {
      const ticket = /ticket (\S+) reaches/.exec(last)?.[1];
      if (ticket) return { role: "maker", answer: tool("peer", { op: "reply", ticket, text: "CENTS" }) };
      if (last.includes("PRIVATE-FINDINGS")) return { role: "maker", answer: text("MAKER-DONE") };
      if (last.startsWith("[peer]")) return { role: "maker", answer: text("WAITING") };
      return { role: "maker", answer: tool("peer", { op: "start", to: "reviewer", text: "REVIEW-WORK", review: "quote" }) };
    }
    seen.push(userTexts(body));
    if (last.includes("MAKER-DONE")) return { role: "cx", answer: text("FINAL") };
    return { role: "cx", answer: last.startsWith("[helper_start]") ? text("HANDED") : tool("helper_start", { agent: "maker", task: "MAKE-WORK" }) };
  }, { agents: Object.fromEntries(["maker", "reviewer"].map(n => [n, `---\nname: ${n}\ndescription: Check\n---\nCheck.`])) });
  const person = join(box.home, "tenant", "board", "acct_1"), tab = join(person, "helpers");
  mkdirSync(tab, { recursive: true });
  const giverFile = join(tab, "agent-maker.md"), from = { zh: "选品", en: "Product research" };
  writeFileSync(giverFile, `---\nkind: "agent"\nagent: "maker"\ntitle: ${JSON.stringify(from)}\nface: 1\n---\n`);
  writeFileSync(join(box.home, "tenant", "quote"), "version one");
  box.prompt("Begin");
  await box.until(said("FINAL"), 45_000);
  expect(seen.at(-1)).toMatch(/Helper reviewer.*\nApproved: quote at SHA-256 [0-9a-f]{64}/);
  expect(seen.join("")).not.toMatch(/WHICH-UNIT|PRIVATE-FINDINGS|WAITING/);
  if (question) expect(model.asked.find(x => x.last.includes("CENTS"))?.last).toContain("Helper maker, not the seller");
  const results = model.asked.filter(x => x.role === "maker" && x.last.includes("PRIVATE-FINDINGS"));
  expect(results).toHaveLength(1);
  expect(results[0]?.last.startsWith("[peer]")).toBe(!question);
  const notices = join(runsOf(box), "..", "notices");
  for (const file of readdirSync(notices, { recursive: true, withFileTypes: true })) if (file.isFile()) {
    expect(readFileSync(join(file.parentPath, file.name), "utf8")).not.toContain("PRIVATE-FINDINGS");
  }
  expect(ends(box)).toHaveLength(1);
  renameSync(giverFile, join(box.home, "retired"));
  const reviewed = await poll(() => cardsIn(person).find(c => c.agent === "reviewer" && c.state === "done"), 5_000);
  expect(reviewed).toMatchObject({ from, name: "REVIEW-WORK" });
  expect(cardsIn(person).find(c => c.agent === "maker")?.from).toBeUndefined();
}, 55_000);
it.each(["write", "early", "shorten", "pause maker", "pause reviewer", "stop", "remove", "kill"])("releases a review call on %s", async action => {
  const { box, model } = await boxWith((body, last) => {
    const first = firstUser(body);
    if (first.includes("CONTROL-REVIEW")) return { role: "reviewer", answer: action === "shorten" ? text("PRIVATE-RETURN".repeat(500)) : { ...text("PRIVATE-RETURN"), holdMs: 8_000 } };
    if (first.includes("CONTROL-MAKE") || last.includes("READ-NOW") || last.includes("PRIVATE-RETURN")) {
      if (last.includes("CONTROL-MAKE") && !last.includes("READ-NOW")) return { role: "maker", answer: { ...tool("peer", { op: "start", to: "reviewer", text: "CONTROL-REVIEW", review: "quote" }), holdMs: action === "early" ? 3_000 : 0 } };
      return { role: "returned", answer: text("SEEN-RETURN") };
    }
    if (last === "WRITE-NOW") return { role: "cx", answer: tool("helper_message", { agent: "maker", message: "READ-NOW" }) };
    return { role: "cx", answer: last.includes("BEGIN-CONTROL") ? tool("helper_start", { agent: "maker", task: "CONTROL-MAKE" }) : text("HANDLED") };
  }, { agents: Object.fromEntries(["maker", "reviewer"].map(n => [n, `---\nname: ${n}\ndescription: Check\n---\nCheck.`])),
    extension: `export default pi => pi.on("tool_result", e => e.toolName === "peer" && e.content[0].text.length > 6000 ? { content: [{type:"text", text:"SHORTENED"}] } : undefined);` });
  const cwd = join(box.home, "tenant");
  writeFileSync(join(cwd, "quote"), "test"); box.prompt("BEGIN-CONTROL");
  if (action === "early") {
    await poll(() => model.asked.find(x => x.role === "maker"), 20_000);
    box.prompt("WRITE-NOW");
    await poll(() => model.asked.find(x => x.last.startsWith("[helper_message]")), 2_500);
    expect(model.asked.some(x => x.role === "reviewer")).toBe(false);
  }
  await poll(() => model.asked.find(x => x.role === "reviewer"), 30_000);
  const maker = statuses(box).find(x => x.agent === "maker")!, reviewer = statuses(box).find(x => x.agent === "reviewer")!;
  if (action === "kill") process.kill(-reviewer.pid!, "SIGKILL");
  if (action === "remove") {
    renameSync(join(box.home, "agent/agents/reviewer.md"), join(box.home, "retired"));
    box.prompt("/cx-subagents remove reviewer");
    await poll(() => !existsSync(join(runsOf(box), reviewer.run)) || undefined, 6_000);
  }
  if (action === "stop") expect(stop(cwd, reviewer.run)).toBe(true);
  if (action === "pause reviewer") expect(pause(cwd, reviewer.run)).toBe(true);
  if (action === "pause maker") {
    expect(pause(cwd, maker.run)).toBe(true);
    await poll(() => statuses(box).find(s => s.run === maker.run && s.state === "paused"), 10_000);
  }
  if (action === "write" || action === "pause maker" || action === "early") {
    if (action !== "early") box.prompt("WRITE-NOW");
    await poll(() => model.asked.find(x => x.role === "returned" && x.last.includes("READ-NOW")), 6_000);
    await poll(() => model.asked.find(x => x.role === "returned" && x.last.includes("PRIVATE-RETURN")), 15_000);
  } else {
    const seen = await poll(() => model.asked.find(x => x.role === "returned"), 15_000);
    expect(seen.last).not.toContain("PRIVATE-RETURN");
    if (action === "shorten") expect(seen.last).toContain("SHORTENED");
    if (action === "pause reviewer") await poll(() => model.asked.find(x => x.last.includes("Paused.")), 5_000);
  }
  if (action !== "pause reviewer") await poll(() => statuses(box).find(s => s.run === maker.run && s.state === "done"), 10_000);
}, 65_000);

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

it("keeps one pi conversation in the helper's folder across finished assignments", async () => {
  let remembers = false;
  const { box, model } = await boxWith((body, last) => {
    if (firstUser(body).includes(TASK)) {
      const again = last.includes("SECOND");
      if (again) remembers = JSON.stringify(body.contents).includes("FIRST-RETURN");
      return { role: "worker", answer: text(again ? "SECOND-RETURN" : "FIRST-RETURN") };
    }
    if (last.startsWith("[helper_start]")) return { role: "cx", answer: text("Handed") };
    if (last.includes("SECOND-RETURN")) return { role: "cx", answer: text("RECEIVED-BOTH") };
    const next = last.includes("FIRST-RETURN") ? { task: `${TASK} SECOND` } : { task: `${TASK} FIRST`, cwd: "../tmp" };
    return { role: "cx", answer: tool("helper_start", { agent: "helper", ...next }) };
  });
  writeFileSync(join(box.home, "tmp", "AGENTS.md"), "WORKER-INSTRUCTIONS");
  box.prompt("Start the two assignments in order.");
  await box.until(said("RECEIVED-BOTH"), 60_000);
  expect(statuses(box).map(s => s.state)).toEqual(["done", "done"]);
  expect(remembers).toBe(true);
  expect(model.asked.filter(a => a.role === "worker").map(a => a.system.includes("WORKER-INSTRUCTIONS"))).toEqual([true, true]);
  const helpers = join(runsOf(box), "..", "helpers");
  expect(readdirSync(join(helpers, readdirSync(helpers)[0]!, "session")).filter(f => f.endsWith(".jsonl"))).toHaveLength(1);
}, 75_000);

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
  expect(JSON.stringify(handed)).toMatch(/helper has started, 正在处理/);
  // The end came as the helpers' own message, drawn in the chat, which started cx's turn that relayed it.
  const notice = box.frames.find(({ frame }) => frame["type"] === "message_end" && (frame["message"] as { customType?: string }).customType === "subagent-notify")!.frame;
  expect(notice["message"]).toMatchObject({ role: "custom", display: true });
  expect(JSON.stringify(notice)).toContain("HELPER-RESULT");
  // The helper holds what the seller installed: the other plugin's skill and tool, and the package's helper words; no helper of its own.
  const helper = model.asked.find((one) => one.role === "helper")!;
  expect(helper.system).toContain("SELLER-SKILL-91c");
  expect(helper.system).toContain("You are a helper of cx's. cx hands you pieces of work, now and then a new one while you are on another.");
  expect(helper.tools).toEqual(expect.arrayContaining(["seller_lookup", "contact_supervisor", "bash"]));
  expect(helper.tools.filter((name) => name.startsWith("helper_"))).toEqual([]);
  expect(model.asked[0]!.tools).toEqual(expect.arrayContaining(["helper_start", "helper_message", "helper_pause", "helper_stop", "helper_status"]));
  expect(model.asked[0]!.tools).not.toContain("contact_supervisor");
}, 180_000);

it("tells cx a helper's question, and hands the helper cx's answer as its tool's result", async () => {
  const { model, box } = await boxWith((body, last) => {
    if (firstUser(body).includes(TASK)) {
      if (last.startsWith("[contact_supervisor]")) return { role: "helper-after", answer: text(`HELPER-RESULT: ${last.includes("WITH-SHIPPING") ? "with shipping" : "?"}`) };
      return { role: "helper", answer: tool("contact_supervisor", { reason: "need_decision", message: "Compare with shipping?" }) };
    }
    if (last.includes("ended: 已完成")) return { role: "parent", answer: text("PARENT-RELAY") };
    const asked = /(\S+) asks you/.exec(last);
    if (asked !== null) return { role: "parent", answer: tool("helper_message", { agent: asked[1], message: "WITH-SHIPPING" }) };
    if (last.startsWith("[helper_message]")) return { role: "parent", answer: text("PARENT-REPLIED") };
    if (last.startsWith("[helper_start]")) return { role: "parent", answer: text("PARENT-HANDED") };
    return { role: "parent", answer: tool("helper_start", { agent: "helper", task: `Rivals\n${TASK}: compare rivals.` }) };
  });
  box.prompt("Compare our rivals.");
  await box.until(said("PARENT-RELAY"), 120_000);
  const handed = model.asked.find((one) => one.role === "helper-after")!.last;
  expect(handed).toContain(`**cx's answer:**\\nWITH-SHIPPING\\n\\n${NOW}`);
  // It may have waited past midnight: the answer opens with the time it is handed over, as a piece does.
  expect(handed).toMatch(/Given to you at \d{4}-\d\d-\d\d \d\d:\d\d UTC\.\\n\\n\*\*cx's answer:\*\*/);
  expect(model.asked.filter((one) => one.role === "parent").map((one) => one.last).find((one) => one.includes("asks you"))).toContain("Compare with shipping?");
}, 180_000);

it("starts a forked helper from cx's conversation, and another helper beside it, and tells cx both ends", async () => {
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
    if (last.includes("PROBE")) return { role: users.includes("SECOND-DONE") ? "probe-carries-second-end" : "probe-without-second-end", answer: text("PARENT-PROBED") };
    // Two ends that come close together may reach cx in one request: both are read, not the last alone.
    if (users.includes("SECOND-DONE") && users.includes("FIRST-DONE")) return { role: "parent", answer: text("PARENT-BOTH") };
    if (last.includes("ended:")) return { role: "parent", answer: text("PARENT-ONE") };
    if (last.startsWith("[helper_start]")) return { role: "parent", answer: text("PARENT-HANDED") };
    return { role: "parent", answer: { parts: [{ functionCall: { name: "helper_start", args: { agent: "forked", task: "First\nFIRST-JOB", fork: true } } }, { functionCall: { name: "helper_start", args: { agent: "helper", task: "Second\nSECOND-JOB" } } }] } };
    })();
    if (users.includes(MARK)) read.add(turn.role);
    return turn;
  });
  box.prompt(`${MARK}: two jobs for the helper.`);
  await box.until(said("PARENT-BOTH"), 60_000).catch(async (error: Error) => {
    // Told with what was asked of the model, what each run's folder holds (its end, and the marker made before its end is told),
    // the chat's custom messages, and what a next prompt carries: an end left in pi's queue reaches the model with it.
    const runs = join(box.home, "tenant", ".pi", "cx-helpers", "runs");
    const folders = existsSync(runs) ? readdirSync(runs).map((run) => `${run}: ${readdirSync(join(runs, run)).sort().join(" ")}\n  ${(() => { try { return readFileSync(join(runs, run, "status.json"), "utf8"); } catch (missing) { return String(missing); } })()}`) : [];
    const custom = box.frames.filter(({ frame }) => frame["type"] === "message_end" && (frame["message"] as { role?: string }).role === "custom").map(({ at, frame }) => `${at} ${JSON.stringify(frame).slice(0, 240)}`);
    const before = model.asked.length;
    box.prompt("PROBE");
    await new Promise((done) => setTimeout(done, 15_000));
    const probe = model.asked.slice(before).map((one) => `${one.role}: ${one.last.slice(0, 300)}`);
    throw new Error(`${error.message}\nasked: ${model.asked.slice(0, before).map((one) => `${one.at} ${one.role}: ${one.last.slice(0, 200)}`).join("\n")}\nruns:\n${folders.join("\n")}\ncustom:\n${custom.join("\n")}\nafter PROBE:\n${probe.join("\n")}\nerrors: ${box.frames.filter(({ frame }) => /error/i.test(String(frame["type"]))).map(({ frame }) => JSON.stringify(frame).slice(0, 300)).join("\n")}`);
  });
  // The fork read cx's conversation; the second helper, a fresh one, did not.
  const second = model.asked.find((one) => one.role === "second")!;
  expect([read.has("first"), read.has("second")]).toEqual([true, false]);
  // Two helpers work beside each other: the second asked its model before the first ended.
  expect(second.at).toBeLessThan(model.asked.find((one) => one.role === "first-after")!.at);
}, 180_000);

const runsOf = (box: Box): string => join(box.home, "tenant", ".pi", "cx-helpers", "runs");
type Run = { readonly run: string; readonly agent?: string; readonly state?: string; readonly pid?: number; readonly endedAt?: number };
const statuses = (box: Box): Run[] => (existsSync(runsOf(box)) ? readdirSync(runsOf(box)) : []).flatMap((run) => {
  try { return [JSON.parse(readFileSync(join(runsOf(box), run, "status.json"), "utf8")) as Run]; } catch { return []; }
});
/** The helpers' ends drawn in cx's chat, in the order they were drawn. */
const ends = (box: Box): string[] => box.frames.filter(({ frame }) => frame["type"] === "message_end" && (frame["message"] as { customType?: string }).customType === "subagent-notify").map(({ frame }) => JSON.stringify(frame["message"]));
const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function poll<T>(read: () => T | undefined, boundMs: number): Promise<T> {
  const bound = Date.now() + boundMs;
  for (;;) {
    const value = read();
    if (value !== undefined) return value;
    if (Date.now() > bound) throw new Error(`not read within ${boundMs} ms`);
    await new Promise((done) => setTimeout(done, 100));
  }
}
/** A one-job script: the helper runs a slow command, then says `done`; cx relays it once it reads it, among all it is sent. */
const slowJob = (done: string) => (body: Body, last: string): Turn => {
  if (firstUser(body).includes(TASK)) return last.startsWith("[bash]") ? { role: "helper-after", answer: text(done) } : { role: "helper", answer: tool("bash", { command: "sleep 6; echo ok" }) };
  if (userTexts(body).includes(done)) return { role: "parent", answer: text("PARENT-RELAY") };
  if (last.startsWith("[helper_start]")) return { role: "parent", answer: text("PARENT-HANDED") };
  return { role: "parent", answer: tool("helper_start", { agent: "helper", task: `Slow\n${TASK}` }) };
};

it("keeps a helper's run through a reload of cx's pi: the same runner ends it, and cx is told its end once", async () => {
  // Each load of this extension leaves a mark, and its command reloads pi as the seller's /reload does.
  const reload = `import { appendFileSync } from "node:fs";\nexport default function (pi) {\n  appendFileSync(process.env.TMPDIR + "/loads", "x");\n  pi.registerCommand("test-reload", { description: "Reload", handler: async (_args, ctx) => { await ctx.reload(); } });\n}\n`;
  const { box } = await boxWith(slowJob("RELOAD-DONE"), { extension: reload });
  const loads = (): number => { try { return readFileSync(join(box.home, "tmp", "loads"), "utf8").length; } catch { return 0; } };
  box.prompt("A slow job for the helper.");
  await box.until(said("PARENT-HANDED"), 60_000);
  const { pid } = await poll(() => statuses(box).find((one) => one.state === "working" && one.pid !== undefined), 30_000);
  box.prompt("/test-reload");
  const reloadedAt = await poll(() => (loads() >= 2 ? Date.now() : undefined), 20_000);
  // The runner a run ends in clears its pid, so the one at work is read before its end.
  expect([statuses(box)[0]?.state, statuses(box)[0]?.pid, alive(pid!)]).toEqual(["working", pid, true]);
  await box.until(said("PARENT-RELAY"), 60_000);
  const [run] = statuses(box);
  expect(run?.state).toBe("done");
  expect(run!.endedAt).toBeGreaterThan(reloadedAt);
  expect(ends(box)).toHaveLength(1);
}, 180_000);

it("keeps a helper's run through a restart of cx's pi, and tells cx its end in the next session, once", async () => {
  const { box } = await boxWith(slowJob("RESTART-DONE"));
  box.prompt("A slow job for the helper.");
  await box.until(said("PARENT-HANDED"), 60_000);
  const { pid } = await poll(() => statuses(box).find((one) => one.state === "working" && one.pid !== undefined), 30_000);
  await box.kill();
  expect([statuses(box)[0]?.state, statuses(box)[0]?.pid, alive(pid!)]).toEqual(["working", pid, true]);
  // The run ends with no pi to tell: the card's folder follows it to its end.
  await poll(() => statuses(box).find((one) => one.state === "done"), 60_000);
  expect(ends(box)).toEqual([]);
  box.start();
  await box.until(said("PARENT-RELAY"), 60_000);
  expect(statuses(box)).toMatchObject([{ state: "done" }]);
  expect(ends(box)).toHaveLength(1);
}, 180_000);

it("hands a helper cx's message at its next step, the tool it is in finished uncut", async () => {
  let after: string | undefined;
  const { model, box } = await boxWith((body, last) => {
    if (firstUser(body).includes(TASK)) {
      const whole = JSON.stringify(body.contents ?? []);
      if (!whole.includes("slow-done")) return { role: "helper", answer: tool("bash", { command: "sleep 6; echo slow-done" }) };
      after ??= whole;
      return { role: "helper-after", answer: text("STEERED-DONE") };
    }
    if (userTexts(body).includes("STEERED-DONE")) return { role: "parent", answer: text("PARENT-RELAY") };
    if (last.includes("STEER-NOW")) return { role: "parent", answer: tool("helper_message", { agent: "helper", message: "MID-WORDS-7c" }) };
    if (last.startsWith("[helper_message]")) return { role: "parent", answer: text("PARENT-SENT") };
    if (last.includes("helper has started")) return { role: "parent", answer: text("PARENT-HANDED") };
    return { role: "parent", answer: tool("helper_start", { agent: "helper", task: `Steer\n${TASK}` }) };
  });
  box.prompt("A slow job for the helper.");
  await box.until(said("PARENT-HANDED"), 60_000);
  await poll(() => (model.asked.some((one) => one.role === "helper") ? true : undefined), 30_000);
  box.prompt("STEER-NOW");
  await box.until(said("PARENT-SENT"), 30_000);
  await box.until(said("PARENT-RELAY"), 60_000);
  // The first request after the command holds its whole output and cx's words.
  expect(after).toContain("slow-done");
  expect(after).toContain("MID-WORDS-7c");
  expect(model.asked.filter((one) => one.role === "helper")).toHaveLength(1);
}, 180_000);

it("tells cx two helpers' ends that come close together each once, before a third's, and that third that ends mid-turn as a steer", async () => {
  const own = (name: string): string => `---\nname: ${name}\ndescription: ${name}\n---\nYou are ${name}.\n`;
  let heldAt = 0;
  const { box } = await boxWith((body, last) => {
    const first = firstUser(body);
    for (const [job, seconds] of [["ALPHA", 3], ["BETA", 3], ["GAMMA", 7]] as const) {
      if (first.includes(`${job}-JOB`)) return last.startsWith("[bash]") ? { role: job, answer: text(`${job}-DONE`) } : { role: job, answer: tool("bash", { command: `sleep ${seconds}; echo ok` }) };
    }
    const users = userTexts(body);
    if (users.includes("GAMMA-DONE")) return { role: "parent", answer: text("PARENT-ALL") };
    if (users.includes("ALPHA-DONE") && users.includes("BETA-DONE")) {
      if (heldAt === 0) heldAt = Date.now();
      return { role: "parent", answer: { ...text("PARENT-TWO"), holdMs: 8_000 } };
    }
    if (last.includes("ended:")) return { role: "parent", answer: text("PARENT-ONE") };
    if (last.startsWith("[helper_start]")) return { role: "parent", answer: text("PARENT-HANDED") };
    return { role: "parent", answer: { parts: ["alpha", "beta", "gamma"].map((agent) => ({ functionCall: { name: "helper_start", args: { agent, task: `Job\n${agent.toUpperCase()}-JOB` } } })) } };
  }, { agents: { alpha: own("alpha"), beta: own("beta"), gamma: own("gamma") } });
  box.prompt("Three jobs, one for each helper.");
  await box.until(said("PARENT-ALL"), 120_000);
  const drawn = ends(box);
  for (const job of ["ALPHA", "BETA", "GAMMA"]) expect(drawn.filter((one) => one.includes(`${job}-DONE`))).toHaveLength(1);
  const endedAt = (agent: string): number => statuses(box).find((one) => one.agent === agent)!.endedAt!;
  // Either may come first: a run takes its end's time a moment before it writes its status, so of two ends within milliseconds the later can be read first.
  expect(["ALPHA", "BETA"].map((job) => drawn.findIndex((one) => one.includes(`${job}-DONE`))).sort()).toEqual([0, 1]);
  // The third ended while cx was answering the two, and reached cx at its next request, not lost.
  expect(endedAt("gamma")).toBeGreaterThan(heldAt);
  expect(endedAt("gamma")).toBeLessThan(heldAt + 8_000);
}, 180_000);

/** cx hands a piece of work out, then runs a long command of its own, behind which what the helper says waits in pi's line. */
for (const [kind, words, helper, file] of [
  ["end", "HELPER-RESULT-77", text("HELPER-RESULT-77"), "result.md"],
  ["question", "HELPER-ASKS-88", tool("contact_supervisor", { reason: "need_decision", message: "HELPER-ASKS-88: with shipping?" }), "asks/1.json"],
] as const) for (const how of ["a Stop", "a restart of cx's pi", "a switch-off"] as const) {
  it(`has a helper's ${kind} that waits behind cx's work in the conversation once after ${how}`, async () => {
    const { model, box } = await boxWith((body, last) => {
      if (firstUser(body).includes(TASK)) return { role: "helper", answer: helper };
      if (last.startsWith("[helper_start]")) return { role: "parent", answer: tool("bash", { command: "sleep 30" }) };
      if (last.includes("Hand it out")) return { role: "parent", answer: tool("helper_start", { agent: "helper", task: `Titles\n${TASK}` }) };
      return { role: "parent", answer: text(userTexts(body).includes("What next?") ? "PARENT-NEXT" : "PARENT-READ") };
    });
    const held = (): number => box.frames.filter(({ frame }) => said(words)(frame) && (frame["message"] as { role?: string }).role === "custom").length;
    const asked = (): number => model.asked.filter((one) => one.role === "parent").length;
    box.prompt("Hand it out.");
    await poll(() => statuses(box).find((one) => existsSync(join(runsOf(box), one.run, file))), 60_000);
    // cx's pi reads the runs' folders each second.
    await new Promise((done) => setTimeout(done, 2_500));
    expect(held()).toBe(0);
    if (how === "a Stop") {
      box.send({ type: "clear_queue" });
      box.send({ type: "abort" });
      await box.until((frame) => frame["type"] === "agent_settled", 10_000);
      const before = asked();
      await new Promise((done) => setTimeout(done, 3_000));
      expect([held(), asked()]).toEqual([0, before]);
    } else {
      await (how === "a switch-off" ? box.cut() : box.kill());
      box.start();
      await box.until(said("PARENT-READ"), 30_000);
      // Nobody listens for the answer any more: the question comes in the one message that says the work was cut.
      if (how === "a switch-off" && kind === "question") {
        expect(ends(box)).toHaveLength(1);
        for (const part of ["ended: 已中断.", "It no longer waits for an answer:\\nHELPER-ASKS-88: with shipping?"]) expect(ends(box)[0]).toContain(part);
      }
    }
    box.prompt("What next?");
    await box.until(said("PARENT-NEXT"), 30_000);
    expect(held()).toBe(1);
  }, 120_000);
}
