import { readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { resolveSubagentLaunchContract } from "pi-subagents/preflight";

const npmName = (source: string): string | undefined => (source.startsWith("npm:") ? /^(@?[^@]+(?:\/[^@]+)?)/.exec(source.slice(4).trim())?.[1] : undefined);
const OFF = ["extensions", "skills", "prompts", "themes"] as const;
/** A list entry's npm package and whether it is on: a plain string is, an object whose filters are all empty, the plugins page's off, is not. */
const listed = (entry: unknown): { readonly name: string; readonly on: boolean } | undefined => {
  const source = typeof entry === "string" ? entry : typeof entry === "object" && entry !== null ? (entry as Record<string, unknown>)["source"] : undefined;
  const name = typeof source === "string" ? npmName(source) : undefined;
  if (name === undefined) return undefined;
  const one = typeof entry === "object" ? entry as Record<string, unknown> : {};
  return { name, on: typeof entry === "string" || !OFF.every((type) => Array.isArray(one[type]) && (one[type] as unknown[]).length === 0) };
};
/** The npm packages the project's list names, each on or switched off. */
const onList = (config: string): ReadonlyMap<string, boolean> => {
  let packages: unknown;
  try { packages = (JSON.parse(readFileSync(join(config, "settings.json"), "utf8")) as { packages?: unknown } | null)?.packages; } catch { packages = undefined; }
  const found = new Map<string, boolean>();
  for (const one of (Array.isArray(packages) ? packages : []).flatMap((entry) => listed(entry) ?? [])) found.set(one.name, found.get(one.name) === true || one.on);
  return found;
};
/** A helper's plugin that is not on: its npm name, and whether the list still names it switched off rather than removed. */
export type Gone = { readonly name: string; readonly off: boolean };

/**
 * The package the helper a job names would start from, where that package lies in the project's npm folder and is not on the project's
 * list: removed, whose files stay until npm's next run, or switched off. pi-subagents finds helpers in every package there, listed or not;
 * which definition it would start, and its file, is its own answer (`pi-subagents/preflight`). None where it would start a helper from anywhere else.
 */
export async function removedWith(cwd: string, agent: string): Promise<Gone | undefined> {
  const found = await resolveSubagentLaunchContract({ agent, cwd }).catch(() => undefined);
  const chosen = found?.ok === true ? found.contract.agent : undefined;
  const config = join(cwd, ".pi");
  const modules = join(config, "npm", "node_modules");
  if (chosen?.source !== "package" || !chosen.filePath.startsWith(modules + sep)) return undefined;
  // The package is the folder npm installed it under, as the list names it: preflight gives no package name for one found there.
  const [first, second] = relative(modules, chosen.filePath).split(sep);
  const name = first!.startsWith("@") ? `${first}/${second}` : first!;
  const on = onList(config).get(name);
  return on === true ? undefined : { name, off: on === false };
}
