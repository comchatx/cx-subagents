import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, expect, it } from "vitest";
import { chrome, chromeAt } from "./chrome.js";

const at = chromeAt();

/**
 * The board's bridge before the page's own script: three scheduled tasks A, B and C, due in that order, each run by the general
 * helper; `/cron disable|enable <id>` writes the task off or on a moment later, as the scheduler does, and the board says the files
 * changed. Each command the page calls is kept in `window.called`.
 */
const bridge = `<script>
(() => {
  const heard = new Map(), files = new Map();
  let stamp = 1000;
  const set = (file, facts) => files.set(file, { modified: ++stamp, text: "---\\n" + Object.entries(facts).map(([key, value]) => key + ": " + JSON.stringify(value)).join("\\n") + "\\n---\\n" });
  const DAY = 86_400_000, T0 = Date.now() + DAY;
  const task = (id, enabled) => set("task-" + id + ".md", { kind: "task", type: "schedule", id, name: "Task " + id, schedule: { type: "cron", expr: "30 8 * * 1-5" }, enabled, runner: "helper", ...(enabled ? { next: new Date(T0 + DAY * " ABC".indexOf(id)).toISOString() } : {}), runs: [] });
  set("agent-helper.md", { kind: "agent", agent: "helper", title: "Reviewer", face: 1, since: new Date(T0 - DAY).toISOString() });
  // A helper with a rule has a card, which its scheduled tasks stand on.
  files.set("agent-helper.md", { modified: ++stamp, text: files.get("agent-helper.md").text + "Keep each title under 80 characters.\\n" });
  for (const id of ["A", "B", "C"]) task(id, true);
  window.called = [];
  // A task that comes while the page is open, due before the rest.
  window.arrive = (id) => { task(id, true); for (const one of heard.get("files") ?? []) one(); };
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
      await new Promise((done) => setTimeout(done, 40));
      if (name === "cron") { const [verb, id] = String(args).split(" "); task(id, verb === "enable"); }
      setTimeout(() => { for (const one of heard.get("files") ?? []) one(); }, 15);
      return { ok: true };
    },
  };
})();
</script>`;

let server: Server;
let address = "";
beforeAll(async () => {
  const html = readFileSync(new URL("../page/helpers.html", import.meta.url), "utf8").replace('<body class="kit">', `<body class="kit">${bridge}`);
  server = createServer((_request, response) => { response.writeHead(200, { "content-type": "text/html; charset=utf-8" }); response.end(html); });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const where = server.address();
  address = typeof where === "object" && where !== null ? `http://127.0.0.1:${String(where.port)}/` : "";
});
afterAll(async () => { await new Promise((done) => server.close(done)); });

const switches = `[...document.querySelectorAll('.tk-row [role="switch"], .tk-row .tk-switch')].map((one) => { const box = one.getBoundingClientRect(); return { label: one.getAttribute("aria-label") ?? one.closest(".tk-row").id, on: one.getAttribute("aria-checked"), x: box.x + box.width / 2, y: box.y + box.height / 2 }; })`;
const settle = (ms = 400): Promise<void> => new Promise((done) => setTimeout(done, ms));
/** The `/cron` calls the page made, the sync each brings left out. */
const cron = `window.called.filter((one) => one.startsWith("cron "))`;
/** Until the page has drawn the answer to `n` presses: that many syncs called, and the reads after them done. */
async function answered(browser: { evaluate<T>(expression: string): Promise<T> }, n: number): Promise<void> {
  for (let tries = 0; tries < 50 && await browser.evaluate<number>(`window.called.filter((one) => !one.startsWith("cron ")).length`) < n; tries++) await settle(100);
  await settle(300);
}

for (const width of [384, 288]) {
  it.skipIf(at === undefined)(`puts a task that comes after the rows, so a press at the same point still reaches the task switched there, at ${String(width)} px`, async () => {
    const browser = await chrome(at!, width, 800);
    try {
      await browser.open(address);
      await settle(600);
      const first = await browser.evaluate<{ label: string; on: string; x: number; y: number }[]>(switches);
      await browser.press(first[0]!.x, first[0]!.y);
      await answered(browser, 1);
      await browser.evaluate<boolean>(`(() => { window.arrive("X"); return true; })()`);
      await settle();
      const after = await browser.evaluate<{ label: string; on: string; x: number; y: number }[]>(switches);
      expect([after.length, after.slice(0, 3).map((one) => Math.round(one.y))]).toEqual([4, first.map((one) => Math.round(one.y))]);
      await browser.press(first[0]!.x, first[0]!.y);
      await answered(browser, 2);
      expect(await browser.evaluate<string[]>(cron)).toEqual(["cron disable A", "cron enable A"]);
    } finally { await browser.close(); }
  }, 60_000);

  it.skipIf(at === undefined)(`turns a task off and on again by two presses at one point, no row moving, at ${String(width)} px`, async () => {
    const browser = await chrome(at!, width, 800);
    try {
      await browser.open(address);
      await settle(600);
      const first = await browser.evaluate<{ label: string; on: string; x: number; y: number }[]>(switches);
      expect(first.map((one) => one.on)).toEqual(["true", "true", "true"]);
      await browser.press(first[0]!.x, first[0]!.y);
      await answered(browser, 1);
      const after = await browser.evaluate<{ label: string; on: string; x: number; y: number }[]>(switches);
      // Nothing under the hand moved: each switch stands where it stood, the one pressed now off.
      expect([after.map((one) => one.label), after.map((one) => one.on), after.map((one) => Math.round(one.y))]).toEqual([first.map((one) => one.label), ["false", "true", "true"], first.map((one) => Math.round(one.y))]);
      await browser.press(first[0]!.x, first[0]!.y);
      await answered(browser, 2);
      expect(await browser.evaluate<string[]>(cron)).toEqual(["cron disable A", "cron enable A"]);
    } finally { await browser.close(); }
  }, 60_000);
}

it.skipIf(at === undefined)("turns one task off and on again by Space twice on its switch, the keyboard staying on it as the page draws again", async () => {
  const browser = await chrome(at!, 384, 800);
  try {
    await browser.open(address);
    await settle(600);
    const first = await browser.evaluate<{ label: string }[]>(switches);
    await browser.evaluate<boolean>(`(() => { document.querySelector('.tk-row .tk-switch').focus(); return true; })()`);
    const focused = `document.activeElement?.closest(".tk-row")?.id ?? ""`;
    await browser.key(" ");
    await answered(browser, 1);
    expect([await browser.evaluate<string>(focused), (await browser.evaluate<{ label: string }[]>(switches)).map((one) => one.label)]).toEqual(["schedule-A.md", first.map((one) => one.label)]);
    await browser.key(" ");
    await answered(browser, 2);
    expect([await browser.evaluate<string[]>(cron), await browser.evaluate<string>(focused)]).toEqual([["cron disable A", "cron enable A"], "schedule-A.md"]);
  } finally { await browser.close(); }
}, 60_000);
