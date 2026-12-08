# @patch-target: app.asar.contents/.vite/build/index.js
# @patch-type: nim
#
# Per-profile tray identity on Linux (issue #369).
#
# Problem: every running profile creates its tray icon with `setToolTip(app.getName())`
# ("Claude") and no profile label in the tray context menu, while Chromium derives
# the StatusNotifierItem `Id` (`Claude_status_icon_1`) from `app.getName()`.
# Changing `app.setName()` per profile is unsafe because Chromium's `os_crypt`
# (`gnome-libsecret` / `KWallet` / `safeStorage`) keys decryption on `app.getName()`.
#
# Fix:
#   - Sub-patch A (tooltip helper `Z6a` in v18.35363.2): suffixes `setToolTip`
#     with `" (<profile>)"` on Linux when `CLAUDE_PROFILE` is a valid named profile
#     (non-"default", `[A-Za-z0-9_-]+`). Covers SNI hover hosts (Quickshell,
#     waybar, KDE Plasma) and X11 XEmbed (`gtk_status_icon_set_tooltip_text`).
#     Logs one `[profile-tray]` diagnostic line on first call.
#   - Sub-patch B (tray context menu `m0c` in v18.35363.2): prepends a disabled
#     header item `{label: "<app> (<profile>)", enabled: !1}` and `{type: "separator"}`
#     inside `aia([...])` before `"Show App"`, covering click-to-menu tray hosts
#     such as GNOME AppIndicator.
#
# Default profile (`CLAUDE_PROFILE` unset or `"default"`), invalid profile names,
# and non-Linux platforms are untouched. Neither sub-patch touches `new Tray(...),`
# so `fix_tray_left_click.nim` and `fix_tray_icon_theme.nim` compose cleanly.

import std/[os, strformat, strutils]
import regex

const EXPECTED_PATCHES = 2
const TIP_MARKER = "/*__cdb_profile_tray_tip_v1__*/"
const MENU_MARKER = "/*__cdb_profile_tray_menu_v1__*/"

let tipRe = re2(
  """function ([\w$]+)\(\)\{([\w$]+)&&!([\w$]+)\.isDestroyed\(\)&&([\w$]+)\.setToolTip\(([\w$]+)\.app\.getName\(\)\)\}"""
)

let tipDoneHeadRe = re2(
  """function ([\w$]+)\(\)\{([\w$]+)&&!([\w$]+)\.isDestroyed\(\)&&([\w$]+)\.setToolTip\(/\*__cdb_profile_tray_tip_v1__\*/"""
)

let tipDoneTailRe = re2("""return r\}\)\(([\w$]+)\.app\.getName\(\)\)\)\}""")

let menuRe = re2(
  """(function [\w$]+\(\)\{let ([\w$]+)=([\w$]+)\(\[)(\{label:[\w$]+\(\)\.formatMessage\(\{defaultMessage:["`]Show App["`],id:["`][^"`]+["`]\}\),click:)"""
)

let menuDoneHeadRe = re2(
  """(function [\w$]+\(\)\{let ([\w$]+)=([\w$]+)\(\[)/\*__cdb_profile_tray_menu_v1__\*/"""
)

let showAppPrefixRe = re2(
  """^\{label:[\w$]+\(\)\.formatMessage\(\{defaultMessage:["`]Show App["`],id:["`][^"`]+["`]\}\),click:"""
)

proc allMatches(s: string, r: Regex2): seq[RegexMatch2] =
  for m in findAll(s, r):
    result.add m

proc buildTipReplacement(fnName, trayVar, ns: string): string =
  "function " & fnName & "(){" & trayVar & "&&!" & trayVar & ".isDestroyed()&&" & trayVar &
    ".setToolTip(" & TIP_MARKER &
    "((b)=>{const p=process.platform===\"linux\"?process.env.CLAUDE_PROFILE:\"\";" &
    "const ok=typeof p===\"string\"&&p!==\"default\"&&/^[A-Za-z0-9_-]+$/.test(p);" &
    "const r=ok?b+\" (\"+p+\")\":b;" &
    "if(!globalThis.__cdbProfileTrayLogged){globalThis.__cdbProfileTrayLogged=1;" &
    "try{(globalThis.__cdbDiag||console.log)(\"[profile-tray] tooltip=\"+JSON.stringify(r)+(ok?\" (profile=\"+p+\")\":\" (default)\"))}catch(_x){}}" &
    "return r})(" & ns & ".app.getName()))}"

proc buildMenuInjection(ns: string): string =
  MENU_MARKER &
    "...((()=>{const p=process.platform===\"linux\"?process.env.CLAUDE_PROFILE:\"\";" &
    "return typeof p===\"string\"&&p!==\"default\"&&/^[A-Za-z0-9_-]+$/.test(p)" &
    "?[{label:" & ns &
    ".app.getName()+\" (\"+p+\")\",enabled:!1},{type:\"separator\"}]:[]})()),"

proc findBuildFromTemplateNs(s: string, startAt: int, localVar: string): string =
  let stopAt = min(s.len, startAt + 2500)
  let tail = s[startAt ..< stopAt]
  let retRe = re2(
    "return ([\\w$]+)\\.Menu\\.buildFromTemplate\\(" & escapeRe(localVar) & "\\)\\}"
  )
  let ms = allMatches(tail, retRe)
  if ms.len != 1:
    return ""
  if tail[0 ..< ms[0].boundaries.a].contains("function "):
    return ""
  tail[ms[0].group(0)]

proc findTipDone(s: string): int =
  for m in allMatches(s, tipDoneHeadRe):
    let v1 = s[m.group(1)]
    let v2 = s[m.group(2)]
    let v3 = s[m.group(3)]
    if v1 != v2 or v2 != v3:
      continue
    let fnName = s[m.group(0)]
    let searchStart = m.boundaries.b + 1
    let searchEnd = min(s.len, searchStart + 600)
    let tail = s[searchStart ..< searchEnd]
    var tailMatch: RegexMatch2
    if find(tail, tipDoneTailRe, tailMatch):
      let ns = tail[tailMatch.group(0)]
      let expected = buildTipReplacement(fnName, v1, ns)
      if s.continuesWith(expected, m.boundaries.a):
        inc result

proc findMenuDone(s: string): int =
  for m in allMatches(s, menuDoneHeadRe):
    let headEnd = m.group(0).b + 1
    let localVar = s[m.group(1)]
    let ns = findBuildFromTemplateNs(s, m.boundaries.b + 1, localVar)
    if ns.len == 0:
      continue
    let inj = buildMenuInjection(ns)
    if not s.continuesWith(inj, headEnd):
      continue
    let afterInj = headEnd + inj.len
    if afterInj >= s.len:
      continue
    var showMatch: RegexMatch2
    if find(s[afterInj ..< min(s.len, afterInj + 200)], showAppPrefixRe, showMatch):
      inc result

proc apply*(input: string): string =
  result = input
  var patchesApplied = 0

  let tipMarkers = result.count(TIP_MARKER)
  let menuMarkers = result.count(MENU_MARKER)
  if tipMarkers > 0 or menuMarkers > 0:
    if tipMarkers == 1 and menuMarkers == 1 and result.findTipDone() == 1 and
        result.findMenuDone() == 1:
      echo "  [OK] tray tooltip and context-menu profile identity already present (idempotent)"
      return input
    echo &"  [FAIL] partial/corrupted profile tray state (tipMarkers={tipMarkers}, menuMarkers={menuMarkers}, tipDone={result.findTipDone()}, menuDone={result.findMenuDone()})"
    raise newException(
      ValueError,
      "fix_profile_tray_identity: partial or corrupted state - re-extract a pristine bundle",
    )

  # Sub-patch A: suffix main tray tooltip (Z6a)
  var tipMatches: seq[RegexMatch2]
  for m in allMatches(result, tipRe):
    if result[m.group(1)] == result[m.group(2)] and
        result[m.group(2)] == result[m.group(3)]:
      tipMatches.add m
  if tipMatches.len != 1:
    echo &"  [FAIL] tray tooltip helper: {tipMatches.len} matches (want 1)"
    raise newException(ValueError, "fix_profile_tray_identity: tooltip anchor moved")

  let tm = tipMatches[0]
  let tipFn = result[tm.group(0)]
  let trayVar = result[tm.group(1)]
  let tipNs = result[tm.group(4)]
  let tipRepl = buildTipReplacement(tipFn, trayVar, tipNs)
  result = result[0 ..< tm.boundaries.a] & tipRepl & result[tm.boundaries.b + 1 .. ^1]
  echo &"  [OK] Sub-patch A: tray tooltip suffixed per profile (fn {tipFn}, tray {trayVar}, ns {tipNs})"
  inc patchesApplied

  # Sub-patch B: prepend disabled profile header + separator to tray context menu (m0c)
  let menuMatches = allMatches(result, menuRe)
  if menuMatches.len != 1:
    echo &"  [FAIL] tray context menu builder: {menuMatches.len} matches (want 1)"
    raise newException(ValueError, "fix_profile_tray_identity: menu anchor moved")

  let mm = menuMatches[0]
  let localVar = result[mm.group(1)]
  let menuNs = findBuildFromTemplateNs(result, mm.boundaries.b + 1, localVar)
  if menuNs.len == 0:
    echo &"  [FAIL] tray context menu return Menu.buildFromTemplate({localVar}) not found"
    raise
      newException(ValueError, "fix_profile_tray_identity: menu return anchor moved")
  if menuNs != tipNs:
    echo &"  [FAIL] Electron namespace mismatch between tooltip ({tipNs}) and menu ({menuNs})"
    raise newException(ValueError, "fix_profile_tray_identity: namespace mismatch")

  let menuInj = buildMenuInjection(menuNs)
  let insertAt = mm.group(0).b + 1
  result = result[0 ..< insertAt] & menuInj & result[insertAt .. ^1]
  echo &"  [OK] Sub-patch B: tray context menu header prepended (var {localVar}, ns {menuNs})"
  inc patchesApplied

  # Positive end-state assertion
  if result.count(TIP_MARKER) != 1 or result.count(MENU_MARKER) != 1 or
      result.findTipDone() != 1 or result.findMenuDone() != 1:
    echo "  [FAIL] end-state assertion failed after patching"
    raise
      newException(ValueError, "fix_profile_tray_identity: end-state assertion failed")

  if patchesApplied != EXPECTED_PATCHES:
    echo &"  [FAIL] Only {patchesApplied}/{EXPECTED_PATCHES} patches applied"
    raise newException(ValueError, "fix_profile_tray_identity: incomplete")

when isMainModule:
  if paramCount() != 1:
    echo "Usage: fix_profile_tray_identity <path_to_index.js>"
    quit(1)

  let filePath = paramStr(1)
  echo "=== Patch: fix_profile_tray_identity ==="
  echo &"  Target: {filePath}"

  if not fileExists(filePath):
    echo &"  [FAIL] File not found: {filePath}"
    quit(1)

  let input = readFile(filePath)
  var output: string
  try:
    output = apply(input)
  except ValueError as e:
    echo "  [FAIL] " & e.msg
    quit(1)

  if output != input:
    writeFile(filePath, output)
    echo "  [PASS] Profile tray identity patch applied"
  else:
    echo "  [PASS] No changes needed (already applied)"
