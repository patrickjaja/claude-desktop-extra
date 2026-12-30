# @patch-target: app.asar.contents/.vite/build/index.js
# @patch-type: nim
#
# Let a third-party gateway's non-Anthropic models through, opt-in (default OFF):
# `allowNonAnthropicModels` in claude-desktop-extra.json(c), switched from
# Settings -> Extra -> Community Features -> Inference.
#
# Since v18.19841.1, upstream extracted the 3P model validators (`ix`, `rx`, `lT`)
# into `.vite/build/managedConfigSchemas.js`. This patch handles the main-bundle
# half:
#   A. Injects js/allow_non_anthropic_models.js at the head of index.js.
#   B-precondition. Verifies gateway /v1/models discovery still imports its
#      validator from `./managedConfigSchemas.js` via `q("<digest>")`. The
#      filter callback is `.filter((e=>...))` up to v20.3155.2 and
#      `.filter(e=>...)` since v20.10192.0 (the minifier dropped the parens
#      around arrow arguments); both heads match. The filter has no
#      `deniedModels` check: that policy (v20.10192.0) is applied elsewhere and
#      this patch does not touch it.
#   E. Adds `cdbAllowNonAnthropicModels:{status:"supported"}` to the Setup
#      window's `--desktop-features` JSON when enabled.
#
# Companion patches:
#   - add_feature_allow_non_anthropic_models_schemas.nim (managedConfigSchemas.js)
#   - add_feature_allow_non_anthropic_models_ion.nim (ion-dist SPA)

import std/[os, strformat, strutils]
import regex

const MODULE_JS = staticRead("../../js/allow_non_anthropic_models.js")

const MARKER = "__CDB_ALLOW_NONANTHROPIC__"
const GUARD =
  "(globalThis.__cdbAllowNonAnthropicModels&&globalThis.__cdbAllowNonAnthropicModels())"
const MARK_E = "/*cdb-mb:setup-window*/"
const ION_FLAG = "cdbAllowNonAnthropicModels:{status:\"supported\"}"
const EXPECTED_PATCHES = 2 # A module, E setup-window signal
const GUARD_SITES = 1 # E (B and D live in managedConfigSchemas.js)

proc endState(s: string): array[2, int] =
  [s.count(MARKER), s.count(MARK_E & "(" & GUARD & "?{...")]

proc verifyDiscoveryPrecondition(s: string) =
  let discoveryRe =
    re2"""\.filter\(\(*[\w$]+=>([\w$]+)\([\w$]+,[\w$]+\.id\)\.ok\|\|[\w$]+\.anthropicFamilyTier\)"""
  var discoveryCallees: seq[string] = @[]
  for m in s.findAll(discoveryRe):
    discoveryCallees.add(s[m.group(0)])
  if discoveryCallees.len != 1:
    echo &"  [FAIL] allow-non-anthropic-models: gateway discovery filter matched {discoveryCallees.len}/1 - re-audit"
    quit(1)
  let vname = discoveryCallees[0].replace("$", "\\$")

  let schemaReqRe =
    re2"""var\{values:([\w$]+)\}=require\(["`]\./managedConfigSchemas\.js["`]\),([\w$]+)=[\w$]+=>\{if\(!Object\.hasOwn\(([\w$]+),[\w$]+\)\)throw Error\(`\./managedConfigSchemas\.js has no export"""
  var qFns: seq[string] = @[]
  for m in s.findAll(schemaReqRe):
    if s[m.group(0)] == s[m.group(2)]:
      qFns.add(s[m.group(1)])
  if qFns.len != 1:
    echo &"  [FAIL] allow-non-anthropic-models: managedConfigSchemas.js import helper matched {qFns.len}/1 - re-audit"
    quit(1)
  let qFn = qFns[0].replace("$", "\\$")

  let bindRe = re2("(?:var |,)" & vname & "=" & qFn & """\(["`]([0-9a-f]{12})["`]\)""")
  var digests: seq[string] = @[]
  for m in s.findAll(bindRe):
    digests.add(s[m.group(0)])
  if digests.len != 1:
    echo &"  [FAIL] allow-non-anthropic-models: gateway discovery validator {discoveryCallees[0]} is not bound via {qFns[0]}(digest) ({digests.len}/1) - re-audit"
    quit(1)
  echo &"  [OK] B precondition (index): gateway discovery calls {discoveryCallees[0]} -> managedConfigSchemas[{digests[0]}]"

proc apply*(input: string): string =
  result = input

  let have = endState(result)
  let guardTotal = result.count(GUARD)
  if have == [1, 1] and guardTotal == GUARD_SITES and result.count(ION_FLAG) == 1:
    verifyDiscoveryPrecondition(result)
    echo "  [OK] allow-non-anthropic-models (index): module and setup-window guard already present (idempotent)"
    return
  if have != [0, 0] or guardTotal != 0 or result.count(ION_FLAG) != 0:
    echo &"  [FAIL] allow-non-anthropic-models (index): half-patched bundle (module x{have[0]}, setup-window x{have[1]}, guard text x{guardTotal}) - re-audit"
    quit(1)

  verifyDiscoveryPrecondition(result)

  # E. setup-window signal for the ion-dist half
  var n = 0
  result = result.replace(
    re2"""(defaultMessage:["`]Configure Third-Party Inference\\u2026["`],id:["`][^"`]{1,40}["`][}]\),webPreferences:[{]preload:[^{}]{0,100}?mainView\.js["`]\),(?:\.\.\.[\w$]+\(\),)?additionalArguments:\[`--desktop-features=\$[{]JSON\.stringify\()([\w$]+(?:\.[\w$]+)*\(\))(\)[}]`\][}])""",
    proc(m: RegexMatch2, s: string): string =
      inc n
      let feats = s[m.group(1)]
      s[m.group(0)] & MARK_E & "(" & GUARD & "?{..." & feats & "," & ION_FLAG & "}:" &
        feats & ")" & s[m.group(2)],
  )
  if n != 1:
    echo &"  [FAIL] allow-non-anthropic-models: E setup-window --desktop-features matched {n}/1 - re-audit"
    quit(1)
  echo "  [OK] E setup-window --desktop-features: switch signal added"

  # A. inject at the head, after a leading "use strict"; when present, else prepend.
  let strictPrefix = "\"use strict\";"
  if result.startsWith(strictPrefix):
    result = strictPrefix & MODULE_JS & "\n;\n" & result[strictPrefix.len .. ^1]
    echo "  [OK] A allow-non-anthropic-models module injected after \"use strict\""
  else:
    result = MODULE_JS & "\n;\n" & result
    echo "  [OK] A allow-non-anthropic-models module prepended"

  let after = endState(result)
  var applied = 0
  for c in after:
    if c == 1:
      inc applied
  if applied < EXPECTED_PATCHES or result.count(GUARD) != GUARD_SITES or
      result.count(ION_FLAG) != 1:
    echo &"  [FAIL] Only {applied}/{EXPECTED_PATCHES} allow-non-anthropic-models (index) parts present after patching (guard text x{result.count(GUARD)}, want {GUARD_SITES})"
    quit(1)

when isMainModule:
  if paramCount() != 1:
    echo "Usage: add_feature_allow_non_anthropic_models <path_to_index.js>"
    quit(1)
  let filePath = paramStr(1)
  echo "=== Patch: add_feature_allow_non_anthropic_models ==="
  echo "  Target: " & filePath
  if not fileExists(filePath):
    echo "  [FAIL] File not found: " & filePath
    quit(1)
  let input = readFile(filePath)
  let output = apply(input)
  if output != input:
    writeFile(filePath, output)
    echo &"  [PASS] allow non-Anthropic models (index) applied ({EXPECTED_PATCHES}/{EXPECTED_PATCHES} parts)"
  else:
    if endState(output) != [1, 1]:
      echo "  [FAIL] No changes made and the patched end-state is absent"
      quit(1)
    echo "  [OK] Already applied (no changes needed)"
