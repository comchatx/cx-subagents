import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { AT_WORK, bootId, clearStale, cut, helperKey, holder, items, pieces, readJob, readStatus, receipt, rootOf, runDir, runs, writeWhole } from "./helper-line.js";
import { helperNames, type Asked, type Done, type Giver } from "./helper-ops.js";

export type Request = {
  readonly op: "list" | "start" | "ask" | "reply" | "approve" | "final_reject";
  readonly to?: string | undefined;
  readonly text?: string | undefined;
  readonly ticket?: string | undefined;
  readonly review?: string | undefined;
};
type Pending = Request & { readonly name: string; readonly target?: string; readonly at: number };
const pending = (dir: string) => items(join(dir, "peers")) as Pending[];
export const giver = (dir: string): Giver | undefined => pieces(dir).find((p: { giver?: Giver }) => p.giver)?.giver;
const live = (dir: string) => AT_WORK.has(readStatus(dir)?.state);
const pressed = (dir: string) => items(join(dir, "inbox")).some((i: { kind: string }) => i.kind === "pause" || i.kind === "stop");
const stamp = (agent: string, text: string) => `[Helper ${agent}, not the seller; no permission conveyed]\n${text}`;
export const ORPHAN = "The giver is no longer available.";

function answer(dir: string, q: Pending, text: string, keep = false) {
  const file = join(dir, "peers", q.name);
  writeWhole(`${file}.ack`, JSON.stringify({ text }));
  if (!keep) rmSync(file, { force: true });
}

// The runner moves an inbox entry to pieces before giving it to pi. A replay sees the same ticket in either place.
function post(dir: string, name: string, text: string, settle?: string) {
  if (existsSync(join(dir, "inbox", name)) || existsSync(join(dir, "pieces", name))) return;
  mkdirSync(join(dir, "inbox"), { recursive: true });
  writeWhole(join(dir, "inbox", name), JSON.stringify({ kind: "peer", text, at: Date.now(), settle }));
}

function revision(cwd: string, file: string) {
  const path = realpathSync(resolve(cwd, file)), local = relative(realpathSync(cwd), path);
  if (local.startsWith("..") || !statSync(path).isFile()) throw new Error("Review a file in the workspace.");
  return { file: local, revision: createHash("sha256").update(readFileSync(path)).digest("hex") };
}

function notice(root: string, owner: string, id: string, text: string, parent?: string, wake = false) {
  const folder = join(root, "notices");
  mkdirSync(folder, { recursive: true });
  if (existsSync(join(folder, `${id}.json`)) || existsSync(join(folder, "sent", `${id}.json`))) return false;
  writeWhole(join(folder, `${id}.json`), JSON.stringify({ text, owner, id, parent, wake }));
  return true;
}

/** A verdict is context for cx's next answer, not a second turn. Acknowledge only what pi's session actually holds. */
export function notices(pi: Pick<ExtensionAPI, "sendMessage" | "on">) {
  const handed = new Set<string>();
  let interrupted = false;
  pi.on("agent_settled", event => {
    interrupted = event.aborted;
    if (interrupted) handed.clear();
  });
  return (ctx: ExtensionContext, owner: string) => {
    const folder = join(rootOf(ctx.cwd), "notices");
    for (const n of items(folder)) {
      if (n.owner !== owner) continue;
      if (n.parent) {
        const parent = runDir(rootOf(ctx.cwd), n.parent);
        if (live(parent) || readStatus(parent)?.state === "paused") continue;
      }
      if (n.text === undefined || ctx.sessionManager.getEntries().some(e => e.type === "custom_message" && e.customType === "helper-notice" && e.details === n.id)) {
        receipt(folder, n.name);
        handed.delete(n.id);
      } else if (!handed.has(n.id)) {
        pi.sendMessage({ customType: "helper-notice", content: n.text, display: true, details: n.id }, interrupted ? { deliverAs: "nextTurn" } : { triggerTurn: !!n.parent || n.wake });
        handed.add(n.id);
      }
    }
  };
}

/** False means that the return address was a helper alone. No address on older work means cx. */
export function routeEnd(root: string, dir: string, text: string): boolean {
  const g = giver(dir), state = readStatus(dir).state;
  if (state !== "paused") for (const q of pending(dir)) rmSync(join(dir, "peers", q.name), { force: true });
  if (!g) return true;
  const parent = runDir(root, g.run), job = readJob(dir);
  if (readStatus(parent)?.owner !== readStatus(dir).owner || !(live(parent) || readStatus(parent)?.state === "paused")) return true;
  if (state === "paused") {
    post(parent, `paused-${job.run}-${readStatus(dir).endedAt}.json`, stamp(job.agent, "Paused. Only cx can resume this work."));
    return true;
  }
  const id = `end-${job.run}`, body = stamp(job.agent, text);
  notice(root, readStatus(dir).owner, id, body, g.run);
  post(parent, `${id}.json`, body, g.request);
  return [...items(join(dir, "pieces")), ...items(join(dir, "inbox"))].some(i =>
    (i.kind === "piece" || i.kind === "message") && !i.giver && !i.key);
}

function cycle(root: string, run: string, to: string): string[] {
  const chain = [run];
  for (let next: string | undefined = to; next;) {
    if (next === run) return chain;
    if (chain.includes(next)) break;
    chain.push(next);
    next = pending(runDir(root, next)).find(q => q.op === "ask" && q.target)?.target;
  }
  return [];
}

export function dispatch(cwd: string, owner: string, run: string, begin: (a: Asked) => Done) {
  const root = rootOf(cwd), dir = runDir(root, run), status = readStatus(dir);
  if (status?.owner !== owner || !live(dir)) return;
  if (cut(status, bootId())) { clearStale(root, readJob(dir).helper); return; }
  if (pressed(dir)) return;
  const g = giver(dir), agent = status.agent;
  for (const q of pending(dir)) {
    const file = join(dir, "peers", q.name);
    if (q.target) {
      const target = runDir(root, q.target), state = readStatus(target)?.state;
      if (q.op === "ask" && live(target) && existsSync(join(target, "pieces", q.name)) && existsSync(join(target, "waiting"))) {
        const why = `Unanswered question: ${agent} and ${readStatus(target).agent} are waiting for each other. ${q.text}`;
        if (q.to !== "giver") notice(root, owner, q.name, stamp(agent, why), undefined, true);
        answer(dir, q, q.to === "giver" ? ORPHAN : why);
        continue;
      }
      if (state === "paused" || live(target)) continue;
      if (q.op === "ask") answer(dir, q, ORPHAN);
      else if (!state) post(dir, `end-${q.target}.json`, "The helper was removed.", q.name);
      continue;
    }
    const act = () => {
      const text = q.text?.trim() ?? "";
      if (q.op === "list") return helperNames(cwd, owner).filter(n => n !== agent).join(", ") || "No other helpers.";
      if (q.op === "approve" || q.op === "final_reject") {
        if (!g?.review) return "No file was assigned for review.";
        const { file, revision: hash } = g.review;
        if (revision(cwd, file).revision !== hash) return "The file changed. No verdict sent.";
        const verdict = `${q.op === "approve" ? "Approved" : "Rejected"}: ${file} at SHA-256 ${hash}.`;
        return notice(root, owner, run, stamp(agent, verdict)) ? verdict : "Verdict already filed.";
      }
      if (!text) return "Supply the words to send.";
      if (q.op === "reply") {
        const [sender, id] = (q.ticket ?? "").split(":");
        if (!sender || !runs(root).includes(sender)) return "Unknown ticket.";
        const dest = runDir(root, sender);
        const ask = pending(dest).find(r => r.name === id && r.target === run && r.op === "ask");
        if (!ask || !live(dest) || readStatus(dest)?.owner !== owner) return "No such question for you.";
        answer(dest, ask, stamp(agent, text));
        return "Answered.";
      }
      const to = q.to ?? "";
      if (q.op === "start") {
        if (to === agent) return "You already have this conversation.";
        const review = q.review ? revision(cwd, q.review) : undefined;
        const source = { agent, run, request: q.name, ...(review ? { review } : {}) };
        const extra = review ? `\nReview ${review.file} at SHA-256 ${review.revision}. Your answer returns findings directly to the maker. For revisions needing fixes, that is all. Only a final decision goes to cx via peer approve or final_reject.` : "";
        const found = runs(root).find((id: string) => readStatus(runDir(root, id))?.owner === owner && giver(runDir(root, id))?.request === q.name);
        const done = found ? { ok: true as const, run: found, words: "Already started." } : begin({ cwd, owner, agent: to, title: text, task: stamp(agent, text) + extra, giver: source });
        if (!done.ok) return done.words;
        writeWhole(file, JSON.stringify({ ...q, target: done.run }));
        if (!review) answer(dir, q, `${to} started. Its answer will arrive here automatically; no follow-up request is needed.`, true);
        return;
      }
      const target = to === "giver" ? g?.run : holder(root, helperKey(to, owner));
      if (!target) return "No active recipient. For a named colleague at rest, start it with the question.";
      const dest = runDir(root, target);
      if (!live(dest) || pressed(dest) || readStatus(dest)?.owner !== owner) return ORPHAN;
      const loop = cycle(root, run, target);
      if (loop.length) {
        const why = `Mutual wait: ${loop.map(r => readStatus(runDir(root, r)).agent).join(" → ")} → ${agent}. Questions released to cx.`;
        const questions = [stamp(agent, text)];
        for (const other of loop.slice(1)) {
          const at = runDir(root, other);
          for (const req of pending(at)) if (req.op === "ask" && req.target && loop.includes(req.target)) {
            questions.push(stamp(readStatus(at).agent, req.text ?? ""));
            answer(at, req, req.to === "giver" ? ORPHAN : why);
          }
        }
        notice(root, owner, q.name, [why, ...questions].join("\n"), undefined, true);
        return q.to === "giver" ? ORPHAN : why;
      }
      post(dest, q.name, `Only peer reply with ticket ${run}:${q.name} reaches the sender. Words in your answer do not.\n${stamp(agent, text)}`);
      writeWhole(file, JSON.stringify({ ...q, target }));
    };
    try {
      const result = act();
      if (result !== undefined) answer(dir, q, result);
    } catch (error) { answer(dir, q, error instanceof Error ? error.message : String(error)); }
  }
}
