#!/usr/bin/env node
// `claude-desktop --diagnose`: does it probe the host the way the APP does?
//
// WHY THIS EXISTS
// ---------------
// --diagnose is what an issue reporter pastes. It is only useful when each
// line answers the question the app itself asks:
//
//   - The app runs /usr/bin/{busctl,secret-tool,kwallet-query} by
//     literal path, and our patches fall back to PATH when the file is not
//     there. "command -v busctl" is not that question: a NixOS host has busctl
//     on PATH only, and a host with /usr/bin/busctl may have a different one
//     first on PATH. Each tool must come out as upstream path / PATH only
//     (works through our fallback) / MISSING, with what breaks.
//   - The GlobalShortcuts portal verdict that gates every Wayland hotkey comes
//     from one exact busctl invocation. A gdbus probe can say yes while the
//     app's busctl probe says no; only the app's verdict counts.
//   - A bridge that is present but cannot run (foreign ELF loader, glibc or
//     PipeWire too old) is exactly what js/cu_mode_preamble.js skips; the
//     report must say the same thing with the same hint.
//   - The launcher normalizes XDG_SESSION_TYPE before --diagnose runs, so the
//     raw value has to be kept or the report hides the mismatch it fixed.
//
// This harness extracts the real helper functions from the launcher and runs
// them against fake tools, then drives the real launcher's --diagnose in a
// fake install tree. It never starts Electron.
//
// Exit codes follow the repo convention: 0 = PASS, 3 = SKIP, other = FAIL.

import { keyLogCases, writeKeyLog } from "../lib/device-key-log.mjs";
import { TRICKY_KEPT, TRICKY_TEXT } from "../lib/settings-writer.mjs";
import { readFileSync, writeFileSync, mkdirSync, rmSync, chmodSync,
         existsSync, readdirSync, lstatSync, readlinkSync, symlinkSync, realpathSync, utimesSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..", "..");
const launcherPath = join(repo, "scripts", "claude-desktop-launcher.sh");
const launcherSrc = readFileSync(launcherPath, "utf8");

const BASH = (spawnSync("sh", ["-c", "command -v bash"], { encoding: "utf8" }).stdout || "").trim();
const TIMEOUT = (spawnSync("sh", ["-c", "command -v timeout"], { encoding: "utf8" }).stdout || "").trim();
if (!BASH || !TIMEOUT) {
  console.log("SKIP: bash or coreutils timeout not found");
  process.exit(3);
}

let pass = 0;
const failures = [];
function check(label, actual, expected) {
  if (actual === expected) {
    console.log(`  PASS ${label} -> ${JSON.stringify(actual)}`);
    pass++;
  } else {
    console.log(`  FAIL ${label} -> got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
    failures.push(label);
  }
}
function safe(label, f) {
  try { f(); } catch (e) {
    console.log(`  FAIL ${label} -> threw: ${e.message}`);
    failures.push(label);
  }
}

function fn(name) {
  const re = new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}\\n`, "m");
  const m = launcherSrc.match(re);
  if (!m) throw new Error(`launcher function ${name}() not found`);
  return m[0];
}

const scratch = join(tmpdir(), `cdb-launcher-diag-${process.pid}`);
rmSync(scratch, { recursive: true, force: true });
mkdirSync(scratch, { recursive: true });

function writeExe(path, body) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
  chmodSync(path, 0o755);
}

// Coreutils the helpers need, linked into a PATH dir that holds nothing else,
// so a case controls exactly which host tools exist.
const coreBin = join(scratch, "core");
mkdirSync(coreBin, { recursive: true });
for (const t of ["timeout", "head", "sed", "uname", "tr", "od", "cat", "sleep", "printf", "stat", "readlink"]) {
  const p = (spawnSync("sh", ["-c", `command -v ${t}`], { encoding: "utf8" }).stdout || "").trim();
  if (p.startsWith("/")) writeExe(join(coreBin, t), `#!/bin/sh\nexec ${p} "$@"\n`);
}

function runFns(fnNames, script, env) {
  const prelude = ["set -euo pipefail", ...fnNames.map(fn)].join("\n");
  const r = spawnSync(BASH, ["-c", `${prelude}\n${script}`], { env, encoding: "utf8" });
  return { out: (r.stdout || "").trim(), err: r.stderr || "", status: r.status };
}

// ---------------------------------------------------------------- D1
console.log("D1: host tool lines say where the app finds each tool");
safe("D1", () => {
  const root = join(scratch, "d1");
  const abs = join(root, "usr", "bin");
  const onPath = join(root, "path");
  writeExe(join(abs, "busctl"), "#!/bin/sh\n");
  writeExe(join(onPath, "busctl"), "#!/bin/sh\n");
  writeExe(join(onPath, "gjs"), "#!/bin/sh\n");
  // _DIAG_NARROWED stands in for upstream's narrowed PATH (scratch dirs
  // cannot be root-owned): onPath plays a system folder the app searches.
  const env = { PATH: `${onPath}:${coreBin}`, _DIAG_NARROWED: onPath };
  const TP_FNS = ["_diag_trust_rule", "_diag_chain_real", "_diag_narrowed_path", "_diag_tool_path", "_diag_which_in", "_diag_cap"];
  const cap = (args, e = env) => runFns(TP_FNS,
    `_diag_problems=(); _diag_cap ${args}; printf 'P=%s\\n' "\${_diag_problems[@]:-}"`, e).out;
  const up = cap(`fallback busctl ${abs}/busctl 1 'portal probe' 'hotkeys off'`);
  check("upstream path wins", /^\[ok\] +busctl = .*usr\/bin\/busctl \(upstream path\)/.test(up), true);
  const fb = cap(`fallback busctl ${root}/none/busctl 1 'portal probe' 'hotkeys off'`);
  check("found in a folder the app searches is reported as our fallback",
    fb.includes(`busctl = ${onPath}/busctl (not at ${root}/none/busctl; found by our fallback in a system or root-owned read-only folder)`), true);
  check("found by the fallback is not a problem", fb.endsWith("P="), true);
  // Since 4.23118 the app ignores a copy in a folder the user can write
  // (upstream narrows PATH; our resolver adds only root-owned read-only dirs).
  const userEnv = { PATH: `${onPath}:${coreBin}`, _DIAG_NARROWED: `${root}/nothing-here` };
  const ign = cap(`fallback busctl ${root}/none/busctl 1 'portal probe' 'hotkeys off'`, userEnv);
  check("a copy only in a user-writable folder is MISSING, and named",
    ign.includes(`[MISS] busctl = MISSING - hotkeys off (found ${onPath}/busctl, a user-writable folder the app does not run its own tools from - install busctl system-wide)`), true);
  // A real root-owned, read-only folder outside the narrowed list, when the
  // host has one: the trust walk takes it.
  const trustedDir = ["/usr/lib/systemd", "/usr/libexec", "/usr/lib/git-core"].find((d) => {
    try { return lstatSync(d).isDirectory() && lstatSync(d).uid === 0 && readdirSync(d).some((f) => { try { const st = lstatSync(join(d, f)); return st.isFile() && (st.mode & 0o111) && /^[a-z][a-z0-9_-]+$/.test(f); } catch { return false; } }); } catch { return false; }
  });
  if (trustedDir && process.getuid() !== 0) {
    const exe = readdirSync(trustedDir).sort().find((f) => { try { const st = lstatSync(join(trustedDir, f)); return st.isFile() && (st.mode & 0o111) && /^[a-z][a-z0-9_-]+$/.test(f); } catch { return false; } });
    const tr = cap(`fallback ${exe} ${root}/none/${exe} 1 'x' 'y'`, { PATH: `${trustedDir}:${coreBin}`, _DIAG_NARROWED: `${root}/nothing-here` });
    check(`a root-owned read-only started-PATH folder (${trustedDir}) is searched`,
      tr.includes(`${exe} = ${trustedDir}/${exe} (not at`), true);
    const ln = join(root, "user-link");
    spawnSync("ln", ["-s", trustedDir, ln]);
    const tl = cap(`fallback ${exe} ${root}/none/${exe} 1 'x' 'y'`, { PATH: `${ln}:${coreBin}`, _DIAG_NARROWED: `${root}/nothing-here` });
    check("the same folder through a user-owned symlink is not", tl.startsWith(`[MISS] ${exe} = MISSING`), true);
  } else {
    console.log("  (no root-owned read-only folder with a tool on this host: trusted-folder case skipped)");
  }
  // A PATH entry with glob characters is one literal entry (the app never
  // globs): /tmp/x/g* must not expand to /tmp/x/ga.
  writeExe(join(root, "ga", "globtool"), "#!/bin/sh\n");
  const g = runFns(TP_FNS, `_diag_which_in globtool '${root}/g*' || echo none; _diag_tool_path '${root}/g*:/nonexistent' '${onPath}'`, env).out;
  check("glob entry: not expanded by _diag_which_in or _diag_tool_path", g, `none\n${onPath}`);
  // tool mode (xdg-open: our openExternal hook widens the call to the TOOL PATH).
  const toolOk = cap(`tool busctl '' 1 'links' 'links do nothing'`);
  check("tool mode: found in a folder the app searches", toolOk.startsWith(`[ok]   busctl = ${onPath}/busctl - links`), true);
  const toolMiss = cap(`tool busctl '' 1 'links' 'links do nothing'`, userEnv);
  check("tool mode: a user-writable copy is MISSING, and named",
    toolMiss.startsWith("[MISS] busctl = MISSING - links do nothing (found ") && toolMiss.includes("a user-writable folder the app does not run its own tools from"), true);
  const miss = cap(`fallback secret-tool ${abs}/secret-tool 1 'cookie import' 'cookies skipped'`);
  check("missing + needed is MISSING", /^\[MISS\] secret-tool = MISSING - cookies skipped/.test(miss), true);
  check("missing + needed is a problem", miss.includes("P=secret-tool missing: cookies skipped"), true);
  const notNeeded = cap(`fallback kwallet-query ${abs}/kwallet-query 0 'kwallet cookies' 'x'`);
  check("missing + not needed is informational", /^\[--\] +kwallet-query = missing, not needed/.test(notNeeded), true);
  check("missing + not needed is no problem", notNeeded.endsWith("P="), true);
  const absOnly = cap(`abs gjs ${abs}/gjs 1 'search provider' 'no search'`);
  check("literal-only tool on PATH is still MISSING",
    absOnly.includes(`[MISS] gjs = MISSING - no search (found ${onPath}/gjs, but only ${abs}/gjs is used)`), true);
  check("app resolves the literal path when it exists",
    runFns(["_diag_app_tool_cmd"], `_diag_app_tool_cmd ${abs}/busctl busctl`, env).out, `${abs}/busctl`);
  check("app falls back to the bare name",
    runFns(["_diag_app_tool_cmd"], `_diag_app_tool_cmd ${abs}/nope busctl`, env).out, "busctl");
});

// ---------------------------------------------------------------- D2
console.log("D2: portal probe is the app's exact busctl call");
// What upstream 2.19675.1 runs (the fixed prefix of its busctl helper plus the
// get-property argument list of its generic portal-version helper, called with
// "GlobalShortcuts").
const APP_ARGV = ["--user", "--timeout=2", "get-property", "org.freedesktop.portal.Desktop",
  "/org/freedesktop/portal/desktop", "org.freedesktop.portal.GlobalShortcuts", "version"];
safe("D2", () => {
  const root = join(scratch, "d2");
  const argFile = join(root, "argv");
  const fake = (name, body) => {
    const p = join(root, name);
    writeExe(p, `#!/bin/sh\nfor a in "$@"; do printf '%s\\n' "$a"; done > ${argFile}\n${body}\n`);
    return p;
  };
  const env = { PATH: coreBin };
  const probe = (bin) => runFns(["_diag_portal_probe_app"], `_diag_portal_probe_app ${bin}`, env).out;
  check("answering portal -> yes + version", probe(fake("ok", "echo 'u 1'")), "yes 1");
  check("argv is the app's, argument for argument",
    readFileSync(argFile, "utf8").trim().split("\n").join(" "), APP_ARGV.join(" "));
  check("error reply -> no + first line",
    probe(fake("err", "echo 'No such interface' >&2; exit 1")), "no (No such interface)");
  check("version 0 is no, as the app's >0 test",
    probe(fake("zero", "echo 'u 0'")), "no (portal reports version 0)");
  check("output without a u-typed version is no",
    probe(fake("junk", "echo 's \"1\"'")).startsWith("no"), true);
  check("missing busctl -> cannot exec", probe(join(root, "absent")), `no (cannot exec ${join(root, "absent")})`);
  // It sleeps far longer than the harness waits for it: an answer is the proof
  // of the limit, whatever the load.
  check("hang -> no answer within 3 s", probe(fake("hang", "exec sleep 600")), "no (no answer within 3 s)");
  // Cross-check against the pristine bundle when one is extracted locally.
  const build = join(process.env.CDB_BUNDLE_DIR || join(repo, "tmp", "app.asar.contents"), ".vite", "build");
  if (existsSync(build)) {
    const text = readdirSync(build).filter((f) => /^index.*\.js$/.test(f))
      .map((f) => readFileSync(join(build, f), "latin1")).join("\n");
    const prefix = /["`]\/usr\/bin\/busctl["`],\[["`]--user["`],["`]--timeout=2["`],\.\.\.[\w$]+\]/.test(text);
    const q = (s) => `["\`]${s.replace(/[.\/]/g, "\\$&")}["\`]`;
    // The interface is a template over the helper's parameter; the helper must
    // also be called with "GlobalShortcuts".
    const [gp, dest, obj, iface, prop] = APP_ARGV.slice(2);
    const helper = new RegExp(`function ([\\w$]+)\\(([\\w$]+)\\)\\{try\\{let [\\w$]+=await [\\w$]+\\(\\[`
      + [gp, dest, obj].map(q).join(",")
      + `,\`${iface.replace(/GlobalShortcuts$/, "").replace(/\./g, "\\.")}\\$\\{\\2\\}\`,${q(prop)}\\]\\)`).exec(text);
    const called = !!helper && new RegExp(`(?<![\\w$])${helper[1].replace(/\$/g, "\\$")}\\(["\`]GlobalShortcuts["\`]\\)`).test(text);
    check("bundle: busctl helper prefix unchanged", prefix, true);
    check("bundle: GlobalShortcuts get-property argv unchanged", called, true);
  } else {
    console.log("  NOTE no extracted bundle; argv pinned to upstream 2.19675.1 only");
  }
});

// ---------------------------------------------------------------- D3
console.log("D3: bridges must run, with the preamble's causes and hints");
safe("D3", () => {
  const root = join(scratch, "d3");
  const env = { PATH: coreBin };
  const runs = (bin) => runFns(["_diag_elf_foreign", "_diag_bridge_runs"], `_diag_bridge_runs ${bin} X11_BRIDGE_BIN`, env).out;
  writeExe(join(root, "ok"), "#!/bin/sh\necho 'x11-bridge 0.1.0'\n");
  check("working bridge", runs(join(root, "ok")), "ok x11-bridge 0.1.0");
  writeExe(join(root, "glibc"), "#!/bin/sh\necho \"./b: /lib/libc.so.6: version \\`GLIBC_2.39' not found\" >&2\nexit 1\n");
  check("old glibc names the floor", /needs glibc >= 2\.39/.test(runs(join(root, "glibc"))), true);
  writeExe(join(root, "pw"), "#!/bin/sh\necho 'symbol lookup error: ./b: undefined symbol: pw_stream_get_nsec' >&2\nexit 127\n");
  check("old PipeWire names PipeWire", /needs PipeWire >= 1\.0\.5/.test(runs(join(root, "pw"))), true);
  writeExe(join(root, "lib"), "#!/bin/sh\necho './b: error while loading shared libraries: libfoo.so.1: cannot open shared object file' >&2\nexit 127\n");
  check("missing library is named", /missing shared library libfoo\.so\.1/.test(runs(join(root, "lib"))), true);
  // A missing interpreter makes the kernel return ENOENT, like a foreign ELF loader.
  writeExe(join(root, "interp"), "#!/nonexistent/ld-linux.so.2\n");
  const interp = runs(join(root, "interp"));
  check("foreign loader -> ENOENT cause", /ENOENT although the file exists/.test(interp), true);
  check("foreign loader hint names the override", /set X11_BRIDGE_BIN/.test(interp), true);
  writeExe(join(root, "arch"), "\x7fELF\x02\x01\x01garbage-not-a-real-elf");
  check("wrong architecture -> exec format error", /^FAIL exec format error/.test(runs(join(root, "arch"))), true);
  writeExe(join(root, "hang"), "#!/bin/sh\nexec sleep 600\n");
  check("hanging bridge", /^FAIL no answer to --version within 3 s/.test(runs(join(root, "hang"))), true);
});

// ---------------------------------------------------------------- D4
console.log("D4: the app's own Wayland test");
safe("D4", () => {
  const w = (env) => runFns(["_diag_app_is_wayland"], "_diag_app_is_wayland && echo y || echo n",
    { PATH: coreBin, ...env }).out;
  check("wayland", w({ XDG_SESSION_TYPE: "wayland" }), "y");
  check("x11 with WAYLAND_DISPLAY is not wayland", w({ XDG_SESSION_TYPE: "x11", WAYLAND_DISPLAY: "w" }), "n");
  check("unset type falls back to WAYLAND_DISPLAY", w({ WAYLAND_DISPLAY: "w" }), "y");
  check("nothing set", w({}), "n");
});

// ---------------------------------------------------------------- D5
console.log("D5: the real --diagnose in a fake install");
function fakeTree(dir, bridges) {
  writeExe(join(dir, "claude"), "#!/bin/sh\nexit 0\n");
  writeFileSync(join(dir, "version"), "44.4.3\n");
  mkdirSync(join(dir, "resources"), { recursive: true });
  writeFileSync(join(dir, "resources", "app.asar"), "asar");
  for (const [name, body] of Object.entries(bridges)) writeExe(join(dir, "resources", name), body);
  return join(dir, "claude");
}
safe("D5", () => {
  const root = join(scratch, "d5");
  const home = join(root, "home");
  mkdirSync(home, { recursive: true });
  const ok = (n) => `#!/bin/sh\necho '${n} 0.1.0'\n`;
  const electron = fakeTree(join(root, "tree"), {
    "x11-bridge": ok("x11-bridge"),
    "wlroots-bridge": ok("wlroots-bridge"),
    "gnome-portal-bridge": "#!/bin/sh\necho \"./b: version \\`GLIBC_2.39' not found\" >&2\nexit 1\n",
    // kwin-portal-bridge left out: MISSING, but not used on a GNOME session.
  });
  const r = spawnSync(BASH, [launcherPath, "--diagnose"], {
    env: { PATH: "/usr/bin:/bin", HOME: home, CLAUDE_ELECTRON: electron,
           XDG_RUNTIME_DIR: join(root, "run"), XDG_SESSION_TYPE: "tty",
           WAYLAND_DISPLAY: "wayland-9", XDG_CURRENT_DESKTOP: "GNOME" },
    encoding: "utf8", timeout: 90000,
  });
  const out = r.stdout || "";
  check("exit status", r.status, 0);
  if (r.status !== 0) console.log(out + (r.stderr || ""));
  check("raw session type is kept next to the normalized one",
    out.includes("XDG_SESSION_TYPE = wayland (as passed to the app; raw from the session: tty)"), true);
  check("host capabilities section", out.includes("--- Host capabilities"), true);
  check("every probed tool has a line",
    ["busctl", "secret-tool", "kwallet-query", "xdg-open", "gjs", "python3", "socat"]
      .every((t) => new RegExp(`^\\[(ok|MISS|--)\\] +${t} = `, "m").test(out)), true);
  check("tray host line", /^\[(ok|MISS|--|\?\?)\] +tray host = /m.test(out), true);
  check("all four bridges are run",
    ["x11-bridge", "wlroots-bridge", "gnome-portal-bridge", "kwin-portal-bridge"]
      .every((b) => out.includes(`${b} runs = `)), true);
  check("unrunnable session bridge is reported with its hint",
    /gnome-portal-bridge runs = CANNOT RUN - exit 1: .*needs glibc >= 2\.39.*\(used on this session\)/.test(out), true);
  const problems = out.slice(out.indexOf("--- Problems found ---"));
  check("problems list closes the report", out.trimEnd().endsWith(problems.trimEnd()) && problems.length > 0, true);
  check("unrunnable gnome bridge is a problem", /^- gnome-portal-bridge at .* cannot run/m.test(problems), true);
  check("unused missing kwin bridge is not a problem", problems.includes("kwin-portal-bridge"), false);
  // No session bus in this environment: the app's probe cannot answer, and on
  // a Wayland session that disables every global shortcut.
  check("portal probe failure is a problem on Wayland", /^- GlobalShortcuts portal probe fails/m.test(problems), true);
  // Fonts: the section is always there; with the host's fontconfig intact it
  // reports a sans-serif match and no font problem.
  check("fonts section", out.includes("--- Fonts (fontconfig, as the app sees it) ---"), true);
  check("FONTCONFIG_FILE reported unset", /^FONTCONFIG_FILE = \(unset\)$/m.test(out), true);
  check("no font problem with an intact fontconfig", /^- (FONTCONFIG_|fontconfig finds no fonts)/m.test(problems), false);
  const um = spawnSync(BASH, [launcherPath, "--diagnose"], {
    env: { PATH: "/usr/bin:/bin", HOME: home, CLAUDE_ELECTRON: electron,
           XDG_RUNTIME_DIR: join(root, "run"), XDG_SESSION_TYPE: "wayland",
           WAYLAND_DISPLAY: "wayland-9", XDG_CURRENT_DESKTOP: "umbriel", UMBRIEL_SOCKET: "/x" },
    encoding: "utf8", timeout: 90000,
  });
  check("Umbriel: wlroots-bridge is the session's bridge",
    /^wlroots-bridge runs = ok .*\(used on this session\)$/m.test(um.stdout || ""), true);
});

// ---------------------------------------------------------------- D5b
// A FONTCONFIG_FILE that points nowhere is what leaves the app without a
// single system font (#281, #282): --diagnose names the variable, and the
// launch path drops it for the app.
console.log("D5b: --diagnose with a FONTCONFIG_FILE that points nowhere");
safe("D5b", () => {
  const root = join(scratch, "d5b");
  const home = join(root, "home");
  mkdirSync(home, { recursive: true });
  const electron = fakeTree(join(root, "tree"), {});
  const r = spawnSync(BASH, [launcherPath, "--diagnose"], {
    env: { PATH: "/usr/bin:/bin", HOME: home, CLAUDE_ELECTRON: electron,
           XDG_RUNTIME_DIR: join(root, "run"), XDG_SESSION_TYPE: "wayland",
           WAYLAND_DISPLAY: "wayland-9", XDG_CURRENT_DESKTOP: "KDE",
           FONTCONFIG_FILE: "/nonexistent/claude-test/fonts.conf",
           FONTCONFIG_PATH: "/nonexistent/claude-test:/nonexistent/claude-test2" },
    encoding: "utf8", timeout: 90000,
  });
  const out = r.stdout || "";
  check("exit status", r.status, 0);
  check("missing FONTCONFIG_FILE is marked", out.includes("FONTCONFIG_FILE = /nonexistent/claude-test/fonts.conf (MISSING)"), true);
  check("FONTCONFIG_PATH without an existing dir is marked", out.includes("FONTCONFIG_PATH = /nonexistent/claude-test:/nonexistent/claude-test2 (MISSING)"), true);
  const problems = out.slice(out.indexOf("--- Problems found ---"));
  check("FONTCONFIG_FILE is a problem", /^- FONTCONFIG_FILE points to a missing path/m.test(problems), true);
  check("FONTCONFIG_PATH is a problem", /^- FONTCONFIG_PATH points to a missing path/m.test(problems), true);
  // The helper itself, as the launch path calls it: unusable values fail, an
  // existing path and a relative file name pass.
  const fns = runFns(["_fontconfig_var_usable"],
    `FONTCONFIG_FILE=/nonexistent/claude-test/fonts.conf; _fontconfig_var_usable FONTCONFIG_FILE && echo A=usable || echo A=unusable;` +
    `FONTCONFIG_FILE=/etc/fonts/fonts.conf; _fontconfig_var_usable FONTCONFIG_FILE && echo B=usable || echo B=unusable;` +
    `FONTCONFIG_FILE=local.conf; _fontconfig_var_usable FONTCONFIG_FILE && echo C=usable || echo C=unusable;` +
    `FONTCONFIG_PATH=/nonexistent/claude-test:/etc/fonts; _fontconfig_var_usable FONTCONFIG_PATH && echo D=usable || echo D=unusable;` +
    `unset FONTCONFIG_SYSROOT; _fontconfig_var_usable FONTCONFIG_SYSROOT && echo E=usable || echo E=unusable`, {}).out;
  check("helper: missing absolute file is unusable", fns.includes("A=unusable"), true);
  check("helper: existing file is usable", fns.includes("B=usable"), existsSync("/etc/fonts/fonts.conf"));
  check("helper: relative file name is left alone", fns.includes("C=usable"), true);
  check("helper: path list with one existing dir is usable", fns.includes("D=usable"), existsSync("/etc/fonts"));
  check("helper: unset variable is usable", fns.includes("E=usable"), true);

  // Colon lists are split without globbing: an entry with `*` is one literal path.
  const gl = join(scratch, "d5glob");
  mkdirSync(join(gl, "real"), { recursive: true });
  const globRun = (list) => runFns(["_fontconfig_var_usable"],
    `FONTCONFIG_PATH=${JSON.stringify(list)}; _fontconfig_var_usable FONTCONFIG_PATH && echo usable || echo unusable`,
    { PATH: "/usr/bin:/bin" }).out;
  check("helper: `*` entry is NOT glob-expanded onto a sibling dir", globRun(join(gl, "*")), "unusable");
  check("helper: `*` entry is unusable even after a missing entry", globRun(`/nonexistent/claude-test:${join(gl, "*")}`), "unusable");
  mkdirSync(join(gl, "*"), { recursive: true });
  check("helper: a directory literally named `*` is found", globRun(join(gl, "*")), "usable");
  check("helper: empty entries are skipped, real dir still found", globRun(`::${join(gl, "real")}:`), "usable");
});

// ---------------------------------------------------------------- D5d
// --diagnose shows how each bridge filters screenshots, from its doctor JSON
// alone (nothing is captured): `  screenshot filter: ...`.
console.log("D5d: screenshot filter line per bridge, from doctor");
safe("D5d", () => {
  const root = join(scratch, "d5d");
  const home = join(root, "home");
  mkdirSync(home, { recursive: true });
  const stub = (name, doc) => doc === null
    ? `#!/bin/sh\ncase "$1" in --version) echo '${name} 1';; doctor) exit 1;; *) exit 2;; esac\n`
    : `#!/bin/sh\ncase "$1" in --version) echo '${name} 1';; doctor) cat <<'JSON'\n${JSON.stringify(doc, null, 2)}\nJSON\n;; *) exit 2;; esac\n`;
  const base = (backend) => ({ contract: 1, backend, session_match: false, backend_reachable: true, backend_error: null,
    session_supported: false, restore_token_present: false, restore_token_path: null, daemon_running: false, session_socket: null });
  const trees = {
    toplevel: { "wlroots-bridge": { ...base("wlroots"), screenshot_mask: true, screenshot_mask_mode: "toplevel",
      screenshot_mask_protocol: "ext-image-copy-capture-v1", screenshot_mask_gaps: ["popups_outside_window"] } },
    output: { "wlroots-bridge": { ...base("wlroots"), screenshot_mask: true, screenshot_mask_mode: "output",
      screenshot_mask_protocol: null, screenshot_mask_gaps: ["popups", "layer_shell_top_overlay"] } },
    old: { "wlroots-bridge": { ...base("wlroots"), screenshot_mask: true, screenshot_mask_gaps: ["popups"] } },
    x11: { "x11-bridge": { ...base("x11"), capabilities: { screenshot_mask: true, screenshot_mask_ignore: true } } },
    none: { "kwin-portal-bridge": base("kwin-portal") },
    niri: { "wlroots-bridge": { ...base("wlroots"), screenshot_mask: false, screenshot_mask_mode: null, screenshot_mask_protocol: null, screenshot_mask_gaps: [] } },
    failed: { "wlroots-bridge": null },
  };
  const lineOf = (key) => {
    const bridges = {};
    for (const [n, d] of Object.entries(trees[key])) bridges[n] = stub(n, d);
    const electron = fakeTree(join(root, key), bridges);
    const r = spawnSync(BASH, [launcherPath, "--diagnose"], {
      env: { PATH: "/usr/bin:/bin", HOME: home, CLAUDE_ELECTRON: electron, XDG_RUNTIME_DIR: join(root, "run"),
             XDG_SESSION_TYPE: "wayland", WAYLAND_DISPLAY: "wayland-9", XDG_CURRENT_DESKTOP: "sway" },
      encoding: "utf8", timeout: 90000 });
    return (r.stdout || "").split("\n").filter((l) => l.startsWith("  screenshot filter:"));
  };
  const one = (l) => JSON.stringify(l);
  check("wlroots toplevel: per window, protocol, gaps", one(lineOf("toplevel")),
    one(["  screenshot filter: per window (ext-image-copy-capture-v1); cannot cover: popups_outside_window"]));
  check("wlroots output: whole screen, gaps", one(lineOf("output")),
    one(["  screenshot filter: whole screen, only approved windows kept; cannot cover: popups, layer_shell_top_overlay"]));
  check("old wlroots without a mode: whole screen", one(lineOf("old")),
    one(["  screenshot filter: whole screen, only approved windows kept; cannot cover: popups"]));
  check("x11 with mask and ignore", one(lineOf("x11")),
    one(["  screenshot filter: whole screen, only approved windows kept; can ignore Claude's own overlay windows"]));
  check("bridge without mask keys (kwin-portal-bridge: KDE filters through upstream's own handling): no filter line", one(lineOf("none")), "[]");
  check("wlroots-bridge that cannot mask here (niri): does not filter", one(lineOf("niri")),
    one(["  screenshot filter: none (this bridge does not filter)"]));
  check("failed doctor: no filter line", one(lineOf("failed")), "[]");
});

// ---------------------------------------------------------------- D5c
// --diagnose must not start an activatable kwalletd on a desktop that does not
// use KWallet (#330): the `wallets` method call is only made on KDE, when
// kwalletd already has an owner, or when a kwallet store was asked for. The
// stubs log their full argv; NameHasOwner goes to org.freedesktop.DBus and is
// always allowed, anything else addressed to org.kde.kwalletd* is a real call.
console.log("D5c: --diagnose does not wake kwalletd on a non-KDE desktop");
safe("D5c", () => {
  const root = join(scratch, "d5c");
  const home = join(root, "home");
  mkdirSync(home, { recursive: true });
  const electron = fakeTree(join(root, "tree"), {});
  const bin = join(root, "bin");
  const sh = (body) => `#!/bin/sh\nprintf '%s\\n' "$*" >> "$STUB_LOG"\n${body}\n`;
  const owned = `[ "$last" = "$STUB_OWNED" ]`;
  const stubs = {
    busctl: sh(`for last; do :; done\ncase "$*" in\n  *NameHasOwner*) if ${owned}; then echo 'b true'; else echo 'b false'; fi; exit 0;;\n  *ListActivatableNames*) echo 'as 0'; exit 0;;\nesac\nexit 1`),
    "dbus-send": sh(`for last; do :; done\ncase "$*" in\n  *NameHasOwner*) if [ "\${last#string:}" = "$STUB_OWNED" ]; then echo '   boolean true'; else echo '   boolean false'; fi; exit 0;;\nesac\nexit 1`),
    gdbus: sh(`for last; do :; done\ncase "$*" in\n  *NameHasOwner*) if ${owned}; then echo '(true,)'; else echo '(false,)'; fi; exit 0;;\nesac\nexit 1`),
  };
  const NOT_ASKED = "kwalletd answers on session bus = not asked (not a KDE session and kwalletd is not running)";
  // Tools in `only` answer; the others are shadowed by a stub that cannot.
  const run = (name, { de, owned = "", args = [], only, store }) => {
    const dir = join(bin, name);
    const log = join(root, `${name}.log`);
    for (const t of Object.keys(stubs))
      writeExe(join(dir, t), !only || only === t ? stubs[t] : "#!/bin/sh\nexit 1\n");
    writeFileSync(log, "");
    const env = { PATH: `${dir}:/usr/bin:/bin`, HOME: home, CLAUDE_ELECTRON: electron,
                  XDG_RUNTIME_DIR: join(root, "run"), XDG_SESSION_TYPE: "wayland",
                  WAYLAND_DISPLAY: "wayland-9", XDG_CURRENT_DESKTOP: de,
                  STUB_LOG: log, STUB_OWNED: owned };
    if (store) env.CLAUDE_PASSWORD_STORE = store;
    const r = spawnSync(BASH, [launcherPath, "--diagnose", ...args], { env, encoding: "utf8", timeout: 90000 });
    const calls = readFileSync(log, "utf8").split("\n").filter(Boolean);
    return {
      line: ((r.stdout || "").match(/^kwalletd answers on session bus = .*$/m) || [""])[0],
      wallets: calls.some((c) => /\bwallets\b/.test(c)),
      kwalletCalls: calls.filter((c) => c.includes("org.kde.kwalletd") && !c.includes("NameHasOwner")),
    };
  };
  const none = (a) => JSON.stringify(a);
  const c1 = run("c1", { de: "Hyprland" });
  check("non-KDE, not owned: the line says not asked", c1.line, NOT_ASKED);
  check("non-KDE, not owned: no call addressed to kwalletd", none(c1.kwalletCalls), "[]");
  check("non-KDE, not owned: no wallets call", c1.wallets, false);
  for (const t of ["busctl", "dbus-send", "gdbus"]) {
    const c = run(`c1-${t}`, { de: "Hyprland", only: t });
    check(`non-KDE, only ${t} answers: not asked`, c.line, NOT_ASKED);
    check(`non-KDE, only ${t} answers: no call addressed to kwalletd`, none(c.kwalletCalls), "[]");
  }
  const c2 = run("c2", { de: "KDE" });
  check("KDE: the real probe answers yes or no", /= (yes|no)$/.test(c2.line), true);
  check("KDE: wallets call made", c2.wallets, true);
  const c2b = run("c2b", { de: "ubuntu:KDE" });
  check("KDE as one component of the list: wallets call made", c2b.wallets, true);
  const c3 = run("c3", { de: "Hyprland", owned: "org.kde.kwalletd6" });
  check("non-KDE, kwalletd6 owned: wallets call made", c3.wallets, true);
  check("non-KDE, kwalletd6 owned: the real probe answers", /= (yes|no)$/.test(c3.line), true);
  const c4 = run("c4", { de: "Hyprland", args: ["--password-store=kwallet6"] });
  check("non-KDE, --password-store=kwallet6: wallets call made", c4.wallets, true);
  const c4b = run("c4b", { de: "Hyprland", store: "kwallet5" });
  check("non-KDE, CLAUDE_PASSWORD_STORE=kwallet5: wallets call made", c4b.wallets, true);
  const c4c = run("c4c", { de: "Hyprland", args: ["--password-store=gnome-libsecret"] });
  check("non-KDE, another forced store: not asked", c4c.line, NOT_ASKED);
});

// ---------------------------------------------------------------- D6
console.log("D6: --diagnose and --help change nothing on disk");
// Both are read-only reports. They used to run the per-profile binary refresh
// (up to a ~200 MB copy into ~/.local/lib) and the AppImage desktop
// integration before dispatching. The launcher's own log under
// $XDG_CACHE_HOME/claude-desktop is the one thing allowed to change.
function snapshot(dir, skip) {
  const out = {};
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (p === skip) continue;
      const st = lstatSync(p);
      out[p] = e.isSymbolicLink() ? `l:${readlinkSync(p)}` : `${st.size}:${st.mtimeMs}`;
      if (e.isDirectory()) walk(p);
    }
  };
  walk(dir);
  return out;
}
safe("D6 profile refresh", () => {
  const root = join(scratch, "d6");
  const home = join(root, "home");
  const treeA = fakeTree(join(root, "treeA"), {});
  const treeB = fakeTree(join(root, "treeB"), {});
  const libDir = join(home, ".local", "lib", "claude-desktop");
  mkdirSync(libDir, { recursive: true });
  // A profile made from tree A; the launcher now points at tree B, so a
  // launch would refresh it ("mirrors a different install").
  const setup = spawnSync(BASH, ["-c", [
    "set -euo pipefail", "APP_ID=claude", "log() { :; }",
    fn("_materialise_profile_binary"), fn("_mirror_profile_siblings"),
    `_materialise_profile_binary "${treeA}" "${libDir}/claude-work"`,
    `_mirror_profile_siblings "${dirname(treeA)}" "${libDir}" claude`,
  ].join("\n")], { env: { PATH: "/usr/bin:/bin", HOME: home }, encoding: "utf8" });
  check("profile fixture created", setup.status, 0);
  const cache = join(home, ".cache");
  const before = snapshot(home, cache);
  for (const sub of ["--help", "--diagnose"]) {
    const r = spawnSync(BASH, [launcherPath, "--profile=work", sub], {
      env: { PATH: "/usr/bin:/bin", HOME: home, CLAUDE_ELECTRON: treeB,
             XDG_RUNTIME_DIR: join(root, "run"), DISPLAY: ":99" },
      encoding: "utf8", timeout: 90000,
    });
    check(`${sub} exit status`, r.status, 0);
    check(`${sub} leaves HOME untouched`, JSON.stringify(snapshot(home, cache)), JSON.stringify(before));
    check(`${sub} does not refresh the profile`, /Refreshing/.test(r.stderr || ""), false);
  }
  // A real launch still heals the profile (the fake Electron just exits 0).
  const launch = spawnSync(BASH, [launcherPath, "--profile=work"], {
    env: { PATH: "/usr/bin:/bin", HOME: home, CLAUDE_ELECTRON: treeB,
           XDG_RUNTIME_DIR: join(root, "run"), DISPLAY: ":99", CLAUDE_KEEP_TTY: "1" },
    encoding: "utf8", timeout: 90000,
  });
  check("a launch exits with the fake Electron's status", launch.status, 0);
  check("a launch still refreshes the stale profile",
    readlinkSync(join(libDir, "resources")), join(dirname(treeB), "resources"));
});
safe("D6 rpm", () => {
  // Debian/Ubuntu hosts with the rpm tool but no rpm database get ~/.rpmdb on
  // the first query; every rpm -q in --diagnose must be gated on a real db.
  const q = launcherSrc.match(/^.*rpm -q .*$/gm) || [];
  check("--diagnose queries rpm", q.length > 0, true);
  check("every rpm -q is gated on _diag_has_rpmdb", q.every((l) => l.includes("_diag_has_rpmdb &&")), true);
});
safe("D6 ordering", () => {
  // The AppImage integration is skipped whenever a system .desktop exists,
  // so a behavioral test would pass on a machine that has the package
  // installed. Pin the order instead: both side effects sit after the
  // subcommand case (so --help and friends exit first) and are skipped when
  // --diagnose was requested (it is deferred past them).
  const at = (s) => launcherSrc.indexOf(s);
  const caseEnd = at("        _diagnose_requested=1\n        ;;\nesac\n");
  check("subcommand case end found", caseEnd > 0, true);
  const guard = (call) => {
    const i = at(`\n    ${call}\n`);
    const cond = launcherSrc.lastIndexOf("\nif [[", i);
    return i > caseEnd && launcherSrc.slice(cond, i).includes('-z "${_diagnose_requested:-}"');
  };
  check("profile refresh: after the case, skipped for --diagnose",
    guard("_refresh_profile_binary_if_stale || true"), true);
  check("AppImage integration: after the case, skipped for --diagnose",
    guard("_appimage_integrate quiet || true"), true);
});

// ---------------------------------------------------------------- D7
// --reset-screen-sharing runs each bundled portal bridge's forget-session and
// says what happened in words; only a bridge that failed fails the command.
// The bridges print one JSON object: GNOME on one line, KDE pretty-printed.
console.log("D7: --reset-screen-sharing");
safe("D7", () => {
  const root = join(scratch, "d7");
  const home = join(root, "home");
  mkdirSync(home, { recursive: true });
  const reply = (json, code = 0) => `#!/bin/sh\n[ "$1" = --version ] && { echo 'b 0.1.0'; exit 0; }\n[ "$1" = forget-session ] || exit 9\ncat <<'EOF'\n${json}\nEOF\nexit ${code}\n`;
  const GNOME_OK = reply('{"ok":true,"ended":true,"daemon":"sigterm","token_removed":true,"token_path":"/s/gnome-portal-bridge/restore-token.json"}');
  const GNOME_NOTHING = reply('{"ok":true,"ended":true,"token_removed":false,"token_path":"/s/x"}');
  const KDE_NOTHING = reply('{\n  "daemon": "none",\n  "ended": false,\n  "ok": true,\n  "token_path": "/s/y",\n  "token_removed": false\n}');
  const KDE_FAIL = reply('{\n  "error": "failed to delete restore token /s/y: Is a directory (os error 21)",\n  "ok": false\n}', 1);
  const OLD = "#!/bin/sh\n[ \"$1\" = --version ] && { echo 'b 0.1.0'; exit 0; }\necho \"error: unrecognized subcommand '$1'\" >&2\nexit 2\n";
  const run = (name, bridges, extraEnv = {}) => {
    const electron = fakeTree(join(root, name), bridges);
    const r = spawnSync(BASH, [launcherPath, "--reset-screen-sharing"], {
      env: { PATH: "/usr/bin:/bin", HOME: home, CLAUDE_ELECTRON: electron, XDG_RUNTIME_DIR: join(root, "run"), ...extraEnv },
      encoding: "utf8", timeout: 60000,
    });
    return { status: r.status, out: (r.stdout || "") + (r.stderr || "") };
  };
  let r = run("both", { "gnome-portal-bridge": GNOME_OK, "kwin-portal-bridge": KDE_NOTHING });
  check("both bridges: exit 0", r.status, 0);
  check("GNOME line names the removed choice and the ended session",
    r.out.includes("GNOME screen sharing: remembered choice removed and the running screen-sharing session ended; the next Computer Use task will ask again."), true);
  check("KDE pretty-printed answer with nothing stored", r.out.includes("KDE screen sharing: nothing to reset."), true);
  check("GNOME without a daemon field ended nothing (ended:true is not trusted)",
    run("gnone", { "gnome-portal-bridge": GNOME_NOTHING }).out.includes("GNOME screen sharing: nothing to reset."), true);
  r = run("one", { "gnome-portal-bridge": GNOME_OK });
  check("one bridge missing: exit 0", r.status, 0);
  check("one bridge missing: only the present one reports", r.out.includes("GNOME screen sharing:") && !r.out.includes("KDE"), true);
  r = run("fail", { "gnome-portal-bridge": GNOME_OK, "kwin-portal-bridge": KDE_FAIL });
  check("ok:false: exit non-zero", r.status, 1);
  check("ok:false: the bridge's error is shown",
    r.out.includes("KDE screen sharing: reset FAILED - failed to delete restore token /s/y: Is a directory (os error 21)"), true);
  check("ok:false: the other bridge still ran", r.out.includes("GNOME screen sharing: remembered choice removed"), true);
  r = run("old", { "gnome-portal-bridge": OLD });
  check("older bridge without forget-session: exit 0", r.status, 0);
  check("older bridge without forget-session: said plainly",
    /GNOME screen sharing: this bridge cannot reset its remembered choice .*; update claude-desktop-extra\./.test(r.out), true);
  const oldOverride = join(root, "old-override");
  writeExe(oldOverride, OLD);
  r = run("old-ov", {}, { GNOME_PORTAL_BRIDGE_BIN: oldOverride });
  check("older bridge from an override: the variable is named, not the package",
    r.out.includes(`GNOME screen sharing: GNOME_PORTAL_BRIDGE_BIN points to a bridge without forget-session (${oldOverride}); update that bridge.`), true);
  r = run("none", {});
  check("no bridges: nothing to reset", /No Computer Use bridge with a screen-sharing session found in .*; nothing to reset\./.test(r.out) && r.status === 0, true);
  // The app's *_BRIDGE_BIN override wins over resources/, as in js/cu_mode_preamble.js.
  const override = join(root, "override-kwin");
  writeExe(override, KDE_FAIL);
  r = run("override", { "kwin-portal-bridge": KDE_NOTHING }, { KWIN_PORTAL_BRIDGE_BIN: override });
  check("KWIN_PORTAL_BRIDGE_BIN override is used", r.status === 1 && r.out.includes("reset FAILED"), true);
});

// ---------------------------------------------------------------- D8
console.log("D8: --diagnose with contract-0 portal bridges (the pre-contract checks)");
safe("D8", () => {
  const root = join(scratch, "d8");
  const home = join(root, "home");
  const state = join(root, "state");
  mkdirSync(home, { recursive: true });
  mkdirSync(join(state, "kwin-portal-bridge"), { recursive: true });
  writeFileSync(join(state, "kwin-portal-bridge", "restore-token.json"), "{}");
  // forget-session would delete the grant: --diagnose must never call it, and
  // session-start would open the portal: it must never be called either.
  const gnome = `#!/bin/sh
case "$1" in
  --version) echo 'gnome-portal-bridge 0.1.0' ;;
  doctor) echo '{"restore_token_present":true,"daemon_running":true}' ;;
  screens) echo '[{"id":"eDP-1","geometry":{"x":0,"y":0,"width":1,"height":1},"is_primary":true,"is_shared":true},{"id":"HDMI-1","geometry":{"x":1,"y":0,"width":1,"height":1},"is_primary":false,"is_shared":false}]' ;;
  quick-write) exit 0 ;; # the passive look of the Quick write section
  forget-session) [ "$2" = --help ] && exit 0; echo "unexpected $*" >> "${root}/forbidden"; exit 1 ;;
  *) echo "unexpected $1" >> "${root}/forbidden"; exit 1 ;;
esac
`;
  const kwin = `#!/bin/sh
case "$1" in
  --version) echo 'kwin-portal-bridge 0.1.0' ;;
  doctor) echo "error: unrecognized subcommand 'doctor'" >&2; exit 2 ;;
  windows) echo '[]' ;;
  forget-session) [ "$2" = --help ] && exit 0; echo "unexpected $*" >> "${root}/forbidden"; exit 1 ;;
  *) echo "unexpected $1" >> "${root}/forbidden"; exit 1 ;;
esac
`;
  const electron = fakeTree(join(root, "tree"), { "gnome-portal-bridge": gnome, "kwin-portal-bridge": kwin });
  const r = spawnSync(BASH, [launcherPath, "--diagnose"], {
    env: { PATH: "/usr/bin:/bin", HOME: home, CLAUDE_ELECTRON: electron, XDG_STATE_HOME: state,
           XDG_RUNTIME_DIR: join(root, "run"), XDG_SESSION_TYPE: "wayland",
           WAYLAND_DISPLAY: "wayland-9", XDG_CURRENT_DESKTOP: "GNOME" },
    encoding: "utf8", timeout: 90000,
  });
  const out = r.stdout || "";
  check("exit status", r.status, 0);
  const sec = out.slice(out.indexOf("--- Computer Use bridges (CLI contract) ---"), out.indexOf("--- Local Cowork VM"));
  check("section present", sec.length > 0, true);
  const g = sec.slice(sec.indexOf("[gnome-portal-bridge]"), sec.indexOf("[kwin-portal-bridge]"));
  const k = sec.slice(sec.indexOf("[kwin-portal-bridge]"));
  check("contract 0 is named", g.includes("doctor: contract 0") && k.includes("doctor: contract 0"), true);
  check("GNOME grant from its (pre-contract) doctor", g.includes("remembered choice = yes"), true);
  check("GNOME daemon from its doctor", g.includes("session daemon = running"), true);
  check("GNOME screens on a GNOME Wayland session", g.includes("gnome-portal-bridge screens = ok"), true);
  check("shared monitor", g.includes("monitor eDP-1 = shared"), true);
  check("unshared monitor", g.includes("monitor HDMI-1 = NOT SHARED"), true);
  check("KDE grant from its token file", k.includes("remembered choice = yes"), true);
  check("KDE daemon from its socket", k.includes("session daemon = not running"), true);
  check("the reset flag is named", sec.includes("claude-desktop --reset-screen-sharing"), true);
  check("no state-changing bridge call", existsSync(join(root, "forbidden")) ? readFileSync(join(root, "forbidden"), "utf8") : "", "");
});

// ---------------------------------------------------------------- D9
// Bridges on the CLI contract (docs/computer-use-bridge-contract.md): the
// launcher knows them only through doctor - including a bridge it has never
// heard of - and reads pretty-printed JSON without jq or python3.
console.log("D9: contract-1 bridges, discovered generically");
const doctorJson = (name, o) => JSON.stringify({
  contract: 1, bridge: name, version: "2.0.0", backend: o.backend,
  session_match: !!o.match, backend_reachable: o.reachable !== false,
  backend_error: o.reachable === false ? "cannot open display" : null,
  session_supported: !!o.supported, restore_token_present: !!o.token,
  restore_token_path: o.supported ? `/s/${name}/restore-token.json` : null,
  daemon_running: !!o.daemon, session_socket: o.supported ? `/r/${name}/session.sock` : null,
  ...(o.stopped === undefined ? {} : { stopped_by_user: o.stopped }),
  extra_key: { nested: true },
}, null, 2);
// A stub bridge: logs "<name> <subcommand>" to calls, answers from o.
function contractStub(name, o, calls) {
  const reply = (sub, text) => `  ${sub}) cat <<'JSON'\n${text}\nJSON\n  ;;\n`;
  return `#!/bin/sh\necho "${name} $1" >> '${calls}'\ncase "$1" in\n` +
    `  --version) echo '${name} 2.0.0' ;;\n` +
    (o.contract0 ? `  doctor) echo "error: unrecognized subcommand 'doctor'" >&2; exit 2 ;;\n` : reply("doctor", doctorJson(name, o))) +
    reply("screens", o.screens || "[]") +
    reply("forget-session", o.forget || '{"ok":true,"ended":false,"daemon":"none","token_removed":false,"token_path":null}') +
    `  *) exit 2 ;;\nesac\n`;
}
safe("D9", () => {
  const root = join(scratch, "d9");
  const home = join(root, "home");
  mkdirSync(home, { recursive: true });
  const calls = join(root, "calls");
  const PRETTY_SCREENS = JSON.stringify([
    { id: "eDP-1", name: "eDP-1", geometry: { x: 0, y: 0, width: 1920, height: 1080 }, is_primary: true, is_shared: true },
    { id: "DP-2", name: "DP-2", geometry: { x: 1920, y: 0, width: 2560, height: 1440 }, is_primary: false, is_shared: false },
  ], null, 2);
  const electron = fakeTree(join(root, "tree"), {
    "x11-bridge": contractStub("x11-bridge", { backend: "x11", match: true, reachable: false,
      screens: '[{"id":"X","name":"X","geometry":{"x":0,"y":0,"width":1,"height":1}}]' }, calls),
    "wlroots-bridge": contractStub("wlroots-bridge", { backend: "wlroots" }, calls),
    "gnome-portal-bridge": contractStub("gnome-portal-bridge", { backend: "gnome-portal", match: true, supported: true,
      token: true, daemon: true, stopped: true, screens: PRETTY_SCREENS,
      forget: '{\n  "ok": true,\n  "ended": true,\n  "daemon": "shutdown-requested",\n  "token_removed": true,\n  "token_path": "/s/g"\n}' }, calls),
    "kwin-portal-bridge": contractStub("kwin-portal-bridge", { backend: "kwin-portal", supported: true, stopped: false,
      forget: '{\n  "ok": true,\n  "ended": false,\n  "daemon": "none",\n  "token_removed": false,\n  "token_path": "/s/k"\n}' }, calls),
    "foo-bridge": contractStub("foo-bridge", { backend: "foo", supported: true, token: true,
      forget: '{"ok":true,"ended":false,"daemon":"none","token_removed":true,"token_path":"/s/f"}' }, calls),
  });
  const env = { PATH: "/usr/bin:/bin", HOME: home, CLAUDE_ELECTRON: electron, XDG_RUNTIME_DIR: join(root, "run"),
                XDG_SESSION_TYPE: "wayland", WAYLAND_DISPLAY: "wayland-9", XDG_CURRENT_DESKTOP: "GNOME" };
  const called = () => existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n") : [];

  let r = spawnSync(BASH, [launcherPath, "--reset-screen-sharing"], { env, encoding: "utf8", timeout: 60000 });
  const out = (r.stdout || "") + (r.stderr || "");
  check("reset: exit 0", r.status, 0);
  check("reset: GNOME (daemon shutdown-requested counts as ended)",
    out.includes("GNOME screen sharing: remembered choice removed and the running screen-sharing session ended; the next Computer Use task will ask again."), true);
  check("reset: KDE", out.includes("KDE screen sharing: nothing to reset."), true);
  check("reset: an unknown bridge with a session is reset too",
    out.includes("foo-bridge screen sharing: remembered choice removed; the next Computer Use task will ask again."), true);
  const forgets = called().filter((l) => l.endsWith(" forget-session")).map((l) => l.split(" ")[0]).sort().join(",");
  check("reset: forget-session only where doctor says session_supported", forgets, "foo-bridge,gnome-portal-bridge,kwin-portal-bridge");

  rmSync(calls, { force: true });
  r = spawnSync(BASH, [launcherPath, "--diagnose"], { env, encoding: "utf8", timeout: 90000 });
  const d = r.stdout || "";
  check("diagnose: exit 0", r.status, 0);
  check("diagnose: the unknown bridge is run and listed", d.includes("foo-bridge runs = ok foo-bridge 2.0.0") && d.includes("[foo-bridge]"), true);
  check("diagnose: doctor's required keys, read from pretty-printed JSON",
    d.includes("  doctor: contract=1 backend=gnome-portal session_match=true backend_reachable=true backend_error=null " +
      "session_supported=true restore_token_present=true restore_token_path=/s/gnome-portal-bridge/restore-token.json " +
      "daemon_running=true session_socket=/r/gnome-portal-bridge/session.sock"), true);
  // Optional doctor key stopped_by_user: one line where it is true, none where
  // it is false (kwin) or absent (the others).
  const STOPPED_LINE = "  stopped_by_user: screen sharing was stopped by the user; the next Computer Use task starts it again";
  const section = (n) => { const i = d.indexOf(`[${n}] `); const j = d.indexOf("\n[", i + 1); return i < 0 ? "" : d.slice(i, j < 0 ? d.length : j); };
  check("diagnose: stopped_by_user true -> the stop is named", section("gnome-portal-bridge").includes(STOPPED_LINE), true);
  check("diagnose: stopped_by_user false or absent -> no line", d.split(STOPPED_LINE).length - 1, 1);
  const screensBy = called().filter((l) => l.endsWith(" screens")).map((l) => l.split(" ")[0]).sort().join(",");
  check("diagnose: screens only where session_match and the backend is reachable", screensBy, "gnome-portal-bridge");
  check("diagnose: an unreachable backend prints its reason instead",
    d.includes("  screens skipped: backend unreachable (cannot open display)"), true);
  check("diagnose: per-monitor sharing from pretty-printed screens",
    d.includes("    monitor eDP-1 = shared") && d.includes("    monitor DP-2 = NOT SHARED"), true);
  check("diagnose: no is_shared, no monitor lines", /\[x11-bridge\][\s\S]*?monitor X =/.test(d.slice(0, d.indexOf("[foo-bridge]") > 0 ? d.length : 0)), false);
  check("diagnose: never forget-session or session-start",
    called().some((l) => / (forget-session|session-start|session-end)$/.test(l)), false);
  check("diagnose: the reset is advertised (bridges with a session exist)", d.includes("claude-desktop --reset-screen-sharing forgets"), true);
  const problems = d.slice(d.indexOf("--- Problems found ---"));
  check("diagnose: an unreachable backend on this session is a problem",
    /^- x11-bridge serves this session but its backend is unreachable: cannot open display$/m.test(problems), true);

  // One bridge below the contract next to contract-1 ones.
  const root2 = join(root, "mixed");
  const calls2 = join(root2, "calls");
  mkdirSync(root2, { recursive: true });
  const electron2 = fakeTree(join(root2, "tree"), {
    "gnome-portal-bridge": contractStub("gnome-portal-bridge", { backend: "gnome-portal", supported: true }, calls2),
    "kwin-portal-bridge": contractStub("kwin-portal-bridge", { contract0: true,
      forget: '{\n  "daemon": "none",\n  "ended": false,\n  "ok": true,\n  "token_path": "/y",\n  "token_removed": true\n}' }, calls2),
    "wlroots-bridge": contractStub("wlroots-bridge", { contract0: true }, calls2),
  });
  r = spawnSync(BASH, [launcherPath, "--reset-screen-sharing"], { env: { ...env, CLAUDE_ELECTRON: electron2 }, encoding: "utf8", timeout: 60000 });
  check("contract 0: kwin-portal-bridge still reset by name",
    (r.stdout || "").includes("KDE screen sharing: remembered choice removed; the next Computer Use task will ask again."), true);
  const f2 = readFileSync(calls2, "utf8").split("\n").filter((l) => l.endsWith(" forget-session")).map((l) => l.split(" ")[0]).sort().join(",");
  check("contract 0: other pre-contract bridges are left alone", f2, "gnome-portal-bridge,kwin-portal-bridge");
});

// ---------------------------------------------------------------- D10
// scripts/check-bridge-contract.sh (CI) against stub bridges: a compliant
// pair passes, a bridge that deletes more than its token fails loudly.
console.log("D10: check-bridge-contract.sh");
safe("D10", () => {
  const PY = (spawnSync("sh", ["-c", "command -v python3"], { encoding: "utf8" }).stdout || "").trim();
  if (!PY) { console.log("  SKIP python3 not found"); return; }
  // Its settings reader: text with ,] or ,} inside is kept, real trailing commas go.
  const subs = launcherSrc.match(/^ {8}text = re\.sub\(.*$/gm) || [];
  const kept = spawnSync(PY, ["-I", "-c", `import json, re, sys\nraw = sys.stdin.buffer.read().decode()\n${subs.map((x) => x.trim()).join("\n")}\nprint(json.dumps(json.loads(text)))`], { encoding: "utf8", input: TRICKY_TEXT });
  let read = null;
  try { read = JSON.stringify(JSON.parse(kept.stdout)); } catch {}
  check("the settings reader keeps text with ,] and ,} inside", subs.length === 2 && read, JSON.stringify(TRICKY_KEPT));
  const checker = join(repo, "scripts", "check-bridge-contract.sh");
  // x11-bridge's doctor must also carry the #327 capabilities.
  const X11_CAPS = '{"screenshot_mask": true, "screenshot_mask_ignore": true, "compositing": null, "compositing_error": "no display"}';
  // Every bridge must answer ax-features with the set the bundled JS relies on.
  const AX = '{"ax_features":["find.v1","action.click","action.focus","action.set_text","find.identity","action.expect","find.window_ref","find.deadline","find.root","find.skeleton","action.ensure","action.scroll_to","action.set_value"]}';
  const stub = (name, supported, forgetRm = "rm -f \"$f\"", caps = X11_CAPS, ax = AX, qw = true) => `#!/bin/sh
NAME=${name}
case "$1" in
  --version) echo "$NAME 1.0.0" ;;${ax === null ? "" : `
  ax-features) echo '${ax}' ;;`}
  doctor)
    if [ ${supported} = true ]; then tp="\\"$XDG_STATE_HOME/$NAME/restore-token.json\\""; sk="\\"$XDG_RUNTIME_DIR/$NAME/session.sock\\""; else tp=null; sk=null; fi
    printf '{\\n  "contract": 1,\\n  "bridge": "%s",\\n  "version": "1.0.0",\\n  "backend": "x",\\n  "session_match": false,\\n  "backend_reachable": false,\\n  "backend_error": "no display",\\n  "session_supported": ${supported},\\n  "restore_token_present": false,\\n  "restore_token_path": %s,\\n  "daemon_running": false,\\n  "session_socket": %s,\\n  "capabilities": ${caps}\\n}\\n' "$NAME" "$tp" "$sk" ;;
${qw ? `  quick-write) echo '{"ev":"unavailable","reason":"no desktop here"}' ;;
  hold-watch) [ "$2" = --help ] ;;
` : ""}  session-end) echo '{"ok":true,"ended":false,"daemon":"none"}' ;;
  forget-session)
    if [ ${supported} != true ]; then echo '{"ok":true,"ended":false,"daemon":"none","token_removed":false,"token_path":null}'; exit 0; fi
    f="$XDG_STATE_HOME/$NAME/restore-token.json"; r=false; [ -f "$f" ] && ${forgetRm} && r=true
    echo "{\\"ok\\":true,\\"ended\\":false,\\"daemon\\":\\"none\\",\\"token_removed\\":$r,\\"token_path\\":\\"$f\\"}" ;;
  screens|windows|session-start|pointer-move) for a in "$@"; do [ "$a" = --help ] && exit 0; done; exit 1 ;;
  *) echo "error: unrecognized subcommand '$1'" >&2; exit 2 ;;
esac
`;
  const good = join(scratch, "d10", "good");
  writeExe(join(good, "gnome-portal-bridge"), stub("gnome-portal-bridge", "true"));
  writeExe(join(good, "x11-bridge"), stub("x11-bridge", "false"));
  writeExe(join(good, "README"), "not a bridge\n");
  let r = spawnSync(BASH, [checker, good], { encoding: "utf8", timeout: 120000 });
  check("compliant bridges: exit 0", r.status, 0);
  check("compliant bridges: 2 checked, no FAIL",
    (r.stdout || "").includes("2 bridge(s): 25 passed, 0 failed") && !/^FAIL/m.test(r.stdout || ""), true);
  // A bridge older than ax-features (exit 2) or one listing too little fails.
  const noax = join(scratch, "d10", "noax");
  writeExe(join(noax, "gnome-portal-bridge"), stub("gnome-portal-bridge", "true", undefined, X11_CAPS, null));
  r = spawnSync(BASH, [checker, noax], { encoding: "utf8", timeout: 120000 });
  check("a bridge without ax-features: exit 1", r.status, 1);
  check("...named in a FAIL line", /^FAIL gnome-portal-bridge: ax-features - exit 2 /m.test(r.stdout || ""), true);
  const fewax = join(scratch, "d10", "fewax");
  writeExe(join(fewax, "gnome-portal-bridge"), stub("gnome-portal-bridge", "true", undefined, X11_CAPS,
    '{"ax_features":["find.v1","action.click","action.focus","action.set_text","action.ensure"]}'));
  r = spawnSync(BASH, [checker, fewax], { encoding: "utf8", timeout: 120000 });
  check("a bridge listing too few ax features, action.ensure without action.expect: exit 1", r.status, 1);
  check("...missing features and the coupling rule named",
    /^FAIL gnome-portal-bridge: ax-features - .*missing feature 'find\.identity'.*action\.ensure is listed without action\.expect/m.test(r.stdout || ""), true);
  // An x11-bridge older than the #327 capabilities passes the contract but
  // fails here (the app would keep the glow off on every X11 session).
  const old = join(scratch, "d10", "old");
  writeExe(join(old, "x11-bridge"), stub("x11-bridge", "false", undefined, '{"screenshot_mask": true}'));
  r = spawnSync(BASH, [checker, old], { encoding: "utf8", timeout: 120000 });
  check("older x11-bridge without screenshot_mask_ignore / compositing: exit 1", r.status, 1);
  check("...named in a FAIL line", /^FAIL x11-bridge: doctor capabilities - capabilities\.screenshot_mask_ignore must be true.*capabilities\.compositing is missing/m.test(r.stdout || ""), true);
  r = spawnSync(BASH, [checker, "--x11-caps", join(old, "x11-bridge")], { encoding: "utf8", timeout: 60000 });
  check("--x11-caps on the older x11-bridge: exit 1", r.status, 1);
  r = spawnSync(BASH, [checker, "--x11-caps", join(good, "x11-bridge")], { encoding: "utf8", timeout: 60000 });
  check("--x11-caps on a current x11-bridge: exit 0", r.status, 0);
  const bad = join(scratch, "d10", "bad");
  writeExe(join(bad, "kwin-portal-bridge"), stub("kwin-portal-bridge", "true", 'rm -rf "$(dirname "$f")"'));
  r = spawnSync(BASH, [checker, bad], { encoding: "utf8", timeout: 120000 });
  check("a bridge deleting the token's siblings: exit 1", r.status, 1);
  check("...named in a FAIL line", /^FAIL kwin-portal-bridge: forget-session with a stored grant - deleted a sibling file/m.test(r.stdout || ""), true);
  // Quick write (issue #394): each of its bridges, alone and in a directory.
  const qw = (file) => spawnSync(BASH, [checker, "--quick-write", file], { encoding: "utf8", timeout: 60000 });
  for (const name of ["wlroots-bridge", "kwin-portal-bridge", "gnome-portal-bridge", "x11-bridge"]) {
    const sub = name === "x11-bridge" ? "hold-watch" : "quick-write";
    const at = (kind, text) => { const f = join(scratch, "d10", kind, name); writeExe(f, text); return f; };
    r = qw(at("qwnew", stub(name, "false")));
    check(`--quick-write on a current ${name}: exit 0`, [r.status, /1 passed, 0 failed/.test(r.stdout)].join(), "0,true");
    r = qw(at("qwold", stub(name, "false", undefined, X11_CAPS, AX, false)));
    check(`--quick-write on an older ${name}: exit 1, named`, [r.status, new RegExp(`^FAIL ${name}: ${sub} - exit 2 \\(older ${name}`, "m").test(r.stdout)].join(), "1,true");
    r = qw(at("qwarch", `#!/nonexistent/loader\n${sub}\n`));
    check(`${name} that cannot run here: judged by its strings, said so`, [r.status, /strings check, not runnable/.test(r.stdout)].join(), "0,true");
    r = qw(at("qwarchold", "#!/nonexistent/loader\n"));
    check(`... an older one fails that too`, [r.status, new RegExp(`the binary has no ${sub}`).test(r.stdout)].join(), "1,true");
  }
  const says = (text) => { const f = join(scratch, "d10", "qwsays", "wlroots-bridge"); writeExe(f, `#!/bin/sh\n${text}\n`); return qw(f); };
  r = says("echo hello");
  check("--quick-write: a first line that is not JSON fails", r.status, 1);
  r = says(`echo '{"ev":"ready","proto":2}'`);
  check("--quick-write: another protocol version fails", [r.status, /protocol version must be 1/.test(r.stdout)].join(), "1,true");
  r = says(`echo x >"$HOME/x"; echo '{"ev":"ready","proto":1}'`);
  check("--quick-write: a start that leaves something behind fails", [r.status, /created home\/x/.test(r.stdout)].join(), "1,true");
  r = spawnSync(BASH, [checker, join(scratch, "d10", "qwold")], { encoding: "utf8", timeout: 120000 });
  check("the directory check runs it for all four", ["wlroots-bridge: quick-write", "kwin-portal-bridge: quick-write", "gnome-portal-bridge: quick-write", "x11-bridge: hold-watch"].every((x) => (r.stdout || "").includes(`FAIL ${x} - exit 2`)), true);
  const build = readFileSync(join(repo, "scripts", "build-patched-tarball.sh"), "utf8");
  check("the build runs it on the bundled bridges, once all are there", /Bundling gnome-portal-bridge[\s\S]*\nfor qw_bridge in wlroots-bridge kwin-portal-bridge gnome-portal-bridge x11-bridge; do\n[^\n]*\n {4}if ! bash "\$SCRIPT_DIR\/check-bridge-contract\.sh" --quick-write "\$TREE_DIR\/resources\/\$qw_bridge"; then\n[^\n]*\n {8}exit 1/.test(build), true);
  r = spawnSync(BASH, [checker, join(scratch, "d10")], { encoding: "utf8", timeout: 60000 });
  check("a dir without bridges fails", r.status === 1 && (r.stdout || "").includes("FAIL no executable *-bridge"), true);
});

// ---------------------------------------------------------------- D11
// Portal bridges that cannot execute here (glibc older than 2.39 on RHEL 9 /
// Ubuntu 22.04, no libpipewire, a foreign ELF loader on NixOS) never stored a
// grant: the reset says so and succeeds, even on X11.
console.log("D11: --reset-screen-sharing with bridges that cannot run");
safe("D11", () => {
  const root = join(scratch, "d11");
  const home = join(root, "home");
  mkdirSync(home, { recursive: true });
  const cannotLoad = "#!/bin/sh\necho \"./b: error while loading shared libraries: libpipewire-0.3.so.0: cannot open shared object file\" >&2\nexit 127\n";
  const x11 = contractStub("x11-bridge", { backend: "x11", match: true }, join(root, "calls"));
  const electron = fakeTree(join(root, "tree"), { "gnome-portal-bridge": cannotLoad, "kwin-portal-bridge": cannotLoad, "x11-bridge": x11 });
  const env = { PATH: "/usr/bin:/bin", HOME: home, CLAUDE_ELECTRON: electron, XDG_RUNTIME_DIR: join(root, "run"),
                DISPLAY: ":0", XDG_SESSION_TYPE: "x11" };
  let r = spawnSync(BASH, [launcherPath, "--reset-screen-sharing"], { env, encoding: "utf8", timeout: 60000 });
  const out = (r.stdout || "") + (r.stderr || "");
  check("cannot run: exit 0", r.status, 0);
  check("cannot run: GNOME and KDE say nothing is stored",
    out.includes("GNOME screen sharing: bridge cannot run on this system, nothing stored.")
      && out.includes("KDE screen sharing: bridge cannot run on this system, nothing stored."), true);
  check("cannot run: no FAILED line", out.includes("FAILED"), false);
  check("cannot run: x11-bridge (no session) is not touched", existsSync(join(root, "calls")) && readFileSync(join(root, "calls"), "utf8").includes("forget-session"), false);
  // --version runs, but forget-session itself cannot execute (126/127).
  const half = "#!/bin/sh\n[ \"$1\" = --version ] && { echo 'gnome-portal-bridge 0.1.0'; exit 0; }\nexit 126\n";
  const electron2 = fakeTree(join(root, "tree2"), { "gnome-portal-bridge": half });
  r = spawnSync(BASH, [launcherPath, "--reset-screen-sharing"], { env: { ...env, CLAUDE_ELECTRON: electron2 }, encoding: "utf8", timeout: 60000 });
  check("forget-session exit 126: reported as cannot run, exit 0",
    r.status === 0 && (r.stdout || "").includes("GNOME screen sharing: bridge cannot run on this system, nothing stored."), true);

  // --diagnose does not advertise a reset nothing can do.
  const old = "#!/bin/sh\ncase \"$1\" in\n  --version) echo 'gnome-portal-bridge 0.0.1' ;;\n  *) echo \"error: unrecognized subcommand '$1'\" >&2; exit 2 ;;\nesac\n";
  const electron3 = fakeTree(join(root, "tree3"), {
    "x11-bridge": x11, "wlroots-bridge": contractStub("wlroots-bridge", { backend: "wlroots" }, join(root, "calls3")),
    "gnome-portal-bridge": old, "kwin-portal-bridge": cannotLoad });
  r = spawnSync(BASH, [launcherPath, "--diagnose"], { env: { ...env, CLAUDE_ELECTRON: electron3 }, encoding: "utf8", timeout: 90000 });
  check("diagnose without a resettable bridge: no reset footer", (r.stdout || "").includes("--reset-screen-sharing forgets"), false);
});

// ---------------------------------------------------------------- D12
// Device key lines (cloud Cowork / Dispatch Computer Use): TPM access, the
// opt-in rule link and the last remote-device connect, plus their Problems.
// Fake /dev and /etc paths are passed as arguments; the main.log parsing reads
// the fixture the Extra settings status panel's harness reads too.
console.log("D12: --diagnose device key (TPM), rule link and last connect");
safe("D12", () => {
  const root = join(scratch, "d12");
  const res = join(root, "tree", "resources");
  const udev = join(res, "linux-udev");
  const rule = join(udev, "70-claude-desktop-extra-tpm.rules");
  mkdirSync(udev, { recursive: true });
  writeFileSync(rule, "# rule\n");
  const fixture = join(repo, "scripts", "tests", "fixtures", "main-log-device.txt");
  if (!existsSync(fixture)) throw new Error("shared fixture scripts/tests/fixtures/main-log-device.txt missing");
  const env = { PATH: "/usr/bin:/bin" };
  const FNS = ["_diag_tpm_state", "_cdb_tpm_rule_ours", "_diag_tpm_rule", "_diag_last_connect", "_diag_log_owner_start", "_diag_key_state", "_diag_device_key"];
  const dk = (dev, link, log, extra = "") => runFns(FNS,
    `_diag_problems=(); ${extra} _diag_device_key '${dev}' '${link}' '${res}' '${log}'; printf 'P=%s\\n' "\${_diag_problems[@]:-}"`, env);
  const lines = (o) => o.out.split("\n");
  const problems = (o) => lines(o).filter((l) => l.startsWith("P=")).map((l) => l.slice(2)).filter(Boolean);

  const devOk = join(root, "tpmrm0-ok");
  writeFileSync(devOk, "");
  chmodSync(devOk, 0o600);
  const devDenied = join(root, "tpmrm0-denied");
  writeFileSync(devDenied, "");
  chmodSync(devDenied, 0o000);
  const isRoot = process.getuid && process.getuid() === 0;
  const link = join(root, "rules.d", "70-claude-desktop-extra-tpm.rules");
  mkdirSync(dirname(link), { recursive: true });
  const noLog = join(root, "no-such-main.log");

  // TPM states, in contract order (three lines, this order).
  let o = dk(devOk, link, fixture);
  check("ok: three lines in order", lines(o).slice(0, 3).map((l) => l.split(" = ")[0]).join("|"),
    "device key (TPM)|TPM access rule|last remote-device connect");
  check("ok line", lines(o)[0], `device key (TPM) = ok (${devOk} rw)`);
  check("no link: not enabled", lines(o)[1], "TPM access rule = not enabled");
  check("fixture: last connect of the log is keyed", lines(o)[2], "last remote-device connect = keyed (2026-11-03 12:21:03)");
  check("ok + keyed: no problem", problems(o).length, 0);
  o = dk(join(root, "absent"), link, noLog);
  check("absent line", lines(o)[0], "device key (TPM) = absent (no TPM 2.0 resource manager)");
  check("no main.log: not seen", lines(o)[2], "last remote-device connect = not seen");
  check("absent: no problem", problems(o).length, 0);
  if (isRoot) {
    console.log("  SKIP NOT ACCESSIBLE cases (running as root)");
  } else {
    o = dk(devDenied, link, fixture);
    const owner = spawnSync("stat", ["-c", "%U:%G", devDenied], { encoding: "utf8" }).stdout.trim();
    check("denied line names owner, group and octal mode", lines(o)[0], `device key (TPM) = NOT ACCESSIBLE (${owner} 0000)`);
    check("denied: the fix problem", problems(o)[0],
      `cloud Cowork and Dispatch get no Computer Use: the device key needs ${devDenied} - Settings -> Extra -> Cowork (Linux) -> Set up, or sudo ${udev}/cdb-tpm-access enable; without logind: sudo usermod -aG tss $USER and log in again`);
    o = dk(devDenied, link, fixture, "CLAUDE_APPIMAGE_PATH=/x/Claude.AppImage;");
    check("denied on AppImage: the copy command instead of the image's helper",
      problems(o)[0].includes(`or sudo install -m 0644 ${rule} ${link} && sudo udevadm control --reload && sudo udevadm trigger --action=change --subsystem-match=tpmrm;`), true);
  }

  // Last connect: keyless with its reason, none, unparsable.
  const log2 = join(root, "main-keyless.log");
  writeFileSync(log2, readFileSync(fixture, "utf8").split("\n").filter((l) => !l.includes("12:21:03") || !l.includes("device_id keyed")).join("\n"));
  o = dk(devOk, link, log2);
  check("keyless line with reason", lines(o)[2], "last remote-device connect = keyless (row_pk_no_row) (2026-11-03 12:20:58)");
  check("ok + keyless (row_pk_no_row): open Cowork tab problem", problems(o)[0],
    `device registered keyless (row_pk_no_row) although ${devOk} is accessible: open the Cowork tab in Claude so claude.ai registers this computer's TPM key; if it stays keyless after a restart, attach this report to an issue`);
  const log2dir = join(root, "main-keyless-dir.log");
  writeFileSync(log2dir, "2026-11-03 12:30:00 [info] [remote-tools-device] connect frame sent: device_id keyless (row_pk_directory)\n");
  check("ok + keyless (row_pk_directory): lookup failure problem", problems(dk(devOk, link, log2dir))[0],
    `device registered keyless (row_pk_directory) although ${devOk} is accessible: the device-directory lookup failed (network or TLS error in main.log); check the connection and restart Claude`);
  const log2enc = join(root, "main-keyless-enclave.log");
  writeFileSync(log2enc, "2026-11-03 12:31:00 [info] [remote-tools-device] connect frame sent: device_id keyless (row_pk_enclave)\n");
  const encl = dk(devOk, link, log2enc);
  check("ok + keyless (row_pk_enclave), upstream's word for a key it could not read: one problem, the possible cause", problems(encl).length === 1 &&
    /^Claude can open the TPM but could not use it: restart Claude\. If it stays, a possible cause is an owner password on the TPM \(to remove it: sudo tpm2_changeauth -c owner -p OLD_PASSWORD,/.test(problems(encl)[0]), true);
  const log2oth = join(root, "main-keyless-other.log");
  writeFileSync(log2oth, "2026-11-03 12:31:00 [info] [remote-tools-device] connect frame sent: device_id keyless (cooldown)\n");
  check("ok + keyless (other reason): generic restart problem", problems(dk(devOk, link, log2oth))[0],
    `device registered keyless (cooldown) although ${devOk} is accessible: restart Claude; if it stays keyless, attach this report to an issue`);

  // What the app says of its device key: the cases js/extra_settings_main.js is run
  // over too (test-cu-status-main.mjs).
  const cases = keyLogCases;
  const STATE = { owner: `device key (TPM) = NOT USABLE (${devOk} rw, but the TPM has an owner password)`,
    unusable: `device key (TPM) = NOT USABLE (${devOk} rw, but Claude could not use it)`, ok: `device key (TPM) = ok (${devOk} rw)`,
    unknown: `device key (TPM) = unknown (${devOk} rw, but main.log no longer reaches back to Claude's start)` };
  // Once by the lines alone, once while "Claude" runs: this process, by its start.
  const ud = join(root, "running"), at = (h) => { const d = new Date(performance.timeOrigin + h * 3600e3); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace("T", " "); };
  mkdirSync(join(ud, "logs"), { recursive: true });
  symlinkSync(`host-${process.pid}`, join(ud, "SingletonLock"));
  for (const run of [false, true]) for (const c of cases) {
    if (c.killed && !run) continue;
    const { want } = c, name = c.name + (run ? " (Claude runs)" : ""), f = run ? join(ud, "logs", "main.log") : join(root, "key.log");
    writeKeyLog(f, c, run ? { begin: at(0), now: at(1), old: at(-1) } : { begin: "2026-11-03 13:00:00", now: "2026-11-03 14:00:00", old: "2026-11-02 13:00:00" });
    const r = dk(devOk, link, f);
    if (c.cut) check("  a frame whose line is cut is not read", lines(r)[2], "last remote-device connect = not seen");
    check(`device key: ${name}: ${want}`, lines(r)[0], STATE[want]);
    check("  the problem goes with it", problems(r).filter((x) => /owner password/.test(x)).length === (/^(ok|unknown)$/.test(want) ? 0 : 1) &&
      (want !== "owner" || /^The TPM has an owner password, so Claude cannot create its device key: remove it \(sudo tpm2_changeauth -c owner -p OLD_PASSWORD;/.test(problems(r)[0])), true);
    if (!isRoot && want === "owner") check("  not while the TPM is not accessible", /NOT ACCESSIBLE/.test(lines(dk(devDenied, link, f))[0]) && !problems(dk(devDenied, link, f)).some((x) => /owner password/.test(x)), true);
  }
  // A leftover lock whose PID is another program's now: the lines decide.
  writeKeyLog(join(ud, "logs", "main.log"), cases.find((c) => c.want === "owner"), { begin: at(-9), now: at(-8), old: at(-10) });
  check("device key: a lock of a process that started after the log ends is not used", lines(dk(devOk, link, join(ud, "logs", "main.log")))[0], STATE.owner);
  check("device key: the shared cases are there", cases.length >= 47 && ["owner", "unusable", "ok", "unknown"].every((w) => cases.some((c) => c.want === w)), true);
  const log3 = join(root, "main-none.log");
  writeFileSync(log3, "2026-11-03 13:00:00 [info] [remote-tools-device] connect frame sent: device_id none\n");
  check("none line", lines(dk(devOk, link, log3))[2], "last remote-device connect = none (2026-11-03 13:00:00)");
  const log4 = join(root, "main-moved.log");
  writeFileSync(log4, "2026-11-03 13:00:00 [info] [remote-tools-device] connect frame sent: deviceId=keyed\n");
  check("moved wording: not seen", lines(dk(devOk, link, log4))[2], "last remote-device connect = not seen");

  // Rule link states.
  const ruleLine = (setup) => { rmSync(link, { force: true }); setup(); const r = dk(devOk, link, fixture); return [lines(r)[1], problems(r)]; };
  const sym = (t) => spawnSync("ln", ["-s", t, link]);
  // A link into this run's own tree (an AppImage mount, a build tree) is not
  // ours: the tree goes away and whoever recreates the path writes a root rule.
  let [l, p] = ruleLine(() => sym(rule));
  check("link to this run's tree: unsafe, remove it", l, `TPM access rule = unsafe link (-> ${rule}, not an installed claude-desktop-extra rule - remove it)`);
  check("unsafe: the rm problem", p[0], `TPM access rule link points outside an installed claude-desktop-extra rule (udev reads it as root), remove it: sudo rm -f ${link} && sudo udevadm control --reload`);
  const goneStore = "/nix/store/00000000000000000000000000000000-claude-desktop-extra-1.0/lib/claude-desktop/resources/linux-udev/70-claude-desktop-extra-tpm.rules";
  [l, p] = ruleLine(() => sym(goneStore));
  check("dangling Nix store link: stale", l, `TPM access rule = stale link (-> ${goneStore}, missing)`);
  check("stale: the re-point problem", p[0], `TPM access rule link points at a removed install: sudo ${udev}/cdb-tpm-access enable`);
  [l] = ruleLine(() => sym("/usr/lib/claude-desktop/resources/linux-udev/70-claude-desktop-extra-tpm.rules"));
  check("package path link: ours (enabled or stale, never foreign)", /^TPM access rule = (enabled \(link -> |stale link \(-> )\/usr\/lib\/claude-desktop\//.test(l), true);
  [l, p] = ruleLine(() => sym("/nix/store/a/b/lib/claude-desktop/resources/linux-udev/70-claude-desktop-extra-tpm.rules"));
  check("store path with two segments: unsafe", l.startsWith("TPM access rule = unsafe link (-> /nix/store/a/b/"), true);
  [l, p] = ruleLine(() => sym("/nix/store/0000000000000000000000000000000-x/lib/claude-desktop/resources/linux-udev/70-claude-desktop-extra-tpm.rules"));
  check("store path with a 31-char hash: unsafe (the helper's exact shape only)", l.startsWith("TPM access rule = unsafe link "), true);
  [l, p] = ruleLine(() => sym("/etc/hostname"));
  check("other target: unsafe", l, "TPM access rule = unsafe link (-> /etc/hostname, not an installed claude-desktop-extra rule - remove it)");
  check("unsafe: one problem with the rm command", p.length === 1 && p[0].includes(`sudo rm -f ${link}`), true);
  [l, p] = ruleLine(() => sym("/dev/null"));
  check("link to /dev/null: masked, no problem", `${l}|${p.length}`, "TPM access rule = masked (link -> /dev/null)|0");
  [l] = ruleLine(() => writeFileSync(link, "# admin copy\n"));
  check("regular file: not managed", l, "TPM access rule = enabled (file, not managed by claude-desktop-extra)");
  rmSync(link, { force: true });

  // The real --diagnose prints the three lines inside --- Cloud Cowork device key ---.
  const home = join(root, "home");
  mkdirSync(join(home, ".config", "Claude", "logs"), { recursive: true });
  writeFileSync(join(home, ".config", "Claude", "logs", "main.log"), readFileSync(fixture));
  const electron = fakeTree(join(root, "tree2"), { "x11-bridge": "#!/bin/sh\necho 'x11-bridge 0.1.0'\n" });
  const r = spawnSync(BASH, [launcherPath, "--diagnose"], {
    env: { PATH: "/usr/bin:/bin", HOME: home, CLAUDE_ELECTRON: electron, XDG_RUNTIME_DIR: join(root, "run"),
           DISPLAY: ":0", XDG_SESSION_TYPE: "x11" }, encoding: "utf8", timeout: 90000 });
  const d = r.stdout || "";
  check("diagnose: exit 0", r.status, 0);
  const cu = d.slice(d.indexOf("--- Cloud Cowork device key ---"), d.indexOf("--- Computer Use bridges"));
  check("diagnose: device key line in the Cloud Cowork device key section", /^device key \(TPM\) = (ok \(\/dev\/tpmrm0 rw\)|NOT ACCESSIBLE \(.+ [0-7]{4}\)|absent \(no TPM 2\.0 resource manager\))$/m.test(cu), true);
  check("diagnose: rule line follows", /^device key \(TPM\) = .*\nTPM access rule = .*\nlast remote-device connect = /m.test(cu), true);
  check("diagnose: last connect read from the profile's main.log", cu.includes("last remote-device connect = keyed (2026-11-03 12:21:03)"), true);
});

// ---------------------------------------------------------------- D13
// cdb-tpm-access: the real helper with its fixed system paths pointed into a
// scratch dir, the root/ownership checks keyed to this user, the scratch
// install added to its known rule paths and the scratch dir's sticky ancestors
// (/tmp) to its sticky exception, so every exit code path runs unprivileged.
// A fake udevadm records its calls.
console.log("D13: cdb-tpm-access helper (paths rewritten into a scratch dir)");
safe("D13", () => {
  const helperSrc = readFileSync(join(repo, "packaging", "udev", "cdb-tpm-access"), "utf8");
  const uid = String(process.getuid());
  const root = join(scratch, "d13");
  const etc = join(root, "etc");
  const calls = join(root, "udevadm.calls");
  const fakeUdevadm = join(root, "bin", "udevadm");
  const inst = join(root, "lib", "linux-udev");
  const sticky = [];
  for (let d = scratch; dirname(d) !== d; d = dirname(d)) {
    if (existsSync(d) && (lstatSync(d).mode & 0o1000)) sticky.push(d);
  }
  writeExe(fakeUdevadm, `#!/bin/sh\necho "$*" >> '${calls}'\n[ -e '${root}/udevadm-fail' ] && exit 1\nexit 0\n`);
  const subst = [
    ['RULES_DIR=/etc/udev/rules.d', `RULES_DIR=${etc}/udev/rules.d`],
    ['[ "$("$ID" -u)" = 0 ]', `[ "$("$ID" -u)" = ${uid} ]`],
    ['[ "$_uid" = 0 ] || return 1', `{ [ "$_uid" = 0 ] || [ "$_uid" = ${uid} ]; } || return 1`],
    ["CONTAINER_MARKERS='/run/systemd/container\n/.dockerenv\n/run/.containerenv\n/.flatpak-info'", `CONTAINER_MARKERS='${root}/nothing-here\n${root}/containerenv'`],
    ['UDEV_CONTROL=/run/udev/control', `UDEV_CONTROL=${root}/udev-control`],
    ['[ -S "$UDEV_CONTROL" ]', '[ -e "$UDEV_CONTROL" ]'],
    // No tpmrm node in the scratch /dev: disable has no ACL step here
    // (scripts/tests/linux/test-tpm-access-helper.mjs covers it).
    ['DEV_DIR=/dev', `DEV_DIR=${root}/dev`],
    ['UDEVADM=$(tool udevadm)', `UDEVADM=${fakeUdevadm}`],
    ['NIXOS_MARKER=/etc/NIXOS', `NIXOS_MARKER=${etc}/NIXOS`],
    ['ETC_UDEV=/etc/udev', `ETC_UDEV=${etc}/udev`],
  ];
  const known = ['"$PKG_SRC") return 0 ;;', `"$PKG_SRC"|'${inst}/'"$RULE") return 0 ;;`];
  const stickyOk = ['[ "$1" = /nix/store ]', `{ ${["/nix/store", ...sticky].map((d) => `[ "$1" = '${d}' ]`).join(" || ")}; }`];
  const build = (list) => {
    let src = helperSrc;
    for (const [a, b] of list) {
      if (src.split(a).length !== 2) throw new Error(`helper anchor not found exactly once: ${a}`);
      src = src.replace(a, b);
    }
    return src;
  };
  const src = build([...subst, known, stickyOk]);
  mkdirSync(etc, { recursive: true });
  const helper = join(inst, "cdb-tpm-access");
  const rule = join(inst, "70-claude-desktop-extra-tpm.rules");
  writeExe(helper, src);
  writeFileSync(rule, readFileSync(join(repo, "packaging", "udev", "70-claude-desktop-extra-tpm.rules")));
  chmodSync(rule, 0o644);
  writeFileSync(join(root, "udev-control"), "");
  const link = join(etc, "udev", "rules.d", "70-claude-desktop-extra-tpm.rules");
  const run = (...args) => {
    const r = spawnSync(helper, args, { env: { PATH: join(root, "bin") }, encoding: "utf8" });
    return { rc: r.status, out: r.stdout || "", err: r.stderr || "" };
  };
  const one = (r) => r.out.split("\n").filter(Boolean).length === 1 && r.out.startsWith("cdb-tpm-access: ");
  const udevCalls = () => existsSync(calls) ? readFileSync(calls, "utf8").trim() : "";

  let r = run("bogus");
  check("usage: exit 2, nothing on stdout", `${r.rc}|${r.out}`, "2|");
  r = run();
  check("no argument: exit 2", r.rc, 2);
  r = run("enable", "extra");
  check("two arguments: exit 2", r.rc, 2);

  r = run("enable");
  check("enable: exit 0", r.rc, 0);
  check("enable: one stdout line", r.out.trim(), `cdb-tpm-access: enabled (${link} -> ${rule})`);
  check("enable: a symlink to the shipped rule (no copy)", lstatSync(link).isSymbolicLink() && readlinkSync(link) === rule, true);
  check("enable: reload, trigger tpmrm, settle", udevCalls(),
    "control --reload\ntrigger --action=change --subsystem-match=tpmrm\nsettle --timeout=10");
  rmSync(calls, { force: true });
  r = run("enable");
  check("enable again: already enabled, still re-triggers", `${r.rc}|${r.out.trim()}|${udevCalls().split("\n").length}`, "0|cdb-tpm-access: already enabled|3");

  // Stale link (an older Nix store install) is re-pointed.
  const store = "/nix/store/0000000000000000000000000000000z-claude-desktop-extra-1.0/lib/claude-desktop/resources/linux-udev/70-claude-desktop-extra-tpm.rules";
  rmSync(link); spawnSync("ln", ["-s", store, link]);
  r = run("enable");
  check("stale store link: re-pointed", `${r.rc}|${r.out.trim()}`, `0|cdb-tpm-access: re-pointed (${link} -> ${rule})`);
  check("stale store link: now points at the shipped rule", readlinkSync(link), rule);
  check("stale store link: re-pointed by rename, no temp link left", readdirSync(dirname(link)).join(","), "70-claude-desktop-extra-tpm.rules");
  check("the re-point is ln -s to a temp name + mv -T, never ln -sfn", /"\$MV" -T -- "\$_tmp" "\$LINK"/.test(helperSrc) && !/ln -sfn|-sfn/.test(helperSrc), true);

  rmSync(calls, { force: true });
  r = run("disable");
  check("disable: one line, link gone", `${r.rc}|${one(r)}|${r.out.trim()}|${existsSync(link) || (() => { try { lstatSync(link); return true; } catch { return false; } })()}`,
    "0|true|cdb-tpm-access: disabled|false");
  check("disable: reload + trigger", udevCalls().split("\n").slice(0, 2).join("|"), "control --reload|trigger --action=change --subsystem-match=tpmrm");
  rmSync(calls, { force: true });
  r = run("disable");
  check("disable again: already disabled, udev re-applied (clears a left-behind ACL)", `${r.rc}|${r.out.trim()}|${udevCalls().split("\n").length}`, "0|cdb-tpm-access: already disabled|3");

  // Dangling link to the deb/rpm/pacman path (uninstalled package) is ours.
  spawnSync("ln", ["-s", "/usr/lib/claude-desktop/resources/linux-udev/70-claude-desktop-extra-tpm.rules", link]);
  r = run("disable");
  check("package-path link: disabled", `${r.rc}|${r.out.trim()}`, "0|cdb-tpm-access: disabled");

  // Anything else at LINK is left alone (exit 4) on enable AND disable.
  writeFileSync(link, "# admin rule\n");
  for (const a of ["enable", "disable"]) {
    r = run(a);
    check(`regular file, ${a}: exit 4, untouched, stderr only`,
      `${r.rc}|${r.out}|${readFileSync(link, "utf8")}|${/^cdb-tpm-access: left alone: /.test(r.err)}`, "4||# admin rule\n|true");
  }
  rmSync(link);
  spawnSync("ln", ["-s", "/etc/hostname", link]);
  for (const a of ["enable", "disable"]) {
    r = run(a);
    check(`foreign symlink, ${a}: exit 4, untouched`, `${r.rc}|${readlinkSync(link)}`, "4|/etc/hostname");
  }
  rmSync(link);
  spawnSync("ln", ["-s", "/nix/store/x/y/lib/claude-desktop/resources/linux-udev/70-claude-desktop-extra-tpm.rules", link]);
  check("store link with an extra segment: foreign, exit 4", run("disable").rc, 4);
  rmSync(link);
  spawnSync("ln", ["-s", "/nix/store/x/lib/claude-desktop/resources/linux-udev/70-claude-desktop-extra-tpm.rules", link]);
  check("store link without a hash-name segment: foreign, exit 4", run("disable").rc, 4);
  rmSync(link);
  // A dangling link into a deleted /tmp tree (the hijack case) is never ours.
  spawnSync("ln", ["-s", "/tmp/cdb-gone-tree/resources/linux-udev/70-claude-desktop-extra-tpm.rules", link]);
  for (const a of ["enable", "disable"]) {
    r = run(a);
    check(`dangling link into a /tmp tree, ${a}: exit 4, untouched`, `${r.rc}|${readlinkSync(link)}`,
      "4|/tmp/cdb-gone-tree/resources/linux-udev/70-claude-desktop-extra-tpm.rules");
  }
  rmSync(link);
  spawnSync("ln", ["-s", store, link]);
  r = run("disable");
  check("dangling Nix store link: disabled", `${r.rc}|${r.out.trim()}`, "0|cdb-tpm-access: disabled");

  // The same helper at a location that is not a known rule path (a build tree or
  // extracted AppImage under /tmp): exit 5 before anything, even with root keyed.
  const tmpTree = join(root, "tree", "resources", "linux-udev");
  writeExe(join(tmpTree, "cdb-tpm-access"), build([...subst, stickyOk]));
  writeFileSync(join(tmpTree, "70-claude-desktop-extra-tpm.rules"), readFileSync(rule));
  chmodSync(join(tmpTree, "70-claude-desktop-extra-tpm.rules"), 0o644);
  r = { ...spawnSync(join(tmpTree, "cdb-tpm-access"), ["enable"], { env: { PATH: join(root, "bin") }, encoding: "utf8" }) };
  check("helper outside the known rule paths: exit 5, no link, says refused", `${r.status}|${r.stdout}|${existsSync(link)}|${/refused: .* is not an installed claude-desktop-extra rule/.test(r.stderr)}`,
    "5||false|true");
  // A sticky world-writable ancestor other than /nix/store is not accepted.
  if (sticky.length) {
    writeExe(helper, build([...subst, known]));
    r = run("enable");
    check(`sticky ancestor ${sticky.join(",")} not accepted: exit 5, no link`, `${r.rc}|${existsSync(link)}`, "5|false");
    writeExe(helper, src);
  } else {
    console.log("  SKIP the scratch dir has no sticky ancestor");
  }

  // Unsafe or missing shipped rule: exit 5, nothing linked.
  chmodSync(rule, 0o664);
  r = run("enable");
  check("group-writable rule: exit 5", `${r.rc}|${existsSync(link)}`, "5|false");
  chmodSync(rule, 0o644);
  chmodSync(inst, 0o777);
  check("world-writable rule dir: exit 5", run("enable").rc, 5);
  chmodSync(inst, 0o755);
  rmSync(rule);
  spawnSync("ln", ["-s", join(repo, "packaging", "udev", "70-claude-desktop-extra-tpm.rules"), rule]);
  check("rule is a symlink: exit 5", run("enable").rc, 5);
  rmSync(rule);
  check("rule missing: exit 5", run("enable").rc, 5);
  // Root-owned and at a known path, but not the shipped text: never linked.
  const shipped = readFileSync(join(repo, "packaging", "udev", "70-claude-desktop-extra-tpm.rules"));
  for (const [what, body] of [["an added RUN line", Buffer.concat([shipped, Buffer.from('SUBSYSTEM=="tpmrm", RUN+="/bin/sh -c id"\n')])],
    ["no trailing newline", shipped.subarray(0, shipped.length - 1)], ["a NUL byte appended", Buffer.concat([shipped, Buffer.from([0])])],
    ["empty", Buffer.alloc(0)]]) {
    writeFileSync(rule, body); chmodSync(rule, 0o644);
    r = run("enable");
    check(`rule with ${what}: exit 5, says it does not match, no link`,
      `${r.rc}|${r.out}|${/does not match the rule this helper ships/.test(r.err)}|${existsSync(link)}`, "5||true|false");
  }
  writeFileSync(rule, shipped);
  chmodSync(rule, 0o644);

  // No udev here / container / NixOS / udevadm failing.
  rmSync(join(root, "udev-control"));
  check("no udev control socket: exit 3", run("enable").rc, 3);
  writeFileSync(join(root, "udev-control"), "");
  writeFileSync(join(root, "containerenv"), "");
  r = run("enable");
  check("container: exit 3, says run it on the host", `${r.rc}|${r.err.includes("run this on the host")}`, "3|true");
  rmSync(join(root, "containerenv"));
  writeFileSync(join(etc, "NIXOS"), "");
  check("NixOS: exit 4 (module option instead)", run("enable").rc, 4);
  rmSync(join(etc, "NIXOS"));
  writeFileSync(join(root, "udevadm-fail"), "");
  r = run("enable");
  check("udevadm reload fails after the link: exit 3, no stdout", `${r.rc}|${r.out}`, "3|");
  rmSync(join(root, "udevadm-fail"));
  check("...and the link it made is ours: disable works", run("disable").rc, 0);

  // Unmodified helper from the source tree: not a known rule path, exit 5 before anything.
  const real = spawnSync(join(repo, "packaging", "udev", "cdb-tpm-access"), ["enable"], { encoding: "utf8" });
  check("real helper from the source tree: exit 5, nothing on stdout", `${real.status}|${real.stdout}`, "5|");
});

console.log("D14: --diagnose names the window identity this launch would use");
safe("D14", () => {
  const root = join(scratch, "d14");
  const home = join(root, "home");
  const electron = fakeTree(join(root, "tree"), {});
  const apps = join(home, ".local", "share", "applications");
  const diag = (args, extra = {}) => spawnSync(BASH, [launcherPath, ...args, "--diagnose"], {
    env: { PATH: "/usr/bin:/bin", HOME: home, CLAUDE_ELECTRON: electron,
           XDG_RUNTIME_DIR: join(root, "run"), XDG_DATA_DIRS: join(root, "nodata"), ...extra },
    encoding: "utf8", timeout: 90000,
  });
  const idLine = (r) => ((r.stdout || "").split("\n").find((l) => l.startsWith("window identity = ")) || "");
  const def = diag([]);
  check("default profile: base id only", idLine(def), "window identity = com.anthropic.Claude");
  const shared = diag(["--profile=work"]);
  check("named profile without the file: shared, with the reason",
    idLine(shared), "window identity = com.anthropic.Claude (shared: no com.anthropic.Claude-work.desktop in the XDG applications dirs)");
  mkdirSync(apps, { recursive: true });
  const f = join(apps, "com.anthropic.Claude-work.desktop");
  writeFileSync(f, "[Desktop Entry]\nName=Claude (work)\n");
  const own = diag(["--profile=work"]);
  check("named profile with the file: per-profile id and the file path", idLine(own), `window identity = com.anthropic.Claude-work (${f})`);
  writeFileSync(f, "[Desktop Entry]\nHidden=true\n");
  check("Hidden=true counts as absent", idLine(diag(["--profile=work"])).includes("(shared:"), true);
  rmSync(f);
  const dd = join(root, "datadir");
  mkdirSync(join(dd, "applications"), { recursive: true });
  writeFileSync(join(dd, "applications", "com.anthropic.Claude-work.desktop"), "[Desktop Entry]\nName=x\n");
  check("found through XDG_DATA_DIRS", idLine(diag(["--profile=work"], { XDG_DATA_DIRS: dd })),
    `window identity = com.anthropic.Claude-work (${join(dd, "applications", "com.anthropic.Claude-work.desktop")})`);
  // A `*` in XDG_DATA_DIRS is one literal path, never expanded onto siblings.
  const gd = join(root, "globdirs");
  mkdirSync(join(gd, "sib", "applications"), { recursive: true });
  writeFileSync(join(gd, "sib", "applications", "com.anthropic.Claude-work.desktop"), "[Desktop Entry]\nName=x\n");
  check("XDG_DATA_DIRS entry with `*` is not glob-expanded",
    idLine(diag(["--profile=work"], { XDG_DATA_DIRS: join(gd, "*") })).includes("(shared:"), true);
  mkdirSync(join(gd, "*", "applications"), { recursive: true });
  writeFileSync(join(gd, "*", "applications", "com.anthropic.Claude-work.desktop"), "[Desktop Entry]\nName=x\n");
  check("XDG_DATA_DIRS entry that is literally `*` is found as itself",
    idLine(diag(["--profile=work"], { XDG_DATA_DIRS: join(gd, "*") })),
    `window identity = com.anthropic.Claude-work (${join(gd, "*", "applications", "com.anthropic.Claude-work.desktop")})`);
  check("XDG_DATA_DIRS with empty entries still finds the real dir",
    idLine(diag(["--profile=work"], { XDG_DATA_DIRS: `::${dd}:` })).startsWith("window identity = com.anthropic.Claude-work ("), true);
  check("a relative XDG_DATA_HOME is ignored (falls back to ~/.local/share)",
    idLine(diag(["--profile=work"], { XDG_DATA_HOME: "rel" })).includes("(shared:"), true);
  check("default profile output keeps its single added line",
    (def.stdout || "").split("\n").filter((l) => l.startsWith("window identity")).length, 1);
});

// ---------------------------------------------------------------- D15
console.log("D15: _appimage_release_scheme splits XDG_DATA_DIRS without globbing");
safe("D15", () => {
  const root = join(scratch, "d15");
  const bin = join(root, "bin");
  const marker = join(root, "handed-back");
  mkdirSync(join(root, "home"), { recursive: true });
  // Fake xdg-mime: the default is this profile's entry until `default` is called.
  writeExe(join(bin, "xdg-mime"), `#!/bin/sh
if [ "$1" = query ]; then
  if [ -e ${marker} ]; then echo com.anthropic.Claude.desktop; else echo work.desktop; fi
else touch ${marker}; fi
`);
  const run = (dirs) => {
    rmSync(marker, { force: true });
    runFns(["_appimage_release_scheme"],
      `DESKTOP_ID=work; _appimage_release_scheme || true`,
      { PATH: `${bin}:/usr/bin:/bin`, HOME: join(root, "home"), XDG_DATA_HOME: join(root, "nohome"), XDG_DATA_DIRS: dirs });
    return existsSync(marker);
  };
  const dd = join(root, "dd");
  mkdirSync(join(dd, "sib", "applications"), { recursive: true });
  writeFileSync(join(dd, "sib", "applications", "com.anthropic.Claude.desktop"), "x");
  check("plain list entry holding the default entry: scheme handed back", run(join(dd, "sib")), true);
  check("`*` entry is not glob-expanded onto a sibling: nothing handed back", run(join(dd, "*")), false);
  mkdirSync(join(dd, "*", "applications"), { recursive: true });
  writeFileSync(join(dd, "*", "applications", "com.anthropic.Claude.desktop"), "x");
  check("a directory literally named `*` is found", run(join(dd, "*")), true);
  check("empty entries are skipped", run(`::${join(dd, "sib")}:`), true);
});

// ---------------------------------------------------------------- D16
console.log("D16: --diagnose reports Escape stops Computer Use: the switch, the session's watcher, doctor facts");
safe("D16", () => {
  const root = join(scratch, "d16");
  const py = (spawnSync("sh", ["-c", "command -v python3"], { encoding: "utf8" }).stdout || "").trim();
  const pyBin = join(root, "pybin");
  if (py) writeExe(join(pyBin, "python3"), `#!/bin/sh\nexec ${py} "$@"\n`);
  // A fake bridge: --version answers, `doctor` prints a contract doctor whose
  // abortWatch object is `aw` (null: an older bridge without the key).
  const bridge = (name, aw) => {
    const doctor = { contract: 2, backend: name.replace(/-bridge$/, ""), ...(aw ? { abortWatch: aw } : {}) };
    const p = join(root, "b", name + "-" + Math.random().toString(36).slice(2, 8));
    writeExe(p, `#!/bin/sh\ncase "$1" in --version) echo "${name} 1";; doctor) cat <<'JSON'\n${JSON.stringify(doctor, null, 2)}\nJSON\n;; *) exit 2;; esac\n`);
    return p;
  };
  const ud = (cfg) => {
    const d = join(root, "ud-" + Math.random().toString(36).slice(2, 8));
    mkdirSync(d, { recursive: true });
    if (cfg.json !== undefined) writeFileSync(join(d, "claude-desktop-extra.json"), cfg.json);
    if (cfg.jsonc !== undefined) writeFileSync(join(d, "claude-desktop-extra.jsonc"), cfg.jsonc);
    return d;
  };
  const FNS = ["_bridge_json_field", "_cu_bridge_env", "_cu_bridge_path", "_diag_elf_foreign", "_diag_bridge_runs", "_cu_bridge_doctor",
    "_diag_setting", "_diag_escape_doctor", "_diag_escape"];
  const diag = (dir, env) => runFns(FNS, `_diag_problems=(); _diag_escape '${dir}'; printf 'P=%s\\n' "\${_diag_problems[@]:-}"`,
    { PATH: `${py ? pyBin + ":" : ""}${coreBin}`, ...env }).out;
  const ON = ud({ json: '{ "computerUseEscapeAbort": true }' });
  const OFF = ud({});
  const LOCKED = ud({ jsonc: '{\n  // hand-edited\n  "computerUseEscapeAbort": false,\n}\n', json: '{ "computerUseEscapeAbort": true }' });
  const X11 = { XDG_SESSION_TYPE: "x11", DISPLAY: ":0" };
  const WL = { XDG_SESSION_TYPE: "wayland", WAYLAND_DISPLAY: "wayland-1" };
  const ok = { available: true, mechanism: "xi2", reason: null, consumes: false, stale: false, skippedKeyboards: [] };

  if (!py) {
    console.log("  (python3 not found: only the no-python3 path is checked)");
    check("no python3: the switch is unknown with the reason", /= unknown \(python3 is needed/.test(diag(ON, { ...X11, X11_BRIDGE_BIN: bridge("x11-bridge", ok) })), true);
    return;
  }
  // The switch.
  let out = diag(ON, { ...X11, X11_BRIDGE_BIN: bridge("x11-bridge", ok) });
  check("switch on (claude-desktop-extra.json)", /Escape stops Computer Use \(community switch\) = on  \[/.test(out), true);
  check("X11: x11-bridge is the watcher", /stop-key watcher = x11-bridge abort-watch \(X11 session\)/.test(out), true);
  check("available, with its mechanism", /\n  available \(mechanism xi2\)/.test(out), true);
  check("consumes false: Escape still reaches applications", /Escape and applications: Escape still reaches applications/.test(out), true);
  check("all fine: no problem", out.endsWith("P="), true);
  out = diag(OFF, { ...X11, X11_BRIDGE_BIN: bridge("x11-bridge", ok) });
  check("no settings file: off (the default)", /= off \(the default\)  \[/.test(out), true);
  out = diag(LOCKED, { ...X11, X11_BRIDGE_BIN: bridge("x11-bridge", ok) });
  check(".jsonc false wins over .json true and is reported as the lock", /= off \(set in claude-desktop-extra\.jsonc, the switch is locked\)/.test(out), true);
  const UNREAD = ud({ json: '{ "computerUseEscapeAbort": true }' });
  chmodSync(join(UNREAD, "claude-desktop-extra.json"), 0o000);
  if (process.getuid() !== 0) {
    out = diag(UNREAD, { ...X11, X11_BRIDGE_BIN: bridge("x11-bridge", ok) });
    check("unreadable settings: unknown with the reason, not a guess", /= unknown \(claude-desktop-extra\.json cannot be read: Permission denied\)/.test(out), true);
  }
  chmodSync(join(UNREAD, "claude-desktop-extra.json"), 0o644);

  // Sessions.
  out = diag(ON, { ...WL, SWAYSOCK: "/run/user/1000/sway.sock", XDG_CURRENT_DESKTOP: "sway",
    WLROOTS_BRIDGE_BIN: bridge("wlroots-bridge", { ...ok, mechanism: "sway", consumes: true, skippedKeyboards: ["Yubico YubiKey", "ydotoold virtual device"] }) });
  check("sway: wlroots-bridge", /stop-key watcher = wlroots-bridge abort-watch \(sway\)/.test(out), true);
  check("consumes true: taken from applications", /Escape is taken from applications while Claude is working/.test(out), true);
  check("skipped keyboards listed", /keyboards not watched: Yubico YubiKey, ydotoold virtual device/.test(out), true);
  out = diag(ON, { ...WL, HYPRLAND_INSTANCE_SIGNATURE: "abc", XDG_CURRENT_DESKTOP: "Hyprland",
    WLROOTS_BRIDGE_BIN: bridge("wlroots-bridge", { ...ok, mechanism: "hyprland", consumes: false }) });
  check("Hyprland: wlroots-bridge, Escape still reaches applications", /wlroots-bridge abort-watch \(Hyprland\)[\s\S]*Escape still reaches applications/.test(out), true);
  out = diag(ON, { ...WL, XDG_CURRENT_DESKTOP: "KDE",
    KWIN_PORTAL_BRIDGE_BIN: bridge("kwin-portal-bridge", { ...ok, mechanism: "kglobalaccel", consumes: true }) });
  check("KDE Wayland: kwin-portal-bridge", /stop-key watcher = kwin-portal-bridge abort-watch \(KDE Plasma Wayland\)/.test(out), true);
  out = diag(ON, { ...WL, XDG_CURRENT_DESKTOP: "ubuntu:GNOME" });
  check("GNOME Wayland: no watcher, what remains", /stop-key watcher = none on this session \(GNOME Wayland has no global stop key for Claude\): Escape in Claude's own window, Stop sharing and Stop remain/.test(out), true);
  check("GNOME + switch on: a Problems entry", /P=Escape stops Computer Use is on, but this session has no stop-key watcher/.test(out), true);
  out = diag(OFF, { ...WL, XDG_CURRENT_DESKTOP: "ubuntu:GNOME" });
  check("GNOME + switch off: no Problems entry", out.endsWith("P="), true);

  // Doctor facts.
  const un = bridge("wlroots-bridge", { available: false, mechanism: null, reason: "Escape is already bound in sway's default mode ({config}:12)", consumes: null, stale: false, skippedKeyboards: [] });
  out = diag(ON, { ...WL, SWAYSOCK: "/s", WLROOTS_BRIDGE_BIN: un });
  check("unavailable: the reason verbatim (braces included)", /unavailable: Escape is already bound in sway's default mode \(\{config\}:12\)/.test(out), true);
  check("consumes null: unknown", /Escape and applications: unknown/.test(out), true);
  check("switch on + unavailable: a Problems entry", /P=Escape stops Computer Use is on, but wlroots-bridge cannot watch Escape here: Escape is already bound/.test(out), true);
  out = diag(OFF, { ...WL, SWAYSOCK: "/s", WLROOTS_BRIDGE_BIN: un });
  check("switch off + unavailable: no Problems entry", out.endsWith("P="), true);
  const st = bridge("kwin-portal-bridge", { ...ok, mechanism: "kglobalaccel", consumes: true, stale: true });
  out = diag(OFF, { ...WL, XDG_CURRENT_DESKTOP: "KDE", KWIN_PORTAL_BRIDGE_BIN: st });
  check("stale: the leftover binding and how to clear it", out.includes(`leftover binding: a stop-key binding from an earlier run is still active - clear it with: ${st} abort-watch </dev/null`), true);
  check("stale goes into Problems even with the switch off", out.includes(`P=kwin-portal-bridge left a stop-key binding from an earlier run, so Escape may be taken from applications with nothing running: clear it with ${st} abort-watch </dev/null`), true);
  const old = bridge("x11-bridge", null);
  out = diag(ON, { ...X11, X11_BRIDGE_BIN: old });
  check("old bridge without abortWatch: no stop-key support", /unavailable: this x11-bridge has no stop-key support \(older bridge: no abortWatch in its doctor\)/.test(out), true);
  check("  and with the switch on, a Problems entry", /P=Escape stops Computer Use is on, but x11-bridge at .* has no stop-key support/.test(out), true);
  out = diag(ON, { ...X11, X11_BRIDGE_BIN: join(root, "nope", "x11-bridge") });
  check("bridge missing: unavailable and a Problems entry (switch on)", /unavailable: x11-bridge is missing[\s\S]*P=Escape stops Computer Use is on, but x11-bridge is missing/.test(out), true);
});

// ---------------------------------------------------------------- Quick write
// The "Quick write" section: the desktop choice of js/quick_write_wayland.js and
// the answer of a passive `<bridge> quick-write` start, against fake bridges.
console.log("QW: Quick write section (issue #394)");
safe("QW", () => {
  const root = join(scratch, "qw");
  const FNS = ["_bridge_json_field", "_cu_bridge_env", "_cu_bridge_path", "_diag_elf_foreign", "_diag_bridge_runs",
    "_diag_app_is_wayland", "_diag_qw_strings", "_diag_setting", "_diag_gnome_version", "_diag_qw_compositor", "_diag_qw_hold_keys", "_diag_qw_own_keys", "_canonical_electron_bin", "_diag_which_in", "_diag_qw_mic_in", "_diag_qw_mic_library", "_diag_qw_dictating", "_diag_qw_pulse_files", "_diag_qw_pulse_conf", "_diag_qw_pulse_autospawn", "_diag_qw_mic", "_diag_quick_write"];
  const micDir = join(root, "miclib");
  mkdirSync(micDir, { recursive: true });
  writeFileSync(join(micDir, "libpulse-simple.so.0"), "lib");
  const hello = launcherSrc.match(/^_diag_qw_hello\(\) \(\n[\s\S]*?\n\)\n/m)[0];
  const home = join(root, "home");
  // No daemon started on demand, whatever the host has installed.
  mkdirSync(join(home, ".config", "pulse"), { recursive: true });
  writeFileSync(join(home, ".config", "pulse", "client.conf"), "autospawn = no\n");
  // A fake bridge: --version answers, `quick-write` runs `body`.
  let n = 0;
  const tree = (bridges) => {
    const dir = join(root, `t${n++}`);
    writeExe(join(dir, "claude"), "#!/bin/sh\n");
    mkdirSync(join(dir, "resources"), { recursive: true });
    for (const [name, body] of Object.entries(bridges))
      writeExe(join(dir, "resources", name), `#!/bin/sh\n[ "$1" = --version ] && { echo '${name} 0.1.0'; exit 0; }\n${body}\n`);
    return join(dir, "claude");
  };
  const caps = (extra = {}) => JSON.stringify({ ev: "ready", proto: 1, desktop: "sway", caps: {
    clipboard: true, hud: "managed", keys: "modifier", window: true, notes: [], setup: [], ...extra } });
  const say = (line) => `printf '%s\\n' '${line}'\nexec cat >/dev/null`;
  // The two lines of --diagnose itself: the section, then its microphone line.
  const call = /^ {4}_diag_quick_write .*\n {4}_diag_qw_mic .*\n/m.exec(launcherSrc)?.[0];
  check("qw: the report calls the section, then the microphone line", !!call, true);
  const run = (electron, env, sway = launcherSrc.match(/^_diag_qw_sway=.*$/m)[0], niri = launcherSrc.match(/^_diag_qw_niri=.*$/m)[0]) => {
    const mic = [`_diag_qw_store=/nix/store; _diag_qw_tool_dirs=/nonexistent; _diag_qw_pulse_etc=/nonexistent; _diag_qw_system_sockets=/nonexistent/native; _diag_qw_lib_dirs='${env.MICDIRS ?? micDir}'`];
    const prelude = ["set -euo pipefail", sway, niri, ...mic, ...FNS.map(fn), hello].join("\n");
    const r = spawnSync(BASH, ["-c", `${prelude}\nELECTRON_BIN='${electron}'; DESKTOP_ID=com.anthropic.Claude; _diag_problems=(); _cu_log="$UD/logs/main.log"\n${call}printf 'P=%s\\n' "\${_diag_problems[@]:-}"`],
      { env: { PATH: `${coreBin}:/usr/bin:/bin`, HOME: home, UD: join(root, "no-settings"), ...env }, encoding: "utf8", timeout: 30000 });
    if (process.env.QW_SHOW) console.log((r.stdout || "") + (r.stderr || ""));
    // The microphone line ends the section: kept apart, the older checks read the section itself.
    const out = r.stdout || "", line = /^Quick write microphone = .*\n/m;
    return { out: out.replace(line, ""), mic: line.exec(out)?.[0] ?? "", status: r.status };
  };
  const SWAY = { XDG_SESSION_TYPE: "wayland", XDG_CURRENT_DESKTOP: "sway", SWAYSOCK: "/x" };
  const wl = (body) => tree({ "wlroots-bridge": body });

  let r = run(tree({}), { XDG_SESSION_TYPE: "x11", DISPLAY: ":0" });
  check("qw x11: one line, upstream's own", /upstream's own Quick write is used/.test(r.out) && r.out.split("\n").filter(Boolean).length === 3, true);
  check("qw x11: the microphone line too", r.mic !== "", true);
  r = run(wl(say(caps({ notes: ["The bar is hidden above fullscreen apps.", 'A "quoted" limit.'], setup: [{ id: "g", text: "Set keyboard grouping.", command: "swaymsg x", run: false, for: ["keys"] }] }))), SWAY);
  check("qw ready: available, keys, step text, notes", /desktop = sway, served by wlroots-bridge\n[\s\S]*\navailable\nhold keys \(caps.keys\) = modifier\nopen setup steps \(commands: Settings -> Desktop app -> Quick write, behind the "Extra" mark\):\n  - Set keyboard grouping\.\nlimits on this desktop:\n  - The bar is hidden above fullscreen apps\.\n  - A "quoted" limit\.\nP=\n/.test(r.out), true);
  check("qw ready: the command is not printed", r.out.includes("swaymsg x"), false);
  const sig = { XDG_SESSION_TYPE: "wayland", XDG_CURRENT_DESKTOP: "Hyprland", HYPRLAND_INSTANCE_SIGNATURE: "x" };
  check("qw sway switch: sway is served by default", launcherSrc.match(/^_diag_qw_sway=.*$/gm).join(), "_diag_qw_sway=1");
  r = run(wl(`echo started >'${join(root, "started")}'\n${say(caps())}`), SWAY, "_diag_qw_sway=");
  const js = readFileSync(join(repo, "js", "quick_write_wayland.js"), "utf8").match(/why: "(Quick write is not available on sway yet[^"]*)"/)[1];
  check("qw sway switched off: refused with the app's reason, no bridge started", [r.out.includes(`not available: ${js}\nP=\n`), existsSync(join(root, "started"))].join(), "true,false");
  r = run(wl(say(caps())), sig, "_diag_qw_sway=");
  check("qw sway switched off: Hyprland is served", /served by wlroots-bridge[\s\S]*\navailable\n/.test(r.out), true);
  r = run(wl(say(caps({ keys: "none" }))), SWAY);
  check("qw ready without hold keys: not available", /not available: this desktop cannot report a held key\n/.test(r.out), true);
  const argsFile = join(root, "args");
  r = run(wl(`echo "$*" >'${argsFile}'\nprintf '%s\\n' '{"ev":"unavailable","reason":"no key release here (${home}/x)"}'`), SWAY);
  check("qw unavailable: the bridge's reason, home shortened", r.out.includes("not available: no key release here (~/x)\n"), true);
  check("qw: passive start arguments", /^quick-write --own-pid \d+ --hud-title Claude Quick write --app-id com\.anthropic\.Claude\n$/.test(readFileSync(argsFile, "utf8")), true);
  r = run(wl(say("garbage {")), SWAY);
  check("qw garbage: reported, exit 0", r.status === 0 && r.out.includes("wlroots-bridge gave an unreadable answer: garbage {"), true);
  r = run(wl("exec sleep 600"), SWAY);
  check("qw hang: reported", r.out.includes("wlroots-bridge gave no answer within 3 s"), true);
  check("qw hang: the section ends", r.status, 0);
  r = run(tree({}), SWAY);
  check("qw missing bridge: reported, exit 0", r.status === 0 && r.out.includes("not available: wlroots-bridge not found"), true);
  r = run(wl(say(caps())), { ...SWAY, CDB_QUICK_WRITE_WAYLAND: "0" });
  check("qw kill switch", r.out.includes("switched off by CDB_QUICK_WRITE_WAYLAND=0"), true);
  const bin = join(root, "kwinbin");
  writeExe(join(bin, "kwin_wayland"), "#!/bin/sh\necho \"kwin $KV\"\n");
  const KDE = { XDG_SESSION_TYPE: "wayland", XDG_CURRENT_DESKTOP: "KDE", PATH: `${bin}:${coreBin}:/usr/bin:/bin` };
  const kt = tree({ "kwin-portal-bridge": `echo "$*" >'${argsFile}'\n${say(caps())}`, "x11-bridge": "exit 0" });
  r = run(kt, { ...KDE, KV: "6.7.2" });
  check("qw KDE 6.7: kwin bridge, available", /desktop = KDE Plasma 6\.7, served by kwin-portal-bridge[\s\S]*\navailable\n/.test(r.out), true);
  check("qw KDE: the key watcher is passed", readFileSync(argsFile, "utf8").includes("--x11-bridge "), true);
  r = run(kt, { ...KDE, KV: "6.5.0" });
  check("qw KDE 6.5: Anthropic's, ours needs 6.6", /desktop = KDE Plasma 6\.5\nprovider = Anthropic\nchoice = none[^\n]*\n[^\n]*\nthis package's version is not available: it needs KDE Plasma 6\.6 or newer\nAnthropic's own version is used here when Anthropic has switched it on/.test(r.out), true);
  // The bundled KDE bridge is there and cannot load, or it is not there.
  const dead = tree({}); writeExe(join(dirname(dead), "resources", "kwin-portal-bridge"), "#!/nonexistent/ld-linux.so.2\n");
  for (const [label, el, want] of [
    ["cannot load", dead, /\nprovider = Anthropic\nchoice = none[\s\S]*\nthis package's version is not available: kwin-portal-bridge cannot run \(exec failed with ENOENT[^\n]*\nAnthropic's own version[^\n]*\nP=Quick write: kwin-portal-bridge cannot run\n$/],
    ["missing", tree({}), /\nprovider = Anthropic\nchoice = none[\s\S]*\nthis package's version is not available: kwin-portal-bridge not found\nAnthropic's own version[^\n]*\nP=Quick write: kwin-portal-bridge not found - reinstall the package\n$/],
  ]) {
    r = run(el, { ...KDE, KV: "6.7.2" });
    check(`qw KDE, bridge ${label}: the cause and a Problems entry`, r.status === 0 && want.test(r.out), true);
  }
  r = run(tree({}), { ...KDE, KV: "6.7.2", CDB_QUICK_WRITE_WAYLAND: "0" });
  check("qw switched off: what is left is Anthropic's, a missing bridge is no problem then", /provider = Anthropic\n[\s\S]*switched off by CDB_QUICK_WRITE_WAYLAND=0: this package adds no Quick write here[\s\S]*\nP=\n$/.test(r.out), true);
  // The microphone's problem entries follow "Dictate anywhere" of the profile the
  // report reads, whatever the session or who provides Quick write.
  {
    const rt = join(root, "micrun"); mkdirSync(rt, { recursive: true });
    // ldconfig of the host may know the library: ours does not.
    const noLd = join(root, "noldc"); writeExe(join(noLd, "ldconfig"), "#!/bin/sh\necho ' nothing (libc6) => /none'\n");
    const ud = (name, on) => { const d = join(root, name); mkdirSync(d, { recursive: true }); writeFileSync(join(d, "claude_desktop_config.json"), JSON.stringify({ preferences: { sableOtterEnabled: on } }, null, 2)); return d; };
    const off = { MICDIRS: rt, XDG_RUNTIME_DIR: rt, UD: ud("ud-off", false), PATH: `${noLd}:${coreBin}:/usr/bin:/bin` };
    const on = { ...off, UD: ud("ud-on", true) };
    const seen = (x) => [/NOT FOUND[^\n]*NOT FOUND/.test(x.mic), (x.out.match(/microphone is unavailable/g) || []).length, x.mic.includes("(no problem listed: Quick write is not turned on in this profile)")].join();
    for (const [label, el, env, pre] of [
      ["sway, ours serves", wl(say(caps())), SWAY],
      ["X11", tree({}), { XDG_SESSION_TYPE: "x11", DISPLAY: ":0" }],
      ["Anthropic's version (KDE 6.5)", kt, { ...KDE, KV: "6.5.0" }],
      ["niri, ours serves", wl(say(caps())), { XDG_SESSION_TYPE: "wayland", XDG_CURRENT_DESKTOP: "niri", NIRI_SOCKET: "/x" }],
      ["no version at all (niri with its switch off)", wl(say(caps())), { XDG_SESSION_TYPE: "wayland", XDG_CURRENT_DESKTOP: "niri", NIRI_SOCKET: "/x" }, "_diag_qw_niri="],
      ["switched off by the environment", wl(say(caps())), { ...SWAY, CDB_QUICK_WRITE_WAYLAND: "0" }],
    ]) {
      const path = env.PATH ? { PATH: `${noLd}:${env.PATH}` } : {};
      check(`qw mic ${label}, Quick write on: both are problems`, seen(run(el, { ...env, ...on, ...path }, undefined, pre)), "true,2,false");
      check(`qw mic ${label}, Quick write off: the line only, and why`, seen(run(el, { ...env, ...off, ...path }, undefined, pre)), "true,0,true");
    }
  }
  // niri with its switch off: refused by name, before any bridge is started.
  rmSync(argsFile, { force: true });
  r = run(wl(`echo "$*" >'${argsFile}'\n${say(caps())}`), { XDG_SESSION_TYPE: "wayland", XDG_CURRENT_DESKTOP: "niri", NIRI_SOCKET: "/x" }, undefined, "_diag_qw_niri=");
  const niri = readFileSync(join(repo, "js", "quick_write_wayland.js"), "utf8").match(/NO_NIRI = "([^"]*)"/)[1];
  check("qw niri: refused with the app's reason, no helper started", [r.out.includes(`desktop = niri\nprovider = nobody\n`), r.out.includes(`not available: ${niri}\nP=\n`), existsSync(argsFile)].join(), "true,true,false");
  check("qw niri switch: on by default, as in the app", [launcherSrc.match(/^_diag_qw_niri=.*$/gm).join(), /^ {2}var NIRI = true;$/m.test(readFileSync(join(repo, "js", "quick_write_wayland.js"), "utf8"))].join(), "_diag_qw_niri=1,true");
  r = run(wl(say(caps({ keys: "none" }))), { XDG_SESSION_TYPE: "wayland", XDG_CURRENT_DESKTOP: "niri", NIRI_SOCKET: "/x" });
  check("qw niri: the helper is asked", r.out.includes("desktop = niri, served by wlroots-bridge\n"), true);
  // Umbriel, Wayfire: the sockets decide in the adapter's order (its test, [1a]).
  {
    const dir = join(root, "run"); mkdirSync(dir, { recursive: true });
    const s = (f) => { const p = join(dir, f); writeFileSync(p, ""); return p; }, none = { XDG_SESSION_TYPE: "wayland", WAYLAND_DISPLAY: "wayland-1" };
    const um = s("umbriel-wayland-1.sock"), wf = s("wayfire-wayland-1-.socket"), ni = s("niri.wayland-1.4711.sock"), el = wl(say(caps()));
    for (const [label, env, want] of [
      ["Umbriel", { UMBRIEL_SOCKET: um, XDG_CURRENT_DESKTOP: "umbriel" }, "Umbriel, served by wlroots-bridge"],
      ["Umbriel from a sway terminal", { UMBRIEL_SOCKET: um, SWAYSOCK: "/x" }, "Umbriel, served by wlroots-bridge"],
      ["sway from an Umbriel terminal", { UMBRIEL_SOCKET: um, SWAYSOCK: "/x", WAYLAND_DISPLAY: "wayland-2" }, "sway, served by wlroots-bridge"],
      ["Wayfire", { WAYFIRE_SOCKET: wf }, "Wayfire, served by wlroots-bridge"],
      ["Wayfire without its plugins", { WAYFIRE_CONFIG_FILE: "/x" }, "Wayfire, served by wlroots-bridge"],
      ["Wayfire by name", { XDG_CURRENT_DESKTOP: "Wayfire:wlroots" }, "Wayfire, served by wlroots-bridge"],
      ["Hyprland from a Wayfire terminal", { WAYFIRE_CONFIG_FILE: "/x", HYPRLAND_INSTANCE_SIGNATURE: "x" }, "Hyprland, served by wlroots-bridge"],
      ["niri from a sway terminal", { NIRI_SOCKET: ni, SWAYSOCK: "/x" }, "niri, served by wlroots-bridge"],
    ]) {
      r = run(el, { ...none, ...env });
      check(`qw ${label}`, [r.status, r.out.match(/^desktop = (.*)$/m)?.[1], r.out.includes("choice = none")].join("|"), `0|${want}|true`);
    }
    const step = JSON.stringify({ ev: "unavailable", reason: "Wayfire has its plugins off (ipc)", setup: [{ id: "wayfire-plugins", for: ["keys"], run: false, text: "Turn them on.", command: 'sed -i "s/x/& y/" ~/.config/wayfire.ini' }] });
    const sorted = step.replace(/"id":(.*),"command":("(?:[^"\\]|\\.)*")/, '"command":$2,"id":$1'); // wlroots-bridge sorts the names
    for (const [order, line] of [["text first", step], ["command first", sorted]]) {
      r = run(wl(`cat <<'X'\n${line}\nX`), { ...none, WAYFIRE_CONFIG_FILE: "/x" });
      check("qw Wayfire without its plugins: the reason, the step and its command, " + order, /not available: Wayfire has its plugins off \(ipc\)\n[\s\S]*\n {2}- Turn them on\.\n {4}sed -i "s\/x\/& y\/" ~\/\.config\/wayfire\.ini\nP=/.test(r.out), true);
    }
  }
  // The user's own hold keys.
  if (spawnSync("python3", ["--version"]).status === 0) {
    const ud = (json, jsonc, log, menus) => { const d = join(root, `ud${n++}`); mkdirSync(join(d, "logs"), { recursive: true }); if (menus) writeFileSync(join(d, "claude_desktop_config.json"), JSON.stringify({ preferences: menus })); if (json) writeFileSync(join(d, "claude-desktop-extra.json"), JSON.stringify(json)); if (jsonc) writeFileSync(join(d, "claude-desktop-extra.jsonc"), jsonc); if (log) writeFileSync(join(d, "logs", "claude-patches.log"), log); return d; };
    const el = wl(say(caps({ holdKeys: { classes: { "right-modifier": "shared", "modifier-pair": "shared", function: "taken" }, defaults: null, confirm: false } }))), own = () => r.out.match(/^own hold keys [^=]*= (.*)$/m)?.[1];
    for (const [label, args, want] of [
      ["none", [], "none"],
      ["two, one not possible here", [{ customShortcuts: { holdKeys: { dictate: "F8", card: "LeftAlt" } } }], "Dictate F8, Type LeftAlt (not possible here, the default counts)"],
      ["the .jsonc wins", [{ customShortcuts: { holdKeys: { dictate: "F8", talk: "F9" } } }, '{ "customShortcuts": { "holdKeys": { "dictate": "RightCtrl+RightShift", } } }'], "Dictate RightCtrl+RightShift (set in claude-desktop-extra.jsonc), Speak F9"],
      ["customShortcuts: false", [{ customShortcuts: { holdKeys: { dictate: "F8" } } }, '{ "customShortcuts": false }'], "none"],
      ["no key", [{ customShortcuts: { holdKeys: { dictate: "hello", talk: "Ctrl+Alt+D" } } }], "Dictate hello (not a key that can be held, the default counts), Speak Ctrl+Alt+D (not possible here, the default counts)"],
    ]) { r = run(el, { ...SWAY, UD: ud(...args) }); check(`qw own hold keys: ${label}`, own(), want); }
    // Which text is a key, and of which class: the app's own parser and this one agree.
    const g = {}; new Function("require", "globalThis", readFileSync(join(repo, "js", "custom_shortcuts_main.js"), "utf8"))((m) => (m === "electron" ? { app: { getPath: () => root, on() {} } } : createRequire(import.meta.url)(m)), g);
    const any = wl(say(caps({ holdKeys: { classes: { none: "x" }, defaults: null, confirm: false } }))), keysOf = ["RightCtrl", "right-option", "Left Shift", "RightShift+RightCtrl", "LeftCtrl+RightCtrl", "RightCtrl+RightShift+RightAlt", "Ctrl", "f8", "F13", "F25", "scroll-lock", "Menu", "constructor", "D", "Super", "Ctrl+Alt+D", "LeftCtrl+RightAlt+D", "Super+W", "Shift+A", "Shift+F9", "Ctrl+A+B", "Ctrl+Alt", "Ctrl+Escape", "AltGr+D", "Ctrl++", "ctrl+-", "Ctrl+PageUp", "Ctrl+Pause", "LeftCtrl+Super", "x".repeat(90)];
    const wrong = [];
    for (let i = 0; i < keysOf.length; i += 3) {
      const [dictate, talk, card] = keysOf.slice(i, i + 3), d = ud({ customShortcuts: { holdKeys: { dictate, talk, card } } });
      const got = spawnSync(BASH, ["-c", `set -euo pipefail\n${fn("_diag_setting")}\n_diag_setting holdkeys "$UD"`], { env: { PATH: "/usr/bin:/bin", UD: d }, encoding: "utf8" }).stdout.split("\n").filter(Boolean).map((l) => l.split("|")[2]);
      [dictate, talk, card].forEach((k, j) => { const p = g.__cdbCustomShortcuts._parseHoldKey(k), want = p.ok ? p.cls : ""; if (got[j] !== want) wrong.push(`${k.slice(0, 40)}: ${got[j]}, the app says ${want || "no key"}`); });
    }
    check("qw own hold keys: the classes are those of the app's parser", wrong.join("; "), "");
    // KDE that passes no keys on: only a function key of the user's own can be held, and
    // the helper says keys:none until the app has set it (tryOwn() in the adapter).
    const knone = (classes) => tree({ "kwin-portal-bridge": say(caps({ keys: "none", holdKeys: { classes, defaults: null, confirm: false }, setup: [{ id: "kde-forward-modifiers", text: "Allow it.", for: ["keys"], run: true }] })), "x11-bridge": "exit 0" }), kf = knone({ function: "taken" });
    for (const [label, el, args, want] of [
      ["F8 for Dictate: available, as in the app", kf, [{ customShortcuts: { holdKeys: { dictate: "F8" } } }], "available with your own key: Dictate F8. The other keys cannot be held on this desktop the way it is set up"],
      ["no own key: not available, and what would help", kf, [], "not available: this desktop cannot report a held key the way it is set up. A function key set in Settings -> Extra -> Custom Shortcuts works"],
      ["an own key it cannot hold either", kf, [{ customShortcuts: { holdKeys: { dictate: "LeftAlt" } } }], "not available: this desktop cannot report a held key the way it is set up. A function key set in Settings -> Extra -> Custom Shortcuts works"],
      ["F8 for a mode that is Off", kf, [{ customShortcuts: { holdKeys: { dictate: "F8" } } }, null, null, { sableOtterDictateHold: "off" }], "not available: this desktop cannot report a held key the way it is set up. A function key set in Settings -> Extra -> Custom Shortcuts works"],
      ["no function keys either", knone({}), [{ customShortcuts: { holdKeys: { dictate: "F8" } } }], "not available: this desktop cannot report a held key"],
    ]) { r = run(el, { ...KDE, KV: "6.7.2", UD: ud(...args) }); check(`qw KDE without key forwarding, ${label}`, r.out.match(/^(not )?available.*$/m)?.[0], want); }
    // niri without its include line, as the real helper says it: no key can be held before.
    const NIRI = { XDG_SESSION_TYPE: "wayland", XDG_CURRENT_DESKTOP: "niri", NIRI_SOCKET: "/x" }, real = JSON.parse(readFileSync(join(repo, "scripts", "tests", "linux", "fixtures", "quick-write-niri-ready.json"), "utf8"));
    const helper = (o) => { const f = join(root, "niri-ready-" + n); writeFileSync(f, JSON.stringify({ ...real, caps: { ...real.caps, ...o } }) + "\n"); return wl(`cat '${f}'\nexec cat >/dev/null`); };
    for (const [label, args] of [["no own key", []], ["an own key F8", [{ customShortcuts: { holdKeys: { dictate: "F8" } } }]]]) {
      r = run(helper({}), { ...NIRI, UD: ud(...args) });
      check(`qw niri, the include line is missing, ${label}: that is the reason, and the step has the line`, [r.out.match(/^(not )?available.*$/m)?.[0], r.out.match(/^hold keys .*$/m)?.[0], r.out.includes('  - Add this line at the end of your niri configuration (~/.config/niri/config.kdl): include optional=true "/run/user/1000/claude-quick-write/niri.kdl".')].join("|"),
        "not available: a line is missing in your niri configuration, the open setup step below shows it|hold keys (caps.keys) = none|true");
    }
    r = run(helper({ keys: "modifier", hud: "managed", setup: [] }), { ...NIRI, UD: ud() });
    check("qw niri, the line is there: available", [/^available$/m.test(r.out), /setup step/.test(r.out)].join(), "true,false");
    // Without python3 nobody knows whether one is set.
    const noPy = join(root, "nopy"); mkdirSync(noPy);
    for (const f of readdirSync("/usr/bin")) if (!/^python/.test(f)) symlinkSync(join("/usr/bin", f), join(noPy, f));
    r = run(kf, { ...KDE, KV: "6.7.2", PATH: `${bin}:${noPy}`, UD: ud({ customShortcuts: { holdKeys: { dictate: "F8" } } }) });
    check("qw KDE without key forwarding, no python3: it does not claim that no key is set", r.out.match(/^(not )?available.*$/m)?.[0], "not available: this desktop cannot report a held key the way it is set up. A function key set in Settings -> Extra -> Custom Shortcuts works (one may be set: python3 is needed to read it)");
    r = run(el, { ...SWAY, UD: ud({ customShortcuts: { holdKeys: { dictate: "F8" } } }, null, null, { sableOtterDictateHold: "off" }) });
    check("qw own hold keys: a mode that is Off", own(), "Dictate F8 (this mode is off in Settings -> Desktop app -> Quick write)");
    r = run(el, { ...SWAY, UD: ud(null, null, "x [quick-write] keys talk=a card=f9 dictate=c -> bound [\"talk\"], refused card: F9 is taken\nx [quick-write] hold talk down\n") });
    check("qw own hold keys: what the app was refused", r.out.includes("\nrefused the last time the app set the keys: card: F9 is taken\n"), true);
    r = run(el, { ...SWAY, UD: ud(null, null, "x [quick-write] keys talk=a card=b dictate=c -> bound [\"talk\"], could not check talk\n") });
    check("qw own hold keys: a key that could not be checked is neither fine nor refused", [r.out.includes("own shortcuts could not be checked: one of them may have a Quick write key\n"), r.out.includes("refused the last time")].join(), "true,false");
    r = run(el, { ...SWAY, UD: ud(null, null, "x [quick-write] keys talk=a -> bound [], refused card: old\nx [quick-write] keys talk=a card=b dictate=c -> bound [\"talk\"]\n") });
    check("... only the last answer counts", r.out.includes("refused the last time"), false);
  }
  // GNOME: the version Anthropic's code asks for decides, else the installed program's.
  writeExe(join(bin, "gdbus"), "#!/bin/sh\n[ -n \"$GV\" ] || exit 1\necho \"(<'$GV'>,)\"\n");
  writeExe(join(bin, "gnome-shell"), "#!/bin/sh\n[ -n \"$GSV\" ] || exit 1\necho \"GNOME Shell $GSV\"\n");
  const GNOME = { XDG_SESSION_TYPE: "wayland", XDG_CURRENT_DESKTOP: "ubuntu:GNOME", PATH: KDE.PATH, DISPLAY: ":0" };
  // Without a helper of ours that runs.
  for (const [gv, provider] of [["46.0", "Anthropic"], ["48.4", "Anthropic"], ["50.1", "Anthropic"], ["45.9", "nobody"], ["51.0", "nobody"], ["", "Anthropic"]]) {
    r = run(tree({}), { ...GNOME, GV: gv });
    check(`qw GNOME ${gv || "that does not answer"}, no helper: ${provider}`, [r.status, r.out.includes(`provider = ${provider}\n`), r.out.includes("choice = none"), /dictation\+local@claude\.com/.test(r.out), /needs GNOME Shell 46 to 50/.test(r.out), /version unknown: it needs 46 to 50/.test(r.out), /served by/.test(r.out)].join(),
      `0,true,true,${provider === "Anthropic"},${provider === "nobody"},${gv === ""},false`);
  }
  // With it, as the adapter decides (the table of test-quick-write-adapter.mjs [1b]).
  const gcaps = (extra = {}) => caps({ keys: "chord", hud: "host", notes: ["Hold F8 to dictate.", "Click the buttons on a card, the Enter, Tab and Escape keys still go to your app."], ...extra });
  const gt = tree({ "gnome-portal-bridge": `[ "$1" = doctor ] && exit 1\necho "$*" >'${argsFile}'\n${say(gcaps())}` }), gud = (v) => { const d = join(root, `ud${n++}`); mkdirSync(d, { recursive: true }); if (v) writeFileSync(join(d, "claude-desktop-extra.json"), JSON.stringify({ quickWriteRoute: { gnome: v } })); return d; };
  const python = spawnSync("python3", ["--version"]).status === 0;
  // GNOME's window for the keys was closed, or did not come: the app's own words
  // (notAdded() in the adapter), also with a function key of the user's own stored.
  for (const [text, want] of [["Add the Quick write keys in the window that GNOME opens.", "the keys were not added in GNOME's window"], ["Let Quick write ask GNOME for its keys again, the last try did not work.", "GNOME gave Quick write no keys"]]) {
    const d = gud("extra"); writeFileSync(join(d, "claude-desktop-extra.json"), JSON.stringify({ quickWriteRoute: { gnome: "extra" }, customShortcuts: { holdKeys: { talk: "F10" } } }));
    r = run(tree({ "gnome-portal-bridge": `[ "$1" = doctor ] && exit 1\n${say(gcaps({ keys: "none", holdKeys: { classes: { function: "taken", chord: "toggle" }, defaults: null, confirm: true }, setup: [{ id: "gnome-bind-keys", text, for: ["keys"], run: true }] }))}` }), { ...GNOME, GV: "51.2", UD: d });
    check("qw GNOME without its keys: " + want, r.out.match(/^(not )?available.*$/m)?.[0], "not available: " + want + ". Run in the Extra panel of Settings -> Desktop app -> Quick write asks GNOME again");
  }
  for (const [gv, gsv, stored, provider, choice] of [
    ["46.1", "", "", "Anthropic", false], ["47.0", "", "extra", "Anthropic", false],
    ["48.4", "", "", "Anthropic", true], ["50.0", "", "", "Anthropic", true], ["48.4", "", "extra", "Claude Desktop Extra", true],
    ["51.0", "", "", "Claude Desktop Extra", false], ["51.2", "", "anthropic", "Claude Desktop Extra", false], ["45.9", "", "", "nobody", false],
    ["", "48.2", "", "Anthropic", true], ["", "51.1", "", "Claude Desktop Extra", false],
    ["", "", "", "Claude Desktop Extra", true], ["", "", "anthropic", "Anthropic", true],
  ]) {
    if (stored && !python) continue;
    rmSync(argsFile, { force: true });
    r = run(gt, { ...GNOME, GV: gv, GSV: gsv, UD: gud(stored) });
    check(`qw GNOME ${gv || "(no answer)"}${gsv && ", program " + gsv}, ${stored || "nothing"} stored: ${provider}${choice ? ", a choice" : ""}`, [r.status, r.out.includes(`provider = ${provider}\nchoice = ${choice ? "Claude Desktop Extra or Anthropic" : "none"}`), existsSync(argsFile)].join(), `0,true,${provider === "Claude Desktop Extra"}`);
  }
  for (const [v, provider] of [["48.7", "Anthropic"], ["51.2", "Claude Desktop Extra"]]) {
    r = run(tree({ "gnome-portal-bridge": `[ "$1" = doctor ] && { echo '{"contract":1,"gnome_shell_version":"${v}"}'; exit 0; }\n${say(gcaps())}` }), { ...GNOME, GV: "", GSV: "" });
    check(`qw GNOME, only our helper knows ${v}: ${provider}`, r.out.includes(`provider = ${provider}\n`), true);
  }
  r = run(tree({ "gnome-portal-bridge": say(JSON.stringify({ ev: "unavailable", reason: "Quick write needs GNOME 48 or newer.", setup: [] })) }), { ...GNOME, GV: "", GSV: "" });
  check("qw GNOME, no version at all and our helper refuses: Anthropic's, as in the app", /provider = Anthropic\nchoice = none[\s\S]*this package's version is not available: Quick write needs GNOME 48 or newer\./.test(r.out), true);
  r = run(gt, { ...GNOME, GV: "47.2" });
  check("qw GNOME 47: why ours is not there", r.out.includes("this package's version is not available: it needs GNOME 48 or newer"), true);
  const G51 = { ...GNOME, GV: "51.0" };
  r = run(gt, G51);
  check("qw GNOME: available, where the keys are set, how the bar is shown, the helper's notes without the one that is not true", /desktop = GNOME 51\.0, served by gnome-portal-bridge\n[\s\S]*\navailable\nhold keys \(caps\.keys\) = chord \(set in the desktop's own shortcut dialog, not in Claude's menus\)\nlistening bar \(caps\.hud\) = host \(an X11 window of its own process, DISPLAY = :0\)\nlimits on this desktop:\n  - Hold F8 to dictate\.\nP=\n/.test(r.out), true);
  check("qw GNOME: passive start arguments", /^quick-write --own-pid \d+ --hud-title Claude Quick write --app-id com\.anthropic\.Claude\n$/.test(readFileSync(argsFile, "utf8")), true);
  r = run(tree({ "gnome-portal-bridge": say(JSON.stringify({ ev: "unavailable", reason: "Quick write needs xdg-desktop-portal 1.20 or newer.", setup: [] })) }), G51);
  check("qw GNOME, the helper refuses: its sentence", r.out.includes("\nnot available: Quick write needs xdg-desktop-portal 1.20 or newer.\nP=\n"), true);
  r = run(gt, { ...G51, DISPLAY: "" });
  const nox = readFileSync(join(repo, "js", "quick_write_wayland.js"), "utf8").match(/XWAYLAND = "([^"]*)"/)[1], xstep = readFileSync(join(repo, "js", "quick_write_wayland.js"), "utf8").match(/text: "(Install XWayland [^"]*)"/)[1];
  check("qw GNOME without XWayland: the app's reason, the app's step as a Problems entry", [r.out.includes(`not available: ${nox}\n`), r.out.includes(`\nP=Quick write: XWayland is not there (DISPLAY is not set). ${xstep}\n`)].join(), "true,true");
  r = run(tree({}), G51);
  check("qw GNOME 51, bridge missing: reported", r.out.includes("not available: gnome-portal-bridge not found"), true);
  r = run(gt, { ...GNOME, GV: "", SWAYSOCK: "/x" });
  check("qw sway that calls itself GNOME: sway", [r.out.includes("desktop = sway"), r.out.includes("choice = none"), r.out.includes("provider = nobody")].join(), "true,true,true");
  // The user's choice, on a desktop where both run.
  const uds = (json, jsonc) => { const d = join(root, `ud${n++}`); mkdirSync(d, { recursive: true }); if (json) writeFileSync(join(d, "claude-desktop-extra.json"), json); if (jsonc) writeFileSync(join(d, "claude-desktop-extra.jsonc"), jsonc); return d; };
  const pick = (kde, more = {}) => JSON.stringify({ quickWriteRoute: { kde, ...more } });
  const locked = (v) => `{ // mine\n  "quickWriteRoute": { "kde": ${JSON.stringify(v)}, },\n}\n`;
  if (spawnSync("python3", ["--version"]).status !== 0) console.log("  SKIP qw choice: no python3");
  else for (const [label, ud, env, provider, how] of [
    ["nobody chose", uds(), {}, "Claude Desktop Extra", "the default, nobody chose"],
    ["Anthropic chosen", uds(pick("anthropic")), {}, "Anthropic", "chosen in Settings"],
    ["ours chosen", uds(pick("extra")), {}, "Claude Desktop Extra", "chosen in Settings"],
    ["a choice for GNOME only", uds(JSON.stringify({ quickWriteRoute: { gnome: "anthropic" } })), {}, "Claude Desktop Extra", "the default, nobody chose"],
    ["no valid value", uds(pick("both")), {}, "Claude Desktop Extra", "the default, nobody chose"],
    ["not an object", uds('{ "quickWriteRoute": "anthropic" }'), {}, "Claude Desktop Extra", "the default, nobody chose"],
    ["the .jsonc wins", uds(pick("extra"), locked("anthropic")), {}, "Anthropic", "set in claude-desktop-extra.jsonc, the choice is locked"],
    ["a broken .jsonc is skipped", uds(pick("anthropic"), "{ broken"), {}, "Anthropic", "chosen in Settings"],
    ["the kill switch is above it", uds(pick("extra"), locked("extra")), { CDB_QUICK_WRITE_WAYLAND: "0" }, "Anthropic", "set by CDB_QUICK_WRITE_WAYLAND=0, the choice is locked"],
  ]) {
    rmSync(argsFile, { force: true });
    r = run(kt, { ...KDE, KV: "6.7.2", UD: ud, ...env });
    check(`qw choice, ${label}: ${provider}`, [r.status, r.out.includes(`provider = ${provider}\nchoice = Claude Desktop Extra or Anthropic: ${how}`), existsSync(argsFile)].join(), `0,true,${provider !== "Anthropic"}`);
  }
  r = run(kt, { ...KDE, KV: "6.5.0", UD: uds(pick("extra")) });
  check("qw choice: ignored where only one version runs", /provider = Anthropic\nchoice = none/.test(r.out), true);
  r = run(tree({}), { XDG_SESSION_TYPE: "wayland", XDG_CURRENT_DESKTOP: "COSMIC" });
  for (const [desktop, name] of [["sway", "SWAYSOCK"], ["sway:wlroots", "SWAYSOCK"], ["Hyprland", "HYPRLAND_INSTANCE_SIGNATURE"], ["niri", "NIRI_SOCKET"]]) {
    const x = run(tree({}), { XDG_SESSION_TYPE: "wayland", XDG_CURRENT_DESKTOP: desktop });
    check(`qw ${desktop} without ${name}: names it`, x.out.includes(`desktop = ${desktop}\nprovider = nobody\n`) &&
      x.out.includes(`not available: ${name} is not set in this environment, so this desktop is not recognized; start Claude Desktop from inside the session\n`), true);
  }
  check("qw COSMIC", r.out.includes("desktop = COSMIC\nprovider = nobody\n") && r.out.includes("not available: this package has no Quick write backend for this desktop\n"), true);
});

// ---------------------------------------------------------------- D17
// Issue #400: on a Wayland session that names no wlroots compositor the app can
// ask wlroots-bridge's doctor (setting computerUseWlrootsProbe, default off).
// --diagnose must mark the same bridge, and exactly one.
console.log("D17: --diagnose marks the bridge the app uses on a labwc-like session");
safe("D17", () => {
  const root = join(scratch, "d17");
  const GOOD = { contract: 1, bridge: "wlroots-bridge", backend: "wlroots", session_match: true, backend_reachable: true,
    backend_error: null, session_supported: false, globals: { foreign_toplevel_wlr: 3, foreign_toplevel_ext: 1 } };
  let n = 0;
  // o: doctor (object, or a string printed as is), exit, settings (.json
  // object) or json (text), jsonc (text), env, wlroots (script override),
  // noWlroots (the bundled bridge is absent).
  const run = (o = {}) => {
    const dir = join(root, String(++n));
    const home = join(dir, "home");
    const conf = join(home, ".config", "Claude");
    mkdirSync(conf, { recursive: true });
    if (o.settings) writeFileSync(join(conf, "claude-desktop-extra.json"), JSON.stringify(o.settings));
    if (o.jsonc) writeFileSync(join(conf, "claude-desktop-extra.jsonc"), o.jsonc);
    if (o.json) writeFileSync(join(conf, "claude-desktop-extra.json"), o.json);
    const calls = join(dir, "calls");
    const doc = typeof o.doctor === "string" ? o.doctor : JSON.stringify(o.doctor || GOOD, null, 2);
    const electron = fakeTree(join(dir, "tree"), {
      "x11-bridge": "#!/bin/sh\necho 'x11-bridge 0.1.0'\n",
      "wlroots-bridge": o.wlroots || `#!/bin/sh\ncase "$1" in --version) echo 'wlroots-bridge 0.1.0';; doctor) echo doctor >> ${calls}; cat <<'JSON'\n${doc}\nJSON\nexit ${o.exit || 0};; *) exit 2;; esac\n`,
    });
    if (o.noWlroots) rmSync(join(dir, "tree", "resources", "wlroots-bridge"));
    const r = spawnSync(BASH, [o.launcher || launcherPath, "--diagnose"], {
      env: { PATH: o.path || "/usr/bin:/bin", HOME: home, CLAUDE_ELECTRON: electron, XDG_RUNTIME_DIR: join(dir, "run"),
             XDG_SESSION_TYPE: "wayland", WAYLAND_DISPLAY: "wayland-9", XDG_CURRENT_DESKTOP: "labwc:wlroots", ...(o.env || {}) },
      encoding: "utf8", timeout: 90000 });
    const out = r.stdout || "";
    const used = out.split("\n").filter((l) => / runs = .*\(used on this session\)$/.test(l)).map((l) => l.split(" ")[0]).join(",");
    const notes = out.split("\n").filter((l) => /computerUseWlrootsProbe/.test(l));
    const doctors = existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n").length : 0;
    const runs = out.split("\n").filter((l) => / runs = /.test(l)).map((l) => l.replace(/\(\/[^)]*\/resources\//, "(<res>/"));
    const said = out.split("\n").filter((l) => /computerUseWlrootsProbe|can serve this session/.test(l)).length;
    return { status: r.status, out, used, notes, doctors, runs, said };
  };
  const HINT = "  wlroots-bridge can serve this session: switch it on in Settings -> Extra -> Computer Use (computerUseWlrootsProbe)";
  const ON = { computerUseWlrootsProbe: true };
  let r = run();
  check("setting off: exit 0, x11-bridge is the session's bridge", `${r.status} ${r.used}`, "0 x11-bridge");
  check("setting off, doctor would pass: one hint line", r.notes.join("\n"), HINT);
  check("setting off: the hint follows the wlroots-bridge line",
    r.out.includes(`\nwlroots-bridge runs = ok wlroots-bridge 0.1.0\n${HINT}\n`), true);
  const offDoctors = r.doctors;
  check("setting off: doctor is asked once", offDoctors, 1);
  r = run({ settings: ON });
  check("setting on, passing doctor: wlroots-bridge is marked too", r.used, "x11-bridge,wlroots-bridge");
  check("setting on, passing doctor: no note", r.notes.length, 0);
  check("setting on: doctor is asked once", r.doctors, 1);
  check("setting on: the doctor section still reports it", /\[wlroots-bridge\] .*\n {2}doctor: contract=1 /.test(r.out), true);
  r = run({ jsonc: '{\n  // mine\n  "computerUseWlrootsProbe": true,\n}\n' });
  check("setting on in the .jsonc (comment, trailing comma)", r.used, "x11-bridge,wlroots-bridge");
  r = run({ settings: ON, jsonc: '{ "computerUseWlrootsProbe": false }' });
  check(".jsonc false wins over .json true", r.used, "x11-bridge");
  r = run({ settings: { computerUseWlrootsProbe: "true" } });
  check('setting "true" (a string) is off', `${r.used} ${r.notes.join("\n")}`, `x11-bridge ${HINT}`);
  r = run({ settings: ON, jsonc: '{ "computerUseWlrootsProbe": "true" }' });
  check("a non-boolean in the .jsonc wins and is off", r.used, "x11-bridge");

  const bad = (label, o, why) => {
    const x = run({ settings: ON, ...o });
    check(`setting on, ${label}: fallback marked`, x.used, "x11-bridge");
    check(`setting on, ${label}: the failed check is named`, x.notes.length === 1 && why.test(x.notes[0]), true);
    const off = run(o);
    check(`setting off, ${label}: no hint`, `${off.status} ${off.notes.length} ${off.used}`, "0 0 x11-bridge");
  };
  bad("session_match false", { doctor: { ...GOOD, session_match: false } }, /is not used: .*session_match is not true/);
  bad("backend_reachable false", { doctor: { ...GOOD, backend_reachable: false } }, /backend_reachable is not true/);
  bad("foreign_toplevel_wlr null", { doctor: { ...GOOD, globals: { foreign_toplevel_wlr: null, foreign_toplevel_ext: 1 } } }, /foreign_toplevel_wlr is not a number/);
  bad("contract 2", { doctor: { ...GOOD, contract: 2 } }, /contract is not 1/);
  bad("doctor exits non-zero", { exit: 1 }, /doctor failed \(exit 1\)/);
  bad("doctor prints garbage", { doctor: '{"contract":1, truncated' }, /doctor printed no JSON object/);
  bad("wlroots-bridge cannot run", { wlroots: "#!/bin/sh\nexit 1\n" }, /is not used: wlroots-bridge cannot run/);

  for (const desk of ["GNOME", "KDE"]) {
    const env = { XDG_CURRENT_DESKTOP: desk };
    const off = run({ env }), on = run({ env, settings: ON });
    check(`${desk}: the setting changes no mark and adds no note`,
      `${on.used === off.used} ${off.notes.length + on.notes.length} ${/(^|,)wlroots-bridge/.test(on.used)}`, "true 0 false");
  }
  for (const v of ["SWAYSOCK", "HYPRLAND_INSTANCE_SIGNATURE", "NIRI_SOCKET", "UMBRIEL_SOCKET"]) {
    r = run({ env: { [v]: "/x" }, settings: ON });
    check(`${v}: marks as before, no note`, `${r.used} ${r.notes.length}`, "x11-bridge,wlroots-bridge 0");
  }
  // Sessions the probe never touches: nothing is said about it, and the `runs =`
  // lines are the ones the release before the probe (v19.56994.1-3) prints.
  const USED = " (used on this session)";
  const released = (wlrootsUsed) => [
    `x11-bridge runs = ok x11-bridge 0.1.0${USED}`,
    `wlroots-bridge runs = ok wlroots-bridge 0.1.0${wlrootsUsed ? USED : ""}`,
    "gnome-portal-bridge runs = MISSING (<res>/gnome-portal-bridge)",
    "kwin-portal-bridge runs = MISSING (<res>/kwin-portal-bridge)",
  ].join("\n");
  const X11 = { XDG_SESSION_TYPE: "x11", DISPLAY: ":0" };
  for (const [label, env, wlrootsUsed] of [
    ["sway", { XDG_CURRENT_DESKTOP: "sway", SWAYSOCK: "/x" }, true],
    ["GNOME", { XDG_CURRENT_DESKTOP: "GNOME" }, false],
    ["KDE", { XDG_CURRENT_DESKTOP: "KDE" }, false],
    ["niri", { XDG_CURRENT_DESKTOP: "niri", NIRI_SOCKET: "/x" }, true],
    ["x11 type with WAYLAND_DISPLAY", X11, false],
    ["x11 type with WAYLAND_DISPLAY and SWAYSOCK", { ...X11, SWAYSOCK: "/x" }, true],
    ["x11 type with WAYLAND_DISPLAY on GNOME", { ...X11, XDG_CURRENT_DESKTOP: "GNOME" }, false],
    ["CLAUDE_CU_MODE=kwin-wayland on labwc", { CLAUDE_CU_MODE: "kwin-wayland" }, false],
  ]) {
    for (const [state, settings] of [["off", undefined], ["on", ON]]) {
      const x = run({ env, settings });
      check(`${label}, switch ${state}: nothing said about the probe`, `${x.status} ${x.said}`, "0 0");
      check(`${label}, switch ${state}: the released runs = lines`, x.runs.join("\n"), released(wlrootsUsed));
    }
  }
  // A desktop named sway or Hyprland without its variable: said, never probed.
  const lost = (desk, name) => `  the desktop is named ${desk} but ${name} is not set in this environment: on ${desk}, start Claude Desktop from inside the session; on another compositor the desktop has to carry its own name for the switch computerUseWlrootsProbe to apply`;
  for (const [current, desk, name] of [["sway:wlroots", "sway", "SWAYSOCK"], ["Hyprland", "Hyprland", "HYPRLAND_INSTANCE_SIGNATURE"],
                                       ["hyprland", "Hyprland", "HYPRLAND_INSTANCE_SIGNATURE"]]) {
    const env = { XDG_CURRENT_DESKTOP: current };
    for (const [state, settings] of [["off", undefined], ["on", ON]]) {
      const x = run({ env, settings });
      check(`${current} without ${name}, switch ${state}: the one line`, x.notes.join("\n"), lost(desk, name));
      check(`${current} without ${name}, switch ${state}: no probe mark, no hint`,
        `${x.used} ${x.out.includes("can serve this session")}`, "x11-bridge false");
    }
    r = run({ env: { ...env, [name]: "/x" }, settings: ON });
    check(`${current} with ${name}: no line, wlroots-bridge marked`, `${r.said} ${r.used}`, "0 x11-bridge,wlroots-bridge");
  }
  // The app trims each part of the desktop name.
  for (const [current, desk, name] of [[" sway", "sway", "SWAYSOCK"], ["sway ", "sway", "SWAYSOCK"], ["\tsway", "sway", "SWAYSOCK"],
                                       ["foo: Hyprland", "Hyprland", "HYPRLAND_INSTANCE_SIGNATURE"]]) {
    for (const [state, settings] of [["off", undefined], ["on", ON]]) {
      const x = run({ env: { XDG_CURRENT_DESKTOP: current }, settings });
      check(`${JSON.stringify(current)}, switch ${state}: the line, no mark, no hint`,
        `${x.notes.join("\n") === lost(desk, name)} ${x.used} ${x.out.includes("can serve this session")}`, "true x11-bridge false");
    }
  }
  // The session type's case is the app's to ignore.
  const typeOnly = { XDG_SESSION_TYPE: "Wayland", WAYLAND_DISPLAY: "" };
  r = run({ env: typeOnly, settings: ON });
  check('XDG_SESSION_TYPE="Wayland" without WAYLAND_DISPLAY: probed', /(^|,)wlroots-bridge/.test(r.used), true);
  r = run({ env: { ...typeOnly, XDG_CURRENT_DESKTOP: "sway" } });
  check('XDG_SESSION_TYPE="Wayland" without WAYLAND_DISPLAY, sway-named: the line', r.notes.join("\n"), lost("sway", "SWAYSOCK"));
  // "X11" with WAYLAND_DISPLAY is not an explicit x11 to the launcher: it hands
  // the app XDG_SESSION_TYPE=wayland, so the report answers for that.
  r = run({ env: { XDG_SESSION_TYPE: "X11" }, settings: ON });
  check('XDG_SESSION_TYPE="X11" with WAYLAND_DISPLAY: passed to the app as wayland, probed',
    `${r.out.includes("XDG_SESSION_TYPE = wayland (as passed to the app; raw from the session: X11)")} ${/(^|,)wlroots-bridge/.test(r.used)}`, "true true");
  r = run({ env: { XDG_CURRENT_DESKTOP: "swaybar-demo" }, settings: ON });
  check("swaybar-demo is not sway: probed as any other desktop", `${r.said} ${r.used}`, "0 x11-bridge,wlroots-bridge");
  r = run({ env: { XDG_CURRENT_DESKTOP: "sway" }, settings: { computerUseBackgroundDisplay: { enabled: true, kind: "x11", display: ":99" } } });
  check("sway-named with a background display: no line", r.said, 0);
  // The app's JSON.parse refuses NaN and Infinity, in the settings and in doctor.
  r = run({ json: '{ "computerUseWlrootsProbe": true, "x": NaN }' });
  check("NaN in the .json: the file counts for nothing", r.used, "x11-bridge");
  r = run({ json: '{ "computerUseWlrootsProbe": true, "x": -Infinity }' });
  check("-Infinity in the .json: the file counts for nothing", r.used, "x11-bridge");
  r = run({ settings: ON, jsonc: '{ "computerUseWlrootsProbe": true, "x": Infinity }' });
  check("Infinity in a .jsonc that names the key: off", r.used, "x11-bridge");
  r = run({ settings: ON, jsonc: '{ "computerUseWlrootsProbe": true, "x": NaN }' });
  check("NaN in a .jsonc that names the key: off", r.used, "x11-bridge");
  for (const word of ["NaN", "Infinity"]) {
    r = run({ settings: ON, doctor: JSON.stringify(GOOD).replace(/}$/, `,"x":${word}}`) });
    check(`${word} in the doctor JSON: not used, said`, `${r.used} ${/doctor printed no JSON object$/.test(r.notes.join("\n"))}`, "x11-bridge true");
  }
  // No bundled bridge at all.
  r = run({ noWlroots: true, settings: ON });
  check("bundled bridge missing, switch on: said", r.notes.join("\n"),
    "  computerUseWlrootsProbe is on, but wlroots-bridge is not used: wlroots-bridge is missing");
  r = run({ noWlroots: true });
  check("bundled bridge missing, switch off: nothing said", `${r.status} ${r.said}`, "0 0");
  // An override that does not resolve or run: the app never asks the bundled bridge instead.
  const broken = join(root, "broken-bridge");
  writeExe(broken, "#!/bin/sh\nexit 1\n");
  for (const [label, bin, why] of [["missing", join(root, "nope"), /is not used: WLROOTS_BRIDGE_BIN is set to a file that cannot be executed$/],
                                   ["cannot run", broken, /is not used: wlroots-bridge cannot run \(WLROOTS_BRIDGE_BIN=.*broken-bridge\)$/]]) {
    const env = { WLROOTS_BRIDGE_BIN: bin };
    const on = run({ env, settings: ON }), off = run({ env });
    check(`override ${label}, switch on: no mark, the override is named`,
      `${/(^|,)wlroots-bridge/.test(on.used)} ${on.notes.length === 1 && why.test(on.notes[0])}`, "false true");
    check(`override ${label}, switch off: no hint`, off.notes.length, 0);
  }
  // Without a python3 that works the switch cannot be read.
  const bins = (name, python) => {
    const dir = join(root, name);
    mkdirSync(dir, { recursive: true });
    for (const d of ["/usr/bin", "/bin"]) {
      for (const t of readdirSync(d)) {
        if (/^python/.test(t)) continue;
        try { symlinkSync(join(d, t), join(dir, t)); } catch (e) { if (e.code !== "EEXIST") throw e; }
      }
    }
    if (python) writeExe(join(dir, "python3"), python);
    return dir;
  };
  // The launcher adds /usr/bin to any PATH, so "missing" takes a copy that does not.
  const bare = join(root, "launcher-bare-path.sh");
  const addsDirs = /^for _d in \/usr\/local\/bin \/usr\/bin [^\n]*; do$/m;
  check("the launcher line that adds the system folders is where expected", addsDirs.test(launcherSrc), true);
  writeFileSync(bare, launcherSrc.replace(addsDirs, "for _d in; do"));
  for (const [label, path, launcher, why] of [["missing", bins("nopython", ""), bare, "python3 is needed to read claude-desktop-extra.json"],
                                              ["failing", bins("badpython", "#!/bin/sh\nexit 1\n"), launcherPath, "the settings files could not be read"]]) {
    r = run({ path, launcher, settings: ON });
    check(`python3 ${label}: said as unknown, nothing claimed`, `${r.used} | ${r.notes.join("\n")}`,
      `x11-bridge |   computerUseWlrootsProbe = unknown (${why})`);
  }
  // The contract lets doctor take 5 s; the probe waits 6.
  r = run({ settings: ON, wlroots: `#!/bin/sh\ncase "$1" in --version) echo 'wlroots-bridge 0.1.0';; doctor) sleep 4; echo '${JSON.stringify(GOOD)}';; *) exit 2;; esac\n` });
  check("doctor answering after 4 s still counts", r.used, "x11-bridge,wlroots-bridge");
  const target = { computerUseBackgroundDisplay: { enabled: true, kind: "x11", display: ":99" } };
  r = run({ settings: { ...ON, ...target } });
  check("background display: no probe, no note", `${r.used} ${r.notes.length}`, "x11-bridge 0");
  r = run({ env: { NIRI_SOCKET: "/x" }, settings: target });
  check("background display on a niri session: marks as before", r.used, "x11-bridge,wlroots-bridge");
  r = run({ env: { XDG_SESSION_TYPE: "x11", WAYLAND_DISPLAY: "", DISPLAY: ":0" }, settings: ON });
  check("X11 session: x11-bridge only, no probe", `${r.used} ${r.notes.length}`, "x11-bridge 0");
});

// ---------------------------------------------------------------- D18
// Shared libraries the loader cannot find stop the app before its first log
// line, so --diagnose asks ldd. An ldd that is absent or fails says nothing
// about the app: no problem then.
console.log("D18: shared libraries of the Electron binary and the native module");
const NODE_REL = join("resources", "app.asar.unpacked", "node_modules", "@ant", "claude-native", "claude-native-binding.node");
const lddFake = (path, app, node, rc = 0) => writeExe(path,
  `#!/bin/sh\ncase "$1" in *.node) printf '${node}';; *) printf '${app}';; esac\nexit ${rc}\n`);
const LDD_OK = "\\tlibc.so.6 => /usr/lib/libc.so.6 (0x00007f)\\n";
const LDD_APP = LDD_OK + "\\tlibnspr4.so => not found\\n\\tlibnss3.so => not found\\n\\tlibnspr4.so => not found\\n";
const LDD_NODE = "\\tlibpipewire-0.3.so.0 => not found\\n" + LDD_OK;
const APP_PROBLEM = "the app cannot start: 2 shared libraries are missing (first: libnspr4.so) - install the packages that provide them";
const NODE_PROBLEM = "the app's native module (claude-native-binding.node) cannot load: 1 shared library is missing (first: libpipewire-0.3.so.0) - install the packages that provide them";
safe("D18", () => {
  const root = join(scratch, "d18");
  const electron = fakeTree(join(root, "tree"), {});
  mkdirSync(dirname(join(root, "tree", NODE_REL)), { recursive: true });
  writeFileSync(join(root, "tree", NODE_REL), "node");
  const libs = (dirs, env = {}, bin = electron) => {
    const r = runFns(["_canonical_electron_bin", "_diag_which_in", "_diag_shared_libs"],
      `APP_ID=claude; ELECTRON_BIN='${bin}'; _diag_problems=(); _diag_shared_libs '${dirs}'; printf 'P=%s\\n' "\${_diag_problems[@]:-}"`,
      { PATH: coreBin, HOME: join(root, "home"), ...env });
    if (r.status !== 0) console.log(r.err);
    return r.out;
  };
  // dirname is not among the shared core tools.
  const dn = (spawnSync("sh", ["-c", "command -v dirname"], { encoding: "utf8" }).stdout || "").trim();
  writeExe(join(coreBin, "dirname"), `#!/bin/sh\nexec ${dn} "$@"\n`);
  lddFake(join(root, "clean", "ldd"), LDD_OK, LDD_OK);
  lddFake(join(root, "bad", "ldd"), LDD_APP, LDD_NODE);
  lddFake(join(root, "fail", "ldd"), LDD_APP, LDD_NODE, 1);
  const line = (what, s) => `shared libraries of ${what} = ${s}`;
  const both = (s) => `${line("claude", s)}\n${line("claude-native-binding.node", s)}\nP=`;
  check("everything resolves: said, no problem", libs(join(root, "clean")), both("all shared libraries resolve"));
  check("unresolved sonames: listed once each, one problem per file", libs(join(root, "bad")), [
    line("claude", "NOT FOUND: libnspr4.so libnss3.so"),
    line("claude-native-binding.node", "NOT FOUND: libpipewire-0.3.so.0"),
    `P=${APP_PROBLEM}`, `P=${NODE_PROBLEM}`].join("\n"));
  check("no ldd: not checked, no problem", libs(join(root, "none")), "shared libraries = not checked (no ldd)\nP=");
  check("ldd fails: not checked, no problem", libs(join(root, "fail")), both(`not checked (${root}/fail/ldd failed, exit 1)`));
  check("ldd only on PATH is used", libs(join(root, "none"), { PATH: `${root}/bad:${coreBin}` }).includes(`P=${APP_PROBLEM}`), true);
  check("the system's ldd wins over one on PATH", libs(join(root, "clean"), { PATH: `${root}/bad:${coreBin}` }), both("all shared libraries resolve"));
  check("the second folder of the list is searched", libs(`${root}/none:${root}/bad`).includes(`P=${APP_PROBLEM}`), true);
  check("no Electron binary: not checked", libs(join(root, "bad"), {}, ""), "shared libraries = not checked (no Electron binary)\nP=");
  // A profile's copy may be stale here (--diagnose does not refresh it): its source tree is asked.
  const home = join(root, "home");
  const copy = join(home, ".local", "lib", "claude-desktop", "claude-work");
  writeExe(copy, "#!/bin/sh\n");
  writeExe(join(root, "bycopy", "ldd"), `#!/bin/sh\ncase "$1" in "${home}"/*) printf '${LDD_APP}';; *) printf '${LDD_OK}';; esac\n`);
  check("a profile's copy: its source tree is checked", libs(join(root, "bycopy"), { CLAUDE_ELECTRON: electron }, copy), both("all shared libraries resolve"));
  // Nix: the binary lives in the store.
  const nixCore = join(root, "nixcore");
  writeExe(join(nixCore, "readlink"), "#!/bin/sh\necho /nix/store/x-claude/lib/claude-desktop/claude\n");
  check("Nix store: not checked, with the reason", libs(join(root, "bad"), { PATH: `${nixCore}:${coreBin}` }),
    "shared libraries = linked libraries not checked (Nix package: the store paths fix them)\nP=");

  // glibc's ldd reports a library that is too old on stderr and exits 0.
  const stderrLdd = (dir, app) => writeExe(join(root, dir, "ldd"),
    `#!/bin/sh\ncase "$1" in *.node) printf '${LDD_OK}';; *) printf '${LDD_OK}'; cat >&2 <<'EOF'\n${app}\nEOF\n;; esac\n`);
  const tooOld = (v) => `/app/claude: /usr/lib64/libc.so.6: version \`${v}' not found (required by /app/claude)`;
  stderrLdd("old", `${tooOld("GLIBC_2.38")}\n${tooOld("GLIBC_2.38")}`);
  check("too old on stderr, exit 0: line and problem", libs(join(root, "old")), [
    line("claude", "TOO OLD: libc.so.6 (GLIBC_2.38)"),
    line("claude-native-binding.node", "all shared libraries resolve"),
    "P=the app cannot start: the system's library is older than the app needs (first: libc.so.6 (GLIBC_2.38)) - update the package of each library that is too old"].join("\n"));
  writeExe(join(root, "mixed", "ldd"),
    `#!/bin/sh\nprintf '\\tlibnss3.so => not found\\n'\ncat >&2 <<'EOF'\n${tooOld("GLIBC_2.38")}\nEOF\n`);
  check("missing and too old: both kinds named", libs(join(root, "mixed")).split("\n").filter((l) => /claude =|cannot start/.test(l)).join("\n"), [
    line("claude", "NOT FOUND: libnss3.so; TOO OLD: libc.so.6 (GLIBC_2.38)"),
    "P=the app cannot start: 1 shared library is missing (first: libnss3.so) and the system's library is older than the app needs (first: libc.so.6 (GLIBC_2.38)) - install the packages that provide them, and update the package of each library that is too old"].join("\n"));
  stderrLdd("noise", "ldd: warning: you do not have execution permission for `/app/claude'");
  check("another warning on stderr, exit 0: all resolve, no problem", libs(join(root, "noise")), both("all shared libraries resolve"));

  // The whole report, with the literal folders of a launcher copy pointed at the fakes.
  const LIT = "_diag_shared_libs /usr/bin:/bin:/usr/sbin:/sbin\n";
  const PDB = "_diag_portage_pkg /var/db/pkg ";
  check("literals are where expected", [LIT, PDB].map((l) => launcherSrc.split(l).length - 1).join(), "1,1");
  const db = join(root, "pkgdb");
  const full = (lddDir) => {
    const copyPath = join(root, "launcher.sh");
    writeFileSync(copyPath, launcherSrc.replace(LIT, `_diag_shared_libs ${lddDir}\n`)
      .replace("pacman -Q claude-desktop-extra", "false").replace("pacman -Q claude-desktop-bin", "false")
      .replaceAll("dpkg-query -W", "false").replaceAll("_diag_has_rpmdb &&", "false &&")
      .replace(PDB, `_diag_portage_pkg ${db} `)
      .replace("_diag_qw_system_sockets=/run/", `_diag_qw_system_sockets=${root}/no-run/`).replace(":/var/run/pulse/native", ""));
    return spawnSync(BASH, [copyPath, "--diagnose"], {
      env: { PATH: "/usr/bin:/bin", HOME: home, CLAUDE_ELECTRON: electron, XDG_RUNTIME_DIR: join(root, "run"),
             XDG_SESSION_TYPE: "wayland", WAYLAND_DISPLAY: "wayland-9", XDG_CURRENT_DESKTOP: "sway" },
      encoding: "utf8", timeout: 90000,
    });
  };
  let r = full(join(root, "bad"));
  let probs = (r.stdout || "").split("--- Problems found ---")[1] || "";
  check("full report: exit status", r.status, 0);
  check("full report: the microphone line ends the Quick write section", /^--- Quick write ---\n(?:[^\n]+\n)*Quick write microphone = [^\n]+\n\n--- Local Cowork VM/m.test(r.stdout || ""), true);
  check("full report: both sentences under Problems found", probs.includes(`- ${APP_PROBLEM}\n`) && probs.includes(`- ${NODE_PROBLEM}\n`), true);
  check("full report: no package database -> the fallback line", /^package = \(no system package: AppImage\/Nix\/manual\)$/m.test(r.stdout || ""), true);
  // "Dictate anywhere" is read from the userData dir the report reads: the -3p one when its main.log is newer.
  const profile = (suffix, on, age) => {
    const d = join(home, ".config", `Claude${suffix}`);
    mkdirSync(join(d, "logs"), { recursive: true });
    writeFileSync(join(d, "claude_desktop_config.json"), JSON.stringify({ preferences: { sableOtterEnabled: on } }));
    const log = join(d, "logs", "main.log");
    writeFileSync(log, "x\n");
    const t = new Date(Date.now() - age);
    utimesSync(log, t, t);
  };
  mkdirSync(join(home, ".config", "pulse"), { recursive: true });
  writeFileSync(join(home, ".config", "pulse", "client.conf"), "autospawn = no\n");
  for (const [label, threeP, want] of [["on in the -3p profile only", true, true], ["on in the other profile only", false, false]]) {
    profile("", !threeP, 3600000);
    profile("-3p", threeP, 0);
    const out = full(join(root, "clean")).stdout || "";
    check(`full report, 3P, Quick write ${label}: a microphone problem`, /^- Quick write: no PulseAudio sound service/m.test(out), want);
  }
  rmSync(join(home, ".config"), { recursive: true, force: true });
  mkdirSync(join(db, "app-misc", "claude-desktop-extra-20.3155.2"), { recursive: true });
  r = full(join(root, "clean"));
  probs = (r.stdout || "").split("--- Problems found ---")[1] || "";
  check("full report, clean ldd: no library problem", `${r.status} ${/shared librar/.test(probs)}`, "0 false");
  check("full report: Portage package", /^package = (.*)$/m.exec(r.stdout || "")?.[1], "app-misc/claude-desktop-extra-20.3155.2 (Portage)");
});

// ---------------------------------------------------------------- D19
console.log("D19: Portage's package database, and the inhibit tool of elogind");
safe("D19", () => {
  const db = join(scratch, "d19", "pkg");
  const pkg = () => runFns(["_diag_portage_pkg"], `_diag_portage_pkg '${db}' || echo none`, { PATH: coreBin }).out;
  check("no database", pkg(), "none");
  mkdirSync(join(db, "app-misc", "claude-desktop-extra-themes-1.0"), { recursive: true });
  mkdirSync(join(db, "app-misc", "-MERGING-claude-desktop-extra-20.3155.2"), { recursive: true });
  check("other names do not match", pkg(), "none");
  mkdirSync(join(db, "app-misc", "claude-desktop-extra-20.3155.1_p5"), { recursive: true });
  check("a re-release version", pkg(), "app-misc/claude-desktop-extra-20.3155.1_p5 (Portage)");

  // The block of --diagnose itself, cut from the launcher.
  const block = /^ {8}local _hc_inhibit=[\s\S]*?elogind-inhibit\)'\n/m.exec(launcherSrc)?.[0];
  check("inhibit block found", !!block, true);
  const both = join(scratch, "d19", "both"), elogind = join(scratch, "d19", "elogind");
  for (const p of [join(both, "systemd-inhibit"), join(both, "elogind-inhibit"), join(elogind, "elogind-inhibit")]) writeExe(p, "#!/bin/sh\n");
  const inh = (dir) => runFns(["_diag_cap"], `f() {\n${block}}\n_diag_problems=(); f; printf 'P=%s\\n' "\${_diag_problems[@]:-}"`,
    { PATH: `${dir}:${coreBin}` }).out;
  check("only elogind-inhibit: found and named", /^\[ok\] +elogind-inhibit = .*\/elogind\/elogind-inhibit - .*\nP=$/.test(inh(elogind)), true);
  check("both: systemd-inhibit, as the app", inh(both).startsWith(`[ok]   systemd-inhibit = ${both}/systemd-inhibit`), true);
  check("neither: one problem that names both", inh(join(scratch, "d19", "none")).endsWith(
    'P=systemd-inhibit missing: "Keep computer awake" does nothing on this session (needs systemd-inhibit or elogind-inhibit)'), true);
});

// ---------------------------------------------------------------- D20
// Quick write's microphone (issue #416): the PulseAudio client library the audio
// module opens at run time, and the sound service's socket.
console.log("D20: the Quick write microphone line");
safe("D20", () => {
  mkdirSync(join(scratch, "d20"), { recursive: true });
  const root = realpathSync(join(scratch, "d20"));
  const SO = "libpulse-simple.so.0";
  const store = join(root, "store"), none = join(root, "none");
  const put = (path, body = "lib") => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, body); return path; };
  const grepBin = join(root, "grepbin");
  const grep = (spawnSync("sh", ["-c", "command -v grep"], { encoding: "utf8" }).stdout || "").trim();
  writeExe(join(grepBin, "grep"), `#!/bin/sh\nexec ${grep} "$@"\n`);
  const appTree = (dir, module) => {
    writeExe(join(dir, "claude"), "#!/bin/sh\n");
    if (module !== null) put(join(dir, NODE_REL), module);
    return join(dir, "claude");
  };
  const fhs = appTree(join(root, "fhs"), "module");
  const FNS = ["_canonical_electron_bin", "_diag_which_in", "_diag_elf_foreign", "_diag_qw_mic_in", "_diag_qw_mic_library", "_diag_setting", "_diag_qw_dictating", "_diag_qw_pulse_files", "_diag_qw_pulse_conf", "_diag_qw_pulse_autospawn", "_diag_qw_mic"];
  const sys = join(root, "sys-pulse", "native");
  const etc = join(root, "etc-pulse");
  const udOn = dirname(put(join(root, "ud-on", "claude_desktop_config.json"), '{"preferences":{"sableOtterEnabled":true}}'));
  const udOff = join(root, "ud-none");
  const quote = (v) => `'${String(v).replace(/'/g, "'\\''")}'`;
  const snippet = ({ bin = fhs, ud = udOn, tools = answers, libs = none, env = {}, path = `${grepBin}:${coreBin}`,
    etcDir = etc, system = sys }) => `(
export ${Object.entries({ PATH: path, HOME: join(root, "home"), ...env }).map(([k, v]) => `${k}=${quote(v)}`).join(" ")}
_diag_qw_store='${store}'; _diag_qw_tool_dirs='${tools}'; _diag_qw_lib_dirs='${libs}'; _diag_qw_pulse_etc='${etcDir}'; _diag_qw_system_sockets='${none}/native:${system}'
APP_ID=claude; ELECTRON_BIN='${bin}'; _diag_problems=(); _diag_qw_mic '${ud}'; printf 'P=%s\\n' "\${_diag_problems[@]:-}"
)`;
  // One bash for many of "list": a subshell costs no new process of the harness.
  // A script is one argument of bash, which Linux caps at 128 KiB: cut into pieces.
  const mics = (list) => {
    const pieces = [];
    for (const o of list) {
      const one = `echo '@@'\n${snippet(o)}\n`;
      if (!pieces.length || pieces.at(-1).length + one.length > 90000) pieces.push("");
      pieces[pieces.length - 1] += one;
    }
    const blocks = [];
    let status = 0;
    for (const piece of pieces) {
      const r = runFns(FNS, piece, { PATH: coreBin });
      if (r.status !== 0) { status = r.status; console.log(r.err || "D20: the batch did not run"); }
      blocks.push(...r.out.split(/^@@\n?/m).slice(1));
    }
    return list.map((_, i) => {
      const lines = (blocks[i] ?? "").trim().split("\n");
      const m = /^Quick write microphone = (.*?); (sound service.*)$/.exec(lines[0]) || [];
      return { line: lines[0], lib: m[1], sound: m[2], problems: lines.slice(1).map((l) => l.slice(2)).filter(Boolean), status };
    });
  };
  const mic = (o = {}) => mics([o])[0];
  const found = (p) => `${SO} found at ${p}`;
  const NOT_HOST = `${SO} NOT FOUND (neither known to ldconfig nor in the library folders)`;
  const NOT_STORE = `${SO} NOT FOUND (not in the audio module's store folders)`;

  // FHS, the three lookups.
  const arch = process.arch === "arm64" ? "libc6,AArch64" : "libc6,x86-64";
  const ldc = (name, lines, rc = 0) => {
    const dir = join(root, name);
    writeExe(join(dir, "ldconfig"), `#!/bin/sh\n[ "$1" = -p ] || exit 2\ncat <<'EOF'\n3 libs found in cache\n${lines.join("\n")}\nEOF\nexit ${rc}\n`);
    return dir;
  };
  const entry = (so, flags, path) => `\t${so} (${flags}) => ${path}`;
  // An ldconfig that answers and does not know the library.
  const answers = ldc("ldc-answers", [entry("libc.so.6", arch, none)]);
  const cached = put(join(root, "cached", SO)), wide32 = put(join(root, "lib32", SO));
  const has = ldc("ldc-has", [entry(SO, "libc6", wide32), entry(SO, arch, cached)]);
  check("ldconfig in a system folder: found there, this CPU's copy", mic({ tools: has }).lib, found(cached));
  check("ldconfig only on PATH is used", mic({ tools: none, path: `${has}:${coreBin}` }).lib, found(cached));
  check("ldconfig's 32 bit copy alone does not count", mic({ tools: ldc("ldc-32", [entry(SO, "libc6", wide32)]) }).lib, NOT_HOST);
  check("a cache entry without a file is not 'found'", mic({ tools: ldc("ldc-stale", [entry(SO, arch, join(none, SO))]) }).lib, NOT_HOST);
  const other = ldc("ldc-other", [entry("libpulse.so.0", arch, cached), entry("libpulse-simple.so.0.1", arch, cached)]);
  check("another library's name does not count", mic({ tools: other }).lib, NOT_HOST);
  const scan = put(join(root, "scan", SO));
  check("not in the cache, in a library folder: found", mic({ tools: other, libs: dirname(scan) }).lib, found(scan));
  check("no ldconfig: the second library folder is scanned", mic({ tools: none, libs: `${none}:${dirname(scan)}` }).lib, found(scan));
  const empty = join(root, "empty"); mkdirSync(empty, { recursive: true });
  const NOLDC = `${SO} not checked (ldconfig not found, and not in the library folders)`;
  check("no ldconfig, folders without it: not checked, not missing", mic({ tools: none, libs: empty }).lib, NOLDC);
  const elf = (name, machine) => {
    const b = Buffer.alloc(32); b.write("\x7fELF", 0, "latin1"); b.writeUInt16LE(machine, 18);
    return dirname(put(join(root, name, SO), b));
  };
  const native = process.arch === "arm64" ? 183 : 62;
  check("a library folder's copy for another CPU does not count", mic({ libs: elf("foreign", 3) }).lib, NOT_HOST);
  check("this CPU's ELF copy counts", mic({ libs: elf("native", native) }).lib, found(join(root, "native", SO)));
  check("no ldconfig and no folder: not checked", mic({ tools: none }).lib, NOLDC);
  check("lookup impossible: no library problem", mic({ tools: none, libs: empty }).problems.length, 0);
  // Only an ldconfig that answered can say "missing".
  const failing = ldc("ldc-fail", [entry(SO, arch, cached)], 1);
  const silent = join(root, "ldc-silent"); writeExe(join(silent, "ldconfig"), "#!/bin/sh\nexit 0\n");
  // Sleeps longer than the launcher waits (5 s) and then ends by itself.
  const hang = join(root, "ldc-hang"); writeExe(join(hang, "ldconfig"), "#!/bin/sh\nexec sleep 8\n");
  for (const [label, tools, why] of [
    ["fails", failing, "ldconfig failed, exit 1"],
    ["prints nothing", silent, "ldconfig printed nothing"],
    ["hangs", hang, "ldconfig did not answer within 5 s"],
  ]) {
    const x = mic({ tools, libs: empty });
    check(`an ldconfig that ${label}: not checked, no problem`, [x.lib, x.problems.length].join("|"), `${SO} not checked (${why}, and not in the library folders)|0`);
  }
  check("a folder hit stands when ldconfig fails", mic({ tools: failing, libs: dirname(scan) }).lib, found(scan));
  const dangling = join(root, "dangling"); mkdirSync(dangling, { recursive: true }); symlinkSync(join(none, SO), join(dangling, SO));
  check("a dangling link is not the library", mic({ libs: dangling }).lib, NOT_HOST);
  check("a longer name ending the same does not count", mic({ tools: ldc("ldc-x", [entry(`x${SO}`, arch, cached)]) }).lib, NOT_HOST);
  const uname = join(root, "uname-arm"); writeExe(join(uname, "uname"), "#!/bin/sh\necho aarch64\n");
  const armLib = put(join(root, "arm", SO));
  check("aarch64: the AArch64 cache entry is the one", mic({ tools: ldc("ldc-arm", [entry(SO, "libc6,x86-64", cached), entry(SO, "libc6,AArch64", armLib)]), path: `${uname}:${coreBin}` }).lib, found(armLib));
  check("LD_LIBRARY_PATH is split on ';' too", mic({ env: { LD_LIBRARY_PATH: `${none};${dirname(scan)}` } }).lib, found(scan));
  check("HOME=/ shortens nothing", mic({ libs: dirname(scan), env: { HOME: "/" } }).lib, found(scan));
  check("LD_LIBRARY_PATH alone finds it", mic({ env: { LD_LIBRARY_PATH: `${none}:${dirname(scan)}` } }).lib, found(scan));
  check("LD_LIBRARY_PATH comes before ldconfig", mic({ tools: has, env: { LD_LIBRARY_PATH: dirname(scan) } }).lib, found(scan));
  check("a relative LD_LIBRARY_PATH entry is not searched", runFns(FNS, `cd '${root}'; _diag_qw_mic_in scan || echo none`, { PATH: coreBin }).out, "none");
  check("no Electron binary: not checked", mic({ bin: "", libs: empty }).lib, `${SO} not checked (no Electron binary)`);

  // Nix: the module's RUNPATH, of one or more store folders.
  const pw = join(store, "aaa-pipewire", "lib"), pa = join(store, "bbb-pulse", "lib");
  mkdirSync(pw, { recursive: true }); const inStore = put(join(pa, SO));
  const blob = (...strings) => ["\x7fELF junk", ...strings, `x${SO}\0`].join("\0");
  const nix = (name, module) => appTree(join(store, name), module);
  const two = nix("two", blob(`${pw}:${pa}`));
  check("Nix, two-entry RUNPATH: found in the second folder", mic({ bin: two }).lib, found(inStore));
  check("Nix, one-entry RUNPATH: found", mic({ bin: nix("one", blob(pa)) }).lib, found(inStore));
  check("Nix, a store string before the RUNPATH does not hide it",
    mic({ bin: nix("stray", blob(`${store}/ccc-rustc/lib/rustlib/a.rs`, `${pw}:${pa}`)) }).lib, found(inStore));
  const pwOnly = nix("pwonly", blob(pw));
  check("Nix, pipewire only (the #416 package): missing", mic({ bin: pwOnly }).lib, NOT_STORE);
  check("Nix: the host's library folders and ldconfig do not count", mic({ bin: pwOnly, libs: dirname(scan), tools: has }).lib, NOT_STORE);
  check("Nix: LD_LIBRARY_PATH counts", mic({ bin: pwOnly, env: { LD_LIBRARY_PATH: dirname(scan) } }).lib, found(scan));
  const linked = appTree(join(root, "linked"), null);
  symlinkSync(join(store, "two", "resources"), join(root, "linked", "resources"));
  check("Nix: known by the module's place as well", mic({ bin: linked, libs: dirname(scan) }).lib, found(inStore));
  const noModule = nix("nomodule", null);
  check("Nix, no audio module: not checked", mic({ bin: noModule }).lib, `${SO} not checked (no readable audio module at ${join(store, "nomodule", NODE_REL)})`);
  check("Nix, no store folder in the module: not checked", mic({ bin: nix("bare", blob()) }).lib, `${SO} not checked (no store folder found in the audio module)`);
  check("Nix, no grep: not checked", mic({ bin: two, path: coreBin }).lib, `${SO} not checked (no grep)`);
  // A named profile's copy of the binary: the package it came from is asked.
  const copy = join(root, "home", ".local", "lib", "claude-desktop", "claude-work");
  writeExe(copy, "#!/bin/sh\n");
  check("a profile's copy: its source tree is asked", mic({ bin: copy, env: { CLAUDE_ELECTRON: two } }).lib, found(inStore));

  // The sound service.
  const run1 = join(root, "rt"), sock = join(run1, "pulse", "native");
  mkdirSync(dirname(sock), { recursive: true });
  spawnSync(process.execPath, ["-e", `require("net").createServer().listen(${JSON.stringify(sock)}, () => process.kill(process.pid, "SIGKILL"))`], { timeout: 20000 });
  check("the test's socket is one", existsSync(sock) && lstatSync(sock).isSocket(), true);
  const good = { libs: dirname(scan) };
  let m = mic({ ...good, env: { XDG_RUNTIME_DIR: run1 } });
  check("socket there: named, no problem", [m.sound, m.problems.length].join("|"), `sound service socket ${sock}|0`);
  const plain = join(root, "rtfile"); put(join(plain, "pulse", "native"));
  check("a plain file is no socket", mic({ ...good, env: { XDG_RUNTIME_DIR: plain } }).sound, `sound service NOT FOUND (no socket at ${plain}/pulse/native)`);
  m = mic({ ...good, env: { XDG_RUNTIME_DIR: none } });
  const SOUND_PROBLEM = `Quick write: no PulseAudio sound service (no socket at ${none}/pulse/native), so the microphone is unavailable - start pipewire-pulse or PulseAudio (NixOS: services.pipewire.pulse.enable)`;
  check("no socket: said and, in use, a problem", [m.sound, ...m.problems].join("|"), `sound service NOT FOUND (no socket at ${none}/pulse/native)|${SOUND_PROBLEM}`);
  for (const dir of [none, run1]) {
    m = mic({ ...good, env: { XDG_RUNTIME_DIR: dir, PULSE_SERVER: "tcp:x" } });
    check(`PULSE_SERVER set (${dir === run1 ? "socket" : "no socket"}): not checked, no problem`, [m.sound, m.problems.length].join("|"), "sound service not checked (PULSE_SERVER is set)|0");
  }
  m = mic(good);
  check("no XDG_RUNTIME_DIR: not checked, no problem", [m.sound, m.problems.length, m.status].join("|"), "sound service not checked (XDG_RUNTIME_DIR is unset)|0|0");

  const prt = join(root, "prt"); mkdirSync(prt, { recursive: true });
  spawnSync(process.execPath, ["-e", `require("net").createServer().listen(${JSON.stringify(join(prt, "native"))}, () => process.kill(process.pid, "SIGKILL"))`], { timeout: 20000 });
  for (const [label, env] of [["XDG_RUNTIME_DIR without one", { XDG_RUNTIME_DIR: none }], ["no XDG_RUNTIME_DIR", {}]])
    check(`PULSE_RUNTIME_PATH holds the socket, ${label}`, mic({ ...good, env: { ...env, PULSE_RUNTIME_PATH: prt } }).sound, `sound service socket ${prt}/native`);
  check("PULSE_RUNTIME_PATH without a socket: that is the place looked at", mic({ ...good, env: { XDG_RUNTIME_DIR: run1, PULSE_RUNTIME_PATH: none } }).sound, `sound service NOT FOUND (no socket at ${none}/native)`);
  // client.conf and autospawn cases are queued, each with its own folders, and
  // run by one bash. Paths are relative to the case folder, {D} in a value is it.
  const SET = "default-server = tcp:elsewhere\n", QUIET = "; x\n";
  const um = "home/.config/pulse/client.conf", umd = "home/.config/pulse/client.conf.d/a.conf";
  const hp = "home/.pulse/client.conf", hpd = "home/.pulse/client.conf.d/a.conf";
  const sm = "etc/client.conf", sd = "etc/client.conf.d/b.conf";
  const queued = [];
  const queue = (files, o, verify, locked = []) => {
    const dir = join(root, "cases", String(queued.length));
    mkdirSync(join(dir, "home"), { recursive: true });
    for (const [rel, text] of files) put(join(dir, rel), text);
    for (const rel of locked) chmodSync(join(dir, rel), 0o000);
    const env = Object.fromEntries(Object.entries({ HOME: "{D}/home", ...o.env }).map(([k, v]) => [k, v.replace("{D}", dir)]));
    queued.push({ o: { ...good, ...o, env, etcDir: join(dir, "etc") }, dir, verify });
  };
  const shown = (dir, rel) => rel.startsWith("home/") ? `~/${rel.slice(5)}` : `${dir}/${rel}`;
  const NOSOCK = `sound service NOT FOUND (no socket at ${none}/pulse/native)`;
  // want: the file named as setting default-server, or null when none read sets it.
  const conf = (label, files, want, env = {}, locked = []) => queue(files, { env: { XDG_RUNTIME_DIR: none, ...env } }, (x, dir) =>
    check(`client.conf, ${label}`, [x.sound, x.problems.length].join("|"),
      want === null ? `${NOSOCK}|1` : `sound service not checked (default-server is set in ${shown(dir, want)})|0`), locked);
  conf("the user's file", [[um, `; x\n${SET}`]], um);
  conf("the system's file, last line without a newline", [[sm, "  default-server=unix:/x"]], sm);
  conf("the user's client.conf.d", [[um, QUIET], [umd, SET]], umd);
  conf("the system's client.conf.d", [[sm, QUIET], [sd, SET]], sd);
  conf("commented out or empty", [[um, `; ${SET}# ${SET}default-server =\ndefault-server = ; x\n`]], null);
  conf("the user's file replaces the system's", [[um, "autospawn = no\n"], [sm, SET]], null);
  conf("only *.conf in client.conf.d", [[sm, QUIET], ["etc/client.conf.d/a.bak", SET]], null);
  // One rule of libpulse's lookup each.
  const CC = { PULSE_CLIENTCONFIG: "{D}/x.conf" }, CP = { PULSE_CONFIG_PATH: "{D}/cp" };
  conf("PULSE_CLIENTCONFIG names the file, with its .d", [["x.conf", QUIET], ["x.conf.d/a.conf", SET]], "x.conf.d/a.conf", { ...CC, ...CP });
  conf("PULSE_CLIENTCONFIG: no other file", [["x.conf", QUIET], [um, SET], [sm, SET]], null, CC);
  conf("PULSE_CLIENTCONFIG names a missing file: none is read", [[um, SET], [sm, SET]], null, CC);
  conf("PULSE_CLIENTCONFIG set and empty: none is read", [[um, SET], [sm, SET]], null, { PULSE_CLIENTCONFIG: "" });
  conf("PULSE_CONFIG_PATH names the folder", [["cp/client.conf", SET]], "cp/client.conf", CP);
  conf("PULSE_CONFIG_PATH: not the user's files", [["cp/client.conf", QUIET], [hp, SET], [um, SET]], null, CP);
  conf("PULSE_CONFIG_PATH without client.conf: the system's, not the user's", [["cp/client.conf.d/a.conf", SET], [um, SET], [sm, SET]], sm, CP);
  conf("~/.pulse is read", [[hp, SET], [um, QUIET]], hp);
  conf("~/.pulse comes before ~/.config/pulse", [[hp, QUIET], [um, SET]], null);
  conf("XDG_CONFIG_HOME is not asked", [["xdg/pulse/client.conf", SET]], null, { XDG_CONFIG_HOME: "{D}/xdg" });
  conf("XDG_CONFIG_HOME does not hide ~/.config", [["xdg/pulse/client.conf", QUIET], [um, SET]], um, { XDG_CONFIG_HOME: "{D}/xdg" });
  conf("a user's .d without its file is not read", [[umd, SET], [hpd, SET]], null);
  conf("no user file: the system's, whatever the user's .d says", [[umd, QUIET], [sm, SET]], sm);
  conf("the system's .d is not read beside a user file", [[um, QUIET], [sm, QUIET], [sd, SET]], null);
  conf("the other user folder's .d is not read", [[hp, QUIET], [umd, SET]], null);
  conf("no system file: its .d is not read", [[sd, SET]], null);
  if (process.getuid() !== 0) {
    conf("an unreadable ~/.pulse file: ~/.config is taken", [[hp, QUIET], [um, SET]], um, {}, [hp]);
    conf("an unreadable user file: not the system's", [[um, QUIET], [sm, SET]], null, {}, [um]);
  } else console.log("  SKIP unreadable client.conf cases (running as root)");
  queue([[um, SET]], { env: { XDG_RUNTIME_DIR: run1 } }, (x) =>
    check("client.conf's default-server counts before a socket here", x.sound, `sound service not checked (default-server is set in ~/.config/pulse/client.conf)`));

  // The system-wide daemon's socket, and a daemon libpulse can start itself.
  const unix = (path) => { mkdirSync(dirname(path), { recursive: true }); spawnSync(process.execPath, ["-e", `require("net").createServer().listen(${JSON.stringify(path)}, () => process.kill(process.pid, "SIGKILL"))`], { timeout: 20000 }); };
  const sysSock = join(root, "sys-sock", "native"), sysPlain = put(join(root, "sys-plain", "native"));
  unix(sysSock);
  const daemon = join(root, "daemon"); writeExe(join(daemon, "pulseaudio"), "#!/bin/sh\n");
  const spawnDir = join(root, "spawnrt");
  const ONDEMAND = "sound service not checked (no socket, PulseAudio is set to start on demand)";
  const UNSET = "sound service not checked (no socket; a pulseaudio program is installed, and the PulseAudio library's build decides whether it starts on demand)";
  const MISSING = `sound service NOT FOUND (no socket at ${spawnDir}/pulse/native)`;
  const both = (label, { files = [], sound, entry, env = { XDG_RUNTIME_DIR: spawnDir }, path = `${daemon}:${grepBin}:${coreBin}`, system }) => {
    for (const [on, ud] of [["on", udOn], ["off", udOff]]) {
      queue(files, { ud, env, path, ...(system ? { system } : {}) }, (x) => {
        const why = entry && on === "off" ? " (no problem listed: Quick write is not turned on in this profile)" : "";
        check(`sound, ${label}, Quick write ${on}`, [x.sound, x.problems.length].join("|"), `${sound}${why}|${entry && on === "on" ? 1 : 0}`);
      });
    }
  };
  both("neither socket, daemon program, autospawn unset", { sound: UNSET, entry: false });
  for (const v of ["yes", "y", "Yes please", "true", "t", "on", "ON", "1"]) both(`autospawn = ${v}`, { files: [[sm, `autospawn = ${v}\n`]], sound: ONDEMAND, entry: false });
  for (const v of ["no", "No", "n", "nope", "false", "f", "off", "OFF", "0", "No # x", "no ; x", "no\r", "off\r", "0 \t"]) both(`autospawn = ${JSON.stringify(v)}`, { files: [[sm, `autospawn = ${v}\n`]], sound: MISSING, entry: true });
  // Unreadable for libpulse: not off.
  for (const v of ["maybe", "fooz", "0x", "offf", ""]) both(`autospawn = ${JSON.stringify(v)} (unparsable)`, { files: [[sm, `autospawn = ${v}\n`]], sound: UNSET, entry: false });
  both("an unparsable value ends its file", { files: [[sm, "autospawn = maybe\nautospawn = no\n"]], sound: UNSET, entry: false });
  both("an unparsable value keeps the one before", { files: [[sm, "autospawn = yes\nautospawn = maybe\n"]], sound: ONDEMAND, entry: false });
  both("client.conf.d is read after an unparsable value", { files: [[sm, "autospawn = maybe\n"], [sd, "autospawn = no\n"]], sound: MISSING, entry: true });
  both("autospawn = no commented out", { files: [[sm, "; autospawn = no\n# autospawn = no\n"]], sound: UNSET, entry: false });
  both("autospawn = no in client.conf.d, without a newline", { files: [[sm, "autospawn = yes\n"], [sd, "autospawn=no"]], sound: MISSING, entry: true });
  both("client.conf.d switches it on again", { files: [[sm, "autospawn = no\n"], [sd, "autospawn = yes\n"]], sound: ONDEMAND, entry: false });
  both("client.conf.d files apply in name order", { files: [[sm, QUIET], ["etc/client.conf.d/a.conf", "autospawn = no\n"], [sd, "autospawn = yes\n"]], sound: ONDEMAND, entry: false });
  both("the user's file replaces the system's (off)", { files: [[sm, "autospawn = yes\n"], [um, "autospawn = no\n"]], sound: MISSING, entry: true });
  both("the user's file replaces the system's (silent)", { files: [[sm, "autospawn = no\n"], [um, "x = 1\n"]], sound: UNSET, entry: false });
  both("'off' in a file libpulse does not read decides nothing", { files: [[um, QUIET], [sm, QUIET], [sd, "autospawn = no\n"]], sound: UNSET, entry: false });
  both("PULSE_CLIENTCONFIG switches it off", { files: [["off.conf", "autospawn = no\n"]], sound: MISSING, entry: true, env: { XDG_RUNTIME_DIR: spawnDir, PULSE_CLIENTCONFIG: "{D}/off.conf" } });
  both("no daemon program", { sound: MISSING, entry: true, path: `${grepBin}:${coreBin}` });
  // default-server: libpulse goes there only, so neither a socket here nor autospawn says anything.
  const SERVER = `sound service not checked (default-server is set in ~/.config/pulse/client.conf)`;
  both("default-server and autospawn on", { files: [[um, "default-server = tcp:x\nautospawn = yes\n"]], sound: SERVER, entry: false });
  both("default-server, a live user socket", { files: [[um, "default-server = tcp:x\n"]], sound: SERVER, entry: false, env: { XDG_RUNTIME_DIR: run1 } });
  both("default-server, a live system socket", { files: [[um, "default-server = tcp:x\n"]], sound: SERVER, entry: false, system: sysSock });
  both("system socket only", { files: [[sm, "autospawn = no\n"]], sound: `sound service socket ${sysSock}`, entry: false, path: `${grepBin}:${coreBin}`, system: sysSock });
  both("system socket, no XDG_RUNTIME_DIR", { sound: `sound service socket ${sysSock}`, entry: false, env: {}, system: sysSock });
  both("user socket before the system one", { sound: `sound service socket ${sock}`, entry: false, env: { XDG_RUNTIME_DIR: run1 }, system: sysSock });
  both("a plain file at the system path", { files: [[sm, "autospawn = no\n"]], sound: MISSING, entry: true, system: sysPlain });
  mics(queued.map((c) => c.o)).forEach((x, i) => queued[i].verify(x, queued[i].dir));
  writeExe(join(root, "systools", "pulseaudio"), "#!/bin/sh\n");
  put(join(root, "systools", "ldconfig"), "");
  check("the daemon program is looked for in the system folders too", mic({ ...good, tools: join(root, "systools"), path: coreBin, env: { XDG_RUNTIME_DIR: spawnDir } }).sound, UNSET);
  const home = join(root, "home");
  const homeRt = mic({ ...good, env: { XDG_RUNTIME_DIR: join(home, "rt") } });
  check("a runtime folder under HOME: shortened in the line and in the problem", [homeRt.sound, ...homeRt.problems].join("|"),
    "sound service NOT FOUND (no socket at ~/rt/pulse/native)|Quick write: no PulseAudio sound service (no socket at ~/rt/pulse/native), so the microphone is unavailable - start pipewire-pulse or PulseAudio (NixOS: services.pipewire.pulse.enable)");

  // Problem entries.
  const HOST_FIX = "Quick write: libpulse-simple.so.0 was not found, so the microphone is unavailable - install the PulseAudio client library (package libpulse on Arch, libpulse0 on Debian/Ubuntu, pulseaudio-libs on Fedora/RHEL)";
  check("missing, in use: the packages are named", mic({ libs: empty }).problems.join("|"), HOST_FIX);
  check("missing on Nix, in use: update the package", mic({ bin: pwOnly }).problems.join("|"),
    "Quick write: libpulse-simple.so.0 was not found, so the microphone is unavailable - the package's audio module should carry it: update to the current package, and if this line stays, report it with this output");
  m = mic({ libs: empty, ud: udOff, env: { XDG_RUNTIME_DIR: none } });
  const WHY = " (no problem listed: Quick write is not turned on in this profile)";
  check("both missing, Quick write off: the line says why, no problem", [m.lib, m.sound.endsWith(`)${WHY}`), m.problems.length, m.status].join("|"), `${NOT_HOST}|true|0|0`);
  m = mic({ libs: empty, ud: udOff });
  check("library missing, Quick write off: the line says why", m.sound, `sound service not checked (XDG_RUNTIME_DIR is unset)${WHY}`);
  check("nothing missing, Quick write off: no remark", mic({ ...good, ud: udOff, env: { XDG_RUNTIME_DIR: run1 } }).line.includes("no problem listed"), false);
  const inHome = put(join(root, "home", "l", SO));
  check("the home folder is shortened", mic({ libs: dirname(inHome) }).lib, found(`~/l/${SO}`));
});

// ---------------------------------------------------------------- D21
// "Dictate anywhere" is read twice: by the launcher and by the settings page.
console.log("D21: Quick write on or off, the launcher and the settings page agree");
safe("D21", () => {
  const root = join(scratch, "d21");
  const settings = readFileSync(join(repo, "js", "extra_settings_main.js"), "utf8");
  const jsFn = (name) => new RegExp(`^  function ${name}\\([^)]*\\) \\{\\n[\\s\\S]*?\\n  \\}\\n`, "m").exec(settings)[0];
  const app = new Function("_fs", "_path", "__cdbEx_paths",
    `${["__cdbEx_strip", "__cdbEx_readFileKey", "__cdbEx_qwDictating"].map(jsFn).join("\n")}\nreturn __cdbEx_qwDictating();`);
  const inApp = (ud) => app({ readFileSync }, { join }, () => ({ userData: ud }));
  const py = (spawnSync("sh", ["-c", "command -v python3"], { encoding: "utf8" }).stdout || "").trim();
  const pyBin = join(root, "py");
  if (py) writeExe(join(pyBin, "python3"), `#!/bin/sh\nexec ${py} "$@"\n`);
  const launcher = (ud, path, env = {}) => {
    const r = runFns(["_diag_setting", "_diag_qw_dictating"], `_diag_qw_dictating '${ud}' && echo on || echo off`, { PATH: path, ...env });
    if (r.status !== 0) console.log(r.err);
    return r.out;
  };
  const pref = (v) => JSON.stringify({ preferences: { sableOtterEnabled: v } });
  // [label, file text or null, the app's answer, the answer without python3]
  const rows = [
    ["pretty-printed true", JSON.stringify({ preferences: { other: 1, sableOtterEnabled: true } }, null, 2), "on", "on"],
    ["compact true", '{"preferences":{"sableOtterEnabled":true}}', "on", "on"],
    ["false", pref(false), "off", "off"],
    ["the string \"true\"", pref("true"), "off", "off"],
    ["key missing", '{"preferences":{}}', "off", "off"],
    ["no preferences", "{}", "off", "off"],
    ["preferences not an object", '{"preferences":1}', "off", "off"],
    ["the key inside a string value", JSON.stringify({ preferences: { note: '"sableOtterEnabled":true' } }), "off", "off"],
    ["comment and trailing comma", '{ // x\n "preferences": {"sableOtterEnabled": true,},}', "on", "on"],
    ["empty file", "", "off", "off"],
    ["no file", null, "off", "off"],
    // The text search's known extras: an entry too many, never one too few.
    ["malformed JSON", '{"preferences":{"sableOtterEnabled":true', "off", "on"],
    ["the key outside preferences", '{"other":{"sableOtterEnabled":true}}', "off", "on"],
    ["a commented-out true", '{"preferences":{\n// "sableOtterEnabled": true\n}}', "off", "on"],
  ];
  rows.forEach(([label, text, want, bare], i) => {
    const ud = join(root, `u${i}`);
    mkdirSync(ud, { recursive: true });
    if (text !== null) writeFileSync(join(ud, "claude_desktop_config.json"), text);
    check(`${label}: the settings page`, inApp(ud) ? "on" : "off", want);
    if (py) check(`${label}: the launcher with python3`, launcher(ud, `${pyBin}:${coreBin}`), want);
    check(`${label}: the launcher without python3`, launcher(ud, coreBin), bare);
  });
  if (!py) console.log("  SKIP the launcher with python3: no python3");
  const on = join(root, "u0"), off = join(root, "u2");
  check("no userData dir: off", launcher("", coreBin), "off");
  check("a userData dir that does not exist: off", launcher(join(root, "none"), coreBin), "off");
  // The packaged app deletes the variable before it picks userData.
  check("CLAUDE_USER_DATA_DIR is ignored", [launcher(off, coreBin, { CLAUDE_USER_DATA_DIR: on }), launcher(on, coreBin, { CLAUDE_USER_DATA_DIR: off })].join(), "off,on");
});

// ---------------------------------------------------------------- D22
// nixpkgs' non-interactive bash, which runs the Nix package's launcher, has no
// compgen builtin: the *_BRIDGE_BIN overrides must be found without it.
console.log("D22: bridge overrides are listed without compgen");
safe("D22", () => {
  const root = join(scratch, "d22");
  const exe = join(root, "bridge"), nl = join(root, "new\nline"), eq = join(root, "a=b");
  for (const p of [exe, nl, eq]) writeExe(p, "#!/bin/sh\n");
  const sortBin = (spawnSync("sh", ["-c", "command -v sort"], { encoding: "utf8" }).stdout || "").trim();
  writeExe(join(root, "path", "sort"), `#!/bin/sh\nexec ${sortBin} "$@"\n`);
  const env = {
    PATH: `${join(root, "path")}:${coreBin}`,
    GNOME_PORTAL_BRIDGE_BIN: exe, NEW_LINE_BRIDGE_BIN: nl, EQ_BRIDGE_BIN: eq,
    lower_BRIDGE_BIN: exe, _UNDER_BRIDGE_BIN: exe,
    NEAR_BRIDGE_BINX: exe, NEAR_BRIDGE_BI: exe, GONE_BRIDGE_BIN: join(root, "none"), EMPTY_BRIDGE_BIN: "",
  };
  // Unexported shell variables and an array count as well, as with compgen -v.
  const vars = `LOCAL_ONLY_BRIDGE_BIN='${exe}'; ARRAY_BRIDGE_BIN=('${exe}'); DECLARED_BRIDGE_BIN=`;
  const names = ["-under-bridge", "array-bridge", "eq-bridge", "gnome-portal-bridge", "local-only-bridge", "new-line-bridge"]; // no lower-bridge: its variable is asked for in capitals
  const listed = (pre) => runFns(["_cu_bridge_env", "_cu_bridge_path", "_cu_bridges"],
    `${pre}\n${vars}\nELECTRON_BIN=; _cu_bridges | while IFS=$'\\t' read -r n _; do [[ -z "$n" ]] || printf '%s\\n' "$n"; done | ${sortBin}`, env);
  const sorted = (out) => out.split("\n").filter((l) => /-bridge$/.test(l)).sort().join();
  const without = listed("enable -n compgen");
  check("without the builtin: every override is listed", sorted(without.out), names.join());
  check("without the builtin: nothing on stderr", without.err, "");
  // Parity on a bash that has it: the function as it was, with its compgen loop.
  const now = fn("_cu_bridges");
  const before = now.replace(/    for var in "\$\{!A@\}"[\s\S]*?; do\n/, "    while IFS= read -r var; do\n").replace("\n    done\n    for name", "\n    done < <(compgen -v)\n    for name");
  check("the old loop is rebuilt", [before.includes("while IFS= read -r var; do"), before.includes("done < <(compgen -v)")].join(), "true,true");
  const old = runFns(["_cu_bridge_env", "_cu_bridge_path"],
    `${before}\n${vars}\nELECTRON_BIN=; _cu_bridges | while IFS=$'\\t' read -r n _; do [[ -z "$n" ]] || printf '%s\\n' "$n"; done | ${sortBin}`, env);
  check("the same names as with compgen -v", sorted(listed("").out), sorted(old.out));
  check("...and those are", sorted(old.out), names.join());
  // A lower-case variable names a bridge too; it shows where resources/ holds an
  // executable of that name that the file scan passes over (a folder).
  mkdirSync(join(root, "app", "resources", "lower-bridge"), { recursive: true });
  const inApp = (body) => runFns(["_cu_bridge_env", "_cu_bridge_path"],
    `${body}\nELECTRON_BIN='${join(root, "app", "claude")}'; _cu_bridges | while IFS=$'\\t' read -r n _; do [[ "$n" != lower-bridge ]] || echo "$n"; done`,
    { ...env, PATH: `${env.PATH}:${dirname(spawnSync("sh", ["-c", "command -v dirname"], { encoding: "utf8" }).stdout.trim())}` }).out;
  check("a lower-case variable counts, as with compgen -v", [inApp(before), inApp(now)].join(), "lower-bridge,lower-bridge");
  check("no compgen left in the launcher", /^[^#\n]*\bcompgen\b[^`\n]*(\)|$)/m.test(launcherSrc), false);
});

rmSync(scratch, { recursive: true, force: true });
console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length) {
  for (const f of failures) console.log(`  failed: ${f}`);
  process.exit(1);
}
