# Custom models - anchors

`patches/community/add_feature_custom_models.nim` and its two JS modules
(`js/custom_models_main.js`: picker, settings, session env; `js/custom_models_gateway.js`: the local
forwarder, both hosted by the app's main process) rest on three kinds of assumptions:

- **Build-time anchors** in the local bundle. Each is matched with an exact count; a move fails the
  build. Nothing to re-check by hand.
- **Local shapes the build does not assert.** Grep the new bundle after an upstream bump.
- **Remote and CLI behavior** that no build can see: the claude.ai bootstrap and model-selection APIs,
  and the internals of the Claude Code binary. These break at run time. The log lines at the end say
  which one moved.

Everything below applies to **Claude Desktop 19.9903.1 / Claude Code CLI 2.1.345** unless a row names
another version. The CLI binary is not in the `.deb` (the app downloads it; the bundle pins its
version in `JSON.parse('{"version":"2.1.345",…')`), so every CLI row is checked against the pinned
CLI by the recipe at the end, on each bump. The claude.ai rows were observed live on 2026-09-13.

The patch has six sub-patches, A to F; the idempotency branch of B, C and D (as of E and F) also asserts that no unpatched anchor remains, and the patch harness has 40 checks. Its Makefile dependencies are `js/custom_models_gateway.js` and `js/custom_models_main.js`. The developer switch `CDB_CUSTOM_MODELS_TRANSPORT=tcp|unix` forces the forwarder's transport (a loopback port with a per-launch secret, or the Unix socket; the default is TCP on win32 and the socket elsewhere); any other value is ignored with a `routing: CDB_CUSTOM_MODELS_TRANSPORT=... is not tcp or unix - ignored` line.

The routing runs in the app: the CLI is pointed at a forwarder on a Unix socket through three
variables added to its own env copy (E). The CLI loads no external JS since 2.1.339 (`BUN_OPTIONS`,
`bunfig.toml` and `NODE_OPTIONS` are all ignored), so nothing runs inside it.

## Build-time anchors (strict counts, the build fails if one moves)

| Sub-patch | Anchor (exactly one across the staged bundle) | Rewritten to |
|---|---|---|
| B | `buildSessionEnv(...<a>){return <F>((()=>({…})),...<a>)}` -> `async function <F>(<id>,<id>,<n>,…){let <id>=await <h>(<n>.sessionEnv)` - the Code session manager deriving the session env at every spawn. The method only forwards to a free function, prepending an identity thunk, so the base config is that function's **3rd** parameter; `<F>` is read from the forwarder (exactly one) and the body matched under that name (exactly one; the argument must be that 3rd parameter; trailing parameters may carry a default, `u=!1`). Plain declarators without calls (an initialiser such as `!1` or a member chain is allowed) may precede `<id>=await`. Shape in the 19.9903.1 extract: `async function SD(e,n,r,i,a,o,s,c,l,u=!1,d=!1,f=!1,p=!1,m){let h,g=!1,_,v=r.oauthAccount?.orgId,y=await t.jv(r.sessionEnv,f?{…}:void 0,{…})`; the build asserts it on 19.9903.1 `<h>` is a cross-chunk helper that applies managed network/proxy env | the helper's argument becomes `{...r.sessionEnv,...((globalThis.__cdbCustomModels&&await globalThis.__cdbCustomModels.cliEnv(r.sessionEnv))\|\|{})}`. `cliEnv()` adds ONE variable, the marker `CDB_CUSTOM_MODELS_SESSION`, and only for a local Code session while the feature is on; it adds no gateway variable (see "Why the variables enter at E") |
| C | `appendSystemPrompt:this.initConfig?.appendSystemPrompt` and `agents:this.initConfig?.agents` in the Agent SDK's `Query.initialize` | each wrapped, with `this.transport` passed as the 2nd argument |
| C (assert) | `{this.transport=<id>,this.isSingleUserTurn=` - the Query keeps its transport | nothing (precondition) |
| C (assert) | `updateEnv(<id>){this.options.env?Object.assign(this.options.env,` - the transport keeps the spawn env in `options.env` | nothing (precondition) |
| D | `async configureSSHSpawn(<ids>){` - the Code session manager turning a session into an SSH/WSL one | `remoteSpawn(<first param>)` called first: it takes the marker back out, so no remote session is routed |
| E | the Agent SDK's private copy of the session env in `query()`: `<c>=<e>?{...<e>}:{...process.env};<c>.CLAUDE_CODE_ENTRYPOINT\|\|="sdk-ts",<c>.CLAUDE_AGENT_SDK_VERSION\|\|=` (exactly one, names agreeing), inside the function whose header is `function <q>(<o>,<i>){let{isSingleUserTurn:…}=<i>,{systemPrompt:…}=<o>??{},` (the `query(options, internals)` function, within 20000 bytes before the copy, no other function between, `env:<e>` destructured there). | `<c>=((globalThis.__cdbCustomModels&&globalThis.__cdbCustomModels.spawnEnv)\|\|function(x){return x})(<e>?{...<e>}:{...process.env},<o>);…` - `spawnEnv()` touches only a copy that carries B's marker: it removes the marker and, while the feature is on, the forwarder listens and no other gateway is in the env, adds `ANTHROPIC_UNIX_SOCKET`, `ANTHROPIC_BASE_URL` (`http://cm-gateway.invalid`), `_CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL=1` and the model slots. It throws when a custom id is the model, fallback model or a model slot of a copy it cannot route (query's options are the 2nd argument for that check) |
| E (assert: transport) | the FIRST `new <X>({abortController:…` within 8000 bytes after the copy takes `env:<c>` as a top-level entry of that very object | nothing (precondition: `transport.options.env` IS the copy `spawnEnv()` saw, and no upstream reader holds it) |
| F | `async setModel(<m>){await this.request({subtype:"set_model",model:<m>})}` on the Query class (the class that holds `{this.transport=`) | `modelGuard(<m>,this.transport)` called first: a switch to a custom model on a CLI that was not spawned through the forwarder is refused. Exactly one site, and no other `set_model` request left unguarded |

Grep recipes (bundles contain NUL bytes: always `LC_ALL=C grep -a -o`, run over `index*.js`):
`LC_ALL=C grep -a -o 'buildSessionEnv([^)]*){.\{0,60\}'` then `LC_ALL=C grep -a -o 'async function <F>(.\{0,80\}'`,
`LC_ALL=C grep -a -o 'subtype:"initialize".\{0,600\}'`, `LC_ALL=C grep -a -o 'this\.transport=.\{0,60\}'`,
`LC_ALL=C grep -a -o 'updateEnv(.\{0,80\}'`, `LC_ALL=C grep -a -o 'configureSSHSpawn(.\{0,40\}'`,
`LC_ALL=C grep -a -o '.\{0,60\}CLAUDE_AGENT_SDK_VERSION||='`, `LC_ALL=C grep -a -o 'async setModel(.\{0,90\}'`.
The census of the bundle shapes that decide where E may add variables is asserted by
`scripts/tests/community/test-custom-models-patch.mjs` against a pristine extract.

### Why the variables enter at E

Upstream decides from the session env whether the app "talks to its own endpoint" (a predicate that
is true for an `ANTHROPIC_UNIX_SOCKET`, a base URL that is not Anthropic's https host, or a provider
switch). Its consumers, all reading the session env or the user's settings and none of them the Agent
SDK's chunk:

| Consumer | What upstream does when the predicate is true |
|---|---|
| Code Mode hold-back (`routeHeldBack:<X>.t(<env>,{thirdParty:…`) | holds Code Mode back ("Code Mode isn't available with how this app connects to Claude now") |
| the side-chat refusal | refuses side chats |
| the model-variable filter | drops the model variables (`ANTHROPIC_MODEL`, `ANTHROPIC_SMALL_FAST_MODEL`, `ANTHROPIC_DEFAULT_*_MODEL`, `CLAUDE_CODE_SUBAGENT_MODEL`) from the env |
| the recap branch (19.9903.1) | for a query of kind "recap" in first-party mode, when the env shows no provider switch and neither `CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST` nor `_CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL`, rewrites that env to add `ANTHROPIC_BETAS`. It runs on the fork env before the SDK copy is made, so it never sees our variables (re-read after a bump) |
| the remote loopback refusal (remote spawner) | refuses a loopback inference address for an SSH/WSL session |

Our variables are therefore never in an env those readers see: B adds only the marker, E adds the
rest to the SDK's own copy (held by the transport alone), and D removes the marker before the remote
spawner runs. The predicate's shape (what the harness finds):
`function <p>(e,t){let n=new Map(Object.entries(e).map(([a,b])=>[a.toUpperCase(),b])),…;return!!n.get("ANTHROPIC_UNIX_SOCKET")…`.
After a bump, re-run the census (the harness's `census:` lines, plus
`python3 -I scripts/check-predicate-consumers.py <patched tree>`): a new consumer of that predicate is a
new decision to audit.

## Local shapes (not asserted - grep them)

| Assumption | Where | Measured | If it moves |
|---|---|---|---|
| B's site is not the base env builder: `getBaseQueryConfig` memoises `_fetchBaseQueryConfig` for 30 s (`BASE_CONFIG_TTL_MS=3e4`) | `getBaseQueryConfig(e,n){let r=…,i=()=>…;return Hoe(e,(t=>this.baseConfigMemo.get(i(),(()=>(t(),this._fetchBaseQueryConfig…` and `baseConfigMemo=new t.i2t(e.BASE_CONFIG_TTL_MS)` | 19.9903.1 extract: `BASE_CONFIG_TTL_MS=3e4` and the memo still present | nothing to do while B stays in `buildSessionEnv`; moving it back means calling `invalidateBaseConfigCache()` on every config change |
| B's helper only touches network variables: it fills managed proxy/CA env the session lacks and enforces managed `HTTP(S)_PROXY`/`NO_PROXY`; it may write managed-settings `env` values over keys the env already holds, never a name matching its exclusions (`PATH`, `HOME`, `_?CLAUDE_*`, `ANTHROPIC_*`, `BUN_*`, `NODE_*`, `LD_*`, `*PROXY`, `OTEL_*`, …) | export `sf` -> `o5o(e,t)` -> `t3o` (v6.28899.2 names; re-derive) | `cliEnv()` adds only the marker `CDB_CUSTOM_MODELS_SESSION`, which no exclusion touches | if the helper filters or rewrites other keys, the marker could be dropped: sessions are then not routed and a custom model is refused with a visible message; move the splice after the call |
| The forwarder's forward hop needs the managed proxy and CA settings of the session, which upstream writes into the session env, not `process.env` | `netEnv` taken from the last routed session in `spawnEnv()`; `NET_VARS` in `js/custom_models_main.js` | `HTTPS_PROXY`, `HTTP_PROXY`, `ALL_PROXY`, `NO_PROXY`, `NODE_EXTRA_CA_CERTS`, `NODE_USE_SYSTEM_CA`, `CLAUDE_CODE_CERT_STORE` (and lower-case spellings of the proxy variables). Certificates (`caList()`): `CLAUDE_CODE_CERT_STORE` with a valid entry (`bundled`, `system`) gives exactly those; else `NODE_USE_SYSTEM_CA=1` gives bundled plus the system store (the app sets it for Claude Code); else bundled only; `NODE_EXTRA_CA_CERTS` is always added. Not mirrored from Claude Code: its certificate deny lists and expired-certificate filtering. An unreadable system store falls back to the default list with the log line "the system certificate store cannot be read (<error>) - default CAs only" | the forward hop ignores a managed proxy or a corporate CA: Anthropic requests fail behind that proxy only while custom models are on |
| The SSH/WSL remote spawner forwards only `CLAUDE_*`, `ANTHROPIC_*`, `DISABLE_*`, `ENABLE_TOOL_SEARCH` and host-authored keys | the remote env filter | the marker is not forwarded; `CLAUDE_CODE_SUBAGENT_MODEL` / `ANTHROPIC_SMALL_FAST_MODEL` would be, which is why `remoteSpawn()` takes them back | if the filter widens, `remoteSpawn()` still strips everything `cliEnv()` added - nothing to do |
| In subscription mode the app's model validator accepts any id (the blocklist of non-Anthropic names runs in 3P mode only) | the app-side validator behind `setAvailableCodeModels` | author, 2026-09-13 | a session refuses to start on a custom id |

### Provider switches that must mirror upstream's

`PROVIDER_SWITCHES` in `js/custom_models_main.js` is a copy of the switch list of upstream's own-endpoint
predicate, plus `CLAUDE_CODE_USE_GATEWAY`: `CLAUDE_CODE_USE_BEDROCK`, `CLAUDE_CODE_USE_MANTLE`,
`CLAUDE_CODE_USE_ANTHROPIC_AWS`, `CLAUDE_CODE_USE_VERTEX`, `CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD`,
`CLAUDE_CODE_USE_FOUNDRY`, `CLAUDE_CODE_USE_GATEWAY`. Not every `CLAUDE_CODE_USE_*` is a provider
(`CLAUDE_CODE_USE_COWORK_PLUGINS` is not). `optionsForeign()` reads the query() options (`managedSettings`, `settings`, `cwd`) and the project's `.claude/settings.json` and `.claude/settings.local.json` `env` section, besides the app's environment, `~/.claude/settings.json` and 3P mode. `foreignGateway()` also treats `ANTHROPIC_UNIX_SOCKET`,
`CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST`, `_CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL` and an
`ANTHROPIC_BASE_URL` other than `https://api.anthropic.com` as another gateway. After a bump, diff
the `switchedOn` entries of the predicate against that list: a switch missing here means a session
routed through the forwarder while the CLI is already pointed elsewhere.

## claude.ai (remote)

| Assumption | Used for | Observed | If it moves |
|---|---|---|---|
| The page fetches `/edge-api/bootstrap/<org>/app_start` (or the `/api/` spelling) and builds the Code picker from `model_selector_config` | `PATTERNS`, `enrichBootstrap()` | surfaces `ccd` (the menu) and `code` (effort options, available ids, persisted state); entry `{id, name, short_name, section, capabilities, thinking:{type:"effort"\|"effort_and_mode", effort_options, mode_options?}, quick_select?}`; labels localised server-side | no `bootstrap enriched` line after a Code-tab reload with the switch on; `CDB_CUSTOM_MODELS_DEBUG=1` logs every `page GET /…` path and the surfaces of each bootstrap |
| The page persists the pick with `PATCH /api/organizations/<org>/model_selector_state/<surface>`, refused with 400 for an id claude.ai does not know | `selectionOutcome()` answers it locally and remembers the pick in `custom-models/selection.json` | answer shape `{id, model, thinking, thinking_by_model:[{id, thinking}]}` | the picker forgets a custom model when the session ends; the log shows no `selection: … kept locally` line |

## Claude Code CLI (not in this bundle)

| Assumption | Used for | Checked (CLI 2.1.345 unless noted) | If it moves |
|---|---|---|---|
| `ANTHROPIC_UNIX_SOCKET` is honoured for Anthropic API requests: the CLI sends them as plain HTTP over that socket, and the base URL is never resolved (the forwarder sets `http://cm-gateway.invalid`, so a child that uses the variable fails at DNS instead of reaching local port 80) | the transport | measured, with stub servers, on 2.1.340, 2.1.341 and 2.1.345 | no `-> …` line in `logs/custom-models.log` for a custom turn, and the session answers "There's an issue with the selected model" (Anthropic's 404 for our id) |
| `_CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL=1` keeps the first-party request shape behind a non-Anthropic base URL: the same 12 `anthropic-beta` values, headers, body keys and `cache_control` layout as without the forwarder. Without it four betas, four headers, the diagnostics and the cache layout are lost. Upstream sets the same variable for its own settings gateway | the cache hit rate and Claude-model behaviour through the forwarder | measured 2026-12-11 (**re-measure each release**, recipe below) | `<- … usage: cache_read=0` on every turn of a Claude session, or Claude requests that differ from a session without the feature |
| Only `POST /v1/messages` (and `/v1/messages/count_tokens`) go to the base URL; every other CLI request (OAuth, settings, bootstrap, MCP, telemetry) keeps going directly to Anthropic | the forwarder's scope | measured on a stub: only those two paths arrive | the forwarder sees paths it does not know: they are forwarded unchanged to the fixed upstream (`passthrough` lines with `CDB_CUSTOM_MODELS_DEBUG=1`) |
| The CLI assumes a 1M window for an id it does not recognise; `CLAUDE_CODE_MAX_CONTEXT_TOKENS` applies only to ids it does not recognise and that carry no `[1m]` suffix (`claude-sonnet-4-6`, `claude-opus-5-5` are unaffected); one value per CLI process, read at start; the effective window is the value minus 20000, and a value near 20000 blocks every turn | the declared sizes 200k / 128k (`BARE_SIZES`: 200000, 128000), shared by all non-1M custom models (the smallest wins); it also hits a Claude model newer than the CLI knows, in routed sessions | 2.1.341: `assumes a context window of 1m tokens`, `effectiveWindow=980000`; 2.1.345 for the variable | the gauge or the compaction point is wrong for a custom model: a 128k model that is never compacted |
| A provider's "prompt exceeds the context" answer is turned into `prompt is too long: N tokens > M maximum`, the wording the CLI compacts and retries on | `overContext()` / `overContextMessage()` in the forwarder | the CLI's reaction: 2.1.345; Ollama's wording on `/v1/messages`: Ollama 0.40.21 ("the prompt is longer than the context length currently available to the model") | an over-context error that the session shows instead of compacting; `logs/custom-models.log`: `over the context window ->` appears only when the rewrite fired |
| Remote Control refuses any base URL other than api.anthropic.com (the CLI checks the raw base URL; the first-party flag "does not apply to Remote Control") | the documented limit: no Remote Control while custom models are on | measured 2026-12-11, socket and TCP | if the CLI starts accepting a gateway, the limit and the Models page note can be dropped |
| Remote Control refuses any base URL other than api.anthropic.com as of CLI 2.1.345 (release notes 2.1.328 to 2.1.345 do not change it) - re-check on each Claude Code update; when it is lifted, remove the limit sentence from the Models page and the docs. | the Models page limits note | 2.1.345 | as the row above |
| An API error is taken for the user's own Claude login failing ("Authentication failed / Sign in again", `error: "authentication_failed"`, retries) when: its message contains `x-api-key` (case-insensitive; the CLI's `$At()`), or its status is 401 or 403, or a 403 says "api key authentication is disabled", or it says "OAuth token has been revoked" / "OAuth authentication is currently not allowed". The desktop app also treats as a rejected sign-in a result whose text contains `authentication_error`, "invalid authentication credentials", "oauth token has expired", "oauth token revoked" or "api error: 401", and as auth-related prose anything matching `/401\|unauthorized\|authentication\|revoked\|unable to verify organization/i` | the forwarder's answer to a provider's 401 / 403 (`LOGIN_FAILURE_TRIGGERS`, `LOGIN_FAILURE_PROSE`, `keyRefusedText()` in `js/custom_models_gateway.js`): a 400 `invalid_request_error` in our words, no status number, no provider text | readable source of CLI 2.1.293 (the 2.1.345 binary carries the same strings); bundle 19.9903.1 (`index.chunk-CJOu5uYl.js`) | a wrong provider key shows "Sign in again" in the session and the CLI retries: re-read the classifier and extend the list |
| Children of a routed CLI inherit the base URL and socket variables but not the OAuth token (it is scrubbed) | the "programs inside a routed session can reach the forwarder" limit | measured 2026-12-11 | re-check what a child can read; the limit text in `docs/custom-models.md` |
| The CLI loads no external JS: `BUN_OPTIONS`, `bunfig.toml` and `NODE_OPTIONS` are all ignored (binary built with Bun `compile.trim`, since 2.1.339) | why routing lives in the app | bisected: not executed on 2.1.340, 2.1.341, 2.1.345 | if a way to load JS returns, nothing to do: the forwarder does not depend on its absence |
| `/model` and `set_model` accept `^claude-\S+$`; a `[1m]` suffix means a 1M window | the `claude-<id>` aliases, the `context` modes | yes | the picker's choice is refused by the CLI |
| Session turns carry `thinking: {type: "enabled", budget_tokens}` (or `"adaptive"`); light work (WebFetch synthesis, the classifier) carries none | `sanitize()` forwards thinking as asked | yes (2.1.266, re-read 2.1.284) | thinking lost on turns, or forced on cheap calls |
| A model switch is checked with one Messages request of `max_tokens: 1` (`querySource: "model_validation"`), and the switch is cancelled when it fails | `sanitize()` sends `max_tokens` as at least 16 (`MIN_MAX_TOKENS`) | 2.1.295, live switch to OpenRouter's `meta/muse-spark-1.3-contributor` on 2026-10-11 | "Couldn't switch to … HTTP 400" naming `max_output_tokens`, with a `<- … HTTP 400` line in `logs/custom-models.log` for a `stream=false messages=1 tools=0` request |
| Server-side threads ("tether", GrowthBook `tengu_curious_tower`): a request may carry `thread: {type: "create"\|"continue", previous_message_id}` and, on a continue, only the messages after the anchor; a 400 with `error.details.error_code: "thread_unsupported_request"` makes the CLI resend the turn whole and keep that model stateless for the session | the forwarder refuses every routed request that carries `thread` with that code | 2.1.281 | a custom model answers from a truncated conversation; no `thread request … refused` line while the session loses context |
| The web-search sub-request is one request with exactly one `web_search_*` tool, on the small/fast model or on the session's model (GrowthBook `tengu_plum_vx3`) | `webSearch` routing (resolved before the requested model), the no-tool refusal | 2.1.281 | web searches go to Anthropic's default again |
| `CLAUDE_CODE_SUBAGENT_MODEL` and `ANTHROPIC_SMALL_FAST_MODEL` are read verbatim, with no validation | the two app-wide slots (added by `spawnEnv()`) | yes | sub-agents / WebFetch on the CLI's defaults |
| `initialize.agents` definitions take any `--model`-valid id; the Agent tool's own `model` is an enum of tiers | sub-agent types, the announce line's wording | yes | `Agent(subagent_type: <type>)` fails to launch |
| Anthropic refuses a `diagnostics.previous_message_id` it did not mint (not `msg_…`) | `foreignPreviousId()` sends null | yes | the first Anthropic turn after a custom-model turn fails with a 400 naming `previous_message_id` |
| A system text block starting `x-anthropic-billing-header:` carries ` cc_entrypoint=<CLAUDE_CODE_ENTRYPOINT>;`; on an API key the API answers `claude-desktop` with a 400 "credit balance too low" | `nativeBody()` rewrites the entrypoint to `cli`, what the CLI sends when it runs interactively on an API key, on the Anthropic API preset | 2.1.293, live API on 2026-10-08 | every `(native)` request in `logs/custom-models.log` gets that 400 although the key has credit |

### Request size and app-set values (19.9903.1, CLI 2.1.345)

A Code session's own request in the desktop app is 43,000 to 48,000 tokens before any conversation, with 55 tools with one account connector (about 52 without; 16 built into Claude Code, 36 from the app's own servers such as the built-in browser and artifacts). The bare `claude` CLI sends about 12,000 tokens. The app sets `API_TIMEOUT_MS=900000` (15 minutes per request) for Claude Code, and the CLI waits about 186 s for the first byte before its retry; a slow local model that cannot read the request in time ends with "No response from API (waited 3m, then 15m on the retry)". `make` does not rebuild a patch binary when only its embedded `js/` file changed: touch the `.nim` or delete the binary. Three patches embed the changed files: custom models, extra settings, extra settings bridge. The settings bridge (`js/extra_settings_bridge.js`) passes a whitelisted object per call, so every new provider or model field must be added there too (the `noKey` field is one, forwarded only as boolean `true`); a field missing from the whitelist is silently dropped. `scripts/tests/core/test-extra-settings-dom.mjs` has a "bridge-pipeline" section that sends the page's own payloads through the real bridge into the real main handlers.

### How to re-measure the CLI rows

Run the pinned CLI binary (the one the app downloaded; the version is in the bundle's manifest) without
any internet, against a stub server, so that no request can leave the machine:

1. Write a stub that answers `POST /v1/messages` with a minimal valid SSE message and records every
   request's path, headers and JSON body. It listens on a Unix socket, once with TLS (scratch CA) and once plain.
2. Enter a network namespace without internet: `unshare -rn`, so no request can leave the machine.
3. Run `claude -p hi --model claude-test` twice, both inside `unshare -rn`, with a throwaway `HOME`
   and `CLAUDE_CONFIG_DIR` and a dummy `CLAUDE_CODE_OAUTH_TOKEN`, and compare the recorded requests:
   - the baseline (a stock first-party request cannot be observed offline directly): `ANTHROPIC_UNIX_SOCKET`
     set to a stub that speaks TLS with a scratch CA passed through `NODE_EXTRA_CA_CERTS`, and NO
     `ANTHROPIC_BASE_URL`; the CLI then speaks https to api.anthropic.com's name over the socket and
     sends its normal first-party request;
   - the forwarder's shape: `ANTHROPIC_UNIX_SOCKET=<socket>`, `ANTHROPIC_BASE_URL=http://cm-gateway.invalid`,
     `_CLAUDE_CODE_ASSUME_FIRST_PARTY_BASE_URL=1` (plain HTTP stub on the socket).
   Compare the `anthropic-beta` list, header names, body keys and the `cache_control` layout (per-run
   ids differ). Recorded for 2.1.345: identical, 12 betas. Only `/v1/messages` and `count_tokens` may
   arrive at the stub. A control without the flag shows what it removes.
4. Context: set `CLAUDE_CODE_MAX_CONTEXT_TOKENS=128000` and run with an unrecognised id, a `[1m]` id
   and `claude-sonnet-4-6`; read the window the CLI reports (debug output) - only the first must follow
   the variable.
5. Remote Control: starting it in a session that has the forwarder's variables must be refused (the CLI names the base URL).
6. A child of the CLI (`!env` in a session) must show the base URL and socket variables and no OAuth token.

The forwarder itself is covered by `scripts/tests/community/test-custom-models-gateway.mjs` (real HTTP
over a Unix socket against stub servers) and the patch by `test-custom-models-patch.mjs`.

## Log lines -> what moved

In `logs/claude-patches.log` (`[custom-models] …`) unless noted:

| Line | Meaning |
|---|---|
| `debugger attach failed` / `Fetch.enable failed` | the CDP route to the bootstrap is closed (Electron or Chromium change) |
| `bootstrap: not JSON (…) - passing the response through` | the bootstrap is no longer JSON the module can read |
| `bootstrap: <error> - passing the response through` | a CDP command on the paused response failed (`Fetch.getResponseBody` / `Fetch.fulfillRequest`) |
| no `bootstrap enriched: …` after a reload, switch on | the endpoint or the `model_selector_config` shape moved - see the claude.ai table |
| `routing: local forwarder listening … ; Code sessions get <variables>` | expected once after the switch is turned on (or at start): the forwarder runs |
| `routing: not routed - <reason>` / `routing: the local forwarder is not started - another gateway is configured: …` | expected when another gateway is configured; if the reason names a variable the user never set, the provider-switch list or the settings read moved |
| `routing: the local forwarder could not start (…)` / `… stopped (…)` | the socket directory is not usable or the server died; sessions start without it and nothing is listed |
| `the SDK query's transport has no options.env - upstream moved it` | the C and E preconditions hold in the bundle but not at run time; re-audit sub-patches C and E |
| `remote session: custom models left out …` | expected on every SSH/WSL session start (sub-patch D) |
| `logs/custom-models.log`: `refused: … a request on the Messages API could not be read` | the body of a Messages request is not JSON the forwarder can read; the CLI's request format changed |
| `routing: the local forwarder did not start within 3 s` | the start hung; sessions start without it until it does (restart the app) |
| `logs/custom-models.log`: `<- <provider>/<model> aborted by the client after <N.N> s` | expected: the client abandoned a routed request (Esc, or the 15-minute limit) |
| `claude-patches.log`: `[custom-models] config: provider <pid>: model <id> has context "<value>", not one of 200k, 128k, 1m, both …` | a hand-edited context size is not valid; the provider's or default size is used |
| `logs/custom-models.log`: no `gateway listening on …` line after the switch is turned on | the forwarder did not start; read the `routing:` lines above |
| `logs/custom-models.log`: `refused: … is no longer configured` | expected: a session asked for a model that was removed or switched off |
| `logs/custom-models.log`: `thread request (…) … refused, the CLI resends it whole` | expected, once per model per session where the account has threads on |
| `logs/custom-models.log`: `refused: … redirected to …` | a provider redirected off its host; the key was not sent there |
| `logs/custom-models.log`: `<- … usage: input=… cache_read=0 …` on every turn of a session | the prompt cache never hits: something early in the request changes between turns (tools, system prompt, effort) - diff two consecutive requests; for a Claude model check the first-party row above |
