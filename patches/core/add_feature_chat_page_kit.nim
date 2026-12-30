# @patch-target: app.asar.contents/.vite/build/index.js
# @patch-type: nim
#
# Chat page kit: shared plumbing for the features that work inside a chat (read
# replies aloud, export a chat, jump between own messages, instruction presets).
# It changes nothing by itself: a page gets the helper only while at least one
# registered feature is switched on.
#
# One sub-patch:
#   A  js/chat_page_kit_main.js, with js/chat_page_kit_page.js embedded as a
#      string, injected after the bundle's leading "use strict"; (no prologue is
#      a failure). It defines globalThis.__cdbPageFeature and takes over the
#      registration queue globalThis.__cdbPageFeatureQ, which features fill in
#      either order.
#
# The page anchors are remote claude.ai code no build can see; they are listed in
# baseline/CHAT_FEATURES_ANCHORS.md and reported at run time as
# "[cdb-chat-kit] <key>: ..." in claude.ai-web.log. Main-process lines go to
# claude-patches.log as "[chat-kit] ...".
#
# Idempotency: the marker is the line that DEFINES the runtime global, because
# features injected earlier mention its name. A rerun requires the exact current
# injection to be present once.

import std/[os, strutils]

const MAIN_JS = staticRead("../../js/chat_page_kit_main.js")
const PAGE_JS = staticRead("../../js/chat_page_kit_page.js")
const MARKER = "globalThis.__cdbPageFeature = Object.freeze("
const PLACEHOLDER_PAGE = "\"__CDB_CHAT_PAGE_KIT_PAGE_SRC__\""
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
      raise newException(ValueError, "page helper must be ASCII")
  result = MAIN_JS.replace(PLACEHOLDER_PAGE, "\"" & escapeJs(PAGE_JS) & "\"")

proc apply*(input: string): string =
  const EXPECTED_PATCHES = 1
  var patchesApplied = 0
  let code = injection()
  if MARKER in input:
    # Positive end state: our exact, current injection, once.
    if input.count(MARKER) != 1 or input.count(code) != 1:
      raise newException(ValueError, "injection stale or duplicated")
    echo "  [OK] Chat page kit: injection already present (idempotent)"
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
  echo "  [OK] Chat page kit: main module injected (1/1)"

when isMainModule:
  if paramCount() != 1:
    quit("Usage: add_feature_chat_page_kit <index.js>", 1)
  let file = paramStr(1)
  echo "=== Patch: add_feature_chat_page_kit ==="
  if not fileExists(file):
    quit("  [FAIL] File not found: " & file, 1)
  try:
    let input = readFile(file)
    let output = apply(input)
    if output != input:
      writeFile(file, output)
  except ValueError as e:
    quit("  [FAIL] Chat page kit: " & e.msg, 1)
