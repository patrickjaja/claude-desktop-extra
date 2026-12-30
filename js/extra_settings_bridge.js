/*
 * extra_settings_bridge.js - the ONLY channel the claude.ai page can use to
 * reach the Extra settings area. Injected into .vite/build/mainView.js (the
 * preload of the mainView WebContentsView) by
 * patches/add_feature_extra_settings_bridge.nim.
 *
 * mainView.js is a sandboxed preload: require("electron") is available for this
 * subset, nothing else is.
 *
 * SECURITY: the page behind this preload is REMOTE code (claude.ai). Therefore
 * every method below is a FIXED wrapper around one FIXED channel name - there is
 * deliberately no generic invoke(channel, ...) passthrough that would let remote
 * code reach arbitrary ipcMain handlers. Argument shapes are re-validated on the
 * main side (patches/add_feature_extra_settings.nim); nothing here is trusted.
 *
 * Every channel resolves to a plain {ok:...} record so the page can render a
 * real message instead of swallowing a rejected promise.
 */
"use strict";

(function () {
  var electron = require("electron");
  var contextBridge = electron.contextBridge;
  var ipcRenderer = electron.ipcRenderer;
  if (!contextBridge || !ipcRenderer) return;

  // The window transparency level: a finite number in 0..0.9, nothing else.
  function levelOk(v) {
    return typeof v === "number" && isFinite(v) && v >= 0 && v <= 0.9;
  }
  var BAD_LEVEL = "transparency must be a number from 0 to 0.9";

  // The pages with stored values of their own, and "all".
  var RESET_KINDS = ["themes", "features", "cu", "models", "shortcuts", "flags", "all"];
  function kindOk(v) { return typeof v === "string" && RESET_KINDS.indexOf(v) >= 0; }
  var BAD_KIND = "unknown page";

  function jiraRect(r) {
    var v = r && typeof r === "object" ? r : {};
    return { x: Number(v.x), y: Number(v.y), width: Number(v.width), height: Number(v.height) };
  }

  contextBridge.exposeInMainWorld("cdbExtra", {
    // __cdb_extra_bridge
    version: 1,

    // Themes. themes-list is our own reduced projection (name/displayName/
    // source/swatches) so the full token maps of ~90 palettes never cross into
    // the remote page; apply/active are the theme picker's own channels.
    themesList: function () {
      return ipcRenderer.invoke("cdb-extra:themes-list");
    },
    transparentChatComposerRead: function () {
      return ipcRenderer.invoke("cdb-chat-composer:read");
    },
    transparentChatComposerSet: function (enabled) {
      return ipcRenderer.invoke("cdb-chat-composer:set", enabled === true);
    },
    frostedReplyFieldRead: function () {
      return ipcRenderer.invoke("cdb-reply-field:read");
    },
    frostedReplyFieldSet: function (enabled) {
      return ipcRenderer.invoke("cdb-reply-field:set", enabled === true);
    },
    githubAlertsRead: function () {
      return ipcRenderer.invoke("cdb-github-alerts:read");
    },
    githubAlertsSet: function (enabled) {
      return ipcRenderer.invoke("cdb-github-alerts:set", enabled === true);
    },
    // The chat features (issue #351). A text goes on one past its limit, so that main
    // refuses it instead of saving half of it.
    autoReadRead: function () {
      return ipcRenderer.invoke("cdb-auto-read:read");
    },
    autoReadSet: function (enabled) {
      return ipcRenderer.invoke("cdb-auto-read:set", enabled === true);
    },
    chatExportRead: function () {
      return ipcRenderer.invoke("cdb-chat-export:read");
    },
    chatExportSet: function (enabled) {
      return ipcRenderer.invoke("cdb-chat-export:set", enabled === true);
    },
    prefsPresetsRead: function () {
      return ipcRenderer.invoke("cdb-prefs-presets:read");
    },
    prefsPresetsSet: function (enabled) {
      return ipcRenderer.invoke("cdb-prefs-presets:set", enabled === true);
    },
    prefsPresetsSave: function (preset) {
      var p = preset && typeof preset === "object" ? preset : {};
      function cut(v, max) { return typeof v === "string" ? v.slice(0, max) : null; }
      return ipcRenderer.invoke("cdb-prefs-presets:save", { was: cut(p.was, 400), wasText: cut(p.wasText, 65537), name: cut(p.name, 400), text: cut(p.text, 65537) });
    },
    prefsPresetsDelete: function (name, text) {
      return ipcRenderer.invoke("cdb-prefs-presets:delete", typeof name === "string" ? name.slice(0, 400) : "", typeof text === "string" ? text.slice(0, 65537) : null);
    },
    sidebarSessionsRead: function () {
      return ipcRenderer.invoke("cdb-sidebar-sessions:read");
    },
    sidebarSessionsSet: function (enabled) {
      return ipcRenderer.invoke("cdb-sidebar-sessions:set", enabled === true);
    },
    sidebarSessionsPinnedRead: function () {
      return ipcRenderer.invoke("cdb-sidebar-sessions:pinned-read");
    },
    sidebarSessionsPinnedSet: function (pinned) {
      return ipcRenderer.invoke("cdb-sidebar-sessions:pinned-set", pinned === true);
    },
    modelFavoritesRead: function () {
      return ipcRenderer.invoke("cdb-model-favorites:read");
    },
    modelFavoritesSet: function (enabled) {
      return ipcRenderer.invoke("cdb-model-favorites:set", enabled === true);
    },
    modelFavoritesViewSet: function (view) {
      return ipcRenderer.invoke("cdb-model-favorites:view-set", view);
    },
    systemInfoRead: function () {
      return ipcRenderer.invoke("cdb-system-info:read");
    },
    systemInfoSet: function (enabled) {
      return ipcRenderer.invoke("cdb-system-info:set", enabled === true);
    },
    systemInfoUnitRead: function () {
      return ipcRenderer.invoke("cdb-system-info:unit-read");
    },
    systemInfoUnitSet: function (unit) {
      return ipcRenderer.invoke("cdb-system-info:unit-set", unit === "C" ? "C" : "F");
    },
    systemInfoSample: function (folder) {
      return ipcRenderer.invoke("cdb-system-info:sample", typeof folder === "string" ? folder.slice(0, 4097) : "");
    },
    githubAlertIconsRead: function () {
      return ipcRenderer.invoke("cdb-alert-icons:read");
    },
    githubAlertIconsSet: function (enabled) {
      return ipcRenderer.invoke("cdb-alert-icons:set", enabled === true);
    },
    themesActive: function () {
      return ipcRenderer.invoke("cdb-themes:active");
    },
    themesApply: function (name) {
      return ipcRenderer.invoke("cdb-themes:apply", name);
    },
    // themeOverlay: the theme merged over whatever is picked, the themes that
    // can be, and the switch. All three are the theme picker's channels; the
    // main side re-validates the name ("" = off) and answers
    // {ok:false,error:"not supported by this build"} on an engine without it.
    themesOverlay: function () {
      return ipcRenderer.invoke("cdb-themes:overlay");
    },
    themesOverlays: function () {
      return ipcRenderer.invoke("cdb-themes:overlays");
    },
    themesSetOverlay: function (name) {
      return ipcRenderer.invoke("cdb-themes:set-overlay", String(name || ""));
    },
    // activeBackdrop: animated SVG backdrop + frosted glass ("", "off", or a
    // scene id). Follow theme ("") uses the active palette's paired scene.
    themesBackdrop: function () {
      return ipcRenderer.invoke("cdb-themes:backdrop");
    },
    themesBackdrops: function () {
      return ipcRenderer.invoke("cdb-themes:backdrops");
    },
    themesSetBackdrop: function (name) {
      return ipcRenderer.invoke("cdb-themes:set-backdrop", String(name || ""));
    },

    // GrowthBook feature flags.
    flagsCatalog: function () {
      return ipcRenderer.invoke("cdb-flags:catalog");
    },
    flagsRead: function () {
      return ipcRenderer.invoke("cdb-flags:read");
    },
    flagsSet: function (id, value) {
      return ipcRenderer.invoke("cdb-flags:set", id, value);
    },
    flagsUnset: function (id) {
      return ipcRenderer.invoke("cdb-flags:unset", id);
    },

    // Theme picker (Ctrl+Shift+T). The window and the hotkey are owned by
    // patches/community/add_feature_theme_picker.nim; these two channels only
    // read and persist the pref, which that patch re-reads on every press.
    // set() takes a plain boolean and the main side re-validates the type.
    pickerRead: function () {
      return ipcRenderer.invoke("cdb-picker:read");
    },
    pickerSet: function (enabled) {
      return ipcRenderer.invoke("cdb-picker:set", enabled === true);
    },
    customShortcutsRead: function () {
      return ipcRenderer.invoke("cdb-shortcuts:pref-read");
    },
    customShortcutsSet: function (enabled) {
      return ipcRenderer.invoke("cdb-shortcuts:pref-set", enabled === true);
    },
    customShortcutsBind: function (actionId, accelerator) {
      return ipcRenderer.invoke("cdb-shortcuts:bind", String(actionId || ""), String(accelerator || ""));
    },
    customShortcutsScope: function (actionId, scope) {
      return ipcRenderer.invoke("cdb-shortcuts:scope", String(actionId || ""), String(scope || ""));
    },
    customShortcutsReset: function () {
      return ipcRenderer.invoke("cdb-shortcuts:reset");
    },
    customShortcutsHoldRead: function () {
      return ipcRenderer.invoke("cdb-shortcuts:hold-read");
    },
    // The key of one Quick write mode ("dictate", "talk", "card"); "" is the default.
    customShortcutsHoldBind: function (role, key) {
      return ipcRenderer.invoke("cdb-shortcuts:hold-bind", String(role || ""), String(key || ""));
    },
    customShortcutsHoldApply: function () {
      return ipcRenderer.invoke("cdb-shortcuts:hold-apply");
    },
    customShortcutsRecording: function (active) {
      return ipcRenderer.invoke("cdb-shortcuts:recording", active === true);
    },

    // Always use the white tray icon. Both channels are the settings patch's
    // own; the tray patch (patches/linux/fix_tray_icon_theme.nim) only reads the
    // pref through a helper and is re-run after a write. set() takes a plain
    // boolean and the main side re-validates the type.
    trayIconRead: function () {
      return ipcRenderer.invoke("cdb-tray:read");
    },
    trayIconSet: function (enabled) {
      return ipcRenderer.invoke("cdb-tray:set", enabled === true);
    },

    sessionStartAlwaysAllowRead: function () {
      return ipcRenderer.invoke("cdb-session-start:read");
    },
    sessionStartAlwaysAllowSet: function (enabled) {
      return ipcRenderer.invoke("cdb-session-start:set", enabled === true);
    },
    sessionStartAlwaysAllowForget: function () {
      return ipcRenderer.invoke("cdb-session-start:revoke");
    },

    autoFixAuthorRead: function () {
      return ipcRenderer.invoke("cdb-autofix-author:read");
    },
    autoFixAuthorSet: function (entries) {
      return ipcRenderer.invoke("cdb-autofix-author:set", Array.isArray(entries) ? entries.slice(0, 51) : null);
    },
    codeInstructionsRead: function () {
      return ipcRenderer.invoke("cdb-code-instructions:read");
    },
    codeInstructionsSet: function (text) {
      return ipcRenderer.invoke("cdb-code-instructions:set", typeof text === "string" ? text.slice(0, 500001) : null);
    },

    autoArchiveGraceRead: function (sessionId) { return sessionId === undefined ? ipcRenderer.invoke("cdb-archive-grace:read") : ipcRenderer.invoke("cdb-archive-grace:read", sessionId); },
    autoArchiveGraceSet: function (minutes) { return ipcRenderer.invoke("cdb-archive-grace:set", minutes); },
    // The 1P Code page's "Keep this session" (js/auto_archive_grace_web_page.js):
    // the session id only; main validates it and writes upstream's own
    // per-session "Auto-archive on merge or close" = false.
    autoArchiveGraceKeep: function (sessionId) { return ipcRenderer.invoke("cdb-archive-grace:keep", sessionId); },

    // Auto-fix notices (ready to merge, comments after merge). Fixed channels,
    // boolean only; the main side re-validates the type.
    autoFixMergeReadyRead: function () {
      return ipcRenderer.invoke("cdb-autofix-merge-ready:read");
    },
    autoFixMergeReadySet: function (enabled) {
      return ipcRenderer.invoke("cdb-autofix-merge-ready:set", enabled === true);
    },

    // Jira tracker: every channel is owned by patches/community/add_feature_jira_tracker.nim; the token travels page to main only.
    jiraOpen: function (rect) {
      return ipcRenderer.invoke("cdb-jira:open", jiraRect(rect));
    },
    jiraClose: function () {
      return ipcRenderer.invoke("cdb-jira:close");
    },
    jiraBounds: function (rect) {
      return ipcRenderer.invoke("cdb-jira:bounds", jiraRect(rect));
    },
    jiraSidebarRead: function () {
      return ipcRenderer.invoke("cdb-jira:sidebar-read");
    },
    jiraSidebarSet: function (pinned) {
      return ipcRenderer.invoke("cdb-jira:sidebar-set", pinned === true);
    },
    jiraPrefRead: function () {
      return ipcRenderer.invoke("cdb-jira-pref:read");
    },
    jiraPrefSet: function (fields) {
      var f = fields && typeof fields === "object" ? fields : {};
      var out = {};
      if (typeof f.enabled === "boolean") out.enabled = f.enabled;
      if (typeof f.site === "string") out.site = f.site.slice(0, 300);
      if (typeof f.email === "string") out.email = f.email.slice(0, 254);
      if (typeof f.token === "string") out.token = f.token.slice(0, 600);
      else if (f.token === null) out.token = null;
      if (typeof f.template === "string") out.template = f.template.slice(0, 10001);
      else if (f.template === null) out.template = null;
      return ipcRenderer.invoke("cdb-jira-pref:set", out);
    },
    jiraPrefTest: function () {
      return ipcRenderer.invoke("cdb-jira-pref:test");
    },

    // Computer Use: read app controls (accessibility). Fixed channels, boolean only.
    cuAxRead: function () {
      return ipcRenderer.invoke("cdb-cu-ax:read");
    },
    cuAxSet: function (enabled) {
      return ipcRenderer.invoke("cdb-cu-ax:set", enabled === true);
    },

    // Escape stops Computer Use (community). Fixed channels, boolean only.
    cuEscRead: function () {
      return ipcRenderer.invoke("cdb-cu-esc:read");
    },
    cuEscSet: function (enabled) {
      return ipcRenderer.invoke("cdb-cu-esc:set", enabled === true);
    },

    // Computer Use: wlroots-bridge on other Wayland compositors. Fixed channels,
    // boolean only.
    cuWlrRead: function () {
      return ipcRenderer.invoke("cdb-cu-wlr:read");
    },
    cuWlrSet: function (enabled) {
      return ipcRenderer.invoke("cdb-cu-wlr:set", enabled === true);
    },

    // Computer Use: show the glow. Fixed channels, boolean only.
    cuGlowRead: function () {
      return ipcRenderer.invoke("cdb-cu-glow:read");
    },
    cuGlowSet: function (enabled) {
      return ipcRenderer.invoke("cdb-cu-glow:set", enabled === true);
    },

    // Computer Use: ask before controlling an app. Fixed channels, boolean only.
    cuAskRead: function () {
      return ipcRenderer.invoke("cdb-cu-ask:read");
    },
    cuAskSet: function (enabled) {
      return ipcRenderer.invoke("cdb-cu-ask:set", enabled === true);
    },

    // Files quick open (Ctrl+P over the Code tab's Files panel). BOTH channels are
    // owned by patches/community/add_feature_files_quick_open.nim, not by the
    // settings patch - the same cross-patch arrangement as cdb-themes:apply above.
    quickOpenRead: function () {
      return ipcRenderer.invoke("cdb-qopen:pref-read");
    },
    quickOpenSet: function (enabled) {
      return ipcRenderer.invoke("cdb-qopen:pref-set", enabled === true);
    },

    // Custom models (Anthropic-compatible endpoints in the Code model picker).
    // BOTH channels are owned by patches/community/add_feature_custom_models.nim,
    // not by the settings patch - the same cross-patch arrangement as
    // quickOpenRead/Set. set() takes a plain boolean and the main side
    // re-validates the type; the providers and models are edited through the
    // customModels* methods below (Settings > Extra > Models).
    customModelsRead: function () {
      return ipcRenderer.invoke("cdb-cm:pref-read");
    },
    customModelsSet: function (enabled) {
      return ipcRenderer.invoke("cdb-cm:pref-set", enabled === true);
    },
    // The Models panel: the full configuration (never a key value), and the
    // edits it makes. Each call carries plain data; the main side validates
    // every field and refuses a provider that lives in the hand-edited .jsonc.
    customModelsConfig: function () {
      return ipcRenderer.invoke("cdb-cm:config-read");
    },
    customModelsProviderSet: function (provider) {
      return ipcRenderer.invoke("cdb-cm:provider-set", provider && typeof provider === "object" ? {
        id: String(provider.id || ""), baseUrl: String(provider.baseUrl || ""), apiKey: String(provider.apiKey || ""),
        // "This endpoint needs no API key": only the boolean true counts.
        noKey: provider.noKey === true,
        preset: String(provider.preset || ""), modelsUrl: String(provider.modelsUrl || ""),
        effort: Array.isArray(provider.effort) ? provider.effort.map(String) : undefined,
        // Absent stays absent: the main process keeps the stored values then.
        userAgent: typeof provider.userAgent === "string" ? provider.userAgent : undefined,
        sessionHeader: typeof provider.sessionHeader === "string" ? provider.sessionHeader : undefined,
        stripBillingHeader: typeof provider.stripBillingHeader === "boolean" ? provider.stripBillingHeader : undefined
      } : {});
    },
    customModelsWebSearchSet: function (value) {
      return ipcRenderer.invoke("cdb-cm:websearch-set", String(value || ""));
    },
    // The CLI's "small/fast model" slot (ANTHROPIC_SMALL_FAST_MODEL): WebFetch
    // page synthesis, the mid-turn intent classifier, and - when the web-search
    // model above is unset - the web-search sub-request. "" for the CLI's own
    // small default, else a custom alias or Anthropic id.
    customModelsSmallFastSet: function (value) {
      return ipcRenderer.invoke("cdb-cm:smallfast-set", String(value || ""));
    },
    // The default sub-agent model ("" = the CLI's own) and the system-prompt
    // line switch - both read when a session opens.
    customModelsSubagentSet: function (value) {
      return ipcRenderer.invoke("cdb-cm:subagent-set", String(value || ""));
    },
    customModelsAnnounceSet: function (value) {
      return ipcRenderer.invoke("cdb-cm:announce-set", value === true);
    },
    // Remote Control and custom models exclude each other in one Code session;
    // on = the app's "Remote Control on by default" wins for new sessions.
    customModelsPreferRemoteControlSet: function (value) {
      return ipcRenderer.invoke("cdb-cm:prefer-rc-set", value === true);
    },
    customModelsProviderDelete: function (id) {
      return ipcRenderer.invoke("cdb-cm:provider-delete", String(id || ""));
    },
    customModelsModelSet: function (providerId, model) {
      return ipcRenderer.invoke("cdb-cm:model-set", String(providerId || ""), model && typeof model === "object" ? {
        id: String(model.id || ""), name: String(model.name || ""), description: String(model.description || ""),
        badge: String(model.badge || ""), thinking: model.thinking !== false, vision: model.vision !== false,
        webSearch: model.webSearch !== false, context: String(model.context || ""), effortDefault: String(model.effortDefault || ""),
        // The model's sub-agent type: on unless unticked; the three texts
        // are optional and empty means the generated one.
        agent: model.agent !== false, agentName: String(model.agentName || ""),
        agentDescription: String(model.agentDescription || ""), agentPrompt: String(model.agentPrompt || "")
      } : {});
    },
    customModelsModelDelete: function (providerId, modelId) {
      return ipcRenderer.invoke("cdb-cm:model-delete", String(providerId || ""), String(modelId || ""));
    },
    // The answer passes through whole: its ollama field ({context, gpuPercent,
    // window}, issue #377) is what the card's context line is built from.
    customModelsTest: function (id) {
      return ipcRenderer.invoke("cdb-cm:provider-test", String(id || ""));
    },
    customModelsModelsList: function (providerId) {
      return ipcRenderer.invoke("cdb-cm:models-list", String(providerId || ""));
    },
    customModelsEffortProbe: function (providerId, modelId) {
      return ipcRenderer.invoke("cdb-cm:effort-probe", String(providerId || ""), String(modelId || ""));
    },

    // Allow non-Anthropic models through a third-party gateway. BOTH channels
    // are owned by patches/community/add_feature_allow_non_anthropic_models.nim, not by the
    // settings patch - the same cross-patch arrangement as quickOpenRead/Set.
    // set() takes a plain boolean and the main side re-validates the type.
    allowNonAnthropicModelsRead: function () {
      return ipcRenderer.invoke("cdb-mb:pref-read");
    },
    allowNonAnthropicModelsSet: function (enabled) {
      return ipcRenderer.invoke("cdb-mb:pref-set", enabled === true);
    },

    // Developer tools (upstream's developer_settings.json opt-in). BOTH channels
    // are owned by patches/community/add_feature_dev_tools_toggle.nim, not by
    // the settings patch - the same cross-patch arrangement as above.
    devToolsRead: function () {
      return ipcRenderer.invoke("cdb-dt:pref-read");
    },
    devToolsSet: function (enabled) {
      return ipcRenderer.invoke("cdb-dt:pref-set", enabled === true);
    },

    // Load large sessions in full (transcript load limits). BOTH channels are
    // owned by patches/community/add_feature_transcript_limits.nim, not by the
    // settings patch - the same cross-patch arrangement as quickOpenRead/Set.
    transcriptLimitsRead: function () {
      return ipcRenderer.invoke("cdb-tlimits:pref-read");
    },
    transcriptLimitsSet: function (enabled) {
      return ipcRenderer.invoke("cdb-tlimits:pref-set", enabled === true);
    },

    // Frameless main window, no window-control buttons, no shadow. BOTH channels
    // are owned by patches/community/add_feature_window_controls.nim, not by the
    // settings patch - the same cross-patch arrangement as quickOpenRead/Set.
    // The pref is read when the window is created, so a flip here only reaches
    // the next start; the page half says so and offers a restart. set() takes a
    // plain boolean and the main side re-validates the type.
    windowControlsRead: function () {
      return ipcRenderer.invoke("cdb-wc:pref-read");
    },
    windowControlsSet: function (enabled) {
      return ipcRenderer.invoke("cdb-wc:pref-set", enabled === true);
    },

    // Native titlebar - the third window mode, owned by the same patch and read
    // at the same moment (window creation). It WINS over windowControls* above;
    // that precedence lives in the main side, the page only reports it.
    nativeTitlebarRead: function () {
      return ipcRenderer.invoke("cdb-wc:native-read");
    },
    nativeTitlebarSet: function (enabled) {
      return ipcRenderer.invoke("cdb-wc:native-set", enabled === true);
    },

    // Transparent main window - owned by patches/community/add_feature_window_transparency.nim.
    // Constructor-only like the window modes above, so a flip reaches the next start.
    windowTransparencyRead: function () {
      return ipcRenderer.invoke("cdb-wt:pref-read");
    },
    windowTransparencySet: function (enabled) {
      return ipcRenderer.invoke("cdb-wt:pref-set", enabled === true);
    },
    // The transparency slider: preview() re-styles the window live and writes
    // nothing, set() also saves windowTransparencyLevel. Both take only a finite
    // number in 0..0.9 - anything else is refused here without an IPC round
    // trip, and the main side re-validates and clamps.
    windowTransparencyLevelPreview: function (value) {
      if (!levelOk(value)) return Promise.resolve({ ok: false, error: BAD_LEVEL });
      return ipcRenderer.invoke("cdb-wt:level-preview", value);
    },
    windowTransparencyLevelSet: function (value) {
      if (!levelOk(value)) return Promise.resolve({ ok: false, error: BAD_LEVEL });
      return ipcRenderer.invoke("cdb-wt:level-set", value);
    },

    // Deployment mode (1P / 3P) and the third-party configuration the app boots
    // from. deployMode() takes only "1p"/"3p"; deploySet() only keys the main
    // side finds in its own catalog, and stored secrets never come back through
    // deployRead()/deployRaw() - they read as a placeholder the main side maps
    // back to "keep what is on disk".
    deployRead: function () {
      return ipcRenderer.invoke("cdb-deploy:read");
    },
    deployMode: function (mode) {
      return ipcRenderer.invoke("cdb-deploy:mode", String(mode));
    },
    deploySet: function (key, value) {
      return ipcRenderer.invoke("cdb-deploy:set", String(key), value);
    },
    deployClear: function () {
      return ipcRenderer.invoke("cdb-deploy:clear");
    },
    deployApply: function (id) {
      return ipcRenderer.invoke("cdb-deploy:apply", String(id || ""));
    },
    deployRaw: function () {
      return ipcRenderer.invoke("cdb-deploy:raw");
    },
    deploySaveRaw: function (text) {
      return ipcRenderer.invoke("cdb-deploy:save-raw", String(text));
    },
    // The Ollama line under "Gateway base URL" (issue #377). Deliberately takes
    // no argument: the main side reads the address from the stored
    // configuration and only ever asks a gateway on this machine.
    deployOllama: function () {
      return ipcRenderer.invoke("cdb-deploy:ollama");
    },

    // Computer Use on a background display (issue #300). The key lives in our
    // settings file and the executor reads it at every Computer Use start; all
    // channels are owned by the settings patch. set() takes {enabled, kind,
    // display} only - never an env map, which only a hand-edited file may carry.
    // probe/thumbnail/test take a kind ("x11"/"wlroots") and a display; the
    // main side re-validates both and refuses the user's own desktop. An empty
    // kind/display in test() means the configured display.
    cuBackgroundRead: function () {
      return ipcRenderer.invoke("cdb-cubg:read");
    },
    cuBackgroundSet: function (cfg) {
      return ipcRenderer.invoke("cdb-cubg:set", cfg && typeof cfg === "object" ? {
        enabled: cfg.enabled === true, kind: String(cfg.kind || ""), display: String(cfg.display || "")
      } : {});
    },
    cuBackgroundCandidates: function () {
      return ipcRenderer.invoke("cdb-cubg:candidates");
    },
    cuBackgroundProbe: function (kind, display) {
      return ipcRenderer.invoke("cdb-cubg:probe", String(kind || ""), String(display || ""));
    },
    cuBackgroundThumbnail: function (kind, display) {
      return ipcRenderer.invoke("cdb-cubg:thumbnail", String(kind || ""), String(display || ""));
    },
    cuBackgroundTest: function (kind, display) {
      return ipcRenderer.invoke("cdb-cubg:test", String(kind || ""), String(display || ""));
    },
    cuBackgroundTools: function () {
      return ipcRenderer.invoke("cdb-cubg:tools");
    },

    // Cowork and Computer Use status (Settings -> Extra -> Cowork (Linux) and
    // Computer Use). No
    // channel takes an argument: the helper paths, the launcher and the bridge
    // are all decided on the main side, so the page can only name one of these
    // actions.
    cuStatusRead: function () {
      return ipcRenderer.invoke("cdb-cu-status:read");
    },
    cuStatusTpmEnable: function () {
      return ipcRenderer.invoke("cdb-cu-status:tpm-enable");
    },
    cuStatusTpmDisable: function () {
      return ipcRenderer.invoke("cdb-cu-status:tpm-disable");
    },
    cuStatusResetScreenSharing: function () {
      return ipcRenderer.invoke("cdb-cu-status:reset-screen-sharing");
    },
    cuStatusKvmEnable: function () {
      return ipcRenderer.invoke("cdb-cu-status:kvm-enable");
    },
    cuStatusKvmDisable: function () {
      return ipcRenderer.invoke("cdb-cu-status:kvm-disable");
    },
    // "Set up" on the Cowork (Linux) page. It takes nothing: main finds out what
    // is missing and asks in a system dialog. A caller that tries to name a part
    // is refused here, it does not know what this does.
    cuStatusSetup: function () {
      if (arguments.length) return Promise.resolve({ ok: false, code: "bad-call", error: "setup takes no argument" });
      return ipcRenderer.invoke("cdb-cu-status:setup");
    },
    // The Cowork header icon's facts (device key, local VM): files only, cached.
    cuStatusIcon: function () {
      return ipcRenderer.invoke("cdb-cu-status:icon");
    },
    // Quick write on Wayland (issue #394): what differs on this desktop, shown
    // inside upstream's own Quick write settings section. Read-only, no argument.
    // RunSetup names an open setup step by its id; anything else stops here,
    // and main checks it again. No command string ever crosses this bridge.
    quickWriteStatus: function () {
      return ipcRenderer.invoke("cdb-quick-write:status");
    },
    quickWriteRecheck: function () {
      return ipcRenderer.invoke("cdb-quick-write:recheck");
    },
    quickWriteRunSetup: function (id) {
      if (typeof id !== "string" || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) {
        return Promise.resolve({ ok: false, error: "not a step id" });
      }
      return ipcRenderer.invoke("cdb-quick-write:run-setup", id);
    },
    // Anthropic's own Wayland Quick write before its rollout: on or off.
    quickWriteSetUpstream: function (on) {
      if (typeof on !== "boolean") return Promise.resolve({ ok: false, error: "on must be a boolean" });
      return ipcRenderer.invoke("cdb-quick-write:set-upstream", on);
    },
    // Which version provides Quick write on this desktop, from the next start on.
    quickWriteSetRoute: function (route) {
      if (route !== "extra" && route !== "anthropic") return Promise.resolve({ ok: false, error: "route must be \"extra\" or \"anthropic\"" });
      return ipcRenderer.invoke("cdb-quick-write:set-route", route);
    },
    // Navigate this view to upstream's settings; the page then opens the
    // Extra panel it was asked for. The route is fixed on the main side.
    extraOpenSettings: function () {
      return ipcRenderer.invoke("cdb-extra:open-settings");
    },

    // Open one of the files this package writes, or show it in the file manager.
    // The first argument is a fixed LOCATION NAME the main side resolves to a
    // path itself - a page-supplied path would be a way to have the desktop open
    // an arbitrary file.
    reveal: function (name, how) {
      return ipcRenderer.invoke("cdb-extra:reveal", String(name), String(how || "open"));
    },

    // Reset of one page or of all: the preview answers what is set and a token,
    // the reset takes the same page and that token, nothing else.
    resetPreview: function (kind) {
      if (!kindOk(kind)) return Promise.resolve({ ok: false, error: BAD_KIND });
      return ipcRenderer.invoke("cdb-extra:reset-preview", kind);
    },
    resetApply: function (kind, token) {
      if (!kindOk(kind)) return Promise.resolve({ ok: false, error: BAD_KIND });
      if (typeof token !== "string" || !/^[0-9a-f]{32}$/.test(token)) return Promise.resolve({ ok: false, error: "preview first" });
      return ipcRenderer.invoke("cdb-extra:reset", kind, token);
    },

    // Resolved config file paths, shown in both panels.
    paths: function () {
      return ipcRenderer.invoke("cdb-extra:paths");
    },

    // app.relaunch() + app.exit(0).
    appRelaunch: function () {
      return ipcRenderer.invoke("cdb-app:relaunch");
    },

    // One-line diagnostics into logs/claude-patches.log (deduped main-side).
    diag: function (message) {
      return ipcRenderer.invoke("cdb-extra:diag", String(message));
    }
  });
})();
