// Markets: what happened, how broad it was, who is positioned where, and what is coming up.
import { api, fmtPrice, fmtNum } from "../api.js";
import * as live from "../live.js";
import { day, BUILD } from "../details.js";
import { lines, hbars, treemap } from "../viz.js";
import { rotation as rotationView } from "./rotation.js";
import { morning as morningView } from "./morning.js";
import { month } from "./events.js";
import { $, n0, longDay, seg, opts, groups, table, every, waiting, failed, inr, rupees, chg, pct, tone, esc, px } from "./kit.js";

const TABS = [["brief", "Daily brief"], ["movers", "Movers"], ["heatmap", "Heatmap"], ["rotation", "Rotation"], ["calendar", "Calendar"], ["events", "Deals and news"]];
const PERIOD = [["chg", "Day"], ["r5", "Week"], ["r21", "Month"], ["r63", "3 months"]];
const SPAN = { chg: "today", r5: "this week", r21: "over a month", r63: "over 3 months" };
const MOVERS = [["up", "Gainers"], ["down", "Losers"], ["busy", "Most traded"], ["volume", "Volume shocks"], ["delivery", "Quiet buying"]];
const PEGGED = /^(USDC|USD1|USDE|USDP|FDUSD|RLUSD|TUSD|XUSD|BFUSD|DAI|U|EURI?|AEUR)USDT$/; // coins tied to a currency never move, so they only take up room
const WHO = [["FII", "Foreign funds"], ["DII", "Indian funds"], ["Pro", "Brokers' own desks"], ["Client", "Everyone else"]];

/** The market in sentences, by subject. */
export function brief(m) {
  const at = (s) => m.indices.find((i) => i.s === s), nifty = at("NSE:NIFTY"), bank = at("NSE:BANKNIFTY"), vix = at("NSE:INDIAVIX"), b = m.breadth.at(-1);
  const move = (i) => `${i.chg > 0 ? "up" : i.chg < 0 ? "down" : "flat at"} <b class="${tone(i.chg)}">${Math.abs(i.chg).toFixed(2)}%</b>`, out = {};
  if (nifty?.p) out.nifty = `The Nifty 50 ${m.live ? "is at" : "closed at"} <b>${inr(nifty.p, 0).replace("₹", "")}</b>, ${move(nifty)}${bank?.p ? `, and Bank Nifty ${m.live ? "is" : "was"} ${move(bank)}` : ""}.`;
  const up = m.live ? m.now.up : b?.up, down = m.live ? m.now.down : b?.down;
  if (up + down && m.live) out.breadth = `Of the ${n0(up + down)} busiest shares, ${n0(up)} are up and ${n0(down)} are down.`;
  else if (up + down) out.breadth = `${up > down ? `More shares rose than fell: ${n0(up)} against ${n0(down)}` : `More shares fell than rose: ${n0(down)} against ${n0(up)}`}${b?.n50 ? `, and ${Math.round((b.a50 / b.n50) * 100)}% trade above their 50-day average` : ""}.`;
  const big = m.sectors.filter((s) => s.count >= 8);
  if (big.length > 2) { const best = big[0], worst = big.at(-1); out.sectors = `${esc(best.name)} did best (${pct(best.chg)}) and ${esc(worst.name)} worst (${pct(worst.chg)})${m.live ? " so far today" : ""}.`; }
  if (vix?.p) out.vix = `India VIX, the market's nervousness gauge, is at <b>${vix.p.toFixed(1)}</b> (${pct(vix.chg, 1)}).`;
  const p = m.participants.at(-1)?.FII;
  if (p) out.funds = `Foreign funds have <b>${Math.round((p.fl / (p.fl + p.fs)) * 100)}%</b> of their index-futures bets on a rise.`;
  if (!m.live && m.highs + m.lows) out.highs = `${n0(m.highs)} shares touched a 52-week high and ${n0(m.lows)} a 52-week low.`;
  return out;
}

export function markets(el, app, arg) {
  let tab = arg?.tab || "brief", m = null, dead = false, span = "chg", mover = "up", uni = "nifty500", size = "cap", scan = null, world = {}, trips = false, news = null, body = null, talk = null;
  el.innerHTML = waiting("Getting the market ready…");
  const load = async () => { m = await api.indiaMarket(); };

  const draw = () => {
    if (dead || !m) return;
    el.innerHTML = `<div class="pg"><div class="pg-head"><div><h1>Markets</h1><p id="mkWhen"></p></div><div class="spacer"></div>${seg("tab", TABS, tab)}</div><div id="mkBody"></div></div>`;
    body = $("#mkBody", el);
    when();
    talk?.stop(); talk = null;
    ({ brief: today, movers, heatmap, rotation, calendar, events })[tab]();
  };
  const when = () => { $("#mkWhen", el).textContent = m.live ? `${longDay(new Date(m.at + 19800e3).toISOString().slice(0, 10))}, updated ${new Date(m.at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}` : `At the close on ${longDay(m.day)}`; };
  el.onclick = (e) => {
    const sb = e.target.closest("[data-seg] button"), s = e.target.closest("[data-s]"), go = e.target.closest("[data-scan]");
    if (sb) {
      const k = sb.parentElement.dataset.seg, v = sb.dataset.v;
      if (k === "tab") { tab = v; draw(); }
      if (k === "span") { span = v; tab === "movers" ? sectors() : tree(); mark(sb); }
      if (k === "mover") { mover = v; list(); mark(sb); }
      return;
    }
    if (go) return app.desk.go("scanner", { preset: go.dataset.scan });
    if (s) app.setSymbol(s.dataset.s);
  };
  const mark = (b) => [...b.parentElement.children].forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-selected", x === b); });

  // ---------- movers ----------
  const wider = () => { $("#mkIdx", el).innerHTML = m.indices.filter((i) => i.g === "broad" && i.p).map((i) => `<button data-s="${i.s}" title="Open the chart"><span>${esc(i.n)}</span><b>${n0(i.p)}</b>${chg(i.chg)}${m.live && i.old ? ' <small class="muted">last close</small>' : ""}</button>`).join(""); };
  const sectors = () => {
    const rows = [...m.sectors].filter((s) => Number.isFinite(s[span])).sort((a, b) => b[span] - a[span]);
    $("#mkSec", el).innerHTML = hbars(rows.map((s) => ({ label: s.name, value: s[span], tip: `<b>${esc(s.name)}</b><br>${pct(s[span])} ${SPAN[span]}<br>${s.up} rose and ${s.down} fell today<br>Best today: ${esc(s.best.t)} ${pct(s.best.chg)}<br>Worst today: ${esc(s.worst.t)} ${pct(s.worst.chg)}` })));
  };
  const list = () => { const rows = m.movers[mover]; $("#mkMov", el).innerHTML = (m.live && /volume|delivery/.test(mover) ? '<p class="why">From the last close. The exchange publishes these after the market shuts.</p>' : "") + (rows.length ? table(rows, { up: ["p", "chg", "vr", "sp"], down: ["p", "chg", "vr", "sp"], busy: ["p", "chg", "to", "sp"], volume: ["p", "chg", "vr", "sp"], delivery: ["p", "chg", "dp", "sp"] }[mover]) : '<div class="empty">Nothing stood out here.</div>'); };
  function movers() {
    const p = m.participants, last = p.at(-1);
    body.innerHTML = `<section class="box quotes" id="mkIdx" aria-label="Other indices"></section>
      <div class="cols c2"><section class="box"><header><h2>Sectors</h2><div class="spacer"></div>${seg("span", PERIOD, span)}</header><p class="why">Average move, with bigger companies counting for more.</p><div id="mkSec"></div></section>
      <section class="box"><header><h2>Shares</h2><div class="spacer"></div>${seg("mover", MOVERS, mover)}</header><p class="why">Over ₹5 crore traded, leaving out companies that have just listed. <button class="linkish" data-scan="leaders">See every share</button></p><div id="mkMov"></div></section></div>
      <div class="cols c2"><section class="box"><header><h2>Shares above their 50-day average</h2></header><p class="why">When most shares are above it, a rise is broad. When few are, a handful of big companies carry the index.</p><div id="mkBr"></div></section>
      <section class="box"><header><h2>Who is betting on a rise</h2></header><p class="why">Share of each group's Nifty and Bank Nifty futures that gain if the market rises, at the last close.</p><div id="mkPart"></div><h3>Foreign funds, last ${p.length} days</h3><div id="mkFii"></div></section></div>
      <section class="box"><header><h2>What futures traders did</h2></header><p class="why">Open bets are futures contracts not yet closed. Read with the price, they show whether traders were getting in or out${m.live ? ". From the last close" : ""}.</p><div class="cols c4 builds">${m.buildup.map((b) => `<div><h3>${esc(b.k)}</h3><p class="why">${BUILD[b.k]}</p>${b.rows.length ? `<table class="grid-t tight"><thead><tr><th class="l">Share</th><th>Price</th><th>Open bets</th></tr></thead><tbody>${b.rows.map((r) => `<tr data-s="${esc(r.s)}" data-tip="${esc(`<b>${esc(r.n)}</b><br>Price ${pct(r.chg)}<br>Open bets ${pct(r.oic, 1)}`)}"><td class="l"><b>${esc(r.t)}</b></td><td>${chg(r.chg, 1)}</td><td>${pct(r.oic, 0)}</td></tr>`).join("")}</tbody></table>` : '<div class="empty">None today.</div>'}</div>`).join("")}</div></section>`;
    wider(); sectors(); list();
    const br = m.breadth.filter((b) => b.n50 > 200);
    lines($("#mkBr", el), { h: 268, x: br.map((b) => b.day), xfmt: day, series: [{ name: "Above 50-day average", color: "var(--s1)", values: br.map((b) => (b.a50 / b.n50) * 100) }], fmt: (v) => `${v.toFixed(0)}%`, area: true });
    if (last) {
      $("#mkPart", el).innerHTML = hbars(WHO.map(([k, n]) => { const q = last[k], v = (q.fl / (q.fl + q.fs || 1)) * 100; return { label: n, value: v, color: "var(--s1)", tip: `<b>${n}</b><br>${n0(q.fl)} contracts on a rise<br>${n0(q.fs)} on a fall` }; }), { fmt: (v) => `${v.toFixed(0)}%`, max: 100 });
      lines($("#mkFii", el), { h: 130, x: p.map((d) => d.day), xfmt: day, series: [{ name: "On a rise", color: "var(--s1)", values: p.map((d) => (d.FII.fl / (d.FII.fl + d.FII.fs || 1)) * 100) }], fmt: (v) => `${v.toFixed(0)}%`, area: true });
    }
  }

  // ---------- heatmap ----------
  const UNI = [["India", [["nifty50", "Nifty 50"], ["nifty100", "Nifty 100"], ["nifty500", "Nifty 500"], ["fo", "Shares with futures"]]], ["Other markets", [["us", "200 largest US shares"], ["crypto", "100 most traded coins"]]]];
  const abroad = () => uni === "us" || uni === "crypto";
  const loadTree = async () => { const u = uni; if (abroad()) world[u] = await api.screener(u); else scan = await api.indiaScan(); };
  function tree() {
    const by = {}, put = (g, r) => { if (r.value > 0 && Number.isFinite(r.chg)) (by[g] ||= []).push(r); };
    if (abroad()) {
      if (!world[uni]) return;
      const top = world[uni].filter((r) => uni === "us" || !PEGGED.test(r.ticker)).sort((a, b) => (uni === "us" ? b.marketCap - a.marketCap : b.volume - a.volume)).slice(0, uni === "us" ? 200 : 100);
      for (const r of top) put(uni === "us" ? r.sector || "Other" : "", { s: r.symbol, t: r.ticker.replace(/USDT$/, ""), value: uni === "us" ? (size === "to" ? r.volume * r.price : r.marketCap) : r.volume, chg: r.changePct, tip: `<b>${esc(r.name || r.ticker)}</b><br>${fmtPrice(r.price)} ${chg(r.changePct)}${r.marketCap ? `<br>Market value $${fmtNum(r.marketCap)}` : ""}<br>Traded $${fmtNum(uni === "us" ? r.volume * r.price : r.volume)}` });
    } else {
      if (!scan) return;
      const set = uni === "fo" ? null : new Set(scan.members[uni]);
      for (const r of scan.rows) if (r.k === "stock" && (set ? set.has(r.t) : r.fo)) put(r.sec || "Other", { s: r.s, t: r.t, value: r[size], chg: r[span], tip: `<b>${esc(r.n)}</b><br>${px(r)} ${chg(r.chg)}<br>${PERIOD.slice(1).map(([k, l]) => `${l} ${pct(r[k], 1)}`).join(" · ")}<br>Market value ${rupees(r.cap)}<br>Traded ${rupees(r.to)}` });
    }
    $("#mkTree", el).replaceWith(Object.assign(document.createElement("div"), { id: "mkTree" }));
    const box = $("#mkTree", el), page = el.parentElement;
    treemap(box, Object.entries(by).map(([name, rows]) => ({ name, rows })), { h: () => Math.max(440, innerHeight - box.getBoundingClientRect().top - page.scrollTop - 40), cap: uni === "us" ? 3 : uni === "crypto" ? 8 : { chg: 4, r5: 8, r21: 15, r63: 30 }[span] });
  }
  async function heatmap() {
    const draws = async () => {
      $('[data-seg="span"]', el).classList.toggle("hidden", abroad()); $("#mkSize", el).classList.toggle("hidden", uni === "crypto");
      tree();
      try { await loadTree(); if (!dead && tab === "heatmap") tree(); } catch (e) { const box = $("#mkTree", el); if (box && !(abroad() ? world[uni] : scan)) box.innerHTML = failed(e); }
    };
    body.innerHTML = `<div class="row-flex" style="margin-bottom:12px">${seg("span", PERIOD, span)}<select class="in" id="mkUni" aria-label="Which shares">${groups(UNI, uni)}</select><select class="in" id="mkSize" aria-label="Tile size">${opts([["cap", "Size: market value"], ["to", "Size: money traded today"]], size)}</select><span class="muted">Colour shows the move, ${document.documentElement.dataset.colours === "safe" ? "from orange through grey to blue" : "from red through grey to green"}. Click a tile for its chart.</span></div><div id="mkTree"><div class="empty">Loading…</div></div>`;
    $("#mkUni", el).onchange = (e) => { uni = e.target.value; if (abroad() && !world[uni]) $("#mkTree", el).innerHTML = '<div class="empty">Loading…</div>'; draws(); };
    $("#mkSize", el).onchange = (e) => { size = e.target.value; tree(); };
    await draws();
  }

  // ---------- pages of their own ----------
  const rotation = () => rotationView(body, app), calendar = () => month(body, app), today = () => { talk = morningView(body, app, m, brief(m)); };

  // ---------- deals and news ----------
  async function events() {
    const link = (t) => `data-s="NSE:${esc(t)}"`, none = (t) => `<div class="empty">${t}</div>`;
    const deals = () => { const rows = m.deals.filter((d) => trips || !d.round), v = (n) => (n ? rupees(n) : '<span class="muted">–</span>'); $("#mkDeals", el).innerHTML = rows.length ? `<div class="scroll-x"><table class="grid-t"><thead><tr><th class="l">Date</th><th class="l">Share</th><th class="l">Who</th><th>Price</th><th>Bought</th><th>Sold</th><th>Difference</th></tr></thead><tbody>${rows.map((d) => `<tr ${link(d.t)}><td class="l">${day(d.day)}</td><td class="l"><b>${esc(d.t)}</b></td><td class="l wrap">${esc(d.who)}</td><td>${inr(d.price)}</td><td>${v(d.bought)}</td><td>${v(d.sold)}</td><td class="${d.round ? "muted" : tone(d.net)}">${d.net > 0 ? "+" : ""}${rupees(d.net)}</td></tr>`).join("")}</tbody></table></div>` : none("No large deals reported."); };
    body.innerHTML = `<section class="box" style="margin-bottom:14px"><header><h2>Large deals</h2><div class="spacer"></div>${m.deals.some((d) => d.round) ? `<label class="tick"><input type="checkbox" id="mkTrips" ${trips ? "checked" : ""}> Show shares bought and sold the same day</label>` : ""}</header><p class="why">Bulk deals are over 0.5% of a company. Block deals are big trades agreed in a separate window.</p><div id="mkDeals"></div></section>
      <div class="cols c2"><section class="box"><header><h2>Company announcements</h2></header>${m.news.length ? `<table class="grid-t">${m.news.slice(0, 40).map((x) => `<tr ${link(x.t)} data-tip="${esc(esc(x.text))}"><td class="l"><b>${esc(x.t)}</b></td><td class="l wrap">${esc(x.head)}</td></tr>`).join("")}</table>` : none("No announcements.")}</section><section class="box"><header><h2>Headlines</h2></header><div id="mkNews">${none("Loading…")}</div></section></div>`;
    deals();
    const tick = $("#mkTrips", el); if (tick) tick.onchange = () => { trips = tick.checked; deals(); };
    try { news ||= await api.indiaNews(); } catch { news = []; }
    const box = $("#mkNews", el);
    if (!dead && box) box.innerHTML = news.length ? news.slice(0, 30).map((x) => `<a class="card news" style="display:block" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer"><div class="news-title">${esc(x.title)}</div><div class="sub">${esc(x.source)}${x.time ? ` · ${new Date(x.time).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : ""}</div></a>`).join("") : none("Headlines aren't loading right now.");
  }

  const start = async () => { try { await load(); draw(); } catch (e) { if (!dead) { el.innerHTML = waiting(e.message); setTimeout(() => !dead && !m && start(), 3000); } } };
  start();
  // Prices move only while the market trades, so refresh in place then and leave the page alone otherwise.
  const stop = every(15000, async () => {
    const map = async () => { await loadTree(); if (!dead && tab === "heatmap") tree(); };
    if (tab === "heatmap" && abroad()) await map();
    if (!m || !/open|auction/.test(live.liveStatus()?.india.state || "")) return;
    await load();
    if (dead) return;
    when();
    if (tab === "movers") { wider(); sectors(); list(); }
    talk?.update(m, brief(m));
    if (tab === "heatmap" && !abroad()) await map();
  });
  return () => { dead = true; stop(); talk?.stop(); };
}
