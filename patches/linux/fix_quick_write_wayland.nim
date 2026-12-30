# @patch-target: app.asar.contents/.vite/build/index.js
# @patch-type: nim
#
# Quick write on Wayland (issue #394).
#
# Upstream's Quick write (internal name sableOtter) is an X11 client. Since
# v19.56994.1 it also has a Wayland route of its own (chunk `onWayland`: GNOME 46
# to 50 through a GNOME Shell extension, KDE through the desktop portals), which
# waits for the rollout flag 3834698282. It serves no other desktop.
# On the desktops where js/quick_write_wayland.js has a bridge (provides(): sway,
# Hyprland, Umbriel, Wayfire, niri 26.12+, KDE Plasma 6.6+, GNOME 48+) this patch
# hands the controller that module's native object instead (a `<bridge> quick-write` child for keys, focus, field probe,
# paste and clipboard; microphone, speech and muting other sound stay with
# claude-native). Exactly
# one route runs: the module decides once, in native(), by the user's choice
# (quickWriteRoute) where both could (KDE Plasma 6.6+, GNOME 48 to 50); without one of
# ours, or with Anthropic's chosen, it steps aside. Then, on X11 and on any other
# desktop, upstream's code runs with upstream's objects.
#
# Sub-patches (names as of v20.3155.1; v20.10192.0 has the same shapes, but writes
# `async()=>!0`, `()=>...` and `e=>...` as arguments without parentheses around them
# and `await x?.()` for `await(x?.())`. The patterns take both spellings.):
#   A  init gate, controller chunk, initSableOtterLinux (since v20.3155.1 the
#      function expression assigned to the export; before, a declared function):
#        exports.initSableOtterLinux=async function(){t.Rfn()&&await ct();let e=t.Sjn(),
#        r=e?.sableOtterPaste; ... if(!t.Rfn())n.initSableOtter(new P(e,o),...);
#        else if(await t.Nct()&&await e.sableOtterAvailable()){let{onWayland:t}=...
#      Rfn = "Wayland session", ct() waits for the rollout flag, Nct = "a desktop
#      upstream serves". On Wayland the native object is
#      __cdbQuickWrite.native(<claude-native>), awaited: on GNOME it has to know the
#      Shell's version first. With one, neither the wait nor upstream's Wayland
#      branch is reached. null = upstream's code, unchanged.
#   B  Settings gate, main chunk: `(!X_()||await P0a())&&await(<claude-native>
#      .sableOtterAvailable())` becomes __cdbQuickWrite.available() where the module
#      serves the session. Upstream's account checks stay in front of it.
#   R  the rollout check inside those account checks, `(!X_()||Y("3834698282"))`:
#      it is the rollout of upstream's own Wayland route, so it does not apply
#      where the module serves the session. The flag itself is never forced.
#   C  the module, at the bundle head.
#   D  the controller's four uses of Electron's clipboard go through
#      __cdbQuickWrite.clipboard(<electron>): Electron's own object unless the
#      module serves. Unfocused Wayland apps cannot use Electron's (a write reaches
#      nobody and its read-back still succeeds).
#   E  the HUD's `new BrowserWindow(` becomes __cdbQuickWrite.hudWindow(...):
#      upstream's plain window unless the module serves.
#   F  the one place that names a hold key in the HUD ("Hold <key> to change it"
#      after a dictation): the text comes from __cdbQuickWrite.keyHint(role, key):
#      upstream's own on X11, the user's own key where one is set. A role without a
#      working key on this desktop is skipped, and with none left upstream's own
#      no-hint pill (a check mark) is shown.
#   G  no rewrite: the native methods the controller uses are exactly the ones
#      the module knows. A new one is X11 code until somebody has read it; the
#      module refuses it at run time, this stops the build and names it.
#      sableOtterMuteOthers / sableOtterIsMuting (v20.3155.1, "mute audio while
#      dictating", preference sableOtterMuteAudio) are claude-native's PulseAudio
#      calls, passed through by the module as upstream's own Wayland route does.
#   H  "double tap to keep dictating" (flag 4059587315) needs a native half that
#      reports taps. The bridges report holds only, so Settings does not offer it
#      where the module serves.
#
# D, E, F and G look at the controller chunk only: the text between the
# orchestrator's split markers around `exports.initSableOtterLinux=`.

import std/[algorithm, os, sequtils, sets, strformat, strutils]
import regex

const
  EXPECTED_PATCHES = 9
  MODULE_JS = staticRead("../../js/quick_write_wayland.js")
  MARKER = "globalThis.__cdbQuickWrite = Object.freeze({"
  STRICT = "\"use strict\";"
  SPLIT = "\n/*__CDB_SPLIT__"
  CHUNK_ANCHOR = "exports.initSableOtterLinux="
  LOCAL = "cdbQwNative"
  # The methods of the clipboard object the module implements.
  CLIP_METHODS = ["clear", "has", "read", "readText", "write", "writeText"]
  CLIP_USES = 4
  NATIVE_METHODS = [
    "focusWindow", "getActiveWindowHandle", "sableOtterAnnounce", "sableOtterAttachHud",
    "sableOtterAvailable", "sableOtterCopy", "sableOtterIsMuting",
    "sableOtterLastResultBeforeCaret", "sableOtterMuteOthers", "sableOtterPaste",
    "sableOtterProbe", "sableOtterReadWindow", "sableOtterReportTaps",
    "sableOtterScreenReaderRunning", "sableOtterSetKeys", "sableOtterStart",
    "sableOtterStop", "sableOtterSwallow", "sableOtterSwallowOff",
    "sableOtterTrimSelection", "watchVoiceoverStart", "watchVoiceoverStop",
    "watchVoiceoverSubscribePcm",
  ]

static:
  doAssert MODULE_JS.count(MARKER) == 1
  doAssert MODULE_JS.startsWith(";(function () {")

const
  # Groups: 0 head, 1 module, 2 Wayland test, 3 the wait, 4 native local,
  # 5 module, 6 native getter, 7 rest up to the branch, 8 module, 9 Wayland test,
  # 10 the X11 start, 11 upstream's own Wayland branch.
  GATE_OLD =
    re2"""(async function(?: [\w$]+)?\(\)\{)([\w$]+)\.([\w$]+)\(\)&&(await [\w$]+\(\);)let ([\w$]+)=([\w$]+)\.([\w$]+)\(\)(,[\w$]+=[\w$]+\?\.sableOtterPaste;[\s\S]*?;)if\(!([\w$]+)\.([\w$]+)\(\)\)([\w$]+\.initSableOtter\([^;{}]*,(?:\(async\(\)=>!0\)|async\(\)=>!0)\);)(else if\(await [\w$]+\.[\w$]+\(\)&&await [\w$]+\.sableOtterAvailable\(\)\)\{let\{onWayland:)"""
  GATE_NEW =
    re2"""async function(?: [\w$]+)?\(\)\{let cdbQwNative=[\w$]+\.[\w$]+\(\)\?await globalThis\.__cdbQuickWrite\.native\([\w$]+\.[\w$]+\(\)\):null;[\w$]+\.[\w$]+\(\)&&!cdbQwNative&&await [\w$]+\(\);let [\w$]+=cdbQwNative\|\|[\w$]+\.[\w$]+\(\),[\w$]+=[\w$]+\?\.sableOtterPaste;[\s\S]*?;if\(cdbQwNative\|\|![\w$]+\.[\w$]+\(\)\)[\w$]+\.initSableOtter\([^;{}]*,(?:\(async\(\)=>!0\)|async\(\)=>!0)\);else if\(await [\w$]+\.[\w$]+\(\)&&await [\w$]+\.sableOtterAvailable\(\)\)\{let\{onWayland:"""
  # Groups: 0 head, 1 answer, 2 answer, 3 upstream's checks, 4 Wayland test,
  # 5 answer, 6 answer.
  SETTINGS_OLD =
    re2"""(let ([\w$]+)=await [\w$]+\([\w$]+\);return ([\w$]+)\.status===["`]supported["`]\?)(\(!([\w$]+)\(\)\|\|await [\w$]+\(\)\)&&await(?:\([\w$]+\(\)\?\.sableOtterAvailable\?\.\(\)\)| [\w$]+\(\)\?\.sableOtterAvailable\?\.\(\)))\?([\w$]+):\{status:["`]unavailable["`]\}:([\w$]+)\}"""
  SETTINGS_NEW =
    re2"""let [\w$]+=await [\w$]+\([\w$]+\);return [\w$]+\.status===["`]supported["`]\?\(globalThis\.__cdbQuickWrite\.provides\(\)\?await globalThis\.__cdbQuickWrite\.available\(\):\(![\w$]+\(\)\|\|await [\w$]+\(\)\)&&await(?:\([\w$]+\(\)\?\.sableOtterAvailable\?\.\(\)\)| [\w$]+\(\)\?\.sableOtterAvailable\?\.\(\))\)\?[\w$]+:\{status:["`]unavailable["`]\}:[\w$]+\}"""
  # Groups: 0 head, 1 Wayland test, 2 the flag.
  ROLLOUT_OLD =
    re2"""(!==null&&\(!([\w$]+)\(\)\|\|)([\w$]+\(["`]3834698282["`]\)\)\})"""
  ROLLOUT_NEW =
    re2"""!==null&&\(![\w$]+\(\)\|\|globalThis\.__cdbQuickWrite\.provides\(\)\|\|[\w$]+\(["`]3834698282["`]\)\)\}"""
  # Groups: 0 head, 1 the flag.
  LATCH_OLD =
    re2"""(["`]sableOtterCanLatch["`],\(?\(\)=>)([\w$]+\(["`]4059587315["`]\)\|\|void 0\))"""
  LATCH_NEW =
    re2"""["`]sableOtterCanLatch["`],\(?\(\)=>!globalThis\.__cdbQuickWrite\.provides\(\)&&[\w$]+\(["`]4059587315["`]\)\|\|void 0\)"""
  # The controller's own clipboard: the platform's, else Electron's (group 0).
  CLIP_FIELD = re2"""this\.clipboard=[\w$]+\.clipboard\?\?([\w$]+)\.clipboard[;},]"""
  CLIP_FIELD_NEW =
    re2"""this\.clipboard=[\w$]+\.clipboard\?\?globalThis\.__cdbQuickWrite\.clipboard\(([\w$]+)\)[;},]"""
  CLIP_ANY = re2"""(^|[^\w$.])([\w$]+)(?:\??\.clipboard\b|\[["`]clipboard["`]\])"""
  CLIP_CALL =
    re2"""(?:this\.clipboard|globalThis\.__cdbQuickWrite\.clipboard\([\w$]+\))\.([\w$]+)"""
  CLIP_NEW = re2"""globalThis\.__cdbQuickWrite\.clipboard\(([\w$]+)\)"""
  # Groups: 0 the options and the platform's own window, 1 electron, 2 options.
  HUD_OLD =
    re2"""(let [\w$]+=\{width:this\.size\.width,height:this\.size\.height,show:!1,frame:!1,transparent:!0,[^{}]*title:["`]Claude["`],webPreferences:\{[^{}]*\}\},[\w$]+=this\.platform\.createWindow\?\.\([\w$]+\)\?\?)new ([\w$]+)\.BrowserWindow\(([\w$]+)\);"""
  HUD_NEW =
    re2"""let [\w$]+=\{width:this\.size\.width,height:this\.size\.height,show:!1,frame:!1,transparent:!0,[^{}]*title:["`]Claude["`],webPreferences:\{[^{}]*\}\},[\w$]+=this\.platform\.createWindow\?\.\([\w$]+\)\?\?globalThis\.__cdbQuickWrite\.hudWindow\([\w$]+,[\w$]+\);"""
  # Groups: 0 an extra opening paren (until v20.3155.2), 1 key param, 2 key
  # param, 3 its closing paren, 4 what follows.
  HINT_OLD =
    re2"""\[this\.config\.holdTalk,this\.config\.holdCard\]\.find\((\(?)([\w$]+)=>([\w$]+)!==["`]off["`]\)(\)?)(;this\.hud\.show\([\w$]+\?\{\.\.\.[\w$]+\(["`]ok["`],["`]Hold \{keys\} to change it["`]\),caps:)"""
  HINT_NEW =
    re2"""\[this\.config\.holdTalk,this\.config\.holdCard\]\.map\(\(\([\w$]+,cdbRole\)=>[\w$]+!=="off"\?globalThis\.__cdbQuickWrite\.keyHint\(cdbRole\?"card":"talk",[\w$]+\):""\)\)\.find\(Boolean\);this\.hud\.show\([\w$]+\?\{\.\.\.[\w$]+\(["`]ok["`],["`]Hold \{keys\} to change it["`]\),caps:"""
  # The page's two readers of the placeholder and the one hint of F.
  KEYS_PLACEHOLDER = ("{keys}", 3)
  NATIVE_USE =
    re2"""\.(?:native\.([\w$]+)|((?:sableOtter|watchVoiceover)[A-Z][\w$]*|focusWindow|getActiveWindowHandle))"""

proc fail(msg: string) =
  raise newException(ValueError, msg)

proc hits(s: string, re: Regex2): int =
  s.findAll(re).len

proc rewriteOnce(
    s: var string,
    what: string,
    oldRe, newRe: Regex2,
    build: proc(g: seq[string]): string,
) =
  ## Exactly one old site and none of ours -> rewrite and verify; exactly one of
  ## ours and no old site -> already patched; anything else fails.
  let ours = s.hits(newRe)
  let old = s.findAll(oldRe)
  if ours == 1 and old.len == 0:
    echo &"  [OK] {what}: already patched"
    return
  if ours != 0 or old.len != 1:
    fail(&"{what}: expected 1 upstream site, found {old.len} (and {ours} patched)")
  var g: seq[string]
  for i in 0 ..< old[0].groupsCount:
    g.add s[old[0].group(i)]
  let b = old[0].boundaries
  s = s[0 ..< b.a] & build(g) & s[b.b + 1 .. ^1]
  if s.hits(newRe) != 1 or s.hits(oldRe) != 0:
    fail(&"{what}: the patched shape is not there after the rewrite")
  echo &"  [OK] {what}: patched (1 site)"

proc same(what: string, names: varargs[string]) =
  if names.toHashSet.len != 1:
    fail(what & ": captured names differ: " & names.join(", "))

proc nativeMethods(chunk: string) =
  var used: HashSet[string]
  for m in chunk.findAll(NATIVE_USE):
    for i in 0 .. 1:
      if m.group(i).len > 0:
        used.incl chunk[m.group(i)]
  let known = NATIVE_METHODS.toHashSet
  if used != known:
    fail(
      "G native methods: new in the controller: [" &
        toSeq(used - known).sorted.join(", ") & "], gone: [" &
        toSeq(known - used).sorted.join(", ") &
        "] - read upstream's code, then teach js/quick_write_wayland.js and this list"
    )
  let n = chunk.count(KEYS_PLACEHOLDER[0])
  if n != KEYS_PLACEHOLDER[1]:
    fail(
      &"G key hints: {n} x {KEYS_PLACEHOLDER[0]} in the controller, expected " &
        &"{KEYS_PLACEHOLDER[1]} - a new hint names a key, route it through keyHint()"
    )
  echo &"  [OK] G native methods: the {known.len} known ones, 1 key hint"

proc clipboardUses(chunk: var string) =
  ## Every use of Electron's clipboard in the controller chunk, whatever is done
  ## with it: the controller's field, and the reads of an attached clipboard.
  let fresh = chunk.hits(CLIP_NEW) == 0
  let field = chunk.findAll(if fresh: CLIP_FIELD else: CLIP_FIELD_NEW)
  if field.len != 1:
    fail(
      &"D clipboard: the controller's clipboard field: {field.len} sites, expected 1"
    )
  let electron = chunk[field[0].group(0)]
  proc isElectrons(s: string, m: RegexMatch2): bool =
    # `<name>.clipboard!==void 0` is a field of the controller's own context
    # object under the same short name.
    s[m.group(1)] == electron and not s.continuesWith("!==void 0", m.boundaries.b + 1)

  if fresh:
    chunk = chunk.replace(
      CLIP_ANY,
      proc(m: RegexMatch2, s: string): string =
        if not s.isElectrons(m) or s[m.boundaries.b] == ']' or s[m.group(1).b + 1] == '?':
          return s[m.boundaries]
        s[m.group(0)] & "globalThis.__cdbQuickWrite.clipboard(" & electron & ")",
    )
  for m in chunk.findAll(CLIP_ANY):
    if chunk.isElectrons(m):
      fail(
        "D clipboard: Electron's clipboard is still used: " &
          chunk[m.group(1).a ..< min(chunk.len, m.boundaries.b + 41)]
      )
  var ours = 0
  for m in chunk.findAll(CLIP_NEW):
    if chunk[m.group(0)] != electron:
      fail("D clipboard: more than one electron variable")
    inc ours
  if ours != CLIP_USES:
    fail(&"D clipboard: {ours} uses of Electron's clipboard, expected {CLIP_USES}")
  var used: HashSet[string]
  for m in chunk.findAll(CLIP_CALL):
    used.incl chunk[m.group(0)]
  if used != CLIP_METHODS.toHashSet:
    fail(
      "D clipboard: upstream's calls changed: " & toSeq(used).sorted.join(", ") &
        " (known: " & CLIP_METHODS.join(", ") & ")"
    )
  echo &"  [OK] D clipboard: {CLIP_USES} uses " &
    (if fresh: "patched" else: "already patched")

proc apply*(input: string): string =
  var patchesApplied = 0
  if input.count(CHUNK_ANCHOR) != 1:
    fail(&"controller chunk: {input.count(CHUNK_ANCHOR)} x {CHUNK_ANCHOR}, expected 1")
  let at = input.find(CHUNK_ANCHOR)
  let a = max(0, input.rfind(SPLIT, last = at))
  let next = input.find(SPLIT, at)
  let b = if next < 0: input.len else: next
  var chunk = input[a ..< b]

  nativeMethods(chunk)
  inc patchesApplied

  if chunk.hits(GATE_NEW) == 0 and LOCAL in chunk:
    fail("A init gate: the name " & LOCAL & " is already used in the controller chunk")
  chunk.rewriteOnce(
    "A init gate",
    GATE_OLD,
    GATE_NEW,
    proc(g: seq[string]): string =
      same("A init gate (module)", g[1], g[5], g[8])
      same("A init gate (Wayland test)", g[2], g[9])
      if g[7].len > 2000 or "function " in g[7]:
        fail("A init gate: the two halves are not in one function any more")
      let wayland = g[1] & "." & g[2] & "()"
      let native = g[5] & "." & g[6] & "()"
      g[0] & "let " & LOCAL & "=" & wayland & "?await globalThis.__cdbQuickWrite.native(" &
        native & "):null;" & wayland & "&&!" & LOCAL & "&&" & g[3] & "let " & g[4] & "=" &
        LOCAL & "||" & native & g[7] & "if(" & LOCAL & "||!" & wayland & ")" & g[10] &
        g[11],
  )
  inc patchesApplied

  clipboardUses(chunk)
  inc patchesApplied

  chunk.rewriteOnce(
    "E HUD window",
    HUD_OLD,
    HUD_NEW,
    proc(g: seq[string]): string =
      g[0] & "globalThis.__cdbQuickWrite.hudWindow(" & g[1] & "," & g[2] & ");",
  )
  inc patchesApplied

  chunk.rewriteOnce(
    "F key hint",
    HINT_OLD,
    HINT_NEW,
    proc(g: seq[string]): string =
      same("F key hint (key)", g[1], g[2])
      if g[0].len != g[3].len:
        fail("F key hint: unbalanced parentheses around the find() callback")
      "[this.config.holdTalk,this.config.holdCard].map(((" & g[1] & ",cdbRole)=>" & g[1] &
        "!==\"off\"?globalThis.__cdbQuickWrite.keyHint(cdbRole?\"card\":\"talk\"," & g[
        1
      ] & "):\"\")).find(Boolean)" & g[4],
  )
  inc patchesApplied

  result = input[0 ..< a] & chunk & input[b .. ^1]
  var wayland = ""
  result.rewriteOnce(
    "B Settings gate",
    SETTINGS_OLD,
    SETTINGS_NEW,
    proc(g: seq[string]): string =
      same("B Settings gate (answer)", g[1], g[2], g[5], g[6])
      wayland = g[4]
      g[0] &
        "(globalThis.__cdbQuickWrite.provides()?await globalThis.__cdbQuickWrite.available():" &
        g[3] & ")?" & g[5] & ":{status:\"unavailable\"}:" & g[6] & "}",
  )
  inc patchesApplied

  result.rewriteOnce(
    "R rollout of upstream's Wayland route",
    ROLLOUT_OLD,
    ROLLOUT_NEW,
    proc(g: seq[string]): string =
      if wayland.len > 0:
        same("R rollout (Wayland test)", wayland, g[1])
      g[0] & "globalThis.__cdbQuickWrite.provides()||" & g[2],
  )
  inc patchesApplied

  result.rewriteOnce(
    "H double tap to keep dictating",
    LATCH_OLD,
    LATCH_NEW,
    proc(g: seq[string]): string =
      g[0] & "!globalThis.__cdbQuickWrite.provides()&&" & g[1],
  )
  inc patchesApplied

  if MARKER in result:
    if result.count(MARKER) != 1 or result.count(MODULE_JS) != 1:
      fail("C module: present, but not the current source exactly once")
    echo "  [OK] C module: already present"
  else:
    # After a leading "use strict", or at the very top when an earlier head
    # script is there; either way ahead of upstream's code.
    result =
      if result.startsWith(STRICT):
        STRICT & MODULE_JS & result[STRICT.len .. ^1]
      else:
        MODULE_JS & result
    if result.count(MARKER) != 1 or result.count(MODULE_JS) != 1:
      fail("C module: not present once after the injection")
    echo "  [OK] C module: injected at the bundle head"
  inc patchesApplied

  if patchesApplied != EXPECTED_PATCHES:
    fail(&"only {patchesApplied}/{EXPECTED_PATCHES} sub-patches applied")

when isMainModule:
  if paramCount() != 1:
    quit("Usage: fix_quick_write_wayland <path_to_index.js>", 1)
  let file = paramStr(1)
  echo "=== Patch: fix_quick_write_wayland ==="
  echo "  Target: " & file
  if not fileExists(file):
    quit("  [FAIL] File not found: " & file, 1)
  try:
    let input = readFile(file)
    let output = apply(input)
    if output != input:
      writeFile(file, output)
      echo &"  [PASS] Quick write on Wayland: {EXPECTED_PATCHES}/{EXPECTED_PATCHES}"
    else:
      echo "  [PASS] Quick write on Wayland: already patched (idempotent)"
  except ValueError as e:
    quit("  [FAIL] " & e.msg, 1)
