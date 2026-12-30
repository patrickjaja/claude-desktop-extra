#!/usr/bin/env node
/*
 * test-extra-settings-bridge.mjs - js/extra_settings_bridge.js is the only
 * channel between the remote page and the Extra settings handlers, and it
 * re-shapes every argument. A field the panel sends that the bridge drops is
 * a silent no-op in the app (the model form's context never reached main
 * before this test existed). Loads the bridge with a recording ipcRenderer.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { checkStripper, stripperIn } from "../lib/settings-writer.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log("  ok   " + n); } else { fail++; console.log("  FAIL " + n); } };

const calls = [];
// What a channel answers, when a test needs more than {ok: true}.
const replies = {};
let exposed = null;
const sandbox = {
  require: (m) => {
    if (m !== "electron") throw new Error("unexpected require " + m);
    return {
      contextBridge: { exposeInMainWorld: (name, api) => { exposed = { name, api }; } },
      ipcRenderer: { invoke: (...args) => { calls.push(args); return Promise.resolve(replies[args[0]] || { ok: true }); } }
    };
  },
  console
};
vm.runInNewContext(readFileSync(join(ROOT, "js/extra_settings_bridge.js"), "utf8"), vm.createContext(sandbox));
ok(exposed && exposed.name === "cdbExtra", "the bridge exposes cdbExtra");
const api = exposed.api;

calls.length = 0;
api.sessionStartAlwaysAllowRead(); api.sessionStartAlwaysAllowSet("yes"); api.sessionStartAlwaysAllowSet(true); api.sessionStartAlwaysAllowForget();
ok(JSON.stringify(calls) === '[["cdb-session-start:read"],["cdb-session-start:set",false],["cdb-session-start:set",true],["cdb-session-start:revoke"]]',
   "session-start dialog switch: read, boolean-coerced set and forget through fixed channels only");
ok(Object.keys(api).filter(function (k) { return /^sessionStart/.test(k); }).sort().join(",") ===
   "sessionStartAlwaysAllowForget,sessionStartAlwaysAllowRead,sessionStartAlwaysAllowSet",
   "no bridge call can add a remembered session-start approval");

calls.length = 0;
api.autoFixAuthorRead(); api.autoFixAuthorSet(["github.com/my-app[bot]"]); api.autoFixAuthorSet(true);
ok(calls.map(c => c[0]).join(" ") === "cdb-autofix-author:read cdb-autofix-author:set cdb-autofix-author:set", "trusted-author editor uses fixed channels");
ok(calls[1][1][0] === "github.com/my-app[bot]" && calls[2][1] === null, "bridge forwards a list, never translates the legacy boolean into trust");

calls.length = 0;
api.codeInstructionsRead(); api.codeInstructionsSet("Answer in Portuguese."); api.codeInstructionsSet(["x"]);
api.codeInstructionsSet("y".repeat(600000));
ok(calls.map(c => c[0]).join(" ") === "cdb-code-instructions:read cdb-code-instructions:set cdb-code-instructions:set cdb-code-instructions:set",
   "Code session instructions editor uses fixed channels");
ok(calls[1][1] === "Answer in Portuguese." && calls[2][1] === null && calls[3][1].length === 500001,
   "bridge forwards text only, capped one past the hard ceiling so the main side refuses it");

// --- the chat features (issue #351) ---------------------------------------------
{
  calls.length = 0;
  api.autoReadRead(); api.autoReadSet(true); api.autoReadSet("yes"); api.chatExportRead(); api.chatExportSet(true); api.chatExportSet(1);
  api.prefsPresetsRead(); api.prefsPresetsSet(true); api.prefsPresetsSet({}); api.prefsPresetsDelete("A", "a"); api.prefsPresetsDelete(["A"]);
  ok(JSON.stringify(calls) === JSON.stringify([["cdb-auto-read:read"], ["cdb-auto-read:set", true], ["cdb-auto-read:set", false], ["cdb-chat-export:read"], ["cdb-chat-export:set", true], ["cdb-chat-export:set", false],
    ["cdb-prefs-presets:read"], ["cdb-prefs-presets:set", true], ["cdb-prefs-presets:set", false], ["cdb-prefs-presets:delete", "A", "a"], ["cdb-prefs-presets:delete", "", null]]),
    "chat switches and preset deletion: fixed channels, only booleans and names");
  calls.length = 0;
  api.prefsPresetsSave({ was: "A", wasText: "a", name: "B", text: "c\n\u00fc", enabled: true, __x: 1 });
  api.prefsPresetsSave({ name: 1, text: ["x"] }); api.prefsPresetsSave(null);
  api.prefsPresetsSave({ was: "", name: "n".repeat(9000), text: "t".repeat(90000) });
  ok(JSON.stringify(calls[0]) === JSON.stringify(["cdb-prefs-presets:save", { was: "A", wasText: "a", name: "B", text: "c\n\u00fc" }]), "a preset: old name, the text shown for it, name and text arrive, nothing else");
  ok([calls[1], calls[2]].every((c) => JSON.stringify(c[1]) === '{"was":null,"wasText":null,"name":null,"text":null}'), "no text: null, for main to refuse");
  ok(calls[3][1].name.length === 400 && calls[3][1].text.length === 65537, "longer than any limit: cut one past it, so main refuses it");
}

// --- custom models: every field the panel sends must reach the channel ---------
{
  calls.length = 0;
  api.customModelsModelSet("deepseek", { id: "deepseek-flash", name: "DeepSeek Flash", description: "d", badge: "b",
    thinking: false, vision: false, webSearch: false, context: "both", effortDefault: "low" });
  const [ch, pid, m] = calls[0];
  ok(ch === "cdb-cm:model-set" && pid === "deepseek", "model-set goes to its fixed channel with the provider id");
  ok(m.id === "deepseek-flash" && m.name === "DeepSeek Flash" && m.description === "d" && m.badge === "b" &&
     m.thinking === false && m.vision === false && m.webSearch === false && m.context === "both" && m.effortDefault === "low",
     "every model field is forwarded, context included: " + JSON.stringify(m));
  calls.length = 0;
  api.customModelsModelSet("ds", { id: "x" });
  ok(calls[0][2].context === "" && calls[0][2].thinking === true && calls[0][2].vision === true && calls[0][2].webSearch === true,
     "absent fields become their neutral values (empty context = the provider's)");
  calls.length = 0;
  api.customModelsModelSet("ds", "not an object");
  ok(JSON.stringify(calls[0][2]) === "{}", "a non-object model is sent as {} for main to refuse");
}
{
  calls.length = 0;
  api.customModelsProviderSet({ id: "openrouter", baseUrl: "https://openrouter.ai/api", apiKey: "sk-x", preset: "openrouter",
    modelsUrl: "https://openrouter.ai/api/v1/models", effort: ["low", "max"], secret: "ignored" });
  const p = calls[0][1]; // provider-set takes the provider object as its only argument
  ok(calls[0][0] === "cdb-cm:provider-set" && p.id === "openrouter" && p.apiKey === "sk-x" && p.preset === "openrouter" &&
     p.modelsUrl === "https://openrouter.ai/api/v1/models" && p.effort.join(",") === "low,max" && !("secret" in p),
     "provider-set forwards its fields and nothing else");
  calls.length = 0;
  api.customModelsProviderSet({ id: "ollama", baseUrl: "http://localhost:11434", noKey: true });
  api.customModelsProviderSet({ id: "ollama", baseUrl: "http://localhost:11434", noKey: "true" });
  api.customModelsProviderSet({ id: "ollama", baseUrl: "http://localhost:11434" });
  ok(calls[0][1].noKey === true && calls[1][1].noKey === false && calls[2][1].noKey === false,
     "provider-set forwards \"This endpoint needs no API key\" as noKey, only the boolean true counts: " + calls.map((c) => c[1].noKey).join(","));
  ok(p.userAgent === undefined && p.sessionHeader === undefined && p.stripBillingHeader === undefined,
     "provider-set leaves out userAgent, sessionHeader and stripBillingHeader when the page does not send them");
}
{
  calls.length = 0;
  api.customModelsProviderSet({ id: "openrouter", baseUrl: "https://openrouter.ai/api", apiKey: "", userAgent: "MyAgent/1.0",
    sessionHeader: "x-opencode-session", stripBillingHeader: true });
  const p = calls[0][1];
  ok(p.userAgent === "MyAgent/1.0" && p.sessionHeader === "x-opencode-session" && p.stripBillingHeader === true,
     "provider-set forwards userAgent, sessionHeader and stripBillingHeader");
  calls.length = 0;
  api.customModelsProviderSet({ id: "openrouter", baseUrl: "https://openrouter.ai/api", apiKey: "", userAgent: "", sessionHeader: "", stripBillingHeader: "yes" });
  ok(calls[0][1].userAgent === "" && calls[0][1].sessionHeader === "" && calls[0][1].stripBillingHeader === undefined,
     "an empty userAgent or sessionHeader goes (it clears); a non-boolean switch does not");
  calls.length = 0;
  api.customModelsProviderSet({ id: "openrouter", baseUrl: "https://openrouter.ai/api", apiKey: "", sessionHeader: 123, userAgent: 456, stripBillingHeader: false });
  ok(calls[0][1].sessionHeader === undefined && calls[0][1].userAgent === undefined && calls[0][1].stripBillingHeader === false,
     "non-string sessionHeader/userAgent are omitted while boolean false is forwarded");
  calls.length = 0;
  api.customModelsProviderSet("not-an-object");
  ok(JSON.stringify(calls[0][1]) === "{}", "a non-object provider is sent as {} for main to refuse");
}
{
  calls.length = 0;
  api.customModelsWebSearchSet(null); api.customModelsSmallFastSet("deepseek-flash");
  api.customModelsProviderDelete("gw"); api.customModelsModelDelete("gw", "m");
  api.customModelsTest("gw"); api.customModelsModelsList("gw"); api.customModelsEffortProbe("gw", "m");
  ok(calls.map((c) => c[0]).join(" ") === "cdb-cm:websearch-set cdb-cm:smallfast-set cdb-cm:provider-delete cdb-cm:model-delete cdb-cm:provider-test cdb-cm:models-list cdb-cm:effort-probe",
     "the other custom-models methods hit their fixed channels");
  ok(calls[0][1] === "" && calls[1][1] === "deepseek-flash" && calls[3][1] === "gw" && calls[3][2] === "m", "arguments are stringified");
}
{
  calls.length = 0;
  api.customModelsSubagentSet(undefined); api.customModelsAnnounceSet("yes");
  api.customModelsModelSet("ds", { id: "m", agent: false, agentName: 12, agentDescription: null, agentPrompt: "p", extra: 1 });
  ok(calls.map((c) => c[0]).join(" ") === "cdb-cm:subagent-set cdb-cm:announce-set cdb-cm:model-set", "the sub-agent methods hit their fixed channels");
  ok(calls[0][1] === "" && calls[1][1] === false, "subagent-set stringifies, announce-set is true only for true");
  const m = calls[2][2];
  calls.length = 0;
  api.customModelsPreferRemoteControlSet(true); api.customModelsPreferRemoteControlSet("yes"); api.customModelsPreferRemoteControlSet(undefined);
  ok(calls.length === 3 && calls.every((c) => c[0] === "cdb-cm:prefer-rc-set") &&
     calls[0][1] === true && calls[1][1] === false && calls[2][1] === false,
     "prefer-rc-set hits cdb-cm:prefer-rc-set and forwards true only for true");
  ok(m.agent === false && m.agentName === "12" && m.agentDescription === "" && m.agentPrompt === "p" && !("extra" in m),
     "model-set forwards the sub-agent fields as strings and a boolean, nothing else");
}
{
  calls.length = 0;
  api.autoFixMergeReadyRead(); api.autoFixMergeReadySet("yes"); api.autoFixMergeReadySet(true);
  ok(JSON.stringify(calls) === '[["cdb-autofix-merge-ready:read"],["cdb-autofix-merge-ready:set",false],["cdb-autofix-merge-ready:set",true]]',
     "the Auto-fix ready-to-merge methods hit their fixed channels with a boolean only: " + JSON.stringify(calls));
}
{
  // Cowork (Linux): KVM access, the header icon's facts and the settings deep
  // link. Fixed channels, and every page argument is dropped.
  calls.length = 0;
  api.cuStatusKvmEnable("/bin/sh", "-c", "id"); api.cuStatusKvmDisable("x"); api.cuStatusIcon({ a: 1 }); api.extraOpenSettings("/settings/../admin");
  ok(JSON.stringify(calls) === '[["cdb-cu-status:kvm-enable"],["cdb-cu-status:kvm-disable"],["cdb-cu-status:icon"],["cdb-extra:open-settings"]]',
     "KVM access, icon and open-settings hit their fixed channels with no argument: " + JSON.stringify(calls));
}
{
  // "Set up" on Cowork (Linux): no part, no verb, no confirmation from the page.
  // Main finds out what is missing and asks; a call that carries anything stops here.
  calls.length = 0;
  api.cuStatusSetup();
  ok(JSON.stringify(calls) === '[["cdb-cu-status:setup"]]', "Set up hits its fixed channel with no argument: " + JSON.stringify(calls));
  calls.length = 0;
  const refused = await Promise.all([api.cuStatusSetup(["tpm"]), api.cuStatusSetup("tpm", "kvm"), api.cuStatusSetup({ confirmed: true }), api.cuStatusSetup(undefined)]);
  ok(calls.length === 0 && refused.every((r) => r.ok === false && r.code === "bad-call"), "and refuses a call that brings one: " + JSON.stringify(refused[0]));
}
{
  calls.length = 0;
  api.themesBackdrop(); api.themesBackdrops(); api.themesSetBackdrop("honu-lagoon"); api.themesSetBackdrop(null);
  ok(JSON.stringify(calls) === '[["cdb-themes:backdrop"],["cdb-themes:backdrops"],["cdb-themes:set-backdrop","honu-lagoon"],["cdb-themes:set-backdrop",""]]',
     "themesBackdrop/Backdrops/SetBackdrop hit their fixed channels with a stringified scene id: " + JSON.stringify(calls));
}
calls.length = 0;
api.transparentChatComposerRead(); api.transparentChatComposerSet("yes"); api.transparentChatComposerSet(true);
ok(JSON.stringify(calls) === '[["cdb-chat-composer:read"],["cdb-chat-composer:set",false],["cdb-chat-composer:set",true]]',
   "reply surroundings use fixed channels and boolean arguments");
calls.length = 0;
api.frostedReplyFieldRead(); api.frostedReplyFieldSet("yes"); api.frostedReplyFieldSet(true);
ok(JSON.stringify(calls) === '[["cdb-reply-field:read"],["cdb-reply-field:set",false],["cdb-reply-field:set",true]]', "frost placement uses fixed channels and booleans");
calls.length = 0;
api.githubAlertsRead(); api.githubAlertsSet("yes"); api.githubAlertsSet(true);
ok(JSON.stringify(calls) === '[["cdb-github-alerts:read"],["cdb-github-alerts:set",false],["cdb-github-alerts:set",true]]',
   "GitHub alert callouts use fixed channels and boolean arguments");
calls.length = 0;
api.sidebarSessionsRead(); api.sidebarSessionsSet("yes"); api.sidebarSessionsSet(true);
api.sidebarSessionsPinnedRead(); api.sidebarSessionsPinnedSet("yes"); api.sidebarSessionsPinnedSet(true);
ok(JSON.stringify(calls) === '[["cdb-sidebar-sessions:read"],["cdb-sidebar-sessions:set",false],["cdb-sidebar-sessions:set",true],["cdb-sidebar-sessions:pinned-read"],["cdb-sidebar-sessions:pinned-set",false],["cdb-sidebar-sessions:pinned-set",true]]',
   "Sessions sidebar row uses fixed channels and boolean arguments");
calls.length = 0;
api.systemInfoRead(); api.systemInfoSet("yes"); api.systemInfoSet(true);
api.systemInfoUnitRead(); api.systemInfoUnitSet("K"); api.systemInfoUnitSet("C");
api.systemInfoSample({ path: "/" }); api.systemInfoSample("x".repeat(5000));
ok(JSON.stringify(calls) === JSON.stringify([["cdb-system-info:read"], ["cdb-system-info:set", false], ["cdb-system-info:set", true],
  ["cdb-system-info:unit-read"], ["cdb-system-info:unit-set", "F"], ["cdb-system-info:unit-set", "C"],
  ["cdb-system-info:sample", ""], ["cdb-system-info:sample", "x".repeat(4097)]]),
   "System info uses fixed channels; unit is F or C; the folder is a string cut past the main side's limit");
calls.length = 0;
{
  const view = { position: "inline", mode: "selected", items: [{ id: "latest:opus" }] };
  api.modelFavoritesRead(); api.modelFavoritesSet("yes"); api.modelFavoritesSet(true); api.modelFavoritesViewSet(view);
  ok(JSON.stringify(calls) === JSON.stringify([["cdb-model-favorites:read"], ["cdb-model-favorites:set", false],
    ["cdb-model-favorites:set", true], ["cdb-model-favorites:view-set", view]]),
     "Model favorites use fixed channels and a boolean switch; the view goes to the main side, which checks it");
}
calls.length = 0;
api.githubAlertIconsRead(); api.githubAlertIconsSet("yes"); api.githubAlertIconsSet(true);
ok(JSON.stringify(calls) === '[["cdb-alert-icons:read"],["cdb-alert-icons:set",false],["cdb-alert-icons:set",true]]',
   "Alert icons use fixed channels and boolean arguments");
calls.length = 0;
api.customShortcutsRead(); api.customShortcutsSet("yes"); api.customShortcutsSet(true);
api.customShortcutsBind("voiceMode", "Ctrl+Shift+V"); api.customShortcutsBind(null, undefined);
api.customShortcutsScope("voiceMode", "global"); api.customShortcutsReset();
api.customShortcutsRecording("yes"); api.customShortcutsRecording(true);
api.customShortcutsHoldRead("x"); api.customShortcutsHoldBind("talk", "F8"); api.customShortcutsHoldBind(null, undefined); api.customShortcutsHoldApply({});
ok(JSON.stringify(calls) === JSON.stringify([
  ["cdb-shortcuts:pref-read"],
  ["cdb-shortcuts:pref-set", false],
  ["cdb-shortcuts:pref-set", true],
  ["cdb-shortcuts:bind", "voiceMode", "Ctrl+Shift+V"],
  ["cdb-shortcuts:bind", "", ""],
  ["cdb-shortcuts:scope", "voiceMode", "global"],
  ["cdb-shortcuts:reset"],
  ["cdb-shortcuts:recording", false],
  ["cdb-shortcuts:recording", true],
  ["cdb-shortcuts:hold-read"],
  ["cdb-shortcuts:hold-bind", "talk", "F8"],
  ["cdb-shortcuts:hold-bind", "", ""],
  ["cdb-shortcuts:hold-apply"]
]), "customShortcuts methods hit their fixed channels with sanitized boolean/string arguments: " + JSON.stringify(calls));
calls.length = 0;
api.jiraSidebarRead(); api.jiraSidebarSet("yes"); api.jiraSidebarSet(true);
ok(JSON.stringify(calls) === '[["cdb-jira:sidebar-read"],["cdb-jira:sidebar-set",false],["cdb-jira:sidebar-set",true]]',
   "jiraSidebar methods hit their fixed channels with boolean-coerced arguments: " + JSON.stringify(calls));
{
  // Issue #377: the Ollama context of a test and the Deployment page's Ollama
  // line. The test's answer reaches the page whole (its ollama field included);
  // the Deployment channel takes no argument, so the page can never name an
  // address for main to ask.
  replies["cdb-cm:provider-test"] = { ok: true, status: 200, model: "llama3.1-48k", ollama: { context: 49152, gpuPercent: 75, window: 128000 } };
  replies["cdb-deploy:ollama"] = { ok: true, ollama: { version: "0.40.22", models: [{ name: "qwen2.5:7b", context: 4096, gpuPercent: null }] } };
  calls.length = 0;
  const t = await api.customModelsTest("ollama");
  ok(JSON.stringify(t.ollama) === '{"context":49152,"gpuPercent":75,"window":128000}' && t.model === "llama3.1-48k",
     "customModelsTest passes the answer's ollama field through: " + JSON.stringify(t));
  const d = await api.deployOllama("http://attacker.example:11434", { url: "http://evil.example" });
  ok(JSON.stringify(calls[1]) === '["cdb-deploy:ollama"]', "deployOllama hits its fixed channel with NO argument, whatever the page passes: " + JSON.stringify(calls[1]));
  ok(d.ollama && d.ollama.version === "0.40.22" && d.ollama.models[0].context === 4096, "and its answer reaches the page whole");
  delete replies["cdb-cm:provider-test"]; delete replies["cdb-deploy:ollama"];
}
{
  // Page reset: a known page and the preview's token, nothing else, reach main.
  calls.length = 0;
  const T = "0123456789abcdef0123456789abcdef";
  for (const k of ["themes", "features", "cu", "models", "shortcuts", "flags", "all"]) api.resetPreview(k, { confirmed: true });
  ok(JSON.stringify(calls) === JSON.stringify(["themes", "features", "cu", "models", "shortcuts", "flags", "all"].map((k) => ["cdb-extra:reset-preview", k])),
     "resetPreview forwards a known page only: " + JSON.stringify(calls));
  calls.length = 0;
  api.resetApply("all", T, { confirmed: true }, true);
  ok(JSON.stringify(calls) === JSON.stringify([["cdb-extra:reset", "all", T]]), "resetApply forwards page and token, any further argument is dropped: " + JSON.stringify(calls));
  calls.length = 0;
  const bad = await Promise.all([api.resetPreview("deploy"), api.resetPreview("cowork"), api.resetPreview("__proto__"), api.resetPreview(["all"]), api.resetPreview(),
    api.resetApply("deploy", T), api.resetApply("all"), api.resetApply("all", T + "0"), api.resetApply("all", T.toUpperCase()), api.resetApply("all", [T]), api.resetApply("all", T + "\n")]);
  ok(calls.length === 0 && bad.every((r) => r.ok === false && !!r.error), "an unknown page or a malformed token is refused in the bridge: " + JSON.stringify(calls));
}
ok(typeof api.invoke !== "function" && typeof api.send !== "function", "no generic passthrough to arbitrary channels");

calls.length = 0;
if (api.cuWlrSet) { api.cuWlrRead("x"); api.cuWlrSet("yes"); api.cuWlrSet(true); }
ok(JSON.stringify(calls) === '[["cdb-cu-wlr:read"],["cdb-cu-wlr:set",false],["cdb-cu-wlr:set",true]]',
   "the wlroots switch uses fixed channels and boolean arguments: " + JSON.stringify(calls));

// --- the "This desktop" status row and the wlroots switch (#400) ---------------
// The real handlers of js/extra_settings_main.js, a faked preamble answer
// (__cdbCuWlroots, the verdict function from the real preamble) and a fake
// wlroots-bridge whose doctor the test sets.
{
  const base = mkdtempSync(join(tmpdir(), "cdb-wlr-status-"));
  const res = join(base, "resources"), userData = join(base, "Claude");
  for (const d of [res, join(userData, "logs")]) mkdirSync(d, { recursive: true });
  const spawnLog = join(base, "spawn.log"), doctorFile = join(base, "doctor.json");
  const fake = join(res, "wlroots-bridge");
  writeFileSync(fake, "#!/bin/sh\necho \"$*\" >> '" + spawnLog + "'\n[ -f '" + doctorFile + "' ] || exit 1\nexec cat '" + doctorFile + "'\n", { mode: 0o755 });
  const good = { contract: 1, version: "0.9.0", backend_reachable: true, session_match: true, globals: { foreign_toplevel_wlr: 3 } };
  const nodeRequire = createRequire(import.meta.url);
  const handlers = {};
  const electron = { app: { getPath: () => userData, on: () => {}, once: () => {} }, ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; } } };
  const env = { XDG_CURRENT_DESKTOP: "labwc:wlroots", XDG_SESSION_TYPE: "wayland", PATH: "/usr/bin:/bin" };
  // The limit of each doctor run, as main passes it to execFile.
  const limits = [];
  const cp = nodeRequire("node:child_process");
  const spy = { ...cp, execFile: (b, a, o, cb) => { if (a[0] === "doctor") limits.push(o.timeout); return cp.execFile(b, a, o, cb); } };
  const msb = { require: (m) => (m === "electron" ? electron : m === "child_process" ? spy : nodeRequire(m)),
    process: { platform: "linux", env, pid: process.pid, resourcesPath: res, getuid: () => process.getuid(), uptime: () => process.uptime() },
    console: { log() {}, warn() {}, error() {} }, setTimeout, clearTimeout, setInterval, clearInterval, Buffer, URL };
  msb.globalThis = msb;
  msb.__cdbDiag = () => {};
  const mctx = vm.createContext(msb);
  vm.runInContext(readFileSync(join(ROOT, "js/sender_guard.js"), "utf8"), mctx);
  vm.runInContext(readFileSync(join(ROOT, "js/extra_settings_main.js"), "utf8"), mctx);
  // The preamble's own verdict function, cut from the source (pure).
  const pre = readFileSync(join(ROOT, "js/cu_mode_preamble.js"), "utf8");
  const verdictSrc = /globalThis\.__cdbCuWlrootsVerdict=function\(doc\)\{[\s\S]*?\n\};/.exec(pre);
  ok(!!verdictSrc, "the preamble defines __cdbCuWlrootsVerdict");
  const ev = { sender: { getURL: () => "https://claude.ai/settings", isDestroyed: () => false }, senderFrame: { parent: null } };
  const json = join(userData, "claude-desktop-extra.json");
  const TITLE = '"Use wlroots-bridge on other Wayland compositors"';
  const fallbackFact = "no first-party bridge for this desktop (fallback route): Code sessions only";
  // keep: the same app run as the row before; else main starts afresh.
  async function row({ run, decision = {}, stored = false, doc = good, verdict = true, jsonc = null, keep = false } = {}) {
    if (!keep) vm.runInContext(readFileSync(join(ROOT, "js/extra_settings_main.js"), "utf8"), mctx);
    rmSync(spawnLog, { force: true });
    rmSync(join(userData, "claude-desktop-extra.jsonc"), { force: true });
    if (jsonc !== null) writeFileSync(join(userData, "claude-desktop-extra.jsonc"), jsonc);
    writeFileSync(json, JSON.stringify(stored ? { computerUseWlrootsProbe: true } : {}));
    rmSync(doctorFile, { force: true });
    if (doc !== null) writeFileSync(doctorFile, typeof doc === "string" ? doc : JSON.stringify(doc));
    // Removed from inside the context: the function an earlier row defined there
    // survives `delete msb.x` on Node 24 (gone on Node 26).
    vm.runInContext("delete globalThis.__cdbCuWlrootsVerdict", mctx);
    if (verdict === true && verdictSrc) vm.runInContext(verdictSrc[0], mctx);
    else if (verdict === "throws") msb.__cdbCuWlrootsVerdict = () => { throw new Error("boom"); };
    msb.__cdbCuDecision = Object.freeze({ v: 1, mode: "regular", wayland: true, backend: "fallback", bin: null, override: null, target: null, announceWayland: false, ...decision });
    if (run === undefined) delete msb.__cdbCuWlroots;
    else msb.__cdbCuWlroots = Object.freeze({ v: 1, session: false, via: null, setting: false, eligible: true, probe: null, ...run });
    const r = await handlers["cdb-cu-status:read"](ev);
    let spawned = "";
    try { spawned = readFileSync(spawnLog, "utf8"); } catch (e) {}
    return { ...r.rows.desktop, spawned };
  }
  const probed = { backend: "wlroots-bridge", bin: fake, announceWayland: true };
  const is = (r, status, fact, spawned, label) => ok(r.status === status && r.fact === fact && r.spawned === spawned, label + ": " + JSON.stringify([r.status, r.fact, r.spawned]));

  is(await row({ run: { session: true, via: "probe", setting: true, probe: { ok: true, why: "" } }, decision: probed, stored: true }),
    "ok", "labwc Wayland - wlroots-bridge 0.9.0 ready - chosen by the switch " + TITLE, "doctor\n", "chosen by the probe");
  is(await row({ run: { session: true, via: "probe", setting: true, probe: { ok: true, why: "" } }, decision: probed, stored: false }),
    "ok", "labwc Wayland - wlroots-bridge 0.9.0 ready. The switch " + TITLE + " is now off - restart Claude to apply it",
    "doctor\n", "switched off since the start: only the pending sentence");
  is(await row({ run: { setting: true, probe: { ok: false, why: "the compositor lacks X" } }, stored: false }),
    "na", fallbackFact + ". The switch " + TITLE + " is now off - restart Claude to apply it", "",
    "probe failed, then switched off: only the pending sentence");
  msb.__cuBridgeFail = { "wlroots-bridge": { path: fake, cause: "exit 127" } };
  is(await row({ run: { setting: true, probe: { ok: false, why: "wlroots-bridge cannot run (exit 127)" } }, stored: true }),
    "action", "wlroots-bridge cannot run: exit 127. The switch " + TITLE + " is on, but wlroots-bridge is not used", "",
    "a bridge that cannot run is said once");
  delete msb.__cuBridgeFail;
  const broken = '{ "computerUseWlrootsProbe": true "x": 1 }';
  const brokenRow = await row({ run: {}, jsonc: broken });
  ok(brokenRow.fact.startsWith(fallbackFact + ". wlroots-bridge can serve this session: claude-desktop-extra.jsonc cannot be parsed (") &&
    brokenRow.fact.endsWith(") - the switch is off until it is fixed") && !/to true/.test(brokenRow.fact),
    "a .jsonc that does not parse: the hint says that: " + brokenRow.fact);
  const brokenRead = await handlers["cdb-cu-wlr:read"](ev);
  ok(brokenRead.enabled === false && brokenRead.lockedByJsonc === true && /^claude-desktop-extra\.jsonc cannot be parsed \(.*\) - the switch is off until it is fixed$/.test(brokenRead.broken),
    "  and the read says it: " + JSON.stringify(brokenRead));
  const brokenSet = await handlers["cdb-cu-wlr:set"](ev, true);
  ok(brokenSet.ok === false && /cannot be parsed/.test(brokenSet.error), "  and so does a refused write: " + brokenSet.error);
  rmSync(join(userData, "claude-desktop-extra.jsonc"), { force: true });
  limits.length = 0;
  await row({ run: {} });
  const startupLimit = Number((/DOCTOR_TIMEOUT_MS=(\d+)/.exec(pre) || [])[1]);
  ok(startupLimit === 6000 && JSON.stringify(limits) === JSON.stringify([startupLimit]),
    "the hint's doctor runs under the startup probe's limit: " + JSON.stringify([startupLimit, limits]));
  is(await row({ run: { setting: true, probe: { ok: false, why: "the compositor lacks X" } }, stored: true }),
    "na", fallbackFact + ". The switch " + TITLE + " is on, but wlroots-bridge is not used: the compositor lacks X", "", "on and refused: says why, no doctor");
  is(await row({ run: {} }), "na", fallbackFact + ". wlroots-bridge can serve this session: switch on " + TITLE + " under Options, then restart Claude",
    "doctor\n", "off, eligible, doctor passes: the hint");
  is(await row({ run: {}, decision: { backend: "none" } }), "na",
    "no Computer Use backend for this desktop. wlroots-bridge can serve this session: switch on " + TITLE + " under Options, then restart Claude",
    "doctor\n", "the hint also with no backend at all");
  is(await row({ run: {}, jsonc: '{ "computerUseWlrootsProbe": false }' }), "na",
    fallbackFact + ". wlroots-bridge can serve this session: set computerUseWlrootsProbe to true in claude-desktop-extra.jsonc (it turns on " + TITLE + "), then restart Claude",
    "doctor\n", "locked off: the hint names the file");
  for (const [label, doc] of [["doctor says no", { ...good, session_match: false }], ["no wlr toplevel list", { ...good, globals: {} }],
    ["doctor fails", null], ["doctor answers no JSON", "nonsense"]]) {
    is(await row({ run: {}, doc }), "na", fallbackFact, "doctor\n", label + ": today's row");
  }
  is(await row({ run: { eligible: false } }), "na", fallbackFact, "", "not eligible: no doctor, today's row");
  is(await row({ run: { eligible: false }, stored: true }), "na", fallbackFact, "", "not eligible, stored on: no restart pending");
  is(await row({ run: {}, stored: true }), "na", fallbackFact + ". The switch " + TITLE + " is now on - restart Claude to apply it", "",
    "switched on since the start: restart pending, no doctor");
  is(await row({ run: undefined, stored: true }), "na", fallbackFact, "", "no preamble answer: today's row");
  is(await row({ run: {}, verdict: false }), "na", fallbackFact, "", "no verdict function: today's row");
  is(await row({ run: {}, verdict: "throws" }), "na", fallbackFact, "doctor\n", "a verdict that throws: today's row");
  env.WLROOTS_BRIDGE_BIN = join(base, "not-there");
  is(await row({ run: {} }), "na", fallbackFact, "", "WLROOTS_BRIDGE_BIN that cannot run: no hint");
  delete env.WLROOTS_BRIDGE_BIN;
  msb.__cdbCuWlroots = Object.freeze({ v: 1, session: false, via: null, setting: false, eligible: true, probe: null });
  writeFileSync(json, "{}");
  rmSync(join(userData, "claude-desktop-extra.jsonc"), { force: true });
  // The hint's doctor runs once per app run, whatever it answered.
  const HINTED = fallbackFact + ". wlroots-bridge can serve this session: switch on " + TITLE + " under Options, then restart Claude";
  is(await row({ run: {} }), "na", HINTED, "doctor\n", "first read of a run: doctor");
  is(await row({ run: {}, keep: true, doc: null }), "na", HINTED, "", "the next read: the remembered pass, no second doctor");
  is(await row({ run: {}, doc: null }), "na", fallbackFact, "doctor\n", "a failing doctor in a new run");
  is(await row({ run: {}, keep: true }), "na", fallbackFact, "", "the failure is remembered too");
  is(await row({ run: {}, doc: "nonsense" }), "na", fallbackFact, "doctor\n", "no JSON in a new run");
  is(await row({ run: {}, keep: true }), "na", fallbackFact, "", "  and remembered");
  writeFileSync(fake, "#!/bin/sh\necho \"$*\" >> '" + spawnLog + "'\nexec sleep 30\n");
  vm.runInContext(readFileSync(join(ROOT, "js/extra_settings_main.js"), "utf8").replace("var __cdbEx_CUWLR_DOCTOR_MS = 6000;", "var __cdbEx_CUWLR_DOCTOR_MS = 300;"), mctx);
  is(await row({ run: {}, keep: true }), "na", fallbackFact, "doctor\n", "a doctor that hangs: today's row");
  is(await row({ run: {}, keep: true }), "na", fallbackFact, "", "  and the timeout is remembered");
  writeFileSync(fake, "#!/bin/sh\necho \"$*\" >> '" + spawnLog + "'\n[ -f '" + doctorFile + "' ] || exit 1\nexec cat '" + doctorFile + "'\n");

  // A sway / Hyprland name without its variable: said, no hint, no doctor.
  for (const [desk, name] of [["sway", "SWAYSOCK"], ["Hyprland", "HYPRLAND_INSTANCE_SIGNATURE"]]) {
    for (const on of [false, true]) {
      is(await row({ run: { eligible: false, setting: on, lost: { desk, name } }, stored: on }), "na",
        fallbackFact + ". This desktop is named " + desk + ", but " + name + " is not set in Claude's environment: on " + desk +
        ", start Claude from inside the session; on another compositor the desktop has to carry its own name for the switch " + TITLE + " to apply",
        "", "lost " + name + ", switch " + (on ? "on" : "off"));
    }
    const lr = await handlers["cdb-cu-wlr:read"](ev);
    ok(JSON.stringify(lr.lost) === JSON.stringify({ desk, name }), "  the read passes lost on: " + JSON.stringify(lr.lost));
  }
  for (const lost of [{ desk: "sway", name: "PATH" }, { desk: "labwc", name: "SWAYSOCK" }, { desk: "toString", name: "x" }, "sway", 7]) {
    const r = await row({ run: { eligible: false, lost } });
    const lr = await handlers["cdb-cu-wlr:read"](ev);
    ok(r.fact === fallbackFact && lr.lost === null, "an unknown lost value is null: " + JSON.stringify(lost));
  }

  // A refused write leaves a running status read alone.
  await row({ run: {}, jsonc: '{ "computerUseWlrootsProbe": false }' });
  const running = handlers["cdb-cu-status:read"](ev);
  const refused = handlers["cdb-cu-wlr:set"](ev, true);
  const again = handlers["cdb-cu-status:read"](ev);
  const [r1, rs, r2] = await Promise.all([running, refused, again]);
  ok(rs.ok === false && r1 === r2, "a refused write does not throw away a running status read: " + JSON.stringify([rs.ok, r1 === r2]));
  rmSync(join(userData, "claude-desktop-extra.jsonc"), { force: true });

  // A status read in flight when the switch is written is not shared with the
  // read that follows the write.
  msb.__cdbCuWlroots = Object.freeze({ v: 1, session: false, via: null, setting: false, eligible: true, probe: null });
  const older = handlers["cdb-cu-status:read"](ev);
  const written = handlers["cdb-cu-wlr:set"](ev, true);
  const newer = handlers["cdb-cu-status:read"](ev);
  await written;
  const [a, b] = await Promise.all([older, newer]);
  ok(a !== b && /is now on - restart Claude to apply it$/.test(b.rows.desktop.fact),
    "the status read after a write is a fresh one: " + b.rows.desktop.fact);
  writeFileSync(json, "{}");
  const rd = JSON.stringify(handlers["cdb-cu-wlr:read"] ? await handlers["cdb-cu-wlr:read"](ev) : "no handler");
  ok(rd === '{"ok":true,"enabled":false,"lockedByJsonc":null,"setting":false,"eligible":true,"session":"labwc Wayland","lost":null,"broken":null}', "cdb-cu-wlr:read answers: " + rd);
  ok(!!handlers["cdb-cu-wlr:set"] && (await handlers["cdb-cu-wlr:set"](ev, "true")).ok === false && readFileSync(json, "utf8") === "{}", "set refuses a non-boolean");
  rmSync(base, { recursive: true, force: true });
}

// --- the switch is read the same way by the app at start and by the page (#400) --
// The whole real preamble and the real main handler over the same two files.
{
  const base = mkdtempSync(join(tmpdir(), "cdb-wlr-parity-"));
  const nodeRequire = createRequire(import.meta.url);
  const handlers = {};
  const electron = { app: { getPath: () => base, on: () => {}, once: () => {} }, ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; } } };
  const msb = { require: (m) => (m === "electron" ? electron : nodeRequire(m)),
    process: { platform: "linux", env: {}, pid: process.pid, uptime: () => process.uptime() }, console: { log() {}, warn() {}, error() {} }, setTimeout, clearTimeout, Buffer, URL };
  msb.globalThis = msb;
  msb.__cdbDiag = () => {};
  const mctx = vm.createContext(msb);
  vm.runInContext(readFileSync(join(ROOT, "js/sender_guard.js"), "utf8"), mctx);
  vm.runInContext(readFileSync(join(ROOT, "js/extra_settings_main.js"), "utf8"), mctx);
  const ev = { sender: { getURL: () => "https://claude.ai/settings", isDestroyed: () => false }, senderFrame: { parent: null } };
  const script = new vm.Script("(async function (require, process) {" + readFileSync(join(ROOT, "js/cu_mode_preamble.js"), "utf8") + "\n})");
  const noChild = () => { throw new Error("no spawn in this test"); };
  const req = (m) => (m === "electron" ? electron : m === "child_process" ? { spawn: noChild, execFile: noChild } : nodeRequire(m));
  async function preambleSetting() {
    const sb = { setTimeout, clearTimeout, Buffer };
    sb.globalThis = sb;
    sb.__cdbDiag = () => {};
    await script.runInContext(vm.createContext(sb))(req, { platform: "linux", env: { XDG_SESSION_TYPE: "x11" }, resourcesPath: join(base, "none") });
    return sb.__cdbCuWlroots.setting;
  }
  const K = "computerUseWlrootsProbe";
  const values = [["true", "true"], ["false", "false"], ['"true"', '"true"'], ["1", "1"], ["null", "null"]].map(([n, v]) => [n, `{"${K}":${v}}`]);
  const shapes = [["absent", null], ...values, ["missing", "{}"], ["empty", ""], ["only a BOM", "\uFEFF"],
    ["BOM", "\uFEFF" + `{"${K}":true}`], ["BOM, no key", "\uFEFF{}"],
    ["open comment after", `{"${K}":true} /*`], ["open comment inside", `{"${K}":true /* }`], ["open comment, no key", "{} /*"],
    ["trailing comma", `{"${K}":true,}`], ["line comment", `// mine\n{"${K}":true}`], ["block comment", `{/* a */"${K}":true}`],
    ["commented out", `{// "${K}":true\n}`], ["key inside a string", `{"note":"${K}: true /* // ,}"}`],
    ["nested", `{"a":{"${K}":true}}`], ["syntax error with the key", `{"${K}": true "x": 1}`], ["syntax error without", "{ oops"],
    ["an array", `["${K}"]`]];
  const put = (name, text) => { const f = join(base, name); rmSync(f, { force: true }); if (text !== null) writeFileSync(f, text); };
  const diff = [];
  let rows = 0, on = 0;
  for (const [cn, c] of shapes) {
    for (const [jn, j] of shapes) {
      put("claude-desktop-extra.jsonc", c);
      put("claude-desktop-extra.json", j);
      const app = await preambleSetting();
      const page = handlers["cdb-cu-wlr:read"] ? (await handlers["cdb-cu-wlr:read"](ev)).enabled : "no handler";
      rows++;
      if (app === true) on++;
      if (app !== page) diff.push(`.jsonc ${cn} / .json ${jn}: app ${app}, page ${page}`);
    }
  }
  ok(diff.length === 0 && rows === shapes.length * shapes.length && on > 0 && on < rows,
    `page and app agree on ${rows - diff.length}/${rows} file combinations (${on} on)` + (diff.length ? ": " + diff.slice(0, 6).join("; ") : ""));
  rmSync(base, { recursive: true, force: true });
}

// --- the downstream Windows build refuses these channels (#400, #421) -------------------
{
  const nodeRequire = createRequire(import.meta.url);
  const handlers = {};
  const profile = mkdtempSync(join(tmpdir(), "cdb-wlr-win-"));
  const electron = { app: { getPath: () => profile, on: () => {}, once: () => {} }, ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; } } };
  const sb = { require: (m) => (m === "electron" ? electron : nodeRequire(m)), process: { platform: "win32", env: {}, pid: process.pid, uptime: () => process.uptime() },
    console: { log() {}, warn() {}, error() {} }, setTimeout, clearTimeout, Buffer, URL };
  sb.globalThis = sb;
  sb.__cdbDiag = () => {};
  const ctx = vm.createContext(sb);
  vm.runInContext(readFileSync(join(ROOT, "js/sender_guard.js"), "utf8"), ctx);
  vm.runInContext(readFileSync(join(ROOT, "js/extra_settings_main.js"), "utf8"), ctx);
  const ev = { sender: { getURL: () => "https://claude.ai/settings", isDestroyed: () => false }, senderFrame: { parent: null } };
  for (const [ch, ...args] of [["cdb-cu-wlr:read"], ["cdb-cu-wlr:set", true], ["cdb-model-favorites:read"], ["cdb-model-favorites:set", true],
    ["cdb-model-favorites:view-set", { position: "above", mode: "all", items: [] }]]) {
    const r = handlers[ch] ? await handlers[ch](ev, ...args) : null;
    ok(!!r && r.ok === false && /Linux only/.test(r.error), "win32: " + ch + " answers Linux only: " + JSON.stringify(r));
  }
  ok(!readdirSync(profile).some((f) => /claude-desktop-extra/.test(f)), "win32: nothing written");
  rmSync(profile, { recursive: true, force: true });
}

checkStripper(ok, "__cdbEx_cuWlrStrip", stripperIn(readFileSync(join(ROOT, "js", "extra_settings_main.js"), "utf8"), "__cdbEx_cuWlrStrip"));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
