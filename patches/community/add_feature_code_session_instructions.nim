# @patch-target: app.asar.contents/.vite/build/index.js
# @patch-type: nim
#
# Code session instructions (Community editor, empty by default).
#
# Lets the user add their own text to the system prompt of every new Code
# session, the way `--append-system-prompt` does for the CLI. The idea comes
# from tweakcc's system prompt customization (Piebald-AI/tweakcc, MIT), which
# rewrites the CLI bundle; here nothing of Anthropic's prompt is replaced, the
# text is only appended through the app's own session options.
#
# One sub-patch:
#   A. Right after the Code session manager sets the new session's
#      `systemPrompt` option:
#        $.systemPrompt=ee?{type:"custom",prompt:ee+Go.append,snapshot:!1}
#          :{type:"preset",preset:"claude_code",append:Go.append||void 0,snapshot:Ze}
#      call globalThis.__cdbCodeSessionInstructions?.($) (defined in
#      js/extra_settings_main.js). It appends the saved text in the same shapes
#      upstream uses for its organization instructions, which it appends on the
#      next statement, so those stay last. With no saved text it returns
#      without touching the options: the session is exactly upstream's. Side
#      chats (spawnReadOnlyFork) build their own systemPrompt and are left out.
#
# Break risk: LOW. The anchor is the literal object shapes the Agent SDK
# defines (`type:"custom"`, `preset:"claude_code"`, `.append`, `snapshot`), with
# minified names matched by [\w$]+, required exactly once. To find it again:
# grep -ao '.\{40\}systemPrompt=[^;]\{0,200\}preset:"claude_code"' index*.js

import std/os
import regex

let siteRe =
  re2"""([\w$]+)\.systemPrompt=[\w$]+\?\{type:"custom",prompt:[\w$]+\+[\w$]+\.append,snapshot:!1\}:\{type:"preset",preset:"claude_code",append:[\w$]+\.append\|\|void 0,snapshot:[\w$]+\}"""
let endStateRe =
  re2"""([\w$]+)\.systemPrompt=[\w$]+\?\{type:"custom",prompt:[\w$]+\+[\w$]+\.append,snapshot:!1\}:\{type:"preset",preset:"claude_code",append:[\w$]+\.append\|\|void 0,snapshot:[\w$]+\},globalThis\.__cdbCodeSessionInstructions\?\.\(([\w$]+)\)"""

const EXPECTED_PATCHES = 1 # A

proc endStateCount(s: string): int =
  ## Our call, made with the same options object upstream just assigned.
  for m in s.findAll(endStateRe):
    if s[m.group(0)] == s[m.group(1)]:
      inc result

proc apply*(input: string): string =
  result = input
  var patchesApplied = 0

  let done = endStateCount(result)
  if done == 1:
    echo "  [OK] Code session instructions: call already present (idempotent)"
    inc patchesApplied
  elif done > 1:
    echo "  [FAIL] Code session instructions: call present " & $done &
      " times, expected 1 - re-audit"
  else:
    var count = 0
    result = result.replace(
      siteRe,
      proc(m: RegexMatch2, s: string): string =
        inc count
        s[m.boundaries] & ",globalThis.__cdbCodeSessionInstructions?.(" & s[m.group(0)] &
          ")",
    )
    if count != 1:
      echo "  [FAIL] Code session instructions: expected exactly 1 Code session `systemPrompt=` assignment, found " &
        $count & " - the session options moved; re-audit sub-patch A"
      result = input
    elif endStateCount(result) != 1:
      echo "  [FAIL] Code session instructions: call missing after replacement"
      result = input
    else:
      echo "  [OK] Code session instructions: call added after the session's systemPrompt (1 match)"
      inc patchesApplied

  if patchesApplied < EXPECTED_PATCHES:
    echo "  [FAIL] Only " & $patchesApplied & "/" & $EXPECTED_PATCHES &
      " patches applied"
    quit(1)

when isMainModule:
  if paramCount() != 1:
    echo "Usage: add_feature_code_session_instructions <path_to_index.js>"
    quit(1)
  let filePath = paramStr(1)
  echo "=== Patch: add_feature_code_session_instructions ==="
  if not fileExists(filePath):
    echo "  [FAIL] File not found: " & filePath
    quit(1)
  let input = readFile(filePath)
  let output = apply(input)
  if output != input:
    writeFile(filePath, output)
  echo "  [PASS] Code session instructions"
