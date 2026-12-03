#!/usr/bin/env node
// Artifact Apps ("Install as app" Beta) Linux packaging hooks verification suite.
//
// Upstream v18.19841.1 ships native Linux Artifact Apps (XDG .desktop + icon
// writer, --artifact-app= routing, and .vite/build/artifactAppWindow.js).
// patches/linux/fix_artifact_apps_linux adds 3 surgical packaging hooks:
//   1. AppImage gate: test CLAUDE_LAUNCHER || process.execPath so /.mount_ does
//      not disable Artifact Apps inside an AppImage when CLAUDE_LAUNCHER is set.
//   2. Target binary path: prefer CLAUDE_LAUNCHER over process.execPath.
//   3. .desktop Exec= builder: append --profile=<sanitized CLAUDE_PROFILE> when
//      CLAUDE_PROFILE is set.
//
// Exit codes: 0 = PASS, 3 = SKIP, other = FAIL.

import {
  accessSync,
  constants,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const MAIN_BIN = join(ROOT, "patches", "linux", "fix_artifact_apps_linux");
const SKIP_EXIT = 3;

try {
  accessSync(MAIN_BIN, constants.X_OK);
} catch {
  console.error(
    `SKIP: ${MAIN_BIN.slice(ROOT.length + 1)} is not compiled ` +
      '(run: cd patches && make -j"$(nproc)")'
  );
  process.exit(SKIP_EXIT);
}

const scratch = mkdtempSync(join(process.env.CDB_TEST_TMP || tmpdir(), "cdb-artifact-apps-test-"));
process.on("exit", () => {
  try {
    rmSync(scratch, { recursive: true, force: true });
  } catch {}
});

let pass = 0;
const failures = [];
function check(label, cond, detail = "") {
  if (cond) {
    console.log(`  PASS ${label}`);
    pass++;
  } else {
    console.log(`  FAIL ${label}${detail ? " — " + detail : ""}`);
    failures.push(label);
  }
}
const section = (t) => console.log("\n" + t);

function runPatch(file) {
  return spawnSync(MAIN_BIN, [file], { encoding: "utf8" });
}

const SYNTHETIC = `"use strict";
var _Zr=()=>!/^(\\/snap\\/|\\/var\\/lib\\/snapd\\/|\\/app\\/)|\\/\\.mount_/.test(process.execPath)&&!0,B1="2701212339";
var wa=async()=>u.app.isPackaged?{path:process.execPath,kind:"folder"}:null;
function la({installId:e,name:n,target:r,startedWith:i,icon:a,actions:o}){let s=c=>[\`Exec=\${q(M.q(r))}\`,...Z.x(i),Z.y(e,c)].join(" ");return s(void 0)}
globalThis.__test={_Zr,wa,la};
`;

section("1. fix_artifact_apps_linux on synthetic upstream v18 shapes");
const synPath = join(scratch, "synth.js");
writeFileSync(synPath, SYNTHETIC);
const synRes = runPatch(synPath);
check("exits 0 on synthetic v18 shapes", synRes.status === 0, synRes.stdout + synRes.stderr);
check("no [FAIL] in output", !/\[FAIL\]/.test(synRes.stdout));
const patchedSyn = readFileSync(synPath, "utf8");
execFileSync("node", ["--check", synPath]);
check("patched synthetic output passes node --check", true);

section("2. Runtime evaluation of patched hooks");
function evalHooks(envObj, execPath) {
  const ctx = vm.createContext({
    process: { env: envObj, execPath },
    u: { app: { isPackaged: true } },
    q: (s) => s,
    M: { q: (t) => t.path },
    Z: { x: (arr) => arr, y: (id, c) => `--artifact-app=${id}${c ? ":" + c : ""}` },
  });
  vm.runInContext(patchedSyn, ctx);
  return ctx.__test;
}

{
  const appImageNoLauncher = evalHooks({}, "/tmp/.mount_ClaudeXYZ/claude");
  check("AppImage without CLAUDE_LAUNCHER is still blocked by _Zr", appImageNoLauncher._Zr() === false);

  const appImageWithLauncher = evalHooks(
    { CLAUDE_LAUNCHER: "/home/u/Applications/Claude.AppImage" },
    "/tmp/.mount_ClaudeXYZ/claude"
  );
  check("AppImage with CLAUDE_LAUNCHER passes _Zr", appImageWithLauncher._Zr() === true);
  check(
    "wa prefers CLAUDE_LAUNCHER over process.execPath",
    (await appImageWithLauncher.wa()).path === "/home/u/Applications/Claude.AppImage"
  );

  const snapLauncher = evalHooks({ CLAUDE_LAUNCHER: "/snap/claude/1/bin/claude" }, "/usr/bin/claude");
  check("Snap CLAUDE_LAUNCHER is still blocked by _Zr", snapLauncher._Zr() === false);

  const fallbackTarget = evalHooks({}, "/usr/lib/claude-desktop/claude");
  check("wa falls back to process.execPath when CLAUDE_LAUNCHER unset", (await fallbackTarget.wa()).path === "/usr/lib/claude-desktop/claude");

  const execNoProfile = fallbackTarget.la({
    installId: "id1",
    name: "App",
    target: { path: "/usr/bin/claude-desktop" },
    startedWith: ["--ozone-platform=x11"],
    icon: null,
    actions: [],
  });
  check(
    "la omits --profile when CLAUDE_PROFILE is unset",
    execNoProfile === "Exec=/usr/bin/claude-desktop --ozone-platform=x11 --artifact-app=id1",
    execNoProfile
  );

  const withProfile = evalHooks({ CLAUDE_PROFILE: "work;rm -rf /" }, "/usr/lib/claude-desktop/claude");
  const execWithProfile = withProfile.la({
    installId: "id1",
    name: "App",
    target: { path: "/usr/bin/claude-desktop" },
    startedWith: ["--ozone-platform=x11"],
    icon: null,
    actions: [],
  });
  check(
    "la appends sanitized --profile=<name> when CLAUDE_PROFILE is set",
    execWithProfile === "Exec=/usr/bin/claude-desktop --profile=workrm-rf --ozone-platform=x11 --artifact-app=id1",
    execWithProfile
  );
}

section("3. Idempotency & fail-loud checks");
{
  const again = runPatch(synPath);
  check("second run exits 0", again.status === 0, again.stdout + again.stderr);
  check("second run is a byte-for-byte no-op", readFileSync(synPath, "utf8") === patchedSyn);
  check("second run reports positive idempotent [OK]", /idempotent/.test(again.stdout));

  for (const [label, needle] of [
    ["missing AppImage gate", "2701212339"],
    ["missing target path", 'kind:"folder"'],
    ["missing .desktop Exec= builder", "startedWith:"],
  ]) {
    const broken = join(scratch, `broken-${label.replace(/\W+/g, "_")}.js`);
    writeFileSync(broken, SYNTHETIC.replace(needle, "MISSING_TOKEN"));
    const res = runPatch(broken);
    check(`fails loud on ${label}`, res.status === 1, res.stdout + res.stderr);
  }
}

section("4. Real upstream extract (when staged in tmp/)");
{
  const buildDir = join(ROOT, "tmp", "app.asar.contents", ".vite", "build");
  const staged = join(ROOT, "tmp", "staged-pristine-18.19841.1.js");
  if (existsSync(staged)) {
    const realCopy = join(scratch, "real-index.js");
    writeFileSync(realCopy, readFileSync(staged));
    const r = runPatch(realCopy);
    check("patches staged pristine v18.19841.1 bundle cleanly", r.status === 0, r.stdout + r.stderr);
    const r2 = runPatch(realCopy);
    check("idempotent on real v18.19841.1 bundle", r2.status === 0 && /idempotent/.test(r2.stdout));
  } else if (existsSync(join(buildDir, "index.js"))) {
    console.log("  INFO tmp/staged-pristine-18.19841.1.js not present; synthetic checks verified");
  }
}

console.log(`\n${pass} passed, ${failures.length} failed`);
if (failures.length) {
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
}
