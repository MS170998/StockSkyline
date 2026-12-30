// Turns everyday English into a scan rule: "midcap companies with high roe and low debt" becomes
// "index is midcap and roe > 15 and debt < 0.5". A fixed list of phrases, nothing is sent anywhere. The
// rule is shown, so it can be changed, and words that aren't on the list are handed back.

const FIELD = [
  ["profitgrowth", "(?:net )?(?:profits?|earnings?|eps) growth|growth in (?:profits?|earnings?)"], ["salesgrowth", "(?:sales|revenue|turnover) growth|growth in (?:sales|revenue)"],
  ["pe", "p ?/ ?e(?: ratio)?|pe(?: ratio)?|price to earnings?|price earnings ratio"], ["pb", "p ?/ ?b(?: ratio)?|pb(?: ratio)?|price to book"],
  ["roe", "roe|returns? on equity|roce|returns? on capital(?: employed)?"], ["debt", "(?:total )?debt(?: to | ?/ ?|-to-)equity(?: ratio)?|d ?/ ?e|debt|borrowings?|leverage"],
  ["margin", "(?:net |profit |net profit )margins?|margins?"], ["cap", "market ?cap(?:itali[sz]ation)?|market value|company size"],
  ["turnover", "(?:money|value) traded|turnover|traded value"], ["volume", "(?:trading )?volumes?"], ["delivery", "delivery(?: percent(?:age)?)?|delivered"],
  ["rsi", "rsi|relative strength index"], ["beta", "beta"], ["volatility", "volatility"], ["strength", "(?:relative )?strength(?: rank)?"],
  ["quality", "quality(?: score)?"], ["value", "value(?: score)?"], ["growth", "growth(?: score)?"], ["momentum", "momentum(?: score)?"], ["lowrisk", "low risk score"],
  ["price", "(?:share |stock )?price|ltp|cmp|trading"],
];
const ANY = FIELD.map(([, re]) => `(?:${re})`).join("|"), NUM = "(-?\\d[\\d,]*(?:\\.\\d+)?)\\s*(%|percent|x|times|crores?|cr|lakhs?|lacs?|k)?(?![a-z\\d])";
const MORE = "(?:is |are |of )?(?:at least|above|over|more than|greater than|higher than|bigger than|>=?|exceeding|min(?:imum)?(?: of)?)", LESS = "(?:is |are |of )?(?:at most|below|under|less than|lower than|smaller than|<=?|up ?to|max(?:imum)?(?: of)?|within)";
const fieldOf = (text) => FIELD.find(([, re]) => new RegExp(`^(?:${re})$`).test(text))[0];
const unit = (u) => ({ crore: "cr", crores: "cr", cr: "cr", lakh: " lakh", lakhs: " lakh", lac: " lakh", lacs: " lakh", k: "k", times: "x", x: "x" }[u] || "");
const amount = (n, u, f) => `${n.replace(/,/g, "")}${f === "volume" || !/x|times/.test(u || "") ? unit(u) : ""}`;
const HIGH = "(?:very )?(?:high|good|strong|healthy|great|excellent|rising|big|large|solid)", LOW = "(?:very )?(?:low|little|small|less|minimal|manageable)";
// What "high" and "low" stand for. Round, common yardsticks; the rule on screen can be changed.
const IS_HIGH = { roe: "roe > 15", margin: "margin > 15", profitgrowth: "profitgrowth > 15", salesgrowth: "salesgrowth > 15", pe: "pe > 40", pb: "pb > 5", debt: "debt > 1", cap: "cap > 20000cr", turnover: "turnover > 50cr", volume: "volume > 2x", delivery: "delivery > 60", rsi: "rsi > 70", beta: "beta > 1.2", volatility: "volatility > 45", strength: "strength > 80", momentum: "momentum > 80", quality: "quality > 70", value: "value > 70", growth: "growth > 70", price: "price > 1000" };
const IS_LOW = { roe: "roe < 8", margin: "margin < 5", profitgrowth: "profitgrowth < 5", salesgrowth: "salesgrowth < 5", pe: "pe < 20", pb: "pb < 2", debt: "debt < 0.5", cap: "cap < 5000cr", turnover: "turnover < 1cr", volume: "volume < 0.5x", delivery: "delivery < 30", rsi: "rsi < 30", beta: "beta < 0.8", volatility: "volatility < 25", strength: "strength < 20", momentum: "momentum < 20", quality: "quality < 30", value: "value < 30", growth: "growth < 30", price: "price < 100" };
const SECTOR = [["(?:private |public |psu )?banks?|banking", "sector is financial and name is bank"], ["nbfcs?|financials?|finance|lenders?|insurance", "sector is financial"], ["it|tech|technology|software", "sector is information technology"], ["pharma(?:ceuticals?)?|health ?care|hospitals?|medicines?", "sector is healthcare"], ["autos?|automobiles?|cars?|vehicles?", "sector is automobile"], ["fmcg|consumer goods|food", "sector is fast moving"], ["metals?|steel|mining", "sector is metals"], ["oil(?: and | & |, )?(?:gas)?|gas|energy|refiner(?:y|ies)", "sector is oil"], ["power|electricity", "sector is power"], ["real ?(?:estate|ty)|property", "sector is realty"], ["chemicals?", "sector is chemicals"], ["capital goods|engineering|defen[cs]e|industrials?", "sector is capital goods"], ["cement|construction materials?|building materials?", "sector is construction materials"], ["construction|infra(?:structure)?", "sector is construction"], ["consumer durables?|appliances?|electronics", "sector is consumer durables"], ["retail(?:ers)?|hotels?|travel|consumer services?", "sector is consumer services"], ["media|entertainment", "sector is media"], ["telecom(?:munications?)?", "sector is telecommunication"], ["textiles?|garments?", "sector is textiles"]];
const AVG = "(?:day |days )?(?:moving )?(?:average|avg|dma|ema|sma|ma)";
const TIME = [["(?:1 |one |a |last |this |past |in a |over a |in the last )?(?:week|5 days)", "week"], ["(?:1 |one |a |last |this |past )?month", "month"], ["(?:3|three|last 3|past 3) months|quarter", "quarter"], ["(?:6|six|last 6|past 6) months|half ?year", "halfyear"], ["today|1 day|one day|a day|this session", "change"]];
const span = (t) => (t ? TIME.find(([re]) => new RegExp(`^(?:${re})$`).test(t.trim()))?.[1] : "change") || "change", WHEN = `(?:\\s*(?:in|over|during|for)?\\s*(?:the |a )?(?:last |past )?(${TIME.map(([re]) => re).join("|")}))`;

// "20% roe" says at least 20; "pe of 20" says no more than 20.
const about = (f, n, u) => `${f} ${["pe", "pb", "debt", "beta", "volatility", "price"].includes(f) ? "<=" : ">="} ${amount(n, u, f)}`;

// [phrase, rule]. The first phrase that fits wins, so longer ones come before the words inside them.
const RULES = [
  [`(${ANY})\\s*(?:is |are )?between ${NUM} (?:and|to|-) ${NUM}`, (m) => { const f = fieldOf(m[1]); return `${f} >= ${amount(m[2], m[3] || m[5], f)} and ${f} <= ${amount(m[4], m[5] || m[3], f)}`; }],
  [`(${ANY})\\s*${MORE}\\s*(?:rs\\.? ?|₹ ?)?${NUM}`, (m) => { const f = fieldOf(m[1]); return `${f} > ${amount(m[2], m[3], f)}`; }],
  [`(${ANY})\\s*${LESS}\\s*(?:rs\\.? ?|₹ ?)?${NUM}`, (m) => { const f = fieldOf(m[1]); return `${f} < ${amount(m[2], m[3], f)}`; }],
  [`${MORE}\\s*${NUM}\\s*(${ANY})`, (m) => { const f = fieldOf(m[3]); return `${f} > ${amount(m[1], m[2], f)}`; }], [`${LESS}\\s*${NUM}\\s*(${ANY})`, (m) => { const f = fieldOf(m[3]); return `${f} < ${amount(m[1], m[2], f)}`; }],
  [`${NUM}\\s*(?:or more |or above |plus |\\+ ?)?(?:of )?(${ANY})`, (m) => about(fieldOf(m[3]), m[1], m[2])], [`(${ANY})\\s*(?:is |are |of |at |around )?(?:rs\\.? ?|₹ ?)?${NUM}`, (m) => about(fieldOf(m[1]), m[2], m[3])],
  [`(?:up|gained|gaining|rose|risen|rallied|returned)\\s*(?:by )?(?:${MORE}\\s*)?${NUM}${WHEN}?`, (m) => `${span(m[3])} > ${amount(m[1])}`], [`(?:down|fell|fallen|lost|dropped|falling)\\s*(?:by )?(?:${MORE}\\s*)?${NUM}${WHEN}?`, (m) => `${span(m[3])} < -${amount(m[1])}`],
  [`within ${NUM} (?:of|from) (?:its |their |the |a )?(?:52[- ]?weeks?|1 year|one year|yearly|year) highs?`, (m) => `fromhigh > -${m[1]}`], [`within ${NUM} (?:of|from) (?:its |their |the |a )?(?:52[- ]?weeks?|1 year|one year|yearly|year) lows?`, (m) => `fromlow < ${m[1]}`],
  ["(?:near|close to|around)(?: its| their| the| a)? (?:52[- ]?weeks?|yearly|1 year|one year|all time) highs?", "fromhigh > -5"], ["(?:near|close to|around)(?: its| their| the| a)? (?:52[- ]?weeks?|yearly|1 year|one year) lows?", "fromlow < 5"],
  ["(?:new |at |hit(?:ting)? )?(?:a |its |their )?(?:52[- ]?weeks?|yearly|1 year|one year) highs?", "signal is high52"], ["(?:new |at |hit(?:ting)? )?(?:a |its |their )?(?:52[- ]?weeks?|yearly|1 year|one year) lows?", "signal is low52"],
  [`(?:price )?(?:is |are |trading )?above (?:its |their |the )?(20|50|100)[- ]?${AVG}`, (m) => `dma${m[1]} > 0`], [`(?:price )?(?:is |are |trading )?below (?:its |their |the )?(20|50|100)[- ]?${AVG}`, (m) => `dma${m[1]} < 0`],
  ["golden cross(?:over)?", "signal is cross-up"], ["death cross(?:over)?", "signal is cross-down"],
  ["debt[- ]?free|zero debt|no debt|without (?:any )?debt|almost no debt", "debt < 0.05"],
  ["(?:growing|rising|increasing|improving) (?:profits?|earnings?)|profits? (?:is |are )?(?:growing|rising)", "profitgrowth > 10"], ["(?:growing|rising|increasing|improving) (?:sales|revenues?)|(?:sales|revenues?) (?:is |are )?(?:growing|rising)", "salesgrowth > 10"], ["fast[- ]?growing|high[- ]?growth|growth (?:stocks?|shares?|companies)", "growth > 70"], ["loss[- ]?making|making losses", "margin < 0"], ["profitable|profit[- ]?making|making profits?", "margin > 0"],
  [`${HIGH} (${ANY})`, (m) => IS_HIGH[fieldOf(m[1])]], [`${LOW} (${ANY})`, (m) => IS_LOW[fieldOf(m[1])]], [`(${ANY}) (?:is |are )?${HIGH}`, (m) => IS_HIGH[fieldOf(m[1])]], [`(${ANY}) (?:is |are )?${LOW}`, (m) => IS_LOW[fieldOf(m[1])]],
  ["good quality|quality|fundamentally (?:strong|good|sound)|(?:strong|good|sound) fundamentals", "quality > 70"], ["undervalued|cheap|inexpensive|value (?:stocks?|shares?|buys?)|value for money", "value > 70"], ["overvalued|expensive|costly", "value < 20"], ["low[- ]?risk|safe|stable|steady|defensive|calm", "lowrisk > 70"], ["high[- ]?risk|risky|volatile", "lowrisk < 20"],
  ["oversold", "rsi < 30"], ["overbought", "rsi > 70"], ["(?:in (?:an )?)?up ?trend(?:ing)?|trending(?: up)?|bullish", "dma50 > 0 and strength > 70"], ["(?:in (?:a )?)?down ?trend(?:ing)?|trending down|bearish", "dma50 < 0 and strength < 30"], ["momentum|leaders?|outperform(?:ers?|ing)", "strength > 80"], ["laggards?|underperform(?:ers?|ing)", "strength < 20"],
  ["break(?:ing|s)? ?out|breakouts?", "signal is breakout"], ["break(?:ing|s)? ?down|breakdowns?", "signal is breakdown"], ["(?:unusual|heavy|huge|big) volumes?|volume (?:spikes?|shocks?|surges?|bursts?)", "volume > 3x"], ["(?:being )?accumulat(?:ed|ion)|quiet buying", "signal is delivery"],
  ["double[- ]bottoms?|w pattern", "signal is double-bottom"], ["double[- ]tops?|m pattern", "signal is double-top"], ["cup (?:and|&|with)(?: a)? handles?", "signal is cup-handle"], ["ascending triangles?", "signal is triangle-up"], ["descending triangles?", "signal is triangle-down"], ["(?:symmetrical )?triangles?", "signal is triangle"], ["vcp|volatility contraction(?: pattern)?|tightening|contracting", "signal is tightening"], ["tight ranges?|consolidat(?:ing|ion)|nr7|squeeze", "signal is squeeze"], ["bullish engulfing", "signal is bull-engulf"], ["bearish engulfing", "signal is bear-engulf"], ["inside (?:days?|bars?)", "signal is inside"],
  ["gap(?:ped|ping)?[- ]?ups?", "gap >= 2"], ["gap(?:ped|ping)?[- ]?downs?", "gap <= -2"], ["(?:top )?gainers?|rising|risers?|green|up today", "change > 0"], ["(?:top )?losers?|falling|fallers?|red|down today", "change < 0"], ["upper circuits?|upper band", "signal is upper-band"], ["lower circuits?|lower band", "signal is lower-band"], ["new(?:ly)? list(?:ed|ings?)|recent(?:ly)? list(?:ed|ings?)|recent ipos?|ipos?", "signal is new-listing"],
  ["nifty ?(50|100|200|500)", (m) => `index is nifty ${m[1]}`], ["nifty next ?50", "index is nifty next 50"], ["(?:nifty )?bank ?nifty|nifty bank", "index is nifty bank"], ["nifty midcap(?: ?150)?|mid[- ]?(?:cap|size)s?(?:d)?(?: ?150)?", "index is midcap"], ["nifty smallcap(?: ?250)?|small[- ]?caps?(?: ?250)?", "index is smallcap"], ["(?:large|big|mega)[- ]?caps?|blue ?-?chips?", "index is nifty 100"], ["f ?(?:&|and) ?o|(?:with |in )?futures(?: and options)?|derivatives?", "index is futures"],
  ["liquid|actively traded|high liquidity", "turnover > 10cr"], ["penny", "price < 20"],
  ...SECTOR,
].map(([re, rule]) => [new RegExp(`(?<![a-z\\d])(?:${re})(?![a-z\\d])`, "g"), rule]);
const FILLER = /^(?:a|an|the|all|any|some|me|my|i|we|to|of|in|on|at|is|are|be|has|have|having|had|with|that|which|whose|who|this|these|those|their|its|it|for|from|by|as|and|or|but|also|then|now|currently|right|please|show|find|give|list|get|want|need|search|looking|look|see|tell|what|where|whats|shares?|stocks?|companies|company|names?|scrips?|sector|sectors|business(?:es)?|industry|indian?|nse|bse|market|markets|trading|traded|listed|good|best|top|great|nice|just|only|very|really|today|day|ones?|there|were|was|do|does|can|you|could|would|should|like|been|being|not|no|rs|₹|\+|,|\.)$/;

/** { q, skipped }: the rule, empty when nothing was recognised, and the words it couldn't use. */
export function understandScan(text) {
  let src = ` ${String(text || "").toLowerCase().replace(/[“”"'’?!;:()]/g, " ").replace(/\s+/g, " ")} `.replace(/,(?!\d)/g, " , ").replace(/\.(?!\d)/g, " ");
  const found = [];
  for (const [re, rule] of RULES) src = src.replace(re, (...m) => {
    const at = m.at(-2), q = typeof rule === "function" ? rule(m) : rule;
    if (!q) return m[0];
    found.push({ at, end: at + m[0].length, q });
    return "\u0001".repeat(m[0].length); // the same length, so places in the sentence don't move
  });
  found.sort((a, b) => a.at - b.at);
  const groups = [];
  found.forEach((f, i) => {
    const before = src.slice(i ? found[i - 1].end : 0, f.at).trim().split(/\s+/), many = / and /.test(f.q);
    const no = /^(?:not|no|non|without|except|excluding|avoid|isn't|aren't)$/.test(before.filter((w) => !/^(?:in|a|the|any|are|is|and|or|,)$/.test(w)).at(-1) || "");
    const q = no ? `not (${f.q})` : f.q;
    if (i && before.length === 1 && before[0] === "or") groups.at(-1).push(many && !no ? `(${q})` : q); else groups.push([q]);
  });
  const seen = new Set();
  const q = groups.map((g) => (g.length > 1 ? `(${g.join(" or ")})` : g[0])).filter((x) => !seen.has(x) && seen.add(x)).join(" and ");
  const skipped = src.replace(/\u0001+/g, " ").split(/\s+/).filter((w) => w && !FILLER.test(w) && !/^(?:without|except|excluding|avoid|non)$/.test(w));
  return { q, skipped: [...new Set(skipped)] };
}
