# @patch-target: app.asar.contents/.vite/build/index.js
# @patch-type: nim
#
# Custom keyboard shortcuts for Voice mode, New voice chat, Read aloud, Send
# now on queued messages (issues #350, #352), Cancel Quick write (#394), and
# Stop Computer Use.
#
# Sub-patches (names as of v19.39161.7):
#   A  injects js/custom_shortcuts_main.js (with js/custom_shortcuts_page.js
#      embedded) after the bundle's "use strict"; prologue (at the head if absent).
#   B  Cancel Quick write: upstream's Quick write controller (class `Re`, X11 and
#      Wayland alike) is kept where the action finds it:
#        n.initSableOtter(o,(async()=>!0))}exports.initSableOtterLinux=rt
#        -> n.initSableOtter(globalThis.__cdbQuickWriteController=o,(async()=>!0))
#      A reference, nothing else: only the action reads it, so with the switch
#      off or no key set upstream runs as before. B also asserts the members of
#      that controller the action relies on (ENGINE); a renamed one stops the
#      build instead of leaving a shortcut that does nothing.
#   C  Stop Computer Use: upstream's "stop every holder" is kept where the action
#      finds it, as a statement right after `nTi`, the way its Escape goes:
#        function eTi(){if(yI>0){yI--,R.debug("[cu-esc] escape absorbed
#          (model-synthesized)");return}nTi()}
#        function nTi(){(!Jwi||rTi(Jwi,"[cu-esc] escape pressed").length===0)
#          &&R.debug("[cu-esc] escape with no holder, dropping")}
#        -> globalThis.__cdbCuStopAll=e=>Jwi?rTi(Jwi,e):[];
#      rTi(stop, why) stops the lock holder and every single-app holder and
#      returns their session ids; Jwi is the stop callback, unset until the main
#      window is up. Nothing calls the export but the action, so upstream runs as
#      before. C asserts that eTi falls through to nTi, that rTi walks both kinds
#      of holders, and that Jwi is set together with the cuLockChanged listener.
#      Independent of add_feature_cu_escape_abort (runs before) and
#      fix_computer_use_linux (runs after): neither touches these functions.
#
# Settings are persisted under `customShortcuts` in
# <userData>/claude-desktop-extra.json (.jsonc overrides and locks per field)
# and configured in Settings -> Extra -> Custom Shortcuts (plus the Community
# Features switch). Off and unbound by default; leaving shortcuts off or clear
# leaves upstream behavior untouched.
#
# The page executor relies on remote claude.ai anchors checked at runtime and
# logged as "[cdb-shortcuts] ..." (baseline/CUSTOM_SHORTCUTS_ANCHORS.md).

import std/[os, strutils, json]
import regex

const MAIN_JS = staticRead("../../js/custom_shortcuts_main.js")
const PAGE_JS = staticRead("../../js/custom_shortcuts_page.js")

const MARKER = "/*__CDB_CUSTOM_SHORTCUTS__*/"
const PLACEHOLDER = "\"__CDB_SHORTCUTS_PAGE_SRC__\""
const STRICT = "\"use strict\";"
const DEFINE_MARKER = "globalThis.__cdbCustomShortcuts = Object.freeze("

const MARKERS =
  [MARKER, "\"cdb-shortcuts:pref-read\"", "\"cdb-shortcuts:bind\"", DEFINE_MARKER]

const
  CONTROLLER = "globalThis.__cdbQuickWriteController="
  # Groups: 0 the glue chunk, 1 the controller, 2 what follows.
  INIT_OLD =
    re2"""([\w$]+)\.initSableOtter\(([\w$]+)(,\(async\(\)=>!0\)\)\}exports\.initSableOtterLinux=)"""
  INIT_NEW =
    re2"""[\w$]+\.initSableOtter\(globalThis\.__cdbQuickWriteController=[\w$]+,\(async\(\)=>!0\)\)\}exports\.initSableOtterLinux="""
  ENGINE = [
    ("nativeEvent()", re2"""nativeEvent\([\w$]+\)\{[\w$]+\.kind===["`]hold["`]"""),
    ("a stray key", re2"""\.kind===["`]stray["`]\?\(this\.hold\.strayed=!0,"""),
    (
      "a stray hold is not started",
      re2"""async start\([\w$]+,[\w$]+\)\{let [\w$]+=this\.hold;if\([\w$]+\.strayed\)return["`]busy["`]""",
    ),
    (
      "a hold begins and ends",
      re2"""this\.hold=\{key:[\w$]+\.key,from:Date\.now\(\),until:null,strayed:!1\}:\(this\.hold\.until=Date\.now\(\),""",
    ),
    (
      "cancelQuietly()",
      re2"""cancelQuietly\([\w$]+\)\{let [\w$]+=this\.close\(\);["`]context["`]in [\w$]+&&""",
    ),
    (
      "close()",
      re2"""close\(\)\{let [\w$]+=this\.state,[\w$]+=this\.hud\.focused;return this\.toIdle\(\),this\.clearPendingEdit\(\),this\.hud\.hide\(\),""",
    ),
    ("hold", re2"""this\.hold=\{key:["`]talk["`],from:0,until:null,strayed:!1\}"""),
    (
      "toIdle()",
      re2"""this\.state=\{kind:["`]idle["`]\},this\.away=null,this\.stopWatchingForeground\(\),this\.disarm\(\)\}""",
    ),
  ]

proc esc(name: string): string =
  ## A minified identifier ([\w$]+) as a literal regex.
  name.replace("$", "\\$")

const
  STOP_MARKER = "globalThis.__cdbCuStopAll="
  # Groups: 0 nTi, 1 the stop callback, 2 rTi, 3 the callback again.
  ESC_STOP =
    re2"""function ([\w$]+)\(\)\{\(!([\w$]+)\|\|([\w$]+)\(([\w$]+),["'`]\[cu-esc\] escape pressed["'`]\)\.length===0\)&&[\w$]+\.debug\(["'`]\[cu-esc\] escape with no holder, dropping["'`]\)\}"""

proc injection(): string =
  if MAIN_JS.count(PLACEHOLDER) != 1 or MAIN_JS.count(MARKER) != 1 or
      MAIN_JS.count(DEFINE_MARKER) != 1:
    raise
      newException(ValueError, "custom_shortcuts_main.js lost a placeholder or marker")
  if PLACEHOLDER in PAGE_JS or MARKER in PAGE_JS:
    raise
      newException(ValueError, "custom_shortcuts_page.js contains a reserved marker")
  result = MAIN_JS.replace(PLACEHOLDER, escapeJson(PAGE_JS))
  if PLACEHOLDER in result:
    raise newException(ValueError, "placeholder survived substitution")

proc markersPresent(s: string): int =
  for m in MARKERS:
    if m in s:
      inc result

proc keepController(s: string): string =
  for (what, re) in ENGINE:
    let n = s.findAll(re).len
    if n != 1:
      raise newException(
        ValueError,
        "B Quick write controller: \"" & what & "\" matched " & $n &
          " times, expected 1 - re-read upstream's engine, then cancelQuickWrite() in js/custom_shortcuts_main.js",
      )
  let ours = s.findAll(INIT_NEW).len
  let old = s.findAll(INIT_OLD)
  if ours == 1 and old.len == 0:
    echo "  [OK] B Quick write controller: already kept (idempotent)"
    return s
  if ours != 0 or old.len != 1:
    raise newException(
      ValueError,
      "B Quick write controller: expected 1 upstream site, found " & $old.len & " (and " &
        $ours & " patched)",
    )
  let m = old[0]
  result =
    s[0 ..< m.boundaries.a] & s[m.group(0)] & ".initSableOtter(" & CONTROLLER &
    s[m.group(1)] & s[m.group(2)] & s[m.boundaries.b + 1 .. ^1]
  if result.findAll(INIT_NEW).len != 1 or result.findAll(INIT_OLD).len != 0:
    raise
      newException(ValueError, "B Quick write controller: not there after the rewrite")
  echo "  [OK] B Quick write controller: kept (1 site)"

proc keepStopAll(s: string): string =
  proc once(what: string, pat: Regex2) =
    let n = s.findAll(pat).len
    if n != 1:
      raise newException(
        ValueError,
        "C Computer Use stop: " & what & " matched " & $n &
          " times, expected 1 - re-read upstream's [cu-esc] code, then stopComputerUse() in js/custom_shortcuts_main.js",
      )

  once("the Escape stop function", ESC_STOP)
  let m = s.findAll(ESC_STOP)[0]
  let fn = s[m.group(0)]
  let stop = s[m.group(1)]
  let all = s[m.group(2)]
  if s[m.group(3)] != stop:
    raise newException(
      ValueError,
      "C Computer Use stop: " & fn & " checks " & stop & " but passes " & s[m.group(3)],
    )
  once(
    "the Escape handler that falls through to " & fn,
    re2(
      "\\[cu-esc\\] escape absorbed \\(model-synthesized\\)[\"'`]\\);return\\}" & esc(
        fn
      ) & "\\(\\)\\}"
    ),
  )
  once(
    all & "(stop, why) over both kinds of holders",
    re2(
      "function " & esc(all) &
        "\\([\\w$]+,[\\w$]+\\)\\{let [\\w$]+=[\\w$]+\\.currentHolder,[\\w$]+=\\[\\];.{0,100}for\\(let\\{sessionId:[\\w$]+\\}of [\\w$]+\\.currentAppHolders\\).{0,100}.{0,60};return [\\w$]+\\}"
    ),
  )
  once(
    "the function that sets " & stop,
    re2(
      "function [\\w$]+\\([\\w$]+\\)\\{" & esc(stop) &
        "=[\\w$]+,[\\w$]+\\.on\\([\"'`]cuLockChanged[\"'`],"
    ),
  )

  let ours = STOP_MARKER & "e=>" & stop & "?" & all & "(" & stop & ",e):[];"
  let at = m.boundaries.b + 1
  # Our own module reads the global; only the assignment counts.
  let present = s.count(STOP_MARKER)
  if present == 1 and s.continuesWith(ours, at):
    echo "  [OK] C Computer Use stop: already kept (idempotent)"
    return s
  if present != 0:
    raise newException(
      ValueError,
      "C Computer Use stop: " & $present &
        " assignments of ours, none of them right after " & fn &
        " as expected - stale or duplicated",
    )
  result = s[0 ..< at] & ours & s[at .. ^1]
  if result.count(STOP_MARKER) != 1 or not result.continuesWith(ours, at):
    raise newException(ValueError, "C Computer Use stop: not there after the rewrite")
  echo "  [OK] C Computer Use stop: " & all & " kept after " & fn & " (1 site)"

proc injectModule(input: string): string =
  let code = injection()

  let present = markersPresent(input)
  if present == MARKERS.len:
    if input.count(MARKER) != 1 or input.count(code) != 1:
      raise newException(ValueError, "injection stale or duplicated")
    echo "  [OK] A main module: injection already present (idempotent)"
    return input
  elif present > 0:
    raise newException(
      ValueError,
      "partial injection detected (" & $present & "/" & $MARKERS.len &
        " markers) -- refusing to patch on top",
    )

  if input.startsWith(STRICT):
    result = STRICT & code & input[STRICT.len .. ^1]
  else:
    result = code & input

  if markersPresent(result) != MARKERS.len or result.count(MARKER) != 1 or
      result.count(code) != 1:
    raise newException(ValueError, "A main module: not there once after the injection")
  echo "  [OK] A main module: injected"

proc apply*(input: string): string =
  const EXPECTED_PATCHES = 3
  var patchesApplied = 0
  result = keepController(input)
  inc patchesApplied
  result = keepStopAll(result)
  inc patchesApplied
  result = injectModule(result)
  inc patchesApplied

  if patchesApplied != EXPECTED_PATCHES:
    raise newException(
      ValueError, $patchesApplied & "/" & $EXPECTED_PATCHES & " sub-patches applied"
    )
  echo "  [PASS] Custom shortcuts: " & $patchesApplied & "/" & $EXPECTED_PATCHES

when isMainModule:
  if paramCount() != 1:
    quit("Usage: add_feature_custom_shortcuts <index.js>", 1)
  let file = paramStr(1)
  echo "=== Patch: add_feature_custom_shortcuts ==="
  if not fileExists(file):
    quit("  [FAIL] File not found: " & file, 1)
  try:
    let input = readFile(file)
    let output = apply(input)
    if output != input:
      writeFile(file, output)
  except ValueError as e:
    quit("  [FAIL] Custom shortcuts: " & e.msg, 1)
