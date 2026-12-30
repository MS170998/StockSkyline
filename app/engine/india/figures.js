// What each company earns, owes and is priced at, for the scanner. NSE publishes every share's P/E each
// day. The yearly accounts come from Yahoo one company at a time, so they are fetched slowly in the
// background, biggest companies first, and kept for two weeks in data/india/ref.
import * as files from "../../bridge/files.js";
import * as A from "./archive.js";
import { csvObjects, num } from "./csv.js";
import { figures } from "../company.js";
import { ratios, score } from "../../lib/scores.js";
import { settings } from "../settings.js";

const FILE = "data/india/ref/accounts.json.gz", KEEP = 14 * 86400e3;
const NEED = ["NetIncome", "OperatingRevenue", "StockholdersEquity", "TotalDebt", "OperatingCashFlow"];
let book = null, pe = {}, all = [], queue = [], timer = null, misses = 0, news = 0, changed = () => {};
const saved = () => (book ||= files.readJson(FILE, {}));
const fresh = (t) => Date.now() - (saved()[t]?.at || 0) < KEEP;

/** The day's P/E file, or the newest one before it. */
export async function loadPe(day) {
  for (let k = 0, d = day; k <= 6; k++, d = A.addDays(d, -1)) {
    if (A.isWeekend(d)) continue;
    const got = await A.reference(`pe-${d}`, 9999, async () => {
      // NSE's second column leaves out one-off gains, so a lucky year doesn't make a share look cheap.
      const out = Object.fromEntries(csvObjects(await A.nseText(A.PATHS.pe(d))).map((r) => [r.SYMBOL, num(r["ADJUSTED P/E"])]));
      return Object.keys(out).length > 100 ? out : null;
    }).catch(() => null);
    if (got) return void (pe = got);
  }
}
/** Puts the figures and the five scores on the scanner's rows. */
export function apply(rows) {
  const stocks = [], sectors = {}, by = new Map();
  for (const r of rows) {
    const t = r.ex === "NSE" ? r.t : r.tw?.slice(4), a = t && saved()[t];
    if (r.k !== "stock" || !t) continue;
    Object.assign(r, { pe: pe[t] > 0 ? pe[t] : null, pb: a?.own > 0 && r.cap ? +(r.cap / a.own).toFixed(2) : null, roe: a?.roe ?? null, debt: a?.debt ?? null, margin: a?.margin ?? null, salesgrowth: a?.sales ?? null, profitgrowth: a?.profit ?? null,
      sales3: a?.sales3 ?? null, profit3: a?.profit3 ?? null, cash: a?.cash ?? null, loss: a?.margin < 0, under: !!a?.under, year: a?.year || null });
    if (r.ex !== "NSE") continue;
    stocks.push(r); by.set(t, r);
    if (r.pe && r.sec) (sectors[r.sec] ||= []).push(r.pe);
  }
  score(stocks);
  for (const [k, v] of Object.entries(sectors)) sectors[k] = v.length > 4 ? v.sort((a, b) => a - b)[v.length >> 1] : null;
  for (const r of stocks) r.sectorpe = sectors[r.sec] ?? null;
  for (const r of rows) if (r.ex === "BSE" && r.tw) { const n = by.get(r.tw.slice(4)); if (n) for (const k of ["quality", "value", "growth", "calm", "sectorpe"]) r[k] = n[k]; }
}
/** How many companies' accounts are in, new or old, out of how many. */
export const progress = () => ({ done: all.filter((c) => saved()[c.t]).length, total: all.length });

/** Fetches the accounts that are missing or old. `list` has the companies people look at most first. */
export function collect(list, onChange) {
  if (settings.offline) return;
  changed = onChange; all = list;
  queue = list.filter((c) => !fresh(c.t));
  if (queue.length) timer ||= setTimeout(next, 3000);
}
async function next() {
  const c = queue.shift();
  if (!c) { timer = null; return done(); }
  let wait = c.first ? 350 : 1200;
  try {
    const { rows, money } = await figures(c.yahoo, "annual", NEED);
    saved()[c.t] = { at: Date.now(), ...ratios(rows, money || "INR") };
    misses = 0; news++;
  } catch (e) {
    // Turned away, or no internet: wait and carry on from the same company.
    if (e.status === 429 || ++misses > 4) { queue.unshift(c); wait = 15 * 60e3; misses = 0; } else if (e.status) saved()[c.t] = { ...saved()[c.t], at: Date.now() };
  }
  if (news >= 50) done();
  timer = setTimeout(next, wait);
}
function done() { if (!news) return; news = 0; files.write(FILE, JSON.stringify(saved())); changed(); }
