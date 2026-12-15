import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { chrome, chromeAt } from "./chrome.js";

/*
 * cx-schedule's `test/production.chrome.test.ts`, on the 帮手 page: the board as production stands between the page and the computer: the tab's files, its list, each card's read and each command are
 * the computer's, asked over the network, each taking what the computer takes; the board says the files changed when it sees them change.
 * The files live on this server, so the board's ↻, which draws the page anew, finds them as they stand. The times are a walk's on a shared
 * computer of 1 core: two `/cron` commands answered 12.5 s and 16.6 s after their presses, in the same instant, the enable's first.
 */

const at = chromeAt();
const LONG = 240_000;

type File = { modified: number; text: string };
type Held = { name: string; args: string; answer: (status: number, body: unknown) => void };
/** The computer as the page meets it through the board. */
const box = {
  files: new Map<string, File>(),
  stamp: 1000,
  /** Each command as it reached the computer. */
  called: [] as string[],
  /** Each command not yet answered, in the order asked. */
  held: [] as Held[],
  /** The board's word that the files changed: a count the page's bridge watches. */
  told: 0,
  /** How long a list and a card's read take, and whether a list fails (503, as `board_unreadable`). */
  listMs: 0,
  readMs: 0,
  listFails: false,
  /** How many of the next lists fail, and how many of the next reads of each file. */
  listFailsNext: 0,
  readFails: new Map<string, number>(),
  /** Each list asked, with when it was asked and how it ended. */
  lists: [] as { at: number; ended?: number; ok?: boolean }[],
};
const T0 = Date.now() + 86_400_000;
const card = (file: string, facts: Record<string, unknown>, more = ""): void => {
  box.files.set(file, { modified: ++box.stamp, text: `---\n${Object.entries(facts).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join("\n")}\n---\n${more}` });
};
/** Task A's copy on its helper's card, as cx-subagents copies the 后台任务 card. */
function task(enabled: boolean, id = "A"): void {
  card(`task-${id}.md`, { kind: "task", type: "schedule", id, name: `Task ${id}`, schedule: { type: "cron", expr: "0 9 * * *" }, enabled, runner: "helper", ...(enabled ? { next: new Date(T0).toISOString() } : {}), runs: [] });
}
/** The scheduler saves what the commands asked, and the board, watching the tab, says the files changed. */
function save(enabled: boolean): void { task(enabled); box.told++; }
/** The held commands answered `handled`, in the order named, `gap` ms apart. */
async function answer(order: readonly string[], gap: number): Promise<void> {
  for (const [n, words] of order.entries()) {
    const at = box.held.findIndex((one) => `${one.name} ${one.args}` === words);
    if (at < 0) throw new Error(`no command held: ${words}`);
    const [one] = box.held.splice(at, 1);
    one!.answer(200, { handled: true });
    if (n < order.length - 1) await pause(gap);
  }
}
beforeEach(() => {
  box.files.clear(); box.called = []; box.held = []; box.told = 0; box.listMs = 0; box.readMs = 0; box.listFails = false; box.lists = []; box.listFailsNext = 0; box.readFails.clear();
  card("agent-helper.md", { kind: "agent", agent: "helper", title: "Reviewer", face: 1, since: new Date(T0 - 86_400_000).toISOString() }, "Keep each title under 80 characters.\n");
  task(true);
});

/** The board's bridge before the page's own script, every ask carried to the computer over the network. */
const bridge = `<script>
(() => {
  const heard = new Map();
  const asked = async (path, init) => {
    const answer = await fetch(path, { cache: "no-store", ...init });
    if (!answer.ok) { const body = await answer.json().catch(() => ({})); throw new Error(body.error ?? "unreadable"); }
    return answer;
  };
  let seen;
  setInterval(async () => {
    const now = await fetch("/box/told", { cache: "no-store" }).then((one) => one.json()).catch(() => undefined);
    if (now === undefined) return;
    if (seen !== undefined && now.told !== seen) for (const one of heard.get("files") ?? []) one();
    seen = now.told;
  }, 200);
  window.cxBoard = {
    context: { locale: "en" },
    on: (name, listener) => heard.set(name, [...(heard.get(name) ?? []), listener]),
    list: () => asked("/box/list").then((one) => one.json()),
    read: (file) => asked("/box/read?file=" + encodeURIComponent(file)).then((one) => one.text()),
    write: async () => { throw new Error("not this page's"); },
    // As the platform's page proxy does: a command made with no live press is refused there, "no_press", and never reaches the app.
    command: async (name, args) => {
      if (navigator.userActivation?.isActive !== true) throw new Error("no_press");
      return asked("/box/command", { method: "POST", body: JSON.stringify({ name, args }) }).then((one) => one.json());
    },
  };
})();
</script>`;

let server: Server;
let address = "";
const THEME = JSON.parse(readFileSync(join(import.meta.dirname, "theme.json"), "utf8")) as Record<"light", Record<string, string>>;
const kit = `<style>:root { ${Object.entries(THEME.light).map(([name, value]) => `${name}: ${value};`).join(" ")} }</style>`;
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
const json = (response: ServerResponse, status: number, body: unknown) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
async function served(request: IncomingMessage, response: ServerResponse, html: string): Promise<void> {
  const url = new URL(request.url ?? "/", "http://production.invalid");
  if (url.pathname === "/") { response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html.replace('<body class="kit">', `<body class="kit">${bridge}${kit}`)); return; }
  if (url.pathname === "/box/told") { json(response, 200, { told: box.told }); return; }
  if (url.pathname === "/box/list") {
    const one: { at: number; ended?: number; ok?: boolean } = { at: Date.now() };
    box.lists.push(one);
    await pause(box.listMs);
    const fails = box.listFails || box.listFailsNext > 0;
    if (box.listFailsNext > 0) box.listFailsNext--;
    one.ended = Date.now(); one.ok = !fails;
    if (fails) { json(response, 503, { error: "board_unreadable" }); return; }
    json(response, 200, [...box.files].map(([file, held]) => ({ file, modified: held.modified, size: held.text.length })));
    return;
  }
  if (url.pathname === "/box/read") {
    await pause(box.readMs);
    const file = url.searchParams.get("file") ?? "";
    const failing = box.readFails.get(file) ?? 0;
    if (failing > 0) { box.readFails.set(file, failing - 1); json(response, 503, { error: "board_unreadable" }); return; }
    const held = box.files.get(file);
    if (held === undefined) { json(response, 404, { error: "no_file" }); return; }
    response.writeHead(200, { "content-type": "text/plain; charset=utf-8" }).end(held.text);
    return;
  }
  if (url.pathname === "/box/command" && request.method === "POST") {
    let body = "";
    for await (const chunk of request) body += String(chunk);
    const { name, args } = JSON.parse(body) as { name: string; args: string };
    box.called.push(`${name} ${args}`);
    box.held.push({ name, args, answer: (status, value) => json(response, status, value) });
    return;
  }
  json(response, 404, { error: "no_route" });
}
beforeAll(async () => {
  const html = readFileSync(new URL("../page/helpers.html", import.meta.url), "utf8");
  server = createServer((request, response) => { void served(request, response, html); });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const where = server.address();
  address = typeof where === "object" && where !== null ? `http://127.0.0.1:${String(where.port)}/` : "";
});
afterAll(async () => { server.closeAllConnections(); await new Promise((done) => server.close(done)); });

type Browser = Awaited<ReturnType<typeof chrome>>;
const key = (browser: Browser, act: string) => browser.evaluate<{ x: number; y: number } | null>(`(() => {
  const one = document.querySelector('[id="schedule-A.md"] [data-act="tk-${act}"]'), box = one?.getBoundingClientRect();
  return box === undefined ? null : { x: box.left + box.width / 2, y: box.top + box.height / 2 };
})()`);
async function press(browser: Browser, act: string, at?: { x: number; y: number }): Promise<{ x: number; y: number }> {
  const point = at ?? await key(browser, act);
  if (point === null) throw new Error(`no ${act} key`);
  await browser.press(point.x, point.y);
  await pause(300);
  return point;
}
/** Task A's row on its helper's card as drawn: its switch, ▶, its next run; `skeleton`, nothing drawn yet; or the empty line. */
type Drawn = { on: string | null; play: boolean; next: boolean; skeleton: boolean; empty: boolean };
const drawn = (browser: Browser) => browser.evaluate<Drawn>(`({
  on: document.querySelector('[id="schedule-A.md"] [data-act="tk-switch"]')?.getAttribute("aria-checked") ?? null,
  play: document.querySelector('[id="schedule-A.md"] [data-act="tk-run"]') !== null,
  next: document.querySelector('[id="schedule-A.md"] .tk-end') !== null,
  skeleton: document.getElementById("page").childElementCount === 0,
  empty: document.querySelector(".board-empty") !== null,
})`);
const RIGHT: Drawn = { on: "true", play: true, next: true, skeleton: false, empty: false };
/** The row each second for `seconds` after the answers, and when it was first drawn as the task stands: on, ▶, its next run. */
async function watch(browser: Browser, seconds: number): Promise<{ right: number | undefined; last: Drawn }> {
  const from = Date.now();
  let right: number | undefined;
  let last = await drawn(browser);
  while (Date.now() - from < seconds * 1000) {
    last = await drawn(browser);
    if (right === undefined && JSON.stringify(last) === JSON.stringify(RIGHT)) right = Math.round((Date.now() - from) / 100) / 10;
    await pause(500);
  }
  return { right, last };
}
/**
 * The walk's two presses: off, then on 4.07 s later; the scheduler saves both 15.77 s after the off; the enable is answered 16.556 s after
 * the off and the disable 29 ms after it.
 */
async function offThenOn(browser: Browser): Promise<void> {
  const began = Date.now();
  const point = await press(browser, "switch");
  await pause(4070 - (Date.now() - began));
  await press(browser, "switch", point);
  expect(box.called).toEqual(["cron disable A", "cron enable A"]);
  await pause(15_770 - (Date.now() - began));
  save(false); save(true);
  await pause(16_556 - (Date.now() - began));
  await answer(["cron enable A", "cron disable A"], 29);
}
/** How long the walk watched the row after the enable's answer before it reloaded the page. */
const WALKED = 49;

async function open(width = 384): Promise<Browser> {
  const browser = await chrome(at!, width, 900);
  await browser.open(address);
  for (let n = 0; n < 40 && (await drawn(browser)).on === null; n++) await pause(250);
  expect(await drawn(browser)).toEqual(RIGHT);
  return browser;
}

it.skipIf(at === undefined)("(b) off and on, both answered in one instant 12–17 s after their presses, the enable's first: on, ▶ and its next run within the walk's 49 s", async () => {
  const browser = await open();
  try {
    await offThenOn(browser);
    const seen = await watch(browser, WALKED);
    expect({ right: seen.right !== undefined, last: seen.last }).toEqual({ right: true, last: RIGHT });
  } finally { await browser.close(); }
}, LONG);

it.skipIf(at === undefined)("(d) as (b), the list after the answers refused (503) for 10 s and readable after: on, ▶ and its next run within the walk's 49 s", async () => {
  const browser = await open();
  try {
    box.listFails = true;
    await offThenOn(browser);
    const mended = pause(10_000).then(() => { box.listFails = false; });
    const seen = await watch(browser, WALKED);
    await mended;
    expect({ right: seen.right !== undefined, last: seen.last }).toEqual({ right: true, last: RIGHT });
  } finally { await browser.close(); }
}, LONG);

it.skipIf(at === undefined)("(e2) the board's ↻ while the computer refuses every list (503): the card drawn anew within the walk's 49 s", async () => {
  const browser = await open();
  try {
    await offThenOn(browser);
    box.listFails = true;
    await browser.evaluate("setTimeout(() => location.reload(), 0)"); await pause(500);
    const mended = pause(10_000).then(() => { box.listFails = false; });
    const seen = await watch(browser, WALKED);
    await mended;
    expect({ right: seen.right !== undefined, last: seen.last }).toEqual({ right: true, last: RIGHT });
  } finally { await browser.close(); }
}, LONG);

/*
 * A review's sequences: each an ordinary lag of the board's copy or one failed read, after which the page is left owing a read. The rows
 * must come right within a few of the page's tries, 3 s apart.
 */
const OFF: Drawn = { on: "false", play: false, next: false, skeleton: false, empty: false };
/** The row each half second for `seconds`, and the first time it was drawn as `want`. */
async function until(browser: Browser, want: Drawn, seconds: number): Promise<{ at: number | undefined; last: Drawn }> {
  const from = Date.now();
  let last = await drawn(browser);
  while (Date.now() - from < seconds * 1000) {
    last = await drawn(browser);
    if (JSON.stringify(last) === JSON.stringify(want)) return { at: Math.round((Date.now() - from) / 100) / 10, last };
    await pause(500);
  }
  return { at: undefined, last };
}

it.skipIf(at === undefined)("(f) an off answered before the board's copy turns off, which it does 850 ms later, the one list after that refused: drawn off within 10 s", async () => {
  const browser = await open();
  try {
    await press(browser, "switch");
    await pause(1000);
    await answer(["cron disable A"], 0);
    await pause(850);
    box.listFailsNext = 1;
    save(false);
    const seen = await until(browser, OFF, 10);
    expect({ right: seen.at !== undefined, last: seen.last }).toEqual({ right: true, last: OFF });
  } finally { await browser.close(); }
}, LONG);

it.skipIf(at === undefined)("(g) the page opened, its list read and one task's card refused once: that task drawn within 10 s", async () => {
  task(true, "B");
  box.readFails.set("task-A.md", 1);
  const browser = await chrome(at!, 384, 600);
  try {
    await browser.open(address);
    const seen = await until(browser, RIGHT, 10);
    expect({ right: seen.at !== undefined, last: seen.last }).toEqual({ right: true, last: RIGHT });
  } finally { await browser.close(); }
}, LONG);

it.skipIf(at === undefined)("(h) an off answered before the board's copy turns off, which it does 850 ms later, the card refused once on the read after that: drawn off within 10 s", async () => {
  const browser = await open();
  try {
    await press(browser, "switch");
    await pause(1000);
    await answer(["cron disable A"], 0);
    await pause(850);
    box.readFails.set("task-A.md", 1);
    save(false);
    const seen = await until(browser, OFF, 10);
    expect({ right: seen.at !== undefined, last: seen.last }).toEqual({ right: true, last: OFF });
  } finally { await browser.close(); }
}, LONG);

it.skipIf(at === undefined)("(i) the board's word three times while every list is refused for 9 s: one line of tries, drawn off once readable, then no read", async () => {
  const browser = await open();
  try {
    await press(browser, "switch");
    await pause(1000);
    await answer(["cron disable A"], 0);
    await pause(850);
    const from = box.lists.length;
    box.listFails = true;
    save(false);
    await pause(400); box.told++;
    await pause(400); box.told++;
    await pause(9000 - 800);
    box.listFails = false;
    const seen = await until(browser, OFF, 10);
    await pause(1000);
    const settled = box.lists.length;
    await pause(6000);
    // Three words read at once; between them and after, the tries come one at a time, 3 s apart: no more than one each 3 s of the 9.
    expect({ right: seen.at !== undefined, last: seen.last, tries: box.lists.length > from && settled - from <= 3 + 4, after: box.lists.length - settled })
      .toEqual({ right: true, last: OFF, tries: true, after: 0 });
  } finally { await browser.close(); }
}, LONG);
