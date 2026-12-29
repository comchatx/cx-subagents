import { closeSync, fstatSync, openSync, readSync, watch, type FSWatcher } from "node:fs";
import { basename, join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { personDir } from "./board-cards.js";
import { cut, pieces, readJob, readStatus, rootOf } from "./helper-line.js";
import { message, mindOf, pause, stop } from "./helper-ops.js";
import type { EndState } from "./one-job.js";
import { watchRuns, type Status } from "./run-watch.js";

/** A question a helper asks cx, as it reaches cx's conversation, with its run in its details. */
export const QUESTION = "cx-helper-question";
const ENDS: ReadonlySet<string> = new Set(["done", "failed", "stopped", "paused"]);

/** One call of a tool in a helper's session, at its start or its end, as pi reports it. */
type ToolEvent = {
  readonly phase: "start" | "end";
  readonly id: string;
  readonly name: unknown;
  readonly args?: unknown;
  readonly result?: unknown;
  readonly isError?: boolean | undefined;
};

/** A run's start, as the card needs it. */
type RunStarted = {
  readonly run: string;
  /** When the run started, where its folder says; else the card takes the time it heard the start. */
  readonly at?: number | undefined;
  readonly dir?: string | undefined;
  /** The helper the run names. */
  readonly agent?: string | undefined;
  /** The run this one continues, on that run's card. */
  readonly continues?: string | undefined;
  /** What was asked, "" where it is not known; and the title another package gave the job. */
  readonly task: string;
  readonly title?: string | undefined;
};

/** A run's end, as the card needs it. */
type RunEnded = {
  readonly run: string;
  /** How it ended; `off` where the computer stopped under it. */
  readonly state: EndState | "off";
  readonly agent?: string | undefined;
  /** When it ended, where the run says; and how long it ran, where the card holds no start. */
  readonly at?: number | undefined;
  readonly span?: number | undefined;
  readonly dir?: string | undefined;
  /** What a run that finished well made for the seller, by path, first first. */
  readonly reports: readonly string[];
};

/** What a run's folder says when a session starts. */
type Folder = {
  /** The run ended while no session heard it: how, and when where the folder says. */
  readonly ended?: { readonly state: EndState; readonly at?: number | undefined } | undefined;
  /** The run was at work under a boot of the computer that is not this one. */
  readonly cut: boolean;
};

const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {});
const text = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

/**
 * One run's `events.jsonl`, read as the runner appends pi's events to it, each new whole line handed on once; a line cut at the file's end
 * waits for its rest, and a character cut at a chunk's edge for its other bytes. Its folder is watched, so a line is read when it is written.
 */
class Follower {
  #at = 0;
  #rest = "";
  readonly #decoder = new TextDecoder();
  #watcher: FSWatcher | undefined;
  #poll: NodeJS.Timeout | undefined;
  constructor(readonly path: string, readonly heard: (event: Record<string, unknown>) => void) {}

  start(dir: string): void {
    try { this.#watcher = watch(dir, () => this.read()); this.#watcher.on("error", () => { this.#watcher?.close(); this.#watcher = undefined; }); } catch { /* the poll reads it */ }
    this.#poll = setInterval(() => this.read(), 1_000);
    this.#poll.unref();
    this.read();
  }

  read(): void {
    let fd: number;
    try { fd = openSync(this.path, "r"); } catch { return; }
    try {
      const size = fstatSync(fd).size;
      while (this.#at < size) {
        const chunk = Buffer.alloc(Math.min(1 << 20, size - this.#at));
        const got = readSync(fd, chunk, 0, chunk.length, this.#at);
        if (got <= 0) break;
        this.#at += got;
        const lines = (this.#rest + this.#decoder.decode(chunk.subarray(0, got), { stream: true })).split("\n");
        this.#rest = lines.pop() ?? "";
        for (const line of lines) {
          if (line.trim() === "") continue;
          let event: unknown;
          try { event = JSON.parse(line); } catch { continue; }
          this.heard(record(event));
        }
      }
    } finally {
      closeSync(fd);
    }
  }

  stop(): void { this.#watcher?.close(); this.#watcher = undefined; clearInterval(this.#poll); }
}

/** The person whose pi this is: the last part of their board's directory; "" where the computer names none. */
export const ownerOf = (cwd: string): string => { const person = personDir(cwd); return person === undefined ? "" : basename(person); };

/** What a run's folder says when a session starts: ended, or cut under it by a stop of the computer or of its runner. */
export function folderOf(dir: string, boot: string | undefined): Folder {
  const status = readStatus(dir) as Status | undefined;
  const state = status?.state;
  // A run's folder that is gone took the run with it.
  if (state === undefined) return { cut: true };
  if (state === "off") return { cut: true };
  if (state === "working") return { cut: cut(status, boot) };
  return { cut: false, ...(ENDS.has(state) ? { ended: { state: state as EndState, at: status?.endedAt } } : {}) };
}

/**
 * The runs as the card sees them: their starts and ends, the pieces put into one, each run's tool calls from when it is followed, and the
 * seller's presses, each answering whether the run took it.
 */
export function helperRuns(pi: ExtensionAPI) {
  const started: ((run: RunStarted) => void)[] = [];
  const ended: ((run: RunEnded) => void)[] = [];
  const given: ((run: string, pieces: readonly { readonly name: string; readonly text: string }[]) => void)[] = [];
  const followers = new Map<string, Follower>();
  let cwd: string | undefined;
  let session: ExtensionContext | undefined;

  const watcher = watchRuns(() => (cwd === undefined ? undefined : rootOf(cwd)), () => (cwd === undefined ? "" : ownerOf(cwd)), (run, dir, now, before) => {
    const job = readJob(dir) as Record<string, unknown> | undefined;
    // A run at work, first seen or started again: a run that goes on from an earlier start goes on on its card. A job that started and
    // ended between two looks is started on its card before its end.
    const quick = before !== undefined && ENDS.has(String(now.state)) && now.startedAt !== undefined && now.startedAt !== before.startedAt;
    if ((now.state === "working" && now.startedAt !== undefined && now.startedAt !== before?.startedAt) || quick) {
      const one: RunStarted = {
        run, at: now.startedAt, dir, agent: now.agent, task: text(job?.["task"]) ?? "", title: text(job?.["title"]),
        continues: (now.firstAt ?? now.startedAt) < now.startedAt || before !== undefined ? run : undefined,
      };
      for (const listener of started) listener(one);
    }
    if ((now.pieces ?? 0) > 1 && now.pieces !== before?.pieces) for (const listener of given) listener(run, pieces(dir).map((one: { title?: unknown; text?: unknown }) => ({ name: String(one.title ?? one.text), text: String(one.text) })));
    // An end seen as it comes: one that came while no session looked is the session start's (`folder`). The computer's stop under a run
    // is marked `off` with no time of its own. A run that never started has no card to end.
    const off = now.state === "off" && before?.state !== "off";
    if (before === undefined || now.startedAt === undefined || !(off || (ENDS.has(String(now.state)) && now.endedAt !== undefined && (now.endedAt !== before.endedAt || now.state !== before.state)))) return;
    const at = now.endedAt ?? Date.now();
    followers.get(run)?.read();
    followers.get(run)?.stop();
    followers.delete(run);
    const end: RunEnded = {
      run, state: now.state as EndState | "off", agent: now.agent, at, dir,
      span: at - now.startedAt,
      reports: now.state === "done" && now.result !== undefined ? [join(dir, now.result)] : [],
    };
    for (const listener of ended) listener(end);
  });

  pi.on("session_start", (_event, ctx) => { cwd = ctx.cwd; session = ctx; watcher.look(); });
  pi.on("session_shutdown", () => { watcher.stop(); for (const one of followers.values()) one.stop(); followers.clear(); });

  return {
    look: () => watcher.look(),
    onStarted: (listener: (run: RunStarted) => void) => { started.push(listener); },
    onPieces: (listener: (typeof given)[number]) => { given.push(listener); },
    onEnded: (listener: (run: RunEnded) => void) => { ended.push(listener); },
    follow: (run: string, dir: string, heard: (event: ToolEvent) => void) => {
      if (followers.has(run)) return;
      const follower = new Follower(join(dir, "events.jsonl"), (event) => {
        const id = text(event["toolCallId"]);
        const phase = event["type"] === "tool_execution_start" ? "start" : event["type"] === "tool_execution_end" ? "end" : undefined;
        if (id === undefined || phase === undefined) return;
        const one: ToolEvent = { phase, id, name: event["toolName"], args: event["args"], result: event["result"], isError: event["isError"] === true };
        heard(one);
      });
      followers.set(run, follower);
      follower.start(dir);
    },
    pause: async (run: string) => (cwd === undefined ? false : pause(cwd, run)),
    stop: async (run: string) => (cwd === undefined ? false : stop(cwd, run)),
    resume: async (run: string, words: string) => {
      if (cwd === undefined) return false;
      const done = message(cwd, run, words, false, mindOf(pi, session));
      if (!done.ok && done.noModel === true) pi.sendMessage({ customType: "cx-helper-again", content: `The seller let a paused helper go on. ${done.words} It is 已暂停 still, so helper_message is what starts it again.`, display: false }, { triggerTurn: true, deliverAs: "followUp" });
      return done.ok;
    },
  };
}
