#!/usr/bin/env node
/*
 * test-extra-settings-bridge.mjs - js/extra_settings_bridge.js is the only
 * channel between the remote page and the Extra settings handlers, and it
 * re-shapes every argument. A field the panel sends that the bridge drops is
 * a silent no-op in the app (the model form's context never reached main
 * before this test existed). Loads the bridge with a recording ipcRenderer.
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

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
ok(typeof api.invoke !== "function" && typeof api.send !== "function", "no generic passthrough to arbitrary channels");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
