# Cookbook: end-to-end recipes

Step-by-step setups that combine an external service with Claude Desktop on Linux. Each recipe is self-contained; the reference pages they build on live one level up in [docs/](../).

- [Non-Anthropic models via Opper (EU gateway)](opper-gateway.md) - run GLM, Kimi, Qwen, DeepSeek or gpt-oss in Chat, Cowork and Code through Opper's Anthropic-compatible gateway, with EU-hosted routes.
- [TrustedRouter: Claude and open models through one key](trustedrouter.md) - add TrustedRouter's models to the Code tab next to your Claude subscription (the preset), run Chat, Cowork and Code on it without a claude.ai login (3P mode), or have it bill your own provider account (BYOK). With the models that were tested and what to expect from them.
- [Local models with Ollama](ollama.md) - run a model on your own computer: in the Code tab next to Claude's models (the preset, no API key), or in Chat, Cowork and Code without a claude.ai login (3P mode with Ollama as the gateway). Context size, tool-capable models, speed and limits for both.
