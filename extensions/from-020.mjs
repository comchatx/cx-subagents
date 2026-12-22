// What 0.20.x left, brought to the shape every other file here knows, once, at a session's start. In 0.20.x each job was a session of its own
// in its run's folder, its prompt in `job.json`, and one for a busy helper waited in the helper's line.
//
// 0.24.0 takes this file out, with its three calls (`helpers.ts`, `helper-ops.ts`, `helper-runner.mjs`), its test and the 0.21.0 the test
// runs. Nobody needs it once no computer has, under `.pi/cx-helpers/runs/`, a `job.json` with a `prompt` whose `status.json` says `queued`
// or has a `startedAt`. A job paused or stopped before it began keeps its `prompt`, and nothing takes it up.
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bootId, claim, cut, helperDir, helperKey, readJob, readStatus, runDir, runs, writeWhole } from "./helper-line.mjs";

export function takeIn020(root) {
  for (const run of runs(root)) {
    const dir = runDir(root, run), job = readJob(dir), status = readStatus(dir);
    if (job?.prompt === undefined || status === undefined) continue;
    // One still at work under its 0.20 runner takes words in its inbox as before: it keeps its session and its `prompt` until it has ended.
    const live = status.state === "working" && !cut(status, bootId());
    if (live && job.helper !== undefined) continue;
    // One paused or stopped before it began stays as it is.
    const begun = status.firstAt !== undefined || status.startedAt !== undefined;
    if (!begun && status.state !== "queued") continue;
    const mine = helperKey(job.agent, status.owner ?? "");
    mkdirSync(helperDir(root, mine), { recursive: true });
    // One that had begun keeps its own conversation, as a paused one goes on in it; one that waited goes into its helper's.
    const helper = begun ? `${run}@0.20` : mine;
    const own = helperDir(root, helper);
    if (begun) {
      mkdirSync(own, { recursive: true });
      writeFileSync(join(own, "id"), run);
      if (live) claim(root, helper, run);
      else if (existsSync(join(dir, "session"))) renameSync(join(dir, "session"), join(own, "session"));
    }
    for (const folder of ["inbox", "pieces"]) mkdirSync(join(dir, folder), { recursive: true });
    writeWhole(join(dir, begun ? "pieces" : "inbox", "0.json"), JSON.stringify({ kind: "piece", at: begun ? 0 : status.askedAt ?? 0, text: job.task ?? job.prompt, title: job.title, key: status.key }));
    // The words one that had ended was to go on with. Where it was paused, its session says whether it read them.
    if (begun && job.prompt !== job.task) writeWhole(join(dir, status.state === "queued" ? "inbox" : "pieces", "1.json"), JSON.stringify({ kind: "message", at: status.askedAt, text: job.prompt }));
    writeWhole(join(dir, "job.json"), JSON.stringify({ ...job, prompt: live ? job.prompt : undefined, helper }));
  }
}
