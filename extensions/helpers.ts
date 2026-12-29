import { closeSync, existsSync, openSync, readdirSync, readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { endUnheard, firstLine, newHelper, personDir, TAB } from "./board-cards.js";
import { called, helpersIn, noticed, toStart } from "./helper-files.js";
import { AT_WORK, pieces, readJob, readStatus, rootOf, runDir, runs, settle } from "./helper-line.js";
import { helperNames, meant, message, mindOf, openAsk, pause, settingUp, standing, start, stop, unknownRun, type Asked, type Done } from "./helper-ops.js";
import { folderOf, ownerOf, QUESTION } from "./helper-runs.js";
import { removeHelper, stopAll } from "./remove-helper.js";
import { DUE, DUE_STATE, GENERAL, namedHelper, notStarted, RUN, RUN_STATE, type DueRequest, type RunRequest, type RunState } from "./one-job.js";
import { selfListed } from "./agents.js";
import { clearOld, quietEnd, toldMark } from "./old-runs.js";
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
  "A helper is a pi session of its own beside yours, with a name, a face, a folder and one conversation it keeps. It works in the background with the skills and plugins the seller installed. The end of its work wakes you; waiting on it in the same turn holds the seller's chat until it ends.",
  "`helper_start` hands a helper a piece of work. With the name of a helper that is here, the work goes into that helper's conversation: an idle one starts on it, and one at work reads it after its current step and settles itself what comes first; the end of that stretch brings what it said of all of it. With a name no helper has, it makes a new helper of that name, which starts knowing only the task.",
  "The first line of `task` names the work on the helper's card on the 帮手 tab of the seller's 看板 and in the chat; the work itself follows on the next lines. `title` is a new helper's name as the seller reads it.",
  "`helper_status` lists the helpers here, each with what it is doing and what it did last.",
  "A helper that is to go on working has Instructions (指令) in a file of its own: the cx-subagents skill says what you write there.",
  "A command a helper runs in the background keeps it at work until the command ends.",
  "`fork: true` makes a new helper that starts with your conversation and is told no folder of its own.",
];
/** The helpers here as a session starts, a line each, beside the guide. */
export const hereGuide = (helpers: readonly { readonly name: string; readonly title?: string | undefined }[]): string[] =>
  helpers.length === 0 ? [] : [`The helpers here as this session started: ${helpers.map((one) => called(one.name, one.title)).join(", ")}.`];
export const MESSAGE_GUIDE = [
  "A message that begins **@name** is the seller's words for their helper of that name on the 看板: `helper_message` passes them on. A helper the seller paused or stopped stays so until the seller asks otherwise.",
];

const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {});
const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() !== "" ? value : undefined);
const reply = (words: string, details: Record<string, unknown> = {}) => ({ content: [{ type: "text" as const, text: words }], details });
/** A marker made once: of two who make it, one does. Only the one that made it tells cx. */
const once = (file: string): boolean => { try { closeSync(openSync(file, "wx")); return true; } catch { return false; } };

/** The scheduled tasks a run holds, each with when it came due. */
const keysOf = (dir: string): ReadonlyMap<string, number> => new Map([readStatus(dir) ?? {}, ...pieces(dir)].flatMap((one) => (typeof one.key === "string" ? [[one.key, one.at ?? one.askedAt ?? 0] as const] : [])));

/** One helper's runs, but those paused or stopped before they began, the latest last: it is the one cx means by the helper's name. */
const runsOf = (root: string, name: string, owner: string) => runs(root).flatMap((run) => {
  const dir = runDir(root, run), status = readStatus(dir);
  return status?.agent === name && (status.owner ?? "") === owner && (status.startedAt !== undefined || status.state === "queued") ? [{ run, dir, status }] : [];
}).sort((a, b) => (a.status.startedAt ?? Infinity) - (b.status.startedAt ?? Infinity));
const latest = (cwd: string, name: string): string => runsOf(rootOf(cwd), name.trim(), ownerOf(cwd)).at(-1)?.run ?? name.trim();

const SETTING_UP = " It is reading the instructions the seller just wrote for it, and has been given no other work yet.";
/** One helper as cx reads it: its latest run and how that stands, and how many pieces of work it has done. */
function helperLine(root: string, name: string, owner: string, shown: string): string {
  const own = runsOf(root, name, owner);
  const last = own.at(-1);
  if (last === undefined) return `- ${shown}: no work yet`;
  const given = pieces(last.dir).map((one: { title?: unknown; text?: unknown }) => firstLine(String(one.title ?? one.text)));
  const done = own.filter((one) => one.status.state === "done").reduce((n, one) => n + (pieces(one.dir).length || (one.status.pieces ?? 0)), 0);
  const when = last.status.endedAt === undefined ? "" : `, ${new Date(last.status.endedAt).toISOString().slice(0, 16)}Z`;
  return `- ${shown}: ${standing(last.dir)}${settingUp(last.dir) && `.${SETTING_UP}`} · ${(given.length > 0 ? given : [firstLine(String(readJob(last.dir)?.title ?? readJob(last.dir)?.task ?? ""))]).map((one: string) => `“${one}”`).join(", ")}${when}; ${done} done`;
}

/** How a run's end reads to cx: its helper as `called` says it, its state as the page says it, and what it returned or why it ended. */
export function endWords(status: Status, dir: string, shown: string = status.agent ?? GENERAL): string {
  const state = standing(dir) ?? String(status.state);
  let result = "";
  if (status.result !== undefined) { try { result = readFileSync(join(dir, status.result), "utf8").trim(); } catch { /* none */ } }
  if (result.length > RESULT_MAX) result = `${result.slice(0, RESULT_MAX)}…\n(The whole is in ${join(dir, status.result ?? "")}.)`;
  const why = status.byUpdate === true ? "\nStopped by an update. Ask again if you still want it." : status.state === "failed" && status.error !== undefined ? `\n${status.error}` : "";
  // A question goes with the pi that asked it: one the computer's stop took is told as what was asked, never as one that waits.
  const ask = status.state === "off" || status.state === "failed" ? openAsk(dir) : undefined;
  const left = ask === undefined ? "" : `\nBefore that it had asked you this, which nobody answered. It no longer waits for an answer:\n${ask.message}`;
  return `${shown} ended: ${state}.${why}${left}${result === "" ? "" : `\nWhat it returned:\n${result}`}`;
}

/**
 * cx's side of the helpers: the five tools; each run's end, each question a run asks and each tool open long, told to cx once, at the next
 * session where none was open, by a marker made in the run's folder once cx's conversation holds it; the steward's count of helpers at work; and the jobs
 * another package asks for on the bus. Nothing of it runs inside a helper.
 */
export function helpers(pi: ExtensionAPI, options: { readonly cli?: string } = {}): void {
  if (inHelper()) return;
  let cwd: string | undefined;
  let ui: ExtensionContext["ui"] | undefined;
  /** The session as last seen, whose model a job another package asks for starts on, as a job cx hands out does. */
  let last: ExtensionContext | undefined;
  const seen = (ctx: ExtensionContext): void => { cwd = ctx.cwd; ui = ctx.ui; last = ctx; };
  const owner = (): string => (cwd === undefined ? "" : ownerOf(cwd));
  /** A helper as cx is told of it, with the name on its card: the seller knows it by no other. */
  const shown = (agent: string): string => { const person = cwd === undefined ? undefined : personDir(cwd); return called(agent, person === undefined ? undefined : helpersIn(join(person, TAB)).get(agent)?.title.zh); };
  /** The same helper in a notice, which may be the first cx hears of it. */
  const notice = (agent: string, call = false): string => { const person = cwd === undefined ? undefined : personDir(cwd); return person === undefined ? agent : noticed(join(person, TAB), agent, call); };
  /** A start that throws, on a full disk say, is one that did not start, so whoever asked for it is told. */
  const begin = (asked: Asked): Done => { try { return start(asked); } catch (error) { return { ok: false, words: error instanceof Error ? error.message : String(error) }; } };
  const atWork = new Set<string>();
  /** Whether cx's turn is over and nothing handed to it starts another. */
  let atRest = true;
  let counted = "";
  /** Whether a run's question waits for the seller's next message: cx was handed it and came to rest without an answer. */
  const waits = (run: string): boolean => {
    if (!atRest || cwd === undefined) return false;
    const dir = runDir(rootOf(cwd), run), ask = openAsk(dir), mark = join(dir, "asks", `${ask?.n}.told`);
    return ask !== undefined && (handed.has(mark) || existsSync(mark));
  };
  /** The steward's count, said where it changed: a helper that waits so is `queued`, any other at work. */
  const count = (): void => {
    const line = widgetLine([...atWork].map((run) => (waits(run) ? "queued" : "running")));
    if (counted === String(line)) return;
    counted = String(line);
    ui?.setWidget(WIDGET, line);
  };
  const keyed = new Map<string, string>();
  /** When old runs were last cleared here. */
  let cleared = 0;

  /** What pi was handed and the conversation does not hold yet, by its marker's path or, with no run of its own, a word; `again`, handed over twice. */
  const handed = new Map<string, { readonly send: (deliverAs: "steer" | "followUp" | "nextTurn") => void; again: boolean }>();
  const tell = (mark: string, customType: string, content: string, details: Record<string, unknown>, deliverAs: "steer" | "followUp" = "steer"): void => {
    if (handed.has(mark) || existsSync(mark)) return;
    const wakes = details["reason"] !== "progress_update";
    const send = (how: "steer" | "followUp" | "nextTurn"): void => { pi.sendMessage({ customType, content, display: customType === END, details: { ...details, mark } }, { triggerTurn: wakes, deliverAs: how }); if (wakes && how !== "nextTurn") atRest = false; };
    // A helper's word on how it goes starts no turn. pi names no such message back, so it is told as it is handed over, once: lost there, it is not told again.
    if (!wakes) { if (once(mark)) send(deliverAs); return; }
    handed.set(mark, { send, again: false });
    send(deliverAs);
  };
  pi.on("message_end", (event) => {
    const mark = record(record(event.message)["details"])["mark"];
    if (typeof mark === "string" && handed.delete(mark) && isAbsolute(mark)) once(mark);
  });
  // A Stop and a message taken back empty pi's line, these with it, and name none. After a Stop cx stays at rest: they wait for the seller's next message.
  pi.on("agent_start", () => { atRest = false; count(); });
  pi.on("agent_settled", ({ aborted }) => {
    atRest = true;
    for (const one of handed.values()) if (!one.again) { one.again = true; one.send(aborted ? "nextTurn" : "steer"); }
    count();
  });
  const report = (key: string, agent: string, state: RunState["state"], at: number, started?: number): void => {
    const said = { version: 1, key, agent, state, at, ...(started === undefined ? {} : { started }) } satisfies RunState;
    pi.events.emit(RUN_STATE, said);
    pi.events.emit(DUE_STATE, { ...said, by: agent });
  };

  /** Each question a run asks, told once. */
  const asks = (run: string, dir: string, agent: string): void => {
    let names: string[];
    try { names = readdirSync(join(dir, "asks")).filter((name) => /^\d+\.json$/.test(name)); } catch { return; }
    for (const name of names.sort()) {
      let ask: Record<string, unknown>;
      try { ask = record(JSON.parse(readFileSync(join(dir, "asks", name), "utf8"))); } catch { continue; }
      const mark = join(dir, "asks", name.replace(/\.json$/, ".told"));
      if (existsSync(mark)) continue;
      const waits = ask["reason"] !== "progress_update";
      // An interview asks for an answer in a shape: cx is shown the shape, and answers in JSON.
      const shape = ask["reason"] === "interview_request"
        ? `\nIt asks for a structured answer: reply with JSON, optionally in a \`\`\`json fence, matching this interview.${ask["interview"] === undefined ? "" : `\n${JSON.stringify(ask["interview"], null, 2)}`}`
        : "";
      tell(mark, QUESTION, `${notice(agent, waits)} ${waits ? "asks you, and is 等待 cx 回答" : "tells you how it goes"}:\n${String(ask["message"] ?? "")}${shape}${waits ? `\nAnswer with helper_message.` : ""}`, { run, reason: ask["reason"] });
    }
  };

  const watcher = watchRuns(() => (cwd === undefined ? undefined : rootOf(cwd)), owner, (run, dir, now) => {
    // A run whose runner is starting is at work already.
    const state = now.state === "queued" ? "working" : String(now.state);
    if (state === "working") atWork.add(run); else atWork.delete(run);
    count();
    for (const [key, at] of keysOf(dir)) {
      const said = `${state} ${now.startedAt ?? ""} ${now.endedAt ?? ""}`;
      if (now.agent === undefined || (now.startedAt === undefined && now.byUpdate !== true) || keyed.get(`${run} ${key}`) === said) continue;
      keyed.set(`${run} ${key}`, said);
      const began = Math.max(at, now.startedAt ?? at);
      if (state === "working") report(key, now.agent, "running", began, began);
      else if (ENDS.has(state) || state === "off") report(key, now.agent, state === "off" ? "failed" : state as RunState["state"], now.endedAt ?? Date.now(), began);
    }
    // A run a stop of the computer cut is told as an end too, once a cut. One without its job is an old run, cleared with its marker.
    const told = existsSync(join(dir, "job.json")) ? toldMark(now) : undefined;
    // Due scheduled work alone that ended with nothing to say gives cx no turn.
    if (told !== undefined && !quietEnd(dir, now)) tell(join(dir, told), END, endWords(now, dir, notice(now.agent ?? GENERAL)), { run, state });
    if (now.open?.since !== undefined) {
      tell(join(dir, `open-${now.open.since}`), OPEN, `${notice(now.agent ?? GENERAL, true)} has had one tool, ${now.open.tool ?? "a tool"}, open for 30 minutes, and is still 正在处理. helper_status shows it, and helper_stop stops it.`, { run });
    }
  });
  /** The words a seller gave a helper they added are its first work. Refused, they stand in its 指令 and it rests, and cx is told with them, as at any start refused. */
  const added = (cwd: string, person: string): void => {
    for (const { agent, words, letGo } of toStart(join(person, TAB))) {
      const done = words === "" ? undefined : begin({ cwd, agent, task: words, rules: true, added: true, owner: owner(), cli: options.cli, mind: mindOf(pi, last) });
      if (done?.ok === false) tell(`added ${agent}`, "cx-subagents-job", `The first work of ${notice(agent, true)} did not start. ${done.words}\nThe work it was given:\n${words}`, {}, "followUp");
      try { letGo(); } catch { /* handed over again at the next look */ }
    }
  };
  // Questions are files beside the status, which a question does not change, and a helper the seller adds is a file on its tab: both are read at the same pace.
  const questions = setInterval(() => {
    if (cwd === undefined) return;
    const root = rootOf(cwd), person = personDir(cwd);
    if (person !== undefined) added(cwd, person);
    for (const run of atWork) {
      const dir = runDir(root, run);
      if (existsSync(join(dir, "asks"))) asks(run, dir, String(readJob(dir)?.agent ?? GENERAL));
    }
    // An answer changes no run's status, so the watcher does not hear it.
    count();
  }, 1_000);
  questions.unref();

  // A run a stop of the computer cut is marked off before anything reads it, so every reader takes it as ended.
  pi.on("session_start", (_event, ctx) => { seen(ctx); settle(rootOf(ctx.cwd), ownerOf(ctx.cwd)); clearOld(rootOf(ctx.cwd), ownerOf(ctx.cwd)); cleared = Date.now(); watcher.look(); });
  pi.on("model_select", (_event, ctx) => { seen(ctx); });
  /** Whether the seller's list held this package as the session started: one pi loads from no list is never taken for removed. */
  let listed = false;
  pi.on("session_start", (_event, ctx) => { listed = selfListed(ctx.cwd); });
  pi.on("session_shutdown", async ({ reason }) => {
    watcher.stop();
    clearInterval(questions);
    // Removed or switched off, nobody would be left to stop the helpers, hear their ends or take back the count, which keeps the computer on. An update keeps the package on the list.
    if (reason !== "reload" || !listed || cwd === undefined || selfListed(cwd)) return;
    for (const run of await stopAll(cwd)) for (const key of keysOf(runDir(rootOf(cwd), run)).keys()) report(key, String(readStatus(runDir(rootOf(cwd), run))?.agent), "stopped", Date.now());
    const person = personDir(cwd);
    if (person !== undefined) endUnheard(person, { folder: folderOf });
    atWork.clear();
    count();
  });

  const asked = (ctx: ExtensionContext, agent: string, task: string, fork: boolean): Asked => ({
    cwd: ctx.cwd, agent, task, owner: ownerOf(ctx.cwd), cli: options.cli, makes: true,
    mind: mindOf(pi, ctx),
    fork: fork ? ctx.sessionManager.getSessionFile() : undefined,
  });

  /** Whether cx acts on words the seller wrote on a helper's 指令, by the quote its key puts before them: they are for that helper's file, as those typed on the page are. */
  const onRules = (ctx: ExtensionContext, agent: string): boolean => {
    const said = ctx.sessionManager.getBranch().flatMap((one) => (one.type === "message" && one.message.role === "user" ? [one.message.content] : [])).at(-1);
    return (typeof said === "string" ? said : JSON.stringify(said ?? "").replaceAll('\\"', '"')).includes(`<quote board="${TAB}" card="agent-${agent}.md"`);
  };

  const startTool = (here: readonly string[]): void => pi.registerTool({
    name: "helper_start",
    label: "Start a helper",
    description: "Hands a piece of work to a helper, which does it in the background on its card on the 帮手 tab of the seller's 看板; a name no helper has makes a new helper.",
    promptSnippet: "Hand a piece of work to a helper in the background",
    promptGuidelines: [...START_GUIDE, ...here],
    parameters: Type.Object({
      agent: Type.String({ description: "The helper's name: one that is here, or a new one in letters, digits, _ and -." }),
      task: Type.String({ description: "The work, whole: its first line names it, and the work follows." }),
      title: Type.Optional(Type.String({ description: "A new helper's name as the seller reads it, in the seller's language." })),
      fork: Type.Optional(Type.Boolean({ description: "Make a new helper that starts from your own conversation." })),
    }),
    async execute(_id, params, _signal, _update, ctx) {
      seen(ctx);
      const { agent, title } = meant(ctx.cwd, ownerOf(ctx.cwd), params.agent);
      const done = begin({ ...asked(ctx, agent, params.task, params.fork === true), rules: onRules(ctx, agent) });
      const person = personDir(ctx.cwd);
      if (done.ok && done.made === true && person !== undefined) newHelper(person, agent, params.title?.replace(/\s+/g, " ").trim() || undefined);
      watcher.look();
      return reply(done.words.replace(agent, () => title), done.ok ? { run: done.run } : { refused: true });
    },
  });
  startTool([]);
  pi.on("session_start", (_event, ctx) => {
    const person = personDir(ctx.cwd);
    const titles = person === undefined ? undefined : helpersIn(join(person, TAB));
    startTool(hereGuide(helperNames(ctx.cwd, ownerOf(ctx.cwd)).map((name) => ({ name, title: titles?.get(name)?.title.zh }))));
  });
  pi.registerTool({
    name: "helper_message",
    label: "Message a helper",
    description: "Words to a helper: your answer to its question, words it reads after its current step while it works, what lets a paused one go on, or, once its last job is over, a new piece of work.",
    promptGuidelines: MESSAGE_GUIDE,
    parameters: Type.Object({ agent: Type.String(), message: Type.String({ description: "The words. For a new piece of work, the first line names it, and the work follows." }) }),
    async execute(_id, params, _signal, _update, ctx) {
      seen(ctx);
      const { agent, title } = meant(ctx.cwd, ownerOf(ctx.cwd), params.agent), done = message(ctx.cwd, latest(ctx.cwd, agent), params.message, onRules(ctx, agent), mindOf(pi, ctx));
      watcher.look();
      return reply(done.words.replace(agent, () => title), done.ok ? { run: done.run } : { refused: true });
    },
  });
  pi.registerTool({
    name: "helper_pause",
    label: "Pause a helper",
    description: "Pauses a helper at its next step; it keeps what it did and goes on with helper_message.",
    parameters: Type.Object({ agent: Type.String() }),
    async execute(_id, params, _signal, _update, ctx) {
      const { agent, title } = meant(ctx.cwd, ownerOf(ctx.cwd), params.agent), run = latest(ctx.cwd, agent);
      return reply(pause(ctx.cwd, run) ? `${title} pauses at its next step (已暂停).` : `${title} is ${standing(runDir(rootOf(ctx.cwd), run)) ?? "not known"}, so nothing was paused.`);
    },
  });
  pi.registerTool({
    name: "helper_stop",
    label: "Stop a helper",
    description: "Stops what a helper is on for good (已停止), with every piece of work in it; the helper stays and takes new work.",
    parameters: Type.Object({ agent: Type.String() }),
    async execute(_id, params, _signal, _update, ctx) {
      const { agent, title } = meant(ctx.cwd, ownerOf(ctx.cwd), params.agent), run = latest(ctx.cwd, agent);
      return reply(stop(ctx.cwd, run) ? `${title} stops at its next step (已停止).` : `${title} is ${standing(runDir(rootOf(ctx.cwd), run)) ?? "not known"}, so nothing was stopped.`);
    },
  });
  pi.registerTool({
    name: "helper_status",
    label: "Helpers' status",
    description: "Every helper here, with what it is doing and what it did last, or where one stands, in the words of the 帮手 tab.",
    parameters: Type.Object({ agent: Type.Optional(Type.String()) }),
    async execute(_id, params, _signal, _update, ctx) {
      const root = rootOf(ctx.cwd);
      const one = params.agent === undefined ? undefined : meant(ctx.cwd, ownerOf(ctx.cwd), params.agent).agent;
      if (one !== undefined && one !== "") {
        const dir = runDir(root, latest(ctx.cwd, one));
        const said = standing(dir);
        if (said === undefined) return reply(unknownRun(one));
        const ask = openAsk(dir);
        return reply(`${shown(one)}: ${said}.${settingUp(dir) && SETTING_UP}${ask === undefined ? "" : `\nIts question: ${ask.message}`}`);
      }
      const names = helperNames(ctx.cwd, ownerOf(ctx.cwd));
      const lines = names.map((name) => helperLine(root, name, ownerOf(ctx.cwd), shown(name)));
      return reply(lines.length === 0 ? "No helper is here yet." : lines.join("\n"));
    },
  });

  pi.registerCommand("cx-subagents", {
    description: "Remove a helper, with its scheduled tasks and its cards: remove <name>",
    handler: async (args, ctx) => {
      const name = /^remove ([A-Za-z0-9._-]+)$/.exec(args.trim())?.[1];
      const why = name === undefined ? "Usage: /cx-subagents remove <name>" : await removeHelper(pi, ctx, name);
      if (why !== undefined) ctx.ui.notify(why, "error");
    },
  });

  /** A job another package asks for, unless that task's earlier occurrence is still on its way. A helper that is paused stays so: the task's next time runs it. */
  const take = (agent: string, task: string, key: string, name: string | undefined): void => {
    if (cwd === undefined) return;
    const root = rootOf(cwd);
    // A run whose runner was killed says it is at work still.
    settle(root, owner());
    // A computer kept on for a guard has no new session for weeks.
    if (Date.now() - cleared > 86_400_000) { cleared = Date.now(); clearOld(root, owner()); }
    const onItsWay = runs(root).some((run) => { const status = readStatus(runDir(root, run)); return status !== undefined && (status.owner ?? "") === owner() && AT_WORK.has(status.state) && keysOf(runDir(root, run)).has(key); });
    if (onItsWay) return;
    const done = begin({ cwd, agent, task, key, owner: owner(), cli: options.cli, mind: mindOf(pi, last), ...(name === undefined ? {} : { title: name }) });
    if (done.ok) { watcher.look(); return; }
    if (done.paused === true) return;
    const job = { key, agent, ...(name === undefined ? {} : { name }) };
    report(key, agent, "not-started", Date.now());
    // cx can mend a model that is gone, and then this time of the task is not lost.
    tell(`job ${key}`, "cx-subagents-job", done.noModel === true ? `The scheduled task ${name === undefined ? `with id ${key}` : `“${name}” (id ${key})`} did not run: ${done.words} Started again, the helper is handed this time's work with helper_start:\n${task}` : notStarted(job, done.words, done.gone), {}, "followUp");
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
