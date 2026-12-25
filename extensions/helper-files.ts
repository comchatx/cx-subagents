import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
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

/** A helper's facts as other packages are told them: the title the 帮手 page shows it by, in each language, its face, and whether it is paused. */
export type HelperFacts = { readonly title: { readonly zh: string; readonly en: string }; readonly face: number; readonly paused?: true };

/** A helper file's facts, as the 帮手 page reads its title: a title in both languages, one for both, else the helper's agent name. None where the file gives no face. */
export function factsOf(agent: string, raw: string): HelperFacts | undefined {
  const face = faceOf(raw);
  if (face === undefined || face < 0) return undefined;
  const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw)?.[1] ?? "";
  let title: unknown;
  try { const line = /^title: (.+?)\r?$/m.exec(head)?.[1]; title = line === undefined ? undefined : JSON.parse(line); } catch { title = undefined; }
  const said = typeof title === "object" && title !== null ? title as Record<string, unknown> : {};
  const zh = typeof said["zh"] === "string" && said["zh"] !== "" ? said["zh"] : undefined, en = typeof said["en"] === "string" && said["en"] !== "" ? said["en"] : undefined;
  if (zh !== undefined || en !== undefined) return { title: { zh: zh ?? en!, en: en ?? zh! }, face };
  const one = typeof title === "string" && title !== "" ? title : agent;
  return { title: { zh: one, en: one }, face };
}

/** Each helper file's facts in the tab, by the helper's name. */
export function helpersIn(tab: string): Map<string, HelperFacts> {
  const found = new Map<string, HelperFacts>();
  let names: string[];
  try { names = readdirSync(tab); } catch { return found; }
  for (const name of names) {
    const agent = HELPER_FILE.exec(name)?.[1];
    if (agent === undefined) continue;
    let raw: string;
    try { raw = readFileSync(join(tab, name), "utf8"); } catch { continue; }
    const facts = factsOf(agent, raw);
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

/** cx-schedule's own tab, where its task cards are. */
export const SCHEDULE_TAB = "background-tasks";

/** A helper as cx reads it: the name its tools take, and beside it the name the seller reads on its card, where that is another. */
export const called = (agent: string, title: string | undefined): string => (title === undefined || title === agent ? agent : `${title} (its name for your tools: ${agent})`);

/** The model (`provider/id`) and thinking level its file names, each absent where the helper goes with cx. */
export function choiceOf(tab: string, agent: string): { readonly model?: string; readonly thinking?: string } {
  let head = "";
  try { head = readFileSync(join(tab, `agent-${agent}.md`), "utf8").split(/^---\r?$/m)[1] ?? ""; } catch { return {}; }
  const line = (key: string): string | undefined => new RegExp(`^${key}: "([^"]+)"\\r?$`, "m").exec(head)?.[1];
  const model = line("model"), thinking = line("thinking");
  return { ...(model === undefined ? {} : { model }), ...(thinking === undefined ? {} : { thinking }) };
}

/** A helper as a notice to cx names it: the name on its card, which the seller knows it by, then the one cx's tools take, where cx is to `call` one, and who added it where that was the seller. */
export function noticed(tab: string, agent: string, call = false): string {
  const title = helpersIn(tab).get(agent)?.title.zh ?? agent;
  let head = "";
  try { head = readFileSync(join(tab, `agent-${agent}.md`), "utf8").split(/^---\r?$/m)[1] ?? ""; } catch { /* no file: cx gave it a name alone */ }
  const beside = [...(title === agent || !call ? [] : [`its name for your tools: ${agent}`]), ...(/^by: "seller"\r?$/m.test(head) ? ["added by the seller"] : [])];
  return beside.length === 0 ? title : `${title} (${beside.join("; ")})`;
}

/**
 * The helpers whose file says `press: "start"`: one the seller added on the page, with the words typed as its 指令. Each comes with those
 * words and with `letGo`, which writes the file again without that line, so they are handed over once.
 */
export function toStart(tab: string): { readonly agent: string; readonly words: string; readonly letGo: () => void }[] {
  let names: string[];
  try { names = readdirSync(tab); } catch { return []; }
  return names.flatMap((name) => {
    const agent = HELPER_FILE.exec(name)?.[1];
    let raw: string;
    try { raw = agent === undefined ? "" : readFileSync(join(tab, name), "utf8"); } catch { return []; }
    const parts = /^(---\r?\n[\s\S]*?)^press: "start"\r?\n([\s\S]*?^---\r?\n)([\s\S]*)$/m.exec(raw);
    if (agent === undefined || parts === null || /^---\r?$/m.test(parts[1]!.slice(3))) return [];
    return [{ agent, words: parts[3]!.trim(), letGo: () => { writeWhole(tab, name, `${parts[1]}${parts[2]}${parts[3]}`); } }];
  });
}
