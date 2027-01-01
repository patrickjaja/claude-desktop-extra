# Model favorites: anchors

Feature: [docs/model-favorites.md](../docs/model-favorites.md). Patch: [`add_feature_model_favorites.nim`](../patches/community/add_feature_model_favorites.nim). Page script: [`js/model_favorites_page.js`](../js/model_favorites_page.js).

The patch's only build-time anchor is the bundle's `"use strict";` prologue (falls back to the head). Everything below is remote claude.ai code, read at run time and logged as `[cdb-model-favorites] <key>`.

**Last checked:** 2026-12-30 against v20.10192.1, in the local `ion-dist` copy of the claude.ai SPA. Minified names are version-specific. **Re-checked on v20.12914.0 (2026-12-31), code only:** every recipe gives the same count; only local names moved (`defaultWritten:!_v(h,e)`, `zP(Q,"1M",...)`), and the harness passes with 109 checks. `test-model-favorites.mjs` finds the shapes marked (pinned) in `tmp/ion-dist` by structure and fails when one is gone.

Run the recipes from the repository root with GNU grep:

```bash
q() { grep -aohE "$1" tmp/ion-dist/assets/v1/*.js | sort | uniq -c | cut -c1-300; }
```

## The selector

| Anchor | v20.10192.1 evidence | Used as | Recipe |
|---|---|---|---|
| Trigger (pinned) | The design system's selector button carries `data-cds="ModelSelector"`; the open menu carries it too, and so do Chat and forms | `TRIGGER`; a trigger counts only with a message input among its 10 nearest ancestors | `q '"data-cds":"ModelSelector"'` (6) |
| Props contract | The selector's root gets `catalog`, `state`, `onStateChange`, `onBeforeStateChange`, `effortToggle`, `disabled` | `selectorProps()`: the nearest fiber within 40 levels with `catalog.models`, `state.model` and `onStateChange` (depth 29 measured live) | `q 'effortToggle:[A-Za-z0-9_$]+,'` |
| Action kinds (pinned) | `{kind:"model",modelId}`, `{kind:"effort",effort}`; a third kind, `mode`, is not used | `dispatch()` | `q '\{kind:"(model\|effort)",[a-zA-Z]+:[A-Za-z0-9_$.]+'` |
| Order of a pick | `onBeforeStateChange(next, action)`, sync or a promise; only `false` refuses, and a superseded pick is not applied. Then `onStateChange(next, action)` | `dispatch()` | - |
| `onStateChange` on the Code tab (pinned) | Ignores the next state. Model: `onModelPick(modelId)`. Effort: `_v(a.skipEffortDefaultWrite,e)\|\|S(e,...),a.onEffortPicked?.(e)` - the default is written first, then the pick is reported | Always called, also in the empty-handler state | `q '[A-Za-z0-9_$]+\([A-Za-z0-9_$]+\.skipEffortDefaultWrite,[^;]{0,120}'` (1) |
| Empty handlers (pinned) | Until the menu was open once in a session: `!C&&!a.children&&{onModelPick:Nt,onEffortPicked:Nt}`, `Nt` an empty function. The start page passes `children` and is not affected | `heldHandlers()`: the first props where both handlers are the same function, then the first above them where they differ | `q '\{onModelPick:([A-Za-z0-9_$]+),onEffortPicked:\1\}'` (1) |
| `defaultWritten` (pinned) | `ze=...e=>{Re&&e===Ae\|\|f(e,{defaultWritten:!_v(m,e)})}`, `m` = the selector's `skipEffortDefaultWrite`: a boolean or a function of the effort, `function _v(e,t){return typeof e=="function"?e(t):!!e}` | `pickHeldEffort()` passes the same value to the real handler | `q 'defaultWritten:![A-Za-z0-9_$]+\([^)]*\)'` (1) |
| Default gap | After a model pick the host passes `skipEffortDefaultWrite: true` while its saved model still differs from the shown one: `Q=M\|\|a.skipEffortDefaultWrite` (21 to 61 ms measured live), then the function again. An effort picked inside that gap is not saved as the default | `readyForEffort()` waits for it, at most `DEFAULT_MS` | - |
| Lead effort | `thinking.effort_lead` `{id, runs_at}`: the model's own "automatic" entry, reported as `runs_at` | `pickHeldEffort()` | `q 'runs_at:[a-z],\.\.\.[a-z]'` |
| Model rows (pinned) | `section` is `main`, `overflow`, `legacy` or `deprecated`; the menu lists the first two. A "Default" row has the id `default` or, in the Scheduled form (seen live), `__default` | `offered()`, also for the list stored for Settings (`localStorage` `cdbModelFavoritesCatalog`) | `q 'section:e\}\)=>e==="(main\|overflow)"'` (2 and 2) |
| Family names | First-party rows are `Opus 5.6`, `Fable 5.2`, `Sonnet 5.6`, `Haiku 5.5` (seen live). The Code selector puts the suffix into the row's name: ``if(i.supports_1m_context){let e=zP(X,"1M","0tdTmF40hs");o({name:`${i.name} ${e}`})}``, translated ("1M", "1 M", "1 jt"); the flag stays on the row | `familyOf()`, and `modelFavoritesFamily()` in `js/extra_settings_page.js` (stored flag `long`): the suffix is cut from flagged rows only | `q 'supports_1m_context\)\{let.{0,80}'` (1) |
| Ultracode | `effortToggle` `{label, disabledReason, checked, onCheckedChange}` only while Ultracode is a separate switch; else it is an effort option with the id `ultracode`, or not offered | `ultracode` entries | `q '"ultracode"'` |

## Which selector is the composer's

The same selector sits in forms (Scheduled task, project, place/model/effort pickers), where it sets the model of that form. The composer's host component is the only one that knows the saved model:

`uZ(zed,{scope:N,sessionRef:F,...,startedHere:E,savedModel:l.rawStickyModel,composerModelConfig:...,onModelPick:l.selectModel,onEffortPicked:V,...})`

`isComposer()` takes the selector when a fiber above it has `savedModel`, `onModelPick` and `onEffortPicked`. Recipe (pinned): `q 'startedHere:[A-Za-z0-9_$]+,savedModel:[A-Za-z0-9_$.]+'` (2: the call and the component).

`placement` cannot tell them apart: the composer passes `composer` or `row` (`q 'placement:[A-Za-z0-9_$]+\?"row":"composer"'`) and its start page `chin`, while forms and project rails pass `row`, `chin` and `rail`.

**Project page:** its composer uses a selector of its own (`placement:"row"`, `skipEffortDefaultWrite:!0`, a host with `projectId` and `rail`, no `savedModel`). As a second check the script skips the routes below.

## Page and dialogs

| Anchor | v20.10192.1 evidence | Used as | Recipe |
|---|---|---|---|
| Code routes | `/epitaxy`, `/epitaxy/$sessionId`, `/code/...`; `epitaxy/project/$projectId`, `epitaxy/projects/browse`, `epitaxy/scheduled`, `epitaxy/scheduled/new`, `epitaxy/scheduled/$taskId` | `CODE_ROUTE`: `/epitaxy` and `/code` without `project`, `projects`, `scheduled` and `routines` | `q 'path:"epitaxy[^"]*"'` |
| "Switch model?" | A confirmation dialog below `onModelPick`, like the leave-Claude question: both are the shared component `VC`, which renders `"data-cds":"ConfirmationDialog"` with `alert:!0`. A toast has a dialog role inside `[data-cds="Toast"]`; a closing dialog has `data-closed` or `data-ending-style` | `QUESTION`, `asking()`: one that opened after the click keeps the wanted effort waiting | `q '"Switch model\?"'` (2), `q '"data-cds":"ConfirmationDialog"'` |
| Open menu | `aria-expanded="true"` on the trigger | Ends a waiting pick (`current()`), as does a press on the trigger | - |
| Mascot | `[data-page-clawd="resident"]` on the start page; other places use an empty value | **Keep room for Clawd** | `q '"data-page-clawd":"[a-z]*"'` |

## Warning keys

| Key | What moved |
|---|---|
| `no-props` | The trigger is there, its props contract is not (30 scans in a row) |
| `no-composer` | Selectors with props, but none below a `savedModel` host (30 scans in a row) |
| `click` | "the model did not change" on every first click in a session: the empty-handler state or `heldHandlers()`. "the app refused": `onBeforeStateChange` answered `false` |
| `switch-failed` | An upstream handler threw: its arguments changed |
| `inline-no-row`, `inline-narrow` | Layout of the composer's footer row; `inline-narrow` is normal in a narrow window |
| `covered` | An upstream layer lies over the bar; the element is named |

## Console check

DevTools on the claude.ai view, on the Code tab's start page and in a session. One line per selector; the composer's must say `composer: true`, with the number of models and, in a session whose model menu was never opened, `empty handlers: true`:

```js
[...document.querySelectorAll('[data-cds="ModelSelector"]')].map(t=>{let f=t[Object.keys(t).find(k=>k.startsWith("__reactFiber$"))],c,h=false,e=false,d=0,at=-1,pl;for(;f;f=f.return,d++){const p=f.memoizedProps;if(!p||typeof p!=="object")continue;if(!c&&p.catalog&&p.catalog.models&&p.onStateChange){c=p.catalog.models.length;at=d}if(p.placement&&!pl)pl=p.placement;if(typeof p.onModelPick==="function"&&p.onModelPick===p.onEffortPicked)e=true;if("savedModel" in p&&typeof p.onModelPick==="function")h=true}return `models: ${c} at depth ${at}, placement: ${pl}, composer: ${h}, empty handlers: ${e}`}).join("\n")
```
