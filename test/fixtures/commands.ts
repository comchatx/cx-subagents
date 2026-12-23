import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { spawn } from "node:child_process";
import { Type } from "typebox";

/** What pi-background does for the helper's runner to see: `bg_run` starts a command, its count is on the process, its end wakes pi, and a session's end kills it. */
export default function (pi: ExtensionAPI): void {
  const running = new Set<ReturnType<typeof spawn>>();
  (globalThis as Record<symbol, unknown>)[Symbol.for("pi-background.running")] = () => running.size;
  pi.registerTool({
    name: "bg_run", label: "bg_run", description: "Runs a command in the background.", parameters: Type.Object({ command: Type.String() }),
    async execute(_id, params) {
      const child = spawn("sh", ["-c", params.command], { detached: true, stdio: "ignore" });
      running.add(child);
      child.on("exit", (code) => { if (running.delete(child)) pi.sendMessage({ customType: "background-job", content: `COMMAND-ENDED ${code}`, display: true }, { triggerTurn: true, deliverAs: "steer" }); });
      return { content: [{ type: "text", text: "Started." }], details: undefined };
    },
  });
  pi.on("session_shutdown", () => { for (const child of running) try { process.kill(-child.pid!, "SIGKILL"); } catch { /* gone */ } running.clear(); });
}
