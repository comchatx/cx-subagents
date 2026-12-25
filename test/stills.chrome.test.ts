import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { expect, it } from "vitest";
import { cardText, type Card } from "../extensions/board-cards.js";
import { chrome, chromeAt } from "./chrome.js";
import { ROOT } from "./world.js";

/**
 * Stills of the 帮手 page and of the card mounted on another package's page, taken only where `STILLS` names a folder: each scene at the
 * board's pane (384 px), in zh and en, light and dark, one PNG each. The page gets what the board's page proxy puts before it: the root
 * marked with the theme and the language, the theme's values (`theme.json`), the board's bridge, and the kit where `STILLS_KIT` names
 * `@comchatx/cx-board`'s `kit/`. The clock stands at one time and nothing moves, so two runs of one page give the same picture.
 */
const into = process.env["STILLS"];
const kit = process.env["STILLS_KIT"];
const at = chromeAt();
const THEME = JSON.parse(readFileSync(join(import.meta.dirname, "theme.json"), "utf8")) as Record<"light" | "dark", Record<string, string>>;
const NOW = Date.UTC(2026, 11, 15, 2, 0, 0);
const card = (file: string, more: Partial<Card>): Card => ({ file, name: file, face: 0, state: "working", at: NOW - 600_000, since: NOW - 600_000, ran: 0, run: file, task: "task", ...more });
const head = (facts: Record<string, unknown>): string => `---\n${Object.entries(facts).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join("\n")}\n---\n`;

function files(zh: boolean): [string, string][] {
  return [
    ["agent-buy-box.md", `${head({ kind: "agent", agent: "buy-box", title: { zh: "Buy Box 帮手", en: "Buy Box helper" }, face: 4, since: new Date(NOW - 86_400_000).toISOString() })}${zh ? "每 2 小时检查一次 Buy Box\n丢失时先告诉我\n" : "Check the Buy Box every 2 hours\nTell me first when it is lost\n"}`],
    ["agent-helper.md", head({ kind: "agent", agent: "helper", title: "helper", face: 0, since: new Date(NOW - 2 * 86_400_000).toISOString() })],
    ["a-subagent-1.md", cardText(card("a-subagent-1.md", { agent: "buy-box", name: zh ? "守护 B0A" : "Guard B0A", face: 4, steps: [{ words: zh ? "读取报价" : "Read the offers", state: "done" }, { words: zh ? "比较价格" : "Compare prices", state: "now" }] }))],
    ["b-subagent-2.md", cardText(card("b-subagent-2.md", { agent: "buy-box", name: zh ? "守护 B0B" : "Guard B0B", face: 4, state: "done", at: NOW - 7_200_000, ended: NOW - 7_000_000, took: 200 }))],
    ["c-subagent-3.md", cardText(card("c-subagent-3.md", { agent: "buy-box", name: zh ? "守护 B0C" : "Guard B0C", face: 4, state: "failed", at: NOW - 9_000_000, ended: NOW - 8_900_000 }))],
    ["d-subagent-4.md", cardText(card("d-subagent-4.md", { name: zh ? "价格检查" : "Price check", state: "done", at: NOW - 3_600_000, ended: NOW - 3_500_000, took: 100 }))],
    ["schedule-t1.md", head({ kind: "task", type: "schedule", id: "t1", name: zh ? "每天守护 Buy Box" : "Guard the Buy Box daily", schedule: { type: "cron", expr: "0 9 * * *" }, enabled: true, runner: "buy-box", next: new Date(NOW + 25_200_000).toISOString(), runs: [] })],
  ];
}

/** The board's bridge for the scene: the 帮手 tab's files, by name where the page is another package's, and cx-schedule's tab with one task. */
const bridge = (zh: boolean, reached: boolean | undefined): string => `<script>
(() => {
  Date.now = () => ${NOW};
  const files = new Map(${JSON.stringify(files(zh))});
  const name = (at) => typeof at === "string" ? at : at.file;
  window.cxBoard = {
    context: { locale: ${JSON.stringify(zh ? "zh" : "en")}${reached === true ? ', reaches: ["helpers", "background-tasks"]' : reached === false ? ", reaches: []" : ', reaches: ["background-tasks"]'} },
    on: () => {},
    list: async (given) => [...files].filter(([file]) => file.startsWith("schedule-") === (given?.tab === "background-tasks")).map(([file, text], n) => ({ file, modified: 1 + n, size: text.length })),
    read: async (at) => files.get(name(at)),
    write: async () => ({}), command: async () => "handled", send: async () => "sent", quote: async () => {},
    box: () => { const box = document.createElement("div"); box.className = "cx-box"; box.append(document.createElement("textarea")); return box; },
  };
})();
</script>`;

const STILL = "<style>*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }</style>";
function before(locale: "zh" | "en", theme: "light" | "dark", reached: boolean | undefined): string {
  const values = Object.entries(THEME[theme]).map(([key, value]) => `${key}: ${value};`).join(" ");
  return `<script>document.documentElement.dataset.theme = ${JSON.stringify(theme)}; document.documentElement.dataset.locale = ${JSON.stringify(locale)};</script>`
    + `<style>:root { ${values} }</style>` + bridge(locale === "zh", reached)
    + (kit ? `<style>${readFileSync(join(kit, "kit.css"), "utf8")}</style><script>${readFileSync(join(kit, "kit.js"), "utf8")}</script>` : "") + STILL;
}

/** The 帮手 page, as its package ships it. */
const helpersPage = (locale: "zh" | "en", theme: "light" | "dark"): string => {
  const html = readFileSync(join(ROOT, "page", "helpers.html"), "utf8");
  return html.replace("<!doctype html>", `<!doctype html>${before(locale, theme, undefined)}`);
};

/** A stand-in for another package's page that requires cx Helpers: its words around one mount, the card's two modules taken in whole. */
const MODULE = join(ROOT, "page", "helper-card.js");
const hostPage = (locale: "zh" | "en", theme: "light" | "dark", reached: boolean): string => {
  const html = readFileSync(join(ROOT, "page", "helpers.html"), "utf8");
  const start = "/* task-row.js: from here to its end mark, written by scripts/fill-task-row.mjs */\n";
  const row = html.slice(html.indexOf(start) + start.length, html.indexOf("\n/* task-row.js: end */"));
  return `<!doctype html>${before(locale, theme, reached)}<html><head><meta charset="utf-8"></head><body class="kit"><div class="kit-page" style="max-width: 40rem; margin: 0 auto;">`
    + `<h1>Buy Box</h1><div id="buy"></div><p class="hc-note">${locale === "zh" ? "店铺列表" : "Stores"}</p></div>`
    + `<script>${row}\n${readFileSync(MODULE, "utf8")}\nwindow.shown = window.cxHelperCard({ where: document.getElementById("buy"), agent: "buy-box", tab: "helpers" });</script></body></html>`;
};

type Scene = { readonly page: (locale: "zh" | "en", theme: "light" | "dark") => string; readonly press?: string; readonly host?: boolean };
const SCENES: Record<string, Scene> = {
  helpers: { page: helpersPage },
  "helpers-list": { page: helpersPage, press: '#helper-buy-box [data-act="jobs"]' },
  "helpers-add": { page: helpersPage, press: '[data-act="open-add"]' },
  "helpers-delete": { page: helpersPage, press: '#helper-helper [data-act="options"]|[data-act="remove-helper"]' },
  ...(existsSync(MODULE) ? {
    host: { page: (locale, theme) => hostPage(locale, theme, true), host: true },
    "host-list": { page: (locale, theme) => hostPage(locale, theme, true), press: '[data-act="jobs"]', host: true },
    "host-job": { page: (locale, theme) => hostPage(locale, theme, true), press: '[data-act="jobs"]|#c-subagent-3\\.md [data-act="open"]', host: true },
    "host-unreached": { page: (locale, theme) => hostPage(locale, theme, false), host: true },
  } : {}),
};

it.skipIf(into === undefined || into === "" || at === undefined)("draws each scene at the board's pane, in both languages and both themes", async () => {
  mkdirSync(into!, { recursive: true });
  const pages = new Map<string, string>();
  const server = createServer((request, response) => { response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(pages.get(request.url ?? "") ?? ""); });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const browser = await chrome(at!, 384, 900, 2);
  try {
    for (const [name, scene] of Object.entries(SCENES)) {
      for (const locale of ["zh", "en"] as const) {
        for (const theme of ["light", "dark"] as const) {
          const path = `/${name}-${locale}-${theme}`;
          pages.set(path, scene.page(locale, theme));
          await browser.open(`${address}${path}`);
          await new Promise((done) => setTimeout(done, 400));
          for (const one of scene.press?.split("|") ?? []) {
            await browser.evaluate(`document.querySelector(${JSON.stringify(one)}).click()`);
            await new Promise((done) => setTimeout(done, 300));
          }
          if (scene.host) expect(await browser.evaluate<boolean>("window.shown"), path).toBe(name !== "host-unreached");
          writeFileSync(join(into!, `${name}-${locale}-${theme}.png`), await browser.shot());
        }
      }
    }
  } finally {
    await browser.close();
    await new Promise((done) => server.close(done));
  }
}, 180_000);
