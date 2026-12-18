import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const json = (file: string): Record<string, unknown> | undefined => {
  try {
    const value: unknown = JSON.parse(readFileSync(file, "utf8"));
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
  } catch { return undefined; }
};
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
const names = (dir: string): string[] => { try { return readdirSync(dir); } catch { return []; } };
/** An agent file's own name, from its head's `name:` line, else its file name. */
const named = (file: string): string => { try { return /^name:[ \t]*(\S+)[ \t]*$/m.exec(readFileSync(file, "utf8"))?.[1] ?? file.replace(/^.*\/|\.md$/g, ""); } catch { return ""; } };

/**
 * The package a helper came with, where no package that brings it is on the project's list or switched on. pi-subagents finds a helper
 * in every package under the project's `.pi/npm/node_modules`, listed or not, and a removed package's files stay there until npm's next
 * run. None where a package on the list brings the helper, or no package there does.
 */
export function removedWith(cwd: string, agent: string): string | undefined {
  const config = join(cwd, ".pi");
  const packages = json(join(config, "settings.json"))?.["packages"];
  const on = new Set((Array.isArray(packages) ? packages : []).flatMap((entry) => loaded(entry) ?? []));
  const modules = join(config, "npm", "node_modules");
  const roots = names(modules).flatMap((name) => (name.startsWith("@") ? names(join(modules, name)).map((one) => `${name}/${one}`) : name.startsWith(".") ? [] : [name]));
  const bringing = roots.filter((name) => {
    const pkg = json(join(modules, name, "package.json"));
    const dirs = [pkg?.["pi-subagents"], (pkg?.["pi"] as Record<string, unknown> | undefined)?.["subagents"]].flatMap((one) => (one as { agents?: unknown } | undefined)?.agents ?? []);
    return dirs.some((dir) => typeof dir === "string" && names(join(modules, name, dir)).some((file) => file.endsWith(".md") && named(join(modules, name, dir, file)) === agent));
  });
  return bringing.length > 0 && !bringing.some((name) => on.has(name)) ? bringing[0] : undefined;
}
