# @patch-target: app.asar.contents/.vite/build/index.js
# @patch-type: nim
#
# Custom keyboard shortcuts for Voice mode, New voice chat, Read aloud, Send
# now on queued messages (issues #350, #352), Cancel Quick write (#394), and
# Stop Computer Use.
#
# Sub-patches (names as of v20.3155.1; C as of v19.56994.1):
#   A  injects js/custom_shortcuts_main.js (with js/custom_shortcuts_page.js
#      embedded) after the bundle's "use strict"; prologue (at the head if absent).
#   B  Cancel Quick write: upstream's Quick write controller (class `P`) is kept
#      where the action finds it, at both places upstream starts one: on X11 (and
#      on the Wayland desktops fix_quick_write_wayland serves), and on upstream's
#      own Wayland route, both in initSableOtterLinux (declared and exported, or
#      since v20.3155.1 the function expression assigned to the export):
#        n.initSableOtter(new P(e,o),(async()=>!0))
#        -> n.initSableOtter(globalThis.__cdbQuickWriteController=new P(e,o),...)
#        n.initSableOtter(r,(async()=>!0))
#        -> n.initSableOtter(globalThis.__cdbQuickWriteController=r,...)
#      (v20.10192.0 writes `async()=>!0` without the parentheses; both are taken).
#      A reference, nothing else: only the action reads it, and on X11 the key
#      is taken a second time while a hold lasts (its "hold" and "outcome"
#      events), so with the switch off or no key set upstream runs as before. B
#      also asserts the members of that controller the action relies on (ENGINE);
#      a renamed one stops the build instead of leaving a shortcut that does
#      nothing.
#   C  Stop Computer Use: upstream's "stop every holder" is kept where the action
#      finds it, as a statement right after `Zwr`, the way its Escape goes:
#        function Ywr(){TO>0?TO--:Zwr()}
#        function Zwr(){Uwr&&Qwr(Uwr,"[cu-esc] escape pressed")}
#        -> globalThis.__cdbCuStopAll=e=>Uwr?Qwr(Uwr,e):[];
#      Qwr(stop, why) stops the lock holder and every single-app holder and
#      returns their session ids; Uwr is the stop callback, unset until the main
#      window is up. Nothing calls the export but the action, so upstream runs as
#      before. C asserts that Ywr falls through to Zwr, that Qwr walks both kinds
#      of holders, and that Uwr is set together with the cuLockChanged listener.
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
  # Groups: 0 the call, 1 the controller, 2 what follows.
  INIT_OLD =
    re2"""([\w$]+\.initSableOtter\()(new [\w$]+\([\w$]+,[\w$]+\)|[\w$]+)(,(?:\(async\(\)=>!0\)|async\(\)=>!0)\))"""
  INIT_NEW =
    re2"""[\w$]+\.initSableOtter\(globalThis\.__cdbQuickWriteController=(?:new [\w$]+\([\w$]+,[\w$]+\)|[\w$]+),(?:\(async\(\)=>!0\)|async\(\)=>!0)\)"""
  INIT_SITES = 2
  # The end of the function both sites are in: the X11 start, upstream's own
  # Wayland branch with its start, the "unsupported" else, the closing brace.
  INIT_TAIL =
    re2"""\.initSableOtter\([^;{}]*,(?:\(async\(\)=>!0\)|async\(\)=>!0)\);else if\(.{0,100}\)\{let\{onWayland:[^;]*;[\w$]+\.initSableOtter\([^;{}]*,(?:\(async\(\)=>!0\)|async\(\)=>!0)\)\}else [^;{}]*;[^;{}]*\}"""
  # That function is the export: declared and then exported (v19.56994.1,
  # `async function ot(){...}exports.initSableOtterLinux=ot`), or the function
  # expression assigned to it (v20.3155.1, `exports.initSableOtterLinux=async
  # function(){...},exports.n=w`).
  INIT_EXPORT = "exports.initSableOtterLinux="
  INIT_EXPR = INIT_EXPORT & "async function(){"
  INIT_MAX = 4000
  ENGINE = [
    ("nativeEvent()", re2"""nativeEvent\([\w$]+\)\{if\([\w$]+\.kind===["`]tap["`]"""),
    ("a stray key", re2"""\.kind===["`]stray["`]\?\(this\.hold\.strayed=!0,"""),
    (
      "a stray hold is not started",
      re2"""async start\([\w$]+,[\w$]+\)\{let [\w$]+=this\.hold;if\([\w$]+\.strayed\)return["`]busy["`]""",
    ),
    (
      "a hold begins and ends",
      re2"""this\.hold=\{key:[\w$]+\.key,from:Date\.now\(\),until:null,strayed:!1\}\}else this\.hold\.until=Date\.now\(\),""",
    ),
    (
      "a hold kept on by a double tap",
      re2"""this\.hold=\{key:["`]dictate["`],from:Date\.now\(\),until:null,strayed:!1,latched:!0\}""",
    ),
    (
      "unlatch()",
      re2"""unlatch\(\)\{this\.isLatched&&\(this\.hold\.until=Date\.now\(\),this\.emit\(["`]hold["`]""",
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
      "the hold event",
      re2"""this\.emit\(["`]hold["`],\{key:[\w$]+\.key===["`]talk["`]\?["`]tell["`]:[\w$]+\.key,down:[\w$]+\.down===!0\}\)""",
    ),
    (
      "on()",
      re2"""on\([\w$]+,[\w$]+\)\{\(this\.listeners\[[\w$]+\]\?\?=\[\]\)\.push\([\w$]+\)\}""",
    ),
    (
      "the hold keys",
      re2"""this\.config=\{enabled:!1,holdTalk:["`]off["`],holdCard:["`]off["`],holdDictate:["`]off["`]""",
    ),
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
  # Groups: 0 Zwr, 1 the stop callback, 2 Qwr, 3 the callback again.
  ESC_STOP =
    re2"""function ([\w$]+)\(\)\{([\w$]+)&&([\w$]+)\(([\w$]+),["'`]\[cu-esc\] escape pressed["'`]\)\}"""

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
  let tail = s.findAll(INIT_TAIL)
  var inExport = false
  if tail.len == 1 and s.count(INIT_EXPORT) == 1:
    let t = tail[0].boundaries
    if s.continuesWith(INIT_EXPORT, t.b + 1):
      inExport = true
    else:
      let e = s.find(INIT_EXPR)
      # The expression's own body: no other function in between, and it ends
      # right after the tail.
      inExport =
        e >= 0 and e + INIT_EXPR.len <= t.a and t.a - e < INIT_MAX and
        "function" notin s[e + INIT_EXPR.len ..< t.a] and t.b + 1 < s.len and
        s[t.b + 1] in {',', ';'}
  if not inExport:
    raise newException(
      ValueError,
      "B Quick write controller: the two starts (X11, upstream's Wayland route) are not in initSableOtterLinux as expected",
    )
  if ours == INIT_SITES and old.len == 0:
    echo "  [OK] B Quick write controller: already kept (idempotent)"
    return s
  if ours != 0 or old.len != INIT_SITES:
    raise newException(
      ValueError,
      "B Quick write controller: expected " & $INIT_SITES & " upstream sites, found " &
        $old.len & " (and " & $ours & " patched)",
    )
  result = s.replace(
    INIT_OLD,
    proc(m: RegexMatch2, s: string): string =
      s[m.group(0)] & CONTROLLER & s[m.group(1)] & s[m.group(2)],
  )
  if result.findAll(INIT_NEW).len != INIT_SITES or result.findAll(INIT_OLD).len != 0:
    raise
      newException(ValueError, "B Quick write controller: not there after the rewrite")
  echo "  [OK] B Quick write controller: kept (2 sites)"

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
    re2("function [\\w$]+\\(\\)\\{[\\w$]+>0\\?[\\w$]+--:" & esc(fn) & "\\(\\)\\}"),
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
