// Finds a few well-known chart shapes from the turning points in the price. Pure sums on o, h, l, c, v
// (oldest first). Each find says where the shape is, so it can be drawn, and the price at its edge.
// A shape is something that has happened on the chart. It doesn't say what happens next.

export const PATTERNS = {
  "tightening": ["Swings getting smaller", "Each fall from the high is shallower than the one before, close to the top of the range"],
  "triangle-up": ["Triangle with a flat top", "Highs stop at about the same price while the lows keep rising"],
  "triangle-down": ["Triangle with a flat bottom", "Lows stop at about the same price while the highs keep falling"],
  "triangle-even": ["Narrowing triangle", "Highs are falling and lows are rising at the same time"],
  "double-bottom": ["Double bottom", "Fell to about the same low twice, with a rise in between"],
  "double-top": ["Double top", "Rose to about the same high twice, with a fall in between"],
  "cup-handle": ["Cup and handle", "A slow rounded dip back to the old high, then a small pause"],
};

const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
// Turning points: a high counts once the price has fallen `pct` percent from it, a low once it has risen as much.
function turns(h, pct) {
  const out = [], k = pct / 100;
  let up = null, hi = 0, lo = 0;
  for (let i = 1; i < h.c.length; i++) {
    if (h.h[i] > h.h[hi]) hi = i;
    if (h.l[i] < h.l[lo]) lo = i;
    if (up !== false && h.l[i] < h.h[hi] * (1 - k) && hi < i) { out.push({ i: hi, p: h.h[hi], top: true }); up = false; lo = i; for (let j = hi + 1; j <= i; j++) if (h.l[j] < h.l[lo]) lo = j; hi = i; }
    else if (up !== true && h.h[i] > h.l[lo] * (1 + k) && lo < i) { out.push({ i: lo, p: h.l[lo], top: false }); up = true; hi = i; for (let j = lo + 1; j <= i; j++) if (h.h[j] > h.h[hi]) hi = j; lo = i; }
  }
  return out;
}
const at = (a, b, i) => a.p + ((b.p - a.p) * (i - a.i)) / (b.i - a.i); // a straight line through two points
const near = (a, b, pct) => Math.abs(a / b - 1) * 100 <= pct;

function doubles(h, now, n, t) {
  const [a, l1, m, l2] = t.slice(-4);
  if (!l2 || l2.i - l1.i < 10 || l2.i - l1.i > 90 || n - 1 - l2.i < 2 || n - 1 - l2.i > 40 || !near(l1.p, l2.p, 3.5)) return null;
  const low = !l2.top, edge = (l1.p + l2.p) / 2, room = Math.abs(m.p / edge - 1) * 100, before = Math.abs(a.p / edge - 1) * 100;
  if (room < 7 || before < 10 || (low ? a.p < m.p * 0.98 : a.p > m.p * 1.02)) return null;
  // Two lows halfway up a chart are just a pause: they have to be the lowest (or highest) of the last months.
  const from = Math.max(0, l1.i - 60), edges = low ? Math.min(...h.l.slice(from)) >= Math.min(l1.p, l2.p) * 0.98 : Math.max(...h.h.slice(from)) <= Math.max(l1.p, l2.p) * 1.02;
  if (!edges) return null;
  const back = (now - l2.p) / (m.p - l2.p), since = h.c.slice(l2.i);
  if (back < 0.35 || back > 1.2 || since.some((c) => (low ? c < Math.min(l1.p, l2.p) * 0.99 : c > Math.max(l1.p, l2.p) * 1.01))) return null;
  return { id: low ? "double-bottom" : "double-top", from: l1.i, level: m.p, lines: [[l1, l2], [{ i: l1.i, p: m.p }, { i: n - 1, p: m.p }]] };
}
function triangle(now, n, t) {
  const tail = t.filter((x) => n - 1 - x.i <= 90).slice(-6), tops = tail.filter((x) => x.top), lows = tail.filter((x) => !x.top);
  if (tops.length < 2 || lows.length < 2) return null;
  const [a, b] = [tops[0], tops.at(-1)], [c, d] = [lows[0], lows.at(-1)], from = Math.min(a.i, c.i);
  if (n - 1 - from < 20 || n - 1 - Math.max(b.i, d.i) > 15 || b.i - a.i < 8 || d.i - c.i < 8) return null;
  if (tops.some((x) => !near(x.p, at(a, b, x.i), 2)) || lows.some((x) => !near(x.p, at(c, d, x.i), 2))) return null;
  const start = Math.max(a.i, c.i), wide = at(a, b, start) - at(c, d, start), top = at(a, b, n - 1), floor = at(c, d, n - 1);
  if (!(top > floor) || top - floor > wide * 0.65 || now > top * 1.01 || now < floor * 0.99) return null;
  const rise = (d.p / c.p - 1) * 100, fall = (1 - b.p / a.p) * 100;
  const id = Math.abs(fall) < 2 && rise > 3 ? "triangle-up" : Math.abs(rise) < 2 && fall > 3 ? "triangle-down" : rise > 2 && fall > 2 ? "triangle-even" : null;
  return id && { id, from, level: id === "triangle-down" ? floor : top, lines: [[a, { i: n - 1, p: top }], [c, { i: n - 1, p: floor }]] };
}
function tightening(h, now, n, t) {
  const falls = [];
  for (let k = 0; k < t.length; k++) if (t[k].top && n - 1 - t[k].i <= 100) { const low = t[k + 1] || { i: n - 1, p: Math.min(...h.l.slice(t[k].i)) }; falls.push({ top: t[k], low, deep: (1 - low.p / t[k].p) * 100 }); }
  let k = falls.length - 1;
  while (k > 0 && falls[k].deep < falls[k - 1].deep * 0.8 && near(falls[k].top.p, falls[k - 1].top.p, 8)) k--;
  const run = falls.slice(k), high = Math.max(...run.map((f) => f.top.p));
  if (run.length < 3 || run[0].deep < 8 || run[0].deep > 40 || run.at(-1).deep > 10 || n - 1 - run.at(-1).top.i > 20 || now < high * 0.92 || now > high * 1.02) return null;
  if (n > 50 && (now < mean(h.c.slice(-50)) || mean(h.v.slice(-10)) > mean(h.v.slice(-50)))) return null;
  return { id: "tightening", from: run[0].top.i, level: high, lines: [[{ i: run[0].top.i, p: high }, { i: n - 1, p: high }], ...run.map((f) => [f.top, f.low])] };
}
function cup(h, now, n) {
  if (n < 60) return null;
  const top = (a, b) => { let k = a; for (let i = a; i < b; i++) if (h.h[i] > h.h[k]) k = i; return k; }, low = (a, b) => { let k = a; for (let i = a; i < b; i++) if (h.l[i] < h.l[k]) k = i; return k; };
  const right = top(n - 25, n - 3), left = top(Math.max(0, n - 125), right - 28);
  if (right - left < 30) return null;
  const base = low(left, right), rim = h.h[left], floor = h.l[base], deep = (1 - floor / rim) * 100, pos = (base - left) / (right - left);
  if (deep < 12 || deep > 40 || !near(h.h[right], rim, 5) || pos < 0.25 || pos > 0.75 || h.h[top(left + 1, right)] > rim * 1.02) return null;
  const inside = h.c.slice(left, right + 1);
  if (inside.filter((c) => c < floor + (rim - floor) * 0.4).length < inside.length * 0.3) return null; // a sharp V isn't a cup
  const dip = low(right, n), pull = (1 - h.l[dip] / h.h[right]) * 100;
  if (pull < 2 || pull > 15 || h.l[dip] < floor + (rim - floor) * 0.5 || now > h.h[right] * 1.03) return null;
  return { id: "cup-handle", from: left, level: h.h[right], lines: [[{ i: left, p: rim }, { i: base, p: floor }], [{ i: base, p: floor }, { i: right, p: h.h[right] }], [{ i: right, p: h.h[right] }, { i: dip, p: h.l[dip] }]] };
}

/** The shapes the last bars are part of. h: { o, h, l, c, v } */
export function findPatterns(h) {
  const n = h.c.length;
  if (n < 40) return [];
  const now = h.c[n - 1];
  let swing = 0;
  for (let i = n - 20; i < n; i++) swing += ((h.h[i] - h.l[i]) / h.c[i]) * 5; // the usual day's range, in percent
  if (!(swing > 0.3)) return [];
  const big = turns(h, Math.max(5, Math.min(12, swing * 2.2))), small = turns(h, Math.max(2.5, Math.min(8, swing * 1.4)));
  return [doubles(h, now, n, big), triangle(now, n, small), tightening(h, now, n, small), cup(h, now, n)].filter(Boolean)
    .map((p) => ({ ...p, name: PATTERNS[p.id][0], about: PATTERNS[p.id][1] }));
}
export const columns = (bars) => ({ o: bars.map((b) => b.open), h: bars.map((b) => b.high), l: bars.map((b) => b.low), c: bars.map((b) => b.close), v: bars.map((b) => b.volume || 0) });
