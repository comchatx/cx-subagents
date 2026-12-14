import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { chrome, chromeAt } from "./chrome.js";

const at = chromeAt();
/** How long the board holds each command's answer, as a real computer did on a walk: over ten seconds. */
const HOLD = 10_000;

/**
 * The board's bridge before the page's own script: a helper with a rule, so it has a card, and one scheduled task A it runs, on, whose
 * copy stands on the card. Each command is kept in `window.called` as it is asked and answered `HOLD` ms later; `/cron disable|enable`
 * then writes the copy off or on and the board says the files changed. Where the address says `refuse`, the first `/cron` is refused.
 */
const bridge = (refuse: boolean) => `<script>
(() => {
  const heard = new Map(), files = new Map();
  let stamp = 1000, refusing = ${String(refuse)};
  const set = (file, facts, more = "") => files.set(file, { modified: ++stamp, text: "---\\n" + Object.entries(facts).map(([key, value]) => key + ": " + JSON.stringify(value)).join("\\n") + "\\n---\\n" + more });
  const DAY = 86_400_000, T0 = Date.now() + DAY;
  const task = (enabled) => set("task-A.md", { kind: "task", type: "schedule", id: "A", name: "Task A", schedule: { type: "cron", expr: "30 8 * * 1-5" }, enabled, runner: "helper", ...(enabled ? { next: new Date(T0).toISOString() } : {}), runs: [] });
  set("agent-helper.md", { kind: "agent", agent: "helper", title: "Reviewer", face: 1, since: new Date(T0 - DAY).toISOString() }, "Keep each title under 80 characters.\\n");
  task(true);
  window.called = [];
  window.out = 0;
  window.cxBoard = {
    context: { locale: "en" },
    on: (name, listener) => heard.set(name, [...(heard.get(name) ?? []), listener]),
    list: async () => [...files].map(([file, one]) => ({ file, modified: one.modified, size: one.text.length })),
    read: async (file) => files.get(file).text,
    write: async (file, text) => { files.set(file, { modified: ++stamp, text }); return { file, modified: stamp, size: text.length }; },
    command: async (name, args) => {
      window.called.push(name + " " + args);
      window.out++;
      try { await new Promise((done) => setTimeout(done, ${String(HOLD)})); } finally { window.out--; }
      if (name === "cron" && refusing) { refusing = false; throw new Error("command_error"); }
      if (name === "cron") { const [verb] = String(args).split(" "); if (verb === "enable" || verb === "disable") task(verb === "enable"); }
      setTimeout(() => { for (const one of heard.get("files") ?? []) one(); }, 15);
      return { ok: true };
    },
  };
})();
</script>`;

let server: Server;
let address = "";
/**
 * The theme's values, which the board hands every page: ▶ and × take their size from them (`--space-7`), and without them a press at ▶
 * lands on the switch. `theme.json` is cx-schedule's `test/rig/theme.json` (main 9e62ea72d307), the platform's `theme.css` as read there.
 */
const THEME = JSON.parse(readFileSync(join(import.meta.dirname, "theme.json"), "utf8")) as Record<"light", Record<string, string>>;
const theme = `<style>:root { ${Object.entries(THEME.light).map(([name, value]) => `${name}: ${value};`).join(" ")} }</style>`;
beforeAll(async () => {
  const html = readFileSync(new URL("../page/helpers.html", import.meta.url), "utf8");
  server = createServer((request, response) => {
    const refuse = new URL(request.url ?? "/", "http://presses.invalid").searchParams.has("refuse");
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html.replace('<body class="kit">', `<body class="kit">${bridge(refuse)}${theme}`));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const where = server.address();
  address = typeof where === "object" && where !== null ? `http://127.0.0.1:${String(where.port)}/` : "";
});
afterAll(async () => { await new Promise((done) => server.close(done)); });

type Browser = Awaited<ReturnType<typeof chrome>>;
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
const SWITCH = `document.querySelector('[id="schedule-A.md"] [data-act="tk-switch"]')`;
/**
 * Task A's keys on the helper's card pressed by the pointer, as the browser's own input, in order: `switch` at the point the switch was
 * first found, so a second press lands where the first did; `run` at ▶ as it stands then.
 */
async function presses(browser: Browser, acts: readonly ("switch" | "run")[]): Promise<void> {
  const find = (act: string) => browser.evaluate<{ x: number; y: number } | null>(`(() => { const box = document.querySelector('[id="schedule-A.md"] [data-act="tk-${act}"]')?.getBoundingClientRect(); return box === undefined ? null : { x: box.left + box.width / 2, y: box.top + box.height / 2 }; })()`);
  let toggle: { x: number; y: number } | null = null;
  for (const act of acts) {
    const point = act === "switch" ? (toggle ??= await find("switch")) : await find(act);
    if (point === null) throw new Error(`no ${act} on the card`);
    await browser.press(point.x, point.y);
    await pause(300);
  }
}
/** Until no command has been out for two seconds: a press waiting behind the last answer is sent within that. */
async function quiet(browser: Browser): Promise<void> {
  for (let still = 0; still < 4; ) {
    await pause(500);
    still = await browser.evaluate<number>("window.out") === 0 ? still + 1 : 0;
  }
}
async function walk(query: string, acts: readonly ("switch" | "run")[], width = 384) {
  const browser = await chrome(at!, width, 900);
  try {
    await browser.open(`${address}?${query}`);
    await pause(800);
    await presses(browser, acts);
    await quiet(browser);
    return await browser.evaluate<{ on: string | null; cron: string[] }>(`({ on: ${SWITCH}?.getAttribute("aria-checked") ?? null, cron: window.called.filter((one) => one.startsWith("cron ")) })`);
  } finally { await browser.close(); }
}
const LONG = 150_000;

for (const width of [384, 288]) {
  it.skipIf(at === undefined)(`sends off, on and run in the order pressed on a helper's card, the task ending on and run, where ▶ is pressed after its switch is pressed off and on before the first answer comes, at ${String(width)} px`, async () => {
    expect(await walk("", ["switch", "switch", "run"], width)).toEqual({ on: "true", cron: ["cron disable A", "cron enable A", "cron run A"] });
  }, LONG);
}

it.skipIf(at === undefined)("turns a helper's task on again when its switch on the card is pressed off and on before the first answer comes", async () => {
  expect(await walk("", ["switch", "switch"])).toEqual({ on: "true", cron: ["cron disable A", "cron enable A"] });
}, LONG);

it.skipIf(at === undefined)("sends nothing more where a helper's task is switched off, on and off on the card before the first answer comes", async () => {
  expect(await walk("", ["switch", "switch", "switch"])).toEqual({ on: "false", cron: ["cron disable A"] });
}, LONG);

it.skipIf(at === undefined)("drops what was pressed on the card behind a press the board refuses, the row drawn as its task stands", async () => {
  expect(await walk("refuse", ["switch", "switch", "switch"])).toEqual({ on: "true", cron: ["cron disable A"] });
}, LONG);
