#!/usr/bin/env node
// Fake `<bridge> quick-write` child (protocol v1) for the Quick write harnesses.
//
// A tiny desktop: three windows, one editor field, one clipboard selection. It
// answers every request of the protocol and reports each one to the harness
// over a unix socket (QW_FAKE_SOCK), where the harness also scripts it:
//   {"set":{...}}   merge into the behaviour below
//   {"clip":items}  another app copied something
//   {"active":id}   another window comes to the front
//   {"emit":obj}    write that object as a line on stdout
//   {"raw":str}     write that text on stdout as it is
//   {"exit":n} / {"signal":name}   die now
// QW_FAKE (JSON) is the initial behaviour of every new child.
import net from "node:net";

const B = {
  hello: { ev: "ready", proto: 1, desktop: "sway", caps: { keys: "modifier", stray: true, swallow: true, clipboard: true, hud: "managed", hudOverFullscreen: false, window: true, field: true, setup: [], notes: [] } },
  delay: {},     // op -> ms before the answer
  gate: [],      // ops whose answer waits for {"release":op}
  clip: [{ mime: "text/plain", text: "before" }], // the clipboard at start
  silent: [],    // ops that are never answered
  dieOn: "",     // op whose arrival ends the process without an answer
  garbageOn: "", // op answered with a cut-off line
  error: {},     // op -> error text
  result: {},    // op -> fixed result
  exitAtOnce: 0, // exit code of a helper that never gets to its first line
  at: null,      // [op, n, "stop"|"exit"]: freeze or end when op arrives the nth time
  badBinds: 0,   // how often set-keys is refused by the desktop, then keys:"none"
  ignoreQuit: false,
  ignoreTerm: false,
  quitMs: 0,     // time the clean shutdown takes
  // GNOME's helper (gnome-portal-bridge, src/quick_write/portal.rs):
  unknown: false, // it cannot say what is on the clipboard: every look fails, none says "empty"
  defer: false,  // a restore (clip-write with `wait`, any clip-clear) is kept for later
  hang: false,   // a restore with `wait` is kept and never answered
  busy: 0,       // ms a restore with `wait` takes; what waits for other programs queues behind it
  recheck: null, // fresh caps for the recheck op; null = those of hello
  activated: null, // caps of the activate answer; null = those of hello
  capsFirst: null, // a caps event before any answer
  capsWith: {},  // op -> caps of an event written together with its answer, right after it
  keys: null,    // its key report; null = the last set-keys answer
  hudFlag: true, // "hud":true in the active event of the HUD
  probe: {},     // merged over the active window's probe
  ...JSON.parse(process.env.QW_FAKE || "{}"),
};
const EDITOR = 4194307, TERMINAL = 5242883, CLAUDE = 8388611, HUD = 9437187;
// Passive until `activate`: these are refused before it (and reported as early).
const ACTIVE_ONLY = /^(set-keys|pause-keys|swallow|swallow-off|paste|focus|clip-.*|hud|setup-run)$/;
const D = { on: false, active: EDITOR, owner: 0, keys: { bound: [], refused: {} }, text: "", clip: B.clip, markers: [] };
const gated = {}, seen = {};
const UNKNOWN = "GNOME does not say what is on the clipboard", LOOK = /^clip-(read|read-text|has)$/;
// One after the other, in the helper's worker; the rest is answered at once.
const WORKER = /^(probe|paste|focus|clip-.*|read-window|trim-selection|last-result)$/;
let worker = Promise.resolve();
const open = new Set(); // clip-* requests without an answer: the app sends one at a time
const noKeys = (caps) => (D.bad ? { ...caps, keys: "none" } : caps);
const own = Number(process.argv[process.argv.indexOf("--own-pid") + 1]);

const sock = net.connect(process.env.QW_FAKE_SOCK);
const tell = (o) => sock.write(JSON.stringify(o) + "\n");
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");
sock.on("error", () => process.exit(9));
sock.on("close", () => process.exit(0)); // the harness is gone
sock.on("connect", () => { tell({ argv: process.argv.slice(2), pid: process.pid, clip: D.clip }); if (B.exitAtOnce) sock.end(() => process.exit(B.exitAtOnce)); if (B.hello) out(B.hello); if (B.hello && B.hello.ev === "ready") { if (B.capsFirst) out({ ev: "caps", caps: B.capsFirst }); out({ ev: "active", hwnd: D.active }); } });
lines(sock, (o) => {
  if (o.set) Object.assign(B, o.set);
  if (o.active !== undefined) activate(o.active);
  if (o.release) { B.gate = B.gate.filter((g) => g !== o.release); (gated[o.release] || []).forEach((f) => f()); }
  if (o.clip) { D.clip = o.clip; D.markers = []; }
  if (o.emit) out(o.emit);
  if (o.raw !== undefined) process.stdout.write(o.raw);
  if (o.exit !== undefined) process.exit(o.exit);
  if (o.signal) process.kill(process.pid, o.signal);
  tell({ ack: o.n }); // the harness waits for it before it goes on
});
function lines(s, fn) {
  let buf = "";
  s.setEncoding("utf8");
  s.on("data", (d) => { buf += d; for (let i; (i = buf.indexOf("\n")) >= 0; buf = buf.slice(i + 1)) fn(JSON.parse(buf.slice(0, i))); });
}
function activate(n) { D.active = n; out({ ev: "active", hwnd: n, ...(n === HUD && B.hudFlag ? { hud: true } : {}) }); }

// With the HUD focused the answer names its owner's window, without a field.
function probe() {
  const onHud = D.active === HUD, front = onHud ? D.owner : D.active;
  const field = { takesText: true, elementId: ":1.50/org/a11y/7", caret: { x: 480 + D.text.length * 9, y: 302, width: 1, height: 20 }, needsLeadingSpace: false };
  const at = {
    [EDITOR]: { verdict: "ready", hwnd: EDITOR, pid: 4242, exe: "mousepad", bundleId: "mousepad:org.xfce.mousepad", appName: "Mousepad", window: { x: 480, y: 272, width: 640, height: 480 }, ...field },
    [TERMINAL]: { verdict: "terminal", hwnd: TERMINAL, pid: 4343, exe: "foot", bundleId: "foot:foot", appName: "foot", elementId: "", takesText: false, window: null },
    [CLAUDE]: { verdict: "own_process", hwnd: CLAUDE, pid: own, exe: "claude", bundleId: "claude:com.anthropic.Claude", appName: "", elementId: "", takesText: false, window: null },
  }[front] || { verdict: "no_window", hwnd: 0, pid: 0, exe: "", bundleId: "", appName: "", elementId: "", takesText: false, window: null };
  if (onHud && front) { delete at.caret; delete at.selection; Object.assign(at, { verdict: "unreadable", elementId: "", takesText: false }); }
  return { ...at, scale: 1.5, ...B.probe };
}
const plain = () => (D.clip.find((i) => i.mime === "text/plain") || { text: "" }).text;
const ops = {
  "set-keys": (r) => {
    const asked = ["talk", "card", "dictate"].filter((k) => r[k] !== "off"), was = !!D.bad;
    D.bad = asked.length > 0 && B.badBinds > 0;
    if (!D.bad) return (D.keys = { bound: asked, refused: {} });
    B.badBinds--; D.keys = { bound: [], refused: Object.fromEntries(asked.map((k) => [k, "The desktop did not take the key."])) };
    if (!was) out({ ev: "caps", caps: noKeys(B.hello.caps) });
    return D.keys;
  },
  "pause-keys": () => ({}), swallow: () => ({}), "swallow-off": () => ({}), hud: (r) => { if (r.action === "show") D.owner = r.owner || 0; return {}; }, probe,
  paste: (r) => { if (r.hwnd !== D.active) return { pasted: false }; if (D.active === EDITOR) D.text += plain(); tell({ field: D.text }); return { pasted: true }; },
  focus: (r) => { activate(r.target === "hud" ? HUD : r.hwnd); return {}; },
  "clip-read": () => ({ items: D.clip }), "clip-read-text": () => ({ text: plain() }), "clip-has": (r) => ({ has: D.markers.includes(r.format) }),
  "clip-write": (r) => { if (B.defer && r.wait) { D.kept = r.items; return { deferred: true }; } D.kept = null; D.clip = r.items; D.markers = r.markers; tell({ clip: D.clip }); return {}; }, "clip-clear": () => { if (B.defer) { D.kept = []; return { deferred: true }; } D.clip = []; D.markers = []; tell({ clip: [] }); return {}; },
  activate: () => { D.on = true; D.keys = { bound: [], refused: {} }; return { caps: B.activated || B.hello.caps, keys: D.keys }; },
  deactivate: () => { D.on = false; return {}; },
  recheck: () => ({ caps: noKeys(B.recheck || B.hello.caps), keys: B.keys || D.keys }),
  "setup-run": () => ({ done: true, message: "Done.", caps: B.recheck || B.hello.caps, keys: B.keys || D.keys }),
  "read-window": () => ({ title: "Notes", text: "window text" }), "trim-selection": () => ({}), "last-result": (r) => ({ match: D.text.endsWith(r.text) }),
};
lines(process.stdin, (r) => {
  tell({ req: r });
  if (r.op === "quit") { bye(); return; }
  if (!D.on && ACTIVE_ONLY.test(r.op)) { tell({ early: r.op }); out({ id: r.id, ok: false, error: "not active" }); return; }
  if (r.op === B.dieOn) process.exit(3);
  seen[r.op] = (seen[r.op] || 0) + 1;
  if (B.at && r.op === B.at[0] && seen[r.op] === B.at[1]) { if (B.at[2] === "exit") process.exit(3); process.kill(process.pid, "SIGSTOP"); }
  if (B.silent.includes(r.op)) return;
  if (r.op === B.garbageOn) { process.stdout.write('{"id":' + r.id + ',"ok":true,"result":{"text":"SECRET\n'); return; }
  if (B.unknown && LOOK.test(r.op)) { out({ id: r.id, ok: false, error: UNKNOWN }); return; }
  if (B.hang && r.wait) { D.kept = r.items || []; return; }
  if (/^clip-/.test(r.op)) { if (open.size) tell({ overlap: r.op }); open.add(r.id); }
  const answer = () => {
    open.delete(r.id);
    const a = B.error[r.op] ? { id: r.id, ok: false, error: B.error[r.op] } : { id: r.id, ok: true, result: B.result[r.op] !== undefined ? B.result[r.op] : ops[r.op](r) };
    if (B.capsWith[r.op]) process.stdout.write(JSON.stringify(a) + "\n" + JSON.stringify({ ev: "caps", caps: B.capsWith[r.op] }) + "\n"); else out(a);
  };
  if (B.busy && WORKER.test(r.op)) worker = worker.then(() => new Promise((go) => setTimeout(go, r.wait ? B.busy : 0))).then(answer);
  else if (B.gate.includes(r.op)) (gated[r.op] ||= []).push(answer);
  else if (B.delay[r.op]) setTimeout(answer, B.delay[r.op]); else answer();
});
process.stdin.on("end", () => { tell({ eof: true }); bye(); });
let leaving = false;
function bye() {
  if (leaving || B.ignoreQuit) return;
  leaving = true;
  setTimeout(() => { if (D.kept) tell({ clip: D.kept, late: true }); sock.write(JSON.stringify({ end: "clean" }) + "\n", () => process.exit(0)); }, B.quitMs);
}
process.on("SIGTERM", () => sock.write(JSON.stringify({ end: "SIGTERM" }) + "\n", () => { if (!B.ignoreTerm) process.exit(0); }));
