import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { discover, type Gone } from "./agents.js";
import { clearStale, holder, line, newRun, readJob, readStatus, rootOf, runDir, startNext, writeStatus, writeWhole } from "./helper-line.mjs";

/** The extension a helper's own pi loads beside the seller's, for its question to cx. */
const IN_HELPER = fileURLToPath(new URL("./in-helper.ts", import.meta.url));

/**
 * A run's state in the words the 帮手 page prints, so cx repeats to the seller what the seller reads there. A run in its helper's line
 * is 排队中, as the 后台任务 page says of a task waiting its turn.
 */
export const PAGE_STATE: Readonly<Record<string, string>> = {
  queued: "排队中", working: "正在处理", asking: "等待 cx 回答", paused: "已暂停", done: "已完成", stopped: "已停止",
  failed: "出错，已停止", timeout: "达到时间上限，已停止", off: "cx 的电脑关机，已中断",
};

export const unknownHelper = (agent: string, names: readonly string[]): string =>
  `No helper is named ${agent}. The helpers this computer has: ${names.length === 0 ? "none" : names.join(", ")}.`;
export const goneHelper = (agent: string, gone: Gone): string => gone.off
  ? `${agent} came with ${gone.name}, which the seller switched off on the plugins page.`
  : `${agent} came with ${gone.name}, which is no longer installed or is switched off.`;
export const unknownRun = (run: string): string => `No helper run has the id ${run}.`;
export const stoppedRun = (run: string): string => `Run ${run} was stopped (已停止), and a stopped run does not go on; what is left of its work starts a new helper.`;

/** What a start or a message did. */
export type Done = { readonly ok: true; readonly run: string; readonly words: string } | { readonly ok: false; readonly words: string; readonly gone?: Gone };

export type Asked = {
  readonly cwd: string;
  readonly agent: string;
  readonly task: string;
  /** Whose pi asks: the person whose board holds the card; "" where the computer names none. */
  readonly owner: string;
  readonly title?: string | undefined;
  readonly key?: string | undefined;
  /** cx's own session, for a helper that starts from cx's conversation. */
  readonly fork?: string | undefined;
  readonly model?: string | undefined;
  readonly thinking?: string | undefined;
  /** The pi a helper runs: cx's own, where none is given. */
  readonly cli?: string | undefined;
};

const inbox = (dir: string, one: Record<string, unknown>): void => {
  mkdirSync(join(dir, "inbox"), { recursive: true });
  writeWhole(join(dir, "inbox", `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`), JSON.stringify(one));
};

/** The question a run asked cx that waits for cx's answer, the first such. */
export function openAsk(dir: string): { readonly n: number; readonly message: string } | undefined {
  let names: string[];
  try { names = readdirSync(join(dir, "asks")); } catch { return undefined; }
  for (const n of names.flatMap((name) => /^(\d+)\.json$/.exec(name)?.[1] ?? []).map(Number).sort((a, b) => a - b)) {
    if (existsSync(join(dir, "asks", `${n}.answer.json`))) continue;
    try {
      const ask = JSON.parse(readFileSync(join(dir, "asks", `${n}.json`), "utf8")) as { reason?: unknown; message?: unknown };
      if (ask.reason !== "progress_update") return { n, message: String(ask.message ?? "") };
    } catch { /* half written: read at the next look */ }
  }
  return undefined;
}

/** Where the run stands, as the page says it. */
export function standing(dir: string): string | undefined {
  const status = readStatus(dir);
  if (status === undefined) return undefined;
  // A run its helper has taken, whose runner is starting, is at work already.
  const taken = status.state === "queued" && holder(dirname(dirname(dir)), String(status.agent)) === status.run;
  return taken ? PAGE_STATE["working"] : status.state === "working" && openAsk(dir) !== undefined ? PAGE_STATE["asking"] : PAGE_STATE[String(status.state)] ?? String(status.state);
}

/**
 * Starts a job for a helper, or puts it in the helper's line where the helper is at work: one job a helper at a time, the next when that
 * one ends. A helper whose plugin is removed or switched off is not started.
 */
export function start(asked: Asked): Done {
  const found = discover(asked.cwd);
  const agent = found.agents.get(asked.agent);
  if (agent === undefined) {
    const gone = found.gone(asked.agent);
    return gone === undefined ? { ok: false, words: unknownHelper(asked.agent, [...found.agents.keys()].sort()) } : { ok: false, words: goneHelper(asked.agent, gone), gone };
  }
  const root = rootOf(asked.cwd);
  const run = newRun();
  const dir = runDir(root, run);
  mkdirSync(dir, { recursive: true });
  writeWhole(join(dir, "agent.md"), `${agent.body}\n`);
  const args = [
    ...(asked.model === undefined ? [] : ["--model", asked.model]), ...(asked.thinking === undefined ? [] : ["--thinking", asked.thinking]),
    "--append-system-prompt", join(dir, "agent.md"),
    ...(agent.inheritProjectContext ? [] : ["--no-context-files"]), ...(agent.inheritSkills ? [] : ["--no-skills"]),
    "-e", IN_HELPER, ...agent.only.flatMap((path) => ["-e", path]),
  ];
  writeWhole(join(dir, "job.json"), JSON.stringify({
    run, agent: agent.name, cwd: asked.cwd, node: process.execPath, cli: asked.cli ?? process.argv[1], args, prompt: asked.task, task: asked.task,
    ...(asked.title === undefined ? {} : { title: asked.title }), ...(asked.key === undefined ? {} : { key: asked.key }), ...(asked.fork === undefined ? {} : { fork: asked.fork }),
  }));
  writeStatus(dir, { run, agent: agent.name, owner: asked.owner, state: "queued", askedAt: Date.now(), ...(asked.key === undefined ? {} : { key: asked.key }) });
  clearStale(root, agent.name);
  const ahead = line(root, agent.name).indexOf(run);
  startNext(root, agent.name);
  return holder(root, agent.name) === run
    ? { ok: true, run, words: `Started helper run ${run} (${agent.name}), 正在处理. Its end wakes you.` }
    : { ok: true, run, words: `Helper run ${run} (${agent.name}) is 排队中: ${agent.name} is on another job, and this one starts when ${ahead <= 0 ? "that one ends" : `the ${ahead} before it end`}. Its end wakes you.` };
}

/**
 * Words to a run: cx's answer to the question it waits on; while it works or waits its turn, taken in at its next step; once it has
 * paused or ended, the run goes on from its session with them, as a job of its helper. A stopped run does not go on.
 */
export function message(cwd: string, run: string, text: string): Done {
  const root = rootOf(cwd);
  const dir = runDir(root, run);
  const status = readStatus(dir);
  const job = readJob(dir);
  if (status === undefined || job === undefined) return { ok: false, words: unknownRun(run) };
  const ask = openAsk(dir);
  if (ask !== undefined && status.state === "working") {
    writeWhole(join(dir, "asks", `${ask.n}.answer.json`), JSON.stringify({ text, at: Date.now() }));
    return { ok: true, run, words: `Your answer reached helper run ${run}, which goes on.` };
  }
  if (status.state === "working" || status.state === "queued") {
    inbox(dir, { kind: "message", text });
    return { ok: true, run, words: `Helper run ${run} takes your words in at its next step.` };
  }
  if (status.state === "stopped") return { ok: false, words: stoppedRun(run) };
  const found = discover(cwd);
  if (!found.agents.has(String(status.agent))) {
    const gone = found.gone(String(status.agent));
    return { ok: false, words: gone === undefined ? unknownHelper(String(status.agent), [...found.agents.keys()].sort()) : goneHelper(String(status.agent), gone), ...(gone === undefined ? {} : { gone }) };
  }
  writeWhole(join(dir, "job.json"), JSON.stringify({ ...job, prompt: text, fork: undefined }));
  writeStatus(dir, { state: "queued", askedAt: Date.now(), endedAt: null, error: null });
  clearStale(root, String(status.agent));
  startNext(root, String(status.agent));
  return holder(root, String(status.agent)) === run
    ? { ok: true, run, words: `Helper run ${run} goes on with your words, 正在处理, on the same card. Its end wakes you.` }
    : { ok: true, run, words: `Helper run ${run} goes on with your words when ${String(status.agent)} ends the job it is on; until then it is 排队中.` };
}

/** Pauses a run: one at work stops at its next step and keeps its session, one waiting its turn leaves the line. */
export function pause(cwd: string, run: string): boolean {
  const dir = runDir(rootOf(cwd), run);
  const state = readStatus(dir)?.state;
  if (state === "working") { inbox(dir, { kind: "pause" }); return true; }
  if (state === "queued") { writeStatus(dir, { state: "paused", endedAt: Date.now() }); return true; }
  return false;
}

/** Stops a run for good: one at work at its next step, one waiting its turn or paused at once. */
export function stop(cwd: string, run: string): boolean {
  const dir = runDir(rootOf(cwd), run);
  const state = readStatus(dir)?.state;
  if (state === "working") { inbox(dir, { kind: "stop" }); return true; }
  if (state === "queued" || state === "paused") { writeStatus(dir, { state: "stopped", endedAt: Date.now() }); return true; }
  return false;
}
