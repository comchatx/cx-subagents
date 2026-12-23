/**
 * What another package sends on the session's bus to have a named helper do a job, as cx-schedule does for a task whose first line
 * names one: `key` is the task's id, and `name`, where given, the task's own name, the job's title in its helper's list. The bus calls each listener before `emit` returns, so the request comes back with `taken` set where
 * this package is installed, and the sender, finding it unset, gives the work to cx itself.
 */
export const RUN = "cx-subagents:run:v1";
export type RunRequest = { readonly version: 1; readonly agent: string; readonly task: string; readonly key?: string; readonly name?: string; taken?: boolean };

/**
 * How a job another package asked for stands, sent on the session's bus under its key: `running` since its run's start, or since it went into a run at
 * work; its run's end at `at`, with `started`; or `not-started`, dropped at `at`.
 */
export const RUN_STATE = "cx-subagents:run:v1:state";
export type EndState = "done" | "failed" | "stopped" | "paused" | "timeout";
export type RunState = { readonly version: 1; readonly key: string; readonly agent: string; readonly state: "running" | "not-started" | EndState; readonly at: number; readonly started?: number };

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

/** The name of the general helper there was before 0.22.0, a helper as any other where it still is; a card that names no helper is its. */
export const GENERAL = "helper";

/**
 * The words cx is told with when a job another package asked for was not started: the task, its helper and the reason by its first line; then that the same refusal comes at each due time.
 * Where the plugin that brought the helper was removed (`gone`, not switched off), what is so and no way out of it: the seller removed it.
 */
export const notStarted = (job: { readonly key: string; readonly agent: string; readonly name?: string }, reason: string, gone?: { readonly name: string; readonly off: boolean }): string => {
  const first = reason.trim().split("\n")[0]!.trim();
  const task = job.name === undefined ? `with id ${job.key}` : `“${job.name}” (id ${job.key})`;
  if (gone?.off === false) return `The scheduled task ${task} did not run: the plugin that brought its helper ${job.agent}, ${gone.name}, is not installed any more. Whether it comes back is the seller's to say; until then the task only wakes you for nothing.`;
  return `The scheduled task ${task} named the helper ${job.agent}, which was not started: ${/[.?!]$/.test(first) ? first : `${first}.`} ` +
    (gone === undefined ? `The task meets the same refusal at each due time until it is paused or changed, or the plugin that brings ${job.agent} is installed or switched back on.`
      : `The task waits, meeting the same refusal at each due time, until it is paused or changed or the seller switches ${gone.name} back on.`);
};
