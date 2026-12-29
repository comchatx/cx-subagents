import { existsSync, mkdirSync, readdirSync, readFileSync, watch } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { givenAt, NOW, writeWhole } from "./helper-line.js";

/** The run's folder, which the runner hands the helper's pi. */
export const RUN_ENV = "CX_HELPER_RUN";
/** The tool a helper asks cx with: the name a helper's own words may give it, as the guard's helper does. */
export const ASK_TOOL = "contact_supervisor";
/** The length, in tokens, past which a helper's conversation is made short when a stretch of its work has ended. */
const LONG = 100_000;
const PARAMS = Type.Object({ message: Type.String() });

/** cx's answer to the question, when it is written beside it. */
function answered(file: string, signal: AbortSignal | undefined): Promise<string | undefined> {
  return new Promise((done) => {
    const read = (): boolean => {
      if (!existsSync(file)) return false;
      try { done(String((JSON.parse(readFileSync(file, "utf8")) as { text?: unknown }).text ?? "")); } catch { return false; }
      return true;
    };
    if (read()) return;
    const poll = setInterval(() => { if (read()) stop(); }, 1_000);
    let watcher: ReturnType<typeof watch> | undefined;
    try { watcher = watch(join(file, ".."), () => { if (read()) stop(); }); watcher.on("error", () => undefined); } catch { /* the poll reads it */ }
    const stop = (): void => { clearInterval(poll); watcher?.close(); };
    signal?.addEventListener("abort", () => { stop(); done(undefined); }, { once: true });
  });
}

/**
 * How many commands the helper runs in the background, by pi-background's own count, told to its runner, which keeps pi open while one
 * runs. It is told before pi says it has settled, so a helper that only started a command is not ended with it.
 */
function tellCommands(pi: ExtensionAPI): void {
  let told = 0;
  let tick: NodeJS.Timeout | undefined;
  const tell = (ctx: ExtensionContext): void => {
    const count = (globalThis as Record<symbol, unknown>)[Symbol.for("pi-background.running")];
    const now = typeof count === "function" ? Number(count()) || 0 : 0;
    if (now === told) return;
    told = now;
    ctx.ui.setWidget("cx-helpers.commands", [String(now)]);
  };
  pi.on("session_start", (_event, ctx) => { tick = setInterval(() => tell(ctx), 1_000); });
  pi.on("agent_settled", (_event, ctx) => tell(ctx));
  pi.on("session_shutdown", () => clearInterval(tick));
}

/**
 * A helper's conversation is kept for good, so a long one is made short by pi's own compaction, once its work is said and before its runner
 * hears of the end. Words that come meanwhile wait in pi's queue. One that cannot be made short stays as it is until the next stretch's end.
 */
function keepShort(pi: ExtensionAPI): void {
  pi.on("agent_settled", async (event, ctx) => {
    if (event.aborted || (ctx.getContextUsage()?.tokens ?? 0) <= LONG) return;
    await new Promise<void>((done) => ctx.compact({ onComplete: () => done(), onError: () => done() }));
  });
}

/**
 * Inside a helper alone: `contact_supervisor` asks cx, and waits for cx's answer, which comes back as the tool's result. The question is a
 * file in the run's `asks/`, the answer one beside it.
 */
export function inHelper(pi: ExtensionAPI, dir: string | undefined = process.env[RUN_ENV]): void {
  if (dir === undefined || dir === "") return;
  tellCommands(pi);
  keepShort(pi);
  pi.registerTool({
    name: ASK_TOOL,
    label: "Ask cx",
    description: "Ask cx, who handed you this work, for a decision you need to go on. The answer comes back as the result.",
    parameters: PARAMS,
    async execute(_id, params, signal) {
      const message = params.message.trim();
      if (message === "") throw new Error("message is required.");
      const asks = join(dir, "asks");
      mkdirSync(asks, { recursive: true });
      const n = readdirSync(asks).filter((name) => /^\d+\.json$/.test(name)).length + 1;
      writeWhole(join(asks, `${n}.json`), JSON.stringify({ message, at: Date.now() }));
      const answer = await answered(join(asks, `${n}.answer.json`), signal);
      if (answer === undefined) throw new Error("The question was withdrawn before cx answered.");
      return { content: [{ type: "text", text: `${givenAt()}\n\n**cx's answer:**\n${answer}\n\n${NOW}` }], details: { asked: n } };
    },
  });
}

export default function (pi: ExtensionAPI): void {
  inHelper(pi);
}
