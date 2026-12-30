/*
 * custom_models_main.js - main-process half of the custom models feature.
 *
 * Lists models served by an Anthropic-COMPATIBLE endpoint (DeepSeek's
 * /anthropic API is the reference) in the Code tab's model picker, NEXT TO
 * Anthropic's own models, and routes the CLI's requests for them to that
 * endpoint with the provider's key. The subscription login and every Claude
 * model are untouched: this is additive, unlike the 3p/managed-settings mode,
 * which is exclusive.
 *
 * Two halves, both driven by the `customModels` key of
 * <userData>/claude-desktop-extra.jsonc (hand-owned, wins) / .json (UI):
 *
 *  1. PICKER. The page (remote claude.ai code) builds its model menu from
 *     `model_selector_config` in the /api/bootstrap response and then tells
 *     the app which ids exist (setAvailableCodeModels). Nothing local feeds
 *     that menu - modelPicker in ~/.claude/settings.json only reaches the CLI's
 *     own /model. So we attach the Chrome DevTools Protocol `Fetch` domain to
 *     claude.ai webContents, pause the bootstrap RESPONSE, and append our
 *     entries to the surfaces we are configured for (default: ccd and code,
 *     the two the desktop Code tab reads - see DEFAULT_SURFACES). The entries
 *     copy the shape the live bootstrap carries for that surface (see the
 *     picker-entries section), so the page renders them like any other
 *     model. Anthropic's list stays whatever the server sent - new Claude
 *     models keep appearing.
 *
 *  2. ROUTING. A gateway in this process (js/custom_models_gateway.js,
 *     embedded ahead of this module) listens on a Unix socket; a local Code
 *     session's CLI is pointed at it (see the routing section below). It
 *     sends requests for our models to their provider with the provider's
 *     key and every other request on to api.anthropic.com unchanged. The
 *     app's own validator accepts any id in subscription mode; the CLI's
 *     accepts ^claude-\S+$, hence every custom id is exposed as "claude-<id>".
 *
 *  3. SUB-AGENTS. `agents()` and `appendSystemPrompt()` are routed through
 *     the session's `initialize` request (sub-patch C): one sub-agent type
 *     per model, so Claude can launch it by name (Agent tool, workflow
 *     agentType), and one system-prompt line that tells Claude the ids and
 *     the types exist - for a session whose CLI was pointed at the gateway
 *     only. CLAUDE_CODE_SUBAGENT_MODEL, when the user picks a default
 *     sub-agent model, is set together with the gateway's variables.
 *
 *  4. REMOTE SESSIONS. `remoteSpawn()` (sub-patch D, configureSSHSpawn)
 *     takes the session marker back out of an SSH/WSL session's env: its CLI
 *     runs on another host, which cannot reach the gateway's socket.
 *
 * SECURITY: the provider key never reaches the page - the bootstrap patch
 * carries names and ids only, and the panel's IPC never returns a key. The
 * IPC handlers validate the sender ORIGIN (not a substring of the URL) and
 * every field they take; page-supplied values land only in the .json config
 * and the secrets file, never in a path. The page can drive those handlers,
 * so a stored key never follows its provider to another host (sameOrigin).
 * The key stays in this process: the gateway reads it from memory per
 * request (getRoutes), so no session, child process or file other than
 * secrets.json carries it.
 */
;/*__CDB_CUSTOM_MODELS__*/(function () {
  "use strict";
  // Linux, and win32 for downstream Windows builds of this patch set.
  if (typeof process === "undefined" || (process.platform !== "linux" && process.platform !== "win32")) return;
  if (globalThis.__cdbCustomModels) return;

  var _electron = require("electron");
  var _app = _electron.app;
  var _ipc = _electron.ipcMain;
  var _fs = require("fs");
  var _path = require("path");
  var _os = require("os");
  var _crypto = require("crypto");
  var _URL = require("url").URL;

  var PREF_KEY = "customModels";
  var JSONC_NAME = "claude-desktop-extra.jsonc";
  var JSON_NAME = "claude-desktop-extra.json";
  var SUBDIR = "custom-models";
  var LOG_NAME = "custom-models.log";
  var SECRETS_NAME = "secrets.json";
  // What the CLI-side routing of earlier versions read: the resolved
  // providers WITH their keys. Nothing reads it any more (the gateway takes
  // the routes from memory); a leftover is deleted at start.
  var ROUTES_NAME = "routes.json";
  // Picker surfaces as the bootstrap names them. The desktop Code tab reads
  // TWO of them: `ccd` is the catalogue the picker menu is drawn from, `code`
  // is the surface the session logic runs on - the model's effort options
  // (the effort menu is hidden for a model `code` does not list), the ids
  // reported to the app as available (setAvailableCodeModels, hence what the
  // set_session_model MCP tool accepts) and the state the page persists
  // (PATCH model_selector_state/code). Both are needed. `ccr` is Claude Code
  // on the web, then chat/cowork/design/... - a Cowork session runs in a VM
  // and cannot reach the gateway, so those are not listed by default.
  var DEFAULT_SURFACES = ["ccd", "code"];
  // How a model's context window reaches the CLI. The CLI reads it from the
  // id: an id ending in "[1m]" (the spelling of Sonnet/Opus 1M) is 1M, and
  // since CLI 2.1.323 every id it does not recognise is 1M too. The window
  // drives the context gauge and auto-compaction. For the bare ids
  // (claude-<id>) the window is declared through CLAUDE_CODE_MAX_CONTEXT_TOKENS
  // (measured on CLI 2.1.341/2.1.345: honoured only for unrecognised ids
  // without [1m], read once at process start, effective window = value -
  // 20000; real Claude ids keep their own). It is one value per CLI process,
  // so a session gets the SMALLEST size among the bare-listed custom models
  // (sharedContextTokens), set with the gateway's variables. Claude Code's
  // A Code session's own request in the desktop app is about 45k tokens before
  // any conversation (measured: about 52 tools), so nothing below 128k is
  // offered (64k leaves an effective window of 44k: no room at all).
  //   "200k" / "128k": listed as claude-<id>, that window declared
  //   "1m":   listed as claude-<id>[1m] only, under its plain name
  //   "both": claude-<id> (200k) and claude-<id>[1m] ("<name> 1M"), the way
  //           Sonnet and Opus 1M are offered - for a provider that prices the
  //           two windows differently
  // The default is 1M; a listing that states a smaller window picks the
  // largest size at or below it (contextModeFor). A model whose real window
  // is smaller than its mode is refused by its provider instead of compacted.
  var CONTEXT_MODES = ["200k", "128k", "1m", "both"];
  var DEFAULT_CONTEXT = "1m";
  var BARE_SIZES = { "200k": 200000, "128k": 128000, both: 200000 };
  // A stated context length -> the largest mode at or below it.
  function contextModeFor(n) {
    return n >= 1000000 ? "1m" : n >= 200000 ? "200k" : "128k";
  }
  // The window a bare-listed (claude-<id>) model declares, 0 for "1m" only.
  function bareWindow(m) { return BARE_SIZES[m.context] || 0; }
  // The CLAUDE_CODE_MAX_CONTEXT_TOKENS a session gets: the smallest declared
  // size among the bare-listed models of an active config, 0 when none.
  function sharedContextTokens(cfg) {
    var min = 0;
    (cfg ? cfg.providers : []).forEach(function (p) {
      p.models.forEach(function (m) { var w = bareWindow(m); if (w && (!min || w < min)) min = w; });
    });
    return min;
  }
  var SURFACE_RE = /^[a-z][a-z0-9_]{0,40}$/;
  var ID_PREFIX = "claude-";
  var ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:\/-]{0,120}$/;
  var PROVIDER_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,40}$/;
  // An Anthropic model id as the bootstrap lists them (claude-opus-5,
  // claude-haiku-4-5-20251001...): what the app-wide web-search choice may
  // name besides one of ours.
  var ANTHROPIC_ID_RE = /^claude-[a-z0-9][a-z0-9.-]{0,60}$/;
  // Anthropic's own model ids: the picker's Claude entries send them, so a
  // custom model listed under one would take every session on that Claude
  // model away from the subscription. Anthropic's families by name, plus any
  // id the last bootstrap listed (a family this does not know yet).
  var ANTHROPIC_FAMILY_RE = /^claude-(?:opus|sonnet|haiku|fable|mythos|instant)(?:-|$)|^claude-[1-3](?:[.-]|$)/;
  var serverAnthropicIds = Object.create(null);
  var ANTHROPIC_API_ORIGIN = "https://api.anthropic.com";
  function shadowsAnthropic(alias) {
    var a = String(alias).replace(/\[1m\]$/, "");
    return ANTHROPIC_FAMILY_RE.test(a) || serverAnthropicIds[a] === true;
  }
  // The id a model is listed and routed under: claude-<id>, or the id itself
  // when it starts with claude-. A model carrying one of Anthropic's own ids
  // (Opus on your API credit, next to Opus on the subscription) is listed as
  // claude-<provider>-<id without claude-> instead, so both entries work.
  // readConfig does the same for an id two providers list (sharedAliases).
  function qualifiedAlias(pid, id) {
    return ID_PREFIX + pid + "-" + (id.indexOf(ID_PREFIX) === 0 ? id.slice(ID_PREFIX.length) : id);
  }
  function aliasFor(pid, id) {
    var a = id.indexOf(ID_PREFIX) === 0 ? id : ID_PREFIX + id;
    return shadowsAnthropic(a) ? qualifiedAlias(pid, id) : a;
  }
  // The base aliases (aliasFor) that more than one provider lists. Each copy
  // of such a model is listed under its provider (claude-<provider>-<id>), so
  // the same model on two endpoints gets two entries. Every copy, not only the
  // later ones: the file order then decides nothing, and a name never moves
  // from one provider to another - a session on a name that went away gets a
  // clear error from the gateway instead of another provider's answers.
  function sharedAliases(list) {
    var count = Object.create(null), shared = Object.create(null);
    list.forEach(function (p) {
      var mine = Object.create(null);
      p.models.forEach(function (m) {
        var a = aliasFor(p.id, m.id);
        if (mine[a] || shadowsAnthropic(a)) return;
        mine[a] = true;
        count[a] = (count[a] || 0) + 1;
        if (count[a] > 1) shared[a] = true;
      });
    });
    return shared;
  }
  // Sub-agent types (see agentDefs): the name Claude launches a model's
  // sub-agent under - kebab-case, like the CLI's own general-purpose. The
  // reserved ones are the CLI's built-in types; a generated name that would
  // shadow one gets the provider id appended.
  var AGENT_NAME_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
  var HEADER_NAME_RE = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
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
  // The body fields a provider's extraBody never sets: what the forwarder
  // writes itself and what the CLI owns. Same list in
  // js/custom_models_gateway.js (a test compares).
  var RESERVED_BODY_FIELDS = ["model", "messages", "system", "tools", "tool_choice", "max_tokens", "stream",
    "temperature", "top_p", "stop_sequences", "thinking", "output_config",
    "metadata", "context_management", "diagnostics", "thread"];
  var EXTRA_BODY_MAX = 4096;
  // What a refusal is about, as the forwarder tells it. Same in
  // js/custom_models_gateway.js (a test compares).
  var THINKING_RE = /thinking|adaptive|reasoning(?!.?effort)/i;
  var EFFORT_RE = /effort/i;
  // A provider's User-Agent: printable ASCII only - fetch refuses a header
  // value with a line break or a character above 0xFF, and every request to
  // the provider would then fail as a network error.
  var USER_AGENT_RE = /^[\x20-\x7e]{1,300}$/;
  var RESERVED_AGENT_NAMES = ["general-purpose", "explore", "plan", "claude", "fork", "statusline-setup", "claude-code-guide"];

  var DEBUG = process.env.CDB_CUSTOM_MODELS_DEBUG === "1";

  // __cdbDiag (claude-patches.log) only exists once upstream's "ready"
  // handler ran, and console.log is discarded by the official build: a line
  // logged before that (the deferred start: leftovers, the alias history, the
  // first gateway start) is queued and flushed after "ready", as in
  // js/window_controls_main.js.
  var logQueue = [];
  function emitLog(line) {
    try { (globalThis.__cdbDiag || console.log)(line); } catch (e) {}
  }
  function flushLog() {
    var q = logQueue;
    logQueue = null;
    for (var i = 0; q && i < q.length; i++) emitLog(q[i]);
  }
  function log(m) {
    var line = "[custom-models] " + m;
    if (logQueue && typeof globalThis.__cdbDiag !== "function") { logQueue.push(line); return; }
    flushLog();
    emitLog(line);
  }
  try { _app.whenReady().then(function () { setTimeout(flushLog, 0); }, function () {}); }
  catch (e) { setTimeout(flushLog, 0); }

  function userDir() {
    try { return _app.getPath("userData"); } catch (e) { return null; }
  }
  // Same nudge as every other config consumer (js/files_quick_open_main.js explains
  // why: the claude-desktop-bin.* -> claude-desktop-extra.* rename migration
  // may not have run yet when a same-anchor prefix injection gets here).
  function pathFor(name) {
    try { (globalThis.__cdbCfgMigrate || function () {})(); } catch (e) {}
    var d = userDir();
    return d ? _path.join(d, name) : null;
  }

  // Whole quoted strings are matched FIRST and passed through, so a "//"
  // inside a value (a URL - every baseUrl has one) is never taken for a comment.
  function stripComments(s) {
    return String(s)
      .replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, function (m, q) { return q ? q : ""; })
      // Trailing commas, strings passed through again (a description may
      // well contain ", }").
      .replace(/("(?:[^"\\]|\\.)*")|,(\s*[}\]])/g, function (m, q, close) { return q ? q : close; });
  }
  // Lenient: any problem reads as "nothing set here". Nothing is written back
  // through this path (writePref does its own strict read).
  function readFileJson(p) {
    try {
      if (!p || !_fs.existsSync(p)) return null;
      var stripped = stripComments(_fs.readFileSync(p, "utf8"));
      var v = stripped.trim() ? JSON.parse(stripped) : {};
      return (v && typeof v === "object" && !Array.isArray(v)) ? v : null;
    } catch (e) { return null; }
  }
  function isObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }

  // ---- config ---------------------------------------------------------------
  // customModels: {
  //   enabled?: boolean,            // the switch; absent = off, like every community feature
  //   surfaces?: ["ccd", "code"],   // which pickers list them (bootstrap surface ids)
  //   webSearch?: "deepseek-flash", // app-wide: the CLI's web-search sub-request goes to
  //                                 // this model instead of Anthropic's small default - a
  //                                 // custom model, or any Anthropic id (claude-opus-5...)
  //   smallFastModel?: "deepseek-flash", // the CLI's ANTHROPIC_SMALL_FAST_MODEL slot:
  //                                 // WebFetch's page synthesis, the mid-turn intent
  //                                 // classifier, and - when webSearch is unset - the
  //                                 // web-search sub-request run on this model. A custom
  //                                 // alias (routed by the gateway), or any Anthropic id,
  //                                 // or absent for the CLI's own small default.
  //   subagentModel?: "deepseek-flash[1m]", // the model of sub-agents that name none
  //   providers: [{
  //     id: "deepseek", baseUrl: "https://api.deepseek.com/anthropic",
  //     apiKey | apiKeyEnv | apiKeyFile, headers?, userAgent?, stripBillingHeader?,
  //     extraBody?,                 // fixed extra fields of every Messages request body
  //     effortMap?, context?,
  //     models: [{ id, name?, shortName?, description?, badge?, section?,
  //                context?, vision?, thinking?, webSearch?, effort?, effortDefault? }]
  //   }]
  // }
  // Two sources, merged: the hand-owned .jsonc and the .json the Settings
  // panel writes. `enabled` and `surfaces` come from the .jsonc when set there
  // (the switch then shows itself as locked), else from the .json. Providers
  // come from BOTH lists - a .jsonc provider is locked (the panel shows it,
  // cannot edit it) and wins over a .json provider with the same id.
  //
  // Keys the panel stores go to <userData>/custom-models/secrets.json (0600
  // in a 0700 dir), never into claude-desktop-extra.json - that file is
  // shared with every other extra, rewritten by their writers with default
  // permissions, and read by users who paste it into bug reports. A provider
  // whose key lives there carries apiKeyStored:true in the .json.
  var warned = Object.create(null);
  function warnOnce(key, msg) {
    if (warned[key]) return;
    warned[key] = true;
    log("config: " + msg);
  }

  function expandHome(p) {
    // A leading ~\ too on Windows, where that is how a home-relative path is written.
    var home = typeof p === "string" && (p.indexOf("~/") === 0 || (process.platform === "win32" && p.indexOf("~\\") === 0));
    return home ? _path.join(_os.homedir(), p.slice(2)) : p;
  }
  function secretsPath() {
    var d = pathFor(SUBDIR);
    return d ? _path.join(d, SECRETS_NAME) : null;
  }
  // The subdir holds the keys (secrets.json): 0700, and brought back to 0700
  // if something widened it.
  function ensureDir(dir) {
    _fs.mkdirSync(dir, { recursive: true, mode: 448 });
    try { if (_fs.statSync(dir).mode & 63) _fs.chmodSync(dir, 448); } catch (e) {}
  }
  function readSecrets() {
    var v = readFileJson(secretsPath());
    var out = Object.create(null);
    if (v) Object.keys(v).forEach(function (k) { if (typeof v[k] === "string") out[k] = v[k]; });
    return out;
  }
  // noSync: the caller writes the .json next and refreshes the routes once,
  // when both files agree.
  function writeSecrets(map, noSync) {
    var p = secretsPath();
    if (!p) return { ok: false, error: "no userData path" };
    try {
      ensureDir(_path.dirname(p));
      var tmp = p + ".cdb-tmp";
      _fs.writeFileSync(tmp, JSON.stringify(map, null, 2) + "\n", { encoding: "utf8", mode: 384 });
      _fs.renameSync(tmp, p);
      if (!noSync) syncRoutes();
      return { ok: true };
    } catch (e) {
      return { ok: false, error: "cannot write " + p + ": " + (e && e.message ? e.message : String(e)) };
    }
  }
  // Returns { key, source } - source names where it came from, for the panel
  // and the logs; the value itself only ever reaches the CLI.
  function resolveKey(p, idx, secrets) {
    if (typeof p.apiKey === "string" && p.apiKey.trim()) return { key: p.apiKey.trim(), source: "value" };
    if (typeof p.apiKeyEnv === "string" && p.apiKeyEnv.trim()) {
      var v = process.env[p.apiKeyEnv.trim()];
      if (typeof v === "string" && v.trim()) return { key: v.trim(), source: "env" };
      warnOnce("keyenv" + idx, "provider " + p.id + ": apiKeyEnv " + p.apiKeyEnv + " is not set in the app's environment");
    }
    if (typeof p.apiKeyFile === "string" && p.apiKeyFile.trim()) {
      try { return { key: _fs.readFileSync(expandHome(p.apiKeyFile.trim()), "utf8").trim(), source: "file" }; }
      catch (e) { warnOnce("keyfile" + idx, "provider " + p.id + ": cannot read apiKeyFile (" + e.message + ")"); }
    }
    if (p.apiKeyStored === true && typeof secrets[p.id] === "string" && secrets[p.id]) {
      return { key: secrets[p.id], source: "stored" };
    }
    return { key: "", source: "none" };
  }

  function normaliseModel(raw, pid, idx) {
    if (!isObj(raw) || typeof raw.id !== "string" || !ID_RE.test(raw.id.trim())) {
      warnOnce("model" + pid + idx, "provider " + pid + ": models[" + idx + "] needs a plain string id - skipped");
      return null;
    }
    var id = raw.id.trim();
    var alias = aliasFor(pid, id);
    var renamed = alias !== (id.indexOf(ID_PREFIX) === 0 ? id : ID_PREFIX + id);
    var named = typeof raw.name === "string" && !!raw.name.trim();
    var m = {
      id: id,
      alias: alias,
      named: named,
      name: named ? raw.name.trim() : (renamed ? id + " (" + pid + ")" : id),
      description: typeof raw.description === "string" ? raw.description.trim() : "",
      shortName: typeof raw.shortName === "string" && raw.shortName.trim() ? raw.shortName.trim() : "",
      badge: typeof raw.badge === "string" && raw.badge.trim() ? raw.badge.trim() : "",
      section: raw.section === "overflow" ? "overflow" : "main",
      vision: raw.vision !== false,
      thinking: raw.thinking !== false,
      webSearch: raw.webSearch !== false
    };
    if (Array.isArray(raw.effort)) {
      var lv = raw.effort.filter(function (x) { return EFFORT_ORDER.indexOf(x) !== -1; });
      if (lv.length) m.effort = EFFORT_ORDER.filter(function (x) { return lv.indexOf(x) !== -1; });
    }
    if (typeof raw.effortDefault === "string" && EFFORT_ORDER.indexOf(raw.effortDefault) !== -1) {
      m.effortDefault = raw.effortDefault;
    }
    // Unset here = the provider's (see normaliseProvider). `context1m: true`
    // is the spelling of the first release, kept as "both".
    if (CONTEXT_MODES.indexOf(raw.context) !== -1) m.context = raw.context;
    else if (raw.context1m === true) m.context = "both";
    else if (raw.context !== undefined) {
      warnOnce("ctx" + pid + id, "provider " + pid + ": model " + id + " has context " + JSON.stringify(raw.context) +
        ", not one of " + CONTEXT_MODES.join(", ") + " - the provider's or default size is used");
    }
    // Its sub-agent type: on unless `agent: false`; an object customises the
    // name, the description and the prompt (agentDefs fills the rest). The
    // name is resolved in readConfig, where uniqueness can be checked.
    m.agent = raw.agent !== false;
    if (isObj(raw.agent)) {
      if (typeof raw.agent.name === "string" && raw.agent.name.trim()) m.agentWanted = raw.agent.name.trim().toLowerCase();
      if (typeof raw.agent.description === "string" && raw.agent.description.trim()) m.agentDescription = raw.agent.description.trim();
      if (typeof raw.agent.prompt === "string" && raw.agent.prompt.trim()) m.agentPrompt = raw.agent.prompt.trim();
    }
    return m;
  }
  // The ids a model is listed under, per its context mode - what the picker
  // shows, what the page persists, what the CLI receives as --model.
  function listedIds(m) {
    if (m.context === "1m") return [m.alias + "[1m]"];
    if (m.context === "both") return [m.alias, m.alias + "[1m]"];
    return [m.alias];
  }
  // The id a sub-agent (or the sub-agent default) runs the model under: the
  // 1M twin when the model is listed with one - an agent's job is the long one.
  function agentModelId(m) {
    var ids = listedIds(m);
    return ids[ids.length - 1];
  }
  function slug(s) {
    return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
  }

  // A preset's pattern for model ids; null when it is none (nothing is limited then).
  function idPattern(src) {
    try { return new RegExp(src); } catch (e) { return null; }
  }
  function normaliseProvider(raw, idx, locked, secrets) {
    if (!isObj(raw)) { warnOnce("prov" + idx, "providers[" + idx + "] is not an object - skipped"); return null; }
    var id = typeof raw.id === "string" && PROVIDER_ID_RE.test(raw.id.trim()) ? raw.id.trim() : "";
    if (!id) { warnOnce("provid" + idx, "providers[" + idx + "] needs an id (letters, digits, - _), skipped"); return null; }
    // The Messages path is always <base>/v1/messages: a base typed with its
    // /v1 (or the whole path) would post to .../v1/v1/messages, a 404.
    var baseUrl = typeof raw.baseUrl === "string"
      ? raw.baseUrl.trim().replace(/\/+$/, "").replace(/\/v1(?:\/messages)?$/, "") : "";
    if (!/^https?:\/\/[^\s]+$/.test(baseUrl)) {
      warnOnce("url" + idx, "provider " + id + ": baseUrl must be an http(s) URL - skipped");
      return null;
    }
    var k = resolveKey(Object.assign({}, raw, { id: id }), idx, secrets);
    var p = { id: id, baseUrl: baseUrl, apiKey: k.key, keySource: k.source, locked: locked, models: [] };
    // The endpoint needs no key (a local server): an explicit statement in the
    // config, only the boolean true - never derived from an empty key. A key
    // that IS stored is still sent.
    p.noKey = raw.noKey === true;
    // Anthropic's own API (your API credit): the gateway forwards the CLI's
    // request as it is - prompt caching, betas, signed thinking - with the
    // key instead of the subscription's login.
    p.native = originOf(baseUrl) === ANTHROPIC_API_ORIGIN;
    if (typeof raw.preset === "string" && presetOf(raw.preset)) p.preset = raw.preset;
    var pr = p.preset ? presetOf(p.preset) : null;
    // The effort values the provider's API accepts under the app's names -
    // an API convention, so it lives on the provider; a model may still
    // override it in the file. Absent: the preset's knowledge, else all five.
    var levels = null;
    if (Array.isArray(raw.effort)) {
      levels = EFFORT_ORDER.filter(function (l) { return raw.effort.indexOf(l) !== -1; });
      if (!levels.length) levels = null;
    }
    if (!levels && pr && pr.effort) levels = pr.effort.slice();
    p.effort = levels || EFFORT_ORDER.slice();
    // An explicit list is sent as it is by the gateway; without one, the
    // gateway's default table (DeepSeek's convention) applies.
    p.effortExplicit = !!levels;
    // The context window its models are exposed with (CONTEXT_MODES): the
    // file's value, else the preset's knowledge, else DEFAULT_CONTEXT.
    if (raw.context !== undefined && CONTEXT_MODES.indexOf(raw.context) === -1) {
      warnOnce("ctxp" + id, "provider " + id + ": context " + JSON.stringify(raw.context) +
        " is not one of " + CONTEXT_MODES.join(", ") + " - the preset's or default size is used");
    }
    if (CONTEXT_MODES.indexOf(raw.context) !== -1) p.context = raw.context;
    else if (pr && pr.context) p.context = pr.context;
    else p.context = DEFAULT_CONTEXT;
    if (typeof raw.modelsUrl === "string" && /^https?:\/\/[^\s]+$/.test(raw.modelsUrl.trim())) p.modelsUrl = raw.modelsUrl.trim();
    if (isObj(raw.headers)) {
      // Only what fetch accepts: a malformed header would make every request
      // to the provider fail as a network error.
      p.headers = Object.create(null);
      Object.keys(raw.headers).forEach(function (k) {
        var v = raw.headers[k];
        if (k !== "__proto__" && k !== "constructor" && k !== "prototype" &&
            typeof v === "string" && HEADER_NAME_RE.test(k) && !/[^\t\x20-\x7e\x80-\xff]/.test(v)) p.headers[k] = v;
        else warnOnce("hdr" + id + k, "provider " + id + ": header " + JSON.stringify(k) + " is not a valid HTTP header - not sent");
      });
    }
    // Optional header name carrying a stable per-conversation session id
    // (e.g. x-opencode-session). Inherited from the preset only when omitted.
    if (raw.sessionHeader !== undefined) {
      var sh = typeof raw.sessionHeader === "string" ? raw.sessionHeader.trim() : "";
      if (validSessionHeader(sh)) p.sessionHeader = sh;
      else if (sh || typeof raw.sessionHeader !== "string") {
        warnOnce("shdr" + id, "provider " + id + ": sessionHeader must be a valid non-reserved HTTP header name, at most 100 characters - not sent");
      }
    } else if (pr && pr.sessionHeader && validSessionHeader(pr.sessionHeader)) {
      p.sessionHeader = pr.sessionHeader;
    }
    // The User-Agent every request to this endpoint carries - the sessions'
    // and the app's own (fetch models, test, detect). Absent: the preset's
    // default if any, else the runtime's.
    if (raw.userAgent !== undefined) {
      var ua = typeof raw.userAgent === "string" ? raw.userAgent.trim() : "";
      if (USER_AGENT_RE.test(ua)) p.userAgent = ua;
      else if (ua || typeof raw.userAgent !== "string") {
        warnOnce("ua" + id, "provider " + id + ": userAgent must be printable ASCII, at most 300 characters - not sent");
      }
    } else if (pr && pr.userAgent && USER_AGENT_RE.test(pr.userAgent)) {
      p.userAgent = pr.userAgent;
    }
    // Fixed extra fields for the body of every Messages request (a router's
    // `provider` object...). Treated like headers: file-only, shown by name
    // only, dropped when the base URL changes host. On Anthropic's API the
    // CLI's request goes as it is, so never there.
    if (raw.extraBody !== undefined) {
      if (p.native) warnOnce("xbn" + id, "provider " + id + ": extraBody is not used on Anthropic's own API - not sent");
      else if (!isObj(raw.extraBody)) warnOnce("xbo" + id, "provider " + id + ": extraBody must be an object - not sent");
      else {
        var extra = Object.create(null);
        Object.keys(raw.extraBody).forEach(function (k) {
          var json;
          try { json = JSON.stringify(raw.extraBody[k]); } catch (e) {}
          if (k && k.length <= 64 && k !== "__proto__" && k !== "constructor" && k !== "prototype" &&
              RESERVED_BODY_FIELDS.indexOf(k) === -1 && json !== undefined) extra[k] = JSON.parse(json);
          else warnOnce("xb" + id + "/" + k, "provider " + id + ": extraBody field " + JSON.stringify(k.slice(0, 80)) +
            " is reserved or not valid - not sent");
        });
        if (Buffer.byteLength(JSON.stringify(extra)) > EXTRA_BODY_MAX) {
          warnOnce("xbs" + id, "provider " + id + ": extraBody is over " + EXTRA_BODY_MAX + " bytes - none of it is sent");
        } else if (Object.keys(extra).length) p.extraBody = extra;
      }
    }
    // The CLI's billing line (cc_entrypoint=claude-desktop, first block of
    // the system prompt) is meaningless to another provider: dropped there on
    // request. Anthropic's API uses it, so never for a native provider.
    if (raw.stripBillingHeader !== undefined) {
      if (raw.stripBillingHeader === true && !p.native) p.stripBillingHeader = true;
    } else if (pr && pr.stripBillingHeader === true && !p.native) {
      p.stripBillingHeader = true;
    }
    // On the preset's own host: which model ids take images. The default for a
    // model that does not say (and what fetch models marks).
    var seeing = pr && pr.visionOnly && sameOrigin(pr.baseUrl, baseUrl) ? idPattern(pr.visionOnly) : null;
    if (seeing) p.visionOnly = pr.visionOnly;
    if (isObj(raw.effortMap)) p.effortMap = raw.effortMap;
    if (typeof raw.webSearch === "string" && raw.webSearch.trim()) p.webSearch = raw.webSearch.trim();
    (Array.isArray(raw.models) ? raw.models : []).forEach(function (m, i) {
      var n = normaliseModel(m, id, i);
      if (!n) return;
      if (!n.effort) n.effort = p.effort.slice();
      if (!n.context) n.context = p.context;
      if (typeof m.vision !== "boolean" && seeing && !seeing.test(n.id)) n.vision = false;
      p.models.push(n);
    });
    return p;
  }

  function readSources() {
    return {
      jsonc: readFileJson(pathFor(JSONC_NAME)) || {},
      json: readFileJson(pathFor(JSON_NAME)) || {}
    };
  }

  // An Anthropic model id: claude-..., and - once a bootstrap has been seen -
  // one the picker lists. A custom alias whose model is gone has the same
  // spelling and must not pass for one.
  // Never one of our own ids, configured (`seen`: readConfig's normalised
  // aliases) or retired (the alias history) - before the first bootstrap any
  // claude-* spelling would pass, and a retired alias would then be sent to
  // Anthropic as a web-search or small/fast model.
  function anthropicKnown(id, seen) {
    if (!ANTHROPIC_ID_RE.test(id)) return false;
    var n = normId(id);
    if (seen && seen[n]) return false;
    if (!realClaude(n) && Object.keys(loadAliases()).some(function (a) { return normId(a) === n; })) return false;
    if (!realClaude(n) && aliasHistoryLost) return false;
    return !lastAnthropicModels.length || lastAnthropicModels.some(function (m) { return m.id === id; });
  }
  function readConfig() {
    var src = readSources();
    var a = isObj(src.jsonc[PREF_KEY]) ? src.jsonc[PREF_KEY] : {};
    var b = isObj(src.json[PREF_KEY]) ? src.json[PREF_KEY] : {};
    var secrets = readSecrets();

    var providers = [];
    var byId = Object.create(null);
    var seenModel = Object.create(null);
    var seenOwner = Object.create(null);
    // The gateway matches ids trimmed, without trailing [...] groups and
    // lower-cased (normId): two aliases equal that way would be one route.
    var seenNorm = Object.create(null);
    function take(list, locked) {
      (Array.isArray(list) ? list : []).forEach(function (raw, idx) {
        var p = normaliseProvider(raw, idx, locked, secrets);
        if (!p) return;
        if (byId[p.id]) { warnOnce("dupprov" + p.id, "provider " + p.id + " is in both files - the .jsonc one wins"); return; }
        byId[p.id] = p;
        providers.push(p);
      });
    }
    take(a.providers, true);
    take(b.providers, false);
    var shared = sharedAliases(providers);
    providers.forEach(function (p) {
      p.shadowed = [];
      p.models = p.models.filter(function (m) {
        if (shared[m.alias]) {
          m.alias = qualifiedAlias(p.id, m.id);
          if (!m.named) m.name = m.id + " (" + p.id + ")";
        }
        if (shadowsAnthropic(m.alias)) {
          p.shadowed.push(m.id);
          warnOnce("shadow" + m.alias, "provider " + p.id + ": " + m.id + " would be listed as " + m.alias +
            ", one of Anthropic's own model ids - skipped (it would take that model's sessions away from your " +
            "subscription); give the provider another id");
          return false;
        }
        if (seenModel[m.alias]) {
          warnOnce("dup" + m.alias, seenOwner[m.alias] === p.id
            ? "provider " + p.id + ": model id " + m.id + " listed twice - keeping the first"
            : "provider " + p.id + ": " + m.id + " would be listed as " + m.alias + ", which " + seenOwner[m.alias] +
              " already lists - skipped");
          return false;
        }
        var nid = normId(m.alias);
        if (seenNorm[nid]) {
          warnOnce("norm" + m.alias, "provider " + p.id + ": " + m.id + " would be listed as " + m.alias + ", which differs from " +
            seenNorm[nid] + " only by case or a [...] suffix (the gateway could not tell them apart) - skipped");
          return false;
        }
        seenNorm[nid] = m.alias;
        seenModel[m.alias] = m;
        seenOwner[m.alias] = p.id;
        return true;
      });
    });
    // A name two providers share is neither copy's: a reference to it says
    // which names to use instead.
    function sharedNote(name) {
      if (!shared[name]) return "";
      var names = [];
      providers.forEach(function (p) {
        p.models.forEach(function (m) { if (aliasFor(p.id, m.id) === name) names.push(m.alias); });
      });
      return "more than one provider lists - name one of " + names.join(", ");
    }
    var usable = providers.filter(function (p) { return p.models.length > 0; });

    var surfRaw = Array.isArray(a.surfaces) ? a.surfaces : (Array.isArray(b.surfaces) ? b.surfaces : null);
    var surfaces = surfRaw
      ? surfRaw.filter(function (s) { return typeof s === "string" && SURFACE_RE.test(s); })
      : DEFAULT_SURFACES;
    if (!surfaces.length) surfaces = DEFAULT_SURFACES;

    // Off by default, like every community feature: configuring a model does
    // not list it until the switch (or `enabled: true` in the .jsonc) says so.
    var enabled, source;
    if (typeof a.enabled === "boolean") { enabled = a.enabled; source = "jsonc-locked"; }
    else if (typeof b.enabled === "boolean") { enabled = b.enabled; source = "json"; }
    else { enabled = false; source = "default"; }

    // Web search is one app-wide choice (the CLI sends one sub-request per
    // search, whatever the session's model): the .jsonc value, else the
    // .json one, else - for configs written before it was global - the first
    // provider that names one. Resolved to the alias of a configured model.
    var wsRaw = typeof a.webSearch === "string" ? a.webSearch
      : (typeof b.webSearch === "string" ? b.webSearch : "");
    var wsLocked = typeof a.webSearch === "string";
    var wsFrom = null;
    if (!wsRaw) usable.some(function (p) { if (p.webSearch) { wsRaw = p.webSearch; wsFrom = p; return true; } return false; });
    var webSearch = "";
    if (wsRaw.trim()) {
      // The [1m] spelling the picker shows names the same model.
      var want = wsRaw.trim().replace(/\[1m\]$/, "");
      var alias = want.indexOf(ID_PREFIX) === 0 ? want : ID_PREFIX + want;
      // A provider's own webSearch names one of its models, by id or alias.
      if (wsFrom) {
        wsFrom.models.forEach(function (m) {
          if (m.id === want || m.alias === alias || aliasFor(wsFrom.id, m.id) === alias) alias = m.alias;
        });
      }
      if (seenModel[alias]) {
        if (seenModel[alias].webSearch) webSearch = alias;
        else warnOnce("wsno" + want, "webSearch names " + want + ", which is marked without the web search tool - web search stays on Anthropic");
      } else if (anthropicKnown(want, seenNorm)) webSearch = want;
      else warnOnce("ws" + want, "webSearch names " + want + ", which " + (sharedNote(alias) ||
        "is neither a configured model nor an Anthropic model the picker lists") + " - web search stays on Anthropic");
    }

    // The CLI's "small/fast model" slot (ANTHROPIC_SMALL_FAST_MODEL): WebFetch
    // page synthesis, the mid-turn intent classifier, and - when webSearch is
    // not set - the web-search sub-request run on it. A custom alias (the
    // gateway routes it), or any Anthropic id, or "" for the CLI's own small
    // default. Resolved like webSearch: .jsonc value, else .json, but - unlike
    // webSearch - no per-provider fallback (there was none to inherit from).
    var sfRaw = typeof a.smallFastModel === "string" ? a.smallFastModel
      : (typeof b.smallFastModel === "string" ? b.smallFastModel : "");
    var sfLocked = typeof a.smallFastModel === "string";
    var smallFastModel = "";
    if (sfRaw.trim()) {
      var sfWant = sfRaw.trim().replace(/\[\w+\]$/, ""); // the [1m] twin is not the small/fast one
      var sfAlias = sfWant.indexOf(ID_PREFIX) === 0 ? sfWant : ID_PREFIX + sfWant;
      if (seenModel[sfAlias]) smallFastModel = sfAlias;
      else if (anthropicKnown(sfWant, seenNorm)) smallFastModel = sfWant;
      else warnOnce("sf" + sfWant, "smallFastModel names " + sfWant + ", which " + (sharedNote(sfAlias) ||
        "is neither a configured model nor an Anthropic model the picker lists") + " - the small/fast model stays on Anthropic");
    }
    // While no web-search model is set, the CLI sends its web-search
    // sub-request to the session's model or to the small/fast one (a server
    // flag decides): a custom model without the web search tool cannot answer
    // it, and the gateway refuses it with that reason.
    var searchConflict = "";
    if (!webSearch) {
      var noTool = [];
      usable.forEach(function (p) { p.models.forEach(function (m) { if (m.webSearch === false) noTool.push(m.name); }); });
      if (noTool.length) {
        searchConflict = noTool.join(", ") + (noTool.length === 1 ? " is" : " are") + " marked without the web search tool. " +
          "While no web-search model is set, a web search goes to the session's model or to the small/fast model (Claude Code " +
          "decides) and fails on " + (noTool.length === 1 ? "it" : "those") + ". Pick a web-search model to search from any session.";
        if (smallFastModel && seenModel[smallFastModel] && seenModel[smallFastModel].webSearch === false) {
          warnOnce("sfws" + smallFastModel, "smallFastModel " + smallFastModel + " has no web search tool and webSearch is unset - web searches may be refused");
        }
      }
    }

    // Sub-agent type names, one per model that has one: the configured name
    // when valid, else the display name slugged; never a built-in's, never
    // twice - the provider id, then a counter, break a tie.
    var usedNames = Object.create(null);
    usable.forEach(function (p) {
      p.models.forEach(function (m) {
        if (!m.agent) return;
        var want = m.agentWanted || "";
        if (want && !AGENT_NAME_RE.test(want)) {
          warnOnce("agname" + m.alias, "model " + m.id + ": agent.name \"" + want + "\" is not lowercase letters, digits and - (max 40) - name generated instead");
          want = "";
        }
        if (!want) want = slug(m.name) || slug(m.id) || "custom-model";
        if (RESERVED_AGENT_NAMES.indexOf(want) !== -1) want = slug(want + "-" + p.id);
        var name = want;
        if (usedNames[name]) name = slug(want + "-" + p.id);
        for (var n = 2; usedNames[name]; n++) name = slug(want + "-" + n);
        usedNames[name] = true;
        m.agentName = name;
      });
    });

    // The default sub-agent model (CLAUDE_CODE_SUBAGENT_MODEL): what a
    // sub-agent whose definition names no model runs on - the CLI's own
    // general-purpose and Plan included; not Explore, which the CLI pins to
    // "inherit" (the session's model), and not a type with a model of its own
    // (checked in the CLI 2.1.266: CLAUDE_CODE_SUBAGENT_MODEL_FORCE would
    // override those too, ours included - not offered). "" = the CLI's own
    // default, the session's model. Resolved to the listed id.
    var samRaw = typeof a.subagentModel === "string" ? a.subagentModel
      : (typeof b.subagentModel === "string" ? b.subagentModel : "");
    var samLocked = typeof a.subagentModel === "string";
    var subagentModel = "";
    if (samRaw.trim()) {
      var samWant = samRaw.trim().replace(/\[1m\]$/, "");
      var samAlias = samWant.indexOf(ID_PREFIX) === 0 ? samWant : ID_PREFIX + samWant;
      if (seenModel[samAlias]) subagentModel = agentModelId(seenModel[samAlias]);
      else warnOnce("sam" + samWant, "subagentModel names " + samWant + ", which " + (sharedNote(samAlias) ||
        "is not a configured model") + " - sub-agents keep the CLI's default");
    }
    // Whether every new session's system prompt gets the one line that tells
    // Claude these models and sub-agent types exist (announceText).
    var announce = typeof a.announce === "boolean" ? a.announce
      : (typeof b.announce === "boolean" ? b.announce : true);
    var announceLocked = typeof a.announce === "boolean";
    // "Prefer Remote Control in new sessions": with the app's own "Remote
    // Control on by default" preference, a new session on a Claude model
    // starts without custom models, so that Remote Control can connect (see
    // routeWish). Off unless set; only `true` counts.
    var preferRemoteControl = typeof a.preferRemoteControl === "boolean" ? a.preferRemoteControl
      : (typeof b.preferRemoteControl === "boolean" ? b.preferRemoteControl : false);
    var preferRemoteControlLocked = typeof a.preferRemoteControl === "boolean";

    return { enabled: enabled, source: source, surfaces: surfaces, providers: usable,
      allProviders: providers, configured: usable.length > 0,
      webSearch: webSearch, webSearchLocked: wsLocked,
      smallFastModel: smallFastModel, smallFastModelLocked: sfLocked, searchConflict: searchConflict,
      subagentModel: subagentModel, subagentModelLocked: samLocked,
      announce: announce, announceLocked: announceLocked,
      preferRemoteControl: preferRemoteControl, preferRemoteControlLocked: preferRemoteControlLocked };
  }
  function activeConfig() {
    var c = readConfig();
    return c.enabled && c.configured ? c : null;
  }

  // The file to write for p: a symlinked settings file (dotfiles, a Nix store)
  // is written through and stays a link. Throws when that target cannot be written.
  // realpathSync.native resolves as the kernel does, "dir-link/.." included.
  function writeTarget(p) {
    var st;
    try { st = _fs.lstatSync(p); } catch (e) { if (e.code === "ENOENT") return p; throw e; }
    if (!st.isSymbolicLink()) return p;
    var real;
    try { real = _fs.realpathSync.native(p); }
    catch (e2) {
      if (e2.code !== "ENOENT") throw e2;
      // Dangling: joined without normalising, and the parent must resolve.
      var to = _fs.readlinkSync(p);
      if (!_path.isAbsolute(to)) to = _path.dirname(p) + "/" + to;
      return writeTarget(_fs.realpathSync.native(_path.dirname(to)) + "/" + _path.basename(to));
    }
    _fs.accessSync(real, _fs.constants.W_OK);
    return real;
  }
  // Atomic, keeping the file's permission bits: a private file stays private.
  // Throws, with no temp file left.
  function writeKeeping(p, text) {
    var real = writeTarget(p), mode = null;
    try { mode = _fs.statSync(real).mode & 511; } catch (e) { if (e.code !== "ENOENT") mode = 384; }
    // A .cdb-bak of an earlier version can be wider than the file: narrow it.
    if (mode !== null) [p, real].forEach(function (f) {
      try {
        var has = _fs.statSync(f + ".cdb-bak").mode & 511;
        if (has & ~mode) _fs.chmodSync(f + ".cdb-bak", has & mode);
      } catch (e) {}
    });
    var tmp = real + ".cdb-tmp";
    // A leftover keeps its mode and may be a link: always a new file.
    try { _fs.unlinkSync(tmp); } catch (e) {}
    try {
      _fs.writeFileSync(tmp, text, { encoding: "utf8", flag: "wx", mode: mode === null ? 438 : 384 });
      if (mode !== null) _fs.chmodSync(tmp, mode);
      _fs.renameSync(tmp, real);
    } catch (e2) {
      try { _fs.unlinkSync(tmp); } catch (e3) {}
      throw e2;
    }
  }
  // The one-time copy sits next to the real file and is never wider than it.
  function keepOriginal(p, raw) {
    try {
      var real = p, mode = 384;
      try { real = _fs.realpathSync.native(p); } catch (e) {}
      try { mode = _fs.statSync(real).mode & 511; } catch (e) {}
      _fs.writeFileSync(real + ".cdb-bak", raw, { flag: "wx", mode: mode });
      _fs.chmodSync(real + ".cdb-bak", mode);
    } catch (e2) {}
  }
  // Writes ONLY the .json, tmp + rename, every other key survives. A broken
  // existing file refuses instead of being overwritten (see files_quick_open_main.js
  // for the reasoning; same contract here). `mutate(customModels)` edits the
  // key in place and returns nothing.
  function writeJson(mutate) {
    var p = pathFor(JSON_NAME);
    if (!p) return { ok: false, error: "no userData path" };
    var raw = null;
    try { raw = _fs.readFileSync(p, "utf8"); }
    catch (e) {
      if (e.code !== "ENOENT") return { ok: false, error: "cannot read " + p + ": " + ((e && e.message) || String(e)) };
    }
    var cfg = {};
    if (raw !== null) {
      var stripped = stripComments(raw);
      try { cfg = stripped.trim() ? JSON.parse(stripped) : {}; }
      catch (e2) {
        return { ok: false, error: p + " is not valid JSON (" + e2.message + ") - fix or remove it first; nothing was written" };
      }
      if (!isObj(cfg)) return { ok: false, error: p + " must contain a JSON object; nothing was written" };
      if (stripped !== raw) {
        keepOriginal(p, raw);
      }
    }
    var cur = isObj(cfg[PREF_KEY]) ? cfg[PREF_KEY] : {};
    mutate(cur);
    if (Object.keys(cur).length) cfg[PREF_KEY] = cur; else delete cfg[PREF_KEY];
    try {
      writeKeeping(p, JSON.stringify(cfg, null, 2) + "\n");
    } catch (e4) {
      return { ok: false, error: "cannot write " + p + ": " + ((e4 && e4.message) || String(e4)) };
    }
    syncRoutes();
    return { ok: true, path: p };
  }
  function writePref(value) {
    return writeJson(function (cur) { cur.enabled = value; });
  }

  // ---- picker entries -------------------------------------------------------
  // The shape is the one the live bootstrap carries for the desktop Code
  // surface (`ccd`), observed 2026-09-13 - see baseline/CUSTOM_MODELS_ANCHORS.md:
  //   { id, name, short_name, section: "main"|"overflow"|"deprecated",
  //     capabilities: {compass, gsuite_tools, mm_images, mm_pdf, web_search},
  //     thinking: { type: "effort", description, effort_options: [{id, name,
  //       badge?, tooltip?}] } | { type: "effort_and_mode", ..., mode_options }
  //       | { type: "none" },
  //     quick_select?: true, notice?, fast_mode?, min_claude_code_version? }
  // Labels are LOCALISED server-side ("Élevé", "Par défaut"), so instead of
  // shipping English strings the effort menu is copied from the first
  // Anthropic entry of the same surface that has one, filtered to the levels
  // the model offers; the English table below is only the fallback for a
  // surface with no such entry.
  var EFFORT_ORDER = ["low", "medium", "high", "xhigh", "max"];
  var EFFORT_NAMES = { low: "Low", medium: "Medium", high: "High", xhigh: "Extra", max: "Max" };
  var EFFORT_DESC = "Higher effort means more thorough responses, but takes longer and uses your limits faster.";
  var DEFAULT_BADGE = { message: "Default", variant: "neutral" };
  var MODE_OPTIONS = [
    { id: "auto", name: "Thinking", description: "Can think for more complex tasks" },
    { id: "off", name: "Off" }
  ];

  // The surface's own effort menu, to borrow labels from: the first entry
  // whose thinking carries effort_options.
  function effortTemplate(surface) {
    var models = Array.isArray(surface.models) ? surface.models : [];
    for (var i = 0; i < models.length; i++) {
      var t = models[i] && models[i].thinking;
      if (isObj(t) && Array.isArray(t.effort_options) && t.effort_options.length) return t;
    }
    return null;
  }

  // The level the picker preselects: the configured one if it is offered,
  // else xhigh when offered (the app's own default for its top models), else
  // the highest level offered.
  function effortDefaultOf(m) {
    if (!m.thinking) return "";
    var levels = m.effort || EFFORT_ORDER;
    if (m.effortDefault && levels.indexOf(m.effortDefault) !== -1) return m.effortDefault;
    return levels.indexOf("xhigh") !== -1 ? "xhigh" : levels[levels.length - 1];
  }
  function thinkingSpec(m, template) {
    if (!m.thinking) return { type: "none" };
    var levels = m.effort || EFFORT_ORDER;
    var rec = effortDefaultOf(m);
    var byId = Object.create(null);
    var badge = null;
    if (template) {
      template.effort_options.forEach(function (o) {
        if (!isObj(o) || typeof o.id !== "string") return;
        byId[o.id] = o;
        if (isObj(o.badge) && !badge) badge = o.badge;
      });
    }
    var effort = levels.map(function (id) {
      var src = byId[id];
      var o = { id: id, name: src && typeof src.name === "string" ? src.name : EFFORT_NAMES[id] };
      if (src && isObj(src.tooltip)) o.tooltip = JSON.parse(JSON.stringify(src.tooltip));
      if (id === rec) { o.recommended = true; o.badge = JSON.parse(JSON.stringify(badge || DEFAULT_BADGE)); }
      return o;
    });
    var out = { type: "effort", description: template && typeof template.description === "string" ? template.description : EFFORT_DESC,
      effort_options: effort };
    if (template && Array.isArray(template.mode_options) && template.mode_options.length) {
      out.type = "effort_and_mode";
      out.mode_options = JSON.parse(JSON.stringify(template.mode_options));
    } else if (template && template.type === "effort_and_mode") {
      out.type = "effort_and_mode";
      out.mode_options = MODE_OPTIONS.map(function (o) { return Object.assign({}, o); });
    }
    return out;
  }

  function pickerEntries(m, surface) {
    var base = {
      id: m.alias,
      name: m.name,
      short_name: m.shortName || m.name,
      description: m.description,
      section: m.section,
      capabilities: { compass: true, gsuite_tools: true, mm_images: m.vision, mm_pdf: false, web_search: m.webSearch },
      thinking: thinkingSpec(m, effortTemplate(surface))
    };
    if (m.section === "main") base.quick_select = true;
    if (m.badge) base.badge = { message: m.badge, variant: "neutral" };
    // "1m": the [1m] spelling is the only one listed, under the plain name -
    // no supports_1m_context, which is what makes the page append " 1M".
    if (m.context === "1m") return [Object.assign({}, base, { id: m.alias + "[1m]" })];
    if (m.context !== "both") return [base];
    return [base, Object.assign({}, base, { id: m.alias + "[1m]", description: "1M context window", supports_1m_context: true })];
  }

  // Pure: returns the enriched bootstrap, or null when there is nothing to do
  // (no config, no model_selector_config, every entry already present).
  // `choices` (optional) is the selection store: {<state id>: {model, thinking}}.
  function enrichBootstrap(boot, cfg, choices) {
    if (!isObj(boot) || !Array.isArray(boot.model_selector_config)) return null;
    if (!cfg || !cfg.providers.length) return null;
    var changed = false;
    var aliases = listedAliases(cfg);
    boot.model_selector_config.forEach(function (surface) {
      if (!isObj(surface) || cfg.surfaces.indexOf(surface.id) === -1) return;
      if (!Array.isArray(surface.models)) surface.models = [];
      var have = Object.create(null);
      surface.models.forEach(function (e) { if (isObj(e) && typeof e.id === "string") have[e.id] = true; });
      cfg.providers.forEach(function (p) {
        p.models.forEach(function (m) {
          pickerEntries(m, surface).forEach(function (e) {
            if (have[e.id]) return;
            surface.models.push(e);
            have[e.id] = true;
            changed = true;
          });
        });
      });
    });
    // The remembered choice: what the server would carry for an Anthropic
    // model, applied to the state of the surfaces the page writes to.
    if (choices && Array.isArray(boot.model_selector_state)) {
      boot.model_selector_state.forEach(function (st) {
        if (!isObj(st) || typeof st.id !== "string") return;
        var c = choices[st.id];
        if (!c || !aliases[c.model]) return;
        if (st.model !== c.model) { st.model = c.model; changed = true; }
        var th = isObj(c.thinking) ? c.thinking : defaultThinkingState(aliases[c.model]);
        if (th) {
          st.thinking = JSON.parse(JSON.stringify(th));
          if (!Array.isArray(st.thinking_by_model)) st.thinking_by_model = [];
          var found = false;
          st.thinking_by_model.forEach(function (e) {
            if (isObj(e) && e.id === c.model) { e.thinking = JSON.parse(JSON.stringify(th)); found = true; }
          });
          if (!found) st.thinking_by_model.push({ id: c.model, thinking: JSON.parse(JSON.stringify(th)) });
          changed = true;
        }
      });
    }
    return changed ? boot : null;
  }
  function defaultThinkingState(m) {
    if (!m || !m.thinking) return null;
    return { type: "effort", effort: effortDefaultOf(m) };
  }

  // ---- remembered selection --------------------------------------------------
  // The page persists the picked model server-side: PATCH /api/organizations/
  // <org>/model_selector_state/<surface> with {model, thinking...}, answered
  // with the surface's state ({id, model, thinking_by_model:[...]}) and
  // returned in every bootstrap. claude.ai refuses an id it does not know
  // (400 model_not_selectable), so a custom model would be forgotten the
  // moment the session ends. The store below is that server state, kept in
  // the profile for our models only: a refused PATCH for one of ours is
  // answered locally in the server's own shape and remembered, and the next
  // bootstrap carries the choice back exactly as it would for Opus. A PATCH
  // the server accepts (an Anthropic model was picked) drops the memory for
  // that surface, so the server's state wins again.
  var STATE_NAME = "selection.json";
  function statePath() {
    var d = pathFor(SUBDIR);
    return d ? _path.join(d, STATE_NAME) : null;
  }
  function readChoices() {
    var v = readFileJson(statePath());
    var out = Object.create(null);
    if (v) Object.keys(v).forEach(function (k) {
      if (isObj(v[k]) && typeof v[k].model === "string") out[k] = v[k];
    });
    return out;
  }
  function writeChoices(map) {
    var p = statePath();
    if (!p) return;
    try {
      ensureDir(_path.dirname(p));
      var tmp = p + ".cdb-tmp";
      _fs.writeFileSync(tmp, JSON.stringify(map, null, 2) + "\n", { encoding: "utf8", mode: 384 });
      _fs.renameSync(tmp, p);
    } catch (e) { log("cannot write " + p + ": " + (e && e.message ? e.message : String(e))); }
  }
  // The last state the server sent for each surface, to answer a refused
  // PATCH with a complete object (thinking_by_model for every other model).
  var lastServerState = Object.create(null);
  // The Anthropic models the bootstrap listed for the first configured
  // surface, so the panel can offer them as web-search targets by name.
  var lastAnthropicModels = [];
  // Returns true when a configured model turned out to carry the id of an
  // Anthropic one this bootstrap lists: the caller reads the config again.
  function rememberServerState(boot, cfg) {
    if (!isObj(boot)) return false;
    if (Array.isArray(boot.model_selector_state)) {
      boot.model_selector_state.forEach(function (st) {
        if (isObj(st) && typeof st.id === "string") lastServerState[st.id] = JSON.parse(JSON.stringify(st));
      });
    }
    var collided = false;
    if (Array.isArray(boot.model_selector_config)) {
      // This is the server's own list (read before enrichBootstrap), so every
      // claude- id in it is Anthropic's.
      boot.model_selector_config.forEach(function (sf) {
        if (!isObj(sf) || !Array.isArray(sf.models)) return;
        sf.models.forEach(function (m) {
          if (isObj(m) && typeof m.id === "string" && ANTHROPIC_ID_RE.test(m.id.replace(/\[1m\]$/, ""))) {
            serverAnthropicIds[m.id.replace(/\[1m\]$/, "")] = true;
          }
        });
      });
      collided = !!cfg && cfg.providers.some(function (p) {
        return p.models.some(function (m) { return shadowsAnthropic(m.alias); });
      });
      var want = cfg && cfg.surfaces ? cfg.surfaces[0] : DEFAULT_SURFACES[0];
      boot.model_selector_config.forEach(function (sf) {
        if (!isObj(sf) || sf.id !== want || !Array.isArray(sf.models)) return;
        var ours = Object.create(null);
        (cfg ? cfg.providers : []).forEach(function (p) {
          p.models.forEach(function (m) {
            if (shadowsAnthropic(m.alias)) return;
            ours[m.alias] = true; ours[m.alias + "[1m]"] = true;
          });
        });
        lastAnthropicModels = sf.models.filter(function (m) {
          return isObj(m) && typeof m.id === "string" && ANTHROPIC_ID_RE.test(m.id) && !ours[m.id] &&
            !(isObj(m.capabilities) && m.capabilities.web_search === false) && m.section !== "deprecated";
        }).map(function (m) { return { id: m.id, name: typeof m.name === "string" ? m.name : m.id }; });
      });
    }
    return collided;
  }
  function surfaceOf(url) {
    var m = /\/model_selector_state\/([a-z0-9_]+)(?:[?#]|$)/.exec(String(url));
    return m ? m[1] : null;
  }
  // Pure: given the surface, the page's request body, the response status
  // and the configured aliases, decide what to store and what to answer.
  // Returns { choices: <new store or null when unchanged>, reply: <body or null> }.
  function selectionOutcome(surface, method, reqBody, status, cfg, choices) {
    if (method !== "PATCH" || !surface) return { choices: null, reply: null };
    var aliases = listedAliases(cfg);
    var req = null;
    try { req = JSON.parse(reqBody || ""); } catch (e) {}
    if (!isObj(req)) return { choices: null, reply: null };
    var carriesModel = typeof req.model === "string";
    var ours = carriesModel && !!aliases[req.model];
    var next = Object.assign(Object.create(null), choices);
    var remembered = next[surface] && aliases[next[surface].model] ? next[surface] : null;
    if (status >= 200 && status < 300) {
      // The server took it. A model it knows (an Anthropic one was picked):
      // its state is authoritative again. A write without a model - the
      // page adjusting the thinking or fast mode of the CURRENT model - is
      // applied by the server to the model it holds (Opus), not to ours:
      // the memory stays, updated with the thinking the page asked for, and
      // the page gets our state back instead of the server's.
      if (carriesModel) {
        if (remembered) { delete next[surface]; return { choices: next, reply: null }; }
        return { choices: null, reply: null };
      }
      if (!remembered) return { choices: null, reply: null };
      if (isObj(req.thinking)) remembered.thinking = req.thinking;
      return { choices: next, reply: stateReply(surface, remembered.model, remembered.thinking) };
    }
    if (!ours || status < 400) return { choices: null, reply: null };
    var thinking = isObj(req.thinking) ? req.thinking : defaultThinkingState(aliases[req.model]);
    next[surface] = { model: req.model, thinking: thinking };
    return { choices: next, reply: stateReply(surface, req.model, thinking) };
  }
  // Every id a configured model is listed under -> the model.
  function listedAliases(cfg) {
    var aliases = Object.create(null);
    cfg.providers.forEach(function (p) { p.models.forEach(function (m) {
      listedIds(m).forEach(function (id) { aliases[id] = m; });
    }); });
    return aliases;
  }
  // The server's own answer shape for a surface, built on the last state it
  // sent (thinking_by_model for every other model) with our model on top.
  function stateReply(surface, model, thinking) {
    var base = lastServerState[surface] ? JSON.parse(JSON.stringify(lastServerState[surface])) : { id: surface };
    var reply = { id: surface, model: model, thinking_by_model: Array.isArray(base.thinking_by_model) ? base.thinking_by_model : [] };
    if (thinking) {
      reply.thinking = JSON.parse(JSON.stringify(thinking));
      var found = false;
      reply.thinking_by_model.forEach(function (e) { if (isObj(e) && e.id === model) { e.thinking = thinking; found = true; } });
      if (!found) reply.thinking_by_model.push({ id: model, thinking: thinking });
    }
    return reply;
  }
  function onSelectionPaused(wc, params) {
    var dbg = wc.debugger;
    var id = params.requestId;
    function release() { dbg.sendCommand("Fetch.continueRequest", { requestId: id }).catch(function () {}); }
    if (!activeConfig()) { release(); return; }
    whenRouting().then(function () {
      // Nothing of ours is listed while routing is unavailable, so nothing of
      // ours can be picked either.
      var cfg = listingConfig();
      if (!cfg) { release(); return; }
      var surface = surfaceOf(params.request.url);
      var out = selectionOutcome(surface, params.request.method, params.request.postData, params.responseStatusCode, cfg, readChoices());
      if (out.choices) writeChoices(out.choices);
      if (!out.reply) { release(); return; }
      var body = Buffer.from(JSON.stringify(out.reply), "utf8").toString("base64");
      return dbg.sendCommand("Fetch.fulfillRequest", {
        requestId: id, responseCode: 200,
        responseHeaders: [{ name: "content-type", value: "application/json" }],
        body: body
      }).then(function () {
        log("selection: " + out.reply.model + " kept locally for surface " + surface + (params.responseStatusCode >= 400
          ? " (claude.ai does not know that id, HTTP " + params.responseStatusCode + " - expected)" : " (thinking updated)"));
      }, function (e) {
        log("selection: " + (e && e.message ? e.message : String(e)));
        release();
      });
    }).catch(function (e) {
      log("selection: " + (e && e.message ? e.message : String(e)) + " - passing the response through");
      release();
    });
  }

  // ---- bootstrap interception (CDP Fetch domain) ----------------------------
  // The page's own scripts run before dom-ready, so an executeJavaScript
  // fetch hook would arrive after the bootstrap request has left. The Fetch
  // domain pauses the RESPONSE in the network stack instead, whatever the
  // timing, and only for the URL patterns below - every other request is
  // untouched. DevTools can be open at the same time (Chromium multiplexes
  // clients). Every paused request MUST be released (fulfill or continue) or
  // the page hangs on it, hence the fail-open shape of onPaused.
  // The page fetches /edge-api/bootstrap/<org>/app_start (observed) or the
  // /api/ spelling of the same endpoint (the app's own 3p stub list names
  // both), and re-fetches it on its own schedule; each response is enriched.
  var PATTERNS = [];
  ["claude.ai", "*.claude.ai", "claude.com", "*.claude.com"].forEach(function (h) {
    ["/api/bootstrap", "/edge-api/bootstrap"].forEach(function (base) {
      // The bare endpoint (with or without a query) and the per-org app_start;
      // the other /bootstrap/<org>/* sub-resources are not paused at all.
      PATTERNS.push("*://" + h + base, "*://" + h + base + "?*", "*://" + h + base + "/*/app_start*");
    });
    PATTERNS.push("*://" + h + "/api/organizations/*/model_selector_state/*");
  });
  function hostOk(rawUrl) {
    var host;
    try { host = new _URL(String(rawUrl)).hostname; } catch (e) { return false; }
    return host === "claude.ai" || host.endsWith(".claude.ai") ||
      host === "claude.com" || host.endsWith(".claude.com");
  }
  function dropHopHeaders(headers) {
    return (Array.isArray(headers) ? headers : []).filter(function (h) {
      var n = String(h && h.name || "").toLowerCase();
      return n !== "content-length" && n !== "content-encoding" && n !== "transfer-encoding";
    });
  }

  function onPaused(wc, params) {
    var dbg = wc.debugger;
    var id = params.requestId;
    function release() { dbg.sendCommand("Fetch.continueRequest", { requestId: id }).catch(function () {}); }
    if (params.responseErrorReason || typeof params.responseStatusCode !== "number") { release(); return; }
    if (/\/model_selector_state\//.test(params.request.url)) { onSelectionPaused(wc, params); return; }
    if (params.responseStatusCode !== 200) { release(); return; }
    var cfg = activeConfig();
    if (!cfg) { release(); return; }
    // Fail closed: custom models are listed only while the gateway that
    // routes them listens (a start still in flight is waited for, briefly).
    whenRouting().then(function () {
      cfg = listingConfig();
      if (!cfg) {
        var why = routingState().reason || "routing is unavailable";
        if (lastUnlisted !== why) { lastUnlisted = why; log("bootstrap: custom models not listed - " + why); }
        release();
        return null;
      }
      return dbg.sendCommand("Fetch.getResponseBody", { requestId: id });
    }).then(function (res) {
      if (!res) return;
      var text = res.base64Encoded ? Buffer.from(res.body, "base64").toString("utf8") : res.body;
      var boot;
      try { boot = JSON.parse(text); }
      catch (e) { log("bootstrap: not JSON (" + e.message + ") - passing the response through"); release(); return; }
      if (DEBUG) {
        try {
          log("debug: bootstrap surfaces " + (boot.model_selector_config || []).map(function (sf) {
            return sf.id + "[" + (sf.models || []).map(function (m) { return m.id; }).join("|") + "]";
          }).join(" "));
        } catch (e) {}
      }
      lastUnlisted = "";
      var knownBefore = JSON.stringify(lastAnthropicModels);
      var collided = rememberServerState(boot, cfg);
      // The routes name the web-search target, which depends on the Anthropic
      // models a bootstrap lists: rebuilt whenever that list changed.
      if (!collided && JSON.stringify(lastAnthropicModels) !== knownBefore) syncRoutes();
      if (collided) {
        syncRoutes();
        cfg = listingConfig();
        if (!cfg) { release(); return; }
      }
      var out = enrichBootstrap(boot, cfg, readChoices());
      if (!out) { release(); return; }
      var body = Buffer.from(JSON.stringify(out), "utf8").toString("base64");
      return dbg.sendCommand("Fetch.fulfillRequest", {
        requestId: id,
        responseCode: params.responseStatusCode,
        responseHeaders: dropHopHeaders(params.responseHeaders),
        body: body
      }).then(function () {
        var n = 0;
        cfg.providers.forEach(function (p) { n += p.models.length; });
        log("bootstrap enriched: " + n + " custom model(s) on " + cfg.surfaces.join(",") + " (" + params.request.url + ")");
      });
    }).catch(function (e) {
      log("bootstrap: " + (e && e.message ? e.message : String(e)) + " - passing the response through");
      release();
    });
  }

  function safeUrl(wc) {
    try { return wc.getURL() || "(no url yet)"; } catch (e) { return "(no url)"; }
  }
  // The webContents we attached to, so turning the feature off can detach
  // from them at once instead of pausing (and releasing) the page's requests
  // until the next restart.
  var attachedTo = new Set();
  function attach(wc) {
    if (wc.__cdbCmAttached) return;
    var dbg = wc.debugger;
    if (!dbg) return;
    try { dbg.attach("1.3"); }
    catch (e) { log("debugger attach failed: " + (e && e.message ? e.message : String(e))); return; }
    wc.__cdbCmAttached = true;
    attachedTo.add(wc);
    // Listeners once per webContents: a re-attach after a detach must not
    // handle every paused request twice.
    if (!wc.__cdbCmListening) {
      wc.__cdbCmListening = true;
      dbg.on("message", function (_ev, method, params) {
        if (method === "Fetch.requestPaused") {
          try { onPaused(wc, params); }
          catch (e) { dbg.sendCommand("Fetch.continueRequest", { requestId: params.requestId }).catch(function () {}); }
        } else if (DEBUG && method === "Network.requestWillBeSent") {
          // CDB_CUSTOM_MODELS_DEBUG=1: every API request the page makes, path
          // only, so a moved bootstrap endpoint can be found again from the log.
          try {
            var u = new _URL(params.request.url);
            if (/^\/(edge-)?api\//.test(u.pathname)) log("debug: page " + params.request.method + " " + u.pathname);
          } catch (e) {}
        }
      });
      dbg.on("detach", function (_ev, reason) {
        wc.__cdbCmAttached = false;
        attachedTo.delete(wc);
        log("debugger detached (" + reason + ")" + (activeConfig() ? " - re-attaching on the next navigation" : ""));
      });
    }
    if (DEBUG) dbg.sendCommand("Network.enable").catch(function () {});
    dbg.sendCommand("Fetch.enable", {
      patterns: PATTERNS.map(function (u) { return { urlPattern: u, requestStage: "Response" }; })
    }).then(function () {
      log("watching /api/bootstrap responses on " + safeUrl(wc));
    }, function (e) {
      log("Fetch.enable failed: " + (e && e.message ? e.message : String(e)));
    });
  }

  _app.on("web-contents-created", function (_ev, wc) {
    // Only claude.ai/claude.com main frames; attach BEFORE the navigation
    // commits so the first bootstrap fetch is already covered.
    wc.on("did-start-navigation", function (details, url, isInPlace, isMainFrame) {
      try {
        var d = details && typeof details === "object" && "url" in details ? details : null;
        var u = d ? d.url : url;
        var main = d ? d.isMainFrame !== false : isMainFrame !== false;
        if (!main || !hostOk(u)) return;
        // Off (or nothing configured): no debugger at all - the page's
        // requests are not even paused.
        if (!activeConfig()) return;
        attach(wc);
      } catch (e) {}
    });
  });
  // Turned off: let go of every page now. Turned on: the next navigation
  // (the panel's Reload button) attaches.
  function detachAll() {
    attachedTo.forEach(function (wc) {
      try { if (!wc.isDestroyed() && wc.debugger.isAttached()) wc.debugger.detach(); } catch (e) {}
      wc.__cdbCmAttached = false;
    });
    attachedTo.clear();
  }

  // ---- routing: the gateway and the CLI environment --------------------------
  // Since Claude Code CLI 2.1.339 the CLI loads no external JS (BUN_OPTIONS is
  // ignored), so the routing runs in this process: the gateway module
  // (js/custom_models_gateway.js, embedded ahead of this one) listens on a
  // Unix socket (127.0.0.1 TCP on Windows), and a local Code session's CLI is
  // pointed at it with the variables gateway.env() returns (a socket, a base
  // URL and _CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL=1, which keeps the CLI's
  // first-party request shape). The gateway reads the routes per request
  // (getRoutes), so a key fixed or a model added reaches open sessions at once.
  //
  // WHERE the variables enter matters. Upstream reads the session env it
  // builds to decide whether the app talks to "its own endpoint" (an
  // ANTHROPIC_UNIX_SOCKET, a base URL that is not Anthropic's https host...)
  // and then holds Code Mode back, drops model variables, refuses side chats
  // and more (the census is in baseline/CUSTOM_MODELS_ANCHORS.md). So they
  // never enter that env:
  //  - sub-patch B (buildSessionEnv) awaits cliEnv(), which adds only MARK_VAR:
  //    a marker that says "a local Code session's env", nothing a consumer
  //    reads. It waits for a gateway start in flight, so the first session
  //    after the app starts is routed;
  //  - sub-patch E calls spawnEnv() on the Agent SDK's own COPY of
  //    options.env, made inside query() right before the transport spawns the
  //    CLI, with the query's options. That copy is held by the transport
  //    alone; only it gets the variables, and only when it carries the marker;
  //  - sub-patch D (configureSSHSpawn) calls remoteSpawn(), which drops the
  //    marker: an SSH/WSL session's CLI runs on another host;
  //  - sub-patch F calls modelGuard() in the SDK's Query.setModel().
  //
  // FAIL CLOSED: a custom alias (configured or retired) must never be the
  // model, the fallback model or a model slot of a CLI that is not pointed at
  // the gateway - it would go, with the user's login and transcript, to
  // Anthropic or to another endpoint. spawnEnv() (query creation: a resumed
  // session, a scheduled task, a spare...) and modelGuard() (a model switch,
  // a spare claimed by a session on a custom model) throw instead.
  var MARK_VAR = "CDB_CUSTOM_MODELS_SESSION";
  var FIRST_PARTY_BASE = "https://api.anthropic.com";
  // The variables that select another provider or gateway: upstream's own
  // list (its own-endpoint predicate's `switchedOn` entries) plus the
  // gateway switch. Not every CLAUDE_CODE_USE_* is one
  // (CLAUDE_CODE_USE_COWORK_PLUGINS is not).
  var PROVIDER_SWITCHES = ["CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_MANTLE", "CLAUDE_CODE_USE_ANTHROPIC_AWS",
    "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD", "CLAUDE_CODE_USE_FOUNDRY", "CLAUDE_CODE_USE_GATEWAY"];
  // What the gateway's forward hop needs from a session's env (upstream
  // writes managed proxy and CA settings there, not into process.env).
  var NET_VARS = ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy",
    "NO_PROXY", "no_proxy", "NODE_EXTRA_CA_CERTS", "NODE_USE_SYSTEM_CA", "CLAUDE_CODE_CERT_STORE"];
  // The env variables that name a model for the CLI (what the guard checks).
  var MODEL_VAR_RE = /^(?:ANTHROPIC_MODEL|ANTHROPIC_SMALL_FAST_MODEL|ANTHROPIC_DEFAULT_[A-Z0-9]+_MODEL|CLAUDE_CODE_SUBAGENT_MODEL)$/;
  var SOCKET_NAME_RE = /^gw-[0-9a-f]{8,32}\.sock$/;

  var gw = null;            // the gateway, once it listened
  var gwStarting = null;    // its start, while in flight
  var gwReason = "";        // why it is not listening ("" = no failure seen)
  var gwTempDir = null;     // a mkdtemp socket dir of ours, removed at quit
  var stopping = false;     // the app is quitting: nothing starts any more
  var lastForeignLogged = "";
  var lastUnlisted = "";    // the last "not listed" reason logged
  var netEnv = {};          // NET_VARS of the last routed session
  var routesCache = { providers: [] };
  // The env copies spawnEnv() pointed at the gateway: what sessionRouted()
  // (sub-patch C) and modelGuard() (F) recognise a routed session by.
  var routedEnvs = new WeakSet();

  function errText(e) { return e && e.message ? e.message : String(e); }
  // Logging must never make an upstream call path throw.
  function safeLog(m) { try { log(m); } catch (e) {} }
  function truthy(v) { return typeof v === "string" && /^(?:1|true|yes|on)$/i.test(v.trim()); }
  function upperMap(env) {
    var out = Object.create(null);
    Object.keys(env).forEach(function (k) { if (typeof env[k] === "string") out[k.toUpperCase()] = env[k]; });
    return out;
  }
  // Why an env cannot take our gateway: another provider, gateway or socket
  // is already in it. "" when there is none.
  function foreignGateway(env) {
    if (!isObj(env)) return "";
    var up = upperMap(env);
    for (var i = 0; i < PROVIDER_SWITCHES.length; i++) {
      if (truthy(up[PROVIDER_SWITCHES[i]])) {
        return PROVIDER_SWITCHES[i] + " is set (" + (PROVIDER_SWITCHES[i] === "CLAUDE_CODE_USE_GATEWAY" ? "a gateway" : "a cloud provider") + ")";
      }
    }
    if (up.ANTHROPIC_UNIX_SOCKET) return "ANTHROPIC_UNIX_SOCKET is set by another setting";
    if (truthy(up.CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST)) return "the app manages the provider (third-party mode)";
    if (truthy(up._CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL)) return "the app's own settings gateway is in use";
    var base = typeof up.ANTHROPIC_BASE_URL === "string" ? up.ANTHROPIC_BASE_URL.trim().replace(/\/+$/, "") : "";
    if (base && base !== FIRST_PARTY_BASE) return "ANTHROPIC_BASE_URL points to " + (originOf(base) || "another address");
    return "";
  }
  // The CLI applies the `env` of its user settings file itself: a gateway set
  // there would take over the base URL next to our socket. Re-read only when
  // the file's mtime or size changed.
  var settingsCache = Object.create(null);
  function settingsForeign(configDir) {
    var dir = typeof configDir === "string" && configDir.trim() ? configDir.trim() : _path.join(_os.homedir(), ".claude");
    return settingsFileForeign(_path.join(dir, "settings.json"));
  }
  function settingsFileForeign(p) {
    var st = null;
    try { st = _fs.statSync(p); } catch (e) {}
    var key = st ? st.mtimeMs + ":" + st.size : "none";
    var c = settingsCache[p];
    if (c && c.key === key) return c.why;
    var s = st ? readFileJson(p) : null;
    var why = s && isObj(s.env) ? foreignGateway(s.env) : "";
    if (why) why += " in " + p + " - remove it from the \"env\" section of that file to use custom models";
    settingsCache[p] = { key: key, why: why };
    return why;
  }
  // 3P mode (a managed inference provider) runs on its own userData
  // directory: upstream appends "-3p" to the profile's, so Claude-3p for the
  // default profile and Claude-<profile>-3p for a named one - the same test
  // the Deployment page applies (js/extra_settings_main.js). The older
  // Claude-3p-<x> form is accepted too.
  function thirdPartyMode() {
    var d = userDir();
    if (!d) return false;
    var b = _path.basename(d);
    return /-3p$/.test(b) || /^Claude-3p-/.test(b);
  }
  // What keeps custom models off for every session, checked afresh at every
  // call (listing, gateway start, session spawn): the app's environment, 3P
  // mode, the CLI's user settings. "" when nothing does.
  function globalForeign() {
    var why = foreignGateway(process.env);
    if (why) return why + " in the app's environment - unset it before starting the app to use custom models";
    if (thirdPartyMode()) return "the app runs in third-party mode (a managed inference provider) - custom models are not available there";
    return settingsForeign(process.env.CLAUDE_CONFIG_DIR);
  }
  // The same for the settings pages, asked whether the switch is on or not, so they
  // can say it before anybody switches on: { kind: "3p" | "env" | "settings" } or null.
  // Only the kind: the reason names the user's gateway and home folder, and goes to
  // the page (remote code) only with the routing state of a switch that is on.
  function blockedFor() {
    if (!globalForeign()) return null;
    return { kind: thirdPartyMode() ? "3p" : foreignGateway(process.env) ? "env" : "settings" };
  }
  function noteForeign(why) {
    if (lastForeignLogged !== why) safeLog("routing: not routed - " + why);
    lastForeignLogged = why;
  }

  // Where the socket goes: $XDG_RUNTIME_DIR/claude-desktop-extra<-profile>
  // when that is a private directory of ours, else a directory under the
  // profile's userData, else a fresh mkdtemp directory (0700). The gateway
  // refuses a socket path over 100 bytes (sun_path holds 108): the next
  // candidate is tried then. TCP (Windows, or CDB_CUSTOM_MODELS_TRANSPORT=tcp):
  // no directory.
  function profileSuffix() {
    var p = process.env.CLAUDE_PROFILE;
    if (typeof p !== "string" || !p) return "";
    return /^[A-Za-z0-9._-]{1,64}$/.test(p) ? "-" + p : null;
  }
  function runtimeDirUsable(d) {
    try {
      var st = _fs.statSync(d);
      if (!st.isDirectory() || (st.mode & 63)) return false;
      if (typeof process.getuid === "function" && st.uid !== process.getuid()) return false;
      _fs.accessSync(d, _fs.constants.W_OK);
      return true;
    } catch (e) { return false; }
  }
  function socketDirCandidates() {
    var out = [];
    var xdg = process.env.XDG_RUNTIME_DIR, suffix = profileSuffix();
    if (typeof xdg === "string" && _path.isAbsolute(xdg) && suffix !== null && runtimeDirUsable(xdg)) {
      out.push({ dir: _path.join(xdg, "claude-desktop-extra" + suffix) });
    }
    var d = pathFor(SUBDIR);
    if (d) out.push({ dir: _path.join(d, "run") });
    out.push({ temp: true });
    return out;
  }
  // Sockets a gateway of an earlier run left in one of our own directories
  // (a crash skips the unlink): only our name pattern, only sockets, never
  // through a symlink. Called before a gateway starts, when none is running.
  function removeStaleSockets(dir) {
    try {
      var ds = _fs.lstatSync(dir);
      if (!ds.isDirectory()) return;
      _fs.readdirSync(dir).forEach(function (name) {
        if (!SOCKET_NAME_RE.test(name)) return;
        var p = _path.join(dir, name);
        try { if (_fs.lstatSync(p).isSocket()) { _fs.unlinkSync(p); safeLog("removed the stale socket " + p); } } catch (e) {}
      });
    } catch (e) {}
  }
  // CDB_CUSTOM_MODELS_TRANSPORT: tcp | unix, for a measured comparison;
  // anything else is ignored (the module's default stays).
  var transportWarned = false;
  function transportChoice() {
    var v = process.env.CDB_CUSTOM_MODELS_TRANSPORT;
    if (v === undefined || v === "") return "";
    if (v === "tcp" || v === "unix") return v;
    if (!transportWarned) { transportWarned = true; safeLog("routing: CDB_CUSTOM_MODELS_TRANSPORT=" + JSON.stringify(String(v).slice(0, 40)) + " is not tcp or unix - ignored"); }
    return "";
  }
  function usageLogPath() {
    var d = pathFor("logs");
    return d ? _path.join(d, LOG_NAME) : null;
  }
  // No try/catch here on purpose: a getRoutes() that throws makes the gateway
  // refuse every claude-* id that is not a real Claude id (fail closed).
  function currentRoutes() { return routesCache; }
  // The gateway's own lines (one per routed or refused request, starts and
  // errors) go to logs/custom-models.log, timestamped as that file always was
  // (ISO time, pid), truncated past 1 MB. Errors are mirrored to the patch log.
  function gatewayLog(line) {
    var p = usageLogPath();
    if (p) {
      try {
        _fs.mkdirSync(_path.dirname(p), { recursive: true });
        var st = _fs.statSync(p, { throwIfNoEntry: false });
        if (st && st.size > 1000000) _fs.truncateSync(p, 0);
        _fs.appendFileSync(p, new Date().toISOString() + " [" + process.pid + "] " + line + "\n");
      } catch (e) {}
    }
    if (/^gateway (?:error|not started)/.test(String(line))) safeLog(line);
  }

  // Every alias ever listed, kept in custom-models/aliases.json (no keys): the
  // ones no longer configured go to the gateway as `retired`, so a resumed
  // session still on a removed model is refused instead of being forwarded to
  // Anthropic - across restarts too. The list never shrinks. A file that
  // cannot be read is kept as aliases.json.bad (the claude-* names in it are
  // salvaged) and, for this run, every claude-* id that is not Anthropic's
  // counts as ours (aliasHistoryLost) - the gateway gets the same flag.
  var ALIASES_NAME = "aliases.json";
  var knownAliases = null;
  var aliasHistoryLost = false;
  function aliasesPath() {
    var d = pathFor(SUBDIR);
    return d ? _path.join(d, ALIASES_NAME) : null;
  }
  function writeAliases() {
    var p = aliasesPath();
    if (!p) return;
    try {
      ensureDir(_path.dirname(p));
      var tmp = p + ".cdb-tmp";
      _fs.writeFileSync(tmp, JSON.stringify({ aliases: Object.keys(knownAliases).sort() }, null, 2) + "\n", { encoding: "utf8", mode: 384 });
      _fs.renameSync(tmp, p);
    } catch (e) {
      if (!aliasHistoryLost) safeLog("cannot write " + p + ": " + errText(e) + " - the alias history is not kept; every claude-* id that is not Anthropic's is treated as a custom model");
      aliasHistoryLost = true;
    }
  }
  function loadAliases() {
    if (knownAliases) return knownAliases;
    knownAliases = Object.create(null);
    var p = aliasesPath();
    if (!p) return knownAliases;
    var raw;
    try { raw = _fs.readFileSync(p, "utf8"); }
    catch (e) {
      if (e && e.code !== "ENOENT") {
        aliasHistoryLost = true;
        safeLog("cannot read " + p + ": " + errText(e) + " - every claude-* id that is not Anthropic's is treated as a custom model");
      }
      return knownAliases;
    }
    var v = null;
    try { v = JSON.parse(raw); } catch (e) {}
    if (isObj(v) && Array.isArray(v.aliases) && v.aliases.every(function (a) { return typeof a === "string"; })) {
      v.aliases.forEach(function (a) { if (a) knownAliases[a] = true; });
      return knownAliases;
    }
    aliasHistoryLost = true;
    (String(raw).match(/claude-[A-Za-z0-9._:\/-]+/g) || []).forEach(function (a) { knownAliases[a] = true; });
    try { _fs.renameSync(p, p + ".bad"); } catch (e) {}
    safeLog(p + " is unreadable - kept as " + ALIASES_NAME + ".bad, the names in it salvaged; until the app restarts every claude-* id " +
      "that is not Anthropic's is treated as a custom model");
    writeAliases();
    return knownAliases;
  }
  function realClaude(bare) { return ANTHROPIC_FAMILY_RE.test(bare) || serverAnthropicIds[bare] === true; }
  // An id the way the gateway matches it: trimmed, every trailing [...] group
  // stripped, lower-cased.
  // Same shape as normModel() in js/custom_models_gateway.js (a harness feeds
  // both one table).
  function normId(id) {
    var s = String(id).trim();
    for (;;) {
      var t = s.replace(/\[[^\[\]]*\]$/, "").trim();
      if (t === s) break;
      s = t;
    }
    return s.toLowerCase();
  }
  // The id as given when it is one of ours (configured or retired), else "".
  function customId(id) {
    if (typeof id !== "string" || !id.trim()) return "";
    var bare = normId(id);
    try {
      if (realClaude(bare)) return "";
      var known = loadAliases(), mine = false;
      Object.keys(known).forEach(function (a) { if (a.toLowerCase() === bare) mine = true; });
      if (!mine) readConfig().allProviders.forEach(function (p) { p.models.forEach(function (m) { if (m.alias.toLowerCase() === bare) mine = true; }); });
      if (mine) return id;
      return aliasHistoryLost && /^claude-/.test(bare) ? id : "";
    } catch (e) {
      // Unknown state: a claude-* id that is not Anthropic's counts as ours.
      return /^claude-/.test(bare) && !ANTHROPIC_FAMILY_RE.test(bare) ? id : "";
    }
  }
  // The first custom model a query would run on: its model, its fallback
  // model, or a model variable of its env.
  function customModelIn(opts, env) {
    var o = isObj(opts) ? opts : {};
    var hit = customId(o.model) || customId(o.fallbackModel);
    if (hit) return hit;
    if (isObj(env)) {
      var keys = Object.keys(env);
      for (var i = 0; i < keys.length; i++) {
        if (MODEL_VAR_RE.test(keys[i].toUpperCase())) { hit = customId(env[keys[i]]); if (hit) return hit; }
      }
    }
    return "";
  }
  var OFF_REASON = "custom models are switched off";
  // The refusal while the switch is off: where to turn them on.
  function offRefusal(id) {
    var e = new Error("The custom model " + id + " cannot run in this session: custom models are switched off. " +
      "Turn them on in Settings -> Extra -> Models, or switch this session to another model.");
    e.name = "CustomModelNotRouted";
    return e;
  }
  // Off, but providers or an alias history exist: our ids are still known.
  function switchedOffButKnown(full) {
    try { return (!!full && full.allProviders.length > 0) || Object.keys(loadAliases()).length > 0 || aliasHistoryLost; }
    catch (e) { return true; }
  }
  function customModelInSafe(opts, env) { try { return customModelIn(opts, env); } catch (e) { return ""; } }
  function refusal(id, why) {
    var e = new Error("The custom model " + id + " cannot run in this session: " + why +
      ". Start a new session, or switch this one to another model.");
    e.name = "CustomModelNotRouted";
    return e;
  }
  function routesFor(active) {
    var payload = routesPayload(active);
    var known = loadAliases(), current = Object.create(null), grew = false;
    if (active) {
      active.providers.forEach(function (p) {
        p.models.forEach(function (m) {
          current[m.alias] = true;
          if (!known[m.alias]) { known[m.alias] = true; grew = true; }
        });
      });
    }
    if (grew) writeAliases();
    // An alias a bootstrap later showed to be Anthropic's own is not retired.
    var retired = Object.keys(known).filter(function (a) { return !current[a] && !realClaude(a); }).sort();
    if (retired.length) payload.retired = retired;
    if (aliasHistoryLost) payload.aliasHistoryLost = true;
    return payload;
  }
  // The forward hop's proxy / CA variables: the app's own, overlaid with those
  // of the LAST routed session. LIMIT: the gateway is one per app, while
  // upstream builds them per session (the Code tab's environment variables,
  // per-organisation managed proxy, the system proxy); two sessions with
  // different proxy settings share the latest one.
  function forwardEnv() {
    var out = {};
    NET_VARS.forEach(function (k) { if (typeof process.env[k] === "string") out[k] = process.env[k]; });
    return Object.assign(out, netEnv);
  }

  // Starts the gateway (once; concurrent callers share the start). Resolves
  // true when it listens. Never while the feature is off, while another
  // gateway is configured for every session, or while the app quits.
  var lastStartBlock = "";
  function ensureGateway() {
    if (gw && gw.state().listening) return Promise.resolve(true);
    if (gwStarting) return gwStarting;
    if (stopping) return Promise.resolve(false);
    var block = globalForeign();
    if (block) {
      if (lastStartBlock !== block) safeLog("routing: the local forwarder is not started - another gateway is configured: " + block);
      lastStartBlock = block;
      return Promise.resolve(false);
    }
    lastStartBlock = "";
    var G = globalThis.__cdbCmGateway;
    if (!G || typeof G.create !== "function") {
      gwReason = "the local forwarder is missing from this build";
      safeLog("routing: " + gwReason + " - sessions start without it and custom models are not listed");
      return Promise.resolve(false);
    }
    // The routes it reads, current before it answers its first request.
    routesCache = routesFor(activeConfig());
    var transport = transportChoice();
    var tcp = transport ? transport === "tcp" : process.platform === "win32";
    var cands = tcp ? [{ none: true }] : socketDirCandidates();
    var errors = [];
    function next(i) {
      if (i >= cands.length || stopping) return Promise.resolve(false);
      var c = cands[i], dir = null, inst = null;
      try {
        if (c.temp) dir = _fs.mkdtempSync(_path.join(_os.tmpdir(), "cdx-cm-"));
        else if (c.dir) { ensureDir(c.dir); removeStaleSockets(c.dir); dir = c.dir; }
        // upstream: the gateway's own default (api.anthropic.com), never taken
        // from a session env.
        var o = { getRoutes: currentRoutes, socketDir: dir, platform: process.platform, log: gatewayLog, env: forwardEnv, debug: DEBUG };
        if (transport) o.transport = transport;
        inst = G.create(o);
      } catch (e) {
        errors.push((dir || c.dir || "socket dir") + ": " + errText(e));
        if (c.temp && dir) { try { _fs.rmSync(dir, { recursive: true, force: true }); } catch (e2) {} }
        return next(i + 1);
      }
      function drop() {
        try { inst.stop(); } catch (e2) {}
        if (c.temp && dir) { try { _fs.rmSync(dir, { recursive: true, force: true }); } catch (e3) {} }
        else if (dir) { try { _fs.rmdirSync(dir); } catch (e4) {} } // only when empty
      }
      return Promise.resolve().then(function () { return inst.start(); }).then(function () {
        var st = inst.state();
        if (!st || !st.listening) throw new Error((st && st.error) || "not listening after start");
        // Quit while it was starting: nothing may be left behind.
        if (stopping) { drop(); return false; }
        gw = inst;
        if (c.temp) gwTempDir = dir;
        return true;
      }).catch(function (e) {
        errors.push((dir || "tcp") + ": " + errText(e));
        drop();
        return next(i + 1);
      });
    }
    var thisStart = next(0).then(function (okd) {
      if (gwStarting === thisStart) gwStarting = null;
      if (okd) {
        gwReason = "";
        var keys = Object.keys(gw.env() || {});
        safeLog("routing: local forwarder listening" + (tcp ? " (127.0.0.1)" : " in " + (gwTempDir || "the runtime directory")) +
          "; Code sessions get " + keys.join(", "));
      } else if (!stopping) {
        gwReason = "the local forwarder could not start (" + errors.join("; ") + ")";
        safeLog("routing: " + gwReason + " - sessions start without it and custom models are not listed");
      }
      return okd;
    });
    gwStarting = thisStart;
    return thisStart;
  }
  // A gateway that stopped listening by itself (an error) is let go of: the
  // next configuration change starts a new one.
  function gatewayAlive() {
    if (!gw) return false;
    var st = gw.state();
    if (st && st.listening) return true;
    gwReason = "the local forwarder stopped" + (st && st.error ? " (" + st.error + ")" : "");
    safeLog("routing: " + gwReason + " - new sessions start without it and custom models are not listed");
    try { gw.stop(); } catch (e) {}
    gw = null;
    return false;
  }
  // At quit: nothing starts any more (a session spawned now is not routed,
  // and refused if it is on a custom model), the socket and a mkdtemp
  // directory of ours go.
  function stopGateway() {
    stopping = true;
    gwReason = "the app is quitting";
    if (gw) { try { gw.stop(); } catch (e) {} }
    gw = null;
    if (gwTempDir) { try { _fs.rmSync(gwTempDir, { recursive: true, force: true }); } catch (e) {} gwTempDir = null; }
  }
  // Waits for a start in flight - the safety bound (3 s) only matters for a
  // start that hangs. While on, a gateway nobody started yet (a bootstrap or
  // a session ahead of the deferred start) is started here.
  // A start that has not settled after 3 s is given up on for routing:
  // the reason says so and gwStarting is dropped, so the next session does
  // not wait again (should it still land, it is used from then on).
  function whenRouting() {
    if (!gw && !gwStarting && !gwReason && !stopping && activeConfig()) ensureGateway();
    if (!gwStarting) return Promise.resolve();
    var pending = gwStarting, timer = null;
    return Promise.race([pending, new Promise(function (r) { timer = setTimeout(function () { r("timeout"); }, 3000); })]).then(function (v) {
      if (timer) clearTimeout(timer);
      if (v === "timeout" && gwStarting === pending) {
        gwStarting = null;
        gwReason = "the local forwarder did not start within 3 s";
        safeLog("routing: " + gwReason + " - sessions start without it until it does");
      }
    });
  }
  // { ok, reason, starting? } for the Models page and the listing: ok only
  // while the feature is on, nothing configures another gateway for every
  // session, and the gateway listens. Computed afresh at every call.
  function routingState(cfg) {
    if (cfg === undefined) cfg = activeConfig();
    if (!cfg) return { ok: false, reason: "" };
    if (stopping) return { ok: false, reason: "the app is quitting" };
    var why = globalForeign();
    if (why) return { ok: false, reason: "another gateway is configured: " + why };
    if (gatewayAlive()) return { ok: true, reason: "" };
    if (gwStarting || (!gwReason && !gw)) return { ok: false, starting: true, reason: "the local forwarder is starting" };
    return { ok: false, reason: gwReason || "the local forwarder is not running" };
  }
  // The configuration the picker may list: none while routing is unavailable.
  function listingConfig() {
    var cfg = activeConfig();
    return cfg && routingState(cfg).ok ? cfg : null;
  }

  // The routes the gateway works from: providers with their keys, models with
  // what the sanitiser needs, the app-wide web-search target.
  function routesPayload(cfg) {
    if (!cfg) return { providers: [] };
    var payload = { providers: cfg.providers.map(function (p) {
      var o = { id: p.id, baseUrl: p.baseUrl, apiKey: p.apiKey,
        models: p.models.map(function (m) {
          // window: what the gateway's over-context rewrite names as the
          // maximum. 1M for a [1m]-only listing; a "both" model is 200k here
          // and 1M for a request whose id carries [1m] (the gateway decides
          // by the requested id).
          return { id: m.id, alias: m.alias, vision: m.vision, thinking: m.thinking, webSearch: m.webSearch,
            window: m.context === "1m" ? 1000000 : bareWindow(m) || 1000000 };
        }) };
      if (p.native) o.native = true;
      if (p.noKey === true) o.noKey = true;
      if (p.headers) o.headers = p.headers;
      if (p.sessionHeader) o.sessionHeader = p.sessionHeader;
      if (p.userAgent) o.userAgent = p.userAgent;
      if (p.extraBody) o.extraBody = p.extraBody;
      if (p.stripBillingHeader) o.stripBillingHeader = true;
      if (p.effortExplicit) o.effort = p.effort.slice();
      if (p.effortMap) o.effortMap = p.effortMap;
      return o;
    }) };
    if (cfg.webSearch) payload.webSearch = cfg.webSearch;
    return payload;
  }
  // Refreshes the routes the gateway reads, from the current configuration -
  // called at every change (the panel's writes, hand edits through the
  // watcher). On: the gateway is started when it is not running.
  // Off (or nothing configured): an empty list with every known alias
  // retired, so sessions opened while it was on stop routing their custom
  // models at once. The gateway is NOT stopped then (maintainer's ruling
  // 2026-12-11): those sessions' CLIs keep its address, and their Claude
  // requests keep working through it; new sessions get nothing of ours. It
  // stops only at quit.
  function syncRoutes() {
    var active = activeConfig();
    if (!active) detachAll();
    routesCache = routesFor(active);
    if (active && !gwStarting && !stopping && !gatewayAlive()) ensureGateway();
    if (active) watchForRoutes();
  }
  // Earlier versions kept the routes, keys included, in routes.json (and a
  // routes.json.cdb-tmp after a crashed write) for the Bun preload, written
  // as preload.js. Nothing reads them now: leftovers are deleted.
  function removeLeftovers() {
    var d = pathFor(SUBDIR);
    if (!d) return;
    [ROUTES_NAME, ROUTES_NAME + ".cdb-tmp", "preload.js", "preload.js.cdb-tmp"].forEach(function (name) {
      var p = _path.join(d, name);
      try {
        var st = _fs.lstatSync(p, { throwIfNoEntry: false });
        if (!st) return;
        _fs.unlinkSync(p);
        safeLog("removed " + p + " (left by an earlier version" + (/^routes/.test(name) ? "; it held provider keys" : "") +
          " and nothing reads it any more)");
      } catch (e) { safeLog("cannot remove " + p + ": " + errText(e)); }
    });
  }

  // ---- route decision: routed or direct (Remote Control) ---------------------
  // Claude Code refuses Remote Control in a process started with the
  // forwarder's variables, and a running process cannot change sides. So at
  // every spawn of a local Code session the side is decided once, first match
  // wins:
  //   0  custom models off, another gateway, not a local session: untouched
  //   1  the starting model (or fallback, or a model variable) is a custom
  //      model: routed - decided at E, it beats every Remote Control wish
  //   2  a switch to Remote Control is pending for the session: direct
  //   3  the session was started for Remote Control (phone, claude.ai): direct
  //   4  the user asked for Remote Control in this session: direct
  //   5  "Prefer Remote Control in new sessions" and the app's own "on by
  //      default" preference are on, and the user did not turn it off here:
  //      direct
  //   6  anything else, an unreadable request included: routed (as before)
  // Rules 2-5 are read at B (cliEnv), where the session is known; B hands the
  // verdict to E in the marker's value ("1" = no wish, "rc<n>" = rule n), and
  // E (spawnEnv) applies rule 1 with the query's starting model. The marker
  // is removed at E as always: nothing new reaches the CLI or its children.
  var WISH_TEXT = {
    2: "switching this session to Remote Control",
    3: "started for Remote Control",
    4: "asked for in this session",
    5: "Prefer Remote Control in new sessions, with the app's Remote Control default on"
  };
  // The start request of a Code session, handed over by sub-patch G at the
  // start of upstream's buildStartSdkOptions(request) and taken by cliEnv()
  // for the same session id (B runs inside it). A new session has no record
  // yet at that point: its start choice is in request.options, a phone or
  // claude.ai start in request.remoteControlSpawn. Bounded: a start that
  // never reaches B is dropped with the oldest.
  var startRequests = new Map();
  var START_REQUESTS_MAX = 32;
  function spawnStart(req) {
    if (DEBUG) safeLog("debug: spawnStart() called");
    try {
      if (!isObj(req) || typeof req.sessionId !== "string" || !req.sessionId) return;
      var cfg = activeConfig();
      if (!cfg) return;
      if (DEBUG) safeLog("debug: session start: " + req.sessionId.slice(0, 80) + " recorded for its env");
      startRequests.delete(req.sessionId);
      startRequests.set(req.sessionId, req);
      while (startRequests.size > START_REQUESTS_MAX) startRequests.delete(startRequests.keys().next().value);
    } catch (e) { safeLog("session start: " + errText(e) + " - the session is routed"); }
  }
  function takeStart(id) {
    if (typeof id !== "string" || !startRequests.has(id)) return null;
    var req = startRequests.get(id);
    startRequests.delete(id);
    return req;
  }
  // Rule 2: set by the switch to Remote Control (rc-switchover) before it
  // restarts a routed session, cleared by it once the switch is over.
  var switchovers = new Map();
  function setSwitchoverPending(id, on) {
    if (typeof id !== "string" || !id) return;
    if (on) switchovers.set(id, true); else switchovers.delete(id);
  }
  function switchoverPending(id) { return typeof id === "string" && switchovers.get(id) === true; }
  // Rule 2 is read by one spawn only: the restart it was set for.
  function takeSwitchover(id) {
    if (!switchoverPending(id)) return false;
    switchovers.delete(id);
    return true;
  }
  // The app's own "Remote Control on by default" preference, as saved in its
  // claude_desktop_config.json (preferences.ccRemoteControlDefaultEnabled):
  // true only when the user turned it on; null when unset or unreadable.
  var APP_CONFIG_NAME = "claude_desktop_config.json";
  function appRemoteControlDefault() {
    var c = readFileJson(pathFor(APP_CONFIG_NAME));
    var v = c && isObj(c.preferences) ? c.preferences.ccRemoteControlDefaultEnabled : null;
    return typeof v === "boolean" ? v : null;
  }
  // Bound to a remote client, as upstream's own test reads it: a detached
  // spawn record (detachedAt) is not.
  function remoteControlSpawnOf(v) { return v !== undefined && v !== null && v !== false && !(isObj(v) && v.detachedAt !== undefined); }
  // Rules 2-5 for a session id: { rule, text } or null (rule 6). Reads the
  // start request (G) and the session's record, never writes either.
  function routeWish(id, req, cfg) {
    if (takeSwitchover(id)) return { rule: 2, text: WISH_TEXT[2] };
    if (!isObj(req)) return null;
    try {
      // A prewarmed spare process has no session yet: it stays routed
      // (rule 6), whatever the switch says - it may be claimed by a session
      // on a custom model or one that chose Remote Control off.
      if (req.hiddenPrewarm === true || (isObj(req.spare) && req.spare.mode === "prewarm")) return null;
      var o = isObj(req.options) ? req.options : {};
      var rec = isObj(req.existingSession) ? req.existingSession : (isObj(req.heldFirstStart) ? req.heldFirstStart : null);
      if (remoteControlSpawnOf(req.remoteControlSpawn) || (rec && remoteControlSpawnOf(rec.remoteControlSpawn)) || o.remoteControlDescendant === true ||
          (rec && rec.remoteControlDescendant === true)) {
        return { rule: 3, text: WISH_TEXT[3] };
      }
      if (rec && rec.remoteControlOffsOnTheirWay) return null;
      // Turned off for this session: by the user, or chosen off at the start
      // (an answer still pending at the start is not a choice yet).
      var off = (rec && rec.remoteControlUserEnabled === false) || (o.remoteControlAtStart === false && !o.remoteControlAsk);
      if (off) return null;
      if (o.remoteControlAtStart === true || (rec && (rec.remoteControlUserEnabled === true || rec.remoteControlStartChoice === true ||
          rec.remoteControlUserRequested === true || rec.remoteControlEnabled === true))) {
        return { rule: 4, text: WISH_TEXT[4] };
      }
      // Upstream does not connect scheduled tasks by default either.
      if (cfg && cfg.preferRemoteControl === true && !o.scheduledTaskId && !(rec && rec.scheduledTaskId) && appRemoteControlDefault() === true) {
        return { rule: 5, text: WISH_TEXT[5] };
      }
      return null;
    } catch (e) {
      safeLog("route: " + errText(e) + " - the session is routed");
      return null;
    }
  }
  function wishOfMark(v) {
    var m = /^rc([2-5])$/.exec(typeof v === "string" ? v : "");
    return m ? { rule: Number(m[1]), text: WISH_TEXT[m[1]] } : null;
  }
  // The env copies left direct for Remote Control, with the rule that did it
  // (modelGuard's wording, the switch's check, the transcript note).
  var directForRemoteControl = new WeakMap();
  var REMOTE_CONTROL_REASON = "this session runs without custom models so that Remote Control can connect (Claude Code refuses Remote Control " +
    "while custom models are in a session)";

  // Sub-patch B: awaited at every Code session spawn with the base env
  // upstream builds the session env from, and the session's id. {} when the
  // feature is off (the session is exactly upstream's) or when another
  // gateway is in play; else, once a gateway start in flight has settled,
  // only the marker, whose value carries the route decision's rules 2-5.
  // Never a variable upstream reads.
  // `mainProcess` is the session process's own spawn (upstream passes !0 there;
  // a side chat or fork of the session builds its env with the same session
  // id and !1): only that one reads the start request and rule 2. A side chat
  // falls to rule 6.
  function cliEnv(base, sessionId, mainProcess) {
    var own = mainProcess === true;
    var req = own ? takeStart(sessionId) : null;
    // The session's own process starts again: a switch that waited for the
    // old one's turn to end will not see that end any more.
    if (own && typeof sessionId === "string" && rcDeferred.has(sessionId) && !rcDeferred.get(sessionId).fired) {
      dropDeferred(sessionId, "its Claude Code started again");
    }
    var cfg;
    try { cfg = activeConfig(); } catch (e) { return {}; }
    if (DEBUG) safeLog("debug: cliEnv() called, active=" + !!cfg);
    if (!cfg) return {};
    try {
      var why = foreignGateway(isObj(base) ? base : {}) || globalForeign();
      var wish = why || !own ? null : routeWish(sessionId, req, cfg);
      safeLog("session env: " + (why ? "not marked for the local forwarder - " + why
        : wish ? "marked: Remote Control is wanted for this session (rule " + wish.rule + ": " + wish.text + ")"
        : "marked for the local forwarder"));
      if (why) { noteForeign(why); return {}; }
      var env = {};
      env[MARK_VAR] = wish ? "rc" + wish.rule : "1";
      return whenRouting().then(function () { return env; }, function () { return env; });
    } catch (e) {
      safeLog("cliEnv: " + errText(e) + " - session left untouched");
      return {};
    }
  }

  // The variables a routed session gets: the gateway's env(), noProxy() in
  // NO_PROXY / no_proxy, the model slots. Built apart, assigned in one step.
  function routedAdditions(cfg, env) {
    var add = gw.env();
    if (!isObj(add) || typeof add.ANTHROPIC_BASE_URL !== "string" || !add.ANTHROPIC_BASE_URL) return null;
    var out = {};
    Object.keys(add).forEach(function (k) { out[k] = String(add[k]); });
    var np = typeof gw.noProxy === "function" ? gw.noProxy() : "";
    if (np) {
      ["NO_PROXY", "no_proxy"].forEach(function (k) {
        out[k] = typeof env[k] === "string" && env[k].trim() ? env[k] + "," + np : np;
      });
    }
    // The CLI's own model slots (checked with CLI 2.1.266): the model of
    // sub-agents that name none, and the small/fast model (WebFetch
    // synthesis, the mid-turn classifier). Only ever together with the
    // gateway's variables, so a custom id never goes to Anthropic.
    // Never an id customId() knows but that has no route (a retired alias).
    if (cfg.subagentModel && slotRouted(cfg.subagentModel, cfg)) out.CLAUDE_CODE_SUBAGENT_MODEL = cfg.subagentModel;
    if (cfg.smallFastModel && slotRouted(cfg.smallFastModel, cfg)) out.ANTHROPIC_SMALL_FAST_MODEL = cfg.smallFastModel;
    // The declared window of the bare-listed models (see CONTEXT_MODES); a
    // value the user set for the session (Code-tab environment) is kept.
    var tokens = sharedContextTokens(cfg);
    if (tokens) {
      var own = Object.keys(env).filter(function (k) { return k.toUpperCase() === "CLAUDE_CODE_MAX_CONTEXT_TOKENS"; })[0];
      if (own) safeLog("spawn: CLAUDE_CODE_MAX_CONTEXT_TOKENS=" + String(env[own]).slice(0, 12) + " is set for this session - kept (custom models declare " + tokens + ")");
      else out.CLAUDE_CODE_MAX_CONTEXT_TOKENS = String(tokens);
    }
    return out;
  }

  function slotRouted(id, cfg) {
    if (!customId(id)) return true;
    var n = normId(id), routed = false;
    cfg.providers.forEach(function (p) { p.models.forEach(function (m) { if (normId(m.alias) === n) routed = true; }); });
    return routed;
  }
  // The CLI applies the env of the settings it is given (the flag and
  // managed settings in the query's options) and of the project's
  // .claude/settings.json and settings.local.json itself: a gateway there
  // would take over the base URL next to ours.
  function optionsForeign(opts) {
    if (!isObj(opts)) return "";
    var why = "";
    [["managed settings", opts.managedSettings], ["the session's settings", opts.settings]].some(function (x) {
      var v = x[1];
      if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { v = null; } }
      var w = isObj(v) && isObj(v.env) ? foreignGateway(v.env) : "";
      if (w) why = w + " in " + x[0];
      return !!why;
    });
    if (why || typeof opts.cwd !== "string" || !opts.cwd) return why;
    ["settings.json", "settings.local.json"].some(function (f) {
      var w = settingsFileForeign(_path.join(opts.cwd, ".claude", f));
      if (w) why = w;
      return !!w;
    });
    return why;
  }
  // Sub-patch E: the Agent SDK's query() hands every session's env copy
  // through here right before the CLI is spawned - Code, Cowork, Dispatch,
  // side chats, spares alike - with the query's options. Feature off and no
  // marker: returned as is, silently. A marked copy (a local Code session,
  // see cliEnv) loses the marker and - while the feature is on, the gateway
  // listens and no other gateway is in play - gets the gateway's variables
  // and the model slots. Any query that is NOT routed is refused when its
  // model, fallback model or a model variable is one of our aliases.
  // Returns the same object, or throws that refusal.
  function spawnEnv(env, opts) {
    if (!isObj(env)) return env;
    var marked = Object.prototype.hasOwnProperty.call(env, MARK_VAR);
    var cfg = null, full = null;
    try { full = readConfig(); cfg = full.enabled && full.configured ? full : null; } catch (e) { cfg = null; }
    if (!marked && !cfg) {
      // Switched off. Never configured (no provider, no alias history): the
      // fast path, the very same object, no log line. Configured: a query on
      // one of our ids is still refused - it would go to Anthropic.
      if (!switchedOffButKnown(full)) return env;
      var offHit = customModelInSafe(opts, env);
      if (offHit) { safeLog("spawn: refused, the session asked for " + offHit + " while custom models are off"); throw offRefusal(offHit); }
      return env;
    }
    var wish = marked ? wishOfMark(env[MARK_VAR]) : null;
    if (marked) delete env[MARK_VAR];
    var why = "", add = null, refuse = null, outcome, direct = false, rule1 = "";
    try {
      if (!marked) {
        why = foreignGateway(env) || settingsForeign(env.CLAUDE_CONFIG_DIR) || "custom models run only in local Code sessions on this computer";
      }
      else if (!cfg) why = OFF_REASON;
      else why = foreignGateway(env) || settingsForeign(env.CLAUDE_CONFIG_DIR) || optionsForeign(opts) || globalForeign();
      if (why && marked && cfg) noteForeign(why);
      // Route decision (see routeWish): rule 1, a custom starting model,
      // beats B's Remote Control wish; a model that cannot be read counts as
      // a custom one, so a custom id never starts on a direct process.
      if (!why && wish) {
        try { rule1 = customModelIn(opts, env); } catch (e1) { rule1 = "a model that cannot be read (" + errText(e1) + ")"; }
        if (!rule1) {
          direct = true;
          why = "Remote Control is wanted for this session (rule " + wish.rule + ": " + wish.text + ")";
        }
      }
      if (!why && !gatewayAlive()) why = routingState(cfg).reason || "the local forwarder is not running";
      if (!why) {
        add = routedAdditions(cfg, env);
        if (!add) why = "the local forwarder named no address";
      }
      if (add) {
        var net = {};
        NET_VARS.forEach(function (k) { if (typeof env[k] === "string") net[k] = env[k]; });
        Object.assign(env, add);
        routedEnvs.add(env);
        netEnv = net;
        outcome = "routed through the local forwarder" + (rule1 ? " - the session starts on " + rule1 +
          ", a custom model (rule 1); Remote Control is not available in it" : "");
      }
    } catch (e) {
      add = null;
      direct = false;
      why = "the routing state could not be read (" + errText(e) + ")";
    }
    if (direct) directForRemoteControl.set(env, wish ? wish.rule : 0);
    if (!add) {
      var hit = customModelInSafe(opts, env);
      if (hit) refuse = why === OFF_REASON ? offRefusal(hit) : refusal(hit, why);
      outcome = "not routed - " + why + (hit ? "; refused, the session asked for " + hit : "");
    }
    // One line per marked spawn, and per refusal; the first other one (only
    // while the feature is on, or with debug) proves the hook runs.
    if (marked || refuse || DEBUG || !spawnHookSeen) safeLog("spawn: " + (marked ? "" : "(not a local Code session) ") + outcome);
    spawnHookSeen = true;
    if (refuse) throw refuse;
    return env;
  }
  var spawnHookSeen = false;

  // Sub-patch F, at the start of the SDK's Query.setModel(model): a switch to
  // one of our aliases (the picker, a spare claimed by a session on a custom
  // model, a resumed session) on a CLI that was not spawned through the
  // gateway is refused - it would send that id to Anthropic.
  function modelGuard(model, transport) {
    var hit = customId(model);
    if (!hit) return;
    var env = transport && transport.options && transport.options.env;
    if (isObj(env) && routedEnvs.has(env)) return;
    var why;
    try {
      var cfg = activeConfig();
      why = !cfg ? OFF_REASON
        : isObj(env) && directForRemoteControl.has(env) ? REMOTE_CONTROL_REASON
        : "this session's Claude Code was not started through the local forwarder (it started before custom models could be routed, " +
          "runs on another host, or uses another gateway)";
    } catch (e) { why = "the routing state could not be read"; }
    safeLog("model switch refused: " + hit + " - " + why);
    throw why === OFF_REASON ? offRefusal(hit) : refusal(hit, why);
  }

  // ---- switch to Remote Control (rc-switchover) ------------------------------
  // Turning Remote Control on in a session whose Claude Code process is
  // routed fails inside Claude Code (it refuses Remote Control there), and a
  // running process cannot change sides. So, in upstream's own transition
  // (sub-patch I: after the user's yes, before the request is sent), a routed
  // session on a Claude model is restarted through upstream's restart (stop
  // with its shells, start again with the conversation resumed) with rule 2
  // set, so the new process is direct, and the transition then goes on. A
  // session on a custom model gets a notice instead; a session busy with a
  // turn is switched when that turn has ended (sub-patch J).
  //
  // Which passes are switched (maintainer, 2026-12-14): a user's toggle, an
  // attach from a remote client, and a pass for a session whose record holds
  // a wish of its own; a pass that only comes from the app's "on by default"
  // preference only while "Prefer Remote Control in new sessions" is on.
  // Adopt passes and anything not recognised: nothing of ours.
  var RC_NOTICE = {
    on: "Remote Control is on. This session was restarted without custom models: custom models and custom sub-agents are " +
      "not available in it while Remote Control is on. Background shell commands of this session were stopped.",
    later: "Remote Control turns on when this turn has ended. The session then restarts without custom models.",
    custom: function (name) {
      return "Remote Control is not available while this session uses a custom model (" + name + "). Switch the session to a " +
        "Claude model, then turn Remote Control on again.";
    },
    failed: function (why) {
      return "Remote Control could not be turned on: this session could not be restarted without custom models (" + why + "). " +
        "Start a new session and turn Remote Control on there.";
    }
  };
  // The Code session manager and upstream's restart function, handed over
  // once by sub-patch H (the manager's constructor). The restart is called as
  // upstream calls it: restart(manager, manager.sessions, session, reason).
  var sessionHostRef = null;
  function sessionHost(mgr, restart) {
    try {
      if (!mgr || typeof restart !== "function" || typeof mgr.stopSession !== "function" || typeof mgr.warmSession !== "function" ||
          typeof mgr.toggleRemoteControl !== "function" || typeof mgr.canRestartForModelNow !== "function" ||
          !mgr.sessions || typeof mgr.sessions.get !== "function") {
        safeLog("rc: the Code session manager does not have the shape the switch to Remote Control uses - re-audit sub-patch H");
        return;
      }
      sessionHostRef = { mgr: mgr, restart: restart };
    } catch (e) { safeLog("rc: sessionHost: " + errText(e)); }
  }
  // routed | direct | other (not routed for another reason) | none (no
  // process) | unknown (the process's spawn env cannot be read).
  var warnedSide = false;
  function processSide(q) {
    if (!q) return "none";
    var env;
    try { env = q.transport && q.transport.options && q.transport.options.env; } catch (e) { env = null; }
    if (!isObj(env)) {
      if (!warnedSide) { warnedSide = true; safeLog("rc: a session's process does not expose its spawn env (transport.options.env) - the switch to Remote Control is left out; re-audit sub-patch I"); }
      return "unknown";
    }
    if (routedEnvs.has(env)) return "routed";
    if (directForRemoteControl.has(env)) return "direct";
    return "other";
  }
  function recordWish(s) {
    return s.remoteControlUserRequested === true || s.remoteControlStartChoice === true || s.remoteControlUserEnabled === true;
  }
  // The kind of a pass, from its options (upstream's handleRemoteControlCommand
  // options) and the session's record. See the mapping above.
  function passKind(opts, s) {
    var o = isObj(opts) ? opts : {};
    if (o.adopt) return "adopt";
    if (o.attach) return "attach";
    if (o.restore) return recordWish(s) ? "wish" : "unknown";
    if (o.auto) return recordWish(s) ? "wish" : "default";
    return "user";
  }
  function customModelName(id) {
    var n = normId(id), name = "";
    try {
      readConfig().allProviders.forEach(function (p) { p.models.forEach(function (m) { if (!name && normId(m.alias) === n) name = m.name; }); });
    } catch (e) {}
    return name || String(id);
  }
  function emitNotice(lifecycle, s, text) {
    try {
      var deps = lifecycle && lifecycle.deps;
      if (deps && typeof deps.emitSyntheticAssistantMessage === "function") {
        deps.emitSyntheticAssistantMessage(s, text, s.isRunning ? { skipResult: true } : undefined);
        return;
      }
      safeLog("rc: no notice channel - re-audit sub-patch I");
    } catch (e) { safeLog("rc: notice: " + errText(e)); }
  }
  // The "turns on when this turn has ended" line goes where upstream puts its
  // own Remote Control lines during a turn (emitTranscriptCaption, which its
  // lapse notice uses at a turn's end); the assistant-message channel is the
  // fallback.
  function emitCaption(lifecycle, s, text) {
    var deps = lifecycle && lifecycle.deps;
    if (deps && typeof deps.emitTranscriptCaption === "function") {
      try { deps.emitTranscriptCaption(s, text); return; } catch (e) { safeLog("rc: caption: " + errText(e)); }
    }
    emitNotice(lifecycle, s, text);
  }
  var rcDeferred = new Map();   // session id -> a switch waiting for its turn's end
  var rcSwitching = new Set();  // session ids with a switchover restart in flight
  var rcFailed = new Map();     // session id -> the process a switchover failed on
  var rcNoted = new Set();      // session ids told this run why they run without custom models
  var rcUndo = new Map();       // session id -> remoteControlUserEnabled before a deferred user toggle wrote it
  var rcReplaying = new Set();  // session ids whose deferred pass is being replayed by us now
  // How long the restart may take before the switch gives up: upstream's own
  // bound for a Remote Control request to Claude Code (60 s). A stop plus a
  // start with the conversation resumed is normally well inside it.
  // CDB_CUSTOM_MODELS_RC_RESTART_MS overrides it (tests).
  var RC_RESTART_MS = 60000;
  function restartLimitMs() {
    var v = Number(process.env.CDB_CUSTOM_MODELS_RC_RESTART_MS);
    return v > 0 && v < 600000 ? v : RC_RESTART_MS;
  }
  var RC_NOTE_DIRECT = "This session runs without custom models so that Remote Control can connect. Custom models and custom " +
    "sub-agents are not available in it while Remote Control is on for this session.";
  function sid(s) { return isObj(s) && typeof s.sessionId === "string" ? s.sessionId : ""; }
  // The user turned Remote Control off in this session (what upstream's own
  // off path records, also when it ends before sub-patch I).
  function userTurnedOff(s) { return s.remoteControlUserToggled === true && s.remoteControlUserEnabled === false; }
  // Upstream's own session-update announcement, after the flag changed.
  function announce(d) {
    try {
      var deps = d.lifecycle && d.lifecycle.deps;
      if (deps && deps.sessionAnnouncer && typeof deps.sessionAnnouncer.emitSessionUpdated === "function") { deps.sessionAnnouncer.emitSessionUpdated(d.session); return; }
      var host = sessionHostRef;
      if (host && typeof host.mgr.emitSessionUpdated === "function") { host.mgr.emitSessionUpdated(d.session); return; }
      safeLog("rc: no way to announce the session's state - re-audit sub-patch I");
    } catch (e) { safeLog("rc: announce: " + errText(e)); }
  }
  // Takes back the "connecting" state a waiting switch set (only ours).
  function releaseFlag(d) {
    if (!d || !d.connecting) return;
    d.connecting = false;
    if (d.session.remoteControlConnecting === true) {
      d.session.remoteControlConnecting = undefined;
      announce(d);
    }
  }
  // The one way a waiting switch ends without firing.
  function dropDeferred(id, why) {
    var d = rcDeferred.get(id);
    if (!d) return false;
    rcDeferred.delete(id);
    releaseFlag(d);
    if (why) safeLog("rc: " + id.slice(0, 80) + ": deferred switch cancelled - " + why);
    return true;
  }
  // Sub-patch L: called first in upstream's handleRemoteControlCommand(), the
  // entry of every Remote Control pass. An off pass for a session whose
  // switch waits cancels it here, synchronously, before upstream's gate runs
  // (that off ends on upstream's early path, which sub-patch I never sees).
  // Nothing else, and nothing at all when no switch waits.
  var rcCommand = guarded("rcCommand", function (s, opts) {
    if (!rcDeferred.size) return;
    var id = sid(s);
    if (!id || !rcDeferred.has(id)) return;
    try {
      var off = isObj(opts) && opts.desired === false;
      if (!rcReplaying.has(id)) safeLog("rc: Remote Control " + (off ? "off" : "pass") + " for " + id.slice(0, 80) + " while its switch waits");
      if (off) dropDeferred(id, "turned off while it waited");
    } catch (e) { safeLog("rc: rcCommand: " + errText(e)); }
  });
  // Waiting switches of sessions that are gone or archived are dropped.
  function sweepDeferred(mgr) {
    if (!rcDeferred.size) return;
    rcDeferred.forEach(function (d, id) {
      var gone = false;
      var ended = false;
      try {
        gone = !!(mgr && mgr.sessions && typeof mgr.sessions.get === "function") && (mgr.sessions.get(id) !== d.session || d.session.isArchived === true);
        ended = !gone && !d.fired && d.session.query !== d.query;
      } catch (e) { gone = false; ended = false; }
      if (gone) dropDeferred(id, "the session was closed");
      else if (ended) dropDeferred(id, "its Claude Code ended or was replaced");
    });
  }
  // Sub-patch I: called by upstream's applyRemoteControlTransition right
  // before its whyUnavailable() check (after the user's yes, before the
  // request). Returns undefined (upstream goes on, synchronously), { text }
  // (upstream shows it and ends the pass as unavailable), { result } (the
  // pass ends with it) or a promise of one of these (only when a restart
  // runs). Never throws: anything unexpected is "nothing of ours".
  function rcGate(lifecycle, s, opts, desired) {
    var r;
    try { r = rcGateInner(lifecycle, s, opts, desired); }
    catch (e) { safeLog("rc: rcGate: " + errText(e) + " - left to upstream"); return undefined; }
    if (r && typeof r.then === "function") {
      return r.then(null, function (e) { safeLog("rc: rcGate: " + errText(e) + " - left to upstream"); return undefined; });
    }
    return r;
  }
  function rcGateInner(lifecycle, s, opts, desired) {
    var cfg;
    try { cfg = activeConfig(); } catch (e) { return undefined; }
    if (DEBUG) safeLog("debug: rcGate() called, active=" + !!cfg);
    if (!cfg) return undefined;
    var id = sid(s);
    if (!id) return undefined;
    var kind = passKind(opts, s);
    safeLog("rc: Remote Control " + (desired ? "on" : "off") + " for " + id.slice(0, 80) + " (" + kind + " pass)");
    var host = sessionHostRef;
    if (host) sweepDeferred(host.mgr);
    if (!desired) {
      dropDeferred(id, "turned off before its turn ended");
      return undefined;
    }
    if (rcSwitching.has(id)) { safeLog("rc: " + id.slice(0, 80) + ": a restart for Remote Control is in flight - this pass is left to upstream"); return undefined; }
    if (kind === "adopt" || kind === "unknown") return undefined;
    if (kind === "default" && cfg.preferRemoteControl !== true) return undefined;
    var side = processSide(s.query);
    if (side !== "routed") return undefined;
    // At most one restart per toggle: after a failed switch, only a new
    // toggle by the user tries again.
    if (rcFailed.get(id) === s.query && kind !== "user") return undefined;
    var model = customId(s.model);
    if (model) {
      dropDeferred(id, "");
      safeLog("rc: " + id.slice(0, 80) + ": on the custom model " + model + " - Remote Control stays off");
      // Upstream shows a returned text only for a non-silent pass, and the
      // app's own toggle is silent: the notice is shown here, for the passes
      // a person started, and the pass ends as upstream's own refusal does.
      var text = RC_NOTICE.custom(customModelName(model));
      if (kind === "user" || kind === "attach" || (isObj(opts) && opts.sayWhyNot === true)) emitNotice(lifecycle, s, text);
      return { result: { ok: false, error: text, reason: "unavailable" } };
    }
    if (!host) {
      safeLog("rc: " + id.slice(0, 80) + ": the Code session manager was never handed over - re-audit sub-patch H");
      emitNotice(lifecycle, s, RC_NOTICE.failed("the app's restart is not available"));
      return { result: { ok: false, error: RC_NOTICE.failed("the app's restart is not available"), reason: "unavailable" } };
    }
    var canRestart = false;
    try { canRestart = host.mgr.sessions.get(id) === s && host.mgr.canRestartForModelNow(s) === true; } catch (e) { canRestart = false; }
    if (!canRestart) {
      var had = rcDeferred.has(id);
      // What upstream records for a user's toggle right after this check
      // (in memory; upstream saves it with the session later). A toggle off
      // before the turn ends sets it back (upstream's own off path, which
      // ends before this hook), and that cancels the switch - for every
      // kind, see turnEnded().
      var userEnabledBefore = s.remoteControlUserEnabled;
      if (kind === "user") s.remoteControlUserEnabled = true;
      // The same pass runs again at the turn's end: a user's toggle through
      // upstream's own toggle, an automatic pass through upstream's own
      // auto-enable, any other kind with its own options.
      var old = rcDeferred.get(id);
      var d = { session: s, query: s.query, kind: kind, lifecycle: lifecycle,
        opts: Object.assign({}, isObj(opts) ? opts : {}), offBefore: userTurnedOff(s),
        connecting: !!(old && old.connecting && s.remoteControlConnecting === true),
        wroteUserEnabled: kind === "user" || !!(old && old.wroteUserEnabled),
        userEnabledBefore: old && old.wroteUserEnabled ? old.userEnabledBefore : userEnabledBefore };
      rcDeferred.set(id, d);
      // A switch a person (or a remote client, or the session's own wish)
      // asked for shows upstream's own "connecting" state while it waits, so
      // the toggle reads connecting and a click on it is an off (sub-patch L
      // cancels then). Cleared on every way out (dropDeferred, releaseFlag).
      if (kind !== "default" && !d.connecting && s.remoteControlConnecting !== true) {
        s.remoteControlConnecting = true;
        d.connecting = true;
        announce(d);
      }
      safeLog("rc: " + id.slice(0, 80) + ": busy - switched to Remote Control when its turn has ended" + (had ? " (asked again: a fresh attempt)" : ""));
      // A user's toggle while one waits is a fresh attempt and says so again.
      if (kind === "user" || (!had && kind === "attach")) emitCaption(lifecycle, s, RC_NOTICE.later);
      return { result: { ok: true } };
    }
    return switchOver(lifecycle, s, id, host, kind);
  }
  function switchOver(lifecycle, s, id, host, kind) {
    var undo = rcUndo.get(id);
    rcUndo.delete(id);
    dropDeferred(id, "");
    rcSwitching.add(id);
    setSwitchoverPending(id, true);
    var before = s.query;
    var attempt = { timedOut: false };
    safeLog("rc: " + id.slice(0, 80) + ": restarting its Claude Code without custom models (upstream's restart, as for a model change)");
    var done = function () { setSwitchoverPending(id, false); rcSwitching.delete(id); };
    var fail = function (why, detail) {
      // A deferred user toggle wrote remoteControlUserEnabled=true; when the
      // switch fails it is taken back (unless something changed it since),
      // so the next start does not go direct by rule 4 with Remote Control off.
      if (undo && s.remoteControlUserEnabled === true) s.remoteControlUserEnabled = undo.before;
      safeLog("rc: " + id.slice(0, 80) + ": " + why + (detail ? " (" + detail + ")" : "") + " - Remote Control stays off");
      rcFailed.set(id, s.query);
      var text = RC_NOTICE.failed(why);
      emitNotice(lifecycle, s, text);
      return { result: { ok: false, error: text, reason: "unavailable" } };
    };
    var limit = restartLimitMs();
    var timer = null;
    var restarted = Promise.resolve().then(function () {
      // As upstream's own restart request does first: a restart asked for by
      // the user is not held back by the crash-loop guard.
      if (kind === "user" && typeof host.mgr.rearmCrashLoopGuard === "function") host.mgr.rearmCrashLoopGuard(id);
      return host.restart(host.mgr, host.mgr.sessions, s, "model_restart");
    });
    var bounded = new Promise(function (resolve) {
      timer = setTimeout(function () { attempt.timedOut = true; resolve("timeout"); }, limit);
      if (timer && typeof timer.unref === "function") timer.unref();
      restarted.then(function () { resolve("done"); }, function (e) { resolve({ error: e }); });
    });
    restarted.then(function () {
      if (attempt.timedOut) safeLog("rc: " + id.slice(0, 80) + ": the restart finished after the time limit - not used for Remote Control");
    }, function () {});
    return bounded.then(function (how) {
      if (timer) clearTimeout(timer);
      done();
      if (how === "timeout") return fail("the restart did not finish within " + Math.round(limit / 1000) + " s");
      if (how && how.error) return fail("the restart failed", errText(how.error));
      if (host.mgr.sessions.get(id) !== s || s.isArchived) return fail("the session was closed during the restart");
      if (!s.query || s.query === before) return fail("Claude Code did not start again");
      var side = processSide(s.query);
      if (side === "other") {
        // Custom models were switched off, or another gateway appeared,
        // during the restart: the new process is plain and can take Remote
        // Control - upstream goes on, nothing to say.
        rcFailed.delete(id);
        safeLog("rc: " + id.slice(0, 80) + ": restarted without the local forwarder (custom models off or another gateway) - left to upstream");
        return undefined;
      }
      if (side !== "direct") return fail(side === "routed" ? "the restarted process still uses custom models" : "the restarted process could not be checked");
      rcFailed.delete(id);
      rcNoted.add(id);
      safeLog("rc: " + id.slice(0, 80) + ": restarted without custom models - Remote Control is turned on now");
      // The notice once upstream's transition (the request) has succeeded.
      var t = s.remoteControlTransition;
      if (t && typeof t.then === "function") {
        t.then(function (r) {
          if (r && r.ok) emitNotice(lifecycle, s, RC_NOTICE.on);
          else safeLog("rc: " + id.slice(0, 80) + ": the restarted session did not connect (" + (r && r.reason ? r.reason : "no reason given") + ")");
        }, function () {});
      }
      return undefined;
    });
  }
  // A session that started direct for Remote Control without the user having
  // just toggled it here (rule 3: started from the phone or claude.ai; rule
  // 4: its record carries the wish) says so once per app run, at its first
  // turn's end. Not for rule 5 (the switch's caption says it), not for rule 2
  // (the switch has its own notice).
  function noteDirectSession(s, mgr, id) {
    if (rcNoted.has(id)) return;
    var env = null;
    try { env = s.query && s.query.transport && s.query.transport.options && s.query.transport.options.env; } catch (e) { env = null; }
    var rule = isObj(env) ? directForRemoteControl.get(env) : undefined;
    if (rule !== 3 && rule !== 4) return;
    rcNoted.add(id);
    var c = mgr && mgr.sessionClearing;
    if (!c || typeof c.emitSyntheticAssistantMessage !== "function") { safeLog("rc: no notice channel on the session manager - re-audit sub-patch H"); return; }
    safeLog("rc: " + id.slice(0, 80) + ": runs without custom models for Remote Control (rule " + rule + ") - noted in its transcript");
    try { c.emitSyntheticAssistantMessage(s, RC_NOTE_DIRECT, s.isRunning ? { skipResult: true } : undefined); }
    catch (e) { safeLog("rc: note: " + errText(e)); }
  }
  // A waiting switch runs once the session's agent run has ended. Two events
  // end it, in either order (measured): the session marked idle (sub-patch J,
  // the manager's markIdleAndNotify) and the CLI's result for the turn
  // (sub-patch K, in the stream's result path: every top-level result of the
  // session's own query, whatever its subtype, after the turn's cycle was
  // closed). Each one checks the waiting switch; the first that finds the
  // session restartable runs it, through upstream's own toggle or
  // auto-enable (no second question, no "/remote-control" line), unless
  // anything changed meanwhile. A stopped or failed turn ends it too. A turn
  // whose process ends without a result drops it at the session's next own
  // spawn or at the next sweep.
  // Each hook is an operand of upstream's own statement: anything thrown
  // inside is logged and dropped, upstream's statement goes on.
  function guarded(name, fn) {
    return function () {
      try { return fn.apply(null, arguments); }
      catch (e) { safeLog("rc: " + name + ": " + errText(e) + " - left to upstream"); return undefined; }
    };
  }
  // Sub-patch J: called first in the session manager's markIdleAndNotify().
  var turnEnded = guarded("turnEnded", function (s, mgr) {
    var id = sid(s);
    if (!id) return;
    var cfg = null;
    try { cfg = activeConfig(); } catch (e) { cfg = null; }
    if (cfg && !rcNoted.has(id)) {
      Promise.resolve().then(function () { noteDirectSession(s, mgr, id); }).catch(function (e) { safeLog("rc: note: " + errText(e)); });
    }
    checkDeferred(s, mgr, "its turn ended");
  });
  // Sub-patch K: called in the stream's result path for every top-level
  // result of the session's own query (any subtype), right before upstream's
  // own after-turn Remote Control step.
  var turnResult = guarded("turnResult", function (s) {
    var id = sid(s);
    if (!id || !rcDeferred.has(id)) return;
    var host = sessionHostRef;
    if (!host) { safeLog("rc: " + id.slice(0, 80) + ": the turn's result came but the Code session manager was never handed over - re-audit sub-patch H"); return; }
    checkDeferred(s, host.mgr, "its turn's result arrived");
  });
  function checkDeferred(s, mgr, when) {
    var id = sid(s);
    if (!rcDeferred.has(id)) { sweepDeferred(mgr); return; }
    safeLog("rc: " + id.slice(0, 80) + ": " + when + " - the deferred switch to Remote Control is checked");
    Promise.resolve().then(function () {
      sweepDeferred(mgr);
      var d = rcDeferred.get(id);
      if (!d || d.fired) return;
      var why = "";
      var on = null;
      try { on = activeConfig(); } catch (e) { on = null; }
      if (!on) why = "custom models were switched off";
      else if (!mgr || !mgr.sessions || mgr.sessions.get(id) !== s) why = "the session is gone";
      else if (s.isArchived) why = "the session was archived";
      else if (userTurnedOff(s) && !d.offBefore) why = "Remote Control was turned off";
      else if (customId(s.model)) why = "the session now uses a custom model";
      else if (s.query !== d.query) why = "its Claude Code was restarted meanwhile";
      else if (processSide(s.query) !== "routed") why = "its Claude Code is no longer routed";
      else if (s.remoteControlEnabled || s.bridgeSessionUrl) why = "Remote Control is already on";
      if (why) { dropDeferred(id, why); return; }
      var ready = false;
      try { ready = mgr.canRestartForModelNow(s) === true; } catch (e) { ready = false; }
      if (!ready) { safeLog("rc: " + id.slice(0, 80) + ": still busy - waits for the turn's result or idle"); return; }
      // One try per deferral: a pass that ends without reaching the switch
      // (refused upstream) does not come back at the next turn's end; one
      // that is deferred again holds a new entry, which is kept.
      // Fired: a later end event (J or K) leaves it alone.
      d.fired = true;
      // Upstream's own transition sets "connecting" itself from here on.
      releaseFlag(d);
      if (d.wroteUserEnabled) rcUndo.set(id, { before: d.userEnabledBefore });
      var L = d.lifecycle;
      var again;
      rcReplaying.add(id);
      try {
        if (d.kind === "user" || !L) again = mgr.toggleRemoteControl(id, true, { inThisApp: true });
        else if (d.opts.auto && typeof L.maybeAutoEnableRemoteControl === "function") again = L.maybeAutoEnableRemoteControl(s, s.worktreePath || s.cwd, "cold_resume");
        else if (typeof L.handleRemoteControlCommand === "function") again = L.handleRemoteControlCommand(s, d.opts);
        else again = mgr.toggleRemoteControl(id, true, { inThisApp: true });
      } catch (e) { rcReplaying.delete(id); throw e; }
      return Promise.resolve(again).then(function (r) {
        var ok2 = r === "connected" || (r && r.ok);
        safeLog("rc: " + id.slice(0, 80) + ": deferred switch " + (ok2 ? "done" : "ended without Remote Control (" + (r && r.reason ? r.reason : typeof r === "string" ? r : "no reason") + ")"));
      }, function (e) {
        safeLog("rc: " + id.slice(0, 80) + ": deferred switch threw (" + errText(e) + ")");
      }).then(function () { rcReplaying.delete(id); rcUndo.delete(id); if (rcDeferred.get(id) === d) rcDeferred.delete(id); });
    }).catch(function (e) { safeLog("rc: turnEnded: " + errText(e)); });
  }

  // Sub-patch D, at the start of configureSSHSpawn(options, ...): an SSH (or
  // WSL) session runs its CLI on another host, which cannot reach the
  // gateway's socket. Its env is the one cliEnv() marked; without the marker
  // spawnEnv() does not route its spawn copy (and refuses it if it is on a
  // custom model), and sub-patch C hands it no sub-agent type. Upstream's
  // remote spawner (which refuses a loopback inference address) runs after
  // this, on that unmarked env.
  function remoteSpawn(opts) {
    try {
      var env = opts && opts.env;
      var had = isObj(env) && Object.prototype.hasOwnProperty.call(env, MARK_VAR);
      // A line only for a session we marked, or a user who configured the
      // feature - not for every SSH session of everyone else.
      var configured = false;
      if (!had) { try { configured = readConfig().allProviders.length > 0; } catch (e) {} }
      if (had || configured) {
        safeLog("remote session: " + (had ? "custom models left out (its CLI runs on another host, which cannot reach the local forwarder)"
          : "nothing of ours in its environment"));
      }
      if (!isObj(env)) return;
      delete env[MARK_VAR];
      // Our gateway variables only ever enter the spawn copy (sub-patch E);
      // should one of them be here all the same, it goes too.
      if (gw) {
        var add = gw.env() || {};
        Object.keys(add).forEach(function (k) { if (env[k] === add[k]) delete env[k]; });
      }
    } catch (e) {
      safeLog("remoteSpawn: " + errText(e));
    }
  }

  // Sub-patch C passes the SDK query's transport: its options.env is the env
  // copy the CLI was spawned with - for a routed session, the very object
  // spawnEnv() pointed at the gateway. Cowork, Dispatch, SSH and every
  // unrouted session never got there: none of them can reach a custom model,
  // so none gets the sub-agent types or the line that names them.
  var warnedTransport = false;
  function sessionRouted(transport) {
    try {
      var env = transport && transport.options && transport.options.env;
      if (isObj(env)) return routedEnvs.has(env);
      if (!warnedTransport && activeConfig()) {
        warnedTransport = true;
        safeLog("the SDK query's transport has no options.env - upstream moved it; sub-agent types and the system-prompt line " +
          "are not handed to sessions (re-audit sub-patch C)");
      }
    } catch (e) {}
    return false;
  }

  // ---- sub-agent types and the system-prompt line ---------------------------
  // The app hands the CLI, in the `initialize` request that opens every
  // session, the same two fields the Agent SDK exposes: `agents` (programmatic
  // sub-agent definitions - what a ~/.claude/agents/<name>.md file declares,
  // without the file) and `appendSystemPrompt`. Sub-patch C of the Nim patch
  // routes both through here. A definition's `model` takes any id the CLI
  // accepts on --model, so one type per custom model gives
  // `Agent(subagent_type: <name>)` and a workflow's `agentType` on that model;
  // the Agent tool's own `model` parameter stays an enum of Anthropic tiers -
  // it cannot name ours, which is why the line below says so. Both are read
  // when the session starts: a model added later reaches the next session.
  function agentDescription(p, m) {
    return "Sub-agent running on " + m.name + " via " + p.id + ", a custom model outside Anthropic's. Use it when " +
      "a task should run on that model: give it a self-contained brief and the output format you expect.";
  }
  function agentPrompt(p, m) {
    return "You are a sub-agent running on " + m.name + ", a custom model served by " + p.id + ". Work only from " +
      "what your prompt provides; when something is missing, say so instead of guessing. Your final message is " +
      "returned to the orchestrator as data: follow the requested output format exactly, with nothing outside it.";
  }
  function agentDefs(cfg) {
    var out = {};
    cfg.providers.forEach(function (p) {
      p.models.forEach(function (m) {
        if (!m.agent || !m.agentName) return;
        out[m.agentName] = {
          description: m.agentDescription || agentDescription(p, m),
          prompt: m.agentPrompt || agentPrompt(p, m),
          model: agentModelId(m)
        };
      });
    });
    return out;
  }
  // `theirs` is whatever the app put in initConfig.agents (nothing, as of
  // 2026-09-14). The app's own definitions win a name clash; a shape we do
  // not expect is left alone.
  function agents(theirs, transport) {
    try {
      if (!sessionRouted(transport)) return theirs;
      var cfg = activeConfig();
      if (!cfg) return theirs;
      var ours = agentDefs(cfg);
      if (!Object.keys(ours).length) return theirs;
      if (theirs === undefined || theirs === null) return ours;
      if (!isObj(theirs)) return theirs;
      return Object.assign({}, ours, theirs);
    } catch (e) {
      safeLog("agents: " + (e && e.message ? e.message : String(e)) + " - session left untouched");
      return theirs;
    }
  }
  function announceText(cfg) {
    var entries = [], types = [];
    cfg.providers.forEach(function (p) {
      p.models.forEach(function (m) {
        entries.push(listedIds(m).join(" and ") + " (" + m.name + ", " + p.id +
          (m.agent && m.agentName ? "; sub-agent type " + m.agentName : "") + ")");
        if (m.agent && m.agentName) types.push(m.agentName);
      });
    });
    var text = "Custom models available in this app (claude-desktop-extra), served by the user's own providers: " +
      entries.join("; ") + ". To run work on one of them" +
      (types.length ? ", launch its sub-agent type with the Agent tool (subagent_type), or in a workflow script " +
        "use agent(prompt, {agentType: \"<type>\"}) or agent(prompt, {model: \"<id>\"})"
        : ", in a workflow script use agent(prompt, {model: \"<id>\"})") +
      ". These ids are not valid values for the Agent tool's `model` parameter, which only accepts Anthropic tiers.";
    if (cfg.subagentModel) text += " Sub-agents launched without a model of their own run on " + cfg.subagentModel + ".";
    return text;
  }
  function appendSystemPrompt(theirs, transport) {
    try {
      if (!sessionRouted(transport)) return theirs;
      var cfg = activeConfig();
      if (!cfg || !cfg.announce) return theirs;
      var text = announceText(cfg);
      if (typeof theirs === "string") return theirs.trim() ? theirs + "\n\n" + text : text;
      if (Array.isArray(theirs)) return theirs.concat([text]);
      return text;
    } catch (e) {
      safeLog("appendSystemPrompt: " + (e && e.message ? e.message : String(e)) + " - session left untouched");
      return theirs;
    }
  }

  // ---- IPC (Settings -> Extra) ----------------------------------------------
  // The IPC sender validator is shared: js/sender_guard.js (issue #318). Looked up
  // at call time; a missing guard fails closed.
  // The key rule the save and the gateway apply: at least 8 characters, or
  // none at all for a provider stated to need none.
  // For a noKey provider a key under 8 characters is no key (not sent, not a
  // problem); the gateway applies the same rule.
  function keyOk(p) { return p.apiKey.length >= 8 || p.noKey === true; }
  function effectiveKey(p) { return p.noKey === true && p.apiKey.length < 8 ? "" : p.apiKey; }
  // A base URL on this machine: localhost (also "localhost."), 127.0.0.0/8,
  // [::1]. Anything else - 0.0.0.0, a LAN address, localhost.example - is not.
  function loopbackUrl(u) {
    var h;
    try { h = new _URL(String(u)).hostname.toLowerCase(); } catch (e) { return false; }
    h = h.replace(/\.$/, "");
    return h === "localhost" || h === "[::1]" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h);
  }
  function needsKey(p) { return p.noKey !== true && p.apiKey.length < 8; }
  function okSender(ev) { var g = globalThis.__cdbSenderGuard; return !!g && g.okSender(ev); }
  function summary(cfg) {
    var models = 0;
    var providers = cfg.providers.map(function (p) {
      models += p.models.length;
      return { id: p.id, models: p.models.length, keyOk: keyOk(p), noKey: p.noKey === true };
    });
    return { ok: true, enabled: cfg.enabled === true && cfg.configured, configured: cfg.configured,
      lockedByJsonc: cfg.source === "jsonc-locked", source: cfg.source,
      surfaces: cfg.surfaces, models: models, providers: providers, blocked: blockedFor(),
      // Whether the Code tab's requests can be routed now, and why not.
      routing: routingState(cfg.enabled && cfg.configured ? cfg : null) };
  }
  // The panel's view of the configuration: every provider (usable or not),
  // never a key value - only where the key comes from and whether it is there.
  function detail(cfg) {
    var out = summary(cfg);
    out.providers = cfg.allProviders.map(function (p) {
      return {
        id: p.id, baseUrl: p.baseUrl, locked: p.locked, preset: p.preset || "", modelsUrl: p.modelsUrl || "",
        keyOk: keyOk(p), noKey: p.noKey === true, noKeyRemote: p.noKey === true && !loopbackUrl(p.baseUrl),
        keyNotNeeded: p.noKey === true && !effectiveKey(p),
        keySource: p.keySource, effort: p.effort.slice(), context: p.context,
        shadowed: p.shadowed.slice(), native: p.native === true,
        sessionHeader: p.sessionHeader || "", userAgent: p.userAgent || "", stripBillingHeader: p.stripBillingHeader === true,
        visionOnly: p.visionOnly || "",
        // Names only: a value may be a credential.
        headerNames: Object.keys(p.headers || {}), extraBody: Object.keys(p.extraBody || {}),
        models: p.models.map(function (m) {
          return { id: m.id, alias: m.alias, listedAs: listedIds(m), name: m.name, description: m.description,
            vision: m.vision, thinking: m.thinking, webSearch: m.webSearch, context: m.context || p.context,
            effort: m.effort || EFFORT_ORDER.slice(), effortDefault: effortDefaultOf(m), badge: m.badge,
            // Its sub-agent type as it will be handed to the CLI, and what
            // the form shows as placeholders when nothing is customised.
            agent: m.agent, agentName: m.agent ? m.agentName || "" : "",
            agentDescription: m.agentDescription || "", agentPrompt: m.agentPrompt || "",
            // The generated name - not the resolved one, which may be the
            // user's: the form pre-fills its field only with a name that
            // differs from this, and a save sends what the field holds.
            agentDefaults: { name: m.agentWanted ? (slug(m.name) || slug(m.id)) : (m.agentName || slug(m.name) || slug(m.id)),
              description: agentDescription(p, m), prompt: agentPrompt(p, m) } };
        })
      };
    });
    // The window all bare-listed custom models share in a session (see
    // CONTEXT_MODES), 0 when every model is listed as 1M only.
    out.sharedContext = sharedContextTokens(cfg);
    out.webSearch = cfg.webSearch;
    out.webSearchLocked = cfg.webSearchLocked;
    out.smallFastModel = cfg.smallFastModel;
    out.smallFastModelLocked = cfg.smallFastModelLocked;
    out.searchConflict = cfg.searchConflict;
    out.subagentModel = cfg.subagentModel;
    out.subagentModelLocked = cfg.subagentModelLocked;
    out.announce = cfg.announce;
    out.announceLocked = cfg.announceLocked;
    out.announceText = cfg.enabled && cfg.configured && cfg.announce ? announceText(cfg) : "";
    out.preferRemoteControl = cfg.preferRemoteControl === true;
    out.preferRemoteControlLocked = cfg.preferRemoteControlLocked === true;
    out.anthropicModels = lastAnthropicModels.slice();
    out.paths = { json: pathFor(JSON_NAME), jsonc: pathFor(JSONC_NAME), secrets: secretsPath() };
    out.presets = PRESETS;
    return out;
  }

  // What the "Add a provider" form offers to prefill - the endpoints known to
  // speak the Anthropic Messages API. A preset is a suggestion, every field
  // stays editable.
  var PRESETS = [
    // Static knowledge only: where the Anthropic-compatible endpoint is,
    // where the provider lists its models (OpenAI-shaped GET /v1/models,
    // Authorization: Bearer), the effort values it is known to accept and,
    // when every model it serves has it, the context window (CONTEXT_MODES).
    // Model ids are NOT listed here - they age in months; "fetch models" on
    // the card asks the provider. Endpoints as documented for Claude Code
    // (ANTHROPIC_BASE_URL) by the vendors, 2026-09; DeepSeek's verified.
    // Anthropic's own API, on your API credit: the Claude models listed next
    // to the subscription's under claude-anthropic-<model>, the CLI's
    // requests forwarded as they are (prompt caching kept).
    { id: "anthropic", label: "Anthropic API (your API credit)", baseUrl: "https://api.anthropic.com",
      modelsUrl: "https://api.anthropic.com/v1/models", keyHint: "sk-ant-api... from platform.claude.com" },
    // DeepSeek: 1M context on every model, one price whatever the length.
    { id: "deepseek", label: "DeepSeek", baseUrl: "https://api.deepseek.com/anthropic",
      modelsUrl: "https://api.deepseek.com/v1/models", keyHint: "sk-... from platform.deepseek.com",
      effort: ["low", "high", "max"], context: "1m" },
    { id: "glm", label: "GLM (Z.ai, international)", baseUrl: "https://api.z.ai/api/anthropic",
      keyHint: "from z.ai" },
    { id: "glm-cn", label: "GLM (Zhipu, China)", baseUrl: "https://open.bigmodel.cn/api/anthropic",
      keyHint: "from open.bigmodel.cn" },
    { id: "kimi", label: "Kimi (Moonshot, international)", baseUrl: "https://api.moonshot.ai/anthropic",
      modelsUrl: "https://api.moonshot.ai/v1/models", keyHint: "sk-... from platform.moonshot.ai" },
    { id: "minimax", label: "MiniMax (international)", baseUrl: "https://api.minimax.io/anthropic",
      keyHint: "from platform.minimax.io" },
    // OpenCode Console (Zen pay-as-you-go) and OpenCode Go (subscription):
    // both serve an Anthropic Messages endpoint and accept x-opencode-session
    // for routing and prompt caching; Go requires it together with a non-generic
    // harness User-Agent.
    // Ollama on this machine: no key, an OpenAI-shaped /v1/models
    // ({object:"list",data:[{id}]}, ids like qwen3.5:4b). Its default context
    // is small: 128k declared, the smallest size a Code session fits in
    // (OLLAMA_CONTEXT_LENGTH must allow it).
    { id: "ollama", label: "Ollama (local)", baseUrl: "http://localhost:11434",
      modelsUrl: "http://localhost:11434/v1/models", noKey: true, context: "128k", keyHint: "no key needed" },
    { id: "opencode", label: "OpenCode Console (Zen)", baseUrl: "https://opencode.ai/inference/anthropic",
      modelsUrl: "https://opencode.ai/inference/v1/models", keyHint: "oc_sk_... from opencode.ai",
      sessionHeader: "x-opencode-session", userAgent: "claude-desktop-extra/1.0", stripBillingHeader: true },
    { id: "opencode-go", label: "OpenCode Go", baseUrl: "https://opencode.ai/inference/go/anthropic",
      modelsUrl: "https://opencode.ai/inference/go/v1/models", keyHint: "oc_sk_... from opencode.ai",
      sessionHeader: "x-opencode-session", userAgent: "claude-desktop-extra/1.0", stripBillingHeader: true },
    // OpenRouter: one key, hundreds of models (Qwen, GLM, DeepSeek, Kimi, the
    // Claude models...), Anthropic-compatible /v1/messages, public /v1/models
    // that carries each model's context length.
    { id: "openrouter", label: "OpenRouter", baseUrl: "https://openrouter.ai/api",
      modelsUrl: "https://openrouter.ai/api/v1/models", keyHint: "sk-or-... from openrouter.ai/keys" },
    // Opper: one gateway (backend in Stockholm) in front of hundreds of
    // models, addressed as provider/model - the provider prefix decides where
    // inference runs (EU or US routes). eu.gw.opper.ai is the EU-resident
    // host (TLS ends in Stockholm); gw.opper.ai is the global edge to the
    // same backend, same key and models. Its public /v1/models answers
    // {models: [{id, name, context_window}]}. Context and effort vary per
    // route, so neither is set here. Verified 2026-10.
    { id: "opper", label: "Opper (EU)", baseUrl: "https://eu.gw.opper.ai",
      modelsUrl: "https://eu.gw.opper.ai/v1/models", keyHint: "from platform.opper.ai/settings/api-keys" },
    { id: "qwen", label: "Qwen (DashScope)", baseUrl: "https://dashscope.aliyuncs.com/apps/anthropic",
      modelsUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1/models", keyHint: "sk-... from DashScope" },
    // TrustedRouter: a gateway in front of hundreds of models, addressed as
    // vendor/model, Anthropic-compatible /v1/messages. Its model list is
    // public and carries each model's context length; the query leaves out
    // the image, audio and embedding models. Image blocks reach only the
    // Claude models there (visionOnly): for the others they are refused or,
    // next to a tool result, dropped without a word.
    { id: "trustedrouter", label: "TrustedRouter", baseUrl: "https://api.trustedrouter.com",
      modelsUrl: "https://api.trustedrouter.com/v1/models?output_modalities=text&view=compact", publicModels: true,
      visionOnly: "^anthropic/", keyHint: "sk-tr-... from trustedrouter.com/console/api-keys" },
    // The catch-all stays last, after the named providers (alphabetical).
    { id: "gateway", label: "Anthropic-compatible gateway (LiteLLM...)", baseUrl: "",
      keyHint: "the gateway's key" }
  ];
  function presetOf(id) {
    var out = null;
    PRESETS.forEach(function (pr) { if (pr.id === id) out = pr; });
    return out;
  }

  function cleanString(v, max) {
    return typeof v === "string" ? v.trim().slice(0, max || 200) : "";
  }
  function originOf(u) {
    try { return new _URL(String(u)).origin; } catch (e) { return null; }
  }
  // SECURITY: a key is only ever sent to the origin of the base URL it was
  // stored for. The page (remote claude.ai code) can call the IPC below, so
  // anything it may write - the base URL, the models URL - must not be able
  // to steer a stored key to another host.
  function sameOrigin(a, b) {
    var oa = originOf(a);
    return !!oa && oa === originOf(b);
  }
  // What the model form takes as a display name, and a list may offer as one.
  var MODEL_NAME_MAX = 60;
  // The provider fields the panel may write. The key is handled apart (it goes
  // to the secrets file); everything else lands in the .json entry.
  function providerPatch(input) {
    if (!isObj(input)) return { error: "provider must be an object" };
    var id = cleanString(input.id, 40);
    if (!PROVIDER_ID_RE.test(id)) return { error: "provider id: letters, digits, - and _ only" };
    var baseUrl = cleanString(input.baseUrl, 300).replace(/\/+$/, "");
    if (!/^https?:\/\/[^\s]+$/.test(baseUrl)) return { error: "base URL must start with http:// or https://" };
    var out = { id: id, baseUrl: baseUrl };
    // Stated per save: only an explicit true keeps the provider keyless.
    if (input.noKey === true) out.noKey = true;
    var preset = cleanString(input.preset, 40);
    if (preset && presetOf(preset)) out.preset = preset;
    var modelsUrl = cleanString(input.modelsUrl, 300);
    if (modelsUrl) {
      if (!/^https?:\/\/[^\s]+$/.test(modelsUrl)) return { error: "models URL must start with http:// or https://" };
      if (!sameOrigin(modelsUrl, baseUrl)) return { error: "models URL must be on the same host as the base URL - the key is only sent there" };
      out.modelsUrl = modelsUrl;
    }
    if (Array.isArray(input.effort)) {
      var picked = EFFORT_ORDER.filter(function (l) { return input.effort.indexOf(l) !== -1; });
      if (!picked.length) return { error: "offer at least one effort level" };
      out.effort = picked;
    }
    // Optional: a patch that does not name them leaves them as they are;
    // an empty string or false clears them.
    if (typeof input.sessionHeader === "string") {
      var sh = input.sessionHeader.trim();
      if (sh && !validSessionHeader(sh)) return { error: "Session header: valid HTTP header name only (max 100 characters, not a reserved header)" };
      out.sessionHeader = sh;
    }
    if (typeof input.userAgent === "string") {
      var ua = input.userAgent.trim();
      if (ua && !USER_AGENT_RE.test(ua)) return { error: "User-Agent: printable ASCII only, at most 300 characters" };
      out.userAgent = ua;
    }
    if (typeof input.stripBillingHeader === "boolean") {
      out.stripBillingHeader = input.stripBillingHeader && originOf(baseUrl) !== ANTHROPIC_API_ORIGIN;
    }
    return { value: out };
  }
  // `levelsOf` / `contextOf`: the provider's, which the model inherits - only
  // a different value is written.
  function modelPatch(input, levelsOf, contextOf, visionOnly) {
    if (!isObj(input)) return { error: "model must be an object" };
    var id = cleanString(input.id, 120);
    if (!ID_RE.test(id)) return { error: "model id: letters, digits, . _ : / and - only" };
    var out = { id: id };
    var name = cleanString(input.name, MODEL_NAME_MAX);
    if (name && name !== id) out.name = name;
    var description = cleanString(input.description, 120);
    if (description) out.description = description;
    var badge = cleanString(input.badge, 24);
    if (badge) out.badge = badge;
    // Written when it is off, or on where the preset's default is off.
    var seeing = visionOnly ? idPattern(visionOnly) : null;
    if (input.vision === false || (input.vision === true && seeing && !seeing.test(id))) out.vision = input.vision;
    if (input.thinking === false) out.thinking = false;
    if (input.webSearch === false) out.webSearch = false;
    var inherited = CONTEXT_MODES.indexOf(contextOf) !== -1 ? contextOf : DEFAULT_CONTEXT;
    var context = CONTEXT_MODES.indexOf(input.context) !== -1 ? input.context : (input.context1m === true ? "both" : "");
    if (context && context !== inherited) out.context = context;
    // The levels come from the provider (levelsOf); the default is written
    // only when it differs from what the picker would preselect anyway.
    var levels = Array.isArray(levelsOf) && levelsOf.length ? levelsOf : EFFORT_ORDER.slice();
    var auto = levels.indexOf("xhigh") !== -1 ? "xhigh" : levels[levels.length - 1];
    if (typeof input.effortDefault === "string" && levels.indexOf(input.effortDefault) !== -1 &&
        input.effortDefault !== auto) out.effortDefault = input.effortDefault;
    // The sub-agent type: off is written as `agent: false`; on writes only
    // what differs from the generated name, description and prompt.
    if (input.agent === false) out.agent = false;
    else {
      var ag = {};
      var agName = cleanString(input.agentName, 40).toLowerCase();
      if (agName) {
        if (!AGENT_NAME_RE.test(agName)) return { error: "sub-agent name: lowercase letters, digits and - only (40 max)" };
        if (RESERVED_AGENT_NAMES.indexOf(agName) !== -1) return { error: "sub-agent name " + agName + " is one of Claude Code's built-in types" };
        ag.name = agName;
      }
      var agDesc = cleanString(input.agentDescription, 600);
      if (agDesc) ag.description = agDesc;
      var agPrompt = cleanString(input.agentPrompt, 6000);
      if (agPrompt) ag.prompt = agPrompt;
      if (Object.keys(ag).length) out.agent = ag;
    }
    return { value: out };
  }
  // Model fields the panel does not edit: a hand edit of the .json may set
  // them, and saving the model in the panel keeps them.
  var FILE_ONLY_MODEL_KEYS = ["effort", "shortName", "section"];
  function findJsonProvider(cur, id) {
    if (!Array.isArray(cur.providers)) cur.providers = [];
    for (var i = 0; i < cur.providers.length; i++) {
      if (isObj(cur.providers[i]) && cur.providers[i].id === id) return i;
    }
    return -1;
  }
  // The app-wide choices that name a model by alias. Removing that model (or
  // its provider) removes the choice too - left behind, a custom alias would
  // later read as an Anthropic id (both are claude-...).
  var MODEL_REF_KEYS = ["webSearch", "smallFastModel", "subagentModel"];
  function aliasOf(id) { return id.indexOf(ID_PREFIX) === 0 ? id : ID_PREFIX + id; }
  function dropModelRefs(cur, aliases) {
    MODEL_REF_KEYS.forEach(function (k) {
      if (typeof cur[k] !== "string") return;
      var v = cur[k].trim().replace(/\[\w+\]$/, "");
      if (aliases.indexOf(aliasOf(v)) !== -1) { delete cur[k]; log(k + " named " + v + ", which was removed - back to the default"); }
    });
  }
  // The aliases a provider's models are listed under in cfg (an id two
  // providers share is not aliasFor's), `ids` narrowing it to those models.
  function aliasesIn(cfg, pid, ids) {
    var out = [];
    cfg.allProviders.forEach(function (p) {
      if (p.id !== pid) return;
      p.models.forEach(function (m) { if (!ids || ids.indexOf(m.id) !== -1) out.push(m.alias); });
    });
    return out;
  }
  // Adding or removing a copy of a shared id renames the other copies
  // (sharedAliases). The app-wide choices that named one by its old alias
  // follow it to the new one, on the same provider. Returns the config to
  // answer with.
  function followRenames(before) {
    var after = readConfig();
    var key = function (p, m) { return p.id + "\u0000" + m.id; };
    var was = Object.create(null), renames = Object.create(null), any = false;
    before.allProviders.forEach(function (p) { p.models.forEach(function (m) { was[key(p, m)] = m.alias; }); });
    after.allProviders.forEach(function (p) {
      p.models.forEach(function (m) {
        var old = was[key(p, m)];
        if (old && old !== m.alias) { renames[old] = m.alias; any = true; }
      });
    });
    if (!any) return after;
    var moved = false;
    var w = writeJson(function (cur) {
      MODEL_REF_KEYS.forEach(function (k) {
        if (typeof cur[k] !== "string") return;
        var v = cur[k].trim();
        var base = v.replace(/\[\w+\]$/, "");
        var to = renames[aliasOf(base)];
        if (!to) return;
        cur[k] = to + v.slice(base.length);
        moved = true;
        log(k + " named " + base + ", now listed as " + to + " - it follows");
      });
    });
    return w.ok && moved ? readConfig() : after;
  }
  function lockedProvider(cfg, id) {
    return cfg.allProviders.some(function (p) { return p.id === id && p.locked; });
  }

  _ipc.handle("cdb-cm:pref-read", function (ev) {
    if (!okSender(ev)) return { ok: false, error: "rejected: unrecognized sender" };
    return summary(readConfig());
  });

  _ipc.handle("cdb-cm:pref-set", function (ev, enabled) {
    if (!okSender(ev)) return { ok: false, error: "rejected: unrecognized sender" };
    if (typeof enabled !== "boolean") return { ok: false, error: "enabled must be a boolean" };
    var cfg = readConfig();
    if (cfg.source === "jsonc-locked") {
      return { ok: false, error: PREF_KEY + ".enabled is set in " + JSONC_NAME + " - edit that file to change it" };
    }
    if (enabled && !cfg.configured) {
      return { ok: false, error: "no custom model is configured - add a provider and a model in Settings > Extra > Models first" };
    }
    var w = writePref(enabled);
    if (!w.ok) return w;
    return Object.assign(summary(readConfig()), { path: w.path });
  });

  _ipc.handle("cdb-cm:config-read", function (ev) {
    if (!okSender(ev)) return { ok: false, error: "rejected: unrecognized sender" };
    return detail(readConfig());
  });

  // Upsert a provider (id, baseUrl) in the .json; a non-empty apiKey goes to
  // the secrets file and the entry is marked apiKeyStored.
  _ipc.handle("cdb-cm:provider-set", function (ev, input) {
    if (!okSender(ev)) return { ok: false, error: "rejected: unrecognized sender" };
    var pp = providerPatch(input);
    if (pp.error) return { ok: false, error: pp.error };
    var cfg = readConfig();
    if (lockedProvider(cfg, pp.value.id)) {
      return { ok: false, error: "provider " + pp.value.id + " is set in " + JSONC_NAME + " - edit that file to change it" };
    }
    var key = typeof input.apiKey === "string" ? input.apiKey.trim() : "";
    if (key && (key.length < 8 || key.length > 512 || !/^[\x21-\x7e]+$/.test(key))) return { ok: false, error: "that does not look like an API key" };
    // SECURITY: the key stays with the endpoint it was stored for. A new
    // provider, or one whose base URL moves to another origin, keeps no key
    // it was not given in this very call - neither the stored one nor a key
    // source a hand edit left in the .json. Otherwise a page could point a
    // provider at its own server and have test / fetch models / the next
    // session send it the key.
    // The new key is written first, without refreshing the routes: the .json
    // write below syncs once, when both files agree - a new key never pairs
    // with the previous host. If that write fails, the previous secrets are
    // put back.
    var before = readSecrets();
    if (key) {
      var secrets = Object.assign(Object.create(null), before);
      secrets[pp.value.id] = key;
      var ws = writeSecrets(secrets, true);
      if (!ws.ok) return ws;
    }
    var fresh = false, keyCleared = false, headersCleared = false, extraBodyCleared = false, noKeyCleared = false;
    var w = writeJson(function (cur) {
      var i = findJsonProvider(cur, pp.value.id);
      var prev = i === -1 ? {} : cur.providers[i];
      var next = Object.assign({}, prev, pp.value);
      if (i === -1 || !sameOrigin(prev.baseUrl, pp.value.baseUrl)) {
        fresh = true;
        // Custom headers and extra body fields may be credential material
        // too (a gateway's auth header): they stay with the host they were
        // written for.
        keyCleared = i !== -1 && !key && !!(prev.apiKeyStored || prev.apiKey || prev.apiKeyEnv || prev.apiKeyFile);
        noKeyCleared = i !== -1 && prev.noKey === true && pp.value.noKey !== true;
        headersCleared = i !== -1 && isObj(prev.headers) && Object.keys(prev.headers).length > 0;
        extraBodyCleared = i !== -1 && isObj(prev.extraBody) && Object.keys(prev.extraBody).length > 0;
        delete next.apiKeyStored; delete next.apiKey; delete next.apiKeyEnv; delete next.apiKeyFile; delete next.headers; delete next.extraBody;
      }
      // The preset is endpoint knowledge attached at creation: an edit that
      // does not name one keeps it - unless the base URL left the preset's
      // host, where its levels, context and models URL no longer apply.
      var pr = next.preset ? presetOf(next.preset) : null;
      if (pr && pr.baseUrl && !sameOrigin(pr.baseUrl, next.baseUrl)) { delete next.preset; pr = null; }
      // The models URL is a plain field: empty clears it.
      if (!pp.value.modelsUrl) delete next.modelsUrl;
      // Not credentials: they stay when the base URL changes host. Keep an
      // explicit clear override in .json when the preset defines a default so
      // normaliseProvider does not re-apply the preset's value on reload.
      if (next.userAgent === "" && !(pr && pr.userAgent)) delete next.userAgent;
      if (next.sessionHeader === "" && !(pr && pr.sessionHeader)) delete next.sessionHeader;
      if (next.stripBillingHeader === false && !(pr && pr.stripBillingHeader)) delete next.stripBillingHeader;
      if (pp.value.effort && pp.value.effort.length === EFFORT_ORDER.length && !(pr && pr.effort)) delete next.effort;
      if (key) next.apiKeyStored = true;
      // noKey: kept only when this request states it (an origin change that
      // does not restate it drops it, like the key and the headers).
      if (pp.value.noKey === true) next.noKey = true; else delete next.noKey;
      if (!Array.isArray(next.models)) next.models = [];
      if (i === -1) cur.providers.push(next); else cur.providers[i] = next;
    });
    if (!w.ok) {
      if (key) writeSecrets(before, true);
      return w;
    }
    if (fresh && !key) {
      var stale = readSecrets();
      if (stale[pp.value.id] !== undefined) { delete stale[pp.value.id]; writeSecrets(stale); }
    }
    if (noKeyCleared) log("provider " + pp.value.id + ": base URL moved to " + originOf(pp.value.baseUrl) + " - \"needs no API key\" was cleared");
    var gone = [keyCleared && "key", headersCleared && "custom headers", extraBodyCleared && "extra body fields"].filter(Boolean);
    if (gone.length) {
      log("provider " + pp.value.id + ": base URL moved to " + originOf(pp.value.baseUrl) + " - cleared: " + gone.join(", "));
    }
    var out = detail(readConfig());
    if (keyCleared) out.keyCleared = true;
    if (noKeyCleared) out.noKeyCleared = true;
    if (headersCleared) out.headersCleared = true;
    if (extraBodyCleared) out.extraBodyCleared = true;
    return out;
  });

  _ipc.handle("cdb-cm:provider-delete", function (ev, id) {
    if (!okSender(ev)) return { ok: false, error: "rejected: unrecognized sender" };
    id = cleanString(id, 40);
    if (!PROVIDER_ID_RE.test(id)) return { ok: false, error: "bad provider id" };
    var cfg = readConfig();
    if (lockedProvider(cfg, id)) return { ok: false, error: "provider " + id + " is set in " + JSONC_NAME + " - edit that file to remove it" };
    var w = writeJson(function (cur) {
      var i = findJsonProvider(cur, id);
      if (i !== -1) {
        cur.providers.splice(i, 1);
        dropModelRefs(cur, aliasesIn(cfg, id));
      }
      if (!cur.providers.length) delete cur.providers;
    });
    if (!w.ok) return w;
    var secrets = readSecrets();
    if (secrets[id] !== undefined) { delete secrets[id]; writeSecrets(secrets); }
    return detail(followRenames(cfg));
  });

  _ipc.handle("cdb-cm:model-set", function (ev, providerId, input) {
    if (!okSender(ev)) return { ok: false, error: "rejected: unrecognized sender" };
    providerId = cleanString(providerId, 40);
    var cfg = readConfig();
    var owner = null;
    cfg.allProviders.forEach(function (p) { if (p.id === providerId) owner = p; });
    var mp = modelPatch(input, owner ? owner.effort : null, owner ? owner.context : null, owner ? owner.visionOnly : "");
    if (mp.error) return { ok: false, error: mp.error };
    if (lockedProvider(cfg, providerId)) return { ok: false, error: "provider " + providerId + " is set in " + JSONC_NAME + " - edit that file to change it" };
    // Another provider listing the same model: both are listed under their
    // provider (sharedAliases).
    var base = aliasFor(providerId, mp.value.id);
    var shared = cfg.allProviders.some(function (p) {
      return p.id !== providerId && p.models.some(function (m) { return aliasFor(p.id, m.id) === base; });
    });
    var alias = shared ? qualifiedAlias(providerId, mp.value.id) : base;
    if (shadowsAnthropic(alias)) {
      return { ok: false, error: mp.value.id + " would be listed as " + alias + ", one of Anthropic's own model ids - give the provider another id" };
    }
    var clash = null;
    cfg.allProviders.forEach(function (p) {
      if (p.id !== providerId && p.models.some(function (m) { return m.alias === alias; })) clash = p.id;
    });
    if (clash) return { ok: false, error: mp.value.id + " would be listed as " + alias + ", which " + clash + " already lists" };
    var twin = null;
    cfg.allProviders.forEach(function (p) {
      p.models.forEach(function (m) {
        if (m.alias !== alias && normId(m.alias) === normId(alias) && !(p.id === providerId && m.id === mp.value.id)) twin = m.alias;
      });
    });
    if (twin) {
      return { ok: false, error: mp.value.id + " would be listed as " + alias + ", which differs from " + twin +
        " only by case - the two could not be told apart; use the same spelling or remove the other" };
    }
    var known = cfg.allProviders.some(function (p) { return p.id === providerId && !p.locked; });
    if (!known) return { ok: false, error: "provider " + providerId + " is not in " + JSON_NAME + " - add it first" };
    // A typed sub-agent name must be free: a generated one steps aside on
    // its own, a typed one would silently lose to the other model's.
    if (mp.value.agent && mp.value.agent.name) {
      var taken = null;
      cfg.providers.forEach(function (p) {
        p.models.forEach(function (m) {
          if (m.agent && m.agentName === mp.value.agent.name && !(p.id === providerId && m.id === mp.value.id)) taken = p.id + " / " + m.id;
        });
      });
      if (taken) return { ok: false, error: "sub-agent name " + mp.value.agent.name + " is already used by " + taken };
    }
    var w = writeJson(function (cur) {
      var i = findJsonProvider(cur, providerId);
      if (i === -1) return;
      var prov = cur.providers[i];
      if (!Array.isArray(prov.models)) prov.models = [];
      var j = -1;
      prov.models.forEach(function (m, k) { if (isObj(m) && m.id === mp.value.id) j = k; });
      if (j === -1) { prov.models.push(mp.value); return; }
      // The panel owns every field it writes (a default it leaves out means
      // "inherited"); the file-only ones a hand edit added are kept.
      var kept = {};
      FILE_ONLY_MODEL_KEYS.forEach(function (k) { if (prov.models[j][k] !== undefined) kept[k] = prov.models[j][k]; });
      prov.models[j] = Object.assign(kept, mp.value);
    });
    if (!w.ok) return w;
    return detail(followRenames(cfg));
  });

  _ipc.handle("cdb-cm:model-delete", function (ev, providerId, modelId) {
    if (!okSender(ev)) return { ok: false, error: "rejected: unrecognized sender" };
    providerId = cleanString(providerId, 40);
    modelId = cleanString(modelId, 120);
    var cfg = readConfig();
    if (lockedProvider(cfg, providerId)) return { ok: false, error: "provider " + providerId + " is set in " + JSONC_NAME + " - edit that file to change it" };
    var w = writeJson(function (cur) {
      var i = findJsonProvider(cur, providerId);
      if (i === -1) return;
      var prov = cur.providers[i];
      if (!Array.isArray(prov.models)) return;
      prov.models = prov.models.filter(function (m) { return !(isObj(m) && m.id === modelId); });
      dropModelRefs(cur, aliasesIn(cfg, providerId, [modelId]));
    });
    if (!w.ok) return w;
    return detail(followRenames(cfg));
  });

  // The app-wide web-search choice: "" for Anthropic's default, else the id
  // (or alias) of a configured custom model.
  _ipc.handle("cdb-cm:websearch-set", function (ev, value) {
    if (!okSender(ev)) return { ok: false, error: "rejected: unrecognized sender" };
    value = cleanString(value, 130);
    var cfg = readConfig();
    if (cfg.webSearchLocked) return { ok: false, error: "webSearch is set in " + JSONC_NAME + " - edit that file to change it" };
    if (value) {
      var alias = value.indexOf(ID_PREFIX) === 0 ? value : ID_PREFIX + value;
      var mine = null;
      cfg.providers.forEach(function (p) { p.models.forEach(function (m) { if (m.alias === alias) mine = m; }); });
      if (mine) {
        if (!mine.webSearch) return { ok: false, error: mine.id + " is marked without the web search tool" };
        value = alias;
      } else if (ANTHROPIC_ID_RE.test(value)) {
        // an Anthropic model: kept as typed, checked against the last bootstrap when we have one
        if (lastAnthropicModels.length && !lastAnthropicModels.some(function (m) { return m.id === value; })) {
          return { ok: false, error: value + " is not one of the Anthropic models the picker lists" };
        }
      } else return { ok: false, error: value + " is neither a configured model nor an Anthropic model id" };
    }
    var w = writeJson(function (cur) {
      if (value) cur.webSearch = value; else delete cur.webSearch;
    });
    if (!w.ok) return w;
    return detail(readConfig());
  });

  // The CLI's "small/fast model" slot (ANTHROPIC_SMALL_FAST_MODEL): WebFetch
  // synthesis, the mid-turn classifier and - when webSearch is unset - the
  // web-search sub-request. "" for the CLI's own small default, else the id
  // (or alias) of a configured custom model. Any configured model qualifies -
  // unlike webSearch, no tool restriction.
  _ipc.handle("cdb-cm:smallfast-set", function (ev, value) {
    if (!okSender(ev)) return { ok: false, error: "rejected: unrecognized sender" };
    value = cleanString(value, 130);
    var cfg = readConfig();
    if (cfg.smallFastModelLocked) return { ok: false, error: "smallFastModel is set in " + JSONC_NAME + " - edit that file to change it" };
    if (value) {
      var want = value.replace(/\[\w+\]$/, ""); // the [1m] twin is not the small/fast one
      var alias = want.indexOf(ID_PREFIX) === 0 ? want : ID_PREFIX + want;
      var mine = null;
      cfg.providers.forEach(function (p) { p.models.forEach(function (m) { if (m.alias === alias) mine = m; }); });
      if (mine) value = alias;
      else if (ANTHROPIC_ID_RE.test(value)) {
        if (lastAnthropicModels.length && !lastAnthropicModels.some(function (m) { return m.id === value; })) {
          return { ok: false, error: value + " is not one of the Anthropic models the picker lists" };
        }
      } else return { ok: false, error: value + " is neither a configured model nor an Anthropic model id" };
    }
    var w = writeJson(function (cur) {
      if (value) cur.smallFastModel = value; else delete cur.smallFastModel;
    });
    if (!w.ok) return w;
    return detail(readConfig());
  });

  // The default sub-agent model: "" for the CLI's own default (the session's
  // model), else the id (or alias) of a configured custom model.
  _ipc.handle("cdb-cm:subagent-set", function (ev, value) {
    if (!okSender(ev)) return { ok: false, error: "rejected: unrecognized sender" };
    value = cleanString(value, 130);
    var cfg = readConfig();
    if (cfg.subagentModelLocked) return { ok: false, error: "subagentModel is set in " + JSONC_NAME + " - edit that file to change it" };
    if (value) {
      var want = value.replace(/\[1m\]$/, "");
      var alias = want.indexOf(ID_PREFIX) === 0 ? want : ID_PREFIX + want;
      var mine = null;
      cfg.providers.forEach(function (p) { p.models.forEach(function (m) { if (m.alias === alias) mine = m; }); });
      if (!mine) return { ok: false, error: value + " is not a configured custom model" };
      value = alias;
    }
    var w = writeJson(function (cur) {
      if (value) cur.subagentModel = value; else delete cur.subagentModel;
    });
    if (!w.ok) return w;
    return detail(readConfig());
  });

  // Whether new sessions get the system-prompt line (announceText).
  _ipc.handle("cdb-cm:announce-set", function (ev, value) {
    if (!okSender(ev)) return { ok: false, error: "rejected: unrecognized sender" };
    if (typeof value !== "boolean") return { ok: false, error: "announce must be a boolean" };
    var cfg = readConfig();
    if (cfg.announceLocked) return { ok: false, error: "announce is set in " + JSONC_NAME + " - edit that file to change it" };
    var w = writeJson(function (cur) {
      if (value) delete cur.announce; else cur.announce = false;
    });
    if (!w.ok) return w;
    return detail(readConfig());
  });

  // "Prefer Remote Control in new sessions" (routeWish, rule 5). Off is the
  // default, so off drops the key.
  _ipc.handle("cdb-cm:prefer-rc-set", function (ev, value) {
    if (!okSender(ev)) return { ok: false, error: "rejected: unrecognized sender" };
    if (typeof value !== "boolean") return { ok: false, error: "preferRemoteControl must be a boolean" };
    var cfg = readConfig();
    if (cfg.preferRemoteControlLocked) return { ok: false, error: "preferRemoteControl is set in " + JSONC_NAME + " - edit that file to change it" };
    var w = writeJson(function (cur) {
      if (value) cur.preferRemoteControl = true; else delete cur.preferRemoteControl;
    });
    if (!w.ok) return w;
    return detail(readConfig());
  });

  function setHeaderCI(headers, name, val) {
    var lower = name.toLowerCase();
    Object.keys(headers).forEach(function (k) { if (k.toLowerCase() === lower) delete headers[k]; });
    headers[name] = val;
  }
  // The provider's session header (when probing /v1/messages), its custom
  // headers (winning over sessionHeader on collision), then its User-Agent -
  // over any spelling of one in those headers, so exactly one goes, the same
  // the sessions send.
  function withProviderHeaders(p, headers, sessionId) {
    if (p.sessionHeader && sessionId) setHeaderCI(headers, p.sessionHeader, sessionId);
    if (p.headers) Object.keys(p.headers).forEach(function (k) {
      if (typeof p.headers[k] === "string") setHeaderCI(headers, k, p.headers[k]);
    });
    if (p.userAgent) setHeaderCI(headers, "user-agent", p.userAgent);
    return headers;
  }
  function probeHeaders(p) {
    var h = Object.assign(Object.create(null), { "content-type": "application/json", "anthropic-version": "2023-06-01" });
    // A keyless provider gets no key header at all (not an empty one).
    if (effectiveKey(p)) h["x-api-key"] = effectiveKey(p);
    return withProviderHeaders(p, h, p.sessionHeader ? _crypto.randomUUID() : "");
  }
  // How a value may look in a provider's text: as it is, JSON-escaped (with \/
  // for / as PHP writes it, with \uXXXX for every non-ASCII character as Python
  // does), each of those inside another JSON string, or percent-encoded.
  function writtenForms(v) {
    var json = JSON.stringify(v).slice(1, -1), forms = [v, json];
    forms.push(json.replace(/\//g, "\\/"));
    forms.slice().forEach(function (f) {
      [false, true].forEach(function (upper) {
        forms.push(f.replace(/[^\x00-\x7f]/g, function (c) {
          var hex = ("000" + c.charCodeAt(0).toString(16)).slice(-4);
          return "\\u" + (upper ? hex.toUpperCase() : hex);
        }));
      });
    });
    forms.slice().forEach(function (f) {
      var again = JSON.stringify(f).slice(1, -1);
      forms.push(again, again.replace(/\//g, "\\/"));
    });
    try { forms.push(encodeURIComponent(v)); } catch (e) {}
    return forms;
  }
  // Provider text on its way to the page. A provider may quote the request in
  // its error, so what the page must never see is hidden first, then the text
  // is cut: the key, the header values of the user's file (and the token of a
  // "Bearer <token>") and every string or number in extraBody. Shorter than
  // 4 characters is no secret, and hiding it would blank ordinary words.
  function pageText(p, text, max) {
    var secrets = [effectiveKey(p), p.apiKey];
    Object.keys(p.headers || {}).forEach(function (k) {
      secrets.push(p.headers[k]);
      String(p.headers[k]).split(/\s+/).forEach(function (w) { if (w.length >= 8) secrets.push(w); });
    });
    (function leaves(v) {
      if (typeof v === "string") secrets.push(v);
      else if (typeof v === "number" && String(v).replace(/\D/g, "").length >= 4) secrets.push(String(v));
      else if (v && typeof v === "object") Object.keys(v).forEach(function (k) { leaves(v[k]); });
    })(p.extraBody);
    var forms = Object.create(null);
    secrets.forEach(function (v) {
      if (typeof v === "string" && v.length >= 4) writtenForms(v).forEach(function (f) { forms[f] = true; });
    });
    text = String(text);
    Object.keys(forms).sort(function (a, b) { return b.length - a.length; }).forEach(function (f) { text = text.split(f).join("[hidden]"); });
    return text.slice(0, max);
  }
  // What a refused request says: the error's message, else the body's start.
  function refusalText(p, text, max) {
    var msg = text;
    try { var j = JSON.parse(text); if (j && j.error && typeof j.error.message === "string" && j.error.message) msg = j.error.message; } catch (e) {}
    return pageText(p, msg, max);
  }
  function failureText(p, e, seconds) {
    return e && e.name === "AbortError" ? "no answer within " + seconds + " s" : pageText(p, e && e.message ? e.message : String(e), 300);
  }
  // A probe's body with the provider's extraBody, as the sessions' requests
  // carry it (withExtraBody in js/custom_models_gateway.js).
  function probeBody(p, body) {
    return JSON.stringify(Object.assign({}, p.extraBody, body));
  }
  // Every request that carries a provider's key: a redirect is followed while
  // it stays on the same origin (3 hops at most) and refused when it leaves -
  // fetch would otherwise carry x-api-key and the custom headers along.
  function fetchSameOrigin(url, init, hops) {
    return fetch(url, Object.assign({}, init, { redirect: "manual" })).then(function (res) {
      var loc = res.status >= 300 && res.status < 400 && res.headers ? res.headers.get("location") : null;
      if (!loc) return res;
      var from = new _URL(url), next;
      try { next = new _URL(loc, from); } catch (e) { return res; }
      if (next.origin !== from.origin) throw new Error("the provider redirected to " + next.origin + " - the key is only sent to " + from.origin);
      return (hops || 0) >= 3 ? res : fetchSameOrigin(next.href, init, (hops || 0) + 1);
    });
  }

  // True for a stated list of input kinds without an image; an absent or
  // empty list says nothing.
  function listsNoImage(inputs) {
    return Array.isArray(inputs) && inputs.length > 0 &&
      !inputs.some(function (x) { return typeof x === "string" && /^image(?:\/|$)/i.test(x.trim()); });
  }

  // The provider's own model list. Tried in order: the provider's modelsUrl
  // (preset or typed), then the Anthropic shape at <baseUrl>/v1/models, then
  // the OpenAI shape at <origin>/v1/models and <origin>/models. Both shapes
  // answer {data:[{id, display_name?}]}; the key goes as x-api-key AND
  // Authorization: Bearer, whichever the endpoint reads.
  // Returns { models, nextAfter } - nextAfter is the cursor of the Anthropic
  // Models API shape ({data, has_more, last_id}, 20 per page, ?after_id=),
  // null when the answer is complete.
  function parseModelList(text) {
    var j;
    try { j = JSON.parse(text); } catch (e) { return null; }
    var arr = Array.isArray(j) ? j : (j && Array.isArray(j.data) ? j.data : (j && Array.isArray(j.models) ? j.models : null));
    if (!arr) return null;
    var nextAfter = j && !Array.isArray(j) && j.has_more === true && typeof j.last_id === "string" && j.last_id ? j.last_id : null;
    var out = [];
    arr.forEach(function (m) {
      var id = isObj(m) ? (typeof m.id === "string" ? m.id : (typeof m.name === "string" ? m.name : "")) : (typeof m === "string" ? m : "");
      if (!id || !ID_RE.test(id)) return;
      // display_name (Anthropic shape) or name (OpenRouter: "Qwen: Qwen3.8 Max")
      var name = id;
      if (isObj(m)) {
        if (typeof m.display_name === "string" && m.display_name.trim()) name = m.display_name.trim();
        else if (typeof m.name === "string" && m.name.trim() && m.name !== id) name = m.name.trim();
      }
      var e = { id: id, name: name };
      // A listing that states the context length (OpenRouter's or OpenCode's)
      // settles the model's context mode: 1M when it serves at least that.
      var cl = isObj(m) ? (typeof m.context_length === "number" && isFinite(m.context_length) && m.context_length > 0 ? m.context_length
        : (typeof m.context_window === "number" && isFinite(m.context_window) && m.context_window > 0 ? m.context_window
          : (isObj(m.limit) && typeof m.limit.context === "number" && isFinite(m.limit.context) && m.limit.context > 0 ? m.limit.context : null))) : null;
      if (cl !== null) e.context = contextModeFor(cl);
      // The inputs a model takes: modalities.input (OpenCode) or
      // architecture.input_modalities (OpenRouter, TrustedRouter).
      if (isObj(m) && ((isObj(m.modalities) && listsNoImage(m.modalities.input)) ||
          (isObj(m.architecture) && listsNoImage(m.architecture.input_modalities)))) {
        e.vision = false;
      }
      if (isObj(m) && isObj(m.capabilities) &&
          (m.capabilities.reasoning === false ||
           (isObj(m.capabilities.reasoning) && m.capabilities.reasoning.supported === false))) {
        e.thinking = false;
      }
      out.push(e);
    });
    return { models: out, nextAfter: nextAfter };
  }
  // A LiteLLM proxy (and a gateway built on one, such as TensorX) lists bare
  // OpenAI rows at /v1/models - {id, object, created, owned_by} - and states
  // what each model is at GET /v1/model/info: {data:[{model_name, model_info:
  // {mode, max_input_tokens, supports_vision, supports_reasoning}}]}. Several
  // rows can share a model_name (one per deployment): the first value stated
  // for a field wins. Returns name -> {mode, maxInput, vision, reasoning}, or
  // null when the answer is not that shape.
  function parseModelInfo(text) {
    var j;
    try { j = JSON.parse(text); } catch (e) { return null; }
    if (!j || !Array.isArray(j.data)) return null;
    var out = Object.create(null), any = false;
    j.data.forEach(function (row) {
      if (!isObj(row) || typeof row.model_name !== "string" || !isObj(row.model_info)) return;
      var mi = row.model_info;
      var e = out[row.model_name] || (out[row.model_name] = {});
      if (e.mode === undefined && typeof mi.mode === "string" && mi.mode) e.mode = mi.mode;
      if (e.maxInput === undefined && typeof mi.max_input_tokens === "number" && mi.max_input_tokens > 0) e.maxInput = mi.max_input_tokens;
      if (e.vision === undefined && typeof mi.supports_vision === "boolean") e.vision = mi.supports_vision;
      if (e.reasoning === undefined && typeof mi.supports_reasoning === "boolean") e.reasoning = mi.supports_reasoning;
      any = true;
    });
    return any ? out : null;
  }
  // The modes a Code session can run on. Anything else the gateway states
  // (embedding, audio_transcription, audio_speech, image_generation, rerank,
  // moderation...) would fail on the first turn, so it is not offered.
  var SESSION_MODES = { chat: true, responses: true };
  _ipc.handle("cdb-cm:models-list", function (ev, providerId) {
    if (!okSender(ev)) return { ok: false, error: "rejected: unrecognized sender" };
    providerId = cleanString(providerId, 40);
    var cfg = readConfig();
    var p = null;
    cfg.allProviders.forEach(function (x) { if (x.id === providerId) p = x; });
    if (!p) return { ok: false, error: "unknown provider " + providerId };
    if (needsKey(p)) return { ok: false, error: "no API key for provider " + providerId };
    var origin = originOf(p.baseUrl);
    var candidates = [];
    var pr = p.preset ? presetOf(p.preset) : null;
    if (p.modelsUrl) candidates.push(p.modelsUrl);
    if (pr && pr.modelsUrl) candidates.push(pr.modelsUrl);
    candidates.push(p.baseUrl + "/v1/models");
    if (origin) candidates.push(origin + "/v1/models", origin + "/models");
    var seen = Object.create(null);
    // The key goes to the base URL's host only (see sameOrigin) - a models
    // URL elsewhere is honoured for a provider of the hand-owned .jsonc, which
    // the page cannot write, and skipped for one the panel wrote.
    candidates = candidates.filter(function (u) {
      if (seen[u]) return false;
      seen[u] = true;
      return sameOrigin(u, p.baseUrl) || (p.locked && u === p.modelsUrl);
    });
    // Two header sets, in this order: the OpenAI/OpenRouter shape (Bearer,
    // the whole catalogue with context lengths) and, only when that is
    // refused, the Anthropic Models API (anthropic-version - OpenRouter then
    // answers in that shape: 20 per page, ids prefixed, no context length).
    // Anthropic's own endpoint and gateways proxying it need the second.
    var base = { "accept": "application/json" };
    // A preset whose host lists its models publicly is read without the key.
    var useKey = pr && pr.publicModels && sameOrigin(pr.baseUrl, p.baseUrl) ? "" : effectiveKey(p);
    if (useKey) { base["x-api-key"] = useKey; base.authorization = "Bearer " + useKey; }
    withProviderHeaders(p, base);
    var headerSets = [base, Object.assign({}, base, { "anthropic-version": "2023-06-01" })];
    var failures = [];
    var MAX_PAGES = 40;
    function getJson(url, headers) {
      var ctl = new AbortController();
      var timer = setTimeout(function () { ctl.abort(); }, 15000);
      return fetchSameOrigin(url, { method: "GET", headers: headers, signal: ctl.signal }).then(function (res) {
        return res.text().then(function (text) { clearTimeout(timer); return { status: res.status, ok: res.ok, text: text }; });
      }, function (e) {
        clearTimeout(timer);
        return { status: 0, ok: false, text: "", error: failureText(p, e, 15) };
      });
    }
    // Follows has_more/last_id with ?after_id= until the list is complete.
    function pages(url, headers, acc, after, n) {
      var u = after ? url + (url.indexOf("?") === -1 ? "?" : "&") + "after_id=" + encodeURIComponent(after) : url;
      return getJson(u, headers).then(function (r) {
        if (!r.ok) return { fail: u + " -> " + (r.error || "HTTP " + r.status), models: acc };
        var page = parseModelList(r.text);
        if (!page) return { fail: u + " -> no model list in the answer", models: acc };
        var all = acc.concat(page.models);
        if (page.nextAfter && n < MAX_PAGES) return pages(url, headers, all, page.nextAfter, n + 1);
        return { models: all };
      });
    }
    function tryNext(i, h) {
      if (i >= candidates.length) {
        return { ok: false, error: pageText(p, "no model list found - tried " + candidates.join(", ") +
          (failures.length ? " (" + failures.join("; ") + ")" : "") + ". Add the models by hand.", 4000) };
      }
      var url = candidates[i];
      return pages(url, headerSets[h], [], null, 0).then(function (r) {
        if (r.fail && !r.models.length) {
          failures.push(r.fail);
          return h + 1 < headerSets.length ? tryNext(i, h + 1) : tryNext(i + 1, 0);
        }
        if (!r.models.length) { failures.push(url + " -> empty list"); return h + 1 < headerSets.length ? tryNext(i, h + 1) : tryNext(i + 1, 0); }
        // Duplicates across pages (a gateway's alias rows) are dropped.
        var seenId = Object.create(null);
        var models = r.models.filter(function (m) { if (seenId[m.id]) return false; seenId[m.id] = true; return true; });
        var seeing = p.visionOnly ? idPattern(p.visionOnly) : null;
        if (seeing) models.forEach(function (m) { if (!seeing.test(m.id)) m.vision = false; });
        return withModelInfo(models).then(function (x) {
          x.models.forEach(function (m) { if (m.name !== m.id) m.name = pageText(p, m.name, MODEL_NAME_MAX); });
          var out = { ok: true, source: url, models: x.models, partial: r.fail ? pageText(p, r.fail, 1000) : null };
          if (x.source) {
            out.infoSource = x.source;
            out.hidden = x.hidden.map(function (m) { return { id: m.id, mode: pageText(p, m.mode, 40) }; });
          }
          return out;
        });
      });
    }
    // What the listing did not say, the gateway's /v1/model/info may: one GET
    // on the same host, after the list. It only fills in - a context the
    // listing stated is kept - and it only turns vision or thinking off when
    // the gateway says false; an absent field keeps the app's default. Any
    // failure leaves the list as it was. Asked only of the gateway preset and
    // of a provider with no preset: the named presets are vendors' own APIs,
    // which serve no such endpoint. Skipped too when the listing already
    // stated every model's context (OpenRouter).
    function withModelInfo(models) {
      var asIs = { models: models };
      if (p.native || (p.preset && p.preset !== "gateway") || !origin ||
          models.every(function (m) { return !!m.context; })) return Promise.resolve(asIs);
      var infoUrl = origin + "/v1/model/info";
      return getJson(infoUrl, base).then(function (r) {
        var info = r.ok ? parseModelInfo(r.text) : null;
        if (!info) return asIs;
        var hidden = [];
        var kept = models.filter(function (m) {
          var e = info[m.id];
          if (e && e.mode && !SESSION_MODES[e.mode]) { hidden.push({ id: m.id, mode: e.mode }); return false; }
          return true;
        }).map(function (m) {
          var e = info[m.id];
          if (!e) return m;
          var c = Object.assign({}, m);
          if (!c.context && e.maxInput !== undefined) c.context = contextModeFor(e.maxInput);
          if (e.vision === false) c.vision = false;
          if (e.reasoning === false) c.thinking = false;
          return c;
        });
        return { models: kept, source: infoUrl, hidden: hidden };
      }).catch(function () { return asIs; }); // e.g. the body cut off by the 15 s abort
    }
    return tryNext(0, 0);
  });

  // True for Claude models whose Messages API requires adaptive thinking instead
  // of budget_tokens (same family/version rule as js/custom_models_gateway.js):
  // Opus/Sonnet 4.6+, Haiku 5+, Fable 5+, Mythos (preview + 5+), bare or
  // gateway-prefixed/dotted.
  function adaptiveClaude(rawId) {
    var s = String(rawId || "").toLowerCase().trim().replace(/\[[12]m\]$/, "");
    var slash = s.lastIndexOf("/");
    if (slash !== -1) s = s.slice(slash + 1);
    var br = /^(?:[a-z0-9-]+\.)?anthropic\.(claude-.*?)(?::\d+)?$/.exec(s);
    if (br) s = br[1];
    s = s.replace(/(claude-[a-z]+-\d{1,2})\.(?=\d)/, "$1-");
    if (/^claude-mythos-preview(?:$|[-@:])/.test(s)) return true;
    var m = /^claude-(haiku|sonnet|opus|fable|mythos)-(\d{1,2})(?!\d)(?:-(\d{1,2})(?!\d))?(?:$|[-@:])/.exec(s);
    if (!m) return false;
    var fam = m[1], maj = parseInt(m[2], 10), min = m[3] ? parseInt(m[3], 10) : 0;
    if (maj < 4) return false;
    if ((fam === "opus" || fam === "sonnet") && maj === 4 && min <= 5) return false;
    if ((fam === "haiku" || fam === "fable" || fam === "mythos") && maj < 5) return false;
    return true;
  }

  // Which of the app's five effort levels a provider accepts for a model:
  // one request with each value, in parallel. What we cannot know from here,
  // the provider's own answer settles. Effort travels with thinking, and a
  // thinking budget is at least 1024 tokens and below max_tokens (strict
  // endpoints refuse anything else), so each is the smallest valid request:
  // max_tokens 1025 - at most about a thousand output tokens per level.
  // Adaptive Claude models reject budget_tokens and are probed with adaptive.
  // For any other a refused form of thinking is followed by the next one: a
  // budget, adaptive, the effort alone - the forwarder's order for the sessions.
  _ipc.handle("cdb-cm:effort-probe", function (ev, providerId, modelId) {
    if (!okSender(ev)) return { ok: false, error: "rejected: unrecognized sender" };
    providerId = cleanString(providerId, 40);
    modelId = cleanString(modelId, 120);
    var cfg = readConfig();
    var p = null;
    cfg.allProviders.forEach(function (x) { if (x.id === providerId) p = x; });
    if (!p) return { ok: false, error: "unknown provider " + providerId };
    if (needsKey(p)) return { ok: false, error: "no API key for provider " + providerId };
    if (!modelId && p.models.length) modelId = p.models[0].id;
    if (!ID_RE.test(modelId)) return { ok: false, error: "add a model first - the probe sends it one minimal request with each level" };
    var headers = probeHeaders(p);
    var claude = adaptiveClaude(modelId);
    // The next form of thinking after a refusal, "" when this one is the answer
    // for the level: a refusal of its value, of the effort alone next to a
    // budget (a session then runs without effort), or about something else.
    function nextForm(form, text, level) {
      if (claude || form === "omit" || !(THINKING_RE.test(text) || EFFORT_RE.test(text))) return "";
      if (EFFORT_RE.test(text) && (/(?:supported|unsupported|invalid) value/i.test(text) || new RegExp("\\b" + level + "\\b", "i").test(text))) return "";
      if (form === "budget") return THINKING_RE.test(text) ? "adaptive" : "";
      return "omit";
    }
    function probe(level, form) {
      var body = { model: modelId, max_tokens: 1025, messages: [{ role: "user", content: "Reply with OK." }], output_config: { effort: level } };
      if (form !== "omit") body.thinking = form === "adaptive" ? { type: "adaptive" } : { type: "enabled", budget_tokens: 1024 };
      var ctl = new AbortController();
      var timer = setTimeout(function () { ctl.abort(); }, 20000);
      return fetchSameOrigin(p.baseUrl + "/v1/messages", { method: "POST", headers: headers, body: probeBody(p, body), signal: ctl.signal })
        .then(function (res) {
          return res.text().then(function (text) {
            clearTimeout(timer);
            if (res.ok) return { level: level, ok: true };
            var next = res.status === 400 || res.status === 403 ? nextForm(form, text, level) : "";
            if (next) return probe(level, next);
            return { level: level, ok: false, status: res.status, error: refusalText(p, text, 200) };
          });
        }, function (e) {
          clearTimeout(timer);
          return { level: level, ok: false, error: failureText(p, e, 20) };
        });
    }
    return Promise.all(EFFORT_ORDER.map(function (level) { return probe(level, claude ? "adaptive" : "budget"); })).then(function (results) {
      var accepted = results.filter(function (r) { return r.ok; }).map(function (r) { return r.level; });
      var rejected = {};
      results.forEach(function (r) { if (!r.ok) rejected[r.level] = (r.status ? "HTTP " + r.status + ": " : "") + r.error; });
      // Every level refused for the same reason is not an effort problem
      // (bad key, wrong URL, unknown model): say so instead of "none".
      if (!accepted.length) {
        var msgs = Object.keys(rejected).map(function (k) { return rejected[k]; });
        var same = msgs.every(function (m) { return m === msgs[0]; });
        return { ok: false, error: same ? msgs[0] : "every level was refused: " + JSON.stringify(rejected) };
      }
      return { ok: true, accepted: accepted, rejected: rejected };
    });
  });

  // The window a model declares here, in tokens: what the CLI compacts at.
  function declaredWindow(m) {
    return m.context === "1m" || m.context === "both" ? 1000000 : (BARE_SIZES[m.context] || 1000000);
  }
  // After a test that succeeded on a keyless or local provider: the context
  // Ollama really runs the tested model with (issue #377). Ollama's default
  // is far below one Code session's request, and a test's tiny request passes
  // regardless, so the page says it next to "answered". The test request has
  // just loaded the model, so /api/ps lists it. Asked through the shared probe
  // (js/ollama_probe.js, globalThis.__cdbOllamaProbe): no key, no custom
  // header, 3 s at most; anything but Ollama's answer leaves the result as it
  // was. A keyed remote provider is never asked.
  function withOllamaContext(p, model, out) {
    if (p.noKey !== true && !loopbackUrl(p.baseUrl)) return out;
    var probe = globalThis.__cdbOllamaProbe;
    if (!probe || typeof probe.probe !== "function") return out;
    return Promise.resolve().then(function () { return probe.probe(p.baseUrl); }).then(function (r) {
      var e = r ? probe.findModel(r.models, model.id) : null;
      if (e) out.ollama = { context: e.context, gpuPercent: e.gpuPercent, window: declaredWindow(model) };
      return out;
    }, function () { return out; });
  }

  // A minimal round trip to the provider with the stored key, so a typo in
  // the URL or the key shows here and not as a failed session. Costs the
  // provider's minimum billable request. max_tokens 16, not 1: some upstreams
  // refuse fewer than 16 output tokens (OpenRouter's meta/muse-spark answers
  // 400 "`max_output_tokens` The number must be `>= 16`") - the floor the
  // gateway applies to the sessions' requests too.
  _ipc.handle("cdb-cm:provider-test", function (ev, providerId) {
    if (!okSender(ev)) return { ok: false, error: "rejected: unrecognized sender" };
    providerId = cleanString(providerId, 40);
    var cfg = readConfig();
    var p = null;
    cfg.allProviders.forEach(function (x) { if (x.id === providerId) p = x; });
    if (!p) return { ok: false, error: "unknown provider " + providerId };
    if (needsKey(p)) return { ok: false, error: "no API key for provider " + providerId };
    if (!p.models.length) return { ok: false, error: "add a model first - the test sends a minimal request to it" };
    var model = p.models[0];
    var body = { model: model.id, max_tokens: 16, messages: [{ role: "user", content: "ping" }] };
    var headers = probeHeaders(p);
    var ctl = new AbortController();
    var timer = setTimeout(function () { ctl.abort(); }, 20000);
    return fetchSameOrigin(p.baseUrl + "/v1/messages", { method: "POST", headers: headers, body: probeBody(p, body), signal: ctl.signal })
      .then(function (res) {
        return res.text().then(function (text) {
          clearTimeout(timer);
          if (res.ok) return withOllamaContext(p, model, { ok: true, status: res.status, model: model.id });
          return { ok: false, status: res.status, error: "HTTP " + res.status + ": " + refusalText(p, text, 300) };
        });
      }, function (e) {
        clearTimeout(timer);
        return { ok: false, error: failureText(p, e, 20) };
      });
  });

  globalThis.__cdbCustomModels = { cliEnv: cliEnv, spawnEnv: spawnEnv, enrichBootstrap: enrichBootstrap, readConfig: readConfig,
    selectionOutcome: selectionOutcome, rememberServerState: rememberServerState, listedIds: listedIds, syncRoutes: syncRoutes,
    agents: agents, appendSystemPrompt: appendSystemPrompt, remoteSpawn: remoteSpawn, modelGuard: modelGuard,
    routingState: routingState, whenRouting: whenRouting, stopGateway: stopGateway, normId: normId, loopbackUrl: loopbackUrl,
    spawnStart: spawnStart, setSwitchoverPending: setSwitchoverPending, switchoverPending: switchoverPending,
    sessionHost: sessionHost, rcGate: rcGate, turnEnded: turnEnded, turnResult: turnResult, rcCommand: rcCommand };

  // The files edited by hand (the .jsonc, a key file's secrets.json) are not
  // written through the panel: watch them so the gateway's routes follow
  // those edits too. One directory watch each, debounced; a watch that cannot
  // be set (unusual filesystem) only costs the live update for hand edits.
  // Started once the feature is configured - a profile that never used it
  // gets no watcher.
  var watching = false;
  function watchForRoutes() {
    if (watching) return;
    watching = true;
    var dirs = [pathFor(""), pathFor(SUBDIR)];
    var names = { "claude-desktop-extra.jsonc": true, "claude-desktop-extra.json": true, "secrets.json": true };
    var timer = null;
    dirs.forEach(function (d) {
      if (!d || !_fs.existsSync(d)) return;
      try {
        var w = _fs.watch(d, { persistent: false }, function (_ev, name) {
          if (!name || !names[String(name)]) return;
          if (timer) clearTimeout(timer);
          timer = setTimeout(function () { timer = null; syncRoutes(); }, 300);
        });
        w.on("error", function () {});
      } catch (e) { log("cannot watch " + d + " for hand edits (" + (e && e.message ? e.message : String(e)) + ")"); }
    });
  }

  // The socket is removed at quit (the gateway unlinks it, a mkdtemp
  // directory of ours goes with it).
  _app.on("will-quit", function () { stopGateway(); });

  setTimeout(function () {
    var c = readConfig();
    var n = 0, types = [];
    c.providers.forEach(function (p) { n += p.models.length; p.models.forEach(function (m) { if (m.agent && m.agentName) types.push(m.agentName); }); });
    removeLeftovers();
    loadAliases();
    // A profile that never used the feature: nothing started, nothing watched.
    // On: the gateway starts here, before the Code tab's first bootstrap.
    if (c.configured) {
      syncRoutes();
      watchForRoutes();
    }
    log("installed (main); " + (c.configured ? n + " model(s) from " + c.providers.length + " provider(s), " +
      (c.enabled ? "on" : "off") + " (source: " + c.source + "), surfaces " + c.surfaces.join(",") +
      (types.length ? ", sub-agent types " + types.join(",") : ", no sub-agent type") +
      (c.subagentModel ? ", sub-agent default " + c.subagentModel : "") + (c.announce ? "" : ", system-prompt line off")
      : "no customModels.providers configured - feature idle"));
  }, 0);
})();
