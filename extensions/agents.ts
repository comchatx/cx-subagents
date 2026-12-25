import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DefaultPackageManager, getAgentDir, parseFrontmatter, SettingsManager } from "@earendil-works/pi-coding-agent";

/** The key a package's `package.json` lists its helpers' folders under: the name it had with pi-subagents, kept, so no plugin changes. */
export const AGENTS_KEY = "pi-subagents";

/** cx itself: no helper has its name, which the scheduler's cards give every task that names no helper. */
export const CX = "cx";
export const notHelper = `“${CX}” is your own name, and no helper has it.`;

/** A helper as its file defines it. */
export type Agent = {
  readonly name: string;
  readonly description: string;
  readonly file: string;
  /** The words under the head, added to the helper's system prompt. */
  readonly body: string;
  readonly inheritProjectContext: boolean;
  readonly inheritSkills: boolean;
  /** Extensions loaded in this helper alone, by absolute path. */
  readonly only: readonly string[];
  /** The package that brings it, by its npm name; none for the seller's own agent file. */
  readonly plugin?: string;
};

/** The package's own definition, `agents/helper.md`: what a helper cx makes is, whatever its name. It is no helper itself. */
export const base = (name: string): Agent => {
  const agent = agentsIn(fileURLToPath(new URL("../agents", import.meta.url)))[0]!;
  return { ...agent, name, body: agent.body.replace("<name>", name) };
};

/** A helper's plugin that is not on: its npm name, and whether the list still names it switched off rather than removed. */
export type Gone = { readonly name: string; readonly off: boolean };

const OFF = ["extensions", "skills", "prompts", "themes"] as const;
const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const sourceOf = (entry: unknown): string | undefined => {
  const source = typeof entry === "string" ? entry : record(entry)["source"];
  return typeof source === "string" ? source : undefined;
};
/** A list entry is on unless it is the plugins page's off: an object whose four filters are all empty. */
const isOn = (entry: unknown): boolean => typeof entry === "string" || !OFF.every((type) => Array.isArray(record(entry)[type]) && (record(entry)[type] as unknown[]).length === 0);
const npmName = (source: string): string | undefined => (source.startsWith("npm:") ? /^(@?[^@]+(?:\/[^@]+)?)/.exec(source.slice(4).trim())?.[1] : undefined);
const truth = (value: unknown, otherwise: boolean): boolean => (value === true || value === "true" ? true : value === false || value === "false" ? false : otherwise);

/** The helpers one agent file or folder of them defines; a file that is not one is left out. */
function agentsIn(folder: string): Agent[] {
  let names: string[];
  try { names = readdirSync(folder).filter((name) => name.endsWith(".md")).sort(); } catch { return []; }
  return names.flatMap((name) => {
    const file = join(folder, name);
    let parsed: { frontmatter: Record<string, unknown>; body: string };
    try { parsed = parseFrontmatter(readFileSync(file, "utf8")); } catch { return []; }
    const head = parsed.frontmatter;
    const named = typeof head["name"] === "string" ? head["name"].trim() : "";
    if (named === "" || named === CX) return [];
    const only = typeof head["subagentOnlyExtensions"] === "string" ? head["subagentOnlyExtensions"].split(",").map((one) => one.trim()).filter((one) => one !== "")
      : Array.isArray(head["subagentOnlyExtensions"]) ? head["subagentOnlyExtensions"].filter((one): one is string => typeof one === "string") : [];
    return [{
      name: named, file, body: parsed.body.trim(),
      description: typeof head["description"] === "string" ? head["description"] : "",
      inheritProjectContext: truth(head["inheritProjectContext"], true),
      inheritSkills: truth(head["inheritSkills"], true),
      only: only.map((one) => resolve(folder, one)),
    }];
  });
}

/** The helpers' folders a package's manifest lists, by absolute path. */
function foldersOf(packageDir: string): string[] {
  let manifest: Record<string, unknown>;
  try { manifest = record(JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8"))); } catch { return []; }
  const listed = record(manifest[AGENTS_KEY])["agents"];
  return (Array.isArray(listed) ? listed : []).filter((one): one is string => typeof one === "string").map((one) => resolve(packageDir, one));
}

type Listed = { readonly dir: string; readonly name: string | undefined; readonly on: boolean };

/** The packages the seller's lists name whose files are there, user's then project's. */
function listedIn(cwd: string, agentDir: string): Listed[] {
  const settings = SettingsManager.create(cwd, agentDir);
  const manager = new DefaultPackageManager({ cwd, agentDir, settingsManager: settings });
  return ([["user", settings.getGlobalSettings().packages], ["project", settings.getProjectSettings().packages]] as const).flatMap(([scope, entries]) => (Array.isArray(entries) ? entries : []).flatMap((entry) => {
    const source = sourceOf(entry);
    const dir = source === undefined ? undefined : manager.getInstalledPath(source, scope);
    return source === undefined || dir === undefined ? [] : [{ dir, name: npmName(source), on: isOn(entry) }];
  }));
}

/** Whether the seller's lists hold this package, on. */
export function selfListed(cwd: string): boolean {
  const own = fileURLToPath(new URL("..", import.meta.url));
  return listedIn(cwd, getAgentDir()).some((one) => one.on && (one.name === "@comchatx/cx-subagents" || resolve(one.dir) === resolve(own)));
}

/**
 * The helpers this session can start, by name, and the packages that bring one but are not on. A package brings helpers only while the
 * seller's list holds it on, user's then project's, as pi loads a package only then: one removed from the list is not read though its
 * files wait for npm's next run, and one switched off on the plugins page is not read either. Then the user's and the project's own
 * folders of agent files; a later definition of a name wins.
 */
export function discover(cwd: string, agentDir: string = getAgentDir()): { readonly agents: ReadonlyMap<string, Agent>; readonly gone: (name: string) => Gone | undefined } {
  const listed = listedIn(cwd, agentDir);
  const agents = new Map<string, Agent>();
  const on = listed.filter((one) => one.on);
  for (const one of on) for (const agent of foldersOf(one.dir).flatMap(agentsIn)) agents.set(agent.name, { ...agent, plugin: one.name ?? basename(one.dir) });
  for (const agent of [join(agentDir, "agents"), join(cwd, ".pi", "agents")].flatMap(agentsIn)) agents.set(agent.name, agent);
  const gone = (name: string): Gone | undefined => {
    if (agents.has(name)) return undefined;
    const brings = (dir: string): boolean => foldersOf(dir).some((folder) => agentsIn(folder).some((agent) => agent.name === name));
    const off = listed.find((one) => !one.on && !on.some((each) => each.dir === one.dir) && brings(one.dir));
    if (off !== undefined) return { name: off.name ?? dirname(off.dir), off: true };
    // A package npm still holds that the list no longer names: removed, its files left until npm's next run.
    const modules = join(cwd, ".pi", "npm", "node_modules");
    if (!existsSync(modules)) return undefined;
    for (const top of readdirSync(modules).filter((one) => !one.startsWith("."))) {
      for (const pkg of top.startsWith("@") ? readdirSync(join(modules, top)).map((one) => `${top}/${one}`) : [top]) {
        const dir = join(modules, pkg);
        if (!listed.some((one) => resolve(one.dir) === resolve(dir)) && brings(dir)) return { name: pkg, off: false };
      }
    }
    return undefined;
  };
  return { agents, gone };
}
