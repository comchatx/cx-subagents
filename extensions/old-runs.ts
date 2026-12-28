// What this package wrote itself in the folder of a run that ended long ago. The report and the status stay where they are: a card on the 帮手 tab opens the one,
// and the other says whose run it was. Nothing is moved or renamed, and a file not known here by its name is not touched.
import { readdirSync, rmdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { items, readStatus, runDir, runs } from "./helper-line.js";
import type { Status } from "./run-watch.js";

/** Days a run's record is kept once it has ended, and that of one that can go on: paused, cut by the computer's stop, or its helper's latest, which cx's next words go to. */
const DAY = 86_400_000, FINISHED = 30, CAN_GO_ON = 90;
const JOB = "job.json", FOLDERS = ["asks", "inbox", "pieces"];
const OURS = /^(?:job\.json|events\.jsonl|told-(?:off-)?\d+|open-\d+|(?:inbox|pieces)\/\d+-[a-z0-9]+\.json|asks\/\d+(?:\.json|\.answer\.json|\.told))$/;

/** Whether a run's end gives cx no turn: due scheduled work alone, with nothing to say. It takes proof: at least one piece, every one of them read, and each with a task's key. */
export const quietEnd = (dir: string, status: Status, given = items(join(dir, "pieces"))): boolean => status.silent === true && given.length > 0 && given.length === readdirSync(join(dir, "pieces")).length && given.every((one: { key?: unknown }) => typeof one.key === "string");

/** The marker of a run's end as it stands now, made in its folder once cx has heard of it. One the computer's stop cut has no end time: its leg's start names it. */
export const toldMark = (status: Status): string | undefined =>
  ["done", "failed", "stopped", "paused"].includes(String(status.state)) && status.endedAt !== undefined ? `told-${status.endedAt}` : status.state === "off" ? `told-off-${status.startedAt ?? 0}` : undefined;

/** Clears one person's old runs. One whose owner, start or end is not known stays whole, and so does one whose end cx has not been told. No link is followed. */
export function clearOld(root: string, owner: string, now = Date.now()): void {
  const own = (runs(root).length === 0 ? [] : readdirSync(join(root, "runs"), { withFileTypes: true })).filter((one) => one.isDirectory()).flatMap(({ name }) => {
    const dir = runDir(root, name), status = readStatus(dir) as Status | undefined, at = status?.startedAt;
    return status?.agent !== undefined && status.owner === owner && typeof at === "number" ? [{ dir, status, at }] : [];
  });
  const latest = new Map([...own].sort((a, b) => a.at - b.at).map(({ dir, status }) => [status.agent, dir]));
  for (const { dir, status, at } of own) {
    const mark = toldMark(status), off = status.state === "off", ended: unknown = off ? at : status.endedAt;
    if (mark === undefined || typeof ended !== "number" || !(now - ended >= (off || status.state === "paused" || latest.get(status.agent) === dir ? CAN_GO_ON : FINISHED) * DAY)) continue;
    try {
      const top = readdirSync(dir, { withFileTypes: true }), folders = top.filter((one) => one.isDirectory() && FOLDERS.includes(one.name)).map((one) => one.name);
      const names = [...top.map((one) => one.name), ...folders.flatMap((folder) => readdirSync(join(dir, folder)).map((name) => `${folder}/${name}`))];
      // The job goes first. A run without it is told to nobody again, and one this was stopped at half way is gone on with the next time.
      if (names.includes(JOB)) { if (!names.includes(mark) && !(folders.includes("pieces") && quietEnd(dir, status))) continue; rmSync(join(dir, JOB)); }
      for (const name of names) if (name !== JOB && OURS.test(name)) rmSync(join(dir, name));
      for (const folder of folders) if (names.every((name) => !name.startsWith(`${folder}/`) || OURS.test(name))) rmdirSync(join(dir, folder));
    } catch { /* what could not be read or taken away stays: the next time */ }
  }
}
