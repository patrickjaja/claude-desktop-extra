# @patch-target: app.asar.contents/.vite/build/index.js
# @patch-type: nim
#
# "Extra" area inside the claude.ai Settings modal (Themes + Community Features + Cowork (Linux) +
# Computer Use + Models + Anthropic Features + Deployment).
#
# The Settings modal is rendered by the REMOTE claude.ai SPA inside the mainView
# WebContentsView, so the UI cannot be a React route of ours: it is injected into
# the live page. This patch is the main-process half of that.
#
#   * ipcMain handlers: cdb-extra:themes-list / :paths / :reveal / :diag,
#     cdb-flags:catalog / :read / :set / :unset,
#     cdb-deploy:read / :mode / :set / :apply / :raw / :save-raw / :ollama, cdb-app:relaunch.
#     cdb-themes:apply and cdb-themes:active are NOT registered here - they are
#     owned by add_feature_theme_picker.nim and the page calls them directly.
#   * the writer of the 1P/3P deployment mode and of the third-party configuration
#     the app boots from. Both files are upstream's own and user-level - the
#     persisted deploymentMode key in <userData>-3p/claude_desktop_config.json and
#     the applied entry of <userData>-3p/configLibrary - so no patch to the
#     bootstrap and no root is needed. /etc/claude-desktop/managed-settings.json
#     is only ever READ (it needs root and, when valid, wins over both).
#     The pinned key catalog in js/extra_settings_main.js is version-sensitive:
#     re-extract it from the bundle's schema on an upstream bump.
#   * the single writer of growthbookOverrides in <userData>/claude-desktop-extra.json
#     (atomic tmp+rename). The .jsonc is human-owned and never created or
#     rewritten here; entries a user put there win per flag id, and the UI shows
#     those toggles as disabled with that reason instead of pretending otherwise.
#   * page installation on every http(s) dom-ready: insertCSS (never CSP-gated,
#     no external asset) plus one executeJavaScript whose return value is logged.
#
# The renderer reaches all of this through the fixed-method cdbExtra bridge added
# by add_feature_extra_settings_bridge.nim (a separate .nim because the
# orchestrator stages every @patch-target in isolation - a patch can only touch
# the file named in its own header).
#
# Cross-patch state is read lazily via globalThis: same-anchor prefix injections
# stack in reverse order, so this code RUNS BEFORE add_feature_custom_themes
# installs globalThis.__cdbThemes. Handlers tolerate a missing registry.
#
# Sub-patches B, C and D publish three upstream internals onto globalThis so
# js/extra_settings_main.js (a different chunk) can reach them; none of them
# changes what upstream does (names below are 4.23118.0):
#   B  globalThis.__cdbRelaunchApp     upstream's relaunchApp (see below).
#   C  globalThis.__cdbNavigation      upstream's "Navigation" eIPC interface,
#        Uy=go(Hy,"Navigation",Xy,{events:[["navigate",[["path",I]]]]})
#      main navigates the SPA with Uy.getDispatcher(webContents)?.dispatchNavigate(path)
#      (openSettings uses "/settings/desktop"). The registry is chunk-local, so
#      the Cowork (Linux) deep link (cdb-extra:open-settings) has no other way in.
#   D  globalThis.__cdbCoworkVmProbe   upstream's sync getter of the cached
#      local Cowork VM probe,
#        function Xrr(){return Hrr}
#      where Yrr() memoizes Hrr={qemuPath,firmwarePath,virtiofsdPath,...,kvm}
#      (v20.3155.1: rLa() memoizes XIa, getter iLa; the minifier dropped the
#      redundant `,XIa` / `,ZIa` returns, so both tails are accepted).
#      The Cowork (Linux) page shows what the app found at start (the probe is
#      cached per process, so a KVM permission fixed later needs a restart).
#      D sits after the Yrr/Xrr pair, away from the Promise.all arguments that
#      fix_cowork_firmware_paths_linux.nim rewrites.
# Consumers tolerate each global being absent (one diagnostic line, then a
# fallback), so a moved anchor fails the build here, never the app.
#
# Break risk: VERY LOW on the desktop side - no regex against minified app code,
# only the stable "use strict"; prefix and standard Electron APIs. The real
# fragility is the remote Settings markup: the page script anchors on semantics
# only ([role=dialog] plus the visible text of known nav items), never on a
# generated class name, and every failure is soft (one diagnostic line, then
# nothing - Ctrl+Shift+T stays the robust fallback).

import std/[os, strutils, json]
# `regex` (pure Nim) rather than std/nre: nre dlopens the legacy libpcre.so.3 at
# runtime, which Ubuntu 24.04 - the CI test host - no longer ships (PCRE2 only),
# so an nre-built binary exits 1 before it reads its input. Every other patch
# that the feature-test harnesses execute uses `regex` for exactly this reason.
import regex

# The shared IPC sender guard (globalThis.__cdbSenderGuard) every main-side
# module of ours consults. It rides in this always-on core patch, emitted ahead
# of the Extra settings IIFE and outside its platform gate, so there is exactly
# one definition at runtime; consumers look it up at call time and fail closed.
const GUARD_JS = staticRead("../../js/sender_guard.js")
# The shared Ollama context probe (globalThis.__cdbOllamaProbe, issue #377):
# the Models page "test" (custom models, a community module) and the Deployment
# page both ask it. Same arrangement as the guard: emitted once, ahead of the
# IIFE and outside its platform gate; consumers look it up at call time and
# treat a missing probe as "not Ollama".
const PROBE_JS = staticRead("../../js/ollama_probe.js")
const MAIN_JS = staticRead("../../js/extra_settings_main.js")
const PAGE_JS = staticRead("../../js/extra_settings_page.js")
const PAGE_CSS = staticRead("../../js/extra_settings_page.css")

# The page script and its stylesheet are spliced into the main-process IIFE as
# JS string literals (escapeJson yields a quoted, fully escaped literal). The
# placeholders are plain strings in the .js so it passes node --check unpatched.
const EXTRA_JS =
  GUARD_JS & PROBE_JS &
  MAIN_JS.replace("\"__CDB_EX_PAGE_SRC__\"", escapeJson(PAGE_JS)).replace(
    "\"__CDB_EX_PAGE_CSS__\"", escapeJson(PAGE_CSS)
  )

const EXPECTED_PATCHES = 4 # A IIFE, B relaunch, C navigation, D VM probe

# Positive end-state markers (Rule 6): the build tag, one handler name per panel
# from the main half, one class name from the page half, and the sender guard's
# own definition - so a partially spliced payload cannot report success. The
# guard marker is its assignment, not the bare global name: the community
# modules injected earlier into this same file read globalThis.__cdbSenderGuard
# by name, and a bare-name marker would make sub-patch A see a "partial
# injection" on a pristine bundle.
const MARKERS = [
  "__cdb_extra_settings", "\"cdb-flags:set\"", "\"cdb-deploy:mode\"", "cdbx-navgroup",
  "globalThis.__cdbSenderGuard = Object.freeze(",
  "globalThis.__cdbOllamaProbe = Object.freeze(",
]

proc markersPresent(s: string): int =
  for m in MARKERS:
    if m in s:
      result.inc

proc isIdentChar(c: char): bool =
  c in {'A' .. 'Z', 'a' .. 'z', '0' .. '9', '_', '$'}

proc referencesIdent(code, ident: string): bool =
  ## True when `ident` occurs in `code` as a whole JS identifier token.
  var i = code.find(ident)
  while i >= 0:
    let before = i == 0 or not isIdentChar(code[i - 1])
    let after = i + ident.len >= code.len or not isIdentChar(code[i + ident.len])
    if before and after:
      return true
    i = code.find(ident, i + 1)
  false

proc apply*(input: string): string =
  result = input

  # Compile-time splice sanity: neither placeholder may survive into the bundle.
  if "__CDB_EX_PAGE_SRC__" in EXTRA_JS or "__CDB_EX_PAGE_CSS__" in EXTRA_JS:
    echo "  [FAIL] page src/css placeholder was not substituted -- js/extra_settings_main.js drifted"
    quit(1)

  # Our own payload must never contain sub-patch B's end-state shape, or that
  # sub-patch would read its own idempotency marker out of sub-patch A's output.
  var guardMatch: RegexMatch2
  if EXTRA_JS.find(re2"""\}globalThis\.__cdbRelaunchApp=""", guardMatch):
    echo "  [FAIL] js/extra_settings_main.js contains the relaunch-capture end-state shape -- " &
      "sub-patch B's idempotency check would false-positive"
    quit(1)

  # Same for C and D: our payload reads both globals by name, but must never
  # contain their end-state shapes.
  if EXTRA_JS.find(re2"""[\w$]+=globalThis\.__cdbNavigation=[\w$]+\(""", guardMatch) or
      EXTRA_JS.find(re2"""\}globalThis\.__cdbCoworkVmProbe=[\w$]+;""", guardMatch):
    echo "  [FAIL] js/extra_settings_main.js contains a capture end-state shape (navigation / VM probe) -- " &
      "sub-patch C or D's idempotency check would false-positive"
    quit(1)

  var patchesApplied = 0

  # ── Sub-patch A: the Extra settings IIFE ───────────────────────────────
  # Idempotency: assert OUR injected end-state, never merely the absence of
  # something else.
  let present = markersPresent(result)
  if present == MARKERS.len:
    echo "  [OK] Extra settings area already injected (" & $present & "/" & $MARKERS.len &
      " markers present)"
    patchesApplied.inc
  elif present > 0:
    echo "  [FAIL] Partial injection detected (" & $present & "/" & $MARKERS.len &
      " markers) -- refusing to patch on top; re-audit the bundle"
    quit(1)
  else:
    let strictPrefix = "\"use strict\";"
    if result.startsWith(strictPrefix):
      result = strictPrefix & EXTRA_JS & result[strictPrefix.len .. ^1]
      echo "  [OK] Extra settings IIFE inserted after \"use strict\""
    else:
      result = EXTRA_JS & result
      echo "  [OK] Extra settings IIFE prepended"

    let found = markersPresent(result)
    if found < MARKERS.len:
      for m in MARKERS:
        if m notin result:
          echo "  [FAIL] marker missing after injection: " & m
      echo "  [FAIL] Only " & $found & "/" & $MARKERS.len &
        " markers present -- aborting"
      quit(1)
    echo "  [OK] " & $found & "/" & $MARKERS.len & " end-state markers verified"
    patchesApplied.inc

  # ── Sub-patch B: publish upstream's relaunch primitive ─────────────────
  # `cdb-app:relaunch` used `app.relaunch(); app.exit(0)`, which emits neither
  # "before-quit" nor "will-quit" and therefore skips every registered
  # onQuitCleanup handler: the Cowork VM is killed instead of stopped, MCP child
  # processes are cut off, and the main window's geometry is never persisted.
  # Upstream's own primitive is
  #   function nfi(e=[]){a.app.isPackaged?sA(!0,e):Uk(e)}
  # and since v3.1623.0 it first derives the forwarded args from the parameter
  # (the 3P->1P boot flag is appended when a 3P install runs in 1P mode):
  #   function FHa(e=[]){let t=G().type==="3p"&&ou()==="1p"?[...e,j$t]:e;a.app.isPackaged?Mj(!0,t):fj(t)}
  # where sA/Mj sets the latch that bypasses the before-quit veto interceptor,
  # stashes the relaunch args and calls app.quit() so the cleanup pass runs and
  # the relaunch happens at the end of it. Capture it onto globalThis so
  # js/extra_settings_main.js (a different chunk) can reach it; that file keeps
  # the old exit(0) path as a fallback, so a moved anchor degrades to the
  # previous behaviour rather than a dead button.
  block:
    const RELAUNCH_ASSIGN = "globalThis.__cdbRelaunchApp="
    # Idempotency must key off OUR injected END-STATE, and that end-state has to
    # be distinguishable from any MENTION of the same global. sub-patch A has
    # already spliced js/extra_settings_main.js into `result` by this point, and
    # that file reads the global by name - so a bare substring search would start
    # reporting "already patched" the day anyone writes an assignment to it
    # there, leaving the bundle silently uncaptured on a green build. Anchor on
    # the injection's structural neighbour instead: the closing brace of the
    # captured function declaration immediately followed by the assignment.
    let landedPat = re2"""\}globalThis\.__cdbRelaunchApp=[\w$]+;"""
    var landed: RegexMatch2
    if result.find(landedPat, landed):
      echo "  [OK] relaunch capture already present (idempotent)"
      patchesApplied.inc
    else:
      # `regex` has no backreferences, so every name that must agree is captured
      # at each of its positions and compared explicitly below - the same idiom
      # add_feature_files_quick_open_worker uses for its method params.
      # Groups: 0 function, 1 parameter, 2 optional `let` name, 3 its initializer,
      # 4 and 5 the names the two arms forward.
      let relaunchPat =
        re2"""function ([\w$]+)\(([\w$]+)=\[\]\)\{(?:let ([\w$]+)=([^;{}]*);)?[\w$]+\.app\.isPackaged\?[\w$]+\(!0,([\w$]+)\):[\w$]+\(([\w$]+)\)\}"""
      # Count first: a second matching site after a re-minify would mean we are
      # guessing which one to capture.
      let hits = findAll(result, relaunchPat)
      if hits.len != 1:
        echo "  [FAIL] relaunchApp capture: " & $hits.len &
          " matches (expected exactly 1) -- re-audit the bundle"
        quit(1)
      let m = hits[0]
      let fnName = result[m.group(0)]
      let param = result[m.group(1)]
      # The arms forward the `let` local when there is one, else the parameter.
      var fwd = param
      if m.group(2) != reNonCapture:
        fwd = result[m.group(2)]
        let initExpr = result[m.group(3)]
        if not referencesIdent(initExpr, param):
          echo "  [FAIL] relaunchApp capture: `let " & fwd & "=" & initExpr &
            "` does not derive from the parameter `" & param & "` -- wrong site"
          quit(1)
      if result[m.group(4)] != fwd or result[m.group(5)] != fwd:
        echo "  [FAIL] relaunchApp capture: the two arms forward (" & result[m.group(4)] &
          ", " & result[m.group(5)] & ") but the expected name is `" & fwd &
          "` -- wrong site"
        quit(1)
      result =
        result[0 ..< m.boundaries.a] & result[m.boundaries] & RELAUNCH_ASSIGN & fnName &
        ";" & result[m.boundaries.b + 1 .. ^1]
      if not result.find(landedPat, landed):
        echo "  [FAIL] relaunchApp capture did not land"
        quit(1)
      echo "  [OK] relaunch capture: upstream relaunchApp `" & fnName & "` (forwards `" &
        fwd & "`) published as globalThis.__cdbRelaunchApp"
      patchesApplied.inc

  # ── Sub-patch C: publish upstream's Navigation eIPC interface ──────────
  # 4.23118.0: Uy=go(Hy,"Navigation",Xy,{events:[["navigate",[["path",I]]]]})
  # -> Uy=globalThis.__cdbNavigation=go(Hy,"Navigation",...). The value is the
  # same object; only a second reference to it is kept. The minifier has used
  # double quotes and backticks for these strings, so both are accepted.
  block:
    let landedPat =
      re2"""[\w$]+=globalThis\.__cdbNavigation=[\w$]+\([\w$]+,["`]Navigation["`],"""
    let landed = findAll(result, landedPat)
    if landed.len == 1:
      echo "  [OK] navigation capture already present (idempotent)"
      patchesApplied.inc
    elif landed.len > 1:
      echo "  [FAIL] navigation capture: " & $landed.len & " end-state hits (expected 1)"
      quit(1)
    else:
      # Groups: 0 the interface variable, 1 the factory, 2 and 3 the two quote
      # characters around Navigation (compared below: no backreferences here).
      let navPat =
        re2"""([\w$]+)=([\w$]+)\([\w$]+,(["`])Navigation(["`]),[\w$]+,\{events:\[\[["`]navigate["`]"""
      let hits = findAll(result, navPat)
      if hits.len != 1:
        echo "  [FAIL] navigation capture: " & $hits.len &
          " matches (expected exactly 1) -- re-audit the bundle"
        quit(1)
      let m = hits[0]
      if result[m.group(2)] != result[m.group(3)]:
        echo "  [FAIL] navigation capture: mismatched quotes around Navigation -- wrong site"
        quit(1)
      let varName = result[m.group(0)]
      let at = m.group(0).b + 2 # after `X=`
      result = result[0 ..< at] & "globalThis.__cdbNavigation=" & result[at .. ^1]
      if findAll(result, landedPat).len != 1:
        echo "  [FAIL] navigation capture did not land"
        quit(1)
      echo "  [OK] navigation capture: upstream Navigation interface `" & varName &
        "` published as globalThis.__cdbNavigation"
      patchesApplied.inc

  # ── Sub-patch D: publish upstream's cached local Cowork VM probe ───────
  # 4.23118.0 (tail of the memoized probe Yrr and its sync getter Xrr):
  #   return Hrr={qemuPath:t,firmwarePath:n,virtiofsdPath:r,...,kvm:s},Hrr})(),Urr}function Xrr(){return Hrr}
  # v20.3155.1 (the comma-returns are gone; same values, an assignment
  # expression yields the object it assigns):
  #   function rLa(){return ZIa??=(async()=>{...;return XIa={qemuPath:t,...,kvm:s}})()}function iLa(){return XIa}
  # -> the same, followed by `globalThis.__cdbCoworkVmProbe=<getter>;`.
  block:
    let landedPat = re2"""\}globalThis\.__cdbCoworkVmProbe=[\w$]+;"""
    let landed = findAll(result, landedPat)
    if landed.len == 1:
      echo "  [OK] VM probe capture already present (idempotent)"
      patchesApplied.inc
    elif landed.len > 1:
      echo "  [FAIL] VM probe capture: " & $landed.len & " end-state hits (expected 1)"
      quit(1)
    else:
      # Groups: 0 the cache assigned, 1 the cache the IIFE returns (older
      # minifier output only), 2 the memo the outer function returns (older
      # output only), 3 the getter, 4 the cache the getter returns. 0, 4 and
      # (when present) 1 must agree.
      let probePat =
        re2"""([\w$]+)=\{qemuPath:[\w$]+,firmwarePath:[\w$]+,virtiofsdPath:[\w$]+,[^{}]*,kvm:[\w$]+\}(?:,([\w$]+))?\}\)\(\)(?:,([\w$]+))?\}function ([\w$]+)\(\)\{return ([\w$]+)\}"""
      let hits = findAll(result, probePat)
      if hits.len != 1:
        echo "  [FAIL] VM probe capture: " & $hits.len &
          " matches (expected exactly 1) -- re-audit the bundle"
        quit(1)
      let m = hits[0]
      let cache = result[m.group(0)]
      let getter = result[m.group(3)]
      if result[m.group(4)] != cache or
          (m.group(1) != reNonCapture and result[m.group(1)] != cache):
        echo "  [FAIL] VM probe capture: the getter `" & getter & "` returns `" &
          result[m.group(4)] & "`, the probe caches `" & cache & "` -- wrong site"
        quit(1)
      # The probe must be the body of a memo `function F(){return M??=(async()=>{`
      # that opens in the same function: the nearest such opener before the
      # match, with no other function between it and the match.
      const memoOpen = "??=(async()=>{"
      let openAt = result.rfind(memoOpen, last = m.boundaries.a)
      if openAt < 0 or m.boundaries.a - openAt > 4000 or
          "function" in result[openAt ..< m.boundaries.a]:
        echo "  [FAIL] VM probe capture: no `X??=(async()=>{` memo opens the probe's function -- wrong site"
        quit(1)
      var memoStart = openAt
      while memoStart > 0 and isIdentChar(result[memoStart - 1]):
        memoStart.dec
      let memo = result[memoStart ..< openAt]
      const memoHead = "(){return "
      if memo.len == 0 or memoStart < memoHead.len or
          result[memoStart - memoHead.len ..< memoStart] != memoHead:
        echo "  [FAIL] VM probe capture: the memo before the probe is not `function F(){return M??=` -- wrong site"
        quit(1)
      if m.group(2) != reNonCapture and result[m.group(2)] != memo:
        echo "  [FAIL] VM probe capture: the probe function returns `" &
          result[m.group(2)] & "` but memoizes `" & memo & "` -- wrong site"
        quit(1)
      let at = m.boundaries.b + 1
      result =
        result[0 ..< at] & "globalThis.__cdbCoworkVmProbe=" & getter & ";" &
        result[at .. ^1]
      if findAll(result, landedPat).len != 1:
        echo "  [FAIL] VM probe capture did not land"
        quit(1)
      echo "  [OK] VM probe capture: upstream getter `" & getter & "` (cache `" & cache &
        "`, memo `" & memo & "`) published as globalThis.__cdbCoworkVmProbe"
      patchesApplied.inc

  if patchesApplied < EXPECTED_PATCHES:
    echo "  [FAIL] Only " & $patchesApplied & "/" & $EXPECTED_PATCHES &
      " patches applied"
    quit(1)

when isMainModule:
  if paramCount() != 1:
    echo "Usage: add_feature_extra_settings <path_to_index.js>"
    quit(1)

  let filePath = paramStr(1)
  echo "=== Patch: add_feature_extra_settings ==="
  echo "  Target: " & filePath

  if not fileExists(filePath):
    echo "  [FAIL] File not found: " & filePath
    quit(1)

  let input = readFile(filePath)
  let output = apply(input)

  if output != input:
    writeFile(filePath, output)
    echo "  [PASS] Extra settings area (Themes + Community Features + Cowork (Linux) + Computer Use + Models + Anthropic Features + Deployment) added"
  else:
    echo "  [WARN] No changes made"
