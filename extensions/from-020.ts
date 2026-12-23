// What 0.20.x and 0.21.0 left unfinished, ended at a session's start. There each job was a session of its own, its prompt in `job.json`, and one
// for a busy helper waited in a line. None is carried over: what waited or was paused reads stopped, by the update; one still at work is left to its runner.
//
// 0.24.0 takes this file out, with its call in `board-cards.ts`, its test and the 0.21.0 the test runs. Nobody needs it once no computer has,
// under `.pi/cx-helpers/runs/`, a `job.json` with a `prompt` whose `status.json` says `queued`, `paused` or `working`.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { bootId, cut, readJob, readStatus, runDir, runs, writeStatus } from "./helper-line.js";

export function endOld(root: string): void {
  for (const run of runs(root)) {
    const dir = runDir(root, run), status = readStatus(dir);
    if (readJob(dir)?.prompt === undefined || (status?.state === "working" && !cut(status, bootId()))) continue;
    rmSync(join(dir, "inbox"), { recursive: true, force: true });
    if (["queued", "paused", "working"].includes(status?.state)) writeStatus(dir, { state: "stopped", byUpdate: true, endedAt: Date.now(), pid: null, open: null });
  }
}
