# @patch-target: app.asar.contents/.vite/build/index.js
# @patch-type: nim
#
# System section in the Code session side panel (community switch systemInfo).
#
# Adds a "System" section after "Changes" (after "Environment" when upstream
# hides Changes) in a local Code session's side panel: CPU, memory and disk
# use as bars, with "Show more" for use per thread, load, CPU temperature
# (unit systemInfoTempUnit, Fahrenheit by default), swap and disk size. This
# patch injects a main-process module that runs a page script in every
# claude.ai / claude.com and 3P app://localhost page (skipping
# /setup-desktop-3p) and answers the page's polls (cdb-system-info:sample in
# js/extra_settings_main.js calls globalThis.__cdbSystemInfoSample).
#
# One sub-patch:
#   A  js/system_info_main.js, with js/system_info_page.js embedded as a
#      string, injected after the bundle's "use strict"; (at the head if the
#      prologue is gone).
#
# The switch is read on every page load; the Extra settings handlers call
# globalThis.__cdbSystemInfoRefresh() after a change, so it applies live and
# switching it off removes the section.
#
# The side panel anchors are remote claude.ai code no build can see; they are
# re-checked at run time (baseline/SYSTEM_INFO_ANCHORS.md) and logged as
# "[cdb-system-info] ..." in claude.ai-web.log; main-process lines go to
# claude-patches.log as "[system-info] ...".
#
# Idempotency: a rerun requires the exact current injection to be present once.

import std/[os, strutils]

const MAIN_JS = staticRead("../../js/system_info_main.js")
const PAGE_JS = staticRead("../../js/system_info_page.js")
const MARKER = "/*__CDB_SYSTEM_INFO__*/"
const PLACEHOLDER_PAGE = "\"__CDB_SYSTEM_INFO_PAGE_SRC__\""
const STRICT = "\"use strict\";"

proc escapeJs(s: string): string =
  result = s
  result = result.replace("\\", "\\\\")
  result = result.replace("\"", "\\\"")
  result = result.replace("\n", "\\n")
  result = result.replace("\r", "")

proc injection(): string =
  if MAIN_JS.count(PLACEHOLDER_PAGE) != 1 or MAIN_JS.count(MARKER) != 1:
    raise newException(ValueError, "main module lost its placeholder or its marker")
  for c in PAGE_JS:
    if ord(c) > 127:
      raise newException(ValueError, "page module must be ASCII")
  result = MAIN_JS.replace(PLACEHOLDER_PAGE, "\"" & escapeJs(PAGE_JS) & "\"")

proc apply*(input: string): string =
  const EXPECTED_PATCHES = 1
  var patchesApplied = 0
  let code = injection()
  if MARKER in input:
    # Positive end state: our exact, current injection, once. Later prefix
    # injections may sit between it and the prologue.
    if input.count(MARKER) != 1 or input.count(code) != 1:
      raise newException(ValueError, "injection stale or duplicated")
    echo "  [OK] System info: injection already present (idempotent)"
    return input
  # A: after the directive prologue, or at the head when there is none.
  if input.startsWith(STRICT):
    result = STRICT & code & input[STRICT.len .. ^1]
  else:
    result = code & input
  if result.count(MARKER) == 1 and result.count(code) == 1:
    inc patchesApplied
  if patchesApplied != EXPECTED_PATCHES:
    raise newException(
      ValueError, $patchesApplied & "/" & $EXPECTED_PATCHES & " sub-patches applied"
    )
  echo "  [OK] System info: main module injected (1/1)"

when isMainModule:
  if paramCount() != 1:
    quit("Usage: add_feature_system_info <index.js>", 1)
  let file = paramStr(1)
  echo "=== Patch: add_feature_system_info ==="
  if not fileExists(file):
    quit("  [FAIL] File not found: " & file, 1)
  try:
    let input = readFile(file)
    let output = apply(input)
    if output != input:
      writeFile(file, output)
  except ValueError as e:
    quit("  [FAIL] System info: " & e.msg, 1)
