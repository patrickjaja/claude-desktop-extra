# @patch-target: app.asar.contents/.vite/build/index.js
# @patch-type: nim
#
# Quick Write ("Dictate anywhere") on KDE Plasma 6 Wayland (#394).
#
# Upstream ships Quick Write (internally sableOtter) for Linux but refuses a
# Wayland session twice: the capability answers "unavailable", so the setting
# is hidden, and the start function logs "Wayland session; not starting". Its
# native module does receive the hold key and send the paste on KWin, through
# XWayland; the target window, the clipboard and the dictation bar's focus are
# what does not work. js/quick_write_wayland.js replaces those (see its header).
#
# Sub-patches:
#   M  the module at the head of the main bundle
#   A  capability: `if(<wayland>())return{status:"unavailable"};...sableOtterAvailable`
#      asks the module first
#   B  start: the same, and the native module goes through the module's wrapper
#   C  the insert's clipboard check reads the system clipboard on Wayland
#   D  "copied" result while a request is open: writes the system clipboard
#   E  "copied" result otherwise (copyOut): the same
#   F  no "Hold <keys> to change it" after a dictation: that key is off on Wayland
# On X11 and on every desktop but Plasma 6 the module passes upstream's values
# through. The shared Wayland predicate itself is not touched, and neither are
# upstream's account, plan and organization checks.
#
# Break risk: MEDIUM - six regexes on Quick Write's code, each anchored on an
# un-minified name or message. Reuses the D-Bus client of
# fix_quick_entry_kde_portal_rebind.nim at run time.

import std/[os, strutils, strformat]
import regex

const MAIN_JS = staticRead("../../js/quick_write_wayland.js")
const MARKER = "__CDB_QUICK_WRITE_WAYLAND__"
const HOOK = "globalThis.__cdbQuickWrite"
const EXPECTED_PATCHES = 7 # M, A, B, C, D, E, F

type SubPatch = object
  name: string
  pristine: Regex2
  patched: Regex2 # our end state, asserted after patching and when re-run
  build: proc(s: string, m: RegexMatch2): string

let subPatches = [
  SubPatch(
    name: "A capability",
    pristine: re2(
      """\{if\(([\w$]+)\(\)\)(return\{status:["`]unavailable["`]\};let [\w$]+=await [\w$]+\([\w$]+\);return [\w$]+\.status===["`]supported["`]\?await\([\w$]+\(\)\?\.sableOtterAvailable\?\.\(\)\))"""
    ),
    patched: re2(
      """\{if\([\w$]+\(\)&&!globalThis\.__cdbQuickWrite\.supported\(\)\)return\{status:["`]unavailable["`]\};let [\w$]+=await [\w$]+\([\w$]+\);return [\w$]+\.status===["`]supported["`]\?await\([\w$]+\(\)\?\.sableOtterAvailable"""
    ),
    build: proc(s: string, m: RegexMatch2): string =
      "{if(" & s[m.group(0)] & "()&&!" & HOOK & ".supported())" & s[m.group(1)],
  ),
  SubPatch(
    name: "B start",
    pristine: re2(
      """if\(([\w$]+\.[\w$]+)\(\)\)(\{[\w$]+\.[\w$]+\.info\(["`]\[sableOtter\] Wayland session; not starting["`]\);return\}let [\w$]+=)([\w$]+\.[\w$]+)\(\)(,[\w$]+=[\w$]+\?\.sableOtterPaste;)"""
    ),
    patched: re2(
      """if\([\w$]+\.[\w$]+\(\)&&!globalThis\.__cdbQuickWrite\.supported\(\)\)\{[\w$]+\.[\w$]+\.info\(["`]\[sableOtter\] Wayland session; not starting["`]\);return\}let [\w$]+=globalThis\.__cdbQuickWrite\.native\([\w$]+\.[\w$]+\(\)\),[\w$]+=[\w$]+\?\.sableOtterPaste;"""
    ),
    build: proc(s: string, m: RegexMatch2): string =
      "if(" & s[m.group(0)] & "()&&!" & HOOK & ".supported())" & s[m.group(1)] & HOOK &
        ".native(" & s[m.group(2)] & "())" & s[m.group(3)],
  ),
  SubPatch(
    name: "C clipboard check",
    pristine: re2(
      """await ([\w$]+\.clipboard)\.readText\(\)(!==[\w$]+\)throw Error\(["`]clipboard write did not round-trip["`]\))"""
    ),
    patched: re2(
      """await globalThis\.__cdbQuickWrite\.readText\([\w$]+\.clipboard\)!==[\w$]+\)throw Error\(["`]clipboard write did not round-trip["`]\)"""
    ),
    build: proc(s: string, m: RegexMatch2): string =
      "await " & HOOK & ".readText(" & s[m.group(0)] & ")" & s[m.group(1)],
  ),
  SubPatch(
    name: "D copied, request open",
    pristine: re2(
      """(\?this\.copyOut\([\w$]+,[\w$]+\):)([\w$]+\.clipboard)\.writeText\(([\w$]+)\)"""
    ),
    patched: re2(
      """\?this\.copyOut\([\w$]+,[\w$]+\):globalThis\.__cdbQuickWrite\.writeText\([\w$]+\.clipboard,[\w$]+\)"""
    ),
    build: proc(s: string, m: RegexMatch2): string =
      s[m.group(0)] & HOOK & ".writeText(" & s[m.group(1)] & "," & s[m.group(2)] & ")",
  ),
  SubPatch(
    name: "E copyOut",
    pristine: re2(
      """(async copyOut\([\w$]+,[\w$]+\)\{await )([\w$]+\.clipboard)\.writeText\(([\w$]+)\)"""
    ),
    patched: re2(
      """async copyOut\([\w$]+,[\w$]+\)\{await globalThis\.__cdbQuickWrite\.writeText\([\w$]+\.clipboard,[\w$]+\)"""
    ),
    build: proc(s: string, m: RegexMatch2): string =
      s[m.group(0)] & HOOK & ".writeText(" & s[m.group(1)] & "," & s[m.group(2)] & ")",
  ),
  SubPatch(
    name: "F change-it hint",
    pristine: re2("""(this\.config\.dictateHint&&)(![\w$]+\.own\?\.temporary&&)"""),
    patched: re2(
      """this\.config\.dictateHint&&!globalThis\.__cdbQuickWrite\.supported\(\)&&![\w$]+\.own\?\.temporary&&"""
    ),
    build: proc(s: string, m: RegexMatch2): string =
      s[m.group(0)] & "!" & HOOK & ".supported()&&" & s[m.group(1)],
  ),
]

proc allMatches(s: string, r: Regex2): seq[RegexMatch2] =
  for m in findAll(s, r):
    result.add m

proc apply(content: string): string =
  result = content
  var patchesApplied = 0

  for p in subPatches:
    let done = allMatches(result, p.patched).len
    let todo = allMatches(result, p.pristine)
    if done == 1 and todo.len == 0:
      echo &"  [OK] {p.name}: already present (idempotent)"
      inc patchesApplied
    elif done == 0 and todo.len == 1:
      let m = todo[0]
      result =
        result[0 ..< m.boundaries.a] & p.build(result, m) &
        result[m.boundaries.b + 1 .. ^1]
      if allMatches(result, p.patched).len == 1:
        echo &"  [OK] {p.name}: patched"
        inc patchesApplied
      else:
        echo &"  [FAIL] {p.name}: the patched form is not there after the rewrite"
    else:
      echo &"  [FAIL] {p.name}: {todo.len} upstream and {done} patched matches (want exactly one)"

  # M last: the module's own text must not be searched by the regexes above.
  let present = result.count(MARKER)
  if present == 0:
    let strictPrefix = "\"use strict\";"
    let injection = "\n" & MAIN_JS & "\n"
    if result.startsWith(strictPrefix):
      result = strictPrefix & injection & result[strictPrefix.len .. ^1]
    else:
      result = injection & result
  if result.count(MARKER) == 1:
    echo if present == 1:
      "  [OK] M module: already present (idempotent)"
    else:
      "  [OK] M module: injected at the bundle head"
    inc patchesApplied
  else:
    echo &"  [FAIL] M module: marker found {result.count(MARKER)} times (want 1)"

  if patchesApplied < EXPECTED_PATCHES:
    echo &"  [FAIL] Only {patchesApplied}/{EXPECTED_PATCHES} patches applied"
    quit(1)

when isMainModule:
  if paramCount() != 1:
    echo "Usage: fix_quick_write_wayland <path_to_index.js>"
    quit(1)
  let filePath = paramStr(1)
  echo "=== Patch: fix_quick_write_wayland ==="
  echo "  Target: " & filePath
  if not fileExists(filePath):
    echo "  [FAIL] File not found: " & filePath
    quit(1)
  let input = readFile(filePath)
  let output = apply(input)
  if output != input:
    writeFile(filePath, output)
  echo &"  [PASS] All {EXPECTED_PATCHES} patches applied"
