# @patch-target: app.asar.contents/.vite/build/index.js
# @patch-type: nim
#
# Custom models: list models served by an Anthropic-compatible endpoint
# (DeepSeek's /anthropic API is the reference) in the Code tab's model picker
# NEXT TO Anthropic's own, and route the CLI's requests for them to that
# endpoint with the provider's key. Additive: the subscription login and every
# Claude model stay as they are - unlike 3p/managed-settings mode, which is
# exclusive. Driven by the `customModels` key of claude-desktop-extra.jsonc.
#
# Six sub-patches:
#   A. Prefix js/custom_models_gateway.js (the routing gateway, which defines
#      globalThis.__cdbCmGateway) and js/custom_models_main.js after
#      "use strict";, gateway first. The main module reads the config,
#      attaches the CDP Fetch domain to claude.ai webContents and appends our
#      entries to the `model_selector_config` of the /api/bootstrap RESPONSE
#      (the page builds the picker from it and reports the ids back to the
#      app), owns the Settings switch IPC, and runs the gateway: an HTTP
#      server on a Unix socket in this process that sends requests for our
#      models to their provider and every other request on to
#      api.anthropic.com unchanged. Since Claude Code CLI 2.1.339 the CLI
#      loads no external JS (BUN_OPTIONS is ignored), so routing cannot run
#      inside the CLI any more.
#   B. Splice `await cliEnv(<base env>)` into the Code session manager's
#      `buildSessionEnv(scope, baseConfig, ...)`, which derives the session env
#      (`let u=await h(n.sessionEnv)`) at every Code session spawn - the main
#      session, its forks and side chats, SSH included (sub-patch D takes it
#      back out there). Not the base env builder itself: upstream memoises that
#      for 30 s (BASE_CONFIG_TTL_MS), which made the switch reach new sessions
#      late, and its temporary config-loading queries run no model. Anchored
#      on the method name, which the minifier keeps (the method forwards to a
#      free function since v4.4212.0; the body is found under the name it
#      forwards to), and the `.sessionEnv` argument of the base config
#      parameter. When the feature is off cliEnv() contributes {} and the
#      session is exactly upstream's; when on it waits for a gateway start in
#      flight (so the first session after the app starts is routed) and adds
#      ONE marker variable (CDB_CUSTOM_MODELS_SESSION), nothing upstream reads. The gateway's
#      own variables are NOT added here: upstream evaluates this env for
#      "talks to its own endpoint" (ANTHROPIC_UNIX_SOCKET, a non-https base
#      URL) and would hold Code Mode back (`routeHeldBack`), refuse side
#      chats, drop model variables... - see E. The Cowork session's env
#      builder (`[LAM]`) is deliberately not touched.
#   C. Route two fields of the session's `initialize` control request (the
#      one the app sends the CLI when a Code session opens: `{subtype:
#      "initialize",hooks,...,appendSystemPrompt:this.initConfig?.
#      appendSystemPrompt,...,agents:this.initConfig?.agents,...}`, in a
#      code-split chunk) through `agents()` / `appendSystemPrompt()` of the
#      main module. Those are the Agent SDK's programmatic sub-agent
#      definitions and system-prompt suffix: one sub-agent type per custom
#      model and one line that tells Claude the models exist. That request
#      belongs to the Agent SDK's generic Query, which every SDK session
#      goes through (Cowork, Dispatch, SSH...), so the query's transport is
#      passed along: its options.env is the env copy the CLI was spawned
#      with, and only a copy E pointed at the gateway is recognised. Each
#      function returns its input untouched for any other session and when
#      the feature is off. The two shapes that check relies on - the Query
#      keeping `this.transport`, the transport keeping `options.env` - are
#      asserted here (exactly once each), so a move fails the build.
#   D. Call `remoteSpawn(options)` of the main module at the start of
#      `configureSSHSpawn(options, ...)`, the Code session manager's method
#      that turns a session into an SSH (or WSL) one. Its env is the same
#      Code session env B marked; the remote CLI cannot reach the gateway's
#      socket, so remoteSpawn() takes the marker back out - before the query
#      is spawned (E then leaves it alone) and before upstream's remote
#      spawner, which refuses a loopback inference address, sees the env.
#   E. Route the Agent SDK's own copy of `options.env` inside `query()`
#      (`I=A?{...A}:{...process.env};I.CLAUDE_CODE_ENTRYPOINT||="sdk-ts",...`)
#      through `spawnEnv(copy, options)` of the main module, with query()'s
#      own options parameter (model, fallbackModel). That copy is made right
#      before the transport spawns the CLI and is held by the transport alone
#      (`new X({...,env:I,...})`, asserted here), so no upstream reader of the
#      session env ever sees what is added to it. spawnEnv() touches only a
#      copy that carries B's marker: it removes the marker and, while the
#      feature is on, the gateway listens and no other gateway is in the env,
#      adds what the gateway's env() returns (unix transport:
#      ANTHROPIC_UNIX_SOCKET, ANTHROPIC_BASE_URL=http://cm-gateway.invalid,
#      _CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL=1), the model slots and
#      CLAUDE_CODE_MAX_CONTEXT_TOKENS. A query that is NOT routed and names a
#      custom model (model, fallback model or a model variable) makes
#      spawnEnv() throw instead: that id would go to Anthropic.
#   F. Call `modelGuard(model, this.transport)` at the start of the SDK
#      Query's `setModel(model)`: a switch to a custom model on a CLI that was
#      not spawned through the gateway is refused the same way.
#
# Break risk: VERY LOW for A (stable "use strict"; anchor). LOW for B - a
# method name and a property name with an exact-count check; if upstream
# reshapes that method the build fails loud here. To find it again:
# grep -ao "buildSessionEnv([^)]*){.\{0,60\}" across index*.js, then
# grep -ao "async function <name>(.\{0,80\}" for the body it forwards to.
# LOW for C - two literal anchors plus the two shape asserts, each expected
# exactly once across the concatenated bundle; to find them again:
# rg 'subtype:"initialize"', rg 'this.transport=', rg 'updateEnv('.
# LOW for D - a method name, which the minifier keeps; rg 'configureSSHSpawn('.
# LOW for E - SDK string literals (CLAUDE_CODE_ENTRYPOINT||="sdk-ts",
# CLAUDE_AGENT_SDK_VERSION||=) next to the copy, exactly once; to find it
# again: grep -ao '.\{0,60\}CLAUDE_AGENT_SDK_VERSION||=' index*.js.
# LOW for F - the set_model control request's literal, exactly once, on the
# class that keeps `this.transport`; to find it again: rg 'subtype:"set_model"'.

import std/[os, strutils]
import regex

const MAIN_JS = staticRead("../../js/custom_models_main.js")
const GATEWAY_JS = staticRead("../../js/custom_models_gateway.js")

const MARKER = "__CDB_CUSTOM_MODELS__"

proc gatewayDefLine(src: string): string =
  ## The line of the gateway module that defines its global, as the module
  ## spells it: A's end-state marker for the gateway half (a global's marker
  ## comes from its defining line). "" when the module has none.
  const name = "globalThis.__cdbCmGateway"
  for line in src.splitLines():
    let t = line.strip()
    if not t.startsWith(name):
      continue
    let rest = t[name.len .. ^1].strip(trailing = false)
    if rest.len > 1 and rest[0] == '=' and rest[1] != '=':
      return t
  ""

const GATEWAY_DEF = gatewayDefLine(GATEWAY_JS)
# B. The session env goes through upstream's managed-network-env helper
# (`let d=await t.hd(r.sessionEnv)`; it fills managed proxy/CA variables the
# env lacks, then enforces managed proxy settings). Since v5.11492.0 it may take
# a second options argument (`t.wf(r.sessionEnv,f?{composed:..}:void 0)`, which
# managed proxy keys may override); that argument is kept as is. We hand that helper
# `{...r.sessionEnv,...cliEnv(r.sessionEnv)}` instead, so managed policy still
# has the last word; cliEnv() sets no network variables.
# Since v4.4212.0 the method only forwards, prepending an identity thunk:
#   buildSessionEnv(...e){return JO((()=>({organizationUuid:..,accountUuid:..})),...e)}
#   async function JO(e,n,r,i,...,u=!1){let d=await t.hd(r.sessionEnv),...
# so the base config, the method's second argument, is the function's THIRD
# parameter. The method name survives minification; the function's name does
# not, so it is read from the forwarder and the body is matched under that
# name. Trailing parameters may carry a default (`u=!1`).
# Since v6.28899.2 the helper's result is no longer the first declarator:
#   async function SO(e,n,r,...,p=!1){let m,h=r.oauthAccount?.orgId,g=await t.sf(r.sessionEnv,f?{..,onNotLoaded:()=>{m=..}}:void 0)
# so plain declarators (`m`, or `h=<member chain>`, no calls) may precede it.
# cliEnv() is awaited (the body is an async function): while the feature is
# on it waits for a gateway start in flight, so the first session after the
# app starts is routed.
proc envSplice(base: string): string =
  "{..." & base &
    ".sessionEnv,...((globalThis.__cdbCustomModels&&await globalThis.__cdbCustomModels.cliEnv(" &
    base & ".sessionEnv))||{})}"

# Group 0 = the rest parameter, group 1 = the function, group 2 = the spread.
let envForwarderRe =
  re2"""buildSessionEnv\(\.\.\.([\w$]+)\)\{return ([\w$]+)\(\(\(\)=>\(\{[^{}]*\}\)\),\.\.\.([\w$]+)\)\}"""

proc identRe(name: string): string =
  name.replace("$", "\\$")

proc envSiteRe(fn: string): Regex2 =
  re2(
    "(async function " & identRe(fn) &
      """\([\w$]+,[\w$]+,([\w$]+)(?:,[\w$]+(?:=[^,(){}]+)?)*\)\{let (?:[\w$]+(?:=[!\w$.?]+)?,)*[\w$]+=await [\w$]+(?:\.[\w$]+)?\()([\w$]+)\.sessionEnv([,)])"""
  )

# Our injected end-state, asserted positively (Rule 6): the splice, made with
# that same third parameter, as the helper's argument.
proc envEndStateRe(fn: string): Regex2 =
  re2(
    "async function " & identRe(fn) &
      """\([\w$]+,[\w$]+,([\w$]+)(?:,[\w$]+(?:=[^,(){}]+)?)*\)\{let (?:[\w$]+(?:=[!\w$.?]+)?,)*[\w$]+=await [\w$]+(?:\.[\w$]+)?\(\{\.\.\.([\w$]+)\.sessionEnv,\.\.\.\(\(globalThis\.__cdbCustomModels&&await globalThis\.__cdbCustomModels\.cliEnv\(([\w$]+)\.sessionEnv\)\)\|\|\{\}\)\}[,)]"""
  )

# The function buildSessionEnv forwards to, or "" unless exactly one forwarder.
proc envForwardee(s: string): string =
  var names: seq[string]
  for m in s.findAll(envForwarderRe):
    if s[m.group(0)] == s[m.group(2)]:
      names.add s[m.group(1)]
  if names.len == 1:
    names[0]
  else:
    ""

proc envEndStateCount(s, fn: string): int =
  for m in s.findAll(envEndStateRe(fn)):
    let p = s[m.group(0)]
    if s[m.group(1)] == p and s[m.group(2)] == p:
      inc result

# C. The two initialize-request fields, as the minifier spells them, each
# routed with the query's transport (see the header).
const INIT_SITES = [
  (
    "appendSystemPrompt:this.initConfig?.appendSystemPrompt",
    "appendSystemPrompt:((globalThis.__cdbCustomModels&&globalThis.__cdbCustomModels.appendSystemPrompt)||function(x){return x})(this.initConfig?.appendSystemPrompt,this.transport)",
  ),
  (
    "agents:this.initConfig?.agents",
    "agents:((globalThis.__cdbCustomModels&&globalThis.__cdbCustomModels.agents)||function(x){return x})(this.initConfig?.agents,this.transport)",
  ),
]
# What sessionRouted() reads at run time: the Query's transport field and
# the transport's options.env. Asserted before C is applied.
let transportShapeRes = [
  re2"""\{this\.transport=[\w$]+,this\.isSingleUserTurn=""",
  re2"""updateEnv\([\w$]+\)\{this\.options\.env\?Object\.assign\(this\.options\.env,""",
]

proc initSitesDone(s: string): int =
  ## How many of the C sites carry our end-state (0, 1 or 2).
  for site in INIT_SITES:
    if site[1] in s:
      inc result

# D. configureSSHSpawn(options, ...): the method name survives minification,
# its parameter names do not.
const REMOTE_CALL =
  "((globalThis.__cdbCustomModels&&globalThis.__cdbCustomModels.remoteSpawn)||function(){})"
let sshSiteRe = re2"""(async configureSSHSpawn\(([\w$]+)(?:,[\w$]+)*\)\{)"""
let sshEndStateRe =
  re2"""async configureSSHSpawn\(([\w$]+)(?:,[\w$]+)*\)\{\(\(globalThis\.__cdbCustomModels&&globalThis\.__cdbCustomModels\.remoteSpawn\)\|\|function\(\)\{\}\)\(([\w$]+)\);"""

proc sshEndStateCount(s: string): int =
  ## Our call, made with the method's own first parameter.
  for m in s.findAll(sshEndStateRe):
    if s[m.group(0)] == s[m.group(1)]:
      inc result

# E. The Agent SDK's copy of options.env in query(), routed through
# spawnEnv() together with query()'s options (its first parameter: model,
# fallbackModel - what the guard checks). Groups of the copy: 0 = the copy,
# 1 = options.env, 2 = the spread (same name as 1), 3 and 4 = the copy again;
# the end state adds 5 = the options argument.
const SPAWN_CALL =
  "((globalThis.__cdbCustomModels&&globalThis.__cdbCustomModels.spawnEnv)||function(x){return x})"
let sdkEnvCopyRe =
  re2"""([\w$]+)=([\w$]+)\?\{\.\.\.([\w$]+)\}:\{\.\.\.process\.env\};([\w$]+)\.CLAUDE_CODE_ENTRYPOINT\|\|="sdk-ts",([\w$]+)\.CLAUDE_AGENT_SDK_VERSION\|\|="""
let sdkEnvEndStateRe =
  re2"""([\w$]+)=\(\(globalThis\.__cdbCustomModels&&globalThis\.__cdbCustomModels\.spawnEnv\)\|\|function\(x\)\{return x\}\)\(([\w$]+)\?\{\.\.\.([\w$]+)\}:\{\.\.\.process\.env\},([\w$]+)\);([\w$]+)\.CLAUDE_CODE_ENTRYPOINT\|\|="sdk-ts",([\w$]+)\.CLAUDE_AGENT_SDK_VERSION\|\|="""
# query(options, internals): `function q(e,t){let{isSingleUserTurn:..}=t,
# {systemPrompt:..,...p}=e??{},` - the options parameter, read where the copy
# is made (no other function in between, the copy's options.env destructured
# from those options).
let sdkQueryHeadRe =
  re2"""function [\w$]+\(([\w$]+),([\w$]+)\)\{let\{isSingleUserTurn:[^{}]*\}=([\w$]+),\{systemPrompt:[^{}]*\}=([\w$]+)\?\?\{\},"""
const QUERY_HEAD_MAX = 20000

type EnvSite = tuple[copy, env, opts: string, a, b: int]

proc sdkEnvSites(s: string, ended: bool): seq[EnvSite] =
  ## The copy sites whose names agree: the copy's name, options.env, the
  ## options argument (end state only) and where the site starts / ends.
  for m in s.findAll(if ended: sdkEnvEndStateRe else: sdkEnvCopyRe):
    let c = s[m.group(0)]
    let e = s[m.group(1)]
    if ended:
      if e == s[m.group(2)] and s[m.group(4)] == c and s[m.group(5)] == c:
        result.add((c, e, s[m.group(3)], m.boundaries.a, m.boundaries.b + 1))
    elif e == s[m.group(2)] and s[m.group(3)] == c and s[m.group(4)] == c:
      result.add((c, e, "", m.boundaries.a, m.boundaries.b + 1))

proc queryOptionsAt(s, env: string, at: int): string =
  ## The options parameter of the query() function the copy at `at` sits in,
  ## or "" unless exactly one header lies within QUERY_HEAD_MAX before it, no
  ## other function starts in between and options.env comes from there.
  let lo = max(0, at - QUERY_HEAD_MAX)
  let w = s[lo ..< at]
  var found: seq[RegexMatch2]
  for m in w.findAll(sdkQueryHeadRe):
    if w[m.group(1)] == w[m.group(2)] and w[m.group(0)] == w[m.group(3)]:
      found.add m
  if found.len != 1:
    return ""
  let between = w[found[0].boundaries.a .. ^1]
  if between.count("function ") != 1:
    return ""
  if not between.contains(re2("[,{]env:" & identRe(env) & "[,}=]")):
    return ""
  w[found[0].group(0)]

proc literalEnd(s: string, open: int): int =
  ## The index of the bracket closing the one at `open` (one of ([{), string
  ## and template literals skipped; -1 when it does not close.
  var depth = 0
  var i = open
  while i < s.len:
    let c = s[i]
    if c in {'"', '\'', '`'}:
      inc i
      while i < s.len and s[i] != c:
        if s[i] == '\\':
          inc i
        inc i
    elif c in {'(', '[', '{'}:
      inc depth
    elif c in {')', ']', '}'}:
      dec depth
      if depth == 0:
        return i
    inc i
  -1

proc objectHasKey(s: string, open, close: int, key: string): bool =
  ## `key` (e.g. "env:I") is a top-level entry of the object literal s[open..close].
  var depth = 0
  var i = open
  while i <= close:
    let c = s[i]
    if c in {'"', '\'', '`'}:
      inc i
      while i < s.len and s[i] != c:
        if s[i] == '\\':
          inc i
        inc i
    elif c in {'(', '[', '{'}:
      inc depth
    elif c in {')', ']', '}'}:
      dec depth
    elif depth == 1 and (s[i - 1] == ',' or s[i - 1] == '{') and s.continuesWith(key, i) and
        i + key.len <= close and s[i + key.len] in {',', '}'}:
      return true
    inc i
  false

# The transport that spawns the CLI is built from that copy: the FIRST `new
# X({abortController:..,...})` after it, with `env:I` an entry of that very
# argument object. What sessionRouted() and modelGuard() rely on
# (transport.options.env IS the copy spawnEnv() saw) and why no upstream
# reader holds the copy.
const TRANSPORT_WINDOW = 8000

proc transportTakesCopy(s, copy: string, at: int): bool =
  var m: RegexMatch2
  if not s.find(re2"""new [\w$]+\(\{abortController:""", m, at):
    return false
  if m.boundaries.a > at + TRANSPORT_WINDOW:
    return false
  let open = m.boundaries.b - "abortController:".len
  let close = literalEnd(s, open)
  close > open and objectHasKey(s, open, close, "env:" & copy)

# F. modelGuard() at the start of the SDK Query's setModel(model): a switch
# to a custom model on a CLI that was not spawned through the gateway is
# refused. The Query keeps its transport (`{this.transport=` - asserted by C)
# in the same class, so the guard gets `this.transport`.
const GUARD_CALL =
  "((globalThis.__cdbCustomModels&&globalThis.__cdbCustomModels.modelGuard)||function(){})"
let setModelRe =
  re2"""async setModel\(([\w$]+)\)\{await this\.request\(\{subtype:"set_model",model:([\w$]+)\}\)\}"""
let setModelEndStateRe =
  re2"""async setModel\(([\w$]+)\)\{\(\(globalThis\.__cdbCustomModels&&globalThis\.__cdbCustomModels\.modelGuard\)\|\|function\(\)\{\}\)\(([\w$]+),this\.transport\);await this\.request\(\{subtype:"set_model",model:([\w$]+)\}\)\}"""

proc setModelSites(s: string, ended: bool): seq[int] =
  for m in s.findAll(if ended: setModelEndStateRe else: setModelRe):
    let p = s[m.group(0)]
    if s[m.group(1)] == p and (not ended or s[m.group(2)] == p):
      result.add m.boundaries.a

proc setModelOnQuery(s: string, at: int): bool =
  ## The Query class's `{this.transport=` comes before the site with no other
  ## class in between.
  let t = s.rfind("{this.transport=", last = at)
  t >= 0 and not s[t ..< at].contains(re2"""(?:^|[^\w$])class[\s{]""")

const EXPECTED_PATCHES = 6 # A, B, C, D, E, F

proc buildInjection(): string =
  if GATEWAY_DEF == "":
    raise newException(
      ValueError,
      "custom_models_gateway.js has no `globalThis.__cdbCmGateway = ...` line",
    )
  if MARKER notin MAIN_JS:
    raise newException(ValueError, "custom_models_main.js lost its marker")
  GATEWAY_JS & "\n" & MAIN_JS

proc mainInjected(s: string): bool =
  ## A's end state: both halves present.
  MARKER in s and GATEWAY_DEF != "" and GATEWAY_DEF in s

proc apply*(input: string): string =
  result = input
  var patchesApplied = 0

  # A. gateway + main module injection. Idempotency: positive end-state
  # (Rule 6) - both halves, the gateway by its defining line.
  if mainInjected(result):
    echo "  [OK] custom models: gateway and main module already present (idempotent)"
    inc patchesApplied
  elif MARKER in result:
    echo "  [FAIL] custom models: main module present without the gateway module - re-audit"
  else:
    let injection = buildInjection()
    let strictPrefix = "\"use strict\";"
    if result.startsWith(strictPrefix):
      result = strictPrefix & injection & result[strictPrefix.len .. ^1]
      echo "  [OK] custom models: gateway and main module injected after \"use strict\""
    else:
      result = injection & result
      echo "  [OK] custom models: gateway and main module prepended"
    if mainInjected(result):
      inc patchesApplied
    else:
      echo "  [FAIL] custom models: gateway or main module not present after injection"

  # B. CLI environment splice. Exactly one buildSessionEnv forwarder, and
  # exactly one body under the name it forwards to.
  let envFn = envForwardee(result)
  let already =
    if envFn == "":
      0
    else:
      envEndStateCount(result, envFn)
  if envFn == "":
    echo "  [FAIL] custom models: expected exactly 1 `buildSessionEnv(...e){return F((()=>({..})),...e)}` forwarder" &
      " - the Code session env builder moved; re-audit sub-patch B"
  elif already == 1:
    # Idempotent only with no unpatched site of the same shape left.
    let left = result.findAll(envSiteRe(envFn)).len
    if left == 0:
      echo "  [OK] custom models: CLI env splice already present (idempotent)"
      inc patchesApplied
    else:
      echo "  [FAIL] custom models: env splice present with " & $left &
        " unpatched buildSessionEnv site(s) left - re-audit"
  elif already > 1:
    echo "  [FAIL] custom models: env splice present " & $already &
      " times, expected 1 - re-audit"
  else:
    var count = 0
    var sameParam = true
    result = result.replace(
      envSiteRe(envFn),
      proc(m: RegexMatch2, s: string): string =
        inc count
        if s[m.group(1)] != s[m.group(2)]:
          sameParam = false
        s[m.group(0)] & envSplice(s[m.group(2)]) & s[m.group(3)],
    )
    if count != 1 or not sameParam:
      echo "  [FAIL] custom models: expected exactly 1 `async function " & envFn &
        "(_,_,r,...){let u=await h(r.sessionEnv[,...])`, found " & $count &
        (if sameParam: "" else: " spreading another name") &
        " - the Code session env copy moved; re-audit sub-patch B"
    elif envEndStateCount(result, envFn) != 1:
      echo "  [FAIL] custom models: env splice missing after replacement"
    else:
      echo "  [OK] custom models: cliEnv() spliced into buildSessionEnv's body " & envFn &
        " (1 match)"
      inc patchesApplied

  # C. Sub-agent definitions and the system-prompt suffix of the initialize
  # request. Both sites or nothing: half a patch would list the types in the
  # system prompt without defining them, or the reverse. And only while the
  # transport shape sessionRouted() reads is where it expects.
  var shapeOk = true
  for r in transportShapeRes:
    let n = result.findAll(r).len
    if n != 1:
      echo "  [FAIL] custom models: the SDK transport shape moved (" & $n &
        " matches, expected 1) - " &
        "sessionRouted() reads Query.transport.options.env; re-audit sub-patch C"
      shapeOk = false
  let done = initSitesDone(result)
  if not shapeOk:
    discard
  elif done == INIT_SITES.len:
    var left = 0
    for site in INIT_SITES:
      left += result.count(site[0])
    if left == 0:
      echo "  [OK] custom models: initialize request already routed (idempotent)"
      inc patchesApplied
    else:
      echo "  [FAIL] custom models: initialize request routed with " & $left &
        " unrouted initialize field(s) left - re-audit"
  elif done > 0:
    echo "  [FAIL] custom models: " & $done & "/" & $INIT_SITES.len &
      " initialize sites already patched - re-audit"
  else:
    var siteOk = true
    for site in INIT_SITES:
      let n = result.count(site[0])
      if n != 1:
        echo "  [FAIL] custom models: expected exactly 1 initialize site `" & site[0] &
          "`, found " & $n &
          " - the session initialize request moved; re-audit sub-patch C"
        siteOk = false
    if siteOk:
      var patched = result
      for site in INIT_SITES:
        patched = patched.replace(site[0], site[1])
      if initSitesDone(patched) != INIT_SITES.len:
        echo "  [FAIL] custom models: initialize sites missing after replacement"
      else:
        result = patched
        echo "  [OK] custom models: agents() and appendSystemPrompt() routed through the initialize request (2 sites)"
        inc patchesApplied

  # D. remoteSpawn() at the start of configureSSHSpawn. Exactly one site.
  let sshDone = sshEndStateCount(result)
  if sshDone == 1:
    # Every configureSSHSpawn must carry the call: no plain one left.
    let all = result.findAll(sshSiteRe).len
    if all == 1:
      echo "  [OK] custom models: remoteSpawn() already called by configureSSHSpawn (idempotent)"
      inc patchesApplied
    else:
      echo "  [FAIL] custom models: remoteSpawn() present with " & $(all - 1) &
        " configureSSHSpawn without it left - re-audit"
  elif sshDone > 1:
    echo "  [FAIL] custom models: remoteSpawn() call present " & $sshDone &
      " times, expected 1 - re-audit"
  else:
    var count = 0
    result = result.replace(
      sshSiteRe,
      proc(m: RegexMatch2, s: string): string =
        inc count
        s[m.group(0)] & REMOTE_CALL & "(" & s[m.group(1)] & ");",
    )
    if count != 1:
      echo "  [FAIL] custom models: expected exactly 1 `async configureSSHSpawn(...){`, found " &
        $count & " - the SSH session setup moved; re-audit sub-patch D"
    elif sshEndStateCount(result) != 1:
      echo "  [FAIL] custom models: remoteSpawn() call missing after replacement"
    else:
      echo "  [OK] custom models: remoteSpawn() called at the start of configureSSHSpawn (1 match)"
      inc patchesApplied

  # E. spawnEnv() on the SDK's env copy in query(), with query()'s options.
  # Exactly one site, its options parameter, and the transport built from
  # that copy. Idempotency: our end state, and no pristine copy left.
  let eDone = sdkEnvSites(result, true)
  let ePristine = sdkEnvSites(result, false)
  if eDone.len == 1 and ePristine.len == 0:
    if eDone[0].opts != queryOptionsAt(result, eDone[0].env, eDone[0].a):
      echo "  [FAIL] custom models: spawnEnv() is not handed query()'s own options - re-audit sub-patch E"
    elif not transportTakesCopy(result, eDone[0].copy, eDone[0].b):
      echo "  [FAIL] custom models: the SDK transport no longer takes the env copy (`new X({abortController:..,env:" &
        eDone[0].copy & ",..})`) - re-audit sub-patch E"
    else:
      echo "  [OK] custom models: spawnEnv() already wraps the SDK's env copy (idempotent)"
      inc patchesApplied
  elif eDone.len > 0:
    echo "  [FAIL] custom models: spawnEnv() present " & $eDone.len & " time(s) with " &
      $ePristine.len & " unpatched SDK env copies left, expected 1 and 0 - re-audit"
  elif ePristine.len != 1:
    echo "  [FAIL] custom models: expected exactly 1 SDK env copy `I=A?{...A}:{...process.env};I.CLAUDE_CODE_ENTRYPOINT||=\"sdk-ts\",I.CLAUDE_AGENT_SDK_VERSION||=`, found " &
      $ePristine.len & " - the Agent SDK's query() moved; re-audit sub-patch E"
  else:
    let site = ePristine[0]
    let opts = queryOptionsAt(result, site.env, site.a)
    if opts == "":
      echo "  [FAIL] custom models: the SDK env copy is not inside query(options, ..) (`function q(e,t){let{isSingleUserTurn:..}=t,{systemPrompt:..}=e??{},`) - re-audit sub-patch E"
    elif not transportTakesCopy(result, site.copy, site.b):
      echo "  [FAIL] custom models: the SDK transport after the env copy does not take it (`new X({abortController:..,env:" &
        site.copy & ",..})`) - re-audit sub-patch E"
    else:
      let c = site.copy
      let a = site.env
      result =
        result[0 ..< site.a] & c & "=" & SPAWN_CALL & "(" & a & "?{..." & a &
        "}:{...process.env}," & opts & ");" & c & ".CLAUDE_CODE_ENTRYPOINT||=\"sdk-ts\"," &
        c & ".CLAUDE_AGENT_SDK_VERSION||=" & result[site.b .. ^1]
      let after = sdkEnvSites(result, true)
      if after.len != 1 or sdkEnvSites(result, false).len != 0 or after[0].opts != opts or
          not transportTakesCopy(result, after[0].copy, after[0].b):
        echo "  [FAIL] custom models: spawnEnv() splice missing after replacement"
      else:
        echo "  [OK] custom models: spawnEnv() wraps the SDK's env copy in query(), with its options (1 match)"
        inc patchesApplied

  # F. modelGuard() at the start of Query.setModel(). Exactly one site, on
  # the Query class. Idempotency: our end state, and no unguarded one left.
  let fDone = setModelSites(result, true)
  let fPristine = setModelSites(result, false)
  if fDone.len == 1 and fPristine.len == 0:
    if setModelOnQuery(result, fDone[0]):
      echo "  [OK] custom models: modelGuard() already guards Query.setModel() (idempotent)"
      inc patchesApplied
    else:
      echo "  [FAIL] custom models: the guarded setModel() is no longer on the Query class - re-audit sub-patch F"
  elif fDone.len > 0:
    echo "  [FAIL] custom models: modelGuard() present " & $fDone.len & " time(s) with " &
      $fPristine.len & " unguarded setModel() left, expected 1 and 0 - re-audit"
  elif fPristine.len != 1:
    echo "  [FAIL] custom models: expected exactly 1 `async setModel(e){await this.request({subtype:\"set_model\",model:e})}`, found " &
      $fPristine.len & " - the SDK's Query moved; re-audit sub-patch F"
  elif not setModelOnQuery(result, fPristine[0]):
    echo "  [FAIL] custom models: setModel() is not on the Query class (`{this.transport=`) - re-audit sub-patch F"
  else:
    var count = 0
    result = result.replace(
      setModelRe,
      proc(m: RegexMatch2, s: string): string =
        inc count
        let p = s[m.group(0)]
        "async setModel(" & p & "){" & GUARD_CALL & "(" & p &
          ",this.transport);await this.request({subtype:\"set_model\",model:" & p & "})}",
    )
    if count != 1 or setModelSites(result, true).len != 1 or
        setModelSites(result, false).len != 0:
      echo "  [FAIL] custom models: modelGuard() missing after replacement"
    else:
      echo "  [OK] custom models: modelGuard() guards Query.setModel() (1 match)"
      inc patchesApplied

  if patchesApplied < EXPECTED_PATCHES:
    echo "  [FAIL] Only " & $patchesApplied & "/" & $EXPECTED_PATCHES &
      " patches applied"
    quit(1)

when isMainModule:
  if paramCount() != 1:
    echo "Usage: add_feature_custom_models <path_to_index.js>"
    quit(1)
  let filePath = paramStr(1)
  echo "=== Patch: add_feature_custom_models ==="
  echo "  Target: " & filePath
  if not fileExists(filePath):
    echo "  [FAIL] File not found: " & filePath
    quit(1)
  let input = readFile(filePath)
  let output = apply(input)
  if output != input:
    writeFile(filePath, output)
    echo "  [PASS] custom models applied"
  else:
    let envFn = envForwardee(output)
    if not mainInjected(output) or envFn == "" or envEndStateCount(output, envFn) != 1 or
        initSitesDone(output) != INIT_SITES.len or sshEndStateCount(output) != 1 or
        sdkEnvSites(output, true).len != 1 or setModelSites(output, true).len != 1:
      echo "  [FAIL] No changes made and injection is absent"
      quit(1)
    echo "  [OK] Already applied (no changes needed)"
