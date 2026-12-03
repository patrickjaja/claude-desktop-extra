# @patch-target: app.asar.contents/.vite/build/index.js
# @patch-type: nim
#
# Panel tabs for the Code tab's side panel: switches it to upstream's OWN tabbed
# mode (tab row, + menu, empty-panel launcher) while the Settings switch is on.
# Injects js/panel_tabs_main.js with js/panel_tabs_upstream.js embedded as the
# page script. Counterpart preload bridge: patches/add_feature_panel_tabs_bridge.nim.
#
# Break risk: VERY LOW for the injection (stable "use strict"; anchor, no regex
# on minified code). The page half finds the side-pane store through remote
# claude.ai fibers and degrades to upstream's tiled layout on a redeploy.

import std/[os, strutils]

const MAIN_JS = staticRead("../../js/panel_tabs_main.js")
const UPSTREAM_JS = staticRead("../../js/panel_tabs_upstream.js")

const MARKER = "__CDB_PANEL_TABS__"
const PLACEHOLDER = "\"__CDB_TABS_PAGE_SRC__\""

proc escapeJs(s: string): string =
  result = s
  result = result.replace("\\", "\\\\")
  result = result.replace("\"", "\\\"")
  result = result.replace("\n", "\\n")
  result = result.replace("\r", "")

proc buildInjection(): string =
  if PLACEHOLDER notin MAIN_JS:
    raise newException(ValueError, "panel_tabs_main.js lost its page-src placeholder")
  let pageSrc =
    UPSTREAM_JS & "\n;\nif(window.__cdbTabsUpstream)window.__cdbTabsUpstream.start();\n"
  MAIN_JS.replace(PLACEHOLDER, "\"" & escapeJs(pageSrc) & "\"")

proc apply*(input: string): string =
  result = input
  # Idempotency: positive end-state assertion (Rule 6).
  if MARKER in result:
    echo "  [OK] panel tabs: injection already present (idempotent)"
    return
  let injection = buildInjection()
  let strictPrefix = "\"use strict\";"
  if result.startsWith(strictPrefix):
    result = strictPrefix & injection & result[strictPrefix.len .. ^1]
    echo "  [OK] panel tabs injected after \"use strict\""
  else:
    result = injection & result
    echo "  [OK] panel tabs prepended"
  if MARKER notin result:
    echo "  [FAIL] panel tabs: injection not present after patching"
    quit(1)

when isMainModule:
  if paramCount() != 1:
    echo "Usage: add_feature_panel_tabs <path_to_index.js>"
    quit(1)
  let filePath = paramStr(1)
  echo "=== Patch: add_feature_panel_tabs ==="
  echo "  Target: " & filePath
  if not fileExists(filePath):
    echo "  [FAIL] File not found: " & filePath
    quit(1)
  let input = readFile(filePath)
  let output = apply(input)
  if output != input:
    writeFile(filePath, output)
    echo "  [PASS] panel tabs applied"
  else:
    if MARKER notin output:
      echo "  [FAIL] No changes made and injection is absent"
      quit(1)
    echo "  [OK] Already applied (no changes needed)"
