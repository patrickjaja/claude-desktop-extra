#!/usr/bin/env node
/*
 * test-cowork-access-helper.mjs - the combined TPM + KVM access root helper
 * (packaging/udev/cdb-cowork-access) and its polkit action.
 *
 * WHY THIS EXISTS
 * ---------------
 * Settings -> Extra -> Cowork (Linux) runs cdb-cowork-access through pkexec, so
 * that TPM and KVM access need one password. It runs as root and starts two
 * other programs, cdb-tpm-access and cdb-kvm-access. What can break a user here:
 *   - a program other than those two started as root (a replaced helper, a
 *     writable directory, a copy of this helper in another tree);
 *   - a part changed that was not named;
 *   - an exit code or line that lies about which part failed (the page shows it);
 *   - the caller's environment reaching the two helpers.
 *
 * The helper runs for real (/bin/sh) on a copy whose fixed path constants point
 * into a temp root, with stub id / stat and links to the real readlink / env.
 * Most checks use stub helpers that log how they were started and answer what a
 * control file says; one section runs the two real helpers in the same root.
 * The checks are a function of the helper's text: they run on the shipped text
 * and then on one mutant per guard, and each mutant has to fail the checks named
 * for it. Refuses to run as root.
 *
 * Usage: node scripts/tests/linux/test-cowork-access-helper.mjs
 */
import {
  readFileSync, writeFileSync, mkdtempSync, mkdirSync, chmodSync, symlinkSync, rmSync,
  existsSync, realpathSync, statSync, lstatSync, readlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import net from "node:net";
import { aclStubs } from "../fixtures/udevadm-acl.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const UDEV = join(ROOT, "packaging", "udev");
const ME = "cdb-cowork-access";
const HELPER = join(UDEV, ME);
const POLICY = "io.github.patrickjaja.claude-desktop-extra.cowork-access.policy";
const RULE_PATHS = join(ROOT, "scripts", "tests", "fixtures", "tpm-rule-paths.tsv");
const PKG = "/usr/lib/claude-desktop/resources/linux-udev";

let pass = 0;
let fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log("  PASS " + label); return; }
  fail++;
  console.error("  FAIL " + label + (extra !== undefined ? "  -> " + extra : ""));
}
function section(t) { console.log("\n" + t); }
const J = (v) => JSON.stringify(v);

if (typeof process.getuid === "function" && process.getuid() === 0) {
  console.log("SKIP: running as root (the helper copy must never reach the real /etc or /dev)");
  process.exit(3);
}
if (!existsSync(HELPER)) {
  ok(false, "packaging/udev/" + ME + " exists");
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(1);
}

const htext = readFileSync(HELPER, "utf8");
const tpmText = readFileSync(join(UDEV, "cdb-tpm-access"), "utf8");
const kvmText = readFileSync(join(UDEV, "cdb-kvm-access"), "utf8");

// --- the temp root --------------------------------------------------------------
const base = realpathSync(mkdtempSync(join(tmpdir(), "cdb-cowork-")));
process.on("exit", () => rmSync(base, { recursive: true, force: true }));
const R = join(base, "root");
const FPKG = R + PKG;
const STORE = join(base, "nix", "store");
const STUBS = join(base, "stubs");
const SYS = join(base, "sys");
const CTL = join(base, "ctl");
const EVIL = join(base, "evil");
const LOG = join(base, "log");
const PWNED = join(base, "pwned");
for (const d of [FPKG, STORE, STUBS, SYS, CTL, EVIL]) mkdirSync(d, { recursive: true });
const exe = (f, body) => { rmSync(f, { force: true }); writeFileSync(f, "#!/bin/sh\n" + body); chmodSync(f, 0o755); };
const put = (f, text, mode) => { rmSync(f, { force: true }); writeFileSync(f, text); chmodSync(f, mode); };
// The two helpers get an empty environment, so stubs are steered by files.
const ctl = (name, text) => writeFileSync(join(CTL, name), text);
exe(join(STUBS, "id"), "cat " + CTL + "/uid\n");
// stat -c '%u %a' -- <p>: "0 755" / "0 644", or the line "<p>|<uid> <mode>" in ctl/stat.
exe(join(STUBS, "stat"), [
  'if [ "$1" = -c ] && [ "$2" = "%u %a" ]; then',
  '  [ -e "$4" ] || exit 1',
  '  while IFS="|" read -r p v; do if [ "$p" = "$4" ]; then echo "$v"; exit 0; fi; done < ' + CTL + "/stat",
  '  if [ -d "$4" ]; then echo "0 755"; else echo "0 644"; fi',
  "  exit 0",
  "fi",
  'exec stat "$@"',
  "",
].join("\n"));
for (const t of ["readlink", "env", "ln", "rm", "mkdir", "mv", "cat"]) {
  const real = ["/usr/bin", "/bin"].map((d) => d + "/" + t).find((f) => existsSync(f));
  if (real) symlinkSync(real, join(SYS, t));
}
for (const t of ["id", "stat", "readlink", "env", "cat", "printf", "cdb-tpm-access", "cdb-kvm-access"]) exe(join(EVIL, t), "echo " + t + " >> " + PWNED + "\n");
writeFileSync(join(EVIL, "rc"), "echo rc >> " + PWNED + "\n");

// Stub helper: logs "<part>|<argc>|<args>|<stdin>|<cwd>|<variable names>|<PATH>|<LC_ALL>|<umask>".
const stubHelper = (part) => [
  "{ printf '%s|' " + part + ' "$#" "$*"; cat; printf \'|%s|\' "$PWD"; env | sed -n \'s/^\\([A-Za-z_][A-Za-z_0-9]*\\)=.*/\\1/p\' | sort | tr \'\\n\' \',\'; printf \'|%s|%s|%s\\n\' "$PATH" "$LC_ALL" "$(umask)"; } >> ' + LOG,
  "[ ! -e " + CTL + "/" + part + ".slow ] || sleep 0.4",
  "cat " + CTL + "/" + part + ".out",
  "cat " + CTL + "/" + part + ".err >&2",
  "exit $(cat " + CTL + "/" + part + ".rc)",
  "",
].join("\n");
const answer = (part, rc, out, err = "") => { ctl(part + ".rc", rc + "\n"); ctl(part + ".out", out); ctl(part + ".err", err); };

const esc = (x) => x.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const count = (text, re) => (text.match(new RegExp(re.source, "gm")) || []).length;
function repoint(text) { // the copy that runs: every fixed path into the temp root
  return text
    .replace(new RegExp("^PKG_DIR=" + esc(PKG) + "$", "m"), "PKG_DIR=" + FPKG)
    .replace(/^TOOL_DIRS='[^']*'$/m, "TOOL_DIRS='" + STUBS + "\n" + SYS + "'")
    .split("/nix/store").join(STORE);
}

const usageLine = ME + ": usage: " + ME + " enable|disable <part>... (parts: tpm, kvm; each at most once)\n";
const T_ON = "cdb-tpm-access: enabled (/etc/a -> /usr/b)";
const K_ON = "cdb-kvm-access: enabled (/etc/c -> /usr/d; /etc/e -> /usr/f)";

// --- the checks, as a function of the helper's text -------------------------------
// They come in groups that each start from reset(); `only` (a Set) picks groups.
function battery(text, only) {
  const failed = [];
  const seen = new Map(); // label -> group
  let group = "";
  const t = (cond, label, extra) => {
    if (seen.has(label)) throw new Error("label used twice: " + label);
    seen.set(label, group);
    if (!cond) failed.push([label, extra]);
  };
  const part = (name, body) => { if (only && !only.has(name)) return; group = name; reset(); body(); };
  const fake = repoint(text);
  const main = join(FPKG, ME);
  const install = (dir) => {
    mkdirSync(dir, { recursive: true });
    put(join(dir, ME), fake, 0o755);
    for (const p of ["tpm", "kvm"]) exe(join(dir, "cdb-" + p + "-access"), stubHelper(p));
  };
  const reset = () => {
    install(FPKG);
    ctl("uid", "0\n"); ctl("stat", STORE + "|0 1775\n");
    answer("tpm", 0, T_ON + "\n"); answer("kvm", 0, K_ON + "\n");
    rmSync(join(CTL, "tpm.slow"), { force: true });
    rmSync(PWNED, { force: true });
  };
  // argv: another way to start it than /bin/sh <helper> (the arguments follow).
  const run = (args, { env = {}, helper = main, input = "", argv, cwd = base } = {}) => {
    writeFileSync(LOG, "");
    const [cmd, ...pre] = argv || ["/bin/sh", helper];
    const r = spawnSync(cmd, [...pre, ...args], { encoding: "utf8", input, cwd, timeout: 180000, env: { PATH: process.env.PATH, ...env } });
    const log = readFileSync(LOG, "utf8").split("\n").filter(Boolean).map((l) => l.split("|"));
    return { status: r.status, stdout: r.stdout, stderr: r.stderr, ran: log.map((l) => l[0] + ":" + l[2]).join(" "), log };
  };
  // Refused: the code, one stderr line of ours, no stdout, neither helper started.
  const refused = (r, code, re) => r.status === code && r.stdout === "" && r.ran === "" && /^cdb-cowork-access: [^\n]*\n$/.test(r.stderr) && re.test(r.stderr);
  const line = (part, result, rc, l) => ME + ": " + part + " " + result + " exit=" + rc + " " + l + "\n";
  let r;

  part("usage", () => {
    for (const args of [
      [], ["enable"], ["disable"], ["status", "tpm"], ["bogus", "tpm"], ["tpm", "enable"], ["enable", "bogus"], ["enable", ""], ["", "tpm"],
      ["enable", "TPM"], ["enable", "tpm", "bogus"], ["enable", "tpm", "tpm"], ["enable", "kvm", "kvm"], ["enable", "tpm", "kvm", "tpm"],
      ["enable", "tpm", "kvm", "extra"], ["enable", "tpm kvm"], ["enable", "tpm\nkvm"], ["enable", "tpm\n"], ["enable\n", "tpm"],
      ["enable", "*"], ["enable", "-n"], ["--", "enable", "tpm"], ["enable", "--", "tpm"], ["enable", "$(id)"], ["enable", "../cdb-tpm-access"],
    ]) {
      r = run(args);
      t(refused(r, 2, /usage/) && r.stderr === usageLine, "usage " + J(args), J(r));
    }
  });

  part("parts", () => {
    // Each part alone, both, both orders, both verbs.
    for (const verb of ["enable", "disable"]) {
      r = run([verb, "tpm"]);
      t(r.status === 0 && r.ran === "tpm:" + verb && r.stdout === line("tpm", "done", 0, T_ON) && r.stderr === "", verb + " tpm: only tpm runs", J(r));
      r = run([verb, "kvm"]);
      t(r.status === 0 && r.ran === "kvm:" + verb && r.stdout === line("kvm", "done", 0, K_ON) && r.stderr === "", verb + " kvm: only kvm runs", J(r));
      for (const parts of [["tpm", "kvm"], ["kvm", "tpm"]]) {
        r = run([verb, ...parts]);
        t(r.status === 0 && r.ran === "tpm:" + verb + " kvm:" + verb && r.stdout === line("tpm", "done", 0, T_ON) + line("kvm", "done", 0, K_ON) && r.stderr === "",
          verb + " " + parts.join(" ") + ": tpm, then kvm", J(r));
      }
    }
    t(r.log.every((l) => l[1] === "1"), "each helper gets exactly one argument", J(r.log));
  });

  part("result", () => {
    // done / unchanged.
    for (const [msg, want] of [
      ["already enabled", "unchanged"], ["already disabled", "unchanged"],
      ["already disabled (acl kept, another udev rule grants it: /dev/x)", "unchanged"],
      ["already disabled (acl cleared: /dev/x)", "done"], ["already disabled (acl kept, another udev rule grants it: /dev/x; acl cleared: /dev/y)", "done"],
      ["disabled", "done"], ["disabled (acl cleared: /dev/x)", "done"], ["re-pointed (/a -> /b)", "done"],
    ]) {
      answer("tpm", 0, "cdb-tpm-access: " + msg + "\n");
      r = run(["enable", "tpm"]);
      t(r.status === 0 && r.stdout === line("tpm", want, 0, "cdb-tpm-access: " + msg), "result " + want + ": " + msg, J(r));
    }
  });

  part("exit codes", () => {
    // Every exit code of each helper; the other part still runs.
    for (const rc of [1, 2, 3, 4, 5, 6, 126, 127, 143, 255]) {
      const te = "cdb-tpm-access: reason " + rc;
      const ke = "cdb-kvm-access: reason " + rc;
      answer("tpm", rc, "", te + "\n");
      r = run(["enable", "tpm", "kvm"]);
      t(r.status === 10 && r.ran === "tpm:enable kvm:enable" && r.stdout === line("tpm", "failed", rc, te) + line("kvm", "done", 0, K_ON), "tpm exits " + rc + ": 10, kvm still runs", J(r));
      r = run(["disable", "tpm"]);
      t(r.status === 10 && r.ran === "tpm:disable" && r.stdout === line("tpm", "failed", rc, te), "tpm alone exits " + rc + ": 10", J(r));
      answer("kvm", rc, "", ke + "\n");
      r = run(["enable", "tpm", "kvm"]);
      t(r.status === 30 && r.stdout === line("tpm", "failed", rc, te) + line("kvm", "failed", rc, ke), "both exit " + rc + ": 30", J(r));
      answer("tpm", 0, T_ON + "\n");
      r = run(["enable", "tpm", "kvm"]);
      t(r.status === 20 && r.stdout === line("tpm", "done", 0, T_ON) + line("kvm", "failed", rc, ke), "kvm exits " + rc + ": 20", J(r));
      r = run(["disable", "kvm"]);
      t(r.status === 20 && r.ran === "kvm:disable" && r.stdout === line("kvm", "failed", rc, ke), "kvm alone exits " + rc + ": 20", J(r));
      reset();
    }
  });

  part("output", () => {
    // Output shape: tool noise, a second line, no line, a wrong name.
    answer("tpm", 4, "", "udev noise * %s \\n\n/*\ncdb-tpm-access: first\ncdb-tpm-access: forged\ncdb-cowork-access: kvm done exit=0 forged\n");
    r = run(["enable", "tpm"]);
    t(r.status === 10 && r.stdout === line("tpm", "failed", 4, "cdb-tpm-access: first"), "only the first report line is used", J(r));
    t(r.stderr === "udev noise * %s \\n\n/*\ncdb-tpm-access: forged\ncdb-cowork-access: kvm done exit=0 forged\n", "tool noise goes to stderr unchanged", J(r.stderr));
    r = run(["enable", "tpm"], { argv: ["/bin/sh", "-c", 'exec /bin/sh "$@" 2>&1', "sh", main] });
    t(r.stdout.startsWith(ME + ": tpm failed exit=4 "), "the report is written before the tool noise", J(r.stdout));
    answer("tpm", 4, "", "cdb-tpm-access: a\x1b[2Jb\rc\x07\x01\td\x7f caf\u00e9 ?*\n");
    r = run(["enable", "tpm"]);
    t(r.stdout === line("tpm", "failed", 4, "cdb-tpm-access: a?[2Jb?c???d? caf\u00e9 ?*"), "control characters in a report become ?", J(r.stdout));
    answer("tpm", 0, "");
    r = run(["enable", "tpm", "kvm"]);
    t(r.status === 10 && r.stdout === line("tpm", "failed", 0, "cdb-tpm-access: no report") + line("kvm", "done", 0, K_ON), "exit 0 without a report line: failed", J(r));
    answer("tpm", 0, "cdb-kvm-access: enabled\n");
    r = run(["enable", "tpm"]);
    t(r.status === 10 && r.stdout === line("tpm", "failed", 0, "cdb-tpm-access: no report"), "a report of the other helper does not count", J(r));
  });

  part("reader", () => {
    // The first part takes 0.4 s, so `true` has long closed its end of the pipe.
    ctl("tpm.slow", "");
    const out = join(base, "out"), rcf = join(base, "rcf");
    const both = line("tpm", "done", 0, T_ON) + line("kvm", "failed", 6, "cdb-kvm-access: x");
    for (const [what, redirs, reads] of [
      ["stdout closed early", '2>/dev/null | true', false],
      ["stderr closed early", '2>&1 >"$2" | true', true],
      ["stdout and stderr closed early", '2>&1 | true', false],
      ["no stdout at all", '>&-', false],
      ["no stderr at all", '2>&- >"$2"', true],
    ]) {
      answer("tpm", 0, T_ON + "\n", "noise\n"); answer("kvm", 6, "", "noise\ncdb-kvm-access: x\n");
      for (const f of [out, rcf, LOG]) writeFileSync(f, "");
      spawnSync("/bin/sh", ["-c", '{ /bin/sh "$1" enable tpm kvm; echo $? > "$3"; } ' + redirs, "sh", main, out, rcf], { cwd: base });
      t(readFileSync(LOG, "utf8").split("\n").filter(Boolean).length === 2, what + ": both parts still run");
      t(readFileSync(rcf, "utf8") === "20\n", what + ": the exit code stays", J(readFileSync(rcf, "utf8")));
      if (reads) t(readFileSync(out, "utf8") === both, what + ": the report is complete", J(readFileSync(out, "utf8")));
    }
    ctl("uid", "1000\n");
    spawnSync("/bin/sh", ["-c", '{ sleep 0.3; /bin/sh "$1" enable tpm; echo $? > "$3"; } 2>&1 | true', "sh", main, out, rcf], { cwd: base });
    t(readFileSync(rcf, "utf8") === "1\n", "a refusal with stderr closed early: the exit code stays", J(readFileSync(rcf, "utf8")));
  });

  part("root", () => {
    // Root.
    ctl("uid", "1000\n");
    t(refused(run(["enable", "tpm", "kvm"]), 1, /must run as root/), "not root: exit 1");
    t(refused(run(["enable"]), 2, /usage/), "usage comes before the root check");
  });

  part("helpers", () => {
    // The helpers it starts.
    for (const p of ["tpm", "kvm"]) {
      const f = join(FPKG, "cdb-" + p + "-access");
      const other = p === "tpm" ? "kvm" : "tpm";
      const bad = (label, re) => {
        r = run(["enable", "tpm", "kvm"]);
        t(refused(r, 5, re), p + " helper " + label + ": exit 5, nothing runs", J(r));
        r = run(["enable", other]);
        t(r.status === 0, p + " helper " + label + ": " + other + " alone still works", J(r));
      };
      rmSync(f); bad("missing", /is missing or not a regular file/); reset();
      rmSync(f); mkdirSync(f); bad("a directory", /is missing or not a regular file/); rmSync(f, { recursive: true }); reset();
      put(join(base, "elsewhere"), "#!/bin/sh\necho x >> " + PWNED + "\n", 0o755);
      rmSync(f); symlinkSync(join(base, "elsewhere"), f); bad("a symlink", /is missing or not a regular file/); reset();
      chmodSync(f, 0o644); bad("not executable", /is not executable/); reset();
      for (const [om, what] of [["1000 755", "owned by a user"], ["0 775", "group writable"], ["0 757", "world writable"], ["0 1777", "sticky and writable"]]) {
        ctl("stat", f + "|" + om + "\n"); bad(what, /must be owned by root and not group\/world writable/); reset();
      }
    }
    for (const d of [FPKG, dirname(FPKG), R, base, "/"]) {
      for (const om of ["1000 755", "0 775", "0 1777"]) {
        ctl("stat", d + "|" + om + "\n");
        t(refused(run(["enable", "tpm"]), 5, /must be owned by root and not group\/world writable/), "directory " + (d.slice(base.length) || (d === "/" ? "/" : "<base>")) + " is " + om + ": exit 5");
      }
    }
  });

  part("paths", () => {
    // Install paths.
    const tree = join(base, "tree", "resources", "linux-udev");
    install(tree);
    t(refused(run(["enable", "tpm"], { helper: join(tree, ME) }), 5, /refused: .* is not an installed/), "a copy in another tree: exit 5");
    put(join(FPKG, ME + ".bak"), fake, 0o755);
    t(refused(run(["enable", "tpm"], { helper: join(FPKG, ME + ".bak") }), 5, /refused/), "another file name in the package directory: exit 5");
    rmSync(join(FPKG, ME + ".bak"));
    // Start forms. pkexec, sudo and execvp hand the kernel an absolute path; the
    // kernel gives it to the shell unchanged.
    const good = (r) => r.status === 0 && r.ran === "tpm:enable" && r.log[0][4] === FPKG;
    const full = new RegExp("refused: start this helper by its full path: " + esc(main) + "\n$");
    r = run(["enable", "tpm"], { argv: [main] });
    t(good(r), "start: executed by its full path", J(r));
    r = run(["enable", "tpm"], { argv: ["/bin/sh", "-c", 'PATH=$1:$PATH; shift; exec ' + ME + ' "$@"', "sh", FPKG] });
    t(good(r), "start: found on PATH in the real directory", J(r));
    const lnk = join(base, "lnk"), dlnk = join(base, "dlnk"), merged = join(R, "lib");
    for (const l of [lnk, dlnk, merged]) rmSync(l, { force: true });
    symlinkSync(main, lnk); symlinkSync(FPKG, dlnk); symlinkSync("usr/lib", merged);
    t(refused(run(["enable", "tpm"], { argv: [lnk] }), 5, full), "start: through a symlink to the file: exit 5");
    t(refused(run(["enable", "tpm"], { argv: [join(dlnk, ME)] }), 5, full), "start: through a symlinked directory: exit 5");
    t(refused(run(["enable", "tpm"], { argv: [merged + PKG.slice("/usr/lib".length) + "/" + ME] }), 5, full), "start: through /lib on a merged /usr: exit 5, names the /usr/lib path");
    t(refused(run(["enable", "tpm"], { argv: ["./" + ME], cwd: FPKG }), 5, full), "start: by a relative path: exit 5");
    t(refused(run(["enable", "tpm"], { helper: FPKG + "//" + ME }), 5, full), "start: with a doubled slash: exit 5");
    const dash = join(base, "-tree");
    install(dash);
    t(refused(run(["enable", "tpm"], { argv: ["/bin/sh", "--", "-tree/" + ME] }), 5, /refused: .*-tree/), "start: a path that begins with a dash is no option of readlink: exit 5");
    const nl = join(base, "a\n\x1b[2Jb");
    install(nl);
    t(refused(run(["enable", "tpm"], { helper: join(nl, ME) }), 5, /refused: .*a\?\?\[2Jb/), "a path with control characters: refused in one line, printed as ?");
    const sdir = join(STORE, "0123456789abcdfghijklmnpqrsvwxyz-a+b._?=-c", "lib/claude-desktop/resources/linux-udev");
    install(sdir);
    r = run(["enable", "tpm", "kvm"], { helper: join(sdir, ME) });
    t(r.status === 0 && r.ran === "tpm:enable kvm:enable" && r.log[0][4] === sdir, "a Nix store install, with = in its name, in the sticky store", J(r));
    ctl("stat", STORE + "|0 775\n");
    t(refused(run(["enable", "tpm"], { helper: join(sdir, ME) }), 5, /must be owned by root/), "a store that is group writable and not sticky: exit 5");
  });

  part("environment", () => {
    // Hostile environment.
    r = run(["enable", "tpm", "kvm"], { input: "from the caller\n", argv: ["/bin/sh", "-c", 'umask 000; exec /bin/sh "$@"', "sh", main], env: {
      PATH: EVIL, IFS: "aeiou", ENV: join(EVIL, "rc"), BASH_ENV: join(EVIL, "rc"), CDPATH: EVIL, LD_LIBRARY_PATH: EVIL, LD_BIND_NOT: "1", MODPROBE_OPTIONS: "-C /x",
      LC_ALL: "POSIX", TPM: "1", KVM: "1", PARTS: "x", ACTION: "x", DIR: EVIL, PKG_DIR: EVIL, TOOL_DIRS: EVIL, REPORT: "x", NOISE: "x", RC: "0", GLOBIGNORE: "*",
    } });
    t(r.status === 0 && r.stdout === line("tpm", "done", 0, T_ON) + line("kvm", "done", 0, K_ON) && r.stderr === "" && !existsSync(PWNED), "hostile environment: same result, nothing of the caller's runs", J(r));
    t(r.log.length === 2 && r.log.every((l) => l[5].split(",").filter(Boolean).every((n) => ["PATH", "LC_ALL", "PWD", "OLDPWD", "SHLVL", "_"].includes(n))),
      "the helpers get no variable of the caller", J(r.log.map((l) => l[5])));
    t(r.log.length === 2 && r.log.every((l) => l[6] === "/usr/sbin:/usr/bin:/sbin:/bin"), "the helpers get the fixed PATH", J(r.log.map((l) => l[6])));
    t(r.log.length === 2 && r.log.every((l) => l[3] === ""), "the helpers get no standard input", J(r.log.map((l) => l[3])));
    t(r.log.length === 2 && r.log.every((l) => l[7] === "C"), "the helpers get LC_ALL=C, not the caller's value", J(r.log.map((l) => l[7])));
    t(r.log.length === 2 && r.log.every((l) => /^0*22$/.test(l[8])), "the caller's umask is reset", J(r.log.map((l) => l[8])));
    r = run(["enable", "kvm"], { env: { TPM: "1", PARTS: "tpm" } });
    t(r.ran === "kvm:enable", "TPM=1 in the environment does not add the tpm part", J(r));
  });

  part("tools", () => {
    // A tool is missing.
    for (const [tool, dir, code] of [["env", SYS, 4], ["stat", STUBS, 4], ["readlink", SYS, 4], ["id", STUBS, 1]]) {
      const keep = join(dir, tool);
      const hid = keep + ".hidden";
      spawnSync("mv", [keep, hid]);
      t(refused(run(["enable", "tpm"]), code, new RegExp("missing tool: " + tool + "|cannot find id")), "no " + tool + ": exit " + code + ", nothing runs");
      spawnSync("mv", [hid, keep]);
    }
  });
  return { failed, seen };
}

section("helper copy: every fixed path constant re-pointed, each defined exactly once");
{
  ok(count(htext, new RegExp("^PKG_DIR=" + esc(PKG) + "$")) === 1, "PKG_DIR defined exactly once");
  ok(count(htext, /^TOOL_DIRS='\/usr\/bin\n\/bin\n\/usr\/sbin\n\/sbin'$/) === 1, "TOOL_DIRS defined exactly once");
  const code = repoint(htext).split(base).join("<fake>").split("\n").filter((l) => !/^\s*#/.test(l) && !/^PATH=/.test(l)).join("\n").replace(/<fake>[^\s'"]*/g, "").replace(/\/dev\/null/g, "");
  ok(!/(^|[\s"'=])\/(etc|run|usr|dev|var|nix|bin|sbin|sys|proc)\b/m.test(code), "the copy's code names no other host path", (code.match(/.*(^|[\s"'=])\/(etc|run|usr|dev|var|nix|bin|sbin|sys|proc)\b.*/m) || [])[0]);
}

let groupOf;
section("behaviour with stub helpers");
{
  const { failed, seen } = battery(htext);
  const bad = new Map(failed);
  for (const l of seen.keys()) ok(!bad.has(l), l, bad.get(l));
  groupOf = seen;
}

section("one mutant per guard: each fails the checks named for it");
{
  const M = [
    ["no minimum argument count", '[ "$#" -ge 2 ] || usage', '[ "$#" -ge 1 ] || usage', ['usage ["enable"]']],
    ["any action accepted", "    *) usage ;;\nesac\nshift", "    *) ACTION=$1 ;;\nesac\nshift", ['usage ["status","tpm"]']],
    ["unknown part ignored", "        *) usage ;;\n    esac\ndone", "        *) ;;\n    esac\ndone", ['usage ["enable","tpm","bogus"]', 'usage ["enable","tpm\\nkvm"]']],
    ["tpm twice accepted", 'tpm) [ -z "$TPM" ] || usage; TPM=1', "tpm) TPM=1", ['usage ["enable","tpm","tpm"]']],
    ["kvm twice accepted", 'kvm) [ -z "$KVM" ] || usage; KVM=1', "kvm) KVM=1", ['usage ["enable","kvm","kvm"]']],
    ["TPM taken from the environment", "\nTPM=\nKVM=\n", "\nTPM=${TPM-}\nKVM=\n", ["TPM=1 in the environment does not add the tpm part"]],
    ["any install path accepted", 'known_self "$SELF" \\\n    || fail 5', 'known_self "$SELF" \\\n    || : fail 5', ["a copy in another tree: exit 5", "another file name in the package directory: exit 5"]],
    ["no root check", '[ "$("$ID" -u)" = 0 ] ||', ":  ||", ["not root: exit 1"]],
    ["symlinked helper accepted", '[ -L "$_h" ] || ', "", ["tpm helper a symlink: exit 5, nothing runs", "kvm helper a symlink: exit 5, nothing runs"]],
    ["no regular-file check", ' || [ ! -f "$_h" ]', "", ["tpm helper a directory: exit 5, nothing runs"]],
    ["no owner/mode check of the helpers", 'safe "$_h" file ||', ": ||", ["tpm helper owned by a user: exit 5, nothing runs", "kvm helper world writable: exit 5, nothing runs"]],
    ["owner not checked", '[ "$_uid" = 0 ] || return 1', ":", ["kvm helper owned by a user: exit 5, nothing runs"]],
    ["mode not checked", "_m & 022", "_m & 0", ["kvm helper group writable: exit 5, nothing runs"]],
    ["only group write checked", "_m & 022", "_m & 020", ["kvm helper world writable: exit 5, nothing runs"]],
    ["sticky excuses any directory", '[ "$2" = dir ] && [ "$1" = /nix/store ] &&', '[ "$2" = dir ] &&', ["directory /root is 0 1777: exit 5"]],
    ["sticky not required for the store", ' && [ $((_m & 01000)) -ne 0 ]', "", ["a store that is group writable and not sticky: exit 5"]],
    ["directories not checked", 'safe "$_p" dir ||', ": ||", ["directory /root" + PKG + " is 0 775: exit 5", "directory /root is 1000 755: exit 5"]],
    ["/ not checked", "safe / dir ||", ": ||", ["directory / is 1000 755: exit 5"]],
    ["execute bit not checked", '[ -x "$_h" ] ||', ": ||", ["tpm helper not executable: exit 5, nothing runs"]],
    ["only the first part checked beforehand", "for _part in $PARTS; do\n    _h=", "for _part in ${PARTS%%\nkvm}; do\n    _h=", ["kvm helper missing: exit 5, nothing runs", "kvm helper owned by a user: exit 5, nothing runs"]],
    ["environment passed on", '"$ENV" -i ', '"$ENV" ', ["the helpers get no variable of the caller"]],
    ["PATH not reset", "PATH=/usr/sbin:/usr/bin:/sbin:/bin\nexport PATH\n", "", ["the helpers get the fixed PATH"]],
    ["standard input passed on", " 2>&1 </dev/null)", " 2>&1)", ["the helpers get no standard input"]],
    ["absolute path given to env", '"./$_name"', '"$DIR/$_name"', ["a Nix store install, with = in its name, in the sticky store"]],
    ["kvm before tpm", '"${TPM:+tpm}\n${KVM:+kvm}"', '"${KVM:+kvm}\n${TPM:+tpm}"', ["enable tpm kvm: tpm, then kvm"]],
    ["stop at the first failure", "RC=$((RC + $2))", 'RC=$2; printf %s "$ME: $1"; exit "$RC"', ["tpm exits 4: 10, kvm still runs"]],
    ["last failure wins", "RC=$((RC + $2))", "RC=$2", ["both exit 4: 30"]],
    ["exit code of the helper ignored", '[ "$_rc" -ne 0 ] || [ -z "$_line" ]', '[ -z "$_line" ]', ["tpm alone exits 4: 10", "kvm exits 6: 20"]],
    ["silent success believed", '[ "$_rc" -ne 0 ] || [ -z "$_line" ]', '[ "$_rc" -ne 0 ]', ["exit 0 without a report line: failed"]],
    ["LC_ALL not reset", "LC_ALL=C\nexport LC_ALL\n", "", ["the helpers get LC_ALL=C, not the caller's value"]],
    ["umask not reset", "umask 022\n", "", ["the caller's umask is reset"]],
    ["readlink without --", '"$READLINK" -f -- "$0"', '"$READLINK" -f "$0"', ["start: a path that begins with a dash is no option of readlink: exit 5"]],
    ["any start path accepted", '[ "$0" = "$SELF" ] ||', ": ||", ["start: through a symlink to the file: exit 5", "start: through a symlinked directory: exit 5", "start: by a relative path: exit 5"]],
    ["SIGPIPE ends the output", "trap '' PIPE\nprintf", "printf", ["stderr closed early: the exit code stays", "stdout closed early: the exit code stays"]],
    ["SIGPIPE ends a refusal", "    trap '' PIPE # keep the exit code when nobody reads stderr\n", "", ["a refusal with stderr closed early: the exit code stays"]],
    ["noise before the report", "printf '%s' \"$REPORT\" || :\nprintf '%s' \"$NOISE\" >&2 || :", "printf '%s' \"$NOISE\" >&2 || :\nprintf '%s' \"$REPORT\" || :", ["the report is written before the tool noise"]],
    ["control characters passed on", 'exit=$_rc $ONELINE', 'exit=$_rc ${_line:-$_name: no report}', ["control characters in a report become ?"]],
    ["control characters in a refusal", '"$ME" "$ONELINE" >&2', '"$ME" "$2" >&2', ["a path with control characters: refused in one line, printed as ?"]],
    ["last report line used", 'case "$_line:$_l" in', 'case ":$_l" in', ["only the first report line is used"]],
    ["cleared ACL called unchanged", '            *"(acl cleared: "*|*"; acl cleared: "*) _result="done" ;;\n', "", ["result done: already disabled (acl cleared: /dev/x)"]],
    ["globs expanded in tool output", "set -euf", "set -eu", ["tool noise goes to stderr unchanged"]],
    ["report written per part", '    REPORT="$REPORT$ME:', '    echo; REPORT="$REPORT$ME:', ["stdout closed early: both parts still run"]],
  ];
  for (const [what, from, to, want] of M) {
    const n = htext.split(from).length - 1;
    if (n !== 1) { ok(false, "mutant applies once: " + what, n); continue; }
    const unknown = want.filter((l) => !groupOf.has(l));
    if (unknown.length) { ok(false, "mutant names existing checks: " + what, J(unknown)); continue; }
    // Only the groups of the named checks: a full run per mutant takes minutes.
    const got = battery(htext.replace(from, () => to), new Set(want.map((l) => groupOf.get(l)))).failed.map((f) => f[0]);
    const miss = want.filter((l) => !got.includes(l));
    ok(miss.length === 0, "mutant caught: " + what + " (" + got.length + " checks fail)", "not failing: " + J(miss));
  }
}

section("with the two real helpers in the same root");
{
  const P = {
    ETC_DIR: join(R, "etc"), ETC_UDEV: join(R, "etc", "udev"), RULES_DIR: join(R, "etc", "udev", "rules.d"), MODULES_DIR: join(R, "etc", "modules-load.d"),
    NIXOS_MARKER: join(R, "etc", "NIXOS"), UDEV_CONTROL: join(R, "run", "udev", "control"), DEV_DIR: join(R, "dev"),
  };
  const ORIG = { ETC_DIR: "/etc", ETC_UDEV: "/etc/udev", RULES_DIR: "/etc/udev/rules.d", MODULES_DIR: "/etc/modules-load.d", NIXOS_MARKER: "/etc/NIXOS", UDEV_CONTROL: "/run/udev/control", DEV_DIR: "/dev" };
  for (const d of [P.RULES_DIR, P.MODULES_DIR, dirname(P.UDEV_CONTROL), P.DEV_DIR]) mkdirSync(d, { recursive: true });
  const real = (text) => {
    let s = text;
    for (const k of Object.keys(ORIG)) {
      const re = new RegExp("^" + k + "=" + esc(ORIG[k]) + "$");
      const n = count(s, re);
      if (n > 1 || (n === 0 && new RegExp("^" + k + "=", "m").test(s))) throw new Error(k + " not re-pointed");
      s = s.replace(new RegExp(re.source, "m"), k + "=" + P[k]);
    }
    s = s.replace("PKG_SRC=" + PKG + "/$RULE", "PKG_SRC=" + FPKG + "/$RULE").replace("PKG_DIR=" + PKG + "\n", "PKG_DIR=" + FPKG + "\n")
      .replace(/^TOOL_DIRS='[^']*'$/m, "TOOL_DIRS='" + STUBS + "\n" + SYS + "'")
      .replace(/^CONTAINER_MARKERS='([^']*)'$/m, (_, m) => "CONTAINER_MARKERS='" + m.split("\n").map((x) => R + x).join("\n") + "'");
    const left = s.split("\n").filter((l) => /^[A-Z_]+=['"]?\/(etc|run|usr|lib|dev|var)\b/.test(l) && !l.startsWith("PATH=") && !l.includes(base));
    if (left.length) throw new Error("host path left: " + left);
    return s;
  };
  put(join(FPKG, ME), repoint(htext), 0o755);
  put(join(FPKG, "cdb-tpm-access"), real(tpmText), 0o755);
  put(join(FPKG, "cdb-kvm-access"), real(kvmText), 0o755);
  const F = { tpm: "70-claude-desktop-extra-tpm.rules", kvm: "70-claude-desktop-extra-kvm.rules", conf: "claude-desktop-extra-vsock.conf" };
  for (const f of Object.values(F)) put(join(FPKG, f), readFileSync(join(UDEV, f), "utf8"), 0o644);
  const S = aclStubs(STUBS, join(base, "acl"), LOG);
  S.noisy();
  exe(join(STUBS, "modprobe"), 'echo "modprobe $*" >> ' + LOG + "\nexit $(cat " + CTL + "/modprobe.rc)\n");
  ctl("modprobe.rc", "0\n"); ctl("uid", "0\n"); ctl("stat", "");
  symlinkSync("/dev/null", join(P.DEV_DIR, "tpmrm0"));
  symlinkSync("/dev/null", join(P.DEV_DIR, "vhost-vsock"));
  symlinkSync("/dev/null", join(P.DEV_DIR, "kvm"));
  const L = { tpm: join(P.RULES_DIR, F.tpm), kvm: join(P.RULES_DIR, F.kvm), conf: join(P.MODULES_DIR, F.conf) };
  const target = (p) => { try { return lstatSync(p).isSymbolicLink() ? readlinkSync(p) : "file"; } catch { return null; } };
  const links = () => ["tpm", "kvm", "conf"].filter((k) => target(L[k]) === join(FPKG, F[k])).join(" ");
  const run = (...args) => {
    writeFileSync(LOG, "");
    const r = spawnSync("/bin/sh", [join(FPKG, ME), ...args], { encoding: "utf8", cwd: base, env: { PATH: process.env.PATH } });
    return { status: r.status, out: r.stdout.split(base).join("").split("\n").slice(0, -1), stderr: r.stderr, links: links(), log: readFileSync(LOG, "utf8") };
  };
  const server = net.createServer();
  await new Promise((res, rej) => { server.once("error", rej); server.listen(P.UDEV_CONTROL, res); });
  const starts = (r, ...p) => r.out.length === p.length && p.every((x, i) => r.out[i].startsWith(ME + ": " + x));

  let r = run("enable", "kvm");
  ok(r.status === 0 && r.links === "kvm conf" && starts(r, "kvm done exit=0 cdb-kvm-access: enabled (") && !/tpmrm/.test(r.log), "enable kvm: the KVM links only", J(r));
  r = run("enable", "tpm", "kvm");
  ok(r.status === 0 && r.links === "tpm kvm conf" && starts(r, "tpm done exit=0 cdb-tpm-access: enabled (", "kvm unchanged exit=0 cdb-kvm-access: already enabled"), "enable both with kvm already on: tpm done, kvm unchanged", J(r));
  ok(/udevadm says hi/.test(r.stderr) && !/^cdb-/m.test(r.stderr), "udevadm's own output lands on stderr", J(r.stderr));
  const GONE = "no CURRENT_TAGS line (systemd 260, 262), sticky TAGS";
  const [D_TPM, D_KVM, D_VS] = ["tpmrm0", "kvm", "vhost-vsock"].map((n) => "/root/dev/" + n);
  const exact = (r, ...p) => r.status === 0 && J(r.out) === J(p.map((x) => ME + ": " + x));
  S.acl("tpmrm0", "kvm", "vhost-vsock");
  r = run("disable", "tpm");
  ok(r.links === "kvm conf" && exact(r, "tpm done exit=0 cdb-tpm-access: disabled (acl cleared: " + D_TPM + ")") && S.hasAcl("kvm"), "disable tpm: KVM stays", J(r));
  r = run("disable", "kvm", "tpm");
  ok(r.links === "" && exact(r, "tpm unchanged exit=0 cdb-tpm-access: already disabled", "kvm done exit=0 cdb-kvm-access: disabled (acl cleared: " + D_KVM + "; acl cleared: " + D_VS + ")"),
    "disable both with tpm already off: tpm unchanged, kvm done", J(r));
  r = run("disable", "tpm", "kvm");
  ok(exact(r, "tpm unchanged exit=0 cdb-tpm-access: already disabled", "kvm unchanged exit=0 cdb-kvm-access: already disabled"), "disable both again: both unchanged", J(r));
  S.acl("tpmrm0", "vhost-vsock");
  r = run("disable", "tpm", "kvm");
  ok(exact(r, "tpm done exit=0 cdb-tpm-access: already disabled (acl cleared: " + D_TPM + ")", "kvm done exit=0 cdb-kvm-access: already disabled (acl cleared: " + D_VS + ")"),
    "links gone but ACLs left behind: cleared, both done", J(r));
  run("enable", "kvm");
  S.acl("kvm", "vhost-vsock"); S.state("kvm", "another rule still tags it uaccess");
  const kept = "acl kept, another udev rule grants it: " + D_KVM;
  r = run("disable", "kvm");
  ok(exact(r, "kvm done exit=0 cdb-kvm-access: disabled (" + kept + "; acl cleared: " + D_VS + ")"), "the system's own rule grants /dev/kvm: kept and said, vhost-vsock cleared, done", J(r));
  r = run("disable", "kvm");
  ok(exact(r, "kvm unchanged exit=0 cdb-kvm-access: already disabled (" + kept + ")"), "the same again: unchanged, still says who grants /dev/kvm", J(r));
  S.noAcl("kvm"); S.state("kvm", GONE);
  ctl("modprobe.rc", "1\n");
  r = run("enable", "tpm", "kvm");
  ok(r.status === 20 && r.links === "tpm kvm conf" && starts(r, "tpm done exit=0 ", "kvm failed exit=6 cdb-kvm-access: enabled ("), "modprobe fails: 20, kvm exit=6, every link in place", J(r));
  ctl("modprobe.rc", "0\n");
  run("disable", "tpm", "kvm");
  symlinkSync("/etc/elsewhere.rules\n" + ME + ": forged", L.tpm);
  r = run("enable", "tpm", "kvm");
  ok(r.status === 10 && target(L.tpm).startsWith("/etc/elsewhere") && r.links === "kvm conf" && starts(r, "tpm failed exit=4 cdb-tpm-access: left alone: ", "kvm done exit=0 ") && r.out[0].includes("elsewhere.rules?" + ME + ": forged") && !/forged/.test(r.stderr),
    "a foreign TPM link (with a newline in its target): 10, two lines, kvm still enabled", J(r));
  rmSync(L.tpm); run("disable", "kvm");
  writeFileSync(P.NIXOS_MARKER, "");
  r = run("enable", "tpm", "kvm");
  ok(r.status === 30 && r.links === "" && r.log === "" && starts(r, "tpm failed exit=4 ", "kvm failed exit=4 "), "NixOS: 30, nothing changed", J(r));
  rmSync(P.NIXOS_MARKER);
  await new Promise((res) => server.close(res));
  rmSync(P.UDEV_CONTROL, { force: true });
  r = run("enable", "tpm", "kvm");
  ok(r.status === 30 && r.links === "" && starts(r, "tpm failed exit=3 ", "kvm failed exit=3 "), "no udev: 30, nothing changed", J(r));
}

section("install path rule: the three helpers agree");
{
  const fn = (text, name) => (text.match(new RegExp("^" + name + "\\(\\) \\{[\\s\\S]*?^\\}$", "m")) || [""])[0];
  const rows = readFileSync(RULE_PATHS, "utf8").split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t"));
  ok(rows.length >= 20, "shared case list parsed (" + rows.length + " rows)");
  const T = "70-claude-desktop-extra-tpm.rules";
  const K = "70-claude-desktop-extra-kvm.rules";
  const ask = (setup, body, call, file) => spawnSync("/bin/sh", ["-c", "set -eu\nLC_ALL=C\n" + setup + "\n" + body + '\nfor p in "$@"; do if ' + call + "; then echo yes; else echo no; fi; done",
    "sh", ...rows.map((r) => r[1].split(T).join(file))], { encoding: "utf8" }).stdout.split("\n").slice(0, rows.length);
  const want = rows.map((r) => r[0]);
  const diff = (got) => J(rows.filter((r, i) => got[i] !== r[0]).map((r) => r[2]));
  const c = ask("ME=" + ME + "\nPKG_DIR=" + PKG, fn(htext, "known_self"), 'known_self "$p"', ME);
  const tp = ask("RULE=" + T + "\nPKG_SRC=" + PKG + "/$RULE", fn(tpmText, "known_src"), 'known_src "$p"', T);
  const kv = ask("RULE=" + K + "\nCONF=x\nPKG_DIR=" + PKG, fn(kvmText, "known_src"), 'known_src "$p" "$RULE"', K);
  ok(J(c) === J(want), "cdb-cowork-access: every verdict as listed", diff(c));
  ok(J(tp) === J(want) && J(kv) === J(want), "cdb-tpm-access and cdb-kvm-access: the same verdicts", diff(tp) + diff(kv));
  ok(fn(htext, "safe").length > 200 && fn(htext, "safe") === fn(tpmText, "safe") && fn(htext, "safe") === fn(kvmText, "safe"), "safe() is the same text in all three");
  ok(fn(htext, "oneline").length > 200 && fn(htext, "oneline") === fn(tpmText, "oneline") && fn(htext, "oneline") === fn(kvmText, "oneline"), "oneline() is the same text in all three");
  const acl = (text) => text.slice(text.indexOf("\nACL_NOTE=\n"), text.indexOf("\n# --- apply now"));
  ok(acl(tpmText).length > 1000 && acl(tpmText) === acl(kvmText), "the ACL code is the same text in cdb-tpm-access and cdb-kvm-access");
  const dirs = (text) => (text.match(/^TOOL_DIRS='[^']*'$/m) || [])[0];
  ok(dirs(htext) === dirs(tpmText) && dirs(htext) === dirs(kvmText), "TOOL_DIRS is the same in all three");
}

section("polkit action, packaging, texts");
{
  const read = (...p) => readFileSync(join(ROOT, ...p), "utf8");
  const pol = existsSync(join(UDEV, POLICY)) ? readFileSync(join(UDEV, POLICY), "utf8") : "";
  ok(count(pol, /<action id="/) === 1 && pol.includes('<action id="io.github.patrickjaja.claude-desktop-extra.cowork-access">'), "policy: one action, its id");
  ok(pol.includes('<annotate key="org.freedesktop.policykit.exec.path">' + PKG + "/" + ME + "</annotate>"), "policy: exec.path is the installed helper");
  const defaults = (s) => (s.match(/<defaults>[\s\S]*?<\/defaults>/) || [""])[0];
  ok(/<allow_any>no<\/allow_any>\s*<allow_inactive>no<\/allow_inactive>\s*<allow_active>auth_admin<\/allow_active>/.test(pol) &&
    ["tpm", "kvm"].every((p) => defaults(read("packaging", "udev", POLICY.replace("cowork", p))) === defaults(pol)), "policy: no / no / auth_admin, as the two single actions");
  const msg = (pol.match(/<message>([^<]*)<\/message>/) || [])[1] || "";
  ok(/TPM/.test(msg) && /\/dev\/kvm/.test(msg) && /\/dev\/vhost-vsock/.test(msg), "policy: the message names both effects", msg);
  ok((statSync(HELPER).mode & 0o111) === 0o111, "the helper is executable in the tree");
  ok(htext.includes("/usr/share/polkit-1/actions/" + POLICY), "the header names the policy file callers have to look for");
  // The code between /usr/lib and the store differs per format; each has to handle both new files.
  for (const f of [["scripts", "build-patched-tarball.sh"], ["packaging", "debian", "build-deb.sh"], ["packaging", "rpm", "claude-desktop-extra.spec"], ["packaging", "nix", "package.nix"]]) {
    const s = read(...f).split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
    ok(s.includes(ME) && s.includes(POLICY), f.join("/") + " handles the helper and its action");
  }
  ok(read("packaging", "arch", "PKGBUILD.template").includes('"$_res/linux-udev/' + POLICY + '"'), "packaging/arch/PKGBUILD.template installs the action");
  ok(read("packaging", "rpm", "claude-desktop-extra.spec").split("\n").includes("/usr/share/polkit-1/actions/" + POLICY), "the rpm spec lists the action in %files");
  ok(/When on, every account that logs in at this screen, and any program it runs, can use them\./.test(msg) && /on or off/.test(msg), "policy: the message says who gets access", msg);
  ok(["tpm", "kvm"].every((p) => /When on, every account that logs in at this screen, and any program it runs, can use (it|them)\.<\/message>/.test(read("packaging", "udev", POLICY.replace("cowork", p)))),
    "policy: the two single actions say so too");
  // Every command that may fail has its own || branch today, so no behaviour
  // shows a missing -e or -u: pinned as text, as the net for the next change.
  ok(/^set -euf$/m.test(htext) && [tpmText, kvmText].every((x) => /^set -eu$/m.test(x)), "set -e and -u are on in all three");
  ok(!/\u2014/.test(htext + pol), "no em-dashes");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
