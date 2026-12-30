// Scanner: every listed Indian share in one table, filtered by a ready-made idea, a rule or a plain sentence.
// The other markets have their own table in world-scan.js, reached from the same list of markets.
import { api } from "../api.js";
import { PRESETS, HELP, FROM_ACCOUNTS, parseQuery } from "../../lib/scan-query.js";
import { understandScan } from "../../lib/plain-scan.js";
import { SCORES } from "../../lib/scores.js";
import { SIGNAL, day } from "../details.js";
import { compare, MOST } from "./compare.js";
import { worldScan, WORLD } from "./world-scan.js";
import { meter } from "../viz.js";
import * as live from "../live.js";
import { $, longDay, seg, opts, groups, longTable, sorted, csv, every, waiting, rupees, chg, pct, spark, esc, px } from "./kit.js";

const UNIVERSE = [["nse", "All NSE shares"], ["fo", "Shares with futures"], ["nifty50", "Nifty 50"], ["nifty100", "Nifty 100"], ["nifty200", "Nifty 200"], ["nifty500", "Nifty 500"], ["niftymidcap150", "Midcap 150"], ["niftysmallcap250", "Smallcap 250"], ["niftybank", "Nifty Bank"], ["etf", "ETFs"], ["sme", "Small-company market (SME)"], ["bse", "BSE only"]];
export const MARKETS = [["India", UNIVERSE], ["Other markets", Object.entries(WORLD).map(([k, w]) => [k, w.name])]];
const num = (d, tail = "") => (v) => (v == null || !Number.isFinite(v) ? "–" : `${v.toFixed(d)}${tail}`);
// key, heading, what it means, how it is shown
const SHARE = ["t", "Share", "Name", (r) => `<b>${esc(r.t)}</b><span class="nm">${esc(r.n)}</span>`, "l"], PRICE = ["p", "Price", "Last price", (r) => px(r)], CHANGE = ["chg", "Change", "Change today", (r) => chg(r.chg)], CAP = ["cap", "Market value", "Price times all shares", (r) => rupees(r.cap)];
const SECTOR = ["sec", "Sector", "Industry group", (r) => `<span class="nm" style="font-size:inherit;max-width:150px">${esc(r.sec || "–")}</span>`, "l"];
const SIGNALS = ["sig", "Signals", "What stood out today", (r) => (r.sig || []).slice(0, 2).map((s) => `<span class="tag">${esc(SIGNAL[s] || s)}</span>`).join(" ") + (r.sig?.length > 2 ? ` <span class="muted">+${r.sig.length - 2}</span>` : ""), "l"];
// When a share joined the scan, and what its price has done since.
const JOINED = ["joined", "Joined", "When the share joined this scan, and its move since", (r) => (r.joined == null ? '<span class="muted">–</span>' : r.joined === 0 ? '<span class="tag new">New today</span>' : `${r.long ? "Before " : ""}${day(r.since)} ${chg(r.moved, 1)}`), "l"];
const VIEWS = {
  price: [SHARE, PRICE, CHANGE, ["sp", "30 days", "Last 30 closes", (r) => spark(r.sp, 60, 22)], JOINED,
    ["vr", "Volume", "Volume against its 20-day average", (r) => num(1, "×")(r.vr)], ["to", "Traded", "Money traded today", (r) => rupees(r.to)], ["dp", "Delivered", "Share of volume bought to keep", (r) => num(0, "%")(r.dp)], ["rsi", "RSI", "14-day relative strength index", (r) => num(0)(r.rsi)],
    ["r21", "1 month", "Return over 21 trading days", (r) => chg(r.r21, 1)], ["r63", "3 months", "Return over 63 trading days", (r) => chg(r.r63, 1)], ["rs", "Strength", "Rank against every other share, 1 to 99", (r) => num(0)(r.rs)], ["fhi", "From high", "Distance from the 52-week high", (r) => pct(r.fhi, 0)], SIGNALS, SECTOR],
  company: [SHARE, PRICE, CHANGE, JOINED, CAP, ["pe", "P/E", "Price ÷ yearly profit", (r) => num(1)(r.pe)], ["sectorpe", "Sector P/E", "The middle P/E in its sector", (r) => num(1)(r.sectorpe)], ["pb", "P/B", "Price ÷ book value", (r) => num(1)(r.pb)], ["roe", "ROE", "Return on equity: yearly profit against the owners' money", (r) => num(1, "%")(r.roe)],
    ["margin", "Margin", "Net profit out of every ₹100 of sales", (r) => num(1, "%")(r.margin)], ["debt", "Debt", "Debt ÷ equity", (r) => num(2)(r.debt)], ["salesgrowth", "Sales growth", "Last full year against the one before", (r) => chg(r.salesgrowth, 1)], ["profitgrowth", "Profit growth", "Last full year against the one before", (r) => chg(r.profitgrowth, 1)], SECTOR],
  scores: [SHARE, PRICE, CHANGE, JOINED, ...SCORES.map(([k, name, tip]) => [k, name, `${tip}. 1 to 99 against every other NSE share`, (r) => meter(r[k])]), ["pe", "P/E", "Price ÷ yearly profit", (r) => num(1)(r.pe)], CAP, SIGNALS, SECTOR],
};

export function scanner(el, app, arg) {
  const saved = (app.state.scanner ||= {});
  let stop = null;
  const show = (market, preset) => { stop?.(); saved.uni = market; app.persist(); stop = (WORLD[market] ? worldScan : indiaScan)(el, app, { market, preset, show, markets: MARKETS }); };
  show(arg?.preset ? "nse" : saved.uni || "nse", arg?.preset);
  return () => stop?.();
}

function indiaScan(el, app, { market, preset, show }) {
  const saved = app.state.scanner, mine = (app.state.scans ||= []);
  const first = PRESETS.find((p) => p.id === preset);
  let q = first?.q ?? saved.q ?? "", uni = market, sort = first?.sort || saved.sort || "to", dir = first ? first.dir || -1 : saved.dir || -1, sector = first ? "" : saved.sector || "", data = null, shown = [], dead = false, fill = null;
  let view = VIEWS[saved.view] ? saved.view : "price", rule = "", fresh = false, joined = null, asked = "", alerts = [];
  const picked = new Set();
  el.innerHTML = waiting("Getting every share ready…");

  const ex = () => (uni === "bse" ? "BSE" : "NSE");
  const load = async () => { const want = ex(), got = await api.indiaScan(want); if (want === ex()) data = { ex: want, ...got }; };
  const inUni = (r) => (uni === "nse" ? r.k === "stock" : uni === "etf" || uni === "sme" ? r.k === uni : uni === "fo" ? r.fo : uni === "bse" ? true : data.members[uni]?.includes(r.t));
  const save = () => { Object.assign(saved, { q, uni, sort, dir, sector, view }); app.persist(); };

  const cols = () => VIEWS[view].filter((c) => c[0] !== "joined" || rule); // without a rule there is nothing to join
  const head = () => { $("thead", el).innerHTML = `<tr><th class="l sel"></th>${cols().map(([k, n, tip, , l]) => `<th data-k="${k}" class="${l || ""}" title="${esc(tip)}">${n}</th>`).join("")}</tr>`; };
  const frame = () => {
    el.innerHTML = `<div class="scan"><div class="pg-head"><div><h1>Scanner</h1><p id="scCount"></p></div><div class="spacer"></div><button class="btn" id="scList">Make a watchlist</button><button class="btn" id="scCsv">Download CSV</button><select class="in" id="scUni" aria-label="Which shares">${groups(MARKETS, uni)}</select><select class="in" id="scSec" aria-label="Sector"></select></div>
      <div class="chips" id="scChips"></div>
      <div class="ask"><input type="text" id="scQ" value="${esc(q)}" placeholder="Say what you want: midcap companies with high ROE and low debt" aria-label="What to look for" spellcheck="false" autocomplete="off"><button class="btn" id="scSave">Save scan</button><button class="btn" id="scBell">Alert me</button><button class="btn" id="scHelp">What can I write?</button></div>
      <p class="note" id="scMsg" role="status"></p>
      <div class="row-flex scan-bar">${seg("view", [["price", "Price"], ["company", "Company"], ["scores", "Scores"]], view)}<label class="tick" id="scFreshBox"><input type="checkbox" id="scFresh"> New today only</label><div class="spacer"></div><button class="btn primary hidden" id="scCmp"></button></div>
      <div class="scan-table" id="scBox" tabindex="0" aria-label="Results"><table class="grid-t"><thead></thead><tbody id="scRows"></tbody></table></div></div>`;
    head();
    $('[data-seg="view"]', el).onclick = (e) => { const b = e.target.closest("button"); if (!b) return; view = b.dataset.v; [...b.parentElement.children].forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-selected", x === b); }); run(); };
    $("#scFresh", el).onchange = (e) => { fresh = e.target.checked; run(); };
    $("#scCmp", el).onclick = () => compare(app, [...picked]);
    $("#scBell", el).onclick = bell;
    $("#scMsg", el).onclick = (e) => { if (!e.target.closest("[data-edit]")) return; q = rule; const box = $("#scQ", el); box.value = q; box.focus(); run(); };
    fill = longTable($("#scBox", el), $("#scRows", el), { cols: () => cols().length + 1, row: (r) => `<td class="l sel"><input type="checkbox" aria-label="Compare ${esc(r.t)}" ${picked.has(r.s) ? "checked" : ""}></td>${cols().map(([, , , f, l]) => `<td class="${l || ""}">${f(r)}</td>`).join("")}`,
      empty: () => `<div class="empty"><b>${fresh ? "No share joined this scan today." : "No shares match."}</b>${fresh ? "" : "Loosen a number, or pick a wider group."}</div>` });
    $("#scUni", el).onchange = async (e) => { if (WORLD[e.target.value]) return show(e.target.value); const was = uni; uni = e.target.value; sector = ""; if (data.ex !== ex()) { $("#scMsg", el).textContent = "Loading…"; try { await load(); } catch (err) { app.toast(err.message, "err"); uni = was; e.target.value = was; } } if (dead) return; sectors(); run(); };
    $("#scSec", el).onchange = (e) => { sector = e.target.value; run(); };
    let t; $("#scQ", el).oninput = (e) => { q = e.target.value; clearTimeout(t); t = setTimeout(run, 220); };
    $("#scChips", el).onclick = (e) => {
      const x = e.target.closest("[data-del]"), c = e.target.closest("[data-p]");
      if (x) { mine.splice(+x.dataset.del, 1); app.persist(); return chips(); }
      if (!c) return;
      const p = [...PRESETS, ...mine][+c.dataset.p], same = q === p.q;
      q = same ? "" : p.q; sort = same ? "to" : p.sort || "to"; dir = same ? -1 : p.dir || -1;
      $("#scQ", el).value = q; run();
    };
    $("thead", el).onclick = (e) => { const k = e.target.closest("[data-k]")?.dataset.k; if (!k || k === "sp" || k === "sig") return; dir = sort === k ? -dir : ["t", "sec", "joined"].includes(k) ? 1 : -1; sort = k; run(); };
    $("#scRows", el).onclick = (e) => {
      const r = e.target.closest("[data-s]"), box = e.target.closest(".sel");
      if (!r) return;
      if (!box) return app.setSymbol(r.dataset.s);
      const tick = $("input", box), on = e.target === tick ? tick.checked : !tick.checked;
      if (on && picked.size >= MOST) { tick.checked = false; return app.toast(`Compare up to ${MOST} shares at a time.`); }
      tick.checked = on; picked[on ? "add" : "delete"](r.dataset.s); choose();
    };
    $("#scSave", el).onclick = () => {
      if (!q.trim()) return app.toast("Write or pick a rule first, then save it.");
      const card = app.modal("Save this scan", `<label class="f">Name<input id="scName" maxlength="40" placeholder="My banks scan"></label><p class="note">${esc(rule)}</p>`, { foot: '<button class="btn primary" data-ok>Save scan</button>' });
      const ok = () => { const name = $("#scName", card).value.trim(); if (!name) return; mine.push({ id: `m${Date.now()}`, name, about: rule, q, sort, dir }); app.persist(); app.closeModal(); chips(); };
      $("[data-ok]", card).onclick = ok; $("#scName", card).onkeydown = (e) => { if (e.key === "Enter") ok(); }; $("#scName", card).focus();
    };
    $("#scHelp", el).onclick = () => app.modal("What you can write", `<p class="note" style="margin-top:0">Write it in everyday words, such as “debt free small caps near their 52 week high” or “large cap IT shares with PE below 25”. The app shows the rule it made, and you can change it.</p><h4>Or write the rule yourself</h4><p class="note" style="margin-top:0">Join rules with <b>and</b>, <b>or</b>, <b>not</b> and brackets.</p><dl class="kv" style="grid-template-columns:auto 1fr">${HELP.map(([a, b]) => `<dt><code>${esc(a)}</code></dt><dd style="text-align:left">${esc(b)}</dd>`).join("")}</dl>`);
    $("#scCsv", el).onclick = () => { const list = cols().filter((c) => !["t", "sp", "joined"].includes(c[0])); app.download(`scan-${data.day}.csv`, csv([["Symbol", "Name", ...list.map((c) => c[1])], ...shown.map((r) => [r.s, r.n, ...list.map((c) => r[c[0]])])])); };
    $("#scList", el).onclick = () => { if (!shown.length) return app.toast("There is nothing in the results to add."); const name = [...PRESETS, ...mine].find((p) => p.q === q)?.name || UNIVERSE.find((u) => u[0] === uni)[1], n = Math.min(100, shown.length); app.desk.go("chart"); app.panels.addList(name, shown.slice(0, n).map((r) => r.s)); };
    sectors(); chips(); choose(); run(); bells();
  };
  const choose = () => { const b = $("#scCmp", el); b.classList.toggle("hidden", picked.size < 2); b.textContent = `Compare ${picked.size} shares`; };
  // ---------- an alert for the scan ----------
  const named = () => [...PRESETS, ...mine].find((p) => p.q === q)?.name || (rule.length > 40 ? `${rule.slice(0, 40)}…` : rule);
  const mineNow = () => alerts.find((a) => a.scan?.q === rule && a.active);
  const bells = async () => { alerts = await api.alertList().catch(() => alerts); if (!dead) ring(); };
  const ring = () => { const b = $("#scBell", el); if (b) { b.textContent = mineNow() ? "Alert is on" : "Alert me"; b.title = mineNow() ? "Click to stop it" : "Tell me when a share joins this scan"; } };
  async function bell() {
    if (!rule) return app.toast("Write or pick a rule first.");
    try {
      const on = mineNow();
      if (on) { await api.removeAlert(on.id); app.toast("Stopped the alert for this scan."); }
      else { await api.addAlert({ scan: { name: named(), q: rule }, tf: "1D", trigger: "oncePerBar" }); app.toast("You'll be told when a share joins this scan. It is checked while the app is open."); if ("Notification" in window && Notification.permission === "default") Notification.requestPermission(); }
      bells();
    } catch (e) { app.toast(e.message, "err"); }
  }
  // ---------- when each share joined ----------
  const mark = () => { for (const r of data.rows) { const run = joined?.runs?.[r.s]; r.joined = !joined?.runs ? null : run ? run.n - (data.live ? 0 : 1) : data.live ? 0 : null; r.since = run?.day; r.moved = run ? (r.p / run.p - 1) * 100 : null; r.long = run && run.n >= joined.most; } };
  async function history() {
    const key = rule && `${data.ex}|${data.day}|${rule}`;
    if (key === asked) return;
    asked = key; joined = null;
    if (!key) return;
    const got = await api.scanSince(rule, data.ex).catch(() => null);
    if (dead || asked !== key) return;
    joined = got; run({ keep: true });
  }
  const sectors = () => { $("#scSec", el).innerHTML = opts([["", "Every sector"], ...[...new Set(data.rows.filter(inUni).map((r) => r.sec).filter(Boolean))].sort().map((s) => [s, s])], sector); };
  const chips = () => { $("#scChips", el).innerHTML = [...PRESETS, ...mine].map((p, i) => `<button class="chip ${p.q === q ? "on" : ""}" data-p="${i}" title="${esc(p.about)}">${esc(p.name)}</button>${i >= PRESETS.length ? `<button class="tb icon" data-del="${i - PRESETS.length}" title="Delete this scan" aria-label="Delete ${esc(p.name)}" style="width:20px;margin-left:-4px">×</button>` : ""}`).join(""); };
  function run({ keep = false } = {}) {
    let test, said = null;
    const box = $("#scQ", el), msg = $("#scMsg", el);
    try { test = parseQuery(q); rule = q.trim(); } catch (e) {
      said = understandScan(q);
      if (said.q) { rule = said.q; test = parseQuery(rule); }
      else { box.classList.add("bad"); msg.textContent = /[<>=]| is /.test(q) ? e.message : "I don't know those words yet. Try “midcap companies with high ROE and low debt”, or a rule such as rsi < 30."; return; }
    }
    box.classList.remove("bad");
    history(); mark(); ring();
    head(); $("#scFreshBox", el).style.visibility = joined?.runs ? "" : "hidden";
    const n = data.accounts;
    const notes = [said?.skipped.length ? `I left out: ${said.skipped.join(", ")}` : "", PRESETS.find((p) => p.q === q)?.about, joined?.why, FROM_ACCOUNTS.some((f) => test.uses.has(f)) && (!n?.total || n.done < n.total) ? `Company accounts are still coming in${n?.total ? `: ${n.done.toLocaleString("en-IN")} of ${n.total.toLocaleString("en-IN")} companies so far, the biggest first` : ""}` : "", uni === "bse" ? "Shares listed only on BSE have about five weeks of history here, so rules on 3-month returns, strength, delivery or 52-week levels match nothing" : ""].filter(Boolean).join(". ");
    msg.innerHTML = `${said ? `Read as <button class="linkish" data-edit title="Change this rule"><code>${esc(rule)}</code></button>${notes ? ". " : ""}` : ""}${esc(notes)}`;
    const v = (r) => r[sort];
    shown = data.rows.filter((r) => inUni(r) && (!sector || r.sec === sector) && test(r) && (!fresh || !joined?.runs || r.joined === 0)).sort((a, b) => { const x = v(a), y = v(b); if (x == null || y == null) return (x == null) - (y == null); return typeof x === "string" ? dir * x.localeCompare(y) : dir * (x - y); });
    $("#scCount", el).textContent = `${shown.length.toLocaleString("en-IN")} ${shown.length === 1 ? "share" : "shares"}, ${data.live ? (data.covered < data.total * 0.9 ? `live for the ${data.covered} busiest, the rest at the last close` : "live prices") : `${longDay(data.day)}, at the close`}`;
    sorted(el, sort, dir); fill(shown, { keep });
    if (!keep) { chips(); save(); }
  }
  const start = async () => { try { await load(); if (!dead) frame(); } catch (e) { if (!dead) { el.innerHTML = waiting(e.message); setTimeout(() => !dead && start(), 3000); } } };
  start();
  const stop = every(12000, async () => { if (!data || uni === "bse" || !/open|auction/.test(live.liveStatus()?.india.state || "")) return; await load(); if (!dead) run({ keep: true }); });
  return () => { dead = true; stop(); };
}
