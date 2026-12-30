#!/usr/bin/env node
// `claude-desktop --reset-extra`, the terminal rescue for Extra settings that
// make the window unusable (issue #410). Every run gets a throwaway HOME and a
// fake Electron that only records that it was started.
//
// CDB_TEST_LAUNCHER=<path> runs the suite against another launcher.
//
// Exit codes: 0 = PASS, 3 = SKIP, other = FAIL.

import { readFileSync, writeFileSync, mkdirSync, rmSync, chmodSync, existsSync,
         statSync, readdirSync, lstatSync, readlinkSync, mkdtempSync, symlinkSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";

const here = dirname(fileURLToPath(import.meta.url));
const launcher = process.env.CDB_TEST_LAUNCHER ||
  join(here, "..", "..", "claude-desktop-launcher.sh");

const BASH = (spawnSync("sh", ["-c", "command -v bash"], { encoding: "utf8" }).stdout || "").trim();
if (!BASH) { console.log("SKIP: bash not found"); process.exit(3); }

const scratch = mkdtempSync(join(process.env.CDB_TEST_TMP || tmpdir(), "launcher-reset-"));
const readOnly = [];
process.on("exit", () => {
  for (const d of readOnly) { try { chmodSync(d, 0o755); } catch {} }
  try { rmSync(scratch, { recursive: true, force: true }); } catch {}
});

let pass = 0;
const failures = [];
function check(label, actual, expected) {
  if (actual === expected) { console.log(`  PASS ${label}`); pass++; }
  else {
    console.log(`  FAIL ${label} -> got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
    failures.push(label);
  }
}

function writeExe(p, body) { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, body); chmodSync(p, 0o755); }

let n = 0;
function world(name = `w${n++}`) {
  const root = join(scratch, name);
  const home = join(root, "home");
  const stub = join(root, "stub");
  const tree = join(root, "tree");
  const started = join(root, "started");
  mkdirSync(join(home, ".config"), { recursive: true });
  mkdirSync(join(root, "run"), { recursive: true });
  for (const c of ["xdg-mime", "update-desktop-database"]) writeExe(join(stub, c), "#!/bin/sh\nexit 0\n");
  writeExe(join(tree, "claude"), `#!/bin/sh\n: > '${started}'\n`);
  writeFileSync(join(tree, "version"), "44.4.3\n");
  mkdirSync(join(tree, "resources"), { recursive: true });
  writeFileSync(join(tree, "resources", "app.asar"), "asar");
  const run = (args, extra = {}, argv0 = launcher) => spawnSync(BASH, [argv0, ...args], {
    env: { PATH: `${stub}:/usr/bin:/bin`, HOME: home, XDG_CONFIG_HOME: join(home, ".config"),
           XDG_DATA_HOME: join(home, ".local", "share"), XDG_STATE_HOME: join(home, ".local", "state"),
           XDG_RUNTIME_DIR: join(root, "run"), XDG_CACHE_HOME: join(home, ".cache"),
           DBUS_SESSION_BUS_ADDRESS: "unix:path=/nonexistent", CLAUDE_ELECTRON: join(tree, "claude"),
           DISPLAY: ":99", CLAUDE_KEEP_TTY: "1", CLAUDE_DISABLE_SYSTEMD_SCOPE: "1", ...extra },
    encoding: "utf8", timeout: 60000,
  });
  const dir = (d = "Claude") => join(home, ".config", d);
  const put = (d, file, body, mode = 0o600) => {
    mkdirSync(dir(d), { recursive: true });
    writeFileSync(join(dir(d), file), body);
    chmodSync(join(dir(d), file), mode);
  };
  return { root, home, stub, run, dir, put, started: () => existsSync(started) };
}

const JSONF = "claude-desktop-extra.json";
const JSONC = "claude-desktop-extra.jsonc";
const list = (d) => (existsSync(d) ? readdirSync(d).sort() : []);
const read = (p) => (existsSync(p) ? readFileSync(p, "utf8") : null);
const mode = (p) => (existsSync(p) ? (statSync(p).mode & 0o777).toString(8) : null);
const folders = (d) => list(join(d, "extra-backups"));
const backup = (d, file) => join(d, "extra-backups", folders(d)[0] || "missing", file);
const bakBody = (d, file) => read(backup(d, file));
const isLink = (p) => { try { return lstatSync(p).isSymbolicLink(); } catch { return false; } };
// Every entry below d with its content, mode or link target: "unchanged" means equal.
function snapshot(d) {
  const out = [];
  const walk = (p) => {
    const st = lstatSync(p);
    if (st.isSymbolicLink()) out.push(`${p} -> ${readlinkSync(p)}`);
    else if (st.isDirectory()) {
      out.push(`${p}/`);
      let names = [];
      try { names = readdirSync(p).sort(); } catch {}
      for (const f of names) walk(join(p, f));
    } else out.push(`${p} ${(st.mode & 0o777).toString(8)} ${st.isFile() ? readFileSync(p, "utf8") : ""}`);
  };
  walk(d);
  return out.join("\n");
}
const temps = (w) => snapshot(w.home).includes("reset-tmp");
const BODY = '{"activeTheme":"x"}\n';
const BODYC = '// mine\n{"customCss":"*{display:none}"}\n';

console.log("T1: default profile, both files");
{
  const w = world();
  w.put("Claude", JSONF, BODY, 0o600);
  w.put("Claude", JSONC, BODYC, 0o644);
  w.put("Claude", "claude_desktop_config.json", "{}", 0o600);
  const r = w.run(["--reset-extra"]);
  check("exit 0", r.status, 0);
  check("json is now {}", read(join(w.dir(), JSONF)), "{}\n");
  check("jsonc is now {}", read(join(w.dir(), JSONC)), "{}\n");
  check("json backup content", bakBody(w.dir(), JSONF), BODY);
  check("jsonc backup content", bakBody(w.dir(), JSONC), BODYC);
  check("one backup folder", folders(w.dir()).length, 1);
  check("folder name", /^\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d_terminal$/.test(folders(w.dir())[0] || ""), true);
  check("folder mode", mode(join(w.dir(), "extra-backups", folders(w.dir())[0] || "x")), "700");
  check("folder holds the original names", list(join(w.dir(), "extra-backups", folders(w.dir())[0] || "x")).join(), [JSONF, JSONC].join());
  check("backup keeps mode", mode(backup(w.dir(), JSONC)), "644");
  check("mode 0600 kept", mode(join(w.dir(), JSONF)), "600");
  check("mode 0644 kept", mode(join(w.dir(), JSONC)), "644");
  check("one line for the directory", (r.stdout.match(/^Reset /gm) || []).length, 1);
  check("line names the folder", r.stdout.includes(join(w.dir(), "extra-backups", folders(w.dir())[0] || "x")), true);
  check("says themes and providers are in the backups", r.stdout.includes("model providers"), true);
  check("no restart line when nothing runs", r.stdout.includes("Restart Claude"), false);
  check("app not started", w.started(), false);
  check("no -3p dir created", existsSync(w.dir("Claude-3p")), false);
  check("no temp file left", temps(w), false);
}

console.log("T2: named profile by flag, env and basename; other profiles untouched");
for (const form of ["flag", "space", "env", "basename"]) {
  const w = world();
  w.put("Claude", JSONF, BODY);
  w.put("Claude-work", JSONF, BODY);
  let r;
  if (form === "flag") r = w.run(["--profile=work", "--reset-extra"]);
  else if (form === "space") r = w.run(["--reset-extra", "--profile", "work"]);
  else if (form === "env") r = w.run(["--reset-extra"], { CLAUDE_PROFILE: "work" });
  else {
    const link = join(w.root, "claude-desktop-work");
    symlinkSync(launcher, link);
    r = w.run(["--reset-extra"], {}, link);
  }
  check(`${form}: exit 0`, r.status, 0);
  check(`${form}: profile reset`, read(join(w.dir("Claude-work"), JSONF)), "{}\n");
  check(`${form}: default untouched`, list(w.dir()).join() === JSONF && read(join(w.dir(), JSONF)) === BODY, true);
  check(`${form}: no profile binary materialised`, existsSync(join(w.home, ".local", "lib")), false);
  check(`${form}: app not started`, w.started(), false);
}

console.log("T3: the -3p sibling is reset too");
for (const profile of ["", "-work"]) {
  const w = world();
  w.put(`Claude${profile}`, JSONF, BODY);
  w.put(`Claude${profile}-3p`, JSONC, BODYC);
  const r = w.run(profile ? ["--profile=work", "--reset-extra"] : ["--reset-extra"]);
  check(`3p${profile}: exit 0`, r.status, 0);
  check(`3p${profile}: plain dir reset`, read(join(w.dir(`Claude${profile}`), JSONF)), "{}\n");
  check(`3p${profile}: 3p dir reset`, read(join(w.dir(`Claude${profile}-3p`), JSONC)), "{}\n");
  check(`3p${profile}: 3p backup`, bakBody(w.dir(`Claude${profile}-3p`), JSONC), BODYC);
}

console.log("T4: only one of the two files");
for (const [file, other] of [[JSONF, JSONC], [JSONC, JSONF]]) {
  const w = world();
  w.put("Claude", file, BODY);
  const r = w.run(["--reset-extra"]);
  check(`${file} only: exit 0`, r.status, 0);
  check(`${file} only: reset`, read(join(w.dir(), file)), "{}\n");
  check(`${file} only: ${other} not created`, existsSync(join(w.dir(), other)), false);
}

console.log("T5: nothing stored");
{
  const w = world();
  const r = w.run(["--reset-extra"]);
  check("exit 0", r.status, 0);
  check("says so", r.stdout.includes("nothing to reset"), true);
  check("no userData created", existsSync(w.dir()), false);
  check("app not started", w.started(), false);
}

console.log("T6: a legacy claude-desktop-bin.* file cannot come back");
{
  // __cdbCfgMigrate copies legacy -> new whenever the new name is missing.
  const migrate = (d) => {
    for (const ext of ["json", "jsonc"]) {
      const o = join(d, `claude-desktop-bin.${ext}`), p = join(d, `claude-desktop-extra.${ext}`);
      if (!existsSync(p) && existsSync(o)) writeFileSync(p, readFileSync(o));
    }
  };
  const w = world();
  w.put("Claude", JSONF, BODY);
  w.put("Claude", "claude-desktop-bin.json", BODY);
  w.put("Claude", "claude-desktop-bin.jsonc", BODYC);
  w.put("Claude-3p", "claude-desktop-bin.json", BODY);
  const r = w.run(["--reset-extra"]);
  check("exit 0", r.status, 0);
  migrate(w.dir()); migrate(w.dir("Claude-3p"));
  check("json stays empty", read(join(w.dir(), JSONF)), "{}\n");
  check("jsonc without new name stays empty", read(join(w.dir(), JSONC)), "{}\n");
  check("3p with legacy only stays empty", read(join(w.dir("Claude-3p"), JSONF)), "{}\n");
  check("legacy file untouched", read(join(w.dir(), "claude-desktop-bin.jsonc")), BODYC);
  check("stub takes the legacy mode", mode(join(w.dir(), JSONC)), "600");
  check("says why", r.stdout.includes("not copied back"), true);
}

const STAMP = "2026-01-01_00-00-00";
const stubDate = (w) => writeExe(join(w.stub, "date"),
  `#!/bin/sh\n[ "$*" = "-u +%Y-%m-%d_%H-%M-%S" ] && { echo ${STAMP}; exit 0; }\nexec /usr/bin/date "$@"\n`);
// A tool on PATH that runs `body` when an argument matches, else the real one.
const stubTool = (w, tool, pattern, body) => writeExe(join(w.stub, tool),
  `#!/bin/sh\ncase "$*" in ${pattern}) ${body};; esac\nexec /usr/bin/${tool} "$@"\n`);

console.log("T7: an existing backup folder of the same second is not reused");
{
  const w = world();
  stubDate(w);
  w.put("Claude", JSONF, BODY);
  const old = join(w.dir(), "extra-backups", `${STAMP}_terminal`);
  mkdirSync(old, { recursive: true });
  writeFileSync(join(old, JSONF), "older\n");
  mkdirSync(`${old}-2`);
  const r = w.run(["--reset-extra"]);
  check("exit 0", r.status, 0);
  check("older backup kept", read(join(old, JSONF)), "older\n");
  check("second folder untouched", list(`${old}-2`).length, 0);
  check("new backup counted", read(join(`${old}-3`, JSONF)), BODY);
  // The app deletes old folders of its own resets: never one of these.
  const pat = readFileSync(join(here, "..", "..", "..", "js", "extra_settings_main.js"), "utf8").match(/var __cdbEx_RESET_DIR_RE = \/(.+)\/;/);
  check("the app's own pattern is found and takes its own names", !!pat && new RegExp(pat[1]).test(STAMP) && new RegExp(pat[1]).test(`${STAMP}-2`), true);
  check("it takes none of the terminal's", folders(w.dir()).length === 3 && folders(w.dir()).every((f) => !new RegExp(pat[1]).test(f)), true);
}

console.log("T8: a failure changes nothing");
const failing = (label, w, r) => {
  check(`${label}: exit 1`, r.status, 1);
  check(`${label}: one stderr line`, r.stderr.trim().split("\n").length, 1);
  check(`${label}: says nothing changed`, r.stderr.includes("nothing was changed"), true);
  check(`${label}: no success lines`, r.stdout, "");
};
for (const [label, tool, pattern] of [
  ["second file not replaced", "mv", "*jsonc.reset-tmp.*"],
  ["-3p file not replaced", "mv", "*Claude-3p/*reset-tmp.*"],
  ["temp file not written", "chmod", "*jsonc.reset-tmp.*"],
  ["no backup folder", "mkdir", "*Claude-3p/extra-backups/*"],
]) {
  const w = world();
  stubTool(w, tool, pattern, "exit 1");
  w.put("Claude", JSONF, BODY);
  w.put("Claude", JSONC, BODYC, 0o644);
  w.put("Claude-3p", JSONF, BODY);
  const before = snapshot(w.home + "/.config");
  const r = w.run(["--reset-extra"]);
  failing(label, w, r);
  check(`${label}: tree as before`, snapshot(w.home + "/.config"), before);
}
{
  // The failure comes after a `{}` was written for a legacy-only name.
  const w = world();
  stubTool(w, "mv", "*jsonc.reset-tmp.*", "exit 1");
  w.put("Claude", "claude-desktop-bin.json", BODY);
  w.put("Claude", JSONC, BODYC);
  const before = snapshot(w.dir());
  const r = w.run(["--reset-extra"]);
  failing("after a legacy stub", w, r);
  check("after a legacy stub: tree as before", snapshot(w.dir()), before);
}
{
  // No hard links (some filesystems): the backup is a copy.
  const w = world();
  writeExe(join(w.stub, "ln"), "#!/bin/sh\nexit 1\n");
  w.put("Claude", JSONF, BODY, 0o644);
  const r = w.run(["--reset-extra"]);
  check("no hard links: exit 0", r.status, 0);
  check("no hard links: backup", bakBody(w.dir(), JSONF), BODY);
  check("no hard links: reset", read(join(w.dir(), JSONF)), "{}\n");
}

console.log("T9: a directory that cannot be used, or a path that is no file");
if (process.getuid() === 0) console.log("  (directory permission cases skipped as root)");
else for (const perm of [0o000, 0o555, 0o333, 0o666]) {
  const w = world();
  w.put("Claude", JSONF, BODY);
  w.put("Claude-3p", JSONF, BODY);
  const before = snapshot(w.dir());
  // mkdir stub: proves nothing was even started.
  writeExe(join(w.stub, "mkdir"), `#!/bin/sh\ncase "$*" in *extra-backups*) : > '${w.root}/mkdir-called';; esac\nexec /usr/bin/mkdir "$@"\n`);
  chmodSync(w.dir("Claude-3p"), perm); readOnly.push(w.dir("Claude-3p"));
  const r = w.run(["--reset-extra"]);
  const tag = `-3p mode ${perm.toString(8)}`;
  failing(tag, w, r);
  check(`${tag}: names it`, r.stderr.includes("Claude-3p"), true);
  check(`${tag}: plain dir as before`, snapshot(w.dir()), before);
  check(`${tag}: nothing started`, existsSync(join(w.root, "mkdir-called")), false);
}
for (const kind of ["directory", "fifo"]) {
  const w = world();
  w.put("Claude", JSONF, BODY);
  mkdirSync(w.dir("Claude-3p"), { recursive: true });
  const odd = join(w.dir("Claude-3p"), JSONC);
  if (kind === "directory") mkdirSync(odd);
  else spawnSync("mkfifo", [odd]);
  const before = snapshot(w.dir());
  const r = w.run(["--reset-extra"]);
  failing(kind, w, r);
  check(`${kind}: plain dir as before`, snapshot(w.dir()), before);
  check(`${kind}: still there`, kind === "fifo" ? lstatSync(odd).isFIFO() : lstatSync(odd).isDirectory(), true);
}

console.log("T9b: an interrupted run never leaves a name missing");
for (const [sig, tool, pattern] of [
  ["TERM", "mv", "*reset-tmp.*"], ["INT", "mv", "*reset-tmp.*"], ["HUP", "mv", "*reset-tmp.*"],
  ["TERM", "ln", "*extra-backups*"],
  ["KILL", "mv", "*reset-tmp.*"], ["KILL", "ln", "*extra-backups*"],
]) {
  const w = world();
  stubTool(w, tool, pattern, `kill -${sig} $PPID`);
  for (const f of ["claude-desktop-bin.json", "claude-desktop-bin.jsonc"]) w.put("Claude", f, "legacy\n");
  w.put("Claude", JSONF, BODY);
  w.put("Claude", JSONC, BODYC);
  const r = w.run(["--reset-extra"]);
  const tag = `${sig} at ${tool}`;
  const now = [read(join(w.dir(), JSONF)), read(join(w.dir(), JSONC))];
  if (sig === "KILL") {
    check(`${tag}: killed`, r.signal, "SIGKILL");
    check(`${tag}: both names exist, old or new`,
      (now[0] === BODY || now[0] === "{}\n") && (now[1] === BODYC || now[1] === "{}\n"), true);
  } else {
    check(`${tag}: finished`, r.status, 0);
    check(`${tag}: fully reset`, now.join(""), "{}\n{}\n");
    check(`${tag}: both backups`, bakBody(w.dir(), JSONF) === BODY && bakBody(w.dir(), JSONC) === BODYC, true);
    check(`${tag}: no temp file left`, temps(w), false);
  }
}

console.log("T9c: a symlinked config file: the link moves, its target is not written");
for (const [tag, dot, target] of [
  ["absolute", "dot files/extra.jsonc", null],
  ["relative", "dot files/it's $x.jsonc", "../../dot files/it's $x.jsonc"],
  ["dangling", "gone/extra.jsonc", null],
]) {
  const w = world();
  const real = join(w.home, dot);
  const text = target || real;
  mkdirSync(dirname(real), { recursive: true });
  if (tag !== "dangling") { writeFileSync(real, BODYC); chmodSync(real, 0o440); }
  mkdirSync(w.dir(), { recursive: true });
  const path = join(w.dir(), JSONC);
  symlinkSync(text, path);
  const r = w.run(["--reset-extra"]);
  check(`${tag}: exit 0`, r.status, 0);
  check(`${tag}: target unchanged`, read(real), tag === "dangling" ? null : BODYC);
  check(`${tag}: active file is a regular {}`, !isLink(path) && read(path) === "{}\n", true);
  check(`${tag}: mode 0600`, mode(path), "600");
  const bak = backup(w.dir(), JSONC);
  check(`${tag}: backup is the link`, isLink(bak) && readlinkSync(bak), text);
  check(`${tag}: names the target`, r.stdout.includes(`was a link to ${text}\n`), true);
  check(`${tag}: warns`, r.stdout.includes("brings the old settings back"), true);
  const cmd = r.stdout.split("\n").find((l) => l.trim().startsWith("ln -sfn -- ")) || "false";
  const rr = spawnSync(BASH, ["-c", cmd], { cwd: w.root, encoding: "utf8" });
  check(`${tag}: restore command works`, rr.status === 0 && isLink(path) && readlinkSync(path), text);
}

console.log("T9d: -3p that is the plain directory; a read-only file");
{
  const w = world();
  w.put("Claude", JSONF, BODY, 0o400);
  symlinkSync(w.dir(), w.dir("Claude-3p"));
  const r = w.run(["--reset-extra"]);
  check("same dir: exit 0", r.status, 0);
  check("same dir: one folder", folders(w.dir()).length, 1);
  check("same dir: one line", (r.stdout.match(/^Reset /gm) || []).length, 1);
  check("same dir: backup is the original", bakBody(w.dir(), JSONF), BODY);
  check("0400 file: new file is owner writable", mode(join(w.dir(), JSONF)), "600");
}

console.log("T10: path with spaces and quotes");
{
  const w = world("a b's $dir");
  w.put("Claude", JSONF, BODY);
  const r = w.run(["--reset-extra"]);
  check("exit 0", r.status, 0);
  check("reset", read(join(w.dir(), JSONF)), "{}\n");
  check("backup", bakBody(w.dir(), JSONF), BODY);
}

console.log("T11: a running instance gets the restart line and is not signalled");
for (const d of ["Claude", "Claude-3p"]) {
  const w = world();
  w.put("Claude", JSONF, BODY);
  mkdirSync(w.dir(d), { recursive: true });
  symlinkSync(`host-${process.pid}`, join(w.dir(d), "SingletonLock"));
  const r = w.run(["--reset-extra"]);
  check(`${d}: restart line`, r.stdout.includes("Restart Claude to finish."), true);
  check(`${d}: lock kept`, readlinkSync(join(w.dir(d), "SingletonLock")), `host-${process.pid}`);
}

{
  const w = world();
  const pinned = join(w.home, "pinned");
  mkdirSync(pinned);
  writeFileSync(join(pinned, JSONF), BODY);
  symlinkSync(`host-${process.pid}`, join(pinned, "SingletonLock"));
  const r = w.run(["--reset-extra"], { CLAUDE_USER_DATA_DIR: pinned });
  check("pinned dir running: restart line", r.stdout.includes("Restart Claude to finish."), true);
}

console.log("T12: CLAUDE_USER_DATA_DIR, extra arguments, --help");
{
  const w = world();
  const pinned = join(w.home, "pinned");
  mkdirSync(pinned);
  writeFileSync(join(pinned, JSONF), BODY);
  w.put("Claude", JSONF, BODY);
  const r = w.run(["--reset-extra"], { CLAUDE_USER_DATA_DIR: pinned });
  check("pinned: exit 0", r.status, 0);
  check("pinned dir reset", read(join(pinned, JSONF)), "{}\n");
  check("pinned: default untouched", read(join(w.dir(), JSONF)), BODY);
  const x = w.run(["--reset-extra", "--user-data-dir=/x"]);
  check("extra argument refused", x.status, 2);
  check("extra argument: nothing changed", read(join(w.dir(), JSONF)), BODY);
  check("--help names the flag", w.run(["--help"]).stdout.includes("--reset-extra"), true);
}

console.log(`\n${pass} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
