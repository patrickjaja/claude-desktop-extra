# @patch-target: app.asar.contents/.vite/build/index.js
# @patch-type: nim
#
# SIGKILL a main-view renderer the unresponsive watchdog could not crash
# (issue #299).
#
# (Sub-patches A & B — reloading after an unexpected clean-exit and widening
# the 300 ms `killed` grace to clean-exit, issue #287 — were absorbed upstream
# in v18.35363.2 and removed; sub-patch C was retired in v4.29.0.)
#
# Upstream's unresponsive watchdog (v18.35363.2) asks for the kill in one
# helper, shared by the kill-and-reload path and the reload-cap path:
#
#   rt=()=>{oe.noteKill(),ze.noteKill();let t=performance.now(),n=Pja(e,p);
#     n&&wNa(),e.forcefullyCrashRenderer(),oe.noteKillReturned();
#     let r=Math.round(performance.now()-t);
#     return H.info("The hang kill blocked the main process for %d ms ...",r,n),...}
#
# where Pja(e,t) is `return!1` on Linux, so upstream never escalated to
# SIGKILL on Linux. Since at least v19.56994.1 (unchanged in v20.3155.1) the
# helper is `{signaled:n,ioPriority:r}=QVi(e,d,f)`, which SIGKILLs the pid on
# every platform when `d` = hangKillSkipDumpEnabled (GrowthBook 1412133650,
# default on) is true; this patch then finds the renderer crashed or replaced
# and does nothing. It still acts when that flag is served off.
# Electron's WebContents::ForcefullyCrashRenderer() is, on
# Linux only, `rph->ForceCrash()` with no Shutdown() fallback, which is a no-op
# when the renderer's IO thread is stalled as well (futex deadlock, SIGSTOP,
# thrashing).
#
# Sub-patch D: the kill helper's `e.forcefullyCrashRenderer()` gains a leading
# `<HELPER_JS>,globalThis.__cdbHungKillEscalate(e),` in the comma expression:
# on Linux the helper SIGKILLs the renderer pid 5 s later (7 s at most, after a
# 2 s liveness probe) unless the view became responsive, crashed, was destroyed
# or got a new renderer in between. It is armed only after upstream's spare
# check decided to kill. The `killed` that follows still carries the attempt's
# token, so upstream's filter returns "own kill" and upstream's post-kill
# reload loads the view into a new renderer.
#
# Preconditions asserted (fail loud, Rule 4): exactly one
# `.forcefullyCrashRenderer()` call is followed by the hang-kill timing log
# (other upstream calls, e.g. the hidden PDF reader's in v20.3155.1, are left
# alone), its WebContents is a bare identifier preceded by a
# statement/comma/block boundary, no second crash request sits right before it,
# and the handler's "own kill" verdict hands the death to a post-kill reload
# that logs "Reloading after the hang kill".

import std/[os, strformat, strutils]
import regex

const EXPECTED_PATCHES = 1

# js/renderer_clean_exit.js must never contain `.forcefullyCrashRenderer(`.
const HELPER_JS = staticRead("../../js/renderer_clean_exit.js")

const MARKER = "__cdb_clean_exit_reload_v4__"
const HELPER_DEFS = ["globalThis.__cdbHungKillEscalate ||= function"]
const RETIRED_HELPERS = ["__cdbWatchdogKillRecoverable", "__cdbCleanExitRecoverable"]
const STALE_MARKERS = [
  "__cdb_clean_exit_reload_v1__", "__cdb_clean_exit_reload_v2__",
  "__cdb_clean_exit_reload_v3__",
]

proc countRe(s: string, r: Regex2): int =
  for _ in s.findAll(r):
    inc result

proc helperState(s: string): tuple[marker: int, defsOk: bool] =
  result.marker = s.count(MARKER)
  result.defsOk = true
  for d in HELPER_DEFS:
    if s.count(d) != 1:
      result.defsOk = false

proc retiredCount(s: string): int =
  for r in RETIRED_HELPERS:
    result += s.count(r)
  for m in STALE_MARKERS:
    result += s.count(m)

proc apply*(input: string): string =
  result = input
  var patchesApplied = 0

  let retired = result.retiredCount()
  if retired > 0:
    echo &"  [FAIL] D: found {retired} retired helper/stale marker reference(s); re-audit"
    quit(1)

  const crashCall = ".forcefullyCrashRenderer()"
  const JsIdent = {'a' .. 'z', 'A' .. 'Z', '0' .. '9', '_', '$'}
  # Upstream calls forcefullyCrashRenderer() at other sites too (v20.3155.1: the
  # hidden PDF reader window and the late password-card press, both SIGKILL the
  # pid first through upstream's own helper). Only the hang-kill helper is ours:
  # the one call followed by the hang-kill timing log.
  let timingRe = re2(
    """^(?:,[\w$]+(?:\.[\w$]+)*\(\))?;let ([\w$]+)=Math\.round\(performance\.now\(\)-[\w$]+\);return [\w$]+(?:\.[\w$]+)*""" &
      """\.info\(["`]The hang kill blocked the main process for %d ms"""
  )
  let anyCrash = result.count(".forcefullyCrashRenderer(")
  var timedSites = 0
  var at = -1
  var wc = ""
  var siteOk = false
  var pos = result.find(crashCall)
  while pos >= 0:
    let tailEnd = min(result.len, pos + crashCall.len + 200)
    if result[pos + crashCall.len ..< tailEnd].contains(timingRe):
      inc timedSites
      at = pos
    pos = result.find(crashCall, pos + crashCall.len)
  if timedSites == 1 and at > 0:
    var ws = at
    while ws > 0 and result[ws - 1] in JsIdent:
      dec ws
    wc = result[ws ..< at]
    # A member access (`x.<wc>.forcefullyCrashRenderer()`) would get our call
    # spliced after the dot, so the WebContents must be a bare identifier
    # preceded by a statement/comma/block boundary.
    let bare = ws > 0 and result[ws - 1] in {';', ',', '{', '\n'}
    # The helper asks for the crash once: a second crash request just before
    # the timed one means the helper was reshaped.
    let headStart = max(0, ws - 400)
    let soleInHelper = ".forcefullyCrashRenderer(" notin result[headStart ..< ws]
    siteOk = bare and soleInHelper and wc.len > 0 and wc[0] notin {'0' .. '9'}
  let ownKillRe = re2("""[\w$]+===["`]own kill["`]&&[\w$]+\(["`]death notice["`]\);""")
  let ownKill = result.countRe(ownKillRe)
  let reloadLog = result.count("Reloading after the hang kill: %s")
  if timedSites != 1 or not siteOk or ownKill != 1 or reloadLog != 1:
    echo &"  [FAIL] D: the hang-kill helper's `<wc>.forcefullyCrashRenderer()` statement " &
      &"followed by its timing log found {timedSites} time(s) (well-formed: {ord(siteOk)}; " &
      &"{anyCrash} forcefullyCrashRenderer call(s) in total), \"own kill\" -> death-notice reload " &
      &"{ownKill} time(s), post-kill reload log {reloadLog} time(s); expected 1/1/1/1; " &
      "re-audit the unresponsive watchdog"
    quit(1)

  let escalateCall = "globalThis.__cdbHungKillEscalate(" & wc & "),"
  let helperPrefix = HELPER_JS.strip() & "," & escalateCall
  let armed =
    at >= helperPrefix.len and
    result[at - wc.len - helperPrefix.len ..< at - wc.len] == helperPrefix
  let escalateCalls = result.count("globalThis.__cdbHungKillEscalate(")
  let hs = result.helperState()

  if armed and escalateCalls == 1 and hs.marker == 1 and hs.defsOk:
    echo &"  [OK] D: SIGKILL fallback already armed before forcefullyCrashRenderer ({MARKER})"
    patchesApplied += 1
  elif not armed and escalateCalls == 0 and hs.marker == 0:
    let ins = at - wc.len
    result = result[0 ..< ins] & helperPrefix & result[ins .. ^1]
    let hs2 = result.helperState()
    if result.count(helperPrefix & wc & crashCall) != 1 or
        result.count("globalThis.__cdbHungKillEscalate(") != 1 or hs2.marker != 1 or
        not hs2.defsOk:
      echo "  [FAIL] D: SIGKILL fallback call did not land cleanly"
      quit(1)
    echo &"  [OK] D: SIGKILL fallback armed before {wc}.forcefullyCrashRenderer() " &
      "(hang-kill helper)"
    patchesApplied += 1
  else:
    echo &"  [FAIL] D: {ord(armed)} armed site(s), {escalateCalls} __cdbHungKillEscalate call(s), " &
      &"marker={hs.marker}; expected 0/0/0 (pristine) or 1/1/1 (applied); re-audit"
    quit(1)

  if patchesApplied < EXPECTED_PATCHES:
    echo &"  [FAIL] Only {patchesApplied}/{EXPECTED_PATCHES} patches applied"
    quit(1)

when isMainModule:
  if paramCount() != 1:
    echo "Usage: fix_renderer_clean_exit_reload <path_to_index.js>"
    quit(1)
  let filePath = paramStr(1)
  echo "=== Patch: fix_renderer_clean_exit_reload ==="
  echo &"  Target: {filePath}"
  if not fileExists(filePath):
    echo &"  [FAIL] File not found: {filePath}"
    quit(1)
  let input = readFile(filePath)
  let output = apply(input)
  if output != input:
    writeFile(filePath, output)
    echo &"  [PASS] Hang-kill SIGKILL fallback: {EXPECTED_PATCHES}/{EXPECTED_PATCHES} patches applied"
  else:
    echo "  [PASS] No changes needed (already applied)"
