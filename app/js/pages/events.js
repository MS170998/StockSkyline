// Five weeks at a glance: results, dividends, splits, option expiries and the world's economic days.
import { api, ticker } from "../api.js";
import { day } from "../details.js";
import { toIcs } from "../../lib/ics.js";
import { $, longDay, opts, failed, esc } from "./kit.js";

const KINDS = [["results", "Results", "s1"], ["money", "Dividends", "up"], ["split", "Splits and bonuses", "s3"], ["other", "Other meetings", "muted"], ["expiry", "Option expiries", "s4"], ["economy", "World economy", "s2"], ["minor", "Smaller economic news", "neutral"]];
const WHO = [["all", "Every NSE share"], ["nifty500", "Nifty 500"], ["us", "US shares, next 5 days"], ["lists", "My watchlists"], ["own", "Shares I own"]];
const WEEKS = 5, DAY = 86400e3;
export const dot = (kind) => `<i style="background:var(--${KINDS.find((k) => k[0] === kind)[2]})"></i>`;
/** One event as a row: a coloured dot, its name, and what happens. */
export const eventRow = (e) => `<div class="ev" ${e.s ? `data-s="${esc(e.s)}"` : ""}>${dot(e.kind)}<div><b>${esc(e.title)}</b>${e.name ? ` <span class="muted">${esc(e.name)}</span>` : ""}<div class="muted">${esc(e.what)}</div></div></div>`;
const iso = (t) => new Date(t).toISOString().slice(0, 10), utc = (d) => Date.parse(`${d}T00:00:00Z`), monday = (d) => utc(d) - ((new Date(utc(d)).getUTCDay() + 6) % 7) * DAY;
const written = (t, o) => new Date(t).toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });

// Results and dividends of US companies, in the same shape as the Indian ones.
async function american() {
  const [results, money] = await Promise.allSettled([api.earnings(5), api.dividends(5)]);
  if (results.reason && money.reason) throw results.reason;
  const paid = (d) => { const t = Date.parse(d); return Number.isFinite(t) ? `, paid ${new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}` : ""; };
  return [...(results.value || []).map((r) => ({ kind: "results", day: r.date, s: r.symbol, title: ticker(r.symbol), name: r.name, cap: r.marketCap, what: `${r.when}${r.epsForecast ? `. Expected ${r.epsForecast} a share` : ""}${r.lastYearEps ? `${r.epsForecast ? "," : "."} last year ${r.lastYearEps}` : ""}` })),
    ...(money.value || []).map((r) => ({ kind: "money", day: r.date, s: r.symbol, title: ticker(r.symbol), name: r.name, cap: 0, what: `Dividend${r.amount != null ? ` of $${r.amount} a share` : ""}${paid(r.payDate)}` }))].sort((a, b) => (b.cap || 0) - (a.cap || 0));
}

export function month(el, app) {
  const saved = (app.state.calendar ||= {});
  let who = saved.who || "all", off = new Set([...(saved.off || []), ...(saved.minor ? [] : ["minor"])]), from = 0, all = null, us = null, today = "", open = null, waiting = false;
  const save = () => { Object.assign(saved, { who, off: [...off].filter((k) => k !== "minor"), minor: !off.has("minor") }); app.persist(); };
  const own = () => new Set((app.state.portfolio?.holdings || []).map((h) => h.s)), lists = () => new Set(Object.values(app.state.watchlists).flat());
  const list = () => {
    const set = who === "own" ? own() : who === "lists" ? lists() : null;
    const ok = (e) => (!e.s ? who !== "us" || e.kind !== "expiry" : set ? set.has(e.s) : e.s.startsWith("US:") ? who === "us" : who === "all" || (who === "nifty500" && e.big));
    return [...all, ...(us || [])].filter((e) => !off.has(e.kind) && ok(e));
  };
  // US dates come from another source, so they are fetched only when they are wanted.
  async function abroad() {
    if (us || !(who === "us" || (/lists|own/.test(who) && [...(who === "own" ? own() : lists())].some((s) => s.startsWith("US:"))))) return;
    waiting = true; us = []; draw();
    try { us = await american(); } catch (e) { us = null; if (who === "us") app.toast(`US dates aren't loading right now: ${e.message}`, "err"); }
    waiting = false;
    if (el.isConnected) draw();
  }

  function draw() {
    const by = new Map(), shown = list(), to = from + (WEEKS * 7 - 1) * DAY;
    for (const e of shown) by.set(e.day, [...(by.get(e.day) || []), e]);
    const cells = Array.from({ length: WEEKS * 7 }, (_, i) => {
      const t = from + i * DAY, key = iso(t), ev = by.get(key) || [], first = i === 0 || key.endsWith("-01");
      return `<button class="cal-d ${key === today ? "now" : key < today ? "past" : ""} ${key === open ? "on" : ""} ${i % 7 > 4 ? "rest" : ""}" data-day="${key}" aria-label="${esc(longDay(key))}, ${ev.length} events"><b>${written(t, first ? { day: "numeric", month: "short" } : { day: "numeric" })}</b>${ev.slice(0, 4).map((e) => `<span>${dot(e.kind)}${esc(e.title)}</span>`).join("")}${ev.length > 4 ? `<em>${ev.length - 4} more</em>` : ""}</button>`;
    });
    const seen = open ? by.get(open) || [] : shown.filter((e) => e.day >= today).sort((a, b) => a.day.localeCompare(b.day)), some = seen.slice(0, open ? 150 : 40);
    el.innerHTML = `<div class="row-flex" style="margin-bottom:12px"><button class="btn small" data-go="-1" aria-label="Earlier">‹</button><h2 class="cal-h">${written(from, { day: "numeric", month: "long" })} to ${written(to, { day: "numeric", month: "long", year: "numeric" })}</h2><button class="btn small" data-go="1" aria-label="Later">›</button><button class="btn small ${from === monday(today) ? "hidden" : ""}" data-go="0">Back to this week</button><div class="spacer"></div><select class="in" id="calWho" aria-label="Which shares">${opts(WHO, who)}</select><button class="btn" id="calSave">Add to my calendar</button></div>
      <div class="chips" style="margin-bottom:12px">${KINDS.map(([k, n]) => `<button class="chip key ${off.has(k) ? "" : "on"}" data-kind="${k}" aria-pressed="${!off.has(k)}" title="${off.has(k) ? "Show" : "Hide"} these"><span class="ev-dot">${dot(k)}</span>${n}</button>`).join("")}</div>
      <div class="cols c21"><div class="cal">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => `<div class="cal-w">${d}</div>`).join("")}${cells.join("")}</div>
      <section class="box cal-side"><header><h2>${open ? longDay(open) : "Coming up"}</h2></header><div>${some.length ? some.map((e, i) => `${!open && e.day !== some[i - 1]?.day ? `<div class="ev-day">${longDay(e.day)}</div>` : ""}${eventRow(e)}`).join("") + (seen.length > some.length ? `<p class="note">and ${(seen.length - some.length).toLocaleString("en-IN")} more</p>` : "") : `<div class="empty">${waiting ? "" : `Nothing ${open ? "on this day" : "announced yet"}.`}</div>`}${waiting ? '<p class="note">Getting the US dates…</p>' : ""}</div></section></div>
      <p class="note">Indian dates are the ones NSE has announced so far, so days further out fill up later. Own a share before its ex-date to receive a dividend, split or bonus. Economic events cover this week.</p>`;
  }
  el.onclick = (e) => {
    const go = e.target.closest("[data-go]"), kind = e.target.closest("[data-kind]"), d = e.target.closest("[data-day]");
    if (!all || e.target.closest("[data-s]")) return; // a share's row opens its chart
    if (go) { const n = +go.dataset.go; from = n ? from + n * WEEKS * 7 * DAY : monday(today); open = null; draw(); }
    if (kind) { const k = kind.dataset.kind; off.has(k) ? off.delete(k) : off.add(k); save(); draw(); }
    if (d) { open = open === d.dataset.day ? null : d.dataset.day; draw(); }
    if (e.target.closest("#calSave")) {
      const ahead = list().filter((x) => x.day >= today);
      if (!ahead.length) return app.toast("There is nothing ahead to add.");
      app.download("market-events.ics", toIcs(ahead.map((x) => ({ id: `${x.day}-${x.kind}-${x.title}`, day: x.day, title: `${x.title}: ${x.what}`, note: x.name }))));
    }
  };
  el.onchange = (e) => { if (e.target.id === "calWho") { who = e.target.value; open = null; save(); draw(); abroad(); } };

  el.innerHTML = '<div class="empty">Loading…</div>';
  (async () => {
    try {
      const got = await api.indiaEvents();
      if (!el.isConnected) return;
      all = got.events; today = got.today;
      from = monday(today); draw(); abroad();
    } catch (e) { if (el.isConnected) el.innerHTML = failed(e); }
  })();
}
