# @patch-target: app.asar.contents/.vite/build/launcher.js
# @patch-type: nim
#
# Quick write on GNOME Wayland (issue #394): the process that shows the bar.
#
# A Wayland window on GNOME always takes the keyboard and cannot place itself, so
# js/quick_write_wayland.js starts the app's own binary a second time under
# XWayland to show the bar there. launcher.js is package.json's "main" and runs
# before index.pre.js (userData, single-instance lock, crash reporter), so this is
# the one place where such a process can still be something else than the app.
#
# One insertion, right after the leading "use strict":
#   if(process.env.CDB_QW_HUD_HOST==="1"){<js/quick_write_hud_host.js>return}
# Without the variable upstream's launcher runs as it is, byte for byte.

import std/[os, strformat, strutils]

const
  EXPECTED_PATCHES = 1
  HOST_JS = staticRead("../../js/quick_write_hud_host.js")
  STRICT = "\"use strict\";"
  OPEN = "if(process.env.CDB_QW_HUD_HOST===\"1\"){"
  CLOSE = "return}"
  BLOCK = OPEN & HOST_JS & CLOSE
  # Upstream's launcher: still the file that starts the app. The minifier's quotes
  # change between releases.
  NEXT = [
    "require(\"./index.pre.js\")", "require(`./index.pre.js`)",
    "require('./index.pre.js')",
  ]

static:
  doAssert HOST_JS.startsWith("(function __cdbQwHudHost() {")
  doAssert HOST_JS.strip().endsWith("})();")

proc apply*(input: string): string =
  var patchesApplied = 0
  if not input.startsWith(STRICT):
    raise newException(ValueError, "launcher.js does not start with \"use strict\"")
  var starts = 0
  for n in NEXT:
    starts += input.count(n)
  if starts != 1:
    raise newException(
      ValueError,
      &"launcher.js: {starts} x require of index.pre.js, expected 1 - re-audit",
    )
  if input.startsWith(STRICT & BLOCK) and input.count("__cdbQwHudHost") == 1:
    echo "  [OK] host: already present (idempotent)"
    result = input
  elif "CDB_QW_HUD_HOST" in input:
    raise newException(ValueError, "a host is there, but not the current source")
  else:
    result = STRICT & BLOCK & input[STRICT.len .. ^1]
    if not result.endsWith(input[STRICT.len .. ^1]) or
        result.count("__cdbQwHudHost") != 1:
      raise newException(ValueError, "the host is not there once after the insertion")
    echo "  [OK] host: inserted at the head of launcher.js"
  inc patchesApplied
  if patchesApplied != EXPECTED_PATCHES:
    raise newException(
      ValueError, &"only {patchesApplied}/{EXPECTED_PATCHES} sub-patches applied"
    )

when isMainModule:
  if paramCount() != 1:
    quit("Usage: fix_quick_write_hud_host <path_to_launcher.js>", 1)
  let file = paramStr(1)
  echo "=== Patch: fix_quick_write_hud_host ==="
  echo "  Target: " & file
  if not fileExists(file):
    quit("  [FAIL] File not found: " & file, 1)
  try:
    let input = readFile(file)
    let output = apply(input)
    if output != input:
      writeFile(file, output)
    echo &"  [PASS] Quick write bar host: {EXPECTED_PATCHES}/{EXPECTED_PATCHES}"
  except ValueError as e:
    quit("  [FAIL] " & e.msg, 1)
