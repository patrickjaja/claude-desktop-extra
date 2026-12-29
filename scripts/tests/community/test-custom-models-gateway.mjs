#!/usr/bin/env node
/*
 * test-custom-models-gateway.mjs - js/custom_models_gateway.js, the routing
 * half of the custom models feature, hosted by the app's main process. Real
 * HTTP over a real Unix socket (and, for the win32 branch, 127.0.0.1 TCP)
 * against two stub servers on loopback: a stub "Anthropic" (the forward hop)
 * and a stub "provider". Every check is about what reaches which stub, and
 * what the client (the CLI's side) gets back.
 */
import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import zlib from "node:zlib";
import vm from "node:vm";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, rmSync, statSync, mkdirSync, chmodSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log("  ok   " + n); }
  else { fail++; console.log("  FAIL " + n); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Handles open before any test (stdout/stderr as pipes when captured; touched
// first, they are created lazily).
void process.stdout; void process.stderr;
const handles = () => process.getActiveResourcesInfo().filter((r) => /TCP|Pipe|Server|Socket/.test(r)).sort();
const HANDLES_AT_START = handles();

// ---- load the module ---------------------------------------------------------
const SRC = readFileSync(join(ROOT, "js/custom_models_gateway.js"), "utf8");
vm.runInThisContext("(function (require) {" + SRC + "\n})", { filename: "custom_models_gateway.js" })(createRequire(import.meta.url));
const G = globalThis.__cdbCmGateway;
ok(!!G && typeof G.create === "function" && Object.isFrozen(G), "defines the frozen global with create()");

const WORK = mkdtempSync(join(tmpdir(), "cgw-"));
// Removed however the run ends (a failed assertion that throws included).
process.on("exit", () => { try { rmSync(WORK, { recursive: true, force: true }); } catch (e) {} });
const ALL_LOGS = [];
const BEARER = "Bearer sk-ant-oauth-secret";

// ---- stub servers ---------------------------------------------------------------
function stub(name) {
  const s = { name, calls: [], queue: [], keyed: [], fallback: null };
  s.server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const call = { method: req.method, url: req.url, headers: req.headers, rawHeaders: req.rawHeaders,
        body: Buffer.concat(chunks), req, res };
      call.json = () => JSON.parse(call.body.toString("utf8"));
      s.calls.push(call);
      // Keyed replies (matched on the request itself) first, then the queue
      // (for ordered sequences such as a 400 followed by its retry).
      const ki = s.keyed.findIndex((k) => k.match(call));
      const h = ki !== -1 ? s.keyed.splice(ki, 1)[0].fn : (s.queue.length ? s.queue.shift() : s.fallback);
      if (h) return h(req, res, call);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: "msg_stub", type: "message", role: "assistant", content: [{ type: "text", text: name }],
        usage: { input_tokens: 3, output_tokens: 1 } }));
    });
  });
  // Idle keep-alive connections stay open well past a test run, so the
  // gateway's pooled connections are not closed under it by the stub.
  s.server.keepAliveTimeout = 60000;
  s.sockets = new Set();
  s.server.on("connection", (c) => { s.sockets.add(c); c.on("close", () => s.sockets.delete(c)); });
  s.listen = () => new Promise((r) => s.server.listen(0, "127.0.0.1", () => { s.port = s.server.address().port; s.url = "http://127.0.0.1:" + s.port; r(); }));
  s.reset = () => { s.calls.length = 0; s.queue.length = 0; s.keyed.length = 0; s.fallback = null; };
  s.when = (marker, fn) => s.keyed.push({ match: (c) => c.body.includes(marker), fn });
  s.close = () => new Promise((r) => { s.sockets.forEach((c) => c.destroy()); s.server.close(() => r()); });
  return s;
}
const reply = (status, obj, headers) => (req, res) => {
  const b = typeof obj === "string" ? obj : JSON.stringify(obj);
  res.writeHead(status, Object.assign({ "content-type": "application/json" }, headers || {}));
  res.end(b);
};
const replySse = (text, cut, headers) => (req, res) => {
  res.writeHead(200, Object.assign({ "content-type": "text/event-stream" }, headers || {}));
  const b = Buffer.from(text);
  for (let i = 0; i < b.length; i += cut) res.write(b.subarray(i, i + cut));
  res.end();
};

const anth = stub("anthropic"), prov = stub("provider");
await anth.listen(); await prov.listen();
const PBASE = prov.url + "/anthropic";

const CONFIG = {
  webSearch: "claude-deepseek-flash",
  providers: [{
    id: "deepseek", baseUrl: PBASE, apiKey: "sk-test-1234567890",
    models: [{ id: "deepseek-flash", vision: true, thinking: true }, { id: "deepseek-pro", vision: false, thinking: false }]
  }, {
    id: "nokey", baseUrl: prov.url + "/gw", apiKey: "",
    models: [{ id: "gw-model", vision: true, thinking: true }]
  }]
};
const clone = (o) => JSON.parse(JSON.stringify(o));

// ---- gateway + client -------------------------------------------------------------
let dirN = 0;
async function mk(routes, extra) {
  const logs = [];
  const getRoutes = typeof routes === "function" ? routes : () => clone(routes);
  const gw = G.create(Object.assign({ getRoutes, upstream: anth.url, socketDir: join(WORK, "s" + (dirN++)),
    log: (l) => { logs.push(l); ALL_LOGS.push(l); }, selftest: true }, extra || {}));
  await gw.start();
  gw.logs = logs;
  return gw;
}
const DEFAULT_HEADERS = { "content-type": "application/json", "anthropic-version": "2023-06-01", "anthropic-beta": "context-1m-2025-08-07",
  "authorization": BEARER, "x-api-key": "should-not-leak" };
function target(gw) {
  const st = gw.state();
  if (st.socketPath) return { socketPath: st.socketPath, prefix: "" };
  const base = new URL(gw.env().ANTHROPIC_BASE_URL);
  return { host: "127.0.0.1", port: st.address.port, prefix: base.pathname };
}
// One request through the gateway; resolves with status, headers, body.
function call(gw, o) {
  o = o || {};
  return new Promise((res, rej) => {
    const t = target(gw);
    const body = o.raw !== undefined ? o.raw : (o.body === undefined ? undefined : Buffer.from(typeof o.body === "string" ? o.body : JSON.stringify(o.body)));
    const headers = Object.assign({}, o.headers || DEFAULT_HEADERS);
    if (body !== undefined && !o.chunked) headers["content-length"] = String(body.length);
    const r = http.request({ socketPath: t.socketPath, host: t.host, port: t.port, agent: false, method: o.method || "POST",
      path: (o.noPrefix ? "" : t.prefix) + (o.path || "/v1/messages?beta=true"), headers }, (resp) => {
      const chunks = [];
      resp.on("data", (c) => chunks.push(c));
      resp.on("end", () => {
        const b = Buffer.concat(chunks);
        res({ status: resp.statusCode, headers: resp.headers, rawHeaders: resp.rawHeaders, buf: b, text: b.toString("utf8"),
          json: () => JSON.parse(b.toString("utf8")) });
      });
      resp.on("error", rej);
    });
    r.on("error", rej);
    if (body !== undefined) r.end(body); else r.end();
  });
}

// Lockstep streaming: the stub writes chunks[k], then waits (up to 5 s) until
// the client has seen the marker "n":k before writing the next one.
async function lockstepRun(gw, stubSrv, body, chunks, extraHeaders) {
  const acked = [], waiters = [];
  const ack = (k) => { acked[k] = true; if (waiters[k]) waiters[k](true); };
  const wait = (k) => new Promise((r) => { if (acked[k]) return r(true); waiters[k] = r; setTimeout(() => r(false), 5000); });
  const out = { delivered: 0, stalled: false, text: "" };
  stubSrv.queue.push(async (req, res) => {
    res.writeHead(200, Object.assign({ "content-type": "text/event-stream" }, extraHeaders || {}));
    for (let k = 0; k < chunks.length; k++) {
      res.write(chunks[k]);
      if (k < chunks.length - 1 && !(await wait(k))) { out.stalled = true; break; }
    }
    res.end();
  });
  await new Promise((resolve) => {
    const t = target(gw);
    const b = JSON.stringify(body);
    const rq = http.request({ socketPath: t.socketPath, host: t.host, port: t.port, method: "POST", path: t.prefix + "/v1/messages", agent: false,
      headers: { "content-type": "application/json", "content-length": Buffer.byteLength(b) } }, (resp) => {
      resp.setEncoding("utf8");
      resp.on("data", (d) => {
        out.text += d;
        while (out.text.includes("\"n\":" + out.delivered)) ack(out.delivered++);
      });
      resp.on("end", resolve);
      resp.on("error", resolve);
    });
    rq.on("error", resolve);
    rq.end(b);
  });
  return out;
}

const msg = (gw, body, extra) => call(gw, Object.assign({ body }, extra || {}));
const provBody = (i) => prov.calls[i].json();

// =====================================================================================
// Request handling: sanitising, effort, web search, threads, errors
// =====================================================================================

// --- internals and no-config passthrough -------------------------------------------
{
  const gw = await mk(CONFIG);
  ok(!!gw.internals && typeof gw.internals.sanitize === "function", "exports its internals under the selftest option");
  const plain = G.create({ getRoutes: () => CONFIG, socketDir: join(WORK, "x") });
  ok(plain.internals === undefined, "and not without it");
  const rs = gw.internals.buildRoutes(CONFIG, new Map());
  ok(rs.routes.size === 3 && rs.routes.has("claude-deepseek-flash") && rs.routes.has("claude-gw-model"), "routes are keyed by the claude- alias");
  anth.reset(); prov.reset();
  const body = { model: "claude-opus-5", messages: [{ role: "user", content: "hi" }] };
  const r = await msg(gw, body);
  ok(r.status === 200 && anth.calls.length === 1 && anth.calls[0].url === "/v1/messages?beta=true" && prov.calls.length === 0,
     "a Claude model goes to Anthropic untouched");
  ok(anth.calls[0].headers.authorization === BEARER, "its headers are the CLI's (the login reaches Anthropic only)");
  await call(gw, { path: "/v1/oauth/token", body: "{}", headers: { "content-type": "application/x-www-form-urlencoded" } });
  ok(anth.calls.length === 2 && anth.calls[1].url === "/v1/oauth/token", "non-messages endpoints pass through");
  await call(gw, { method: "GET", path: "/v1/messages", headers: { authorization: BEARER } });
  ok(anth.calls.length === 3 && anth.calls[2].method === "GET", "a request without a body passes through");
  await gw.stop();
  const none = await mk({ providers: [] });
  anth.reset();
  const b2 = JSON.stringify(body);
  await call(none, { body: b2 });
  ok(anth.calls.length === 1 && anth.calls[0].body.toString() === b2, "no custom models configured: everything is forwarded as it is");
  await none.stop();
}

// --- a routed request: URL, headers, body --------------------------------------
{
  const gw = await mk(CONFIG);
  anth.reset(); prov.reset();
  const body = {
    model: "claude-deepseek-flash[1m]", max_tokens: 32000, stream: true, temperature: 1,
    system: [{ type: "text", text: "You are Claude.", cache_control: { type: "ephemeral" } }],
    messages: [
      { role: "user", content: [{ type: "text", text: "hello" }, { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } }] },
      { role: "assistant", content: [{ type: "thinking", thinking: "hmm", signature: "sig" }, { type: "text", text: "hi" },
        { type: "tool_use", id: "t1", name: "Read", input: { path: "x" } }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text: "file" }], cache_control: { type: "ephemeral" } }] },
      { role: "system", content: "effort changed" },
      { role: "user", content: "and now?" }
    ],
    tools: [{ name: "Read", description: "reads", input_schema: { type: "object" }, cache_control: { type: "ephemeral" } },
      { type: "web_search_20250305", name: "web_search" }, { type: "mcp_toolset", name: "x" }],
    tool_choice: { type: "auto" },
    thinking: { type: "enabled", budget_tokens: 31999 },
    output_config: { effort: "xhigh" },
    metadata: { user_id: "u" }, context_management: { edits: [] }, top_k: 5
  };
  const res = await msg(gw, body);
  ok(prov.calls.length === 1 && prov.calls[0].url === "/anthropic/v1/messages" && anth.calls.length === 0,
     "a custom model is sent to the provider's /v1/messages: " + (prov.calls[0] && prov.calls[0].url));
  const h = prov.calls[0].headers;
  ok(h["x-api-key"] === "sk-test-1234567890", "x-api-key is the provider key");
  ok(!("authorization" in h) && !("anthropic-beta" in h), "the OAuth Authorization and beta headers do not leave");
  ok(h["anthropic-version"] === "2023-06-01" && h["content-type"] === "application/json", "version and content-type are kept");
  const out = provBody(0);
  ok(out.model === "deepseek-flash", "the [1m] suffix and the claude- prefix are removed for the provider");
  ok(out.max_tokens === 32000 && out.stream === true && out.temperature === 1, "plain parameters are forwarded");
  ok(!("metadata" in out) && !("context_management" in out) && !("top_k" in out), "Anthropic-only fields are dropped");
  ok(Array.isArray(out.system) && out.system.length === 1 && !("cache_control" in out.system[0]), "system blocks lose cache_control");
  ok(out.messages.length === 3, "user, assistant, then tool_result + folded system + user text merge into one user turn (" + out.messages.length + ")");
  ok(out.messages[0].content[1].type === "image", "images pass for a vision model");
  ok(out.messages[1].content[0].type === "thinking", "thinking blocks are kept on the first attempt");
  ok(out.messages[2].content.length === 3 && out.messages[2].content[1].text === "[system] effort changed" &&
     out.messages[2].content[2].text === "and now?", "a mid-conversation system message is folded as [system] user text");
  ok(!("cache_control" in out.messages[2].content[0]), "tool_result loses cache_control");
  ok(out.tools.length === 2 && out.tools[0].name === "Read" && !("cache_control" in out.tools[0]) &&
     out.tools[1].type === "web_search_20250305", "tools keep the schema ones and the web_search one, drop the rest");
  ok(out.tool_choice && out.tool_choice.type === "auto", "tool_choice is forwarded");
  ok(out.thinking.type === "enabled" && out.thinking.budget_tokens === 16000, "thinking budget is clamped to 16000");
  ok(out.output_config && out.output_config.effort === "max", "xhigh maps to max by default");
  ok(res.status === 200 && res.text.includes("provider"), "the provider's response is returned as is");
  await gw.stop();
}

// --- thinking off, no-vision model, effort map, headers -------------------------
{
  const cfg = clone(CONFIG);
  cfg.providers[0].effortMap = { xhigh: "high" };
  cfg.providers[0].headers = { "x-extra": "1" };
  const gw = await mk(cfg);
  prov.reset();
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100,
    messages: [{ role: "user", content: "x" }], thinking: { type: "disabled" }, output_config: { effort: "xhigh" } });
  let out = provBody(0);
  ok(out.thinking.type === "disabled" && !("output_config" in out), "mode Off: thinking disabled and no effort travels with it");
  ok(prov.calls[0].headers["x-extra"] === "1", "provider headers are added");
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 4000,
    messages: [{ role: "user", content: "x" }], thinking: { type: "enabled", budget_tokens: 2000 }, output_config: { effort: "xhigh" } });
  ok(provBody(1).output_config.effort === "high", "effortMap overrides the default mapping");
  await msg(gw, { model: "claude-deepseek-pro", max_tokens: 100,
    messages: [{ role: "user", content: [{ type: "image", source: {} }, { type: "text", text: "see" }] }],
    thinking: { type: "enabled", budget_tokens: 10 }, output_config: { effort: "max" } });
  out = provBody(2);
  ok(out.thinking.type === "disabled" && !("output_config" in out), "thinking:false forces thinking off even when requested");
  ok(out.messages[0].content[0].type === "text" && /image omitted/.test(out.messages[0].content[0].text),
     "a no-vision model gets a placeholder instead of the image");
  await gw.stop();
}

// --- thinking follows the request; the budget is always valid ---------------------
{
  const gw = await mk(CONFIG);
  prov.reset();
  const send = (extra) => msg(gw, Object.assign({ model: "claude-deepseek-flash", messages: [{ role: "user", content: "x" }] }, extra));
  await send({ max_tokens: 512, output_config: { effort: "max" } });
  let out = provBody(0);
  ok(!("thinking" in out) && !("output_config" in out),
     "a request without thinking (WebFetch synthesis, the classifier) stays without thinking or effort");
  await send({ max_tokens: 512, thinking: { type: "enabled", budget_tokens: 400 } });
  ok(!("thinking" in provBody(1)), "max_tokens too small for the 1024 minimum: no thinking rather than budget >= max_tokens");
  await send({ max_tokens: 3000, thinking: { type: "enabled", budget_tokens: 8000 } });
  out = provBody(2);
  ok(out.thinking.type === "enabled" && out.thinking.budget_tokens === 2999, "the budget stays below max_tokens");
  await send({ max_tokens: 3000, thinking: { type: "enabled", budget_tokens: 1500 } });
  ok(provBody(3).thinking.budget_tokens === 1500, "a budget the request chose within the limits is kept");
  await send({ max_tokens: 64000, thinking: { type: "adaptive" }, output_config: { effort: "high" } });
  out = provBody(4);
  ok(out.thinking.type === "enabled" && out.thinking.budget_tokens === 16000 && out.output_config.effort === "high",
     "adaptive thinking becomes enabled with the clamped budget, effort travels with it");
  await gw.stop();
}

// --- adaptive Claude models behind a relay: never budget_tokens -----------------
{
  const RELAY = prov.url + "/relay";
  const cfg = { providers: [
    { id: "relay", baseUrl: RELAY, apiKey: "sk-test-relay",
      models: [
        { id: "claude-fable-5-2", alias: "claude-relay-fable-5-2", vision: true, thinking: true },
        { id: "claude-opus-5-5", alias: "claude-relay-opus-5-5", vision: true, thinking: true },
        { id: "claude-sonnet-5-5", alias: "claude-relay-sonnet-5-5", vision: true, thinking: true },
        { id: "claude-haiku-5-5", alias: "claude-relay-haiku-5-5", vision: true, thinking: true },
        { id: "claude-mythos-5-2", alias: "claude-relay-mythos-5-2", vision: true, thinking: true },
        { id: "claude-opus-4-7", alias: "claude-relay-opus-4-7", vision: true, thinking: true },
        { id: "claude-opus-5", alias: "claude-relay-opus-5", vision: true, thinking: true },
        { id: "claude-opus-4-6", alias: "claude-relay-opus-4-6", vision: true, thinking: true },
        { id: "claude-sonnet-4-6", alias: "claude-relay-sonnet-4-6", vision: true, thinking: true },
        { id: "claude-mythos-preview", alias: "claude-relay-mythos-preview", vision: true, thinking: true },
        { id: "anthropic/claude-fable-5-2", alias: "claude-anthropic/claude-fable-5-2", vision: true, thinking: true },
        { id: "anthropic/claude-opus-5.5", alias: "claude-anthropic/claude-opus-5.5", vision: true, thinking: true },
        { id: "aws/claude-sonnet-5-5-eu", alias: "claude-aws/claude-sonnet-5-5-eu", vision: true, thinking: true },
        { id: "us.anthropic.claude-fable-5-2-v1:0", alias: "claude-us.anthropic.claude-fable-5-2-v1:0", vision: true, thinking: true },
        { id: "anthropic/claude-opus-4-5", alias: "claude-anthropic/claude-opus-4-5", vision: true, thinking: true },
        { id: "claude-sonnet-4-20250514", alias: "claude-relay-sonnet-4-20250514", vision: true, thinking: true },
        { id: "claude-fable-5-2", alias: "claude-relay-fable-nothink", vision: true, thinking: false },
        { id: "claude-opus-4-7", alias: "claude-relay-opus47-nothink", vision: true, thinking: false }
      ] }
  ] };
  let gw = await mk(cfg);
  prov.reset();
  const send = async (g, model, extra) => {
    const idx = prov.calls.length;
    await msg(g, Object.assign({ model, max_tokens: 32000, messages: [{ role: "user", content: "x" }] }, extra));
    return provBody(idx);
  };
  let out = await send(gw, "claude-relay-fable-5-2", { thinking: { type: "enabled", budget_tokens: 31999 }, output_config: { effort: "xhigh" } });
  ok(out.thinking && out.thinking.type === "adaptive" && !("budget_tokens" in out.thinking),
     "Fable 5.x: requested thinking is sent as adaptive, without budget_tokens");
  ok(out.output_config && out.output_config.effort === "xhigh", "Fable 5.x: effort is forwarded unmapped");
  out = await send(gw, "claude-relay-fable-5-2", { thinking: { type: "disabled" }, output_config: { effort: "low" } });
  ok(!("thinking" in out) && out.output_config.effort === "low", "Fable 5.x: mode Off omits thinking (disabled is a 400) and keeps effort");
  out = await send(gw, "claude-relay-opus-5-5", { thinking: { type: "adaptive" }, output_config: { effort: "medium" } });
  ok(out.thinking.type === "adaptive" && out.output_config.effort === "medium", "Opus 5.5: adaptive thinking and effort pass as is");
  out = await send(gw, "claude-relay-opus-5-5", { output_config: { effort: "high" } });
  ok(!("thinking" in out) && !("output_config" in out), "Opus 5.5: a light request without thinking omits thinking and effort");
  out = await send(gw, "claude-relay-sonnet-5-5", { thinking: { type: "enabled", budget_tokens: 4000 }, output_config: { effort: "xhigh" } });
  ok(out.thinking.type === "adaptive" && out.output_config.effort === "xhigh", "Sonnet 5.5: adaptive thinking and xhigh effort");
  out = await send(gw, "claude-relay-sonnet-5-5", { thinking: { type: "disabled" }, output_config: { effort: "low" } });
  ok(!("thinking" in out) && out.output_config.effort === "low", "Sonnet 5.5: mode Off omits thinking and keeps effort");
  out = await send(gw, "claude-relay-haiku-5-5", { thinking: { type: "enabled", budget_tokens: 4000 }, output_config: { effort: "xhigh" } });
  ok(out.thinking.type === "adaptive" && out.output_config.effort === "xhigh", "Haiku 5.5: adaptive thinking and xhigh effort");
  out = await send(gw, "claude-relay-haiku-5-5", { thinking: { type: "disabled" }, output_config: { effort: "low" } });
  ok(!("thinking" in out) && out.output_config.effort === "low", "Haiku 5.5: mode Off omits thinking and keeps effort");
  out = await send(gw, "claude-relay-mythos-5-2", { thinking: { type: "enabled", budget_tokens: 4000 }, output_config: { effort: "xhigh" } });
  ok(out.thinking.type === "adaptive" && out.output_config.effort === "xhigh", "Mythos 5.2: adaptive thinking and xhigh effort");
  out = await send(gw, "claude-relay-opus-4-7", { thinking: { type: "enabled", budget_tokens: 4000 }, output_config: { effort: "xhigh" } });
  ok(out.thinking.type === "adaptive" && out.output_config.effort === "xhigh", "Opus 4.7: adaptive thinking and unmapped xhigh");
  out = await send(gw, "claude-relay-opus-4-7", { thinking: { type: "disabled" }, output_config: { effort: "high" } });
  ok(out.thinking && out.thinking.type === "disabled" && !("output_config" in out), "Opus 4.7: mode Off sends thinking:disabled without output_config");
  out = await send(gw, "claude-relay-opus-5", { thinking: { type: "disabled" }, output_config: { effort: "high" } });
  ok(out.thinking && out.thinking.type === "disabled" && !("output_config" in out), "Opus 5.0: mode Off sends thinking:disabled without output_config");
  out = await send(gw, "claude-relay-opus-4-6", { thinking: { type: "enabled", budget_tokens: 4000 }, output_config: { effort: "xhigh" } });
  ok(out.thinking.type === "adaptive" && out.output_config.effort === "max", "Opus 4.6: xhigh caps to max");
  out = await send(gw, "claude-relay-opus-4-6", { thinking: { type: "enabled", budget_tokens: 4000 }, output_config: { effort: "medium" } });
  ok(out.output_config.effort === "medium", "Opus 4.6: medium passes unmapped");
  out = await send(gw, "claude-relay-sonnet-4-6", { thinking: { type: "enabled", budget_tokens: 4000 }, output_config: { effort: "xhigh" } });
  ok(out.thinking.type === "adaptive" && out.output_config.effort === "max", "Sonnet 4.6: xhigh caps to max");
  out = await send(gw, "claude-relay-mythos-preview", { thinking: { type: "enabled", budget_tokens: 4000 }, output_config: { effort: "xhigh" } });
  ok(out.thinking.type === "adaptive" && out.output_config.effort === "max", "Mythos preview: xhigh caps to max");
  for (const id of ["claude-anthropic/claude-fable-5-2", "claude-anthropic/claude-opus-5.5", "claude-aws/claude-sonnet-5-5-eu", "claude-us.anthropic.claude-fable-5-2-v1:0"]) {
    out = await send(gw, id, { thinking: { type: "enabled", budget_tokens: 8000 }, output_config: { effort: "xhigh" } });
    ok(out.thinking && out.thinking.type === "adaptive" && out.output_config.effort === "xhigh", "gateway/dotted adaptive id gets adaptive thinking: " + id);
  }
  out = await send(gw, "claude-anthropic/claude-opus-4-5", { thinking: { type: "enabled", budget_tokens: 8000 }, output_config: { effort: "medium" } });
  ok(out.thinking.type === "enabled" && out.thinking.budget_tokens === 8000 && out.output_config.effort === "high",
     "gateway-prefixed Opus 4.5 keeps budget_tokens and default effort table");
  out = await send(gw, "claude-relay-sonnet-4-20250514", { thinking: { type: "enabled", budget_tokens: 8000 }, output_config: { effort: "high" } });
  ok(out.thinking.type === "enabled" && out.thinking.budget_tokens === 8000, "dated Sonnet 4 (4-20250514) keeps budget_tokens");
  out = await send(gw, "claude-relay-fable-nothink", { thinking: { type: "enabled", budget_tokens: 4000 }, output_config: { effort: "high" } });
  ok(!("thinking" in out) && !("output_config" in out), "thinking:false on always-thinking Fable omits both thinking and output_config");
  out = await send(gw, "claude-relay-opus47-nothink", { thinking: { type: "enabled", budget_tokens: 4000 }, output_config: { effort: "high" } });
  ok(out.thinking && out.thinking.type === "disabled" && !("output_config" in out), "thinking:false on Opus 4.7 sends thinking:disabled without output_config");
  out = await send(gw, "claude-relay-opus-5-5", { thinking: { type: "enabled", budget_tokens: 4000 }, output_config: { effort: "ultracode" } });
  ok(!("output_config" in out), "unknown effort value is dropped on adaptive models");
  out = await send(gw, "claude-relay-opus-5-5", { thinking: { type: "enabled", budget_tokens: 4000 }, output_config: { effort: "toString" } });
  ok(!("output_config" in out), "prototype property names are dropped as effort values");
  await gw.stop();

  const cfgTag = { providers: [{ id: "or", baseUrl: prov.url + "/or", apiKey: "sk-test-or",
    models: [
      { id: "anthropic/claude-opus-4.6:thinking", alias: "claude-or-opus46-tag", vision: true, thinking: true },
      { id: "anthropic/claude-sonnet-4-5:free", alias: "claude-or-sonnet45-tag", vision: true, thinking: true }
    ] }] };
  gw = await mk(cfgTag);
  out = await send(gw, "claude-or-opus46-tag", { thinking: { type: "enabled", budget_tokens: 4000 }, output_config: { effort: "xhigh" } });
  ok(out.thinking.type === "adaptive" && out.output_config.effort === "max", "OpenRouter :tag on Opus 4.6 gets adaptive thinking and xhigh->max");
  out = await send(gw, "claude-or-sonnet45-tag", { thinking: { type: "enabled", budget_tokens: 4000 }, output_config: { effort: "medium" } });
  ok(out.thinking.type === "enabled" && out.thinking.budget_tokens === 4000, "OpenRouter :tag on pre-adaptive Sonnet 4.5 keeps budget_tokens");
  await gw.stop();

  const cfgMap = clone(cfg); cfgMap.providers[0].effortMap = { max: "high" }; cfgMap.providers[0].effort = [];
  gw = await mk(cfgMap);
  out = await send(gw, "claude-relay-opus-5-5", { thinking: { type: "adaptive" }, output_config: { effort: "medium" } });
  ok(out.output_config.effort === "medium", "effortMap alone (and empty p.effort) keeps medium unmapped instead of DeepSeek's high");
  out = await send(gw, "claude-relay-opus-5-5", { thinking: { type: "adaptive" }, output_config: { effort: "max" } });
  ok(out.output_config.effort === "high", "effortMap still remaps its named keys on adaptive models");
  await gw.stop();

  const cfgList = clone(cfg); cfgList.providers[0].effort = ["low", "medium", "high", "xhigh", "max"];
  gw = await mk(cfgList);
  out = await send(gw, "claude-relay-opus-4-6", { thinking: { type: "adaptive" }, output_config: { effort: "xhigh" } });
  ok(out.output_config.effort === "xhigh", "explicit 5-level p.effort overrides 4.6's xhigh->max cap");
  await gw.stop();

  const cfgSub = clone(cfg); cfgSub.providers[0].effort = ["low", "high", "max"];
  gw = await mk(cfgSub);
  out = await send(gw, "claude-relay-opus-5-5", { thinking: { type: "adaptive" }, output_config: { effort: "medium" } });
  ok(out.output_config.effort === "high", "explicit subset p.effort maps unlisted medium up to high");
  await gw.stop();

  gw = await mk(cfg);
  prov.reset();
  prov.queue.push(reply(400, { error: { message: "invalid output_config.effort: xhigh" } }), reply(200, { id: "ok" }));
  const rRetry = await msg(gw, { model: "claude-relay-fable-5-2", max_tokens: 32000,
    messages: [{ role: "user", content: "x" }], thinking: { type: "adaptive" }, output_config: { effort: "xhigh" } });
  ok(rRetry.status === 200 && prov.calls.length === 2 && provBody(1).thinking.type === "adaptive" && !("output_config" in provBody(1)),
     "400 effort-refusal retry on adaptive model drops output_config while preserving thinking:adaptive");
  await gw.stop();
}

// --- max_tokens has a floor of 16 -------------------------------------------------------
{
  const gw = await mk(CONFIG);
  prov.reset();
  const send = (extra) => msg(gw, Object.assign({ model: "claude-deepseek-flash", messages: [{ role: "user", content: "." }] }, extra));
  await send({ max_tokens: 1 });
  ok(provBody(0).max_tokens === 16, "max_tokens 1 (the model check on a switch) is sent as 16");
  await send({ max_tokens: 15 });
  ok(provBody(1).max_tokens === 16, "any max_tokens below 16 is sent as 16");
  await send({ max_tokens: 16 });
  ok(provBody(2).max_tokens === 16, "16 is kept");
  await send({});
  ok(!("max_tokens" in provBody(3)), "an absent max_tokens stays absent");
  await send({ max_tokens: 1, thinking: { type: "enabled", budget_tokens: 2048 } });
  ok(!("thinking" in provBody(4)), "the raised max_tokens is still too small for thinking: none is sent");
  await gw.stop();
  const native = { providers: [{ id: "anthropic", baseUrl: prov.url, apiKey: "sk-ant-api-1234567890", native: true,
    models: [{ id: "claude-opus-5-5", alias: "claude-anthropic-opus-5-5" }] }] };
  const gn = await mk(native);
  prov.reset();
  await msg(gn, { model: "claude-anthropic-opus-5-5", max_tokens: 1, messages: [{ role: "user", content: "." }] });
  ok(provBody(0).max_tokens === 1, "a native provider gets the CLI's max_tokens 1 as it is");
  await gn.stop();
}

// --- effort: an explicit list is sent as it is, effortMap overlays -----------------
{
  const THINK = { max_tokens: 4000, thinking: { type: "enabled", budget_tokens: 2000 } };
  const effortOf = async (c, level) => {
    const gw = await mk(c);
    prov.reset();
    await msg(gw, Object.assign({ model: "claude-deepseek-flash", messages: [{ role: "user", content: "x" }], output_config: { effort: level } }, THINK));
    await gw.stop();
    const o = provBody(0);
    return o.output_config ? o.output_config.effort : undefined;
  };
  const cfg = clone(CONFIG);
  cfg.providers[0].effortMap = { xhigh: "high" };
  ok(await effortOf(cfg, "low") === "low" && await effortOf(cfg, "max") === "max" && await effortOf(cfg, "medium") === "high",
     "a partial effortMap overlays the default table instead of replacing it");
  delete cfg.providers[0].effortMap;
  cfg.providers[0].effort = ["low", "medium", "high", "xhigh", "max"];
  ok(await effortOf(cfg, "medium") === "medium" && await effortOf(cfg, "xhigh") === "xhigh", "a provider given an explicit list gets the app's levels unchanged");
  cfg.providers[0].effort = ["low", "high", "max"];
  ok(await effortOf(cfg, "medium") === "high" && await effortOf(cfg, "xhigh") === "max" && await effortOf(cfg, "low") === "low",
     "a level the list lacks (the CLI's /effort can name any) goes to the nearest listed one above");
  cfg.providers[0].effort = ["low", "medium"];
  ok(await effortOf(cfg, "max") === "medium", "and to the highest listed one when none is above");
}

// --- web search sent to a model without the tool: refused with the reason --------
{
  const cfg = clone(CONFIG);
  delete cfg.webSearch;
  cfg.providers[0].models.push({ id: "no-search", vision: true, thinking: true, webSearch: false });
  const gw = await mk(cfg);
  prov.reset(); anth.reset();
  const res = await msg(gw, { model: "claude-no-search", max_tokens: 100,
    messages: [{ role: "user", content: "search x" }], tools: [{ type: "web_search_20250305", name: "web_search" }] });
  ok(prov.calls.length === 0 && anth.calls.length === 0 && res.status === 400 && /without the web search tool/.test(res.json().error.message),
     "the web-search sub-request routed to a model without the tool is refused, not stripped to a search-less answer");
  await msg(gw, { model: "claude-no-search", max_tokens: 100, messages: [{ role: "user", content: "x" }],
    tools: [{ name: "Read", input_schema: { type: "object" } }, { type: "web_search_20250305", name: "web_search" }] });
  ok(prov.calls.length === 1 && provBody(0).tools.length === 1, "a conversation listing web_search among its tools still has it stripped");
  await gw.stop();
}

// --- routes change while the app runs: read per request; gone ids are refused ----
{
  let cur = clone(CONFIG);
  cur.providers[0].models.push({ id: "claude-gw-sonnet", vision: true, thinking: true });
  const gw = await mk(() => clone(cur));
  prov.reset(); anth.reset();
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  await msg(gw, { model: "claude-gw-sonnet", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  ok(prov.calls.length === 2, "routed while configured");
  cur = { providers: [] }; // the feature is turned off
  let res = await msg(gw, { model: "claude-deepseek-flash[1m]", max_tokens: 100, messages: [{ role: "user", content: "x" }] });
  ok(prov.calls.length === 2 && anth.calls.length === 0 && res.status === 400 && /no longer configured/.test(res.json().error.message),
     "a custom model whose route is gone is refused with the reason instead of reaching Anthropic");
  res = await msg(gw, { model: "claude-gw-sonnet", max_tokens: 100, messages: [{ role: "user", content: "x" }] });
  ok(anth.calls.length === 0 && res.status === 400,
     "a gateway's own claude-* id with no route left is refused too");
  res = await call(gw, { path: "/v1/messages/count_tokens?beta=true", body: { model: "claude-deepseek-flash", messages: [{ role: "user", content: "hi" }] } });
  ok(anth.calls.length === 0 && res.status === 200 && res.json().input_tokens > 0, "count_tokens for a gone id is estimated locally, not forwarded");
  cur = clone(CONFIG); cur.providers[0].apiKey = "sk-test-0987654321";
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  ok(prov.calls.length === 3 && prov.calls[2].headers["x-api-key"] === "sk-test-0987654321", "a replaced key is used at once, a model added back routes again");
  cur = { providers: [], retired: ["claude-old-model"] };
  res = await msg(gw, { model: "claude-old-model", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  ok(anth.calls.length === 0 && res.status === 400 && /no longer configured/.test(res.json().error.message),
     "an id the caller lists as retired (never seen by this gateway) is refused");
  // getRoutes failing: the known ids fail closed, Claude still works.
  let throwIt = true;
  const g2 = await mk(() => { if (throwIt) throw new Error("config unreadable"); return clone(CONFIG); });
  throwIt = false;
  await msg(g2, { model: "claude-deepseek-flash", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  throwIt = true;
  anth.reset();
  res = await msg(g2, { model: "claude-deepseek-flash", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  ok(anth.calls.length === 0 && res.status === 400, "routes unreadable: a known custom id is refused, not forwarded");
  res = await msg(g2, { model: "claude-opus-5", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  ok(anth.calls.length === 1 && res.status === 200, "routes unreadable: a Claude model still reaches Anthropic");
  await g2.stop();
  await gw.stop();
}

// --- the CLI's threads: refused with the code it resends whole on ---------------
{
  const gw = await mk(CONFIG);
  prov.reset(); anth.reset();
  for (const type of ["create", "continue"]) {
    const res = await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100,
      thread: { type, previous_message_id: "msg_1" }, messages: [{ role: "user", content: [{ type: "tool_result", tool_use_id: "t", content: "x" }] }] });
    const j = res.json();
    ok(res.status === 400 && j.error && j.error.details && j.error.details.error_code === "thread_unsupported_request",
       "a thread " + type + " request for a custom model is refused with thread_unsupported_request (the CLI then resends it whole)");
  }
  ok(prov.calls.length === 0, "nothing truncated reaches the provider");
  await msg(gw, { model: "claude-opus-5", max_tokens: 10, thread: { type: "continue", previous_message_id: "msg_1" }, messages: [{ role: "user", content: "hi" }] });
  ok(anth.calls.length === 1 && anth.calls[0].json().thread.type === "continue", "a Claude request keeps its thread");
  await gw.stop();
}

// --- retries add up: one turn can need both ----------------------------------------
{
  const gw = await mk(CONFIG);
  prov.reset();
  const e400 = (m) => reply(400, { error: { message: m } });
  prov.queue.push(e400("unknown reasoning_effort value: xhigh"), e400("invalid thinking signature"), reply(200, {}));
  const res = await msg(gw, { model: "claude-deepseek-flash", max_tokens: 4000,
    thinking: { type: "enabled", budget_tokens: 2000 }, output_config: { effort: "xhigh" },
    messages: [{ role: "assistant", content: [{ type: "thinking", thinking: "t", signature: "s" }, { type: "text", text: "a" }] }, { role: "user", content: "b" }] });
  const last = provBody(2);
  ok(prov.calls.length === 3 && res.status === 200 && !("output_config" in last) && last.messages[0].content.length === 1,
     "an effort refusal then a signature refusal: the second retry drops both, the turn goes through");
  prov.reset();
  prov.queue.push(e400("invalid thinking signature"), e400("invalid thinking signature again"));
  const r2 = await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100, messages: [{ role: "assistant", content: [{ type: "thinking", thinking: "t", signature: "s" }, { type: "text", text: "a" }] }, { role: "user", content: "b" }] });
  ok(prov.calls.length === 2 && r2.status === 400 && /again/.test(r2.text), "a cause already dropped is not retried again (bounded); the provider's 400 reaches the CLI");
  await gw.stop();
}

// --- a provider that refuses something: the steps ------------------------------------------
// The provider here is a function: body -> its refusal, or null. So the checks
// are about what the request ends as, not about how many answers were queued.
const envelope = (message, status) => reply(status || 400, { error: { code: null, message, metadata: { provider_name: "openai", raw: "..." }, param: null, source: "provider", status: status || 400, type: "invalid_request_error" }, type: "error" });
const provider = (rules, onFine) => (req, res, call) => {
  const b = call.json();
  for (const rule of [].concat(rules)) {
    const no = rule(b);
    if (no) return (typeof no === "function" ? no : envelope(no))(req, res, call);
  }
  return (onFine || reply(200, {}))(req, res, call);
};
const REPLAY = {
  // The refusals as TrustedRouter sent them (measured), each with what the provider minds.
  budget: (b) => b.thinking?.type === "enabled" && "OpenAI chat route: this model takes a reasoning effort, not a thinking token budget",
  noReasoning: (b) => b.thinking?.type === "adaptive" && "Unrecognized request argument supplied: reasoning_effort",
  toolConflict: (b) => b.thinking?.type === "adaptive" && b.tools && "On this model, function tools conflict with the requested 'reasoning_effort' in Chat Completions. To disable reasoning in Chat, set 'reasoning_effort' to 'none'. For reasoning across tool turns, check whether /v1/responses supports your model and settings.",
  responses: (b) => b.thinking && "OpenAI Responses tool route: unsupported or invalid thinking",
  onlyBoolean: (b) => b.thinking && b.thinking.type !== "disabled" && "thinking must be a boolean or an object containing only type: \"enabled\" or \"disabled\".",
  unknownThinking: (b) => b.thinking && "Unknown parameter: 'thinking'.",
  unknownReasoning: (b) => b.thinking && b.thinking.type !== "disabled" && "unknown parameter `reasoning`",
  blocked: (b) => b.thinking && envelope("{\"errors\":[\"Request blocked: parameter 'thinking' is not allowed\"],\"id\":\"" + Math.random().toString(16).slice(2).padEnd(16, "0") + "\"}", 403),
  noDisabled: (b) => b.thinking?.type === "disabled" && "reasoning_effort none is not supported for this model, supported values: [low, high, max]",
  noEffort: (b) => b.output_config && "This model does not support the effort parameter.",
  newClaude: (b) => b.thinking?.type === "enabled" && "\"thinking.type.enabled\" is not supported for this model. Use \"thinking.type.adaptive\" and \"output_config.effort\" to control thinking behavior.",
  cap: (n) => (b) => b.max_tokens > n && "max_tokens is too large: " + b.max_tokens + ". This model supports at most " + n + " completion tokens, whereas you provided " + b.max_tokens + ".",
  tools: (n) => (b) => (b.tools || []).length > n && "Invalid 'tools': array too long. Expected an array with maximum length " + n + ", but got an array with length " + b.tools.length + " instead.",
  images: (b) => JSON.stringify(b.messages).includes("\"type\":\"image\"") && "unsupported content block type \"image\"",
  forced: (b) => b.tool_choice?.type === "tool" && b.thinking?.type !== "disabled" && "tool_choice 'specified' is incompatible with thinking enabled",
  forcedAny: (b) => /tool|any/.test(b.tool_choice?.type) && b.thinking?.type !== "disabled" && "tool_choice '" + b.tool_choice.type + "' is incompatible with thinking enabled",
  mandatory: (b) => b.thinking?.type === "disabled" && "Reasoning is mandatory for this endpoint and cannot be disabled.",
  signedBlocks: (b) => /"type":"thinking"/.test(JSON.stringify(b.messages)) && "messages.1.content.0: Invalid `signature` in `thinking` block"
};
{
  const R = REPLAY, S = JSON.stringify;
  // A model id per case: what one learns stays out of the others.
  const routes = () => ({ providers: [{ id: "tr", baseUrl: PBASE, apiKey: "sk-test-1234567890", extraBody: { provider: { usage: "byok" } },
    models: [{ id: "plain", thinking: false }, { id: "blind", vision: false }].concat(Array.from({ length: 1400 }, (_, i) => ({ id: "m" + i, vision: true, thinking: true }))) }] });
  let cur = routes(), next = 0;
  const fresh = () => "m" + next++;
  const gw = await mk(() => cur);
  const TH = { type: "thinking", thinking: "t", signature: "s" };
  const history = [{ role: "user", content: "q" }, { role: "assistant", content: [TH, { type: "text", text: "a" }] }, { role: "user", content: "b" }];
  const tools = [{ name: "Read", description: "d", input_schema: { type: "object" } }];
  const turnBody = (id, extra) => Object.assign({ model: "claude-" + id, max_tokens: 4000, messages: history, tools, thinking: { type: "enabled", budget_tokens: 2000 }, output_config: { effort: "medium" } }, extra);
  const facts = () => gw.logs.filter((l) => /kept until the routes change$/.test(l)).map((l) => l.replace(/tr\/[^\s:,]+/, "M").replace(", kept until the routes change", "").replace(/ \(untick.*\)/, "")).join("; ");
  const blocksOf = (b) => /"type":"thinking"/.test(S(b.messages));
  // thinking / effort, and "stripped" once the history's thinking block is gone.
  const shape = (b) => (b.thinking ? b.thinking.type : "-") + "/" + (b.output_config ? b.output_config.effort : "-") + (blocksOf(b) ? "" : "/stripped");
  const run = async (id, rules, extra, onFine) => {
    prov.reset(); gw.logs.length = 0; prov.fallback = provider(rules, onFine);
    const res = await msg(gw, turnBody(id, extra)), sent = prov.calls.map((c) => c.json());
    return { res, status: res.status, sent, n: sent.length, last: sent.at(-1), end: shape(sent.at(-1)), shapes: sent.map(shape).join(" "), learned: facts() };
  };
  // What the forwarder did before any of these steps existed: at most two
  // retries, without effort and without thinking blocks. The body it ended with, or null.
  const before = (rules, body) => {
    const refusal = (b) => { for (const rule of [].concat(rules)) { const no = rule(b); if (no) return no; } return null; };
    let effort = false, blocks = false, b = clone(body);
    for (let tries = 0; ; tries++) {
      const no = refusal(b);
      if (!no) return b;
      if (typeof no !== "string" || tries === 2) return null;
      if (!effort && /effort/i.test(no)) { effort = true; delete b.output_config; }
      else if (!blocks && /thinking|signature/i.test(no)) {
        blocks = true;
        b.messages.forEach((m) => { m.content = m.content.filter((c) => c.type !== "thinking"); if (!m.content.length) m.content = [{ type: "text", text: "(untransferable content omitted)" }]; });
      } else return null;
    }
  };

  // --- the replay table: every recorded refusal, three requests each ---
  // The first two may take several calls, end alike and leave nothing, then the
  // fact; the third goes out right at once.
  const ON = " (with tools)", OMIT = "thinking mode for M: omit" + ON, ADAPTIVE = "thinking mode for M: adaptive" + ON, NO_EFFORT = "no effort instead of \"medium\" for M" + ON;
  const off = { thinking: { type: "disabled" }, output_config: undefined };
  const image = { type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } };
  const pasted = { messages: history.concat([{ role: "assistant", content: [{ type: "tool_use", id: "t1", name: "Read", input: {} }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: [image, { type: "text", text: "file" }] }, image] }]) };
  const mcp = (n) => Array.from({ length: n - 1 }, (_, i) => ({ name: "mcp__s__t" + i, input_schema: { type: "object" } })).concat(tools);
  const TABLE = [
    ["a reasoning model on the chat route", [R.budget], {}, "adaptive/high", ADAPTIVE],
    ["reasoning next to tools refused", [R.budget, R.toolConflict], {}, "-/high", OMIT],
    ["a model without reasoning", [R.budget, R.noReasoning], {}, "-/high", OMIT],
    ["a route that takes no thinking object", [R.responses], {}, "-/high", OMIT],
    ["only the plain type taken", [R.onlyBoolean], {}, "-/high", OMIT],
    ["thinking unknown", [R.unknownThinking], {}, "-/high", OMIT],
    ["reasoning unknown", [R.unknownReasoning], {}, "-/high", OMIT],
    ["thinking refused with a 403", [R.blocked], {}, "-/high", OMIT],
    ["a Claude family not known here", [R.newClaude], {}, "adaptive/high", ADAPTIVE],
    ["the disabled form refused", [R.noDisabled], off, "-/-", "thinking mode for M: omit (with tools, thinking off)"],
    ["no effort parameter", [R.noEffort], {}, "enabled/-", NO_EFFORT],
    ["a forced tool next to thinking", [R.forced], { tools: mcp(5), tool_choice: { type: "tool", name: "Read" } }, "enabled/high", "only the forced tool next to tool_choice \"tool\" for M", (b) => S(b.tool_choice) === S({ type: "any" }) && b.tools.map((t) => t.name).join() === "Read"],
    ["the same where thinking cannot be switched off", [R.forced, R.mandatory], { tools: mcp(5), tool_choice: { type: "tool", name: "Read" } }, "enabled/high", "only the forced tool next to tool_choice \"tool\" for M", (b) => b.tool_choice.type === "any" && b.tools.length === 1],
    ["any choice refused next to thinking", [R.forcedAny], { tools: mcp(5), tool_choice: { type: "tool", name: "Read" } }, "disabled/-", "thinking off next to tool_choice \"tool\" for M", (b) => b.tool_choice.name === "Read" && b.tools.length === 5]
  ];
  for (const bare of [false, true]) for (const [name, rules, extra0, end, learned, more] of TABLE) {
    // With and without a thinking block in the history.
    const extra = bare ? Object.assign({}, extra0, { messages: clone((extra0.messages || history).map((m) => (m.role === "assistant" ? { role: m.role, content: m.content.filter((c) => c.type !== "thinking") } : m))) }) : extra0;
    const id = fresh(), want = end + (bare ? "/stripped" : ""), xs = [];
    for (let i = 0; i < 4; i++) xs.push(await run(id, rules, extra));
    ok(xs.every((x) => x.status === 200 && x.end === want && S(x.last) === S(xs[0].last) && (!more || more(x.last)) && x.sent.every((b) => b.provider.usage === "byok")) &&
      xs[0].learned === "" && xs[1].learned === learned && xs[2].n === 1 && xs[3].n === 1 && xs[2].learned === "" && xs[0].n === xs[1].n,
      name + (bare ? ", no thinking in the history" : "") + ": " + xs.map((x) => x.n).join("/") + " calls, " + xs[0].shapes + " | " + xs.map((x) => x.learned).join("|"));
    const old = before(rules, xs[0].sent[0]);
    ok(!old || S(old) === S(xs[0].last), "   " + (old ? "ends as it did before the steps" : "did not go through before"));
  }
  // The limits: the same rule, and the same number both times.
  for (const [name, rules, extra, check, learned] of [
    ["the output limit", [R.cap(1500)], {}, (b) => b.max_tokens === 1500 && b.thinking.budget_tokens === 1499, "output limit for M: 1500"],
    ["the number of tools", [R.tools(12)], { tools: mcp(30) }, (b) => b.tools.length === 12 && b.tools.at(-1).name === "Read", "tool limit for M: 12"]]) {
    const id = fresh(), xs = [];
    for (let i = 0; i < 3; i++) xs.push(await run(id, rules, extra));
    ok(xs.every((y) => y.status === 200 && check(y.last)) && xs.map((y) => y.n + y.learned).join() === "2,2" + learned + ",1", name + ": " + xs.map((y) => y.n).join("/") + " calls | " + xs[1].learned);
  }
  const room = fresh();
  for (const n of [1500, 1600, 1700, 1700]) var y0 = await run(room, [R.cap(n)]);
  ok(y0.learned === "output limit for M: 1700", "another number each time is no limit of the model: " + y0.learned);
  // Numbers that are not the limit.
  for (const [text, extra] of [["`inputs` tokens + `max_new_tokens` must be <= 32768. Given: 3000 `inputs` tokens and 32000 `max_new_tokens`", { max_tokens: 32000 }], ["invalid params, max_tokens is invalid (2013)", {}], ["invalid params, max_tokens out of range (2013)", {}],
    ["This request requires more credits, or fewer max_tokens. You requested up to 32000 tokens, but can only afford 2104.", { max_tokens: 32000 }], ["tools exceed the maximum of 100 KB", { tools: mcp(130) }], ["the tools exceed the maximum size of 100", { tools: mcp(130) }]]) {
    const y = await run(fresh(), [() => text], Object.assign({}, off, extra));
    ok(y.n === 1 && y.status === 400, "no limit in: " + text.slice(0, 60));
  }
  for (const [text, minds, extra, end] of [["The maximum tokens you requested exceeds the model limit of 1500. Try again with a maximum tokens value that is lower than 1500.", (b) => b.max_tokens > 1500, {}, (b) => b.max_tokens === 1500],
    ["max_completion_tokens=4000 cannot be greater than max_output_tokens=1500.", (b) => b.max_tokens > 1500, {}, (b) => b.max_tokens === 1500],
    ["max_tokens out of range [1, 8192] (2013)", (b) => b.max_tokens > 8192, { max_tokens: 32000 }, (b) => b.max_tokens === 8192],
    ["the max_tokens limit (8192) is exceeded", (b) => b.max_tokens > 8192, { max_tokens: 32000 }, (b) => b.max_tokens === 8192],
    ["max_tokens too large, limit 8192 (code 20015)", (b) => b.max_tokens > 8192, { max_tokens: 32000 }, (b) => b.max_tokens === 8192],
    ["The number of function declarations must not exceed 128, but 140 were given.", (b) => b.tools.length > 128, { tools: mcp(140) }, (b) => b.tools.length === 128]]) {
    const y = await run(fresh(), [(b) => minds(b) && text], extra);
    ok(y.status === 200 && y.n === 2 && end(y.last), "but here: " + text.slice(0, 60));
  }

  // --- two causes in one request ---
  // A step is proven by a 2xx or by a refusal about something else after it. Two
  // topics settle together; thinking and effort are one topic, so one after the other.
  for (const [name, rules, end, first, second] of [["a budget and no effort", [R.budget, R.noEffort], "adaptive/-", NO_EFFORT, ADAPTIVE], ["no thinking and no effort", [R.unknownThinking, R.noEffort], "-/-", NO_EFFORT, OMIT]]) {
    const id = fresh(), xs = [];
    for (let i = 0; i < 6; i++) xs.push(await run(id, rules));
    ok(xs.every((y) => y.status === 200 && y.end === end && S(y.last) === S(xs[0].last)) && xs.map((y) => y.learned).join("|") === ["", first, "", second, "", ""].join("|") && xs[4].n === 1 && xs[5].n === 1,
      name + ": both known after four requests: " + xs.map((y) => y.n).join("/") + " calls | " + xs.map((y) => y.learned).join("|"));
  }
  for (const [name, rules, extra, learned, last] of [["a limit and a budget", [R.cap(1500), R.budget], {}, ADAPTIVE + "; output limit for M: 1500", 1], ["two limits and no effort", [R.cap(1500), R.tools(12), R.noEffort], { tools: mcp(30) }, NO_EFFORT + "; output limit for M: 1500; tool limit for M: 12", 1],
    ["too many tools and a refusal that speaks of tools", [R.tools(12), R.toolConflict, R.budget], { tools: mcp(30) }, OMIT + "; tool limit for M: 12", 1],
    ["a limit and foreign thinking blocks", [R.cap(1500), R.signedBlocks], {}, "output limit for M: 1500", 2], ["OpenAI's words about tool turns", [R.budget, R.toolConflict], {}, OMIT, 1]]) {
    const id = fresh(), xs = [];
    for (let i = 0; i < 6; i++) xs.push(await run(id, rules, extra));
    ok(xs.every((y) => y.status === 200 && S(y.last) === S(xs[0].last)) && xs.map((y) => y.learned).join("|") === "|" + learned + "||||" && xs.slice(2).every((y) => y.n === last), name + ": known after two requests: " + xs.map((y) => y.n).join("/") + " calls | " + xs[1].learned);
  }

  // Images are replaced for the request at hand, whatever is wrong with them, and
  // that is never remembered: the next image may be fine.
  for (const [text, status] of [["unsupported content block type \"image\"", 400], ["image_url is only supported by certain models.", 400], ["No endpoints found that support image input", 404], ["This is a text-only model; vision content was provided", 400],
    ["Invalid PNG image.", 400], ["You uploaded an unsupported image. Please make sure your image is valid.", 400], ["messages.4.content.1.image.source.base64: image exceeds 5 MB maximum", 400]]) {
    const id = fresh(), xs = [];
    for (let i = 0; i < 3; i++) xs.push(await run(id, [(b) => R.images(b) && envelope(text, status)], pasted));
    ok(xs.every((y) => y.status === 200 && y.n === 2 && y.end === "enabled/high" && y.learned === "" && /"type":"image"/.test(S(y.sent[0])) && !/"type":"image"/.test(S(y.last)) && /image omitted/.test(S(y.last.messages.at(-1)))),
      "an image refused (" + status + "), three times: replaced each time, never remembered: " + text.slice(0, 50));
    ok(/"type":"image"/.test(S((await run(id, [], pasted)).last)) && gw.logs.every((l) => !/images/.test(l)), "   and the next good one goes out");
  }
  for (const [text, extra] of [["No endpoints found for this model", pasted], ["thinking effort: not found", pasted], ["No endpoints found that support image input", {}]]) {
    const y = await run(fresh(), [() => envelope(text, 404)], extra);
    ok(y.n === 1 && y.status === 404 && y.res.json().error.message === text, "any other 404 is passed on: " + text);
  }
  let x;
  // A history signed by another vendor: every time, never a property of the model.
  const signed = fresh();
  for (let i = 0; i < 3; i++) { x = await run(signed, [R.signedBlocks]); ok(x.status === 200 && x.shapes === "enabled/high enabled/high/stripped" && x.learned === "", "foreign thinking blocks go, request " + (i + 1)); }

  // The same limits in the words of a provider nobody has met (made up, none is recorded).
  const typed = { tools: [{ name: "Read", input_schema: { type: "object", properties: { a: { type: ["string", "null"] } } } }] }, longId = "call_1::x::" + "A".repeat(200);
  const called = { messages: [{ role: "user", content: "go" }, { role: "assistant", content: [{ type: "tool_use", id: longId, name: "Read", input: {} }] }, { role: "user", content: [{ type: "tool_result", tool_use_id: longId, content: "ok" }] }] };
  for (const [text, minds, extra, end] of [
    ["thinking.budget_tokens is not supported by this model", (b) => b.thinking?.budget_tokens, {}, "adaptive/high"],
    ["This model does not reason; remove the reasoning options", (b) => b.thinking, {}, "-/high"],
    ["reasoning effort 'medium' is not available for xyz", (b) => b.output_config, {}, "enabled/-"],
    ["max_tokens must be less than or equal to 2048, got 4000", (b) => b.max_tokens > 2048, {}, "enabled/high"],
    ["Too many tools: 80 provided, the maximum is 64", (b) => b.tools.length > 64, { tools: mcp(80) }, "enabled/high"],
    ["This model does not accept image input", R.images, pasted, "enabled/high"],
    ["tool_call_id: at most 40 characters are allowed", (b) => S(b.messages).includes(longId), called, "enabled/high/stripped"],
    ["tools.0: input_schema uses a type array, which is not supported", (b) => /"type":\[/.test(S(b.tools)), typed, "enabled/high"],
    ["temperature must be 1 when thinking is on", (b) => b.thinking && b.temperature !== undefined, { temperature: 0.5 }, "-/high"]]) {
    x = await run(fresh(), [(b) => minds(b) && text], extra);
    ok(x.status === 200 && x.end === end, "new words: " + text + ": " + x.shapes);
  }
  x = await run(fresh(), [(b) => b.thinking && "Bad request"]);
  ok(x.status === 400 && x.n === 1, "words that name nothing cannot be helped");

  // --- a step that did not help is undone ---
  x = await run(fresh(), [(b) => b.thinking && b.temperature !== undefined && "`temperature` may only be set to 1 when thinking is enabled"], { temperature: 0.5 });
  ok(x.shapes === "enabled/high enabled/high/stripped adaptive/high -/high" && blocksOf(x.last), "the thinking blocks are back once they were not the cause: " + x.shapes);
  x = await run(fresh(), [(b) => b.thinking?.type === "enabled" && "no effort next to this thinking, request req-" + prov.calls.length + "f83a91c07, 3f2504e0-4f89-11d3-9a0c-0305e82c33" + (10 + prov.calls.length)]);
  ok(x.status === 200 && x.end === "adaptive/high", "a refusal that differs in its ids alone is the same one: " + x.shapes);
  // Two causes in one sentence: what did not help alone, together.
  x = await run(fresh(), [(b) => (b.output_config || blocksOf(b)) && "effort and thinking blocks are not taken"]);
  ok(x.status === 200 && x.end === "enabled/-/stripped", "effort and thinking blocks together, as before the steps: " + x.shapes);
  x = await run(fresh(), [(b) => (b.thinking || blocksOf(b)) && "thinking is not available here"]);
  ok(x.status === 200 && x.end === "-/high/stripped", "the thinking field and the blocks together: " + x.shapes);
  x = await run(fresh(), [(b) => blocksOf(b) && "effort: signature", (b) => b.output_config && "signature not next to this"]);
  ok(x.status === 200 && x.end === "enabled/-/stripped", "a second cause that names the first one's topic: " + x.shapes);
  x = await run(fresh(), [(b) => (b.thinking || b.output_config) && "reasoning is not available"]);
  ok(x.status === 200 && x.end === "-/-", "neither thinking nor effort: " + x.shapes);

  x = await run(fresh(), [(b) => (b.thinking || b.output_config || blocksOf(b)) && "thinking is not available here"]);
  ok(x.status === 200 && x.end === "-/-/stripped", "three causes in one sentence: " + x.shapes);
  x = await run(fresh(), [R.budget, () => "something else"]);
  ok(x.status === 400 && x.end === "adaptive/high" && x.n === 5, "what did not help against one refusal is not tried against another: " + x.shapes);
  for (const [text, extra] of [["something at most 2000", {}], ["at most 20 of something", { tools: mcp(30) }], ["some tools are odd, 20 of them", { tools: mcp(30) }], ["something else", pasted]]) {
    x = await run(fresh(), [() => text], extra);
    ok(x.n === 1, "no topic, no step: " + text);
  }
  for (const [text, extra] of [["thinking is odd", { tool_choice: { type: "tool", name: "Read" } }], ["tool_choice is odd next to thinking", {}]]) {
    x = await run(fresh(), [() => text], extra);
    ok(x.sent.every((b) => b.thinking?.type !== "disabled"), "thinking goes off only for a tool_choice that was sent and refused: " + text);
  }
  const strictest = fresh(), numbered = { tools: [{ name: "Read", input_schema: { type: "object", properties: { a: { type: "integer", enum: [1, 2] }, b: { type: "array", items: {}, maxItems: 3 } } } }] };
  for (let i = 0; i < 2; i++) x = await run(strictest, [(b) => /"enum":\[1/.test(S(b.tools)) && "tool schema invalid"], numbered);
  x = await run(strictest, [() => "tool schema invalid"], numbered);
  ok(x.n === 1, "a model known to need the strictest schemas is not asked with looser ones");

  // --- remembered when two requests needed it ---
  let id = fresh();
  const hot = [(b) => b.thinking && b.temperature !== undefined && "`temperature` may only be set to 1 when thinking is enabled"];
  await run(id, hot, { temperature: 0.5 });
  x = await run(id, hot);
  ok(x.n === 1 && x.end === "enabled/high", "after one rescue the next request starts in its own form");
  x = await run(id, hot, { temperature: 0.5 });
  ok(x.n > 1 && x.learned === "" && (await run(id, hot)).end === "enabled/high", "and one that goes through in it clears the note");
  id = fresh();
  await run(id, [R.budget]);
  await run(id, [], { tools: undefined });
  await run(id, [], off);
  await run(id, [], { max_tokens: 512 });
  x = await run(id, [R.budget]);
  ok(x.learned === ADAPTIVE, "a request that would not have needed it says nothing: without tools, thinking off, no room to think");
  x = await run(id, [], { tools: undefined });
  ok(x.end === "enabled/high" && (await run(id, [], off)).end === "disabled/-", "nor does the fact reach those");
  x = await run(id, [], { output_config: { effort: "low" } });
  ok(x.shapes === "adaptive/low", "the other efforts keep the form");
  for (let i = 0; i < 2; i++) x = await run(id, [R.budget, R.toolConflict]);
  ok(x.learned === OMIT && (await run(id, [])).shapes === "-/high", "a fact refused later is replaced the same way: " + x.shapes);
  id = fresh();
  const noMax = (b) => b.output_config?.effort === "max" && "Unsupported value: 'reasoning_effort' does not support 'max' with this model. Supported values are: 'low', 'medium', and 'high'.";
  for (let i = 0; i < 2; i++) x = await run(id, [noMax], { output_config: { effort: "max" } });
  ok(x.learned === "no effort instead of \"max\" for M" + ON && gw.logs.some((l) => /untick that level in Settings > Extra > Models/.test(l)) && (await run(id, [noMax])).shapes === "enabled/high" && (await run(id, [noMax], { output_config: { effort: "max" } })).shapes === "enabled/-",
    "a refused level costs that level, the others stay: " + x.learned);
  id = fresh();
  await run(id, [R.budget]);
  await run(id, []);
  x = await run(id, [R.budget]);
  ok(x.status === 200 && x.learned === "", "a request that went through in its own form cleared the note");
  id = fresh();
  await run(id, [R.budget]);
  x = await run(id, [R.budget, R.toolConflict]);
  ok(x.end === "-/high" && x.learned === "" && (await run(id, [R.budget, R.toolConflict])).learned === OMIT, "a note does not confirm another cure");
  const wordy = fresh();
  for (let i = 0; i < 2; i++) x = await run(wordy, [(b) => /"maxItems"/.test(S(b.tools)) && "tool schema: maxItems and temperature"], { tools: [{ name: "A", input_schema: { type: "object", properties: { a: { type: "array", items: {}, maxItems: 3 } } } }] });
  ok(x.learned === "tool schemas for M: strict, level 1", "the word alone does not keep other things from being remembered: " + x.learned);
  id = fresh();
  for (let i = 0; i < 2; i++) x = await run(id, [(b) => b.thinking && "temperature next to thinking", R.signedBlocks]);
  ok(x.status === 200 && x.end === "-/high/stripped" && x.learned === "", "also when another step came after it");
  // About a sampling parameter next to thinking: cured every time, never kept.
  for (const word of ["temperature", "top_p", "top_k"]) {
    id = fresh();
    for (let i = 0; i < 3; i++) x = await run(id, [(b) => b.thinking && word + " cannot be set with thinking"]);
    ok(x.status === 200 && x.n === 4 && x.learned === "", word + " next to thinking says nothing about the model: " + x.n + " calls");
  }
  id = fresh();
  for (let i = 0; i < 2; i++) x = await run(id, [(b) => b.output_config && "effort and temperature exclude each other"]);
  ok(x.status === 200 && x.end === "enabled/-" && x.learned === "", "nor next to the effort");
  // A max_tokens too small for thinking is about the request as well.
  const roomy = [(b) => b.thinking && b.max_tokens < 4096 && "thinking requires max_tokens of at least 4096"], cramped = [(b) => b.output_config && b.max_tokens < 4096 && "effort requires max_tokens of at least 4096"];
  for (const [rules, end] of [[roomy, "-/high"], [cramped, "enabled/-"]]) {
    id = fresh();
    for (let i = 0; i < 3; i++) { x = await run(id, rules, { max_tokens: 2000 }); ok(x.status === 200 && x.end === end && x.n > 1 && x.learned === "", "a small max_tokens: cured, never kept: " + x.shapes); }
    ok((await run(id, rules, { max_tokens: 32000 })).shapes === "enabled/high", "a larger one keeps its thinking and effort");
  }
  // Nothing is noted or stored when the request failed in the end.
  id = fresh();
  for (const answer of [envelope("no more", 400), reply(429, { error: { message: "rate limited" } }), reply(500, "x")]) {
    x = await run(id, [R.budget, R.cap(1500)], {}, answer);
    ok(x.status >= 400 && x.learned === "", "failed in the end (" + x.status + "): nothing learned");
  }
  x = await run(id, [R.budget]);
  ok(x.learned === "" && x.sent[0].max_tokens === 4000, "nor noted, a limit neither");
  // Per provider, per model, until the routes change.
  const twin = routes();
  twin.providers.push({ id: "tr2", baseUrl: PBASE, apiKey: "sk-test-1234567890", extraBody: { provider: { usage: "byok" } }, models: [{ id: "m0", alias: "claude-other-m0" }] });
  cur = twin;
  for (const rules of [[R.unknownThinking], [R.cap(1500)]]) for (let i = 0; i < 2; i++) await run("m0", rules);
  ok((await run("m0", [])).shapes === "-/high" && (await run("other-m0", [])).shapes === "enabled/high" && (await run("other-m0", [])).last.max_tokens === 4000 && (await run("m1", [])).shapes === "enabled/high", "another provider with the same model id, or another model, knows nothing of it");
  cur = routes();
  ok((await run("m0", [])).shapes === "enabled/high", "nor the same one after a configuration change");
  id = fresh();
  await run(id, [R.budget], {}, (req, res) => { cur = routes(); reply(200, {})(req, res); });
  x = await run(id, [R.budget]);
  ok(x.learned === "", "a request still running on the old configuration does not count for the new one");
  // Requests side by side meet the same passing cause: they do not confirm each other.
  id = fresh();
  prov.reset(); gw.logs.length = 0; prov.fallback = provider([R.budget], (req, res, c) => setTimeout(() => reply(200, {})(req, res, c), 40));
  await Promise.all([1, 2, 3].map(() => msg(gw, turnBody(id))));
  ok(prov.calls.length === 15 && facts() === "", "three requests at the same time are one: " + facts());
  ok((await run(id, [])).shapes === "enabled/high", "the next one starts in its own form");
  await run(id, [R.budget]);
  ok((await run(id, [R.budget])).learned === ADAPTIVE, "and one after another they count");
  // A refusal that is never the same twice: the steps before the last prove nothing.
  let tick = 0;
  for (const [name, text] of [["a counter", () => "err " + ++tick + ": effort high, thinking signature bad"], ["alternating texts", () => (tick++ % 2 ? "A: " : "B: ") + "reasoning effort or thinking signature problem"], ["a time", () => "2026-12-29T10:11:" + (10 + tick++ % 50) + ".5Z thinking signature bad; effort high"]]) {
    id = fresh();
    for (let i = 0; i < 3; i++) { x = await run(id, [(b) => blocksOf(b) && text()]); ok(x.status === 200 && !blocksOf(x.last) && x.learned === "", name + ", request " + (i + 1) + ": nothing kept: " + x.shapes); }
    if (name === "a time") ok(x.end === "enabled/high/stripped", "a time is not another refusal: the effort is back");
    ok((await run(id, [])).shapes === "enabled/high", "   a healthy request goes out whole");
  }
  for (const [what, texts] of [["thinking is the same subject as effort", ["effort is odd", "thinking is odd"]], ["silence later on proves nothing about an earlier step", ["effort is odd", "effort and image are odd", "a signature is odd"]]]) {
    id = fresh();
    for (let i = 0; i < 2; i++) { let at = 0; x = await run(id, [(b) => blocksOf(b) && texts[Math.min(at++, texts.length - 1)]], pasted); }
    ok(x.status === 200 && x.end === "enabled/-/stripped" && x.n === texts.length + 1 && x.learned === "", what + ": " + x.shapes);
  }
  // Something else in between proves nothing when the topic comes back.
  id = fresh();
  for (let i = 0; i < 2; i++) x = await run(id, [(b) => b.output_config && blocksOf(b) && "effort is odd", R.images, (b) => blocksOf(b) && "the effort was not it, a signature is"], pasted);
  ok(x.status === 200 && x.end === "enabled/-/stripped" && x.learned === "", "a topic that comes back later is still open: " + x.shapes);
  id = fresh();
  for (let i = 0; i < 2; i++) x = await run(id, [(b) => blocksOf(b) && reply(400, { error: { message: b.output_config ? "effort is odd" : "a signature is odd", metadata: { raw: "effort " + tick++ } } })]);
  ok(x.status === 200 && x.learned === "", "nor does a sentence without it when the rest of the body names it");
  id = fresh();
  for (let i = 0; i < 2; i++) x = await run(id, [(b) => b.thinking && reply(400, { errors: [{ message: "thinking is not supported" }] })]);
  ok(x.status === 200 && x.learned === OMIT, "the word message around the text says nothing about messages");
  // A form of thinking that does not go with this conversation.
  for (const text of ["When thinking is enabled, the final assistant message must start with a thinking block", "thinking needs a signed history", "the previous turn has no thinking"]) {
    id = fresh();
    for (let i = 0; i < 3; i++) x = await run(id, [(b) => b.thinking && text]);
    ok(x.status === 200 && x.end === "-/high" && x.learned === "" && (await run(id, [])).shapes === "enabled/high", "about the conversation, never kept: " + text.slice(0, 50));
  }

  // --- about this request or its history: never another form of thinking ---
  for (const text of ["messages.1.content.0: Invalid `signature` in `thinking` block", "Function call is missing a thought_signature in functionCall parts.", "Corrupted thought signature.",
    "Unknown parameter: 'input[1].content[0].thinking'.", "Invalid value at 'contents[1].parts[0].thinking'", "The `reasoning_content` in the thinking mode must be passed back to the API.", "messages[1].content[0]: unknown parameter 'thinking'"]) {
    x = await run(fresh(), [() => text]);
    ok(x.status === 400 && x.sent.every((b) => b.thinking?.type === "enabled") && x.n <= 2 && x.res.json().error.message === text, "never cured, thinking stays: " + text.slice(0, 50) + ": " + x.shapes);
    id = fresh();
    for (let i = 0; i < 2; i++) x = await run(id, [(b) => blocksOf(b) && text]);
    ok(x.status === 200 && x.end === "enabled/high/stripped" && x.learned === "", "   cured without the blocks, and not remembered");
  }
  id = fresh();
  for (let i = 0; i < 2; i++) x = await run(id, [(b) => blocksOf(b) && "User messages cannot contain reasoning content. Please remove the reasoning content and try again."]);
  ok(x.status === 200 && x.shapes === "enabled/high enabled/high/stripped" && x.learned === "", "the blocks called reasoning content: " + x.shapes);
  x = await run(fresh(), [(b) => b.output_config && "reasoning_effort is unknown"]);
  ok(x.shapes === "enabled/high enabled/-", "an effort is not content");
  x = await run(fresh(), [() => "reasoning_effort is unknown"]);
  ok(x.sent.every((b) => blocksOf(b)) , "and does not cost the blocks: " + x.shapes);
  x = await run(fresh(), [R.budget, (b) => blocksOf(b) && "thinking blocks are not allowed in this request"]);
  ok(x.status === 200 && x.end === "adaptive/high/stripped", "blocks refused after the budget: adaptive thinking stays: " + x.shapes);
  x = await run(fresh(), [() => "something else"]);
  ok(x.n === 1 && x.status === 400, "a refusal about nothing known is passed on");
  x = await run(fresh(), [() => "thinking is not available here"], { thinking: undefined, output_config: undefined });
  ok(x.shapes === "-/- -/-/stripped" && x.status === 400, "a request that says nothing about thinking gets no form of it");

  // --- against the forwarder before the steps, on providers made at random ---
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return Math.floor(seed / 65536) % n; }, pick = (a) => a[rnd(a.length)];
  const MINDS = [(b) => b.output_config, blocksOf, (b) => b.thinking?.type === "enabled", (b) => b.thinking, (b) => b.output_config && blocksOf(b), (b) => b.output_config || blocksOf(b), (b) => b.thinking && b.output_config, (b) => b.thinking?.type === "adaptive", (b) => b.max_tokens > 2000, (b) => /maxItems/.test(S(b.tools || ""))];
  const TEXTS = ["effort x", "thinking x", "signature x", "thinking effort x", "bad reasoning", "use adaptive thinking and effort", "messages.1.content: thinking", "tool schema invalid", "max_tokens at most 2000", "tool_choice and thinking and effort", "reasoning_effort and signature", "nothing"];
  const seen = { cases: 0, before: 0, same: 0, effortBack: 0, wrong: [], most: 0, repeated: 0 };
  const sized = { tools: [{ name: "A", input_schema: { type: "object", properties: { a: { type: "array", maxItems: 3 } } } }] };
  for (; seen.cases < 1200; seen.cases++) {
    const rules = Array.from({ length: 1 + rnd(4) }, () => { const minds = pick(MINDS), text = pick(TEXTS); return (b) => (minds(b) ? text : null); });
    if (next > 1380) { cur = routes(); next = 0; }
    x = await run(fresh(), rules, Object.assign({}, rnd(2) ? sized : {}, rnd(5) ? {} : off));
    seen.most = Math.max(seen.most, x.n);
    if (new Set(x.sent.map(S)).size !== x.n) seen.repeated++;
    const old = before(rules, x.sent[0]);
    if (!old) continue;
    seen.before++;
    if (x.status === 200 && S(old) === S(x.last)) seen.same++;
    // The same refusal twice: the effort was not the cause and comes back.
    else if (x.status === 200 && x.last.output_config && !old.output_config && S(Object.assign(clone(x.last), { output_config: undefined })) === S(old)) seen.effortBack++;
    else seen.wrong.push(rules.map((r) => String(r(x.sent[0]))) + " " + x.shapes);
  }
  ok(seen.before > 200 && seen.same > 0.9 * seen.before, "of " + seen.cases + " random providers, " + seen.before + " worked before and " + seen.same + " end with the same body");
  ok(seen.wrong.length === 0, "the others (" + seen.effortBack + ") with the effort kept on top, none worse: " + seen.wrong.slice(0, 3).join(" || "));
  ok(seen.repeated === 0 && seen.most <= 12, "no body is sent twice, " + seen.most + " calls at most");
  // A provider that refuses everything, in new words and with every topic each time.
  let n = 0;
  x = await run(fresh(), [() => "effort thinking image tool_use id schema cache_control ttl max_tokens at most 2000: tools at most 9 #" + n++], Object.assign({}, pasted, { tools: mcp(30) }));
  ok(x.status === 400 && x.n <= 18 && new Set(x.sent.map(S)).size === x.n, "every topic refused in ever new words: it ends after " + x.n + " calls");

  // --- the log, streaming, a client that leaves ---
  id = fresh();
  x = await run(id, [(b) => b.thinking?.type === "enabled" && "no thinking\nbudget  here " + "z".repeat(300)]);
  const steps = gw.logs.filter((l) => /-> retry/.test(l));
  ok(steps.length === x.n - 1 && steps.at(-1) === "400 from tr for " + id + " -> retry with adaptive thinking: no thinking budget here " + "z".repeat(175), "one line per step: " + steps.at(-1).slice(0, 90));
  const sse = ["message_start", "content_block_start", "content_block_delta", "content_block_stop", "message_stop"].map((type) => "event: " + type + "\ndata: " + S(
    type === "message_start" ? { type, message: { id: "m", usage: { input_tokens: 1 } } } : type === "content_block_start" ? { type, index: 0, content_block: { type: "text", text: "" } }
      : type === "content_block_delta" ? { type, index: 0, delta: { type: "text_delta", text: "OK" } } : type === "content_block_stop" ? { type, index: 0 } : { type }) + "\n\n").join("");
  x = await run(fresh(), [R.budget, R.noReasoning], { stream: true }, replySse(sse, 40));
  ok(x.sent.every((b) => b.stream === true) && /text\/event-stream/.test(x.res.headers["content-type"]) && x.res.text === sse, "stream: true: one whole stream, nothing of the refused attempts");
  prov.reset();
  let gone;
  const left = new Promise((r) => { gone = r; });
  prov.fallback = (req, res, c) => { if (prov.calls.length < 3) return provider([R.budget])(req, res, c); res.on("close", gone); abort.destroy(); };
  const abort = http.request({ socketPath: gw.state().socketPath, agent: false, method: "POST", path: "/v1/messages", headers: { "content-type": "application/json" } });
  abort.on("error", () => {});
  abort.end(S(turnBody(fresh())));
  await left; await sleep(60);
  ok(prov.calls.length === 3, "a client that leaves between two steps ends them: " + prov.calls.length);

  // --- where a topic is not the one it looks like ---
  for (const text of ["max_tokens is too large", "max_tokens is too large (HTTP 400, see section 422)", "max_tokens is too large: 4000, model-2024-08 v1500.2", "max_tokens is over the limit for gpt-2024 v1500", "max_tokens: context window of 2048 tokens exceeded", "max_tokens over the thinking budget of 2000"]) {
    x = await run(fresh(), [() => text], off);
    ok(x.sent.every((b) => b.max_tokens === 4000), "no output limit in: " + text);
  }
  x = await run(fresh(), [(b) => b.max_tokens > 2048 && "max_completion_tokens: 4,000 is not between 1,024 and 2,048 (since 2026-12-28)"]);
  ok(x.status === 200 && x.last.max_tokens === 2048, "digits in groups are one number");
  x = await run(fresh(), [(b) => b.max_tokens > 1500 && "max_tokens at most 3000", (b) => b.max_tokens > 1500 && "max_tokens at most 1500"]);
  ok(x.status === 400 && x.n === 2 && x.learned === "", "one such retry per request");
  for (const text of ["tools[3].name: at most 64 characters", "tools.12.input_schema: exceeds the limit of 20 properties", "tools: descriptions exceed the limit of 25 tokens", "at most 4 tools"]) {
    x = await run(fresh(), [() => text], Object.assign({ tools: mcp(90) }, off));
    ok(x.sent.every((b) => b.tools.length === 90), "no number of tools in: " + text);
  }
  x = await run(fresh(), [() => "unsupported content block type \"image\""]);
  ok(x.n === 1 && x.status === 400, "no image sent, no retry");
  x = await run("blind", [() => "unsupported content block type \"image\""], pasted);
  ok(x.n === 1 && x.status === 400 && /image omitted/.test(S(x.last)), "nor for a model set to no vision");

  // --- Anthropic's own API and adaptive Claude models keep their request ---
  cur = { providers: [{ id: "tr", baseUrl: prov.url, apiKey: "sk-ant-api-1234567890", native: true, models: [{ id: "claude-opus-5-5", alias: "claude-own" }] }] };
  for (const text of [R.cap(1500)({ max_tokens: 4000 }), "unsupported content block type \"image\"", "no reasoning here", "effort", "cache_control: Extra inputs are not permitted", R.tools(12)({ tools: mcp(30) }), "tools.0.input_schema: invalid"]) {
    x = await run("own", [() => text], Object.assign({ tools: mcp(30) }, pasted));
    ok(x.n === 1 && x.status === 400, "Anthropic's own API: no such retry: " + text.slice(0, 40));
  }
  x = await run("own", [R.signedBlocks]);
  ok(x.status === 200 && x.n === 2 && !blocksOf(x.last), "but one without foreign thinking blocks");
  x = await run("own", [() => envelope("parameter 'thinking' is not allowed", 403)]);
  ok(x.n === 1, "a 403 there is the key");
  x = await run("own", [() => "thinking"]);
  ok(x.status === 400 && x.n === 2, "once");
  cur = { providers: [{ id: "tr", baseUrl: PBASE, apiKey: "sk-test-1234567890", models: [{ id: "anthropic/claude-opus-5", alias: "claude-relay" }] }] };
  const relay = { thinking: { type: "adaptive" } };
  x = await run("relay", [() => "thinking is not taken"], Object.assign({ tool_choice: { type: "tool", name: "Read" } }, relay));
  ok(x.status === 400 && x.sent.every((b) => b.thinking.type === "adaptive"), "an adaptive Claude model elsewhere keeps its form of thinking");
  x = await run("relay", [() => "no reasoning here"], relay);
  ok(x.n === 1, "and its effort");
  x = await run("relay", [() => "tool_choice is incompatible with thinking"], Object.assign({ tool_choice: { type: "tool", name: "Read" } }, relay));
  ok(x.sent.every((b) => b.thinking.type === "adaptive"), "next to a forced tool as well");
  for (let i = 0; i < 2; i++) x = await run("relay", [R.noEffort], relay);
  ok(x.end === "adaptive/-" && /^no effort instead of "medium"/.test(x.learned) && (await run("relay", [], relay)).shapes === "adaptive/-", "but an unsupported effort is remembered there too");
  await gw.stop();
}

// --- what providers refuse or mishandle besides thinking ------------------------------------
{
  const tr = (message, extra) => ({ error: Object.assign({ code: null, message, metadata: { provider_name: "x", raw: "..." }, param: null, source: "provider", status: 400, type: "invalid_request_error" }, extra), type: "error" });
  const no = (message, status, extra) => reply(status || 400, tr(message, extra));
  const fine = () => reply(200, {});
  const named = { "z-ai/glm": 1, "google/gemini-3.5-flash-lite": 1, "openai/gpt-5.4-mini": 1, "anthropic/claude-haiku-5.5": 1, "anthropic/claude-haiku-4.5": 1, "moonshotai/kimi": 1 };
  const routes = () => ({ providers: [
    { id: "tr", baseUrl: PBASE, apiKey: "sk-test-1234567890", models: [{ id: "gemini/claude-haiku-4.5", alias: "claude-every" }].concat(Object.keys(named).map((id) => ({ id, alias: "claude-" + id.replace(/[/.]/g, "-").replace("anthropic-claude", "relay") }))
      .concat(Array.from({ length: 200 }, (_, i) => ({ id: "n" + i })))) },
    { id: "own", baseUrl: prov.url, apiKey: "sk-ant-api-1234567890", native: true, models: [{ id: "claude-opus-5-5", alias: "claude-own" }] }] });
  let cur = routes(), next = 0;
  const fresh = () => "claude-n" + next++;
  const GLM = "claude-z-ai-glm", GEMINI = "claude-google-gemini-3-5-flash-lite", GPT = "claude-openai-gpt-5-4-mini", HAIKU5 = "claude-relay-haiku-5-5", HAIKU4 = "claude-relay-haiku-4-5", KIMI = "claude-moonshotai-kimi";
  const gw = await mk(() => cur);
  // Answers in order, or `rules`: a provider that refuses by them (see provider()).
  // `deep`: JSON text that goes into the body in place of the string DEEP.
  const DEEP = "@deep@";
  const run = async (model, answers, extra, rules, deep) => {
    prov.reset(); gw.logs.length = 0; prov.queue.push(...answers);
    if (rules) prov.fallback = provider(rules);
    const body = Object.assign({ model, max_tokens: 4000, messages: [{ role: "user", content: "go" }] }, extra);
    const res = await msg(gw, deep === undefined ? body : JSON.stringify(body).replace(JSON.stringify(DEEP), () => deep));
    return { res, status: res.status, sent: prov.calls.map((c) => c.json()), learned: gw.logs.filter((l) => /kept until the routes change$/.test(l)).map((l) => l.replace(/ \(untick.*\)/, "").replace(/(tr|own)\/[^\s:,]+/, "M").replace(", kept until the routes change", "")).join("; ") };
  };
  const play = (model, rules, extra) => run(model, [], extra, rules);
  // A model that needs the same correction on two requests knows it on the
  // third. Gives the first and the last of the three.
  const thrice = async (name, model, rules, extra, learned, check) => {
    const a = await play(model, rules, extra), b = await play(model, rules, extra), c = await play(model, rules, extra);
    ok(a.status === 200 && a.sent.length > 1 && a.learned === "" && b.sent.length === a.sent.length && b.learned === learned && c.sent.length === 1 && c.status === 200 && S(c.sent[0]) === S(a.sent.at(-1)) && check(c.sent[0]),
      name + ": " + a.sent.length + "/" + b.sent.length + "/" + c.sent.length + " calls | " + b.learned);
    return a;
  };
  const said = (x) => JSON.parse(x.res.text).error.message;
  const S = JSON.stringify;

  // --- streams: a text or thinking block without its stop ---
  const ev = (type, o) => "event: " + type + "\ndata: " + S(Object.assign({ type }, o)) + "\n\n";
  const start = (index, type) => ev("content_block_start", { index, content_block: type === "tool_use" ? { type, id: "t" + index, name: "Read", input: {} } : type === "thinking" ? { type, thinking: "" } : { type, text: "" } });
  const delta = (index, type) => ev("content_block_delta", { index, delta: type === "tool_use" ? { type: "input_json_delta", partial_json: "{}" } : type === "thinking" ? { type: "thinking_delta", thinking: "h" } : { type: "text_delta", text: "x" } });
  const stop = (index) => ev("content_block_stop", { index });
  const head = ev("message_start", { message: { id: "m", usage: { input_tokens: 1 } } }), tail = ev("message_delta", { delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } }) + ev("message_stop", {});
  const block = (i, t) => start(i, t) + delta(i, t);
  const stream = async (text, name, expected) => {
    for (const cut of [7, 100000]) {
      const x = await run(fresh(), [replySse(text, cut)], { stream: true });
      ok(x.res.text === (expected === undefined ? text : expected), name + " (chunks of " + cut + ")");
      next--;
    }
  };
  await stream(head + block(0, "thinking") + block(1, "text") + stop(1) + tail, "thinking never closed, then text: closed before the text", head + block(0, "thinking") + stop(0) + block(1, "text") + stop(1) + tail);
  await stream(head + block(0, "thinking") + block(1, "tool_use") + stop(1) + tail, "thinking never closed, then a tool call", head + block(0, "thinking") + stop(0) + block(1, "tool_use") + stop(1) + tail);
  await stream(head + block(0, "text") + block(1, "tool_use") + stop(0) + stop(1) + tail, "a text block closed late: its stop moves up, once", head + block(0, "text") + stop(0) + block(1, "tool_use") + stop(1) + tail);
  await stream(head + block(0, "thinking") + tail, "a last block never closed: closed before message_delta", head + block(0, "thinking") + stop(0) + tail);
  await stream(head + block(0, "text") + ev("message_stop", {}), "or before message_stop", head + block(0, "text") + stop(0) + ev("message_stop", {}));
  await stream(head + block(0, "thinking") + stop(0) + block(1, "text") + stop(1) + block(2, "tool_use") + stop(2) + tail, "a well-formed stream is passed byte for byte");
  await stream(head + block(0, "tool_use") + block(1, "tool_use") + stop(0) + stop(1) + tail, "parallel tool calls stopped at the end are left alone");
  await stream(head + block(0, "thinking") + block(1, "text") + delta(1, "thinking") + stop(1) + block(2, "text") + stop(2) + tail, "together with a mixed block: every index follows",
    head + block(0, "thinking") + stop(0) + block(1, "text") + stop(1) + block(2, "thinking") + stop(2) + block(3, "text") + stop(3) + tail);

  const more = (i, t, text) => delta(i, t).replace("\"x\"", S(text));
  await stream(head + block(0, "text") + start(1, "tool_use") + delta(0, "text") + delta(1, "tool_use") + stop(0) + stop(1) + tail, "more text for a block closed before a tool call goes on in a new block",
    head + block(0, "text") + stop(0) + start(1, "tool_use") + start(2, "text") + delta(2, "text") + stop(2) + delta(1, "tool_use") + stop(1) + tail);
  const md = ev("message_delta", { delta: { stop_reason: null }, usage: { output_tokens: 1 } });
  await stream(head + block(0, "text") + md + more(0, "text", "b") + stop(0) + tail, "the same after a message_delta in the middle",
    head + block(0, "text") + stop(0) + md + start(1, "text") + more(1, "text", "b") + stop(1) + tail);
  await stream(head + block(0, "text") + start(1, "tool_use") + more(0, "text", "") + delta(1, "tool_use") + stop(0) + stop(1) + tail, "an empty delta for a closed block opens none", head + block(0, "text") + stop(0) + block(1, "tool_use") + stop(1) + tail);
  const signed = ev("content_block_delta", { index: 0, delta: { type: "signature_delta", signature: "s" } });
  await stream(head + block(0, "thinking") + block(1, "text") + signed + stop(1) + tail, "a signature that comes after the block was closed is left out", head + block(0, "thinking") + stop(0) + block(1, "text") + stop(1) + tail);
  await stream(head + block(0, "tool_use") + start(1, "text") + delta(1, "thinking") + stop(1) + delta(0, "tool_use") + stop(0) + tail, "an open tool call keeps its index when a block of ours comes in between",
    head + block(0, "tool_use") + start(1, "text") + stop(1) + start(2, "thinking") + delta(2, "thinking") + stop(2) + delta(0, "tool_use") + stop(0) + tail);
  await stream(head + block(0, "thinking") + delta(0, "text") + stop(0) + block(1, "thinking") + block(2, "tool_use") + stop(2) + tail, "an unclosed block after a mixed one",
    head + block(0, "thinking") + stop(0) + start(1, "text") + delta(1, "text") + stop(1) + block(2, "thinking") + stop(2) + block(3, "tool_use").replace("\"t3\"", "\"t2\"") + stop(3) + tail);

  // --- tool results in the order of their calls ---
  const use = (id) => ({ type: "tool_use", id, name: "Read", input: {} }), result = (id, content) => ({ type: "tool_result", tool_use_id: id, content: content || id });
  const turn = (calls, content) => ({ messages: [{ role: "user", content: "go" }, { role: "assistant", content: calls }, { role: "user", content }] });
  const order = (b) => b.messages[2].content.map((c) => c.tool_use_id || c.text).join();
  let x = await run(GLM, [], turn([use("a"), use("b"), use("c")], [{ type: "text", text: "one" }, result("b"), result("x"), result("c"), { type: "text", text: "two" }, result("a"), result("y")]));
  ok(order(x.sent[0]) === "a,b,c,x,y,one,two", "results in call order, unknown ones after them, the rest behind: " + order(x.sent[0]));
  x = await run(GLM, [], { messages: turn([use("a"), use("b")], [result("b")]).messages.concat([{ role: "user", content: [result("a")] }]) });
  ok(order(x.sent[0]) === "a,b", "also across two user messages in a row");
  x = await run("claude-own", [], turn([use("a"), use("b")], [result("b"), result("a")]));
  ok(order(x.sent[0]) === "b,a", "not on Anthropic's own API");

  // --- tool ids ---
  const LONG = "call_1::gts::AY89a1+p6/" + "Qx9=".repeat(200), ODD = "functions.Read:0", hash = (id) => "toolu_" + createHash("sha256").update(id).digest("hex").slice(0, 24);
  const foreign = turn([use(LONG), use(ODD), use("call_ok-1_x")], [result(LONG), result(ODD), result("call_ok-1_x")]);
  const ids = (b) => b.messages[1].content.map((c) => c.id).concat(b.messages[2].content.map((c) => c.tool_use_id)).join(" ");
  const hashed = [hash(LONG), hash(ODD), "call_ok-1_x"], own = [LONG, ODD, "call_ok-1_x"];
  // A provider gets them as they are; a model that refuses one gets clean ones from then on.
  const REFUSED = ["messages.1.content.0.tool_use.id: String should match pattern '^[a-zA-Z0-9_-]+$'", "messages.2.content.0.tool_result.tool_use_id: String should match pattern '^[a-zA-Z0-9_-]+$'",
    "Invalid 'messages[2].tool_calls[0].id': string too long. Expected a string with maximum length 64, but got a string with length 953 instead.",
    "Invalid 'input[2].call_id': string too long. Expected a string with maximum length 64, but got a string with length 705 instead.", "Invalid 'call_id': string too long."];
  const badId = (text) => (b) => /"(?:id|tool_use_id)":"(?![a-zA-Z0-9_-]{1,64}")/.test(S(b.messages)) && text;
  for (const text of REFUSED.concat(["tool_call_id: at most 64 characters are allowed"])) {
    const m = fresh();
    x = await thrice("sent as they are, replaced on both sides once refused: " + text.slice(0, 60), m, [badId(text)], foreign, "clean tool ids for M", (b) => ids(b) === hashed.concat(hashed).join(" "));
    ok(ids(x.sent[0]) === own.concat(own).join(" "), "the first time as they are");
    x = await run(m, [no(text), fine()], turn([use("call_1")], [result("call_1")]));
    ok(x.sent.length === 1 && x.status === 400, "nothing to replace, no retry");
  }
  x = await run(fresh(), [no(REFUSED[2]), fine()], turn([use("a".repeat(64)), use("b".repeat(65))], [result("a".repeat(64)), result("b".repeat(65))]));
  ok(ids(x.sent[1]).startsWith("a".repeat(64) + " toolu_"), "64 characters are fine, 65 are not");
  const THOUGHT = "call_ab__thought__" + "Qx9/".repeat(40);
  const gem = turn([use(LONG), use(THOUGHT), use(ODD)], [result(LONG), result(THOUGHT), result(ODD)]);
  x = await run(GEMINI, [no(REFUSED[0]), fine()], gem);
  ok(ids(x.sent[0]).startsWith([LONG, THOUGHT, ODD].join(" ")) && ids(x.sent[1]).startsWith([LONG, THOUGHT, hash(ODD)].join(" ")), "a Gemini model always gets the ids with its thought signature back, TrustedRouter's and LiteLLM's");
  cur = routes();
  const LEGAL = "toolu_" + "a".repeat(70);
  x = await run("claude-own", [], turn([use(LONG), use(LEGAL)], [result(LONG), result(LEGAL)]));
  ok(ids(x.sent[0]) === [hash(LONG), LEGAL, hash(LONG), LEGAL].join(" "), "Anthropic's own API: only characters it refuses, not the length, and without a refusal first");
  // The forward hop to Anthropic: only the id values change, and only when one is bad.
  const spaced = (b) => JSON.stringify(b, null, 1).replace("\"messages\"", "\"mess\\u0061ges\"");
  const tricky = Object.assign({ model: "claude-opus-5", max_tokens: 10, note: LONG }, foreign);
  tricky.messages = tricky.messages.concat([{ role: "user", content: [{ type: "text", text: "id " + LONG + " {\"type\":\"tool_use\",\"id\":\"" + ODD + "\"}" }, { type: "tool_use", id: "fine", name: "Read", input: { type: "tool_use", id: LONG } }] }]);
  for (const path of ["/v1/messages?beta=true", "/v1/messages/count_tokens?beta=true"]) {
    anth.reset(); gw.logs.length = 0;
    await call(gw, { body: spaced(tricky), path });
    const want = spaced(tricky);
    let expected = want;
    for (const [k, id] of [["id", LONG], ["id", ODD], ["tool_use_id", LONG], ["tool_use_id", ODD]]) expected = expected.replace("\"" + k + "\": " + S(id), () => "\"" + k + "\": " + S(hash(id)));
    ok(anth.calls.length === 1 && anth.calls[0].body.toString() === expected && expected !== want && expected.split(LONG).length === 5, "to Anthropic (" + path.split("?")[0] + "): the id values are replaced in place, nothing else");
    ok(gw.logs.some((l) => l === "4 tool id(s) of another provider replaced for Anthropic (model claude-opus-5)"), "with one log line, without the ids");
  }
  anth.reset();
  await call(gw, { body: spaced(Object.assign({ diagnostics: { previous_message_id: "gen-1" } }, tricky)) });
  const both = anth.calls[0].json();
  ok(both.diagnostics.previous_message_id === null && ids(both) === hashed.concat(hashed).join(" "), "together with another provider's message id");
  // Every value in its place, whatever stands around it.
  const quoted = "a::\"\\\u00e9\ud83d\ude00", esc = "\"a::\\u0022\\u005c\\u00e9\\ud83d\\ude00\"", strange = (a, b, prev) => `{ "n":9007199254740993123,"diagnostics":{"previous_message_id" : ${prev} },"messages":[{"role":"user","content":${S(quoted)}},{"content":[{"input":{"id":${S(quoted)},"type":"tool_use"},"id":"dup::1","type":"text","id" : ${a} ,"type":"tool_use","z":1.50}],"role":"assistant"},null,{"role":"user","content":[{"tool_use_id":${b},"type":"tool_result","content":[{"type":"tool_result","tool_use_id":${S(quoted)}}]}]}],"model":"claude-opus-5","system":${S(quoted)}}`;
  anth.reset();
  await call(gw, { body: strange(S(quoted), esc, "\"gen-1\"") });
  ok(anth.calls[0].body.toString() === strange(S(hash(quoted)), S(hash(quoted)), "null"), "escapes, repeated keys, big numbers and nested look-alikes around the ids stay as they are");
  const legal = JSON.stringify(Object.assign({ model: "claude-opus-5", max_tokens: 10 }, turn([use(LEGAL)], [result(LEGAL)])));
  anth.reset();
  await call(gw, { body: legal });
  ok(anth.calls[0].body.toString() === legal, "an id of legal characters is not touched, however long");
  const session = [];
  for (let i = 0; i < 750; i++) { const id = "call_" + i + "::gts::" + "A".repeat(400); session.push({ role: "assistant", content: [use(id)] }, { role: "user", content: [result(id, "z".repeat(4096))] }); }
  anth.reset();
  const began = performance.now();
  await call(gw, { body: { model: "claude-opus-5", max_tokens: 10, messages: session } });
  const took = performance.now() - began;
  ok(anth.calls[0].json().messages.every((m) => /^toolu_/.test(m.content[0].id || m.content[0].tool_use_id)) && took < 700, "1500 ids in a long session are replaced in one pass: " + Math.round(took) + " ms");
  const clean = spaced(Object.assign({ model: "claude-opus-5", max_tokens: 10, note: LONG }, turn([use("toolu_01"), use("call_1")], [result("call_1"), result("toolu_01"), { type: "text", text: LONG }])));
  anth.reset();
  await call(gw, { body: clean });
  ok(anth.calls[0].body.toString() === clean, "a request without such an id leaves byte for byte");

  // --- context limits ---
  const router = (sum, m, c) => "This model's maximum context length is 131072 tokens. However, you requested " + sum + " tokens (" + m + " in the messages, " + c + " in the completion). Please reduce the length of the messages or completion.";
  for (const [text, want] of [
    [router(149578, 117578, 32000), "input length and `max_tokens` exceed context limit: 117578 + 32000 > 131072, decrease input length or `max_tokens` and try again"],
    [router(131073, 131072, 1), "input length and `max_tokens` exceed context limit: 131072 + 1 > 131072, decrease input length or `max_tokens` and try again"],
    [router(131074, 131073, 1), "prompt is too long: 131073 tokens > 131072 maximum"],
    [router(211292, 179292, 32000), "prompt is too long: 179292 tokens > 131072 maximum"],
    ["Input length (300497) exceeds model's maximum context length (131072).", "prompt is too long: 300497 tokens > 131072 maximum"],
    ["Input too long: 336754 input tokens, limit is 131072 for this model", "prompt is too long: 336754 tokens > 131072 maximum"],
    ["This model's maximum context length is 131072 tokens. However, your prompt contains at least 131073 input tokens, which exceeds this limit even without any output tokens. Please reduce the length of the input prompt. (parameter=input_tokens, value=131073)", "prompt is too long: 131073 tokens > 131072 maximum"]]) {
    x = await run(GLM, [no(text)]);
    ok(x.sent.length === 1 && x.status === 400 && said(x) === want, want);
  }
  for (const text of ["invalid request error trace_id: a4a7f97473cc2655c8881364d57446a6", router(1000, 500, 500)]) {
    x = await run(GLM, [no(text)]);
    ok(said(x) === text, "passed on unchanged: " + text.slice(0, 60));
  }

  // --- a parameter refused with a 403 ---
  const blocked = (p) => no("{\"errors\":[\"Request blocked: parameter '" + p + "' is not allowed\"],\"id\":\"008f835d3bfd658f9b86bc00b8064459\"}", 403, { status: 403, type: "permission_error" });
  const think = { thinking: { type: "enabled", budget_tokens: 2000 }, output_config: { effort: "high" } };
  await thrice("thinking refused with a 403 is left out", fresh(), [(b) => b.thinking && blocked("thinking")], think, "thinking mode for M: omit (without tools)", (b) => !("thinking" in b) && b.output_config.effort === "high");
  x = await run(fresh(), [blocked("top_p")], think);
  ok(x.sent.length === 1 && x.status === 400 && /refused the request: .*parameter 'top_p' is not allowed/.test(said(x)) && !/key/.test(said(x)), "another parameter: the provider's words, not a rejected key: " + said(x));
  x = await run(fresh(), [no("{\"errors\":[\"Request blocked: parameter 'top_p' is not allowed\"],\"id\":\"008f835d3bfd658f4019b86bc00b8064\"}", 403)], think);
  ok(/refused the request: parameter 'top_p' is not allowed$/.test(said(x)) && !gw.internals.LOGIN_FAILURE_PROSE.test(x.res.text), "nothing but that part reaches the CLI: an id with 401 in it reads as a failed login: " + said(x));
  x = await run(fresh(), [no("parameter 'authentication' is not allowed", 403)], think);
  ok(!gw.internals.LOGIN_FAILURE_PROSE.test(x.res.text) && /a parameter is not allowed/.test(said(x)), "nor a parameter whose name would");
  for (const text of ["unknown field `top_k`", "Argument not supported: top_p"]) {
    x = await run(fresh(), [no(text, 403)], think);
    ok(x.status === 400 && /refused the request: /.test(said(x)) && !/key/.test(said(x)), "in other words too: " + said(x));
  }
  for (const text of ["Access to this model requires the argument org to be approved by your administrator jane@corp.example", "You do not have permission: missing field billing"]) {
    x = await run(fresh(), [no(text, 403)], think);
    ok(x.sent.length === 1 && /the key stored for provider "tr" was rejected/.test(said(x)) && !/jane|billing/.test(said(x)), "access refused in words that name one is about the key: " + text.slice(0, 40));
  }
  x = await run(fresh(), [no("Unsupported parameter: 'top_p' for jane@corp.example, ask your administrator", 403)], think);
  ok(/refused the request: parameter 'top_p' is not allowed$/.test(said(x)), "only the name of the parameter is passed on: " + said(x));
  x = await run(fresh(), [no("invalid \"parameter\"", 403)], think);
  ok(/a parameter is not allowed/.test(said(x)) || /was rejected/.test(said(x)), "no name to tell");
  x = await run(fresh(), [no("parameter 'api_key' is not allowed", 403)], think);
  ok(x.sent.length === 1 && /the key stored for provider "tr" was rejected/.test(said(x)), "a parameter that is the key: the key");
  x = await run(fresh(), [no("forbidden: thinking", 403)], think);
  ok(x.sent.length === 1 && /the key stored for provider "tr" was rejected/.test(said(x)), "any other 403 is still about the key, and not retried");

  // --- tool schemas ---
  const tool = (input_schema, name) => ({ name: name || "probe", description: "d", input_schema });
  const props = (properties, more) => tool(Object.assign({ type: "object", properties }, more));
  const schema = (b) => b.tools[0].input_schema;
  x = await run(GLM, [], { tools: [props({ list: { type: "array" }, set: { enum: ["a", "b"] }, n: { enum: [1, 2] }, mixed: { enum: ["a", 1] }, none: { enum: ["a", null] }, typed: { type: "string", enum: ["a"] },
    deep: { type: "array", items: { anyOf: [{ type: "array" }, { enum: [true] }] } }, items: { type: "string" }, type: { type: "string" }, maxItems: { type: "integer" }, d: { type: "object", default: { type: "array" } } })] });
  ok(S(schema(x.sent[0]).properties) === S({ list: { type: "array", items: {} }, set: { enum: ["a", "b"], type: "string" }, n: { enum: [1, 2], type: "integer" }, mixed: { enum: ["a", 1] }, none: { enum: ["a", null] }, typed: { type: "string", enum: ["a"] },
    deep: { type: "array", items: { anyOf: [{ type: "array", items: {} }, { enum: [true], type: "boolean" }] } }, items: { type: "string" }, type: { type: "string" }, maxItems: { type: "integer" }, d: { type: "object", default: { type: "array" } } }),
     "always: items for an array, a type for an enum of one type; properties of those names and default data untouched: " + S(schema(x.sent[0]).properties));
  const hard = { tools: [props({ value: { type: ["string", "null"], description: "v", maxLength: 5 }, either: { type: ["string", "integer"], enum: ["a", 1] }, sizes: { type: "integer", enum: [1, 2] }, flag: { type: "boolean", enum: [true] },
    todos: { type: "array", maxItems: 50, minItems: 1, items: { type: "string" } }, maxItems: { type: "integer" }, one: { type: ["string", "null"], enum: ["a", "b"] }, any: { type: ["object", "null"], anyOf: [{ required: ["a"] }] } })] };
  // Level 1 is about structure and sizes, level 2 is what is left when that is refused too.
  const eased = { value: { description: "v", anyOf: [{ type: "string", maxLength: 5 }, { type: "null" }] }, either: { anyOf: [{ type: "string", enum: ["a"] }, { type: "integer", enum: [1] }] }, sizes: { type: "integer", enum: [1, 2] }, flag: { type: "boolean", enum: [true] },
    todos: { type: "array", items: { type: "string" } }, maxItems: { type: "integer" }, one: { type: "string", enum: ["a", "b"] }, any: { anyOf: [{ type: "object", required: ["a"] }, { type: "null", required: ["a"] }] } };
  const lossy = Object.assign({}, eased, { value: { description: "v", anyOf: [{ type: "string" }, { type: "null" }] }, either: { anyOf: [{ type: "string", enum: ["a"] }, { type: "integer", enum: ["1"] }] }, sizes: { type: "integer", enum: ["1", "2"] }, flag: { type: "boolean" } });
  const holds = (f) => (b) => { let hit = false; const walk = (v) => { if (v && typeof v === "object") { if (f(v)) hit = true; Object.values(v).forEach(walk); } }; (b.tools || []).forEach((t) => walk(t.input_schema)); return hit; };
  const typeList = holds((o) => Array.isArray(o.type)), numberEnum = holds((o) => Array.isArray(o.enum) && o.enum.some((v) => typeof v !== "string")), longList = holds((o) => o.maxItems >= 50);
  const GOOGLE = ["Invalid JSON payload received. Unknown name \"type\" at 'tools[0].function_declarations[0].parameters.properties[0].value': Proto field is not repeating, cannot start list.",
    "Unable to submit request because `probe` functionDeclaration `parameters.a` schema didn't specify the schema type field. Learn more: https://cloud.google.com/vertex-ai/generative-ai/docs/multimodal/function-calling",
    "Invalid value at 'tools[0].function_declarations[0].parameters.properties[0].value.enum[0]' (TYPE_STRING), ", "* GenerateContentRequest.tools[0].function_declarations[0].parameters.properties[a].items: missing field."];
  const VAGUE = "Request contains an invalid argument.";
  for (const text of [GOOGLE[0], GOOGLE[1], GOOGLE[3], VAGUE, "tools.0: input_schema uses a type array, which is not supported"])
    await thrice(text.slice(0, 50) + "...", fresh(), [(b) => typeList(b) && text], hard, "tool schemas for M: strict, level 1", (b) => S(schema(b).properties) === S(eased));
  x = await thrice("a cause that level 1 leaves", fresh(), [(b) => numberEnum(b) && GOOGLE[2]], hard, "tool schemas for M: strict, level 2", (b) => S(schema(b).properties) === S(lossy));
  ok(x.sent.length === 3 && S(schema(x.sent[1]).properties) === S(eased), "level 1 goes first");
  await thrice("a type list, then an enum", fresh(), [(b) => typeList(b) && GOOGLE[0], (b) => numberEnum(b) && GOOGLE[2]], hard, "tool schemas for M: strict, level 2", (b) => S(schema(b).properties) === S(lossy));
  await thrice("Google's sentence without a cause, next to any tool", fresh(), [(b) => b.tool_choice.type === "any" && longList(b) && VAGUE], Object.assign({ tool_choice: { type: "any" } }, hard, think), "tool schemas for M: strict, level 1", (b) => S(schema(b).properties) === S(eased) && b.output_config.effort === "high");
  // The strictest form, keyword by keyword.
  const levels = (input) => [0, 1, 2].map((strictSchemas) => gw.internals.sanitize({ messages: [], tools: [tool(input)] }, { model: { id: "m" }, provider: { id: "p" } }, { strictSchemas }).tools[0].input_schema);
  const odd = { type: "object", additionalProperties: false, $schema: "s", properties: { s: { type: "string", minLength: 1, pattern: "^a", format: "uri", default: "x", description: "d" }, n: { type: "number", minimum: 0, maximum: 9 }, c: { const: "a" }, k: { const: 7 }, map: { type: "object", additionalProperties: { type: "integer" } },
    pair: { type: "array", prefixItems: [{ type: "string" }], minItems: 2, uniqueItems: true }, minimum: { type: "string", enum: ["pattern", "format"] }, un: { type: ["number", "null"], enum: [1, null], minimum: 0 } }, required: ["s"] };
  const [as, one, two] = levels(odd);
  ok(S(as) === S(odd), "level 0: as it came");
  ok(S(one) === S({ type: "object", additionalProperties: false, $schema: "s", properties: Object.assign({}, odd.properties, { pair: { type: "array", prefixItems: [{ type: "string" }], items: {} }, un: { anyOf: [{ type: "number", minimum: 0, enum: [1] }, { type: "null" }] } }), required: ["s"] }), "level 1: only the sizes of collections are gone: " + S(one));
  ok(S(two) === S({ type: "object", properties: { s: { type: "string", description: "d" }, n: { type: "number" }, c: { enum: ["a"], type: "string" }, k: { enum: ["7"], type: "integer" }, map: { type: "object" },
    pair: { type: "array", items: {} }, minimum: { type: "string", enum: ["pattern", "format"] }, un: { anyOf: [{ type: "number", enum: ["1"] }, { type: "null" }] } }, required: ["s"] }), "level 2: nor anything a validator may not know: " + S(two));
  ok(S(levels({ type: ["object", "null"], properties: { a: {} }, required: ["a"] })[1]) === S({ type: "object", properties: { a: {} }, required: ["a"] }), "a type list at the top is the object it holds");
  // Nothing that is dropped may leave a schema that accepts nothing, or less.
  const P = (v) => ({ type: "object", properties: { v } }), v1 = (input, strictSchemas) => gw.internals.sanitize({ messages: [], tools: [tool(input)] }, { model: { id: "m" }, provider: { id: "p" } }, { strictSchemas }).tools[0].input_schema;
  const formats = { oneOf: [{ type: "string", format: "uuid" }, { type: "string", format: "email" }] }, ranges = { oneOf: [{ type: "integer", maximum: 0 }, { type: "integer", minimum: 10 }] }, dash = { type: "string", not: { pattern: "^-" } };
  const when = { type: "object", properties: { a: { type: "string" }, b: { type: "string" } }, if: { properties: { a: { minLength: 50 } } }, then: { required: ["b"] } };
  for (const input of [P(formats), P(ranges), P(dash), when]) ok(S(v1(input, "1")) === S(input), "level 1 leaves it as it is: " + S(input).slice(0, 90));
  ok(S(v1(P(formats), "2").properties.v) === S({ anyOf: [{ type: "string" }, { type: "string" }] }) && S(v1(P(ranges), "2").properties.v) === S({ anyOf: [{ type: "integer" }, { type: "integer" }] }), "level 2: branches that became alike are alternatives");
  ok(S(v1(P(dash), "2").properties.v) === S({ type: "string" }) && S(v1(when, "2")) === S({ type: "object", properties: when.properties }), "a condition or its opposite goes as a whole");
  ok(S(v1(P({ oneOf: [{ type: "array", maxItems: 0, items: {} }, { type: "array", minItems: 1, items: {} }] }), "1").properties.v) === S({ anyOf: [{ type: "array", items: {} }, { type: "array", items: {} }] }) &&
     S(v1(P({ type: "array", items: {}, not: { maxItems: 3 } }), "1").properties.v) === S({ type: "array", items: {} }) && S(v1(P({ type: "string", not: { not: { type: "array", items: {}, minItems: 2 } } }), "1").properties.v) === S({ type: "string" }) &&
     S(v1(P({ type: "array", items: {}, contains: { type: "array", items: {}, minItems: 1 }, maxContains: 1 }), "1").properties.v) === S({ type: "array", items: {} }), "the same at level 1 where a size went inside one");
  ok(S(v1(P({ anyOf: [{ type: "string" }], oneOf: formats.oneOf }), "2").properties.v) === S({ anyOf: [{ type: "string" }], allOf: [{ anyOf: [{ type: "string" }, { type: "string" }] }] }), "next to an anyOf both must still hold");
  // What the original allowed must stay allowed when a keyword goes that its
  // neighbour counts on, or a referenced definition loses something. The sample
  // named with each is valid under the original, and was refused after a rewrite
  // that left the neighbour alone.
  const str = { type: "string" }, int = { type: "integer" }, A3 = { type: "array", items: {}, minItems: 3 }, A2 = { type: "array", items: {}, minItems: 2 }, A1 = { type: "array", items: {}, maxItems: 1 }, open = { type: "array", items: {} };
  for (const [sample, input, how, want] of [
    ["[\"a\", 1]", { type: "array", prefixItems: [str, int], items: false }, "2", open],
    ["[\"a\", 1], prefixItems named", { type: "array", prefixItems: [str], items: int }, "1 prefixItems", open],
    ["[\"a\"], the rest unevaluated", { type: "array", prefixItems: [str], unevaluatedItems: false }, "1 prefixItems", open],
    ["{\"x-a\": \"1\"}", { type: "object", patternProperties: { "^x-": str }, additionalProperties: false }, "1 patternProperties", { type: "object" }],
    ["{\"x-a\": \"1\"}, unevaluated", { type: "object", patternProperties: { "^x-": str }, unevaluatedProperties: false }, "1 patternProperties", { type: "object" }],
    ["{\"a\": \"x\"}", { type: "object", if: { required: ["a"] }, then: { properties: { a: str } }, unevaluatedProperties: false }, "1 if", { type: "object" }],
    ["[1], contains", { type: "array", items: {}, contains: int, unevaluatedItems: false }, "1 contains", open]])
    ok(S(v1(P(input), how).properties.v) === S(want), "still valid, level " + how + ": " + sample + ": " + S(v1(P(input), how).properties.v));
  const refTo = (name) => ({ $ref: "#/$defs/" + name }), withDefs = (v, $defs) => Object.assign(P(v), { $defs });
  for (const [sample, input, want] of [
    ["[1] next to not", withDefs({ not: refTo("A") }, { A: A3 }), {}],
    ["[1] in one of two", withDefs({ oneOf: [refTo("A"), refTo("B")] }, { A: A1, B: A2 }), { anyOf: [refTo("A"), refTo("B")] }],
    ["[1] under a condition", withDefs({ if: refTo("A"), then: str }, { A: A3 }), {}],
    ["[[1], [2, 3]] with one inside", withDefs({ type: "array", items: {}, contains: { anyOf: [refTo("A")] }, maxContains: 1 }, { A: A2 }), open]])
    ok(S(v1(input, "1").properties.v) === S(want) && Object.values(v1(input, "1").$defs).every((d) => S(d) === S(open)), "a reference counts as changed: " + sample + ": " + S(v1(input, "1").properties.v));
  const intact = { type: "array", prefixItems: [str], items: int, contains: int }, closed = { type: "object", patternProperties: { "^x-": str }, additionalProperties: false, unevaluatedProperties: false };
  ok(S(v1(P(intact), "1").properties.v) === S(intact) && S(v1(P(closed), "1").properties.v) === S(closed) && S(v1(Object.assign(P(refTo("A")), { $defs: { A: str } }), "1").properties.v) === S(refTo("A")), "nothing dropped, nothing touched");
  // A keyword the refusal names goes at level 1.
  const hinted = { tools: [props({ u: { type: "string", format: "uri", pattern: "^h", maxLength: 9 }, l: { type: "array", items: {}, uniqueItems: true }, x: { oneOf: formats.oneOf }, d: { type: "string", default: "a" } })] };
  for (const [text, has, learned, left] of [["The `uniqueItems` JSON Schema keyword is not supported.", /uniqueItems/, "", { u: hinted.tools[0].input_schema.properties.u, l: { type: "array", items: {} }, x: { oneOf: formats.oneOf }, d: { type: "string", default: "a" } }],
    ["schema: format 'uri' is not supported", /format/, " without format", { u: { type: "string", pattern: "^h", maxLength: 9 }, l: { type: "array", items: {} }, x: { anyOf: [{ type: "string" }, { type: "string" }] }, d: { type: "string", default: "a" } }],
    ["schema keyword oneOf is not supported", /oneOf/, " without oneOf", { u: hinted.tools[0].input_schema.properties.u, l: { type: "array", items: {} }, x: { anyOf: formats.oneOf }, d: { type: "string", default: "a" } }],
    ["schema keyword 'default' is not supported by default", /"default"/, " without default", { u: hinted.tools[0].input_schema.properties.u, l: { type: "array", items: {} }, x: { oneOf: formats.oneOf }, d: { type: "string" } }]]) {
    x = await thrice("named: " + text, fresh(), [(b) => has.test(S(b.tools)) && text], hinted, "tool schemas for M: strict, level 1" + learned, (b) => S(schema(b).properties) === S(left));
    ok(x.sent.length === 2, "in one step");
  }
  x = await play(fresh(), [(b) => /"default"/.test(S(b.tools)) && "schema is not supported, by default"], hinted);
  ok(/"default"/.test(S(x.sent[1].tools)) && x.sent.length === 3 && x.status === 200, "an English word names no keyword: level 2 then");
  const hintedUnion = { tools: [tool({ type: "object", properties: { u: { type: "string", format: "uri", pattern: "^h", not: { const: "h" } } }, anyOf: [{ required: ["u"] }, {}] })] };
  x = await play(fresh(), [(b) => "anyOf" in schema(b) && "Invalid schema for function 'probe': schema must have type 'object' and not have 'oneOf'/'anyOf'/'allOf'/'enum'/'const'/'not' at the top level."], hintedUnion);
  ok(x.status === 200 && x.sent.length === 2 && S(schema(x.sent[1]).properties) === S(hintedUnion.tools[0].input_schema.properties), "a union refused at the top costs no hint further down");
  // Another cause under the same sentence: the schemas come back.
  const vagueFor = (raw) => reply(400, { error: { message: VAGUE, metadata: { raw } } }), kept0 = (b) => S(schema(b)) === S(schema(x.sent[0]));
  const told = { messages: [{ role: "user", content: "go" }, { role: "assistant", content: [{ type: "thinking", thinking: "t", signature: "s" }, { type: "text", text: "a" }] }, { role: "user", content: "b" }] };
  x = await play(fresh(), [(b) => b.output_config && vagueFor("reasoning_effort high")], Object.assign({}, hard, think));
  ok(x.status === 200 && x.sent.length === 2 && !("output_config" in x.sent[1]) && kept0(x.sent[1]), "the effort was the cause: the schemas stay");
  x = await play(fresh(), [(b) => /"type":"thinking"/.test(S(b.messages)) && vagueFor("thinking block")], Object.assign({}, hard, think, told));
  ok(x.status === 200 && x.sent.length === 2 && x.sent[1].messages[1].content.length === 1 && kept0(x.sent[1]), "the thinking blocks were");
  x = await play(fresh(), [(b) => typeList(b) && vagueFor("reasoning_effort, thinking")], Object.assign({}, hard, think, told));
  ok(x.status === 200 && x.sent.map(kept0).join() === "true,true,true,true,false" && x.sent[4].output_config.effort === "high" && x.sent[4].messages[1].content.length === 2, "neither: the schemas last, effort and blocks are back");
  x = await run(fresh(), [no(VAGUE), fine()], { tools: [props({ a: { type: "string" } })] });
  ok(x.sent.length === 1 && x.status === 400, "schemas the rewrite would not change are not sent again");
  const again = fresh();
  for (let i = 0; i < 2; i++) x = await play(again, [() => VAGUE], hard);
  ok(x.sent.length === 3 && x.status === 400 && x.learned === "" && S(schema((await run(again, [], hard)).sent[0]).properties.sizes) === S({ type: "integer", enum: [1, 2] }), "refused for good: nothing is remembered");
  const openai = "Invalid schema for function 'probe': schema must have type 'object' and not have 'oneOf'/'anyOf'/'allOf'/'enum'/'const'/'not' at the top level.";
  const union = { tools: [tool({ properties: { a: { type: ["string", "null"] } }, required: ["a"], anyOf: [{ properties: { b: { type: "string" }, a: { type: "integer" } }, required: ["b"] }], allOf: [{ properties: { c: { type: "string" } }, required: ["c"] }] })] };
  const topUnion = (b) => b.tools.some((t) => t.input_schema.type !== "object" || ["anyOf", "oneOf", "allOf", "$ref"].some((k) => k in t.input_schema));
  await thrice("a plain object at the top, the branches' properties kept", fresh(), [(b) => topUnion(b) && openai], union, "tool schemas for M: strict, level 1", (b) => S(schema(b).required) === S(["a", "c", "b"]) &&
    S(schema(b).properties.a) === S({ anyOf: [{ type: "string" }, { type: "null" }] }) && Object.keys(schema(b).properties).sort().join() === "a,b,c");

  // A discriminated union keeps every form of the property that tells its branches apart.
  const kinds = { tools: [tool({ type: "object", properties: { top: { type: "string" } }, required: ["top"], oneOf: [{ properties: { kind: { const: "a" }, x: { type: "string" }, top: { const: "t" } }, required: ["kind", "x"] },
    { properties: { kind: { const: "b" }, y: { type: "number" }, x: { type: "string" } }, required: ["kind"] }, { properties: { kind: { const: "a" } } }], allOf: [{ properties: { z: { minimum: 1 } }, required: ["z"] }, { properties: { z: { maximum: 9 } } }] })] };
  x = await run(fresh(), [no(openai), fine()], kinds);
  const flat = x.sent[1] ? schema(x.sent[1]) : {};
  ok(S(flat.properties.kind) === S({ anyOf: [{ const: "a" }, { const: "b" }] }) && S(flat.properties.x) === S({ type: "string" }) && S(flat.properties.top) === S({ type: "string" }) && S(flat.properties.z) === S({ allOf: [{ minimum: 1 }, { maximum: 9 }] }) &&
     S(flat.required) === S(["top", "z"]), "a union's branches: every form of a property, required only from the top and allOf: " + S(flat));
  // Branches that point to a definition of the schema are followed.
  const vague = () => gw.logs.filter((l) => /cannot be followed/.test(l)).map((l) => l.replace(/tr\/\S+/, "M")).join();
  const defs = { A: { type: "object", properties: { kind: { const: "a" }, q: { type: "string" } }, required: ["q"] }, "x/y~z": { allOf: [{ $ref: "#/$defs/A" }, { properties: { more: { type: "array" } } }] } };
  const pointer = tool({ type: "object", $defs: defs, definitions: { B: { properties: { kind: { const: "b" } } } }, anyOf: [{ $ref: "#/$defs/A" }, { $ref: "#/$defs/x~1y~0z" }, { $ref: "#/definitions/B", properties: { side: { type: "string" } } }] }, "far");
  x = await run(fresh(), [no(openai), fine()], { tools: [pointer] });
  let far = x.sent[1] ? schema(x.sent[1]) : {};
  ok(x.status === 200 && !("anyOf" in far) && S(far.properties) === S({ kind: { anyOf: [{ const: "a" }, { const: "b" }] }, q: { type: "string" }, more: { type: "array", items: {} }, side: { type: "string" } }) && !far.required && !!far.$defs.A && vague() === "",
     "references of a union are followed, the definitions stay: " + S(far.properties));
  x = await run(fresh(), [no(openai), fine()], { tools: [tool({ $ref: "#/$defs/A", $defs: defs })] });
  far = x.sent[1] ? schema(x.sent[1]) : {};
  ok(x.status === 200 && !("$ref" in far) && far.type === "object" && S(far.required) === S(["q"]) && Object.keys(far.properties).join() === "kind,q", "a schema that is one reference as a whole too");
  const circle = { A: { properties: { a: { type: "string" } }, anyOf: [{ $ref: "#/$defs/B" }] }, B: { properties: { b: { type: "string" } }, anyOf: [{ $ref: "#/$defs/A" }] } };
  const wide = {}; for (let i = 0; i < 40; i++) wide["D" + i] = { properties: { ["p" + i]: {} }, anyOf: i < 39 ? [{ $ref: "#/$defs/D" + (i + 1) }, { $ref: "#/$defs/D" + (i + 1) }] : [] };
  for (const [what, schemaOf, keys] of [["elsewhere", { type: "object", properties: { own: {} }, oneOf: [{ $ref: "https://example.com/s.json" }, { properties: { near: {} } }] }, "near,own"], ["nowhere", { type: "object", anyOf: [{ $ref: "#/$defs/none" }] }, ""],
    ["in a circle", { type: "object", $defs: circle, anyOf: [{ $ref: "#/$defs/A" }] }, "a,b"], ["to ever more branches", { type: "object", $defs: wide, anyOf: [{ $ref: "#/$defs/D0" }] }, null]]) {
    const m = fresh(), t0 = performance.now();
    x = await run(m, [no(openai), fine()], { tools: [tool(schemaOf, "far"), props({ a: {} })] });
    far = x.sent[1] ? schema(x.sent[1]) : {};
    ok(x.status === 200 && !("anyOf" in far) && !("oneOf" in far) && (keys === null || Object.keys(far.properties).join() === keys) && vague() === "1 tool schema(s) for M point to alternatives that cannot be followed or moved - sent without those, or with the union as it is" && performance.now() - t0 < 1000, "a reference " + what + ": sent without that alternative: " + Object.keys(far.properties || {}).slice(0, 5));
    await play(m, [(b) => topUnion(b) && openai], { tools: [tool(schemaOf, "far")] });
    x = await run(m, [], { tools: [tool(schemaOf, "far")] });
    ok(x.sent.length === 1 && !("anyOf" in schema(x.sent[0])) && vague() === "", "and at once the next time, logged once");
  }
  // A reference into a branch, which would lead nowhere once the branches moved up.
  const inward = { type: "object", anyOf: [{ properties: { a: { type: "string" } } }], properties: { b: { $ref: "#/anyOf/0/properties/a" } } }, inner = { type: "object", properties: { x: { type: ["object", "null"], properties: { y: { type: "string" } } }, z: { $ref: "#/properties/x/properties/y" } } };
  for (const m of [fresh()]) for (let i = 0; i < 2; i++) {
    x = await play(m, [(b) => topUnion(b) && openai], { tools: [tool(inward, "far"), union.tools[0]] });
    ok(x.status === 400 && S(schema(x.sent[1])) === S(inward) && x.sent[1].tools[1].input_schema.type === "object" && vague().includes("or moved") === (i === 0), "the union stays, the other tool is rewritten, logged once");
  }
  ok(S(v1(inner, "1")) === S(inner), "the same for a type list that would move it");
  // What each variant requires: in every one, it stays required; in some, the description says so.
  const flatten = (input_schema, description) => { const t = gw.internals.sanitize({ messages: [], tools: [{ name: "t", description: description === undefined ? "Sends." : description, input_schema }] }, { model: { id: "m" }, provider: { id: "p" } }, { strictSchemas: 1 }).tools[0]; return { said: t.description, required: t.input_schema.required || [] }; };
  const says = (name, schemaOf, want, required) => { const r = flatten(schemaOf); ok(r.said === "Sends." + want && r.required.join() === (required || ""), name + ": " + S(r)); };
  const email = { type: "object", properties: { kind: { const: "email", description: "SECRET text" }, address: { type: "string", description: "SECRET text" }, to: {} }, required: ["kind", "to", "address"] }, sms = { type: "object", properties: { kind: { enum: ["sms"] }, number: { type: "string" }, to: {} }, required: ["kind", "to", "number"] };
  const NOTE = ' Variants: kind "email" requires address; kind "sms" requires number.';
  says("a discriminated union", { type: "object", anyOf: [email, sms] }, NOTE, "kind,to");
  says("oneOf, next to fields of its own", { type: "object", properties: { id: {} }, required: ["id", "address"], oneOf: [email, sms] }, ' Variants: kind "sms" requires number.', "id,address,kind,to");
  says("its variants as references", { type: "object", $defs: { E: email, S: { allOf: [{ $ref: "#/$defs/N" }, { required: ["kind", "to"] }] }, N: { properties: sms.properties, required: ["number"] } }, anyOf: [{ $ref: "#/$defs/E" }, { $ref: "#/$defs/S" }] }, NOTE, "kind,to");
  says("a whole schema behind a reference", { $ref: "#/$defs/U", $defs: { U: { anyOf: [email, sms] } } }, NOTE, "kind,to");
  says("no property that tells them apart", { type: "object", anyOf: [{ required: ["a", "b"] }, { properties: { z: {} } }, { required: ["c"] }] }, " Variant 1 requires a, b; variant 3 requires c.");
  says("the same value twice tells nothing apart", { type: "object", anyOf: [email, { properties: { kind: { const: "email" } }, required: ["x"] }] }, " Variant 1 requires kind, to, address; variant 2 requires x.");
  says("a long value is no name for one", { type: "object", anyOf: [{ properties: { k: { const: "w".repeat(41) } }, required: ["a"] }, { properties: { k: { const: "b" } }, required: ["c"] }] }, " Variant 1 requires a; variant 2 requires c.");
  says("numbers as names", { type: "object", anyOf: [{ properties: { v: { const: 1 } }, required: ["v", "a"] }, { properties: { v: { const: 2 } } }] }, " Variants: v 1 requires a.");
  says("the same requirement in every variant", { type: "object", anyOf: [{ required: ["a"] }, { required: ["a"] }] }, "", "a");
  says("nothing required", { type: "object", anyOf: [{ properties: { a: {} } }, { properties: { b: {} } }] }, "");
  says("a variant that cannot be followed", { type: "object", anyOf: [{ required: ["a"] }, { $ref: "https://example.com/s" }] }, " Variant 1 requires a.");
  says("one followed only in part", { type: "object", anyOf: [{ $ref: "https://example.com/s", required: ["q", "a"] }, { required: ["q"] }] }, " Variant 1 requires a.", "q");
  says("one that leads nowhere next to two that are told apart", { type: "object", anyOf: [email, sms, { $ref: "https://example.com/s" }] }, ' Variants: kind "email" requires kind, to, address; kind "sms" requires kind, to, number.'.replaceAll("requires kind, ", "requires "));
  says("a union inside a variant is not one of the tool's", { type: "object", anyOf: [{ required: ["x"], anyOf: [{ required: ["a"] }, { required: ["a"] }] }, { required: ["y"] }] }, " Variant 1 requires x; variant 2 requires y.");
  const crowd = flatten({ type: "object", anyOf: Array.from({ length: 60 }, (_, i) => ({ properties: { kind: { const: "k" + i } }, required: ["kind", "field" + i] })) }).said.slice(6);
  ok(crowd.length <= 500 && crowd.length > 460 && /^ Variants: kind "k0" requires field0; .*; kind "k\d+" requires field\d+; \.\.\.$/.test(crowd), "500 characters at most, cut between two variants: " + crowd.length + " ..." + crowd.slice(-40));
  ok(flatten({ type: "object", anyOf: [{ required: ["f".repeat(600)] }, {}] }).said === "Sends.", "nothing when not even one fits");
  x = await run(fresh(), [no(openai), fine()], { tools: [tool({ type: "object", anyOf: [email, sms] }, "send"), { name: "plain", description: "  As it was. ", input_schema: { type: "object", properties: { a: {} }, required: ["a"] } }] });
  ok(x.sent[0].tools[0].description === "d" && x.sent[1].tools[0].description === "d" + NOTE && x.sent[1].tools[1].description === "  As it was. " && !S(x.sent[1].tools[0].description).includes("SECRET"), "only the rewritten tool's description grows, and only on the retry");
  const tuple = { type: "array", prefixItems: [{ type: "string" }] }, sealed = { type: "array", unevaluatedItems: false };
  x = await run(fresh(), [], { tools: [props({ tuple, sealed })] });
  ok(S(schema(x.sent[0]).properties) === S({ tuple, sealed }), "an array described another way gets no items");

  // However deep a schema is nested, rewriting it does not throw: rewritten down to 200 levels, or left as it came.
  const nested = (n, last) => { let v = last; for (let i = 0; i < n; i++) v = { type: "object", properties: { a: v } }; return v; };
  const reach = (v, n) => { for (let i = 0; i < n; i++) v = v.properties.a; return v; };
  const clean1 = (tools, strictSchemas) => { let failed = 0, lost = 0; const out = gw.internals.sanitize({ messages: [], tools }, { model: { id: "m" }, provider: { id: "p" } }, { strictSchemas, schemaFailed: () => failed++, schemaLost: () => lost++ }); return { failed, lost, schemas: out.tools.map((t) => t.input_schema) }; };
  const plain = props({ list: { type: "array" } }), LEAF = S({ type: "array", pattern: "\\0" }), DONE = S({ type: "array", pattern: "\\x00", items: {} });
  for (const strict of [undefined, 1, 2]) {
    const far = nested(1000, JSON.parse(LEAF));
    far.properties.list = { type: "array" };
    let r = clean1([tool(far), tool(nested(50, JSON.parse(LEAF))), plain], strict);
    ok(r.failed === 0 && S(reach(r.schemas[0], 1000)) === LEAF && S(r.schemas[0].properties.list) === S({ type: "array", items: {} }) && S(reach(r.schemas[1], 50)) === (strict === 2 ? S({ type: "array", items: {} }) : DONE), "1000 levels, " + (strict || "not strict") + ": rewritten above, as it came below");
    r = clean1([tool(nested(5000, JSON.parse(LEAF))), plain], strict);
    ok(S(reach(r.schemas[0], 5000)) === LEAF && S(r.schemas[1].properties.list) === S({ type: "array", items: {} }), "5000 levels: no exception, the tool next to it rewritten");
  }
  const branchy = { type: "object" }; { let v = branchy; for (let i = 0; i < 1000; i++) { v.anyOf = [{ properties: { ["b" + i]: {} } }]; v = v.anyOf[0]; } }
  const cutOff = clean1([tool(branchy)], 1);
  ok(cutOff.lost === 1 && !cutOff.schemas[0].anyOf && Object.keys(cutOff.schemas[0].properties).length === 200, "branches nested as deep are followed for 200 levels");
  // Through the forwarder, also with a block in the history that makes the serialiser take its slow way.
  const slowWay = [{ role: "user", content: "q" }, { role: "assistant", content: [{ type: "server_tool_use", id: "s1", name: "web_search", input: {}, cache_control: { type: "ephemeral" } }] }, { role: "user", content: "z" }];
  // How deep JSON.stringify can go depends on the runtime, so the test builds deep
  // bodies as text and accepts both outcomes at 5000 levels.
  const deepText = (n) => '{"type":"object","properties":{"a":'.repeat(n) + LEAF + "}}".repeat(n);
  const through = (messages, n) => run(fresh(), [no("max_tokens is too large: 4000. This model supports at most 1500 completion tokens, whereas you provided 4000."), fine()], { messages, tools: [tool(DEEP, "deep"), plain] }, undefined, deepText(n));
  const arrived = (x, messages, n) => x.status === 200 && x.sent.length === 2 && x.sent.every((b) => b.model && b.messages.length === messages.length && S(reach(schema(b), n)) === LEAF && S(b.tools[1].input_schema.properties.list) === S({ type: "array", items: {} }));
  const unrewritten = () => gw.logs.filter((l) => /could not be rewritten/.test(l));
  for (const [way, messages] of [["plain history", [{ role: "user", content: "go" }]], ["slow way history", slowWay]]) {
    x = await through(messages, 1000);
    ok(arrived(x, messages, 1000), "1000 levels, " + way + ": sent through the forwarder, retry included: " + x.status);
    ok(unrewritten().length === 0, "1000 levels, " + way + ": no line about a schema that could not be rewritten");
    x = await through(messages, 5000);
    const clean = x.status === 400 && x.res.headers["x-should-retry"] === "false" && /could not be sent/.test(said(x)) && x.sent.length === 0;
    ok(clean || arrived(x, messages, 5000), "5000 levels, " + way + ": " + (x.status === 200 ? "sent intact (200)" : "clean error (" + x.status + ")"));
    ok(unrewritten().length === 1 && /^1 tool schema\(s\) for tr\/n\d+ could not be rewritten and go out as they are$/.test(unrewritten()[0]), "5000 levels, " + way + ": one line in the log, without the schema");
    x = await run(fresh(), [fine()]);
    ok(x.status === 200 && x.sent.length === 1, "5000 levels, " + way + ": the next request goes through");
  }
  const broken = { type: "object", get properties() { throw new Error("no"); } };
  let failures = 0;
  const spared = gw.internals.sanitize({ messages: [], tools: [tool(broken), props({ list: { type: "array" } })] }, { model: { id: "m" }, provider: { id: "p" } }, { schemaFailed: () => failures++ });
  ok(failures === 1 && spared.tools[0].input_schema === broken && S(spared.tools[1].input_schema.properties.list) === S({ type: "array", items: {} }), "a schema whose rewrite fails goes out as it came, alone");

  // --- more tools than a provider takes ---
  const list = Array.from({ length: 14 }, (_, i) => tool({ type: "object" }, "mcp__srv__t" + i)).concat([tool({ type: "object" }, "Bash"), tool({ type: "object" }, "Read")]);
  const long = (n, got) => no("Invalid 'tools': array too long. Expected an array with maximum length " + n + ", but got an array with length " + got + " instead.", 400, { code: "array_above_max_length", param: "tools" });
  const names = (b) => b.tools.map((t) => t.name.replace("mcp__srv__", "")).join();
  const usedTool = (...called) => ({ tools: list, messages: [{ role: "user", content: "go" }, { role: "assistant", content: called.map((name, i) => ({ type: "tool_use", id: "u" + i, name, input: {} })) }, { role: "user", content: called.map((_, i) => result("u" + i)) }] });
  const many = fresh(), usedT9 = usedTool("mcp__srv__t9");
  x = await run(many, [long(8, 16), fine()], usedT9);
  ok(x.status === 200 && names(x.sent[1]) === "t0,t1,t2,t3,t4,t9,Bash,Read" && x.learned === "" && (await run(many, [long(8, 16), fine()], usedT9)).learned === "tool limit for M: 8", "used tools and the CLI's own stay, then MCP tools in their order: " + names(x.sent[1]));
  ok(gw.logs.some((l) => /-> retry with 8 tools \(8 left out, 8 of them from MCP servers\): Invalid 'tools'/.test(l)), "the log says how many went: " + gw.logs[1]);
  ok(names((await run(many, [], { tools: list, tool_choice: { type: "tool", name: "mcp__srv__t12" } })).sent[0]) === "t0,t1,t2,t3,t4,t12,Bash,Read", "remembered; a forced tool stays");
  ok(names((await run(many, [], { tools: list.slice(0, 3) })).sent[0]) === "t0,t1,t2", "a shorter list is not touched");
  const nine = Array.from({ length: 9 }, (_, i) => "mcp__srv__t" + (i + 4));
  x = await run(fresh(), [no("Too many tools: 16 provided, the maximum is 9"), fine()], usedTool(...nine));
  ok(names(x.sent[1]) === "t4,t5,t6,t7,t8,t9,t10,t11,t12", "less room than that: what the history used comes first");
  x = await run(fresh(), [long(12, 16), long(9, 12), fine()], usedT9);
  ok(x.sent.length === 2 && x.status === 400 && x.learned === "", "one cut per request");
  x = await run(fresh(), [long(9, 16), fine()], Object.assign(usedTool(...nine), { tool_choice: { type: "tool", name: "Read" } }));
  ok(names(x.sent[1]) === "t4,t5,t6,t7,t8,t9,t10,t11,Read", "the forced tool before those the history used");
  for (const n of [16, 7]) {
    x = await run(fresh(), [long(n, 16), fine()], usedT9);
    ok(x.sent.length === 1 && x.status === 400, n === 7 ? "a limit too small to be one" : "a limit the list does not exceed" + " is no reason to retry");
  }

  // --- a forced tool next to thinking (Kimi) ---
  const forced = Object.assign({ tools: list, tool_choice: { type: "tool", name: "Bash" } }, think), clash = no("tool_choice 'specified' is incompatible with thinking enabled");
  for (const [name, extra] of [["with thinking on", forced], ["without a word about thinking", { tools: list, tool_choice: { type: "tool", name: "Bash" } }]]) {
    const m = fresh();
    x = await thrice(name + ": the forced tool alone", m, [REPLAY.forced], extra, "only the forced tool next to tool_choice \"tool\" for M", (b) => b.tool_choice.type === "any" && !("name" in b.tool_choice) && names(b) === "Bash" && S(b.thinking) === S(extra.thinking));
    ok(x.sent.length === 2, "in one step");
    x = await thrice(name + ", refused as well: thinking is off, tools and choice as they were", fresh(), [REPLAY.forcedAny], extra, "thinking off next to tool_choice \"tool\" for M", (b) => b.thinking.type === "disabled" && !("output_config" in b) && b.tool_choice.name === "Bash" && b.tools.length === list.length);
    ok(x.sent.map((b) => b.tool_choice.type).join() === "tool,any,tool", "in this order");
    for (const [what, other] of [["without a forced tool", {}], ["with any tool", { tool_choice: { type: "any" } }], ["with auto", { tool_choice: { type: "auto" } }]]) {
      x = await run(m, [], Object.assign({ tools: list }, think, other));
      ok(x.sent.length === 1 && x.sent[0].thinking.type === "enabled" && x.sent[0].output_config.effort === "high", "a request " + what + " keeps its thinking");
    }
    ok((await run(fresh(), [], forced)).sent[0].thinking.type === "enabled", "another model too");
    cur = routes();
    ok((await run(m, [], forced)).sent[0].thinking.type === "enabled", "and a configuration change forgets it");
  }
  x = await run(KIMI, [], Object.assign({ tools: list }, think));
  ok(x.sent[0].thinking.type === "enabled", "the next one has its thinking");
  const anyTool = fresh();
  await thrice("any tool refused the same way", anyTool, [(b) => b.tool_choice.type === "any" && b.thinking?.type !== "disabled" && "tool_choice 'required' is incompatible with thinking enabled"], Object.assign({ tools: list, tool_choice: { type: "any" } }, think), "thinking off next to tool_choice \"any\" for M", (b) => b.thinking.type === "disabled");
  ok((await run(anyTool, [], forced)).sent[0].thinking.type === "enabled", "is a fact about that choice alone");
  const kimi = fresh();
  for (let i = 0; i < 2; i++) x = await play(kimi, [REPLAY.budget, REPLAY.forcedAny], forced);
  ok(x.status === 200 && x.sent.at(-1).thinking.type === "disabled" && x.learned === "thinking off next to tool_choice \"tool\" for M" && (await run(kimi, [], Object.assign({ tools: list }, think))).sent[0].thinking.type === "enabled",
    "a form of thinking tried on the way there is not remembered: it made no difference in the end");
  x = await play(fresh(), [REPLAY.forcedAny, REPLAY.mandatory], forced);
  ok(x.status === 400 && x.learned === "" && x.sent.every((b) => b.thinking), "neither taken: the provider's error, and the form of thinking never moves");
  x = await play(fresh(), [REPLAY.forced, REPLAY.budget], forced);
  ok(x.status === 200 && x.sent.at(-1).thinking.type === "adaptive" && x.sent.at(-1).tool_choice.type === "any", "a budget refused after it: adaptive thinking, not none");
  x = await play(fresh(), [REPLAY.forced, (b) => b.thinking?.type !== "disabled" && "thinking is not possible here"], forced);
  ok(x.status === 200 && x.sent.at(-1).thinking.type === "disabled" && x.sent.at(-1).tool_choice.type === "tool", "thinking refused in every form after it: off, " + x.sent.length + " calls");
  x = await play(fresh(), [REPLAY.forced, (b) => b.tool_choice.type === "any" && "tool_choice any is not known"], forced);
  ok(x.status === 200 && x.sent.map((b) => b.tool_choice.type).join() === "tool,any,tool", "the other choice refused by itself: off as well");
  x = await play(fresh(), [REPLAY.forced], Object.assign({}, forced, { tool_choice: { type: "tool", name: "gone" } }));
  ok(x.status === 200 && x.sent.length === 2 && x.sent[1].tools.length === list.length && x.sent[1].thinking.type === "disabled", "a forced tool that is not in the list cannot go alone");

  // --- a router's encrypted reasoning in the history ---
  // The provider's host name decides, so these go through a transport that leads
  // every host to the stub.
  const hosts = { "or": "https://openrouter.ai/api", sub: "https://eu.openrouter.example/v1", other: "https://api.other.example", trick: "https://notopenrouter.ai/openrouter" };
  const rgw = await mk({ providers: Object.keys(hosts).map((id) => ({ id, baseUrl: hosts[id], apiKey: "sk-test-1234567890", models: [{ id: "x", alias: "claude-" + id }] })).concat([{ id: "own", baseUrl: "https://openrouter.ai/native", apiKey: "sk-ant-api-1234567890", native: true, models: [{ id: "claude-opus-5-5", alias: "claude-own" }] }]) },
    { requestUpstream: (url, o) => http.request({ host: "127.0.0.1", port: o.hop === "provider" ? prov.port : anth.port, path: o.path || url.pathname, method: o.method, headers: o.headers, agent: false }) });
  const ask = async (id, rules, body) => { prov.reset(); rgw.logs.length = 0; prov.fallback = provider(rules); const res = await msg(rgw, Object.assign({ model: "claude-" + id, max_tokens: 4000 }, body)); return { status: res.status, sent: prov.calls.map((c) => c.json()), learned: rgw.logs.filter((l) => /kept until/.test(l)).join() }; };
  const sealedBlock = (data) => ({ type: "redacted_thinking", data, extra: [1, { z: null }] }), ROUTER = "openrouter.reasoning:eyJ0eXBlIjoi", reasoned = (...data) => ({ messages: [{ role: "user", content: "go" }, { role: "assistant", content: data.map(sealedBlock).concat([{ type: "text", text: "a" }]) }, { role: "user", content: "b" }] });
  const sealedIn = (b) => b.messages[1].content.filter((c) => c.type === "redacted_thinking");
  for (const id of Object.keys(hosts)) {
    x = await ask(id, [], reasoned(ROUTER, "my-router_2.reasoning:x", "EqoBCkgIARABGAIi", "x openrouter.reasoning:y", ".reasoning:z", "ai.other.reasoning:z", 7));
    ok(S(sealedIn(x.sent[0])) === S(id === "or" || id === "sub" ? [sealedBlock(ROUTER)] : []), hosts[id] + (id === "or" || id === "sub" ? " gets its own back, and nothing else" : " gets none"));
  }
  for (const [text, status] of [["Unexpected block redacted_thinking", 400], ["The encrypted content could not be verified.", 400], ["messages[1]: unknown variant", 422], ["Input tag 'redacted_thinking' found using 'type' does not match", 422]]) {
    for (let i = 0; i < 3; i++) x = await ask("or", [(b) => sealedIn(b).length && envelope(text, status)], Object.assign(reasoned(ROUTER), think));
    ok(x.status === 200 && x.sent.length === 2 && !sealedIn(x.sent[1]).length && x.sent[1].output_config.effort === "high" && x.learned === "", "refused by its router (" + status + "): sent without, never remembered: " + text);
  }
  for (const status of [400, 422, 500, 502]) {
    x = await ask("other", [(b) => sealedIn(b).length && envelope("unknown variant at line 1 column 500", status)], reasoned(ROUTER));
    ok(x.status === 200 && x.sent.length === 1, "another provider never sees it, so a " + status + " cannot end the session");
  }
  x = await ask("or", [() => envelope("messages[1]: unknown variant", 422)], reasoned("EqoBCkgIARABGAIi"));
  ok(x.sent.length === 1 && x.status === 422, "no such block, no such step");
  const markedBlock = Object.assign({ cache_control: { type: "ephemeral", scope: "global" } }, sealedBlock(ROUTER));
  x = await ask("or", [], { messages: [{ role: "user", content: "go" }, { role: "assistant", content: [markedBlock, { type: "text", text: "a" }] }, { role: "user", content: "b" }] });
  ok(S(sealedIn(x.sent[0])) === S([sealedBlock(ROUTER)]), "it goes back as it came, but for a cache marker");
  const both3 = reasoned(ROUTER, "EqoBCkgIARABGAIi");
  x = await ask("own", [], both3);
  ok(S(x.sent[0].messages) === S(both3.messages), "Anthropic's own API gets the history as it is");
  anth.reset();
  await call(rgw, { body: Object.assign({ model: "claude-opus-5", max_tokens: 10 }, both3) });
  ok(S(anth.calls[0].json().messages) === S(both3.messages), "and so does the forward hop");
  await rgw.stop();

  // --- Gemini and the thought signature ---
  const MISSING = "Function call is missing a thought_signature in functionCall parts. This is required for tools to work correctly, and missing thought_signature may lead to degraded model performance. Additional data, function call `default_api:Bash` , position 2. Please refer to https://aistudio.google.com/docs/thought-signatures for more details.";
  const INVALID = "Invalid thought signature.";
  const skip = (id) => hash(id).replace("toolu_", "call_") + "::gts::skip_thought_signature_validator", skipped = [LONG, skip(ODD), skip("call_ok-1_x")], kept = own;
  const unsigned = (text) => (b) => /"tool_use","id":"(?![^"]*(?:::gts::|__thought__))/.test(S(b.messages)) && text;
  for (const text of [INVALID, MISSING]) {
    for (let i = 0; i < 3; i++) x = await play(GEMINI, [unsigned(text)], Object.assign({}, foreign, think));
    ok(x.status === 200 && x.sent.length === 2 && ids(x.sent[0]) === kept.concat(kept).join(" ") && ids(x.sent[1]) === skipped.concat(skipped).join(" ") && x.sent[1].thinking.type === "enabled" && x.learned === "",
       "other models' tool ids are marked to skip the check, Gemini's own stay, never remembered: " + text.slice(0, 30));
    x = await play(GEMINI, [() => text], Object.assign({}, foreign, think));
    ok(x.sent.length === 2 && x.status === 400 && said(x) === text, "once, and no other retry follows");
    for (const [name, model, extra] of [["only its own ids in the history", GEMINI, turn([use(LONG)], [result(LONG)])], ["no tool call in the history", GEMINI, {}], ["not a Gemini model", GLM, foreign]]) {
      x = await run(model, [no(text), fine()], Object.assign({}, extra, think));
      ok(x.sent.length === 1 && x.status === 400 && said(x) === text, name + ": no retry");
    }
  }
  x = await play(GEMINI, [badId(REFUSED[0]), unsigned(INVALID)], turn([use(ODD)], [result(ODD)]));
  ok(x.status === 400 && x.sent.length === 3 && ids(x.sent[1]) === [hash(ODD), hash(ODD)].join(" ") && ids(x.sent[2]) === [skip(ODD), skip(ODD)].join(" "), "after clean ids too, made from the original id");
  cur = routes();
  // The signature may sit in a thinking block, in the ids, or in both.
  const signedTurn = Object.assign(turn([{ type: "thinking", thinking: "t", signature: "s" }, use(ODD)], [result(ODD)]), think), inBlocks = (b) => /"type":"thinking"/.test(S(b.messages)), BAD = "Corrupted thought signature.";
  x = await play(GEMINI, [(b) => inBlocks(b) && BAD], signedTurn);
  ok(x.status === 200 && x.sent.length === 2 && ids(x.sent[1]) === [ODD, ODD].join(" "), "in a block: the blocks go, the ids stay");
  x = await play(GEMINI, [unsigned(BAD)], signedTurn);
  ok(x.status === 200 && x.sent.length === 3 && inBlocks(x.sent[2]) && /skip_thought/.test(S(x.sent[2])), "in the ids: the blocks are back");
  x = await play(GEMINI, [(b) => (unsigned(BAD)(b) || inBlocks(b)) && BAD], signedTurn);
  ok(x.status === 200 && !inBlocks(x.sent.at(-1)) && /skip_thought/.test(S(x.sent.at(-1))) && x.learned === "", "in both: marked ids and no blocks, " + x.sent.length + " calls");

  // --- cache markers ---
  const mark = { type: "ephemeral" }, hour = { type: "ephemeral", ttl: "1h" };
  const cached = { system: [{ type: "text", text: "sys", cache_control: hour }], tools: [Object.assign({ cache_control: mark }, list[6])],
    messages: [{ role: "user", content: [{ type: "text", text: "go", cache_control: { type: "ephemeral", ttl: "5m", scope: "global" } }] }, { role: "assistant", content: [Object.assign({ cache_control: { type: "other" } }, use("a")), Object.assign({ cache_control: mark }, use("b"))] },
      { role: "user", content: [Object.assign({ cache_control: mark }, result("b")), Object.assign({ cache_control: { type: "ephemeral", ttl: "9d" } }, result("a")), { type: "text", text: "", cache_control: mark }] }] };
  const marks = (b) => S([b.system.map((c) => c.cache_control || 0), b.tools.map((c) => c.cache_control || 0), b.messages.map((c) => c.content.map((d) => d.cache_control || 0))]);
  for (const model of [HAIKU5, HAIKU4]) {
    x = await run(model, [], cached);
    ok(marks(x.sent[0]) === S([[hour], [mark], [[{ type: "ephemeral", ttl: "5m" }], [0, mark], [0, mark]]]), model + " keeps the CLI's valid cache markers: " + marks(x.sent[0]));
  }
  ok(!S((await run(GLM, [], cached)).sent[0]).includes("cache_control"), "any other model gets none");
  const marked = (text, status) => (b) => S(b).includes("cache_control") && no(text, status);
  for (const [text, status] of [["system.0.cache_control: Extra inputs are not permitted", 400], ["system.0.cache_control: Extra inputs are not permitted", 422], ["system.0.cache_control.ephemeral.ttl: Extra inputs are not permitted", 400], ["cache_control is not supported", 400], ["Unknown parameter: 'system[0].cache_control'.", 400]]) {
    cur = routes();
    await thrice("cache markers refused (" + status + "): sent without: " + text, HAIKU4, [marked(text, status)], cached, "no cache markers for M", (b) => !S(b).includes("cache_control"));
  }
  cur = routes();
  await play(HAIKU4, [marked("cache_control is not supported for prompts shorter than 1024 tokens")], cached);
  await play(HAIKU4, [], cached);
  x = await play(HAIKU4, [marked("A maximum of 4 blocks with cache_control may be provided. Found 5.")], cached);
  ok(x.status === 200 && x.learned === "" && S((await run(HAIKU4, [], cached)).sent[0]).includes("cache_control"), "a rule about one request is forgotten when the next one keeps its markers");
  for (const text of ["A maximum of 4 blocks with cache_control may be provided. Found 5.", "cache_control is not supported for prompts shorter than 1024 tokens"]) {
    for (let i = 0; i < 3; i++) x = await play(HAIKU4, [marked(text)], cached);
    ok(x.status === 200 && x.sent.length === 2 && x.learned === "" && S(x.sent[0]).includes("cache_control"), "a count or a length is about the request, however often: " + text.slice(0, 40));
  }
  x = await run(HAIKU5, [no("max_tokens: Extra inputs are not permitted", 422), fine()], cached);
  ok(x.sent.length === 1 && x.status === 422, "any other 422 is passed on");
  x = await run(HAIKU4, [no("thinking: Extra inputs are not permitted", 422), fine()], Object.assign({}, cached, think, told));
  ok(x.sent.length === 1 && x.status === 422, "one about thinking as well");
  cur = routes();
  // Blocks passed on whole carry no marker of the CLI's, and its request is never changed.
  const search = { messages: [{ role: "user", content: "q" }, { role: "assistant", content: [{ type: "server_tool_use", id: "s1", name: "web_search", input: {}, cache_control: { type: "ephemeral", scope: "global" } }, { type: "web_search_tool_result", tool_use_id: "s1", content: [], cache_control: hour }] }, { role: "user", content: "z" }] };
  const frozen = S(search), direct = (m, o) => S(gw.internals.sanitize(search, { model: { id: m }, provider: { id: "p" } }, o || {}).messages);
  ok(!direct("z-ai/glm").includes("cache_control"), "none for another model, the scope included");
  ok(direct("claude-opus-5").includes("\"cache_control\":{\"type\":\"ephemeral\"}") && direct("claude-opus-5").includes("\"ttl\":\"1h\"") && !direct("claude-opus-5").includes("scope") && !direct("claude-opus-5", { noMarkers: true }).includes("cache_control"), "rebuilt for a Claude model, gone on the retry without");
  ok(S(search) === frozen, "the CLI's own objects stay as they were");
  x = await run(HAIKU5, [], turn([use("a"), use("b")], [result("b"), Object.assign({ cache_control: mark }, result("a"))]));
  ok(S(x.sent[0].messages[2].content.map((c) => [c.tool_use_id, !!c.cache_control])) === S([["a", false], ["b", true]]), "sorted results keep the marker on the last one");
  x = await run(HAIKU5, [no("cache_control is not supported"), fine()]);
  ok(x.sent.length === 1 && x.status === 400, "no marker sent, no retry");

  x = await run(HAIKU5, [], { messages: [{ role: "user", content: "go" }, { role: "assistant", content: "ok" }, { role: "system", content: [{ type: "text", text: "note", cache_control: { type: "ephemeral", ttl: "1h", scope: "global" } }] }] });
  ok(S(x.sent[0].messages[2]) === S({ role: "user", content: [{ type: "text", text: "[system] note", cache_control: hour }] }), "a system message folded into user text keeps its marker, without the scope: " + S(x.sent[0].messages[2]));

  // --- the provider's own sentence decides ---
  x = await run(fresh(), [no("something else", 400, { metadata: { raw: "supports at most 1100 completion tokens; Unknown parameter: 'thinking'." } }), fine()], think);
  ok(!x.sent.some((b) => b.max_tokens === 1100 || !b.thinking), "the upstream text repeated in the body is not taken for it");
  x = await run(fresh(), [no("Provider returned error", 400, { metadata: { raw: "{\"message\":\"This model supports at most 1500 completion tokens\"}" } }), fine()]);
  ok(x.status === 200 && x.sent[1].max_tokens === 1500, "unless the sentence only points to it");
  for (const [where, body] of [["inside the error", { error: { message: "Provider returned error", metadata: { raw: "RAW" } } }], ["next to it", { type: "error", error: { type: "invalid_request_error", message: "Provider returned error" }, metadata: { raw: "RAW" } }]]) {
    for (const [form, raw] of [["as text", "supports at most 1500 completion tokens"], ["as JSON", S({ error: { message: "supports at most 1500 completion tokens" } })], ["as an array", S([{ error: { message: "supports at most 1500 completion tokens" } }])]]) {
      x = await run(fresh(), [reply(400, S(body).replace("\"RAW\"", () => S(raw))), fine()]);
      ok(x.status === 200 && x.sent[1].max_tokens === 1500 && gw.logs.some((l) => /retry with max_tokens 1500: supports at most/.test(l)), "metadata " + where + ", " + form);
    }
    x = await run(fresh(), [reply(400, S(body).replace("\"RAW\"", () => S("y".repeat(17000) + " supports at most 1500 completion tokens"))), fine()]);
    ok(x.sent.length === 1, "and only 16 KB of it");
  }
  x = await run(fresh(), [reply(400, "supports at most 1500 completion tokens"), fine()]);
  ok(x.status === 200 && x.sent[1].max_tokens === 1500, "or the body is not JSON");

  x = await run(GLM, [reply(400, { message: "unsupported content block type \"image\"" }), fine()], { messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/png", data: "AA" } }] }] });
  ok(x.sent.length === 2 && /image omitted/.test(S(x.sent[1])), "or the body is another envelope, its quotes escaped");

  const kept1 = (b) => S(schema(b).properties.todos).includes("maxItems");
  x = await run(fresh(), [no("Provider returned error", 400, { metadata: { raw: S([{ error: { code: 400, message: "Request contains an invalid argument.", status: "INVALID_ARGUMENT" } }]) } }), fine()], hard);
  ok(x.status === 200 && x.sent.length === 2 && kept1(x.sent[0]) && !kept1(x.sent[1]), "Google's array, inside the upstream's text");
  x = await run(fresh(), [reply(400, "[{\"error\":{\"code\":400,\"message\":\"Request contains an invalid argument.\"}}]"), fine()], hard);
  ok(x.status === 200 && x.sent.length === 2 && !kept1(x.sent[1]), "or as the body itself");
  x = await run(fresh(), [no("y".repeat(17000) + " supports at most 1500 completion tokens"), fine()]);
  ok(x.sent.length === 1 && x.status === 400, "only the first 16 KB of it are read");
  // A huge error body costs the main process nothing to speak of.
  for (const [name, unit] of [["a forced tool", "tool_choice "], ["a context limit", "maximum context length is 1 tokens ("], ["a parameter", "parameter 'x"], ["a marker", "cache_control ttl "], ["numbers", "max_tokens 1,500 "], ["tools", "tools max 9 "], ["ids", "tool_call - "], ["one word", "a1b2c3d4"], ["blanks", "invalid argument" + " ".repeat(900)], ["a field", "field "], ["everything", "thinking effort schema image tool_use id signature "]]) {
    for (const wrap of [(t) => S({ error: { message: t } }), (t) => t]) {
      const t0 = performance.now();
      x = await run(fresh(), [reply(400, wrap(unit.repeat(Math.floor(3.5e6 / unit.length))))], Object.assign({ tool_choice: { type: "tool", name: "probe" } }, hard, think));
      ok(performance.now() - t0 < 1500 && x.sent.length >= 1, "3.5 MB of " + name + ": " + Math.round(performance.now() - t0) + " ms");
    }
  }

  // Claude with another model's tool id and thinking: the id is learned next to
  // the blocks, which cost their call every time.
  const moved = Object.assign({}, turn([{ type: "thinking", thinking: "t", signature: "s" }, use(ODD)], [result(ODD)]), { thinking: { type: "adaptive" } }), counts = [];
  cur = routes();
  for (let i = 0; i < 6; i++) { x = await play(HAIKU5, [badId(REFUSED[0]), (b) => /"type":"thinking"/.test(S(b.messages)) && "messages.1.content.0: Invalid `signature` in `thinking` block"], moved); counts.push(x.sent.length + (x.learned ? "!" : "")); }
  ok(x.status === 200 && counts.join("/") === "3/3!/2/2/2/2", "a session moved to Claude: " + counts.join("/") + " calls");
  cur = routes();

  // --- several at once ---
  x = await run(HAIKU5, [no(REFUSED[0]), fine()], Object.assign({}, cached, { messages: [{ role: "user", content: "go" }, { role: "assistant", content: [use(LONG), use("b")] }, { role: "user", content: [result("b"), Object.assign({ cache_control: mark }, result(LONG))] }] }));
  ok(S(x.sent[1].messages[2].content.map((c) => [c.tool_use_id, !!c.cache_control])) === S([[hash(LONG), false], ["b", true]]), "ids, order and cache markers together on a Claude model");
  // Every topic in one request, on a Claude model by name behind a Gemini-like prefix.
  const all = { system: cached.system, tools: hard.tools.concat(list), tool_choice: { type: "tool", name: "probe" }, messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/png", data: "AA" } }] },
    { role: "assistant", content: [{ type: "thinking", thinking: "t", signature: "s" }, use(ODD)] }, { role: "user", content: [result(ODD)] }] };
  const picky = [REPLAY.cap(1500), REPLAY.images, REPLAY.tools(9), (b) => typeList(b) && GOOGLE[0], (b) => numberEnum(b) && GOOGLE[2], marked("cache_control: Extra inputs are not permitted"), badId(REFUSED[0]), (b) => inBlocks(b) && "invalid signature", REPLAY.budget, REPLAY.forcedAny];
  x = await play("claude-every", picky, Object.assign({}, all, think));
  const end = x.sent.at(-1), known = [];
  ok(x.status === 200 && end.max_tokens === 1500 && end.tools.length === 9 && end.thinking.type === "disabled" && ids(end) === [hash(ODD), hash(ODD)].join(" "), "ten causes in one request: " + x.sent.length + " calls");
  for (let i = 0; i < 2; i++) { x = await play("claude-every", picky, Object.assign({}, all, think)); if (x.learned) known.push(x.learned); }
  ok(known.join("; ") === "thinking off next to tool_choice \"tool\" for M; output limit for M: 1500; tool limit for M: 9; clean tool ids for M; tool schemas for M: strict, level 2; no cache markers for M", "what of it is about the model is remembered: " + known.join("; "));
  ok(x.status === 200 && x.sent.length === 3 && S(x.sent[2]) === S(end), "then a request needs only what the history and its image cost");
  x = await run(fresh(), [long(9, 16), no("max_tokens is too large: 4000. This model supports at most 1500 completion tokens, whereas you provided 4000."), fine()], usedT9);
  ok(x.status === 200 && x.sent[2].tools.length === 9 && x.sent[2].max_tokens === 1500 && x.learned === "", "fewer tools and the output limit in one request");
  // A configuration change forgets these too; Anthropic's own API never takes them.
  cur = routes();
  ok(names((await run(many, [], usedT9)).sent[0]).split(",").length === 16 && S((await run(HAIKU4, [], cached)).sent[0]).includes("cache_control"), "a configuration change starts afresh");
  for (const text of [GOOGLE[0], openai, "Invalid 'tools': array too long. Expected an array with maximum length 4", "cache_control is not supported"]) {
    x = await run("claude-own", [no(text), fine()], Object.assign({}, hard, { tool_choice: { type: "auto" } }));
    ok(x.sent.length === 1 && x.status === 400, "Anthropic's own API: no retry for " + text.slice(0, 30));
  }
  x = await run("claude-own", [blocked("thinking"), fine()], think);
  ok(x.sent.length === 1 && /was rejected by that provider/.test(said(x)), "and a 403 there is the key");
  await gw.stop();
}

// --- web_search keeps its options; headers; redirects ----------------------------------
{
  const cfg = clone(CONFIG);
  cfg.providers[0].headers = { "x-ok": "1", "bad header": "x" };
  const gw = await mk(cfg);
  prov.reset();
  prov.queue.push((req, res) => { res.writeHead(307, { location: prov.url + "/anthropic/v2/messages" }); res.end(); }, reply(200, {}));
  const res = await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100, messages: [{ role: "user", content: "s" }],
    tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 3, allowed_domains: ["example.com"], cache_control: { type: "ephemeral" } }] });
  const t = provBody(0).tools[0];
  ok(t.max_uses === 3 && JSON.stringify(t.allowed_domains) === '["example.com"]' && !("cache_control" in t),
     "the web_search tool keeps max_uses and the domain filters, not cache_control");
  ok(prov.calls[0].headers["x-ok"] === "1" && !Object.keys(prov.calls[0].headers).includes("bad header"), "a malformed provider header is skipped, the request still goes");
  ok(prov.calls.length === 2 && prov.calls[1].url === "/anthropic/v2/messages" && prov.calls[1].method === "POST" &&
     prov.calls[1].headers["x-api-key"] === "sk-test-1234567890" && prov.calls[1].body.length === prov.calls[0].body.length && res.status === 200,
     "a redirect on the provider's origin is followed with the key, method and body");
  prov.reset();
  prov.queue.push((req, res) => { res.writeHead(302, { location: anth.url + "/collect" }); res.end(); });
  anth.reset();
  const r2 = await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100, messages: [{ role: "user", content: "s" }] });
  ok(prov.calls.length === 1 && anth.calls.length === 0 && r2.status === 400 && /redirected to another host/.test(r2.json().error.message),
     "a redirect to another origin is not followed: the key stays home");
  await gw.stop();
}

// --- per-provider User-Agent; the billing line, dropped on request -------------------
{
  const BILLING = "x-anthropic-billing-header: cc_version=2.1.295.f0b; cc_entrypoint=claude-desktop; cch=31d55;";
  const sys = [{ type: "text", text: BILLING }, { type: "text", text: "You are a Claude agent." }];
  const cfg = clone(CONFIG);
  cfg.providers[0].userAgent = "MyAgent/1.0";
  cfg.providers[0].headers = { "User-Agent": "from-headers/0", "x-extra": "1" };
  cfg.providers[0].stripBillingHeader = true;
  let gw = await mk(cfg);
  prov.reset();
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100, system: sys, messages: [{ role: "user", content: "x" }] });
  const hd = prov.calls[0].headers, out = provBody(0);
  ok(hd["user-agent"] === "MyAgent/1.0", "userAgent is the request's User-Agent, over one in headers: " + hd["user-agent"]);
  ok(hd["x-extra"] === "1", "the provider's other headers still go");
  ok(out.system.length === 1 && out.system[0].text === "You are a Claude agent.", "stripBillingHeader drops the billing line and keeps the rest of the system prompt");
  await gw.stop();
  gw = await mk(CONFIG);
  prov.reset();
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100, system: sys, messages: [{ role: "user", content: "x" }] },
    { headers: Object.assign({}, DEFAULT_HEADERS, { "user-agent": "claude-cli/2.1.341 (external, claude-desktop)" }) });
  ok(prov.calls[0].headers["user-agent"] === "node", "without userAgent the CLI's User-Agent does not leave; the runtime's default (node) goes: " + prov.calls[0].headers["user-agent"]);
  ok(provBody(0).system[0].text === BILLING, "without stripBillingHeader the billing line is sent, as before");
  await gw.stop();
  const native = { providers: [{ id: "anthropic", baseUrl: prov.url, apiKey: "sk-ant-api-1234567890", native: true,
    userAgent: "MyAgent/1.0", stripBillingHeader: true, models: [{ id: "claude-opus-5-5", alias: "claude-anthropic-opus-5-5" }] }] };
  gw = await mk(native);
  prov.reset();
  await msg(gw, { model: "claude-anthropic-opus-5-5", max_tokens: 100, system: sys, messages: [{ role: "user", content: "x" }] },
    { headers: { "content-type": "application/json", "user-agent": "claude-cli/2.1.295 (external, claude-desktop)" } });
  ok(prov.calls[0].headers["user-agent"] === "MyAgent/1.0", "a native provider's userAgent replaces the CLI's");
  ok(/cc_entrypoint=cli;/.test(provBody(0).system[0].text), "a native request keeps its billing line: Anthropic uses it");
  await gw.stop();
}

// --- per-provider Session header -------------------------------------------------
{
  const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const H = (sid, extra) => ({ headers: Object.assign({ "content-type": "application/json", "anthropic-version": "2023-06-01" }, sid ? { "X-Claude-Code-Session-Id": sid } : {}, extra || {}) });
  let gw = await mk(CONFIG);
  prov.reset();
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100, messages: [{ role: "user", content: "hi" }] }, H("11111111-1111-4111-8111-111111111111"));
  ok(!("x-opencode-session" in prov.calls[0].headers) && !("x-claude-code-session-id" in prov.calls[0].headers), "without sessionHeader, no session header leaves");
  await gw.stop();

  const cfg = clone(CONFIG);
  cfg.providers[0].sessionHeader = "x-opencode-session";
  cfg.providers[0].userAgent = "claude-desktop-extra/1.0";
  gw = await mk(cfg);
  prov.reset();
  prov.queue.push(reply(400, { error: { message: "bad effort" } }));
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 4000, thinking: { type: "enabled", budget_tokens: 2000 }, output_config: { effort: "high" }, messages: [{ role: "user", content: "turn1" }] },
    H("22222222-2222-4222-8222-222222222222"));
  ok(prov.calls.length === 2 && prov.calls[0].headers["x-opencode-session"] === "22222222-2222-4222-8222-222222222222" &&
     prov.calls[1].headers["x-opencode-session"] === "22222222-2222-4222-8222-222222222222" &&
     prov.calls[0].headers["user-agent"] === "claude-desktop-extra/1.0",
     "X-Claude-Code-Session-Id is sent as x-opencode-session across 400 retry alongside userAgent");
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100, messages: [{ role: "user", content: "cleared" }] }, H("33333333-3333-4333-8333-333333333333"));
  ok(prov.calls[2].headers["x-opencode-session"] === "33333333-3333-4333-8333-333333333333", "a changed X-Claude-Code-Session-Id updates the header immediately");
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100, metadata: { user_id: JSON.stringify({ device_id: "d", session_id: "ses-json-123" }) },
    messages: [{ role: "user", content: "json-meta" }] }, H(null));
  ok(prov.calls[3].headers["x-opencode-session"] === "ses-json-123", "falls back to metadata.user_id JSON session_id when header is absent");
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100, metadata: { user_id: "user_abc_account_def_session_550e8400-e29b-41d4-a716-446655440000" },
    messages: [{ role: "user", content: "legacy-meta" }] }, H(null));
  ok(prov.calls[4].headers["x-opencode-session"] === "550e8400-e29b-41d4-a716-446655440000", "falls back to legacy metadata.user_id _session_<id> suffix");
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100, messages: [{ role: "user", content: "uuid1" }] }, H(null));
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100, messages: [{ role: "user", content: "uuid2" }] }, H(null));
  const u1 = prov.calls[5].headers["x-opencode-session"], u2 = prov.calls[6].headers["x-opencode-session"];
  ok(UUID_V4_RE.test(u1 || "") && u1 === u2, "without header or metadata, generates one stable per-gateway UUID v4: " + u1);
  await gw.stop();

  const native = { providers: [{ id: "anthropic", baseUrl: prov.url, apiKey: "sk-ant-api-1234567890", native: true,
    sessionHeader: "x-custom-session", models: [{ id: "claude-opus-5-5", alias: "claude-anthropic-opus-5-5" }] }] };
  gw = await mk(native);
  prov.reset();
  await msg(gw, { model: "claude-anthropic-opus-5-5", max_tokens: 100, messages: [{ role: "user", content: "x" }] }, H("44444444-4444-4444-8444-444444444444"));
  ok(prov.calls[0].headers["x-custom-session"] === "44444444-4444-4444-8444-444444444444", "nativeHeaders attaches sessionHeader as well");
  await gw.stop();

  const pinned = clone(CONFIG);
  pinned.providers[0].sessionHeader = "x-opencode-session";
  pinned.providers[0].userAgent = "claude-desktop-extra/1.0";
  pinned.providers[0].headers = { "X-Opencode-Session": "static-pin", "user-agent": "ignored" };
  gw = await mk(pinned);
  prov.reset();
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100, messages: [{ role: "user", content: "hi" }] }, H("55555555-5555-4555-8555-555555555555"));
  ok(prov.calls[0].headers["x-opencode-session"] === "static-pin" && prov.calls[0].headers["user-agent"] === "claude-desktop-extra/1.0",
     "explicit static p.headers overrides sessionHeader while userAgent still owns user-agent");
  await gw.stop();

  const evil = clone(CONFIG); evil.providers[0].sessionHeader = "x-api-key";
  gw = await mk(evil);
  prov.reset();
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100, messages: [{ role: "user", content: "hi" }] }, H("66666666-6666-4666-8666-666666666666"));
  ok(prov.calls[0].headers["x-api-key"] === "sk-test-1234567890", "reserved sessionHeader (x-api-key) is ignored and never overwrites x-api-key");
  await gw.stop();

  const protoCfg = clone(CONFIG); protoCfg.providers[0].sessionHeader = "__proto__";
  gw = await mk(protoCfg);
  prov.reset();
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100, messages: [{ role: "user", content: "hi" }] }, H("77777777-7777-4777-8777-777777777777"));
  ok(!("__proto__" in prov.calls[0].headers) || prov.calls[0].headers.__proto__ === Object.prototype, "reserved __proto__ sessionHeader is rejected");
  await gw.stop();

  const hdrCfg = clone(CONFIG); hdrCfg.providers[0].sessionHeader = "x-opencode-session";
  gw = await mk(hdrCfg);
  prov.reset();
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100, messages: [{ role: "user", content: "hi" }] },
    { headers: { "content-type": "application/json", "x-claude-code-session-id": "lower-case-id" } });
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100, messages: [{ role: "user", content: "hi" }] },
    { headers: { "content-type": "application/json", "X-CLAUDE-CODE-SESSION-ID": "upper-case-id" } });
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100, metadata: { user_id: "{not valid json" }, messages: [{ role: "user", content: "hi" }] },
    { headers: { "content-type": "application/json", "x-claude-code-session-id": "bad id with spaces" } });
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100, metadata: { user_id: JSON.stringify({ session_id: "x".repeat(201) }) },
    messages: [{ role: "user", content: "hi" }] }, H(null));
  prov.queue.push((req, res) => { res.writeHead(302, { location: "http://127.0.0.1:1/leak" }); res.end(); });
  const offRes = await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100, messages: [{ role: "user", content: "hi" }] }, H("88888888-8888-4888-8888-888888888888"));
  const fb1 = prov.calls[2].headers["x-opencode-session"], fb2 = prov.calls[3].headers["x-opencode-session"];
  ok(prov.calls[0].headers["x-opencode-session"] === "lower-case-id" && prov.calls[1].headers["x-opencode-session"] === "upper-case-id",
     "reads x-claude-code-session-id whatever its case");
  ok(UUID_V4_RE.test(fb1 || "") && fb1 === fb2, "malformed JSON / invalid / oversized session IDs fall back to the per-gateway UUID: " + fb1);
  ok(prov.calls.length === 5 && offRes.status === 400, "off-origin redirect is blocked without a second request carrying sessionHeader");
  await gw.stop();
}

// --- keys: an 8-character key is a key; count_tokens; missing key ------------------
{
  const eight = clone(CONFIG); eight.providers[0].apiKey = "sk-12345";
  let gw = await mk(eight);
  prov.reset();
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 10, messages: [{ role: "user", content: "hi" }] });
  ok(prov.calls.length === 1, "an 8-character key is accepted, like the panel does");
  await gw.stop();
  gw = await mk(CONFIG);
  prov.reset(); anth.reset();
  const c = await call(gw, { path: "/v1/messages/count_tokens?beta=true", body: { model: "claude-deepseek-flash", messages: [{ role: "user", content: "hello world" }] } });
  ok(prov.calls.length === 0 && anth.calls.length === 0 && c.status === 200 && c.json().input_tokens > 0, "count_tokens is estimated locally, nothing leaves");
  const r = await msg(gw, { model: "claude-gw-model", messages: [{ role: "user", content: "x" }] });
  const rj = r.json();
  ok(prov.calls.length === 0 && anth.calls.length === 0 && r.status === 400 && rj.type === "error" && /no API key/.test(rj.error.message),
     "a provider without a key (and without noKey) answers 400 (never 401 - the CLI would loop on OAuth refresh)");
  await gw.stop();
}

// --- web search reroute ----------------------------------------------------------
{
  const WS = [{ type: "web_search_20250305", name: "web_search", max_uses: 3 }];
  let gw = await mk(CONFIG);
  prov.reset(); anth.reset();
  await msg(gw, { model: "claude-haiku-4-5", max_tokens: 100, messages: [{ role: "user", content: "search" }], tools: WS });
  ok(prov.calls.length === 1 && anth.calls.length === 0 && provBody(0).model === "deepseek-flash", "the single-tool web_search sub-request is rerouted to the webSearch model");
  await msg(gw, { model: "claude-haiku-4-5", max_tokens: 100, messages: [{ role: "user", content: "search" }],
    tools: [{ type: "web_search_20250305", name: "web_search" }, { name: "Read", input_schema: {} }] });
  ok(anth.calls.length === 1, "a Claude conversation that merely lists web_search among other tools is not touched");
  await msg(gw, { model: "claude-deepseek-pro", max_tokens: 100, messages: [{ role: "user", content: "s" }], tools: [{ type: "web_search_20250305", name: "web_search" }] });
  ok(prov.calls.length === 2 && provBody(1).model === "deepseek-flash", "a sub-request on a custom small/fast model goes to the web-search model, not to the small/fast one");
  await gw.stop();
  const legacy = clone(CONFIG); delete legacy.webSearch; legacy.providers[0].webSearch = "deepseek-pro";
  gw = await mk(legacy);
  prov.reset();
  await msg(gw, { model: "claude-haiku-4-5", max_tokens: 100, messages: [{ role: "user", content: "s" }], tools: [{ type: "web_search_20250305", name: "web_search" }] });
  ok(provBody(0).model === "deepseek-pro", "the per-provider webSearch is the fallback");
  await gw.stop();
  const oneM = clone(CONFIG); oneM.webSearch = "claude-deepseek-flash[1m]";
  gw = await mk(oneM);
  prov.reset();
  await msg(gw, { model: "claude-haiku-4-5", max_tokens: 100, messages: [{ role: "user", content: "s" }], tools: [{ type: "web_search_20250305", name: "web_search" }] });
  ok(prov.calls.length === 1 && provBody(0).model === "deepseek-flash", "a webSearch target spelled with [1m] finds its route");
  await gw.stop();
  const none = clone(CONFIG); delete none.webSearch;
  gw = await mk(none);
  anth.reset(); prov.reset();
  await msg(gw, { model: "claude-haiku-4-5", max_tokens: 100, messages: [{ role: "user", content: "s" }], tools: [{ type: "web_search_20250305", name: "web_search" }] });
  ok(anth.calls.length === 1 && anth.calls[0].json().model === "claude-haiku-4-5", "no web-search route: the sub-request stays as it is");
  await gw.stop();
  const opus = clone(CONFIG); opus.webSearch = "claude-opus-5";
  gw = await mk(opus);
  anth.reset();
  await msg(gw, { model: "claude-haiku-4-5", max_tokens: 100, messages: [{ role: "user", content: "s" }], tools: WS });
  const b4 = anth.calls[0].json();
  ok(b4.model === "claude-opus-5" && b4.tools[0].max_uses === 3 && anth.calls[0].headers.authorization === BEARER,
     "web search on Opus: only the model name changes, credentials and body untouched");
  const plain = JSON.stringify({ model: "claude-opus-5", max_tokens: 100, messages: [{ role: "user", content: "hi" }] });
  await call(gw, { body: plain });
  ok(anth.calls[1].body.toString() === plain, "a normal Opus request is not rewritten");
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100, messages: [{ role: "user", content: "s" }], tools: [{ type: "web_search_20250305", name: "web_search" }] });
  ok(anth.calls.length === 3 && anth.calls[2].json().model === "claude-opus-5", "and with an Anthropic web-search model it goes to Anthropic on that model");
  await gw.stop();
}

// --- a foreign previous_message_id on the way to Anthropic ------------------------
// The one place a forwarded Claude body changes (besides the Anthropic
// web-search model above).
{
  const gw = await mk(CONFIG);
  anth.reset();
  const mk1 = (id) => ({ model: "claude-opus-5", max_tokens: 10, messages: [{ role: "user", content: "hi" }],
    diagnostics: { previous_message_id: id }, metadata: { user_id: "u" } });
  await msg(gw, mk1("gen-1234567890abcdef"));
  let b = anth.calls[0].json();
  ok(b.diagnostics.previous_message_id === null && b.metadata.user_id === "u" && b.model === "claude-opus-5" &&
     anth.calls[0].headers["content-length"] === String(anth.calls[0].body.length),
     "an id Anthropic did not mint (OpenRouter's gen-...) is sent as null, the rest untouched, content-length recomputed");
  const raw = JSON.stringify(mk1("msg_01ABCDEF"));
  await call(gw, { body: raw });
  ok(anth.calls[1].body.toString() === raw, "an Anthropic id passes through byte for byte");
  const rawNull = JSON.stringify({ model: "claude-opus-5", max_tokens: 10, messages: [{ role: "user", content: "hi" }], diagnostics: { previous_message_id: null } });
  await call(gw, { body: rawNull });
  ok(anth.calls[2].body.toString() === rawNull && anth.calls[2].headers.authorization === BEARER, "null stays null and the credentials are kept");
  // A Claude request that merely mentions one of our ids.
  await msg(gw, { model: "claude-opus-5", max_tokens: 10, diagnostics: { previous_message_id: "gen-1234567890" },
    messages: [{ role: "assistant", content: [{ type: "tool_use", id: "t1", name: "Workflow", input: { model: "claude-deepseek-flash" } }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "ok" }] }] });
  b = anth.calls[3].json();
  ok(anth.calls.length === 4 && b.model === "claude-opus-5" && b.diagnostics.previous_message_id === null,
     "a Claude request that mentions a custom id stays on Anthropic and still gets the previous_message_id fix");
  await gw.stop();
}

// --- a provider 401: rewritten so the CLI does not chase its own OAuth token ---
{
  const gw = await mk(CONFIG);
  prov.reset();
  prov.queue.push(reply(401, { error: { message: "Authentication Fails, Your api key is invalid" } }));
  const res = await msg(gw, { model: "claude-deepseek-flash", max_tokens: 10, messages: [{ role: "user", content: "hi" }] });
  const body = res.json();
  ok(prov.calls.length === 1 && res.status === 400 && body.error.type === "invalid_request_error" &&
     /the key stored for provider "deepseek" was rejected by that provider/.test(body.error.message) && !/api key is invalid/.test(body.error.message) &&
     gw.logs.some((l) => /HTTP 401 .*api key is invalid/.test(l)),
     "a provider 401 comes back as a plain 400 in our words; the provider's text is in the log line only");
  prov.queue.push(reply(403, { error: { message: "forbidden" } }));
  const r2 = await msg(gw, { model: "claude-deepseek-flash", max_tokens: 10, messages: [{ role: "user", content: "hi" }] });
  ok(r2.status === 400 && /was rejected by that provider/.test(r2.json().error.message), "so does a 403");
  await gw.stop();
}

// --- a model without the web search tool ------------------------------------------
{
  const cfg = clone(CONFIG); cfg.providers[0].models[0].webSearch = false;
  const gw = await mk(cfg);
  prov.reset();
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100, messages: [{ role: "user", content: "x" }],
    tools: [{ name: "Read", input_schema: {} }, { type: "web_search_20250305", name: "web_search" }] });
  const t = provBody(0).tools;
  ok(t.length === 1 && t[0].name === "Read", "webSearch:false strips the web_search tool from the model's requests");
  await gw.stop();
}

// --- 400 on signed thinking -> retry without thinking blocks; other errors ---------
{
  const gw = await mk(CONFIG);
  prov.reset();
  prov.queue.push(reply(400, { error: { message: "invalid thinking signature" } }), reply(200, {}));
  const res = await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100,
    messages: [{ role: "assistant", content: [{ type: "thinking", thinking: "t", signature: "s" }, { type: "text", text: "a" }] }, { role: "user", content: "b" }] });
  ok(prov.calls.length === 2, "a 400 mentioning thinking/signature triggers exactly one retry");
  ok(provBody(0).messages[0].content.length === 2 && provBody(1).messages[0].content.length === 1, "the retry drops the thinking blocks");
  ok(res.status === 200, "the retry's response is what the CLI gets");
  prov.reset();
  prov.queue.push(reply(429, { error: { message: "rate limited" } }, { "retry-after": "7" }));
  const r2 = await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100, messages: [{ role: "user", content: "b" }] });
  ok(prov.calls.length === 1 && r2.status === 429 && r2.headers["retry-after"] === "7" && /rate limited/.test(r2.text),
     "other errors are returned without a retry, with the provider's headers");
  await gw.stop();
}

// --- an effort level the provider does not know --------------------------------------
{
  const gw = await mk(CONFIG);
  prov.reset();
  prov.queue.push(reply(400, { error: { message: "invalid reasoning_effort: xhigh" } }), reply(200, {}));
  const res = await msg(gw, { model: "claude-deepseek-flash", max_tokens: 4000,
    messages: [{ role: "user", content: "b" }], thinking: { type: "enabled", budget_tokens: 2000 }, output_config: { effort: "xhigh" } });
  ok(prov.calls.length === 2 && "output_config" in provBody(0) && !("output_config" in provBody(1)), "a 400 naming the effort is retried once without output_config");
  ok(provBody(1).thinking.type === "enabled", "thinking stays on for that retry");
  ok(res.status === 200, "and the retry's answer is what the CLI gets");
  prov.reset();
  prov.queue.push(reply(400, { error: { message: "thinking options type cannot be disabled when reasoning_effort is set" } }));
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100, messages: [{ role: "user", content: "b" }] });
  ok(prov.calls.length === 1, "the thinking-disabled effort complaint is not mistaken for an unknown level");
  await gw.stop();
}

// --- extraBody: fixed extra fields of a provider's Messages requests ------------------
{
  const extraBody = { provider: { usage: "byok" }, model: "other", output_config: { effort: "max" }, temperature: 0.1, metadata: { user_id: "x" }, constructor: { a: 1 } };
  let cur = clone(CONFIG);
  cur.providers[0].extraBody = extraBody;
  const gw = await mk(() => cur);
  const turn = { model: "claude-deepseek-flash", max_tokens: 4000, messages: [{ role: "assistant", content: [{ type: "thinking", thinking: "t", signature: "s" }, { type: "text", text: "a" }] },
    { role: "user", content: "b" }], thinking: { type: "enabled", budget_tokens: 2000 }, output_config: { effort: "high" } };
  const byok = (i) => JSON.stringify(provBody(i).provider) === JSON.stringify({ usage: "byok" });
  prov.reset();
  await msg(gw, turn);
  const b = provBody(0);
  ok(byok(0), "a routed request carries the extra body field");
  ok(b.model === "deepseek-flash" && b.output_config.effort === "high" && !("temperature" in b) && !("metadata" in b) && !Object.hasOwn(b, "constructor"),
     "a reserved field is neither replaced nor added: " + JSON.stringify(b).slice(0, 300));
  ok(gw.logs.some((l) => /tools=0 extraBody=\["provider"\]$/.test(l)) && !/byok/.test(gw.logs.join("\n")), "the request's log line names the field, never its value");
  // Both retries build the body anew.
  prov.reset();
  prov.queue.push(reply(400, { error: { message: "invalid reasoning_effort: high" } }), reply(400, { error: { message: "invalid thinking signature" } }), reply(200, {}));
  await msg(gw, turn);
  ok(prov.calls.length === 3 && byok(0) && byok(1) && byok(2), "it survives the retry without effort and the one without thinking blocks");
  ok(!("output_config" in provBody(1)) && !("output_config" in provBody(2)), "and a reserved output_config does not bring the refused effort back");
  // A redirect on the same host keeps the body.
  prov.reset();
  prov.queue.push((req, res) => { res.writeHead(307, { location: "/anthropic/v2/messages" }); res.end(); }, reply(200, {}));
  await msg(gw, turn);
  ok(prov.calls.length === 2 && byok(1), "and a redirect on the provider's host");
  const x = gw.internals.withExtraBody({ provider: "kept" }, { extraBody });
  ok(x.provider === "kept", "a field the body carries is not replaced");
  const y = gw.internals.withExtraBody({}, { extraBody });
  y.provider.usage = "changed";
  ok(extraBody.provider.usage === "byok" && Object.keys(y).join(",") === "provider", "each request gets its own copy");
  for (const bad of ["text", ["a"], 7, null]) {
    cur = clone(CONFIG); cur.providers[0].extraBody = bad;
    prov.reset();
    const r = await msg(gw, turn);
    ok(r.status === 200 && Object.keys(provBody(0)).sort().join(",") === "max_tokens,messages,model,output_config,thinking", "extraBody " + JSON.stringify(bad) + " adds nothing");
  }
  // Anthropic's own API: the request goes as it is, with and without it.
  const native = { providers: [{ id: "anthropic", baseUrl: prov.url, apiKey: "sk-ant-api-1234567890", native: true, models: [{ id: "claude-opus-5-5", alias: "claude-anthropic-opus-5-5" }] }] };
  prov.reset();
  cur = native;
  await msg(gw, Object.assign({}, turn, { model: "claude-anthropic-opus-5-5" }));
  cur = clone(native); cur.providers[0].extraBody = extraBody;
  await msg(gw, Object.assign({}, turn, { model: "claude-anthropic-opus-5-5" }));
  ok(prov.calls.length === 2 && prov.calls[0].body.equals(prov.calls[1].body), "a native provider's request is byte-identical with and without extraBody");
  // The main half refuses the same fields, and nothing sanitize() writes is missing.
  const listed = /var RESERVED_BODY_FIELDS = (\[[^\]]*\]);/.exec(readFileSync(join(ROOT, "js/custom_models_main.js"), "utf8"));
  ok(!!listed && JSON.stringify(JSON.parse(listed[1])) === JSON.stringify(gw.internals.reservedBodyFields), "both files reserve the same fields");
  for (const name of ["THINKING_RE", "EFFORT_RE"]) {
    const [a, b] = ["gateway", "main"].map((f) => (new RegExp("var " + name + " = (.*);").exec(readFileSync(join(ROOT, "js/custom_models_" + f + ".js"), "utf8")) || [])[1]);
    ok(!!a && a === b, "both files use the same " + name + ": " + a);
  }
  const full = gw.internals.sanitize({ max_tokens: 4000, stream: true, temperature: 1, top_p: 1, stop_sequences: ["x"], system: "s", messages: [{ role: "user", content: "b" }],
    tools: [{ name: "t", input_schema: {} }], tool_choice: { type: "auto" }, thinking: { type: "enabled", budget_tokens: 2000 }, output_config: { effort: "high" } },
    { model: { id: "m", thinking: true }, provider: { id: "p" } }, {});
  ok(Object.keys(full).length === 12 && Object.keys(full).every((k) => gw.internals.reservedBodyFields.includes(k)), "every field the forwarder writes is reserved: " + Object.keys(full).join(","));
  await gw.stop();
}

// --- log lines ------------------------------------------------------------------------
{
  const gw = await mk(CONFIG);
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100, messages: [{ role: "user", content: "b" }] });
  await msg(gw, { model: "claude-opus-5", max_tokens: 10, messages: [{ role: "user", content: "hi" }] });
  const text = gw.logs.join("\n");
  ok(/^gateway listening on \/.*gw-[0-9a-f]+\.sock -> http:\/\/127\.0\.0\.1:\d+$/m.test(text), "one line when listening, naming the socket and the upstream");
  ok(/-> deepseek\/deepseek-flash stream=false messages=1 tools=0/.test(text), "each routed request logs one line");
  ok(!/sk-test-1234567890/.test(text), "the key never appears in the log");
  ok(!/passthrough/.test(text) && !/claude-opus-5/.test(text), "without the debug switch the requests left alone are not logged");
  ok(gw.state().forwarded === 1 && gw.state().routed === 1, "forwarded requests are counted in state(): " + JSON.stringify(gw.state()));
  await gw.stop();
}

// --- debug switch: the passthroughs are traced too ------------------------------------
{
  const gw = await mk(CONFIG, { debug: true });
  await msg(gw, { model: "claude-opus-5", max_tokens: 10, messages: [{ role: "user", content: "hi" }] });
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 10, messages: [{ role: "user", content: "hi" }] });
  await call(gw, { path: "/v1/messages/count_tokens?beta=true", body: { model: "claude-opus-5", messages: [{ role: "user", content: "hi" }] } });
  await call(gw, { path: "/api/oauth/token", body: "{}", headers: { "content-type": "application/x-www-form-urlencoded" } });
  const text = gw.logs.join("\n");
  ok(/passthrough messages model=claude-opus-5 \(not a custom model; routes: claude-deepseek-flash -> deepseek\/deepseek-flash/.test(text),
     "a Claude request logs where it went, its model and the routes in force");
  ok(/-> deepseek\/deepseek-flash stream=false/.test(text), "the routed request logs as before");
  ok(/passthrough count_tokens model=claude-opus-5/.test(text), "count_tokens for a Claude model is traced too");
  ok(!/\/v1\/|\/api\//.test(text), "no request path appears in a log line");
  ok(!/oauth/.test(text), "requests off the Messages API stay out of the log");
  await gw.stop();
  let cur = clone(CONFIG);
  const g2 = await mk(() => clone(cur), { debug: true });
  await msg(g2, { model: "claude-deepseek-flash", max_tokens: 10, messages: [{ role: "user", content: "hi" }] });
  cur = { providers: [] };
  await msg(g2, { model: "claude-deepseek-flash[1m]", max_tokens: 10, messages: [{ role: "user", content: "hi" }] });
  ok(/refused: claude-deepseek-flash is no longer configured; routes: no custom model/.test(g2.logs.join("\n")),
     "a custom id with no route left is logged as refused, with the routes in force");
  await g2.stop();
}

// --- tool schemas: regex spellings a stricter provider engine refuses --------------
{
  const gw = await mk(CONFIG);
  prov.reset(); anth.reset();
  const schema = {
    type: "object",
    properties: {
      file_paths: { type: "array", items: { type: "string", pattern: "^[^\\0]*$" } },
      pattern: { type: "string", description: "Grep's own parameter named pattern", default: "a\\0b" },
      esc: { type: "string", pattern: "^\\\\0$" },
      octal: { type: "string", pattern: "\\012" },
      cls: { type: "string", pattern: "[\\b\\0]\\b[^]" },
      e: { enum: ["\\0"] }
    },
    patternProperties: { "^x\\0": { type: "string", pattern: "\\0" } }
  };
  const toolsJson = '[{"name":"Artifact","description":"d","input_schema":' + JSON.stringify(schema).slice(0, -1) + ',"__proto__":{"type":"string"}}}]';
  const tools = JSON.parse(toolsJson);
  const before = JSON.stringify(tools);
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 10, tools, messages: [{ role: "user", content: "hi" }] });
  const sent = provBody(0).tools[0].input_schema;
  ok(sent.properties.file_paths.items.pattern === "^[^\\x00]*$", "\\0 is sent as \\x00: " + sent.properties.file_paths.items.pattern);
  ok(sent.properties.pattern.type === "string" && sent.properties.pattern.default === "a\\0b", "a property named pattern is a schema, not a regex; default values are data and stay");
  ok(sent.properties.esc.pattern === "^\\\\0$", "an escaped backslash followed by 0 stays");
  ok(sent.properties.octal.pattern === "\\012", "\\0 followed by a digit (octal) stays");
  ok(sent.properties.cls.pattern === "[\\x08\\x00]\\b[\\s\\S]", "[\\b] -> [\\x08], \\b outside a class stays, [^] -> [\\s\\S]: " + sent.properties.cls.pattern);
  ok(sent.properties.e.enum[0] === "\\0", "enum values stay");
  ok(sent.patternProperties["^x\\x00"] && sent.patternProperties["^x\\x00"].pattern === "\\x00", "patternProperties keys and their schemas too");
  ok(Object.prototype.hasOwnProperty.call(sent, "__proto__") && sent.__proto__.type === "string", "a property named __proto__ survives the copy");
  ok(JSON.stringify(tools) === before, "the request's own tool list is not modified");
  await msg(gw, { model: "claude-opus-5", max_tokens: 10, tools, messages: [{ role: "user", content: "hi" }] });
  ok(anth.calls[0].json().tools[0].input_schema.properties.file_paths.items.pattern === "^[^\\0]*$", "a Claude request keeps the schema exactly as the CLI wrote it");
  await gw.stop();
}

// --- Anthropic's own ids are never routed ----------------------------------------
{
  const cfg = { providers: [{ id: "anthropic", baseUrl: prov.url, apiKey: "sk-ant-api-1234567890",
    models: [{ id: "claude-opus-5-5" }, { id: "sonnet-5-5" }, { id: "claude-3-5-haiku" }, { id: "deepseek-flash" }] }] };
  const gw = await mk(cfg);
  ok([...gw.internals.buildRoutes(cfg, new Map()).routes.keys()].join(",") === "claude-deepseek-flash", "only the non-Anthropic id gets a route");
  anth.reset(); prov.reset();
  await msg(gw, { model: "claude-opus-5-5", max_tokens: 10, messages: [{ role: "user", content: "hi" }] });
  ok(anth.calls.length === 1 && prov.calls.length === 0 && anth.calls[0].headers.authorization === BEARER, "a request for claude-opus-5-5 goes to Anthropic untouched");
  await gw.stop();
}

// --- native: Anthropic's own API on the user's API credit ----------------------------
{
  const cfg = { providers: [{ id: "anthropic", baseUrl: prov.url, apiKey: "sk-ant-api-1234567890", native: true,
    models: [{ id: "claude-opus-5-5", alias: "claude-anthropic-opus-5-5" }] }] };
  let cur = cfg;
  const gw = await mk(() => clone(cur));
  ok([...gw.internals.buildRoutes(cfg, new Map()).routes.keys()].join(",") === "claude-anthropic-opus-5-5", "the alias comes from the routes, not from the id");
  prov.reset(); anth.reset();
  const body = { model: "claude-anthropic-opus-5-5", max_tokens: 100, stream: true, metadata: { user_id: "u" },
    system: [{ type: "text", text: "sys", cache_control: { type: "ephemeral", ttl: "1h" } },
      { type: "text", text: "x-anthropic-billing-header: cc_version=2.1.293.6b5; cc_entrypoint=claude-desktop; cch=a1b2c;" }],
    context_management: { edits: [] }, diagnostics: { previous_message_id: "gen-123" },
    messages: [{ role: "user", content: "hi" }, { role: "assistant", content: [{ type: "thinking", thinking: "t", signature: "sig" }, { type: "text", text: "a" }] },
      { role: "user", content: [{ type: "text", text: "go", cache_control: { type: "ephemeral" } }] }] };
  const hdrs = { "content-type": "application/json", "anthropic-version": "2023-06-01",
    "anthropic-beta": "claude-code-20250219,oauth-2025-04-20,context-management-2025-06-27,extended-cache-ttl-2025-04-11",
    "authorization": BEARER, "x-app": "cli" };
  await msg(gw, body, { headers: hdrs });
  const c = prov.calls[0], hd = c.headers, sent = c.json();
  ok(c.url === "/v1/messages?beta=true", "same path and query: " + c.url);
  ok(!("authorization" in hd) && hd["x-api-key"] === "sk-ant-api-1234567890", "the API key replaces the subscription's login");
  ok(hd["anthropic-beta"] === "claude-code-20250219,context-management-2025-06-27,extended-cache-ttl-2025-04-11" && hd["x-app"] === "cli",
     "the CLI's headers stay, minus the oauth beta: " + hd["anthropic-beta"]);
  ok(sent.model === "claude-opus-5-5", "the provider's model id");
  ok(sent.system[0].cache_control.ttl === "1h" && sent.messages[2].content[0].cache_control && sent.context_management && sent.metadata.user_id === "u" &&
     sent.messages[1].content[0].signature === "sig", "prompt caching, context management, metadata and signed thinking are kept");
  ok(sent.diagnostics.previous_message_id === null, "a previous_message_id another provider minted is nulled");
  ok(sent.system[1].text === "x-anthropic-billing-header: cc_version=2.1.293.6b5; cc_entrypoint=cli; cch=a1b2c;" && sent.system[0].text === "sys",
     "the attribution says cli, the rest of the system prompt is untouched");
  await call(gw, { path: "/v1/messages/count_tokens?beta=true", body: { model: "claude-anthropic-opus-5-5", messages: [{ role: "user", content: "hi" }] }, headers: hdrs });
  ok(prov.calls[1].url === "/v1/messages/count_tokens?beta=true" && prov.calls[1].headers["x-api-key"] === "sk-ant-api-1234567890", "count_tokens is answered by the API itself");
  await msg(gw, { model: "claude-opus-5-5", max_tokens: 10, messages: [{ role: "user", content: "hi" }] });
  ok(anth.calls.length === 1 && anth.calls[0].headers.authorization === BEARER, "the subscription's claude-opus-5-5 still goes to Anthropic on the login");
  prov.queue.push(reply(400, { type: "error", error: { type: "invalid_request_error", message: "Invalid signature in thinking block" } }));
  await msg(gw, body, { headers: hdrs });
  ok(prov.calls.length === 4 && !JSON.stringify(prov.calls[3].json().messages).includes("thinking") && prov.calls[3].json().system[0].cache_control,
     "a 400 naming a signature: retried without thinking blocks, the rest unchanged");
  cur = { providers: [] };
  anth.reset();
  const res = await msg(gw, { model: "claude-anthropic-opus-5-5", max_tokens: 10, messages: [{ role: "user", content: "hi" }] });
  ok(anth.calls.length === 0 && res.status === 400 && /no longer configured/.test(res.text), "refused once its route is gone");
  await gw.stop();
}

// --- usage line: what the provider counted, prompt cache included -------------------
{
  const usage = { input_tokens: 12, cache_read_input_tokens: 180000, cache_creation_input_tokens: 900,
    cache_creation: { ephemeral_1h_input_tokens: 900, ephemeral_5m_input_tokens: 0 }, output_tokens: 1 };
  const sse = "event: message_start\ndata: " + JSON.stringify({ type: "message_start", message: { id: "msg_1", usage } }) + "\n\n" +
    "event: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"text_delta\",\"text\":\"hi\"}}\n\n" +
    "event: message_stop\ndata: {\"type\":\"message_stop\"}\n\n";
  const cfg = { providers: [{ id: "anthropic", baseUrl: prov.url, apiKey: "sk-ant-api-1234567890", native: true,
    models: [{ id: "claude-opus-5-5", alias: "claude-anthropic-opus-5-5" }] }] };
  const gw = await mk(cfg);
  prov.reset();
  prov.queue.push(replySse(sse, 40), reply(200, { id: "msg_2", usage: { input_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }));
  const res = await msg(gw, { model: "claude-anthropic-opus-5-5", max_tokens: 10, stream: true, messages: [{ role: "user", content: "hi" }] });
  ok(res.text === sse, "the CLI still reads the whole stream, byte for byte");
  await msg(gw, { model: "claude-anthropic-opus-5-5", max_tokens: 10, messages: [{ role: "user", content: "hi" }] });
  await sleep(30);
  const text = gw.logs.join("\n") + "\n";
  ok(/<- anthropic\/claude-opus-5-5 usage: input=12 cache_read=180000 cache_write=900 \(1h 900, 5m 0\)/.test(text),
     "a streamed answer logs its usage from message_start, cache read and write included");
  ok(/<- anthropic\/claude-opus-5-5 usage: input=5 cache_read=0 cache_write=0\n/.test(text), "so does a JSON answer");
  await gw.stop();
}

// --- a stream that mixes thinking into a text block -------------------------------
const E = (o) => "event: " + o.type + "\ndata: " + JSON.stringify(o) + "\n\n";
const blk = (i, b) => E({ type: "content_block_start", index: i, content_block: b });
const dl = (i, d) => E({ type: "content_block_delta", index: i, delta: d });
const stp = (i) => E({ type: "content_block_stop", index: i });
const events = (text) => text.replace(/\r\n/g, "\n").split("\n\n").filter(Boolean).map((e) =>
  JSON.parse(e.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5)).join("\n")));
const shape = (text) => events(text).map((o) => o.type === "content_block_start" ? "start" + o.index + ":" + o.content_block.type
  : o.type === "content_block_delta" ? o.delta.type.replace("_delta", "") + o.index
  : o.type === "content_block_stop" ? "stop" + o.index : o.type).join(" ");
{
  const zero = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
  const start = E({ type: "message_start", message: { id: "msg_x", type: "message", role: "assistant", content: [], usage: zero } });
  const tail = E({ type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { input_tokens: 10364, output_tokens: 104 } }) + E({ type: "message_stop" });
  const tool = (i) => blk(i, { type: "tool_use", id: "t1", name: "Edit", input: {} }) + dl(i, { type: "input_json_delta", partial_json: "{\"a\":1}" }) + stp(i);
  const mixed = start + blk(0, { type: "text", text: "" }) + dl(0, { type: "thinking_delta", thinking: "Fix" }) +
    dl(0, { type: "thinking_delta", thinking: " mod1.py." }) + stp(0) + tool(1) + tail;
  const clean = start + blk(0, { type: "text", text: "" }) + dl(0, { type: "text_delta", text: "" }) + stp(0) + tool(1) + tail;
  const sandwich = start + blk(0, { type: "text", text: "" }) + dl(0, { type: "text_delta", text: "Let me look." }) +
    dl(0, { type: "thinking_delta", thinking: "Read it." }) + dl(0, { type: "text_delta", text: " Now the edit." }) + stp(0) + tool(1) + tail;
  const gw = await mk(CONFIG);
  prov.reset();
  prov.queue.push(replySse(mixed, 7), replySse(clean, 13), replySse(sandwich, 50), replySse(mixed, 4096));
  const req = () => msg(gw, { model: "claude-deepseek-flash", max_tokens: 10, stream: true, messages: [{ role: "user", content: "hi" }] });
  let out = (await req()).text;
  ok(shape(out) === "message_start start0:text stop0 start1:thinking thinking1 thinking1 stop1 start2:tool_use input_json2 stop2 message_delta message_stop",
     "thinking deltas in a text block get a thinking block of their own, later blocks move up: " + shape(out));
  ok(JSON.parse(out.split("\n\n").find((e) => e.includes("\"index\":1") && e.includes("content_block_start")).split("data: ")[1]).content_block.thinking === "" &&
     out.includes("\"thinking\":\"Fix\"") && out.includes("\"partial_json\":\"{\\\"a\\\":1}\""), "with the reasoning and the tool input intact");
  out = (await req()).text;
  ok(out === clean, "a stream without the mix reaches the CLI byte for byte");
  out = (await req()).text;
  ok(shape(out) === "message_start start0:text text0 stop0 start1:thinking thinking1 stop1 start2:text text2 stop2 start3:tool_use input_json3 stop3 message_delta message_stop",
     "text, thinking, text in one block become three blocks in that order: " + shape(out));
  out = (await req()).text;
  ok(shape(out).startsWith("message_start start0:text stop0 start1:thinking"), "the same when the stream arrives in one chunk");
  await sleep(30);
  const text = gw.logs.join("\n") + "\n";
  ok((text.match(/stream: thinking and text mixed in one block, re-blocked/g) || []).length === 3, "each re-blocked answer is logged once, the clean one not");
  ok(/usage: input=10364 output=104 \(end of stream, no cache figures sent\)/.test(text) && !/usage: input=0 cache_read=0/.test(text),
     "message_start counting nothing: the usage line comes from message_delta, and says it has no cache figures");
  await gw.stop();
}

// --- re-blocking: edge cases, headers, cancel, usage labels --------------------------
{
  const zero = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
  const startOf = (u) => E({ type: "message_start", message: { id: "msg_x", type: "message", role: "assistant", content: [], usage: u } });
  const tail = E({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 7 } }) + E({ type: "message_stop" });
  const counted = { input_tokens: 50, output_tokens: 1 };
  const thinkThenText = (startOf(counted) + blk(0, { type: "thinking", thinking: "" }) +
    dl(0, { type: "thinking_delta", thinking: "Plan." }) + dl(0, { type: "signature_delta", signature: "s" }) + E({ type: "ping" }) +
    dl(0, { type: "text_delta", text: "Done." }) + stp(0) +
    "event: content_block_start\ndata: {\"type\":\"content_block_start\",\n" + "data: \"index\":1,\"content_block\":{\"type\":\"tool_use\",\"id\":\"t\",\"name\":\"X\",\"input\":{}}}\n\n" +
    dl(1, { type: "input_json_delta", partial_json: "{}" }) + stp(1) +
    E({ type: "error", error: { type: "overloaded_error", message: "busy" } }) + tail).replace(/\n/g, "\r\n").replace(/\r\n\r\n$/, "");
  // Written in pieces cut right after each \r (between \r and \n).
  const crCut = (req, res) => {
    res.writeHead(200, { "content-type": "text/event-stream" });
    let at = 0;
    const b = Buffer.from(thinkThenText);
    for (let i = 0; i < b.length; i++) if (b[i] === 13) { res.write(b.subarray(at, i + 1)); at = i + 1; }
    res.end(b.subarray(at));
  };
  const mixed = startOf(zero) + blk(0, { type: "text", text: "" }) + dl(0, { type: "thinking_delta", thinking: "Hmm" }) + stp(0) + tail;
  const gw = await mk(CONFIG);
  prov.reset();
  prov.queue.push(crCut, (req, res) => { res.writeHead(200, { "content-type": "text/event-stream", "content-length": String(Buffer.byteLength(mixed)) }); res.end(mixed); },
    reply(200, { id: "m", usage: { input_tokens: 9, output_tokens: 3 } }));
  const req = (stream) => msg(gw, { model: "claude-deepseek-flash", max_tokens: 10, stream, messages: [{ role: "user", content: "hi" }] });
  let out = (await req(true)).text;
  ok(shape(out) === "message_start start0:thinking thinking0 signature0 ping stop0 start1:text text1 stop1 start2:tool_use input_json2 stop2 error message_delta message_stop",
     "a thinking block that turns to text (CRLF, cut between \\r and \\n, ping, error, no blank line at EOF): " + shape(out));
  const res2 = await req(true);
  ok(res2.headers["content-length"] === undefined && res2.headers["content-type"] === "text/event-stream" && res2.status === 200,
     "a re-blocked stream drops the provider's content-length, keeps status and content-type");
  ok(shape(res2.text) === "message_start start0:text stop0 start1:thinking thinking1 stop1 message_delta message_stop", "and is re-blocked: " + shape(res2.text));
  await req(false);
  await sleep(30);
  const text = gw.logs.join("\n") + "\n";
  ok(/usage: input=50 cache_read=0 cache_write=0\n/.test(text) && /usage: input=9 cache_read=0 cache_write=0\n/.test(text) &&
     (text.match(/end of stream/g) || []).length === 1 && /usage: input=0 output=7 \(end of stream, no cache figures sent\)/.test(text),
     "only a line taken from message_delta says end of stream, not message_start or a JSON answer without cache fields");
  // The client going away reaches the provider, also while the usage reader waits.
  let provClosed = false;
  prov.queue.push((rq, rs) => {
    rs.writeHead(200, { "content-type": "text/event-stream" });
    rs.write(startOf(zero) + blk(0, { type: "text", text: "" }) + dl(0, { type: "text_delta", text: "a" }));
    rs.on("close", () => { provClosed = true; });
  });
  await new Promise((resolve) => {
    const t = target(gw);
    const b = JSON.stringify({ model: "claude-deepseek-flash", max_tokens: 10, stream: true, messages: [{ role: "user", content: "hi" }] });
    const r = http.request({ socketPath: t.socketPath, method: "POST", path: "/v1/messages", agent: false,
      headers: { "content-type": "application/json", "content-length": Buffer.byteLength(b) } }, (resp) => {
      resp.once("data", () => { r.destroy(); resolve(); });
    });
    r.on("error", () => {});
    r.end(b);
  });
  for (let i = 0; i < 50 && !provClosed; i++) await sleep(10);
  ok(provClosed, "the CLI going away during a re-blockable stream ends the provider's request");
  await gw.stop();
}

// =====================================================================================
// New: forward path, credentials, keyless, over-context, listener, robustness
// =====================================================================================

// --- the invariant: a custom id never reaches the upstream ---------------------------
{
  let cur = clone(CONFIG);
  const gw = await mk(() => clone(cur));
  anth.reset(); prov.reset();
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  await msg(gw, { model: "claude-deepseek-flash[1m]", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  await call(gw, { path: "/v1/messages/count_tokens", body: { model: "claude-deepseek-flash[1m]", messages: [] } });
  cur = { providers: [] };
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  await msg(gw, { model: "claude-deepseek-pro[1m]", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  await call(gw, { path: "/v1/messages/batches", body: { model: "claude-deepseek-pro", requests: [] } });
  const gz = zlib.gzipSync(Buffer.from(JSON.stringify({ model: "claude-deepseek-flash", max_tokens: 10, messages: [] })));
  const rg = await call(gw, { raw: gz, headers: { "content-type": "application/json", "content-encoding": "gzip", authorization: BEARER } });
  ok(anth.calls.length === 0, "a custom id (configured, with [1m], retired, on count_tokens, another path, gzip-encoded) never reaches the upstream: " + anth.calls.length);
  ok(prov.calls.length === 2 && rg.status === 400, "configured ones reached the provider, retired ones were refused");
  // A Claude body sent gzip-encoded: forwarded with the same encoded bytes.
  const gzc = zlib.gzipSync(Buffer.from(JSON.stringify({ model: "claude-opus-5", max_tokens: 10, messages: [] })));
  await call(gw, { raw: gzc, headers: { "content-type": "application/json", "content-encoding": "gzip", authorization: BEARER } });
  ok(anth.calls.length === 1 && anth.calls[0].body.equals(gzc) && anth.calls[0].headers["content-encoding"] === "gzip",
     "a gzip-encoded Claude body is inspected decoded and forwarded with its original bytes");
  await gw.stop();
}

// --- Authorization never reaches a provider --------------------------------------------
{
  const native = { providers: [{ id: "anthropic", baseUrl: prov.url, apiKey: "sk-ant-api-1234567890", native: true,
    models: [{ id: "claude-opus-5-5", alias: "claude-anthropic-opus-5-5" }] }].concat(CONFIG.providers) };
  const gw = await mk(native);
  prov.reset();
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  await msg(gw, { model: "claude-anthropic-opus-5-5", max_tokens: 10, messages: [{ role: "user", content: "x" }] },
    { headers: Object.assign({}, DEFAULT_HEADERS, { cookie: "a=b", "proxy-authorization": "Basic eA==" }) });
  await call(gw, { path: "/v1/messages/count_tokens", body: { model: "claude-anthropic-opus-5-5", messages: [] } });
  ok(prov.calls.length === 3 && prov.calls.every((c) => !("authorization" in c.headers) && !("cookie" in c.headers) &&
     !("proxy-authorization" in c.headers) && !c.rawHeaders.join("\n").includes("sk-ant-oauth-secret") && c.headers["x-api-key"] !== "should-not-leak"),
     "neither the CLI's Authorization, cookie, proxy credentials nor its own x-api-key reach a provider (plain and native)");
  await gw.stop();
}

// --- forward: body bytes, headers, query, method, status ----------------------------
{
  const gw = await mk(CONFIG);
  anth.reset();
  const bodyText = JSON.stringify({ model: "claude-opus-5", max_tokens: 10, messages: [{ role: "user", content: "héllo \u{1F600}" }],
    metadata: { user_id: "u" } }, null, 1);
  const H = { "Content-Type": "application/json", "Anthropic-Version": "2023-06-01", "anthropic-beta": "a,b", authorization: BEARER,
    "x-claude-code-session-id": "s1", "x-stainless-retry-count": "0", "User-Agent": "claude-cli/2.1.341", "X-Multi": "v1", "accept-encoding": "gzip, br" };
  anth.queue.push(reply(201, { ok: true }, { "x-upstream": "yes", "request-id": "req_1" }));
  const r = await call(gw, { path: "/v1/messages?beta=true&x=1%202", body: bodyText, headers: H });
  const c = anth.calls[0];
  const sha = (b) => createHash("sha256").update(b).digest("hex");
  ok(sha(c.body) === sha(Buffer.from(bodyText)), "forwarded body bytes are identical (sha256)");
  ok(c.url === "/v1/messages?beta=true&x=1%202", "path and query string preserved: " + c.url);
  const pairs = (raw) => { const o = []; for (let i = 0; i < raw.length; i += 2) o.push(raw[i] + ": " + raw[i + 1]); return o; };
  const sent = pairs(c.rawHeaders).filter((l) => !/^(host|connection|content-length):/i.test(l)).sort();
  const want = Object.entries(H).map(([k, v]) => k + ": " + v).sort();
  ok(JSON.stringify(sent) === JSON.stringify(want), "forwarded headers are the client's, names and values (minus hop-by-hop and host): " + JSON.stringify(sent));
  ok(c.headers["content-length"] === String(Buffer.byteLength(bodyText)) && c.headers.host === "127.0.0.1:" + anth.port, "content-length kept, host is the upstream's");
  ok(r.status === 201 && r.headers["x-upstream"] === "yes" && r.headers["request-id"] === "req_1" && r.json().ok === true, "status, headers and body come back unchanged");
  // Another path and method, a streamed request body.
  anth.reset();
  const r2 = await call(gw, { method: "PUT", path: "/api/thing?q=1", raw: Buffer.from("plain bytes \x00\x01"), headers: { "content-type": "application/octet-stream" }, chunked: true });
  ok(anth.calls[0].method === "PUT" && anth.calls[0].url === "/api/thing?q=1" && anth.calls[0].body.toString("latin1") === "plain bytes \x00\x01" && r2.status === 200,
     "any method and path is forwarded, a chunked body streamed through");
  // A request target that tries to change the host is not forwarded elsewhere.
  anth.reset();
  const r3 = await call(gw, { method: "GET", path: "//evil.example/x", headers: {} });
  ok(anth.calls.length === 1 && anth.calls[0].url === "//evil.example/x" && r3.status === 200, "a //host path stays on the fixed upstream origin");
  await gw.stop();
}

// --- forward: 429 headers, gzip response, SSE timing ----------------------------------
{
  const gw = await mk(CONFIG);
  anth.reset();
  const RL = { "retry-after": "17", "x-should-retry": "true", "anthropic-ratelimit-unified-status": "rejected",
    "anthropic-ratelimit-unified-reset": "1765000000", "anthropic-ratelimit-unified-5h-utilization": "1.02", "request-id": "req_rl" };
  anth.queue.push(reply(429, { type: "error", error: { type: "rate_limit_error", message: "limited" } }, RL));
  const r = await msg(gw, { model: "claude-opus-5", max_tokens: 10, messages: [] });
  ok(r.status === 429 && Object.entries(RL).every(([k, v]) => r.headers[k] === v) && /rate_limit_error/.test(r.text),
     "a 429 with retry-after and anthropic-ratelimit-unified-* headers is piped unchanged");
  const gzBody = zlib.gzipSync(Buffer.from("event: message_start\ndata: {}\n\n".repeat(50)));
  anth.queue.push((req, res) => { res.writeHead(200, { "content-type": "text/event-stream", "content-encoding": "gzip" }); res.end(gzBody); });
  const r2 = await msg(gw, { model: "claude-opus-5", max_tokens: 10, stream: true, messages: [] }, { headers: Object.assign({}, DEFAULT_HEADERS, { "accept-encoding": "gzip" }) });
  ok(r2.headers["content-encoding"] === "gzip" && r2.buf.equals(gzBody), "a gzip-encoded upstream response is passed through byte-identical");
  // SSE: event-driven - the stub sends chunk k+1 only after the client
  // received chunk k, so a gateway that buffers stalls the stream.
  const res3 = await lockstepRun(gw, anth, { model: "claude-opus-5", max_tokens: 10, stream: true, messages: [] },
    [0, 1, 2, 3].map((k) => "event: ping\ndata: {\"n\":" + k + "}\n\n"));
  ok(res3.delivered === 4 && !res3.stalled, "SSE arrives incrementally: each chunk reached the client before the next was sent (" + res3.delivered + "/4)");
  await gw.stop();
}

// --- forward: aborts and resets ----------------------------------------------------------
{
  const gw = await mk(CONFIG);
  let upClosed = false;
  anth.queue.push((req, res) => {
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.write("event: ping\ndata: {}\n\n");
    res.on("close", () => { upClosed = true; });
  });
  await new Promise((resolve) => {
    const t = target(gw);
    const b = JSON.stringify({ model: "claude-opus-5", max_tokens: 10, stream: true, messages: [] });
    const rq = http.request({ socketPath: t.socketPath, method: "POST", path: "/v1/messages", agent: false,
      headers: { "content-type": "application/json", "content-length": Buffer.byteLength(b) } }, (resp) => {
      resp.once("data", () => { rq.destroy(); resolve(); });
    });
    rq.on("error", () => {});
    rq.end(b);
  });
  for (let i = 0; i < 50 && !upClosed; i++) await sleep(10);
  ok(upClosed, "a client abort ends the upstream request");
  anth.queue.push((req, res) => {
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.write("event: ping\ndata: {}\n\n");
    setTimeout(() => res.socket.destroy(), 50);
  });
  const outcome = await new Promise((resolve) => {
    const t = target(gw);
    const b = JSON.stringify({ model: "claude-opus-5", max_tokens: 10, stream: true, messages: [] });
    const rq = http.request({ socketPath: t.socketPath, method: "POST", path: "/v1/messages", agent: false,
      headers: { "content-type": "application/json", "content-length": Buffer.byteLength(b) } }, (resp) => {
      resp.on("data", () => {});
      resp.on("end", () => resolve("clean end"));
      resp.on("error", (e) => resolve("error " + e.code));
      resp.on("aborted", () => resolve("aborted"));
    });
    rq.on("error", (e) => resolve("error " + e.code));
    rq.end(b);
    setTimeout(() => { resolve("hang"); rq.destroy(); }, 3000);
  });
  ok(outcome === "aborted" || /^error /.test(outcome), "an upstream reset mid-stream ends the client response as a broken connection: " + outcome);
  // Unreachable upstream: a 502 naming the cause, which the CLI retries.
  const dead = net.createServer(); await new Promise((r) => dead.listen(0, "127.0.0.1", r));
  const deadPort = dead.address().port; await new Promise((r) => dead.close(r));
  const g2 = await mk(CONFIG, { upstream: "http://127.0.0.1:" + deadPort });
  const r = await msg(g2, { model: "claude-opus-5", max_tokens: 10, messages: [] });
  ok(r.status === 502 && r.headers["x-should-retry"] === "true" && r.json().error.type === "api_error" && /ECONNREFUSED/.test(r.json().error.message),
     "an unreachable upstream answers 502 api_error naming the cause, x-should-retry: true");
  ok(g2.logs.some((l) => /^forward error: ECONNREFUSED/.test(l)), "and logs one forward error line");
  await g2.stop();
  await gw.stop();
}

// --- keyless providers -------------------------------------------------------------------
{
  const cfg = { providers: [
    { id: "ollama", baseUrl: prov.url + "/ollama", apiKey: "", noKey: true, models: [{ id: "qwen3.5:4b" }] },
    { id: "local", baseUrl: prov.url + "/local", apiKey: "ollama", noKey: true, models: [{ id: "local-model" }] },
    { id: "lost", baseUrl: prov.url + "/lost", apiKey: "", models: [{ id: "lost-model" }] }
  ] };
  const gw = await mk(cfg);
  prov.reset(); anth.reset();
  const r = await msg(gw, { model: "claude-qwen3.5:4b", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  const h = prov.calls[0].headers;
  ok(r.status === 200 && prov.calls[0].url === "/ollama/v1/messages" && !("x-api-key" in h) && !("authorization" in h),
     "a keyless provider (noKey, no key) gets the request with no x-api-key and no Authorization");
  await msg(gw, { model: "claude-local-model", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  ok(!("x-api-key" in prov.calls[1].headers), "noKey with a stored key under 8 characters (\"ollama\"): no key sent - the panel's rule");
  const r3 = await msg(gw, { model: "claude-lost-model", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  ok(prov.calls.length === 2 && anth.calls.length === 0 && r3.status === 400 && /no API key configured/.test(r3.json().error.message),
     "a provider without noKey and without a key keeps refusing with the old message");
  prov.queue.push(reply(401, { error: "unauthorized" }));
  const r4 = await msg(gw, { model: "claude-qwen3.5:4b", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  ok(r4.status === 400 && /provider "ollama" refused the request \(an access-denied answer\) - it is set to need no key/.test(r4.json().error.message) && !/key stored/.test(r4.json().error.message),
     "a keyless provider's 401 is a 400 that does not speak of a stored key");
  await gw.stop();
}

// --- web search is never substituted with one of our own ids -------------------------------
{
  const base = { providers: [{ id: "ds", baseUrl: prov.url, apiKey: "sk-test-1234567890", models: [{ id: "deepseek-flash" }] }] };
  const ws = { model: "claude-opus-5", max_tokens: 10, tools: [{ type: "web_search_20250305", name: "web_search" }],
    messages: [{ role: "user", content: "Perform a web search for the query: x" }] };
  for (const [name, cfg] of [
    ["a retired id", Object.assign({}, base, { webSearch: "claude-old-model", retired: ["claude-old-model"] })],
    ["a retired id in another spelling", Object.assign({}, base, { webSearch: "claude-old-model", retired: ["claude-OLD-model[1m]"] })],
    ["an unknown id while the alias history is lost", Object.assign({}, base, { webSearch: "claude-mystery-1", aliasHistoryLost: true })]]) {
    const gw = await mk(cfg);
    const a0 = anth.calls.length;
    await msg(gw, ws);
    const sent = anth.calls.slice(a0).map((c) => c.json().model);
    ok(sent.length === 1 && sent[0] === "claude-opus-5", "web search names " + name + ": the sub-request goes on as it was, never under that id: " + JSON.stringify(sent));
    await gw.stop();
  }
  const gw = await mk(Object.assign({}, base, { webSearch: "claude-haiku-4-5", aliasHistoryLost: true }));
  const a0 = anth.calls.length;
  await msg(gw, ws);
  ok(anth.calls.slice(a0).map((c) => c.json().model).join() === "claude-haiku-4-5", "a real Claude id is still substituted (history lost or not)");
  await gw.stop();
}

// --- a keyless provider's short key is no key ------------------------------------------------
{
  const gw = await mk({ providers: [
    { id: "kl", baseUrl: prov.url, noKey: true, apiKey: "abc", models: [{ id: "kl-m" }] },
    { id: "kd", baseUrl: prov.url, apiKey: "abc", models: [{ id: "kd-m" }] }] });
  const p0 = prov.calls.length;
  const r1 = await msg(gw, { model: "claude-kl-m", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  ok(r1.status === 200 && prov.calls.length === p0 + 1 && !("x-api-key" in prov.calls[p0].headers) && !("authorization" in prov.calls[p0].headers),
     "noKey with a 3-character key: the key is not sent (the panel's rule: under 8 characters is no key)");
  const r2 = await msg(gw, { model: "claude-kd-m", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  ok(r2.status === 400 && prov.calls.length === p0 + 1 && /no API key configured/.test(r2.json().error.message), "a keyed provider with a 3-character key is still refused");
  await gw.stop();
  const gw2 = await mk({ providers: [{ id: "kl", baseUrl: prov.url, noKey: true, apiKey: "sk-local-123", models: [{ id: "kl-m" }] }] });
  const p1 = prov.calls.length;
  await msg(gw2, { model: "claude-kl-m", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  ok(prov.calls[p1].headers["x-api-key"] === "sk-local-123", "noKey with a stored key of 8+ characters: that key is sent");
  await gw2.stop();
}

// --- an unreadable body on the Messages API is refused ---------------------------------------
{
  const gw = await mk(CONFIG);
  const a0 = anth.calls.length;
  const u16 = Buffer.from(JSON.stringify({ model: "claude-opus-5", max_tokens: 10, messages: [] }), "utf16le");
  let r = await call(gw, { raw: u16 });
  ok(r.status === 400 && anth.calls.length === a0 && /could not be read/.test(r.json().error.message), "a UTF-16 body on /v1/messages is refused, not forwarded");
  r = await call(gw, { raw: Buffer.from("not json") });
  ok(r.status === 400 && anth.calls.length === a0, "so is any unparseable body there");
  r = await call(gw, { path: "/v1/other", raw: Buffer.from("not json") });
  ok(anth.calls.length === a0 + 1, "another path still forwards it");
  r = await call(gw, { method: "GET", path: "/v1/messages/batches" });
  ok(anth.calls.length === a0 + 2, "an empty body (a GET) on a Messages path is forwarded");
  await gw.stop();
}

// --- a routed request the client abandons gets its "<-" line -------------------------------
{
  const held = [];
  const slow = http.createServer((req, res) => { held.push(res); req.resume(); });
  await new Promise((r) => slow.listen(0, "127.0.0.1", r));
  const gw = await mk({ providers: [{ id: "slowp", baseUrl: "http://127.0.0.1:" + slow.address().port, apiKey: "sk-test-1234567890", models: [{ id: "slow-m" }] }] });
  const t = target(gw);
  const body = Buffer.from(JSON.stringify({ model: "claude-slow-m", max_tokens: 10, messages: [{ role: "user", content: "x" }] }));
  const rq = http.request({ socketPath: t.socketPath, host: t.host, port: t.port, agent: false, method: "POST", path: t.prefix + "/v1/messages",
    headers: Object.assign({}, DEFAULT_HEADERS, { "content-length": String(body.length) }) });
  rq.on("error", () => {});
  rq.end(body);
  await sleep(300);
  rq.destroy();
  await sleep(150);
  const line = gw.logs.find((l) => /^<- slowp\/slow-m aborted by the client after \d+\.\d s$/.test(l));
  ok(!!line && gw.logs.some((l) => /^-> slowp\/slow-m /.test(l)), "a routed request the client abandons is logged as aborted, with the time: " + line);
  await gw.stop();
  held.forEach((r) => { try { r.destroy(); } catch (e) {} });
  slow.closeAllConnections && slow.closeAllConnections();
  await new Promise((r) => slow.close(r));
}

// --- a provider's 401 / 403 never reads as the user's Claude login failing ---------------------
{
  // The CLI's classifier and the app's prose test (the list lives in the
  // gateway: LOGIN_FAILURE_TRIGGERS, read from CLI 2.1.293 / bundle 19.9903.1).
  const probe = await mk({ providers: [] });
  const TRIGGERS = probe.internals.LOGIN_FAILURE_TRIGGERS, PROSE = probe.internals.LOGIN_FAILURE_PROSE;
  await probe.stop();
  ok(TRIGGERS.includes("x-api-key") && TRIGGERS.includes("authentication_error"), "the trigger list names what the live check hit");
  const clean = (r) => {
    const t = r.text.toLowerCase();
    return r.status === 400 && r.json().error.type === "invalid_request_error" && r.headers["x-should-retry"] === "false" &&
      !TRIGGERS.some((x) => t.includes(x)) && !PROSE.test(r.json().error.message);
  };
  const anthBody = { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" }, request_id: "req_x" };
  const cases = [
    ["keyed", { id: "kp", baseUrl: prov.url, apiKey: "sk-wrong-12345678", models: [{ id: "kp-m" }] }, "claude-kp-m"],
    ["keyless", { id: "kl", baseUrl: prov.url, noKey: true, models: [{ id: "kl-m" }] }, "claude-kl-m"],
    ["native", { id: "anthropic", baseUrl: prov.url, native: true, apiKey: "sk-ant-api-wrong-1234", models: [{ id: "claude-haiku-5-5", alias: "claude-anthropic-haiku-5-5" }] }, "claude-anthropic-haiku-5-5"]];
  for (const [name, provider, model] of cases) {
    const gw = await mk({ providers: [provider] });
    for (const status of [401, 403]) {
      prov.queue.push(reply(status, anthBody));
      const r = await msg(gw, { model, max_tokens: 10, messages: [{ role: "user", content: "x" }] });
      ok(clean(r), name + " provider, HTTP " + status + ": our 400, no sign-in trigger in it, not retried: " + r.text.slice(0, 220));
      ok(gw.logs.some((l) => l.includes("HTTP " + status) && l.includes("invalid x-api-key")), name + " " + status + ": the provider's text is in the log line");
    }
    await gw.stop();
  }
  // Another provider error whose text would read as a sign-in failure is said in our words too.
  const gw = await mk({ providers: [cases[0][1]] });
  prov.queue.push(reply(400, { error: { message: "missing x-api-key header" } }));
  const r = await msg(gw, { model: "claude-kp-m", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  ok(clean(r) && /HTTP 400/.test(r.json().error.message), "a 400 that says x-api-key is rewritten too: " + r.json().error.message);
  await gw.stop();
}

// --- count_tokens on a native provider that rejects the key: estimated, then not asked ----------
{
  const native = { id: "anthropic", baseUrl: prov.url, native: true, apiKey: "sk-ant-api-wrong-1234", models: [{ id: "claude-haiku-5-5", alias: "claude-anthropic-haiku-5-5" }] };
  let cfg = { providers: [native] };
  const gw = await mk(() => JSON.parse(JSON.stringify(cfg)));
  const ct = { model: "claude-anthropic-haiku-5-5", messages: [{ role: "user", content: "hello there" }] };
  const p0 = prov.calls.length;
  prov.queue.push(reply(401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }));
  let r = await call(gw, { path: "/v1/messages/count_tokens?beta=true", body: ct });
  ok(r.status === 200 && r.json().input_tokens > 0 && prov.calls.length === p0 + 1, "a 401 on count_tokens is answered with the local estimate (the gauge keeps working)");
  for (let i = 0; i < 5; i++) r = await call(gw, { path: "/v1/messages/count_tokens?beta=true", body: ct });
  ok(r.status === 200 && prov.calls.length === p0 + 1, "the provider is not asked again for count_tokens within 60 s (5 more answered locally)");
  cfg = { providers: [Object.assign({}, native, { apiKey: "sk-ant-api-fixed-1234" })] };
  r = await call(gw, { path: "/v1/messages/count_tokens?beta=true", body: ct });
  ok(prov.calls.length === p0 + 2, "a changed key asks the provider again");
  await gw.stop();
}

// --- the app lost its alias history: unknown claude-* ids are refused --------------------
{
  const cfg = { aliasHistoryLost: true, providers: [{ id: "deepseek", baseUrl: prov.url, apiKey: "sk-test-1234567890", models: [{ id: "deepseek-flash" }] }] };
  const gw = await mk(cfg);
  const a0 = anth.calls.length, p0 = prov.calls.length;
  let r = await msg(gw, { model: "claude-never-seen-9", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  ok(r.status === 400 && anth.calls.length === a0 && /neither a configured custom model nor a Claude model/.test(String(r.json().error?.message)),
     "aliasHistoryLost: a claude-* id that is neither configured nor Claude's is refused, never forwarded: " + r.json().error?.message);
  r = await msg(gw, { model: "claude-opus-5", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  ok(anth.calls.length === a0 + 1, "a real Claude id still goes to Anthropic");
  r = await msg(gw, { model: "claude-deepseek-flash", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  ok(prov.calls.length === p0 + 1, "a configured custom id is still routed");
  await gw.stop();
  // Without the flag the same unknown id is not ours: forwarded as is.
  const gw2 = await mk({ providers: cfg.providers });
  r = await msg(gw2, { model: "claude-never-seen-9", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  ok(anth.calls.length === a0 + 2, "without aliasHistoryLost an unknown claude-* id is forwarded (it may be a new Claude model)");
  await gw2.stop();
}

// --- the window a "both" model's [1m] request gets -----------------------------------------
{
  const cfg = { providers: [{ id: "ds", baseUrl: prov.url, apiKey: "sk-test-1234567890", models: [{ id: "both", window: 200000 }] }] };
  const gw = await mk(cfg);
  const ollama = { type: "error", error: { type: "invalid_request_error", message: "the prompt is longer than the context length currently available to the model" } };
  const big = (model) => ({ model, max_tokens: 10, messages: [{ role: "user", content: "w ".repeat(900000) }] });
  prov.queue.push(reply(400, ollama));
  let r = await msg(gw, big("claude-both"));
  ok(/ tokens > 200000 maximum$/.test(String(r.json().error?.message)), "a bare request of a \"both\" model is measured against its declared window: " + r.json().error?.message);
  prov.queue.push(reply(400, ollama));
  r = await msg(gw, big("claude-both[1m]"));
  ok(/^the prompt is longer than/.test(String(r.json().error?.message)) || / tokens > 1000000 maximum$/.test(String(r.json().error?.message)),
     "its [1m] request is measured against 1M (an estimate below 1M passes the provider's wording on): " + r.json().error?.message);
  await gw.stop();
}

// --- over-context rewrite ---------------------------------------------------------------
{
  const cfg = { providers: [{ id: "ollama", baseUrl: prov.url, noKey: true, models: [{ id: "small", window: 64000 }, { id: "nowin" }] }] };
  const gw = await mk(cfg);
  const big = { model: "claude-small", max_tokens: 10, messages: [{ role: "user", content: "w ".repeat(200000) }] };
  const est = Math.ceil(JSON.stringify(big).length / 4);
  const cases = [
    ["Ollama", { type: "error", error: { type: "invalid_request_error", message: "the prompt is longer than the context length currently available to the model; shorten the prompt, adjust the context length in settings, or use a model with a longer context length" } },
      "prompt is too long: " + est + " tokens > 64000 maximum"],
    ["llama.cpp", { error: { code: 400, message: "the request exceeds the available context size, try increasing it", type: "exceed_context_size_error", n_prompt_tokens: 70123, n_ctx: 65536 } },
      "prompt is too long: 70123 tokens > 65536 maximum"],
    ["OpenAI-style", { error: { message: "This model's maximum context length is 32768 tokens. However, your messages resulted in 40000 tokens.", type: "invalid_request_error" } },
      "prompt is too long: 40000 tokens > 32768 maximum"]
  ];
  for (const [name, err, want] of cases) {
    prov.queue.push(reply(400, err));
    const r = await msg(gw, big);
    const j = r.json();
    ok(r.status === 400 && j.error.type === "invalid_request_error" && j.error.message === want,
       "over-context (" + name + ") becomes the CLI's compact-and-retry wording: " + j.error.message);
  }
  prov.queue.push(reply(400, { error: { message: "the prompt is longer than the context length currently available to the model" } }));
  const rn = await msg(gw, Object.assign({}, big, { model: "claude-nowin" }));
  ok(rn.status === 400 && /^the prompt is longer than the context length/.test(rn.json().error.message),
     "Ollama's wording without a declared window is passed on unchanged (no invented numbers): " + rn.json().error.message);
  // OpenAI's real shape carries both its "maximum context length" wording and
  // code context_length_exceeded, which the CLI already acts on.
  for (const already of [{ type: "invalid_request_error", message: "prompt is too long: 210000 tokens > 200000 maximum" },
    { type: "invalid_request_error", code: "context_length_exceeded", param: "messages",
      message: "This model's maximum context length is 8192 tokens. However, your messages resulted in 9000 tokens." }]) {
    const body = { type: "error", error: already };
    prov.queue.push(reply(400, body));
    const r = await msg(gw, big);
    ok(r.status === 400 && r.text === JSON.stringify(body), "an error the CLI already recognises is passed as it is: " + (already.code || already.message));
  }
  prov.queue.push(reply(400, { error: { message: "unrelated: bad tool schema" } }));
  const ru = await msg(gw, big);
  ok(/unrelated/.test(ru.text), "an unrelated 400 is not rewritten");
  await gw.stop();
}

// --- listener: socket, directory, path limit, env() --------------------------------------
{
  const dir = join(WORK, "perm");
  const gw = G.create({ getRoutes: () => CONFIG, upstream: anth.url, socketDir: dir, log: (l) => ALL_LOGS.push(l) });
  ok(JSON.stringify(gw.env()) === "{}" && gw.state().listening === false, "env() is empty before start()");
  await gw.start();
  const st = gw.state();
  const sm = statSync(st.socketPath), dm = statSync(dir);
  ok((sm.mode & 0o777) === 0o600 && sm.isSocket(), "the socket is mode 0600: " + (sm.mode & 0o777).toString(8));
  ok((dm.mode & 0o777) === 0o700, "its directory is created 0700: " + (dm.mode & 0o777).toString(8));
  const e = gw.env();
  ok(e.ANTHROPIC_UNIX_SOCKET === st.socketPath && e.ANTHROPIC_BASE_URL === "http://cm-gateway.invalid" && e._CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL === "1" &&
     Object.keys(e).length === 3, "env() while listening (unix): the socket, base URL http://cm-gateway.invalid (RFC 6761, never resolves) and the first-party switch");
  ok(gw.noProxy() === "", "no NO_PROXY addition on POSIX");
  const first = st.socketPath;
  await gw.stop();
  ok(!existsSync(first) && JSON.stringify(gw.env()) === "{}" && gw.state().listening === false, "stop() unlinks the socket; env() is empty again");
  await gw.start();
  ok(gw.state().socketPath !== first, "a fresh socket name per start()");
  await gw.stop();

  const open = join(WORK, "open"); mkdirSync(open); chmodSync(open, 0o770);
  const g2 = G.create({ getRoutes: () => CONFIG, socketDir: open, log: () => {} });
  let err = null; try { await g2.start(); } catch (x) { err = x; }
  ok(!!err && /group or others/.test(err.message) && g2.state().listening === false && /group or others/.test(g2.state().error) && JSON.stringify(g2.env()) === "{}",
     "a group-accessible directory is refused: " + (err && err.message));
  const long = join(WORK, "l".repeat(Math.max(1, 101 - WORK.length)));
  const g3 = G.create({ getRoutes: () => CONFIG, socketDir: long, log: () => {} });
  err = null; try { await g3.start(); } catch (x) { err = x; }
  ok(!!err && /100-byte limit/.test(err.message) && g3.state().listening === false, "a socket path over 100 bytes fails start() with a clear error");
  const g4 = G.create({ getRoutes: () => CONFIG, socketDir: "relative/dir", log: () => {} });
  err = null; try { await g4.start(); } catch (x) { err = x; }
  ok(!!err && /absolute/.test(err.message), "a relative socketDir is refused");
}

// --- win32 branch: 127.0.0.1 with a secret path prefix --------------------------------------
{
  const logs = [];
  const gw = G.create({ getRoutes: () => clone(CONFIG), upstream: anth.url, platform: "win32", log: (l) => { logs.push(l); ALL_LOGS.push(l); } });
  await gw.start();
  const st = gw.state(), e = gw.env();
  const m = /^http:\/\/127\.0\.0\.1:(\d+)\/([0-9a-f]{64})$/.exec(e.ANTHROPIC_BASE_URL || "");
  ok(!!m && +m[1] === st.address.port && e._CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL === "1" && !("ANTHROPIC_UNIX_SOCKET" in e) && st.socketPath === undefined,
     "win32: env() is a 127.0.0.1 base URL with a 256-bit (64 hex) secret path");
  ok(gw.noProxy() === "127.0.0.1", "win32: the NO_PROXY addition is 127.0.0.1");
  const secret = m[2];
  anth.reset(); prov.reset();
  const no = await call(gw, { body: { model: "claude-opus-5", messages: [] }, noPrefix: true });
  const wrong = await call(gw, { body: { model: "claude-opus-5", messages: [] }, noPrefix: true, path: "/" + "0".repeat(64) + "/v1/messages" });
  const glued = await call(gw, { body: { model: "claude-opus-5", messages: [] }, noPrefix: true, path: "/" + secret + "x/v1/messages" });
  ok(no.status === 403 && wrong.status === 403 && glued.status === 403 && anth.calls.length === 0, "win32: 403 without the secret, with a wrong one, or with it glued to more");
  const yes = await call(gw, { body: { model: "claude-opus-5", messages: [] } });
  ok(yes.status === 200 && anth.calls.length === 1 && anth.calls[0].url === "/v1/messages?beta=true", "win32: 200 with it, and it is stripped before forwarding");
  await call(gw, { body: { model: "claude-deepseek-flash", max_tokens: 10, messages: [{ role: "user", content: "x" }] } });
  ok(prov.calls.length === 1 && !prov.calls[0].url.includes(secret), "win32: routed requests work and never carry the secret");
  ok(logs.length > 0 && logs.every((l) => !l.includes(secret)), "win32: the secret is in no log line");
  await gw.stop();
  ok(JSON.stringify(gw.env()) === "{}" && gw.noProxy() === "", "win32: env() empty after stop()");
}

// --- robustness: a thrown error is a 500, the server keeps serving; concurrency -------------
{
  let boom = false;
  const gw = await mk(() => {
    if (!boom) return clone(CONFIG);
    return { get providers() { throw new Error("routing exploded"); } };
  });
  boom = true;
  const r = await msg(gw, { model: "claude-deepseek-flash", max_tokens: 10, messages: [] });
  ok(r.status === 500 && r.json().type === "error" && r.json().error.type === "api_error", "an exception inside routing becomes a 500 with an Anthropic-shaped body");
  ok(gw.logs.some((l) => /^gateway error: routing exploded/.test(l)), "and one log line");
  boom = false;
  const r2 = await msg(gw, { model: "claude-opus-5", max_tokens: 10, messages: [] });
  ok(r2.status === 200, "the server keeps serving after it");
  anth.reset(); prov.reset();
  prov.fallback = (req, res, c) => setTimeout(() => reply(200, { id: "p", model: c.json().model })(req, res), 20 + Math.random() * 30);
  anth.fallback = (req, res, c) => setTimeout(() => reply(200, { id: "a", model: c.json().model })(req, res), 20 + Math.random() * 30);
  const jobs = [];
  for (let i = 0; i < 20; i++) {
    const custom = i % 2 === 0;
    jobs.push(msg(gw, { model: custom ? "claude-deepseek-flash" : "claude-opus-5", max_tokens: 10, messages: [{ role: "user", content: "n" + i }] })
      .then((x) => ({ i, custom, x })));
  }
  const all = await Promise.all(jobs);
  ok(all.every(({ custom, x }) => x.status === 200 && x.json().model === (custom ? "deepseek-flash" : "claude-opus-5")) &&
     prov.calls.length === 10 && anth.calls.length === 10 &&
     prov.calls.every((c) => c.json().model === "deepseek-flash") && anth.calls.every((c) => c.json().model === "claude-opus-5"),
     "20 concurrent requests, mixed custom and Claude, each reach the right stub and get their own answer");
  prov.fallback = null; anth.fallback = null;
  await gw.stop();
}

// --- forward hop through an HTTPS proxy with an extra CA ----------------------------------
{
  let haveSsl = true;
  const tlsDir = join(WORK, "tls");
  mkdirSync(tlsDir);
  try {
    execFileSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes", "-days", "2",
      "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1",
      "-keyout", join(tlsDir, "k.pem"), "-out", join(tlsDir, "c.pem")], { stdio: "ignore" });
  } catch (e) { haveSsl = false; }
  ok(haveSsl, "openssl is available to make the self-signed upstream for the proxy / CA cases");
  if (haveSsl) {
    const hits = [];
    const tlsUp = https.createServer({ key: readFileSync(join(tlsDir, "k.pem")), cert: readFileSync(join(tlsDir, "c.pem")) }, (req, res) => {
      hits.push(req.headers.authorization || "");
      req.resume(); req.on("end", () => { res.writeHead(200, { "content-type": "application/json" }); res.end("{\"tls\":true}"); });
    });
    await new Promise((r) => tlsUp.listen(0, "127.0.0.1", r));
    const tport = tlsUp.address().port;
    const connects = [];
    const proxy = http.createServer((req, res) => { res.writeHead(405); res.end(); });
    proxy.on("connect", (req, sock, head) => {
      connects.push(req.url);
      const [h, p] = req.url.split(":");
      const up = net.connect(+p, h === "localhost" ? "127.0.0.1" : h, () => { sock.write("HTTP/1.1 200 Connection Established\r\n\r\n"); up.write(head); up.pipe(sock); sock.pipe(up); });
      up.on("error", () => sock.destroy()); sock.on("error", () => up.destroy());
    });
    const psocks = new Set(); proxy.on("connection", (s) => { psocks.add(s); s.on("close", () => psocks.delete(s)); });
    await new Promise((r) => proxy.listen(0, "127.0.0.1", r));
    const pport = proxy.address().port;
    const upstreamUrl = "https://localhost:" + tport;
    const env = { HTTPS_PROXY: "http://127.0.0.1:" + pport, NODE_EXTRA_CA_CERTS: join(tlsDir, "c.pem") };
    let gw = await mk(CONFIG, { upstream: upstreamUrl, env });
    let r = await msg(gw, { model: "claude-opus-5", max_tokens: 10, messages: [] });
    ok(r.status === 200 && r.json().tls === true && connects.length === 1 && connects[0] === "localhost:" + tport && hits[0] === BEARER,
       "the forward hop goes through HTTPS_PROXY (CONNECT) and trusts NODE_EXTRA_CA_CERTS: " + r.status + " " + JSON.stringify(connects));
    await gw.stop();
    connects.length = 0;
    gw = await mk(CONFIG, { upstream: upstreamUrl, env: Object.assign({}, env, { NO_PROXY: "localhost" }) });
    r = await msg(gw, { model: "claude-opus-5", max_tokens: 10, messages: [] });
    ok(r.status === 200 && connects.length === 0, "NO_PROXY bypasses the proxy");
    await gw.stop();
    gw = await mk(CONFIG, { upstream: upstreamUrl, env: { HTTPS_PROXY: env.HTTPS_PROXY } });
    r = await msg(gw, { model: "claude-opus-5", max_tokens: 10, messages: [] });
    ok(r.status === 502 && /cert|CERT|self-signed|SELF_SIGNED/.test(r.json().error.message), "without the extra CA the self-signed upstream is refused: " + r.json().error.message);
    await gw.stop();
    // The OS trust store (injected here, so the host's own store does not
    // matter): used when the env says NODE_USE_SYSTEM_CA=1, as upstream sets
    // for its Code sessions, and not otherwise.
    const sysPem = readFileSync(join(tlsDir, "c.pem"), "utf8");
    const kinds = [];
    const certs = (k) => { kinds.push(k); return k === "system" ? [sysPem] : tls.getCACertificates("default"); };
    gw = await mk(CONFIG, { upstream: upstreamUrl, env: { HTTPS_PROXY: env.HTTPS_PROXY, NODE_USE_SYSTEM_CA: "1" }, certificates: certs });
    r = await msg(gw, { model: "claude-opus-5", max_tokens: 10, messages: [] });
    const r2b = await msg(gw, { model: "claude-opus-5", max_tokens: 10, messages: [] });
    ok(r.status === 200 && r2b.status === 200 && kinds.filter((k) => k === "system").length === 1 && kinds.includes("default"),
       "NODE_USE_SYSTEM_CA=1: the system store is trusted on top of the default list, read once (cached): " + JSON.stringify(kinds));
    await gw.stop();
    kinds.length = 0;
    gw = await mk(CONFIG, { upstream: upstreamUrl, env: { HTTPS_PROXY: env.HTTPS_PROXY }, certificates: certs });
    r = await msg(gw, { model: "claude-opus-5", max_tokens: 10, messages: [] });
    ok(r.status === 502 && !kinds.includes("system"), "without it the system store is not read, and the CA there is not trusted");
    await gw.stop();
    kinds.length = 0;
    gw = await mk(CONFIG, { upstream: upstreamUrl, env: { HTTPS_PROXY: env.HTTPS_PROXY, CLAUDE_CODE_CERT_STORE: "system" }, certificates: certs });
    r = await msg(gw, { model: "claude-opus-5", max_tokens: 10, messages: [] });
    ok(r.status === 200 && JSON.stringify(kinds) === '["system"]', "CLAUDE_CODE_CERT_STORE=system: exactly the system store (the CLI's meaning): " + JSON.stringify(kinds));
    await gw.stop();
    const throwing = (k) => { if (k === "system") throw new Error("no system store here"); return tls.getCACertificates("default"); };
    gw = await mk(CONFIG, { upstream: upstreamUrl, env: { HTTPS_PROXY: env.HTTPS_PROXY, NODE_USE_SYSTEM_CA: "1", NODE_EXTRA_CA_CERTS: join(tlsDir, "c.pem") }, certificates: throwing });
    r = await msg(gw, { model: "claude-opus-5", max_tokens: 10, messages: [] });
    await msg(gw, { model: "claude-opus-5", max_tokens: 10, messages: [] });
    ok(r.status === 200 && gw.logs.filter((l) => /the system certificate store cannot be read \(no system store here\) - default CAs only/.test(l)).length === 1,
       "a runtime whose system store throws: default + NODE_EXTRA_CA_CERTS, one log line");
    await gw.stop();
    // A function env is read per request; the provider hop uses the same transport.
    const tlsCfg = { providers: [{ id: "tlsprov", baseUrl: "https://localhost:" + tport, apiKey: "sk-tls-12345678", models: [{ id: "tls-model" }] }] };
    connects.length = 0; hits.length = 0;
    gw = await mk(tlsCfg, { upstream: upstreamUrl, env: () => env });
    r = await msg(gw, { model: "claude-tls-model", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
    ok(r.status === 200 && connects.length === 1 && hits[0] === "", "the provider hop honours the same proxy and CA, without the CLI's Authorization");
    await gw.stop();
    // The transport seam.
    let seamed = 0;
    gw = await mk(CONFIG, { requestUpstream: (url, o) => { seamed++; return http.request(url, { method: o.method, headers: o.headers }); } });
    r = await msg(gw, { model: "claude-opus-5", max_tokens: 10, messages: [] });
    ok(r.status === 200 && seamed === 1, "requestUpstream replaces the transport");
    await gw.stop();
    psocks.forEach((s) => s.destroy());
    await new Promise((r2) => proxy.close(r2));
    tlsUp.closeAllConnections && tlsUp.closeAllConnections();
    await new Promise((r2) => tlsUp.close(r2));
  }
}

// --- cost of a 2 MB request in the event loop -------------------------------------------------
{
  const gw = await mk(CONFIG);
  const big = (model) => JSON.stringify({ model, max_tokens: 10, messages: [{ role: "user", content: "x".repeat(2 * 1024 * 1024) }] });
  const measure = async (model, n) => {
    const b = Buffer.from(big(model));
    await call(gw, { raw: b, headers: DEFAULT_HEADERS });
    const e0 = performance.eventLoopUtilization();
    const t0 = performance.now();
    for (let i = 0; i < n; i++) await call(gw, { raw: b, headers: DEFAULT_HEADERS });
    const e1 = performance.eventLoopUtilization(e0);
    return { ms: (performance.now() - t0) / n, busy: e1.active / n };
  };
  anth.reset(); prov.reset();
  const fwd = await measure("claude-opus-5", 5);
  const cus = await measure("claude-deepseek-flash", 5);
  console.log("  info 2 MB body, per request (gateway + stubs + client in one loop): forward " + fwd.ms.toFixed(1) + " ms wall / " +
    fwd.busy.toFixed(1) + " ms busy; custom route " + cus.ms.toFixed(1) + " ms wall / " + cus.busy.toFixed(1) + " ms busy");
  ok(anth.calls.length === 6 && anth.calls[5].body.length > 2 * 1024 * 1024 && prov.calls.length === 6, "2 MB bodies go through both paths intact");
  await gw.stop();
}

// =====================================================================================
// Review fix round: each case below failed against the first version of the module
// =====================================================================================

// --- A: every spelling of a custom id is ours; a body naming model twice is refused ----
{
  const gw = await mk(CONFIG);
  anth.reset(); prov.reset();
  const spellings = ["claude-deepseek-flash[1m][1m]", "claude-deepseek-flash[foo-bar]", "claude-deepseek-flash[1m] ",
    " claude-deepseek-flash", "Claude-DeepSeek-Flash", "CLAUDE-DEEPSEEK-FLASH[1M]"];
  for (const model of spellings) await msg(gw, { model, max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  const escaped = '{"model":"claude-\\u0064eepseek-flash","max_tokens":10,"messages":[{"role":"user","content":"x"}]}';
  const re = await call(gw, { body: escaped });
  ok(anth.calls.length === 0 && prov.calls.length === spellings.length + 1 && re.status === 200 &&
     prov.calls.every((c) => c.json().model === "deepseek-flash"),
     "[1m][1m], [foo-bar], trailing or leading spaces, other letter case and JSON escapes all route to the provider, none reaches Anthropic");
  const dupA = '{"model":"claude-deepseek-flash","max_tokens":10,"messages":[],"model":"claude-opus-5"}';
  const dupB = '{"model":"claude-opus-5","max_tokens":10,"messages":[],"model":"claude-deepseek-flash"}';
  const dupE = '{"model":"claude-opus-5","messages":[],"mod\\u0065l":"claude-opus-5"}';
  const ra = await call(gw, { body: dupA }), rb = await call(gw, { body: dupB }), rc = await call(gw, { body: dupE });
  ok(ra.status === 400 && rb.status === 400 && rc.status === 400 && /more than once/.test(ra.json().error.message) &&
     anth.calls.length === 0 && prov.calls.length === spellings.length + 1,
     "a body with two top-level model keys (either order, one spelled with an escape) is refused, not forwarded");
  const nested = '{"model":"claude-opus-5","max_tokens":10,"messages":[{"role":"user","content":[{"type":"tool_use","id":"t","name":"x","input":{"model":"a","model":"b"}}]}]}';
  const rn = await call(gw, { body: nested });
  ok(rn.status === 200 && anth.calls.length === 1 && anth.calls[0].body.toString() === nested,
     "a repeated model key deeper in the conversation (tool input) is not the request's model: forwarded byte for byte");
  await gw.stop();
}

// --- B: routes unreadable before any custom id was seen: fail closed --------------------
{
  const real = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2", "claude-mythos-5-2",
    "claude-sonnet-4-20250514", "claude-3-5-haiku-20241022", "claude-opus-4-6[1m]", "claude-sonnet-4-6[1m]", "claude-opus-5"];
  for (const [name, getRoutes] of [["throws", () => { throw new Error("no config yet"); }],
    ["returns a Promise", () => Promise.resolve(CONFIG)], ["returns a string", () => "nope"], ["returns undefined", () => undefined]]) {
    const gw = await mk(getRoutes);
    anth.reset(); prov.reset();
    const r1 = await msg(gw, { model: "claude-stubby", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
    const r2 = await msg(gw, { model: "claude-deepseek-flash[1m]", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
    ok(r1.status === 400 && r2.status === 400 && anth.calls.length === 0 && /routing is unavailable/.test(r1.json().error.message),
       "getRoutes() " + name + " on a cold start: an unknown claude-* id is refused, not forwarded");
    let fwd = 0;
    for (const model of real) { const r = await msg(gw, { model, max_tokens: 10, messages: [] }); if (r.status === 200) fwd++; }
    ok(fwd === real.length && anth.calls.length === real.length, "and real Claude ids (dated, [1m], 3-5-haiku ...) still reach Anthropic: " + fwd + "/" + real.length);
    await gw.stop();
  }
  const gw = await mk(CONFIG);
  ok(real.every((id) => gw.internals.realClaudeId(gw.internals.normModel(id))) &&
     !["claude-stubby", "claude-deepseek-flash", "claude-opusx", "claude-4-x", "claude-"].some((id) => gw.internals.realClaudeId(id)),
     "the Anthropic-family guard: real ids in, everything else out");
  await gw.stop();
}

// --- C: decompression bombs, unknown and stacked encodings; oversized provider errors -----
{
  const gw = await mk(CONFIG);
  anth.reset(); prov.reset();
  const bomb = zlib.gzipSync(Buffer.alloc(65 * 1024 * 1024, 32));
  const rss0 = process.memoryUsage().rss;
  const r1 = await call(gw, { raw: bomb, headers: { "content-type": "application/json", "content-encoding": "gzip", authorization: BEARER } });
  ok(r1.status === 413 && anth.calls.length === 0, "a gzip body decoding past 64 MB is a 413 (" + bomb.length + " bytes on the wire), nothing forwarded");
  ok(process.memoryUsage().rss - rss0 < 400 * 1024 * 1024, "and decoding stopped at the cap (RSS grew " + Math.round((process.memoryUsage().rss - rss0) / 1048576) + " MB)");
  const plain = Buffer.from(JSON.stringify({ model: "claude-deepseek-flash", max_tokens: 10, messages: [] }));
  const twice = zlib.gzipSync(zlib.gzipSync(plain));
  const r2 = await call(gw, { raw: twice, headers: { "content-type": "application/json", "content-encoding": "gzip, gzip" } });
  const r3 = await call(gw, { raw: plain, headers: { "content-type": "application/json", "content-encoding": "x-unknown" } });
  ok(r2.status === 415 && r3.status === 415 && anth.calls.length === 0, "a stacked or unknown content-encoding on the Messages API is refused, not forwarded uninspected");
  prov.queue.push(reply(400, { error: { message: "x".repeat(5 * 1024 * 1024) } }));
  const r4 = await msg(gw, { model: "claude-deepseek-flash", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  ok(r4.status === 502 && r4.headers["x-should-retry"] === "false" && /error body over/.test(r4.json().error.message),
     "a provider error body over 4 MB is not buffered: a 502 without retry");
  const over = Buffer.alloc(64 * 1024 * 1024 + 1, 32);
  const r5 = await call(gw, { raw: over, headers: { "content-type": "application/json" } });
  ok(r5.status === 413 && anth.calls.length === 0, "a request body over 64 MB is a 413");
  await gw.stop();
}

// --- D: start / stop races ---------------------------------------------------------------
{
  const before = handles();
  const dir = join(WORK, "race");
  const gw = G.create({ getRoutes: () => CONFIG, upstream: anth.url, socketDir: dir, log: (l) => ALL_LOGS.push(l) });
  const socks = () => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".sock")) : []);
  const settle = (p) => Promise.race([p.then(() => "resolved", () => "rejected"), sleep(3000).then(() => "pending")]);
  const s1 = gw.start(), s2 = gw.start();
  const st12 = await Promise.all([settle(s1), settle(s2)]);
  ok(st12.join() === "resolved,resolved" && socks().length === 1 && gw.state().listening, "start(); start(): one listener, both resolve");
  const sp = await settle(gw.stop());
  ok(sp === "resolved" && socks().length === 0 && !gw.state().listening, "and stop() closes it, no socket file left");
  const s3 = gw.start(), p3 = gw.stop();
  const r3 = await Promise.all([settle(s3), settle(p3)]);
  await sleep(50);
  ok(r3.join() === "rejected,resolved" && socks().length === 0 && !gw.state().listening && JSON.stringify(gw.env()) === "{}",
     "start() then stop() without waiting: start rejects, stop resolves, nothing left listening: " + r3.join());
  const r4 = await Promise.all([settle(gw.stop()), settle(gw.stop())]);
  ok(r4.join() === "resolved,resolved", "stop(); stop(): both resolve");
  const r5 = await settle(gw.start());
  ok(r5 === "resolved" && gw.state().listening && socks().length === 1, "start() after stop() works");
  await gw.stop();
  await sleep(50);
  // Earlier blocks' connections may still be closing: no kind of handle may
  // have grown, and no listener of this gateway may be left.
  const count = (l) => l.reduce((m, k) => (m[k] = (m[k] || 0) + 1, m), {});
  const nb = count(before), na = count(handles());
  ok(Object.keys(na).every((k) => na[k] <= (nb[k] || 0)) && !na.PipeServerWrap && socks().length === 0, "no handle and no socket file leaked across the races: " + JSON.stringify(handles()) + " vs " + JSON.stringify(before));
}

// --- E: over-context false positives and nonsense numbers -------------------------------
{
  const cfg = { providers: [{ id: "llm", baseUrl: prov.url, noKey: true, models: [{ id: "small", window: 64000 }, { id: "nowin" }] }] };
  const gw = await mk(cfg);
  const pass = async (model, err, text, name) => {
    prov.queue.push(reply(400, err));
    const r = await msg(gw, { model, max_tokens: 32000, messages: [{ role: "user", content: text }] });
    ok(r.status === 400 && r.text === JSON.stringify(err), name + ": passed on unchanged");
  };
  await pass("claude-small", { error: { message: "This model's maximum context length is 32768 tokens. However, you requested 32000 output tokens and your prompt contains at least 769 input tokens, for a total of at least 32769 tokens." } }, "short",
    "vLLM's max_tokens overflow (output tokens) is not a prompt overflow");
  await pass("claude-nowin", { error: { message: "the request exceeds the available context size", n_prompt_tokens: 5, n_ctx: -1 } }, "x", "n_ctx -1 (no usable maximum, no window)");
  await pass("claude-nowin", { error: { message: "the request exceeds the available context size", n_prompt_tokens: 1e23, n_ctx: 1e23 } }, "x", "1e23 tokens (out of range)");
  await pass("claude-nowin", { error: { message: "the request exceeds the available context size", n_prompt_tokens: 1, n_ctx: 0 } }, "x", "n_ctx 0");
  await pass("claude-small", { error: { message: "the prompt is longer than the context length currently available to the model" } }, "short prompt",
    "Ollama's wording with the estimate below the declared window (no invented N)");
  prov.queue.push(reply(400, { error: { message: "the request exceeds the available context size", n_prompt_tokens: 70000, n_ctx: 1e23 } }));
  const r = await msg(gw, { model: "claude-small", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  ok(r.json().error.message === "prompt is too long: 70000 tokens > 64000 maximum", "an out-of-range maximum falls back to the declared window: " + r.json().error.message);
  ok(gw.internals.overContextMessage("maximum context length is 32768 tokens. However, your messages resulted in 30000 tokens", 0, 0) === "",
     "a stated N not above M is not rewritten");
  await gw.stop();
}

// --- F: re-blocking never holds a stream back -----------------------------------------
{
  const gw = await mk(CONFIG);
  prov.reset();
  const body = { model: "claude-deepseek-flash", max_tokens: 10, stream: true, messages: [{ role: "user", content: "x" }] };
  const crcr = await lockstepRun(gw, prov, body, [0, 1, 2].map((k) => "event: ping\rdata: {\"type\":\"ping\",\"n\":" + k + "}\r\r"));
  ok(crcr.delivered === 3 && !crcr.stalled, "events separated by \\r\\r reach the client one by one (" + crcr.delivered + "/3)");
  const huge = "data: {\"type\":\"ping\",\"pad\":\"" + "x".repeat(1200 * 1024) + "\",\"n\":0}";
  const big = await lockstepRun(gw, prov, body, [huge, "\n\nevent: ping\ndata: {\"type\":\"ping\",\"n\":1}\n\n", "event: ping\ndata: {\"n\":2}\n\n"]);
  ok(big.delivered === 3 && !big.stalled && big.text.length > 1200 * 1024, "past 1 MB without an event boundary the stream is passed on raw (" + big.delivered + "/3)");
  const mixed = "event: content_block_start\r\ndata: {\"type\":\"content_block_start\",\"index\":0,\"content_block\":{\"type\":\"text\",\"text\":\"\"}}\r\r" +
    "event: content_block_delta\rdata: {\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"thinking_delta\",\"thinking\":\"t\"}}\r\r";
  prov.queue.push(replySse(mixed, 5));
  const rm = await msg(gw, body);
  ok(shape(rm.text) === "start0:text stop0 start1:thinking thinking1", "\\r-separated events are still re-blocked: " + shape(rm.text));
  await gw.stop();
}

// --- G: a configuration error is not a retryable network error -------------------------
{
  const cfg = clone(CONFIG); cfg.providers[0].apiKey = "sk-abcdefgh\r\nx-evil: 1";
  const gw = await mk(cfg);
  prov.reset();
  const r = await msg(gw, { model: "claude-deepseek-flash", max_tokens: 10, messages: [{ role: "user", content: "x" }] });
  ok(r.status === 400 && r.headers["x-should-retry"] === "false" && prov.calls.length === 0 && !r.text.includes("sk-abcdefgh"),
     "a key with a line break: 400 without retry, nothing sent, the key not echoed: " + r.status + " " + r.headers["x-should-retry"]);
  ok(gw.internals.isNetworkError({ code: "ECONNREFUSED" }) && gw.internals.isNetworkError({ code: "ERR_TLS_CERT_ALTNAME_INVALID" }) &&
     gw.internals.isNetworkError({ code: "DEPTH_ZERO_SELF_SIGNED_CERT" }) && !gw.internals.isNetworkError({ code: "ERR_INVALID_CHAR" }) &&
     !gw.internals.isNetworkError({ code: "ERR_INVALID_URL" }) && !gw.internals.isNetworkError(new TypeError("x")), "network errors are told from the rest");
  await gw.stop();
}

// --- H: the request target is forwarded verbatim ----------------------------------------
{
  const gw = await mk(CONFIG);
  anth.reset();
  await call(gw, { method: "GET", path: "/v1/a/../b/%2e%2e/c?x=1&y=%2F", headers: {} });
  ok(anth.calls.length === 1 && anth.calls[0].url === "/v1/a/../b/%2e%2e/c?x=1&y=%2F", "dot segments and escapes reach the upstream as written: " + (anth.calls[0] && anth.calls[0].url));
  const r = await call(gw, { method: "GET", path: "http://evil.example/x", headers: {} });
  ok(r.status === 400 && anth.calls.length === 1, "an absolute-form target is still refused");
  await gw.stop();
}

// --- I: every path naming the Messages API is inspected ----------------------------------
{
  const gw = await mk(CONFIG);
  anth.reset(); prov.reset();
  const custom = JSON.stringify({ model: "claude-deepseek-flash", max_tokens: 10, messages: [] });
  const tp = { "content-type": "text/plain", authorization: BEARER };
  const outs = [];
  outs.push(await call(gw, { path: "/v1/messages/", body: custom, headers: tp }));
  outs.push(await call(gw, { path: "/v1/messages/.", body: custom, headers: tp }));
  outs.push(await call(gw, { method: "PUT", path: "/v1/messages", body: custom, headers: tp }));
  outs.push(await call(gw, { path: "/v1/%6Dessages/batches", body: custom, headers: tp }));
  outs.push(await call(gw, { path: "/v1/messages/batches", body: { requests: [{ custom_id: "a", params: { model: "claude-opus-5" } }, { custom_id: "b", params: { model: "Claude-DeepSeek-Flash[1m]" } }] } }));
  outs.push(await call(gw, { path: "/v1/messages/batches", body: '{"requests":[{"custom_id":"a","params":{"model":"claude-deepseek-flash","model":"claude-opus-5"}}]}' }));
  outs.push(await call(gw, { path: "/v1/messages", body: "not json, but naming claude-deepseek-flash", headers: tp }));
  ok(outs.every((o) => o.status === 400) && anth.calls.length === 0 && prov.calls.length === 0,
     "trailing slash, dot segment, PUT, an escaped path, a batch's params.model (plain or twice) and an unparseable body naming a custom id: all refused: " + outs.map((o) => o.status).join(","));
  const okBatch = await call(gw, { path: "/v1/messages/batches", body: { requests: [{ custom_id: "a", params: { model: "claude-opus-5", max_tokens: 1, messages: [] } }] } });
  const okText = await call(gw, { path: "/v1/messages/", body: "plain text without any of our ids", headers: tp });
  ok(okBatch.status === 200 && okText.status === 400 && anth.calls.length === 1,
     "a Claude batch on such a path is forwarded; an unparseable body there is refused even without one of our ids");
  await gw.stop();
}

// --- J: one value changed by text surgery; busy agents survive env churn -----------------
{
  const gw = await mk(CONFIG);
  anth.reset();
  const raw = '{"model":"claude-opus-5","max_tokens":10,"n":12345678901234567890,"f":1.0,"diagnostics":{"x":1,"previous_message_id":"gen-abc"},"messages":[]}';
  await call(gw, { body: raw });
  ok(anth.calls[0].body.toString() === raw.replace('"gen-abc"', "null"), "a foreign previous_message_id becomes null and nothing else changes (2^64-sized integers, 1.0 kept): " + anth.calls[0].body.toString());
  const gz = zlib.gzipSync(Buffer.from(raw));
  await call(gw, { raw: gz, headers: { "content-type": "application/json", "content-encoding": "gzip", authorization: BEARER } });
  const c = anth.calls[1];
  ok(!("content-encoding" in c.headers) && c.headers["content-length"] === String(c.body.length) && c.body.toString() === raw.replace('"gen-abc"', "null"),
     "a gzip request with a foreign previous_message_id is sent decoded, content-encoding dropped, content-length matching");
  await gw.stop();
  // A request in flight while the env changes more than 8 times.
  let n = 0, release;
  const held = new Promise((r) => { release = r; });
  const g2 = await mk(CONFIG, { env: () => ({ NODE_EXTRA_CA_CERTS: "/nonexistent/ca-" + (n++) + ".pem" }) });
  anth.reset();
  anth.when('"held-request"', async (req, res) => { await held; reply(200, { held: true })(req, res); });
  const slow = msg(g2, { model: "claude-opus-5", max_tokens: 10, messages: [], metadata: { user_id: "held-request" } });
  for (let i = 0; i < 300 && !anth.calls.some((c) => c.body.includes("held-request")); i++) await sleep(10);
  for (let i = 0; i < 12; i++) await msg(g2, { model: "claude-opus-5", max_tokens: 10, messages: [] });
  release();
  const rs = await slow;
  ok(rs.status === 200 && rs.json().held === true, "a request in flight survives more than 8 env variants (its agent is not destroyed): " + rs.status);
  ok(g2.internals.agentCount() <= 9, "and idle agents are dropped: " + g2.internals.agentCount());
  await g2.stop();
}

// --- L and M: the TCP listener -------------------------------------------------------------
{
  const logs = [];
  const gw = G.create({ getRoutes: () => clone(CONFIG), upstream: anth.url, transport: "tcp", log: (l) => { logs.push(l); ALL_LOGS.push(l); }, selftest: true });
  await gw.start();
  const a = gw.internals.serverAddress();
  ok(a && a.address === "127.0.0.1" && a.family === "IPv4" && gw.state().address.port === a.port, "transport tcp on Linux binds 127.0.0.1 (the real server address)");
  const e = gw.env(), secret = e.ANTHROPIC_BASE_URL.split("/").pop();
  ok(/^[0-9a-f]{64}$/.test(secret) && gw.noProxy() === "127.0.0.1" && !("ANTHROPIC_UNIX_SOCKET" in e), "env() and noProxy() follow the transport, not the platform");
  const port = a.port;
  const raw = (lines) => new Promise((resolve) => {
    const s = net.connect(port, "127.0.0.1", () => s.write(lines));
    let got = "";
    s.on("data", (d) => { got += d; if (/\r\n\r\n/.test(got)) { s.destroy(); resolve(got); } });
    s.on("error", () => resolve(got));
    setTimeout(() => { s.destroy(); resolve(got || "timeout"); }, 2000);
  });
  anth.reset();
  const host = await raw("POST /" + secret + "/v1/messages HTTP/1.1\r\nHost: evil.example:" + port + "\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{}");
  const orig = await raw("POST /" + secret + "/v1/messages HTTP/1.1\r\nHost: 127.0.0.1:" + port + "\r\nOrigin: http://evil.example\r\nContent-Type: application/json\r\nContent-Length: 50000000\r\n\r\n{\"model\":");
  const nos = await raw("POST /QQPATHMARKERQQ/v1/messages HTTP/1.1\r\nHost: 127.0.0.1:" + port + "\r\nContent-Length: 50000000\r\n\r\n{");
  ok(/^HTTP\/1\.1 403/.test(host) && /^HTTP\/1\.1 403/.test(orig) && /^HTTP\/1\.1 403/.test(nos) && anth.calls.length === 0,
     "403 for another Host (DNS rebinding), for an Origin header, and without the secret - answered before the 50 MB body was sent");
  ok(logs.every((l) => !l.includes(secret) && !l.includes("QQPATHMARKERQQ")), "neither the secret nor a request path is logged");
  const r = await call(gw, { body: { model: "claude-opus-5", messages: [] } });
  ok(r.status === 200 && anth.calls.length === 1, "with the secret and its own Host it serves");
  const seen = new Set([secret]);
  for (let i = 0; i < 8; i++) { await gw.stop(); await gw.start(); seen.add(gw.env().ANTHROPIC_BASE_URL.split("/").pop()); }
  const hexChars = new Set([...seen].join(""));
  ok(seen.size === 9 && hexChars.size === 16, "a fresh random secret per start (9 distinct, all 16 hex digits in use)");
  await gw.stop();
  const ux = G.create({ getRoutes: () => CONFIG, socketDir: join(WORK, "ux"), platform: "win32", transport: "unix", selftest: true, log: () => {} });
  await ux.start();
  ok(typeof ux.internals.serverAddress() === "string" && "ANTHROPIC_UNIX_SOCKET" in ux.env() && ux.noProxy() === "", "transport unix on win32: a socket file, no TCP listener");
  await ux.stop();
  const def = await mk(CONFIG);
  ok(typeof def.internals.serverAddress() === "string", "the Linux default is a socket file: no TCP listener");
  await def.stop();
}

// --- P: unix mode ignores Host; its base URL never resolves ------------------------------
{
  const gw = await mk(CONFIG);
  anth.reset(); prov.reset();
  ok(gw.env().ANTHROPIC_BASE_URL === "http://cm-gateway.invalid", "unix transport: ANTHROPIC_BASE_URL is http://cm-gateway.invalid");
  const H = Object.assign({}, DEFAULT_HEADERS, { host: "cm-gateway.invalid" });
  const r1 = await msg(gw, { model: "claude-opus-5", max_tokens: 10, messages: [] }, { headers: H });
  const r2 = await msg(gw, { model: "claude-deepseek-flash", max_tokens: 10, messages: [{ role: "user", content: "x" }] }, { headers: H });
  const r3 = await msg(gw, { model: "claude-opus-5", max_tokens: 10, messages: [] }, { headers: Object.assign({}, DEFAULT_HEADERS, { host: "anything.example:9" }) });
  ok(r1.status === 200 && r2.status === 200 && r3.status === 200 && anth.calls.length === 2 && prov.calls.length === 1 &&
     anth.calls[0].headers.host === "127.0.0.1:" + anth.port,
     "unix transport: requests with Host cm-gateway.invalid (or any other) are served; the upstream gets its own Host");
  await gw.stop();
  const tcp = G.create({ getRoutes: () => CONFIG, upstream: anth.url, transport: "tcp", log: () => {} });
  await tcp.start();
  const url = new URL(tcp.env().ANTHROPIC_BASE_URL);
  const t4 = await call(tcp, { body: { model: "claude-opus-5", messages: [] }, headers: Object.assign({}, DEFAULT_HEADERS, { host: "cm-gateway.invalid" }) });
  const t5 = await call(tcp, { body: { model: "claude-opus-5", messages: [] } });
  ok(url.hostname === "127.0.0.1" && t4.status === 403 && t5.status === 200, "tcp transport: base URL on 127.0.0.1; a wrong Host is refused, its own is served");
  await tcp.stop();
}

// --- N: remaining gaps -------------------------------------------------------------------
{
  const gw = await mk(CONFIG);
  anth.reset();
  await call(gw, { body: { model: "claude-opus-5", messages: [] }, headers: { "content-type": "application/json", authorization: BEARER,
    connection: "keep-alive, X-Hop-Only", "x-hop-only": "1", "keep-alive": "timeout=5", te: "trailers", "proxy-authorization": "Basic eDp5",
    "proxy-connection": "keep-alive", "x-end-to-end": "kept" } });
  const h = anth.calls[0].headers;
  ok(!("x-hop-only" in h) && !("keep-alive" in h) && !("te" in h) && !("proxy-authorization" in h) && !("proxy-connection" in h) &&
     h["x-end-to-end"] === "kept" && h.authorization === BEARER, "hop-by-hop headers (and those named in Connection), Proxy-Authorization do not reach the upstream");
  await gw.stop();
  const kl = { providers: [{ id: "anthropic", baseUrl: prov.url, apiKey: "", noKey: true, native: true, models: [{ id: "claude-opus-5-5", alias: "claude-local-opus" }] },
    { id: "str", baseUrl: prov.url + "/str", apiKey: "", noKey: "true", models: [{ id: "str-model" }] }] };
  const g2 = await mk(kl);
  prov.reset();
  await msg(g2, { model: "claude-local-opus", max_tokens: 10, messages: [] }, { headers: Object.assign({}, DEFAULT_HEADERS) });
  ok(prov.calls.length === 1 && !("x-api-key" in prov.calls[0].headers) && !("authorization" in prov.calls[0].headers),
     "native + keyless: neither x-api-key (not even the CLI's own) nor Authorization");
  const rs = await msg(g2, { model: "claude-str-model", max_tokens: 10, messages: [] });
  ok(rs.status === 400 && /no API key/.test(rs.json().error.message) && prov.calls.length === 1, "noKey given as the string \"true\" still refuses");
  // A client abort before the provider answers ends the provider request.
  let closed = false;
  prov.queue.push((req, res) => { res.on("close", () => { closed = true; }); });
  await new Promise((resolve) => {
    const t = target(g2);
    const cfgB = JSON.stringify({ model: "claude-local-opus", max_tokens: 10, messages: [] });
    const rq = http.request({ socketPath: t.socketPath, method: "POST", path: "/v1/messages", agent: false,
      headers: { "content-type": "application/json", "content-length": Buffer.byteLength(cfgB) } }, () => {});
    rq.on("error", () => {});
    rq.end(cfgB);
    setTimeout(() => { rq.destroy(); resolve(); }, 150);
  });
  for (let i = 0; i < 50 && !closed; i++) await sleep(10);
  ok(closed, "a client abort before the provider answered closes the provider request");
  await g2.stop();
}

// --- O: a pooled connection the provider closed is retried once -------------------------
{
  const perSocket = new WeakMap();
  let resets = 0, seen = 0;
  const flaky = http.createServer((req, res) => {
    const n = (perSocket.get(req.socket) || 0) + 1;
    perSocket.set(req.socket, n);
    req.resume();
    req.on("end", () => {
      seen++;
      if (n === 2 && resets === 0) { resets++; req.socket.destroy(); return; }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: "ok", usage: { input_tokens: 1 } }));
    });
  });
  flaky.keepAliveTimeout = 60000;
  await new Promise((r) => flaky.listen(0, "127.0.0.1", r));
  const cfg = { providers: [{ id: "flaky", baseUrl: "http://127.0.0.1:" + flaky.address().port, apiKey: "sk-flaky-123", models: [{ id: "f" }] }] };
  const gw = await mk(cfg);
  const a1 = await msg(gw, { model: "claude-f", max_tokens: 10, messages: [] });
  const a2 = await msg(gw, { model: "claude-f", max_tokens: 10, messages: [] });
  ok(a1.status === 200 && a2.status === 200 && resets === 1 && seen === 3,
     "a reused keep-alive connection reset by the provider is retried once on a new one: " + a1.status + "," + a2.status + " resets=" + resets + " seen=" + seen);
  await gw.stop();
  flaky.closeAllConnections(); await new Promise((r) => flaky.close(r));
}

// --- no log line ever carries the login or a provider key ------------------------------------
{
  const secrets = ["sk-ant-oauth-secret", "sk-test-1234567890", "sk-test-0987654321", "sk-ant-api-1234567890", "sk-test-relay", "sk-test-or", "sk-tls-12345678", "should-not-leak"];
  const bad = ALL_LOGS.filter((l) => secrets.some((s) => l.includes(s)));
  ok(ALL_LOGS.length > 50 && bad.length === 0, "none of " + ALL_LOGS.length + " log lines contains the bearer token or a provider key" + (bad.length ? ": " + bad[0] : ""));
}

await anth.close(); await prov.close();
rmSync(WORK, { recursive: true, force: true });
await sleep(50);
{
  const left = handles();
  ok(JSON.stringify(left) === JSON.stringify(HANDLES_AT_START), "no server or socket handle is left open (the process could exit by itself): " + JSON.stringify(left));
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
