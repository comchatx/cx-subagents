import type { EndState } from "./one-job.js";

/** One call of a tool in a helper's session, at its start or its end, as pi reports it. */
export type ToolEvent = {
  readonly phase: "start" | "end";
  readonly id: string;
  readonly name: unknown;
  readonly args?: unknown;
  readonly result?: unknown;
  readonly isError?: boolean | undefined;
};

/** A run's start, as the card needs it. */
export type RunStarted = {
  readonly run: string;
  /** When the run started, where its folder says; else the card takes the time it heard the start. */
  readonly at?: number | undefined;
  readonly dir?: string | undefined;
  /** The helper the run names; a workflow's own run names none of its own. */
  readonly agent?: string | undefined;
  /** A workflow's own run: a call that starts helpers, and no helper. */
  readonly workflow: boolean;
  /** The run of the workflow this run is a step of. */
  readonly stepOf?: string | undefined;
  /** The run this one continues, on that run's card. */
  readonly continues?: string | undefined;
  /** What was asked, "" where it is not known; and the title another package gave the job. */
  readonly task: string;
  readonly title?: string | undefined;
};

/** A run's end, as the card needs it. */
export type RunEnded = {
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
export type Folder = {
  /** The run ended while no session heard it: how, and when where the folder says. */
  readonly ended?: { readonly state: EndState; readonly at?: number | undefined } | undefined;
  /** The run was at work under a boot of the computer that is not this one. */
  readonly cut: boolean;
  readonly workflow: boolean;
};

/**
 * Runs as the card sees them, whoever runs them: their starts and ends, each run's tool calls while it works, what its folder says,
 * the seller's presses on it, and the question a run asks cx.
 */
export interface Runs {
  onStarted(listener: (run: RunStarted) => void): void;
  onEnded(listener: (run: RunEnded) => void): void;
  /** A second piece of work, or a later one, put into a run: every piece in it, first first, by its title where it has one, and its words. */
  onPieces?(listener: (run: string, pieces: readonly { readonly name: string; readonly text: string }[]) => void): void;
  /** Hands on each tool call the run makes from now; a run followed already is left as it is. */
  follow(run: string, dir: string, heard: (event: ToolEvent) => void): void;
  folder(dir: string, boot: string | undefined): Folder;
  /** Each answers whether the run took the press. */
  pause(run: string): Promise<boolean>;
  stop(run: string): Promise<boolean>;
  resume(run: string, message: string): Promise<boolean>;
  /** The run a message in cx's conversation is the question of, if it is one. */
  asking(message: Record<string, unknown>): string | undefined;
}
