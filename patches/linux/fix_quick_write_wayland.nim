# @patch-target: app.asar.contents/.vite/build/index.js
# @patch-type: nim
#
# Quick write on Wayland (issue #394).
#
# Upstream's Quick write (internal name sableOtter) starts on X11 only: its
# native half is an X11 client. On a Wayland session this patch hands its
# controller js/quick_write_wayland.js instead (a `<bridge> quick-write` child
# for keys, focus, field probe, paste and clipboard; microphone and speech stay
# with claude-native). Upstream's own Wayland test stays the condition
# everywhere, so an X11 session runs upstream's code with upstream's objects.
#
# Sub-patches (names as of v19.39161.7):
#   A  init gate, controller chunk, initSableOtterLinux:
#        if(t.Lnn()){<log "Wayland session; not starting">;return}let e=t.aSn(),
#      On Wayland the native object is __cdbQuickWrite.native(<claude-native>);
#      null (no backend for this desktop) keeps upstream's refusal.
#   B  Settings gate, main chunk: `if(Sv())return{status:"unavailable"};` goes;
#      after upstream's account and rollout checks the answer comes from
#      __cdbQuickWrite.available() on Wayland, from claude-native on X11.
#   C  the module, at the bundle head.
#   D  the controller's 12 Electron clipboard calls go through
#      __cdbQuickWrite.clipboard(<electron>): Electron's own object on X11.
#      Unfocused Wayland apps cannot use Electron's (a write reaches nobody and
#      its read-back still succeeds).
#   E  the HUD's `new BrowserWindow(` becomes __cdbQuickWrite.hudWindow(...):
#      upstream's plain window on X11.
#   F  the one place that names a hold key in the HUD ("Hold <key> to change it"
#      after a dictation): the role is asked through __cdbQuickWrite.keyHint();
#      a role without a working key on this desktop is skipped, and with none
#      left upstream's own no-hint pill (a check mark) is shown.
#   G  no rewrite: the native methods the controller uses are exactly the ones
#      the module knows. A new one is X11 code until somebody has read it; the
#      module refuses it at run time, this stops the build and names it.
#
# D, E, F and G look at the controller chunk only: the text between the
# orchestrator's split markers around `exports.initSableOtterLinux=`.

import std/[algorithm, os, sequtils, sets, strformat, strutils]
import regex

const
  EXPECTED_PATCHES = 7
  MODULE_JS = staticRead("../../js/quick_write_wayland.js")
  MARKER = "globalThis.__cdbQuickWrite = Object.freeze({"
  STRICT = "\"use strict\";"
  SPLIT = "\n/*__CDB_SPLIT__"
  CHUNK_ANCHOR = "exports.initSableOtterLinux="
  LOCAL = "cdbQwNative"
  CLIP_CALLS = [
    ("clear", 1),
    ("has", 3),
    ("read", 2),
    ("readText", 2),
    ("write", 2),
    ("writeText", 2),
  ]
  NATIVE_METHODS = [
    "focusWindow", "getActiveWindowHandle", "sableOtterAnnounce", "sableOtterAttachHud",
    "sableOtterCopy", "sableOtterLastResultBeforeCaret", "sableOtterPaste",
    "sableOtterProbe", "sableOtterReadWindow", "sableOtterScreenReaderRunning",
    "sableOtterSetKeys", "sableOtterStart", "sableOtterStop", "sableOtterSwallow",
    "sableOtterSwallowOff", "sableOtterTrimSelection", "watchVoiceoverStart",
    "watchVoiceoverStop", "watchVoiceoverSubscribePcm",
  ]

static:
  doAssert MODULE_JS.count(MARKER) == 1
  doAssert MODULE_JS.startsWith(";(function () {")

const
  # Groups: 0 module, 1 Wayland test, 2 module, 3 logger, 4 quote, 5 native
  # local, 6 module, 7 native getter, 8 paste local, 9 native local.
  GATE_OLD =
    re2"""if\(([\w$]+)\.([\w$]+)\(\)\)\{([\w$]+)\.([\w$]+)\.info\((["`])\[sableOtter\] Wayland session; not starting["`]\);return\}let ([\w$]+)=([\w$]+)\.([\w$]+)\(\),([\w$]+)=([\w$]+)\?\.sableOtterPaste;"""
  GATE_NEW =
    re2"""let cdbQwNative=[\w$]+\.[\w$]+\(\)\?globalThis\.__cdbQuickWrite\.native\([\w$]+\.[\w$]+\(\)\):null;if\([\w$]+\.[\w$]+\(\)&&!cdbQwNative\)\{[\w$]+\.[\w$]+\.info\(["`]\[sableOtter\] Wayland session; not starting["`]\);return\}let [\w$]+=cdbQwNative\|\|[\w$]+\.[\w$]+\(\),[\w$]+=[\w$]+\?\.sableOtterPaste;"""
  # Groups: 0 Wayland test, 1 answer, 2 account check, 3 its argument,
  # 4 answer, 5 native getter, 6 answer, 7 answer.
  SETTINGS_OLD =
    re2"""if\(([\w$]+)\(\)\)return\{status:["`]unavailable["`]\};let ([\w$]+)=await ([\w$]+)\(([\w$]+)\);return ([\w$]+)\.status===["`]supported["`]\?await\(([\w$]+)\(\)\?\.sableOtterAvailable\?\.\(\)\)\?([\w$]+):\{status:["`]unavailable["`]\}:([\w$]+)\}"""
  SETTINGS_NEW =
    re2"""let [\w$]+=await [\w$]+\([\w$]+\);return [\w$]+\.status==="supported"\?await\([\w$]+\(\)\?globalThis\.__cdbQuickWrite\.available\(\):[\w$]+\(\)\?\.sableOtterAvailable\?\.\(\)\)\?[\w$]+:\{status:"unavailable"\}:[\w$]+\}"""
  CLIP_OLD =
    re2"""(^|[^\w$.])([\w$]+)\.clipboard\.(has|read|readText|write|writeText|clear)\("""
  CLIP_ANY = re2"""(^|[^\w$.])([\w$]+)(?:\??\.clipboard\b|\[["`]clipboard["`]\])"""
  CLIP_NEW =
    re2"""globalThis\.__cdbQuickWrite\.clipboard\(([\w$]+)\)\.(has|read|readText|write|writeText|clear)\("""
  # Groups: 0 electron, 1 the options up to the title.
  HUD_OLD =
    re2"""new ([\w$]+)\.BrowserWindow\((\{width:this\.size\.width,height:this\.size\.height,show:!1,frame:!1,transparent:!0,[^{}]*title:["`]Claude["`],webPreferences:\{)"""
  HUD_NEW =
    re2"""globalThis\.__cdbQuickWrite\.hudWindow\([\w$]+,\{width:this\.size\.width,height:this\.size\.height,show:!1,frame:!1,transparent:!0,[^{}]*title:["`]Claude["`],webPreferences:\{"""
  # Groups: 0 key param, 1 key param, 2 what follows.
  HINT_OLD =
    re2"""\[this\.config\.holdTalk,this\.config\.holdCard\]\.find\(\(([\w$]+)=>([\w$]+)!==["`]off["`]\)\)(;this\.hud\.show\([\w$]+\?\{\.\.\.[\w$]+\(["`]ok["`],["`]Hold \{keys\} to change it["`]\),caps:)"""
  HINT_NEW =
    re2"""\[this\.config\.holdTalk,this\.config\.holdCard\]\.find\(\(\([\w$]+,cdbRole\)=>[\w$]+!=="off"&&globalThis\.__cdbQuickWrite\.keyHint\(cdbRole\?"card":"talk",[\w$]+\)\)\);this\.hud\.show\([\w$]+\?\{\.\.\.[\w$]+\(["`]ok["`],["`]Hold \{keys\} to change it["`]\),caps:"""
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

proc clipboardCalls(chunk: var string) =
  proc tally(s: string, re: Regex2, el, fn: int): string =
    var electron: HashSet[string]
    for (name, want) in CLIP_CALLS:
      var n = 0
      for m in s.findAll(re):
        electron.incl s[m.group(el)]
        if s[m.group(fn)] == name:
          inc n
      if n != want:
        return &"{name} x{n} (expected {want})"
    if electron.len != 1:
      return "more than one electron variable: " & toSeq(electron).join(", ")

  let ours = chunk.hits(CLIP_NEW)
  let old = chunk.hits(CLIP_OLD)
  if ours == 0:
    let bad = tally(chunk, CLIP_OLD, 1, 2)
    if bad.len > 0:
      fail("D clipboard: upstream's calls changed: " & bad)
    chunk = chunk.replace(
      CLIP_OLD,
      proc(m: RegexMatch2, s: string): string =
        s[m.group(0)] & "globalThis.__cdbQuickWrite.clipboard(" & s[m.group(1)] & ")." &
          s[m.group(2)] & "(",
    )
  elif old != 0:
    fail(&"D clipboard: half patched ({ours} of ours, {old} of upstream's)")
  let bad = tally(chunk, CLIP_NEW, 0, 1)
  if bad.len > 0 or chunk.hits(CLIP_OLD) != 0:
    fail("D clipboard: not all calls go through the module: " & bad)
  # Whatever else is done with Electron's clipboard (a new method, an alias)
  # would work on the wrong clipboard on Wayland. `<name>.clipboard!==void 0` is a
  # field of the controller's own context object under the same short name.
  var electron = ""
  for m in chunk.findAll(CLIP_NEW):
    electron = chunk[m.group(0)]
  for m in chunk.findAll(CLIP_ANY):
    if chunk[m.group(1)] == electron:
      let rest = chunk[m.boundaries.b + 1 ..< min(chunk.len, m.boundaries.b + 41)]
      if not rest.startsWith("!==void 0"):
        fail(
          "D clipboard: Electron's clipboard is still used: " & electron & ".clipboard" &
            rest
        )
  echo "  [OK] D clipboard: 12 calls " &
    (if ours == 0: "patched" else: "already patched")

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
      same("A init gate (module)", g[0], g[2], g[6])
      same("A init gate (native local)", g[5], g[9])
      let wayland = g[0] & "." & g[1] & "()"
      let native = g[0] & "." & g[7] & "()"
      "let " & LOCAL & "=" & wayland & "?globalThis.__cdbQuickWrite.native(" & native &
        "):null;if(" & wayland & "&&!" & LOCAL & "){" & g[0] & "." & g[3] & ".info(" &
        g[4] & "[sableOtter] Wayland session; not starting" & g[4] & ");return}let " &
        g[5] & "=" & LOCAL & "||" & native & "," & g[8] & "=" & g[9] &
        "?.sableOtterPaste;",
  )
  inc patchesApplied

  clipboardCalls(chunk)
  inc patchesApplied

  chunk.rewriteOnce(
    "E HUD window",
    HUD_OLD,
    HUD_NEW,
    proc(g: seq[string]): string =
      "globalThis.__cdbQuickWrite.hudWindow(" & g[0] & "," & g[1],
  )
  inc patchesApplied

  chunk.rewriteOnce(
    "F key hint",
    HINT_OLD,
    HINT_NEW,
    proc(g: seq[string]): string =
      same("F key hint (key)", g[0], g[1])
      "[this.config.holdTalk,this.config.holdCard].find(((" & g[0] & ",cdbRole)=>" & g[
        0
      ] & "!==\"off\"&&globalThis.__cdbQuickWrite.keyHint(cdbRole?\"card\":\"talk\"," &
        g[0] & ")))" & g[2],
  )
  inc patchesApplied

  result = input[0 ..< a] & chunk & input[b .. ^1]
  result.rewriteOnce(
    "B Settings gate",
    SETTINGS_OLD,
    SETTINGS_NEW,
    proc(g: seq[string]): string =
      same("B Settings gate (answer)", g[1], g[4], g[6], g[7])
      "let " & g[1] & "=await " & g[2] & "(" & g[3] & ");return " & g[1] &
        ".status===\"supported\"?await(" & g[0] &
        "()?globalThis.__cdbQuickWrite.available():" & g[5] &
        "()?.sableOtterAvailable?.())?" & g[1] & ":{status:\"unavailable\"}:" & g[1] &
        "}",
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
