// Bots a person adds: any address, any style, keys that stay out of the files, and answers that can't do harm.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import * as files from "../app/bridge/files.js";
import * as secrets from "../app/bridge/secrets.js";
import * as bots from "../app/engine/bots.js";
import { api, esc } from "../app/js/api.js";
import { describe, labels, question, readAnswer, safeStrategy, wordsHtml } from "../app/lib/bot-chat.js";
import { EXAMPLE_STRATEGIES } from "../app/lib/backtest.js";
import { KEY, answerFor, practiceBot } from "./practice-bot.js";

let bot;
const keys = new Map(), real = globalThis.fetch;
before(async () => {
  bot = await practiceBot();
  secrets.connect({ save: async (name, origin, key) => { keys.set(name, { origin, key }); }, remove: async (name) => { keys.delete(name); } });
  // What the Rust side does: puts the saved key in, only for its own address, and follows no redirects.
  globalThis.fetch = (url, { bot: b, headers, ...rest }) => {
    const saved = b.secret && keys.get(b.secret);
    if (saved) assert.equal(saved.origin, new URL(url).origin);
    return real(url, { ...rest, redirect: "manual", headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, saved ? v.replace("{{key}}", saved.key) : v])) });
  };
});
after(() => { globalThis.fetch = real; bot.close(); });

const DAY = 86400, bars = Array.from({ length: 200 }, (_, i) => { const c = 100 + 10 * Math.sin(i / 9); return { time: 1780000000 - (1780000000 % DAY) + i * DAY, open: c - 0.5, high: c + 1, low: c - 1, close: c, volume: 1000 + i }; });
const times = labels(bars, { daily: true }), seen = { bars, times };
const block = (v) => `Words.\n\`\`\`json\n${JSON.stringify(v)}\n\`\`\``;

test("addresses are made whole, and a key never travels over plain http to a stranger", () => {
  const same = { "api.example.com/v1/": "https://api.example.com/v1", "https://api.example.com/v1/chat/completions": "https://api.example.com/v1", "localhost:11434": "http://localhost:11434", "http://192.168.1.9:1234/v1": "http://192.168.1.9:1234/v1" };
  for (const [typed, want] of Object.entries(same)) assert.equal(bots.tidy(typed), want);
  for (const no of ["", "http://example.com/v1", "ftp://example.com", "https://me:pw@example.com", "file:///etc/hosts", "http://localhost.example.com"]) assert.throws(() => bots.tidy(no), undefined, no);
});

test("either common style is found from the address and key alone", async () => {
  const a = await api.findBot({ url: bot.url, key: KEY });
  assert.deepEqual([a.url, a.style, a.models.map((m) => m.id)], [`${bot.url}/v1`, "chat", ["big", "small"]]);
  const b = await api.findBot({ url: `${bot.url}/two/v1`, key: KEY });
  assert.deepEqual([b.style, b.models], ["messages", [{ id: "deep-1", name: "Deep One", most: 4096 }]]);
  await assert.rejects(api.findBot({ url: bot.url, key: "wrong" }), /refused the key.*Wrong key/);
  await assert.rejects(api.findBot({ url: bot.url }), /needs a key/);
  await assert.rejects(api.findBot({ url: `${bot.url}/away/v1`, key: KEY }), /sends you on to another/);
  await assert.rejects(api.findBot({ url: "http://127.0.0.1:9", key: KEY }), /Is the bot running/);
});

test("a bot is saved once it has answered, and its key never touches the app's files", async () => {
  await assert.rejects(api.saveBot({ url: `${bot.url}/v1`, style: "chat", model: "no-credit", key: KEY }), /out of credit/);
  await assert.rejects(api.saveBot({ url: `${bot.url}/v1`, style: "chat", model: "silent", key: KEY }), /empty answer/);
  assert.deepEqual(await api.botList(), []);
  const one = await api.saveBot({ name: "Mine", url: `${bot.url}/v1`, style: "chat", model: "small", key: KEY });
  const two = await api.saveBot({ url: `${bot.url}/two/v1`, style: "messages", model: "deep-1", most: 4096, key: KEY });
  assert.equal(two.name, "127.0.0.1", "no name typed: the address is the name");
  assert.doesNotMatch(files.read(bots.FILE), new RegExp(KEY));
  assert.equal(keys.size, 2);
  const chart = describe({ name: "TEST", symbol: "NSE:TEST", tf: "1D", bars, times, count: 60 });
  for (const b of [one, two]) {
    const got = readAnswer((await api.askBot(b.id, question(chart, [{ role: "user", content: "Levels?" }]))).text, seen);
    assert.deepEqual([got.items.map((i) => i.title), got.left], [["Line", "Zone", "Trend line", "Alert", "Strategy"], 1]);
  }
  assert.equal(bot.seen.at(-1).body.max_tokens, 4096, "never asks for more than the model can write");
  // A new name keeps the key; a new address does not take it along.
  assert.equal((await api.saveBot({ ...one, name: "Renamed" })).hasKey, true);
  const other = await practiceBot();
  await assert.rejects(api.saveBot({ ...one, url: `${other.url}/v1` }), /needs a key/);
  assert.ok(other.seen.every((r) => !r.headers.authorization), "the saved key stayed behind");
  other.close();
  await api.removeBot(one.id); await api.removeBot(two.id);
  assert.deepEqual([await api.botList(), keys.size], [[], 0]);
});

test("a model that only answers the newer way is found out while it is tested", async () => {
  const b = await api.saveBot({ url: `${bot.url}/v1`, style: "chat", model: "new-1", key: KEY });
  assert.equal(b.style, "responses");
  assert.match((await api.askBot(b.id, { system: "s", turns: [{ role: "user", content: "Hi" }] })).text, /no prices/);
  assert.equal(bot.seen.at(-1).body.store, false, "asks the bot not to keep the question");
  await assert.rejects(api.saveBot({ url: `${bot.url}/v1`, style: "chat", model: "no-credit", key: KEY }), /out of credit/);
  await api.removeBot(b.id);
});

test("a saved bot moves to the newer way when the old one is switched off", async () => {
  const b = await api.saveBot({ url: `${bot.url}/v1`, style: "responses", model: "new-1", key: KEY });
  files.writeJson(bots.FILE, [{ ...b, style: "chat" }]);
  assert.match((await api.askBot(b.id, { system: "s", turns: [{ role: "user", content: "Hi" }] })).text, /no prices/);
  assert.equal((await api.botList())[0].style, "responses");
  await api.removeBot(b.id);
});

test("agents with tools of their own are found and asked, old and new", async () => {
  const old = await api.findBot({ url: `${bot.url}/old` });
  assert.deepEqual(old, { url: `${bot.url}/old/`, style: "agent", models: [{ id: "Helper Agent", name: "Helper Agent" }] });
  const a = await api.saveBot({ ...old, model: old.models[0].id });
  assert.equal(a.name, "Helper Agent");
  const chart = describe({ name: "TEST", symbol: "NSE:TEST", tf: "1D", bars, times, count: 60 });
  const got = readAnswer((await api.askBot(a.id, question(chart, [{ role: "user", content: "Levels?" }]))).text, seen);
  assert.equal(got.items.length, 5, "what it marked is found between its steps");
  // The card names another website. Its key must not go there, so only the path is used.
  const next = await api.findBot({ url: `${bot.url}/new/.well-known/agent-card.json`, key: KEY });
  assert.equal(next.url, `${bot.url}/new/rpc`);
  const n = await api.saveBot({ ...next, model: next.models[0].id, key: KEY });
  assert.equal((await api.askBot(n.id, { system: "s", turns: [{ role: "user", content: "Hi" }] })).text, "Ready now.");
  await assert.rejects(api.askBot(n.id, { system: "s", turns: [{ role: "user", content: "fail" }] }), /couldn't finish.*No model set/);
  await api.removeBot(a.id); await api.removeBot(n.id);
});

test("a bot with a style of its own works too", async () => {
  const own = { name: "Own", url: `${bot.url}/own`, style: "own", header: "X-My-Key: {{key}}", key: KEY, body: '{"q":"{{question}}","about":"{{instructions}}"}', path: "result.words" };
  const saved = await api.saveBot(own), ask = (path) => api.askBot(saved.id, { system: "s", turns: [{ role: "user", content: `He said "hi"\n{{model}} \\` }] }, path);
  assert.equal((await ask()).text, `You asked: He said "hi"\n{{model}} \\`, "quotes, new lines and braces arrive as they were");
  await assert.rejects(api.saveBot({ ...own, id: saved.id, path: "result.nope" }), /no text at/);
  await assert.rejects(api.saveBot({ ...own, body: "{{question}}" }), /isn't valid JSON/);
  await api.removeBot(saved.id);
  assert.equal(bots.dig({ answer: { text: "a" } }, ""), "a");
  assert.equal(bots.dig({}, "constructor.name"), undefined);
});

test("only what the person chose is sent", () => {
  const all = describe({ name: "TEST", symbol: "NSE:TEST", tf: "1D", bars, times, count: 60, indicators: [{ name: "RSI 14", values: [["", 55.123456789]] }] });
  assert.equal(all.split("\n").filter((l) => /^\d{4}-/.test(l)).length, 60);
  assert.match(all, /RSI 14 = 55\.12346/);
  const none = describe({ name: "TEST", symbol: "NSE:TEST", tf: "1D", bars, times, count: 0, indicators: [{ name: "RSI 14", values: [["", 55]] }] });
  assert.doesNotMatch(none, /\d{4}-\d\d|55|Latest/);
  const q = question(all, [{ role: "user", content: "one" }, { role: "assistant", content: "two" }, { role: "user", content: "Write a strategy" }]);
  assert.deepEqual(q.turns.map((t) => t.role), ["user", "assistant", "user"]);
  assert.equal(q.turns[0].content, "one", "old prices aren't sent twice");
  assert.match(q.system, /supertrend \(atrLength 10, factor 3\)/);
  assert.doesNotMatch(question(all, [{ role: "user", content: "Explain" }]).system, /supertrend/);
});

test("times go out and come back as the same bars", () => {
  const minutes = bars.slice(0, 50).map((b, i) => ({ ...b, time: 1780000200 + i * 900 }));
  for (const utc of [true, false]) {
    const t = labels(minutes, { daily: false, utc }), at = (time) => readAnswer(block({ chart: [{ type: "note", time, price: 100, label: "x" }] }), { bars: minutes, times: t }).items[0]?.drawing.points[0].time;
    assert.equal(at(t[7]), minutes[7].time);
    assert.equal(at(`${t[7].replace(" ", "T")}:00Z`), minutes[7].time);
    assert.equal(at("1999-01-01"), undefined, "before the chart starts");
    assert.equal(at("soon"), undefined);
  }
});

test("a bad or hostile answer can't reach the chart", () => {
  const items = (v) => readAnswer(typeof v === "string" ? v : block(v), seen).items;
  for (const chart of ["x", [null, 1, "x", {}], [{ type: "line", price: "abc" }], [{ type: "line", price: -5 }], [{ type: "line", price: 1e9 }], [{ type: "zone", from: 100, to: 100 }], [{ type: "trend", points: [{ time: times[3], price: 100 }] }], [{ type: "script", price: 100 }]]) assert.deepEqual(items({ chart }), []);
  assert.deepEqual(items({ alerts: [{ price: 101, when: "maybe" }, { price: 9999, when: "above" }] }), []);
  assert.equal(items({ chart: Array(50).fill({ type: "line", price: 100 }) }).length, 12);
  const [line] = items({ chart: [{ type: "line", price: "1,00.5", label: `a\u202e\n${"b".repeat(200)}`, onclick: "x" }] });
  assert.deepEqual([line.drawing.points[0].price, Object.keys(line.drawing).sort(), line.label.length <= 60, /[\u202e\n]/.test(line.label)], [100.5, ["points", "text", "type"], true, false]);
  // Blocks without a fence, or with one that never closes, still count. Other code stays as words.
  assert.equal(items('Here: {"chart":[{"type":"line","price":100}]}').length, 1);
  assert.equal(items('Here:\n```json\n{"chart":[{"type":"line","price":100}]}').length, 1);
  assert.match(readAnswer('```json\n{"a":1}\n```', seen).text, /"a":1/);
  assert.equal(readAnswer("thinking out loud</think>Done", seen).text, "Done");
  const whole = readAnswer(`<think>hm</think>${block({ chart: [{ type: "line", price: 100 }] })}`, seen);
  assert.deepEqual([whole.text, /hm/.test(whole.said), /"price":100/.test(whole.said)], ["Words.", false, true], "the next question can still speak about what was marked");
  assert.equal(readAnswer("", { bars: [], times: [] }).text, "");
});

test("a strategy is taken whole or not at all", () => {
  for (const s of Object.values(EXAMPLE_STRATEGIES)) assert.ok(safeStrategy(s, bars), JSON.stringify(s));
  const good = { indicators: { a: { id: "ema", params: { length: 9 } } }, entryLong: [{ left: "close", op: ">", right: "a" }] };
  assert.deepEqual(safeStrategy({ ...good, stopLossPct: "5", initialCapital: 1, evil: 1 }, bars), { indicators: good.indicators, entryLong: [{ left: "close", op: ">", right: "a.value" }], exitLong: [], entryShort: [], exitShort: [], stopLossPct: 5 });
  const bad = [null, [], {}, { entryLong: [] }, { ...good, indicators: { a: { id: "nope" } } }, { ...good, indicators: { a: { id: "constructor" } } }, { ...good, indicators: { a: { id: "ema", params: { length: 1e9 } } } }, { ...good, exitLong: [{ left: "close", op: "eval", right: 1 }] }, { ...good, exitLong: [{ left: "b", op: ">", right: 1 }] }, { ...good, exitLong: [{ left: "a.nope", op: ">", right: 1 }] }, { ...good, exitLong: [null] }];
  for (const s of bad) assert.equal(safeStrategy(s, bars), null, JSON.stringify(s));
});

test("a bot's words are shown as text, never as page code", () => {
  const html = wordsHtml(`# Title\n**bold** and \`code\`\n\n1. one\n2. two\n\n<script>x</script> [a](javascript:alert(1))\n\`\`\`js\n<b>raw</b>\n\`\`\``, esc);
  assert.equal(html, "<h5>Title</h5><p><b>bold</b> and <code>code</code></p><ol><li>one</li><li>two</li></ol><p>&lt;script&gt;x&lt;/script&gt; [a](javascript:alert(1))</p><pre>&lt;b&gt;raw&lt;/b&gt;</pre>");
  const all = wordsHtml(readAnswer(answerFor(describe({ name: "T", symbol: "T", tf: "1D", bars, times, count: 60 })), seen).text, esc);
  assert.match(all, /&lt;img src=x/);
  assert.doesNotMatch(all, /<img/);
});
