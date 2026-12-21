/**
 * What another package sends on the session's bus to have a named helper do a job, as cx-schedule does for a task whose first line
 * names one: `key` is the task's id, and `name`, where given, the task's own name, the job's title in its helper's list. The bus calls each listener before `emit` returns, so the request comes back with `taken` set where
 * this package is installed, and the sender, finding it unset, gives the work to cx itself.
 */
export const RUN = "cx-subagents:run:v1";
export type RunRequest = { readonly version: 1; readonly agent: string; readonly task: string; readonly key?: string; readonly name?: string; taken?: boolean };

/**
 * How a job another package asked for stands, sent on the session's bus under its key: `waiting` in its helper's line since `at`;
 * `running` since its run's start; its run's end at `at`, with `started`; or `not-started`, dropped at `at`.
 */
export const RUN_STATE = "cx-subagents:run:v1:state";
export type EndState = "done" | "failed" | "stopped" | "paused" | "timeout";
export type RunState = { readonly version: 1; readonly key: string; readonly agent: string; readonly state: "waiting" | "running" | "not-started" | EndState; readonly at: number; readonly started?: number };

/**
 * cx-schedule's word that a task is due, `{ version: 1, key, name?, prompt }`, its contract and its names. A prompt whose first line is
 * `helper: <agent>` is taken here: the request comes back with `taken: { by }`, and the rest of the prompt is the helper's job. Any other
 * is left as it came, and cx-schedule gives it to cx. The states of a job taken from either event are said on both channels, `RUN_STATE`
 * and cx-schedule's `DUE_STATE`, with `by` the helper that runs it.
 */
export const DUE = "cx-schedule:due:v1";
export const DUE_STATE = "cx-schedule:run:v1:state";
export type DueRequest = { readonly version: 1; readonly key: string; readonly name?: string; readonly prompt: string; taken?: { readonly by: string } };
const NAMED = /^helper:[ \t]*([A-Za-z0-9][A-Za-z0-9._-]*)[ \t]*\r?\n([\s\S]*\S[\s\S]*)$/;
/** The helper a prompt names on its first line and the task after it; none where it names none. */
export function namedHelper(prompt: unknown): { readonly agent: string; readonly task: string } | undefined {
  const named = typeof prompt === "string" ? NAMED.exec(prompt) : null;
  return named === null ? undefined : { agent: named[1]!, task: named[2]!.replace(/^\s+/, "") };
}

/**
 * The package's own agent, `agents/helper.md`: cx's general helper. Like every other agent, a plugin's named helper such as `buy-box`,
 * it is one helper and takes one job at a time.
 */
export const GENERAL = "helper";

/**
 * The words cx is told with when a job another package asked for was not started: the task, its helper and the reason by its first line; then that the same refusal comes at each due time.
 */
export const notStarted = (job: { readonly key: string; readonly agent: string; readonly name?: string }, reason: string, off?: string): string => {
  const first = reason.trim().split("\n")[0]!.trim();
  const task = job.name === undefined ? `with id ${job.key}` : `“${job.name}” (id ${job.key})`;
  return `The scheduled task ${task} named the helper ${job.agent}, which was not started: ${/[.?!]$/.test(first) ? first : `${first}.`} ` +
    (off === undefined ? `The task meets the same refusal at each due time until it is paused or changed, or the plugin that brings ${job.agent} is installed or switched back on.`
      : `The task waits, meeting the same refusal at each due time, until it is paused or changed or the seller switches ${off} back on.`);
};
