# @patch-target: app.asar.contents/.vite/build/index.js
# @patch-type: nim
#
# Fix updater state missing `version` property on Linux.
#
# On Linux, auto-update is disabled (no update URL for Linux), so the updater
# state stays permanently at {status: "idle"} which has no `version` or
# `versionNumber` property. The "ready" state includes both, and the web
# frontend may call `.includes()` on `version` without null-checking, causing:
#
#   TypeError: Cannot read properties of undefined (reading 'includes')
#
# This patch adds `version:"",versionNumber:""` to the idle state return so
# downstream code always has a defined string to work with.

import std/[os]
import regex

proc apply*(input: string): string =
  # Since v5.1231.0 the idle case is a ternary on the Low Data hold:
  #   case`idle`:return e.heldOnLowData===void 0
  #     ?{status:X.Idle}
  #     :{status:X.Idle,versionNumber:e.heldOnLowData,heldOnLowData:!0,heldOnExpensiveNetwork:...}
  # Since v19.9903.0 an admin hold wraps that ternary:
  #   case"idle":return e.heldForAdmin===void 0
  #     ?e.heldOnLowData===void 0?{status:X.Idle}:{...,heldOnLowData:!0,...}
  #     :{status:X.Idle,versionNumber:e.heldForAdmin,heldForAdmin:!0}
  # (the `heldForAdmin===void 0?` prefix is optional in both patterns below).
  # The plain branch is the only one reachable on Linux (both holds need a
  # discovered update), and it is the one without version/versionNumber, so
  # that is the branch we extend. The held branches already carry a string
  # versionNumber and are left alone.
  # Check if already patched (positive assertion of OUR injected end-state).
  let already =
    re2"""case["`]idle["`]:return (?:[\w$]+\.heldForAdmin===void 0\?)?[\w$]+\.heldOnLowData===void 0\?\{status:[\w$]+(?:\.[\w$]+)+,version:"",versionNumber:""\}:\{status:[\w$]+(?:\.[\w$]+)+,versionNumber:[\w$]+\.heldOnLowData,heldOnLowData:!0"""
  if input.contains(already):
    echo "  [OK] Updater idle state: already patched (skipped)"
    return input

  # Pattern: case`idle`:return e.heldOnLowData===void 0?{status:<ns>.Idle}:{status:<ns>.Idle,versionNumber:e.heldOnLowData,heldOnLowData:!0
  # Add version:"",versionNumber:"" before the closing brace of the plain branch.
  let pattern =
    re2"""(case["`]idle["`]:return (?:[\w$]+\.heldForAdmin===void 0\?)?[\w$]+\.heldOnLowData===void 0\?\{status:[\w$]+(?:\.[\w$]+)+)(\}:\{status:[\w$]+(?:\.[\w$]+)+,versionNumber:[\w$]+\.heldOnLowData,heldOnLowData:!0)"""
  var count = 0
  result = input.replace(
    pattern,
    proc(m: RegexMatch2, s: string): string =
      inc count
      s[m.group(0)] & ",version:\"\",versionNumber:\"\"" & s[m.group(1)],
  )
  if count == 1:
    echo "  [OK] Updater idle state: added version/versionNumber (1 match)"
  else:
    echo "  [FAIL] Updater idle state: " & $count & " matches, expected 1"
    quit(1)

when isMainModule:
  if paramCount() != 1:
    echo "Usage: fix_updater_state_linux <path_to_index.js>"
    quit(1)
  let filePath = paramStr(1)
  echo "=== Patch: fix_updater_state_linux ==="
  echo "  Target: " & filePath
  if not fileExists(filePath):
    echo "  [FAIL] File not found: " & filePath
    quit(1)
  let input = readFile(filePath)
  let output = apply(input)
  if output != input:
    writeFile(filePath, output)
