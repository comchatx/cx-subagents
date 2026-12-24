import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { base, CX, discover, notHelper, type Agent, type Gone } from "./agents.js";
import { personDir, TAB } from "./board-cards.js";
import { helperFile, helpersIn, pluginOf } from "./helper-files.js";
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
export const badName = (agent: string): string => `“${agent}” cannot name a helper: a name is 1 to 80 letters, digits, _ or -.`;
export const forkedAlready = (agent: string): string => `${agent} has a conversation already, so it cannot start from yours. \`fork\` makes a new helper, under a name no helper has.`;
export const pausedHelper = (agent: string): string => `${agent} is 已暂停, and nothing was handed to it. helper_message lets it go on; helper_stop ends what it was on, and it then takes new work.`;
export const goneHelper = (agent: string, gone: Gone): string => gone.off
  ? `${agent} came with ${gone.name}, which the seller switched off on the plugins page.`
  : `${agent} came with ${gone.name}, which is no longer installed or is switched off.`;
export const unknownRun = (run: string): string => `No helper is named ${run}, or it has had no work yet.`;
const readsIt = (agent: string): string => `${agent} is at work and reads your words after its current step. Its end wakes you.`;
export const stoppedRun = (agent: string): string => `${agent} was stopped (已停止), and what it was on does not go on. It takes new work with helper_start.`;

/**
 * What goes with the words a seller gave for a helper's 指令, from the page's card or through cx: a helper asked for it once, here, keeps
 * its file tidy; left to itself it does not.
 */
export const tidy = (agent: string): string => `(The seller gave these words for 「指令」, your own file \`helpers/agent-${agent}.md\` on their board. Rewrite that file so that it holds only what of them is for later work, if anything, with every number, limit, name and marketplace as given, and do now what they ask for now.)`;

/** What a start or a message did. */
export type Done = { readonly ok: true; readonly run: string; readonly words: string; readonly made?: boolean } | { readonly ok: false; readonly words: string; readonly gone?: Gone; readonly paused?: boolean };

export type Asked = {
  readonly cwd: string;
  readonly agent: string;
  readonly task: string;
  /** Whose pi asks: the person whose board holds the card; "" where the computer names none. */
  readonly owner: string;
  readonly title?: string | undefined;
  readonly key?: string | undefined;
  /** Whether the words are for its 指令; a helper cx makes is always asked. */
  readonly rules?: boolean | undefined;
  /** Whether a name no helper has makes one: cx's own call does, a scheduled task's does not. */
  readonly makes?: boolean | undefined;
  /** cx's own session, for a helper that starts from cx's conversation. */
  readonly fork?: string | undefined;
  readonly model?: string | undefined;
  readonly thinking?: string | undefined;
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
      const ask = JSON.parse(readFileSync(join(dir, "asks", `${n}.json`), "utf8")) as { reason?: unknown; message?: unknown; interview?: unknown; at?: number };
      if (ask.reason !== "progress_update" && (ask.at ?? 0) >= (readStatus(dir)?.startedAt ?? 0)) return { n, message: String(ask.message || JSON.stringify(ask.interview) || "") };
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
  mkdirSync(own, { recursive: true });
  writeWhole(join(own, "agent.md"), `${agent.body}\n`);
  const args = [
    ...(asked.model === undefined ? [] : ["--model", asked.model]), ...(asked.thinking === undefined ? [] : ["--thinking", asked.thinking]),
    "--append-system-prompt", join(own, "agent.md"),
    ...(agent.inheritProjectContext ? [] : ["--no-context-files"]), ...(agent.inheritSkills ? [] : ["--no-skills"]),
    "-e", IN_HELPER, ...agent.only.flatMap((path) => ["-e", path]),
  ];
  const mine = make(root, { agent: agent.name, helper: key, cwd: asked.cwd, node: process.execPath, cli: asked.cli ?? process.argv[1], args, task: asked.task, title: asked.title, fork: asked.fork }, asked.owner,
    (dir: string) => put(dir, { kind: "piece", text: asked.task, title: asked.title, key: asked.key, ...(made || asked.rules === true ? { note: tidy(agent.name) } : {}) }));
  const run = place(root, mine);
  return { ok: true, run, made, words: run === mine
    ? `${agent.name} has started, 正在处理.${made ? " It is a new helper." : ""} Its end wakes you.`
    : `${agent.name} is at work and reads this after its current step. Its end wakes you.` };
}

/**
 * Words to a run: cx's answer to the question it waits on; while its helper works, read after the tool it is in; once it has paused or
 * ended, the run goes on with them. A stopped run does not go on.
 */
export function message(cwd: string, run: string, text: string, rules = false): Done {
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
  if (status.state === "stopped") return { ok: false, words: stoppedRun(String(status.agent)) };
  const agent = String(status.agent);
  const key = job.helper;
  if (key === undefined && (status.state !== "working" || cut(status, bootId()))) return { ok: false, words: `What ${agent} did before the last update does not go on. It takes new work with helper_start.` };
  const words = { kind: "message", text, ...(rules ? { note: tidy(agent) } : {}) };
  if (key === undefined) { put(dir, words); return { ok: true, run, words: readsIt(agent) }; }
  clearStale(root, key);
  const at = holder(root, key);
  if (at !== undefined) {
    put(runDir(root, at), words);
    const now = carry(root, at) ?? at;
    return { ok: true, run: now, words: readsIt(agent) };
  }
  const found = discover(cwd);
  const gone = goneOf(cwd, found, agent);
  if (gone !== undefined) return { ok: false, words: goneHelper(agent, gone), gone };
  const names = helperNames(cwd, String(status.owner ?? ""), found.agents.keys());
  if (!names.includes(agent)) return { ok: false, words: unknownHelper(agent, names) };
  const held = pausedRun(root, key);
  if (held !== undefined && held !== run) return { ok: false, words: pausedHelper(agent), paused: true };
  writeWhole(join(dir, "job.json"), JSON.stringify({ ...job, fork: undefined }));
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
