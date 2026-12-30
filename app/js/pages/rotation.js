// Sector rotation: which sectors are getting stronger against an index, and how they got there, day by day.
import { api } from "../api.js";
import { rotationPlot } from "../viz.js";
import { $, longDay, seg, opts, failed, esc } from "./kit.js";

export function rotation(el, app) {
  const saved = (app.state.rotation ||= {}), on = new Set();
  let against = saved.against || "Nifty 50", step = saved.step || 5, tail = saved.tail || 5, r = null, frames = [], room = [], at = 0, timer = null, order = [];
  const last = () => frames.length - 1;
  const point = (x, i) => x.path.find((p) => p.i === i);
  // The tail behind a sector on one day: one point a day, or one a week.
  const trail = (x, i) => Array.from({ length: tail }, (_, k) => point(x, i - (tail - 1 - k) * step)).filter(Boolean);
  // Trading days since the sector entered the phase it is in.
  const held = (x, i) => { const end = x.path.findIndex((p) => p.i === i); let k = end; while (k > 0 && x.path[k - 1].q === x.path[end].q) k--; return `${end - k + 1}${k ? "" : "+"}`; };

  const plot = () => {
    const old = $("#roPlot", el), fresh = document.createElement("div"), i = frames[at];
    fresh.id = "roPlot"; old.replaceWith(fresh);
    rotationPlot(fresh, r.rows.map((x) => ({ s: x.s, n: x.n, q: point(x, i)?.q, pts: trail(x, i) })).filter((x) => x.pts.length), { h: Math.max(460, Math.min(760, innerHeight - 320)), on, against: r.name, room });
  };
  const rows = () => {
    const i = frames[at], here = r.rows.map((x) => ({ x, p: point(x, i) })).filter((q) => q.p);
    if (!timer) order = here.sort((a, b) => b.p.x - a.p.x).map((q) => q.x.s); // rows keep their places while the days play
    here.sort((a, b) => order.indexOf(a.x.s) - order.indexOf(b.x.s));
    $("#roRows", el).innerHTML = here.map(({ x, p }) => `<tr data-hl="${esc(x.s)}" data-s="${esc(x.s)}"><td class="l"><b>${esc(x.n)}</b></td><td class="l">${esc(p.q)}</td><td>${held(x, i)}</td><td>${p.x.toFixed(1)}</td><td>${p.y.toFixed(1)}</td></tr>`).join("");
  };
  const show = () => { plot(); rows(); $("#roAt", el).value = at; $("#roDay", el).textContent = longDay(r.days[frames[at]]); };
  const halt = () => { clearInterval(timer); timer = null; const b = $("#roPlay", el); if (b) b.textContent = "Play"; };
  const play = () => {
    if (timer) { halt(); return rows(); }
    if (at === last()) at = 0;
    $("#roPlay", el).textContent = "Pause";
    timer = setInterval(() => {
      if (!el.isConnected) return clearInterval(timer);
      at++; if (at >= last()) { at = last(); halt(); }
      show();
    }, step === 1 ? 260 : 700);
    show();
  };

  function draw() {
    const end = r.days.length - 1, first = Math.min(...r.rows.map((x) => x.path[0].i));
    frames = []; for (let i = end; i >= first; i -= step) frames.unshift(i);
    room = r.rows.flatMap((x) => x.path); at = last();
    el.innerHTML = `<div class="row-flex" style="margin-bottom:12px"><label class="tick">Against <select class="in" id="roAgainst">${opts(r.choices, against)}</select></label>${seg("ro", [[1, "Daily"], [5, "Weekly"]].map(([v, n]) => [String(v), n]), String(step))}<select class="in" id="roTail" aria-label="Length of the tail">${opts([3, 5, 10].map((n) => [n, `Tail of ${n} ${step === 1 ? "days" : "weeks"}`]), tail)}</select>
      <button class="btn" id="roPlay">Play</button><input type="range" id="roAt" min="0" max="${last()}" value="${at}" aria-label="Day" style="flex:1;min-width:140px;max-width:320px"><span class="muted" id="roDay"></span></div>
      <div class="cols c21"><section class="box"><header><h2>Which sectors money is moving into</h2></header><p class="why">Right means stronger than the ${esc(r.name)}. Up means getting stronger. Sectors tend to travel clockwise.</p><div id="roPlot"></div></section>
      <section class="box"><header><h2>All sectors</h2></header><div class="scroll-x"><table class="grid-t tight"><thead><tr><th class="l">Sector</th><th class="l">Phase</th><th title="Trading days in this phase">Days</th><th>Strength</th><th>Momentum</th></tr></thead><tbody id="roRows"></tbody></table></div><p class="note">Days counts the trading days a sector has been in its phase. 100 is level with the ${esc(r.name)}. Point at a row to find it on the chart, or click it to open the sector's index. Press Play to watch the last ${Math.round((end - first) / 5)} weeks.</p></section></div>`;
    $("#roAgainst", el).onchange = (e) => { halt(); against = e.target.value; keep(); load(); };
    $("#roTail", el).onchange = (e) => { tail = +e.target.value; keep(); plot(); };
    $('[data-seg="ro"]', el).onclick = (e) => { const b = e.target.closest("button"); if (!b) return; e.stopPropagation(); halt(); step = +b.dataset.v; keep(); draw(); };
    $("#roPlay", el).onclick = play;
    $("#roAt", el).oninput = (e) => { halt(); at = +e.target.value; show(); };
    const body = $("#roRows", el);
    body.onmouseover = (e) => { const s = e.target.closest("[data-hl]")?.dataset.hl; if (!s || on.has(s)) return; on.clear(); on.add(s); plot(); };
    body.onmouseleave = () => { on.clear(); plot(); };
    show();
  }
  const keep = () => { Object.assign(saved, { against, step, tail }); app.persist(); };
  async function load() {
    try {
      const got = await api.indiaRotation(against);
      if (!el.isConnected) return;
      if (!got.rows.length) { el.innerHTML = '<div class="empty"><b>The index history is still loading.</b>Try again in a minute.</div>'; return; }
      r = { ...got, name: got.choices.find(([k]) => k === got.against)?.[1] || got.against }; against = got.against; draw();
    } catch (e) { if (el.isConnected) el.innerHTML = failed(e); }
  }
  el.innerHTML = '<div class="empty">Loading…</div>';
  load();
}
