# @patch-target: app.asar.contents/.vite/build/index.js
# @patch-type: nim
#
# Packaging hooks for upstream's native Linux Artifact Apps (v18.19841.1+):
#
# Upstream now ships native Linux Artifact Apps (XDG .desktop + icon writer,
# --artifact-app= routing, and artifactAppWindow.js preload), but three
# packaging assumptions break on claude-desktop-extra:
#   1. `_Zr` disables Artifact Apps when `process.execPath` matches `/\.mount_`,
#      which is always true inside an AppImage. Test `CLAUDE_LAUNCHER||execPath`.
#   2. `wa` writes `TryExec=`/`Exec=` pointing at raw `process.execPath`,
#      bypassing our launcher script (`CLAUDE_LAUNCHER`).
#   3. `la` builds `Exec=` without `--profile=<name>` when `CLAUDE_PROFILE` is
#      set, losing multi-profile isolation.

import std/[os, strformat, strutils]
import regex

const EXPECTED_PATCHES = 3

proc apply*(input: string): string =
  result = input
  var patchesApplied = 0

  # 1. AppImage gate: test CLAUDE_LAUNCHER || process.execPath
  let gatePat =
    re2"""var ([\w$]+)=\(\)=>!/\^\(\\/snap\\/\|\\/var\\/lib\\/snapd\\/\|\\/app\\/\)\|\\/\\\.mount_/\.test\(process\.execPath\)&&!0,([\w$]+)=["`]2701212339["`]"""
  let gateDonePat =
    re2"""var [\w$]+=\(\)=>!/\^\(\\/snap\\/\|\\/var\\/lib\\/snapd\\/\|\\/app\\/\)\|\\/\\\.mount_/\.test\(process\.env\.CLAUDE_LAUNCHER\|\|process\.execPath\)&&!0,[\w$]+=["`]2701212339["`]"""
  let gateDone = result.findAll(gateDonePat).len
  if gateDone == 1:
    echo "  [OK] 1: AppImage gate already uses CLAUDE_LAUNCHER (idempotent)"
    inc patchesApplied
  elif gateDone > 1:
    echo &"  [FAIL] 1: AppImage gate patched {gateDone}x, expected 1"
    quit(1)
  else:
    var n = 0
    result = result.replace(
      gatePat,
      proc(m: RegexMatch2, s: string): string =
        inc n
        s[m.boundaries].replace(
          "test(process.execPath)",
          "test(process.env.CLAUDE_LAUNCHER||process.execPath)",
        ),
    )
    if n == 1:
      echo "  [OK] 1: AppImage gate uses CLAUDE_LAUNCHER || process.execPath"
      inc patchesApplied
    else:
      echo &"  [FAIL] 1: AppImage gate matched {n}/1"
      quit(1)

  # 2. Target binary path (`wa`): prefer CLAUDE_LAUNCHER over process.execPath
  let targetPat =
    re2"""var ([\w$]+)=async\(\)=>([\w$]+)\.app\.isPackaged\?\{path:process\.execPath,kind:["`]folder["`]\}:null;"""
  let targetDonePat =
    re2"""var [\w$]+=\s*async\(\)=>[\w$]+\.app\.isPackaged\?\{path:process\.env\.CLAUDE_LAUNCHER\|\|process\.execPath,kind:["`]folder["`]\}:null;"""
  let targetDone = result.findAll(targetDonePat).len
  if targetDone == 1:
    echo "  [OK] 2: target path already prefers CLAUDE_LAUNCHER (idempotent)"
    inc patchesApplied
  elif targetDone > 1:
    echo &"  [FAIL] 2: target path patched {targetDone}x, expected 1"
    quit(1)
  else:
    var n = 0
    result = result.replace(
      targetPat,
      proc(m: RegexMatch2, s: string): string =
        inc n
        s[m.boundaries].replace(
          "path:process.execPath,",
          "path:process.env.CLAUDE_LAUNCHER||process.execPath,",
        ),
    )
    if n == 1:
      echo "  [OK] 2: target path prefers CLAUDE_LAUNCHER || process.execPath"
      inc patchesApplied
    else:
      echo &"  [FAIL] 2: target path matched {n}/1"
      quit(1)

  # 3. .desktop Exec= builder (`la`): append --profile=<name> when CLAUDE_PROFILE is set
  let execPat =
    re2"""(function [\w$]+\(\{installId:[\w$]+,name:[\w$]+,target:([\w$]+),startedWith:([\w$]+),icon:[\w$]+,actions:[\w$]+\}\)\{let [\w$]+=[\w$]+=>\[`Exec=\$\{[\w$]+\([\w$]+\.[\w$]+\(([\w$]+)\)\)\}`,)(\.\.\.[\w$]+\.[\w$]+\(([\w$]+)\),[\w$]+\.[\w$]+\([\w$]+,[\w$]+\)\]\.join\(["`] ["`]\))"""
  let execDonePat =
    re2"""process\.env\.CLAUDE_PROFILE\?\["--profile="\+process\.env\.CLAUDE_PROFILE\.replace\(/\[\^A-Za-z0-9\._-\]/g,""\)\]:\[\]"""
  let execDone = result.findAll(execDonePat).len
  if execDone == 1:
    echo "  [OK] 3: .desktop Exec= already forwards CLAUDE_PROFILE (idempotent)"
    inc patchesApplied
  elif execDone > 1:
    echo &"  [FAIL] 3: .desktop Exec= patched {execDone}x, expected 1"
    quit(1)
  else:
    var n = 0
    result = result.replace(
      execPat,
      proc(m: RegexMatch2, s: string): string =
        if s[m.group(1)] != s[m.group(3)] or s[m.group(2)] != s[m.group(5)]:
          return s[m.boundaries]
        inc n
        s[m.group(0)] &
          "...(process.env.CLAUDE_PROFILE?[\"--profile=\"+process.env.CLAUDE_PROFILE.replace(/[^A-Za-z0-9._-]/g,\"\")]:[])," &
          s[m.group(4)],
    )
    if n == 1:
      echo "  [OK] 3: .desktop Exec= forwards --profile=<CLAUDE_PROFILE>"
      inc patchesApplied
    else:
      echo &"  [FAIL] 3: .desktop Exec= matched {n}/1"
      quit(1)

  if patchesApplied < EXPECTED_PATCHES:
    echo &"  [FAIL] Only {patchesApplied}/{EXPECTED_PATCHES} patches applied"
    quit(1)

when isMainModule:
  if paramCount() != 1:
    echo "Usage: fix_artifact_apps_linux <path_to_index.js>"
    quit(1)
  let filePath = paramStr(1)
  echo "=== Patch: fix_artifact_apps_linux ==="
  echo "  Target: " & filePath
  if not fileExists(filePath):
    echo "  [FAIL] File not found: " & filePath
    quit(1)
  let input = readFile(filePath)
  let output = apply(input)
  if output != input:
    writeFile(filePath, output)
    echo "  [PASS] Artifact Apps packaging hooks applied"
  else:
    echo "  [OK] Already applied (no changes needed)"
