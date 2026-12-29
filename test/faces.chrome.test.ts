import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { chrome, chromeAt } from "./chrome.js";
import { pageWithParts } from "./parts.js";

const at = chromeAt();
const ROOT = join(import.meta.dirname, "..");
/** As many helpers as a face's number has pairs, and two more: the 109th and 110th take the first two pairs again. */
const FACES = 110;

/** cx's colours as the board hands a page (the platform's theme), light and dark. */
const CX = {
  light: "--cx-forest: #1E4A38; --cx-forest-shade: #1E3E31; --cx-sand: #BE9257; --cx-sand-shade: #866D46;",
  dark: "--cx-forest: #4E8B6F; --cx-forest-shade: #3A634F; --cx-sand: #D8B183; --cx-sand-shade: #90785A;",
};

/**
 * The board's figure stood in for: an SVG whose parts are painted with cx's four colours, as the platform's `cx.js` paints its figure,
 * mounted into the place given (the 帮手 card) or alone (the row's still copy).
 */
const figure = `<script>
window.CxCharacter = {
  MARK_W: 126, BODY_BOX: { x: 0, y: 0, w: 113, h: 77 },
  mount(place, options) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.innerHTML = ["--cx-forest", "--cx-forest-shade", "--cx-sand", "--cx-sand-shade"].map((name) => '<rect width="4" height="4" fill="var(' + name + ')"/>').join("") + '<g class="cx-hands"></g>';
    place.append(svg);
    return { element: svg };
  },
};
</script>`;

/** The board's bridge: on the 帮手 page each helper's own file, on the 后台任务 page each helper's task with the facts cx-subagents said. */
const bridge = (tab: "helpers" | "tasks") => `<script>
(() => {
  const files = new Map();
  let stamp = 1000;
  const set = (file, facts, more = "") => files.set(file, { modified: ++stamp, text: "---\\n" + Object.entries(facts).map(([key, value]) => key + ": " + JSON.stringify(value)).join("\\n") + "\\n---\\n" + more });
  for (let n = 0; n < ${String(FACES)}; n++) {
    const agent = "h" + n, title = "Helper " + n;
    if (${JSON.stringify(tab)} === "helpers") set("agent-" + agent + ".md", { kind: "agent", agent, title, face: n, since: "2026-12-13T08:00:00.000Z" }, "Keep it short.\\n");
    else set("schedule-" + agent + ".md", { kind: "task", type: "schedule", id: agent, name: "Task " + n, schedule: { type: "cron", expr: "30 8 * * 1-5" }, enabled: true, runner: agent, who: { title: { zh: title, en: title }, face: n }, runs: [] });
  }
  window.cxBoard = {
    context: { locale: "en" },
    on: () => {},
    list: async () => [...files].map(([file, one]) => ({ file, modified: one.modified, size: one.text.length })),
    read: async (file) => files.get(file).text,
    write: async () => { throw new Error("at rest"); },
    // As the platform's page proxy does: a command made with no live press is refused there, "no_press", and never reaches the app.
    command: async (name, args) => { if (navigator.userActivation?.isActive !== true) { (window.refused ??= []).push(name + " " + args); throw new Error("no_press"); } return { ok: true }; },
  };
})();
</script>`;

const pages = {
  helpers: pageWithParts(),
  tasks: readFileSync(join(ROOT, "node_modules", "@comchatx", "cx-schedule", "page", "tasks.html"), "utf8"),
};
let server: Server;
let address = "";
beforeAll(async () => {
  server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://faces.invalid");
    const tab = url.pathname === "/tasks" ? "tasks" : "helpers";
    const theme = url.searchParams.get("theme") === "dark" ? "dark" : "light";
    const head = `<script>document.documentElement.dataset.theme = "${theme}"; document.documentElement.dataset.locale = "en";</script><style>:root { ${CX[theme]} }</style>${figure}${bridge(tab)}`;
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(pages[tab].replace('<body class="kit">', `<body class="kit">${head}`));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const where = server.address();
  address = typeof where === "object" && where !== null ? `http://127.0.0.1:${String(where.port)}` : "";
});
afterAll(async () => { await new Promise((done) => server.close(done)); });

/** Each helper's figure's painted colours, by its face's number: the 帮手 card's face, or the 后台任务 row's mark. */
const paints = (tab: "helpers" | "tasks") => `(() => {
  const found = {};
  for (let n = 0; n < ${String(FACES)}; n++) {
    const svg = ${tab === "helpers" ? '(document.getElementById("helper-h" + n)?.querySelector(".hc-face svg"))' : '(document.getElementById("schedule-h" + n + ".md")?.querySelector(".tk-who svg"))'};
    found[n] = svg ? [...svg.querySelectorAll("[fill]")].map((part) => getComputedStyle(part).fill) : null;
  }
  return found;
})()`;

for (const theme of ["light", "dark"] as const) {
  it.skipIf(at === undefined)(`paints each helper's figure on a task's row as its card paints it, for every face's pair, ${theme}`, async () => {
    const browser = await chrome(at!, 900, 900);
    try {
      await browser.open(`${address}/helpers?theme=${theme}`);
      await new Promise((done) => setTimeout(done, 800));
      const card = await browser.evaluate<Record<string, string[] | null>>(paints("helpers"));
      await browser.open(`${address}/tasks?theme=${theme}`);
      await new Promise((done) => setTimeout(done, 800));
      const row = await browser.evaluate<Record<string, string[] | null>>(paints("tasks"));
      expect(Object.values(card).filter((one) => one === null || one.length !== 4)).toEqual([]);
      expect(row).toEqual(card);
      // Each pair paints two colours, the figure's own two each in one: forest and its shade alike, sand and its shade alike.
      for (const one of Object.values(card)) expect([one![0] === one![1], one![2] === one![3]]).toEqual([true, true]);
      // The 109th and 110th helpers take the first two pairs again.
      expect([card[108], card[109]]).toEqual([card[0], card[1]]);
    } finally { await browser.close(); }
  }, 60_000);
}
