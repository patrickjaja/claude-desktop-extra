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
 *                        (shape below); keys are never cached beyond the request.
 *                        Return the same object while nothing changed: what the
 *                        gateway learned about a model lasts as long as it does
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
 *       extraBody?: { field: value },      added to each Messages request body
 *                                          (never on a native provider)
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

  // Tool ids. A provider gets its history's ids as they are: they may carry
  // state (Gemini's thought signature, "::gts::" through TrustedRouter and
  // "__thought__" through LiteLLM) or be the provider's own format. Rewritten are
  // - for Anthropic, always, those its documented pattern refuses (toolId);
  // - for a model that refused one, those outside the pattern and length that
  //   Claude and OpenAI models take (m.cleanIds);
  // - for a Gemini that refused the thought signature, those that carry none:
  //   they get the value with which Google skips the check (m.skipSignatures).
  // The same id always gives the same replacement, made from the original one,
  // so call and result still match.
  var ANTHROPIC_ID_RE = /^[a-zA-Z0-9_-]+$/;
  var CLEAN_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
  function idHash(id) { return crypto.createHash("sha256").update(id, "utf8").digest("hex").slice(0, 24); }
  function foreignToolId(id) { return typeof id === "string" && !ANTHROPIC_ID_RE.test(id); }
  function toolId(id) { return foreignToolId(id) ? "toolu_" + idHash(id) : id; }
  function isGemini(m) { return /(^|\/)gemini/i.test(m.id); }
  function hasThoughtSignature(id) { return typeof id === "string" && /::gts::|__thought__/.test(id); }
  function toolIdFor(id, m) {
    if (typeof id !== "string") return id;
    if (isGemini(m)) {
      if (hasThoughtSignature(id)) return id;
      if (m.skipSignatures === true) return "call_" + idHash(id) + "::gts::skip_thought_signature_validator";
    }
    return m.cleanIds === true && !CLEAN_ID_RE.test(id) ? "toolu_" + idHash(id) : id;
  }
  // A router's own encrypted reasoning: "<router>.reasoning:...", where <router> is
  // a label of its host name (openrouter.reasoning: at openrouter.ai).
  function ownReasoning(data, p) {
    var r = typeof data === "string" ? /^([\w-]{1,64})\.reasoning:/.exec(data) : null;
    try { return !!r && new URL(providerBase(p)).hostname.split(".").indexOf(r[1].toLowerCase()) !== -1; } catch (e) { return false; }
  }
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
        return [{ type: "tool_use", id: toolIdFor(b.id, m), name: b.name, input: b.input == null ? {} : b.input }];
      case "tool_result": {
        var out = { type: "tool_result", tool_use_id: toolIdFor(b.tool_use_id, m) };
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
      // Encrypted reasoning. A router gets its own back (OpenRouter's for OpenAI,
      // Grok and Gemini models): without it the model reasons again on every
      // turn. It means nothing to any other provider.
      case "redacted_thinking": {
        if (stripThinking || !ownReasoning(b.data, m.provider)) return [];
        var sealed = Object.assign({}, b);
        delete sealed.cache_control;
        return [sealed];
      }
      case "document": {
        var src = b.source || {};
        if (src.type === "text" && typeof src.data === "string") return [textBlock(src.data)];
        return [textBlock("[document omitted: " + (b.title || src.media_type || "unsupported") + "]")];
      }
      case "server_tool_use":
      case "web_search_tool_result": {
        // A copy: the cache marker is decided by cleanMessages.
        var server = Object.assign({}, b);
        delete server.cache_control;
        return [server];
      }
      default:
        return [];
    }
  }

  // The CLI's cache marker, or null: only the documented shape is passed on.
  function cacheMarker(b, keep) {
    var c = keep && b ? b.cache_control : null;
    if (!c || typeof c !== "object" || c.type !== "ephemeral") return null;
    if (c.ttl !== undefined && c.ttl !== "5m" && c.ttl !== "1h") return null;
    return c.ttl === undefined ? { type: "ephemeral" } : { type: "ephemeral", ttl: c.ttl };
  }
  // out is a block of ours, never the CLI's own object - but for a thinking
  // block, which goes out as it came.
  function withMarker(out, b, keep) {
    var c = cacheMarker(b, keep);
    if (c && out.type !== "thinking" && out.type !== "redacted_thinking") out.cache_control = c;
    return out;
  }
  // Tool results first, in the order of the calls they answer: some models
  // (MiniMax, Gemini Flash Lite) match them by position. Results without a
  // call keep their order after them, everything else follows. A cache marker on
  // the last result stays on whichever is last now.
  function sortToolResults(content, calls) {
    var results = content.filter(function (b) { return b.type === "tool_result"; });
    if (!results.length) return content;
    var at = Object.create(null);
    calls.forEach(function (b, i) { if (b.type === "tool_use" && at[b.id] === undefined) at[b.id] = i; });
    var place = function (b) { return at[b.tool_use_id] === undefined ? calls.length : at[b.tool_use_id]; };
    var last = results[results.length - 1], marker = last.cache_control;
    results.sort(function (a, b) { return place(a) - place(b); });
    if (marker && results[results.length - 1] !== last) {
      delete last.cache_control;
      results[results.length - 1].cache_control = marker;
    }
    return results.concat(content.filter(function (b) { return b.type !== "tool_result"; }));
  }
  function cleanMessages(messages, m, stripThinking, keepMarkers) {
    if (!Array.isArray(messages)) return [];
    var out = [];
    messages.forEach(function (msg) {
      if (!msg || typeof msg !== "object") return;
      var content = msg.content;
      if (typeof content === "string") content = [textBlock(content)];
      else if (Array.isArray(content)) {
        var flat = [];
        content.forEach(function (b) {
          var clean = cleanBlock(b, m, stripThinking);
          if (clean.length) withMarker(clean[clean.length - 1], b, keepMarkers);
          flat.push.apply(flat, clean);
        });
        content = flat;
      } else content = [];
      // Mid-conversation system messages are folded into user text.
      var role = msg.role === "assistant" ? "assistant" : "user";
      if (msg.role === "system") {
        content = content.map(function (b) { return b.type === "text" ? withMarker(textBlock("[system] " + b.text), b, keepMarkers) : b; });
      }
      if (!content.length) content = [textBlock("(untransferable content omitted)")];
      var prev = out[out.length - 1];
      if (prev && prev.role === role) prev.content.push.apply(prev.content, content);
      else out.push({ role: role, content: content });
    });
    out.forEach(function (msg, i) {
      if (msg.role === "user") msg.content = sortToolResults(msg.content, i ? out[i - 1].content : []);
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

  // What a refusal is about: topics, not anybody's sentence. A topic alone changes
  // nothing for good - see the steps in routeCustom - so a pattern may be wide; it
  // is narrowed only where a wrong guess would cost the user something.
  // The first two are also in js/custom_models_main.js (a test compares).
  var THINKING_RE = /thinking|adaptive|reasoning(?!.?effort)/i;
  var EFFORT_RE = /effort/i;
  var TOPIC = {
    outputTokens: /max_(?:\w{1,20}_)?tokens|(?:output|completion|generated|new|maximum) tokens/i,
    // The number of tools, not one of them (tools[3], tools.3).
    toolCount: /\btools\b(?![\[.]\d)|function declarations/i,
    // The word, not the max of max_tokens.
    limit: /\bmax(?:imum)?\b|limit|at most|up to|exceed|too (?:many|long)|(?:more|greater|less|lower) than|between|range|<=/i,
    image: /\bimage|\bvision\b/i,
    toolId: /(?:tool|call)\w{0,12}(?:\W{1,3}\w{1,10}){0,2}[\W_]{1,3}id(?:s|entifiers?)?\b/i,
    // "Invalid argument" and nothing after it names no cause: a schema, so far.
    schema: /schema|function_?declaration|\btools?\W{0,3}\d|invalid argument\W*$/i,
    markers: /cache.?control|\bttl\b/i,
    signature: /signature/i,
    toolChoice: /tool.?choice/i
  };
  // Not that topic after all. About the prompt, the thinking budget or money:
  var NOT_OUTPUT_RE = /context|\binputs?\b|prompt|budget|credit|afford/i;
  // and about a tool's text or name, or the size of all.
  var NOT_COUNT_RE = /\bnames?\b|character|token|schema|propert|\bsize|byte|\b[kmg]i?b\b/i;
  // About this request or its history, not about the model.
  var HISTORY_RE = /signature|tool_choice|must be passed back|reasoning_content|(?:messages|input|contents?|parts)(?:\.|\[)\d/i;
  // A 403 that refuses a named part of the request; any other means the key.
  // The name of that part ("" when it cannot be told), or null.
  var NOT_TAKEN = "(?:not (?:allowed|permitted|supported)|unsupported|unknown|unrecognized|invalid)";
  var PARAMETER_RE = new RegExp(NOT_TAKEN + " (?:request )?(?:parameter|field|argument)s?\\b|" +
    "\\b(?:parameter|field|argument)s?(?:\\W{1,4}([\\w.\\[\\]-]{1,64}))?\\W{1,4}(?:is |are )?" + NOT_TAKEN + "\\b", "i");
  function refusedParameter(said) {
    var r = /api.?key/i.test(said) ? null : PARAMETER_RE.exec(said);
    return r && (r[1] || (/^\W{1,4}([\w.\[\]-]{1,64})/.exec(said.slice(r.index + r[0].length)) || ["", ""])[1]);
  }
  // The limit a refusal states: the largest number in it below what was sent.
  // Not one that is part of a name, a date or a version, nor an error code in
  // parentheses at the end. `min`: smaller ones are
  // status codes or positions, never such a limit.
  var MIN_OUTPUT_LIMIT = 1024;
  var MIN_TOOL_LIMIT = 8;
  function statedLimit(said, below, min) {
    return (said.replace(/\(\s*(?:code\W*)?\d+\s*\)\W*$/i, "").match(/(?<![\w.\-])(?:\d{1,3}(?:,\d{3})+|\d{1,9})(?!\w|[.\-]\d)/g) || []).reduce(function (best, t) {
      var n = Number(t.replace(/,/g, ""));
      return n >= min && n < below && n > best ? n : best;
    }, 0);
  }
  // A refusal without what differs between two answers of the same kind: the ids
  // of the request and the time.
  function withoutIds(said) {
    return said.replace(/\d{4}-\d\d-\d\d[T ][\d:.,]+/g, "#").replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, "#")
      .replace(/[A-Za-z0-9]{8,}/g, function (t) { return /\d/.test(t) ? "#" : t; });
  }
  // About one request, not the model: a cache marker refused with a count or a
  // length (a number that is not a position), thinking or effort next to a
  // sampling parameter or max_tokens, a form of thinking that does not go with the
  // conversation. Cured for that request, never remembered. (Not any "turn":
  // OpenAI's refusal of thinking next to tools speaks of tool turns.)
  function aboutRequest(option, said) {
    if (option === "noMarkers") return /(?<![\w.\-\[])\d{1,9}(?![\w\]]|[.\-]\d)/.test(said);
    if (option === "thinkMode" && /\b(?:messages?|history|blocks?)\b(?!\\?")|\b(?:assistant|user|previous|last|final) turns?\b/i.test(said)) return true;
    return (option === "thinkMode" || option === "noEffort") && /temperature|top_[pk]\b|max_tokens/i.test(said);
  }
  // The provider's own sentence. The body also repeats the upstream's answer
  // (metadata.raw), which can match by accident; it is read only where the
  // message says nothing (OpenRouter's "Provider returned error", with the
  // metadata inside the error or next to it). Google wraps the object in an array. Cut: the rules run on the main process, and an error
  // body may be megabytes long.
  var SAID_MAX = 16 * 1024;
  function errorMessage(text, inner) {
    var said = "";
    try {
      var j = JSON.parse(text);
      if (Array.isArray(j)) j = j[0];
      var e = j && (j.error || j);
      said = typeof e === "string" ? e : e && typeof e.message === "string" ? e.message : "";
      if (!inner && /^provider returned error\.?$/i.test(said.trim())) {
        var raw = [e.metadata, j.metadata].map(function (x) { return x && x.raw; }).filter(function (x) { return typeof x === "string" && x; })[0];
        if (raw) return errorMessage(raw, true);
      }
    } catch (x) {}
    return (said || text).slice(0, SAID_MAX);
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
  // Below this a schema is passed on as it is: the walks here are recursive.
  var SCHEMA_DEPTH_MAX = 200;
  function portableSchema(v, depth) {
    depth = depth || 0;
    if (depth > SCHEMA_DEPTH_MAX) return v;
    if (Array.isArray(v)) return v.map(function (x) { return portableSchema(x, depth + 1); });
    if (!v || typeof v !== "object") return v;
    var o = Object.create(null);
    Object.keys(v).forEach(function (k) {
      var x = v[k];
      if (SCHEMA_DATA_KEYS[k] === 1) o[k] = x;
      else if (k === "pattern" && typeof x === "string") o[k] = portableRegex(x);
      else if (k === "patternProperties" && x && typeof x === "object" && !Array.isArray(x)) {
        o[k] = Object.create(null);
        Object.keys(x).forEach(function (re) { o[k][portableRegex(re)] = portableSchema(x[re], depth + 1); });
      } else o[k] = portableSchema(x, depth + 1);
    });
    return o;
  }

  // Tool schemas for validators that want more than JSON Schema does. Always:
  // `items` on an array, a `type` on an enum whose values share one - both mean
  // the same as before. After a refusal, in two levels. 1 is about structure: a
  // type list becomes anyOf, the top level a plain object, and the keywords for
  // the size of a collection go, with those the refusal names. 2 drops what a
  // validator might not know besides, and writes enum values as strings (other
  // enums go). What is dropped is meant to allow more: a oneOf whose branches lost
  // something becomes anyOf, a not / if / contains that did goes as a whole.
  var SCHEMA_MAPS = { properties: 1, patternProperties: 1, "$defs": 1, definitions: 1, dependentSchemas: 1 };
  var SCHEMA_CHILDREN = { items: 1, prefixItems: 1, additionalItems: 1, additionalProperties: 1, contains: 1, propertyNames: 1,
    unevaluatedItems: 1, unevaluatedProperties: 1, not: 1, "if": 1, then: 1, "else": 1, anyOf: 1, oneOf: 1, allOf: 1 };
  var SCHEMA_SIZES = ["maxItems", "minItems", "uniqueItems", "maxProperties", "minProperties"];
  var SCHEMA_LOSSY = ["minLength", "maxLength", "pattern", "format", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf",
    "additionalProperties", "patternProperties", "propertyNames", "unevaluatedProperties", "unevaluatedItems", "additionalItems",
    "prefixItems", "contains", "minContains", "maxContains", "not", "if", "then", "else", "dependentSchemas", "dependentRequired", "default", "examples",
    "$schema", "$id", "$comment", "readOnly", "writeOnly", "deprecated"];
  // Keywords that go together: one means nothing, or something else, alone.
  var SCHEMA_UNITS = [["if", "then", "else"], ["contains", "minContains", "maxContains"], ["not"]];
  // The keywords of the rewrite a refusal names. One that is an English word as
  // well counts in quotes only. None where it is about the top level, which level 1
  // rebuilds anyway.
  function namedKeywords(said) {
    return /top.?level/i.test(said) ? [] : SCHEMA_LOSSY.concat("oneOf").filter(function (k) {
      var word = k.replace("$", "\\$");
      return new RegExp(/[A-Z$]|^(?:pattern|format)$/.test(k) ? "(?<![\\w$])" + word + "(?!\\w)" : "[\x22\x27\x60]" + word + "[\\\\\x22\x27\x60]").test(said);
    });
  }
  var TYPE_KEYS = {
    array: ["items", "prefixItems", "contains", "minContains", "maxContains", "minItems", "maxItems", "uniqueItems"],
    object: ["properties", "required", "additionalProperties", "patternProperties", "propertyNames", "minProperties", "maxProperties"],
    string: ["minLength", "maxLength", "pattern", "format"],
    integer: ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf"],
    number: ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf"]
  };
  function valueType(v) {
    return v === null ? "null" : Array.isArray(v) ? "array" : typeof v === "number" ? (Number.isInteger(v) ? "integer" : "number") : typeof v;
  }
  function ofType(v, type) { var t = valueType(v); return t === type || (type === "number" && t === "integer"); }
  function sharedType(values) {
    return ["string", "integer", "number", "boolean"].filter(function (t) {
      return values.length > 0 && values.every(function (v) { return ofType(v, t); });
    })[0];
  }
  function textEnum(o) {
    if (!Array.isArray(o.enum)) return;
    if (o.type === "string" && o.enum.every(function (v) { return typeof v === "string" || v === null; })) return;
    if ((o.type === "integer" || o.type === "number") && o.enum.every(function (v) { return typeof v === "number"; })) o.enum = o.enum.map(String);
    else delete o.enum;
  }
  function typeListAsAnyOf(o, level) {
    var types = o.type.filter(function (t) { return typeof t === "string"; });
    if (types.length > 1 && Array.isArray(o.anyOf)) {
      // Both must hold: each branch without a type of its own gets each of them.
      o.anyOf = [].concat.apply([], o.anyOf.map(function (b) {
        if (!b || typeof b !== "object" || b.type !== undefined) return [b];
        return types.map(function (t) { return Object.assign(Object.create(null), { type: t }, b); });
      }));
      delete o.type;
      if (level > 1) textEnum(o);
      return;
    }
    var branches = [];
    types.forEach(function (t) {
      var b = Object.assign(Object.create(null), { type: t });
      (TYPE_KEYS[t] || []).forEach(function (k) { if (o[k] !== undefined) b[k] = o[k]; });
      if (Array.isArray(o.enum)) {
        b.enum = o.enum.filter(function (v) { return ofType(v, t); });
        if (!b.enum.length) return;
        if (t === "null") delete b.enum;
      }
      if (level > 1) textEnum(b);
      branches.push(b);
    });
    delete o.type;
    delete o.enum;
    Object.keys(TYPE_KEYS).forEach(function (t) { TYPE_KEYS[t].forEach(function (k) { delete o[k]; }); });
    if (branches.length === 1) Object.assign(o, branches[0]);
    else if (branches.length) o.anyOf = branches;
  }
  // strict: { level, drop: the keywords to drop, dropped: how many were }.
  function toolSchema(v, strict, depth) {
    depth = depth || 0;
    if (depth > SCHEMA_DEPTH_MAX) return v;
    if (Array.isArray(v)) return v.map(function (x) { return toolSchema(x, strict, depth + 1); });
    if (!v || typeof v !== "object") return v;
    var o = Object.create(null), level = strict.level, loose = Object.create(null);
    Object.keys(v).forEach(function (k) {
      var x = v[k], before = strict.dropped;
      if (SCHEMA_MAPS[k] === 1 && x && typeof x === "object" && !Array.isArray(x)) {
        o[k] = Object.create(null);
        Object.keys(x).forEach(function (name) { o[k][name] = toolSchema(x[name], strict, depth + 1); });
      } else o[k] = SCHEMA_CHILDREN[k] === 1 ? toolSchema(x, strict, depth + 1) : x;
      if (strict.dropped !== before) loose[k] = 1;
    });
    if ((o.type === "array" || (Array.isArray(o.type) && o.type.indexOf("array") !== -1)) && o.items === undefined &&
        (level > 0 || (o.prefixItems === undefined && o.unevaluatedItems === undefined))) o.items = {};
    if (level > 1 && o.const !== undefined) {
      if (o.enum === undefined) o.enum = [o.const];
      delete o.const;
    }
    if (Array.isArray(o.enum) && o.type === undefined) {
      var t = sharedType(o.enum);
      if (t) o.type = t;
    }
    if (level > 0) {
      var gone = Object.create(null), drop = function (k) { if (o[k] !== undefined) { delete o[k]; gone[k] = 1; strict.dropped++; } };
      // What a reference leads to may lose something too.
      if (o.$ref !== undefined) strict.dropped++;
      strict.drop.forEach(function (k) { if (k !== "oneOf") drop(k); });
      SCHEMA_UNITS.forEach(function (unit) {
        if (unit.some(function (k) { return strict.drop.indexOf(k) !== -1; }) || loose[unit[0]]) unit.forEach(drop);
      });
      // Keywords about "the rest" would now also hold for what a dropped one covered.
      if (gone.prefixItems && o.items !== undefined) o.items = {};
      if (gone.patternProperties) drop("additionalProperties");
      if (gone.prefixItems || gone.patternProperties || gone.if || gone.contains) ["unevaluatedItems", "unevaluatedProperties"].forEach(drop);
      if (Array.isArray(o.type)) typeListAsAnyOf(o, level);
      else if (level > 1) textEnum(o);
      if (Array.isArray(o.oneOf) && (level > 1 || loose.oneOf || strict.drop.indexOf("oneOf") !== -1)) {
        if (o.anyOf === undefined) o.anyOf = o.oneOf;
        else o.allOf = (Array.isArray(o.allOf) ? o.allOf : []).concat({ anyOf: o.oneOf });
        drop("oneOf");
      }
    }
    return o;
  }
  // What a local reference (#/...) points to, or undefined.
  function pointed(root, ref) {
    if (typeof ref !== "string" || ref.indexOf("#/") !== 0) return undefined;
    try {
      return ref.slice(2).split("/").reduce(function (at, k) {
        k = decodeURIComponent(k).replace(/~1/g, "/").replace(/~0/g, "~");
        return at && typeof at === "object" && Object.prototype.hasOwnProperty.call(at, k) ? at[k] : undefined;
      }, root);
    } catch (e) { return undefined; }
  }
  // The definition it points to (#/$defs/A), or undefined.
  function localRef(root, ref) { return /^#\/(?:\$defs|definitions)\/./.test(ref) ? pointed(root, ref) : undefined; }
  // Some take only a plain object at the top: the properties of the branches
  // move up, so the model still knows them. One that differs between
  // the branches of an anyOf / oneOf (a discriminator) keeps every form. A branch
  // that points to a definition of the schema is followed; what cannot be (a
  // reference elsewhere or in a circle, too many or too deep) is left out and
  // reported: a vaguer tool is better than a refused request. `required` keeps
  // what every variant requires; what only some do is said in a sentence for the
  // tool's description (on.note), or the model leaves such a field out.
  // A circle ends at the depth limit, or at this many branches.
  var BRANCHES_MAX = 1000;
  var VARIANTS_NOTE_MAX = 500;
  // ' Variants: kind "email" requires address; kind "sms" requires number.' - from
  // property names and const / single enum values only, never the schema's texts.
  // variants: [{ props, required } | null], known: the fields required anyway.
  function variantsNote(variants, known, max) {
    var fixed = function (v, n) {
      var x = v.props[n], value = x && typeof x === "object" ? (x.const !== undefined ? x.const : Array.isArray(x.enum) && x.enum.length === 1 ? x.enum[0] : undefined) : undefined;
      return (typeof value === "string" && value.length <= 40) || typeof value === "number" || typeof value === "boolean" ? JSON.stringify(value) : "";
    };
    var real = variants.filter(Boolean);
    var tag = real.length < 2 ? undefined : Object.keys(real[0].props).filter(function (n) {
      var values = real.map(function (v) { return fixed(v, n); });
      return values.every(function (x, i) { return x && values.indexOf(x) === i; });
    })[0];
    var parts = [];
    variants.forEach(function (v, i) {
      var need = v ? v.required.filter(function (n) { return n !== tag && known.indexOf(n) === -1; }) : [];
      if (need.length) parts.push((tag === undefined ? "variant " + (i + 1) : tag + " " + fixed(v, tag)) + " requires " + need.join(", "));
    });
    var text = tag === undefined ? " V" : " Variants: ", used = 0;
    if (tag === undefined && parts.length) parts[0] = parts[0].slice(1);
    // Cut between two variants.
    while (used < parts.length && text.length + parts[used].length + (used ? 2 : 0) + (used + 1 < parts.length ? 5 : 1) <= max) {
      text += (used ? "; " : "") + parts[used];
      used++;
    }
    return used ? text + (used < parts.length ? "; ..." : ".") : "";
  }
  function plainTopLevel(o, on) {
    var every = Object.create(null), some = Object.create(null), required = Array.isArray(o.required) ? o.required.slice() : [];
    var seen = 0, lost = false, groups = [];
    function add(map, props) {
      Object.keys(props && typeof props === "object" ? props : {}).forEach(function (n) {
        var forms = map[n] = map[n] || [], j = JSON.stringify(props[n]);
        if (!forms.some(function (x) { return JSON.stringify(x) === j; })) forms.push(props[n]);
      });
    }
    function walk(b, always, depth) {
      if (!b || typeof b !== "object") return;
      if (depth > SCHEMA_DEPTH_MAX || ++seen > BRANCHES_MAX) { lost = true; return; }
      if (b.$ref !== undefined) {
        var target = localRef(o, b.$ref);
        if (target === undefined) lost = true;
        else walk(target, always, depth + 1);
      }
      if (b !== o) {
        add(always ? every : some, b.properties);
        if (always && Array.isArray(b.required)) b.required.forEach(function (n) { if (required.indexOf(n) === -1) required.push(n); });
      }
      ["anyOf", "oneOf", "allOf"].forEach(function (k) {
        if (!Array.isArray(b[k])) return;
        if (always && k !== "allOf") groups.push(b[k]);
        b[k].forEach(function (x) { walk(x, always && k === "allOf", depth + 1); });
      });
    }
    // What one variant has and requires, as far as it can be followed (the rest
    // could only require more); null when nothing of it can.
    function variant(b, depth) {
      if (!b || typeof b !== "object" || depth > SCHEMA_DEPTH_MAX || ++seen > 2 * BRANCHES_MAX) return null;
      var v = { props: Object.create(null), required: [] };
      var parts = Array.isArray(b.allOf) ? b.allOf.slice() : [];
      if (b.$ref !== undefined) parts.unshift(localRef(o, b.$ref));
      var known = parts.filter(function (x) {
        var part = variant(x, depth + 1);
        if (!part) return false;
        Object.assign(v.props, part.props);
        part.required.forEach(function (n) { if (v.required.indexOf(n) === -1) v.required.push(n); });
        return true;
      });
      if (known.length < parts.length && !b.properties && !b.required && !known.length) return null;
      if (b.properties && typeof b.properties === "object") Object.assign(v.props, b.properties);
      (Array.isArray(b.required) ? b.required : []).forEach(function (n) { if (typeof n === "string" && v.required.indexOf(n) === -1) v.required.push(n); });
      return v;
    }
    walk(o, true, 0);
    if (lost && on && on.lost) on.lost();
    groups = groups.map(function (g) { return g.map(function (b) { return variant(b, 0); }); });
    groups.forEach(function (g) {
      (g[0] ? g[0].required : []).forEach(function (n) {
        if (required.indexOf(n) === -1 && g.every(function (v) { return v && v.required.indexOf(n) !== -1; })) required.push(n);
      });
    });
    var note = "";
    groups.forEach(function (g) { note += variantsNote(g, required, VARIANTS_NOTE_MAX - note.length); });
    if (note && on && on.note) on.note(note);
    var props = Object.create(null);
    Object.keys(some).forEach(function (n) { props[n] = some[n].length === 1 ? some[n][0] : { anyOf: some[n] }; });
    Object.keys(every).forEach(function (n) { props[n] = every[n].length === 1 ? every[n][0] : { allOf: every[n] }; });
    var out = Object.assign(Object.create(null), o, { type: "object", properties: Object.assign(props, o.properties) });
    ["$ref", "anyOf", "oneOf", "allOf", "enum", "const", "not"].forEach(function (k) { delete out[k]; });
    if (required.length) out.required = required;
    return out;
  }
  // wanted: 0, or what a refusal led to: "1", "1 <keywords to drop>", "2".
  function inputSchema(schema, wanted, on) {
    var level = parseInt(wanted, 10) || 0;
    var drop = SCHEMA_SIZES.concat(level > 1 ? SCHEMA_LOSSY : String(wanted).split(/[ ,]/).slice(1));
    // A tool's input is an object, whatever else a type list at the top allows.
    if (level > 0 && Array.isArray(schema.type) && schema.type.indexOf("object") !== -1) schema = Object.assign({}, schema, { type: "object" });
    // As ordinary objects: V8 serialises those however deep they are, objects
    // without a prototype only to some 2000 levels (this throws then, and the
    // schema goes out as it came).
    function plain(level) { return JSON.stringify(toolSchema(portableSchema(schema), { level: level, drop: drop, dropped: 0 })); }
    var text = plain(level), refs = level > 0 ? text.match(/"\$ref":"(?:[^"\\]|\\.)*"/g) || [] : [];
    var out = JSON.parse(text);
    if (level === 0 || Array.isArray(out)) return out;
    // A reference into a part that moved: that part stays where it is.
    function whole(o) {
      return refs.every(function (x) { x = JSON.parse(x.slice(7)); return pointed(schema, x) === undefined || pointed(o, x) !== undefined; });
    }
    var said = [], flat = JSON.parse(JSON.stringify(plainTopLevel(out, { lost: function () { said.push(1); }, note: function (text) { said.note = text; } })));
    if (whole(flat)) {
      if (said.length && on.lost) on.lost();
      if (said.note && on.note) on.note(said.note);
      return flat;
    }
    if (on.lost) on.lost();
    return whole(out) ? out : JSON.parse(plain(0));
  }

  // At most `max` tools, in their order: first the one tool_choice names, then
  // those the history has used, the CLI's own, and the MCP servers'.
  function isMcpTool(name) { return String(name).indexOf("mcp__") === 0; }
  function limitTools(tools, max, body) {
    if (!max || tools.length <= max) return tools;
    var used = Object.create(null);
    var forced = body.tool_choice && body.tool_choice.name;
    (Array.isArray(body.messages) ? body.messages : []).forEach(function (msg) {
      (msg && Array.isArray(msg.content) ? msg.content : []).forEach(function (b) { if (b && b.type === "tool_use" && typeof b.name === "string") used[b.name] = 1; });
    });
    var rank = function (t) { return t.name === forced ? -1 : used[t.name] === 1 ? 0 : isMcpTool(t.name) ? 2 : 1; };
    var kept = tools.slice().sort(function (a, b) { return rank(a) - rank(b); }).slice(0, max);
    return tools.filter(function (t) { return kept.indexOf(t) !== -1; });
  }

  // The id without a gateway's prefix (vendor/, bedrock's us.anthropic.) and
  // [1m], a dotted version written with a dash.
  function bareModelId(rawId) {
    var s = String(rawId || "").toLowerCase().trim().replace(/\[[12]m\]$/, "");
    var slash = s.lastIndexOf("/");
    if (slash !== -1) s = s.slice(slash + 1);
    var br = /^(?:[a-z0-9-]+\.)?anthropic\.(claude-.*?)(?::\d+)?$/.exec(s);
    if (br) s = br[1];
    return s.replace(/(claude-[a-z]+-\d{1,2})\.(?=\d)/, "$1-");
  }
  // Any Claude model by name, older ones included.
  function isClaudeModel(rawId) { return /^claude-(?:(?:opus|sonnet|haiku|fable|mythos|instant)(?:[-@:]|$)|\d)/.test(bareModelId(rawId)); }
  // Claude models whose Messages API takes adaptive thinking + effort instead
  // of budget_tokens (bare or gateway-prefixed/dotted/tagged ids).
  function adaptiveClaude(rawId) {
    var s = bareModelId(rawId);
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

  // opts.thinkMode, on a model that is not an adaptive Claude: "" sends a
  // thinking token budget, "adaptive" adaptive thinking, "omit" no thinking field
  // but the effort. For a request with thinking off, "omit" leaves out the
  // {type: "disabled"}. opts.maxTokens: the model's known output limit.
  // opts.noImages: images replaced as for a model with vision: false.
  // opts.strictSchemas: "1", "1 <keywords>" or "2" (inputSchema). opts.maxTools: the provider's
  // limit. opts.noMarkers: no cache markers, which only a Claude model gets.
  // opts.cleanIds, opts.skipSignatures: see toolIdFor. opts.noEffort: no
  // effort. opts.forcedTool, next to a tool_choice the model does not take while
  // it thinks: "alone" sends the named tool as the only one, with "any"; "no
  // thinking" disables thinking.
  // opts.schemaFailed: called for each tool whose schema could not be rewritten
  // and goes out as it is, opts.schemaLost for one that lost branches
  // (plainTopLevel). The rest is what the steps in routeCustom settle on.
  function sanitize(body, route, opts) {
    var m = route.model, p = route.provider;
    var out = { model: m.id };
    var markers = isClaudeModel(m.id) && !opts.noMarkers;
    ["max_tokens", "stream", "temperature", "top_p", "stop_sequences"].forEach(function (k) {
      if (body[k] !== undefined) out[k] = body[k];
    });
    if (typeof out.max_tokens === "number" && out.max_tokens < MIN_MAX_TOKENS) out.max_tokens = MIN_MAX_TOKENS;
    if (opts.maxTokens && out.max_tokens > opts.maxTokens) out.max_tokens = opts.maxTokens;
    if (typeof body.system === "string") out.system = body.system;
    else if (Array.isArray(body.system)) {
      var sys = body.system.filter(function (b) {
        return b && b.type === "text" && typeof b.text === "string" &&
          !(p.stripBillingHeader === true && b.text.indexOf("x-anthropic-billing-header:") === 0);
      }).map(function (b) { return withMarker(textBlock(b.text), b, markers); });
      if (sys.length) out.system = sys;
    }
    out.messages = cleanMessages(body.messages, Object.assign({}, m, opts.noImages ? { vision: false } : null, { provider: p, skipSignatures: opts.skipSignatures === true, cleanIds: opts.cleanIds === true }),
      opts.stripThinking, markers);
    if (Array.isArray(body.tools)) {
      var tools = body.tools.filter(function (t) {
        return t && typeof t.name === "string" &&
          ((t.input_schema && typeof t.input_schema === "object") ||
            (/^web_search/.test(t.type || "") && m.webSearch !== false));
      });
      var tc = body.tool_choice && typeof body.tool_choice === "object" && typeof body.tool_choice.type === "string" ? body.tool_choice : null;
      if (opts.forcedTool === "alone" && tc && tc.type === "tool" && tools.some(function (t) { return t.name === tc.name; })) {
        tools = tools.filter(function (t) { return t.name === tc.name; });
        tc = { type: "any" };
      }
      tools = tools.map(function (t) {
        if (!/^web_search/.test(t.type || "")) {
          var schema = t.input_schema, note = "";
          try { schema = inputSchema(schema, opts.strictSchemas || 0, { lost: opts.schemaLost, note: function (text) { note = text; } }); }
          catch (e) { note = ""; if (opts.schemaFailed) opts.schemaFailed(); }
          return withMarker({ name: t.name, description: (typeof t.description === "string" ? t.description : "") + note, input_schema: schema }, t, markers);
        }
        var ws = { type: t.type, name: t.name };
        WEB_SEARCH_KEYS.forEach(function (k) { if (t[k] !== undefined) ws[k] = t[k]; });
        return withMarker(ws, t, markers);
      });
      tools = limitTools(tools, opts.maxTools, body);
      if (tools.length) {
        out.tools = tools;
        if (tc) out.tool_choice = tc.type === "tool" && tc.name ? { type: "tool", name: tc.name } : { type: tc.type };
      }
    }
    var asked = body.thinking && typeof body.thinking === "object" ? body.thinking : null;
    var think = false;
    var cc = adaptiveClaude(m.id);
    if (opts.forcedTool === "no thinking" && !cc) { out.thinking = { type: "disabled" }; return out; }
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
      if (typeof eff === "string" && eff && !opts.noEffort) out.output_config = { effort: eff };
      return out;
    }
    if (asked && (asked.type === "disabled" || m.thinking === false)) {
      if (opts.thinkMode !== "omit") out.thinking = { type: "disabled" };
    } else if (asked) {
      var max = typeof out.max_tokens === "number" ? out.max_tokens : 32000;
      var want = typeof asked.budget_tokens === "number" ? asked.budget_tokens : MAX_THINKING_BUDGET;
      var budget = Math.min(MAX_THINKING_BUDGET, Math.max(MIN_THINKING_BUDGET, want), max - 1);
      if (budget >= MIN_THINKING_BUDGET) {
        if (opts.thinkMode !== "omit") out.thinking = opts.thinkMode === "adaptive" ? { type: "adaptive" } : { type: "enabled", budget_tokens: budget };
        think = true;
      }
    }
    // Effort only ever travels with thinking on (in "omit" mode, without its field).
    var effort = body.output_config && typeof body.output_config.effort === "string"
      ? effortTable(p)[body.output_config.effort] : undefined;
    if (think && typeof effort === "string" && effort && !opts.noEffort) out.output_config = { effort: effort };
    return out;
  }

  // The body as text. One object V8 has to take the slow way (a deleted key) makes
  // it take that way for all of the body, and a deeply nested tool schema then
  // fails: such tools are written one by one.
  function bodyText(out) {
    try { return JSON.stringify(out); }
    catch (e) {
      if (!Array.isArray(out.tools)) throw e;
      var rest = JSON.stringify(Object.assign({}, out, { tools: undefined }));
      return rest.slice(0, -1) + ",\"tools\":[" + out.tools.map(function (t) { return JSON.stringify(t); }).join(",") + "]}";
    }
  }

  // The body fields a provider's extraBody never sets: what sanitize() writes
  // (top two lines) and what the CLI owns and sanitize() leaves out on purpose.
  // Reserved even when this request carries none - a retry without effort must
  // not get one back. Same list in js/custom_models_main.js (a test compares).
  var RESERVED_BODY_FIELDS = ["model", "messages", "system", "tools", "tool_choice", "max_tokens", "stream",
    "temperature", "top_p", "stop_sequences", "thinking", "output_config",
    "metadata", "context_management", "diagnostics", "thread"];
  function extraBodyKeys(p) {
    var x = p.native === true ? null : p.extraBody;
    if (!x || typeof x !== "object" || Array.isArray(x)) return [];
    return Object.keys(x).filter(function (k) {
      return k && k !== "__proto__" && k !== "constructor" && k !== "prototype" &&
        RESERVED_BODY_FIELDS.indexOf(k) === -1 && JSON.stringify(x[k]) !== undefined;
    });
  }
  // Adds the provider's extra fields to a finished body, as copies; a field
  // the body already carries stays as it is.
  function withExtraBody(out, p) {
    extraBodyKeys(p).forEach(function (k) {
      if (!Object.prototype.hasOwnProperty.call(out, k)) out[k] = JSON.parse(JSON.stringify(p.extraBody[k]));
    });
    return out;
  }

  // The field of a tool block that holds an id the Messages API refuses, or "".
  function foreignIdField(b) {
    if (!b || typeof b !== "object") return "";
    if (b.type === "tool_use" && foreignToolId(b.id)) return "id";
    return b.type === "tool_result" && foreignToolId(b.tool_use_id) ? "tool_use_id" : "";
  }

  // Anthropic's own API on the user's API key: the CLI's body with the
  // provider's model id, another provider's message id nulled and its tool ids
  // replaced, the billing line saying cli, and (on the retry after a 400 naming
  // them) no thinking.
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
    if (Array.isArray(out.messages) && out.messages.some(function (msg) { return msg && Array.isArray(msg.content) && msg.content.some(foreignIdField); })) {
      out.messages = out.messages.map(function (msg) {
        if (!msg || !Array.isArray(msg.content)) return msg;
        return Object.assign({}, msg, { content: msg.content.map(function (b) {
          var k = foreignIdField(b), fixed = {};
          if (!k) return b;
          fixed[k] = toolId(b[k]);
          return Object.assign({}, b, fixed);
        }) });
      });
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
  // Overflows that state both numbers, on the error's message. The prompt fits
  // and only prompt + output do not: Anthropic's wording for that, on which the
  // CLI retries with a smaller max_tokens. "" for anything else.
  function contextLimitMessage(said) {
    var r = /maximum context length is (\d{1,9}) tokens[\s\S]{0,300}?\((\d{1,9}) in the messages, (\d{1,9}) in the completion\)/i.exec(said);
    var n = 0, mx = 0;
    if (r) {
      mx = tokenCount(r[1]);
      n = tokenCount(r[2]);
      var room = tokenCount(r[3]);
      if (n && mx && n <= mx) {
        return n + room > mx ? "input length and `max_tokens` exceed context limit: " + n + " + " + room + " > " + mx +
          ", decrease input length or `max_tokens` and try again" : "";
      }
    } else if ((r = /Input length \((\d{1,9})\) exceeds model.s maximum context length \((\d{1,9})\)/i.exec(said)) ||
        (r = /Input too long: (\d{1,9}) input tokens, limit is (\d{1,9})/i.exec(said))) {
      n = tokenCount(r[1]);
      mx = tokenCount(r[2]);
    } else if ((r = /maximum context length is (\d{1,9}) tokens\. However, your prompt contains at least (\d{1,9}) input tokens/i.exec(said))) {
      n = tokenCount(r[2]);
      mx = tokenCount(r[1]);
    }
    return n && mx && n > mx ? "prompt is too long: " + n + " tokens > " + mx + " maximum" : "";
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
  // The spans of the tool ids in body.messages that the Messages API refuses,
  // each with its replacement. Walked along the parsed body, so nothing but the
  // id value of a tool_use / tool_result block is ever named.
  function foreignIdEdits(text, body) {
    var edits = [];
    if (!Array.isArray(body.messages) || !body.messages.some(function (msg) { return msg && Array.isArray(msg.content) && msg.content.some(foreignIdField); })) return edits;
    var me = entryOf(objectEntries(text, 0), "messages").e;
    (me && arrayElements(text, me.vs) || []).forEach(function (span, i) {
      var msg = body.messages[i];
      if (!msg || !Array.isArray(msg.content) || !msg.content.some(foreignIdField)) return;
      var ce = entryOf(objectEntries(text, span.vs), "content").e;
      (ce && arrayElements(text, ce.vs) || []).forEach(function (bs, j) {
        var k = foreignIdField(msg.content[j]);
        var e = k ? entryOf(objectEntries(text, bs.vs), k).e : null;
        if (e) edits.push({ vs: e.vs, ve: e.ve, raw: JSON.stringify(toolId(msg.content[j][k])) });
      });
    });
    return edits;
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
    var dec = new StringDecoder("utf8"), buf = "", raw = false, skipLf = false, split = 0;
    // cur: the block started last, while open. outs: the output index of each
    // of the provider's blocks. shift: how many blocks of ours came in between,
    // top: the highest output index so far.
    var cur = null, outs = Object.create(null), shift = 0, top = -1, closed = Object.create(null);
    function sse(obj) { return "event: " + obj.type + "\ndata: " + JSON.stringify(obj) + "\n\n"; }
    function emptyBlock(kind) { return kind === "thinking" ? { type: "thinking", thinking: "" } : { type: "text", text: "" }; }
    function proseOpen() { return !!cur && (cur.kind === "text" || cur.kind === "thinking"); }
    // The stop a text or thinking block never got before the next block or the
    // end of the message (most reasoning models behind TrustedRouter): without
    // it the CLI drops the thinking. A stop that still comes is swallowed. Open
    // tool_use blocks are left alone: parallel calls may overlap.
    function closeOpen() {
      if (!proseOpen()) return "";
      closed[cur.up] = 1;
      var stop = sse({ type: "content_block_stop", index: cur.out });
      cur = null;
      return stop;
    }
    // A block of our own for what follows under the provider's index.
    function openFresh(up, kind) {
      shift++;
      cur = { up: up, out: ++top, kind: kind };
      outs[up] = cur.out;
      delete closed[up];
      return sse({ type: "content_block_start", index: cur.out, content_block: emptyBlock(kind) });
    }
    function fix(rawEv) {
      var data = rawEv.split("\n").filter(function (l) { return l.indexOf("data:") === 0; })
        .map(function (l) { return l.slice(5).trim(); }).join("\n");
      var ev = null;
      try { ev = data ? JSON.parse(data) : null; } catch (e) {}
      if (ev && (ev.type === "message_delta" || ev.type === "message_stop")) return closeOpen() + rawEv;
      if (!ev || typeof ev.index !== "number") return rawEv;
      var at, out = "";
      if (ev.type === "content_block_start") {
        out = closeOpen();
        delete closed[ev.index];
        at = ev.index + shift;
        top = Math.max(top, at);
        outs[ev.index] = at;
        cur = { up: ev.index, out: at, kind: ev.content_block && ev.content_block.type };
      } else if (ev.type === "content_block_delta") {
        var want = ev.delta && DELTA_KIND[ev.delta.type], mine = !!cur && cur.up === ev.index;
        if (closed[ev.index] === 1 && want) {
          // More of a block closed above (interleaved blocks, or a message_delta
          // in the middle): it goes on in a new one. A late signature belongs to
          // nothing that is still open, and an empty delta needs no block.
          if (ev.delta.type === "signature_delta" || (ev.delta.text || ev.delta.thinking || "") === "") return "";
          out = closeOpen() + openFresh(ev.index, want);
        } else if (mine && want && proseOpen() && want !== cur.kind) {
          split++;
          out = closeOpen() + openFresh(ev.index, want);
        } else if (!mine) out = closeOpen();
        at = outs[ev.index] === undefined ? ev.index + shift : outs[ev.index];
      } else if (ev.type === "content_block_stop") {
        if (cur && cur.up === ev.index) cur = null;
        else if (closed[ev.index] === 1) { delete closed[ev.index]; return ""; }
        at = outs[ev.index] === undefined ? ev.index + shift : outs[ev.index];
      } else return rawEv;
      if (at === ev.index) return out + rawEv;
      ev.index = at;
      return out + sse(ev);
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
    // What a model was found to take, learned from its refusals: routes object ->
    // { facts, pending }, two Maps with the same keys (see FACTS in routeCustom);
    // pending: { value, at }, `at` on the clock that also numbers the requests.
    // Kept per routes object, so a configuration change (the app then hands out
    // a new one) starts afresh.
    var learned = new WeakMap(), clock = 0;
    var warnedHeaders = Object.create(null), warnedSchemas = Object.create(null);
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
      // The forms of thinking are for requests that say something about it, on a
      // model that is neither native nor an adaptive Claude.
      var kind = native || !body.thinking || typeof body.thinking !== "object" || adaptiveClaude(m.id) ? ""
        : body.thinking.type === "disabled" || m.thinking === false ? "off" : "on";
      var withTools = Array.isArray(body.tools) && body.tools.length > 0;
      var level = body.output_config && typeof body.output_config.effort === "string" ? body.output_config.effort : "";
      var choice = withTools && body.tool_choice && typeof body.tool_choice.type === "string" ? body.tool_choice.type : "";
      var name = p.id + "/" + m.id;
      // What can be remembered of a request that went through: the option of
      // sanitize(), what it is about ("" when this request cannot tell), and
      // how the log says it, and the topic a later refusal still names when the
      // option did not settle it. Remembered when two requests needed it (learn()).
      var about = " (" + (withTools ? "with" : "without") + " tools" + (kind === "off" ? ", thinking off" : "") + ")";
      // Not THINKING_RE and EFFORT_RE: also "reasoning" right before "effort", and in
      // one test, as thinking and effort are one subject here.
      var form = /thinking|adaptive|reasoning|effort/i;
      var FACTS = [
        ["thinkMode", kind && "thinking" + about, function (v) { return "thinking mode for " + name + ": " + v + about; }, form],
        ["noEffort", level && "effort " + level.slice(0, 20) + about, function () { return "no effort instead of " + JSON.stringify(level.slice(0, 20)) + " for " + name + about + " (untick that level in Settings > Extra > Models)"; }, form],
        ["forcedTool", choice && "tool_choice " + choice.slice(0, 20), function (v) { return (v === "alone" ? "only the forced tool" : "thinking off") + " next to tool_choice " + JSON.stringify(choice.slice(0, 20)) + " for " + name; }, new RegExp(TOPIC.toolChoice.source + "|" + form.source, "i")],
        ["maxTokens", "output limit", function (v) { return "output limit for " + name + ": " + v; }, TOPIC.outputTokens],
        ["maxTools", "tool limit", function (v) { return "tool limit for " + name + ": " + v; },
          { test: function (text) { return TOPIC.toolCount.test(text) && TOPIC.limit.test(text); } }],
        ["cleanIds", "tool ids", function () { return "clean tool ids for " + name; }, TOPIC.toolId],
        ["strictSchemas", "tool schemas", function (v) { return "tool schemas for " + name + ": strict, level " + v.replace(" ", " without "); }, TOPIC.schema],
        ["noMarkers", "cache markers", function () { return "no cache markers for " + name; }, TOPIC.markers]
      ].map(function (f) { return { option: f[0], key: f[1] && JSON.stringify([p.id, m.id, f[1]]), say: f[2], topic: f[3] }; });
      var memory = learned.get(info.cfg), began = ++clock;
      if (!memory) learned.set(info.cfg, memory = { facts: new Map(), pending: new Map() });
      // How the request is built: as it came, but for what is known.
      var start = {};
      FACTS.forEach(function (f) { if (!native && f.key && memory.facts.has(f.key)) start[f.option] = memory.facts.get(f.key); });
      var schemaNoted = false;
      function build(how) {
        var failed = 0, lost = 0, out;
        if (native) out = nativeBody(body, m, how.stripThinking);
        else out = withExtraBody(sanitize(body, r, Object.assign({ schemaFailed: function () { failed++; }, schemaLost: function () { lost++; } }, how)), p);
        if (failed && !schemaNoted) {
          schemaNoted = true;
          log(failed + " tool schema(s) for " + name + " could not be rewritten and go out as they are");
        }
        if (lost && !warnedSchemas[name]) {
          warnedSchemas[name] = true;
          log(lost + " tool schema(s) for " + name + " point to alternatives that cannot be followed or moved - sent without those, or with the union as it is");
        }
        return { how: how, out: out, text: bodyText(out) };
      }
      function send(request) {
        var headers = native ? nativeHeaders(ctx.req.headers, p, sid) : outHeaders(ctx.req.headers, p, sid);
        return post(target, headers, Buffer.from(request.text, "utf8"), 0, false);
      }
      var n = Array.isArray(body.messages) ? body.messages.length : 0;
      st.routed++;
      ctx.routeLabel = p.id + "/" + m.id;
      ctx.routeStart = Date.now();
      var extra = extraBodyKeys(p);
      log("-> " + p.id + "/" + m.id + (native ? " (native" + (isCount ? ", count_tokens)" : ")") : "") +
        (info.viaWebSearch ? " (web search, instead of " + body.model + ")" : "") +
        " stream=" + !!body.stream + " messages=" + n + " tools=" + (Array.isArray(body.tools) ? body.tools.length : 0) +
        (extra.length ? " extraBody=" + JSON.stringify(extra) : ""));

      function readError(up) {
        return readAll(up, ERROR_BODY_MAX).then(function (b) { return { buf: b }; },
          function (e) { return { buf: Buffer.alloc(0), tooLarge: e && e.code === "ETOOLARGE" }; });
      }
      function tooLarge() {
        log("<- " + p.id + "/" + m.id + " error body over " + ERROR_BODY_MAX + " bytes - not read");
        return sendError(res, 502, "api_error", "claude-desktop-extra custom models: provider \"" + p.id +
          "\" answered with an error body over " + ERROR_BODY_MAX + " bytes", { "x-should-retry": "false" });
      }
      // What can be changed after a refusal, in this order. Each: a name, when it
      // applies - the refusal is about its topic and the request has the thing -
      // giving the options to change, and what the log says. `now` is the request
      // the refusal is about. The first three are the retries this file has always
      // had, alone and together: they read the whole error body, come first, and
      // the two run once per form of thinking and next to each other, so a request
      // they are enough for ends as it always did. A step that would change nothing
      // is not taken: on Anthropic's own API that is all but the thinking blocks.
      function aboutForm(said) { return !!kind && (THINKING_RE.test(said) || EFFORT_RE.test(said)) && !HISTORY_RE.test(said); }
      // A router's encrypted reasoning is in the history: a provider that does not
      // know such a block may only say where it is.
      function routerReasoning() { return !native && now.text.indexOf("\"type\":\"redacted_thinking\"") !== -1; }
      // Both words, or once the forced tool went alone the choice by itself.
      function aboutForced(said) {
        return !!now.out.tool_choice && TOPIC.toolChoice.test(said) && (THINKING_RE.test(said) || now.how.forcedTool === "alone");
      }
      function toolsLeftOut(o) {
        var kept = build(Object.assign({}, now.how, o)).out.tools;
        var left = now.out.tools.filter(function (t) { return !kept.some(function (k) { return k.name === t.name; }); });
        return "with " + o.maxTools + " tools (" + left.length + " left out, " + left.filter(function (t) { return isMcpTool(t.name); }).length + " of them from MCP servers)";
      }
      // In the list twice, taken once: at once where the choice is refused again,
      // and after the forms of thinking where only the thinking is.
      var FORCED_OFF = "forced tool, no thinking";
      var STEPS = [
        ["effort", function (said, text) { return EFFORT_RE.test(text) && { noEffort: true }; }, "without effort"],
        ["thinking blocks", function (said, text) { return (/thinking|reasoning.?content|signature/i.test(text) || (routerReasoning() && /encrypted|(?:messages|input|contents?)\W{0,2}\d/i.test(said))) && { stripThinking: true }; }, "without the thinking blocks of the history"],
        ["both", function () { return used.noEffort && used.stripThinking && { noEffort: true, stripThinking: true }; }, "without effort and thinking blocks"],
        ["output limit", function (said) {
          var n = TOPIC.outputTokens.test(said) && TOPIC.limit.test(said) && !NOT_OUTPUT_RE.test(said) && statedLimit(said, now.out.max_tokens, MIN_OUTPUT_LIMIT);
          return n && { maxTokens: n };
        }, function (o) { return "with max_tokens " + o.maxTokens; }],
        ["tool limit", function (said) {
          var n = now.out.tools && TOPIC.toolCount.test(said) && TOPIC.limit.test(said) && !NOT_COUNT_RE.test(said) && statedLimit(said, now.out.tools.length, MIN_TOOL_LIMIT);
          return n && { maxTools: n };
        }, toolsLeftOut],
        // The model takes none or this one is broken: never remembered (see FACTS).
        ["images", function (said) { return TOPIC.image.test(said) && { noImages: true }; }, "with images replaced (if this model takes none, untick Images for it in Settings > Extra > Models)"],
        // Kimi does not think next to a named tool. The tool alone with "any" keeps
        // the thinking; where that is refused as well, thinking goes.
        ["forced tool", function (said) { return aboutForced(said) && { forcedTool: "alone" }; }, "with the forced tool alone and tool_choice any"],
        [FORCED_OFF, function (said) { return aboutForced(said) && { forcedTool: "no thinking" }; }, "with thinking off"],
        // The tool ids of another vendor's turns hold no signature for Gemini.
        ["signatures", function (said) { return TOPIC.signature.test(said) && { skipSignatures: true }; }, "with the tool ids of other models marked to skip the check"],
        ["tool ids", function (said) { return TOPIC.toolId.test(said) && { cleanIds: true }; }, "with clean tool ids"],
        ["schemas", function (said) { return TOPIC.schema.test(said) && !now.how.strictSchemas && { strictSchemas: ("1 " + namedKeywords(said).join()).trim() }; }, "with stricter tool schemas"],
        ["schemas, level 2", function (said) { return TOPIC.schema.test(said) && { strictSchemas: "2" }; }, "with the strictest tool schemas"],
        ["cache markers", function (said) { return TOPIC.markers.test(said) && { noMarkers: true }; }, "without cache markers"],
        ["adaptive", function (said) { return aboutForm(said) && !!now.out.thinking && { thinkMode: "adaptive" }; }, "with adaptive thinking"],
        ["no thinking field", function (said) { return aboutForm(said) && !!now.out.thinking && { thinkMode: "omit" }; }, "without the thinking field"],
        // The forced tool alone, refused over the thinking in every form.
        [FORCED_OFF, function (said) { return now.how.forcedTool === "alone" && THINKING_RE.test(said) && { forcedTool: "no thinking" }; }, "with thinking off"],
        // One refusal can have two causes: all that did not help alone.
        ["together", function () { return Object.keys(tried).length > 1 && Object.assign({}, tried); }, "with all of that together"],
        ["neither", function (said) { return aboutForm(said) && { thinkMode: "omit", noEffort: true }; }, "without the thinking field and effort"]
      ];
      // Each step once per request, and no body twice: the loop ends.
      // tried: what did not help against the present refusal; used: every option
      // changed so far.
      var now, tried = {}, used = {}, taken = Object.create(null), sentBodies = Object.create(null);
      function nextStep(said, text, status) {
        for (var i = 0; i < STEPS.length; i++) {
          var s = STEPS[i];
          // A 404 is looked at for an image, a 422 for a cache marker and for a
          // router's reasoning.
          if (status === 404 && s[0] !== "images") continue;
          if (status === 422 && s[0] !== "cache markers" && !(s[0] === "thinking blocks" && routerReasoning())) continue;
          var o = s[1](said, text);
          if (!o) continue;
          var id = s[0] + (i < 2 ? JSON.stringify([now.how.thinkMode, now.how.noEffort, now.how.stripThinking]) : s[0] === "together" ? Object.keys(o).join() : "");
          if (taken[id]) continue;
          var request = build(Object.assign({}, now.how, o));
          if (sentBodies[idHash(request.text)]) continue;
          taken[id] = true;
          Object.assign(used, o);
          return { request: request, options: o, what: typeof s[2] === "function" ? s[2](o) : s[2] };
        }
        return null;
      }
      // A step is proven when what follows it is a 2xx, or a refusal about something
      // else: one that still names its topic, now or later, leaves it open.
      function judge(last, text) {
        FACTS.forEach(function (f) {
          if (f.topic.test(text)) delete now.proven[f.option];
          else if (f.option in last.options) now.proven[f.option] = last.said;
        });
      }
      // After a 2xx: what of the changes is proven to be what this request needed
      // (proven: the refusal that led to it). The first time is noted; a fact is what
      // a second request, begun after that, needs with the same value. One that
      // goes through without it clears the note. So a cause of one request (its
      // history, its temperature) does not become a property of the model.
      function learn(last) {
        Object.keys(last ? last.options : {}).forEach(function (o) { now.proven[o] = last.said; });
        FACTS.forEach(function (f) {
          if (!f.key) return;
          var value = now.how[f.option], note = memory.pending.get(f.key), other = {};
          var needed = value !== start[f.option];
          if (needed ? now.proven[f.option] === undefined || aboutRequest(f.option, now.proven[f.option]) : !note) return;
          other[f.option] = needed ? start[f.option] : note.value;
          if (build(Object.assign({}, now.how, other)).text === now.text) return;
          var again = needed && !!note && note.value === value;
          if (again && began < note.at) return;
          memory.pending.delete(f.key);
          if (needed && !again) memory.pending.set(f.key, { value: value, at: ++clock });
          if (!again || memory.facts.get(f.key) === value) return;
          memory.facts.set(f.key, value);
          log(f.say(value) + ", kept until the routes change");
        });
      }
      (async function () {
        now = build(start);
        now.proven = {};
        sentBodies[idHash(now.text)] = true;
        var got = await send(now), err = null, last = null;
        // Some providers refuse a parameter with a 403, a block or a field with a
        // 422, an image with a 404.
        while (got.up && (got.up.statusCode === 400 || (!native && [403, 404, 422].indexOf(got.up.statusCode) !== -1))) {
          err = await readError(got.up);
          if (err.tooLarge) break;
          var text = err.buf.toString("utf8"), said = errorMessage(text), same = withoutIds(said);
          if (got.up.statusCode === 403 && refusedParameter(said) === null) break;
          // The same refusal again: the last step did not help, so it is undone.
          if (last && last.same === same) {
            now = last.request;
            Object.assign(tried, last.options);
          } else {
            tried = {};
            if (last) judge(last, text);
          }
          var next = nextStep(said, text, got.up.statusCode);
          if (!next) break;
          log(got.up.statusCode + " from " + p.id + " for " + m.id + " -> retry " + next.what + ": " + said.slice(0, 200).replace(/\s+/g, " "));
          next.request.proven = Object.assign({}, now.proven);
          last = { said: said, same: same, request: now, options: next.options };
          now = next.request;
          sentBodies[idHash(now.text)] = true;
          err = null;
          got = await send(now);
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
            // A parameter refusal says nothing about the key. Only the name is
            // passed on: the rest (a request id with 401 in it) could read as the
            // user's login failing.
            var part = !native && status === 403 ? refusedParameter(errorMessage(t2)) : null;
            if (part !== null) {
              return sendError(res, 400, "invalid_request_error", "claude-desktop-extra custom models: provider \"" + p.id + "\" refused the request: " +
                (!part || LOGIN_FAILURE_PROSE.test(part) || readsAsLoginFailure(part) ? "a parameter is not allowed (see logs/custom-models.log)" : "parameter '" + part + "' is not allowed"), { "x-should-retry": "false" });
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
          if (status === 400 || status === 413) {
            var msg = contextLimitMessage(errorMessage(t2)) || (overContext(t2) ? overContextMessage(t2, Math.ceil(info.text.length / 4), windowOf) : "");
            if (msg) {
              log("<- " + p.id + "/" + m.id + " over the context window -> " + msg);
              return sendError(res, 400, "invalid_request_error", msg);
            }
          }
          return sendBuffered(res, up, err.buf);
        }
        if (!native) learn(last);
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
    // Two things in a request for Anthropic can come from another provider's
    // turns and would be refused: its message id and its tool ids. Only those
    // values are replaced, at their place in the raw text; a request without
    // any leaves as the CLI sent it.
    function toAnthropic(ctx, info, body) {
      var edits = [];
      var d = body && body.diagnostics;
      if (info.isMessages && d && typeof d === "object" && typeof d.previous_message_id === "string" && !/^msg_/.test(d.previous_message_id)) {
        var de = entryOf(objectEntries(info.text, 0), "diagnostics").e;
        var pe = de ? entryOf(objectEntries(info.text, de.vs), "previous_message_id").e : null;
        if (!pe) throw new Error("previous_message_id not found in the raw body");
        log("previous_message_id " + d.previous_message_id.slice(0, 24) + " is not Anthropic's -> sent as null (model " + body.model + ")");
        edits.push({ vs: pe.vs, ve: pe.ve, raw: "null" });
      }
      var ids = foreignIdEdits(info.text, body);
      if (ids.length) log(ids.length + " tool id(s) of another provider replaced for Anthropic (model " + body.model + ")");
      edits = edits.concat(ids).sort(function (a, b) { return b.vs - a.vs; });
      if (!edits.length) return forward(ctx, info.pq, info.raw, false);
      // One pass, from the last edit to the first: a long session has hundreds.
      var parts = [], end = info.text.length;
      edits.forEach(function (e) { parts.push(info.text.slice(e.ve, end), e.raw); end = e.vs; });
      parts.push(info.text.slice(0, end));
      return forward(ctx, info.pq, Buffer.from(parts.reverse().join(""), "utf8"), true);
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
        return toAnthropic(ctx, info, body);
      }
      if (ctx.req.method !== "POST") {
        return refuse(ctx, 400, "invalid_request_error", "claude-desktop-extra custom models: " + requested + " is a custom model; only POST is routed",
          "refused: custom model " + requested + " with method " + ctx.req.method);
      }
      return routeCustom(ctx, { cfg: cfg, body: body, route: r, isCount: info.isCount, isMessages: info.isMessages, viaWebSearch: viaWebSearch,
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
        sanitize: sanitize, withExtraBody: withExtraBody, reservedBodyFields: RESERVED_BODY_FIELDS.slice(), adaptiveClaude: adaptiveClaude, portableRegex: portableRegex, portableSchema: portableSchema,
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
