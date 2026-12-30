#!/usr/bin/env node
/*
 * test-cu-status-main.mjs - main-process tests for the Computer Use status block
 * (Settings -> Extra -> Cowork (Linux) and Computer Use): the
 * cdb-cu-status:* ipcMain handlers in js/extra_settings_main.js, their
 * cuStatus* wrappers in js/extra_settings_bridge.js, and the unprivileged
 * refusals of the root helper they run (packaging/udev/cdb-tpm-access).
 *
 * What can break a user here:
 *   - an "OK" the app did not observe (the whole point of the page);
 *   - pkexec offered where the helper or a directory above it is not
 *     root-owned (a root shell for whoever can write there), where the helper
 *     is not at an installed location (a rule linked from a /tmp tree dangles
 *     once it is deleted, and whoever recreates it writes a root udev rule),
 *     or in an AppImage / NixOS / container, or run with anything the page
 *     chose;
 *   - pkexec taken from the user's PATH instead of a root-owned setuid
 *     binary at a fixed system path;
 *   - an exit code mapped to the wrong message (a cancelled prompt reported
 *     as a failure with a sudo command, a helper refusal reported as done);
 *   - this run's device state read from an earlier run's log lines.
 *
 * Everything runs against real files, sockets and child processes: pkexec, the
 * helper, the bridge and the launcher are /bin/sh fakes in a temp dir. The
 * module copy under test has its fixed paths (/dev/tpmrm0, the /etc link, the
 * NixOS / container markers, the udev control socket, the pkexec candidates)
 * re-pointed into the temp dir, the temp rule dir added to the known rule
 * directories, the temp dir's sticky ancestors (/tmp) to the accepted sticky
 * directories, and the test user to the trusted owners (the fake tree cannot be
 * root-owned). electron is shimmed. The main.log input is the fixture shared
 * with the launcher's --diagnose harness, re-timed to this process's start.
 *
 * Cowork (Linux) additions: the local VM rows (/dev/kvm, /dev/vhost-vsock,
 * the modules directory and /proc re-pointed into the temp dir, the app's pid
 * fixed), the KVM access actions (a fake cdb-kvm-access next to the TPM one),
 * the 1P/3P split by sender origin, the header icon's facts and the settings
 * deep link (a fake upstream Navigation interface on globalThis).
 *
 * Usage: node scripts/tests/core/test-cu-status-main.mjs
 */
import { appendFileSync, readFileSync, writeFileSync, mkdtempSync, mkdirSync, chmodSync, symlinkSync, rmSync, existsSync, realpathSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import net from "node:net";
import vm from "node:vm";
import { keyLogCases, writeKeyLog } from "../lib/device-key-log.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const MAIN_JS = process.env.CUS_MAIN_JS || join(ROOT, "js", "extra_settings_main.js");
// The core patch emits it ahead of the module above: the shared IPC sender guard.
const GUARD_JS = join(ROOT, "js", "sender_guard.js");
const BRIDGE_JS = process.env.CUS_BRIDGE_JS || join(ROOT, "js", "extra_settings_bridge.js");
const PAGE_JS = join(ROOT, "js", "extra_settings_page.js");
const HELPER = join(ROOT, "packaging", "udev", "cdb-tpm-access");
const KVM_HELPER = join(ROOT, "packaging", "udev", "cdb-kvm-access");
const KVM_RULE_FILE = join(ROOT, "packaging", "udev", "70-claude-desktop-extra-kvm.rules");
const KVM_CONF_FILE = join(ROOT, "packaging", "udev", "claude-desktop-extra-vsock.conf");
const FIXTURE = join(ROOT, "scripts", "tests", "fixtures", "main-log-device.txt");
const RULE_PATHS = join(ROOT, "scripts", "tests", "fixtures", "tpm-rule-paths.tsv");
const RULE_FILE = join(ROOT, "packaging", "udev", "70-claude-desktop-extra-tpm.rules");
const LAUNCHER_SH = join(ROOT, "scripts", "claude-desktop-launcher.sh");
const require2 = createRequire(import.meta.url);

let pass = 0;
let fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log("  PASS " + label); return; }
  fail++;
  console.error("  FAIL " + label + (extra !== undefined ? "  -> " + extra : ""));
}
function section(t) { console.log("\n" + t); }
const J = (v) => JSON.stringify(v);

const UID = typeof process.getuid === "function" ? process.getuid() : -1;
if (UID === 0) {
  // As root, access(2) grants everything and the "no access" states cannot be built.
  console.log("SKIP: running as root");
  process.exit(3);
}

// --- fixture tree ----------------------------------------------------------------
const base = realpathSync(mkdtempSync(join(tmpdir(), "cdb-cus-")));
const userData = join(base, "Claude");
const logs = join(userData, "logs");
const res = join(base, "resources");
const udevDir = join(res, "linux-udev");
const bin = join(base, "bin");
const binNoPk = join(base, "bin-nopk");
const etc = join(base, "etc", "udev", "rules.d");
const ctl = join(base, "ctl");
for (const d of [logs, udevDir, bin, binNoPk, etc, ctl]) mkdirSync(d, { recursive: true });
const DEV = join(base, "tpmrm0");
const LINK = join(etc, "70-claude-desktop-extra-tpm.rules");
const SRC = join(udevDir, "70-claude-desktop-extra-tpm.rules");
const NIXOS = join(base, "NIXOS");
const CONTAINER = join(base, "containerenv");
const SOCK = join(base, "udev-control");
const HELPER_FAKE = join(udevDir, "cdb-tpm-access");
const MAINLOG = join(logs, "main.log");
// Local Cowork VM (KVM access).
const KDEV = join(base, "kvm");
const VDEV = join(base, "vhost-vsock");
const KETC = join(base, "etc", "udev", "rules.d-kvm");
const METC = join(base, "etc", "modules-load.d");
for (const d of [KETC, METC]) mkdirSync(d, { recursive: true });
const KLINK = join(KETC, "70-claude-desktop-extra-kvm.rules");
const MLINK = join(METC, "claude-desktop-extra-vsock.conf");
const KSRC = join(udevDir, "70-claude-desktop-extra-kvm.rules");
const MSRC = join(udevDir, "claude-desktop-extra-vsock.conf");
const KHELPER_FAKE = join(udevDir, "cdb-kvm-access");
const MODDIR = join(base, "modules");
const PROC = join(base, "proc");
const SELF_PID = "4000";
// "Set up": the combined helper, its polkit action file and the distribution.
const CHELPER_FAKE = join(udevDir, "cdb-cowork-access");
const POLICY = join(base, "cowork-access.policy");
const OSREL = join(base, "os-release");
const spawnLog = join(base, "spawn.log");
writeFileSync(spawnLog, "");
writeFileSync(SRC, "# claude-desktop-extra: TPM access for the active seat user\n");

function sh(path, body) {
  writeFileSync(path, "#!/bin/sh\n" + body);
  chmodSync(path, 0o755);
}
const mode = (name, v) => writeFileSync(join(ctl, name), v + "\n");
const log = () => readFileSync(spawnLog, "utf8");
const clearLog = () => writeFileSync(spawnLog, "");

sh(join(bin, "pkexec"), `printf 'pkexec %s\\n' "$*" >> '${spawnLog}'
read -r m < '${ctl}/pkexec'
case "$m" in
  cancel) exit 126 ;;
  noagent) printf 'Error executing command as another user: No authentication agent found.\\n' >&2; exit 127 ;;
  slow) /bin/sleep 1 ;;
  hang) exec /bin/sleep 30 ;;
esac
exec "$@"
`);
sh(HELPER_FAKE, `printf 'helper %s\\n' "$*" >> '${spawnLog}'
read -r m < '${ctl}/helper'
case "$m" in
  enabled) printf 'cdb-tpm-access: enabled (%s -> %s)\\n' '${LINK}' '${SRC}' ;;
  already) printf 'cdb-tpm-access: already enabled\\n' ;;
  disabled) printf 'cdb-tpm-access: disabled\\n' ;;
  aclcleared) printf 'cdb-tpm-access: already disabled (acl cleared: /dev/tpmrm0)\\n' ;;
  aclunsure) printf 'cdb-tpm-access: disabled (acl kept, udev reports no CURRENT_TAGS: /dev/tpmrm0)\\n' ;;
  aclkept) printf 'cdb-tpm-access: disabled (acl kept, another udev rule grants it: /dev/tpmrm0)\\n' ;;
  alreadydis) printf 'cdb-tpm-access: already disabled\\n' ;;
  twonodes) printf 'cdb-tpm-access: already disabled (acl kept, another udev rule grants it: /dev/tpmrm0; acl cleared: /dev/tpmrm1)\\n' ;;
  twokept) printf 'cdb-tpm-access: already disabled (acl kept, another udev rule grants it: /dev/tpmrm0; acl kept, udev reports no CURRENT_TAGS: /dev/tpmrm1)\\n' ;;
  noise) printf 'Failed to send reload request: No such file\\ncdb-tpm-access: enabled, but udevadm control --reload failed\\n' >&2; exit 3 ;;
  onlynoise) printf 'udevadm: cannot open /sys\\n' >&2; exit 3 ;;
  esc) printf 'cdb-tpm-access: left \\033[31malone\\007\\n' >&2; exit 4 ;;
  e3) printf 'cdb-tpm-access: /run/udev/control is not a socket\\n' >&2; exit 3 ;;
  e4) printf 'cdb-tpm-access: left alone: not our link\\n' >&2; exit 4 ;;
  e5) printf 'cdb-tpm-access: rule missing or unsafe\\n' >&2; exit 5 ;;
  e9) exit 9 ;;
esac
`);
sh(KHELPER_FAKE, `printf 'khelper %s\\n' "$*" >> '${spawnLog}'
read -r m < '${ctl}/khelper'
case "$m" in
  enabled) printf 'cdb-kvm-access: enabled (%s -> %s; %s -> %s)\\n' '${KLINK}' '${KSRC}' '${MLINK}' '${MSRC}' ;;
  already) printf 'cdb-kvm-access: already enabled\\n' ;;
  disabled) printf 'cdb-kvm-access: disabled\\n' ;;
  aclcleared) printf 'cdb-kvm-access: already disabled (acl cleared: /dev/vhost-vsock)\\n' ;;
  e4) printf 'cdb-kvm-access: left alone: not our link\\n' >&2; exit 4 ;;
  e6) printf 'cdb-kvm-access: links done, but modprobe vhost_vsock failed\\n' >&2; exit 6 ;;
esac
`);
writeFileSync(KSRC, "# kvm rule\n");
writeFileSync(MSRC, "vhost_vsock\n");
mode("khelper", "enabled");
mode("pkexec", "run");
mode("helper", "enabled");
// pkexec must be setuid; the kernel ignores the bit on a script, so this stays a user-run fake.
const PKEXEC_FAKE = join(bin, "pkexec");
chmodSync(PKEXEC_FAKE, 0o4755);
// Sticky ancestors of the temp tree (/tmp): the module accepts only /nix/store by default.
const STICKY_ANC = [];
for (let d = dirname(base); ; d = dirname(d)) {
  if (statSync(d).mode & 0o1000) STICKY_ANC.push(d);
  if (dirname(d) === d) break;
}

const BRIDGE_FAKE = join(base, "x11-bridge-fake");
sh(BRIDGE_FAKE, `printf 'bridge %s\\n' "$*" >> '${spawnLog}'
read -r m < '${ctl}/doctor'
[ "$1" = doctor ] || exit 2
case "$m" in
  ok) printf '{"contract":1,"bridge":"x11-bridge","version":"0.4.0","backend":"x11","session_match":true,"backend_reachable":true,"backend_error":null,"session_supported":false,"restore_token_present":false,"restore_token_path":null,"daemon_running":false,"session_socket":null}\\n' ;;
  portal) printf '{"contract":1,"bridge":"kwin-portal-bridge","version":"1.2.0","backend":"kwin-portal","session_match":true,"backend_reachable":true,"backend_error":null,"session_supported":true,"restore_token_present":true,"restore_token_path":"/x","daemon_running":false,"session_socket":"/y"}\\n' ;;
  unreach) printf '{"contract":1,"version":"0.4.0","session_match":true,"backend_reachable":false,"backend_error":"cannot open display :0","session_supported":false}\\n' ;;
  nomatch) printf '{"contract":1,"version":"0.4.0","session_match":false,"backend_reachable":true,"backend_error":null,"session_supported":false}\\n' ;;
  c0) printf '{"version":"0.1.0"}\\n' ;;
  exit2) exit 2 ;;
  garbage) printf 'not json\\n' ;;
  hang) exec /bin/sleep 30 ;;
esac
`);
mode("doctor", "ok");

// Who sits at the screen (the gate's loginctl): this user, unless a test says else.
const LOGINCTL = join(bin, "loginctl-fake");
sh(LOGINCTL, `read -r m < '${ctl}/seat'
case "$m:$1" in
  fail:*) exit 1 ;;
  hang:*) exec /bin/sleep 30 ;;
  empty:show-seat) echo 'ActiveSession=' ;;
  *:show-seat) echo 'ActiveSession=c2' ;;
  other:show-session) echo 'User=60578' ;;
  *:show-session) [ "$2" = c2 ] && echo 'User=${UID}' ;;
esac
`);
mode("seat", "mine");
const TOOLS = { which: (n) => (n === "loginctl" ? LOGINCTL : null) };
globalThis.__cdbToolPath = TOOLS;

const LAUNCHER = join(bin, "claude-desktop-fake");
sh(LAUNCHER, `printf 'launcher %s\\n' "$*" >> '${spawnLog}'
read -r m < '${ctl}/launcher'
case "$m" in
  ok) printf 'KWin screen sharing: forgot the remembered choice.\\nGNOME screen sharing: nothing stored.\\n' ;;
  fail) printf 'KWin screen sharing: could not reset\\n'; exit 1 ;;
esac
`);
mode("launcher", "ok");

// The udev control socket: a real Unix socket.
const server = net.createServer();
await new Promise((r) => server.listen(SOCK, r));

const PATH_OK = bin + ":/usr/bin:/bin";
Object.assign(process.env, { PATH: PATH_OK, XDG_CURRENT_DESKTOP: "XFCE" });
delete process.env.CLAUDE_APPIMAGE_PATH;
delete process.env.CLAUDE_LAUNCHER;
process.resourcesPath = res;

// --- load ----------------------------------------------------------------------
function subst(src, from, to) {
  const n = src.split(from).length - 1;
  if (n !== 1) throw new Error("expected exactly one " + from + " in the module, found " + n);
  return src.split(from).join(to);
}
const DIAGS = [];
// The confirmation dialog main shows before every pkexec enable: a fake
// electron.dialog whose answer the test sets (DIALOG.answer: 1 = Enable,
// 0 = Cancel, "throw" = showMessageBox rejects). Every call is recorded.
const DIALOG = { answer: 1, ticked: false, calls: [] };
const FAKE_WIN = { fake: "window" };
// cooldownMs: the Enable hold after a declined/failed Enable. 0 by default so
// the exit-mapping cases can run back to back; the rate-limit section sets it.
function load({ platform, trusted = true, known = true, sticky = true, pkexec = [PKEXEC_FAKE], edits = [], cooldownMs = 0, dialog = true, seatMs = 60000 } = {}) {
  let src = readFileSync(MAIN_JS, "utf8");
  src = subst(src, "var __cdbEx_CUS_ENABLE_COOLDOWN_MS = 30000;", "var __cdbEx_CUS_ENABLE_COOLDOWN_MS = " + cooldownMs + ";");
  src = subst(src, '"/dev/tpmrm0"', J(DEV));
  src = subst(src, '"/etc/udev/rules.d/70-claude-desktop-extra-tpm.rules"', J(LINK));
  src = subst(src, '"/etc/NIXOS"', J(NIXOS));
  src = subst(src, '["/run/systemd/container", "/.dockerenv", "/run/.containerenv", "/.flatpak-info"]', J([CONTAINER]));
  src = subst(src, '"/run/udev/control"', J(SOCK));
  if (trusted) src = subst(src, "var __cdbEx_CUS_TRUSTED_UIDS = [0];", "var __cdbEx_CUS_TRUSTED_UIDS = [0, " + UID + "];");
  if (known) src = subst(src, 'var __cdbEx_TPM_RULE_DIRS = ["/usr/lib/claude-desktop/resources/linux-udev"];',
    "var __cdbEx_TPM_RULE_DIRS = " + J(["/usr/lib/claude-desktop/resources/linux-udev", udevDir]) + ";");
  src = subst(src, '"/dev/kvm"', J(KDEV));
  src = subst(src, '"/dev/vhost-vsock"', J(VDEV));
  src = subst(src, '"/etc/udev/rules.d/70-claude-desktop-extra-kvm.rules"', J(KLINK));
  src = subst(src, '"/etc/modules-load.d/claude-desktop-extra-vsock.conf"', J(MLINK));
  src = subst(src, '"/lib/modules"', J(MODDIR));
  src = subst(src, 'var __cdbEx_CUS_PROC = "/proc";', "var __cdbEx_CUS_PROC = " + J(PROC) + ";");
  src = subst(src, "var self = String(process.pid);", "var self = " + J(SELF_PID) + ";");
  if (sticky) src = subst(src, 'var __cdbEx_CUS_STICKY_DIRS = ["/nix/store"];', "var __cdbEx_CUS_STICKY_DIRS = " + J(["/nix/store", ...STICKY_ANC]) + ";");
  src = subst(src, 'var __cdbEx_CUS_PKEXEC = ["/usr/bin/pkexec", "/bin/pkexec"];', "var __cdbEx_CUS_PKEXEC = " + J(pkexec) + ";");
  src = subst(src, 'var __cdbEx_COWORK_POLICY = "/usr/share/polkit-1/actions/io.github.patrickjaja.claude-desktop-extra.cowork-access.policy";',
    "var __cdbEx_COWORK_POLICY = " + J(POLICY) + ";");
  src = subst(src, 'var __cdbEx_CUS_OS_RELEASE = ["/etc/os-release", "/usr/lib/os-release"];', "var __cdbEx_CUS_OS_RELEASE = " + J([OSREL, OSREL + "-lib"]) + ";");
  src = subst(src, 'var __cdbEx_CUS_LOGINCTL = ["/usr/bin/loginctl", "/bin/loginctl", "/run/current-system/sw/bin/loginctl"];', "var __cdbEx_CUS_LOGINCTL = [];");
  // A busy machine must not turn "mine" into "unknown" (3 s in the app).
  src = subst(src, "var __cdbEx_CUS_SEAT_MS = 3000;", "var __cdbEx_CUS_SEAT_MS = " + seatMs + ";");
  for (const [a, b] of edits) src = subst(src, a, b);
  src = readFileSync(GUARD_JS, "utf8") + src;
  const dir = mkdtempSync(join(tmpdir(), "cdb-cus-mod-"));
  const mod = join(dir, "extra.cjs");
  writeFileSync(mod, src);
  const handlers = {};
  const fakeElectron = {
    app: { getPath: () => userData, on: () => {}, once: () => {}, relaunch: () => {}, exit: () => {} },
    ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; }, removeHandler: () => {} },
    shell: { openPath: () => Promise.resolve(""), showItemInFolder: () => {} },
    BrowserWindow: { fromWebContents: (wc) => (wc && wc.isFake ? FAKE_WIN : null) }
  };
  if (dialog) {
    fakeElectron.dialog = {
      showMessageBox: (...a) => {
        DIALOG.calls.push(a);
        if (DIALOG.answer === "throw") return Promise.reject(new Error("no display"));
        return Promise.resolve({ response: DIALOG.answer, ...(DIALOG.ticked === "absent" ? {} : { checkboxChecked: DIALOG.ticked }) });
      }
    };
  }
  const Module = require2("module");
  const orig = Module._load;
  const origPlatform = Object.getOwnPropertyDescriptor(process, "platform");
  if (platform) Object.defineProperty(process, "platform", { value: platform, configurable: true });
  Module._load = function (req, ...rest) { return req === "electron" ? fakeElectron : orig.call(this, req, ...rest); };
  // The module logs through whatever __cdbDiag is at call time: one shared sink.
  globalThis.__cdbDiag = (m) => DIAGS.push(String(m));
  try { require2(mod); } finally {
    Module._load = orig;
    if (platform) Object.defineProperty(process, "platform", origPlatform);
  }
  const ev = { sender: { isFake: true, isDestroyed: () => false, getURL: () => "https://claude.ai/settings" }, senderFrame: { parent: null } };
  const call = async (ch, ...args) => {
    if (!handlers[ch]) return { ok: false, error: "no handler for " + ch, missing: true };
    return await handlers[ch](ev, ...args);
  };
  const callAs = async (sender, ch, ...args) => handlers[ch](sender, ...args);
  return { call, callAs, handlers };
}

// --- main.log from the shared fixture, re-timed to this process --------------------
const TS = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})/;
const parseTs = (l) => { const m = TS.exec(l); return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : null; };
const p2 = (n) => String(n).padStart(2, "0");
const fmtTs = (ms) => { const d = new Date(ms); return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate()) + " " + p2(d.getHours()) + ":" + p2(d.getMinutes()) + ":" + p2(d.getSeconds()); };
const FIX = readFileSync(FIXTURE, "utf8");
const procStart = Date.now() - process.uptime() * 1000;
// The fixture's current run (its last "Starting app {") starts when this process did.
function retimed(text, runStartMs = procStart) {
  const lines = text.split("\n");
  const starts = lines.filter((l) => / \[info\] Starting app \{$/.test(l)).map(parseTs);
  const delta = runStartMs - starts[starts.length - 1];
  return lines.map((l) => { const t = parseTs(l); return t === null ? l : fmtTs(t + delta) + l.slice(19); }).join("\n");
}
const putLog = (text) => writeFileSync(MAINLOG, text);
const FRAME_RE = "connect frame sent: device_id (keyed|keyless|none)(?: \\((.*)\\))?";

// --- state helpers ---------------------------------------------------------------
function setDev(state) {
  rmSync(DEV, { force: true });
  if (state === "absent") return;
  writeFileSync(DEV, "");
  chmodSync(DEV, state === "ok" ? 0o600 : 0o040);
}
const NIX_GONE = "/nix/store/0000000000000000000000000000000z-cdb-gone/lib/claude-desktop/resources/linux-udev/70-claude-desktop-extra-tpm.rules";
function setLink(state) {
  rmSync(LINK, { force: true });
  if (state === "ours") symlinkSync(SRC, LINK);
  else if (state === "pkg") symlinkSync("/usr/lib/claude-desktop/resources/linux-udev/70-claude-desktop-extra-tpm.rules", LINK);
  else if (state === "stale") symlinkSync(NIX_GONE, LINK);
  else if (state === "nixbad") symlinkSync("/nix/store/cdb-gone/lib/claude-desktop/resources/linux-udev/70-claude-desktop-extra-tpm.rules", LINK);
  else if (state === "tmp") symlinkSync("/tmp/cdb-tree/resources/linux-udev/70-claude-desktop-extra-tpm.rules", LINK);
  else if (state === "foreign") symlinkSync("/dev/null", LINK);
  else if (state === "file") writeFileSync(LINK, "SUBSYSTEM==\"tpmrm\"\n");
}
function setDecision(d) {
  if (d === undefined) { delete globalThis.__cdbCuDecision; return; }
  globalThis.__cdbCuDecision = Object.freeze(Object.assign({ v: 1, mode: "regular", wayland: false, backend: "x11-bridge",
    bin: BRIDGE_FAKE, override: null, target: null, announceWayland: false }, d));
}
function reset() {
  setDev("denied"); setLink("absent"); setDecision({});
  delete globalThis.__cdbTpmAtStart; delete globalThis.__cuBridgeFail;
  rmSync(NIXOS, { force: true }); rmSync(CONTAINER, { force: true });
  delete process.env.CLAUDE_APPIMAGE_PATH; delete process.env.CLAUDE_LAUNCHER;
  process.env.PATH = PATH_OK;
  chmodSync(udevDir, 0o755);
  mode("pkexec", "run"); mode("helper", "enabled"); mode("doctor", "ok"); mode("launcher", "ok"); mode("seat", "mine");
  putLog(retimed(FIX));
  clearLog();
  DIALOG.answer = 1; DIALOG.calls.length = 0;
}

// The pkexec action exactly as the page shows it: the command is word for word
// what pkexec runs (the resolved pkexec and helper), and Enable names what it
// changes and how to undo it.
const RULE_LINE = readFileSync(RULE_FILE, "utf8").split("\n").filter((l) => l && l[0] !== "#").join("\n");
const RM = "sudo rm -f " + LINK + "\nsudo udevadm control --reload\nsudo udevadm trigger --action=change --subsystem-match=tpmrm\nsudo udevadm settle --timeout=10\nsudo setfacl -b " + DEV;
const APPLY = "udevadm control --reload\nudevadm trigger --action=change --subsystem-match=tpmrm";
const NOOP_ENABLE = "Already enabled - the rule link is installed";
const NOOP_DISABLE = "Nothing to remove - no rule link from this package is installed";
const NOOP_FOREIGN = "Another file is installed at " + LINK + " - it is not replaced";
function pkAct(verb, off) {
  const a = { kind: "pkexec", command: PKEXEC_FAKE + " " + HELPER_FAKE + " " + verb, link: LINK, apply: APPLY };
  if (verb === "enable") {
    Object.assign(a, { target: SRC, rule: RULE_LINE, undo: PKEXEC_FAKE + " " + HELPER_FAKE + " disable",
      undoManual: RM });
  }
  if (off) a.disabled = off;
  return J(a);
}

const m = load();
reset();
const read = async () => m.call("cdb-cu-status:read");
const STATUSES = ["ok", "action", "na", "unknown"];

section("registration and source");
{
  const CH = ["read", "tpm-enable", "tpm-disable", "reset-screen-sharing"].map((c) => "cdb-cu-status:" + c);
  ok(CH.every((c) => typeof m.handlers[c] === "function"), "all four cdb-cu-status channels are registered", CH.filter((c) => !m.handlers[c]).join(","));
  ok(log() === "", "loading the module spawns nothing");
  const src = readFileSync(MAIN_JS, "utf8");
  const a = src.indexOf("// --- Cowork and Computer Use status (Settings -> Extra)");
  const b = src.indexOf("// --- handlers ---", a);
  const part = a >= 0 && b > a ? src.slice(a, b) : "";
  ok(part.length > 5000 && !/Sync\(/.test(part), "no sync call in the status helpers", (part.match(/\w*Sync\(/g) || []).join(","));
  ok(!/\bset(Timeout|Interval)\(/.test(part) && !/console\.log/.test(part), "no timers and no console.log in the status helpers");
  ok(src.indexOf(FRAME_RE) >= 0, "the main.log device regex is the one shared with --diagnose: " + FRAME_RE);
  const helperDecl = /function __cdbEx_cusHelper\(\) \{\s*return process\.resourcesPath \? _path\.join\(process\.resourcesPath, "linux-udev", "cdb-tpm-access"\) : "";/;
  ok(helperDecl.test(part), "the helper path comes from process.resourcesPath only");
  ok(!/process\.env\.[A-Z_]*(HELPER|TPM)/.test(part), "no environment variable can name the helper or the device");
  const page = readFileSync(PAGE_JS, "utf8");
  const pa = page.indexOf("// --- Cowork (Linux) and Computer Use (two Extra entries)");
  const pb = page.indexOf("// A copyable command block", pa);
  const ppart = pa >= 0 && pb > pa ? page.slice(pa, pb) : "";
  ok(ppart.length > 3000 && !/\bsetInterval\(/.test(ppart) && (ppart.match(/\bsetTimeout\(/g) || []).length === 1 && /,\s*2000\)/.test(ppart),
    "the page's status code has no interval and exactly one timer: the 2 s 'can take up to 8 seconds' note");
  ok(!/\bconfirm\(/.test(ppart) && /"cuStatusTpmEnable"/.test(ppart) && /return api\[method\]\(\);/.test(ppart) && /return api\.cuStatusSetup\(\);/.test(ppart), "the page asks no confirm() of its own: main's dialog is the only consent");
}

section("bridge wrappers: fixed channels, no arguments");
{
  const calls = [];
  let exposed = null;
  const sandbox = {
    require: () => ({
      contextBridge: { exposeInMainWorld: (n, api) => { exposed = api; } },
      ipcRenderer: { invoke: (...x) => { calls.push(x); return Promise.resolve({ ok: true }); } }
    }),
    console
  };
  vm.runInNewContext(readFileSync(BRIDGE_JS, "utf8"), vm.createContext(sandbox));
  const api = exposed || {};
  const map = { cuStatusRead: "read", cuStatusTpmEnable: "tpm-enable",
    cuStatusTpmDisable: "tpm-disable", cuStatusResetScreenSharing: "reset-screen-sharing" };
  for (const [n, ch] of Object.entries(map)) {
    calls.length = 0;
    if (typeof api[n] !== "function") { ok(false, n + " exists"); continue; }
    api[n]("/bin/sh", "-c", "id");
    ok(calls.length === 1 && calls[0].length === 1 && calls[0][0] === "cdb-cu-status:" + ch,
      n + " invokes cdb-cu-status:" + ch + " and drops every argument", J(calls));
  }
}

section("sender guard");
{
  const r = await m.callAs({ sender: { isDestroyed: () => false, getURL: () => "https://evil.example/" }, senderFrame: { parent: null } }, "cdb-cu-status:tpm-enable");
  ok(r && r.ok === false && /unrecognized sender/.test(r.error) && log() === "", "a foreign origin is refused and nothing runs", J(r));
}

section("TPM row");
{
  reset(); setDev("absent");
  let r = await read();
  ok(r.ok && r.rows.tpm.status === "na" && r.rows.tpm.fact === "no TPM 2.0 resource manager" && r.actions.tpmEnable === null && r.actions.tpmDisable === null,
    "no device node: Not available, nothing offered", J(r.rows && r.rows.tpm));
  ok(STATUSES.indexOf(r.rows.desktop.status) >= 0 && typeof r.rows.cloud.note === "string" && r.rows.tpm.note.length > 20,
    "rows carry status, fact and note");

  reset(); setDev("ok");
  r = await read();
  ok(r.rows.tpm.status === "ok" && /accessible through the \S+ group$/.test(r.rows.tpm.fact) && r.actions.restart === false, "accessible (in the device group), start unknown: OK, no restart", J(r.rows.tpm));
  globalThis.__cdbTpmAtStart = Object.freeze({ state: "ok", code: null });
  r = await read();
  ok(r.rows.tpm.status === "ok" && r.actions.restart === false, "accessible now and at start: OK");
  globalThis.__cdbTpmAtStart = Object.freeze({ state: "denied", code: "EACCES" });
  r = await read();
  ok(r.rows.tpm.status === "action" && r.rows.tpm.fact === "accessible now - restart Claude to use it" && r.actions.restart === true,
    "accessible now but not at start: Needs action + Restart now", J(r.rows.tpm));

  reset();
  r = await read();
  ok(r.rows.tpm.status === "action" && /^present, no access for this user \(.+:.+ 40\)$/.test(r.rows.tpm.fact),
    "no access, no rule: owner:group mode in the fact line", r.rows.tpm.fact);
  ok(J(r.actions.tpmEnable) === pkAct("enable") && J(r.actions.tpmDisable) === pkAct("disable", NOOP_DISABLE) && r.actions.tssCommand === null,
    "every gate holds: Enable by pkexec, with its exact command, link, rule, udev reload and undo; Disable shown but disabled", J(r.actions));
  ok(/^SUBSYSTEM=="tpmrm", .*TAG\+="uaccess"$/.test(RULE_LINE) && r.actions.tpmEnable.rule === RULE_LINE,
    "the rule shown is the shipped rule's one active line", J(r.actions.tpmEnable && r.actions.tpmEnable.rule));

  setLink("ours");
  r = await read();
  ok(r.rows.tpm.fact === "rule enabled, but this session got no access" && J(r.actions.tpmEnable) === pkAct("enable", NOOP_ENABLE) &&
    /^sudo usermod -aG \S+ "\$USER"$/.test(r.actions.tssCommand || "") && J(r.actions.tpmDisable) === pkAct("disable"),
    "our link, still no access: the tss command, Disable live, Enable shown but disabled", J(r.actions));
  // Only where the package is not installed: on a host that has it, that
  // path exists and the link is not stale (the "ours" case above covers it).
  if (existsSync("/usr/lib/claude-desktop/resources/linux-udev/70-claude-desktop-extra-tpm.rules")) {
    console.log("  SKIP a link to the package path that is gone: this host has the package installed");
  } else {
    setLink("pkg");
    r = await read();
    ok(r.rows.tpm.fact === "rule link points at a removed install" && J(r.actions.tpmEnable) === pkAct("enable") &&
      J(r.actions.tpmDisable) === pkAct("disable"), "a link to the package path that is gone: stale, Enable re-points it", J(r));
  }
  setLink("stale");
  r = await read();
  ok(r.rows.tpm.fact === "rule link points at a removed install" && !!r.actions.tpmEnable, "a dangling Nix store link: stale");
  for (const st of ["nixbad", "tmp"]) {
    setLink(st);
    r = await read();
    ok(/another file is installed at /.test(r.rows.tpm.fact) && r.actions.tpmEnable.disabled === NOOP_FOREIGN && r.actions.tpmDisable.disabled === NOOP_DISABLE,
      "a link to " + (st === "tmp" ? "a /tmp tree" : "a /nix/store path without the hash-name shape") + ": foreign, Enable and Disable shown but both disabled", J(r));
  }
  setLink("foreign");
  r = await read();
  ok(/^present, no access for this user .* - another file is installed at /.test(r.rows.tpm.fact) &&
    r.actions.tpmEnable.disabled === NOOP_FOREIGN && r.actions.tpmDisable.disabled === NOOP_DISABLE && !!r.actions.tssCommand,
    "a foreign symlink: both shown but disabled, the tss command too", J(r.actions));
  setLink("file");
  r = await read();
  ok(r.rows.tpm.fact === "rule enabled, but this session got no access" && r.actions.tpmDisable.disabled === NOOP_DISABLE && r.actions.tpmEnable.disabled === NOOP_ENABLE,
    "a regular file at the link path (outside an AppImage): both shown, both disabled", J(r.actions));
  process.env.CLAUDE_APPIMAGE_PATH = "/home/u/Claude.AppImage";
  r = await read();
  ok(r.actions.tpmDisable && r.actions.tpmDisable.kind === "command" && /^sudo rm -f /.test(r.actions.tpmDisable.text) &&
    r.actions.tpmDisable.text.indexOf(LINK) >= 0 && !r.actions.tpmDisable.disabled, "AppImage with its own copied file: Disable is the sudo rm command, live", J(r.actions.tpmDisable));
}

section("TPM row matrix: both actions always, a no-op one disabled with its reason");
{
  const realGroups = process.getgroups, realEgid = process.getegid;
  const withGroups = async (gids, fn) => {
    process.getgroups = () => gids; process.getegid = () => gids[0] === undefined ? -1 : gids[0];
    try { return await fn(); } finally { process.getgroups = realGroups; process.getegid = realEgid; }
  };
  // state -> { dev, link, groups ("in" | "out"), fact regex, status, enOff, disOff }
  const ACL = /^accessible for this session - no rule installed, access ends when you log out$/;
  const states = [
    { n: "denied, no link", dev: "denied", link: "absent", st: "action", fact: /^present, no access for this user/, en: null, dis: NOOP_DISABLE },
    { n: "ok + link ours", dev: "ok", link: "ours", st: "ok", fact: /accessible - rule enabled$/, en: NOOP_ENABLE, dis: null },
    { n: "ok + no link + not in group (ACL leftover)", dev: "ok", link: "absent", groups: "out", st: "action", fact: ACL, en: null, dis: NOOP_DISABLE },
    { n: "ok + no link + in group", dev: "ok", link: "absent", groups: "in", st: "ok", fact: /accessible through the \S+ group$/, en: null, dis: NOOP_DISABLE },
    { n: "ok + stale link", dev: "ok", link: "stale", groups: "out", st: "action", fact: ACL, en: null, dis: null },
    { n: "ok + foreign file", dev: "ok", link: "foreign", groups: "out", st: "action", fact: ACL, en: NOOP_FOREIGN, dis: NOOP_DISABLE },
    { n: "denied + stale link", dev: "denied", link: "stale", st: "action", fact: /^rule link points at a removed install$/, en: null, dis: null },
    { n: "denied + foreign file", dev: "denied", link: "foreign", st: "action", fact: /another file is installed at /, en: NOOP_FOREIGN, dis: NOOP_DISABLE }
  ];
  const envs = [
    { n: "pkexec button", prep() {}, kinds: ["pkexec", "pkexec"] },
    { n: "command fallback (untrusted helper)", opts: { trusted: false }, prep() {}, kinds: ["command", "command"] },
    { n: "NixOS", prep() { writeFileSync(NIXOS, ""); }, kinds: ["nixos", "command"] },
    { n: "AppImage", prep() { process.env.CLAUDE_APPIMAGE_PATH = "/home/u/Claude.AppImage"; }, kinds: ["command", "command"] }
  ];
  for (const e of envs) {
    const mod = e.opts ? load(e.opts) : m;
    for (const c of states) {
      reset(); setDev(c.dev); setLink(c.link); e.prep();
      const r = await withGroups(c.groups === "in" ? [statSync(DEV).gid] : [4242424], () => mod.call("cdb-cu-status:read"));
      const t = r.actions, tag = e.n + " / " + c.n + ": ";
      ok(r.rows.tpm.status === c.st && c.fact.test(r.rows.tpm.fact), tag + "row " + c.st + " / " + r.rows.tpm.fact, J(r.rows.tpm));
      ok(!!t.tpmEnable && !!t.tpmDisable && t.tpmEnable.kind === e.kinds[0] && t.tpmDisable.kind === e.kinds[1],
        tag + "both actions present (" + e.kinds.join("+") + ")", J([t.tpmEnable && t.tpmEnable.kind, t.tpmDisable && t.tpmDisable.kind]));
      const wantEn = c.en;
      ok((t.tpmEnable.disabled || null) === wantEn, tag + "Enable " + (wantEn ? "disabled: " + wantEn : "active"), J(t.tpmEnable.disabled));
      ok((t.tpmDisable.disabled || null) === c.dis, tag + "Disable " + (c.dis ? "disabled: " + c.dis : "active"), J(t.tpmDisable.disabled));
      ok(typeof (t.tpmEnable.command || t.tpmEnable.text) === "string" && typeof (t.tpmDisable.command || t.tpmDisable.text) === "string",
        tag + "both carry their command text");
      // Main refuses the no-op without running anything (pkexec env only runs anything at all).
      clearLog();
      for (const [verb, off] of [["enable", c.en], ["disable", c.dis]]) {
        if (!off) continue;
        const x = await withGroups([4242424], () => mod.call("cdb-cu-status:tpm-" + verb));
        ok(x.ok === false && x.code === "nothing-to-do" && x.error === off && x.command === null && log() === "" && DIALOG.calls.length === 0,
          tag + verb + " refused as nothing-to-do, no dialog, no pkexec", J(x));
      }
    }
  }
  reset();
}

section("Enable gating: where pkexec is not offered");
{
  const enableOf = async () => (await read()).actions.tpmEnable;
  reset(); process.env.CLAUDE_APPIMAGE_PATH = "/home/u/Claude.AppImage";
  let a = await enableOf();
  ok(a && a.kind === "command" && a.where === "here" && a.text.indexOf("sudo tee " + LINK) >= 0 &&
    a.text.indexOf('TAG+="uaccess"') >= 0 && /udevadm control --reload/.test(a.text) && /subsystem-match=tpmrm/.test(a.text),
    "AppImage: the tee command with the rule text, reload and trigger", J(a));
  reset(); setLink("stale"); process.env.CLAUDE_APPIMAGE_PATH = "/x.AppImage";
  a = await enableOf();
  ok(a && /^sudo rm -f /.test(a.text), "AppImage over a dangling link: removes the link before tee (tee would follow it)", J(a));
  reset(); writeFileSync(NIXOS, "");
  a = await enableOf();
  ok(J(a) === J({ kind: "nixos", text: "programs.claude-desktop-extra.tpmAccess.enable = true;" }), "NixOS: the module option", J(a));
  reset(); writeFileSync(CONTAINER, "");
  a = await enableOf();
  ok(a && a.kind === "command" && a.where === "host" && /sudo tee/.test(a.text), "container: the tee command, run on the host", J(a));
  reset(); server.close(); await new Promise((r) => setTimeout(r, 20));
  a = await enableOf();
  ok(a && a.kind === "command" && a.where === "host", "no udev control socket: run on the host", J(a));
  await new Promise((r) => server.listen(SOCK, r));
  const enableWith = async (opts) => (await load(opts).call("cdb-cu-status:read")).actions.tpmEnable;
  const sudoCmd = (x) => !!x && x.kind === "command" && x.text === "sudo " + HELPER_FAKE + " enable" && x.where === "here";
  reset();
  a = await enableWith({ pkexec: [join(base, "no-pkexec"), join(binNoPk, "pkexec")] });
  ok(sudoCmd(a), "no pkexec at the fixed paths, a pkexec on PATH: PATH is never searched, sudo <helper> enable", J(a));
  reset(); process.env.PATH = binNoPk + ":/nonexistent";
  a = await enableOf();
  ok(J(a) === pkAct("enable"), "and the fixed path is used whatever PATH says", J(a));
  reset();
  const pkPlain = join(binNoPk, "pkexec-plain");
  writeFileSync(pkPlain, readFileSync(PKEXEC_FAKE)); chmodSync(pkPlain, 0o755);
  a = await enableWith({ pkexec: [pkPlain] });
  ok(sudoCmd(a), "a pkexec without the setuid bit: unavailable", J(a));
  a = await enableWith({ pkexec: ["/bin/sh"] });
  ok(sudoCmd(a), "a root-owned binary without the setuid bit: unavailable", J(a));
  a = await enableWith({ edits: [['__cdbEx_CUS_TRUSTED_UIDS.indexOf(st.uid) < 0) return "";', '[0].indexOf(st.uid) < 0) return "";']] });
  ok(sudoCmd(a), "a setuid pkexec not owned by root: unavailable", J(a));
  const pkLink = join(binNoPk, "pkexec-link");
  symlinkSync(PKEXEC_FAKE, pkLink);
  const viaLink = load({ pkexec: [join(base, "no-pkexec"), pkLink] });
  a = (await viaLink.call("cdb-cu-status:read")).actions.tpmEnable;
  ok(J(a) === pkAct("enable"), "first candidate missing, the second a link to a setuid root pkexec: the button, showing the resolved pkexec", J(a));
  clearLog();
  const lr = await viaLink.call("cdb-cu-status:tpm-enable");
  ok(lr.ok === true && log().split("\n").filter((l) => /^pkexec /.test(l)).join("|") === "pkexec " + HELPER_FAKE + " enable",
    "and Enable runs it", J([lr, log()]));
  reset();
  a = await enableWith({ known: false });
  ok(a && a.kind === "command" && /sudo tee/.test(a.text) && a.text.indexOf(HELPER_FAKE) < 0,
    "a helper outside the installed locations (a /tmp tree): never pkexec, never sudo of it - the tee command", J(a));
  if (STICKY_ANC.length) {
    a = await enableWith({ sticky: false });
    ok(a && a.kind === "command" && a.text.indexOf(HELPER_FAKE) < 0,
      "a sticky world-writable ancestor other than /nix/store (" + STICKY_ANC.join(",") + "): never pkexec, never sudo of it", J(a));
  } else {
    console.log("  SKIP the temp tree has no sticky ancestor");
  }
  reset(); chmodSync(udevDir, 0o775);
  a = await enableOf();
  ok(a && a.kind === "command" && /sudo tee/.test(a.text) && a.text.indexOf(HELPER_FAKE) < 0,
    "a group-writable helper directory: never pkexec, never sudo of that helper - the tee command", J(a));
  chmodSync(udevDir, 0o755);
  reset();
  const untrusted = load({ trusted: false });
  const r = await untrusted.call("cdb-cu-status:read");
  ok(r.actions.tpmEnable && r.actions.tpmEnable.kind === "command" && r.actions.tpmEnable.text.indexOf(HELPER_FAKE) < 0,
    "a helper not owned by root: no pkexec, no sudo of it", J(r.actions.tpmEnable));
  const e = await untrusted.call("cdb-cu-status:tpm-enable");
  ok(e.ok === false && e.code === "not-allowed" && !/pkexec/.test(log()), "and the enable channel refuses without running anything", J(e));
}

section("Enable / Disable: pkexec and exit mapping");
{
  reset();
  let r = await m.call("cdb-cu-status:tpm-enable", "/bin/sh", ["-c", "id"]);
  ok(J(r) === J({ ok: true, changed: true, message: "cdb-tpm-access: enabled (" + LINK + " -> " + SRC + ")" }), "enable: ok, changed, the helper's line", J(r));
  ok(log().split("\n").filter(Boolean).join("|") === "pkexec " + HELPER_FAKE + " enable|helper enable",
    "pkexec ran the resolved helper with exactly [enable] - the page's arguments are dropped", log());
  ok(JSON.parse(pkAct("enable")).command === PKEXEC_FAKE + " " + log().split("\n")[0].replace(/^pkexec /, ""),
    "the command the page shows is the one that ran (the pkexec binary plus its argv)", log());
  ok(DIAGS.some((d) => /cu-status: tpm enable -> cdb-tpm-access: enabled/.test(d)), "logged through __cdbDiag");
  reset(); mode("helper", "already");
  r = await m.call("cdb-cu-status:tpm-enable");
  ok(r.ok === true && r.changed === false && r.message === "cdb-tpm-access: already enabled", "already enabled: ok, not changed", J(r));
  const fails = [["cancel", "run", "cancelled", null], ["noagent", "run", "no-agent", "sudo " + HELPER_FAKE + " enable"],
    ["run", "e3", "helper-3", "sudo " + HELPER_FAKE + " enable"], ["run", "e4", "helper-4", "sudo " + HELPER_FAKE + " enable"],
    ["run", "e5", "helper-5", "sudo " + HELPER_FAKE + " enable"], ["run", "e9", "error", "sudo " + HELPER_FAKE + " enable"]];
  for (const [pk, hp, code, cmd] of fails) {
    reset(); mode("pkexec", pk); mode("helper", hp);
    r = await m.call("cdb-cu-status:tpm-enable");
    ok(r.ok === false && r.code === code && r.command === cmd && typeof r.error === "string" && r.error.length > 0,
      "pkexec " + pk + " / helper " + hp + " -> " + code + (cmd ? " + the sudo command" : ", no command"), J(r));
  }
  reset(); mode("helper", "e4");
  r = await m.call("cdb-cu-status:tpm-enable");
  ok(r.error === "cdb-tpm-access: left alone: not our link", "a helper refusal carries its stderr line", r.error);
  reset(); mode("pkexec", "cancel");
  r = await m.call("cdb-cu-status:tpm-enable");
  ok(r.error === "authentication was cancelled", "cancelled says so", r.error);

  reset(); mode("pkexec", "hang");
  const quick = load({ edits: [["var __cdbEx_CUS_PKEXEC_MS = 120000;", "var __cdbEx_CUS_PKEXEC_MS = 300;"]] });
  r = await quick.call("cdb-cu-status:tpm-enable");
  ok(r.ok === false && r.code === "timeout", "a pkexec that never returns: timeout", J(r));

  reset(); mode("pkexec", "slow");
  const p1 = m.call("cdb-cu-status:tpm-enable");
  const p2r = await m.call("cdb-cu-status:tpm-disable");
  const p1r = await p1;
  ok(p2r.ok === false && p2r.code === "busy" && p1r.ok === true, "single flight: a second change while one runs answers busy", J([p1r, p2r]));

  reset(); setLink("ours"); mode("helper", "disabled");
  r = await m.call("cdb-cu-status:tpm-disable");
  const FINAL = "The access is removed now. Until this computer restarts, a device event can give it back; restart the computer to make it final.";
  ok(r.ok === true && r.changed === true && r.note === FINAL && /pkexec .* disable/.test(log()), "disable: our link -> pkexec <helper> disable", J(r));
  reset(); setLink("ours"); mode("helper", "aclcleared");
  r = await m.call("cdb-cu-status:tpm-disable");
  ok(r.ok === true && r.changed === true && r.note === FINAL, "already disabled (acl cleared ...): a change, final after a restart", J(r));
  reset(); setLink("ours"); mode("helper", "aclkept");
  r = await m.call("cdb-cu-status:tpm-disable");
  ok(r.ok === true && r.changed === true && r.note === "Access stays on /dev/tpmrm0: another udev rule on this computer grants it.",
    "acl kept, another udev rule grants it: changed + an info note naming the node", J(r));
  for (const [md, note] of [["aclunsure", "Access to /dev/tpmrm0 can last until this computer restarts: udev does not say whether another rule grants it."],
    ["twonodes", "Access stays on /dev/tpmrm0: another udev rule on this computer grants it. " + FINAL.replace("The access", "The other access")],
    ["twokept", "Access stays on /dev/tpmrm0: another udev rule on this computer grants it. Access to /dev/tpmrm1 can last until this computer restarts: udev does not say whether another rule grants it."]]) {
    reset(); setLink("ours"); mode("helper", md);
    r = await m.call("cdb-cu-status:tpm-disable");
    ok(r.ok === true && r.note === note, "acl kept (" + md + "): the note says what stays, per node", J(r));
  }
  reset(); setLink("ours"); mode("helper", "alreadydis");
  r = await m.call("cdb-cu-status:tpm-disable");
  ok(r.ok === true && r.changed === false && !("note" in r), "plain already disabled: no change", J(r));
  for (const st of ["absent", "foreign", "file"]) {
    reset(); setLink(st);
    r = await m.call("cdb-cu-status:tpm-disable");
    ok(r.ok === false && r.code === "nothing-to-do" && r.error === NOOP_DISABLE && r.command === null && log() === "",
      "disable with " + st + " at the link path: refused as nothing to do, pkexec never runs", J(r));
  }
  reset(); process.env.CLAUDE_APPIMAGE_PATH = "/x.AppImage";
  r = await m.call("cdb-cu-status:tpm-enable");
  ok(r.ok === false && r.code === "not-allowed" && /sudo tee/.test(r.command || "") && log() === "",
    "enable inside an AppImage: refused with the command, pkexec never runs", J(r));
  reset(); setDev("ok"); setLink("ours");
  r = await m.call("cdb-cu-status:tpm-enable");
  ok(r.ok === false && r.code === "nothing-to-do" && r.error === NOOP_ENABLE && r.command === null && log() === "",
    "enable with our link installed: refused as nothing to do, pkexec never runs", J(r));
  r = await m.call("cdb-cu-status:tpm-enable");
  ok(r.code === "nothing-to-do", "and a repeat is again nothing-to-do, not the cooldown (a no-op never arms it)", J(r));
  reset(); setDev("ok"); setLink("foreign");
  r = await m.call("cdb-cu-status:tpm-enable");
  ok(r.ok === false && r.code === "nothing-to-do" && log() === "", "enable over a foreign file: refused, nothing runs", J(r));
  reset(); setDev("ok");
  r = await m.call("cdb-cu-status:tpm-enable");
  ok(r.ok === true && /pkexec .* enable/.test(log()), "enable with the TPM accessible but no rule link (seat ACL leftover or group): allowed - it installs the rule", J(r));
}

section("Enable consent: main's confirmation dialog, then pkexec");
{
  const pkLines = () => log().split("\n").filter((l) => /^pkexec /.test(l));
  const mainConfirm = JSON.parse((readFileSync(MAIN_JS, "utf8").match(/^ {2}var __cdbEx_CUS_TPM_CONFIRM = (".*");$/m) || ["", "null"])[1]);
  ok(typeof mainConfirm === "string" && /udev rule/.test(mainConfirm) && /administrator password/.test(mainConfirm) &&
    /every account that logs in at this computer's screen/.test(mainConfirm) &&
    /Details and the exact command: Settings -> Extra -> Cowork \(Linux\)\.$/.test(mainConfirm) &&
    (mainConfirm.match(/[.!?](\s|$)/g) || []).length <= 3 && !/\u2014/.test(mainConfirm),
    "the dialog text is short (at most 3 sentences): the udev rule, the administrator password, every seat account, where the details are", mainConfirm);
  reset(); DIALOG.answer = 0;
  let r = await m.call("cdb-cu-status:tpm-enable");
  ok(r.ok === false && r.code === "declined" && r.command === null && pkLines().length === 0 && DIALOG.calls.length === 1,
    "Cancel in the dialog: declined, pkexec never runs", J([r, log()]));
  const [win, opts] = DIALOG.calls[0] || [];
  ok(win === FAKE_WIN && opts && opts.type === "warning" && J(opts.buttons) === J(["Cancel", "Enable TPM access"]) &&
    opts.defaultId === 0 && opts.cancelId === 0 && opts.noLink === true && opts.detail === mainConfirm && /TPM/.test(opts.message),
    "the dialog: parented on the sender's window, warning, Cancel default and cancel, the short consent text as detail", J(DIALOG.calls[0]));
  reset(); DIALOG.answer = 1;
  r = await m.call("cdb-cu-status:tpm-enable");
  ok(r.ok === true && DIALOG.calls.length === 1 && pkLines().join("|") === "pkexec " + HELPER_FAKE + " enable",
    "Enable in the dialog: pkexec <helper> enable runs once", J([r, log()]));
  reset(); DIALOG.answer = "throw";
  r = await m.call("cdb-cu-status:tpm-enable");
  ok(r.ok === false && r.code === "declined" && pkLines().length === 0, "the dialog failing: declined, pkexec never runs", J(r));
  reset(); DIALOG.answer = 7;
  r = await m.call("cdb-cu-status:tpm-enable");
  ok(r.code === "declined" && pkLines().length === 0, "any answer but the Enable button (Escape, closed): declined", J(r));
  const noDialog = load({ dialog: false });
  reset();
  r = await noDialog.call("cdb-cu-status:tpm-enable");
  ok(r.code === "declined" && pkLines().length === 0, "no dialog API: declined, never an unconfirmed pkexec", J(r));
  reset();
  const winless = await m.callAs({ sender: { isDestroyed: () => false, getURL: () => "https://claude.ai/settings" }, senderFrame: { parent: null } }, "cdb-cu-status:tpm-enable");
  ok(winless.ok === true && DIALOG.calls.length === 1 && DIALOG.calls[0].length === 1 && DIALOG.calls[0][0].detail === mainConfirm,
    "a sender with no window: the dialog still shows, unparented", J(DIALOG.calls));
  reset(); setLink("ours"); mode("helper", "disabled");
  r = await m.call("cdb-cu-status:tpm-disable");
  ok(r.ok === true && DIALOG.calls.length === 0 && /pkexec .* disable/.test(log()), "Disable: no dialog, pkexec directly", J(r));
  reset(); setDev("ok"); setLink("ours");
  r = await m.call("cdb-cu-status:tpm-enable");
  ok(r.code === "nothing-to-do" && DIALOG.calls.length === 0, "a refused state never shows the dialog", J(r));
  reset(); mode("pkexec", "slow");
  const p1 = m.call("cdb-cu-status:tpm-enable");
  const p2 = await m.call("cdb-cu-status:tpm-enable");
  await p1;
  ok(p2.code === "busy" && DIALOG.calls.length === 1, "a second Enable while one runs: busy, one dialog", J(p2));
}

section("Enable rate limit: 30 s after a declined or failed Enable");
{
  const pkLines = () => log().split("\n").filter((l) => /^pkexec /.test(l));
  const src = readFileSync(MAIN_JS, "utf8");
  ok(/var __cdbEx_CUS_ENABLE_COOLDOWN_MS = 30000;/.test(src), "the shipped cooldown is 30 s");
  const held = load({ cooldownMs: 30000 });
  reset(); DIALOG.answer = 0;
  let r = await held.call("cdb-cu-status:tpm-enable");
  ok(r.code === "declined", "first Enable declined", J(r));
  reset(); DIALOG.answer = 1;
  r = await held.call("cdb-cu-status:tpm-enable");
  ok(r.ok === false && r.code === "cooldown" && /try again in \d+ s/.test(r.error) && r.command === null &&
    DIALOG.calls.length === 0 && pkLines().length === 0, "Enable right after: cooldown, no dialog, no pkexec", J(r));
  reset(); setLink("ours"); mode("helper", "disabled");
  r = await held.call("cdb-cu-status:tpm-disable");
  ok(r.ok === true, "Disable is not held by the Enable cooldown", J(r));
  const held2 = load({ cooldownMs: 30000 });
  reset(); mode("pkexec", "cancel");
  r = await held2.call("cdb-cu-status:tpm-enable");
  reset();
  const r2 = await held2.call("cdb-cu-status:tpm-enable");
  ok(r.code === "cancelled" && r2.code === "cooldown" && DIALOG.calls.length === 0, "a cancelled polkit prompt starts it too", J([r, r2]));
  const held3 = load({ cooldownMs: 30000 });
  reset(); mode("helper", "e5");
  r = await held3.call("cdb-cu-status:tpm-enable");
  reset();
  const r3 = await held3.call("cdb-cu-status:tpm-enable");
  ok(r.code === "helper-5" && r3.code === "cooldown", "so does a helper error", J([r, r3]));
  const held4 = load({ cooldownMs: 30000 });
  reset(); setDev("ok"); setLink("ours");
  r = await held4.call("cdb-cu-status:tpm-enable");
  reset();
  const r4 = await held4.call("cdb-cu-status:tpm-enable");
  ok(r.code === "nothing-to-do" && r4.ok === true, "a refused state (no prompt shown) does not", J([r, r4]));
  reset();
  const r5 = await held4.call("cdb-cu-status:tpm-enable");
  ok(r5.ok === true && DIALOG.calls.length === 1, "nor does a successful Enable", J(r5));
  const short = load({ cooldownMs: 300 });
  reset(); DIALOG.answer = 0;
  await short.call("cdb-cu-status:tpm-enable");
  reset();
  r = await short.call("cdb-cu-status:tpm-enable");
  await new Promise((res) => setTimeout(res, 400));
  reset();
  const r6 = await short.call("cdb-cu-status:tpm-enable");
  ok(r.code === "cooldown" && r6.ok === true && pkLines().length === 1, "after the window: Enable asks again and runs", J([r, r6]));
}

section("desktop row: decision and doctor");
{
  const desk = async () => (await read()).rows.desktop;
  reset();
  let d = await desk();
  ok(d.status === "ok" && d.fact === "XFCE X11 - x11-bridge 0.4.0 ready", "doctor contract 1: OK with session, bridge, version", d.fact);
  ok(/bridge doctor/.test(log()), "the read ran doctor");
  setDecision({ override: "X11_BRIDGE_BIN" });
  d = await desk();
  ok(/ready \(override X11_BRIDGE_BIN\)$/.test(d.fact), "an override is named", d.fact);
  reset(); mode("doctor", "portal"); setDecision({ wayland: true, mode: "kwin-wayland", backend: "kwin-portal-bridge", announceWayland: true });
  process.env.CLAUDE_LAUNCHER = LAUNCHER;
  let r = await read();
  ok(r.rows.desktop.status === "ok" && /kwin-portal-bridge 1\.2\.0 ready - screen-sharing permission remembered$/.test(r.rows.desktop.fact) &&
    r.actions.resetScreenSharing === true, "a portal bridge with a grant: remembered, Reset offered", J(r.rows.desktop));
  delete process.env.CLAUDE_LAUNCHER;
  r = await read();
  ok(r.actions.resetScreenSharing === false, "no CLAUDE_LAUNCHER: no Reset");
  reset(); r = await read();
  ok(r.actions.resetScreenSharing === false, "a bridge without sessions: no Reset");
  for (const [md, re, st] of [["unreach", /^backend unreachable: cannot open display :0$/, "action"],
    ["nomatch", /session_match false/, "action"], ["c0", /\(contract 0\)$/, "unknown"], ["exit2", /\(contract 0\)$/, "unknown"],
    ["garbage", /\(not JSON\)$/, "unknown"]]) {
    reset(); mode("doctor", md);
    d = await desk();
    ok(d.status === st && re.test(d.fact), "doctor " + md + " -> " + st, J(d));
  }
  reset(); mode("doctor", "hang");
  const quick = load({ edits: [["var __cdbEx_CUS_DOCTOR_MS = 8000;", "var __cdbEx_CUS_DOCTOR_MS = 300;"]] });
  r = await quick.call("cdb-cu-status:read");
  ok(r.rows.desktop.status === "unknown" && /\(timeout\)$/.test(r.rows.desktop.fact), "a hung doctor: Unknown (timeout), never OK", J(r.rows.desktop));
  reset(); setDecision(undefined);
  d = await desk();
  ok(d.status === "unknown" && !/bridge doctor/.test(log()), "no decision from the preamble: Unknown, no spawn", J(d));
  reset(); setDecision({ backend: "fallback", bin: null });
  d = await desk();
  ok(d.status === "na" && /fallback route/.test(d.fact), "fallback route: Not available", J(d));
  globalThis.__cuBridgeFail = { "wlroots-bridge": { path: "/x", cause: "GLIBC_2.39 not found", hint: "update the system" } };
  d = await desk();
  ok(d.status === "action" && d.fact === "wlroots-bridge cannot run: GLIBC_2.39 not found - update the system", "a bridge that cannot run says why", d.fact);
  reset(); setDecision({ backend: "none", bin: null });
  d = await desk();
  ok(d.status === "na", "no backend: Not available");
  reset(); setDecision({ target: { kind: "x11", display: ":99" } });
  d = await desk();
  ok(d.status === "ok" && /^background display x11 :99/.test(d.fact) && !/bridge doctor/.test(log()), "a background display target: its own line", J(d));
  reset(); setDecision({ target: { invalid: "display :99 is not running" } });
  d = await desk();
  ok(d.status === "action" && /display :99 is not running/.test(d.fact), "an invalid target: Needs action", J(d));
  reset(); setDecision({ bin: "relative/bridge" });
  d = await desk();
  ok(d.status !== "ok" && !/bridge doctor/.test(log()), "a non-absolute bin is never run", J(d));
}

section("cloud row: this run's main.log lines (shared fixture)");
{
  const cloud = async () => (await read()).rows.cloud;
  reset();
  let c = await cloud();
  ok(c.status === "ok" && c.fact === "device keyed, computer tools offered", "the fixture's last line of this run is keyed with computer tools", J(c));
  const fixLines = retimed(FIX).split("\n");
  const lastKeyed = fixLines.map((l, i) => /device_id keyed/.test(l) ? i : -1).filter((i) => i >= 0).pop();
  const noLastKeyed = fixLines.slice(0, lastKeyed).join("\n");
  reset(); putLog(noLastKeyed);
  c = await cloud();
  ok(c.status === "action" && c.fact === "device keyless (row_pk_no_row) - TPM not accessible, see above",
    "keyless in this run beats the earlier run's keyed line", J(c));
  setDev("ok");
  c = await cloud();
  ok(c.status === "action" && c.fact === "device keyless (row_pk_no_row) - open the Cowork tab so claude.ai registers this computer's TPM key; if it stays keyless, run claude-desktop --diagnose",
    "keyless (row_pk_no_row) with the TPM accessible points to opening the Cowork tab", J(c));
  const tsNow = fmtTs(Date.now());
  reset(); setDev("ok"); putLog(tsNow + " [info] [remote-tools-device] connect frame sent: device_id keyless (row_pk_directory)\n");
  c = await cloud();
  ok(c.status === "action" && c.fact === "device keyless (row_pk_directory) - could not reach claude.ai to look up this computer's TPM key; check the connection and restart Claude, or run claude-desktop --diagnose",
    "keyless (row_pk_directory) with the TPM accessible points to connection/lookup failure", J(c));
  reset(); setDev("ok"); putLog(tsNow + " [info] [remote-tools-device] connect frame sent: device_id keyless (row_pk_enclave)\n");
  c = await cloud();
  ok(c.status === "action" && c.fact === "device keyless (row_pk_enclave) although the TPM is accessible - run claude-desktop --diagnose",
    "keyless with another reason and the TPM accessible keeps the generic diagnose warning", J(c));
  reset(); setDev("absent"); putLog(noLastKeyed);
  c = await cloud();
  ok(c.status === "na" && /no TPM 2\.0/.test(c.fact), "keyless without a TPM: Not available", J(c));
  reset(); putLog(retimed(FIX, procStart + 3600 * 1000 * -2));
  c = await cloud();
  ok(c.status === "unknown" && /^not reported yet in this run/.test(c.fact), "only earlier runs in the log: Unknown, not OK", J(c));
  reset(); rmSync(MAINLOG);
  c = await cloud();
  ok(c.status === "unknown" && c.fact === "main.log not found", "no main.log: Unknown", J(c));
  const now = fmtTs(Date.now());
  const keyedNoCu = now + " [info] [remote-tools-device] connecting DO bridge with: get_device_info, device_bash\n" +
    now + " [info] [remote-tools-device] connect frame sent: device_id keyed\n";
  reset(); putLog(keyedNoCu); setDecision({ wayland: true, backend: "fallback", bin: null, announceWayland: false });
  c = await cloud();
  ok(c.status === "na" && c.fact === "computer tools not offered: no first-party bridge usable on this Wayland session", "keyed, no computer tools, Wayland without a bridge", J(c));
  setDecision({});
  c = await cloud();
  ok(c.status === "na" && /withheld by the app/.test(c.fact), "keyed, no computer tools, otherwise: withheld", J(c));
  reset(); putLog(now + " [info] [remote-tools-device] connect frame sent: device_id keyed\n");
  c = await cloud();
  ok(c.status === "unknown", "keyed but no tool announce in this run: Unknown", J(c));
  reset(); putLog(now + " [info] [remote-tools-device] connect frame sent: device_id none\n");
  c = await cloud();
  ok(c.status === "action" && /^device keyless \(no device id\)/.test(c.fact), "device_id none: keyless", J(c));
  reset(); putLog("x".repeat(100) + "\n" + ("y".repeat(200) + "\n").repeat(4000) + retimed(FIX).split("\n").slice(-40).join("\n"));
  c = await cloud();
  ok(c.status === "ok", "a log over 512 KiB: the tail still holds this run's lines", J(c));
  reset(); putLog(fmtTs(Date.now() + 60000) + " [info] something\n");
  c = await cloud();
  ok(c.status === "unknown" && /rotated/.test(c.fact), "a log that starts after this run began: rotated, Unknown", J(c));
}

section("reset screen sharing");
{
  reset(); process.env.CLAUDE_LAUNCHER = LAUNCHER;
  let r = await m.call("cdb-cu-status:reset-screen-sharing", "--diagnose");
  ok(J(r) === J({ ok: true, lines: ["KWin screen sharing: forgot the remembered choice.", "GNOME screen sharing: nothing stored."] }),
    "runs $CLAUDE_LAUNCHER --reset-screen-sharing and returns its lines verbatim", J(r));
  ok(log().trim() === "launcher --reset-screen-sharing", "with exactly that argument", log());
  mode("launcher", "fail");
  r = await m.call("cdb-cu-status:reset-screen-sharing");
  ok(r.ok === false && /exit 1/.test(r.error) && /could not reset/.test(r.error), "a failing launcher: ok false with its output", J(r));
  delete process.env.CLAUDE_LAUNCHER;
  r = await m.call("cdb-cu-status:reset-screen-sharing");
  ok(r.ok === false && /CLAUDE_LAUNCHER/.test(r.error), "no CLAUDE_LAUNCHER: refused", J(r));
}

section("win32 build (downstream): every channel refuses");
{
  const w = load({ platform: "win32" });
  globalThis.__cdbCuPolicy = { loaded: () => true, allowReadable: () => true, allowHasEntry: () => true, allowApps: () => ["x"] };
  const outs = await Promise.all(["read", "tpm-enable", "tpm-disable", "reset-screen-sharing"].map((c) => w.call("cdb-cu-status:" + c)));
  delete globalThis.__cdbCuPolicy;
  ok(outs.every((o) => J(o) === J({ ok: false, error: "Computer Use status is Linux only" })), "Linux only, from every channel (no policy field, even with readers present)", J(outs));
}

section("helper (packaging/udev/cdb-tpm-access), run unprivileged");
if (!existsSync(HELPER)) {
  console.log("  SKIP helper not present yet");
} else {
  const run = (args, helper = HELPER) => spawnSync("/bin/sh", [helper, ...args], { encoding: "utf8" });
  // A root-owned copy under /tmp (an extracted build tree) is the case that matters;
  // this copy is the user's, and the location check refuses before the root check.
  const tmpTree = join(base, "tree", "resources", "linux-udev");
  mkdirSync(tmpTree, { recursive: true });
  const tmpHelper = join(tmpTree, "cdb-tpm-access");
  writeFileSync(tmpHelper, readFileSync(HELPER)); chmodSync(tmpHelper, 0o755);
  writeFileSync(join(tmpTree, "70-claude-desktop-extra-tpm.rules"), readFileSync(join(dirname(HELPER), "70-claude-desktop-extra-tpm.rules")));
  for (const verb of ["enable", "disable"]) {
    const r = run([verb], tmpHelper);
    ok(r.status === 5 && r.stdout === "" && /^cdb-tpm-access: refused: .* is not an installed claude-desktop-extra rule/.test(r.stderr),
      verb + " from a tree under " + dirname(base) + ": exit 5, nothing on stdout, no link", J([r.status, r.stdout, r.stderr]));
  }
  let r = run(["enable"]);
  ok(r.status === 5 && r.stdout === "", "enable from the source tree: exit 5", J([r.status, r.stderr]));
  for (const args of [[], ["bogus"], ["enable", "extra"]]) {
    r = run(args);
    ok(r.status === 2 && r.stdout === "", "usage " + J(args) + ": exit 2", J([r.status, r.stderr]));
  }
  // known_src(), spliced from the helper and run by /bin/sh: the rule paths it may link
  // and the link targets it may remove (dangling or not).
  const htext = readFileSync(HELPER, "utf8");
  const fn = (htext.match(/^known_src\(\) \{[\s\S]*?^\}$/m) || [""])[0];
  ok(fn.length > 100, "known_src() found in the helper");
  const R = "70-claude-desktop-extra-tpm.rules";
  ok(!readFileSync(RULE_PATHS, "utf8").includes(tmpTree), "the shared case list names no harness path");
  const known = (p) => spawnSync("/bin/sh", ["-c", "set -eu\nLC_ALL=C\nRULE=" + R + "\nPKG_SRC=/usr/lib/claude-desktop/resources/linux-udev/$RULE\n" +
    fn + '\nif known_src "$1"; then echo yes; else echo no; fi', "sh", p], { encoding: "utf8" }).stdout.trim();
  ok(known(tmpTree + "/" + R) === "no", "known_src: this harness's temp tree -> no");
}

section("one rule-path predicate: helper, main and launcher on the shared case list");
{
  const R = "70-claude-desktop-extra-tpm.rules";
  const htext = readFileSync(HELPER, "utf8");
  const hfn = (htext.match(/^known_src\(\) \{[\s\S]*?^\}$/m) || [""])[0];
  const msrc = readFileSync(MAIN_JS, "utf8");
  const grab = (re, what) => { const mm = msrc.match(re); if (!mm) throw new Error("not found in the module: " + what); return mm[0]; };
  const jsFn = vm.runInNewContext(
    grab(/^ {2}var __cdbEx_TPM_RULE = .*$/m, "__cdbEx_TPM_RULE") + "\n" +
    grab(/^ {2}var __cdbEx_TPM_RULE_DIRS = .*$/m, "__cdbEx_TPM_RULE_DIRS") + "\n" +
    grab(/^ {2}var __cdbEx_TPM_NIX_DIR_RE = .*$/m, "__cdbEx_TPM_NIX_DIR_RE") + "\n" +
    grab(/^ {2}function __cdbEx_cusKnownRule\(p\) \{[\s\S]*?^ {2}\}$/m, "__cdbEx_cusKnownRule") + "\n__cdbEx_cusKnownRule;",
    vm.createContext({ _path: require2("path") }));
  const lsrc = readFileSync(LAUNCHER_SH, "utf8");
  const lfn = (lsrc.match(/^_cdb_tpm_rule_ours\(\) \{[\s\S]*?^\}$/m) || [""])[0];
  ok(hfn.length > 100 && lfn.length > 100, "known_src() and _cdb_tpm_rule_ours() found");
  const rows = readFileSync(RULE_PATHS, "utf8").split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t"));
  ok(rows.length >= 20 && rows.every((r) => r.length === 3 && (r[0] === "yes" || r[0] === "no")), "the case list parses (" + rows.length + " cases)");
  // One shell per predicate for the whole list (the paths go in as arguments).
  const shLoop = (shell, prelude, fnText, call) => spawnSync(shell, ["-c", prelude + fnText +
    '\nfor p in "$@"; do if ' + call + ' "$p"; then echo yes; else echo no; fi; done', "x", ...rows.map((r) => r[1])],
    { encoding: "utf8" }).stdout.split("\n").slice(0, rows.length);
  const hOut = shLoop("/bin/sh", "set -eu\nLC_ALL=C\nRULE=" + R + "\nPKG_SRC=/usr/lib/claude-desktop/resources/linux-udev/$RULE\n", hfn, "known_src");
  const lOut = shLoop("bash", "", lfn, "_cdb_tpm_rule_ours");
  rows.forEach(([want, p, what], i) => {
    const j = jsFn(p) ? "yes" : "no";
    ok(hOut[i] === want && j === want && lOut[i] === want, want + ": " + what, "helper " + hOut[i] + ", main " + j + ", launcher " + lOut[i]);
  });
}

section("single sources: rule text, risk text, container markers");
{
  const htext = readFileSync(HELPER, "utf8");
  const msrc = readFileSync(MAIN_JS, "utf8");
  const fileText = readFileSync(RULE_FILE, "utf8");
  const hRule = (htext.match(/^RULE_TEXT='([^']*)'$/m) || [])[1];
  const jsRuleExpr = (msrc.match(/^ {2}var __cdbEx_TPM_RULE_TEXT = ([\s\S]*?);$/m) || [])[1];
  const jsRule = jsRuleExpr ? vm.runInNewContext("(" + jsRuleExpr + ")") : undefined;
  ok(typeof hRule === "string" && hRule === fileText, "the helper's RULE_TEXT is the shipped rule file, byte for byte", J([hRule, fileText]));
  ok(jsRule === fileText, "__cdbEx_TPM_RULE_TEXT is the shipped rule file, byte for byte", J([jsRule, fileText]));
  ok(/^SUBSYSTEM=="tpmrm", KERNEL=="tpmrm\[0-9\]\*", ACTION!="remove", TAG\+="uaccess"$/m.test(fileText) && !/tpm0"|RUN|PROGRAM|IMPORT/.test(fileText),
    "the rule tags only tpmrm nodes with uaccess, and runs nothing");
  // The copy command an AppImage user runs writes exactly that file.
  reset(); process.env.CLAUDE_APPIMAGE_PATH = "/x.AppImage";
  const en = (await read()).actions.tpmEnable;
  const pr = en && en.kind === "command" ? en.text.split("\n").find((l) => l.startsWith("printf ")) : "";
  const printed = pr ? spawnSync("/bin/sh", ["-c", pr.slice(0, pr.indexOf(" | sudo tee "))], { encoding: "utf8" }).stdout : null;
  ok(printed === fileText, "the AppImage tee command writes the shipped rule file, byte for byte", J([pr, printed]));
  reset();
  const page = readFileSync(PAGE_JS, "utf8");
  const pageRisk = (page.match(/^ {2}var CUS_TPM_RISK = (\[[\s\S]*?\n {2}\]);$/m) || [])[1];
  ok(!!pageRisk && !/__cdbEx_CUS_TPM_RISK/.test(msrc),
    "the full risk text has one home, the page (the dialog points there instead of repeating it)");
  const risk = pageRisk ? JSON.parse(pageRisk) : [];
  const riskText = risk.join(" ");
  ok(/every account that logs in at this computer's screen/.test(riskText) && /\/dev\/tpmrm0, never to \/dev\/tpm0/.test(riskText) &&
    /clearing it/.test(riskText) && /dictionary-attack lockout/.test(riskText) && /setting its owner or lockout password/.test(riskText) && !/tss/.test(riskText),
    "the risk text: every seat account, tpmrm0 only, clear/lockout/owner, no tss comparison");
  // An owner password breaks the app's own key (its CreatePrimary uses the owner
  // hierarchy with an empty password); a lockout password is what stops a clear.
  ok(/sudo tpm2_changeauth -c lockout YOUR_PASSWORD\. Do not set an owner password for this/.test(risk[2]) && !/changeauth/.test(msrc) &&
    /risk: CUS_TPM_RISK,/.test(page), "the TPM advice is in Details of the page's TPM access row: the lockout password, never an owner password; no dialog carries it", J(risk[2]));
  ok(!/changeauth -c owner(?! -p OLD_PASSWORD")|changeauth -c lockout(?! YOUR_PASSWORD)/.test(page + msrc), "no command that sets an owner password or an empty lockout password is left");
  const hMarks = ((htext.match(/^CONTAINER_MARKERS='([^']*)'$/m) || [])[1] || "").split("\n");
  const jMarks = JSON.parse((msrc.match(/^ {2}var __cdbEx_CUS_CONTAINER = (\[.*\]);$/m) || [])[1] || "null");
  ok(J(hMarks) === J(jMarks) && J(jMarks) === J(["/run/systemd/container", "/.dockerenv", "/run/.containerenv", "/.flatpak-info"]),
    "one container marker list in the helper and main", J([hMarks, jMarks]));
}

{
  const htext = readFileSync(HELPER, "utf8");
  ok(/\[ "\$1" = \/nix\/store \] && \[ \$\(\(_m & 01000\)\) -ne 0 \]/.test(htext) && !/dirs: unless sticky/.test(htext),
    "the helper's sticky exception is /nix/store only");
}

section("ask before Computer Use controls an app: switch and screenshot facts");
{
  const J1 = join(userData, "claude-desktop-extra.json");
  const JC = join(userData, "claude-desktop-extra.jsonc");
  const saved = [J1, JC].map((f) => (existsSync(f) ? readFileSync(f, "utf8") : null));
  rmSync(J1, { force: true }); rmSync(JC, { force: true });
  ok(typeof m.handlers["cdb-cu-ask:read"] === "function" && typeof m.handlers["cdb-cu-ask:set"] === "function", "both cdb-cu-ask channels are registered");
  let r = await m.call("cdb-cu-ask:read");
  ok(r.ok === true && r.enabled === true && r.lockedByJsonc === null, "on by default (no key)", J(r));
  ok(typeof globalThis.__cdbCuAskBeforeControl === "function" && globalThis.__cdbCuAskBeforeControl() === true, "the tool-side helper says on");
  r = await m.call("cdb-cu-ask:set", "no");
  ok(r.ok === false && /boolean/.test(r.error), "a non-boolean is refused", J(r));
  r = await m.call("cdb-cu-ask:set", false);
  ok(r.ok === true && r.enabled === false && JSON.parse(readFileSync(J1, "utf8")).computerUseAskBeforeControl === false, "off writes an explicit false", J(r));
  ok(globalThis.__cdbCuAskBeforeControl() === false && (await m.call("cdb-cu-ask:read")).enabled === false, "and the helper and the read say off");
  r = await m.call("cdb-cu-ask:set", true);
  ok(r.ok === true && !("computerUseAskBeforeControl" in JSON.parse(readFileSync(J1, "utf8"))), "on again removes the key (the default)");
  writeFileSync(JC, '{ // hand-edited\n "computerUseAskBeforeControl": false }');
  r = await m.call("cdb-cu-ask:read");
  ok(r.enabled === false && r.lockedByJsonc === true, "a .jsonc boolean wins and locks", J(r));
  r = await m.call("cdb-cu-ask:set", true);
  ok(r.ok === false && r.lockedByJsonc === true, "and the switch cannot override it", J(r));
  rmSync(JC, { force: true });

  // O5: the tool side asks on every tool call: the answer is cached (no file
  // read per call, re-read when a file's mtime / size moved), so a write of
  // ours and a hand edit are both seen at once.
  {
    const fsm = require2("fs");
    const realRead = fsm.readFileSync;
    let reads = 0;
    fsm.readFileSync = function (f, ...a) { if (String(f).startsWith(userData)) reads++; return realRead.call(this, f, ...a); };
    try {
      globalThis.__cdbCuAskBeforeControl();
      reads = 0;
      for (let i = 0; i < 200; i++) globalThis.__cdbCuAskBeforeControl();
      ok(reads === 0, "O5: 200 helper calls read no config file (cached)", reads);
      await m.call("cdb-cu-ask:set", false);
      ok(globalThis.__cdbCuAskBeforeControl() === false, "O5: our own write is seen at once");
      await m.call("cdb-cu-ask:set", true);
      ok(globalThis.__cdbCuAskBeforeControl() === true, "O5: and back");
      writeFileSync(JC, '{ "computerUseAskBeforeControl": false }');
      ok(globalThis.__cdbCuAskBeforeControl() === false, "O5: a hand edit is seen");
      rmSync(JC, { force: true });
      ok(globalThis.__cdbCuAskBeforeControl() === true, "O5: and its removal");
      reads = 0;
      for (let i = 0; i < 50; i++) globalThis.__cdbCuAskBeforeControl();
      ok(reads === 0, "O5: and cached again", reads);
    } finally { fsm.readFileSync = realRead; rmSync(JC, { force: true }); }
  }

  // The status read carries what screenshots show, from the running executor.
  reset();
  const savedDesk = process.env.XDG_CURRENT_DESKTOP;
  delete process.env.XDG_CURRENT_DESKTOP;
  delete globalThis.__cuKwinMode;
  globalThis.__linuxExecutor = { capabilitiesNow: () => ({ screenshotFiltering: "mask", backend: "x11-bridge", hitTest: "native" }) };
  let st = await read();
  ok(J(st.screenshots) === J({ ask: true, kwin: false, filtering: "filtered", gaps: [], session: "X11", backend: "x11-bridge", glow: null }), "mask -> filtered", J(st.screenshots));
  // R2: the last capture's own answer wins over the capability probe; O3: gaps
  globalThis.__linuxExecutor = { capabilitiesNow: () => ({ screenshotFiltering: "mask", backend: "x11-bridge", hitTest: "native" }), __lastCapture: () => ({ filtering: "none", gaps: [], at: 1 }) };
  st = await read();
  ok(st.screenshots.filtering === "whole", "R2: the last capture was unmasked -> whole, whatever the probe says", J(st.screenshots));
  globalThis.__linuxExecutor = { capabilitiesNow: () => ({ screenshotFiltering: "mask", screenshotMaskGaps: ["popups"], backend: "wlroots-bridge", hitTest: "native" }), __lastCapture: () => null };
  st = await read();
  ok(st.screenshots.filtering === "filtered" && J(st.screenshots.gaps) === J(["popups"]), "O3: before a capture: the probe, with its mask gaps", J(st.screenshots));
  globalThis.__linuxExecutor = { capabilitiesNow: () => ({ screenshotFiltering: "none", backend: "wlroots-bridge" }), __lastCapture: () => ({ filtering: "mask", gaps: ["popups", "layer_shell_top_overlay"], at: 1 }) };
  st = await read();
  ok(st.screenshots.filtering === "filtered" && J(st.screenshots.gaps) === J(["popups", "layer_shell_top_overlay"]), "R2/O3: a masked last capture with gaps", J(st.screenshots));
  globalThis.__linuxExecutor = { capabilitiesNow: () => ({ screenshotFiltering: "none", backend: "gnome-portal-bridge", hitTest: "none" }) };
  setDecision({ wayland: true, backend: "gnome-portal-bridge" });
  process.env.XDG_CURRENT_DESKTOP = "GNOME";
  st = await read();
  ok(st.screenshots.filtering === "whole" && st.screenshots.session === "GNOME Wayland", "none -> whole, with the session", J(st.screenshots));
  await m.call("cdb-cu-ask:set", false);
  st = await read();
  ok(st.screenshots.ask === false, "the switch is reported", J(st.screenshots));
  await m.call("cdb-cu-ask:set", true);
  globalThis.__linuxExecutor = { capabilities: { screenshotFiltering: "native", platform: "linux" } };
  globalThis.__cuKwinMode = true;
  st = await read();
  ok(st.screenshots.kwin === true && st.screenshots.filtering === "filtered", "kwin mode: its static capabilities", J(st.screenshots));
  delete globalThis.__cuKwinMode;
  delete globalThis.__linuxExecutor;
  st = await read();
  ok(st.screenshots.filtering === "unknown", "no executor -> unknown", J(st.screenshots));
  globalThis.__linuxExecutor = { capabilitiesNow: () => { throw new Error("boom"); } };
  st = await read();
  ok(st.ok === true && st.screenshots.filtering === "unknown", "a throwing executor -> unknown, the read still answers", J(st.screenshots));
  delete globalThis.__linuxExecutor;

  // The policy gates of upstream's enable gate (sub-patch 11 publishes their
  // readers as globalThis.__cdbCuPolicy): allowed-apps list, the managed
  // computerUseEnabled key, the compliance (HIPAA) restriction.
  {
    const U = { state: "unknown" };
    const pol = (o) => ({ loaded: () => true, allowReadable: () => true, allowHasEntry: () => false, allowApps: () => null,
      managedAllows: () => true, managedUnreadable: () => false, hipaa: () => false, wayland: () => false, sshCliDeny: () => false, ...o });
    delete globalThis.__cdbCuPolicy;
    st = await read();
    ok(J(st.policy) === J({ allowedApps: U, managed: U, compliance: U, sshCli: U }), "no readers published: every gate unknown (never none)", J(st.policy));
    globalThis.__cdbCuPolicy = pol({});
    st = await read();
    ok(J(st.policy) === J({ allowedApps: { state: "none" }, managed: { state: "none" }, compliance: { state: "none" }, sshCli: { state: "off" } }), "nothing active: none x3, SSH rule off", J(st.policy));
    globalThis.__cdbCuPolicy = pol({ allowHasEntry: () => true, allowApps: () => ["org.gnome.Calculator", " firefox ", 7, "", "<img src=x onerror=alert(1)>"] });
    st = await read();
    ok(J(st.policy.allowedApps) === J({ state: "list", count: 3, apps: ["org.gnome.Calculator", "firefox", "<img src=x onerror=alert(1)>"], effect: "off-cannot-enforce" }), "list on X11: count, ids as given (strings only, trimmed), off: cannot enforce", J(st.policy.allowedApps));
    globalThis.__cdbCuPolicy = pol({ allowHasEntry: () => true, allowApps: () => ["a"], wayland: () => true });
    st = await read();
    ok(st.policy.allowedApps.effect === "off-wayland", "list on Wayland: off, as Anthropic's build", J(st.policy.allowedApps));
    globalThis.__cdbCuPolicy = pol({ allowHasEntry: () => true, allowApps: () => ["a"], wayland: () => { throw new Error("boom"); } });
    st = await read();
    ok(st.policy.allowedApps.state === "list" && st.policy.allowedApps.effect === "off", "list, session kind unreadable: off, no claim about why", J(st.policy.allowedApps));
    globalThis.__cdbCuPolicy = pol({ allowHasEntry: () => true, allowApps: () => Array.from({ length: 30 }, (_, i) => "app" + i + "x".repeat(200)) });
    st = await read();
    ok(st.policy.allowedApps.count === 30 && st.policy.allowedApps.apps.length === 20 && st.policy.allowedApps.apps.every((x) => x.length === 120), "list: at most 20 ids, 120 chars each, the full count", J([st.policy.allowedApps.count, st.policy.allowedApps.apps.length]));
    globalThis.__cdbCuPolicy = pol({ allowReadable: () => false });
    st = await read();
    ok(st.policy.allowedApps.state === "unreadable", "unreadable value -> unreadable", J(st.policy));
    globalThis.__cdbCuPolicy = pol({ loaded: () => false, allowReadable: () => true, allowHasEntry: () => false });
    st = await read();
    ok(st.policy.allowedApps.state === "unknown", "server values not loaded yet -> unknown, not none", J(st.policy));
    globalThis.__cdbCuPolicy = pol({ allowHasEntry: () => { throw new Error("boom"); }, managedAllows: () => { throw new Error("boom"); }, hipaa: () => { throw new Error("boom"); } });
    st = await read();
    ok(st.ok === true && J(st.policy) === J({ allowedApps: U, managed: U, compliance: U, sshCli: { state: "off" } }), "throwing readers -> unknown, the read still answers", J(st.policy));
    globalThis.__cdbCuPolicy = pol({ sshCliDeny: () => true });
    st = await read();
    ok(st.policy.sshCli.state === "on", "SSH-host rule on", J(st.policy.sshCli));
    globalThis.__cdbCuPolicy = pol({ sshCliDeny: () => { throw new Error("boom"); } });
    st = await read();
    ok(st.policy.sshCli.state === "unknown", "SSH-host rule reader throws -> unknown", J(st.policy.sshCli));
    globalThis.__cdbCuPolicy = pol({ loaded: () => false, sshCliDeny: () => false });
    st = await read();
    ok(st.policy.sshCli.state === "unknown", "SSH-host rule before the server values loaded -> unknown", J(st.policy.sshCli));
    globalThis.__cdbCuPolicy = pol({ managedAllows: () => false });
    st = await read();
    ok(st.policy.managed.state === "off", "computerUseEnabled false -> managed off", J(st.policy));
    globalThis.__cdbCuPolicy = pol({ managedAllows: () => false, managedUnreadable: () => true });
    st = await read();
    ok(st.policy.managed.state === "unreadable", "device management unreadable at start -> managed unreadable", J(st.policy));
    globalThis.__cdbCuPolicy = pol({ hipaa: () => true });
    st = await read();
    ok(st.policy.compliance.state === "restricted", "compliance restricted", J(st.policy));
    globalThis.__cdbCuPolicy = pol({ hipaa: () => true, managedAllows: () => false, allowHasEntry: () => true, allowApps: () => ["a"] });
    st = await read();
    ok(J(st.policy) === J({ allowedApps: { state: "list", count: 1, apps: ["a"], effect: "off-cannot-enforce" }, managed: { state: "off" }, compliance: { state: "restricted" }, sshCli: { state: "off" } }), "several at once", J(st.policy));
    globalThis.__cdbCuPolicy = { loaded: () => true };
    st = await read();
    ok(J(st.policy) === J({ allowedApps: U, managed: U, compliance: U, sshCli: U }), "missing readers -> unknown", J(st.policy));
    delete globalThis.__cdbCuPolicy;
    // Who holds Computer Use: upstream's lock instance (sub-patch 4b publishes it).
    delete globalThis.__cdbCuLock;
    st = await read();
    ok(J(st.lock) === J({ state: "free" }), "lock never taken in this run -> free", J(st.lock));
    globalThis.__cdbCuLock = { currentHolder: undefined };
    st = await read();
    ok(J(st.lock) === J({ state: "free" }), "lock released -> free", J(st.lock));
    globalThis.__cdbCuLock = { currentHolder: "local_abc" };
    st = await read();
    ok(J(st.lock) === J({ state: "held", kind: "code" }), "held by a Code session (local_ id)", J(st.lock));
    globalThis.__cdbCuLock = { currentHolder: "cse_123" };
    st = await read();
    ok(J(st.lock) === J({ state: "held", kind: "session" }), "held by another session", J(st.lock));
    globalThis.__cdbCuLock = { get currentHolder() { throw new Error("boom"); } };
    st = await read();
    ok(J(st.lock) === J({ state: "unknown" }), "throwing lock -> unknown", J(st.lock));
    globalThis.__cdbCuLock = null;
    st = await read();
    ok(J(st.lock) === J({ state: "unknown" }), "a non-object lock -> unknown", J(st.lock));
    delete globalThis.__cdbCuLock;
  }
  if (savedDesk === undefined) delete process.env.XDG_CURRENT_DESKTOP; else process.env.XDG_CURRENT_DESKTOP = savedDesk;
  reset();
  [J1, JC].forEach((f, i) => { if (saved[i] === null) rmSync(f, { force: true }); else writeFileSync(f, saved[i]); });

  // win32 (the downstream Windows build): a plain refusal, no file access.
  const w = load({ platform: "win32" });
  r = await w.call("cdb-cu-ask:read");
  ok(r.ok === false && /Linux only/.test(r.error), "win32: cdb-cu-ask answers Linux only", J(r));
}

section("System info in the side panel: switch, unit and sample on Linux");
{
  const J1 = join(userData, "claude-desktop-extra.json");
  const JC = join(userData, "claude-desktop-extra.jsonc");
  const saved = [J1, JC].map((f) => (existsSync(f) ? readFileSync(f, "utf8") : null));
  rmSync(J1, { force: true }); rmSync(JC, { force: true });
  let refreshes = 0;
  const sampled = [];
  globalThis.__cdbSystemInfoRefresh = () => { refreshes++; };
  let r = await m.call("cdb-system-info:read");
  ok(r.ok === true && r.enabled === false && r.lockedByJsonc === null, "off by default", J(r));
  r = await m.call("cdb-system-info:set", "yes");
  ok(r.ok === false && /boolean/.test(r.error), "a non-boolean is refused", J(r));
  r = await m.call("cdb-system-info:set", true);
  ok(r.ok === true && JSON.parse(readFileSync(J1, "utf8")).systemInfo === true && refreshes === 1, "on writes systemInfo: true and refreshes open pages", J(r));
  r = await m.call("cdb-system-info:unit-read");
  ok(r.ok === true && r.unit === "F", "the unit is Fahrenheit by default", J(r));
  r = await m.call("cdb-system-info:unit-set", "K");
  ok(r.ok === false && refreshes === 1, "a unit other than F or C is refused", J(r));
  r = await m.call("cdb-system-info:unit-set", "C");
  ok(r.ok === true && JSON.parse(readFileSync(J1, "utf8")).systemInfoTempUnit === "C" && refreshes === 2, "Celsius is saved and refreshes", J(r));
  r = await m.call("cdb-system-info:unit-set", "F");
  ok(r.ok === true && !("systemInfoTempUnit" in JSON.parse(readFileSync(J1, "utf8"))), "Fahrenheit removes the key again", J(r));
  writeFileSync(JC, '{ "systemInfo": false, "systemInfoTempUnit": "C" }');
  r = await m.call("cdb-system-info:read");
  ok(r.enabled === false && r.lockedByJsonc === true, "a .jsonc value wins and locks the switch", J(r));
  r = await m.call("cdb-system-info:set", true);
  ok(r.ok === false && r.lockedByJsonc === true, "and the switch cannot override it", J(r));
  r = await m.call("cdb-system-info:unit-set", "F");
  ok(r.ok === false && r.lockedByJsonc === true, "nor the unit", J(r));
  rmSync(JC, { force: true });
  delete globalThis.__cdbSystemInfoSample;
  r = await m.call("cdb-system-info:sample", "~");
  ok(r.ok === false && /not installed/.test(r.error), "sample without the community module: not installed", J(r));
  globalThis.__cdbSystemInfoSample = (f) => { sampled.push(f); return Promise.resolve({ ok: true }); };
  await m.call("cdb-system-info:sample", "~/Documents/x");
  await m.call("cdb-system-info:sample", { path: "/" });
  await m.call("cdb-system-info:sample", "x".repeat(4097));
  await m.call("cdb-system-info:sample", "/a\0b");
  ok(J(sampled) === J(["~/Documents/x", "", "", ""]), "the folder is passed through; anything else becomes the home folder", J(sampled));
  r = await m.callAs({ sender: { isDestroyed: () => false, getURL: () => "https://evil.example/" }, senderFrame: { parent: null } }, "cdb-system-info:sample", "~");
  ok(r.ok === false && /unrecognized sender/.test(r.error) && sampled.length === 4, "a foreign origin is refused before the sampler", J(r));
  const mkEv = (isFake) => ({ sender: { isFake, isDestroyed: () => false, getURL: () => "https://claude.ai/code" }, senderFrame: { parent: null } });
  const prevWin = { ...FAKE_WIN };
  for (const k of Object.keys(FAKE_WIN)) delete FAKE_WIN[k];
  Object.assign(FAKE_WIN, { isDestroyed: () => false, isVisible: () => false, isMinimized: () => false });
  r = await m.callAs(mkEv(true), "cdb-system-info:sample", "~");
  ok(r.ok === false && r.error === "window hidden" && sampled.length === 4, "a hidden window is answered without sampling", J(r));
  FAKE_WIN.isVisible = () => true; FAKE_WIN.isMinimized = () => true;
  r = await m.callAs(mkEv(true), "cdb-system-info:sample", "~");
  ok(r.ok === false && r.error === "window hidden" && sampled.length === 4, "a minimized window is answered without sampling", J(r));
  FAKE_WIN.isMinimized = () => false;
  r = await m.callAs(mkEv(true), "cdb-system-info:sample", "~/v");
  ok(r.ok === true && sampled.length === 5 && sampled[4] === "~/v", "a visible window is sampled", J(r));
  r = await m.callAs(mkEv(false), "cdb-system-info:sample", "~");
  ok(r.ok === true && sampled.length === 6, "a window that cannot be found fails open and is sampled", J(r));
  for (const k of Object.keys(FAKE_WIN)) delete FAKE_WIN[k];
  Object.assign(FAKE_WIN, prevWin);
  delete globalThis.__cdbSystemInfoSample;
  delete globalThis.__cdbSystemInfoRefresh;
  [J1, JC].forEach((f, i) => { if (saved[i] === null) rmSync(f, { force: true }); else writeFileSync(f, saved[i]); });
}

section("Computer Use: show the glow (switch, reader, status fact)");
{
  const J1 = join(userData, "claude-desktop-extra.json");
  const JC = join(userData, "claude-desktop-extra.jsonc");
  const saved = [J1, JC].map((f) => (existsSync(f) ? readFileSync(f, "utf8") : null));
  rmSync(J1, { force: true }); rmSync(JC, { force: true });
  ok(typeof m.handlers["cdb-cu-glow:read"] === "function" && typeof m.handlers["cdb-cu-glow:set"] === "function", "both cdb-cu-glow channels are registered");
  let r = await m.call("cdb-cu-glow:read");
  ok(r.ok === true && r.enabled === true && r.lockedByJsonc === null, "on by default (no key)", J(r));
  ok(typeof globalThis.__cdbCuGlowEnabled === "function" && globalThis.__cdbCuGlowEnabled() === true, "the executor-side reader says on");
  r = await m.call("cdb-cu-glow:set", 0);
  ok(r.ok === false && /boolean/.test(r.error), "a non-boolean is refused", J(r));
  r = await m.call("cdb-cu-glow:set", false);
  ok(r.ok === true && r.enabled === false && JSON.parse(readFileSync(J1, "utf8")).computerUseGlow === false, "off writes computerUseGlow: false", J(r));
  ok(globalThis.__cdbCuGlowEnabled() === false && (await m.call("cdb-cu-glow:read")).enabled === false, "the reader sees it at once (cache dropped by the write)");
  r = await m.call("cdb-cu-glow:set", true);
  ok(r.ok === true && !("computerUseGlow" in JSON.parse(readFileSync(J1, "utf8"))) && globalThis.__cdbCuGlowEnabled() === true, "on again removes the key");
  writeFileSync(JC, '{ "computerUseGlow": false }');
  r = await m.call("cdb-cu-glow:read");
  ok(r.enabled === false && r.lockedByJsonc === true && globalThis.__cdbCuGlowEnabled() === false, "a .jsonc boolean wins, locks, and the reader follows a hand edit", J(r));
  r = await m.call("cdb-cu-glow:set", true);
  ok(r.ok === false && r.lockedByJsonc === true, "and the switch cannot override it", J(r));
  rmSync(JC, { force: true });
  ok(globalThis.__cdbCuGlowEnabled() === true, "the .jsonc removed: on again");
  // The status fact: what draws the glow on this session.
  reset();
  delete globalThis.__cuKwinMode;
  globalThis.__linuxExecutor = { capabilitiesNow: () => ({ screenshotFiltering: "none", backend: "wlroots-bridge" }), __glowNow: () => ({ where: "overlay", bridge: "wlroots-bridge" }) };
  let st = await read();
  ok(st.screenshots.glow === "overlay", "the executor's __glowNow() answer is the glow fact", J(st.screenshots));
  globalThis.__linuxExecutor = { capabilitiesNow: () => ({ screenshotFiltering: "none" }) };
  st = await read();
  ok(st.screenshots.glow === null, "an executor without __glowNow: null (unknown)", J(st.screenshots));
  globalThis.__linuxExecutor = { capabilities: { screenshotFiltering: "native", platform: "linux" } };
  globalThis.__cuKwinMode = true;
  st = await read();
  ok(st.screenshots.glow === "kwin", "kwin mode, an executor without __glowNow: its bridge's own glow", J(st.screenshots));
  globalThis.__linuxExecutor = { capabilities: { screenshotFiltering: "native", platform: "linux" }, __glowNow: () => ({ where: "overlay", bridge: "kwin-portal-bridge" }) };
  st = await read();
  ok(st.screenshots.glow === "overlay", "kwin mode: the kwin executor's __glowNow() answer (the shared overlay)", J(st.screenshots));
  globalThis.__linuxExecutor = { capabilities: { screenshotFiltering: "native", platform: "linux" }, __glowNow: () => ({ where: "kwin", bridge: "kwin-portal-bridge" }) };
  st = await read();
  ok(st.screenshots.glow === "kwin", "kwin mode: an older bridge's own glow, from __glowNow()", J(st.screenshots));
  delete globalThis.__cuKwinMode;
  delete globalThis.__linuxExecutor;
  reset();
  [J1, JC].forEach((f, i) => { if (saved[i] === null) rmSync(f, { force: true }); else writeFileSync(f, saved[i]); });
  const w = load({ platform: "win32" });
  r = await w.call("cdb-cu-glow:read");
  ok(r.ok === false && /Linux only/.test(r.error), "win32: cdb-cu-glow answers Linux only", J(r));
}


// --- Cowork (Linux): local VM rows, KVM access, icon facts, settings deep link ---------
const RELEASE = (await import("node:os")).release();
function setNode(path, state) {
  rmSync(path, { force: true });
  if (state === "absent") return;
  writeFileSync(path, "");
  chmodSync(path, state === "ok" ? 0o600 : 0o040);
}
function setKLinks(rule, conf) {
  for (const [lnk, src, st] of [[KLINK, KSRC, rule], [MLINK, MSRC, conf]]) {
    rmSync(lnk, { force: true });
    if (st === "ours") symlinkSync(src, lnk);
    else if (st === "stale") symlinkSync("/nix/store/0000000000000000000000000000000z-cdb-gone/lib/claude-desktop/resources/linux-udev/" + src.split("/").pop(), lnk);
    else if (st === "foreign") symlinkSync("/dev/null", lnk);
    else if (st === "file") writeFileSync(lnk, "x\n");
  }
}
function setModules(present) {
  rmSync(MODDIR, { recursive: true, force: true });
  if (present) mkdirSync(join(MODDIR, RELEASE), { recursive: true });
}
// A fake /proc: the app (SELF_PID) -> a zygote-like child -> the VM helper -> QEMU,
// plus a QEMU that belongs to someone else (parent 1). comm may hold spaces and ")".
function setProc(tree) {
  rmSync(PROC, { recursive: true, force: true });
  if (tree === "none") return;
  mkdirSync(PROC, { recursive: true });
  writeFileSync(join(PROC, "uptime"), "1 1\n");
  const procs = [["1", "0", "systemd", "/usr/lib/systemd/systemd"], [SELF_PID, "1", "claude", "/usr/lib/claude-desktop/claude"],
    ["4001", SELF_PID, "claude (x) y", "/usr/lib/claude-desktop/claude"], ["5000", "1", "qemu-system-x86", "/usr/bin/qemu-system-x86_64"]];
  // The bundled helper runs whenever the app does; only its QEMU child means a VM.
  if (tree !== "plain") procs.push(["4002", "4001", "cowork-linux-he", "/usr/lib/claude-desktop/resources/cowork-linux-helper"]);
  if (tree === "qemu" || tree === "many") procs.push(["4003", "4002", "qemu-system-x86", "/usr/bin/qemu-system-x86_64 (deleted)"]);
  if (tree === "eacces") procs.push(["4005", "4002", "qemu-system-x86", "/usr/bin/qemu-system-x86_64"]);
  // Enough unrelated processes that the walk needs several batches.
  if (tree === "many") for (let i = 0; i < 300; i++) procs.push([String(6000 + i), "1", "bash", "/usr/bin/bash"]);
  for (const [pid, ppid, comm, exe] of procs) {
    mkdirSync(join(PROC, pid));
    writeFileSync(join(PROC, pid, "stat"), pid + " (" + comm + ") S " + ppid + " " + ppid + " 0 0 -1\n");
    symlinkSync(exe, join(PROC, pid, "exe"));
  }
}
const PROBE_OK = { qemuPath: "/usr/bin/qemu-system-x86_64", firmwarePath: "/usr/share/OVMF/OVMF_CODE_4M.fd",
  virtiofsdPath: "/usr/libexec/virtiofsd", virtiofsdAptInstallable: false, helperBinaryPath: "/x", smolBinPath: "/y",
  helperSocketPeerCredentialCheckAvailable: true, kvm: "ok" };
function setProbe(v) {
  if (v === undefined) { delete globalThis.__cdbCoworkVmProbe; return; }
  globalThis.__cdbCoworkVmProbe = function () { return v; };
}
function resetKvm() {
  setNode(KDEV, "ok"); setNode(VDEV, "ok"); setKLinks("absent", "absent"); setModules(true); setProc("none");
  setProbe(PROBE_OK); mode("khelper", "enabled");
  delete globalThis.__cdbNavigation;
}
const sender3p = { sender: { isFake: true, isDestroyed: () => false, getURL: () => "app://localhost/settings" }, senderFrame: { parent: null } };
const krm = (...nodes) => "sudo rm -f " + KLINK + " " + MLINK + "\nsudo udevadm control --reload\n" +
  "sudo udevadm trigger --action=change --subsystem-match=misc --sysname-match=kvm --sysname-match=vhost-vsock\nsudo udevadm settle --timeout=10\nsudo setfacl -b " + nodes.join(" ");
const kpkAct = (verb, off) => {
  const a = { kind: "pkexec", command: PKEXEC_FAKE + " " + KHELPER_FAKE + " " + verb, link: KLINK, mlink: MLINK };
  if (verb === "enable") {
    Object.assign(a, { apply: "modprobe vhost_vsock\nudevadm control --reload\nudevadm trigger --action=change --subsystem-match=misc --sysname-match=kvm --sysname-match=vhost-vsock",
      target: KSRC, rule: 'SUBSYSTEM=="misc", KERNEL=="kvm", ACTION!="remove", TAG+="uaccess"\nSUBSYSTEM=="misc", KERNEL=="vhost-vsock", ACTION!="remove", TAG+="uaccess"',
      mtarget: MSRC, mconf: "vhost_vsock", undo: PKEXEC_FAKE + " " + KHELPER_FAKE + " disable",
      undoManual: krm(KDEV, VDEV) });
  }
  if (off) a.disabled = off;
  return J(a);
};
const K_NOOP_EN = "Already enabled - the rule and module links are installed";
const K_NOOP_DIS = "Nothing to remove - no link from this package is installed";

section("Cowork (Linux): 1P / 3P by the sender's origin");
{
  reset(); resetKvm();
  let r = await read();
  ok(r.ok && r.mode === "1p" && r.rows.tpm.fact !== "Not used in 3P mode" && !!r.actions.tpmEnable, "a claude.ai sender: 1P, the TPM rows as before", J([r.mode, r.rows.tpm]));
  r = await m.callAs(sender3p, "cdb-cu-status:read");
  ok(r.ok && r.mode === "3p" && J(r.rows.tpm) === J({ status: "na", fact: "Not used in 3P mode", note: r.rows.tpm.note }) && r.rows.tpm.note.length > 20 &&
    r.rows.cloud.status === "na" && r.rows.cloud.fact === "Not used in 3P mode" &&
    r.actions.tpmEnable === null && r.actions.tpmDisable === null && r.actions.restart === false && r.actions.tssCommand === null,
    "the 3P window (app://localhost): device key and cloud rows Not used in 3P mode, no TPM action", J([r.rows.tpm, r.rows.cloud, r.actions]));
  ok(r.rows.kvm.status === "ok" && r.rows.desktop && typeof r.rows.desktop.status === "string", "3P: the local VM and desktop rows stay live", J(r.rows.kvm));
}

section("Cowork (Linux): the local VM probe, ported from upstream (vm.now and the rows)");
{
  const cases = [
    // kvm, vsock, modules, now, kvm row, vsock row
    ["absent", "ok", true, "missing", ["na", /^missing - enable virtualization/], ["ok", /accessible$/]],
    ["denied", "ok", true, "no_permission", ["action", /^no permission \(.+:.+ 40\)$/], ["ok", /accessible$/]],
    ["ok", "denied", true, "no_permission", ["ok", /accessible/], ["action", /^no permission \(/]],
    ["ok", "absent", true, "vsock_module_missing", ["ok", /accessible/], ["action", /^module not loaded \(vhost_vsock\)$/]],
    ["ok", "absent", false, "vsock_kernel_unsupported", ["ok", /accessible/], ["na", /^kernel without vhost-vsock$/]],
    ["absent", "absent", false, "missing", ["na", /missing/], ["na", /kernel without/]],
    ["ok", "ok", true, "ok", ["ok", /accessible/], ["ok", /accessible$/]]
  ];
  for (const [kv, vs, mods, now, kr, vr] of cases) {
    reset(); resetKvm(); setNode(KDEV, kv); setNode(VDEV, vs); setModules(mods);
    const r = await read();
    const tag = "kvm " + kv + ", vsock " + vs + ", modules " + (mods ? "present" : "absent") + ": ";
    ok(r.vm && r.vm.now === now, tag + "now " + now, J(r.vm));
    ok(r.rows.kvm.status === kr[0] && kr[1].test(r.rows.kvm.fact), tag + "kvm row " + kr[0] + " / " + r.rows.kvm.fact, J(r.rows.kvm));
    ok(r.rows.vsock.status === vr[0] && vr[1].test(r.rows.vsock.fact), tag + "vsock row " + vr[0] + " / " + r.rows.vsock.fact, J(r.rows.vsock));
    ok((r.actions.vsockCommand === "sudo modprobe vhost_vsock") === (vs === "absent" && mods), tag + "the modprobe command only when the module is not loaded", J(r.actions.vsockCommand));
    ok((kv === "absent") === (r.actions.kvmEnable === null && r.actions.kvmDisable === null), tag + "KVM actions only where /dev/kvm exists", J([r.actions.kvmEnable && r.actions.kvmEnable.kind]));
    ok((kv === "denied") === /^sudo usermod -aG \S+ "\$USER"$/.test(r.actions.kvmGroupCommand || ""), tag + "the group command only without access", J(r.actions.kvmGroupCommand));
  }
}

section("Cowork (Linux): what the app found at start (core capture D) and the restart flag");
{
  reset(); resetKvm();
  let r = await read();
  ok(J(r.vm.atStart) === J({ kvm: "ok", qemuPath: PROBE_OK.qemuPath, firmwarePath: PROBE_OK.firmwarePath, virtiofsdPath: PROBE_OK.virtiofsdPath }) &&
    r.rows.vmTools.status === "ok" && r.rows.vmTools.fact === "QEMU, OVMF and virtiofsd found" && r.actions.vmRestart === false,
    "probe ok: atStart carries the paths only, VM tools OK, no restart", J([r.vm.atStart, r.rows.vmTools]));
  setProbe(Object.assign({}, PROBE_OK, { firmwarePath: null, virtiofsdPath: null }));
  r = await read();
  ok(r.rows.vmTools.status === "action" && /^OVMF firmware, virtiofsd not found - install them/.test(r.rows.vmTools.fact), "missing tools are named", r.rows.vmTools.fact);
  setProbe(Object.assign({}, PROBE_OK, { kvm: "no_permission" }));
  r = await read();
  ok(r.actions.vmRestart === true && r.rows.kvm.status === "action" && /restart Claude/.test(r.rows.kvm.fact),
    "no permission at start, ok now: Restart offered (upstream caches its probe per run)", J([r.actions.vmRestart, r.rows.kvm]));
  setNode(KDEV, "denied");
  r = await read();
  ok(r.actions.vmRestart === false, "no permission at start and now: no restart", J(r.actions.vmRestart));
  setNode(KDEV, "ok");
  setProbe(undefined);
  DIAGS.length = 0;
  r = await read();
  await read();
  ok(r.vm.atStart === null && r.rows.vmTools.status === "unknown" && /not reachable/.test(r.rows.vmTools.fact) && r.actions.vmRestart === false,
    "capture missing: atStart null, VM tools Unknown, never OK", J([r.vm.atStart, r.rows.vmTools]));
  ok(DIAGS.filter((d) => /VM probe capture is missing/.test(d)).length <= 1, "and at most one diagnostic line for it", J(DIAGS));
  setProbe(null);
  r = await read();
  ok(r.vm.atStart === null && r.rows.vmTools.status === "unknown" && /not checked yet/.test(r.rows.vmTools.fact), "probe not run yet: Unknown, not checked yet", J(r.rows.vmTools));
  globalThis.__cdbCoworkVmProbe = () => { throw new Error("boom"); };
  r = await read();
  ok(r.ok && r.rows.vmTools.status === "unknown", "a throwing getter: Unknown, the read still answers", J(r.rows.vmTools));
}

section("Cowork (Linux): VM running, from /proc below the app's pid");
{
  // An exe link we may not read (EACCES) is "not a VM" for that process, not an unknown row.
  const RL = '_fs.promises.readlink(__cdbEx_CUS_PROC + "/" + pid + "/exe")';
  const nc = load({ edits: [["var __cdbEx_CUS_ICON_MS = 2000;", "var __cdbEx_CUS_ICON_MS = 0;"],
    [RL, '(pid === "4005" ? Promise.reject(Object.assign(new Error("denied"), { code: "EACCES" })) : ' + RL + ')']] });
  for (const [tree, want, st] of [["helper", false, "na"], ["qemu", true, "ok"], ["many", true, "ok"], ["plain", false, "na"],
    ["eacces", false, "na"], ["none", null, "unknown"]]) {
    reset(); resetKvm(); setProc(tree);
    const r = await nc.call("cdb-cu-status:read");
    ok(r.vm.running === want && r.rows.vm.status === st, tree + ": running " + want + ", row " + st, J([r.vm.running, r.rows.vm]));
  }
  ok(log().split("\n").filter(Boolean).every((l) => l === "bridge doctor"), "no process is spawned for it (the desktop row's doctor only)", log());
  const src = readFileSync(MAIN_JS, "utf8");
  ok(/var __cdbEx_CUS_PROC_BATCH = 64;/.test(src), "the /proc walk is read in batches of 64");
  // The read reuses the icon's 2 s answer for the running fact.
  const cached = load();
  reset(); resetKvm(); setProc("qemu");
  const r1 = await cached.call("cdb-cu-status:read");
  setProc("plain");
  const r2 = await cached.call("cdb-cu-status:icon");
  const r3 = await cached.call("cdb-cu-status:read");
  ok(r1.vm.running === true && r2.vm.running === true && r3.vm.running === true, "within 2 s read and icon share one running answer", J([r1.vm, r2.vm, r3.vm]));
  reset(); resetKvm();
}

section("Cowork (Linux): KVM access actions");
{
  reset(); resetKvm(); setNode(KDEV, "denied");
  let r = await read();
  ok(J(r.actions.kvmEnable) === kpkAct("enable") && J(r.actions.kvmDisable) === kpkAct("disable", K_NOOP_DIS),
    "every gate holds: Enable by pkexec with both links, the rule, the module line, apply and undo; Disable shown but disabled", J([r.actions.kvmEnable, r.actions.kvmDisable]));
  setKLinks("ours", "ours");
  r = await read();
  ok(r.actions.kvmEnable.disabled === K_NOOP_EN && !r.actions.kvmDisable.disabled && /rule enabled, but this session got no access/.test(r.rows.kvm.fact),
    "both links ours: Enable disabled, Disable live", J([r.actions, r.rows.kvm]));
  setKLinks("ours", "absent");
  r = await read();
  ok(!r.actions.kvmEnable.disabled && !r.actions.kvmDisable.disabled, "one link missing: Enable live (it adds the other), Disable live");
  setKLinks("absent", "foreign");
  r = await read();
  ok(r.actions.kvmEnable.disabled === "Another file is installed at " + MLINK + " - it is not replaced" && r.actions.kvmDisable.disabled === K_NOOP_DIS,
    "a foreign modules-load file: Enable disabled with the path (the helper would refuse), Disable disabled", J(r.actions));
  setKLinks("stale", "absent");
  r = await read();
  ok(!r.actions.kvmEnable.disabled && !r.actions.kvmDisable.disabled && /not in effect/.test(r.rows.kvm.fact),
    "a dangling link to another install (helper: stale-dangling): not in effect, both live", J([r.actions, r.rows.kvm]));
  // current-dangling: our links point at this install's files, which are gone.
  setKLinks("ours", "ours");
  rmSync(KSRC); rmSync(MSRC);
  r = await read();
  ok(!r.actions.kvmEnable.disabled && !r.actions.kvmDisable.disabled && /not in effect/.test(r.rows.kvm.fact) &&
    !/rule enabled/.test(r.rows.kvm.fact), "links to this install's missing files (helper: current-dangling): not in effect, Enable offered", J([r.actions, r.rows.kvm]));
  writeFileSync(KSRC, "# kvm rule\n"); writeFileSync(MSRC, "vhost_vsock\n");
  // A link we cannot read (helper: foreign): never enabled, never replaced.
  setKLinks("ours", "absent");
  chmodSync(KETC, 0o000);
  r = await read();
  chmodSync(KETC, 0o755);
  ok(r.actions.kvmEnable.disabled === "Could not read " + KLINK + " - it is not replaced" && !/rule enabled/.test(r.rows.kvm.fact),
    "an unreadable rule link: Enable disabled with the reason, never shown as enabled", J([r.actions.kvmEnable, r.rows.kvm]));

  // pkexec runs, after main's own dialog
  reset(); resetKvm(); setNode(KDEV, "denied");
  r = await m.call("cdb-cu-status:kvm-enable", "/bin/sh", ["-c", "id"]);
  ok(r.ok === true && r.changed === true && /^cdb-kvm-access: enabled \(/.test(r.message), "enable: ok, changed, the helper's line", J(r));
  ok(log().split("\n").filter(Boolean).join("|") === "pkexec " + KHELPER_FAKE + " enable|khelper enable", "pkexec ran the KVM helper with exactly [enable]", log());
  const kConfirm = JSON.parse((readFileSync(MAIN_JS, "utf8").match(/^ {2}var __cdbEx_CUS_KVM_CONFIRM = (".*");$/m) || ["", "null"])[1]);
  const [kwin, kopts] = DIALOG.calls[0] || [];
  ok(kwin === FAKE_WIN && kopts && kopts.title === "Enable KVM access" && J(kopts.buttons) === J(["Cancel", "Enable KVM access"]) &&
    kopts.defaultId === 0 && kopts.cancelId === 0 && kopts.detail === kConfirm && /virtualization/.test(kopts.message),
    "the dialog: Enable KVM access, Cancel default, the KVM consent text", J(DIALOG.calls[0]));
  ok(typeof kConfirm === "string" && /\/dev\/kvm/.test(kConfirm) && /administrator password/.test(kConfirm) &&
    /every account that logs in at this computer's screen/.test(kConfirm) && /Settings -> Extra -> Cowork \(Linux\)\.$/.test(kConfirm) &&
    (kConfirm.match(/[.!?](\s|$)/g) || []).length <= 3 && !/\u2014/.test(kConfirm), "the KVM dialog text is short and points at Cowork (Linux)", kConfirm);
  reset(); resetKvm(); setNode(KDEV, "denied"); DIALOG.answer = 0;
  r = await m.call("cdb-cu-status:kvm-enable");
  ok(r.code === "declined" && log() === "", "Cancel: declined, pkexec never runs", J(r));
  for (const [hp, code] of [["e4", "helper-4"], ["e6", "helper-6"]]) {
    reset(); resetKvm(); setNode(KDEV, "denied"); mode("khelper", hp);
    r = await m.call("cdb-cu-status:kvm-enable");
    ok(r.ok === false && r.code === code && r.command === "sudo " + KHELPER_FAKE + " enable" && /^cdb-kvm-access: /.test(r.error),
      "helper exit " + hp.slice(1) + " -> " + code + " + the sudo command", J(r));
  }
  reset(); resetKvm(); setNode(KDEV, "denied"); mode("pkexec", "cancel");
  r = await m.call("cdb-cu-status:kvm-enable");
  ok(r.code === "cancelled" && r.command === null, "cancelled polkit prompt", J(r));
  reset(); resetKvm(); setKLinks("ours", "ours"); mode("khelper", "disabled");
  r = await m.call("cdb-cu-status:kvm-disable");
  ok(r.ok === true && r.changed === true && DIALOG.calls.length === 0 && /pkexec .*cdb-kvm-access disable/.test(log()), "disable: no dialog, pkexec <kvm helper> disable", J(r));
  ok(/^The access is removed now\./.test(r.note), "... the rule went: the note says the access is removed", J(r));
  reset(); resetKvm(); setKLinks("absent", "ours"); mode("khelper", "disabled");
  r = await m.call("cdb-cu-status:kvm-disable");
  ok(r.ok === true && r.changed === true && !("note" in r) && /cdb-kvm-access disable/.test(log()), "only the module file was left: no access was removed, no note", J(r));
  reset(); resetKvm(); setKLinks("ours", "ours"); mode("khelper", "aclcleared");
  r = await m.call("cdb-cu-status:kvm-disable");
  ok(r.ok === true && r.changed === true && /^The access is removed now\. Until this computer restarts, /.test(r.note), "kvm already disabled (acl cleared ...): a change, final after a restart", J(r));
  reset(); resetKvm(); setKLinks("ours", "ours");
  r = await m.call("cdb-cu-status:kvm-enable");
  ok(r.code === "nothing-to-do" && r.error === K_NOOP_EN && log() === "" && DIALOG.calls.length === 0, "enable with both links ours: nothing to do, no dialog", J(r));
  reset(); resetKvm(); setNode(KDEV, "absent");
  r = await m.call("cdb-cu-status:kvm-enable");
  ok(r.code === "not-allowed" && r.command === null && log() === "", "no /dev/kvm: not allowed, nothing runs", J(r));
  reset(); resetKvm(); process.env.CLAUDE_APPIMAGE_PATH = "/x.AppImage";
  r = await m.call("cdb-cu-status:kvm-enable");
  ok(r.code === "not-allowed" && /sudo tee /.test(r.command || "") && log() === "", "AppImage: refused with the command", J(r));
  reset(); resetKvm(); writeFileSync(NIXOS, "");
  r = await read();
  ok(J(r.actions.kvmEnable) === J({ kind: "nixos", text: "programs.claude-desktop-extra.kvmAccess.enable = true;" }), "NixOS: the module option", J(r.actions.kvmEnable));

  // TPM and KVM are separate: own busy flag and own cooldown.
  const held = load({ cooldownMs: 30000 });
  reset(); resetKvm(); setNode(KDEV, "denied"); DIALOG.answer = 0;
  r = await held.call("cdb-cu-status:kvm-enable");
  reset(); resetKvm(); setNode(KDEV, "denied");
  const kr2 = await held.call("cdb-cu-status:kvm-enable");
  const tr2 = await held.call("cdb-cu-status:tpm-enable");
  ok(r.code === "declined" && kr2.code === "cooldown" && tr2.ok === true, "a declined KVM Enable holds KVM only, TPM Enable still runs", J([r, kr2, tr2]));
  reset(); resetKvm(); setNode(KDEV, "denied"); mode("pkexec", "slow");
  const pr = await Promise.all([m.call("cdb-cu-status:tpm-enable"), m.call("cdb-cu-status:kvm-enable"), m.call("cdb-cu-status:kvm-disable")]);
  ok(pr[0].ok === true && pr[1].code === "busy" && /TPM access change is already running - finish its prompt first/.test(pr[1].error) &&
    pr[2].code === "busy" && log().split("\n").filter((l) => /^pkexec /.test(l)).length === 1,
    "one administrator prompt at a time: a KVM change while a TPM one runs is busy", J(pr));

  // A cancelled (or agent-less) Disable holds further Disables for the cooldown.
  const dheld = load({ cooldownMs: 30000 });
  reset(); resetKvm(); setKLinks("ours", "ours"); mode("pkexec", "cancel");
  r = await dheld.call("cdb-cu-status:kvm-disable");
  reset(); resetKvm(); setKLinks("ours", "ours"); mode("khelper", "disabled");
  let r2d = await dheld.call("cdb-cu-status:kvm-disable");
  ok(r.code === "cancelled" && r2d.code === "cooldown" && /Disable was cancelled - try again in \d+ s/.test(r2d.error) && log() === "",
    "a cancelled Disable: the next Disable waits for the cooldown, no prompt", J([r, r2d]));
  reset(); setLink("ours"); mode("pkexec", "noagent");
  r = await dheld.call("cdb-cu-status:tpm-disable");
  reset(); setLink("ours"); mode("helper", "disabled");
  r2d = await dheld.call("cdb-cu-status:tpm-disable");
  ok(r.code === "no-agent" && r2d.code === "cooldown", "so does a TPM Disable without a polkit agent", J([r, r2d]));
  reset(); resetKvm(); setNode(KDEV, "denied");
  r = await dheld.call("cdb-cu-status:kvm-enable");
  ok(r.ok === true, "the Disable cooldown does not hold Enable", J(r));

  // 3P: the device key is not used, so its actions are refused whatever the page asks.
  for (const verb of ["enable", "disable"]) {
    reset(); resetKvm(); setLink("ours");
    r = await m.callAs(sender3p, "cdb-cu-status:tpm-" + verb);
    ok(r.ok === false && r.code === "not-allowed" && log() === "" && DIALOG.calls.length === 0, "3P: tpm-" + verb + " refused, nothing runs", J(r));
  }

  // The AppImage command writes the shipped rule and conf, byte for byte.
  reset(); resetKvm(); process.env.CLAUDE_APPIMAGE_PATH = "/x.AppImage";
  const en = (await read()).actions.kvmEnable;
  const prs = en && en.kind === "command" ? en.text.split("\n").filter((l) => l.startsWith("printf ")) : [];
  const outs = prs.map((l) => spawnSync("/bin/sh", ["-c", l.slice(0, l.indexOf(" | sudo tee "))], { encoding: "utf8" }).stdout);
  ok(prs.length === 2 && outs[0] === readFileSync(KVM_RULE_FILE, "utf8") && outs[1] === readFileSync(KVM_CONF_FILE, "utf8") &&
    /\nsudo modprobe vhost_vsock\n/.test(en.text) && /sysname-match=vhost-vsock$/.test(en.text),
    "AppImage: the tee commands write the shipped rule and modules-load file, then modprobe and trigger", J(en));
  reset(); resetKvm();
}

section("Cowork (Linux): single sources for the KVM texts");
{
  const msrc = readFileSync(MAIN_JS, "utf8");
  const ev = (name) => { const mm = msrc.match(new RegExp("^ {2}var " + name + " = ([\\s\\S]*?);$", "m")); return mm ? vm.runInNewContext("(" + mm[1] + ")") : undefined; };
  ok(ev("__cdbEx_KVM_RULE_TEXT") === readFileSync(KVM_RULE_FILE, "utf8"), "__cdbEx_KVM_RULE_TEXT is the shipped rule file, byte for byte");
  ok(ev("__cdbEx_KVM_MCONF_TEXT") === readFileSync(KVM_CONF_FILE, "utf8"), "__cdbEx_KVM_MCONF_TEXT is the shipped modules-load file, byte for byte");
  if (!existsSync(KVM_HELPER)) {
    console.log("  SKIP the KVM helper's RULE_TEXT / CONF_TEXT: packaging/udev/cdb-kvm-access not present yet");
  } else {
    const ht = readFileSync(KVM_HELPER, "utf8");
    ok((ht.match(/^RULE_TEXT='([^']*)'$/m) || [])[1] === readFileSync(KVM_RULE_FILE, "utf8") &&
      (ht.match(/^CONF_TEXT='([^']*)'$/m) || [])[1] === readFileSync(KVM_CONF_FILE, "utf8"), "and the helper's RULE_TEXT / CONF_TEXT are the same");
  }
  const helperDecl = /function __cdbEx_cusKvmHelper\(\) \{\s*return process\.resourcesPath \? _path\.join\(process\.resourcesPath, "linux-udev", "cdb-kvm-access"\) : "";/;
  ok(helperDecl.test(msrc) && !/process\.env\.[A-Z_]*(KVM|VSOCK|PROC)/.test(msrc), "the KVM helper path comes from process.resourcesPath only");
}

section("Cowork (Linux): the header icon's facts");
{
  reset(); resetKvm(); setDev("ok"); setProc("qemu");
  const im = load();
  let r = await im.call("cdb-cu-status:icon", "anything");
  ok(J(Object.keys(r)) === J(["ok", "mode", "tpm", "vm", "line"]) && r.ok && r.mode === "1p" && r.tpm === "ok" &&
    J(r.vm) === J({ now: "ok", tools: "ok", running: true }) && r.line === "Local VM ready - running",
    "the shape, and a ready running VM", J(r));
  setNode(KDEV, "denied"); setDev("denied");
  const cached = await im.call("cdb-cu-status:icon");
  ok(cached.vm.now === "ok" && cached.tpm === "ok", "a second call within 2 s answers from the cache", J(cached));
  const fresh = load({ edits: [["var __cdbEx_CUS_ICON_MS = 2000;", "var __cdbEx_CUS_ICON_MS = 0;"]] });
  r = await fresh.call("cdb-cu-status:icon");
  ok(r.tpm === "denied" && r.vm.now === "no_permission" && /no access to \/dev\/kvm/.test(r.line), "uncached: the new state", J(r));
  setNode(KDEV, "ok"); setProbe(Object.assign({}, PROBE_OK, { qemuPath: null }));
  r = await fresh.call("cdb-cu-status:icon");
  ok(r.vm.tools === "missing" && r.line === "Local VM unavailable: QEMU not found", "missing tools named in the line", J(r));
  setProbe(undefined); setDev("absent");
  r = await fresh.callAs(sender3p, "cdb-cu-status:icon");
  ok(r.mode === "3p" && r.tpm === "absent" && r.vm.tools === "unknown", "3P sender, no TPM, no capture", J(r));
  ok(log() === "", "the icon spawns nothing (no doctor, no child)", log());
  reset(); resetKvm();
}

section("Cowork (Linux): settings deep link (core capture C)");
{
  reset(); resetKvm();
  DIAGS.length = 0;
  let r = await m.call("cdb-extra:open-settings", "/admin");
  ok(J(r) === J({ ok: false, error: "settings navigation unavailable" }), "no capture: unavailable", J(r));
  await m.call("cdb-extra:open-settings");
  ok(DIAGS.filter((d) => /open-settings: /.test(d)).length === 1, "one diagnostic line, not one per click", J(DIAGS));
  const navs = [];
  const seen = [];
  globalThis.__cdbNavigation = { getDispatcher: (wc) => { seen.push(wc); return wc && wc.isFake ? { dispatchNavigate: (p) => navs.push(p) } : undefined; } };
  r = await m.call("cdb-extra:open-settings", "/settings/../admin", { path: "/x" });
  ok(r.ok === true && J(navs) === J(["/settings/desktop"]) && seen.length === 1 && seen[0].isFake === true,
    "with the capture: the sender's own view goes to the fixed route, page arguments ignored", J([r, navs]));
  r = await m.callAs({ sender: { isDestroyed: () => false, getURL: () => "https://claude.ai/new" }, senderFrame: { parent: null } }, "cdb-extra:open-settings");
  ok(r.ok === false && navs.length === 1, "a view without a dispatcher: unavailable, nothing navigates", J(r));
  r = await m.callAs({ sender: { isFake: true, isDestroyed: () => false, getURL: () => "https://evil.example/" }, senderFrame: { parent: null } }, "cdb-extra:open-settings");
  ok(r.ok === false && /unrecognized sender/.test(r.error) && navs.length === 1, "a foreign origin is refused", J(r));
  r = await m.callAs({ sender: { isFake: true, isDestroyed: () => false, getURL: () => "https://claude.ai/" }, senderFrame: { parent: {} } }, "cdb-extra:open-settings");
  ok(r.ok === false && navs.length === 1, "a subframe is refused", J(r));
  delete globalThis.__cdbNavigation;
}

section("defects of the single Enable / Disable: two TPM nodes, tool noise as the reason");
{
  reset(); setLink("ours"); mode("helper", "twonodes");
  let r = await m.call("cdb-cu-status:tpm-disable");
  ok(r.ok && r.changed === true && r.note === "Access stays on /dev/tpmrm0: another udev rule on this computer grants it. The other access is removed now. Until this computer restarts, a device event can give it back; restart the computer to make it final.",
    "already disabled, one node's access kept and the other's cleared: a change, and which node keeps it", J(r));
  reset(); setLink("ours"); mode("helper", "twokept");
  r = await m.call("cdb-cu-status:tpm-disable");
  ok(r.ok && r.changed === false, "both kept: no change", J(r));
  reset(); mode("helper", "noise");
  r = await m.call("cdb-cu-status:tpm-enable");
  ok(r.code === "helper-3" && r.error === "cdb-tpm-access: enabled, but udevadm control --reload failed", "udevadm noise first: the helper's own line is the reason", J(r));
  reset(); mode("helper", "onlynoise");
  r = await m.call("cdb-cu-status:tpm-enable");
  ok(r.code === "helper-3" && r.error === "cdb-tpm-access ended with exit code 3 and gave no reason", "only noise: says that there is no reason, shows no noise", J(r));
  reset(); mode("helper", "e9");
  r = await m.call("cdb-cu-status:tpm-enable");
  ok(r.code === "error" && !/Command failed|pkexec /.test(r.error), "an undocumented code: no command line as the reason", J(r));
  reset(); mode("helper", "esc");
  r = await m.call("cdb-cu-status:tpm-enable");
  ok(r.error === "cdb-tpm-access: left ?[31malone?", "control characters in the helper's line become ?", J(r));
}

// --- "Set up": one dialog, one run -------------------------------------------------
// The combined helper as a fake: what it prints and answers is set by the test, and
// `effect` is a shell line it runs first (the access it would give).
sh(CHELPER_FAKE, `printf 'chelper %s\\n' "$*" >> '${spawnLog}'
. '${ctl}/c-effect'
/bin/cat '${ctl}/c-err' >&2
/bin/cat '${ctl}/c-out'
read -r rc < '${ctl}/c-rc'
[ "$rc" = kill ] && kill -9 $$
exit "$rc"
`);
function combined(out, rc = 0, effect = ":", err = "") {
  for (const [n, v] of [["c-out", out], ["c-rc", rc + "\n"], ["c-effect", effect + "\n"], ["c-err", err]]) writeFileSync(join(ctl, n), v);
}
const CT = "cdb-cowork-access: tpm done exit=0 cdb-tpm-access: enabled (a -> b)\n";
const CK = "cdb-cowork-access: kvm done exit=0 cdb-kvm-access: enabled (a -> b; c -> d)\n";
const GIVE = "/bin/chmod 600 '" + DEV + "' '" + KDEV + "'";
function setupState({ tpm = "denied", kvm = "denied", policy = true, os = "ID=arch\n" } = {}) {
  reset(); resetKvm(); setDev(tpm); setNode(KDEV, kvm);
  rmSync(POLICY, { force: true }); if (policy) writeFileSync(POLICY, "<policyconfig/>\n");
  if (os === null) rmSync(OSREL, { force: true }); else writeFileSync(OSREL, os);
  combined((tpm === "denied" ? CT : "") + (kvm === "denied" ? CK : ""));
  DIALOG.ticked = true;
}
const SETUP = "cdb-cu-status:setup";
const ran = () => log().split("\n").filter((l) => /^pkexec /.test(l)).map((l) => l.slice(7));
const BOX = "Let cloud tasks use this computer's screen, mouse and keyboard (TPM access)";

section("Set up: the question");
{
  setupState();
  DIAGS.length = 0;
  let r = await m.call(SETUP);
  let [win, o] = DIALOG.calls[0] || [];
  ok(DIALOG.calls.length === 1 && win === FAKE_WIN && o.title === "Set up Cowork on this computer" && J(o.buttons) === J(["Cancel", "Set up"]) &&
    o.defaultId === 0 && o.cancelId === 0 && o.type === "warning", "both missing: one dialog on the sender's window, Cancel is default and cancel", J(DIALOG.calls));
  ok(o.checkboxLabel === BOX && o.checkboxChecked === true, "with the TPM checkbox, ticked", J([o.checkboxLabel, o.checkboxChecked]));
  ok(/^Two permissions are missing\. You enter an administrator password once, then restart Claude\./.test(o.detail) &&
    /everyone who logs in at this screen, and any program they run, can then use the TPM and could clear it, which destroys disk-encryption keys stored in it\./.test(o.detail) &&
    /everyone who logs in at this screen can then start virtual machines\. It gives no administrator rights\./.test(o.detail) &&
    /\n\nDetails and undo: Settings -> Extra -> Cowork \(Linux\), Manual setup and details\.$/.test(o.detail) && !/\u2014/.test(o.detail),
    "and both risk sentences and where the details are", o.detail);
  ok(J(ran()) === J([CHELPER_FAKE + " enable tpm kvm"]) && r.ok === true && r.code === "done", "yes: pkexec <helper> enable tpm kvm, once", J([ran(), r]));
  ok(J(r.parts.map((p) => [p.part, p.result, p.exit, p.line])) === J([["tpm", "done", 0, "cdb-tpm-access: enabled (a -> b)"], ["kvm", "done", 0, "cdb-kvm-access: enabled (a -> b; c -> d)"]]),
    "the answer has one entry per part with the sibling's own line", J(r));
  ok(DIAGS.filter((d) => /cu-status: setup requested \(1p\)/.test(d)).length === 1 && DIAGS.filter((d) => /cu-status: setup -> done/.test(d)).length === 1,
    "one line in the log on entry and one for the outcome", J(DIAGS));

  setupState(); DIALOG.ticked = false; combined(CK);
  r = await m.call(SETUP);
  ok(J(ran()) === J([CHELPER_FAKE + " enable kvm"]) && r.ok && J(r.parts.map((p) => p.part)) === J(["kvm"]), "box not ticked: only the virtual machine part runs", J([ran(), r]));

  // Only a true answer grants the riskier part.
  for (const t of [undefined, "absent", null, 1, "true"]) {
    setupState(); DIALOG.ticked = t; combined(CK);
    r = await m.call(SETUP);
    ok(J(ran()) === J([CHELPER_FAKE + " enable kvm"]) && J(r.parts.map((p) => p.part)) === J(["kvm"]), "checkboxChecked " + J(t) + ": counts as not ticked, the TPM is left out", J([ran(), r]));
  }

  setupState({ kvm: "ok" });
  r = await m.call(SETUP);
  o = DIALOG.calls[0][1];
  ok(!("checkboxLabel" in o) && /^One permission is missing\./.test(o.detail) && /use the TPM/.test(o.detail) && !/virtual machines/.test(o.detail) &&
    J(ran()) === J([CHELPER_FAKE + " enable tpm"]) && r.ok, "only the TPM missing: no checkbox, its text alone, enable tpm", J([o, ran()]));
  setupState({ tpm: "ok" }); setLink("ours");
  r = await m.call(SETUP);
  o = DIALOG.calls[0][1];
  ok(!("checkboxLabel" in o) && !/TPM|tpm2/.test(o.detail) && /start virtual machines/.test(o.detail) && J(ran()) === J([CHELPER_FAKE + " enable kvm"]) && r.ok,
    "only KVM missing: no checkbox, no word of the TPM, enable kvm", J([o, ran()]));
  setupState(); combined(CK);
  r = await m.callAs(sender3p, SETUP);
  ok(J(ran()) === J([CHELPER_FAKE + " enable kvm"]) && !("checkboxLabel" in DIALOG.calls[0][1]), "3P: the TPM is never part of it", J([ran(), DIALOG.calls]));

  // The dialog is the consent: both risks, and short enough to be read.
  for (const [n, opts, tpmIn, kvmIn, first] of [
    ["both parts", {}, true, true, "Two permissions are missing. You enter an administrator password once, then restart Claude."],
    ["both parts, two single actions", { policy: false }, true, true, "Two permissions are missing. Enter an administrator password twice, once for each permission."],
    ["only TPM", { kvm: "ok" }, true, false, "One permission is missing. You enter an administrator password once, then restart Claude."],
    ["only KVM", { tpm: "ok" }, false, true, "One permission is missing. You enter an administrator password once, then restart Claude."]]) {
    setupState(opts); if (opts.tpm === "ok") setLink("ours");
    DIALOG.answer = 0;
    await m.call(SETUP);
    const d = DIALOG.calls[0][1].detail;
    const count = (d.match(/\S*[A-Za-z0-9]\S*/g) || []).length;
    ok(count <= 95 && d.split("\n\n")[0] === first && d.split("\n\n").length === 2 + (tpmIn ? 1 : 0) + (kvmIn ? 1 : 0) &&
      /could clear it/.test(d) === tpmIn && /no administrator rights/.test(d) === kvmIn, "the dialog for " + n + ": " + count + " words, at most 95, with exactly its risks", d);
  }

  for (const [answer, n] of [[0, "Cancel"], [-1, "closed"], [7, "an unknown answer"], ["throw", "a dialog that fails"]]) {
    setupState(); DIALOG.answer = answer;
    r = await m.call(SETUP);
    ok(r.ok === false && r.code === "declined" && r.command === null && log() === "", n + ": declined, nothing runs", J([r, log()]));
  }
  setupState();
  r = await load({ dialog: false }).call(SETUP);
  ok(r.code === "declined" && log() === "", "no dialog API: declined, never an unconfirmed run", J(r));
  // Nothing the page sends names a part or answers the question.
  setupState(); DIALOG.answer = 0;
  r = await m.call(SETUP, ["kvm"], { confirmed: true, parts: ["tpm"], yes: true }, true);
  ok(DIALOG.calls.length === 1 && r.code === "declined" && log() === "", "arguments cannot skip the dialog", J(r));
  setupState({ tpm: "ok" }); setLink("ours");
  r = await m.call(SETUP, "tpm", ["tpm", "kvm"], "disable", "/bin/sh");
  ok(J(ran()) === J([CHELPER_FAKE + " enable kvm"]), "nor name a part, a verb or a program", J(ran()));
  setupState();
  r = await m.callAs({ sender: { isDestroyed: () => false, getURL: () => "https://evil.example/" }, senderFrame: { parent: null } }, SETUP);
  ok(r.ok === false && /unrecognized sender/.test(r.error) && DIALOG.calls.length === 0 && log() === "", "a foreign origin is refused before the dialog", J(r));
  r = await load({ platform: "win32" }).call(SETUP);
  ok(J(r) === J({ ok: false, error: "Computer Use status is Linux only" }), "win32: refused", J(r));
}

section("Set up: 30 s after a no or a failure");
{
  const held = load({ cooldownMs: 30000 });
  setupState(); DIALOG.answer = 0;
  let r = await held.call(SETUP);
  setupState();
  const again = await held.call(SETUP);
  const single = await held.call("cdb-cu-status:tpm-enable");
  const singleK = await held.call("cdb-cu-status:kvm-enable");
  ok(r.code === "declined" && again.code === "cooldown" && /Try again in \d+ s/.test(again.error) && single.code === "cooldown" && singleK.code === "cooldown" &&
    DIALOG.calls.length === 0 && log() === "", "declined: no new question for 30 s, here or through the single Enables", J([again, single, singleK]));
  const held2 = load({ cooldownMs: 30000 });
  setupState(); DIALOG.answer = 0;
  await held2.call("cdb-cu-status:kvm-enable");
  setupState();
  r = await held2.call(SETUP);
  ok(r.code === "cooldown" && DIALOG.calls.length === 0, "a declined single Enable holds a Set up that has the same part", J(r));
  const held3 = load({ cooldownMs: 30000 });
  setupState(); mode("pkexec", "cancel");
  r = await held3.call(SETUP);
  setupState();
  ok(r.code === "cancelled" && (await held3.call(SETUP)).code === "cooldown", "a cancelled password prompt holds too");
  const held4 = load({ cooldownMs: 30000 });
  setupState();
  await held4.call(SETUP);
  setupState();
  r = await held4.call(SETUP);
  ok(r.ok === true && DIALOG.calls.length === 1, "a success holds nothing", J(r));
  setupState(); mode("pkexec", "slow");
  const both = await Promise.all([m.call(SETUP), m.call(SETUP), m.call("cdb-cu-status:kvm-enable")]);
  ok(both[0].ok && both[1].code === "busy" && both[2].code === "busy" && DIALOG.calls.length === 1 && ran().length === 1, "one prompt at a time", J(both));
}

section("Set up: every exit code of the contract, and everything else");
{
  const F = (p, n, l) => "cdb-cowork-access: " + p + " failed exit=" + n + " cdb-" + p + "-access: " + l + "\n";
  const U = (p) => "cdb-cowork-access: " + p + " unchanged exit=0 cdb-" + p + "-access: already enabled\n";
  const sudo = (p) => "sudo " + CHELPER_FAKE + " enable " + p;
  // Refused: the combined helper would refuse again, its two parts may not.
  const apart = "sudo " + HELPER_FAKE + " enable\nsudo " + KHELPER_FAKE + " enable";
  const cases = [
    ["0, both already set", U("tpm") + U("kvm"), 0, "", "done", "unchanged,unchanged", null],
    ["10", F("tpm", 4, "left alone: not our link") + CK, 10, "", "failed", "failed,done", null],
    ["20", CT + F("kvm", 6, "links done, but modprobe vhost_vsock failed"), 20, "modprobe: FATAL: Module not found\n", "failed", "done,failed", null],
    ["30", F("tpm", 3, "x") + F("kvm", 3, "y"), 30, "noise\n", "failed", "failed,failed", null],
    ["1", "", 1, "cdb-cowork-access: must run as root (pkexec or sudo)\n", "refused", "notrun,notrun", apart],
    ["2", "", 2, "cdb-cowork-access: usage: x\n", "refused", "notrun,notrun", apart],
    ["4", "", 4, "cdb-cowork-access: missing tool: stat\n", "refused", "notrun,notrun", apart],
    ["5", "", 5, "cdb-cowork-access: refused: x\n", "refused", "notrun,notrun", apart],
    ["126", "", 126, "", "cancelled", "notrun,notrun", null],
    ["127", "", 127, "GLib-WARNING: x\nError executing command as another user: No authentication agent found.\n", "no-agent", "notrun,notrun", sudo("tpm kvm")],
    ["127, no terminal for pkexec's own prompt", "", 127, "Error creating textual authentication agent: Error opening current controlling terminal for the process (`/dev/tty'): No such device or address\n", "no-agent", "notrun,notrun", sudo("tpm kvm")],
    ["127, not allowed", "", 127, "Error executing command as another user: Not authorized\n\nThis incident has been reported.\n", "not-authorized", "notrun,notrun", null],
    ["127, other words", "", 127, "noise\nRefusing to render service to dead parents.\n", "no-prompt", "notrun,notrun", sudo("tpm kvm")],
    ["3, not in the contract", "", 3, "", "unknown", "unknown,unknown", null],
    ["40, not in the contract, with a good report", CT + CK, 40, "", "unknown", "unknown,unknown", null],
    ["killed", CT, "kill", "", "unknown", "unknown,unknown", null],
    ["0 without a report", "", 0, "", "unknown", "unknown,unknown", null],
    ["0 with one line missing", CT, 0, "", "unknown", "unknown,unknown", null],
    ["0 with the wrong order", CK + CT, 0, "", "unknown", "unknown,unknown", null],
    ["0 with a line too many", CT + CK + "hello\n", 0, "", "unknown", "unknown,unknown", null],
    ["0 with a failed part", F("tpm", 4, "x") + CK, 0, "", "unknown", "unknown,unknown", null],
    ["10 with no failed part", CT + CK, 10, "", "unknown", "unknown,unknown", null]
  ];
  for (const [n, out, rc, err, code, parts, cmd] of cases) {
    setupState(); combined(out, rc, ":", err);
    const r = await m.call(SETUP);
    ok(r.ok === (code === "done") && r.code === code && r.parts.map((p) => p.result).join(",") === parts && r.command === cmd,
      "exit " + n + " -> " + code + " (" + parts + ")", J(r));
    ok(!/noise|FATAL|GLib|Command failed/.test(J(r)), "exit " + n + ": no tool noise in the answer", J(r));
  }
  setupState(); combined("", 5, ":", "udevadm: x\ncdb-cowork-access: refused: y\n");
  let r = await m.call(SETUP);
  ok(r.error === "cdb-cowork-access: refused: y", "a refusal carries the helper's line", r.error);
  setupState(); combined(F("tpm", 4, "left \x1b[31malone\r\x07\u202e\u2066") + CK, 10);
  r = await m.call(SETUP);
  ok(r.code === "failed" && r.parts[0].line === "cdb-tpm-access: left ?[31malone????" && !/[\x00-\x1f]/.test(r.error), "control characters in the report are not passed on", J(r));
  setupState(); mode("pkexec", "hang");
  DIAGS.length = 0;
  r = await load({ edits: [["var __cdbEx_CUS_PKEXEC_MS = 120000;", "var __cdbEx_CUS_PKEXEC_MS = 300;"]] }).call(SETUP);
  ok(r.code === "unknown" && r.ok === false && DIAGS.some((d) => /cu-status: setup -> unknown/.test(d)), "no answer in time: unknown, not failed and not done", J(r));

  // The devices are read again after every run: the answer says what is there now.
  setupState(); combined(CT + CK, 0, GIVE);
  r = await m.call(SETUP);
  ok(r.ok && r.parts.every((p) => p.access === true), "done, and both devices open now", J(r));
  setupState(); combined(CT + CK);
  r = await m.call(SETUP);
  ok(r.ok && r.parts.every((p) => p.access === false), "done, but this session got no access: said so", J(r));
  setupState(); combined("", 77, GIVE);
  r = await m.call(SETUP);
  ok(r.code === "unknown" && r.parts.every((p) => p.access === true), "unknown, and the devices are open: read again all the same", J(r));
}

section("Set up: which way it runs");
{
  const TE = HELPER_FAKE + " enable", KE = KHELPER_FAKE + " enable";
  setupState({ policy: false }); mode("helper", "enabled"); mode("khelper", "enabled");
  let r = await m.call(SETUP);
  ok(J(ran()) === J([TE, KE]) && r.ok && r.parts.map((p) => p.result).join() === "done,done" && DIALOG.calls.length === 1,
    "no combined action installed: the two single actions, tpm then kvm, one question", J([ran(), r]));
  ok(/Enter an administrator password twice, once for each permission\./.test(DIALOG.calls[0][1].detail), "the question says that the password comes twice", DIALOG.calls[0][1].detail);
  setupState({ policy: false }); DIALOG.ticked = false;
  await m.call(SETUP);
  ok(J(ran()) === J([KE]), "box not ticked: only the KVM action", J(ran()));
  setupState({ policy: false }); mode("helper", "e4");
  r = await m.call(SETUP);
  ok(J(ran()) === J([TE, KE]) && r.code === "failed" && r.parts.map((p) => p.result).join() === "failed,done" && r.command === null,
    "one helper refuses: the other still runs, and no command that would fail the same way", J(r));
  setupState({ policy: false }); mode("pkexec", "cancel");
  r = await m.call(SETUP);
  ok(J(ran()) === J([TE]) && r.code === "cancelled" && r.parts.map((p) => p.result).join() === "notrun,notrun" && r.command === null, "the first password cancelled: no second prompt, nothing changed", J([ran(), r]));
  setupState({ policy: false }); mode("helper", "e9");
  r = await m.call(SETUP);
  ok(J(ran()) === J([TE]) && r.code === "unknown" && r.parts.map((p) => p.result).join() === "unknown,notrun", "an unknown exit code of a single helper: unknown, and stop", J([ran(), r]));
  setupState({ policy: false, kvm: "ok" });
  await m.call(SETUP);
  ok(J(ran()) === J([TE]) && /password once,/.test(DIALOG.calls[0][1].detail), "one part without the combined action: one prompt", J(ran()));
  // The installed directory only: a Nix store helper has no action of its own.
  setupState();
  r = await load({ edits: [["__cdbEx_TPM_RULE_DIRS.indexOf(_path.dirname(b.helper.path)) >= 0", "false"]] }).call(SETUP);
  ok(J(ran()) === J([TE, KE]), "a helper outside /usr/lib (Nix store): the single actions", J(ran()));
  setupState(); chmodSync(CHELPER_FAKE, 0o775);
  r = await m.call(SETUP);
  chmodSync(CHELPER_FAKE, 0o755);
  ok(J(ran()) === J([TE, KE]), "a combined helper others can write to is never run", J(ran()));
  setupState(); chmodSync(KHELPER_FAKE, 0o775);
  const s = (await read()).setup;
  r = await m.call(SETUP);
  chmodSync(KHELPER_FAKE, 0o755);
  ok(ran().length === 0 && r.code === "not-allowed" && s.kind === "command" && s.command.indexOf(KHELPER_FAKE) < 0 && s.command.indexOf(CHELPER_FAKE) < 0,
    "an unsafe sibling: no button at all, and no command that would run it", J([r, s]));
}

section("Set up: where no button works, one command instead");
{
  const nopk = load({ pkexec: [join(base, "no-pkexec")] });
  const SUDO = "sudo " + CHELPER_FAKE + " enable ";
  async function where(mod) {
    const s = (await mod.call("cdb-cu-status:read")).setup;
    const r = await mod.call(SETUP);
    ok(r.ok === false && r.code === "not-allowed" && r.command === s.command && DIALOG.calls.length === 0 && log().indexOf("pkexec") < 0, "  and Set up refuses with the same command, no dialog", J(r));
    return s;
  }
  setupState();
  let s = await where(nopk);
  ok(s.kind === "command" && s.why === "terminal" && s.command === SUDO + "tpm kvm", "no pkexec: sudo <combined helper> enable tpm kvm", J(s));
  setupState({ tpm: "ok" }); setLink("ours");
  s = await where(nopk);
  ok(s.command === SUDO + "kvm", "  only what is missing", s.command);
  setupState(); process.env.CLAUDE_APPIMAGE_PATH = "/x.AppImage";
  s = await where(m);
  ok(s.why === "appimage" && s.where === "here" && /70-claude-desktop-extra-tpm\.rules/.test(s.command) && /vhost_vsock/.test(s.command) && s.command.indexOf(udevDir) < 0, "AppImage: both rules by hand, no path into the image", J(s));
  setupState(); writeFileSync(CONTAINER, "");
  s = await where(m);
  ok(s.why === "container" && s.where === "host" && /sudo tee/.test(s.command), "container: by hand, on the host", J(s));
  setupState(); writeFileSync(NIXOS, "");
  s = await where(m);
  ok(s.why === "nixos" && s.command === "programs.claude-desktop-extra.tpmAccess.enable = true;\nprograms.claude-desktop-extra.kvmAccess.enable = true;", "NixOS: both options", J(s));
  setupState();
  s = (await load({ trusted: false }).call("cdb-cu-status:read")).setup;
  ok(s.kind === "command" && s.command.indexOf(udevDir) < 0, "helpers nobody vouches for: by hand", J(s));
}

section("Set up: the page's list is what main sets, over the device states");
{
  let n = 0;
  const bad = [];
  // The two halves are independent: every state of one against a few of the other.
  const T = [], K = [];
  for (const tpm of ["ok", "denied", "absent"]) for (const link of ["absent", "ours", "stale", "foreign"]) T.push([tpm, link]);
  for (const kvm of ["ok", "denied", "absent"]) for (const vs of ["ok", "denied", "absent"]) for (const kl of [["absent", "absent"], ["ours", "ours"], ["ours", "absent"], ["foreign", "absent"]])
    for (const mods of [true, false]) K.push([kvm, vs, kl, mods]);
  const pairs = T.flatMap((t) => [K[0], ["denied", "ok", ["absent", "absent"], true]].map((k) => [t, k]))
    .concat(K.flatMap((k) => [["denied", "absent"], ["ok", "ours"]].map((t) => [t, k])));
  for (const mo of ["1p", "3p"]) for (const [[tpm, link], [kvm, vs, kl, mods]] of pairs) {
        setupState({ tpm, kvm }); setLink(link); setNode(VDEV, vs); setKLinks(kl[0], kl[1]); setModules(mods);
        DIALOG.answer = 0; setDecision(undefined); // no doctor child per state
        const as = mo === "3p" ? sender3p : { sender: { isFake: true, isDestroyed: () => false, getURL: () => "https://claude.ai/settings" }, senderFrame: { parent: null } };
        const s = (await m.callAs(as, "cdb-cu-status:read")).setup;
        const r = await m.callAs(as, SETUP);
        const asked = DIALOG.calls.length ? (DIALOG.calls[0][1].checkboxLabel ? "tpm,kvm" : /start virtual machines/.test(DIALOG.calls[0][1].detail) ? "kvm" : "tpm") : "";
        n++;
        const word = s.parts.length ? "button" : null;
        const named = ["needs", "session"].indexOf(s.cloud) >= 0 === s.parts.includes("tpm") && (s.vm === "needs") === s.parts.includes("kvm");
        if (s.parts.join() !== asked || s.kind !== word || r.code !== (asked ? "declined" : "nothing-to-do") || !named || log().indexOf("pkexec") >= 0) bad.push(J([mo, tpm, link, kvm, vs, kl, mods, s.parts, asked, r.code, s.cloud, s.vm]));
  }
  ok(n === 336 && !bad.length, n + " states: the read's parts are the ones the dialog asks for, and a page state 'needs setup' always has a button", bad.slice(0, 3).join(" "));
}

section("Set up: the outcome states of the read");
{
  const st = async (mod = m) => (await mod.call("cdb-cu-status:read")).setup;
  setupState();
  let s = await st();
  ok(s.cloud === "needs" && s.vm === "needs" && s.kind === "button" && s.via === "combined" && s.command === PKEXEC_FAKE + " " + CHELPER_FAKE + " enable tpm kvm" &&
    !("gates" in s) && !("terminal" in s), "both missing: the exact command, no internals", J(s));
  // The VM denied: the page words it by mode (3P tasks run on without a shell, 1P has
  // none here), so the read has to name both, and the KVM row's note is true for each.
  for (const [mo, as] of [["3p", sender3p], ["1p", null]]) {
    setupState(); setProbe(Object.assign({}, PROBE_OK, { kvm: "no_permission" }));
    const d = await (as ? m.callAs(as, "cdb-cu-status:read") : m.call("cdb-cu-status:read"));
    ok(d.mode === mo && d.setup.vm === "needs" && d.setup.cloud === (mo === "3p" ? "3p" : "needs") && !d.setup.restart.vm &&
      /Without access the app offers only cloud Cowork \(in 3P mode, tasks still run here, without a shell\)\.$/.test(d.rows.kvm.note), mo + ", VM denied: mode, state and note", J([d.mode, d.setup, d.rows.kvm]));
  }
  setupState();
  // The way a user goes: set up -> restart -> open Cowork -> ready.
  combined(CT + CK, 0, GIVE + "; /bin/ln -s '" + SRC + "' '" + LINK + "'; /bin/ln -s '" + KSRC + "' '" + KLINK + "'; /bin/ln -s '" + MSRC + "' '" + MLINK + "'");
  globalThis.__cdbTpmAtStart = { state: "denied" }; setProbe(Object.assign({}, PROBE_OK, { kvm: "no_permission" }));
  await m.call(SETUP);
  s = await st();
  ok(s.cloud === "restart" && s.vm === "restart" && J(s.restart) === J({ cloud: true, vm: true }) && !s.parts.length, "after the run: restart owed for both, nothing left to set", J(s));
  globalThis.__cdbTpmAtStart = { state: "ok" }; setProbe(PROBE_OK);
  const line = (t) => putLog(fmtTs(Date.now()) + " [info] " + t + "\n");
  const KEYED = fmtTs(Date.now()) + " [info] connect frame sent: device_id keyed\n";
  line("connect frame sent: device_id keyless (row_pk_no_row)");
  s = await st();
  ok(s.cloud === "register" && s.vm === "ok" && J(s.restart) === J({ cloud: false, vm: false }), "after the restart: the VM ready, the key not registered", J(s));
  putLog(KEYED + fmtTs(Date.now()) + " [info] connecting DO bridge with: computer_screenshot\n");
  ok((await st()).cloud === "ok", "registered and offered: ready");
  putLog(KEYED + fmtTs(Date.now()) + " [info] connecting DO bridge with: files\n");
  ok((await st()).cloud === "held", "no computer tools offered: held back by the app");
  setDecision({ wayland: true, backend: "none" });
  ok((await st()).cloud === "nobridge", "on Wayland without a bridge: that is the reason");
  setDecision({});
  for (const [t, want] of [["connect frame sent: device_id keyless (row_pk_directory)", "unreachable"], ["connect frame sent: device_id keyless (other)", "keyless"],
    ["connect frame sent: device_id none", "keyless"], ["connect frame sent: device_id keyed", "unreported"], ["nothing", "rotated"]]) {
    line(t);
    ok((await st()).cloud === want, "'" + t + "' -> " + want, (await st()).cloud);
  }
  putLog(fmtTs(procStart) + " [info] nothing\n");
  ok((await st()).cloud === "unreported", "a log from the start with no word of it: not reported yet");
  rmSync(MAINLOG);
  ok((await st()).cloud === "log-error", "no log to read: unknown, never ready");
  // Undo: a restart is owed in the other direction too.
  setDev("denied"); setNode(KDEV, "denied"); setLink("absent"); setKLinks("absent", "absent"); putLog(KEYED);
  s = await st();
  ok(s.cloud === "needs" && s.vm === "needs" && J(s.restart) === J({ cloud: true, vm: true }), "after an undo: needs setup again, and the running app still has the old access", J(s));

  setupState(); setLink("ours"); setKLinks("ours", "ours");
  s = await st();
  const grp = spawnSync("id", ["-gn"], { encoding: "utf8" }).stdout.trim();
  ok(s.cloud === "seat" && s.vm === "seat" && !s.parts.length && s.kind === null, "rules there, no access (remote login): no button that cannot help", J(s));
  const fakeGroups = [["__cdbEx_CUS_GROUP = \"/etc/group\"", "__cdbEx_CUS_GROUP = " + J(join(base, "group"))]];
  const gid = spawnSync("id", ["-g"], { encoding: "utf8" }).stdout.trim();
  writeFileSync(join(base, "group"), "kvm:x:" + gid + ":\n");
  s = await st(load({ edits: fakeGroups }));
  ok(s.group === "sudo usermod -aG kvm \"$USER\"", "the group command, once per group", J(s.group) + " " + grp);
  writeFileSync(join(base, "group"), "root:x:" + gid + ":\n");
  s = await st(load({ edits: fakeGroups }));
  ok(s.group === null, "never the root group", J(s.group));
  setupState(); setLink("foreign"); setKLinks("foreign", "absent");
  s = await st();
  ok(s.cloud === "foreign" && s.vm === "foreign" && !s.parts.length, "another file in the rule's place: no button, it is not replaced", J(s));
  setupState({ tpm: "absent", kvm: "absent" });
  s = await st();
  ok(s.cloud === "notpm" && s.vm === "novirt" && s.kind === null && !s.missing.length, "no TPM, no virtualization", J(s));
  // Not through a group either (the fixture's files belong to this user's group).
  const noGroup = load({ edits: [['if (typeof d.gid !== "number") return false;', "return false;"]] });
  setupState({ tpm: "ok" }); combined(CT + CK);
  s = await st(noGroup);
  const kept = await noGroup.call(SETUP);
  ok(s.cloud === "session" && s.parts.join() === "tpm,kvm" && kept.ok && J(ran()) === J([CHELPER_FAKE + " enable tpm kvm"]), "access without a rule of ours: works now, and Set up keeps it", J([s, kept]));
  setupState({ kvm: "ok" }); setNode(VDEV, "absent"); setKLinks("ours", "ours");
  s = await st();
  ok(s.vm === "module" && s.modprobe === "sudo modprobe vhost_vsock" && !s.parts.includes("kvm"), "only the module missing: the modprobe command", J(s));
  setModules(false);
  s = await st();
  ok(s.vm === "nokernel" && s.modprobe === null, "no modules for the running kernel: not a permission", J(s));
  setupState({ kvm: "ok" }); setProbe(undefined);
  ok((await st()).vm === "noprobe", "no capture of the app's probe: unknown");
  setProbe(null);
  ok((await st()).vm === "unreported", "not checked yet: unknown");
}

section("Set up: nobody at this computer's screen");
{
  const grp = [["__cdbEx_CUS_GROUP = \"/etc/group\"", "__cdbEx_CUS_GROUP = " + J(join(base, "group"))]];
  const gid = spawnSync("id", ["-g"], { encoding: "utf8" }).stdout.trim();
  writeFileSync(join(base, "group"), "tss:x:" + gid + ":\n");
  const g = load({ edits: grp });
  const uaccess = (s) => /tee |cdb-(cowork|tpm|kvm)-access enable/.test([s.command, s.group, s.modprobe].join(" "));
  for (const [seat, n] of [["other", "someone else at the screen (xrdp behind a greeter)"], ["empty", "no active session at the seat"], ["fail", "loginctl fails (no logind)"]]) {
    setupState(); mode("seat", seat);
    const st = await g.call("cdb-cu-status:read"), s = st.setup;
    const r = await g.call(SETUP), r2 = await g.call("cdb-cu-status:tpm-enable"), r3 = await g.call("cdb-cu-status:kvm-enable");
    ok(s.cloud === "noseat" && s.vm === "noseat" && s.kind === null && !s.parts.length && s.group === "sudo usermod -aG tss \"$USER\"" && !uaccess(s), n + ": the group first, no button and no rule command", J(s));
    ok(st.actions.tpmEnable.kind === "noseat" && st.actions.kvmEnable.kind === "noseat" && r.code === "nothing-to-do" && r2.code === "not-allowed" && r3.code === "not-allowed" && !/ enable|tee /.test(J([r, r2.command, r3.command])) &&
      DIALOG.calls.length === 0 && log().indexOf("pkexec") < 0, "  and neither Set up nor the single Enables ask or run anything", J([r, r2, r3]));
  }
  setupState(); globalThis.__cdbToolPath = undefined;
  let s = (await g.call("cdb-cu-status:read")).setup;
  globalThis.__cdbToolPath = TOOLS;
  ok(s.cloud === "noseat" && s.kind === null, "no loginctl on this system: unknown is not offered as if the rule helped", J(s));
  setupState(); mode("seat", "hang");
  s = (await load({ seatMs: 200 }).call("cdb-cu-status:read")).setup;
  ok(s.cloud === "noseat", "a loginctl that hangs: unknown after its timeout", J(s.cloud));
  setupState(); mode("seat", "other"); writeFileSync(CONTAINER, "");
  s = (await read()).setup;
  ok(s.why === "container" && s.kind === "command", "in a container the seat cannot be seen: the host command, as before", J(s));
  setupState(); mode("seat", "other"); process.env.CLAUDE_APPIMAGE_PATH = "/x.AppImage";
  s = (await g.call("cdb-cu-status:read")).setup;
  ok(!!s.group && !uaccess(s), "the AppImage without a seat: the group too", J(s));
  setupState(); mode("seat", "other"); writeFileSync(NIXOS, "");
  s = (await g.call("cdb-cu-status:read")).setup;
  ok(s.group === "users.users.<your name>.extraGroups = [ \"tss\" ];" && s.nixos === true && s.kind === null, "NixOS without a seat: extraGroups, not usermod", J(s));
  setupState(); mode("seat", "other"); setLink("ours"); mode("helper", "disabled");
  let r = await m.call("cdb-cu-status:tpm-disable");
  ok(r.code === "not-allowed" && r.command === "sudo " + HELPER_FAKE + " disable", "Disable without a seat: polkit would refuse, so the command", J(r));
  // A device of root:root has no group to join.
  writeFileSync(join(base, "group"), "root:x:" + gid + ":\n");
  for (const [n, prep, want, foreign] of [["no seat", () => mode("seat", "other"), "noseat", []], ["our rule gives nothing", () => { setLink("ours"); setKLinks("ours", "ours"); }, "seat", []],
    ["another file in its place", () => { setLink("foreign"); setKLinks("absent", "foreign"); }, "foreign", [LINK, MLINK]]]) {
    setupState(); prep();
    s = (await g.call("cdb-cu-status:read")).setup;
    ok(s.cloud === want && s.vm === want && s.group === null && s.nogroup === true && J(s.foreign) === J(foreign), "root:root, " + n + ": says that there is no group, names the other file", J(s));
  }
  setupState(); mode("seat", "other"); setNode(KDEV, "ok"); setNode(VDEV, "absent"); setDev("absent");
  s = (await read()).setup;
  ok(s.vm === "module" && s.modprobe === "sudo modprobe vhost_vsock", "no seat, only the module missing: modprobe is what helps", J(s));
}

section("Set up: NixOS follows its options (flake.nix: a rule file, and boot.kernelModules)");
{
  const nix = async (link, klink, kvm, vs, seat) => { setupState({ kvm }); setLink(link); setKLinks(klink, "absent"); setNode(VDEV, vs); setModules(false); writeFileSync(NIXOS, ""); if (seat) mode("seat", seat); return await read(); };
  const flake = readFileSync(join(ROOT, "flake.nix"), "utf8");
  ok(/kvmCfg\.enable \{\s*services\.udev\.packages = \[ kvmRule \];\s*boot\.kernelModules = \[ "vhost_vsock" \];/.test(flake), "the option still does what this page says");
  let r = await nix("file", "absent", "ok", "absent");
  ok(r.setup.vm === "needs" && r.setup.command === "programs.claude-desktop-extra.kvmAccess.enable = true;" && /kvmAccess option loads/.test(r.rows.vsock.fact), "no vhost-vsock, option off: the option, which loads the module (NixOS has no /lib/modules)", J([r.setup, r.rows.vsock]));
  for (const [kvm, vs] of [["denied", "denied"], ["ok", "absent"]]) {
    r = await nix("file", "file", kvm, vs);
    ok(r.setup.vm === "nixos-on" && r.setup.cloud === "nixos-on" && r.setup.command === null && r.actions.kvmEnable.disabled === "Already enabled in your NixOS configuration", "option on, kvm " + kvm + ", vsock " + vs + ": not asked for again", J(r.setup));
  }
}

section("Set up: a helper that outlives its timeout, and what else can go wrong around it");
{
  // execFile when kill() is not permitted: it answers at once with syscall "kill",
  // while the child goes on.
  const { EventEmitter } = require2("node:events");
  const cp = require2("child_process");
  const realExec = cp.execFile;
  let child = null;
  function late() {
    cp.execFile = (bin, args, opts, cb) => {
      if (bin !== PKEXEC_FAKE) return realExec(bin, args, opts, cb);
      child = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null });
      setTimeout(() => cb(Object.assign(new Error("kill EPERM"), { code: "EPERM", syscall: "kill" }), "", ""), 5);
      return child;
    };
  }
  for (const [ch, n] of [[SETUP, "Set up"], ["cdb-cu-status:tpm-enable", "Enable TPM access"]]) {
    setupState(); late();
    const r = await m.call(ch);
    const during = [await m.call(SETUP), await m.call("cdb-cu-status:kvm-enable")];
    child.exitCode = 0; child.emit("exit", 0);
    await new Promise((res) => setTimeout(res, 5));
    cp.execFile = realExec;
    setupState();
    const after = await m.call(SETUP);
    ok(r.ok === false && r.code === (ch === SETUP ? "unknown" : "timeout") && /still running or finished late - press Re-check$/.test(r.error) && !/EPERM/.test(J(r)), n + ": unknown, still running or finished late, no EPERM", J(r));
    ok(during.every((d) => d.code === "busy") && after.ok === true, "  no second prompt until it has really ended, then again", J([during, after]));
  }
  cp.execFile = realExec;
  // pkexec that cannot start at all.
  const broken = join(binNoPk, "pkexec-broken");
  writeFileSync(broken, "#!/nonexistent/interpreter\n"); chmodSync(broken, 0o4755);
  setupState();
  let r = await load({ pkexec: [broken] }).call(SETUP);
  ok(r.ok === false && r.code === "error" && r.parts.every((p) => p.result === "notrun") && /could not be started/.test(r.error), "a pkexec that cannot be started: nothing ran, never done", J(r));
  setupState(); chmodSync(CHELPER_FAKE, 0o775);
  const s = (await load({ pkexec: [join(base, "no-pkexec")] }).call("cdb-cu-status:read")).setup;
  chmodSync(CHELPER_FAKE, 0o755);
  ok(s.kind === "command" && s.command === "sudo " + HELPER_FAKE + " enable\nsudo " + KHELPER_FAKE + " enable" && s.manual.sudo.indexOf(CHELPER_FAKE) < 0, "a combined helper others can write to is never named in a sudo command", J(s));
  for (const [n, w] of [["hidden", { isVisible: () => false }], ["minimized", { isVisible: () => true, isMinimized: () => true }]]) {
    setupState(); Object.assign(FAKE_WIN, w);
    r = await m.call(SETUP);
    delete FAKE_WIN.isVisible; delete FAKE_WIN.isMinimized;
    ok(r.code === "declined" && DIALOG.calls.length === 0 && log() === "", "a " + n + " window is not asked: declined, nothing runs", J([r, DIALOG.calls.length]));
  }
  // The box taken out is a no to the TPM.
  const held = load({ cooldownMs: 30000 });
  setupState(); DIALOG.ticked = false; combined(CK);
  r = await held.call(SETUP);
  setupState({ kvm: "ok" });
  const again = await held.call(SETUP), single = await held.call("cdb-cu-status:tpm-enable");
  ok(r.ok && again.code === "cooldown" && single.code === "cooldown" && DIALOG.calls.length === 0, "box not ticked: the TPM is not asked for again at once, here or by its Enable", J([again, single]));
  ok([again, single].every((x) => /^The virtual machine part is set and TPM access was left out\. It can be set up in \d+ s\.$/.test(x.error)), "  and the reason is what happened, not 'declined or failed'", J([again.error, single.error]));
  setupState({ kvm: "ok" }); DIALOG.answer = 0;
  const heldB = load({ cooldownMs: 30000 });
  await heldB.call(SETUP);
  const no2 = await heldB.call(SETUP);
  ok(/^The last try was declined or failed\. Try again in \d+ s\.$/.test(no2.error), "after a real no: declined or failed", no2.error);
  // modprobe failed: its line, not the same command again.
  for (const via of ["combined", "single"]) {
    const mod = load();
    setupState({ tpm: "ok", kvm: "ok", policy: via === "combined" }); setLink("ours"); setNode(VDEV, "absent");
    const before = (await mod.call("cdb-cu-status:read")).setup;
    combined("cdb-cowork-access: kvm failed exit=6 cdb-kvm-access: links done, but modprobe vhost_vsock failed\n", 20); mode("khelper", "e6");
    r = await mod.call(SETUP);
    setKLinks("ours", "ours");
    const st = (await mod.call("cdb-cu-status:read")).setup;
    ok(before.vm === "needs" && r.code === "failed" && st.vm === "modfail" && st.modprobe === null && st.modfail === "cdb-kvm-access: links done, but modprobe vhost_vsock failed", via + ": modprobe failed: the helper's line, no second modprobe", J([r, st]));
    setNode(VDEV, "ok");
    ok((await mod.call("cdb-cu-status:read")).setup.vm === "ok", "  and ready once the device is there");
  }
  reset(); resetKvm();
}

section("The TPM opens, but the app cannot use it (an owner password, fixture device-key-log.tsv)");
{
  const cases = keyLogCases;
  const write = (c) => writeKeyLog(MAINLOG, c, { begin: fmtTs(procStart), now: fmtTs(procStart + 3600e3), old: fmtTs(procStart - 3600e3) });
  const FACT = { owner: "The TPM has an owner password, so Claude cannot create its device key.", unusable: "Claude can open the TPM but could not use it." };
  for (const c of cases) {
    const { want, name } = c;
    setupState({ tpm: "ok", kvm: "ok" }); setLink("ours"); globalThis.__cdbTpmAtStart = { state: "ok" };
    write(c);
    const r = await read();
    if (c.cut) ok(r.rows.cloud.status === "unknown", "  a frame whose line is cut is not read", J(r.rows.cloud));
    ok(want === "unknown" ? r.rows.tpm.status === "unknown" && /log no longer reaches back/.test(r.rows.tpm.fact) && r.setup.key === null && !/^key-/.test(r.setup.cloud) : want === "ok" ? r.rows.tpm.status === "ok" && r.setup.key === null && !/^key-/.test(r.setup.cloud)
      : r.rows.tpm.status === "action" && r.rows.tpm.fact === FACT[want] && r.setup.key === want && r.setup.cloud === "key-" + want, name + ": " + want, J([r.rows.tpm, r.setup.key, r.setup.cloud]));
  }
  ok(cases.length >= 47 && cases.filter((c) => c.want === "unknown").length === 5, "the shared cases are there: " + cases.length);
  const own = cases.find((c) => c.want === "owner");
  // Nothing on this path may block the app: 10 MiB is the size at which the log is rotated.
  setupState({ tpm: "ok", kvm: "ok" }); setLink("ours"); globalThis.__cdbTpmAtStart = { state: "ok" }; write(own);
  appendFileSync(MAINLOG, (fmtTs(Date.now()) + " [info] " + "y".repeat(120) + "\n").repeat(68000));
  let beat = performance.now(), gap = 0;
  const pulse = setInterval(() => { const t = performance.now(); gap = Math.max(gap, t - beat); beat = t; }, 1);
  const big = await read();
  clearInterval(pulse);
  ok(big.setup.key === "owner" && gap < 500, "a log of 10 MiB is read in small steps", J([big.setup.key, Math.round(gap)]));
  // The computer slept 9 of 10 hours: uptime() did not count them, the run is as old as it is.
  {
    const uptime = process.uptime, h = (n) => fmtTs(Date.now() - n * 3600e3);
    process.uptime = () => 36000;
    const slept = load();
    process.uptime = () => 3600;
    try {
      setupState({ tpm: "ok", kvm: "ok" }); setLink("ours"); globalThis.__cdbTpmAtStart = { state: "ok" };
      writeKeyLog(MAINLOG, own, { begin: h(10), now: h(9), old: h(20) });
      let got = await slept.call("cdb-cu-status:read");
      ok(got.setup.key === "owner", "after a sleep: the failure of 9 hours ago is still this run's", J([got.setup.key, got.rows.tpm]));
      putLog(h(10) + " [info] Starting app {\n" + h(9) + " [info] connecting DO bridge with: computer_screenshot\n" + h(9) + " [info] [remote-tools-device] connect frame sent: device_id keyed\n");
      got = await slept.call("cdb-cu-status:read");
      ok(got.rows.cloud.status === "ok", "  and so is the last connect frame (the cloud row)", J(got.rows.cloud));
    } finally { process.uptime = uptime; }
  }
  // The failure across the border of two reads, and after a line longer than one.
  const step = Number(new Function("return " + readFileSync(MAIN_JS, "utf8").match(/var __cdbEx_CUS_LOG_CHUNK = ([\d *]+);/)[1])());
  for (const len of [step - 200, step * 2 + 50]) {
    setupState({ tpm: "ok", kvm: "ok" }); setLink("ours"); globalThis.__cdbTpmAtStart = { state: "ok" };
    putLog(fmtTs(Date.now()) + " [info] Starting app {\n" + "x".repeat(len) + "\n" + fmtTs(Date.now()) + " " + own.lines[0] + "\n");
    const got = (await read()).setup.key;
    ok(got === "owner", "the failure is found across two reads, " + len + " bytes before it", J(got));
  }
  setupState({ tpm: "ok", kvm: "ok" }); setLink("ours"); globalThis.__cdbTpmAtStart = { state: "denied" }; write(own);
  let r = await read();
  ok(r.setup.cloud === "restart" && r.setup.key === null && /restart Claude/.test(r.rows.tpm.fact), "no access at the start of the app: the restart comes first", J([r.rows.tpm, r.setup.cloud]));
  setupState({ kvm: "ok" }); write(own);
  r = await read();
  ok(r.setup.cloud === "needs" && r.setup.key === null, "no access now: the permission comes first", J(r.setup.cloud));
  setupState({ tpm: "ok", kvm: "ok" }); setLink("ours"); write(own);
  r = await m.callAs(sender3p, "cdb-cu-status:read");
  ok(r.setup.cloud === "3p" && r.setup.key === null && r.rows.tpm.status === "na", "3P: not used", J([r.rows.tpm, r.setup.cloud]));
  delete globalThis.__cdbTpmAtStart; reset(); resetKvm();
}

section("Disable by hand does what the helpers do");
{
  for (const [helper, key, nodes, link] of [["cdb-tpm-access", "tpmDisable", [DEV], [LINK]], ["cdb-kvm-access", "kvmDisable", [KDEV, VDEV], [KLINK, MLINK]]]) {
    const sh = readFileSync(join(ROOT, "packaging", "udev", helper), "utf8");
    // Every udevadm call that changes something, and the ACL step.
    const runs = Array.from(new Set(Array.from(sh.matchAll(/^\s*"\$UDEVADM" ((?:control|trigger|settle) [^>\n]*?) >&2/gm), (x) => x[1])));
    ok(runs.length === 3 && /"\$SETFACL" -b -- "\$1"/.test(sh), helper + ": reload, trigger, settle and setfacl -b are found", J(runs));
    for (const how of ["AppImage", "container"]) {
      reset(); resetKvm(); setLink("ours"); setKLinks("ours", "ours"); setDev("ok");
      if (how === "AppImage") { process.env.CLAUDE_APPIMAGE_PATH = "/x.AppImage"; chmodSync(udevDir, 0o775); } else writeFileSync(CONTAINER, "");
      const a = (await read()).actions[key], ls = a.text.split("\n");
      ok(a.kind === "command" && ls[0] === "sudo rm -f " + link.join(" ") && J(ls.slice(1, 4)) === J(runs.map((x) => "sudo udevadm " + x)) &&
        ls[4] === "sudo setfacl -b " + nodes.join(" ") && ls.length === 5, helper + ", " + how + ": link, reload, trigger, settle, ACL of each device, in that order", J(a));
    }
  }
  reset(); resetKvm(); setKLinks("ours", "ours"); setNode(VDEV, "absent"); process.env.CLAUDE_APPIMAGE_PATH = "/x.AppImage"; chmodSync(udevDir, 0o775);
  let a = (await read()).actions.kvmDisable;
  ok(a.text === krm(KDEV), "no /dev/vhost-vsock: it is not named", J(a));
  // Every TPM the rule covers, in order, and nothing that only looks like one.
  const more = ["tpmrm10", "tpmrm2", "tpmrm3x", "tpmrm"].map((n) => join(dirname(DEV), n));
  more.forEach((f) => writeFileSync(f, ""));
  reset(); setLink("ours"); setDev("ok"); process.env.CLAUDE_APPIMAGE_PATH = "/x.AppImage"; chmodSync(udevDir, 0o775);
  let t = (await read()).actions.tpmDisable;
  ok(t.text === RM + " " + more[1] + " " + more[0], "two more TPM nodes: each is named", J(t));
  more.forEach((f) => rmSync(f));
  delete process.env.CLAUDE_APPIMAGE_PATH; reset(); resetKvm(); setKLinks("ours", "ours"); setNode(VDEV, "absent"); writeFileSync(CONTAINER, "");
  a = (await read()).actions.kvmDisable;
  ok(a.where === "host" && a.text === krm(KDEV, VDEV), "a container does not see the host's devices: both are named", J(a));
  reset(); resetKvm();
}

section("A command for the terminal names the profile that runs");
{
  const was = process.env.CLAUDE_PROFILE;
  for (const [name, want] of [[undefined, ""], ["", ""], ["work", " --profile=work"], ["a_B-9", " --profile=a_B-9"], ["x; rm -rf ~", ""], ["a\nb", ""], ["$(id)", ""]]) {
    if (name === undefined) delete process.env.CLAUDE_PROFILE; else process.env.CLAUDE_PROFILE = name;
    reset(); setDev("ok"); putLog(fmtTs(Date.now()) + " [info] [remote-tools-device] connect frame sent: device_id keyless (cooldown)\n");
    const r = await read();
    ok(r.diagnose === "claude-desktop --diagnose" + want && r.rows.cloud.fact.endsWith("run claude-desktop --diagnose" + want), "profile " + J(name) + ": " + r.diagnose, J([r.diagnose, r.rows.cloud]));
  }
  if (was === undefined) delete process.env.CLAUDE_PROFILE; else process.env.CLAUDE_PROFILE = was;
  reset();
}

section("Set up: the packages, the same commands as Cowork's own popup (patches/linux/fix_cowork_install_hint_linux.nim)");
{
  const nim = readFileSync(join(ROOT, "patches", "linux", "fix_cowork_install_hint_linux.nim"), "utf8");
  const part = nim.slice(nim.indexOf("const WRAPPER* ="), nim.indexOf("let reOld*"));
  // Nim's string escapes there (\" and \\) are JSON's.
  const exact = Array.from(part.matchAll(/"((?:[^"\\]|\\.)*)"/g), (x) => JSON.parse('"' + x[1] + '"')).join("");
  ok(/^\(function\(u\)\{try/.test(exact) && exact.length > 500, "the patch's wrapper is found");
  function popup(osText, arch, virtiofsd) {
    const up = ["sudo apt install"].concat(arch === "arm64" ? ["qemu-system-arm", "qemu-efi-aarch64"] : ["qemu-system-x86", "ovmf"], virtiofsd ? ["virtiofsd"] : []).join(" ");
    return vm.runInNewContext("(" + exact + ")(" + J(up) + ")", { process: { arch }, require: () => ({ readFileSync: () => osText }) });
  }
  const OS = { debian: "ID=debian\nVERSION_ID=\"13\"", ubuntu: "ID=ubuntu\nID_LIKE=debian", mint: "ID=linuxmint\nID_LIKE=\"ubuntu debian\"", fedora: "ID=fedora\nVARIANT_ID=kde",
    rhel: "ID=\"rhel\"\nID_LIKE=\"fedora\"", rocky: "ID=\"rocky\"\nID_LIKE=\"rhel centos fedora\"", alma: "ID=almalinux", oracle: "ID=ol", arch: "ID=arch", manjaro: "ID=manjaro\nID_LIKE=arch",
    endeavour: "ID=endeavouros", cachy: "ID=cachyos\nID_LIKE=arch", tumbleweed: "ID=opensuse-tumbleweed\nID_LIKE=\"opensuse suse\"", sles: "ID=sles", gentoo: "ID=gentoo", nixos: "ID=nixos",
    silverblue: "ID=fedora\nVARIANT_ID=silverblue\nOSTREE_VERSION='43.1'", kinoite: "ID=fedora\nVARIANT_ID=kinoite", bazzite: "ID=bazzite\nID_LIKE=\"fedora\"\nVARIANT_ID=bazzite-deck\nOSTREE_VERSION='43.1'" };
  const image = ["silverblue", "kinoite", "bazzite"];
  const diff = [];
  const realArch = Object.getOwnPropertyDescriptor(process, "arch");
  for (const arch of ["x64", "arm64"]) for (const [n, t] of Object.entries(OS)) for (const v of [true, false]) {
    setupState({ kvm: "ok", os: t + "\n" });
    // The image ships the firmware; everywhere else the popup names it with QEMU.
    setProbe(Object.assign({}, PROBE_OK, { qemuPath: null, virtiofsdPath: v ? null : "/usr/libexec/virtiofsd" }, image.includes(n) ? {} : { firmwarePath: null }));
    Object.defineProperty(process, "arch", { value: arch, configurable: true });
    const p = (await read()).setup.packages;
    Object.defineProperty(process, "arch", realArch);
    const theirs = popup(t, arch, v);
    // Gentoo on aarch64: the popup keeps upstream's apt text, this page says nothing it cannot keep.
    if (n === "gentoo" && arch === "arm64" ? p !== null : !p || p.text !== theirs) diff.push(n + " " + arch + ": " + J(p) + " / " + theirs);
  }
  ok(!diff.length, "one table: " + Object.keys(OS).length + " distributions, both architectures, with and without virtiofsd", diff.slice(0, 3).join(" | "));
  setupState({ kvm: "ok", os: "ID=bazzite\nID_LIKE=\"fedora\"\nVARIANT_ID=bazzite-gnome\nOSTREE_VERSION=43\n" });
  setProbe(Object.assign({}, PROBE_OK, { qemuPath: null, virtiofsdPath: null }));
  let s = (await read()).setup;
  ok(s.vm === "packages" && J(s.missing) === J(["QEMU", "virtiofsd"]) && s.packages.kind === "ostree" && /^rpm-ostree install --idempotent --allow-inactive qemu-system-(x86|aarch64) virtiofsd$/.test(s.packages.text), "an ostree image: rpm-ostree, never dnf or apt", J(s.packages));
  // Only what is missing, in every family's words.
  const only = async (os, probe) => { setupState({ kvm: "ok", os }); setProbe(Object.assign({}, PROBE_OK, probe)); const p = (await read()).setup.packages; return p && p.text; };
  if (process.arch === "x64") {
    const V = { virtiofsdPath: null }, FW = { firmwarePath: null }, Q = { qemuPath: null };
    const got = [await only("ID=ubuntu\n", V), await only("ID=fedora\n", FW), await only("ID=rhel\n", Q), await only("ID=arch\n", Object.assign({}, Q, V)), await only("ID=gentoo\n", FW),
      await only("ID=gentoo\n", V), await only("ID=nixos\n", V), await only("ID=fedora\nVARIANT_ID=kinoite\n", V), await only("ID=debian\nOSTREE_VERSION=1\n", V)];
    ok(J(got) === J(["sudo apt install virtiofsd", "sudo dnf install edk2-ovmf", "sudo dnf install qemu-kvm", "sudo pacman -S qemu-system-x86 virtiofsd", "sudo emerge --ask app-emulation/qemu",
      "sudo emerge --ask app-emulation/virtiofsd", "add virtiofsd to environment.systemPackages", "rpm-ostree install --idempotent --allow-inactive virtiofsd", null]), "only what is missing is named", J(got));
  }
  for (const os of ["ID=void\n", "ID=slackware\nID_LIKE=none\n", "ID=constructor\n", null]) {
    setupState({ kvm: "ok", os });
    setProbe(Object.assign({}, PROBE_OK, { qemuPath: null }));
    s = (await read()).setup;
    ok(s.vm === "packages" && s.packages === null, "an unknown distribution (" + J(os) + "): no command is made up", J(s.packages));
  }
  setupState({ os: "ID=debian\nVERSION_ID=\"12\"\n" });
  setProbe(Object.assign({}, PROBE_OK, { kvm: "no_permission", virtiofsdPath: null }));
  s = (await read()).setup;
  ok(s.vm === "debian12" && s.packages === null && J(s.parts) === J(["tpm"]), "Debian 12: the VM cannot work, so no package command and no KVM permission", J(s));
  rmSync(OSREL, { force: true });
  delete globalThis.__cdbTpmAtStart;
  reset(); resetKvm();
}

section("Cowork (Linux): win32 refusals");
{
  const w = load({ platform: "win32" });
  const outs = await Promise.all(["kvm-enable", "kvm-disable", "icon"].map((c) => w.call("cdb-cu-status:" + c)));
  ok(outs.every((o) => J(o) === J({ ok: false, error: "Computer Use status is Linux only" })), "the new cdb-cu-status channels answer Linux only", J(outs));
  const o = await w.call("cdb-extra:open-settings");
  ok(J(o) === J({ ok: false, error: "Linux only" }), "open-settings answers Linux only", J(o));
  const chatOuts = await Promise.all([
    w.call("cdb-chat-composer:read"),
    w.call("cdb-chat-composer:set", true),
    w.call("cdb-reply-field:read"),
    w.call("cdb-reply-field:set", true),
  ]);
  ok(chatOuts.every((c) => c && c.ok === false && /Linux only/.test(c.error)),
     "message input appearance channels answer Linux only on win32", J(chatOuts));
  const alertOuts = await Promise.all([
    w.call("cdb-github-alerts:read"),
    w.call("cdb-github-alerts:set", true),
    w.call("cdb-alert-icons:read"),
    w.call("cdb-alert-icons:set", true),
  ]);
  ok(alertOuts.every((c) => J(c) === J({ ok: false, error: "GitHub alert callouts are Linux only" })),
     "GitHub alert channels answer Linux only on win32", J(alertOuts));
  const sessOuts = await Promise.all([
    w.call("cdb-sidebar-sessions:read"),
    w.call("cdb-sidebar-sessions:set", true),
    w.call("cdb-sidebar-sessions:pinned-read"),
    w.call("cdb-sidebar-sessions:pinned-set", false),
  ]);
  ok(sessOuts.every((c) => J(c) === J({ ok: false, error: "the Sessions sidebar row is Linux only" })),
     "Sessions sidebar row channels answer Linux only on win32", J(sessOuts));
  const sysOuts = await Promise.all([
    w.call("cdb-system-info:read"),
    w.call("cdb-system-info:set", true),
    w.call("cdb-system-info:unit-read"),
    w.call("cdb-system-info:unit-set", "C"),
    w.call("cdb-system-info:sample", "~"),
  ]);
  ok(sysOuts.every((c) => J(c) === J({ ok: false, error: "System info in the side panel is Linux only" })),
     "System info channels answer Linux only on win32", J(sysOuts));
}

server.close();
rmSync(base, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
