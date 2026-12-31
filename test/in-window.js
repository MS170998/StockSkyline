// Runs inside the real app window (test build only). Each line of `log` is read by window.mjs.
(async () => {
  const { invoke } = window.__TAURI__.core, log = {};
  const report = (name, v) => invoke("selftest_report", { name, text: JSON.stringify(v) });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (s) => document.querySelector(s);
  const until = async (f, ms = 15000) => { for (let t = 0; t < ms; t += 50) { const v = f(); if (v) return v; await wait(50); } throw new Error(`Waited too long for ${f}`); };
  const step = async (name, f) => { try { log[name] = await f(); } catch (e) { log[name] = `FAILED ${e?.message || e} ${e?.stack || ""}`; } await report("log.json", log); };
  const answer = async (yes) => { (await until(() => $(yes ? ".askbox .btn:not([data-no])" : ".askbox [data-no]"))).click(); await until(() => !$(".askbox")); };

  await until(() => document.documentElement.dataset.ready, 60000);
  const app = window.app, lists = () => Object.keys(app.state.watchlists);
  const licences = async () => { const m = await until(() => $(".licences")?.closest("details")); m.open = true; await until(() => /MIT License/.test(m.textContent)); m.open = false; };
  await step("welcome", async () => {
    await licences(); await wait(500);
    await invoke("selftest_picture", { name: "welcome.tiff" }); await wait(300);
    const out = [document.title, $(".hello h1").textContent, !$("#splash")];
    $("[data-ok]").click(); out.push($("#modal").classList.contains("hidden"));
    $(".brand").click(); await licences(); out.push($(".hello h1").textContent);
    await invoke("selftest_picture", { name: "about.tiff" }); await wait(300);
    // The charts carry no logo, so the credit under About must be in plain sight.
    out.push($("[data-credit] a[href='https://www.tradingview.com/']").checkVisibility(), $("#wsChart a[href*='tradingview.com']") === null); app.closeModal();
    $("#settingsBtn").click(); out.push(!!$(".hello")); app.closeModal();
    return out;
  });
  // What the menu bar and the look button do.
  await step("menu", async () => {
    const press = async (id) => { await window.__TAURI__.event.emit("menu", id); await wait(150); }, out = [], look = () => document.documentElement.dataset.theme;
    for (const id of ["go-markets", "go-chart"]) { await press(id); out.push($("#rail .active").dataset.ws); }
    for (const id of ["settings", "keys", "search", "about"]) { await press(id); out.push(!$("#modal").classList.contains("hidden")); app.closeModal(); }
    await press("look"); out.push(look()); await invoke("selftest_picture", { name: "light.tiff" }); await wait(300); await press("look"); out.push(look());
    return out;
  });
  await step("maths", async () => { await report("maths.json", await (__CALC__)("/lib/", __SETS__)); return true; });
  await step("list", async () => {
    const out = [];
    await until(() => $("#wlNew"));
    const box = async () => { $("#wlNew").click(); return until(() => $("#wlName")); };
    await box(); app.closeModal(); out.push(lists().length);
    (await box()).value = "Test list"; $("#wlOwn").requestSubmit(); await wait(200); out.push(lists().length);
    $("#wlDel").click(); await answer(false); out.push(lists().length);
    $("#wlDel").click(); await answer(true); out.push(lists().length);
    return out;
  });
  await step("drawings", async () => {
    const d = () => app.active.drawings.items.length, out = [];
    app.active.drawings.items.push({ id: "t", type: "hline", points: [{ time: 1, price: 1 }] });
    app.saveDrawings(app.active.cfg.symbol, app.active.drawings.items);
    $('[data-act="delete"]').click(); await answer(false); out.push(d());
    $('[data-act="delete"]').click(); await answer(true); out.push(d());
    return out;
  });
  await step("own indicator", async () => {
    const { api } = await import("/js/api.js"), { BY_ID } = await import("/lib/indicators.js");
    const files = async () => (await api.customList()).map((x) => `${x.file}${x.error || ""}`);
    const { file, id } = await api.saveCustom("zz test", await api.customSource("trend-signals.js"));
    const list = await files(), known = !!BY_ID[id];
    await api.removeCustom(file);
    return [list, id, known, (await files()).length, !!BY_ID[id]];
  });
  await step("pages", async () => {
    const seen = [];
    for (const b of [...document.querySelectorAll("#rail button")].slice(0, 6)) { b.click(); await wait(600); seen.push(b.textContent.trim()); }
    $("#rail button").click();
    for (const b of document.querySelectorAll("[data-tab]")) { b.click(); await wait(120); }
    return seen;
  });
  // A person adds a bot that runs on this computer (practice-bot.js), asks it about a chart, and keeps what it marked.
  await step("bots", async () => {
    const { api } = await import("/js/api.js"), out = {}, side = (s) => $(`#sideBody ${s}`), was = app.active.cfg.symbol, tf = app.active.cfg.tf;
    const type = (s, v) => { const el = $(s); el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); }, picture = async (name) => { await wait(400); await invoke("selftest_picture", { name }); await wait(300); };
    const rows = Array.from({ length: 160 }, (_, i) => { const c = 100 + 8 * Math.sin(i / 11) + i / 40; return `${new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)},${c - 0.4},${c + 1},${c - 1},${c},${1000 + i}`; });
    const { symbol } = await api.importBars("PRACTICE.csv", `time,open,high,low,close,volume\n${rows.join("\n")}`);
    app.setSymbol(symbol); await until(() => app.active.cfg.symbol === symbol && app.active.bars.length === 160);
    try {
      app.panels.showSide("bot"); await until(() => side("[data-new-bot]")); await picture("bot-none.tiff");
      side("[data-new-bot]").click();
      type('[data-v="url"]', "__BOT__"); type('[data-v="key"]', "wrong"); $("[data-go]").click();
      out.wrong = await until(() => /refused/.test($("[data-say]")?.textContent) && $("[data-say]").textContent);
      type('[data-v="key"]', "practice-key"); $("[data-go]").click();
      await until(() => $('select[data-v="model"]')); out.models = [...$('select[data-v="model"]').options].map((o) => o.value); await picture("bot-add.tiff");
      const pick = (id) => { const model = $('select[data-v="model"]'); model.value = id; model.dispatchEvent(new Event("input")); };
      // Closing the window while the slow model is tested saves nothing.
      pick("big"); $("[data-go]").click(); await wait(300); app.closeModal(); await wait(1800); out.closed = [(await api.botList()).length, Boolean(side("[data-new-bot]"))];
      side("[data-new-bot]").click(); type('[data-v="url"]', "__BOT__"); type('[data-v="key"]', "practice-key"); $("[data-go]").click();
      // Another key while the list is on its way: that list no longer counts, and the cursor stays where it was.
      $('[data-v="key"]').focus(); type('[data-v="key"]', "practice-ke"); await wait(600); out.late = [Boolean($('select[data-v="model"]')), document.activeElement === $('[data-v="key"]'), $("[data-go]").disabled];
      type('[data-v="key"]', "practice-key"); $("[data-go]").click(); await until(() => $('select[data-v="model"]'));
      pick("small"); type('[data-v="name"]', "Practice bot"); $("[data-go]").click();
      await until(() => side(".bot-ideas")); await picture("bot-ready.tiff");
      side("[data-manage]").click(); await until(() => $('[data-act="edit"]')); $('[data-act="edit"]').click(); $('[data-v="name"]').focus(); type('[data-v="name"]', "Practice b"); await until(() => $('select[data-v="model"]').options.length > 1);
      out.typing = [document.activeElement === $('[data-v="name"]'), $('[data-v="name"]').value, $('select[data-v="model"]').value]; app.closeModal();
      // A share that is still loading has no prices to send yet: the ones on the chart are the last share's.
      app.active.load(); side("[data-what]").click(); out.loading = $("#modal").classList.contains("hidden"); await until(() => !app.active.loading);
      side("[data-idea]").click(); await until(() => side(".bot-items")); out.cursor = document.activeElement === side("[data-q]");
      out.items = [...document.querySelectorAll(".bot-items b")].map((b) => b.textContent); out.before = app.getDrawings(symbol).length;
      side('[data-put$=":all"]').click(); await until(() => app.getDrawings(symbol).length === 3 && side('[data-put="1:0"]').textContent === "Remove"); out.alerts = (await api.alertList()).filter((a) => a.symbol === symbol).length; await picture("bot-answer.tiff");
      side('[data-put="1:0"]').click(); await until(() => app.getDrawings(symbol).length === 2);
      side('[data-put="1:4"]').click(); await until(() => /came from Practice bot/.test($("#tRead")?.textContent)); out.rules = document.querySelectorAll('[data-g="entryLong"] .rule').length; await picture("bot-strategy.tiff"); $("#bottomToggle").click();
      const [bot] = await api.botList(), no = (p) => p.then(() => "ALLOWED", (e) => String(e));
      const ask = (url) => no(invoke("net_fetch", { url, method: "GET", headers: [["Authorization", "Bearer {{key}}"]], body: null, bot: { secret: bot.id, wait: 5 } }));
      out.elsewhere = [await ask("https://example.com/"), await ask("http://localhost:1/"), await ask("http://example.com/")];
      type("#sideBody [data-q]", "And now?"); side(".bot-ask").requestSubmit(); await until(() => document.querySelectorAll(".bot-say").length === 2);
      side("[data-what]").click(); out.sent = $(".bot-sent").textContent.split("\n").filter((l) => /^\d{4}-/.test(l)).length; app.closeModal();
      side("[data-manage]").click(); await until(() => $('[data-act="del"]')); await picture("bot-list.tiff"); $('[data-act="del"]').click(); await answer(true); await until(() => side("[data-new-bot]")); out.left = (await api.botList()).length;
      out.gone = await ask("__BOT__/v1/models");
    } finally {
      for (const b of await api.botList()) await api.removeBot(b.id);
      for (const a of await api.alertList()) await api.removeAlert(a.id);
      app.closeModal(); app.setSymbol(was, app.active, tf); app.panels.showSide("watchlist");
    }
    return out;
  });
  // The first chart is the Nifty, an index. The planner starts with a share instead, and never offers shares of an index.
  await step("planner", async () => {
    const said = async () => { await wait(300); return (await until(() => !/Getting the price/.test($("#wsPage").textContent) && $("#plOut"))).textContent; };
    $('#rail [data-ws="planner"]').click();
    const first = await said();
    app.desk.go("planner", { s: "NSE:NIFTY" });
    const second = await said();
    $("#rail button").click();
    return [first, second];
  });
  await step("tabs", async () => [...document.querySelectorAll("button[data-tab]")].map((b) => b.textContent.trim()));
  await step("refused", async () => {
    const no = (p) => p.then(() => "ALLOWED", () => "refused");
    return Promise.all([
      no(invoke("file_write", new Uint8Array([1]), { headers: { path: encodeURIComponent("../outside.txt") } })), no(invoke("file_remove", { path: "data/../../x" })),
      no(fetch("http://example.com/")), no(invoke("net_fetch", { url: "file:///etc/hosts", method: "GET", headers: [], body: null })),
      no(invoke("open_link", { url: "file:///etc/hosts" })), no(invoke("plugin:opener|open_path", { path: "/etc/hosts" })), no(invoke("plugin:dialog|open", { options: {} })),
    ]);
  });
  // Without round buttons in full screen, the side bar closes the gap it leaves for them, and opens it again after.
  await step("full screen", async () => {
    const html = document.documentElement, out = [], full = () => html.hasAttribute("data-full");
    if (html.dataset.system !== "mac") return [true, false];
    for (const act of ["full", "unfull"]) { await invoke("selftest_window", { act }); await wait(4000); out.push(full()); }
    return out;
  });
  await step("minimised", async () => {
    let n = 0;
    const id = setInterval(() => n++, 1000);
    await invoke("selftest_window", { act: "minimize" });
    await wait(1500);
    const from = n, t = Date.now();
    await wait(12000);
    const counted = n - from, seconds = (Date.now() - t) / 1000;
    clearInterval(id);
    await invoke("selftest_window", { act: "restore" });
    return { counted, seconds };
  });
  // Only noted, never a failure: a test computer abroad can be turned away by some sites.
  await step("internet", async () => {
    const out = {};
    for (const [name, url] of [["yahoo", "https://query1.finance.yahoo.com/v8/finance/chart/RELIANCE.NS?range=5d&interval=1d"], ["nse", "https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv"], ["binance", "https://data-api.binance.vision/api/v3/ping"]])
      out[name] = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(12000) }).then(async (r) => `${r.status}, ${(await r.arrayBuffer()).byteLength} bytes`, (e) => String(e.cause?.message || e));
    return out;
  });
  log.errors = window.__errs;
  log.done = true;
  await report("log.json", log);
  // The last change, then straight out.
  app.state.watchlists["Saved on the way out"] = ["NSE:TCS"];
  app.persist();
  invoke("selftest_window", { act: "close" });
})();
