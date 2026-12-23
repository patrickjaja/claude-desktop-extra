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
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from "node:fs";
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
function rig({ qw, platform = "linux", url = "https://claude.ai/settings/desktop", answer = 1, home, winState = {}, noParent = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "cdb-qw-"));
  const handlers = {}, diags = [], calls = [], asked = [], waits = [];
  const sender = { getURL: () => url, isDestroyed: () => false };
  const win = { isDestroyed: () => false, isVisible: () => winState.hidden !== true, isMinimized: () => winState.minimized === true, contentView: { children: [{ webContents: {} }, { webContents: sender }] } };
  const electron = {
    app: { getPath: () => dir, on: () => {}, once: () => {}, whenReady: () => Promise.resolve(), getVersion: () => "0" },
    ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; }, removeHandler: () => {}, on: () => {} },
    // The main view is a WebContentsView: no window of its own, held by one.
    BrowserWindow: { fromWebContents: () => null, getAllWindows: () => [win] },
    dialog: { showMessageBox: async (...a) => { asked.push(a); if (noParent && a.length === 2) throw new Error("bad parent"); if (answer === "throw") throw new Error("x"); return { response: typeof answer === "function" ? await answer() : answer }; } }, webContents: { getAllWebContents: () => [] }, shell: {}, nativeTheme: { on: () => {} },
  };
  const sb = {
    require: (m) => (m === "electron" ? electron : nodeRequire(m)),
    process: { platform, env: { HOME: home || dir }, pid: process.pid, getuid: () => 1000, versions: process.versions, once: () => {}, on: () => {}, resourcesPath: dir },
    console: { log() {}, warn() {}, error() {} }, setTimeout: (fn, ms) => { waits.push(ms); return setTimeout(fn, ms); }, clearTimeout, setImmediate, Buffer, URL,
  };
  sb.globalThis = sb;
  sb.__cdbDiag = (m) => diags.push(m);
  if (qw) sb.__cdbQuickWrite = Object.freeze(qw);
  const ctx = vm.createContext(sb);
  // skip(ms) moves the module's clock: the rest between two runs of a step.
  const skip = vm.runInContext("(function () { var now = Date.now, off = 0; Date.now = function () { return now() + off; }; return function (ms) { off += ms; }; })()", ctx);
  vm.runInContext(src("sender_guard.js"), ctx);
  vm.runInContext(src("extra_settings_main.js"), ctx);
  let api = null;
  vm.runInNewContext(src("extra_settings_bridge.js"), vm.createContext({ console, require: () => ({
    contextBridge: { exposeInMainWorld: (_n, a) => { api = a; } },
    ipcRenderer: { invoke: async (ch, ...a) => { calls.push([ch, ...a]); return handlers[ch] ? handlers[ch]({ sender }, ...a) : { ok: false, error: "no handler " + ch }; } },
  }) }));
  rmSync(dir, { recursive: true, force: true });
  // A bridge without the methods answers an empty view: the checks below fail
  // one by one instead of the harness dying on the first.
  const raw = api, none = async () => ({ setup: [], problems: [], lines: [], marks: {}, help: "" });
  api = Object.assign({ quickWriteStatus: none, quickWriteRecheck: none, quickWriteRunSetup: none }, raw);
  // `direct` skips the bridge: what a tampered preload could send.
  const direct = async (ch, ...a) => (handlers[ch] ? handlers[ch]({ sender }, ...a) : {});
  return { api, raw, direct, diags, calls, asked, win, skip, waits };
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
  refused: st({ ...KDE, refused: { card: "Right Alt is already used", bogus: "x" } }),
  error: st({ ...KDE, error: "the key watcher restarted" }),
  unavailable: st({ provided: false, usable: false, backend: "", desktop: "", running: false, reason: "Quick write has no support for this Wayland desktop (cosmic)", caps: null, supported: ["sway", "Hyprland", "KDE Plasma 6.6 or newer"] }),
  // GNOME since v19.56994.1: Anthropic's own version, whatever this build has.
  upstream: st({ provided: false, upstream: true, usable: false, backend: "gnome-portal-bridge", desktop: "", running: false, reason: "Claude Desktop Extra adds no Quick write helper on GNOME", caps: null, supported: ["sway"] }),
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
    const g = rig({ qw: { status: () => s, runSetup: async () => ({}) } });
    views[name] = plain(await g.api.quickWriteStatus());
  }
  const v = views;
  const said = (o) => [].concat(o.problems, o.help, o.lines);
  r.ok(v.x11.ok === true && v.x11.state === "x11" && v.x11.icon === false && !said(v.x11).length && !Object.keys(v.x11.marks).length, "X11: no icon, nothing to say");
  const INTRO = "Quick write on this desktop is provided by Claude Desktop Extra, not by Anthropic.";
  r.ok(v.bare.state === "running" && v.bare.icon && !said(v.bare).length && v.bare.intro === INTRO && !v.bare.attention, "a helper with nothing to report: the mark, the constant line, no invented one");
  r.ok(Object.values(v).every((x) => x.icon === (x.intro === INTRO) && (x.icon || [v.x11, v.unavailable, v.unlisted, v.upstream].includes(x))) && !v.unavailable.icon && !v.unlisted.icon && !v.unavailable.intro,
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
  r.ok(["dictate", "talk", "card"].every((k) => v.gnome.marks[k] === "This choice has no effect here. GNOME sets this key in its own shortcut dialog.") && v.gnome.lines.length === 3 &&
    /^GNOME sets the keys in its own shortcut dialog/.test(v.gnome.lines[0]) && /window of its own, through XWayland/.test(v.gnome.lines[1]) && !v.gnome.attention, "GNOME: the two structural facts, then the notes; three keys marked, no dot");
  r.ok(Object.keys(v.refused.marks).join() === "card" && /Right Alt is already used\.$/.test(v.refused.marks.card) && v.refused.problems.join() === "Type key does not work: Right Alt is already used.", "a refused key marks only its row");
  r.ok(v.error.problems.join() === "Last problem: the key watcher restarted.", "the last error is shown");
  r.ok(v.unavailable.state === "unavailable" && !v.unavailable.recheck && v.unavailable.problems[0] === "Quick write has no support for this Wayland desktop (cosmic)." &&
    v.unavailable.help[0] === "Claude Desktop Extra serves it on sway, Hyprland and KDE Plasma 6.6 or newer, and in X11 sessions." && /--diagnose$/.test(v.unavailable.help[1]), "unsupported desktop: the reason, the adapter's own list, the report command", JSON.stringify(v.unavailable.help));
  r.ok(v.unlisted.help.length === 1 && !/serves it on/.test(JSON.stringify(v.unlisted)), "without that list no desktop is claimed to work");
  r.ok(v.dead.state === "unavailable" && v.dead.recheck && /^Quick write is off: wlroots-bridge failed/.test(v.dead.problems[0]) && /off and on again/.test(v.dead.help[0]) && !v.dead.lines.length, "a helper that gave up: the reason and what to do");
  r.ok(v.notnow.state === "unavailable" && v.notnow.recheck && v.notnow.problems[0] === "Quick write is off: the Quick write keys cannot be set right now." && /tries again when you open these settings/.test(v.notnow.help[0]) &&
    !/serves it on/.test(JSON.stringify(v.notnow)) && /did not take the key/.test(v.notnow.marks.dictate), "keys refused for now: the reason, that it is tried again, no list of other desktops", JSON.stringify(v.notnow));
  r.ok(v.nokeys.state === "unavailable" && /held key/.test(v.nokeys.problems[0]), "no hold key: unavailable");
  const dots = Object.keys(v).filter((k) => v[k].attention).sort().join();
  r.ok(dots === "blocked,dead,kdeStep,nokeys,notnow,oneStep,refused,unavailable,unlisted" && v.kdeStep.attention === "A step is needed on this desktop." && v.refused.attention === "A key does not work here." && v.dead.attention === "Quick write is off here.",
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
    r.ok(no.done === false && no.cancelled === true && !seen.length && g.asked.length === 1 && g.asked[0][1].message === "Allow Claude to paste." && g.asked[0][1].detail === "Your desktop will ask you to allow this in a window of its own.",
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

  // ---------------------------------------------------------------- [main]
  r.section("[main] injection");
  r.ok(/^[\x00-\x7f]*$/.test(PAGE_JS), "the page module is ASCII");
  const real = rig().raw;
  const used = [...new Set([...PAGE_JS.matchAll(/\bapi\.(\w+)/g)].map((m) => m[1]))];
  r.ok(used.length === 3 && used.every((k) => typeof real[k] === "function"), "every bridge method the page calls exists: " + used.join(", "));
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
    t.ran = [];
    if (o.bridge !== false) w.cdbExtra = {
      quickWriteRunSetup: function () { t.ran.push(Array.prototype.slice.call(arguments)); return new Promise(function (res) { t.finish = function (v) { if (v && v.ok) t.view = v; res(v ? JSON.parse(JSON.stringify(v)) : { ok: false }); }; }); },
      quickWriteStatus: function () { t.reads++; return o.reject ? Promise.reject(new Error("x")) : Promise.resolve(JSON.parse(JSON.stringify(t.view))); },
      quickWriteRecheck: function () { t.checks++; if (t.next) t.view = t.next; return Promise.resolve(JSON.parse(JSON.stringify(t.next || { ok: false }))); }
    };
    t.open = function (oo) { oo = Object.assign({}, o, oo); d.body.insertAdjacentHTML("beforeend", settings(oo)); if (!oo.absent) fibers(d, oo); return sleep(200); };
    t.close = function () { d.getElementById("dlg").remove(); return sleep(200); };
    t.rerender = function (oo) { oo = Object.assign({}, o, oo); d.querySelector("section[data-settings-section-titled='']").outerHTML = section(oo); fibers(d, oo); };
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
    // --- never open without a click, dot in exactly three kinds of state
    for (var name of Object.keys(V)) {
      if (!V[name].icon || /^(run|recheck)/.test(name)) continue;
      t = await scene(V[name]); await sleep(50);
      var hd = t.head(), dot = hd && t.w.getComputedStyle(hd.querySelector(".cdb-qw-dot")).display !== "none";
      var want = /^(blocked|dead|kdeStep|nokeys|notnow|oneStep|refused)$/.test(name);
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
