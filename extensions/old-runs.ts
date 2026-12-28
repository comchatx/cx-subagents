// The folders of finished runs, which nothing else takes away while their helper stays. The report alone is left: a card on the 帮手 tab lists it as a
// file the seller can open. The rest is this package's own record of the work, and what was said stands in the helper's conversation.
import { appendFileSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { helperDir, helperKey, items, move, readJob, readStatus, runDir, runs } from "./helper-line.js";
import type { Status } from "./run-watch.js";

const DAY = 86_400_000, GONE = ".gone-", REPORT = "result.md", LEFT = "reports";
/** Days a run is kept once it has ended, and one that can go on: paused, cut by the computer's stop, or its helper's latest, which cx's next words go to. */
const FINISHED = 30, CAN_GO_ON = 90;

/** Whether a run's end gives cx no turn: due scheduled work alone, with nothing to say. */
export const quietEnd = (dir: string, status: Status): boolean => status.silent === true && items(join(dir, "pieces")).every((one: { key?: unknown }) => typeof one.key === "string");

/** The runs of a helper of which the report alone is left, as its own folder names them: such a run's folder no longer says whose it is. */
export const leftOf = (root: string, key: string): string[] => { try { return readFileSync(join(helperDir(root, key), LEFT), "utf8").split("\n").filter(Boolean); } catch { return []; } };

/** Takes away one person's runs that ended long ago, but for their reports. One at work or not begun stays, and so does one whose end cx has not been told yet: no session was open since. */
export function clearOld(root: string, owner: string, now = Date.now()): void {
  const folder = join(root, "runs"), latest = new Map<string, { readonly run: string; readonly at: number }>();
  const own = runs(root).flatMap((run: string) => {
    const dir = runDir(root, run), status = readStatus(dir) as Status | undefined, agent = status?.agent;
    if (status === undefined || agent === undefined || (status.owner ?? "") !== owner) return [];
    const at = status.startedAt ?? 0;
    if (at >= (latest.get(agent)?.at ?? 0)) latest.set(agent, { run, at });
    return [{ run, dir, status, agent }];
  });
  for (const { run, dir, status, agent } of own) {
    const goesOn = status.state === "paused" || status.state === "off", ended = status.endedAt ?? (goesOn ? status.startedAt : undefined);
    if (ended === undefined || !(goesOn || ["done", "failed", "stopped"].includes(String(status.state)))) continue;
    if (now - ended < (goesOn || latest.get(agent)?.run === run ? CAN_GO_ON : FINISHED) * DAY) continue;
    try {
      const names = readdirSync(dir), key = String(readJob(dir)?.helper ?? helperKey(agent, owner));
      if (!quietEnd(dir, status) && !names.some((name) => name.startsWith("told-"))) continue;
      if (names.includes(REPORT)) { mkdirSync(helperDir(root, key), { recursive: true }); appendFileSync(join(helperDir(root, key), LEFT), `${run}\n`); }
      // By one rename, so no reader finds half a run.
      renameSync(dir, join(folder, `${GONE}${run}`));
    } catch { /* another took it, or the disk refused: the next time */ }
  }
  // What a stop left half done here is done the next time.
  try {
    for (const name of readdirSync(folder)) if (name.startsWith(GONE)) {
      const gone = join(folder, name);
      if (readdirSync(gone).includes(REPORT) && !move(gone, runDir(root, name.slice(GONE.length)), REPORT)) continue;
      rmSync(gone, { recursive: true, force: true });
    }
  } catch { /* the next time */ }
}
