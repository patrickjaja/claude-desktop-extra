# Local models with Ollama

Run a model on your own computer with [Ollama](https://ollama.com) and pick it in the Code tab, next to Claude's models. The prompts and answers of those sessions never leave your machine, and no API key is involved. Everything else in the app (the Chat tab, the Claude models, your login) stays as it is.

![The provider form with the "Ollama (local)" preset chosen and the "This endpoint needs no API key" box ticked](img/ollama-preset.png)

## What you get

Ollama serves the same Messages API that Anthropic's models use, so the app's [custom models](../custom-models.md) feature can talk to it directly. You add Ollama once under **Settings -> Extra -> Models**, tick the models you have pulled, and they appear in the Code tab's model picker. A session on such a model runs Claude Code's full tool loop (reading and writing files, running commands) with the local model doing the thinking.

How it works, in short: while **Custom models** is on, the app runs a small forwarder inside its own process. Code sessions send their model requests to it. A request for a local model goes to Ollama, with no login and no key. Every other request goes on to Anthropic unchanged. The forwarder listens on a Unix socket that only your user can open; no network port is opened.

## Prerequisites

- Claude Desktop from this package (any distro), signed in with a claude.ai account. Custom models are not available in third-party (3P) mode.
- Ollama 0.14 or newer. The measurements below used Ollama 0.40.21.
- Hardware that reads long prompts fast. A Code session's request is 43,000 to 48,000 tokens with 55 tools before any conversation (Claude Desktop 19.9903.1, Claude Code 2.1.345). Claude Code waits about 3 minutes for the first byte of an answer, retries, and gives up after 15 minutes per request. Measured with Ollama 0.40.21 on a laptop CPU with 16 threads and no GPU: `qwen3.5:4b` read about 30 tokens per second, with no answer inside the limit; `qwen3.5:0.8b` averaged about 60 tokens per second, still too slow; only a 350M-parameter test model read the request in time (about 120 to 160 tokens per second, about 9 minutes per turn), and its answers were not usable. **On a CPU-only machine a local model is not usable in the Code tab.** You need hardware that reads a few hundred tokens per second or more (a GPU, or Apple Silicon with enough memory) and a model that supports tool calling. A full session on a GPU was not measured here. With the bare `claude` command-line program, whose request is about 12,000 tokens, `qwen3.5:4b` completed a tool call and answered a plain question on the same CPU.

## 1. Install Ollama

Follow Ollama's own instructions at [ollama.com/download](https://ollama.com/download). Two other ways, if they suit your setup better:

- **NixOS:** the `services.ollama` option.
- **Container:** the `ollama/ollama` image.

Check that it runs:

```bash
curl -s http://localhost:11434/api/version
```

## 2. Start Ollama with a 128k context

The preset declares 128k, so Ollama must be given a context of at least 128k tokens. This costs memory on top of the model's weights. Ollama's default (4k to 32k when the machine has less than 48 GiB of video memory) is far too small for a Code session, and a prompt that does not fit is refused with the error "the prompt is longer than the context length currently available to the model".

Set it when you start the server:

```bash
OLLAMA_CONTEXT_LENGTH=128000 ollama serve
```

If Ollama runs as a system service, set the variable in the service's environment instead. In Ollama's desktop app, use the context length slider in its settings.

After a model has loaded (step 3 and the first session), check the value that is really in use:

```bash
ollama ps
```

The context shown there should be 128000 or more.

## 3. Pull a model that supports tools

Claude Code works through tool calls, so the model must support tool calling. Ollama's own page on Claude Code names models such as `qwen3-coder`, `gpt-oss:20b` and `glm-4.7-flash`. Pull the model you want to use, for example:

```bash
ollama pull qwen3.5:4b
```

Not every model works. Llama 4 (Scout and Maverick) is a known poor fit; see [Troubleshooting](#troubleshooting).

## 4. Add Ollama in the Models page

1. Open **Settings -> Extra -> Models** and click **Add a provider**.
2. Pick the **Ollama (local)** preset. It fills in the base URL `http://localhost:11434`, ticks **This endpoint needs no API key** and shows "none needed - type one only if the endpoint wants it" in the key field. Click **Add provider**. Do not add `/v1` to the base URL: the app adds the path itself. If you change the base URL to `http://127.0.0.1:11434`, change the models list URL to the same host too (the app refuses a models URL on another host than the base URL).
3. On the provider card click **Fetch models**. It reads Ollama's model list (`/v1/models`); tick the models you pulled. Alternatively click **Add a model** and type the name exactly as `ollama list` prints it, for example `qwen3.5:4b`.

   ![The Models page with "Custom models" on, the routing note, the four limits, and the Ollama provider card with "API key: not needed" and one fetched model](img/ollama-provider-card.png)

   The card says "API key: not needed".
4. Click **test** on the card. It sends a minimal request, so a wrong address or a stopped Ollama shows up here and not in a session.
5. Turn on the **Custom models** switch at the top of the page.
6. Click **Reload the Code tab**. The model appears in the picker after the Claude models.

   ![The Code tab's model picker with the local model listed after the Claude models](img/ollama-model-picker.png)

7. Start a new Code session, choose the model in the picker and send a message. Read [Prerequisites](#prerequisites) first: on hardware that reads prompts slowly the session ends with a connection problem instead of an answer.

The preset declares a context window of 128k for its models, and a model's line on the card reads "128k context". The window is what the app tells Claude Code the model can hold, so the session compacts the conversation before that point. If you started Ollama with a larger context, click **edit** next to the model and pick a larger size in its context list (200k; see [Context window](../custom-models.md#context-window)). The form notes that in a session the smallest size among the custom models that are not listed as 1M is used for all of them, and shows the size in use as "Now: 128k.". Declaring more than Ollama really gives the model leads to refused prompts.

## Speed and Thinking

Small models "think" before they answer by default, and that costs most of the time on a first turn. On the provider card click **edit** next to the model and untick **Thinking**. The model then answers much faster.

## Limits

- **Local Code sessions only.** Not SSH, WSL, Cowork or Dispatch sessions, and not in 3P mode.
- **A claude.ai login is needed**, because the Claude models stay on your subscription.
- **While custom models are on, Remote Control is not available in Code sessions.** Claude Code refuses Remote Control for any session that does not talk to api.anthropic.com directly.
- **A model must support tool calling**, and its quality at it decides how well Claude Code works. Small models make more mistakes with tools than the Claude models do.
- **If another gateway is configured** (a base URL or a `CLAUDE_CODE_USE_*` variable in the environment or in `~/.claude/settings.json`, a managed provider, 3P mode), custom models are not listed. The Models page names the reason and how to remove it.
- **One 128k model sets the size for the others.** All custom models that are not listed as 1M share one declared size per session: the smallest one among your enabled models. An Ollama model at 128k therefore puts every other custom model that is not listed as 1M on 128k in every session, so list larger hosted models as 1M if you use them next to a local model. See [Context window](../custom-models.md#context-window).
- **Any program started inside a routed Code session** (shell commands, hooks, MCP servers) can reach the forwarder, and so can use the providers you configured. Run only what you trust there.
- If the forwarder was running when you turned the switch off, it keeps serving the sessions that were already open until the app quits; their custom models are refused from then on.

## Troubleshooting

- **The model is missing from the picker.** The **Custom models** switch is off, no model is ticked on the card, the Code tab was not reloaded, or another gateway is configured. The Models page says which; see [Troubleshooting](../troubleshooting.md#custom-models-missing-from-the-model-picker).
- **"the prompt is longer than the context length currently available to the model".** Ollama's context is smaller than the request. The app turns a provider's context error into Claude Code's compact-and-retry signal only when it can tell that the prompt is larger than the size declared for the model (128k for the preset). If Ollama runs with less than the 128k declared in the app, Ollama's own error reaches the session. Give Ollama at least 128k: restart it with `OLLAMA_CONTEXT_LENGTH=128000` (step 2) and check `ollama ps`.
- **The model answers that "the provided functions are insufficient", or repeats the word "assistant".** The model, or Ollama's template for it, cannot use Claude Code's tools. Llama 4 is the known case: Ollama's template for it replaces the caller's system prompt whenever tools are sent, and the model then no longer knows what it is meant to do. Use a model from step 3 (`qwen3-coder`, `gpt-oss:20b`, `glm-4.7-flash`).
- **"Connection problem - Check your internet connection, VPN, or proxy and try again", with "No response from API (waited 3m, then 15m on the retry)".** The local model cannot read the session's request (43,000 to 48,000 tokens) within Claude Code's limits: about 3 minutes for the first byte, then a retry, and 15 minutes per request. Use a GPU or an Apple Silicon machine with enough memory (a few hundred tokens per second or more), and untick **Thinking**. A CPU-only machine does not get there, even with a 0.8B model.
- **A turn ends without any visible answer.** The model produced nothing usable: it is too small for the size of the request. Use a larger tool-capable model. "Try again" makes Ollama read the whole request again from the start with some models, so waiting for the automatic retry is better than pressing it.
- **"Couldn't switch to <model>. Claude Code couldn't reach the API to confirm the model. Pick it again in a moment."** Ollama is still busy with another request. Wait until it is idle and pick the model again.
- **Every turn takes minutes.** A Code session's request is 43,000 to 48,000 tokens. Untick **Thinking** (see above), use a smaller model, or run Ollama on a machine with a GPU. `ollama ps` shows whether the model is on the GPU or the CPU.
- **"connection refused" or a failed test.** Ollama is not running, or listens on another address. Check the base URL; it has no `/v1` at the end.
- **The test names an unknown model.** Type the name exactly as `ollama list` prints it, tag included (for example `qwen3.5:4b`).
- **"The custom model ... cannot run in this session", or "<id> is no longer configured ...".** The first is a session that is not routed, the second a routed session asking for a model that was removed or switched off. See [Troubleshooting](../troubleshooting.md#the-custom-model-x-cannot-run-in-this-session).

## Other local servers

Other local servers that offer the Messages API on `/v1/messages` work the same way: llama.cpp's `llama-server` (started with `--jinja`), LM Studio and vLLM. Add one with **Add a provider**, choose no preset, enter its base URL (without `/v1`) and tick **This endpoint needs no API key** (its help text: "On for a server that takes requests without a key"). These were not tested here; only Ollama was.

A provider that is not on this computer and has no key shows the warning "This endpoint is not on this computer: requests to it go out without a key." on the Models page, because its requests then leave your machine without a key. "This computer" means `localhost`, 127.0.0.0/8 and `[::1]`.

## See also

- [Custom models](../custom-models.md) - every setting, the context window rules, the limits.
- [Troubleshooting](../troubleshooting.md) - entries for custom models.
- [Ollama](https://ollama.com) - its own documentation names the models that suit Claude Code.
