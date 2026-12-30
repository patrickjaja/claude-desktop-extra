# Instruction presets

Opt-in Community feature: Settings -> Extra -> Community -> Chat -> **Instruction presets** (off by default). The switch and every change to a preset apply at once in open pages, without a restart. Save several texts for Claude's **Instructions for Claude** field and switch between them from a menu beside that field.

Patch: [`add_feature_prefs_presets.nim`](../patches/community/add_feature_prefs_presets.nim). Anchors: [baseline/PREFS_PRESETS_ANCHORS.md](../baseline/PREFS_PRESETS_ANCHORS.md).

> **The instructions belong to your account.** Choosing a preset replaces them on all your devices. Presets are stored in a plain file on this computer, and the claude.ai page can read them (the settings page and the menu are part of it), also while the switch is off: do not put passwords or keys in them.

## Use

In Settings -> Extra -> Community -> Chat, press **Edit presets** in the **Instruction presets** row. This works with the switch off, too.

- **Add preset** opens an empty form with a name and a text, **Edit** the form of an existing one. Nothing is stored before **Save preset**.
- **Save current text as preset** reads the **Instructions for Claude** your account has now and puts them into a new preset; you give it a name. It only reads the account.
- **Delete** asks for a second click. When the file has two presets with the same name, only the first is used; after deleting it the second one appears, and the editor says so.

If a preset was changed in another window or in the file while you had the editor open, **Save preset** and **Delete** change nothing and say so. What you typed stays in the form: **Save preset** once more replaces the newer text, **Cancel** shows it.

On Anthropic's settings page with **Instructions for Claude**, a **Presets** button with the small rainbow Extra mark stands beside the field. Its menu lists your presets, with a check mark on the one that is in use. Choose one to replace the text. After the save a notice says "Saved. New chats use this text.", and the field shows the new text. If the field could not be renewed, the notice says so, the button reads **Presets - reopen Settings**, and every choice is refused until you have closed and reopened Settings: an edit in the old text would replace the preset.

Nothing is written to your account until you choose a preset in this menu.

## Before something is lost

The menu asks **Replace** or **Cancel** first when

- the current text is not saved as a preset, or
- your account links Cowork's global instructions with these, and they are in neither the current text nor the chosen preset, or cannot be checked.

If your account links Cowork's global instructions with these and they are set, choosing a preset replaces both by design. The menu asks first only when Cowork's text is in neither the current instructions nor the preset. This case has not been tested on a live account yet.

A preset with an empty text clears the field; the menu says "clears the text".

## When a choice is refused

A notice says why, and nothing is changed:

- the field has changes you have not saved (save or discard them first),
- your organization has locked the instructions (a locked field gets no button at all),
- the preset is longer than your account allows,
- the field does not show your account's current text (close and reopen Settings),
- your account never had instructions saved: save any text in the field once,
- another account is open than the one you started with ("Another account is open now. Nothing was changed."),
- the text was changed somewhere else in the meantime ("Nothing was replaced. Choose again.", or close and reopen Settings first when the notice says so),
- claude.ai did not accept it: "claude.ai refused the change (HTTP 400). Nothing was saved.", with the number it answered, or that your organization may have locked the instructions.

If you switch accounts while a preset is being saved, the notice says "Saved to the account that was open when you chose the preset. Another account is open now."

When claude.ai gives no clear answer to a save, the notice says so: close and reopen Settings to see which text is there.

## Limits

- Up to 50 presets, names up to 80 characters, texts up to 32768 characters each and 262144 characters for all of them together. Your account's own limit applies when you choose one. An entry in the file without a name or text, with a name already used, or over a limit is left out; the editor says how many there are and leaves them in the file.
- **Pop-out windows** are not covered.
- **Third-party inference (3P):** no button. The field belongs to a claude.ai account.

## Not yet tested in a live session

- choosing a preset on an account whose Cowork instructions are set and linked,
- a field locked by an organization,
- an account that never had instructions saved,
- switching accounts while a preset is being saved,
- whether claude.ai refuses an edit made in an outdated field (the reason for the "reopen Settings" warning).

## Switch off

The button is removed. The settings page is Anthropic's own again, and your account keeps the text it has. Your presets stay in the config file, also after **Reset this page** and **Reset all Extra settings**.

## Config

`claude-desktop-extra.json` (written by Settings) or `claude-desktop-extra.jsonc` (wins as a whole: with `preferencePresets` there, the switch and the presets can only be changed in that file), in the profile's folder:

```jsonc
{
  "preferencePresets": {
    "enabled": true,
    "presets": [
      { "name": "Short answers", "text": "Answer in as few words as possible." }
    ]
  }
}
```

A change made in the file by hand takes effect when the page is loaded again, for example after a restart.

When `preferencePresets` holds something else than this form, the editor and the switch change nothing and name the file to fix.

**Reset this page** removes only `enabled`. In `claude-desktop-extra.jsonc` the whole key goes when nothing else is in it, so that the presets in `claude-desktop-extra.json` count again.

## Troubleshooting

`claude.ai-web.log` (and `claude-patches.log`) has `[cdb-prefs-presets] <key>: ...` once per page and key when something was not as expected. Normal events, such as a saved preset (`applied`), most refused choices or a lost connection, are in `claude-patches.log` only. Only lengths and error codes are logged, never a name or a text.

| Key | Meaning |
|---|---|
| `field`, `place` | The instructions field, or a place for the button, was not found |
| `row-text` | The page has changed; the button stands after the group title instead |
| `read-...`, `write-...` | claude.ai refused, failed or answered unexpectedly |
| `refused-...` | A choice was refused for the reason shown in the notice |
| `page-client`, `page-profile` | The field could not be renewed after a save; the button then asks to reopen Settings |
| `cowork-local` | Cowork's instructions on this computer could not be read |
| `cowork-set` | A save turned Cowork's never-set instructions on the account into a text |
| `presets-unread`, `ask-no-button` | The menu could not be filled, or the question could not be shown; nothing was changed |

Presets left out of the list are counted as `[prefs-presets]` in `claude-patches.log`.
