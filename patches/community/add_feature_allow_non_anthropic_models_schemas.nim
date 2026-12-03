# @patch-target: app.asar.contents/.vite/build/managedConfigSchemas.js
# @patch-type: nim
#
# Companion to add_feature_allow_non_anthropic_models.nim (v18.19841.1+):
# Upstream moved the 3P model validators (`ix`, `rx`, `lT`) out of index.js into
# standalone `.vite/build/managedConfigSchemas.js`. This patch guards both checks
# there using `globalThis.__cdbAllowNonAnthropicModels` (defined by index.js):
#   B. `rx`, the gateway/mantle branch of the per-provider validator `ix`.
#   D. `lT`, the `[custom-3p]` non-1P tier-pin check.

import std/[os, strformat, strutils]
import regex

const GUARD =
  "(globalThis.__cdbAllowNonAnthropicModels&&globalThis.__cdbAllowNonAnthropicModels())"
const MARK_B = "/*cdb-mb:validator*/"
const MARK_D = "/*cdb-mb:tier-pin*/"
const EXPECTED_PATCHES = 2
const GUARD_SITES = 2

proc endState(s: string): array[2, int] =
  [s.count(MARK_B & GUARD), s.count(MARK_D & GUARD)]

proc verifySchemasPrecondition(s: string) =
  let armRe =
    re2"""function ([\w$]+)\([\w$]+,[\w$]+\)[{].{0,100}?.{0,100}?switch\([\w$]+\)[{].{0,100}?.{0,100}?.{0,100}?case["`]gateway["`]:case["`]mantle["`]:return ([\w$]+)\("""
  var validators: seq[string] = @[]
  var armCallees: seq[string] = @[]
  for m in s.findAll(armRe):
    validators.add(s[m.group(0)])
    armCallees.add(s[m.group(1)])
  if validators.len != 1:
    echo &"  [FAIL] allow-non-anthropic-models (schemas): per-provider validator switch matched {validators.len}/1 - re-audit"
    quit(1)

  let vEsc = validators[0].replace("$", "\\$")
  let exportRe = re2("[\"`]?[0-9a-f]{12}[\"`]?\\s*:\\s*" & vEsc & "(?![\\w$])")
  let exportHits = s.findAll(exportRe).len
  if exportHits != 1:
    echo &"  [FAIL] allow-non-anthropic-models (schemas): validator {validators[0]} not exported with 12-hex digest ({exportHits}/1) - re-audit"
    quit(1)

  var guardedFns: seq[string] = @[]
  for m in s.findAll(
    re2"""function ([\w$]+)\([\w$]+\)[{]return (?:\/\*cdb-mb:validator\*\/\(globalThis\.__cdbAllowNonAnthropicModels&&globalThis\.__cdbAllowNonAnthropicModels\(\)\)\|\|)?[\w$]+\([\w$]+\)\?[{]ok:!0[}]:[{]ok:!1,reason:"expected a gateway model route"""
  ):
    guardedFns.add(s[m.group(0)])
  if guardedFns.len != 1 or armCallees[0] != guardedFns[0]:
    echo &"  [FAIL] allow-non-anthropic-models (schemas): validator arm calls {armCallees}, guarded function {guardedFns} - re-audit"
    quit(1)
  echo &"  [OK] B precondition (schemas): {validators[0]} exported & gateway arm calls {guardedFns[0]}"

proc apply*(input: string): string =
  result = input

  let have = endState(result)
  let guardTotal = result.count(GUARD)
  if have == [1, 1] and guardTotal == GUARD_SITES:
    verifySchemasPrecondition(result)
    echo "  [OK] allow-non-anthropic-models (schemas): both guards already present (idempotent)"
    return
  if have != [0, 0] or guardTotal != 0:
    echo &"  [FAIL] allow-non-anthropic-models (schemas): half-patched file (validator x{have[0]}, tier-pin x{have[1]}, guard text x{guardTotal}) - re-audit"
    quit(1)

  verifySchemasPrecondition(result)

  # B. gateway/mantle validator, pinned by its reason string.
  var n = 0
  result = result.replace(
    re2"""(function [\w$]+\([\w$]+\)[{]return )([\w$]+\([\w$]+\))(\?[{]ok:!0[}]:[{]ok:!1,reason:"expected a gateway model route)""",
    proc(m: RegexMatch2, s: string): string =
      inc n
      s[m.group(0)] & MARK_B & GUARD & "||" & s[m.group(1)] & s[m.group(2)],
  )
  if n != 1:
    echo &"  [FAIL] allow-non-anthropic-models (schemas): B gateway validator matched {n}/1 - re-audit"
    quit(1)
  echo "  [OK] B gateway model validator: guard added"

  # D. [custom-3p] tier-pin check, non-1P branch, pinned by its result tag.
  n = 0
  result = result.replace(
    re2"""(if\(![\w$]+\([\w$]+\)\)return )([\w$]+\([\w$]+\)&&![\w$]+\([\w$]+\)\?[{]ok:!1,why:"not_anthropic"[}])""",
    proc(m: RegexMatch2, s: string): string =
      inc n
      s[m.group(0)] & "!" & MARK_D & GUARD & "&&" & s[m.group(1)],
  )
  if n != 1:
    echo &"  [FAIL] allow-non-anthropic-models (schemas): D tier-pin check matched {n}/1 - re-audit"
    quit(1)
  echo "  [OK] D [custom-3p] tier-pin check: guard added"

  let after = endState(result)
  var applied = 0
  for c in after:
    if c == 1:
      inc applied
  if applied < EXPECTED_PATCHES or result.count(GUARD) != GUARD_SITES:
    echo &"  [FAIL] Only {applied}/{EXPECTED_PATCHES} allow-non-anthropic-models (schemas) parts present after patching (guard text x{result.count(GUARD)}, want {GUARD_SITES})"
    quit(1)

when isMainModule:
  if paramCount() != 1:
    echo "Usage: add_feature_allow_non_anthropic_models_schemas <path_to_managedConfigSchemas.js>"
    quit(1)
  let filePath = paramStr(1)
  echo "=== Patch: add_feature_allow_non_anthropic_models_schemas ==="
  echo "  Target: " & filePath
  if not fileExists(filePath):
    echo "  [FAIL] File not found: " & filePath
    quit(1)
  let input = readFile(filePath)
  let output = apply(input)
  if output != input:
    writeFile(filePath, output)
    echo &"  [PASS] allow non-Anthropic models (schemas) applied ({EXPECTED_PATCHES}/{EXPECTED_PATCHES} parts)"
  else:
    if endState(output) != [1, 1]:
      echo "  [FAIL] No changes made and the patched end-state is absent"
      quit(1)
    echo "  [OK] Already applied (no changes needed)"
