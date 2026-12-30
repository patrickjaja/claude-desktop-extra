# Instruction presets: anchors

Patch: [`add_feature_prefs_presets.nim`](../patches/community/add_feature_prefs_presets.nim). Main process: [`js/prefs_presets_main.js`](../js/prefs_presets_main.js). Page script: [`js/prefs_presets_page.js`](../js/prefs_presets_page.js), run by the chat page kit ([CHAT_FEATURES_ANCHORS.md](CHAT_FEATURES_ANCHORS.md)). Harness: [`test-prefs-presets.mjs`](../scripts/tests/community/test-prefs-presets.mjs).

The patch's only build-time anchor is the bundle's leading `"use strict";` (missing: the build fails). Everything below is remote claude.ai code. **Rows were read from code on 2026-12-29 (ion-dist of v20.3155.2). "Live" marks what was seen in the desktop app 20.3155.2 on 2026-12-30 (two live runs, "run 2" and "run 3"). Also live: the place of the button, the menu, the focus with mouse and keyboard, Escape and presses outside, the profile's fields.** Minified names apply to that version only.

Every line reads `[cdb-prefs-presets] <key>: ...` and holds lengths, status numbers and error codes, never a name or a text. **A warning means that the page, the bridge or the server was not as expected**; it goes to `claude.ai-web.log`, once per page and key, and to `claude-patches.log` when the Extra bridge is present. A normal event goes to `claude-patches.log` only (which drops repeated lines). The harness pins the list.

| Channel | Keys |
|---|---|
| Warning: an anchor | `field`, `place`, `row-text`, `page-client`, `page-profile`, `applied-outdated`, `refused-other-text`, `ask-no-button`, `presets-unread` |
| Warning: the bridge, the server or our own script | `cowork-local`, `cowork-set`, `read-http`, `read-shape`, `write-http`, `write-refused`, `write-shape`, `refused-hash`, `error`, `refused-script` (a script of the page pressed an entry or an answer) |
| Normal | `applied`, `applied-draft`, `applied-elsewhere`, `already-active`, `write-changed`, `write-network`, `read-network`, `read-none`, `refused-busy`, `refused-no-field`, `refused-disabled`, `refused-draft`, `refused-account`, `refused-too-long` |

`refused-other-text` can also be a text changed on another device; the page cannot tell the two apart.

## Where the button goes

| Anchor | Read in | Used for | Warning key when missing |
|---|---|---|---|
| `textarea#conversation-preferences` | `cbed0da89` (`Bo`) | the field | `field`, after 4 s on the personalization page. Also logged when the organization turned the text off and it is empty, or when it did not load: upstream draws no field then |
| textarea `disabled` | `cbed0da89` | locked by the organization: nothing is drawn or sent | - |
| `[data-settings-row]` around it, `[data-settings-text]` in the row | `ca70367aa` (`Fj`) | the button is the last child of the parent of `[data-settings-text]` | `row-text` (the button stands after the group title instead) |
| `section`, `[data-settings-group-title]` | `ca70367aa` | second choice for the button | `place`, after 4 s: no button |
| at least one shown `[data-settings-group-title]` | `ca70367aa`; **live**: an Extra page hides Anthropic's page and leaves the address | without one the field is not missed: our Extra page is on the screen (a false alarm seen in run 3) | - |
| path or hash `settings/personalization`; `[data-testid="personalization-settings"] [aria-current="page"]` | section list in `shared-1`; the test id by the pattern in [SETTINGS_NAV_CAPTURE.md](SETTINGS_NAV_CAPTURE.md) | only to know that a missing field is worth a warning | - (when both move, `field` is never logged) |
| `[role="dialog"]`, else `main` | as for Quick write | the watched part of the page | - (falls back to the body) |

## How the field behaves

| Assumption | Read in | If it is wrong |
|---|---|---|
| The form saves on `blur` unless the text is unchanged, a conflict is shown, the focus stays in the form, or the text is empty AND the field is still the document's active element (only the window lost the focus). So an EMPTIED field is saved, and the account cleared, when the focus moves elsewhere in the page; a non-empty draft is also saved when only the window loses the focus | `cbed0da89` (`Zz`, `M`, `r_`) | the mouse rules are stricter than needed |
| `button[type="submit"]` exists in the form only for a changed text | `ca70367aa` (`ju`) | always there: every switch is refused (`refused-draft`). Never there: a draft is still refused because the texts differ (`refused-other-text`). It stays while upstream is saving, so a choice then is refused as a draft |
| Only the organization's policy disables the textarea | `cbed0da89` (`DV`) | the notice names the wrong reason |
| One field with this id is shown at a time | `cbed0da89` (`YQ`) | several: any of them locked or with a Save button refuses the choice |
| A clean field shows the server's text unchanged | `cbed0da89` (`y=g?.text??m`) | every switch is refused (`refused-other-text`) |
| **Live:** the field does not load again by itself: `visibilitychange` sends nothing, the query has `refetchOnWindowFocus: false` and a stale time of 12 h. Reopening Settings sends a GET | run 2 | - |
| **Live:** the server stores a text without its trailing spaces (41 code points sent, 39 stored) and answers with what it stored. Leading and inner blanks, and other trailing ones such as line breaks: NOT measured | run 3 | we send a preset as it is, take the stored text from the answer, and ignore blanks at both ends when a preset is compared with the account, at the end only when the field is. A server that changes inner blanks ends in `write-shape` |
| Upstream's own save puts the answer into the query client (`setQueryData(["account_profile", <account>], ...)`, then `invalidateQueries`), and the field shows what is there | `shared-160` (`l7`, `$jK`), `cbed0da89` (`y=g?.text??m`) | our renewal does nothing, the field keeps the old text, and the user is told (`applied-outdated`) |
| The client is the prop `client` of the provider's component, or `value` of its context, above the field | `vendor-query` (`Vi`) | `page-client`: the user is told to reopen Settings |
| Exactly one entry under `["account_profile"]` is in use | `shared-160` (`Oq`, `zh`) | `page-profile`: none is written to; the page is asked to load again, and only if the field does not follow is the user told |
| The entry's key holds the account's id | `shared-160` (`Oq`) | our answer could go into another account's entry. Upstream notes the account and a counter of account changes when it sends, and puts an answer into the copy only under that account and only while the counter stands (`je`, `LH`, `$jK`). We compare the key at the choice, before the write and after it |
| `requestAnimationFrame` runs its second callback after the first frame is on the screen, and not at all in a hidden window | browser behaviour, blocked page tried in Chromium | the question's 600 ms begin too early, or only once the window is shown (intended) |
| Settings is a modal Base UI dialog: only a press on its backdrop closes it, nodes added to `body` later do not count as outside, and it does not pull the focus back | `vendor-frame` (`uD`, `ci`, `AN`) | a press in our menu closes Settings, or the keyboard cannot enter the menu |

## The field after our save

What upstream does with a field that still shows the old text (read from the loaded script of the live page, run 3, 2026-12-30, and from `cbed0da89` of 20.10192.0, which have the same shape):

- **Focus and leave, unchanged:** nothing. `onBlur` saves only a text that differs from the query's.
- **An edit, then leave:** `PUT` with old text plus edit, the union keys, and `base_conversation_preferences` = the text the edit started from, here the old one. (The bundle of 20.3155.2 sent no base.)
- **When the server answers `instructions_changed_since_read`,** upstream reads the newer text from `error.details.profile`. If that is one of its own earlier saves it tries again with it as the base; otherwise it keeps the draft and shows the newer text beside it.

**Open: does the server refuse an old base?** The one try (probe 10a) had a new text equal to the stored one and was answered with 200, which proves nothing. Until it is known we go by the worse case: an edit in an outdated field, or saving a draft that was typed during our save, can replace the preset. That is why both notices keep their warning.

Therefore our save renews the page's own copy from the server's answer, as upstream's save does, and then looks at the field itself. The sign it waits for is a mutation: React writes a new text into the textarea's content as well (run with upstream's own React, 2026-12-30; **live** in run 3: after each of four saves the field changed by itself, in the same moment as the notice). Without one the wait ends after 3 s, and not while the window is hidden. The field shows the new text ("Saved. New chats use this text."), or it holds an edit the user made meanwhile (`applied-draft`), or it still shows the old text (`applied-outdated`), or it belongs to another account by now (`applied-elsewhere`). When it still shows the old text, the button reads "Presets - reopen Settings" until Settings is reopened, and every choice is refused, because the field differs from the account.

## Who may press, and who can read the presets

- **Only a user's press leads to a save.** An entry, "Replace" and "Cancel" take trusted events only (`event.isTrusted`), and the press on an answer must be trusted from its start. A press driven by a script (`element.click()`, a dispatched `pointerdown`, `click` or `keydown`) is refused without a read or a write and logged as `refused-script`; it can open the menu, which only reads. Mouse, touch, keyboard and assistive tools make trusted events (an AT-SPI press was tried in Chromium 159: `pointerdown mousedown pointerup mouseup click`; in the app it is still open, probe 9). DevTools' `Input` domain does as well, so test automation over it works; `element.click()` from the console does not.
- **The list is not handed to the page with the switch.** The kit's options hold only a number that changes with the list. The script reads the list when the menu is opened, through `cdbExtra.prefsPresetsRead()`, and keeps it in its own scope until the settings page is left. So nothing is in pages without the menu open, and nothing in `__cdbChat._shared`. What stays: a script of claude.ai in the main window can call that bridge itself, at any time and with the switch off, as it can call the rest of the settings bridge; and while the menu is open the names are in the document.
- **A changed list** closes the menu or the question and calls off a choice whose write was not sent, silently. A write that was sent is finished and told; the text it saved is then no preset any more, and the menu says so.

## Requests

A `404` is an account without a profile. Upstream takes it as empty; we refuse (`read-none`) and ask the user to save once by hand. That this cures it is **inferred**; probes 5 and 11 check it.

| Request | Fields | Log key |
|---|---|---|
| `GET /api/account_profile` | `conversation_preferences` (string; `null` counts as empty, a missing key is refused), `cowork_instructions_union`, `cowork_global_instructions`, `conversation_preferences_cloud_max_chars` (else 32768) | `read-network`, `read-http`, `read-shape` |
| `PUT /api/account_profile` | `conversation_preferences`, `base_conversation_preferences`; with the union flag, unless Cowork's field was never set, also `cowork_instructions_union: true` and `cowork_global_instructions_sha256` | `applied`, `write-changed` (only with the code `instructions_changed_since_read`, below 500), `write-refused` (403, or `permission_error`), `write-http`, `write-network`, `write-shape`. No answer and 500 or above claim neither outcome |

## Cowork's instructions

With `cowork_instructions_union` the served `conversation_preferences` is the union of both texts, a save replaces both, and the hash proves that the writer saw Cowork's text. Read from the app's own implementation of the endpoint for third-party mode (`index.chunk-cd9rah4i.js`); that claude.ai does the same is inferred.

**NOT measured: a switch on an account whose Cowork text is set.** Our save then carries the union flag and the hash of that text, as upstream's own save does, and by the reading above it replaces the instructions AND Cowork's text with the preset. That is by design. The menu asks first only when Cowork's text is in neither the current instructions nor the preset. All live saves were on an account whose Cowork entry is `null`. Probe 11 (a linked account) would show it.

What a save says about Cowork, with the union flag on. Neither side ever sends `cowork_global_instructions` itself:

| `cowork_global_instructions` in the profile | Ours | Upstream's own save (`Uy`, `O4(e ?? "")`) |
|---|---|---|
| `null` (never set; **live** on an account on which it was never set) | neither key | the flag and the hash of `""` |
| missing | neither key | the flag and the hash of `""` |
| `""` | the flag and the hash of `""` | the same |
| a text | the flag and its hash | the same |

A save without the two keys is a form upstream sends as well (when its hash fails). **Live (run 3, 2026-12-30): `null` survived four of our saves**, and a console PUT with the same two keys. What upstream's own save does to a `null` is still open: probe 11. When an answer turns "never set" into a text, `cowork-set` is logged.

| Anchor | Read in | Used for | Warning key |
|---|---|---|---|
| `cowork_global_instructions === null`: never written to the account | `ced6780ff` (`Os`: upstream then offers to import the local text) | the local text is read before the question | - |
| `window["claude.web"].CoworkMemory.readGlobalMemory()` -> promise of a string, or `null` without a file; it throws when the file cannot be read or there is no account | `mainView.js`, `index.chunk-cd9rah4i.js` (`Nos`) | Cowork's text on this computer. Read only, on a choice only | `cowork-local` (missing, thrown, another type, no answer for 5 s): counts as unknown, and the question says so |

`writeGlobalMemory` on the same bridge is never called.

`base_conversation_preferences` is sent by the live settings field and by the one of 20.10192.0, and by the instructions card in a chat (`cbcf56723`); the settings field of 20.3155.2 sent none. The settings field, after a save with the union flag, also empties this computer's copy of the Cowork global instructions through the desktop bridge (`cbed0da89`, `CH`, behind the gate `355980873`). We do not; the next local Cowork session empties it as well once the account holds a string (`index.chunk-mqj4nwi9.js`, `Se`).

Known gap: the user leaves a draft, upstream is still saving it, the user returns, undoes the edit by hand (the field is clean again) and chooses a preset. Our text is written, then upstream's late save, replaces it, unless the server refuses its old base (open). Rare; the lost text is a preset.

After a save: `applied`, then `applied-draft`, `applied-outdated` or `applied-elsewhere`; `cowork-set`. Refusals before a write: `refused-busy`, `refused-no-field`, `refused-disabled`, `refused-draft`, `refused-account`, `refused-other-text`, `already-active`, `refused-too-long`, `refused-hash`, `ask-no-button`.

## Live probes, in this order

Stop at the first failure. In DevTools of the claude.ai view. No recipe prints a text.

**During the whole run no other window, app or browser tab may have Settings open.** Its field would keep the old text, and an edit there would replace what was saved.

**Never leave a draft in the field before step 11.** Upstream saves it when the field or the window loses the focus, with the union flag and the hash of `""`; deleting the character again is a second save of that kind. On an account whose Cowork entry is `null` that is exactly what step 7 has to measure first.

**Read only:**

1. Anchors. Settings, page with "Instructions for Claude", field not touched. Expected: `[1, false, true, true, true, false]`, then the address and whether the nav marks the page (live: `/new`, `#settings/personalization`, `false`; the hash is enough).

```js
(() => { const f = document.querySelectorAll("textarea#conversation-preferences"), r = f[0]?.closest("[data-settings-row]"); return [f.length, f[0]?.disabled, !!r, !!r?.querySelector("[data-settings-text]"), !!f[0]?.closest("section")?.querySelector("[data-settings-group-title]"), !!f[0]?.closest("form")?.querySelector('button[type="submit"]'), location.pathname, location.hash, !!document.querySelector('[data-testid="personalization-settings"] [aria-current="page"]')] })()
```

   Do not type into the field here: what a draft does belongs to step 11.

2. The profile and the local text. Expected: `200`, `"string"`, `true` (the clean field shows the server's text; `false` means every switch would be refused), a boolean, the kind of Cowork's field (`null`, `""` or `text`), whether it is contained in the instructions, a number or `undefined`, and the length of the local text (`null`: no file). **Stop when Cowork's field is `null` and the local length is above 0: a write can cost that text. Save it to a file first.**

```js
(async () => { const r = await fetch("/api/account_profile"), p = await r.json(), c = p.cowork_global_instructions, f = document.querySelector("textarea#conversation-preferences"); let l; try { l = (await window["claude.web"].CoworkMemory.readGlobalMemory())?.length ?? null } catch (e) { l = "failed" } return [r.status, typeof p.conversation_preferences, f?.value === p.conversation_preferences, p.cowork_instructions_union, c === null ? "null" : c === "" ? '""' : typeof c, !!c && p.conversation_preferences.includes(c.trim()), p.conversation_preferences_cloud_max_chars, l] })()
```

3. With the feature on: the button stands at the right end of the row, in light, dark and a narrow window. With the field focused and **unchanged**, a mouse press opens the menu and the caret stays in the field (typing is not needed; to read `document.activeElement`, start `setTimeout(() => console.log(document.activeElement.id), 6000)` first). A press inside the menu, and one outside it, leaves Settings open. Escape closes only the menu. Enter on the button moves the focus into the menu and it stays there. Once with a screen reader or another assistive tool: its press works on our button and on an entry. Choose only the preset with the check mark ("Already active.", nothing is written). Its press on Replace belongs to probe 9.
4. DONE 2026-12-30: `visibilitychange` loads nothing. Instead, with the feature on, a clean field and Settings open: is a query client above the field? Expected: `[true, 1, true]` (found, one profile in use, it holds what the field shows).

```js
(() => { const f = document.querySelector("textarea#conversation-preferences"), ok = c => typeof c?.getQueryCache === "function" && typeof c.setQueryData === "function", h = __cdbChat.fiberProps(f, p => ok(p.client) || ok(p.value), 5000)[0], c = h && (ok(h.client) ? h.client : h.value), q = c?.getQueryCache().findAll({ queryKey: ["account_profile"] }).filter(q => q.state.data && q.isActive()); return [!!c, q?.length, (q?.[0]?.state.data.conversation_preferences ?? "") === f.value] })()
```

5. An organization that locks the field: no button, with and without a text. An account that never had instructions: is the key `""`, `null` or missing (missing is refused as `read-shape`), or is the answer a 404? Look only, without typing. That one save by hand cures a 404, as our notice says, needs a write: it belongs to probe 11.

**WRITES to the account. Each step needs the account owner's consent: it writes to the account.** First write down the state found: `conversation_preferences` (to a file), and whether `cowork_global_instructions` is `null`, missing, `""` or a text (a text to a file as well). **The restore target is the state found, `null` included. If `null` cannot be restored, stop and report it.** After EVERY step run recipe 2 and compare Cowork's entry before going on. Note status AND error code of every answer (`[cdb-prefs-presets] write-...: HTTP <status> <code>` in `claude-patches.log`, or the answer in the Network tab).

**Condition for step 7, in plain words.** Once the account's Cowork field is a string, even an empty one, the next local Cowork session on EVERY computer and in EVERY profile of this account empties the Cowork instructions file stored there (read from `index.chunk-mqj4nwi9.js`, `Se`). Recipe 2 sees only the profile it runs in, so it says nothing about other computers. Nothing is known that sets the field back to `null`. Step 7 needs the account owner's consent to this, and every other computer with such a text must have a copy of it first.

6. DONE 2026-12-30: only the two keys, nothing about Cowork, nothing left the page. NO WRITE YET: the request of our save, read unsent. Paste this, choose a preset, read the line. Expected on an account whose Cowork entry is `null`: the keys `conversation_preferences,base_conversation_preferences` and nothing about Cowork. Our notice then says that claude.ai did not answer as expected. Reload the window before step 7: that removes the hook.

```js
(() => { const f = window.fetch; window.fetch = (u, o) => { if (o?.method !== "PUT" || !String(u).includes("account_profile")) return f(u, o); const b = JSON.parse(o.body); console.log("NOT SENT", Object.keys(b).map(k => k + ":" + (b[k] === true ? "true" : String(b[k]).length)).join()); return Promise.reject(new Error("held back")) }; return "armed" })()
```

7. DONE 2026-12-30: one PUT, 200, `null` stayed, the field followed. WRITES. One save: choose a preset with a short text. One PUT; note its status and the answer's keys and lengths. The field shows the new text at once. **Then recipe 2: is Cowork's entry what it was?** When `null` became `""` or a text, `cowork-set` is in the log: STOP and report, do not go on. **When the save is refused, with any status: STOP as well**, note status and code, and do not follow a notice that says "Choose again". The body leaves out the union keys, and the server may not take that form.
8. DONE 2026-12-30: one PUT, 200, `null` stayed. WRITES. Restore the text with a preset that holds it (or the empty preset), and check Cowork's entry again.
9. DONE 2026-12-30: one PUT each, 200, `null` stayed, the question and Replace worked; the server trimmed two trailing spaces. The assistive tool is open. WRITES. A second switch at once, then the empty preset: one PUT each, the field follows each time. An assistive tool's press on Replace, if one is at hand.
10. a) TRIED 2026-12-30 as written: 200, nothing changed, so **it is still open whether the server checks the base**: a new text equal to the stored one may pass any check. To settle it, the new value must differ from the stored text (a separate yes, and the text is replaced if the base is ignored). WRITES if the server ignores the base. From the console, a PUT whose body is exactly `{conversation_preferences: <current text>, base_conversation_preferences: <a wrong text>}` and nothing else, no union keys. The new value is the current text, so that a server that ignores the base changes nothing. Expected: a refusal; note status and code.

```js
(async () => { const p = await (await fetch("/api/account_profile")).json(), r = await fetch("/api/account_profile", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversation_preferences: p.conversation_preferences, base_conversation_preferences: p.conversation_preferences + " (wrong)" }) }), a = await r.json().catch(() => null); return [r.status, a?.error?.type, a?.error?.details?.error_code, Object.keys(a ?? {}).length] })()
```

    b) DONE 2026-12-30: right notice, menu open again, no PUT left the page. NO WRITE. The conflict through the menu is faked, not made: paste this, choose a preset. Expected: "changed somewhere else", one GET of the page, the field as before, the menu again. Reload the window afterwards.

```js
(() => { const f = window.fetch; window.fetch = (u, o) => o?.method === "PUT" && String(u).includes("account_profile") ? Promise.resolve(new Response('{"error":{"details":{"error_code":"instructions_changed_since_read"}}}', { status: 409 })) : f(u, o); return "armed" })()
```

11. OPEN. WRITES, last, and only with a separate yes when step 7 left `null` in place, because it is upstream's own save and sends the flag and the hash of `""` also for `null`. Paste this FIRST, then click into the field, type one character and wait: `true true` after 6 s (a Save button while there is a draft, the field had the focus). Then press the field's own Save button. Note the body's keys, extra headers and the answer, and check Cowork's entry: a `null` that turns into `""` here is upstream's doing; report it. On other accounts, when there are any: one with a Cowork text (repeat 6 to 8), and one that answered 404 in probe 5 (does one save by hand cure it?).

```js
setTimeout(() => { const f = document.querySelector("textarea#conversation-preferences"); console.log(!!f?.closest("form")?.querySelector('button[type="submit"]'), document.activeElement === f) }, 6000)
```

At the end restore the state found and compare the lengths and Cowork's entry.

Last checked: 2026-12-30: code of 20.3155.2 and 20.10192.0, live runs 2 (read only) and 3 (writes: probes 7, 8, 9 and 10a).
