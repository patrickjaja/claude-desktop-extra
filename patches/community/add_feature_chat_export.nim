# @patch-target: app.asar.contents/.vite/build/index.js
# @patch-type: nim
#
# Export chat (community switch chatExport, off by default): saves the open
# claude.ai chat as Markdown, HTML or JSON, from an entry in the chat's title
# menu or from a shortcut action. It only reads the chat.
#
# One sub-patch:
#   A  js/chat_export_main.js, injected after the bundle's leading "use strict";
#      (no prologue is a failure). It registers with the chat page kit
#      (add_feature_chat_page_kit), in either order. Its page source is
#      js/chat_export_format.js followed by js/chat_export_page.js in one
#      closure, so the formatter is a local name there and no global.
#
# With the switch off the kit puts nothing into the page. The menu's anchors are
# remote claude.ai code no build can see; they are listed in
# baseline/CHAT_EXPORT_ANCHORS.md and reported at run time as
# "[cdb-chat-export] <key>: ..." in claude.ai-web.log.
#
# Idempotency: a rerun requires the exact current injection to be present once.

import std/[os, strutils]

const MAIN_JS = staticRead("../../js/chat_export_main.js")
const FORMAT_JS = staticRead("../../js/chat_export_format.js")
const PAGE_JS = staticRead("../../js/chat_export_page.js")
const MARKER = "/*__CDB_CHAT_EXPORT__*/"
const PLACEHOLDER_PAGE = "\"__CDB_CHAT_EXPORT_PAGE_SRC__\""
const STRICT = "\"use strict\";"
# `module` is a parameter without a value: the formatter exports itself to Node
# when there is one, and a page's global of that name is none of its business.
const PAGE_HEAD = "(function (module) {\n\"use strict\";\n"
const PAGE_TAIL = "\n})();\n"

proc escapeJs(s: string): string =
  result = s
  result = result.replace("\\", "\\\\")
  result = result.replace("\"", "\\\"")
  result = result.replace("\n", "\\n")
  result = result.replace("\r", "")

proc injection(): string =
  if MAIN_JS.count(PLACEHOLDER_PAGE) != 1 or MAIN_JS.count(MARKER) != 1:
    raise newException(ValueError, "main module lost its placeholder or its marker")
  if "var chatExportFormat = " notin FORMAT_JS or
      "chatExportFormat.formatChatExport(" notin PAGE_JS:
    raise newException(ValueError, "the page half no longer uses the formatter by name")
  let page = PAGE_HEAD & FORMAT_JS & "\n" & PAGE_JS & PAGE_TAIL
  for c in page:
    if ord(c) > 127:
      raise newException(ValueError, "page source must be ASCII")
  result = MAIN_JS.replace(PLACEHOLDER_PAGE, "\"" & escapeJs(page) & "\"")

proc apply*(input: string): string =
  const EXPECTED_PATCHES = 1
  var patchesApplied = 0
  let code = injection()
  if MARKER in input:
    # Positive end state: our exact, current injection, once.
    if input.count(MARKER) != 1 or input.count(code) != 1:
      raise newException(ValueError, "injection stale or duplicated")
    echo "  [OK] Export chat: injection already present (idempotent)"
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
  echo "  [OK] Export chat: main module injected (1/1)"

when isMainModule:
  if paramCount() != 1:
    quit("Usage: add_feature_chat_export <index.js>", 1)
  let file = paramStr(1)
  echo "=== Patch: add_feature_chat_export ==="
  if not fileExists(file):
    quit("  [FAIL] File not found: " & file, 1)
  try:
    let input = readFile(file)
    let output = apply(input)
    if output != input:
      writeFile(file, output)
  except ValueError as e:
    quit("  [FAIL] Export chat: " & e.msg, 1)
