// Takes `page/helper-card.js` in whole into a page's region marked `helper-card.js`: a board page is one file, so the card's one copy is
// written into each page that draws it, after cx-schedule's `task-row.js` region. `node scripts/fill-helper-card.mjs [page ...] [--from
// <helper-card.js>]`; with no page, the package's own. A package whose page mounts the card runs this same script from the copy cx Helpers ships.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const START = "/* helper-card.js: from here to its end mark, written by scripts/fill-helper-card.mjs */";
export const END = "/* helper-card.js: end */";

/** The page with its region holding `card`; a page with no region is refused. */
export function filled(page, card) {
  const from = page.indexOf(START), to = page.indexOf(END);
  if (from < 0 || to < from) throw new Error("no helper-card.js region");
  return `${page.slice(0, from + START.length)}\n${card.trimEnd()}\n${page.slice(to)}`;
}

/** What a page's region holds now. */
export function region(page) {
  const from = page.indexOf(START), to = page.indexOf(END);
  if (from < 0 || to < from) return undefined;
  return page.slice(from + START.length, to).replace(/^\n/, "").replace(/\n$/, "");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const at = args.indexOf("--from");
  const source = at < 0 ? join(ROOT, "page", "helper-card.js") : args.splice(at, 2)[1];
  const pages = args.length > 0 ? args : [join(ROOT, "page", "helpers.html")];
  const card = readFileSync(source, "utf8");
  for (const page of pages) writeFileSync(page, filled(readFileSync(page, "utf8"), card));
}
