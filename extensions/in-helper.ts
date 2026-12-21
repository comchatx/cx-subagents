import { existsSync, mkdirSync, readdirSync, readFileSync, watch } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { writeWhole } from "./helper-line.mjs";

/** The run's folder, which the runner hands the helper's pi. */
export const RUN_ENV = "CX_HELPER_RUN";
/** The tool a helper asks cx with: the name a helper's own words may give it, as the guard's helper does. */
export const ASK_TOOL = "contact_supervisor";
const REASONS = ["need_decision", "interview_request", "progress_update"] as const;

const PARAMS = Type.Object({
  reason: Type.Union(REASONS.map((one) => Type.Literal(one))),
  message: Type.Optional(Type.String()),
});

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
 * Inside a helper alone: `contact_supervisor` asks cx. A decision or an interview waits for cx's answer, which comes back as the tool's
 * result; a progress note is handed on and the helper goes on. The question is a file in the run's `asks/`, the answer one beside it.
 */
export function inHelper(pi: ExtensionAPI, dir: string | undefined = process.env[RUN_ENV]): void {
  if (dir === undefined || dir === "") return;
  pi.registerTool({
    name: ASK_TOOL,
    label: "Ask cx",
    description: "Contact cx, who handed you this work, for a blocking decision, a structured interview, or a progress update.",
    parameters: PARAMS,
    async execute(_id, params, signal) {
      const message = params.message?.trim() ?? "";
      if (message === "" && params.reason !== "interview_request") throw new Error("message is required for decisions and progress updates.");
      const asks = join(dir, "asks");
      mkdirSync(asks, { recursive: true });
      const n = readdirSync(asks).filter((name) => /^\d+\.json$/.test(name)).length + 1;
      writeWhole(join(asks, `${n}.json`), JSON.stringify({ reason: params.reason, message, at: Date.now() }));
      if (params.reason === "progress_update") return { content: [{ type: "text", text: "cx was told." }], details: { asked: n, reason: params.reason } };
      const answer = await answered(join(asks, `${n}.answer.json`), signal);
      if (answer === undefined) throw new Error("The question was withdrawn before cx answered.");
      return { content: [{ type: "text", text: `**cx's answer:**\n${answer}` }], details: { asked: n, reason: params.reason } };
    },
  });
}

export default function (pi: ExtensionAPI): void {
  inHelper(pi);
}
