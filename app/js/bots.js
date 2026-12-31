// The "Ask a bot" tab, and the window where a person adds their own bots. What is sent, and what is taken
// from an answer, is decided in lib/bot-chat.js. Nothing reaches the chart until Add is pressed.
import { api, esc, fmtPrice, ticker } from "./api.js";
import { newUid } from "./chart.js";
import { BY_ID } from "../lib/indicators.js";
import { isIntraday } from "../lib/series.js";
import { describe, labels, question, readAnswer, wordsHtml } from "../lib/bot-chat.js";
import { askYes } from "../bridge/ask.js";

const SENDS = [[0, "No prices"], [60, "Last 60 bars"], [150, "Last 150 bars"], [300, "Last 300 bars"]];
const IDEAS = ["Explain this chart in simple words", "Mark support and resistance", "What could go wrong here?", "Write a strategy to test on this chart"];
const OWN = { body: '{\n  "question": "{{question}}",\n  "instructions": "{{instructions}}"\n}', header: "Authorization: Bearer {{key}}" };
const COG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg>';

/** Redraws part of the page. Whatever was being typed in gets the cursor back, so no letter goes astray. */
function keepTyping(root, redraw) {
  const at = root.contains(document.activeElement) ? document.activeElement : null, name = at?.getAttributeNames().find((n) => n.startsWith("data-"));
  const from = at?.selectionStart, to = at?.selectionEnd;
  redraw();
  const same = name && root.querySelector(`[${name}="${CSS.escape(at.getAttribute(name))}"]`);
  same?.focus({ preventScroll: true });
  if (from != null) same?.setSelectionRange(from, to);
}

export function initBots(app, side) {
  let bots = [], turns = [], busy = null, clock = null, draft = "";
  const $ = (s) => side.querySelector(s), here = () => side.dataset.tab === "bot";
  const current = () => bots.find((b) => b.id === app.state.bot) || bots[0];
  const count = () => { const n = app.state.botBars ?? 60; return SENDS.some(([v]) => v === n) ? n : 60; };

  // ---------- the chart, as a bot gets to see it ----------
  function chart() {
    const p = app.active;
    if (!p?.bars?.length || p.loading) return null;
    const bars = p.replay ? p.bars.slice(0, p.replay.index + 1) : p.bars, { symbol, tf } = p.cfg, times = labels(bars, { daily: !isIntraday(tf), utc: app.settings.utc });
    const indicators = p.cfg.indicators.filter((i) => !i.hidden && BY_ID[i.id]).slice(0, 12).map((i) => {
      const def = BY_ID[i.id], res = p.indResults?.[i.uid] || {}, at = p.shown.length - 1;
      const values = def.outputs.map((o) => [def.outputs.length > 1 ? o.label || o.key : "", res[o.key]?.[at]]).filter(([, v]) => Number.isFinite(v));
      return { name: `${def.name} ${p.indicatorParamsLabel(i)}`.trim(), values };
    }).filter((i) => i.values.length);
    return { symbol, tf, bars, times, words: describe({ name: ticker(symbol), symbol, tf, bars, times, indicators, count: count() }) };
  }
  // Only questions this bot answered go along: what another bot was told stays with that one.
  const said = (next) => [...turns.flatMap((t, i) => (t.who === "bot" && t.bot === current().id ? [{ role: "user", content: turns[i - 1].text, about: turns[i - 1].about }, { role: "assistant", content: t.said.slice(0, 6000) }] : [])), { role: "user", content: next }];

  // ---------- asking ----------
  async function ask(text) {
    const bot = current(), seen = chart();
    if (!bot || busy || !text.trim()) return;
    if (!seen) return app.toast("The chart has no prices yet. Wait a moment, or open another share.", "err");
    const mine = (busy = { since: Date.now(), job: newUid() }), sent = question(seen.words, said(text.trim()));
    turns.push({ who: "me", text: text.trim(), about: `${ticker(seen.symbol)} ${seen.tf}` });
    draft = "";
    clock = setInterval(() => { const s = $("[data-secs]"); if (s) s.textContent = `${Math.round((Date.now() - mine.since) / 1000)} s`; }, 1000);
    draw();
    $("[data-q]")?.focus({ preventScroll: true });
    let turn;
    try {
      const got = await api.askBot(bot.id, sent, mine.job), a = readAnswer(got.text, seen);
      turn = { who: "bot", bot: bot.id, name: bot.name, ...a, cut: got.cut, symbol: seen.symbol, tf: seen.tf };
    } catch (e) { turn = { who: "error", text: e.message, again: text }; }
    if (busy !== mine) return; // stopped, or a new chat was started
    turns.push(turn);
    done();
  }
  const done = () => { clearInterval(clock); busy = null; draw(); };
  const callOff = () => { if (busy) api.stopBot(busy.job); };
  const stop = () => { callOff(); turns.push({ who: "error", text: "Stopped. The bot may still finish its answer at its end." }); done(); };

  // ---------- what an answer can add ----------
  const saying = (i) => {
    const pts = i.drawing?.points;
    if (i.kind === "alert") return { above: "When the price goes above ", below: "When the price goes below ", crosses: "When the price crosses " }[i.when] + fmtPrice(i.price);
    if (i.kind === "strategy") return "Fills in the strategy tester, for you to check first";
    if (i.drawing.type === "rect") return pts.map((p) => p.price).sort((a, b) => a - b).map((v) => fmtPrice(v)).join(" to ");
    return [...new Set(pts.map((p) => fmtPrice(p.price)))].join(" to ");
  };
  async function put(turn, item) {
    if (item.kind === "strategy") return app.panels.showStrategy(item.strategy, `These rules came from ${turn.name}. Check them, then press Run on chart.`);
    if (item.kind === "alert") {
      item.done = (await api.addAlert({ ...item.alert, symbol: turn.symbol, tf: turn.tf })).id;
      if ("Notification" in window && Notification.permission === "default") Notification.requestPermission();
    } else {
      item.done = newUid();
      app.saveDrawings(turn.symbol, [...app.getDrawings(turn.symbol), { ...item.drawing, id: item.done }]);
    }
  }
  async function takeBack(turn, item) {
    if (item.kind === "alert") await api.removeAlert(item.done);
    else app.saveDrawings(turn.symbol, app.getDrawings(turn.symbol).filter((d) => d.id !== item.done));
    item.done = null;
  }
  async function press(t, i) {
    const turn = turns[t], many = i === "all", some = many ? turn.items.filter((x) => x.kind !== "strategy" && !x.done) : [turn.items[i]];
    try { for (const x of some) await (x.done ? takeBack : put)(turn, x); } catch (e) { app.toast(e.message, "err"); }
    if (some[0]?.kind !== "strategy" && turn.symbol !== app.active?.cfg.symbol) app.toast(`Changed on the ${ticker(turn.symbol)} chart, which isn't open now.`);
    draw(true);
  }

  // ---------- the tab ----------
  const itemHtml = (x, t, i) => `<li><div><b>${esc(x.title)}</b> <span>${esc(saying(x))}</span>${x.label ? `<div class="sub">${esc(x.label)}</div>` : ""}</div><button class="btn small" data-put="${t}:${i}">${x.kind === "strategy" ? "Open" : x.done ? "Remove" : "Add"}</button></li>`;
  const turnHtml = (t, n) => {
    if (t.who === "me") return `<div class="bot-me"><div>${esc(t.text)}</div><span>${esc(t.about)}</span></div>`;
    if (t.who === "error") return `<div class="bot-err" role="alert">${esc(t.text)}${t.again ? ` <button class="linkish" data-again="${n}">Try again</button>` : ""}</div>`;
    const open = t.items.filter((x) => x.kind !== "strategy" && !x.done);
    return `<div class="bot-say"><div class="bot-name">${esc(t.name)}</div>${wordsHtml(t.text || "Here is what I would mark.", esc)}${t.cut ? '<p class="hint-text">The answer was cut off, because it reached the bot\'s limit.</p>' : ""}
      ${t.items.length ? `<ul class="bot-items">${t.items.map((x, i) => itemHtml(x, n, i)).join("")}</ul>${open.length > 1 ? `<button class="btn primary small" data-put="${n}:all">Add all ${open.length}</button>` : ""}` : ""}
      ${t.left ? `<p class="hint-text">${t.left === 1 ? "One suggestion was" : `${t.left} suggestions were`} left out, because the prices, times or rules didn't fit this chart.</p>` : ""}</div>`;
  };
  const draw = (stay = false) => { if (here()) keepTyping(side, () => (bots.length ? drawChat(stay) : drawFirst())); };
  function drawFirst() {
    side.innerHTML = `<div class="bot"><div class="bot-log bot-first"><h4>Ask your own bot about the chart</h4>
      <p>Connect any AI bot you already use, or one that runs on your own computer. It can explain the chart, and suggest lines, alerts and strategies for you to add.</p>
      <button class="btn primary" data-new-bot>Add a bot</button>
      <p class="hint-text">Bots can be wrong. Use the answers for study only. They are not financial advice.</p></div></div>`;
  }
  function drawChat(stay) {
    const was = $(".bot-log")?.scrollTop;
    side.innerHTML = `<div class="bot">
      <div class="bot-top"><select class="in" data-bot aria-label="Bot">${bots.map((b) => `<option value="${esc(b.id)}"${b === current() ? " selected" : ""}>${esc(b.name)}</option>`).join("")}</select>${turns.length ? '<button class="btn small" data-clear>New chat</button>' : ""}<button class="tb icon" data-manage title="Your bots" aria-label="Your bots">${COG}</button></div>
      <div class="bot-log" aria-live="polite">${turns.map(turnHtml).join("") || `<div class="bot-ideas">${IDEAS.map((t) => `<button data-idea="${esc(t)}">${esc(t)}</button>`).join("")}</div><p class="hint-text">Bots can be wrong. Use the answers for study only. They are not financial advice.</p>`}${busy ? `<div class="bot-wait"><i></i>Waiting for an answer <span data-secs>${Math.round((Date.now() - busy.since) / 1000)} s</span></div>` : ""}</div>
      <form class="bot-ask"><textarea class="in" rows="2" data-q placeholder="Ask about this chart" aria-label="Your question">${esc(draft)}</textarea>
        <div class="bot-foot"><select class="in" data-count aria-label="Prices to send">${SENDS.map(([v, t]) => `<option value="${v}"${v === count() ? " selected" : ""}>${t}</option>`).join("")}</select><button type="button" class="linkish" data-what>What is sent?</button><button class="btn ${busy ? "" : "primary"}"${busy ? ' type="button" data-stop' : ""}>${busy ? "Stop" : "Ask"}</button></div>
        <p class="hint-text" data-about></p></form></div>`;
    const log = $(".bot-log");
    log.scrollTop = stay ? was : log.scrollHeight;
    // A long answer starts at its beginning, not its end.
    if (!stay && turns.at(-1)?.who === "bot") log.scrollTop = log.querySelector(".bot-say:last-of-type")?.offsetTop - log.offsetTop - 60;
    const q = $("[data-q]"), form = $(".bot-ask");
    q.oninput = () => { draft = q.value; };
    q.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!busy) form.requestSubmit(); } };
    form.onsubmit = (e) => { e.preventDefault(); ask(q.value); };
    $("[data-bot]").onchange = (e) => { app.state.bot = e.target.value; app.persist(); };
    $("[data-count]").onchange = (e) => { app.state.botBars = Number(e.target.value); app.persist(); };
    onChart();
  }
  function onChart() {
    const el = here() && $("[data-about]"), p = app.active;
    if (el) el.textContent = p ? `About ${ticker(p.cfg.symbol)}, ${p.cfg.tf}. Your holdings and lists are never sent.` : "";
  }
  side.addEventListener("click", (e) => {
    if (!here()) return;
    const b = e.target.closest("button"), d = b?.dataset;
    if (!d) return;
    if ("newBot" in d) edit();
    else if ("manage" in d) manage();
    else if ("stop" in d) stop();
    else if ("what" in d) showSent();
    else if ("clear" in d) { callOff(); turns = []; done(); }
    else if (d.idea) ask(d.idea);
    else if (d.again) { const { again } = turns[d.again]; ask(again); }
    else if (d.put) { const [t, i] = d.put.split(":"); b.disabled = true; press(t, i); }
  });
  function showSent() {
    const seen = chart();
    if (!seen) return app.toast("The chart has no prices yet.", "err");
    const q = question(seen.words, said(draft.trim() || "(your question)")), bot = current();
    app.modal("What is sent", `<p class="note" style="margin-top:0">Exactly this goes to <b>${esc(bot.name)}</b> at ${esc(new URL(bot.url).host)}, and nowhere else.</p><pre class="bot-sent">${esc([q.system, ...q.turns.map((t) => `${t.role === "user" ? "You" : bot.name}:\n${t.content}`)].join("\n\n――――――\n\n"))}</pre>`, { wide: true });
  }
  async function render() {
    bots = await api.botList();
    if (!bots.length) turns = [];
    draw();
  }

  // ---------- your bots ----------
  async function manage() {
    bots = await api.botList();
    if (!bots.length) return edit();
    const card = app.modal("Your bots", bots.map((b) => `<div class="card" style="margin:0 0 8px" data-id="${esc(b.id)}"><div class="top"><div style="min-width:0"><b>${esc(b.name)}</b><div class="sub" style="overflow-wrap:anywhere">${esc([b.model, new URL(b.url).host].filter(Boolean).join(" · "))}</div></div><div class="row-flex" style="flex-wrap:nowrap"><button class="btn small" data-act="edit">Change</button><button class="btn small danger" data-act="del">Remove</button></div></div></div>`).join(""), { foot: '<button class="btn primary" data-add>Add a bot</button>' });
    card.querySelector("[data-add]").onclick = () => edit();
    card.querySelector(".modal-body").onclick = async (e) => {
      const act = e.target.closest("[data-act]"), b = act && bots.find((x) => x.id === act.closest("[data-id]").dataset.id);
      if (!b) return;
      if (act.dataset.act === "edit") return edit(b);
      if (!(await askYes(`Remove ${b.name}?${b.hasKey ? " Its key is deleted from this computer too." : ""}`, "Remove"))) return;
      try { await api.removeBot(b.id); } catch (x) { return app.toast(x.message, "err"); }
      await render();
      if (bots.length) manage(); else app.closeModal();
    };
  }

  function edit(old = null) {
    const v = { name: "", url: "", key: "", model: "", style: "chat", path: "", ...OWN, ...old };
    let hand = old?.style === "own", found = old && !hand ? { url: old.url, style: old.style, models: [{ id: old.model, name: old.model, most: old.most }] } : null;
    // Each lookup and each test has a number. Changing something, or closing the window, makes the one that is
    // running out of date: what it finds is ignored, and a test that is called off saves nothing.
    let turn = 0, working = false, job = null;
    const drop = () => { turn++; working = false; if (job) api.stopBot(job); job = null; };
    const card = app.modal(old ? `Change ${old.name}` : "Add a bot", "", { foot: '<button class="btn" data-hand style="margin-right:auto"></button><button class="btn primary" data-go></button>', closed: drop });
    const get = (s) => card.querySelector(s), body = get(".modal-body"), go = get("[data-go]");
    const field = (k, label, more = "") => `<label class="f">${label}<input data-v="${k}" value="${esc(v[k])}" autocomplete="off" autocapitalize="off" spellcheck="false" ${more}></label>`;
    const say = (text, error = true) => { const el = get("[data-say]"); if (el) { el.textContent = text; el.className = `note${error ? " down" : ""}`; } };
    const paint = () => keepTyping(body, () => {
      const own = hand && v.style === "own";
      body.innerHTML = `${field("url", "Web address", 'placeholder="https://… or http://localhost:…" inputmode="url"')}
        ${field("key", "Key", `type="password" placeholder="${old?.hasKey ? "Saved. Type a new one to replace it" : "Leave empty if your bot doesn't need one"}"`)}
        ${hand ? `<label class="f">How it talks<select data-v="style">${[["chat", "The usual way: /chat/completions"], ["responses", "The newer way: /responses"], ["messages", "The other common way: /messages"], ["agent", "An agent (Agent2Agent, also called A2A)"], ["own", "Something else: I'll describe it"]].map(([k, t]) => `<option value="${k}"${v.style === k ? " selected" : ""}>${t}</option>`).join("")}</select></label>` : ""}
        ${hand ? (v.style === "agent" ? "" : field("model", own ? "Model (only if it needs one)" : "Model")) : found ? `<label class="f">${found.style === "agent" ? "Agent" : "Model"}<select data-v="model">${found.models.length > 1 || !found.models.some((m) => m.id === v.model) ? '<option value="">Pick one</option>' : ""}${found.models.map((m) => `<option value="${esc(m.id)}"${m.id === v.model ? " selected" : ""}>${esc(m.name === m.id ? m.id : `${m.name} (${m.id})`)}</option>`).join("")}</select></label>` : ""}
        ${own ? `<label class="f">What to send (JSON)<textarea class="in" rows="5" data-v="body" spellcheck="false">${esc(v.body)}</textarea></label><p class="note">{{question}}, {{instructions}} and {{model}} are filled in for you.</p>
          ${field("path", "Where the answer is (optional)", 'placeholder="For example: choices.0.message.content"')}${field("header", "Header for the key")}` : ""}
        ${hand || found ? field("name", "Name (optional)", 'maxlength="40" placeholder="What to call it here"') : ""}
        <p class="note" data-say role="status"></p>
        <p class="note">Your question and the prices you choose to send go to this address, under its own terms. The price sources may not allow passing prices on. A bot on your own computer keeps everything here.</p>`;
      get("[data-hand]").textContent = hand ? "Find its models for me" : "Set it up by hand";
      go.textContent = hand || found ? "Test and save" : "Find its models";
      go.disabled = false;
      body.querySelectorAll("[data-v]").forEach((el) => {
        el.oninput = () => {
          const k = el.dataset.v, place = k === "url" || k === "key", again = working || k === "style" || (place && found && !hand);
          v[k] = el.value;
          if (working || place) drop();
          if (place && !hand) found = null; // another address or key can mean other models, so look again
          if (again) paint();
        };
        el.onkeydown = (e) => { if (e.key === "Enter" && el.tagName === "INPUT") { e.preventDefault(); go.click(); } };
      });
    });
    const ask = () => api.findBot({ url: v.url, key: v.key.trim(), id: old?.id });
    const look = async () => {
      const mine = turn, got = await ask();
      if (mine !== turn) return;
      found = got;
      if (got.models.length === 1) v.model = got.models[0].id;
      else if (!got.models.some((m) => m.id === v.model)) v.model = "";
      paint();
      say(got.models.length === 1 ? "Found it. Press Test and save." : `Found ${got.models.length} models. Pick one.`, false);
    };
    // The other models a saved bot could use, when the list can be had. Its address and the way it is asked were
    // settled when it was saved, so only the list is taken.
    const otherModels = async () => {
      const mine = turn, { style, models } = await ask();
      if (mine !== turn || style === "agent") return;
      const [own] = found.models;
      found.models = models.some((m) => m.id === own.id) ? models.map((m) => (m.id === own.id ? { ...m, most: m.most || own.most } : m)) : [own, ...models];
      paint();
    };
    const test = async () => {
      const mine = turn, m = !hand && found.models.find((x) => x.id === v.model);
      if (!hand && !m) throw new Error("Pick a model first.");
      const bot = await api.saveBot({ ...v, id: old?.id, key: v.key.trim(), ...(hand ? { most: v.model === old?.model ? old?.most : undefined } : { url: found.url, style: found.style, most: m.most }) }, (job = newUid()));
      if (mine !== turn) return;
      app.state.bot = bot.id;
      app.persist();
      app.closeModal();
      app.panels.showSide("bot");
    };
    get("[data-hand]").onclick = () => { if (working) return; drop(); hand = !hand; if (hand && found) Object.assign(v, { url: found.url, style: found.style }); if (!hand && v.style === "own") v.style = "chat"; found = null; paint(); };
    go.onclick = async () => {
      if (working) return;
      drop();
      working = true; go.disabled = true;
      const mine = turn, finding = !hand && !found;
      go.textContent = finding ? "Looking…" : "Testing…";
      say("", false);
      try { await (finding ? look() : test()); } catch (e) { if (mine === turn) { paint(); say(e.message); } }
      if (mine === turn) working = false;
    };
    paint();
    if (found && found.style !== "agent") otherModels().catch(() => {});
    get('[data-v="url"]').focus();
  }

  return { render, onChart, manage };
}
