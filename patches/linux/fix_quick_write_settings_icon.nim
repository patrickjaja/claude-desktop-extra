# @patch-target: app.asar.contents/.vite/build/index.js
# @patch-type: nim
#
# Rainbow "Extra" mark in upstream's Settings > Desktop app > Quick write
# section (1P mode, Linux on Wayland, always on; issue #394). Where our Wayland
# route behaves differently from upstream's X11 one, the mark
# opens a small panel inside that section with the open setup steps and what
# differs on this desktop, and a star sits beside a key dropdown that has no
# effect here. Where Anthropic's own Wayland route waits for its rollout flag
# (GNOME), the panel holds one opt-in switch, off by default, that writes the same
# flag override as Settings > Extra > Anthropic; no gate is rewritten for it.
# Where both versions can run (KDE, GNOME) the panel also asks which one should.
# Nothing is drawn on X11 and no upstream control is changed.
#
# One sub-patch:
#   A  js/quick_write_settings_icon_main.js, with
#      js/quick_write_settings_icon_page.js embedded as a string, injected
#      after the bundle's "use strict"; (at the head if the prologue is gone).
#      Main runs the page script in claude.ai / claude.com pages on dom-ready.
#
# The page's anchors are remote claude.ai code that no build can see; they are
# checked at run time ("[cdb-quick-write-ui] anchor: <key>" in
# claude.ai-web.log) and listed in baseline/QUICK_WRITE_SETTINGS_ANCHORS.md. The
# facts come over cdb-quick-write:status / :recheck (js/extra_settings_main.js).
#
# Idempotency: a rerun requires the exact current injection to be present once.

import std/[os, strutils]

const MAIN_JS = staticRead("../../js/quick_write_settings_icon_main.js")
const PAGE_JS = staticRead("../../js/quick_write_settings_icon_page.js")
const MARKER = "/*__CDB_QUICK_WRITE_ICON__*/"
const PLACEHOLDER = "\"__CDB_QUICK_WRITE_ICON_PAGE_SRC__\""
const STRICT = "\"use strict\";"

proc escapeJs(s: string): string =
  result = s
  result = result.replace("\\", "\\\\")
  result = result.replace("\"", "\\\"")
  result = result.replace("\n", "\\n")
  result = result.replace("\r", "")

proc injection(): string =
  if MAIN_JS.count(PLACEHOLDER) != 1 or MAIN_JS.count(MARKER) != 1:
    raise newException(ValueError, "main module lost its placeholder or marker")
  for c in PAGE_JS:
    if ord(c) > 127:
      raise newException(ValueError, "page module must be ASCII")
  MAIN_JS.replace(PLACEHOLDER, "\"" & escapeJs(PAGE_JS) & "\"")

proc apply*(input: string): string =
  const EXPECTED_PATCHES = 1
  var patchesApplied = 0
  let code = injection()
  if MARKER in input:
    # Positive end state: our exact, current injection, once. Later prefix
    # injections (GitHub alerts, ...) may sit between it and the prologue.
    if input.count(MARKER) != 1 or input.count(code) != 1:
      raise newException(ValueError, "injection stale or duplicated")
    echo "  [OK] Quick write settings mark: injection already present (idempotent)"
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
  echo "  [OK] Quick write settings mark: main module injected (1/1)"

when isMainModule:
  if paramCount() != 1:
    quit("Usage: fix_quick_write_settings_icon <index.js>", 1)
  let file = paramStr(1)
  echo "=== Patch: fix_quick_write_settings_icon ==="
  if not fileExists(file):
    quit("  [FAIL] File not found: " & file, 1)
  try:
    let input = readFile(file)
    let output = apply(input)
    if output != input:
      writeFile(file, output)
  except ValueError as e:
    quit("  [FAIL] Quick write settings mark: " & e.msg, 1)
