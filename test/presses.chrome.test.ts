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
 * then writes the copy off or on, `/cron delete` takes it away, and the board says the files changed. How the board answers is scripted
 * apart from the copy, by the address: `refuse`, the first `/cron` refused and not done; `late`, the first `/cron` done and answered
 * refused. `window.drop()` deletes task A from another place: its copy goes and the board says so.
 */
const bridge = (script: { readonly refuse: boolean; readonly late: boolean }) => `<script>
(() => {
  const heard = new Map(), files = new Map();
  let stamp = 1000, first = true;
  const script = ${JSON.stringify(script)};
  const set = (file, facts, more = "") => files.set(file, { modified: ++stamp, text: "---\\n" + Object.entries(facts).map(([key, value]) => key + ": " + JSON.stringify(value)).join("\\n") + "\\n---\\n" + more });
  const DAY = 86_400_000, T0 = Date.now() + DAY;
  const task = (enabled) => set("task-A.md", { kind: "task", type: "schedule", id: "A", name: "Task A", schedule: { type: "cron", expr: "30 8 * * 1-5" }, enabled, runner: "helper", ...(enabled ? { next: new Date(T0).toISOString() } : {}), runs: [] });
  set("agent-helper.md", { kind: "agent", agent: "helper", title: "Reviewer", face: 1, since: new Date(T0 - DAY).toISOString() }, "Keep each title under 80 characters.\\n");
  task(true);
  const told = () => setTimeout(() => { for (const one of heard.get("files") ?? []) one(); }, 15);
  window.drop = () => { files.delete("task-A.md"); told(); };
  window.called = [];
  window.out = 0;
  window.cxBoard = {
    context: { locale: "en" },
    on: (name, listener) => heard.set(name, [...(heard.get(name) ?? []), listener]),
    list: async () => [...files].map(([file, one]) => ({ file, modified: one.modified, size: one.text.length })),
    read: async (file) => files.get(file).text,
    write: async (file, text) => { files.set(file, { modified: ++stamp, text }); return { file, modified: stamp, size: text.length }; },
    // As the platform's page proxy does: a command made with no live press is refused there, "no_press", and never reaches the app.
    command: async (name, args) => {
      if (navigator.userActivation?.isActive !== true) { (window.refused ??= []).push(name + " " + args); throw new Error("no_press"); }
      window.called.push(name + " " + args);
      window.out++;
      try { await new Promise((done) => setTimeout(done, ${String(HOLD)})); } finally { window.out--; }
      const firstCron = name === "cron" && first;
      if (name === "cron") first = false;
      if (firstCron && script.refuse) throw new Error("command_error");
      if (name === "cron" && files.has("task-A.md")) {
        const [verb] = String(args).split(" ");
        if (verb === "enable" || verb === "disable") task(verb === "enable");
        if (verb === "delete") files.delete("task-A.md");
      }
      told();
      if (firstCron && script.late) throw new Error("command_error");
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
    const asked = new URL(request.url ?? "/", "http://presses.invalid").searchParams;
    const script = { refuse: asked.has("refuse"), late: asked.has("late") };
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html.replace('<body class="kit">', `<body class="kit">${bridge(script)}${theme}`));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const where = server.address();
  address = typeof where === "object" && where !== null ? `http://127.0.0.1:${String(where.port)}/` : "";
});
afterAll(async () => { await new Promise((done) => server.close(done)); });

type Browser = Awaited<ReturnType<typeof chrome>>;
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
const SWITCH = `document.querySelector('[id="schedule-A.md"] [data-act="tk-switch"]')`;
const PLAY = `document.querySelector('[id="schedule-A.md"] [data-act="tk-run"]') !== null`;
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
    const playOut = await browser.evaluate<boolean>(PLAY);
    await quiet(browser);
    return { playOut, ...await browser.evaluate<{ on: string | null; cron: string[]; play: boolean; synced: number }>(`({ on: ${SWITCH}?.getAttribute("aria-checked") ?? null,
      cron: window.called.filter((one) => one.startsWith("cron ")), play: ${PLAY}, synced: window.called.filter((one) => one.startsWith("cx-schedule ")).length })`) };
  } finally { await browser.close(); }
}
const LONG = 150_000;

for (const width of [384, 288]) {
  it.skipIf(at === undefined)(`draws no ▶ on a helper's card while its switch pressed off and on is out, and ▶ once the on is answered, at ${String(width)} px`, async () => {
    expect(await walk("", ["switch", "switch"], width)).toEqual({ playOut: false, on: "true", cron: ["cron disable A", "cron enable A"], play: true, synced: 0 });
  }, LONG);
}

it.skipIf(at === undefined)("turns a helper's task on again when its switch on the card is pressed off and on before the first answer comes", async () => {
  expect(await walk("", ["switch", "switch"])).toEqual({ playOut: false, on: "true", cron: ["cron disable A", "cron enable A"], play: true, synced: 0 });
}, LONG);

it.skipIf(at === undefined)("sends each of off, on and off on the card at its own press before the first answer comes, the task ending off", async () => {
  expect(await walk("", ["switch", "switch", "switch"])).toEqual({ playOut: false, on: "false", cron: ["cron disable A", "cron enable A", "cron disable A"], play: false, synced: 0 });
}, LONG);

it.skipIf(at === undefined)("sends the presses made on the card after a press the board refuses, each at its own press, the task ending as the last asked", async () => {
  expect(await walk("refuse", ["switch", "switch", "switch"])).toEqual({ playOut: false, on: "false", cron: ["cron disable A", "cron enable A", "cron disable A"], play: false, synced: 0 });
}, LONG);

/** Task A's switch on the card pressed off, then on four seconds later while the off is out; `meanwhile` runs between. */
async function offThenOn(query: string, meanwhile = "") {
  const browser = await chrome(at!, 384, 900);
  try {
    await browser.open(`${address}?${query}`);
    await pause(800);
    await presses(browser, ["switch"]);
    await pause(4000);
    await presses(browser, ["switch"]);
    if (meanwhile !== "") await browser.evaluate(meanwhile);
    await quiet(browser);
    return await browser.evaluate<{ on: string | null; next: boolean; cron: string[]; synced: number }>(`({ on: ${SWITCH}?.getAttribute("aria-checked") ?? null,
      next: document.querySelector('[id="schedule-A.md"] .tk-fact[data-step="todo"]') !== null, cron: window.called.filter((one) => one.startsWith("cron ")),
      synced: window.called.filter((one) => one.startsWith("cx-schedule ")).length })`);
  } finally { await browser.close(); }
}

it.skipIf(at === undefined)("turns a helper's task off and on again on the card, the on pressed four seconds after the off, with no sync sent", async () => {
  expect(await offThenOn("")).toEqual({ on: "true", next: true, cron: ["cron disable A", "cron enable A"], synced: 0 });
}, LONG);

it.skipIf(at === undefined)("sends the on pressed on the card while the off is out where the off is answered refused after it was done", async () => {
  expect(await offThenOn("late")).toEqual({ on: "true", next: true, cron: ["cron disable A", "cron enable A"], synced: 0 });
}, LONG);

it.skipIf(at === undefined)("sends the on pressed on the card while the off is out where the off is refused and the task stayed on, the task ending on", async () => {
  expect(await offThenOn("refuse")).toEqual({ on: "true", next: true, cron: ["cron disable A", "cron enable A"], synced: 0 });
}, LONG);

it.skipIf(at === undefined)("leaves no row on the card where the task is deleted from another place after the on pressed while the off is out", async () => {
  expect(await offThenOn("", "window.drop()")).toEqual({ on: null, next: false, cron: ["cron disable A", "cron enable A"], synced: 0 });
}, LONG);
