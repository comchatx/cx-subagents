import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const read = (...path: string[]): string => readFileSync(join(ROOT, ...path), "utf8");

/** cx-schedule's part, and this package's: what the board hands a page that names both. */
export const ROW = read("node_modules", "@comchatx", "cx-schedule", "page", "task-row.js");
export const CARD = read("page", "helper-card.js");
export const PAGE = read("page", "helpers.html");

/** The 帮手 page as the board hands it out: the parts in its head, each a script of its own, before the page's; `row` false where cx-schedule is not installed. */
export const pageWithParts = (row = true): string => PAGE.replace("<head>", () => `<head>${[...(row ? [ROW] : []), CARD].map((part) => `<script>${part}</script>`).join("")}`);
