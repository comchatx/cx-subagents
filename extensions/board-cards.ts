import { mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, unlinkSync, watch, writeFileSync, type FSWatcher } from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { copyTasks, ensureHelper, HELPER_NAME, helperFaces, helpersIn, SCHEDULE_TAB, type HelperTitle, type TaskReader } from "./helper-files.js";
import { DUE, DUE_STATE, GENERAL, RUN, RUN_STATE } from "./one-job.js";
import { piSubagentsRuns } from "./pi-subagents-runs.js";
import type { Runs, ToolEvent } from "./runs.js";
import { takeIn } from "./take-in.js";

/** What a paused helper is told when the seller lets it go on: pi-subagents' `resume` takes a message and starts the run again from its session. */
export const CONTINUE_PAUSED = "Go on with your task from where you paused.";

/**
 * The line beside pi-subagents' own notice after a Stop that leaves helpers working, in both languages: the page draws the seller's
 * (`comchatx.notice/1`). The count is the helpers' cards still working or waiting; a workflow's own card is no helper.
 */
export const NOTICE_FORM = "comchatx.notice/1";
export const stillWorking = (n: number): string => JSON.stringify({
  form: NOTICE_FORM,
  zh: `${n} 个帮手仍在工作，可在“帮手”看板中暂停或停止。`,
  en: n === 1 ? "A helper is still working. Pause or stop it from the Helpers board." : `${n} helpers are still working. Pause or stop them from the Helpers board.`,
});

/** The package's own tab on the person's board, declared in `package.json` (`comchatx.board`), and the folder its cards are in. */
export const TAB = "helpers";
/** The name the tab and the helpers' folders had before 0.14.0, taken in at each session start while a folder of it is there. */
export const OLD_TAB = "帮手";
/** The environment the computer hands each person's pi, naming that person's board (`CX_PERSON_FACTS`). */
export const PERSON_FACTS = "CX_PERSON_FACTS";
const BOARD = "board";
const PERSON = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
/** The most of one file the board reads; a larger card is cut to it. */
export const CARD_MAX_BYTES = 32 * 1024;
const NAME_MAX = 200;
/** The most of a card its two lists take, so the head stays a small part of what the board reads: about three hundred long addresses. */
export const LISTS_MAX_BYTES = 24 * 1024;
/** The most of a card its steps take, beside its two lists, so the card stays within what the board reads; later steps past it are left off. */
export const STEPS_MAX_BYTES = 6 * 1024;
/** The most characters of one step's words. */
const STEP_MAX = 200;

/** How a helper stands, as its card says it. `off`: it was at work when cx's computer stopped, and its run was lost with it. */
export type State = "working" | "waiting" | "paused" | "done" | "failed" | "timeout" | "stopped" | "off";
const AT_WORK: ReadonlySet<string> = new Set(["working", "waiting", "paused"]);

/** What the seller pressed on a card, written into it by the page: the package does it and writes the card again without it. */
export type Press = "pause" | "resume" | "stop" | "remove";
const PRESSES: ReadonlySet<string> = new Set(["pause", "resume", "stop", "remove"]);

/** One step of a helper's list, as rpiv-todo's `todo` tool holds it: done, the one in work, or not started. */
export type Step = { readonly words: string; readonly state: "done" | "now" | "todo" };
const STEP_STATES: Readonly<Record<string, Step["state"]>> = { completed: "done", in_progress: "now", pending: "todo" };

/** A card's facts: the front matter the page reads, the task under it. */
export type Card = {
  readonly file: string;
  /** The helper the job was handed to, by pi-subagents' name for it: a plugin's named helper, else cx's general helper (`GENERAL`). */
  readonly agent?: string;
  readonly name: string;
  readonly face: number;
  readonly state: State;
  /** When its first run started, ms. */
  readonly at: number;
  /** When it ended, ms; and how long its runs ran in all, in seconds. */
  readonly ended?: number;
  readonly took?: number;
  /**
   * The seconds its earlier runs ran, and when its present run started, ms, as pi-subagents' `status.json` says: the time a helper ran
   * is its runs' own, from each start to its end, so a helper continued goes on from what its runs before it took.
   */
  readonly ran?: number;
  readonly since?: number;
  readonly run: string;
  /** pi-subagents' folder for the run, which holds its `status.json` and `events.jsonl`. */
  readonly dir?: string;
  /** The files it wrote, by their path in cx's folder; and what it read, a page by its address and a file by its path; first first. */
  readonly files?: readonly string[];
  readonly reads?: readonly string[];
  /** The helper's own list of steps, the latest it gave. */
  readonly steps?: readonly Step[];
  /** Whose pi started it: the id of the person whose board holds the card, the last part of its directory. */
  readonly startedBy?: string;
  readonly task: string;
};
/** A card as read back: one of the package's earlier versions (`kind: finding`) has no state and no face. */
export type ReadCard = Omit<Card, "state" | "face"> & { readonly state?: State; readonly face?: number; readonly press?: Press };
/** This boot of the computer, as pi-subagents reads it on Linux; none where the system gives none. */
const linuxBoot = (): string | undefined => { try { return readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim() || undefined; } catch { return undefined; } };
type Options = { readonly now?: () => number; readonly boot?: () => string | undefined; readonly runs?: Runs };

const text = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);
const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {});

/** A helper's first name: the task's first line, at most 200 characters. The seller can change it on the card. */
export const firstLine = (task: string): string => {
  const line = (task.split(/\r?\n/).find((one) => one.trim() !== "") ?? "").replace(/\s+/g, " ").trim();
  return line.length > NAME_MAX ? `${line.slice(0, NAME_MAX - 1)}…` : line;
};

export const stamp = (ms: number): string => new Date(ms).toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
const idPart = (id: string): string => id.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 80);
const suffix = (id: string): string => `-subagent-${idPart(id)}.md`;
/** The longest helper's name a run's file name holds, URI-encoded; a longer one is left out of it. */
const NAMED_MAX = 120;
/**
 * A run's file: `<start>-<helper>-subagent-<run>.md`, the helper's name URI-encoded, so the 帮手 page counts a run under its helper from
 * the tab's list without reading it (`page/helper-card.js` `helperIn`). A name longer than `NAMED_MAX` is left out, and the page reads
 * that run at the open. A run's helper never changes, so the name stays its address.
 */
export const runFile = (at: number, agent: string, run: string): string => {
  const named = encodeURIComponent(agent);
  return `${stamp(at)}${named.length <= NAMED_MAX ? `-${named}` : ""}${suffix(run)}`;
};
const OURS = /-subagent-[A-Za-z0-9_-]+\.md$/;
const iso = (ms: number): string => new Date(ms).toISOString();

/** A card as its file holds it: front matter with one fact a line, each value as JSON, then the task, cut to what the board reads whole. */
export function cardText(card: Card): string {
  const facts: [string, unknown][] = [["kind", "helper"], ...(card.agent === undefined ? [] : [["agent", card.agent] as [string, unknown]]), ["title", card.name], ["face", card.face], ["state", card.state], ["at", iso(card.at)]];
  if (card.ended !== undefined) facts.push(["ended", iso(card.ended)]);
  if (card.took !== undefined) facts.push(["took", card.took]);
  if (card.ran !== undefined) facts.push(["ran", card.ran]);
  if (card.since !== undefined) facts.push(["since", iso(card.since)]);
  facts.push(["run", card.run]);
  if (card.dir !== undefined) facts.push(["dir", card.dir]);
  if (card.files !== undefined && card.files.length > 0) facts.push(["files", card.files]);
  if (card.reads !== undefined && card.reads.length > 0) facts.push(["reads", card.reads]);
  if (card.steps !== undefined && card.steps.length > 0) facts.push(["steps", card.steps]);
  if (card.startedBy !== undefined) facts.push(["startedBy", card.startedBy]);
  const head = `---\n${facts.map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join("\n")}\n---\n\n`;
  const room = CARD_MAX_BYTES - Buffer.byteLength(head) - 1;
  const body = Buffer.byteLength(card.task) <= room ? card.task : `${Buffer.from(card.task).subarray(0, room - 3).toString().replace(/�+$/, "")}…`;
  return `${head}${body}\n`;
}

/** A card's facts read back from its file, each value as JSON or, where it is not JSON, as it stands. */
export function readCard(file: string, raw: string): ReadCard | undefined {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n\r?\n?([\s\S]*)$/.exec(raw);
  if (match === null) return undefined;
  const facts = new Map<string, unknown>();
  for (const line of match[1]!.split(/\r?\n/)) {
    const at = line.indexOf(": ");
    if (at <= 0) continue;
    const value = line.slice(at + 2);
    try { facts.set(line.slice(0, at), JSON.parse(value)); } catch { facts.set(line.slice(0, at), value); }
  }
  const time = (key: string): number | undefined => { const ms = Date.parse(String(facts.get(key) ?? "")); return Number.isFinite(ms) ? ms : undefined; };
  const at = time("at");
  if (at === undefined) return undefined;
  const state = text(facts.get("state")) as State | undefined;
  const face = facts.get("face");
  const took = facts.get("took");
  const ended = time("ended");
  const since = time("since");
  const ran = facts.get("ran");
  const dir = text(facts.get("dir"));
  const list = (key: string): readonly string[] | undefined => { const value = facts.get(key); return Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : undefined; };
  const files = list("files");
  const reads = list("reads");
  const run = text(facts.get("run")) ?? (/-subagent-([A-Za-z0-9_-]+)\.md$/.exec(file)?.[1] ?? "");
  const press = text(facts.get("press"));
  const startedBy = text(facts.get("startedBy"));
  const agent = text(facts.get("agent"));
  const given = facts.get("steps");
  const steps = Array.isArray(given) ? given.map(record).filter((one) => typeof one["words"] === "string" && ["done", "now", "todo"].includes(String(one["state"]))).map((one) => ({ words: one["words"] as string, state: one["state"] as Step["state"] })) : undefined;
  return {
    file, ...(agent === undefined || agent === "" ? {} : { agent }), name: text(facts.get("title")) ?? "", at, run, task: match[2]!.replace(/\n$/, ""),
    ...(state === undefined ? {} : { state }), ...(typeof face === "number" && Number.isInteger(face) ? { face } : {}),
    ...(ended === undefined ? {} : { ended }), ...(typeof took === "number" ? { took } : {}), ...(dir === undefined ? {} : { dir }),
    ...(typeof ran === "number" ? { ran } : {}), ...(since === undefined ? {} : { since }),
    ...(files === undefined ? {} : { files }), ...(reads === undefined ? {} : { reads }), ...(steps === undefined ? {} : { steps }),
    ...(press !== undefined && PRESSES.has(press) ? { press: press as Press } : {}), ...(startedBy === undefined ? {} : { startedBy }),
  };
}

/**
 * The person's board this session writes to: the one the computer names for the person (`CX_PERSON_FACTS`, "Their board directory is
 * …/."), so a computer that holds several people's boards writes each helper on its asker's; else, where nothing names it, the one
 * person's directory under `board/`, and none when there is not exactly one.
 */
export function personDir(cwd: string, facts: string | undefined = process.env[PERSON_FACTS]): string | undefined {
  const named = facts === undefined ? undefined : /Their board directory is (.+?)\/?\.\s*$/m.exec(facts)?.[1];
  if (named !== undefined && named.trim() !== "") return named.trim();
  let people: string[];
  try {
    people = readdirSync(join(cwd, BOARD), { withFileTypes: true }).filter((one) => one.isDirectory()).map((one) => one.name);
  } catch {
    return undefined;
  }
  return people.length === 1 && PERSON.test(people[0]!) ? join(cwd, BOARD, people[0]!) : undefined;
}

const tabDir = (person: string): string => join(person, TAB);

/** The package's cards in the tab, each read; a file that is not one of its cards is left out. */
function cardsIn(person: string): ReadCard[] {
  let names: string[];
  try { names = readdirSync(tabDir(person)); } catch { return []; }
  return names.filter((name) => OURS.test(name) && !name.startsWith(".")).sort().flatMap((name) => {
    try { return readCard(name, readFileSync(join(tabDir(person), name), "utf8")) ?? []; } catch { return []; }
  });
}

/** Writes a card whole beside its name and renames it over the name, so the board never reads half of one and sees it change. */
function write(person: string, card: Card): void {
  const dir = tabDir(person);
  mkdirSync(dir, { recursive: true });
  const temp = join(dir, `.${card.file}.${process.pid}.tmp`);
  // A card is written only on the board of the person whose pi runs its helper, so that person started it, whatever the card held.
  writeFileSync(temp, cardText({ ...card, startedBy: basename(resolve(person)) }));
  renameSync(temp, join(dir, card.file));
}

/** A card read back, as it is written again: the press it was asked is not kept, and an earlier version's card is a done one. */
const whole = (card: ReadCard): Card => { const { press: _press, ...rest } = card; return { ...rest, face: card.face ?? 0, state: card.state ?? "done" }; };

/**
 * What the name before 0.14.0 left, taken in: the person's old tab into the tab, their old helpers' folders into `helpers/<person>/` in
 * cx's folder (`tree`), and on each card a file's path in the old folder named as the move named the file. It runs at each session start and finds what
 * is there; a helper continued across the update writes in the folder its session names, the old one, which the next start takes in.
 */
export function takeInOld(tree: string, person: string): void {
  const me = basename(person);
  takeIn(join(person, OLD_TAB), tabDir(person));
  const moved = takeIn(join(tree, OLD_TAB, me), join(tree, TAB, me));
  try { rmdirSync(join(tree, OLD_TAB)); } catch { /* another person's helpers' folders are in it, or it is gone */ }
  const old = `${OLD_TAB}/`;
  // A path is named as the move named its file, `-2` where the name was held. One the move did not take this time names a file a step
  // stopped half way took under its own name before the card was written.
  const now = (path: string): string => {
    if (!path.startsWith(old)) return path;
    const came = moved.get(join(tree, path));
    return came === undefined ? `${TAB}/${path.slice(old.length)}` : relative(tree, came);
  };
  const renamed = (paths: readonly string[]): readonly string[] => [...new Set(paths.map(now))];
  for (const card of cardsIn(person)) {
    if (![...(card.files ?? []), ...(card.reads ?? [])].some((path) => path.startsWith(old))) continue;
    write(person, { ...whole(card), ...(card.files === undefined ? {} : { files: renamed(card.files) }), ...(card.reads === undefined ? {} : { reads: renamed(card.reads) }) });
  }
}

/**
 * The card a run has in the tab, read again: the name the seller gave it is the file's, not the session's. A card is named for its first
 * run; one continued since names its present run in its `run`.
 */
function found(person: string, run: string): ReadCard | undefined {
  if (run === "") return undefined;
  let names: string[];
  try { names = readdirSync(tabDir(person)); } catch { return undefined; }
  const name = names.filter((one) => one.endsWith(suffix(run)) && !one.startsWith(".")).sort().at(-1);
  const named = name === undefined ? undefined : (() => { try { return readCard(name, readFileSync(join(tabDir(person), name), "utf8")); } catch { return undefined; } })();
  if (named !== undefined && named.run === run) return named;
  return cardsIn(person).filter((card) => card.run === run).at(-1);
}

/** The next face: one after the highest any card or helper in the tab holds. */
const nextFace = (person: string): number => [...cardsIn(person).map((card) => card.face ?? -1), ...helperFaces(tabDir(person))].reduce((most, face) => Math.max(most, face + 1), 0);

/** Where cx-schedule keeps its reader of its task cards; loaded where 定时任务 is installed beside this package. */
const SCHEDULE_READER = "@comchatx/cx-schedule/extensions/board-cards.ts";
async function scheduleReader(): Promise<TaskReader | undefined> {
  try {
    const module = (await import(SCHEDULE_READER)) as { readCard?: unknown };
    return typeof module.readCard === "function" ? (module.readCard as TaskReader) : undefined;
  } catch {
    return undefined;
  }
}

/** A card still at work whose run a stop of cx's computer cut is marked `off` when a session starts. */
export function markOff(person: string, runs: Runs, boot: string | undefined = linuxBoot()): number {
  let marked = 0;
  for (const card of cardsIn(person)) {
    if (card.state === undefined || !AT_WORK.has(card.state) || card.dir === undefined || !runs.folder(card.dir, boot).cut) continue;
    write(person, { ...card, face: card.face ?? 0, state: "off" });
    marked += 1;
  }
  return marked;
}

/** A tool a helper calls to ask cx, which waits for cx's answer (`isBlockingSupervisorTool`, pi-subagents `supervisor-wait-timer.js`). */
const asksCx = (name: unknown, args: unknown): boolean => {
  const call = record(args);
  if (name === "contact_supervisor") return call["reason"] === "need_decision" || call["reason"] === "interview_request";
  return name === "intercom" && call["action"] === "ask";
};

/**
 * What one of the four tools a card lists hands it when the call ends well: `write` and `edit` a file it wrote, `read` a file it read,
 * `fetch_content` the pages it read (`url`, or each of `urls`). A file is named by its path in cx's folder (`tree`), the folder the board
 * opens files from, a relative path read against it; a file outside it is no file the board can show and is not listed. A file read in a
 * folder whose name begins with a dot, pi's and the packages' own (`.pi/npm`, the sessions), is not the seller's and is not listed either;
 * a file of the seller's whose own name begins with a dot is.
 */
export function arrival(tool: unknown, args: unknown, tree: string): { readonly files: readonly string[]; readonly reads: readonly string[] } {
  const call = record(args);
  const inTree = (path: unknown): string[] => {
    if (typeof path !== "string" || path.trim() === "") return [];
    const at = relative(tree, resolve(tree, path.replace(/^@/, "")));
    return at === "" || at.startsWith("..") || isAbsolute(at) ? [] : [at];
  };
  if (tool === "write" || tool === "edit") return { files: inTree(call["path"]), reads: [] };
  if (tool === "read") return { files: [], reads: inTree(call["path"]).filter((at) => !at.split(sep).slice(0, -1).some((part) => part.startsWith("."))) };
  if (tool === "fetch_content") {
    const pages = [call["url"], ...(Array.isArray(call["urls"]) ? call["urls"] : [])].filter((one): one is string => typeof one === "string" && /^https?:\/\/\S+$/i.test(one.trim())).map((one) => one.trim());
    return { files: [], reads: pages };
  }
  return { files: [], reads: [] };
}

/**
 * A helper's steps from a `todo` call's result: rpiv-todo puts the whole list in each result's `details`, a deleted step marked so.
 * None where the result holds no list, as a refused call's; the first steps are kept while they fit `STEPS_MAX_BYTES`.
 */
export function stepsOf(result: unknown): readonly Step[] | undefined {
  const details = record(record(result)["details"]);
  if (details["error"] !== undefined || !Array.isArray(details["tasks"])) return undefined;
  const steps: Step[] = [];
  let size = 2;
  for (const task of details["tasks"].map(record)) {
    const state = STEP_STATES[String(task["status"])];
    const words = firstLine(text(task["subject"]) ?? "");
    if (state === undefined || words === "") continue;
    const one = { words: words.length > STEP_MAX ? `${words.slice(0, STEP_MAX - 1)}…` : words, state };
    const more = Buffer.byteLength(JSON.stringify(one)) + 1;
    if (size + more > STEPS_MAX_BYTES) break;
    steps.push(one);
    size += more;
  }
  return steps;
}

/**
 * The reports a run that finished made, as its end names them, first among the card's files: what the helper made for the seller. A run
 * paused, stopped or cut short made none; its card keeps its files as they were. A call's `output` would put the report elsewhere, but
 * rewrites the helper's task with that path as the one that wins, over a place the task names.
 */
export function withReport(files: readonly string[] | undefined, reports: readonly string[], tree: string): { files?: string[] } {
  const all = [...new Set([...reports.flatMap((path) => arrival("write", { path }, tree).files), ...(files ?? [])])];
  return all.length === 0 ? {} : { files: all };
}

/** A card with what arrived added at the ends of its lists, each once, while both lists stay within `LISTS_MAX_BYTES`. */
export function withArrival(card: Card, came: { readonly files: readonly string[]; readonly reads: readonly string[] }): Card {
  const files = [...(card.files ?? [])];
  const reads = [...(card.reads ?? [])];
  let size = Buffer.byteLength(JSON.stringify(files)) + Buffer.byteLength(JSON.stringify(reads));
  const add = (list: string[], one: string): void => {
    if (list.includes(one)) return;
    const more = Buffer.byteLength(JSON.stringify(one)) + 1;
    if (size + more > LISTS_MAX_BYTES) return;
    list.push(one);
    size += more;
  };
  for (const one of came.files) add(files, one);
  for (const one of came.reads) add(reads, one);
  return { ...card, files, reads };
}

/**
 * The four tools' calls that ended well in a helper's own session file, in order, for a run whose `events.jsonl` stopped at its bound:
 * each call as the helper's message holds it, joined to its result by the call's id.
 */
export function sessionArrivals(path: string, tree: string): { readonly files: readonly string[]; readonly reads: readonly string[] } {
  let raw: string;
  try { raw = readFileSync(path, "utf8"); } catch { return { files: [], reads: [] }; }
  const calls = new Map<string, { name: unknown; args: unknown }>();
  const files: string[] = [];
  const reads: string[] = [];
  for (const line of raw.split("\n")) {
    if (line.trim() === "") continue;
    let entry: Record<string, unknown>;
    try { entry = record(JSON.parse(line)); } catch { continue; }
    const message = record(entry["message"]);
    if (message["role"] === "assistant" && Array.isArray(message["content"])) {
      for (const part of message["content"].map(record)) if (part["type"] === "toolCall" && typeof part["id"] === "string") calls.set(part["id"], { name: part["name"], args: part["arguments"] });
    }
    if (message["role"] === "toolResult" && message["isError"] !== true && typeof message["toolCallId"] === "string") {
      const call = calls.get(message["toolCallId"]);
      if (call === undefined) continue;
      const came = arrival(call.name, call.args, tree);
      files.push(...came.files);
      reads.push(...came.reads);
    }
  }
  return { files, reads };
}

/** The words of a message as cx's model reads it, and the same message with a line added at its end. */
const wordsOf = (content: unknown): string => (typeof content === "string" ? content : Array.isArray(content) ? content.map((part) => text(record(part)["text"]) ?? "").join("") : "");
const withLine = <T extends Record<string, unknown>>(message: T, line: string): T => {
  const content = message["content"];
  return { ...message, content: typeof content === "string" ? `${content}\n\n${line}` : [...(Array.isArray(content) ? content : []), { type: "text", text: `\n\n${line}` }] };
};
/**
 * The card a seller's message was written on: the board ends a page's message with its own mark, the tab it came from and the card,
 * each written with `&` and `"` as entities. The name in the words is for the seller and cx to read, and two cards may bear one.
 */
const FROM_BOARD = /\n\n<board from="([^"\n]*)"(?: card="([^"\n]*)")?><\/board>\s*$/;
const unnamed = (file: string): string => file.replaceAll("&quot;", "\"").replaceAll("&amp;", "&");
const cardOfMessage = (content: unknown): string | undefined => {
  const from = FROM_BOARD.exec(wordsOf(content));
  return from === null || unnamed(from[1]!) !== TAB || from[2] === undefined ? undefined : unnamed(from[2]);
};
/** A card's name as one line of what cx reads. */
const oneLine = (name: string): string => name.replace(/\s+/g, " ").trim();

/**
 * Each background run is a card in the package's tab on the asker's board: at its start, at work, its task's first line
 * its name, its face the next in order; waiting for cx's answer while it asks cx, and at work again when the answer comes; at its end,
 * done, stopped, paused, at its time limit or failed, with when and how long. A run continued (`resume`) goes on on its card. A session's
 * start marks `off` a card whose run was lost to a stop of cx's computer, and ends one whose run ended while no session heard it. The name
 * the seller writes on the card is kept, and what the seller presses on it is done: pause, go on, stop, remove.
 */
export function boardCards(pi: ExtensionAPI, options: Options = {}): void {
  const now = options.now ?? Date.now;
  const boot = options.boot ?? linuxBoot;
  const runs = options.runs ?? piSubagentsRuns(pi);
  /** The cards whose press is being done, so a second look at the tab does not do it twice. */
  const pressing = new Set<string>();
  /** What was added to a message for cx, by the message, so a message reads the same at every request. */
  const added = new Map<string, string>();
  let tabWatch: FSWatcher | undefined;
  let tasksWatch: FSWatcher | undefined;
  /** A helper a workflow started: a step of the workflow's job, on its card, by its own run. */
  const workflowSteps = new Map<string, { readonly parent: string; readonly words: string }>();
  let cwd = process.cwd();

  /** Rewrites a run's card with what changed, the name and face its file holds kept. */
  const update = (person: string, run: string, change: (card: Card) => Card): void => {
    const card = found(person, run);
    if (card?.state === undefined) return;
    const next = change(whole(card));
    if (next.state !== card.state || next.files?.length !== card.files?.length || next.reads?.length !== card.reads?.length || JSON.stringify(next.steps ?? []) !== JSON.stringify(card.steps ?? [])) write(person, next);
  };

  /**
   * What the seller pressed on a card, done once: pause interrupts the run, go on resumes it with `CONTINUE_PAUSED`, stop stops it, and
   * the run's own start or end then writes the card. Remove takes away a card no longer at work. Where the run does not take the press, or
   * the card no longer stands as the press needs, the card is written again as it stands, without the press.
   */
  const doPress = async (person: string, card: ReadCard): Promise<void> => {
    if (card.press === undefined || pressing.has(card.file)) return;
    pressing.add(card.file);
    const atWork = card.state !== undefined && AT_WORK.has(card.state);
    try {
      if (card.press === "remove") {
        if (atWork) write(person, whole(card));
        else try { unlinkSync(join(tabDir(person), card.file)); } catch { /* gone already */ }
        return;
      }
      const ask = card.press === "pause" ? (card.state === "working" || card.state === "waiting") && runs.pause(card.run)
        : card.press === "stop" ? atWork && runs.stop(card.run)
          : card.state === "paused" && runs.resume(card.run, CONTINUE_PAUSED);
      // Done, the run's own start or end writes the card, without the press: a pause's or a stop's end, a resume's start.
      if (ask !== false && (await ask)) return;
      const stands = cardsIn(person).find((one) => one.file === card.file);
      if (stands?.press !== undefined) write(person, whole(stands));
    } finally {
      pressing.delete(card.file);
    }
  };
  const presses = (person: string): void => { for (const card of cardsIn(person)) if (card.press !== undefined) void doPress(person, card); };

  const follow = (person: string, run: string, dir: string): void => {
    const waits = new Set<string>();
    const calls = new Map<string, { name: unknown; args: unknown }>();
    runs.follow(run, dir, (event: ToolEvent) => {
      const { id } = event;
      if (event.phase === "start" && ["write", "edit", "read", "fetch_content"].includes(String(event.name))) calls.set(id, { name: event.name, args: event.args });
      if (event.phase === "end" && calls.has(id)) {
        const call = calls.get(id)!;
        calls.delete(id);
        if (event.isError !== true) update(person, run, (card) => withArrival(card, arrival(call.name, call.args, cwd)));
      }
      if (event.phase === "end" && event.name === "todo" && event.isError !== true) {
        const steps = stepsOf(event.result);
        if (steps !== undefined) update(person, run, (card) => ({ ...card, steps }));
      }
      if (event.phase === "start" && asksCx(event.name, event.args)) {
        waits.add(id);
        update(person, run, (card) => (card.state === "working" ? { ...card, state: "waiting" } : card));
      }
      if (event.phase === "end" && waits.delete(id) && waits.size === 0) {
        update(person, run, (card) => (card.state === "waiting" ? { ...card, state: "working" } : card));
      }
    });
  };

  /**
   * Each helper's facts as last said on the bus, by name: a helper's title and face go to cx-schedule (`RUN_STATE` and `DUE_STATE`, with no task) at each
   * session start and when the helper's file is made or changed, so a task's row draws the face of a helper that has not run yet.
   */
  const told = new Map<string, string>();
  const tellHelpers = (person: string): void => {
    for (const [agent, helper] of helpersIn(tabDir(person), GENERAL)) {
      const said = JSON.stringify(helper);
      if (told.get(agent) === said) continue;
      told.set(agent, said);
      pi.events.emit(RUN_STATE, { version: 1, agent, helper });
      pi.events.emit(DUE_STATE, { version: 1, by: agent, helper });
    }
  };
  /** The helpers' tasks copied again, once the session has read 定时任务's cards: at each job another package asks for, as well as at a change. */
  let copyNow: (() => void) | undefined;
  pi.events.on(RUN, () => { copyNow?.(); });
  pi.events.on(DUE, () => { copyNow?.(); });
  // A task cx makes or changes in its turn: its copy at the turn's end, where the 后台任务 tab was not there to watch at the start.
  pi.on("agent_end", () => { copyNow?.(); });

  /**
   * The names the packages that bring helpers gave them, by helper, as heard this process: each goes into its helper's file when heard and
   * at each session start, whichever of the two packages' starts came first.
   */
  const names = new Map<string, HelperTitle>();
  const nameHelper = (person: string, agent: string, title: HelperTitle): void => { ensureHelper(tabDir(person), agent, () => nextFace(person), now(), title); };
  pi.events.on(HELPER_NAME, (data) => {
    const event = record(data), title = record(event["title"]);
    const agent = text(event["agent"]), zh = text(title["zh"]), en = text(title["en"]);
    if (agent === undefined || zh === undefined || en === undefined) return;
    names.set(agent, { zh, en });
    const person = personDir(cwd);
    if (person !== undefined) nameHelper(person, agent, { zh, en });
  });

  pi.on("session_start", (_event, ctx) => {
    cwd = ctx.cwd;
    told.clear();
    copyNow = undefined;
    const person = personDir(cwd);
    if (person === undefined) return;
    try { takeInOld(cwd, person); } catch { /* what is left is taken in at the next start */ }
    const booted = boot();
    markOff(person, runs, booted);
    for (const card of cardsIn(person)) {
      if (card.state === undefined || !AT_WORK.has(card.state) || card.dir === undefined) continue;
      // A run that ended while no session heard its end is ended here, from what its folder says, as its end would have written it.
      const ended = runs.folder(card.dir, booted).ended;
      if (ended === undefined) { follow(person, card.run, card.dir); continue; }
      const at = ended.at ?? now();
      const took = (card.ran ?? 0) + Math.max(0, Math.round((at - (card.since ?? at)) / 1000));
      write(person, { ...whole(card), state: ended.state, ended: at, took, ran: took });
    }
    mkdirSync(tabDir(person), { recursive: true });
    for (const [agent, title] of names) nameHelper(person, agent, title);
    try { tabWatch = watch(tabDir(person), () => { presses(person); tellHelpers(person); }); tabWatch.on("error", () => { tabWatch?.close(); tabWatch = undefined; }); } catch { /* no presses heard */ }
    presses(person);
    tellHelpers(person);
    // The tasks the helpers run, copied in once now and again at each change of the 后台任务 tab: a copy a change behind mends at the next.
    void scheduleReader().then((read) => {
      copyTasks(person, tabDir(person), read);
      if (read === undefined) return;
      copyNow = () => copyTasks(person, tabDir(person), read);
      try {
        tasksWatch = watch(join(person, SCHEDULE_TAB), () => copyTasks(person, tabDir(person), read));
        tasksWatch.on("error", () => { tasksWatch?.close(); tasksWatch = undefined; });
      } catch { /* no 后台任务 tab yet: its tasks are copied at the next start */ }
    });
  });
  pi.on("agent_end", (_event, ctx) => {
    if (ctx.signal?.aborted !== true) return;
    const person = personDir(ctx.cwd);
    // Helpers at work, each once: a helper takes one job at a time, and a workflow's job is its general helper's.
    const working = person === undefined ? 0 : new Set(cardsIn(person).filter((card) => card.state === "working" || card.state === "waiting").map((card) => card.agent ?? (card.dir !== undefined && runs.folder(card.dir, undefined).workflow ? GENERAL : card.run))).size;
    if (working > 0) ctx.ui.notify(stillWorking(working), "info");
  });
  pi.on("session_shutdown", () => { tabWatch?.close(); tabWatch = undefined; tasksWatch?.close(); tasksWatch = undefined; });
  pi.on("tool_call", (_event, ctx) => { cwd = ctx.cwd; });

  /**
   * What cx's model reads, with the card's name where cx cannot know it: a helper's question says which card asks, and the seller's
   * message to a helper which run the card's name is. Each line is made once a message, so the conversation reads the same each time.
   */
  pi.on("context", (event) => {
    const person = personDir(cwd);
    if (person === undefined) return;
    let changed = false;
    const messages = event.messages.map((message) => {
      const one = message as unknown as Record<string, unknown>;
      // A line is kept by the message and what it is about, the run that asks or the card written on, so no other message takes it.
      const run = runs.asking(one);
      const file = one["role"] === "user" ? cardOfMessage(one["content"]) : undefined;
      if (run === undefined && file === undefined) return message;
      const key = `${String(one["timestamp"])}:${run === undefined ? `card ${file}` : `run ${run}`}`;
      let line = added.get(key);
      if (line === undefined) {
        const card = run !== undefined ? found(person, run) : cardsIn(person).find((each) => each.file === file);
        if (card === undefined || oneLine(card.name) === "") return message;
        line = run !== undefined ? `(On the seller's board this helper is the card “${oneLine(card.name)}”.)` : `(The card “${oneLine(card.name)}” on the seller's board is helper run ${card.run}.)`;
        added.set(key, line);
      }
      changed = true;
      return withLine(one, line) as unknown as typeof message;
    });
    return changed ? { messages } : undefined;
  });

  runs.onStarted((started) => {
    const person = personDir(cwd);
    if (person === undefined) return;
    const { run, dir, task } = started;
    const at = started.at ?? now();
    // A helper a workflow starts is a step of the workflow's one job, on its card: no card of its own.
    if (started.stepOf !== undefined) {
      const parent = started.stepOf;
      const words = firstLine(task) || (started.agent ?? GENERAL);
      workflowSteps.set(run, { parent, words });
      update(person, parent, (card) => ({ ...card, steps: [...(card.steps ?? []), { words, state: "now" }] }));
      return;
    }
    const continued = started.continues === undefined ? undefined : found(person, started.continues);
    if (continued !== undefined) {
      // A helper goes on with the steps it had, paused or ended, until it lists them again: its session's list, earlier steps and new.
      const { ended: _ended, took: _took, ...card } = whole(continued);
      write(person, { ...card, state: "working", ran: card.ran ?? 0, since: at, run, ...(dir === undefined ? {} : { dir }) });
      if (dir !== undefined) follow(person, run, dir);
      return;
    }
    const before = found(person, run);
    // The job's helper: the run's agent; a workflow's own run, which names none, is its general helper's. Its face is its helper's.
    const agent = before?.agent ?? (started.workflow ? undefined : started.agent) ?? GENERAL;
    const face = before?.face ?? ensureHelper(tabDir(person), agent, () => nextFace(person), at, names.get(agent)) ?? nextFace(person);
    write(person, {
      file: before?.file ?? runFile(at, agent, run), agent,
      name: before?.name || firstLine(started.title ?? "") || firstLine(task) || agent,
      face, state: "working", at, ran: 0, since: at, run, task, ...(dir === undefined ? {} : { dir }),
    });
    if (dir !== undefined) follow(person, run, dir);
  });

  runs.onEnded((end) => {
    const { run } = end;
    const person = personDir(cwd);
    if (person === undefined) return;
    // A workflow's step ended: done on the job's card where it ended well; one that did not stays in work, and is drawn cut once the job ends.
    const step = workflowSteps.get(run);
    if (step !== undefined) {
      workflowSteps.delete(run);
      if (end.state === "done") update(person, step.parent, (card) => {
        const at = (card.steps ?? []).findIndex((one) => one.words === step.words && one.state === "now");
        return at < 0 ? card : { ...card, steps: (card.steps ?? []).map((one, n) => (n === at ? { ...one, state: "done" as const } : one)) };
      });
      return;
    }
    const ended = end.at ?? now();
    const before = found(person, run);
    // Where the run's events stopped short of its end, what the helper wrote and read after them is taken from its session files.
    const card = before === undefined ? undefined : end.sessions
      .reduce((one, session) => withArrival(one, sessionArrivals(session, cwd)), { ...before, face: before.face ?? 0, state: before.state ?? "working" } as Card);
    // One start and one end for the run: the start the card took as `since`, and the end's own time. The run's own span is read only
    // where the card holds no start.
    const span = card?.since !== undefined ? ended - card.since : end.span ?? 0;
    const took = (card?.ran ?? 0) + Math.max(0, Math.round(span / 1000));
    const dir = card?.dir ?? end.dir;
    write(person, {
      file: card?.file ?? runFile(ended, card?.agent ?? GENERAL, run), ...(card?.agent === undefined ? {} : { agent: card.agent }), name: card?.name || (end.agent ?? "subagent"), face: card?.face ?? nextFace(person),
      // A run a stop cut, its card marked `off` at the start, ends here as its runner's own reconciliation fails it: it stays `off`.
      state: card?.state === "off" ? "off" : end.state, at: card?.at ?? ended, ended, took, ran: took, run, task: card?.task ?? "", ...(dir === undefined ? {} : { dir }),
      ...withReport(card?.files, end.reports, cwd), ...(card?.reads === undefined ? {} : { reads: card.reads }), ...(card?.steps === undefined ? {} : { steps: card.steps }),
    });
  });
}

export default function (pi: ExtensionAPI): void {
  boardCards(pi);
}
