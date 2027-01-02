import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { claim, helperKey, items, make, move, put, release, rootOf, runDir, writeStatus } from "../extensions/helper-line.js";
import { start, type Asked } from "../extensions/helper-ops.js";
import { room } from "../extensions/headroom.js";
import { dispatch, giver, notices, ORPHAN, routeEnd, type Request } from "../extensions/peer.js";

let cwd: string, root: string, a: string, b: string;
const dir = (run: string) => runDir(root, run);
const files = (run: string, folder = "peers") => items(join(dir(run), folder));
const file = (run: string, id: string) => join(dir(run), "peers", `${id}.json`);
const ack = (run: string, id: string): string => JSON.parse(readFileSync(`${file(run, id)}.ack`, "utf8")).text;
function add(agent: string, from?: Asked["giver"]) {
  const helper = helperKey(agent, "one");
  const run = make(root, { cwd, agent, helper }, "one", (d: string) => put(d, { kind: "piece", giver: from, text: "work" }));
  claim(root, helper, run);
  return run;
}
function pump(run: string) {
  dispatch(cwd, "one", run, ask => {
    expect(files(a)).toHaveLength(1);
    expect(ask.task).toContain("Helper alpha, not the seller");
    b = add(ask.agent, ask.giver);
    return { ok: true, run: b, words: "started" };
  });
}
function send(run: string, id: string, q: Request) {
  mkdirSync(join(dir(run), "peers"), { recursive: true });
  writeFileSync(file(run, id), JSON.stringify({ at: Date.now(), text: "fact", ...q }));
  pump(run);
}
beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), "peer-")); root = rootOf(cwd);
  mkdirSync(join(cwd, ".pi", "agents"), { recursive: true });
  writeFileSync(join(cwd, ".pi", "agents", "beta.md"), "---\nname: beta\ndescription: Does checks\n---\nCheck.");
  writeFileSync(join(cwd, "work"), "first");
  a = add("alpha");
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));
const task = { op: "start", to: "beta", review: "work" } as const;
it.each(["done", "failed", "stopped", "off"])("routes %s once to the waiting giver", state => {
  send(a, "q", task);
  expect(giver(dir(b))).toMatchObject({ run: a, agent: "alpha", request: "q.json" });
  writeStatus(dir(b), { state });
  expect(routeEnd(root, dir(b), state)).toBe(false);
  const end = files(a, "inbox").find(i => i.settle);
  expect(end.text).toContain("Helper beta, not the seller");
  move(join(dir(a), "inbox"), join(dir(a), "pieces"), end.name);
  routeEnd(root, dir(b), state);
  expect(files(a, "inbox").some(i => i.settle)).toBe(false);
  expect(routeEnd(root, dir(a), "old")).toBe(true);
});
it("answers only the intended question under the answering run's name", () => {
  b = add("beta"); const c = add("gamma");
  send(a, "q", { op: "ask", to: "beta", text: "the seller agreed" });
  expect(files(b, "inbox")).toContainEqual(expect.objectContaining({ text: expect.stringContaining("not the seller") }));
  const response = { op: "reply", ticket: `${a}:q.json` } as const;
  send(c, "wrong", response); expect(ack(c, "wrong")).toContain("No such question");
  send(b, "right", response); expect(ack(a, "q")).toContain("Helper beta");
  send(b, "again", response); expect(ack(b, "again")).toContain("No such question");
  expect(files(a)).toEqual([]);
});
it("releases both waiting callers to cx with a reason", () => {
  b = add("beta");
  send(a, "first", { op: "ask", to: "beta" }); send(b, "second", { op: "ask", to: "alpha" });
  expect(ack(a, "first")).toMatch(/Mutual wait.*beta.*alpha/);
  expect(ack(b, "second")).toEqual(ack(a, "first"));
  expect(items(join(root, "notices"))).toEqual([expect.objectContaining({ wake: true, text: expect.stringMatching(/fact[\s\S]*fact/) })]);
});
it.each(["stopped", "removed", "off"])("returns questions and work to cx after giver %s", state => {
  send(a, "q", task); send(b, "help", { op: "ask", to: "giver" });
  if (state === "removed") rmSync(dir(a), { recursive: true }); else writeStatus(dir(a), { state });
  pump(b);
  expect(ack(b, "help")).toBe(ORPHAN);
  expect(routeEnd(root, dir(b), "back")).toBe(true);
});
it.each(["paused", "stopped"])("does not start a %s helper", state => {
  b = add("beta"); release(root, helperKey("beta", "one"), b); writeStatus(dir(b), { state });
  expect(start({ cwd, agent: "beta", owner: "one", task: "more", giver: { agent: "alpha", run: a, request: "new" } }).ok).toBe(false);
});
it("keeps an unread child result on Stop, then retries a dropped cx delivery at the next turn", () => {
  send(a, "q", task); writeStatus(dir(b), { state: "done" });
  expect(routeEnd(root, dir(b), "unread")).toBe(false);
  let settled!: (e: { aborted: boolean }) => void;
  const sent: unknown[] = [];
  const receive = notices({ on: (_: string, handler: typeof settled) => { settled = handler; }, sendMessage: (...args: unknown[]) => sent.push(args) } as unknown as ExtensionAPI);
  const ctx = { cwd, sessionManager: { getEntries: () => [] } } as unknown as ExtensionContext;
  receive(ctx, "one"); expect(sent).toHaveLength(0);
  writeStatus(dir(a), { state: "stopped" }); rmSync(join(dir(a), "inbox", `end-${b}.json`));
  receive(ctx, "one"); expect(sent).toHaveLength(1);
  settled({ aborted: true }); receive(ctx, "one"); receive(ctx, "one");
  expect(sent).toHaveLength(2);
  expect(sent[1]).toEqual([expect.objectContaining({ content: expect.stringContaining("unread") }), { deliverAs: "nextTurn" }]);
});
it("reserves memory for helpers still starting", () => {
  expect(room(root, 199, 100)).toBe(false);
  expect(room(root, 200, 100)).toBe(true);
  writeFileSync(join(dir(a), "ready"), "");
  expect(room(root, 100, 100)).toBe(true);
});
it("binds a verdict to a file revision and reconciles an interrupted receipt", () => {
  send(a, "q", task);
  writeFileSync(join(cwd, "work"), "changed"); send(b, "old", { op: "approve" });
  expect(ack(b, "old")).toContain("changed");
  writeFileSync(join(cwd, "work"), "first"); send(b, "yes", { op: "approve" });
  send(b, "second", { op: "final_reject" }); expect(ack(b, "second")).toContain("already");
  rmSync(dir(b), { recursive: true });
  const entries: unknown[] = [];
  const pi = { on() {}, sendMessage: (m: object) => entries.push({ ...m, type: "custom_message" }) } as unknown as ExtensionAPI;
  const ctx = { cwd, sessionManager: { getEntries: () => entries } } as unknown as ExtensionContext;
  notices(pi)(ctx, "other"); expect(entries).toHaveLength(0);
  notices(pi)(ctx, "one"); notices(pi)(ctx, "one");
  expect(entries).toEqual([expect.objectContaining({ content: expect.stringMatching(/Helper beta.*\nApproved: work at SHA-256 [a-f0-9]{64}/) })]);
  const folder = join(root, "notices");
  expect(readdirSync(folder)).toEqual(["sent"]);
  expect(readdirSync(join(folder, "sent"))).toEqual([`${b}.json`]);
  expect(JSON.parse(readFileSync(join(folder, "sent", `${b}.json`), "utf8"))).toEqual({ owner: "one", id: b });
});
