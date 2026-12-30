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
# Twelve sub-patches:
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
#      (`I=A?{...A}:{...process.env}[,x=..];I.CLAUDE_CODE_ENTRYPOINT||="sdk-ts",...`)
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
#   G. Call `spawnStart(request)` at the start of the Code session manager's
#      `buildStartSdkOptions(request)`, the method B's site runs inside at a
#      session spawn. B hands cliEnv() the session id too; cliEnv() takes the
#      request recorded for that id and decides whether the session wants
#      Remote Control (Claude Code refuses it in a routed process): the
#      verdict rides in the marker's value, and E applies it - a session that
#      starts on a custom model is routed whatever it wants. A new session has
#      no record yet at B: its start choice is only in that request.
#   H. Call `sessionHost(this, restart)` in the Code session manager's
#      constructor, handing over the manager and upstream's own restart
#      function (the one a model change uses: stop with the session's shells,
#      start again with the conversation resumed). Read from its definition.
#   I. Await `rcGate(this, session, options, desired)` in upstream's
#      applyRemoteControlTransition right before its whyUnavailable() check -
#      after the user's yes and before the request. In a routed session on a
#      Claude model it restarts the session through H's restart with the
#      route decision's rule 2 set (the new process is direct), defers that to
#      the turn's end, or answers with a notice (a custom model). Claude Code
#      refuses Remote Control in a routed process.
#   J. Call `turnEnded(session, this)` first in the manager's
#      markIdleAndNotify(session), at every turn's end: a deferred switch to
#      Remote Control runs then (when the agent run already ended), through
#      upstream's own toggle; it also notes, once, why a session started
#      without custom models.
#   K. Call `turnResult(session)` at every top-level result of the session's
#      own query (any subtype), right before upstream's own after-turn Remote
#      Control step in the stream's result path: the other end of the agent
#      run (the session can be marked idle before the result arrives, and a
#      stopped or failed turn ends too).
#   L. Call `rcCommand(session, options)` first in upstream's
#      handleRemoteControlCommand(), the entry of every Remote Control pass:
#      an off pass cancels a switch that waits for its turn's end (which
#      shows upstream's "connecting" state meanwhile) at once.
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
# again: grep -ao '.\{0,160\}CLAUDE_AGENT_SDK_VERSION||=' index*.js (since
# v19.28495.1 / SDK 0.3.347 a flag declarator sits between copy and literal).
# LOW for F - the set_model control request's literal, exactly once, on the
# class that keeps `this.transport`; to find it again: rg 'subtype:"set_model"'.
# LOW for G - a method name and three destructured property names, exactly
# once; to find it again: grep -ao 'async buildStartSdkOptions(.\{0,120\}'.
# LOW for H - a constructor statement with method names, and the restart's
# log literal; grep -ao 'this.sessionLifecycle=new .\{0,90\}', grep -ao
# '.\{0,120\}Restarting session'. LOW for I - a method name, its observedOn
# destructure and the whyUnavailable() call; grep -ao 'this.whyUnavailable(.\{0,90\}'.
# LOW for J - a method name; grep -ao 'markIdleAndNotify(.\{0,60\}'.
# LOW for K - upstream's one caller of raiseOwedLapseNotice and the
# handleResultMessage() call before it; grep -ao '.\{0,200\}raiseOwedLapseNotice(.\{0,80\}'.
# LOW for L - a method name and its own first statement;
# grep -ao 'async handleRemoteControlCommand(.\{0,80\}'.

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
# (since v20.10192.0 without the thunk's own parens: `return Kle(()=>({..}),...e)`)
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
#
# cliEnv() is also handed the session's id - the method's FIRST argument, so
# the function's SECOND parameter, which the body itself stamps as the CLI's
# host session id (`return y.CLAUDE_CODE_HOST_SESSION_ID=n,`; asserted). With
# it, cliEnv() reads the start request G recorded for that session and puts
# the route decision's Remote Control verdict into the marker's value.
#
# And its THIRD parameter, the flag upstream sets for the session process's
# own spawn (`this.deps.buildSessionEnv(n,c,!0,..)`) and clears for a side
# chat or fork of it (`this.buildSessionEnv(r,p,!1,..)`, same session id):
# only the own spawn reads the start request and rule 2. Both callers are
# asserted, and no other.
proc envSplice(base, sid, own: string): string =
  "{..." & base &
    ".sessionEnv,...((globalThis.__cdbCustomModels&&await globalThis.__cdbCustomModels.cliEnv(" &
    base & ".sessionEnv," & sid & "," & own & "))||{})}"

let mainCallerRe = re2"""this\.deps\.buildSessionEnv\([\w$]+,[\w$]+,!0,"""
let sideCallerRe = re2"""[^.\w$]this\.buildSessionEnv\([\w$]+,[\w$]+,!1,"""

proc spawnFlagCallersOk(s: string): bool =
  ## Exactly the two callers: the own spawn with !0, the side chat with !1.
  let calls = s.count("buildSessionEnv(") - s.count("buildSessionEnv(...")
  calls == 2 and s.findAll(mainCallerRe).len == 1 and s.findAll(sideCallerRe).len == 1

# Group 0 = the rest parameter, group 1 = the function, group 2 = the spread.
# The thunk is `(()=>({..}))` up to v20.3155.2 and `()=>({..})` since
# v20.10192.0 (the minifier dropped the parens around arrow arguments).
let envForwarderRe =
  re2"""buildSessionEnv\(\.\.\.([\w$]+)\)\{return ([\w$]+)\((?:\(\(\)=>\(\{[^{}]*\}\)\)|\(\)=>\(\{[^{}]*\}\)),\.\.\.([\w$]+)\)\}"""

proc identRe(name: string): string =
  name.replace("$", "\\$")

# Groups: 0 = everything before the helper's argument, 1 = the session id
# parameter, 2 = the base config parameter, 3 = the argument's object,
# 4 = what follows `.sessionEnv`.
proc envSiteRe(fn: string): Regex2 =
  re2(
    "(async function " & identRe(fn) &
      """\([\w$]+,([\w$]+),([\w$]+),([\w$]+)(?:,[\w$]+(?:=[^,(){}]+)?)*\)\{let (?:[\w$]+(?:=[!\w$.?]+)?,)*[\w$]+=await [\w$]+(?:\.[\w$]+)?\()([\w$]+)\.sessionEnv([,)])"""
  )

# Our injected end-state, asserted positively (Rule 6): the splice, made with
# that same third parameter, as the helper's argument, handing cliEnv() the
# second parameter (the session id). Groups: 0 = session id parameter, 1 =
# base config parameter, 2 = spread, 3 = cliEnv's env, 4 = cliEnv's id.
proc envEndStateRe(fn: string): Regex2 =
  re2(
    "async function " & identRe(fn) &
      """\([\w$]+,([\w$]+),([\w$]+),([\w$]+)(?:,[\w$]+(?:=[^,(){}]+)?)*\)\{let (?:[\w$]+(?:=[!\w$.?]+)?,)*[\w$]+=await [\w$]+(?:\.[\w$]+)?\(\{\.\.\.([\w$]+)\.sessionEnv,\.\.\.\(\(globalThis\.__cdbCustomModels&&await globalThis\.__cdbCustomModels\.cliEnv\(([\w$]+)\.sessionEnv,([\w$]+),([\w$]+)\)\)\|\|\{\}\)\}[,)]"""
  )

# The body stamps its second parameter as the CLI's host session id: what
# makes that parameter the app's session id (the key G records under).
const SESSION_ID_WINDOW = 12000

proc sessionIdParamOk(s: string, at: int, sid: string): bool =
  let w = s[at ..< min(s.len, at + SESSION_ID_WINDOW)]
  var m: RegexMatch2
  if not w.find(
    re2("[\\w$]+\\.CLAUDE_CODE_HOST_SESSION_ID=" & identRe(sid) & "[,;)]"), m
  ):
    return false
  # No other function declaration starts between the header and the stamp.
  w[0 ..< m.boundaries.a].count("function ") == 1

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

proc envEndStateSites(s, fn: string): seq[int] =
  ## Where our splice sits with the names agreeing, and the body stamps the
  ## id handed to cliEnv() as the host session id.
  for m in s.findAll(envEndStateRe(fn)):
    let sid = s[m.group(0)]
    let p = s[m.group(1)]
    let own = s[m.group(2)]
    if s[m.group(3)] == p and s[m.group(4)] == p and s[m.group(5)] == sid and
        s[m.group(6)] == own and sessionIdParamOk(s, m.boundaries.a, sid):
      result.add m.boundaries.a

proc envEndStateCount(s, fn: string): int =
  envEndStateSites(s, fn).len

# G. The start request of every Code session spawn: the Code session
# manager's `async buildStartSdkOptions(request){let{sessionId:n,options:i,
# existingSession:a,...}=request,...` (a method name, kept by the minifier),
# handed to spawnStart() first. cliEnv() (B, called inside it) reads that
# request for the same session id: the start choice in request.options
# (remoteControlAtStart, remoteControlDescendant), a phone or claude.ai start
# in request.remoteControlSpawn, the record in request.existingSession or
# request.heldFirstStart. Those reads are asserted in the method's body.
const START_CALL =
  "((globalThis.__cdbCustomModels&&globalThis.__cdbCustomModels.spawnStart)||function(){})"
let startSiteRe =
  re2"""(async buildStartSdkOptions\(([\w$]+)\)\{)(let\{sessionId:[\w$]+,options:([\w$]+),existingSession:[\w$]+,)"""
let startEndStateRe =
  re2"""async buildStartSdkOptions\(([\w$]+)\)\{\(\(globalThis\.__cdbCustomModels&&globalThis\.__cdbCustomModels\.spawnStart\)\|\|function\(\)\{\}\)\(([\w$]+)\);let\{sessionId:[\w$]+,options:([\w$]+),existingSession:[\w$]+,"""
const START_BODY_WINDOW = 30000

proc startShapeOk(s: string, at: int, req, opts: string): bool =
  ## The request fields spawnStart()'s reader uses are read there too.
  let w = s[at ..< min(s.len, at + START_BODY_WINDOW)]
  for field in [
    req & ".remoteControlSpawn",
    req & ".heldFirstStart",
    opts & ".remoteControlDescendant",
  ]:
    if not w.contains(re2("(?:^|[^\\w$])" & identRe(field) & "(?:[^\\w$]|$)")):
      return false
  true

proc startEndStateSites(s: string): seq[int] =
  for m in s.findAll(startEndStateRe):
    let p = s[m.group(0)]
    if s[m.group(1)] == p and startShapeOk(s, m.boundaries.a, p, s[m.group(2)]):
      result.add m.boundaries.a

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
# 1 = options.env, 2 = the spread (same name as 1), 3 = more declarators of
# the same `let` (may be empty), 4 and 5 = the copy again; the end state adds
# the options argument as group 3 (the rest shift by one). v19.28495.1 (SDK
# 0.3.347) declares a flag after the copy in that `let`:
# `L=k?{...k}:{...process.env},at=k?.CLAUDE_CODE_ENTRYPOINT==="claude-desktop"||..;`
# - it reads options.env, not the copy, and is kept verbatim.
const SPAWN_CALL =
  "((globalThis.__cdbCustomModels&&globalThis.__cdbCustomModels.spawnEnv)||function(x){return x})"
let sdkEnvCopyRe =
  re2"""([\w$]+)=([\w$]+)\?\{\.\.\.([\w$]+)\}:\{\.\.\.process\.env\}((?:,[\w$]+=[^;{}]*)?);([\w$]+)\.CLAUDE_CODE_ENTRYPOINT\|\|="sdk-ts",([\w$]+)\.CLAUDE_AGENT_SDK_VERSION\|\|="""
let sdkEnvEndStateRe =
  re2"""([\w$]+)=\(\(globalThis\.__cdbCustomModels&&globalThis\.__cdbCustomModels\.spawnEnv\)\|\|function\(x\)\{return x\}\)\(([\w$]+)\?\{\.\.\.([\w$]+)\}:\{\.\.\.process\.env\},([\w$]+)\)((?:,[\w$]+=[^;{}]*)?);([\w$]+)\.CLAUDE_CODE_ENTRYPOINT\|\|="sdk-ts",([\w$]+)\.CLAUDE_AGENT_SDK_VERSION\|\|="""
# query(options, internals): `function q(e,t){let{isSingleUserTurn:..}=t,
# {systemPrompt:..,...p}=e??{},` - the options parameter, read where the copy
# is made (no other function in between, the copy's options.env destructured
# from those options). v19.39161.1 (SDK 0.3.352) snapshots the options first
# and reads everything from the snapshot: `let{isSingleUserTurn:..}=t,o=Qv(e),
# {systemPrompt:..}=o??{},` (Qv copies a plain options object, env included,
# and returns any other value as is). The snapshot is then "query()'s options":
# its model, fallbackModel and env are the ones the SDK spawns with.
# Groups: 0 = options param, 1 = internals param, 2 = internals read,
# 3/4 = snapshot name and the argument it is taken from (both optional),
# 5 = what the head destructures.
let sdkQueryHeadRe =
  re2"""function [\w$]+\(([\w$]+),([\w$]+)\)\{let\{isSingleUserTurn:[^{}]*\}=([\w$]+),(?:([\w$]+)=[\w$]+\(([\w$]+)\),)?\{systemPrompt:[^{}]*\}=([\w$]+)\?\?\{\},"""
const QUERY_HEAD_MAX = 20000

type EnvSite = tuple[copy, env, opts, tail: string, a, b: int]

proc sdkEnvSites(s: string, ended: bool): seq[EnvSite] =
  ## The copy sites whose names agree: the copy's name, options.env, the
  ## options argument (end state only) and where the site starts / ends.
  for m in s.findAll(if ended: sdkEnvEndStateRe else: sdkEnvCopyRe):
    let c = s[m.group(0)]
    let e = s[m.group(1)]
    if ended:
      if e == s[m.group(2)] and s[m.group(5)] == c and s[m.group(6)] == c:
        result.add(
          (c, e, s[m.group(3)], s[m.group(4)], m.boundaries.a, m.boundaries.b + 1)
        )
    elif e == s[m.group(2)] and s[m.group(4)] == c and s[m.group(5)] == c:
      result.add((c, e, "", s[m.group(3)], m.boundaries.a, m.boundaries.b + 1))

proc queryOptionsAt(s, env: string, at: int): string =
  ## The options of the query() function the copy at `at` sits in (its snapshot
  ## when query() takes one, else its options parameter),
  ## or "" unless exactly one header lies within QUERY_HEAD_MAX before it, no
  ## other function starts in between and options.env comes from there.
  let lo = max(0, at - QUERY_HEAD_MAX)
  let w = s[lo ..< at]
  var found: seq[RegexMatch2]
  var optsName: seq[string]
  for m in w.findAll(sdkQueryHeadRe):
    if w[m.group(1)] != w[m.group(2)]:
      continue
    if m.group(3).a < 0:
      if w[m.group(0)] == w[m.group(5)]:
        found.add m
        optsName.add w[m.group(0)]
    elif w[m.group(4)] == w[m.group(0)] and w[m.group(5)] == w[m.group(3)]:
      found.add m
      optsName.add w[m.group(3)]
  if found.len != 1:
    return ""
  let between = w[found[0].boundaries.a .. ^1]
  if between.count("function ") != 1:
    return ""
  if not between.contains(re2("[,{]env:" & identRe(env) & "[,}=]")):
    return ""
  optsName[0]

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

# The staged file joins the stub and every chunk; a chunk-scope name is only
# valid in its own part.
const SPLIT_MARK = "\n/*__CDB_SPLIT__"

proc partOf(s: string, at: int): Slice[int] =
  let before = s.rfind(SPLIT_MARK, last = at)
  let first =
    if before < 0:
      0
    else:
      s.find("__*/\n", before) + 5
  let after = s.find(SPLIT_MARK, at)
  first .. (if after < 0: s.high else: after - 1)

proc reAll(s: string, r: Regex2): seq[RegexMatch2] =
  s.findAll(r)

# H. Hand the Code session manager and upstream's restart function to the
# module, once, in the manager's constructor (`...,this.sessionLifecycle=new
# X({...this.commonDeps,startSession:(...e)=>this.startSession(...e),teardownSession:...`;
# up to v19.39161.7 without commonDeps). The
# restart function is upstream's own: `async function Sg(e,n,r,i){let
# {sessionId:a}=r;if(r.query&&(t.ghn.info(`[CCD] Restarting session
# ${a}'s Claude Code ...`),await e.stopSession(a,i,{stopsShells:!0})),
# n.get(a)!==r||...)...;await e.warmSession(a,...)` - stop with the session's
# shells, start again with the conversation resumed, which the model restart
# uses. Its name is read from that definition; it must be defined once in the
# manager's chunk and never bound otherwise there.
const HOST_CALL =
  "((globalThis.__cdbCustomModels&&globalThis.__cdbCustomModels.sessionHost)||function(){})"
let restartDefRe =
  re2"""async function ([\w$]+)\(([\w$]+),([\w$]+),([\w$]+),([\w$]+)\)\{let\{sessionId:([\w$]+)\}=([\w$]+);if\(([\w$]+)\.query&&\([\w$]+\.[\w$]+\.info\(`\[CCD\] Restarting session \$\{([\w$]+)\}'s Claude Code"""
let hostSiteRe =
  re2"""this\.sessionLifecycle=new [\w$]+\(\{\.\.\.this\.commonDeps,startSession:\(\.\.\.([\w$]+)\)=>this\.startSession\(\.\.\.([\w$]+)\),teardownSession:"""

proc hostSites(s: string): seq[RegexMatch2] =
  ## The constructor sites whose arrow forwards its own rest parameter.
  for m in s.findAll(hostSiteRe):
    if s[m.group(0)] == s[m.group(1)]:
      result.add m

let hostEndStateRe =
  re2"""\(\(globalThis\.__cdbCustomModels&&globalThis\.__cdbCustomModels\.sessionHost\)\|\|function\(\)\{\}\)\(this,([\w$]+)\),this\.sessionLifecycle=new [\w$]+\(\{\.\.\.this\.commonDeps,startSession:"""
const RESTART_BODY_WINDOW = 700

proc restartFns(s: string): seq[tuple[name: string, at: int]] =
  ## Upstream's restart function(s), names agreeing and the body doing what
  ## the switch to Remote Control relies on.
  for m in s.reAll(restartDefRe):
    let e = s[m.group(1)]
    let n = s[m.group(2)]
    let r = s[m.group(3)]
    let i = s[m.group(4)]
    let a = s[m.group(5)]
    if s[m.group(6)] != r or s[m.group(7)] != r or s[m.group(8)] != a:
      continue
    let w = s[m.boundaries.a ..< min(s.len, m.boundaries.a + RESTART_BODY_WINDOW)]
    if ("await " & e & ".stopSession(" & a & "," & i & ",{stopsShells:!0})") notin w or
        (n & ".get(" & a & ")!==" & r) notin w or
        ("await " & e & ".warmSession(" & a & ",") notin w:
      continue
    result.add((s[m.group(0)], m.boundaries.a))

proc bareUses(s: string, part: Slice[int], name: string): int =
  ## Uses of `name` in the part that are not calls (`name(`): a binding or a
  ## reference to it as a value.
  s[part].findAll(re2("[^\\w$.]" & identRe(name) & "[^\\w$(]")).len

# I. The switch to Remote Control: upstream's applyRemoteControlTransition,
# after the user's yes and the compliance check, asks whyUnavailable() and
# ends the pass with that text (`let v=this.whyUnavailable(e,_,d);if(v)return
# m&&this.deps.emitSyntheticAssistantMessage(e,v,..),yP(v)`) before the
# request. rcGate(this, session, options, desired) is awaited first: it may
# restart the session, end the pass with a result of its own, or hand back a
# text shown the same way.
let transitionHeadRe =
  re2"""async applyRemoteControlTransition\(([\w$]+),([\w$]+),[\w$]+,[\w$]+=!1,[\w$]+="none"\)\{let\{observedOn:[\w$]+,autoOwnedOn:[\w$]+\}=[\w$]+,"""
let whySiteRe =
  re2"""let ([\w$]+)=this\.whyUnavailable\(([\w$]+),([\w$]+),([\w$]+)\);if\(([\w$]+)\)return ([\w$]+)&&this\.deps\.emitSyntheticAssistantMessage\(([\w$]+),([\w$]+),"""
let whyEndStateRe =
  re2"""let __cdbRc=\(\(globalThis\.__cdbCustomModels&&globalThis\.__cdbCustomModels\.rcGate\)\|\|function\(\)\{\}\)\(this,([\w$]+),([\w$]+),([\w$]+)\);if\(__cdbRc&&typeof __cdbRc\.then=="function"\)__cdbRc=await __cdbRc;if\(__cdbRc&&__cdbRc\.result\)return __cdbRc\.result;let ([\w$]+)=__cdbRc&&__cdbRc\.text\|\|this\.whyUnavailable\(([\w$]+),([\w$]+),([\w$]+)\);if\(([\w$]+)\)return ([\w$]+)&&this\.deps\.emitSyntheticAssistantMessage\(([\w$]+),([\w$]+),"""
const TRANSITION_WINDOW = 6000

proc depthAt(s: string, open, at: int): int =
  ## Bracket depth at `at`, counted from the brace at `open` (1 = directly
  ## in that body), strings skipped; -1 when the body closes before.
  var depth = 0
  var i = open
  while i < at:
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
        return -1
    inc i
  depth

proc boundAtTop(s: string, open, at: int, name: string): bool =
  ## `name` is declared directly in the body (depth 1) before `at` - it
  ## would shadow the method's parameter of that name at the site.
  for m in s[open ..< at].findAll(
    re2("(?:let|const|var)\\s+(?:[\\w$]+(?:=[^,;]*)?,)*" & identRe(name) & "[=,;]")
  ):
    if depthAt(s, open, open + m.boundaries.b) == 1:
      return true
  false

type WhySite = tuple[e, n, d, x: string, a, b: int, ended: bool]

proc whySites(s: string): seq[WhySite] =
  ## The whyUnavailable site of applyRemoteControlTransition (pristine or
  ## ours), with the method's session and options parameters, the desired
  ## state and the attach flag it passes.
  for h in s.reAll(transitionHeadRe):
    let e = s[h.group(0)]
    let n = s[h.group(1)]
    let bodyOpen = s.find("){let{observedOn:", h.boundaries.a) + 1
    let w = s[h.boundaries.a ..< min(s.len, h.boundaries.a + TRANSITION_WINDOW)]
    for m in w.findAll(whyEndStateRe):
      let at = h.boundaries.a + m.boundaries.a
      if w[m.group(0)] == e and w[m.group(1)] == n and w[m.group(2)] == w[m.group(5)] and
          w[m.group(4)] == e and w[m.group(3)] == w[m.group(7)] and
          w[m.group(3)] == w[m.group(10)] and w[m.group(9)] == e and
          depthAt(s, bodyOpen, at) == 1 and not boundAtTop(s, bodyOpen, at, n):
        result.add(
          (
            e,
            n,
            w[m.group(2)],
            w[m.group(6)],
            at,
            h.boundaries.a + m.boundaries.b + 1,
            true,
          )
        )
    for m in w.findAll(whySiteRe):
      let at = h.boundaries.a + m.boundaries.a
      if w[m.group(1)] == e and w[m.group(0)] == w[m.group(4)] and
          w[m.group(0)] == w[m.group(7)] and w[m.group(6)] == e and
          depthAt(s, bodyOpen, at) == 1 and not boundAtTop(s, bodyOpen, at, n):
        result.add(
          (
            e,
            n,
            w[m.group(2)],
            w[m.group(3)],
            at,
            h.boundaries.a + m.boundaries.b + 1,
            false,
          )
        )

# J. The turn's end: the session manager's markIdleAndNotify(session)
# (`markIdleAndNotify(e){let t=e.sessionId,...`, a method name), which marks
# the session not running after every turn. turnEnded(session, this) is
# called first; it does nothing unless a switch waits for that session.
const TURN_CALL =
  "((globalThis.__cdbCustomModels&&globalThis.__cdbCustomModels.turnEnded)||function(){})"
let turnSiteRe =
  re2"""(markIdleAndNotify\(([\w$]+)\)\{)(let [\w$]+=([\w$]+)\.sessionId[,;])"""
let turnEndStateRe =
  re2"""markIdleAndNotify\(([\w$]+)\)\{\(\(globalThis\.__cdbCustomModels&&globalThis\.__cdbCustomModels\.turnEnded\)\|\|function\(\)\{\}\)\(([\w$]+),this\);let [\w$]+=([\w$]+)\.sessionId[,;]"""

proc turnEndSites(s: string): seq[int] =
  for m in s.reAll(turnEndStateRe):
    if s[m.group(0)] == s[m.group(1)] and s[m.group(0)] == s[m.group(2)]:
      result.add m.boundaries.a

proc noClassBetween(s: string, a, b: int): bool =
  let lo = min(a, b)
  let hi = max(a, b)
  partOf(s, lo) == partOf(s, hi) and
    not s[lo ..< hi].contains(re2"""(?:^|[^\w$])class[\s{]""")

# K. The turn's result, whatever its subtype: the stream's result path ends
# its message with upstream's own after-turn Remote Control step
# (`..,g.type!=="result"||g.subtype!=="success"||g.is_error||
# g.parent_tool_use_id||uC(g)||i.isRunning||i.query!==e||
# this.deps.remoteControlLifecycle().raiseOwedLapseNotice(i)}`), after
# `turnResultHandler().handleResultMessage(o,g)` closed the turn's cycle.
# Right before it we add the same test without the success and not-running
# parts - a top-level result of the session's own query, not a notice's -
# calling turnResult(session): a stopped or failed turn ends too, and the
# session can be marked idle before the result arrives (measured), so J
# alone is not enough. It does nothing unless a switch waits.
const RESULT_CALL =
  "((globalThis.__cdbCustomModels&&globalThis.__cdbCustomModels.turnResult)||function(){})"
let resultCallerRe =
  re2"""([\w$]+)\.type!=="result"\|\|([\w$]+)\.subtype!=="success"\|\|([\w$]+)\.is_error\|\|([\w$]+)\.parent_tool_use_id\|\|([\w$]+)\(([\w$]+)\)\|\|([\w$]+)\.isRunning\|\|([\w$]+)\.query!==([\w$]+)\|\|this\.deps\.remoteControlLifecycle\(\)\.raiseOwedLapseNotice\(([\w$]+)\)"""
let resultEndStateRe =
  re2"""([\w$]+)\.type==="result"&&!([\w$]+)\.parent_tool_use_id&&!([\w$]+)\(([\w$]+)\)&&([\w$]+)\.query===([\w$]+)&&\(\(globalThis\.__cdbCustomModels&&globalThis\.__cdbCustomModels\.turnResult\)\|\|function\(\)\{\}\)\(([\w$]+)\),"""
const RESULT_HANDLER_WINDOW = 8000

type ResultCaller = tuple[g, i, e, notice: string, a: int]

proc resultCallers(s: string): seq[ResultCaller] =
  ## The success-only caller with names agreeing, after the result handler
  ## closed the cycle in the same message's path.
  for m in s.findAll(resultCallerRe):
    let g = s[m.group(0)]
    let i = s[m.group(6)]
    if s[m.group(1)] != g or s[m.group(2)] != g or s[m.group(3)] != g or
        s[m.group(5)] != g or s[m.group(7)] != i or s[m.group(9)] != i:
      continue
    let lo = max(0, m.boundaries.a - RESULT_HANDLER_WINDOW)
    if not s[lo ..< m.boundaries.a].contains(
      re2(
        "\\.turnResultHandler\\(\\)\\.handleResultMessage\\([\\w$]+," & identRe(g) &
          "\\)"
      )
    ):
      continue
    result.add((g, i, s[m.group(8)], s[m.group(4)], m.boundaries.a))

proc resultCallerOk(s: string): bool =
  ## Upstream calls raiseOwedLapseNotice once, from that path only.
  s.count(".raiseOwedLapseNotice(") == 1 and resultCallers(s).len == 1

proc resultEndSites(s: string): seq[int] =
  ## Our call right before the caller, with the caller's own names.
  for c in resultCallers(s):
    let lo = max(0, c.a - 400)
    let w = s[lo ..< c.a]
    for mm in w.findAll(resultEndStateRe):
      if lo + mm.boundaries.b + 1 != c.a:
        continue
      if w[mm.group(0)] == c.g and w[mm.group(1)] == c.g and w[mm.group(2)] == c.notice and
          w[mm.group(3)] == c.g and w[mm.group(4)] == c.i and w[mm.group(5)] == c.e and
          w[mm.group(6)] == c.i:
        result.add c.a

proc onTransitionClass(s: string, at: int): bool =
  ## The method sits on the class of applyRemoteControlTransition.
  let t = s.find("async applyRemoteControlTransition(")
  t >= 0 and s.find("async applyRemoteControlTransition(", t + 1) < 0 and
    noClassBetween(s, t, at)

# L. The entry of every Remote Control pass: upstream's
# handleRemoteControlCommand(session, options) on the Remote Control lifecycle
# (`async handleRemoteControlCommand(e,n){if(t.Er(e.remoteControlSpawn)&&
# !n?.attach)...`, a method name). rcCommand(session, options) is called
# first, synchronously: an off pass for a session whose switch waits cancels
# that switch (and takes back the "connecting" state it showed) before
# upstream's gate runs - that off ends on upstream's early path, which I never
# sees. With no waiting switch it returns at once.
const COMMAND_CALL =
  "((globalThis.__cdbCustomModels&&globalThis.__cdbCustomModels.rcCommand)||function(){})"
let commandSiteRe =
  re2"""(async handleRemoteControlCommand\(([\w$]+),([\w$]+)\)\{)(if\([\w$]+\.[\w$]+\(([\w$]+)\.remoteControlSpawn\)&&!([\w$]+)\?\.attach\))"""
let commandEndStateRe =
  re2"""async handleRemoteControlCommand\(([\w$]+),([\w$]+)\)\{\(\(globalThis\.__cdbCustomModels&&globalThis\.__cdbCustomModels\.rcCommand\)\|\|function\(\)\{\}\)\(([\w$]+),([\w$]+)\);if\([\w$]+\.[\w$]+\(([\w$]+)\.remoteControlSpawn\)&&!([\w$]+)\?\.attach\)"""

proc commandEndSites(s: string): seq[int] =
  for m in s.findAll(commandEndStateRe):
    let e = s[m.group(0)]
    let n = s[m.group(1)]
    if s[m.group(2)] == e and s[m.group(3)] == n and s[m.group(4)] == e and
        s[m.group(5)] == n:
      result.add m.boundaries.a

const EXPECTED_PATCHES = 12 # A, B, C, D, E, F, G, H, I, J, K, L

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
    echo "  [FAIL] custom models: expected exactly 1 `buildSessionEnv(...e){return F(()=>({..}),...e)}` forwarder" &
      " - the Code session env builder moved; re-audit sub-patch B"
  elif already == 1:
    # Idempotent only with no unpatched site of the same shape left.
    let left = result.findAll(envSiteRe(envFn)).len
    if not spawnFlagCallersOk(result):
      echo "  [FAIL] custom models: buildSessionEnv's callers moved (expected one own spawn with !0 and one side chat with !1) - re-audit sub-patch B"
    elif left == 0:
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
    var idOk = true
    let before = result
    result = result.replace(
      envSiteRe(envFn),
      proc(m: RegexMatch2, s: string): string =
        inc count
        if s[m.group(2)] != s[m.group(4)]:
          sameParam = false
        if not sessionIdParamOk(s, m.boundaries.a, s[m.group(1)]):
          idOk = false
        s[m.group(0)] & envSplice(s[m.group(4)], s[m.group(1)], s[m.group(3)]) &
          s[m.group(5)],
    )
    if not spawnFlagCallersOk(before):
      result = before
      echo "  [FAIL] custom models: buildSessionEnv's callers moved (expected one own spawn with !0 and one side chat with !1) - re-audit sub-patch B"
    elif count != 1 or not sameParam:
      result = before
      echo "  [FAIL] custom models: expected exactly 1 `async function " & envFn &
        "(_,_,r,...){let u=await h(r.sessionEnv[,...])`, found " & $count &
        (if sameParam: "" else: " spreading another name") &
        " - the Code session env copy moved; re-audit sub-patch B"
    elif not idOk:
      result = before
      echo "  [FAIL] custom models: " & envFn &
        "'s second parameter is no longer stamped as CLAUDE_CODE_HOST_SESSION_ID in its body" &
        " - cliEnv() would get something other than the session id; re-audit sub-patch B"
    elif envEndStateCount(result, envFn) != 1:
      result = before
      echo "  [FAIL] custom models: env splice missing after replacement"
    else:
      echo "  [OK] custom models: cliEnv() spliced into buildSessionEnv's body " & envFn &
        ", with the session id (1 match)"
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
    echo "  [FAIL] custom models: expected exactly 1 SDK env copy `I=A?{...A}:{...process.env}[,x=..];I.CLAUDE_CODE_ENTRYPOINT||=\"sdk-ts\",I.CLAUDE_AGENT_SDK_VERSION||=`, found " &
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
        "}:{...process.env}," & opts & ")" & site.tail & ";" & c &
        ".CLAUDE_CODE_ENTRYPOINT||=\"sdk-ts\"," & c & ".CLAUDE_AGENT_SDK_VERSION||=" &
        result[site.b .. ^1]
      let after = sdkEnvSites(result, true)
      if after.len != 1 or sdkEnvSites(result, false).len != 0 or after[0].opts != opts or
          after[0].tail != site.tail or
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

  # G. spawnStart() at the start of buildStartSdkOptions(request). Exactly one
  # site, with the request fields the route decision reads. Idempotency: our
  # end state, and no pristine method left.
  let gDone = startEndStateSites(result)
  let gPristine = result.findAll(startSiteRe).len
  if gDone.len == 1 and gPristine == 0:
    echo "  [OK] custom models: spawnStart() already called by buildStartSdkOptions (idempotent)"
    inc patchesApplied
  elif gDone.len > 0:
    echo "  [FAIL] custom models: spawnStart() present " & $gDone.len & " time(s) with " &
      $gPristine & " buildStartSdkOptions without it left, expected 1 and 0 - re-audit"
  elif result.count("globalThis.__cdbCustomModels.spawnStart)") > 0:
    echo "  [FAIL] custom models: a spawnStart() call is present but not at the start of buildStartSdkOptions" &
      " with the request fields it reads - re-audit sub-patch G"
  elif gPristine != 1:
    echo "  [FAIL] custom models: expected exactly 1 `async buildStartSdkOptions(e){let{sessionId:n,options:i,existingSession:a,`, found " &
      $gPristine & " - the Code session start moved; re-audit sub-patch G"
  else:
    var count = 0
    var shapeOk = true
    let before = result
    result = result.replace(
      startSiteRe,
      proc(m: RegexMatch2, s: string): string =
        inc count
        let p = s[m.group(1)]
        if not startShapeOk(s, m.boundaries.a, p, s[m.group(3)]):
          shapeOk = false
        s[m.group(0)] & START_CALL & "(" & p & ");" & s[m.group(2)],
    )
    if count != 1 or not shapeOk:
      result = before
      echo "  [FAIL] custom models: buildStartSdkOptions no longer reads request.remoteControlSpawn, request.heldFirstStart" &
        " and options.remoteControlDescendant - what the route decision reads moved; re-audit sub-patch G"
    elif startEndStateSites(result).len != 1 or result.findAll(startSiteRe).len != 0:
      result = before
      echo "  [FAIL] custom models: spawnStart() missing after replacement"
    else:
      echo "  [OK] custom models: spawnStart() called at the start of buildStartSdkOptions (1 match)"
      inc patchesApplied

  # H. sessionHost(manager, restart) in the manager's constructor. Exactly one
  # restart definition and one constructor site, in the same chunk, nothing
  # else naming the restart function there but our call.
  block patchH:
    let fns = restartFns(result)
    if fns.len != 1:
      echo "  [FAIL] custom models: expected exactly 1 restart function `async function Sg(e,n,r,i){let{sessionId:a}=r;if(r.query&&(..`[CCD] Restarting session ${a}'s Claude Code..`, ..await e.stopSession(a,i,{stopsShells:!0}) .. await e.warmSession(a,..`, found " &
        $fns.len & " - re-audit sub-patch H"
      break patchH
    let fname = fns[0].name
    let done = result.reAll(hostEndStateRe)
    let pristine = hostSites(result).len - done.len
    if done.len == 1 and pristine == 0:
      let at = done[0].boundaries.a
      if result[done[0].group(0)] != fname or
          partOf(result, at) != partOf(result, fns[0].at) or
          bareUses(result, partOf(result, at), fname) != 1:
        echo "  [FAIL] custom models: sessionHost() hands over another function than the restart " &
          fname & ", or the name is bound elsewhere in its chunk - re-audit sub-patch H"
      else:
        echo "  [OK] custom models: sessionHost() already called in the session manager's constructor (idempotent)"
        inc patchesApplied
    elif done.len > 0:
      echo "  [FAIL] custom models: sessionHost() present " & $done.len &
        " time(s) with " & $pristine &
        " constructor site(s) without it, expected 1 and 0 - re-audit"
    elif result.count("globalThis.__cdbCustomModels.sessionHost)") > 0:
      echo "  [FAIL] custom models: a sessionHost() call is present but not in the session manager's constructor - re-audit sub-patch H"
    elif pristine != 1:
      echo "  [FAIL] custom models: expected exactly 1 `this.sessionLifecycle=new X({...this.commonDeps,startSession:(...e)=>this.startSession(...e),teardownSession:`, found " &
        $pristine & " - the session manager's constructor moved; re-audit sub-patch H"
    else:
      let at = hostSites(result)[0].boundaries.a
      if partOf(result, at) != partOf(result, fns[0].at):
        echo "  [FAIL] custom models: the restart function " & fname &
          " is not in the session manager's chunk - re-audit sub-patch H"
      elif bareUses(result, partOf(result, at), fname) != 0:
        echo "  [FAIL] custom models: " & fname &
          " is bound or passed around in the session manager's chunk - another value could shadow it; re-audit sub-patch H"
      elif at == 0 or result[at - 1] != ',':
        echo "  [FAIL] custom models: the session manager's constructor site no longer follows a `,` - re-audit sub-patch H"
      else:
        let before = result
        result =
          result[0 ..< at] & HOST_CALL & "(this," & fname & ")," & result[at .. ^1]
        let after = result.reAll(hostEndStateRe)
        if after.len != 1 or result[after[0].group(0)] != fname or
            bareUses(result, partOf(result, after[0].boundaries.a), fname) != 1:
          result = before
          echo "  [FAIL] custom models: sessionHost() missing after replacement"
        else:
          echo "  [OK] custom models: sessionHost() hands over the session manager and its restart " &
            fname & " (1 match)"
          inc patchesApplied

  # I. rcGate() before whyUnavailable() in applyRemoteControlTransition.
  # Exactly one site, at the top of the method's body, with the method's own
  # session and options parameters (not shadowed there).
  block patchI:
    let sites = whySites(result)
    var ended, plain: seq[WhySite]
    for w in sites:
      if w.ended:
        ended.add w
      else:
        plain.add w
    let heads = result.reAll(transitionHeadRe).len
    if heads != 1:
      echo "  [FAIL] custom models: expected exactly 1 `async applyRemoteControlTransition(e,n,r,i=!1,a=\"none\"){let{observedOn:..`, found " &
        $heads & " - re-audit sub-patch I"
    elif ended.len == 1 and plain.len == 0:
      echo "  [OK] custom models: rcGate() already guards the Remote Control transition (idempotent)"
      inc patchesApplied
    elif ended.len > 0:
      echo "  [FAIL] custom models: rcGate() present " & $ended.len & " time(s) with " &
        $plain.len & " unguarded whyUnavailable() site(s) left - re-audit"
    elif result.count("globalThis.__cdbCustomModels.rcGate)") > 0:
      echo "  [FAIL] custom models: an rcGate() call is present but not at the transition's whyUnavailable() - re-audit sub-patch I"
    elif plain.len != 1:
      echo "  [FAIL] custom models: expected exactly 1 `let v=this.whyUnavailable(e,_,d);if(v)return m&&this.deps.emitSyntheticAssistantMessage(e,v,` at the top of applyRemoteControlTransition with its own parameters, found " &
        $plain.len & " - re-audit sub-patch I"
    else:
      let w = plain[0]
      let x = result[w.a ..< w.b]
      let v = x[4 ..< x.find("=this.whyUnavailable(")]
      let tail = x[x.find(";if(") .. ^1]
      let before = result
      result =
        result[0 ..< w.a] &
        "let __cdbRc=((globalThis.__cdbCustomModels&&globalThis.__cdbCustomModels.rcGate)||function(){})(this," &
        w.e & "," & w.n & "," & w.d &
        ");if(__cdbRc&&typeof __cdbRc.then==\"function\")__cdbRc=await __cdbRc;if(__cdbRc&&__cdbRc.result)return __cdbRc.result;let " &
        v & "=__cdbRc&&__cdbRc.text||this.whyUnavailable(" & w.e & "," & w.d & "," & w.x &
        ")" & tail & result[w.b .. ^1]
      var e2, p2: int
      for s2 in whySites(result):
        if s2.ended:
          inc e2
        else:
          inc p2
      if e2 != 1 or p2 != 0:
        result = before
        echo "  [FAIL] custom models: rcGate() missing after replacement"
      else:
        echo "  [OK] custom models: rcGate() guards the Remote Control transition before whyUnavailable() (1 match)"
        inc patchesApplied

  # J. turnEnded() first in the session manager's markIdleAndNotify(). Exactly
  # one site, in the class H's constructor belongs to.
  block patchJ:
    let done = turnEndSites(result)
    var pristine: seq[RegexMatch2]
    for m in result.reAll(turnSiteRe):
      if result[m.group(1)] == result[m.group(3)]:
        pristine.add m
    let ctors = hostSites(result)
    let haveCtor = ctors.len == 1
    let ctorAt =
      if haveCtor:
        ctors[0].boundaries.a
      else:
        0
    if done.len == 1 and pristine.len == 0:
      if haveCtor and noClassBetween(result, ctorAt, done[0]):
        echo "  [OK] custom models: turnEnded() already called by markIdleAndNotify() (idempotent)"
        inc patchesApplied
      else:
        echo "  [FAIL] custom models: markIdleAndNotify() is no longer on the session manager - re-audit sub-patch J"
    elif done.len > 0:
      echo "  [FAIL] custom models: turnEnded() present " & $done.len & " time(s) with " &
        $pristine.len & " markIdleAndNotify() without it, expected 1 and 0 - re-audit"
    elif result.count("globalThis.__cdbCustomModels.turnEnded)") > 0:
      echo "  [FAIL] custom models: a turnEnded() call is present but not at the start of markIdleAndNotify() - re-audit sub-patch J"
    elif pristine.len != 1:
      echo "  [FAIL] custom models: expected exactly 1 `markIdleAndNotify(e){let t=e.sessionId`, found " &
        $pristine.len & " - re-audit sub-patch J"
    elif not haveCtor or not noClassBetween(result, ctorAt, pristine[0].boundaries.a):
      echo "  [FAIL] custom models: markIdleAndNotify() is not on the session manager (H's constructor) - re-audit sub-patch J"
    else:
      let m = pristine[0]
      let before = result
      result =
        result[0 ..< m.boundaries.a] & result[m.group(0)] & TURN_CALL & "(" &
        result[m.group(1)] & ",this);" & result[m.group(2)] &
        result[m.boundaries.b + 1 .. ^1]
      if turnEndSites(result).len != 1:
        result = before
        echo "  [FAIL] custom models: turnEnded() missing after replacement"
      else:
        echo "  [OK] custom models: turnEnded() called at the start of markIdleAndNotify() (1 match)"
        inc patchesApplied

  # K. turnResult() right before upstream's after-turn Remote Control step in
  # the stream's result path, for every top-level result of the session's
  # own query. Exactly one caller of raiseOwedLapseNotice, after
  # handleResultMessage().
  block patchK:
    let callers = resultCallers(result)
    let done = resultEndSites(result)
    if not resultCallerOk(result):
      echo "  [FAIL] custom models: raiseOwedLapseNotice() is no longer called once, from the result path after handleResultMessage() - re-audit sub-patch K"
    elif done.len == 1:
      echo "  [OK] custom models: turnResult() already called at every top-level result (idempotent)"
      inc patchesApplied
    elif result.count("globalThis.__cdbCustomModels.turnResult)") > 0:
      echo "  [FAIL] custom models: a turnResult() call is present but not right before the result path's Remote Control step - re-audit sub-patch K"
    else:
      let c = callers[0]
      if c.a == 0 or result[c.a - 1] != ',':
        echo "  [FAIL] custom models: the result path's Remote Control step no longer follows a `,` - re-audit sub-patch K"
      else:
        let before = result
        result =
          result[0 ..< c.a] & c.g & ".type===\"result\"&&!" & c.g &
          ".parent_tool_use_id&&!" & c.notice & "(" & c.g & ")&&" & c.i & ".query===" &
          c.e & "&&" & RESULT_CALL & "(" & c.i & ")," & result[c.a .. ^1]
        if resultEndSites(result).len != 1:
          result = before
          echo "  [FAIL] custom models: turnResult() missing after replacement"
        else:
          echo "  [OK] custom models: turnResult() called at every top-level result of the session's own query (1 match)"
          inc patchesApplied

  block patchL:
    let done = commandEndSites(result)
    var pristine: seq[RegexMatch2]
    for m in result.findAll(commandSiteRe):
      if result[m.group(1)] == result[m.group(4)] and
          result[m.group(2)] == result[m.group(5)]:
        pristine.add m
    if done.len == 1 and pristine.len == 0:
      if onTransitionClass(result, done[0]):
        echo "  [OK] custom models: rcCommand() already called by handleRemoteControlCommand() (idempotent)"
        inc patchesApplied
      else:
        echo "  [FAIL] custom models: handleRemoteControlCommand() is no longer on the Remote Control lifecycle - re-audit sub-patch L"
    elif done.len > 0:
      echo "  [FAIL] custom models: rcCommand() present " & $done.len & " time(s) with " &
        $pristine.len &
        " handleRemoteControlCommand() without it, expected 1 and 0 - re-audit"
    elif result.count("globalThis.__cdbCustomModels.rcCommand)") > 0:
      echo "  [FAIL] custom models: an rcCommand() call is present but not at the start of handleRemoteControlCommand() - re-audit sub-patch L"
    elif pristine.len != 1:
      echo "  [FAIL] custom models: expected exactly 1 `async handleRemoteControlCommand(e,n){if(t.Er(e.remoteControlSpawn)&&!n?.attach)`, found " &
        $pristine.len & " - re-audit sub-patch L"
    elif not onTransitionClass(result, pristine[0].boundaries.a):
      echo "  [FAIL] custom models: handleRemoteControlCommand() is not on the Remote Control lifecycle - re-audit sub-patch L"
    else:
      let m = pristine[0]
      let before = result
      result =
        result[0 ..< m.boundaries.a] & result[m.group(0)] & COMMAND_CALL & "(" &
        result[m.group(1)] & "," & result[m.group(2)] & ");" & result[m.group(3)] &
        result[m.boundaries.b + 1 .. ^1]
      if commandEndSites(result).len != 1 or result.findAll(commandSiteRe).len != 0:
        result = before
        echo "  [FAIL] custom models: rcCommand() missing after replacement"
      else:
        echo "  [OK] custom models: rcCommand() called at the start of handleRemoteControlCommand() (1 match)"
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
        sdkEnvSites(output, true).len != 1 or setModelSites(output, true).len != 1 or
        startEndStateSites(output).len != 1 or output.reAll(hostEndStateRe).len != 1 or
        turnEndSites(output).len != 1 or
        output.count("globalThis.__cdbCustomModels.rcGate)") != 1 or
        output.count("globalThis.__cdbCustomModels.turnResult)") != 1 or
        commandEndSites(output).len != 1:
      echo "  [FAIL] No changes made and injection is absent"
      quit(1)
    echo "  [OK] Already applied (no changes needed)"
