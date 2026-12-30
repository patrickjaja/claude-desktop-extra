/*
 * udevadm-acl.mjs - what udevadm and getfacl print for the three device nodes of
 * the access helpers, stubs that answer with it, and the ACL checks that
 * cdb-tpm-access and cdb-kvm-access share (their ACL code is the same text).
 *
 * The property lists are real output: systemd 262 on Arch (2026-12-29) for the
 * tagged state. The other states were read from systemd 262 and 260 in containers
 * with a device database entry written for each: both leave the CURRENT_TAGS line
 * out when the device has no current tag, also while the sticky TAGS still name
 * uaccess. So a missing line alone does not mean "a udev without the property".
 */
import { writeFileSync, mkdirSync, rmSync, existsSync, chmodSync } from "node:fs";
import { join, basename } from "node:path";

const PROPS = {
  kvm: "DEVPATH=/devices/virtual/misc/kvm\nDEVNAME=/dev/kvm\nMAJOR=10\nMINOR=232\nSUBSYSTEM=misc\nUSEC_INITIALIZED=4197634\n",
  "vhost-vsock": "DEVPATH=/devices/virtual/misc/vhost-vsock\nDEVNAME=/dev/vhost-vsock\nMAJOR=10\nMINOR=241\nSUBSYSTEM=misc\nUSEC_INITIALIZED=4197285\n",
  tpmrm0: "DEVPATH=/devices/platform/STM0125:00/tpmrm/tpmrm0\nDEVNAME=/dev/tpmrm0\nMAJOR=252\nMINOR=65536\nSUBSYSTEM=tpmrm\nUSEC_INITIALIZED=4200509\n" +
    "ID_TPM2_MANUFACTURER=STM\nID_PATH=platform-STM0125:00\nID_PATH_TAG=platform-STM0125_00\nID_FOR_SEAT=tpmrm-platform-STM0125_00\nSYSTEMD_WANTS=tpm2.target\n",
};
PROPS.tpmrm1 = PROPS.tpmrm0.replaceAll("tpmrm0", "tpmrm1");
const STICKY = "TAGS=:seat:uaccess:\n";
const DB_NEW = "P: /devices/virtual/tty/tty1\nE: DEVNAME=/dev/tty1\nE: TAGS=:systemd:\nE: CURRENT_TAGS=:systemd:\n\n";
const DB_OLD = "P: /devices/virtual/tty/tty1\nE: DEVNAME=/dev/tty1\nE: TAGS=:systemd:\n\n";

// state -> [properties of the node (null: unknown to udev), export-db, what happens to its ACL]
const CLEARED = "cleared", GRANTED = "granted", UNSAID = "unsaid";
export const STATES = {
  "no CURRENT_TAGS line (systemd 260, 262), sticky TAGS": [(p) => p + STICKY, DB_NEW, CLEARED],
  "neither TAGS nor CURRENT_TAGS, a udev that has the property": [(p) => p, DB_NEW, CLEARED],
  "an empty CURRENT_TAGS line": [(p) => p + STICKY + "CURRENT_TAGS=\n", DB_NEW, CLEARED],
  "another current tag (:systemd:)": [(p) => p + "TAGS=:seat:systemd:uaccess:\nCURRENT_TAGS=:systemd:\n", DB_NEW, CLEARED],
  "a current tag that only contains the word": [(p) => p + "TAGS=:no-uaccess:uaccess:\nCURRENT_TAGS=:no-uaccess:\n", DB_NEW, CLEARED],
  "another rule still tags it uaccess": [(p) => p + STICKY + "CURRENT_TAGS=:seat:uaccess:\n", DB_NEW, GRANTED],
  "an old udev without the property": [(p) => p + STICKY, DB_OLD, UNSAID],
  "a device udev has not processed": [(p) => p.replace(/^USEC_INITIALIZED=.*\n/m, ""), DB_NEW, UNSAID],
  "a node udev does not know": [null, DB_NEW, UNSAID],
};
const GONE = "no CURRENT_TAGS line (systemd 260, 262), sticky TAGS";

// Stubs for udevadm, getfacl and setfacl in <stubs>, steered by files in <dir>
// (the combined helper starts the two others with an empty environment).
export function aclStubs(stubs, dir, log) {
  mkdirSync(dir, { recursive: true });
  const exe = (name, body) => { const f = join(stubs, name); rmSync(f, { force: true }); writeFileSync(f, "#!/bin/sh\n" + body); chmodSync(f, 0o755); };
  const put = (n, text) => { if (text === null) rmSync(join(dir, n), { force: true }); else writeFileSync(join(dir, n), text); };
  const S = {
    getfacl: () => exe("getfacl", '[ ! -e "' + dir + '/getfacl-fails" ] || exit 1\nfor n; do :; done\n' +
      '[ "$1 $2 $3" = "-s -p --" ] || exit 9\n[ -e "' + dir + '/acl-${n##*/}" ] || exit 0\n' +
      'printf \'# file: %s\\n# owner: root\\n# group: kvm\\nuser::rw-\\nuser:test:rw-\\ngroup::rw-\\nmask::rw-\\nother::---\\n\\n\' "$n"\n'),
    setfacl: () => exe("setfacl", "printf 'setfacl %s\\n' \"$*\" >> \"" + log + '"\nfor n; do :; done\n' +
      '[ ! -e "' + dir + '/setfacl-fails-${n##*/}" ] || exit 1\nrm -f "' + dir + '/acl-${n##*/}"\n'),
    // state of one node, or of every node in the list
    state: (nodes, name) => { for (const n of [].concat(nodes)) { const b = basename(n); const f = STATES[name][0]; put("props-" + b, f && f(PROPS[b])); } put("db", STATES[name][1]); },
    acl: (...nodes) => { for (const n of nodes) put("acl-" + basename(n), ""); },
    noAcl: (...nodes) => { for (const n of nodes) put("acl-" + basename(n), null); },
    hasAcl: (n) => existsSync(join(dir, "acl-" + basename(n))),
    failSetfacl: (n, on) => put("setfacl-fails-" + basename(n), on ? "" : null),
    failGetfacl: (on) => put("getfacl-fails", on ? "" : null),
    remove: (name) => rmSync(join(stubs, name)),
  };
  S.getfacl(); S.setfacl();
  exe("udevadm", "printf 'udevadm %s\\n' \"$*\" >> \"" + log + '"\n' +
    'if [ "$1 $2" = "info --export-db" ]; then cat "' + dir + '/db"; exit; fi\n' +
    'if [ "$1" = info ]; then\n  n=${3##*/}\n  if [ "$2" = --query=property ] && [ -e "' + dir + '/props-$n" ]; then cat "' + dir + '/props-$n"; exit; fi\n' +
    '  echo "Unknown device \\"$3\\": No such device" >&2; exit 1\nfi\n' +
    '[ ! -e "' + dir + '/noisy" ] || echo "udevadm says hi"\nexit "${FAKE_UDEVADM_RC-0}"\n');
  S.noisy = () => put("noisy", "");
  S.state(Object.keys(PROPS), GONE);
  return S;
}

const LINK_ON = "disabled", LINK_OFF = "already disabled";
export const aclNote = (n, what) => what === CLEARED ? "acl cleared: " + n
  : what === GRANTED ? "acl kept, another udev rule grants it: " + n : "acl kept, udev reports no CURRENT_TAGS: " + n;

/* The checks for one helper text. h: { me, a, b (two node paths, in the helper's
 * order), S (aclStubs), run(args), install(text) }. Returns [ok, label, extra].
 * only: run just the scenarios with one of these labels (a mutant run). */
export function aclChecks(h, text, only) {
  const { me, a, b, S, run } = h;
  const res = [];
  const sets = (r) => r.log.split("\n").filter((l) => l.startsWith("setfacl")).join("\n");
  const says = (r, base, ...notes) => r.status === 0 && r.stderr === "" && r.stdout === me + ": " + base + (notes.length ? " (" + notes.join("; ") + ")" : "") + "\n";
  // Each scenario starts from: links off, no ACL, no current tag; its body returns one [ok, result] per label.
  const scenario = (labels, body) => {
    if (only && !labels.some((l) => only.includes(l))) return;
    S.failGetfacl(false); S.getfacl();
    for (const n of [a, b]) S.failSetfacl(n, false);
    S.noAcl(a, b); S.state([a, b], GONE);
    run(["disable"]);
    body().forEach(([good, r], i) => res.push([!!good, labels[i], JSON.stringify(r)]));
  };
  const twice = (n, name, what) => {
    run(["enable"]);
    S.state([a, b], name); S.acl(n);
    const r = run(["disable"]);
    const one = says(r, LINK_ON, aclNote(n, what)) && sets(r) === (what === CLEARED ? "setfacl -b -- " + n : "") && S.hasAcl(n) === (what !== CLEARED);
    const q = run(["disable"]);
    return [[one, r], [(what === CLEARED ? says(q, LINK_OFF) : says(q, LINK_OFF, aclNote(n, what))) && sets(q) === "", q]];
  };
  h.install(text);
  for (const n of [a, b]) {
    const short = basename(n);
    for (const [name, [, , what]] of Object.entries(STATES)) {
      scenario([short + ", " + name + ": " + what, short + ", " + name + ": a second disable changes nothing and says so"], () => twice(n, name, what));
    }
    scenario([short + ": an ACL left by an earlier disable is cleared and reported"], () => {
      S.acl(n);
      const r = run(["disable"]);
      return [[says(r, LINK_OFF, aclNote(n, CLEARED)) && !S.hasAcl(n), r]];
    });
  }
  scenario(["getfacl fails: treated as having an ACL"], () => {
    S.failGetfacl(true);
    const r = run(["disable"]);
    return [[says(r, LINK_OFF, aclNote(a, CLEARED), aclNote(b, CLEARED)), r]];
  });
  scenario(["no getfacl: treated as having an ACL"], () => {
    S.acl(a); S.remove("getfacl");
    const r = run(["disable"]);
    return [[says(r, LINK_OFF, aclNote(a, CLEARED), aclNote(b, CLEARED)) && !S.hasAcl(a), r]];
  });
  scenario(["one node kept, the other cleared"], () => {
    run(["enable"]);
    S.state(a, "another rule still tags it uaccess"); S.acl(a, b);
    const r = run(["disable"]);
    return [[says(r, LINK_ON, aclNote(a, GRANTED), aclNote(b, CLEARED)) && S.hasAcl(a) && !S.hasAcl(b), r]];
  });
  scenario(["setfacl fails on the first node: the second is still cleared, exit 4"], () => {
    run(["enable"]); S.acl(a, b); S.failSetfacl(a, true);
    const r = run(["disable"]);
    return [[r.status === 4 && r.stdout === "" && !S.hasAcl(b) &&
      r.stderr === me + ": disabled (" + aclNote(b, CLEARED) + "), but setfacl -b " + a + " failed (the ACL stays until reboot)\n", r]];
  });
  scenario(["setfacl fails on both: exit 4, names both"], () => {
    S.acl(a, b); S.failSetfacl(a, true); S.failSetfacl(b, true);
    const r = run(["disable"]);
    return [[r.status === 4 && r.stderr === me + ": already disabled, but setfacl -b " + a + ", " + b + " failed (the ACL stays until reboot)\n", r]];
  });
  scenario(["no ACL: no note, no setfacl, no question to udev"], () => {
    const r = run(["disable"]);
    return [[says(r, LINK_OFF) && !/setfacl|udevadm info/.test(r.log), r]];
  });
  scenario(["enable: no ACL step"], () => {
    S.acl(a, b);
    const r = run(["enable"]);
    return [[r.status === 0 && !/setfacl|udevadm info/.test(r.log) && S.hasAcl(a), r]];
  });
  for (const n of [a, b]) S.failSetfacl(n, false);
  S.failGetfacl(false); S.getfacl();
  S.noAcl(a, b); S.state([a, b], GONE);
  run(["disable"]);
  return res;
}

// [what, from, to, labels that have to fail]; each `from` occurs once in both helpers.
export const aclMutants = (a, b) => {
  const [x, y] = [basename(a), basename(b)];
  const gone = ", " + GONE + ": " + CLEARED;
  return [
    ["a missing line read as not reported", 'E: CURRENT_TAGS="*) return 1 ;;', 'E: CURRENT_TAGS="*) return 2 ;;', [x + gone, y + gone]],
    ["an old udev read as no tag", "    esac\n    return 2\n}", "    esac\n    return 1\n}", [x + ", an old udev without the property: " + UNSAID]],
    ["uaccess not looked for", "*:uaccess:*) return 0", "*:other:*) return 0", [x + ", another rule still tags it uaccess: " + GRANTED, "one node kept, the other cleared"]],
    ["uaccess looked for as a part of a tag", "*:uaccess:*) return 0", "*uaccess*) return 0", [y + ", a current tag that only contains the word: " + CLEARED]],
    ["an unprocessed device read as no tag", 'USEC_INITIALIZED="*) ;;\n        *) return 2 ;;', 'USEC_INITIALIZED="*) ;;', [x + ", a device udev has not processed: " + UNSAID, x + ", a node udev does not know: " + UNSAID]],
    ["cleared without looking for an ACL", '    has_acl "$1" || return 0\n', "", [x + gone.replace(CLEARED, "a second disable changes nothing and says so"), "no ACL: no note, no setfacl, no question to udev"]],
    ["no getfacl read as no ACL", '[ -n "$GETFACL" ] || return 0', '[ -n "$GETFACL" ] || return 1', ["no getfacl: treated as having an ACL"]],
    ["a failing getfacl read as no ACL", '-- "$1" 2>/dev/null) || return 0', '-- "$1" 2>/dev/null) || return 1', ["getfacl fails: treated as having an ACL"]],
    ["a failed setfacl ends the run", "ACL_FAILED=${ACL_FAILED:+$ACL_FAILED, }$1", 'fail 4 "$MSG, but setfacl -b $1 failed"', ["setfacl fails on the first node: the second is still cleared, exit 4"]],
    ["a failed setfacl not reported", '[ -z "$ACL_FAILED" ] ||', ": ||", ["setfacl fails on both: exit 4, names both"]],
  ];
};

// Runs the checks on the helper's text, then on each mutant.
export function aclSection(h, text, ok, extraMutants = []) {
  const base = aclChecks(h, text);
  for (const [good, label, extra] of base) ok(good, label, extra);
  const labels = new Set(base.map((c) => c[1]));
  for (const [what, from, to, want] of [...aclMutants(h.a, h.b), ...extraMutants]) {
    const n = text.split(from).length - 1;
    if (n !== 1 || want.some((l) => !labels.has(l))) { ok(false, "mutant fits: " + what, n + " " + JSON.stringify(want.filter((l) => !labels.has(l)))); continue; }
    const got = aclChecks(h, text.replace(from, () => to), want).filter((c) => !c[0]).map((c) => c[1]);
    const miss = want.filter((l) => !got.includes(l));
    ok(miss.length === 0, "mutant caught: " + what + " (" + got.length + " checks fail)", JSON.stringify(miss));
  }
  h.install(text);
}
