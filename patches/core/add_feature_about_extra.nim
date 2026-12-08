# @patch-target: app.asar.contents/.vite/build/index.js
# @patch-type: nim
#
# About dialog identity for Claude Desktop Extra (issue #366).
#
# Linux-only (always-on core infrastructure, skipped on win32/darwin):
#   A. Injects js/about_extra_main.js at the top of the main bundle, which:
#      - reads <process.resourcesPath>/cdb-release.json (tag + package format,
#        falling back to app.getVersion()),
#      - exposes globalThis.__cdbAboutExtra.{openRepo, openSite, readBuildInfo},
#      - hooks web-contents-created -> dom-ready for about_window/about.html,
#        installs strict URL-allowlist navigation guards, inserts
#        js/about_extra_page.css, runs js/about_extra_page.js to mount the
#        rainbow "Claude Desktop Extra" card below "Get support", and grows the
#        About window content height to fit.

import std/[os, strutils, json]

const MAIN_JS = staticRead("../../js/about_extra_main.js")
const PAGE_JS = staticRead("../../js/about_extra_page.js")
const PAGE_CSS = staticRead("../../js/about_extra_page.css")

const ABOUT_JS = MAIN_JS
  .replace("\"__CDB_ABOUT_PAGE_SRC__\"", escapeJson(PAGE_JS))
  .replace("\"__CDB_ABOUT_PAGE_CSS__\"", escapeJson(PAGE_CSS))

const EXPECTED_PATCHES = 1 # A main-process IIFE

const MARKERS = [
  "globalThis.__cdbAboutExtra = Object.freeze(", "__cdb_about_extra",
  "cdb-about-extra-card", "cdb-about-rainbow",
]

proc markersPresent(s: string): int =
  for m in MARKERS:
    if m in s:
      result.inc

proc apply*(input: string): string =
  result = input

  if "__CDB_ABOUT_PAGE_SRC__" in ABOUT_JS or "__CDB_ABOUT_PAGE_CSS__" in ABOUT_JS:
    echo "  [FAIL] page src/css placeholder was not substituted -- js/about_extra_main.js drifted"
    quit(1)

  var patchesApplied = 0

  # ── Sub-patch A: main-process IIFE ─────────────────────────────────────
  let present = markersPresent(result)
  if present == MARKERS.len:
    echo "  [OK] About Extra main-process IIFE already injected (" & $present & "/" &
      $MARKERS.len & " markers present)"
    patchesApplied.inc
  elif present > 0:
    echo "  [FAIL] Partial injection detected (" & $present & "/" & $MARKERS.len &
      " markers present) -- refusing to double-inject or silently skip"
    quit(1)
  else:
    let idx = result.find("\"use strict\";")
    if idx < 0:
      echo "  [FAIL] Could not find \"use strict\"; anchor"
      quit(1)
    let after = idx + "\"use strict\";".len
    result = result[0 ..< after] & "\n" & ABOUT_JS & "\n" & result[after .. ^1]
    if markersPresent(result) != MARKERS.len:
      echo "  [FAIL] About Extra IIFE did not land cleanly"
      quit(1)
    echo "  [OK] Injected About Extra main-process IIFE"
    patchesApplied.inc

  if patchesApplied < EXPECTED_PATCHES:
    echo "  [FAIL] Only " & $patchesApplied & "/" & $EXPECTED_PATCHES &
      " patches applied"
    quit(1)

when isMainModule:
  if paramCount() != 1:
    echo "Usage: add_feature_about_extra <path_to_index.js>"
    quit(1)

  let filePath = paramStr(1)
  echo "=== Patch: add_feature_about_extra ==="
  echo "  Target: " & filePath

  if not fileExists(filePath):
    echo "  [FAIL] File not found: " & filePath
    quit(1)

  let input = readFile(filePath)
  let output = apply(input)

  if output != input:
    writeFile(filePath, output)
    echo "  [PASS] About dialog Extra identity added"
  else:
    echo "  [WARN] No changes made"
