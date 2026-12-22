import { mkdirSync, watch, type FSWatcher } from "node:fs";
import { join } from "node:path";
import { readStatus, runDir, runs } from "./helper-line.mjs";

/** A run's `status.json` as the runner and this package write it. */
export type Status = {
  readonly run?: string;
  readonly agent?: string;
  readonly owner?: string;
  readonly state?: string;
  readonly askedAt?: number;
  readonly firstAt?: number;
  readonly startedAt?: number;
  readonly endedAt?: number;
  readonly ran?: number;
  /** How many pieces of work its helper was given. */
  readonly pieces?: number;
  readonly pid?: number;
  readonly boot?: string;
  readonly error?: string;
  readonly silent?: boolean;
  readonly byUpdate?: boolean;
  readonly result?: string;
  readonly open?: { readonly tool?: string; readonly since?: number };
};
export type Change = (run: string, dir: string, now: Status, before: Status | undefined) => void;

/** How often the runs' folders are read again, beside the watch of their folder, which a change inside a run's own folder does not reach. */
const LOOK_MS = 1_000;

/**
 * The runs of one person's pi, read again each second and at each change of their folder: each change of a run's status is handed on,
 * a run first seen with no status before it, the runs that ended handed on in the order they ended. A run another person's pi started on the same computer is not this one's.
 */
export function watchRuns(root: () => string | undefined, owner: () => string, change: Change): { readonly look: () => void; readonly stop: () => void } {
  const seen = new Map<string, string>();
  const last = new Map<string, Status>();
  let watcher: FSWatcher | undefined;
  let watched: string | undefined;
  const look = (): void => {
    const at = root();
    if (at === undefined) return;
    if (watched !== at) {
      watcher?.close();
      watched = at;
      try { mkdirSync(join(at, "runs"), { recursive: true }); watcher = watch(join(at, "runs"), () => look()); watcher.on("error", () => { watcher?.close(); watcher = undefined; }); } catch { watcher = undefined; }
    }
    const changed: { readonly run: string; readonly dir: string; readonly now: Status; readonly before: Status | undefined }[] = [];
    for (const run of runs(at)) {
      const dir = runDir(at, run);
      const now = readStatus(dir) as Status | undefined;
      if (now === undefined || (now.owner ?? "") !== owner()) continue;
      const said = JSON.stringify(now);
      if (seen.get(run) === said) continue;
      changed.push({ run, dir, now, before: last.get(run) });
      seen.set(run, said);
      last.set(run, now);
    }
    // Runs that ended since the last look are handed on in the order they ended, so cx is told their ends in that order.
    for (const one of changed.sort((a, b) => (a.now.endedAt ?? 0) - (b.now.endedAt ?? 0))) change(one.run, one.dir, one.now, one.before);
  };
  const timer = setInterval(look, LOOK_MS);
  timer.unref();
  return { look, stop: () => { clearInterval(timer); watcher?.close(); watcher = undefined; watched = undefined; } };
}
