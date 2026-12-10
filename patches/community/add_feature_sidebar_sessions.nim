# @patch-target: app.asar.contents/.vite/build/index.js
# @patch-type: nim
#
# Sessions row in the Code tab sidebar (community switch sidebarSessions).
#
# Upstream's sessions list (/epitaxy/sessions, with its Active and Archived
# tabs) is only reachable from the sidebar filter menu -> "View all". This patch
# injects a main-process module that runs a page script in every claude.ai /
# claude.com and 3P app://localhost page (skipping /setup-desktop-3p); on the
# Code tab the script puts a "Sessions" row right after "Search" that opens
# that list through the app's own router.
#
# One sub-patch:
#   A  js/sidebar_sessions_main.js, with js/sidebar_sessions_page.js and
#      js/sidebar_sessions.css embedded as strings, injected after the bundle's
#      "use strict"; (at the head if the prologue is gone).
#
# The switch is read on every page load; the Extra settings handler calls
# globalThis.__cdbSidebarSessionsRefresh() after a change, so it applies live
# and switching it off removes the row.
#
# The sidebar anchors are remote claude.ai code no build can see; they are
# re-checked at run time (baseline/SIDEBAR_SESSIONS_ANCHORS.md) and logged as
# "[cdb-sidebar-sessions] ..." in claude.ai-web.log; main-process lines go to
# claude-patches.log as "[sidebar-sessions] ...".
#
# Idempotency: a rerun requires the exact current injection to be present once.

import std/[os, strutils]

const MAIN_JS = staticRead("../../js/sidebar_sessions_main.js")
const PAGE_JS = staticRead("../../js/sidebar_sessions_page.js")
const PAGE_CSS = staticRead("../../js/sidebar_sessions.css")
const MARKER = "/*__CDB_SIDEBAR_SESSIONS__*/"
const PLACEHOLDER_PAGE = "\"__CDB_SIDEBAR_SESSIONS_PAGE_SRC__\""
const PLACEHOLDER_CSS = "\"__CDB_SIDEBAR_SESSIONS_CSS__\""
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
    # injections (panel tabs, GitHub alerts, ...) may sit between it and the prologue.
    if input.count(MARKER) != 1 or input.count(code) != 1:
      raise newException(ValueError, "injection stale or duplicated")
    echo "  [OK] Sidebar Sessions: injection already present (idempotent)"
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
  echo "  [OK] Sidebar Sessions: main module injected (1/1)"

when isMainModule:
  if paramCount() != 1:
    quit("Usage: add_feature_sidebar_sessions <index.js>", 1)
  let file = paramStr(1)
  echo "=== Patch: add_feature_sidebar_sessions ==="
  if not fileExists(file):
    quit("  [FAIL] File not found: " & file, 1)
  try:
    let input = readFile(file)
    let output = apply(input)
    if output != input:
      writeFile(file, output)
  except ValueError as e:
    quit("  [FAIL] Sidebar Sessions: " & e.msg, 1)
