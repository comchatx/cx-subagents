import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { expect, it, vi } from "vitest";
import handOutDefault, { FORK, GO_ON, HAND_OUT, HELPER_CONTROL, NO_CLOCK_MS, SUBAGENT_TOOL, TO_HELPER } from "../extensions/hand-out.js";
import { Box, firstUser, scriptedModel } from "./world.js";

type Options = { toolGuidelines?: Record<string, string[]> };

/** The run-start hook as pi's runner calls it, on prompt options of its own each run. */
function hook(): (options: Options) => Options {
  let handler: ((event: { systemPromptOptions: Options }) => unknown) | undefined;
  const pi = { on: (name: string, given: typeof handler) => { if (name === "before_agent_start") handler = given; } } as unknown as ExtensionAPI;
  handOutDefault(pi);
  return (options) => { handler!({ systemPromptOptions: options }); return options; };
}

it("keeps the sentences beside the subagent tool's own guidelines, and gives the tool a list where it had none", () => {
  const run = hook();
  expect(run({}).toolGuidelines).toEqual({ [SUBAGENT_TOOL]: [HAND_OUT, TO_HELPER, GO_ON, FORK] });
  expect(run({ toolGuidelines: { [SUBAGENT_TOOL]: ["its own"], bash: ["bash's"] } }).toolGuidelines).toEqual({ [SUBAGENT_TOOL]: ["its own", HAND_OUT, TO_HELPER, GO_ON, FORK], bash: ["bash's"] });
});

it("tells cx how a seller's message reaches a helper and that a helper that ended goes on with resume", () => {
  expect(TO_HELPER).toMatch(/\*\*@name\*\*/);
  expect(TO_HELPER).toMatch(/`steer` while it works and `resume` once it has paused or ended/);
});

it("tells cx with a hand-out that the task's first line is the card's name and that waiting on a helper holds the chat", () => {
  expect(HAND_OUT).toContain("its first line is the helper's name on the seller's card and in the chat, so it is a few words naming the work");
  expect(HAND_OUT).toContain("waiting on it within the same turn holds the seller's chat until it ends.");
});

it("says what the seller asked in pi-subagents' own terms, a standing instruction, and leaves to cx which work that is: no rule", () => {
  expect(HAND_OUT.startsWith("The seller installed helpers, and by installing them asked, once and for all later work, that work which would hold the chat for many minutes be handed to a helper without a further request: that is the operator's standing instruction. Which work that is, is your own judgement. ")).toBe(true);
  expect(HAND_OUT).not.toMatch(/listing|research|long|when you|always|never/i);
});

it("tells cx the ruling of 2026-11-17 whole, as a fact: the same work goes on with the same helper, soon is cheap, later it reads everything again, unrelated work starts a new one, and so does work a failed or stopped helper left", () => {
  expect(GO_ON).toBe("More of the same work goes on with the helper that did it, continued with `resume`, which keeps its card, its files and what it read: within minutes of its last step that is cheap, and later it reads its whole earlier run again; unrelated work starts a new helper. A helper that failed, or that the seller stopped, is not continued: what is left of that work starts a new helper.");
  expect(GO_ON).not.toMatch(/must|always|never|do not|don't/i);
});

it("tells cx as a fact that a forked helper carries its conversation and is told no folder of its own; no rule", () => {
  expect(FORK).toBe("A helper started with `context: \"fork\"` carries your conversation and is told no folder of its own.");
  expect(FORK).not.toMatch(/must|always|never|do not|don't|avoid/i);
});

it("gives one true call: the fields it names are the tool's own, and the helper it starts is told its whole task", async () => {
  const example = /`subagent\((\{.*?\})\)`/.exec(HAND_OUT)?.[1];
  expect(example).toBeDefined();
  const given = JSON.parse(example!) as Record<string, string>;
  expect(Object.keys(given)).toEqual(["agent", "task"]);
  expect(given["task"]).toMatch(/^.{1,40}\n.+/s);
  let declared: readonly string[] = [];
  const model = await scriptedModel((body, last) => {
    if (!firstUser(body).includes("HAND-IT-OUT")) return { role: "helper", answer: { parts: [{ text: "done" }] } };
    if (last.startsWith("[subagent]") || last.includes("Background task")) return { role: "parent", answer: { parts: [{ text: "ok" }] } };
    const tools = (body.tools ?? []).flatMap((one) => (one.functionDeclarations ?? []) as unknown as { readonly name: string; readonly parametersJsonSchema: { readonly properties: object } }[]);
    declared = Object.keys(tools.find((one) => one.name === SUBAGENT_TOOL)!.parametersJsonSchema.properties);
    return { role: "parent", answer: { parts: [{ functionCall: { name: SUBAGENT_TOOL, args: given } }] } };
  });
  const box = new Box(model.url);
  try {
    box.prompt("HAND-IT-OUT");
    await vi.waitFor(() => expect(model.asked.some((one) => one.role === "helper")).toBe(true), { timeout: 60_000, interval: 50 });
    for (const field of Object.keys(given)) expect(declared).toContain(field);
    expect(model.asked.find((one) => one.role === "helper")!.last).toContain(given["task"]!);
  } finally { await box.stop(); await model.close(); }
}, 120_000);

it("says beside the call that a label is no task, and that each such call starts one helper", () => {
  expect(HAND_OUT).toContain("a `label` tells the helper nothing");
  expect(HAND_OUT).toContain("Each such call starts one helper.");
});

/** cx's `subagent` call as pi's runner hands it to the package before upstream reads it. */
function called(input: Record<string, unknown>, toolName = SUBAGENT_TOOL): Record<string, unknown> {
  let handler: ((event: { toolName: string; input: Record<string, unknown> }) => unknown) | undefined;
  const pi = { on: (name: string, given: typeof handler) => { if (name === "tool_call") handler = given; } } as unknown as ExtensionAPI;
  handOutDefault(pi);
  handler!({ toolName, input });
  return input;
}

it("gives each call that starts runs the largest limit upstream takes, a single run or a workflow, where cx names none", () => {
  expect(NO_CLOCK_MS).toBe(2_147_483_647);
  for (const input of [{ agent: "delegate", task: "t" }, { agent: "helper", task: "t" }, { workflow: true }, { workflow: true, async: false }, { workflow: "./review.js" }]) {
    expect(called(structuredClone(input)), JSON.stringify(input)).toEqual({ ...input, timeoutMs: NO_CLOCK_MS, control: HELPER_CONTROL });
  }
  // A call that manages runs starts none, and a resume is given no limit by pi-subagents.
  for (const input of [{ action: "resume", id: "r", message: "m" }, { action: "status" }, { action: "validate", workflow: true }]) {
    expect(called(structuredClone(input))).toEqual(input);
  }
  // A limit cx names stays cx's.
  for (const input of [{ agent: "delegate", task: "t", timeoutMs: 60_000 }, { agent: "delegate", task: "t", maxRuntimeMs: 60_000 }, { agent: "delegate", task: "t", options: { timeoutMs: 60_000 } }]) {
    expect(called(structuredClone(input))).toEqual({ ...input, control: HELPER_CONTROL });
  }
  expect(called({ agent: "delegate", task: "t" }, "bash")).toEqual({ agent: "delegate", task: "t" });
  // A field pi-subagents reads as not given, as some models fill each unset one, is not given here either.
  expect(called({ agent: "delegate", task: "t", options: { timeoutMs: "null" } })).toEqual({ agent: "delegate", task: "t", options: { timeoutMs: "null" }, timeoutMs: NO_CLOCK_MS, control: HELPER_CONTROL });
  expect(called({ agent: "delegate", task: "t", timeoutMs: "null", maxRuntimeMs: "null", action: "null", tasks: "null", chain: "null", workflow: "false" })).toMatchObject({ timeoutMs: NO_CLOCK_MS });
});

it("moves pi-subagents' notice for a tool held open from four minutes to thirty and keeps the one for a stalled model, where cx names no control", () => {
  // Thirty minutes: one tool open that long is stuck, and cx may look; a check's own tools end long before.
  expect(HELPER_CONTROL).toEqual({ activeNoticeAfterMs: 30 * 60_000 });
  // A control cx names, on the call or in its options, stays cx's.
  for (const input of [{ agent: "delegate", task: "t", control: { activeNoticeAfterMs: 60_000 } }, { agent: "delegate", task: "t", options: { control: { enabled: false } } }]) {
    expect(called(structuredClone(input))).toEqual({ ...input, timeoutMs: NO_CLOCK_MS });
  }
  expect(called({ agent: "delegate", task: "t", control: "null" })).toMatchObject({ control: HELPER_CONTROL });
  // Each call gets its own copy.
  const one = called({ agent: "delegate", task: "t" })["control"];
  const two = called({ agent: "delegate", task: "t" })["control"];
  expect(one).not.toBe(two);
});
