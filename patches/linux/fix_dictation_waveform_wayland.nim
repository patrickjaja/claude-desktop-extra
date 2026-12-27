# @patch-target: app.asar.contents/.vite/build/index.js
# @patch-type: nim
#
# Voice dictation waveform on native Wayland (#408): a solid black bar until the
# window changes size, while dictation itself works. Reported with NVIDIA
# drivers; same report upstream: anthropics/claude-code#119473.
#
# claude.ai's waveform code draws its first size on a canvas clone passed through
# transferControlToOffscreen(), with a main-thread
# getContext("2d", {willReadFrequently: true}). Under GPU compositing on Wayland
# such a canvas is a CPU-raster buffer imported as a LINEAR dma-buf; making that
# import fail on Intel reproduces the black bar. That NVIDIA fails at the same
# import is a hypothesis. After a resize the page draws on a normal canvas, and
# X11 and XWayland are not affected.
#
# Injects js/waveform_canvas_main.js at the head of the main bundle; on native
# Wayland it executes js/waveform_canvas_page.js on dom-ready in every app page
# and every pop-out window, which turns willReadFrequently off for transferred
# canvases only (see both headers). The waveform never reads pixels back.
#
# The page is remote claude.ai code (app://localhost in 3P mode), so the fix is
# injected at run time rather than patched into a bundle on disk.
#
# Removal condition: the waveform chunk no longer pairs
# transferControlToOffscreen with a main-thread willReadFrequently 2d context
# (check the live claude.ai copy too). The harness
# scripts/tests/linux/test-waveform-canvas-wayland.mjs pins it on the bundled copy.
#
# Break risk: VERY LOW - no regex on minified app code, only the bundle-head
# anchor and standard Electron/Node and DOM APIs.

import std/[os, strutils, strformat]

const MAIN_JS = staticRead("../../js/waveform_canvas_main.js")
const PAGE_JS = staticRead("../../js/waveform_canvas_page.js")
const PLACEHOLDER = "\"__CDB_WC_PAGE_SRC__\""
# One marker per injected module, so a half-injected bundle is a loud failure
# rather than an [OK] backed by a false premise (AGENTS.md Rule 6).
const MARKERS = ["__CDB_WAVEFORM_CANVAS__", "__CDB_WAVEFORM_CANVAS_PAGE__"]
const EXPECTED_PATCHES = 2 # main module + embedded page source

proc escapeJs(s: string): string =
  result = s
  result = result.replace("\\", "\\\\")
  result = result.replace("\"", "\\\"")
  result = result.replace("\n", "\\n")
  result = result.replace("\r", "")

proc buildInjection(): string =
  if MAIN_JS.count(PLACEHOLDER) != 1:
    echo "  [FAIL] waveform canvas: page-source placeholder must occur exactly once in js/waveform_canvas_main.js"
    quit(1)
  "\n" & MAIN_JS.replace(PLACEHOLDER, "\"" & escapeJs(PAGE_JS) & "\"") & "\n"

proc countMarkers(s: string): int =
  for m in MARKERS:
    if s.count(m) == 1:
      inc result

proc anyMarker(s: string): bool =
  for m in MARKERS:
    if m in s:
      return true

proc apply(content: string): string =
  result = content
  if countMarkers(result) == EXPECTED_PATCHES:
    echo "  [OK] waveform canvas: all modules already present (idempotent)"
    return
  if anyMarker(result):
    echo &"  [FAIL] waveform canvas: bundle is half-patched or double-patched ({countMarkers(result)}/{EXPECTED_PATCHES} markers exactly once) - re-audit"
    quit(1)
  # After the directive when it is still first in the staged bundle, otherwise
  # prepended (an earlier patch in basename order already owns the head by then).
  let strictPrefix = "\"use strict\";"
  if result.startsWith(strictPrefix):
    result = strictPrefix & buildInjection() & result[strictPrefix.len .. ^1]
    echo "  [OK] waveform canvas injected after \"use strict\""
  else:
    result = buildInjection() & result
    echo "  [OK] waveform canvas prepended"
  let applied = countMarkers(result)
  if applied < EXPECTED_PATCHES:
    echo &"  [FAIL] Only {applied}/{EXPECTED_PATCHES} waveform-canvas modules present exactly once after patching"
    quit(1)

when isMainModule:
  if paramCount() != 1:
    echo "Usage: fix_dictation_waveform_wayland <path_to_index.js>"
    quit(1)
  let filePath = paramStr(1)
  echo "=== Patch: fix_dictation_waveform_wayland ==="
  echo "  Target: " & filePath
  if not fileExists(filePath):
    echo "  [FAIL] File not found: " & filePath
    quit(1)
  let input = readFile(filePath)
  let output = apply(input)
  if output != input:
    writeFile(filePath, output)
  echo &"  [PASS] All {EXPECTED_PATCHES} patches applied"
