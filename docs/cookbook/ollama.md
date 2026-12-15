# Local models with Ollama

Run a model on your own computer with [Ollama](https://ollama.com) and pick it in the Code tab, next to Claude's models. The prompts and answers of those sessions never leave your machine, and no API key is involved. Everything else in the app (the Chat tab, the Claude models, your login) stays as it is. To run Chat on a local model too, there is a second route: see [Which route?](#which-route).

![The provider form with the "Ollama (local)" preset chosen and the "This endpoint needs no API key" box ticked](img/ollama-preset.png)

## Which route?

There are two ways to use an Ollama model in Claude Desktop, and they cover different tabs:

- **Code tab, next to Claude - keep your claude.ai login.** The local model appears in the Code tab's picker after the Claude models. Chat, Cowork and the Claude models stay on your subscription. Set up under **Settings -> Extra -> Models**: steps 1 to 4 below.
- **Chat, Cowork and Code on Ollama - no claude.ai login.** Third-party inference (3P) mode with Ollama as the gateway: every tab of that profile runs on your local models, and the Claude models are not available there. Set up with three small files or under **Settings -> Extra -> Deployment**: [Chat, Cowork and Code on Ollama (3P mode)](#chat-cowork-and-code-on-ollama-3p-mode).

The two do not mix in one profile: custom models are not listed in 3P mode. To have both, keep your login in the default profile and run Ollama in a second [profile](../profiles.md).

Steps 1 to 3 (install Ollama, set its context, pull a model) apply to both routes.

## What you get

Ollama serves the same Messages API that Anthropic's models use, so the app's [custom models](../custom-models.md) feature can talk to it directly. You add Ollama once under **Settings -> Extra -> Models**, tick the models you have pulled, and they appear in the Code tab's model picker. A session on such a model runs Claude Code's full tool loop (reading and writing files, running commands) with the local model doing the thinking.

How it works, in short: while **Custom models** is on, the app runs a small forwarder inside its own process. Code sessions send their model requests to it. A request for a local model goes to Ollama, with no login and no key. Every other request goes on to Anthropic unchanged. The forwarder listens on a Unix socket that only your user can open; no network port is opened.

## Prerequisites

- Claude Desktop from this package (any distro). For the Code tab route: signed in with a claude.ai account, because custom models are not available in third-party (3P) mode. The 3P route needs no login.
- Ollama 0.14 or newer. The measurements below used Ollama 0.40.21.
- Hardware that reads long prompts fast. A Code session's request is 43,000 to 48,000 tokens with 55 tools before any conversation (Claude Desktop 19.9903.1, Claude Code 2.1.345). Claude Code waits about 3 minutes for the first byte of an answer, retries, and gives up after 15 minutes per request. Measured with Ollama 0.40.21 on a laptop CPU with 16 threads and no GPU: `qwen3.5:4b` read about 30 tokens per second, with no answer inside the limit; `qwen3.5:0.8b` averaged about 60 tokens per second, still too slow; only a 350M-parameter test model read the request in time (about 120 to 160 tokens per second, about 9 minutes per turn), and its answers were not usable. **On a CPU-only machine a local model is not usable in the Code tab.** You need hardware that reads a few hundred tokens per second or more (a GPU, or Apple Silicon with enough memory) and a model that supports tool calling. On a graphics card with 11 GB (Claude Desktop 19.9903.1-3, Ollama 0.40.22) speed is fine: a Chat answer came after about 5 seconds and a Code tab turn with a 44,607-token request after 40 seconds. What then decides the result is the model's tool calling: an 8B model of the Llama 3.1 family did not manage Claude Code's 37 to 56 tools. See [What to expect in 3P mode](#what-to-expect-in-3p-mode). With the bare `claude` command-line program, whose request is about 12,000 tokens, `qwen3.5:4b` completed a tool call and answered a plain question on the same CPU.

## 1. Install Ollama

Follow Ollama's own instructions at [ollama.com/download](https://ollama.com/download). Two other ways, if they suit your setup better:

- **NixOS:** the `services.ollama` option.
- **Container:** the `ollama/ollama` image.

Check that it runs:

```bash
curl -s http://localhost:11434/api/version
```

## 2. Start Ollama with a 128k context

Ollama runs a model with a small default context (4096 tokens on the machines measured; 4k to 32k when the machine has less than 48 GiB of video memory). A request from this app is far larger, so **raise the context before the first message**. If you do not, it fails in one of two ways:

- **An error.** Newer model families (seen with `qwen3.5`) end the turn with the card "Couldn't complete this reply." and `API Error: 400 the prompt is longer than the context length currently available to the model; shorten the prompt, adjust the context length in settings, or use a model with a longer context length`. "Settings" there means Ollama's settings, not Claude Desktop's.
- **No error, a wrong answer.** Older model families (seen with `qwen2.5:7b`, `llama3.1:8b`, `qwen3:1.7b`) get the prompt cut by Ollama to what fits (2,047 of about 14,000 tokens in one run). The answer has nothing to do with the question.

Both have the same cause and the same fix. A short prompt in `ollama run` or Open WebUI works with the same model because such prompts are tiny.

How much to give Ollama (request sizes vary a little with the model's tokenizer):

| Use | Request | Context to give Ollama |
|---|---|---|
| Chat in 3P mode, **Desktop home** `no-vm` | about 14,000 to 15,000 tokens, 14 tools | 32k is enough |
| Chat in 3P mode, default home | 30,000 to 32,000 tokens, 17 tools | 48k or more |
| Code session in 3P mode | about 30,000 tokens, 37 tools | 48k or more |
| Code tab next to Claude (Models page) | 44,600 to 47,200 tokens, 56 tools | 128k, the size the preset declares. 64k is the least that holds a few turns |

The context has to hold the request, the conversation and the answer. A first Code tab turn fitted in 49,152 with about 4,500 tokens to spare, which is not enough to work with. Context costs memory on top of the weights: on an 11 GB graphics card, `llama3.1:8b` (4.9 GB of weights) with a context of 49,152 took 8.3 GB, and `qwen2.5:7b` with 32,768 took 5.7 GB. A model cannot get more than its own maximum: `ollama show <model>` prints "context length" (`qwen2.5:7b` tops out at 32768).

**Way 1: for the whole server.** Set it when you start the server:

```bash
OLLAMA_CONTEXT_LENGTH=64000 ollama serve
```

Use `128000` for the Code tab route. With systemd, run `sudo systemctl edit ollama`, add

```
[Service]
Environment="OLLAMA_CONTEXT_LENGTH=64000"
```

and run `sudo systemctl restart ollama`. In Ollama's desktop app (Windows, macOS), use the context length slider in its settings.

**Way 2: for one model, without restarting anything.** Make a copy of the model with its own context:

```bash
printf 'FROM qwen2.5:7b\nPARAMETER num_ctx 32768\n' > Modelfile
ollama create qwen2.5-32k -f Modelfile
```

The copy shares the weights, so there is no second download. Use the copy's name (`qwen2.5-32k`) in the app: in the Model list (3P mode) or as the model on the provider card (Models page).

The app cannot raise the context for you. Ollama's `/v1/messages` endpoint, which the app uses, ignores a `num_ctx` sent with the request, and a model loaded with a larger context through Ollama's own API is loaded again with the default by the next `/v1/messages` request.

After the first message, check the value that is really in use (column CONTEXT):

```bash
ollama ps
```

On the Code tab route the preset declares 128k for its models, and the app compacts a conversation shortly before the declared size. If Ollama really gives less than 128k there, a long session reaches Ollama's limit first and ends with the context error. So give Ollama the full 128k on that route, or keep sessions short.

The app shows the context that is really in use. On the Code tab route, **test** on the provider card (step 4) adds it to its result, for example "Provider ollama answered (qwen3-coder, HTTP 200). Ollama runs it with a context of 131,072 tokens.", and turns into a warning at 48,000 tokens or less. In 3P mode, **Settings -> Extra -> Deployment** shows it under **Gateway base URL** for an Ollama on this computer.

![The Models page after "test" on two Ollama providers: a warning for a context of 4,096 tokens and a note for 49,152 tokens against the declared 128k](img/ollama-models-test-context.png)

## 3. Pull a model that supports tools

Claude Code works through tool calls, so the model must support tool calling. Ollama's own page on Claude Code names models such as `qwen3-coder`, `gpt-oss:20b` and `glm-4.7-flash`. Pull the model you want to use, for example:

```bash
ollama pull qwen3.5:4b
```

Not every model works. Llama 4 (Scout and Maverick) and Llama 3.1 are known poor fits; see [Troubleshooting](#troubleshooting).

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
- **A Code session has either custom models or Remote Control.** Claude Code refuses Remote Control for any session that does not talk to api.anthropic.com directly. Turning Remote Control on in a session on a Claude model restarts it without custom models; a session on a custom model cannot turn it on. See [Remote Control](../custom-models.md#remote-control).
- **A model must support tool calling**, and its quality at it decides how well Claude Code works. Small models make more mistakes with tools than the Claude models do.
- **If another gateway is configured** (a base URL or a `CLAUDE_CODE_USE_*` variable in the environment or in `~/.claude/settings.json`, a managed provider, 3P mode), custom models are not listed. The Models page names the reason and how to remove it.
- **One 128k model sets the size for the others.** All custom models that are not listed as 1M share one declared size per session: the smallest one among your enabled models. An Ollama model at 128k therefore puts every other custom model that is not listed as 1M on 128k in every session, so list larger hosted models as 1M if you use them next to a local model. See [Context window](../custom-models.md#context-window).
- **Any program started inside a routed Code session** (shell commands, hooks, MCP servers) can reach the forwarder, and so can use the providers you configured. Run only what you trust there.
- If the forwarder was running when you turned the switch off, it keeps serving the sessions that were already open until the app quits; their custom models are refused from then on.

## Chat, Cowork and Code on Ollama (3P mode)

In [third-party inference](../third-party-inference.md) mode the app sends its model requests to one gateway instead of Anthropic, and Ollama can be that gateway. The start screen then reads "Claude is set up to run through a custom gateway using the configuration saved on this device. No Claude.ai account needed." The requests to the model go to Ollama only. The app itself still downloads Claude Code from Anthropic on first use, and the Cowork VM bundle when the default home is used.

![A chat in 3P mode answered by qwen3:1.7b, with the model name under the composer](img/ollama-3p-chat.png)

**Before anything else, give Ollama a context of at least 32k (Chat with `no-vm`) or 48k (default home, Code).** Ollama's default is small. Too little context ends the turn with "Couldn't complete this reply." and a 400 error, or gives an answer that has nothing to do with the question. How to set it: [step 2](#2-start-ollama-with-a-128k-context).

Once a message was sent, **Settings -> Extra -> Deployment** shows under **Gateway base URL** which context Ollama really runs the loaded model with, for example "Ollama 0.40.22 answers at this address. Loaded now: qwen2.5-32k with a context of 32,768 tokens.", and warns below 32,000 tokens. **check again** asks once more.

![Settings -> Extra -> Deployment: the line under Gateway base URL warns that the loaded model runs with a context of 4,096 tokens](img/ollama-deployment-context.png)

A Chat in 3P mode is not a plain chat request. Every turn is a Claude Code request with a tool list, like a Code session. So the same two things decide whether it works: a model that supports tool calling (step 3), and hardware that reads long prompts fast. The numbers are under [What to expect in 3P mode](#what-to-expect-in-3p-mode).

### What you set

| Setting on the Deployment page | Key | Value for Ollama |
|---|---|---|
| Inference provider | `inferenceProvider` | `gateway` |
| Gateway base URL | `inferenceGatewayBaseUrl` | `http://localhost:11434`, without `/v1` (the app adds the path itself) |
| Gateway API key | `inferenceGatewayApiKey` | any value, for example `ollama`. Ollama ignores it, but the app starts no session without one |
| Gateway auth scheme | `inferenceGatewayAuthScheme` | `bearer` |
| Model list | `inferenceModels` | the names exactly as `ollama list` prints them, the first is the default. Or leave the list empty and turn on **Model discovery** (`modelDiscoveryEnabled`), which reads Ollama's own list |
| Desktop home | `desktopHome` | `no-vm`: Chat without the Cowork VM, and about half the request size. Recommended for a local model |
| Stream idle timeout (s) | `inferenceStreamIdleTimeoutSec` | `1800` on slow hardware. With the default, a request that delivered nothing for about 6 minutes is dropped and sent again |

![Settings -> Extra -> Deployment of a profile that runs in 3P mode: the 1P / 3P switch and the Gateway base URL set to http://localhost:11434](img/ollama-3p-deployment.png)

One switch belongs to it: **Settings -> Extra -> Community -> Allow non-Anthropic models**. Without it the app removes every model whose name does not look like a Claude model, which is every Ollama model.

### Way in A: a second profile, set up by file

This leaves the default profile and its claude.ai login as they are, and needs no login. Three files, then one start. Use a profile name that does not exist yet (`ls ~/.config | grep Claude-`): the block overwrites that profile's `_meta.json` and `claude-desktop-extra.json`.

```bash
P=ollama   # the profile name
D="$HOME/.config/Claude-$P-3p"
ID=$(cat /proc/sys/kernel/random/uuid)
mkdir -p "$D/configLibrary"
cat > "$D/configLibrary/$ID.json" <<'EOF'
{
  "inferenceProvider": "gateway",
  "inferenceGatewayBaseUrl": "http://localhost:11434",
  "inferenceGatewayApiKey": "ollama",
  "inferenceGatewayAuthScheme": "bearer",
  "inferenceModels": ["qwen3:1.7b"],
  "desktopHome": "no-vm",
  "inferenceStreamIdleTimeoutSec": 1800
}
EOF
printf '{ "appliedId": "%s", "entries": [{ "id": "%s", "name": "Ollama" }] }\n' "$ID" "$ID" > "$D/configLibrary/_meta.json"
echo '{ "allowNonAnthropicModels": true }' > "$D/claude-desktop-extra.json"
claude-desktop --profile=$P
```

The block uses `qwen3:1.7b`, the small model the measurements below were made with (`ollama pull qwen3:1.7b`); put in the model you want to use. The app opens with "Welcome to Claude"; click **Continue**, and the model is in the picker of the composer.

![The home screen in 3P mode with the model picker open and the Ollama model listed](img/ollama-3p-picker.png)

- The configuration file must be named after a UUID, and `_meta.json` must name that id. Without `_meta.json`, or with another kind of name, the app opens as a personal install ("Claude for Linux", **Get started**).
- `claude-desktop-extra.json` is the **Allow non-Anthropic models** switch, written before the first start so that no restart is needed.
- On the first start the app seals the key with your desktop's keyring (seen with GNOME Keyring): the file then holds a `__sealed__` value and is readable by your user only.
- `claude-desktop --profile=ollama` starts this profile again. For a launcher entry and a `claude-desktop-ollama` command, see [profiles](../profiles.md).

### Way in B: the Deployment page

For a profile you are signed in to and want to switch to Ollama. A signed-out app has no Settings, so without a login use way A.

1. Open **Settings -> Extra -> Deployment**. Under *Inference & connection* set **Inference provider** to `gateway`; the gateway fields appear once it is selected.
2. Fill in the values from [What you set](#what-you-set). **Model list** takes one name per line and has its own **save** button.

3. Flip the switch at the top to **3P** and restart when the page asks.
4. Now in 3P mode, open **Settings -> Extra -> Community**, group **Models and 3P**, turn on **Allow non-Anthropic models** and restart again. The switch is stored per mode, so it has to be set while in 3P mode. Until then the picker shows a greyed "Default model" and an amber banner "Configuration may need attention".
5. Open a new chat, pick the model and send a message.

To go back to your claude.ai login, flip the same switch to **1P**, or start with `claude-desktop --1p`. The Ollama configuration stays on disk.

### What to expect in 3P mode

Measured with Claude Desktop 19.9903.1-2 and Ollama 0.40.21 on a laptop CPU with 16 threads and no GPU; unless a line says otherwise, with `qwen3:1.7b` and a context of 40960:

- **Request size.** A Chat turn with **Desktop home** `no-vm` is about 14,000 tokens with 14 tools. With the default home it is 30,000 to 32,000 tokens with 17 tools. A Code session in 3P mode is about 29,000 tokens with 37 tools. Ollama's context has to hold the request and the answer; the table in [step 2](#2-start-ollama-with-a-128k-context) lists what each needs.
- **The default home starts the Cowork VM.** The first Chat message starts it without asking: it needs KVM, downloads 1.4 GB and takes about 12 GB on disk. `no-vm` avoids all of that. Chat then keeps file uploads, projects and plugins, and loses work on folders ("Add folder", "Scheduled") and the shell tool.
- **Speed.** With `no-vm` and the stream idle timeout at 1800, the first answer came after about 7 minutes in one run (first byte after 367 s) and about 10 minutes in another. With the default timeout the request was dropped at about 6 minutes and answered on the second attempt, about 8 minutes after sending. With the default home the first answer took about 23 minutes and the second turn in the same chat 231 s. A new chat starts cold again: only about 6,400 tokens of the prompt were reused from one chat to the next. A CPU-only machine is enough to try it, not to work with it.
- **On a GPU.** Measured with Claude Desktop 19.9903.1-3 and Ollama 0.40.22 on a graphics card with 11 GB, on a second computer in the LAN reached through a local forward (see the last bullet). Chat with `no-vm` and `qwen2.5:7b` through a 32k copy: first answer after 5.2 s (13,939 prompt tokens), the second turn in the same chat after 1.3 s, with sensible answers. The same chat at Ollama's default context answered after 6.5 s with a text unrelated to the question. Chat with `no-vm` and `llama3.1:8b` through a 48k copy: answer after 4.5 s, beginning with the stray word "assistant" and refusing a harmless request. Code session in 3P mode, `llama3.1:8b` (48k copy): answer after 6.9 s; the model described a command instead of using the tools, and no file was changed. Code tab route (Models page), `llama3.1:8b` (48k copy): 44,607 prompt tokens, first byte after 36 s, done after 40 s; the model wrote its tool call out as text and changed nothing. On a GPU the speed is fine for Chat and workable for Code; the model's tool calling decides the result. An 8B model of the Llama 3.1 family does not manage Claude Code's 37 to 56 tools. `qwen2.5:7b` chats well in 3P mode, but its maximum context of 32,768 is too small for the Code tab route.

  ![A chat in 3P mode answered by qwen2.5:7b through a 32k copy, running on a graphics card in the LAN](img/ollama-3p-chat-gpu.png)

- **Models.** The advice from step 3 on tool calling applies here as well. On slow hardware one more thing matters: after a dropped request Ollama reads the whole prompt again for some models. `qwen3.5:4b` (context 32768) and `qwen3.5:0.8b` behaved that way and never answered on this CPU with the default home and the default timeout; they were not tried with `no-vm`. `qwen3:1.7b` keeps what it has read, so a retry continues. A model of that size is enough to prove the setup, not to work with: in one run it answered with a tool call written out as text.
- **Thinking cannot be switched off.** The picker lists only models. **Default model effort** `low` reaches the request, but the model still thought before answering. On the Code tab route the model's **Thinking** box does this.
- **Titles.** Two requests for a chat title go to the model before the turn and are given up after 15 and about 30 seconds, so on a slow model a chat keeps its first message as the title.
- **Cowork and Code.** Cowork needs the default home and the local Cowork VM ([Cowork setup](../cowork.md)); cloud Cowork is not available in 3P mode. A Code session sends its request to Ollama the same way as Chat. A Code turn was run on a GPU with the result above (no file was changed); a Cowork task was not run here.
- **Ollama on another computer.** The app accepts plain `http://` only for `localhost`, `127.0.0.1` and `[::1]`; another host needs `https://`. Forwarding a local port to the other computer works: use the local address as the Gateway base URL, for example `http://localhost:11435` after `ssh -L 11435:localhost:11434 <other-host>` or `socat TCP-LISTEN:11435,bind=127.0.0.1,fork,reuseaddr TCP:<other-host>:11434`. Ollama on the other computer must listen on the network (`OLLAMA_HOST=0.0.0.0` for the socat form).

## Troubleshooting

- **The model is missing from the picker.** The **Custom models** switch is off, no model is ticked on the card, the Code tab was not reloaded, or another gateway is configured. The Models page says which; see [Troubleshooting](../troubleshooting.md#custom-models-missing-from-the-model-picker).
- **"Couldn't complete this reply." with "API Error: 400 the prompt is longer than the context length currently available to the model".** Ollama's context is smaller than the request. The "context length in settings" in the message means Ollama's settings, not an app setting. Quickest fix: make a copy of the model with a larger context (`PARAMETER num_ctx`, see [step 2](#2-start-ollama-with-a-128k-context)) and use the copy's name in the app. Check with `ollama ps` (column CONTEXT). The app turns a provider's context error into Claude Code's compact-and-retry signal only when the prompt exceeds the size declared for the model (128k for the preset); below that, Ollama's own error reaches the session.

  ![A chat that ends with "Couldn't complete this reply" and Ollama's context error](img/ollama-context-error.png)
- **The answer has nothing to do with the question.** Older model families (seen with `qwen2.5:7b`, `llama3.1:8b`, `qwen3:1.7b`) get no error when the context is too small: Ollama cuts the prompt to what fits, and the model answers the rest. Same fix: raise the context ([step 2](#2-start-ollama-with-a-128k-context)) and check `ollama ps`.

  ![A chat on qwen2.5:7b at Ollama's default context: the answer is about a chart nobody asked for](img/ollama-context-cut.png)
- **The model answers that "the provided functions are insufficient", repeats the word "assistant", or writes its tool call out as text.** The model, or Ollama's template for it, cannot use Claude Code's tools. Llama 4 is a known case: Ollama's template for it replaces the caller's system prompt whenever tools are sent, and the model then no longer knows what it is meant to do. Llama 3.1 (`llama3.1:8b` was tried) starts answers with "assistant", describes a command instead of using the tools, or writes the tool call as text ("To best answer the prompt, I will use the following function call: ..."). Use a model from step 3 (`qwen3-coder`, `gpt-oss:20b`, `glm-4.7-flash`).
- **"Connection problem - Check your internet connection, VPN, or proxy and try again", with "No response from API (waited 3m, then 15m on the retry)".** The local model cannot read the session's request (43,000 to 48,000 tokens) within Claude Code's limits: about 3 minutes for the first byte, then a retry, and 15 minutes per request. Use a GPU or an Apple Silicon machine with enough memory (a few hundred tokens per second or more), and untick **Thinking**. A CPU-only machine does not get there, even with a 0.8B model.
- **A turn ends without any visible answer.** The model produced nothing usable: it is too small for the size of the request. Use a larger tool-capable model. "Try again" makes Ollama read the whole request again from the start with some models, so waiting for the automatic retry is better than pressing it.
- **"Couldn't switch to <model>. Claude Code couldn't reach the API to confirm the model. Pick it again in a moment."** Ollama is still busy with another request. Wait until it is idle and pick the model again.
- **Every turn takes minutes.** A Code session's request is 43,000 to 48,000 tokens. Untick **Thinking** (see above), use a smaller model, or run Ollama on a machine with a GPU. `ollama ps` shows whether the model is on the GPU or the CPU.
- **"connection refused" or a failed test.** Ollama is not running, or listens on another address. Check the base URL; it has no `/v1` at the end.
- **The test names an unknown model.** Type the name exactly as `ollama list` prints it, tag included (for example `qwen3.5:4b`).
- **"The custom model ... cannot run in this session", or "<id> is no longer configured ...".** The first is a session that is not routed, the second a routed session asking for a model that was removed or switched off. See [Troubleshooting](../troubleshooting.md#the-custom-model-x-cannot-run-in-this-session).

In 3P mode (logs: `~/.config/Claude-<profile>-3p/logs/`, default profile `~/.config/Claude-3p/logs/`):

- **"Couldn't complete this reply." with a 400 about the context length, or an answer unrelated to the question.** Ollama's context is too small. See the two entries above: give Ollama at least 32k (Chat with `no-vm`) or 48k, [step 2](#2-start-ollama-with-a-128k-context).
- **"Your provider setup needs a fix" ("Some required fields are missing or malformed. Open Setup to finish configuring it."), and the picker is empty.** The gateway API key is missing: type any value, for example `ollama`. A setting with a value the app does not accept leads to the same state; `main.log` in the profile's logs directory names it.
- **A greyed "Default model", and the banner "Configuration may need attention".** **Allow non-Anthropic models** is off, the app was not restarted after turning it on, or it was turned on while in 1P mode. After a restart with the switch on, `grep cdb-models ~/.config/Claude-<profile>-3p/logs/claude-patches.log | tail -n 1` prints `[cdb-models] installed - non-Anthropic model bypass active`.
- **"Nothing new from Claude for 3 minutes", then "Request failed. Retrying now (attempt 1 of 10)".** The model did not deliver a first byte in time. Set **Stream idle timeout (s)** to `1800` and **Desktop home** to `no-vm`, and use hardware that reads prompts faster.
- **The app opens with "Claude for Linux" and Get started instead of "Welcome to Claude".** No stored configuration was found: the file in `configLibrary/` is not named after a UUID, or `_meta.json` is missing. `claude-desktop --3p` alone does not switch a profile that has no configuration.
- **The setup window (Developer -> Configure Third-Party Inference) says "Doesn't look like an Anthropic model".** **Allow non-Anthropic models** is off. Use way A, which sets the switch before the first start, or turn the switch on in 3P mode, restart, and open the window again.

## Other local servers

Other local servers that offer the Messages API on `/v1/messages` work the same way: llama.cpp's `llama-server` (started with `--jinja`), LM Studio and vLLM. Add one with **Add a provider**, choose no preset, enter its base URL (without `/v1`) and tick **This endpoint needs no API key** (its help text: "On for a server that takes requests without a key"). These were not tested here; only Ollama was.

A provider that is not on this computer and has no key shows the warning "This endpoint is not on this computer: requests to it go out without a key." on the Models page, because its requests then leave your machine without a key. "This computer" means `localhost`, 127.0.0.0/8 and `[::1]`.

## See also

- [Custom models](../custom-models.md) - every setting, the context window rules, the limits.
- [Third-party inference on Linux](../third-party-inference.md) - every key and route of 3P mode, and how to switch between 1P and 3P.
- [Troubleshooting](../troubleshooting.md) - entries for custom models.
- [Ollama](https://ollama.com) - its own documentation names the models that suit Claude Code.
