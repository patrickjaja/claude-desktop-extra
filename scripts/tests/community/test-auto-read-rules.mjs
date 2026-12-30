#!/usr/bin/env node
/*
 * test-auto-read-rules.mjs - the rules of "Read replies aloud" (issue #351):
 * js/auto_read_aloud_rules.js, a pure state machine that decides WHEN
 * Anthropic's Read aloud button may be pressed. No DOM and no dependencies.
 *
 * It replays observation sequences from fixtures/auto-read/*.jsonl. Their order
 * and timing come from recorders that ran on the live page on 2026-12-29 (Chat in
 * the browser, Code in the 20.3155.2 app); the head of each file names its source
 * and says when a case is DERIVED or NOT measured. Cowork, voice call, dictation
 * and the limit notice were never measured: those cases test the rule only.
 *
 * Then every guard is removed or inverted in a copy of the source, and each such
 * mutant must fail at least one named case.
 *
 * Exit codes: 0 = PASS, other = FAIL.
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..", "..", "..");
const MODULE_PATH = join(ROOT, "js/auto_read_aloud_rules.js");
const FIXTURES = join(HERE, "fixtures", "auto-read");

let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log("  ok   " + n); } else { fail++; console.log("  FAIL " + n); } };

if (!existsSync(MODULE_PATH)) {
  console.log("  FAIL js/auto_read_aloud_rules.js missing");
  process.exit(1);
}
const SOURCE = readFileSync(MODULE_PATH, "utf8");

// Loaded as the page script embeds it: a function declaration inside an IIFE, in a
// context without DOM, timers, console or process.
const load = (source) =>
  vm.runInNewContext("(function(){" + source + "\n;return createAutoReadRules;})()", Object.create(null));

const clone = (v) => JSON.parse(JSON.stringify(v));
const freeze = (v) => { if (v && typeof v === "object") { Object.values(v).forEach(freeze); Object.freeze(v); } return v; };
const files = {};
const text = (name) => files[name] || (files[name] = readFileSync(join(FIXTURES, name + ".jsonl"), "utf8"));
const fixture = (name) => text(name).split("\n")
  .filter((l) => l.trim() && !l.startsWith("//")).map((l) => JSON.parse(l));

const print = (a) => a.type === "pause" ? "pause " + a.why
  : a.type === "log" ? `log ${a.key}: ${a.why}`
    : a.type === "wake" ? `wake ${a.at} ${a.key}`
    : a.type === "speak" ? `speak ${a.key}` + (a.replaces ? ` (replaces ${a.replaces})` : "")
      : `${a.type} ${a.key}`;

const withoutEvents = (obs, now) => {
  const o = clone(obs);
  o.now = now;
  delete o.limitNotice;
  for (const v of Array.isArray(o.views) ? o.views : []) { delete v.stopPressed; delete v.escape; }
  return o;
};

// The fixtures say null for the announcer of an inactive pane, as the recorders saw it. Once there
// is a button to press, the glue asks the component behind it instead: { false, false } at a
// normal end, { false, true } after a stop (measured in the desktop
// app 20.3155.2 on 2026-12-30). raw: true leaves the null.
const asGlue = (seq) => seq.map((o) => o && Array.isArray(o.views) ? { ...o, views: o.views.map((v) =>
  v && v.kind === "code" && v.announcer === null && v.button && v.row && v.row.streaming !== "true" && v.row.busy !== true
    ? { ...v, announcer: { isStreaming: false, userStopped: false } } : v) } : o);

// Stands in for the glue: feeds each observation to every document, answers a claim 5 ms
// later by observing the same picture again (first come first served) and observes again when
// a "wake" is due and nothing else happened by then.
function replay(create, seq, { documents = 1, answer = (mine) => mine, wake = true, wakes = false } = {}) {
  const owner = {}, out = [];
  const docs = Array.from({ length: documents }, () => ({ rules: create(), claims: {}, due: [], last: null }));
  docs.forEach((doc, i) => {
    doc.feed = (o) => {
      doc.last = o;
      const actions = clone(doc.rules.observe(freeze(o && typeof o === "object" ? { ...clone(o), claims: { ...doc.claims } } : o)));
      const asked = [];
      for (const a of actions) {
        if (a.type === "wake") { doc.due.push(a.at); if (!wakes) continue; }
        if (a.type === "claim") asked.push(a.key);
        out.push(`${o && o.now} ${documents > 1 ? "doc" + (i + 1) + " " : ""}${print(a)}`);
      }
      if (!asked.length || !answer) return;
      for (const key of asked) {
        if (!(key in owner)) owner[key] = i;
        doc.claims[key] = answer(owner[key] === i);
      }
      doc.feed(withoutEvents(o, o.now + 5));
    };
    doc.until = (now) => {
      for (let at; wake && (at = doc.due.sort((a, b) => a - b)[0]) < now;) {
        doc.due.shift();
        if (at > doc.last.now) doc.feed(withoutEvents(doc.last, at));
      }
    };
  });
  for (const obs of seq) for (const doc of docs) { doc.until(obs && obs.now); doc.feed(obs); }
  // Bounded, since a mutant can go on asking for a wake for ever.
  for (const doc of docs) if (doc.last && Number.isFinite(doc.last.now)) doc.until(doc.last.now + 20000);
  return out;
}

// ---- cases -----------------------------------------------------------------
const as = (seq, from, to) => JSON.parse(JSON.stringify(seq).replaceAll(from, to));
const read = (t, key, replaces) => [`${t} claim ${key}`, `${t + 5} speak ${key}` + (replaces ? ` (replaces ${replaces})` : "")];
const no = (t, key, why) => [`${t} log ${key}: ${why}`];
const A = "chat-1 turn-A", B = "chat-1 turn-B", C1 = "code-1 turn-B", C2 = "code-1 turn-C";

// Two panes side by side: every observation shows the latest picture of both.
function sideBySide(left, right) {
  let l = left[0].views, r = right[0].views;
  return [...left.map((o) => ["l", o]), ...right.map((o) => ["r", o])].sort((a, b) => a[1].now - b[1].now)
    .map(([side, o]) => { if (side === "l") l = o.views; else r = o.views; return { ...o, views: [...l, ...r] }; });
}

// Short hands for constructed sequences (never measured as a whole).
const btn = (k, o = {}) => ({ turnKey: k, state: "idle", disabled: false, visible: true, ...o });
const T = (k, o = {}) => ({ turnKey: k, streaming: "true", busy: true, status: "streaming", stopReason: null, end: null, ...o });
const F = (k, o = {}) => ({ turnKey: k, streaming: "false", busy: false, status: "complete", stopReason: null, end: null, ...o });
const FC = (k, o = {}) => F(k, { stopReason: "end_turn", ...o });
const view = (kind, id, row, button = null, o = {}) => ({ kind, id, row, button, announcer: null, composerBusy: null, ...o });
const at = (now, views, o = {}) => ({ now, enabled: true, voiceCall: false, dictation: false, views, ...o });
const chat = (now, row, button, o, id = "c") => at(now, [view("chat", id, row, button, o)]);
const code = (now, row, button, composerBusy, streaming, o = {}) => at(now, [view("code", "c", row, button, {
  composerBusy, announcer: streaming === "none" ? null : { isStreaming: streaming, userStopped: false }, ...o
})]);
// ends: [time, button, voiceCall] from the end of the turn on; a call is unknown before.
const firstTurn = (...ends) => [
  { ...code(0, null, null, false, false), voiceCall: null }, { ...code(100, null, null, true, true), voiceCall: null },
  { ...code(400, T("B"), null, true, true), voiceCall: null },
  ...ends.map(([t, button, voiceCall]) => ({ ...code(t, F("B"), button, false, false), voiceCall }))];
const rename = (seq, ids) => seq.map((o, i) => ({ ...o, views: o.views.map((v) => ({ ...v, id: ids[i] })) }));
const announce = (seq, f) => seq.map((o) => ({ ...o, views: o.views.map((v) => ({ ...v, announcer: f(v.announcer) })) }));
const unknownAnnouncer = () => ({ isStreaming: null, userStopped: null });

// [fixture or null, exact actions with their time (without "wake"), { name, seq, documents, answer, wake, wakes }]
const CASES = [
  // Chat, measured
  ["chat-normal-end", read(23101, A)],
  ["chat-stop-button", no(29631, A, "stop-pressed")],
  ["chat-escape", read(28610, A)],
  ["chat-reload-mid-reply", read(4710, A)],
  ["chat-new-and-back", []],
  ["chat-history-switches", []],
  ["chat-return-while-playing", []],
  ["chat-short-reply", read(2870, A)],
  ["chat-edit", read(20488, A)],
  ["chat-retry", read(14070, B)],
  // Chat, derived
  ["chat-stopped-elsewhere", no(30256, A, "end:interrupted")],
  ["chat-stopped-elsewhere", no(34631, A, "timeout:no-stop-reason"), { name: "chat-stop-mark-never-comes", seq: (s) => s.slice(0, 2) }],
  ["chat-stopped-elsewhere", no(30256, A, "end:interrupted"), {
    name: "chat-stopped-with-button-at-once", // the classic shape: nothing but the missing reason holds it back
    seq: (s) => s.map((o, i) => i === 1 ? { ...o, views: [{ ...o.views[0], button: s[2].views[0].button }] } : o)
  }],
  ["chat-normal-end", read(23101, A), { name: "chat-id-arrives-with-the-end", seq: (s) => [s[0], s[1], s[4]] }],
  ["chat-short-reply", read(2870, A), {
    name: "chat-attribute-absent-again",
    seq: (s) => s.map((o, i) => i === 1 ? { ...o, views: [{ ...s[2].views[0], row: { ...s[2].views[0].row, streaming: null } }] } : o)
  }],
  ["chat-leave-and-return", no(21248, A, "left-view")],
  ["chat-classic-shape", read(6060, A)],
  ["chat-length-limit", no(2870, A, "stop-reason:max_tokens")],
  ["chat-refusal", no(2870, A, "end:refusal")],
  ["chat-end-mark-beats-reason", no(2870, A, "end:error")],
  ["chat-button-late", read(3670, A)],
  ["chat-button-much-too-late", no(7870, A, "timeout:button-not-idle")],
  ["chat-user-was-faster", no(3270, A, "already-playing")],
  ["chat-voice-call", no(2870, A, "voice-call")],
  ["chat-dictation", no(2870, A, "dictation")],
  ["chat-switch-off", no(2870, A, "switch-off")],
  ["chat-button-disabled", no(2870, A, "button-unavailable")],
  ["chat-scrolled-away", no(7828, A, "out-of-sight")],
  ["chat-two-replies", [...read(2870, A), ...read(27358, B, A)]],
  ["chat-rate-limit", [...read(2870, A), "3470 pause limit", ...no(27358, B, "paused"), ...read(45428, "chat-1 turn-D", A)]],
  ["chat-two-documents", [`2870 doc1 claim ${A}`, `2875 doc1 speak ${A}`, `2870 doc2 claim ${A}`, `2875 doc2 log ${A}: claimed-elsewhere`], { documents: 2 }],
  ["chat-short-reply", [`2870 claim ${A}`, ...no(7870, A, "timeout:claim")], { name: "chat-claim-never-answered", answer: null }],
  ["chat-normal-end", read(23101, A), { name: "cowork-normal-end (NOT measured)", seq: (s) => as(s, '"kind":"chat"', '"kind":"cowork"') }],
  ["chat-short-reply", no(2870, A, "status:incomplete"), { name: "chat-incomplete-without-mark", seq: (s) => as(s, '"status":"complete"', '"status":"incomplete"') }],
  ["chat-short-reply", no(7870, A, "timeout:turn-not-complete"), { name: "chat-stale-turn-copy", seq: (s) => as(s, '"status":"complete"', '"status":"streaming"') }],
  // Code, measured
  ["code-tool-run", read(12772, C1)],
  ["code-stop-button", no(26496, C1, "stop-pressed")],
  ["code-escape", no(17834, C1, "escape-pressed")],
  ["code-stale-user-stopped", read(78728, C1)],
  ["code-permission-prompt", read(95787, C1)],
  ["code-merged-second-message", [...no(25458, C1, "superseded"), ...read(26982, C2)]],
  ["code-inactive-pane", read(10580, C1)],
  // What the page script told the rules in the desktop app 20.3155.2, 2026-12-30.
  ["chat-first-reply-app", read(5154, A)],
  ["chat-stop-button-app", no(4588, A, "stop-pressed")],
  ["code-first-turn-app", read(4575, "code-1 turn-A")],
  ["code-stop-in-tool-app", no(4083, C1, "stop-pressed")],
  // The 477 ms in which a stopped reply looks complete, stretched as on a very slow machine and
  // without the press being seen: it has no stop reason, so it is never read.
  ["chat-stop-button-app", no(9488, A, "end:interrupted"), { name: "chat-stop-marks-4.9-s-late", seq: (s) => s.map((o, i) => { const c = clone(o); delete c.views[0].stopPressed; return i === 4 ? { ...c, now: 9488 } : c; }) }],
  ["chat-stop-button-app", no(9588, A, "timeout:no-stop-reason"), { name: "chat-stop-marks-60-s-late", seq: (s) => s.map((o, i) => { const c = clone(o); delete c.views[0].stopPressed; return i === 4 ? { ...c, now: 64588 } : c; }) }],
  // A stopped turn is a normal end in all but its status: without one that was read, no Code turn is
  // read. Nobody pressed anything here; the end is the one measured in the desktop app on 2026-12-30.
  ["code-tool-run", no(17772, C1, "timeout:announcer-unknown"), { name: "code: this pane has no status at the end", raw: true, seq: (s) => s.map((o, i) => i < s.length - 1 ? o : announce([o], () => null)[0]) }],
  ["code-inactive-pane", no(15580, C1, "timeout:announcer-unknown"), { name: "code: inactive pane, no status at the end", raw: true }],
  // An inactive pane while a permission card stands in place of the composer for 18 s: the turn is
  // not over, and nothing is given up. It ends normally and is read; a stop there is not.
  ...[[false, read(21000, "c B")], [true, no(21000, "c B", "user-stopped")]].map(([userStopped, want]) => [null, want, { name: "code: inactive pane, a card for 18 s, then " + (userStopped ? "stopped" : "a normal end"), raw: true, seq: () => [
    code(0, T("B"), null, true, "none"), code(1000, F("B"), null, null, "none"), code(6100, F("B"), null, null, "none"), code(19000, T("B"), null, true, "none"),
    code(21000, F("B"), btn("B"), false, false, { announcer: { isStreaming: false, userStopped } })] }]),
  [null, no(1000, "c B", "stop-pressed"), { name: "code: stopped while a card is up", raw: true, seq: () => [
    code(0, T("B"), null, true, "none"), code(900, T("B"), null, null, "none", { stopPressed: true }), code(1000, F("B"), null, null, "none")] }],
  [null, no(6000, "c B", "timeout:composer-unknown"), { name: "code: a card, and the status says that the turn is over", raw: true, seq: () => [
    code(0, T("B"), null, true, true), code(1000, F("B"), null, null, false)] }],
  [null, no(6000, "c B", "timeout:announcer-unknown"), { name: "code: a card, a button and no status", raw: true, seq: () => [
    code(0, T("B"), null, true, "none"), code(1000, F("B"), btn("B"), null, "none")] }],
  // A view whose id changes its form: the turn key stays.
  [null, [...read(100, "local_1 A"), ...no(200, "session_1 A", "already-spoken")], { name: "a reply is read once, also when its session is named in another form", seq: () => [
    chat(0, T("A"), null, {}, "local_1"), chat(100, FC("A"), btn("A"), {}, "local_1"), chat(200, T("A"), null, {}, "session_1"), chat(300, FC("A"), btn("A"), {}, "session_1")] }],
  [null, [...no(200, "local_1 A", "left-view"), ...no(300, "session_1 A", "stop-pressed")], { name: "a stop is remembered, also when its session is named in another form", seq: () => [
    chat(0, T("A"), null, {}, "local_1"), chat(100, T("A"), null, { stopPressed: true }, "local_1"), chat(200, T("A"), null, {}, "session_1"), chat(300, FC("A"), btn("A"), {}, "session_1")] }],
  // The status of an inactive pane, known at the end only: normal, and stopped on another device.
  ["code-inactive-pane", read(10580, C1), { name: "code-inactive-pane, status at the end", seq: (s) => s.map((o, i) => i < s.length - 1 ? o : announce([o], () => ({ isStreaming: false, userStopped: false }))[0]) }],
  ["code-inactive-pane", no(10580, C1, "user-stopped"), { name: "code-inactive-pane, stopped elsewhere", seq: (s) => s.map((o, i) => i < s.length - 1 ? o : announce([o], () => ({ isStreaming: false, userStopped: true }))[0]) }],
  // Code, derived
  ["code-stopped-elsewhere", no(17834, C1, "user-stopped")],
  ["code-stop-press-only", no(26496, C1, "stop-pressed")],
  ["code-inactive-pane-stopped", no(10580, C1, "stop-pressed")],
  ["code-stop-before-row", no(26496, C1, "stop-pressed")],
  ["code-stop-leave-return", [...no(24915, C1, "left-view"), ...no(26496, C1, "stop-pressed")]],
  ["code-stopped-without-text", [...no(26496, C1, "stop-pressed"), ...read(42570, C2)]],
  ["code-stopped-without-text-quick", [...no(26496, C1, "stop-pressed"), ...read(37070, C2)]],
  ["code-stopped-without-text-inactive", [...no(26496, C1, "stop-pressed"), ...read(42570, C2)]],
  ["code-next-after-stop-inactive", [...no(26496, C1, "stop-pressed"), ...read(37870, C2)]],
  ["code-idle-escape", read(12772, C1)],
  ["code-tool-run", read(12772, C1), { name: "code-first-row-scrolled-out", seq: (s) => as(s, '"streaming":"true"', '"streaming":null') }],
  ["code-error", no(10214, C1, "end:error")],
  ["code-button-after-first-part", [...no(25458, C1, "superseded"), ...read(26982, C2)]],
  ["code-button-after-first-part-inactive", [...no(25458, C1, "superseded"), ...read(26982, C2)]],
  ["code-continued-turn", [...read(10214, C1), ...no(10714, C1, "already-spoken")]],
  ["code-old-button-stays", no(12125, C1, "timeout:composer-unknown")],
  ["code-tool-run", [...read(10580, C1), ...read(12772, "code-2 turn-Q", C1)], {
    name: "code-two-panes", seq: (s) => sideBySide(fixture("code-inactive-pane"), as(as(s, "code-1", "code-2"), "turn-B", "turn-Q"))
  }],
  // Unknown announcer: silence with a name, never a stopped turn read
  ["code-stopped-elsewhere", no(22834, C1, "timeout:announcer-unknown"), { name: "code-stopped-elsewhere, copy unknown", seq: (s) => announce(s, unknownAnnouncer) }],
  ["code-tool-run", no(17772, C1, "timeout:announcer-unknown"), { name: "code-tool-run, copy unknown", seq: (s) => announce(s, unknownAnnouncer) }],
  ["code-stop-before-row", no(26496, C1, "stop-pressed"), { name: "code-stop-before-row, copy unknown", seq: (s) => announce(s, unknownAnnouncer) }],
  ["code-stop-before-row", no(26496, C1, "stop-pressed"), { name: "code-stop-before-row, stale copy", seq: (s) => announce(s, () => ({ isStreaming: false, userStopped: false })) }],
  ["code-stop-before-row", no(26496, C1, "stop-pressed"), { name: "code-stop-before-row, no announcer", seq: (s) => announce(s, () => null) }],
  [null, no(2150, "c B", "stop-pressed"), { name: "code: press before the composer is busy", seq: () => [
    code(0, F("A"), btn("A"), false, "none"), code(100, F("A"), null, false, "none", { stopPressed: true }), code(200, F("A"), null, false, "none"), code(300, F("A"), null, true, "none"),
    code(1000, T("B"), null, true, "none"), code(2150, F("B"), btn("B"), false, "none")] }],
  [null, read(10000, "c B"), { name: "code: a press without a turn is forgotten", seq: () => [
    code(0, F("A"), null, false, "none", { stopPressed: true }), code(6000, F("A"), btn("A"), false, "none"),
    code(9000, T("B"), null, true, "none"), code(10000, F("B"), btn("B"), false, "none")] }],
  [null, no(2150, "c B", "stop-pressed"), { name: "code: press in the observation that shows the row", seq: () => [
    code(0, F("A"), null, true, "none"), code(1000, T("B"), null, true, "none", { stopPressed: true }), code(2150, F("B"), btn("B"), false, "none")] }],
  [null, no(2150, "c B", "stop-pressed"), { name: "code: press, pane leaves and returns before the row", seq: () => [
    code(0, F("A"), null, true, true), code(400, F("A"), null, true, true, { stopPressed: true }), at(500, []),
    code(1000, T("B"), null, true, "none"), code(2150, F("B"), btn("B"), false, "none")] }],
  [null, [...no(1000, "c A", "stop-pressed"), ...no(3000, "c B", "stop-pressed")], { name: "code: press during the first part of a merged run", seq: () => [
    code(0, T("A"), null, true, "none"), code(100, T("A"), null, true, "none", { stopPressed: true }), code(1000, F("A"), btn("A"), true, "none"),
    code(2000, T("B"), null, true, "none"), code(3000, F("B"), btn("B"), false, "none")] }],
  [null, no(5900, "c B", "timeout:still-responding"), { name: "code: only the announcer says it still works", seq: () => [
    code(0, T("B"), null, true, true), code(900, F("B"), btn("B"), false, true)] }],
  [null, no(5900, "c B", "timeout:composer-busy"), { name: "code: only the composer says it still works", seq: () => [
    code(0, T("B"), null, true, true), code(900, F("B"), btn("B"), true, false)] }],
  [null, no(5900, "c B", "timeout:button-missing"), { name: "code: the button never comes", seq: () => [
    code(0, T("B"), null, true, true), code(900, F("B"), null, false, false)] }],
  [null, no(5900, "c B", "timeout:button-not-new"), { name: "code: the button was there all the time", seq: () => [
    code(0, T("B"), btn("B"), true, true), code(900, F("B"), btn("B"), false, false)] }],
  [null, no(900, "c B", "status:incomplete"), { name: "code: incomplete", seq: () => [code(0, T("B"), null, true, true), code(900, F("B", { status: "incomplete" }), btn("B"), false, false)] }],
  [null, no(900, "c B", "stop-reason:max_tokens"), { name: "code: length limit", seq: () => [code(0, T("B"), null, true, true), code(900, F("B", { stopReason: "max_tokens" }), btn("B"), false, false)] }],
  // Code: the first reply of a session. No older reply is drawn, so only its own idle button can
  // rule out a voice call (null until then).
  ...[
    ["in the same commit", [], 1000], ["10 ms later", [[1000, null]], 1010], ["150 ms later", [[1000, null]], 1150],
    ["as a placeholder, idle 300 ms later", [[1000, btn("B", { state: null })]], 1300]
  ].map(([name, before, ready]) => [null, read(ready, "c B"), { name: "code: first reply, button " + name, seq: () =>
    firstTurn(...before.map(([t, b]) => [t, b, null]), [ready, btn("B"), false]) }]),
  [null, no(1010, "c B", "voice-call"), { name: "code: first reply, a call is on", seq: () =>
    firstTurn([1000, null, null], [1010, btn("B", { disabled: true }), true], [2000, btn("B"), false]) }],
  [null, no(1000, "c B", "voice-call"), { name: "code: first reply, a call is on and known before the button", seq: () =>
    firstTurn([1000, null, true], [2000, btn("B"), false]) }],
  [null, no(6000, "c B", "timeout:voice-call-unknown"), { name: "code: first reply, a call can never be ruled out", seq: () =>
    firstTurn([1000, null, null], [1010, btn("B"), null], [7000, btn("B"), false]) }],
  [null, no(6000, "c B", "timeout:button-missing"), { name: "code: first reply, the button never comes", seq: () => firstTurn([1000, null, null]) }],
  // Chat: facts that are unknown for a moment
  ...[["dictation", { dictation: null }], ["voice call", { voiceCall: null }], ["switch", { enabled: null }]].map(([name, facts]) =>
    [null, read(400, "c A"), { name: `chat: ${name} unknown for 300 ms at the end`, seq: () => [
      chat(0, T("A")), { ...chat(100, FC("A"), btn("A")), ...facts }, chat(400, FC("A"), btn("A"))] }]),
  [null, read(400, "c A"), { name: "chat: button state readable 300 ms before its disabled mark", seq: () => [
    chat(0, T("A")), chat(100, FC("A"), btn("A", { disabled: null })), chat(400, FC("A"), btn("A"))] }],
  [null, no(5100, "c A", "timeout:dictation-unknown"), { name: "chat: dictation can never be ruled out", seq: () => [
    chat(0, T("A")), { ...chat(100, FC("A"), btn("A")), dictation: null }, chat(6000, FC("A"), btn("A"))] }],
  ...[["dictation", { dictation: true }, "dictation"], ["voice call", { voiceCall: true }, "voice-call"], ["switch off", { enabled: false }, "switch-off"]].map(([name, facts, why]) =>
    [null, no(100, "c A", why), { name: `chat: ${name} at the end, over 300 ms later: stays silent`, seq: () => [
      chat(0, T("A")), { ...chat(100, FC("A"), btn("A")), ...facts }, chat(400, FC("A"), btn("A"))] }]),
  [null, no(100, "c A", "button-unavailable"), { name: "chat: disabled at the end, not 300 ms later: stays silent", seq: () => [
    chat(0, T("A")), chat(100, FC("A"), btn("A", { disabled: true })), chat(400, FC("A"), btn("A"))] }],
  // Code: a press that waits for its row
  [null, no(1900, "n1 B", "stop-pressed"), { name: "code: press in \"new\", the id arrives before the row", seq: () => rename([
    code(0, null, null, true, true), code(100, null, null, true, true, { stopPressed: true }), code(300, null, null, true, true),
    code(800, T("B"), null, true, "none"), code(1900, F("B"), btn("B"), false, "none")], ["new", "new", "n1", "n1", "n1"]) }],
  [null, read(60900, "new Z"), { name: "code: an old press in \"new\" does not reach the next new session", seq: () => rename([
    code(0, null, null, true, true), code(100, null, null, true, true, { stopPressed: true }), code(300, null, null, true, true),
    code(60000, T("Z"), null, true, true), code(60900, F("Z"), btn("Z"), false, false)], ["new", "new", "n1", "new", "new"]) }],
  [null, read(900, "c B"), { name: "a press in a new Code session does not reach a chat", seq: () => [
    ...rename([code(0, null, null, true, true, { stopPressed: true })], ["new"]), chat(300, T("B")), chat(900, FC("B"), btn("B"))] }],
  [null, read(3000, "c B"), { name: "a press in \"new\" does not reach an idle session", seq: () => [
    ...rename([code(0, null, null, null, "none", { stopPressed: true })], ["new"]), code(300, F("A"), btn("A"), false, "none"),
    code(1000, F("A"), null, true, "none"), code(2000, T("B"), null, true, "none"), code(3000, F("B"), btn("B"), false, "none")] }],
  [null, [...no(200, "c B", "left-view"), ...read(3601000, "c C")], { name: "code: pressed, left, back an hour later in a new turn", seq: () => [
    code(0, T("B"), null, true, true), code(100, T("B"), null, true, true, { stopPressed: true }), at(200, []),
    code(3600000, T("C"), null, true, true), code(3601000, F("C"), btn("C"), false, false)] }],
  [null, no(8000, "c B", "stop-pressed"), { name: "code: press, left twice for a short time", seq: () => [
    code(0, F("A"), null, true, true, { stopPressed: true }), at(100, []), code(3000, F("A"), null, true, "none"), at(3100, []),
    code(7000, T("B"), null, true, "none"), code(8000, F("B"), btn("B"), false, "none")] }],
  ...[
    ["the announcer turns unknown", F("A"), null, true, true, [100, F("A"), null, false, null]],
    ["the composer turns unknown", F("A"), null, true, true, [100, F("A"), null, null, "none"]],
    ["at an unknown composer", F("A"), btn("A"), null, "none"],
    ["at an unknown announcer", F("A"), btn("A"), false, null],
    ["without a row and an announcer", null, null, false, "none"]
  ].map(([name, row, button, composer, streaming, next]) => [null, no(1500, "c B", "stop-pressed"), { name: "code: press, " + name, seq: () => [
    code(0, row, button, composer, streaming, { stopPressed: true }), ...(next ? [code(...next)] : []),
    code(500, T("B"), null, true, "none"), code(1500, F("B"), btn("B"), false, "none")] }]),
  [null, no(7000, "c B", "stop-pressed"), { name: "code: press, the row comes 6 s later", seq: () => [
    code(0, F("A"), null, false, "none", { stopPressed: true }), code(200, F("A"), null, true, "none"),
    code(6000, T("B"), null, true, "none"), code(7000, F("B"), btn("B"), false, "none")] }],
  // Chat: a press is remembered, ids, repeats
  [null, [...no(200, "new A", "stop-pressed"), ...no(400, "c A", "stop-pressed")], { name: "chat: stopped as \"new\", written again under its id", seq: () => [
    chat(0, T("A"), null, {}, "new"), chat(100, T("A"), null, { stopPressed: true }, "new"), chat(200, FC("A"), btn("A"), {}, "new"),
    chat(300, T("A")), chat(400, FC("A"), btn("A"))] }],
  [null, no(100, "new A", "left-view"), { name: "chat: \"new\" is left for a chat with another reply", seq: () => [
    chat(0, T("A"), null, {}, "new"), chat(100, FC("B"), btn("B"))] }],
  [null, [...no(100, "c A", "superseded"), ...no(200, "c B", "stop-pressed")], { name: "chat: press in the picture where the next reply runs", seq: () => [
    chat(0, T("A")), chat(100, T("B"), null, { stopPressed: true }), chat(200, FC("B"), btn("B"))] }],
  [null, [...no(200, "c A", "stop-pressed"), ...no(400, "c A", "stop-pressed")], { name: "chat: pressed in the last 0.3 s, then written again", seq: () => [
    chat(0, T("A")), chat(100, T("A", { stopReason: "end_turn" }), null, { stopPressed: true }), chat(200, FC("A"), btn("A")), chat(300, T("A")), chat(400, FC("A"), btn("A"))] }],
  [null, [...no(120, "c A", "left-view"), ...no(300, "c A", "stop-pressed")], { name: "chat: pressed, left, back", seq: () => [
    chat(0, T("A")), chat(100, T("A"), null, { stopPressed: true }), at(120, []), chat(180, T("A")), chat(300, FC("A"), btn("A"))] }],
  [null, no(200, "c A", "stop-pressed"), { name: "chat: press in the observation that shows the row", seq: () => [
    chat(0, T("A"), null, { stopPressed: true }), chat(200, FC("A"), btn("A"))] }],
  [null, [...no(200, "c A", "stop-pressed"), ...read(900, "c B")], { name: "chat: a press does not reach the next reply", seq: () => [
    chat(0, T("A")), chat(100, T("A"), null, { stopPressed: true }), chat(200, FC("A"), btn("A")), chat(500, T("B")), chat(900, FC("B"), btn("B"))] }],
  [null, [...no(1000, "chat-1 A", "left-view"), ...no(4000, "chat-2 A", "left-view")], { name: "chat: the address runs ahead of the rows", seq: () => [
    chat(0, T("A"), null, {}, "chat-1"), chat(1000, T("A"), null, {}, "chat-2"), chat(1330, FC("Z"), btn("Z"), {}, "chat-2"),
    chat(4000, FC("A"), btn("A", { state: null }), {}, "chat-1"), chat(4400, FC("A"), btn("A"), {}, "chat-1")] }],
  [null, no(1000, "c1 A", "left-view"), { name: "an id change counts from \"new\" only", seq: () => [chat(0, T("A"), null, {}, "c1"), chat(1000, FC("A"), btn("A"), {}, "c2")] }],
  [null, no(1000, "new A", "left-view"), { name: "an id change keeps the kind", seq: () => [chat(0, T("A"), null, {}, "new"), at(1000, [view("cowork", "c", FC("A"), btn("A"))])] }],
  [null, no(4000, "new A", "left-view"), { name: "chat: left for an empty new chat", seq: () => [chat(0, T("A"), null, {}, "new"), chat(1000, null, null, {}, "new"), chat(4000, FC("A"), btn("A"), {}, "c")] }],
  [null, ["100 claim new A", "103 claim c A", ...no(5100, "c A", "timeout:claim")], { name: "chat: the id arrives while the claim is open", answer: null, seq: () => [
    chat(0, T("A"), null, {}, "new"), chat(100, FC("A"), btn("A"), {}, "new"), chat(103, FC("A"), btn("A"), {}, "c")] }],
  [null, [...read(100, "new A"), ...no(200, "c A", "already-spoken")], { name: "chat: read as \"new\", written again under its id", seq: () => [
    chat(0, T("A"), null, {}, "new"), chat(100, FC("A"), btn("A"), {}, "new"), chat(200, T("A")), chat(300, FC("A"), btn("A"))] }],
  [null, [...no(100, "c A", "already-playing"), ...no(200, "c A", "already-spoken")], { name: "chat: started by the user, then written again", seq: () => [
    chat(0, T("A")), chat(100, FC("A"), btn("A", { state: "playing" })), chat(200, T("A")), chat(300, FC("A"), btn("A"))] }],
  [null, read(9000, "c A"), { name: "chat: a short false end does not start the clock for good", wake: false, seq: () => [
    chat(0, T("A")), chat(100, F("A")), chat(1000, T("A")), chat(9000, FC("A"), btn("A"))] }],
  [null, read(9000, "c A"), { name: "chat: a short time out of sight is forgiven", seq: () => [
    chat(0, T("A")), chat(100, FC("OLD"), btn("OLD")), chat(3000, T("A")), chat(9000, FC("A"), btn("A"))] }],
  [null, no(6000, "c A", "timeout:no-stop-reason"), { name: "chat: a glue that ignores wake", wake: false, seq: () => [chat(0, T("A")), chat(100, F("A"), btn("A")), chat(6000, FC("A"), btn("A"))] }],
  [null, ["100 wake 5100 c A", ...no(5100, "c A", "timeout:no-stop-reason")], { name: "one wake per pending decision", wakes: true, seq: () => [
    chat(0, T("A")), chat(100, F("A")), chat(200, F("A"), btn("A")), chat(300, F("A"), btn("A", { state: null }))] }],
  [null, no(9000, "c A", "out-of-sight"), { name: "chat: finished out of sight, wake ignored", wake: false, seq: () => [
    chat(0, T("A")), chat(100, FC("OLD"), btn("OLD")), chat(9000, FC("A"), btn("A"))] }],
  [null, [...no(200, "c A", "stop-pressed"), ...read(900, "c B")], { name: "chat: an early press is used up by its reply", seq: () => [
    chat(0, T("A"), null, { stopPressed: true }), chat(200, FC("A"), btn("A")), chat(500, T("B")), chat(900, FC("B"), btn("B"))] }],
  // The switch and the limit
  [null, ["1 pause limit", ...no(20, "c A", "paused")], { name: "an unknown switch does not end the pause", seq: () => [
    chat(0, T("A")), { ...chat(1, T("A")), limitNotice: true }, { ...chat(10, T("A")), enabled: null }, chat(20, FC("A"), btn("A"))] }],
  [null, read(20, "c A"), { name: "no pause notice while the switch is off", seq: () => [
    { ...chat(0, T("A")), enabled: false, limitNotice: true }, chat(20, FC("A"), btn("A"))] }],
  // Broken pictures
  [null, [...no(50, "c A", "bad-time")], { name: "time runs backwards", seq: () => [chat(100, T("A")), chat(50, FC("A"), btn("A")), chat(60, FC("A"), btn("A"))] }],
  [null, [...no(150, "c A", "bad-observation"), ...no(300, "c A", "bad-observation")], { name: "an unreadable picture may have held a stop press", seq: () => [
    chat(100, T("A")), { now: 150, views: {} }, chat(200, T("A")), chat(300, FC("A"), btn("A"))] }]
];

function runCase(create, [file, want, extra = {}]) {
  const drawn = extra.seq ? extra.seq(file && fixture(file)) : fixture(file), seq = extra.raw ? drawn : asGlue(drawn);
  let got;
  try { got = replay(create, seq, extra); } catch (e) { got = ["threw " + e.message]; }
  return { name: extra.name || file, want, got, good: JSON.stringify(got) === JSON.stringify(want) };
}

console.log("[1] replay of the traces");
const create = load(SOURCE);
const sound = []; // a case that fails on the real rules proves nothing about a mutant
for (const c of CASES) {
  const r = runCase(create, c);
  if (r.good) sound.push(c);
  ok(r.good, `${r.name} -> ${r.want.join(" | ") || "nothing"}`);
  if (!r.good) console.log("       got: " + (r.got.join(" | ") || "nothing"));
}

console.log("[2] files and purity");
{
  const used = new Set(CASES.map((c) => c[0]));
  const onDisk = readdirSync(FIXTURES).map((f) => f.replace(/\.jsonl$/, ""));
  const unused = onDisk.filter((f) => !used.has(f));
  ok(!unused.length, "every fixture is replayed" + (unused.length ? ", unused: " + unused : ""));
  ok(onDisk.every((f) => /^\/\/ (Measured 2026-12-(?:29|30), source |DERIVED, not measured|NOT measured live)/.test(text(f))), "every fixture names its source and says whether it was measured");
  ok(onDisk.every((f) => !/[0-9a-f]{8}-[0-9a-f]{4}|local_|\u2026/.test(text(f))), "no account ids in the fixtures");
  const code = SOURCE.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  ok(!/\b(document|window|globalThis|setTimeout|setInterval|requestAnimationFrame|performance|Date|console)\b/.test(code), "no DOM, globals, timers or clock in the rules");
}

// ---- every fact, unknown or of a wrong type, at the end of a reply that is read otherwise
const ODD = [undefined, null, "", "x", "true", "false", 0, 1, true, false, {}];
const put = (o, path, value) => {
  const parts = path.split("."), key = parts.pop();
  let at = path.includes(".") || ["row", "button", "announcer", "composerBusy", "stopPressed", "escape", "id", "kind"].includes(key) ? o.views[0] : o;
  for (const p of parts) at = at[p];
  if (value === undefined) delete at[key]; else at[key] = value;
};
// path, values that are fine there, what the log says (R = a function of the value)
const COMMON = [
  ["now", [0, 1], () => "bad-time"],
  ["enabled", [true], (v) => v === false ? "switch-off" : "timeout:switch-unknown"],
  ["voiceCall", [false], (v) => v === true ? "voice-call" : "timeout:voice-call-unknown"],
  ["dictation", [false], (v) => v === true ? "dictation" : "timeout:dictation-unknown"],
  ["limitNotice", [undefined, false], () => "paused"],
  ["stopPressed", [undefined, false], () => "stop-pressed"],
  ["row", [], () => "out-of-sight"],
  ["row.turnKey", [], () => "out-of-sight"],
  ["row.busy", [false], () => "timeout:row-busy"],
  ["row.status", ["complete"], () => "timeout:turn-not-complete"],
  ["row.end", [null], (v) => typeof v === "string" && v ? "end:" + v : "timeout:end-unknown"],
  ["button", [], () => "timeout:button-missing"],
  ["button.turnKey", [], () => "timeout:button-missing"],
  ["button.disabled", [false], (v) => v === true ? "button-unavailable" : "timeout:button-disabled-unknown"],
  ["button.visible", [true], () => "timeout:button-not-visible"],
  ["button.state", [], () => "timeout:button-not-idle"],
  ["id", [], () => "left-view"],
  ["kind", [], () => "left-view"]
];
const MATRIX = [
  ["chat-short-reply", [...COMMON,
    ["row.streaming", ["false", "true"], () => "timeout:row-unknown"],
    ["row.stopReason", [], (v) => !v ? "timeout:no-stop-reason" : typeof v === "string" ? "stop-reason:" + v : "timeout:stop-reason-unknown"]]],
  ["code-tool-run", [...COMMON.filter(([path]) => path !== "row.busy"),
    ["escape", [undefined, false], () => "escape-pressed"],
    ["row.busy", [false, true], () => "timeout:row-busy"], // true = the turn runs
    ["row.streaming", ["false", null, "true"], () => "timeout:row-unknown"],
    ["row.stopReason", [null], (v) => v && typeof v === "string" ? "stop-reason:" + v : "timeout:stop-reason-unknown"],
    ["announcer", [], () => "timeout:announcer-unknown"],
    ["announcer.isStreaming", [false], (v) => v === true ? "timeout:still-responding" : "timeout:announcer-unknown"],
    ["announcer.userStopped", [false], (v) => v === true ? "user-stopped" : "timeout:announcer-unknown"],
    ["composerBusy", [false], (v) => v === true ? "timeout:composer-busy" : "timeout:composer-unknown"]]]
];
function runMatrix(create2) {
  const rows = [];
  for (const [file, facts] of MATRIX) {
    for (const [path, fine, why] of facts) {
      const bad = [];
      const values = ODD.filter((v) => !fine.includes(v));
      for (const v of values) {
        const seq = fixture(file);
        // The false end between two messages has no button: only the last picture is changed.
        put(seq.at(-1), path, v);
        const got = replay(create2, seq).filter((l) => !l.includes(" pause "));
        const reasons = got.map((l) => l.replace(/^.*?: /, ""));
        if (got.some((l) => / speak /.test(l)) || reasons.join() !== why(v)) bad.push(`${JSON.stringify(v)} -> ${got.join(" | ") || "nothing"}`);
      }
      rows.push({ name: `${file.split("-")[0]}: ${path}`, values, bad });
    }
  }
  return rows;
}
console.log("[3] an unknown or wrongly typed fact never lets a reply through");
for (const r of runMatrix(create)) {
  ok(!r.bad.length, `${r.name} (${r.values.length} values)`);
  if (r.bad.length) console.log("       " + r.bad.join("\n       "));
}
{
  for (const v of [true, "true", 1, null]) {
    const got = replay(create, fixture("chat-short-reply"), { answer: () => v });
    ok(got.some((l) => l.includes(" speak ")) === (v === true), `a claim answered with ${JSON.stringify(v)} ${v === true ? "is" : "is not"} a yes`);
  }
}

console.log("[4] memory and state");
// One finished reply per call, with its claim granted.
const say = (rules, key) => {
  const seq = as(fixture("chat-short-reply"), "turn-A", key), start = (rules.state().last || { at: 0 }).at;
  return seq.flatMap((o) => clone(rules.observe({ ...o, now: o.now + start, claims: { ["chat-1 " + key]: true } }))).map((a) => a.type).join();
};
{
  const rules = create({ maxSpoken: 3 });
  ok(say(rules, "k1") === "speak" && say(rules, "k1") === "log", "a reply is read once, also when it seems to be written again");
  for (const k of ["k2", "k3", "k4"]) say(rules, k);
  ok(rules.state().spoken.length === 3 && !rules.state().spoken.includes("k1"), "the memory of read replies is bounded, oldest first out");
  ok(rules.state().last.key === "chat-1 k4" && rules.state().last.maybePlaying === true, "state() names the last reply read, maybe still playing");
  const show = (buttonState) => {
    const o = as(fixture("chat-short-reply"), "turn-A", "k4").at(-1);
    o.views[0].button.state = buttonState;
    o.now = rules.state().last.at;
    rules.observe(o);
    return rules.state().last.maybePlaying;
  };
  ok(show("idle") === true && show("playing") === true && show("idle") === false, "idle right after the press is not the end of playback, idle after playing is");
  const seen = (o) => clone(create().observe(o)).map((a) => a.why).join();
  ok([null, undefined, 5, "x", {}, { now: 1, views: {} }, { now: 1, views: "x" }].every((o) => seen(o) === "bad-observation"), "an unreadable observation does not throw and is named");
  const twice = create();
  ok(twice.observe(null).length === 1 && twice.observe(null).length === 0, "and is logged once, not on every call");
  ok(seen({ now: 1, views: [null, 5, { kind: "other", id: "x" }, { kind: "chat" }, { kind: "chat", id: "c", row: 5, button: 5 }] }) === "", "an empty, broken or unknown view is ignored");
  ok(clone(create({ settleMs: NaN, maxSpoken: -1, carryMs: "x" }).state()).spoken.length === 0 && say(create({ maxSpoken: "x" }), "k") === "speak", "odd options fall back to the defaults");
  const stopped = create();
  for (const o of fixture("code-escape")) stopped.observe(o);
  ok(JSON.stringify(stopped.state().stoppedTurns) === '[{"turnKey":"turn-B","why":"escape-pressed"}]', "state() lists the turns the user stopped, and how");
  const playing = create();
  say(playing, "turn-A");
  for (const o of fixture("chat-return-while-playing")) playing.observe({ ...o, now: o.now + 10000 });
  ok(playing.state().last.maybePlaying === true, "a reply that plays on across a chat switch stays the last one, maybe still playing");
}

// ---- mutants ---------------------------------------------------------------
// [guard, text in the source (must occur exactly once), replacement]
const MUTANTS = [
  // general
  ["arm only on a reply seen being written", "if (running(view)) arm(", "if (rowOf(view)) arm("],
  ["a view that left forgets its reply", '      st.armed = null;\n      if (!st.press) delete views[id];', "      return;\n      if (!st.press) delete views[id];"],
  ["a new chat's id change keeps the reply", "      if (heir) {", "      if (false) {"],
  ["only \"new\" may change its id", 'if (id === "new" && st.armed && st.armed.unseenSince === null)', "if (st.armed && st.armed.unseenSince === null)"],
  ["an id change keeps the kind", " && v.kind === st.kind && row", " && row"],
  ["a press that moves from \"new\" keeps the kind", " && v.kind === st.kind && !idle(v)", " && !idle(v)"],
  ["a press moves from \"new\" only to a view that is not idle", " && v.kind === st.kind && !idle(v)", " && v.kind === st.kind"],
  ["an id change needs a reply that was in sight", " && st.armed.unseenSince === null) {", ") {"],
  ["an id change asks for the claim again", "st.armed.claimed = false;", ";"],
  ["a reply out of sight is given up", "if (now - armed.unseenSince >= UNSEEN_MS) return drop", "if (false) return drop"],
  ["a reply finished out of sight is not read", "if (armed.unseenSince !== null && !running(view) && now - armed.unseenSince >= UNSEEN_MS)", "if (false)"],
  ["a short time out of sight is forgiven", "    armed.unseenSince = null;\n    if (!button)", "    if (!button)"],
  ["a reply that runs again restarts the clock", "if (running(view)) { armed.endedAt = null; return; }", "if (running(view)) return;"],
  ["the button must belong to this reply", "view.button && view.button.turnKey === turnKey ?", "view.button ?"],
  ["once per reply", "if (spoken.indexOf(turnKey) !== -1) {", "if (false) {"],
  ["read under any id counts", "    rememberSpoken(armed.turnKey);\n", "    rememberSpoken(key);\n"],
  ["paused after the limit", "if (paused) return", "if (false) return"],
  ["switching off ends the pause", "if (obs.enabled === false) paused = false;", "if (false) ;"],
  ["an unknown switch does not end the pause", "if (obs.enabled === false) paused = false;", "if (obs.enabled !== true) paused = false;"],
  // A known "no" is final, an unknown fact waits and never speaks.
  ...[
    ["switch off", "obs.enabled === false", 'silent("switch-off")', "obs.enabled !== true", "switch-unknown"],
    ["voice call", "obs.voiceCall === true", 'silent("voice-call")', "obs.voiceCall !== false", "voice-call-unknown"],
    ["dictation", "obs.dictation === true", 'silent("dictation")', "obs.dictation !== false", "dictation-unknown"],
    ["button disabled", "button.disabled === true", 'silent("button-unavailable")', "button.disabled !== false", "button-disabled-unknown"]
  ].flatMap(([name, known, final, unknown, waits]) => [
    [`${name}: known is final`, `    if (${known}) return ${final};\n`, ""],
    [`${name}: unknown is not final`, `if (${known}) return ${final};`, `if (${unknown}) return ${final};`],
    [`${name}: unknown never speaks`, `    if (${unknown}) return wait("${waits}");\n`, ""]
  ]),
  ["the button is visible", "if (button.visible !== true) return", "if (false) return"],
  ["unknown visible = not visible", "if (button.visible !== true) return", "if (button.visible === false) return"],
  ["the button is idle", 'if (button.state !== "idle") return', "if (false) return"],
  ["a playing button is not pressed", 'if (button.state === "playing" || button.state === "paused" || button.state === "loading") {', "if (false) {"],
  ["a reply the user started counts as read", "      rememberSpoken(button.turnKey);\n      return silent", "      return silent"],
  ["another document's claim", "if (claim === false) return", "if (false) return"],
  ["an unanswered claim waits", 'if (claim !== true) return wait("claim");', ""],
  ["only true is a yes to a claim", "if (claim !== true) return", "if (!claim) return"],
  ["the wait is bounded", "if (now - armed.endedAt >= SETTLE_MS) return", "if (false) return"],
  ["the bound expires on time", "      return wakeAt(armed.endedAt + SETTLE_MS);", "      return;"],
  ["one wake per pending decision", "if (armed.wakeAt === at) return;", ""],
  ["a new reply is not held back", '    return { verdict: "speak" };', '    return last && last.maybePlaying ? silent("busy") : { verdict: "speak" };'],
  ["the new reply names the one it replaces", "last && last.maybePlaying ? last.key : null", "null"],
  ["bad time reads nothing", 'if (badTime) return refuse("bad-time", actions, false);', ""],
  ["backward time is bad time", " || (clock !== null && obs.now < clock)", ""],
  ["an unreadable picture keeps the reply silent", "if (forGood) stop(", "if (false) stop("],
  // Chat and Cowork
  ["Chat: a missing stop reason waits", 'return wait("no-stop-reason")', "return null"],
  ["Chat: a stop press is silent", "    if (st.armed) stop(view, st.armed, why);\n    if (code ?", "    if (code && st.armed) stop(view, st.armed, why);\n    if (code ?"],
  ["Chat: Escape is not a stop", "else if (code && happened(view.escape))", "else if (happened(view.escape))"],
  ["Chat: a press is used up by its reply", 'if (view.kind !== "code") st.press = null;', ""],
  ["a stop is remembered after the reply was dropped", "why = stopOf(turnKey) || (st.press", "why = (st.press"],
  // Code
  ["Code: no end while the session works", "if (working(view) && !(button && armed.noButtonSeen)) { armed.endedAt = null; return; }", ""],
  ["Code: busy rows count as running", '|| (view.kind === "code" && row.busy === true)', ""],
  ["Code: the tail button must be new", 'if (!armed.noButtonSeen) return wait("button-not-new");', ""],
  ["Code: Escape counts", "else if (code && happened(view.escape))", "else if (false)"],
  ["the stop button counts", "if (happened(view.stopPressed)) why", "if (false) why"],
  ["Code: userStopped is silent", "if (ann && ann.userStopped === true)", "if (false)"],
  ["Code: userStopped is read only at the end", "    if (happened(view.stopPressed)) why", "    if (code && st.armed && view.announcer && view.announcer.userStopped === true) stop(view, st.armed, \"user-stopped\");\n    if (happened(view.stopPressed)) why"],
  ["Code: still responding, alone", 'if (ann && ann.isStreaming === true) return wait("still-responding");', ""],
  ["Code: still responding, unknown included", 'ann.userStopped === false)) return wait("announcer-unknown");', "ann.userStopped === false)) ;"],
  ["Code: no announcer is no permission", "if ((view.announcer !== null || buttonOf(view, row.turnKey)) &&", "if (view.announcer !== null &&"],
  ["Code: a card is not an end", "if (!button && !armed.stopped && view.composerBusy !== true", "if (false && view.composerBusy !== true"],
  ["Code: ... a stop press is", "if (!button && !armed.stopped &&", "if (!button &&"],
  ["Code: ... a finished status is", "        !(announcerOf(view) && announcerOf(view).isStreaming === false)) { armed", "        true) { armed"],
  ["Code: ... a button is", "if (!button && !armed.stopped &&", "if (!armed.stopped &&"],
  ["Code: composer busy, alone", 'if (view.composerBusy === true) return wait("composer-busy");', ""],
  ["Code: composer unknown", 'if (view.composerBusy !== false) return wait("composer-unknown");', ""],
  ["Code: stop reason unknown", 'if (row.stopReason !== null && !text(row.stopReason)) return wait("stop-reason-unknown");', ""],
  ["Code: an empty or odd stop reason is unknown", "if (row.stopReason !== null && !text(row.stopReason))", "if (row.stopReason === undefined)"],
  ["Chat: stop reason of a wrong type", '    if (!text(row.stopReason)) return wait("stop-reason-unknown");\n', ""],
  ["Code: a press before the row counts", "(st.press ? st.press.why : \"\")", "\"\""],
  ["Code: an input while nothing runs is ignored", "if (code ? !idle(view) :", "if (code ? true :"],
  ["Code: idle needs the button of the newest reply", "return row ? !!buttonOf(view, row.turnKey) : !!ann;", "return true;"],
  ["Code: a press ends with its run", "st.press = null; // its run is over", ";"],
  ["Code: a press ends only after its run was seen", "else if (press.worked && view.composerBusy === false", "else if (view.composerBusy === false"],
  ["Code: a press without a turn expires", "if (st.press && !press.worked && now - press.at > CARRY_MS) st.press = null;", ""],
  ["Code: a press survives leaving the pane", "      if (!st.press) delete views[id];\n      else if", "      delete views[id];\n      if (!st.press) ;\n      else if"],
  ["Code: a press moves from \"new\" to the id", 'if (id === "new" && !st.armed && st.press) {', "if (false) {"],
  ["a press of a left pane expires", "if (now - press.leftAt > CARRY_MS) press = st.press = null;", "if (false) ;"],
  ["a return in time stops that clock", "else press.leftAt = null;", ""],
  ["Code: a press stays while the announcer is unknown", "(view.announcer === null || (announcerOf(view) && announcerOf(view).isStreaming === false))", "true"],
  ["Code: a press stays while the composer is unknown", "press.worked && view.composerBusy === false", "press.worked"],
  ["Code: an unknown composer is not idle", "if (view.composerBusy !== false || running(view)) return false;", "if (view.composerBusy === true || running(view)) return false;"],
  ["Code: an unknown announcer is not idle", "    if (view.announcer !== null && !(ann && ann.isStreaming === false)) return false;\n", ""],
  ["Code: no row and no announcer is not idle", ": !!ann;", ": true;"],
  ["Code: a run seen after the press counts", "if (code && (running(view) || working(view))) press.worked = true;\n      else if", "if"],
  ["stopped under any id counts", "stoppedTurns.push({ turnKey: armed.turnKey, why: why });", "stoppedTurns.push({ turnKey: view.id + armed.turnKey, why: why });"],
  ["an id change keeps the turn key", " && row && row.turnKey === st.armed.turnKey", ""],
  ["Chat: a press while the next reply runs hits that one", " || (running(view) && row.turnKey !== st.armed.turnKey)", ""]
];
// The same guard stands in judgeReply (first) and judgeTurn (second).
for (const [name, line] of [
  ["a stopped reply is silent", "    if (armed.stopped) return silent(armed.stopped);\n"],
  ["an end mark is silent", '    if (text(row.end)) return silent("end:" + row.end);\n'],
  ["incomplete is silent", '    if (row.status === "incomplete") return silent("status:incomplete");\n'],
  ["another stop reason is silent", '    if (text(row.stopReason) && row.stopReason !== "end_turn" && row.stopReason !== "stop_sequence") return silent("stop-reason:" + row.stopReason);\n'],
  ["busy or unknown busy waits", '    if (row.busy !== false) return wait("row-busy");\n'],
  ["unknown end waits", '    if (row.end !== null) return wait("end-unknown");\n'],
  ["status must be complete", '    if (row.status !== "complete") return wait("turn-not-complete");\n']
]) for (const nth of [1, 2]) MUTANTS.push([`${nth === 1 ? "Chat" : "Code"}: ${name}`, line, "", { nth }]);
MUTANTS.push(["Chat: the row must say false", '    if (row.streaming !== "false") return wait("row-unknown");\n', ""]);
MUTANTS.push(["Code: an unknown row attribute waits", '    if (row.streaming !== "false" && row.streaming !== null) return wait("row-unknown");\n', ""]);

// ---- random runs with a known truth ------------------------------------------
// Two sessions, tool pauses, panes that come and go, stops here and elsewhere, a voice call, the
// switch, damaged pictures. The timings are the measured ones, the model is ours. Same seeds, same runs.
function simulate(create2, runs, damage) {
  const sum = { runs, spoken: 0, undisturbed: 0, unread: [], wrong: [] };
  for (let seed = 1; seed <= runs; seed++) {
    let r = seed * 7919 + Math.round(damage * 100);
    const rnd = () => { r = (r + 0x6d2b79f5) | 0; let x = Math.imul(r ^ (r >>> 15), 1 | r); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
    const chance = (p) => rnd() < p, ms = (a, b) => Math.floor(a + rnd() * (b - a));
    const kind = chance(0.6) ? "code" : "chat", isCode = kind === "code";
    const rules = create2(), claims = {}, truth = {}, read2 = new Set();
    const panes = ["s1", "s2"].map((id) => ({ id, row: null, button: null, busy: false, responding: false, stopped: false }));
    let now = 0, wakes = [], shown = [panes[0]], active = panes[0], facts = {}, damaged = false;

    const picture = (s) => {
      const v = view(kind, s.id, s.row && { ...s.row }, s.button && { ...s.button }, isCode ? {
        composerBusy: s.busy, announcer: s === active || (s.button && !s.row.busy) ? { isStreaming: s.responding, userStopped: s.stopped } : null } : {});
      // The component behind an inactive pane's status is not found.
      if (isCode && s !== active && v.announcer && chance(damage)) { damaged = true; v.announcer = chance(0.5) ? null : unknownAnnouncer(); }
      if (!chance(damage)) return v;
      damaged = true;
      const hit = ms(0, 6);
      if (hit === 0 && v.announcer) v.announcer = unknownAnnouncer();
      if (hit === 1) v.composerBusy = null;
      if (hit === 2 && v.row) v.row.status = null;
      if (hit === 3 && v.row) delete v.row.end;
      if (hit === 4 && v.button) v.button.state = null;
      if (hit === 5) v.row = null;
      return v;
    };
    const look = (pressed, event) => {
      wakes = wakes.filter((t) => t > now);
      const acts = rules.observe(at(now, shown.map((s) => ({ ...picture(s), ...(s === pressed ? event : {}) })), { ...facts, claims: { ...claims } }));
      for (const a of clone(acts)) {
        if (a.type === "wake") wakes.push(a.at);
        if (a.type === "claim") { claims[a.key] = true; now += 3; look(); }
        if (a.type !== "speak") continue;
        const t = truth[a.key];
        sum.spoken++;
        if (read2.has(a.key)) sum.wrong.push(`seed ${seed}: ${a.key} twice`);
        read2.add(a.key);
        if (!t || !t.done) sum.wrong.push(`seed ${seed}: ${a.key} unfinished`);
        else if (t.stopped === "here") sum.wrong.push(`seed ${seed}: ${a.key} stopped here`);
        else if (t.stopped) sum.wrong.push(`seed ${seed}: ${a.key} stopped elsewhere, ${t.active ? "active" : "inactive"}`);
        if (!shown.some((s) => s.id === a.view)) sum.wrong.push(`seed ${seed}: ${a.key} off screen`);
        if (facts.voiceCall || facts.enabled === false) sum.wrong.push(`seed ${seed}: ${a.key} against a guard`);
      }
    };
    const pass2 = (time) => {
      for (const end = now + time; ;) {
        const due = Math.min(...wakes);
        if (due > end) { now = end; return; }
        now = Math.max(now, due);
        look();
      }
    };

    look();
    for (let n = 1; n <= 4; n++) {
      const s = panes[chance(0.75) ? 0 : 1], other = panes[s === panes[0] ? 1 : 0], key = "t" + n;
      const t = truth[s.id + " " + key] = { done: false, stopped: "", active: true };
      let calm = true;
      damaged = false;
      if (!shown.includes(s)) shown = [s];
      active = s;
      look(); pass2(ms(300, 2000)); // nobody sends in the moment a pane comes up
      const change = () => {
        calm = false;
        [() => { shown = [other]; active = other; }, () => { shown = [s, other]; active = other; }, () => { shown = [s, other]; active = s; }, () => { shown = [s]; active = s; }][ms(0, 4)]();
        look();
      };
      const halt = (here) => {
        calm = false;
        t.stopped = here && shown.includes(s) ? "here" : "elsewhere";
        if (t.stopped !== "here") return look();
        active = s;
        look(s, isCode && chance(0.5) ? { escape: true } : { stopPressed: true });
      };
      // A stopped turn is over within 1.75 s (measured).
      const work = (a, b) => pass2(t.stopped ? ms(20, 300) : ms(a, b));
      // The message is sent.
      Object.assign(s, { button: null, responding: true, stopped: false });
      look(); pass2(ms(100, 260));
      s.busy = true;
      look();
      if (isCode) {
        pass2(ms(50, 400));
        if (chance(0.12)) halt(true);
        if (chance(0.15)) change();
        pass2(ms(300, 1200));
      }
      s.row = T(key);
      look(); work(100, 3000);
      if (chance(0.15)) change();
      for (let i = isCode && !t.stopped ? ms(0, 3) : 0; i > 0; i--) {
        s.row = F(key);
        look(); work(200, 9000);
        if (chance(0.1)) change();
        s.row = T(key);
        look(); work(100, 900);
      }
      if (!t.stopped && chance(0.2)) halt(chance(0.7));
      pass2(ms(60, 1700));
      if (chance(0.06)) { facts.voiceCall = true; calm = false; look(); }
      if (chance(0.05)) { facts.enabled = false; calm = false; look(); }
      if (chance(0.1)) change();
      // The end, as measured.
      if (isCode) {
        if (!t.stopped) { s.busy = false; look(); pass2(ms(300, 1100)); }
        Object.assign(s, { row: F(key), busy: false, responding: false, stopped: !!t.stopped });
      } else if (t.stopped) {
        s.row = F(key);
        look(); pass2(625);
        s.row = F(key, { status: "incomplete", stopReason: "user_canceled", end: "interrupted" });
      } else {
        s.row = T(key, { stopReason: "end_turn" });
        look(); pass2(ms(106, 291));
        s.row = FC(key);
      }
      s.button = btn(key);
      Object.assign(t, { done: true, active: active === s });
      look(); pass2(ms(20, 1500));
      if (calm && !damaged) {
        sum.undisturbed++;
        if (!read2.has(s.id + " " + key)) sum.unread.push(`seed ${seed}: ${s.id} ${key}`);
      }
      facts = {};
      look(); pass2(ms(10, 9000));
    }
  }
  return sum;
}
console.log("[5] random runs with a known truth");
for (const damage of [0, 0.15]) {
  const sum = simulate(create, 1000, damage);
  const label = `${sum.runs} runs, ${damage * 100}% damaged pictures`;
  ok(sum.spoken > 500 && !sum.wrong.length, `${label}: ${sum.spoken} replies read, none wrongly${sum.wrong.length ? " - " + sum.wrong.slice(0, 3).join("; ") : ""}`);
  ok(sum.undisturbed > 100 && !sum.unread.length, `${label}: all ${sum.undisturbed} undisturbed replies are read${sum.unread.length ? " - not: " + sum.unread.slice(0, 3).join("; ") : ""}`);
}
{
  // The runs must be able to notice a broken guard.
  const broken = load(SOURCE.replace('ann.userStopped === false)) return wait("announcer-unknown");', "ann.userStopped === false)) ;"));
  ok(simulate(broken, 1000, 0.15).wrong.some((w) => w.includes("stopped elsewhere")), "the same runs catch rules that read a turn without a status");
}

console.log("[6] mutants: guard removed or inverted -> checks that fail");
const cleanFacts = new Set(runMatrix(create).filter((r) => !r.bad.length).map((r) => r.name));
for (const [guard, find, replace, { nth = 0 } = {}] of MUTANTS) {
  const parts = SOURCE.split(find);
  if (parts.length !== (nth ? 3 : 2)) { ok(false, `${guard}: its text occurs ${parts.length - 1} times in the source`); continue; }
  const cutAt = nth || 1;
  const mutant = load(parts.slice(0, cutAt).join(find) + replace + parts.slice(cutAt).join(find));
  const failing = sound.map((c) => runCase(mutant, c)).filter((r) => !r.good);
  const threw = failing.some((r) => r.got.some((g) => g.startsWith("threw")));
  // [3] is the slow part: only for mutants that no case has caught.
  const facts = failing.length ? [] : runMatrix(mutant).filter((r) => r.bad.length && cleanFacts.has(r.name)).map((r) => `[3] ${r.name}`);
  const names = [...failing.map((r) => r.name), ...facts];
  if (guard === "only true is a yes to a claim" && replay(mutant, fixture("chat-short-reply"), { answer: () => "true" }).some((l) => l.includes(" speak "))) names.push('[3] a claim answered with "true"');
  ok(names.length > 0 && !threw, `${guard} -> ${threw ? "THREW: " : ""}${names.slice(0, 6).join(", ") || "NOTHING FAILS"}${names.length > 6 ? ` and ${names.length - 6} more` : ""}`);
}

console.log(`\n${fail ? "FAIL" : "PASS"}: ${pass} passed, ${fail} failed (${CASES.length} cases, ${MUTANTS.length} mutants)`);
process.exit(fail ? 1 : 0);
