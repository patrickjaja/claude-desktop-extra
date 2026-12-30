# @patch-target: app.asar.contents/.vite/build/index.js
# @patch-type: nim
#
# Instruction presets (community switch preferencePresets.enabled, off by default).
#
# A small button with the Extra mark beside Anthropic's "Instructions for Claude"
# field swaps the account's text for one of the user's saved texts. The account is
# written to only after a click on an entry of that menu.
#
# One sub-patch:
#   A  js/prefs_presets_main.js, with js/prefs_presets_page.js embedded as a
#      string, injected after the bundle's leading "use strict"; (no prologue is a
#      failure). It registers with the chat page kit
#      (patches/core/add_feature_chat_page_kit.nim), which reads the switch and runs
#      the page script; without the kit it does nothing.
#
# The page anchors are remote claude.ai code no build can see; they are listed in
# baseline/PREFS_PRESETS_ANCHORS.md and reported at run time as
# "[cdb-prefs-presets] <key>: ..." in claude.ai-web.log.
#
# Idempotency: a rerun requires the exact current injection to be present once.

import std/[os, strutils]

const MAIN_JS = staticRead("../../js/prefs_presets_main.js")
const PAGE_JS = staticRead("../../js/prefs_presets_page.js")
const MARKER = "/*__CDB_PREFS_PRESETS__*/"
const PLACEHOLDER_PAGE = "\"__CDB_PREFS_PRESETS_PAGE_SRC__\""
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
      raise newException(ValueError, "page script must be ASCII")
  result = MAIN_JS.replace(PLACEHOLDER_PAGE, "\"" & escapeJs(PAGE_JS) & "\"")

proc apply*(input: string): string =
  const EXPECTED_PATCHES = 1
  var patchesApplied = 0
  let code = injection()
  if MARKER in input:
    # Positive end state: our exact, current injection, once.
    if input.count(MARKER) != 1 or input.count(code) != 1:
      raise newException(ValueError, "injection stale or duplicated")
    echo "  [OK] Instruction presets: injection already present (idempotent)"
    return input
  # A: after the directive prologue.
  if not input.startsWith(STRICT):
    raise newException(ValueError, "the bundle no longer starts with " & STRICT)
  result = STRICT & code & input[STRICT.len .. ^1]
  if result.count(MARKER) == 1 and result.count(code) == 1:
    inc patchesApplied
  if patchesApplied != EXPECTED_PATCHES:
    raise newException(
      ValueError, $patchesApplied & "/" & $EXPECTED_PATCHES & " sub-patches applied"
    )
  echo "  [OK] Instruction presets: main module injected (1/1)"

when isMainModule:
  if paramCount() != 1:
    quit("Usage: add_feature_prefs_presets <index.js>", 1)
  let file = paramStr(1)
  echo "=== Patch: add_feature_prefs_presets ==="
  if not fileExists(file):
    quit("  [FAIL] File not found: " & file, 1)
  try:
    let input = readFile(file)
    let output = apply(input)
    if output != input:
      writeFile(file, output)
  except ValueError as e:
    quit("  [FAIL] Instruction presets: " & e.msg, 1)
