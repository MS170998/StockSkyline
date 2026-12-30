// The daily brief: what happened, where things stand and what today brings. The page shows the
// figures; "Read aloud" says the same things in sentences.
import { api } from "../api.js";
import { analyse, yearsTo } from "../../lib/options-math.js";
import { WORLD, around, world, spots, levels, ladder, reach, agenda, mine, spoken } from "../../lib/morning.js";
import { day } from "../details.js";
import { lines } from "../viz.js";
import { eventRow } from "./events.js";
import { $, n0, breadth, chg, pct, spark, esc, px } from "./kit.js";

const ICON = { play: '<svg viewBox="0 0 24 24"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/></svg>', stop: '<svg viewBox="0 0 24 24"><rect x="6.5" y="6.5" width="11" height="11" rx="1.5"/></svg>' };

/**
 * m: the Markets page's figures. said: the same in sentences, by subject.
 * Returns stop, for when the page closes, and update, which takes newer figures while the market trades.
 */
export function morning(el, app, m, said) {
  const voice = window.speechSynthesis, plain = (html) => Object.assign(document.createElement("div"), { innerHTML: html }).textContent;
  let parts = [], talking = 0, got = null, ids = [];
  voice?.getVoices(); // the first call only starts loading them
  const button = (on) => { const b = $("#moSay", el); if (b) b.innerHTML = on ? `${ICON.stop}Stop` : `${ICON.play}Read aloud`; };
  const mark = (id, text = "") => { el.querySelectorAll("[data-part]").forEach((x) => x.classList.toggle("saying", x.dataset.part === id)); const now = $("#moNow", el); if (now) { now.classList.toggle("hidden", !text); $("span", now).textContent = text; } };
  const hush = () => { talking++; voice?.cancel(); mark(null); button(false); };

  function draw() {
    const { quotes, candles, option, cal, news, rows } = got, index = (s) => m.indices.find((i) => i.s === s), nifty = index("NSE:NIFTY");
    if (m.live && nifty?.p && candles.length) { const b = candles.at(-1); candles[candles.length - 1] = { ...b, close: nifty.p, high: Math.max(b.high, nifty.p), low: Math.min(b.low, nifty.p) }; } // one price for the whole page
    const at = spots(candles, option);
    parts = [
      { id: "india", title: m.live ? "India so far today" : "The last session in India", lines: Object.values(said).map(plain) },
      { id: "world", title: "Around the world", lines: world(quotes) },
      { id: "levels", title: "Where the Nifty stands", lines: levels(at) },
      { id: "today", title: "Today's calendar", lines: cal ? agenda(cal.events, cal.today) : [] },
      { id: "mine", title: "Your lists", lines: cal ? mine(rows, cal.events, cal.today, m.live) : [] },
      { id: "news", title: "Headlines", lines: news.map((n) => n.title) },
    ].filter((p) => p.lines.length);
    const small = [["Bank Nifty", index("NSE:BANKNIFTY")], ["Sensex", index("BSE:SENSEX")], ["India VIX", index("NSE:INDIAVIX")]].filter(([, i]) => i?.p);
    const on = cal ? cal.events.filter((e) => e.day === cal.today) : [], next = cal && !on.length ? cal.events.filter((e) => e.day > cal.today).slice(0, 5) : [];
    const moved = rows.filter((r) => Number.isFinite(r.chg)).sort((a, b) => Math.abs(b.chg) - Math.abs(a.chg)), up = moved.filter((r) => r.chg > 0).length, down = moved.filter((r) => r.chg < 0).length;
    el.innerHTML = `<section class="box mo-top" data-part="india"><div>
          <button class="mo-big" data-s="NSE:NIFTY" title="Open the chart"><span>Nifty 50${m.live ? "" : `, ${day(m.day)} close`}</span><b>${nifty?.p ? n0(nifty.p) : "–"}</b>${chg(nifty?.chg)}</button>
          <div class="mo-small">${small.map(([n, i]) => `<button data-s="${esc(i.s)}" title="Open the chart"><span>${n}</span><b>${i.p < 1000 ? i.p.toFixed(1) : n0(i.p)}</b>${chg(i.chg)}</button>`).join("")}</div>
          <div class="mo-wide"><div class="muted">${m.live ? `The ${n0(m.now.up + m.now.down)} busiest shares` : "Shares that rose and fell"}</div>${breadth(m)}</div></div>
        <div><div class="mo-tools"><span class="muted">Nifty 50, last 3 months</span>${voice ? '<button class="btn" id="moSay"></button>' : ""}</div><div id="moLine"></div></div>
        <p class="mo-said">${[said.sectors, said.funds, said.highs].filter(Boolean).join(" ")}</p></section>
      ${around(quotes).length ? `<section class="box quotes" data-part="world">${around(quotes).map((q) => `<button data-s="${esc(q.s)}" title="Open the chart"><span>${esc(q.name)}</span><b>${q.price}</b>${chg(q.chg)}</button>`).join("")}</section>` : ""}
      <div class="cols c3">
        <section class="box" data-part="levels"><header><h2>Where the Nifty stands</h2></header>${at ? `<div class="mo-ladder">${ladder(at).map((r) => `<div class="${r.now ? "now" : ""}"><span>${r.name}</span><b>${r.value}</b><em>${r.now ? "" : pct(r.away, 1)}</em></div>`).join("")}</div>${at.move ? `<p class="note">${esc(reach(at))}</p>` : ""}` : '<div class="empty">Nifty prices aren\'t loading right now.</div>'}</section>
        <section class="box" data-part="today"><header><h2>${next.length ? "Coming up" : "Today"}</h2><div class="spacer"></div><button class="linkish" data-cal>Open the calendar</button></header>${on.length ? on.slice(0, 5).map(eventRow).join("") + (on.length > 5 ? `<p class="note">and ${on.length - 5} more</p>` : "") : `${next.length ? '<p class="why">Nothing is on the calendar today.</p>' : ""}${next.map((e) => eventRow({ ...e, what: `${day(e.day)}. ${e.what}` })).join("") || '<div class="empty">Nothing is on the calendar.</div>'}`}</section>
        <section class="box" data-part="mine"><header><h2>Your lists</h2><div class="spacer"></div>${moved.length ? `<span class="muted">${up} up, ${down} down</span>` : ""}</header>${moved.length ? `<table class="grid-t tight">${moved.slice(0, 6).map((r) => `<tr data-s="${esc(r.s)}"><td class="l"><b>${esc(r.t)}</b><span class="nm">${esc(r.n)}</span></td><td>${spark(r.sp, 56, 20)}</td><td>${px(r)}<br>${chg(r.chg)}</td></tr>`).join("")}</table>` : '<div class="empty"><b>No Indian shares yet.</b>Add some to a watchlist and their moves show here.</div>'}</section>
      </div>
      ${news.length ? `<section class="box" data-part="news"><header><h2>Headlines</h2></header><div class="mo-news">${news.map((x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer"><b>${esc(x.title)}</b><span>${esc(x.source)}${x.time ? `, ${new Date(x.time).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : ""}</span></a>`).join("")}</div></section>` : ""}
      <p class="note">Made from published figures. None of it is advice.</p>
      <div class="mo-now hidden" id="moNow" aria-hidden="true"><span></span><button class="btn small" data-hush>Stop</button></div>`;
    button(false);
    if (voice) $("#moSay", el).onclick = () => (talking % 2 ? hush() : speak());
    const shown = candles.slice(-63);
    if (shown.length > 5) lines($("#moLine", el), { h: 168, x: shown.map((b) => new Date(b.time * 1000).toISOString().slice(0, 10)), xfmt: day, fmt: n0, area: true, series: [{ name: "Nifty 50", color: "var(--s1)", values: shown.map((b) => b.close) }] });
  }
  el.onclick = (e) => { if (e.target.closest("[data-cal]")) app.desk.go("markets", { tab: "calendar" }); if (e.target.closest("[data-hush]")) hush(); };

  // One sentence at a time, so the page can show the one being read and Stop works at once.
  function speak() {
    voice.cancel();
    const turn = ++talking, all = parts.flatMap((p) => p.lines.map((text, i) => ({ id: p.id, text, say: i ? text : `${p.title}. ${text}` })));
    const best = ["en-IN", "en-GB", "en-US"].map((want) => voice.getVoices().find((v) => v.lang.replace("_", "-") === want)).find(Boolean);
    button(true);
    const next = (i) => {
      if (turn !== talking) return;
      if (i >= all.length) return hush();
      if (all[i].id !== all[i - 1]?.id) el.querySelector(`[data-part="${all[i].id}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      mark(all[i].id, all[i].text);
      const u = new SpeechSynthesisUtterance(spoken(all[i].say));
      if (best) u.voice = best;
      u.lang = best?.lang || "en-IN"; u.onend = () => next(i + 1);
      u.onerror = (e) => { if (turn !== talking) return; hush(); if (!/cancel|interrupt/.test(e.error)) app.toast("This computer has no voice to read with. You can add one in its settings.", "err"); };
      voice.speak(u);
    };
    next(0);
  }

  const or = (p, v) => p.catch(() => v);
  el.innerHTML = '<div class="empty"><b>Getting the brief ready…</b></div>';
  (async () => {
    ids = [...new Set([...Object.values(app.state.watchlists).flat(), ...(app.state.portfolio?.holdings || []).map((h) => h.s)])];
    const [quotes, { candles }, first, cal, news, rows] = await Promise.all([or(api.quotes(WORLD.map((w) => w[2])), {}), or(api.candles("NSE:NIFTY", "1D", 260), { candles: [] }), or(api.options("NIFTY"), null), or(api.indiaEvents().then((c) => ({ ...c, events: c.events.filter((e) => e.kind !== "minor") })), null), or(api.indiaNews(), []), or(api.indiaRows(ids), [])]);
    if (!el.isConnected) return;
    // An expiry that has passed says nothing about today, so the next one is used.
    let chain = first;
    if (chain && cal && chain.x < cal.today) { const x = chain.expiries.find((e) => e >= cal.today); chain = x ? await or(api.options("NIFTY", x), null) : null; }
    if (!el.isConnected) return;
    got = { quotes, candles, cal, news: news.slice(0, 6), rows, option: chain && { ...analyse(chain.rows, chain.spot, Math.max(yearsTo(chain.x, Date.now()), 1 / 8760)), expiry: chain.x } };
    draw();
  })();
  return {
    stop: () => { talking++; voice?.cancel(); },
    async update(newer, sentences) {
      if (!got || talking % 2) return; // never while it is reading
      const rows = await or(api.indiaRows(ids), got.rows);
      if (!el.isConnected || talking % 2) return;
      m = newer; said = sentences; got.rows = rows; draw();
    },
  };
}
