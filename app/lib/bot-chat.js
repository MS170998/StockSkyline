// What a bot is told, and what is taken from its answer. A bot's answer is text from outside: nothing in it
// is ever run, and only lines, zones, notes, price alerts and strategy rules that pass every check here can
// reach the chart, and only when the person presses Add.
import { OPS, conditionFn } from "./backtest.js";
import { BY_ID } from "./indicators.js";

// ---------- what is sent ----------
const RULES = `You help a person study a price chart inside a desktop app.
Answer in plain, everyday words and keep it short, under 200 words unless they ask for more. Say what the prices show, and what would prove that reading wrong.
Don't tell them to buy, sell or hold, and don't promise what happens next. Use only the figures given to you, and say so when they aren't enough.`;
const LAYOUT = `If something is worth marking on the chart, end your answer with one block like this. Leave out the parts you don't need, and leave out the block when there is nothing to mark.
\`\`\`json
{"chart":[
{"type":"line","price":123.4,"label":"Support"},
{"type":"zone","from":120,"to":122,"since":"time of a bar","label":"Buyers came in here"},
{"type":"trend","points":[{"time":"time of a bar","price":118},{"time":"time of a later bar","price":125}],"label":"Rising lows"},
{"type":"note","time":"time of a bar","price":130,"label":"Gap"}],
"alerts":[{"price":126,"when":"above","say":"Back above the old high"}]}
\`\`\`
Copy times exactly as they are written in the bars. "when" is "above", "below" or "crosses". Mark 8 things at most, with labels of a few words. The person decides what to keep.`;
const TESTED = ["ema", "sma", "rsi", "macd", "bb", "supertrend", "atr", "adx", "stoch", "vwap", "donchian"];
const about = (id) => { const d = BY_ID[id], p = d.inputs.filter((i) => i.type === "int" || i.type === "float").map((i) => `${i.key} ${i.default}`).join(", "); return `${id} (${p || "no settings"}) gives ${outputs(d).join(", ")}`; };
const strategyPart = () => `If they want a strategy, add "strategy" to that block. The app tests it on past prices:
"strategy":{"indicators":{"fast":{"id":"ema","params":{"length":9}},"slow":{"id":"ema","params":{"length":21}}},"entryLong":[{"left":"fast","op":"crossesAbove","right":"slow"}],"exitLong":[{"left":"fast","op":"crossesBelow","right":"slow"}],"stopLossPct":5,"takeProfitPct":0}
Every rule in a list must be true. "op" is one of ${OPS.join(" ")}. "left" and "right" are a number, open, high, low, close, volume, an indicator's name, or name.output. There are also entryShort and exitShort.
Indicators: ${TESTED.filter((id) => BY_ID[id]).map(about).join("; ")}.`;
const wantsRules = (text) => /strateg|back ?test|\brules?\b|\bentry\b|\bexit\b|buy when|sell when/i.test(text);
const short = (v) => (Number.isFinite(v) ? String(Number(v.toPrecision(7))) : "");

/** One short label per bar, "2026-12-30" or "2026-12-30 09:15". They sort like the bars do. */
export function labels(bars, { daily, utc }) {
  const two = (n) => String(n).padStart(2, "0");
  return bars.map((b) => {
    const d = new Date(b.time * 1000);
    if (daily) return d.toISOString().slice(0, 10);
    return utc ? d.toISOString().slice(0, 16).replace("T", " ") : `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
  });
}
/** The chart in words and figures. `count` bars, or 0 to send no prices at all. */
export function describe({ name, symbol, tf, bars, times, indicators = [], count }) {
  const head = `Chart: ${name} (${symbol}), ${tf} bars.`;
  if (!count || !bars.length) return `${head} The person chose not to send any prices.`;
  const from = Math.max(0, bars.length - count);
  return [
    `${head} Latest price ${short(bars.at(-1).close)}.`,
    indicators.length ? `On the chart now: ${indicators.map((i) => `${i.name} = ${i.values.map(([k, v]) => `${k ? `${k} ` : ""}${short(v)}`).join(", ")}`).join("; ")}.` : "",
    `The last ${bars.length - from} bars, oldest first: time,open,high,low,close,volume`,
    ...bars.slice(from).map((b, i) => [times[from + i], short(b.open), short(b.high), short(b.low), short(b.close), Math.round(b.volume || 0)].join(",")),
  ].filter(Boolean).join("\n");
}
/** The whole question. Earlier turns go along as plain words, without their old prices. `about` names the chart an
 * earlier question was asked on, so a bot doesn't take one share's levels for another's. */
export function question(chart, turns) {
  const last = turns.at(-1).content, before = turns.slice(0, -1).slice(-8).map(({ role, content, about }) => ({ role, content: about ? `About ${about}: ${content}` : content }));
  while (before.length && before[0].role !== "user") before.shift();
  return { system: [RULES, LAYOUT, wantsRules(turns.map((t) => t.content).join(" ")) ? strategyPart() : ""].filter(Boolean).join("\n\n"), turns: [...before, { role: "user", content: `${chart}\n\nQuestion: ${last}` }] };
}

// ---------- what comes back ----------
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const words = (v, n = 60) => (typeof v === "string" || typeof v === "number" ? String(v).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim().slice(0, n) : "");
const number = (v) => { const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(/[,\s₹$€£]/g, "")) : NaN; return Number.isFinite(n) ? n : NaN; };
const outputs = (d) => [...d.outputs.map((o) => o.key), ...(d.id === "supertrend" ? ["direction"] : [])];
const KNOWN = ["chart", "alerts", "strategy"];

/** Takes the blocks out of an answer. Agents that work in steps can send several, now and then the same one twice. */
function cutOut(text) {
  let found = null;
  const keep = (raw) => {
    let j;
    try { j = JSON.parse(raw); } catch { return false; }
    if (!isObject(j) || !KNOWN.some((k) => k in j)) return false;
    const had = found || { chart: [], alerts: [], strategies: [] }, fresh = (old, more) => { const seen = new Set(old.map((x) => JSON.stringify(x))); return [...old, ...more.filter((x) => !seen.has(JSON.stringify(x)))]; };
    found = { chart: fresh(had.chart, Array.isArray(j.chart) ? j.chart : []), alerts: fresh(had.alerts, Array.isArray(j.alerts) ? j.alerts : []), strategies: fresh(had.strategies, j.strategy ? [j.strategy] : []) };
    return true;
  };
  let rest = text.replace(/```[a-z]*\s*\n?([\s\S]*?)```/gi, (all, inside) => (keep(inside) ? "" : all));
  // Some bots leave the fence off, or never close it.
  if (!found) {
    const at = rest.search(/(```[a-z]*\s*)?\{\s*"(chart|alerts|strategy)"/i);
    if (at >= 0) { const start = rest.indexOf("{", at), end = rest.lastIndexOf("}"); if (end > start && keep(rest.slice(start, end + 1))) rest = rest.slice(0, at) + rest.slice(end + 1).replace(/^\s*```/, ""); }
  }
  return { block: found, rest: rest.trim() };
}

const PRICES = ["open", "high", "low", "close", "volume", "hl2", "hlc3", "ohlc4"];
/** The strategy with only what the tester knows, or null when it can't be used as it was meant. */
export function safeStrategy(s, bars) {
  if (!isObject(s)) return null;
  const indicators = {};
  for (const [key, spec] of Object.entries(isObject(s.indicators) ? s.indicators : {}).slice(0, 12)) {
    const id = String(spec?.id || ""), def = Object.hasOwn(BY_ID, id) ? BY_ID[id] : null;
    if (!def || !/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(key) || PRICES.includes(key)) return null;
    const params = {};
    for (const i of def.inputs || []) {
      const v = Object.hasOwn(Object(spec.params), i.key) ? spec.params[i.key] : undefined;
      if (v === undefined) continue;
      if (i.type === "int" || i.type === "float") {
        const n = number(v), low = i.min ?? (i.type === "int" ? 1 : 0), high = Math.min(i.max ?? 500, 500);
        if (!(n >= low && n <= high)) return null;
        params[i.key] = i.type === "int" ? Math.round(n) : n;
      } else if (i.type === "source" && PRICES.includes(v)) params[i.key] = v;
    }
    indicators[key] = { id, params };
  }
  const side = (v) => {
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    if (typeof v !== "string") return null;
    if (v.trim() && Number.isFinite(Number(v))) return Number(v);
    if (PRICES.includes(v)) return v;
    const [key, out, more] = v.split(".");
    if (more !== undefined || !Object.hasOwn(indicators, key)) return null;
    const have = outputs(BY_ID[indicators[key].id]);
    return out === undefined ? `${key}.${have[0]}` : have.includes(out) ? v : null;
  };
  const strategy = { indicators };
  for (const k of ["entryLong", "exitLong", "entryShort", "exitShort"]) {
    strategy[k] = [];
    for (const r of Array.isArray(s[k]) ? s[k] : []) {
      const left = side(r?.left), right = side(r?.right);
      // Dropping one rule would test something the bot never described, so the whole strategy goes.
      if (left === null || right === null || !OPS.includes(r.op) || strategy[k].length >= 6) return null;
      strategy[k].push({ left, op: r.op, right });
    }
  }
  for (const k of ["stopLossPct", "takeProfitPct", "trailingStopPct"]) { const n = number(s[k]); if (n > 0 && n < 100) strategy[k] = n; }
  const most = number(s.maxBarsInTrade);
  if (most >= 1 && most <= 10000) strategy.maxBarsInTrade = Math.round(most);
  if (s.exitMatch === "any") strategy.exitMatch = "any";
  if (!strategy.entryLong.length && !strategy.entryShort.length) return null;
  try { const make = conditionFn(bars.slice(-600), indicators); for (const k of ["entryLong", "exitLong", "entryShort", "exitShort"]) for (const r of strategy[k]) make(r)(Math.min(bars.length, 600) - 1); } catch { return null; }
  return strategy;
}

/** { text, items, left, said }: the words, what could be added, how many parts weren't usable, and the whole
 * answer without any thinking out loud, to remind the bot of it when the next question is asked. */
export function readAnswer(raw, { bars, times }) {
  const said = String(raw || "").replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, "").replace(/^[\s\S]*?<\/think(?:ing)?>/i, "").trim(), { block, rest } = cutOut(said);
  const items = [];
  let left = 0;
  if (!block || !bars.length) return { text: rest, items, left: block ? 1 : 0, said };
  // Prices far away from anything the chart has shown are slips, such as a missing decimal point.
  const seen = bars.slice(-500), low = Math.min(...seen.map((b) => b.low)), high = Math.max(...seen.map((b) => b.high)), end = bars.at(-1).time;
  const price = (v) => { const n = number(v); return n > 0 && n >= low * 0.5 && n <= high * 2 ? n : null; };
  // The bar with that label, or the last one before it. A time that is still to come has no bar: putting it on the
  // last one would bend the line it belongs to.
  const moment = (label) => Date.parse(label.length > 10 ? `${label.replace(" ", "T")}Z` : label) / 1000, newest = moment(times.at(-1)), step = Math.min(...bars.slice(-10).map((b, i, a) => (i ? b.time - a[i - 1].time : Infinity)));
  const time = (v) => {
    const t = words(v, 40).replace("T", " ").replace(/(:\d\d):\d\d.*$/, "$1").replace(/Z$/, "");
    if (!/^\d{4}-\d\d-\d\d( \d\d:\d\d)?$/.test(t) || moment(t) - newest >= step) return null;
    let a = 0, b = times.length;
    while (a < b) { const m = (a + b) >> 1; if (times[m] <= t || times[m].startsWith(t)) a = m + 1; else b = m; }
    return a ? bars[a - 1].time : null;
  };
  const add = (item) => (item ? items.push(item) : left++);
  const draw = (d) => {
    const label = words(d?.label ?? d?.text), drawing = (type, points, title) => ({ kind: "drawing", title, label, drawing: { type, points, ...(label ? { text: label } : {}) } });
    if (d?.type === "line") { const p = price(d.price); return p && drawing("hline", [{ time: end, price: p }], "Line"); }
    if (d?.type === "zone") { const a = price(d.from), b = price(d.to), since = time(d.since) ?? bars[Math.max(0, bars.length - 60)].time; return a && b && a !== b && drawing("rect", [{ time: since === end ? bars[Math.max(0, bars.length - 60)].time : since, price: Math.max(a, b) }, { time: end, price: Math.min(a, b) }], "Zone"); }
    if (d?.type === "trend") { const pts = (Array.isArray(d.points) ? d.points : []).slice(0, 2).map((x) => ({ time: time(x?.time), price: price(x?.price) })); return pts.length === 2 && pts.every((x) => x.time && x.price) && pts[0].time !== pts[1].time && drawing("trend", pts, "Trend line"); }
    if (d?.type === "note") { const t = time(d.time), p = price(d.price); return t && p && label && drawing("text", [{ time: t, price: p }], "Note"); }
    return null;
  };
  const { chart: marks, alerts: bells, strategies } = block;
  marks.slice(0, 12).forEach((d) => add(draw(d)));
  bells.slice(0, 5).forEach((a) => {
    const p = price(a?.price), op = { above: "crossesAbove", below: "crossesBelow", crosses: "crosses" }[a?.when];
    add(p && op && { kind: "alert", title: "Alert", label: words(a.say, 120), when: a.when, price: p, alert: { left: "close", op, right: p, indicators: {}, trigger: "once", message: words(a.say, 120) } });
  });
  left += Math.max(0, marks.length - 12) + Math.max(0, bells.length - 5);
  strategies.forEach((s) => { const strategy = safeStrategy(s, bars); add(strategy && { kind: "strategy", title: "Strategy", label: "", strategy }); });
  return { text: rest, items, left, said };
}

/** A bot's words as safe HTML: paragraphs, lists, bold and code. Links and pictures stay plain text. */
export function wordsHtml(text, esc) {
  const inline = (s) => esc(s).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
  const out = [];
  let list = null, para = [];
  const endWords = () => { if (para.length) out.push(`<p>${para.map(inline).join("<br>")}</p>`); para = []; };
  const close = () => { endWords(); if (list) out.push(`<${list.tag}${list.from > 1 ? ` start="${list.from}"` : ""}>${list.rows.map((r) => `<li>${r.map(inline).join("<br>")}</li>`).join("")}</${list.tag}>`); list = null; };
  const parts = String(text).split(/```[a-z]*\n?([\s\S]*?)(?:```|$)/i);
  parts.forEach((part, i) => {
    if (i % 2) { close(); if (part.trim()) out.push(`<pre>${esc(part.trim())}</pre>`); return; }
    for (const row of part.split("\n")) {
      const t = row.trim(), bullet = /^[-*•]\s+(.*)$/.exec(t), step = /^(\d{1,9})[.)]\s+(.*)$/.exec(t), title = /^#{1,6}\s+(.*)$/.exec(t);
      if (!t) endWords(); // a list goes on after an empty line
      else if (/^([-*_])\1{2,}$/.test(t)) close();
      else if (title) { close(); out.push(`<h5>${inline(title[1].replace(/\*\*/g, ""))}</h5>`); }
      else if (bullet || step) { const tag = bullet ? "ul" : "ol"; if (para.length || (list && list.tag !== tag)) close(); (list ||= { tag, from: step ? Number(step[1]) : 1, rows: [] }).rows.push([bullet ? bullet[1] : step[2]]); }
      else if (list && /^\s{2,}/.test(row)) list.rows.at(-1).push(t); // more about the same point
      else { if (list) close(); para.push(t); }
    }
  });
  close();
  return out.join("");
}
