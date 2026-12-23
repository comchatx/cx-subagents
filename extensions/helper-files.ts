import { mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * A helper's own file in the tab, `agent-<name>.md`: its name, its face and when it came, in the head; under it the seller's 指令, a rule a
 * line. This package is its one writer: where none stands when a job of the helper starts, or when the package that brings the helper
 * names it (`HELPER_NAME`), it writes one with that name, else the helper's agent name, and the next face. A task's `runner`
 * names the helper, so the file is found from it.
 */
export const HELPER_FILE = /^agent-([A-Za-z0-9_-]{1,80})\.md$/;
export const helperFile = (agent: string): string | undefined => (/^[A-Za-z0-9_-]{1,80}$/.test(agent) ? `agent-${agent}.md` : undefined);

/** A helper file's face: none where the file is not one. */
export function faceOf(raw: string): number | undefined {
  const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw)?.[1];
  const face = head === undefined || !/^kind: "agent"\r?$/m.test(head) ? undefined : /^face: (-?\d+)\r?$/m.exec(head)?.[1];
  return face === undefined ? undefined : Number(face);
}

/** The plugin that brought a helper, by the mark in its file's head: what is left to tell it once the plugin's own files are gone. */
export function pluginOf(tab: string, agent: string): string | undefined {
  try { return /^plugin: "(.+)"$/m.exec(readFileSync(join(tab, `agent-${agent}.md`), "utf8").split(/^---\r?$/m)[1] ?? "")?.[1]; } catch { return undefined; }
}

/**
 * A package that brings a helper names it on pi's bus, in its own `session_start`: `{ agent, title: { zh, en } }`, the agent by its
 * file's `name`.
 */
export const HELPER_NAME = "cx-subagents:helper-name:v1";
export type HelperTitle = { readonly zh: string; readonly en: string };

/** The general helper's name in each language, as the 帮手 page says it where its file gives none of its own. */
export const GENERAL_TITLE = Object.freeze({ zh: "通用帮手", en: "General-purpose helper" });

/** A helper's facts as other packages are told them: the title the 帮手 page shows it by, in each language, and its face. */
export type HelperFacts = { readonly title: { readonly zh: string; readonly en: string }; readonly face: number };

/**
 * A helper file's facts, as the 帮手 page reads its title: a title in both languages, one for both, else the general helper's words for
 * the general helper, else the helper's agent name. None where the file gives no face.
 */
export function factsOf(agent: string, raw: string, general: string): HelperFacts | undefined {
  const face = faceOf(raw);
  if (face === undefined || face < 0) return undefined;
  const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw)?.[1] ?? "";
  let title: unknown;
  try { const line = /^title: (.+?)\r?$/m.exec(head)?.[1]; title = line === undefined ? undefined : JSON.parse(line); } catch { title = undefined; }
  const said = typeof title === "object" && title !== null ? title as Record<string, unknown> : {};
  const zh = typeof said["zh"] === "string" && said["zh"] !== "" ? said["zh"] : undefined, en = typeof said["en"] === "string" && said["en"] !== "" ? said["en"] : undefined;
  if (zh !== undefined || en !== undefined) return { title: { zh: zh ?? en!, en: en ?? zh! }, face };
  if (typeof title === "string" && title !== "" && !(agent === general && title === general)) return { title: { zh: title, en: title }, face };
  return { title: agent === general ? GENERAL_TITLE : { zh: agent, en: agent }, face };
}

/** Each helper file's facts in the tab, by the helper's name. */
export function helpersIn(tab: string, general: string): Map<string, HelperFacts> {
  const found = new Map<string, HelperFacts>();
  let names: string[];
  try { names = readdirSync(tab); } catch { return found; }
  for (const name of names) {
    const agent = HELPER_FILE.exec(name)?.[1];
    if (agent === undefined) continue;
    let raw: string;
    try { raw = readFileSync(join(tab, name), "utf8"); } catch { continue; }
    const facts = factsOf(agent, raw, general);
    if (facts !== undefined) found.set(agent, facts);
  }
  return found;
}

const writeWhole = (dir: string, file: string, body: string): void => {
  mkdirSync(dir, { recursive: true });
  const temp = join(dir, `.${file}.${process.pid}.tmp`);
  writeFileSync(temp, body);
  renameSync(temp, join(dir, file));
};

/**
 * The helper's face, from its file. Where no file stands, one is written with `face` and the name its package gave it (`title`), else
 * the bare name, and that is its face. A file that stands keeps all it holds, but for a title this package wrote, the bare name, which
 * takes the name its package gave, and for the plugin that brings it (`plugin`); its 指令 and any other name are the seller's. Where it gives no face that reads, the job takes `face` alone.
 */
export function ensureHelper(tab: string, agent: string, face: () => number, now: number, title?: HelperTitle | string, plugin?: string): number | undefined {
  const file = helperFile(agent);
  if (file === undefined) return undefined;
  let raw: string | undefined;
  try { raw = readFileSync(join(tab, file), "utf8"); } catch { raw = undefined; }
  if (raw !== undefined) {
    // The bare name is a JSON string of the agent, whose name holds no character a pattern reads otherwise (`helperFile`).
    const bare = new RegExp(`^title: "${agent}"\r?$`, "m");
    let next = title !== undefined && bare.test(/^---\r?\n[\s\S]*?\r?\n---/.exec(raw)?.[0] ?? "") ? raw.replace(bare, `title: ${JSON.stringify(title)}`) : raw;
    const mark = pluginOf(tab, agent);
    if (plugin !== undefined && mark !== plugin) next = mark === undefined ? next.replace(/^agent: .*$/m, (line) => `${line}\nplugin: "${plugin}"`) : next.replace(`plugin: "${mark}"`, `plugin: "${plugin}"`);
    if (next !== raw) writeWhole(tab, file, next);
    return faceOf(raw) ?? face();
  }
  const given = face();
  mkdirSync(tab, { recursive: true });
  try {
    writeFileSync(join(tab, file), `---\nkind: "agent"\nagent: ${JSON.stringify(agent)}\n${plugin === undefined ? "" : `plugin: "${plugin}"\n`}title: ${JSON.stringify(title ?? agent)}\nface: ${given}\nsince: ${JSON.stringify(new Date(now).toISOString())}\n---\n`, { flag: "wx" });
  } catch { /* written meanwhile: that one stands */ }
  return given;
}

/** The faces the tab's helper files hold. */
export function helperFaces(tab: string): number[] {
  let names: string[];
  try { names = readdirSync(tab); } catch { return []; }
  return names.filter((name) => HELPER_FILE.test(name)).flatMap((name) => { try { return faceOf(readFileSync(join(tab, name), "utf8")) ?? []; } catch { return []; } });
}

/**
 * cx-schedule's reader of its own task cards (`readCard`, `extensions/board-cards.ts`), where 定时任务 is installed: the task a card names
 * and who runs it. Without it there is no task to copy.
 */
export type TaskReader = (file: string, body: string) => { readonly id: string; readonly runner: string } | undefined;
export const SCHEDULE_TAB = "background-tasks";
const COPY = /^task-([A-Za-z0-9_-]{1,80})\.md$/;

/**
 * The tasks a helper runs, copied into the tab: each card of the 后台任务 tab whose `runner` is a helper, byte for byte, as
 * `task-<id>.md`, for the 帮手 page alone to draw in its helper's 定时任务 (a page reads no other tab's file unpressed). The card stays the
 * record: nothing writes a copy but this, and a press goes to `/cron` and cx-schedule's sync, never to a copy. A copy whose card went,
 * or names no helper now, is removed; without the reader every copy is.
 */
export function copyTasks(person: string, tab: string, read: TaskReader | undefined): void {
  const wanted = new Map<string, string>();
  let names: string[] = [];
  if (read !== undefined) try { names = readdirSync(join(person, SCHEDULE_TAB)); } catch { names = []; }
  for (const name of names) {
    let body: string;
    try { body = readFileSync(join(person, SCHEDULE_TAB, name), "utf8"); } catch { continue; }
    const task = read?.(name, body);
    if (task !== undefined && task.runner !== "cx" && COPY.test(`task-${task.id}.md`)) wanted.set(`task-${task.id}.md`, body);
  }
  let have: string[];
  try { have = readdirSync(tab).filter((name) => COPY.test(name)); } catch { have = []; }
  for (const name of have) if (!wanted.has(name)) try { unlinkSync(join(tab, name)); } catch { /* gone already */ }
  for (const [name, body] of wanted) {
    let now: string | undefined;
    try { now = readFileSync(join(tab, name), "utf8"); } catch { now = undefined; }
    if (now !== body) writeWhole(tab, name, body);
  }
}
