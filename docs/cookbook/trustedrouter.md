# TrustedRouter: Claude and open models through one key

[TrustedRouter](https://trustedrouter.com) is a model gateway with an Anthropic-compatible Messages API: one key reaches Claude, GPT, DeepSeek, GLM, Kimi, Qwen and several hundred other models, addressed as `vendor/model`. Its gateways run in attested confidential-computing environments; what that covers is on its [trust page](https://trustedrouter.com/trust). This recipe sets it up in Claude Desktop on Linux in three ways.

![Code tab model picker with TrustedRouter models listed after Claude's](img/trustedrouter-code-picker.png)

## Which route?

| You want | Route | Where |
|---|---|---|
| TrustedRouter models in the **Code tab**, next to your Claude subscription | [Custom models](#code-tab-next-to-your-claude-subscription) | Settings -> Extra -> Models |
| **Chat, Cowork and Code** on TrustedRouter, without a claude.ai login | [Third-party inference](#chat-cowork-and-code-without-a-claudeai-login) | Settings -> Extra -> Deployment |
| To pay your own provider (OpenAI, Anthropic, ...) instead of TrustedRouter credits | [Your own provider key](#your-own-provider-key-byok) | TrustedRouter console + one line in a file |

## 1. Key and a quick check

Create a key under [Console -> API Keys](https://trustedrouter.com/console/api-keys). Give it a budget: a Code session sends tens of thousands of tokens per turn.

```bash
export TRUSTEDROUTER_API_KEY='sk-tr-...'

curl -s https://api.trustedrouter.com/v1/messages \
  -H "x-api-key: $TRUSTEDROUTER_API_KEY" \
  -H "anthropic-version: 2023-06-01" \
  -H "content-type: application/json" \
  -d '{"model":"anthropic/claude-haiku-5.5","max_tokens":32,
       "messages":[{"role":"user","content":"Say hello in one sentence."}]}'
```

The answer is an Anthropic-shaped message. Its `usage.provider_usage` names the provider that served it and whether it was paid from credits or your own key. Model ids and prices are in the [catalog](https://trustedrouter.com/models).

## Code tab, next to your Claude subscription

Your claude.ai login, Chat and the Claude models stay as they are. Only a Code session that picks a TrustedRouter model talks to TrustedRouter.

1. Open **Settings -> Extra -> Models**, click **Add a provider** and pick the **TrustedRouter** preset. Paste the key, click **Add provider**.
2. On the new card click **Fetch models**. The list has several hundred entries; type into the filter (`claude`, `glm`, `deepseek`, `gpt`) and tick the ones you want. Context sizes come from the list.
3. Click **test** on the card: it sends one small request with the stored key.
4. Turn on **Custom models** at the top of the page and click **Reload the Code tab**. The models are in the picker after Claude's.

![Settings -> Extra -> Models: the TrustedRouter provider card with its models](img/trustedrouter-provider-card.png)

Good to know:

- **Model names.** `Anthropic: Claude Haiku 5.5` from TrustedRouter sits next to the subscription's `Haiku 5.5`. **edit** on a model sets the name the picker shows.
- **Nothing to tune per model.** Models differ in what they accept: a thinking budget, adaptive thinking or only an effort, an output limit, a tool limit, stricter tool schemas. When a provider refuses a request for a model, the app's forwarder sends it again in a form the model takes. A correction that was needed on two requests is remembered, so later requests go out once; a limit the provider states as a number is remembered at once. `custom-models.log` has a line for each step ([how it works](../custom-models.md#when-a-provider-refuses-a-request)).
- **Prompt caching works for Claude models:** turns after the first read the prompt from TrustedRouter's cache.
- **Images reach Claude models only.** TrustedRouter's Messages API takes image blocks for no other model, so those get a placeholder line instead of the image.
- **What is sent.** Requests to TrustedRouter carry `X-Title: claude-desktop-extra`, which names the app in TrustedRouter's statistics. The provider card says so; `"headers": {}` in the config file turns it off ([details](../custom-models.md#what-reaches-the-provider)).

Details: [custom models](../custom-models.md).

## Chat, Cowork and Code without a claude.ai login

Third-party inference replaces the claude.ai login for the profile: every tab runs on TrustedRouter, billed per token.

1. Open **Settings -> Extra -> Deployment**. Under *Inference & connection* set the provider to **gateway** and fill in:

   | Field | Value |
   |---|---|
   | Gateway base URL | `https://api.trustedrouter.com` (no `/v1`) |
   | Gateway API key | your TrustedRouter key |
   | Gateway auth scheme | `bearer` |
   | Model list | one id per line, the first is the default |

2. For models that are not Claude, turn on **Settings -> Extra -> Community Features -> Allow non-Anthropic models**. Without it Claude Desktop drops every id that does not name a Claude model.
3. Flip the mode switch at the top of the Deployment page to **3P** and restart when the page asks.

A model list that works, as the config file holds it (`~/.config/Claude-3p/configLibrary/<id>.json`):

```json
{
  "inferenceProvider": "gateway",
  "inferenceGatewayBaseUrl": "https://api.trustedrouter.com",
  "inferenceGatewayApiKey": "<your TrustedRouter key>",
  "inferenceGatewayAuthScheme": "bearer",
  "inferenceModels": [
    { "name": "anthropic/claude-haiku-5.5", "labelOverride": "Claude Haiku 5.5" },
    { "name": "deepseek/deepseek-v4.1-flash", "labelOverride": "DeepSeek V4.1 Flash" },
    { "name": "z-ai/glm-5.3-flash", "labelOverride": "GLM 5.3 Flash" },
    { "name": "openai/gpt-oss-120b", "labelOverride": "gpt-oss-120b" },
    { "name": "openai/gpt-5.4-mini", "labelOverride": "GPT-5.4 mini", "behavesAs": "claude-3-7-sonnet" },
    { "name": "openai/gpt-4o-mini", "labelOverride": "GPT-4o mini", "behavesAs": "claude-3-5-haiku" }
  ]
}
```

**OpenAI models need `behavesAs`.** In 3P mode the app sends its requests itself, with a reasoning setting that OpenAI's GPT-4o and GPT-5.4 models refuse next to tools ("function tools conflict with the requested 'reasoning_effort'", "Unrecognized request argument supplied: reasoning_effort"). `behavesAs` names the Claude model whose request profile the app uses for that entry; with `claude-3-7-sonnet` or `claude-3-5-haiku` it sends no reasoning setting, and Chat, Code and sub-agents work. In the Deployment page's model list, write such an entry as one JSON object per line.

![Chat in 3P mode: the model picker lists the TrustedRouter models from the model list](img/trustedrouter-3p-picker.png)

Back to your claude.ai account: the same mode switch, or `claude-desktop --1p`. Details: [third-party inference](../third-party-inference.md), TrustedRouter's own [Claude Desktop guide](https://trustedrouter.com/docs/claude-desktop).

## Your own provider key (BYOK)

TrustedRouter can serve a request on your own account at the upstream provider, so that provider bills you and no TrustedRouter credits are used for the model call.

1. Store the upstream key under [Console -> BYOK](https://trustedrouter.com/console/byok) (OpenAI, Anthropic, Google, DeepSeek and others).
2. A request uses that key for certain only when it says so in its body. For the Code tab, add `extraBody` to the provider in `~/.config/Claude/claude-desktop-extra.json` (quit the app first, or use the `.jsonc` next to it):

   ```jsonc
   {
     "id": "trustedrouter",
     "baseUrl": "https://api.trustedrouter.com",
     "preset": "trustedrouter",
     "extraBody": { "provider": { "usage": "byok" } }
   }
   ```

   Every request of that provider is then restricted to your own keys: a model of a vendor you stored no key for is refused instead of billed to credits. To keep both, add a second provider entry (another `id`, the same base URL and key) without `extraBody`.

The same `provider` object takes TrustedRouter's other [routing controls](https://trustedrouter.com/docs/provider-routing), for example `{ "provider": { "zdr": true } }` for zero-data-retention routes only. In 3P mode Claude Desktop sends its requests itself and cannot add this field. Without it, TrustedRouter billed our test requests to credits although a key was stored.

To see which path requests took, ask TrustedRouter about the key: `byok_usage` counts what went to your own provider keys, `usage` what was paid from credits. A single answer says it too, in `usage.provider_usage.usage_type` (see the curl call in step 1).

```bash
curl -s https://api.trustedrouter.com/v1/key -H "Authorization: Bearer $TRUSTEDROUTER_API_KEY"
```

## Models we tested

Code sessions (a turn with thinking, a shell command, two files read in parallel) through the Code tab's forwarder, December 2026. Prices and availability change; the [catalog](https://trustedrouter.com/models) is the reference.

| Result | Models |
|---|---|
| Work as they are | `anthropic/claude-haiku-5.5`, `z-ai/glm-5.3-flash`, `deepseek/deepseek-v4.1-flash`, `moonshotai/kimi-k3.2-flash`, `qwen/qwen3.7-flash`, `minimax/minimax-m3.1-flash`, `openai/gpt-oss-120b`, `mistralai/mistral-5-nano`, `trustedrouter/auto`, `trustedrouter/zdr` |
| Work after the forwarder has fitted the request (a few refused requests on the first two turns, none later) | `openai/gpt-5.1`, `openai/gpt-5.4-mini`, `openai/gpt-4o-mini`, `openai/gpt-4.1-mini`, `openai/gpt-5.6-luna`, `openai/gpt-6-luna`, `openai/gpt-6.1-terra`, `meta/muse-ember-1.1` |
| Not for Code sessions | `google/gemini-3.6-flash` and `google/gemini-3-flash-preview` (a tool call cannot be answered through the router), `nvidia/nemotron-3.5-decision` (a scoring model), `meta-llama/meta-llama-3.1-8b-instruct-turbo` (unreliable tool calls) |

OpenAI's GPT-5.4 models do not reason while tools are present (a rule of OpenAI's Chat Completions API); `openai/gpt-5.1` and `openai/gpt-6-luna` do.

In 3P mode the app sends its requests itself, so nothing is fitted there: Claude, DeepSeek, GLM and gpt-oss models worked in Chat and Code as they are, `openai/gpt-5.4-mini` and `openai/gpt-4o-mini` with `behavesAs` ([above](#chat-cowork-and-code-without-a-claudeai-login)).

## Troubleshooting

- **401.** The key is wrong or disabled. In 3P mode also check that the auth scheme is `bearer`.
- **404 on every request.** The base URL ends in `/v1`. Remove it.
- **402 or 429.** The account is out of credits, or the key reached its budget. TrustedRouter reserves the highest possible cost of each running request against the key's budget until the request is settled, so reservations alone can use up a small budget: give the key a few dollars more than you expect to spend, more for `trustedrouter/zdr` and for parallel agents.
- **"No authorized route candidates are available for this workspace".** `"usage": "byok"` is set and no key is stored for that model's vendor. "No route candidates match the requested provider filters" means another routing field, or the console's provider origin policy, leaves no route for the model.
- **A TrustedRouter model is missing from the Code picker.** The **Custom models** switch is off, no model is ticked, or the Code tab was not reloaded.
- **3P mode lists only Claude models.** **Allow non-Anthropic models** is off, or the app was not restarted after turning it on.
- **What the forwarder did** is in `~/.config/Claude/logs/custom-models.log`: one line per request with the model, and the usage the provider reported.
