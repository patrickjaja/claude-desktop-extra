# Model favorites

Opt-in Community feature: Settings -> Extra -> Community -> Code -> **Model favorites** (off by default, applies live). It puts one button per favorite model next to the Code tab's message input, so a model switch takes one click.

Patch: [`add_feature_model_favorites.nim`](../patches/community/add_feature_model_favorites.nim). Anchors: [baseline/MODEL_FAVORITES_ANCHORS.md](../baseline/MODEL_FAVORITES_ANCHORS.md).

## Position

**Configure** next to the switch holds the position and the list.

| Position | Where |
|---|---|
| **Above the message input** (default) | Uses the composer's full width; only the buttons take the mouse. **Keep room for Clawd** keeps the buttons away from the mascot on the start page. |
| **Next to the model button** | In the same row. In a narrow window the labels get shorter first, then the bar moves above the input until there is room again. |
| **Floating, movable** | A panel you drag by its handle (double-click: back to its place) and collapse to the active favorite. |

## The list

**Show** is **My favorites** (default: the newest Opus, Sonnet, Fable and Haiku) or **All models** (every row of Claude's own model menu). Drag an entry or use the arrow keys to reorder.

- **Model:** a fixed version, or **Latest**, which follows the newest model of that family (of two rows of one version, the one without "1M"). With **Keep effort** a click leaves the effort to Claude; a fixed effort is set together with the model. A model can be listed once per effort.
- **Custom models** are listed under their full name and never count as a version of Opus, Sonnet, Fable or Haiku.
- **Effort level:** sets only the effort. Shown while the current model offers it.
- **Ultracode:** switches Ultracode on and off, or picks it as an effort level where Claude lists it as one. Shown while the current model offers it.
- **Divider** and **line break:** layout only. A divider with no button on one side is left out.

A grayed-out model says why on hover. The settings page learns the models from the bar, so the list is empty until the bar was shown once.

## What a click does

The same as a pick in Claude's own model menu:

- The model becomes the default for new sessions. An effort is saved as the default where Claude's menu would save it too: not Max, and not in a session that runs another model than your default.
- In a running session Claude may ask "Switch model?" first. A fixed effort waits for your answer: it is set once you confirm and dropped when you cancel.
- A newer click on the bar, or a pick in Claude's own menu, replaces one that is still waiting.

## Limits

- Only the message input of the Code tab: its start page and a session. Scheduled tasks and project pages have no bar, because their selector sets the model of the task or the project.
- Only the main window: a session in a pop-out window has no bar.
- The bar exists on claude.ai pages and in 3P mode. It reads remote claude.ai code, so a change there can make it disappear until the next update.

## Config

`claude-desktop-extra.json` (written by Settings) or `claude-desktop-extra.jsonc` (wins and locks the setting):

```jsonc
{
  "modelFavorites": true,
  "modelFavoritesView": {
    "position": "above",       // "above", "inline" or "float"
    "mode": "selected",        // "selected" or "all"
    "clawdSpace": false,       // keep room for the mascot
    "items": [
      { "id": "latest:opus", "effort": "high" },
      { "id": "latest:haiku" },
      { "id": "divider" },
      { "id": "effort:low" },
      { "id": "ultracode" },
      { "id": "break" }
    ]
  }
}
```

An `id` is a model id, `latest:opus` / `latest:sonnet` / `latest:fable` / `latest:haiku`, `effort:<level>`, `ultracode`, `divider` or `break`.

## Log lines

`claude-patches.log` has `[model-favorites] installed ...` and `[model-favorites] refresh: modelFavorites=...` from the main process. The page logs `[cdb-model-favorites] <key>: ...` to `claude.ai-web.log` and `claude-patches.log`:

| Key | Meaning |
|---|---|
| `click` | A click changed nothing, with the reason: the app refused it, the model did not change, or the model button is gone |
| `switch-failed` | Claude's own handler threw |
| `no-props` | The model selector no longer carries its model list and handlers; no bar |
| `no-composer` | A selector was found, but none that belongs to a session composer; no bar |
| `inline-no-row`, `inline-narrow` | No row, or no room, next to the model button; the bar is above the input |
| `covered` | A press on a button of the bar landed on another element, which is named |

Every key but `click` and `switch-failed` is logged once per page.

## Tests

`node scripts/tests/community/test-model-favorites.mjs` (main module, settings wiring, the compiled patch, headless Chromium suites on a composer shaped like claude.ai's, and with `tmp/ion-dist` present the upstream shapes the page script relies on).
