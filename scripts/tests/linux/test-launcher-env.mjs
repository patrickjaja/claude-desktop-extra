#!/usr/bin/env node
// Launcher environment handling: the cases a packaged install hits that a
// developer box running /usr/bin/claude-desktop never does.
//
// WHY THIS EXISTS
// ---------------
// scripts/claude-desktop-launcher.sh is the same file on every package, but
// each package reaches it differently:
//
//   - Nix runs it through a makeWrapper script, so `readlink -f "$0"` resolves
//     to the UNWRAPPED launcher in the store. An autostart entry or a named
//     profile pointing there starts without the wrapper's environment and exits
//     "Electron binary not found", and points into a path garbage collection
//     removes.
//   - The AppImage runs it from a FUSE mount whose path changes every launch,
//     with CLAUDE_ELECTRON pointing into that mount.
//   - Compositors differ in whether an XWayland server exists at all; $DISPLAY
//     is the only honest signal, not the compositor's name.
//   - A session started from a TTY can carry XDG_SESSION_TYPE=tty while
//     WAYLAND_DISPLAY is set.
//   - busctl can be installed yet unable to answer (no systemd user bus), which
//     must not end the kwallet probe.
//
// None of these show up on a green build. This harness extracts the real
// functions from the launcher (and the real AppRun from build-appimage.sh) and
// runs them against simulated environments, and drives the real launcher's
// --create-profile through a makeWrapper-style wrapper. It never starts
// Electron.
//
// Exit codes follow the repo convention: 0 = PASS, 3 = SKIP, other = FAIL.

import { readFileSync, writeFileSync, mkdirSync, rmSync, chmodSync,
         existsSync, readlinkSync, lstatSync, symlinkSync, utimesSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..", "..");
const launcherPath = join(repo, "scripts", "claude-desktop-launcher.sh");
const launcherSrc = readFileSync(launcherPath, "utf8");
const appimageBuilder = readFileSync(
  join(repo, "packaging", "appimage", "build-appimage.sh"), "utf8");

// Resolved once: several cases run with a PATH that holds only fake tools.
const BASH = (spawnSync("sh", ["-c", "command -v bash"], { encoding: "utf8" }).stdout || "").trim();
if (!BASH) {
  console.log("SKIP: bash not found");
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

// Pull one top-level function definition out of the launcher, verbatim.
function fn(name) {
  const re = new RegExp(`^${name.replace(/[$]/g, "\\$")}\\(\\) \\{\\n[\\s\\S]*?\\n\\}\\n`, "m");
  const m = launcherSrc.match(re);
  if (!m) throw new Error(`launcher function ${name}() not found`);
  return m[0];
}

const scratch = join(tmpdir(), `cdb-launcher-env-${process.pid}`);
rmSync(scratch, { recursive: true, force: true });
mkdirSync(scratch, { recursive: true });

function writeExe(path, body) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
  chmodSync(path, 0o755);
}

// Run a bash snippet with the named launcher functions defined, a log() stub
// that writes to stderr, and exactly the given environment.
function runFns(fnNames, script, env) {
  const prelude = [
    "set -euo pipefail",
    "APP_ID=claude",
    'log() { echo "LOG: $1" >&2; }',
    ...fnNames.map(fn),
  ].join("\n");
  const r = spawnSync(BASH, ["-c", `${prelude}\n${script}`], {
    env, encoding: "utf8",
  });
  return { out: (r.stdout || "").trim(), err: r.stderr || "", status: r.status };
}

function safe(label, f) {
  try { f(); } catch (e) {
    console.log(`  FAIL ${label} -> threw: ${e.message}`);
    failures.push(label);
  }
}

// A fake install tree: an executable Electron stand-in plus resources/app.asar.
function fakeTree(dir) {
  writeExe(join(dir, "claude"), "#!/bin/sh\nexit 0\n");
  mkdirSync(join(dir, "resources"), { recursive: true });
  writeFileSync(join(dir, "resources", "app.asar"), "asar");
  writeFileSync(join(dir, "libffmpeg.so"), "so");
  return join(dir, "claude");
}

const baseEnv = { PATH: "/usr/bin:/bin" };

// ---------------------------------------------------------------- N1
console.log("N1: launcher self-reference survives a makeWrapper wrapper");
safe("N1 resolve", () => {
  const bin = join(scratch, "n1", "bin");
  writeExe(join(bin, "claude-desktop"), "#!/bin/sh\nexit 0\n");
  const real = join(scratch, "n1", "real-launcher.sh");
  writeExe(real, "#!/bin/sh\n");
  const link = join(scratch, "n1", "link");
  symlinkSync(real, link);
  const f = ["_resolve_launcher_self"];
  check("pre-set bare CLAUDE_LAUNCHER is kept",
    runFns(f, `_resolve_launcher_self "${link}"`,
      { PATH: `${bin}:/usr/bin:/bin`, CLAUDE_LAUNCHER: "claude-desktop" }).out,
    "claude-desktop");
  check("unset CLAUDE_LAUNCHER resolves $0",
    runFns(f, `_resolve_launcher_self "${link}"`, baseEnv).out, real);
  check("unrunnable CLAUDE_LAUNCHER falls back to $0",
    runFns(f, `_resolve_launcher_self "${link}"`,
      { ...baseEnv, CLAUDE_LAUNCHER: "/nonexistent/claude-desktop" }).out, real);
  check("AppImage path wins over an inherited CLAUDE_LAUNCHER",
    runFns(f, `_resolve_launcher_self "${link}"`,
      { ...baseEnv, CLAUDE_LAUNCHER: "claude-desktop",
        CLAUDE_APPIMAGE_PATH: "/home/u/Claude.AppImage" }).out,
    "/home/u/Claude.AppImage");
});

safe("N1 create-profile via wrapper", () => {
  // makeWrapper exec form: the wrapper sets env and execs the store copy of
  // the launcher by absolute path, so the launcher's $0 is that store path.
  const root = join(scratch, "n1w");
  const home = join(root, "home");
  mkdirSync(home, { recursive: true });
  const store = join(root, "store");
  const electron = fakeTree(join(store, "lib", "claude-desktop"));
  const unwrapped = join(store, "lib", "claude-desktop", "launcher.sh");
  writeExe(unwrapped, launcherSrc);
  const wrapper = join(store, "bin", "claude-desktop");
  writeExe(wrapper, [
    "#! /bin/bash -e",
    `export CLAUDE_ELECTRON='${electron}'`,
    "export CLAUDE_LAUNCHER='claude-desktop'",
    `exec "${unwrapped}" "$@"`,
    "",
  ].join("\n"));
  const r = spawnSync(wrapper, ["--create-profile=work"], {
    env: { PATH: `${join(store, "bin")}:/usr/bin:/bin`, HOME: home,
           XDG_RUNTIME_DIR: join(root, "run") },
    encoding: "utf8",
  });
  check("create-profile exit status", r.status, 0);
  if (r.status !== 0) console.log(r.stdout + r.stderr);
  const desktop = join(home, ".local/share/applications/com.anthropic.Claude-work.desktop");
  const execLine = existsSync(desktop)
    ? readFileSync(desktop, "utf8").split("\n").find((l) => l.startsWith("Exec=")) : null;
  check("profile .desktop Exec uses the wrapper name", execLine,
    "Exec=claude-desktop --profile=work %u");
  const entry = join(home, ".local/bin/claude-desktop-work");
  let entryText = "";
  if (existsSync(entry)) {
    entryText = lstatSync(entry).isSymbolicLink()
      ? `symlink:${readlinkSync(entry)}` : readFileSync(entry, "utf8");
  }
  check("profile entry point does not bypass the wrapper",
    entryText.includes(unwrapped), false);
  check("profile entry point starts the wrapper with the profile",
    /exec .*claude-desktop['"]? --profile=work /.test(entryText), true);
});

// ---------------------------------------------------------------- L1
console.log("L1: per-profile refresh follows CLAUDE_ELECTRON");
safe("L1 canonical", () => {
  const root = join(scratch, "l1");
  const home = join(root, "home");
  const treeA = fakeTree(join(root, "treeA"));
  const f = ["_canonical_electron_bin"];
  check("CLAUDE_ELECTRON is the canonical binary",
    runFns(f, "_canonical_electron_bin", { ...baseEnv, HOME: home, CLAUDE_ELECTRON: treeA }).out,
    treeA);
  const profCopy = join(home, ".local/lib/claude-desktop/claude-work");
  writeExe(profCopy, "#!/bin/sh\n");
  const r = runFns(f, "_canonical_electron_bin || true",
    { ...baseEnv, HOME: home, CLAUDE_ELECTRON: profCopy });
  check("a per-profile copy is never canonical", r.out === profCopy, false);
});

safe("L1 refresh from a moved install", () => {
  const root = join(scratch, "l1r");
  const home = join(root, "home");
  const treeA = fakeTree(join(root, "treeA"));
  const treeB = fakeTree(join(root, "treeB"));
  // Nix store files carry mtime 1, so "canonical is newer" can never fire.
  utimesSync(treeB, 1, 1);
  const libDir = join(home, ".local/lib/claude-desktop");
  mkdirSync(libDir, { recursive: true });
  const f = ["_materialise_profile_binary", "_mirror_profile_siblings",
             "_canonical_electron_bin", "_refresh_profile_binary_if_stale"];
  // Profile created from tree A (e.g. the previous Nix store path, still present).
  const setup = `_materialise_profile_binary "${treeA}" "${libDir}/claude-work" && ` +
    `_mirror_profile_siblings "${dirname(treeA)}" "${libDir}" claude`;
  runFns(f, setup, { ...baseEnv, HOME: home });
  const r = runFns(f,
    `profile_suffix=-work CLAUDE_PROFILE=work; _refresh_profile_binary_if_stale || true`,
    { ...baseEnv, HOME: home, CLAUDE_ELECTRON: treeB });
  check("resources now mirrors CLAUDE_ELECTRON's tree",
    readlinkSync(join(libDir, "resources")), join(dirname(treeB), "resources"));
  // Nix store files have mtime 1, so -nt never fires; the mirror mismatch must.
  check("refresh names the mirror mismatch", /mirror a different install/.test(r.err), true);
  const again = runFns(f,
    `profile_suffix=-work CLAUDE_PROFILE=work; _refresh_profile_binary_if_stale || true`,
    { ...baseEnv, HOME: home, CLAUDE_ELECTRON: treeB });
  check("second launch does not refresh again", /Refreshing/.test(again.err), false);
});

safe("L1 AppImage create-profile", () => {
  const root = join(scratch, "l1a");
  const home = join(root, "home");
  mkdirSync(home, { recursive: true });
  const mount = fakeTree(join(root, "mount_abc", "usr/lib/claude-desktop"));
  const r = spawnSync(BASH, [launcherPath, "--create-profile=work"], {
    env: { PATH: "/usr/bin:/bin", HOME: home, CLAUDE_ELECTRON: mount,
           CLAUDE_APPIMAGE_PATH: join(root, "Claude.AppImage"),
           XDG_RUNTIME_DIR: join(root, "run") },
    encoding: "utf8",
  });
  check("AppImage --create-profile refuses", r.status !== 0, true);
  check("refusal names the AppImage", /AppImage/.test(r.stderr), true);
  check("no per-profile binary was copied",
    existsSync(join(home, ".local/lib/claude-desktop/claude-work")), false);
});

// ---------------------------------------------------------------- L3
console.log("L3: XWayland is chosen by $DISPLAY, not by compositor name");
safe("L3", () => {
  const f = ["_resolve_platform_mode"];
  const mode = (env) => runFns(f, '_resolve_platform_mode; echo "$platform_mode"',
    { ...baseEnv, ...env }).out;
  check("X11 only", mode({ DISPLAY: ":0" }), "x11");
  check("Wayland default", mode({ WAYLAND_DISPLAY: "wayland-1", DISPLAY: ":0" }), "wayland");
  check("XWayland forced with DISPLAY",
    mode({ WAYLAND_DISPLAY: "wayland-1", DISPLAY: ":0", CLAUDE_USE_XWAYLAND: "1" }), "xwayland");
  check("Niri + xwayland-satellite DISPLAY honours the force",
    mode({ WAYLAND_DISPLAY: "wayland-1", DISPLAY: ":1", NIRI_SOCKET: "/run/niri.sock",
           XDG_CURRENT_DESKTOP: "niri", CLAUDE_USE_XWAYLAND: "1" }), "xwayland");
  check("XWayland forced without DISPLAY stays native",
    mode({ WAYLAND_DISPLAY: "wayland-1", CLAUDE_USE_XWAYLAND: "1" }), "wayland");
});

// ---------------------------------------------------------------- L4
console.log("L4: kwallet probe falls through a failing busctl");
safe("L4", () => {
  const f = ["_kwallet_available"];
  const bin = join(scratch, "l4");
  const probe = (tools) => {
    const dir = join(bin, Object.entries(tools).map(([k, v]) => `${k}${v}`).join("_") || "none");
    mkdirSync(dir, { recursive: true });
    for (const [tool, code] of Object.entries(tools)) {
      // "hang" stands in for kwalletd blocking until the 5 s D-Bus timeout.
      writeExe(join(dir, tool), code === "hang"
        ? "#!/bin/sh\n/bin/sleep 4\nexit 1\n" : `#!/bin/sh\nexit ${code}\n`);
    }
    return runFns(f, "_kwallet_available && echo yes || echo no",
      { PATH: dir }).out;
  };
  check("failing busctl, working dbus-send", probe({ busctl: 1, "dbus-send": 0 }), "yes");
  check("failing busctl + dbus-send, working gdbus",
    probe({ busctl: 1, "dbus-send": 1, gdbus: 0 }), "yes");
  check("every tool says no", probe({ busctl: 1, "dbus-send": 1, gdbus: 1 }), "no");
  check("no probe tool at all keeps the KDE default", probe({}), "yes");
  const t0 = Date.now();
  check("a timed-out busctl settles that version without retrying",
    probe({ busctl: "hang", "dbus-send": 0 }), "no");
  check("timed-out probes are not repeated per tool", Date.now() - t0 < 12000, true);
});

// ---------------------------------------------------------------- L5
console.log("L5: AppRun does not leak the bundled library dir to children");
safe("L5", () => {
  const m = appimageBuilder.match(/cat > "\$APPDIR\/AppRun" << 'EOF'\n([\s\S]*?)\nEOF\n/);
  if (!m) throw new Error("AppRun heredoc not found in build-appimage.sh");
  const appdir = join(scratch, "l5", "AppDir");
  writeExe(join(appdir, "AppRun"), m[1] + "\n");
  writeExe(join(appdir, "usr/bin/claude-desktop"),
    '#!/bin/sh\necho "LD=${LD_LIBRARY_PATH-unset} E=$CLAUDE_ELECTRON"\n');
  const r = spawnSync(join(appdir, "AppRun"), [], {
    env: { PATH: "/usr/bin:/bin", APPIMAGE: "/x/Claude.AppImage" }, encoding: "utf8",
  });
  check("LD_LIBRARY_PATH stays unset", (r.stdout || "").includes("LD=unset"), true);
  check("CLAUDE_ELECTRON still points into the AppDir",
    (r.stdout || "").includes(`E=${appdir}/usr/lib/claude-desktop/claude`), true);
  const r2 = spawnSync(join(appdir, "AppRun"), [], {
    env: { PATH: "/usr/bin:/bin", LD_LIBRARY_PATH: "/opt/x" }, encoding: "utf8",
  });
  check("a user's LD_LIBRARY_PATH passes through untouched",
    (r2.stdout || "").includes("LD=/opt/x "), true);
});

// ---------------------------------------------------------------- S4
console.log("S4: XDG_SESSION_TYPE follows WAYLAND_DISPLAY");
safe("S4", () => {
  const f = ["_normalize_session_type"];
  const st = (env) => runFns(f, '_normalize_session_type; echo "${XDG_SESSION_TYPE-unset}"',
    { ...baseEnv, ...env }).out;
  check("tty + WAYLAND_DISPLAY -> wayland",
    st({ WAYLAND_DISPLAY: "wayland-1", XDG_SESSION_TYPE: "tty" }), "wayland");
  check("unset + WAYLAND_DISPLAY -> wayland", st({ WAYLAND_DISPLAY: "wayland-1" }), "wayland");
  check("x11 is left alone", st({ WAYLAND_DISPLAY: "wayland-1", XDG_SESSION_TYPE: "x11" }), "x11");
  check("no WAYLAND_DISPLAY leaves tty", st({ XDG_SESSION_TYPE: "tty" }), "tty");
});

// ---------------------------------------------------------------- F1
// Private font cache (#281, #282): the generated fonts.conf keeps the distro's
// font directories, conf.d and user includes, drops every shared <cachedir>,
// adds the private one, and makes relative includes absolute so they resolve
// from the new location.
console.log("F1: private fontconfig config is derived from the system one");
safe("F1", () => {
  const root = join(scratch, "f1");
  const sysdir = join(root, "etc-fonts");
  mkdirSync(sysdir, { recursive: true });
  const sys = join(sysdir, "fonts.conf");
  writeFileSync(sys, [
    '<?xml version="1.0"?>',
    '<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">',
    "<fontconfig>",
    "\t<dir>/usr/share/fonts</dir>",
    '\t<dir prefix="xdg">fonts</dir>',
    "\t<dir>~/.fonts</dir>",
    '\t<include ignore_missing="yes">conf.d</include>',
    '\t<include ignore_missing="yes" prefix="xdg">fontconfig/conf.d</include>',
    "\t<include>/opt/fonts/local.conf</include>",
    "\t<cachedir>/var/cache/fontconfig</cachedir>",
    '\t<cachedir prefix="xdg">fontconfig</cachedir>',
    "\t<cachedir>~/.fontconfig</cachedir>",
    "</fontconfig>",
    "",
  ].join("\n"));
  const out = join(root, "private");
  const r = runFns(["_fontconfig_private_config"], `_fontconfig_private_config "${sys}" "${out}"`, { PATH: "/usr/bin:/bin" });
  check("generator succeeds", r.status, 0);
  check("prints the generated path", r.out, join(out, "fonts.conf"));
  const gen = existsSync(join(out, "fonts.conf")) ? readFileSync(join(out, "fonts.conf"), "utf8") : "";
  check("cache dir created", existsSync(join(out, "cache")), true);
  check("private cachedir added once", (gen.match(/<cachedir>/g) || []).length, 1);
  check("private cachedir path", gen.includes(`<cachedir>${join(out, "cache")}</cachedir>`), true);
  check("shared cachedirs dropped", /\/var\/cache\/fontconfig|prefix="xdg">fontconfig<\/cachedir>|~\/\.fontconfig/.test(gen), false);
  check("font dirs kept", gen.includes("<dir>/usr/share/fonts</dir>") && gen.includes('<dir prefix="xdg">fonts</dir>') && gen.includes("<dir>~/.fonts</dir>"), true);
  check("relative include made absolute", gen.includes(`<include ignore_missing="yes">${sysdir}/conf.d</include>`), true);
  check("prefixed include untouched", gen.includes('<include ignore_missing="yes" prefix="xdg">fontconfig/conf.d</include>'), true);
  check("absolute include untouched", gen.includes("<include>/opt/fonts/local.conf</include>"), true);
  check("document still closed", gen.trimEnd().endsWith("</fontconfig>"), true);
  check("header names the source", gen.includes(`generated by claude-desktop from ${sys}`), true);
  // Unchanged input: the file is left alone (no rewrite, mtime kept).
  const old = new Date(Date.now() - 3600_000);
  utimesSync(join(out, "fonts.conf"), old, old);
  const r2 = runFns(["_fontconfig_private_config"], `_fontconfig_private_config "${sys}" "${out}"`, { PATH: "/usr/bin:/bin" });
  check("second run succeeds", r2.status, 0);
  check("second run does not rewrite", Math.round(lstatSync(join(out, "fonts.conf")).mtimeMs / 1000), Math.round(old.getTime() / 1000));
  // A changed system file is picked up.
  writeFileSync(sys, readFileSync(sys, "utf8").replace("<dir>~/.fonts</dir>", "<dir>/srv/fonts</dir>"));
  const r3 = runFns(["_fontconfig_private_config"], `_fontconfig_private_config "${sys}" "${out}"`, { PATH: "/usr/bin:/bin" });
  check("changed system file regenerates", r3.status === 0 && readFileSync(join(out, "fonts.conf"), "utf8").includes("<dir>/srv/fonts</dir>"), true);
  // Unreadable or incomplete input: no config, nothing left behind.
  const r4 = runFns(["_fontconfig_private_config"], `if _fontconfig_private_config "${join(root, "missing.conf")}" "${join(root, "p2")}"; then echo rc=0; else echo rc=1; fi`, { PATH: "/usr/bin:/bin" });
  check("missing system file fails", r4.out, "rc=1");
  writeFileSync(join(root, "broken.conf"), "<fontconfig>\n\t<dir>/usr/share/fonts</dir>\n");
  const r5 = runFns(["_fontconfig_private_config"], `if _fontconfig_private_config "${join(root, "broken.conf")}" "${join(root, "p3")}"; then echo rc=0; else echo rc=1; fi`, { PATH: "/usr/bin:/bin" });
  check("incomplete system file fails", r5.out, "rc=1");
  check("incomplete input leaves no fonts.conf", existsSync(join(root, "p3", "fonts.conf")), false);
});

// ---------------------------------------------------------------- F2
// The launch path: FONTCONFIG_FILE points the app at the private config by
// default, an explicit FONTCONFIG_* or CLAUDE_PRIVATE_FONT_CACHE=0 leaves the
// environment alone, and a FONTCONFIG_FILE pointing nowhere is dropped.
console.log("F2: a launch exports the private FONTCONFIG_FILE unless told otherwise");
safe("F2", () => {
  if (!existsSync("/etc/fonts/fonts.conf")) { console.log("  SKIP no /etc/fonts/fonts.conf on this host"); return; }
  const root = join(scratch, "f2");
  const tree = join(root, "tree");
  const dump = join(root, "env.txt");
  mkdirSync(join(tree, "resources"), { recursive: true });
  writeExe(join(tree, "claude"), `#!/bin/sh\nenv > "${dump}"\nexit 0\n`);
  writeFileSync(join(tree, "version"), "44.7.2\n");
  writeFileSync(join(tree, "resources", "app.asar"), "asar");
  const launch = (extra, tag) => {
    const home = join(root, "home-" + tag);
    mkdirSync(home, { recursive: true });
    const r = spawnSync(BASH, [launcherPath], {
      env: Object.assign({ PATH: "/usr/bin:/bin", HOME: home, CLAUDE_ELECTRON: join(tree, "claude"),
        XDG_RUNTIME_DIR: join(root, "run-" + tag), DISPLAY: ":99", CLAUDE_KEEP_TTY: "1" }, extra),
      encoding: "utf8", timeout: 90000,
    });
    const envText = existsSync(dump) ? readFileSync(dump, "utf8") : "";
    if (existsSync(dump)) rmSync(dump);
    const val = (envText.match(/^FONTCONFIG_FILE=(.*)$/m) || [])[1];
    return { status: r.status, val, home, log: r.stderr || "", env: envText };
  };
  const d = launch({}, "default");
  check("default launch exits 0", d.status, 0);
  check("default launch points FONTCONFIG_FILE at the private config", d.val, join(d.home, ".cache", "claude-desktop", "fontconfig", "fonts.conf"));
  check("private config exists after the launch", d.val ? existsSync(d.val) : false, true);
  check("private config carries its cachedir", d.val && existsSync(d.val) ? readFileSync(d.val, "utf8").includes(`<cachedir>${join(d.home, ".cache", "claude-desktop", "fontconfig", "cache")}</cachedir>`) : false, true);
  const bar = launch({ CDB_QW_HUD_HOST: "1" }, "bar");
  check("a stray CDB_QW_HUD_HOST does not reach the app", [bar.status, /^HOME=/m.test(bar.env), bar.env.includes("CDB_QW_HUD_HOST")].join(), "0,true,false");
  const off = launch({ CLAUDE_PRIVATE_FONT_CACHE: "0" }, "off");
  check("opt-out leaves FONTCONFIG_FILE unset", off.val, undefined);
  const own = launch({ FONTCONFIG_FILE: "/etc/fonts/fonts.conf" }, "own");
  check("an explicit usable FONTCONFIG_FILE is kept", own.val, "/etc/fonts/fonts.conf");
  const bad = launch({ FONTCONFIG_FILE: "/nonexistent/claude-test/fonts.conf" }, "bad");
  check("a FONTCONFIG_FILE pointing nowhere is replaced by the private config", bad.val, join(bad.home, ".cache", "claude-desktop", "fontconfig", "fonts.conf"));
});

// A named profile's windows carry com.anthropic.Claude-<name> when its .desktop
// exists, so no launcher text may claim that all profiles share one identity.
console.log("P1: profile texts do not claim a shared window identity");
check("no text says all profiles share one taskbar identity", /share (one|the default profile's) taskbar/.test(launcherSrc), false);
check("no text promises a per-profile WMClass without the .desktop", /per-profile WMClass/.test(launcherSrc), false);

rmSync(scratch, { recursive: true, force: true });
console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length) {
  for (const f of failures) console.log(`  failed: ${f}`);
  process.exit(1);
}
