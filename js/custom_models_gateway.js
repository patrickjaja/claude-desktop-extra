/*
 * custom_models_gateway.js - the routing half of the custom models feature,
 * hosted by the app's main process: since CLI 2.1.339 the Claude Code
 * binary loads no external JS (BUN_OPTIONS, bunfig.toml are trimmed out), so
 * the routing cannot run inside the CLI.
 *
 * How it is reached: the app adds to the environment of every local Code
 * session (see env() below)
 *   ANTHROPIC_UNIX_SOCKET=<socket>   the CLI talks plain HTTP over this socket
 *   ANTHROPIC_BASE_URL=http://cm-gateway.invalid
 *   _CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL=1   keeps the CLI's first-party
 *                                    request shape (betas, headers, caching)
 * The CLI then sends its Messages API requests (POST /v1/messages?beta=true,
 * /v1/messages/count_tokens) here, with the user's claude.ai OAuth token in
 * Authorization. A request for one of the configured custom models is sent to
 * its provider with the provider's key (never the OAuth token); a request for
 * a custom id that is no longer configured is refused; everything else is
 * forwarded unchanged to the fixed upstream origin (https://api.anthropic.com).
 *
 * Interface (one global, defined on the last line of this file):
 *   globalThis.__cdbCmGateway.create(opts) -> gateway
 *   opts:
 *     getRoutes()     -> routes WITH keys, called once per inspected request
 *                        (shape below); keys are never cached beyond the request
 *     upstream        fixed origin for the forward hop, default
 *                     "https://api.anthropic.com"; never taken from a request
 *     socketDir       POSIX: directory for the socket (created 0700, refused
 *                     when it is group/other accessible or owned by another uid)
 *     platform        default process.platform; "win32" selects 127.0.0.1 TCP
 *                     with a secret first path segment
 *     log(line)       one-line diagnostics, WITHOUT timestamp (the caller adds
 *                     it); never carries a header, the OAuth token or a key
 *     env             object, or function returning one, with the proxy / CA
 *                     variables the forward and provider hops honour:
 *                     HTTPS_PROXY, HTTP_PROXY, NO_PROXY (and lower-case),
 *                     NODE_EXTRA_CA_CERTS
 *     certificates    optional: function(kind) -> PEM list, kind "default" or
 *                     "system" (tests; default tls.getCACertificates)
 *     requestUpstream optional transport seam: function(url: URL, { method,
 *                     headers, hop: "upstream"|"provider" }) -> a Node
 *                     http.ClientRequest (or compatible: emits "response" with
 *                     an http.IncomingMessage and "error", has end/destroy)
 *     debug           true: a line per forwarded Messages request as well
 *     selftest        true: the instance carries `internals` (pure functions)
 *   gateway:
 *     start()  -> Promise, resolves when listening, rejects otherwise
 *     stop()   -> Promise, closes the listener and every open stream, unlinks
 *                 the socket
 *     state()  -> { listening, error, socketPath | address, forwarded, routed, refused }
 *     env()    -> {} unless listening; unix transport: ANTHROPIC_UNIX_SOCKET,
 *                 ANTHROPIC_BASE_URL http://cm-gateway.invalid (see UNIX_BASE_URL)
 *                 and _CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL=1; tcp transport
 *                 (default on win32, opts.transport "tcp" elsewhere):
 *                 ANTHROPIC_BASE_URL http://127.0.0.1:<port>/<secret> + the
 *                 first-party switch
 *     noProxy() -> "" or, win32 while listening, "127.0.0.1": the host the
 *                 caller must add to NO_PROXY / no_proxy of the session env
 *
 * Reach, by design: every program running inside a routed session (the
 * CLI's Bash tool commands, hooks, MCP servers) inherits the socket path, or
 * in tcp mode the base URL with its secret, and can use the relay - and so
 * the user's configured providers, by naming a custom id. That is the same
 * user who can read the key file; the gateway does not try to tell the CLI
 * from its children. The OAuth token is not handed out by the gateway: it
 * only ever forwards the one a request carries.
 *
 * getRoutes() shape (what routesPayload() in js/custom_models_main.js builds,
 * plus noKey / window / retired):
 *   {
 *     webSearch?: "claude-<alias>" | "<model id>" | "claude-opus-5...",  app-wide
 *     retired?: ["claude-<alias>", ...],   optional: aliases no longer configured
 *     aliasHistoryLost?: true,             the app lost that list: refuse every
 *                                          claude-* id neither configured nor Claude's
 *     providers: [{
 *       id, baseUrl,                       baseUrl without /v1, http(s)
 *       apiKey?: string,                   resolved key, "" when none
 *       noKey?: true,                      the endpoint needs no key
 *       native?: true,                     Anthropic's own API on an API key
 *       headers?: { name: value },  sessionHeader?: string,  userAgent?: string,
 *       stripBillingHeader?: true,  effort?: [levels],  effortMap?: { level: value },
 *       webSearch?: string,                legacy per-provider web-search model
 *       models: [{ id, alias?, vision?, thinking?, webSearch?, window?: number }]
 *     }]
 *   }
 */
"use strict";
(function () {
  var http = require("http");
  var https = require("https");
  var fs = require("fs");
  var pathMod = require("path");
  var crypto = require("crypto");
  var tls = require("tls");
  var zlib = require("zlib");
  var streamMod = require("stream");
  var StringDecoder = require("string_decoder").StringDecoder;

  var PREFIX = "claude-";
  function exposedId(id) { return id.indexOf(PREFIX) === 0 ? id : PREFIX + id; }
  // Anthropic's own model ids are never routed, whatever the routes say: they
  // belong to the subscription (the app refuses them as custom models too).
  // The guard, on a normalised id (normModel): "claude-" followed by one of
  // opus, sonnet, haiku, fable, mythos, instant and then "-" or the end
  // (claude-opus-5-5, claude-sonnet-4-20250514), or "claude-" followed by 1, 2
  // or 3 and then ".", "-" or the end (claude-3-5-haiku-20241022, claude-2.1).
  var ANTHROPIC_FAMILY_RE = /^claude-(?:opus|sonnet|haiku|fable|mythos|instant)(?:-|$)|^claude-[1-3](?:[.-]|$)/;
  // How an id the CLI sends is compared with ours: trimmed, every trailing
  // [...] group removed ([1m], [1m][1m], [foo-bar], with spaces between),
  // lower-cased.
  function normModel(s) {
    s = String(s).trim();
    for (;;) {
      var t = s.replace(/\[[^\[\]]*\]$/, "").trim();
      if (t === s) break;
      s = t;
    }
    return s.toLowerCase();
  }
  function realClaudeId(norm) { return ANTHROPIC_FAMILY_RE.test(norm); }
  var DEFAULT_UPSTREAM = "https://api.anthropic.com";
  // The base URL a session gets in unix mode. The CLI sends over the socket
  // and never resolves it; its children (Bash tool commands, hooks, MCP
  // servers) inherit the variable but not the socket handling of the CLI. A
  // .invalid name never resolves (RFC 6761), so a script reading it with
  // its own API key fails at DNS and sends nothing - with http://localhost
  // it would send the key in plain HTTP to whatever owns local port 80.
  // In unix mode the gateway never looks at the Host header.
  var UNIX_BASE_URL = "http://cm-gateway.invalid";
  var SOCKET_PATH_MAX = 100;
  var BODY_MAX = 64 * 1024 * 1024;
  var ERROR_BODY_MAX = 4 * 1024 * 1024;
  var USAGE_JSON_MAX = 4 * 1024 * 1024;

  // Hop-by-hop headers (RFC 9110 7.6.1) plus the ones this hop owns.
  var HOP = Object.assign(Object.create(null), {
    connection: 1, "keep-alive": 1, "proxy-connection": 1, "proxy-authorization": 1, "proxy-authenticate": 1,
    te: 1, trailer: 1, "transfer-encoding": 1, upgrade: 1, host: 1, expect: 1
  });
  function hopSet(headers) {
    var set = Object.assign(Object.create(null), HOP);
    var c = headers && headers.connection;
    if (typeof c === "string") c.split(",").forEach(function (t) { t = t.trim().toLowerCase(); if (t) set[t] = 1; });
    return set;
  }

  // ---- routes ---------------------------------------------------------------
  // alias (what the CLI sends) -> { provider, model }, plus the web-search
  // target. `known` (per gateway) collects every alias ever configured: a
  // request for one that is gone is refused instead of reaching Anthropic.
  function buildRoutes(cfg, known) {
    cfg = cfg && typeof cfg === "object" ? cfg : { providers: [] };
    var routes = new Map();
    var providers = Array.isArray(cfg.providers) ? cfg.providers : [];
    providers.forEach(function (p) {
      if (!p || typeof p !== "object" || !Array.isArray(p.models)) return;
      p.models.forEach(function (m) {
        if (!m || typeof m.id !== "string" || !m.id.trim()) return;
        var alias = normModel(typeof m.alias === "string" && m.alias.indexOf(PREFIX) === 0 ? m.alias : exposedId(m.id.trim()));
        if (realClaudeId(alias)) return;
        if (!routes.has(alias)) routes.set(alias, { provider: p, model: m });
        if (known) known.set(alias, m.id.trim());
      });
    });
    if (known && Array.isArray(cfg.retired)) {
      cfg.retired.forEach(function (a) {
        if (typeof a !== "string" || !a.trim()) return;
        a = normModel(exposedId(a.trim()));
        if (!realClaudeId(a) && !known.has(a)) known.set(a, a);
      });
    }
    // The CLI's web-search sub-request can be handed to one of the custom
    // models (a route) or to an Anthropic model (a model name substituted).
    var webSearchRoute = null, webSearchAnthropic = "";
    if (typeof cfg.webSearch === "string" && cfg.webSearch.trim()) {
      var wsWant = cfg.webSearch.trim().replace(/\[\w+\]$/, "");
      webSearchRoute = routes.get(normModel(exposedId(wsWant))) || null;
      // An Anthropic model for the search - never one of our own ids (a
      // configured or retired alias, after normalisation): the search would
      // go to Anthropic under that name with the user's login. Without the
      // alias history, only a real Claude id.
      var wsNorm = normModel(wsWant);
      var ours = (known && known.has(wsNorm)) || (Array.isArray(cfg.retired) && cfg.retired.some(function (a) {
        return typeof a === "string" && normModel(exposedId(a.trim())) === wsNorm;
      }));
      if (!webSearchRoute && /^claude-[a-z0-9][a-z0-9.-]{0,60}$/.test(wsWant) && !ours &&
          (cfg.aliasHistoryLost !== true || realClaudeId(wsNorm))) webSearchAnthropic = wsWant;
    }
    if (!webSearchRoute && !webSearchAnthropic) providers.some(function (p) {
      if (!p || typeof p.webSearch !== "string") return false;
      var r = routes.get(normModel(exposedId(p.webSearch.trim())));
      if (r && r.provider === p) { webSearchRoute = r; return true; }
      return false;
    });
    return { routes: routes, webSearchRoute: webSearchRoute, webSearchAnthropic: webSearchAnthropic };
  }
  function describeRoutes(rs) {
    var names = [];
    rs.routes.forEach(function (r, alias) { names.push(alias + " -> " + r.provider.id + "/" + r.model.id); });
    return (names.length ? names.join(", ") : "no custom model") + (rs.webSearchRoute ? "; web search -> " + rs.webSearchRoute.model.id
      : (rs.webSearchAnthropic ? "; web search -> " + rs.webSearchAnthropic + " (Anthropic)" : ""));
  }

  function providerBase(p) { return String(p.baseUrl || "").replace(/\/+$/, ""); }
  // A key of a provider marked noKey that is shorter than 8 characters is
  // no key (not sent); for any other provider the 8-character rule refuses.
  function keyOf(p) {
    var k = typeof p.apiKey === "string" ? p.apiKey.trim() : "";
    return p.noKey === true && k.length < 8 ? "" : k;
  }
  // The panel's rule: at least 8 characters. A provider marked noKey needs none.
  function providerKeyOk(p) { return keyOf(p).length >= 8; }
  function isWebSearchSubRequest(body) {
    return Array.isArray(body.tools) && body.tools.length === 1 && body.tools[0] &&
      /^web_search/.test(body.tools[0].type || "");
  }

  // ---- request sanitising -------------------------------------------------------
  // The target is an Anthropic-COMPATIBLE endpoint, not Anthropic: only the
  // documented subset of the Messages API is forwarded.
  function textBlock(text) { return { type: "text", text: text }; }

  function cleanBlock(b, m, stripThinking) {
    if (typeof b === "string") return [textBlock(b)];
    if (!b || typeof b !== "object") return [];
    switch (b.type) {
      case "text":
        return typeof b.text === "string" && b.text.length ? [textBlock(b.text)] : [];
      case "image":
        if (m.vision !== false) return [{ type: "image", source: b.source }];
        return [textBlock("[image omitted: " + m.id + " has no vision]")];
      case "tool_use":
        return [{ type: "tool_use", id: b.id, name: b.name, input: b.input == null ? {} : b.input }];
      case "tool_result": {
        var out = { type: "tool_result", tool_use_id: b.tool_use_id };
        if (b.is_error) out.is_error = true;
        if (typeof b.content === "string") out.content = b.content;
        else if (Array.isArray(b.content)) {
          var c = [];
          b.content.forEach(function (x) { c.push.apply(c, cleanBlock(x, m, stripThinking)); });
          out.content = c.length ? c : "";
        }
        return [out];
      }
      case "thinking":
        return stripThinking ? [] : [b];
      case "redacted_thinking":
        return [];
      case "document": {
        var src = b.source || {};
        if (src.type === "text" && typeof src.data === "string") return [textBlock(src.data)];
        return [textBlock("[document omitted: " + (b.title || src.media_type || "unsupported") + "]")];
      }
      case "server_tool_use":
      case "web_search_tool_result":
        return [b];
      default:
        return [];
    }
  }

  function cleanMessages(messages, m, stripThinking) {
    if (!Array.isArray(messages)) return [];
    var out = [];
    messages.forEach(function (msg) {
      if (!msg || typeof msg !== "object") return;
      var content = msg.content;
      if (typeof content === "string") content = [textBlock(content)];
      else if (Array.isArray(content)) {
        var flat = [];
        content.forEach(function (b) { flat.push.apply(flat, cleanBlock(b, m, stripThinking)); });
        content = flat;
      } else content = [];
      // Mid-conversation system messages are folded into user text.
      var role = msg.role === "assistant" ? "assistant" : "user";
      if (msg.role === "system") {
        content = content.map(function (b) { return b.type === "text" ? textBlock("[system] " + b.text) : b; });
      }
      if (!content.length) content = [textBlock("(untransferable content omitted)")];
      var prev = out[out.length - 1];
      if (prev && prev.role === role) prev.content.push.apply(prev.content, content);
      else out.push({ role: role, content: content });
    });
    return out;
  }

  // App effort (low..max) -> provider effort (docs/custom-models.md). An explicit provider list maps to the nearest
  // listed level above; without one, DeepSeek's convention; effortMap overlays.
  var EFFORT_ORDER = ["low", "medium", "high", "xhigh", "max"];
  var EFFORT_DEFAULT = { low: "low", medium: "high", high: "high", xhigh: "max", max: "max" };
  function effortTable(p, fallback) {
    var base = fallback || EFFORT_DEFAULT;
    var listed = Array.isArray(p.effort) ? EFFORT_ORDER.filter(function (l) { return p.effort.indexOf(l) !== -1; }) : [];
    if (listed.length) {
      base = {};
      EFFORT_ORDER.forEach(function (l, i) {
        var up = listed.filter(function (x) { return EFFORT_ORDER.indexOf(x) >= i; });
        base[l] = up.length ? up[0] : listed[listed.length - 1];
      });
    }
    return p.effortMap && typeof p.effortMap === "object" ? Object.assign({}, base, p.effortMap) : base;
  }
  var MIN_THINKING_BUDGET = 1024;
  var MAX_THINKING_BUDGET = 16000;
  // The CLI's model check sends max_tokens: 1; some upstreams refuse < 16.
  var MIN_MAX_TOKENS = 16;

  function effortRefused(text) {
    return /effort/i.test(text) && !/thinking options type cannot be disabled/i.test(text);
  }

  var WEB_SEARCH_KEYS = ["max_uses", "allowed_domains", "blocked_domains", "user_location"];

  // Tool schema `pattern`s made portable for stricter regex engines:
  // \0 -> \x00, [\b] -> [\x08], [^] -> [\s\S].
  function portableRegex(src) {
    var out = "", inClass = false;
    for (var i = 0; i < src.length; i++) {
      var c = src[i];
      if (c === "\\" && i + 1 < src.length) {
        var n = src[i + 1];
        if (n === "0" && !/[0-9]/.test(src[i + 2] || "")) out += "\\x00";
        else if (n === "b" && inClass) out += "\\x08";
        else out += c + n;
        i++;
        continue;
      }
      if (!inClass && c === "[") {
        if (src.slice(i, i + 3) === "[^]") { out += "[\\s\\S]"; i += 2; continue; }
        inClass = true;
      } else if (inClass && c === "]") inClass = false;
      out += c;
    }
    return out;
  }
  var SCHEMA_DATA_KEYS = { "default": 1, "const": 1, "enum": 1, "examples": 1 };
  function portableSchema(v) {
    if (Array.isArray(v)) return v.map(portableSchema);
    if (!v || typeof v !== "object") return v;
    var o = Object.create(null);
    Object.keys(v).forEach(function (k) {
      var x = v[k];
      if (SCHEMA_DATA_KEYS[k] === 1) o[k] = x;
      else if (k === "pattern" && typeof x === "string") o[k] = portableRegex(x);
      else if (k === "patternProperties" && x && typeof x === "object" && !Array.isArray(x)) {
        o[k] = Object.create(null);
        Object.keys(x).forEach(function (re) { o[k][portableRegex(re)] = portableSchema(x[re]); });
      } else o[k] = portableSchema(x);
    });
    return o;
  }

  // Claude models whose Messages API takes adaptive thinking + effort instead
  // of budget_tokens (bare or gateway-prefixed/dotted/tagged ids).
  function adaptiveClaude(rawId) {
    var s = String(rawId || "").toLowerCase().trim().replace(/\[[12]m\]$/, "");
    var slash = s.lastIndexOf("/");
    if (slash !== -1) s = s.slice(slash + 1);
    var br = /^(?:[a-z0-9-]+\.)?anthropic\.(claude-.*?)(?::\d+)?$/.exec(s);
    if (br) s = br[1];
    s = s.replace(/(claude-[a-z]+-\d{1,2})\.(?=\d)/, "$1-");
    if (/^claude-mythos-preview(?:$|[-@:])/.test(s)) return { rejectsDisabled: false, xhigh: false };
    var m = /^claude-(haiku|sonnet|opus|fable|mythos)-(\d{1,2})(?!\d)(?:-(\d{1,2})(?!\d))?(?:$|[-@:])/.exec(s);
    if (!m) return null;
    var fam = m[1], maj = parseInt(m[2], 10), min = m[3] ? parseInt(m[3], 10) : 0;
    if (maj < 4) return null;
    if ((fam === "opus" || fam === "sonnet") && maj === 4 && min <= 5) return null;
    if ((fam === "haiku" || fam === "fable" || fam === "mythos") && maj < 5) return null;
    return {
      rejectsDisabled: fam === "fable" || fam === "mythos" || fam === "haiku" || maj > 5 || (maj === 5 && min > 0),
      xhigh: !((fam === "opus" || fam === "sonnet") && maj === 4 && min === 6)
    };
  }

  function sanitize(body, route, opts) {
    var m = route.model, p = route.provider;
    var out = { model: m.id };
    ["max_tokens", "stream", "temperature", "top_p", "stop_sequences"].forEach(function (k) {
      if (body[k] !== undefined) out[k] = body[k];
    });
    if (typeof out.max_tokens === "number" && out.max_tokens < MIN_MAX_TOKENS) out.max_tokens = MIN_MAX_TOKENS;
    if (typeof body.system === "string") out.system = body.system;
    else if (Array.isArray(body.system)) {
      var sys = body.system.filter(function (b) {
        return b && b.type === "text" && typeof b.text === "string" &&
          !(p.stripBillingHeader === true && b.text.indexOf("x-anthropic-billing-header:") === 0);
      }).map(function (b) { return textBlock(b.text); });
      if (sys.length) out.system = sys;
    }
    out.messages = cleanMessages(body.messages, m, opts.stripThinking);
    if (Array.isArray(body.tools)) {
      var tools = body.tools.filter(function (t) {
        return t && typeof t.name === "string" &&
          ((t.input_schema && typeof t.input_schema === "object") ||
            (/^web_search/.test(t.type || "") && m.webSearch !== false));
      }).map(function (t) {
        if (!/^web_search/.test(t.type || "")) {
          return { name: t.name, description: typeof t.description === "string" ? t.description : "", input_schema: portableSchema(t.input_schema) };
        }
        var ws = { type: t.type, name: t.name };
        WEB_SEARCH_KEYS.forEach(function (k) { if (t[k] !== undefined) ws[k] = t[k]; });
        return ws;
      });
      if (tools.length) {
        out.tools = tools;
        var tc = body.tool_choice;
        if (tc && typeof tc === "object" && typeof tc.type === "string") {
          out.tool_choice = tc.type === "tool" && tc.name ? { type: "tool", name: tc.name } : { type: tc.type };
        }
      }
    }
    var asked = body.thinking && typeof body.thinking === "object" ? body.thinking : null;
    var think = false;
    var cc = adaptiveClaude(m.id);
    if (cc) {
      if (m.thinking === false) {
        if (!cc.rejectsDisabled && asked) out.thinking = { type: "disabled" };
        return out;
      }
      if (!asked) return out;
      if (asked.type === "disabled") {
        if (!cc.rejectsDisabled) { out.thinking = { type: "disabled" }; return out; }
      } else {
        out.thinking = { type: "adaptive" };
      }
      var rawEff = body.output_config && typeof body.output_config.effort === "string"
        ? body.output_config.effort : undefined;
      var tbl = effortTable(p, { low: "low", medium: "medium", high: "high", xhigh: cc.xhigh ? "xhigh" : "max", max: "max" });
      var eff = rawEff && Object.prototype.hasOwnProperty.call(tbl, rawEff) ? tbl[rawEff] : undefined;
      if (typeof eff === "string" && eff && !opts.dropEffort) out.output_config = { effort: eff };
      return out;
    }
    if (asked && asked.type === "disabled") out.thinking = { type: "disabled" };
    else if (asked && m.thinking === false) out.thinking = { type: "disabled" };
    else if (asked) {
      var max = typeof out.max_tokens === "number" ? out.max_tokens : 32000;
      var want = typeof asked.budget_tokens === "number" ? asked.budget_tokens : MAX_THINKING_BUDGET;
      var budget = Math.min(MAX_THINKING_BUDGET, Math.max(MIN_THINKING_BUDGET, want), max - 1);
      if (budget >= MIN_THINKING_BUDGET) {
        out.thinking = { type: "enabled", budget_tokens: budget };
        think = true;
      }
    }
    // Effort only ever travels with thinking on.
    var effort = body.output_config && typeof body.output_config.effort === "string"
      ? effortTable(p)[body.output_config.effort] : undefined;
    if (think && typeof effort === "string" && effort && !opts.dropEffort) out.output_config = { effort: effort };
    return out;
  }

  // Anthropic's own API on the user's API key: the CLI's body with the
  // provider's model id, a foreign previous_message_id nulled, the billing
  // line saying cli, and (on the retry after a 400 naming them) no thinking.
  function nativeBody(body, m, stripThinking) {
    var out = Object.assign({}, body, { model: m.id });
    if (Array.isArray(out.system)) {
      out.system = out.system.map(function (b) {
        if (!b || b.type !== "text" || typeof b.text !== "string" || b.text.indexOf("x-anthropic-billing-header:") !== 0) return b;
        return Object.assign({}, b, { text: b.text.replace(/ cc_entrypoint=[^;]*;/, " cc_entrypoint=cli;") });
      });
    }
    var d = out.diagnostics;
    if (d && typeof d === "object" && typeof d.previous_message_id === "string" && !/^msg_/.test(d.previous_message_id)) {
      out.diagnostics = Object.assign({}, d, { previous_message_id: null });
    }
    if (stripThinking && Array.isArray(out.messages)) {
      out.messages = out.messages.map(function (msg) {
        if (!msg || msg.role !== "assistant" || !Array.isArray(msg.content)) return msg;
        var kept = msg.content.filter(function (b) { return !b || (b.type !== "thinking" && b.type !== "redacted_thinking"); });
        return Object.assign({}, msg, { content: kept.length ? kept : [{ type: "text", text: "(thinking omitted)" }] });
      });
    }
    return out;
  }

  // ---- provider headers -------------------------------------------------------
  var HEADER_NAME_RE = /^[!#$%&\x27*+.^_\x60|~0-9A-Za-z-]+$/;
  var SESSION_HEADER_MAX = 100;
  var RESERVED_SESSION_HEADERS = Object.assign(Object.create(null), {
    authorization: 1, "proxy-authorization": 1, "x-api-key": 1, cookie: 1, "set-cookie": 1,
    host: 1, "content-length": 1, "content-type": 1, "content-encoding": 1, "transfer-encoding": 1,
    accept: 1, "anthropic-version": 1, "anthropic-beta": 1, "user-agent": 1,
    connection: 1, upgrade: 1, te: 1, trailer: 1, "keep-alive": 1, expect: 1, origin: 1, referer: 1,
    constructor: 1, prototype: 1
  });
  RESERVED_SESSION_HEADERS["__proto__"] = 1;
  function validSessionHeader(s) {
    return typeof s === "string" && s.length > 0 && s.length <= SESSION_HEADER_MAX &&
      HEADER_NAME_RE.test(s) && !RESERVED_SESSION_HEADERS[s.toLowerCase()];
  }
  var SESSION_ID_RE = /^[\x21-\x7e]{1,200}$/;

  // A null-prototype map of lower-case header names. hset throws on a name or
  // value Node's http would refuse.
  function hset(h, k, v) {
    var n = String(k);
    http.validateHeaderName(n);
    http.validateHeaderValue(n, String(v));
    h[n.toLowerCase()] = String(v);
  }

  // What the provider default User-Agent is when none is configured: the one
  // Node's own fetch sends.
  var DEFAULT_PROVIDER_UA = "node";

  // ---- over-context errors ----------------------------------------------------
  // A provider's "prompt exceeds the context" 400 becomes the wording the CLI
  // compacts and retries on: "prompt is too long: N tokens > M maximum".
  // Regex literals here spell quotes as \x27 / \x22 / \x60 (a project gate
  // lexes this file and stops at a raw quote inside a regex).
  var OVER_CONTEXT_RES = [
    /prompt is longer than the context length/i,               // Ollama
    /exceeds? the available context size/i,                     // llama.cpp
    /exceed_context_size_error/i,                               // llama.cpp type
    /maximum context length is \d+ tokens/i,                    // OpenAI, vLLM
    /greater than the context length/i,                         // LM Studio
    /(?:input|prompt) (?:is )?too long for (?:the )?(?:model\x27?s? )?context/i
  ];
  // Overflows caused by the requested OUTPUT (max_tokens) are not about the
  // prompt: compacting would not help, and the CLI would compact in a loop.
  var OUTPUT_OVERFLOW_RE = /output tokens|max_tokens|max_new_tokens|max_completion_tokens|completion tokens|in the completion|requested \d+ output/i;
  function overContext(text) {
    if (typeof text !== "string" || !text) return false;
    // Wordings the CLI already acts on are left alone.
    if (/prompt is too long/i.test(text) || /context_length_exceeded/.test(text)) return false;
    if (OUTPUT_OVERFLOW_RE.test(text)) return false;
    return OVER_CONTEXT_RES.some(function (re) { return re.test(text); });
  }
  function tokenCount(v) {
    var n = typeof v === "string" && /^\d{1,9}$/.test(v) ? parseInt(v, 10) : v;
    return typeof n === "number" && isFinite(n) && Math.floor(n) === n && n > 0 && n < 1e9 ? n : 0;
  }
  // The rewritten message, or "" to pass the provider's error on unchanged.
  // N: the provider's count, else the local estimate. M: the provider's
  // maximum, else the model's declared window. Without an M nothing is
  // rewritten: invented numbers would start a compaction whose own request
  // may not fit either (Ollama states no numbers - its error then reaches
  // the session as it is, and a declared window makes it compact).
  // Rewritten only when N > M.
  function overContextMessage(text, estimate, window) {
    var n = 0, mx = 0, r;
    try {
      var j = JSON.parse(text);
      var e = j && (j.error || j);
      if (e && typeof e === "object") { n = tokenCount(e.n_prompt_tokens); mx = tokenCount(e.n_ctx); }
    } catch (x) {}
    if (!mx && (r = /maximum context length is (\d{1,9}) tokens/i.exec(text))) mx = tokenCount(r[1]);
    if (!n && (r = /(?:resulted in|you requested|requested) (\d{1,9}) tokens/i.exec(text))) n = tokenCount(r[1]);
    if (!n) n = tokenCount(estimate);
    if (!mx) mx = tokenCount(typeof window === "number" ? Math.floor(window) : 0);
    if (!n || !mx || n <= mx) return "";
    return "prompt is too long: " + n + " tokens > " + mx + " maximum";
  }

  // ---- errors ------------------------------------------------------------------
  // Socket, DNS, TLS and proxy failures: worth a retry by the CLI. Anything
  // else (ERR_INVALID_CHAR from a key with a line break, a bad URL ...) is a
  // configuration or programming error that a retry cannot fix.
  var NET_ERR_RE = /^(?:E(?:CONN|HOST|NET|AI_|PIPE|TIMEDOUT|NOTFOUND|PROTO|ADDRNOTAVAIL)|ERR_(?:TLS|SSL|SOCKET|PROXY|HTTP2|STREAM_PREMATURE_CLOSE)|CERT_|UNABLE_TO_|DEPTH_ZERO|SELF_SIGNED|HOSTNAME_MISMATCH|ERR_OSSL)/;
  function isNetworkError(e) {
    return !!e && typeof e.code === "string" && NET_ERR_RE.test(e.code);
  }

  // ---- response helpers -------------------------------------------------------
  function sendJson(res, status, obj, extra) {
    if (res.headersSent || res.destroyed) { try { res.destroy(); } catch (e) {} return; }
    var b = Buffer.from(JSON.stringify(obj));
    var h = Object.assign({ "content-type": "application/json", "content-length": String(b.length) }, extra || {});
    res.writeHead(status, h);
    res.end(b);
  }
  // What makes Claude Code, or the desktop app reading its result, take an
  // error for the USER'S OWN login failing ("Authentication failed / Sign in
  // again", ten retries, the session's sign-in shown as broken). Read from the
  // readable source of Claude Code CLI 2.1.293 (its error classifier: any
  // error whose message contains "x-api-key" -> authentication_failed; a 401
  // or 403; a 403 with "api key authentication is disabled"; "OAuth token has
  // been revoked"; "OAuth authentication is currently not allowed"); the
  // 2.1.345 binary carries the same strings. And from the desktop bundle
  // 19.9903.1 (its credential-rejected prose list). An answer of ours to a
  // provider error never contains one of these, nor matches
  // LOGIN_FAILURE_PROSE (the app's "auth-related prose" test), nor has
  // status 401 / 403.
  var LOGIN_FAILURE_TRIGGERS = ["x-api-key", "api key authentication is disabled", "oauth token has been revoked",
    "oauth authentication is currently not allowed", "authentication_error", "invalid authentication credentials",
    "oauth token has expired", "oauth token revoked", "api error: 401", "invalid api key", "sign in again"];
  var LOGIN_FAILURE_PROSE = /401|unauthorized|authentication|revoked|unable to verify organization/i;
  var COUNT_BLOCK_MS = 60000;
  function keyRefusedText(pid) {
    return "claude-desktop-extra custom models: the key stored for provider \"" + pid + "\" was rejected by that provider " +
      "(an access-denied answer) - replace it in Settings > Extra > Models. The provider's answer is in logs/custom-models.log.";
  }
  function keylessRefusedText(pid) {
    return "claude-desktop-extra custom models: provider \"" + pid + "\" refused the request (an access-denied answer) - it is " +
      "set to need no key; check in Settings > Extra > Models whether it needs one. The provider's answer is in logs/custom-models.log.";
  }
  function readsAsLoginFailure(text) {
    var t = String(text).toLowerCase();
    return LOGIN_FAILURE_TRIGGERS.some(function (x) { return t.indexOf(x) !== -1; });
  }
  function sendError(res, status, type, message, extra) {
    sendJson(res, status, { type: "error", error: { type: type, message: message } }, extra);
  }

  // One known encoding, or null (identity), or undefined (unknown or stacked).
  function encodingOf(enc) {
    enc = String(enc || "").trim().toLowerCase();
    if (!enc || enc === "identity") return null;
    if (enc === "gzip" || enc === "x-gzip") return "gzip";
    if (enc === "deflate" || enc === "br") return enc;
    if (enc === "zstd" && typeof zlib.zstdDecompress === "function") return "zstd";
    return undefined;
  }
  function decoderFor(enc) {
    var e = encodingOf(enc);
    if (e === null) return null;
    if (e === "gzip") return zlib.createGunzip();
    if (e === "deflate") return zlib.createInflate();
    if (e === "br") return zlib.createBrotliDecompress();
    if (e === "zstd") return zlib.createZstdDecompress();
    return undefined;
  }
  // Request bodies: decoded with an output cap (a small gzip can expand to
  // gigabytes). cb(err, buf); err.code "ETOOLARGE" over the cap,
  // "EUNKNOWNENCODING" for an encoding we cannot read.
  function decodeBuffer(buf, enc, cb) {
    var e = encodingOf(enc);
    if (e === null) return cb(null, buf);
    if (e === undefined) { var u = new Error("unsupported content-encoding"); u.code = "EUNKNOWNENCODING"; return cb(u); }
    var fn = e === "gzip" ? zlib.gunzip : e === "deflate" ? zlib.inflate : e === "br" ? zlib.brotliDecompress : zlib.zstdDecompress;
    fn(buf, { maxOutputLength: BODY_MAX }, function (err, out) {
      if (err && (err.code === "ERR_BUFFER_TOO_LARGE" || err instanceof RangeError)) { var t = new Error("decoded body too large"); t.code = "ETOOLARGE"; return cb(t); }
      cb(err, out);
    });
  }

  // Reads a whole (small) response, decoded, at most `limit` bytes after
  // decoding. Rejects with code "ETOOLARGE" beyond it.
  function readAll(up, limit) {
    return new Promise(function (resolve, reject) {
      var src = up, dec = decoderFor(up.headers["content-encoding"]);
      if (dec) src = up.pipe(dec);
      var chunks = [], n = 0, done = false;
      function fail(e) { if (done) return; done = true; try { up.destroy(); } catch (x) {} if (dec) { try { dec.destroy(); } catch (x) {} } reject(e); }
      src.on("data", function (c) {
        if (done) return;
        n += c.length;
        if (n > limit) { var t = new Error("response too large"); t.code = "ETOOLARGE"; fail(t); return; }
        chunks.push(c);
      });
      src.on("end", function () { if (done) return; done = true; resolve(Buffer.concat(chunks)); });
      src.on("error", fail);
      if (dec) up.on("error", fail);
    });
  }

  // ---- raw JSON scanning --------------------------------------------------------
  // Positions in the original text, so a field can be read and replaced
  // without re-serialising the body (integers above 2^53 keep their digits),
  // and so a key named twice can be seen (a parsed object shows only one).
  function skipWs(t, i) {
    while (i < t.length) { var c = t.charCodeAt(i); if (c === 32 || c === 9 || c === 10 || c === 13) i++; else break; }
    return i;
  }
  function skipString(t, i) {
    var j = i + 1;
    for (;;) {
      var q = t.indexOf("\"", j);
      if (q === -1) return -1;
      var b = q - 1, n = 0;
      while (b > i && t.charCodeAt(b) === 92) { n++; b--; }
      if (n % 2 === 0) return q + 1;
      j = q + 1;
    }
  }
  function skipValue(t, i) {
    i = skipWs(t, i);
    var c = t.charCodeAt(i);
    if (c === 34) return skipString(t, i);
    if (c === 123 || c === 91) {
      var depth = 0;
      for (var k = i; k < t.length; k++) {
        var ch = t.charCodeAt(k);
        if (ch === 34) { k = skipString(t, k); if (k === -1) return -1; k--; }
        else if (ch === 123 || ch === 91) depth++;
        else if (ch === 125 || ch === 93) { depth--; if (depth === 0) return k + 1; }
      }
      return -1;
    }
    var s = i;
    while (i < t.length) {
      var d = t.charCodeAt(i);
      if (d === 44 || d === 125 || d === 93 || d === 32 || d === 9 || d === 10 || d === 13) break;
      i++;
    }
    return i > s ? i : -1;
  }
  // The entries of the object at t[i]: [{ key, vs, ve }] (value span), or null.
  function objectEntries(t, i) {
    i = skipWs(t, i);
    if (t.charCodeAt(i) !== 123) return null;
    var out = [];
    i = skipWs(t, i + 1);
    if (t.charCodeAt(i) === 125) return out;
    for (;;) {
      if (t.charCodeAt(i) !== 34) return null;
      var ke = skipString(t, i);
      if (ke === -1) return null;
      var key;
      try { key = JSON.parse(t.slice(i, ke)); } catch (e) { return null; }
      i = skipWs(t, ke);
      if (t.charCodeAt(i) !== 58) return null;
      var vs = skipWs(t, i + 1), ve = skipValue(t, vs);
      if (ve === -1) return null;
      out.push({ key: key, vs: vs, ve: ve });
      i = skipWs(t, ve);
      if (t.charCodeAt(i) === 44) { i = skipWs(t, i + 1); continue; }
      if (t.charCodeAt(i) === 125) return out;
      return null;
    }
  }
  // The element spans of the array at t[i], or null.
  function arrayElements(t, i) {
    i = skipWs(t, i);
    if (t.charCodeAt(i) !== 91) return null;
    var out = [];
    i = skipWs(t, i + 1);
    if (t.charCodeAt(i) === 93) return out;
    for (;;) {
      var vs = skipWs(t, i), ve = skipValue(t, vs);
      if (ve === -1) return null;
      out.push({ vs: vs, ve: ve });
      i = skipWs(t, ve);
      if (t.charCodeAt(i) === 44) { i = skipWs(t, i + 1); continue; }
      if (t.charCodeAt(i) === 93) return out;
      return null;
    }
  }
  // The last entry named `key` (JSON.parse keeps the last one too), and how many.
  function entryOf(es, key) {
    var hit = null, n = 0;
    if (es) es.forEach(function (e) { if (e.key === key) { hit = e; n++; } });
    return { e: hit, n: n };
  }
  // The model ids a body names - top level, and each batch request's
  // params.model - and whether an object on that path names `model` twice.
  // ok:false when the raw text could not be scanned (refused: fail closed).
  function modelsOf(text, body) {
    var out = { ids: [], dup: false, ok: true };
    var top = objectEntries(text, 0);
    if (!top) { out.ok = false; return out; }
    if (entryOf(top, "model").n > 1) out.dup = true;
    if (typeof body.model === "string") out.ids.push(body.model);
    var rq = entryOf(top, "requests").e;
    if (rq && Array.isArray(body.requests)) {
      var els = arrayElements(text, rq.vs);
      if (!els) { out.ok = false; return out; }
      els.forEach(function (el) {
        var pe = entryOf(objectEntries(text, el.vs), "params").e;
        if (!pe) return;
        if (entryOf(objectEntries(text, pe.vs), "model").n > 1) out.dup = true;
      });
      body.requests.forEach(function (r) {
        if (r && typeof r === "object" && r.params && typeof r.params === "object" && typeof r.params.model === "string") out.ids.push(r.params.model);
      });
    }
    return out;
  }
  function spliceText(text, span, raw) { return text.slice(0, span.vs) + raw + text.slice(span.ve); }

  // ---- stream transforms --------------------------------------------------------
  // One line per answered request with what the provider counted (input,
  // prompt-cache read and write). Passes every byte on unchanged.
  function usageTap(p, m, isSse, log) {
    function line(u, end) {
      if (!u || typeof u !== "object") return;
      if (end && u.cache_read_input_tokens === undefined && u.cache_creation_input_tokens === undefined) {
        log("<- " + p.id + "/" + m.id + " usage: input=" + (u.input_tokens || 0) + " output=" + (u.output_tokens || 0) +
          " (end of stream, no cache figures sent)");
        return;
      }
      var cc = u.cache_creation && typeof u.cache_creation === "object" ? u.cache_creation : null;
      log("<- " + p.id + "/" + m.id + " usage: input=" + (u.input_tokens || 0) + " cache_read=" + (u.cache_read_input_tokens || 0) +
        " cache_write=" + (u.cache_creation_input_tokens || 0) +
        (cc ? " (1h " + (cc.ephemeral_1h_input_tokens || 0) + ", 5m " + (cc.ephemeral_5m_input_tokens || 0) + ")" : ""));
    }
    function counted(u) {
      return !!u && typeof u === "object" && !!(u.input_tokens || u.cache_read_input_tokens || u.cache_creation_input_tokens);
    }
    var done = false, buf = "", atStart = null, dec = new StringDecoder("utf8"), chunks = [], size = 0;
    function look(text) {
      buf += text;
      var i;
      while ((i = buf.indexOf("\n")) !== -1) {
        var l = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (l.indexOf("data:") !== 0) continue;
        var ev = null;
        try { ev = JSON.parse(l.slice(5)); } catch (e) {}
        if (ev && ev.type === "message_start") {
          var su = ev.message && ev.message.usage;
          if (counted(su) || !su) { line(su); done = true; buf = ""; return; }
          atStart = su;
        } else if (ev && ev.type === "message_delta" && atStart) {
          if (ev.usage && typeof ev.usage === "object") line(ev.usage, true); else line(atStart);
          atStart = null; done = true; buf = ""; return;
        }
      }
      if (buf.length > 1000000) { done = true; buf = ""; }
    }
    return new streamMod.Transform({
      transform: function (chunk, _e, cb) {
        if (!done) {
          try {
            if (isSse) look(dec.write(chunk));
            else if ((size += chunk.length) <= USAGE_JSON_MAX) chunks.push(chunk);
            else { done = true; chunks = []; }
          } catch (e) { done = true; }
        }
        cb(null, chunk);
      },
      flush: function (cb) {
        try {
          if (!done && isSse && atStart) line(atStart);
          if (!done && !isSse && chunks.length) {
            var j = null;
            try { j = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch (e) {}
            if (j) line(j.usage);
          }
        } catch (e) {}
        done = true; chunks = [];
        cb();
      }
    });
  }

  // A LiteLLM-based gateway can stream a reasoning model's thinking_delta
  // events inside a block it opened as text; Claude Code refuses that stream.
  // Each run of thinking or text deltas gets its own block of that kind, the
  // blocks after it move up. A stream without such a mix passes unchanged.
  // Line ends \r\n, \n and \r are all SSE line ends (normalised to \n). A
  // stream that runs past REBLOCK_MAX without an event boundary is passed on
  // raw from there, unexamined.
  var DELTA_KIND = { thinking_delta: "thinking", signature_delta: "thinking", text_delta: "text" };
  var REBLOCK_MAX = 1024 * 1024;
  function reblocker(p, m, log) {
    var dec = new StringDecoder("utf8"), buf = "", shift = 0, cur = null, split = 0, raw = false, skipLf = false;
    function sse(obj) { return "event: " + obj.type + "\ndata: " + JSON.stringify(obj) + "\n\n"; }
    function emptyBlock(kind) { return kind === "thinking" ? { type: "thinking", thinking: "" } : { type: "text", text: "" }; }
    function fix(rawEv) {
      var data = rawEv.split("\n").filter(function (l) { return l.indexOf("data:") === 0; })
        .map(function (l) { return l.slice(5).trim(); }).join("\n");
      var ev = null;
      try { ev = data ? JSON.parse(data) : null; } catch (e) {}
      if (!ev || typeof ev.index !== "number") return rawEv;
      if (ev.type === "content_block_start") {
        cur = { up: ev.index, out: ev.index + shift, kind: ev.content_block && ev.content_block.type };
        if (!shift) return rawEv;
        ev.index = cur.out;
        return sse(ev);
      }
      var mine = cur && cur.up === ev.index;
      if (ev.type === "content_block_delta") {
        var want = ev.delta && DELTA_KIND[ev.delta.type];
        var out = "";
        if (mine && want && (cur.kind === "text" || cur.kind === "thinking") && want !== cur.kind) {
          out += sse({ type: "content_block_stop", index: cur.out });
          shift++; split++;
          cur.out = ev.index + shift; cur.kind = want;
          out += sse({ type: "content_block_start", index: cur.out, content_block: emptyBlock(want) });
        }
        var idx = mine ? cur.out : ev.index + shift;
        if (!out && idx === ev.index) return rawEv;
        ev.index = idx;
        return out + sse(ev);
      }
      if (ev.type === "content_block_stop") {
        var at = mine ? cur.out : ev.index + shift;
        if (mine) cur = null;
        if (at === ev.index) return rawEv;
        ev.index = at;
        return sse(ev);
      }
      return rawEv;
    }
    // A \r ending a chunk is a line end at once; a \n opening the next
    // chunk is then its second half and dropped.
    function normalise(s) {
      if (skipLf && s.charAt(0) === "\n") s = s.slice(1);
      if (s) skipLf = s.charAt(s.length - 1) === "\r";
      return s.replace(/\r\n?/g, "\n");
    }
    return new streamMod.Transform({
      transform: function (chunk, _e, cb) {
        if (raw) return cb(null, chunk);
        try {
          buf += normalise(dec.write(chunk));
          var i, outText = "";
          while ((i = buf.indexOf("\n\n")) !== -1) {
            outText += fix(buf.slice(0, i + 2));
            buf = buf.slice(i + 2);
          }
          if (buf.length > REBLOCK_MAX) {
            raw = true;
            log("<- " + p.id + "/" + m.id + " stream: no event boundary in " + REBLOCK_MAX + " bytes - passed on unexamined");
            outText += buf + dec.end();
            buf = "";
          }
          cb(null, outText ? Buffer.from(outText, "utf8") : undefined);
        } catch (e) { cb(e); }
      },
      flush: function (cb) {
        try {
          if (raw) return cb();
          buf += normalise(dec.end());
          var tail = buf ? fix(buf) : "";
          buf = "";
          if (split) log("<- " + p.id + "/" + m.id + " stream: thinking and text mixed in one block, re-blocked " + split + " time(s)");
          cb(null, tail ? Buffer.from(tail, "utf8") : undefined);
        } catch (e) { cb(e); }
      }
    });
  }

  // ---- transport ------------------------------------------------------------------
  // Node http(s) with an agent built from the session env's proxy / CA
  // variables (Node >= 24.5 / Electron 45's Node 24.23: Agent `proxyEnv`).
  var PROXY_KEYS = ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "NO_PROXY", "no_proxy"];
  var AGENTS_KEPT = 8;
  // The certificate authorities the CLI would trust, from the same variables
  // (upstream sets NODE_USE_SYSTEM_CA=1 for its Code sessions; the CLI also
  // reads CLAUDE_CODE_CERT_STORE, a comma list of "bundled" and "system"):
  //   CLAUDE_CODE_CERT_STORE with a valid entry: exactly those sources;
  //   else NODE_USE_SYSTEM_CA=1: bundled + system;
  //   else: bundled only (Node's default).
  // NODE_EXTRA_CA_CERTS is added on top. The OS store is large (hundreds of
  // certificates): a list is built once per variable set and file mtime.
  function caSources(e) {
    var store = [];
    if (typeof e.CLAUDE_CODE_CERT_STORE === "string") {
      e.CLAUDE_CODE_CERT_STORE.split(",").forEach(function (t) {
        t = t.trim().toLowerCase();
        if ((t === "bundled" || t === "system") && store.indexOf(t) === -1) store.push(t);
      });
    }
    if (store.length) return store.sort();
    return e.NODE_USE_SYSTEM_CA === "1" ? ["bundled", "system"] : ["bundled"];
  }
  function makeTransport(envOpt, log, certificates) {
    var agents = new Map();
    var warnedCa = Object.create(null);
    var caCache = new Map();
    var getCerts = typeof certificates === "function" ? certificates
      : function (kind) { return tls.getCACertificates(kind); };
    function snapshot() {
      var e = typeof envOpt === "function" ? envOpt() : envOpt;
      var out = { proxy: null, ca: "", caMtime: 0, sources: ["bundled"] };
      if (!e || typeof e !== "object") return out;
      PROXY_KEYS.forEach(function (k) {
        if (typeof e[k] === "string" && e[k].trim()) { out.proxy = out.proxy || {}; out.proxy[k] = e[k].trim(); }
      });
      // A proxy only for NO_PROXY is no proxy.
      if (out.proxy && !Object.keys(out.proxy).some(function (k) { return !/no_proxy/i.test(k); })) out.proxy = null;
      if (typeof e.NODE_EXTRA_CA_CERTS === "string" && e.NODE_EXTRA_CA_CERTS.trim()) {
        out.ca = e.NODE_EXTRA_CA_CERTS.trim();
        try { out.caMtime = fs.statSync(out.ca).mtimeMs; } catch (x) { out.caMtime = -1; }
      }
      out.sources = caSources(e);
      return out;
    }
    function certsOf(kind) {
      try {
        var l = getCerts(kind);
        if (Array.isArray(l)) return l;
        throw new Error("no list");
      } catch (e) {
        if (!warnedCa["store:" + kind]) {
          warnedCa["store:" + kind] = 1;
          log("the " + kind + " certificate store cannot be read (" + (e && e.message) + ")" + (kind === "system" ? " - default CAs only" : ""));
        }
        return kind === "system" ? null : tls.rootCertificates.slice();
      }
    }
    // null: Node's own default is enough (bundled only, no extra file).
    function caList(s) {
      var needSystem = s.sources.indexOf("system") !== -1;
      if (!s.ca && !needSystem && s.sources.indexOf("bundled") !== -1) return null;
      var key = s.sources.join(",") + "|" + s.ca + "|" + s.caMtime;
      if (caCache.has(key)) return caCache.get(key);
      var list = [];
      var sys = needSystem ? certsOf("system") : [];
      // The system store unreadable: fall back to the default list.
      if (s.sources.indexOf("bundled") !== -1 || sys === null) list = list.concat(certsOf("default"));
      if (sys) list = list.concat(sys);
      if (s.ca) {
        try { list.push(fs.readFileSync(s.ca, "utf8")); }
        catch (e) {
          if (!warnedCa[s.ca]) { warnedCa[s.ca] = 1; log("NODE_EXTRA_CA_CERTS " + s.ca + " unreadable (" + (e && e.code || e.message) + ") - default CAs only"); }
          if (!needSystem && s.sources.indexOf("bundled") !== -1) list = null;
        }
      }
      if (caCache.size > 8) caCache.clear();
      caCache.set(key, list);
      return list;
    }
    function busy(a) { return Object.keys(a.sockets).length > 0 || Object.keys(a.requests).length > 0; }
    function agentFor(protocol) {
      var s = snapshot();
      var key = protocol + "|" + JSON.stringify(s);
      var a = agents.get(key);
      if (a) return a;
      var o = { keepAlive: true };
      if (s.proxy) o.proxyEnv = s.proxy;
      if (protocol === "https:") { var ca = caList(s); if (ca) o.ca = ca; }
      a = protocol === "https:" ? new https.Agent(o) : new http.Agent(o);
      // Too many env variants: drop idle agents only; one with a request in
      // flight is kept until it is idle.
      if (agents.size >= AGENTS_KEPT) {
        agents.forEach(function (x, k) { if (!busy(x)) { x.destroy(); agents.delete(k); } });
      }
      agents.set(key, a);
      return a;
    }
    // o.path, when given, is sent verbatim as the request target (dot
    // segments and escapes as the client wrote them); else the URL's.
    function request(url, o) {
      var mod = url.protocol === "https:" ? https : http;
      return mod.request({
        protocol: url.protocol, hostname: url.hostname.replace(/^\[|\]$/g, ""), port: url.port || undefined,
        path: typeof o.path === "string" ? o.path : url.pathname + url.search, method: o.method, headers: o.headers,
        agent: agentFor(url.protocol)
      });
    }
    request.destroy = function () { agents.forEach(function (a) { a.destroy(); }); agents.clear(); };
    request.size = function () { return agents.size; };
    return request;
  }
  // A pooled keep-alive connection the peer closed while it sat idle fails
  // the next request on it with ECONNRESET / EPIPE before any answer (the
  // race Node's docs describe for `request.reusedSocket`). That case is
  // retried once, on a new connection. It cannot be told apart from a peer
  // that READ the request on the reused socket and then reset it: that peer
  // gets the request twice. Node gives no reliable signal for "the peer read
  // nothing" (the body may be fully flushed into the kernel's buffer before
  // the reset arrives, so writableFinished does not tell), so the behaviour is
  // kept: the CLI itself retries a connection reset, so this adds no new
  // class of duplicate. A first-use connection, an answer already started,
  // or a second failure is never retried.
  function staleReuse(rq, e, answered) {
    return !answered && rq && rq.reusedSocket === true && !!e && (e.code === "ECONNRESET" || e.code === "EPIPE");
  }

  // ---- the gateway ----------------------------------------------------------------
  function create(opts) {
    opts = opts || {};
    var getRoutes = typeof opts.getRoutes === "function" ? opts.getRoutes : function () { return { providers: [] }; };
    var platform = opts.platform || process.platform;
    var isWin = platform === "win32";
    // "unix" (a socket file) or "tcp" (127.0.0.1 with a secret path); the
    // default follows the platform.
    var useTcp = opts.transport === "tcp" || opts.transport === "unix" ? opts.transport === "tcp" : isWin;
    var DEBUG = opts.debug === true;
    var logFn = typeof opts.log === "function" ? opts.log : function () {};
    function log(line) { try { logFn(String(line)); } catch (e) {} }
    var upstream = new URL(opts.upstream || DEFAULT_UPSTREAM);
    if (upstream.protocol !== "https:" && upstream.protocol !== "http:") throw new Error("upstream must be http(s)");
    var upstreamOrigin = upstream.origin;
    var ownTransport = makeTransport(opts.env, log, opts.certificates);
    var transport = typeof opts.requestUpstream === "function" ? opts.requestUpstream : ownTransport;

    var known = new Map();
    // count_tokens a native provider refused (401/403): provider id ->
    // { until, key }. Answered locally meanwhile; a new key clears it.
    var countBlocked = new Map();
    var warnedHeaders = Object.create(null);
    var fallbackSessionId = "";
    var server = null, sockets = new Set(), active = new Set();
    var st = { listening: false, error: null, socketPath: null, address: null, forwarded: 0, routed: 0, refused: 0 };
    var secret = "";

    function warnHeader(pid, name) {
      if (warnedHeaders[pid + "/" + name]) return;
      warnedHeaders[pid + "/" + name] = true;
      log("provider " + pid + ": header " + JSON.stringify(name) + " is not a valid HTTP header - not sent");
    }
    function sessionIdOf(headers, body) {
      var hdr = headers["x-claude-code-session-id"];
      if (typeof hdr === "string") {
        hdr = hdr.trim();
        if (SESSION_ID_RE.test(hdr)) return hdr;
      }
      var uid = body && body.metadata && typeof body.metadata.user_id === "string" ? body.metadata.user_id.trim() : "";
      if (uid) {
        if (uid.charAt(0) === "{") {
          try {
            var parsed = JSON.parse(uid);
            if (parsed && typeof parsed.session_id === "string") {
              var jsid = parsed.session_id.trim();
              if (SESSION_ID_RE.test(jsid)) return jsid;
            }
          } catch (e) {}
        }
        var mm = /_session_([A-Za-z0-9_-]{8,128})$/.exec(uid);
        if (mm && SESSION_ID_RE.test(mm[1])) return mm[1];
      }
      if (!fallbackSessionId) fallbackSessionId = crypto.randomUUID();
      return fallbackSessionId;
    }
    function applyProviderHeaders(h, p, sid) {
      if (typeof p.sessionHeader === "string") {
        var sh = p.sessionHeader.trim();
        if (validSessionHeader(sh) && sid) {
          try { hset(h, sh, sid); } catch (e) { warnHeader(p.id, sh); }
        } else if (sh) {
          warnHeader(p.id, p.sessionHeader);
        }
      }
      if (p.headers && typeof p.headers === "object") {
        Object.keys(p.headers).forEach(function (k) {
          if (typeof p.headers[k] !== "string") return;
          try { hset(h, k, p.headers[k]); } catch (e) { warnHeader(p.id, k); }
        });
      }
      if (typeof p.userAgent === "string" && p.userAgent) {
        try { hset(h, "user-agent", p.userAgent); } catch (e) { warnHeader(p.id, "user-agent"); }
      }
      if (!h["user-agent"]) h["user-agent"] = DEFAULT_PROVIDER_UA;
      return h;
    }
    // Built from scratch: never the OAuth Authorization, never anthropic-beta.
    function outHeaders(inH, p, sid) {
      var h = Object.create(null);
      ["content-type", "accept", "anthropic-version"].forEach(function (k) {
        var v = inH[k];
        if (typeof v === "string" && v) { try { hset(h, k, v); } catch (e) {} }
      });
      if (!h["content-type"]) h["content-type"] = "application/json";
      var key = keyOf(p);
      if (key) hset(h, "x-api-key", key);
      return applyProviderHeaders(h, p, sid);
    }
    // Anthropic's API on the user's key: the CLI's headers minus its login.
    function nativeHeaders(inH, p, sid) {
      var drop = hopSet(inH);
      var h = Object.create(null);
      Object.keys(inH).forEach(function (k) {
        var lk = k.toLowerCase();
        if (drop[lk] || lk === "authorization" || lk === "x-api-key" || lk === "content-length" ||
            lk === "content-encoding" || lk === "accept-encoding" || lk === "cookie") return;
        var v = inH[k];
        if (Array.isArray(v)) v = v.join(", ");
        if (typeof v === "string") h[lk] = v;
      });
      var key = keyOf(p);
      if (key) hset(h, "x-api-key", key);
      var betas = (h["anthropic-beta"] || "").split(",").map(function (t) { return t.trim(); })
        .filter(function (t) { return t && !/^oauth-/.test(t); });
      if (betas.length) h["anthropic-beta"] = betas.join(","); else delete h["anthropic-beta"];
      return applyProviderHeaders(h, p, sid);
    }

    // ---- per-request context: everything that must end with the client ----
    function newCtx(req, res) {
      var ctx = { req: req, res: res, uplinks: [], ended: false };
      active.add(ctx);
      function end() {
        if (ctx.ended) return;
        ctx.ended = true;
        active.delete(ctx);
        if (!res.writableFinished) {
          ctx.uplinks.forEach(function (u) { try { u.destroy(); } catch (e) {} });
          // A routed request whose client went away (closed, timed out)
          // before its answer was complete: one line, so the "->" line is not
          // left alone in the log.
          if (ctx.routeLabel) log("<- " + ctx.routeLabel + " aborted by the client after " + ((Date.now() - ctx.routeStart) / 1000).toFixed(1) + " s");
        }
      }
      res.on("close", end);
      res.on("finish", function () { active.delete(ctx); });
      ctx.kill = function () {
        ctx.uplinks.forEach(function (u) { try { u.destroy(); } catch (e) {} });
        try { res.destroy(); } catch (e) {}
        try { req.destroy(); } catch (e) {}
      };
      return ctx;
    }
    function fail500(ctx, e) {
      st.refused++;
      log("gateway error: " + (e && e.message ? e.message : String(e)));
      if (ctx.res.headersSent) { ctx.kill(); return; }
      try {
        sendError(ctx.res, 500, "api_error", "claude-desktop-extra custom models gateway: internal error (" +
          (e && e.message ? String(e.message).slice(0, 200) : "unknown") + ")", { "x-should-retry": "false" });
      } catch (e2) { ctx.kill(); }
    }
    function refuse(ctx, status, type, message, logLine) {
      st.refused++;
      if (logLine) log(logLine);
      sendError(ctx.res, status, type, message);
    }

    // ---- the forward hop: everything that is not ours ------------------------
    // Same method, request target (verbatim: dot segments and escapes as the
    // client wrote them), body bytes and headers minus hop-by-hop and host;
    // the answer piped back unchanged and incrementally. `body` is the
    // buffered body (null: the request is streamed through); `changed`: it
    // differs from what the client sent (content-encoding is then dropped).
    function forward(ctx, pathAndQuery, body, changed) {
      var req = ctx.req, res = ctx.res;
      st.forwarded++;
      if (pathAndQuery.charAt(0) !== "/") throw new Error("request target is not origin-form");
      var drop = hopSet(req.headers);
      var h = Object.create(null);
      var raw = req.rawHeaders;
      for (var i = 0; i + 1 < raw.length; i += 2) {
        var k = raw[i], lk = k.toLowerCase();
        if (drop[lk]) continue;
        if (body && lk === "content-length") continue;
        if (changed && lk === "content-encoding") continue;
        var prevK = h[lk] ? h[lk].k : k;
        h[lk] = { k: prevK, v: h[lk] ? [].concat(h[lk].v, raw[i + 1]) : raw[i + 1] };
      }
      var headers = Object.create(null);
      Object.keys(h).forEach(function (lk) { headers[h[lk].k] = h[lk].v; });
      // A bodiless request (GET...) stays without a Content-Length.
      if (body && (body.length || req.headers["content-length"] !== undefined || req.headers["transfer-encoding"] !== undefined || changed)) {
        headers["Content-Length"] = String(body.length);
      }
      var url = new URL(upstreamOrigin + "/");
      var answered = false;
      function attempt(retried) {
        var up = transport(url, { method: req.method, headers: headers, hop: "upstream", path: pathAndQuery });
        ctx.uplinks.push(up);
        up.on("response", function (ur) {
          answered = true;
          ctx.uplinks.push(ur);
          if (ctx.ended) { ur.destroy(); return; }
          var rdrop = hopSet(ur.headers), out = [], rr = ur.rawHeaders;
          for (var j = 0; j + 1 < rr.length; j += 2) if (!rdrop[rr[j].toLowerCase()]) out.push(rr[j], rr[j + 1]);
          res.sendDate = false;
          try { res.writeHead(ur.statusCode, ur.statusMessage || undefined, out); }
          catch (e) { ur.destroy(); fail500(ctx, e); return; }
          if (typeof res.flushHeaders === "function") res.flushHeaders();
          streamMod.pipeline(ur, res, function (err) {
            if (err) { try { up.destroy(); } catch (e) {} try { res.destroy(); } catch (e) {} }
          });
        });
        up.on("error", function (e) {
          if (body && !retried && !ctx.ended && staleReuse(up, e, answered)) return attempt(true);
          if (res.headersSent || ctx.ended) { ctx.kill(); return; }
          var net = isNetworkError(e);
          log("forward error: " + (e && e.code ? e.code : "") + " " + (e && e.message ? e.message : String(e)));
          // The CLI retries both connection errors and 5xx itself; a 502 that
          // names the cause reads better in the session than a bare reset.
          sendError(res, 502, "api_error", "claude-desktop-extra custom models gateway: " + (net ? "cannot reach " : "error forwarding to ") +
            upstreamOrigin + " (" + (e && e.code ? e.code : (e && e.message) || "error") + ")", { "x-should-retry": net ? "true" : "false" });
        });
        if (body) up.end(body);
        else streamMod.pipeline(req, up, function (err) { if (err) { try { up.destroy(); } catch (e) {} } });
      }
      attempt(false);
    }

    // ---- a request for one of our ids -----------------------------------------
    function routeCustom(ctx, info) {
      var res = ctx.res, body = info.body, r = info.route, p = r.provider, m = r.model;
      var isCount = info.isCount, isMessages = info.isMessages;
      // The window the over-context rewrite names: 1M for a request whose id
      // carries [1m] (a "both" model's 1M twin, a [1m]-only listing), else the
      // model's declared window. A web-search sub-request runs on the route's
      // model, whatever id the session had.
      var windowOf = !info.viaWebSearch && typeof body.model === "string" && /\[1m\](?:\s*\[[^\[\]]*\])*\s*$/i.test(body.model)
        ? 1000000 : m.window;

      // The CLI's server-side threads: a provider never saw the anchor.
      if (isMessages && body.thread && typeof body.thread === "object") {
        st.refused++;
        log("thread request (" + String(body.thread.type) + ") for " + p.id + "/" + m.id + " -> refused, the CLI resends it whole");
        return sendJson(res, 400, { type: "error", error: { type: "invalid_request_error",
          message: "claude-desktop-extra custom models: " + p.id + " does not keep threads",
          details: { error_code: "thread_unsupported_request" } } });
      }
      if (isMessages && m.webSearch === false && isWebSearchSubRequest(body)) {
        return refuse(ctx, 400, "invalid_request_error",
          "claude-desktop-extra custom models: web search went to " + m.id + ", which is marked without the web " +
          "search tool - pick a Web search model in Settings > Extra > Models",
          "refused: web search sub-request for " + m.id + ", which has no web search tool");
      }
      var native = p.native === true;
      if (isCount && !native) return sendJson(res, 200, { input_tokens: Math.ceil(info.text.length / 4) });
      if (isCount && native) {
        var blk = countBlocked.get(p.id);
        if (blk && blk.until > Date.now() && blk.key === keyOf(p)) return sendJson(res, 200, { input_tokens: Math.ceil(info.text.length / 4) });
        if (blk) countBlocked.delete(p.id);
      }
      if (!providerBase(p)) {
        return refuse(ctx, 400, "invalid_request_error", "claude-desktop-extra custom models: provider \"" + p.id + "\" has no baseUrl",
          "refused: provider " + p.id + " has no baseUrl (model " + m.id + ")");
      }
      // Keyless only on an explicit boolean true (a string "true" is not).
      var keyless = p.noKey === true;
      if (!keyless && !providerKeyOk(p)) {
        // 400, not 401: on 401 the CLI refreshes its OAuth token and retries forever.
        return refuse(ctx, 400, "invalid_request_error",
          "claude-desktop-extra custom models: no API key configured for provider \"" + p.id +
          "\" (customModels.providers[].apiKey in claude-desktop-extra.jsonc)",
          "refused: no API key for provider " + p.id + " (model " + m.id + ")");
      }
      var base;
      try { base = new URL(providerBase(p)); } catch (e) { base = null; }
      if (!base || (base.protocol !== "https:" && base.protocol !== "http:")) {
        return refuse(ctx, 400, "invalid_request_error", "claude-desktop-extra custom models: provider \"" + p.id + "\" has an invalid baseUrl",
          "refused: provider " + p.id + " has an invalid baseUrl (model " + m.id + ")");
      }
      // Anthropic's own API keeps the CLI's path and query (?beta=true).
      var target = native ? providerBase(p) + info.pathname + info.search : providerBase(p) + "/v1/messages";
      var sid = typeof p.sessionHeader === "string" && validSessionHeader(p.sessionHeader.trim())
        ? sessionIdOf(ctx.req.headers, body) : "";

      // The key goes to the provider's origin only: a redirect is followed
      // while it stays there (method and body kept, 3 hops at most) and
      // refused when it leaves.
      function post(url, headers, payload, hops, retried) {
        return new Promise(function (resolve, reject) {
          if (ctx.ended) return reject(new Error("client gone"));
          var u = new URL(url);
          var h = Object.assign({}, headers, { "content-length": String(payload.length) });
          var rq = transport(u, { method: "POST", headers: h, hop: "provider" });
          var answered = false;
          ctx.uplinks.push(rq);
          rq.on("error", function (e) {
            if (!retried && !ctx.ended && staleReuse(rq, e, answered)) return resolve(post(url, headers, payload, hops, true));
            reject(e);
          });
          rq.on("response", function (up) {
            answered = true;
            ctx.uplinks.push(up);
            var loc = up.statusCode >= 300 && up.statusCode < 400 ? up.headers.location : null;
            if (!loc) return resolve({ up: up });
            var next = null;
            try { next = new URL(loc, u); } catch (e) {}
            if (!next) return resolve({ up: up });
            if (next.origin !== u.origin) {
              up.resume();
              log("refused: " + p.id + " redirected to " + next.origin + " - the key is only sent to " + u.origin);
              return resolve({ refusal: "claude-desktop-extra custom models: provider \"" + p.id + "\" redirected to another host (" + next.origin +
                ") - the key is not sent there; check its base URL in Settings > Extra > Models" });
            }
            if (hops >= 3) return resolve({ up: up });
            up.resume();
            resolve(post(next.href, headers, payload, hops + 1, false));
          });
          rq.end(payload);
        });
      }
      function send(stripThinking, dropEffort) {
        var headers = native ? nativeHeaders(ctx.req.headers, p, sid) : outHeaders(ctx.req.headers, p, sid);
        var payload = Buffer.from(native ? JSON.stringify(nativeBody(body, m, stripThinking))
          : JSON.stringify(sanitize(body, r, { stripThinking: stripThinking, dropEffort: dropEffort })), "utf8");
        return post(target, headers, payload, 0, false);
      }
      var n = Array.isArray(body.messages) ? body.messages.length : 0;
      st.routed++;
      ctx.routeLabel = p.id + "/" + m.id;
      ctx.routeStart = Date.now();
      log("-> " + p.id + "/" + m.id + (native ? " (native" + (isCount ? ", count_tokens)" : ")") : "") +
        (info.viaWebSearch ? " (web search, instead of " + body.model + ")" : "") +
        " stream=" + !!body.stream + " messages=" + n + " tools=" + (Array.isArray(body.tools) ? body.tools.length : 0));

      function readError(up) {
        return readAll(up, ERROR_BODY_MAX).then(function (b) { return { buf: b }; },
          function (e) { return { buf: Buffer.alloc(0), tooLarge: e && e.code === "ETOOLARGE" }; });
      }
      function tooLarge() {
        log("<- " + p.id + "/" + m.id + " error body over " + ERROR_BODY_MAX + " bytes - not read");
        return sendError(res, 502, "api_error", "claude-desktop-extra custom models: provider \"" + p.id +
          "\" answered with an error body over " + ERROR_BODY_MAX + " bytes", { "x-should-retry": "false" });
      }
      (async function () {
        var strip = false, drop = false;
        var got = await send(strip, drop);
        var err = null;
        for (var tries = 0; tries < 2 && got.up && got.up.statusCode === 400; tries++) {
          err = await readError(got.up);
          if (err.tooLarge) break;
          var text = err.buf.toString("utf8");
          if (!native && !drop && effortRefused(text)) {
            drop = true;
            var sentEffort = body.output_config && body.output_config.effort;
            log("400 effort " + JSON.stringify(sentEffort) + " refused by " + p.id + " -> retry without effort (untick that level in Settings > Extra > Models): " + text.slice(0, 200));
          } else if (!strip && /thinking|signature/i.test(text) && !/thinking options type cannot be disabled/i.test(text)) {
            strip = true;
            log("400 thinking/signature -> retry without thinking blocks: " + text.slice(0, 200));
          } else break;
          err = null;
          got = await send(strip, drop);
        }
        if (ctx.ended) { if (got.up) got.up.destroy(); return; }
        if (got.refusal) { st.refused++; return sendError(res, 400, "invalid_request_error", got.refusal); }
        var up = got.up, status = up.statusCode;
        if (status < 200 || status >= 300) {
          if (!err) err = await readError(up);
          if (err.tooLarge) return tooLarge();
          var t2 = err.buf.toString("utf8");
          log("<- " + p.id + "/" + m.id + " HTTP " + status + " " + t2.slice(0, 300));
          // A provider 401/403 must not reach the CLI as such: it would take it
          // for its own OAuth token expiring (and the app for its login gone).
          // The provider's own words go to the log line above only: quoted
          // here they would read as the user's Claude login failing (see
          // LOGIN_FAILURE_TRIGGERS), and so would the status number.
          if (status === 401 || status === 403) {
            if (isCount) {
              // The context gauge asks often: a local estimate, and the
              // provider is not asked again for a minute (until its key changes).
              countBlocked.set(p.id, { until: Date.now() + COUNT_BLOCK_MS, key: keyOf(p) });
              log("<- " + p.id + "/" + m.id + " count_tokens refused (HTTP " + status + ") - answered locally, not asked again for " + (COUNT_BLOCK_MS / 1000) + " s");
              return sendJson(res, 200, { input_tokens: Math.ceil(info.text.length / 4) });
            }
            return sendError(res, 400, "invalid_request_error", keyless ? keylessRefusedText(p.id) : keyRefusedText(p.id), { "x-should-retry": "false" });
          }
          // Any other provider error whose text would read as a login failure
          // is said in our words too.
          if (readsAsLoginFailure(t2)) {
            return sendError(res, 400, "invalid_request_error", "claude-desktop-extra custom models: provider \"" + p.id +
              "\" answered with an error (HTTP " + status + ") whose text is in logs/custom-models.log - check the provider in Settings > Extra > Models",
              { "x-should-retry": "false" });
          }
          if ((status === 400 || status === 413) && overContext(t2)) {
            var msg = overContextMessage(t2, Math.ceil(info.text.length / 4), windowOf);
            if (msg) {
              log("<- " + p.id + "/" + m.id + " over the context window -> " + msg);
              return sendError(res, 400, "invalid_request_error", msg);
            }
          }
          return sendBuffered(res, up, err.buf);
        }
        // Success: the answer, decoded, usage logged, re-blocked when needed.
        var isSse = String(up.headers["content-type"] || "").indexOf("text/event-stream") !== -1;
        var stages = [up];
        var dec = decoderFor(up.headers["content-encoding"]);
        // An encoding zlib does not know is passed as it is, unread.
        var opaque = dec === undefined;
        if (opaque) dec = null;
        if (dec) stages.push(dec);
        if (!isCount && !opaque) stages.push(usageTap(p, m, isSse, log));
        var reblock = !native && body.stream === true && isSse && !isCount && !opaque;
        if (reblock) stages.push(reblocker(p, m, log));
        var rdrop = hopSet(up.headers), headers = Object.create(null);
        Object.keys(up.headers).forEach(function (k) {
          if (rdrop[k]) return;
          if ((dec || reblock) && k === "content-length") return;
          if (dec && k === "content-encoding") return;
          headers[k] = up.headers[k];
        });
        res.writeHead(status, headers);
        if (typeof res.flushHeaders === "function") res.flushHeaders();
        stages.push(res);
        streamMod.pipeline(stages, function (e2) {
          if (e2 && !ctx.ended) { try { up.destroy(); } catch (e) {} try { res.destroy(); } catch (e) {} }
        });
      })().catch(function (e) {
        if (ctx.ended) return;
        if (res.headersSent) { ctx.kill(); return; }
        if (isNetworkError(e)) {
          log("<- " + p.id + "/" + m.id + " cannot reach the provider: " + e.code + " " + e.message);
          return sendError(res, 502, "api_error", "claude-desktop-extra custom models: cannot reach provider \"" + p.id + "\" (" +
            e.code + ")", { "x-should-retry": "true" });
        }
        // A configuration error (a key or header with a line break, ...): a
        // retry cannot fix it. The message names the header, never its value.
        st.refused++;
        log("<- " + p.id + "/" + m.id + " request not sent: " + (e && e.code ? e.code + " " : "") + (e && e.message ? e.message : String(e)));
        sendError(res, 400, "invalid_request_error", "claude-desktop-extra custom models: the request to provider \"" + p.id +
          "\" could not be sent (" + (e && e.code ? e.code : "error") + ": " + String(e && e.message || "").slice(0, 200) +
          ") - check its settings in Settings > Extra > Models", { "x-should-retry": "false" });
      });
    }
    function sendBuffered(res, up, buf) {
      var rdrop = hopSet(up.headers), headers = Object.create(null);
      Object.keys(up.headers).forEach(function (k) {
        if (rdrop[k] || k === "content-length" || k === "content-encoding") return;
        headers[k] = up.headers[k];
      });
      headers["content-length"] = String(buf.length);
      res.writeHead(up.statusCode, headers);
      res.end(buf);
    }

    // ---- inspected requests --------------------------------------------------------
    // Every request whose path names the Messages API (any method, any
    // content type), and JSON bodies on other paths, are read whole and
    // parsed: the model ids in them decide. Nothing is pre-matched on the raw
    // text (a JSON escape would slip past a substring test).
    function readRoutes() {
      var cfg;
      try { cfg = getRoutes(); }
      catch (e) { log("routes unavailable (" + (e && e.message) + ") - custom ids are refused"); return null; }
      if (!cfg || typeof cfg !== "object" || typeof cfg.then === "function" || Array.isArray(cfg)) {
        log("routes unavailable (getRoutes() gave " + (cfg && typeof cfg.then === "function" ? "a Promise" : typeof cfg) + ") - custom ids are refused");
        return null;
      }
      return cfg;
    }
    // Is this (normalised) id one of ours? Configured, seen configured before,
    // listed as retired - or, while the routes cannot be read, any claude-*
    // id the Anthropic-family guard does not recognise as a real Claude id.
    function customId(norm, rs, strict) {
      if (rs.routes.has(norm) || known.has(norm)) return true;
      return strict && norm.indexOf(PREFIX) === 0 && !realClaudeId(norm);
    }
    function mentionsKnown(text, rs) {
      var low = text.toLowerCase(), hit = false;
      known.forEach(function (_v, alias) { if (!hit && low.indexOf(alias) !== -1) hit = true; });
      rs.routes.forEach(function (_v, alias) { if (!hit && low.indexOf(alias) !== -1) hit = true; });
      return hit;
    }
    // previous_message_id -> null, by replacing that one value in the
    // original text (nothing else re-serialised).
    function foreignPreviousId(ctx, info, body) {
      var d = body && body.diagnostics;
      if (!d || typeof d !== "object" || typeof d.previous_message_id !== "string" || /^msg_/.test(d.previous_message_id)) {
        return forward(ctx, info.pq, info.raw, false);
      }
      var de = entryOf(objectEntries(info.text, 0), "diagnostics").e;
      var pe = de ? entryOf(objectEntries(info.text, de.vs), "previous_message_id").e : null;
      if (!pe) throw new Error("previous_message_id not found in the raw body");
      log("previous_message_id " + d.previous_message_id.slice(0, 24) + " is not Anthropic's -> sent as null (model " + body.model + ")");
      return forward(ctx, info.pq, Buffer.from(spliceText(info.text, pe, "null"), "utf8"), true);
    }
    function pathClass(info) {
      return info.isMessages ? "messages" : info.isCount ? "count_tokens" : info.msgLike ? "another Messages API path" : "another path";
    }
    function passthrough(info, model, why) {
      if (DEBUG) log("passthrough " + pathClass(info) + " model=" + String(model).slice(0, 120) + " (" + why + ")");
    }

    function inspect(ctx, info) {
      var cfg = readRoutes(), cfgOk = !!cfg;
      // aliasHistoryLost: the app could not keep its list of retired aliases,
      // so - as for unreadable routes - every claude-* id that is neither
      // configured nor a real Claude id is refused.
      var strict = !cfgOk || cfg.aliasHistoryLost === true;
      var rs = buildRoutes(cfg, known);
      var body;
      try { body = JSON.parse(info.text); } catch (e) { body = undefined; }
      if (body === undefined) {
        // On a Messages API path a body the gateway cannot read (not JSON,
        // not UTF-8 - a UTF-16 probe) could name a custom model in a form it
        // cannot see: refused. An empty body (a GET) and other paths are
        // forwarded.
        if (info.msgLike && info.text.length > 0) {
          return refuse(ctx, 400, "invalid_request_error", "claude-desktop-extra custom models: a request on the Messages API could not be read",
            "refused: an unreadable body on " + pathClass(info) + (mentionsKnown(info.text, rs) ? " names a custom model" : ""));
        }
        return forward(ctx, info.pq, info.raw, false);
      }
      if (!body || typeof body !== "object" || Array.isArray(body)) return forward(ctx, info.pq, info.raw, false);
      var mo = modelsOf(info.text, body);
      if (!mo.ok || mo.dup) {
        return refuse(ctx, 400, "invalid_request_error", "claude-desktop-extra custom models: the request names its model " +
          (mo.ok ? "more than once" : "in a way the gateway cannot read") + " - not forwarded",
          "refused: a body on " + pathClass(info) + (mo.ok ? " names model twice" : " could not be scanned"));
      }
      var routePath = info.isMessages || info.isCount;
      if (!routePath) {
        var bad = mo.ids.filter(function (id) { return customId(normModel(id), rs, strict); });
        if (bad.length) {
          return refuse(ctx, 400, "invalid_request_error", "claude-desktop-extra custom models: " + normModel(bad[0]) +
            " is a custom model; only POST /v1/messages and count_tokens are routed",
            "refused: custom model " + normModel(bad[0]) + " on " + pathClass(info));
        }
        return forward(ctx, info.pq, info.raw, false);
      }
      if (typeof body.model !== "string") return forward(ctx, info.pq, info.raw, false);
      var requested = normModel(body.model);
      var r = null, viaWebSearch = false;
      if (info.isMessages && (rs.webSearchRoute || rs.webSearchAnthropic) && isWebSearchSubRequest(body)) {
        if (rs.webSearchRoute) { r = rs.webSearchRoute; viaWebSearch = true; }
        else if (requested !== normModel(rs.webSearchAnthropic)) {
          // An Anthropic model for the search: only the model value changes.
          var me = entryOf(objectEntries(info.text, 0), "model").e;
          if (!me) throw new Error("model not found in the raw body");
          log("web search -> " + rs.webSearchAnthropic + " (instead of " + requested + ", Anthropic)");
          return forward(ctx, info.pq, Buffer.from(spliceText(info.text, me, JSON.stringify(rs.webSearchAnthropic)), "utf8"), true);
        }
      }
      if (!r) r = rs.routes.get(requested) || null;
      if (!r) {
        if (customId(requested, rs, strict)) {
          if (info.isCount) return sendJson(ctx.res, 200, { input_tokens: Math.ceil(info.text.length / 4) });
          if (cfgOk && !known.has(requested)) {
            return refuse(ctx, 400, "invalid_request_error", "claude-desktop-extra custom models: " + requested +
              " is neither a configured custom model nor a Claude model (the app lost its list of removed models) - pick another model",
              "refused: " + requested + " while the alias history is lost");
          }
          if (!cfgOk && !known.has(requested)) {
            return refuse(ctx, 400, "invalid_request_error", "claude-desktop-extra custom models: " + requested +
              " is not a Claude model and custom model routing is unavailable right now (its settings could not be read) - pick another model",
              "refused: " + requested + " while the routes cannot be read");
          }
          return refuse(ctx, 400, "invalid_request_error",
            "claude-desktop-extra custom models: " + requested + " is no longer configured (removed, or custom models " +
            "turned off in Settings > Extra) - pick another model",
            "refused: " + requested + " is no longer configured; routes: " + describeRoutes(rs));
        }
        passthrough(info, requested, (cfgOk ? "not a custom model; routes: " + describeRoutes(rs) : "a Claude model; routes unavailable"));
        return info.isMessages ? foreignPreviousId(ctx, info, body) : forward(ctx, info.pq, info.raw, false);
      }
      if (ctx.req.method !== "POST") {
        return refuse(ctx, 400, "invalid_request_error", "claude-desktop-extra custom models: " + requested + " is a custom model; only POST is routed",
          "refused: custom model " + requested + " with method " + ctx.req.method);
      }
      return routeCustom(ctx, { body: body, route: r, isCount: info.isCount, isMessages: info.isMessages, viaWebSearch: viaWebSearch,
        pathname: info.pathname, search: info.search, text: info.text });
    }

    function readBody(ctx, cb) {
      var chunks = [], n = 0, over = false;
      ctx.req.on("data", function (c) {
        if (over) return;
        n += c.length;
        if (n > BODY_MAX) { over = true; chunks = []; return; }
        chunks.push(c);
      });
      ctx.req.on("end", function () {
        if (over) return cb(null, null);
        cb(null, chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, n));
      });
      ctx.req.on("error", function (e) { cb(e); });
    }

    function constantTimeEqual(a, b) {
      var ab = Buffer.from(String(a)), bb = Buffer.from(String(b));
      if (ab.length !== bb.length) { crypto.timingSafeEqual(bb, bb); return false; }
      return crypto.timingSafeEqual(ab, bb);
    }
    function safeDecode(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }
    function deny(ctx, why) {
      st.refused++;
      log("refused: " + why + " (" + ctx.req.method + ")");
      ctx.res.writeHead(403, { "content-type": "text/plain", "content-length": "9", connection: "close" });
      ctx.res.end("forbidden");
    }

    function onRequest(req, res) {
      var ctx = newCtx(req, res);
      try {
        var pq = req.url || "";
        if (useTcp) {
          // Checked before any body byte is read. A browser page cannot set
          // the secret, but it can be made to reach 127.0.0.1: no Origin, and
          // the Host must be the listener's own (DNS rebinding).
          if (req.headers.origin !== undefined) return deny(ctx, "a request with an Origin header");
          if (!st.address || req.headers.host !== "127.0.0.1:" + st.address.port) return deny(ctx, "a request for another Host");
          var seg = pq.slice(1, 1 + secret.length), after = pq.charAt(1 + secret.length);
          if (!secret || pq.charAt(0) !== "/" || !constantTimeEqual(seg, secret) || (after !== "" && after !== "/" && after !== "?")) {
            return deny(ctx, "a request without the gateway's secret");
          }
          pq = pq.slice(1 + secret.length);
          if (pq.charAt(0) !== "/") pq = "/" + pq;
        }
        if (pq.charAt(0) !== "/") return sendError(res, 400, "invalid_request_error", "claude-desktop-extra custom models gateway: origin-form request target expected");
        var qi = pq.indexOf("?");
        var pathname = qi === -1 ? pq : pq.slice(0, qi), search = qi === -1 ? "" : pq.slice(qi);
        var info = { pq: pq, pathname: pathname, search: search,
          msgLike: safeDecode(pathname).toLowerCase().indexOf("/v1/messages") !== -1,
          isMessages: req.method === "POST" && /\/v1\/messages$/.test(pathname),
          isCount: req.method === "POST" && /\/v1\/messages\/count_tokens$/.test(pathname) };
        var jsonish = /json/i.test(String(req.headers["content-type"] || ""));
        if (!info.msgLike && !jsonish) return forward(ctx, pq, null, false);
        readBody(ctx, function (err, raw) {
          if (ctx.ended) return;
          if (err) { ctx.kill(); return; }
          try {
            if (raw === null) {
              return refuse(ctx, 413, "request_too_large", "claude-desktop-extra custom models gateway: request body over " + BODY_MAX + " bytes",
                "refused: a request body over " + BODY_MAX + " bytes on " + pathClass(info));
            }
            info.raw = raw;
            decodeBuffer(raw, req.headers["content-encoding"], function (decErr, plain) {
              if (ctx.ended) return;
              try {
                if (decErr && decErr.code === "ETOOLARGE") {
                  return refuse(ctx, 413, "request_too_large", "claude-desktop-extra custom models gateway: decoded request body over " + BODY_MAX + " bytes",
                    "refused: a request body decoding to over " + BODY_MAX + " bytes on " + pathClass(info));
                }
                if (decErr) {
                  // Unreadable: on a Messages API path it is refused (it may
                  // name a custom model); elsewhere it is not ours to judge.
                  if (!info.msgLike) return forward(ctx, pq, raw, false);
                  return refuse(ctx, 415, "invalid_request_error", "claude-desktop-extra custom models gateway: unsupported content-encoding on the Messages API",
                    "refused: an unreadable content-encoding on " + pathClass(info));
                }
                info.text = plain.toString("utf8");
                inspect(ctx, info);
              } catch (e) { fail500(ctx, e); }
            });
          } catch (e) { fail500(ctx, e); }
        });
      } catch (e) { fail500(ctx, e); }
    }

    // ---- listener --------------------------------------------------------------------
    function checkDir(dir) {
      if (typeof dir !== "string" || !dir || !pathMod.isAbsolute(dir)) throw new Error("socketDir must be an absolute path");
      fs.mkdirSync(dir, { recursive: true, mode: 448 });
      var s = fs.lstatSync(dir);
      if (!s.isDirectory()) throw new Error("socketDir " + dir + " is not a directory");
      if (typeof process.getuid === "function" && s.uid !== process.getuid()) throw new Error("socketDir " + dir + " belongs to another user");
      if (s.mode & 63) throw new Error("socketDir " + dir + " is accessible to group or others (mode " + (s.mode & 511).toString(8) + ")");
    }
    function closeServer(srv) {
      return new Promise(function (resolve) {
        if (!srv) return resolve();
        try { srv.close(function () { resolve(); }); } catch (e) { resolve(); }
        if (typeof srv.closeAllConnections === "function") { try { srv.closeAllConnections(); } catch (e) {} }
      });
    }
    // One start at a time: concurrent callers share its promise. stop()
    // bumps `generation`; a listen that completes for an older generation
    // closes its own server and removes its socket.
    var generation = 0, pending = null, attemptDone = Promise.resolve();
    function start() {
      if (st.listening) return Promise.resolve();
      if (pending) return pending.promise;
      st.error = null;
      var gen = generation, settled = false, finish;
      attemptDone = new Promise(function (r) { finish = r; });
      var p = {};
      p.promise = new Promise(function (resolve, reject) { p.resolve = resolve; p.reject = reject; });
      p.settle = function (err) {
        if (settled) return;
        settled = true;
        if (pending === p) pending = null;
        if (err) p.reject(err); else p.resolve();
      };
      pending = p;
      var srv = null, sockPath = null;
      function failed(e) {
        st.listening = false;
        st.error = e && e.message ? e.message : String(e);
        log("gateway not started: " + st.error);
        closeServer(srv).then(function () {
          if (sockPath) { try { fs.unlinkSync(sockPath); } catch (x) {} }
          finish();
        });
        p.settle(e instanceof Error ? e : new Error(st.error));
      }
      try {
        if (!useTcp) {
          checkDir(opts.socketDir);
          sockPath = pathMod.join(opts.socketDir, "gw-" + crypto.randomBytes(6).toString("hex") + ".sock");
          if (Buffer.byteLength(sockPath) > SOCKET_PATH_MAX) {
            throw new Error("socket path " + sockPath + " is " + Buffer.byteLength(sockPath) + " bytes, over the " + SOCKET_PATH_MAX + "-byte limit - pick a shorter socketDir");
          }
        }
        var newSecret = useTcp ? crypto.randomBytes(32).toString("hex") : "";
        srv = http.createServer(onRequest);
        srv.requestTimeout = 0;
        srv.keepAliveTimeout = 120000;
        srv.on("connection", function (s) { sockets.add(s); s.on("close", function () { sockets.delete(s); }); });
        srv.on("clientError", function (e, s) { try { s.destroy(); } catch (x) {} });
        srv.once("error", failed);
        var onListen = function () {
          try {
            if (gen !== generation) {
              // stop() came first: this listener never goes live.
              closeServer(srv).then(function () {
                if (sockPath) { try { fs.unlinkSync(sockPath); } catch (x) {} }
                finish();
              });
              p.settle(new Error("gateway stopped before it was listening"));
              return;
            }
            if (!useTcp) {
              fs.chmodSync(sockPath, 384);
              var s = fs.lstatSync(sockPath);
              if (!s.isSocket() || (s.mode & 511) !== 384) throw new Error("socket " + sockPath + " has mode " + (s.mode & 511).toString(8) + ", not 600");
              st.socketPath = sockPath;
              st.address = null;
            } else {
              var a = srv.address();
              if (!a || a.address !== "127.0.0.1") throw new Error("listener is not on 127.0.0.1");
              st.address = { host: a.address, port: a.port };
              secret = newSecret;
            }
            srv.removeListener("error", failed);
            srv.on("error", function (e) {
              st.error = e && e.message ? e.message : String(e);
              st.listening = false;
              log("gateway error: " + st.error);
            });
            server = srv;
            st.listening = true;
            log("gateway listening on " + (useTcp ? "127.0.0.1:" + st.address.port + " (secret path)" : sockPath) + " -> " + upstreamOrigin);
            finish();
            p.settle(null);
          } catch (e) { failed(e); }
        };
        if (useTcp) srv.listen({ host: "127.0.0.1", port: 0, exclusive: true }, onListen);
        else srv.listen({ path: sockPath, exclusive: true }, onListen);
      } catch (e) { failed(e); }
      return p.promise;
    }
    // Always settles. A start still pending is rejected; its listener, should
    // it come up later, closes itself (see onListen).
    function stop() {
      generation++;
      if (pending) pending.settle(new Error("gateway stopped before it was listening"));
      return attemptDone.then(function () {
        var srv = server;
        server = null;
        var sock = st.socketPath;
        st.listening = false;
        st.socketPath = null;
        st.address = null;
        secret = "";
        active.forEach(function (ctx) { ctx.kill(); });
        active.clear();
        sockets.forEach(function (s) { try { s.destroy(); } catch (e) {} });
        sockets.clear();
        if (ownTransport.destroy) ownTransport.destroy();
        return closeServer(srv).then(function () {
          if (sock) { try { fs.unlinkSync(sock); } catch (e) {} }
        });
      }).catch(function () {});
    }
    function state() {
      var o = { listening: st.listening, error: st.error, forwarded: st.forwarded, routed: st.routed, refused: st.refused };
      if (useTcp) o.address = st.address ? { host: st.address.host, port: st.address.port } : null;
      else o.socketPath = st.socketPath;
      return o;
    }
    function env() {
      if (!st.listening) return {};
      if (useTcp) {
        return { ANTHROPIC_BASE_URL: "http://127.0.0.1:" + st.address.port + "/" + secret,
          _CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL: "1" };
      }
      return { ANTHROPIC_UNIX_SOCKET: st.socketPath, ANTHROPIC_BASE_URL: UNIX_BASE_URL,
        _CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL: "1" };
    }
    function noProxy() { return useTcp && st.listening ? "127.0.0.1" : ""; }

    var api = { start: start, stop: stop, state: state, env: env, noProxy: noProxy };
    if (opts.selftest === true) {
      api.internals = {
        sanitize: sanitize, adaptiveClaude: adaptiveClaude, portableRegex: portableRegex, portableSchema: portableSchema,
        effortTable: effortTable, buildRoutes: buildRoutes, describeRoutes: describeRoutes, overContext: overContext,
        overContextMessage: overContextMessage, nativeBody: nativeBody, route: onRequest, known: known,
        normModel: normModel, realClaudeId: realClaudeId, LOGIN_FAILURE_TRIGGERS: LOGIN_FAILURE_TRIGGERS,
        LOGIN_FAILURE_PROSE: LOGIN_FAILURE_PROSE, modelsOf: modelsOf, isNetworkError: isNetworkError,
        serverAddress: function () { return server ? server.address() : null; },
        agentCount: function () { return ownTransport.size(); }
      };
    }
    return api;
  }

  globalThis.__cdbCmGateway = Object.freeze({ create: create });
})();
