# @patch-target: app.asar.contents/.vite/build/index.js
# @patch-type: nim
# Opt-in (Settings -> Extra -> Community -> "Native dialog with 'Allow
# always' for starting other sessions", off by default): at the broker's
# ordinary card sink for start_session, show a native dialog parented to the
# main window with Deny / Allow once / Allow always, where "always" is scoped to
# the asking session's project and its default destination. Switch off,
# anything ineligible, no visible window or any failure before an answer ->
# upstream's own in-chat card. Never changes the SDK's always_ask policy or any
# start_session host check.
#
# Layout assertion: the orchestrator stages index.js + every chunk as ONE file
# split by `\n/*__CDB_SPLIT__<name>__*/\n` markers. The injection runs inside
# the broker's chunk and calls the `t` namespace (its `require("./index.chunk-
# ...")`); every export it calls must be defined in THAT chunk, so a moved
# export fails the build instead of throwing at run time.
#
# v19.28495.1 split upstream's broker into collaborator classes: the card path
# (`handleToolPermission`) lives on the prompter, while `firstUseSidePlace`,
# `forceAskVerdict`, `internalNameProvenanceVerdict` and the
# `allowedOnCardJustNow` set live on sibling objects the prompter has no
# reference to. A second edit in the broker's constructor hands those four
# objects to the prompter as `__cdbSessionStartDeps`; every class and field is
# resolved from the bundle (the class defining the method, the constructor
# field holding `new <class>(`), never assumed.
import std/[os, strutils]
import regex

const helper = staticRead("../../js/session_start_permission.js")
const marker = "/*__CDB_SESSION_START_PERMISSION__*/"
const SPLIT = "\n/*__CDB_SPLIT__"
const SPLIT_END = "__*/\n"

type Part = tuple[name: string, a: int, b: int]

proc partAt(input: string, at: int): Part =
  ## The staged chunk part holding offset `at`; a = first byte after its marker.
  let p = input.rfind(SPLIT, last = at)
  if p == -1:
    raise newException(
      ValueError,
      "session-start: input is not a staged chunk concat (no split marker before the broker)",
    )
  let nameEnd = input.find(SPLIT_END, start = p + SPLIT.len)
  if nameEnd == -1 or nameEnd > at:
    raise newException(
      ValueError, "session-start: malformed split marker before the broker"
    )
  var e = input.find(SPLIT, start = at)
  if e == -1:
    e = input.len
  (input[p + SPLIT.len ..< nameEnd], nameEnd + SPLIT_END.len, e)

proc partNamed(input, name: string): Part =
  let m = SPLIT & name & SPLIT_END
  if input.count(m) != 1:
    raise newException(
      ValueError, "session-start: staged part " & name & " must exist exactly once"
    )
  let a = input.find(m) + m.len
  var e = input.find(SPLIT, start = a)
  if e == -1:
    e = input.len
  (name, a, e)

const IdentChars = {'a' .. 'z', 'A' .. 'Z', '0' .. '9', '_', '$', '.'}

proc classOf(src: string, at: int, label: string): string =
  ## Name of the `X=class{constructor(` that encloses offset `at` in `src`: the
  ## nearest class head before it, with no other class head in between.
  var name = ""
  var start = -1
  for m in src.findAll(re2"""(?:^|[^\w$.])([\w$]+)=class\{constructor\("""):
    if m.boundaries.a >= at:
      break
    name = src[m.group(0)]
    start = m.boundaries.b
  if start == -1:
    raise newException(ValueError, "session-start: no class encloses " & label)
  let between = src[start ..< at]
  if "class{" in between or "class extends" in between:
    raise newException(
      ValueError, "session-start: " & label & " is not a method of the class " & name
    )
  name

# Keywords that can follow `exports.K=` without being a local name
# (`exports.K=async function(...)`, `exports.K=function(...)`, ...).
const JsKeywords = [
  "async", "function", "class", "new", "void", "typeof", "await", "yield", "delete",
  "this", "null", "true", "false", "undefined",
]

iterator iterExports(part: string): tuple[exportName, localName: string] =
  ## Yield `(exportName, localName)` for both `Object.defineProperty(exports,"K",...)`
  ## and direct `exports.K=X` assignments in `part`. An export whose value is an
  ## inline function expression has no local name; see `inlineExports`.
  for m in part.findAll(
    re2"""Object\.defineProperty\(exports,"([\w$]+)",\{enumerable:!0,get:function\(\)\{return ([\w$]+)\}\}\)"""
  ):
    yield (part[m.group(0)], part[m.group(1)])
  for m in part.findAll(re2"""exports\.([\w$]+)=([\w$]+)"""):
    let a = m.boundaries.a
    let b = m.boundaries.b
    if a > 0 and part[a - 1] in IdentChars:
      continue
    if b + 1 < part.len and (part[b + 1] in IdentChars or part[b + 1] == '('):
      continue
    if part[m.group(1)] in JsKeywords:
      continue
    yield (part[m.group(0)], part[m.group(1)])

proc inlineExports(part, name: string): seq[int] =
  ## Offsets (of `function`) of `exports.<name>=function(` / `=async function(`:
  ## since v20.3155.1 the minifier inlines a function used only by its export
  ## into the export assignment itself.
  for m in part.findAll(
    re2("""(?:^|[^\w$.])exports\.""" & escapeRe(name) & """=(?:async )?(function)\(""")
  ):
    result.add m.group(0).a

type ExportSite = tuple[local: string, inlineAt: int]

proc exportSite(part: string, name: string): ExportSite =
  ## The definition behind an export of `name`, once: a local name, or (local
  ## empty) the offset of an inline function expression assigned to the export.
  var hits = 0
  result = ("", -1)
  for exportName, localName in iterExports(part):
    if exportName == name:
      result = (localName, -1)
      inc hits
  for at in inlineExports(part, name):
    result = ("", at)
    inc hits
  if hits != 1:
    raise newException(
      ValueError,
      "session-start: export " & name &
        " must be defined once in the broker's namespace chunk (" & $hits & ")",
    )

proc exportTarget(part: string, name: string): string =
  ## Local name behind an export of `name`, once (an inline export has none).
  let site = exportSite(part, name)
  if site.local.len == 0:
    raise newException(
      ValueError,
      "session-start: export " & name & " is an inline function, expected a local name",
    )
  site.local

proc apply*(input: string): string =
  let headers = input.findAll(
    re2"async handleToolPermission\(([\w$]+),([\w$]+),([\w$]+),([\w$]+),([\w$]+),([\w$]+)\)\{let ([\w$]+)=this\.config\.getSession\("
  )
  if headers.len != 1:
    raise newException(ValueError, "session-start broker header must match once")
  let h = headers[0]
  let sid = input[h.group(0)]
  let tool = input[h.group(1)]
  let data = input[h.group(2)]
  let signal = input[h.group(4)]
  let options = input[h.group(5)]
  let session = input[h.group(6)]
  let head =
    input[headers[0].boundaries.a .. min(input.high, headers[0].boundaries.a + 2500)]
  # Every namespace export the hook calls is resolved from upstream's own call
  # site of the same check (export names are re-minified each release).
  let namespaces = head.findAll(re2"\.viaHostCliLauncher===!0\|\|([\w$]+)\.([\w$]+)\(")
  if namespaces.len != 1:
    raise newException(ValueError, "session-start policy namespace must match once")
  let api = head[namespaces[0].group(0)]
  let hostCliFn = head[namespaces[0].group(1)]
  # The broker's chunk and the chunk its `api` namespace is required from.
  let brokerPart = partAt(input, h.boundaries.a)
  let broker = input[brokerPart.a ..< brokerPart.b]
  var apiChunk = ""
  var apiRequires = 0
  for m in broker.findAll(
    re2"""(?:^|[^\w$.])([\w$]+)=require\("\./(index[\w.-]*\.js)"\)"""
  ):
    if broker[m.group(0)] == api:
      apiChunk = broker[m.group(1)]
      inc apiRequires
  if apiRequires != 1:
    raise newException(
      ValueError,
      "session-start: broker namespace " & api & " must be required from one chunk (" &
        $apiRequires & ")",
    )
  let apiPart = partNamed(input, apiChunk)
  let apiSrc = input[apiPart.a ..< apiPart.b]
  proc brokerCall(hits: seq[RegexMatch2], label: string): string =
    ## The `api.<export>` upstream's broker calls at one fixed check site.
    if hits.len != 1 or broker[hits[0].group(0)] != api:
      raise newException(
        ValueError,
        "session-start: broker's " & label & " check must call " & api & " once (" &
          $hits.len & ")",
      )
    broker[hits[0].group(1)]

  # Organization requires approval: forceAsk's `return api.X(e)?"org_requires_approval"`.
  # v20.12914.0 adds an exception of upstream's own for 3P deployments,
  # `return api.X(e)&&!api.Y(e,"githubs_stay")?"org_requires_approval"`: a tool whose
  # only organization ask is a default one that the "githubs_stay" reading drops
  # is no longer reported under this cause. The hook does not take the exception
  # over: it keeps upstream's card whenever api.X(tool) holds, the stricter check.
  let hostPolicyFn = brokerCall(
    broker.findAll(
      re2"""if\([\w$]+!=="ordinary"\)return ([\w$]+)\.([\w$]+)\([\w$]+\)(?:&&![\w$]+\.[\w$]+\([\w$]+,"githubs_stay"\))?\?"org_requires_approval":"""
    ),
    "org_requires_approval",
  )
  # The session's own ask rules/hooks: `??=api.X(s?.query,tool).then(...own_ask_rules_read`.
  # Since v20.10192.0 the minifier drops the parentheses around an arrow
  # argument (`.then(e=>{`, was `.then((e=>{`); both are accepted here and below.
  let ownAskFn = brokerCall(
    broker.findAll(
      re2"""\?\?=([\w$]+)\.([\w$]+)\([\w$]+\?\.query,[\w$]+\)\.then\(\(?[\w$]+=>\{[^{}]{0,100}"desktop_ccd_own_ask_rules_read","""
    ),
    "own ask rules",
  )
  # Unattended session: firstUseSidePlace's `||api.X(sid,(e=>this.config.getSession(e)))`
  # (`||api.X(sid,e=>this.config.getSession(e))` since v20.10192.0).
  let unattendedFn = brokerCall(
    broker.findAll(
      re2"""\}async firstUseSidePlace\([\w$]+,[\w$]+,[\w$]+\)\{if\(!\([^{}]*?\|\|([\w$]+)\.([\w$]+)\([\w$]+,(?:\([\w$]+=>this\.config\.getSession\([\w$]+\)\)|[\w$]+=>this\.config\.getSession\([\w$]+\))\)\)\)try\{"""
    ),
    "unattended",
  )
  for name in [hostCliFn, ownAskFn, hostPolicyFn, unattendedFn]:
    let site = exportSite(apiSrc, name)
    # An inline export (`exports.K=async function(`) is its own single definition.
    if site.local.len == 0:
      continue
    let local = site.local
    if apiSrc.count("function " & local & "(") != 1:
      raise newException(
        ValueError,
        "session-start: " & api & "." & name & " -> " & local &
          " is not defined once in " & apiChunk,
      )
  # The main window: since v6.28899.2 the factory receives the constructed
  # window, `function BEe(e){return oo=e,Ar(oo.webContents,kr.MAIN_WINDOW),...}`
  # (up to v5.11492.5 `oo=new u.BrowserWindow(e),Ar(...)`), and the one export
  # that returns it. The variable is the receiver of the only MAIN_WINDOW
  # tagging call in the chunk, and that call must sit in a factory that stores
  # its argument into the same variable. Other patches inject between the
  # factory head and the tagging call, so the two are matched separately.
  var mainVar = ""
  var mainHits = 0
  for m in apiSrc.findAll(
    re2"""[\w$]+(?:\.[\w$]+)*\(([\w$]+)\.webContents,[\w$]+(?:\.[\w$]+)*\.MAIN_WINDOW\)"""
  ):
    mainVar = apiSrc[m.group(0)]
    inc mainHits
    var heads = 0
    for h in apiSrc.findAll(
      re2"""function [\w$]+\(([\w$]+)\)\{return ([\w$]+)=([\w$]+),"""
    ):
      if apiSrc[h.group(1)] == mainVar and apiSrc[h.group(0)] == apiSrc[h.group(2)] and
          h.boundaries.b < m.boundaries.a and m.boundaries.a - h.boundaries.b < 4000 and
          not apiSrc[h.boundaries.b ..< m.boundaries.a].contains("function "):
        inc heads
    if heads != 1:
      mainHits = 0
      break
  if mainHits != 1:
    raise newException(
      ValueError,
      "session-start: MAIN_WINDOW BrowserWindow not found once in " & apiChunk,
    )
  var mainExport = ""
  var mainExports = 0
  for exportName, localName in iterExports(apiSrc):
    if localName == mainVar:
      mainExport = exportName
      inc mainExports
  if mainExports != 1:
    raise newException(
      ValueError,
      "session-start: the MAIN_WINDOW variable must be exported once from " & apiChunk &
        " (" & $mainExports & ")",
    )
  var depClasses: seq[string]
  for meth in [
    "firstUseSidePlace(", "forceAskVerdict(", "internalNameProvenanceVerdict("
  ]:
    if broker.count("}" & meth) + broker.count("}async " & meth) != 1:
      raise newException(
        ValueError,
        "session-start: broker method " & meth & ") not found once in " & brokerPart.name,
      )
    var at = broker.find("}async " & meth)
    if at == -1:
      at = broker.find("}" & meth)
    depClasses.add classOf(broker, at, meth & ")")
  # The set upstream's outer canUseTool reads to tell an answer given on the card.
  if broker.count("this.allowedOnCardJustNow=new WeakSet") != 1:
    raise newException(
      ValueError,
      "session-start: allowedOnCardJustNow set not created once in the broker",
    )
  depClasses.add classOf(
    broker, broker.find("this.allowedOnCardJustNow=new WeakSet"), "allowedOnCardJustNow"
  )
  # The class whose constructor directly precedes the card path's header.
  let headerAt = h.boundaries.a - brokerPart.a
  let prompterCls = classOf(broker, headerAt, "handleToolPermission")
  if not broker[max(0, headerAt - 4000) ..< headerAt].contains(
    re2"""=class\{constructor\([\w$,]*\)\{[^{}]*\}$"""
  ):
    raise newException(
      ValueError,
      "session-start: handleToolPermission is not the first method of " & prompterCls,
    )
  # The broker's constructor: `this.<field>=new <class>(...)` once per class,
  # all in one comma expression, the four collaborators before the prompter.
  proc fieldOf(cls: string): tuple[field: string, a, b: int] =
    let hits = broker.findAll(
      re2("""this\.([\w$]+)=new """ & escapeRe(cls) & """\(([^()]*)\)""")
    )
    if hits.len != 1:
      raise newException(
        ValueError,
        "session-start: the broker must construct " & cls & " once (" & $hits.len & ")",
      )
    (broker[hits[0].group(0)], hits[0].boundaries.a, hits[0].boundaries.b)

  let prompterField = fieldOf(prompterCls)
  var depFields: seq[string]
  var firstDep = prompterField.a
  for cls in depClasses:
    let f = fieldOf(cls)
    if f.a >= prompterField.a:
      raise newException(
        ValueError, "session-start: " & cls & " is constructed after the prompter"
      )
    firstDep = min(firstDep, f.a)
    depFields.add f.field
  let ctorSpan = broker[firstDep .. prompterField.b]
  if ';' in ctorSpan or '{' in ctorSpan or '}' in ctorSpan:
    raise newException(
      ValueError,
      "session-start: the collaborators and the prompter are not built in one constructor expression",
    )
  let prompterAssign = broker[prompterField.a .. prompterField.b]
  let wiring =
    prompterAssign & ",this." & prompterField.field &
    ".__cdbSessionStartDeps={starts:this." & depFields[0] & ",forceAsk:this." &
    depFields[1] & ",lookups:this." & depFields[2] & ",answers:this." & depFields[3] &
    "}"
  # Resolve the bundle's own permission-rule matcher, not a second wildcard parser.
  # Since v6.28899.2 a sibling with the same head matches MCP server instance
  # suffixes (`t.slice(0,r).replace(/(_\d+)+$/,"")`); the plain matcher is the
  # one whose prefix is `r===-1?"":t.slice(0,r)`, the one upstream's own ask-rule
  # check calls.
  let matchers = input.findAll(
    re2"""function ([\w$]+)\([\w$]+,[\w$]+\)\{let [\w$]+=[\w$]+\.trim\(\)\.split\("\("\)\[0\]\.trim\(\),[\w$]+=[\w$]+\.indexOf\("__",5\),[\w$]+=[\w$]+===-1\?"":"""
  )
  if matchers.len != 1:
    raise newException(ValueError, "session-start native rule matcher must match once")
  if matchers[0].boundaries.a < apiPart.a or matchers[0].boundaries.b >= apiPart.b:
    raise newException(
      ValueError, "session-start: native rule matcher is not in " & apiChunk
    )
  let matcherName = input[matchers[0].group(0)]
  var matcherExport = ""
  var matcherExports = 0
  for exportName, localName in iterExports(apiSrc):
    if localName == matcherName:
      matcherExport = exportName
      inc matcherExports
  if matcherExports != 1:
    raise
      newException(ValueError, "session-start native matcher export must match once")
  if exportTarget(apiSrc, matcherExport) != matcherName or
      apiSrc.count("function " & matcherName & "(") != 1:
    raise newException(
      ValueError, "session-start: native rule matcher is not exported from " & apiChunk
    )
  let startGates = input.findAll(
    re2"""function ([\w$]+)\([\w$]+,[\w$]+,[\w$]+,[\w$]+,[\w$]+,[\w$]+\)\{if\(![\w$]+(?:\.[\w$]+)?\.has\([\w$]+\)[^{}]*;return [\w$]+\.[\w$]+\([\w$]+\)\|\|[\w$]+\([\w$]+,[\w$]+,[\w$]+\)\|\|(?:[\w$]+\.[\w$]+\([\w$]+,[\w$]+\)\|\|)?[\w$]+\([\w$]+,[\w$]+,[\w$]+\)(?:\+[\w$]+\.[\w$]+\([\w$]+,[\w$]+\)>10|>=10)\}"""
  )
  if startGates.len != 1:
    raise newException(
      ValueError, "session-start native continuation/count gate must match once"
    )
  let startGate = input[startGates[0].group(0)]
  if startGates[0].boundaries.a < brokerPart.a or
      startGates[0].boundaries.b >= brokerPart.b:
    raise newException(
      ValueError,
      "session-start: native start gate is not in the broker's chunk " & brokerPart.name,
    )
  # The card sink. v19.28495.1: after every pre-card answer and refusal the
  # prompter builds the card and raises it,
  # `let O=mf(s,n),k=this.refusalWhereNobodyAnswers(b,E,O);if(k)return k;let A=this.cardOfAsk(b,r,x,C);return this.raiseCard(b,A,{signal:a,...`
  # v19.56994.1 wraps the raise, `return t.gMt(this.raiseCard(y,te,{signal:a,...}))`:
  # the wrapper notes when the person answered, so the native dialog goes through it too.
  # (up to v19.9903.1 inline: `let F=(0,Q.randomUUID)(),I=t.Ut(),oe=ES(s?.toolUseID),...`).
  let anchors = input.findAll(
    re2"let ([\w$]+)=this\.cardOfAsk\(([\w$]+),([\w$]+),[\w$]+,[\w$]+\);return (?:([\w$]+)\.([\w$]+)\()?this\.raiseCard\(([\w$]+),([\w$]+),\{signal:([\w$]+),"
  )
  var hits = 0
  var anchor = ""
  var anchorAt = -1
  var answerNote = ""
  for a in anchors:
    if input[a.group(2)] == data and input[a.group(7)] == signal and
        input[a.group(5)] == input[a.group(1)] and input[a.group(6)] == input[
        a.group(0)
    ] and a.boundaries.a > h.boundaries.a and a.boundaries.b < brokerPart.b:
      inc hits
      anchor = input[a.boundaries]
      anchorAt = a.boundaries.a
      let ns = input[a.group(3)]
      if ns.len > 0:
        let site = exportSite(apiSrc, input[a.group(4)])
        # Named `function L(e){...}` or inline `exports.K=function(e){...}`.
        let head =
          if site.local.len > 0:
            """function """ & escapeRe(site.local)
          else:
            """(?:^|[^\w$.])exports\.""" & escapeRe(input[a.group(4)]) & """=function"""
        if ns != api or
            apiSrc.findAll(
              re2(
                head &
                  """\([\w$]+\)\{let [\w$]+=[\w$]+\.getStore\(\);if\([\w$]+\)\{let [\w$]+=\(\)=>\{[\w$]+\.answeredAt=Date\.now\(\)\}"""
              )
            ).len != 1:
          raise newException(
            ValueError,
            "session-start: the call around raiseCard is not upstream's answer-time note",
          )
        answerNote = ns & "." & input[a.group(4)]
  if hits != 1:
    raise newException(ValueError, "session-start native card sink must match once")
  if broker.count(prompterAssign) != 1:
    raise newException(
      ValueError, "session-start: prompter construction not found once for the wiring"
    )
  let o = options
  proc keep(cond, token: string): string =
    ## One refusal: when `cond` holds, log the fixed token once and keep the card.
    "if(" & cond & ")return __cdbStartKeep(" & token & ");"

  proc tok(token: string): string =
    "\"" & token & "\""

  let eligibility =
    # Called by the helper as eligible() before the dialog and eligible(true) for the
    # post-answer recheck; only the first call logs, one line per refused ask.
    "async(__cdbStartRecheck)=>{let __cdbStartKeep=__cdbReason=>{if(__cdbStartRecheck!==true)try{globalThis.__cdbDiag?.(\"[session-start-always-allow] card kept: \"+__cdbReason)}catch(__cdbE){}return false}," &
    "__cdbStartTok=__cdbV=>typeof __cdbV===\"string\"&&/^[A-Za-z][\\w-]{0,39}$/.test(__cdbV)?__cdbV:typeof __cdbV;" &
    # Other tools reach this sink too: silent, never logged.
    "if(" & tool & "!==\"mcp__ccd_session__start_session\")return false;" &
    # The constructor wiring (sub-patch B) is asserted at build time; a prompter
    # built anywhere else has none and keeps the card.
    keep("__cdbStartDeps===undefined", tok("wiring")) &
    "let __cdbStartPlace=await __cdbStartDeps.starts.firstUseSidePlace(" & sid & "," &
    tool & "," & data & ");" &
    # __cdbStartPlaceAsk: the ask is only the first-use folder sentence. The CLI folds several
    # PreToolUse ask results into one (last wins), so a hook ask may arrive here and is answered
    # in the native dialog; the person is still asked. User ask rules and managed policy keep the card.
    "let __cdbStartPlaceAsk=" & data &
    "?.cwd!==undefined&&__cdbStartPlace!==undefined&&typeof __cdbStartPlace.sentence===\"string\"&&" &
    o & "?.decisionReason===__cdbStartPlace.sentence&&(" & o &
    "?.decisionReasonType===\"hook\"||" & o & "?.decisionReasonType===undefined);" &
    # __cdbStartPlaceOrdinary: upstream's ordinary card (no reason, or the verified
    # server-policy rule reason below) for an explicit local folder first used by the
    # asking session. Upstream's outer canUseTool grants that place after ANY allow
    # (grantSidePlace), so this dialog's answer is the same folder consent.
    "let __cdbStartPlaceOrdinary=__cdbStartPlace!==undefined&&typeof __cdbStartPlace.sentence===\"string\"&&typeof " &
    data & "?.cwd===\"string\"&&" & data & ".cwd.startsWith(\"/\")&&" & o &
    "!==undefined&&" & o & ".handedToPerson!==true&&((" & o &
    ".decisionReason===undefined&&" & o & ".decisionReasonType===undefined)||" & o &
    ".decisionReasonType===\"rule\");" & keep(o & "===undefined", tok("gate:options")) &
    keep(session & "===undefined", tok("gate:session")) &
    keep(
      "!(" & o & ".decisionReasonType===undefined||" & o &
        ".decisionReasonType===\"rule\"||__cdbStartPlaceAsk)",
      "\"gate:decisionReasonType=\"+__cdbStartTok(" & o & ".decisionReasonType)",
    ) &
    keep(
      "!(" & o & ".forceAskCause===undefined||" & o & ".forceAskCause===\"ordinary\")",
      "\"gate:forceAskCause=\"+__cdbStartTok(" & o & ".forceAskCause)",
    ) & keep(o & ".firstDriveReference!==undefined", tok("gate:firstDriveReference")) &
    keep(o & ".rulesLock!==undefined", tok("gate:rulesLock")) &
    keep(o & ".nameTrustWithheld===true", tok("gate:nameTrustWithheld")) &
    keep(o & ".handedToPerson===true&&!__cdbStartPlaceAsk", tok("gate:handedToPerson")) &
    keep(o & ".defaultToNo===true", tok("gate:defaultToNo")) &
    keep(o & ".settingsFileRuleAsk===true", tok("gate:settingsFileRuleAsk")) &
    keep(o & ".suppressAlwaysAllowRule===true", tok("gate:suppressAlwaysAllowRule")) &
    keep(o & ".connectorAsk!==undefined", tok("gate:connectorAsk")) &
    keep(o & ".viaHostCliLauncher===true", tok("gate:viaHostCliLauncher")) &
    keep("this.config.getSession(" & sid & ")!==" & session, tok("sessionChanged")) &
    keep(api & "." & hostCliFn & "(" & session & ")", tok("hostCliLauncher")) &
    keep(session & ".permissionMode===\"plan\"", tok("planMode")) &
    keep(
      "this.config.laptopMcpToolAsksEveryCall?.(" & sid & "," & tool & ")===true",
      tok("laptopAsksEveryCall"),
    ) & keep(api & "." & hostPolicyFn & "(" & tool & ")", tok("hostPolicy")) &
    keep(
      api & "." & unattendedFn & "(" & sid & ",e=>this.config.getSession(e))",
      tok("unattended"),
    ) &
    keep(
      "__cdbStartDeps.lookups.internalNameProvenanceVerdict(" & sid & "," & tool &
        ")!==undefined",
      tok("provenance"),
    ) &
    keep(
      startGate & "(" & tool & "," & data & "," & sid &
        ",__cdbSessionId=>this.config.getSession(__cdbSessionId)," & o &
        ".toolUseID,\"canUseTool\")",
      tok("startGate"),
    ) &
    keep(
      "__cdbStartPlace!==undefined&&!__cdbStartPlaceAsk&&!__cdbStartPlaceOrdinary",
      tok("firstUsePlace"),
    ) & "let __cdbStartVerdict=await __cdbStartDeps.forceAsk.forceAskVerdict(" & tool &
    "," & data & "," & sid & ");" &
    keep(
      "!(__cdbStartVerdict.cause===\"ordinary\"||__cdbStartVerdict.standDown===\"bypass\")",
      "\"forceAsk:\"+__cdbStartTok(__cdbStartVerdict.cause??__cdbStartVerdict.standDown)",
    ) &
    keep(
      "await " & api & "." & ownAskFn & "(" & session & ".query," & tool & ")!==false",
      tok("ownAskRules"),
    ) & "let __cdbStartListing=await " & session &
    ".query?.listPermissionRules?.(),__cdbStartRules=__cdbStartListing?.state?.rules;" &
    keep(
      "!(__cdbStartListing?.state?.managedOnly===false&&Array.isArray(__cdbStartRules)&&" &
        "__cdbStartRules.every(__cdbStartRule=>__cdbStartRule&&typeof __cdbStartRule.rule===\"string\"&&typeof __cdbStartRule.behavior===\"string\"&&typeof __cdbStartRule.source===\"string\"))",
      tok("rules:listing"),
    ) &
    keep(
      "!(__cdbStartPlaceAsk||(" & o & ".decisionReason===undefined&&" & o &
        ".decisionReasonType===undefined)||(" & o & ".decisionReasonType===\"rule\"&&" &
        o &
        ".reasonFromApp!==true&&__cdbStartRules.some(__cdbStartRule=>__cdbStartRule.notInEffect!==true&&__cdbStartRule.behavior===\"ask\"&&__cdbStartRule.source===\"mcpServerPolicy\"&&" &
        api & "." & matcherExport & "(__cdbStartRule.rule," & tool & "))))",
      tok("reason"),
    ) &
    keep(
      "__cdbStartRules.some(__cdbStartRule=>__cdbStartRule.notInEffect!==true&&__cdbStartRule.behavior===\"deny\"&&" &
        api & "." & matcherExport & "(__cdbStartRule.rule," & tool & "))",
      tok("rules:deny"),
    ) & "return true}"
  let injected =
    marker &
    "if(process.platform===\"linux\"&&globalThis.__cdbSessionStartDialogEnabled?.()===true){let __cdbStartDeps=this.__cdbSessionStartDeps,__cdbStartResult=await " &
    answerNote & "((" & helper & ")(" & data & "," & signal & "," & eligibility &
    ",{session:" & session & ",sessionId:" & sid & ",mainWindow:()=>" & api & "." &
    mainExport & ",place:()=>__cdbStartDeps.starts.firstUseSidePlace(" & sid & "," & tool &
    "," & data &
    "),onApproved:__cdbResult=>__cdbStartDeps.answers.allowedOnCardJustNow.add(__cdbResult)}));if(__cdbStartResult!==undefined)return __cdbStartResult}"
  # The hook sits after upstream's last pre-card refusal, right before the card.
  proc guarded(text: string): bool =
    var m: RegexMatch2
    text.find(
      re2"[,\s]([\w$]+)=this\.refusalWhereNobodyAnswers\([\w$]+,[\w$]+,[\w$]+(?:,[^(){};]*)?\);if\(([\w$]+)\)return ([\w$]+);$",
      m,
    ) and text[m.group(0)] == text[m.group(1)] and text[m.group(0)] == text[m.group(2)]

  if marker in input:
    if input.count(injected & anchor) != 1 or input.count(wiring) != 1 or
        not guarded(
          input[max(0, anchorAt - injected.len - 200) ..< anchorAt - injected.len]
        ):
      raise newException(ValueError, "session-start end state differs; re-audit")
    echo "  [OK] session-start always-allow dialog hook and broker wiring already present (idempotent)"
    return input
  if not guarded(input[max(0, anchorAt - 200) ..< anchorAt]):
    raise newException(
      ValueError,
      "session-start: the card sink does not follow refusalWhereNobodyAnswers' guard",
    )
  if input.count(wiring) != 0:
    raise newException(ValueError, "session-start: wiring present without the hook")
  # Wiring first (positional), then the hook (by content).
  let assignAt = brokerPart.a + prompterField.a
  if input[assignAt ..< assignAt + prompterAssign.len] != prompterAssign:
    raise newException(ValueError, "session-start: prompter construction moved")
  result = input[0 ..< assignAt] & wiring & input[assignAt + prompterAssign.len .. ^1]
  if result.count(anchor) != 1:
    raise newException(ValueError, "session-start: card sink not unique in the bundle")
  result = result.replace(anchor, injected & anchor)
  if result.count(injected & anchor) != 1 or result.count(wiring) != 1:
    raise newException(ValueError, "session-start consent injection failed")
  echo "  [OK] session-start always-allow dialog hook injected (main-window parent, project-scoped grants)"
  echo "  [OK] session-start broker wiring injected (" & prompterCls & " gets " &
    depClasses.join(",") & ")"

when isMainModule:
  if paramCount() != 1:
    quit("Usage: add_feature_session_start_always_allow <bundle.js>", 1)
  let file = paramStr(1)
  try:
    writeFile(file, apply(readFile(file)))
  except ValueError as e:
    echo "  [FAIL] " & e.msg
    quit(1)
