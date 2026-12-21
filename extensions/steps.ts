// A helper's own list of steps: rpiv-todo's `todo` tool, which `agents/helper.md` loads in a helper alone, so cx has no such tool.
// It is loaded through this file so node finds rpiv-todo wherever npm put it beside this package.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import rpivTodo from "@juicesharp/rpiv-todo";

export const TODO = "todo";

/**
 * A seller who installed rpiv-todo has it in every pi, a helper's too, and pi refuses to start a helper whose extensions register one tool
 * twice. So this copy registers nothing at load: once the session starts, it adds its `todo` only where no other extension gave one, and
 * otherwise stays out, its handlers too, leaving the seller's copy to keep the steps. Its `/todos` command and shortcut are left out: a
 * helper has no one at a keyboard.
 */
export function stepsOnce(pi: ExtensionAPI, todo: (pi: ExtensionAPI) => void = rpivTodo): void {
  const tools: Parameters<ExtensionAPI["registerTool"]>[0][] = [];
  let live = false;
  pi.on("session_start", () => {
    live = !pi.getAllTools().some((tool) => tool.name === TODO);
    if (live) for (const tool of tools.splice(0)) pi.registerTool(tool);
  });
  const held = new Proxy(pi, {
    get(target, key, receiver) {
      if (key === "registerTool") return (tool: Parameters<ExtensionAPI["registerTool"]>[0]) => { tools.push(tool); };
      if (key === "registerCommand" || key === "registerShortcut") return () => undefined;
      if (key === "on") {
        return (event: string, handler: (...args: unknown[]) => unknown) =>
          (target.on as (event: string, handler: (...args: unknown[]) => unknown) => void)(event, (...args) => (live ? handler(...args) : undefined));
      }
      return Reflect.get(target, key, receiver) as unknown;
    },
  });
  todo(held);
}

export default function (pi: ExtensionAPI): void {
  stepsOnce(pi);
}
