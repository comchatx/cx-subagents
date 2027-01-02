// The helpers' records, as files under `.pi/cx-helpers/`. `helpers/<helper>/` holds one helper's lasting conversation, for one person;
// `runs/<run>/` one stretch of its work, from its start to its rest, with the pieces of work put into it; `at-work/<helper>` the claim of the
// stretch at work. A piece is one file, in a run's `inbox/` until its runner takes it to `pieces/`: it only ever moves by a rename, which one
// of two that try does, so it is lost at no step and sent once. Plain JavaScript, as the runner is: Node strips no types from a file under
// `node_modules`, where a plugin lies.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** The folder of all helpers' runs in cx's folder. */
export const rootOf = (cwd) => join(cwd, ".pi", "cx-helpers");
export const runDir = (root, run) => join(root, "runs", run);
const claimDir = (root, agent) => join(root, "at-work", agent);
/** A helper's name in its folder and its claim: the helper of one person, whose pi opened it. */
export const helperKey = (agent, owner) => `${agent}@${owner}`;
export const helperDir = (root, key) => join(root, "helpers", key);
/** What goes with every piece, message and answer to a helper that has worked before: it cannot see that a file it read has changed since. */
export const NOW = "Any file you read earlier in this conversation may have been changed since, the seller's Instructions and every other file that holds their words among them: what holds is what the file says now, so read it again before you go by it.";
/** The time, which a helper has no other sight of: it opens every piece, message and answer, and is taken as it is handed over, however long it waited. */
export const givenAt = () => `Given to you at ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC.`;
/** The runner each run is, a detached process of its own. */
export const RUNNER = fileURLToPath(new URL("./helper-runner.mjs", import.meta.url));

/** States of a run's `status.json`: its runner starting, at work, or ended one way or another; `off` where the computer stopped under it. */
export const AT_WORK = new Set(["queued", "working"]);

const readJson = (file) => { try { const value = JSON.parse(readFileSync(file, "utf8")); return typeof value === "object" && value !== null ? value : undefined; } catch { return undefined; } };
/** Writes a file whole beside its name and renames it over the name, so no reader sees half of it. */
export function writeWhole(file, text) {
  const temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  writeFileSync(temp, text);
  renameSync(temp, file);
}
/** Keep the receipt, not another copy of the report. A restart can finish the move by the missing text. */
export function receipt(folder, name) {
  const path = join(folder, name), notice = readJson(path);
  if (!notice) return;
  if (notice.text !== undefined) writeWhole(path, JSON.stringify({ owner: notice.owner, id: notice.id }));
  move(folder, join(folder, "sent"), name);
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
/** Takes the helper for a run: of two that try at once, exactly one does, as a claim comes whole by a rename and none goes over another. */
export function claim(root, key, run) {
  const temp = join(root, "at-work", `.${run}.${process.pid}.${Math.random().toString(36).slice(2)}`);
  mkdirSync(temp, { recursive: true });
  writeFileSync(join(temp, "run"), run);
  try { renameSync(temp, claimDir(root, key)); return true; } catch { rmSync(temp, { recursive: true, force: true }); return false; }
}
/** Lets the helper go, where this run holds it, by one rename: whoever looks finds the claim whole or none. */
export function release(root, agent, run) {
  if (holder(root, agent) !== run && !(existsSync(claimDir(root, agent)) && holder(root, agent) === undefined)) return;
  const gone = join(root, "at-work", `.gone.${run}.${process.pid}`);
  try { renameSync(claimDir(root, agent), gone); } catch { return; }
  rmSync(gone, { recursive: true, force: true });
}

/** Every run's folder name, oldest first. */
export function runs(root) {
  try { return readdirSync(join(root, "runs")).filter((name) => !name.startsWith(".")).sort(); } catch { return []; }
}
/** A folder's `.json` files, first written first, each read; one that does not read is left. */
export function items(folder) {
  let names;
  try { names = readdirSync(folder).filter((name) => name.endsWith(".json")).sort(); } catch { return []; }
  return names.flatMap((name) => { const one = readJson(join(folder, name)); return one === undefined ? [] : [{ ...one, name }]; });
}
/** One thing put into a run's inbox: a `piece` of work, a `message`, a `pause` or a `stop`. */
export function put(dir, one, at = Date.now()) {
  mkdirSync(join(dir, "inbox"), { recursive: true });
  writeWhole(join(dir, "inbox", `${at}-${Math.random().toString(36).slice(2, 8)}.json`), JSON.stringify({ at, ...one }));
}
/** The pieces of work a run was given, first first. */
export const pieces = (dir) => [...items(join(dir, "pieces")), ...items(join(dir, "inbox"))].filter((one) => one.kind === "piece");
/** One file moved between two runs' folders, or not where another took it first. */
export function move(from, to, name) {
  mkdirSync(to, { recursive: true });
  try { renameSync(join(from, name), join(to, name)); return true; } catch { return false; }
}
const words = (dir) => items(join(dir, "inbox")).filter((one) => one.kind === "piece" || one.kind === "message");
const hand = (from, to) => { for (const one of words(from)) move(join(from, "inbox"), join(to, "inbox"), one.name); };

/** The folder of the conversation a run goes on, and its session's id: written once, so a helper made again under a removed one's name has a new one. */
export function conversation(dir, job) {
  const own = helperDir(join(dir, "..", ".."), job.helper);
  mkdirSync(own, { recursive: true });
  try { writeFileSync(join(own, "id"), job.run, { flag: "wx" }); } catch { /* it has one */ }
  return { folder: join(own, "session"), id: readFileSync(join(own, "id"), "utf8").trim() };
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
 * The pieces a cut or paused run's runner had taken and pi had not read, back in its inbox: a piece was read where the conversation holds
 * its words since it came. One that pi reads as other words, as a `/skill` command, cannot be told so and would be sent again.
 */
export function giveBack(dir, job) {
  const taken = items(join(dir, "pieces"));
  if (taken.length === 0) return;
  const { folder } = conversation(dir, job);
  const read = [];
  for (const name of existsSync(folder) ? readdirSync(folder).filter((one) => one.endsWith(".jsonl")) : []) {
    for (const row of readFileSync(join(folder, name), "utf8").split("\n")) {
      if (!row.includes('"role":"user"')) continue;
      let entry;
      try { entry = JSON.parse(row); } catch { continue; }
      if (entry.message?.role === "user") read.push({ at: Date.parse(entry.timestamp), text: `\n\n${textOf(entry.message.content)}` });
    }
  }
  for (const one of taken) {
    // Words pi handed back as it settled went on together, a blank line between them.
    const there = read.find((each) => each.at >= one.at && each.text.includes(`\n\n${one.text}`));
    if (there === undefined) move(join(dir, "pieces"), join(dir, "inbox"), one.name); else there.text = there.text.replace(`\n\n${one.text}`, () => "");
  }
}
export const textOf = (content) => (typeof content === "string" ? content : (Array.isArray(content) ? content : []).filter((part) => part?.type === "text").map((part) => part.text).join(""));

/** Whether the run holding the helper is gone, as `cut` says. Such a run is marked `off`, and the helper let go. */
export function clearStale(root, key, boot = bootId()) {
  const run = holder(root, key);
  if (run === undefined) return;
  const dir = runDir(root, run);
  const status = readStatus(dir);
  // Claimed and not yet at work: gone only where its runner was started and is no longer alive. The run is started again.
  if (status?.state === "queued") {
    let started;
    try { started = readFileSync(join(claimDir(root, key), "pid"), "utf8").trim().split(" "); } catch { return; }
    if (!alive(Number(started[0])) || (boot !== undefined && started[1] !== undefined && started[1] !== boot)) release(root, key, run);
    return;
  }
  const gone = status === undefined || !AT_WORK.has(status.state) || cut(status, boot);
  if (!gone) return;
  if (status !== undefined && AT_WORK.has(status.state)) { giveBack(dir, readJob(dir)); writeStatus(dir, { state: "off", pid: null }); }
  release(root, key, run);
}

/** Starts a run whose helper is free; one whose helper is at work goes into the stretch there. Answers the run its work is in. A claim naming no run is what a cut left of one let go. */
export function place(root, run, workDir) {
  const dir = runDir(root, run);
  const key = readJob(dir).helper;
  for (;;) {
    clearStale(root, key);
    if (claim(root, key, run)) {
      writeFileSync(join(claimDir(root, key), "pid"), `${spawnRunner(root, run)} ${bootId() ?? ""}`.trim());
      return run;
    }
    const there = holder(root, key);
    if (there === run) return run;
    if (there === undefined) { release(root, key, run); continue; }
    if (workDir !== undefined) {
      const active = readJob(runDir(root, there));
      if ((active?.workDir ?? active?.cwd) !== workDir) {
        rmSync(dir, { recursive: true, force: true });
        return undefined;
      }
    }
    hand(dir, runDir(root, there));
    if (readStatus(dir)?.firstAt === undefined) rmSync(dir, { recursive: true, force: true });
    return carry(root, there) ?? there;
  }
}

/** Words that reached a run as it ended start its helper's next stretch; a paused one keeps them until it goes on. Answers that run. */
export function carry(root, run) {
  const dir = runDir(root, run);
  const job = readJob(dir), status = readStatus(dir), first = words(dir)[0];
  if (job === undefined || first === undefined || status === undefined || AT_WORK.has(status.state) || status.state === "paused") return undefined;
  const next = make(root, { ...job, fork: undefined, task: first.text, title: first.title }, status.owner, (own) => hand(dir, own));
  if (words(runDir(root, next)).length > 0) return place(root, next);
  // Another who looked at the same moment took them.
  rmSync(runDir(root, next), { recursive: true, force: true });
  return undefined;
}

/** A run's folder made, `fill` putting its first piece in: until then it is empty, and nobody starts it. */
export function make(root, job, owner, fill) {
  const run = newRun(), dir = runDir(root, run);
  mkdirSync(dir, { recursive: true });
  writeWhole(join(dir, "job.json"), JSON.stringify({ ...job, run }));
  writeStatus(dir, { run, agent: job.agent, owner, state: "queued", askedAt: Date.now() });
  fill(dir);
  return run;
}

/** At a session's start and before a due task, of one person's runs alone, as what starts one hands it that person's own environment: helpers whose run was cut let go, and each run not started and all words left in an ended one sent on their way. A run of no `helper`, as an older version left, is nobody's to start. */
export function settle(root, owner, boot = bootId()) {
  let keys = [];
  try { keys = readdirSync(join(root, "at-work")).filter((key) => !key.startsWith(".") && key.includes("@") && key.slice(key.indexOf("@") + 1) === owner); } catch { /* none at work */ }
  for (const key of keys) clearStale(root, key, boot);
  const held = new Set(keys.map((key) => holder(root, key)));
  for (const run of runs(root)) {
    const dir = runDir(root, run);
    if (readJob(dir)?.helper === undefined) continue;
    const status = readStatus(dir);
    if ((status?.owner ?? "") !== owner) continue;
    if (status?.state !== "queued") carry(root, run);
    else if (!held.has(run) && words(dir).length > 0) place(root, run);
  }
}
