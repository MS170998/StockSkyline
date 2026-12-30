// Shared pieces for the desk pages.
import { esc, fmtPrice } from "../api.js";
import { inr, short, rupees } from "../../lib/india.js";
import { chg, pct, spark, tone, legend } from "../viz.js";

export const $ = (s, el) => el.querySelector(s);
export const longDay = (d) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }) : "");
export const seg = (name, items, on) => `<div class="seg" role="tablist" data-seg="${name}">${items.map(([v, l]) => `<button role="tab" data-v="${esc(v)}" class="${v === on ? "on" : ""}" aria-selected="${v === on}">${esc(l)}</button>`).join("")}</div>`;
export const opts = (list, on) => list.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(on) ? "selected" : ""}>${esc(l)}</option>`).join("");
/** The same with headings: [["India", [[value, label], …]], …]. */
export const groups = (list, on) => list.map(([label, items]) => `<optgroup label="${esc(label)}">${opts(items, on)}</optgroup>`).join("");
export const px = (r) => (/^(NSE|BSE):/.test(r.s) ? inr(r.p) : fmtPrice(r.p));
export const n0 = (v) => Math.round(v).toLocaleString("en-IN");
/** How many shares rose, stayed level and fell, as one bar. */
export function breadth(m) {
  const b = m.breadth.at(-1) || {}, up = m.live ? m.now.up : b.up, down = m.live ? m.now.down : b.down, flat = m.live ? 0 : b.flat || 0, all = up + down + flat || 1;
  return `<div class="stack">${[[up, "up"], [flat, "neutral"], [down, "down"]].filter(([v]) => v).map(([v, c]) => `<i style="flex:${v / all};background:var(--${c})"></i>`).join("")}</div>${legend([[`${n0(up)} rose`, "var(--up)"], ...(flat ? [[`${n0(flat)} unchanged`, "var(--neutral)"]] : []), [`${n0(down)} fell`, "var(--down)"]])}`;
}
export const waiting = (msg) => `<div class="pg"><div class="empty"><b>${esc(msg)}</b></div></div>`;

const COLS = {
  p: ["Price", (r) => px(r)],
  chg: ["Change", (r) => chg(r.chg)],
  vr: ["Volume vs normal", (r) => (r.vr == null ? "–" : `${r.vr >= 100 ? r.vr.toFixed(0) : r.vr.toFixed(1)}×`)],
  to: ["Traded", (r) => rupees(r.to)],
  dp: ["Delivered", (r) => (r.dp == null ? "–" : `${r.dp.toFixed(0)}%`)],
  oic: ["Open interest", (r) => pct(r.oic, 1)],
  sp: ["30 days", (r) => spark(r.sp, 64, 20)],
};
export const table = (rows, cols) => `<div class="scroll-x"><table class="grid-t"><thead><tr><th class="l">Share</th>${cols.map((c) => `<th>${COLS[c][0]}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr data-s="${esc(r.s)}"><td class="l"><b>${esc(r.t)}</b><span class="nm">${esc(r.n)}</span></td>${cols.map((c) => `<td>${COLS[c][1](r)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
const ROW = 40;
/** A long table where only the rows on screen exist, so 3,000 shares scroll as smoothly as 30. row(r) gives the cells. */
export function longTable(box, body, { row, cols, empty }) {
  let rows = [], from = -1;
  const paint = () => {
    const a = Math.max(0, Math.floor(box.scrollTop / ROW) - 8), b = Math.min(rows.length, a + Math.ceil((box.clientHeight || 700) / ROW) + 18);
    if (a === from) return;
    from = a;
    const pad = (h) => (h > 0 ? `<tr style="height:${h}px" aria-hidden="true"><td colspan="${cols()}" style="height:${h}px;padding:0;border:0"></td></tr>` : "");
    body.innerHTML = rows.length ? pad(a * ROW) + rows.slice(a, b).map((r) => `<tr data-s="${esc(r.s)}">${row(r)}</tr>`).join("") + pad((rows.length - b) * ROW) : `<tr><td class="l" colspan="${cols()}">${empty()}</td></tr>`;
  };
  box.onscroll = paint;
  new ResizeObserver(() => { from = -1; paint(); }).observe(box);
  return (list, { keep = false } = {}) => { rows = list; if (!keep) box.scrollTop = 0; from = -1; paint(); };
}
/** Marks the column a table is sorted by. */
export const sorted = (el, key, dir) => el.querySelectorAll("thead th").forEach((th) => { th.classList.toggle("on", th.dataset.k === key); th.setAttribute("aria-sort", th.dataset.k === key ? (dir > 0 ? "ascending" : "descending") : "none"); });
/** Saves rows of cells as a file a spreadsheet opens. */
export const csv = (rows) => rows.map((r) => r.map((v) => { const s = Array.isArray(v) ? v.join(" ") : String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(",")).join("\n");
// A page keeps itself fresh while it is open; the returned function stops it.
export function every(ms, fn) {
  let t = null, dead = false;
  const go = async () => { try { if (!document.hidden) await fn(); } catch { /* try again next time */ } if (!dead) t = setTimeout(go, ms); };
  t = setTimeout(go, ms);
  return () => { dead = true; clearTimeout(t); };
}
// Shown in place of "Loading…" when a request fails.
export const failed = (e) => `<div class="empty"><b>This part didn't load.</b>${esc(e.message)}</div>`;
export { inr, short, rupees, chg, pct, spark, tone, esc };
