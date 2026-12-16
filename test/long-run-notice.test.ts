import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { TAB } from "../extensions/board-cards.js";
import { RUN } from "../extensions/one-job.js";
import { Box, firstUser, scriptedModel } from "./world.js";

const boxes: Box[] = [];
const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const box of boxes.splice(0)) await box.stop();
  for (const close of closers.splice(0)) await close();
});

/** pi-subagents 0.90.0's title for a notice that starts a turn of cx's (`formatControlNoticeMessage`). */
const NOTICE = "Subagent needs attention";
/** The thresholds the box's config gives, in place of 0.90.0's four minutes and 60 s, so a few seconds are past them. */
const THRESHOLD_MS = 1_500;
/** How long the helper's tool stays open, or its model stays silent: past the threshold and pi-subagents' 1 s checks of it. */
const HOLD_S = 7;
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** `/fire <agent> <key> <task>` sends this package's start request as cx-schedule does for a scheduled task. */
const FIRE = `export default function (pi) {
  pi.registerCommand("fire", { description: "fire", handler: async (args) => {
    const [agent, key, ...task] = String(args).trim().split(" ");
    pi.events.emit(${JSON.stringify(RUN)}, { version: 1, agent, key, task: task.join(" ") });
  } });
}
`;

/**
 * A box whose helper runs one `bash` call, then answers: with `slow: "tool"` the call holds the tool open past the threshold, with
 * `slow: "model"` the call is quick and the model is silent past it before its answer. The parent hands the work out by cx's own call,
 * or the job is fired as a schedule fires it.
 */
async function run(options: { readonly call: boolean; readonly slow: "tool" | "model" }) {
  let handed = false;
  const model = await scriptedModel((body, last) => {
    if (firstUser(body).includes("LONG-JOB")) {
      if (!last.startsWith("[bash]")) return { role: "helper", answer: { parts: [{ functionCall: { name: "bash", args: { command: options.slow === "tool" ? `sleep ${HOLD_S}` : "true" } } }] } };
      return { role: "helper-end", answer: { parts: [{ text: "LONG-JOB-DONE" }], holdMs: options.slow === "model" ? HOLD_S * 1000 : 0 } };
    }
    if (options.call && !handed) {
      handed = true;
      return { role: "parent", answer: { parts: [{ functionCall: { name: "subagent", args: { agent: "delegate", task: "LONG-JOB\ncheck the listing" } } }] } };
    }
    return { role: "parent", answer: { parts: [{ text: "PARENT-TURN" }] } };
  });
  closers.push(model.close);
  const box = new Box(model.url, { extension: FIRE, subagent: { control: { activeNoticeAfterMs: THRESHOLD_MS, needsAttentionAfterMs: THRESHOLD_MS } } });
  boxes.push(box);
  mkdirSync(join(box.home, "tenant", "board", "acct_7Qm2", TAB), { recursive: true });
  box.prompt(options.call ? "Check the listing." : "/fire delegate k1 LONG-JOB: check the listing");
  const until = Date.now() + 60_000;
  while (!model.asked.some((one) => one.role === "helper-end") && Date.now() < until) await pause(100);
  expect(model.asked.some((one) => one.role === "helper-end")).toBe(true);
  // The helper's answer, held or not, then pi-subagents' poll of the run's events and a turn of cx's it may start.
  await pause((options.slow === "model" ? HOLD_S * 1000 : 0) + 4_000);
  const noticed = model.asked.filter((one) => one.role === "parent" && one.last.includes(NOTICE)).length
    + box.frames.filter(({ frame }) => frame["type"] === "message_end" && JSON.stringify(frame).includes(NOTICE)).length;
  return { noticed };
}

for (const call of [true, false]) {
  const from = call ? "cx's own call" : "a scheduled job";
  it(`starts no turn of cx's while a helper's tool is open past pi-subagents' threshold, a run from ${from}`, async () => {
    expect((await run({ call, slow: "tool" })).noticed).toBe(0);
  }, 120_000);
}

it("still tells cx of a helper whose model is silent past pi-subagents' threshold", async () => {
  expect((await run({ call: true, slow: "model" })).noticed).toBeGreaterThan(0);
}, 120_000);
