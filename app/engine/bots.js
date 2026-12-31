// The AI bots a person adds themselves. No company, address or model is written in here: a bot is an
// address, a key if it needs one, and a model picked from the list that address sends back.
//
// Almost every bot speaks one of the styles below, and find() and reach() work out which. "agent" is the open
// Agent2Agent way that programs with tools of their own use. "own" is for everything else, such as a small
// server or an automation: the person writes what to send and where the answer is.
//
// data/bots.json holds everything except the keys. Those are in the computer's password store, see
// bridge/secrets.js; {{key}} in a header is where the key goes.
import * as files from "../bridge/files.js";
import * as secrets from "../bridge/secrets.js";

export const FILE = "data/bots.json";
const WAIT = { list: 20, test: 120, agent: 300, ask: 600 }; // seconds
// `status` is what the bot's address answered with, or 0 for anything found out here.
const bad = (message, status = 0) => Object.assign(new Error(message), { status });
const words = (v) => (typeof v === "string" ? v : Array.isArray(v) ? v.map((p) => (typeof p === "string" ? p : p?.type === "text" || p?.type === "output_text" ? p.text : "")).join("") : "");

const STYLES = {
  chat: {
    path: "/chat/completions",
    list: "/models",
    headers: { Authorization: "Bearer {{key}}" },
    body: (bot, { system, turns }) => ({ model: bot.model, messages: [{ role: "system", content: system }, ...turns] }),
    read: (j) => { const c = j?.choices?.[0]; return { text: words(c?.message?.content) || words(c?.text), cut: c?.finish_reason === "length", no: words(c?.message?.refusal) || (c?.finish_reason === "content_filter" ? "It stopped for safety reasons." : "") }; },
  },
  // Newer models at some of the "chat" addresses only answer here. The list of models is the same one.
  responses: {
    path: "/responses",
    like: "chat",
    headers: { Authorization: "Bearer {{key}}" },
    body: (bot, { system, turns }) => ({ model: bot.model, instructions: system, input: turns, store: false }),
    read: (j) => { const parts = Array.isArray(j?.output) ? j.output.flatMap((o) => (o?.type === "message" && Array.isArray(o.content) ? o.content : [])) : []; return { text: words(parts), cut: j?.status === "incomplete", no: words(parts.find((p) => p?.type === "refusal")?.refusal) }; },
  },
  messages: {
    path: "/messages",
    list: "/models?limit=1000",
    headers: { "x-api-key": "{{key}}" },
    always: { "anthropic-version": "2023-06-01" },
    body: (bot, { system, turns }) => ({ model: bot.model, max_tokens: Math.min(16000, bot.most || 16000), system, messages: turns }),
    read: (j) => ({ text: words(j?.content), cut: j?.stop_reason === "max_tokens", no: j?.stop_reason === "refusal" ? j.stop_details?.explanation || "It stopped for safety reasons." : "" }),
  },
};

// ---------- addresses ----------
const near = (host) => /^(localhost|.+\.localhost|.+\.local|127\..+|10\..+|192\.168\..+|172\.(1[6-9]|2\d|3[01])\..+|\[::1\]|\[f[cd].+\])$/i.test(host);
/** The address as typed, made whole. A copied "…/chat/completions" or agent card works too. */
export function tidy(text, keepPath = false) {
  let v = String(text || "").trim();
  if (!v) throw bad("Type the bot's web address first.");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) v = `${near(v.split(/[/:]/)[0]) ? "http" : "https"}://${v}`;
  let u;
  try { u = new URL(v); } catch { throw bad("That web address doesn't look right."); }
  if (!/^https?:$/.test(u.protocol)) throw bad("The address has to start with https://");
  if (u.protocol === "http:" && !near(u.hostname)) throw bad("Use https:// for this address. Plain http:// would let others on the way read your key and questions.");
  if (u.username || u.password) throw bad("Leave the name and password out of the address. Put the key in its own box.");
  if ([...u.searchParams.keys()].some((k) => /key|token|secret|password/i.test(k))) throw bad("Take the key out of the address and type it in its own box. Addresses are saved as plain text.");
  u.hash = "";
  if (keepPath) return u.href;
  u.pathname = u.pathname.replace(/\/\.well-known\/agent(-card)?\.json$/i, "").replace(/\/+$/, "").replace(/\/(chat\/completions|completions|responses|messages|models)$/i, "");
  return u.href.replace(/\/$/, "");
}
const originOf = (url) => new URL(url).origin;
const isNear = (url) => near(new URL(url).hostname);
const join = (base, path) => { const u = new URL(base), [p, q] = path.split("?"); u.pathname = u.pathname.replace(/\/+$/, "") + p; for (const [k, v] of new URLSearchParams(q)) u.searchParams.set(k, v); return u.href; };

// ---------- one request ----------
const quote = (s) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t ? ` It said: “${t.length > 220 ? `${t.slice(0, 220)}…` : t}”` : ""; };
const refusal = (keyed) => (keyed ? "The bot refused the key." : "This bot needs a key.");
function whyNot(status, text, keyed = true) {
  let j = null;
  try { j = JSON.parse(text); } catch { /* not JSON */ }
  if (Array.isArray(j)) j = j[0];
  const own = j?.error?.message || (typeof j?.error === "string" && j.error) || j?.message || (typeof j?.detail === "string" && j.detail) || "";
  const why = status === 401 || status === 403 ? refusal(keyed)
    : [404, 405, 410].includes(status) ? "Nothing at this address knows that model or page."
    : status === 402 || status === 429 ? "The bot says you've asked too much for now, or that account is out of credit."
    : status >= 300 && status < 400 ? "This address sends you on to another one. Use the final address."
    : status >= 500 ? "The bot has a problem at its end. Try again in a moment."
    : `The bot didn't accept the question${status ? ` (${status})` : ""}.`;
  return bad(why + quote(own), status);
}
/** `key`: one just typed in, used as it is. `id`: a saved one, which only the Rust side can fill in. */
async function send(url, { method = "GET", headers = {}, body = null, key = "", id = null, wait, signal }) {
  const all = Object.fromEntries(Object.entries(headers).filter(([, v]) => key || id || !v.includes("{{key}}")).map(([k, v]) => [k, key ? v.replaceAll("{{key}}", () => key) : v]));
  let res;
  try {
    res = await fetch(url, { method, headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}), ...all }, body, signal, bot: { secret: !key && id ? id : null, wait } });
  } catch (e) {
    if (signal?.aborted) throw bad("Stopped.");
    const code = String(e?.cause?.code || e?.message || e);
    if (/key|password store|https/i.test(code)) throw bad(code);
    if (/timed out/i.test(code)) throw bad("The bot took too long to answer.", 408);
    throw bad(isNear(url) ? "Nothing answered at this address. Is the bot running on that computer?" : `This address couldn't be reached (${code}).`);
  }
  const text = await res.text();
  if (!res.ok) throw whyNot(res.status, text, Boolean(key || id));
  return text;
}
const parse = (text) => { try { return JSON.parse(text); } catch { return undefined; } };

// ---------- finding out what a bot speaks ----------
function modelsIn(j) {
  const rows = Array.isArray(j) ? j : j?.data || j?.models, seen = new Map();
  if (!Array.isArray(rows)) return null;
  for (const m of rows) {
    const id = typeof m === "string" ? m : m?.id || m?.name;
    if (typeof id === "string" && id) seen.set(id, { id, name: String(m?.display_name || m?.name || id), most: Number.isInteger(m?.max_tokens) && m.max_tokens > 0 ? m.max_tokens : undefined });
  }
  return [...seen.values()].sort((a, b) => a.id.localeCompare(b.id));
}
/** Asks the address for its models, in each style, with and without /v1. { url, style, models }
 * `id`: a saved bot whose key may be used, as long as the address is still its own. */
export async function find({ url, key = "", id = null }) {
  const base = tidy(url), hasPath = new URL(base).pathname !== "/";
  if (!list().some((b) => b.id === id && b.hasKey && originOf(b.url) === originOf(base))) id = null;
  const bases = /\/v\d[a-z0-9]*(\/|$)/i.test(new URL(base).pathname) ? [base] : hasPath ? [base, join(base, "/v1")] : [join(base, "/v1"), base];
  let why = null;
  for (const b of bases) for (const [style, s] of Object.entries(STYLES).filter(([, x]) => !x.like)) {
    try {
      const models = modelsIn(parse(await send(join(b, s.list), { headers: { ...s.headers, ...s.always }, key, id, wait: WAIT.list })));
      if (models?.length) return { url: b, style, models };
      why ||= bad("This address answered, but not with a list of models.");
    } catch (e) {
      if (!e.status || e.status === 408) throw e; // nobody there, so the other tries would only wait again
      // A refused key says more than a page that isn't there. Each style puts the key somewhere else, so when two
      // refuse it in different words, one of them only missed it, and neither is worth quoting.
      const no = [401, 403].includes(e.status);
      if (no && [401, 403].includes(why?.status) && why.message !== e.message) why = bad(refusal(key || id), e.status);
      else if (!why || no || (why.status === 404 && e.status !== 404)) why = e;
    }
  }
  for (const b of new Set([base, originOf(base)])) for (const file of CARDS) {
    const card = parse(await send(join(b, file), { headers: STYLES.chat.headers, key, id, wait: WAIT.list }).catch(() => ""));
    if (typeof card?.name !== "string" || !card.name) continue;
    const doors = [card.supportedInterfaces, card.additionalInterfaces].flatMap((v) => (Array.isArray(v) ? v : [])), door = doors.find((d) => /^jsonrpc$/i.test(d?.protocolBinding || d?.transport)), at = String(door?.url || card.url || b);
    // Only the path is taken from the card. The key stays with the address the person typed.
    let u;
    try { u = new URL(at, `${b}/`); } catch { u = new URL(b); }
    const name = card.name.slice(0, 200);
    return { url: originOf(base) + u.pathname + u.search, style: "agent", models: [{ id: name, name }] };
  }
  throw why;
}

// ---------- asking ----------
// For "own": {{question}}, {{instructions}} and {{model}} are filled in inside the person's own JSON.
const inJson = (s) => JSON.stringify(String(s)).slice(1, -1);
const asOne = (turns) => (turns.length > 1 ? `${turns.slice(0, -1).map((t) => `${t.role === "user" ? "Earlier question" : "Your answer"}: ${t.content}`).join("\n\n")}\n\nNew question: ` : "") + turns.at(-1).content;
export function fill(template, { system, turns }, model = "") {
  const put = { question: asOne(turns), instructions: system, model };
  const text = String(template || "").replace(/\{\{(question|instructions|model)\}\}/g, (_, k) => inJson(put[k]));
  if (parse(text) === undefined) throw bad("What to send isn't valid JSON. Keep {{question}} inside quotes.");
  return text;
}
/** What is at "choices.0.message.content" in an answer. With no path, the usual places are tried. */
export function dig(j, path) {
  if (path) return path.split(".").reduce((v, k) => (v == null ? v : Object.hasOwn(Object(v), k) ? v[k] : undefined), j);
  if (Array.isArray(j)) return dig(j[0], "");
  if (typeof j === "string") return j;
  for (const s of Object.values(STYLES)) { const { text } = s.read(j); if (text) return text; }
  for (const k of ["answer", "output", "response", "reply", "text", "result", "message", "content", "data"]) if (j?.[k]) { const v = dig(j[k], ""); if (typeof v === "string" && v) return v; }
  return undefined;
}
// Agent2Agent: versions up to 0.3 and version 1.0 name things differently. An agent says so when it doesn't
// know a name, and then the other is tried.
const CARDS = ["/.well-known/agent-card.json", "/.well-known/agent.json"];
const TALKS = [
  { send: "message/send", get: "tasks/get", headers: {}, message: (text) => ({ message: { role: "user", parts: [{ kind: "text", text }], messageId: crypto.randomUUID() }, configuration: { acceptedOutputModes: ["text", "text/plain"], blocking: true } }) },
  { send: "SendMessage", get: "GetTask", headers: { "A2A-Version": "1.0" }, message: (text) => ({ message: { role: "ROLE_USER", parts: [{ text }], messageId: crypto.randomUUID() } }) },
];
async function askAgent(bot, { system, turns }, { key, id, wait, signal }) {
  const until = Date.now() + wait * 1000, text = (parts) => (Array.isArray(parts) ? parts.map((p) => (typeof p?.text === "string" ? p.text : "")).join("") : "");
  const call = async (t, method, params) => {
    const raw = await send(bot.url, { method: "POST", headers: { ...STYLES.chat.headers, ...t.headers }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), key, id, signal, wait: Math.max(5, Math.round((until - Date.now()) / 1000)) }), j = parse(raw);
    if (!j?.result) throw Object.assign(whyNot(0, raw), { code: j?.error?.code });
    return j.result.task || j.result.message || j.result;
  };
  let how = TALKS[0], got;
  try { got = await call(how, how.send, how.message(`${system}\n\n${asOne(turns)}`)); } catch (e) {
    if (e.code ? ![-32601, -32009].includes(e.code) : ![400, 404, 405].includes(e.status)) throw e;
    how = TALKS[1];
    got = await call(how, how.send, how.message(`${system}\n\n${asOne(turns)}`)).catch(() => { throw e; });
  }
  const state = () => String(got?.status?.state || "").toLowerCase().replace(/^task_state_/, "").replaceAll("_", "-");
  while (["submitted", "working"].includes(state()) && got.id) {
    if (Date.now() > until) throw bad("The bot took too long to answer.", 408);
    await new Promise((r) => setTimeout(r, 2000));
    got = await call(how, how.get, { id: got.id });
  }
  const said = text(got.parts) || (Array.isArray(got.artifacts) ? got.artifacts.map((a) => text(a?.parts)).filter(Boolean).join("\n\n") : "") || text(got.status?.message?.parts);
  if (["failed", "rejected", "canceled", "auth-required"].includes(state())) throw bad(`The bot couldn't finish.${quote(said)}`);
  if (!said.trim()) throw bad("The bot sent back an empty answer.");
  return { text: said, cut: false };
}
async function talk(bot, question, { key = "", wait, signal }) {
  const how = { key, id: bot.hasKey ? bot.id : null, wait, signal };
  if (bot.style === "agent") return askAgent(bot, question, how);
  if (bot.style === "own") {
    const at = bot.header.indexOf(":"), headers = at > 0 ? { [bot.header.slice(0, at).trim()]: bot.header.slice(at + 1).trim() } : {};
    const raw = await send(bot.url, { method: "POST", headers, body: fill(bot.body, question, bot.model), ...how }), j = parse(raw);
    const got = j === undefined ? raw : dig(j, bot.path), text = typeof got === "string" ? got : words(got);
    if (!text.trim()) throw bad(bot.path ? `The bot answered, but there is no text at “${bot.path}”.` : "The bot answered, but I couldn't find the text in it. Say where it is under Where the answer is.");
    return { text, cut: false };
  }
  const s = STYLES[bot.style], raw = await send(join(bot.url, s.path), { method: "POST", headers: { ...s.headers, ...s.always }, body: JSON.stringify(s.body(bot, question)), ...how });
  const j = parse(raw);
  if (j === undefined) throw bad("The bot's answer couldn't be read.");
  if (j?.error) throw whyNot(0, raw);
  const { text, cut, no } = s.read(j);
  if (!text.trim()) throw bad(no ? `The bot declined to answer. ${no}` : cut ? "The bot ran out of room before it said anything. Ask for something shorter, or pick another model." : "The bot sent back an empty answer.");
  return { text, cut };
}

/** talk(), and when a "chat" address doesn't take the question, the newer way is tried and kept. A bot that did
 * take it, but declined or had nothing to say, isn't asked twice. */
async function reach(bot, question, options) {
  try { return await talk(bot, question, options); } catch (e) {
    if (bot.style !== "chat" || ![400, 404, 405, 410].includes(e.status)) throw e;
    const got = await talk({ ...bot, style: "responses" }, question, options).catch(() => { throw e; });
    bot.style = "responses";
    return got;
  }
}

// A question or a test can be called off, by the name the screen gave it.
const running = new Map();
export const stop = (job) => running.get(job)?.abort();
async function during(job, work) {
  const off = new AbortController();
  if (job) running.set(job, off);
  try { return await work(off.signal); } finally { running.delete(job); }
}

// ---------- what is saved ----------
export const list = () => files.readJson(FILE, []);
const clip = (v, n) => String(v ?? "").trim().slice(0, n);
function clean(input) {
  const style = Object.hasOwn(STYLES, input.style) || ["own", "agent"].includes(input.style) ? input.style : "chat", own = style === "own", agent = style === "agent", url = tidy(input.url, own || agent), model = clip(input.model, 200);
  const bot = { name: clip(input.name, 40) || (agent && model.slice(0, 40)) || new URL(url).hostname, url, style, model };
  if (!own && !agent && !model) throw bad("Pick a model first.");
  if (!own) return { ...bot, ...(input.most > 0 ? { most: Math.floor(input.most) } : {}) };
  const header = clip(input.header, 300);
  if (header && !(/^[A-Za-z0-9-]+\s*:\s*\S/.test(header) && header.includes("{{key}}"))) throw bad("Write the key's header like this: Authorization: Bearer {{key}}. The key itself goes in its own box, which keeps it out of the app's files.");
  return { ...bot, header, body: clip(input.body, 20000), path: clip(input.path, 200) };
}
// The password store answers in plain words, not with an Error.
const inStore = (work) => work.catch((e) => { throw bad(String(e?.message || e)); });
/** Sends one short question first, so a bot is only saved once it has answered. */
export const save = (input, job) => during(job, async (signal) => {
  const old = input.id ? list().find((b) => b.id === input.id) : null, bot = clean(input), key = String(input.key || "").trim();
  const moved = old && originOf(old.url) !== originOf(bot.url);
  if (/[\r\n\0]/.test(key)) throw bad("That key has a line break in it. Copy it again.");
  bot.id = old?.id || crypto.randomUUID();
  bot.hasKey = Boolean(key || (old?.hasKey && !moved)); // a saved key is only ever sent to the address it was saved with
  await reach(bot, { system: "You are being tested. Answer with one word.", turns: [{ role: "user", content: "Say OK." }] }, { key, wait: bot.style === "agent" ? WAIT.agent : WAIT.test, signal });
  if (key) await inStore(secrets.save(bot.id, originOf(bot.url), key));
  else if (old?.hasKey && !bot.hasKey) await inStore(secrets.remove(bot.id));
  files.writeJson(FILE, old ? list().map((b) => (b.id === bot.id ? bot : b)) : [...list(), bot]);
  return bot;
});
export async function remove(id) {
  const bot = list().find((b) => b.id === id);
  if (!bot) return;
  if (bot.hasKey) await inStore(secrets.remove(id));
  files.writeJson(FILE, list().filter((b) => b.id !== id));
}
/** question: { system, turns: [{ role, content }] }, ending with the person's own words. */
export async function ask(id, question, job) {
  const bot = list().find((b) => b.id === id);
  if (!bot) throw bad("That bot has been removed.");
  const was = bot.style, got = await during(job, (signal) => reach(bot, question, { wait: WAIT.ask, signal }));
  if (bot.style !== was) files.writeJson(FILE, list().map((b) => (b.id === id ? { ...b, style: bot.style } : b)));
  return got;
}
