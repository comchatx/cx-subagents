import { closeSync, existsSync, openSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { holder, readJob, readStatus, rootOf, runDir, runs, settle } from "./helper-line.mjs";
import { message, openAsk, pause, standing, start, stop, unknownRun, type Asked } from "./helper-ops.js";
import { ownerOf, QUESTION } from "./helper-runs.js";
import { DUE, DUE_STATE, GENERAL, namedHelper, notStarted, RUN, RUN_STATE, type DueRequest, type RunRequest, type RunState } from "./one-job.js";
import { watchRuns, type Status } from "./run-watch.js";

/** The process a helper's own pi runs in, as the runner marks it: nothing of this package's runs there but what the helper loads itself. */
export const CHILD = "PI_SUBAGENT_CHILD";
export const inHelper = (): boolean => process.env[CHILD] === "1";

/** The steward's count of helpers at work, kept in the shape it reads (`comchatx/comchatx` `src/sandbox/steward/work.ts`). */
export const WIDGET = "subagent-async";
const SNAPSHOT = "PI_SUBAGENT_ASYNC_JSON:";
const SNAPSHOT_KIND = "pi-subagents.async-status-snapshot";
export const widgetLine = (states: readonly ("running" | "queued")[]): string[] | undefined =>
  states.length === 0 ? undefined : [`${SNAPSHOT}${JSON.stringify({ kind: SNAPSHOT_KIND, version: 1, runs: states.map((state) => ({ state })) })}`];

/** An end reaches the chat as the helpers' own message, which the plugin names 帮手的消息 (`comchatx.notices`). */
export const END = "subagent-notify";
export const OPEN = "cx-helper-open";
/** The most of a run's result cx is handed in the message that tells its end; the whole is in the run's `result.md`. */
const RESULT_MAX = 40_000;
const ENDS: ReadonlySet<string> = new Set(["done", "failed", "stopped", "paused"]);

/** What cx reads of the helpers: a helper's work in the background, its card, its line, its words, its question. */
export const START_GUIDE = [
  "A helper does a piece of work in the background, with the skills and plugins the seller installed, and its end wakes you; waiting on it in the same turn holds the seller's chat until it ends. Work that would hold the chat for many minutes can go to a helper: which work that is, is your judgement.",
  "The first line of `task` is the helper's name on its card on the 帮手 tab of the seller's 看板 and in the chat, a few words naming the work; the work itself follows on the next lines. `helper_start({\"agent\": \"helper\", \"task\": \"Three titles\\nWrite three titles for this power bank: 20,000 mAh, 65 W.\"})` starts one.",
  "A helper does one job at a time: a job for a helper that is on another one is 排队中 and starts when that one ends.",
  "A helper started with `fork: true` carries your conversation and is told no folder of its own.",
];
export const MESSAGE_GUIDE = [
  "A message that begins **@name** is the seller's words for their helper of that name on the 看板: pass them on with `helper_message`, and leave a helper the seller paused or stopped as it is until the seller asks otherwise.",
  "More of the same work goes on with the run that did it, by `helper_message`, which keeps its card, its files and what it read: within minutes of its last step that is cheap, and later it reads its whole earlier run again; unrelated work starts a new helper. A run that failed goes on with the model it started with, so what is left of its work starts a new helper.",
];

const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {});
const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() !== "" ? value : undefined);
const reply = (words: string, details: Record<string, unknown> = {}) => ({ content: [{ type: "text" as const, text: words }], details });
/** A marker made once: of two who make it, one does. Only the one that made it tells cx. */
const once = (file: string): boolean => { try { closeSync(openSync(file, "wx")); return true; } catch { return false; } };

/** How a run's end reads to cx: its state as the page says it, and what it returned or why it ended. */
export function endWords(run: string, status: Status, dir: string): string {
  const state = standing(dir) ?? String(status.state);
  let result = "";
  if (status.result !== undefined) { try { result = readFileSync(join(dir, status.result), "utf8").trim(); } catch { /* none */ } }
  if (result.length > RESULT_MAX) result = `${result.slice(0, RESULT_MAX)}…\n(The whole is in ${join(dir, status.result ?? "")}.)`;
  const why = status.state === "failed" && status.error !== undefined ? `\n${status.error}` : "";
  return `Helper run ${run} (${status.agent ?? GENERAL}) ended: ${state}.${why}${result === "" ? "" : `\nWhat it returned:\n${result}`}`;
}

/**
 * cx's side of the helpers: the five tools; each run's end, each question a run asks and each tool open long, told to cx once, at the next
 * session where none was open, by a marker made in the run's folder before it is told; the steward's count of helpers at work; and the jobs
 * another package asks for on the bus. Nothing of it runs inside a helper.
 */
export function helpers(pi: ExtensionAPI, options: { readonly cli?: string } = {}): void {
  if (inHelper()) return;
  let cwd: string | undefined;
  let ui: ExtensionContext["ui"] | undefined;
  /** cx's model as last seen, which a job another package asks for starts on, as a job cx hands out does. */
  let model: string | undefined;
  const seen = (ctx: ExtensionContext): void => { cwd = ctx.cwd; ui = ctx.ui; if (ctx.model !== undefined) model = `${ctx.model.provider}/${ctx.model.id}`; };
  const owner = (): string => (cwd === undefined ? "" : ownerOf(cwd));
  const atWork = new Map<string, "running" | "queued">();
  const keyed = new Map<string, string>();

  const tell = (customType: string, content: string, details: Record<string, unknown>): void => {
    pi.sendMessage({ customType, content, display: customType === END, details }, { triggerTurn: true, deliverAs: "steer" });
  };
  const report = (key: string, agent: string, state: RunState["state"], at: number, started?: number): void => {
    const said = { version: 1, key, agent, state, at, ...(started === undefined ? {} : { started }) } satisfies RunState;
    pi.events.emit(RUN_STATE, said);
    pi.events.emit(DUE_STATE, { ...said, by: agent });
  };
  const count = (): void => { ui?.setWidget(WIDGET, widgetLine([...atWork.values()])); };

  /** Each question a run asks, told once. */
  const asks = (run: string, dir: string, agent: string): void => {
    let names: string[];
    try { names = readdirSync(join(dir, "asks")).filter((name) => /^\d+\.json$/.test(name)); } catch { return; }
    for (const name of names.sort()) {
      let ask: Record<string, unknown>;
      try { ask = record(JSON.parse(readFileSync(join(dir, "asks", name), "utf8"))); } catch { continue; }
      if (!once(join(dir, "asks", name.replace(/\.json$/, ".told")))) continue;
      const waits = ask["reason"] !== "progress_update";
      // An interview asks for an answer in a shape: cx is shown the shape, and answers in JSON.
      const shape = ask["reason"] === "interview_request"
        ? `\nIt asks for a structured answer: reply with JSON, optionally in a \`\`\`json fence, matching this interview.${ask["interview"] === undefined ? "" : `\n${JSON.stringify(ask["interview"], null, 2)}`}`
        : "";
      tell(QUESTION, `Helper run ${run} (${agent}) ${waits ? "asks you, and is 等待 cx 回答" : "tells you how it goes"}:\n${String(ask["message"] ?? "")}${shape}${waits ? `\nAnswer with helper_message, run ${run}.` : ""}`, { run, reason: ask["reason"] });
    }
  };

  const watcher = watchRuns(() => (cwd === undefined ? undefined : rootOf(cwd)), owner, (run, dir, now) => {
    // A run its helper has taken, whose runner is starting, is at work already.
    const state = now.state === "queued" && cwd !== undefined && now.agent !== undefined && holder(rootOf(cwd), now.agent) === run ? "working" : String(now.state);
    if (state === "working") atWork.set(run, "running"); else if (state === "queued") atWork.set(run, "queued"); else atWork.delete(run);
    count();
    if (now.key !== undefined && now.agent !== undefined) {
      const said = `${state} ${now.startedAt ?? ""} ${now.endedAt ?? ""}`;
      if (keyed.get(run) !== said) {
        keyed.set(run, said);
        if (state === "queued") report(now.key, now.agent, "waiting", now.askedAt ?? Date.now());
        else if (state === "working" && now.startedAt !== undefined) report(now.key, now.agent, "running", now.startedAt, now.startedAt);
        else if (ENDS.has(state) || state === "off") report(now.key, now.agent, state === "off" ? "failed" : state as RunState["state"], now.endedAt ?? Date.now(), now.startedAt);
      }
    }
    // A run a stop of the computer cut is told as an end too, once a cut: its leg's start names it, a cut run having no end time.
    const told = ENDS.has(state) && now.endedAt !== undefined ? `told-${now.endedAt}` : state === "off" ? `told-off-${now.startedAt ?? 0}` : undefined;
    if (told !== undefined && once(join(dir, told))) tell(END, endWords(run, now, dir), { run, state });
    if (now.open?.since !== undefined && once(join(dir, `open-${now.open.since}`))) {
      tell(OPEN, `Helper run ${run} (${now.agent ?? GENERAL}) has had one tool, ${now.open.tool ?? "a tool"}, open for 30 minutes, and is still 正在处理. helper_status shows it, and helper_stop stops it.`, { run });
    }
  });
  // Questions are files beside the status, which a question does not change: they are read at the same pace.
  const questions = setInterval(() => {
    if (cwd === undefined) return;
    const root = rootOf(cwd);
    for (const run of atWork.keys()) {
      const dir = runDir(root, run);
      if (existsSync(join(dir, "asks"))) asks(run, dir, String(readJob(dir)?.agent ?? GENERAL));
    }
  }, 1_000);
  questions.unref();

  // A run a stop of the computer cut is marked off before anything reads it, so every reader takes it as ended.
  pi.on("session_start", (_event, ctx) => { seen(ctx); settle(rootOf(ctx.cwd)); watcher.look(); });
  pi.on("model_select", (_event, ctx) => { seen(ctx); });
  pi.on("session_shutdown", () => { watcher.stop(); clearInterval(questions); });

  const asked = (ctx: ExtensionContext, agent: string, task: string, fork: boolean): Asked => ({
    cwd: ctx.cwd, agent, task, owner: ownerOf(ctx.cwd), cli: options.cli,
    model: ctx.model === undefined ? undefined : `${ctx.model.provider}/${ctx.model.id}`, thinking: pi.getThinkingLevel(),
    fork: fork ? ctx.sessionManager.getSessionFile() : undefined,
  });

  pi.registerTool({
    name: "helper_start",
    label: "Start a helper",
    description: "Hands a piece of work to a helper, which does it in the background on a card of its own on the 帮手 tab of the seller's 看板. Answers the run's id.",
    promptSnippet: "Hand a piece of work to a helper in the background",
    promptGuidelines: START_GUIDE,
    parameters: Type.Object({
      agent: Type.Optional(Type.String({ description: `The helper's name; ${GENERAL}, cx's general helper, where none is given.` })),
      task: Type.String({ description: "The work, whole: its first line names it, and the work follows." }),
      fork: Type.Optional(Type.Boolean({ description: "Start from your own conversation." })),
    }),
    async execute(_id, params, _signal, _update, ctx) {
      seen(ctx);
      const done = start(asked(ctx, params.agent?.trim() || GENERAL, params.task, params.fork === true));
      watcher.look();
      return reply(done.words, done.ok ? { run: done.run } : { refused: true });
    },
  });
  pi.registerTool({
    name: "helper_message",
    label: "Message a helper",
    description: "Words to a helper's run: your answer to its question, taken in at its next step while it works, or going on with them once it has paused or ended.",
    promptGuidelines: MESSAGE_GUIDE,
    parameters: Type.Object({ run: Type.String(), message: Type.String() }),
    async execute(_id, params, _signal, _update, ctx) {
      seen(ctx);
      const done = message(ctx.cwd, params.run.trim(), params.message);
      watcher.look();
      return reply(done.words, done.ok ? { run: done.run } : { refused: true });
    },
  });
  pi.registerTool({
    name: "helper_pause",
    label: "Pause a helper",
    description: "Pauses a helper's run at its next step; it keeps what it did and goes on with helper_message.",
    parameters: Type.Object({ run: Type.String() }),
    async execute(_id, params, _signal, _update, ctx) {
      const run = params.run.trim();
      return reply(pause(ctx.cwd, run) ? `Helper run ${run} pauses at its next step (已暂停).` : `Helper run ${run} is ${standing(runDir(rootOf(ctx.cwd), run)) ?? "not known"}, so nothing was paused.`);
    },
  });
  pi.registerTool({
    name: "helper_stop",
    label: "Stop a helper",
    description: "Stops a helper's run for good (已停止); a stopped run does not go on.",
    parameters: Type.Object({ run: Type.String() }),
    async execute(_id, params, _signal, _update, ctx) {
      const run = params.run.trim();
      return reply(stop(ctx.cwd, run) ? `Helper run ${run} stops at its next step (已停止).` : `Helper run ${run} is ${standing(runDir(rootOf(ctx.cwd), run)) ?? "not known"}, so nothing was stopped.`);
    },
  });
  pi.registerTool({
    name: "helper_status",
    label: "Helpers' status",
    description: "Where one helper run stands, or every run at work and 排队中, in the words of the 帮手 tab.",
    parameters: Type.Object({ run: Type.Optional(Type.String()) }),
    async execute(_id, params, _signal, _update, ctx) {
      const root = rootOf(ctx.cwd);
      const one = params.run?.trim();
      if (one !== undefined && one !== "") {
        const dir = runDir(root, one);
        const said = standing(dir);
        if (said === undefined) return reply(unknownRun(one));
        const ask = openAsk(dir);
        return reply(`Helper run ${one} (${String(readJob(dir)?.agent ?? GENERAL)}): ${said}.${ask === undefined ? "" : `\nIts question: ${ask.message}`}`);
      }
      const lines = runs(root).flatMap((run) => {
        const said = standing(runDir(root, run));
        const job = readJob(runDir(root, run));
        const at = Number(readStatus(runDir(root, run))?.askedAt ?? 0);
        return said === "排队中" || said === "正在处理" || said === "等待 cx 回答" ? [{ at, line: `- ${run} (${String(job?.agent ?? GENERAL)}): ${said} · ${String(job?.task ?? "").split("\n")[0]}` }] : [];
      }).sort((a, b) => a.at - b.at).map((one) => one.line);
      return reply(lines.length === 0 ? "No helper is at work or 排队中." : lines.join("\n"));
    },
  });

  /** A job another package asks for: in its helper's line, unless that task's earlier occurrence is still on its way. */
  const take = (agent: string, task: string, key: string, name: string | undefined): void => {
    if (cwd === undefined) return;
    const root = rootOf(cwd);
    const onItsWay = runs(root).some((run) => { const status = readStatus(runDir(root, run)); return status?.key === key && (status.state === "queued" || status.state === "working"); });
    if (onItsWay) return;
    const done = start({ cwd, agent, task, key, owner: owner(), cli: options.cli, model, thinking: pi.getThinkingLevel(), ...(name === undefined ? {} : { title: name }) });
    if (done.ok) { watcher.look(); return; }
    const job = { key, agent, ...(name === undefined ? {} : { name }) };
    report(key, agent, "not-started", Date.now());
    pi.sendMessage({ customType: "cx-subagents-job", content: notStarted(job, done.words, done.gone?.off === true ? done.gone.name : undefined), display: false }, { triggerTurn: true, deliverAs: "followUp" });
  };
  pi.events.on(RUN, (data) => {
    const request = data as RunRequest;
    const agent = text(request?.agent)?.trim();
    if (request?.version !== 1 || agent === undefined || typeof request.task !== "string") return;
    request.taken = true;
    take(agent, request.task, text(request.key) ?? request.task, text(request.name)?.trim());
  });
  pi.events.on(DUE, (data) => {
    const request = data as DueRequest;
    const named = request?.version === 1 && typeof request.key === "string" ? namedHelper(request.prompt) : undefined;
    if (named === undefined) return;
    request.taken = { by: "cx-subagents" };
    take(named.agent, named.task, request.key, text(request.name)?.trim());
  });
}

export default function (pi: ExtensionAPI): void {
  helpers(pi);
}
