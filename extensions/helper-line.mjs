// A helper's runs and its line, as files: one folder a run under `.pi/cx-helpers/runs/`, and one claim a helper at work under
// `.pi/cx-helpers/at-work/`. Plain JavaScript, as the runner is: Node strips no types from a file under `node_modules`, where a plugin lies.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** The folder of all helpers' runs in cx's folder. */
export const rootOf = (cwd) => join(cwd, ".pi", "cx-helpers");
export const runDir = (root, run) => join(root, "runs", run);
const claimDir = (root, agent) => join(root, "at-work", agent);
/** The runner each run is, a detached process of its own. */
export const RUNNER = fileURLToPath(new URL("./helper-runner.mjs", import.meta.url));

/** States of a run's `status.json`: in its helper's line, at work, or ended one way or another; `off` where the computer stopped under it. */
export const AT_WORK = new Set(["queued", "working"]);

const readJson = (file) => { try { const value = JSON.parse(readFileSync(file, "utf8")); return typeof value === "object" && value !== null ? value : undefined; } catch { return undefined; } };
/** Writes a file whole beside its name and renames it over the name, so no reader sees half of it. */
export function writeWhole(file, text) {
  const temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  writeFileSync(temp, text);
  renameSync(temp, file);
}
export const readStatus = (dir) => readJson(join(dir, "status.json"));
export const readJob = (dir) => readJson(join(dir, "job.json"));
/** A run's status with a change made to it. */
export function writeStatus(dir, change) {
  const next = { ...(readStatus(dir) ?? {}), ...change };
  for (const key of Object.keys(next)) if (next[key] === undefined || next[key] === null) delete next[key];
  writeWhole(join(dir, "status.json"), JSON.stringify(next));
  return next;
}

/** This boot of the computer, where the system gives one. */
export function bootId() { try { return readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim() || undefined; } catch { return undefined; } }
export function alive(pid) {
  if (typeof pid !== "number") return false;
  try { process.kill(pid, 0); return true; } catch (error) { return error?.code === "EPERM"; }
}

/** A new run's id: when it was asked, and six random characters; it starts and ends with a letter or a digit, as pi's session ids must. */
export function newRun(now = Date.now()) {
  const stamp = new Date(now).toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  return `${stamp}-${Math.random().toString(36).slice(2, 8).padEnd(6, "0")}`;
}

/** The run that holds the helper, where one does. */
export function holder(root, agent) {
  try { return readFileSync(join(claimDir(root, agent), "run"), "utf8").trim() || undefined; } catch { return undefined; }
}
/** Takes the helper for a run: of two that try at once, exactly one does, as a folder is made by one alone. */
export function claim(root, agent, run) {
  mkdirSync(join(root, "at-work"), { recursive: true });
  try { mkdirSync(claimDir(root, agent)); } catch { return false; }
  writeFileSync(join(claimDir(root, agent), "run"), run);
  return true;
}
/** Lets the helper go, where this run holds it. */
export function release(root, agent, run) {
  if (holder(root, agent) === run || (existsSync(claimDir(root, agent)) && holder(root, agent) === undefined)) rmSync(claimDir(root, agent), { recursive: true, force: true });
}

/** Every run's folder name, oldest first. */
export function runs(root) {
  try { return readdirSync(join(root, "runs")).filter((name) => !name.startsWith(".")).sort(); } catch { return []; }
}
/** The helper's line: its runs waiting their turn, first asked first; one it has taken and whose runner is starting is not in it. */
export function line(root, agent) {
  const taken = holder(root, agent);
  return runs(root).flatMap((run) => {
    const status = readStatus(runDir(root, run));
    return status?.state === "queued" && status.agent === agent && run !== taken ? [{ run, askedAt: typeof status.askedAt === "number" ? status.askedAt : 0 }] : [];
  }).sort((a, b) => a.askedAt - b.askedAt || (a.run < b.run ? -1 : 1)).map((one) => one.run);
}

/** Starts a run's runner, detached in a group of its own, so it outlives whoever started it. */
export function spawnRunner(root, run) {
  const child = spawn(process.execPath, [RUNNER, runDir(root, run)], { detached: true, stdio: "ignore", cwd: readJob(runDir(root, run))?.cwd ?? process.cwd() });
  child.unref();
  return child.pid;
}

/** Whether a run its status says is at work was cut under it: its runner is not alive, or the computer has started again since. */
export function cut(status, boot) {
  return status?.state === "working" && (!alive(status.pid) || (boot !== undefined && status.boot !== undefined && status.boot !== boot));
}

/**
 * Whether the run holding the helper is gone: its runner not alive, or alive under another boot of the computer. Such a run, still at
 * work by its status, is marked `off`, and the helper let go.
 */
export function clearStale(root, agent, boot = bootId()) {
  const run = holder(root, agent);
  if (run === undefined) return;
  const dir = runDir(root, run);
  const status = readStatus(dir);
  // Claimed and not yet at work: gone only where its runner was started and is no longer alive. The run stays in the line.
  if (status?.state === "queued") {
    let started;
    try { started = readFileSync(join(claimDir(root, agent), "pid"), "utf8").trim().split(" "); } catch { return; }
    if (!alive(Number(started[0])) || (boot !== undefined && started[1] !== undefined && started[1] !== boot)) release(root, agent, run);
    return;
  }
  const gone = status === undefined || !AT_WORK.has(status.state) || cut(status, boot);
  if (!gone) return;
  if (status !== undefined && AT_WORK.has(status.state)) writeStatus(dir, { state: "off", pid: null });
  release(root, agent, run);
}

/** Each helper whose run was cut under it, as by a stop of the computer, let go, its run marked off, and the next in its line started. */
export function settle(root, boot = bootId()) {
  let agents;
  try { agents = readdirSync(join(root, "at-work")); } catch { return; }
  for (const agent of agents) { clearStale(root, agent, boot); startNext(root, agent); }
}

/** The first of the helper's line started, where the helper is free; it stays first otherwise. Answers the run started. */
export function startNext(root, agent) {
  const first = line(root, agent)[0];
  if (first === undefined || !claim(root, agent, first)) return undefined;
  // A run claimed is one whose line moved on: its status still says queued, until its runner says it works.
  writeFileSync(join(claimDir(root, agent), "pid"), `${spawnRunner(root, first)} ${bootId() ?? ""}`.trim());
  return first;
}
