import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, watch } from "node:fs";
import { randomUUID } from "node:crypto";
import { giver, ORPHAN, type Request } from "./peer.js";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { givenAt, NOW, writeWhole } from "./helper-line.js";

/** The run's folder, which the runner hands the helper's pi. */
export const RUN_ENV = "CX_HELPER_RUN";
/** The tool a helper asks cx with: the name a helper's own words may give it, as the guard's helper does. */
export const ASK_TOOL = "contact_supervisor";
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
 * Inside a helper alone: `contact_supervisor` asks cx, and waits for cx's answer, which comes back as the tool's result. The question is a
 * file in the run's `asks/`, the answer one beside it.
 */
export function inHelper(pi: ExtensionAPI, dir: string | undefined = process.env[RUN_ENV]): void {
  if (dir === undefined || dir === "") return;
  tellCommands(pi);
  const parent = giver(dir);
  const send = async (q: Request, signal?: AbortSignal, call?: string) => {
    const folder = join(dir, "peers");
    mkdirSync(folder, { recursive: true });
    const file = join(folder, `${randomUUID()}.json`);
    writeWhole(file, JSON.stringify({ ...q, call, at: Date.now() }));
    const text = await answered(`${file}.ack`, signal);
    if (text === undefined) {
      if (q.op !== "start") rmSync(file, { force: true });
      throw new Error("Interrupted.");
    }
    rmSync(`${file}.ack`, { force: true });
    return text;
  };
  pi.registerTool({
    name: "peer", label: "Work with another helper",
    description: "List helpers, start one by name with text, ask a busy one, or reply by ticket. Start returns immediately unless review names a workspace file: then it returns the review or yields to incoming messages. Only a final decision goes to cx.",
    parameters: Type.Object({
      op: Type.Union([Type.Literal("list"), Type.Literal("start"), Type.Literal("ask"), Type.Literal("reply"), Type.Literal("approve"), Type.Literal("final_reject")]),
      to: Type.Optional(Type.String()), text: Type.Optional(Type.String()), ticket: Type.Optional(Type.String()), review: Type.Optional(Type.String()),
    }, { additionalProperties: false }),
    async execute(_id, { op, to, text, ticket, review }, signal) {
      const result = await send({ op, to, text, ticket, review }, signal, _id);
      return { content: [{ type: "text", text: result }], details: {} };
    },
  });
  pi.registerTool({
    name: ASK_TOOL,
    label: "Ask cx",
    description: "Ask whoever handed you this work for a decision. Only cx can ask the seller.",
    parameters: PARAMS,
    async execute(_id, params, signal) {
      const message = params.message.trim();
      if (message === "") throw new Error("message is required.");
      if (parent) {
        const reply = await send({ op: "ask", to: "giver", text: message }, signal);
        if (reply !== ORPHAN) return { content: [{ type: "text", text: reply }], details: { asked: 0 } };
      }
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
