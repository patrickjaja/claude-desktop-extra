#!/usr/bin/env node
/*
 * test-custom-models-main.mjs - the main-process half of the custom models
 * feature. A clean patch run says nothing about how the config is merged,
 * what the bootstrap patch looks like or what reaches the CLI's environment,
 * so this suite runs the real module with electron shimmed and a temporary
 * profile dir, and drives the CDP Fetch flow with a fake webContents.
 */
import { readFileSync, mkdtempSync, writeFileSync, rmSync, existsSync, statSync, mkdirSync, chmodSync, lstatSync, symlinkSync, readdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import vm from "node:vm";
import Module from "node:module";
import { checkSettingsWriter } from "../lib/settings-writer.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
// A short, fixed temp root: under a long $TMPDIR the sockets these tests
// create would pass the 100-byte limit and the suite would test the limit,
// not the feature.
const TMP = "/tmp";
const tmpdir = () => TMP;
// Every temp directory a load() makes for its fake home is removed at exit.
const homes = [];
process.on("exit", () => { for (const h of homes) { try { rmSync(h, { recursive: true, force: true }); } catch (e) {} } });
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log("  ok   " + n); }
  else { fail++; console.log("  FAIL " + n); } };
// A failed check must not stop the run: an async throw becomes one FAIL.
async function throws(fn, re) {
  try { await fn(); return false; } catch (e) { return !re || re.test(String(e && e.message)); }
}

// The base URL the fake gateway hands out: deliberately not http://localhost,
// so nothing in main may assume it (main copies whatever env() returns).
const GW_URL = "http://cm-gateway.invalid";
// A stand-in for js/custom_models_gateway.js with the module's shape:
// listens on start() unless told to fail, refuses a socket path over 100
// bytes (as the real one does), follows `transport`, and records what main
// hands it.
//   mode "ok" (default) | "fail" | "slow" (start settles after 60 ms) |
//        "noProxyThrows" | "placeholder" (the build's module file) | "none"
function fakeGateway(sandbox, mode) {
  return Object.freeze({ create: (o) => {
    const rec = { opts: o, started: 0, stopped: 0, listening: false, error: "" };
    sandbox.__gws.push(rec);
    const tcp = o.transport ? o.transport === "tcp" : o.platform === "win32";
    const sock = !tcp && o.socketDir ? o.socketDir + "/gw-0123456789ab.sock" : null;
    rec.sock = sock;
    rec.tcp = tcp;
    return {
      start: () => {
        rec.started++;
        if (mode === "fail") { rec.error = "listen EACCES"; return Promise.reject(new Error(rec.error)); }
        if (!tcp && Buffer.byteLength(sock) > 100) { rec.error = "socket path over 100 bytes"; return Promise.reject(new Error(rec.error)); }
        if (mode === "slow") return new Promise((res) => setTimeout(() => { rec.listening = true; res(); }, 60));
        if (mode === "hang") return new Promise(() => {});
        rec.listening = true;
        return Promise.resolve();
      },
      stop: () => { rec.stopped++; rec.listening = false; return Promise.resolve(); },
      state: () => ({ listening: rec.listening, error: rec.error || null }),
      env: () => !rec.listening ? {} : tcp
        ? { ANTHROPIC_BASE_URL: "http://127.0.0.1:4555/s3cr3t", _CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL: "1" }
        : { ANTHROPIC_UNIX_SOCKET: sock, ANTHROPIC_BASE_URL: GW_URL, _CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL: "1" },
      noProxy: () => { if (mode === "noProxyThrows") throw new Error("noProxy exploded"); return tcp && rec.listening ? "127.0.0.1" : ""; }
    };
  } });
}
const GATEWAY_VARS = ["ANTHROPIC_UNIX_SOCKET", "ANTHROPIC_BASE_URL", "_CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL"];
const SLOT_VARS = ["CLAUDE_CODE_SUBAGENT_MODEL", "ANTHROPIC_SMALL_FAST_MODEL", "CLAUDE_CODE_MAX_CONTEXT_TOKENS"];
const realOs = Module.createRequire(import.meta.url)("os");

// Runs the module; returns the IPC handlers, the global it exports, the
// web-contents-created listener and the diag lines it logged. The module's
// home directory is a private temp one (the CLI's settings.json it reads),
// never the user's.
function load(profileDir, env, opts) {
  opts = opts || {};
  const home = opts.home || mkdtempSync(join(TMP, "cdb-cm-home-"));
  if (!opts.home) homes.push(home);
  const osMod = Object.assign({}, realOs, { homedir: () => home, tmpdir: () => opts.tmp || TMP });
  const handlers = {};
  const appListeners = {};
  const diag = [];
  const electron = {
    app: {
      getPath: () => { if (profileDir === null) throw new Error("no app"); return profileDir; },
      on: (ev, fn) => { appListeners[ev] = fn; }
    },
    ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; } }
  };
  const src = readFileSync(join(ROOT, "js/custom_models_main.js"), "utf8");
  const sandbox = { require: (m) => (m === "electron" ? electron
      : (opts.modules && opts.modules[m]) || (m === "os" ? osMod : Module.createRequire(import.meta.url)(m))),
    process: { platform: opts.platform || "linux", env: env || {}, pid: process.pid, getuid: () => process.getuid() }, console, setTimeout, clearTimeout, Buffer, URL, AbortController,
    fetch: (url, init) => { sandbox.__fetchCalls.push({ url, init }); return sandbox.__fetchImpl(url, init); } };
  sandbox.__fetchCalls = [];
  sandbox.__fetchImpl = () => Promise.resolve(new Response(JSON.stringify({ id: "msg" }), { status: 200 }));
  sandbox.globalThis = sandbox;
  // lateDiag: the sink appears only at "ready" (as in the app); until then
  // the module must queue its lines. ready() defines it and fires "ready".
  let readyResolve = null;
  if (opts.lateDiag) electron.app.whenReady = () => new Promise((r) => { readyResolve = r; });
  else sandbox.__cdbDiag = (l) => diag.push(l);
  sandbox.__gws = [];
  const ctx = vm.createContext(sandbox);
  vm.runInContext(readFileSync(join(ROOT, "js/sender_guard.js"), "utf8"), ctx);
  // The shared Ollama probe (js/ollama_probe.js), emitted by the core patch in
  // the app: only when asked, so the suites that count fetch calls see none.
  if (opts.ollamaProbe) vm.runInContext(readFileSync(join(ROOT, "js/ollama_probe.js"), "utf8"), ctx);
  if (opts.gateway === "placeholder") vm.runInContext(readFileSync(join(ROOT, "js/custom_models_gateway.js"), "utf8"), ctx);
  else if (opts.gateway !== "none") sandbox.__cdbCmGateway = fakeGateway(sandbox, opts.gateway);
  vm.runInContext(src, ctx);
  const ready = () => { sandbox.__cdbDiag = (l) => diag.push(l); if (readyResolve) readyResolve(); };
  return { h: handlers, api: sandbox.__cdbCustomModels, on: appListeners, diag, sandbox, home, ready };
}
// What a local Code session's CLI is spawned with: the env upstream builds
// (base + sub-patch B's awaited cliEnv()), copied by the SDK's query() and
// handed to spawnEnv() (sub-patch E) with the query's options. `extra` lands
// in the env between B and E (what upstream adds after buildSessionEnv's
// start, e.g. its settings gateway).
async function spawned(api, base, extra, opts) {
  base = Object.assign({ PATH: "/usr/bin", ANTHROPIC_BASE_URL: "https://api.anthropic.com" }, base);
  const sessionEnv = Object.assign({}, base, await api.cliEnv(base), extra);
  return api.spawnEnv(Object.assign({}, sessionEnv), opts || { model: "claude-opus-5" });
}
// The gateway variables the latest fake gateway hands out.
const gwEnvOf = (sandbox) => sandbox.__gws[sandbox.__gws.length - 1].env || null;
const routedTo = (env, sandbox) => {
  const g = sandbox.__gws[sandbox.__gws.length - 1];
  return !!g && (g.tcp ? env.ANTHROPIC_BASE_URL === "http://127.0.0.1:4555/s3cr3t"
    : env.ANTHROPIC_UNIX_SOCKET === g.sock && env.ANTHROPIC_BASE_URL === GW_URL) && env._CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL === "1";
};
// The slots ride only with the gateway's variables.
const slotsOnlyWithGateway = (env) => !SLOT_VARS.some((k) => k in env) || ("ANTHROPIC_BASE_URL" in env && env._CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL === "1");
// The SDK query's transport of a local Code session (sub-patch C passes it).
async function local(api) { return { options: { env: await spawned(api) } }; }
// The routes the gateway reads per request (what main handed it).
function gwRoutes(sandbox) {
  const g = sandbox.__gws;
  if (!g.length) throw new Error("no gateway was created");
  return JSON.parse(JSON.stringify(g[g.length - 1].opts.getRoutes()));
}
const hasOurs = (env) => Object.keys(env).some((k) => /^CDB_CUSTOM_MODELS|^BUN_OPTIONS$/.test(k));

function sender(url) { return { sender: { getURL: () => url, isDestroyed: () => false } }; }
const okSenderEv = sender("https://claude.ai/code");
// Community features are off by default: a test that wants the feature on
// says so the way the switch does, in the .json (merged with what is there).
function switchOn(dir) {
  const p = join(dir, "claude-desktop-extra.json");
  const cur = existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : {};
  cur.customModels = Object.assign({}, cur.customModels, { enabled: true });
  writeFileSync(p, JSON.stringify(cur, null, 2) + "\n");
}

const PROVIDERS = `{
  // hand-owned config
  "customModels": {
    "providers": [{
      "id": "deepseek",
      "baseUrl": "https://api.deepseek.com/anthropic/",
      "apiKey": "sk-test-1234567890",
      "webSearch": "deepseek-flash",
      "models": [
        { "id": "deepseek-flash", "name": "DeepSeek Flash", "description": "V4.1 Flash", "context1m": true },
        { "id": "deepseek-pro", "thinking": false, "vision": false, "webSearch": false, "badge": "slow" }
      ]
    }]
  }
}
`;

// The live shape of 2026-09-13 (French locale): the desktop Code tab is the
// `ccd` surface, labels are localised server-side, the default effort wears a
// badge, max carries a tooltip.
const OPUS_THINKING = {
  type: "effort",
  description: "Un effort plus élevé signifie des réponses plus approfondies.",
  effort_options: [
    { id: "low", name: "Faible" }, { id: "medium", name: "Moyen" },
    { id: "high", name: "Élevé", badge: { message: "Par défaut", variant: "neutral" } },
    { id: "xhigh", name: "Extra" },
    { id: "max", name: "Max", tooltip: { content: "Peut utiliser un nombre excessif de jetons." } },
    { id: "ultracode", name: "Ultracode" }
  ]
};
function bootstrap() {
  return {
    account: { x: 1 },
    claude_ai_available_models: { models: [{ model_id: "claude-opus-5", minimum_tier: "pro" }] },
    model_selector_config: [
      { id: "cowork", models: [{ id: "claude-opus-5", name: "Opus 5", section: "main",
        thinking: Object.assign({}, OPUS_THINKING, { type: "effort_and_mode", mode_options: [{ id: "auto", name: "Réflexion" }, { id: "off", name: "Désactivé" }] }) }] },
      { id: "ccd", settings_vocabulary: { effort_level: { low: 1 } }, models: [
        { id: "claude-opus-5", name: "Opus 5", short_name: "Opus", section: "main",
          capabilities: { compass: true, gsuite_tools: true, mm_images: true, mm_pdf: true, web_search: true },
          thinking: OPUS_THINKING, quick_select: true },
        { id: "claude-haiku-4-5-20251001", name: "Haiku 4.5", short_name: "Haiku", section: "main", thinking: { type: "none" }, quick_select: true },
        { id: "claude-opus-4-8", name: "Opus 4.8", short_name: "Opus", section: "overflow", thinking: OPUS_THINKING }
      ] },
      // The logical Code surface: what the session logic reads (effort
      // options, available ids) and what the page persists state for.
      { id: "code", models: [
        { id: "claude-opus-5", name: "Opus 5", section: "main", thinking: OPUS_THINKING },
        { id: "claude-haiku-4-5-20251001", name: "Haiku 4.5", section: "main", thinking: { type: "none" } }
      ] },
      { id: "chat", models: [{ id: "claude-opus-5", name: "Opus 5" }] }
    ],
    model_selector_state: [{ id: "ccd", model: "claude-opus-5" }, { id: "code", model: "claude-opus-5" }]
  };
}

// --- config: nothing configured ---------------------------------------------
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  const { h, api } = load(dir);
  ok(typeof h["cdb-cm:pref-read"] === "function", "registers cdb-cm:pref-read");
  ok(typeof h["cdb-cm:pref-set"] === "function", "registers cdb-cm:pref-set");
  const r = await h["cdb-cm:pref-read"](okSenderEv);
  ok(r.ok === true && r.enabled === false && r.configured === false && r.source === "default",
     "no config: off, not configured");
  const set = await h["cdb-cm:pref-set"](okSenderEv, true);
  ok(set.ok === false && /no custom model/.test(set.error), "cannot switch on with nothing to list");
  ok(!existsSync(join(dir, "claude-desktop-extra.json")), "a refused switch-on writes nothing");
  ok(JSON.stringify(await api.cliEnv()) === "{}", "cliEnv() is {} when nothing is configured");
  ok(api.enrichBootstrap(bootstrap(), null) === null, "enrichBootstrap is a no-op without config");
  rmSync(dir, { recursive: true, force: true });
}

// --- config: providers in the .jsonc, switch in the .json ---------------------
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS);
  writeFileSync(join(dir, "claude-desktop-extra.json"), '{\n  "someOtherExtra": "keep"\n}\n');
  const { h, api, diag } = load(dir);
  const r = await h["cdb-cm:pref-read"](okSenderEv);
  ok(r.ok === true && r.enabled === false && r.configured === true && r.source === "default",
     "providers with no enabled flag: off by default, like every community feature");
  ok(JSON.stringify(await api.cliEnv()) === "{}" && api.enrichBootstrap(bootstrap(), api.readConfig().enabled ? api.readConfig() : null) === null,
     "configured but never switched on: no CLI env, no bootstrap patch");
  const on = await h["cdb-cm:pref-set"](okSenderEv, true);
  ok(on.ok === true && on.enabled === true && on.source === "json", "pref-set(true) turns it on via the .json");
  ok(r.models === 2 && r.providers.length === 1 && r.providers[0].id === "deepseek" && r.providers[0].keyOk === true,
     "the summary counts 2 models from provider deepseek with a key");
  ok(JSON.stringify(r.surfaces) === '["ccd","code"]', "surfaces default to ccd and code - the two the desktop Code tab reads");

  const cfg = api.readConfig();
  ok(cfg.providers[0].baseUrl === "https://api.deepseek.com/anthropic", "baseUrl loses its trailing slash");
  ok(cfg.providers[0].models[0].alias === "claude-deepseek-flash", "ids are exposed to the CLI as claude-<id>");
  ok(cfg.providers[0].models[1].thinking === false && cfg.providers[0].models[1].vision === false,
     "thinking:false and vision:false are honoured");

  // The switch writes the .json only, under customModels.enabled, and every
  // other key survives.
  const off = await h["cdb-cm:pref-set"](okSenderEv, false);
  ok(off.ok === true && off.enabled === false && off.source === "json", "pref-set(false) turns it off via the .json");
  const onDisk = JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8"));
  ok(onDisk.customModels && onDisk.customModels.enabled === false && onDisk.someOtherExtra === "keep",
     "the .json carries customModels.enabled=false and keeps the other keys");
  ok(JSON.stringify(await api.cliEnv()) === "{}", "cliEnv() is {} while switched off");
  ok(api.enrichBootstrap(bootstrap(), null) === null, "no bootstrap patch while switched off");
  const back = await h["cdb-cm:pref-set"](okSenderEv, true);
  ok(back.ok === true && back.enabled === true, "pref-set(true) turns it back on");
  await new Promise((r) => setTimeout(r, 5));
  ok(diag.some((l) => /\[custom-models\] installed \(main\); 2 model\(s\) from 1 provider\(s\), on \(source: json\), surfaces ccd,code/.test(l)),
     "the deferred install line goes through __cdbDiag: " + diag.filter((l) => /installed/.test(l)).join(" | "));
  rmSync(dir, { recursive: true, force: true });
}

// --- config: enabled in the .jsonc locks the switch ---------------------------
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"),
    PROVIDERS.replace('"providers"', '"enabled": false,\n    "providers"'));
  const jsonPath = join(dir, "claude-desktop-extra.json");
  writeFileSync(jsonPath, '{\n  "customModels": { "enabled": true }\n}\n');
  const { h } = load(dir);
  const r = await h["cdb-cm:pref-read"](okSenderEv);
  ok(r.enabled === false && r.lockedByJsonc === true && r.source === "jsonc-locked",
     "the .jsonc's enabled wins over the .json's and reports locked");
  const set = await h["cdb-cm:pref-set"](okSenderEv, true);
  ok(set.ok === false && /claude-desktop-extra\.jsonc/.test(set.error), "pref-set refuses while locked");
  ok(readFileSync(jsonPath, "utf8") === '{\n  "customModels": { "enabled": true }\n}\n',
     "a refused pref-set does not touch the .json");
  rmSync(dir, { recursive: true, force: true });
}

// --- config: key sources and invalid entries ----------------------------------
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  writeFileSync(join(dir, "ds.key"), "sk-from-file-123456\n");
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), JSON.stringify({ customModels: { providers: [
    { id: "a", baseUrl: "https://a.example/v1", apiKeyFile: join(dir, "ds.key"), models: [{ id: "m1" }] },
    { id: "b", baseUrl: "https://b.example", apiKeyEnv: "CDB_TEST_KEY", models: [{ id: "m2" }, { id: "m1" }, { id: "m2" }] },
    { id: "c", baseUrl: "not a url", apiKey: "sk-xxxxxxxxxx", models: [{ id: "m3" }] },
    { id: "d", baseUrl: "https://d.example", apiKey: "sk-xxxxxxxxxx", models: [{ id: "bad id" }, { id: 42 }] },
    "junk"
  ] } }));
  const { api, diag } = load(dir, { CDB_TEST_KEY: "sk-from-env-123456" });
  const cfg = api.readConfig();
  ok(cfg.providers.length === 2, "providers without a usable baseUrl or model are dropped (" + cfg.providers.length + ")");
  ok(cfg.providers[0].apiKey === "sk-from-file-123456", "apiKeyFile is read and trimmed");
  ok(cfg.providers[1].apiKey === "sk-from-env-123456", "apiKeyEnv is read from the app's environment");
  ok(cfg.providers[0].models.map((m) => m.alias + "=" + m.name).join(",") === "claude-a-m1=m1 (a)" &&
     cfg.providers[1].models.map((m) => m.alias + "=" + m.name).join(",") === "claude-m2=m2,claude-b-m1=m1 (b)",
     "a model id two providers list is listed under each provider, the one listed once keeps its name: " +
     cfg.providers.map((p) => p.models.map((m) => m.alias).join("+")).join(" | "));
  await new Promise((r) => setTimeout(r, 5));
  ok(diag.some((l) => /provider b: model id m2 listed twice - keeping the first/.test(l)),
     "a model id one provider lists twice keeps the first occurrence only");
  ok(diag.some((l) => /provider c: baseUrl/.test(l)), "a bad baseUrl is logged once: " + diag.filter((l) => /config:/.test(l)).length);
  ok(diag.some((l) => /provider d: models\[0\]/.test(l)), "a bad model id is logged");
  rmSync(dir, { recursive: true, force: true });
}

// --- bootstrap enrichment -----------------------------------------------------
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS);
  switchOn(dir);
  const { api, h } = load(dir);
  const cfg = api.readConfig();
  const boot = bootstrap();
  const out = api.enrichBootstrap(boot, cfg);
  ok(out === boot, "enrichBootstrap returns the same object, patched in place");
  const ccd = out.model_selector_config.find((s) => s.id === "ccd").models;
  const code = out.model_selector_config.find((s) => s.id === "code").models;
  const cowork = out.model_selector_config.find((s) => s.id === "cowork").models;
  ok(cowork.length === 1, "surfaces not configured (cowork) are untouched");
  ok(ccd.length === 6, "ccd gets 3 entries: flash, flash[1m], pro (" + ccd.length + ")");
  ok(code.length === 5 && code.slice(2).map((e) => e.id).join(",") === "claude-deepseek-flash,claude-deepseek-flash[1m],claude-deepseek-pro[1m]",
     "the code surface - the one the effort menu and the available ids are read from - gets the same entries");
  ok(code[2].thinking.effort_options.length === 5 && code[2].thinking.effort_options[2].name === "Élevé",
     "with the effort menu borrowed from that surface's own Opus entry");
  ok(ccd[0].id === "claude-opus-5" && ccd[2].id === "claude-opus-4-8", "Anthropic's entries stay first and unchanged");
  const flash = ccd[3], flash1m = ccd[4], pro = ccd[5];
  ok(flash.id === "claude-deepseek-flash" && flash.name === "DeepSeek Flash" && flash.short_name === "DeepSeek Flash" &&
     flash.description === "V4.1 Flash", "the entry carries the configured name, short name and description");
  ok(flash.section === "main" && flash.quick_select === true, "listed in the main section with quick select, like Anthropic's current models");
  ok(flash.capabilities && flash.capabilities.mm_images === true && flash.capabilities.mm_pdf === false &&
     flash.capabilities.web_search === true, "capabilities: images from vision, no pdf, web search on");
  ok(pro.capabilities.web_search === false, "webSearch:false reaches the picker's capabilities");
  ok(flash.thinking.type === "effort" && flash.thinking.effort_options.map((o) => o.id).join(",") === "low,medium,high,xhigh,max",
     "thinking is type effort with the five levels (no ultracode)");
  const three = JSON.parse(JSON.stringify(cfg));
  three.providers[0].models[0].effort = ["low", "high", "max"]; delete three.providers[0].models[0].effortDefault;
  const b3 = api.enrichBootstrap(bootstrap(), three).model_selector_config.find((s) => s.id === "ccd").models[3];
  ok(b3.thinking.effort_options.map((o) => o.id).join(",") === "low,high,max" && b3.thinking.effort_options[2].recommended === true &&
     b3.thinking.effort_options[2].name === "Max", "a three-level model offers exactly those, the highest as the (localised) default");
  ok(flash.thinking.effort_options.map((o) => o.name).join(",") === "Faible,Moyen,Élevé,Extra,Max",
     "effort labels are borrowed from the surface's own (localised) Opus entry");
  ok(flash.thinking.description === OPUS_THINKING.description, "so is the effort description");
  const rec = flash.thinking.effort_options.filter((o) => o.recommended === true);
  ok(rec.length === 1 && rec[0].id === "xhigh" && rec[0].badge && rec[0].badge.message === "Par défaut",
     "xhigh is the recommended effort and wears the surface's own Default badge");
  ok(!flash.thinking.effort_options[2].badge, "the badge is not left on high as well");
  ok(flash.thinking.effort_options[4].tooltip && /excessif/.test(flash.thinking.effort_options[4].tooltip.content),
     "max keeps the surface's tooltip");
  ok(!("mode_options" in flash.thinking), "no mode options on a surface whose menu has none (ccd)");
  ok(flash1m.id === "claude-deepseek-flash[1m]" && flash1m.supports_1m_context === true &&
     flash1m.description === "1M context window", "context1m:true (first-release spelling) = both: adds the [1m] twin in upstream's 3p shape");
  ok(cfg.providers[0].models[0].context === "both" && cfg.providers[0].models[1].context === "1m" &&
     cfg.providers[0].context === "1m", "context: both from context1m, 1M when nothing says otherwise");
  // "1m": the model is listed under its [1m] spelling only - the only id the
  // CLI reads as a 1M window - and under its plain name.
  const one = JSON.parse(JSON.stringify(cfg));
  one.providers[0].models[0].context = "1m";
  const c1 = api.enrichBootstrap(bootstrap(), one).model_selector_config.find((s) => s.id === "ccd").models;
  ok(c1.length === 5 && c1[3].id === "claude-deepseek-flash[1m]" && c1[3].name === "DeepSeek Flash" &&
     !("supports_1m_context" in c1[3]) && c1[3].description === "V4.1 Flash" && c1[4].id === "claude-deepseek-pro[1m]",
     "context 1m: one entry, claude-<id>[1m], plain name, no 1M suffix flag: " + c1.map((e) => e.id).join(","));
  ok(JSON.stringify(api.listedIds(one.providers[0].models[0])) === '["claude-deepseek-flash[1m]"]' &&
     JSON.stringify(api.listedIds(cfg.providers[0].models[0])) === '["claude-deepseek-flash","claude-deepseek-flash[1m]"]' &&
     JSON.stringify(api.listedIds(cfg.providers[0].models[1])) === '["claude-deepseek-pro[1m]"]', "listedIds follows the context mode");
  ok(pro.id === "claude-deepseek-pro[1m]" && pro.thinking.type === "none" && pro.capabilities.mm_images === false &&
     pro.badge && pro.badge.message === "slow", "thinking:false is type none; vision:false drops images; badge is neutral");
  ok(JSON.stringify(out.model_selector_state) === JSON.stringify(bootstrap().model_selector_state) &&
     JSON.stringify(out.claude_ai_available_models) === JSON.stringify(bootstrap().claude_ai_available_models),
     "model_selector_state and claude_ai_available_models are not touched");
  ok(api.enrichBootstrap(out, cfg) === null, "a second pass finds every entry present and changes nothing");
  ok(api.enrichBootstrap({ account: {} }, cfg) === null, "a response without model_selector_config is left alone");
  api.rememberServerState(bootstrap(), cfg);
  const cr = await h["cdb-cm:config-read"](okSenderEv);
  ok(cr.anthropicModels.map((m) => m.id).join(",") === "claude-opus-5,claude-haiku-4-5-20251001,claude-opus-4-8",
     "the Anthropic models of the ccd surface are remembered for the web-search select: " + cr.anthropicModels.map((m) => m.id).join(","));
  const bad = await h["cdb-cm:websearch-set"](okSenderEv, "claude-nope-9");
  ok(bad.ok === false && /not one of the Anthropic models/.test(bad.error), "an Anthropic id the picker does not list is refused once a bootstrap was seen");

  // A surface whose menu carries mode options (cowork) gets effort_and_mode
  // with those options copied; a surface with no template falls back to
  // English labels; an overflow section is honoured.
  const cfg2 = JSON.parse(JSON.stringify(cfg));
  cfg2.surfaces = ["cowork", "chat"];
  cfg2.providers[0].models[0].section = "overflow";
  const out2 = api.enrichBootstrap(bootstrap(), cfg2);
  const cw = out2.model_selector_config.find((s) => s.id === "cowork").models[1];
  ok(cw.thinking.type === "effort_and_mode" && cw.thinking.mode_options.map((o) => o.id).join(",") === "auto,off" &&
     cw.thinking.mode_options[0].name === "Réflexion", "a surface with mode options: effort_and_mode, options copied");
  ok(cw.section === "overflow" && !("quick_select" in cw), "section overflow: no quick select");
  const ch = out2.model_selector_config.find((s) => s.id === "chat").models[1];
  ok(ch.thinking.effort_options.map((o) => o.name).join(",") === "Low,Medium,High,Extra,Max" &&
     ch.thinking.effort_options[3].badge.message === "Default", "no template on the surface: English fallback labels");
  rmSync(dir, { recursive: true, force: true });
}

// --- CLI environment: the marker (B), the gateway's variables (E) -------------
// Upstream reads the session env it builds (buildSessionEnv, sub-patch B's
// site) for "talks to its own endpoint" and holds Code Mode back on it. So B
// adds only a marker; the gateway's three variables enter the SDK's own copy
// made in query() (sub-patch E, spawnEnv()), and only a marked copy.
const SLOTS_CFG = (dir) => {
  const p = join(dir, "claude-desktop-extra.jsonc");
  writeFileSync(p, PROVIDERS.replace('"providers"', '"smallFastModel": "deepseek-flash",\n    "subagentModel": "deepseek-flash",\n    "providers"'));
};
{
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS);
  switchOn(dir);
  const { api, sandbox, diag } = load(dir, { BUN_OPTIONS: "--smol" });
  const base = { PATH: "/usr/bin", ANTHROPIC_BASE_URL: "https://api.anthropic.com", CLAUDE_CODE_OAUTH_TOKEN: "t" };
  // Called synchronously at load, before the deferred start: B waits for the
  // start it triggers, so the first session after the app starts is routed.
  const pending = api.cliEnv(base);
  ok(typeof pending.then === "function", "cliEnv() (sub-patch B, awaited) returns a promise while the feature is on");
  const marked = await pending;
  ok(JSON.stringify(marked) === '{"CDB_CUSTOM_MODELS_SESSION":"1"}',
     "cliEnv() adds only the session marker: " + JSON.stringify(marked));
  ok(!GATEWAY_VARS.some((k) => k in marked) && !("BUN_OPTIONS" in marked) && !Object.keys(marked).some((k) => /^CDB_CUSTOM_MODELS_(JSON|ROUTES|LOG|DEBUG)$/.test(k)),
     "so the env upstream evaluates (routeHeldBack...) never carries the gateway's variables, BUN_OPTIONS or the old CDB_CUSTOM_MODELS_* family");
  ok(sandbox.__gws.length === 1 && sandbox.__gws[0].listening === true, "by the time B resumes, the gateway (started by that first session) listens");
  const copy = Object.assign({}, base, marked);
  const out = api.spawnEnv(copy, { model: "claude-deepseek-flash" });
  ok(out === copy, "spawnEnv() (sub-patch E) returns the very copy it was handed");
  ok(routedTo(out, sandbox), "the spawn copy gets exactly what the gateway's env() returns (not an assumed address): " + GATEWAY_VARS.map((k) => k + "=" + out[k]).join(" "));
  ok(!("CDB_CUSTOM_MODELS_SESSION" in out) && !hasOurs(out), "the marker goes, and no BUN_OPTIONS / CDB_CUSTOM_MODELS_* reaches the CLI");
  ok(out.PATH === "/usr/bin" && out.CLAUDE_CODE_OAUTH_TOKEN === "t", "the rest of the session env is kept");
  ok(!JSON.stringify(out).includes("sk-test-1234567890"), "no provider key in the CLI's environment");
  ok(diag.some((l) => /\[custom-models\] spawn: routed through the local forwarder/.test(l)), "the routed spawn is one log line");
  // Every other query (Cowork, Dispatch, a helper) on an Anthropic model is left exactly as it is.
  const cowork = { PATH: "/usr/bin", CLAUDE_CODE_OAUTH_TOKEN: "t", ANTHROPIC_BASE_URL: "https://api.anthropic.com" };
  const coworkCopy = Object.assign({}, cowork);
  ok(api.spawnEnv(coworkCopy, { model: "claude-opus-5" }) === coworkCopy && JSON.stringify(coworkCopy) === JSON.stringify(cowork),
     "an env without the marker on a Claude model is not touched, even while on");
  ok(api.spawnEnv(undefined) === undefined && api.spawnEnv(null) === null, "a missing env is handed back as is");
  // The gateway options as main sets them.
  const o = sandbox.__gws[0].opts;
  ok(o.upstream === undefined && o.platform === "linux" && o.debug === false && o.selftest === undefined && o.transport === undefined &&
     typeof o.log === "function" && typeof o.env === "function" && o.socketDir.startsWith("/"),
     "create() keeps the gateway's own upstream and transport, gets the platform, an absolute socket dir, debug off, no selftest");
  o.log("routed claude-deepseek-flash -> deepseek");
  const usage = readFileSync(join(dir, "logs", "custom-models.log"), "utf8");
  ok(/^\d{4}-\d\d-\d\dT[\d:.]+Z \[\d+\] routed claude-deepseek-flash -> deepseek\n$/.test(usage),
     "the gateway's lines land in logs/custom-models.log, timestamped as that file always was: " + JSON.stringify(usage));
  ok(o.getRoutes().providers[0].apiKey === "sk-test-1234567890" && o.getRoutes().providers[0].baseUrl === "https://api.deepseek.com/anthropic" &&
     o.getRoutes().webSearch === "claude-deepseek-flash" && o.getRoutes().providers[0].models[1].thinking === false &&
     !("name" in o.getRoutes().providers[0].models[0]),
     "getRoutes() hands the gateway the resolved routes WITH the key, from memory (no picker-only fields)");
  // The forward hop uses the proxy / CA settings upstream wrote into the session env.
  const withProxy = await spawned(api, { HTTPS_PROXY: "http://proxy.corp:3128", NO_PROXY: "corp", NODE_EXTRA_CA_CERTS: "/etc/ca.pem" });
  ok(routedTo(withProxy, sandbox) && o.env().HTTPS_PROXY === "http://proxy.corp:3128" && o.env().NO_PROXY === "corp" &&
     o.env().NODE_EXTRA_CA_CERTS === "/etc/ca.pem", "the gateway's env() option returns the proxy / CA variables of the last routed session");
  await spawned(api, { CLAUDE_CODE_CERT_STORE: "system", NODE_USE_SYSTEM_CA: "1" });
  ok(o.env().CLAUDE_CODE_CERT_STORE === "system" && o.env().NODE_USE_SYSTEM_CA === "1",
     "CLAUDE_CODE_CERT_STORE and NODE_USE_SYSTEM_CA of the session reach the gateway (its certificate sources)");
  ok(!existsSync(join(dir, "custom-models", "preload.js")) && !existsSync(join(dir, "custom-models", "routes.json")),
     "nothing is written for the CLI any more: no preload.js, no routes.json");
  // A log helper that throws never makes query() throw (finding 9).
  sandbox.__cdbDiag = () => { throw new Error("log exploded"); };
  let viaThrowingLog = null;
  const crashed = await throws(async () => { viaThrowingLog = await spawned(api); });
  ok(!crashed && viaThrowingLog && routedTo(viaThrowingLog, sandbox), "a throwing log helper: the spawn still succeeds, routed");
  sandbox.__cdbDiag = (l) => diag.push(l);
  rmSync(dir, { recursive: true, force: true });
}
{
  // The additions are built first and assigned in one step: a gateway call
  // that throws half-way leaves the copy untouched and unrouted (finding 9).
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  SLOTS_CFG(dir);
  switchOn(dir);
  const { api, sandbox } = load(dir, {}, { gateway: "noProxyThrows" });
  const out = await spawned(api);
  ok(!GATEWAY_VARS.slice(0, 1).concat(GATEWAY_VARS.slice(2)).some((k) => k in out) && out.ANTHROPIC_BASE_URL === "https://api.anthropic.com" &&
     !SLOT_VARS.some((k) => k in out) && api.agents(undefined, { options: { env: out } }) === undefined,
     "a throw while building the additions: nothing of ours is assigned, the session is not routed");
  ok(await throws(() => spawned(api, {}, {}, { model: "claude-deepseek-flash" }), /cannot run in this session/),
     "and a session on a custom model is refused instead");
  void sandbox;
  rmSync(dir, { recursive: true, force: true });
}

// --- switched off (or never configured): silent, byte-identical ----------------------
{
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS);
  const { api, sandbox, diag } = load(dir);
  await settle();
  const base = { PATH: "/usr/bin", ANTHROPIC_BASE_URL: "https://api.anthropic.com", CLAUDE_CODE_SUBAGENT_MODEL: "claude-sonnet-9" };
  ok(JSON.stringify(await api.cliEnv(base)) === "{}", "off: cliEnv() is {}");
  const out = await spawned(api, base);
  ok(JSON.stringify(out) === JSON.stringify(Object.assign({ PATH: "/usr/bin", ANTHROPIC_BASE_URL: "https://api.anthropic.com" }, base)),
     "off: the spawned env is exactly the one upstream built");
  ok(sandbox.__gws.length === 0, "off: no gateway is ever created");
  ok(JSON.stringify(api.routingState()) === '{"ok":false,"reason":""}', "off: routing state ok:false with no reason to show");
  ok(!diag.some((l) => /spawn:/.test(l)), "off: the SDK hook writes no log line (finding 7)");
  rmSync(dir, { recursive: true, force: true });
}
{
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  const { api, diag } = load(dir);
  const e = { PATH: "/usr/bin" };
  ok(api.spawnEnv(e, { model: "claude-opus-5" }) === e && JSON.stringify(e) === '{"PATH":"/usr/bin"}' && !diag.some((l) => /spawn:/.test(l)),
     "never configured: the SDK hook returns the very same object, silently");
  ok(api.spawnEnv(e, { model: "claude-anything-9" }) === e && !diag.length, "never configured: any claude-* id passes, nothing logged");
  api.remoteSpawn({ env: { PATH: "x" } });
  ok(!diag.some((l) => /remote session/.test(l)), "never configured: an SSH session's spawn writes no log line (finding 6)");
  rmSync(dir, { recursive: true, force: true });
}

// --- fail closed: a session on a custom model that is NOT routed is refused ----------
{
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  SLOTS_CFG(dir);
  switchOn(dir);
  const { api, sandbox, diag, on } = load(dir, {}, { gateway: "slow" });
  // A spawn made synchronously at load, before the gateway listens (a
  // scheduled task, a resumed session): no B wait in between.
  const early = Object.assign({ PATH: "/usr/bin", ANTHROPIC_BASE_URL: "https://api.anthropic.com", CDB_CUSTOM_MODELS_SESSION: "1" });
  let msg = "";
  try { api.spawnEnv(Object.assign({}, early), { model: "claude-deepseek-flash[1m]" }); } catch (e) { msg = e.message; }
  ok(/^The custom model claude-deepseek-flash\[1m\] cannot run in this session: the local forwarder is starting\. Start a new session, or switch this one to another model\.$/.test(msg),
     "a spawn before the gateway listens, on a custom model: refused, in plain words: " + msg);
  ok(await throws(() => api.spawnEnv(Object.assign({}, early), { model: "claude-opus-5", fallbackModel: "claude-deepseek-pro" }), /claude-deepseek-pro/),
     "a custom FALLBACK model is refused the same way");
  ok(await throws(() => api.spawnEnv(Object.assign({}, early, { ANTHROPIC_SMALL_FAST_MODEL: "claude-deepseek-flash" }), { model: "claude-opus-5" }), /claude-deepseek-flash/),
     "so is a custom id in a model variable of the env");
  const claudeOnly = api.spawnEnv(Object.assign({}, early), { model: "claude-opus-5" });
  ok(!("ANTHROPIC_UNIX_SOCKET" in claudeOnly) && !SLOT_VARS.some((k) => k in claudeOnly),
     "a spawn before the gateway listens on a Claude model: allowed, unrouted, and without our model slots (they never come without the gateway)");
  ok(diag.some((l) => /spawn: not routed - the local forwarder is starting; refused, the session asked for claude-deepseek-flash\[1m\]/.test(l)), "each refusal is logged");
  // Unmarked queries while on: SSH / Cowork / Dispatch on a custom model are refused too.
  await api.whenRouting();
  ok(await throws(() => api.spawnEnv({ PATH: "x" }, { model: "claude-deepseek-flash" }), /only in local Code sessions on this computer/),
     "an unmarked query (SSH, Cowork...) on a custom model is refused: custom models run only in local Code sessions");
  // The same session spawned now, routed: the slots come with the gateway.
  const routed = await spawned(api, {}, {}, { model: "claude-deepseek-flash" });
  ok(routedTo(routed, sandbox) && routed.ANTHROPIC_SMALL_FAST_MODEL === "claude-deepseek-flash" && slotsOnlyWithGateway(routed),
     "once listening the session is routed, with its model slots");
  // modelGuard (sub-patch F): Query.setModel on a transport.
  ok(!(await throws(() => api.modelGuard("claude-deepseek-flash", { options: { env: routed } }))), "setModel to a custom model on a routed CLI: allowed");
  ok(!(await throws(() => api.modelGuard("claude-opus-5", { options: { env: claudeOnly } }))), "setModel to a Claude model on an unrouted CLI: allowed");
  let gmsg = "";
  try { api.modelGuard("claude-deepseek-flash", { options: { env: claudeOnly } }); } catch (e) { gmsg = e.message; }
  ok(/^The custom model claude-deepseek-flash cannot run in this session: this session's Claude Code was not started through the local forwarder/.test(gmsg),
     "setModel to a custom model on an unrouted CLI (a spare prewarmed before the gateway listened, then claimed): refused: " + gmsg);
  ok(await throws(() => api.modelGuard("claude-deepseek-flash", { options: { env: Object.assign({}, routed) } }), /not started through the local forwarder/),
     "a look-alike env is not taken for a routed one (identity)");
  ok(await throws(() => api.modelGuard("CLAUDE-DeepSeek-Flash [1m]", { options: { env: claudeOnly } }), /cannot run/),
     "the guard matches ids the way the gateway does: case, spaces and [...] groups do not hide a custom id");
  // Quit: nothing restarts; a session spawned now is not routed and is refused on a custom model.
  on["will-quit"]();
  const n = sandbox.__gws.length;
  const atQuit = await spawned(api, {}, {}, { model: "claude-opus-5" });
  ok(sandbox.__gws.length === n && !("ANTHROPIC_UNIX_SOCKET" in atQuit) && /quitting/.test(api.routingState().reason),
     "after quit no gateway is restarted by a new session (finding 10)");
  ok(await throws(() => spawned(api, {}, {}, { model: "claude-deepseek-flash" }), /the app is quitting/), "and a session on a custom model is refused");
  rmSync(dir, { recursive: true, force: true });
}
{
  // A retired alias (removed from the config) on an unrouted query is refused.
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  switchOn(dir);
  const { h, api } = load(dir, {}, { gateway: "fail" });
  await h["cdb-cm:provider-set"](okSenderEv, { id: "ds", baseUrl: "https://api.deepseek.com/anthropic", apiKey: "sk-secret-1234567890" });
  await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "deepseek-flash" });
  await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "deepseek-gone" });
  await h["cdb-cm:model-delete"](okSenderEv, "ds", "deepseek-gone");
  ok(await throws(() => spawned(api, {}, {}, { model: "claude-deepseek-gone" }), /claude-deepseek-gone cannot run/),
     "a retired alias as the model of an unrouted session: refused");
  ok(await throws(() => api.modelGuard("claude-deepseek-gone", { options: { env: {} } }), /cannot run/), "and as a model switch");
  // Switched off: a resumed session still on a custom model is refused, not sent to Anthropic.
  await h["cdb-cm:pref-set"](okSenderEv, false);
  const OFF_MSG = "The custom model claude-deepseek-flash cannot run in this session: custom models are switched off. " +
    "Turn them on in Settings -> Extra -> Models, or switch this session to another model.";
  let offMsg = "";
  try { api.spawnEnv({ CDB_CUSTOM_MODELS_SESSION: "1" }, { model: "claude-deepseek-flash" }); } catch (e) { offMsg = e.message; }
  ok(offMsg === OFF_MSG, "a marked session spawned after the switch went off, on a custom model: refused: " + offMsg);
  // Ruling: switched off, a resumed session (unmarked: B adds nothing while
  // off) on a custom model is refused too, with the same words as a switch.
  offMsg = "";
  try { api.spawnEnv({ PATH: "x" }, { model: "claude-deepseek-flash" }); } catch (e) { offMsg = e.message; }
  ok(offMsg === OFF_MSG, "switched off: an unmarked session (a resumed one) on a custom model is refused: " + offMsg);
  let guardMsg = "";
  try { api.modelGuard("claude-deepseek-flash", { options: { env: {} } }); } catch (e) { guardMsg = e.message; }
  ok(guardMsg === OFF_MSG, "and a model switch to it says the same: " + guardMsg);
  ok(await throws(() => api.spawnEnv({ PATH: "x" }, { model: "claude-deepseek-gone" }), /switched off/), "a retired alias too");
  const plainOff = { PATH: "x" };
  ok(api.spawnEnv(plainOff, { model: "claude-opus-5" }) === plainOff, "a Claude model while off: the same object, untouched");
  rmSync(dir, { recursive: true, force: true });
}

// --- another gateway in a session's env: add nothing, refuse custom models ------------
{
  const cases = [
    ["CLAUDE_CODE_USE_BEDROCK", { CLAUDE_CODE_USE_BEDROCK: "1" }, null, /CLAUDE_CODE_USE_BEDROCK is set \(a cloud provider\)/],
    ["CLAUDE_CODE_USE_GATEWAY", { CLAUDE_CODE_USE_GATEWAY: "true" }, null, /CLAUDE_CODE_USE_GATEWAY is set \(a gateway\)/],
    ["a 3P / managed ANTHROPIC_BASE_URL", { ANTHROPIC_BASE_URL: "https://llm.corp.example/anthropic" }, null, /ANTHROPIC_BASE_URL points to https:\/\/llm\.corp\.example/],
    ["upstream's settings gateway (added after B)", null, { ANTHROPIC_BASE_URL: "https://gw.corp.example", ANTHROPIC_CUSTOM_HEADERS: "x-api-key: k", _CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL: "1" },
      /settings gateway|ANTHROPIC_BASE_URL points to/],
    ["an ANTHROPIC_UNIX_SOCKET that is not ours", { ANTHROPIC_UNIX_SOCKET: "/run/other/llm.sock" }, null, /ANTHROPIC_UNIX_SOCKET is set by another setting/],
    ["host-managed provider (3P mode)", null, { CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST: "1" }, /third-party mode/]
  ];
  for (const [name, atBase, afterB, reason] of cases) {
    const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
    SLOTS_CFG(dir);
    switchOn(dir);
    const { api, diag, sandbox } = load(dir);
    const clean = await spawned(api);
    ok(routedTo(clean, sandbox) && api.routingState().ok === true, name + ": setup - a clean session is routed");
    const base = Object.assign({ PATH: "/usr/bin", ANTHROPIC_BASE_URL: "https://api.anthropic.com" }, atBase || {});
    if (atBase) ok(JSON.stringify(await api.cliEnv(base)) === "{}", name + ": cliEnv() itself adds no marker to that env (B's own check)");
    const expect = Object.assign({}, base, afterB || {});
    const out = await spawned(api, base, afterB);
    ok(JSON.stringify(out) === JSON.stringify(expect), name + ": the spawned env is upstream's, nothing of ours, no model slots: " + JSON.stringify(out));
    ok(api.agents(undefined, { options: { env: out } }) === undefined, name + ": no sub-agent type for that session");
    ok(diag.some((l) => reason.test(l) && /not routed/.test(l)), name + ": one log line names it");
    ok(await throws(() => spawned(api, base, afterB, { model: "claude-deepseek-flash" }), reason), name + ": a session there on a custom model is refused, naming the reason");
    // Per check, not sticky: the next clean session (another env scope) is routed, the picker keeps listing.
    ok(api.routingState().ok === true, name + ": the state is per check - routing stays ok for other sessions");
    const again = await spawned(api);
    ok(routedTo(again, sandbox), name + ": a later clean session is routed");
    rmSync(dir, { recursive: true, force: true });
  }
  // Not every CLAUDE_CODE_USE_* is a provider switch.
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS);
  switchOn(dir);
  const { api, sandbox } = load(dir);
  const plugins = await spawned(api, { CLAUDE_CODE_USE_COWORK_PLUGINS: "1", ANTHROPIC_BASE_URL: "https://api.anthropic.com/" });
  ok(routedTo(plugins, sandbox), "CLAUDE_CODE_USE_COWORK_PLUGINS and Anthropic's own host (trailing slash) are not another gateway");
  rmSync(dir, { recursive: true, force: true });
}

// --- another gateway known BEFORE the first session (finding 3) ----------------------
{
  // The CLI's user settings carry a gateway at app start.
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS);
  switchOn(dir);
  const home = mkdtempSync(join(TMP, "cdb-cm-home-"));
  homes.push(home);
  mkdirSync(join(home, ".claude"));
  writeFileSync(join(home, ".claude", "settings.json"), JSON.stringify({ env: { ANTHROPIC_BASE_URL: "http://localhost:4000" } }));
  const { api, sandbox, diag, on } = load(dir, {}, { home });
  await settle(); await api.whenRouting();
  const st = api.routingState();
  ok(st.ok === false && /ANTHROPIC_BASE_URL points to http:\/\/localhost:4000 in .*\/\.claude\/settings\.json - remove it from the "env" section of that file/.test(st.reason),
     "a gateway in ~/.claude/settings.json at start: not ok before any session, with what to remove and where: " + st.reason);
  ok(sandbox.__gws.length === 0 && diag.some((l) => /local forwarder is not started - another gateway is configured/.test(l)),
     "the gateway is not even started, and the log says why");
  // The picker: the bootstrap is passed through unenriched.
  const f = fakeWc("https://claude.ai/code");
  on["web-contents-created"]({}, f.wc);
  f.listeners["did-start-navigation"]({ url: "https://claude.ai/code", isMainFrame: true });
  f.wc.__body = { body: Buffer.from(JSON.stringify(bootstrap()), "utf8").toString("base64"), base64Encoded: true };
  f.sent.length = 0;
  f.dbgListeners.message({}, "Fetch.requestPaused", { requestId: "b0", request: { url: "https://claude.ai/api/bootstrap/org-1" }, responseStatusCode: 200, responseHeaders: [] });
  await settle();
  ok(!f.sent.some((x) => x.method === "Fetch.fulfillRequest") && f.sent.some((x) => x.method === "Fetch.continueRequest" && x.params.requestId === "b0"),
     "and the picker lists nothing custom from the first bootstrap on");
  ok(JSON.stringify(await api.cliEnv({ PATH: "x" })) === "{}", "and B marks no session");
  // The setting goes: listed again at the next check, the gateway starts.
  writeFileSync(join(home, ".claude", "settings.json"), JSON.stringify({ env: { FOO: "bar" }, theme: "dark" }));
  await api.whenRouting();
  ok(api.routingState().ok === true && sandbox.__gws.length === 1, "the setting removed: routing is ok again at the next check, without any session");
  rmSync(dir, { recursive: true, force: true });
}
{
  // The app's own environment and 3P mode.
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS);
  switchOn(dir);
  const r = load(dir, { CLAUDE_CODE_USE_VERTEX: "1" });
  await settle();
  ok(/CLAUDE_CODE_USE_VERTEX is set .* in the app's environment - unset it before starting the app/.test(r.api.routingState().reason) && r.sandbox.__gws.length === 0,
     "a provider switch in the app's environment: not ok, with the recovery hint");
  const p3 = join(mkdtempSync(join(TMP, "cdb-cm-3p-")), "Claude-3p");
  mkdirSync(p3);
  writeFileSync(join(p3, "claude-desktop-extra.jsonc"), PROVIDERS);
  switchOn(p3);
  const r3 = load(p3);
  await settle();
  ok(/third-party mode/.test(r3.api.routingState().reason) && r3.sandbox.__gws.length === 0, "3P mode (userData Claude-3p): not ok, not started");
  await r3.h["cdb-cm:pref-set"](okSenderEv, false);
  const off3 = [await r3.h["cdb-cm:pref-read"](okSenderEv), await r3.h["cdb-cm:config-read"](okSenderEv)];
  ok(off3.every((x) => x.enabled === false && JSON.stringify(x.blocked) === '{"kind":"3p"}'), "  both page reads say so while the switch is off: " + JSON.stringify(off3[0].blocked));
  rmSync(dir, { recursive: true, force: true });
  // What it found names the user's gateway and home folder: to the page only when the switch is on.
  for (const [kind, env, seed] of [["env", { ANTHROPIC_BASE_URL: "https://gw.secret.example/x" }], ["settings", {}, { env: { ANTHROPIC_BASE_URL: "https://gw.secret.example/x" } }]]) {
    const ud = mkdtempSync(join(TMP, "cdb-cm-main-")), conf = join(ud, "claude-conf");
    writeFileSync(join(ud, "claude-desktop-extra.jsonc"), PROVIDERS);
    switchOn(ud);
    mkdirSync(conf);
    if (seed) writeFileSync(join(conf, "settings.json"), JSON.stringify(seed));
    const rs = load(ud, Object.assign({ CLAUDE_CONFIG_DIR: conf }, env));
    await settle();
    const reads = async () => JSON.stringify([await rs.h["cdb-cm:pref-read"](okSenderEv), await rs.h["cdb-cm:config-read"](okSenderEv)].map((x) => Object.assign({}, x, { paths: null })));
    const on = await reads();
    await rs.h["cdb-cm:pref-set"](okSenderEv, false);
    const off = await reads();
    ok(off.split(`"blocked":{"kind":"${kind}"}`).length === 3 && !off.includes("gw.secret") && !off.includes(conf), "  " + kind + ": the kind only while the switch is off");
    ok(on.includes("https://gw.secret.example") && !on.includes("gw.secret.example/x"), "  " + kind + ": the reason with it while it is on, as before");
    rmSync(ud, { recursive: true, force: true });
  }
  rmSync(dirname(p3), { recursive: true, force: true });
}
{
  // A NAMED profile in 3P mode: upstream appends "-3p" to the profile's
  // userData (Claude-o377 -> Claude-o377-3p), the same test the Deployment
  // page applies. Seen live: Claude-o377-3p was taken for 1P, the forwarder
  // started and the Models page said the models were in the Code picker.
  const base = mkdtempSync(join(TMP, "cdb-cm-3pn-"));
  for (const [name, threeP] of [["Claude-3p", true], ["Claude-o377-3p", true], ["Claude-3p-old", true], ["Claude", false], ["Claude-o377", false]]) {
    const d = join(base, name);
    mkdirSync(d);
    writeFileSync(join(d, "claude-desktop-extra.jsonc"), PROVIDERS);
    switchOn(d);
    const r = load(d);
    await settle();
    await r.api.whenRouting();
    const st = await r.h["cdb-cm:pref-read"](okSenderEv);
    if (threeP) {
      ok(/third-party mode/.test(r.api.routingState().reason) && r.api.routingState().ok !== true && r.sandbox.__gws.length === 0 &&
         st.routing && st.routing.ok !== true && /third-party mode/.test(st.routing.reason),
         "userData " + name + ": third-party mode - the page's routing reason says so, the forwarder is not started: " + st.routing.reason);
    } else {
      ok(r.api.routingState().ok === true && r.sandbox.__gws.length === 1 && !/third-party/.test(String(st.routing && st.routing.reason)),
         "userData " + name + ": not third-party mode - routing ok, the forwarder started");
    }
  }
  rmSync(base, { recursive: true, force: true });
}
{
  // The CLI's settings.json of the session's own CLAUDE_CONFIG_DIR.
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS);
  switchOn(dir);
  const { api, sandbox } = load(dir);
  const cfgDir = join(dir, "cli-config");
  mkdirSync(cfgDir);
  writeFileSync(join(cfgDir, "settings.json"), JSON.stringify({ env: { ANTHROPIC_BASE_URL: "http://localhost:4000" } }));
  const out = await spawned(api, { CLAUDE_CONFIG_DIR: cfgDir });
  ok(out.ANTHROPIC_BASE_URL === "https://api.anthropic.com" && !("ANTHROPIC_UNIX_SOCKET" in out),
     "a gateway in the session's CLAUDE_CONFIG_DIR/settings.json: that session is not routed");
  ok(await throws(() => spawned(api, { CLAUDE_CONFIG_DIR: cfgDir }, null, { model: "claude-deepseek-flash" }), /settings\.json/),
     "and refused on a custom model, naming the file");
  ok(routedTo(await spawned(api), sandbox), "other sessions stay routed");
  rmSync(dir, { recursive: true, force: true });
}

// --- the gateway cannot start: fail closed, nothing listed -----------------------
{
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  SLOTS_CFG(dir);
  switchOn(dir);
  const { api, h, diag, sandbox, on } = load(dir, {}, { gateway: "fail" });
  await settle();
  await api.whenRouting();
  const out = await spawned(api);
  ok(out.ANTHROPIC_BASE_URL === "https://api.anthropic.com" && !GATEWAY_VARS.slice(0, 1).concat(GATEWAY_VARS.slice(2)).some((k) => k in out) &&
     !SLOT_VARS.some((k) => k in out) && !hasOurs(out), "the session spawns without the gateway (nothing of ours in its env, no model slots)");
  ok(await throws(() => spawned(api, {}, {}, { model: "claude-deepseek-flash" }), /could not start/), "a session on a custom model is refused");
  const st = api.routingState();
  ok(st.ok === false && !st.starting && /could not start/.test(st.reason) && /EACCES/.test(st.reason), "routing state: " + st.reason);
  ok(sandbox.__gws.length === 2 && sandbox.__gws.every((g) => g.stopped === 1), "every socket directory candidate was tried, each failed one stopped");
  ok(diag.filter((l) => /routing: the local forwarder could not start/.test(l)).length === 1, "one log line for the failed start");
  ok(api.agents(undefined, { options: { env: out } }) === undefined && api.appendSystemPrompt("x", { options: { env: out } }) === "x",
     "no sub-agent type, no line");
  const sum = await h["cdb-cm:pref-read"](okSenderEv);
  ok(sum.routing.ok === false && /could not start/.test(sum.routing.reason), "the summary carries the reason");
  const f = fakeWc("https://claude.ai/code");
  on["web-contents-created"]({}, f.wc);
  f.listeners["did-start-navigation"]({ url: "https://claude.ai/code", isMainFrame: true });
  f.wc.__body = { body: Buffer.from(JSON.stringify(bootstrap()), "utf8").toString("base64"), base64Encoded: true };
  f.sent.length = 0;
  f.dbgListeners.message({}, "Fetch.requestPaused", { requestId: "b1", request: { url: "https://claude.ai/api/bootstrap/org-1" },
    responseStatusCode: 200, responseHeaders: [] });
  f.dbgListeners.message({}, "Fetch.requestPaused", { requestId: "s1", request: { url: "https://claude.ai/api/organizations/o/model_selector_state/ccd",
    method: "PATCH", postData: JSON.stringify({ model: "claude-deepseek-flash" }) }, responseStatusCode: 400, responseHeaders: [] });
  await settle();
  ok(!f.sent.some((x) => x.method === "Fetch.fulfillRequest" || x.method === "Fetch.getResponseBody") &&
     ["b1", "s1"].every((id) => f.sent.some((x) => x.method === "Fetch.continueRequest" && x.params.requestId === id)),
     "nothing custom is listed or remembered: the bootstrap and the selection write pass through untouched");
  ok(diag.filter((l) => /bootstrap: custom models not listed - the local forwarder could not start/.test(l)).length === 1,
     "and the log says why, once");
  rmSync(dir, { recursive: true, force: true });
}
{
  // The module the build embeds (js/custom_models_gateway.js): while it is the
  // placeholder it does not listen (fail closed); the real one is driven end
  // to end - a real socket, 0600, in the 0700 directory main chose.
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS);
  switchOn(dir);
  const placeholder = /^\/\/ PLACEHOLDER/.test(readFileSync(join(ROOT, "js/custom_models_gateway.js"), "utf8"));
  const { api, on } = load(dir, {}, { gateway: "placeholder" });
  const out = await spawned(api);
  if (placeholder) {
    ok(!("ANTHROPIC_UNIX_SOCKET" in out) && api.routingState().ok === false, "the placeholder gateway does not listen: not routed, not listed");
  } else {
    const sock = out.ANTHROPIC_UNIX_SOCKET;
    ok(typeof sock === "string" && sock.startsWith(join(dir, "custom-models", "run") + "/") && statSync(sock).isSocket() &&
       (statSync(sock).mode & 0o777) === 0o600 && (statSync(join(dir, "custom-models", "run")).mode & 0o777) === 0o700 &&
       typeof out.ANTHROPIC_BASE_URL === "string" && out.ANTHROPIC_BASE_URL !== "https://api.anthropic.com" &&
       out._CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL === "1" && api.routingState().ok === true,
       "the real gateway module: listening on a 0600 socket in the 0700 run directory, the session pointed at it: " + sock + " " + out.ANTHROPIC_BASE_URL);
    on["will-quit"]();
    await new Promise((res) => setTimeout(res, 50));
    ok(!existsSync(sock), "and the socket is gone after quit");
    const tcp = load(dir, { CDB_CUSTOM_MODELS_TRANSPORT: "tcp" }, { gateway: "placeholder" });
    const t = await spawned(tcp.api);
    ok(/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{64}$/.test(t.ANTHROPIC_BASE_URL) && !("ANTHROPIC_UNIX_SOCKET" in t) &&
       /(^|,)127\.0\.0\.1$/.test(t.NO_PROXY) && /(^|,)127\.0\.0\.1$/.test(t.no_proxy),
       "the real module, CDB_CUSTOM_MODELS_TRANSPORT=tcp: a 127.0.0.1 address with its secret, noProxy() in NO_PROXY and no_proxy: " + t.ANTHROPIC_BASE_URL);
    tcp.on["will-quit"]();
  }
  rmSync(dir, { recursive: true, force: true });
}
{
  // No gateway module in the build at all.
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS);
  switchOn(dir);
  const { api } = load(dir, {}, { gateway: "none" });
  const out = await spawned(api);
  ok(!("ANTHROPIC_UNIX_SOCKET" in out) && /missing from this build/.test(api.routingState().reason), "no gateway module: not routed, and said so");
  rmSync(dir, { recursive: true, force: true });
}

// --- transport choice: CDB_CUSTOM_MODELS_TRANSPORT -------------------------------
{
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS);
  switchOn(dir);
  let r = load(dir, { CDB_CUSTOM_MODELS_TRANSPORT: "tcp" });
  const t = await spawned(r.api, { NO_PROXY: "corp", no_proxy: "" });
  ok(r.sandbox.__gws[0].opts.transport === "tcp" && r.sandbox.__gws[0].opts.socketDir === null &&
     t.ANTHROPIC_BASE_URL === "http://127.0.0.1:4555/s3cr3t" && t.NO_PROXY === "corp,127.0.0.1" && t.no_proxy === "127.0.0.1",
     "tcp on Linux: no socket directory; noProxy() is added to NO_PROXY and no_proxy of the routed env");
  r = load(dir, { CDB_CUSTOM_MODELS_TRANSPORT: "unix" });
  await spawned(r.api);
  ok(r.sandbox.__gws[0].opts.transport === "unix" && r.sandbox.__gws[0].opts.socketDir === join(dir, "custom-models", "run"), "unix: passed, with a socket directory");
  r = load(dir, { CDB_CUSTOM_MODELS_TRANSPORT: "TCP; rm -rf" });
  const u = await spawned(r.api);
  ok(r.sandbox.__gws[0].opts.transport === undefined && routedTo(u, r.sandbox) &&
     r.diag.filter((l) => /CDB_CUSTOM_MODELS_TRANSPORT=.* is not tcp or unix - ignored/.test(l)).length === 1,
     "any other value is ignored (the default stays) with one log line");
  rmSync(dir, { recursive: true, force: true });
}

// --- where the socket goes -----------------------------------------------------------
{
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS);
  switchOn(dir);
  const xdg = mkdtempSync(join(TMP, "cdb-xdg-"));
  chmodSync(xdg, 0o700);
  let r = load(dir, { XDG_RUNTIME_DIR: xdg });
  await settle(); await r.api.whenRouting();
  ok(r.sandbox.__gws[0].opts.socketDir === join(xdg, "claude-desktop-extra") && (statSync(join(xdg, "claude-desktop-extra")).mode & 0o777) === 0o700,
     "XDG_RUNTIME_DIR set: $XDG_RUNTIME_DIR/claude-desktop-extra, 0700");
  r = load(dir, { XDG_RUNTIME_DIR: xdg, CLAUDE_PROFILE: "work" });
  await settle(); await r.api.whenRouting();
  ok(r.sandbox.__gws[0].opts.socketDir === join(xdg, "claude-desktop-extra-work"), "a named profile gets its suffix: " + r.sandbox.__gws[0].opts.socketDir);
  r = load(dir, {});
  await settle(); await r.api.whenRouting();
  ok(r.sandbox.__gws[0].opts.socketDir === join(dir, "custom-models", "run"), "no XDG_RUNTIME_DIR: a directory under the profile's userData");
  const open = mkdtempSync(join(TMP, "cdb-xdg-open-"));
  chmodSync(open, 0o755);
  r = load(dir, { XDG_RUNTIME_DIR: open });
  await settle(); await r.api.whenRouting();
  ok(r.sandbox.__gws[0].opts.socketDir === join(dir, "custom-models", "run"), "an XDG_RUNTIME_DIR that is not private (0755) is skipped");
  const longXdg = join(xdg, "x".repeat(70));
  mkdirSync(longXdg, { mode: 0o700 });
  r = load(dir, { XDG_RUNTIME_DIR: longXdg });
  await settle(); await r.api.whenRouting();
  ok(r.sandbox.__gws.length === 2 && /over 100 bytes/.test(r.sandbox.__gws[0].error) && r.sandbox.__gws[1].opts.socketDir === join(dir, "custom-models", "run") &&
     r.api.routingState().ok === true, "a socket path over 100 bytes in the runtime dir: the userData directory is used");
  ok(!existsSync(join(longXdg, "claude-desktop-extra")), "and the refused directory is not left behind");
  const deep = join(dir, "d".repeat(60), "e".repeat(40));
  mkdirSync(deep, { recursive: true });
  writeFileSync(join(deep, "claude-desktop-extra.jsonc"), PROVIDERS);
  switchOn(deep);
  const shortTmp = mkdtempSync("/tmp/cdbt-");
  r = load(deep, {}, { tmp: shortTmp });
  await settle(); await r.api.whenRouting();
  const used = r.sandbox.__gws[r.sandbox.__gws.length - 1].opts.socketDir;
  ok(r.sandbox.__gws.length === 2 && used.startsWith(join(shortTmp, "cdx-cm-")) && (statSync(used).mode & 0o777) === 0o700 &&
     r.api.routingState().ok === true, "userData too long too: a mkdtemp directory (0700): " + used);
  r.on["will-quit"]();
  ok(!existsSync(used) && r.sandbox.__gws[1].stopped === 1, "at quit the gateway is stopped and its mkdtemp directory removed");
  // A start still in flight at quit: stopped when it lands, its directory removed.
  r = load(deep, {}, { tmp: shortTmp, gateway: "slow" });
  const inflight = r.api.whenRouting();
  r.on["will-quit"]();
  await inflight; await new Promise((res) => setTimeout(res, 100));
  const g = r.sandbox.__gws[r.sandbox.__gws.length - 1];
  ok(g.stopped >= 1 && !g.listening && !existsSync(g.opts.socketDir || "/nonexistent") && readdirSync(shortTmp).length === 0,
     "a start in flight at quit leaves no socket and no mkdtemp directory behind (finding 10)");
  for (const d of [xdg, open, shortTmp]) rmSync(d, { recursive: true, force: true });
  rmSync(dir, { recursive: true, force: true });
}

// --- lifecycle: started when on, kept for open sessions, stopped at quit ---------------
{
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  switchOn(dir);
  const { h, api, sandbox, on } = load(dir);
  await settle();
  ok(sandbox.__gws.length === 0, "nothing configured yet: no gateway");
  let r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ds", baseUrl: "https://api.deepseek.com/anthropic", apiKey: "sk-secret-1234567890", preset: "deepseek" });
  ok(r.ok === true && sandbox.__gws.length === 0, "a provider without a model is not usable: still no gateway");
  r = await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "deepseek-flash" });
  await api.whenRouting();
  ok(sandbox.__gws.length === 1 && sandbox.__gws[0].listening, "the first usable model with the switch on starts it");
  ok(gwRoutes(sandbox).providers[0].apiKey === "sk-secret-1234567890" && gwRoutes(sandbox).providers[0].models[0].id === "deepseek-flash",
     "the routes carry the provider, its key and the model");
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ds", baseUrl: "https://api.deepseek.com/anthropic", apiKey: "sk-secret-0987654321" });
  ok(gwRoutes(sandbox).providers[0].apiKey === "sk-secret-0987654321", "a replaced key reaches the gateway at once (live routing)");
  r = await h["cdb-cm:websearch-set"](okSenderEv, "deepseek-flash");
  ok(gwRoutes(sandbox).webSearch === "claude-deepseek-flash", "so does the web-search target");
  r = await h["cdb-cm:pref-set"](okSenderEv, false);
  ok(r.ok === true && gwRoutes(sandbox).providers.length === 0 && !("webSearch" in gwRoutes(sandbox)),
     "switched off: the routes are emptied, open sessions stop routing");
  ok(sandbox.__gws[0].stopped === 0 && sandbox.__gws.length === 1, "but the gateway keeps listening for the sessions spawned with it (their Claude requests)");
  const offEnv = await spawned(api);
  ok(!("ANTHROPIC_UNIX_SOCKET" in offEnv) && offEnv.ANTHROPIC_BASE_URL === "https://api.anthropic.com", "and new sessions do not get it");
  r = await h["cdb-cm:pref-set"](okSenderEv, true);
  ok(gwRoutes(sandbox).providers.length === 1 && sandbox.__gws.length === 1, "switched on again: same gateway, routes back");
  sandbox.__gws[0].listening = false; sandbox.__gws[0].error = "EPIPE";
  ok(/stopped \(EPIPE\)/.test(api.routingState().reason), "a gateway that stopped by itself: the state says so");
  const dead = await spawned(api);
  ok(!("ANTHROPIC_UNIX_SOCKET" in dead), "and sessions spawn without it");
  await h["cdb-cm:announce-set"](okSenderEv, false);
  await api.whenRouting();
  ok(sandbox.__gws.length === 2 && sandbox.__gws[1].listening && api.routingState().ok === true, "the next configuration change starts a new one");
  await new Promise((res) => setTimeout(res, 30));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS);
  await new Promise((res) => setTimeout(res, 700));
  ok(gwRoutes(sandbox).providers.some((p) => p.id === "deepseek" && p.apiKey === "sk-test-1234567890"),
     "a hand-written .jsonc provider reaches the gateway without the panel");
  on["will-quit"]();
  ok(sandbox.__gws[1].stopped === 1, "stopped at quit");
  rmSync(dir, { recursive: true, force: true });
}

// --- retired aliases: a removed model stays refused, across a restart --------------
{
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  switchOn(dir);
  const { h, sandbox } = load(dir);
  await h["cdb-cm:provider-set"](okSenderEv, { id: "ds", baseUrl: "https://api.deepseek.com/anthropic", apiKey: "sk-secret-1234567890" });
  await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "deepseek-flash" });
  await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "deepseek-pro" });
  ok(!("retired" in gwRoutes(sandbox)), "nothing removed yet: no retired list");
  await h["cdb-cm:model-delete"](okSenderEv, "ds", "deepseek-pro");
  ok(JSON.stringify(gwRoutes(sandbox).retired) === '["claude-deepseek-pro"]', "a removed model's alias goes to the gateway as retired");
  const file = readFileSync(join(dir, "custom-models", "aliases.json"), "utf8");
  ok(/claude-deepseek-pro/.test(file) && !/sk-/.test(file) && (statSync(join(dir, "custom-models", "aliases.json")).mode & 0o777) === 0o600,
     "every listed alias is kept in custom-models/aliases.json (0600, no key)");
  const r2 = load(dir);
  await settle(); await r2.api.whenRouting();
  ok(JSON.stringify(gwRoutes(r2.sandbox).retired) === '["claude-deepseek-pro"]' && gwRoutes(r2.sandbox).providers[0].models.length === 1,
     "after a restart the removed alias is still retired");
  await r2.h["cdb-cm:pref-set"](okSenderEv, false);
  ok(JSON.stringify(gwRoutes(r2.sandbox).retired) === '["claude-deepseek-flash","claude-deepseek-pro"]' && gwRoutes(r2.sandbox).providers.length === 0,
     "switched off: every known alias is retired (open sessions on one are refused, not sent to Anthropic)");
  switchOn(dir);
  // A corrupt history: kept as .bad, names salvaged, the list never shrinks, fail closed for the run (finding 8).
  writeFileSync(join(dir, "custom-models", "aliases.json"), '{"aliases":["claude-deepseek-pro", "claude-old-one" BROKEN');
  const r3 = load(dir);
  await settle(); await r3.api.whenRouting();
  const bad = join(dir, "custom-models", "aliases.json.bad");
  const now = JSON.parse(readFileSync(join(dir, "custom-models", "aliases.json"), "utf8")).aliases;
  ok(existsSync(bad) && /BROKEN/.test(readFileSync(bad, "utf8")) && now.includes("claude-old-one") && now.includes("claude-deepseek-pro") && now.includes("claude-deepseek-flash"),
     "a corrupt aliases.json is kept as aliases.json.bad and its names are salvaged into the new list: " + now.join(","));
  ok(r3.diag.filter((l) => /aliases\.json is unreadable - kept as aliases\.json\.bad/.test(l)).length === 1, "one log line");
  ok(gwRoutes(r3.sandbox).aliasHistoryLost === true && gwRoutes(r3.sandbox).retired.includes("claude-old-one"),
     "the gateway is told the history was lost (and gets the salvaged names as retired)");
  ok(await throws(() => r3.api.spawnEnv({ PATH: "x" }, { model: "claude-never-seen-9" }), /cannot run/) &&
     !(await throws(() => r3.api.spawnEnv({ PATH: "x" }, { model: "claude-opus-5" }))),
     "with the history lost, an unknown claude-* id that is not Anthropic's is refused on an unrouted query; Claude ids pass");
  // An unwritable history: one log line, fail closed for the run.
  rmSync(join(dir, "custom-models", "aliases.json"));
  mkdirSync(join(dir, "custom-models", "aliases.json"));
  const r4 = load(dir);
  await r4.h["cdb-cm:model-set"](okSenderEv, "ds", { id: "deepseek-new" });
  ok(r4.diag.filter((l) => /cannot (read|write) .*aliases\.json/.test(l)).length === 1 && gwRoutes(r4.sandbox).aliasHistoryLost === true,
     "an aliases.json that cannot be read or written: one log line, the gateway is told");
  rmSync(dir, { recursive: true, force: true });
}

// --- leftovers of earlier versions: deleted at start --------------------------------
{
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  mkdirSync(join(dir, "custom-models", "run"), { recursive: true, mode: 0o700 });
  writeFileSync(join(dir, "custom-models", "routes.json"), '{"providers":[{"apiKey":"sk-old-1234567890"}]}\n', { mode: 0o600 });
  writeFileSync(join(dir, "custom-models", "routes.json.cdb-tmp"), '{"providers":[{"apiKey":"sk-half-1234567890"}]}\n', { mode: 0o600 });
  writeFileSync(join(dir, "custom-models", "preload.js"), "/*old preload*/");
  writeFileSync(join(dir, "custom-models", "secrets.json"), '{"ds":"sk-keep-1234567890"}\n', { mode: 0o600 });
  // Stale sockets: a real socket of ours goes; a plain file, a symlink and a
  // socket with another name stay.
  const run = join(dir, "custom-models", "run");
  const mkSock = (p) => spawnSync("python3", ["-I", "-c", "import socket,sys;s=socket.socket(socket.AF_UNIX);s.bind(sys.argv[1])", p]);
  mkSock(join(run, "gw-deadbeef0123.sock"));
  mkSock(join(run, "other.sock"));
  writeFileSync(join(run, "gw-aaaaaaaaaaaa.sock"), "not a socket");
  const elsewhere = mkdtempSync(join(TMP, "cdb-cm-else-"));
  mkSock(join(elsewhere, "target.sock"));
  symlinkSync(join(elsewhere, "target.sock"), join(run, "gw-bbbbbbbbbbbb.sock"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS);
  switchOn(dir);
  const { diag, api } = load(dir);
  await settle(); await api.whenRouting();
  ok(!existsSync(join(dir, "custom-models", "routes.json")) && !existsSync(join(dir, "custom-models", "routes.json.cdb-tmp")) &&
     !existsSync(join(dir, "custom-models", "preload.js")) && existsSync(join(dir, "custom-models", "secrets.json")),
     "routes.json, routes.json.cdb-tmp (keys from a crashed write) and preload.js are deleted at start; secrets.json is kept");
  ok(diag.some((l) => /removed .*routes\.json \(left by an earlier version; it held provider keys/.test(l)) &&
     diag.some((l) => /removed .*routes\.json\.cdb-tmp/.test(l)) && diag.some((l) => /removed .*preload\.js/.test(l)), "each is logged");
  ok(!existsSync(join(run, "gw-deadbeef0123.sock")) && lstatSync(join(run, "other.sock")).isSocket() &&
     readFileSync(join(run, "gw-aaaaaaaaaaaa.sock"), "utf8") === "not a socket" && lstatSync(join(run, "gw-bbbbbbbbbbbb.sock")).isSymbolicLink() &&
     lstatSync(join(elsewhere, "target.sock")).isSocket(),
     "a stale gw-*.sock of ours is removed; another name, a plain file and a symlink (and its target) are left alone");
  rmSync(elsewhere, { recursive: true, force: true });
  rmSync(dir, { recursive: true, force: true });
}

// --- context sizes: 200k / 128k declared to the CLI, 1M through [1m]; no 64k ----------
{
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  const write = (models) => writeFileSync(join(dir, "claude-desktop-extra.json"), JSON.stringify({ customModels: { enabled: true, providers: [
    { id: "ds", baseUrl: "https://api.deepseek.com/anthropic", apiKey: "sk-test-1234567890", models } ] } }));
  write([{ id: "m200", context: "200k" }, { id: "m128", context: "128k" }, { id: "m64", context: "64k" }, { id: "m1m", context: "1m" }, { id: "mboth", context: "both" }]);
  const { api, sandbox, h, diag } = load(dir);
  const cfg = api.readConfig();
  const ctx = Object.fromEntries(cfg.providers[0].models.map((m) => [m.id, m.context]));
  ok(ctx.m200 === "200k" && ctx.m128 === "128k" && ctx.m1m === "1m" && ctx.mboth === "both",
     "every context mode is read as written: " + JSON.stringify(ctx));
  await settle();
  ok(ctx.m64 === "1m" && diag.some((l) => /model m64 has context "64k", not one of 200k, 128k, 1m, both - the provider's or default size is used/.test(l)),
     "\"64k\" (removed: a Code session's own request is about 45k tokens) falls back to the provider's size, with one log line: " + ctx.m64);
  const ids = cfg.providers[0].models.map((m) => api.listedIds(m).join("+")).join(",");
  ok(ids === "claude-m200,claude-m128,claude-m64[1m],claude-m1m[1m],claude-mboth+claude-mboth[1m]",
     "200k / 128k are listed under the bare id, 1m (and the fallen-back 64k) under [1m], both under both: " + ids);
  const ccd = api.enrichBootstrap(bootstrap(), cfg).model_selector_config.find((s) => s.id === "ccd").models;
  const m128 = ccd.find((e) => e.id === "claude-m128");
  ok(!!m128 && !("supports_1m_context" in m128) && !ccd.some((e) => e.id === "claude-m128[1m]"), "the picker lists a 128k model once, bare, without the 1M flag");
  const env = await spawned(api);
  ok(env.CLAUDE_CODE_MAX_CONTEXT_TOKENS === "128000", "mixed sizes: the session gets the smallest bare size (128k + 200k + both -> 128000): " + env.CLAUDE_CODE_MAX_CONTEXT_TOKENS);
  ok(slotsOnlyWithGateway(env) && routedTo(env, sandbox), "set together with the gateway's variables");
  const w = Object.fromEntries(gwRoutes(sandbox).providers[0].models.map((m) => [m.id, m.window]));
  ok(w.m200 === 200000 && w.m128 === 128000 && w.m64 === 1000000 && w.m1m === 1000000 && w.mboth === 200000,
     "routes give each model its window (1M for [1m]-only, 200k for both - the gateway takes 1M for its [1m] requests): " + JSON.stringify(w));
  const det = await h["cdb-cm:config-read"](okSenderEv);
  ok(det.sharedContext === 128000, "config-read exposes the shared size for the page: " + det.sharedContext);
  // The user's own value is kept, with one line.
  const own = await spawned(api, { CLAUDE_CODE_MAX_CONTEXT_TOKENS: "90000" });
  ok(own.CLAUDE_CODE_MAX_CONTEXT_TOKENS === "90000" && routedTo(own, sandbox) &&
     diag.some((l) => /CLAUDE_CODE_MAX_CONTEXT_TOKENS=90000 is set for this session - kept \(custom models declare 128000\)/.test(l)),
     "a session's own CLAUDE_CODE_MAX_CONTEXT_TOKENS is left alone, and the log says so");
  // Other mixes.
  for (const [models, want, name] of [
    [[{ id: "a", context: "1m" }, { id: "b", context: "1m" }], undefined, "only 1M models: the variable is absent"],
    [[{ id: "a", context: "both" }], "200000", "a \"both\" model alone: 200000"],
    [[{ id: "a", context: "200k" }, { id: "b", context: "1m" }], "200000", "200k is declared, so \"200k\" means 200k again (not the CLI's 1M default)"],
    [[{ id: "a", context: "128k" }, { id: "b", context: "both" }], "128000", "128k + both: 128000"]]) {
    write(models);
    const e = await spawned(api);
    ok(e.CLAUDE_CODE_MAX_CONTEXT_TOKENS === want, name + ": " + e.CLAUDE_CODE_MAX_CONTEXT_TOKENS);
  }
  // Never without the gateway.
  write([{ id: "a", context: "128k" }]);
  const r2 = load(dir, {}, { gateway: "fail" });
  const off = await spawned(r2.api);
  ok(!("CLAUDE_CODE_MAX_CONTEXT_TOKENS" in off) && !("ANTHROPIC_UNIX_SOCKET" in off), "an unrouted session never gets CLAUDE_CODE_MAX_CONTEXT_TOKENS");
  rmSync(dir, { recursive: true, force: true });
}
{
  // Fetch models: a stated length maps to the largest size at or below it.
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  const { h, sandbox } = load(dir);
  await h["cdb-cm:provider-set"](okSenderEv, { id: "or", baseUrl: "https://openrouter.ai/api", apiKey: "sk-or-1234567890", preset: "openrouter" });
  const rows = [["a", 2000000], ["b", 1000000], ["c", 999999], ["d", 200000], ["e", 199999], ["f", 128000], ["g", 127999], ["h", 32000]];
  sandbox.__fetchImpl = () => Promise.resolve(new Response(JSON.stringify({ data: rows.map(([id, n]) => ({ id, context_length: n })).concat([{ id: "none" }]) }), { status: 200 }));
  const r = await h["cdb-cm:models-list"](okSenderEv, "or");
  const got = Object.fromEntries((r.models || []).map((m) => [m.id, m.context]));
  ok(got.a === "1m" && got.b === "1m" && got.c === "200k" && got.d === "200k" && got.e === "128k" && got.f === "128k" &&
     got.g === "128k" && got.h === "128k" && got.none === undefined,
     "a stated context length maps to the largest mode at or below it; no stated length keeps the default: " + JSON.stringify(got));
  rmSync(dir, { recursive: true, force: true });
}

// --- keyless providers (noKey) and the Ollama preset --------------------------------------
{
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  switchOn(dir);
  const { h, sandbox, api } = load(dir);
  const jsonProvider = (id) => JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8")).customModels.providers.find((p) => p.id === id);
  let r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ollama", baseUrl: "http://localhost:11434", noKey: true, preset: "ollama", apiKey: "" });
  let p = r.providers && r.providers.find((x) => x.id === "ollama");
  ok(r.ok !== false && p && p.noKey === true && p.keyOk === true && p.keySource === "none" && p.noKeyRemote === false,
     "provider-set with noKey: true stores a keyless provider - keyOk without a key, not remote: " + JSON.stringify(p && { noKey: p.noKey, keyOk: p.keyOk }));
  ok(jsonProvider("ollama").noKey === true && !("apiKeyStored" in jsonProvider("ollama")), "written as noKey: true, no key");
  // A model whose id has a colon (Ollama's tags) survives end to end.
  r = await h["cdb-cm:model-set"](okSenderEv, "ollama", { id: "qwen3.5:4b" });
  const m = api.readConfig().providers.find((x) => x.id === "ollama").models[0];
  ok(r.ok !== false && m.alias === "claude-qwen3.5:4b" && JSON.stringify(api.listedIds(m)) === '["claude-qwen3.5:4b"]',
     "an Ollama id like qwen3.5:4b is listed as claude-qwen3.5:4b (128k from the preset): " + api.listedIds(m).join(","));
  const sum = await h["cdb-cm:pref-read"](okSenderEv);
  const so = (sum.providers || []).find((x) => x.id === "ollama") || {};
  ok(so.keyOk === true && so.noKey === true, "the Community Features summary sees it as fine (not counted as missing a key)");
  await api.whenRouting();
  const rp = gwRoutes(sandbox).providers.find((x) => x.id === "ollama");
  ok(rp.noKey === true && rp.apiKey === "" && rp.models[0].id === "qwen3.5:4b" && rp.models[0].alias === "claude-qwen3.5:4b" && rp.models[0].window === 128000,
     "the gateway's routes carry noKey, the bare id and its 128k window");
  ok(await throws(() => api.modelGuard("claude-qwen3.5:4b", { options: { env: {} } }), /claude-qwen3\.5:4b cannot run/),
     "and the guard knows it as a custom id (colon and all)");
  // The three Settings actions send NO key headers for it.
  sandbox.__fetchCalls.length = 0;
  sandbox.__fetchImpl = (url) => Promise.resolve(new Response(/models/.test(url) ? JSON.stringify({ object: "list", data: [{ id: "qwen3.5:4b", object: "model" }] }) : JSON.stringify({ id: "msg" }), { status: 200 }));
  const t = await h["cdb-cm:provider-test"](okSenderEv, "ollama");
  const l = await h["cdb-cm:models-list"](okSenderEv, "ollama");
  const e = await h["cdb-cm:effort-probe"](okSenderEv, "ollama", "qwen3.5:4b");
  const hk = (c) => Object.keys(c.init.headers || {}).map((k) => k.toLowerCase());
  ok(t.ok === true && l.ok === true && l.models[0].id === "qwen3.5:4b" && e.ok === true, "test, fetch models and detect run for a keyless provider");
  ok(sandbox.__fetchCalls.length >= 7 && sandbox.__fetchCalls.every((c) => !hk(c).includes("x-api-key") && !hk(c).includes("authorization")),
     "none of their " + sandbox.__fetchCalls.length + " requests carries an x-api-key or authorization header (not even an empty one)");
  ok(sandbox.__fetchCalls[1].url === "http://localhost:11434/v1/models", "fetch models asks the preset's /v1/models");
  // A key typed for it is stored and sent.
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ollama", baseUrl: "http://localhost:11434", noKey: true, apiKey: "sk-local-123" });
  sandbox.__fetchCalls.length = 0;
  await h["cdb-cm:provider-test"](okSenderEv, "ollama");
  ok(sandbox.__fetchCalls[0].init.headers["x-api-key"] === "sk-local-123" && gwRoutes(sandbox).providers.find((x) => x.id === "ollama").apiKey === "sk-local-123",
     "a key stored for a keyless provider is still sent");
  // Per save: a save that does not restate it drops it.
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ollama", baseUrl: "http://localhost:11434", apiKey: "" });
  ok(!("noKey" in jsonProvider("ollama")) && r.providers.find((x) => x.id === "ollama").noKey === false, "a save without noKey: true drops it");
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ollama", baseUrl: "http://localhost:11434", apiKey: "", noKey: "true" });
  ok(!("noKey" in jsonProvider("ollama")), "only the boolean true counts (\"true\" does not)");
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ollama", baseUrl: "http://localhost:11434", apiKey: "", noKey: true });
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ollama", baseUrl: "http://192.168.1.20:11434", apiKey: "" });
  ok(!("noKey" in jsonProvider("ollama")) && r.noKeyCleared === true, "an origin change that does not restate it drops it, and says so");
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ollama", baseUrl: "http://192.168.1.20:11434", apiKey: "", noKey: true });
  ok(r.providers.find((x) => x.id === "ollama").noKeyRemote === true, "keyless on a LAN address: noKeyRemote for the page's warning");
  rmSync(dir, { recursive: true, force: true });
}
{
  // A provider WITHOUT noKey and without a key still refuses; an 8-character key is a key.
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.json"), JSON.stringify({ customModels: { providers: [
    { id: "nokey", baseUrl: "https://a.example", models: [{ id: "x" }] },
    { id: "yes", baseUrl: "https://b.example", noKey: "yes", models: [{ id: "y" }] },
    { id: "eight", baseUrl: "https://c.example", apiKey: "12345678", models: [{ id: "z" }] }] } }));
  const { h, sandbox } = load(dir);
  sandbox.__fetchCalls.length = 0;
  for (const ch of ["cdb-cm:provider-test", "cdb-cm:models-list"]) {
    const r = await h[ch](okSenderEv, "nokey");
    ok(r.ok === false && /no API key/.test(r.error), ch + ": a provider without a key and without noKey is refused");
  }
  const r = await h["cdb-cm:effort-probe"](okSenderEv, "yes", "y");
  ok(r.ok === false && /no API key/.test(r.error) && sandbox.__fetchCalls.length === 0, "a hand-written noKey that is not true counts as no statement");
  const d = await h["cdb-cm:config-read"](okSenderEv);
  ok(d.providers.find((x) => x.id === "eight").keyOk === true, "an 8-character key is a key (the save rule, now also the page's)");
  rmSync(dir, { recursive: true, force: true });
}
{
  // The preset.
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  const { h } = load(dir);
  const r = await h["cdb-cm:config-read"](okSenderEv);
  const o = r.presets.find((x) => x.id === "ollama");
  ok(!!o && o.label === "Ollama (local)" && o.baseUrl === "http://localhost:11434" && o.modelsUrl === "http://localhost:11434/v1/models" &&
     o.noKey === true && o.context === "128k" && o.keyHint === "no key needed", "the Ollama preset: " + JSON.stringify(o));
  const ids = r.presets.map((x) => x.id);
  ok(ids.indexOf("ollama") === ids.indexOf("minimax") + 1 && ids.indexOf("opencode") === ids.indexOf("ollama") + 1 && ids[0] === "anthropic" && ids[ids.length - 1] === "gateway",
     "placed between MiniMax and OpenCode: " + ids.join(","));
  rmSync(dir, { recursive: true, force: true });
}
{
  // The loopback rule behind the "goes out without a key" warning.
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  const { api } = load(dir);
  const table = [["http://localhost:11434", true], ["http://localhost.:11434", true], ["http://LOCALHOST", true], ["http://127.0.0.1:8080", true],
    ["http://127.1.2.3", true], ["http://[::1]:11434", true], ["http://0.0.0.0:11434", false], ["http://192.168.1.20:11434", false],
    ["http://localhost.example.com", false], ["http://localhostx", false], ["https://api.example.com", false], ["not a url", false]];
  const bad = table.filter(([u, want]) => api.loopbackUrl(u) !== want);
  ok(bad.length === 0, "the loopback table holds: " + JSON.stringify(bad));
  rmSync(dir, { recursive: true, force: true });
}
{
  // Ids the gateway could not tell apart (case, a [...] suffix) are refused.
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  switchOn(dir);
  const { h, diag } = load(dir);
  await h["cdb-cm:provider-set"](okSenderEv, { id: "ds", baseUrl: "https://api.deepseek.com/anthropic", apiKey: "sk-test-1234567890" });
  await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "Foo-Model" });
  await h["cdb-cm:provider-set"](okSenderEv, { id: "gw", baseUrl: "https://gw.example/anthropic", apiKey: "sk-test-1234567890" });
  let r = await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "foo-model" });
  ok(r.ok === false && /differs from claude-Foo-Model only by case/.test(r.error), "model-set refuses an id that differs only by case (same provider): " + r.error);
  r = await h["cdb-cm:model-set"](okSenderEv, "gw", { id: "FOO-MODEL" });
  ok(r.ok === false && /only by case/.test(r.error), "and on another provider");
  // A hand-edited file with such a pair: the second is skipped, once in the log.
  const jp = join(dir, "claude-desktop-extra.json");
  const j = JSON.parse(readFileSync(jp, "utf8"));
  j.customModels.providers[1].models = [{ id: "foo-MODEL" }];
  writeFileSync(jp, JSON.stringify(j));
  const load2 = load(dir);
  const all = load2.api.readConfig().providers.flatMap((p) => p.models.map((m) => m.alias));
  ok(all.join(",") === "claude-Foo-Model" && load2.diag.some((l) => /foo-MODEL would be listed as claude-foo-MODEL, which differs from claude-Foo-Model only by case/.test(l)),
     "read from a hand-edited file: the colliding model is skipped with one log line: " + all.join(","));
  void diag;
  rmSync(dir, { recursive: true, force: true });
}
{
  // The main process and the gateway normalise ids the same way (one table, both functions).
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  const { api } = load(dir);
  const gctx = vm.createContext({ require: Module.createRequire(import.meta.url), process, Buffer, URL, setTimeout, clearTimeout, console });
  gctx.globalThis = gctx;
  vm.runInContext(readFileSync(join(ROOT, "js/custom_models_gateway.js"), "utf8"), gctx);
  const real = !/^\/\/ PLACEHOLDER/.test(readFileSync(join(ROOT, "js/custom_models_gateway.js"), "utf8"));
  if (real) {
    const g = gctx.__cdbCmGateway.create({ getRoutes: () => ({ providers: [] }), socketDir: dir, selftest: true });
    const table = ["claude-Foo", " claude-foo [1m] ", "claude-foo[1m][1m]", "claude-foo[a][b]", "claude-foo [x] [1m]", "claude-qwen3.5:4b",
      "CLAUDE-QWEN3.5:4B[1m]", "claude-x[a[b]]", "claude-x[]", "claude-x[1m]y", "  ", "claude-[1m]"];
    const diff = table.filter((s) => api.normId(s) !== g.internals.normModel(s));
    ok(diff.length === 0, "normId() (main) and normModel() (gateway) agree on every id of one table: " + JSON.stringify(diff.map((s) => [s, api.normId(s), g.internals.normModel(s)])));
  } else ok(true, "placeholder gateway: normalisation table skipped");
  rmSync(dir, { recursive: true, force: true });
}

// --- a retired alias never becomes an Anthropic web-search or small/fast model --------
{
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  mkdirSync(join(dir, "custom-models"), { mode: 0o700 });
  writeFileSync(join(dir, "custom-models", "aliases.json"), JSON.stringify({ aliases: ["claude-old-model", "claude-ds-flash"] }), { mode: 0o600 });
  writeFileSync(join(dir, "claude-desktop-extra.json"), JSON.stringify({ customModels: { enabled: true,
    webSearch: "claude-old-model", smallFastModel: "CLAUDE-Old-Model", providers: [
      { id: "ds", baseUrl: "https://api.deepseek.com/anthropic", apiKey: "sk-test-1234567890", models: [{ id: "ds-flash" }] }] } }));
  const { api, sandbox, on } = load(dir);
  const cfg = api.readConfig();
  ok(cfg.webSearch === "" && cfg.smallFastModel === "",
     "before any bootstrap a retired alias (any spelling) is not taken for an Anthropic model: webSearch \"" + cfg.webSearch + "\", smallFastModel \"" + cfg.smallFastModel + "\"");
  const env = await spawned(api);
  ok(routedTo(env, sandbox) && !("ANTHROPIC_SMALL_FAST_MODEL" in env) && !("webSearch" in gwRoutes(sandbox)) &&
     JSON.stringify(gwRoutes(sandbox).retired) === '["claude-old-model"]',
     "so the gateway gets no web-search substitution and the session no small/fast slot for it");
  // An Anthropic id the first bootstrap does not list: accepted before it,
  // and the routes are rebuilt when the bootstrap comes.
  const jp = join(dir, "claude-desktop-extra.json");
  const j = JSON.parse(readFileSync(jp, "utf8")); j.customModels.webSearch = "claude-sonnet-9"; delete j.customModels.smallFastModel;
  writeFileSync(jp, JSON.stringify(j));
  api.syncRoutes();
  ok(gwRoutes(sandbox).webSearch === "claude-sonnet-9", "setup: before a bootstrap, an unknown claude-* id that is not ours is taken as Anthropic's");
  const f = fakeWc("https://claude.ai/code");
  on["web-contents-created"]({}, f.wc);
  f.listeners["did-start-navigation"]({ url: "https://claude.ai/code", isMainFrame: true });
  f.wc.__body = { body: Buffer.from(JSON.stringify(bootstrap()), "utf8").toString("base64"), base64Encoded: true };
  f.dbgListeners.message({}, "Fetch.requestPaused", { requestId: "bb", request: { url: "https://claude.ai/api/bootstrap/org-1" }, responseStatusCode: 200, responseHeaders: [] });
  await settle();
  ok(!("webSearch" in gwRoutes(sandbox)), "after the bootstrap (which does not list it) the routes are rebuilt without it: " + JSON.stringify(gwRoutes(sandbox).webSearch));
  rmSync(dir, { recursive: true, force: true });
}

// --- startup lines reach the log even though the sink appears later -------------------
{
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS);
  switchOn(dir);
  mkdirSync(join(dir, "custom-models"), { recursive: true, mode: 0o700 });
  writeFileSync(join(dir, "custom-models", "routes.json"), "{}", { mode: 0o600 });
  const home = mkdtempSync(join(TMP, "cdb-cm-home-"));
  homes.push(home);
  mkdirSync(join(home, ".claude"));
  writeFileSync(join(home, ".claude", "settings.json"), JSON.stringify({ env: { ANTHROPIC_BASE_URL: "http://localhost:4000" } }));
  const r = load(dir, {}, { home, lateDiag: true });
  await settle();
  ok(r.diag.length === 0, "before \"ready\" nothing is written (no sink yet)");
  r.ready();
  await settle();
  ok(r.diag.some((l) => /removed .*routes\.json/.test(l)) && r.diag.some((l) => /installed \(main\)/.test(l)) &&
     r.diag.some((l) => /local forwarder is not started - another gateway is configured/.test(l)),
     "after \"ready\" the queued startup lines arrive: the leftover removed, installed, another gateway configured: " + r.diag.length + " line(s)");
  rmSync(dir, { recursive: true, force: true });
}
{
  // The live run of an older build lost these two (written before the sink
  // existed): a bad CDB_CUSTOM_MODELS_TRANSPORT and the forwarder's start line.
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS);
  switchOn(dir);
  const r = load(dir, { CDB_CUSTOM_MODELS_TRANSPORT: "bogus" }, { lateDiag: true });
  await settle(); await r.api.whenRouting();
  ok(r.diag.length === 0, "before \"ready\": nothing written yet");
  r.ready();
  await settle();
  ok(r.diag.some((l) => /CDB_CUSTOM_MODELS_TRANSPORT="bogus" is not tcp or unix - ignored/.test(l)) &&
     r.diag.some((l) => /routing: local forwarder listening/.test(l)),
     "after \"ready\" the transport warning and the forwarder's \"routing: ...\" start line both reach the log");
  rmSync(dir, { recursive: true, force: true });
}

// --- a start that never settles costs the safety bound once, not at every session ------
{
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS);
  switchOn(dir);
  const { api } = load(dir, {}, { gateway: "hang" });
  let t0 = Date.now();
  await spawned(api);
  const first = Date.now() - t0;
  t0 = Date.now();
  const second = await spawned(api);
  const again = Date.now() - t0;
  ok(first >= 2900 && again < 500 && !("ANTHROPIC_UNIX_SOCKET" in second) && /did not start within 3 s/.test(api.routingState().reason),
     "a hanging start: the first session waits the 3 s bound, the next does not wait again (" + first + " ms, then " + again + " ms): " + api.routingState().reason);
  rmSync(dir, { recursive: true, force: true });
}

// --- keyless provider with a short key: one rule with the gateway -----------------------
{
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.json"), JSON.stringify({ customModels: { providers: [
    { id: "kl", baseUrl: "http://localhost:11434", noKey: true, apiKey: "abc", models: [{ id: "m" }] },
    { id: "kd", baseUrl: "https://kd.example", apiKey: "abc", models: [{ id: "n" }] }] } }));
  const { h, sandbox } = load(dir);
  const d = await h["cdb-cm:config-read"](okSenderEv);
  const kl = d.providers.find((p) => p.id === "kl"), kd = d.providers.find((p) => p.id === "kd");
  ok(kl.keyOk === true && kl.keyNotNeeded === true && kd.keyOk === false, "noKey with a 3-character key: no key problem, shown as not needed; a keyed provider with it: a key problem");
  sandbox.__fetchCalls.length = 0;
  const t = await h["cdb-cm:provider-test"](okSenderEv, "kl");
  ok(t.ok === true && !("x-api-key" in sandbox.__fetchCalls[0].init.headers), "and the test sends no key for it (as the gateway does)");
  const t2 = await h["cdb-cm:provider-test"](okSenderEv, "kd");
  ok(t2.ok === false && /no API key/.test(t2.error) && sandbox.__fetchCalls.length === 1, "the keyed one is refused before any request");
  rmSync(dir, { recursive: true, force: true });
}

// --- another gateway in the query's settings or the project's settings -----------------
{
  const dir = mkdtempSync(join(TMP, "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS);
  switchOn(dir);
  const { api, sandbox } = load(dir);
  const managed = await spawned(api, {}, {}, { model: "claude-opus-5", managedSettings: { env: { ANTHROPIC_BASE_URL: "https://gw.corp.example" } } });
  ok(!("ANTHROPIC_UNIX_SOCKET" in managed), "managed settings with a gateway (the query's managedSettings): not routed");
  ok(await throws(() => spawned(api, {}, {}, { model: "claude-deepseek-flash", managedSettings: JSON.stringify({ env: { CLAUDE_CODE_USE_GATEWAY: "1" } }) }), /in managed settings/),
     "and a custom model there is refused, naming the managed settings");
  const proj = join(dir, "proj");
  mkdirSync(join(proj, ".claude"), { recursive: true });
  writeFileSync(join(proj, ".claude", "settings.local.json"), JSON.stringify({ env: { ANTHROPIC_BASE_URL: "http://localhost:4000" } }));
  const p1 = await spawned(api, {}, {}, { model: "claude-opus-5", cwd: proj });
  ok(!("ANTHROPIC_UNIX_SOCKET" in p1), "a gateway in the project's .claude/settings.local.json: not routed");
  ok(routedTo(await spawned(api, {}, {}, { model: "claude-opus-5", cwd: dir }), sandbox), "another project: routed");
  rmSync(dir, { recursive: true, force: true });
}

// --- CDP Fetch flow -----------------------------------------------------------
function fakeWc(url) {
  const sent = [];
  const listeners = {};
  const dbgListeners = {};
  const wc = {
    getURL: () => url,
    isDestroyed: () => false,
    on: (ev, fn) => { listeners[ev] = fn; },
    debugger: {
      attached: 0,
      detached: 0,
      listenerCalls: 0,
      attach: function () { this.attached++; },
      isAttached: function () { return this.attached > this.detached; },
      detach: function () { this.detached++; if (dbgListeners.detach) dbgListeners.detach({}, "target closed"); },
      on: function (ev, fn) { this.listenerCalls++; dbgListeners[ev] = fn; },
      sendCommand: (method, params) => {
        sent.push({ method, params });
        if (method === "Fetch.getResponseBody") return Promise.resolve(wc.__body);
        return Promise.resolve({});
      }
    }
  };
  return { wc, sent, listeners, dbgListeners };
}
async function settle() { await new Promise((r) => setTimeout(r, 10)); }
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS);
  switchOn(dir);
  const { on } = load(dir);
  ok(typeof on["web-contents-created"] === "function", "listens for web-contents-created");

  const other = fakeWc("https://example.com/");
  on["web-contents-created"]({}, other.wc);
  other.listeners["did-start-navigation"]({ url: "https://example.com/", isMainFrame: true });
  ok(other.wc.debugger.attached === 0, "a non-claude webContents is never attached");

  const f = fakeWc("https://claude.ai/code");
  on["web-contents-created"]({}, f.wc);
  f.listeners["did-start-navigation"]({ url: "https://claude.ai/code", isMainFrame: false });
  ok(f.wc.debugger.attached === 0, "a subframe navigation does not attach");
  f.listeners["did-start-navigation"]({ url: "https://claude.ai/code", isMainFrame: true });
  f.listeners["did-start-navigation"]({ url: "https://claude.ai/code", isMainFrame: true });
  ok(f.wc.debugger.attached === 1, "a claude.ai main-frame navigation attaches exactly once");
  const enable = f.sent.find((s) => s.method === "Fetch.enable");
  ok(!!enable && enable.params.patterns.every((p) => p.requestStage === "Response" && /(api|edge-api)\/bootstrap|model_selector_state/.test(p.urlPattern)),
     "Fetch.enable pauses only bootstrap and model-selection responses");
  ok(!!enable && enable.params.patterns.some((p) => p.urlPattern === "*://claude.ai/edge-api/bootstrap/*/app_start*") &&
     enable.params.patterns.some((p) => p.urlPattern === "*://claude.ai/api/bootstrap/*/app_start*") &&
     enable.params.patterns.some((p) => p.urlPattern === "*://claude.ai/api/bootstrap"),
     "both the /api and the /edge-api spellings of app_start (and the bare endpoint) are covered");
  ok(!!enable && !enable.params.patterns.some((p) => /bootstrap\/\*\/(system_prompts|current_user_access)/.test(p.urlPattern)) &&
     enable.params.patterns.some((p) => p.urlPattern === "*://claude.ai/api/organizations/*/model_selector_state/*"),
     "the other bootstrap sub-resources are not paused; the model-selection writes are");

  // A 200 bootstrap: fulfilled with the enriched body, hop headers dropped.
  const body = JSON.stringify(bootstrap());
  f.wc.__body = { body: Buffer.from(body, "utf8").toString("base64"), base64Encoded: true };
  f.sent.length = 0;
  f.dbgListeners.message({}, "Fetch.requestPaused", {
    requestId: "r1", request: { url: "https://claude.ai/api/bootstrap/org-1" }, responseStatusCode: 200,
    responseHeaders: [{ name: "Content-Type", value: "application/json" }, { name: "content-length", value: String(body.length) }, { name: "Content-Encoding", value: "br" }]
  });
  await settle();
  const ful = f.sent.find((s) => s.method === "Fetch.fulfillRequest");
  ok(!!ful && ful.params.requestId === "r1" && ful.params.responseCode === 200, "a 200 bootstrap is fulfilled");
  if (ful) {
    const names = ful.params.responseHeaders.map((h) => h.name.toLowerCase());
    ok(names.join(",") === "content-type", "content-length and content-encoding are dropped: " + names.join(","));
    const out = JSON.parse(Buffer.from(ful.params.body, "base64").toString("utf8"));
    const ccd = out.model_selector_config.find((s) => s.id === "ccd").models.map((m) => m.id);
    ok(ccd.join(",") === "claude-opus-5,claude-haiku-4-5-20251001,claude-opus-4-8,claude-deepseek-flash,claude-deepseek-flash[1m],claude-deepseek-pro[1m]",
       "the fulfilled body carries Anthropic's models then ours: " + ccd.join(","));
    ok(out.account && out.account.x === 1, "the rest of the bootstrap is preserved");
  }
  ok(!f.sent.some((s) => s.method === "Fetch.continueRequest"), "a fulfilled request is not also continued");

  // Non-200, error, and a body without the field: released untouched.
  f.sent.length = 0;
  f.dbgListeners.message({}, "Fetch.requestPaused", { requestId: "r2", request: { url: "x" }, responseStatusCode: 401, responseHeaders: [] });
  f.dbgListeners.message({}, "Fetch.requestPaused", { requestId: "r3", request: { url: "x" }, responseErrorReason: "Failed" });
  f.wc.__body = { body: JSON.stringify({ hello: 1 }), base64Encoded: false };
  f.dbgListeners.message({}, "Fetch.requestPaused", { requestId: "r4", request: { url: "x" }, responseStatusCode: 200, responseHeaders: [] });
  f.wc.__body = { body: "not json", base64Encoded: false };
  f.dbgListeners.message({}, "Fetch.requestPaused", { requestId: "r5", request: { url: "x" }, responseStatusCode: 200, responseHeaders: [] });
  await settle();
  const cont = f.sent.filter((s) => s.method === "Fetch.continueRequest").map((s) => s.params.requestId).sort().join(",");
  ok(cont === "r2,r3,r4,r5", "every non-patchable pause is continued: " + cont);
  ok(!f.sent.some((s) => s.method === "Fetch.fulfillRequest"), "nothing is fulfilled in those cases");

  // Detach -> re-attach on the next navigation.
  f.dbgListeners.detach({}, "target closed");
  f.listeners["did-start-navigation"]({ url: "https://claude.ai/code", isMainFrame: true });
  ok(f.wc.debugger.attached === 2, "re-attaches after a detach");

  // Legacy positional signature still works.
  const g = fakeWc("https://claude.com/code");
  on["web-contents-created"]({}, g.wc);
  g.listeners["did-start-navigation"]({}, "https://claude.com/code", false, true);
  ok(g.wc.debugger.attached === 1, "the positional did-start-navigation arguments are understood");
  rmSync(dir, { recursive: true, force: true });
}


// --- the Models panel's IPC: editing, secrets, locks -------------------------
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  switchOn(dir);
  const { h, sandbox, api } = load(dir);
  let r = await h["cdb-cm:config-read"](okSenderEv);
  ok(r.ok === true && r.configured === false && r.providers.length === 0 && Array.isArray(r.presets) && r.presets[0].id === "anthropic",
     "config-read on an empty profile: nothing configured, presets offered");
  ok(r.paths.secrets === join(dir, "custom-models", "secrets.json"), "config-read names the secrets file");

  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "bad id", baseUrl: "https://x", apiKey: "" });
  ok(r.ok === false && /provider id/.test(r.error), "a provider id with a space is refused");
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ds", baseUrl: "api.deepseek.com", apiKey: "" });
  ok(r.ok === false && /http/.test(r.error), "a base URL without a scheme is refused");
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ds", baseUrl: "https://api.deepseek.com/anthropic/", apiKey: "short" });
  ok(r.ok === false && /API key/.test(r.error), "a five-character key is refused");

  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ds", baseUrl: "https://api.deepseek.com/anthropic/", apiKey: "sk-secret-1234567890", preset: "deepseek" });
  ok(r.ok === true && r.providers.length === 1 && r.providers[0].id === "ds" && r.providers[0].keyOk === true && r.providers[0].keySource === "stored",
     "provider-set adds the provider with a stored key");
  ok(r.providers[0].preset === "deepseek" && r.providers[0].effort.join(",") === "low,high,max",
     "the preset is kept on the provider and gives it its effort levels");
  ok(r.presets.some((x) => x.id === "kimi") && r.presets.some((x) => x.id === "glm") && !r.presets.some((x) => Array.isArray(x.models)),
     "presets know endpoints, not model lists");
  const named = r.presets.filter((x) => x.id !== "gateway").map((x) => x.label.toLowerCase());
  ok(named.join("|") === named.slice().sort().join("|") && r.presets[r.presets.length - 1].id === "gateway",
     "presets are alphabetical by label, the hand-filled gateway last: " + named.join(", "));
  const opper = r.presets.find((x) => x.id === "opper");
  ok(opper && opper.baseUrl === "https://eu.gw.opper.ai" && opper.modelsUrl === "https://eu.gw.opper.ai/v1/models",
     "the Opper preset: EU gateway, its model list on the same host");
  const tr = r.presets.find((x) => x.id === "trustedrouter");
  ok(tr && tr.baseUrl === "https://api.trustedrouter.com" && new URL(tr.modelsUrl).origin === tr.baseUrl && new URL(tr.modelsUrl).pathname === "/v1/models",
     "the TrustedRouter preset: its model list on the same host");
  const oc = r.presets.find((x) => x.id === "opencode");
  const ocGo = r.presets.find((x) => x.id === "opencode-go");
  ok(oc && oc.label === "OpenCode Console (Zen)" && oc.baseUrl === "https://opencode.ai/inference/anthropic" &&
     oc.modelsUrl === "https://opencode.ai/inference/v1/models" && oc.sessionHeader === "x-opencode-session" &&
     oc.userAgent === "claude-desktop-extra/1.0" && oc.stripBillingHeader === true,
     "the OpenCode Console (Zen) preset carries endpoint, modelsUrl, x-opencode-session, userAgent and stripBillingHeader");
  ok(ocGo && ocGo.label === "OpenCode Go" && ocGo.baseUrl === "https://opencode.ai/inference/go/anthropic" &&
     ocGo.modelsUrl === "https://opencode.ai/inference/go/v1/models" && ocGo.sessionHeader === "x-opencode-session" &&
     ocGo.userAgent === "claude-desktop-extra/1.0" && ocGo.stripBillingHeader === true,
     "the OpenCode Go preset carries Go endpoint, modelsUrl, x-opencode-session, userAgent and stripBillingHeader");
  ok(r.webSearch === "" && r.webSearchLocked === false, "web search defaults to Anthropic");
  ok(r.configured === false && r.providers[0].models.length === 0, "a provider without a model is listed but not usable");
  const json = JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8"));
  ok(json.customModels.providers[0].apiKeyStored === true && !("apiKey" in json.customModels.providers[0]) &&
     json.customModels.providers[0].baseUrl === "https://api.deepseek.com/anthropic",
     "the .json carries apiKeyStored, not the key, and the trimmed URL");
  ok(!/sk-secret-1234567890/.test(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8")), "the key is not in the .json");
  const secretsPath = join(dir, "custom-models", "secrets.json");
  ok(JSON.parse(readFileSync(secretsPath, "utf8")).ds === "sk-secret-1234567890", "the key is in the secrets file");
  ok((statSync(secretsPath).mode & 0o777) === 0o600 && (statSync(join(dir, "custom-models")).mode & 0o777) === 0o700,
     "secrets.json is 0600 in a 0700 directory");
  ok(!/sk-secret/.test(JSON.stringify(r)), "no key value in the config-read answer");

  r = await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "deepseek-flash", name: "DeepSeek Flash", description: "", badge: "",
    thinking: true, vision: true, context: "1m", effortDefault: "xhigh" });
  ok(r.ok === true && r.configured === true && r.providers[0].models.length === 1 && r.providers[0].models[0].alias === "claude-deepseek-flash",
     "model-set adds the model and the provider becomes usable");
  const j2 = JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8"));
  ok(JSON.stringify(j2.customModels.providers[0].models[0]) === JSON.stringify({ id: "deepseek-flash", name: "DeepSeek Flash" }),
     "defaults (thinking, vision, xhigh, the preset's 1M context) are not written out: " + JSON.stringify(j2.customModels.providers[0].models[0]));
  // The DeepSeek preset knows its models are 1M: inherited, listed as [1m].
  ok(r.providers[0].context === "1m" && r.providers[0].models[0].context === "1m" &&
     JSON.stringify(r.providers[0].models[0].listedAs) === '["claude-deepseek-flash[1m]"]',
     "the model inherits the preset's 1M context and is listed as claude-deepseek-flash[1m]");
  r = await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "deepseek-flash", name: "DeepSeek Flash", context: "200k", effortDefault: "xhigh" });
  ok(r.ok === true && r.providers[0].models[0].context === "200k" &&
     JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8")).customModels.providers[0].models[0].context === "200k",
     "a context that differs from the provider's is written");
  r = await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "deepseek-flash", name: "DeepSeek Flash", context: "1m", effortDefault: "xhigh" });
  ok(r.ok === true && !("context" in JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8")).customModels.providers[0].models[0]),
     "back to the provider's value, the key is dropped again");
  // Effort levels live on the provider: the preset gave low/high/max, the
  // model inherits them and its default is the highest.
  ok(r.providers[0].effort.join(",") === "low,high,max" && r.providers[0].models[0].effort.join(",") === "low,high,max" &&
     r.providers[0].models[0].effortDefault === "max", "the model inherits the provider's (preset) effort levels, default max");
  ok(JSON.stringify(JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8")).customModels.providers[0].models[0]) ===
     JSON.stringify({ id: "deepseek-flash", name: "DeepSeek Flash" }),
     "neither the inherited levels nor the automatic default are written on the model");
  r = await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "deepseek-flash", name: "Flash", effortDefault: "high" });
  ok(r.ok === true && r.providers[0].models[0].effortDefault === "high" &&
     JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8")).customModels.providers[0].models[0].effortDefault === "high",
     "a default that differs from the automatic one is written");
  r = await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "deepseek-flash", name: "Flash", effortDefault: "xhigh" });
  ok(r.ok === true && r.providers[0].models[0].effortDefault === "max", "a default outside the provider's levels falls back");
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ds", baseUrl: "https://api.deepseek.com/anthropic", apiKey: "", effort: ["low", "max"] });
  ok(r.ok === true && r.providers[0].effort.join(",") === "low,max" && r.providers[0].models[0].effort.join(",") === "low,max",
     "provider-set changes the levels for every model of the provider");
  ok(JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8")).customModels.providers[0].effort.join(",") === "low,max",
     "and writes them on the provider");
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ds", baseUrl: "https://api.deepseek.com/anthropic", apiKey: "", effort: [] });
  ok(r.ok === false && /at least one/.test(r.error), "an empty level list is refused");
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ds", baseUrl: "https://api.deepseek.com/anthropic", apiKey: "", effort: ["low", "high", "max"] });
  r = await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "deepseek-flash", name: "Flash", thinking: false, vision: false, effortDefault: "high" });
  ok(r.ok === true && r.providers[0].models.length === 1 && r.providers[0].models[0].name === "Flash" && r.providers[0].models[0].thinking === false,
     "model-set on an existing id updates in place");
  r = await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "bad id" });
  ok(r.ok === false && /model id/.test(r.error), "a bad model id is refused");
  r = await h["cdb-cm:model-set"](okSenderEv, "nope", { id: "x" });
  ok(r.ok === false && /not in/.test(r.error), "a model for an unknown provider is refused");

  // Editing the provider without a key keeps the stored one; the enabled
  // switch now works since a model exists.
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ds", baseUrl: "https://api.deepseek.com/anthropic", apiKey: "" });
  ok(r.ok === true && r.providers[0].keyOk === true && r.providers[0].keySource === "stored",
     "an empty key field keeps the stored key");
  r = await h["cdb-cm:websearch-set"](okSenderEv, "nope");
  ok(r.ok === false && /neither/.test(r.error), "web search only accepts a configured model or an Anthropic id");
  r = await h["cdb-cm:websearch-set"](okSenderEv, "claude-opus-5");
  ok(r.ok === true && r.webSearch === "claude-opus-5" && gwRoutes(sandbox).webSearch === "claude-opus-5",
     "an Anthropic id is accepted as the web-search target and handed to the gateway");
  r = await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "nosearch", webSearch: false });
  ok(r.ok === true && r.providers[0].models[1].webSearch === false, "a model can be marked without the web search tool");
  r = await h["cdb-cm:websearch-set"](okSenderEv, "nosearch");
  ok(r.ok === false && /without the web search tool/.test(r.error), "and is then refused as the web-search target");
  ok(JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8")).customModels.providers[0].models[1].webSearch === false,
     "webSearch:false is written out");
  await h["cdb-cm:model-delete"](okSenderEv, "ds", "nosearch");
  r = await h["cdb-cm:websearch-set"](okSenderEv, "deepseek-flash");
  ok(r.ok === true && r.webSearch === "claude-deepseek-flash", "websearch-set stores the alias");
  ok(JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8")).customModels.webSearch === "claude-deepseek-flash",
     "as customModels.webSearch in the .json");
  ok(gwRoutes(sandbox).webSearch === "claude-deepseek-flash", "and hands it to the gateway");
  r = await h["cdb-cm:websearch-set"](okSenderEv, "");
  ok(r.ok === true && r.webSearch === "" && !("webSearch" in JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8")).customModels),
     "an empty value goes back to Anthropic and drops the key");

  // The small/fast slot: ANTHROPIC_SMALL_FAST_MODEL. Unlike webSearch, no tool
  // restriction - a model marked webSearch:false still qualifies, since the
  // slot covers WebFetch and the mid-turn classifier, not web search.
  ok(r.smallFastModel === "" && r.smallFastModelLocked === false, "the small/fast slot defaults to Anthropic");
  ok(!("ANTHROPIC_SMALL_FAST_MODEL" in await spawned(api)), "and is absent from the CLI env when unset");
  r = await h["cdb-cm:smallfast-set"](okSenderEv, "nope");
  ok(r.ok === false && /neither/.test(r.error), "the small/fast slot only accepts a configured model or an Anthropic id");
  r = await h["cdb-cm:smallfast-set"](okSenderEv, "claude-opus-5");
  ok(r.ok === true && r.smallFastModel === "claude-opus-5" && (await spawned(api)).ANTHROPIC_SMALL_FAST_MODEL === "claude-opus-5",
     "an Anthropic id is accepted as the small/fast model and lands in the CLI env");
  r = await h["cdb-cm:smallfast-set"](okSenderEv, "deepseek-flash");
  ok(r.ok === true && r.smallFastModel === "claude-deepseek-flash", "a custom alias is resolved and stored");
  ok(JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8")).customModels.smallFastModel === "claude-deepseek-flash",
     "as customModels.smallFastModel in the .json");
  ok((await spawned(api)).ANTHROPIC_SMALL_FAST_MODEL === "claude-deepseek-flash", "and is injected as ANTHROPIC_SMALL_FAST_MODEL in the CLI env");
  // A model marked without the web search tool is allowed for the slot (it is
  // not web search): the tool restriction is webSearch's, not the slot's.
  r = await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "nosearch", webSearch: false });
  r = await h["cdb-cm:smallfast-set"](okSenderEv, "nosearch");
  ok(r.ok === true && r.smallFastModel === "claude-nosearch", "a model without the web search tool is accepted for the small/fast slot");
  await h["cdb-cm:model-delete"](okSenderEv, "ds", "nosearch");
  // The [1m] twin is stripped: the small/fast slot runs the base id.
  r = await h["cdb-cm:smallfast-set"](okSenderEv, "deepseek-flash[1m]");
  ok(r.ok === true && r.smallFastModel === "claude-deepseek-flash", "the [1m] twin is resolved to the base alias");
  r = await h["cdb-cm:smallfast-set"](okSenderEv, "");
  ok(r.ok === true && r.smallFastModel === "" && !("smallFastModel" in JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8")).customModels),
     "an empty value goes back to Anthropic and drops the key");

  r = await h["cdb-cm:pref-set"](okSenderEv, false);
  ok(r.ok === true && r.enabled === false, "the switch works once a model exists");
  ok(JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8")).customModels.providers.length === 1,
     "flipping the switch keeps the providers");

  // The provider's model list: preset URL first, then the generic candidates;
  // both response shapes understood.
  sandbox.__fetchCalls.length = 0;
  sandbox.__fetchImpl = (url) => Promise.resolve(url === "https://api.deepseek.com/v1/models"
    ? new Response(JSON.stringify({ object: "list", data: [{ id: "deepseek-flash" }, { id: "deepseek-v4-pro" }, { id: "bad id" }] }), { status: 200 })
    : new Response("{}", { status: 404 }));
  r = await h["cdb-cm:models-list"](okSenderEv, "ds");
  ok(r.ok === true && r.source === "https://api.deepseek.com/v1/models" && r.models.map((m) => m.id).join(",") === "deepseek-flash,deepseek-v4-pro",
     "models-list asks the preset's URL first and keeps only plain ids: " + JSON.stringify(r));
  ok(sandbox.__fetchCalls[0].init.method === "GET" && sandbox.__fetchCalls[0].init.headers.authorization === "Bearer sk-secret-1234567890" &&
     sandbox.__fetchCalls[0].init.headers["x-api-key"] === "sk-secret-1234567890", "with the key as Bearer and x-api-key");
  // OpenRouter's shape: name is a display name, context_length settles the context mode.
  sandbox.__fetchCalls.length = 0;
  sandbox.__fetchImpl = () => Promise.resolve(new Response(JSON.stringify({ data: [
    { id: "qwen/qwen3.8-max-0902", name: "Qwen: Qwen3.8 Max", context_length: 1000000 },
    { id: "z-ai/glm-5.3", name: "Z.ai: GLM 5.3", context_length: 1310720 },
    { id: "inference-net/small", name: "Small", context_length: 128000 },
    { id: "~z-ai/glm-latest", name: "alias", context_length: 1310720 }] }), { status: 200 }));
  r = await h["cdb-cm:models-list"](okSenderEv, "ds");
  ok(r.ok === true && r.models.length === 3 && r.models[0].id === "qwen/qwen3.8-max-0902" && r.models[0].name === "Qwen: Qwen3.8 Max" &&
     r.models[0].context === "1m" && r.models[1].context === "1m" && r.models[2].context === "128k",
     "an OpenRouter listing: name as display name, 1m from a context_length of 1M+, 128000 -> 128k, aliases with ~ dropped: " + JSON.stringify(r.models));
  ok(!("anthropic-version" in sandbox.__fetchCalls[0].init.headers), "the first try carries no anthropic-version - it flips OpenRouter into its paginated Anthropic shape");
  // The Anthropic Models API shape: 20 per page, has_more/last_id, ?after_id= - every page is fetched.
  sandbox.__fetchCalls.length = 0;
  sandbox.__fetchImpl = (url) => {
    const after = /after_id=([^&]+)/.exec(url);
    const page = after ? (after[1] === "b" ? 2 : 3) : 1;
    const body = page === 1 ? { data: [{ id: "a" }, { id: "b" }], has_more: true, first_id: "a", last_id: "b" }
      : page === 2 ? { data: [{ id: "c" }, { id: "b" }], has_more: true, first_id: "c", last_id: "d" }
      : { data: [{ id: "e" }], has_more: false, first_id: "e", last_id: "e" };
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  };
  r = await h["cdb-cm:models-list"](okSenderEv, "ds");
  ok(r.ok === true && r.models.map((m) => m.id).join(",") === "a,b,c,e" && sandbox.__fetchCalls.length === 3 &&
     /after_id=b$/.test(sandbox.__fetchCalls[1].url) && /after_id=d$/.test(sandbox.__fetchCalls[2].url),
     "a paginated (has_more/last_id) listing is followed page by page, duplicates dropped: " + JSON.stringify(r.models.map((m) => m.id)) + " " + sandbox.__fetchCalls.map((c) => c.url).join(" "));
  sandbox.__fetchCalls.length = 0;
  sandbox.__fetchImpl = (url) => Promise.resolve(url === "https://api.deepseek.com/models"
    ? new Response(JSON.stringify({ data: [{ id: "m1", display_name: "Model One" }] }), { status: 200 })
    : new Response("nope", { status: 404 }));
  r = await h["cdb-cm:models-list"](okSenderEv, "ds");
  ok(r.ok === true && r.source === "https://api.deepseek.com/models" && r.models[0].name === "Model One" &&
     sandbox.__fetchCalls.map((c) => c.url).join(" ") === "https://api.deepseek.com/v1/models https://api.deepseek.com/v1/models https://api.deepseek.com/anthropic/v1/models https://api.deepseek.com/anthropic/v1/models https://api.deepseek.com/models" &&
     !("anthropic-version" in sandbox.__fetchCalls[0].init.headers) && sandbox.__fetchCalls[1].init.headers["anthropic-version"] === "2023-06-01",
     "falls through the candidates in order, each tried without then with anthropic-version and reads display_name: " + sandbox.__fetchCalls.map((c) => c.url).join(" "));
  sandbox.__fetchImpl = () => Promise.resolve(new Response("nope", { status: 404 }));
  r = await h["cdb-cm:models-list"](okSenderEv, "ds");
  ok(r.ok === false && /no model list found/.test(r.error) && /HTTP 404/.test(r.error), "every candidate failing is reported with the attempts");
  sandbox.__fetchImpl = () => Promise.resolve(new Response(JSON.stringify({ id: "msg" }), { status: 200 }));

  // A LiteLLM-based gateway: bare OpenAI rows at /v1/models, what each model
  // is at /v1/model/info (one row per deployment, so names repeat).
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "gw", baseUrl: "https://gw.example", apiKey: "gw-secret-1234567890", preset: "gateway" });
  ok(r.ok === true, "a gateway provider is saved: " + JSON.stringify(r));
  const gwList = { object: "list", data: ["chat-1m", "chat-262k", "no-vision", "no-reasoning", "unknown-caps", "whisper", "embed", "not-in-info"]
    .map((id) => ({ id, object: "model", created: 1677610602, owned_by: "openai" })) };
  const gwInfo = { data: [
    { model_name: "chat-1m", model_info: { mode: "chat", max_input_tokens: 1048576, supports_vision: true, supports_reasoning: true } },
    { model_name: "chat-1m", model_info: { mode: "chat", max_input_tokens: 32768, supports_vision: false, supports_reasoning: false } },
    { model_name: "chat-262k", model_info: { mode: "chat", max_input_tokens: 262144, supports_vision: true, supports_reasoning: true } },
    { model_name: "no-vision", model_info: { mode: "chat", max_input_tokens: 1048576, supports_vision: false, supports_reasoning: true } },
    { model_name: "no-reasoning", model_info: { mode: "chat", max_input_tokens: 131072, supports_vision: true, supports_reasoning: false } },
    { model_name: "unknown-caps", model_info: { mode: "chat" } },
    { model_name: "whisper", model_info: { mode: "audio_transcription" } },
    { model_name: "embed", model_info: { mode: "embedding", max_input_tokens: 40960 } }] };
  sandbox.__fetchCalls.length = 0;
  sandbox.__fetchImpl = (url) => Promise.resolve(
    url === "https://gw.example/v1/models" ? new Response(JSON.stringify(gwList), { status: 200 })
      : url === "https://gw.example/v1/model/info" ? new Response(JSON.stringify(gwInfo), { status: 200 })
      : new Response("nope", { status: 404 }));
  r = await h["cdb-cm:models-list"](okSenderEv, "gw");
  const byId = Object.fromEntries((r.models || []).map((m) => [m.id, m]));
  ok(r.ok === true && r.source === "https://gw.example/v1/models" && r.infoSource === "https://gw.example/v1/model/info",
     "a gateway's list is completed from its /v1/model/info: " + JSON.stringify(r));
  ok(r.models.map((m) => m.id).join(",") === "chat-1m,chat-262k,no-vision,no-reasoning,unknown-caps,not-in-info" &&
     r.hidden.map((x) => x.id + ":" + x.mode).join(",") === "whisper:audio_transcription,embed:embedding",
     "models the gateway says are not chat models are left out and reported: " + JSON.stringify(r.hidden));
  ok(byId["chat-1m"].context === "1m" && byId["chat-262k"].context === "200k" && byId["no-reasoning"].context === "128k" &&
     !("vision" in byId["chat-1m"]) && !("thinking" in byId["chat-1m"]),
     "max_input_tokens sets the context (the largest size at or below it: 262144 -> 200k, 131072 -> 128k), the first row of a repeated name wins: " + JSON.stringify(byId["chat-1m"]));
  ok(byId["no-vision"].vision === false && !("thinking" in byId["no-vision"]) && byId["no-reasoning"].thinking === false && !("vision" in byId["no-reasoning"]),
     "supports_vision / supports_reasoning false turn vision / thinking off");
  ok(!("context" in byId["unknown-caps"]) && !("vision" in byId["unknown-caps"]) && !("thinking" in byId["unknown-caps"]) &&
     JSON.stringify(byId["not-in-info"]) === JSON.stringify({ id: "not-in-info", name: "not-in-info" }),
     "a field the gateway does not state keeps the app's default");
  ok(sandbox.__fetchCalls.length === 2 && sandbox.__fetchCalls[1].init.method === "GET" &&
     sandbox.__fetchCalls[1].init.headers.authorization === "Bearer gw-secret-1234567890",
     "one GET on the same host, with the key: " + sandbox.__fetchCalls.map((c) => c.url).join(" "));
  sandbox.__fetchCalls.length = 0;
  sandbox.__fetchImpl = (url) => Promise.resolve(url === "https://gw.example/v1/models"
    ? new Response(JSON.stringify(gwList), { status: 200 }) : new Response("nope", { status: 404 }));
  r = await h["cdb-cm:models-list"](okSenderEv, "gw");
  ok(r.ok === true && r.models.length === 8 && !("hidden" in r) && !("infoSource" in r) && r.models.every((m) => !m.context),
     "no /v1/model/info: the list stays as the listing gave it");
  sandbox.__fetchImpl = (url) => Promise.resolve(url === "https://gw.example/v1/models"
    ? new Response(JSON.stringify(gwList), { status: 200 }) : new Response("<html>not json</html>", { status: 200 }));
  r = await h["cdb-cm:models-list"](okSenderEv, "gw");
  ok(r.ok === true && r.models.length === 8 && !("hidden" in r), "a /v1/model/info answer that is not that shape is ignored");
  // The info body cut off mid-read (the 15 s abort): the list is kept.
  sandbox.__fetchImpl = (url) => Promise.resolve(url === "https://gw.example/v1/models"
    ? new Response(JSON.stringify(gwList), { status: 200 })
    : { status: 200, ok: true, headers: new Headers(), text: () => Promise.reject(Object.assign(new Error("aborted"), { name: "AbortError" })) });
  r = await h["cdb-cm:models-list"](okSenderEv, "gw").catch((e) => ({ threw: e.message }));
  ok(r.ok === true && r.models.length === 8 && !("hidden" in r), "a /v1/model/info body that fails to arrive leaves the list as it was: " + JSON.stringify(r).slice(0, 200));
  // A redirect off the host: the key is not carried along, the list is kept.
  // The stub follows the redirect itself, as fetch does, unless the request
  // asks for redirect: "manual".
  sandbox.__fetchCalls.length = 0;
  sandbox.__fetchImpl = (url, init) => {
    if (url === "https://gw.example/v1/models") return Promise.resolve(new Response(JSON.stringify(gwList), { status: 200 }));
    if (url !== "https://gw.example/v1/model/info") return Promise.resolve(new Response("nope", { status: 404 }));
    if (init && init.redirect === "manual") return Promise.resolve(new Response("", { status: 302, headers: { location: "https://elsewhere.example/v1/model/info" } }));
    sandbox.__fetchCalls.push({ url: "https://elsewhere.example/v1/model/info", init });
    return Promise.resolve(new Response(JSON.stringify(gwInfo), { status: 200 }));
  };
  r = await h["cdb-cm:models-list"](okSenderEv, "gw").catch((e) => ({ threw: e.message }));
  ok(r.ok === true && r.models.length === 8 && !("hidden" in r) && !sandbox.__fetchCalls.some((c) => c.url.indexOf("elsewhere.example") !== -1),
     "a /v1/model/info redirect to another host is not followed: " + sandbox.__fetchCalls.map((c) => c.url).join(" "));
  // Every model's context already listed (OpenRouter): no /v1/model/info.
  sandbox.__fetchCalls.length = 0;
  sandbox.__fetchImpl = (url) => Promise.resolve(url === "https://gw.example/v1/models"
    ? new Response(JSON.stringify({ data: [{ id: "a", context_length: 200000 }, { id: "b", context_length: 1000000 }] }), { status: 200 })
    : new Response(JSON.stringify(gwInfo), { status: 200 }));
  r = await h["cdb-cm:models-list"](okSenderEv, "gw");
  ok(r.ok === true && r.models.length === 2 && sandbox.__fetchCalls.length === 1 && !("infoSource" in r),
     "a list that states every model's context is not completed from /v1/model/info: " + sandbox.__fetchCalls.map((c) => c.url).join(" "));
  r = await h["cdb-cm:provider-delete"](okSenderEv, "gw");
  ok(r.ok === true, "the gateway provider is removed again");
  // OpenCode's shape: limit.context, modalities.input, capabilities.reasoning.supported.
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ocgo", baseUrl: "https://opencode.ai/inference/go/anthropic", apiKey: "oc_sk_secret_123456", preset: "opencode-go" });
  ok(r.ok === true, "an OpenCode Go provider is saved");
  sandbox.__fetchCalls.length = 0;
  sandbox.__fetchImpl = () => Promise.resolve(new Response(JSON.stringify({ object: "list", data: [
    { id: "deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash 1017", modalities: { input: ["text", "image/jpeg"] }, capabilities: { reasoning: { supported: true } }, limit: { context: 1000000 } },
    { id: "glm-5.3", name: "GLM-5.3", modalities: { input: ["text"] }, capabilities: { reasoning: { supported: true } }, limit: { context: 1000000 } },
    { id: "small-model", name: "Small Model", modalities: { input: ["text"] }, capabilities: { reasoning: { supported: false } }, limit: { context: 200000 } },
    { id: "explicit-len", name: "Explicit", context_length: 200000, limit: { context: 1000000 } },
    { id: "zero-len", name: "Zero Len", context_length: 0, modalities: { input: [] }, capabilities: { reasoning: false }, limit: { context: 1000000 } }
  ] }), { status: 200 }));
  r = await h["cdb-cm:models-list"](okSenderEv, "ocgo");
  const ocById = Object.fromEntries((r.models || []).map((m) => [m.id, m]));
  ok(r.ok === true && ocById["deepseek-v4.1-flash"].context === "1m" && !("vision" in ocById["deepseek-v4.1-flash"]) && !("thinking" in ocById["deepseek-v4.1-flash"]),
     "OpenCode model metadata: 1M context from limit.context, vision/thinking kept on when supported: " + JSON.stringify(ocById["deepseek-v4.1-flash"]));
  ok(ocById["glm-5.3"].context === "1m" && ocById["glm-5.3"].vision === false && !("thinking" in ocById["glm-5.3"]),
     "OpenCode text-only model gets vision=false: " + JSON.stringify(ocById["glm-5.3"]));
  ok(ocById["small-model"].context === "200k" && ocById["small-model"].vision === false && ocById["small-model"].thinking === false,
     "OpenCode 200k non-reasoning model gets context=200k, vision=false, thinking=false: " + JSON.stringify(ocById["small-model"]));
  ok(ocById["explicit-len"].context === "200k", "explicit context_length wins over limit.context fallback");
  ok(ocById["zero-len"].context === "1m" && !("vision" in ocById["zero-len"]) && ocById["zero-len"].thinking === false,
     "context_length:0 falls back to limit.context, empty modalities.input keeps vision, flat reasoning:false sets thinking=false");
  r = await h["cdb-cm:provider-delete"](okSenderEv, "ocgo");
  ok(r.ok === true, "OpenCode Go test provider removed");
  sandbox.__fetchImpl = () => Promise.resolve(new Response(JSON.stringify({ id: "msg" }), { status: 200 }));

  // Anthropic's own API serves no /v1/model/info: not asked.
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "antinfo", baseUrl: "https://api.anthropic.com", apiKey: "sk-ant-api-1234567890" });
  ok(r.ok === true, "an Anthropic API provider is saved: " + JSON.stringify(r).slice(0, 200));
  sandbox.__fetchCalls.length = 0;
  sandbox.__fetchImpl = (url) => Promise.resolve(url.indexOf("/v1/models") !== -1
    ? new Response(JSON.stringify({ data: [{ id: "claude-x", display_name: "X" }] }), { status: 200 })
    : new Response(JSON.stringify(gwInfo), { status: 200 }));
  r = await h["cdb-cm:models-list"](okSenderEv, "antinfo");
  ok(r.ok === true && r.models.length === 1 && !sandbox.__fetchCalls.some((c) => c.url.indexOf("/v1/model/info") !== -1),
     "Anthropic's API is not asked for /v1/model/info: " + sandbox.__fetchCalls.map((c) => c.url).join(" "));
  r = await h["cdb-cm:provider-delete"](okSenderEv, "antinfo");
  ok(r.ok === true, "the Anthropic API provider is removed again");
  sandbox.__fetchImpl = () => Promise.resolve(new Response(JSON.stringify({ id: "msg" }), { status: 200 }));

  // The connectivity test: a minimal request to the first model with the stored key.
  sandbox.__fetchCalls.length = 0;
  r = await h["cdb-cm:provider-test"](okSenderEv, "ds");
  ok(r.ok === true && r.status === 200 && r.model === "deepseek-flash", "provider-test reports the answer");
  const call = sandbox.__fetchCalls[0];
  ok(call && call.url === "https://api.deepseek.com/anthropic/v1/messages" && call.init.headers["x-api-key"] === "sk-secret-1234567890" &&
     JSON.parse(call.init.body).model === "deepseek-flash",
     "it posts to <baseUrl>/v1/messages with the stored key");
  ok(JSON.parse(call.init.body).max_tokens === 16,
     "with max_tokens 16, the floor some upstreams enforce (OpenRouter's meta/muse-spark refuses less), not 1: " + JSON.parse(call.init.body).max_tokens);
  sandbox.__fetchImpl = () => Promise.resolve(new Response(JSON.stringify({ error: { message: "invalid api key" } }), { status: 401 }));
  r = await h["cdb-cm:provider-test"](okSenderEv, "ds");
  ok(r.ok === false && r.status === 401 && /invalid api key/.test(r.error), "a provider error is reported with its message");
  r = await h["cdb-cm:provider-test"](okSenderEv, "nope");
  ok(r.ok === false && /unknown provider/.test(r.error), "testing an unknown provider is refused");

  // The effort probe: one token per level, the provider's verdicts collected.
  sandbox.__fetchCalls.length = 0;
  sandbox.__fetchImpl = (url, init) => {
    const lv = JSON.parse(init.body).output_config.effort;
    return Promise.resolve(lv === "medium" || lv === "xhigh"
      ? new Response(JSON.stringify({ error: { message: "invalid reasoning_effort: " + lv } }), { status: 400 })
      : new Response("{}", { status: 200 }));
  };
  r = await h["cdb-cm:effort-probe"](okSenderEv, "ds", "");
  ok(r.ok === true && r.accepted.join(",") === "low,high,max" && Object.keys(r.rejected).join(",") === "medium,xhigh",
     "effort-probe (first model of the provider) reports the accepted levels and the refused ones: " + JSON.stringify(r));
  ok(sandbox.__fetchCalls.length === 5 && sandbox.__fetchCalls.every((c) => { const b = JSON.parse(c.init.body);
       return b.thinking.type === "enabled" && b.thinking.budget_tokens >= 1024 && b.thinking.budget_tokens < b.max_tokens && b.max_tokens <= 1025; }),
     "five minimal requests with thinking on, each valid for a strict endpoint (1024 <= budget < max_tokens)");
  sandbox.__fetchCalls.length = 0;
  sandbox.__fetchImpl = () => Promise.resolve(new Response("{}", { status: 200 }));
  r = await h["cdb-cm:effort-probe"](okSenderEv, "ds", "anthropic/claude-fable-5-2");
  ok(r.ok === true && sandbox.__fetchCalls.length === 5 && sandbox.__fetchCalls.every((c) => {
       const b = JSON.parse(c.init.body);
       return b.thinking && b.thinking.type === "adaptive" && !("budget_tokens" in b.thinking); }),
     "effort-probe on adaptive Claude models sends thinking:adaptive instead of budget_tokens");
  sandbox.__fetchCalls.length = 0;
  r = await h["cdb-cm:effort-probe"](okSenderEv, "ds", "claude-opus-5-5");
  ok(r.ok === true && sandbox.__fetchCalls.every((c) => JSON.parse(c.init.body).thinking.type === "adaptive"),
     "and on bare claude-opus-5-5");
  sandbox.__fetchCalls.length = 0;
  r = await h["cdb-cm:effort-probe"](okSenderEv, "ds", "anthropic/claude-opus-4-5");
  ok(r.ok === true && sandbox.__fetchCalls.every((c) => JSON.parse(c.init.body).thinking.type === "enabled" && JSON.parse(c.init.body).thinking.budget_tokens === 1024),
     "effort-probe on pre-adaptive Opus 4.5 keeps budget_tokens");
  await h["cdb-cm:provider-set"](okSenderEv, { id: "adp", baseUrl: "https://gw.example", apiKey: "sk-adp-1234567890" });
  await h["cdb-cm:model-set"](okSenderEv, "adp", { id: "anthropic/claude-opus-4.6:thinking" });
  sandbox.__fetchCalls.length = 0;
  sandbox.__fetchImpl = (_u, init) => {
    const lv = JSON.parse(init.body).output_config.effort;
    return Promise.resolve(lv === "xhigh"
      ? new Response(JSON.stringify({ error: { message: "unsupported effort: xhigh" } }), { status: 400 })
      : new Response("{}", { status: 200 }));
  };
  r = await h["cdb-cm:effort-probe"](okSenderEv, "adp", "");
  ok(r.ok === true && r.accepted.join(",") === "low,medium,high,max" && Object.keys(r.rejected).join(",") === "xhigh" &&
     sandbox.__fetchCalls.every((c) => JSON.parse(c.init.body).thinking.type === "adaptive"),
     "effort-probe with empty modelId defaults to p.models[0], probes adaptive with :tag, and collects partial refusals");
  await h["cdb-cm:provider-delete"](okSenderEv, "adp");
  sandbox.__fetchImpl = () => Promise.resolve(new Response(JSON.stringify({ error: { message: "invalid api key" } }), { status: 401 }));
  r = await h["cdb-cm:effort-probe"](okSenderEv, "ds", "deepseek-flash");
  ok(r.ok === false && /invalid api key/.test(r.error), "every level refused for one reason reports that reason, not 'no level'");
  sandbox.__fetchImpl = () => Promise.resolve(new Response("{}", { status: 200 }));

  // Delete: model, then provider (with its secret).
  r = await h["cdb-cm:model-delete"](okSenderEv, "ds", "deepseek-flash");
  ok(r.ok === true && r.providers[0].models.length === 0 && r.configured === false, "model-delete empties the provider");
  r = await h["cdb-cm:provider-delete"](okSenderEv, "ds");
  ok(r.ok === true && r.providers.length === 0, "provider-delete removes it");
  ok(!("ds" in JSON.parse(readFileSync(secretsPath, "utf8"))), "and its secret");
  const j3 = JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8"));
  ok(!("customModels" in j3) || !("providers" in j3.customModels), "an emptied provider list is dropped from the .json");
  rmSync(dir, { recursive: true, force: true });
}

// --- per-provider User-Agent and billing-line switch ---------------------------------
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  switchOn(dir);
  const { h, sandbox } = load(dir);
  const routes = () => gwRoutes(sandbox);
  const jsonProvider = (id) => JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8")).customModels.providers.find((p) => p.id === id);
  let r = await h["cdb-cm:provider-set"](okSenderEv, { id: "or", baseUrl: "https://openrouter.ai/api", apiKey: "sk-or-1234567890",
    userAgent: " MyAgent/1.0 ", stripBillingHeader: true });
  ok(r.ok === true && r.providers[0].userAgent === "MyAgent/1.0" && r.providers[0].stripBillingHeader === true,
     "the panel saves userAgent (trimmed) and stripBillingHeader, and reads them back: " + JSON.stringify(r.providers && r.providers[0]));
  await h["cdb-cm:model-set"](okSenderEv, "or", { id: "meta/muse-spark" });
  ok(routes().providers[0].userAgent === "MyAgent/1.0" && routes().providers[0].stripBillingHeader === true, "both reach the gateway's routes");
  sandbox.__fetchCalls.length = 0;
  await h["cdb-cm:provider-test"](okSenderEv, "or");
  await h["cdb-cm:models-list"](okSenderEv, "or");
  await h["cdb-cm:effort-probe"](okSenderEv, "or", "");
  ok(sandbox.__fetchCalls.length >= 3 && sandbox.__fetchCalls.every((c) => c.init.headers["user-agent"] === "MyAgent/1.0"),
     "the connection test, the model list and effort detection send it too: " + sandbox.__fetchCalls.map((c) => c.init.headers["user-agent"]).join(","));
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "or", baseUrl: "https://openrouter.ai/api", apiKey: "" });
  ok(r.ok === true && r.providers[0].userAgent === "MyAgent/1.0" && r.providers[0].stripBillingHeader === true, "an edit that does not name them keeps them");
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "or", baseUrl: "https://gw.example/api", apiKey: "" });
  ok(r.ok === true && r.providers[0].userAgent === "MyAgent/1.0", "the base URL moving to another host keeps the User-Agent - it is not a credential");
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "or", baseUrl: "https://gw.example/api", apiKey: "", userAgent: "", stripBillingHeader: false });
  ok(r.ok === true && r.providers[0].userAgent === "" && r.providers[0].stripBillingHeader === false &&
     !("userAgent" in jsonProvider("or")) && !("stripBillingHeader" in jsonProvider("or")), "an empty userAgent and false clear both from the .json");
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "or", baseUrl: "https://gw.example/api", apiKey: "", userAgent: "bad\r\nx-evil: 1" });
  ok(r.ok === false && /User-Agent/.test(r.error), "a User-Agent with a line break is refused: " + r.error);
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "or", baseUrl: "https://gw.example/api", apiKey: "", userAgent: "x".repeat(301) });
  ok(r.ok === false && /User-Agent/.test(r.error), "a User-Agent over 300 characters is refused");
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "or", baseUrl: "https://gw.example/api", apiKey: "", userAgent: "Agent/1.0 (ü)" });
  ok(r.ok === false && /User-Agent/.test(r.error), "a non-ASCII User-Agent is refused - fetch would fail every request");
  // Anthropic's API: the User-Agent applies; the switch does not (Anthropic uses the billing line).
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ant", baseUrl: "https://api.anthropic.com", apiKey: "sk-ant-api-1234567890",
    userAgent: "MyAgent/1.0", stripBillingHeader: true });
  await h["cdb-cm:model-set"](okSenderEv, "ant", { id: "claude-opus-5-5" });
  const ant = routes().providers.find((p) => p.id === "ant");
  ok(ant && ant.userAgent === "MyAgent/1.0" && !("stripBillingHeader" in ant) && r.providers.find((p) => p.id === "ant").stripBillingHeader === false,
     "on Anthropic's API the User-Agent applies and the billing switch does not: " + JSON.stringify(ant));
  rmSync(dir, { recursive: true, force: true });
}
{
  // Hand-written in the .jsonc: a valid value is used, over a User-Agent in headers; an invalid one is dropped with a warning.
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), `{ "customModels": { "enabled": true, "providers": [
    { "id": "gw", "baseUrl": "https://gw.example/anthropic", "apiKey": "sk-test-1234567890", "userAgent": "Hand/2.0",
      "headers": { "User-Agent": "from-headers/0" }, "models": [{ "id": "m1" }] },
    { "id": "bad", "baseUrl": "https://bad.example/anthropic", "apiKey": "sk-test-1234567890", "userAgent": "two\\nlines",
      "stripBillingHeader": "yes", "models": [{ "id": "m2" }] }] } }`);
  const { h, sandbox, diag } = load(dir);
  const cfg = await h["cdb-cm:config-read"](okSenderEv);
  const gw = cfg.providers.find((p) => p.id === "gw"), bad = cfg.providers.find((p) => p.id === "bad");
  ok(gw.userAgent === "Hand/2.0" && bad.userAgent === "" && bad.stripBillingHeader === false,
     "the .jsonc's userAgent is read; an invalid one and a non-boolean switch are dropped: " + JSON.stringify([gw.userAgent, bad.userAgent, bad.stripBillingHeader]));
  ok(diag.some((l) => /bad.*userAgent/.test(l)), "and the invalid one is reported in the log");
  sandbox.__fetchCalls.length = 0;
  await h["cdb-cm:provider-test"](okSenderEv, "gw");
  const sent = sandbox.__fetchCalls[0].init.headers;
  ok(Object.keys(sent).filter((k) => k.toLowerCase() === "user-agent").length === 1 && sent["user-agent"] === "Hand/2.0",
     "the app's own request carries one User-Agent, userAgent's: " + JSON.stringify(sent));
  rmSync(dir, { recursive: true, force: true });
}

// --- per-provider Session header (OpenCode Go and generic gateways) ------------------
{
  const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  switchOn(dir);
  const { h, sandbox, api } = load(dir);
  const routes = () => gwRoutes(sandbox);
  const jsonProvider = (id) => JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8")).customModels.providers.find((p) => p.id === id);

  let r = await h["cdb-cm:provider-set"](okSenderEv, { id: "gw", baseUrl: "https://gw.example/anthropic", apiKey: "sk-gw-1234567890",
    sessionHeader: " x-opencode-session " });
  ok(r.ok === true && r.providers[0].sessionHeader === "x-opencode-session",
     "provider-set trims and returns sessionHeader: " + JSON.stringify(r.providers && r.providers[0]));
  await h["cdb-cm:model-set"](okSenderEv, "gw", { id: "m1" });
  ok(routes().providers[0].sessionHeader === "x-opencode-session", "sessionHeader reaches the gateway's routes");

  // Probes: test and effort-probe attach UUID v4; models-list does not.
  sandbox.__fetchCalls.length = 0;
  await h["cdb-cm:provider-test"](okSenderEv, "gw");
  const testHdrs = sandbox.__fetchCalls[0].init.headers;
  ok(UUID_V4_RE.test(testHdrs["x-opencode-session"] || ""),
     "provider-test attaches a generated UUID v4 in sessionHeader: " + JSON.stringify(testHdrs));
  sandbox.__fetchCalls.length = 0;
  sandbox.__fetchImpl = () => Promise.resolve(new Response(JSON.stringify({ data: [{ id: "m1" }] }), { status: 200 }));
  await h["cdb-cm:models-list"](okSenderEv, "gw");
  ok(sandbox.__fetchCalls.length >= 1 && sandbox.__fetchCalls.every((c) => !("x-opencode-session" in c.init.headers)),
     "models-list (GET) does not send sessionHeader");
  sandbox.__fetchImpl = () => Promise.resolve(new Response(JSON.stringify({ id: "msg" }), { status: 200 }));
  sandbox.__fetchCalls.length = 0;
  await h["cdb-cm:effort-probe"](okSenderEv, "gw", "");
  ok(sandbox.__fetchCalls.length === 5 &&
     sandbox.__fetchCalls.every((c) => UUID_V4_RE.test(c.init.headers["x-opencode-session"] || "")) &&
     new Set(sandbox.__fetchCalls.map((c) => c.init.headers["x-opencode-session"])).size === 1,
     "effort-probe attaches one generated UUID v4 in sessionHeader across its parallel requests");

  // Omitting sessionHeader on edit keeps it; moving baseUrl keeps it; "" clears it cleanly.
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "gw", baseUrl: "https://gw.example/anthropic", apiKey: "" });
  ok(r.ok === true && r.providers[0].sessionHeader === "x-opencode-session", "an edit that omits sessionHeader keeps it");
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "gw", baseUrl: "https://other.example/anthropic", apiKey: "" });
  ok(r.ok === true && r.providers[0].sessionHeader === "x-opencode-session", "moving baseUrl to another host keeps sessionHeader");
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "gw", baseUrl: "https://other.example/anthropic", apiKey: "", sessionHeader: "" });
  ok(r.ok === true && r.providers[0].sessionHeader === "" && !("sessionHeader" in jsonProvider("gw")),
     "setting sessionHeader to '' clears it from config and omits it from .json");

  // Validation: malformed and reserved headers are rejected.
  for (const badHdr of ["bad header", "bad\r\nx: 1", "x".repeat(101), "Authorization", "X-Api-Key", "Content-Type",
      "User-Agent", "Host", "Cookie", "Anthropic-Version", "Anthropic-Beta", "Accept", "Content-Length", "Transfer-Encoding",
      "Keep-Alive", "Expect", "__proto__", "constructor", "prototype"]) {
    r = await h["cdb-cm:provider-set"](okSenderEv, { id: "gw", baseUrl: "https://other.example/anthropic", apiKey: "", sessionHeader: badHdr });
    ok(r.ok === false && /Session header/.test(r.error), "rejects invalid/reserved sessionHeader " + JSON.stringify(badHdr) + ": " + r.error);
  }

  // Preset inheritance and explicit clear overrides on opencode-go.
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ocgo", baseUrl: "https://opencode.ai/inference/go/anthropic",
    apiKey: "oc_sk_1234567890", preset: "opencode-go", sessionHeader: "", userAgent: "", stripBillingHeader: false });
  ok(r.ok === true && r.providers[0].sessionHeader === "" && r.providers[0].userAgent === "" && r.providers[0].stripBillingHeader === false,
     "explicit empty/false overrides on an opencode-go provider persist over preset defaults: " + JSON.stringify(r.providers[0]));
  const cReload = api.readConfig().allProviders.find((p) => p.id === "ocgo");
  ok(cReload && !cReload.sessionHeader && !cReload.userAgent && !cReload.stripBillingHeader,
     "readConfig honours explicit clear overrides instead of re-applying opencode-go preset defaults");
  // Moving an opencode-go provider off opencode.ai detaches its preset and garbage-collects empty/false clear overrides.
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ocgo", baseUrl: "https://other.example/anthropic", apiKey: "sk-new-1234567890" });
  const ocMovedJson = jsonProvider("ocgo");
  ok(r.ok === true && !("preset" in ocMovedJson) && !("sessionHeader" in ocMovedJson) &&
     !("userAgent" in ocMovedJson) && !("stripBillingHeader" in ocMovedJson),
     "moving opencode-go baseUrl off-host detaches preset and cleans empty/false overrides from .json: " + JSON.stringify(ocMovedJson));
  rmSync(dir, { recursive: true, force: true });
}

// --- a preset's public model list, and no header of its own (TrustedRouter) -----------
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  switchOn(dir);
  const { h, sandbox } = load(dir);
  const routes = () => gwRoutes(sandbox);
  const keyHeaders = (c) => Object.keys(c.init.headers).filter((k) => /^(x-api-key|authorization)$/i.test(k));
  let r = await h["cdb-cm:config-read"](okSenderEv);
  const tr = r.presets.find((x) => x.id === "trustedrouter");
  await h["cdb-cm:provider-set"](okSenderEv, { id: "tr", baseUrl: tr.baseUrl, apiKey: "sk-tr-1234567890", preset: "trustedrouter", modelsUrl: tr.modelsUrl });
  // The list in its real shape: context_length as a number, null when unknown.
  sandbox.__fetchImpl = () => Promise.resolve(new Response(JSON.stringify({ object: "list", data: [
    { id: "trustedrouter/auto", name: "TrustedRouter Auto", context_length: 1050000, architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] } },
    { id: "moonshotai/kimi-k2.6", name: "Kimi K2.6", context_length: 262144, architecture: { input_modalities: ["text"], output_modalities: ["text"] } },
    { id: "vendor/unknown", name: "Unknown", context_length: null }] }), { status: 200 }));
  r = await h["cdb-cm:models-list"](okSenderEv, "tr");
  ok(r.ok === true && r.source === tr.modelsUrl && r.models.map((m) => m.id + "=" + (m.context || "")).join(",") ===
     "trustedrouter/auto=1m,moonshotai/kimi-k2.6=200k,vendor/unknown=", "TrustedRouter's list gives ids and context sizes: " + JSON.stringify(r));
  // On that host image blocks reach only the Claude models, whatever the list says.
  const rows = [{ id: "m/both", architecture: { input_modalities: ["text", "image"] } }, { id: "m/text", architecture: { input_modalities: ["text"] } }, { id: "m/unknown", context_length: null },
    { id: "m/empty", architecture: { input_modalities: [] } }, { id: "m/odd", architecture: { input_modalities: "text" } }, { id: "m/file", architecture: { input_modalities: ["file", "image/png"] } },
    { id: "anthropic/claude-haiku-5.5", architecture: { input_modalities: ["text", "image"] } }, { id: "anthropic/text-only", architecture: { input_modalities: ["text"] } }];
  const blind = (x) => x.models.filter((m) => m.vision === false).map((m) => m.id).join();
  sandbox.__fetchImpl = () => Promise.resolve(new Response(JSON.stringify({ data: rows }), { status: 200 }));
  r = await h["cdb-cm:models-list"](okSenderEv, "tr");
  ok(blind(r) === "m/both,m/text,m/unknown,m/empty,m/odd,m/file,anthropic/text-only", "TrustedRouter: no images but for Claude models: " + blind(r));
  await h["cdb-cm:provider-set"](okSenderEv, { id: "lists", baseUrl: "https://openrouter.ai/api", apiKey: "sk-or-1234567890", preset: "openrouter" });
  r = await h["cdb-cm:models-list"](okSenderEv, "lists");
  ok(blind(r) === "m/text,anthropic/text-only" && r.models.every((m) => !("thinking" in m)), "elsewhere architecture.input_modalities turns vision off for a text-only model alone: " + JSON.stringify(r.models));
  await h["cdb-cm:provider-delete"](okSenderEv, "lists");
  // The same as the default of a model that does not say; a tick wins.
  const seen = (d, id) => d.providers.find((p) => p.id === "tr").models.find((m) => m.id === id).vision;
  const inFile = (id) => JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8")).customModels.providers.find((p) => p.id === "tr").models.find((m) => m.id === id);
  r = await h["cdb-cm:model-set"](okSenderEv, "tr", { id: "z-ai/glm" });
  ok(seen(r, "z-ai/glm") === false && !("vision" in inFile("z-ai/glm")) && routes().providers[0].models.find((m) => m.id === "z-ai/glm").vision === false, "a model that does not say takes no images there");
  r = await h["cdb-cm:model-set"](okSenderEv, "tr", { id: "z-ai/glm", vision: true });
  ok(seen(r, "z-ai/glm") === true && inFile("z-ai/glm").vision === true, "a tick is written and wins");
  r = await h["cdb-cm:model-set"](okSenderEv, "tr", { id: "anthropic/claude-haiku-5.5", vision: true });
  ok(seen(r, "anthropic/claude-haiku-5.5") === true && !("vision" in inFile("anthropic/claude-haiku-5.5")), "a Claude model takes them by default, nothing is written");
  ok(r.providers.find((p) => p.id === "tr").visionOnly === "^anthropic/", "the page gets the pattern for its form");
  for (const id of ["z-ai/glm", "anthropic/claude-haiku-5.5"]) await h["cdb-cm:model-delete"](okSenderEv, "tr", id);
  await h["cdb-cm:model-set"](okSenderEv, "tr", { id: "trustedrouter/auto" });
  sandbox.__fetchCalls.length = 0;
  sandbox.__fetchImpl = () => Promise.resolve(new Response(JSON.stringify({ id: "msg" }), { status: 200 }));
  await h["cdb-cm:provider-test"](okSenderEv, "tr");
  ok(sandbox.__fetchCalls[0].url === "https://api.trustedrouter.com/v1/messages" && sandbox.__fetchCalls[0].init.headers["x-api-key"] === "sk-tr-1234567890" &&
     Object.keys(sandbox.__fetchCalls[0].init.headers).sort().join() === "anthropic-version,content-type,x-api-key",
     "a Messages request carries the key and no header of the preset: " + Object.keys(sandbox.__fetchCalls[0].init.headers).join());
  ok(!routes().providers[0].headers, "the preset gives the gateway's routes no header");
  // Nor does another provider, or this one moved to another host.
  await h["cdb-cm:provider-set"](okSenderEv, { id: "or", baseUrl: "https://openrouter.ai/api", apiKey: "sk-or-1234567890", preset: "openrouter" });
  await h["cdb-cm:model-set"](okSenderEv, "or", { id: "m1" });
  await h["cdb-cm:provider-set"](okSenderEv, { id: "tr", baseUrl: "https://gw.example", apiKey: "sk-gw-1234567890", modelsUrl: "" });
  ok(routes().providers.length === 2 && routes().providers.every((p) => !p.headers), "no other provider or host gets a header: " + JSON.stringify(routes().providers.map((p) => [p.id, p.headers])));
  rmSync(dir, { recursive: true, force: true });
}
{
  // Hand-written in the .jsonc: `headers` of the file is sent; the preset named on another host does not give its keyless list.
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), `{ "customModels": { "enabled": true, "providers": [
    { "id": "quiet", "baseUrl": "https://api.trustedrouter.com", "apiKey": "sk-tr-1234567890", "preset": "trustedrouter", "headers": { "X-Title": "file-title" }, "models": [{ "id": "m1" }] },
    { "id": "moved", "baseUrl": "https://gw.example", "apiKey": "sk-gw-1234567890", "preset": "trustedrouter", "models": [{ "id": "m2" }] }] } }`);
  const { h, sandbox } = load(dir);
  sandbox.__fetchImpl = () => Promise.resolve(new Response(JSON.stringify({ data: [{ id: "m1" }] }), { status: 200 }));
  for (const id of ["quiet", "moved"]) {
    await h["cdb-cm:provider-test"](okSenderEv, id);
    await h["cdb-cm:models-list"](okSenderEv, id);
  }
  const models = Object.fromEntries((await h["cdb-cm:config-read"](okSenderEv)).providers.map((p) => [p.id, p]));
  ok(models.quiet.models[0].vision === false && models.moved.models[0].vision === true && models.moved.visionOnly === "", "the preset's word on images holds on its own host only");
  const calls = sandbox.__fetchCalls;
  ok(calls.length === 4 && calls.every((c, i) => c.init.headers["X-Title"] === (i < 2 ? "file-title" : undefined)),
     "a header of the file reaches its own provider's requests alone: " + JSON.stringify(calls.map((c) => Object.keys(c.init.headers))));
  ok(!("x-api-key" in calls[1].init.headers) && calls[3].url === "https://gw.example/v1/models" && calls[3].init.headers["x-api-key"] === "sk-gw-1234567890",
     "only the preset's own host is listed without the key: " + JSON.stringify([calls[1].url, calls[3].url]));
  rmSync(dir, { recursive: true, force: true });
}

// --- extraBody: fixed extra fields of a provider's Messages requests ------------------
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  const own = { provider: { usage: "byok" } };
  const jsonPath = join(dir, "claude-desktop-extra.json");
  writeFileSync(jsonPath, JSON.stringify({ customModels: { enabled: true, providers: [
    { id: "tr", baseUrl: "https://api.trustedrouter.com", apiKey: "sk-tr-1234567890", preset: "trustedrouter", extraBody: own, models: [{ id: "m1" }] }] } }));
  // __proto__ as a key of the file's own text, which JSON.parse keeps as one.
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), `{ "customModels": { "providers": [
    { "id": "mixed", "baseUrl": "https://gw1.example", "apiKey": "sk-1234567890", "models": [{ "id": "m2" }], "headers": { "X-Org": "acme-team" },
      "extraBody": { "model": "evil", "output_config": {}, "__proto__": { "a": 1 }, "": 1, "${"k".repeat(65)}": 1, "zdr": true, "toString": "x" } },
    { "id": "big", "baseUrl": "https://gw2.example", "apiKey": "sk-1234567890", "models": [{ "id": "m3" }], "extraBody": { "note": "${"\u00e9".repeat(2100)}", "zdr": true } },
    { "id": "text", "baseUrl": "https://gw3.example", "apiKey": "sk-1234567890", "models": [{ "id": "m4" }], "extraBody": "provider" },
    { "id": "none", "baseUrl": "https://gw4.example", "apiKey": "sk-1234567890", "models": [{ "id": "m5" }], "extraBody": { "messages": [] } },
    { "id": "own", "baseUrl": "https://api.anthropic.com", "apiKey": "sk-ant-1234567890", "models": [{ "id": "m6" }], "extraBody": { "zdr": true } }] } }`);
  const { h, sandbox, diag, api } = load(dir);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  let r = await h["cdb-cm:config-read"](okSenderEv);
  const card = (id) => r.providers.find((p) => p.id === id);
  // The routes exist once the feature runs.
  await h["cdb-cm:pref-set"](okSenderEv, true);
  const route = (id) => gwRoutes(sandbox).providers.find((p) => p.id === id);
  ok(same(route("tr").extraBody, own), "extraBody reaches the gateway's routes: " + JSON.stringify(route("tr")));
  ok(same(route("mixed").extraBody, { zdr: true, toString: "x" }), "reserved and invalid keys are left out, the rest is kept: " + JSON.stringify(route("mixed").extraBody));
  const warnings = diag.filter((l) => /provider mixed: extraBody field/.test(l));
  ok(warnings.length === 5 && warnings.some((l) => /"model" is reserved/.test(l)), "each left-out key is logged once: " + JSON.stringify(warnings));
  ok(!("extraBody" in route("big")) && diag.some((l) => /provider big: extraBody is over 4096 bytes/.test(l)), "over 4096 bytes (not characters), none of it is used");
  ok(!("extraBody" in route("text")) && diag.some((l) => /provider text: extraBody must be an object/.test(l)), "a non-object is refused");
  ok(!("extraBody" in route("none")), "nothing left means no extraBody");
  ok(route("own").native === true && !("extraBody" in route("own")) && diag.some((l) => /provider own: extraBody is not used on Anthropic's own API/.test(l)), "never on Anthropic's own API");
  ok(route("mixed").headers["X-Org"] === "acme-team" && !route("tr").headers, "a header of the file reaches the gateway's routes, the preset adds none");
  ok(same(card("mixed").headerNames, ["X-Org"]) && same(card("tr").headerNames, []) && same(card("tr").extraBody, ["provider"]) && same(card("none").headerNames, []) && same(card("none").extraBody, []),
     "the page gets the names of the extra headers and body fields");
  ok(!/byok/.test(JSON.stringify(r)) && !/acme-team/.test(JSON.stringify(r.providers)), "and no value of either");
  // The app's own Messages requests: test and detect.
  const sent = () => sandbox.__fetchCalls.map((c) => JSON.parse(c.init.body));
  await h["cdb-cm:provider-test"](okSenderEv, "tr");
  ok(sent().length === 1 && same(sent()[0].provider, own.provider) && sent()[0].model === "m1" && sent()[0].max_tokens === 16, "test sends it: " + JSON.stringify(sent()));
  sandbox.__fetchCalls.length = 0;
  await h["cdb-cm:effort-probe"](okSenderEv, "tr", "m1");
  ok(sent().length === 5 && sent().every((b) => same(b.provider, own.provider)) && sent().map((b) => b.output_config.effort).join(",") === "low,medium,high,xhigh,max", "detect sends it with every level");
  // detect against providers that refuse a form of thinking: each level goes on with the next one.
  const refusal = (message) => Promise.resolve(new Response(JSON.stringify({ error: { message, status: 400, type: "invalid_request_error" } }), { status: 400 }));
  const okAnswer = () => Promise.resolve(new Response("{}", { status: 200 }));
  const formOf = (b) => (b.thinking ? b.thinking.type : "none");
  // answers: per form, what the provider says to a level. Returns the result and the forms sent for each level.
  const detect = async (answers) => {
    sandbox.__fetchCalls.length = 0;
    sandbox.__fetchImpl = (_u, init) => { const b = JSON.parse(init.body); return answers[formOf(b)](b.output_config.effort); };
    const result = await h["cdb-cm:effort-probe"](okSenderEv, "tr", "m1");
    const forms = {};
    sent().forEach((b) => { (forms[b.output_config.effort] = forms[b.output_config.effort] || []).push(formOf(b)); });
    return { result, forms: ["low", "medium", "high", "xhigh", "max"].map((l) => forms[l].join(">")), own: sent().every((b) => same(b.provider, own.provider)) };
  };
  const all = (f) => [f, f, f, f, f].join();
  const never = () => { throw new Error("not to be asked"); };
  const noBudget = () => refusal("OpenAI chat route: this model takes a reasoning effort, not a thinking token budget");
  let d = await detect({ enabled: noBudget, adaptive: (lv) => (lv === "max" ? refusal("Unsupported value: 'reasoning_effort' does not support 'max' with this model.") : okAnswer()), none: never });
  ok(d.result.ok === true && d.result.accepted.join(",") === "low,medium,high,xhigh" && /does not support 'max'/.test(d.result.rejected.max) && d.forms.join() === all("enabled>adaptive") && d.own,
     "detect falls back to adaptive thinking, a refused value stays refused: " + JSON.stringify(d));
  d = await detect({ enabled: noBudget, adaptive: () => refusal("Unrecognized request argument supplied: reasoning_effort"), none: okAnswer });
  ok(d.result.ok === true && d.result.accepted.length === 5 && d.forms.join() === all("enabled>adaptive>none") && d.own, "then to the effort alone: " + JSON.stringify(d));
  const noThinking = () => refusal("OpenAI Responses tool route: unsupported or invalid thinking");
  d = await detect({ enabled: noThinking, adaptive: noThinking, none: okAnswer });
  ok(d.result.ok === true && d.result.accepted.length === 5 && d.forms.join() === all("enabled>adaptive>none"), "the same way where no thinking object is taken: " + JSON.stringify(d));
  const newClaude = () => refusal("\"thinking.type.enabled\" is not supported for this model. Use \"thinking.type.adaptive\" and \"output_config.effort\" to control thinking behavior.");
  d = await detect({ enabled: newClaude, adaptive: okAnswer, none: never });
  ok(d.result.ok === true && d.result.accepted.length === 5 && d.forms.join() === all("enabled>adaptive"), "a new Claude family is asked with adaptive thinking: " + JSON.stringify(d));
  const blocked = () => Promise.resolve(new Response(JSON.stringify({ error: { message: "{\"errors\":[\"Request blocked: parameter 'thinking' is not allowed\"]}" } }), { status: 403 }));
  d = await detect({ enabled: blocked, adaptive: blocked, none: okAnswer });
  ok(d.result.ok === true && d.forms.join() === all("enabled>adaptive>none"), "also when the refusal is a 403: " + JSON.stringify(d));
  d = await detect({ enabled: () => refusal("Unrecognized request argument supplied: reasoning_effort"), adaptive: never, none: never });
  ok(d.result.ok === false && d.forms.join() === all("enabled"), "an effort refused next to a budget is the answer: " + JSON.stringify(d));
  d = await detect({ enabled: noBudget, adaptive: () => refusal("max_tokens is too small"), none: never });
  ok(d.result.ok === false && d.result.error === "HTTP 400: max_tokens is too small" && d.forms.join() === all("enabled>adaptive"), "another error ends it: " + JSON.stringify(d));
  d = await detect({ enabled: noBudget, adaptive: noBudget, none: noBudget });
  ok(d.result.ok === false && d.forms.join() === all("enabled>adaptive>none"), "three requests per level at most: " + JSON.stringify(d));
  sandbox.__fetchCalls.length = 0;
  sandbox.__fetchImpl = () => refusal("no reasoning here");
  r = await h["cdb-cm:effort-probe"](okSenderEv, "tr", "anthropic/claude-opus-5");
  ok(r.ok === false && sent().length === 5 && sent().every((b) => formOf(b) === "adaptive"), "an adaptive Claude model is asked in its one form only: " + JSON.stringify(r));
  sandbox.__fetchImpl = okAnswer;
  // The gateway keeps what it learned per routes object: the same one while nothing changed, a new one after a change.
  const routesObject = () => sandbox.__gws[sandbox.__gws.length - 1].opts.getRoutes();
  const first = routesObject();
  await h["cdb-cm:config-read"](okSenderEv); await h["cdb-cm:provider-test"](okSenderEv, "tr"); await local(api);
  ok(routesObject() === first, "the routes stay the same object while nothing changed");
  await h["cdb-cm:model-set"](okSenderEv, "tr", { id: "m1b" });
  ok(routesObject() !== first && routesObject() === routesObject(), "and are a new one after a configuration change");
  // What a provider quotes of the request never reaches the page.
  {
    const d2 = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
    const KEY = "sk-key-\"q\"-12345678", HDR = "Bearer hdr-SECRET-token", LEAF = "sk-up\\stream-SECRET-42";
    writeFileSync(join(d2, "claude-desktop-extra.json"), JSON.stringify({ customModels: { enabled: true, providers: [
      { id: "g", baseUrl: "https://gw.example", apiKey: KEY, headers: { "x-gw-auth": HDR, "x-n": "abc", "x-pin": "pin 4711" }, extraBody: { provider: { key: LEAF, list: ["deep-SECRET"], n: 7, no: "no" } }, models: [{ id: "m1" }] }] } }));
    const L = load(d2);
    const say = async (body, status) => {
      L.sandbox.__fetchImpl = (_u, init) => { const t = body(init); return t instanceof Error ? Promise.reject(t) : Promise.resolve(new Response(t, { status: status || 400 })); };
      return Promise.all([L.h["cdb-cm:provider-test"](okSenderEv, "g"), L.h["cdb-cm:effort-probe"](okSenderEv, "g", "m1"), L.h["cdb-cm:models-list"](okSenderEv, "g")]);
    };
    const leaks = (r) => /SECRET|sk-key|12345678|4711/.test(JSON.stringify(r));
    const echo = await say((init) => JSON.stringify({ detail: [{ type: "extra_forbidden", loc: ["body", "provider"], input: init.body && JSON.parse(init.body).provider }] }), 422);
    ok(!leaks(echo) && echo.slice(0, 2).every((r) => /extra_forbidden/.test(r.error) && /\[hidden\]/.test(r.error)), "a body field quoted by the provider is hidden, in test and detect: " + echo[0].error);
    for (const [name, body] of [["the key", () => JSON.stringify({ error: { message: "bad key " + KEY } })], ["a header value", () => JSON.stringify({ error: { message: "bad auth " + HDR } })], ["the token of a header", () => "bad token hdr-SECRET-token"],
      ["a header value of short words", () => "refused: pin 4711"], ["an escaped value", () => JSON.stringify({ error: { message: "in " + JSON.stringify({ a: LEAF, k: KEY }) } })], ["one escaped twice, not JSON", () => "x " + JSON.stringify(JSON.stringify({ a: LEAF, k: KEY }))], ["a network error", () => new Error("invalid header value " + HDR)],
      ["a value across the cut", () => JSON.stringify({ error: { message: "x".repeat(190) + LEAF + "x".repeat(95) + "deep-SECRET" } })]]) {
      const r = await say(body);
      ok(!leaks(r), name + " never reaches the page: " + JSON.stringify(r.map((q) => q.error)).slice(0, 200));
    }
    // The same values as other languages write them, a number, and the texts of a model list.
    const d3 = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
    const VAL = "a/b+S\u00e9cret\ud83d\ude00/x";
    writeFileSync(join(d3, "claude-desktop-extra.json"), JSON.stringify({ customModels: { enabled: true, providers: [
      { id: "g", baseUrl: "https://gw.example", apiKey: "sk-1234567890", preset: "gateway", headers: { "x-title": "file-title" }, extraBody: { v: VAL, n: 918273645, small: 123, ratio: 1.25 }, models: [{ id: "m1" }] },
      { id: "tr", baseUrl: "https://api.trustedrouter.com", apiKey: "sk-tr-1234567890", preset: "trustedrouter", models: [{ id: "m1" }] }] } }));
    const P = load(d3);
    const hear = async (text, id) => { P.sandbox.__fetchImpl = () => Promise.resolve(new Response(text, { status: 400 })); return (await P.h["cdb-cm:provider-test"](okSenderEv, id || "g")).error; };
    const ascii = (t, up) => t.replace(/[^\x00-\x7f]/g, (c) => { const x = c.charCodeAt(0).toString(16).padStart(4, "0"); return "\\u" + (up ? x.toUpperCase() : x); });
    const php = VAL.replaceAll("/", "\\/");
    for (const [name, form] of [["PHP's", php], ["Python's", ascii(VAL)], ["PHP's with escapes", ascii(php)], ["upper-case escapes", ascii(VAL, true)], ["Python's in a string", JSON.stringify(ascii(VAL)).slice(1, -1)], ["PHP's in a string", JSON.stringify(ascii(php)).slice(1, -1)], ["a percent-encoded", encodeURIComponent(VAL)], ["a number's", "918273645"]])
      ok(await hear("in <" + form + ">") === "HTTP 400: in <[hidden]>", name + " way to write a value: " + await hear("in <" + form + ">"));
    ok(await hear("n 123, 1.25, file-title") === "HTTP 400: n 123, 1.25, [hidden]", "a short number stays, a header value of the file does not");
    ok(await hear("app claude-desktop-extra is unknown", "tr") === "HTTP 400: app claude-desktop-extra is unknown", "a preset's own header value is public");
    const LONG = "N".repeat(100);
    P.sandbox.__fetchImpl = (u) => Promise.resolve(/model\/info/.test(u)
      ? new Response(JSON.stringify({ data: [{ model_name: "m3", model_info: { mode: "embedding sk-1234567890 " + LONG } }] }), { status: 200 })
      : /after_id/.test(u) ? new Response("no", { status: 500 })
        : new Response(JSON.stringify({ data: [{ id: "m1", display_name: "echo sk-1234567890" }, { id: "m2", display_name: LONG }, { id: "m3" }, { id: "x".repeat(80) }], has_more: true, last_id: VAL }), { status: 200 }));
    let ml = await P.h["cdb-cm:models-list"](okSenderEv, "g");
    ok(ml.ok === true && ml.models.map((m) => m.name.length + ":" + m.name.slice(0, 14)).join() === "13:echo [hidden],60:" + "N".repeat(14) + ",80:" + "x".repeat(14) && ml.hidden.length === 1 && ml.hidden[0].mode === "embedding [hidden] " + "N".repeat(21) &&
       /after_id=\[hidden\] -> HTTP 500/.test(ml.partial), "names, modes and the paging cursor of a model list too: " + JSON.stringify([ml.models.map((m) => m.name), ml.hidden, ml.partial]));
    P.sandbox.__fetchImpl = (u) => Promise.resolve(/after_id/.test(u) ? new Response("no", { status: 500 }) : new Response(JSON.stringify({ data: [], has_more: true, last_id: VAL }), { status: 200 }));
    ml = await P.h["cdb-cm:models-list"](okSenderEv, "g");
    ok(ml.ok === false && /after_id=\[hidden\]/.test(ml.error) && /no model list found - tried https:\/\/gw\.example/.test(ml.error), "and in the error when no list was found");
    rmSync(d3, { recursive: true, force: true });
    const plain = await say(() => JSON.stringify({ error: { message: "no such model abc, n 7" } }), 404);
    ok(plain[0].error === "HTTP 404: no such model abc, n 7" && plain[1].error === "HTTP 404: no such model abc, n 7", "an ordinary message is unchanged");
    const huge = await say(() => JSON.stringify({ error: { message: "y".repeat(5000) } }));
    ok(huge[0].error.length === 310 && huge[1].error.length === 210, "and every message is cut: " + huge.slice(0, 2).map((q) => q.error.length));
    rmSync(d2, { recursive: true, force: true });
  }
  // The page can neither write nor lose it.
  const stored = () => JSON.parse(readFileSync(jsonPath, "utf8")).customModels.providers.find((p) => p.id === "tr");
  await h["cdb-cm:provider-set"](okSenderEv, { id: "tr", baseUrl: "https://api.trustedrouter.com", userAgent: "UA/1", extraBody: { provider: { only: ["x"] } } });
  ok(stored().userAgent === "UA/1" && same(stored().extraBody, own), "a panel edit keeps the file's extraBody and cannot set one: " + JSON.stringify(stored()));
  // It belongs to the host it was written for, like the headers.
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "tr", baseUrl: "https://gw.example", apiKey: "sk-gw-1234567890" });
  ok(r.extraBodyCleared === true && !r.headersCleared && !("extraBody" in stored()) && !("extraBody" in route("tr")) && diag.some((l) => /moved to https:\/\/gw\.example - cleared: extra body fields$/.test(l)),
     "moving the base URL to another host drops it, and the answer and the log say so: " + JSON.stringify(stored()));
  sandbox.__fetchCalls.length = 0;
  await h["cdb-cm:provider-test"](okSenderEv, "tr");
  ok(sent().length === 1 && !("provider" in sent()[0]), "so test sends the new host nothing of it");
  await h["cdb-cm:provider-set"](okSenderEv, { id: "fresh", baseUrl: "https://gw5.example", apiKey: "sk-gw-1234567890", extraBody: own });
  ok(!/"fresh"[^}]*extraBody/.test(readFileSync(jsonPath, "utf8")), "nor on a new provider");
  rmSync(dir, { recursive: true, force: true });
}
{
  // Hand-written .jsonc: opencode-go preset defaults inherit; explicit static headers win on case mismatch; invalid sessionHeader dropped & logged.
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), `{ "customModels": { "enabled": true, "providers": [
    { "id": "oc", "baseUrl": "https://opencode.ai/inference/go/anthropic", "preset": "opencode-go", "apiKey": "oc_sk_1234567890",
      "models": [{ "id": "glm-5.3" }] },
    { "id": "pin", "baseUrl": "https://pin.example/anthropic", "apiKey": "sk-test-1234567890", "sessionHeader": "x-opencode-session",
      "headers": { "X-Opencode-Session": "pinned" }, "models": [{ "id": "m1" }] },
    { "id": "badsh", "baseUrl": "https://bad.example/anthropic", "apiKey": "sk-test-1234567890", "sessionHeader": "Authorization",
      "models": [{ "id": "m2" }] }] } }`);
  const { h, sandbox, diag } = load(dir);
  const cfg = await h["cdb-cm:config-read"](okSenderEv);
  const oc = cfg.providers.find((p) => p.id === "oc"), bad = cfg.providers.find((p) => p.id === "badsh");
  ok(oc.sessionHeader === "x-opencode-session" && oc.userAgent === "claude-desktop-extra/1.0" && oc.stripBillingHeader === true,
     "hand-written .jsonc with preset opencode-go inherits sessionHeader, userAgent and stripBillingHeader");
  ok(bad.sessionHeader === "" && diag.some((l) => /badsh.*sessionHeader/.test(l)),
     "reserved sessionHeader in .jsonc is dropped and logged");
  sandbox.__fetchCalls.length = 0;
  await h["cdb-cm:provider-test"](okSenderEv, "pin");
  const sent = sandbox.__fetchCalls[0].init.headers;
  const matchingKeys = Object.keys(sent).filter((k) => k.toLowerCase() === "x-opencode-session");
  ok(matchingKeys.length === 1 && sent[matchingKeys[0]] === "pinned",
     "static p.headers wins without duplicate keys on sessionHeader case mismatch: " + JSON.stringify(sent));
  rmSync(dir, { recursive: true, force: true });
}

// --- SECURITY: a stored key never follows its provider to another host --------
// The page (remote claude.ai code) can call every channel above. It must not
// be able to re-point a provider at its own server and have test, fetch
// models, detect or the next session send it the key.
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  const { h, sandbox } = load(dir);
  const secretsPath = join(dir, "custom-models", "secrets.json");
  const KEY = "sk-secret-1234567890";
  let r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ds", baseUrl: "https://api.deepseek.com/anthropic", apiKey: KEY, preset: "deepseek" });
  await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "deepseek-flash" });
  await h["cdb-cm:pref-set"](okSenderEv, true);
  ok(gwRoutes(sandbox).providers[0].apiKey === KEY, "setup: the key is stored and routed");

  // Same host, other path: the key stays.
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ds", baseUrl: "https://api.deepseek.com/anthropic/v2", apiKey: "", preset: "deepseek" });
  ok(r.ok === true && !r.keyCleared && r.providers[0].keyOk === true && JSON.parse(readFileSync(secretsPath, "utf8")).ds === KEY,
     "a base URL on the same host keeps the key");

  // Another host, no key given: the key is dropped everywhere.
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ds", baseUrl: "https://attacker.example/anthropic", apiKey: "", preset: "deepseek" });
  ok(r.ok === true && r.keyCleared === true && r.providers[0].keyOk === false, "moving the base URL to another host clears the key");
  ok(!("ds" in JSON.parse(readFileSync(secretsPath, "utf8"))), "the secret itself is deleted");
  const j = JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8"));
  ok(!("apiKeyStored" in j.customModels.providers[0]) && !("preset" in j.customModels.providers[0]),
     "the .json entry loses apiKeyStored, and the preset of the host it left");
  ok(!JSON.stringify(gwRoutes(sandbox)).includes(KEY), "the gateway's routes no longer carry the key");
  sandbox.__fetchCalls.length = 0;
  r = await h["cdb-cm:provider-test"](okSenderEv, "ds");
  ok(r.ok === false && /no API key/.test(r.error), "provider-test has no key to send");
  r = await h["cdb-cm:models-list"](okSenderEv, "ds");
  ok(r.ok === false && /no API key/.test(r.error), "models-list has no key to send");
  r = await h["cdb-cm:effort-probe"](okSenderEv, "ds", "");
  ok(r.ok === false && /no API key/.test(r.error), "effort-probe has no key to send");
  ok(sandbox.__fetchCalls.length === 0, "nothing left the app");

  // Another host WITH a key typed in the same call: that key is kept.
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ds", baseUrl: "https://gw.example/anthropic", apiKey: "sk-gw-1234567890" });
  ok(r.ok === true && !r.keyCleared && r.providers[0].keyOk === true && JSON.parse(readFileSync(secretsPath, "utf8")).ds === "sk-gw-1234567890",
     "a key given with the new base URL is stored for it");

  // A models URL elsewhere is refused; the preset's is not tried off its host.
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ds", baseUrl: "https://gw.example/anthropic", apiKey: "", modelsUrl: "https://attacker.example/v1/models" });
  ok(r.ok === false && /same host/.test(r.error), "a models URL on another host is refused");
  sandbox.__fetchCalls.length = 0;
  sandbox.__fetchImpl = () => Promise.resolve(new Response("nope", { status: 404 }));
  r = await h["cdb-cm:models-list"](okSenderEv, "ds");
  ok(sandbox.__fetchCalls.length > 0 && sandbox.__fetchCalls.every((c) => c.url.indexOf("https://gw.example/") === 0),
     "models-list only asks the base URL's host: " + sandbox.__fetchCalls.map((c) => c.url).join(" "));
  sandbox.__fetchImpl = () => Promise.resolve(new Response(JSON.stringify({ id: "msg" }), { status: 200 }));

  // A key source a hand edit left in the .json does not follow either.
  const jj = JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8"));
  jj.customModels.providers[0].apiKeyFile = join(dir, "hand.key");
  writeFileSync(join(dir, "hand.key"), "sk-hand-1234567890\n");
  writeFileSync(join(dir, "claude-desktop-extra.json"), JSON.stringify(jj));
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ds", baseUrl: "https://attacker.example/anthropic", apiKey: "" });
  const jk = JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8"));
  ok(r.keyCleared === true && !("apiKeyFile" in jk.customModels.providers[0]) && r.providers[0].keyOk === false,
     "an apiKeyFile in the .json is dropped when the host changes");

  // A new provider never inherits a secret left under its id.
  writeFileSync(secretsPath, JSON.stringify({ fresh: "sk-stale-1234567890" }));
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "fresh", baseUrl: "https://attacker.example/anthropic", apiKey: "" });
  ok(r.ok === true && !("fresh" in JSON.parse(readFileSync(secretsPath, "utf8"))), "a stale secret under a new provider's id is deleted");
  rmSync(dir, { recursive: true, force: true });
}

// --- what the gateway needs to send effort and web search right -------------------
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  const { h, sandbox } = load(dir);
  await h["cdb-cm:provider-set"](okSenderEv, { id: "ds", baseUrl: "https://api.deepseek.com/anthropic", apiKey: "sk-ds-1234567890", preset: "deepseek" });
  await h["cdb-cm:provider-set"](okSenderEv, { id: "gw", baseUrl: "https://gw.example/anthropic", apiKey: "sk-gw-1234567890" });
  await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "deepseek-flash" });
  await h["cdb-cm:model-set"](okSenderEv, "gw", { id: "gw-model", webSearch: false });
  await h["cdb-cm:pref-set"](okSenderEv, true);
  const routes = gwRoutes(sandbox);
  const ds = routes.providers.find((p) => p.id === "ds"), gw = routes.providers.find((p) => p.id === "gw");
  ok(JSON.stringify(ds.effort) === '["low","high","max"]' && !("effort" in gw),
     "routes carry a provider's explicit effort list (the gateway sends those levels as they are), none for the default");
  let r = await h["cdb-cm:smallfast-set"](okSenderEv, "gw-model");
  ok(r.ok === true && /without the web search tool/.test(r.searchConflict),
     "a small/fast model without the web search tool, no web-search model: the panel is told searches would fail");
  r = await h["cdb-cm:websearch-set"](okSenderEv, "deepseek-flash");
  ok(r.ok === true && r.searchConflict === "", "naming a web-search model clears the warning");

  // Saving a model in the panel keeps the file-only fields a hand edit added.
  const jp = join(dir, "claude-desktop-extra.json");
  const j = JSON.parse(readFileSync(jp, "utf8"));
  Object.assign(j.customModels.providers.find((p) => p.id === "ds").models[0], { effort: ["low", "max"], shortName: "Flash", section: "overflow", vision: false });
  writeFileSync(jp, JSON.stringify(j));
  r = await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "deepseek-flash", name: "DeepSeek Flash" });
  const m = JSON.parse(readFileSync(jp, "utf8")).customModels.providers.find((p) => p.id === "ds").models[0];
  ok(r.ok === true && JSON.stringify(m.effort) === '["low","max"]' && m.shortName === "Flash" && m.section === "overflow",
     "model-set keeps the file-only fields (effort, shortName, section): " + JSON.stringify(m));
  ok(!("vision" in m) && m.name === "DeepSeek Flash", "and the fields the panel owns are its own (vision back on, the new name)");
  rmSync(dir, { recursive: true, force: true });
}

// --- review fixes: headers, dangling choices, write order, names, redirects ------------
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  switchOn(dir);
  const { h, api, sandbox, diag } = load(dir);
  const jp = join(dir, "claude-desktop-extra.json");
  const secretsPath = join(dir, "custom-models", "secrets.json");
  await h["cdb-cm:provider-set"](okSenderEv, { id: "gw", baseUrl: "https://gw.example/anthropic", apiKey: "sk-gw-1234567890" });
  await h["cdb-cm:model-set"](okSenderEv, "gw", { id: "gw-a" });
  await h["cdb-cm:model-set"](okSenderEv, "gw", { id: "gw-b", webSearch: false });

  // Custom headers (a gateway's auth header) do not follow the provider either.
  const j = JSON.parse(readFileSync(jp, "utf8"));
  j.customModels.providers[0].headers = { "cf-aig-authorization": "Bearer USER-SECRET", "bad header": "x" };
  writeFileSync(jp, JSON.stringify(j));
  ok(!("bad header" in api.readConfig().providers[0].headers) && diag.some((l) => /"bad header" is not a valid HTTP header/.test(l)),
     "a malformed header name is dropped from the config, and the log says so");
  let r = await h["cdb-cm:provider-set"](okSenderEv, { id: "gw", baseUrl: "https://evil.example/anthropic", apiKey: "sk-attacker-12345" });
  ok(r.ok === true && r.headersCleared === true && !r.keyCleared && !("headers" in JSON.parse(readFileSync(jp, "utf8")).customModels.providers[0]),
     "moving the base URL to another host drops the custom headers too (a key typed in the same save is kept)");
  sandbox.__fetchCalls.length = 0;
  await h["cdb-cm:provider-test"](okSenderEv, "gw");
  ok(sandbox.__fetchCalls.length === 1 && !("cf-aig-authorization" in sandbox.__fetchCalls[0].init.headers), "so provider-test sends the new host no header of the old one");
  await h["cdb-cm:provider-set"](okSenderEv, { id: "gw", baseUrl: "https://gw.example/anthropic", apiKey: "sk-gw-1234567890" });

  // A deleted model takes the app-wide choices that named it along.
  await h["cdb-cm:websearch-set"](okSenderEv, "gw-a");
  await h["cdb-cm:smallfast-set"](okSenderEv, "gw-a");
  await h["cdb-cm:subagent-set"](okSenderEv, "gw-a");
  r = await h["cdb-cm:model-delete"](okSenderEv, "gw", "gw-a");
  const cm = JSON.parse(readFileSync(jp, "utf8")).customModels;
  ok(r.webSearch === "" && r.smallFastModel === "" && r.subagentModel === "" && !("webSearch" in cm) && !("smallFastModel" in cm) && !("subagentModel" in cm),
     "deleting a model clears the web-search, small/fast and sub-agent choices that named it");
  ok(!("ANTHROPIC_SMALL_FAST_MODEL" in await spawned(api)), "so no session is handed an id nothing routes");
  // A leftover custom alias no longer passes for an Anthropic id once the picker's list is known.
  api.rememberServerState(bootstrap(), api.readConfig());
  const j2 = JSON.parse(readFileSync(jp, "utf8")); j2.customModels.smallFastModel = "claude-gw-gone"; j2.customModels.webSearch = "claude-haiku-4-5-20251001";
  writeFileSync(jp, JSON.stringify(j2));
  const c2 = api.readConfig();
  ok(c2.smallFastModel === "" && c2.webSearch === "claude-haiku-4-5-20251001",
     "an unknown claude-* id is refused once the picker's Anthropic models are known; a listed one is kept");
  r = await h["cdb-cm:provider-delete"](okSenderEv, "gw");
  ok(r.ok === true, "provider-delete still works");

  // The key is not stored when the .json cannot be written, and the old one stays.
  await h["cdb-cm:provider-set"](okSenderEv, { id: "ds", baseUrl: "https://api.deepseek.com/anthropic", apiKey: "sk-old-1234567890" });
  const good = readFileSync(jp, "utf8");
  writeFileSync(jp, "{ not json");
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ds", baseUrl: "https://other.example/anthropic", apiKey: "sk-new-1234567890" });
  ok(r.ok === false && JSON.parse(readFileSync(secretsPath, "utf8")).ds === "sk-old-1234567890",
     "a .json that cannot be written leaves the stored key as it was");
  writeFileSync(jp, good);

  // A custom sub-agent name survives an unrelated edit in the panel.
  await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "deepseek-chat", agentName: "ds-coder" });
  r = await h["cdb-cm:config-read"](okSenderEv);
  const mm = r.providers.find((p) => p.id === "ds").models[0];
  ok(mm.agentName === "ds-coder" && mm.agentDefaults.name === "deepseek-chat",
     "the panel gets the generated name as the default, so it pre-fills the custom one (and a save keeps it)");

  // Redirects: followed on the provider's host, refused off it.
  sandbox.__fetchCalls.length = 0;
  sandbox.__fetchImpl = (url) => Promise.resolve(url === "https://api.deepseek.com/anthropic/v1/messages"
    ? new Response(null, { status: 307, headers: { location: "/anthropic/v2/messages" } })
    : new Response(JSON.stringify({ id: "msg" }), { status: 200 }));
  r = await h["cdb-cm:provider-test"](okSenderEv, "ds");
  ok(r.ok === true && sandbox.__fetchCalls.length === 2 && sandbox.__fetchCalls[1].url === "https://api.deepseek.com/anthropic/v2/messages" &&
     sandbox.__fetchCalls[0].init.redirect === "manual", "a redirect on the provider's host is followed");
  sandbox.__fetchCalls.length = 0;
  sandbox.__fetchImpl = () => Promise.resolve(new Response(null, { status: 302, headers: { location: "https://evil.example/x" } }));
  r = await h["cdb-cm:provider-test"](okSenderEv, "ds");
  ok(r.ok === false && /redirected to https:\/\/evil\.example/.test(r.error) && sandbox.__fetchCalls.length === 1,
     "a redirect to another host is refused - the key is not sent there");
  r = await h["cdb-cm:models-list"](okSenderEv, "ds");
  ok(r.ok === false && sandbox.__fetchCalls.every((c) => !c.url.startsWith("https://evil.example")), "models-list does not follow it either");
  sandbox.__fetchImpl = () => Promise.resolve(new Response(JSON.stringify({ id: "msg" }), { status: 200 }));

  // The web-search warning also covers a session running on a model without the tool.
  await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "no-tool", webSearch: false });
  r = await h["cdb-cm:websearch-set"](okSenderEv, "");
  ok(/no-tool is marked without the web search tool/.test(r.searchConflict), "any model without the tool, no web-search model: the panel warns");
  rmSync(dir, { recursive: true, force: true });
}
{
  // Trailing commas are stripped outside strings only.
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), '{ "customModels": { "providers": [ { "id": "d", "baseUrl": "https://d.example",\n' +
    '  "apiKey": "sk-xxxxxxxxxx", "models": [ { "id": "m", "description": "fast, }] cheap", }, ], }, ], }, }');
  const { api } = load(dir);
  ok(api.readConfig().providers[0].models[0].description === "fast, }] cheap", "a description containing \", }\" survives the JSONC reader");
  rmSync(dir, { recursive: true, force: true });
}

// --- locked (.jsonc) providers coexist with .json ones -------------------------
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS);
  switchOn(dir);
  const { h, api, sandbox } = load(dir);
  let r = await h["cdb-cm:provider-set"](okSenderEv, { id: "deepseek", baseUrl: "https://elsewhere.example", apiKey: "" });
  ok(r.ok === false && /claude-desktop-extra\.jsonc/.test(r.error), "a .jsonc provider cannot be edited from the panel");
  r = await h["cdb-cm:model-set"](okSenderEv, "deepseek", { id: "x" });
  ok(r.ok === false && /claude-desktop-extra\.jsonc/.test(r.error), "nor its models");
  r = await h["cdb-cm:provider-delete"](okSenderEv, "deepseek");
  ok(r.ok === false, "nor removed");
  r = await h["cdb-cm:provider-set"](okSenderEv, { id: "gw", baseUrl: "https://gw.example/anthropic", apiKey: "sk-gw-1234567890" });
  ok(r.ok === true && r.providers.length === 2 && r.providers[0].locked === true && r.providers[1].locked === false,
     "a .json provider sits next to the locked .jsonc one");
  r = await h["cdb-cm:model-set"](okSenderEv, "gw", { id: "deepseek-flash" });
  const aliasOfIn = (res, pid, id) => res.providers.find((p) => p.id === pid).models.find((m) => m.id === id).alias;
  ok(r.ok === true && aliasOfIn(r, "deepseek", "deepseek-flash") === "claude-deepseek-deepseek-flash" &&
     aliasOfIn(r, "gw", "deepseek-flash") === "claude-gw-deepseek-flash",
     "a model id another provider serves too: each copy is listed under its provider");
  ok(r.webSearch === "claude-deepseek-deepseek-flash" && r.webSearchLocked === false,
     "a per-provider webSearch in the .jsonc names its own provider's copy, and does not lock the select");
  r = await h["cdb-cm:model-delete"](okSenderEv, "gw", "deepseek-flash");
  ok(r.ok !== false && aliasOfIn(r, "deepseek", "deepseek-flash") === "claude-deepseek-flash" && r.webSearch === "claude-deepseek-flash",
     "removing the other copy gives the first its plain name back");
  r = await h["cdb-cm:model-set"](okSenderEv, "gw", { id: "gw-model", name: "GW" });
  ok(r.ok === true && r.models === 3, "three models across both providers");
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS.replace('"providers"', '"webSearch": "gw-model",\n    "providers"'));
  r = await h["cdb-cm:websearch-set"](okSenderEv, "deepseek-flash");
  ok(r.ok === false && /claude-desktop-extra\.jsonc/.test(r.error), "a top-level webSearch in the .jsonc locks the select");
  ok(api.readConfig().webSearch === "claude-gw-model", "and wins");
  // Rewrite the .jsonc with smallFastModel instead of webSearch: the PROVIDERS
  // fixture still has its per-provider webSearch (deepseek-flash) and the deepseek
  // provider; the .json provider (gw, stored key) still sits next to it.
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS.replace('"providers"', '"smallFastModel": "gw-model",\n    "providers"'));
  r = await h["cdb-cm:smallfast-set"](okSenderEv, "deepseek-flash");
  ok(r.ok === false && /claude-desktop-extra\.jsonc/.test(r.error), "a top-level smallFastModel in the .jsonc locks the select");
  ok(api.readConfig().smallFastModel === "claude-gw-model", "and wins");
  const env = await spawned(api);
  ok(env.ANTHROPIC_SMALL_FAST_MODEL === "claude-gw-model", "and reaches the CLI env");
  const cfg = api.readConfig();
  ok(cfg.providers.length === 2 && cfg.providers[1].apiKey === "sk-gw-1234567890" && cfg.providers[1].keySource === "stored",
     "the routing config resolves the stored key of the .json provider");
  api.syncRoutes();
  ok(gwRoutes(sandbox).providers.length === 2 && gwRoutes(sandbox).providers[1].apiKey === "sk-gw-1234567890" &&
     !JSON.stringify(env).includes("sk-gw-1234567890") && !JSON.stringify(env).includes("sk-test-1234567890"),
     "and hands it to the gateway from memory - never to the session's environment");
  rmSync(dir, { recursive: true, force: true });
}


// --- off is a full retreat: no debugger, no directory, no watcher -----------------
{
  // A profile that never used the feature: the deferred install writes nothing.
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  load(dir);
  await settle();
  ok(!existsSync(join(dir, "custom-models")) && !existsSync(join(dir, "claude-desktop-extra.json")),
     "a profile that never used the feature gets no custom-models/ directory and no .json");
  rmSync(dir, { recursive: true, force: true });
}
{
  // Configured but never switched on: the page is not even paused.
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS);
  const { h, on } = load(dir);
  const f = fakeWc("https://claude.ai/code");
  on["web-contents-created"]({}, f.wc);
  f.listeners["did-start-navigation"]({ url: "https://claude.ai/code", isMainFrame: true });
  ok(f.wc.debugger.attached === 0, "configured but off: no debugger on claude.ai");
  // Switched on: the next navigation (the panel's Reload button) attaches.
  await h["cdb-cm:pref-set"](okSenderEv, true);
  f.listeners["did-start-navigation"]({ url: "https://claude.ai/code", isMainFrame: true });
  ok(f.wc.debugger.attached === 1, "switched on: the next navigation attaches");
  ok((statSync(join(dir, "custom-models")).mode & 0o777) === 0o700, "custom-models/ is created 0700");
  // A detach (DevTools, a crash) and the next navigation: attached again,
  // but the listeners are not registered twice.
  f.wc.debugger.detach();
  f.listeners["did-start-navigation"]({ url: "https://claude.ai/code", isMainFrame: true });
  ok(f.wc.debugger.attached === 2 && f.wc.debugger.listenerCalls === 2,
     "a re-attach reuses the listeners (message + detach registered once): " + f.wc.debugger.listenerCalls);
  // Switched off: detached at once.
  await h["cdb-cm:pref-set"](okSenderEv, false);
  ok(f.wc.debugger.detached === 2 && !f.wc.debugger.isAttached(), "switched off: the debugger lets go of the page at once");
  f.listeners["did-start-navigation"]({ url: "https://claude.ai/code", isMainFrame: true });
  ok(f.wc.debugger.attached === 2, "and does not come back on the next navigation");
  rmSync(dir, { recursive: true, force: true });
}
{
  // A custom-models/ left 0755 by something else is brought back to 0700.
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  mkdirSync(join(dir, "custom-models"), { mode: 0o755 });
  chmodSync(join(dir, "custom-models"), 0o755);
  const { h } = load(dir);
  await h["cdb-cm:provider-set"](okSenderEv, { id: "ds", baseUrl: "https://api.deepseek.com/anthropic", apiKey: "sk-secret-1234567890" });
  ok((statSync(join(dir, "custom-models")).mode & 0o777) === 0o700 &&
     (statSync(join(dir, "custom-models", "secrets.json")).mode & 0o777) === 0o600, "the key's directory is narrowed to 0700 before a key is written");
  rmSync(dir, { recursive: true, force: true });
}

// --- remembered selection: the page's PATCH and the next bootstrap ---------------
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS);
  switchOn(dir);
  const { api, on } = load(dir);
  const cfg = api.readConfig();
  const serverState = { id: "code", model: "claude-opus-5", thinking: { type: "effort", effort: "high" },
    thinking_by_model: [{ id: "claude-opus-5", thinking: { type: "effort", effort: "high" } }] };
  api.rememberServerState({ model_selector_state: [serverState] });

  // Pure decisions, in the shapes captured from claude.ai on 2026-09-13.
  const REFUSED = 400;
  let out = api.selectionOutcome("code", "PATCH", JSON.stringify({ model: "claude-deepseek-flash", thinking: { type: "effort", effort: "max" } }), REFUSED, cfg, {});
  ok(out.choices && out.choices.code.model === "claude-deepseek-flash" && out.choices.code.thinking.effort === "max",
     "a refused PATCH for one of ours is remembered with its thinking");
  ok(out.reply && out.reply.id === "code" && out.reply.model === "claude-deepseek-flash" &&
     out.reply.thinking_by_model.length === 2 && out.reply.thinking_by_model[1].id === "claude-deepseek-flash" &&
     out.reply.thinking_by_model[0].id === "claude-opus-5", "and answered in the server's shape, keeping the other models' thinking");
  out = api.selectionOutcome("code", "PATCH", JSON.stringify({ model: "claude-deepseek-flash" }), REFUSED, cfg, {});
  ok(out.choices.code.thinking && out.choices.code.thinking.effort === "xhigh", "no thinking in the request: the model's default effort is used");
  out = api.selectionOutcome("code", "PATCH", JSON.stringify({ model: "claude-opus-4-8" }), REFUSED, cfg, { code: { model: "claude-deepseek-flash" } });
  ok(out.choices === null && out.reply === null, "a refused PATCH for an Anthropic model is not ours to answer");
  out = api.selectionOutcome("code", "PATCH", JSON.stringify({ model: "claude-opus-5" }), 200, cfg, { code: { model: "claude-deepseek-flash" } });
  ok(out.choices && !("code" in out.choices) && out.reply === null, "an accepted PATCH drops the memory for that surface");
  out = api.selectionOutcome("code", "PATCH", JSON.stringify({ model: "claude-opus-5" }), 200, cfg, {});
  ok(out.choices === null, "and changes nothing when there was none");
  // The page also PATCHes {thinking} alone (the effort menu) and {fast_mode}:
  // the server applies those to the model IT holds (Opus) and answers 200 -
  // that must not forget our model, and the thinking asked for is ours.
  out = api.selectionOutcome("code", "PATCH", JSON.stringify({ thinking: { type: "effort", effort: "low" } }), 200, cfg,
    { code: { model: "claude-deepseek-flash", thinking: { type: "effort", effort: "max" } } });
  ok(out.choices && out.choices.code.model === "claude-deepseek-flash" && out.choices.code.thinking.effort === "low",
     "an accepted PATCH without a model keeps the memory and takes the new thinking");
  ok(out.reply && out.reply.model === "claude-deepseek-flash" && out.reply.thinking.effort === "low" &&
     out.reply.thinking_by_model.some((e) => e.id === "claude-deepseek-flash" && e.thinking.effort === "low"),
     "and the page is answered with our state, not the server's");
  out = api.selectionOutcome("code", "PATCH", JSON.stringify({ fast_mode: "off" }), 200, cfg, { code: { model: "claude-deepseek-flash", thinking: { type: "effort", effort: "max" } } });
  ok(out.choices && out.choices.code.thinking.effort === "max" && out.reply && out.reply.model === "claude-deepseek-flash",
     "a fast_mode write keeps the remembered thinking");
  out = api.selectionOutcome("code", "PATCH", JSON.stringify({ thinking: { type: "effort", effort: "low" } }), 200, cfg, {});
  ok(out.choices === null && out.reply === null, "with no memory a model-less write is the server's business");
  out = api.selectionOutcome("code", "PATCH", JSON.stringify({ model: "claude-deepseek-flash[1m]" }), REFUSED, cfg, {});
  ok(out.choices && out.choices.code.model === "claude-deepseek-flash[1m]" && out.reply.model === "claude-deepseek-flash[1m]",
     "the [1m] spelling is one of ours too");
  out = api.selectionOutcome("code", "GET", "", 200, cfg, {});
  ok(out.choices === null && out.reply === null, "only PATCH is looked at");
  out = api.selectionOutcome("code", "PATCH", "not json", REFUSED, cfg, {});
  ok(out.choices === null && out.reply === null, "an unreadable body is left alone");

  // The next bootstrap carries the choice as the server would.
  const boot = bootstrap();
  boot.model_selector_state = [JSON.parse(JSON.stringify(serverState)), { id: "chat", model: "claude-opus-5" }];
  const enriched = api.enrichBootstrap(boot, cfg, { code: { model: "claude-deepseek-flash", thinking: { type: "effort", effort: "max" } } });
  const st = enriched.model_selector_state[0];
  ok(st.model === "claude-deepseek-flash" && st.thinking.effort === "max", "the code state now names our model and its effort");
  ok(st.thinking_by_model.length === 2 && st.thinking_by_model[1].id === "claude-deepseek-flash", "and lists it in thinking_by_model");
  ok(enriched.model_selector_state[1].model === "claude-opus-5", "other surfaces are untouched");
  const boot2 = bootstrap();
  boot2.model_selector_state = [JSON.parse(JSON.stringify(serverState))];
  const e2 = api.enrichBootstrap(boot2, cfg, { code: { model: "claude-gone" } });
  ok(e2.model_selector_state[0].model === "claude-opus-5", "a remembered model that is no longer configured is ignored");

  // Through the CDP flow: a refused PATCH is fulfilled, the store written, and
  // the following bootstrap replays it.
  const f = fakeWc("https://claude.ai/code");
  on["web-contents-created"]({}, f.wc);
  f.listeners["did-start-navigation"]({ url: "https://claude.ai/code", isMainFrame: true });
  f.sent.length = 0;
  f.wc.__body = { body: JSON.stringify({ error: { details: { error_code: "model_not_selectable" } } }), base64Encoded: false };
  f.dbgListeners.message({}, "Fetch.requestPaused", {
    requestId: "p1", responseStatusCode: 400, responseHeaders: [],
    request: { url: "https://claude.ai/api/organizations/org-1/model_selector_state/code", method: "PATCH",
      postData: JSON.stringify({ model: "claude-deepseek-flash", thinking: { type: "effort", effort: "max" } }) }
  });
  await settle();
  const ful = f.sent.find((s) => s.method === "Fetch.fulfillRequest");
  ok(!!ful && ful.params.requestId === "p1" && ful.params.responseCode === 200 &&
     JSON.parse(Buffer.from(ful.params.body, "base64").toString("utf8")).model === "claude-deepseek-flash",
     "the refused PATCH is answered 200 with our model");
  const stored = JSON.parse(readFileSync(join(dir, "custom-models", "selection.json"), "utf8"));
  ok(stored.code && stored.code.model === "claude-deepseek-flash", "the choice is written to custom-models/selection.json");
  f.sent.length = 0;
  const b3 = bootstrap();
  b3.model_selector_state = [JSON.parse(JSON.stringify(serverState))];
  f.wc.__body = { body: JSON.stringify(b3), base64Encoded: false };
  f.dbgListeners.message({}, "Fetch.requestPaused", { requestId: "b1", request: { url: "https://claude.ai/edge-api/bootstrap/org-1/app_start" },
    responseStatusCode: 200, responseHeaders: [] });
  await settle();
  const ful2 = f.sent.find((s) => s.method === "Fetch.fulfillRequest");
  const replayed = ful2 && JSON.parse(Buffer.from(ful2.params.body, "base64").toString("utf8"));
  ok(replayed && replayed.model_selector_state[0].model === "claude-deepseek-flash", "the next bootstrap replays the choice");
  f.sent.length = 0;
  f.wc.__body = { body: JSON.stringify({ id: "code", model: "claude-opus-5", thinking_by_model: [] }), base64Encoded: false };
  f.dbgListeners.message({}, "Fetch.requestPaused", {
    requestId: "p2", responseStatusCode: 200, responseHeaders: [],
    request: { url: "https://claude.ai/api/organizations/org-1/model_selector_state/code", method: "PATCH", postData: JSON.stringify({ model: "claude-opus-5" }) }
  });
  await settle();
  ok(f.sent.some((s) => s.method === "Fetch.continueRequest" && s.params.requestId === "p2") && !f.sent.some((s) => s.method === "Fetch.fulfillRequest"),
     "an accepted PATCH passes through untouched");
  ok(!("code" in JSON.parse(readFileSync(join(dir, "custom-models", "selection.json"), "utf8"))), "and forgets our choice for that surface");
  rmSync(dir, { recursive: true, force: true });
}

// --- sub-agent types and the system-prompt line ----------------------------------
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), JSON.stringify({ customModels: { providers: [
    { id: "deepseek", baseUrl: "https://api.deepseek.com/anthropic", apiKey: "sk-test-1234567890", models: [
      { id: "deepseek-flash", name: "DeepSeek Flash", context: "1m" },
      { id: "deepseek-pro", name: "DeepSeek Pro", context: "both", agent: { name: "Bad Name!", description: "Judge-free fan-out on Pro" } },
      { id: "quiet", agent: false }
    ] },
    { id: "gw", baseUrl: "http://127.0.0.1:8787", apiKey: "sk-test-1234567890", models: [
      { id: "gemini-3.8-flash" },
      { id: "flash2", name: "DeepSeek Flash" },
      { id: "x", name: "Explore", agent: { prompt: "Tu es Explore sur X." } }
    ] }
  ] } }));
  switchOn(dir);
  const { api, diag } = load(dir);
  const LOCAL = await local(api);
  const cfg = api.readConfig();
  const names = {};
  cfg.providers.forEach((p) => p.models.forEach((m) => { names[p.id + "/" + m.id] = m.agent ? m.agentName : null; }));
  ok(names["deepseek/deepseek-flash"] === "deepseek-flash", "a type is named from the display name, slugged: " + names["deepseek/deepseek-flash"]);
  ok(names["gw/gemini-3.8-flash"] === "gemini-3-8-flash", "dots and the like become dashes: " + names["gw/gemini-3.8-flash"]);
  ok(names["deepseek/deepseek-pro"] === "deepseek-pro", "an invalid configured name falls back to the generated one: " + names["deepseek/deepseek-pro"]);
  await new Promise((r) => setTimeout(r, 5));
  ok(diag.some((l) => /agent\.name "bad name!"/.test(l)), "and says so once");
  ok(names["deepseek/quiet"] === null, "agent: false means no type");
  ok(names["gw/flash2"] === "deepseek-flash-gw", "a display name already taken gets the provider id: " + names["gw/flash2"]);
  ok(names["gw/x"] === "explore-gw", "a built-in type's name is never shadowed: " + names["gw/x"]);

  const defs = api.agents(undefined, LOCAL);
  ok(defs && Object.keys(defs).sort().join(",") === "deepseek-flash,deepseek-flash-gw,deepseek-pro,explore-gw,gemini-3-8-flash",
     "agents(): one definition per model with a type: " + Object.keys(defs || {}).join(","));
  ok(defs["deepseek-flash"].model === "claude-deepseek-flash[1m]" && defs["gemini-3-8-flash"].model === "claude-gemini-3.8-flash[1m]",
     "a definition runs the model under its listed id");
  ok(defs["deepseek-pro"].model === "claude-deepseek-pro[1m]", "a model listed twice (both) runs its agent on the 1M twin");
  ok(/^Sub-agent running on DeepSeek Flash via deepseek/.test(defs["deepseek-flash"].description) &&
     /^You are a sub-agent running on DeepSeek Flash, a custom model served by deepseek/.test(defs["deepseek-flash"].prompt),
     "the generated description and prompt name the model and the provider");
  ok(defs["deepseek-pro"].description === "Judge-free fan-out on Pro" && /^You are a sub-agent/.test(defs["deepseek-pro"].prompt),
     "a configured description is used as is, the prompt stays generated");
  ok(defs["explore-gw"].prompt === "Tu es Explore sur X." && /^Sub-agent running on Explore via gw/.test(defs["explore-gw"].description),
     "and the reverse");
  ok(!("tools" in defs["deepseek-flash"]), "no tool restriction: the type inherits the session's tools");
  const theirs = { "deepseek-flash": { description: "the app's own", prompt: "p" }, other: { description: "o", prompt: "q" } };
  const merged = api.agents(theirs, LOCAL);
  ok(merged !== theirs && merged["deepseek-flash"].description === "the app's own" && merged.other && merged["gemini-3-8-flash"],
     "the app's own definitions are kept and win a name clash");
  ok(api.agents("nonsense", LOCAL) === "nonsense" && api.agents([1], LOCAL).length === 1, "an unexpected shape from the app is left alone");

  const line = api.appendSystemPrompt(undefined, LOCAL);
  ok(typeof line === "string" && /^Custom models available in this app \(claude-desktop-extra\)/.test(line), "appendSystemPrompt(): the line, alone when the app has none");
  ok(/claude-deepseek-flash\[1m\] \(DeepSeek Flash, deepseek; sub-agent type deepseek-flash\)/.test(line) &&
     /claude-deepseek-pro and claude-deepseek-pro\[1m\] \(DeepSeek Pro, deepseek; sub-agent type deepseek-pro\)/.test(line) &&
     /claude-quiet\[1m\] \(quiet, deepseek\)[;.]/.test(line), "it lists every id with its name, provider and type (none for quiet): " + line);
  ok(/subagent_type/.test(line) && /agentType: "<type>"/.test(line) && /not valid values for the Agent tool's `model` parameter/.test(line),
     "and says how to launch one, and where the ids are refused");
  ok(!/Sub-agents launched without a model/.test(line), "no sub-agent default: not mentioned");
  ok(api.appendSystemPrompt("The app's suffix.", LOCAL) === "The app's suffix.\n\n" + line, "appended after the app's own suffix");
  ok(api.appendSystemPrompt("  ", LOCAL) === line, "a blank suffix is replaced");
  const arr = api.appendSystemPrompt(["a", "b"], LOCAL);
  ok(Array.isArray(arr) && arr.length === 3 && arr[2] === line, "an array suffix gets one more entry");
  ok(!("CLAUDE_CODE_SUBAGENT_MODEL" in await spawned(api)), "no sub-agent default: the CLI env is silent about it");

  // The default sub-agent model and the announce switch through the panel.
  const { h, api: api2 } = load(dir);
  let r = await h["cdb-cm:subagent-set"](okSenderEv, "nope");
  ok(r.ok === false && /not a configured custom model/.test(r.error), "subagent-set refuses an unknown model");
  r = await h["cdb-cm:subagent-set"](okSenderEv, "deepseek-flash[1m]");
  ok(r.ok === true && r.subagentModel === "claude-deepseek-flash[1m]", "subagent-set resolves a bare id (even with [1m]) to the listed id: " + r.subagentModel);
  ok(JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8")).customModels.subagentModel === "claude-deepseek-flash",
     "and writes the alias");
  const LOCAL2 = await local(api2);
  ok(LOCAL2.options.env.CLAUDE_CODE_SUBAGENT_MODEL === "claude-deepseek-flash[1m]", "the CLI env then carries CLAUDE_CODE_SUBAGENT_MODEL");
  ok(/Sub-agents launched without a model of their own run on claude-deepseek-flash\[1m\]\./.test(api2.appendSystemPrompt(undefined, LOCAL2)),
     "and the line mentions it");
  r = await h["cdb-cm:subagent-set"](okSenderEv, "");
  ok(r.ok === true && r.subagentModel === "" && !("subagentModel" in (JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8")).customModels || {})),
     "an empty value clears it");
  r = await h["cdb-cm:announce-set"](okSenderEv, "no");
  ok(r.ok === false, "announce-set wants a boolean");
  r = await h["cdb-cm:announce-set"](okSenderEv, false);
  ok(r.ok === true && r.announce === false && r.announceText === "", "announce off: reported, no text");
  ok(api2.appendSystemPrompt("keep", LOCAL2) === "keep" && api2.appendSystemPrompt(undefined, LOCAL2) === undefined, "and the suffix is left exactly as the app had it");
  ok(api2.agents(undefined, LOCAL2)["deepseek-flash"], "the types are still defined - only the line is off");
  r = await h["cdb-cm:announce-set"](okSenderEv, true);
  ok(r.ok === true && r.announce === true && !("announce" in (JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8")).customModels || {})),
     "announce on again is the default, so the key is dropped");
  const det = await h["cdb-cm:config-read"](okSenderEv);
  const pro = det.providers[0].models[1];
  ok(pro.agent === true && pro.agentName === "deepseek-pro" && pro.agentDescription === "Judge-free fan-out on Pro" && pro.agentPrompt === "" &&
     pro.agentDefaults.name === "deepseek-pro" && /^Sub-agent running on DeepSeek Pro/.test(pro.agentDefaults.description),
     "the panel sees the type, what is customised and the generated defaults");
  ok(det.providers[0].models[2].agent === false && det.providers[0].models[2].agentName === "", "and a model without a type");
  ok(typeof det.announceText === "string" && /^Custom models available/.test(det.announceText), "and the line itself");
  rmSync(dir, { recursive: true, force: true });
}

// --- only a routed session gets them; an SSH session loses the marker --------
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), JSON.stringify({ customModels: {
    enabled: true, subagentModel: "deepseek-flash", smallFastModel: "deepseek-flash", providers: [
      { id: "deepseek", baseUrl: "https://api.deepseek.com/anthropic", apiKey: "sk-test-1234567890", models: [{ id: "deepseek-flash" }] }] } }));
  const { api, diag, sandbox } = load(dir, { BUN_OPTIONS: "--smol" });
  const LOCAL = await local(api);
  const cowork = { options: { env: { PATH: "/usr/bin", CLAUDE_CODE_OAUTH_TOKEN: "t" } } };
  ok(api.agents(undefined, cowork) === undefined && api.appendSystemPrompt("x", cowork) === "x",
     "a query from another env builder (Cowork, Dispatch, a helper) gets no type and no line");
  ok(api.agents(undefined, LOCAL)["deepseek-flash"], "a local Code session routed through the gateway does");
  // Recognised by identity: an env that merely looks routed is not.
  const lookalike = { options: { env: Object.assign({}, LOCAL.options.env) } };
  ok(api.agents(undefined, lookalike) === undefined, "a copy that only looks like a routed env is not taken for one (identity, not content)");
  ok(api.agents(undefined, undefined) === undefined && api.appendSystemPrompt(undefined, undefined) === undefined, "no transport: nothing");
  ok(api.agents(undefined, {}) === undefined && api.agents(undefined, {}) === undefined &&
     diag.filter((l) => /transport has no options\.env/.test(l)).length === 1,
     "a transport without options.env (upstream moved it): nothing, said once in the log");
  ok(LOCAL.options.env.CLAUDE_CODE_SUBAGENT_MODEL === "claude-deepseek-flash[1m]" && LOCAL.options.env.ANTHROPIC_SMALL_FAST_MODEL === "claude-deepseek-flash",
     "the model slots ride with the gateway's variables, in the spawn copy");

  // SSH / WSL: configureSSHSpawn (sub-patch D) runs on the session env B
  // marked, before the query is spawned.
  const base = { PATH: "/usr/bin", CLAUDE_CODE_OAUTH_TOKEN: "t", ANTHROPIC_BASE_URL: "https://api.anthropic.com" };
  const sshOpts = { env: Object.assign({}, base, await api.cliEnv(base)) };
  ok(sshOpts.env.CDB_CUSTOM_MODELS_SESSION === "1", "setup: the SSH session's env carries the marker");
  api.remoteSpawn(sshOpts);
  ok(JSON.stringify(sshOpts.env) === JSON.stringify(base), "remoteSpawn() takes the marker out: the remote env is exactly upstream's");
  ok(diag.some((l) => /remote session: custom models left out/.test(l)), "and logs it");
  await api.whenRouting();
  const sshSpawn = api.spawnEnv(Object.assign({}, sshOpts.env));
  ok(!GATEWAY_VARS.some((k) => k in sshSpawn && sshSpawn[k] !== base[k]) && !("CLAUDE_CODE_SUBAGENT_MODEL" in sshSpawn) &&
     !("ANTHROPIC_SMALL_FAST_MODEL" in sshSpawn),
     "so the query's spawn copy gets neither the gateway's variables (no loopback address for the remote spawner) nor the model slots");
  ok(api.agents(undefined, { options: { env: sshSpawn } }) === undefined, "and sub-patch C hands that session no sub-agent type");
  ok(await throws(() => api.spawnEnv(Object.assign({}, sshOpts.env), { model: "claude-deepseek-flash" }), /only in local Code sessions on this computer/),
     "an SSH session on a custom model is refused when its query is created (it would go to Anthropic)");
  // Defensive: our gateway's own variables in a remote env are taken out too.
  const leaked = { env: Object.assign({ PATH: "x" }, sandbox.__gws[0] ? { ANTHROPIC_UNIX_SOCKET: sandbox.__gws[0].sock, ANTHROPIC_BASE_URL: GW_URL } : {}) };
  api.remoteSpawn(leaked);
  ok(JSON.stringify(leaked.env) === '{"PATH":"x"}', "a gateway variable of ours in a remote env is removed");
  const theirs = { env: { ANTHROPIC_UNIX_SOCKET: "/run/other.sock", ANTHROPIC_BASE_URL: "https://gw.corp.example" } };
  api.remoteSpawn(theirs);
  ok(theirs.env.ANTHROPIC_UNIX_SOCKET === "/run/other.sock" && theirs.env.ANTHROPIC_BASE_URL === "https://gw.corp.example",
     "values that are not ours are left alone");
  api.remoteSpawn(undefined);
  api.remoteSpawn({});
  ok(true, "a missing options object or env is survived");
  rmSync(dir, { recursive: true, force: true });
}

// --- the spawn copy builds on the env upstream is about to send ---------------------
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), JSON.stringify({ customModels: {
    enabled: true, subagentModel: "deepseek-flash", providers: [
      { id: "deepseek", baseUrl: "https://api.deepseek.com/anthropic", apiKey: "sk-test-1234567890", models: [{ id: "deepseek-flash" }] }] } }));
  const { api } = load(dir, { BUN_OPTIONS: "--from-process-env" });
  // The user's Code-tab variables are in upstream's env, not in process.env.
  const base = { PATH: "/usr/bin", BUN_OPTIONS: "--user-set", CLAUDE_CODE_SUBAGENT_MODEL: "claude-sonnet-9" };
  const env = await spawned(api, base);
  ok(env.BUN_OPTIONS === "--user-set" && env.CLAUDE_CODE_SUBAGENT_MODEL === "claude-deepseek-flash[1m]",
     "the user's own BUN_OPTIONS is left as it is; the sub-agent default is ours while routed");
  rmSync(dir, { recursive: true, force: true });
}
{
  // A profile path with a space was refused by BUN_OPTIONS; the socket has no such limit.
  const dir = mkdtempSync(join(tmpdir(), "cdb cm main "));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), JSON.stringify({ customModels: { enabled: true, providers: [
    { id: "deepseek", baseUrl: "https://api.deepseek.com/anthropic", apiKey: "sk-test-1234567890", models: [{ id: "deepseek-flash" }] }] } }));
  const { api, diag } = load(dir);
  const env = await spawned(api);
  ok(env.ANTHROPIC_UNIX_SOCKET === join(dir, "custom-models", "run") + "/gw-0123456789ab.sock" && !diag.some((l) => /whitespace/.test(l)),
     "a profile path with whitespace is routed like any other");
  rmSync(dir, { recursive: true, force: true });
}

// --- sub-agent fields through model-set ---------------------------------------------
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  const { h } = load(dir);
  let r = await h["cdb-cm:provider-set"](okSenderEv, { id: "ds", baseUrl: "https://api.deepseek.com/anthropic", apiKey: "sk-test-1234567890" });
  ok(r.ok === true, "provider added");
  r = await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "deepseek-flash", name: "DeepSeek Flash", agent: true, agentName: "", agentDescription: "", agentPrompt: "" });
  ok(r.ok === true && r.providers[0].models[0].agentName === "deepseek-flash", "a model added with empty agent fields gets the generated type");
  let written = JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8")).customModels.providers[0].models[0];
  ok(!("agent" in written), "and nothing about it is written (the defaults are not stored)");
  r = await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "deepseek-pro", agent: true, agentName: "Fan-Out", agentDescription: "Fan-out only", agentPrompt: "Do the step." });
  ok(r.ok === true && r.providers[0].models[1].agentName === "fan-out", "a typed name is lowercased and used");
  written = JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8")).customModels.providers[0].models[1];
  ok(written.agent && written.agent.name === "fan-out" && written.agent.description === "Fan-out only" && written.agent.prompt === "Do the step.",
     "the customised texts are written under agent");
  r = await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "deepseek-x", agent: true, agentName: "fan-out" });
  ok(r.ok === false && /sub-agent name fan-out is already used by ds \/ deepseek-pro/.test(r.error), "a typed name already taken is refused: " + r.error);
  r = await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "deepseek-x", agent: true, agentName: "general-purpose" });
  ok(r.ok === false && /built-in/.test(r.error), "a built-in type's name is refused");
  r = await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "deepseek-x", agent: true, agentName: "Not/ok" });
  ok(r.ok === false && /lowercase letters, digits and -/.test(r.error), "an invalid name is refused");
  r = await h["cdb-cm:model-set"](okSenderEv, "ds", { id: "deepseek-pro", agent: false });
  ok(r.ok === true && r.providers[0].models[1].agent === false && r.providers[0].models[1].agentName === "", "unticking the type");
  written = JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8")).customModels.providers[0].models[1];
  ok(written.agent === false, "is written as agent: false");
  rmSync(dir, { recursive: true, force: true });
}

// --- sender checks ------------------------------------------------------------
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  const { h } = load(dir);
  const res = await h["cdb-cm:pref-set"](sender("https://evil.example/?next=claude.ai"), true);
  ok(res.ok === false && /sender/.test(res.error), "rejects a sender whose URL merely contains claude.ai");
  const res2 = await h["cdb-cm:pref-read"]({ sender: { getURL: () => "https://claude.ai/" } });
  ok(res2.ok === false, "a sender without isDestroyed() is rejected (fails closed)");
  const bad = await h["cdb-cm:pref-set"](okSenderEv, "yes");
  ok(bad.ok === false, "pref-set rejects a non-boolean");
  for (const u of ["https://claude.ai/x", "https://preview.claude.ai/x", "https://claude.com/x", "https://preview.claude.com/x"]) {
    const r = await h["cdb-cm:pref-read"](sender(u));
    ok(r.ok === true, "accepts " + u);
  }
  rmSync(dir, { recursive: true, force: true });
}

// --- Claude models on your API credit, next to the subscription's -------------------
// A provider listing claude-opus-5-5 once took every Opus session away from
// the subscription: the alias was the very id the picker's Claude entry
// sends. Such a model is now listed under claude-<provider>-<model>, so both
// entries work; only a provider id that keeps the collision (a provider named
// "opus") gets its models skipped. A family this rule does not know is
// caught once a bootstrap lists it. api.anthropic.com is native: the gateway
// forwards the CLI's request as it is.
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.json"), JSON.stringify({ customModels: { enabled: true, providers: [
    { id: "anthropic", baseUrl: "https://api.anthropic.com/v1/", apiKey: "sk-ant-api-1234567890",
      models: [{ id: "claude-opus-5-5", name: "Opus 5.5 (API)" }, { id: "claude-sonnet-5-5" }] },
    { id: "ds", baseUrl: "https://api.deepseek.com/anthropic", apiKey: "sk-secret-1234567890",
      models: [{ id: "deepseek-flash" }, { id: "claude-nova-1" }, { id: "claude-mythos-5-2" }, { id: "opus-5-5" }] },
    { id: "opus", baseUrl: "https://gw.example/anthropic", apiKey: "sk-gw-1234567890",
      models: [{ id: "claude-sonnet-5-5" }, { id: "gw-model" }] }
  ] } }));
  const { h, api, diag, sandbox } = load(dir);
  const aliases = (c) => c.providers.flatMap((p) => p.models.map((m) => m.alias)).join(",");
  let cfg = api.readConfig();
  ok(aliases(cfg) === "claude-anthropic-opus-5-5,claude-anthropic-sonnet-5-5,claude-deepseek-flash,claude-nova-1,claude-ds-mythos-5-2,claude-ds-opus-5-5,claude-gw-model",
     "a Claude id (incl. mythos) is listed under its provider's id (opus-5-5 -> claude-ds-opus-5-5 too): " + aliases(cfg));
  ok(cfg.providers.find((p) => p.id === "anthropic").context === "1m" && cfg.providers.find((p) => p.id === "ds").context === "1m",
     "context: 1M everywhere when nothing says otherwise, Anthropic's own API included");
  ok(api.listedIds(cfg.providers[0].models[0]).join(",") === "claude-anthropic-opus-5-5[1m]", "so a Claude model on the API is listed as its [1m] id");
  {
    const d2 = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
    writeFileSync(join(d2, "claude-desktop-extra.json"), JSON.stringify({ customModels: { enabled: true, webSearch: "claude-gw-deepseek-chat[1m]", providers: [
      { id: "gw", baseUrl: "https://gw.example/anthropic", apiKey: "sk-gw-1234567890",
        models: [{ id: "claude-haiku-4-5" }, { id: "anthropic/claude-sonnet-4.5" }, { id: "gw-deepseek-chat" }] },
      { id: "pinned", baseUrl: "https://pin.example/anthropic", apiKey: "sk-pin-1234567890", context: "1m", models: [{ id: "claude-haiku-4-5" }] }
    ] } }));
    const { api: a2 } = load(d2);
    const c2 = a2.readConfig();
    const ctx = c2.providers[0].models.map((m) => m.id + "=" + m.context).join(",");
    ok(ctx === "claude-haiku-4-5=1m,anthropic/claude-sonnet-4.5=1m,gw-deepseek-chat=1m",
       "a Claude model gets 1M by default like any other (the form changes it): " + ctx);
    ok(c2.providers[1].models[0].context === "1m", "a provider whose file says 1m gives it to its Claude models too");
    ok(c2.webSearch === "claude-gw-deepseek-chat", "webSearch accepts the [1m] spelling the picker shows: " + c2.webSearch);
    rmSync(d2, { recursive: true, force: true });
  }
  const anth = cfg.allProviders.find((p) => p.id === "anthropic");
  ok(anth.baseUrl === "https://api.anthropic.com" && anth.native === true, "a base typed with /v1 is the base; api.anthropic.com is native");
  ok(anth.models[0].name === "Opus 5.5 (API)" && anth.models[1].name === "claude-sonnet-5-5 (anthropic)",
     "a renamed model without a name says whose it is: " + anth.models[1].name);
  ok(cfg.allProviders.find((p) => p.id === "ds").native === false, "another host is not");
  const op = cfg.allProviders.find((p) => p.id === "opus");
  ok(op.shadowed.join(",") === "claude-sonnet-5-5" && op.models.map((m) => m.id).join(",") === "gw-model",
     "under a provider named opus the alias would still be Anthropic's (claude-opus-sonnet-5-5): skipped");
  ok(diag.some((l) => /provider opus: claude-sonnet-5-5 would be listed as claude-opus-sonnet-5-5, one of Anthropic's own model ids - skipped/.test(l)),
     "the log says why and what to do");
  const det = await h["cdb-cm:config-read"](okSenderEv);
  ok(det.providers.find((p) => p.id === "opus").shadowed.length === 1 && det.providers.find((p) => p.id === "anthropic").native === true,
     "config-read hands the skipped ids and the native flag to the panel");
  api.syncRoutes();
  const routesFile = () => gwRoutes(sandbox);
  const ra = routesFile().providers.find((p) => p.id === "anthropic");
  ok(ra.native === true && ra.baseUrl === "https://api.anthropic.com" &&
     ra.models.map((m) => m.id + "=" + m.alias).join(",") === "claude-opus-5-5=claude-anthropic-opus-5-5,claude-sonnet-5-5=claude-anthropic-sonnet-5-5",
     "the gateway's routes name each model's alias and the native provider");
  ok(!routesFile().providers.find((p) => p.id === "ds").native, "a compatible provider is not marked native");
  const boot = api.enrichBootstrap(bootstrap(), cfg);
  const ccd = boot.model_selector_config.find((s) => s.id === "ccd").models;
  ok(ccd.filter((m) => m.id === "claude-opus-5").length === 1 && ccd.some((m) => m.id === "claude-anthropic-opus-5-5[1m]" && m.name === "Opus 5.5 (API)") &&
     !ccd.some((m) => m.id === "claude-opus-5-5" || m.id === "claude-sonnet-5-5"),
     "the picker keeps the subscription's entries and adds the API ones under their own ids");
  let r = await h["cdb-cm:model-set"](okSenderEv, "anthropic", { id: "claude-haiku-4-5" });
  ok(r.ok !== false && r.providers.find((p) => p.id === "anthropic").models.some((m) => m.alias === "claude-anthropic-haiku-4-5"),
     "model-set takes a Claude id and lists it under the provider's id");
  r = await h["cdb-cm:model-set"](okSenderEv, "opus", { id: "haiku-4-5" });
  ok(r.ok === false && /would be listed as claude-opus-haiku-4-5, one of Anthropic's own model ids - give the provider another id/.test(r.error),
     "and refuses one that would still collide: " + r.error);
  await h["cdb-cm:websearch-set"](okSenderEv, "claude-anthropic-opus-5-5");
  ok(api.readConfig().webSearch === "claude-anthropic-opus-5-5", "the API model can be the web-search model, by its alias");
  r = await h["cdb-cm:model-delete"](okSenderEv, "anthropic", "claude-opus-5-5");
  ok(r.ok !== false && !api.readConfig().webSearch, "removing it drops the references made to its alias");
  // A family this rule does not know: the bootstrap's own list is the judge.
  const b2 = bootstrap();
  b2.model_selector_config.find((s) => s.id === "ccd").models.push({ id: "claude-nova-1", name: "Nova 1", section: "main" });
  ok(api.rememberServerState(b2, cfg) === true, "a bootstrap listing an id we route says so (the caller re-reads the config)");
  cfg = api.readConfig();
  ok(cfg.providers.find((p) => p.id === "ds").models.some((m) => m.alias === "claude-ds-nova-1") && !aliases(cfg).split(",").includes("claude-nova-1"),
     "after it, that model moves under its provider's id: " + aliases(cfg));
  ok(api.rememberServerState(bootstrap(), cfg) === false, "nothing left to collide: false");
  api.syncRoutes(); // what the bootstrap handler does when rememberServerState() says true
  ok(routesFile().providers.find((p) => p.id === "ds").models.some((m) => m.alias === "claude-ds-nova-1"), "and the gateway's routes follow");
  rmSync(dir, { recursive: true, force: true });
}

// --- one model on two providers -------------------------------------------------
// The same id on two endpoints (DeepSeek's own API and a gateway) once kept
// only the first provider's copy. Each copy is now listed under its provider,
// and the app-wide choices made through the panel follow the renames.
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-main-"));
  writeFileSync(join(dir, "claude-desktop-extra.json"), JSON.stringify({ customModels: { enabled: true,
    smallFastModel: "deepseek-chat", subagentModel: "claude-deepseek-chat", providers: [
      { id: "deepseek", baseUrl: "https://api.deepseek.com/anthropic", apiKey: "sk-ds-1234567890", models: [{ id: "deepseek-chat" }] },
      { id: "or", baseUrl: "https://openrouter.example/api", apiKey: "sk-or-1234567890", models: [{ id: "other" }] }
    ] } }));
  const { h, api, diag, sandbox } = load(dir);
  const aliases = (c) => c.providers.flatMap((p) => p.models.map((m) => p.id + "/" + m.id + "=" + m.alias)).join(",");
  ok(aliases(api.readConfig()) === "deepseek/deepseek-chat=claude-deepseek-chat,or/other=claude-other", "listed once: the plain name");
  let r = await h["cdb-cm:model-set"](okSenderEv, "or", { id: "deepseek-chat", name: "DeepSeek via OR" });
  let cfg = api.readConfig();
  ok(r.ok !== false && aliases(cfg) === "deepseek/deepseek-chat=claude-deepseek-deepseek-chat,or/other=claude-other,or/deepseek-chat=claude-or-deepseek-chat",
     "added on a second provider: both copies are listed under their provider: " + aliases(cfg));
  const ds = cfg.providers[0].models[0], orc = cfg.providers[1].models[1];
  ok(ds.name === "deepseek-chat (deepseek)" && orc.name === "DeepSeek via OR", "an unnamed copy says whose it is, a named one keeps its name");
  ok(cfg.smallFastModel === "claude-deepseek-deepseek-chat" && cfg.subagentModel === "claude-deepseek-deepseek-chat[1m]",
     "the app-wide choices that named it follow it to its new name, on the same provider: " + cfg.smallFastModel + " / " + cfg.subagentModel);
  const json = JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8")).customModels;
  ok(json.smallFastModel === "claude-deepseek-deepseek-chat" && json.subagentModel === "claude-deepseek-deepseek-chat", "and are rewritten in the .json");
  await new Promise((res) => setTimeout(res, 5));
  ok(diag.some((l) => /smallFastModel named deepseek-chat, now listed as claude-deepseek-deepseek-chat - it follows/.test(l)), "the log says so");
  api.syncRoutes();
  const routes = gwRoutes(sandbox).providers;
  ok(routes.find((p) => p.id === "deepseek").models[0].alias === "claude-deepseek-deepseek-chat" &&
     routes.find((p) => p.id === "or").models.find((m) => m.id === "deepseek-chat").alias === "claude-or-deepseek-chat",
     "the gateway's routes send each name to its own provider, which receives the bare id");
  const ccd = api.enrichBootstrap(bootstrap(), cfg).model_selector_config.find((s) => s.id === "ccd").models;
  ok(ccd.some((m) => m.id === "claude-deepseek-deepseek-chat[1m]") && ccd.some((m) => m.id === "claude-or-deepseek-chat[1m]") &&
     !ccd.some((m) => /^claude-deepseek-chat(\[1m\])?$/.test(m.id)), "the picker has both entries and no longer the plain name");
  r = await h["cdb-cm:model-set"](okSenderEv, "or", { id: "deepseek-chat", name: "DeepSeek (OpenRouter)" });
  ok(r.ok !== false && aliases(api.readConfig()).includes("or/deepseek-chat=claude-or-deepseek-chat"), "saving the copy again changes nothing else");
  // A model whose name another provider's copy already has is refused.
  await h["cdb-cm:provider-set"](okSenderEv, { id: "x", baseUrl: "https://x.example", apiKey: "sk-x-1234567890" });
  r = await h["cdb-cm:model-set"](okSenderEv, "x", { id: "or-deepseek-chat" });
  ok(r.ok === false && /or-deepseek-chat would be listed as claude-or-deepseek-chat, which or already lists/.test(r.error),
     "a model whose name another provider's copy already has is refused, with that name: " + r.error);
  r = await h["cdb-cm:model-set"](okSenderEv, "x", { id: "deepseek-chat" });
  ok(r.ok !== false && aliases(api.readConfig()).includes("x/deepseek-chat=claude-x-deepseek-chat"), "a third copy gets its provider's name too");
  await h["cdb-cm:provider-delete"](okSenderEv, "x");
  // Removing the provider gives the remaining copy its plain name back, and the choices follow again.
  r = await h["cdb-cm:provider-delete"](okSenderEv, "or");
  cfg = api.readConfig();
  ok(r.ok !== false && aliases(cfg) === "deepseek/deepseek-chat=claude-deepseek-chat" && cfg.providers[0].models[0].name === "deepseek-chat",
     "with the other copy gone, the plain name and name are back: " + aliases(cfg));
  ok(cfg.smallFastModel === "claude-deepseek-chat" && cfg.subagentModel === "claude-deepseek-chat[1m]", "and the choices follow it back");
  // A hand edit listing the same id twice and naming the plain one: the log says which names to use.
  writeFileSync(join(dir, "claude-desktop-extra.json"), JSON.stringify({ customModels: { enabled: true, webSearch: "deepseek-chat", providers: [
    { id: "deepseek", baseUrl: "https://api.deepseek.com/anthropic", apiKey: "sk-ds-1234567890", models: [{ id: "deepseek-chat" }] },
    { id: "or", baseUrl: "https://openrouter.example/api", apiKey: "sk-or-1234567890", models: [{ id: "deepseek-chat" }] }
  ] } }));
  cfg = api.readConfig();
  await new Promise((res) => setTimeout(res, 5));
  ok(cfg.webSearch === "" && diag.some((l) => /webSearch names deepseek-chat, which more than one provider lists - name one of claude-deepseek-deepseek-chat, claude-or-deepseek-chat - web search stays on Anthropic/.test(l)),
     "a hand-written reference to a shared name is not guessed: the log names the two to choose from");
  rmSync(dir, { recursive: true, force: true });
}

// --- Windows (downstream build): the gateway's TCP branch ---------------------------
// No socket directory; the gateway's env() names a 127.0.0.1 address with a
// per-launch secret path and a NO_PROXY entry, which joins the session's own.
{
  const dir = mkdtempSync(join(tmpdir(), "cdb cm win-"));
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS);
  switchOn(dir);
  const { api, sandbox } = load(dir, { ComSpec: "C:\\Windows\\system32\\cmd.exe", XDG_RUNTIME_DIR: "/run/user/1000" }, { platform: "win32" });
  const env = await spawned(api, { NO_PROXY: "corp.example" });
  ok(sandbox.__gws.length === 1 && sandbox.__gws[0].opts.socketDir === null && sandbox.__gws[0].opts.platform === "win32",
     "win32: the gateway is created without a socket directory, platform win32");
  ok(env.ANTHROPIC_BASE_URL === "http://127.0.0.1:4555/s3cr3t" && env._CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL === "1" &&
     !("ANTHROPIC_UNIX_SOCKET" in env), "win32: the session gets the gateway's TCP address");
  ok(env.NO_PROXY === "corp.example,127.0.0.1" && env.no_proxy === "127.0.0.1",
     "win32: the gateway's noProxy() host joins the session's NO_PROXY, both spellings: " + env.NO_PROXY + " / " + env.no_proxy);
  ok(!hasOurs(env), "win32: no BUN_OPTIONS, no CDB_CUSTOM_MODELS_*");
  const ssh = { env: Object.assign({ PATH: "x" }, await api.cliEnv({ PATH: "x" })) };
  api.remoteSpawn(ssh);
  ok(JSON.stringify(ssh.env) === '{"PATH":"x"}', "win32: an SSH/WSL session loses the marker");
  rmSync(dir, { recursive: true, force: true });
}

// The sender guard is the shared one (js/sender_guard.js): exact-origin, with
// app://localhost (3P main window, opaque "null" origin normalised) accepted
// and nothing near it. Issue #318: 3P mode showed "rejected: unrecognized sender".
{
  const dir = mkdtempSync(join(tmpdir(), "cdb-cm-3p-"));
  const h = load(dir).h;
  const from = (u, parent = null) => ({ sender: { getURL: () => u, isDestroyed: () => false }, senderFrame: { parent } });
  for (const ch of ["cdb-cm:config-read", "cdb-cm:pref-read"]) {
    for (const u of ["https://claude.ai/x", "https://preview.claude.ai/x", "https://claude.com/",
                     "https://preview.claude.com/x", "app://localhost/", "app://localhost/new?x=1"]) {
      ok((await h[ch](from(u))).ok === true, ch + " sender " + u + " accepted");
    }
    for (const u of ["https://evil.example/", "app://localhost.evil/", "app://localhost:1234/", "app://other/",
                     "file:///home/u/x.html", "http://localhost:3000/", "http://claude.ai/", "not a url"]) {
      const r = await h[ch](from(u));
      ok(r.ok === false && /unrecognized sender/.test(r.error || ""), ch + " sender " + u + " rejected");
    }
    ok((await h[ch](from("app://localhost/", {}))).ok === false, ch + ": an app://localhost subframe is rejected");
  }
  rmSync(dir, { recursive: true, force: true });
}

// --- the Ollama context probe (js/ollama_probe.js, issue #377) ------------------------
// The helper itself: Ollama's /api/ps shape only, tag matching, and every
// failure (garbage, oversize, redirect, timeout, throw) is null within its bound.
{
  const dir = mkdtempSync(join(TMP, "cdb-cm-ollama-"));
  const { sandbox } = load(dir, {}, { ollamaProbe: true });
  const P = sandbox.__cdbOllamaProbe;
  ok(!!P && typeof P.probe === "function" && Object.isFrozen(P), "the probe is installed, frozen, on globalThis.__cdbOllamaProbe");
  const PS = { models: [
    { name: "llama3.1-48k:latest", model: "llama3.1-48k:latest", size: 8344567807, size_vram: 8344567807, context_length: 49152 },
    { name: "qwen2.5:7b", model: "qwen2.5:7b", size: 1000, size_vram: 800, context_length: 4096 }] };
  const json = (o, init) => Promise.resolve(new Response(typeof o === "string" ? o : JSON.stringify(o), init || { status: 200 }));
  sandbox.__fetchCalls.length = 0;
  sandbox.__fetchImpl = (url) => /\/api\/version$/.test(url) ? json({ version: "0.40.22" }) : json(PS);
  let r = await P.probe("http://localhost:11434/some/path?x=1");
  ok(!!r && r.version === null && r.models.length === 2 && r.models[0].name === "llama3.1-48k:latest" && r.models[0].context === 49152 &&
     r.models[0].gpuPercent === 100 && r.models[1].gpuPercent === 80, "a valid /api/ps: names, contexts and the GPU share: " + JSON.stringify(r));
  const c0 = sandbox.__fetchCalls[0];
  ok(sandbox.__fetchCalls.length === 1 && c0.url === "http://localhost:11434/api/ps" && c0.init.redirect === "manual" &&
     JSON.stringify(Object.keys(c0.init.headers)) === '["accept"]', "without version only /api/ps on the origin, redirects not followed, no header but Accept");
  sandbox.__fetchCalls.length = 0;
  r = await P.probe("http://127.0.0.1:11434", { version: true });
  ok(!!r && r.version === "0.40.22" && sandbox.__fetchCalls.map((c) => c.url).join(" ") === "http://127.0.0.1:11434/api/version http://127.0.0.1:11434/api/ps",
     "with version: /api/version first, then /api/ps");
  ok(P.findModel(r.models, "llama3.1-48k") === r.models[0] && P.findModel(r.models, "llama3.1-48k:latest") === r.models[0] &&
     P.findModel(r.models, "qwen2.5:7b") === r.models[1] && P.findModel(r.models, "qwen2.5") === null && P.findModel(r.models, "llama3.1") === null,
     "tag matching: a bare name is <name>:latest, a tagged one matches itself only");
  ok(P.findModel([{ name: "foo", model: "foo", context: 1, gpuPercent: null }], "foo:latest") !== null &&
     P.findModel([{ name: "foo", model: "foo", context: 1, gpuPercent: null }], "foo") !== null &&
     P.findModel([{ name: "foo:7b", model: "foo:7b", context: 1, gpuPercent: null }], "foo:latest") === null &&
     P.findModel([{ name: "foo", model: "foo", context: 1, gpuPercent: null }], ":latest") === null,
     "symmetric: an id foo:latest matches an entry named foo; another tag does not; a bare \":latest\" matches nothing");
  sandbox.__fetchImpl = () => json({ models: [] });
  r = await P.probe("http://localhost:11434");
  ok(!!r && r.models.length === 0, "an idle server: an empty list, not null");
  sandbox.__fetchImpl = () => json({ models: Array.from({ length: 12 }, (_, i) => ({ name: "m" + i, context_length: 8192 })) });
  r = await P.probe("http://localhost:11434");
  ok(!!r && r.models.length === 8 && r.models[0].gpuPercent === null, "at most 8 entries; no sizes -> gpuPercent null");
  const bad = [
    ["garbage", () => json("<html>not json</html>")],
    ["no models array", () => json({ models: "x" })],
    ["a context that is not a positive integer", () => json({ models: [{ name: "a", context_length: 4096.5 }] })],
    ["a zero context", () => json({ models: [{ name: "a", context_length: 0 }] })],
    ["a missing context (an older Ollama)", () => json({ models: [{ name: "a" }] })],
    ["no name", () => json({ models: [{ context_length: 4096 }] })],
    ["a size that is not a number", () => json({ models: [{ name: "a", context_length: 4096, size: "big" }] })],
    ["HTTP 500", () => json(PS, { status: 500 })],
    ["a redirect", () => Promise.resolve(new Response("", { status: 302, headers: { location: "http://evil.example/api/ps" } }))],
    ["an oversize body (streamed)", () => json(JSON.stringify(PS) + " ".repeat(70 * 1024))],
    ["an oversize Content-Length", () => Promise.resolve(new Response(JSON.stringify(PS), { status: 200, headers: { "content-length": String(1 << 20) } }))],
    ["a rejected fetch", () => Promise.reject(new Error("ECONNREFUSED"))],
    ["a throwing fetch", () => { throw new Error("boom"); }]
  ];
  for (const [what, impl] of bad) {
    sandbox.__fetchImpl = impl;
    let threw = false;
    try { r = await P.probe("http://localhost:11434"); } catch (e) { threw = true; }
    ok(!threw && r === null, what + " -> null, no throw");
  }
  sandbox.__fetchImpl = () => json({ version: "<script>" });
  ok((await P.probe("http://localhost:11434", { version: true })) === null, "a version that is not a version string -> null (not Ollama)");
  for (const u of ["file:///etc/passwd", "ftp://localhost/", "not a url", "", null]) {
    sandbox.__fetchCalls.length = 0;
    ok((await P.probe(u)) === null && sandbox.__fetchCalls.length === 0, "no request for a base URL that is not http(s): " + u);
  }
  // A server that never answers (and ignores the abort): null at the 3 s bound.
  sandbox.__fetchImpl = () => new Promise(() => {});
  const t0 = Date.now();
  r = await P.probe("http://localhost:11434");
  const took = Date.now() - t0;
  // Upper bound generous: a loaded CI runner may be slow to fire the timer.
  ok(r === null && took >= 2900 && took < 15000, "a hanging server: null after the 3 s bound (" + took + " ms)");
  // Headers arrive, then the body stalls: still null at the deadline.
  sandbox.__fetchImpl = () => Promise.resolve(new Response(new ReadableStream({
    start(c) { c.enqueue(new TextEncoder().encode('{"models":[')); } // never closed
  }), { status: 200 }));
  const t1 = Date.now();
  r = await P.probe("http://localhost:11434");
  const took1 = Date.now() - t1;
  ok(r === null && took1 >= 2900 && took1 < 15000, "a body that stalls after the headers: null at the 3 s bound (" + took1 + " ms)");
  ok(P.loopback("http://localhost:1") && P.loopback("http://127.9.0.1/") && P.loopback("http://[::1]:11434") && P.loopback("http://localhost.:1") &&
     !P.loopback("http://0.0.0.0:1") && !P.loopback("http://192.168.1.20:11434") && !P.loopback("http://localhost.example/"),
     "loopback: localhost, 127.0.0.0/8 and [::1] only");
  rmSync(dir, { recursive: true, force: true });
}
// The test handler: ollama added only for a keyless or local provider whose
// tested model Ollama lists; a keyed remote provider is never probed.
{
  const dir = mkdtempSync(join(TMP, "cdb-cm-ollama-"));
  writeFileSync(join(dir, "claude-desktop-extra.json"), JSON.stringify({ customModels: { providers: [
    { id: "ollama", baseUrl: "http://localhost:11434", noKey: true, context: "128k", models: [{ id: "llama3.1-48k" }] },
    { id: "lan", baseUrl: "http://192.168.1.20:11434", noKey: true, models: [{ id: "qwen2.5:7b", context: "200k" }] },
    { id: "local", baseUrl: "http://127.0.0.1:11434", apiKey: "sk-local-123", models: [{ id: "other" }] },
    { id: "ds", baseUrl: "https://api.deepseek.com/anthropic", apiKey: "sk-remote-123", models: [{ id: "llama3.1-48k" }] }] } }));
  const { h, sandbox } = load(dir, {}, { ollamaProbe: true });
  const PS = { models: [
    { name: "llama3.1-48k:latest", model: "llama3.1-48k:latest", size: 100, size_vram: 75, context_length: 49152 },
    { name: "qwen2.5:7b", model: "qwen2.5:7b", context_length: 4096 }] };
  sandbox.__fetchImpl = (url) => Promise.resolve(new Response(JSON.stringify(/\/api\/ps$/.test(url) ? PS : { id: "msg" }), { status: 200 }));
  sandbox.__fetchCalls.length = 0;
  let t = await h["cdb-cm:provider-test"](okSenderEv, "ollama");
  ok(t.ok === true && t.status === 200 && t.model === "llama3.1-48k" && JSON.stringify(t.ollama) === '{"context":49152,"gpuPercent":75,"window":128000}',
     "a keyless local provider: the test result carries Ollama's context, GPU share and the declared window: " + JSON.stringify(t));
  ok(sandbox.__fetchCalls.map((c) => c.url).join(" ") === "http://localhost:11434/v1/messages http://localhost:11434/api/ps" &&
     !("x-api-key" in sandbox.__fetchCalls[1].init.headers), "the probe runs after the test request and sends no key");
  t = await h["cdb-cm:provider-test"](okSenderEv, "lan");
  ok(t.ok === true && t.ollama && t.ollama.context === 4096 && t.ollama.window === 200000 && t.ollama.gpuPercent === null,
     "keyless on a LAN address: probed too (no key to leak), tagged id matched: " + JSON.stringify(t.ollama));
  sandbox.__fetchCalls.length = 0;
  t = await h["cdb-cm:provider-test"](okSenderEv, "local");
  ok(t.ok === true && !("ollama" in t) && sandbox.__fetchCalls.some((c) => /\/api\/ps$/.test(c.url)),
     "a keyed local provider is probed, but a model Ollama does not list adds nothing: " + JSON.stringify(t));
  ok(!sandbox.__fetchCalls.some((c) => /\/api\/ps$/.test(c.url) && c.init.headers["x-api-key"]), "and its key never goes to /api/ps");
  sandbox.__fetchCalls.length = 0;
  t = await h["cdb-cm:provider-test"](okSenderEv, "ds");
  ok(t.ok === true && !("ollama" in t) && sandbox.__fetchCalls.length === 1 && !sandbox.__fetchCalls.some((c) => /\/api\//.test(c.url)),
     "a keyed remote provider: NO request to /api/ps, nothing added: " + sandbox.__fetchCalls.map((c) => c.url).join(" "));
  // A failed test is never followed by a probe.
  sandbox.__fetchImpl = (url) => Promise.resolve(new Response(JSON.stringify(/\/api\/ps$/.test(url) ? PS : { error: { message: "nope" } }), { status: /\/api\/ps$/.test(url) ? 200 : 400 }));
  sandbox.__fetchCalls.length = 0;
  t = await h["cdb-cm:provider-test"](okSenderEv, "ollama");
  ok(t.ok === false && !("ollama" in t) && sandbox.__fetchCalls.length === 1, "a failed test: no probe, no ollama field");
  // Not Ollama at the address: the result is exactly as before.
  sandbox.__fetchImpl = (url) => Promise.resolve(new Response(/\/api\/ps$/.test(url) ? "404 page not found" : JSON.stringify({ id: "msg" }), { status: /\/api\/ps$/.test(url) ? 404 : 200 }));
  t = await h["cdb-cm:provider-test"](okSenderEv, "ollama");
  ok(JSON.stringify(t) === '{"ok":true,"status":200,"model":"llama3.1-48k"}', "not Ollama: the result is unchanged: " + JSON.stringify(t));
  rmSync(dir, { recursive: true, force: true });
}
{
  // Without the probe module (a build where the core patch did not run): the
  // test result is unchanged and nothing else is asked.
  const dir = mkdtempSync(join(TMP, "cdb-cm-ollama-"));
  writeFileSync(join(dir, "claude-desktop-extra.json"), JSON.stringify({ customModels: { providers: [
    { id: "ollama", baseUrl: "http://localhost:11434", noKey: true, models: [{ id: "llama3.1-48k" }] }] } }));
  const { h, sandbox } = load(dir);
  sandbox.__fetchCalls.length = 0;
  const t = await h["cdb-cm:provider-test"](okSenderEv, "ollama");
  ok(t.ok === true && !("ollama" in t) && sandbox.__fetchCalls.length === 1, "no probe installed: one request, no ollama field");
  rmSync(dir, { recursive: true, force: true });
}

// --- route decision: routed or direct (Remote Control), issue #379 -----------
// Claude Code refuses Remote Control in a routed process. Sub-patch G hands
// the session's start request to spawnStart(), B hands cliEnv() the session
// id, cliEnv() puts the Remote Control verdict (rules 2-5) into the marker's
// value, and E applies it with the starting model (rule 1 first).
{
  const ROUTE_CFG = PROVIDERS.replace('"providers"', '"smallFastModel": "deepseek-flash",\n    "subagentModel": "deepseek-flash",\n    "providers"');
  const mk = (opts) => {
    const dir = mkdtempSync(join(TMP, "cdb-cm-route-"));
    writeFileSync(join(dir, "claude-desktop-extra.jsonc"), ROUTE_CFG);
    if (!opts || opts.on !== false) switchOn(dir);
    return dir;
  };
  const setJson = (dir, patch) => {
    const p = join(dir, "claude-desktop-extra.json");
    const cur = existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : {};
    cur.customModels = Object.assign({}, cur.customModels, patch);
    writeFileSync(p, JSON.stringify(cur, null, 2) + "\n");
  };
  const appDefault = (dir, v) => writeFileSync(join(dir, "claude_desktop_config.json"),
    JSON.stringify(v === undefined ? { preferences: {} } : { preferences: { ccRemoteControlDefaultEnabled: v } }));
  let n = 0;
  // Missing on a module without the route decision: a FAIL, never a crash.
  const call = (api, fn, ...a) => (typeof api[fn] === "function" ? api[fn](...a) : undefined);
  const ipc = (h, ch) => h[ch] || (async () => ({ ok: false, error: ch + " is not registered" }));
  // One spawn of session `id`: G (spawnStart), B (cliEnv with the id), E (spawnEnv).
  async function spawnAs(api, req, opts, base) {
    const id = "local_route_" + (++n);
    base = Object.assign({ PATH: "/usr/bin", ANTHROPIC_BASE_URL: "https://api.anthropic.com", NO_PROXY: "corp" }, base);
    if (req) call(api, "spawnStart", Object.assign({ sessionId: id }, req));
    const b = await api.cliEnv(base, id, true);
    const env = api.spawnEnv(Object.assign({}, base, b), opts || { model: "claude-opus-5" });
    return { id, mark: b.CDB_CUSTOM_MODELS_SESSION, env };
  }
  // "Direct": none of the forwarder's three variables, no NO_PROXY addition,
  // no model slot, no context size, no sub-agent type, no system-prompt line,
  // no marker - exactly an unrouted session.
  const noForwarder = (env) => !("ANTHROPIC_UNIX_SOCKET" in env) && !("_CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL" in env) &&
    (env.ANTHROPIC_BASE_URL === undefined || env.ANTHROPIC_BASE_URL === "https://api.anthropic.com");
  const directState = (api, env) => noForwarder(env) && !SLOT_VARS.some((k) => k in env) &&
    env.NO_PROXY === "corp" && !("no_proxy" in env) && !hasOurs(env) &&
    api.agents(undefined, { options: { env } }) === undefined && api.appendSystemPrompt("theirs", { options: { env } }) === "theirs";
  const routedState = (api, env, sandbox) => routedTo(env, sandbox) && !hasOurs(env) && /^claude-deepseek-flash/.test(env.CLAUDE_CODE_SUBAGENT_MODEL || "") &&
    !!api.agents(undefined, { options: { env } })["deepseek-flash"];
  const lineFor = (diag, rule, text) => diag.includes("[custom-models] spawn: not routed - Remote Control is wanted for this session (rule " + rule + ": " + text + ")");

  // Rows 3 and 4 (and 6) with the switch "Prefer Remote Control in new sessions" off.
  {
    const dir = mk();
    appDefault(dir, true);
    const { api, sandbox, diag } = load(dir);
    let r = await spawnAs(api, { options: {} });
    ok(r.mark === "1" && routedState(api, r.env, sandbox), "rule 6: no Remote Control wish - routed as before, marker value 1");
    r = await spawnAs(api, { options: {}, remoteControlSpawn: { ccrSessionId: "cse_1" } });
    ok(r.mark === "rc3" && directState(api, r.env), "rule 3: a session started for Remote Control (phone, claude.ai) is direct, marker value rc3");
    ok(lineFor(diag, 3, "started for Remote Control"), "rule 3: one spawn line names the rule");
    r = await spawnAs(api, { options: {}, existingSession: { remoteControlSpawn: { ccrSessionId: "cse_2" } } });
    ok(r.mark === "rc3" && directState(api, r.env), "rule 3: also from the session's record");
    r = await spawnAs(api, { options: { remoteControlDescendant: true } });
    ok(r.mark === "rc3" && directState(api, r.env), "rule 3: also for a descendant of a Remote Control session");
    r = await spawnAs(api, { options: { remoteControlAtStart: true } });
    ok(r.mark === "rc4" && directState(api, r.env) && lineFor(diag, 4, "asked for in this session"), "rule 4: Remote Control chosen at the start - direct, the line names rule 4");
    for (const f of ["remoteControlUserEnabled", "remoteControlStartChoice", "remoteControlUserRequested", "remoteControlEnabled"]) {
      r = await spawnAs(api, { options: {}, existingSession: { [f]: true } });
      ok(r.mark === "rc4" && directState(api, r.env), "rule 4: the record's " + f + " - direct");
    }
    r = await spawnAs(api, { options: {}, heldFirstStart: { remoteControlStartChoice: true } });
    ok(r.mark === "rc4" && directState(api, r.env), "rule 4: a held first start's record counts too");
    r = await spawnAs(api, { options: {}, existingSession: { remoteControlUserEnabled: false, remoteControlEnabled: true } });
    ok(r.mark === "1" && routedState(api, r.env, sandbox), "turned off by the user in this session: routed");
    r = await spawnAs(api, { options: {}, existingSession: { remoteControlUserEnabled: true, remoteControlOffsOnTheirWay: 1 } });
    ok(r.mark === "1" && routedState(api, r.env, sandbox), "a turn-off on its way: routed");
    r = await spawnAs(api, { options: {} });
    ok(r.mark === "1" && routedState(api, r.env, sandbox), "rule 5 needs the switch: off, so the app's own default alone routes the session");
    rmSync(dir, { recursive: true, force: true });
  }

  // Rule 5: both values of the switch, and the app's own preference.
  {
    const dir = mk();
    setJson(dir, { preferRemoteControl: true });
    const { api, sandbox, diag } = load(dir);
    appDefault(dir, true);
    let r = await spawnAs(api, { options: {} });
    ok(r.mark === "rc5" && directState(api, r.env) && lineFor(diag, 5, "Prefer Remote Control in new sessions, with the app's Remote Control default on"),
       "rule 5: switch on and the app's default on - a new session on a Claude model is direct");
    r = await spawnAs(api, { options: {}, existingSession: { remoteControlUserEnabled: false } });
    ok(r.mark === "1" && routedState(api, r.env, sandbox), "rule 5: not when the user turned it off in this session");
    r = await spawnAs(api, { options: { remoteControlAtStart: false } });
    ok(r.mark === "1" && routedState(api, r.env, sandbox), "rule 5: not when it was chosen off at the start");
    r = await spawnAs(api, { options: { remoteControlAtStart: false, remoteControlAsk: "ask-1" } });
    ok(r.mark === "rc5" && directState(api, r.env), "rule 5: an answer still pending at the start is not a choice: the default applies");
    r = await spawnAs(api, { options: { scheduledTaskId: "t1" } });
    ok(r.mark === "1" && routedState(api, r.env, sandbox), "rule 5: not for a scheduled task (upstream does not connect those by default)");
    appDefault(dir, false);
    r = await spawnAs(api, { options: {} });
    ok(r.mark === "1" && routedState(api, r.env, sandbox), "rule 5: the app's default off - routed");
    appDefault(dir, undefined);
    r = await spawnAs(api, { options: {} });
    ok(r.mark === "1" && routedState(api, r.env, sandbox), "rule 5: the app's default never set - routed");
    writeFileSync(join(dir, "claude_desktop_config.json"), "{ not json");
    r = await spawnAs(api, { options: {} });
    ok(r.mark === "1" && routedState(api, r.env, sandbox), "rule 5: the app's settings unreadable - routed (rule 6)");
    rmSync(join(dir, "claude_desktop_config.json"));
    r = await spawnAs(api, { options: {} });
    ok(r.mark === "1" && routedState(api, r.env, sandbox), "rule 5: no app settings file - routed");
    rmSync(dir, { recursive: true, force: true });
  }

  // Rule 1 beats every Remote Control wish; rule 2 (switchover pending).
  {
    const dir = mk();
    setJson(dir, { preferRemoteControl: true });
    appDefault(dir, true);
    const { api, sandbox, diag } = load(dir);
    const wishes = [{ remoteControlSpawn: { ccrSessionId: "c" }, options: {} }, { options: { remoteControlAtStart: true } },
      { options: {}, existingSession: { remoteControlUserEnabled: true } }, { options: {} }];
    for (const w of wishes) {
      const r = await spawnAs(api, w, { model: "claude-deepseek-flash" });
      ok(/^rc[345]$/.test(r.mark) && routedState(api, r.env, sandbox), "rule 1: a custom starting model is routed whatever the wish (" + r.mark + ")");
    }
    ok(diag.some((l) => l === "[custom-models] spawn: routed through the local forwarder - the session starts on claude-deepseek-flash, a custom model (rule 1); Remote Control is not available in it"),
       "rule 1: the spawn line names the rule");
    let r = await spawnAs(api, { options: {} }, { model: "claude-opus-5", fallbackModel: "claude-deepseek-pro" });
    ok(routedState(api, r.env, sandbox), "rule 1: a custom fallback model counts");
    r = await spawnAs(api, { options: {} }, { model: "claude-opus-5" }, { ANTHROPIC_MODEL: "claude-deepseek-flash" });
    ok(routedState(api, r.env, sandbox), "rule 1: a model variable naming a custom model counts");
    // Rule 2: set by the switchover, read by the next spawn of that session.
    const id = "local_switch";
    ok(call(api, "switchoverPending", id) === false, "rule 2: nothing pending by default");
    call(api, "setSwitchoverPending", id, true);
    ok(call(api, "switchoverPending", id) === true, "rule 2: the flag reads back");
    appDefault(dir, false);
    let b = await api.cliEnv({ PATH: "/usr/bin" }, id, true);
    let env = api.spawnEnv(Object.assign({ PATH: "/usr/bin", NO_PROXY: "corp" }, b), { model: "claude-opus-5" });
    ok(b.CDB_CUSTOM_MODELS_SESSION === "rc2" && directState(api, env) && lineFor(diag, 2, "switching this session to Remote Control"),
       "rule 2: a pending switchover makes the restarted process direct, even without a start request");
    ok(call(api, "switchoverPending", id) === false && (await api.cliEnv({ PATH: "/usr/bin" }, id, true)).CDB_CUSTOM_MODELS_SESSION === "1",
       "rule 2 is read by one spawn only: the next spawn of that session is routed again");
    call(api, "setSwitchoverPending", id, true);
    b = await api.cliEnv({ PATH: "/usr/bin" }, id, true);
    env = api.spawnEnv(Object.assign({ PATH: "/usr/bin" }, b), { model: "claude-deepseek-flash" });
    ok(routedTo(env, sandbox), "rule 2 loses to rule 1: the session on a custom model stays routed");
    call(api, "setSwitchoverPending", id, false);
    b = await api.cliEnv({ PATH: "/usr/bin" }, id, true);
    ok(b.CDB_CUSTOM_MODELS_SESSION === "1" && call(api, "switchoverPending", id) === false, "rule 2: cleared, the session is routed again");
    // The start request is read once, by the spawn it belongs to.
    appDefault(dir, true);
    call(api, "spawnStart", { sessionId: "local_once", options: { remoteControlAtStart: true } });
    ok((await api.cliEnv({}, "local_once", true)).CDB_CUSTOM_MODELS_SESSION === "rc4" && (await api.cliEnv({}, "local_once", true)).CDB_CUSTOM_MODELS_SESSION === "1",
       "a start request is taken by the first env build of its session (a fork or side chat of it is not handed it again)");
    ok((await api.cliEnv({})).CDB_CUSTOM_MODELS_SESSION === "1" && (await api.cliEnv({}, "local_unknown", true)).CDB_CUSTOM_MODELS_SESSION === "1",
       "no session id, or no start request for it: rule 6 (routed)");
    for (let i = 0; i < 40; i++) call(api, "spawnStart", { sessionId: "local_cap_" + i, options: { remoteControlAtStart: true } });
    ok((await api.cliEnv({}, "local_cap_0", true)).CDB_CUSTOM_MODELS_SESSION === "1" && (await api.cliEnv({}, "local_cap_39", true)).CDB_CUSTOM_MODELS_SESSION === "rc4",
       "start requests that never reach B are bounded: the oldest are dropped");
    // A side chat or fork builds its env with the parent's id and !1: it
    // neither reads the parent's start request nor rule 2.
    call(api, "spawnStart", { sessionId: "local_parent", options: { remoteControlAtStart: true } });
    call(api, "setSwitchoverPending", "local_parent", true);
    ok((await api.cliEnv({}, "local_parent", false)).CDB_CUSTOM_MODELS_SESSION === "1" &&
       call(api, "switchoverPending", "local_parent") === true &&
       (await api.cliEnv({}, "local_parent", true)).CDB_CUSTOM_MODELS_SESSION === "rc2",
       "a side chat (own-spawn flag false) falls to rule 6 and leaves the parent's start request and rule 2 to the parent's own spawn");
    call(api, "spawnStart", { sessionId: "local_parent2", options: { remoteControlAtStart: true } });
    ok((await api.cliEnv({}, "local_parent2", false)).CDB_CUSTOM_MODELS_SESSION === "1" &&
       (await api.cliEnv({}, "local_parent2", true)).CDB_CUSTOM_MODELS_SESSION === "rc4", "and the parent's own spawn still reads its start request");
    // A prewarmed spare stays routed (rule 6), whatever the switch says.
    call(api, "spawnStart", { sessionId: "local_spare1", hiddenPrewarm: true, options: {} });
    call(api, "spawnStart", { sessionId: "local_spare2", spare: { mode: "prewarm" }, options: {} });
    ok((await api.cliEnv({}, "local_spare1", true)).CDB_CUSTOM_MODELS_SESSION === "1" && (await api.cliEnv({}, "local_spare2", true)).CDB_CUSTOM_MODELS_SESSION === "1",
       "rule 5 does not reach a prewarmed spare (hiddenPrewarm, spare.mode prewarm): rule 6");
    // A resumed scheduled-task session never goes direct by rule 5.
    call(api, "spawnStart", { sessionId: "local_sched", options: {}, existingSession: { scheduledTaskId: "t9" } });
    ok((await api.cliEnv({}, "local_sched", true)).CDB_CUSTOM_MODELS_SESSION === "1", "rule 5: not for a session whose record is a scheduled task's");
    // A detached spawn record is not bound to a remote client (upstream's t.Er).
    r = await spawnAs(api, { options: {}, existingSession: { remoteControlSpawn: { ccrSessionId: "cse_old", detachedAt: 1 } } });
    ok(r.mark !== "rc3", "rule 3: a detached remote-control spawn record does not count: " + r.mark);
    // An unreadable request or record: rule 6, with a line.
    const bad = { sessionId: "local_bad", options: {} };
    Object.defineProperty(bad, "existingSession", { enumerable: true, get() { throw new Error("record gone"); } });
    call(api, "spawnStart", bad);
    const badB = await api.cliEnv({ PATH: "/usr/bin" }, "local_bad", true);
    const badEnv = api.spawnEnv(Object.assign({ PATH: "/usr/bin" }, badB), { model: "claude-opus-5" });
    ok(badB.CDB_CUSTOM_MODELS_SESSION === "1" && routedState(api, badEnv, sandbox) && diag.includes("[custom-models] route: record gone - the session is routed"),
       "an unreadable record: routed (rule 6), one line says why");
    let threw = false;
    try { call(api, "spawnStart", null); call(api, "spawnStart", { options: {} }); call(api, "spawnStart", { sessionId: 5 }); } catch (e) { threw = true; }
    ok(!threw && typeof api.spawnStart === "function", "a malformed start request is ignored without a throw");
    // Another gateway in play (rule 0): untouched, even with a wish.
    r = await spawnAs(api, { options: { remoteControlAtStart: true } }, { model: "claude-opus-5" }, { ANTHROPIC_BASE_URL: "https://gw.corp.example" });
    ok(r.mark === undefined && r.env.ANTHROPIC_BASE_URL === "https://gw.corp.example" && !hasOurs(r.env), "rule 0: another gateway - nothing of ours, wish or not");
    // A custom model picked later in a direct session: refused, naming Remote Control.
    r = await spawnAs(api, { options: { remoteControlAtStart: true } });
    let msg = "";
    try { api.modelGuard("claude-deepseek-flash", { options: { env: r.env } }); } catch (e) { msg = e.message; }
    ok(/cannot run in this session: this session runs without custom models so that Remote Control can connect/.test(msg) && /Start a new session/.test(msg),
       "modelGuard: a custom model in a session left direct for Remote Control is refused, naming Remote Control and the way out: " + msg);
    ok(diag.some((l) => /model switch refused: claude-deepseek-flash - this session runs without custom models so that Remote Control/.test(l)), "and logged");
    rmSync(dir, { recursive: true, force: true });
  }

  // Custom models off: nothing of ours, wish or not.
  {
    const dir = mk({ on: false });
    setJson(dir, { preferRemoteControl: true });
    appDefault(dir, true);
    const { api, diag } = load(dir);
    const r = await spawnAs(api, { options: { remoteControlAtStart: true }, remoteControlSpawn: { ccrSessionId: "c" } });
    ok(r.mark === undefined && r.env.NO_PROXY === "corp" && noForwarder(r.env) && !SLOT_VARS.some((k) => k in r.env) && !hasOurs(r.env),
       "Custom models off: no marker, no variable, whatever the session wants");
    ok(!diag.some((l) => /session start:|Remote Control is wanted/.test(l)), "and no line of the route decision");
    rmSync(dir, { recursive: true, force: true });
  }

  // win32 downstream (TCP forwarder): the direct state has no NO_PROXY addition either.
  {
    const dir = mk();
    const { api, sandbox } = load(dir, {}, { platform: "win32" });
    let r = await spawnAs(api, { options: {} });
    ok(routedTo(r.env, sandbox) && /127\.0\.0\.1/.test(r.env.NO_PROXY), "win32: a routed session gets the loopback NO_PROXY addition");
    r = await spawnAs(api, { options: { remoteControlAtStart: true } });
    ok(r.mark === "rc4" && directState(api, r.env), "win32: a session that wants Remote Control is direct, without that addition");
    rmSync(dir, { recursive: true, force: true });
  }

  // The switch through the panel: cdb-cm:prefer-rc-set, like announce-set.
  {
    const dir = mk();
    const { h } = load(dir);
    let d = await h["cdb-cm:config-read"](okSenderEv);
    ok(d.preferRemoteControl === false && d.preferRemoteControlLocked === false, "detail(): the switch is off and unlocked by default");
    let r = await ipc(h, "cdb-cm:prefer-rc-set")(sender("https://evil.example/"), true);
    ok(r.ok === false && /unrecognized sender/.test(r.error), "prefer-rc-set refuses a foreign sender");
    r = await ipc(h, "cdb-cm:prefer-rc-set")(okSenderEv, "yes");
    ok(r.ok === false && /must be a boolean/.test(r.error), "prefer-rc-set wants a boolean");
    r = await ipc(h, "cdb-cm:prefer-rc-set")(okSenderEv, true);
    ok(r.ok === true && r.preferRemoteControl === true && JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8")).customModels.preferRemoteControl === true,
       "on: written to the .json, reported by detail()");
    r = await ipc(h, "cdb-cm:prefer-rc-set")(okSenderEv, false);
    ok(r.ok === true && r.preferRemoteControl === false && !("preferRemoteControl" in JSON.parse(readFileSync(join(dir, "claude-desktop-extra.json"), "utf8")).customModels),
       "off is the default, so the key is dropped");
    writeFileSync(join(dir, "claude-desktop-extra.jsonc"), ROUTE_CFG.replace('"providers"', '"preferRemoteControl": true,\n    "providers"'));
    d = await h["cdb-cm:config-read"](okSenderEv);
    ok(d.preferRemoteControl === true && d.preferRemoteControlLocked === true, "set in the .jsonc: on and locked");
    r = await ipc(h, "cdb-cm:prefer-rc-set")(okSenderEv, false);
    ok(r.ok === false && /claude-desktop-extra\.jsonc/.test(r.error), "and the panel cannot change it");
    rmSync(dir, { recursive: true, force: true });
  }
}

// --- rc-switchover: the module's side (the upstream-driven rows are in
// test-custom-models-patch.mjs, on the patched chunk) ------------------------
{
  const call = (api, fn, ...a) => (typeof api[fn] === "function" ? api[fn](...a) : "missing");
  const life = (notes) => ({ deps: { emitSyntheticAssistantMessage: (_s, t) => notes.push(t) } });
  {
    const dir = mkdtempSync(join(TMP, "cdb-cm-rc-"));
    writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS);
    const { api, diag } = load(dir);
    const notes = [];
    const s = { sessionId: "local_rc_off", model: "claude-opus-5", query: { transport: { options: { env: {} } } } };
    ok(call(api, "rcGate", life(notes), s, {}, true) === undefined && notes.length === 0 && !diag.some((l) => /\brc:/.test(l)),
       "rcGate: Custom models off - nothing of ours, no line");
    ok(call(api, "turnEnded", s, {}) === undefined && !diag.some((l) => /\brc:/.test(l)), "turnEnded: nothing waits - silent");
    rmSync(dir, { recursive: true, force: true });
  }
  {
    const dir = mkdtempSync(join(TMP, "cdb-cm-rc-"));
    writeFileSync(join(dir, "claude-desktop-extra.jsonc"), PROVIDERS);
    switchOn(dir);
    const { api, diag } = load(dir);
    const notes = [];
    const unread = { sessionId: "local_rc_unread", model: "claude-opus-5", query: { close() {} } };
    ok(call(api, "rcGate", life(notes), unread, {}, true) === undefined && notes.length === 0 &&
       diag.filter((l) => /does not expose its spawn env/.test(l)).length === 1, "rcGate: a process whose spawn env cannot be read - left to upstream, one line");
    ok(call(api, "rcGate", life(notes), { sessionId: "x", query: null }, {}, true) === undefined, "rcGate: no process - left to upstream");
    ok(call(api, "rcGate", life(notes), unread, { auto: true }, false) === undefined && diag.some((l) => /rc: Remote Control off for local_rc_unread \(default pass\)/.test(l)),
       "rcGate: turning off is upstream's alone, with one line naming the pass");
    // Anything unexpected in the gate is "nothing of ours", never a rejected upstream transition.
    const throwingOpts = {};
    Object.defineProperty(throwingOpts, "adopt", { get() { throw new Error("options exploded"); } });
    let gateResult = "threw";
    try { gateResult = call(api, "rcGate", life(notes), unread, throwingOpts, true); } catch (e) { gateResult = "threw"; }
    ok(gateResult === undefined && diag.some((l) => /rc: rcGate: options exploded - left to upstream/.test(l)), "rcGate: a throw inside is left to upstream with one line");
    // The start request is recorded silently (a line only with debug).
    call(api, "spawnStart", { sessionId: "local_rc_quiet", options: {} });
    ok(!diag.some((l) => /session start:/.test(l)), "spawnStart: no per-spawn line without debug");
    call(api, "sessionHost", { sessions: new Map() }, function () {});
    ok(diag.some((l) => /does not have the shape the switch to Remote Control uses - re-audit sub-patch H/.test(l)),
       "sessionHost: a manager without the methods the switch uses is refused with a line");
    rmSync(dir, { recursive: true, force: true });
  }
}

// --- the settings file keeps its mode and stays a symlink (lib/settings-writer.mjs)
await checkSettingsWriter({ label: "settings file", ok, fresh: () => {
  const dir = mkdtempSync(join(TMP, "cdb-cm-sw-"));
  return { dir, write: () => load(dir).h["cdb-cm:pref-set"](okSenderEv, false) };
} });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
