import { mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * A helper's own file in the tab, `agent-<name>.md`: its name, its face and when it came, in the head; under it the seller's 指令, a rule a
 * line. The package that brings a helper writes it, with its name and rules; where none stands when a job of the helper starts, this
 * package writes one with the helper's name as pi-subagents knows it and the next face, and never writes it again. A task's `runner`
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

const writeWhole = (dir: string, file: string, body: string): void => {
  mkdirSync(dir, { recursive: true });
  const temp = join(dir, `.${file}.${process.pid}.tmp`);
  writeFileSync(temp, body);
  renameSync(temp, join(dir, file));
};

/**
 * The helper's face, from its file. Where no file stands, one is written with `face`, and that is its face. A file that stands is never
 * written, whatever it holds: its name and its 指令 are the seller's or its package's; where it gives no face that reads, the job takes
 * `face` alone.
 */
export function ensureHelper(tab: string, agent: string, face: () => number, now: number): number | undefined {
  const file = helperFile(agent);
  if (file === undefined) return undefined;
  let raw: string | undefined;
  try { raw = readFileSync(join(tab, file), "utf8"); } catch { raw = undefined; }
  if (raw !== undefined) return faceOf(raw) ?? face();
  const given = face();
  mkdirSync(tab, { recursive: true });
  try {
    writeFileSync(join(tab, file), `---\nkind: "agent"\nagent: ${JSON.stringify(agent)}\ntitle: ${JSON.stringify(agent)}\nface: ${given}\nsince: ${JSON.stringify(new Date(now).toISOString())}\n---\n`, { flag: "wx" });
  } catch { /* written meanwhile by its package: that one stands */ }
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
