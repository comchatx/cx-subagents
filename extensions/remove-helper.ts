import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { CX, discover, notHelper } from "./agents.js";
import { cardsIn, personDir, SCHEDULE_READER, TAB } from "./board-cards.js";
import { helperFile, SCHEDULE_TAB } from "./helper-files.js";
import { alive, AT_WORK, helperDir, helperKey, holder, readJob, readStatus, rootOf, runDir, runs } from "./helper-line.js";
import { stop } from "./helper-ops.js";
import { ownerOf } from "./helper-runs.js";
import { clearOld, leftOf } from "./old-runs.js";
import { GENERAL, namedHelper } from "./one-job.js";

/** How long a helper at work is waited for once it is stopped: its runner ends its pi within three seconds. */
const STOP_MS = 10_000;

/** Stops every helper of this person's that is at work, and waits for them. Answers their runs. */
export async function stopAll(cwd: string): Promise<readonly string[]> {
  const root = rootOf(cwd), owner = ownerOf(cwd);
  const own = runs(root).filter((run) => { const status = readStatus(runDir(root, run)); return (status?.owner ?? "") === owner && AT_WORK.has(status?.state); });
  for (const run of own) stop(cwd, run);
  const atWork = (): boolean => own.some((run) => { const status = readStatus(runDir(root, run)); return AT_WORK.has(status?.state) || alive(status?.pid); });
  for (const end = Date.now() + STOP_MS; atWork() && Date.now() < end;) await new Promise((done) => setTimeout(done, 100));
  return own;
}

/**
 * Removes a person's helper: what it is at work on is stopped, then its scheduled tasks go, by the scheduler's own `/cron delete`, its
 * card and its jobs' cards, their records and its conversation. The files it made stay. A plugin's helper goes with its plugin, whose next
 * start would bring it back. A task moved to the organisation's board is not the person's, and stays. Answers why nothing was removed.
 */
export async function removeHelper(pi: ExtensionAPI, ctx: ExtensionContext, agent: string): Promise<string | undefined> {
  const cwd = ctx.cwd, root = rootOf(cwd), owner = ownerOf(cwd), key = helperKey(agent, owner);
  if (agent === CX) return notHelper;
  if (discover(cwd).agents.has(agent)) return `${agent} is brought by a plugin or an agent file, and goes with it.`;
  // A run whose clearing a stop cut short is not among the runs until it is done.
  clearOld(root, owner);
  const own = runs(root).filter((run) => { const status = readStatus(runDir(root, run)); return status?.agent === agent && (status.owner ?? "") === owner; });
  for (const run of own) stop(cwd, run);
  const atWork = (): boolean => holder(root, key) !== undefined || own.some((run) => alive(readStatus(runDir(root, run))?.pid));
  for (const end = Date.now() + STOP_MS; atWork(); await new Promise((done) => setTimeout(done, 100))) if (Date.now() > end) return `${agent} is still at work, so it was not removed.`;
  const person = personDir(cwd);
  if (person !== undefined) {
    const tab = join(person, TAB), schedule = await import(SCHEDULE_READER).catch(() => undefined);
    // A task is the helper's by its own `helper:` line, in the scheduler's file: a card says `cx` of every task that names none.
    for (const task of schedule?.readTasks(schedule.tasksFile(schedule.dataDirOf(cwd, ctx.isProjectTrusted()), ctx.sessionManager.getSessionId())) ?? []) {
      if (namedHelper(task.prompt)?.agent === agent && existsSync(join(person, SCHEDULE_TAB, `schedule-${task.id}.md`))) pi.sendUserMessage(`/cron delete ${task.id}`, { expandPromptTemplates: true });
    }
    for (const card of cardsIn(person)) if ((card.agent ?? GENERAL) === agent) rmSync(join(tab, card.file), { force: true });
    const file = helperFile(agent);
    if (file !== undefined) rmSync(join(tab, file), { force: true });
  }
  const folders = new Set<string>([key, ...own.flatMap((run) => readJob(runDir(root, run))?.helper ?? [])]), left = [...folders].flatMap((folder) => leftOf(root, folder));
  for (const folder of folders) rmSync(helperDir(root, folder), { recursive: true, force: true });
  for (const run of [...own, ...left]) rmSync(runDir(root, run), { recursive: true, force: true });
  return undefined;
}
