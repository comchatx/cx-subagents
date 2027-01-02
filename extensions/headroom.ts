import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { holder, runDir } from "./helper-line.js";

function available(): number {
  const free = process.availableMemory();
  // Darwin reports only unused pages; file-backed inactive pages can also be reclaimed.
  if (process.platform !== "darwin") return free;
  try {
    const stats = execFileSync("/usr/bin/vm_stat", { encoding: "utf8" });
    const pages = (label: string) => Number(new RegExp(`${label}\\s+(\\d+)`).exec(stats)?.[1] ?? 0);
    return free + pages("page size of") * Math.min(pages("Pages inactive:"), pages("File-backed pages:"));
  } catch { return free; }
}

/** Reserve one measured pi footprint per launch not yet visible in the machine's free memory. */
export function room(root: string, free = available(), footprint = process.memoryUsage.rss()): boolean {
  const claims = join(root, "at-work");
  const launching = existsSync(claims) ? readdirSync(claims).filter(key => {
    const run = holder(root, key);
    return run && !existsSync(join(runDir(root, run), "ready"));
  }).length : 0;
  return free >= (launching + 1) * footprint;
}
export const full = { ok: false, words: "Not enough free memory for another helper. No work was handed over." } as const;
