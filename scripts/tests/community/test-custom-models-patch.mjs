#!/usr/bin/env node
/*
 * test-custom-models-patch.mjs - patches/community/add_feature_custom_models
 * on a pristine release extract, staged the way scripts/apply_patches.py
 * stages index.js (stub + every index*.chunk-*.js, one file, split markers).
 *
 * What a clean patch run cannot say on its own, asserted here:
 *  - every sub-patch applies once, the run is byte-idempotent, every changed
 *    part passes node --check;
 *  - the routing gateway's variables can never reach an upstream reader of
 *    the session env: B adds only cliEnv()'s marker to the env upstream
 *    builds and evaluates (routeHeldBack, the side-chat refusal, the model
 *    filter...), and E adds the variables only to the Agent SDK's own copy
 *    of options.env, which the transport alone holds;
 *  - D runs before the remote env is built from the session env.
 *
 * The extract: $CDB_PRISTINE_ASAR, else <repo>/tmp/app.asar.contents. SKIP
 * (exit 3) when neither holds a pristine code-split bundle or the binary is
 * not built.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const binary = process.env.CDB_CM_PATCH_BIN || path.join(root, "patches/community/add_feature_custom_models");
const asar = process.env.CDB_PRISTINE_ASAR || path.join(root, "tmp/app.asar.contents");
const build = path.join(asar, ".vite/build");
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log("  ok   " + n); } else { fail++; console.log("  FAIL " + n); } };

if (!fs.existsSync(binary)) { console.log("SKIP: " + binary + " is not built (cd patches && make)"); process.exit(3); }
const parts = fs.existsSync(build) ? ["index.js", ...fs.readdirSync(build).filter((n) => /^index.*\.chunk-.*\.js$/.test(n)).sort()] : [];
const marker = (name) => `\n/*__CDB_SPLIT__${name}__*/\n`;
const originals = parts.map((n) => fs.readFileSync(path.join(build, n), "utf8"));
if (parts.length < 2 || originals.some((t) => t.includes("__cdb") || t.includes("__CDB_"))) {
  console.log("SKIP: " + build + " is missing or not a pristine code-split extract");
  process.exit(3);
}
const staged = originals.map((t, i) => (i ? marker(parts[i]) : "") + t).join("");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cdb-cm-patch-"));
const file = path.join(tmp, "staged.js");
function patch(text) {
  fs.writeFileSync(file, text);
  const run = spawnSync(binary, [file], { encoding: "utf8", maxBuffer: 1 << 26 });
  return { status: run.status, out: (run.stdout || "") + (run.stderr || ""), text: fs.readFileSync(file, "utf8") };
}
function split(text) {
  const pieces = text.split(/\n\/\*__CDB_SPLIT__([^*\n]+?)__\*\/\n/);
  const out = [{ name: "index.js", text: pieces[0] }];
  for (let i = 1; i < pieces.length; i += 2) out.push({ name: pieces[i], text: pieces[i + 1] });
  return out;
}
const count = (s, sub) => s.split(sub).length - 1;

try {
  // --- one run ---------------------------------------------------------------
  const first = patch(staged);
  ok(first.status === 0, "applies on the pristine extract (exit 0)" + (first.status === 0 ? "" : ": " + first.out.slice(-1500)));
  for (const line of ["[OK] custom models: gateway and main module injected", "[OK] custom models: cliEnv() spliced",
    "[OK] custom models: agents() and appendSystemPrompt() routed", "[OK] custom models: remoteSpawn() called",
    "[OK] custom models: spawnEnv() wraps the SDK's env copy in query(), with its options (1 match)",
    "[OK] custom models: modelGuard() guards Query.setModel() (1 match)"]) {
    ok(first.out.includes(line), "first run reports: " + line);
  }
  ok(!/already|\[FAIL\]/.test(first.out), "a first run reports nothing as already present and nothing failed");
  const out = split(first.text);
  ok(out.length === parts.length && out.every((p, i) => p.name === parts[i]), "the split markers survive: " + out.length + " parts");
  const changed = out.filter((p, i) => p.text !== originals[i]);
  let checked = true;
  for (const p of changed) {
    const f = path.join(tmp, p.name);
    fs.writeFileSync(f, p.text);
    const c = spawnSync(process.execPath, ["--check", f], { encoding: "utf8" });
    if (c.status !== 0) { checked = false; console.log(c.stderr.slice(-400)); }
  }
  ok(checked && changed.length >= 3, "node --check passes on every changed part (" + changed.map((p) => p.name).join(", ") + ")");

  // --- idempotent ------------------------------------------------------------
  const second = patch(first.text);
  ok(second.status === 0 && second.text === first.text, "a second run changes nothing (exit " + second.status + ")");
  ok(count(second.out, "(idempotent)") === 6, "and reports the six sub-patches as already present: " + count(second.out, "(idempotent)"));

  // --- A: the gateway is defined before the main module uses it ----------------
  const index = out[0].text;
  const gwAt = index.indexOf("globalThis.__cdbCmGateway = Object.freeze(");
  const mainAt = index.indexOf("/*__CDB_CUSTOM_MODELS__*/");
  ok(gwAt > 0 && mainAt > gwAt && index.startsWith('"use strict";'), "A: the gateway module leads index.js, the main module follows it");
  ok(!first.text.includes("__CDB_CM_PRELOAD_SRC__") && !/BUN_OPTIONS[^"]{0,40}--preload=/.test(out[0].text.slice(0, mainAt + 200000)),
     "A: no preload embedding left");

  // --- B: only the marker, on the env upstream builds and reads ---------------
  const fwd = /buildSessionEnv\(\.\.\.([\w$]+)\)\{return ([\w$]+)\(/.exec(first.text);
  // The body under the forwarded name that carries the splice (another chunk
  // may reuse the minified name).
  const bodies = fwd ? [...first.text.matchAll(new RegExp("async function " + fwd[2].replace(/\$/g, "\\$") + "\\([^)]*\\)\\{", "g"))] : [];
  const spliced = bodies.map((m) => first.text.slice(m.index, m.index + 1200)).filter((t) => /&&await globalThis\.__cdbCustomModels\.cliEnv\(([\w$]+)\.sessionEnv\)/.test(t));
  const bSlice = spliced[0] || "";
  ok(spliced.length === 1 && /^async function /.test(spliced[0] || ""), "B: cliEnv() is AWAITED in exactly one (async) buildSessionEnv body " + (fwd ? fwd[2] : "?"));
  ok(!/ANTHROPIC_UNIX_SOCKET|_CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL/.test(bSlice.slice(0, bSlice.indexOf(".sessionEnv)") + 20)),
     "B: the splice itself names none of the gateway's variables");

  // --- census: routeHeldBack and the other readers see the env B built -------
  // routeHeldBack evaluates the session env variable (Jn), and the SDK
  // options carry that same variable as env:Jn; the SDK copies it in query().
  const held = /routeHeldBack:([\w$]+)\.t\(([\w$]+),\{thirdParty:/.exec(first.text);
  ok(!!held, "census: routeHeldBack still evaluates a session env variable" + (held ? " (" + held[2] + ")" : " - MOVED, re-audit the splice"));
  if (held) {
    const jn = held[2].replace(/\$/g, "\\$");
    const after = first.text.slice(held.index, held.index + 6000);
    ok(new RegExp("includePartialMessages:!0,env:" + jn + "[,}]").test(after),
       "census: the SDK options built after it carry that same env object (env:" + held[2] + ") - what query() copies");
    // The env is filled by buildSessionEnv (B's site) in the same function.
    const before = first.text.slice(Math.max(0, held.index - 12000), held.index);
    ok(new RegExp("\\{env:" + jn + ",").test(before) && /this\.deps\.buildSessionEnv\(/.test(before),
       "census: " + held[2] + " is the env buildSessionEnv returned (B's site) in that function");
    // D: configureSSHSpawn (remoteSpawn) runs before the remote env is built from it.
    const flow = first.text.slice(held.index, held.index + 60000);
    const sshAt = flow.indexOf("await this.deps.configureSSHSpawn(");
    const remoteEnvAt = flow.search(new RegExp("[\\w$]+\\.n\\(" + jn + ',"ssh",'));
    ok(sshAt !== -1 && remoteEnvAt !== -1 && sshAt < remoteEnvAt,
       "D: configureSSHSpawn (remoteSpawn) is awaited before the remote env is built from " + held[2]);
  }
  // E: the copy the variables enter is made in query() from options.env and
  // handed to the transport alone.
  const e = /([\w$]+)=\(\(globalThis\.__cdbCustomModels&&globalThis\.__cdbCustomModels\.spawnEnv\)\|\|function\(x\)\{return x\}\)\(([\w$]+)\?\{\.\.\.\2\}:\{\.\.\.process\.env\},([\w$]+)\);\1\.CLAUDE_CODE_ENTRYPOINT\|\|="sdk-ts"/.exec(first.text);
  ok(!!e && count(first.text, "globalThis.__cdbCustomModels.spawnEnv") === 1, "E: spawnEnv() wraps exactly one fresh copy ({...options.env}) in query()");
  if (e) {
    // The second argument is query()'s own options parameter (model, fallbackModel).
    const head = first.text.lastIndexOf("{let{isSingleUserTurn:", e.index);
    const sig = /function [\w$]+\(([\w$]+),[\w$]+\)$/.exec(first.text.slice(Math.max(0, head - 40), head));
    ok(!!sig && sig[1] === e[3] && first.text.slice(head, e.index).split("function ").length === 1 &&
       new RegExp("\\{systemPrompt:[^{}]*\\}=" + e[3].replace(/\$/g, "\\$") + "\\?\\?\\{\\},").test(first.text.slice(head, e.index)),
       "E: spawnEnv() gets query()'s options parameter (" + e[3] + "), the object model and fallbackModel come from");
  }
  // F: the guard runs first in the Query's setModel, with the Query's transport.
  const f = /async setModel\(([\w$]+)\)\{\(\(globalThis\.__cdbCustomModels&&globalThis\.__cdbCustomModels\.modelGuard\)\|\|function\(\)\{\}\)\(\1,this\.transport\);await this\.request\(\{subtype:"set_model",model:\1\}\)\}/.exec(first.text);
  ok(!!f && count(first.text, 'subtype:"set_model",model:') === count(first.text, "__cdbCustomModels.modelGuard)"),
     "F: Query.setModel() calls modelGuard(model, this.transport) before the control request, and no other set_model request is left unguarded");
  if (f) {
    const t = first.text.lastIndexOf("{this.transport=", f.index);
    ok(t > 0 && !/(?:^|[^\w$])class[\s{]/.test(first.text.slice(t, f.index)), "F: setModel() is on the class that keeps this.transport (the Query)");
  }
  if (e) {
    const tail = first.text.slice(e.index, e.index + 8000);
    ok(new RegExp("new [\\w$]+\\(\\{abortController:[^;]*?[,{]env:" + e[1].replace(/\$/g, "\\$") + "[,}]").test(tail),
       "E: the transport is built from that copy (env:" + e[1] + ")");
    ok(/updateEnv\([\w$]+\)\{this\.options\.env\?Object\.assign\(this\.options\.env,/.test(first.text),
       "E: the transport keeps that copy as options.env (what sessionRouted() checks by identity)");
    // The predicate's consumers read the session env (or settings), never the copy:
    // its export is required by three chunks only, none of them the SDK's.
    const pred = /function ([\w$]+)\([\w$]+,[\w$]+\)\{let [\w$]+=new Map\(Object\.entries\([\w$]+\)\.map\(\(\[[\w$]+,[\w$]+\]\)=>\[[\w$]+\.toUpperCase\(\),[\w$]+\]\)\),[^;]*?;return!![\w$]+\.get\("ANTHROPIC_UNIX_SOCKET"\)/.exec(first.text);
    ok(!!pred, "census: upstream's own-endpoint predicate is still where the census found it");
    if (pred) {
      const partOf = (at) => { let n = 0, acc = 0; for (const p of out) { acc += p.text.length + (n ? marker(p.name).length : 0); if (at < acc) return p; n++; } return null; };
      const owner = partOf(pred.index);
      const sdkPart = partOf(e.index);
      const users = owner ? out.filter((p) => p.text.includes('require("./' + owner.name + '")')).map((p) => p.name) : [];
      ok(owner && sdkPart && owner !== sdkPart && !users.includes(sdkPart.name),
         "census: the predicate (" + (owner && owner.name) + ") is not used by the SDK chunk; its users: " + users.join(", "));
    }
  }

  // --- rejects -----------------------------------------------------------------
  const broken = {
    "SDK env copy reshaped": staged.replace(/([\w$]+)=([\w$]+)\?\{\.\.\.\2\}:\{\.\.\.process\.env\};/, "$1=$2??{...process.env};"),
    "transport no longer built from the copy": staged.replace(/(new [\w$]+\(\{abortController:[^;]*?[,{])env:([\w$]+)([,}])/, "$1env:{...$2}$3"),
    // env:I only in a LATER object, not in the transport's own argument.
    // env:I nested one level down (not an entry of the transport's argument).
    "env:I outside the transport's own argument": staged.replace(/(new [\w$]+\(\{abortController:[\w$]+,)([^;]*?[,{])env:([\w$]+)([,}])/, "$1zz:{env:$3},$2envX:$3$4"),
    "setModel reshaped": staged.replace('async setModel(e){await this.request({subtype:"set_model",model:e})}', 'async setModel(e){return this.request({subtype:"set_model",model:e})}'),
    "query() options parameter not found": staged.replace("{let{isSingleUserTurn:", "{let{isSingleUserTurnX:"),
    // F: a setModel that is not on the Query class (another class in between).
    "setModel not on the Query class": staged.replace('async setModel(e){await this.request({subtype:"set_model"', 'zz=class{};async setModel(e){await this.request({subtype:"set_model"')
  };
  // Idempotency asserts our end state AND that no pristine anchor is left.
  {
    const sdk = out.findIndex((p) => p.text.includes("globalThis.__cdbCustomModels.spawnEnv"));
    const pristineSdk = originals[sdk];
    const m = /([\w$]+)=([\w$]+)\?\{\.\.\.\2\}:\{\.\.\.process\.env\};\1\.CLAUDE_CODE_ENTRYPOINT\|\|="sdk-ts",\1\.CLAUDE_AGENT_SDK_VERSION\|\|="[^"]*"/.exec(pristineSdk);
    const extra = first.text + "\n;function zz(A){var I;" + (m ? m[0] : "MISSING") + ";}\n";
    const r = patch(extra);
    ok(!!m && r.status !== 0 && r.text === extra && /unpatched SDK env copies left/.test(r.out),
       "rejects: an already patched file with an extra pristine copy of the E anchor is not reported idempotent");
    // B, C and D: an already patched file with a pristine copy of the anchor left is not idempotent either.
    const bName = fwd ? fwd[2] : "SD";
    const leftovers = {
      "B (a second buildSessionEnv body)": first.text + "\n;async function " + bName + "(e,n,r){let x=await t.jv(r.sessionEnv,1)}\n",
      "C (an unrouted initialize field)": first.text + "\n;var qq={appendSystemPrompt:this.initConfig?.appendSystemPrompt};\n",
      "D (a configureSSHSpawn without the call)": first.text + "\n;class Qq{async configureSSHSpawn(e){return 1}}\n",
      // E: the idempotent branch checks that spawnEnv() gets query()'s own options.
      "E (spawnEnv handed another options object)": first.text.replace(/(\{\.\.\.process\.env\}),([\w$]+)\);/, "$1,zzOpts);")
    };
    for (const [name, text] of Object.entries(leftovers)) {
      const rr = patch(text);
      ok(text !== first.text && rr.status !== 0 && rr.text === text, "rejects on a patched file: " + name + " (exit " + rr.status + ")");
    }
    const extraF = first.text + '\n;class Zz{async setModel(e){await this.request({subtype:"set_model",model:e})}}\n';
    const rf = patch(extraF);
    ok(rf.status !== 0 && rf.text === extraF && /unguarded setModel\(\) left/.test(rf.out),
       "rejects: an already patched file with an extra unguarded setModel() is not reported idempotent");
  }
  for (const [name, text] of Object.entries(broken)) {
    const changedFixture = text !== staged;
    const r = changedFixture ? patch(text) : { status: 0, text };
    ok(changedFixture && r.status !== 0 && r.text === text, "rejects: " + name + " (exit != 0, file untouched)");
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
