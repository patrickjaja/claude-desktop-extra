#!/usr/bin/env node
/*
 * test-quick-write-settings-icon.mjs - the rainbow "Extra" mark and panel in
 * upstream's Settings > Desktop app > Quick write section on Wayland (issue
 * #394): patches/linux/fix_quick_write_settings_icon.nim,
 * js/quick_write_settings_icon_{main,page}.js, and the cdb-quick-write:*
 * channels in js/extra_settings_main.js behind js/extra_settings_bridge.js.
 *
 * [bridge]  the REAL preload bridge into the REAL main handlers behind the REAL
 *           sender guard, with a fake adapter (globalThis.__cdbQuickWrite):
 *           absent, throwing, X11, each desktop, refusals, setup steps,
 *           recheck and Run (id only, tampered, unknown, run:false, twice,
 *           failing), foreign senders, win32.
 * [rollout] the switch for Anthropic's own Wayland route, through the REAL flag
 *           override layer (js/growthbook_overrides.js): off changes nothing, on
 *           equals the manual override, precedence, where it is not offered.
 * [route]   who provides Quick write, Anthropic or this package: the control on
 *           every desktop with a choice whatever the rollout says, what is saved,
 *           the .jsonc and environment locks, the hints, and the REAL adapter
 *           over the REAL setting from one start to the next.
 * [main]    where the page script is injected; the compiled patch is
 *           idempotent and refuses a stale injection.
 * [page]    headless Chromium, one iframe per scenario, on a DOM and fiber
 *           model of upstream's section (v19.39161.7, see
 *           baseline/QUICK_WRITE_SETTINGS_ANCHORS.md). The status answers the
 *           page gets are the ones [bridge] produced, so a field the main side
 *           renames or drops fails here.
 *
 * Usage: node scripts/tests/linux/test-quick-write-settings-icon.mjs [--keep]
 * Exit: 0 PASS, 1 FAIL, 3 SKIP (no chromium).
 */
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import { ROOT, Skip, findChromium, dumpDom, readProbe, reporter, runSuite } from "../lib/theme-engine-harness.mjs";

const KEEP = process.argv.includes("--keep");
const src = (f) => readFileSync(join(ROOT, "js", f), "utf8");
const PAGE_JS = src("quick_write_settings_icon_page.js");
const MAIN_JS = src("quick_write_settings_icon_main.js");
const BIN = join(ROOT, "patches/linux/fix_quick_write_settings_icon");
const nodeRequire = createRequire(import.meta.url);

// The real bridge wired to the real handlers. `qw` becomes the adapter global.
// `answer` is what the user clicks in the native question (1 = Run, 0 = Cancel).
function rig({ qw, platform = "linux", url = "https://claude.ai/settings/desktop", answer = 1, home, winState = {}, noParent = false, desktop, gb = false, files = null, env = {}, dir: keep = "", registered = null } = {}) {
  const dir = keep || mkdtempSync(join(tmpdir(), "cdb-qw-"));
  const handlers = {}, diags = [], calls = [], asked = [], waits = [];
  const sender = { getURL: () => url, isDestroyed: () => false };
  const win = { isDestroyed: () => false, isVisible: () => winState.hidden !== true, isMinimized: () => winState.minimized === true, contentView: { children: [{ webContents: {} }, { webContents: sender }] } };
  const electron = {
    app: { getPath: () => dir, on: () => {}, once: () => {}, whenReady: () => Promise.resolve(), getVersion: () => "0" },
    ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; }, removeHandler: () => {}, on: () => {} },
    // The main view is a WebContentsView: no window of its own, held by one.
    BrowserWindow: { fromWebContents: () => null, getAllWindows: () => [win] },
    dialog: { showMessageBox: async (...a) => { asked.push(a); if (noParent && a.length === 2) throw new Error("bad parent"); if (answer === "throw") throw new Error("x"); return { response: typeof answer === "function" ? await answer() : answer }; } }, webContents: { getAllWebContents: () => [] }, shell: {}, nativeTheme: { on: () => {} },
    // The keys Electron holds for the app: Quick Entry, Custom Shortcuts, dictation.
    globalShortcut: { isRegistered: (a) => (registered || []).includes(a) },
  };
  const sb = {
    require: (m) => (m === "electron" ? electron : nodeRequire(m)),
    process: { platform, env: { HOME: home || dir, ...(desktop && { XDG_CURRENT_DESKTOP: desktop }), ...env }, pid: process.pid, uptime: () => process.uptime(), getuid: () => 1000, versions: gb ? { ...process.versions, electron: "45.0.0" } : process.versions, once: () => {}, on: () => {}, resourcesPath: dir },
    console: { log() {}, warn() {}, error() {} }, setTimeout: (fn, ms) => { waits.push(ms); return setTimeout(fn, ms); }, clearTimeout, setImmediate, Buffer, URL,
  };
  sb.globalThis = sb;
  sb.__cdbDiag = (m) => diags.push(m);
  if (qw) sb.__cdbQuickWrite = Object.freeze(qw);
  const ctx = vm.createContext(sb);
  Object.defineProperty(sb, "__ctx", { value: ctx });
  // skip(ms) moves the module's clock: the rest between two runs of a step.
  const skip = vm.runInContext("(function () { var now = Date.now, off = 0; Date.now = function () { return now() + off; }; return function (ms) { off += ms; }; })()", ctx);
  for (const [name, text] of Object.entries(files || {})) writeFileSync(join(dir, name === "config" ? "claude_desktop_config.json" : "claude-desktop-extra." + name), text);
  if (gb) vm.runInContext(src("growthbook_overrides.js"), ctx);
  vm.runInContext(src("sender_guard.js"), ctx);
  if (registered) vm.runInContext(src("custom_shortcuts_main.js"), ctx);
  vm.runInContext(src("extra_settings_main.js"), ctx);
  let api = null;
  vm.runInNewContext(src("extra_settings_bridge.js"), vm.createContext({ console, require: () => ({
    contextBridge: { exposeInMainWorld: (_n, a) => { api = a; } },
    ipcRenderer: { invoke: async (ch, ...a) => { calls.push([ch, ...a]); return handlers[ch] ? handlers[ch]({ sender }, ...a) : { ok: false, error: "no handler " + ch }; } },
  }) }));
  if (!gb) rmSync(dir, { recursive: true, force: true });
  // A bridge without the methods answers an empty view: the checks below fail
  // one by one instead of the harness dying on the first.
  const raw = api, none = async () => ({ setup: [], problems: [], lines: [], marks: {}, help: "" });
  api = Object.assign({ quickWriteStatus: none, quickWriteRecheck: none, quickWriteRunSetup: none, quickWriteSetRoute: none }, raw);
  // `direct` skips the bridge: what a tampered preload could send.
  const direct = async (ch, ...a) => (handlers[ch] ? handlers[ch]({ sender }, ...a) : {});
  return { api, raw, direct, diags, calls, asked, win, skip, waits, dir, sb };
}
const plain = (v) => JSON.parse(JSON.stringify(v)); // what IPC delivers

const caps = (o) => Object.assign({ keys: "modifier", stray: true, swallow: true, clipboard: true, hud: "managed", hudOverFullscreen: true, window: true, field: true, notes: [] }, o);
const st = (o) => Object.assign({ provided: true, usable: true, wayland: true, backend: "wlroots-bridge", desktop: "sway", started: true, running: true, failed: false, reason: "",
  refused: {}, error: "", axLease: true, locked: false, caps: caps() }, o);
const KDE = { backend: "kwin-portal-bridge", desktop: "kde" };
const GNOME = { backend: "gnome-portal-bridge", desktop: "gnome" };
const CMD = "kwriteconfig6 --file kwinrc --group Xwayland --key XwaylandEavesdrops Modifiers && echo '<img src=x onerror=\"window.__xss=1\">'";
const NOTES = ["The keys reach Claude through XWayland.", "Letters typed with Right Shift do not cancel a recording.", "Paste asks once.", "Accessibility is switched on.", "Note five.", "Note six.", "Note seven."];
const STEPS = [{ id: "xwayland-keys", text: "Let Plasma pass modifier keys to X11 apps.", command: CMD, run: true },
  { id: "remote-interaction", text: "Turn on Allow Remote Interaction when asked.", run: false }];
const hold = (roles = {}, classes = { "right-modifier": "shared", function: "taken" }, confirm = false) => ({ classes, confirm, defaults: null, asking: false, paused: false,
  roles: Object.fromEntries(["dictate", "talk", "card"].map((r) => [r, { key: "right-control", source: confirm ? "desktop" : "dropdown", refused: "", code: "", ...roles[r] }])) });
// What the real helper says on niri 26.12 while its include line is missing, and with it.
const NIRI = JSON.parse(readFileSync(join(ROOT, "scripts/tests/linux/fixtures/quick-write-niri-ready.json"), "utf8")).caps;
const niri = (roles = {}, o = {}) => st({ desktop: "niri", caps: { ...NIRI, keys: "modifier", hud: "managed", setup: [], notes: [] }, ...o,
  holdKeys: { ...hold(Object.fromEntries(Object.entries(NIRI.holdKeys.defaults).map(([r, key]) => [r, { key, source: "desktop", ...roles[r] }])), NIRI.holdKeys.classes), defaults: NIRI.holdKeys.defaults } });
const CASES = {
  x11: st({ wayland: false, backend: "", running: false, caps: null }),
  bare: st({}),
  sway: st({ caps: caps({ hudOverFullscreen: false, stray: false, swallow: false, field: false, notes: ["Not above fullscreen apps."] }) }),
  kde: st({ ...KDE, caps: caps({ notes: NOTES.slice(0, 4) }) }),
  many: st({ ...KDE, caps: caps({ notes: NOTES }) }),
  // No hold key until the step is done: the section is shown for the step.
  blocked: st({ ...KDE, usable: false, running: false, reason: "this desktop cannot report a held key", caps: caps({ keys: "none", setup: STEPS.slice(0, 1) }) }),
  kdeStep: st({ ...KDE, caps: caps({ setup: STEPS, notes: NOTES.slice(0, 2) }) }),
  oneStep: st({ ...KDE, caps: caps({ setup: STEPS.slice(1) }) }),
  idle: st({ ...KDE, desktop: "", running: false, started: false, caps: null }),
  gnomeIdle: st({ ...GNOME, running: false, started: false, caps: null }),
  gnome: st({ ...GNOME, caps: caps({ keys: "chord", stray: false, swallow: false, hud: "host", notes: ["A note of the helper."] }) }),
  gnomeKeys: st({ ...GNOME, chosen: { dictate: { key: "F8", hold: true }, card: { key: "Ctrl+Alt+Q", hold: false }, talk: { key: "/home/x/F9\u202e", hold: true } }, refused: { talk: "no key is set in GNOME Settings" },
    caps: caps({ keys: "chord", hud: "host", notes: ["Hold F8 to dictate.", "GNOME keeps these keys, the key menus here have no effect."] }) }),
  gnomeAction: st({ ...GNOME, caps: caps({ keys: "chord", hud: "host", actions: [{ id: "gnome-choose-keys", text: "Change the Quick write keys.", run: true, for: ["keys"] }, { id: "with-command", text: "No.", run: true, command: "x" }, { id: "not-run", text: "No.", run: false }, { id: "Bad Id", text: "No.", run: true }, "x"] }) }),
  gnomeStarts: st({ ...GNOME, usable: null, running: false, offered: true, starting: "yes", caps: caps({ keys: "chord", hud: "host" }) }),
  gnomeAgain: st({ ...GNOME, usable: null, running: false, offered: true, starting: "again", caps: caps({ keys: "chord", hud: "host" }) }),
  // The square in GNOME's sharing symbol, as the helper reports it.
  gnomeFailed: st({ ...GNOME, error: "The clipboard from before the last text could not be put back.", caps: caps({ keys: "chord", hud: "host", paste: "failed", clipboard: false, setup: [{ id: "gnome-allow-paste", for: ["paste", "clipboard"], text: "Let Quick write ask GNOME for the keyboard again, the last try did not work.", run: true }] }) }),
  gnomeStopped: st({ ...GNOME, caps: caps({ keys: "chord", hud: "host", paste: "stopped", notes: ["You ended the sharing in GNOME's top bar, so nothing was typed. The next key press starts it again."] }) }),
  gnomeSame: st({ ...GNOME, chosen: { dictate: { key: "Ctrl+Alt+Q", hold: false }, talk: { key: "ALT+CTRL+q", hold: false }, card: { key: "F7", hold: true } }, caps: caps({ keys: "chord", hud: "host" }) }),
  gnomeNoX: st({ ...GNOME, usable: false, offered: true, xwayland: false, running: false, reason: "Quick write on GNOME needs XWayland, which is not there", caps: caps({ keys: "chord", hud: "host", setup: [{ id: "xwayland", text: "Install XWayland and log in again.", run: false, for: ["bar"] }] }) }),
  gnomeBar: st({ ...GNOME, usable: false, offered: true, temporary: true, running: false, reason: "the listening bar stopped 4 times in a row (signal SIGSEGV)", caps: caps({ keys: "chord", hud: "host" }) }),
  gnomeSaid: st({ ...GNOME, caps: caps({ keys: "chord", hud: "host", notes: ["Escape does not cancel a dictation here.", "These keys no longer reach your apps.", "The key menus here have no effect, the key menus here have no effect."] }) }),
  // Own hold keys (Settings > Extra > Custom Shortcuts).
  gnomeAsks: st({ ...GNOME, refused: { dictate: "GNOME is asking which keys to use", talk: "GNOME is asking which keys to use", card: "GNOME is asking which keys to use" }, holdKeys: hold({ dictate: { code: "pending" }, talk: { code: "pending" }, card: { code: "pending" } }, { function: "taken", chord: "toggle" }, true),
    caps: caps({ keys: "chord", hud: "host", actions: [{ id: "gnome-choose-keys", text: "Change the Quick write keys.", run: true, for: ["keys"] }] }) }),
  gnomeOwn: st({ ...GNOME, chosen: { dictate: { key: "F2", hold: true }, talk: { key: "F9", hold: true }, card: { key: "F7", hold: true } }, holdKeys: hold({ dictate: { source: "own", key: "f2" } }, { function: "taken" }, true), caps: caps({ keys: "chord", hud: "host" }) }),
  gnomeUnread: st({ ...GNOME, chosen: { dictate: { key: "F8", hold: true } }, holdKeys: hold({ dictate: { source: "desktop", key: "f8", code: "unchecked", text: "GNOME's own shortcuts could not be checked. If this key does nothing, one of them has it." } }, { function: "taken" }, true), caps: caps({ keys: "chord", hud: "host" }) }),
  ownKey: st({ holdKeys: hold({ dictate: { source: "own", key: "f8" }, talk: { source: "own", key: "f9" } }), refused: { talk: 'F9 is already used by your Hyprland configuration ("x" in the submap "resize")' } }),
  niriKeys: niri(),
  niriStep: niri({}, { usable: false, offered: true, running: false, reason: "this desktop cannot report a held key", caps: NIRI }),
  niriOwn: niri({ dictate: { source: "own", key: "right-control" } }),
  // Speak's default is the user's own key for Dictate; Quick write is off.
  niriClash: niri({ dictate: { source: "own", key: "f9" }, talk: { refused: "F9 is your own key for Dictate", code: "same-key" } }, { started: false, running: false }),
  wayfire: st({ desktop: "wayfire", holdKeys: hold({}, { "right-modifier": "alone-taken" }), caps: caps({ notes: ["Apps do not notice the key alone.", "Second."] }) }),
  refused: st({ ...KDE, refused: { card: "Right Alt is already used", bogus: "x" } }),
  error: st({ ...KDE, error: "the key watcher restarted" }),
  unavailable: st({ provided: false, usable: false, backend: "", desktop: "", running: false, reason: "Quick write has no support for this Wayland desktop (cosmic)", caps: null, supported: ["sway", "Hyprland", "KDE Plasma 6.6 or newer"] }),
  // A helper of ours on GNOME 51, which Anthropic's version does not support.
  gnome51: st({ ...GNOME, desktopKey: "gnome", gnomeVersion: "51.0", route: "extra", choice: false }),
  // GNOME since v19.56994.1: Anthropic's own version.
  upstream: st({ provided: false, upstream: true, usable: false, backend: "", desktop: "", running: false, reason: "Quick write on GNOME is Anthropic's own version, Claude Desktop Extra adds nothing to it", caps: null, supported: ["sway"] }),
  unlisted: st({ provided: false, usable: false, backend: "", desktop: "", running: false, reason: "", caps: null }),
  dead: st({ running: false, failed: true, reason: "wlroots-bridge failed 3 times (exit 1)" }),
  notnow: st({ running: false, usable: false, temporary: true, reason: "the Quick write keys cannot be set right now", caps: { keys: "none" }, refused: { dictate: "The desktop did not take the key." } }),
  nokeys: st({ usable: false, backend: "wlroots-bridge", desktop: "niri", running: false, caps: caps({ keys: "none" }) }),
};

await runSuite(async () => {
  const r = reporter("Quick write settings mark (Wayland)");
  const out = mkdtempSync(join(tmpdir(), "cdb-qw-icon-"));

  // -------------------------------------------------------------- [bridge]
  r.section("[bridge] status and recheck through the real bridge into the real handlers");
  const views = {};
  for (const [name, s] of Object.entries(CASES)) {
    const g = rig({ registered: /^gnome|^niri|^own/.test(name) ? [] : null, env: /^niri/.test(name) ? { XDG_RUNTIME_DIR: "/run/user/1000" } : {}, qw: { status: () => s, runSetup: async () => ({}) } });
    views[name] = plain(await g.api.quickWriteStatus());
  }
  const v = views;
  const said = (o) => [].concat(o.problems, o.help, o.lines);
  r.ok(v.x11.ok === true && v.x11.state === "x11" && v.x11.icon === false && !said(v.x11).length && !Object.keys(v.x11.marks).length, "X11: no icon, nothing to say");
  const INTRO = "Quick write on this desktop is provided by Claude Desktop Extra, not by Anthropic. Anthropic's version does not support this desktop, so there is nothing to choose.";
  r.ok(v.bare.state === "running" && v.bare.icon && !said(v.bare).length && v.bare.intro === INTRO && !v.bare.attention, "a helper with nothing to report: the mark, the constant line, no invented one");
  r.ok(Object.values(v).every((x) => x.icon === (x.intro === (x === v.gnome51 ? INTRO.replace("does not support this desktop", "supports GNOME Shell 46 to 50 and this is 51.0") : INTRO)) && (x.icon || [v.x11, v.unavailable, v.unlisted, v.upstream].includes(x))) && !v.unavailable.icon && !v.unlisted.icon && !v.unavailable.intro,
    "marked exactly where the adapter serves the session, with the constant line");
  r.ok(v.upstream.ok === true && v.upstream.state === "upstream" && !v.upstream.icon && !v.upstream.intro && !said(v.upstream).length && !v.upstream.recheck && !v.upstream.attention, "Anthropic's own version serves the desktop: no mark and nothing said", JSON.stringify(v.upstream));
  for (const p of [undefined, false, "yes", 1]) r.ok((await rig({ qw: { status: () => st({ provided: p }) } }).api.quickWriteStatus()).icon === false, "provided " + JSON.stringify(p) + ": no mark");
  r.ok(v.blocked.state === "idle" && v.blocked.icon && v.blocked.attention === "A step is needed on this desktop." && v.blocked.setup.length === 1 && v.blocked.recheck && !v.blocked.problems.length && !v.blocked.help.length,
    "usable:false with an open step: the step is the message, not an off reason", JSON.stringify(v.blocked));
  r.ok(v.sway.icon && JSON.stringify(v.sway.lines) === JSON.stringify(CASES.sway.caps.notes), "limits come from the helper's notes only, verbatim: no line is made from stray, swallow, field or hudOverFullscreen", JSON.stringify(v.sway.lines));
  r.ok(JSON.stringify(v.kde.lines) === JSON.stringify(CASES.kde.caps.notes) && v.kde.desktop === "KDE Plasma" && !v.kde.attention, "KDE: the notes and nothing else, axLease included in the status");
  r.ok(v.many.lines.length === 7, "all notes reach the page");
  r.ok(v.kdeStep.setup.length === 2 && v.kdeStep.setup[0].command === CMD && v.kdeStep.setup[0].run === true && v.kdeStep.setup[0].id === "xwayland-keys" && !("command" in v.kdeStep.setup[1]) && v.kdeStep.setup[1].run === false,
    "setup steps pass with id, run and the command byte for byte, and without a command");
  r.ok(v.idle.state === "idle" && v.idle.icon && v.idle.desktop === "KDE Plasma" && v.idle.lines.join() === "Further limits of this desktop appear here once Dictate anywhere is on.", "no helper yet: one line says so");
  r.ok(!Object.keys(v.gnomeIdle.marks).length && v.gnomeIdle.lines.length === 1, "GNOME before the helper runs: no claim about the keys");
  r.ok(["dictate", "talk", "card"].every((k) => v.gnome.marks[k] === "This menu has no effect here. To change it, open the Extra panel of this section.") && v.gnome.lines.length === 6 &&
    /^GNOME asks for the keys in a window of its own .*The three key menus below have no effect\.$/.test(v.gnome.lines[0]) && /^Escape cannot cancel a dictation on GNOME\. .*Cancel Quick write\.$/.test(v.gnome.lines[1]) && /no longer reaches your other apps\.$/.test(v.gnome.lines[2]) && v.gnome.lines[3] === "A note of the helper." && /^A card that asks something has the keyboard .*Click your app to type there again\.$/.test(v.gnome.lines[4]) && /window of its own, through XWayland\..*main one\.$/.test(v.gnome.lines[5]) && !v.gnome.attention, "GNOME: where the keys come from, the notes, the bar; three keys marked, no dot");
  r.ok(v.gnomeKeys.marks.dictate === "This menu has no effect here. Dictate is on F8 (hold it). To change it, open the Extra panel of this section." &&
    /Type is on Ctrl\+Alt\+Q \(press to start, press again to stop\)\./.test(v.gnomeKeys.marks.card) && v.gnomeKeys.marks.talk === "This key does not work here: no key is set in GNOME Settings.", "GNOME, keys set: each mark names the key in use and where to change it; a refused one says so", JSON.stringify(v.gnomeKeys.marks));
  r.ok(v.gnomeKeys.lines.length === 6 && v.gnomeKeys.lines[2] === "Hold F8 to dictate.", "... and the helper's sentence on the menus is not said twice", JSON.stringify(v.gnomeKeys.lines));
  r.ok(v.gnomeSaid.lines.length === 5 && !/Custom Shortcuts|other apps/.test(v.gnomeSaid.lines.join()), "... nor Escape and the taken keys, when the helper says them", JSON.stringify(v.gnomeSaid.lines));
  r.ok(JSON.stringify(v.gnomeAction.actions) === JSON.stringify([{ id: "gnome-choose-keys", text: "Change the Quick write keys", run: true }]) && !v.gnomeAction.setup.length && !v.gnomeAction.attention && !v.gnomeAction.recheck,
    "an action of the helper: a button, no step, no dot; a malformed one, one with a command or one that cannot run is dropped", JSON.stringify(v.gnomeAction.actions));
  r.ok(v.gnomeFailed.setup.length === 1 && v.gnomeFailed.setup[0].id === "gnome-allow-paste" && v.gnomeFailed.setup[0].run === true && v.gnomeFailed.state === "running" && v.gnomeFailed.attention === "A step is needed on this desktop." && v.gnomeFailed.problems.includes("Last problem: The clipboard from before the last text could not be put back."),
    "GNOME's portal failed: the step with Run, the last problem, Quick write is still on", JSON.stringify(v.gnomeFailed));
  r.ok(v.gnomeStopped.problems.join() === "You ended the sharing in GNOME's top bar, so nothing was typed. Quick write types again with the next key press." && !/ended the sharing/.test(v.gnomeStopped.lines.join()) && !v.gnomeStopped.setup.length && v.gnomeStopped.state === "running" && v.gnomeStopped.attention === "The last text was not typed.",
    "sharing ended in the top bar: one problem line, said once, no step, Quick write is still on", JSON.stringify(v.gnomeStopped));
  r.ok(v.gnomeSame.problems.length === 1 && /^Dictate and Speak are both on Ctrl\+Alt\+Q, so only one of them works\./.test(v.gnomeSame.problems[0]) && v.gnomeSame.attention === "A key does not work here." && v.gnomeSame.marks.dictate === v.gnomeSame.problems[0] && v.gnomeSame.marks.talk === v.gnomeSame.problems[0] && /Type is on F7/.test(v.gnomeSame.marks.card),
    "two modes on one key: a warning, however the key is written; the third is left alone", JSON.stringify([v.gnomeSame.problems, v.gnomeSame.marks]));
  {
    // The app's own keys: what Electron holds for Quick Entry, dictation and Custom Shortcuts.
    const on = async (registered) => plain(await rig({ registered, qw: { status: () => CASES.gnomeKeys } }).api.quickWriteStatus());
    const f8 = await on(["F8"]), q = await on(["Control+Alt+Q"]), no = await on(["Control+Alt+Space", "Alt+F8"]);
    r.ok(f8.problems.some((p) => /^Dictate is on F8, which another shortcut of Claude uses too, so only one of them works\./.test(p)) && q.problems.some((p) => /^Type is on Ctrl\+Alt\+Q, which/.test(p)) && !/another shortcut of Claude/.test(no.problems.join()), "a key another shortcut of Claude has: a warning; other keys: none", JSON.stringify([f8.problems, q.problems, no.problems]));
  }
  r.ok(v.gnomeStarts.state === "idle" && v.gnomeStarts.lines[0] === "Quick write is starting." && !v.gnomeStarts.problems.length && v.gnomeAgain.problems.join() === "The listening bar did not start. Claude is trying again, this can take a minute.", "the bar is starting, or does not come: said", JSON.stringify([v.gnomeStarts.lines[0], v.gnomeAgain.problems]));
  r.ok(v.gnomeNoX.setup.length === 1 && v.gnomeNoX.setup[0].run === false && v.gnomeNoX.attention === "A step is needed on this desktop." && !v.gnomeNoX.problems.length, "GNOME without XWayland: a step", JSON.stringify(v.gnomeNoX));
  r.ok(v.gnomeBar.problems.join() === "Quick write is off: the listening bar stopped 4 times in a row (signal SIGSEGV)." && v.gnomeBar.recheck && /Check again tries it now\.$/.test(v.gnomeBar.help[0]) && v.gnomeBar.attention === "Quick write is off here.", "the bar was given up: why, and what brings it back", JSON.stringify(v.gnomeBar));
  r.ok(Object.keys(v.refused.marks).join() === "card" && /Right Alt is already used\.$/.test(v.refused.marks.card) && v.refused.problems.join() === "Type key does not work: Right Alt is already used.", "a refused key marks only its row");
  r.ok(v.error.problems.join() === "Last problem: the key watcher restarted.", "the last error is shown");
  r.ok(v.unavailable.state === "unavailable" && !v.unavailable.recheck && v.unavailable.problems[0] === "Quick write has no support for this Wayland desktop (cosmic)." &&
    v.unavailable.help[0] === "Claude Desktop Extra serves it on sway, Hyprland and KDE Plasma 6.6 or newer, and in X11 sessions." && /--diagnose$/.test(v.unavailable.help[1]), "unsupported desktop: the reason, the adapter's own list, the report command", JSON.stringify(v.unavailable.help));
  r.ok(v.unlisted.help.length === 1 && !/serves it on/.test(JSON.stringify(v.unlisted)), "without that list no desktop is claimed to work");
  r.ok(v.dead.state === "unavailable" && v.dead.recheck && /^Quick write is off: wlroots-bridge failed/.test(v.dead.problems[0]) && /off and on again/.test(v.dead.help[0]) && !v.dead.lines.length, "a helper that gave up: the reason and what to do");
  r.ok(v.notnow.state === "unavailable" && v.notnow.recheck && v.notnow.problems[0] === "Quick write is off: the Quick write keys cannot be set right now." && /tries again when you open these settings/.test(v.notnow.help[0]) &&
    !/serves it on/.test(JSON.stringify(v.notnow)) && /did not take the key/.test(v.notnow.marks.dictate), "keys refused for now: the reason, that it is tried again, no list of other desktops", JSON.stringify(v.notnow));
  r.ok(v.nokeys.state === "unavailable" && /held key/.test(v.nokeys.problems[0]), "no hold key: unavailable");
  r.ok(v.niriKeys.marks.dictate.startsWith("F8 is used instead of this one here. Off still turns the mode off.") && v.niriKeys.resets.length === 0 && !v.niriKeys.problems.length,
    "niri's own function keys are marked beside the menus", v.niriKeys.marks);
  r.ok(v.niriStep.setup.length === 1 && v.niriStep.setup[0].text === NIRI.setup[0].text && v.niriStep.setup[0].text.includes('include optional=true "/run/user/1000/claude-quick-write/niri.kdl"') && v.niriStep.setup[0].command === NIRI.setup[0].command && !v.niriStep.setup[0].run && !v.niriStep.problems.length,
    "niri, the include line is missing: the step shows the line with its whole path", JSON.stringify(v.niriStep.setup));
  {
    const text = 'Add "/run/user/1000/claude-quick-write/niri.kdl", not /run/user/1000/claude-quick-write/../bus, /run/user/1000/claude-quick-write//srv/bob/secret, /run/user/1000/x/y.kdl or /home/ann/a/b.kdl.';
    const at = async (XDG_RUNTIME_DIR) => (await rig({ home: "/home/ann", env: { XDG_RUNTIME_DIR }, qw: { status: () => st({ desktop: "niri", caps: caps({ setup: [{ id: "a", text }] }) }) } }).api.quickWriteStatus()).setup[0].text;
    r.ok(await at("/run/user/1000") === 'Add "/run/user/1000/claude-quick-write/niri.kdl", not bus, secret, y.kdl or ~/a/b.kdl.' && await at("/run/user/1000/") === await at("/run/user/1000"), "... no other path is kept", await at("/run/user/1000"));
    for (const d of [undefined, "", "/", "run/user/1000", "/run/user/2"]) r.ok(await at(d) === 'Add "niri.kdl", not bus, secret, y.kdl or ~/a/b.kdl.', "... none with XDG_RUNTIME_DIR " + JSON.stringify(d), await at(d));
  }
  r.ok(v.niriOwn.marks.dictate === "Your own key Right Ctrl is used instead of this one. Off still turns the mode off." && v.niriOwn.resets.join() === "dictate" && JSON.stringify(v.niriOwn.resetKeys) === '{"dictate":"F8"}' && !Object.keys(v.ownKey.resetKeys).length,
    "niri, an own key: without it the helper's key counts, and it is named", JSON.stringify([v.niriOwn.marks, v.niriOwn.resetKeys]));
  r.ok(v.niriClash.marks.talk === "This key does not work here: F9 is your own key for Dictate." && v.niriClash.problems.join() === "Speak key does not work: F9 is your own key for Dictate." && /^F7 is used/.test(v.niriClash.marks.card), "niri, a default that is an own key of another mode: the mark names the key, also with Quick write off", JSON.stringify(v.niriClash));
  {
    // Another shortcut of Claude's on a default key, in the real settings files.
    const files = { json: JSON.stringify({ customShortcuts: { enabled: true, bindings: { cancelQuickWrite: { accelerator: "F8", scope: "global" } } } }), config: JSON.stringify({ preferences: { quickEntryShortcut: { accelerator: "F7" } } }) };
    const g = rig({ registered: [], gb: true, files, qw: { status: () => niri() } }), x = plain(await g.api.quickWriteStatus());
    const y = plain(await rig({ registered: [], gb: true, files, qw: { status: () => niri({}, { started: false, running: false }) } }).api.quickWriteStatus());
    r.ok(x.problems.join("|") === "Dictate is on F8, which Cancel Quick write uses too, so only one of them works. Change one of the two.|Type is on F7, which Claude itself (Quick Entry or dictation) uses too, so only one of them works. Change one of the two." && x.marks.dictate === x.problems[0] && /^F9 is used/.test(x.marks.talk) && x.attention === "A key does not work here.",
      "niri, another shortcut of Claude has a default key: a problem line, the mark and the dot", JSON.stringify([x.problems, x.marks]));
    r.ok(!y.problems.length && !y.attention, "... nothing while Quick write is off", JSON.stringify(y.problems));
  }
  r.ok(v.ownKey.marks.dictate === "Your own key F8 is used instead of this one. Off still turns the mode off." && v.ownKey.marks.talk === 'This key does not work here: F9 is already used by your Hyprland configuration ("x" in the submap "resize").'  && !v.ownKey.marks.card && v.ownKey.keysPage === true && v.ownKey.resets.join() === "dictate,talk",
    "own keys: the menu's star names the key that counts, a refused one says so, both can be given up", JSON.stringify([v.ownKey.marks, v.ownKey.resets]));
  r.ok(v.gnomeAsks.problems.join() === "GNOME has not given Quick write its keys yet, so none of them works. If it has a window open that asks for them, answer it." && v.gnomeAsks.attention === "Waiting for GNOME to set the keys." && !v.gnomeAsks.actions.length && v.gnomeAsks.keysPage && !Object.keys(v.gnomeAsks.marks).length, "GNOME asks: said once, not as three broken keys; the helper's own button gives way to the page", JSON.stringify(v.gnomeAsks));
  r.ok(v.gnomeOwn.marks.dictate === "Only Off has an effect in this menu here. Dictate is on F2 (hold it). To change it, open Settings > Extra > Custom Shortcuts." && !v.gnomeOwn.resets.length, "GNOME: where to change a key, nothing to give up for a menu that does not count", JSON.stringify(v.gnomeOwn.marks));
  r.ok(v.gnomeUnread.marks.dictate === "Only Off has an effect in this menu here. Dictate is on F8 (hold it). GNOME's own shortcuts could not be checked. If this key does nothing, one of them has it. To change it, open Settings > Extra > Custom Shortcuts." && !v.gnomeUnread.problems.length, "GNOME's shortcuts could not be read: the mark says so, it is no problem line", v.gnomeUnread.marks.dictate);
  r.ok(v.wayfire.desktop === "Wayfire" && v.wayfire.lines.join("|") === "Apps do not notice the key alone.|If you need one of these keys on its own, set another key for every mode that uses it, in Settings > Extra > Custom Shortcuts. Right Ctrl is used by Dictate and by Speak unless you changed them.|Second.", "Umbriel, Wayfire: the way out right after the limit", JSON.stringify(v.wayfire.lines));
  r.ok(v.sway.keysPage === false && !v.sway.resets.length, "a helper without own keys: no button");
  const dots = Object.keys(v).filter((k) => v[k].attention).sort().join();
  r.ok(dots === "blocked,dead,gnomeAsks,gnomeBar,gnomeFailed,gnomeKeys,gnomeNoX,gnomeSame,gnomeStopped,kdeStep,niriClash,niriStep,nokeys,notnow,oneStep,ownKey,refused,unavailable,unlisted" && v.kdeStep.attention === "A step is needed on this desktop." && v.refused.attention === "A key does not work here." && v.dead.attention === "Quick write is off here.",
    "the attention reason: an open step, a refused key, off - and nothing else", dots);
  r.ok(Object.values(v).every((x) => !/\u2014|\bI\b/.test(JSON.stringify([said(x), x.marks, x.attention]))), "no em dash and no \"I\" in any sentence");
  const absent = rig();
  r.ok((await absent.api.quickWriteStatus()).state === "absent" && (await absent.api.quickWriteStatus()).icon === false, "without the adapter: absent, no icon");
  for (const [bad, want] of [[() => null, "absent"], [() => "x", "absent"], [() => ({}), "unknown"], [() => ({ wayland: "yes", backend: {} }), "unknown"]]) {
    const a = await rig({ qw: { status: bad } }).api.quickWriteStatus();
    r.ok(a.ok === true && a.state === want && a.icon === false, "a malformed status (" + JSON.stringify(bad()) + ") is " + want);
  }
  r.ok((await rig({ qw: { status: () => { throw new Error("boom"); } } }).api.quickWriteStatus()).ok === false, "a throwing adapter answers ok:false");
  const odd = await rig({ qw: { status: () => st({ caps: caps({ notes: "no", setup: [null, {}, { text: 3 }, { text: "ok", command: "x".repeat(2001) }] }) }) } }).api.quickWriteStatus();
  r.ok(odd.setup.length === 1 && odd.setup[0].text === "ok" && !("command" in odd.setup[0]), "malformed steps are dropped; an over-long command is not offered cut");
  // M1: read from the raw step - a command that cannot be shown takes Run away.
  for (const [why, command] of [["2001 characters", "x".repeat(2001)], ["an array", ["pkexec", "x"]], ["an object", { a: 1 }], ["a number", 5], ["null", null], ["blank", " "], ["empty", ""],
    ["a newline", "true\nreboot"], ["an escape character", "true \u001b[2K"], ["a bidi override", "true \u202egnp"], ["a zero-width space", "tr\u200bue"], ["a home path", "cat /home/ann/x"],
    ["a soft hyphen", "tr\u00adue"], ["a zero-width joiner", "tr\u200due"], ["a Hangul filler", "true \u3164"], ["a no-break space", "true\u00a0x"], ["a tag character", "true\u{e0041}"]]) {
    const seen = [];
    const g = rig({ home: "/home/ann", qw: { status: () => st({ caps: caps({ setup: [{ id: "s1", text: "t", run: true, command }] }) }), runSetup: async (id) => { seen.push(id); return { done: true }; } } });
    const step = (await g.api.quickWriteStatus()).setup[0], a = await g.direct("cdb-quick-write:run-setup", "s1");
    r.ok(step && step.run === false && !("command" in step) && a.ok === false && !seen.length && !g.asked.length, "a run:true step whose command is " + why + ": no Run, no command, not runnable by a direct call");
  }
  {
    const g = rig({ qw: { status: () => st({ caps: caps({ setup: [{ id: "s1", text: "first", run: true, command: "one" }, { id: "s1", text: "second", run: true, command: "two" }] }) }), runSetup: async () => ({}) } });
    r.ok((await g.api.quickWriteStatus()).setup.map((x) => x.text).join() === "first", "two steps with one id: only the first is there");
  }
  // S3: no path of this machine reaches the remote page.
  {
    const P = "/home/ann/.local/lib/claude/wlroots-bridge";
    const bad = st({ provided: true, reason: "could not run: spawn " + P + " ENOENT", running: false, error: "cannot read /home/ann/.config/sway/config: denied (/usr/lib/claude-desktop/resources/x11-bridge)",
      refused: { card: "bound in /home/ann/.config/sway/config", talk: "see file:///home/ann-2/secret/a.conf" }, supported: ["sway in /home/ann"],
      caps: caps({ notes: ["Note /home/ann/n/ote."], setup: [{ id: "s1", text: "Edit /home/ann/.config/sway/config.", run: false, command: "nano ~/.config/sway/config" }] }) });
    const g = rig({ home: "/home/ann", qw: { status: () => bad, recheck: async () => { throw new Error("spawn " + P); } } });
    const a = plain(await g.api.quickWriteStatus()), text = JSON.stringify(a);
    r.ok(!/\/home|\bann\b|\/usr/.test(text) && /spawn ~\/\.local\/lib\/claude\/wlroots-bridge ENOENT/.test(text) && /~\/\.config\/sway\/config: denied \(x11-bridge\)/.test(text) && /see a\.conf/.test(text),
      "a home path in reason, error, refused, a step and its text becomes ~, other paths their name", text);
    r.ok(/^nano ~/.test(a.setup[0].command), "a command written with ~ stays as it is");
    const run = rig({ home: "/home/ann", qw: { status: () => st({ caps: caps({ notes: ["Note /home/ann/n/ote."] }) }) } });
    r.ok((await run.api.quickWriteStatus()).lines.join() === "Note ~/n/ote.", "and in a note");
    r.ok((await g.api.quickWriteRecheck()).error === "spawn ~/.local/lib/claude/wlroots-bridge", "and in the error of a failing check");
    const t = rig({ home: "/home/ann", qw: { status: () => { throw new Error("spawn " + P); } } });
    r.ok((await t.api.quickWriteStatus()).error === "spawn ~/.local/lib/claude/wlroots-bridge", "and in the error of a throwing status");
    const m = rig({ home: "/home/ann", qw: { status: () => CASES.kdeStep, runSetup: async () => ({ done: false, message: "cannot write /home/ann/.config/kwinrc" }) } });
    r.ok((await m.api.quickWriteRunSetup("xwayland-keys")).message === "cannot write ~/.config/kwinrc", "and in the message after Run");
    const u = rig({ qw: { status: () => st({ caps: caps({ notes: ["See https://example.org/a/b, use Ctrl/Shift and \u202eleft\u0007."] }) }) } });
    r.ok(/https:\/\/example\.org\/a\/b, use Ctrl\/Shift/.test((await u.api.quickWriteStatus()).lines[0]) && !/[\u202e\u0007]/.test((await u.api.quickWriteStatus()).lines[0]),
      "links and slashes in words are left alone; hidden characters go");
  }
  {
    const g = rig({ home: "/var/home/ann", qw: { status: () => st({ caps: caps({ notes: ["In /home/ann/a and /var/home/ann/b."], setup: [{ id: "s1", text: "t", run: true, command: "cat /home/ann/x" }] }) }), runSetup: async () => ({}) } });
    const a = await g.api.quickWriteStatus();
    r.ok(a.lines.join() === "In ~/a and ~/b." && a.setup[0].run === false && !("command" in a.setup[0]), "a home under /var/home: its /home spelling counts as home too", JSON.stringify(a));
  }
  {
    // X11: no channel reaches the adapter, whatever its status carries.
    const did = [], x = st({ wayland: false, caps: caps({ setup: STEPS }) });
    const g = rig({ qw: { status: () => x, recheck: async () => { did.push("recheck"); return x; }, runSetup: async () => { did.push("run"); return {}; } } });
    const a = await g.api.quickWriteRecheck(), b = await g.direct("cdb-quick-write:run-setup", "xwayland-keys");
    r.ok(!did.length && !g.asked.length && a.state === "x11" && a.icon === false && b.ok === false, "X11: check again and Run do nothing", JSON.stringify(did));
  }
  {
    // The adapter's longest path is about 145 s (helper start, activate, the 120 s step).
    const g = rig({ qw: { status: () => CASES.kdeStep, recheck: async () => CASES.kde, runSetup: async () => ({ done: true }) } });
    g.waits.length = 0; await g.api.quickWriteRecheck(); const look = Math.max(...g.waits);
    g.waits.length = 0; await g.api.quickWriteRunSetup("xwayland-keys"); const run = Math.max(...g.waits);
    r.ok(look >= 20000 && run >= 180000, "main waits longer than the adapter can take, so its message arrives", look + "/" + run);
  }
  for (const [why, step] of [["a bad id", { id: "Bad Id", text: "t", run: true }], ["no id", { text: "t", run: true }], ["run not true", { id: "a", text: "t", run: "yes" }]])
    r.ok((await rig({ qw: { status: () => st({ caps: caps({ setup: [step] }) }), runSetup: async () => ({}) } }).api.quickWriteStatus()).setup[0]?.run === false, "a step with " + why + " cannot be run");
  const g1 = rig({ qw: { status: () => CASES.sway } });
  await g1.api.quickWriteStatus("x", { a: 1 }); await g1.api.quickWriteRecheck("rm -rf /");
  r.ok(JSON.stringify(g1.calls) === '[["cdb-quick-write:status"],["cdb-quick-write:recheck"]]', "fixed channels, page arguments dropped", JSON.stringify(g1.calls));
  r.ok((await g1.api.quickWriteRecheck()).rechecked === false, "recheck without support in the adapter: the current state, rechecked:false");
  let n = 0;
  const g2 = rig({ qw: { status: () => CASES.kdeStep, recheck: async () => { n++; return CASES.kde; } } });
  const both = await Promise.all([g2.api.quickWriteRecheck(), g2.api.quickWriteRecheck()]);
  r.ok(n === 1 && both[0].rechecked === true && both[0].setup.length === 0 && g2.diags.some((d) => d.startsWith("[quick-write] settings: check again")), "recheck returns the fresh view, one at a time, and logs a line");
  views.recheckDone = plain(both[0]);
  const g3 = rig({ qw: { status: () => CASES.kdeStep, recheck: async () => { throw new Error("no"); } } });
  r.ok((await g3.api.quickWriteRecheck()).ok === false, "a failing recheck answers ok:false");
  // --- Run: the id and nothing else
  const ran = [];
  let release = null;
  const gr = rig({ qw: { status: () => CASES.kdeStep, runSetup: (...a) => { ran.push(a); return new Promise((res) => { release = res; }); } } });
  for (const bad of [CMD, "rm -rf /", "", "../x", "XWAYLAND-KEYS", "a".repeat(65), { id: "xwayland-keys" }, ["xwayland-keys"], undefined, null]) {
    const a = await gr.api.quickWriteRunSetup(bad), b = await gr.direct("cdb-quick-write:run-setup", bad);
    r.ok(a.ok === false && b.ok === false && !gr.calls.length && !ran.length, "Run with " + JSON.stringify(bad === undefined ? "undefined" : bad).slice(0, 40) + ": refused at the bridge and at the handler");
  }
  r.ok((await gr.api.quickWriteRunSetup("unknown-step")).error === "no such step" && !ran.length, "an unknown id is refused by the handler");
  r.ok((await gr.api.quickWriteRunSetup("remote-interaction")).error === "no such step" && !ran.length, "a step with run:false is refused");
  gr.calls.length = 0;
  const first = gr.api.quickWriteRunSetup("xwayland-keys", CMD, { command: CMD });
  await new Promise((res) => setTimeout(res, 20));
  const [askedWin, q] = gr.asked[0] || [];
  r.ok(gr.asked.length === 1 && askedWin === gr.win && q.message === STEPS[0].text && q.detail.includes("\n\n" + CMD + "\n\n") && q.buttons.join() === "Cancel,Run" && q.defaultId === 0 && q.cancelId === 0,
    "a bare call, no click anywhere: the native question comes first, on the sender's window, with the step and the exact command; Cancel is the default", JSON.stringify(q));
  const second = await gr.api.quickWriteRunSetup("xwayland-keys");
  r.ok(second.ok === false && /already running/.test(second.error) && ran.length === 1, "a second Run while one is going is refused");
  if (release) release({ done: true, message: "Plasma now passes the keys on.", status: CASES.kde });
  views.runDone = plain(await first);
  r.ok(JSON.stringify(gr.calls[0]) === '["cdb-quick-write:run-setup","xwayland-keys"]' && JSON.stringify(ran[0]) === '["xwayland-keys"]', "only the id crosses the bridge and reaches the adapter", JSON.stringify([gr.calls[0], ran[0]]));
  r.ok(views.runDone.ok && views.runDone.done === true && views.runDone.message === "Plasma now passes the keys on." && !views.runDone.setup.length, "it answers done, the message and the fresh view");
  const gf = rig({ qw: { status: () => CASES.kdeStep, runSetup: async () => ({ done: false, message: "The prompt was cancelled.", status: CASES.kdeStep }) } });
  views.runFailed = plain(await gf.api.quickWriteRunSetup("xwayland-keys"));
  r.ok(views.runFailed.ok && views.runFailed.done === false && views.runFailed.setup.length === 2, "not done: the step is still there, with the message");
  const gt = rig({ qw: { status: () => CASES.kdeStep, runSetup: () => { throw new Error("boom"); } } });
  r.ok((await gt.api.quickWriteRunSetup("xwayland-keys")).ok === false && (gt.skip(6000), await gt.api.quickWriteRunSetup("xwayland-keys")).error === "boom", "a failing adapter answers ok:false and does not block the next try");
  // --- the native question
  for (const answer of [0, "throw", null]) {
    const seen = [];
    const g = rig({ qw: { status: () => CASES.kdeStep, runSetup: async (id) => { seen.push(id); return { done: true }; } }, answer });
    const a = plain(await g.api.quickWriteRunSetup("xwayland-keys"));
    r.ok(a.ok && a.done === false && a.message === "" && a.setup.length === 2 && !seen.length && g.asked.length === (answer === "throw" ? 2 : 1), "question answered with " + JSON.stringify(answer) + ": nothing reaches the adapter, the step stays");
    if (answer === 0) views.runCancelled = a;
  }
  {
    const seen = [];
    // M2: a step without a command is confirmed like any other.
    const one = st({ ...KDE, caps: caps({ setup: [{ id: "consent", text: "Allow Claude to paste.", run: true }] }) });
    let answer = 0;
    const g = rig({ qw: { status: () => one, runSetup: async (id) => { seen.push(id); return { done: false, message: "", status: one }; } }, answer: () => answer });
    const no = await g.api.quickWriteRunSetup("consent");
    r.ok(no.done === false && no.cancelled === true && !seen.length && g.asked.length === 1 && g.asked[0][1].message === "Allow Claude to paste." && g.asked[0][1].detail === "Your desktop will open a window of its own for this.",
      "a step without a command: the question comes too, and a no runs nothing", JSON.stringify(g.asked[0]));
    const rest = await g.api.quickWriteRunSetup("consent");
    r.ok(rest.ok && rest.done === false && rest.cancelled === true && rest.resting === true && g.asked.length === 1, "right after it: refused without a question");
    views.runResting = Object.assign(plain(rest), { setup: views.kdeStep.setup });
    g.skip(4000); await g.api.quickWriteRunSetup("consent");
    r.ok(g.asked.length === 1, "still so after 4 s");
    g.skip(1500); answer = 1; await g.api.quickWriteRunSetup("consent");
    r.ok(g.asked.length === 2 && seen.join() === "consent", "after 5 s it is asked again, and Run runs it once");
    await g.api.quickWriteRunSetup("consent");
    r.ok(g.asked.length === 2 && seen.length === 1, "a finished run rests as well");
  }
  for (const how of ["one after the other", "at once"]) for (const step of [{ id: "s", text: "t", run: true }, { id: "s", text: "t", run: true, command: "true" }]) {
    let ran = 0;
    const s1 = st({ caps: caps({ setup: [step] }) });
    const g = rig({ qw: { status: () => s1, runSetup: async () => { ran++; return { done: true }; } }, answer: 0 });
    const all = [];
    for (let i = 0; i < 50; i++) { const p = g.api.quickWriteRunSetup("s"); if (how === "at once") all.push(p); else await p; }
    await Promise.all(all);
    r.ok(g.asked.length === 1 && ran === 0, "50 direct calls " + how + (step.command ? ", with" : ", without") + " a command: one question, no run", g.asked.length + "/" + ran);
  }
  {
    // S7: the shared question helper.
    for (const winState of [{ hidden: true }, { minimized: true }]) {
      let ran = 0;
      const g = rig({ qw: { status: () => CASES.kdeStep, runSetup: async () => { ran++; return { done: true }; } }, winState });
      const a = await g.api.quickWriteRunSetup("xwayland-keys");
      r.ok(a.cancelled === true && !g.asked.length && !ran, "window " + Object.keys(winState)[0] + ": a no at once, no question that hangs there");
      delete winState.hidden; delete winState.minimized; g.skip(6000);
      r.ok((await g.api.quickWriteRunSetup("xwayland-keys")).done === true && ran === 1, "and Run works once it is back");
    }
    let ran = 0;
    const g = rig({ qw: { status: () => CASES.kdeStep, runSetup: async () => { ran++; return { done: true }; } }, noParent: true });
    r.ok((await g.api.quickWriteRunSetup("xwayland-keys")).done === true && ran === 1 && g.asked.map((a) => a.length).join() === "2,1", "a window that refuses the question: asked once more without a parent");
  }
  {
    let cur = CASES.kdeStep, seen = 0;
    const g = rig({ qw: { status: () => cur, runSetup: async () => { seen++; return { done: true }; } }, answer: () => { cur = CASES.kde; return 1; } });
    const a = await g.api.quickWriteRunSetup("xwayland-keys");
    r.ok(a.done === false && seen === 0, "a step that closed while the question was open is not run");
    let click = null;
    const h = rig({ qw: { status: () => CASES.kdeStep, runSetup: async () => ({ done: true }) }, answer: () => new Promise((res) => { click = res; }) });
    const p1 = h.api.quickWriteRunSetup("xwayland-keys"); await new Promise((res) => setTimeout(res, 20));
    r.ok((await h.api.quickWriteRunSetup("xwayland-keys")).ok === false && h.asked.length === 1, "a second call while the question is open opens no second one");
    if (click) click(0);
    await p1;
  }
  const old = rig({ qw: { status: () => CASES.kdeStep } });
  r.ok((await old.api.quickWriteStatus()).setup.every((x) => x.run === false) && (await old.api.quickWriteRunSetup("xwayland-keys")).ok === false, "an adapter without runSetup: no step can be run");
  r.ok((await rig({ qw: { status: () => CASES.kdeStep, runSetup: async () => ({ done: true }) }, url: "https://evil.example/" }).api.quickWriteRunSetup("xwayland-keys")).error === "rejected: unrecognized sender", "Run from a foreign sender is rejected");
  for (const url of ["https://evil.example/", "https://claude.ai.evil.com/", "http://claude.ai/"])
    r.ok((await rig({ qw: { status: () => CASES.kde }, url }).api.quickWriteStatus()).ok === false, "rejected sender " + url);
  r.ok(/Linux only/.test((await rig({ qw: { status: () => CASES.kde }, platform: "win32" }).api.quickWriteStatus()).error), "win32: a plain refusal");

  // ------------------------------------------------------------- [rollout]
  r.section("[rollout] the switch for Anthropic's own Wayland version, off by default");
  {
    const FLAG = "3834698282", SERVED = { [FLAG]: { on: false, value: false, source: "defaultValue" }, 111: { on: true, value: 1 } };
    const served = (on) => ({ ...SERVED, [FLAG]: { on, value: on, source: "force" } });
    const json = (g) => { try { return JSON.parse(readFileSync(join(g.dir, "claude-desktop-extra.json"), "utf8")); } catch { return null; } };
    const drop = [];
    // One app run: the flags are read (`map`; null = not yet) as upstream's store does.
    const app = (o = {}, map = SERVED) => {
      const g = rig({ gb: true, desktop: "ubuntu:GNOME", qw: { status: () => o.st || CASES.upstream }, ...o });
      drop.push(g.dir);
      g.load = (m) => g.sb.__cdbApplyGbOverrides(m);
      if (map) g.flags = g.load(map);
      return g;
    };
    const look = async (g) => plain(await g.api.quickWriteStatus());
    const brief = (x) => x.rollout ? [x.rollout.on, x.rollout.locked, x.rollout.running, x.rollout.pending] : null;
    const same = (a, b, what) => r.ok(JSON.stringify(a) === JSON.stringify(b), what, JSON.stringify(a));

    let g = app(), a = await look(g);
    same([g.flags[FLAG] === SERVED[FLAG], json(g)], [true, null], "off, the default: the app gets Anthropic's own answer for the flag, the very object, and nothing is saved");
    same([a.state, a.icon, a.desktop, a.attention, a.setup.length, a.recheck, brief(a)], ["upstream", true, "GNOME", "", 0, false, [false, false, false, false]], "GNOME, not rolled out: the mark and the switch, off, no dot");
    r.ok(/Anthropic's own/.test(a.intro) && /not released it for everybody/.test(a.intro) && /Shell 46 to 50/.test(a.lines.join()) && /Log out and in once/.test(a.lines.join()) && /Restart Claude/.test(a.lines.join()) && /claude-desktop-extra\.json,/.test(a.lines.join()),
      "it says whose code it is, that it is not released, the versions, the extension, the login, the restart and where it is saved");
    const REMOVE = "gnome-extensions uninstall dictation+local@claude.com";
    r.ok(a.lines.length === 4 && a.lines[3].includes("does not remove the GNOME Shell extension; this command does: " + REMOVE + ". ") && readFileSync(join(ROOT, "docs/quick-write.md"), "utf8").includes("`" + REMOVE + "`"),
      "it says that off leaves the extension installed, with the command the docs give", a.lines[3]);
    r.ok(a.rollout.off === "Quick write is off: Anthropic has not switched its version on for this account." && a.own === a.rollout.off && !("route" in a) && /does not run here, so there is nothing to choose\.$/.test(a.intro), "... why Quick write is off, and that there is nothing to choose", JSON.stringify([a.rollout.off, a.own, a.intro]));
    views.rolloutOff = a;
    a = plain(await g.api.quickWriteSetUpstream(true));
    same([brief(a), json(g)], [[true, false, false, true], { growthbookOverrides: { [FLAG]: true } }], "on: saved as the flag's override, not applied yet in the running app");
    views.rolloutPending = a;
    const on = g.load(SERVED);
    const manual = app({ files: { json: JSON.stringify({ growthbookOverrides: { [FLAG]: true } }) } });
    same([on[FLAG], on[111] === SERVED[111]], [manual.flags[FLAG], true], "the next flag read has it on, equal to the manual override, and no other flag moved");
    same(on[FLAG].on, true, "the flag is on");
    a = await look(g);
    same(brief(a), [true, false, true, false], "applied: nothing pending");
    views.rolloutOn = a;
    a = plain(await g.api.quickWriteSetUpstream(false));
    same([brief(a), json(g)], [[false, false, true, true], {}], "off again: the entry is gone, pending until the next flag read");
    r.ok(g.load(SERVED)[FLAG] === SERVED[FLAG], "and the app gets Anthropic's own answer again");
    r.ok(g.diags.some((d) => /switched on$/.test(d)) && g.diags.some((d) => /switched off/.test(d)), "both changes are in the log");

    g = app({ files: { json: JSON.stringify({ activeTheme: "x", growthbookOverrides: { 5: true } }) } });
    await g.api.quickWriteSetUpstream(true); await g.api.quickWriteSetUpstream(false);
    same(json(g), { activeTheme: "x", growthbookOverrides: { 5: true } }, "other settings and overrides survive on and off");

    same(brief(await look(manual)), [true, false, true, false], "an override made under Settings > Extra > Anthropic shows as on");
    g = app({ files: { json: JSON.stringify({ growthbookOverrides: { [FLAG]: false } }) } }, served(true));
    a = await look(g);
    r.ok(JSON.stringify(brief(a)) === "[false,false,false,false]" && /Switching it on replaces that override/.test(a.rollout.line) && a.rollout.off === "Quick write is off: Anthropic's version is forced off by your own override.", "one that forces it off is named, also where Anthropic has it on", a.rollout && a.rollout.line);
    await g.api.quickWriteSetUpstream(false);
    same(json(g), { growthbookOverrides: { [FLAG]: false } }, "off while it is off changes nothing");
    for (const [val, want] of [[true, true], [false, false]]) {
      const text = "{ // mine\n  \"growthbookOverrides\": { \"" + FLAG + "\": " + val + ", } }\n";
      g = app({ files: { jsonc: text, json: JSON.stringify({ growthbookOverrides: { [FLAG]: !val } }) } });
      a = await look(g);
      const set = plain(await g.api.quickWriteSetUpstream(!val)), direct = plain(await g.direct("cdb-quick-write:set-upstream", !val));
      same([brief(a), g.flags[FLAG].on, set.ok, direct.ok, readFileSync(join(g.dir, "claude-desktop-extra.jsonc"), "utf8") === text, json(g)?.growthbookOverrides?.[FLAG]], [[want, true, want, false], want, false, false, true, !val],
        "claude-desktop-extra.jsonc says " + val + ": it wins, the switch is locked and neither file is written");
      if (!val) views.rolloutLocked = a;
    }

    // Upstream listens, and installs, once the flag AND "Dictate anywhere" are on.
    const pref = (v) => ({ config: JSON.stringify({ preferences: { sableOtterEnabled: v } }) });
    const NOW = /already on in this profile, so Claude installs .* as soon as this switch applies\./, EITHER = /While Dictate anywhere is on, Claude installs .* If it is already on, that happens as soon as this switch applies\./;
    for (const [label, files, want] of [["on", pref(true), NOW], ["off", pref(false), EITHER], ["not saved", null, EITHER], ["unreadable", { config: "{" }, EITHER], ["not a boolean", pref("yes"), EITHER]]) {
      const text = (await look(app({ files }))).lines[1];
      r.ok(want.test(text) && !(want === NOW ? EITHER : NOW).test(text) && /Log out and in once/.test(text), "Dictate anywhere " + label + " in this profile: when the extension is installed", text);
    }
    r.ok(/so KDE asks for permission as soon as this switch applies/.test((await look(app({ desktop: "KDE", files: pref(true) }))).lines[1]), "... and KDE's question");
    g = app({ files: { json: JSON.stringify({ growthbookOverrides: { [FLAG]: true } }) } }, served(true)); a = await look(g);
    r.ok(JSON.stringify(brief(a)) === "[true,false,true,false]" && /too: switching it off here changes nothing and only removes this switch\.$/.test(a.rollout.line), "on here and at Anthropic: the switch says what Off does", a.rollout && a.rollout.line);
    views.rolloutBoth = a;
    a = plain(await g.api.quickWriteSetUpstream(false));
    same([a.icon, brief(a), json(g), g.load(served(true))[FLAG].on], [false, null, {}, true], "... Off removes the entry and the switch, the flag stays on");
    g = app({}, served(true)); a = await look(g);
    same([a.state, a.icon, brief(a), g.flags[FLAG].on], ["upstream", false, null, true], "Anthropic has it on for the account: no mark, no switch, as before");
    r.ok((await g.api.quickWriteSetUpstream(true)).ok === false && json(g) === null, "and nothing can be set");
    same([brief(await look(app({}, null)))], [[false, false, null, false]], "before the flags are loaded: offered, no claim about the running app");
    g = app({ desktop: "KDE" }); a = await look(g);
    r.ok(a.desktop === "KDE Plasma" && brief(a) && /portals/.test(a.lines.join()) && !/GNOME|extension/.test(JSON.stringify(a)), "KDE where the adapter does not serve: its own text");
    for (const [label, s] of [["X11", CASES.x11], ["sway", CASES.sway], ["KDE Plasma 6.6", CASES.kde], ["a desktop nobody serves", CASES.unavailable]]) {
      g = app({ st: s }); a = await look(g);
      const bare = plain(await rig({ qw: { status: () => s } }).api.quickWriteStatus());
      r.ok(!("rollout" in a) && JSON.stringify(a) === JSON.stringify(bare) && (await g.api.quickWriteSetUpstream(true)).ok === false && json(g) === null, label + ": no switch, the view is unchanged, and the channel refuses");
    }
    g = app();
    for (const bad of ["true", 1, null, undefined, {}]) r.ok((await g.api.quickWriteSetUpstream(bad)).ok === false && (await g.direct("cdb-quick-write:set-upstream", bad)).ok === false && json(g) === null, "set with " + JSON.stringify(bad) + ": refused at the bridge and at the handler");
    r.ok((await app({ url: "https://evil.example/" }).api.quickWriteSetUpstream(true)).error === "rejected: unrecognized sender", "a foreign sender is rejected");
    g = app({ files: { json: "{ broken" } });
    a = await g.api.quickWriteSetUpstream(true);
    r.ok(a.ok === false && !a.error.includes(g.dir) && readFileSync(join(g.dir, "claude-desktop-extra.json"), "utf8") === "{ broken", "a broken settings file is not overwritten; the error names no path", a.error);
    r.ok(Object.values(views).every((x) => !/\u2014|\bI\b/.test(JSON.stringify([x.intro, x.lines, x.rollout, x.own]))), "no em dash and no \"I\" in the texts");
    drop.forEach((d) => rmSync(d, { recursive: true, force: true }));
  }

  // --------------------------------------------------------------- [route]
  r.section("[route] who provides Quick write");
  {
    const FLAG = "3834698282", serverHas = (on) => ({ [FLAG]: { on, value: on } }), drop = [], same = (a, b, what) => r.ok(JSON.stringify(a) === JSON.stringify(b), what, JSON.stringify(a));
    const BOTH = { choice: true, canExtra: true, canAnthropic: true, routeLock: "" };
    const kde = { ...BOTH, desktopKey: "kde", defaultRoute: "extra" }, gnome = { ...BOTH, desktopKey: "gnome", defaultRoute: "anthropic" };
    // What the adapter says while it runs, and while it left Quick write to Anthropic.
    const S = {
      kdeOurs: st({ ...KDE, ...kde, route: "extra", caps: caps({ notes: ["A note."] }) }),
      kdeTheirs: { ...CASES.upstream, ...kde, route: "anthropic", reason: "Anthropic's version of Quick write is chosen for this desktop" },
      gnomeOurs: st({ ...GNOME, ...gnome, route: "extra", gnomeVersion: "48.4" }),
      gnomeTheirs: { ...CASES.upstream, ...gnome, route: "anthropic", gnomeVersion: "48.4" },
    };
    const json = (g) => { try { return JSON.parse(readFileSync(join(g.dir, "claude-desktop-extra.json"), "utf8")); } catch { return null; } };
    const app = (s, { on = false, ...o } = {}) => {
      const g = rig({ gb: true, desktop: s.desktopKey === "gnome" ? "ubuntu:GNOME" : "KDE", qw: { status: () => s }, ...o });
      drop.push(g.dir);
      if (on !== null) g.sb.__cdbApplyGbOverrides(serverHas(on));
      return g;
    };
    const look = async (g) => plain(await g.api.quickWriteStatus());
    const brief = (v) => v.route ? [v.route.chosen, v.route.now, v.route.pending, v.route.lock] : null;
    const saved = (o) => ({ json: JSON.stringify({ quickWriteRoute: o }) });

    // The way back: the control is there whatever runs, is stored or is rolled out.
    for (const [name, s] of Object.entries(S)) for (const on of [true, false, null]) for (const stored of ["", "extra", "anthropic"]) {
      const v = await look(app(s, { on, files: stored ? saved({ [s.desktopKey]: stored }) : null })), want = stored || s.defaultRoute;
      r.ok(v.icon === true && JSON.stringify(brief(v)) === JSON.stringify([want, s.route, want !== s.route, ""]) && v.route.options.map((o) => o.id).join() === "extra,anthropic" && v.route.options.every((o) => o.text.length > 40),
        name + ", flag " + (on === null ? "not loaded" : on ? "on" : "off") + ", stored " + (stored || "nothing") + ": the choice is offered, " + want + " from the next start", JSON.stringify(v.route));
      // Anthropic's not running for sure, so a missing section still has our heading.
      r.ok(s.route === "extra" ? v.own === "" : v.own.length > 20, "... " + (s.route === "extra" ? "upstream's section carries it" : "with a heading of ours where upstream has no section"), v.own);
      r.ok(!!v.rollout === (want === "anthropic" && on !== true), "... Anthropic's switch only where it is chosen and the flag is not on", JSON.stringify(v.rollout));
    }
    views.routeKde = await look(app(S.kdeOurs));
    same([views.routeKde.lines, views.routeKde.state, views.routeKde.attention], [["A note."], "running", ""], "ours runs: the panel says what it said before, and no dot");
    r.ok(/^Two versions/.test(views.routeKde.intro) && !/nothing to choose/.test(JSON.stringify(views.routeKde)), "... it says that there are two");
    for (const [s, name] of [[CASES.sway, "sway"], [CASES.upstream, "Anthropic's only"], [{ ...S.kdeOurs, choice: false }, "no choice"], [{ ...S.kdeOurs, desktopKey: "" }, "no desktop key"], [{ ...S.kdeOurs, wayland: false }, "X11"], [{ ...S.kdeOurs, choice: "yes" }, "a malformed status"]]) {
      const g = app(s, { on: true });
      r.ok(!("route" in await look(g)) && (await g.api.quickWriteSetRoute("anthropic")).ok === false && json(g) === null, name + ": no control, and nothing can be set");
    }

    // KDE: ours -> Anthropic's.
    let g = app(S.kdeOurs, { files: { json: JSON.stringify({ activeTheme: "x", quickWriteRoute: { gnome: "extra" } }) } });
    let a = plain(await g.api.quickWriteSetRoute("anthropic"));
    same([brief(a), json(g)], [["anthropic", "extra", true, ""], { activeTheme: "x", quickWriteRoute: { gnome: "extra", kde: "anthropic" } }], "KDE, Anthropic's picked: saved for this desktop only, not applied yet, and the flag is not written");
    r.ok(/^Not applied yet: Claude Desktop Extra's version is used until Claude restarts\.$/.test(a.route.line) && a.route.after.length === 1 && /^With Plasma's on-screen keyboard on, Anthropic's version cancels many dictations or only copies the text\. If you see that, choose None in System Settings > Keyboard > Virtual Keyboard, then log out and in\. Claude Desktop Extra's version is not affected\.$/.test(a.route.after[0].text), "... the restart, and what to do about Plasma's on-screen keyboard", JSON.stringify(a.route));
    same(a.rollout.off, "Quick write will be off after the restart: Anthropic has not switched its version on for this account.", "... and that Anthropic has not switched it on, before the restart");
    r.ok(!/WAYLAND|A note\./.test(a.lines.join()) && /portals/.test(a.lines.join()), "... the lines are about Anthropic's version now");
    views.routePending = a;
    r.ok(g.diags.some((d) => /version on kde set to anthropic/.test(d)), "... and the log has it");
    a = plain(await g.api.quickWriteSetUpstream(true));
    same([a.rollout.on, a.rollout.off, json(g).growthbookOverrides], [true, "", { [FLAG]: true }], "Anthropic's switch works before the restart, too");
    a = plain(await g.api.quickWriteSetRoute("extra"));
    same([brief(a), !!a.rollout, json(g).quickWriteRoute], [["extra", "extra", false, ""], false, { gnome: "extra", kde: "extra" }], "back to ours before the restart: nothing pending");
    // Anthropic's runs, not rolled out: off, said once, with the dot; and back.
    g = app(S.kdeTheirs, { files: saved({ kde: "anthropic" }) });
    a = await look(g);
    same([a.state, a.attention, a.rollout.off, a.own === a.rollout.off, a.route.after.length], ["upstream", "Quick write is off here.", "Quick write is off: Anthropic has not switched its version on for this account.", true, 0], "KDE, Anthropic's chosen and not rolled out: the plain problem, and a dot");
    r.ok(a.lines.filter((l) => /choose None in System Settings > Keyboard > Virtual Keyboard, then log out and in/.test(l)).length === 1, "... the on-screen keyboard is still named after the restart, once");
    views.routeTheirsOff = a;
    views.routeTheirsOn = await look(app(S.kdeTheirs, { on: true, files: saved({ kde: "anthropic" }) }));
    same([views.routeTheirsOn.attention, "rollout" in views.routeTheirsOn], ["", false], "rolled out: no dot, no switch, the choice stays");
    a = plain(await g.api.quickWriteSetRoute("extra"));
    same([brief(a), !!a.rollout, a.own, a.route.after], [["extra", "anthropic", true, ""], false, "Not applied yet: Anthropic's version is used until Claude restarts.", []], "back to ours: pending, Anthropic's switch goes");
    views.routeBack = a;
    // GNOME: the default is Anthropic's; its extension.
    a = await look(app(S.gnomeTheirs));
    same([brief(a), a.attention, a.route.options.map((o) => o.standard)], [["anthropic", "anthropic", false, ""], "", [false, true]], "GNOME, nobody chose: Anthropic's, no dot");
    g = app(S.gnomeOurs, { files: saved({ gnome: "extra" }) });
    a = plain(await g.api.quickWriteSetRoute("anthropic"));
    r.ok(a.route.after.length === 1 && /GNOME loads it at the next login/.test(a.route.after[0].text), "GNOME, to Anthropic's: the new login", JSON.stringify(a.route.after));
    g = app(S.gnomeTheirs);
    a = plain(await g.api.quickWriteSetRoute("extra"));
    same(a.route.after, [], "GNOME, to ours, no extension installed: nothing to remove");
    mkdirSync(join(g.dir, ".local/share/gnome-shell/extensions/dictation+local@claude.com"), { recursive: true });
    a = await look(g);
    r.ok(a.route.after.length === 1 && /stays installed and does nothing/.test(a.route.after[0].text) && a.route.after[0].command === "gnome-extensions uninstall dictation+local@claude.com", "... installed: that it stays, with the command", JSON.stringify(a.route.after));
    views.routeGnome = a;
    r.ok((await look(app(S.gnomeOurs, { dir: g.dir }))).route.after.length === 1, "... and still so after the restart");

    // Ours cannot work: why, and the way to the other version, whatever upstream
    // draws. offered:false = the open step does not cover what is missing, upstream
    // leaves its section out.
    for (const [name, s, want, off] of [
      ["an open step that does not cover what is missing", { usable: false, offered: false, running: false, reason: "this desktop gives no clipboard access to a background program", caps: caps({ clipboard: false, paste: "denied", setup: [{ id: "allow-paste", text: "Allow it.", run: true, for: ["paste"] }] }) }, /^Quick write is off: this desktop gives no clipboard access/, true],
      ["a step that covers it", { usable: false, offered: true, running: false, reason: "this desktop cannot report a held key", caps: caps({ keys: "none", setup: STEPS.slice(0, 1) }) }, /^Quick write is off: this desktop cannot report a held key/, false],
      ["a step and no reason", { usable: false, running: false, reason: "", caps: caps({ setup: STEPS.slice(0, 1) }) }, /^Quick write is off until the step/, false],
      ["no step at all", { usable: false, offered: false, running: false, reason: "kwin-portal-bridge cannot run (x)", caps: null }, /^Quick write is off: kwin-portal-bridge cannot run/, true],
      ["the helper gave up", { usable: false, offered: true, failed: true, running: false, reason: "kwin-portal-bridge failed 4 times (exit 1)" }, /^Quick write is off: kwin-portal-bridge failed 4 times/, true],
    ]) for (const base of [S.kdeOurs, S.gnomeOurs]) {
      const x = await look(app({ ...base, ...s }, { files: saved({ [base.desktopKey]: "extra" }) }));
      r.ok(want.test(x.own) && x.icon === true && !!x.route && !!x.attention, name + ", " + base.desktopKey + ": a heading of ours, with the reason and the choice", JSON.stringify([x.own, x.attention]));
      r.ok((x.state === "unavailable") === off && (!off || want.test(x.problems[0])), "... " + (off ? "the panel says why as well" : "in the panel the step says it"), JSON.stringify(x.problems));
    }
    for (const [s, name] of [[S.gnomeTheirs, "Anthropic's"], [S.gnomeOurs, "ours"]]) {
      const x = await look(app({ ...s, xwayland: false }));
      r.ok(/XWayland is not there/.test(x.problems.join()) === (name !== "ours"), "no XWayland, " + name + " in use: " + (name === "ours" ? "the helper's step says it" : "a problem line"), JSON.stringify(x.problems));
    }

    // Locks.
    for (const v of ["extra", "anthropic"]) {
      const text = "{ // mine\n \"quickWriteRoute\": { \"kde\": \"" + v + "\", } }\n", other = v === "extra" ? "anthropic" : "extra";
      g = app(v === "extra" ? S.kdeOurs : S.kdeTheirs, { files: { jsonc: text, ...saved({ kde: other }) } });
      a = await look(g);
      const set = plain(await g.api.quickWriteSetRoute(other)), direct = plain(await g.direct("cdb-quick-write:set-route", other));
      same([brief(a), a.route.line, set.ok, direct.error, readFileSync(join(g.dir, "claude-desktop-extra.jsonc"), "utf8") === text, json(g)], [[v, v, false, "file"], "Set in claude-desktop-extra.jsonc, edit that file to change it.", false, "set in claude-desktop-extra.jsonc", true, { quickWriteRoute: { kde: other } }],
        "the .jsonc says " + v + ": it wins and locks, neither file is written");
      if (v === "anthropic") views.routeLocked = a;
    }
    g = app(S.kdeOurs, { files: { jsonc: '{ "quickWriteRoute": { "gnome": "extra", "kde": "both" } }', ...saved({ kde: "anthropic" }) } });
    same(brief(await look(g)), ["anthropic", "extra", true, ""], "the .jsonc has another desktop and no valid value for this one: no lock, the .json counts");
    for (const bad of ["anthropic", ["anthropic"], { kde: 1 }, { kde: null }, { kde: "toString" }, null]) same(brief(await look(app(S.kdeOurs, { files: saved(bad) }))), ["extra", "extra", false, ""], "stored " + JSON.stringify(bad) + ": counts as not set");
    g = app({ ...S.kdeTheirs, routeLock: "environment", switchedOff: true }, { files: saved({ kde: "extra" }) });
    a = await look(g);
    same([brief(a), (await g.api.quickWriteSetRoute("extra")).error, json(g)], [["anthropic", "anthropic", false, "environment"], "set by CDB_QUICK_WRITE_WAYLAND", { quickWriteRoute: { kde: "extra" } }], "CDB_QUICK_WRITE_WAYLAND=0: Anthropic's, locked, the stored choice kept");
    r.ok(/CDB_QUICK_WRITE_WAYLAND=0/.test(a.route.line), "... and said");

    // The channel.
    g = app(S.kdeOurs);
    for (const bad of ["", "both", "Extra", "toString", "__proto__", true, 1, null, undefined, {}, ["extra"], ["anthropic"]]) {
      const b = await g.api.quickWriteSetRoute(bad), d = await g.direct("cdb-quick-write:set-route", bad);
      r.ok(b.ok === false && d.ok === false && !g.calls.length && json(g) === null, "set with " + JSON.stringify(bad) + ": refused at the bridge and at the handler", JSON.stringify([b, d]));
    }
    await g.api.quickWriteSetRoute("anthropic", "gnome", { x: 1 });
    same([g.calls, json(g)], [[["cdb-quick-write:set-route", "anthropic"]], { quickWriteRoute: { kde: "anthropic" } }], "only the name crosses the bridge; the desktop is this session's");
    for (const url of ["https://evil.example/", "https://claude.ai.evil.com/", "http://claude.ai/"]) { g = app(S.kdeOurs, { url }); r.ok((await g.api.quickWriteSetRoute("anthropic")).error === "rejected: unrecognized sender" && json(g) === null, "rejected sender " + url); }
    g = app(S.kdeOurs, { platform: "win32" });
    r.ok(/Linux only/.test((await g.api.quickWriteSetRoute("anthropic")).error) && json(g) === null && !("__cdbQuickWriteRoutePref" in g.sb), "win32: a plain refusal, no reader");
    g = app(S.kdeOurs, { files: { json: "{ broken" } });
    a = await g.api.quickWriteSetRoute("anthropic");
    r.ok(a.ok === false && !a.error.includes(g.dir) && readFileSync(join(g.dir, "claude-desktop-extra.json"), "utf8") === "{ broken", "a broken settings file is not overwritten; the error names no path", a.error);

    // Ours cannot work here: upstream has no section then, the choice must stay reachable.
    a = await look(app({ ...S.kdeOurs, usable: false, running: false, reason: "this desktop cannot report a held key", caps: caps({ keys: "none" }) }));
    r.ok(a.state === "unavailable" && a.own === a.problems[0] && brief(a)[0] === "extra", "ours cannot work: a heading of ours says why, with the choice", a.own);
    views.routeOursOff = a;

    // The real adapter and the real setting, from one start of the app to the next.
    {
      const home = mkdtempSync(join(tmpdir(), "cdb-qw-run-")); drop.push(home);
      const bridge = join(home, "bridge"); writeFileSync(bridge, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
      const start = () => {
        const g = rig({ gb: true, dir: home, desktop: "KDE", env: { XDG_SESSION_TYPE: "wayland" } });
        g.sb.__cuKwinBridgeBin = bridge;
        vm.runInContext(src("quick_write_wayland.js"), g.sb.__ctx);
        g.sb.__cdbApplyGbOverrides(serverHas(true));
        g.ours = g.sb.__cdbQuickWrite.native({ watchVoiceoverStart() {} }) !== null;
        return g;
      };
      const seen = [];
      for (const next of ["anthropic", "extra", ""]) {
        const g = start(), v = await look(g);
        seen.push([g.ours, brief(v), "own" in v && v.icon]);
        if (next) await g.api.quickWriteSetRoute(next);
        same([g.sb.__cdbQuickWrite.status().route, g.sb.__cdbQuickWrite.provides()], [g.ours ? "extra" : "anthropic", g.ours], "a change does not touch the run it is made in");
      }
      same(seen, [[true, ["extra", "extra", false, ""], true], [false, ["anthropic", "anthropic", false, ""], true], [true, ["extra", "extra", false, ""], true]], "KDE: ours, to Anthropic's with its flag on for the account, and back to ours");
    }
    r.ok(Object.entries(views).filter(([k]) => /^route/.test(k)).every(([, x]) => !/\u2014|\bI\b/.test(JSON.stringify([x.intro, x.lines, x.route, x.rollout, x.own]))), "no em dash and no \"I\" in the texts");
    drop.forEach((d) => rmSync(d, { recursive: true, force: true }));
  }

  // ---------------------------------------------------------------- [main]
  r.section("[main] injection");
  r.ok(/^[\x00-\x7f]*$/.test(PAGE_JS), "the page module is ASCII");
  const real = rig().raw;
  const used = [...new Set([...PAGE_JS.matchAll(/\bapi\.(\w+)/g)].map((m) => m[1]))];
  r.ok(used.length === 7 && used.every((k) => typeof real[k] === "function"), "every bridge method the page calls exists: " + used.join(", "));
  let bundle;
  const staged = join(out, "index.js");
  writeFileSync(staged, '"use strict";var upstream=1;\n');
  if (existsSync(BIN)) {
    execFileSync(BIN, [staged], { stdio: "ignore" });
    const once = readFileSync(staged, "utf8");
    execFileSync(BIN, [staged], { stdio: "ignore" });
    bundle = readFileSync(staged, "utf8");
    r.ok(once === bundle && bundle.split("/*__CDB_QUICK_WRITE_ICON__*/").length === 2, "patched once, a second run is byte-identical");
    r.ok(spawnSync(process.execPath, ["--check", staged]).status === 0, "node --check passes on the patched file");
    writeFileSync(join(out, "stale.js"), bundle.replace("__cdbQuickWriteIconMain = true", "__cdbQuickWriteIconMain = 1"));
    r.ok(spawnSync(BIN, [join(out, "stale.js")]).status === 1, "a stale injection fails the patch instead of passing as applied");
  } else {
    r.note("patch binary not built: embedding the page source in JS instead");
    bundle = '"use strict";' + MAIN_JS.replace('"__CDB_QUICK_WRITE_ICON_PAGE_SRC__"', () => JSON.stringify(PAGE_JS)) + "var upstream=1;\n";
  }
  function runMain(platform, wayland = true) {
    const on = {};
    const ctx = { process: { platform }, require: (m) => (m === "electron" ? { app: { on: (e, f) => { on[e] = f; } } } : { URL }) };
    ctx.globalThis = ctx;
    if (wayland !== null) ctx.__cdbQuickWrite = { isWayland: () => wayland };
    vm.runInContext(bundle, vm.createContext(ctx));
    return (url) => {
      const w = { js: [], css: [] }, ev = {};
      const wc = { getURL: () => url, isDestroyed: () => false, on: (e, f) => { ev[e] = f; }, removeInsertedCSS: async () => {},
        executeJavaScript: async (s) => { w.js.push(s); }, insertCSS: async (c) => { w.css.push(c); return "k"; } };
      if (on["web-contents-created"]) { on["web-contents-created"]({}, wc); ev["dom-ready"](); }
      return w;
    };
  }
  const visit = runMain("linux");
  const good = visit("https://claude.ai/new");
  r.ok(good.js.length === 1 && good.js[0] === PAGE_JS && good.css.length === 1, "claude.ai: the page source and the sheet, once per document");
  r.ok(["app://localhost/", "http://claude.ai/", "https://claude.ai.evil.com/", "about:blank"].every((u) => !visit(u).js.length), "3P, http, look-alikes and blank pages: nothing");
  r.ok(!runMain("win32")("https://claude.ai/").js.length, "nothing off Linux");
  for (const [label, wl] of [["X11", false], ["no adapter", null]]) {
    const none = runMain("linux", wl)("https://claude.ai/new");
    r.ok(!none.js.length && !none.css.length, label + ": no stylesheet, no page script");
  }
  const CSS = good.css[0];

  // ---------------------------------------------------------------- [page]
  r.section("[page] headless Chromium");
  const chromium = findChromium();
  if (!chromium) throw new Skip("no chromium/chrome on this machine");
  const html = `<!doctype html><meta charset="utf-8"><body><pre id="out"></pre><script>
var SRC = ${JSON.stringify(PAGE_JS).replace(/<\//g, "<\\/")}, CSS = ${JSON.stringify(CSS)}, V = ${JSON.stringify(views).replace(/</g, "\\u003c")}, CMD = ${JSON.stringify(CMD).replace(/</g, "\\u003c")};
(${pageMain.toString()})();
</script></body>`;
  const file = join(out, "page.html");
  writeFileSync(file, html);
  const lines = readProbe(dumpDom(chromium, file, ["--virtual-time-budget=120000", "--window-size=1000,900"]), "out");
  if (!lines || !lines[0]) r.ok(false, "the page reported results");
  else r.lines(lines);
  r.ok(!!lines && lines[lines.length - 1] === "PASS all page scenarios ran", "the page ran to the end");

  if (KEEP) console.log("kept " + out); else rmSync(out, { recursive: true, force: true });
  r.done();
});

// Runs in the browser. Upstream's section as React 19 renders it: the same
// attributes and nesting, and fibers whose props carry the anchors.
function pageMain() {
  var lines = [];
  function ok(c, label, extra) { lines.push((c ? "PASS " : "FAIL ") + label + (!c && extra !== undefined ? "  -> " + extra : "")); }
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  function row(id, control, dom) {
    return '<div role="group"' + (dom ? ' id="' + dom + '"' : "") + ' data-settings-row="" aria-labelledby="' + id + '" class="flex"><div data-settings-text=""><div id="' + id + '"><span class="settings-row-title">T</span></div></div>' +
      (control === false ? "" : '<div data-settings-control="" style="display:flex;align-items:center"><div style="width:272px"><button type="button" class="up">Right Ctrl</button></div></div>') + "</div>";
  }
  // o: title, id (React id prefix), on (rows shown), noControl, noIds; the shape of the live page
  function section(o) {
    var x = o.id || "_r_1a_";
    return '<section id="' + x + 's" data-settings-section-titled=""><div data-settings-group-header=""><div style="display:flex;flex-direction:column"><div class="adorn" style="display:flex;gap:4px">' +
      '<h3 data-settings-group-title="" tabindex="-1">' + (o.title || "Diktat") + '</h3><span class="beta">Beta</span></div></div></div><div class="body" data-body="">' + row(x + "-en") +
      (o.on === false ? "" :
        '<div role="group" aria-labelledby="' + x + '-dictate"><h4 id="' + x + '-dictate">D</h4>' + row("k-dictate", !o.noControl, !o.noIds && x + "-sableOtterDictateHold") + row("clean") + "</div>" +
        '<div role="group" aria-labelledby="' + x + '-write"><h4 id="' + x + '-write">W</h4>' + row("k-talk", !o.noControl, !o.noIds && x + "-sableOtterTalkHold") + row("k-card", !o.noControl, !o.noIds && x + "-sableOtterCardHold") + row("model") + row("win") + "</div>" +
        '<div role="group" aria-labelledby="' + x + '-general"><h4 id="' + x + '-general">G</h4>' + row("terms") + "</div>") +
      "</div></section>";
  }
  function fibers(d, o) {
    if (o.noFibers) return;
    var page = { memoizedProps: { trimmed: false }, return: null };
    var sec = { memoizedProps: { appPreferences: {}, stringsDelivered: true }, return: page };
    var t = d.querySelector('section[data-settings-section-titled=""] [data-settings-group-title]');
    t["__reactFiber$x"] = { memoizedProps: { children: "T" }, return: { memoizedProps: null, return: { memoizedProps: { titleAdornment: {} }, return: sec } } };
    d.querySelectorAll("[data-settings-row]").forEach(function (r) {
      var id = r.getAttribute("aria-labelledby").replace("k-", "");
      var pref = { dictate: "sableOtterDictateHold", talk: "sableOtterTalkHold", card: "sableOtterCardHold" }[id];
      var up = pref ? { memoizedProps: { titleId: "t", prefKey: pref, holds: {} }, return: sec } : sec;
      r["__reactFiber$x"] = { memoizedProps: { role: "group" }, return: { memoizedProps: { label: {} }, return: up } };
    });
  }
  function settings(o) {
    return '<div role="dialog" id="dlg"><nav>nav</nav><div id="pane"><section id="general-desktop" data-settings-section-titled="x"><h3 data-settings-group-title="">General</h3></section>' +
      (o.absent ? "" : section(o)) + "</div></div>";
  }
  function frame() {
    return new Promise(function (res) {
      var f = document.createElement("iframe");
      f.style.cssText = "width:900px;height:800px";
      f.srcdoc = "<!doctype html><meta charset=utf-8><style>" + CSS + "</style><body></body>";
      f.onload = function () { res(f.contentWindow); };
      document.body.appendChild(f);
    });
  }
  async function scene(view, o) {
    o = o || {};
    var w = await frame(), d = w.document;
    var t = { w: w, d: d, view: view, warns: [], copied: [], reads: 0, checks: 0, opens: 0 };
    w.console.warn = function (m) { t.warns.push(String(m)); };
    w.addEventListener("error", function (e) { t.warns.push("ERROR " + e.message); });
    Object.defineProperty(w.navigator, "clipboard", { value: { writeText: function (s) { t.copied.push(s); return o.noClip ? Promise.reject(new Error("x")) : Promise.resolve(); } } });
    t.keys = []; t.opened = []; w.__cdbExtraOpen = function (k) { t.opened.push(k); return true; };
    t.ran = []; t.set = []; t.picked = []; t.restarts = 0;
    if (o.bridge !== false) w.cdbExtra = {
      quickWriteRunSetup: function () { t.ran.push(Array.prototype.slice.call(arguments)); return new Promise(function (res) { t.finish = function (v) { if (v && v.ok) t.view = v; res(v ? JSON.parse(JSON.stringify(v)) : { ok: false }); }; }); },
      quickWriteSetUpstream: function (on) { t.set.push(on); return new Promise(function (res) { t.finish = function (v) { if (v.ok) t.view = v; res(JSON.parse(JSON.stringify(v))); }; }); },
      quickWriteSetRoute: function (route) { t.picked.push(route); return new Promise(function (res) { t.finish = function (v) { if (v.ok) t.view = v; res(JSON.parse(JSON.stringify(v))); }; }); },
      customShortcutsHoldBind: function (role, key) { t.keys.push([role, key]); return new Promise(function (res) { t.finish = res; }); },
      appRelaunch: function () { t.restarts++; return Promise.resolve({ ok: true }); },
      quickWriteStatus: function () { t.reads++; return o.reject ? Promise.reject(new Error("x")) : Promise.resolve(JSON.parse(JSON.stringify(t.view))); },
      quickWriteRecheck: function () { t.checks++; if (t.next) t.view = t.next; return Promise.resolve(JSON.parse(JSON.stringify(t.next || { ok: false }))); }
    };
    t.open = function (oo) { oo = Object.assign({}, o, oo); d.body.insertAdjacentHTML("beforeend", settings(oo)); if (!oo.absent) fibers(d, oo); return sleep(200); };
    t.close = function () { d.getElementById("dlg").remove(); return sleep(200); };
    t.rerender = function (oo) { oo = Object.assign({}, o, oo); d.querySelector("section[data-settings-section-titled='']").outerHTML = section(oo); fibers(d, oo); };
    t.rerenderIn = function () { d.getElementById("pane").insertAdjacentHTML("beforeend", section(o)); fibers(d, o); };
    t.q = function (s) { return Array.prototype.slice.call(d.querySelectorAll(s)); };
    t.marks = function () { return t.q(".cdb-qw-mark").map(function (m) { return m.getAttribute("data-cdb-qw"); }).sort().join(); };
    t.head = function () { return d.querySelector('[data-cdb-qw="head"]'); };
    t.panel = function () { return d.querySelector(".cdb-qw-panel"); };
    t.btn = function (text) { return t.q(".cdb-qw-btn").filter(function (b) { return b.textContent === text; })[0]; };
    new w.Function(SRC)();
    await sleep(30);
    if (!o.closed) await t.open();
    return t;
  }

  (async function () {
    var t, p;
    // --- nothing where nothing differs
    t = await scene(V.x11);
    ok(!t.marks() && !t.panel() && !t.w.__cdbQuickWriteUi.state().watching && t.reads === 1, "X11: no mark, no panel, no observer, one status read", t.reads);
    t = await scene(V.kde, { bridge: false });
    ok(!t.marks() && !t.w.__cdbQuickWriteUi, "a view without our bridge: not installed");
    t = await scene(V.kde, { absent: true });
    ok(!t.marks() && !t.warns.length && !t.w.__cdbQuickWriteUi.state().polling, "section not offered: nothing drawn, no poll, no warning yet", t.warns.join());

    t = await scene(V.bare);
    ok(t.marks() === "head" && !t.panel(), "Wayland with nothing else to report: the mark is still there");
    t.head().click();
    ok(t.q(".cdb-qw-intro").length === 1 && t.panel().children.length === 2 && t.q(".cdb-qw-intro")[0].textContent === V.bare.intro, "its panel is the constant line");
    // --- Anthropic's own version, before its rollout
    t = await scene(V.rolloutOff, { absent: true });
    var ob = t.d.querySelector(".cdb-qw-own");
    ok(!!ob && ob.previousElementSibling.id === "general-desktop" && t.marks() === "head" && !t.panel() && /has not switched its version on/.test(ob.textContent), "upstream has no section: a heading of ours after the first one, closed", ob && ob.textContent);
    ok(!t.warns.length, "no warning", t.warns.join());
    t.head().click();
    var sw = function () { return t.d.querySelector('[role="switch"]'); };
    ok(!!t.panel() && ob.contains(t.panel()) && t.q('[role="switch"]').length === 1 && sw().getAttribute("aria-checked") === "false" && !t.btn("Restart Claude") && !t.btn("Check again") && !t.btn("Show all"), "the panel: one switch, off, nothing to restart");
    ok(t.q(".cdb-qw-list li").map(function (l) { return l.textContent; }).join("|") === V.rolloutOff.lines.join("|") && t.q(".cdb-qw-intro")[0].textContent === V.rolloutOff.intro, "all of main's lines are shown at once");
    sw().focus(); sw().click(); await sleep(10);
    ok(JSON.stringify(t.set) === "[true]" && sw().getAttribute("aria-disabled") === "true" && !t.btn("Check again"), "a click asks main for on");
    sw().click(); t.finish(V.rolloutPending); await sleep(20);
    ok(t.set.length === 1 && sw().getAttribute("aria-checked") === "true" && t.d.activeElement === sw() && /Not applied yet/.test(t.panel().textContent) && !!t.btn("Restart Claude"), "saved: on, not applied yet, with a restart button; the focus stays");
    ok(t.restarts === 0, "it does not restart by itself");
    t.btn("Restart Claude").click();
    ok(t.restarts === 1, "the button restarts");
    sw().click(); await sleep(10); t.finish({ ok: false, error: "disk full" }); await sleep(20);
    ok(JSON.stringify(t.set) === "[true,false]" && sw().getAttribute("aria-checked") === "true" && /could not be saved: disk full/.test(t.panel().textContent), "a failed change is said and the switch stays as it is");
    t.d.getElementById("general-desktop").insertAdjacentHTML("afterend", '<i data-late=""></i>'); await sleep(200);
    ok(t.q(".cdb-qw-own").length === 1 && t.marks() === "head", "a change of the page keeps one heading");
    t.rerenderIn(); await sleep(200);
    ok(!t.q(".cdb-qw-own").length && t.head().parentNode.className === "adorn" && t.q(".cdb-qw-panel").length === 1 && t.panel().previousElementSibling.hasAttribute("data-settings-group-header"), "upstream's section appears: the mark and the open panel move there, ours goes");
    await t.close();
    ok(!t.q(".cdb-qw-own,.cdb-qw-mark,.cdb-qw-panel").length, "Settings closed: nothing is left");
    t = await scene(V.rolloutOn, { absent: true });
    ok(!t.q(".cdb-qw-own").length, "already on in the running app: upstream's section gets its time first");
    await sleep(7000);
    ok(t.q(".cdb-qw-own").length === 1 && /does not offer it here/.test(t.q(".cdb-qw-own")[0].textContent), "it does not come: said, and the switch is still reachable");
    t = await scene(V.rolloutOn);
    ok(t.marks() === "head" && !t.q(".cdb-qw-own").length, "with upstream's section: the mark sits there");
    t = await scene(V.rolloutLocked, { absent: true }); t.head().click(); sw().click(); await sleep(10);
    ok(!t.set.length && sw().getAttribute("aria-disabled") === "true" && /edit that file/.test(t.panel().textContent), "set in the .jsonc: the switch is locked and says why");
    t = await scene(V.rolloutBoth); t.head().click(); sw().click(); await sleep(10); t.finish(V.upstream); await sleep(20);
    ok(!t.q(".cdb-qw-mark,.cdb-qw-panel").length && t.q(".up").length > 0, "off where Anthropic has it on too: the mark and the panel go, upstream's section stays");
    // The first section lost its id: said once, and only on that page.
    async function noFirst(v, path) {
      var s = await scene(v, { closed: true });
      s.d.documentElement.setAttribute("data-cdb-test-path", path);
      await s.open({ absent: true }); s.d.getElementById("general-desktop").id = "x";
      s.d.getElementById("pane").appendChild(s.d.createElement("i")); await sleep(4600);
      s.d.getElementById("pane").appendChild(s.d.createElement("i")); await sleep(4600);
      return s;
    }
    t = await noFirst(V.rolloutOff, "/settings/desktop");
    ok(!t.q(".cdb-qw-own").length && t.warns.join() === "[cdb-quick-write-ui] anchor: general-desktop", "no place for our heading: nothing drawn, one warning", t.warns.join());
    t = await noFirst(V.rolloutOff, "/settings/profile");
    ok(!t.warns.length, "another settings page: no warning", t.warns.join());
    t = await noFirst(V.upstream, "/settings/desktop");
    ok(!t.warns.length, "no switch offered: no warning", t.warns.join());
    t = await scene(V.upstream, { absent: true });
    ok(!t.q(".cdb-qw-own,.cdb-qw-mark").length && !t.w.__cdbQuickWriteUi.state().watching, "nothing to switch: nothing drawn, no observer");
    // --- who provides it
    var radio = function (id) { return t.d.querySelector('input[type="radio"][value="' + id + '"]'); };
    var state = function () { return ["extra", "anthropic"].filter(function (id) { return radio(id).checked; }).join(); };
    t = await scene(V.routeKde); t.head().click();
    var group = t.d.querySelector('[role="radiogroup"]');
    ok(!!group && t.q('input[type="radio"]').length === 2 && state() === "extra" && t.d.getElementById(group.getAttribute("aria-labelledby")).textContent === "Who provides Quick write on this desktop", "the choice: one group with a name, two radio buttons, ours set");
    ok(t.panel().children[1].classList.contains("cdb-qw-intro") && t.panel().children[2] === group && /Claude Desktop Extra \(default\)/.test(group.textContent) && V.routeKde.route.options.every(function (o) { return group.textContent.indexOf(o.text) > 0 && radio(o.id).getAttribute("aria-label") === o.name && t.d.getElementById(radio(o.id).getAttribute("aria-describedby")).textContent === o.text; }), "right after the first line, each with its text, the default named");
    ok(!t.btn("Restart Claude") && !t.d.querySelector('[role="switch"]') && t.head().getAttribute("data-cdb-qw-tip") === "", "nothing to restart, no switch for Anthropic's version");
    radio("anthropic").focus(); radio("anthropic").click(); await sleep(10);
    ok(JSON.stringify(t.picked) === '["anthropic"]' && state() === "extra" && radio("extra").getAttribute("aria-disabled") === "true" && !t.btn("Checking..."), "a click asks main, and the old one stays set until it answers", JSON.stringify(t.picked) + state());
    radio("extra").click(); radio("anthropic").click(); await sleep(10);
    ok(t.picked.length === 1, "further clicks wait");
    t.finish(V.routePending); await sleep(20);
    ok(state() === "anthropic" && t.d.activeElement === radio("anthropic") && /Not applied yet/.test(t.panel().textContent) && /choose None in System Settings > Keyboard > Virtual Keyboard/.test(t.panel().textContent) && t.q(".cdb-qw-btn").filter(function (b) { return b.textContent === "Restart Claude"; }).length === 1, "saved: set, what is still needed, one restart button; the focus stays");
    ok(t.restarts === 0 && !!t.d.querySelector('[role="switch"]') && /will be off after the restart: Anthropic has not switched/.test(t.panel().textContent), "it does not restart by itself; Anthropic's own switch is there, with the reason");
    t.btn("Restart Claude").click();
    ok(t.restarts === 1, "the button restarts");
    radio("extra").click(); await sleep(10); t.finish({ ok: false, error: "disk full" }); await sleep(20);
    ok(state() === "anthropic" && /could not be saved: disk full/.test(t.panel().textContent), "a failed change is said, and what is saved stays set");
    // Anthropic's runs and upstream draws no section: the way back is a heading of ours.
    t = await scene(V.routeTheirsOff, { absent: true });
    ok(t.q(".cdb-qw-own").length === 1 && /has not switched its version on/.test(t.q(".cdb-qw-own")[0].textContent) && t.head().classList.contains("cdb-qw-attn"), "Anthropic's chosen and off: a heading of ours, with the dot");
    t.head().click(); radio("extra").click(); await sleep(10); t.finish(V.routeBack); await sleep(20);
    ok(state() === "extra" && !!t.panel() && !t.d.querySelector('[role="switch"]') && !!t.btn("Restart Claude"), "back to ours from there: the open panel stays");
    t = await scene(V.routeTheirsOn, { absent: true });
    ok(!t.q(".cdb-qw-own").length, "rolled out: upstream's section gets its time first");
    await sleep(7000);
    ok(t.q(".cdb-qw-own").length === 1 && t.marks() === "head", "it does not come: the choice is reachable all the same");
    t = await scene(V.routeTheirsOn); t.head().click();
    ok(state() === "anthropic" && !t.q(".cdb-qw-own").length && t.head().parentNode.className === "adorn", "with upstream's section: the choice is there, although nothing of ours runs");
    t = await scene(V.routeOursOff, { absent: true }); await sleep(7000);
    ok(t.q(".cdb-qw-own").length === 1 && /cannot report a held key/.test(t.q(".cdb-qw-own")[0].textContent), "ours cannot work and there is no section: reachable, too");
    t = await scene(V.routeLocked); t.head().click(); radio("extra").click(); await sleep(10);
    ok(!t.picked.length && radio("extra").disabled && radio("anthropic").disabled && state() === "anthropic" && /edit that file/.test(t.panel().textContent), "set in the .jsonc: locked, and why");
    t = await scene(V.routeGnome); t.head().click();
    ok(t.q(".cdb-qw-cmd code").map(function (c) { return c.textContent; }).join() === V.routeGnome.route.after[0].command, "GNOME: the command that removes the extension, to copy");
    t.btn("Copy").click(); await sleep(20);
    ok(t.copied.join() === V.routeGnome.route.after[0].command && !t.btn("Run"), "... copied as it is, never run");
    t = await scene(V.sway); t.head().click();
    ok(!t.d.querySelector('[role="radiogroup"]') && /nothing to choose/.test(t.panel().textContent), "one version only: no control, one sentence why");
    // --- own hold keys: to their page, and back to the menu here
    t = await scene(V.ownKey); t.head().click();
    t.btn("Change the Quick write keys").click();
    ok(t.opened.join() === "shortcuts", "the button opens Settings > Extra > Custom Shortcuts");
    ok(t.marks() === "dictate,head,talk", "a star at each menu an own key replaces: " + t.marks());
    t.btn("Dictate: use the key chosen here").click(); await sleep(20);
    ok(JSON.stringify(t.keys) === '[["dictate",""]]' && t.btn("Change the Quick write keys").getAttribute("aria-disabled") === "true", "the menu's key again: main is told, one thing at a time", JSON.stringify(t.keys));
    t.view = V.bare; t.finish({ ok: true }); await sleep(60);
    ok(!t.btn("Dictate: use the key chosen here") && t.marks() === "head", "... and the page follows");
    t = await scene(V.ownKey); t.head().click(); t.btn("Speak: use the key chosen here").click(); await sleep(20);
    t.finish({ ok: false, error: "set in claude-desktop-extra.jsonc" }); await sleep(40);
    ok(/This could not be changed: set in claude-desktop-extra\.jsonc/.test(t.panel().textContent), "a refusal is said");
    t = await scene(V.niriOwn); t.head().click();
    ok(!t.btn("Dictate: use the key chosen here") && !!t.btn("Dictate: use F8"), "niri: the button names the key that counts then, not the menu's");
    t.btn("Dictate: use F8").click(); await sleep(20);
    ok(JSON.stringify(t.keys) === '[["dictate",""]]', "... and takes the own key back", JSON.stringify(t.keys));
    t = await scene(V.niriStep); t.head().click();
    ok(t.panel().textContent.indexOf('include optional=true "/run/user/1000/claude-quick-write/niri.kdl"') > 0, "niri: the panel shows the include line whole");
    // --- never open without a click, dot in exactly three kinds of state
    for (var name of Object.keys(V)) {
      if (!V[name].icon || /^(run|recheck|rollout|route)/.test(name)) continue;
      t = await scene(V[name]); await sleep(50);
      var hd = t.head(), dot = hd && t.w.getComputedStyle(hd.querySelector(".cdb-qw-dot")).display !== "none";
      var want = /^(blocked|dead|gnomeAsks|gnomeBar|gnomeFailed|gnomeKeys|gnomeNoX|gnomeSame|gnomeStopped|kdeStep|niriClash|niriStep|nokeys|notnow|oneStep|ownKey|refused)$/.test(name);
      ok(!!hd && !t.d.querySelector("[data-tip],[data-cdb-qw][title]"), name + ": no mark of ours carries data-tip or title (claude.ai or the browser would draw a second tooltip)");
      ok(!!hd && !t.panel() && dot === want, name + ": closed until clicked, " + (want ? "dot" : "no dot"), !!hd + " " + !!t.panel() + " " + dot);
      if (want) ok(hd.getAttribute("data-cdb-qw-tip") === V[name].attention && hd.getAttribute("aria-label").indexOf(V[name].attention + " ") === 0, name + ": tooltip and label start with the reason");
    }

    // --- modifier desktop
    t = await scene(V.kde);
    var before = t.q(".up").length;
    ok(t.marks() === "head" && !t.panel(), "KDE: one mark at the heading, panel closed by default", t.marks());
    ok(t.head().parentNode.className === "adorn" && t.head().previousElementSibling.className === "beta", "right after the Beta pill, in the heading row");
    ok(t.head().tagName === "BUTTON" && t.head().getAttribute("aria-label").length > 10 && t.head().getAttribute("aria-expanded") === "false" && t.head().textContent === "Extra", "a labelled button that says it is collapsed");
    var h0 = t.d.querySelector("[data-settings-group-header]").getBoundingClientRect().height;
    t.head().remove(); var h1 = t.d.querySelector("[data-settings-group-header]").getBoundingClientRect().height; await sleep(3300);
    ok(Math.abs(h0 - h1) <= 4 && t.marks() === "head", "the heading row keeps its height; a removed mark comes back", h0 + "/" + h1);
    t.head().focus();
    ok(t.q(".cdb-qw-tip").length === 1 && t.head().getAttribute("aria-describedby") === "cdb-qw-tip", "focus shows the tooltip");
    var leaked = 0;
    t.d.addEventListener("keydown", function (e) { if (e.key === "Escape") leaked++; });
    function esc(n) { n.dispatchEvent(new t.w.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); }
    esc(t.head());
    ok(!t.q(".cdb-qw-tip").length && leaked === 1, "Escape on the mark while the panel is closed is left to Settings");
    t.head().click(); p = t.panel();
    ok(!!p && p.previousElementSibling.hasAttribute("data-settings-group-header") && p.nextElementSibling.hasAttribute("data-body"), "the panel opens between the heading row and the first setting");
    ok(t.head().getAttribute("aria-expanded") === "true" && t.head().getAttribute("aria-controls") === p.id && p.getAttribute("role") === "region", "expanded state and region are announced");
    ok(t.q(".cdb-qw-list li").map(function (l) { return l.textContent; }).join("|") === V.kde.lines.join("|"), "it lists main's lines verbatim");
    ok(!/step/i.test(p.textContent) && !t.btn("Check again") && !t.btn("Copy") && !t.btn("Run"), "no step: no 'step needed' heading, no buttons");
    ok(t.q(".up").length === before && t.q(".up").every(function (b) { return !b.disabled && b.getClientRects().length; }), "upstream's controls are all there, shown and enabled");
    await sleep(3300);
    ok(t.panel() === p && t.reads >= 2, "a status poll keeps the open panel");
    t.head().click();
    ok(!t.panel() && t.marks() === "head", "a second click closes it");
    t.head().click(); t.panel().focus(); leaked = 0; esc(t.panel());
    ok(!t.panel() && !leaked && t.d.activeElement === t.head() && !t.q(".cdb-qw-tip").length, "Escape inside the panel closes it and returns to the mark, Settings stays");
    esc(t.head());
    ok(leaked === 1, "the next Escape closes Settings");
    t.head().click(); leaked = 0; esc(t.q(".up")[0]);
    ok(!!t.panel() && leaked === 1, "Escape elsewhere on the page is not touched");

    // --- five lines, then Show all
    t = await scene(V.many); t.head().click();
    ok(t.q(".cdb-qw-list li").length === 4 && t.panel().children[1] === t.q(".cdb-qw-intro")[0] && !!t.btn("Show all") && t.btn("Show all").getAttribute("aria-expanded") === "false", "seven notes: five lines with the constant one first, and Show all");
    t.btn("Show all").focus(); t.btn("Show all").click();
    ok(t.q(".cdb-qw-list li").length === 7 && !!t.btn("Show less") && t.d.activeElement === t.btn("Show less"), "it expands in place and keeps the focus");
    t.btn("Show less").click();
    ok(t.q(".cdb-qw-list li").length === 4, "and folds again");
    t = await scene(V.kde); t.head().click();
    ok(!t.btn("Show all"), "four notes: no Show all");

    // --- what the helper can do on a click
    t = await scene(V.gnomeAction); t.head().click();
    var act = t.btn("Change the Quick write keys");
    ok(!!act && !/step/i.test(t.panel().textContent) && !t.btn("Run") && !t.btn("Check again"), "an action: a plain button, never a step");
    act.focus(); act.click(); await sleep(10);
    ok(t.ran.join() === "gnome-choose-keys" && !!t.btn("Running..."), "... it sends its id", t.ran.join());
    t.finish(Object.assign({}, V.gnomeAction, { done: false, message: "GNOME still waits for your answer in a window." })); await sleep(20);
    ok(/GNOME still waits for your answer/.test(t.panel().textContent) && !!t.btn("Change the Quick write keys"), "... says what came of it, and stays");

    // --- chord desktop
    t = await scene(V.gnome);
    ok(t.marks() === "card,dictate,head,talk", "GNOME: heading and three key marks", t.marks());
    ok(["dictate", "talk", "card"].every(function (r) {
      var m = t.d.querySelector('[data-cdb-qw="' + r + '"]');
      return m.closest("[data-settings-row]").getAttribute("aria-labelledby") === "k-" + r && m.parentNode.firstChild === m && m.nextElementSibling.querySelector(".up");
    }), "each beside its own dropdown");
    var km = t.d.querySelector('[data-cdb-qw="talk"]');
    km.dispatchEvent(new t.w.MouseEvent("mouseenter"));
    ok(t.q(".cdb-qw-tip").length === 1 && /no effect here/.test(t.q(".cdb-qw-tip")[0].textContent), "hover says the choice has no effect");
    km.click();
    ok(!!t.panel() && t.d.activeElement === t.panel() && !t.q(".cdb-qw-tip").length, "a click on it opens the panel and moves focus there");
    await t.rerender({ on: false }); await sleep(200);
    ok(t.marks() === "head" && !!t.panel(), "Dictate anywhere turned off: the key marks go, the heading stays", t.marks());

    // --- refused role, unavailable
    t = await scene(V.refused);
    ok(t.marks() === "card,head" && /already used/.test(t.d.querySelector('[data-cdb-qw="card"]').getAttribute("data-cdb-qw-tip")), "a refused key: only its row is marked, with the reason", t.marks());
    t.view = V.kde; await sleep(3300);
    ok(t.marks() === "head", "the mark goes when the key works again");
    t = await scene(V.unavailable, { on: false });
    ok(!t.marks() && !t.panel(), "a session the adapter does not serve: nothing");
    t = await scene(V.dead); t.head().click();
    ok(!!t.panel() && /failed 3 times/.test(t.panel().textContent) && !!t.btn("Check again"), "a helper that gave up: with Check again");

    // --- setup steps
    t = await scene(V.kdeStep); t.head().click();
    p = t.panel();
    ok(!!p && /2 steps needed/.test(p.textContent) && t.q(".cdb-qw-step").length === 2 && t.q(".cdb-qw-cmd").length === 1, "open steps: one command box for two steps");
    ok(t.q(".cdb-qw-step-h")[0].compareDocumentPosition(t.q(".cdb-qw-list")[0]) & 4, "the steps come before the facts");
    ok(t.q(".cdb-qw-cmd code")[0].textContent === CMD && !p.querySelector("img") && !t.w.__xss, "a command with markup is shown as text");
    t.btn("Copy").click(); await sleep(20);
    ok(t.copied.length === 1 && t.copied[0] === CMD && !!t.btn("Copied"), "Copy copies exactly the command");
    t.next = V.kdeStep; t.btn("Check again").focus(); t.btn("Check again").click(); await sleep(50);
    ok(t.checks === 1 && /Not done yet\./.test(t.panel().textContent) && t.d.activeElement === t.btn("Check again"), "Check again: still open is said, the button keeps focus");
    t.next = V.recheckDone; t.btn("Check again").click(); await sleep(50);
    ok(!/step/i.test(t.panel().textContent) && /Done\./.test(t.panel().textContent), "done: the steps go, the panel stays open and says so", t.panel().textContent.slice(0, 120));
    t.view = V.kdeStep; await sleep(3300);
    ok(/2 steps needed/.test(t.panel().textContent) && !/Done\./.test(t.panel().textContent), "a step that opens again drops the old 'Done.'");
    t.next = null; t.btn("Check again").click(); await sleep(50);
    ok(/check failed/.test(t.panel().textContent), "a failed check is said");
    // --- Run
    t = await scene(V.kdeStep); t.head().click();
    ok(t.q(".cdb-qw-btn").filter(function (b) { return b.textContent === "Run"; }).length === 1 && t.btn("Run").previousElementSibling === t.btn("Copy"), "Run sits next to Copy, only on the step that allows it");
    t.btn("Run").focus(); t.btn("Run").click(); await sleep(10);
    ok(JSON.stringify(t.ran) === '[["xwayland-keys"]]' && !!t.btn("Running...") && t.btn("Running...").getAttribute("aria-disabled") === "true" && t.d.activeElement === t.btn("Running..."), "Run sends only the id and says it is running", JSON.stringify(t.ran));
    t.btn("Running...").click(); t.btn("Check again").click(); await sleep(3300);
    ok(t.ran.length === 1 && t.checks === 0 && !!t.btn("Running..."), "further clicks and polls do nothing while it runs");
    t.finish(V.runFailed); await sleep(20);
    ok(t.q(".cdb-qw-step").length === 2 && /The prompt was cancelled\./.test(t.panel().textContent) && !!t.btn("Run") && !!t.btn("Check again"), "not done: the step stays, with the message");
    t.btn("Run").click(); await sleep(10); t.finish(V.runCancelled); await sleep(20);
    ok(!!t.btn("Run") && t.q(".cdb-qw-step").length === 2 && !t.q(".cdb-qw-problem").length && !/did not work/.test(t.panel().textContent), "cancelled in the question: the step stays, nothing is said");
    t.btn("Run").click(); await sleep(10); t.finish(V.runResting); await sleep(20);
    ok(!!t.btn("Run") && /Wait a few seconds, then try again\./.test(t.panel().textContent), "too soon after the last try: said");
    t.btn("Run").click(); await sleep(10); t.finish(null); await sleep(20);
    ok(/This did not work\. Try again\./.test(t.panel().textContent) && !!t.btn("Run"), "a refused or failed call is said, too");
    t.btn("Run").click(); await sleep(10); t.finish(V.runDone); await sleep(20);
    ok(!t.q(".cdb-qw-step").length && t.q(".cdb-qw-result")[0].textContent === "Done. Plasma now passes the keys on." && !t.head().classList.contains("cdb-qw-attn"), "done: the step and the dot go, the outcome is said");
    t.head().click(); t.head().click();
    ok(!!t.panel() && !/Done/.test(t.panel().textContent), "closing and reopening drops the outcome line");
    t = await scene(V.oneStep); t.head().click();
    ok(/One step needed/.test(t.panel().textContent) && !t.btn("Run") && !t.btn("Copy") && !t.q(".cdb-qw-cmd").length, "a step the user must do: text only");

    t = await scene(V.kdeStep, { noClip: true }); t.head().click();
    t.btn("Copy").click(); await sleep(20);
    ok(!!t.btn("Press Ctrl+C") && String(t.w.getSelection()) === CMD, "clipboard refused: the command is selected instead");
    // --- re-render, close, reopen
    t = await scene(V.gnome); t.head().click();
    for (var i = 0; i < 20; i++) { t.rerender({ id: "_r_" + i }); if (i % 3 === 0) await sleep(90); }
    await sleep(200);
    ok(t.marks() === "card,dictate,head,talk" && t.q(".cdb-qw-panel").length === 1, "20 re-renders: one of each, the panel is still open", t.marks());
    t.view = V.x11; await sleep(3300);
    ok(!t.marks() && !t.panel(), "a status like X11 removes everything");
    t.view = V.kdeStep; await sleep(3300);
    ok(!!t.marks(), "and it comes back with the status");
    if (!t.panel()) t.head().click();
    await t.close();
    var s = t.w.__cdbQuickWriteUi.state(), reads = t.reads;
    await sleep(6500);
    ok(!s.settingsOpen && !s.polling && t.reads === reads && !t.q(".cdb-qw-mark,.cdb-qw-panel,.cdb-qw-tip").length, "Settings closed: inner observer and poll stop, nothing is left");
    await t.open();
    ok(t.q('[data-cdb-qw="head"]').length === 1 && !t.panel(), "reopened: drawn again, once, and closed");
    new t.w.Function(SRC)(); await sleep(100);
    ok(t.q('[data-cdb-qw="head"]').length === 1, "a second injection draws nothing twice");

    // --- anchors
    t = await scene(V.gnome);
    ok(t.marks() === "card,dictate,head,talk" && !t.warns.length, "all anchors in place, title in another language: no warning", t.warns.join("|"));
    t = await scene(V.gnome, { noIds: true });
    ok(t.marks() === "card,dictate,head,talk" && t.warns.join() === "[cdb-quick-write-ui] anchor: row-id", "row ids gone: the rows are found by their prop, one warning", t.warns.join("|"));
    t = await scene(V.gnome, { noFibers: true, noIds: true });
    ok(t.marks() === "card,dictate,head,talk" && t.warns.sort().join("|") === "[cdb-quick-write-ui] anchor: row-id|[cdb-quick-write-ui] anchor: section-props",
      "no ids and no fibers: found by the groups, warned once each", t.marks() + " " + t.warns.join("|"));
    ok(["dictate", "talk", "card"].every(function (r) { return t.d.querySelector('[data-cdb-qw="' + r + '"]').closest("[data-settings-row]").getAttribute("aria-labelledby") === "k-" + r; }), "and still beside the right rows");
    t = await scene(V.gnome, { noFibers: true, on: false });
    ok(!t.marks() && !t.warns.length, "no anchor in another language: nothing drawn");
    t = await scene(V.gnome, { noFibers: true, on: false, title: "Quick write" });
    ok(t.marks() === "head" && t.warns.length === 1, "the English title is the last resort");
    t = await scene(V.gnome, { noControl: true }); await sleep(3300);
    ok(t.marks() === "head" && t.warns.filter(function (m) { return /anchor: control-/.test(m); }).length === 3 && t.warns.length === 3, "rows without a control box: no key marks, one warning per key", t.warns.join("|"));
    t = await scene(V.kde, { absent: true }); await sleep(4500);
    t.d.getElementById("pane").appendChild(t.d.createElement("i")); await sleep(4500);
    ok(t.warns.join() === "[cdb-quick-write-ui] anchor: section", "Quick write runs but its section is not found: one warning, no throw", t.warns.join());
    t = await scene(V.kde, { reject: true });
    ok(!t.marks() && t.warns.join() === "[cdb-quick-write-ui] anchor: status", "a failing status read: nothing drawn, one warning", t.warns.join());
    ok(true, "all page scenarios ran");
  })().catch(function (e) { ok(false, "the scenarios threw: " + (e && e.stack || e)); }).then(function () {
    document.getElementById("out").textContent = lines.join("\n");
  });
}
