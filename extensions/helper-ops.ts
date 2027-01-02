import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { full, room } from "./headroom.js";
import { base, CX, discover, notHelper, type Agent, type Gone } from "./agents.js";
import { personDir, TAB } from "./board-cards.js";
import { choiceOf, helperFile, helpersIn, pluginOf } from "./helper-files.js";
import { bootId, carry, clearStale, cut, giveBack, helperDir, helperKey, holder, items, make, place, put, readJob, readStatus, rootOf, runDir, runs, writeStatus, writeWhole } from "./helper-line.js";

/** The extension a helper's own pi loads beside the seller's, for its question to cx. */
const IN_HELPER = fileURLToPath(new URL("./in-helper.ts", import.meta.url));

/**
 * A run's state in the words the 帮手 page prints, so cx repeats to the seller what the seller reads there. One whose runner is
 * starting is at work already.
 */
export const PAGE_STATE: Readonly<Record<string, string>> = {
  queued: "正在处理", working: "正在处理", asking: "等待 cx 回答", paused: "已暂停", done: "已完成", stopped: "已停止",
  failed: "失败", timeout: "达到时间上限，已停止", off: "已中断",
};

export const unknownHelper = (agent: string, names: readonly string[]): string =>
  `No helper is named ${agent}. The helpers here: ${names.length === 0 ? "none" : names.join(", ")}.`;
/**
 * The helper cx means. A name for the tools is one helper's alone, so it goes before a card's; where another card shows it too, the answer says so.
 * A card's name stands for its helper where one card has it; where several do, cx is given their names for the tools and nothing is done.
 */
export function meant(cwd: string, owner: string, said: string): { readonly agent: string; readonly title: string } {
  const name = said.trim(), all = helpersIn(join(personDir(cwd) ?? "", TAB)), known = all.has(name) || helperNames(cwd, owner).includes(name);
  const same = [...all].flatMap(([agent, one]) => (agent !== name && (one.title.zh === name || one.title.en === name) ? [agent] : []));
  if (!known && same.length > 1) throw new Error(`${same.length} helpers are shown as ${name}, and nothing was done. Their names for your tools: ${same.join(", ")}.`);
  const agent = known ? name : same[0] ?? name, title = all.get(agent)?.title.zh ?? agent;
  return { agent, title: known && same.length > 0 ? `${title} (its name for your tools: ${agent}; also shown as ${name}: ${same.join(", ")})` : title };
}
/** Said of a run at work that holds nothing but the words the seller added its helper with. */
export function settingUp(dir: string): string {
  const given = [...items(join(dir, "pieces")), ...items(join(dir, "inbox"))].filter((one) => one.kind === "piece" || one.kind === "message");
  return ["queued", "working"].includes(String(readStatus(dir)?.state)) && given.length > 0 && given.every((one) => one.added === true)
    ? " Before these words, it was reading the instructions the seller just wrote for it and had been given no other work." : "";
}
export const badName = (agent: string): string => `“${agent}” cannot name a helper: a name is 1 to 80 letters, digits, _ or -.`;
export const forkedAlready = (agent: string): string => `${agent} has a conversation already, so it cannot start from yours. \`fork\` makes a new helper, under a name no helper has.`;
export const pausedHelper = (agent: string): string => `${agent} is 已暂停, and nothing was handed to it. helper_message lets it go on; helper_stop ends what it was on, and it then takes new work.`;
export const goneHelper = (agent: string, gone: Gone): string => gone.off
  ? `${agent} came with ${gone.name}, which the seller switched off on the plugins page.`
  : `${agent} came with ${gone.name}, which is no longer installed or is switched off.`;
export const unknownRun = (run: string): string => `No helper is named ${run}, or it has had no work yet.`;
const readsIt = (agent: string, before = ""): string => `${agent} is at work and reads your words after its current step.${before} Its end wakes you.`;

/**
 * What goes with the words a seller gave for a helper's 指令, from the page's card or through cx: a helper asked for it once, here, keeps
 * its file tidy; left to itself it does not.
 */
export const tidy = (agent: string): string => `(The seller gave these words for 「指令」, your own file \`helpers/agent-${agent}.md\` on their board. Rewrite that file so that it holds only what of them is for later work, if anything, with every number, limit, name and marketplace as given, and do now what they ask for now.)`;

/** What a start or a message did. */
export type Done = { readonly ok: true; readonly run: string; readonly words: string; readonly made?: boolean } | { readonly ok: false; readonly words: string; readonly gone?: Gone; readonly paused?: boolean; readonly noModel?: boolean };

/** What cx runs on, which a helper goes with where its own file names nothing else, and every model that can be asked now, as `provider/id`. */
export type Mind = { readonly model?: string | undefined; readonly thinking?: string | undefined; readonly offered?: readonly string[] | undefined };
export const mindOf = (pi: ExtensionAPI, ctx: Pick<ExtensionContext, "model" | "modelRegistry"> | undefined): Mind => {
  const named = (one: { readonly provider: string; readonly id: string }): string => `${one.provider}/${one.id}`;
  return { model: ctx?.model === undefined ? undefined : named(ctx.model), thinking: pi.getThinkingLevel(), offered: ctx?.modelRegistry?.getAvailable().map(named) };
};
/** pi's arguments for a helper's model and level, its file's own before cx's. A model nobody offers any more starts nothing: cx reads what is so, on one line, and mends the file. */
function mindArgs(cwd: string, agent: string, cx: Mind): { readonly args: readonly string[] } | { readonly refused: Done & { readonly ok: false } } {
  const tab = join(personDir(cwd) ?? "", TAB), own = choiceOf(tab, agent), model = own.model ?? cx.model, thinking = own.thinking ?? cx.thinking;
  if (own.model !== undefined && cx.offered !== undefined && !cx.offered.includes(own.model)) {
    const provider = own.model.split("/")[0]!, all = cx.offered.filter((one) => one.startsWith(`${provider}/`));
    // One provider may sell hundreds of models, its ids naming who made each.
    const near = all.filter((one) => one.startsWith(own.model!.slice(0, own.model!.lastIndexOf("/") + 1)));
    return { refused: { ok: false, noModel: true, words: `${agent} was not started: ${own.model}, the model on the \`model\` line of ${relative(cwd, join(tab, helperFile(agent) ?? ""))}, is not offered any more. ` + (all.length === 0
      ? `Nothing of ${provider} can be used now. Tell the seller; which other model it takes is theirs to choose.`
      : `Offered there now: ${(near.length > 0 ? near : all).join(", ")}. Write the current one of the same series on that line, start the helper again and tell the seller in one line. Where none is of that series, tell the seller, who chooses.`) } };
  }
  return { args: [...(model === undefined ? [] : ["--model", model]), ...(thinking === undefined ? [] : ["--thinking", thinking])] };
}

export type Giver = { readonly run: string; readonly agent: string; readonly request: string; readonly review?: { readonly file: string; readonly revision: string } };
export type Asked = {
  readonly giver?: Giver;
  readonly cwd: string;
  readonly workDir?: string | undefined;
  readonly agent: string;
  readonly task: string;
  /** Whose pi asks: the person whose board holds the card; "" where the computer names none. */
  readonly owner: string;
  readonly title?: string | undefined;
  readonly key?: string | undefined;
  /** Whether the words are for its 指令; a helper cx makes is always asked. */
  readonly rules?: boolean | undefined;
  /** Whether they are the words the seller added it with. */
  readonly added?: boolean | undefined;
  /** Whether a name no helper has makes one: cx's own call does, a scheduled task's does not. */
  readonly makes?: boolean | undefined;
  /** cx's own session, for a helper that starts from cx's conversation. */
  readonly fork?: string | undefined;
  readonly mind?: Mind | undefined;
  /** The pi a helper runs: cx's own, where none is given. */
  readonly cli?: string | undefined;
};

/** The plugin that brings a helper and is not on: by its files or, once they are gone too, by the mark in the helper's own file. */
const goneOf = (cwd: string, found: { readonly agents: ReadonlyMap<string, Agent>; readonly gone: (name: string) => Gone | undefined }, name: string): Gone | undefined => {
  const mark = found.agents.has(name) ? undefined : pluginOf(join(personDir(cwd) ?? "", TAB), name);
  return found.gone(name) ?? (mark === undefined ? undefined : { name: mark, off: false });
};

/** The helpers here, by name: those the plugins bring, and the person's own, by the file each has on their board and by its conversation. One whose plugin is not on is not here. */
export function helperNames(cwd: string, owner: string, brought: Iterable<string> = discover(cwd).agents.keys()): string[] {
  const person = personDir(cwd);
  let kept: string[];
  try { kept = readdirSync(helperDir(rootOf(cwd), "")); } catch { kept = []; }
  const own = kept.flatMap((key) => { const name = key.slice(0, -owner.length - 1); return !name.includes("@") && helperKey(name, owner) === key ? [name] : []; });
  const on = new Set(brought), tab = join(person ?? "", TAB);
  return [...new Set([...on, ...[...own, ...helpersIn(tab).keys()].filter((name) => on.has(name) || pluginOf(tab, name) === undefined)])].sort();
}
/** The run a pause holds a helper in: the helper is one conversation, so new work would wake what was paused. */
export const pausedRun = (root: string, key: string): string | undefined => runs(root).find((run) => readJob(runDir(root, run))?.helper === key && readStatus(runDir(root, run))?.state === "paused");

/** The question a run asked cx that waits for cx's answer, the first such: one from before the run's start went with the pi that asked it. */
export function openAsk(dir: string): { readonly n: number; readonly message: string } | undefined {
  let names: string[];
  try { names = readdirSync(join(dir, "asks")); } catch { return undefined; }
  for (const n of names.flatMap((name) => /^(\d+)\.json$/.exec(name)?.[1] ?? []).map(Number).sort((a, b) => a - b)) {
    if (existsSync(join(dir, "asks", `${n}.answer.json`))) continue;
    try {
      const ask = JSON.parse(readFileSync(join(dir, "asks", `${n}.json`), "utf8")) as { message?: unknown; at?: number };
      if ((ask.at ?? 0) >= (readStatus(dir)?.startedAt ?? 0)) return { n, message: String(ask.message ?? "") };
    } catch { /* half written: read at the next look */ }
  }
  return undefined;
}

/** Where the run stands, as the page says it. */
export function standing(dir: string): string | undefined {
  const status = readStatus(dir);
  if (status === undefined) return undefined;
  return status.state === "working" && openAsk(dir) !== undefined ? PAGE_STATE["asking"] : PAGE_STATE[String(status.state)] ?? String(status.state);
}

/**
 * Hands a helper a piece of work: into its conversation where it is at work, which pi reads after the tool it is in, else as its next
 * prompt. A name no helper has makes a helper of the package's own definition. A helper whose plugin is removed or switched off takes none.
 */
export function start(asked: Asked): Done {
  if (asked.agent === CX) return { ok: false, words: notHelper };
  const found = discover(asked.cwd);
  const gone = goneOf(asked.cwd, found, asked.agent);
  if (gone !== undefined) return { ok: false, words: goneHelper(asked.agent, gone), gone };
  const names = helperNames(asked.cwd, asked.owner, found.agents.keys());
  const made = !names.includes(asked.agent);
  if (made && asked.makes !== true) return { ok: false, words: unknownHelper(asked.agent, names) };
  if (made && helperFile(asked.agent) === undefined) return { ok: false, words: badName(asked.agent) };
  const agent = found.agents.get(asked.agent) ?? base(asked.agent);
  const root = rootOf(asked.cwd);
  const key = helperKey(agent.name, asked.owner);
  const own = helperDir(root, key);
  if (asked.fork !== undefined && existsSync(join(own, "session"))) return { ok: false, words: forkedAlready(agent.name) };
  if (pausedRun(root, key) !== undefined) return { ok: false, words: pausedHelper(agent.name), paused: true };
  // pi looks up even an explicit session id by working folder. Moving it silently starts a second conversation.
  const last = runs(root).reverse().find((id: string) => readJob(runDir(root, id))?.helper === key);
  const previous = last === undefined ? undefined : readJob(runDir(root, last));
  const home = previous === undefined ? undefined : previous.workDir ?? asked.cwd;
  const workDir = asked.workDir === undefined ? home ?? asked.cwd : resolve(asked.cwd, asked.workDir);
  if (home !== undefined && workDir !== home) return { ok: false, words: `${agent.name} works in ${home}. Name another helper for a different folder.` };
  if (asked.workDir === "" || !statSync(workDir, { throwIfNoEntry: false })?.isDirectory()) return { ok: false, words: `Not a working folder: ${workDir}. Give an existing directory.` };
  if (asked.giver) {
    if (holder(root, key)) return { ok: false, words: "Busy. Ask the helper instead of starting a second assignment." };
    if (last && readStatus(runDir(root, last))?.state === "stopped") return { ok: false, words: "Stopped. A helper cannot restart it." };
    if (!room(root)) return full;
  }
  const mind = mindArgs(asked.cwd, agent.name, asked.mind ?? {});
  if ("refused" in mind) return mind.refused;
  mkdirSync(own, { recursive: true });
  writeWhole(join(own, "agent.md"), `${agent.body}\n`);
  const args = [
    ...mind.args,
    "--append-system-prompt", join(own, "agent.md"),
    ...(agent.inheritProjectContext ? [] : ["--no-context-files"]), ...(agent.inheritSkills ? [] : ["--no-skills"]),
    "-e", IN_HELPER, ...agent.only.flatMap((path) => ["-e", path]),
  ];
  const at = holder(root, key), before = at === undefined ? "" : settingUp(runDir(root, at));
  const person = asked.giver && personDir(asked.cwd);
  const from = asked.giver && person ? helpersIn(join(person, TAB)).get(asked.giver.agent)?.title : undefined;
  const mine = make(root, { agent: agent.name, helper: key, cwd: asked.cwd, workDir: workDir === asked.cwd ? undefined : workDir, node: process.execPath, cli: asked.cli ?? process.argv[1], args, task: asked.task, title: asked.title, fork: asked.fork }, asked.owner,
    (dir: string) => put(dir, { kind: "piece", giver: asked.giver, from, text: asked.task, title: asked.title, key: asked.key, added: asked.added, ...(made || asked.rules === true ? { note: tidy(agent.name) } : {}) }));
  const run = place(root, mine, workDir);
  if (run === undefined) return { ok: false, words: `${agent.name} is busy in a different working folder. Wait or choose another helper.` };
  return { ok: true, run, made, words: run === mine
    ? `${agent.name} has started, 正在处理.${made ? " It is a new helper." : ""} Its end wakes you.`
    : `${agent.name} is at work and reads this after its current step.${before} Its end wakes you.` };
}

/**
 * Words to a run: cx's answer to the question it waits on; while its helper works, read after the tool it is in; once it has paused, or
 * the computer stopped under it, the run goes on with them. Once it is over they start its helper's next run, in the same conversation.
 */
const OVER: ReadonlySet<string> = new Set(["done", "failed", "stopped"]);
export function message(cwd: string, run: string, text: string, rules = false, cx?: Mind): Done {
  const root = rootOf(cwd);
  const dir = runDir(root, run);
  const status = readStatus(dir);
  const job = readJob(dir);
  if (status === undefined || job === undefined) return { ok: false, words: unknownRun(run) };
  const ask = openAsk(dir);
  if (ask !== undefined && status.state === "working") {
    writeWhole(join(dir, "asks", `${ask.n}.answer.json`), JSON.stringify({ text, at: Date.now() }));
    return { ok: true, run, words: `Your answer reached ${status.agent}, which goes on.` };
  }
  const agent = String(status.agent);
  const key = job.helper;
  if (key === undefined && (status.state !== "working" || cut(status, bootId()))) return { ok: false, words: `What ${agent} did before the last update does not go on. It takes new work with helper_start.` };
  const words = { kind: "message", text, ...(rules ? { note: tidy(agent) } : {}) };
  if (key === undefined) { put(dir, words); return { ok: true, run, words: readsIt(agent) }; }
  clearStale(root, key);
  const at = holder(root, key);
  if (at !== undefined) {
    const before = settingUp(runDir(root, at));
    put(runDir(root, at), words);
    const now = carry(root, at) ?? at;
    return { ok: true, run: now, words: readsIt(agent, before) };
  }
  const found = discover(cwd);
  const gone = goneOf(cwd, found, agent);
  if (gone !== undefined) return { ok: false, words: goneHelper(agent, gone), gone };
  const names = helperNames(cwd, String(status.owner ?? ""), found.agents.keys());
  if (!names.includes(agent)) return { ok: false, words: unknownHelper(agent, names) };
  const held = pausedRun(root, key);
  if (held !== undefined && held !== run) return { ok: false, words: pausedHelper(agent), paused: true };
  // It goes on with the model and level that hold now, in place of those its start had.
  const mind = cx === undefined ? undefined : mindArgs(cwd, agent, cx);
  if (mind !== undefined && "refused" in mind) return mind.refused;
  const args = mind === undefined ? job.args : [...mind.args, ...job.args.slice(job.args.indexOf("--append-system-prompt"))];
  // Read again: it may have ended since, and one at work that holds no helper is writing its end.
  if (["working", ...OVER].includes(String(readStatus(dir)?.state))) {
    const next = make(root, { ...job, args, fork: undefined, task: text, title: undefined }, String(status.owner ?? ""), (own: string) => put(own, { ...words, kind: "piece" })), now = place(root, next);
    return { ok: true, run: now, words: now === next ? `${agent} has started on your words as a new job, 正在处理. Its end wakes you.` : readsIt(agent) };
  }
  writeWhole(join(dir, "job.json"), JSON.stringify({ ...job, args, fork: undefined }));
  // A pause or stop pressed twice was for the stretch that ended, and would end this one as it begins.
  for (const one of items(join(dir, "inbox"))) if (one.kind === "pause" || one.kind === "stop") rmSync(join(dir, "inbox", one.name), { force: true });
  // A pause ends pi with what waited behind its tool.
  if (status.state === "paused") giveBack(dir, job);
  put(dir, words);
  writeStatus(dir, { state: "queued", askedAt: Date.now(), endedAt: null, error: null });
  const now = place(root, run);
  if (now !== run) writeStatus(dir, { ...status });
  return { ok: true, run: now, words: `${agent} goes on with your words, 正在处理. Its end wakes you.` };
}

/** Pauses a run: it stops at its next step and keeps its session. */
export function pause(cwd: string, run: string): boolean {
  const dir = runDir(rootOf(cwd), run);
  const state = readStatus(dir)?.state;
  if (state !== "working" && state !== "queued") return false;
  put(dir, { kind: "pause" });
  return true;
}

/** Stops a run for good, and every piece of work in it: one at work at its next step, a paused one at once. Its helper takes new work. */
export function stop(cwd: string, run: string): boolean {
  const dir = runDir(rootOf(cwd), run);
  const state = readStatus(dir)?.state;
  if (state === "working" || state === "queued") { put(dir, { kind: "stop" }); return true; }
  if (state !== "paused") return false;
  // What came while it was paused was for what is stopped now.
  rmSync(join(dir, "inbox"), { recursive: true, force: true });
  writeStatus(dir, { state: "stopped", endedAt: Date.now() });
  return true;
}
