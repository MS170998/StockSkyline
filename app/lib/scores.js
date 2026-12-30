// Ratios from a company's yearly accounts, five scores that rank it against every other NSE share, and
// the share described in plain sentences. Pure sums on published figures: nothing here is an opinion.
import { rupees } from "./india.js";

const days = (row) => Object.keys(row || {}).sort();
const last = (row) => row?.[days(row).at(-1)] ?? null;
const r2 = (v) => (Number.isFinite(v) ? +v.toFixed(2) : null);
const growth = (row) => { const k = days(row), a = row?.[k.at(-1)], b = row?.[k.at(-2)]; return k.length > 1 && b > 0 ? r2((a / b - 1) * 100) : null; };
// Yearly rate over the last three years. A loss at either end has no meaningful rate.
const yearly = (row) => { const k = days(row).slice(-4), a = row?.[k.at(-1)], b = row?.[k[0]]; return k.length > 2 && a > 0 && b > 0 ? r2(((a / b) ** (1 / (k.length - 1)) - 1) * 100) : null; };

/** y: { NetIncome: { "2026-03-31": 5e9, … }, … } as company.js reads it. */
export function ratios(y, currency = "INR") {
  const profit = last(y.NetIncome), sales = last(y.OperatingRevenue), own = last(y.StockholdersEquity), debt = last(y.TotalDebt), cash = last(y.OperatingCashFlow);
  if (profit == null && sales == null) return null;
  const has = own > 0 && profit != null;
  return { year: days(y.NetIncome || y.OperatingRevenue).at(-1), roe: has ? r2((profit / own) * 100) : null, debt: own > 0 && debt != null ? r2(debt / own) : null, margin: sales > 0 && profit != null ? r2((profit / sales) * 100) : null,
    sales: growth(y.OperatingRevenue), profit: growth(y.NetIncome), sales3: yearly(y.OperatingRevenue), profit3: yearly(y.NetIncome), cash: profit > 0 && cash != null ? r2(cash / profit) : null, own: currency === "INR" ? own : null, under: own <= 0 };
}

export const SCORES = [["quality", "Quality", "Return on equity, profit margin, debt and cash earned"], ["value", "Value", "Price against yearly profit and book value. High means cheaper"], ["growth", "Growth", "Sales and profit growth, last year and over three years"], ["rs", "Momentum", "Return over 1, 3 and 6 months"], ["calm", "Low risk", "How small its price swings are, alone and against the Nifty"]];
// 1 for the lowest value, 99 for the highest. `up` false turns it round.
function rank(rows, get, up = true) {
  const list = rows.map((r) => [r, get(r)]).filter(([, v]) => Number.isFinite(v)).sort((a, b) => (up ? 1 : -1) * (a[1] - b[1])), out = new Map(), n = list.length;
  for (let i = 0; i < n;) { let j = i; while (j < n && list[j][1] === list[i][1]) j++; for (let k = i; k < j; k++) out.set(list[k][0], Math.max(1, Math.min(99, Math.round((((i + j + 1) / 2 / n) * 99))))); i = j; }
  return out;
}
const lender = (r) => /financial/i.test(r.sec || ""); // debt is what a bank works with, so it isn't counted against one
/** Adds quality, value, growth and calm to each row. A share without enough figures gets no score. */
export function score(rows) {
  const parts = {
    quality: [2, rank(rows, (r) => (r.under ? -1e6 : r.roe)), rank(rows, (r) => r.margin), rank(rows, (r) => (lender(r) ? null : r.debt), false), rank(rows, (r) => (lender(r) ? null : r.cash))],
    value: [1, rank(rows, (r) => (r.pe > 0 ? 1 / r.pe : r.loss ? -1 : null)), rank(rows, (r) => (r.pb > 0 ? 1 / r.pb : null))],
    growth: [2, rank(rows, (r) => r.salesgrowth), rank(rows, (r) => r.profitgrowth), rank(rows, (r) => r.sales3), rank(rows, (r) => r.profit3)],
    calm: [1, rank(rows, (r) => r.vol, false), rank(rows, (r) => (r.beta == null ? null : Math.abs(r.beta)), false)],
  };
  for (const [key, [least, ...maps]] of Object.entries(parts)) {
    const mean = new Map();
    for (const r of rows) { const v = maps.map((m) => m.get(r)).filter((x) => x != null); if (v.length >= least) mean.set(r, v.reduce((a, b) => a + b, 0) / v.length); }
    const final = rank(rows, (r) => mean.get(r));
    for (const r of rows) r[key] = final.get(r) ?? null;
  }
}

// ---------- a share in plain sentences ----------
const n1 = (v) => String(+Math.abs(v).toFixed(Math.abs(v) < 10 ? 1 : 0));
/** r: the scanner's row. Every sentence is a figure read out, and one with no figure is left out. */
export function inWords(r, name) {
  if (!r || r.k !== "stock") return [];
  const out = [], size = r.cap > 1e12 ? "a very large" : r.cap > 3e11 ? "a large" : r.cap > 5e10 ? "a mid-sized" : "a small";
  if (r.cap) out.push(`${name} is ${size} company worth ${rupees(r.cap)}${r.sec ? `, in ${r.sec.toLowerCase()}` : ""}.`);
  if (r.r63 != null) out.push(`The price is ${r.r63 >= 0 ? "up" : "down"} ${n1(r.r63)}% in three months${r.fhi != null ? (r.fhi > -1 ? ", and at or near its highest in a year" : `, and ${n1(r.fhi)}% under its highest in a year`) : ""}.`);
  if (r.roe != null) out.push(r.roe >= 0 ? `Last year it earned ₹${n1(r.roe)} for every ₹100 its owners have in the company${r.debt != null && !lender(r) ? (r.debt < 0.05 ? ", with almost no debt" : `, and it owes ₹${n1(r.debt * 100)} for every ₹100 of theirs`) : ""}.` : `It lost money last year${r.debt != null && !lender(r) && r.debt >= 0.05 ? `, and owes ₹${n1(r.debt * 100)} for every ₹100 its owners have in it` : ""}.`);
  else if (r.under) out.push("It owes more than everything it owns is worth.");
  const grew = (v) => `${v >= 0 ? "grew" : "fell"} ${n1(v)}%`;
  if (r.salesgrowth != null) out.push(`Sales ${grew(r.salesgrowth)}${r.profitgrowth != null ? ` and profit ${grew(r.profitgrowth)}` : ""} in the last full year.`);
  return out;
}
