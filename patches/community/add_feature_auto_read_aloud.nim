# @patch-target: app.asar.contents/.vite/build/index.js
# @patch-type: nim
#
# Read replies aloud (issue #351, community switch autoReadAloud, off by default).
# Each reply that finished normally is read aloud once, by pressing Anthropic's own
# Read aloud control for it, in Chat and Code sessions. Cowork replies stay silent until
# somebody has measured how they end (COWORK_MEASURED in js/auto_read_aloud_page.js).
#
# One sub-patch:
#   A  js/auto_read_aloud_main.js, with js/auto_read_aloud_rules.js and
#      js/auto_read_aloud_page.js (in this order) embedded as one string, injected
#      after the bundle's leading "use strict"; (no prologue is a failure). It
#      registers with the chat page kit (add_feature_chat_page_kit), which reads
#      the switch and runs the page script. Without that patch nothing happens.
#
# The page anchors are remote claude.ai code no build can see; they are listed in
# baseline/AUTO_READ_ANCHORS.md and baseline/CHAT_FEATURES_ANCHORS.md and reported
# at run time as "[cdb-auto-read] <reason>: ..." in claude.ai-web.log.
#
# Idempotency: a rerun requires the exact current injection to be present once.

import std/[os, strutils]

const MAIN_JS = staticRead("../../js/auto_read_aloud_main.js")
const RULES_JS = staticRead("../../js/auto_read_aloud_rules.js")
const PAGE_JS = staticRead("../../js/auto_read_aloud_page.js")
const MARKER = "/*__CDB_AUTO_READ_ALOUD__*/"
const PLACEHOLDER_PAGE = "\"__CDB_AUTO_READ_ALOUD_PAGE_SRC__\""
const RULES_DEF = "function createAutoReadRules("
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
  if RULES_JS.count(RULES_DEF) != 1 or PAGE_JS.count("createAutoReadRules()") != 1:
    raise newException(ValueError, "rules and page script no longer fit together")
  let page = RULES_JS & "\n" & PAGE_JS
  for c in page:
    if ord(c) > 127:
      raise newException(ValueError, "rules and page script must be ASCII")
  result = MAIN_JS.replace(PLACEHOLDER_PAGE, "\"" & escapeJs(page) & "\"")

proc apply*(input: string): string =
  const EXPECTED_PATCHES = 1
  var patchesApplied = 0
  let code = injection()
  if MARKER in input:
    # Positive end state: our exact, current injection, once.
    if input.count(MARKER) != 1 or input.count(code) != 1:
      raise newException(ValueError, "injection stale or duplicated")
    echo "  [OK] Read replies aloud: injection already present (idempotent)"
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
  echo "  [OK] Read replies aloud: main module injected (1/1)"

when isMainModule:
  if paramCount() != 1:
    quit("Usage: add_feature_auto_read_aloud <index.js>", 1)
  let file = paramStr(1)
  echo "=== Patch: add_feature_auto_read_aloud ==="
  if not fileExists(file):
    quit("  [FAIL] File not found: " & file, 1)
  try:
    let input = readFile(file)
    let output = apply(input)
    if output != input:
      writeFile(file, output)
  except ValueError as e:
    quit("  [FAIL] Read replies aloud: " & e.msg, 1)
