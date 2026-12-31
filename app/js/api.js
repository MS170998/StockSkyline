// How the screens talk to the rest of the app, and the small helpers they all use.
import * as engine from "../engine/api.js";
import { flush } from "../bridge/files.js";

// A copy both ways, so a screen can sort or change what it got without touching the app's own lists.
const copy = (v) => (v === null || typeof v !== "object" ? v : JSON.parse(JSON.stringify(v)));
const SAVES = new Set(["saveState", "addAlert", "updateAlert", "removeAlert", "saveCustom", "removeCustom", "importBars", "importSignal", "saveToken", "removeToken", "saveBot", "removeBot"]);

/** Everything in engine/api.js. An answer that saves something comes back once it is on the disk. */
export const api = Object.fromEntries(Object.entries(engine).map(([name, fn]) => [name, async (...args) => {
  const answer = copy(await fn(...args.map(copy)));
  if (SAVES.has(name)) try { await flush(); } catch (e) { throw new Error(`Couldn't save to this computer: ${e.message}`); }
  return answer;
}]));

const minus = (s) => s.replace(/^-/, "−");
export function fmtPrice(v) {
  if (v == null || !Number.isFinite(v)) return "–";
  const a = Math.abs(v);
  if (a >= 1e6) return fmtNum(v);
  const d = a >= 1000 ? 2 : a >= 1 ? (a >= 100 ? 2 : 4) : a >= 0.01 ? 6 : 8;
  return minus(v.toLocaleString(undefined, {
    minimumFractionDigits: Math.min(d, 2),
    maximumFractionDigits: d,
  }));
}

export function fmtNum(v, d = 2) {
  if (v == null || !Number.isFinite(v)) return "–";
  const a = Math.abs(v), sign = v < 0 ? "−" : "";
  if (a >= 1e12) return `${sign}${(a / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `${sign}${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${sign}${(a / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `${sign}${(a / 1e3).toFixed(1)}K`;
  return `${sign}${a.toFixed(d)}`;
}

/** "29 Dec 2026", or "29 Dec 2026, 3:05 PM" with the time, from milliseconds. */
export const fmtDate = (ms, time) => { const d = new Date(ms), at = d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); return time ? `${at}, ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : at; };
/** The one way a move is written: +1.20%, −0.45%, 0.00%. */
export const fmtPct = (v, d = 2) => { if (!Number.isFinite(v)) return "–"; const n = Math.abs(v).toFixed(d); return `${+n ? (v > 0 ? "+" : "−") : ""}${n}%`; };
export const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
// "BINANCE:BTCUSDT" -> "BTCUSDT"; a spread "SPREAD:BINANCE:BTCUSDT / BINANCE:ETHUSDT" -> "BTCUSDT/ETHUSDT".
export const ticker = (id) => {
  const s = String(id || "");
  if (s.startsWith("SPREAD:")) return s.slice(7).split(" ").map((x) => (x.includes(":") ? x.split(":").pop() : x)).join("");
  return s.split(":").pop();
};
export const exchange = (id) => String(id || "").split(":")[0];
