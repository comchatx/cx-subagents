// What this package wrote itself in the folder of a run that ended long ago. The report and the status stay where they are: a card on the 帮手 tab opens the one,
// and the other says whose run it was. Nothing is moved or renamed, and a file not known here by its name is not touched.
import { lstatSync, readdirSync, readFileSync, rmdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { items, readStatus, runDir, runs } from "./helper-line.js";
import type { Status } from "./run-watch.js";

/** How long a run's record is kept once it is over. */
const KEPT = 30 * 86_400_000;
const JOB = "job.json", FOLDERS = ["asks", "inbox", "pieces", "peers"];
const TICKET = "[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}", RUN = "[0-9]{8}-[0-9]{6}-[a-z0-9]{6}";
const PEER_FILE = new RegExp(`^(?:ready|waiting|peers/${TICKET}\\.json(?:\\.ack)?|(?:inbox|pieces)/(?:${TICKET}|end-${RUN}|paused-${RUN}-[0-9]+)\\.json)$`);
const SENT = new RegExp(`^(?:(?:end-)?${RUN}|${TICKET}\\.json)\\.json$`);
/** `open-…` is the marker 0.27.0 and before made when a tool had been open for thirty minutes. */
const OURS = /^(?:job\.json|events\.jsonl|told-(?:off-)?\d+|open-\d+|(?:inbox|pieces)\/\d+-[a-z0-9]+\.json|asks\/\d+(?:\.json|\.answer\.json|\.told))$/;

/** Whether a run's end gives cx no turn: due scheduled work alone, with nothing to say. It takes proof: at least one piece, every one of them read, and each with a task's key. */
export const quietEnd = (dir: string, status: Status, given = items(join(dir, "pieces"))): boolean => status.silent === true && given.length > 0 && given.length === readdirSync(join(dir, "pieces")).length && given.every((one: { key?: unknown }) => typeof one.key === "string");

/** The marker of a run's end as it stands now, made in its folder once cx has heard of it. One the computer's stop cut has no end time: its leg's start names it. */
export const toldMark = (status: Status): string | undefined =>
  ["done", "failed", "stopped", "paused"].includes(String(status.state)) && status.endedAt !== undefined ? `told-${status.endedAt}` : status.state === "off" ? `told-off-${status.startedAt ?? 0}` : undefined;

/** Clears one person's old runs that are over. What can go on stays whole for good: paused, cut by the computer's stop, or its helper's latest, which cx's next words go to. One whose owner, start or end is not known stays whole, and so does one whose end cx has not been told. No link is followed. */
export function clearOld(root: string, owner: string, now = Date.now()): void {
  const notices = join(root, "notices"), sent = join(notices, "sent");
  try {
    if (lstatSync(notices).isDirectory() && lstatSync(sent).isDirectory()) for (const file of readdirSync(sent, { withFileTypes: true })) {
      const path = join(sent, file.name);
      if (file.isFile() && SENT.test(file.name) && now - lstatSync(path).mtimeMs >= KEPT && JSON.parse(readFileSync(path, "utf8"))?.owner === owner) rmSync(path);
    }
  } catch { /* absent or in use */ }
  const own = (runs(root).length === 0 ? [] : readdirSync(join(root, "runs"), { withFileTypes: true })).filter((one) => one.isDirectory()).flatMap(({ name }) => {
    const dir = runDir(root, name), status = readStatus(dir) as Status | undefined, at = status?.startedAt;
    return status?.agent !== undefined && status.owner === owner && typeof at === "number" ? [{ dir, status, at }] : [];
  });
  for (const { dir, status, at } of own) {
    const mark = toldMark(status), over = ["done", "failed", "stopped"].includes(String(status.state)) && own.some((later) => later.status.agent === status.agent && later.at > at);
    if (mark === undefined || !over || typeof status.endedAt !== "number" || !(now - status.endedAt >= KEPT)) continue;
    try {
      const top = readdirSync(dir, { withFileTypes: true }), folders = top.filter((one) => one.isDirectory() && FOLDERS.includes(one.name)).map((one) => one.name);
      const names = [...top.map((one) => one.name), ...folders.flatMap((folder) => readdirSync(join(dir, folder)).map((name) => `${folder}/${name}`))];
      // The job goes first. A run without it is told to nobody again, and one this was stopped at half way is gone on with the next time.
      if (names.includes(JOB)) { if (!names.includes(mark) && !(folders.includes("pieces") && quietEnd(dir, status))) continue; rmSync(join(dir, JOB)); }
      const ours = (name: string) => OURS.test(name) || PEER_FILE.test(name);
      for (const name of names) if (name !== JOB && ours(name)) rmSync(join(dir, name));
      for (const folder of folders) if (names.every((name) => !name.startsWith(`${folder}/`) || ours(name))) rmdirSync(join(dir, folder));
    } catch { /* what could not be read or taken away stays: the next time */ }
  }
}
