// A pretend bot on this computer, for the tests. It speaks each style a real one might, and wants a key.
import http from "node:http";

export const KEY = "practice-key";
/** What a talkative bot sends back: words, things to mark, and a few that don't fit the chart. */
export const answerFor = (question) => {
  const bars = [...question.matchAll(/^(\d{4}-\d\d-\d\d(?: \d\d:\d\d)?),([\d.]+),([\d.]+),([\d.]+),([\d.]+),\d+$/gm)].map((m) => ({ t: m[1], high: +m[3], low: +m[4] }));
  if (!bars.length) return "I got **no prices**, so I can't say much.";
  const recent = bars.slice(-40), low = Math.min(...recent.map((b) => b.low)), high = Math.max(...recent.map((b) => b.high)), n = (v) => +v.toFixed(2);
  return `The price has stayed between two levels.\n\n- **Lower level:** buyers came back near ${n(low)}\n- **Upper level:** sellers showed up near ${n(high)}\n\nA close outside them would prove this wrong. <img src=x onerror=alert(1)>\n\n\`\`\`json\n${JSON.stringify({
    chart: [{ type: "line", price: n(low), label: "Support" }, { type: "zone", from: n(high * 0.995), to: n(high), since: recent[5].t, label: "Sellers here" }, { type: "trend", points: [{ time: recent[2].t, price: n(recent[2].low) }, { time: recent.at(-3).t, price: n(recent.at(-3).low) }], label: "Recent lows" }, { type: "line", price: n(high * 100), label: "A slip" }],
    alerts: [{ price: n(high), when: "above", say: "Above the upper level" }],
    strategy: { indicators: { fast: { id: "ema", params: { length: 9 } }, slow: { id: "ema", params: { length: 21 } } }, entryLong: [{ left: "fast", op: "crossesAbove", right: "slow" }], exitLong: [{ left: "fast", op: "crossesBelow", right: "slow" }], stopLossPct: 5 },
  })}\n\`\`\``;
};
export async function practiceBot() {
  const seen = [];
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    const path = req.url.split("?")[0], j = body ? JSON.parse(body) : null, say = (status, v, more = {}) => { res.writeHead(status, { "Content-Type": "application/json", ...more }); res.end(JSON.stringify(v)); };
    seen.push({ path, headers: req.headers, body: j });
    const bearer = req.headers.authorization === `Bearer ${KEY}`, plain = req.headers["x-api-key"] === KEY && Boolean(req.headers["anthropic-version"]);
    if (path === "/away/v1/models") return say(302, {}, { Location: "/v1/models" });
    if (path.startsWith("/two/")) {
      if (!plain) return say(401, { type: "error", error: { type: "authentication_error", message: "x-api-key header is required" } });
      if (path === "/two/v1/models") return say(200, { data: [{ type: "model", id: "deep-1", display_name: "Deep One", max_tokens: 4096 }], has_more: false });
      if (path === "/two/v1/messages") return say(200, { content: [{ type: "thinking", thinking: "" }, { type: "text", text: answerFor(j.messages.at(-1).content) }], stop_reason: "end_turn" });
    }
    // Agents: an older one that answers at once, and a newer one that takes a moment.
    if (path === "/old/.well-known/agent.json") return say(200, { name: "Helper Agent", url: "http://0.0.0.0:9/old/", capabilities: { streaming: false }, skills: [] });
    if (path === "/old/") return j.method !== "message/send" ? say(200, { jsonrpc: "2.0", id: j.id, error: { code: -32601, message: "Method not found" } })
      : say(200, { jsonrpc: "2.0", id: j.id, result: { kind: "task", id: "t1", status: { state: "completed" }, artifacts: [{ artifactId: "a", parts: [{ kind: "text", text: `Step 1: ${answerFor(j.params.message.parts[0].text)}\nStep 2: The interaction has been completed` }] }], history: [j.params.message] } });
    if (path === "/new/.well-known/agent-card.json") return say(200, { name: "New Agent", supportedInterfaces: [{ url: "https://elsewhere.example/x", protocolBinding: "GRPC" }, { url: "https://elsewhere.example/new/rpc", protocolBinding: "JSONRPC", protocolVersion: "1.0" }] });
    if (path === "/new/rpc") {
      if (!bearer) return say(401, { error: { message: "Wrong key" } });
      const reply = (v) => say(200, { jsonrpc: "2.0", id: j.id, ...v }), say2 = (state, more = {}) => ({ id: "t2", contextId: "c", status: { state }, ...more });
      if (j.method === "GetTask" && j.params.id === "forever") return reply({ result: { ...say2("TASK_STATE_WORKING"), id: "forever" } });
      if (j.method === "GetTask") return reply({ result: say2("TASK_STATE_COMPLETED", { artifacts: [{ parts: [{ text: "Ready now." }] }] }) });
      if (j.method !== "SendMessage" || req.headers["a2a-version"] !== "1.0") return reply({ error: { code: -32601, message: "Method not found" } });
      if (/forever/.test(j.params.message.parts[0].text)) return reply({ result: { task: { ...say2("TASK_STATE_WORKING"), id: "forever" } } });
      return reply({ result: { task: /fail/.test(j.params.message.parts[0].text) ? say2("TASK_STATE_FAILED", { status: { state: "TASK_STATE_FAILED", message: { parts: [{ text: "No model set" }] } } }) : say2("TASK_STATE_WORKING") } });
    }
    if (path === "/own") return req.headers["x-my-key"] === KEY ? say(200, { result: { words: `You asked: ${j.q}` } }) : say(403, { message: "no" });
    // Lists its models in the usual way, but only answers at /messages.
    if (path === "/mixed/v1/models") return say(200, { data: [{ id: "small" }, { id: "big" }] });
    if (path === "/mixed/v1/messages") return say(200, { content: [{ type: "text", text: "OK" }] });
    // Needs a key, and says something else when the key isn't where it looks for one.
    if (path === "/picky/v1/models") return say(401, { error: { message: req.headers.authorization ? "Incorrect API key" : "You didn't provide an API key" } });
    if (path === "/v1/models" || path === "/v1/chat/completions") {
      if (!bearer) return say(401, { error: { message: "Wrong key" } });
      if (path === "/v1/models") return say(200, { object: "list", data: [{ id: "small", object: "model" }, { id: "big", object: "model" }] });
      if (j.model === "new-1") return say(404, { error: { message: "This model only answers at /v1/responses" } });
      if (j.model === "silent") return say(200, { choices: [{ message: { content: "" }, finish_reason: "stop" }] });
      if (j.model === "declines") return say(200, { choices: [{ message: { content: "", refusal: "I can't help with that." }, finish_reason: "stop" }] });
      if (j.model === "big") await new Promise((r) => setTimeout(r, 1500)); // a slow one
      if (j.model === "no-credit") return say(429, { error: { message: "Out of credit" } });
      return say(200, { choices: [{ message: { role: "assistant", content: `<think>hmm {"chart":[]}</think>${answerFor(j.messages.at(-1).content)}` }, finish_reason: "stop" }] });
    }
    if (path === "/v1/responses" && bearer && j.model === "new-1") return say(200, { status: "completed", error: null, output: [{ type: "reasoning", summary: [] }, { type: "message", role: "assistant", content: [{ type: "output_text", text: answerFor(j.input.at(-1).content) }] }] });
    say(404, { error: { message: "No such page" } });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}`, seen, close: () => { server.closeAllConnections(); server.close(); } };
}
