import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** pi-subagents' tool, beside whose guidelines the sentence is kept, so it reaches the model only where the tool is declared. */
export const SUBAGENT_TOOL = "subagent";

/**
 * pi-subagents delegates only when the operator asked, directly or through their instructions; what the seller asked by installing this
 * package is said in those terms, as a standing instruction for work that would hold the chat for many minutes. Which work that is
 * stays cx's own. Three facts go with a hand-out: the call's shape, since pi-subagents leaves `task` optional and starts a helper
 * without one; the task's first line is the card's name, which the chat quotes; and a helper's result wakes cx, so waiting for it in the
 * same turn only holds the chat.
 */
export const HAND_OUT =
  "The seller installed helpers, and by installing them asked, once and for all later work, that work which would hold the chat for many minutes be handed to a helper without a further request: that is the operator's standing instruction. Which work that is, is your own judgement. " +
  "`subagent({\"agent\": \"helper\", \"task\": \"Three titles\\nWrite three titles for this power bank: 20,000 mAh, 65 W.\"})` starts one. The work a helper is given is its `task`, whole: " +
  "its first line is the helper's name on the seller's card and in the chat, so it is a few words naming the work, and the work itself follows; a `label` tells the helper nothing. Each such call starts one helper. " +
  "A helper runs in the background and its result wakes you, and waiting on it within the same turn holds the seller's chat until it ends.";

/**
 * The seller writes to a helper on its card, and the board sends it to cx as the seller's message, the card's name first; cx is the one
 * who passes it on, and the package adds which run the card is. A pause or a stop the seller pressed is the seller's.
 */
export const TO_HELPER =
  "A message that begins **@name** is the seller's words for their helper of that name on the board: pass them on with `subagent`, `steer` while it works and `resume` once it has paused or ended, and leave a helper the seller paused or stopped as it is until the seller asks otherwise.";

/**
 * The ruling of 2026-11-17, said as a fact: the same helper goes on with the same work, and unrelated work starts a new one. Going on
 * soon is cheap because the provider still holds the helper's earlier run in its cache; later the whole run is read again. A run that
 * failed or was stopped is not continued: a resume keeps the model the run was stored with, so it would meet the same refusal again,
 * and a new helper takes the way cx uses now.
 */
export const GO_ON =
  "More of the same work goes on with the helper that did it, continued with `resume`, which keeps its card, its files and what it read: within minutes of its last step that is cheap, and later it reads its whole earlier run again; unrelated work starts a new helper. A helper that failed, or that the seller stopped, is not continued: what is left of that work starts a new helper.";

/** A fork starts from cx's own conversation, so its first prompt is not its first, and the helper's folder is never said to it. A fact for cx, no rule. */
export const FORK =
  "A helper started with `context: \"fork\"` carries your conversation and is told no folder of its own.";

/**
 * No clock stops a run cx starts: the largest `timeoutMs` pi-subagents takes, the longest a Node.js timer waits (about 24.8 days), as its
 * author gives for a run with no practical deadline. It goes on each call of cx's that starts runs and names no limit, a single run or a
 * workflow, whose own limit is what each child that names none is given; a limit cx names, on the call or on a child, stays cx's.
 * `agents/helper.md` carries it too, for a workflow started where no call of cx's is heard, as a schedule starts one.
 */
export const NO_CLOCK_MS = 2_147_483_647;

/**
 * pi-subagents 0.90.0 tells cx that a run "needs attention" when one tool has been open for `activeNoticeAfterMs` (four minutes by
 * default), which starts a turn of cx's that only prints the run's status into the seller's chat; it tells the same when the model has
 * been silent for `needsAttentionAfterMs`, a helper that stalls, and that one stays. The tool's notice comes at thirty minutes: a run
 * here has no clock of its own and pi-subagents gives a `bash` or an MCP tool none, so one open that long is stuck and cx may look, while
 * a check's own tools end long before. It goes on each call of cx's that starts runs and names no `control`, and on each job this
 * package starts; a resumed run keeps the control it started with.
 */
export const HELPER_CONTROL = { activeNoticeAfterMs: 30 * 60_000 } as const;

/** A fresh copy for a call, which pi-subagents may hold and change. */
export const helperControl = (): { activeNoticeAfterMs: number } => ({ ...HELPER_CONTROL });

/**
 * A field of cx's call as pi-subagents reads it after this hook: a value of `"null"`, and a `workflow` of `"false"`, it reads as not
 * given, since some models fill each unset field so (`flattenSubagentToolOptions`, `src/extension/subagent-options.js:18–20` in
 * 0.90.0, not exported by the package, so its one rule is mirrored here).
 */
const given = (bag: unknown, key: string): boolean => {
  if (typeof bag !== "object" || bag === null || Array.isArray(bag)) return false;
  const value = (bag as Record<string, unknown>)[key];
  return value !== undefined && value !== "null" && !(key === "workflow" && value === "false");
};


export function handOut(pi: ExtensionAPI): void {
  pi.on("before_agent_start", (event) => {
    const guidelines = event.systemPromptOptions.toolGuidelines ??= {};
    guidelines[SUBAGENT_TOOL] = [...(guidelines[SUBAGENT_TOOL] ?? []), HAND_OUT, TO_HELPER, GO_ON, FORK];
  });
  pi.on("tool_call", (event) => {
    if (event.toolName !== SUBAGENT_TOOL) return;
    const input = event.input as Record<string, unknown>;
    const named = [input, input["options"]].some((bag) => given(bag, "timeoutMs") || given(bag, "maxRuntimeMs"));
    // A call with no `action` starts runs; one with an action manages them, and a resume is given no limit by pi-subagents.
    if (given(input, "action")) return;
    if (!named) input["timeoutMs"] = NO_CLOCK_MS;
    if (![input, input["options"]].some((bag) => given(bag, "control"))) input["control"] = helperControl();
  });
}

export default function (pi: ExtensionAPI): void {
  handOut(pi);
}
