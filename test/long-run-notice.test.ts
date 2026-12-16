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

/** pi-subagents 0.90.0's title for the notice at a working run's threshold (`formatControlNoticeMessage`). */
const LONG_RUNNING = "Subagent active but long-running";
/** The threshold the box's config gives, in place of 0.90.0's four minutes, so a run of a few seconds is past it. */
const NOTICE_MS = 1_500;
/** How long the helper works: well past the threshold and pi-subagents' checks of it, well short of a stall. */
const WORK_MS = 8_000;

/** `/fire <agent> <key> <task>` sends this package's start request as cx-schedule does for a scheduled task. */
const FIRE = `export default function (pi) {
  pi.registerCommand("fire", { description: "fire", handler: async (args) => {
    const [agent, key, ...task] = String(args).trim().split(" ");
    pi.events.emit(${JSON.stringify(RUN)}, { version: 1, agent, key, task: task.join(" ") });
  } });
}
`;

const ways = [
  { name: "cx's own call", prompt: "Check the listing.", call: true },
  { name: "a scheduled job", prompt: "/fire delegate k1 LONG-JOB: check the listing", call: false },
] as const;

for (const way of ways) {
  it(`starts no turn of cx's while a helper works past pi-subagents' long-running threshold, a run from ${way.name}`, async () => {
    const model = await scriptedModel((body, last) => {
      if (firstUser(body).includes("LONG-JOB")) return { role: "helper", answer: { parts: [{ text: "LONG-JOB-DONE" }], holdMs: WORK_MS } };
      if (way.call && firstUser(body).includes("Check the listing.") && !last.startsWith("[subagent]") && !last.includes("LONG-JOB-DONE") && !last.includes(LONG_RUNNING)) {
        return { role: "parent", answer: { parts: [{ functionCall: { name: "subagent", args: { agent: "delegate", task: "LONG-JOB\ncheck the listing" } } }] } };
      }
      return { role: "parent", answer: { parts: [{ text: "PARENT-TURN" }] } };
    });
    closers.push(model.close);
    const box = new Box(model.url, { extension: FIRE, subagent: { control: { activeNoticeAfterMs: NOTICE_MS } } });
    boxes.push(box);
    mkdirSync(join(box.home, "tenant", "board", "acct_7Qm2", TAB), { recursive: true });
    box.prompt(way.prompt);
    const until = Date.now() + 60_000;
    while (!model.asked.some((one) => one.role === "parent" && one.last.includes("LONG-JOB-DONE")) && Date.now() < until) await new Promise((done) => setTimeout(done, 100));
    // The helper's result reached cx: the run went the whole way.
    expect(model.asked.filter((one) => one.role === "helper").length).toBeGreaterThan(0);
    expect(model.asked.some((one) => one.role === "parent" && one.last.includes("LONG-JOB-DONE"))).toBe(true);
    // No notice of the threshold reached cx, as a turn or on the session's stream.
    expect(model.asked.filter((one) => one.last.includes(LONG_RUNNING)).map((one) => one.last.slice(0, 120))).toEqual([]);
    expect(box.frames.filter(({ frame }) => JSON.stringify(frame).includes(LONG_RUNNING)).length).toBe(0);
  }, 120_000);
}
