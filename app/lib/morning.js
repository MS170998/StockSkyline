// The morning brief: short plain sentences made from figures, the same ones for reading and for listening.
const moved = (v) => (!Number.isFinite(v) ? "" : Math.abs(v) < 0.05 ? "flat" : `${v > 0 ? "up" : "down"} ${Math.abs(v).toFixed(1)}%`);
const join = (a) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`);
const whole = (v) => Math.round(v).toLocaleString("en-IN"), days = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
const some = (list, n = 5) => (list.length > n ? `${list.slice(0, n).join(", ")} and ${list.length - n} more` : join(list));

// key, short name, symbol, how its price is written
export const WORLD = [["sp", "S&P 500", "YAHOO:^GSPC", whole], ["nasdaq", "Nasdaq", "YAHOO:^IXIC", whole], ["nikkei", "Nikkei", "YAHOO:^N225", whole], ["hang", "Hang Seng", "YAHOO:^HSI", whole], ["kospi", "Kospi", "YAHOO:^KS11", whole], ["oil", "Brent oil", "YAHOO:BZ=F", (v) => `$${v.toFixed(1)}`], ["gold", "Gold", "YAHOO:GC=F", (v) => `$${whole(v)}`], ["rupee", "US dollar", "YAHOO:INR=X", (v) => `₹${v.toFixed(2)}`]];

/** quotes: { [symbol]: { price, changePct } } → the ones that answered, ready to show. */
export const around = (quotes) => WORLD.map(([key, name, s, write]) => { const q = quotes[s]; return Number.isFinite(q?.price) && Number.isFinite(q.changePct) ? { key, name, s, price: write(q.price), chg: q.changePct } : null; }).filter(Boolean);
export function world(quotes) {
  const all = around(quotes), q = (k) => all.find((x) => x.key === k), out = [];
  const group = (lead, list) => { const got = list.filter(([k]) => q(k)).map(([k, n], i) => `${n} ${i ? "" : "was "}${moved(q(k).chg)}`); if (got.length) out.push(`${lead}, ${join(got)}.`); };
  group("In the latest US session", [["sp", "the S&P 500"], ["nasdaq", "the Nasdaq"]]);
  group("In Asia", [["nikkei", "Japan's Nikkei"], ["hang", "Hong Kong's Hang Seng"], ["kospi", "Korea's Kospi"]]);
  if (q("oil")) out.push(`Brent crude oil is ${q("oil").price} a barrel, ${moved(q("oil").chg)}.`);
  if (q("gold")) out.push(`Gold is ${q("gold").price} an ounce, ${moved(q("gold").chg)}.`);
  if (q("rupee")) out.push(`One US dollar costs ${q("rupee").price}.`);
  return out;
}

/** Where the Nifty stands: its last day, its month and its averages, and what options say. */
export function spots(candles, option) {
  if (candles.length < 20) return null;
  const c = candles.map((b) => b.close), last = candles.at(-1), month = candles.slice(-20), avg = (n) => (c.length >= n ? c.slice(-n).reduce((a, v) => a + v, 0) / n : null);
  return { day: new Date(last.time * 1000).toISOString().slice(0, 10), now: last.close, low: last.low, high: last.high, low20: Math.min(...month.map((b) => b.low)), high20: Math.max(...month.map((b) => b.high)), avg50: avg(50), avg200: avg(200),
    calls: option?.resistance || null, puts: option?.support || null, move: option?.move || null, expiry: option?.expiry || null };
}
export function levels(p) {
  if (!p) return [];
  const out = [`On ${days(p.day)} the Nifty 50 moved between ${whole(p.low)} and ${whole(p.high)}.`, `Over the last 20 trading days its lowest point was ${whole(p.low20)} and its highest ${whole(p.high20)}.`];
  const side = [[50, p.avg50], [200, p.avg200]].filter(([, v]) => v).map(([n, v]) => `${p.now >= v ? "above" : "below"} its ${n}-day average of ${whole(v)}`);
  if (side.length) out.push(`It is ${join(side)}.`);
  if (p.calls && p.puts) out.push(`For the ${days(p.expiry)} expiry, the most open calls are at ${whole(p.calls)} and the most open puts at ${whole(p.puts)}.`);
  if (p.move) out.push(reach(p));
  return out;
}
export const reach = (p) => `Option prices allow for a move of about ${whole(p.move)} points either way by ${days(p.expiry)}.`;
/** The same levels from the highest to the lowest, each with its distance from the price now. */
export const ladder = (p) => [["Most open calls", p.calls], ["20-day high", p.high20], ["50-day average", p.avg50], ["200-day average", p.avg200], ["20-day low", p.low20], ["Most open puts", p.puts], ["Now", p.now]]
  .filter(([, v]) => v).map(([name, v]) => ({ name, value: whole(v), at: v, away: (v / p.now - 1) * 100, now: name === "Now" })).sort((a, b) => b.at - a.at);

/** events: the calendar's list, sorted by day and then by company size. */
export function agenda(events, today) {
  const on = events.filter((e) => e.day === today), kind = (k) => on.filter((e) => e.kind === k), out = [], one = (n, a, b) => (n === 1 ? a : b);
  const results = kind("results"), money = kind("money"), split = kind("split");
  if (results.length) out.push(`${results.length} ${one(results.length, "company reports", "companies report")} results today: ${some(results.map((e) => e.title))}.`);
  if (money.length) out.push(`Today is the ex-date for dividends from ${some(money.map((e) => e.title))}. Buyers from today on won't receive them.`);
  if (split.length) out.push(`Splits, bonuses or rights take effect today for ${some(split.map((e) => e.title))}.`);
  for (const e of kind("expiry")) out.push(`Options expire today: ${e.title}.`);
  for (const e of kind("economy").slice(0, 4)) out.push(`${e.title}, ${e.what}.`);
  if (!out.length) {
    const next = events.find((e) => e.day > today);
    out.push(`Nothing is on the calendar today.${next ? ` The next date is ${days(next.day)}: ${next.title}.` : ""}`);
  }
  return out;
}

/** rows: the scanner's rows for the shares in the user's own lists. live: the market is open and they are moving. */
export function mine(rows, events, today, live = false) {
  const got = rows.filter((r) => Number.isFinite(r.chg)), out = [], say = (r) => `${r.t} ${moved(r.chg)}`;
  if (!got.length) return out;
  const up = got.filter((r) => r.chg > 0).sort((a, b) => b.chg - a.chg), down = got.filter((r) => r.chg < 0).sort((a, b) => a.chg - b.chg);
  out.push(`Of the ${got.length} Indian shares in your lists, ${live ? `${up.length} ${up.length === 1 ? "is" : "are"} up and ${down.length} ${down.length === 1 ? "is" : "are"} down so far today` : `${up.length} rose and ${down.length} fell in the last session`}.`);
  for (const [list, word] of [[up, "rise"], [down, "fall"]]) if (list.length) out.push(list.length === 1 ? `The only ${word} is ${list[0].t}, ${moved(list[0].chg)}.` : `The biggest ${word}s are ${join(list.slice(0, 3).map(say))}.`);
  const high = got.filter((r) => r.sig?.includes("high52")), low = got.filter((r) => r.sig?.includes("low52"));
  if (high.length) out.push(`${some(high.map((r) => r.t))} touched a 52-week high.`);
  if (low.length) out.push(`${some(low.map((r) => r.t))} touched a 52-week low.`);
  const ids = new Set(rows.map((r) => r.s)), week = new Date(Date.parse(`${today}T00:00:00Z`) + 7 * 86400e3).toISOString().slice(0, 10);
  for (const e of events.filter((x) => ids.has(x.s) && x.day >= today && x.day <= week).slice(0, 5)) out.push(`${e.title}, ${days(e.day)}: ${e.what}.`);
  return out;
}

/** The same sentence as it should be said out loud. */
export const spoken = (s) => s.replace(/₹\s?([\d,.]*\d)(?:\s?(L Cr|Cr|L)\b)?/g, (_, n, u) => `${n}${u ? ` ${{ "L Cr": "lakh crore", Cr: "crore", L: "lakh" }[u]}` : ""} rupees`).replace(/\$([\d,.]*\d)/g, "$1 dollars").replace(/[−-](?=\d+(\.\d+)?%)/g, "minus ").replace(/\+(?=\d)/g, "plus ").replace(/%/g, " percent").replace(/S&P/g, "S and P");
