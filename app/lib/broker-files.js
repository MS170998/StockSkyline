// Files people bring from their broker or another app: holdings, and lists of shares. Columns are found by
// the names brokers usually give them.
const COL = { symbol: /^(symbol|instrument|trading ?symbol|tradingsymbol|scrip|scrip ?name|scrip ?code|stock ?symbol|ticker|stock|stock ?name|security ?name|company|company ?name|name|share)$/i, qty: /^(qty\.?|quantity|net ?qty\.?|total ?quantity|holding ?qty\.?|quantity ?available|free ?qty\.?|shares|units)$/i,
  price: /^(avg\.? ?(cost|price|rate)|average ?(cost|price|buy ?price|rate)|buy ?(avg\.?|average|price)( ?price)?|cost( ?price)?|avg ?trading ?price)$/i, isin: /^isin( ?code)?$/i };
const cells = (text) => String(text).replace(/^\uFEFF/, "").split(/\r?\n/).map((l) => (l.match(/("([^"]|"")*"|[^,\t;]*)([,\t;]|$)/g) || []).map((c) => c.replace(/[,\t;]$/, "").replace(/^"|"$/g, "").replace(/""/g, '"').trim()));
const tidy = (s) => String(s || "").replace(/-(EQ|BE)$/i, "").toUpperCase();

export function parseHoldings(text) {
  const rows = cells(text), at = rows.findIndex((r) => r.some((c) => COL.qty.test(c)) && r.some((c) => COL.symbol.test(c) || COL.isin.test(c)));
  if (at < 0) throw new Error("Couldn't find the columns. The file needs a symbol column and a quantity column.");
  const find = (re) => rows[at].findIndex((c) => re.test(c));
  const s = find(COL.symbol), q = find(COL.qty), p = find(COL.price), is = find(COL.isin), num = (v) => Number(String(v || "").replace(/[₹$,\s]/g, ""));
  const out = [];
  for (const r of rows.slice(at + 1)) {
    const symbol = tidy(r[s]), qty = num(r[q]);
    if ((!symbol && !r[is]) || !(qty > 0) || /^total/i.test(symbol)) continue;
    out.push({ symbol, isin: is >= 0 ? r[is] : null, qty, price: p >= 0 && num(r[p]) > 0 ? num(r[p]) : null });
  }
  if (!out.length) throw new Error("No holdings were found in that file.");
  return out;
}

/** The shares named in a file: a table with a symbol, name or ISIN column, one name a line, or names with commas between. */
export function parseShares(text) {
  const rows = cells(text), at = rows.findIndex((r) => r.some((c) => COL.symbol.test(c) || COL.isin.test(c))), seen = new Set(), out = [];
  const add = (symbol, isin = null) => { const k = isin || symbol; if (k && !/^(total|#+)/i.test(symbol || "") && !seen.has(k)) { seen.add(k); out.push({ symbol, isin }); } };
  if (at >= 0) {
    // A ticker is surer than a company's full name, so its column is looked for first.
    const ticker = rows[at].findIndex((c) => /symbol|ticker|instrument/i.test(c)), s = ticker >= 0 ? ticker : rows[at].findIndex((c) => COL.symbol.test(c)), is = rows[at].findIndex((c) => COL.isin.test(c));
    for (const r of rows.slice(at + 1)) add(tidy(r[s]), /^[A-Z]{2}[A-Z0-9]{9}\d$/i.test(r[is] || "") ? r[is].toUpperCase() : null);
  } else {
    const full = rows.filter((r) => r.some(Boolean)), first = full.length > 2 && full.filter((r) => r.length > 1 && /\d/.test(r[1])).length > full.length / 2; // name, then figures
    for (const r of full) for (const c of first ? r.slice(0, 1) : r) if (/[a-z]/i.test(c) || /^\d{6}$/.test(c)) add(tidy(c));
  }
  if (!out.length) throw new Error("No shares were found in that file. It needs a column with symbols, names or ISINs.");
  return out.slice(0, 500);
}
