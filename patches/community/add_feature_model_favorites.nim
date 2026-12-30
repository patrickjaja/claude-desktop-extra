# @patch-target: app.asar.contents/.vite/build/index.js
# @patch-type: nim
#
# Model favorites bar on the Code tab (community switch modelFavorites).
#
# This patch injects a main-process module that runs a page script in every
# claude.ai / claude.com and 3P app://localhost page; on the Code tab the script
# adds one button per favorite model next to the composer and switches through
# the callbacks upstream's own model menu uses.
#
# One sub-patch:
#   A  js/model_favorites_main.js, with js/model_favorites_page.js and
#      js/model_favorites.css embedded as strings, injected after the bundle's
#      "use strict"; (at the head if the prologue is gone).
#
# No regex on minified code. The page half keys off remote claude.ai code
# ([data-cds="ModelSelector"] and its React props) and degrades to no bar, with
# a "[cdb-model-favorites] ..." line in claude.ai-web.log.
#
# Idempotency: a rerun requires the exact current injection to be present once.

import std/[os, strutils]

const MAIN_JS = staticRead("../../js/model_favorites_main.js")
const PAGE_JS = staticRead("../../js/model_favorites_page.js")
const PAGE_CSS = staticRead("../../js/model_favorites.css")
const MARKER = "/*__CDB_MODEL_FAVORITES__*/"
const PLACEHOLDER_PAGE = "\"__CDB_MODEL_FAVORITES_PAGE_SRC__\""
const PLACEHOLDER_CSS = "\"__CDB_MODEL_FAVORITES_CSS__\""
const STRICT = "\"use strict\";"

proc escapeJs(s: string): string =
  result = s
  result = result.replace("\\", "\\\\")
  result = result.replace("\"", "\\\"")
  result = result.replace("\n", "\\n")
  result = result.replace("\r", "")

proc injection(): string =
  if MAIN_JS.count(PLACEHOLDER_PAGE) != 1 or MAIN_JS.count(PLACEHOLDER_CSS) != 1 or
      MAIN_JS.count(MARKER) != 1:
    raise newException(ValueError, "main module lost a placeholder or its marker")
  for c in PAGE_JS:
    if ord(c) > 127:
      raise newException(ValueError, "page module must be ASCII")
  for c in PAGE_CSS:
    if ord(c) > 127:
      raise newException(ValueError, "stylesheet must be ASCII")
  result = MAIN_JS
  result = result.replace(PLACEHOLDER_PAGE, "\"" & escapeJs(PAGE_JS) & "\"")
  result = result.replace(PLACEHOLDER_CSS, "\"" & escapeJs(PAGE_CSS) & "\"")

proc apply*(input: string): string =
  const EXPECTED_PATCHES = 1
  var patchesApplied = 0
  let code = injection()
  if MARKER in input:
    # Positive end state: our exact, current injection, once. Later prefix
    # injections (GitHub alerts, ...) may sit between it and the prologue.
    if input.count(MARKER) != 1 or input.count(code) != 1:
      raise newException(ValueError, "injection stale or duplicated")
    echo "  [OK] Model favorites: injection already present (idempotent)"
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
  echo "  [OK] Model favorites: main module injected (1/1)"

when isMainModule:
  if paramCount() != 1:
    quit("Usage: add_feature_model_favorites <index.js>", 1)
  let file = paramStr(1)
  echo "=== Patch: add_feature_model_favorites ==="
  if not fileExists(file):
    quit("  [FAIL] File not found: " & file, 1)
  try:
    let input = readFile(file)
    let output = apply(input)
    if output != input:
      writeFile(file, output)
  except ValueError as e:
    quit("  [FAIL] Model favorites: " & e.msg, 1)
