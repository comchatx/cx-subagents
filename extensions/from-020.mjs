// What 0.20.x left, brought to the shape every other file here knows, once, at a session's start. In 0.20.x each job was a session of its own
// in its run's folder, its prompt in `job.json`, and one for a busy helper waited in the helper's line.
//
// 0.24.0 takes this file out, with its three calls (`helpers.ts`, `helper-ops.ts`, `helper-runner.mjs`) and its test in
// `helper-stays.test.ts`. Nobody needs it once no computer has a
// `job.json` with a `prompt` under `.pi/cx-helpers/runs/`: a computer loses its last one at its first session on this release.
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
    const mine = helperKey(job.agent, status.owner ?? "");
    mkdirSync(helperDir(root, mine), { recursive: true });
    // One that had begun keeps its own conversation, as a paused one goes on in it; one that waited goes into its helper's.
    const begun = status.firstAt !== undefined || status.startedAt !== undefined;
    const helper = begun ? `${run}@0.20` : mine;
    const own = helperDir(root, helper);
    if (begun) {
      mkdirSync(own, { recursive: true });
      writeFileSync(join(own, "id"), run);
      if (live) claim(root, helper, run);
      else if (existsSync(join(dir, "session"))) renameSync(join(dir, "session"), join(own, "session"));
    }
    mkdirSync(join(dir, begun ? "pieces" : "inbox"), { recursive: true });
    writeWhole(join(dir, begun ? "pieces" : "inbox", "0.json"), JSON.stringify({ kind: "piece", at: status.askedAt ?? 0, text: job.task ?? job.prompt, title: job.title, key: status.key }));
    writeWhole(join(dir, "job.json"), JSON.stringify({ ...job, prompt: live ? job.prompt : undefined, helper }));
  }
}
