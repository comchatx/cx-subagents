import { readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { resolveSubagentLaunchContract } from "pi-subagents/preflight";

const npmName = (source: string): string | undefined => (source.startsWith("npm:") ? /^(@?[^@]+(?:\/[^@]+)?)/.exec(source.slice(4).trim())?.[1] : undefined);
const OFF = ["extensions", "skills", "prompts", "themes"] as const;
/** A list entry pi loads something of: a plain string, or an object whose filters are not all empty, as a switched-off entry's are. */
const loaded = (entry: unknown): string | undefined => {
  if (typeof entry === "string") return npmName(entry);
  if (typeof entry !== "object" || entry === null) return undefined;
  const one = entry as Record<string, unknown>;
  if (typeof one["source"] !== "string") return undefined;
  return OFF.every((type) => Array.isArray(one[type]) && (one[type] as unknown[]).length === 0) ? undefined : npmName(one["source"]);
};
/** The npm packages the project's list holds on. */
const onList = (config: string): ReadonlySet<string> => {
  let packages: unknown;
  try { packages = (JSON.parse(readFileSync(join(config, "settings.json"), "utf8")) as { packages?: unknown } | null)?.packages; } catch { packages = undefined; }
  return new Set((Array.isArray(packages) ? packages : []).flatMap((entry) => loaded(entry) ?? []));
};

/**
 * The package the helper a job names would start from, where that package lies in the project's npm folder and is not on the project's
 * list: removed, whose files stay until npm's next run, or switched off. pi-subagents finds helpers in every package there, listed or not;
 * which definition it would start, and its file, is its own answer (`pi-subagents/preflight`). None where it would start a helper from anywhere else.
 */
export async function removedWith(cwd: string, agent: string): Promise<string | undefined> {
  const found = await resolveSubagentLaunchContract({ agent, cwd }).catch(() => undefined);
  const chosen = found?.ok === true ? found.contract.agent : undefined;
  const config = join(cwd, ".pi");
  const modules = join(config, "npm", "node_modules");
  if (chosen?.source !== "package" || !chosen.filePath.startsWith(modules + sep)) return undefined;
  // The package is the folder npm installed it under, as the list names it: preflight gives no package name for one found there.
  const [first, second] = relative(modules, chosen.filePath).split(sep);
  const name = first!.startsWith("@") ? `${first}/${second}` : first!;
  return onList(config).has(name) ? undefined : name;
}
