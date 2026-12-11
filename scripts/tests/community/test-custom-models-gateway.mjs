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
  const r2 = await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100, messages: [{ role: "user", content: "b" }] });
  ok(prov.calls.length === 2 && r2.status === 400 && /again/.test(r2.text), "a cause already dropped is not retried again (bounded); the provider's 400 reaches the CLI");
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
  await msg(gw, { model: "claude-deepseek-flash", max_tokens: 100, output_config: { effort: "high" }, messages: [{ role: "user", content: "turn1" }] },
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
  await pass("claude-small", { error: { message: "This model's maximum context length is 65536 tokens. However, you requested 200000 tokens (1000 in the messages, 199000 in the completion). Please reduce the length of the messages or completion." } }, "short",
    "an overflow caused by the requested completion (max_tokens) is not rewritten into a prompt overflow");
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
