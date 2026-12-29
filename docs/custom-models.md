# Custom models

Use models from other providers in the Code tab, next to Anthropic's. Any endpoint that speaks the Anthropic Messages API works: DeepSeek, Kimi, GLM, MiniMax, Qwen, OpenRouter, Opper, TrustedRouter, MartLLM, OpenCode Go, OpenCode Console (Zen), a local model server such as [Ollama](cookbook/ollama.md), a gateway such as LiteLLM, or Anthropic's own API on your API credit. A session on a custom model talks to that provider with your key (a local server needs none). Everything else stays on your subscription.

This is not [third-party inference](third-party-inference.md), which replaces the subscription with a single gateway. Here the login, the Chat tab and the Claude models stay as they are. To run Chat and Cowork on your own models, third-party inference is the route; for a local model see [Chat, Cowork and Code on Ollama](cookbook/ollama.md#chat-cowork-and-code-on-ollama-3p-mode).

![The Code tab's model picker, custom models listed after the Claude models](custom-models/picker.png)

## Setup

1. Open **Settings → Extra → Models** and click **Add a provider**. Pick a preset, or enter an id and the provider's base URL yourself, paste the API key and save. A server that needs no key is added with the **Ollama (local)** preset, or with **This endpoint needs no API key** ticked: see [Providers without a key](#providers-without-a-key).
2. On the provider's card, click **Fetch models** and tick the models you want, or click **Add a model** and type an id.
3. Turn on the **Custom models** switch at the top of the page.
4. Click **Reload the Code tab**. The new models appear in the picker after the Claude models. After turning the switch off, the picker keeps listing them until you click **Reload the Code tab** (or reload the view).

**test** on a provider card sends a minimal request with the stored key, so a wrong URL or key shows up there rather than in a session. For a provider that needs no key or runs on this computer, a test that succeeded also asks Ollama's `/api/ps` (no key sent) which context the tested model runs with and adds it to the line, for example "Provider ollama answered (qwen3-coder, HTTP 200). Ollama runs it with a context of 131,072 tokens." At 48,000 tokens or less the line is a warning: a Code session's own request is about 47,000 tokens, so raise the context in Ollama (`OLLAMA_CONTEXT_LENGTH=64000` or more, or a model copy made with `PARAMETER num_ctx`); below the model's declared size here it warns that a long session reaches Ollama's limit before the app compacts. When part of the model runs on the CPU the line says how much. A server that is not Ollama leaves the line as it was.

![Settings → Extra → Models: a provider with one model, the switch at the top, and the web search and small / fast model settings below](extra/models.png)

The feature is off by default. When it is off, the forwarder is not started, the picker lists nothing extra and every new session behaves exactly as Anthropic ships it.

Requirements and limits are listed under [Limits](#limits). The one to know first: a Code session has either custom models or Remote Control, never both. Claude Code refuses Remote Control in a session that does not talk to api.anthropic.com directly. Which side a session gets, and how to switch it, is described under [Remote Control](#remote-control).

## Using custom models from Claude

Pick a custom model in the Code tab like any other. Claude can also use them by itself:

- **Sub-agents.** Every model is also a sub-agent type, named after the model (`DeepSeek Flash` becomes `deepseek-flash`). Claude launches it with `Agent(subagent_type: "deepseek-flash")`.
- **Workflows.** `agent(prompt, {agentType: "deepseek-flash"})`, or `agent(prompt, {model: "claude-deepseek-flash[1m]"})` to name the model directly.
- **System prompt.** Every new session gets one line listing the custom models, their sub-agent types and how to launch them. **Tell Claude about custom models** turns it off.

The Agent tool's own `model` parameter only accepts Anthropic tiers, so Claude reaches a custom model through its sub-agent type.

Three app-wide settings on the Models page send more work to custom models:

| Setting | What runs on it |
|---|---|
| Web search model | The separate request the CLI makes for every web search. Default: a small Anthropic model. |
| Small / fast model | The CLI's light background work: WebFetch's page summary and the classifier that runs during a turn. Default: the CLI's own small model. |
| Default sub-agent model | Sub-agents that name no model: the built-in `general-purpose` and `Plan` types, a workflow `agent()` without a model. `Explore` always keeps the session's model. Default: the session's model. |

Each can also point at another Claude model.

## Reference

### Configuration

The Models page writes providers and models to `claude-desktop-extra.json` in the profile directory (`~/.config/Claude`, or `~/.config/Claude-<name>` for a [profile](profiles.md)), and the keys to `custom-models/secrets.json` (mode 0600, in a 0700 directory). A key is never shown again once saved. The same directory holds `aliases.json`, which remembers every custom model name that was ever listed (names only, no keys), so a model you remove stays refused instead of being sent to Anthropic. A `routes.json` or `preload.js` left in that directory by an older release is deleted at start.

The Models page can be used in [3P mode](third-party-inference.md) (a managed or gateway deployment) too, and the routing files land in the 3P profile, but custom models reach the Code tab's picker only with a claude.ai login: in 3P the picker is the gateway's own model list (`inferenceModels`), and the app's non-Anthropic model-id filter applies there (see [Allow non-Anthropic models](cookbook/opper-gateway.md)). To use another provider's models in 3P, list them in the gateway configuration instead.

The same settings can be written by hand under `customModels` in `claude-desktop-extra.jsonc`. A provider defined there shows as locked on the page, and `enabled` set there locks the switch. Both files are read together: providers come from both, and a `.jsonc` provider wins over a `.json` one with the same id.

```jsonc
"customModels": {
  "enabled": true,
  "webSearch": "deepseek-flash",       // model id, claude-<id>, or an Anthropic id
  "smallFastModel": "deepseek-flash",  // same
  "subagentModel": "deepseek-flash",   // same, custom models only
  "announce": true,                    // the system-prompt line (default: true)
  "preferRemoteControl": false,        // new sessions on a Claude model start without custom models when the app's "Remote Control on by default" is on (default: false)
  "surfaces": ["ccd", "code"],         // the pickers that list them (default: the Code tab's two)
  "providers": [
    {
      "id": "deepseek",
      "baseUrl": "https://api.deepseek.com/anthropic",
      "apiKeyFile": "~/.config/deepseek.key", // or apiKey, or apiKeyEnv: "DEEPSEEK_API_KEY"
      "preset": "deepseek",
      "modelsUrl": "https://api.deepseek.com/v1/models", // optional, used by Fetch models
      "effort": ["low", "high", "max"],  // effort levels the API accepts (default: all five)
      "context": "1m",                   // "1m", "both", "200k" or "128k" (default: "1m")
      "noKey": true,                     // optional, the endpoint needs no API key (a local server); only the boolean true counts
      "headers": { "x-extra": "1" },     // optional, added to every request
      "extraBody": { "provider": { "usage": "byok" } }, // optional, fields added to every request body
      "userAgent": "MyAgent/1.0",        // optional, the User-Agent of every request to it
      "sessionHeader": "x-opencode-session", // optional, sends the conversation UUID on every /v1/messages request
      "stripBillingHeader": true,        // optional, leaves out the CLI's billing line (not on Anthropic's API)
      "effortMap": { "xhigh": "high" },  // optional, renames a level for this API
      "models": [
        {
          "id": "deepseek-flash",        // the provider's model id
          "name": "DeepSeek Flash",      // picker label (default: the id)
          "description": "V4.1 Flash",   // picker subtitle
          "badge": "beta",               // optional badge next to the name
          "context": "1m",               // default: the provider's
          "vision": true,                // false: images are replaced by a placeholder line
          "thinking": true,              // false: no effort menu, thinking always off
          "webSearch": true,             // false: the API cannot run Anthropic's web_search tool
          "effortDefault": "max",        // the level preselected in the picker
          "agent": { "name": "deepseek-flash", "description": "...", "prompt": "..." } // or false
        }
      ]
    }
  ]
}
```

A key kept in its own file stays out of the config:

```bash
install -m 600 /dev/null ~/.config/deepseek.key && $EDITOR ~/.config/deepseek.key
```

### Model ids

The CLI only switches a session to an id that starts with `claude-`, so every custom model is listed as `claude-<id>`: `deepseek-flash` becomes `claude-deepseek-flash`. The provider still receives its own id.

Two cases add the provider's id:

- **Claude models on another provider.** `claude-opus-5-5` on Anthropic's API is listed as `claude-anthropic-opus-5-5`. Under its own id it would take over the picker's Opus 5.5 entry, and those sessions would leave the subscription.
- **The same model on two providers.** Both copies are listed as `claude-<provider>-<model>` (`claude-deepseek-deepseek-chat`, `claude-openrouter-deepseek-chat`), and each one goes to its own provider. The settings that named the model follow the rename.

Two models whose ids differ only by upper or lower case, or by a `[...]` suffix, cannot both be configured: the form refuses the second, and a hand-edited file keeps the first.

### Context window

The CLI reads a model's context window from its id: the `[1m]` suffix means 1M, and an id it does not know is assumed to be 1M as well. The window sets the context gauge and the point where a session compacts. A model whose real window is smaller must therefore be declared smaller, or the provider refuses the prompt before the session compacts.

| `context` | Listed as | Picker shows |
|---|---|---|
| `"1m"` (default) | `claude-<id>[1m]`, under its plain name | one entry |
| `"200k"` or `"128k"` | `claude-<id>` | one entry |
| `"both"` | both ids: the bare id at 200k and a 1M twin | `<name>` (200k) and `<name> 1M` |

A provider's size comes from its preset or from the config file; the provider form has no context choice. The model form has the context list and inherits the provider's value unless you pick another.

A declared size (200k, 128k) says how much the model can really hold. The CLI accepts only one such size for all custom models that are not listed as 1M, so the smallest declared size among your enabled models applies to all of them in a session. Claude models keep their own windows. Under the context list the model form says: "In a session, the smallest size among the custom models that are not listed as 1M is used for all of them.", followed by "Now: 128k." (or the size in use). A model's line on its card reads "128k context" or "200k context". If the session's environment already sets `CLAUDE_CODE_MAX_CONTEXT_TOKENS` (your own setting), the app leaves it alone.

If a provider answers that the prompt exceeds its context, the app reports it to Claude Code as "prompt is too long", which makes Claude Code compact the conversation and retry. The app does this only when it can tell that the prompt is larger than the size declared for the model. If a provider's real context is smaller than the declared size (Ollama running with less than the 128k declared in the app), the provider's own error reaches the session; give the provider the context you declared. A model whose provider states less than 128k is still declared 128k, the smallest size; its real limit then shows as the provider's error.

**Fetch models** sets the window of each model from the provider's list when it gives one (OpenRouter, TrustedRouter and MartLLM do; catalogs exposing `limit.context`, `modalities.input`, or `capabilities.reasoning`, such as OpenCode Go and OpenCode Console, also populate context window, vision, and thinking defaults; `architecture.input_modalities`, which OpenRouter and TrustedRouter list, turns vision off for a model that takes no images) and maps a stated context length to the largest size at or below it (1M, 200k, else 128k); when the provider states none, the provider's default applies. For a provider on the **Anthropic-compatible gateway** preset, or on no preset, whose list does not give it, Fetch models also asks the host's `/v1/model/info`, which a LiteLLM proxy and gateways built on one serve: `max_input_tokens` sets the window, `supports_vision` or `supports_reasoning` set to false turn the model's vision or thinking off, and a model whose `mode` is not `chat` or `responses` (an embedding, speech or transcription model) is left out of the checklist, with a note naming it. A field it does not state keeps the default, and a host without that endpoint changes nothing.

A model with `"vision": false` (**Images** unticked in its form) gets a placeholder line in place of each image. If a provider refuses an image (the model takes none, or the image is broken or too large), the forwarder repeats that request with the placeholder. This is never remembered, so a model that takes no images refuses every first try; untick **Images** for it to stop that. On TrustedRouter only the Claude models take image blocks. A provider with the **TrustedRouter** preset (`"preset": "trustedrouter"`) and its base URL therefore has every other model marked as taking none by **Fetch models**, and that is the default there for a model that does not state `vision`. **Images** ticked in the form, or `"vision": true` in the file, overrides it.

### Providers without a key

A local model server such as Ollama needs no API key. Tick **This endpoint needs no API key** in the provider's form (the **Ollama (local)** preset does it for you), and requests to that provider carry no key header. The card then shows "API key: not needed".

- The box is an explicit statement: in the config file only the boolean `"noKey": true` counts. A provider that has neither a key nor this box is still refused, so a lost key file never turns into requests without a key.
- A key that is stored, or typed next to the box, is still sent. In a hand-edited file a key shorter than 8 characters on a keyless provider counts as no key (not sent); on a keyed provider it is refused, also by the Settings actions. The key field then reads "none needed - type one only if the endpoint wants it".
- When the base URL is not on this computer (`localhost`, 127.0.0.0/8 and `[::1]` count as this computer), the Models page shows the warning "This endpoint is not on this computer: requests to it go out without a key."
- Moving the base URL to another host without restating the box clears it, like the key, and the page says "its base URL moved to another host, so "needs no API key" was cleared".

The **Ollama (local)** preset uses the base URL `http://localhost:11434` (no `/v1`), fetches the model list from Ollama, declares a 128k context and leaves the key field reading "none needed - type one only if the endpoint wants it". Step by step, with the settings Ollama needs: [Local models with Ollama](cookbook/ollama.md).

### Web search and WebFetch

When a session searches the web, the CLI sends a separate request carrying only Anthropic's server-side `web_search` tool. That request goes to a small Anthropic model, or to the session's model, depending on a server-side setting.

- **Web search model** sends these requests to the model of your choice: a custom model, or another Claude model. It applies at once, open sessions included. The custom model's endpoint has to run Anthropic's `web_search` tool; DeepSeek's and OpenRouter's do (checked in September 2026).
- Left unset, a search goes to the small/fast model or to the session's model. If that is a custom model marked `"webSearch": false`, the search is refused with that reason, and the Models page warns about it. Set a web search model to fix it.
- `"webSearch": false` on a model removes the `web_search` tool from its requests and leaves it out of the web search choices. Claude can still search from that model's sessions, as long as a web search model is set: the search runs there.

WebFetch reads the page itself, then has the **small/fast model** summarise it against the prompt. Pointing the small/fast model at a custom model moves that work, and the turn classifier, off the subscription.

### Effort and thinking

The picker's effort menu shows the levels the provider accepts. A preset knows them (DeepSeek accepts `low`, `high` and `max`), and **detect** in the provider form asks the API with one small request per level. A level the provider lacks is sent as the next one up. With the default five levels, `medium` and `xhigh` go out as `high` and `max`, which is DeepSeek's convention.

Thinking follows the CLI: it is on for a session's turns and off for its light work (which always omits both thinking and effort). The budget is capped at 16,000 tokens, and effort is only sent with thinking - except on adaptive Claude models (Opus/Sonnet 4.6+, Haiku 5+, Fable 5+, Mythos) behind a compatible endpoint, which receive `thinking: { type: "adaptive" }` and unmapped effort (`low..max`, capping `xhigh -> max` on 4.6 / Mythos preview) rather than `budget_tokens`. Always-thinking models that reject `{ type: "disabled" }` (Fable 5+, Mythos 5+, Haiku 5+, Opus/Sonnet 5.5+) omit `thinking` when turned off so low effort still works without a 400, while 4.6..5.0 keep `{ type: "disabled" }`; **detect** probes all adaptive Claude models with `{ type: "adaptive" }`.

Providers differ in the form of thinking they take, so the forwarder has three: a thinking token budget with the effort (the default), adaptive thinking with the effort, and the effort alone without a thinking field. When a provider refuses one for a model, the next one is tried. A refused effort level is dropped on its own, and thinking stays. A model with thinking off is sent `{ type: "disabled" }`, or no thinking field when the provider refuses that. **detect** goes through the same three forms for each level (for the adaptive Claude models, only their own form), but asks without tools: a model that takes reasoning only without tools can show levels that its sessions then run without.

### When a provider refuses a request

The forwarder knows no list of models. It reads what a refusal is about (the upstream's own text where a router only says "Provider returned error") - effort, thinking, the output limit, the number of tools, images, tool ids, tool schemas, cache markers - and changes that one thing in the request:

- **One step at a time.** Each step is taken only if the refusal names its topic and the step changes something in the request. The steps are: without the effort, without the thinking blocks of the history, with the stated output or tool limit, with images replaced, with a forced tool alone or without thinking, with other tool ids, with stricter tool schemas, without cache markers, and the next form of thinking.
- **Undone when it does not help.** If the same refusal comes back, the step is taken back and the next one is tried. If none helps, the session gets the provider's error.
- **Remembered after two requests.** A correction is remembered for a model after it was needed, and cured the same way, on two requests, one after the other (a limit: with the same number both times). Corrections about one request's content or history are never remembered: thinking blocks left out, replaced images, marked tool ids, a cache marker refused for a count or a length, thinking or effort refused next to a sampling parameter such as `temperature` or the size of `max_tokens`, and a form of thinking refused for the messages before it. A request that goes through without the correction clears it before the second one. When a request needed several, one counts once the provider has moved on to another subject or accepted the request; thinking and effort are one subject. So a new model can take a few refused calls on its first two requests, or on four when it minds both a form of thinking and the effort. Thinking and effort are kept separately for requests with and without tools, an effort only for the level that was refused. All of it lasts until the configuration changes or the app restarts.

`logs/custom-models.log` has one line for each step (`400 from <provider> for <model> -> retry with adaptive thinking: <the refusal>`) and one for each thing that is kept (`thinking mode for <provider>/<model>: adaptive (with tools), kept until the routes change`).

### What reaches the provider

The request is reduced to what Anthropic-compatible APIs document: the model, `max_tokens`, sampling, `system` text, messages (text, images, tool use and results, thinking, web search), tools and `tool_choice`, thinking and effort. Cache markers (`cache_control`) are passed on for Claude models only (Opus, Sonnet, Haiku, Fable, Mythos and older ones, by their id), so a long conversation is billed at the cache-read price there; for every other model they are dropped. A provider that refuses them gets the request again without. Beta headers, MCP toolsets and non-text documents are dropped. The provider gets `x-api-key` (nothing, for a provider set to need no key) and never the subscription's login.

Some differences between providers and Anthropic are handled locally:

- A history with thinking blocks signed by Claude is resent without them when the provider refuses it. That belongs to the conversation and is never remembered for the model. Encrypted reasoning (`redacted_thinking`) goes back only to the router that made it (blocks marked `openrouter.reasoning:` to `openrouter.ai`), so OpenRouter's OpenAI, Grok and Gemini models do not have to reason again on every turn; Anthropic's is dropped.
- `max_tokens` is sent as at least 16. The CLI checks a model it switches to with `max_tokens: 1`, and some upstreams refuse fewer than 16 output tokens (OpenRouter's `meta/muse-spark`), which cancelled the switch. The provider's **test** button sends 16 for the same reason.
- When the account has server-side threads on, the CLI may send only the end of a conversation. Such a request is refused locally with the error that makes the CLI resend the whole turn.
- A provider's 401 or 403 reaches the CLI as a 400 in the app's own words: "claude-desktop-extra custom models: the key stored for provider "<id>" was rejected by that provider (an access-denied answer) - replace it in Settings > Extra > Models. The provider's answer is in logs/custom-models.log." For a provider set to need no key it reads "claude-desktop-extra custom models: provider "<id>" refused the request (an access-denied answer) - it is set to need no key; check in Settings > Extra > Models whether it needs one. The provider's answer is in logs/custom-models.log." The provider's own text goes only to `logs/custom-models.log`: quoted to the CLI, words such as `x-api-key` or `authentication_error` make it report the user's Claude sign-in as failed ("Sign in again") and retry. A provider error of another status whose text contains such words is reworded the same way. A native provider's 401 or 403 on `count_tokens` is answered with the local estimate, and that provider is not asked for `count_tokens` again for 60 seconds (or until its key changes).
- A prompt that alone is over the model's context is reported to Claude Code as "prompt is too long". When only the prompt plus `max_tokens` is over it, Claude Code gets Anthropic's wording for that and repeats the request with a smaller `max_tokens`.
- The results of parallel tool calls are sent in the order of the calls. Some models match them by position and mixed them up otherwise.
- Tool ids go back to the provider as they are. When a model refuses one (Claude and OpenAI models do, for an id of another model that is over 64 characters or has characters other than letters, digits, `_` and `-`), the request is repeated with short ids in their place, the same for the call and its result. A Gemini model always gets the ids with its own thought signature back unchanged. When Gemini refuses a conversation that another model started ("Invalid thought signature."), the request is repeated with that model's tool ids marked to skip the check. Some Gemini models (3.6 Flash, 3 Flash Preview) refuse tool conversations even then.
- A 403 whose text refuses a parameter, field or argument ("parameter 'thinking' is not allowed") is treated as if it were a 400, not as a rejected key. Claude Code sees only the parameter's name.
- A model that refuses a forced tool while it thinks (Kimi) gets such requests with that tool alone and the choice "any", which keeps its thinking; if it refuses that too, with thinking off. Its other requests stay as they are.
- When a model takes fewer tools than the session has and its refusal states the number, the list is cut to that number: tools already used in the conversation and Claude Code's own come first, then the MCP servers' tools in their order. `logs/custom-models.log` says how many were left out; with fewer MCP servers nothing is.
- `count_tokens` is estimated locally, since compatible APIs do not serve it.
- A stream that sends a reasoning model's thinking as `thinking_delta` inside a block opened as `text` (GLM 5.3 on TensorX, a LiteLLM-based gateway, does) is re-blocked: each run of thinking or text gets its own block of that kind. Claude Code refuses the mixed stream ("Stream event unreadable") and resends the whole turn without streaming, so without this the turn is paid twice and its reasoning is lost from the stream. A thinking or text block that a provider never closes is closed before the next one starts, so Claude Code keeps the thinking. A stream without either defect is passed on event for event (line ends `\r\n` become `\n`).
- Regex spellings in tool schemas that some validators refuse (`\0`, `[\b]`, `[^]`) are rewritten to equivalent forms. DeepSeek refused every request carrying Claude Code's `Artifact` tool otherwise. An array without `items` gets an empty one, and an `enum` without a type gets the type of its values. When a provider still refuses a schema, the request is repeated with stricter ones. The first level changes the structure: type lists become `anyOf`, the limits on the size of a collection (`maxItems`, `minItems`, `uniqueItems`, `maxProperties`, `minProperties`) and any keyword the refusal names are left out, and there is no `anyOf`, `oneOf` or `allOf` at the top level; the properties of those alternatives move up, one sentence in the tool's description says which fields each alternative requires, and an alternative that cannot be followed is left out. If that is not enough, the second level also writes `enum` values as text and `oneOf` as `anyOf`, and leaves out every other keyword a validator might not know (`pattern`, `format`, `additionalProperties`, `not`, `default` and others). The rewrite aims to allow at least what the original allowed; the exceptions are number `enum` values written as text, and fields of alternatives, which keep their form in all of them. A union that another part of the schema refers to stays as it is, with a line in `logs/custom-models.log`.

What identifies the client, and what else goes with the requests, can be set per provider, in its form or in the file. A provider with extra headers (from the file or its preset) or extra body fields shows their names on its card, never the values: "Also sent to this provider: header X-Title with every request; body field provider with every model request."

- **User-Agent.** Empty, the requests to a provider (from a session, and fetch models, test and detect in Settings) carry `node`, what the local forwarder and the app send by default, and on Anthropic's API the CLI's own (`claude-cli/<version> (external, claude-desktop, …)`). With `userAgent` set, every request to that provider carries it instead, over a `user-agent` in `headers`. Printable ASCII, 300 characters at most.
- **Session header.** Empty/off by default. When set to a valid header name (100 characters at most; reserved auth, framing, and prototype keys are refused), `/v1/messages` requests carry a stable per-conversation UUID under that header - derived from Claude Code's session ID across turns, retries, sub-agents, sidecars, and `--resume` - while Settings probes (`test`, `detect`) send a fresh UUID. The **OpenCode Go** and **OpenCode Console (Zen)** presets prefill `sessionHeader: "x-opencode-session"`, `userAgent: "claude-desktop-extra/1.0"`, and `stripBillingHeader: true`.
- **Preset headers.** The **TrustedRouter** preset sends `X-Title: claude-desktop-extra` with every request to `api.trustedrouter.com`, so TrustedRouter can see which app they come from. `headers` in the file replaces it (`"headers": {}` sends none). No other preset adds a header of this kind.
- **Extra body fields.** `extraBody` in the file is an object whose fields are added to the body of every `/v1/messages` request to the provider, from a session and from **test** and **detect** in Settings. It never replaces a field the request carries. These fields are reserved and left out, with a line in `logs/claude-patches.log`: `model`, `messages`, `system`, `tools`, `tool_choice`, `max_tokens`, `stream`, `temperature`, `top_p`, `stop_sequences`, `thinking`, `output_config`, `metadata`, `context_management`, `diagnostics` and `thread`. The object is limited to 4096 bytes; over that, none of it is sent. A field name over 64 characters is left out too. It can only be set in the file and is not used on Anthropic's API. Like custom headers, it is dropped when the provider's base URL is changed to another host in Settings. Typical use is a router's `provider` object (TrustedRouter and OpenRouter): which upstream may serve the request or zero data retention (`{ "provider": { "zdr": true } }`), and on TrustedRouter your own upstream key (`{ "provider": { "usage": "byok" } }`). Worked example: [TrustedRouter](cookbook/trustedrouter.md).
- **The billing line.** Claude Code starts the system prompt with a block for Anthropic's billing (`x-anthropic-billing-header: cc_version=…; cc_entrypoint=claude-desktop; …`). `stripBillingHeader` leaves that block out of requests to the provider; the rest of the system prompt, which tells the model it runs in Claude Code, is unchanged. Not offered for Anthropic's API, which uses the line.

**Anthropic's API** (the **Anthropic API** preset) is the exception: the CLI's request goes through unchanged, prompt caching and betas included, with your API key in place of the subscription's login. One line is changed: the attribution block at the top of the system prompt says `cc_entrypoint=cli` instead of `cc_entrypoint=claude-desktop`, because the API refuses `claude-desktop` on an API key. `cli` is what Claude Code itself sends when it runs interactively on an API key. Requests are billed to your API account at its normal rates.

### The local forwarder

While **Custom models** is on and at least one provider is usable, the app runs a small forwarder inside its own process. Local Code sessions send their model requests to it, and it decides per request:

- A request for a custom model goes to that model's provider, with the provider's key.
- Every other request goes on to Anthropic unchanged, with your login. The forwarder passes the login along and never stores or logs it, and a provider never receives it. It always forwards to `https://api.anthropic.com`, never to an address taken from a request.
- A custom model name never reaches Anthropic. Two different refusals apply:
  - A session that is not routed (SSH, WSL, Cowork, a session started before the forwarder was ready, another gateway configured, or custom models switched off while a saved session still names a custom model) fails to start or to switch model with "The custom model <name> cannot run in this session: <reason>. Start a new session, or switch this one to another model." Switched off, the reason reads "custom models are switched off. Turn them on in Settings -> Extra -> Models, or switch this session to another model." That applies when providers or a history of custom model names exist; an installation that never configured the feature is untouched. This is logged in `claude-patches.log`.
  - A routed session that asks for a model that was removed, or after custom models were switched off, gets the forwarder's own answer: "<id> is no longer configured (removed, or custom models turned off in Settings > Extra) - pick another model", with a `refused:` line in `custom-models.log`. If the app has lost its list of removed models, an unknown model is refused with "<id> is neither a configured custom model nor a Claude model (the app lost its list of removed models) - pick another model". A request on the Messages API whose body cannot be read as JSON is refused with "claude-desktop-extra custom models: a request on the Messages API could not be read".

On Linux the forwarder listens on a Unix socket that only your user can open (mode 0600, in a 0700 directory). The directory is `$XDG_RUNTIME_DIR/claude-desktop-extra` (with the profile suffix for a named [profile](profiles.md)) when that variable is set, else a directory under the profile's data directory. No network port is opened. (The Windows build of the downstream project uses a loopback port with a per-launch secret instead of a Unix socket.)

With the switch off, the forwarder is not started and new sessions are exactly as upstream. If it was running when you turned the switch off, it keeps serving the sessions that were already open until the app quits: their requests for Claude models keep working, and their custom models are refused.

The Models page shows a status line next to the switch ("On - 1 model from 1 provider in the Code picker"; while the forwarder starts "On - <what>; they are listed once the local forwarder has started"; when it cannot run "On, but not listed right now - <what> configured; the note below says why"), and the Community Features row reads "on - <what>", "on - <what> (listed once the local forwarder has started)" or "on, but not listed right now - <what> (<reason>)". Below it: While the forwarder runs: "While Custom models is on, the Code tab's requests pass through a local forwarder inside this app: requests for these models go to their providers, every other request goes on to Anthropic unchanged." While it starts: "The local forwarder for these models is starting." When it cannot run: "These models are not listed right now: <reason>." A footer adds "Routing changes (a key, a model, a provider) reach open sessions at once." Under the switch is a second one, **Prefer Remote Control in new sessions** (off by default; see [Remote Control](#remote-control)). Under the switch, whatever its state, the page lists the limits: "Custom models run in local Code sessions on this computer only - not in Chat, SSH, WSL or Cowork sessions. To run Chat and Cowork on your own models, use third-party inference (Extra -> Deployment); it replaces the claude.ai login for this profile." / "A Code session has either custom models or Remote Control. Turning Remote Control on in a session on a Claude model restarts it without custom models; its background shell commands stop. A session on a custom model cannot turn it on." / "Programs started inside a Code session (shell commands, hooks, MCP servers) can reach the local forwarder and use these providers." / "Custom models that are not listed as 1M share one context size per session: the smallest one declared."

If another gateway is configured, no forwarder is started and no custom model is listed; the reason ends with how to remove it, for example `remove it from the "env" section of that file to use custom models`, `in the app's environment - unset it before starting the app to use custom models`, or "the app runs in third-party mode (a managed inference provider) - custom models are not available there". That covers a base URL or a `CLAUDE_CODE_USE_*` variable in the app's environment, in the `env` section of `~/.claude/settings.json`, of the project's `.claude/settings.json` or `.claude/settings.local.json`, in managed settings or in the session's settings, a managed provider, and [3P mode](third-party-inference.md). The reason on the page names the source; for a settings file it says to remove the entry from the "env" section of that file.

### Changes to Anthropic traffic

Besides routing custom-model sessions, the feature changes a few things locally:

- The `/api/bootstrap` response gets the custom picker entries.
- Choosing a custom model in the picker is saved locally: claude.ai refuses a model id it does not know.
- After a turn answered by a custom model, `diagnostics.previous_message_id` is sent to Anthropic as null when it holds the other provider's message id, which Anthropic would refuse.
- When a conversation holds tool ids of another model that Anthropic would refuse (characters other than letters, digits, `_` and `-`), those ids are replaced, the same for the call and its result. A request without such an id is not touched.
- When the web search model is a Claude model, the web-search request is sent with that model.

Requests for Claude models are otherwise passed on unchanged by the forwarder.

### What applies live

Keys, models, providers, the web search model and the switch apply to open sessions on their next request. The picker updates when the Code tab reloads. The Code tab also refreshes its model list by itself after about ten minutes.

The sub-agent types, the default sub-agent model, the small/fast model and the system-prompt line are given to a session when it opens, and it keeps them until it ends. A session opened while the feature was off needs reopening.

A session still on a model that was removed, or switched off, is refused with one of the messages in [The local forwarder](#the-local-forwarder), naming the model. A model slot (the sub-agent model or the small/fast model) that points to a model you later remove is refused for the rest of that session; a removed model is never used as the web search model or the small/fast model.

### API keys

A key only ever goes to the host of the base URL it was saved for. Changing a provider's base URL to another host drops its stored key, custom headers and extra body fields: enter the key again, and add the other two again in the file (its User-Agent and billing-line setting are not credentials and stay), a model list must be on the same host (TrustedRouter's and MartLLM's are public and read without the key), and redirects to another host are not followed. The settings page never receives a key, and the logs never print one.

### How it works

The patch, [`add_feature_custom_models.nim`](../patches/community/add_feature_custom_models.nim), adds these things:

- **Picker.** The Code tab builds its model menu from claude.ai's `/api/bootstrap` response. `js/custom_models_main.js` intercepts that response through the Chrome DevTools Protocol and appends the custom models, in the same shape as Anthropic's entries. Anthropic's own list is left as the server sent it.
- **Routing.** `js/custom_models_gateway.js` is the [local forwarder](#the-local-forwarder). A local Code session's Claude Code CLI is started with three extra environment variables that point its Messages API requests at the forwarder's socket. They are added to the CLI's own copy of its environment, after the app has decided how that session connects to Claude, so the app treats the session as an ordinary one. Whether a session gets them is decided each time its Claude Code starts: a session for which [Remote Control](#remote-control) is wanted starts without them (and without custom models), and an app restart, a reopened session or a model restart decides again.
- **Sub-agents.** The sub-agent types and the system-prompt line are added to the `initialize` request the app sends each new session.
- **A guard.** A custom model can only be the model of a session that is routed. A switch to a custom model in a session that is not routed is refused; in a session that runs without custom models for Remote Control the refusal names Remote Control.
- **Remote Control.** The route decision at every session start, and the restart when Remote Control is turned on in a running session (see [Remote Control](#remote-control)).

SSH and WSL sessions start without any of this, since their CLI runs on another host.

### Remote Control

Claude Code refuses Remote Control in a session that does not talk to api.anthropic.com directly. That is Claude Code's rule, and a session with custom models talks to the forwarder. So a Code session has either custom models or Remote Control, decided when its Claude Code starts. First match wins:

1. A session that starts on a custom model keeps custom models. Remote Control cannot be turned on in it.
2. A session started for Remote Control from the phone or claude.ai, or whose user asked for Remote Control (the toggle, the choice at the start, or it was on when the session was last open), runs without custom models.
3. With **Prefer Remote Control in new sessions** on and the app's own "Remote Control on by default" setting on, new sessions on a Claude model start without custom models. Scheduled tasks are left as they are, as upstream does not connect them by default either.
4. Every other session runs with custom models, including scheduled tasks and prewarmed spare processes (which have no session yet).

The decision is taken each time a session's Claude Code starts, so an open session on a Claude model follows a changed switch the next time its Claude Code starts.

**Prefer Remote Control in new sessions** is off by default (config key `preferRemoteControl`, lockable in `claude-desktop-extra.jsonc` like the other options). Its caption on the page: "A Code session has either custom models or Remote Control. With this on and the app's own \"Remote Control on by default\" setting, new sessions on a Claude model start without custom models, so that Remote Control can connect. Sessions you start on a custom model keep custom models." The app's own resolver can still decline Remote Control for such a session (an excluded folder, a project that has it off, a ban, signed out). With it off, the app's "Remote Control on by default" setting changes nothing for sessions with custom models.

**Turning Remote Control on in a running session** (the toggle, `/remote-control`, or a remote client attaching):

- On a Claude model, the session restarts without custom models, then Remote Control connects. The conversation is kept; the session's background shell commands stop (the app's usual restart behavior). During a running turn this happens when the turn has ended. The transcript says what happened: after the restart, "Remote Control is on. This session was restarted without custom models: custom models and custom sub-agents are not available in it while Remote Control is on. Background shell commands of this session were stopped."; while a turn runs, a caption line "Remote Control turns on when this turn has ended. The session then restarts without custom models." The switch is checked at every result of the session's turn, however the turn ends (finished, stopped or failed). Until then the toggle shows Remote Control as connecting (on position, dimmed, with a spinner); the page does not act on clicks in that state, so the wait cannot be cancelled from the toggle: turn Remote Control off afterwards. An "off" that reaches the app another way (organization policy, sign-out, the session's own tool, a remote client) cancels the wait at once, and so does the session's Claude Code ending or starting again. Typing `/remote-control` again while it waits is a fresh attempt.
- On a custom model, nothing is restarted. The session shows a notice that names the model and says to switch to a Claude model and turn Remote Control on again.
- If the restart does not work, or takes longer than 60 s (the app's own bound for a Remote Control request to Claude Code), Remote Control stays off and the transcript says "Remote Control could not be turned on: this session could not be restarted without custom models (<reason>). Start a new session and turn Remote Control on there." The wish is taken back and the session keeps custom models. A new toggle tries once more.

A session that starts without custom models because Remote Control was asked for in it, or because it was started from the phone or claude.ai, says so once per app run at its first turn's end: "This session runs without custom models so that Remote Control can connect. Custom models and custom sub-agents are not available in it while Remote Control is on for this session." Sessions that start this way through the switch above get the notices above instead; side chats and forks of a session are never started without custom models.

Turning Remote Control off leaves the process as it is. The side is decided again the next time the session's Claude Code starts.

**A session that runs without custom models** has no custom session model, no custom sub-agent types, no sub-agent or small/fast model slot and no custom web search model. Picking a custom model in it is refused with a text that names Remote Control: start a new session, or switch the session to another model.

With Custom models off none of this runs and the app behaves as upstream's.

Lines to look for in `logs/claude-patches.log` (`[custom-models]`):

- `session env: marked: Remote Control is wanted for this session (rule N: ...)` and `spawn: not routed - Remote Control is wanted for this session (rule N: ...)`: the session started without custom models, with the reason. `spawn: routed through the local forwarder` is the other side; `... the session starts on <model>, a custom model (rule 1); Remote Control is not available in it` is a session that kept custom models although Remote Control was wanted.
- `rc: Remote Control on for <id> (<kind> pass)`: Remote Control was asked for in that session. The lines after it follow the switch: `restarting its Claude Code without custom models`, `restarted without custom models - Remote Control is turned on now`, `busy - switched to Remote Control when its turn has ended` (with `(asked again: a fresh attempt)` on a second toggle), `deferred switch done`, `on the custom model <model> - Remote Control stays off`, `the restart finished after the time limit - not used for Remote Control`, `deferred switch cancelled - <why>` (for example `turned off while it waited`, `its Claude Code started again`, `its Claude Code ended or was replaced`), or the reason a switch did not happen. `runs without custom models for Remote Control (rule N) - noted in its transcript` is the one-time transcript line.

### Limits

- **Local Code sessions only.** Not SSH, WSL, Cowork or Dispatch sessions, and not in [3P mode](third-party-inference.md), where the picker lists the gateway's models. Those sessions keep Anthropic's models.
- **A claude.ai login is needed.**
- **How a refusal looks.** The app shows a short headline and the full text in the error's details. A session that is not routed: "Something went wrong" / "Try sending your message again.", with "CustomModelNotRouted: The custom model <id> cannot run in this session: <reason>. ..." in the details. A routed session asking for a removed or switched-off model: "Invalid request" / "The request couldn't be completed. If it happens again, rewind to an earlier message or start a new session.", with "400 claude-desktop-extra custom models: <id> is no longer configured ..." in the details; the picker of such an open session shows "Unsupported model".
- **A session has either custom models or Remote Control.** Claude Code refuses Remote Control for any session that does not talk to api.anthropic.com directly, and a session with custom models talks to the forwarder. [Remote Control](#remote-control) describes how a session gets one or the other. A session on a custom model cannot turn Remote Control on; a session that runs for Remote Control has no custom models, no custom sub-agents and no custom web search model.
- **Another configured gateway turns custom models off.** A base URL or a `CLAUDE_CODE_USE_*` variable in the environment, in the `env` section of `~/.claude/settings.json` or of the project's `.claude/settings.json` / `.claude/settings.local.json`, in managed settings or the session's settings, a managed provider, or 3P mode: the models are not listed, and the Models page names the reason and how to remove it.
- **A model slot pinned to a removed model** (the sub-agent model or the small/fast model) is refused for the rest of that session.
- **Programs inside a routed session can use your providers.** Shell commands, hooks and MCP servers started inside a routed Code session can reach the forwarder, and so can use the configured providers. They are your own programs and your own user; they do not receive your Anthropic login from the forwarder.
- **One proxy setting.** With several sessions that use different proxy settings, the forwarder uses the proxy and CA settings of the most recently started routed session. Behind a company proxy, both hops (to Anthropic and to providers) use the session's proxy variables and these certificate sources: if `CLAUDE_CODE_CERT_STORE` is set for the session, exactly the stores it names (`bundled` and/or `system`); otherwise the bundled certificates, plus the system store when `NODE_USE_SYSTEM_CA=1` (which the app sets for Claude Code); `NODE_EXTRA_CA_CERTS` is added in every case. If the system store cannot be read, the forwarder continues with the default list and logs "the system certificate store cannot be read (<error>) - default CAs only".
- **One declared size for all non-1M models** in a session: the smallest one ([Context window](#context-window)). In routed sessions it also applies to a Claude model that the pinned Claude Code version does not know yet (a model newer than the CLI).
- What a provider's endpoint supports (images, tools, web search) is up to the provider. Its errors are passed back to the session and logged.
- The Code tab shows no model name on a custom sub-agent's card. That part of the app is claude.ai's own code and only names Anthropic's models.

### Logs

- `logs/custom-models.log`: one line when the forwarder starts (`gateway listening on <socket> -> https://api.anthropic.com`), one line per routed request (`-> deepseek/deepseek-flash stream=true messages=12 tools=30`), `<- deepseek/deepseek-flash aborted by the client after 3.2 s` for a routed request the client abandons, and the usage the provider reported for it, cache reads included, and one line per refusal. Never the key or the login. A provider whose stream counts nothing in `message_start` gets its line from the final `message_delta` instead, marked `(end of stream, no cache figures sent)` when that event has no cache fields, and a re-blocked stream adds a `stream: thinking and text mixed in one block` line.
- `logs/claude-patches.log`: what was added to the picker (`[custom-models] bootstrap enriched: …`), the reason when routing is not available (`[custom-models] routing: …`) and configuration warnings. A hand-edited model `context` that is not one of `200k`, `128k`, `1m`, `both` (for example `64k`) falls back to the provider's, preset's or default size, with the line `[custom-models] config: provider <pid>: model <id> has context "<value>", not one of 200k, 128k, 1m, both - the provider's or default size is used`.

`CDB_CUSTOM_MODELS_DEBUG=1` in the app's environment also logs the requests passed on to Anthropic. The assumptions about claude.ai and the CLI that no build can check are listed in [`baseline/CUSTOM_MODELS_ANCHORS.md`](../baseline/CUSTOM_MODELS_ANCHORS.md), with the log line that shows which one broke.
