#!/usr/bin/env node
// Code session instructions (patches/community/add_feature_code_session_instructions.nim
// + the pref, IPC and append helper in js/extra_settings_main.js).
// Fixture: the audited shape of the Code session manager's systemPrompt
// assignment, followed by upstream's organization-instructions append. When
// tmp/app.asar.contents is available the patch also runs on the pristine
// release and the patched site is executed with its real neighbours stubbed.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, rmSync, readdirSync, existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const bin = join(ROOT, "patches/community/add_feature_code_session_instructions");
const dir = mkdtempSync(join(tmpdir(), "cdb-code-instr-"));
const CALL = /,globalThis\.__cdbCodeSessionInstructions\?\.\([\w$]+\)/g;

// ee = a custom system prompt (rare), Go.append = the app's own append, Ze = freeze.
// Qn.n($) = upstream appending organization instructions on the next statement.
const fixture = `function startSession(ee,Go,Ze,Qn){let $={cwd:"/w"};` +
  `$.systemPrompt=ee?{type:"custom",prompt:ee+Go.append,snapshot:!1}:{type:"preset",preset:"claude_code",append:Go.append||void 0,snapshot:Ze},Qn.n($);return $}`;

function patch(source, name = "fixture.js") {
  const path = join(dir, name);
  writeFileSync(path, source);
  const out = execFileSync(bin, [path], { encoding: "utf8" });
  assert.match(out, /\[OK\] Code session instructions: call added/);
  const result = readFileSync(path, "utf8");
  assert.equal(result.replace(CALL, ""), source, "the patch only adds the call");
  assert.equal(result.match(CALL).length, 1, "exactly one call");
  const again = execFileSync(bin, [path], { encoding: "utf8" });
  assert.match(again, /already present \(idempotent\)/);
  assert.equal(readFileSync(path, "utf8"), result, "patch is byte-idempotent");
  return result;
}

function loadSettings(profile = dir, platform = "linux") {
  const handlers = {};
  const require = createRequire(import.meta.url);
  const electron = {
    app: { getPath: () => profile, on() {}, once() {} },
    ipcMain: { handle: (ch, f) => { handlers[ch] = f; }, removeHandler() {} },
    shell: {}
  };
  const logs = [];
  const ctx = vm.createContext({ require: m => m === "electron" ? electron : require(m),
    process: { platform, env: {}, uptime: () => process.uptime() }, console, setTimeout, clearTimeout, URL,
    __cdbDiag: line => logs.push(line) });
  vm.runInContext(readFileSync(join(ROOT, "js/sender_guard.js"), "utf8"), ctx);
  vm.runInContext(readFileSync(join(ROOT, "js/extra_settings_main.js"), "utf8"), ctx);
  return { ctx, handlers, logs };
}

const sender = { sender: { isDestroyed: () => false, getURL: () => "https://claude.ai/settings" }, senderFrame: { parent: null } };
const ORG = "<organizationInstructions>org</organizationInstructions>";
// Upstream's organization append helper, the shape our helper mirrors.
const orgAppend = { n(e) { e.systemPrompt = { ...e.systemPrompt, append: e.systemPrompt.append ? `${e.systemPrompt.append}\n\n${ORG}` : ORG, snapshot: false }; } };
const plain = obj => JSON.parse(JSON.stringify(obj));

try {
  // --- patch on the fixture, then run the patched function ------------------
  const patched = patch(fixture);
  execFileSync(process.execPath, ["--check", join(dir, "fixture.js")]);
  const { ctx, handlers, logs } = loadSettings();
  vm.runInContext(patched, ctx);
  const start = (...a) => plain(vm.runInContext("startSession", ctx)(...a));
  const read = async () => plain(await handlers["cdb-code-instructions:read"](sender));
  const set = async v => plain(await handlers["cdb-code-instructions:set"](sender, v));
  const json = join(dir, "claude-desktop-extra.json"), jsonc = join(dir, "claude-desktop-extra.jsonc");

  // Off (no text): byte-for-byte upstream's options, snapshot untouched.
  const upstream = start(undefined, { append: "APP" }, true, orgAppend);
  assert.deepEqual(upstream, { cwd: "/w", systemPrompt: { type: "preset", preset: "claude_code", append: `APP\n\n${ORG}`, snapshot: false } });
  const noOrg = { n() {} };
  assert.deepEqual(start(undefined, { append: "APP" }, true, noOrg).systemPrompt,
    { type: "preset", preset: "claude_code", append: "APP", snapshot: true }, "empty instructions keep upstream's snapshot");
  assert.deepEqual(await read(), { ok: true, text: "", max: 50000, warning: null, lockedByJsonc: false });

  // On: appended after the app's own text and before organization instructions.
  writeFileSync(json, '{"activeTheme":"nord"}');
  const res = await set("Answer in Portuguese.\n");
  assert.equal(res.ok, true);
  assert.deepEqual(JSON.parse(readFileSync(json, "utf8")), { activeTheme: "nord", codeSessionInstructions: "Answer in Portuguese.\n" });
  assert.equal(start(undefined, { append: "APP" }, true, orgAppend).systemPrompt.append, `APP\n\nAnswer in Portuguese.\n\n${ORG}`);
  assert.deepEqual(start(undefined, { append: "" }, true, noOrg).systemPrompt,
    { type: "preset", preset: "claude_code", append: "Answer in Portuguese.", snapshot: false }, "no app append: ours alone, trimmed");
  assert.deepEqual(start("CUSTOM ", { append: "APP" }, true, noOrg).systemPrompt,
    { type: "custom", prompt: ["CUSTOM APP", "Answer in Portuguese."], snapshot: false }, "custom prompt gets one more part");
  assert.ok(logs.some(l => /\[ExtraSettings\] Code session instructions: 21 characters added/.test(l)), "diag line names the size, not the text");
  assert.ok(!logs.some(l => l.includes("Portuguese")), "the text itself is never logged");

  // Other option shapes the helper may meet.
  const call = o => { ctx.__cdbCodeSessionInstructions(o); return plain(o); };
  assert.deepEqual(call({}).systemPrompt, { type: "preset", preset: "claude_code", append: "Answer in Portuguese.", snapshot: false });
  assert.deepEqual(call({ systemPrompt: "S" }).systemPrompt, { type: "custom", prompt: ["S", "Answer in Portuguese."], snapshot: false });
  assert.deepEqual(call({ systemPrompt: ["A", "B"] }).systemPrompt, { type: "custom", prompt: ["A", "B", "Answer in Portuguese."], snapshot: false });
  assert.deepEqual(call({ systemPrompt: { type: "custom", prompt: ["A"], snapshot: true } }).systemPrompt,
    { type: "custom", prompt: ["A", "Answer in Portuguese."], snapshot: false });
  ctx.__cdbCodeSessionInstructions(null); ctx.__cdbCodeSessionInstructions("x");

  // Persists across restart and stays per profile.
  assert.equal((await loadSettings().handlers["cdb-code-instructions:read"](sender)).text, "Answer in Portuguese.\n");
  assert.equal((await loadSettings(join(dir, "other-profile")).handlers["cdb-code-instructions:read"](sender)).text, "");

  // Validation: nothing written on a bad value.
  for (const bad of [null, true, 5, ["a"], { text: "a" }, "x".repeat(50001)]) {
    assert.equal((await set(bad)).ok, false, "rejected: " + String(bad).slice(0, 20));
  }
  assert.equal(JSON.parse(readFileSync(json, "utf8")).codeSessionInstructions, "Answer in Portuguese.\n");

  // Clearing (whitespace counts as empty) removes the key: upstream again.
  assert.deepEqual(await set("  \n "), { ok: true, text: "", max: 50000, warning: null, path: json });
  assert.deepEqual(JSON.parse(readFileSync(json, "utf8")), { activeTheme: "nord" });
  assert.deepEqual(start(undefined, { append: "APP" }, true, noOrg).systemPrompt.snapshot, true);

  // A hand-edited .jsonc wins and locks the editor; a wrong type adds nothing.
  writeFileSync(jsonc, '{\n  // mine\n  "codeSessionInstructions": "From jsonc",\n}\n');
  assert.deepEqual(await read(), { ok: true, text: "From jsonc", max: 50000, warning: null, lockedByJsonc: true });
  assert.equal((await set("other")).lockedByJsonc, true);
  assert.equal(start(undefined, { append: "" }, true, noOrg).systemPrompt.append, "From jsonc");
  writeFileSync(jsonc, '{"codeSessionInstructions": 42}');
  assert.match((await read()).warning, /must be a string/);
  assert.deepEqual(start(undefined, { append: "APP" }, true, noOrg).systemPrompt.snapshot, true, "invalid value leaves upstream's options");
  rmSync(jsonc);

  // The limit: codeSessionInstructionsMaxChars, .jsonc over .json, within [1000, 500000].
  writeFileSync(json, '{"activeTheme":"nord","codeSessionInstructionsMaxChars":2000}');
  assert.equal((await read()).max, 2000);
  assert.match((await set("x".repeat(2001))).error, /longer than 2000 characters/);
  assert.equal((await set("y".repeat(2000))).max, 2000, "exactly the limit is accepted");
  writeFileSync(json, JSON.stringify({ codeSessionInstructionsMaxChars: 2000, codeSessionInstructions: "z".repeat(3000) }));
  assert.match((await read()).warning, /longer than 2000 characters; nothing is added/);
  assert.equal(start(undefined, { append: "APP" }, true, noOrg).systemPrompt.snapshot, true, "over a lowered limit: upstream's options");
  writeFileSync(json, JSON.stringify({ codeSessionInstructionsMaxChars: 400000, codeSessionInstructions: "z".repeat(300000) }));
  assert.deepEqual([(await read()).max, (await read()).text.length], [400000, 300000], "raised limit lets a longer text through");
  writeFileSync(jsonc, '{"codeSessionInstructionsMaxChars": 3000}');
  assert.equal((await read()).max, 3000, ".jsonc limit wins over .json");
  assert.equal((await read()).lockedByJsonc, false, "a .jsonc limit does not lock the text editor");
  rmSync(jsonc);
  for (const bad of [999, 500001, 1500.5, "2000", null, true]) {
    writeFileSync(json, JSON.stringify({ codeSessionInstructionsMaxChars: bad }));
    const r = await read();
    assert.equal(r.max, 50000, "invalid limit falls back to the default: " + JSON.stringify(bad));
    assert.match(r.warning, /must be a whole number from 1000 to 500000; using 50000/);
  }
  // Exact min/ceiling boundaries are accepted without warning.
  for (const edge of [1000, 500000]) {
    writeFileSync(json, JSON.stringify({ codeSessionInstructionsMaxChars: edge }));
    const r = await read();
    assert.equal(r.max, edge, "boundary limit accepted: " + edge);
    assert.equal(r.warning, null, "no warning at boundary: " + edge);
  }
  // Invalid .jsonc limit overrides valid .json limit (does not fall through to .json).
  writeFileSync(json, JSON.stringify({ codeSessionInstructionsMaxChars: 2000 }));
  writeFileSync(jsonc, JSON.stringify({ codeSessionInstructionsMaxChars: 999 }));
  assert.equal((await read()).max, 50000);
  assert.match((await read()).warning, /must be a whole number from 1000 to 500000; using 50000/);
  // Saving valid text while the limit is invalid preserves the limit warning; instructions still apply.
  const savedWithBadLimit = await set("Valid instructions.");
  assert.equal(savedWithBadLimit.ok, true);
  assert.equal(savedWithBadLimit.max, 50000);
  assert.match(savedWithBadLimit.warning, /must be a whole number from 1000 to 500000; using 50000/);
  assert.equal(start(undefined, { append: "" }, true, noOrg).systemPrompt.append, "Valid instructions.");
  assert.ok(logs.some(l => /must be a whole number from 1000 to 500000/.test(l)), "invalid limit warning logged");
  rmSync(jsonc);
  // Overwriting previously oversized text with valid text under a valid limit clears the text warning.
  writeFileSync(json, JSON.stringify({ codeSessionInstructionsMaxChars: 2000, codeSessionInstructions: "z".repeat(3000) }));
  assert.match((await read()).warning, /longer than 2000 characters/);
  assert.equal((await set("Now fits.")).warning, null, "valid save clears stale text warning");
  writeFileSync(json, '{"activeTheme":"nord"}');

  // Sender guard: an untrusted page gets nothing.
  const evil = { sender: { isDestroyed: () => false, getURL: () => "https://evil.example/" }, senderFrame: { parent: null } };
  const guarded = await handlers["cdb-code-instructions:set"](evil, "x");
  assert.notEqual(guarded && guarded.ok, true, "untrusted sender refused");

  // win32 (downstream Windows build): no global, handlers refuse.
  const win = loadSettings(join(dir, "win"), "win32");
  assert.equal(win.ctx.__cdbCodeSessionInstructions, undefined);
  assert.match((await win.handlers["cdb-code-instructions:read"](sender)).error, /Linux only/);
  assert.match((await win.handlers["cdb-code-instructions:set"](sender, "x")).error, /Linux only/);
  console.log("PASS fixture: call after systemPrompt, before organization instructions; settings, validation, JSONC lock, profiles, win32");

  // --- the pristine release ---------------------------------------------------
  const build = join(ROOT, "tmp/app.asar.contents/.vite/build");
  if (existsSync(build)) {
    const files = readdirSync(build).filter(f => /^index.*\.js$/.test(f)).sort();
    const all = files.map(f => readFileSync(join(build, f), "utf8")).join("\n");
    const out = patch(all, "release.js");
    const at = out.search(CALL);
    const owner = files.find(f => readFileSync(join(build, f), "utf8").includes(out.slice(at - 120, at)));
    assert.ok(owner, "the call lands in one release chunk");
    const chunk = patch(readFileSync(join(build, owner), "utf8"), "chunk.js");
    execFileSync(process.execPath, ["--check", join(dir, "chunk.js")]);
    // Execute the real assignment statement with its neighbours stubbed: it is
    // a comma sequence, so take it up to the statement's end.
    const i = chunk.search(/[\w$]+\.systemPrompt=[\w$]+\?\{type:"custom"/);
    const stmt = chunk.slice(i, chunk.indexOf(";", i));
    const names = stmt.match(/^([\w$]+)\.systemPrompt=([\w$]+)\?\{type:"custom",prompt:[\w$]+\+([\w$]+)\.append,snapshot:!1\}:\{type:"preset",preset:"claude_code",append:[\w$]+\.append\|\|void 0,snapshot:([\w$]+)\}/);
    assert.ok(names, "real assignment keeps the audited shape");
    const [, opt, custom, go, freeze] = names;
    const { ctx: rctx, handlers: rh } = loadSettings(dir);
    assert.equal((await rh["cdb-code-instructions:set"](sender, "Release check.")).ok, true);
    // Every call after ours in that sequence is upstream's: stub them as no-ops.
    const stubbed = new Proxy(function () {}, { get: () => stubbed, apply: () => undefined });
    rctx.__stub = stubbed;
    const body = `(function(){let ${opt}={},${custom}=void 0,${go}={append:"APP"},${freeze}=!0;` +
      `with(new Proxy({},{has:(t,k)=>!["${opt}","${custom}","${go}","${freeze}","globalThis"].includes(k),get:(t,k)=>k===Symbol.unscopables?void 0:__stub})){${stmt}}return ${opt}})()`;
    assert.deepEqual(plain(vm.runInContext(body, rctx)).systemPrompt,
      { type: "preset", preset: "claude_code", append: "APP\n\nRelease check.", snapshot: false });
    console.log("PASS pristine release: 1 site in " + owner + ", node --check, real statement executed");
  } else console.log("SKIP pristine release check: tmp/app.asar.contents unavailable");
  console.log("PASS Code session instructions");
} finally { rmSync(dir, { recursive: true, force: true }); }
