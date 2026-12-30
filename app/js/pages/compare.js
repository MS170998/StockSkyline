// Up to four shares side by side: price, size, accounts and scores, with their last six months in one chart.
import { api, ticker } from "../api.js";
import { lines, legend, meter } from "../viz.js";
import { day } from "../details.js";
import { SCORES } from "../../lib/scores.js";
import { rupees, chg, pct, esc, px } from "./kit.js";

export const MOST = 4;
const COLOURS = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)"];
const n = (d, tail = "") => (v) => `${v.toFixed(d)}${tail}`;
// heading, or [label, key, how it is shown, which end is marked: 1 highest, -1 lowest, 0 none]
const LINES = ["Price", ["Price", "p", (v, r) => px(r), 0], ["Today", "chg", (v) => chg(v), 1], ["1 month", "r21", (v) => chg(v, 1), 1], ["3 months", "r63", (v) => chg(v, 1), 1], ["6 months", "r126", (v) => chg(v, 1), 1], ["Under its 52-week high", "fhi", (v) => pct(v, 0), 1], ["Usual daily move", "atr", n(1, "%"), -1], ["Moves with the Nifty (beta)", "beta", n(2), 0],
  "Company", ["Market value", "cap", (v) => rupees(v), 1], ["Price ÷ yearly profit (P/E)", "pe", n(1), -1], ["Price ÷ book value (P/B)", "pb", n(1), -1], ["Return on equity", "roe", n(1, "%"), 1], ["Net profit margin", "margin", n(1, "%"), 1], ["Debt ÷ equity", "debt", n(2), -1], ["Sales growth, last year", "salesgrowth", (v) => chg(v, 1), 1], ["Profit growth, last year", "profitgrowth", (v) => chg(v, 1), 1],
  "Scores, 1 to 99", ...SCORES.map(([k, name]) => [name, k, (v) => meter(v), 1])];

export async function compare(app, ids) {
  const card = app.modal("Compare shares", '<div class="empty">Loading…</div>', { wide: true }), body = card.querySelector(".modal-body");
  card.style.width = "min(860px, 96vw)";
  const got = (await api.indiaRows(ids.slice(0, MOST)).catch(() => [])).map((r) => ({ id: r.s, row: r, sector: r.sec }));
  if (!card.contains(body)) return;
  if (got.length < 2) { body.innerHTML = '<div class="empty"><b>There aren\'t two shares to compare.</b>Pick shares that traded on the last market day.</div>'; return; }
  const cell = ([, key, show, best], r) => {
    const v = r[key], all = got.map((s) => s.row[key]).filter(Number.isFinite);
    if (!Number.isFinite(v)) return '<td class="muted">–</td>';
    const top = best && all.length > 1 && v === (best > 0 ? Math.max(...all) : Math.min(...all)) && Math.max(...all) !== Math.min(...all);
    return `<td>${top ? `<b>${show(v, r)}</b>` : show(v, r)}</td>`;
  };
  body.innerHTML = `<div id="cmpKey"></div><div id="cmpLine"><div class="empty">Loading prices…</div></div>
    <div class="scroll-x"><table class="grid-t cmp"><thead><tr><th class="l"></th>${got.map((s) => `<th><button class="linkish" data-open="${esc(s.id)}">${esc(ticker(s.id))}</button><span class="nm" title="${esc(s.sector || "")}">${esc(s.sector || "")}</span></th>`).join("")}</tr></thead>
    <tbody>${LINES.map((l) => (typeof l === "string" ? `<tr class="head"><td class="l" colspan="${got.length + 1}">${l}</td></tr>` : `<tr><td class="l">${esc(l[0])}</td>${got.map((s) => cell(l, s.row)).join("")}</tr>`)).join("")}</tbody></table></div>
    <p class="note">Bold marks the highest in a row, or the lowest where lower is less costly or calmer. It is a fact about the figure, not a pick. Accounts are for the last full year.</p>`;
  body.onclick = (e) => { const b = e.target.closest("[data-open]"); if (b) { app.closeModal(); app.setSymbol(b.dataset.open); } };
  const series = await Promise.all(got.map((s) => api.candles(s.id, "1D", 126).then((r) => r.candles).catch(() => [])));
  const box = card.querySelector("#cmpLine");
  if (!box) return;
  // Every line starts at 100 on the first day they all traded.
  const by = series.map((c) => new Map(c.map((b) => [b.time, b.close]))), times = [...by[0].keys()].filter((t) => by.every((m) => m.has(t)));
  if (times.length < 5) { box.innerHTML = ""; return; }
  box.innerHTML = "";
  card.querySelector("#cmpKey").innerHTML = `<p class="note" style="margin:0 0 2px">What ₹100 in each became over ${times.length} trading days</p>${legend(got.map((s, i) => [ticker(s.id), COLOURS[i], true]))}`;
  lines(box, { h: 200, x: times.map((t) => new Date(t * 1000).toISOString().slice(0, 10)), xfmt: day, fmt: (v) => v.toFixed(0), series: got.map((s, i) => ({ name: ticker(s.id), color: COLOURS[i], values: times.map((t) => (by[i].get(t) / by[i].get(times[0])) * 100) })) });
}
