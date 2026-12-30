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
    "[OK] custom models: modelGuard() guards Query.setModel() (1 match)",
    "[OK] custom models: spawnStart() called at the start of buildStartSdkOptions (1 match)",
    "[OK] custom models: sessionHost() hands over the session manager and its restart",
    "[OK] custom models: rcGate() guards the Remote Control transition before whyUnavailable() (1 match)",
    "[OK] custom models: turnEnded() called at the start of markIdleAndNotify() (1 match)",
    "[OK] custom models: turnResult() called at every top-level result of the session's own query (1 match)",
    "[OK] custom models: rcCommand() called at the start of handleRemoteControlCommand() (1 match)"]) {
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
  ok(count(second.out, "(idempotent)") === 12, "and reports the twelve sub-patches as already present: " + count(second.out, "(idempotent)"));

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
  const spliced = bodies.map((m) => first.text.slice(m.index, m.index + 1200)).filter((t) => /&&await globalThis\.__cdbCustomModels\.cliEnv\(([\w$]+)\.sessionEnv,([\w$]+),([\w$]+)\)/.test(t));
  const bSlice = spliced[0] || "";
  ok(spliced.length === 1 && /^async function /.test(spliced[0] || ""), "B: cliEnv() is AWAITED in exactly one (async) buildSessionEnv body " + (fwd ? fwd[2] : "?"));
  // B hands cliEnv() the body's SECOND parameter, which the body stamps as the
  // CLI's host session id: the key G's start request is recorded under.
  {
    const head = /^async function [\w$]+\([\w$]+,([\w$]+),/.exec(bSlice);
    const arg = /cliEnv\([\w$]+\.sessionEnv,([\w$]+),[\w$]+\)/.exec(bSlice);
    const bodyAt = first.text.indexOf(bSlice);
    const body = first.text.slice(bodyAt, bodyAt + 12000);
    const stamp = head ? new RegExp("[\\w$]+\\.CLAUDE_CODE_HOST_SESSION_ID=" + head[1].replace(/\$/g, "\\$") + "[,;)]").exec(body) : null;
    ok(!!head && !!arg && arg[1] === head[1] && !!stamp && body.slice(0, stamp.index).split("function ").length === 2,
       "B: cliEnv() gets the body's second parameter (" + (head && head[1]) + "), stamped there as CLAUDE_CODE_HOST_SESSION_ID");
  }
  // B passes the own-spawn flag (the body's third parameter), and upstream
  // calls it with !0 for the session's own spawn and !1 for a side chat.
  ok(/cliEnv\(([\w$]+)\.sessionEnv,([\w$]+),([\w$]+)\)/.test(bSlice) &&
     new RegExp("^async function [\\w$]+\\([\\w$]+,[\\w$]+,[\\w$]+," + (/cliEnv\([\w$]+\.sessionEnv,[\w$]+,([\w$]+)\)/.exec(bSlice) || [])[1] + "[,)]").test(bSlice) &&
     (first.text.match(/this\.deps\.buildSessionEnv\([\w$]+,[\w$]+,!0,/g) || []).length === 1 && /[^.\w$]this\.buildSessionEnv\([\w$]+,[\w$]+,!1,/.test(first.text),
     "B: cliEnv() also gets the body's third parameter, the own-spawn flag (!0 from the session's spawn, !1 from a side chat)");
  // B's forwarder head in both minifier spellings: `F((()=>({..})),...e)` up to
  // v20.3155.2, `F(()=>({..}),...e)` since v20.10192.0. The extract carries one;
  // the other is derived from it by shape and must apply the same way.
  {
    const fwdRe = /(buildSessionEnv\(\.\.\.([\w$]+)\)\{return [\w$]+\()(\(\(\)=>\(\{[^{}]*\}\)\)|\(\)=>\(\{[^{}]*\}\))(,\.\.\.\2\)\})/;
    const fm = fwdRe.exec(staged);
    const thunk = fm ? fm[3] : "";
    const wrapped = thunk.startsWith("((");
    const other = fm ? (wrapped ? thunk.slice(1, -1) : "(" + thunk + ")") : "";
    const variant = fm ? staged.replace(fwdRe, (_, a, _r, _t, d) => a + other + d) : staged;
    const rv = fm ? patch(variant) : { status: -1, out: "" };
    ok(!!fm && variant !== staged && rv.status === 0 && rv.out.includes("[OK] custom models: cliEnv() spliced"),
       "B: the forwarder's other thunk spelling applies too (extract: " + (fm ? (wrapped ? "`(()=>({..}))`" : "`()=>({..})`") : "no forwarder") + ")");
  }
  // H, I and J do not depend on minifier names: other names still apply.
  {
    // The logger of the restart's log line (t.ghn up to v19.9903.1, t.LCn in v19.28495.1).
    const logger = (/\.([\w$]+)\.info\(`\[CCD\] Restarting session/.exec(staged) || [])[1] || "ghn";
    const renamed = staged.split("." + logger + ".info(").join(".zqx.info(").replace("startSession:(...e)=>this.startSession(...e),warmSession:", "startSession:(...q)=>this.startSession(...q),warmSession:");
    const rr = patch(renamed);
    ok(renamed !== staged && rr.status === 0 && /\[OK\] custom models: sessionHost\(\) hands over/.test(rr.out),
       "H: applies with other minifier names (logger, arrow parameter) (exit " + rr.status + ")");
  }
  // G: the start request reaches the module first in buildStartSdkOptions, and
  // its reads are where the route decision expects them.
  {
    // 10 mentions up to v19.9903.1; v19.28495.1 adds a deps forwarder
    // (buildStartSdkOptions:(...e)=>this.buildStartSdkOptions(...e)) and the
    // warm path calls this.deps.buildStartSdkOptions(..) through it: 12.
    // v19.56994.1 passes it on through one shared deps object less: 11.
    ok(count(staged, "async buildStartSdkOptions(") === 1 && [10, 11, 12].includes(count(staged, "buildStartSdkOptions")),
       "census: exactly one buildStartSdkOptions definition in the pristine extract (" + count(staged, "buildStartSdkOptions") + " mentions)");
    const g = /async buildStartSdkOptions\(([\w$]+)\)\{\(\(globalThis\.__cdbCustomModels&&globalThis\.__cdbCustomModels\.spawnStart\)\|\|function\(\)\{\}\)\(\1\);let\{sessionId:[\w$]+,options:([\w$]+),existingSession:[\w$]+,/.exec(first.text);
    ok(!!g && count(first.text, "globalThis.__cdbCustomModels.spawnStart)") === 1,
       "G: spawnStart(request) is the first statement of buildStartSdkOptions, exactly once");
    if (g) {
      const body = first.text.slice(g.index, g.index + 30000);
      const q = (n) => n.replace(/\$/g, "\\$");
      ok(new RegExp("[^\\w$]" + q(g[1]) + "\\.remoteControlSpawn[^\\w$]").test(body) && new RegExp("[^\\w$]" + q(g[1]) + "\\.heldFirstStart[^\\w$]").test(body) &&
         new RegExp("[^\\w$]" + q(g[2]) + "\\.remoteControlDescendant[^\\w$]").test(body),
         "G: the method itself reads request.remoteControlSpawn, request.heldFirstStart and options.remoteControlDescendant");
      ok(/remoteControlAtStart===void 0\|\|[\w$]+\.violinBow===!0/.test(first.text) && count(first.text, "remoteControlStartChoice:!0") === 1,
         "census: the start choice still maps remoteControlAtStart to remoteControlStartChoice (what rule 4 reads)");
    }
  }
  ok(!/ANTHROPIC_UNIX_SOCKET|_CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL/.test(bSlice.slice(0, bSlice.indexOf(".sessionEnv)") + 20)),
     "B: the splice itself names none of the gateway's variables");

  // --- census: routeHeldBack and the other readers see the env B built -------
  // routeHeldBack evaluates the session env variable (Jn), and the SDK
  // options carry that same variable as env:Jn; the SDK copies it in query().
  const held = /routeHeldBack:([\w$]+)\.[\w$]+\(([\w$]+),\{thirdParty:/.exec(first.text);
  ok(!!held, "census: routeHeldBack still evaluates a session env variable" + (held ? " (" + held[2] + ")" : " - MOVED, re-audit the splice"));
  if (held) {
    const jn = held[2].replace(/\$/g, "\\$");
    const after = first.text.slice(held.index, held.index + 6000);
    ok(new RegExp("includePartialMessages:!0,(?:\\.\\.\\.[^{}]{1,80}\\{[^{}]{1,60}\\{[^{}]{1,120}\\}\\},)?env:" + jn + "[,}]").test(after),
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
  const e = /([\w$]+)=\(\(globalThis\.__cdbCustomModels&&globalThis\.__cdbCustomModels\.spawnEnv\)\|\|function\(x\)\{return x\}\)\(([\w$]+)\?\{\.\.\.\2\}:\{\.\.\.process\.env\},([\w$]+)\)(?:,[\w$]+=[^;{}]*)?;\1\.CLAUDE_CODE_ENTRYPOINT\|\|="sdk-ts"/.exec(first.text);
  ok(!!e && count(first.text, "globalThis.__cdbCustomModels.spawnEnv") === 1, "E: spawnEnv() wraps exactly one fresh copy ({...options.env}) in query()");
  if (e) {
    // The second argument is query()'s options (model, fallbackModel): its own
    // options parameter, or (SDK 0.3.352, v19.39161.1) the snapshot query()
    // takes of it first, `let{isSingleUserTurn:..}=t,o=Qv(e),{systemPrompt:..}=o??{},`.
    const head = first.text.lastIndexOf("{let{isSingleUserTurn:", e.index);
    const sig = /function [\w$]+\(([\w$]+),[\w$]+\)$/.exec(first.text.slice(Math.max(0, head - 40), head));
    const body = first.text.slice(head, e.index);
    const snap = /^\{let\{isSingleUserTurn:[^{}]*\}=[\w$]+,([\w$]+)=[\w$]+\(([\w$]+)\),\{systemPrompt:/.exec(body);
    const optsName = sig && (snap && snap[2] === sig[1] ? snap[1] : sig[1]);
    ok(!!sig && optsName === e[3] && body.split("function ").length === 1 &&
       new RegExp("\\{systemPrompt:[^{}]*\\}=" + e[3].replace(/\$/g, "\\$") + "\\?\\?\\{\\},").test(body),
       "E: spawnEnv() gets query()'s options (" + e[3] + (snap ? ", the snapshot of " + sig[1] : "") + "), the object model and fallbackModel come from");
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
    // its export is required by a few chunks only, none of them the SDK's.
    // Until v19.56994.1 one function (env, options) returned the boolean; since
    // v20.3155.1 a function (env) returns {goesElsewhere:!!..., clouds, isOn, values}
    // and the exported predicates read that.
    const pred = /function ([\w$]+)\([\w$]+(?:,[\w$]+)?\)\{let [\w$]+=new Map\(Object\.entries\([\w$]+\)\.map\(\(\[[\w$]+,[\w$]+\]\)=>\[[\w$]+\.toUpperCase\(\),[\w$]+\]\)\),[^;]*?;return(?:\{goesElsewhere:)?!![\w$]+\.get\("ANTHROPIC_UNIX_SOCKET"\)/.exec(first.text);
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
    // v19.28495.1: the copy is followed by `,at=k?.CLAUDE_CODE_ENTRYPOINT===..` in the same `let`.
    "SDK env copy reshaped": staged.replace(/([\w$]+)=([\w$]+)\?\{\.\.\.\2\}:\{\.\.\.process\.env\}([,;])/, "$1=$2??{...process.env}$3"),
    "transport no longer built from the copy": staged.replace(/(new [\w$]+\(\{abortController:[^;]*?[,{])env:([\w$]+)([,}])/, "$1env:{...$2}$3"),
    // env:I only in a LATER object, not in the transport's own argument.
    // env:I nested one level down (not an entry of the transport's argument).
    "env:I outside the transport's own argument": staged.replace(/(new [\w$]+\(\{abortController:[\w$]+,)([^;]*?[,{])env:([\w$]+)([,}])/, "$1zz:{env:$3},$2envX:$3$4"),
    "setModel reshaped": staged.replace('async setModel(e){await this.request({subtype:"set_model",model:e})}', 'async setModel(e){return this.request({subtype:"set_model",model:e})}'),
    "query() options parameter not found": staged.replace("{let{isSingleUserTurn:", "{let{isSingleUserTurnX:"),
    // F: a setModel that is not on the Query class (another class in between).
    "setModel not on the Query class": staged.replace('async setModel(e){await this.request({subtype:"set_model"', 'zz=class{};async setModel(e){await this.request({subtype:"set_model"'),
    // B: the second parameter is no longer the session id.
    "B: the host session id stamp names another parameter": staged.replace(/\.CLAUDE_CODE_HOST_SESSION_ID=([\w$]+),/, ".CLAUDE_CODE_HOST_SESSION_ID=zzOther,"),
    // G: the start method is gone, doubled, or no longer reads what the route decision reads.
    "G: buildStartSdkOptions renamed": staged.replace("async buildStartSdkOptions(", "async buildStartSdkOptionsX("),
    "G: buildStartSdkOptions defined twice": staged + "\n;class Zg{async buildStartSdkOptions(e){let{sessionId:n,options:i,existingSession:a,b:o}=e;return e.remoteControlSpawn??e.heldFirstStart??i.remoteControlDescendant}}\n",
    "G: the request no longer carries heldFirstStart": staged.split(".heldFirstStart").join(".heldFirstStartX"),
    // H: the restart function or the constructor site moved.
    "H: the restart no longer stops the session's shells": staged.replace(/(\.stopSession\([\w$]+,[\w$]+,)\{stopsShells:!0\}/, "$1{stopsShells:!1}"),
    "H: the constructor site is gone": staged.replace("this.sessionLifecycle=new ", "this.sessionLifecycleX=new "),
    "H: the restart's name is also passed around": staged.replace(/(async function ([\w$]+)\(e,n,r,i\)\{let\{sessionId:a\}=r;if\(r\.query)/, "var zzKeep=$2;$1"),
    // I: the transition's check moved, or the options name is shadowed at its top.
    "I: whyUnavailable() moved out of the transition": staged.replace(/let ([\w$]+)=this\.whyUnavailable\((e,[\w$]+,[\w$]+)\);if/, "let $1=this.whyUnavailableX($2);if"),
    "I: the options parameter is shadowed at the site": staged.replace(/(let ([\w$]+)=this\.whyUnavailable\(e,[\w$]+,[\w$]+\);if)/, "let n=0;$1"),
    // J: the turn's end moved.
    "J: markIdleAndNotify() renamed": staged.replace("markIdleAndNotify(e){", "markIdleAndNotifyX(e){"),
    // K: the result path no longer calls it, or calls it a second time.
    "K: raiseOwedLapseNotice() no longer called after a successful result": staged.replace("||this.deps.remoteControlLifecycle().raiseOwedLapseNotice(i)", "||this.deps.remoteControlLifecycle().raiseOwedLapseNoticeX(i)"),
    "L: handleRemoteControlCommand() reshaped": staged.replace(/async handleRemoteControlCommand\(e,n\)\{if\(/, "async handleRemoteControlCommand(e,n){if(0||"),
    "K: the result handler no longer runs before the Remote Control step": staged.replace(".turnResultHandler().handleResultMessage(", ".turnResultHandlerX().handleResultMessage("),
    "K: raiseOwedLapseNotice() called elsewhere too": staged + "\n;class Zk{q(e){this.deps.remoteControlLifecycle().raiseOwedLapseNotice(e)}}\n",
    // B: a third caller of buildSessionEnv (which flag would it pass?).
    "B: a third caller of buildSessionEnv": staged + "\n;class Zb{async q(n,c){await this.deps.buildSessionEnv(n,c,!0,{})}}\n"
  };
  // Idempotency asserts our end state AND that no pristine anchor is left.
  {
    const sdk = out.findIndex((p) => p.text.includes("globalThis.__cdbCustomModels.spawnEnv"));
    const pristineSdk = originals[sdk];
    const m = /([\w$]+)=([\w$]+)\?\{\.\.\.\2\}:\{\.\.\.process\.env\}(?:,[\w$]+=[^;{}]*)?;\1\.CLAUDE_CODE_ENTRYPOINT\|\|="sdk-ts",\1\.CLAUDE_AGENT_SDK_VERSION\|\|="[^"]*"/.exec(pristineSdk);
    const extra = first.text + "\n;function zz(A){var I;" + (m ? m[0] : "MISSING") + ";}\n";
    const r = patch(extra);
    ok(!!m && r.status !== 0 && r.text === extra && /unpatched SDK env copies left/.test(r.out),
       "rejects: an already patched file with an extra pristine copy of the E anchor is not reported idempotent");
    // B, C and D: an already patched file with a pristine copy of the anchor left is not idempotent either.
    const bName = fwd ? fwd[2] : "SD";
    const leftovers = {
      "B (a second buildSessionEnv body)": first.text + "\n;async function " + bName + "(e,n,r,i){let x=await t.jv(r.sessionEnv,1)}\n",
      "C (an unrouted initialize field)": first.text + "\n;var qq={appendSystemPrompt:this.initConfig?.appendSystemPrompt};\n",
      "D (a configureSSHSpawn without the call)": first.text + "\n;class Qq{async configureSSHSpawn(e){return 1}}\n",
      // E: the idempotent branch checks that spawnEnv() gets query()'s own options.
      "E (spawnEnv handed another options object)": first.text.replace(/(\{\.\.\.process\.env\}),([\w$]+)\)([,;])/, "$1,zzOpts)$3")
    };
    for (const [name, text] of Object.entries(leftovers)) {
      const rr = patch(text);
      ok(text !== first.text && rr.status !== 0 && rr.text === text, "rejects on a patched file: " + name + " (exit " + rr.status + ")");
    }
    const extraG = first.text + "\n;class Zg{async buildStartSdkOptions(e){let{sessionId:n,options:i,existingSession:a,b:o}=e;return e.remoteControlSpawn??e.heldFirstStart??i.remoteControlDescendant}}\n";
    const rg = patch(extraG);
    ok(rg.status !== 0 && rg.text === extraG && /buildStartSdkOptions without it left/.test(rg.out),
       "rejects: an already patched file with an extra buildStartSdkOptions without spawnStart() is not reported idempotent");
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
  // --- rc-switchover, driven through upstream's own patched code ---------------
  // The Remote Control lifecycle's handleRemoteControlCommand -> gate ->
  // applyRemoteControlTransition (with sub-patch I), its internal
  // toggleRemoteControl, the manager's markIdleAndNotify (J) and upstream's
  // restart Sg, all taken from the patched (and the pristine) chunk and run
  // against the real js/custom_models_main.js. Everything around them
  // (upstream's helpers, the manager, the CLI) is a recording fake.
  {
    const vm = (await import("node:vm")).default;
    const Module = (await import("node:module")).default;
    const req = Module.createRequire(import.meta.url);
    const chunkName = (parts) => parts.find((p) => p.text.includes("async applyRemoteControlTransition("));
    const patchedChunk = chunkName(out);
    const pristineChunk = chunkName(split(staged));
    const skipStr = (s, i) => { const q = s[i]; i++; while (i < s.length && s[i] !== q) { if (s[i] === "\\") i++; i++; } return i; };
    const blockEnd = (s, open) => { let depth = 0; for (let i = open; i < s.length; i++) { const c = s[i]; if (c === '"' || c === "'" || c === "`") { i = skipStr(s, i); continue; } if ("([{".includes(c)) depth++; else if (")]}".includes(c)) { depth--; if (depth === 0) return i; } } return -1; };
    const method = (s, head) => { const at = s.indexOf(head); if (at < 0 || s.indexOf(head, at + 1) >= 0) return null; const pe = blockEnd(s, s.indexOf("(", at)); const b = s.indexOf("{", pe); return s.slice(at, blockEnd(s, b) + 1); };
    // The lifecycle's toggleRemoteControl (not LocalSessions' IPC method of the
    // same name), by shape: its parameter names move (v19.28495.1 `(e,t,n){let r=`,
    // v19.39161.1 `(e,n,r){let i=`).
    const toggleHead = ((patchedChunk ? patchedChunk.text : "").match(/async toggleRemoteControl\(e,[\w$]+,[\w$]+\)\{let [\w$]+=this\.deps\.getSession\(e\)/) || [])[0] || "\u0000no toggleRemoteControl";
    const LIFECYCLE = ["async applyRemoteControlTransition(", "async gateAndRunRemoteControlTransition(", "async handleRemoteControlCommand(",
      toggleHead, "async maybeAutoEnableRemoteControl(", "raiseOwedLapseNotice(e){"];
    const restartName = (/async function ([\w$]+)\(e,n,r,i\)\{let\{sessionId:a\}=r;if\(r\.query&&/.exec(patchedChunk ? patchedChunk.text : "") || [])[1];
    // Upstream's helpers whose answer steers the path, found by shape in the
    // chunk: role -> the name the code calls (v19.9903.1: t.chn, t.a5, t.U8t,
    // t.iit, K.Tr, oP, xM, Ft.*, Di.r, Di.E, t.e7t, CM, VM, t.Orn, t.Prn).
    const answerNames = {};
    if (patchedChunk) {
      // Searched in the code the rig runs only (the lifecycle methods, the
      // manager's markIdleAndNotify and the restart), not the whole chunk.
      const T = [...LIFECYCLE, "markIdleAndNotify(e){", restartName ? "async function " + restartName + "(" : "\u0000"]
        .map((h) => method(patchedChunk.text, h) || "").join("\n");
      const N = "([\\w$]+(?:\\.[\\w$]+)?)";
      const shapes = [
        [["connectedNow", "timedCall"], "performance\\.now\\(\\)\\+[\\w$]+,[\\w$]+=\\(\\)=>(?:[\\w$]+&&){1,2}!" + N + "\\(\\)\\?[\\w$]+\\([\\w$]+,[\\w$]+,[\\w$]+\\):" + N + "\\("],
        [["sleep"], "await Promise\\.race\\(\\[[\\w$]+," + N + "\\(100\\)\\]\\)"],
        [["checkToggle"], "try\\{" + N + "\\(\"remote_control_toggle\"\\)"],
        [["coverage"], "if\\(" + N + "\\([\\w$]+\\(e\\)\\)!==\"covered\"\\)"],
        [["lapseCaptions"], "\\)\\?" + N + "\\[[\\w$]+\\]:void 0;if\\([\\w$]+\\)return [\\w$]+\\|\\|this\\.deps\\.emitTranscriptCaption"],
        [["stopLines"], "let [\\w$]+=" + N + "\\[[\\w$]+\\?\"retry\":\"process_stopped\"\\]"],
        // Up to v19.39161.7 `await Ft.thisComputersRemoteControlBan()`; the name is minified since.
        [["ban"], "if\\(![\\w$]+\\|\\|\\([\\w$]+=await " + N + "\\(\\),![\\w$]+\\(\\)\\)\\)break"],
        [["sessionUrl"], "let [\\w$]+=" + N + "\\([\\w$]+\\?\\.session_url\\);if\\(!"],
        [["bridgeProcess"], "[\\w$]+&&[\\w$]+\\?" + N + "\\(e\\):void 0;[\\w$]+&&e\\.remoteControlProcess"],
        [["signedIn"], "e\\.remoteControlAwaitsSignIn!==void 0&&" + N + "\\(\\)&&"],
        [["sessionLive"], "this\\.deps\\.getSession\\(e\\.sessionId\\)!==e\\)\\|\\|!" + N + "\\(e\\)\\)return\"not_run\""],
        [["explicitStart", "userReconnect", "autoResolver"], "await\\([\\w$]+\\?" + N + "\\(\\):[\\w$]+\\?" + N + "\\(\\):" + N + "\\(e,[\\w$]+\\)\\)\\.catch"],
        [["errRow", "errText"], "let [\\w$]+=" + N + "\\(" + N + "\\([\\w$]+ instanceof Error\\?"]
      ];
      for (const [roles, rx] of shapes) {
        const m = new RegExp(rx).exec(T);
        roles.forEach((role, k) => { answerNames[role] = m ? m[k + 1] : "missing:" + role; });
      }
    }
    const missingAnswers = Object.values(answerNames).filter((n) => /^missing:/.test(n));
    ok(patchedChunk && missingAnswers.length === 0, "rc: every upstream helper the rig answers is found by shape: " + JSON.stringify(answerNames));
    // The lifecycle's "unavailable" answer helper (yP up to v19.9903.1, DN in v19.28495.1).
    const unavailName = (/function ([\w$]+)\(e\)\{return\{ok:!1,error:e,reason:"unavailable",/.exec(patchedChunk ? patchedChunk.text : "") || [])[1];
    // A function of the module, or one that answers "missing" (HEAD has none).
    const fnOf = (api, name) => (api && typeof api[name] === "function" ? api[name] : () => "missing");
    const KEYWORDS = new Set(("break case catch class const continue debugger default delete do else export extends finally for function if import in instanceof " +
      "new return super switch this throw try typeof var void while with yield let static enum await implements package protected interface private public " +
      "null true false undefined arguments eval async of").split(" "));
    // The lifecycle class and the manager's methods of one chunk, evaluated in
    // the module's context, every free name a recording stub.
    function build(chunkText, ctx, stub) {
      const m = LIFECYCLE.map((h) => method(chunkText, h));
      const idle = method(chunkText, "markIdleAndNotify(e){");
      const sg = restartName && method(chunkText, "async function " + restartName + "(");
      const yP = unavailName && method(chunkText, "function " + unavailName + "(");
      if (m.some((x) => !x) || !idle || !sg || !yP) return null;
      const all = m.join("\n") + idle + sg + yP;
      const ids = new Set();
      // Words inside string literals are stubbed too (harmless): stripping
      // quotes is not safe once an apostrophe sits in a template literal
      // (v19.28495.1: `this session's account`), it swallowed real names.
      for (const t of all.matchAll(/(?<![\w$.])(?<!\?\.)[A-Za-z_$][\w$]*/g)) {
        if (!KEYWORDS.has(t[0]) && !(t[0] in globalThis) && t[0] !== unavailName && t[0] !== restartName) ids.add(t[0]);
      }
      const src = "(function(stub){" + [...ids].map((n) => "var " + n + "=stub(" + JSON.stringify(n) + ");").join("") +
        sg + yP + "class Lifecycle{constructor(deps){this.deps=deps}" + m.join("") + "}" +
        "class ManagerMethods{" + idle + "}" +
        "return {Lifecycle, idle: ManagerMethods.prototype.markIdleAndNotify, restart: " + restartName + "};})";
      const code = vm.runInContext(src, ctx)(stub);
      // The stream's result path as patched: our call (sub-patch K) and
      // upstream's success-only Remote Control step after it.
      const rx = /(?:[\w$]+\.type==="result"&&![\w$]+\.parent_tool_use_id&&![\w$]+\([\w$]+\)&&[\w$]+\.query===[\w$]+&&\(\(globalThis\.__cdbCustomModels&&globalThis\.__cdbCustomModels\.turnResult\)\|\|function\(\)\{\}\)\([\w$]+\),)?([\w$]+)\.type!=="result"\|\|[\w$]+\.subtype!=="success"\|\|[\w$]+\.is_error\|\|[\w$]+\.parent_tool_use_id\|\|([\w$]+)\([\w$]+\)\|\|([\w$]+)\.isRunning\|\|[\w$]+\.query!==([\w$]+)\|\|this\.deps\.remoteControlLifecycle\(\)\.raiseOwedLapseNotice\([\w$]+\)/.exec(chunkText);
      code.resultPath = rx ? vm.runInContext("(function(" + [rx[1], rx[3], rx[4], rx[2]].join(",") + "){return " + rx[0] + "})", ctx) : null;
      return code;
    }
    // A stub: callable, every property another stub, recorded when called.
    // Upstream's helpers whose answer steers the path get one here.
    function stubFactory(calls) {
      // Upstream's helpers by role; their minified names are read from the
      // chunk (answerNames), so the rig follows a re-minify.
      const ROLE = {
        timedCall: (p) => p, connectedNow: () => true, sleep: () => new Promise((r) => setTimeout(r, 2)), checkToggle: () => undefined,
        coverage: () => "covered", lapseCaptions: {}, stopLines: {}, ban: () => Promise.resolve("none"),
        sessionUrl: (u) => u, bridgeProcess: () => undefined, signedIn: () => true, sessionLive: () => true,
        autoResolver: () => Promise.resolve({ enable: true, source: "explicit_pref" }),
        explicitStart: () => Promise.resolve({ enable: true, source: "user_intent" }),
        userReconnect: () => Promise.resolve({ enable: true, source: "user_intent" }), errText: (m) => m, errRow: (m) => m
      };
      const ANSWERS = {};
      for (const [role, name] of Object.entries(answerNames)) ANSWERS[name] = ROLE[role];
      const make = (path) => {
        if (path in ANSWERS && typeof ANSWERS[path] !== "function") return ANSWERS[path];
        const fn = function () {};
        return new Proxy(fn, {
          get: (_t, k) => (typeof k === "symbol" || k === "then" || k === "prototype") ? undefined
            : k === "valueOf" ? () => 0 : k === "toString" ? () => "stub:" + path : make(path + "." + String(k)),
          apply: (_t, _th, args) => { calls.push(path); return path in ANSWERS ? ANSWERS[path](...args) : undefined; },
          construct: () => make(path + "()")
        });
      };
      return make;
    }
    const ROOT_JS = (f) => fs.readFileSync(path.join(root, "js", f), "utf8");
    const homes = [];
    // The real module in a context of its own: electron shimmed, a fake
    // forwarder that listens, the profile `dir`.
    function loadModule(dir, platform, env) {
      const home = fs.mkdtempSync(path.join("/tmp", "cdb-rc-home-"));
      homes.push(home);
      const diag = [];
      const electron = { app: { getPath: () => dir, on: () => {}, whenReady: () => Promise.resolve() }, ipcMain: { handle: () => {} } };
      const osMod = Object.assign({}, os, { homedir: () => home, tmpdir: () => "/tmp" });
      const gws = [];
      const sandbox = { require: (m) => m === "electron" ? electron : m === "os" ? osMod : req(m), console, setTimeout, clearTimeout, Buffer, URL, Promise, performance,
        process: { platform: platform || "linux", env: env || {}, pid: process.pid, getuid: () => process.getuid() }, __cdbDiag: (l) => diag.push(l) };
      sandbox.globalThis = sandbox;
      sandbox.__cdbCmGateway = Object.freeze({ create: (o) => {
        const rec = { listening: false, tcp: o.transport ? o.transport === "tcp" : o.platform === "win32" };
        gws.push(rec);
        return { start: () => { rec.listening = true; return Promise.resolve(); }, stop: () => Promise.resolve(),
          state: () => ({ listening: rec.listening, error: null }),
          env: () => !rec.listening ? {} : rec.tcp ? { ANTHROPIC_BASE_URL: "http://127.0.0.1:4555/s", _CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL: "1" }
            : { ANTHROPIC_UNIX_SOCKET: path.join(o.socketDir || "/tmp", "gw-0123456789ab.sock"), ANTHROPIC_BASE_URL: "http://cm-gateway.invalid", _CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL: "1" },
          noProxy: () => rec.tcp ? "127.0.0.1" : "" };
      } });
      const ctx = vm.createContext(sandbox);
      vm.runInContext(ROOT_JS("sender_guard.js"), ctx);
      vm.runInContext(ROOT_JS("custom_models_main.js"), ctx);
      return { api: sandbox.__cdbCustomModels, ctx, diag };
    }
    function profile(opts) {
      const dir = fs.mkdtempSync(path.join("/tmp", "cdb-rc-prof-"));
      homes.push(dir);
      fs.writeFileSync(path.join(dir, "claude-desktop-extra.json"), JSON.stringify({ customModels: Object.assign({ enabled: opts.on !== false,
        providers: [{ id: "deepseek", baseUrl: "https://api.deepseek.com/anthropic", apiKey: "sk-test-1234567890",
          models: [{ id: "deepseek-flash", name: "DeepSeek Flash" }] }] }, opts.prefer ? { preferRemoteControl: true } : {}) }));
      return dir;
    }
    const BASE = { PATH: "/usr/bin", ANTHROPIC_BASE_URL: "https://api.anthropic.com" };
    // One rig: the module, the patched (or pristine) upstream code, a session
    // on a routed process, a manager whose warmSession spawns through the
    // module's real B/G/E (so rule 2 decides the new process).
    async function rig(opts) {
      opts = opts || {};
      const dir = profile(opts);
      const { api, ctx, diag } = loadModule(dir, opts.platform, opts.env);
      const calls = [];
      const stub = stubFactory(calls);
      const code = build((opts.pristine ? pristineChunk : patchedChunk).text, ctx, stub);
      if (!code) return null;
      const log = { enable: [], notices: [], userLines: [], captions: [], restarts: 0, stops: 0, warms: 0, questions: 0, rearms: 0, notes: [], updates: 0 };
      const spawnQuery = async (id, model, extra) => {
        if (extra && extra.beforeSpawn) extra.beforeSpawn();
        fnOf(api, "spawnStart")({ sessionId: id, options: {}, existingSession: sessions.get(id) });
        const b = await api.cliEnv(BASE, id, true);
        const env = api.spawnEnv(Object.assign({}, BASE, b), { model });
        return { transport: { options: { env } }, env,
          enableRemoteControl: (on) => { log.enable.push({ on, env }); return Promise.resolve(on ? { session_url: "https://claude.ai/code/session_rc" } : {}); },
          initializationResult: () => Promise.resolve({}), close: () => {} };
      };
      const sessions = new Map();
      // agentRun: what upstream's hasAgentRunInProgress() reads (pendingCycle
      // and the CLI's turn boundary) - measured live: still true when the
      // session is marked idle and in the microtask after, false only once the
      // CLI's result has been handled.
      const s = { sessionId: "local_rc_1", model: opts.model || "claude-opus-5", isRunning: !!opts.running, agentRun: !!opts.running, backend: { kind: "local" },
        cwd: "/tmp", messageBuffer: [] };
      sessions.set(s.sessionId, s);
      s.query = await spawnQuery(s.sessionId, s.model);
      // The wish arrives after the process started (as when the user asks
      // for Remote Control in a running session).
      Object.assign(s, opts.record || {});
      const deps = new Proxy({
        getSession: (id) => sessions.get(id), parkedHas: () => false, currentAccountId: () => "acct",
        emitSyntheticUserMessage: (_s, t) => log.userLines.push(t),
        emitSyntheticAssistantMessage: (_s, t) => log.notices.push(t),
        emitTranscriptCaption: (_s, t) => log.captions.push(t),
        sessionAnnouncer: { emitSessionUpdated: () => { log.updates++; } }, sessionTable: { saveSession: () => {}, saveSessionNow: () => {} },
        persistence: () => ({}), remoteControlBindingsFindSessionBoundTo: () => undefined, remoteControlBindingsFindOtherBridgeCarrier: () => undefined,
        disclaimedTccKindOk: () => true
      }, { get: (t, k) => k in t ? t[k] : (typeof k === "symbol" ? undefined : stub("deps." + String(k))) });
      const lifecycle = new Proxy(new code.Lifecycle(deps), { get: (t, k, r) => k in t ? Reflect.get(t, k, r)
        : (typeof k === "symbol" ? undefined : stub("this." + String(k))) });
      const mgr = new Proxy({
        sessions,
        canRestartForModelNow: (x) => !x.isRunning && !x.agentRun,
        rearmCrashLoopGuard: () => { log.rearms++; },
        sessionClearing: { emitSyntheticAssistantMessage: (_s, t) => log.notes.push(t) },
        stopSession: async (id, why, o) => { log.stops++; log.stopWhy = why; log.stopOpts = o; const x = sessions.get(id); if (x) x.query = null; },
        warmSession: async (id) => {
          log.warms++;
          if (opts.onWarm) await opts.onWarm({ api, lifecycle, s, log });
          if (opts.warmThrows) throw new Error("spawn failed: EACCES from the CLI");
          if (opts.warmDelayMs) await new Promise((res) => setTimeout(res, opts.warmDelayMs));
          const x = sessions.get(id);
          x.query = await spawnQuery(id, x.model, { beforeSpawn: opts.warmRouted ? () => fnOf(api, "setSwitchoverPending")(id, false) : null });
        },
        toggleRemoteControl: (id, on, o) => lifecycle.toggleRemoteControl(id, on, o),
        markIdleAndNotify: code.idle
      }, { get: (t, k) => k in t ? t[k] : (typeof k === "symbol" ? undefined : stub("mgr." + String(k))) });
      const restart = (...a) => { log.restarts++; return code.restart(...a); };
      if (api.sessionHost && !opts.noHost) api.sessionHost(mgr, restart);
      // What the app's own UI toggle does once the user said yes (the
      // question itself runs before, in the IPC handler).
      const toggle = (on) => lifecycle.toggleRemoteControl(s.sessionId, on, { inThisApp: true });
      const pass = (o) => lifecycle.handleRemoteControlCommand(s, o);
      const pause = async () => { for (let i = 0; i < 40; i++) await new Promise((r) => setTimeout(r, 2)); };
      // The two events of a turn's end, as upstream runs them: the session
      // marked idle (markIdleAndNotify), and the CLI's result handled (cycle
      // closed, boundary reached), after which the result path calls
      // raiseOwedLapseNotice() for a session no longer running.
      const idle = async () => { s.isRunning = false; mgr.markIdleAndNotify(s); await pause(); };
      // The result runs through the patched result path (any subtype).
      const result = async (msg) => {
        s.agentRun = false;
        code.resultPath.call({ deps: { remoteControlLifecycle: () => lifecycle } }, Object.assign({ type: "result", subtype: "success", is_error: false }, msg), s, s.query, () => false);
        await pause();
      };
      // Measured order: idle first, the result about 250 ms later.
      const turnEnd = async (order) => {
        if (order === "result-first") { await result(); await idle(); } else { await idle(); await result(); }
      };
      const resultPathCall = (sess) => code.resultPath.call({ deps: { remoteControlLifecycle: () => lifecycle } }, { type: "result", subtype: "success", is_error: false }, sess, sess.query, () => false);
      return { dir, api, diag, calls, log, s, sessions, spawnQuery, mgr, lifecycle, toggle, pass, turnEnd, idle, result, resultPathCall, routed: (q) => !!q && q.env && "ANTHROPIC_BASE_URL" in q.env && q.env.ANTHROPIC_BASE_URL !== "https://api.anthropic.com" };
    }
    const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 2)); };
    const NOTICE_ON = "Remote Control is on. This session was restarted without custom models: custom models and custom sub-agents are not available in it while Remote Control is on. Background shell commands of this session were stopped.";
    const NOTICE_LATER = "Remote Control turns on when this turn has ended. The session then restarts without custom models.";
    const direct = (q) => !!q && !("ANTHROPIC_UNIX_SOCKET" in q.env) && q.env.ANTHROPIC_BASE_URL === "https://api.anthropic.com" && !("_CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL" in q.env);

    const r0 = await rig({});
    ok(!!r0, "rc: the patched lifecycle, markIdleAndNotify and restart " + restartName + " build from the patched chunk");
    if (r0) {
      ok(r0.routed(r0.s.query), "rc: setup - the session's process is routed (spawned through the module's B, G and E)");
      // Idle switchover through the user's toggle.
      const res = await r0.toggle(true);
      await settle();
      ok(res && res.ok === true && r0.log.restarts === 1 && r0.log.stops === 1 && r0.log.warms === 1 && r0.log.stopOpts && r0.log.stopOpts.stopsShells === true,
         "rc idle: the toggle restarts the session once through upstream's restart (stop with shells, warm): " + JSON.stringify({ ok: res && res.ok, restarts: r0.log.restarts }));
      ok(r0.log.enable.length === 1 && r0.log.enable[0].on === true && direct(r0.s.query) && r0.log.enable[0].env === r0.s.query.env,
         "rc idle: the request goes to the NEW process, which is direct");
      ok(r0.log.notices.filter((t) => t === NOTICE_ON).length === 1 && r0.log.userLines.length === 0,
         "rc idle: one success notice in the transcript, no '/remote-control' line");
      ok(fnOf(r0.api, "switchoverPending")(r0.s.sessionId) === false && r0.s.remoteControlUserEnabled === true,
         "rc idle: the pending flag is gone, upstream recorded the user's wish");
      ok(r0.log.stopWhy === "model_restart", "rc idle: the restart is upstream's model restart path (reason model_restart): " + r0.log.stopWhy);
      ok(r0.diag.some((l) => /\[custom-models\] rc: Remote Control on for local_rc_1 \(user pass\)/.test(l)), "rc idle: the hook logs one line on entry");
    }

    // A running turn: deferred, then switched at the turn's end without a second question.
    {
      const r = await rig({ running: true });
      const res = await r.toggle(true);
      ok(res && res.ok === true && res.error === undefined && r.log.restarts === 0 && r.log.enable.length === 0,
         "rc busy: the toggle answers ok (no failure toast) and nothing is restarted or sent yet: " + JSON.stringify(res));
      ok(r.log.captions.length === 1 && r.log.captions[0] === NOTICE_LATER && r.log.notices.length === 0,
         "rc busy: one caption (upstream's channel for its own Remote Control lines) - Remote Control turns on when this turn has ended");
      await r.idle();
      ok(r.log.restarts === 0 && r.diag.some((l) => /still busy - waits for the turn's result or idle/.test(l)),
         "rc busy: marked idle while the agent run is still in progress (as measured) - nothing yet");
      await r.result();
      ok(r.log.restarts === 1 && direct(r.s.query), "rc busy: the CLI's result ends the agent run - the switch runs then");
      await r.turnEnd();
      ok(r.log.restarts === 1 && r.log.enable.length === 1 && direct(r.s.query) && r.log.enable[0].env === r.s.query.env,
         "rc busy: at the turn's end the session restarts once and the request goes to the direct process");
      ok(r.log.userLines.length === 0 && r.log.captions.filter((t) => t === NOTICE_LATER).length === 1 && r.log.notices.filter((t) => t === NOTICE_ON).length === 1,
         "rc busy: no '/remote-control' line, the 'turns on' notice once, then the success notice");
      await r.turnEnd();
      ok(r.log.restarts === 1 && r.log.enable.length === 1, "rc busy: a later turn's end does nothing more");
    }
    // An automatic pass from the default preference (switch on) while busy:
    // no notice, the same pass again at the turn's end, no user wish recorded.
    {
      const r = await rig({ running: true, prefer: true });
      const res = await r.pass({ auto: true, autoSource: "explicit_pref" });
      ok(res && res.ok === true && r.log.notices.length === 0 && r.log.restarts === 0 && r.s.remoteControlUserEnabled === undefined,
         "rc busy auto: deferred silently, no wish recorded for the user: " + JSON.stringify(res));
      await r.turnEnd();
      ok(r.log.restarts === 1 && direct(r.s.query) && r.log.enable.length === 1 && r.s.remoteControlUserEnabled === undefined &&
         r.log.notices.filter((t) => t === NOTICE_ON).length === 1,
         "rc busy auto: switched at the turn's end by the same automatic pass (not as a user toggle)");
    }
    // Turned off before the turn ends: cancelled.
    {
      const r = await rig({ running: true });
      await r.toggle(true);
      await r.toggle(false);
      await r.turnEnd();
      ok(r.log.restarts === 0 && r.log.enable.filter((e) => e.on).length === 0 && r.diag.some((l) => /deferred switch cancelled - (?:Remote Control was turned off|turned off while it waited)/.test(l)),
         "rc busy: turning Remote Control off before the turn ends cancels the switch");
    }
    // Other changes before the turn ends cancel it too.
    for (const [name, change, re] of [
      ["the session now on a custom model", (r) => { r.s.model = "claude-deepseek-flash"; }, /now uses a custom model/],
      ["the session archived", (r) => { r.s.isArchived = true; }, /was archived|session was closed/],
      ["the session gone", (r) => { r.sessions.delete(r.s.sessionId); }, /session is gone|session was closed/],
      ["another restart happened", (r) => { r.s.query = Object.assign({}, r.s.query); }, /restarted meanwhile|ended or was replaced/],
      ["the process no longer routed", (r) => { r.s.query = { transport: { options: { env: {} } }, env: {}, enableRemoteControl: () => Promise.resolve({}) }; }, /no longer routed|restarted meanwhile|ended or was replaced/]
    ]) {
      const r = await rig({ running: true });
      await r.toggle(true);
      change(r);
      await r.turnEnd();
      ok(r.log.restarts === 0 && r.diag.some((l) => re.test(l)), "rc busy: cancelled at the turn's end when " + name);
    }
    {
      const r = await rig({ running: true });
      await r.toggle(true);
      // Custom models switched off meanwhile.
      const json = path.join(r.dir, "claude-desktop-extra.json");
      const cur = JSON.parse(fs.readFileSync(json, "utf8")); cur.customModels.enabled = false; fs.writeFileSync(json, JSON.stringify(cur));
      await r.turnEnd();
      ok(r.log.restarts === 0 && r.diag.some((l) => /custom models were switched off/.test(l)), "rc busy: cancelled at the turn's end when custom models were switched off");
    }
    // A session on a custom model: a notice, no restart, no request.
    {
      const r = await rig({ model: "claude-deepseek-flash" });
      ok(r.routed(r.s.query), "rc custom: setup - a session on the custom model is routed (rule 1)");
      const res = await r.toggle(true);
      ok(res && res.ok === false && r.log.restarts === 0 && r.log.enable.length === 0, "rc custom: no restart, no request, the toggle fails: " + JSON.stringify(res));
      ok(r.log.notices.length === 1 && r.log.notices[0] === "Remote Control is not available while this session uses a custom model (DeepSeek Flash). Switch the session to a Claude model, then turn Remote Control on again.",
         "rc custom: one notice naming the model and the way out: " + JSON.stringify(r.log.notices));
    }
    // The restart fails: one notice, nothing sent, the flag gone, no retry by a later pass.
    {
      const r = await rig({ warmThrows: true });
      const res = await r.toggle(true);
      await settle();
      ok(res && res.ok === false && r.log.restarts === 1 && r.log.enable.length === 0, "rc failure: Remote Control stays off when the restart fails");
      // Upstream's restart catches a failed start itself: the session is left without a process.
      ok(r.log.notices.length === 1 && /^Remote Control could not be turned on: this session could not be restarted without custom models \(Claude Code did not start again\)\./.test(r.log.notices[0]) &&
         !/EACCES/.test(r.log.notices[0]), "rc failure: one notice with the reason, no CLI error text: " + JSON.stringify(r.log.notices));
      ok(fnOf(r.api, "switchoverPending")(r.s.sessionId) === false, "rc failure: the pending flag is cleared");
    }
    // The new process is still routed: no request to it.
    {
      const r = await rig({ warmRouted: true });
      const res = await r.toggle(true);
      ok(res && res.ok === false && r.log.restarts === 1 && r.log.enable.length === 0 && r.routed(r.s.query),
         "rc still routed: the request is not sent to a restarted process that is still routed");
      ok(r.log.notices.length === 1 && /\(the restarted process still uses custom models\)/.test(r.log.notices[0]), "rc still routed: one notice with the reason");
      await r.pass({ auto: true, autoSource: "explicit_pref" });
      ok(r.log.restarts === 1, "rc still routed: a later automatic pass does not restart again (one restart per toggle)");
    }
    // A pass re-entering while the restart is in flight: no second restart.
    {
      let reentry = null;
      const r = await rig({ onWarm: async ({ lifecycle, s }) => {
        reentry = lifecycle.handleRemoteControlCommand(s, { auto: true, autoSource: "explicit_pref" });
      }, record: { remoteControlUserRequested: true } });
      const res = await r.toggle(true);
      const res2 = await reentry;
      await settle();
      ok(res && res.ok === true && r.log.restarts === 1 && r.log.warms === 1, "rc re-entry: an automatic pass started by the restart's warm waits upstream's gate and causes no second restart");
      ok(r.log.enable.filter((e) => e.on).length === 1 && res2 && res2.ok === true, "rc re-entry: one request; the re-entered pass finds Remote Control on: " + JSON.stringify(res2));
      // Directly: a gate call during an in-flight restart.
      let during = null;
      const r2 = await rig({ onWarm: async ({ api, lifecycle, s }) => { during = await fnOf(api, "rcGate")(lifecycle, s, { auto: true }, true); } , record: { remoteControlUserEnabled: true } });
      await r2.toggle(true);
      ok(during === undefined && r2.log.restarts === 1 && r2.diag.some((l) => /a restart for Remote Control is in flight - this pass is left to upstream/.test(l)),
         "rc re-entry: a pass reaching the hook during the restart is left to upstream without a restart");
    }

    // The mapping table: which passes switch, for both values of the switch.
    const ROWS = [
      ["user toggle", null, (r) => r.toggle(true), true, true],
      ["attach from a remote client", null, (r) => r.pass({ attach: true, desired: true }), true, true],
      ["auto pass, record wish (remoteControlUserRequested)", { remoteControlUserRequested: true }, (r) => r.pass({ auto: true, autoSource: "user_intent" }), true, true],
      ["auto pass, record wish (remoteControlStartChoice)", { remoteControlStartChoice: true }, (r) => r.pass({ auto: true }), true, true],
      ["auto pass, record wish (remoteControlUserEnabled)", { remoteControlUserEnabled: true }, (r) => r.pass({ auto: true }), true, true],
      ["restore pass, record wish", { remoteControlUserEnabled: true }, (r) => r.pass({ desired: true, silent: true, restore: true }), true, true],
      ["restore pass, no wish", null, (r) => r.pass({ desired: true, silent: true, restore: true }), false, false],
      ["auto pass from the default preference only", null, (r) => r.pass({ auto: true, autoSource: "explicit_pref" }), false, true],
      ["adopt pass", null, (r) => r.pass({ auto: true, silent: true, adopt: { query: r.s.query } }), false, false]
    ];
    for (const [name, record, run, whenOff, whenOn] of ROWS) {
      for (const prefer of [false, true]) {
        const r = await rig({ prefer, record });
        await run(r);
        await settle();
        const want = prefer ? whenOn : whenOff;
        const switched = r.log.restarts === 1 && direct(r.s.query);
        ok(want ? switched && r.log.enable.length === 1 && r.log.enable[0].env === r.s.query.env
          : r.log.restarts === 0 && r.routed(r.s.query) && r.log.notices.length === 0,
           "rc table: " + name + ", Prefer Remote Control " + (prefer ? "on" : "off") + " -> " + (want ? "switched" : "nothing of ours"));
      }
    }

    // Custom models off: the patched lifecycle behaves as the pristine one.
    for (const [name, run] of [["on (user toggle)", (r) => r.toggle(true)], ["off (user toggle)", (r) => r.toggle(false)],
      ["auto pass", (r) => r.pass({ auto: true, autoSource: "explicit_pref" })], ["attach", (r) => r.pass({ attach: true, desired: true })]]) {
      const a = await rig({ on: false, pristine: true });
      const b = await rig({ on: false });
      const ra = await run(a); const rb = await run(b);
      await settle();
      const same = JSON.stringify(ra) === JSON.stringify(rb) && JSON.stringify(a.calls) === JSON.stringify(b.calls) &&
        JSON.stringify(a.log) === JSON.stringify(b.log) && a.log.enable.length === b.log.enable.length;
      ok(!!a && !!b && same && b.diag.every((l) => !/\brc:/.test(l)),
         "rc off: Custom models off - the patched transition makes the same calls and returns the same result as the pristine one (" + name + ")");
    }
    // win32 downstream: the same switch on the TCP forwarder.
    {
      const r = await rig({ platform: "win32" });
      ok(r.routed(r.s.query) && /127\.0\.0\.1/.test(r.s.query.env.ANTHROPIC_BASE_URL), "rc win32: setup - routed through the TCP forwarder");
      await r.toggle(true);
      await settle();
      ok(r.log.restarts === 1 && direct(r.s.query) && r.log.enable.length === 1, "rc win32: the toggle switches the session the same way");
    }
    // The pending flag never leaks into a later spawn.
    {
      const r = await rig({});
      await r.toggle(true);
      await settle();
      fnOf(r.api, "spawnStart")({ sessionId: r.s.sessionId, options: {} });
      const b = await r.api.cliEnv(BASE, r.s.sessionId);
      ok(b.CDB_CUSTOM_MODELS_SESSION === "1", "rc: after the switch, an unrelated later spawn of that session decides afresh (no rule 2 left)");
    }
    // --- fix round 1 -------------------------------------------------------------
    // 1. A user's off cancels a waiting switch of every kind (upstream's off
    //    path ends before sub-patch I while no bridge exists).
    for (const [name, record, run] of [
      ["attach", null, (r) => r.pass({ attach: true, desired: true })],
      ["restore with a record wish", { remoteControlUserEnabled: true }, (r) => r.pass({ desired: true, silent: true, restore: true })],
      ["automatic pass with a record wish", { remoteControlUserRequested: true }, (r) => r.pass({ auto: true, autoSource: "user_intent" })],
      ["automatic pass from the default preference", null, (r) => r.pass({ auto: true, autoSource: "explicit_pref" })]
    ]) {
      const r = await rig({ running: true, prefer: true, record });
      await run(r);
      const waiting = r.diag.some((l) => /busy - switched to Remote Control when its turn has ended/.test(l));
      await r.toggle(false);
      await r.turnEnd();
      ok(waiting && r.log.restarts === 0 && r.log.enable.filter((e) => e.on).length === 0 && r.diag.some((l) => /deferred switch cancelled - (?:Remote Control was turned off|turned off while it waited)/.test(l)),
         "rc round1 #1: the user's off cancels a waiting switch started by an " + name + " pass");
    }
    // 2. The restart is bounded; a late restart is not used and leaves no rule 2.
    {
      const r = await rig({ env: { CDB_CUSTOM_MODELS_RC_RESTART_MS: "1000" }, warmDelayMs: 1500 });
      const res = await r.toggle(true);
      ok(res && res.ok === false && r.log.enable.length === 0 && r.log.notices.length === 1 &&
         /\(the restart did not finish within 1 s\)/.test(r.log.notices[0]) && fnOf(r.api, "switchoverPending")(r.s.sessionId) === false,
         "rc round1 #2: a restart over the time limit ends the switch with a notice, rule 2 cleared: " + JSON.stringify(res));
      const off = await Promise.race([r.toggle(false), new Promise((res2) => setTimeout(() => res2("blocked"), 500))]);
      ok(off !== "blocked", "rc round1 #2: a later pass of that session is not blocked by the unfinished restart");
      await new Promise((res2) => setTimeout(res2, 1300));
      ok(r.log.notices.length === 1 && r.log.enable.filter((e) => e.on).length === 0 && r.routed(r.s.query) &&
         r.diag.some((l) => /the restart finished after the time limit - not used for Remote Control/.test(l)),
         "rc round1 #2: the restart that settles late is not taken as a success, and its process was spawned without rule 2");
    }
    // 3. A session that starts direct by rule 3 or 4 says so once, at its first turn's end.
    {
      const r = await rig({});
      r.s.remoteControlUserEnabled = true;
      r.s.query = await r.spawnQuery(r.s.sessionId, r.s.model);
      ok(direct(r.s.query), "rc round1 #3: setup - a reopened session whose record carries the wish starts direct (rule 4)");
      await r.turnEnd();
      await r.turnEnd();
      ok(r.log.notes.length === 1 && r.log.notes[0] === "This session runs without custom models so that Remote Control can connect. Custom models and custom sub-agents are not available in it while Remote Control is on for this session.",
         "rc round1 #3: rule 4 - one note in the transcript, once per app run: " + JSON.stringify(r.log.notes));
    }
    {
      const r = await rig({});
      r.s.remoteControlSpawn = { ccrSessionId: "cse_phone" };
      r.s.query = await r.spawnQuery(r.s.sessionId, r.s.model);
      await r.turnEnd();
      ok(direct(r.s.query) && r.log.notes.length === 1, "rc round1 #3: rule 3 (started from the phone) - the same note");
    }
    {
      const r = await rig({ prefer: true });
      fs.writeFileSync(path.join(r.dir, "claude_desktop_config.json"), JSON.stringify({ preferences: { ccRemoteControlDefaultEnabled: true } }));
      r.s.query = await r.spawnQuery(r.s.sessionId, r.s.model);
      await r.turnEnd();
      ok(direct(r.s.query) && r.log.notes.length === 0, "rc round1 #3: rule 5 - no note (the switch's caption says it)");
    }
    {
      const r = await rig({ on: false });
      r.s.remoteControlUserEnabled = true;
      await r.turnEnd();
      ok(r.log.notes.length === 0, "rc round1 #3: Custom models off - no note");
    }
    // 5. With nothing of ours to do, the transition does not yield before
    //    upstream's own next step (whyUnavailable), as in the pristine code.
    for (const [name, opts] of [["Custom models off", { on: false }], ["Custom models on, a direct session", { record: {} }]]) {
      const order = [];
      for (const pristine of [true, false]) {
        const r = await rig(Object.assign({ pristine }, opts));
        if (name !== "Custom models off") { r.s.remoteControlUserEnabled = true; r.s.query = await r.spawnQuery(r.s.sessionId, r.s.model); }
        const before = r.calls.length;
        const p = r.lifecycle.applyRemoteControlTransition(r.s, { desired: true, silent: true }, { observedOn: false, autoOwnedOn: false });
        order.push(r.calls.slice(before).includes("this.whyUnavailable"));
        await p.catch(() => {});
      }
      ok(order[0] === true && order[1] === true, "rc round1 #5: " + name + " - whyUnavailable runs in the same tick as in the pristine code: " + JSON.stringify(order));
    }
    // 9. Custom models switched off during the restart: the new process is plain, upstream goes on.
    {
      const holder = {};
      const r = await rig({ onWarm: async () => {
        const json = path.join(holder.r.dir, "claude-desktop-extra.json");
        const cur = JSON.parse(fs.readFileSync(json, "utf8")); cur.customModels.enabled = false; fs.writeFileSync(json, JSON.stringify(cur));
      } });
      holder.r = r;
      const res = await r.toggle(true);
      await settle();
      ok(res && res.ok === true && r.log.notices.length === 0 && r.log.enable.length === 1 && r.log.enable[0].env === r.s.query.env && !r.routed(r.s.query),
         "rc round1 #9: custom models switched off mid-restart - no failure notice, the request goes to the plain process: " + JSON.stringify(res));
    }
    // 10. The crash-loop guard is re-armed first, as upstream's own restart request does.
    {
      const r = await rig({});
      await r.toggle(true);
      ok(r.log.rearms === 1 && r.log.restarts === 1, "rc round1 #10: rearmCrashLoopGuard() is called once before the restart");
    }
    // 12. A deferred automatic pass is replayed through upstream's own auto-enable (its resolver runs).
    {
      const r = await rig({ running: true, prefer: true });
      await r.pass({ auto: true, autoSource: "explicit_pref" });
      const before = r.calls.length;
      await r.turnEnd();
      ok(r.calls.slice(before).includes(answerNames.autoResolver) && r.log.restarts === 1 && direct(r.s.query),
         "rc round1 #12: the replay goes through maybeAutoEnableRemoteControl (its resolver ran) and switches");
    }
    // 13. A waiting switch of a session archived meanwhile is dropped at any turn's end.
    {
      const r = await rig({ running: true });
      await r.toggle(true);
      r.s.isArchived = true;
      const other = { sessionId: "local_rc_other", isRunning: false };
      r.mgr.markIdleAndNotify(other);
      await settle();
      r.s.isArchived = false;
      await r.turnEnd();
      ok(r.log.restarts === 0 && r.diag.some((l) => /deferred switch cancelled - the session was closed/.test(l)),
         "rc round1 #13: a waiting switch of an archived session is dropped (seen at another session's turn end)");
    }
    // 15. The agent run ends only with the CLI's result (sub-patch K).
    for (const [name, record, run] of [
      ["user toggle", null, (r) => r.toggle(true)],
      ["attach", null, (r) => r.pass({ attach: true, desired: true })],
      ["restore with a record wish", { remoteControlUserEnabled: true }, (r) => r.pass({ desired: true, silent: true, restore: true })],
      ["automatic pass with a record wish", { remoteControlUserRequested: true }, (r) => r.pass({ auto: true, autoSource: "user_intent" })],
      ["automatic pass from the default preference", null, (r) => r.pass({ auto: true, autoSource: "explicit_pref" })]
    ]) {
      const r = await rig({ running: true, prefer: true, record });
      await run(r);
      await r.idle();
      await r.toggle(false);
      await r.result();
      ok(r.log.restarts === 0 && r.log.enable.filter((e) => e.on).length === 0 && r.diag.some((l) => /deferred switch cancelled - (?:Remote Control was turned off|turned off while it waited)/.test(l)),
         "rc #15: turning off between the deferral and the agent run's end cancels it (" + name + ")");
    }
    {
      const r = await rig({ running: true });
      await r.toggle(true);
      await r.turnEnd("result-first");
      ok(r.log.restarts === 1 && direct(r.s.query) && r.log.enable.length === 1,
         "rc #15: the other order (result handled, then marked idle) switches at the idle event (sub-patch J)");
    }
    {
      const r = await rig({ running: true });
      await r.toggle(true);
      await r.idle();
      await r.toggle(true);
      ok(r.log.captions.filter((t) => t === NOTICE_LATER).length === 2 && r.diag.some((l) => /asked again: a fresh attempt/.test(l)) && r.log.restarts === 0,
         "rc #15: a second toggle while one waits is a fresh attempt and says so again");
      await r.result();
      ok(r.log.restarts === 1 && r.log.enable.filter((e) => e.on).length === 1, "rc #15: and the switch still runs once, at the result");
    }
    // 16. A waiting switch shows upstream's own "connecting" state, and an off cancels it at once.
    const stateSrc = /function [\w$]+\(e\)\{return e\.bridgeSessionUrl\?"on":e\.remoteControlConnecting\?"connecting":e\.remoteControlAvailable===!1\|\|e\.isCloudRun===!0\?"unavailable":"off"\}/.exec(staged);
    ok(!!stateSrc, "rc #16 census: upstream maps the session to its toggle state with remoteControlConnecting -> \"connecting\"");
    const stateOf = stateSrc ? new Function("return (" + stateSrc[0].replace(/^function [\w$]+/, "function") + ")")() : () => "?";
    for (const [name, record, run, shows] of [
      ["user toggle", null, (r) => r.toggle(true), true],
      ["attach", null, (r) => r.pass({ attach: true, desired: true }), true],
      ["automatic pass with a record wish", { remoteControlUserRequested: true }, (r) => r.pass({ auto: true, autoSource: "user_intent" }), true],
      ["automatic pass from the default preference", null, (r) => r.pass({ auto: true, autoSource: "explicit_pref" }), false]
    ]) {
      const r = await rig({ running: true, prefer: true, record });
      const before = r.log.updates;
      await run(r);
      ok(shows ? r.s.remoteControlConnecting === true && stateOf(r.s) === "connecting" && r.log.updates > before
        : r.s.remoteControlConnecting !== true && stateOf(r.s) === "off",
         "rc #16: while a switch waits (" + name + ") the toggle state reads " + (shows ? "connecting, announced" : "off (silent automatic pass)") + ": " + stateOf(r.s));
    }
    {
      const r = await rig({ running: true });
      await r.toggle(true);
      await r.idle();
      const t0 = Date.now();
      const off = await Promise.race([r.toggle(false), new Promise((res2) => setTimeout(() => res2("waited"), 300))]);
      ok(off !== "waited" && Date.now() - t0 < 300 && r.s.remoteControlConnecting !== true && stateOf(r.s) === "off" &&
         r.diag.some((l) => /deferred switch cancelled - turned off while it waited/.test(l)),
         "rc #16: the user's off during the wait returns at once and the toggle reads off again");
      await r.result();
      ok(r.log.restarts === 0 && r.log.enable.filter((e) => e.on).length === 0 && r.log.notices.length === 0,
         "rc #16: and nothing restarts at the turn's end, no notice");
    }
    for (const [name, change] of [
      ["now on a custom model", (r) => { r.s.model = "claude-deepseek-flash"; }],
      ["archived", (r) => { r.s.isArchived = true; }],
      ["gone", (r) => { r.sessions.delete(r.s.sessionId); }],
      ["restarted meanwhile", (r) => { r.s.query = Object.assign({}, r.s.query); r.mgr.markIdleAndNotify(r.s); }],
      ["custom models switched off", (r) => { const json = path.join(r.dir, "claude-desktop-extra.json"); const cur = JSON.parse(fs.readFileSync(json, "utf8")); cur.customModels.enabled = false; fs.writeFileSync(json, JSON.stringify(cur)); }]
    ]) {
      const r = await rig({ running: true });
      await r.toggle(true);
      const was = r.s.remoteControlConnecting === true;
      change(r);
      await r.turnEnd();
      ok(was && r.s.remoteControlConnecting !== true && r.log.restarts === 0, "rc #16: the connecting state is taken back when the waiting switch is cancelled (" + name + ")");
    }
    {
      const r = await rig({ running: true });
      await r.toggle(true);
      await r.turnEnd();
      ok(r.log.restarts === 1 && r.s.remoteControlConnecting !== true, "rc #16: fired - upstream's own transition owns the state (ours cleared before the replay)");
      const f = await rig({ running: true, warmThrows: true });
      await f.toggle(true);
      await f.turnEnd();
      ok(f.log.restarts === 1 && f.s.remoteControlConnecting !== true && f.log.notices.length === 1, "rc #16: fired and failed - the state does not stay connecting");
      const t = await rig({ running: true, env: { CDB_CUSTOM_MODELS_RC_RESTART_MS: "300" }, warmDelayMs: 600 });
      await t.toggle(true);
      await t.turnEnd();
      await new Promise((res2) => setTimeout(res2, 400));
      ok(t.s.remoteControlConnecting !== true && /did not finish within/.test(t.log.notices.join(" ")), "rc #16: fired and timed out - the state does not stay connecting");
      await new Promise((res2) => setTimeout(res2, 500));
    }
    {
      // The typed /remote-control while one waits stays an "on": a fresh attempt.
      const r = await rig({ running: true });
      await r.toggle(true);
      await r.pass({ byPerson: true });
      ok(r.s.remoteControlConnecting === true && r.diag.some((l) => /asked again: a fresh attempt/.test(l)), "rc #16: a typed /remote-control while one waits is a fresh attempt, still connecting");
    }
    // Custom models off: the new entry hook changes nothing, not even the tick.
    {
      const sync = [];
      for (const pristine of [true, false]) {
        const r = await rig({ on: false, pristine });
        const before = r.calls.length;
        const p2 = r.lifecycle.handleRemoteControlCommand(r.s, { desired: false, silent: true });
        sync.push(JSON.stringify(r.calls.slice(before)));
        await p2.catch(() => {});
      }
      ok(sync[0] === sync[1], "rc #16: Custom models off - handleRemoteControlCommand makes the same synchronous calls as the pristine one");
    }
    // 17. Any end of a turn leaves the session switched or plainly off - never idle and connecting.
    ok(!!(r0 && r0.lifecycle) && rig, "rc #17 setup");
    for (const [name, msg] of [["stopped (idle first, then a non-success result)", { subtype: "error_during_execution", is_error: true }],
      ["failed with an API error", { subtype: "success", is_error: true }]]) {
      const r = await rig({ running: true });
      await r.toggle(true);
      await r.idle();
      const still = r.s.remoteControlConnecting === true && r.log.restarts === 0;
      await r.result(msg);
      await settle();
      ok(still && r.log.restarts === 1 && direct(r.s.query) && r.s.remoteControlConnecting !== true,
         "rc #17: a turn " + name + " ends the wait too: the session switches at that result");
    }
    {
      const r = await rig({ running: true });
      await r.toggle(true);
      await r.idle();
      r.s.query = null; r.s.isRunning = false; r.s.agentRun = false;
      r.s.query = await r.spawnQuery(r.s.sessionId, r.s.model);
      ok(r.s.remoteControlConnecting !== true && r.log.restarts === 0 && r.diag.some((l) => /deferred switch cancelled - its Claude Code started again/.test(l)),
         "rc #17: the process ended without a result - its next own spawn drops the wait and the connecting state");
    }
    // 19. Two end events in the same window replay an automatic pass once.
    {
      const r = await rig({ running: true, prefer: true });
      await r.pass({ auto: true, autoSource: "explicit_pref" });
      r.s.isRunning = false; r.s.agentRun = false;
      const before = r.calls.length;
      r.mgr.markIdleAndNotify(r.s);
      r.lifecycle && r.s && (await r.result());
      await settle();
      ok(r.calls.slice(before).filter((c) => c === answerNames.autoResolver).length === 1 && r.log.restarts === 1 && r.log.rearms === 0,
         "rc #19: idle and result together replay the automatic pass once (no crash-loop re-arm for an automatic pass)");
    }
    // 20. A deferred user toggle whose restart times out takes its write back.
    {
      const r = await rig({ running: true, env: { CDB_CUSTOM_MODELS_RC_RESTART_MS: "300" }, warmDelayMs: 600 });
      const before = r.s.remoteControlUserEnabled;
      await r.toggle(true);
      ok(r.s.remoteControlUserEnabled === true, "rc #20 setup: the deferral records the user's wish");
      await r.turnEnd();
      await new Promise((res2) => setTimeout(res2, 800));
      ok(r.s.remoteControlUserEnabled === before && r.routed(r.s.query) && /did not finish within/.test(r.log.notices.join(" ")),
         "rc #20: after the timeout the wish is taken back and the late process is routed, as the notice says: " + r.s.remoteControlUserEnabled);
    }
    // 21. Nits: a fresh attempt sets the state again; no line for our own replay.
    {
      const r = await rig({ running: true });
      await r.toggle(true);
      r.s.remoteControlConnecting = undefined;
      await r.pass({ byPerson: true });
      ok(r.s.remoteControlConnecting === true, "rc #21: a fresh attempt sets the connecting state again when it is no longer held");
      await r.turnEnd();
      ok(!r.diag.some((l) => /pass for local_rc_1 while its switch waits/.test(l)) || r.diag.filter((l) => /pass for local_rc_1 while its switch waits/.test(l)).length === 1,
         "rc #21: our own replay logs no 'while its switch waits' line (only the typed pass does)");
    }
    // Each hook is an operand of upstream's statement: a throw inside is
    // logged and dropped, and upstream's own step still runs. The session's
    // sessionId throws on its second read (ours), not on upstream's.
    {
      const r = await rig({ running: true });
      await r.toggle(true);
      const bomb = () => { let n = 0; return { get sessionId() { n++; if (n === 2) throw new Error("boom"); return "local_rc_bomb"; },
        query: null, isRunning: false, remoteControlLapseNoticeOwed: true, backend: { kind: "local" } }; };
      let b = bomb(), threw = false;
      // turnResult, through the patched result path.
      try { r.resultPathCall(b); } catch (e) { threw = true; }
      ok(!threw && b.remoteControlLapseNoticeOwed === undefined && r.diag.some((l) => /rc: turnResult: boom - left to upstream/.test(l)),
         "rc guard: a throw inside turnResult is dropped and upstream's own Remote Control step still runs");
      b = bomb(); threw = false;
      try { r.mgr.markIdleAndNotify(b); } catch (e) { threw = true; }
      ok(!threw && r.diag.some((l) => /rc: turnEnded: boom - left to upstream/.test(l)), "rc guard: a throw inside turnEnded is dropped and markIdleAndNotify goes on");
      b = bomb(); threw = false;
      let res = null;
      try { res = await r.lifecycle.handleRemoteControlCommand(b, { desired: false, silent: true }); } catch (e) { threw = true; }
      ok(!threw && res && typeof res === "object" && r.diag.some((l) => /rc: rcCommand: boom - left to upstream/.test(l)),
         "rc guard: a throw inside rcCommand is dropped and upstream's pass goes on: " + JSON.stringify(res));
    }
    for (const h of homes) { try { fs.rmSync(h, { recursive: true, force: true }); } catch (e) {} }
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);

