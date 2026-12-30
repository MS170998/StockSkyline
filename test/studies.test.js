// Scores, shapes, plain-English rules, the strategy report, files people bring in, the calendar and the morning brief.
import { test } from "node:test";
import assert from "node:assert/strict";
import { offline } from "./setup.js";
import { ratios, score, inWords } from "../app/lib/scores.js";
import { findPatterns } from "../app/lib/chart-patterns.js";
import { parseQuery, PRESETS } from "../app/lib/scan-query.js";
import { understandScan } from "../app/lib/plain-scan.js";
import { understandStrategy } from "../app/lib/plain-strategy.js";
import { backtest, streaks, monthly } from "../app/lib/backtest.js";
import { charges } from "../app/lib/charges.js";
import { parseShares } from "../app/lib/broker-files.js";
import { toIcs } from "../app/lib/ics.js";
import { agenda, spots, levels, ladder, spoken } from "../app/lib/morning.js";
offline();
const near = (a, b, e = 1e-3) => assert.ok(Math.abs(a - b) <= e, `${a} is not within ${e} of ${b}`);

test("company ratios come from the accounts, and scores rank each share against the rest", () => {
  const y = { NetIncome: { "2025-03-31": 100, "2026-03-31": 120 }, OperatingRevenue: { "2025-03-31": 1000, "2026-03-31": 1100 }, StockholdersEquity: { "2026-03-31": 600 }, TotalDebt: { "2026-03-31": 300 } };
  const r = ratios(y);
  assert.deepEqual([r.roe, r.debt, r.sales, r.profit], [20, 0.5, 10, 20]);
  near(r.margin, 10.91, 0.01);
  assert.equal(ratios({ ...y, StockholdersEquity: { "2026-03-31": -5 } }).roe, null, "no return on equity when there is no equity");
  const rows = [5, 10, 20, 40].map((roe, i) => ({ t: `S${i}`, k: "stock", sec: "Capital Goods", roe, margin: roe / 2, debt: 1 / roe, cash: 1, pe: 60 - roe, pb: 5, salesgrowth: roe, profitgrowth: roe, vol: 20, beta: 1, atr: 2 }));
  score(rows);
  assert.ok(rows[3].quality > rows[0].quality && rows[3].growth > rows[0].growth && rows[3].value > rows[0].value);
  assert.ok(rows.every((x) => x.quality >= 1 && x.quality <= 99));
  assert.doesNotMatch(inWords({ ...rows[3], cap: 1e12, r63: 5 }, "Example").join(" "), /undefined|NaN|null|\bbuy\b|\bsell\b/);
});

test("a scan in everyday words becomes a rule that works", () => {
  const rule = (t) => understandScan(t).q, has = (t, row, want) => assert.equal(parseQuery(rule(t))(row), want, `${t} → ${rule(t)}`);
  has("midcap companies with high ROE and low debt", { idx: ["midcap 150"], roe: 30, debt: 0.1 }, true);
  has("midcap companies with high ROE and low debt", { idx: ["nifty 50"], roe: 30, debt: 0.1 }, false);
  has("shares with rsi below 30", { rsi: 25 }, true); has("shares with rsi below 30", { rsi: 35 }, false);
  assert.equal(understandScan("purple elephants").q, "");
  for (const p of PRESETS) assert.doesNotThrow(() => parseQuery(p.q), p.id);
});

test("a strategy in everyday words becomes rules for the tester", () => {
  const { strategy } = understandStrategy("Buy when RSI goes below 30, sell when it goes above 60, stop loss 5%");
  assert.equal(strategy.entryLong.length, 1); assert.equal(strategy.exitLong.length, 1); assert.equal(strategy.stopLossPct, 5);
  assert.equal(Number(strategy.entryLong[0].right), 30); assert.equal(Number(strategy.exitLong[0].right), 60);
  const bars = Array.from({ length: 300 }, (_, i) => { const p = 100 + 12 * Math.sin(i / 9); return { time: 1.6e9 + i * 86400, open: p, high: p + 1, low: p - 1, close: p + 0.2, volume: 1000 }; });
  assert.ok(backtest(bars, strategy).trades.length > 2, "the rules trade on a wave");
  assert.equal(understandStrategy("make me rich").strategy, null);
});

test("two equal lows with a rise between them are a double bottom, and a straight line is nothing", () => {
  const path = [[0, 140], [40, 100], [62, 118], [85, 100.5], [100, 116]], c = [];
  for (let k = 1; k < path.length; k++) for (let i = path[k - 1][0]; i < path[k][0]; i++) c.push(path[k - 1][1] + ((path[k][1] - path[k - 1][1]) * (i - path[k - 1][0])) / (path[k][0] - path[k - 1][0]));
  const as = (a) => ({ o: a, h: a.map((v) => v * 1.004), l: a.map((v) => v * 0.996), c: a, v: a.map(() => 1000) });
  assert.ok(findPatterns(as(c)).some((p) => p.id === "double-bottom"));
  assert.deepEqual(findPatterns(as(Array.from({ length: 120 }, (_, i) => 100 + i))), []);
});

test("the strategy report counts streaks, months and Indian charges", () => {
  assert.deepEqual(streaks([5, 3, -1, -2, -4, 6].map((pnl) => ({ pnl }))), { win: 2, loss: 3 });
  const at = (d) => Date.parse(`${d}T00:00:00Z`) / 1000;
  const [a, b] = monthly([["2025-12-01", 100], ["2025-12-31", 110], ["2026-01-30", 99], ["2026-02-27", 121]].map(([d, value]) => ({ time: at(d), value })));
  near(a.months[11], 10); near(a.total, 10); near(b.months[0], -10); near(b.months[1], 22.222); near(b.total, 10); assert.equal(b.months[2], null);
  const bars = [100, 100, 100, 110, 110, 110].map((p, i) => ({ time: at("2026-01-05") + i * 86400, open: p, high: p, low: p, close: p, volume: 1 }));
  const plan = { indicators: {}, entryLong: [{ left: "close", op: "<", right: 105 }], exitLong: [{ left: "close", op: ">", right: 105 }], slippagePct: 0, initialCapital: 100000, positionPct: 100 };
  const [free] = backtest(bars, { ...plan, feePct: 0 }).trades, [paid] = backtest(bars, { ...plan, charges: "delivery" }).trades;
  near(free.pnl - paid.pnl, charges("delivery", 100, 110, paid.qty).total, 0.01);
});

test("a file of shares is read whichever way it is laid out", () => {
  const names = (t) => parseShares(t).map((x) => x.isin || x.symbol);
  assert.deepEqual(names("Instrument,Qty.,Avg. cost\nRELIANCE,10,1200\nINFY-EQ,5,1500"), ["RELIANCE", "INFY"]);
  assert.deepEqual(names("NSE:TCS,NSE:INFY,###Banks,NSE:SBIN"), ["NSE:TCS", "NSE:INFY", "NSE:SBIN"]);
  assert.deepEqual(names("Company Name,Symbol,ISIN Code\n\"ABB India, Ltd.\",ABB,INE117A01022"), ["INE117A01022"]);
  assert.deepEqual(names("Reliance Industries\n500325"), ["RELIANCE INDUSTRIES", "500325"]);
  assert.throws(() => parseShares("1,2\n3,4"), /No shares were found/);
});

test("the calendar file follows the format other calendars read", () => {
  const text = toIcs([{ id: "1", day: "2026-12-31", title: "TCS: Results, and more; " + "x".repeat(90), note: "" }], new Date("2026-12-30T10:00:00Z")), rows = text.split("\r\n");
  assert.ok(rows.includes("DTSTART;VALUE=DATE:20261231") && rows.includes("DTEND;VALUE=DATE:20270101"), "a whole day ends on the next one");
  assert.ok(text.includes("SUMMARY:TCS: Results\\, and more\\;") && rows.every((l) => Buffer.byteLength(l) <= 75));
});

test("the morning brief says today's events and reads figures out properly", () => {
  const e = (day, kind, title, what = "") => ({ day, kind, title, what });
  assert.deepEqual(agenda([e("2026-12-30", "results", "TCS"), e("2026-12-31", "expiry", "SENSEX")], "2026-12-30"), ["1 company reports results today: TCS."]);
  assert.match(agenda([e("2026-12-31", "expiry", "SENSEX")], "2026-12-30")[0], /Nothing is on the calendar today\. The next date is 31 December: SENSEX\./);
  const at = spots(Array.from({ length: 60 }, (_, i) => ({ time: 1.78e9 + i * 86400, open: 100, high: 101 + i, low: 99, close: 100 + i })), null);
  assert.match(levels(at).at(-1), /above its 50-day average/);
  assert.deepEqual(ladder(at).map((r) => r.name), ["20-day high", "Now", "50-day average", "20-day low"]);
  assert.equal(spoken("Up +1.2% to ₹16.5 L Cr, metal −0.8%"), "Up plus 1.2 percent to 16.5 lakh crore rupees, metal minus 0.8 percent");
});

test("a scan alert speaks once for each share that joins", async () => {
  const { joined } = await import("../app/engine/alerts.js"), a = {}, in_ = (...s) => s.map((x) => ({ s: x }));
  assert.deepEqual(joined(a, in_("A"), "d1"), [], "the first look only takes note");
  assert.deepEqual(joined(a, in_("A", "B"), "d1"), in_("B"));
  joined(a, in_("A"), "d1");
  assert.deepEqual(joined(a, in_("A", "B"), "d1"), [], "told once a day");
  joined(a, in_("A"), "d2");
  assert.deepEqual(joined(a, in_("A", "B"), "d2"), in_("B"));
});
