// Turns "buy when the 20 day ema crosses above the 50 day ema, sell when rsi goes above 70, stop loss 5%"
// into rules for the strategy tester. A fixed set of phrases, nothing is sent anywhere. The rules are put
// in the tester's own boxes, so they can be checked and changed, and parts it couldn't read are handed back.

const VERB = "(?:goes|moves|rises|breaks|closes|climbs|gets|comes|jumps|falls|drops|slips|dips|turns|trades|cross(?:es|ed|ing)?|going|moving|rising|breaking|closing|falling|dropping|go|move|rise|break|close|fall|drop)(?: back| down| up| out)?";
const OPS = [[`${VERB} (?:above|over)|cross(?:es|ed|ing)? up(?: through)?`, "crossesAbove"], [`${VERB} (?:below|under|beneath)|cross(?:es|ed|ing)? down(?: through)?`, "crossesBelow"], ["(?:is |are |stays |remains )?(?:at or above|at least|>=)", ">="], ["(?:is |are |stays |remains )?(?:at or below|at most|<=)", "<="], ["(?:is |are |stays |remains )?(?:above|over|more than|greater than|higher than|>)", ">"], ["(?:is |are |stays |remains )?(?:below|under|less than|lower than|<)", "<"]].map(([re, op]) => [new RegExp(`(?:^|\\s)(?:${re})(?=\\s|$)`), op]);
const FLIP = { crossesAbove: "crossesBelow", crossesBelow: "crossesAbove", ">": "<", "<": ">", ">=": "<=", "<=": ">=" };
const KIND = { ema: "ema", exponential: "ema", wma: "wma", weighted: "wma", hma: "hma", hull: "hma" };

function reader() {
  const indicators = {}, use = (key, id, params) => { indicators[key] ||= { id, params }; return key; };
  const average = (kind, n) => { const id = KIND[kind] || "sma"; return use(`${id}${n}`, id, { length: +n }); };
  const one = (text, left) => {
    const t = text.replace(/\b(?:the|its|a|an|line|value|of|is|are|level|then|if|when|current|today's|also)\b/g, " ").replace(/\s+/g, " ").replace(/^[\s,]+|[\s,%]+$/g, "");
    let m;
    if (/^-?\d+(?:\.\d+)?$/.test(t)) return Number(t);
    if ((m = /^(\d+)[- ]?(?:days?|periods?|bars?|weeks?)?[- ]?(exponential|simple|weighted|hull)?[- ]?(ema|sma|wma|hma|dma|ma|moving average|average)$/.exec(t))) return average(m[2] || m[3], m[1]);
    if ((m = /^(exponential|simple|weighted|hull)? ?(ema|sma|wma|hma|dma|ma|moving average) ?\(?(\d+)\)?$/.exec(t))) return average(m[1] || m[2], m[3]);
    if (/^(?:average|avg|normal|usual)(?: volume)?$|^volume average$/.test(t) && (/volume/.test(t) || /^volume/.test(left || ""))) return `${use("volume_", "volume", { maLength: 20 })}.ma`;
    if ((m = /^(?:(\d+)[- ]?(?:day|period|bar)? )?rsi ?\(?(\d+)?\)?$/.exec(t))) { const n = +(m[1] || m[2] || 14); return use(`rsi${n}`, "rsi", { length: n }); }
    if (/^(?:macd )?signal$/.test(t)) return `${use("macd", "macd", {})}.signal`;
    if (/^(?:macd )?histogram$/.test(t)) return `${use("macd", "macd", {})}.hist`;
    if (t === "macd") return `${use("macd", "macd", {})}.macd`;
    if ((m = /^(upper|lower|middle|mid) (?:bollinger )?(?:bands?|bb|bollinger)$|^(?:bollinger )(upper|lower|middle|mid)(?: band)?$/.exec(t))) return `${use("bb", "bb", { length: 20, mult: 2 })}.${{ upper: "upper", lower: "lower" }[m[1] || m[2]] || "basis"}`;
    if (t === "vwap") return use("vwap", "vwap", {});
    if (t === "adx") return `${use("adx", "adx", {})}.adx`;
    if (/^(?:stoch|stochastic)(?: ?%?k)?$/.test(t)) return `${use("stoch", "stoch", {})}.k`;
    if (/^(?:stoch|stochastic) ?%?d$/.test(t)) return `${use("stoch", "stoch", {})}.d`;
    if (/^(?:cci|mfi|atr|roc)$/.test(t)) return use(t, t, {});
    if (/^(?:parabolic )?p?sar$/.test(t)) return use("psar", "psar", {});
    if (/^volumes?$/.test(t)) return "volume";
    if (/^(?:price|close|closing price|stock|share|it|candle|bar|market|stock price|share price)?$/.test(t) && t) return "close";
    if (/^(?:open|high|low)$/.test(t)) return t;
    return null;
  };
  const rule = (left, op, right) => ({ left, op, right });
  // One condition, or null. `up` is the side it belongs to: a buy or an exit from a short.
  const read = (piece, last, up) => {
    const t = ` ${piece.trim()} `;
    let m;
    if ((m = /(?:^|\s)(?:new |the |a |its )*(\d+)[- ]?(?:day|bar|period|week|candle)s? (high|low)(?=\s|$)/.exec(t)) && !/^\s*(?:rsi|volume|macd)/.test(t)) { const k = use(`range${m[1]}`, "donchian", { length: +m[1] }); return m[2] === "high" ? rule("high", ">=", `${k}.upper`) : rule("low", "<=", `${k}.lower`); }
    if (/golden cross/.test(t)) return rule(average("sma", 50), "crossesAbove", average("sma", 200));
    if (/death cross/.test(t)) return rule(average("sma", 50), "crossesBelow", average("sma", 200));
    if (/super ?trend/.test(t) || (/^st\./.test(last || "") && /\b(?:green|red|bullish|bearish|flips|turns)\b/.test(t))) { const good = /green|buy|\bup\b|bullish|positive|above/.test(t) ? true : /red|sell|down|bearish|negative|below/.test(t) ? false : up; return rule(`${use("st", "supertrend", { atrLength: 10, factor: 3 })}.direction`, good ? "crossesBelow" : "crossesAbove", 0); }
    if (/oversold/.test(t)) return rule(one("rsi"), "<", 30);
    if (/overbought/.test(t)) return rule(one("rsi"), ">", 70);
    for (const [re, op] of OPS) {
      if (!(m = re.exec(t))) continue;
      const before = t.slice(0, m.index).trim(), left = before.replace(/\b(?:the|is|it|and|then)\b/g, "").trim() ? one(before) : last ?? "close", right = one(t.slice(m.index + m[0].length), typeof left === "string" ? left : "");
      return left != null && right != null && left !== right ? rule(left, op, right) : null;
    }
    if (/macd/.test(t) && /cross|bullish|bearish|positive|negative|turns/.test(t)) { const k = one("macd"); return rule(k, /bearish|negative|down/.test(t) || (!/bullish|positive|up/.test(t) && !up) ? "crossesBelow" : "crossesAbove", k.replace(/macd$/, "signal")); }
    return null;
  };
  return { indicators, read };
}

/** { strategy, notes, skipped }. strategy is null when no way to get into a trade was understood. */
export function understandStrategy(text) {
  let src = ` ${String(text || "").toLowerCase().replace(/[“”"’!?;:()]/g, " ").replace(/\.(?!\d)/g, " , ").replace(/\s+/g, " ")} `;
  const set = {}, notes = [], skipped = [];
  const take = (re, key) => { src = src.replace(re, (...m) => { set[key] = +(m.slice(1, 5).find((x) => /^\d/.test(x || "")) || 0); return " , "; }); };
  const P = "(\\d+(?:\\.\\d+)?) ?(?:%|percent)", JOIN = "(?:(?:and|with|,|use|keep|plus|or|put|set|at)\\s+)*(?:a |an |the )?", GO = "(?:exit|sell|close|get out|book)?\\s*(?:at |with |on )?";
  take(new RegExp(`${JOIN}(?:trailing (?:stop ?loss|stop|sl)(?: of| at| =)?(?: a)? ?${P}|${P} trailing(?: (?:stop ?loss|stop|sl))?)`, "g"), "trailingStopPct");
  take(new RegExp(`${JOIN}(?:(?:stop ?loss|stop|sl)(?: of| at| =)?(?: a)? ?${P}|${P} (?:stop ?loss|stop|sl|loss))`, "g"), "stopLossPct");
  take(new RegExp(`${JOIN}${GO}(?:(?:take profits?|profit target|target(?: profit)?|tp|book profits?)(?: of| at| =)?(?: a)? ?${P}|${P} (?:take profit|profit target|target|profits?|gain|tp))`, "g"), "takeProfitPct");
  take(/(?:(?:and|or|,)\s+)?(?:exit |sell |hold |close |get out )?(?:it )?(?:after|for|for at most|at most|for up to|no more than|for max(?:imum)?|max(?:imum)?(?: of)?)\s+(\d+) (?:trading )?(?:days?|bars?|candles?)(?! (?:high|low|ema|sma|wma|hma|dma|ma|moving|average|rsi))/g, "maxBarsInTrade");
  // "9/21 ema crossover", "the 9 and 21 ema cross"
  src = src.replace(/(\d+)\s*(?:\/|and|x|-|,)\s*(\d+)[- ]?(?:day |period )?(ema|sma|wma|hma|dma|ma)s?(?: cross(?:over|es)?)?(?! (?:above|below|over|under))/g, (m, a, b, k) => ` ${Math.min(a, b)} ${k} CROSS ${Math.max(a, b)} ${k} `);

  const { indicators, read } = reader(), parts = { entryLong: [], exitLong: [], entryShort: [], exitShort: [] }, exitWords = { and: 0, or: 0 };
  const VERBS = /\b(sell short|short sell|go short|enter short|short|cover|exit short|buy back|go long|enter long|buy|enter|long|sell|exit|square off|get out|close (?:the |my |a )?(?:trade|position))\b(?! (?:term|signal))/g;
  const marks = [...src.matchAll(VERBS)].map((m) => ({ at: m.index, end: m.index + m[0].length, word: m[1] }));
  if (!marks.length || src.slice(0, marks[0].at).replace(/\b(?:i|want|to|please|when|if|,|and|strategy|test|a|that|which|will|would|let|me|should|we|you)\b|,/g, "").trim()) marks.unshift({ at: 0, end: 0, word: "buy" });
  // "supertrend turns green buy, turns red sell": each condition comes before its verb.
  const real = marks.filter((m) => m.end), after = real.length > 0 && real.length < marks.length && !src.slice(real.at(-1).end).replace(/[\s,.]/g, "");
  if (after) { real.forEach((m, i) => { m.body = src.slice(real[i - 1]?.end ?? 0, m.at); }); marks.shift(); }
  let side = "long", last = null; // what "it" stands for
  marks.forEach((m, i) => {
    const key = /^(?:sell short|short sell|go short|enter short|short)$/.test(m.word) ? "entryShort" : /^(?:cover|exit short|buy back)$/.test(m.word) ? "exitShort" : /^(?:go long|enter long|buy|enter|long)$/.test(m.word) ? "entryLong" : side === "short" ? "exitShort" : "exitLong";
    if (key === "entryShort") side = "short"; if (key === "entryLong") side = "long";
    const up = key === "entryLong" || key === "exitShort", body = m.body ?? src.slice(m.end, marks[i + 1]?.at ?? src.length);
    if (/\b(?:opposite|reverse[sd]?|vice versa)\b/.test(body)) return void (parts[key].mirror = true);
    let join = "and";
    for (const bit of body.split(/\s(and|or|but|while|with|plus|as long as|provided)\s|,/)) {
      const t = (bit || "").trim();
      if (!t) continue;
      if (/^(?:and|or|but|while|with|plus|as long as|provided)$/.test(t)) { join = t === "or" ? "or" : "and"; continue; }
      const words = t.replace(/\b(?:when|if|once|whenever|the|a|it|at|on|market|next|open|shares?|stocks?|only|then|position|trade|everything|all|half|me|to|out|of|for|i|want|should|is)\b/g, "").trim(), clean = t.replace(/^(?:(?:when|if|once|whenever|only|it|the|shares?|stocks?|a) )+(?=\S)/, (w) => (/\bit $/.test(w) ? "it " : ""));
      const c = clean.replace("CROSS", up ? "crosses above" : "crosses below"), r = read(c, last, up);
      if (!r) { if (words) skipped.push(t); continue; }
      if (parts[key].length) exitWords[join]++;
      if (parts[key].length && join === "or" && /^entry/.test(key)) notes.push("A buy or short here needs all its conditions to be true, so “or” was read as “and”.");
      if (/^exit/.test(key) && join === "or") set.exitMatch = "any";
      parts[key].push(r); last = r.left; join = "and";
    }
  });
  if (!parts.entryLong.length && !parts.entryShort.length) return { strategy: null, notes, skipped };
  if (set.exitMatch === "any" && [parts.exitLong, parts.exitShort].some((x) => x.length > 2)) notes.push("The exit fires on any one of its conditions.");
  for (const [entry, exit, word] of [["entryLong", "exitLong", "sell"], ["entryShort", "exitShort", "close the short"]]) {
    if (!parts[entry].length || parts[exit].length) continue;
    const asked = parts[exit].mirror, cross = parts[entry].filter((r) => /^crosses/.test(r.op));
    if (cross.length) { parts[exit] = cross.map((r) => ({ ...r, op: FLIP[r.op] })); if (!asked) notes.push(`You didn't say when to ${word}, so it does when the same lines cross back.`); }
    else if (!set.stopLossPct && !set.takeProfitPct && !set.trailingStopPct && !set.maxBarsInTrade) notes.push(`You didn't say when to ${word}, so the first trade stays open to the end. Add a rule for it.`);
  }
  const plain = (list) => list.map((r) => ({ ...r }));
  return { strategy: { indicators, entryLong: plain(parts.entryLong), exitLong: plain(parts.exitLong), entryShort: plain(parts.entryShort), exitShort: plain(parts.exitShort), exitMatch: set.exitMatch || "all", stopLossPct: set.stopLossPct || 0, takeProfitPct: set.takeProfitPct || 0, trailingStopPct: set.trailingStopPct || 0, maxBarsInTrade: set.maxBarsInTrade || 0 }, notes: [...new Set(notes)], skipped };
}
