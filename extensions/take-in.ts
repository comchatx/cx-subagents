import { linkSync, mkdirSync, readdirSync, readFileSync, rmdirSync, statSync, unlinkSync } from "node:fs";
import { extname, join } from "node:path";

const code = (error: unknown): string | undefined => (error as NodeJS.ErrnoException | undefined)?.code;

/** `a.md` as its `n`th name, `a-2.md`: the name a file comes in under where its own is taken by other bytes. */
export const nth = (name: string, n: number): string => {
  const ext = extname(name);
  const stem = ext === "" || ext === name ? name : name.slice(0, -ext.length);
  return `${stem}-${n}${ext === name ? "" : ext}`;
};

/** Whether two paths are one file, or two files of the same bytes. */
function same(a: string, b: string): boolean {
  const [one, two] = [statSync(a), statSync(b)];
  if (one.ino === two.ino && one.dev === two.dev) return true;
  if (one.size !== two.size) return false;
  return readFileSync(a).equals(readFileSync(b));
}

/**
 * An old folder taken into the new one: each file linked in under its own name, then unlinked from the old, so it stands in one of the two
 * at every moment, with its name, its time and its bytes. A name the new folder holds is never written over: the same file or the same
 * bytes drop the old copy, other bytes come in under the next free `-2`, `-3`. Folders are walked, and an old folder left empty is
 * removed; one still holding anything, a link to elsewhere or a file another process holds, stays. A step stopped half way is taken up at
 * the next call, which finds what is left; nothing records that it ran. Answers each file that came in: its old path, and the path it
 * stands under now.
 */
export function takeIn(from: string, to: string): ReadonlyMap<string, string> {
  const moved = new Map<string, string>();
  let entries;
  try { entries = readdirSync(from, { withFileTypes: true }); } catch { return moved; }
  mkdirSync(to, { recursive: true });
  for (const entry of entries) {
    const old = join(from, entry.name);
    if (entry.isDirectory()) { for (const [was, now] of takeIn(old, join(to, entry.name))) moved.set(was, now); continue; }
    if (!entry.isFile()) continue;
    for (let n = 1; ; n++) {
      const target = join(to, n === 1 ? entry.name : nth(entry.name, n));
      try {
        linkSync(old, target);
      } catch (error) {
        // Another pi taking in the same folder took this file first.
        if (code(error) === "ENOENT") break;
        if (code(error) !== "EEXIST") throw error;
        if (!same(old, target)) continue;
      }
      try { unlinkSync(old); } catch (error) { if (code(error) !== "ENOENT") throw error; }
      moved.set(old, target);
      break;
    }
  }
  try { rmdirSync(from); } catch { /* it still holds something, and stays */ }
  return moved;
}
