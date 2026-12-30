// What the Indian-market pages ask for: the overview, the scanner, one share, options and news.
import * as india from "./market.js";
import * as live from "./live.js";
import * as upstox from "./upstox.js";
import * as company from "../company.js";
import { parseQuery, FROM_ACCOUNTS } from "../../lib/scan-query.js";
import { INDICES } from "./indices.js";
import { istDay } from "./archive.js";
import { cached, economicCalendar, getCandles, getQuotes } from "../providers.js";

const bad = (status, message) => Object.assign(new Error(message), { status });
const need = () => {
  if (!india.store.ready) throw bad(503, india.store.error || `Getting the market ready: ${india.store.progress.step.toLowerCase()}`);
};

// NSE's daily file has every NSE index; the Sensex belongs to BSE, so its card comes from its chart.
async function withSensex(o) {
  const i = o.indices.findIndex((x) => x.s === "BSE:SENSEX");
  if (i < 0 || o.indices[i].p) return o;
  try {
    const [{ candles: c }, { "BSE:SENSEX": q = {} }] = await Promise.all([getCandles("BSE:SENSEX", "1D", 90), getQuotes(["BSE:SENSEX"])]), b = c.at(-1);
    const back = (n) => (c.length > n ? +((b.close / c.at(-1 - n).close - 1) * 100).toFixed(2) : null);
    const indices = [...o.indices];
    indices[i] = { ...indices[i], p: +(q.price ?? b.close).toFixed(2), chg: +(q.changePct ?? back(1)).toFixed(2), o: b.open, h: b.high, l: b.low, r5: back(5), r21: back(21), r63: back(63), sp: c.slice(-30).map((x) => x.close) };
    return { ...o, indices };
  } catch { return o; }
}

export const status = () => ({ ...india.status(), live: live.status() });

export async function market() {
  need();
  const o = await withSensex(india.overview()), snap = await live.snapshot();
  if (!snap) return { ...o, live: false };
  // While the market trades, today's prices replace yesterday's close in the cards and movers.
  const main = live.overlay(india.store.rows.filter((r) => r.ex === "NSE" && r.k === "stock" && snap.map.has(r.s)), snap.map).filter((r) => r.to >= 5e7);
  const top = (key, dir) => [...main].sort((a, b) => dir * (a[key] - b[key])).slice(0, 10);
  // The free source's answer for many shares at once can be minutes old, so the main indices are asked for by themselves.
  const main4 = await getQuotes(INDICES.filter((i) => i.group === "headline").map((i) => i.id)).catch(() => ({}));
  return { ...o, live: true, at: snap.at, covered: main.length,
    indices: o.indices.map((i) => { const q = main4[i.s], l = q?.price ? { ...snap.map.get(i.s), price: q.price, changePct: q.changePct } : snap.map.get(i.s); return l ? { ...i, p: l.price, chg: +(l.changePct ?? 0).toFixed(2), h: l.high ?? i.h, l: l.low ?? i.l } : { ...i, old: true }; }),
    sectors: india.sectorTable(main),
    movers: { ...o.movers, up: top("chg", -1), down: top("chg", 1), busy: top("to", -1) },
    now: { up: main.filter((r) => r.chg > 0).length, down: main.filter((r) => r.chg < 0).length } };
}

const listed = (ex) => india.store.rows.filter((r) => r.ex === ex && (ex === "NSE" || !r.tw)); // on BSE, only shares NSE doesn't have
export async function scan(ex = "NSE") {
  need();
  let rows = listed(ex);
  const snap = ex === "NSE" ? await live.snapshot() : null;
  // Without Upstox the busiest few hundred are live. Yesterday's move must not pass for today's on the rest.
  if (snap) rows = live.overlay(rows, snap.map).map((r) => (r.live ? r : { ...r, chg: null, gap: null }));
  return { covered: snap ? rows.filter((r) => r.live).length : 0, total: rows.length, day: ex === "NSE" ? india.store.day : india.store.bseDay, live: !!snap, accounts: india.status().accounts, history: india.store.days[ex.toLowerCase()].length, members: Object.fromEntries(Object.entries(india.store.members).map(([k, v]) => [k, [...v]])), rows };
}

/** The scanner's rows for these shares, in the same order, at the price the scanner shows. */
export async function rowsOf(ids) {
  const by = new Map();
  for (const ex of ["NSE", "BSE"]) if (ids.some((id) => id.startsWith(`${ex}:`))) for (const r of (await scan(ex)).rows) by.set(r.s, r);
  return ids.map((id) => by.get(id)).filter(Boolean);
}

// When each share in a scan joined it: the first day of the unbroken run up to the last close. Worked out
// from the price history, so it is right even for days the app was closed.
const LOOK_BACK = 40;
export async function since(q, ex = "NSE") {
  need();
  const test = parseQuery(q), days = india.store.days[ex.toLowerCase()], runs = {};
  if (["oic", "pcr"].some((f) => test.uses.has(f))) return { why: "Futures and options figures aren't kept for past days, so this scan can't say when a share joined." };
  let left = listed(ex).filter(test);
  for (const r of left) runs[r.s] = { n: 1, day: days.at(-1), p: r.p };
  const most = Math.min(LOOK_BACK, days.length - 21);
  for (let back = 1; back < most && left.length; back++) {
    const was = days.at(-1 - back);
    left = left.filter((r) => { const old = india.asOf(r, back); if (!old || !test(old)) return false; Object.assign(runs[r.s], { n: back + 1, day: was, p: old.p }); return true; });
    if (back % 5 === 0) await new Promise((r) => setTimeout(r, 0));
  }
  return { day: days.at(-1), most, runs };
}
/** The shares a rule finds right now, on live prices when there are any. */
export async function matches(q) {
  // Shares would seem to join while history or company accounts are still arriving, so wait for them.
  const test = parseQuery(q), { done, total } = india.status().accounts;
  if (!india.store.settled || (done < total && FROM_ACCOUNTS.some((f) => test.uses.has(f)))) throw bad(503, "The market files are still loading");
  const { rows, day, live: on } = await scan();
  return { on: on ? new Date(Date.now() + 19800e3).toISOString().slice(0, 10) : day, found: rows.filter((r) => r.k === "stock" && test(r)).map((r) => ({ s: r.s, t: r.t, p: r.p })) };
}

export async function stock(symbol) {
  const id = india.lookup(symbol) || symbol, s = india.stock(id);
  if (!s) throw bad(404, `No details for ${String(symbol).slice(0, 40)}`);
  if (s.kind === "index" || !s.row || !live.newer()) return s;
  // While the market trades, returns and ratios follow the price, the same as in the scanner.
  const now = new Map(Object.entries(await getQuotes([s.row.s, ...s.peers.map((p) => p.s)]).catch(() => ({}))));
  return { ...s, row: live.overlay([s.row], now)[0], peers: live.overlay(s.peers, now) };
}

/** Sector paths against one of NSE's indexes, and the indexes to choose from. */
export function rotation(against = "Nifty 50") {
  need();
  const names = Object.fromEntries(INDICES.filter((i) => i.nse && /^(NSE:NIFTY|NSE:NIFTY500|NSE:NIFTYNXT50|NSE:MIDCAP100|NSE:SMALLCAP100)$/.test(i.id)).map((i) => [i.nse, i.name]));
  return { days: india.store.days.nse, against: names[against] ? against : "Nifty 50", choices: Object.entries(names), rows: india.rotationTable(names[against] ? against : "Nifty 50") };
}
/** Dates ahead and behind: companies, option expiries and the week's economic events, the big ones apart from the rest. */
export async function events() {
  need();
  const economy = (await economicCalendar().catch(() => [])).map((e) => ({ kind: e.impact === "High" ? "economy" : "minor", day: istDay(Date.parse(e.date)), title: `${WHERE[e.country] || e.country}: ${e.title}`, what: `${new Date(e.date).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" })} India time${e.forecast ? `. Expected ${e.forecast}` : ""}${e.previous ? `${e.forecast ? "," : "."} last time ${e.previous}` : ""}` }));
  // On each day: what moves the whole market, then companies by size, with routine board meetings last.
  const place = (e) => (["expiry", "economy"].includes(e.kind) ? 0 : e.kind === "minor" ? 3 : e.kind === "other" ? 2 : 1);
  return { today: istDay(), events: [...india.events(), ...economy].sort((a, b) => a.day.localeCompare(b.day) || place(a) - place(b) || (b.cap || 0) - (a.cap || 0)) };
}
const WHERE = { USD: "US", EUR: "Euro area", GBP: "UK", JPY: "Japan", CNY: "China", CAD: "Canada", AUD: "Australia", NZD: "New Zealand", CHF: "Switzerland", INR: "India" };

export function optionNames() {
  need();
  return india.optionNames();
}

export async function options(name = "NIFTY", expiry) {
  need();
  const t = String(name).toUpperCase(), o = india.options(t);
  // The options file arrives a little after the share files. Until then nobody knows what has options.
  if (!o && !india.store.fo) throw bad(503, "Option prices are still loading. Try again in a moment.");
  if (!o) throw bad(404, `${t.slice(0, 30)} has no futures or options on NSE.`);
  const expiries = Object.keys(o.ch), x = expiries.includes(expiry) ? expiry : expiries[0];
  const id = india.lookup(t) || `NSE:${t}`;
  const out = { t, id, name: india.nameOf(id) || t, kind: o.kind, day: o.day, spot: o.spot, lot: o.lot, fut: o.fut, expiries, x, rows: o.ch[x], source: "eod",
    totals: expiries.map((e) => { let c = 0, pu = 0; for (const r of o.ch[e]) { c += r[3]; pu += r[8]; } return { x: e, c, p: pu }; }) };
  const key = upstox.token() && india.upstoxKey(id);
  if (key) try {
    const l = await cached(`chain:${key}:${x}`, 5000, () => upstox.chain(key, x));
    if (l.rows.length) Object.assign(out, { rows: l.rows, spot: l.spot || out.spot, source: "live", at: Date.now() });
  } catch (e) { out.liveError = e.message; }
  return out;
}

export const news = () => cached("news:market-in", 5 * 60e3, company.marketNews);

// Your own Upstox token. It is tried first, so a wrong one is never saved.
export async function saveToken(text) {
  const t = String(text || "").trim().replace(/^Bearer\s+/i, "");
  if (!/^[\w.\-]{20,4000}$/.test(t)) throw bad(400, "That doesn't look like an Upstox token. Copy the whole Analytics Token and paste it again.");
  try {
    await upstox.check(t);
  } catch (e) {
    throw bad(400, e.status === 401 ? "Upstox didn't accept this token. Make a new Analytics Token and paste it again." : `Couldn't check the token with Upstox: ${e.message}`);
  }
  return useToken(t);
}
export const removeToken = () => useToken(null);
function useToken(t) {
  upstox.saveToken(t);
  live.reconnect();
  return live.status();
}
