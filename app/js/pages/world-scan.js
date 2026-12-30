// The Scanner for US shares, US funds and coins: filter by the day's figures, then by any indicator.
import { api, fmtPrice, fmtNum } from "../api.js";
import { ruleHtml, bindRules, readRules, compileRules } from "../rules.js";
import { $, opts, groups, longTable, sorted, csv, every, waiting, chg, esc } from "./kit.js";

// The markets here, with the name of each one's list of prices.
export const WORLD = {
  us: { name: "US shares", list: "us", what: ["share", "shares"], cap: true, note: "Live for the 200 largest companies, the rest at the last close" },
  usetf: { name: "US ETFs", list: "etf", what: ["fund", "funds"], cap: true, note: "Live for the 200 largest funds, the rest at the last close" },
  crypto: { name: "Crypto", list: "crypto", what: ["pair", "pairs"], note: "Live prices in US dollars" },
};
const usd = (v) => (v > 0 ? `$${fmtNum(v, 0)}` : "–");
const RANGES = [["price", "Price ($)", 86], ["changePct", "Change today (%)", 72]];
const MOST = 100;

export function worldScan(el, app, { market, show, markets }) {
  let rows = [], shown = [], sort = "volume", dir = -1, f = {}, passed = null, tf = "1D", dead = false, fill = null;
  let rule = { left: { kind: "ind", id: "rsi", params: { length: 14 }, output: "value" }, op: "<", right: { kind: "value", v: 30 } };
  const W = WORLD[market];
  el.innerHTML = waiting(`Getting ${W.name}…`);
  const cols = [["ticker", W.what[0] === "pair" ? "Pair" : W.what[0] === "fund" ? "Fund" : "Share", (r) => `<b>${esc(r.ticker)}</b>${market === "crypto" ? "" : `<span class="nm">${esc(r.name)}</span>`}`, "l"], ["price", "Price", (r) => fmtPrice(r.price)], ["changePct", "Change", (r) => chg(r.changePct)],
    ["volume", market === "crypto" ? "Traded in 24 hours" : "Volume", (r) => (market === "crypto" ? usd(r.volume) : fmtNum(r.volume, 0))], ...(W.cap ? [["marketCap", "Market value", (r) => usd(r.marketCap)]] : []), ...(market === "us" ? [["sector", "Sector", (r) => esc(r.sector || "–"), "l"]] : [])];

  const load = async () => { const got = await api.screener(W.list); rows = got.map((r) => ({ ...r, s: r.symbol })); };
  const fits = (r) => (!f.q || `${r.ticker} ${r.name}`.toLowerCase().includes(f.q.toLowerCase())) && RANGES.every(([k]) => (f[`${k}<`] == null || r[k] >= f[`${k}<`]) && (f[`${k}>`] == null || r[k] <= f[`${k}>`])) && (f.volume == null || r.volume >= f.volume) && (f.marketCap == null || r.marketCap >= f.marketCap) && (!f.sector || r.sector === f.sector);

  function frame() {
    const box = (k, label, w) => `<input class="in" data-f="${k}" type="number" step="any" style="width:${w}px" placeholder="${label}" aria-label="${label}">`;
    const range = ([k, label, w]) => `<div class="field">${label}<span class="pair">${box(`${k}<`, "From", w)}${box(`${k}>`, "To", w)}</span></div>`;
    const sectors = [...new Set(rows.map((r) => r.sector).filter(Boolean))].sort();
    el.innerHTML = `<div class="scan"><div class="pg-head"><div><h1>Scanner</h1><p id="wsCount"></p></div><div class="spacer"></div><button class="btn" id="wsList">Make a watchlist</button><button class="btn" id="wsCsv">Download CSV</button><select class="in" id="wsUni" aria-label="Which market">${groups(markets, market)}</select></div>
      <div class="scan-filters"><label class="field" style="flex:1 1 180px">Name or symbol<input class="in" data-f="q" autocomplete="off" spellcheck="false"></label>${RANGES.map(range).join("")}<label class="field">${market === "crypto" ? "Traded at least ($)" : "Volume at least"}${box("volume", "Any", 120)}</label>${W.cap ? `<label class="field">Market value at least ($)${box("marketCap", "Any", 140)}</label>` : ""}${market === "us" ? `<label class="field">Sector<select class="in" data-f="sector">${opts([["", "Every sector"], ...sectors.map((s) => [s, s])], "")}</select></label>` : ""}</div>
      <div class="row-flex scan-bar"><span class="muted">Only those where</span><div class="rules one" id="wsRule">${ruleHtml(rule)}</div><span class="muted">on</span><select class="in" id="wsTf" aria-label="Timeframe">${opts([["1h", "1 hour bars"], ["4h", "4 hour bars"], ["1D", "Daily bars"], ["1W", "Weekly bars"]], tf)}</select><button class="btn" id="wsGo">Check the ${MOST} most traded</button><button class="btn hidden" id="wsClear">Clear</button></div>
      <div class="scan-table" id="wsBox" tabindex="0" aria-label="Results"><table class="grid-t"><thead><tr>${cols.map(([k, n, , l]) => `<th data-k="${k}" class="${l || ""}">${n}</th>`).join("")}</tr></thead><tbody id="wsRows"></tbody></table></div></div>`;
    fill = longTable($("#wsBox", el), $("#wsRows", el), { cols: () => cols.length, row: (r) => cols.map(([, , show, l]) => `<td class="${l || ""}">${show(r)}</td>`).join(""), empty: () => `<div class="empty"><b>Nothing matches.</b>Loosen a number${passed ? ", or clear the indicator check" : ""}.</div>` });
    $("#wsUni", el).onchange = (e) => show(e.target.value);
    el.querySelectorAll("[data-f]").forEach((x) => { x.oninput = () => { const v = x.value.trim(); f[x.dataset.f] = v === "" ? null : x.type === "number" ? Number(v) : v; run(); }; });
    bindRules($("#wsRule", el));
    $("#wsGo", el).onclick = check;
    $("#wsClear", el).onclick = () => { passed = null; run(); };
    $("thead", el).onclick = (e) => { const k = e.target.closest("[data-k]")?.dataset.k; if (!k) return; dir = sort === k ? -dir : /ticker|sector/.test(k) ? 1 : -1; sort = k; run(); };
    $("#wsRows", el).onclick = (e) => { const s = e.target.closest("[data-s]")?.dataset.s; if (s) app.setSymbol(s); };
    $("#wsList", el).onclick = () => { if (!shown.length) return app.toast("There is nothing in the results to add."); const list = shown.slice(0, MOST).map((r) => r.symbol); app.desk.go("chart"); app.panels.addList(W.name, list); };
    $("#wsCsv", el).onclick = () => app.download(`${market}.csv`, csv([["Symbol", "Name", ...cols.slice(1).map((c) => c[1])], ...shown.map((r) => [r.symbol, r.name, ...cols.slice(1).map((c) => r[c[0]])])]));
    run();
  }
  async function check() {
    const [r] = readRules($("#wsRule", el)), c = compileRules({ rules: [r] }), b = $("#wsGo", el), list = rows.filter(fits).sort((x, y) => y.volume - x.volume).slice(0, MOST).map((x) => x.symbol);
    rule = r; tf = $("#wsTf", el).value; b.disabled = true; b.textContent = `Checking ${list.length}…`;
    try { const got = await api.scan({ symbols: list, tf, indicators: c.indicators, rules: c.rules }); passed = { of: list.length, on: new Set(got.filter((x) => x.pass).map((x) => x.symbol)) }; } catch (e) { app.toast(e.message, "err"); }
    if (dead) return;
    b.disabled = false; b.textContent = `Check the ${MOST} most traded`; run();
  }
  function run({ keep = false } = {}) {
    shown = rows.filter((r) => fits(r) && (!passed || passed.on.has(r.symbol))).sort((a, b) => (typeof a[sort] === "string" ? dir * a[sort].localeCompare(b[sort]) : dir * ((a[sort] || 0) - (b[sort] || 0))));
    $("#wsCount", el).textContent = `${shown.length.toLocaleString("en-IN")} ${W.what[shown.length === 1 ? 0 : 1]}${passed ? ` of the ${passed.of} checked` : ""}. ${W.note}`;
    $("#wsClear", el).classList.toggle("hidden", !passed);
    sorted(el, sort, dir); fill(shown, { keep });
  }
  const start = async () => { try { await load(); if (!dead) frame(); } catch (e) { if (!dead) { el.innerHTML = waiting(e.message); setTimeout(() => !dead && start(), 5000); } } };
  start();
  const stop = every(60000, async () => { if (!rows.length) return; await load(); if (!dead) run({ keep: true }); });
  return () => { dead = true; stop(); };
}
